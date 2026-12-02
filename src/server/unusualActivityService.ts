import {
  getAlpacaMarketMovers,
  getAlpacaMostActives,
  getAlpacaHistoricalBars,
  getAlpacaMultiHistoricalBars,
  getAlpacaActiveAssets,
  getAlpacaStockSnapshot,
  isAlpacaConfigured,
  ALPACA_FEED_METADATA,
  type AlpacaMoverItem,
  type AlpacaActiveItem,
  type AlpacaBar,
} from './alpacaService';
import { redactErrorMessage } from './apiCredentials';

export interface SecurityClassificationInfo {
  isCommonStock: boolean;
  instrumentType: string;
  reason?: string;
}

/**
 * Identifies warrants, rights, units, preferred shares, and non-common equities
 * using verified symbol structure and naming patterns.
 */
export function classifySecuritySymbol(symbol: string): SecurityClassificationInfo {
  const s = (symbol || '').toUpperCase().trim();
  if (!s) {
    return { isCommonStock: false, instrumentType: 'UNKNOWN', reason: 'Empty symbol' };
  }

  // Common stock warrants patterns:
  // e.g. FGIWW, MSAIW, ENGNW (5-letter ending in W or WW)
  // or dot-notation: AAA.WS, AAA.WT, AAA.W
  if (/\.WS$/i.test(s) || /\.WT$/i.test(s) || /\.W$/i.test(s) || /^[A-Z]{3,4}W{1,2}$/i.test(s)) {
    return { isCommonStock: false, instrumentType: 'WARRANT', reason: 'Warrant symbol pattern' };
  }

  // Rights patterns:
  // e.g. TRAD.RT, JACS.RT, or ending in R/RT
  if (/\.RT$/i.test(s) || /\.R$/i.test(s) || /^[A-Z]{3,4}R$/i.test(s)) {
    return { isCommonStock: false, instrumentType: 'RIGHT', reason: 'Rights offering symbol pattern' };
  }

  // Units patterns:
  // e.g. AAA.U, AAA.UN, or 5-letter ending in U
  if (/\.U$/i.test(s) || /\.UN$/i.test(s) || /^[A-Z]{3,4}U$/i.test(s)) {
    return { isCommonStock: false, instrumentType: 'UNIT', reason: 'Unit symbol pattern' };
  }

  // Preferred stock patterns:
  // e.g. AAA.PR, AAA.PRA, AAA-PA
  if (/\.PR[A-Z]?$/i.test(s) || /-[A-Z]?P[A-Z]?$/i.test(s) || /^[A-Z]{3,4}P[A-Z]$/i.test(s)) {
    return { isCommonStock: false, instrumentType: 'PREFERRED', reason: 'Preferred stock symbol pattern' };
  }

  // Default: common stock candidate
  return { isCommonStock: true, instrumentType: 'COMMON_STOCK' };
}

export interface ScannerCandidate {
  symbol: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number | null;
  volumeScope: 'CONSOLIDATED_SIP' | 'IEX_ONLY' | 'NONE';
  isConsolidatedVolume: boolean;
  relativeVolume: number | null;
  avgVolumeBaseline: number | null;
  tradeCount: number | null;
  signal: string;
  category: 'PRICE_MOMENTUM' | 'UNUSUAL_VOLUME' | 'TRADE_ACTIVITY' | 'NEW_HIGHS_LOWS';
  high52w?: number | null;
  low52w?: number | null;
  intradayHigh?: number | null;
  intradayLow?: number | null;
  highLowType?: '52W_HIGH' | '52W_LOW' | 'INTRADAY_HIGH' | 'INTRADAY_LOW' | 'NEAR_52W_HIGH' | 'NEAR_52W_LOW';
  feed: 'sip' | 'iex';
  lastUpdated: string;
  instrumentType: string;
}

export interface UnusualActivityScannerResponse {
  success: boolean;
  timestamp: string;
  marketSession: {
    isMarketOpen: boolean;
    session: 'CORE' | 'PRE' | 'POST' | 'CLOSED';
    description: string;
  };
  summary: {
    priceMomentumCount: number;
    unusualVolumeCount: number;
    tradeActivityCount: number;
    newHighsLowsCount: number;
    totalCandidates: number;
  };
  signals: {
    priceMomentum: ScannerCandidate[];
    unusualVolume: ScannerCandidate[];
    tradeActivity: ScannerCandidate[];
    newHighsLows: ScannerCandidate[];
  };
  metadata: {
    provider: string;
    feedNotice: string;
    dataIntegrity: {
      priceFeed: 'CONSOLIDATED_SIP';
      moversVolumeAvailable: false;
      mostActivesVolumeScope: 'CONSOLIDATED_SIP';
      tradeCountIsVolume: false;
      relativeVolumeBaselineDays: number;
    };
  };
  error?: string;
}

