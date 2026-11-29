import fs from 'fs';
import path from 'path';
import type { ScreenerSnapshot } from './types';

export const SNAPSHOT_SCHEMA_VERSION = '1.3.0';
export const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');
export const SNAPSHOT_DIR = path.resolve(DEFAULT_DATA_DIR, 'snapshots');
export const SNAPSHOT_FILE_PATH = path.resolve(SNAPSHOT_DIR, 'quality_growth_latest.json');
export const LOCK_FILE_PATH = path.resolve(SNAPSHOT_DIR, 'snapshot_build.lock');
export const COUNTER_FILE_PATH = path.resolve(SNAPSHOT_DIR, 'daily_request_counter.json');
export const BUILD_INFO_FILE_PATH = path.resolve(SNAPSHOT_DIR, 'last_successful_build.json');

export interface DailyRequestCounter {
  date: string; // YYYY-MM-DD
  request_count: number;
  retry_count: number;
  last_updated: string;
}

export interface LastSuccessfulBuildInfo {
  timestamp: string; // ISO 8601
  duration_ms: number;
  total_requests: number;
  companies_count: number;
}

/**
 * Ensures data and snapshot directories exist.
 */
export function ensureSnapshotDirectories(dir = SNAPSHOT_DIR): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * Validates the structure, row counts, and strict period integrity of a snapshot before atomic write.
 */
