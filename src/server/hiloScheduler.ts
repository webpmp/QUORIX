import fs from 'node:fs';
import {
  getAlpacaConfig,
  getAlpacaMarketCalendar,
  getAlpacaMultiHistoricalBars,
  type AlpacaBar,
  type AlpacaCalendarDay,
  type AlpacaProviderConfig,
} from './alpacaService';
import {
  calculateHiloSnapshot,
  evaluateSymbolBars,
  getHiloEligibleUniverse,
  HILO_COMPLETENESS_THRESHOLD,
  HILO_MIN_TOTAL_SESSIONS,
} from './hiloService';
import {
  clearBackfillCheckpoint,
  HILO_BACKFILL_CHECKPOINT_PATH,
  HILO_FILTER_RULE_VERSION,
  HILO_HISTORY_PATH,
  HILO_LATEST_PATH,
  HILO_MATURITY_THRESHOLD,
  HiloBuildLock,
  loadBackfillCheckpoint,
  loadHiloHistory,
  loadHiloLatest,
  saveBackfillCheckpoint,
  saveHiloLatest,
  toHiloDailyRecord,
  toHiloLatestSnapshot,
  upsertHiloHistoryRecords,
  type HiloDailyRecord,
} from './hiloStorage';

export const HILO_BACKFILL_BATCH_SIZE = 12; // 12 * ~756 bars = ~9,072 < 10,000 limit
export const HILO_BACKFILL_CONCURRENCY = 4;

export interface BackfillOptions {
  symbols?: string[];
  historyPath?: string;
  checkpointPath?: string;
  lockPath?: string;
  batchSize?: number;
  maxTargetDates?: number;
  onlyDates?: string[];
  stopAfterBatches?: number;
  forceRebuild?: boolean;
  config?: AlpacaProviderConfig;
  fetchImpl?: typeof fetch;
}

export interface BackfillResult {
  success: boolean;
  interrupted: boolean;
  totalBatches: number;
  completedBatches: number;
  datesWritten: number;
  requestCount: number;
  retryCount: number;
  elapsedMs: number;
  error?: string;
}

interface DateAccumulator {
  intradayHighs: Set<string>;
  intradayLows: Set<string>;
  closingHighs: Set<string>;
  closingLows: Set<string>;
  evaluated: Set<string>;
  approachingHigh: number;
  approachingLow: number;
}

