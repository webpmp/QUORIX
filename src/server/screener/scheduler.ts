import fs from 'fs';
import type { ScreenerSnapshot, ScreenerStatusResponse, SnapshotState } from './types';
import {
  loadLatestSnapshot,
  PersistentRequestCounter,
  PersistentBuildInfo,
} from './snapshotStorage';
import { buildQualityGrowthSnapshot, type BuildSnapshotOptions } from './snapshotBuilder';
import { isThreeSpreadConfigured } from '../threeSpreadService';

export interface SchedulerConfig {
  checkIntervalMs?: number; // How often to check if a new snapshot is needed
  maxStaleAgeMs?: number; // Max age before snapshot is considered stale (default: 24h)
  minGapBetweenBuildsMs?: number; // Minimum gap between completed builds (6 hours)
  maxDailyRequests?: number;
}

export class ScreenerSnapshotScheduler {
  private timer: NodeJS.Timeout | null = null;
  private isBuilding = false;
  private config: Required<SchedulerConfig>;
  private cachedSnapshot: ScreenerSnapshot | null = null;
  private counter: PersistentRequestCounter;
  private buildInfo: PersistentBuildInfo;

  constructor(config: SchedulerConfig = {}) {
    this.config = {
      checkIntervalMs: config.checkIntervalMs ?? 15 * 60 * 1000, // 15 mins
      maxStaleAgeMs: config.maxStaleAgeMs ?? 24 * 60 * 60 * 1000, // 24 hours
      minGapBetweenBuildsMs: config.minGapBetweenBuildsMs ?? 6 * 60 * 60 * 1000, // 6 hours
      maxDailyRequests: config.maxDailyRequests ?? 2000,
    };
    this.counter = new PersistentRequestCounter();
    this.buildInfo = new PersistentBuildInfo();
  }

  /**
   * Initializes scheduler on startup:
   * 1. Loads latest snapshot from disk if present.
   * 2. Checks if snapshot is missing or older than maxStaleAgeMs.
   * 3. Enforces 6-hour minimum interval between builds across restarts.
   */
  public async start(): Promise<void> {
    this.cachedSnapshot = await loadLatestSnapshot();

    const now = Date.now();
    let needsRefresh = false;

    if (!this.cachedSnapshot) {
      console.log('[Screener Scheduler] No existing snapshot found. Triggering initial build (WARMING_UP)...');
      needsRefresh = true;
    } else {
      const generatedTime = new Date(this.cachedSnapshot.metadata.generated_at).getTime();
      const ageMs = now - generatedTime;
      if (ageMs > this.config.maxStaleAgeMs) {
        console.log(`[Screener Scheduler] Snapshot is older than 24h (${Math.round(ageMs / 3600000)}h). Refresh candidate.`);
        needsRefresh = true;
      } else {
        console.log(`[Screener Scheduler] Loaded valid snapshot with ${this.cachedSnapshot.companies.length} companies (generated ${this.cachedSnapshot.metadata.generated_at}).`);
      }
    }

    if (needsRefresh) {
      if (!isThreeSpreadConfigured()) {
        console.warn('[Screener Scheduler] Skipping automatic snapshot build: THREESPREAD_API_KEY is not configured.');
      } else if (this.canBuildNow()) {
        this.triggerBuild().catch((err) => {
          console.error('[Screener Scheduler] Initial build error:', err);
        });
      } else {
        console.log('[Screener Scheduler] Build blocked by 6-hour minimum interval rule.');
      }
    }

    if (!this.timer) {
      this.timer = setInterval(() => {
        this.checkAndRefresh().catch((err) => {
          console.error('[Screener Scheduler] Periodic refresh check error:', err);
        });
      }, this.config.checkIntervalMs);
      if (typeof this.timer.unref === 'function') {
        this.timer.unref();
      }
    }
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public canBuildNow(): boolean {
    const lastBuild = this.buildInfo.load();
    if (!lastBuild) return true; // No prior build recorded
    const lastTime = new Date(lastBuild.timestamp).getTime();
    const elapsedMs = Date.now() - lastTime;
    return elapsedMs >= this.config.minGapBetweenBuildsMs;
  }

  public async getLatestSnapshot(): Promise<ScreenerSnapshot | null> {
    if (!this.cachedSnapshot) {
      this.cachedSnapshot = await loadLatestSnapshot();
    }
    return this.cachedSnapshot;
  }

  public getStatus(): ScreenerStatusResponse {
    const now = Date.now();
    const countData = this.counter.load();
    const lastBuild = this.buildInfo.load();

    if (!this.cachedSnapshot) {
      return {
        state: 'WARMING_UP',
        generated_at: null,
        age_seconds: null,
        last_successful_build_time: lastBuild ? lastBuild.timestamp : null,
        can_build: this.canBuildNow(),
        companies_count: 0,
        schema_version: null,
        requests_today: countData.request_count,
        budget_remaining: Math.max(0, this.config.maxDailyRequests - countData.request_count),
        active_build: this.isBuilding,
      };
    }

    const genTime = new Date(this.cachedSnapshot.metadata.generated_at).getTime();
    const ageSeconds = Math.max(0, Math.floor((now - genTime) / 1000));
    const isStale = ageSeconds * 1000 > this.config.maxStaleAgeMs;

    return {
      state: isStale ? 'STALE' : 'READY',
      generated_at: this.cachedSnapshot.metadata.generated_at,
      age_seconds: ageSeconds,
      last_successful_build_time: lastBuild ? lastBuild.timestamp : this.cachedSnapshot.metadata.generated_at,
      can_build: this.canBuildNow(),
      companies_count: this.cachedSnapshot.companies.length,
      schema_version: this.cachedSnapshot.metadata.schema_version,
      requests_today: countData.request_count,
      budget_remaining: Math.max(0, this.config.maxDailyRequests - countData.request_count),
      active_build: this.isBuilding,
    };
  }

  public async triggerBuild(options: BuildSnapshotOptions = {}): Promise<boolean> {
    if (this.isBuilding) {
      console.log('[Screener Scheduler] Build already in progress.');
      return false;
    }

    if (!this.canBuildNow() && !options.force) {
      console.log('[Screener Scheduler] Build blocked: 6-hour minimum interval between builds not elapsed.');
      return false;
    }

    this.isBuilding = true;

    try {
      const result = await buildQualityGrowthSnapshot({
        ...options,
        maxDailyRequests: this.config.maxDailyRequests,
      });

      if (result.success && result.snapshot) {
        this.cachedSnapshot = result.snapshot;
        console.log(`[Screener Scheduler] Snapshot build succeeded: ${result.snapshot.companies.length} companies generated in ${result.durationMs}ms.`);
        return true;
      } else {
        const errorText = String(result.error || '');
        if (/not configured|status 401|status 403|rejected|unauthorized/i.test(errorText)) {
          console.warn(`[Screener Scheduler] Snapshot build skipped/deferred: ${errorText}`);
        } else {
          console.error(`[Screener Scheduler] Snapshot build failed: ${result.error}`);
        }
        return false;
      }
    } catch (err) {
      console.error('[Screener Scheduler] Unexpected error during build:', err);
      return false;
    } finally {
      this.isBuilding = false;
    }
  }

  private async checkAndRefresh(): Promise<void> {
    const status = this.getStatus();
    if (status.state === 'STALE' && this.canBuildNow() && isThreeSpreadConfigured()) {
      await this.triggerBuild();
    }
  }
}

export const screenerScheduler = new ScreenerSnapshotScheduler();
