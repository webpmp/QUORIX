import type {
  InstitutionalAccumulationRow,
  SectorClassificationCoverage,
  SectorId,
  SectorInsiderSentiment,
  SectorPerformancePeriod,
  SectorPeriodReturnPoint,
  SectorPriceHistoryPoint,
  SectorRotationItem,
  SectorRotationResponse,
} from '../types';
import {
  BENCHMARK_ETF,
  GICS_SECTORS,
  PERFORMANCE_PERIODS,
  aggregateInstitutionalBySector,
  buildSectorMarketPerformance,
  classifyInsiderSentiment,
  computePeriodReturn,
  finalizeMarketRankingsAndOverview,
  isBroadMarketOrMultiSectorFund,
  mapMarketSectorToGicsSector,
  mapSicToGicsSector,
  matchDirectSectorEtf,
  normalizeCompanyMatchKey,
  type ClassifiedSecurityMeta,
} from '../utils/sectorRotation';
import {
  ThreeSpreadError,
  fetchThreeSpreadJson,
  getComparableCohortSnapshot,
  isThreeSpreadConfigured,
  sanitizePeriodInput,
  type CohortSnapshot,
} from './threeSpreadService';
import { redactErrorMessage } from './apiCredentials';

const YAHOO_USER_AGENT = 'Mozilla/5.0 (compatible; QuorixTerminal/1.0)';
const YAHOO_TIMEOUT_MS = 10_000;
const MARKET_HISTORY_TTL_MS = 10 * 60_000; // 10 minutes
const SIC_INDEX_TTL_MS = 60 * 60_000; // 1 hour
const YAHOO_SECTOR_TTL_MS = 6 * 60 * 60_000; // 6 hours
const INSIDER_TTL_MS = 30 * 60_000; // 30 minutes
const MAX_CACHE_ENTRIES = 400;
const MAX_YAHOO_FALLBACK_LOOKUPS = 120;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const serviceCache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string, force = false): T | null {
  if (force) return null;
  const hit = serviceCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    serviceCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): T {
  if (serviceCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = serviceCache.keys().next().value;
    if (oldest) serviceCache.delete(oldest);
  }
  serviceCache.set(key, { expiresAt: Date.now() + ttlMs, value });
  return value;
}

export function clearSectorRotationCache(): void {
  serviceCache.clear();
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => next()));
  return results;
}

