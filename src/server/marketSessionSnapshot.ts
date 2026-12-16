import { QiDataResilience } from './qiData';
import {
  resolveMarketSession,
  resolveRequestedMarketSession,
  formatEtTime,
  type MarketSessionResolution,
  type MarketSessionNotice,
} from './marketSessionResolver';
import type { MarketSessionFocus } from '../utils/qiQueryClassifier';

export const MARKET_INDEX_SYMBOLS = [
  { symbol: '^GSPC', label: 'S&P 500' },
  { symbol: '^DJI', label: 'Dow Jones' },
  { symbol: '^IXIC', label: 'Nasdaq Composite' },
  { symbol: '^RUT', label: 'Russell 2000' },
] as const;

export const MARKET_INDICATOR_SYMBOLS = [
  { symbol: '^VIX', label: 'VIX', sessionAligned: true, kind: 'vix' as const },
  { symbol: '^TNX', label: '10Y Treasury', sessionAligned: true, kind: 'yield' as const },
  { symbol: 'CL=F', label: 'WTI Crude', sessionAligned: false, kind: 'commodity' as const },
  { symbol: 'GC=F', label: 'Gold', sessionAligned: false, kind: 'commodity' as const },
  { symbol: 'DX-Y.NYB', label: 'US Dollar', sessionAligned: false, kind: 'fx' as const },
  { symbol: 'BTC-USD', label: 'Bitcoin', sessionAligned: false, kind: 'crypto' as const },
] as const;

export const MARKET_SECTOR_SYMBOLS = [
  { symbol: 'XLK', label: 'Technology' },
  { symbol: 'XLF', label: 'Financials' },
  { symbol: 'XLE', label: 'Energy' },
  { symbol: 'XLV', label: 'Health Care' },
  { symbol: 'XLY', label: 'Consumer Discretionary' },
  { symbol: 'XLP', label: 'Consumer Staples' },
  { symbol: 'XLI', label: 'Industrials' },
  { symbol: 'XLB', label: 'Materials' },
  { symbol: 'XLU', label: 'Utilities' },
  { symbol: 'XLRE', label: 'Real Estate' },
  { symbol: 'XLC', label: 'Communication Services' },
] as const;

export const ALL_MARKET_SESSION_SYMBOLS: string[] = [
  ...MARKET_INDEX_SYMBOLS.map((s) => s.symbol),
  ...MARKET_INDICATOR_SYMBOLS.map((s) => s.symbol),
  ...MARKET_SECTOR_SYMBOLS.map((s) => s.symbol),
];

export interface RawYahooQuote {
  symbol: string;
  regularMarketPrice?: number;
  regularMarketChange?: number;
  regularMarketChangePercent?: number;
  regularMarketPreviousClose?: number;
  regularMarketTime?: number;
  marketState?: string;
}

export interface MarketIndexQuote {
  symbol: string;
  label: string;
  price: number;
  change: number;
  changePercent: number;
  quoteTime: string | null;
  quoteTimeEt: string | null;
}

export interface MarketIndicatorQuote {
  symbol: string;
  label: string;
  kind: 'vix' | 'yield' | 'commodity' | 'fx' | 'crypto';
  available: boolean;
  value: number | null;
  change: number | null;
  changePercent: number | null;
  changeBps: number | null;
  quoteTime: string | null;
  quoteTimeEt: string | null;
  sessionAligned: boolean;
}

export interface MarketSectorQuote {
  symbol: string;
  label: string;
  available: boolean;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  quoteTime: string | null;
  quoteTimeEt: string | null;
}

export interface SectorBreadth {
  advancing: number;
  declining: number;
  unchanged: number;
  best: { symbol: string; label: string; changePercent: number } | null;
  worst: { symbol: string; label: string; changePercent: number } | null;
}

export interface HistoricalDailyBar {
  dateStr: string;
  close: number;
  timestampSec: number;
}

export interface HistoricalChartSeries {
  symbol: string;
  timezone?: string;
  bars: HistoricalDailyBar[];
}

export interface RequestMetrics {
  initialRequests: number;
  retries: number;
  failures: number;
  totalRequests: number;
}

