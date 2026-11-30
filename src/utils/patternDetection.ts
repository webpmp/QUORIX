import type { DetectionBar } from './detectionSeries';

export type PatternSentiment = 'bullish' | 'bearish' | 'neutral';

export interface DetectedPattern {
  id: string; // stable, e.g. `${key}-${endTimestamp}`
  key: string; // e.g. 'hammer', 'bullish_engulfing'
  name: string; // short display name
  family: 'candlestick' | 'structural';
  sentiment: PatternSentiment;
  startIndex: number; // index in the detection series
  endIndex: number; // index in the detection series
  confirmedAtIndex: number; // first bar at which this was knowable (no look-ahead)
  confidence: number; // 0..1
  keyPoints?: Array<{ index: number; price: number; label?: string }>;
}

export interface CandlestickConfig {
  /** Minimum range ratio compared to trailing average range (filters out flat noise bars) */
  minRangeRatio: number;
  /** Max body-to-range ratio for Doji */
  dojiMaxBodyRatio: number;
  /** Hammer & Inverted Hammer lower/upper wick ratio of candle range */
  hammerMinWickRatio: number;
  /** Hammer & Inverted Hammer max opposite wick ratio */
  hammerMaxOppositeWickRatio: number;
  /** Max body ratio for Hammer / Hanging Man */
  hammerMaxBodyRatio: number;
  /** Number of bars looked back to determine trend context (default: 5) */
  trendLookback: number;
  /** Multiplier of ATR(14) required over the trend lookback window (default: 1.0) */
  trendAtrMultiplier: number;
  /** Lookback period for ATR volatility calculation (default: 14) */
  atrPeriod: number;
  /** Star pattern gap ratio */
  starMinGapRatio: number;
  /** Minimum body-to-ATR ratio for the engulfed (previous) candle (default: 0.25) */
  engulfedMinBodyAtrRatio: number;
  /** Minimum multiplier of engulfing body vs engulfed body (default: 1.15) */
  engulfingMinBodyMultiplier: number;
  /** Minimum body-to-ATR ratio for the engulfing candle (default: 0.50) */
  engulfingMinBodyAtrRatio: number;
  /** Minimum body-to-ATR ratio for Morning/Evening star outer candles (default: 0.50) */
  starMinBodyAtrRatio: number;
  /** Maximum body-to-range ratio for Morning/Evening star middle candle (default: 0.45) */
  starMiddleMaxBodyRatio: number;
  /** Minimum body-to-ATR ratio for Three White Soldiers and Three Black Crows candles (default: 0.35) */
  soldiersMinBodyAtrRatio: number;
}

export const DEFAULT_CANDLESTICK_CONFIG: CandlestickConfig = {
  minRangeRatio: 0.35,
  dojiMaxBodyRatio: 0.08,
  hammerMinWickRatio: 0.60,
  hammerMaxOppositeWickRatio: 0.15,
  hammerMaxBodyRatio: 0.35,
  trendLookback: 5,
  trendAtrMultiplier: 1.0,
  atrPeriod: 14,
  starMinGapRatio: 0.05,
  engulfedMinBodyAtrRatio: 0.25,
  engulfingMinBodyMultiplier: 1.15,
  engulfingMinBodyAtrRatio: 0.50,
  starMinBodyAtrRatio: 0.50,
  starMiddleMaxBodyRatio: 0.45,
  soldiersMinBodyAtrRatio: 0.35,
};

/**
 * Computes Average True Range over `period` bars strictly before `atIndex`.
 * No look-ahead: only examines bars prior to `atIndex`.
 * Returns null if fewer than `period` bars are available (warmup protection).
 */
export function computePriorATR(
  bars: DetectionBar[],
  atIndex: number,
  period = DEFAULT_CANDLESTICK_CONFIG.atrPeriod
): number | null {
  if (atIndex < period || atIndex <= 0) return null;

  // Need true ranges for the period bars immediately preceding atIndex:
  // indices: [atIndex - period, atIndex - 1]
  const startIndex = atIndex - period;
  let trSum = 0;

  for (let i = startIndex; i < atIndex; i++) {
    const curr = bars[i];
    const prev = i > 0 ? bars[i - 1] : null;

    const tr = prev
      ? Math.max(
          curr.high - curr.low,
          Math.abs(curr.high - prev.close),
          Math.abs(curr.low - prev.close)
        )
      : curr.high - curr.low;

    trSum += tr;
  }

  return trSum / period;
}