// In-memory cache for scanner results (TTL: 45 seconds)
let scannerCache: {
  timestamp: number;
  minPrice: number;
  data: UnusualActivityScannerResponse;
} | null = null;
const SCANNER_CACHE_TTL_MS = 45000;

// Ongoing refresh deduplication promise
let activeRefreshPromise: Promise<UnusualActivityScannerResponse> | null = null;

// 24-hour cache for eligible US common stock symbols from Alpaca /v2/assets
let eligibleAssetsCache: { timestamp: number; symbols: string[] } | null = null;
const ASSETS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// 15-minute cache for market-wide 52-week High/Low candidates (independent of minPrice)
let universe52wCache: { timestamp: number; candidates: ScannerCandidate[] } | null = null;
const UNIVERSE_52W_CACHE_TTL_MS = 15 * 60 * 1000;
const MAJOR_US_EXCHANGES = new Set(['NYSE', 'NASDAQ', 'AMEX', 'ARCA', 'BATS']);
const MULTI_BARS_BATCH_SIZE = 35;
const MULTI_BARS_MAX_BATCHES = 45; // ~1,575 symbols per scan; well within Alpaca rate limits
const MULTI_BARS_CONCURRENCY = 5;

export async function getEligibleUsCommonStocks(): Promise<string[]> {
  const now = Date.now();
  if (eligibleAssetsCache && now - eligibleAssetsCache.timestamp < ASSETS_CACHE_TTL_MS) {
    return eligibleAssetsCache.symbols;
  }
  const res = await getAlpacaActiveAssets();
  if (!res.success || !Array.isArray(res.data)) {
    return eligibleAssetsCache?.symbols || [];
  }
  const seen = new Set<string>();
  const symbols: string[] = [];
  for (const asset of res.data) {
    if (!asset.tradable || asset.status !== 'active') continue;
    if (!MAJOR_US_EXCHANGES.has(asset.exchange)) continue;
    const sym = asset.symbol?.trim().toUpperCase();
    if (!sym || seen.has(sym)) continue;
    if (!classifySecuritySymbol(sym).isCommonStock) continue;
    seen.add(sym);
    symbols.push(sym);
  }
  eligibleAssetsCache = { timestamp: now, symbols };
  return symbols;
}