export interface MarketSessionSnapshot {
  session: MarketSessionResolution;
  isHistorical?: boolean;
  notice?: MarketSessionNotice;
  indexes: MarketIndexQuote[];
  sectors: MarketSectorQuote[];
  indicators: MarketIndicatorQuote[];
  sectorBreadth: SectorBreadth;
  unavailableSymbols: string[];
  retrievalMethod: 'batch' | 'fallback' | 'historical_1d';
  requestMetrics?: RequestMetrics;
  retrievedAt: string;
}

export type MarketSessionSnapshotResult =
  | { ok: true; snapshot: MarketSessionSnapshot; cacheHit: boolean }
  | { ok: false; error: string; failedSource: string; reason: string };

export interface MarketSessionFetchers {
  fetchBatchQuotes: (symbols: string[]) => Promise<Map<string, RawYahooQuote>>;
  fetchSingleQuote: (symbol: string) => Promise<RawYahooQuote | null>;
  fetchHistoricalDailyBars?: (symbol: string, sessionDate: string) => Promise<HistoricalChartSeries | null>;
}

const snapshotResilience = new QiDataResilience();
const SNAPSHOT_CACHE_PREFIX = 'market_session_snapshot:';

export function clearMarketSessionSnapshotCache(): void {
  // QiDataResilience does not expose clear(); we can use a fresh instance or track keys.
  // For simplicity, we store a versioned epoch in-memory to invalidate all prior keys.
  snapshotCacheEpoch += 1;
}

let snapshotCacheEpoch = 0;

function formatQuoteTime(sec?: number): { iso: string | null; et: string | null } {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) {
    return { iso: null, et: null };
  }
  const d = new Date(sec * 1000);
  return { iso: d.toISOString(), et: formatEtTime(d) };
}

export function normalizeTnxYield(rawPrice: number, rawChange: number): {
  yieldPct: number;
  changeBps: number;
} {
  // Yahoo ^TNX is normally in percentage points (e.g. 4.25 = 4.25%).
  // Sanity check: if > 20, it is 10x-scaled (e.g. 42.5 = 4.25%).
  const scale = rawPrice > 20 ? 0.1 : 1;
  const yieldPct = Number((rawPrice * scale).toFixed(3));
  const changeBps = Number((rawChange * scale * 100).toFixed(1));
  return { yieldPct, changeBps };
}

function computeChange(q: RawYahooQuote): { price: number; change: number; changePercent: number } {
  const price = typeof q.regularMarketPrice === 'number' && Number.isFinite(q.regularMarketPrice) ? q.regularMarketPrice : 0;
  const prev =
    typeof q.regularMarketPreviousClose === 'number' && Number.isFinite(q.regularMarketPreviousClose)
      ? q.regularMarketPreviousClose
      : null;
  const change =
    typeof q.regularMarketChange === 'number' && Number.isFinite(q.regularMarketChange)
      ? q.regularMarketChange
      : prev !== null
      ? price - prev
      : 0;
  const changePercent =
    typeof q.regularMarketChangePercent === 'number' && Number.isFinite(q.regularMarketChangePercent)
      ? q.regularMarketChangePercent
      : prev && prev > 0
      ? (change / prev) * 100
      : 0;
  return { price, change, changePercent };
}

