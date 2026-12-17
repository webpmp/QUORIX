import fs from 'node:fs';
import path from 'node:path';
import type {
  HiloBreadthMetrics,
  HiloCalculationResult,
  HiloSymbolEvaluation,
} from './hiloService';

export const HILO_FILTER_RULE_VERSION = '1.4.0';
export const HILO_MATURITY_THRESHOLD = 0.8;

export const HILO_SNAPSHOT_DIR = path.resolve(process.cwd(), 'data', 'snapshots');
export const HILO_LATEST_PATH = path.join(HILO_SNAPSHOT_DIR, 'hilo_latest.json');
export const HILO_HISTORY_PATH = path.join(HILO_SNAPSHOT_DIR, 'hilo_breadth_history.json');
export const HILO_BACKFILL_CHECKPOINT_PATH = path.join(
  HILO_SNAPSHOT_DIR,
  'hilo_backfill_checkpoint.json'
);
export const HILO_LOCK_PATH = path.join(HILO_SNAPSHOT_DIR, '.hilo_build.lock');

export interface HiloLatestSnapshot {
  schemaVersion: number;
  runId?: string;
  filterRuleVersion: string;
  generatedAt: string;
  asOfDate: string | null;
  feed: 'sip';
  adjustment: 'split';
  eligibleUniverseCount: number;
  sufficientHistoryCount: number;
  evaluatedCount: number;
  skippedCount: number;
  coverage: number;
  isComplete: boolean;
  intraday: HiloBreadthMetrics;
  closing: HiloBreadthMetrics;
  approachingHighCount: number;
  approachingLowCount: number;
  rows: HiloSymbolEvaluation[];
}

export interface HiloDailyRecord {
  date: string;
  runId?: string;
  filterRuleVersion: string;
  provenance: 'backfilled' | 'prospective';
  eligibleCount: number;
  validBarCount: number;
  sufficientHistoryCount: number;
  evaluatedCount: number;
  coverage: number;
  isComplete: boolean;
  maturity: number;
  isMature: boolean;
  intraday: HiloBreadthMetrics;
  closing: HiloBreadthMetrics;
  approachingHighCount: number;
  approachingLowCount: number;
  intradayHighSymbols: string[];
  intradayLowSymbols: string[];
  closingHighSymbols: string[];
  closingLowSymbols: string[];
  evaluatedSymbols: string[];
}

export interface HiloBreadthHistoryFile {
  schemaVersion: number;
  filterRuleVersion: string;
  updatedAt: string;
  survivorshipNote: string;
  records: HiloDailyRecord[];
}

export interface HiloBackfillCheckpoint {
  filterRuleVersion: string;
  startedAt: string;
  updatedAt: string;
  totalBatches: number;
  completedBatches: number[];
  symbolsProcessed: number;
}

