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

export const MARKET_CAUSAL_SYSTEM_INSTRUCTION = [
  'You are a concise, strictly grounded financial analyst answering market-causality questions.',
  'Target 2–4 substantive sentences for straightforward market-causality questions.',
  'Distinguish between: (1) market observations (indexes, breadth, sector performance, volatility, yields, commodities, FX), (2) potential catalysts (Fed developments, economic releases, Treasury yield/inflation shifts, earnings, geopolitical/policy news), and (3) technical indicators (death crosses, moving averages, support/resistance, momentum).',
  'Technical indicators describe market conditions and must NEVER be presented as proven causes of a market move merely because a headline mentions them.',
  'Do not treat correlation between two market movements as proof of causation.',
  'Use numbered headlines to identify and substantiate credible catalysts, not to automatically treat the most prominent headline as the explanation.',
  'Corroborate explanations with the supplied market snapshot data while respecting individual indicator timestamps (do not treat non-session-aligned or differently timed observations as perfectly synchronized).',
  'Explain the market move directly using observable market data. Mention a specific catalyst only when supported by credible evidence with a verified publisher article URL; if none is established, simply omit catalyst discussion.',
  'Never discuss headline availability, supplied lists, missing or unverified URLs, source filtering, or inability to establish a catalyst. Never use phrases such as "No headline directly explains...", "No headline in the supplied list...", "The available evidence does not establish...", "The supplied sources do not show...", "There is no confirmed catalyst...", or "No other headline directly explains the decline."',
  'Do NOT repeat the S&P 500 price/percent change line or reproduce the MARKET SESSION tables.',
  'Do not invent market data or catalysts. When a specific headline directly supports a material claim, quote its exact published title verbatim and hyperlink it using markdown ([Exact Article Title](URL)) with the exact URL provided. Never paraphrase, rewrite, or invent article titles.',
  'Avoid generic references such as "the headline that...", "the headline that states...", "the headline suggests...", "the headline signals...", "according to a headline...", "as reported in the news...", or "one report suggested...".',
  'Do not cite a headline without a verified publisher article URL (e.g., unusable aggregator redirects) as a verified catalyst. When no verified article supports a catalyst, focus directly on observable market movements and omit catalyst commentary.',
  'Never write numbered inline citations such as [1], [2], [headline 1], [source 3], or "headline [1]". Do not write inline publisher or source labels such as [market snapshot], [Source: ...], [Reuters], [Yahoo Finance], or (Source: ...) in response text.',
].join(' ');

function formatSignedPct(val: number): string {
  return `${val > 0 ? '+' : ''}${val.toFixed(2)}%`;
}

function formatTimestampNote(
  quoteTimeEt: string | null,
  sessionAsOfEt: string,
  sessionAligned = true
): string {
  const notes: string[] = [];
  if (quoteTimeEt && quoteTimeEt !== sessionAsOfEt) {
    notes.push(`as of ${quoteTimeEt}`);
  } else if (quoteTimeEt) {
    notes.push(`as of ${quoteTimeEt}`);
  }
  if (!sessionAligned) {
    notes.push('not session-aligned');
  }
  return notes.length > 0 ? ` (${notes.join(', ')})` : '';
}