function shiftDaysIso(isoDate: string, deltaDays: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

/**
 * Fetches 1-year daily closing history for a US ETF ticker from Yahoo Finance's chart API
 * (the application's existing market-data provider). Returns date-sorted unique daily bars.
 */
async function fetchDailyEtfHistory(
  ticker: string,
  force = false
): Promise<{ bars: SectorPriceHistoryPoint[]; error: string | null }> {
  const symbol = ticker.trim().toUpperCase();
  if (!/^[A-Z]{1,6}$/.test(symbol)) {
    return { bars: [], error: 'Invalid ETF ticker.' };
  }

  const cacheKey = `etf-history:${symbol}`;
  const cached = getCached<{ bars: SectorPriceHistoryPoint[]; error: string | null }>(cacheKey, force);
  if (cached) return cached;

  const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?interval=1d&range=1y`;

  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': YAHOO_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(YAHOO_TIMEOUT_MS),
    });

    if (!resp.ok) {
      return {
        bars: [],
        error: `Market data provider returned HTTP ${resp.status} for ${symbol}.`,
      };
    }

    const json: any = await resp.json();
    const chartResult = json?.chart?.result?.[0];
    const timestamps: unknown = chartResult?.timestamp;
    const closes: unknown = chartResult?.indicators?.quote?.[0]?.close;

    if (!Array.isArray(timestamps) || !Array.isArray(closes) || timestamps.length === 0) {
      return { bars: [], error: `No historical price bars available for ${symbol}.` };
    }

    const byDate = new Map<string, number>();
    const len = Math.min(timestamps.length, closes.length);
    for (let i = 0; i < len; i++) {
      const ts = Number(timestamps[i]);
      const close = Number(closes[i]);
      if (!Number.isFinite(ts) || !Number.isFinite(close) || close <= 0) continue;
      const isoDate = new Date(ts * 1000).toISOString().slice(0, 10);
      byDate.set(isoDate, close);
    }

    const bars: SectorPriceHistoryPoint[] = Array.from(byDate.entries())
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([date, close]) => ({ date, close }));

    if (bars.length === 0) {
      return { bars: [], error: `No valid closing prices returned for ${symbol}.` };
    }

    return setCached(cacheKey, { bars, error: null }, MARKET_HISTORY_TTL_MS);
  } catch (err) {
    return {
      bars: [],
      error: redactErrorMessage(err, `Failed to retrieve market history for ${symbol}.`),
    };
  }
}

interface ThreeSpreadFilingLite {
  cik?: string | number | null;
  filer_name?: string | null;
  filer_tickers?: string[] | null;
  filer_sic?: string | number | null;
  sic?: string | number | null;
  form_type?: string | null;
}

interface SicRegistryEntry {
  cik: string;
  sic: string;
  ticker: string | null;
}

/**
 * Builds a normalized issuer-name -> SEC SIC index from recent 3spread 10-Q/10-K financial
 * filings via GET /v1/financials (returns filer_name, filer_tickers, and filer_sic).
 */
async function getThreeSpreadSicIndex(force = false): Promise<Map<string, SicRegistryEntry>> {
  const cacheKey = '3spread-sic-index';
  const cached = getCached<Map<string, SicRegistryEntry>>(cacheKey, force);
  if (cached) return cached;

  const index = new Map<string, SicRegistryEntry>();
  if (!isThreeSpreadConfigured()) {
    return index;
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  // Bounded 14-day windows across the recent quarterly reporting cycle
  const windows: Array<{ start: string; end: string }> = [];
  for (let offset = 0; offset < 56; offset += 14) {
    windows.push({
      start: shiftDaysIso(todayIso, -(offset + 13)),
      end: shiftDaysIso(todayIso, -offset),
    });
  }

  const queries: Array<{ formType: string; start: string; end: string }> = [];
  for (const w of windows) {
    queries.push({ formType: '10-Q', start: w.start, end: w.end });
  }
  for (const w of windows.slice(0, 2)) {
    queries.push({ formType: '10-K', start: w.start, end: w.end });
  }

  const batches = await runWithConcurrency(queries, 4, async (q) => {
    try {
      const res = await fetchThreeSpreadJson<{ data?: ThreeSpreadFilingLite[] }>('/v1/financials', {
        form_type: q.formType,
        accepted_start: q.start,
        accepted_end: q.end,
        limit: 100,
      });
      if (Array.isArray(res?.data)) return res.data;
      if (Array.isArray(res)) return res as ThreeSpreadFilingLite[];
      return [];
    } catch {
      return [];
    }
  });

  for (const batch of batches) {
    for (const row of batch) {
      const rawSic = row?.filer_sic ?? row?.sic;
      const sicDigits = rawSic !== null && rawSic !== undefined ? String(rawSic).replace(/\D/g, '') : '';
      if (!sicDigits) continue;
      const normKey = normalizeCompanyMatchKey(row?.filer_name);
      if (!normKey) continue;
      const ticker =
        Array.isArray(row?.filer_tickers) && row.filer_tickers.length > 0 && row.filer_tickers[0]
          ? String(row.filer_tickers[0]).trim().toUpperCase()
          : null;
      const cik = row?.cik !== undefined && row?.cik !== null ? String(row.cik).padStart(10, '0') : '';

      if (!index.has(normKey)) {
        index.set(normKey, { cik, sic: sicDigits, ticker });
      }
      if (ticker) {
        const tickerKey = `TICKER::${ticker}`;
        if (!index.has(tickerKey)) {
          index.set(tickerKey, { cik, sic: sicDigits, ticker });
        }
      }
    }
  }

  if (index.size > 0) {
    setCached(cacheKey, index, SIC_INDEX_TTL_MS);
  }
  return index;
}

interface YahooSectorLookupResult {
  sectorId: SectorId | null;
  ticker: string | null;
  isFundOrEtf: boolean;
}

function hasReasonableNameOverlap(queryKey: string, candidateName: string): boolean {
  const candKey = normalizeCompanyMatchKey(candidateName);
  if (!queryKey || !candKey) return false;
  if (queryKey === candKey || candKey.startsWith(queryKey) || queryKey.startsWith(candKey)) {
    return true;
  }
  const qTokens = queryKey.split(' ').filter((t) => t.length >= 2);
  const cTokens = new Set(candKey.split(' ').filter((t) => t.length >= 2));
  if (qTokens.length === 0 || cTokens.size === 0) return false;
  // Require the primary distinguishing token (first token) to match
  return cTokens.has(qTokens[0]);
}

/**
 * Bounded fallback lookup via Yahoo Finance Search for operating equities not matched
 * by the 3spread SEC SIC index. Explicitly rejects ETFs/funds so they remain Unclassified.
 */
async function lookupYahooEquitySector(
  issuerName: string,
  knownTicker?: string | null
): Promise<YahooSectorLookupResult> {
  const normKey = normalizeCompanyMatchKey(issuerName);
  const cacheKey = `yahoo-sector:${knownTicker || normKey}`;
  const cached = getCached<YahooSectorLookupResult>(cacheKey, false);
  if (cached) return cached;

  const queryTerm = (knownTicker || normKey || issuerName).trim().slice(0, 60);
  if (!queryTerm) {
    return { sectorId: null, ticker: null, isFundOrEtf: false };
  }

  try {
    const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      queryTerm
    )}&quotesCount=5&newsCount=0`;
    const resp = await fetch(url, {
      headers: {
        'User-Agent': YAHOO_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(6_000),
    });

    if (!resp.ok) {
      return { sectorId: null, ticker: null, isFundOrEtf: false };
    }

    const json: any = await resp.json();
    const quotes: any[] = Array.isArray(json?.quotes) ? json.quotes : [];

    // First look for an equity quote matching the issuer/ticker with a valid GICS sector
    for (const q of quotes) {
      const qType = String(q?.quoteType || '').toUpperCase();
      const qSymbol = typeof q?.symbol === 'string' ? q.symbol.trim().toUpperCase() : '';
      const qName = String(q?.longname || q?.shortname || '');

      if (qType === 'EQUITY') {
        const tickerMatches = knownTicker ? qSymbol === knownTicker.toUpperCase() : false;
        const nameMatches = hasReasonableNameOverlap(normKey, qName);
        if (!tickerMatches && !nameMatches) continue;

        const mappedSector = mapMarketSectorToGicsSector(q?.sector);
        if (mappedSector) {
          return setCached(
            cacheKey,
            {
              sectorId: mappedSector,
              ticker: /^[A-Z]{1,6}(?:[.-][A-Z])?$/.test(qSymbol) ? qSymbol : null,
              isFundOrEtf: false,
            },
            YAHOO_SECTOR_TTL_MS
          );
        }
      }
    }

    // If top match is explicitly an ETF / MUTUALFUND / INDEX, mark as unclassified fund
    const first = quotes[0];
    const firstType = String(first?.quoteType || '').toUpperCase();
    const isFund =
      firstType === 'ETF' ||
      firstType === 'MUTUALFUND' ||
      firstType === 'INDEX' ||
      firstType === 'CLOSEDENDFUND';

    return setCached(
      cacheKey,
      { sectorId: null, ticker: null, isFundOrEtf: isFund },
      YAHOO_SECTOR_TTL_MS
    );
  } catch {
    return { sectorId: null, ticker: null, isFundOrEtf: false };
  }
}

/**
 * Classifies institutional 13F cohort securities into the 11 GICS sectors using a
 * deterministic, auditable 4-step pipeline:
 * 1. Direct single-sector SPDR ETF match
 * 2. Explicit exclusion of broad-market / multi-sector ETFs and funds
 * 3. 3spread SEC filing SIC registry -> documented SIC-to-GICS mapping
 * 4. Bounded Yahoo Finance operating-equity sector fallback (top unmatched equities by USD value)
 * Unmatched or non-operating instruments remain explicitly Unclassified.
 */
async function classifyCohortSecurities(
  accumulation: InstitutionalAccumulationRow[],
  force = false
): Promise<Map<string, ClassifiedSecurityMeta>> {
  const result = new Map<string, ClassifiedSecurityMeta>();
  if (accumulation.length === 0) return result;

  const sicIndex = await getThreeSpreadSicIndex(force);
  const unmatchedCandidates: InstitutionalAccumulationRow[] = [];

  for (const sec of accumulation) {
    if (!sec.cusip || result.has(sec.cusip)) continue;

    // 1. Direct Select Sector SPDR ETF match
    const directEtfSector = matchDirectSectorEtf(sec.issuerName, sec.ticker);
    if (directEtfSector) {
      result.set(sec.cusip, {
        sectorId: directEtfSector,
        method: 'SECTOR_ETF',
        ticker: sec.ticker || null,
      });
      continue;
    }

    // 2. Broad-market / multi-sector ETFs, bond funds, and index trusts remain explicitly Unclassified
    if (isBroadMarketOrMultiSectorFund(sec.issuerName, sec.titleOfClass)) {
      result.set(sec.cusip, {
        sectorId: null,
        method: 'UNCLASSIFIED_FUND',
        ticker: sec.ticker || null,
      });
      continue;
    }

    // 3. 3spread SEC filing SIC index match
    const normKey = normalizeCompanyMatchKey(sec.issuerName);
    const sicEntry =
      (sec.ticker ? sicIndex.get(`TICKER::${sec.ticker.toUpperCase()}`) : undefined) ||
      (normKey ? sicIndex.get(normKey) : undefined);

    if (sicEntry) {
      const mapped = mapSicToGicsSector(sicEntry.sic, sec.issuerName);
      if (mapped) {
        result.set(sec.cusip, {
          sectorId: mapped,
          method: '3SPREAD_SIC',
          sic: sicEntry.sic,
          ticker: sec.ticker || sicEntry.ticker || null,
        });
        continue;
      }
      // Explicitly unassignable fund/SPAC SIC code (6722, 6726, 6770)
      if (sicEntry.sic === '6722' || sicEntry.sic === '6726' || sicEntry.sic === '6770') {
        result.set(sec.cusip, {
          sectorId: null,
          method: 'UNCLASSIFIED_FUND',
          sic: sicEntry.sic,
          ticker: sec.ticker || sicEntry.ticker || null,
        });
        continue;
      }
    }

    unmatchedCandidates.push(sec);
  }

  // 4. Bounded Yahoo Finance operating-equity fallback prioritized by institutional USD value
  const prioritized = [...unmatchedCandidates]
    .sort((a, b) => b.totalValueUsd - a.totalValueUsd)
    .slice(0, MAX_YAHOO_FALLBACK_LOOKUPS);

  await runWithConcurrency(prioritized, 6, async (sec) => {
    const lookup = await lookupYahooEquitySector(sec.issuerName, sec.ticker);
    if (lookup.sectorId) {
      result.set(sec.cusip, {
        sectorId: lookup.sectorId,
        method: 'MARKET_SECTOR',
        ticker: sec.ticker || lookup.ticker || null,
      });
    } else if (lookup.isFundOrEtf) {
      result.set(sec.cusip, {
        sectorId: null,
        method: 'UNCLASSIFIED_FUND',
        ticker: sec.ticker || null,
      });
    } else {
      result.set(sec.cusip, {
        sectorId: null,
        method: 'UNCLASSIFIED_UNKNOWN',
        ticker: sec.ticker || null,
      });
    }
  });

  // Remaining beyond bounded cap are recorded honestly as Unclassified
  for (const sec of unmatchedCandidates) {
    if (!result.has(sec.cusip)) {
      result.set(sec.cusip, {
        sectorId: null,
        method: 'UNCLASSIFIED_UNKNOWN',
        ticker: sec.ticker || null,
      });
    }
  }

  return result;
}

interface RawInsiderRatioPayload {
  sic?: string | null;
  since?: string | null;
  until?: string | null;
  buys_dollars?: number | string | null;
  sells_dollars?: number | string | null;
  buys_count?: number | string | null;
  sells_count?: number | string | null;
  buy_sell_ratio?: number | string | null;
}

function toFiniteNumberOrZero(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const n = Number(value.replace(/,/g, ''));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

async function fetchSingleSicInsiderRatio(
  sic: string,
  windowDays: number,
  force = false
): Promise<RawInsiderRatioPayload | null> {
  const cacheKey = `insider-sic:${sic}:${windowDays}`;
  const cached = getCached<RawInsiderRatioPayload | null>(cacheKey, force);
  if (cached !== null) return cached;

  try {
    const raw = await fetchThreeSpreadJson<any>('/v1/insiders/buy-sell-ratio', {
      sic,
      window_days: windowDays,
    });
    const payload: RawInsiderRatioPayload =
      raw?.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw;
    if (!payload || typeof payload !== 'object') {
      return setCached(cacheKey, null, INSIDER_TTL_MS);
    }
    return setCached(cacheKey, payload, INSIDER_TTL_MS);
  } catch (err) {
    if (err instanceof ThreeSpreadError && (err.requiresKey || err.rateLimited)) {
      throw err;
    }
    return null;
  }
}

/**
 * Aggregates Form 4 insider buying and selling across each GICS sector's documented
 * representative 4-digit SIC codes using 3spread's GET /v1/insiders/buy-sell-ratio.
 * Strictly separate from institutional 13F holdings.
 */
async function fetchSectorInsiderSentimentMap(
  windowDays: number,
  force = false
): Promise<{
  bySector: Record<SectorId, SectorInsiderSentiment>;
  anyAvailable: boolean;
  since: string | null;
  until: string | null;
  note: string;
}> {
  const makeUnavailable = (reason: string): SectorInsiderSentiment => ({
    available: false,
    windowDays,
    since: null,
    until: null,
    buysDollars: null,
    sellsDollars: null,
    buysCount: null,
    sellsCount: null,
    buySellRatio: null,
    sicCodesQueried: [],
    sicCodesWithActivity: 0,
    sentiment: 'UNAVAILABLE',
    unavailableReason: reason,
  });

  const bySector = {} as Record<SectorId, SectorInsiderSentiment>;

  if (!isThreeSpreadConfigured()) {
    const msg = 'Configure 3SPREAD API key in System Settings to enable Form 4 insider activity.';
    for (const s of GICS_SECTORS) {
      bySector[s.id] = makeUnavailable(msg);
    }
    return {
      bySector,
      anyAvailable: false,
      since: null,
      until: null,
      note: msg,
    };
  }

  const allUniqueSics = Array.from(
    new Set(GICS_SECTORS.flatMap((s) => [...s.representativeSics]))
  );

  const sicResultMap = new Map<string, RawInsiderRatioPayload | null>();
  let abortedReason: string | null = null;

  try {
    await runWithConcurrency(allUniqueSics, 6, async (sic) => {
      if (abortedReason) return;
      const data = await fetchSingleSicInsiderRatio(sic, windowDays, force);
      sicResultMap.set(sic, data);
    });
  } catch (err) {
    if (err instanceof ThreeSpreadError && err.requiresKey) {
      abortedReason = '3SPREAD API key required or rejected for Form 4 insider endpoints.';
    } else if (err instanceof ThreeSpreadError && err.rateLimited) {
      abortedReason = '3SPREAD API rate limit reached while querying Form 4 insider sentiment.';
    } else {
      abortedReason = redactErrorMessage(err, 'Unable to load Form 4 insider sentiment.');
    }
  }

  if (abortedReason && sicResultMap.size === 0) {
    for (const s of GICS_SECTORS) {
      bySector[s.id] = makeUnavailable(abortedReason);
    }
    return {
      bySector,
      anyAvailable: false,
      since: null,
      until: null,
      note: abortedReason,
    };
  }

  let globalSince: string | null = null;
  let globalUntil: string | null = null;
  let anyAvailable = false;

  for (const sector of GICS_SECTORS) {
    let buysDollars = 0;
    let sellsDollars = 0;
    let buysCount = 0;
    let sellsCount = 0;
    let sicsWithActivity = 0;
    let sectorSince: string | null = null;
    let sectorUntil: string | null = null;

    for (const sic of sector.representativeSics) {
      const payload = sicResultMap.get(sic);
      if (!payload) continue;
      if (payload.since && (!sectorSince || payload.since < sectorSince)) {
        sectorSince = payload.since;
      }
      if (payload.until && (!sectorUntil || payload.until > sectorUntil)) {
        sectorUntil = payload.until;
      }
      const bCount = Math.max(0, Math.round(toFiniteNumberOrZero(payload.buys_count)));
      const sCount = Math.max(0, Math.round(toFiniteNumberOrZero(payload.sells_count)));
      const bDollars = Math.max(0, toFiniteNumberOrZero(payload.buys_dollars));
      const sDollars = Math.max(0, toFiniteNumberOrZero(payload.sells_dollars));

      if (bCount > 0 || sCount > 0 || bDollars > 0 || sDollars > 0) {
        sicsWithActivity += 1;
        buysCount += bCount;
        sellsCount += sCount;
        buysDollars += bDollars;
        sellsDollars += sDollars;
      }
    }

    if (sectorSince && (!globalSince || sectorSince < globalSince)) globalSince = sectorSince;
    if (sectorUntil && (!globalUntil || sectorUntil > globalUntil)) globalUntil = sectorUntil;

    const totalDollars = buysDollars + sellsDollars;
    const totalTx = buysCount + sellsCount;
    const buySellRatio = totalDollars > 0 ? buysDollars / totalDollars : null;
    const sentiment = classifyInsiderSentiment({ buySellRatio, buysCount, sellsCount });
    const hasData = totalTx > 0 && totalDollars > 0;
    if (hasData) anyAvailable = true;

    bySector[sector.id] = {
      available: hasData,
      windowDays,
      since: sectorSince,
      until: sectorUntil,
      buysDollars: hasData ? buysDollars : null,
      sellsDollars: hasData ? sellsDollars : null,
      buysCount: hasData ? buysCount : null,
      sellsCount: hasData ? sellsCount : null,
      buySellRatio,
      sicCodesQueried: [...sector.representativeSics],
      sicCodesWithActivity: sicsWithActivity,
      sentiment,
      unavailableReason: !hasData
        ? `No qualifying Form 4 open-market insider transactions reported across representative SIC codes (${sector.representativeSics.join(
            ', '
          )}) in the last ${windowDays} days.`
        : totalTx < 3
        ? `Low sample size (${totalTx} transaction${totalTx === 1 ? '' : 's'}) across representative SIC codes; directional label withheld.`
        : null,
    };
  }

  return {
    bySector,
    anyAvailable,
    since: globalSince,
    until: globalUntil,
    note: anyAvailable
      ? `Form 4 open-market insider buy/sell dollar volume aggregated via 3spread over the trailing ${windowDays}-day window across representative 4-digit SEC SIC codes per sector. Separate from quarterly Form 13F institutional holdings.`
      : abortedReason ||
        `No qualifying Form 4 insider activity was returned across representative sector SIC codes for the trailing ${windowDays}-day window.`,
  };
}

function createEmptyCoverage(): SectorClassificationCoverage {
  return {
    totalSecuritiesInCohort: 0,
    classifiedSecuritiesCount: 0,
    unclassifiedSecuritiesCount: 0,
    unclassifiedFundOrEtfCount: 0,
    unclassifiedUnknownCount: 0,
    classifiedValueUsd: 0,
    unclassifiedValueUsd: 0,
    classifiedValuePct: null,
    threeSpreadSicMatchedCount: 0,
    marketSectorMatchedCount: 0,
    directSectorEtfMatchedCount: 0,
  };
}

export function sanitizeInsiderWindowDays(raw: unknown): number {
  const allowed = [30, 90, 180, 365];
  const parsed = Number(raw);
  if (allowed.includes(parsed)) return parsed;
  return 90;
}

/**
 * Orchestrates the complete Sector Rotation payload:
 * - Market Sector Performance (Yahoo Finance daily bars for 11 Select Sector SPDR ETFs vs SPY)
 * - Institutional Sector Positioning (3spread comparable-period Form 13F cohort aggregated by GICS sector)
 * - Insider Sector Sentiment (3spread Form 4 buy/sell ratios across representative sector SIC codes)
 *
 * Designed for graceful partial availability: if 3spread is unconfigured or rate-limited,
 * Market Sector Performance remains fully functional while institutional & insider sections
 * transparently report unavailability without fabricating values.
 */
export async function getSectorRotationData(params: {
  period?: string;
  windowDays?: number;
  force?: boolean;
}): Promise<SectorRotationResponse> {
  const requestedPeriod = sanitizePeriodInput(params.period);
  const windowDays = sanitizeInsiderWindowDays(params.windowDays);
  const force = Boolean(params.force);

  // 1. Market performance pipeline (SPY + 11 Select Sector SPDR ETFs)
  const marketPromise = (async () => {
    const tickers = [BENCHMARK_ETF.ticker, ...GICS_SECTORS.map((s) => s.etfTicker)];
    const fetched = await runWithConcurrency(tickers, 6, async (ticker) => ({
      ticker,
      result: await fetchDailyEtfHistory(ticker, force),
    }));
    const historyMap = new Map<string, { bars: SectorPriceHistoryPoint[]; error: string | null }>();
    for (const item of fetched) {
      historyMap.set(item.ticker, item.result);
    }
    return historyMap;
  })();

  // 2. Institutional 13F cohort positioning pipeline (reuses threeSpreadService comparable cohort)
  const institutionalPromise = (async (): Promise<{
    snapshot: CohortSnapshot | null;
    classificationByCusip: Map<string, ClassifiedSecurityMeta>;
    available: boolean;
    requiresKey: boolean;
    rateLimited: boolean;
    error: string | null;
  }> => {
    if (!isThreeSpreadConfigured()) {
      return {
        snapshot: null,
        classificationByCusip: new Map(),
        available: false,
        requiresKey: true,
        rateLimited: false,
        error:
          '3SPREAD API key is not configured. Configure it in System Settings (SETT) to load quarterly Form 13F institutional positioning.',
      };
    }

    try {
      const snapshot = await getComparableCohortSnapshot(requestedPeriod || undefined, force);
      const classificationByCusip = await classifyCohortSecurities(snapshot.accumulation, force);
      return {
        snapshot,
        classificationByCusip,
        available: snapshot.managersAnalyzed > 0,
        requiresKey: false,
        rateLimited: false,
        error:
          snapshot.managersAnalyzed > 0
            ? null
            : 'Insufficient matched dual-period Form 13F filings found for the selected reporting period.',
      };
    } catch (err) {
      if (err instanceof ThreeSpreadError) {
        return {
          snapshot: null,
          classificationByCusip: new Map(),
          available: false,
          requiresKey: Boolean(err.requiresKey),
          rateLimited: Boolean(err.rateLimited),
          error: err.message,
        };
      }
      return {
        snapshot: null,
        classificationByCusip: new Map(),
        available: false,
        requiresKey: false,
        rateLimited: false,
        error: redactErrorMessage(err, 'Failed to load institutional Form 13F sector positioning.'),
      };
    }
  })();

  // 3. Insider Form 4 sentiment pipeline (strictly separate from 13F holdings)
  const insiderPromise = fetchSectorInsiderSentimentMap(windowDays, force);

  const [historyMap, instOutcome, insiderOutcome] = await Promise.all([
    marketPromise,
    institutionalPromise,
    insiderPromise,
  ]);

  // Compute benchmark (SPY) period returns
  const spyHistory = historyMap.get(BENCHMARK_ETF.ticker) || {
    bars: [],
    error: 'Benchmark history unavailable.',
  };
  const benchmarkReturns = {} as Record<SectorPerformancePeriod, SectorPeriodReturnPoint>;
  for (const period of PERFORMANCE_PERIODS) {
    benchmarkReturns[period] = computePeriodReturn(spyHistory.bars, period);
  }
  const latestSpy = spyHistory.bars.length > 0 ? spyHistory.bars[spyHistory.bars.length - 1] : null;

  // Aggregate institutional cohort holdings by sector (with strict anti-double-counting & coverage tracking)
  const institutionalAgg = instOutcome.snapshot
    ? aggregateInstitutionalBySector({
        accumulation: instOutcome.snapshot.accumulation,
        changes: instOutcome.snapshot.changes,
        classificationByCusip: instOutcome.classificationByCusip,
        reportingPeriod: instOutcome.snapshot.reportingPeriod,
        previousPeriod: instOutcome.snapshot.previousPeriod,
        comparableManagersTotal: instOutcome.snapshot.managersAnalyzed,
        available: instOutcome.available,
      })
    : {
        bySector: aggregateInstitutionalBySector({
          accumulation: [],
          changes: [],
          classificationByCusip: new Map(),
          reportingPeriod: null,
          previousPeriod: null,
          comparableManagersTotal: 0,
          available: false,
        }).bySector,
        coverage: createEmptyCoverage(),
      };

  // Assemble unified 11-sector items
  const sectors: SectorRotationItem[] = GICS_SECTORS.map((sectorDef) => {
    const etfHist = historyMap.get(sectorDef.etfTicker) || {
      bars: [],
      error: `Market history unavailable for ${sectorDef.etfTicker}.`,
    };
    const market = buildSectorMarketPerformance({
      sector: sectorDef,
      bars: etfHist.bars,
      benchmarkReturns,
      unavailableReason: etfHist.error,
    });

    return {
      id: sectorDef.id,
      name: sectorDef.name,
      shortName: sectorDef.shortName,
      etfTicker: sectorDef.etfTicker,
      etfName: sectorDef.etfName,
      market,
      institutional: institutionalAgg.bySector[sectorDef.id],
      insider: insiderOutcome.bySector[sectorDef.id],
    };
  });

  const overviewByPeriod = finalizeMarketRankingsAndOverview(sectors);

  return {
    success: true,
    fetchedAt: new Date().toISOString(),
    benchmark: {
      ticker: BENCHMARK_ETF.ticker,
      name: BENCHMARK_ETF.name,
      latestPrice: latestSpy ? latestSpy.close : null,
      latestDate: latestSpy ? latestSpy.date : null,
      returns: benchmarkReturns,
      history: spyHistory.bars,
      unavailableReason: spyHistory.bars.length === 0 ? spyHistory.error : null,
    },
    overviewByPeriod,
    sectors,
    institutionalMeta: {
      available: instOutcome.available,
      requiresKey: instOutcome.requiresKey,
      rateLimited: instOutcome.rateLimited,
      error: instOutcome.error,
      reportingPeriod: instOutcome.snapshot?.reportingPeriod || null,
      previousPeriod: instOutcome.snapshot?.previousPeriod || null,
      availablePeriods: instOutcome.snapshot?.availablePeriods || [],
      managersAnalyzed: instOutcome.snapshot?.managersAnalyzed || 0,
      freshness: instOutcome.snapshot?.freshness || null,
      coverage: institutionalAgg.coverage,
    },
    insiderMeta: {
      available: insiderOutcome.anyAvailable,
      windowDays,
      since: insiderOutcome.since,
      until: insiderOutcome.until,
      note: insiderOutcome.note,
    },
    methodology: {
      marketPerformance:
        'Historical price returns across 1W, 1M, 3M, and 6M using daily closing prices for the 11 Select Sector SPDR ETFs benchmarked against SPY. Relative Strength equals Sector Return minus SPY Return over the identical lookback window.',
      rotationClassification:
        'Deterministic quadrant model comparing selected-period Relative Strength vs SPY against near-term Relative Strength (1W for 1M view; 1M for 3M/6M views; 1W vs 1M baseline for 1W view): Leading (+/+), Weakening (+/-), Improving (-/+), Lagging (-/-). Reflects historical relative performance, not predictive forecasts.',
      institutionalPositioning:
        'Aggregated from matched dual-period SEC Form 13F-HR filings via 3spread (delayed quarterly disclosures filed up to 45 days after quarter-end, not real-time flows). Managers are counted once per sector by net share change across classified holdings; broad-market ETFs and unmapped securities remain excluded as Unclassified.',
      insiderSentiment:
        'Form 4 open-market insider buying and selling dollar volumes via 3spread (/v1/insiders/buy-sell-ratio) across representative 4-digit SEC SIC codes per sector. Strictly separated from Form 13F institutional holdings; requires >=3 transactions before assigning Net Buying (>=40%), Balanced (15%-40%), or Net Selling (<15%).',
    },
  };
}

export interface EtfPeriodMetrics {
  return1D: number | null;
  return5D: number | null;
  return1M: number | null;
  rs1D: number | null;
  rs5D: number | null;
  rs1M: number | null;
}

export interface EtfChartPoint {
  id: string;
  title: string;
  sentiment: 'positive' | 'negative' | 'neutral';
  rawScore: number;
}

export interface MultiEtfConsensus {
  score: number | null;
  validExposures: number;
  totalExposures: number;
  minExposures: number;
  agreementCount: number;
  agreementDirection: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'MIXED' | 'INSUFFICIENT';
  benchmarkUsed: 'SPY' | 'NONE';
  configuredSymbols: string[];
  validSymbols: string[];
  missingSymbols: string[];
  etfScores: Record<string, number>;
  exposureScores: Record<string, number>;
  exposureSymbols?: Record<string, string[]>;
}

export interface SectorEtfSignal {
  sectorKey: string;
  primaryEtf: string;
  secondaryEtf: string | null;
  primary: EtfPeriodMetrics;
  secondary: EtfPeriodMetrics | null;
  confirmation: 'CONFIRMED' | 'DIVERGING' | 'UNAVAILABLE';
  marketSignal: 'POSITIVE' | 'NEGATIVE' | 'MIXED' | 'INSUFFICIENT DATA';
  relativeSignal: 'OUTPERFORMING' | 'UNDERPERFORMING' | 'INLINE' | 'INSUFFICIENT DATA';
  asOfDate: string | null;
  etfPoints?: EtfChartPoint[];
  intradaySessionLabel?: 'TODAY' | 'LAST SESSION';
  consensus?: MultiEtfConsensus;
  sentimentHistory?: Array<{ date: string; score: number }>;
}

export interface NewsHubEtfSignalsResponse {
  success: boolean;
  benchmark: string;
  benchmarkMetrics: EtfPeriodMetrics;
  signals: Record<string, SectorEtfSignal>;
  fetchedAt: string;
}

const NEWS_HUB_ETF_MAPPINGS: Array<{
  sectorKey: string;
  primaryEtf: string;
  secondaryEtf: string | null;
}> = [
  { sectorKey: 'BROAD MARKET', primaryEtf: 'SPY', secondaryEtf: null },
  { sectorKey: 'TECHNOLOGY', primaryEtf: 'XLK', secondaryEtf: 'VGT' },
  { sectorKey: 'AI', primaryEtf: 'XLK', secondaryEtf: 'SOXX' },
  { sectorKey: 'SEMICONDUCTORS', primaryEtf: 'SOXX', secondaryEtf: null },
  { sectorKey: 'FINANCIALS', primaryEtf: 'XLF', secondaryEtf: null },
  { sectorKey: 'HEALTHCARE', primaryEtf: 'XLV', secondaryEtf: null },
  { sectorKey: 'ENERGY', primaryEtf: 'XLE', secondaryEtf: 'VDE' },
  { sectorKey: 'INDUSTRIALS', primaryEtf: 'XLI', secondaryEtf: 'VIS' },
  { sectorKey: 'CONSUMER & RETAIL', primaryEtf: 'XLY', secondaryEtf: null },
  { sectorKey: 'CONSUMER STAPLES', primaryEtf: 'XLP', secondaryEtf: null },
  { sectorKey: 'UTILITIES', primaryEtf: 'XLU', secondaryEtf: null },
  { sectorKey: 'MATERIALS', primaryEtf: 'XLB', secondaryEtf: null },
  { sectorKey: 'REAL ESTATE', primaryEtf: 'XLRE', secondaryEtf: 'VNQ' },
  { sectorKey: 'COMMUNICATION SERVICES', primaryEtf: 'XLC', secondaryEtf: null },
  { sectorKey: 'CRYPTO & DIGITAL ASSETS', primaryEtf: 'IBIT', secondaryEtf: null },
  { sectorKey: 'INTERNATIONAL MARKETS', primaryEtf: 'VXUS', secondaryEtf: null },
  // GOVT measures U.S. Treasury bond price performance across maturities (inverse to yields)
  { sectorKey: 'MACRO & RATES', primaryEtf: 'GOVT', secondaryEtf: null },
  { sectorKey: 'COMMODITIES', primaryEtf: 'PDBC', secondaryEtf: null },
];

interface DiscoveryEtfSpec {
  symbol: string;
  exposureGroup: string;
}

interface CategoryConsensusConfig {
  benchmark: 'SPY' | 'NONE';
  minExposures: number;
  requiredExposures?: string[];
  etfs: DiscoveryEtfSpec[];
}

const CATEGORY_CONSENSUS_CONFIG: Record<string, CategoryConsensusConfig> = {
  'BROAD MARKET': {
    benchmark: 'NONE',
    minExposures: 1,
    etfs: [{ symbol: 'SPY', exposureGroup: 'sp500' }],
  },
  TECHNOLOGY: {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'XLK', exposureGroup: 'broad-tech-cap' },
      { symbol: 'VGT', exposureGroup: 'broad-tech-cap' },
      { symbol: 'FTEC', exposureGroup: 'broad-tech-cap' },
      { symbol: 'IYW', exposureGroup: 'us-tech-dj' },
      { symbol: 'QQQ', exposureGroup: 'nasdaq-100' },
    ],
  },
  SEMICONDUCTORS: {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'SMH', exposureGroup: 'cap-weighted-semi' },
      { symbol: 'SOXX', exposureGroup: 'cap-weighted-semi' },
      { symbol: 'XSD', exposureGroup: 'equal-weighted-semi' },
    ],
  },
  AI: {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'AIQ', exposureGroup: 'ai-big-data' },
      { symbol: 'BOTZ', exposureGroup: 'robotics-ai' },
      { symbol: 'ROBO', exposureGroup: 'global-robotics' },
      { symbol: 'IRBO', exposureGroup: 'equal-weight-ai' },
    ],
  },
  FINANCIALS: {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'XLF', exposureGroup: 'broad-financials' },
      { symbol: 'VFH', exposureGroup: 'broad-financials' },
      { symbol: 'KBE', exposureGroup: 'large-banks' },
      { symbol: 'KRE', exposureGroup: 'regional-banks' },
    ],
  },
  'CONSUMER & RETAIL': {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'XLY', exposureGroup: 'broad-discretionary' },
      { symbol: 'VCR', exposureGroup: 'broad-discretionary' },
      { symbol: 'XRT', exposureGroup: 'equal-weight-retail' },
      { symbol: 'RTH', exposureGroup: 'large-retail' },
    ],
  },
  'CONSUMER STAPLES': {
    benchmark: 'SPY',
    minExposures: 1,
    requiredExposures: ['cap-weighted-staples'],
    etfs: [
      { symbol: 'XLP', exposureGroup: 'cap-weighted-staples' },
      { symbol: 'VDC', exposureGroup: 'cap-weighted-staples' },
      { symbol: 'RHS', exposureGroup: 'equal-weight-staples' },
    ],
  },
  INDUSTRIALS: {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'XLI', exposureGroup: 'broad-industrials' },
      { symbol: 'VIS', exposureGroup: 'broad-industrials' },
      { symbol: 'PAVE', exposureGroup: 'us-infrastructure' },
    ],
  },
  HEALTHCARE: {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'XLV', exposureGroup: 'broad-healthcare' },
      { symbol: 'VHT', exposureGroup: 'broad-healthcare' },
      { symbol: 'IYH', exposureGroup: 'broad-healthcare' },
      { symbol: 'XBI', exposureGroup: 'biotech' },
    ],
  },
  ENERGY: {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'XLE', exposureGroup: 'integrated-energy' },
      { symbol: 'VDE', exposureGroup: 'integrated-energy' },
      { symbol: 'XOP', exposureGroup: 'exploration-production' },
    ],
  },
  COMMODITIES: {
    benchmark: 'NONE',
    minExposures: 2,
    etfs: [
      { symbol: 'PDBC', exposureGroup: 'broad-commodities' },
      { symbol: 'DBC', exposureGroup: 'broad-commodities' },
      { symbol: 'GSG', exposureGroup: 'energy-tilted-commodities' },
      { symbol: 'COMT', exposureGroup: 'multi-asset-commodities' },
      { symbol: 'GLD', exposureGroup: 'gold' },
    ],
  },
  'CRYPTO & DIGITAL ASSETS': {
    benchmark: 'NONE',
    minExposures: 2,
    etfs: [
      { symbol: 'IBIT', exposureGroup: 'bitcoin' },
      { symbol: 'FBTC', exposureGroup: 'bitcoin' },
      { symbol: 'GBTC', exposureGroup: 'bitcoin' },
      { symbol: 'ETHA', exposureGroup: 'ethereum' },
    ],
  },
  'REAL ESTATE': {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'XLRE', exposureGroup: 'sp500-reits' },
      { symbol: 'VNQ', exposureGroup: 'broad-reits' },
      { symbol: 'SCHH', exposureGroup: 'broad-reits' },
    ],
  },
  UTILITIES: {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'XLU', exposureGroup: 'sp500-utilities' },
      { symbol: 'VPU', exposureGroup: 'broad-utilities' },
      { symbol: 'IDU', exposureGroup: 'broad-utilities' },
    ],
  },
  MATERIALS: {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'XLB', exposureGroup: 'sp500-materials' },
      { symbol: 'VAW', exposureGroup: 'broad-materials' },
      { symbol: 'IYM', exposureGroup: 'broad-materials' },
    ],
  },
  'COMMUNICATION SERVICES': {
    benchmark: 'SPY',
    minExposures: 2,
    etfs: [
      { symbol: 'XLC', exposureGroup: 'sp500-comm' },
      { symbol: 'VOX', exposureGroup: 'broad-comm' },
      { symbol: 'FCOM', exposureGroup: 'broad-comm' },
    ],
  },
  'INTERNATIONAL MARKETS': {
    benchmark: 'NONE',
    minExposures: 2,
    etfs: [
      { symbol: 'VXUS', exposureGroup: 'total-intl' },
      { symbol: 'VEU', exposureGroup: 'total-intl' },
      { symbol: 'ACWX', exposureGroup: 'total-intl' },
      { symbol: 'EFA', exposureGroup: 'developed-intl' },
    ],
  },
  'MACRO & RATES': {
    benchmark: 'NONE',
    minExposures: 2,
    etfs: [
      { symbol: 'GOVT', exposureGroup: 'intermediate-treasury' },
      { symbol: 'IEF', exposureGroup: 'intermediate-treasury' },
      { symbol: 'TLT', exposureGroup: 'long-treasury' },
      { symbol: 'SHY', exposureGroup: 'short-treasury' },
      { symbol: 'TIP', exposureGroup: 'inflation-protected' },
    ],
  },
};

