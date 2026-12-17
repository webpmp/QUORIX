import fs from 'node:fs';
import path from 'node:path';
import { mapMarketSectorToGicsSector } from '../utils/sectorRotation';

export type SectorId =
  | 'TECHNOLOGY'
  | 'FINANCIALS'
  | 'HEALTHCARE'
  | 'CONSUMER_DISCRETIONARY'
  | 'COMMUNICATION_SERVICES'
  | 'INDUSTRIALS'
  | 'CONSUMER_STAPLES'
  | 'ENERGY'
  | 'UTILITIES'
  | 'REAL_ESTATE'
  | 'MATERIALS';

const HILO_SECTOR_LABELS: Record<SectorId, string> = {
  TECHNOLOGY: 'Information Technology',
  FINANCIALS: 'Financials',
  HEALTHCARE: 'Health Care',
  CONSUMER_DISCRETIONARY: 'Consumer Discretionary',
  COMMUNICATION_SERVICES: 'Communication Services',
  INDUSTRIALS: 'Industrials',
  CONSUMER_STAPLES: 'Consumer Staples',
  ENERGY: 'Energy',
  UTILITIES: 'Utilities',
  REAL_ESTATE: 'Real Estate',
  MATERIALS: 'Materials',
};

const ALL_GICS_SECTORS = Object.keys(HILO_SECTOR_LABELS) as SectorId[];
import { HILO_SNAPSHOT_DIR, readJsonSafe, writeJsonAtomic, type HiloBreadthHistoryFile, type HiloDailyRecord } from './hiloStorage';
import { HILO_PERIOD_SESSIONS, type HiloHistoryPeriod } from './hiloHistoryService';

export const HILO_SECTOR_SCHEMA_VERSION = 1;
export const HILO_SECTOR_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const HILO_SECTOR_MAP_PATH = path.join(HILO_SNAPSHOT_DIR, 'hilo_sector_map.json');
export const HILO_SECTOR_LOCK_PATH = path.join(HILO_SNAPSHOT_DIR, '.hilo_sector.lock');

export type HiloSectorStatus = 'classified' | 'unclassified' | 'error';

export interface HiloSectorEntry {
  symbol: string;
  name: string;
  exchange?: string;
  sector: SectorId | null;
  source: 'yahoo_search';
  taxonomy: 'gics_aligned';
  classifiedAt: string | null;
  lastVerifiedAt: string;
  status: HiloSectorStatus;
  reason?: string;
  schemaVersion: number;
}

export interface HiloSectorRunStats {
  runId: string;
  startedAt: string;
  endedAt: string;
  cacheHitsClassified: number;
  cacheHitsUnclassified: number;
  symbolsRequiringLookup: number;
  httpRequests: number;
  normalizationRequests: number;
  retries: number;
  successfulResponses: number;
  unclassifiedResponses: number;
  rateLimit429s: number;
  transientErrors: number;
}

export interface HiloSectorMapFile {
  schemaVersion: number;
  taxonomy: 'gics_aligned';
  updatedAt: string;
  lastRunStats?: HiloSectorRunStats;
  entries: Record<string, HiloSectorEntry>;
}

export interface HiloSectorWorkerStatus {
  isRunning: boolean;
  totalEligible: number;
  classified: number;
  unclassified: number;
  temporarilyFailed: number;
  notYetProcessed: number;
  lastSuccessfulRun: string | null;
  lastError: string | null;
}

export function loadHiloSectorMap(filePath = HILO_SECTOR_MAP_PATH): HiloSectorMapFile {
  const existing = readJsonSafe<HiloSectorMapFile>(filePath);
  if (existing && existing.schemaVersion === HILO_SECTOR_SCHEMA_VERSION && existing.entries) {
    return existing;
  }
  return {
    schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
    taxonomy: 'gics_aligned',
    updatedAt: new Date().toISOString(),
    entries: {},
  };
}

export function saveHiloSectorMap(mapFile: HiloSectorMapFile, filePath = HILO_SECTOR_MAP_PATH): void {
  writeJsonAtomic(filePath, {
    ...mapFile,
    schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
    taxonomy: 'gics_aligned',
    updatedAt: new Date().toISOString(),
  });
}