export async function runHiloBackfill(options: BackfillOptions = {}): Promise<BackfillResult> {
  const startTime = Date.now();
  const lock = new HiloBuildLock(options.lockPath);
  if (!lock.acquire()) {
    return {
      success: false,
      interrupted: false,
      totalBatches: 0,
      completedBatches: 0,
      datesWritten: 0,
      requestCount: 0,
      retryCount: 0,
      elapsedMs: Date.now() - startTime,
      error: 'HILO build lock is already held by another process.',
    };
  }

  try {
    if (options.forceRebuild) {
      console.log('[HILO Backfill] Running deliberate full rebuild (forceRebuild=true).');
    }
    const config = options.config ?? getAlpacaConfig();
    const historyPath = options.historyPath ?? HILO_HISTORY_PATH;
    const checkpointPath = options.checkpointPath ?? HILO_BACKFILL_CHECKPOINT_PATH;
    const batchSize = options.batchSize ?? HILO_BACKFILL_BATCH_SIZE;
    const maxTargetDates = options.maxTargetDates ?? 504; // ~2 years of trading days
    const onlyDateSet =
      options.onlyDates && options.onlyDates.length > 0 ? new Set(options.onlyDates) : null;
    const sortedOnlyDates = onlyDateSet ? Array.from(onlyDateSet).sort() : null;

    let targetSymbols = options.symbols;
    if (!targetSymbols) {
      const univ = await getHiloEligibleUniverse({ fetchImpl: options.fetchImpl });
      targetSymbols = univ.retained.map((r) => r.symbol);
    }

    const eligibleCount = targetSymbols.length;
    const batches: string[][] = [];
    for (let i = 0; i < targetSymbols.length; i += batchSize) {
      batches.push(targetSymbols.slice(i, i + batchSize));
    }

    let checkpoint =
      options.forceRebuild || onlyDateSet ? null : loadBackfillCheckpoint(checkpointPath);
    if (checkpoint && checkpoint.filterRuleVersion !== HILO_FILTER_RULE_VERSION) {
      checkpoint = null;
    }

    const completedSet = new Set<number>(checkpoint?.completedBatches || []);
    const existingHistory = loadHiloHistory(historyPath);
    const dateAccMap = new Map<string, DateAccumulator>();

    // Seed accumulators from existing records if resuming under same filter version
    if (!options.forceRebuild && !onlyDateSet) {
      for (const rec of existingHistory.records) {
        if (rec.filterRuleVersion !== HILO_FILTER_RULE_VERSION) continue;
        dateAccMap.set(rec.date, {
          intradayHighs: new Set(rec.intradayHighSymbols),
          intradayLows: new Set(rec.intradayLowSymbols),
          closingHighs: new Set(rec.closingHighSymbols),
          closingLows: new Set(rec.closingLowSymbols),
          evaluated: new Set(rec.evaluatedSymbols),
          approachingHigh: rec.approachingHighCount,
          approachingLow: rec.approachingLowCount,
        });
      }
    }

    const targetHistoryPath = options.forceRebuild ? `${historyPath}.rebuild.tmp` : historyPath;
    // For targeted gap fills, only fetch ~400 calendar days (~252 trading sessions lookback) before the earliest missing date.
    // For full backfills, fetch ~3.15 years (1150 calendar days) to support 251 warmup + 504 output sessions.
    const startIso = sortedOnlyDates
      ? new Date(new Date(`${sortedOnlyDates[0]}T00:00:00Z`).getTime() - 400 * 24 * 3600 * 1000).toISOString()
      : new Date(Date.now() - 1150 * 24 * 3600 * 1000).toISOString();
    let requestCount = 0;
    let retryCount = 0;
    let batchesRunThisCall = 0;
    let interrupted = false;

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      if (completedSet.has(bIdx)) continue;
      if (options.stopAfterBatches !== undefined && batchesRunThisCall >= options.stopAfterBatches) {
        interrupted = true;
        break;
      }

      const batch = batches[bIdx];
      const barsBySymbol = new Map<string, AlpacaBar[]>();
      let pageToken: string | undefined;

      do {
        requestCount++;
        const res = await getAlpacaMultiHistoricalBars(
          batch,
          {
            timeframe: '1Day',
            start: startIso,
            limit: 10000,
            feed: 'sip',
            adjustment: 'split',
            page_token: pageToken,
          },
          config,
          { fetchImpl: options.fetchImpl, maxRetries: 3 }
        );
        if (res.isRateLimited) retryCount++;
        if (!res.success || !res.data?.bars) break;

        for (const [sym, bars] of Object.entries(res.data.bars)) {
          if (!Array.isArray(bars)) continue;
          const arr = barsBySymbol.get(sym) || [];
          arr.push(...bars);
          barsBySymbol.set(sym, arr);
        }
        pageToken = res.data.next_page_token || undefined;
      } while (pageToken);

      // Evaluate each symbol across its historical dates (sliding 252-session window)
      for (const sym of batch) {
        const bars = barsBySymbol.get(sym);
        if (!bars || bars.length < HILO_MIN_TOTAL_SESSIONS) continue;

        const firstEvalIdx = HILO_MIN_TOTAL_SESSIONS - 1;

        for (let idx = firstEvalIdx; idx < bars.length; idx++) {
          const windowSlice = bars.slice(idx - (HILO_MIN_TOTAL_SESSIONS - 1), idx + 1);
          const ev = evaluateSymbolBars(sym, windowSlice);
          if (ev.status !== 'evaluated' || !ev.sessionDate) continue;
          if (onlyDateSet && !onlyDateSet.has(ev.sessionDate)) continue;

          let acc = dateAccMap.get(ev.sessionDate);
          if (!acc) {
            acc = {
              intradayHighs: new Set(),
              intradayLows: new Set(),
              closingHighs: new Set(),
              closingLows: new Set(),
              evaluated: new Set(),
              approachingHigh: 0,
              approachingLow: 0,
            };
            dateAccMap.set(ev.sessionDate, acc);
          }
          if (!acc.evaluated.has(sym)) {
            acc.evaluated.add(sym);
            if (ev.isNewIntradayHigh) acc.intradayHighs.add(sym);
            if (ev.isNewIntradayLow) acc.intradayLows.add(sym);
            if (ev.isNewClosingHigh) acc.closingHighs.add(sym);
            if (ev.isNewClosingLow) acc.closingLows.add(sym);
            if (ev.isApproachingHigh) acc.approachingHigh++;
            if (ev.isApproachingLow) acc.approachingLow++;
          }
        }
      }

      // Release batch bars immediately before next batch
      barsBySymbol.clear();
      completedSet.add(bIdx);
      batchesRunThisCall++;

      // Persist checkpoint & incremental history every 10 batches or on last/stop batch
      const isLast = bIdx === batches.length - 1;
      const isStop =
        options.stopAfterBatches !== undefined && batchesRunThisCall >= options.stopAfterBatches;
      if (batchesRunThisCall % 10 === 0 || isLast || isStop) {
        const allDates = Array.from(dateAccMap.keys()).sort();
        const targetDates = onlyDateSet
          ? allDates.filter((d) => onlyDateSet.has(d))
          : allDates.slice(Math.max(0, allDates.length - maxTargetDates));
        const records: HiloDailyRecord[] = [];
        for (const date of targetDates) {
          const acc = dateAccMap.get(date)!;
          const evaluatedCount = acc.evaluated.size;
          const sufficientHistoryCount = evaluatedCount;
          const coverage = sufficientHistoryCount > 0 ? evaluatedCount / sufficientHistoryCount : 0;
          const maturity = eligibleCount > 0 ? evaluatedCount / eligibleCount : 0;
          const isComplete =
            completedSet.size === batches.length &&
            sufficientHistoryCount > 0 &&
            coverage >= HILO_COMPLETENESS_THRESHOLD;

          const iH = acc.intradayHighs.size;
          const iL = acc.intradayLows.size;
          const cH = acc.closingHighs.size;
          const cL = acc.closingLows.size;

          records.push({
            date,
            filterRuleVersion: HILO_FILTER_RULE_VERSION,
            provenance: 'backfilled',
            eligibleCount,
            validBarCount: evaluatedCount,
            sufficientHistoryCount,
            evaluatedCount,
            coverage,
            isComplete,
            maturity,
            isMature: maturity >= HILO_MATURITY_THRESHOLD,
            intraday: {
              newHighs: iH,
              newLows: iL,
              netNewHighs: iH - iL,
              highLowRatio: iL > 0 ? iH / iL : null,
            },
            closing: {
              newHighs: cH,
              newLows: cL,
              netNewHighs: cH - cL,
              highLowRatio: cL > 0 ? cH / cL : null,
            },
            approachingHighCount: acc.approachingHigh,
            approachingLowCount: acc.approachingLow,
            intradayHighSymbols: Array.from(acc.intradayHighs),
            intradayLowSymbols: Array.from(acc.intradayLows),
            closingHighSymbols: Array.from(acc.closingHighs),
            closingLowSymbols: Array.from(acc.closingLows),
            evaluatedSymbols: Array.from(acc.evaluated),
          });
        }
        if (records.length > 0) {
          upsertHiloHistoryRecords(
            records,
            targetHistoryPath,
            onlyDateSet ? undefined : { force: true }
          );
        }
        if (!onlyDateSet) {
          saveBackfillCheckpoint(
            {
              filterRuleVersion: HILO_FILTER_RULE_VERSION,
              startedAt: checkpoint?.startedAt ?? new Date(startTime).toISOString(),
              updatedAt: new Date().toISOString(),
              totalBatches: batches.length,
              completedBatches: Array.from(completedSet).sort((a, b) => a - b),
              symbolsProcessed: Math.min(eligibleCount, completedSet.size * batchSize),
            },
            checkpointPath
          );
        }
      }
    }

    if (!interrupted && completedSet.size === batches.length && !onlyDateSet) {
      if (options.forceRebuild && fs.existsSync(targetHistoryPath)) {
        const rebuilt = loadHiloHistory(targetHistoryPath);
        if (rebuilt.records.length > 0) {
          fs.renameSync(targetHistoryPath, historyPath);
        }
      }
      clearBackfillCheckpoint(checkpointPath);
    }

    return {
      success: true,
      interrupted,
      totalBatches: batches.length,
      completedBatches: completedSet.size,
      datesWritten: dateAccMap.size,
      requestCount,
      retryCount,
      elapsedMs: Date.now() - startTime,
    };
  } catch (err: any) {
    return {
      success: false,
      interrupted: true,
      totalBatches: 0,
      completedBatches: 0,
      datesWritten: 0,
      requestCount: 0,
      retryCount: 0,
      elapsedMs: Date.now() - startTime,
      error: err?.message || 'Backfill failed',
    };
  } finally {
    lock.release();
  }
}