export function validateSnapshotStructure(
  snapshot: any,
  minExpectedRows = 500
): { valid: boolean; error?: string } {
  if (!snapshot || typeof snapshot !== 'object') {
    return { valid: false, error: 'Snapshot payload must be a non-null object.' };
  }

  const meta = snapshot.metadata;
  if (!meta || typeof meta !== 'object') {
    return { valid: false, error: 'Snapshot missing metadata object.' };
  }

  if (meta.schema_version !== SNAPSHOT_SCHEMA_VERSION) {
    return { valid: false, error: `Invalid schema version: expected ${SNAPSHOT_SCHEMA_VERSION}, got ${meta.schema_version}` };
  }

  if (meta.preset !== 'quality_growth') {
    return { valid: false, error: `Invalid preset: expected quality_growth, got ${meta.preset}` };
  }

  if (!Array.isArray(snapshot.companies)) {
    return { valid: false, error: 'Snapshot missing companies array.' };
  }

  const rowCount = snapshot.companies.length;
  if (rowCount < minExpectedRows) {
    return {
      valid: false,
      error: `Snapshot row count ${rowCount} is below minimum validation threshold of ${minExpectedRows}.`,
    };
  }

  // Strict Period Integrity Validation across EVERY company
  for (let idx = 0; idx < rowCount; idx++) {
    const comp = snapshot.companies[idx];
    if (!comp.cik || !comp.ticker || !comp.company_name) {
      return { valid: false, error: `Company at index ${idx} missing identity fields.` };
    }
    if (!comp.period_end || !comp.fiscal_year) {
      return { valid: false, error: `Company ${comp.ticker} missing period metadata.` };
    }
    if (typeof comp.composite_score !== 'number' || !Number.isFinite(comp.composite_score)) {
      return { valid: false, error: `Company ${comp.ticker} has invalid composite score.` };
    }
    if (typeof comp.factors?.fcf_margin !== 'number' || !Number.isFinite(comp.factors.fcf_margin)) {
      return { valid: false, error: `Company ${comp.ticker} has missing or non-finite mandatory FCF margin.` };
    }

    if (comp.profitability_source === 'operating_margin') {
      if (typeof comp.operating_margin !== 'number' || !Number.isFinite(comp.operating_margin) || comp.operating_margin <= 0) {
        return { valid: false, error: `Company ${comp.ticker} failed operating margin requirement (> 0) with source operating_margin.` };
      }
      if (comp.operating_margin_period_end !== comp.period_end) {
        return {
          valid: false,
          error: `Period mismatch in ${comp.ticker}: operating_margin_period_end (${comp.operating_margin_period_end}) != company period_end (${comp.period_end})`,
        };
      }
    } else if (comp.profitability_source === 'net_margin') {
      if (typeof comp.net_margin !== 'number' || !Number.isFinite(comp.net_margin) || comp.net_margin <= 0) {
        return { valid: false, error: `Company ${comp.ticker} failed net margin requirement (> 0) with fallback source net_margin.` };
      }
      if (comp.net_margin_period_end !== comp.period_end) {
        return {
          valid: false,
          error: `Period mismatch in ${comp.ticker}: net_margin_period_end (${comp.net_margin_period_end}) != company period_end (${comp.period_end})`,
        };
      }
      if (comp.operating_margin !== null && comp.operating_margin !== undefined) {
        return {
          valid: false,
          error: `Invalid net_margin fallback in ${comp.ticker}: operating_margin is present (${comp.operating_margin}) but profitability_source is net_margin`,
        };
      }
    } else {
      return { valid: false, error: `Company ${comp.ticker} has invalid profitability_source: ${comp.profitability_source}` };
    }

    // Verify per-factor period details
    const fd = comp.factor_details;
    if (!fd) {
      return { valid: false, error: `Company ${comp.ticker} missing factor_details object.` };
    }

    if (fd.operating_margin.period_end !== null && fd.operating_margin.period_end !== comp.period_end) {
      return {
        valid: false,
        error: `Period mismatch in ${comp.ticker}: operating_margin factor_detail period_end (${fd.operating_margin.period_end}) != company period_end (${comp.period_end})`,
      };
    }

    if (fd.net_margin.period_end !== null && fd.net_margin.period_end !== comp.period_end) {
      return {
        valid: false,
        error: `Period mismatch in ${comp.ticker}: net_margin factor_detail period_end (${fd.net_margin.period_end}) != company period_end (${comp.period_end})`,
      };
    }

    if (fd.fcf_margin.period_end !== comp.period_end) {
      return {
        valid: false,
        error: `Period mismatch in ${comp.ticker}: fcf_margin period_end (${fd.fcf_margin.period_end}) != company period_end (${comp.period_end})`,
      };
    }

    if (comp.factors?.revenue_growth_yoy !== null && comp.factors?.revenue_growth_yoy !== undefined) {
      if (!fd.revenue_growth_yoy || fd.revenue_growth_yoy.period_end !== comp.period_end) {
        return {
          valid: false,
          error: `Period mismatch in ${comp.ticker}: revenue_growth_yoy period_end (${fd.revenue_growth_yoy?.period_end}) != company period_end (${comp.period_end})`,
        };
      }
    }

    if (comp.factors?.roic !== null && comp.factors?.roic !== undefined) {
      if (!fd.roic || fd.roic.period_end !== comp.period_end) {
        return {
          valid: false,
          error: `Period mismatch in ${comp.ticker}: roic period_end (${fd.roic?.period_end}) != company period_end (${comp.period_end})`,
        };
      }
    }

    if (comp.factors?.altman_z_book !== null && comp.factors?.altman_z_book !== undefined) {
      if (!fd.altman_z_book || fd.altman_z_book.period_end !== comp.period_end) {
        return {
          valid: false,
          error: `Period mismatch in ${comp.ticker}: altman_z_book period_end (${fd.altman_z_book?.period_end}) != company period_end (${comp.period_end})`,
        };
      }
    }
  }

  return { valid: true };
}

/**
 * Atomically writes the snapshot to disk:
 * 1. Validates structure and strict period integrity.
 * 2. Writes to temporary file in the same directory.
 * 3. Renames atomically over destination path.
 */
export async function saveSnapshotAtomic(
  snapshot: ScreenerSnapshot,
  targetPath = SNAPSHOT_FILE_PATH,
  minExpectedRows = 500
): Promise<void> {
  const validation = validateSnapshotStructure(snapshot, minExpectedRows);
  if (!validation.valid) {
    throw new Error(`Snapshot atomic write aborted: validation failed - ${validation.error}`);
  }

  const dir = path.dirname(targetPath);
  ensureSnapshotDirectories(dir);

  const tempPath = `${targetPath}.${Date.now()}.${Math.random().toString(36).substring(2, 8)}.tmp`;
  const jsonContent = JSON.stringify(snapshot, null, 2);

  try {
    await fs.promises.writeFile(tempPath, jsonContent, 'utf8');
    await fs.promises.rename(tempPath, targetPath);
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        await fs.promises.unlink(tempPath);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  }
}

/**
 * Loads latest snapshot from disk.
 */