/**
 * Determines trend direction across a preceding lookback slice strictly before `atIndex`.
 * Volatility-relative rule:
 * - Uptrend: close[atIndex - 1] - close[atIndex - 1 - lookback] >= trendAtrMultiplier * ATR(14)
 * - Downtrend: close[atIndex - 1 - lookback] - close[atIndex - 1] >= trendAtrMultiplier * ATR(14)
 * - Sideways: net close change is less than 1.0x ATR(14), or insufficient warmup bars.
 * No look-ahead: only examines bars prior to `atIndex`.
 */
export function getPrecedingTrend(
  bars: DetectionBar[],
  atIndex: number,
  lookback = DEFAULT_CANDLESTICK_CONFIG.trendLookback,
  atrMultiplier = DEFAULT_CANDLESTICK_CONFIG.trendAtrMultiplier,
  atrPeriod = DEFAULT_CANDLESTICK_CONFIG.atrPeriod
): 'uptrend' | 'downtrend' | 'sideways' {
  // Required warmup: at least atrPeriod + lookback bars
  const requiredBars = Math.max(atrPeriod, lookback);
  if (atIndex < requiredBars || atIndex <= 0) return 'sideways';

  const atr = computePriorATR(bars, atIndex, atrPeriod);
  if (atr === null || atr <= 0) return 'sideways';

  const startIdx = atIndex - 1 - lookback;
  if (startIdx < 0) return 'sideways';

  const startClose = bars[startIdx].close;
  const endClose = bars[atIndex - 1].close;
  const netChange = endClose - startClose;
  const threshold = atr * atrMultiplier;

  if (netChange >= threshold) {
    return 'uptrend';
  }
  if (-netChange >= threshold) {
    return 'downtrend';
  }
  return 'sideways';
}

/**
 * Computes average true range or average bar range across recent lookback bars.
 */
function getRecentAvgRange(bars: DetectionBar[], atIndex: number, lookback = 10): number {
  const start = Math.max(0, atIndex - lookback);
  const count = atIndex - start;
  if (count <= 0) return 0;

  let sum = 0;
  for (let i = start; i < atIndex; i++) {
    sum += Math.max(0, bars[i].high - bars[i].low);
  }
  return sum / count;
}

/**
 * Detects classic single- and multi-bar candlestick patterns across a continuous OHLC series.
 * Runs on closed bars only, adheres to strict trend context rules, and performs no look-ahead.
 */