function scoreSingleEtfMetrics(metrics: EtfPeriodMetrics, useSpyBenchmark: boolean): number | null {
  const { return1D, return5D, return1M, rs1D, rs5D, rs1M } = metrics;
  if (return1D === null || return5D === null || return1M === null) return null;
  const clampVal = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const weightedReturn = return1M * 0.45 + return5D * 0.35 + return1D * 0.2;
  const baseScore = 50 + clampVal(weightedReturn / 8, -1, 1) * 40;
  let rsAdj = 0;
  if (useSpyBenchmark && rs1M !== null && rs5D !== null && rs1D !== null) {
    const weightedRs = rs1M * 0.45 + rs5D * 0.35 + rs1D * 0.2;
    rsAdj = clampVal(weightedRs / 5, -1, 1) * 10;
  }
  return Math.round(clampVal(baseScore + rsAdj, 0, 100));
}

function computeTradingDayReturn(bars: SectorPriceHistoryPoint[], tradingDays: number): number | null {
  if (bars.length <= tradingDays) return null;
  const latest = bars[bars.length - 1]?.close;
  const prior = bars[bars.length - 1 - tradingDays]?.close;
  if (!Number.isFinite(latest) || !Number.isFinite(prior) || prior <= 0) return null;
  return Number((((latest - prior) / prior) * 100).toFixed(2));
}

