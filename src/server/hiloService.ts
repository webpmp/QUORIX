import fs from 'node:fs';
import path from 'node:path';
import {
  getAlpacaActiveAssets,
  getAlpacaMultiHistoricalBars,
  type AlpacaAsset,
  type AlpacaBar,
  type AlpacaProviderConfig,
  getAlpacaConfig,
} from './alpacaService';
import { getEligibleUsCommonStocks } from './unusualActivityService';

export const NASDAQ_LISTED_URL = 'https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt';
export const OTHER_LISTED_URL = 'https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt';
export const DEFAULT_DIRECTORY_CACHE_PATH = path.resolve(
  process.cwd(),
  '.cache',
  'nasdaq-trader-directory.json'
);

export const HILO_MIN_PRIOR_SESSIONS = 251;
export const HILO_MIN_TOTAL_SESSIONS = 252;
export const HILO_APPROACHING_THRESHOLD = 0.03;
export const HILO_COMPLETENESS_THRESHOLD = 0.95;
export const HILO_BATCH_SIZE = 35;
export const HILO_CONCURRENCY = 5;

export type HiloExclusionReason =
  | 'etf_directory_flag'
  | 'test_issue'
  | 'etn_name'
  | 'cef_name'
  | 'etp_name'
  | 'preferred_stock'
  | 'notes_debt'
  | 'warrants'
  | 'rights'
  | 'units'
  | 'spac'
  | 'ambiguous_directory'
  | 'missing_from_directory';

export interface NasdaqTraderRecord {
  symbol: string;
  securityName: string;
  etf: boolean;
  testIssue: boolean;
  source: 'nasdaqlisted' | 'otherlisted';
}

export interface NasdaqTraderDirectory {
  retrievedAt: string;
  source: 'live' | 'cache';
  records: Record<string, NasdaqTraderRecord>;
  duplicates: string[];
  malformedCount: number;
}

export interface HiloExcludedSymbol {
  symbol: string;
  name: string;
  reason: HiloExclusionReason;
}

export interface HiloIncludedSymbol {
  symbol: string;
  name: string;
  exchange?: string;
}

export interface HiloUniverseReport {
  originalEligibleCount: number;
  retainedCount: number;
  excludedCount: number;
  exclusionCounts: Record<HiloExclusionReason, number>;
  retained: HiloIncludedSymbol[];
  excluded: HiloExcludedSymbol[];
  ambiguous: HiloExcludedSymbol[];
  directorySource: 'live' | 'cache';
  directoryRetrievedAt: string;
}

export type HiloEvaluationStatus =
  | 'evaluated'
  | 'insufficient_history'
  | 'missing_data'
  | 'invalid_data';

export interface HiloSymbolEvaluation {
  symbol: string;
  status: HiloEvaluationStatus;
  skipReason?: string;
  sessionDate?: string;
  barCount: number;
  close?: number;
  high?: number;
  low?: number;
  priorHigh251?: number;
  priorLow251?: number;
  priorCloseHigh251?: number;
  priorCloseLow251?: number;
  isNewIntradayHigh: boolean;
  isNewIntradayLow: boolean;
  isNewClosingHigh: boolean;
  isNewClosingLow: boolean;
  isApproachingHigh: boolean;
  isApproachingLow: boolean;
}

export interface HiloBreadthMetrics {
  newHighs: number;
  newLows: number;
  netNewHighs: number;
  highLowRatio: number | null;
}

export interface HiloCalculationResult {
  asOfDate: string | null;
  feed: 'sip';
  adjustment: 'split';
  eligibleUniverseCount: number;
  sufficientHistoryCount: number;
  evaluatedCount: number;
  skippedCount: number;
  insufficientHistoryCount: number;
  missingOrInvalidCount: number;
  coverage: number;
  isComplete: boolean;
  intraday: HiloBreadthMetrics;
  closing: HiloBreadthMetrics;
  approachingHighCount: number;
  approachingLowCount: number;
  rows: HiloSymbolEvaluation[];
  benchmarkStats: {
    requestCount: number;
    retryCount: number;
    rateLimitCount: number;
    totalBarsRetrieved: number;
    responseBytes: number;
    elapsedMs: number;
  };
}

function normalizeSymbol(raw: string): string {
  return raw.trim().toUpperCase();
}