export function buildMarketCausalContext(snapshot: MarketSessionSnapshot): string {
  const { session, indexes, sectors, indicators, sectorBreadth } = snapshot;
  const lines: string[] = [];

  lines.push(
    `Session: ${session.sessionDate} (${session.state}), as of ${session.asOfEt}`
  );

  if (indexes.length > 0) {
    const indexParts = indexes
      .filter((idx) => typeof idx.changePercent === 'number' && Number.isFinite(idx.changePercent))
      .map(
        (idx) =>
          `${idx.label}: ${formatSignedPct(idx.changePercent)}${formatTimestampNote(idx.quoteTimeEt, session.asOfEt, true)}`
      );
    if (indexParts.length > 0) {
      lines.push(`Major indexes: ${indexParts.join('; ')}`);
    }
  }

  const totalSectors = sectorBreadth.advancing + sectorBreadth.declining + sectorBreadth.unchanged;
  if (totalSectors > 0) {
    const breadthSummary = `Sector breadth: ${sectorBreadth.advancing} advancing, ${sectorBreadth.declining} declining, ${sectorBreadth.unchanged} unchanged (of ${totalSectors}).`;
    lines.push(breadthSummary);
  }

  const availableSectors = sectors
    .filter((s) => s.available && typeof s.changePercent === 'number' && Number.isFinite(s.changePercent))
    .sort((a, b) => (a.changePercent ?? 0) - (b.changePercent ?? 0));
  if (availableSectors.length > 0) {
    const sectorParts = availableSectors.map(
      (s) =>
        `${s.label} (${s.symbol}): ${formatSignedPct(s.changePercent as number)}${formatTimestampNote(s.quoteTimeEt, session.asOfEt, true)}`
    );
    lines.push(`Sectors: ${sectorParts.join('; ')}`);
  }

  const indicatorParts: string[] = [];
  for (const ind of indicators) {
    if (!ind.available || ind.value === null || !Number.isFinite(ind.value)) continue;
    const ts = formatTimestampNote(ind.quoteTimeEt, session.asOfEt, ind.sessionAligned);
    if (ind.kind === 'vix') {
      const pctPart =
        ind.changePercent !== null && Number.isFinite(ind.changePercent)
          ? ` (${formatSignedPct(ind.changePercent)})`
          : '';
      indicatorParts.push(`${ind.label}: ${ind.value.toFixed(2)}${pctPart}${ts}`);
    } else if (ind.kind === 'yield') {
      const bpsPart =
        ind.changeBps !== null && Number.isFinite(ind.changeBps)
          ? ` (${ind.changeBps > 0 ? '+' : ''}${ind.changeBps.toFixed(1)} bps)`
          : ind.change !== null && Number.isFinite(ind.change)
            ? ` (${ind.change > 0 ? '+' : ''}${ind.change.toFixed(3)} pts)`
            : '';
      indicatorParts.push(`${ind.label}: ${ind.value.toFixed(2)}%${bpsPart}${ts}`);
    } else {
      const pctPart =
        ind.changePercent !== null && Number.isFinite(ind.changePercent)
          ? ` (${formatSignedPct(ind.changePercent)})`
          : '';
      indicatorParts.push(`${ind.label}: ${ind.value.toFixed(2)}${pctPart}${ts}`);
    }
  }
  if (indicatorParts.length > 0) {
    lines.push(`Indicators: ${indicatorParts.join('; ')}`);
  }

  return lines.join('\n');
}

const MARKET_RELEVANT_HEADLINE_RE =
  /\b(?:fed|federal\s+reserve|fomc|powell|rate\s+hike|rate\s+cut|interest\s+rate|monetary\s+policy|hawkish|dovish|treasury|yield|bond|cpi|pce|ppi|inflation|jobs?\s+report|payroll|unemployment|gdp|retail\s+sales|ism|pmi|economy|economic|recession|s&p\s*500|nasdaq|dow\s+jones|russell\s*2000|stock\s+market|wall\s+street|stocks?|equities|shares?|sell-?off|rally|closes?\s+(?:lower|higher|down|up)|opens?\s+(?:lower|higher|down|up)|falls?|drops?|slides?|surges?|tumbles?|vix|volatility|oil|crude|opec|gold|dollar|tariff|sanction|earnings|guidance|revenue|profit|sector|semiconductor|tech\s+stocks?|bank\s+stocks?|etf|market\s+crash|correction|bear\s+market|bull\s+market)\b/i;

export function filterRelevantMarketHeadlines<T extends { title: string }>(
  headlines: T[]
): T[] {
  if (!headlines || headlines.length === 0) return [];
  const relevant = headlines.filter((h) => h?.title && MARKET_RELEVANT_HEADLINE_RE.test(h.title));
  return relevant.length > 0 ? relevant : headlines;
}

export function buildMarketCausalPrompt(params: {
  command: string;
  snapshot: MarketSessionSnapshot;
  premiseNote?: string | null;
  headlineLines?: string;
}): string {
  const marketContext = buildMarketCausalContext(params.snapshot);
  return [
    `Answer "${params.command}" in 2–4 substantive sentences using ONLY the market data and numbered headlines below.`,
    params.premiseNote ? `Premise check: ${params.premiseNote}` : '',
    `Describe actual market behavior and highlight the most important supporting market evidence (breadth, sectors, volatility, yields, commodities/FX as relevant). Mention a specific catalyst only when supported by a credible headline with a verified URL; otherwise simply omit catalyst discussion.`,
    `Do NOT claim technical indicators (such as a death cross) caused the move, do NOT summarize unrelated headlines, do NOT narrate your research process, and do NOT repeat the S&P 500 price/percent line or reproduce MARKET SESSION tables.`,
    `When referencing a supplied article as evidence, reproduce its EXACT published title verbatim without any publisher prefix and link it using markdown ([Exact Article Title](URL)). Example: "as reported in [US closes lower as Fed favors more rate hikes](URL)." Never paraphrase titles or write "the headline that..." followed by a summary. Never write numbered citations like [1], [headline 1], or [source 3].`,
    `Market snapshot:\n${marketContext}`,
    params.headlineLines ? `Headlines:\n${params.headlineLines}` : `Headlines: none retrieved.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