export function detectCandlestickPatterns(
  bars: DetectionBar[],
  config: CandlestickConfig = DEFAULT_CANDLESTICK_CONFIG
): DetectedPattern[] {
  const n = bars.length;
  if (n === 0) return [];

  const patterns: DetectedPattern[] = [];

  for (let i = 0; i < n; i++) {
    const bar = bars[i];
    const range = bar.high - bar.low;
    if (range <= 0) continue;

    const body = Math.abs(bar.close - bar.open);
    const bodyTop = Math.max(bar.open, bar.close);
    const bodyBottom = Math.min(bar.open, bar.close);
    const upperWick = bar.high - bodyTop;
    const lowerWick = bodyBottom - bar.low;

    const avgRange = getRecentAvgRange(bars, i, 10);
    const passesSizeFilter = avgRange <= 0 || range >= avgRange * config.minRangeRatio;
    const preTrend = getPrecedingTrend(
      bars,
      i,
      config.trendLookback,
      config.trendAtrMultiplier,
      config.atrPeriod
    );

    // -------------------------------------------------------------
    // 1. DOJI (Neutral / Weak Reversal, low confidence)
    // -------------------------------------------------------------
    if (body / range <= config.dojiMaxBodyRatio && passesSizeFilter) {
      patterns.push({
        id: `doji-${bar.timestamp}`,
        key: 'doji',
        name: 'Doji',
        family: 'candlestick',
        sentiment: 'neutral',
        startIndex: i,
        endIndex: i,
        confirmedAtIndex: i,
        confidence: 0.45,
        keyPoints: [{ index: i, price: (bar.open + bar.close) / 2, label: 'Doji' }],
      });
    }

    // -------------------------------------------------------------
    // 2. HAMMER vs HANGING MAN (Mutually exclusive by preceding trend)
    // Long lower shadow (>= 60%), tiny upper shadow (<= 15%), small body (<= 35%)
    // -------------------------------------------------------------
    const isHammerShape =
      lowerWick / range >= config.hammerMinWickRatio &&
      upperWick / range <= config.hammerMaxOppositeWickRatio &&
      body / range <= config.hammerMaxBodyRatio &&
      passesSizeFilter;

    if (isHammerShape) {
      if (preTrend === 'downtrend') {
        patterns.push({
          id: `hammer-${bar.timestamp}`,
          key: 'hammer',
          name: 'Hammer',
          family: 'candlestick',
          sentiment: 'bullish',
          startIndex: i,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: 0.75,
          keyPoints: [{ index: i, price: bar.low, label: 'Hammer Low' }],
        });
      } else if (preTrend === 'uptrend') {
        patterns.push({
          id: `hanging_man-${bar.timestamp}`,
          key: 'hanging_man',
          name: 'Hanging Man',
          family: 'candlestick',
          sentiment: 'bearish',
          startIndex: i,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: 0.70,
          keyPoints: [{ index: i, price: bar.low, label: 'Hanging Man Low' }],
        });
      }
    }

    // -------------------------------------------------------------
    // 3. INVERTED HAMMER vs SHOOTING STAR (Mutually exclusive by trend)
    // Long upper shadow (>= 60%), tiny lower shadow (<= 15%), small body (<= 35%)
    // -------------------------------------------------------------
    const isInvertedHammerShape =
      upperWick / range >= config.hammerMinWickRatio &&
      lowerWick / range <= config.hammerMaxOppositeWickRatio &&
      body / range <= config.hammerMaxBodyRatio &&
      passesSizeFilter;

    if (isInvertedHammerShape) {
      if (preTrend === 'downtrend') {
        patterns.push({
          id: `inverted_hammer-${bar.timestamp}`,
          key: 'inverted_hammer',
          name: 'Inverted Hammer',
          family: 'candlestick',
          sentiment: 'bullish',
          startIndex: i,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: 0.70,
          keyPoints: [{ index: i, price: bar.high, label: 'Inv Hammer High' }],
        });
      } else if (preTrend === 'uptrend') {
        patterns.push({
          id: `shooting_star-${bar.timestamp}`,
          key: 'shooting_star',
          name: 'Shooting Star',
          family: 'candlestick',
          sentiment: 'bearish',
          startIndex: i,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: 0.78,
          keyPoints: [{ index: i, price: bar.high, label: 'Star Peak' }],
        });
      }
    }

    // -------------------------------------------------------------
    // 4. BULLISH & BEARISH ENGULFING (2-bar pattern)
    // -------------------------------------------------------------
    if (i >= 1) {
      const prev = bars[i - 1];
      const prevTrend = getPrecedingTrend(bars, i - 1, config.trendLookback);
      const priorAtr = computePriorATR(bars, i - 1, config.atrPeriod);

      const prevBody = Math.abs(prev.close - prev.open);
      const currBody = body; // curr candle body

      // Size checks:
      // - Engulfed (prev) candle body >= 0.25 x ATR(14)
      // - Engulfing (curr) body >= 1.15 x engulfed body
      // - Engulfing (curr) body >= 0.5 x ATR(14)
      const passesEngulfingSize =
        priorAtr !== null &&
        prevBody >= priorAtr * config.engulfedMinBodyAtrRatio &&
        currBody >= prevBody * config.engulfingMinBodyMultiplier &&
        currBody >= priorAtr * config.engulfingMinBodyAtrRatio;

      // Bullish Engulfing: requires preceding downtrend; prev is red, curr is green, curr body engulfs prev body
      const isPrevRed = prev.close < prev.open;
      const isCurrGreen = bar.close > bar.open;
      if (
        passesEngulfingSize &&
        prevTrend === 'downtrend' &&
        isPrevRed &&
        isCurrGreen &&
        bar.open <= prev.close &&
        bar.close >= prev.open &&
        (bar.open < prev.close || bar.close > prev.open)
      ) {
        patterns.push({
          id: `bullish_engulfing-${bar.timestamp}`,
          key: 'bullish_engulfing',
          name: 'Bullish Engulfing',
          family: 'candlestick',
          sentiment: 'bullish',
          startIndex: i - 1,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: 0.82,
          keyPoints: [
            { index: i - 1, price: prev.low, label: 'Prev Low' },
            { index: i, price: bar.high, label: 'Engulfing High' },
          ],
        });
      }

      // Bearish Engulfing: requires preceding uptrend; prev is green, curr is red, curr body engulfs prev body
      const isPrevGreen = prev.close > prev.open;
      const isCurrRed = bar.close < bar.open;
      if (
        passesEngulfingSize &&
        prevTrend === 'uptrend' &&
        isPrevGreen &&
        isCurrRed &&
        bar.open >= prev.close &&
        bar.close <= prev.open &&
        (bar.open > prev.close || bar.close < prev.open)
      ) {
        patterns.push({
          id: `bearish_engulfing-${bar.timestamp}`,
          key: 'bearish_engulfing',
          name: 'Bearish Engulfing',
          family: 'candlestick',
          sentiment: 'bearish',
          startIndex: i - 1,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: 0.82,
          keyPoints: [
            { index: i - 1, price: prev.high, label: 'Prev High' },
            { index: i, price: bar.low, label: 'Engulfing Low' },
          ],
        });
      }
    }

    // -------------------------------------------------------------
    // 5. MORNING STAR & EVENING STAR (3-bar pattern)
    // -------------------------------------------------------------
    if (i >= 2) {
      const b1 = bars[i - 2];
      const b2 = bars[i - 1]; // Middle star
      const b3 = bar; // Confirmation bar
      const starPriorAtr = computePriorATR(bars, i - 2, config.atrPeriod);

      const b1Range = b1.high - b1.low;
      const b2Range = b2.high - b2.low;
      const b3Range = b3.high - b3.low;

      const b1Body = Math.abs(b1.close - b1.open);
      const b2Body = Math.abs(b2.close - b2.open);
      const b3Body = Math.abs(b3.close - b3.open);

      const b2BodyTop = Math.max(b2.open, b2.close);
      const b2BodyBottom = Math.min(b2.open, b2.close);

      // Analogous minimum body checks:
      // b1Body >= 0.5 * ATR(14), b3Body >= 0.5 * ATR(14), b2 middle body <= starMiddleMaxBodyRatio (0.45)
      const passesStarSize =
        starPriorAtr !== null &&
        b1Body >= starPriorAtr * config.starMinBodyAtrRatio &&
        b3Body >= starPriorAtr * config.starMinBodyAtrRatio &&
        b2Body / Math.max(b2Range, 0.001) <= config.starMiddleMaxBodyRatio;

      // Morning Star: b1 long red, b2 small body gapping down, b3 green closing > 50% into b1
      if (
        passesStarSize &&
        b1.close < b1.open &&
        b1Body / Math.max(b1Range, 0.001) >= 0.5 &&
        b2BodyTop < b1.close &&
        b3.close > b3.open &&
        b3.close >= b1.close + b1Body * 0.5
      ) {
        patterns.push({
          id: `morning_star-${b3.timestamp}`,
          key: 'morning_star',
          name: 'Morning Star',
          family: 'candlestick',
          sentiment: 'bullish',
          startIndex: i - 2,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: 0.85,
          keyPoints: [
            { index: i - 2, price: b1.high, label: 'B1 High' },
            { index: i - 1, price: b2.low, label: 'Star Low' },
            { index: i, price: b3.close, label: 'Confirm Close' },
          ],
        });
      }

      // Evening Star: b1 long green, b2 small body gapping up, b3 red closing > 50% down into b1
      if (
        passesStarSize &&
        b1.close > b1.open &&
        b1Body / Math.max(b1Range, 0.001) >= 0.5 &&
        b2BodyBottom > b1.close &&
        b3.close < b3.open &&
        b3.close <= b1.close - b1Body * 0.5
      ) {
        patterns.push({
          id: `evening_star-${b3.timestamp}`,
          key: 'evening_star',
          name: 'Evening Star',
          family: 'candlestick',
          sentiment: 'bearish',
          startIndex: i - 2,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: 0.85,
          keyPoints: [
            { index: i - 2, price: b1.low, label: 'B1 Low' },
            { index: i - 1, price: b2.high, label: 'Star High' },
            { index: i, price: b3.close, label: 'Confirm Close' },
          ],
        });
      }
    }

    // -------------------------------------------------------------
    // 6. THREE WHITE SOLDIERS & THREE BLACK CROWS (3-bar pattern)
    // -------------------------------------------------------------
    if (i >= 2) {
      const c1 = bars[i - 2];
      const c2 = bars[i - 1];
      const c3 = bar;
      const soldiersPriorAtr = computePriorATR(bars, i - 2, config.atrPeriod);

      const c1Body = Math.abs(c1.close - c1.open);
      const c2Body = Math.abs(c2.close - c2.open);
      const c3Body = Math.abs(c3.close - c3.open);

      // Analogous minimum body check: each soldier/crow body >= 0.35 * ATR(14)
      const passesSoldiersSize =
        soldiersPriorAtr !== null &&
        c1Body >= soldiersPriorAtr * config.soldiersMinBodyAtrRatio &&
        c2Body >= soldiersPriorAtr * config.soldiersMinBodyAtrRatio &&
        c3Body >= soldiersPriorAtr * config.soldiersMinBodyAtrRatio;

      // Three White Soldiers: 3 consecutive long green candles with higher opens and closes
      const allGreen = c1.close > c1.open && c2.close > c2.open && c3.close > c3.open;
      const progressiveHighs = c2.close > c1.close && c3.close > c2.close;
      const opensWithinPreviousBody =
        c2.open >= c1.open && c2.open <= c1.close && c3.open >= c2.open && c3.open <= c2.close;
      const shortUpperWicks =
        c1.high - c1.close <= (c1.close - c1.open) * 0.35 &&
        c2.high - c2.close <= (c2.close - c2.open) * 0.35 &&
        c3.high - c3.close <= (c3.close - c3.open) * 0.35;

      if (passesSoldiersSize && allGreen && progressiveHighs && opensWithinPreviousBody && shortUpperWicks) {
        patterns.push({
          id: `three_white_soldiers-${c3.timestamp}`,
          key: 'three_white_soldiers',
          name: 'Three White Soldiers',
          family: 'candlestick',
          sentiment: 'bullish',
          startIndex: i - 2,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: 0.88,
          keyPoints: [
            { index: i - 2, price: c1.open, label: 'Base Open' },
            { index: i, price: c3.close, label: 'Soldier Close' },
          ],
        });
      }

      // Three Black Crows: 3 consecutive long red candles with lower opens and closes
      const allRed = c1.close < c1.open && c2.close < c2.open && c3.close < c3.open;
      const progressiveLows = c2.close < c1.close && c3.close < c2.close;
      const opensWithinPreviousRedBody =
        c2.open <= c1.open && c2.open >= c1.close && c3.open <= c2.open && c3.open >= c2.close;
      const shortLowerWicks =
        c1.close - c1.low <= (c1.open - c1.close) * 0.35 &&
        c2.close - c2.low <= (c2.open - c2.close) * 0.35 &&
        c3.close - c3.low <= (c3.open - c3.close) * 0.35;

      if (passesSoldiersSize && allRed && progressiveLows && opensWithinPreviousRedBody && shortLowerWicks) {
        patterns.push({
          id: `three_black_crows-${c3.timestamp}`,
          key: 'three_black_crows',
          name: 'Three Black Crows',
          family: 'candlestick',
          sentiment: 'bearish',
          startIndex: i - 2,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: 0.88,
          keyPoints: [
            { index: i - 2, price: c1.open, label: 'Top Open' },
            { index: i, price: c3.close, label: 'Crow Close' },
          ],
        });
      }
    }
  }

  return patterns;
}

/**
 * Single entry point for all pattern detection families.
 * Currently returns candlestick patterns; structural patterns will plug in here in future stages.
 */
export function detectPatterns(
  bars: DetectionBar[],
  options?: {
    candlestickConfig?: CandlestickConfig;
  }
): DetectedPattern[] {
  return detectCandlestickPatterns(bars, options?.candlestickConfig);
}