export function parseNasdaqListed(text: string): {
  records: NasdaqTraderRecord[];
  malformedCount: number;
} {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const records: NasdaqTraderRecord[] = [];
  let malformedCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && line.startsWith('Symbol|')) continue;
    if (line.startsWith('File Creation Time:')) continue;

    const cols = line.split('|');
    if (cols.length < 7) {
      malformedCount++;
      continue;
    }
    const symbol = normalizeSymbol(cols[0]);
    if (!symbol) {
      malformedCount++;
      continue;
    }
    records.push({
      symbol,
      securityName: (cols[1] || '').trim(),
      testIssue: (cols[3] || '').trim().toUpperCase() === 'Y',
      etf: (cols[6] || '').trim().toUpperCase() === 'Y',
      source: 'nasdaqlisted',
    });
  }

  return { records, malformedCount };
}

export function parseOtherListed(text: string): {
  records: NasdaqTraderRecord[];
  malformedCount: number;
} {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const records: NasdaqTraderRecord[] = [];
  let malformedCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && line.startsWith('ACT Symbol|')) continue;
    if (line.startsWith('File Creation Time:')) continue;

    const cols = line.split('|');
    if (cols.length < 7) {
      malformedCount++;
      continue;
    }
    const rawSym = (cols[7] || cols[0] || '').trim();
    const symbol = normalizeSymbol(rawSym);
    if (!symbol) {
      malformedCount++;
      continue;
    }
    records.push({
      symbol,
      securityName: (cols[1] || '').trim(),
      etf: (cols[4] || '').trim().toUpperCase() === 'Y',
      testIssue: (cols[6] || '').trim().toUpperCase() === 'Y',
      source: 'otherlisted',
    });
  }

  return { records, malformedCount };
}

export function buildDirectoryMap(
  nasdaqRecords: NasdaqTraderRecord[],
  otherRecords: NasdaqTraderRecord[],
  malformedCount: number,
  retrievedAt: string,
  source: 'live' | 'cache'
): NasdaqTraderDirectory {
  const records: Record<string, NasdaqTraderRecord> = {};
  const duplicates = new Set<string>();

  for (const rec of [...nasdaqRecords, ...otherRecords]) {
    const existing = records[rec.symbol];
    if (existing) {
      duplicates.add(rec.symbol);
      // Conservative merge: if either record marks ETF or testIssue, preserve true
      records[rec.symbol] = {
        ...existing,
        etf: existing.etf || rec.etf,
        testIssue: existing.testIssue || rec.testIssue,
        securityName: existing.securityName || rec.securityName,
      };
    } else {
      records[rec.symbol] = rec;
    }
  }

  return {
    retrievedAt,
    source,
    records,
    duplicates: Array.from(duplicates),
    malformedCount,
  };
}

