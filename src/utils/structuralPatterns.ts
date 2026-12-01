import type { DetectionBar } from './detectionSeries';
import {
  computePriorATR,
  getPrecedingTrendInfo,
  DEFAULT_CANDLESTICK_CONFIG,
  type PrecedingTrendInfo,
} from './patternDetection';

export type PivotType = 'high' | 'low';

export interface Pivot {
  /** Bar index in the closed detection series where the swing extreme occurred */
  index: number;
  /** Swing extreme price (bar.high for 'high', bar.low for 'low') */
  price: number;
  /** Whether this pivot is a swing high or swing low */
  type: PivotType;
  /** First bar index at which this pivot is knowable (= index + pivotStrength; no look-ahead) */
  confirmedAtIndex: number;
}

/**
 * Unified threshold configuration for the pivot engine and all Stage 2 structural pattern detectors.
 * Every numeric threshold used by pivot detection and structural detectors is declared here.
 */
export interface StructuralPatternConfig {
  /** Closed bars required on EACH side of a swing high/low (default: 2) */
  pivotStrength: number;
  /** ATR lookback period using strictly prior bars (default: 14, shared with candlestick config) */
  atrPeriod: number;
  /** Minimum price swing from the previous opposite pivot in ATR(14) multiples (default: 1.0) */
  minSwingAtr: number;
  /** Maximum price separation for two levels to be treated as equal, in ATR(14) multiples (default: 0.5) */
  levelToleranceAtr: number;
  /** Preceding trend lookback bars before the first pattern pivot (default: 5, shared with candlestick config) */
  trendLookback: number;
  /** Preceding trend minimum net close move in ATR(14) multiples (default: 1.0, shared with candlestick config) */
  trendAtrMultiplier: number;
  /** Minimum bar separation between consecutive same-type peaks/troughs in Double/Triple Top/Bottom (default: 4) */
  minBarsBetween: number;
  /** Minimum vertical depth from peaks/troughs to intervening neckline pivot in ATR(14) multiples (default: 1.5) */
  minDepthAtr: number;
  /** Minimum head excess beyond BOTH shoulders in Head & Shoulders / Inverse, in ATR(14) multiples (default: 0.5) */
  headMinExcessAtr: number;
  /** Maximum shoulder height difference as a fraction of head height relative to neckline (default: 0.35) */
  shoulderMaxDiffFraction: number;
  /** Minimum bar span (first touch to last touch) for a Rectangle pattern (default: 8) */
  minRectangleBars: number;
  /** Minimum vertical distance between rectangle resistance and support in ATR(14) multiples (default: 1.2) */
  minRectangleHeightAtr: number;
  /** Maximum bars after the final pivot during which a breakout close can confirm the pattern (default: 20) */
  maxBreakoutLookaheadBars: number;
  /** Maximum bar span from the first key pivot to the last key pivot of a structural pattern (default: 80) */
  maxPatternSpanBars: number;
}

export const DEFAULT_STRUCTURAL_CONFIG: StructuralPatternConfig = {
  pivotStrength: 2,
  atrPeriod: DEFAULT_CANDLESTICK_CONFIG.atrPeriod,
  minSwingAtr: 1.0,
  levelToleranceAtr: 0.5,
  trendLookback: DEFAULT_CANDLESTICK_CONFIG.trendLookback,
  trendAtrMultiplier: DEFAULT_CANDLESTICK_CONFIG.trendAtrMultiplier,
  minBarsBetween: 4,
  minDepthAtr: 1.5,
  headMinExcessAtr: 0.5,
  shoulderMaxDiffFraction: 0.35,
  minRectangleBars: 8,
  minRectangleHeightAtr: 1.2,
  maxBreakoutLookaheadBars: 20,
  maxPatternSpanBars: 80,
};

/**
 * Re-exported ATR helper (strictly prior bars, no look-ahead).
 */
export function getStructuralAtr(
  bars: DetectionBar[],
  atIndex: number,
  config: Pick<StructuralPatternConfig, 'atrPeriod'> = DEFAULT_STRUCTURAL_CONFIG
): number | null {
  return computePriorATR(bars, atIndex, config.atrPeriod);
}

/**
 * Checks whether two price levels are equal within `levelToleranceAtr * atr`.
 */
export function areLevelsWithinTolerance(
  priceA: number,
  priceB: number,
  atr: number,
  config: Pick<StructuralPatternConfig, 'levelToleranceAtr'> = DEFAULT_STRUCTURAL_CONFIG
): boolean {
  if (!Number.isFinite(priceA) || !Number.isFinite(priceB) || !Number.isFinite(atr) || atr <= 0) {
    return false;
  }
  return Math.abs(priceA - priceB) <= config.levelToleranceAtr * atr;
}

/**
 * Shared preceding-trend helper delegating directly to the Stage 1 volatility-relative trend rule.
 * Strictly prior bars only (no look-ahead).
 */