export async function loadLatestSnapshot(
  targetPath = SNAPSHOT_FILE_PATH
): Promise<ScreenerSnapshot | null> {
  try {
    if (!fs.existsSync(targetPath)) return null;
    const content = await fs.promises.readFile(targetPath, 'utf8');
    const parsed = JSON.parse(content);
    const validation = validateSnapshotStructure(parsed, 1);
    if (!validation.valid) {
      console.warn(`[Snapshot Storage] Loaded snapshot failed validation: ${validation.error}`);
      return null;
    }
    return parsed as ScreenerSnapshot;
  } catch (err) {
    console.error(`[Snapshot Storage] Failed to read snapshot from ${targetPath}:`, err);
    return null;
  }
}

/**
 * Persistent Last Successful Build Info handler.
 */
export class PersistentBuildInfo {
  private filePath: string;

  constructor(filePath = BUILD_INFO_FILE_PATH) {
    this.filePath = filePath;
  }

  public load(): LastSuccessfulBuildInfo | null {
    if (fs.existsSync(this.filePath)) {
      try {
        const content = fs.readFileSync(this.filePath, 'utf8');
        return JSON.parse(content);
      } catch {
        return null;
      }
    }
    return null;
  }

  public save(info: LastSuccessfulBuildInfo): void {
    ensureSnapshotDirectories(path.dirname(this.filePath));
    fs.writeFileSync(this.filePath, JSON.stringify(info, null, 2), 'utf8');
  }
}

/**
 * Lock file management for concurrency safety during builds.
 */
export class SnapshotBuildLock {
  private lockPath: string;
  private maxStaleMs: number;

  constructor(lockPath = LOCK_FILE_PATH, maxStaleMs = 15 * 60 * 1000) {
    this.lockPath = lockPath;
    this.maxStaleMs = maxStaleMs;
  }

  public acquire(): boolean {
    ensureSnapshotDirectories(path.dirname(this.lockPath));
    if (fs.existsSync(this.lockPath)) {
      try {
        const stats = fs.statSync(this.lockPath);
        const ageMs = Date.now() - stats.mtimeMs;
        if (ageMs > this.maxStaleMs) {
          console.warn(`[Snapshot Lock] Overriding stale build lock older than ${Math.round(ageMs / 1000)}s.`);
          fs.unlinkSync(this.lockPath);
        } else {
          return false;
        }
      } catch {
        return false;
      }
    }

    try {
      fs.writeFileSync(this.lockPath, JSON.stringify({ pid: process.pid, time: new Date().toISOString() }), {
        flag: 'wx',
      });
      return true;
    } catch {
      return false;
    }
  }

  public release(): void {
    try {
      if (fs.existsSync(this.lockPath)) {
        fs.unlinkSync(this.lockPath);
      }
    } catch (err) {
      console.error(`[Snapshot Lock] Error releasing lock:`, err);
    }
  }
}

/**
 * Persistent Daily Request Counter across process restarts.
 */
export class PersistentRequestCounter {
  private filePath: string;

  constructor(filePath = COUNTER_FILE_PATH) {
    this.filePath = filePath;
  }

  private getTodayString(): string {
    return new Date().toISOString().slice(0, 10);
  }

  public load(): DailyRequestCounter {
    ensureSnapshotDirectories(path.dirname(this.filePath));
    const today = this.getTodayString();
    if (fs.existsSync(this.filePath)) {
      try {
        const content = fs.readFileSync(this.filePath, 'utf8');
        const data = JSON.parse(content);
        if (data && data.date === today) {
          return data;
        }
      } catch {
        // Fallback
      }
    }

    const initial: DailyRequestCounter = {
      date: today,
      request_count: 0,
      retry_count: 0,
      last_updated: new Date().toISOString(),
    };
    this.save(initial);
    return initial;
  }

  public save(counter: DailyRequestCounter): void {
    ensureSnapshotDirectories(path.dirname(this.filePath));
    fs.writeFileSync(this.filePath, JSON.stringify(counter, null, 2), 'utf8');
  }

  public increment(requests: number, retries: number): DailyRequestCounter {
    const current = this.load();
    current.request_count += requests;
    current.retry_count += retries;
    current.last_updated = new Date().toISOString();
    this.save(current);
    return current;
  }
}