export async function loadNasdaqTraderDirectory(options: {
  fetchImpl?: typeof fetch;
  cachePath?: string;
} = {}): Promise<NasdaqTraderDirectory> {
  const fetchFn = options.fetchImpl ?? fetch;
  const cachePath = options.cachePath ?? DEFAULT_DIRECTORY_CACHE_PATH;

  try {
    const [nasdaqRes, otherRes] = await Promise.all([
      fetchFn(NASDAQ_LISTED_URL, { signal: AbortSignal.timeout(15_000) }),
      fetchFn(OTHER_LISTED_URL, { signal: AbortSignal.timeout(15_000) }),
    ]);

    if (!nasdaqRes.ok || !otherRes.ok) {
      throw new Error(`Directory HTTP error: ${nasdaqRes.status} / ${otherRes.status}`);
    }

    const [nasdaqText, otherText] = await Promise.all([nasdaqRes.text(), otherRes.text()]);
    const p1 = parseNasdaqListed(nasdaqText);
    const p2 = parseOtherListed(otherText);

    if (p1.records.length < 100 || p2.records.length < 100) {
      throw new Error(
        `Malformed or incomplete directory download (nasdaq=${p1.records.length}, other=${p2.records.length})`
      );
    }

    const directory = buildDirectoryMap(
      p1.records,
      p2.records,
      p1.malformedCount + p2.malformedCount,
      new Date().toISOString(),
      'live'
    );

    try {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      const tmpPath = `${cachePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(directory), 'utf8');
      fs.renameSync(tmpPath, cachePath);
    } catch {
      // Non-fatal cache write error
    }

    return directory;
  } catch (liveErr: any) {
    if (fs.existsSync(cachePath)) {
      try {
        const raw = fs.readFileSync(cachePath, 'utf8');
        const cached = JSON.parse(raw) as NasdaqTraderDirectory;
        if (cached && cached.records && Object.keys(cached.records).length >= 200) {
          return {
            ...cached,
            source: 'cache',
          };
        }
      } catch {
        // Fall through to fail-closed error
      }
    }
    throw new Error(
      `HILO universe classification unavailable: failed to fetch Nasdaq Trader directory (${liveErr?.message || 'unknown error'}) and no valid cache exists.`
    );
  }
}

const ETN_NAME_RE =
  /\b(ETN|ETNS|EXCHANGE[- ]TRADED NOTE|EXCHANGE[- ]TRADED NOTES|ETRACS|IPATH|MICROSECTORS)\b/i;
const CEF_NAME_RE =
  /\b(CLOSED[- ]END|SHARES OF BENEFICIAL INTEREST|MUNICIPAL .*FUND|INCOME FUND|OPPORTUNITIES FUND|TERM FUND|TAX[- ]ADVANTAGED .*FUND|PREFERRED AND INCOME .*FUND)\b/i;
const ETP_NAME_RE =
  /\b(ETF|ETFS|EXCHANGE[- ]TRADED FUND|EXCHANGE[- ]TRADED PRODUCT|PROSHARES|ULTRASHORT|DIREXION|GRANITESHARES|ROUNDHILL|DEFIANCE|YIELDMAX|ISHARES|SPDR|VANECK|WISDOMTREE|GLOBAL X|FIRST TRUST)\b/i;
const PREFERRED_NAME_RE =
  /\bPREFERRED\s+(STOCK|SHARES?|EQUITY|SECURITY|SECURITIES|CLASS\s+[A-Z])\b|\bPREFERENCE\s+SHARES?\b|\b(CUMULATIVE|PERPETUAL|CONVERTIBLE|REDEEMABLE|FIXED[- ]TO[- ]FLOATING)\s+PREFERRED\b/i;

export const HILO_VERIFIED_EQUITY_ALLOWLIST = new Set<string>([
  // Verified REITs incorrectly matched by Nasdaq Trader "Common Shares of Beneficial Interest"
  'AMH',
  'PEB',
  'CLDT',
  'UE',
  'CDP',
  'NLOP',
  'IHT',
  'VMRK',
  'PMT',
  // Verified operating/holding companies incorrectly matched by CEF_NAME_RE
  'CODI',
  'DXR',
  // Verified primary equity ADRs whose underlying share class is preferred
  'ITUB',
  'AVAL',
  'PBR.A',
]);
const NOTES_DEBT_RE =
  /\b(SENIOR NOTES|SUBORDINATED NOTES|SUBORDINATED DEBENTURES|JUNIOR SUBORDINATED|FIXED RATE .*NOTES|FLOATING RATE .*NOTES|NOTES DUE \d{4}|DEBENTURES DUE \d{4})\b/i;
const WARRANTS_RE = /\bWARRANTS?\b/i;
const RIGHTS_RE = /[-–]\s*RIGHTS?\b|\bRIGHTS,\s*EACH ENTITLING\b/i;
const UNITS_RE = /[-–]\s*UNITS?\b|\bUNITS,\s*EACH CONSISTING\b|\bHOLDING L\.P\.\s+UNITS\b/i;
const SPAC_RE = /\bACQUISITION CORP(\.|ORATION)?\b|\bACQUISITION CO\.\b|\bBLANK CHECK\b/i;

export function classifyNameExclusion(name: string): HiloExclusionReason | null {
  if (!name) return null;
  if (ETN_NAME_RE.test(name)) return 'etn_name';
  if (CEF_NAME_RE.test(name)) return 'cef_name';
  if (ETP_NAME_RE.test(name)) return 'etp_name';
  if (PREFERRED_NAME_RE.test(name)) return 'preferred_stock';
  if (NOTES_DEBT_RE.test(name)) return 'notes_debt';
  if (WARRANTS_RE.test(name)) return 'warrants';
  if (RIGHTS_RE.test(name)) return 'rights';
  if (UNITS_RE.test(name)) return 'units';
  if (SPAC_RE.test(name)) return 'spac';
  return null;
}

export async function getHiloEligibleUniverse(options: {
  fetchImpl?: typeof fetch;
  cachePath?: string;
  eligibleSymbols?: string[];
  assets?: AlpacaAsset[];
} = {}): Promise<HiloUniverseReport> {
  const [directory, baseSymbols, assetsRes] = await Promise.all([
    loadNasdaqTraderDirectory({
      fetchImpl: options.fetchImpl,
      cachePath: options.cachePath,
    }),
    options.eligibleSymbols ? Promise.resolve(options.eligibleSymbols) : getEligibleUsCommonStocks(),
    options.assets
      ? Promise.resolve({ success: true, data: options.assets })
      : getAlpacaActiveAssets(),
  ]);

  const assetMap = new Map<string, AlpacaAsset>();
  if (assetsRes.success && Array.isArray(assetsRes.data)) {
    for (const a of assetsRes.data) {
      assetMap.set(normalizeSymbol(a.symbol), a);
    }
  }

  const duplicateSet = new Set(directory.duplicates);
  const retained: HiloIncludedSymbol[] = [];
  const excluded: HiloExcludedSymbol[] = [];
  const ambiguous: HiloExcludedSymbol[] = [];
  const exclusionCounts: Record<HiloExclusionReason, number> = {
    etf_directory_flag: 0,
    test_issue: 0,
    etn_name: 0,
    cef_name: 0,
    etp_name: 0,
    preferred_stock: 0,
    notes_debt: 0,
    warrants: 0,
    rights: 0,
    units: 0,
    spac: 0,
    ambiguous_directory: 0,
    missing_from_directory: 0,
  };

  for (const rawSym of baseSymbols) {
    const symbol = normalizeSymbol(rawSym);
    const asset = assetMap.get(symbol);
    const dirRec = directory.records[symbol];
    const name = asset?.name || dirRec?.securityName || '';

    if (!dirRec) {
      exclusionCounts.missing_from_directory++;
      const item: HiloExcludedSymbol = { symbol, name, reason: 'missing_from_directory' };
      excluded.push(item);
      ambiguous.push(item);
      continue;
    }

    if (dirRec.testIssue) {
      exclusionCounts.test_issue++;
      excluded.push({ symbol, name, reason: 'test_issue' });
      continue;
    }

    if (dirRec.etf) {
      exclusionCounts.etf_directory_flag++;
      excluded.push({ symbol, name, reason: 'etf_directory_flag' });
      continue;
    }

    if (duplicateSet.has(symbol)) {
      exclusionCounts.ambiguous_directory++;
      const item: HiloExcludedSymbol = { symbol, name, reason: 'ambiguous_directory' };
      excluded.push(item);
      ambiguous.push(item);
      continue;
    }

    if (HILO_VERIFIED_EQUITY_ALLOWLIST.has(symbol)) {
      retained.push({ symbol, name, exchange: asset?.exchange });
      continue;
    }

    const nameReason =
      classifyNameExclusion(asset?.name || '') || classifyNameExclusion(dirRec.securityName || '');
    if (nameReason) {
      exclusionCounts[nameReason]++;
      excluded.push({ symbol, name, reason: nameReason });
      continue;
    }

    retained.push({ symbol, name, exchange: asset?.exchange });
  }

  return {
    originalEligibleCount: baseSymbols.length,
    retainedCount: retained.length,
    excludedCount: excluded.length,
    exclusionCounts,
    retained,
    excluded,
    ambiguous,
    directorySource: directory.source,
    directoryRetrievedAt: directory.retrievedAt,
  };
}

export function evaluateSymbolBars(symbol: string, bars: AlpacaBar[] | null | undefined): HiloSymbolEvaluation {
  if (!Array.isArray(bars) || bars.length === 0) {
    return {
      symbol,
      status: 'missing_data',
      skipReason: 'No historical bars returned',
      barCount: 0,
      isNewIntradayHigh: false,
      isNewIntradayLow: false,
      isNewClosingHigh: false,
      isNewClosingLow: false,
      isApproachingHigh: false,
      isApproachingLow: false,
    };
  }

  if (bars.length < HILO_MIN_TOTAL_SESSIONS) {
    return {
      symbol,
      status: 'insufficient_history',
      skipReason: `Only ${bars.length} sessions available (requires ${HILO_MIN_TOTAL_SESSIONS})`,
      barCount: bars.length,
      isNewIntradayHigh: false,
      isNewIntradayLow: false,
      isNewClosingHigh: false,
      isNewClosingLow: false,
      isApproachingHigh: false,
      isApproachingLow: false,
    };
  }

  const windowBars = bars.slice(bars.length - HILO_MIN_TOTAL_SESSIONS);
  const prior251 = windowBars.slice(0, HILO_MIN_PRIOR_SESSIONS);
  const todayBar = windowBars[HILO_MIN_PRIOR_SESSIONS];

  const isValidBar = (b: AlpacaBar) =>
    typeof b?.h === 'number' &&
    typeof b?.l === 'number' &&
    typeof b?.c === 'number' &&
    Number.isFinite(b.h) &&
    Number.isFinite(b.l) &&
    Number.isFinite(b.c) &&
    b.h > 0 &&
    b.l > 0 &&
    b.c > 0 &&
    b.h >= b.l;

  if (!isValidBar(todayBar) || prior251.some((b) => !isValidBar(b))) {
    return {
      symbol,
      status: 'invalid_data',
      skipReason: 'Invalid or non-positive OHLC price in 252-session window',
      barCount: bars.length,
      isNewIntradayHigh: false,
      isNewIntradayLow: false,
      isNewClosingHigh: false,
      isNewClosingLow: false,
      isApproachingHigh: false,
      isApproachingLow: false,
    };
  }

  let priorHigh251 = -Infinity;
  let priorLow251 = Infinity;
  let priorCloseHigh251 = -Infinity;
  let priorCloseLow251 = Infinity;

  for (const b of prior251) {
    if (b.h > priorHigh251) priorHigh251 = b.h;
    if (b.l < priorLow251) priorLow251 = b.l;
    if (b.c > priorCloseHigh251) priorCloseHigh251 = b.c;
    if (b.c < priorCloseLow251) priorCloseLow251 = b.c;
  }

  const isNewIntradayHigh = todayBar.h > priorHigh251;
  const isNewIntradayLow = todayBar.l < priorLow251;
  const isNewClosingHigh = todayBar.c > priorCloseHigh251;
  const isNewClosingLow = todayBar.c < priorCloseLow251;

  const isApproachingHigh =
    !isNewIntradayHigh &&
    todayBar.c <= priorHigh251 &&
    (priorHigh251 - todayBar.c) / priorHigh251 <= HILO_APPROACHING_THRESHOLD;

  const isApproachingLow =
    !isNewIntradayLow &&
    todayBar.c >= priorLow251 &&
    (todayBar.c - priorLow251) / priorLow251 <= HILO_APPROACHING_THRESHOLD;

  return {
    symbol,
    status: 'evaluated',
    sessionDate: todayBar.t ? todayBar.t.slice(0, 10) : undefined,
    barCount: bars.length,
    close: todayBar.c,
    high: todayBar.h,
    low: todayBar.l,
    priorHigh251,
    priorLow251,
    priorCloseHigh251,
    priorCloseLow251,
    isNewIntradayHigh,
    isNewIntradayLow,
    isNewClosingHigh,
    isNewClosingLow,
    isApproachingHigh,
    isApproachingLow,
  };
}

export function aggregateHiloEvaluations(
  rows: HiloSymbolEvaluation[],
  eligibleUniverseCount: number,
  benchmarkStats: HiloCalculationResult['benchmarkStats']
): HiloCalculationResult {
  const dateCounts = new Map<string, number>();
  for (const row of rows) {
    if (row.status === 'evaluated' && row.sessionDate) {
      dateCounts.set(row.sessionDate, (dateCounts.get(row.sessionDate) || 0) + 1);
    }
  }

  let asOfDate: string | null = null;
  let maxDateCount = 0;
  for (const [d, c] of dateCounts.entries()) {
    if (c > maxDateCount || (c === maxDateCount && (!asOfDate || d > asOfDate))) {
      maxDateCount = c;
      asOfDate = d;
    }
  }

  let evaluatedCount = 0;
  let insufficientHistoryCount = 0;
  let missingOrInvalidCount = 0;
  let intradayHighs = 0;
  let intradayLows = 0;
  let closingHighs = 0;
  let closingLows = 0;
  let approachingHighCount = 0;
  let approachingLowCount = 0;

  const normalizedRows: HiloSymbolEvaluation[] = rows.map((row) => {
    if (row.status === 'evaluated') {
      if (asOfDate && row.sessionDate !== asOfDate) {
        missingOrInvalidCount++;
        return {
          ...row,
          status: 'missing_data',
          skipReason: `Latest bar date (${row.sessionDate ?? 'unknown'}) does not match session ${asOfDate}`,
          isNewIntradayHigh: false,
          isNewIntradayLow: false,
          isNewClosingHigh: false,
          isNewClosingLow: false,
          isApproachingHigh: false,
          isApproachingLow: false,
        };
      }
      evaluatedCount++;
      if (row.isNewIntradayHigh) intradayHighs++;
      if (row.isNewIntradayLow) intradayLows++;
      if (row.isNewClosingHigh) closingHighs++;
      if (row.isNewClosingLow) closingLows++;
      if (row.isApproachingHigh) approachingHighCount++;
      if (row.isApproachingLow) approachingLowCount++;
    } else if (row.status === 'insufficient_history') {
      insufficientHistoryCount++;
    } else {
      missingOrInvalidCount++;
    }
    return row;
  });

  const sufficientHistoryCount = eligibleUniverseCount - insufficientHistoryCount;
  const skippedCount = insufficientHistoryCount + missingOrInvalidCount;
  const coverage = sufficientHistoryCount > 0 ? evaluatedCount / sufficientHistoryCount : 0;
  const isComplete = sufficientHistoryCount > 0 && coverage >= HILO_COMPLETENESS_THRESHOLD;

  return {
    asOfDate,
    feed: 'sip',
    adjustment: 'split',
    eligibleUniverseCount,
    sufficientHistoryCount,
    evaluatedCount,
    skippedCount,
    insufficientHistoryCount,
    missingOrInvalidCount,
    coverage,
    isComplete,
    intraday: {
      newHighs: intradayHighs,
      newLows: intradayLows,
      netNewHighs: intradayHighs - intradayLows,
      highLowRatio: intradayLows > 0 ? intradayHighs / intradayLows : null,
    },
    closing: {
      newHighs: closingHighs,
      newLows: closingLows,
      netNewHighs: closingHighs - closingLows,
      highLowRatio: closingLows > 0 ? closingHighs / closingLows : null,
    },
    approachingHighCount,
    approachingLowCount,
    rows: normalizedRows,
    benchmarkStats,
  };
}

export async function calculateHiloSnapshot(options: {
  symbols?: string[];
  startIso?: string;
  endIso?: string;
  config?: AlpacaProviderConfig;
  fetchImpl?: typeof fetch;
} = {}): Promise<HiloCalculationResult> {
  const startTime = Date.now();
  const config = options.config ?? getAlpacaConfig();

  let targetSymbols = options.symbols;
  if (!targetSymbols) {
    const universe = await getHiloEligibleUniverse({ fetchImpl: options.fetchImpl });
    targetSymbols = universe.retained.map((r) => r.symbol);
  }

  // ~385 calendar days guarantees >= 252 trading sessions
  const startIso =
    options.startIso ?? new Date(Date.now() - 385 * 24 * 3600 * 1000).toISOString();

  const batches: string[][] = [];
  for (let i = 0; i < targetSymbols.length; i += HILO_BATCH_SIZE) {
    batches.push(targetSymbols.slice(i, i + HILO_BATCH_SIZE));
  }

  const barsBySymbol = new Map<string, AlpacaBar[]>();
  let requestCount = 0;
  let retryCount = 0;
  let rateLimitCount = 0;
  let totalBarsRetrieved = 0;
  let responseBytes = 0;

  for (let i = 0; i < batches.length; i += HILO_CONCURRENCY) {
    const chunk = batches.slice(i, i + HILO_CONCURRENCY);
    await Promise.all(
      chunk.map(async (batch) => {
        let pageToken: string | undefined;
        do {
          requestCount++;
          const res = await getAlpacaMultiHistoricalBars(
            batch,
            {
              timeframe: '1Day',
              start: startIso,
              end: options.endIso,
              limit: 10000,
              feed: 'sip',
              adjustment: 'split',
              page_token: pageToken,
            },
            config,
            { fetchImpl: options.fetchImpl, maxRetries: 3 }
          );

          if (res.isRateLimited) {
            rateLimitCount++;
            retryCount++;
          }

          if (!res.success || !res.data?.bars) {
            break;
          }

          const rawJson = JSON.stringify(res.data);
          responseBytes += Buffer.byteLength(rawJson, 'utf8');

          for (const [sym, bars] of Object.entries(res.data.bars)) {
            if (!Array.isArray(bars)) continue;
            totalBarsRetrieved += bars.length;
            const existing = barsBySymbol.get(sym) || [];
            existing.push(...bars);
            barsBySymbol.set(sym, existing);
          }

          pageToken = res.data.next_page_token || undefined;
        } while (pageToken);
      })
    );
  }

  const rows = targetSymbols.map((sym) => evaluateSymbolBars(sym, barsBySymbol.get(sym)));
  return aggregateHiloEvaluations(rows, targetSymbols.length, {
    requestCount,
    retryCount,
    rateLimitCount,
    totalBarsRetrieved,
    responseBytes,
    elapsedMs: Date.now() - startTime,
  });
}