export async function getMarketSessionSnapshot(params: {
  fetchers: MarketSessionFetchers;
  now?: Date;
  requestedDate?: string;
  forceRefresh?: boolean;
  resilience?: QiDataResilience;
}): Promise<MarketSessionSnapshotResult> {
  const now = params.now ?? new Date();
  const resilience = params.resilience ?? snapshotResilience;
  const preliminary = resolveRequestedMarketSession({
    requestedDate: params.requestedDate,
    now,
  });
  if (preliminary.ok === false) {
    return {
      ok: false,
      error: preliminary.error,
      failedSource: 'Session Resolver',
      reason: preliminary.code,
    };
  }

  const targetSessionDate = preliminary.resolvedSession.sessionDate;
  const etTodayStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const isHistoricalDate = Boolean(params.requestedDate && targetSessionDate < etTodayStr);
  const ttlMs = isHistoricalDate
    ? 24 * 60 * 60 * 1000
    : preliminary.resolvedSession.state === 'REGULAR'
    ? 60 * 1000
    : 15 * 60 * 1000;

  if (params.forceRefresh) {
    snapshotCacheEpoch += 1;
  }

  const activeKey = `${SNAPSHOT_CACHE_PREFIX}${snapshotCacheEpoch}:${isHistoricalDate ? 'hist:' : ''}${targetSessionDate}`;
  let cacheHit = true;

  try {
    const snapshot = await resilience.getOrFetch<MarketSessionSnapshot>(
      activeKey,
      ttlMs,
      async () => {
        cacheHit = false;
        let quoteMap = new Map<string, RawYahooQuote>();
        let retrievalMethod: 'batch' | 'fallback' | 'historical_1d' = 'batch';
        const requestMetrics: RequestMetrics = {
          initialRequests: 0,
          retries: 0,
          failures: 0,
          totalRequests: 0,
        };

        if (isHistoricalDate && params.fetchers.fetchHistoricalDailyBars) {
          retrievalMethod = 'historical_1d';
          const fetchHist = params.fetchers.fetchHistoricalDailyBars;
          // Max 3 parallel chart requests to avoid Yahoo 429 throttling
          const CONCURRENCY = 3;
          for (let i = 0; i < ALL_MARKET_SESSION_SYMBOLS.length; i += CONCURRENCY) {
            const batch = ALL_MARKET_SESSION_SYMBOLS.slice(i, i + CONCURRENCY);
            const settled = await Promise.all(
              batch.map(async (sym) => {
                requestMetrics.initialRequests += 1;
                requestMetrics.totalRequests += 1;
                try {
                  const series = await fetchHist(sym, targetSessionDate);
                  if (!series || series.bars.length === 0) return null;
                  const idx = series.bars.findIndex((b) => b.dateStr === targetSessionDate);
                  if (idx <= 0) return null; // Exact bar + prior trading session bar required
                  const cur = series.bars[idx];
                  const prev = series.bars[idx - 1];
                  const chg = cur.close - prev.close;
                  const chgPct = prev.close > 0 ? (chg / prev.close) * 100 : 0;
                  return [
                    sym,
                    {
                      symbol: sym,
                      regularMarketPrice: cur.close,
                      regularMarketChange: chg,
                      regularMarketChangePercent: chgPct,
                      regularMarketPreviousClose: prev.close,
                      regularMarketTime: cur.timestampSec,
                      marketState: 'CLOSED',
                    } satisfies RawYahooQuote,
                  ] as const;
                } catch {
                  requestMetrics.failures += 1;
                  return null;
                }
              })
            );
            for (const entry of settled) {
              if (entry) quoteMap.set(entry[0], entry[1]);
            }
          }
        } else {
          try {
            requestMetrics.initialRequests += 1;
            requestMetrics.totalRequests += 1;
            quoteMap = await params.fetchers.fetchBatchQuotes(ALL_MARKET_SESSION_SYMBOLS);
            if (quoteMap.size === 0) {
              throw new Error('Batch quote response was empty');
            }
          } catch {
            retrievalMethod = 'fallback';
            const settled = await Promise.all(
              ALL_MARKET_SESSION_SYMBOLS.map(async (sym) => {
                requestMetrics.initialRequests += 1;
                requestMetrics.totalRequests += 1;
                try {
                  const q = await params.fetchers.fetchSingleQuote(sym);
                  return q ? ([sym, q] as const) : null;
                } catch {
                  requestMetrics.failures += 1;
                  return null;
                }
              })
            );
            for (const entry of settled) {
              if (entry) quoteMap.set(entry[0], entry[1]);
            }
          }
        }

        // Verify all 4 major indexes are present
        const indexes: MarketIndexQuote[] = [];
        const missingIndexes: string[] = [];
        for (const idx of MARKET_INDEX_SYMBOLS) {
          const raw = quoteMap.get(idx.symbol);
          if (!raw || typeof raw.regularMarketPrice !== 'number' || !Number.isFinite(raw.regularMarketPrice)) {
            missingIndexes.push(idx.symbol);
            continue;
          }
          const { price, change, changePercent } = computeChange(raw);
          const qt = formatQuoteTime(raw.regularMarketTime);
          indexes.push({
            symbol: idx.symbol,
            label: idx.label,
            price,
            change,
            changePercent,
            quoteTime: qt.iso,
            quoteTimeEt: qt.et,
          });
        }

        if (missingIndexes.length > 0) {
          throw new Error(`Missing major index quotes: ${missingIndexes.join(', ')}`);
        }

        const spxRaw = quoteMap.get('^GSPC');
        const session = isHistoricalDate
          ? preliminary.resolvedSession
          : resolveMarketSession({
              now,
              yahooMarketState: spxRaw?.marketState,
              regularMarketTimeSec: spxRaw?.regularMarketTime,
            });

        const unavailableSymbols: string[] = [];

        const sectors: MarketSectorQuote[] = MARKET_SECTOR_SYMBOLS.map((sec) => {
          const raw = quoteMap.get(sec.symbol);
          if (!raw || typeof raw.regularMarketPrice !== 'number' || !Number.isFinite(raw.regularMarketPrice)) {
            unavailableSymbols.push(sec.symbol);
            return {
              symbol: sec.symbol,
              label: sec.label,
              available: false,
              price: null,
              change: null,
              changePercent: null,
              quoteTime: null,
              quoteTimeEt: null,
            };
          }
          const { price, change, changePercent } = computeChange(raw);
          const qt = formatQuoteTime(raw.regularMarketTime);
          return {
            symbol: sec.symbol,
            label: sec.label,
            available: true,
            price,
            change,
            changePercent,
            quoteTime: qt.iso,
            quoteTimeEt: qt.et,
          };
        }).sort((a, b) => {
          if (!a.available && !b.available) return 0;
          if (!a.available) return 1;
          if (!b.available) return -1;
          return (b.changePercent ?? 0) - (a.changePercent ?? 0);
        });

        const availableSectors = sectors.filter((s) => s.available && s.changePercent !== null);
        const advancing = availableSectors.filter((s) => (s.changePercent ?? 0) > 0.005).length;
        const declining = availableSectors.filter((s) => (s.changePercent ?? 0) < -0.005).length;
        const unchanged = availableSectors.length - advancing - declining;
        const bestSector = availableSectors[0] ?? null;
        const worstSector = availableSectors[availableSectors.length - 1] ?? null;

        const indicators: MarketIndicatorQuote[] = MARKET_INDICATOR_SYMBOLS.map((ind) => {
          const raw = quoteMap.get(ind.symbol);
          if (!raw || typeof raw.regularMarketPrice !== 'number' || !Number.isFinite(raw.regularMarketPrice)) {
            unavailableSymbols.push(ind.symbol);
            return {
              symbol: ind.symbol,
              label: ind.label,
              kind: ind.kind,
              available: false,
              value: null,
              change: null,
              changePercent: null,
              changeBps: null,
              quoteTime: null,
              quoteTimeEt: null,
              sessionAligned: ind.sessionAligned,
            };
          }
          const { price, change, changePercent } = computeChange(raw);
          const qt = formatQuoteTime(raw.regularMarketTime);
          if (ind.kind === 'yield') {
            const { yieldPct, changeBps } = normalizeTnxYield(price, change);
            return {
              symbol: ind.symbol,
              label: ind.label,
              kind: ind.kind,
              available: true,
              value: yieldPct,
              change: null,
              changePercent: null,
              changeBps,
              quoteTime: qt.iso,
              quoteTimeEt: qt.et,
              sessionAligned: ind.sessionAligned,
            };
          }
          return {
            symbol: ind.symbol,
            label: ind.label,
            kind: ind.kind,
            available: true,
            value: price,
            change,
            changePercent,
            changeBps: null,
            quoteTime: qt.iso,
            quoteTimeEt: qt.et,
            sessionAligned: ind.sessionAligned,
          };
        });

        return {
          session,
          isHistorical: isHistoricalDate,
          ...(preliminary.notice ? { notice: preliminary.notice } : {}),
          indexes,
          sectors,
          indicators,
          sectorBreadth: {
            advancing,
            declining,
            unchanged,
            best: bestSector
              ? { symbol: bestSector.symbol, label: bestSector.label, changePercent: bestSector.changePercent ?? 0 }
              : null,
            worst: worstSector
              ? { symbol: worstSector.symbol, label: worstSector.label, changePercent: worstSector.changePercent ?? 0 }
              : null,
          },
          unavailableSymbols,
          retrievalMethod,
          requestMetrics,
          retrievedAt: now.toISOString(),
        };
      },
      now.getTime()
    );

    return { ok: true, snapshot, cacheHit };
  } catch (err: any) {
    return {
      ok: false,
      error: 'Market data unavailable right now.',
      failedSource: 'Yahoo Finance',
      reason: err?.message || 'Unable to retrieve market quotes',
    };
  }
}