export async function discoverUniverse52WeekCandidates(
  alreadyEvaluated: Set<string>,
  nowIso: string
): Promise<ScannerCandidate[]> {
  const now = Date.now();
  if (universe52wCache && now - universe52wCache.timestamp < UNIVERSE_52W_CACHE_TTL_MS) {
    return universe52wCache.candidates.filter((c) => !alreadyEvaluated.has(c.symbol));
  }

  const allSymbols = await getEligibleUsCommonStocks();
  const targetSymbols = allSymbols
    .filter((s) => !alreadyEvaluated.has(s))
    .slice(0, MULTI_BARS_BATCH_SIZE * MULTI_BARS_MAX_BATCHES);

  if (targetSymbols.length === 0) return [];

  const oneYearAgo = new Date(Date.now() - 365 * 24 * 3600 * 1000).toISOString();
  const batches: string[][] = [];
  for (let i = 0; i < targetSymbols.length; i += MULTI_BARS_BATCH_SIZE) {
    batches.push(targetSymbols.slice(i, i + MULTI_BARS_BATCH_SIZE));
  }

  const discovered: ScannerCandidate[] = [];
  for (let i = 0; i < batches.length; i += MULTI_BARS_CONCURRENCY) {
    const chunk = batches.slice(i, i + MULTI_BARS_CONCURRENCY);
    const results = await Promise.all(
      chunk.map((batch) =>
        getAlpacaMultiHistoricalBars(batch, {
          timeframe: '1Day',
          start: oneYearAgo,
          limit: 10000,
          feed: 'sip',
        })
      )
    );

    for (const res of results) {
      if (!res.success || !res.data?.bars) continue;
      for (const [symbol, bars] of Object.entries(res.data.bars)) {
        if (!Array.isArray(bars) || bars.length < 180) continue;
        const todayBar = bars[bars.length - 1];
        const prevBar = bars[bars.length - 2];
        const price = todayBar?.c || 0;
        if (price <= 0) continue;

        const validHighs = bars.map((b) => b.h).filter((v) => typeof v === 'number' && v > 0);
        const validLows = bars.map((b) => b.l).filter((v) => typeof v === 'number' && v > 0);
        if (validHighs.length === 0 || validLows.length === 0) continue;

        const high52w = Math.max(...validHighs);
        const low52w = Math.min(...validLows);
        const isAt52wHigh = price >= high52w * 0.995;
        const isAt52wLow = price <= low52w * 1.005;
        if (!isAt52wHigh && !isAt52wLow) continue;

        const prevClose = prevBar?.c || 0;
        const change = prevClose > 0 ? price - prevClose : 0;
        const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

        const recent20 = bars.slice(Math.max(0, bars.length - 21), bars.length - 1);
        let avgVolume20d: number | null = null;
        let relativeVolume: number | null = null;
        if (recent20.length >= 5) {
          avgVolume20d = Math.round(recent20.reduce((acc, b) => acc + (b.v || 0), 0) / recent20.length);
          if (avgVolume20d > 0 && typeof todayBar.v === 'number' && todayBar.v > 0) {
            relativeVolume = parseFloat((todayBar.v / avgVolume20d).toFixed(2));
          }
        }

        discovered.push({
          symbol,
          price,
          change: parseFloat(change.toFixed(2)),
          changePercent: parseFloat(changePercent.toFixed(2)),
          volume: typeof todayBar.v === 'number' ? todayBar.v : null,
          volumeScope: 'CONSOLIDATED_SIP',
          isConsolidatedVolume: true,
          relativeVolume,
          avgVolumeBaseline: avgVolume20d,
          tradeCount: typeof todayBar.n === 'number' ? todayBar.n : null,
          signal: isAt52wHigh ? '52-WEEK HIGH BREAKOUT' : '52-WEEK LOW BREAKDOWN',
          category: 'NEW_HIGHS_LOWS',
          high52w,
          low52w,
          intradayHigh: todayBar.h > 0 ? todayBar.h : null,
          intradayLow: todayBar.l > 0 ? todayBar.l : null,
          highLowType: isAt52wHigh ? '52W_HIGH' : '52W_LOW',
          feed: 'sip',
          lastUpdated: nowIso,
          instrumentType: classifySecuritySymbol(symbol).instrumentType,
        });
      }
    }
  }

  universe52wCache = { timestamp: Date.now(), candidates: discovered };
  return discovered;
}

/**
 * Calculates 20-day relative volume and 52-week high/low metrics using consolidated SIP historical bars.
 */
export async function calculateHistoricalMetrics(symbol: string): Promise<{
  avgVolume20d: number | null;
  relativeVolume: number | null;
  high52w: number | null;
  low52w: number | null;
  intradayHigh: number | null;
  intradayLow: number | null;
  hasSufficient52wData: boolean;
}> {
  try {
    const oneYearAgo = new Date(Date.now() - 365 * 24 * 3600 * 1000).toISOString();
    const barsRes = await getAlpacaHistoricalBars(symbol, {
      timeframe: '1Day',
      start: oneYearAgo,
      limit: 1000,
      feed: 'sip',
    });

    if (!barsRes.success || !Array.isArray(barsRes.data?.bars) || barsRes.data.bars.length === 0) {
      return {
        avgVolume20d: null,
        relativeVolume: null,
        high52w: null,
        low52w: null,
        intradayHigh: null,
        intradayLow: null,
        hasSufficient52wData: false,
      };
    }

    const bars: AlpacaBar[] = barsRes.data.bars;
    const todayBar = bars[bars.length - 1];
    const intradayHigh = todayBar.h > 0 ? todayBar.h : null;
    const intradayLow = todayBar.l > 0 ? todayBar.l : null;

    // 20-day baseline prior to the current session
    const historicalBars = bars.slice(0, bars.length - 1);
    const recent20 = historicalBars.slice(Math.max(0, historicalBars.length - 20));

    let avgVolume20d: number | null = null;
    let relativeVolume: number | null = null;

    if (recent20.length >= 5) {
      const sumVol = recent20.reduce((acc, b) => acc + (b.v || 0), 0);
      avgVolume20d = Math.round(sumVol / recent20.length);
      if (avgVolume20d > 0 && typeof todayBar.v === 'number' && todayBar.v > 0) {
        relativeVolume = parseFloat((todayBar.v / avgVolume20d).toFixed(2));
      }
    }

    // 52-week High/Low requires sufficient historical depth (at least 180 trading days)
    const hasSufficient52wData = bars.length >= 180;
    let high52w: number | null = null;
    let low52w: number | null = null;

    if (hasSufficient52wData) {
      const validHighs = bars.map((b) => b.h).filter((v) => typeof v === 'number' && v > 0);
      const validLows = bars.map((b) => b.l).filter((v) => typeof v === 'number' && v > 0);
      if (validHighs.length > 0) high52w = Math.max(...validHighs);
      if (validLows.length > 0) low52w = Math.min(...validLows);
    }

    return {
      avgVolume20d,
      relativeVolume,
      high52w,
      low52w,
      intradayHigh,
      intradayLow,
      hasSufficient52wData,
    };
  } catch {
    return {
      avgVolume20d: null,
      relativeVolume: null,
      high52w: null,
      low52w: null,
      intradayHigh: null,
      intradayLow: null,
      hasSufficient52wData: false,
    };
  }
}