export function isSectorEntryFresh(entry: HiloSectorEntry | undefined, nowMs = Date.now()): boolean {
  if (!entry || entry.schemaVersion !== HILO_SECTOR_SCHEMA_VERSION) return false;
  if (entry.status === 'error') return false;
  const ts = Date.parse(entry.lastVerifiedAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts < HILO_SECTOR_TTL_MS;
}

export async function fetchYahooSectorForSymbol(
  symbol: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number; stats?: HiloSectorRunStats } = {}
): Promise<{ status: HiloSectorStatus; sector: SectorId | null; reason?: string; rateLimited?: boolean }> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  const stats = options.stats;
  const candidates = symbol.includes('.') ? [symbol, symbol.replace(/\./g, '-')] : [symbol];

  for (let idx = 0; idx < candidates.length; idx++) {
    const querySym = candidates[idx];
    if (stats) {
      stats.httpRequests++;
      if (idx > 0) stats.normalizationRequests++;
    }
    try {
      const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(querySym)}&quotesCount=8&newsCount=0`;
      const res = await fetchFn(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429) {
        if (stats) stats.rateLimit429s++;
        return { status: 'error', sector: null, reason: 'HTTP 429 rate limited', rateLimited: true };
      }
      if (res.status >= 500) {
        if (stats) stats.transientErrors++;
        return { status: 'error', sector: null, reason: `HTTP ${res.status}` };
      }
      if (!res.ok) {
        if (stats) stats.transientErrors++;
        return { status: 'error', sector: null, reason: `HTTP ${res.status}` };
      }
      const data = (await res.json()) as any;
      const quotes = Array.isArray(data?.quotes) ? data.quotes : [];
      const match = quotes.find(
        (q: any) => String(q?.symbol || '').toUpperCase() === querySym.toUpperCase() && q?.sector
      );
      if (match?.sector) {
        const mapped = mapMarketSectorToGicsSector(match.sector);
        if (mapped) {
          if (stats) stats.successfulResponses++;
          return { status: 'classified', sector: mapped };
        }
        if (stats) stats.unclassifiedResponses++;
        return { status: 'unclassified', sector: null, reason: `Unsupported sector: ${match.sector}` };
      }
    } catch (err: any) {
      if (stats) stats.transientErrors++;
      return { status: 'error', sector: null, reason: err?.message || 'Network error' };
    }
  }
  if (stats) stats.unclassifiedResponses++;
  return { status: 'unclassified', sector: null, reason: 'No sector returned by Yahoo search' };
}

export function mergeSectorEntry(
  prev: HiloSectorEntry | undefined,
  symbol: string,
  name: string,
  exchange: string | undefined,
  result: { status: HiloSectorStatus; sector: SectorId | null; reason?: string },
  nowIso = new Date().toISOString()
): HiloSectorEntry {
  // Never overwrite a previously valid classified sector with a temporary error
  if (result.status === 'error' && prev && prev.status === 'classified' && prev.sector) {
    return {
      ...prev,
      reason: `Retained prior classification after error: ${result.reason || 'unknown'}`,
    };
  }
  return {
    symbol,
    name: name || prev?.name || '',
    exchange: exchange ?? prev?.exchange,
    sector: result.sector,
    source: 'yahoo_search',
    taxonomy: 'gics_aligned',
    classifiedAt: result.status === 'classified' ? nowIso : prev?.classifiedAt ?? null,
    lastVerifiedAt: nowIso,
    status: result.status,
    reason: result.reason,
    schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
  };
}

let sectorWorkerRunning = false;
let lastSectorRunIso: string | null = null;
let lastSectorError: string | null = null;

export function getHiloSectorWorkerStatus(
  eligibleSymbols: string[],
  filePath = HILO_SECTOR_MAP_PATH
): HiloSectorWorkerStatus {
  const mapFile = loadHiloSectorMap(filePath);
  let classified = 0;
  let unclassified = 0;
  let temporarilyFailed = 0;
  let notYetProcessed = 0;

  for (const sym of eligibleSymbols) {
    const entry = mapFile.entries[sym];
    if (!entry) notYetProcessed++;
    else if (entry.status === 'classified') classified++;
    else if (entry.status === 'unclassified') unclassified++;
    else temporarilyFailed++;
  }

  return {
    isRunning: sectorWorkerRunning,
    totalEligible: eligibleSymbols.length,
    classified,
    unclassified,
    temporarilyFailed,
    notYetProcessed,
    lastSuccessfulRun: lastSectorRunIso,
    lastError: lastSectorError,
  };
}

export async function runHiloSectorBatch(
  items: { symbol: string; name: string; exchange?: string }[],
  options: {
    filePath?: string;
    fetchImpl?: typeof fetch;
    concurrency?: number;
    stopAfterBatches?: number;
  } = {}
): Promise<{
  processed: number;
  classified: number;
  errors: number;
  interrupted: boolean;
  stats: HiloSectorRunStats;
}> {
  const startedAt = new Date().toISOString();
  const stats: HiloSectorRunStats = {
    runId: `sector-${Date.now()}`,
    startedAt,
    endedAt: startedAt,
    cacheHitsClassified: 0,
    cacheHitsUnclassified: 0,
    symbolsRequiringLookup: 0,
    httpRequests: 0,
    normalizationRequests: 0,
    retries: 0,
    successfulResponses: 0,
    unclassifiedResponses: 0,
    rateLimit429s: 0,
    transientErrors: 0,
  };

  if (sectorWorkerRunning) {
    return { processed: 0, classified: 0, errors: 0, interrupted: false, stats };
  }
  sectorWorkerRunning = true;
  const filePath = options.filePath ?? HILO_SECTOR_MAP_PATH;
  const concurrency = options.concurrency ?? 5;
  const mapFile = loadHiloSectorMap(filePath);

  let processed = 0;
  let classified = 0;
  let errors = 0;
  let interrupted = false;
  let batchesRun = 0;

  try {
    const staleItems: typeof items = [];
    for (const it of items) {
      const existing = mapFile.entries[it.symbol];
      if (isSectorEntryFresh(existing)) {
        if (existing.status === 'classified') stats.cacheHitsClassified++;
        else stats.cacheHitsUnclassified++;
      } else {
        if (existing?.status === 'error') stats.retries++;
        stats.symbolsRequiringLookup++;
        staleItems.push(it);
      }
    }

    for (let i = 0; i < staleItems.length; i += concurrency) {
      if (options.stopAfterBatches !== undefined && batchesRun >= options.stopAfterBatches) {
        interrupted = true;
        break;
      }
      const chunk = staleItems.slice(i, i + concurrency);
      await Promise.all(
        chunk.map(async (it) => {
          const res = await fetchYahooSectorForSymbol(it.symbol, {
            fetchImpl: options.fetchImpl,
            stats,
          });
          mapFile.entries[it.symbol] = mergeSectorEntry(
            mapFile.entries[it.symbol],
            it.symbol,
            it.name,
            it.exchange,
            res
          );
          processed++;
          if (res.status === 'classified') classified++;
          if (res.status === 'error') errors++;
        })
      );
      batchesRun++;
      if (batchesRun % 10 === 0) {
        stats.endedAt = new Date().toISOString();
        mapFile.lastRunStats = stats;
        saveHiloSectorMap(mapFile, filePath);
      }
    }
    stats.endedAt = new Date().toISOString();
    mapFile.lastRunStats = stats;
    saveHiloSectorMap(mapFile, filePath);
    lastSectorRunIso = stats.endedAt;
    lastSectorError = null;
  } catch (err: any) {
    lastSectorError = err?.message || 'Sector worker failed';
  } finally {
    sectorWorkerRunning = false;
  }

  return { processed, classified, errors, interrupted, stats };
}

export interface HiloSectorRow {
  sectorId: SectorId | 'UNCLASSIFIED';
  label: string;
  evaluatedCount: number;
  intradayHighs: number;
  intradayHighPct: number | null;
  intradayLows: number;
  intradayLowPct: number | null;
  intradayNet: number;
  closingHighs: number;
  closingHighPct: number | null;
  closingLows: number;
  closingLowPct: number | null;
  closingNet: number;
}

export function aggregateHiloSectors(
  record: HiloDailyRecord,
  sectorMap: HiloSectorMapFile
): {
  rows: HiloSectorRow[];
  classificationCoverage: number;
  classifiedEvaluated: number;
  totalEvaluated: number;
} {
  const iHighSet = new Set(record.intradayHighSymbols);
  const iLowSet = new Set(record.intradayLowSymbols);
  const cHighSet = new Set(record.closingHighSymbols);
  const cLowSet = new Set(record.closingLowSymbols);

  const buckets = new Map<
    SectorId | 'UNCLASSIFIED',
    { eval: number; iH: number; iL: number; cH: number; cL: number }
  >();
  for (const s of ALL_GICS_SECTORS) {
    buckets.set(s, { eval: 0, iH: 0, iL: 0, cH: 0, cL: 0 });
  }
  buckets.set('UNCLASSIFIED', { eval: 0, iH: 0, iL: 0, cH: 0, cL: 0 });

  let classifiedEvaluated = 0;
  for (const sym of record.evaluatedSymbols) {
    const entry = sectorMap.entries[sym];
    const key: SectorId | 'UNCLASSIFIED' =
      entry && entry.status === 'classified' && entry.sector ? entry.sector : 'UNCLASSIFIED';
    if (key !== 'UNCLASSIFIED') classifiedEvaluated++;
    const b = buckets.get(key)!;
    b.eval++;
    if (iHighSet.has(sym)) b.iH++;
    if (iLowSet.has(sym)) b.iL++;
    if (cHighSet.has(sym)) b.cH++;
    if (cLowSet.has(sym)) b.cL++;
  }

  const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null);
  const rows: HiloSectorRow[] = [...ALL_GICS_SECTORS, 'UNCLASSIFIED' as const].map((key) => {
    const b = buckets.get(key)!;
    return {
      sectorId: key,
      label: key === 'UNCLASSIFIED' ? 'Unclassified' : HILO_SECTOR_LABELS[key],
      evaluatedCount: b.eval,
      intradayHighs: b.iH,
      intradayHighPct: pct(b.iH, b.eval),
      intradayLows: b.iL,
      intradayLowPct: pct(b.iL, b.eval),
      intradayNet: b.iH - b.iL,
      closingHighs: b.cH,
      closingHighPct: pct(b.cH, b.eval),
      closingLows: b.cL,
      closingLowPct: pct(b.cL, b.eval),
      closingNet: b.cH - b.cL,
    };
  });

  const totalEvaluated = record.evaluatedSymbols.length;
  return {
    rows,
    classificationCoverage: totalEvaluated > 0 ? classifiedEvaluated / totalEvaluated : 0,
    classifiedEvaluated,
    totalEvaluated,
  };
}

export interface HiloSectorHistoryPoint {
  date: string;
  isMissing: boolean;
  evaluatedCount: number | null;
  closingHighs: number | null;
  closingLows: number | null;
  netNewHighsPct: number | null;
}

export function buildHiloSectorHistory(
  history: HiloBreadthHistoryFile,
  calendarDates: string[] | null,
  sectorMap: HiloSectorMapFile,
  sectorId: SectorId | 'UNCLASSIFIED',
  period: HiloHistoryPeriod
): {
  sectorId: SectorId | 'UNCLASSIFIED';
  label: string;
  period: HiloHistoryPeriod;
  returnedSessions: number;
  series: HiloSectorHistoryPoint[];
} {
  const requestedSessions = HILO_PERIOD_SESSIONS[period];
  const records = [...history.records].sort((a, b) => a.date.localeCompare(b.date));
  const label = sectorId === 'UNCLASSIFIED' ? 'Unclassified' : HILO_SECTOR_LABELS[sectorId];
  if (records.length === 0) {
    return { sectorId, label, period, returnedSessions: 0, series: [] };
  }

  const byDate = new Map<string, HiloDailyRecord>();
  for (const r of records) byDate.set(r.date, r);

  const firstDate = records[0].date;
  const lastDate = records[records.length - 1].date;
  const timeline =
    calendarDates && calendarDates.length > 0
      ? calendarDates.filter((d) => d >= firstDate && d <= lastDate).sort()
      : records.map((r) => r.date);

  const slicedDates = timeline.slice(Math.max(0, timeline.length - requestedSessions));
  const series: HiloSectorHistoryPoint[] = slicedDates.map((date) => {
    const rec = byDate.get(date);
    if (!rec || !rec.isComplete || !rec.isMature) {
      return {
        date,
        isMissing: !rec,
        evaluatedCount: null,
        closingHighs: null,
        closingLows: null,
        netNewHighsPct: null,
      };
    }

    const cHighSet = new Set(rec.closingHighSymbols);
    const cLowSet = new Set(rec.closingLowSymbols);
    let evalCount = 0;
    let cH = 0;
    let cL = 0;

    for (const sym of rec.evaluatedSymbols) {
      const entry = sectorMap.entries[sym];
      const key: SectorId | 'UNCLASSIFIED' =
        entry && entry.status === 'classified' && entry.sector ? entry.sector : 'UNCLASSIFIED';
      if (key !== sectorId) continue;
      evalCount++;
      if (cHighSet.has(sym)) cH++;
      if (cLowSet.has(sym)) cL++;
    }

    return {
      date,
      isMissing: false,
      evaluatedCount: evalCount,
      closingHighs: cH,
      closingLows: cL,
      netNewHighsPct: evalCount > 0 ? ((cH - cL) / evalCount) * 100 : null,
    };
  });

  return {
    sectorId,
    label,
    period,
    returnedSessions: series.length,
    series,
  };
}