export function buildDeterministicMarketSummary(
  snapshot: MarketSessionSnapshot,
  options: { focus?: MarketSessionFocus; isCausal?: boolean } = {}
): string {
  const { session, indexes, sectors, indicators, sectorBreadth } = snapshot;
  const sentences: string[] = [];
  const isIntraday = session.state === 'REGULAR';

  const formatVerb = (pct: number): string => {
    if (pct > 0.005) return 'rose';
    if (pct < -0.005) return 'fell';
    return 'was flat at';
  };

  if (options.focus?.kind === 'index') {
    const focused = indexes.find((i) => i.symbol === options.focus?.symbol);
    if (focused) {
      const absPct = Math.abs(focused.changePercent).toFixed(2);
      const verb = formatVerb(focused.changePercent);
      sentences.push(
        isIntraday
          ? `${focused.label} ${verb} ${absPct}% on ${session.sessionDate}.`
          : `${focused.label} ${verb} ${absPct}% in the ${session.sessionDate} session.`
      );
    }
  } else if (options.focus?.kind === 'sector') {
    const focused = sectors.find((s) => s.symbol === options.focus?.symbol && s.available && s.changePercent !== null);
    if (focused && focused.changePercent !== null) {
      const absPct = Math.abs(focused.changePercent).toFixed(2);
      const verb = formatVerb(focused.changePercent);
      sentences.push(
        isIntraday
          ? `${focused.label} (${focused.symbol}) ${verb} ${absPct}% on ${session.sessionDate}.`
          : `${focused.label} (${focused.symbol}) ${verb} ${absPct}% in the ${session.sessionDate} session.`
      );
    }
  }

  const spx = indexes.find((i) => i.symbol === '^GSPC');
  if (spx && options.focus?.symbol !== '^GSPC') {
    const absPct = Math.abs(spx.changePercent).toFixed(2);
    const verb = formatVerb(spx.changePercent);
    sentences.push(
      isIntraday
        ? `The S&P 500 ${verb} ${absPct}% on ${session.sessionDate}.`
        : `The S&P 500 ${verb} ${absPct}% in the ${session.sessionDate} session.`
    );
  }

  const totalSectors = sectorBreadth.advancing + sectorBreadth.declining + sectorBreadth.unchanged;
  if (totalSectors > 0) {
    if (sectorBreadth.declining > sectorBreadth.advancing && sectorBreadth.worst) {
      sentences.push(
        `${sectorBreadth.declining} of ${totalSectors} sectors declined, with ${sectorBreadth.worst.label} (${sectorBreadth.worst.changePercent.toFixed(2)}%) the weakest.`
      );
    } else if (sectorBreadth.advancing > 0 && sectorBreadth.best) {
      sentences.push(
        `${sectorBreadth.advancing} of ${totalSectors} sectors advanced, with ${sectorBreadth.best.label} (+${sectorBreadth.best.changePercent.toFixed(2)}%) the strongest.`
      );
    }
  }

  const vix = indicators.find((i) => i.symbol === '^VIX' && i.available && i.value !== null);
  if (vix && vix.value !== null) {
    const vixVerb = (vix.change ?? 0) >= 0 ? 'rose to' : 'eased to';
    sentences.push(`The VIX ${vixVerb} ${vix.value.toFixed(2)}.`);
  }

  if (isIntraday) {
    sentences.push(`As of ${session.asOfEt} (data may be delayed).`);
  }

  if (options.isCausal) {
    sentences.push('Driver analysis is not available yet. This recap shows what moved, not why.');
  }

  return sentences.join(' ');
}
