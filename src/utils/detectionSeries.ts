import type { StockData } from '../types';

export type DetectionBar = {
  date: string;
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isMarketCloseSnapshot?: boolean;
};

export type DisplayBar = StockData['history'][number];

export const CHART_INTERVALS = [
  '5m',
  '15m',
  '30m',
  '1h',
  '1D',
  '1W',
  '1M',
  '3M',
  '6M',
  '1Y',
] as const;

export type ChartInterval = (typeof CHART_INTERVALS)[number];

export const CHART_INTERVAL_STORAGE_KEY = 'quorix_gp_interval_v1';

const VALID_CHART_INTERVAL_SET = new Set<string>(CHART_INTERVALS);

export function isValidChartInterval(value: unknown): value is ChartInterval {
  return typeof value === 'string' && VALID_CHART_INTERVAL_SET.has(value);
}

export function loadSavedChartInterval(fallback: ChartInterval = '1h'): ChartInterval {
  try {
    const raw = localStorage.getItem(CHART_INTERVAL_STORAGE_KEY);
    if (isValidChartInterval(raw)) {
      return raw;
    }
  } catch {
    // ignore storage errors (e.g. SSR or restricted storage)
  }
  return fallback;
}

export function saveChartInterval(interval: ChartInterval): void {
  if (!isValidChartInterval(interval)) return;
  try {
    localStorage.setItem(CHART_INTERVAL_STORAGE_KEY, interval);
  } catch {
    // ignore storage errors
  }
}

/**
 * Options for configuring detection bar extraction and filtering.
 */
export interface DetectionSeriesOptions {
  interval: string;
  maxBars?: number;
  splits?: Array<{
    date: number;
    isoDate: string;
    numerator: number;
    denominator: number;
    splitRatio: string;
    multiplier: number;
  }>;
  tz?: string;
  meta?: {
    regularMarketTime?: number;
    currentTradingPeriod?: {
      regular?: {
        start?: number;
        end?: number;
      };
    };
  };
}

/**
 * Seconds duration per bar for standard timeframe intervals.
 */
export const INTERVAL_SECONDS: Record<string, number> = {
  '5m': 5 * 60,
  '15m': 15 * 60,
  '30m': 30 * 60,
  '1h': 60 * 60,
  '1D': 24 * 60 * 60,
  '1W': 7 * 24 * 60 * 60,
  '1M': 31 * 24 * 60 * 60,
  '3M': 24 * 60 * 60,
  '6M': 24 * 60 * 60,
  '1Y': 24 * 60 * 60,
};

/**
 * Aggregates finer-granularity raw bars into contiguous higher-interval bars.
 * For example, 1-minute or 2-minute bars aggregated into 5m, 15m, 30m, or 1h bars.
 *
 * Each bucket OHLC:
 * - open: first bar's open
 * - high: max high across the bucket
 * - low: min low across the bucket
 * - close: last bar's close
 * - volume: sum of volumes across the bucket
 */
export function aggregateBarsIntoInterval(
  bars: DetectionBar[],
  bucketSeconds: number
): DetectionBar[] {
  if (bars.length === 0 || bucketSeconds <= 0) return [];

  // Group bars into interval buckets based on floor(timestamp / bucketSeconds)
  const buckets = new Map<number, DetectionBar[]>();

  for (const bar of bars) {
    if (!Number.isFinite(bar.timestamp) || bar.timestamp <= 0) continue;
    const bucketTs = Math.floor(bar.timestamp / bucketSeconds) * bucketSeconds;
    const existing = buckets.get(bucketTs);
    if (!existing) {
      buckets.set(bucketTs, [bar]);
    } else {
      existing.push(bar);
    }
  }

  const sortedBucketKeys = Array.from(buckets.keys()).sort((a, b) => a - b);
  const aggregated: DetectionBar[] = [];

  for (const bucketTs of sortedBucketKeys) {
    const bucketBars = buckets.get(bucketTs)!;
    bucketBars.sort((a, b) => a.timestamp - b.timestamp);

    const first = bucketBars[0];
    const last = bucketBars[bucketBars.length - 1];

    let maxHigh = -Infinity;
    let minLow = Infinity;
    let sumVol = 0;

    for (const b of bucketBars) {
      if (b.high > maxHigh) maxHigh = b.high;
      if (b.low < minLow) minLow = b.low;
      sumVol += b.volume;
    }

    aggregated.push({
      date: first.date,
      timestamp: bucketTs,
      open: first.open,
      high: Number(maxHigh.toFixed(3)),
      low: Number(minLow.toFixed(3)),
      close: last.close,
      volume: Math.round(sumVol),
      isMarketCloseSnapshot: false,
    });
  }

  return aggregated;
}

