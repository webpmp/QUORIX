import { mapDetectionBarToDisplayIndex, type DetectionBar, type DisplayBar } from './detectionSeries';
import {
  detectStructuralPatterns,
  STRUCTURAL_PRECEDENCE,
  type StructuralPatternConfig,
} from './structuralPatterns';

export type PatternSentiment = 'bullish' | 'bearish' | 'neutral';

export type ChartType = 'candle' | 'line' | 'area';

export type PatternStatus = 'forming' | 'confirmed';

export interface PatternLine {
  from: { index: number; price: number };
  to: { index: number; price: number };
  label?: string;
  kind?: 'boundary' | 'neckline' | 'flagpole';
}

export interface DetectedPattern {
  id: string; // stable, e.g. `${key}-${endTimestamp}`
  key: string; // e.g. 'hammer', 'bullish_engulfing', 'double_top'
  name: string; // short display name
  family: 'candlestick' | 'structural';
  sentiment: PatternSentiment;
  startIndex: number; // index in the detection series
  endIndex: number; // index in the detection series
  confirmedAtIndex: number; // first bar at which this was knowable (no look-ahead)
  confidence: number; // 0..1
  supportedChartTypes: ChartType[];
  keyPoints?: Array<{ index: number; price: number; label?: string }>;
  lines?: PatternLine[];
  status?: PatternStatus;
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
  /** Minimum confidence threshold required to display a pattern on the chart (default: 0.50) */
  minConfidenceDisplayCutoff: number;
  /**
   * Minimum horizontal pixel spacing between bars required to draw and count candlestick patterns (default: 12).
   * When bar spacing falls below this threshold, candlestick patterns are suppressed to prevent overlap
   * while structural patterns continue to render.
   */
  minBarSpacingPxForDisplay: number;
  /**
   * Explicit opt-in flag controlling whether Doji patterns are drawn on the chart (default: false).
   * Because Doji confidence is capped at 0.48 (below the general 0.50 display cutoff),
   * setting `showDoji: true` deliberately bypasses `minConfidenceDisplayCutoff` for Doji
   * (requiring only its internal minimum confidence floor of 0.35).
   */
  showDoji: boolean;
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
  minConfidenceDisplayCutoff: 0.50,
  minBarSpacingPxForDisplay: 12,
  showDoji: false,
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

export interface PrecedingTrendInfo {
  direction: 'uptrend' | 'downtrend' | 'sideways';
  netChange: number;
  atr: number;
  trendStrength: number; // |netChange| / atr (0 if atr is 0 or unavailable)
}

/**
 * Detailed trend context calculation returning direction, netChange, prior ATR, and trendStrength.
 */
export function getPrecedingTrendInfo(
  bars: DetectionBar[],
  atIndex: number,
  lookback = DEFAULT_CANDLESTICK_CONFIG.trendLookback,
  atrMultiplier = DEFAULT_CANDLESTICK_CONFIG.trendAtrMultiplier,
  atrPeriod = DEFAULT_CANDLESTICK_CONFIG.atrPeriod
): PrecedingTrendInfo {
  const defaultRes: PrecedingTrendInfo = {
    direction: 'sideways',
    netChange: 0,
    atr: 0,
    trendStrength: 0,
  };

  const requiredBars = Math.max(atrPeriod, lookback);
  if (atIndex < requiredBars || atIndex <= 0) return defaultRes;

  const atr = computePriorATR(bars, atIndex, atrPeriod);
  if (atr === null || atr <= 0) return defaultRes;

  const startIdx = atIndex - 1 - lookback;
  if (startIdx < 0) return defaultRes;

  const startClose = bars[startIdx].close;
  const endClose = bars[atIndex - 1].close;
  const netChange = endClose - startClose;
  const threshold = atr * atrMultiplier;
  const trendStrength = Math.abs(netChange) / atr;

  let direction: 'uptrend' | 'downtrend' | 'sideways' = 'sideways';
  if (netChange >= threshold) {
    direction = 'uptrend';
  } else if (-netChange >= threshold) {
    direction = 'downtrend';
  }

  return { direction, netChange, atr, trendStrength };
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
  return getPrecedingTrendInfo(bars, atIndex, lookback, atrMultiplier, atrPeriod).direction;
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
    const trendInfo = getPrecedingTrendInfo(
      bars,
      i,
      config.trendLookback,
      config.trendAtrMultiplier,
      config.atrPeriod
    );
    const preTrend = trendInfo.direction;
    const trendStrength = trendInfo.trendStrength;

    // -------------------------------------------------------------
    // 1. DOJI (Neutral / Weak Reversal, low confidence)
    // Requires trend context (passes only when not sideways) and confidence reflects trend strength
    // Capped lower than other patterns.
    // -------------------------------------------------------------
    if (body / range <= config.dojiMaxBodyRatio && passesSizeFilter) {
      if (preTrend !== 'sideways') {
        const dojiConfidence = Math.min(
          0.48,
          Math.max(0.35, 0.35 + Math.min(0.13, (trendStrength - 1.0) * 0.05))
        );
        patterns.push({
          id: `doji-${bar.timestamp}`,
          key: 'doji',
          name: 'Doji',
          family: 'candlestick',
          sentiment: 'neutral',
          startIndex: i,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: Number(dojiConfidence.toFixed(2)),
          supportedChartTypes: ['candle'],
          keyPoints: [{ index: i, price: (bar.open + bar.close) / 2, label: 'Doji' }],
        });
      }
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
      const wickBonus = Math.min(0.10, ((lowerWick / range) - config.hammerMinWickRatio) * 0.3);
      const trendBonus = Math.min(0.10, Math.max(0, trendStrength - 1.0) * 0.05);

      if (preTrend === 'downtrend') {
        const hammerConf = Math.min(0.95, Math.max(0.65, 0.75 + wickBonus + trendBonus));
        patterns.push({
          id: `hammer-${bar.timestamp}`,
          key: 'hammer',
          name: 'Hammer',
          family: 'candlestick',
          sentiment: 'bullish',
          startIndex: i,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: Number(hammerConf.toFixed(2)),
          supportedChartTypes: ['candle'],
          keyPoints: [{ index: i, price: bar.low, label: 'Hammer Low' }],
        });
      } else if (preTrend === 'uptrend') {
        const hangConf = Math.min(0.92, Math.max(0.65, 0.70 + wickBonus + trendBonus));
        patterns.push({
          id: `hanging_man-${bar.timestamp}`,
          key: 'hanging_man',
          name: 'Hanging Man',
          family: 'candlestick',
          sentiment: 'bearish',
          startIndex: i,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: Number(hangConf.toFixed(2)),
          supportedChartTypes: ['candle'],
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
      const wickBonus = Math.min(0.10, ((upperWick / range) - config.hammerMinWickRatio) * 0.3);
      const trendBonus = Math.min(0.10, Math.max(0, trendStrength - 1.0) * 0.05);

      if (preTrend === 'downtrend') {
        const invConf = Math.min(0.92, Math.max(0.65, 0.70 + wickBonus + trendBonus));
        patterns.push({
          id: `inverted_hammer-${bar.timestamp}`,
          key: 'inverted_hammer',
          name: 'Inverted Hammer',
          family: 'candlestick',
          sentiment: 'bullish',
          startIndex: i,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: Number(invConf.toFixed(2)),
          supportedChartTypes: ['candle'],
          keyPoints: [{ index: i, price: bar.high, label: 'Inv Hammer High' }],
        });
      } else if (preTrend === 'uptrend') {
        const starConf = Math.min(0.95, Math.max(0.68, 0.78 + wickBonus + trendBonus));
        patterns.push({
          id: `shooting_star-${bar.timestamp}`,
          key: 'shooting_star',
          name: 'Shooting Star',
          family: 'candlestick',
          sentiment: 'bearish',
          startIndex: i,
          endIndex: i,
          confirmedAtIndex: i,
          confidence: Number(starConf.toFixed(2)),
          supportedChartTypes: ['candle'],
          keyPoints: [{ index: i, price: bar.high, label: 'Star Peak' }],
        });
      }
    }

    // -------------------------------------------------------------
    // 4. BULLISH & BEARISH ENGULFING (2-bar pattern)
    // -------------------------------------------------------------
    if (i >= 1) {
      const prev = bars[i - 1];
      const prevTrendInfo = getPrecedingTrendInfo(bars, i - 1, config.trendLookback);
      const prevTrend = prevTrendInfo.direction;
      const priorAtr = prevTrendInfo.atr || computePriorATR(bars, i - 1, config.atrPeriod);

      const prevBody = Math.abs(prev.close - prev.open);
      const currBody = body; // curr candle body

      // Size checks:
      // - Engulfed (prev) candle body >= 0.25 x ATR(14)
      // - Engulfing (curr) body >= 1.15 x engulfed body
      // - Engulfing (curr) body >= 0.5 x ATR(14)
      const passesEngulfingSize =
        priorAtr !== null &&
        priorAtr > 0 &&
        prevBody >= priorAtr * config.engulfedMinBodyAtrRatio &&
        currBody >= prevBody * config.engulfingMinBodyMultiplier &&
        currBody >= priorAtr * config.engulfingMinBodyAtrRatio;

      const sizeRatio = prevBody > 0 ? currBody / prevBody : 1.15;
      const engulfingConfidence = Math.min(
        0.95,
        Math.max(
          0.65,
          0.70 +
            Math.min(0.15, (sizeRatio - config.engulfingMinBodyMultiplier) * 0.15) +
            Math.min(0.10, Math.max(0, prevTrendInfo.trendStrength - 1.0) * 0.05)
        )
      );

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
          confidence: Number(engulfingConfidence.toFixed(2)),
          supportedChartTypes: ['candle'],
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
          confidence: Number(engulfingConfidence.toFixed(2)),
          supportedChartTypes: ['candle'],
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
      const starPriorTrend = getPrecedingTrendInfo(bars, i - 2, config.trendLookback);
      const starPriorAtr = starPriorTrend.atr || computePriorATR(bars, i - 2, config.atrPeriod);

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
        starPriorAtr > 0 &&
        b1Body >= starPriorAtr * config.starMinBodyAtrRatio &&
        b3Body >= starPriorAtr * config.starMinBodyAtrRatio &&
        b2Body / Math.max(b2Range, 0.001) <= config.starMiddleMaxBodyRatio;

      const starConfidence = Math.min(
        0.95,
        Math.max(0.75, 0.82 + Math.min(0.12, Math.max(0, starPriorTrend.trendStrength - 1.0) * 0.05))
      );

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
          confidence: Number(starConfidence.toFixed(2)),
          supportedChartTypes: ['candle'],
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
          confidence: Number(starConfidence.toFixed(2)),
          supportedChartTypes: ['candle'],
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
      const soldiersPriorTrend = getPrecedingTrendInfo(bars, i - 2, config.trendLookback);
      const soldiersPriorAtr = soldiersPriorTrend.atr || computePriorATR(bars, i - 2, config.atrPeriod);

      const c1Body = Math.abs(c1.close - c1.open);
      const c2Body = Math.abs(c2.close - c2.open);
      const c3Body = Math.abs(c3.close - c3.open);

      // Analogous minimum body check: each soldier/crow body >= 0.35 * ATR(14)
      const passesSoldiersSize =
        soldiersPriorAtr !== null &&
        soldiersPriorAtr > 0 &&
        c1Body >= soldiersPriorAtr * config.soldiersMinBodyAtrRatio &&
        c2Body >= soldiersPriorAtr * config.soldiersMinBodyAtrRatio &&
        c3Body >= soldiersPriorAtr * config.soldiersMinBodyAtrRatio;

      const soldiersConfidence = Math.min(
        0.95,
        Math.max(0.78, 0.85 + Math.min(0.10, Math.max(0, soldiersPriorTrend.trendStrength - 1.0) * 0.05))
      );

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
          confidence: Number(soldiersConfidence.toFixed(2)),
          supportedChartTypes: ['candle'],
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
          confidence: Number(soldiersConfidence.toFixed(2)),
          supportedChartTypes: ['candle'],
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
 * Determines whether a detected pattern is eligible to draw on the chart.
 * - Doji is gated by the explicit `config.showDoji` flag (default false). When `showDoji` is true,
 *   Doji deliberately bypasses `minConfidenceDisplayCutoff` (0.50) since its confidence is capped at 0.48,
 *   requiring only its internal minimum confidence floor (>= 0.35).
 * - All other patterns must meet `pattern.confidence >= config.minConfidenceDisplayCutoff`.
 */
export function shouldDisplayPattern(
  pattern: Pick<DetectedPattern, 'key' | 'confidence'>,
  config: Pick<CandlestickConfig, 'minConfidenceDisplayCutoff' | 'showDoji'> = DEFAULT_CANDLESTICK_CONFIG
): boolean {
  if (pattern.key === 'doji') {
    return Boolean(config.showDoji) && pattern.confidence >= 0.35;
  }
  return pattern.confidence >= config.minConfidenceDisplayCutoff;
}

/**
 * Filter mapped patterns to only those visible / supported under the current chartType
 * and bar spacing density.
 * - Candlestick patterns require `chartType` support AND (when `barSpacingPx` is provided)
 *   `barSpacingPx >= config.minBarSpacingPxForDisplay` (default 12px) so markers do not overlap on dense views.
 * - Structural patterns remain visible regardless of bar spacing density.
 */
export function filterVisiblePatterns<T extends { pattern: DetectedPattern }>(
  patterns: T[],
  chartType: ChartType,
  barSpacingPx?: number,
  config: Pick<CandlestickConfig, 'minBarSpacingPxForDisplay'> = DEFAULT_CANDLESTICK_CONFIG
): T[] {
  const suppressCandlestick =
    typeof barSpacingPx === 'number' &&
    Number.isFinite(barSpacingPx) &&
    barSpacingPx < config.minBarSpacingPxForDisplay;

  return patterns.filter((item) => {
    if (!item.pattern.supportedChartTypes.includes(chartType)) return false;
    if (suppressCandlestick && item.pattern.family === 'candlestick') return false;
    return true;
  });
}

export interface DisplayMappedKeyPoint {
  displayIndex: number;
  price: number;
  label?: string;
}

export interface DisplayMappedLine {
  from: { displayIndex: number; price: number };
  to: { displayIndex: number; price: number };
  label?: string;
}

export interface DisplayMappedPattern {
  pattern: DetectedPattern;
  displayStartIndex: number;
  displayEndIndex: number;
  displayKeyPoints?: DisplayMappedKeyPoint[];
  displayLines?: DisplayMappedLine[];
}

/**
 * Maps detected candlestick and structural patterns from the contiguous detection series
 * onto the displayed chart history using exact timestamp matching (zero snapping).
 *
 * Visibility rules:
 * - Display eligibility enforced via `shouldDisplayPattern` (confidence cutoff + showDoji gate).
 * - Candlestick patterns: every constituent bar in [startIndex, endIndex] must map to exact,
 *   consecutive displayed bars.
 * - Structural patterns: startIndex, endIndex, EVERY keyPoint, and EVERY line endpoint must map
 *   to exact displayed bars inside the visible window. Partial patterns are dropped completely.
 */
export function mapDetectedPatternsToDisplay(
  detectedPatterns: DetectedPattern[],
  detectionBars: DetectionBar[],
  displayBars: DisplayBar[],
  interval: string,
  config: Pick<CandlestickConfig, 'minConfidenceDisplayCutoff' | 'showDoji'> = DEFAULT_CANDLESTICK_CONFIG
): DisplayMappedPattern[] {
  if (detectedPatterns.length === 0 || detectionBars.length === 0 || displayBars.length === 0) {
    return [];
  }

  const mapped: DisplayMappedPattern[] = [];

  for (const pat of detectedPatterns) {
    if (!shouldDisplayPattern(pat, config)) {
      continue;
    }

    if (pat.family === 'structural') {
      const startBar = detectionBars[pat.startIndex];
      const endBar = detectionBars[pat.endIndex];
      if (!startBar || !endBar) continue;

      const displayStartIndex = mapDetectionBarToDisplayIndex(startBar.timestamp, displayBars, interval, true);
      const displayEndIndex = mapDetectionBarToDisplayIndex(endBar.timestamp, displayBars, interval, true);
      if (displayStartIndex === null || displayEndIndex === null || displayEndIndex < displayStartIndex) {
        continue;
      }

      const keyPoints = pat.keyPoints ?? [];
      if (keyPoints.length === 0) continue;

      const displayKeyPoints: DisplayMappedKeyPoint[] = [];
      let allMapped = true;

      for (const kp of keyPoints) {
        const kpBar = detectionBars[kp.index];
        if (!kpBar) {
          allMapped = false;
          break;
        }
        const kpDisplayIdx = mapDetectionBarToDisplayIndex(kpBar.timestamp, displayBars, interval, true);
        if (kpDisplayIdx === null) {
          allMapped = false;
          break;
        }
        displayKeyPoints.push({
          displayIndex: kpDisplayIdx,
          price: kp.price,
          label: kp.label,
        });
      }
      if (!allMapped) continue;

      const displayLines: DisplayMappedLine[] = [];
      for (const line of pat.lines ?? []) {
        const fromBar = detectionBars[line.from.index];
        const toBar = detectionBars[line.to.index];
        if (!fromBar || !toBar) {
          allMapped = false;
          break;
        }
        const fromIdx = mapDetectionBarToDisplayIndex(fromBar.timestamp, displayBars, interval, true);
        const toIdx = mapDetectionBarToDisplayIndex(toBar.timestamp, displayBars, interval, true);
        if (fromIdx === null || toIdx === null) {
          allMapped = false;
          break;
        }
        displayLines.push({
          from: { displayIndex: fromIdx, price: line.from.price },
          to: { displayIndex: toIdx, price: line.to.price },
          label: line.label,
        });
      }
      if (!allMapped) continue;

      mapped.push({
        pattern: pat,
        displayStartIndex,
        displayEndIndex,
        displayKeyPoints,
        displayLines,
      });
      continue;
    }

    // Candlestick patterns: require complete, consecutive displayed bars
    const patternLength = pat.endIndex - pat.startIndex + 1;
    let displayStartIndex: number | null = null;
    let displayEndIndex: number | null = null;
    let isComplete = true;

    if (patternLength === 1) {
      const bar = detectionBars[pat.endIndex];
      if (!bar) continue;
      displayEndIndex = mapDetectionBarToDisplayIndex(bar.timestamp, displayBars, interval, true);
      displayStartIndex = displayEndIndex;
      if (displayEndIndex === null) {
        isComplete = false;
      }
    } else {
      const firstBar = detectionBars[pat.startIndex];
      if (!firstBar) continue;
      displayStartIndex = mapDetectionBarToDisplayIndex(firstBar.timestamp, displayBars, interval, true);
      if (displayStartIndex === null) {
        isComplete = false;
      } else {
        for (let k = 1; k < patternLength; k++) {
          const bar = detectionBars[pat.startIndex + k];
          if (!bar) {
            isComplete = false;
            break;
          }
          const expectedIdx = displayStartIndex + k;
          const mappedIdx = mapDetectionBarToDisplayIndex(bar.timestamp, displayBars, interval, true);
          if (mappedIdx === null || mappedIdx !== expectedIdx) {
            isComplete = false;
            break;
          }
        }
        if (isComplete) {
          displayEndIndex = displayStartIndex + patternLength - 1;
        }
      }
    }

    if (isComplete && displayStartIndex !== null && displayEndIndex !== null) {
      mapped.push({
        pattern: pat,
        displayStartIndex,
        displayEndIndex,
      });
    }
  }

  return mapped;
}

/**
 * Returns the displayed bar index used to anchor a pattern's on-chart label and marker.
 */
export function getPatternAnchorDisplayIndex(item: DisplayMappedPattern): number {
  if (item.pattern.family === 'structural') {
    if (
      (item.pattern.key === 'head_and_shoulders' || item.pattern.key === 'inverse_head_and_shoulders') &&
      item.displayKeyPoints &&
      item.displayKeyPoints.length >= 3
    ) {
      return item.displayKeyPoints[2].displayIndex;
    }
    return Math.round((item.displayStartIndex + item.displayEndIndex) / 2);
  }
  return item.displayEndIndex;
}

/**
 * Returns which side of the candle envelope the pattern label/marker stacks on.
 * Bearish patterns and neutral structural patterns (forming Rectangle) stack above;
 * bullish patterns stack below; neutral candlestick (Doji) uses center midpoint.
 */
export function getPatternPlacementSide(
  pattern: Pick<DetectedPattern, 'family' | 'sentiment'>
): 'above' | 'below' | 'center' {
  if (pattern.sentiment === 'bearish') return 'above';
  if (pattern.sentiment === 'bullish') return 'below';
  return pattern.family === 'structural' ? 'above' : 'center';
}

/**
 * Finds the pattern under active index among the visible patterns list.
 * Works independently of whether markers or labels were dropped due to lack of plot headroom.
 */
export function findHoveredPattern<T extends { pattern: DetectedPattern; displayStartIndex: number; displayEndIndex: number }>(
  visiblePatterns: T[],
  activeIndex: number
): T | null {
  if (activeIndex < 0 || visiblePatterns.length === 0) return null;
  return (
    visiblePatterns.find(
      (m) => activeIndex >= m.displayStartIndex && activeIndex <= m.displayEndIndex
    ) || null
  );
}

function isPatternAnchoredAtBar<
  T extends { pattern: DetectedPattern; displayStartIndex: number; displayEndIndex: number }
>(item: T, activeIndex: number): boolean {
  const { key, family } = item.pattern;
  if (family === 'candlestick') {
    return activeIndex >= item.displayStartIndex && activeIndex <= item.displayEndIndex;
  }
  if (key === 'island_reversal_top' || key === 'island_reversal_bottom') {
    return activeIndex >= item.displayStartIndex && activeIndex <= item.displayEndIndex;
  }
  return activeIndex === item.displayEndIndex;
}

function getPatternMarkerBarIndex<
  T extends { pattern: DetectedPattern; displayStartIndex: number; displayEndIndex: number }
>(item: T): number {
  if (item.pattern.family === 'candlestick') {
    return item.displayEndIndex;
  }
  return Math.round((item.displayStartIndex + item.displayEndIndex) / 2);
}

function getPatternHoverTier<
  T extends { pattern: DetectedPattern; displayStartIndex: number; displayEndIndex: number }
>(item: T, activeIndex: number): number {
  if (activeIndex === getPatternMarkerBarIndex(item)) {
    return 2;
  }
  if (isPatternAnchoredAtBar(item, activeIndex)) {
    return 1;
  }
  return 0;
}

/**
 * Deterministically resolves hover at `activeIndex` to at most ONE pattern:
 * 1. Prefer patterns whose marker bar is `activeIndex` (tier 2).
 * 2. Next prefer patterns whose signal/reclaim/island bar is `activeIndex` (tier 1).
 * 3. Otherwise fall back to the smallest-span pattern containing `activeIndex` (tier 0).
 * 4. Tie-break by precedence (STRUCTURAL_PRECEDENCE, with candlesticks at 10),
 *    then confidence, then most recent `displayEndIndex`, then `id`.
 */
export function resolveHoveredPattern<
  T extends { pattern: DetectedPattern; displayStartIndex: number; displayEndIndex: number }
>(visiblePatterns: T[], activeIndex: number): T | null {
  if (activeIndex < 0 || visiblePatterns.length === 0) return null;

  const containing = visiblePatterns.filter(
    (item) => activeIndex >= item.displayStartIndex && activeIndex <= item.displayEndIndex
  );
  if (containing.length === 0) return null;

  let best = containing[0];
  let bestTier = getPatternHoverTier(best, activeIndex);

  for (let i = 1; i < containing.length; i++) {
    const cur = containing[i];
    const curTier = getPatternHoverTier(cur, activeIndex);
    if (curTier !== bestTier) {
      if (curTier > bestTier) {
        best = cur;
        bestTier = curTier;
      }
      continue;
    }
    if (curTier === 0) {
      const bestSpan = best.displayEndIndex - best.displayStartIndex;
      const curSpan = cur.displayEndIndex - cur.displayStartIndex;
      if (curSpan !== bestSpan) {
        if (curSpan < bestSpan) best = cur;
        continue;
      }
    }
    const bestPrec = best.pattern.family === 'candlestick' ? 10 : (STRUCTURAL_PRECEDENCE[best.pattern.key] ?? 0);
    const curPrec = cur.pattern.family === 'candlestick' ? 10 : (STRUCTURAL_PRECEDENCE[cur.pattern.key] ?? 0);
    if (curPrec !== bestPrec) {
      if (curPrec > bestPrec) best = cur;
      continue;
    }
    if (cur.pattern.confidence !== best.pattern.confidence) {
      if (cur.pattern.confidence > best.pattern.confidence) best = cur;
      continue;
    }
    if (cur.displayEndIndex !== best.displayEndIndex) {
      if (cur.displayEndIndex > best.displayEndIndex) best = cur;
      continue;
    }
    if (cur.pattern.id < best.pattern.id) {
      best = cur;
    }
  }

  return best;
}

/**
 * Finds up to one candlestick pattern and up to one structural pattern covering `activeIndex`.
 * When multiple patterns of the same family cover the bar, selects the highest-precedence / highest-confidence one.
 */
export function findHoveredPatternsByFamily<
  T extends { pattern: DetectedPattern; displayStartIndex: number; displayEndIndex: number }
>(
  visiblePatterns: T[],
  activeIndex: number
): { candlestick: T | null; structural: T | null } {
  if (activeIndex < 0 || visiblePatterns.length === 0) {
    return { candlestick: null, structural: null };
  }

  let candlestick: T | null = null;
  let structural: T | null = null;

  for (const item of visiblePatterns) {
    if (activeIndex < item.displayStartIndex || activeIndex > item.displayEndIndex) continue;

    if (item.pattern.family === 'structural') {
      if (!structural) {
        structural = item;
      } else {
        const curPrec = STRUCTURAL_PRECEDENCE[structural.pattern.key] ?? 0;
        const nextPrec = STRUCTURAL_PRECEDENCE[item.pattern.key] ?? 0;
        if (
          nextPrec > curPrec ||
          (nextPrec === curPrec && item.pattern.confidence > structural.pattern.confidence) ||
          (nextPrec === curPrec &&
            item.pattern.confidence === structural.pattern.confidence &&
            item.displayEndIndex > structural.displayEndIndex)
        ) {
          structural = item;
        }
      }
    } else {
      if (
        !candlestick ||
        item.pattern.confidence > candlestick.pattern.confidence ||
        (item.pattern.confidence === candlestick.pattern.confidence &&
          item.displayEndIndex > candlestick.displayEndIndex)
      ) {
        candlestick = item;
      }
    }
  }

  return { candlestick, structural };
}

/**
 * Formats the full display text for a pattern badge in the header:
 * - Candlestick: "THREE WHITE SOLDIERS (BULLISH)"
 * - Structural: "DOUBLE TOP (BEARISH, FORMING)" / "RECTANGLE (NEUTRAL, FORMING)"
 * Never truncates or shortens the name, sentiment, or status.
 */
export function formatPatternBadgeText(pattern: {
  name: string;
  sentiment: string;
  family?: 'candlestick' | 'structural';
  status?: PatternStatus;
}): string {
  const nameUpper = pattern.name.toUpperCase();
  const sentimentUpper = pattern.sentiment.toUpperCase();
  if (pattern.family === 'structural' && pattern.status) {
    return `${nameUpper} (${sentimentUpper}, ${pattern.status.toUpperCase()})`;
  }
  return `${nameUpper} (${sentimentUpper})`;
}

export type PatternHoverBadgeLayoutMode = 'row' | 'stack' | 'below-stack';

export const PATTERN_HOVER_BADGE_GAP_PX = 6;
export const PATTERN_HOVER_BADGE_MIN_CLUSTER_GAP_PX = 8;
export const PATTERN_HOVER_BADGE_BELOW_GAP_PX = 2;

export interface PatternHoverBadgeLayoutInput {
  headerWidth: number;
  leftClusterRight: number;
  leftClusterHeight: number;
  yScaleReservedWidth: number;
  structuralWidth: number;
  candlestickWidth: number;
  badgeGap?: number;
  minClusterGap?: number;
  belowGap?: number;
}

export interface PatternHoverBadgeLayout {
  mode: PatternHoverBadgeLayoutMode;
  topPx: number;
  rightPx: number;
  freeSpacePx: number;
}

/**
 * Resolves out-of-flow, right-aligned placement for Price Chart hovered pattern badges:
 * - 'row': up to 2 badges side-by-side in the same header row as PRICE HISTORY (topPx = 0)
 * - 'stack': 2 badges stacked vertically, right-aligned at topPx = 0 when both do not fit
 *   side-by-side in the row's free space, while the widest single badge still clears the left cluster
 * - 'below-stack': stacked vertically, right-aligned directly below the left cluster when even a
 *   single badge would otherwise cover PRICE HISTORY / PATTERNS (N) / info icon on narrow charts
 */
export function resolvePatternHoverBadgeLayout(
  input: PatternHoverBadgeLayoutInput
): PatternHoverBadgeLayout {
  const badgeGap = input.badgeGap ?? PATTERN_HOVER_BADGE_GAP_PX;
  const minClusterGap = input.minClusterGap ?? PATTERN_HOVER_BADGE_MIN_CLUSTER_GAP_PX;
  const belowGap = input.belowGap ?? PATTERN_HOVER_BADGE_BELOW_GAP_PX;

  const yScaleRightPx = Math.max(0, Math.ceil(input.yScaleReservedWidth));
  const freeSpacePx = Math.max(
    0,
    input.headerWidth - input.leftClusterRight - minClusterGap - yScaleRightPx
  );

  const hasStructural = input.structuralWidth > 0;
  const hasCandlestick = input.candlestickWidth > 0;
  const badgeCount = (hasStructural ? 1 : 0) + (hasCandlestick ? 1 : 0);

  if (badgeCount === 0) {
    return { mode: 'row', topPx: 0, rightPx: yScaleRightPx, freeSpacePx };
  }

  const combinedWidth =
    hasStructural && hasCandlestick
      ? input.structuralWidth + badgeGap + input.candlestickWidth
      : input.structuralWidth + input.candlestickWidth;
  const maxBadgeWidth = Math.max(input.structuralWidth, input.candlestickWidth);

  if (combinedWidth <= freeSpacePx) {
    return { mode: 'row', topPx: 0, rightPx: yScaleRightPx, freeSpacePx };
  }

  if (badgeCount === 2 && maxBadgeWidth <= freeSpacePx) {
    return { mode: 'stack', topPx: 0, rightPx: yScaleRightPx, freeSpacePx };
  }

  const safeLeftHeight = Math.max(16, Math.ceil(input.leftClusterHeight));
  return {
    mode: 'below-stack',
    topPx: safeLeftHeight + belowGap,
    rightPx: 0,
    freeSpacePx,
  };
}

/**
 * Single entry point for all pattern detection families (Stage 1 candlesticks + Stage 2 structural patterns).
 */
export function detectPatterns(
  bars: DetectionBar[],
  options?: {
    candlestickConfig?: CandlestickConfig;
    structuralConfig?: StructuralPatternConfig;
    interval?: string;
    trapConfig?: import('./trapPatterns').TrapPatternConfig;
  }
): DetectedPattern[] {
  return [
    ...detectCandlestickPatterns(bars, options?.candlestickConfig),
    ...detectStructuralPatterns(bars, options?.structuralConfig, {
      interval: options?.interval,
      trapConfig: options?.trapConfig,
    }),
  ];
}