function buildMetrics(
  bars: SectorPriceHistoryPoint[],
  spy1D: number | null,
  spy5D: number | null,
  spy1M: number | null
): EtfPeriodMetrics {
  const r1D = computeTradingDayReturn(bars, 1);
  const r5D = computeTradingDayReturn(bars, 5);
  const r1M = computeTradingDayReturn(bars, 21);
  return {
    return1D: r1D,
    return5D: r5D,
    return1M: r1M,
    rs1D: r1D !== null && spy1D !== null ? Number((r1D - spy1D).toFixed(2)) : null,
    rs5D: r5D !== null && spy5D !== null ? Number((r5D - spy5D).toFixed(2)) : null,
    rs1M: r1M !== null && spy1M !== null ? Number((r1M - spy1M).toFixed(2)) : null,
  };
}

async function fetchIntradayEtfPoints(
  symbol: string,
  force = false
): Promise<{ points: EtfChartPoint[]; sessionLabel: 'TODAY' | 'LAST SESSION' }> {
  const cacheKey = `etf-intraday:${symbol}`;
  const cached = getCached<{ points: EtfChartPoint[]; sessionLabel: 'TODAY' | 'LAST SESSION' }>(
    cacheKey,
    force
  );
  if (cached) return cached;

  const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?interval=15m&range=5d`;

  try {
    const resp = await fetch(url, {
      headers: { 'User-Agent': YAHOO_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(YAHOO_TIMEOUT_MS),
    });
    if (!resp.ok) return { points: [], sessionLabel: 'LAST SESSION' };

    const json: any = await resp.json();
    const result = json?.chart?.result?.[0];
    const timestamps: unknown = result?.timestamp;
    const closes: unknown = result?.indicators?.quote?.[0]?.close;
    const prevCloseMeta = Number(result?.meta?.chartPreviousClose ?? result?.meta?.previousClose);

    if (!Array.isArray(timestamps) || !Array.isArray(closes) || timestamps.length === 0) {
      return { points: [], sessionLabel: 'LAST SESSION' };
    }

    const easternDateFmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const easternTimeFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });

    const validBars: Array<{ ts: number; dateStr: string; timeStr: string; close: number }> = [];
    const len = Math.min(timestamps.length, closes.length);
    for (let i = 0; i < len; i++) {
      const ts = Number(timestamps[i]);
      const close = Number(closes[i]);
      if (!Number.isFinite(ts) || !Number.isFinite(close) || close <= 0) continue;
      const d = new Date(ts * 1000);
      validBars.push({
        ts,
        dateStr: easternDateFmt.format(d),
        timeStr: easternTimeFmt.format(d),
        close,
      });
    }

    if (validBars.length === 0) {
      return { points: [], sessionLabel: 'LAST SESSION' };
    }

    const latestDate = validBars[validBars.length - 1].dateStr;
    const todayEastern = easternDateFmt.format(new Date());
    const sessionLabel: 'TODAY' | 'LAST SESSION' =
      latestDate === todayEastern ? 'TODAY' : 'LAST SESSION';

    const priorSessionBars = validBars.filter((b) => b.dateStr < latestDate);
    const prevClose =
      priorSessionBars.length > 0
        ? priorSessionBars[priorSessionBars.length - 1].close
        : Number.isFinite(prevCloseMeta) && prevCloseMeta > 0
          ? prevCloseMeta
          : null;

    if (prevClose === null || prevClose <= 0) {
      return { points: [], sessionLabel };
    }

    const sessionBars = validBars.filter((b) => b.dateStr === latestDate);
    // Downsample to at most 18 evenly spaced points for clean chart readability
    const step = Math.max(1, Math.ceil(sessionBars.length / 18));
    const sampled = sessionBars.filter((_, idx) => idx % step === 0 || idx === sessionBars.length - 1);

    const points: EtfChartPoint[] = sampled.map((b) => {
      const pct = ((b.close - prevClose) / prevClose) * 100;
      const rawScore = Math.max(-3, Math.min(3, pct / 1.5));
      const sentiment: EtfChartPoint['sentiment'] =
        pct > 0.1 ? 'positive' : pct < -0.1 ? 'negative' : 'neutral';
      return {
        id: `intraday-${symbol}-${b.ts}`,
        title: `${symbol} ${b.timeStr} ET: ${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`,
        sentiment,
        rawScore,
      };
    });

    return setCached(cacheKey, { points, sessionLabel }, MARKET_HISTORY_TTL_MS);
  } catch {
    return { points: [], sessionLabel: 'LAST SESSION' };
  }
}

export async function getNewsHubEtfSignals(force = false): Promise<NewsHubEtfSignalsResponse> {
  const uniqueSymbols = Array.from(
    new Set([
      ...NEWS_HUB_ETF_MAPPINGS.flatMap((m) =>
        m.secondaryEtf ? [m.primaryEtf, m.secondaryEtf] : [m.primaryEtf]
      ),
      ...Object.values(CATEGORY_CONSENSUS_CONFIG).flatMap((cfg) => cfg.etfs.map((e) => e.symbol)),
    ])
  );

  const primarySymbols = Array.from(new Set(NEWS_HUB_ETF_MAPPINGS.map((m) => m.primaryEtf)));

  const [settled, intradaySettled] = await Promise.all([
    Promise.all(
      uniqueSymbols.map(async (sym) => [sym, await fetchDailyEtfHistory(sym, force)] as const)
    ),
    Promise.all(
      primarySymbols.map(async (sym) => [sym, await fetchIntradayEtfPoints(sym, force)] as const)
    ),
  ]);
  const historyMap = new Map(settled);
  const intradayMap = new Map(intradaySettled);

  const spyBars = historyMap.get('SPY')?.bars || [];
  const spy1D = computeTradingDayReturn(spyBars, 1);
  const spy5D = computeTradingDayReturn(spyBars, 5);
  const spy1M = computeTradingDayReturn(spyBars, 21);
  const benchmarkMetrics = buildMetrics(spyBars, spy1D, spy5D, spy1M);

  const signals: Record<string, SectorEtfSignal> = {};
  for (const mapping of NEWS_HUB_ETF_MAPPINGS) {
    const pBars = historyMap.get(mapping.primaryEtf)?.bars || [];
    const primary = buildMetrics(pBars, spy1D, spy5D, spy1M);
    const sBars = mapping.secondaryEtf ? historyMap.get(mapping.secondaryEtf)?.bars || [] : [];
    const secondary = mapping.secondaryEtf ? buildMetrics(sBars, spy1D, spy5D, spy1M) : null;

    let confirmation: SectorEtfSignal['confirmation'] = 'UNAVAILABLE';
    if (
      secondary &&
      primary.return5D !== null &&
      secondary.return5D !== null &&
      primary.return1M !== null &&
      secondary.return1M !== null
    ) {
      const pPos = primary.return5D >= 0 && primary.return1M >= 0;
      const pNeg = primary.return5D < 0 && primary.return1M < 0;
      const sPos = secondary.return5D >= 0 && secondary.return1M >= 0;
      const sNeg = secondary.return5D < 0 && secondary.return1M < 0;
      confirmation = (pPos && sPos) || (pNeg && sNeg) ? 'CONFIRMED' : 'DIVERGING';
    }

    let marketSignal: SectorEtfSignal['marketSignal'] = 'INSUFFICIENT DATA';
    if (primary.return1D !== null && primary.return5D !== null && primary.return1M !== null) {
      if (primary.return1D > 0 && primary.return5D > 0 && primary.return1M > 0) {
        marketSignal = 'POSITIVE';
      } else if (primary.return1D < 0 && primary.return5D < 0 && primary.return1M < 0) {
        marketSignal = 'NEGATIVE';
      } else {
        marketSignal = 'MIXED';
      }
    }

    let relativeSignal: SectorEtfSignal['relativeSignal'] = 'INSUFFICIENT DATA';
    if (mapping.primaryEtf !== 'SPY' && primary.rs5D !== null && primary.rs1M !== null) {
      if (primary.rs5D > 0.25 && primary.rs1M > 0.25) relativeSignal = 'OUTPERFORMING';
      else if (primary.rs5D < -0.25 && primary.rs1M < -0.25) relativeSignal = 'UNDERPERFORMING';
      else relativeSignal = 'INLINE';
    }

    const intraday = intradayMap.get(mapping.primaryEtf);
    const etfPoints = intraday && intraday.points.length > 0 ? intraday.points : undefined;
    const intradaySessionLabel = intraday?.sessionLabel;

    // Multi-ETF consensus calculation across distinct exposure groups
    const cfg = CATEGORY_CONSENSUS_CONFIG[mapping.sectorKey];
    let consensus: MultiEtfConsensus | undefined;
    if (cfg) {
      const configuredSymbols = cfg.etfs.map((e) => e.symbol);
      const validSymbols: string[] = [];
      const missingSymbols: string[] = [];
      const etfScores: Record<string, number> = {};
      const groupBuckets = new Map<string, number[]>();
      const totalExposures = new Set(cfg.etfs.map((e) => e.exposureGroup)).size;

      for (const spec of cfg.etfs) {
        const bars = historyMap.get(spec.symbol)?.bars || [];
        const metrics = buildMetrics(bars, spy1D, spy5D, spy1M);
        const s = scoreSingleEtfMetrics(metrics, cfg.benchmark === 'SPY');
        if (s === null) {
          missingSymbols.push(spec.symbol);
          continue;
        }
        validSymbols.push(spec.symbol);
        etfScores[spec.symbol] = s;
        const arr = groupBuckets.get(spec.exposureGroup) || [];
        arr.push(s);
        groupBuckets.set(spec.exposureGroup, arr);
      }

      const exposureScores: Record<string, number> = {};
      const exposureSymbols: Record<string, string[]> = {};
      for (const [grp, scores] of groupBuckets.entries()) {
        exposureScores[grp] = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
      }
      for (const spec of cfg.etfs) {
        if (etfScores[spec.symbol] === undefined) continue;
        const list = exposureSymbols[spec.exposureGroup] || [];
        list.push(spec.symbol);
        exposureSymbols[spec.exposureGroup] = list;
      }

      const exposureVals = Object.values(exposureScores);
      const validExposures = exposureVals.length;
      const hasRequiredExposures =
        !cfg.requiredExposures ||
        cfg.requiredExposures.every((reqGrp) => exposureScores[reqGrp] !== undefined);
      const hasEnough = validExposures >= cfg.minExposures && hasRequiredExposures;
      const consensusScore = hasEnough
        ? Math.round(exposureVals.reduce((a, b) => a + b, 0) / validExposures)
        : null;

      let agreementCount = 0;
      let agreementDirection: MultiEtfConsensus['agreementDirection'] = 'INSUFFICIENT';
      if (consensusScore !== null) {
        const bullCount = exposureVals.filter((v) => v >= 58).length;
        const bearCount = exposureVals.filter((v) => v <= 42).length;
        const neutCount = validExposures - bullCount - bearCount;
        if (consensusScore >= 58) {
          agreementCount = bullCount;
          agreementDirection = 'BULLISH';
        } else if (consensusScore <= 42) {
          agreementCount = bearCount;
          agreementDirection = 'BEARISH';
        } else if (bullCount > 0 && bearCount > 0) {
          agreementCount = Math.max(bullCount, bearCount, neutCount);
          agreementDirection = 'MIXED';
        } else {
          agreementCount = neutCount;
          agreementDirection = 'NEUTRAL';
        }
      }

      consensus = {
        score: consensusScore,
        validExposures,
        totalExposures,
        minExposures: cfg.minExposures,
        agreementCount,
        agreementDirection,
        benchmarkUsed: cfg.benchmark,
        configuredSymbols,
        validSymbols,
        missingSymbols,
        etfScores,
        exposureScores,
        exposureSymbols,
      };
    }

    // Build 20-day historical ETF-derived sentiment series using the same consensus methodology
    let sentimentHistory: Array<{ date: string; score: number }> | undefined;
    if (cfg && spyBars.length >= 22) {
      const lookbackDays = 20;
      const startIdx = Math.max(21, spyBars.length - lookbackDays);
      const historyPoints: Array<{ date: string; score: number }> = [];
      for (let i = startIdx; i < spyBars.length; i++) {
        const targetDate = spyBars[i].date;
        const spySlice = spyBars.slice(0, i + 1);
        const spyMetricsAtDate = buildMetrics(spySlice, null, null, null);
        const grpBuckets = new Map<string, number[]>();

        for (const spec of cfg.etfs) {
          const fullBars = historyMap.get(spec.symbol)?.bars || [];
          const dateIdx = fullBars.findIndex((b) => b.date === targetDate);
          if (dateIdx < 0) continue;
          const etfMetricsAtDate = buildMetrics(
            fullBars.slice(0, dateIdx + 1),
            spyMetricsAtDate.return1D,
            spyMetricsAtDate.return5D,
            spyMetricsAtDate.return1M
          );
          const s = scoreSingleEtfMetrics(etfMetricsAtDate, cfg.benchmark === 'SPY');
          if (s === null) continue;
          const arr = grpBuckets.get(spec.exposureGroup) || [];
          arr.push(s);
          grpBuckets.set(spec.exposureGroup, arr);
        }

        const expScores: Record<string, number> = {};
        for (const [grp, scores] of grpBuckets.entries()) {
          expScores[grp] = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
        }
        const expVals = Object.values(expScores);
        const hasReq =
          !cfg.requiredExposures ||
          cfg.requiredExposures.every((reqGrp) => expScores[reqGrp] !== undefined);
        if (expVals.length >= cfg.minExposures && hasReq) {
          const dayScore = Math.round(expVals.reduce((a, b) => a + b, 0) / expVals.length);
          historyPoints.push({ date: targetDate, score: dayScore });
        }
      }
      if (historyPoints.length > 0) {
        sentimentHistory = historyPoints;
      }
    }

    signals[mapping.sectorKey] = {
      sectorKey: mapping.sectorKey,
      primaryEtf: mapping.primaryEtf,
      secondaryEtf: mapping.secondaryEtf,
      primary,
      secondary,
      confirmation,
      marketSignal,
      relativeSignal,
      asOfDate: pBars.length > 0 ? pBars[pBars.length - 1].date : null,
      ...(etfPoints ? { etfPoints, intradaySessionLabel } : {}),
      ...(consensus ? { consensus } : {}),
      ...(sentimentHistory ? { sentimentHistory } : {}),
    };
  }

  return {
    success: true,
    benchmark: 'SPY',
    benchmarkMetrics,
    signals,
    fetchedAt: new Date().toISOString(),
  };
}