/**
 * Drops bars that occurred strictly prior to the most recent stock split.
 * This guarantees pattern recognition algorithms never encounter artificial gap distortions.
 */
export function filterPreSplitBars<T extends { timestamp: number }>(
  bars: T[],
  splits?: Array<{ date: number }>
): T[] {
  if (!splits || splits.length === 0 || bars.length === 0) {
    return bars;
  }

  const validSplitDates = splits
    .map((s) => s.date)
    .filter((d) => typeof d === 'number' && Number.isFinite(d) && d > 0);

  if (validSplitDates.length === 0) {
    return bars;
  }

  const mostRecentSplitDate = Math.max(...validSplitDates);
  const postSplitBars = bars.filter((b) => b.timestamp >= mostRecentSplitDate);

  // If all bars are pre-split (e.g. split happened in the future or after last bar), retain all
  return postSplitBars.length > 0 ? postSplitBars : bars;
}

/**
 * Filters out unclosed/incomplete forming bars and closing snapshot markers.
 */
export function filterClosedDetectionBars(
  bars: DetectionBar[],
  meta?: DetectionSeriesOptions['meta'],
  interval = '1h'
): DetectionBar[] {
  if (bars.length === 0) return [];

  // 1. Exclude market close snapshot bars
  let cleaned = bars.filter((b) => !b.isMarketCloseSnapshot);
  if (cleaned.length === 0) return [];

  // Sort chronologically ascending
  cleaned.sort((a, b) => a.timestamp - b.timestamp);

  // 2. Exclude the final bar if it is currently forming / unclosed
  const lastBar = cleaned[cleaned.length - 1];
  const regularMarketTime = meta?.regularMarketTime;
  const regularEnd = meta?.currentTradingPeriod?.regular?.end;

  let isLastBarForming = false;
  const bucketSec = INTERVAL_SECONDS[interval] || 3600;

  if (typeof regularMarketTime === 'number' && regularMarketTime > 0) {
    // If the regular trading session has ended (e.g. after 16:00 ET), then all bars within regular session are closed
    const sessionClosed = typeof regularEnd === 'number' && regularMarketTime >= regularEnd;
    if (!sessionClosed) {
      // During active session: if last bar timestamp equals the live tick regularMarketTime,
      // or if regularMarketTime falls inside the bar's open duration [timestamp, timestamp + bucketSec)
      if (
        lastBar.timestamp === regularMarketTime ||
        (regularMarketTime >= lastBar.timestamp && regularMarketTime < lastBar.timestamp + bucketSec)
      ) {
        isLastBarForming = true;
      }
    }
  }

  if (isLastBarForming && cleaned.length > 1) {
    cleaned = cleaned.slice(0, cleaned.length - 1);
  }

  return cleaned;
}

/**
 * Pure helper that maps each detection bar to its corresponding bar in the displayed `history` by timestamp.
 *
 * Rules:
 * - Candlestick patterns draw ONLY where a detection bar matches a displayed candle by EXACT timestamp.
 * - When exactMatchOnly is true (default for candlestick patterns), snapping is removed.
 * - When exactMatchOnly is false, snaps to the nearest displayed bar within tolerance.
 * - Returns the displayed index if matched, or null otherwise.
 */
export function mapDetectionBarToDisplayIndex(
  detectionTimestamp: number,
  displayBars: DisplayBar[],
  interval = '1h',
  exactMatchOnly = true,
  customToleranceSec?: number
): number | null {
  if (!displayBars || displayBars.length === 0 || !Number.isFinite(detectionTimestamp)) {
    return null;
  }

  for (let i = 0; i < displayBars.length; i++) {
    const dTs = displayBars[i].timestamp;
    if (dTs === detectionTimestamp) {
      return i; // Exact timestamp match
    }
  }

  if (exactMatchOnly) {
    return null;
  }

  const intervalSec = INTERVAL_SECONDS[interval] || 3600;
  const tolerance = customToleranceSec ?? Math.max(60, intervalSec * 0.75);

  let closestIndex: number | null = null;
  let minDiff = Infinity;

  for (let i = 0; i < displayBars.length; i++) {
    const dTs = displayBars[i].timestamp;
    if (typeof dTs !== 'number' || !Number.isFinite(dTs)) continue;

    const diff = Math.abs(dTs - detectionTimestamp);
    if (diff < minDiff && diff <= tolerance) {
      minDiff = diff;
      closestIndex = i;
    }
  }

  return closestIndex;
}