export async function runHiloNightlyRefresh(options: {
  latestPath?: string;
  historyPath?: string;
  lockPath?: string;
  expectedAsOfDate?: string;
  skipHistoryWrite?: boolean;
  config?: AlpacaProviderConfig;
  fetchImpl?: typeof fetch;
} = {}): Promise<{ success: boolean; asOfDate: string | null; isComplete: boolean; error?: string }> {
  const lock = new HiloBuildLock(options.lockPath);
  if (!lock.acquire()) {
    return { success: false, asOfDate: null, isComplete: false, error: 'Build lock held' };
  }
  try {
    const res = await calculateHiloSnapshot({
      config: options.config,
      fetchImpl: options.fetchImpl,
    });
    if (options.expectedAsOfDate && res.asOfDate !== options.expectedAsOfDate) {
      const msg = `Snapshot asOfDate (${res.asOfDate ?? 'none'}) does not match expected latest history date (${options.expectedAsOfDate}); leaving hilo_latest.json unwritten.`;
      console.warn(`[HILO Scheduler] ${msg}`);
      return {
        success: false,
        asOfDate: res.asOfDate,
        isComplete: res.isComplete,
        error: msg,
      };
    }
    const runId = `hilo-${Date.now()}`;
    const latest = toHiloLatestSnapshot(res, runId);
    saveHiloLatest(latest, options.latestPath ?? HILO_LATEST_PATH);

    if (!options.skipHistoryWrite) {
      const dailyRec = toHiloDailyRecord(res, runId);
      if (dailyRec) {
        upsertHiloHistoryRecords([dailyRec], options.historyPath ?? HILO_HISTORY_PATH);
      }
    }
    return {
      success: true,
      asOfDate: res.asOfDate,
      isComplete: res.isComplete,
    };
  } catch (err: any) {
    return {
      success: false,
      asOfDate: null,
      isComplete: false,
      error: err?.message || 'Nightly refresh failed',
    };
  } finally {
    lock.release();
  }
}