export function getStructuralPrecedingTrend(
  bars: DetectionBar[],
  atIndex: number,
  config: Pick<StructuralPatternConfig, 'trendLookback' | 'trendAtrMultiplier' | 'atrPeriod'> = DEFAULT_STRUCTURAL_CONFIG
): PrecedingTrendInfo {
  return getPrecedingTrendInfo(
    bars,
    atIndex,
    config.trendLookback,
    config.trendAtrMultiplier,
    config.atrPeriod
  );
}

/**
 * Evaluates a line passing through `from` and `to` at bar index `atIndex`.
 * Supports both horizontal and sloped necklines.
 */
export function evaluateLineAtIndex(
  from: { index: number; price: number },
  to: { index: number; price: number },
  atIndex: number
): number {
  if (to.index === from.index) {
    return to.price;
  }
  const slope = (to.price - from.price) / (to.index - from.index);
  return from.price + slope * (atIndex - from.index);
}

/**
 * Detects alternating swing high / swing low pivots on a closed detection bar series.
 *
 * Rules:
 * - A pivot high at index `i` has `bars[i].high >= bars[j].high` for `j in [i - strength, i - 1]`
 *   and `bars[i].high > bars[j].high` for `j in [i + 1, i + strength]`.
 * - A pivot low at index `i` has `bars[i].low <= bars[j].low` for `j in [i - strength, i - 1]`
 *   and `bars[i].low < bars[j].low` for `j in [i + 1, i + strength]`.
 * - NO LOOK-AHEAD: each pivot carries `confirmedAtIndex = i + strength`; bars past `bars.length - 1`
 *   are never accessed, so a pivot cannot exist until `i + strength` has closed.
 * - Zigzag cleanup:
 *   1. Pivots strictly alternate high / low.
 *   2. Consecutive same-type pivots retain only the more extreme price.
 *   3. An opposite-type pivot counts only if `|price - prevPivot.price| >= minSwingAtr * ATR(14)`
 *      where ATR(14) is computed strictly from bars prior to the candidate pivot.
 */
export function findPivots(
  bars: DetectionBar[],
  config: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG
): Pivot[] {
  const strength = Math.max(1, Math.floor(config.pivotStrength));
  const n = bars.length;
  if (n < strength * 2 + 1) return [];

  const pivots: Pivot[] = [];

  for (let i = strength; i <= n - 1 - strength; i++) {
    const bar = bars[i];
    const confirmedAtIndex = i + strength;

    let isHigh = true;
    let isLow = true;

    for (let j = i - strength; j < i; j++) {
      if (bars[j].high > bar.high) isHigh = false;
      if (bars[j].low < bar.low) isLow = false;
      if (!isHigh && !isLow) break;
    }

    if (isHigh || isLow) {
      for (let j = i + 1; j <= i + strength; j++) {
        if (bars[j].high >= bar.high) isHigh = false;
        if (bars[j].low <= bar.low) isLow = false;
        if (!isHigh && !isLow) break;
      }
    }

    if (!isHigh && !isLow) continue;

    const atr = computePriorATR(bars, i, config.atrPeriod);
    if (atr === null || atr <= 0) continue;

    // Resolve rare single-bar outside candle that is simultaneously a swing high and swing low
    let chosenType: PivotType;
    if (isHigh && isLow) {
      const last = pivots[pivots.length - 1];
      if (!last) {
        chosenType = bar.close >= bar.open ? 'high' : 'low';
      } else if (last.type === 'high') {
        const lowSwingQualifies = Math.abs(bar.low - last.price) >= config.minSwingAtr * atr;
        chosenType = lowSwingQualifies ? 'low' : 'high';
      } else {
        const highSwingQualifies = Math.abs(bar.high - last.price) >= config.minSwingAtr * atr;
        chosenType = highSwingQualifies ? 'high' : 'low';
      }
    } else {
      chosenType = isHigh ? 'high' : 'low';
    }

    const cand: Pivot = {
      index: i,
      price: chosenType === 'high' ? bar.high : bar.low,
      type: chosenType,
      confirmedAtIndex,
    };

    const last = pivots[pivots.length - 1];
    if (!last) {
      pivots.push(cand);
      continue;
    }

    if (cand.type === last.type) {
      // Same type in a row: keep only the more extreme pivot
      if (
        (cand.type === 'high' && cand.price > last.price) ||
        (cand.type === 'low' && cand.price < last.price)
      ) {
        pivots[pivots.length - 1] = cand;
      }
    } else {
      // Opposite type: accept only if swing >= minSwingAtr * prior ATR(14)
      const swingSize = Math.abs(cand.price - last.price);
      if (swingSize >= config.minSwingAtr * atr) {
        pivots.push(cand);
      }
    }
  }

  return pivots;
}