export function writeJsonAtomic(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export class HiloBuildLock {
  private lockPath: string;
  private acquired = false;

  constructor(lockPath = HILO_LOCK_PATH) {
    this.lockPath = lockPath;
  }

  acquire(staleMs = 30 * 60 * 1000): boolean {
    try {
      fs.mkdirSync(path.dirname(this.lockPath), { recursive: true });
      if (fs.existsSync(this.lockPath)) {
        const stat = fs.statSync(this.lockPath);
        if (Date.now() - stat.mtimeMs < staleMs) {
          return false;
        }
        fs.unlinkSync(this.lockPath);
      }
      fs.writeFileSync(this.lockPath, String(process.pid), { flag: 'wx' });
      this.acquired = true;
      return true;
    } catch {
      return false;
    }
  }

  release(): void {
    if (!this.acquired) return;
    try {
      if (fs.existsSync(this.lockPath)) {
        fs.unlinkSync(this.lockPath);
      }
    } catch {
      // Ignore cleanup errors
    } finally {
      this.acquired = false;
    }
  }
}

export function toHiloLatestSnapshot(res: HiloCalculationResult, runId = `hilo-${Date.now()}`): HiloLatestSnapshot {
  return {
    schemaVersion: 1,
    runId,
    filterRuleVersion: HILO_FILTER_RULE_VERSION,
    generatedAt: new Date().toISOString(),
    asOfDate: res.asOfDate,
    feed: res.feed,
    adjustment: res.adjustment,
    eligibleUniverseCount: res.eligibleUniverseCount,
    sufficientHistoryCount: res.sufficientHistoryCount,
    evaluatedCount: res.evaluatedCount,
    skippedCount: res.skippedCount,
    coverage: res.coverage,
    isComplete: res.isComplete,
    intraday: res.intraday,
    closing: res.closing,
    approachingHighCount: res.approachingHighCount,
    approachingLowCount: res.approachingLowCount,
    rows: res.rows,
  };
}

export function toHiloDailyRecord(res: HiloCalculationResult, runId = `hilo-${Date.now()}`): HiloDailyRecord | null {
  if (!res.asOfDate) return null;
  const intradayHighSymbols: string[] = [];
  const intradayLowSymbols: string[] = [];
  const closingHighSymbols: string[] = [];
  const closingLowSymbols: string[] = [];
  const evaluatedSymbols: string[] = [];

  for (const r of res.rows) {
    if (r.status !== 'evaluated') continue;
    evaluatedSymbols.push(r.symbol);
    if (r.isNewIntradayHigh) intradayHighSymbols.push(r.symbol);
    if (r.isNewIntradayLow) intradayLowSymbols.push(r.symbol);
    if (r.isNewClosingHigh) closingHighSymbols.push(r.symbol);
    if (r.isNewClosingLow) closingLowSymbols.push(r.symbol);
  }

  const maturity = res.eligibleUniverseCount > 0 ? res.evaluatedCount / res.eligibleUniverseCount : 0;

  return {
    date: res.asOfDate,
    runId,
    filterRuleVersion: HILO_FILTER_RULE_VERSION,
    provenance: 'prospective',
    eligibleCount: res.eligibleUniverseCount,
    validBarCount: res.evaluatedCount + res.insufficientHistoryCount,
    sufficientHistoryCount: res.sufficientHistoryCount,
    evaluatedCount: res.evaluatedCount,
    coverage: res.coverage,
    isComplete: res.isComplete,
    maturity,
    isMature: maturity >= HILO_MATURITY_THRESHOLD,
    intraday: res.intraday,
    closing: res.closing,
    approachingHighCount: res.approachingHighCount,
    approachingLowCount: res.approachingLowCount,
    intradayHighSymbols,
    intradayLowSymbols,
    closingHighSymbols,
    closingLowSymbols,
    evaluatedSymbols,
  };
}

export function saveHiloLatest(
  snapshot: HiloLatestSnapshot,
  filePath = HILO_LATEST_PATH
): void {
  const existing = readJsonSafe<HiloLatestSnapshot>(filePath);
  if (
    existing &&
    existing.asOfDate === snapshot.asOfDate &&
    existing.isComplete &&
    !snapshot.isComplete &&
    existing.filterRuleVersion === snapshot.filterRuleVersion
  ) {
    // Do not overwrite a complete snapshot for the same date with an incomplete one
    return;
  }
  writeJsonAtomic(filePath, snapshot);
}

export function loadHiloLatest(filePath = HILO_LATEST_PATH): HiloLatestSnapshot | null {
  return readJsonSafe<HiloLatestSnapshot>(filePath);
}

export function loadHiloHistory(filePath = HILO_HISTORY_PATH): HiloBreadthHistoryFile {
  const existing = readJsonSafe<HiloBreadthHistoryFile>(filePath);
  if (existing && Array.isArray(existing.records)) {
    return existing;
  }
  return {
    schemaVersion: 1,
    filterRuleVersion: HILO_FILTER_RULE_VERSION,
    updatedAt: new Date().toISOString(),
    survivorshipNote:
      'Historical membership is based on the current eligible HILO universe and excludes delisted, acquired, or otherwise unavailable historical securities.',
    records: [],
  };
}

export function upsertHiloHistoryRecords(
  incoming: HiloDailyRecord[],
  filePath = HILO_HISTORY_PATH,
  options: { force?: boolean } = {}
): HiloBreadthHistoryFile {
  const history = loadHiloHistory(filePath);
  const byDate = new Map<string, HiloDailyRecord>();

  for (const rec of history.records) {
    byDate.set(rec.date, rec);
  }

  for (const rec of incoming) {
    const prev = byDate.get(rec.date);
    if (
      !options.force &&
      prev &&
      prev.isComplete &&
      !rec.isComplete &&
      prev.filterRuleVersion === rec.filterRuleVersion
    ) {
      continue;
    }
    byDate.set(rec.date, rec);
  }

  const sorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  const updated: HiloBreadthHistoryFile = {
    schemaVersion: 1,
    filterRuleVersion: HILO_FILTER_RULE_VERSION,
    updatedAt: new Date().toISOString(),
    survivorshipNote: history.survivorshipNote,
    records: sorted,
  };

  writeJsonAtomic(filePath, updated);
  return updated;
}

export function loadBackfillCheckpoint(
  filePath = HILO_BACKFILL_CHECKPOINT_PATH
): HiloBackfillCheckpoint | null {
  return readJsonSafe<HiloBackfillCheckpoint>(filePath);
}

export function saveBackfillCheckpoint(
  checkpoint: HiloBackfillCheckpoint,
  filePath = HILO_BACKFILL_CHECKPOINT_PATH
): void {
  writeJsonAtomic(filePath, checkpoint);
}

export function clearBackfillCheckpoint(filePath = HILO_BACKFILL_CHECKPOINT_PATH): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore
  }
}