/**
 * Core engine for running the UNUSUAL ACTIVITY market scanner.
 */
export async function runUnusualActivityScan(options: {
  force?: boolean;
  minPrice?: number;
}): Promise<UnusualActivityScannerResponse> {
  const now = Date.now();
  const minPrice = typeof options.minPrice === 'number' && options.minPrice >= 0 ? options.minPrice : 1.0;

  if (
    !options.force &&
    scannerCache &&
    scannerCache.minPrice === minPrice &&
    now - scannerCache.timestamp < SCANNER_CACHE_TTL_MS
  ) {
    return scannerCache.data;
  }

  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = (async () => {
    try {
      if (!isAlpacaConfigured()) {
        return {
          success: false,
          timestamp: new Date().toISOString(),
          marketSession: {
            isMarketOpen: false,
            session: 'CLOSED',
            description: 'Market data provider not configured.',
          },
          summary: {
            priceMomentumCount: 0,
            unusualVolumeCount: 0,
            tradeActivityCount: 0,
            newHighsLowsCount: 0,
            totalCandidates: 0,
          },
          signals: {
            priceMomentum: [],
            unusualVolume: [],
            tradeActivity: [],
            newHighsLows: [],
          },
          metadata: {
            provider: 'Alpaca Market Data',
            feedNotice: 'Alpaca API credentials are not configured.',
            dataIntegrity: {
              priceFeed: 'CONSOLIDATED_SIP',
              moversVolumeAvailable: false,
              mostActivesVolumeScope: 'CONSOLIDATED_SIP',
              tradeCountIsVolume: false,
              relativeVolumeBaselineDays: 20,
            },
          },
          error: 'Alpaca API credentials missing. Please set ALPACA_API_KEY and ALPACA_API_SECRET.',
        };
      }

      // Fetch movers, most active by volume, and most active by trades in parallel
      const [moversRes, activesVolumeRes, activesTradesRes] = await Promise.all([
        getAlpacaMarketMovers({ top: 50 }),
        getAlpacaMostActives({ by: 'volume', top: 50 }),
        getAlpacaMostActives({ by: 'trades', top: 50 }),
      ]);

      const nowIso = new Date().toISOString();

      // 1. PRICE MOMENTUM CANDIDATES (Movers)
      const priceMomentumCandidates: ScannerCandidate[] = [];
      const allMovers: AlpacaMoverItem[] = [
        ...(moversRes.data?.gainers || []),
        ...(moversRes.data?.losers || []),
      ];

      for (const item of allMovers) {
        const classInfo = classifySecuritySymbol(item.symbol);
        if (!classInfo.isCommonStock) continue;
        if (typeof item.price === 'number' && item.price < minPrice) continue;

        const isGainer = item.percent_change >= 0;
        const absChg = Math.abs(item.percent_change);
        let signalLabel = isGainer ? 'SURGE GAINER' : 'SHARP DECLINE';
        if (absChg >= 20) signalLabel = isGainer ? 'EXTREME BREAKOUT' : 'EXTREME BREAKDOWN';

        priceMomentumCandidates.push({
          symbol: item.symbol,
          price: item.price,
          change: item.change,
          changePercent: item.percent_change,
          volume: null,
          volumeScope: 'NONE',
          isConsolidatedVolume: false,
          relativeVolume: null,
          avgVolumeBaseline: null,
          tradeCount: null,
          signal: signalLabel,
          category: 'PRICE_MOMENTUM',
          feed: 'sip',
          lastUpdated: moversRes.data?.last_updated || nowIso,
          instrumentType: classInfo.instrumentType,
        });
      }

      // Sort price momentum by absolute percent change descending
      priceMomentumCandidates.sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent));

      // 2. UNUSUAL VOLUME CANDIDATES
      const rawVolumeActives: AlpacaActiveItem[] = activesVolumeRes.data?.most_actives || [];
      const volumeCandidatesRaw: Array<{
        symbol: string;
        volume: number;
        trade_count: number;
        classInfo: SecurityClassificationInfo;
      }> = [];

      for (const item of rawVolumeActives) {
        const classInfo = classifySecuritySymbol(item.symbol);
        if (!classInfo.isCommonStock) continue;
        volumeCandidatesRaw.push({
          symbol: item.symbol,
          volume: item.volume,
          trade_count: item.trade_count,
          classInfo,
        });
      }

      // Retrieve snapshot and historical baseline for top volume candidates to compute relative volume & price
      const topVolumeCandidates = volumeCandidatesRaw.slice(0, 20);
      const volumeMetrics = await Promise.all(
        topVolumeCandidates.map(async (cand) => {
          const [metrics, snapRes] = await Promise.all([
            calculateHistoricalMetrics(cand.symbol),
            getAlpacaStockSnapshot(cand.symbol),
          ]);
          return { cand, metrics, snap: snapRes.data };
        })
      );

      const unusualVolumeCandidates: ScannerCandidate[] = [];
      const newHighsLowsCandidates: ScannerCandidate[] = [];

      for (const { cand, metrics, snap } of volumeMetrics) {
        const price =
          snap?.latestTrade?.p ||
          snap?.minuteBar?.c ||
          snap?.dailyBar?.c ||
          0;

        if (price > 0 && price < minPrice) continue;

        const prevClose = snap?.prevDailyBar?.c || 0;
        const change = prevClose > 0 && price > 0 ? price - prevClose : 0;
        const changePercent = prevClose > 0 && price > 0 ? (change / prevClose) * 100 : 0;

        let signalLabel = 'ELEVATED CONSOLIDATED VOL';
        if (metrics.relativeVolume !== null) {
          if (metrics.relativeVolume >= 3.0) signalLabel = 'SUPER-SPIKE VOL (>3x 20D)';
          else if (metrics.relativeVolume >= 1.5) signalLabel = 'UNUSUAL HIGH VOL (>1.5x 20D)';
          else if (metrics.relativeVolume < 0.8) signalLabel = 'MODERATE VOL (<0.8x 20D)';
        }

        unusualVolumeCandidates.push({
          symbol: cand.symbol,
          price,
          change: parseFloat(change.toFixed(2)),
          changePercent: parseFloat(changePercent.toFixed(2)),
          volume: cand.volume,
          volumeScope: 'CONSOLIDATED_SIP',
          isConsolidatedVolume: true,
          relativeVolume: metrics.relativeVolume,
          avgVolumeBaseline: metrics.avgVolume20d,
          tradeCount: cand.trade_count,
          signal: signalLabel,
          category: 'UNUSUAL_VOLUME',
          feed: 'sip',
          lastUpdated: activesVolumeRes.data?.last_updated || nowIso,
          instrumentType: cand.classInfo.instrumentType,
        });

        // Evaluate 52-week & Intraday High/Low signal
        if (price > 0 && metrics.hasSufficient52wData && metrics.high52w && metrics.low52w) {
          const isAt52wHigh = price >= metrics.high52w * 0.995;
          const isAt52wLow = price <= metrics.low52w * 1.005;

          if (isAt52wHigh || isAt52wLow) {
            newHighsLowsCandidates.push({
              symbol: cand.symbol,
              price,
              change: parseFloat(change.toFixed(2)),
              changePercent: parseFloat(changePercent.toFixed(2)),
              volume: cand.volume,
              volumeScope: 'CONSOLIDATED_SIP',
              isConsolidatedVolume: true,
              relativeVolume: metrics.relativeVolume,
              avgVolumeBaseline: metrics.avgVolume20d,
              tradeCount: cand.trade_count,
              signal: isAt52wHigh ? '52-WEEK HIGH BREAKOUT' : '52-WEEK LOW BREAKDOWN',
              category: 'NEW_HIGHS_LOWS',
              high52w: metrics.high52w,
              low52w: metrics.low52w,
              intradayHigh: metrics.intradayHigh,
              intradayLow: metrics.intradayLow,
              highLowType: isAt52wHigh ? '52W_HIGH' : '52W_LOW',
              feed: 'sip',
              lastUpdated: activesVolumeRes.data?.last_updated || nowIso,
              instrumentType: cand.classInfo.instrumentType,
            });
          }
        }
      }

      // Sort unusual volume candidates by relative volume (or volume when rVol is null)
      unusualVolumeCandidates.sort((a, b) => {
        if (a.relativeVolume !== null && b.relativeVolume !== null) {
          return b.relativeVolume - a.relativeVolume;
        }
        return (b.volume || 0) - (a.volume || 0);
      });

      // Also evaluate price momentum candidates (not already checked via volumeMetrics) for 52-week High/Low
      const evaluatedSymbols = new Set(volumeMetrics.map((v) => v.cand.symbol));
      const momentumFor52w = priceMomentumCandidates.filter((c) => !evaluatedSymbols.has(c.symbol));
      const momentumMetrics = await Promise.all(
        momentumFor52w.map(async (cand) => ({
          cand,
          metrics: await calculateHistoricalMetrics(cand.symbol),
        }))
      );

      for (const { cand, metrics } of momentumMetrics) {
        if (cand.price > 0 && metrics.hasSufficient52wData && metrics.high52w && metrics.low52w) {
          const isAt52wHigh = cand.price >= metrics.high52w * 0.995;
          const isAt52wLow = cand.price <= metrics.low52w * 1.005;

          if (isAt52wHigh || isAt52wLow) {
            newHighsLowsCandidates.push({
              ...cand,
              relativeVolume: metrics.relativeVolume,
              avgVolumeBaseline: metrics.avgVolume20d,
              signal: isAt52wHigh ? '52-WEEK HIGH BREAKOUT' : '52-WEEK LOW BREAKDOWN',
              category: 'NEW_HIGHS_LOWS',
              high52w: metrics.high52w,
              low52w: metrics.low52w,
              intradayHigh: metrics.intradayHigh,
              intradayLow: metrics.intradayLow,
              highLowType: isAt52wHigh ? '52W_HIGH' : '52W_LOW',
            });
          }
        }
      }

      // Also scan broader eligible US equity universe via batched multi-symbol historical bars
      const allEvaluated = new Set<string>([
        ...Array.from(evaluatedSymbols),
        ...momentumFor52w.map((c) => c.symbol),
      ]);
      const universe52w = await discoverUniverse52WeekCandidates(allEvaluated, nowIso);
      for (const cand of universe52w) {
        if (cand.price >= minPrice) {
          newHighsLowsCandidates.push(cand);
        }
      }

      // 3. TRADE ACTIVITY CANDIDATES
      const rawTradesActives: AlpacaActiveItem[] = activesTradesRes.data?.most_actives || [];
      const tradeCandidatesRaw: Array<{
        symbol: string;
        trade_count: number;
        volume: number;
        classInfo: SecurityClassificationInfo;
      }> = [];

      for (const item of rawTradesActives) {
        const classInfo = classifySecuritySymbol(item.symbol);
        if (!classInfo.isCommonStock) continue;
        tradeCandidatesRaw.push({
          symbol: item.symbol,
          trade_count: item.trade_count,
          volume: item.volume,
          classInfo,
        });
      }

      // Snapshot prices for top trade activity candidates
      const topTradeCandidates = tradeCandidatesRaw.slice(0, 20);
      const tradeSnapshots = await Promise.all(
        topTradeCandidates.map(async (cand) => {
          const snapRes = await getAlpacaStockSnapshot(cand.symbol);
          return { cand, snap: snapRes.data };
        })
      );

      const tradeActivityCandidates: ScannerCandidate[] = [];
      for (const { cand, snap } of tradeSnapshots) {
        const price =
          snap?.latestTrade?.p ||
          snap?.minuteBar?.c ||
          snap?.dailyBar?.c ||
          0;

        if (price > 0 && price < minPrice) continue;

        const prevClose = snap?.prevDailyBar?.c || 0;
        const change = prevClose > 0 && price > 0 ? price - prevClose : 0;
        const changePercent = prevClose > 0 && price > 0 ? (change / prevClose) * 100 : 0;

        let signalLabel = 'INTENSE ORDER FLOW';
        if (cand.trade_count >= 1000000) signalLabel = 'HYPER-TRADE VELOCITY (>1M TRADES)';
        else if (cand.trade_count >= 250000) signalLabel = 'HEAVY ORDER FLOW (>250K TRADES)';

        tradeActivityCandidates.push({
          symbol: cand.symbol,
          price,
          change: parseFloat(change.toFixed(2)),
          changePercent: parseFloat(changePercent.toFixed(2)),
          volume: cand.volume,
          volumeScope: 'CONSOLIDATED_SIP',
          isConsolidatedVolume: true,
          relativeVolume: null,
          avgVolumeBaseline: null,
          tradeCount: cand.trade_count,
          signal: signalLabel,
          category: 'TRADE_ACTIVITY',
          feed: 'sip',
          lastUpdated: activesTradesRes.data?.last_updated || nowIso,
          instrumentType: cand.classInfo.instrumentType,
        });
      }

      // Sort by trade count descending
      tradeActivityCandidates.sort((a, b) => (b.tradeCount || 0) - (a.tradeCount || 0));

      const totalCandidates =
        priceMomentumCandidates.length +
        unusualVolumeCandidates.length +
        tradeActivityCandidates.length +
        newHighsLowsCandidates.length;

      const responsePayload: UnusualActivityScannerResponse = {
        success: true,
        timestamp: nowIso,
        marketSession: {
          isMarketOpen: true,
          session: 'CORE',
          description: 'Market activity scan active across consolidated SIP screener endpoints.',
        },
        summary: {
          priceMomentumCount: priceMomentumCandidates.length,
          unusualVolumeCount: unusualVolumeCandidates.length,
          tradeActivityCount: tradeActivityCandidates.length,
          newHighsLowsCount: newHighsLowsCandidates.length,
          totalCandidates,
        },
        signals: {
          priceMomentum: priceMomentumCandidates,
          unusualVolume: unusualVolumeCandidates,
          tradeActivity: tradeActivityCandidates,
          newHighsLows: newHighsLowsCandidates,
        },
        metadata: {
          provider: 'Alpaca Market Data (Consolidated SIP Screener)',
          feedNotice:
            'Movers use consolidated SIP pricing without volume. Most-active volume provides consolidated US market volume. Trade count reflects SIP transaction order frequency.',
          dataIntegrity: {
            priceFeed: 'CONSOLIDATED_SIP',
            moversVolumeAvailable: false,
            mostActivesVolumeScope: 'CONSOLIDATED_SIP',
            tradeCountIsVolume: false,
            relativeVolumeBaselineDays: 20,
          },
        },
      };

      scannerCache = {
        timestamp: now,
        minPrice,
        data: responsePayload,
      };

      return responsePayload;
    } catch (err: any) {
      const safeError = redactErrorMessage(err, 'Failed to complete unusual activity scan.');
      return {
        success: false,
        timestamp: new Date().toISOString(),
        marketSession: {
          isMarketOpen: false,
          session: 'CLOSED',
          description: 'Scanner encountered an error.',
        },
        summary: {
          priceMomentumCount: 0,
          unusualVolumeCount: 0,
          tradeActivityCount: 0,
          newHighsLowsCount: 0,
          totalCandidates: 0,
        },
        signals: {
          priceMomentum: [],
          unusualVolume: [],
          tradeActivity: [],
          newHighsLows: [],
        },
        metadata: {
          provider: 'Alpaca Market Data',
          feedNotice: 'Scanner service error.',
          dataIntegrity: {
            priceFeed: 'CONSOLIDATED_SIP',
            moversVolumeAvailable: false,
            mostActivesVolumeScope: 'CONSOLIDATED_SIP',
            tradeCountIsVolume: false,
            relativeVolumeBaselineDays: 20,
          },
        },
        error: safeError,
      };
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}