export function getEasternTimeParts(now = new Date()): { dateStr: string; minutesOfDay: number } {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const dateStr = `${get('year')}-${get('month')}-${get('day')}`;
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  return { dateStr, minutesOfDay: hour * 60 + minute };
}

export function isSessionEligibleForRefresh(
  calDay: AlpacaCalendarDay | undefined,
  minutesOfDayEt: number
): boolean {
  if (!calDay) return false;
  const [closeH, closeM] = calDay.close.split(':').map(Number);
  if (!Number.isFinite(closeH) || !Number.isFinite(closeM)) return false;
  // Refresh 30 minutes after actual market close (handles early closes like 13:00 -> 13:30 ET)
  const refreshAfterMins = closeH * 60 + closeM + 30;
  return minutesOfDayEt >= refreshAfterMins;
}

export interface HiloSchedulerStatus {
  started: boolean;
  isRunning: boolean;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export class HiloScheduler {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private started = false;
  private lastAttemptAt: string | null = null;
  private lastSuccessAt: string | null = null;
  private lastError: string | null = null;
  private checkIntervalMs: number;

  constructor(checkIntervalMs = 15 * 60 * 1000) {
    this.checkIntervalMs = checkIntervalMs;
  }

  public start(): void {
    if (this.started || this.timer) {
      return;
    }
    this.started = true;
    const latest = loadHiloLatest();
    const history = loadHiloHistory();
    console.log(
      `[HILO Scheduler] Initialized (latest=${latest?.asOfDate ?? 'none'}, historyDays=${history.records.length}).`
    );

    // Non-blocking startup gap recovery
    this.recoverMissedDates().catch((err) => {
      this.lastError = err?.message || String(err);
      console.error('[HILO Scheduler] Startup recovery error:', err);
    });

    this.timer = setInterval(() => {
      this.checkAndRefresh().catch((err) => {
        this.lastError = err?.message || String(err);
        console.error('[HILO Scheduler] Periodic check error:', err);
      });
    }, this.checkIntervalMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.started = false;
  }

  public getStatus(): HiloSchedulerStatus {
    return {
      started: this.started,
      isRunning: this.isRunning,
      lastAttemptAt: this.lastAttemptAt,
      lastSuccessAt: this.lastSuccessAt,
      lastError: this.lastError,
    };
  }

  public async recoverMissedDates(options: {
    historyPath?: string;
    latestPath?: string;
    lockPath?: string;
    symbols?: string[];
    config?: AlpacaProviderConfig;
    fetchImpl?: typeof fetch;
    now?: Date;
  } = {}): Promise<{ recoveredDates: string[]; skipped: boolean }> {
    if (this.isRunning) return { recoveredDates: [], skipped: true };
    const historyPath = options.historyPath ?? HILO_HISTORY_PATH;
    const latestPath = options.latestPath ?? HILO_LATEST_PATH;
    const history = loadHiloHistory(historyPath);
    if (history.records.length === 0) return { recoveredDates: [], skipped: false };

    const { dateStr: todayEt, minutesOfDay } = getEasternTimeParts(options.now);
    const lastValid = [...history.records]
      .reverse()
      .find((r) => r.isComplete && r.filterRuleVersion === HILO_FILTER_RULE_VERSION);
    const startCal = lastValid ? lastValid.date : history.records[0].date;

    const calRes = await getAlpacaMarketCalendar(startCal, todayEt, options.config, {
      fetchImpl: options.fetchImpl,
    });
    if (!calRes.success || !Array.isArray(calRes.data)) {
      const msg = calRes.error || 'Failed to fetch market calendar for recovery';
      this.lastAttemptAt = new Date().toISOString();
      this.lastError = msg;
      console.error('[HILO Scheduler] Recovery calendar fetch failed:', msg);
      return { recoveredDates: [], skipped: false };
    }

    const existingMap = new Map(history.records.map((r) => [r.date, r]));
    const missed: string[] = [];
    const earlierGaps: string[] = [];
    for (const calDay of calRes.data) {
      if (calDay.date === todayEt && !isSessionEligibleForRefresh(calDay, minutesOfDay)) {
        continue;
      }
      const existing = existingMap.get(calDay.date);
      const needsFill =
        !existing || !existing.isComplete || existing.filterRuleVersion !== HILO_FILTER_RULE_VERSION;
      if (!needsFill) continue;

      if (lastValid && calDay.date <= lastValid.date) {
        earlierGaps.push(calDay.date);
      } else {
        missed.push(calDay.date);
      }
    }

    if (earlierGaps.length > 0) {
      console.warn(
        `[HILO Scheduler] Ignoring gap(s) on or before latest complete record (${lastValid?.date}): ${earlierGaps.join(', ')}. Use an explicit rebuild to backfill historical gaps.`
      );
    }

    this.isRunning = true;
    try {
      if (missed.length > 0) {
        this.lastAttemptAt = new Date().toISOString();
        console.log(
          `[HILO Scheduler] Recovery starting for ${missed.length} date(s): ${missed.join(', ')}.`
        );
        const res = await runHiloBackfill({
          historyPath,
          lockPath: options.lockPath,
          symbols: options.symbols,
          onlyDates: missed,
          config: options.config,
          fetchImpl: options.fetchImpl,
        });
        console.log(
          `[HILO Scheduler] Recovery finished (success=${res.success}, datesWritten=${res.datesWritten}, requested=${missed.length}).`
        );
        if (!res.success) {
          this.lastError = res.error || 'Backfill failed';
          console.error('[HILO Scheduler] Recovery backfill failed:', this.lastError);
          return { recoveredDates: missed, skipped: false };
        }
        this.lastSuccessAt = new Date().toISOString();
        this.lastError = null;
      }

      // Sync hilo_latest.json only when it is older than the latest complete history date.
      const updatedHistory = loadHiloHistory(historyPath);
      const latestComplete = [...updatedHistory.records]
        .reverse()
        .find((r) => r.isComplete && r.filterRuleVersion === HILO_FILTER_RULE_VERSION);
      const currentLatest = loadHiloLatest(latestPath);

      if (
        latestComplete &&
        (!currentLatest || currentLatest.asOfDate < latestComplete.date)
      ) {
        this.lastAttemptAt = new Date().toISOString();
        console.log(
          `[HILO Scheduler] Refreshing hilo_latest.json (current=${currentLatest?.asOfDate ?? 'none'}, target=${latestComplete.date}).`
        );
        const refreshRes = await runHiloNightlyRefresh({
          latestPath,
          historyPath,
          lockPath: options.lockPath,
          expectedAsOfDate: latestComplete.date,
          skipHistoryWrite: true,
          config: options.config,
          fetchImpl: options.fetchImpl,
        });
        if (!refreshRes.success) {
          this.lastError = refreshRes.error || 'Latest snapshot refresh failed';
          console.error('[HILO Scheduler] Latest snapshot refresh failed:', this.lastError);
        } else {
          this.lastSuccessAt = new Date().toISOString();
          this.lastError = null;
          console.log(
            `[HILO Scheduler] Latest snapshot refresh finished (asOfDate=${refreshRes.asOfDate}, isComplete=${refreshRes.isComplete}).`
          );
        }
      }

      return { recoveredDates: missed, skipped: false };
    } catch (err: any) {
      this.lastError = err?.message || String(err);
      console.error('[HILO Scheduler] Recovery error:', err);
      throw err;
    } finally {
      this.isRunning = false;
    }
  }

  public async checkAndRefresh(options: {
    historyPath?: string;
    latestPath?: string;
    config?: AlpacaProviderConfig;
    fetchImpl?: typeof fetch;
    now?: Date;
  } = {}): Promise<void> {
    if (this.isRunning) return;
    const { dateStr: todayEt, minutesOfDay } = getEasternTimeParts(options.now);
    const calRes = await getAlpacaMarketCalendar(todayEt, todayEt, options.config, {
      fetchImpl: options.fetchImpl,
    });
    if (!calRes.success || !Array.isArray(calRes.data)) {
      const msg = calRes.error || 'Failed to fetch market calendar for refresh check';
      this.lastAttemptAt = new Date().toISOString();
      this.lastError = msg;
      console.error('[HILO Scheduler] Calendar check failed:', msg);
      return;
    }
    const calDay = calRes.data.find((d) => d.date === todayEt);
    if (!isSessionEligibleForRefresh(calDay, minutesOfDay)) return;

    const history = loadHiloHistory(options.historyPath ?? HILO_HISTORY_PATH);
    const existingToday = history.records.find((r) => r.date === todayEt);
    if (existingToday?.isComplete && existingToday.filterRuleVersion === HILO_FILTER_RULE_VERSION) {
      return;
    }

    this.isRunning = true;
    this.lastAttemptAt = new Date().toISOString();
    try {
      const res = await runHiloNightlyRefresh({
        historyPath: options.historyPath,
        latestPath: options.latestPath,
        config: options.config,
        fetchImpl: options.fetchImpl,
      });
      if (!res.success) {
        this.lastError = res.error || 'Nightly refresh failed';
        console.error('[HILO Scheduler] Nightly refresh failed:', this.lastError);
      } else {
        this.lastSuccessAt = new Date().toISOString();
        this.lastError = null;
      }
    } catch (err: any) {
      this.lastError = err?.message || String(err);
      console.error('[HILO Scheduler] Nightly refresh error:', err);
      throw err;
    } finally {
      this.isRunning = false;
    }
  }
}

export const hiloScheduler = new HiloScheduler();
