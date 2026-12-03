import type { DetectionBar } from './detectionSeries';
import {
  computePriorATR,
  getPrecedingTrendInfo,
  type DetectedPattern,
  type PatternSentiment,
  type PatternStatus,
  type PrecedingTrendInfo,
} from './patternDetection';
import {
  detectFlagsAndPennants,
  detectTrianglesAndWedges,
} from './trendlinePatterns';
import {
  detect2BReversals,
  detectBullBearTraps,
  detectIslandReversals,
  type TrapPatternConfig,
} from './trapPatterns';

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
  /** Minimum bar separation between consecutive opposite-type pivots in zigzag and structural key points (default: 3) */
  minBarsBetweenPivots: number;
  /** Minimum bar separation between consecutive same-type peaks/troughs in Double/Triple Top/Bottom (default: 4) */
  minBarsBetween: number;
  /** Minimum total bar span from first key pivot to last key pivot per structural family */
  minPatternSpanBars: {
    double: number;
    triple: number;
    headAndShoulders: number;
  };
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
  /** Maximum bars a forming pattern may persist after its last key point without confirming (default: 20) */
  maxFormingBars: number;
  /** Maximum bar span from the first key pivot to the last key pivot of a structural pattern (default: 80) */
  maxPatternSpanBars: number;
  /** Maximum |drift| in ATR(14) multiples for a trendline to be classified as flat (default: 0.75) */
  flatDriftAtr: number;
  /** Maximum ratio of end width to start width for converging trendlines (default: 0.7) */
  convergenceRatio: number;
  /** Minimum starting width between upper and lower trendlines in ATR(14) multiples (default: 2.0) */
  minWidthAtr: number;
  /** Maximum span / distance-to-apex ratio before a converging pattern is expired (default: 0.85) */
  maxApexProgress: number;
  /** Minimum bar span for trendline patterns: triangles, wedges, broadening (default: 12) */
  trendlineMinSpanBars: number;
  /** Maximum bar span for trendline patterns: triangles, wedges, broadening (default: 120) */
  trendlineMaxSpanBars: number;
  /** Minimum flagpole net move in ATR(14) multiples (default: 4.0) */
  flagpoleMinAtr: number;
  /** Maximum bars for the flagpole impulse move (default: 8) */
  flagpoleMaxBars: number;
  /** Maximum retracement of the flagpole height during flag/pennant consolidation (default: 0.5) */
  flagMaxRetracement: number;
  /** Minimum consolidation span in bars for flags and pennants (default: 5) */
  flagMinSpanBars: number;
  /** Maximum consolidation span in bars for flags (default: 25) */
  flagMaxSpanBars: number;
  /** Maximum consolidation span in bars for pennants (default: 15) */
  pennantMaxSpanBars: number;
}

export const DEFAULT_STRUCTURAL_CONFIG: StructuralPatternConfig = {
  pivotStrength: 2,
  atrPeriod: 14,
  minSwingAtr: 1.0,
  levelToleranceAtr: 0.5,
  trendLookback: 5,
  trendAtrMultiplier: 1.0,
  minBarsBetweenPivots: 3,
  minBarsBetween: 4,
  minPatternSpanBars: {
    double: 10,
    triple: 10,
    headAndShoulders: 14,
  },
  minDepthAtr: 1.5,
  headMinExcessAtr: 0.5,
  shoulderMaxDiffFraction: 0.35,
  minRectangleBars: 8,
  minRectangleHeightAtr: 1.2,
  maxBreakoutLookaheadBars: 20,
  maxFormingBars: 20,
  maxPatternSpanBars: 80,
  flatDriftAtr: 0.75,
  convergenceRatio: 0.7,
  minWidthAtr: 2.0,
  maxApexProgress: 0.85,
  trendlineMinSpanBars: 12,
  trendlineMaxSpanBars: 120,
  flagpoleMinAtr: 4.0,
  flagpoleMaxBars: 8,
  flagMaxRetracement: 0.5,
  flagMinSpanBars: 5,
  flagMaxSpanBars: 25,
  pennantMaxSpanBars: 15,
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
      // Opposite type: accept only if bar gap >= minBarsBetweenPivots and swing >= minSwingAtr * prior ATR(14)
      const swingSize = Math.abs(cand.price - last.price);
      if (cand.index - last.index >= config.minBarsBetweenPivots && swingSize >= config.minSwingAtr * atr) {
        pivots.push(cand);
      }
    }
  }

  return pivots;
}

function clampConfidence(val: number, min = 0.55, max = 0.95): number {
  return Number(Math.min(max, Math.max(min, val)).toFixed(2));
}

/**
 * Precedence order when structural patterns share 2 or more key pivots:
 * Head & Shoulders (8) > Triple (7) > Double (6) > Flag/Pennant (5) >
 * Wedge (4) > Triangle (3) > Broadening (2) > Rectangle (1).
 */
export const STRUCTURAL_PRECEDENCE: Record<string, number> = {
  island_reversal_top: 9,
  island_reversal_bottom: 9,
  head_and_shoulders: 8,
  inverse_head_and_shoulders: 8,
  triple_top: 7,
  triple_bottom: 7,
  bull_trap: 6.5,
  bear_trap: 6.5,
  double_top: 6,
  double_bottom: 6,
  two_b_top: 5.5,
  two_b_bottom: 5.5,
  bull_flag: 5,
  bear_flag: 5,
  pennant: 5,
  rising_wedge: 4,
  falling_wedge: 4,
  ascending_triangle: 3,
  descending_triangle: 3,
  symmetrical_triangle: 3,
  broadening: 2,
  rectangle: 1,
};

/**
 * Deduplicates structural patterns sharing 2 or more key pivot bar indices.
 * Keeps only the highest-ranked pattern by:
 * 1. Precedence (H&S > triple > double > rectangle)
 * 2. Higher confidence
 * 3. Most recent (higher endIndex, then confirmedAtIndex, then startIndex)
 */
export function dedupeStructuralPatterns(patterns: DetectedPattern[]): DetectedPattern[] {
  if (patterns.length <= 1) return patterns;

  const ranked = [...patterns].sort((a, b) => {
    const precDiff = (STRUCTURAL_PRECEDENCE[b.key] ?? 0) - (STRUCTURAL_PRECEDENCE[a.key] ?? 0);
    if (precDiff !== 0) return precDiff;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    if (b.endIndex !== a.endIndex) return b.endIndex - a.endIndex;
    if (b.confirmedAtIndex !== a.confirmedAtIndex) return b.confirmedAtIndex - a.confirmedAtIndex;
    if (b.startIndex !== a.startIndex) return b.startIndex - a.startIndex;
    return a.id.localeCompare(b.id);
  });

  const accepted: Array<{ pattern: DetectedPattern; pivotSet: Set<number> }> = [];

  for (const candidate of ranked) {
    const candSet = new Set((candidate.keyPoints ?? []).map((kp) => kp.index));
    let overlaps = false;
    for (const kept of accepted) {
      if (
        candidate.key === kept.pattern.key &&
        candidate.startIndex === kept.pattern.startIndex &&
        candidate.endIndex === kept.pattern.endIndex &&
        candidate.sentiment === kept.pattern.sentiment
      ) {
        overlaps = true;
        break;
      }
      let shared = 0;
      for (const idx of candSet) {
        if (kept.pivotSet.has(idx)) {
          shared++;
          if (shared >= 2) {
            overlaps = true;
            break;
          }
        }
      }
      if (overlaps) break;
    }
    if (!overlaps) {
      accepted.push({ pattern: candidate, pivotSet: candSet });
    }
  }

  return accepted
    .map((entry) => entry.pattern)
    .sort((a, b) => a.startIndex - b.startIndex || a.endIndex - b.endIndex || a.id.localeCompare(b.id));
}

/**
 * E1: Detects Double Top (bearish) and Double Bottom (bullish) formations on alternating pivots.
 *
 * Rules:
 * - Two same-type pivots within `levelToleranceAtr * ATR(14)` and at least `minBarsBetween` apart.
 * - One intervening opposite pivot (the neckline) at least `minDepthAtr * ATR(14)` away from both peaks/troughs.
 * - Preceding uptrend (Double Top) or downtrend (Double Bottom) strictly before the first pivot.
 * - Status is 'forming' once the second peak/trough confirms; transitions to 'confirmed' on the first
 *   closed bar >= p2.confirmedAtIndex that closes beyond the neckline (before opposite-side invalidation).
 */
export function detectDoubleTopBottom(
  bars: DetectionBar[],
  pivots: Pivot[],
  config: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG
): DetectedPattern[] {
  const results: DetectedPattern[] = [];
  if (pivots.length < 3 || bars.length === 0) return results;

  for (let i = 0; i <= pivots.length - 3; i++) {
    const p1 = pivots[i];
    const mid = pivots[i + 1];
    const p2 = pivots[i + 2];

    if (p1.type !== p2.type || mid.type === p1.type) continue;

    if (
      mid.index - p1.index < config.minBarsBetweenPivots ||
      p2.index - mid.index < config.minBarsBetweenPivots
    ) {
      continue;
    }

    const span = p2.index - p1.index;
    const minSpan = Math.max(config.minBarsBetween, config.minPatternSpanBars.double);
    if (span < minSpan || span > config.maxPatternSpanBars) continue;

    const atr = getStructuralAtr(bars, p2.index, config);
    if (atr === null || atr <= 0) continue;

    if (!areLevelsWithinTolerance(p1.price, p2.price, atr, config)) continue;

    const trend = getStructuralPrecedingTrend(bars, p1.index, config);
    const isTop = p1.type === 'high';

    if (isTop && trend.direction !== 'uptrend') continue;
    if (!isTop && trend.direction !== 'downtrend') continue;

    const depth = isTop
      ? Math.min(p1.price, p2.price) - mid.price
      : mid.price - Math.max(p1.price, p2.price);
    if (depth < config.minDepthAtr * atr) continue;

    const necklinePrice = mid.price;
    const invTol = config.levelToleranceAtr * atr;
    const maxScan = Math.min(bars.length - 1, p2.index + config.maxBreakoutLookaheadBars);
    let breakoutIndex: number | null = null;
    let invalidated = false;

    for (let b = p2.confirmedAtIndex; b <= maxScan; b++) {
      const close = bars[b].close;
      if (isTop) {
        if (close > Math.max(p1.price, p2.price) + invTol) {
          invalidated = true;
          break;
        }
        if (close < necklinePrice) {
          breakoutIndex = b;
          break;
        }
      } else {
        if (close < Math.min(p1.price, p2.price) - invTol) {
          invalidated = true;
          break;
        }
        if (close > necklinePrice) {
          breakoutIndex = b;
          break;
        }
      }
    }

    if (invalidated) continue;
    const status: PatternStatus = breakoutIndex !== null ? 'confirmed' : 'forming';
    if (status === 'forming' && bars.length - 1 - p2.index > config.maxFormingBars) continue;
    const confirmedAtIndex = breakoutIndex !== null ? breakoutIndex : p2.confirmedAtIndex;
    const endIndex = breakoutIndex !== null ? breakoutIndex : p2.index;

    const tolClarity = Math.max(0, 1 - Math.abs(p1.price - p2.price) / (config.levelToleranceAtr * atr));
    const depthBonus = Math.min(1, Math.max(0, (depth / atr - config.minDepthAtr) / 2.0));
    const trendBonus = Math.min(1, Math.max(0, (trend.trendStrength - config.trendAtrMultiplier) / 2.0));
    const statusBonus = status === 'confirmed' ? 0.08 : 0;
    const confidence = clampConfidence(
      0.58 + tolClarity * 0.10 + depthBonus * 0.10 + trendBonus * 0.08 + statusBonus
    );

    const key = isTop ? 'double_top' : 'double_bottom';
    results.push({
      id: `${key}-${bars[p1.index].timestamp}-${bars[p2.index].timestamp}`,
      key,
      name: isTop ? 'Double Top' : 'Double Bottom',
      family: 'structural',
      sentiment: isTop ? 'bearish' : 'bullish',
      startIndex: p1.index,
      endIndex,
      confirmedAtIndex,
      confidence,
      supportedChartTypes: ['candle'],
      status,
      keyPoints: [
        { index: p1.index, price: p1.price, label: isTop ? 'Top 1' : 'Bottom 1' },
        { index: mid.index, price: mid.price, label: 'Neckline' },
        { index: p2.index, price: p2.price, label: isTop ? 'Top 2' : 'Bottom 2' },
      ],
      lines: [
        {
          from: { index: p1.index, price: necklinePrice },
          to: { index: endIndex, price: necklinePrice },
          label: 'Neckline',
        },
      ],
    });
  }

  return results;
}

/**
 * E2: Detects Triple Top (bearish) and Triple Bottom (bullish) formations on alternating pivots.
 *
 * Rules:
 * - Three consecutive same-type pivots (`p1, p2, p3`) all within `levelToleranceAtr * ATR(14)`
 *   of one another, each adjacent pair separated by at least `minBarsBetween` bars.
 * - Two intervening opposite pivots (`v1, v2`), both at least `minDepthAtr * ATR(14)` away from the peaks/troughs.
 * - Preceding uptrend (Triple Top) or downtrend (Triple Bottom) strictly before `p1`.
 * - Confirmed on the first closed bar >= `p3.confirmedAtIndex` that closes beyond the neckline
 *   (`min(v1, v2)` for tops, `max(v1, v2)` for bottoms).
 */
export function detectTripleTopBottom(
  bars: DetectionBar[],
  pivots: Pivot[],
  config: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG
): DetectedPattern[] {
  const results: DetectedPattern[] = [];
  if (pivots.length < 5 || bars.length === 0) return results;

  for (let i = 0; i <= pivots.length - 5; i++) {
    const p1 = pivots[i];
    const v1 = pivots[i + 1];
    const p2 = pivots[i + 2];
    const v2 = pivots[i + 3];
    const p3 = pivots[i + 4];

    if (p1.type !== p2.type || p2.type !== p3.type) continue;
    if (v1.type === p1.type || v2.type === p1.type) continue;

    if (
      v1.index - p1.index < config.minBarsBetweenPivots ||
      p2.index - v1.index < config.minBarsBetweenPivots ||
      v2.index - p2.index < config.minBarsBetweenPivots ||
      p3.index - v2.index < config.minBarsBetweenPivots
    ) {
      continue;
    }

    if (p2.index - p1.index < config.minBarsBetween) continue;
    if (p3.index - p2.index < config.minBarsBetween) continue;
    const span = p3.index - p1.index;
    if (span < config.minPatternSpanBars.triple || span > config.maxPatternSpanBars) continue;

    const atr = getStructuralAtr(bars, p3.index, config);
    if (atr === null || atr <= 0) continue;

    const maxExtreme = Math.max(p1.price, p2.price, p3.price);
    const minExtreme = Math.min(p1.price, p2.price, p3.price);
    if (!areLevelsWithinTolerance(maxExtreme, minExtreme, atr, config)) continue;

    const trend = getStructuralPrecedingTrend(bars, p1.index, config);
    const isTop = p1.type === 'high';
    if (isTop && trend.direction !== 'uptrend') continue;
    if (!isTop && trend.direction !== 'downtrend') continue;

    const depth1 = isTop ? minExtreme - v1.price : v1.price - maxExtreme;
    const depth2 = isTop ? minExtreme - v2.price : v2.price - maxExtreme;
    if (depth1 < config.minDepthAtr * atr || depth2 < config.minDepthAtr * atr) continue;

    const necklinePrice = isTop ? Math.min(v1.price, v2.price) : Math.max(v1.price, v2.price);
    const invTol = config.levelToleranceAtr * atr;
    const maxScan = Math.min(bars.length - 1, p3.index + config.maxBreakoutLookaheadBars);
    let breakoutIndex: number | null = null;
    let invalidated = false;

    for (let b = p3.confirmedAtIndex; b <= maxScan; b++) {
      const close = bars[b].close;
      if (isTop) {
        if (close > maxExtreme + invTol) {
          invalidated = true;
          break;
        }
        if (close < necklinePrice) {
          breakoutIndex = b;
          break;
        }
      } else {
        if (close < minExtreme - invTol) {
          invalidated = true;
          break;
        }
        if (close > necklinePrice) {
          breakoutIndex = b;
          break;
        }
      }
    }

    if (invalidated) continue;
    const status: PatternStatus = breakoutIndex !== null ? 'confirmed' : 'forming';
    if (status === 'forming' && bars.length - 1 - p3.index > config.maxFormingBars) continue;
    if (status === 'forming' && bars.length - 1 - p3.index > config.maxFormingBars) continue;
    const confirmedAtIndex = breakoutIndex !== null ? breakoutIndex : p3.confirmedAtIndex;
    const endIndex = breakoutIndex !== null ? breakoutIndex : p3.index;

    const tolClarity = Math.max(0, 1 - (maxExtreme - minExtreme) / (config.levelToleranceAtr * atr));
    const avgDepth = (depth1 + depth2) / 2;
    const depthBonus = Math.min(1, Math.max(0, (avgDepth / atr - config.minDepthAtr) / 2.0));
    const trendBonus = Math.min(1, Math.max(0, (trend.trendStrength - config.trendAtrMultiplier) / 2.0));
    const statusBonus = status === 'confirmed' ? 0.08 : 0;
    const confidence = clampConfidence(
      0.62 + tolClarity * 0.10 + depthBonus * 0.09 + trendBonus * 0.06 + statusBonus
    );

    const key = isTop ? 'triple_top' : 'triple_bottom';
    results.push({
      id: `${key}-${bars[p1.index].timestamp}-${bars[p3.index].timestamp}`,
      key,
      name: isTop ? 'Triple Top' : 'Triple Bottom',
      family: 'structural',
      sentiment: isTop ? 'bearish' : 'bullish',
      startIndex: p1.index,
      endIndex,
      confirmedAtIndex,
      confidence,
      supportedChartTypes: ['candle'],
      status,
      keyPoints: [
        { index: p1.index, price: p1.price, label: isTop ? 'Top 1' : 'Bottom 1' },
        { index: v1.index, price: v1.price, label: 'Neckline 1' },
        { index: p2.index, price: p2.price, label: isTop ? 'Top 2' : 'Bottom 2' },
        { index: v2.index, price: v2.price, label: 'Neckline 2' },
        { index: p3.index, price: p3.price, label: isTop ? 'Top 3' : 'Bottom 3' },
      ],
      lines: [
        {
          from: { index: p1.index, price: necklinePrice },
          to: { index: endIndex, price: necklinePrice },
          label: 'Neckline',
        },
      ],
    });
  }

  return results;
}

/**
 * E3: Detects Head & Shoulders (bearish) and Inverse Head & Shoulders (bullish) formations.
 *
 * Rules:
 * - Three consecutive same-type pivots (`ls, head, rs`) with two intervening opposite pivots (`n1, n2`).
 * - Middle pivot (`head`) exceeds BOTH shoulders by at least `headMinExcessAtr * ATR(14)`.
 * - Shoulders are roughly equal: `|ls.price - rs.price| <= shoulderMaxDiffFraction * headHeight`,
 *   where `headHeight` is the head's vertical distance from the sloped neckline through `(n1, n2)`
 *   and must be at least `minDepthAtr * ATR(14)`.
 * - Preceding uptrend (H&S) or downtrend (Inverse H&S) strictly before `ls`.
 * - Confirmed on the first closed bar >= `rs.confirmedAtIndex` closing beyond the neckline evaluated at that bar.
 */
export function detectHeadAndShoulders(
  bars: DetectionBar[],
  pivots: Pivot[],
  config: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG
): DetectedPattern[] {
  const results: DetectedPattern[] = [];
  if (pivots.length < 5 || bars.length === 0) return results;

  for (let i = 0; i <= pivots.length - 5; i++) {
    const ls = pivots[i];
    const n1 = pivots[i + 1];
    const head = pivots[i + 2];
    const n2 = pivots[i + 3];
    const rs = pivots[i + 4];

    if (ls.type !== head.type || head.type !== rs.type) continue;
    if (n1.type === ls.type || n2.type === ls.type) continue;
    if (
      n1.index - ls.index < config.minBarsBetweenPivots ||
      head.index - n1.index < config.minBarsBetweenPivots ||
      n2.index - head.index < config.minBarsBetweenPivots ||
      rs.index - n2.index < config.minBarsBetweenPivots
    ) {
      continue;
    }
    const span = rs.index - ls.index;
    if (span < config.minPatternSpanBars.headAndShoulders || span > config.maxPatternSpanBars) continue;

    const atr = getStructuralAtr(bars, rs.index, config);
    if (atr === null || atr <= 0) continue;

    const isTop = ls.type === 'high';
    const trend = getStructuralPrecedingTrend(bars, ls.index, config);
    if (isTop && trend.direction !== 'uptrend') continue;
    if (!isTop && trend.direction !== 'downtrend') continue;

    // Head must extend beyond BOTH shoulders by at least headMinExcessAtr * ATR
    const leftExcess = isTop ? head.price - ls.price : ls.price - head.price;
    const rightExcess = isTop ? head.price - rs.price : rs.price - head.price;
    const minExcess = config.headMinExcessAtr * atr;
    if (leftExcess < minExcess || rightExcess < minExcess) continue;

    // Sloped neckline through (n1, n2)
    const neckAtHead = evaluateLineAtIndex(n1, n2, head.index);
    const headHeight = isTop ? head.price - neckAtHead : neckAtHead - head.price;
    if (headHeight < config.minDepthAtr * atr) continue;

    const lsHeight = isTop
      ? ls.price - evaluateLineAtIndex(n1, n2, ls.index)
      : evaluateLineAtIndex(n1, n2, ls.index) - ls.price;
    const rsHeight = isTop
      ? rs.price - evaluateLineAtIndex(n1, n2, rs.index)
      : evaluateLineAtIndex(n1, n2, rs.index) - rs.price;
    if (lsHeight <= 0 || rsHeight <= 0) continue;

    // Shoulders roughly equal within shoulderMaxDiffFraction of headHeight
    const shoulderDiff = Math.abs(ls.price - rs.price);
    if (shoulderDiff > config.shoulderMaxDiffFraction * headHeight) continue;

    // Scan closed bars from rs.confirmedAtIndex for breakout beyond sloped neckline
    const maxScan = Math.min(bars.length - 1, rs.index + config.maxBreakoutLookaheadBars);
    let breakoutIndex: number | null = null;
    let invalidated = false;
    for (let b = rs.confirmedAtIndex; b <= maxScan; b++) {
      const close = bars[b].close;
      const neckAtB = evaluateLineAtIndex(n1, n2, b);
      if (isTop) {
        if (close > head.price) {
          invalidated = true;
          break;
        }
        if (close < neckAtB) {
          breakoutIndex = b;
          break;
        }
      } else {
        if (close < head.price) {
          invalidated = true;
          break;
        }
        if (close > neckAtB) {
          breakoutIndex = b;
          break;
        }
      }
    }

    if (invalidated) continue;
    const status: PatternStatus = breakoutIndex !== null ? 'confirmed' : 'forming';
    if (status === 'forming' && bars.length - 1 - rs.index > config.maxFormingBars) continue;
    const confirmedAtIndex = breakoutIndex !== null ? breakoutIndex : rs.confirmedAtIndex;
    const endIndex = breakoutIndex !== null ? breakoutIndex : rs.index;
    const neckAtEnd = evaluateLineAtIndex(n1, n2, endIndex);

    const shoulderSymmetry = Math.max(
      0,
      1 - shoulderDiff / Math.max(0.0001, config.shoulderMaxDiffFraction * headHeight)
    );
    const minShoulderExcess = Math.min(leftExcess, rightExcess);
    const prominenceBonus = Math.min(1, Math.max(0, (minShoulderExcess / atr - config.headMinExcessAtr) / 2.0));
    const trendBonus = Math.min(1, Math.max(0, (trend.trendStrength - config.trendAtrMultiplier) / 2.0));
    const statusBonus = status === 'confirmed' ? 0.08 : 0;
    const confidence = clampConfidence(
      0.64 + shoulderSymmetry * 0.10 + prominenceBonus * 0.08 + trendBonus * 0.05 + statusBonus
    );

    const key = isTop ? 'head_and_shoulders' : 'inverse_head_and_shoulders';
    results.push({
      id: `${key}-${bars[ls.index].timestamp}-${bars[rs.index].timestamp}`,
      key,
      name: isTop ? 'Head and Shoulders' : 'Inverse Head and Shoulders',
      family: 'structural',
      sentiment: isTop ? 'bearish' : 'bullish',
      startIndex: ls.index,
      endIndex,
      confirmedAtIndex,
      confidence,
      supportedChartTypes: ['candle'],
      status,
      keyPoints: [
        { index: ls.index, price: ls.price, label: 'L Shoulder' },
        { index: n1.index, price: n1.price, label: 'Neckline 1' },
        { index: head.index, price: head.price, label: 'Head' },
        { index: n2.index, price: n2.price, label: 'Neckline 2' },
        { index: rs.index, price: rs.price, label: 'R Shoulder' },
      ],
      lines: [
        {
          from: { index: n1.index, price: n1.price },
          to: { index: endIndex, price: Number(neckAtEnd.toFixed(3)) },
          label: 'Neckline',
        },
      ],
    });
  }

  return results;
}

/**
 * E4: Detects Rectangle (horizontal trading range) formations on alternating pivots.
 *
 * Rules:
 * - At least 2 resistance touches (swing highs within `levelToleranceAtr * ATR(14)`) and
 *   at least 2 support touches (swing lows within `levelToleranceAtr * ATR(14)`).
 * - Width from first pivot to last pivot >= `minRectangleBars` (default 8) and <= `maxPatternSpanBars`.
 * - Height (`resistance - support`) >= `minRectangleHeightAtr * ATR(14)` (default 1.2).
 * - Closed bars between first and last touch stay contained within `[support, resistance]`.
 * - Sentiment is `'neutral'` while `'forming'`; transitions to `'confirmed'` with `'bullish'`
 *   (close > resistance) or `'bearish'` (close < support) on the first breakout close >= lastPivot.confirmedAtIndex.
 */
export function detectRectangles(
  bars: DetectionBar[],
  pivots: Pivot[],
  config: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG
): DetectedPattern[] {
  const results: DetectedPattern[] = [];
  if (pivots.length < 4 || bars.length === 0) return results;

  for (let i = 0; i <= pivots.length - 4; i++) {
    const p0 = pivots[i];
    const p1 = pivots[i + 1];
    const p2 = pivots[i + 2];
    const p3 = pivots[i + 3];

    // Alternating 4-pivot sequence guarantees exactly 2 highs and 2 lows
    if (p0.type === p1.type || p1.type === p2.type || p2.type === p3.type) continue;
    if (
      p1.index - p0.index < config.minBarsBetweenPivots ||
      p2.index - p1.index < config.minBarsBetweenPivots ||
      p3.index - p2.index < config.minBarsBetweenPivots
    ) {
      continue;
    }

    const width = p3.index - p0.index;
    if (width < config.minRectangleBars || width > config.maxPatternSpanBars) continue;

    const atr = getStructuralAtr(bars, p3.index, config);
    if (atr === null || atr <= 0) continue;

    const highs = [p0, p1, p2, p3].filter((p) => p.type === 'high');
    const lows = [p0, p1, p2, p3].filter((p) => p.type === 'low');
    if (highs.length < 2 || lows.length < 2) continue;

    const maxHigh = Math.max(...highs.map((h) => h.price));
    const minHigh = Math.min(...highs.map((h) => h.price));
    const maxLow = Math.max(...lows.map((l) => l.price));
    const minLow = Math.min(...lows.map((l) => l.price));

    if (!areLevelsWithinTolerance(maxHigh, minHigh, atr, config)) continue;
    if (!areLevelsWithinTolerance(maxLow, minLow, atr, config)) continue;

    const resistance = maxHigh;
    const support = minLow;
    const height = resistance - support;
    if (height < config.minRectangleHeightAtr * atr) continue;

    // Ensure closed bars during formation remained inside the rectangle boundaries
    let contained = true;
    for (let b = p0.index; b <= p3.index; b++) {
      const c = bars[b].close;
      if (c > resistance || c < support) {
        contained = false;
        break;
      }
    }
    if (!contained) continue;

    // Scan closed bars from p3.confirmedAtIndex for a breakout outside [support, resistance]
    const maxScan = Math.min(bars.length - 1, p3.index + config.maxBreakoutLookaheadBars);
    let breakoutIndex: number | null = null;
    let breakoutSentiment: PatternSentiment = 'neutral';

    for (let b = p3.confirmedAtIndex; b <= maxScan; b++) {
      const c = bars[b].close;
      if (c > resistance) {
        breakoutIndex = b;
        breakoutSentiment = 'bullish';
        break;
      }
      if (c < support) {
        breakoutIndex = b;
        breakoutSentiment = 'bearish';
        break;
      }
    }

    const status: PatternStatus = breakoutIndex !== null ? 'confirmed' : 'forming';
    if (status === 'forming' && bars.length - 1 - p3.index > config.maxFormingBars) continue;
    const sentiment: PatternSentiment = breakoutIndex !== null ? breakoutSentiment : 'neutral';
    const confirmedAtIndex = breakoutIndex !== null ? breakoutIndex : p3.confirmedAtIndex;
    const endIndex = breakoutIndex !== null ? breakoutIndex : p3.index;

    const resClarity = Math.max(0, 1 - (maxHigh - minHigh) / (config.levelToleranceAtr * atr));
    const supClarity = Math.max(0, 1 - (maxLow - minLow) / (config.levelToleranceAtr * atr));
    const heightBonus = Math.min(1, Math.max(0, (height / atr - config.minRectangleHeightAtr) / 2.0));
    const statusBonus = status === 'confirmed' ? 0.08 : 0;
    const confidence = clampConfidence(
      0.56 + resClarity * 0.08 + supClarity * 0.08 + heightBonus * 0.08 + statusBonus
    );

    let resCount = 0;
    let supCount = 0;
    const keyPoints = [p0, p1, p2, p3].map((p) => {
      if (p.type === 'high') {
        resCount++;
        return { index: p.index, price: p.price, label: `Res ${resCount}` };
      }
      supCount++;
      return { index: p.index, price: p.price, label: `Sup ${supCount}` };
    });

    results.push({
      id: `rectangle-${bars[p0.index].timestamp}-${bars[p3.index].timestamp}`,
      key: 'rectangle',
      name: 'Rectangle',
      family: 'structural',
      sentiment,
      startIndex: p0.index,
      endIndex,
      confirmedAtIndex,
      confidence,
      supportedChartTypes: ['candle'],
      status,
      keyPoints,
      lines: [
        {
          from: { index: p0.index, price: resistance },
          to: { index: endIndex, price: resistance },
          label: 'Resistance',
        },
        {
          from: { index: p0.index, price: support },
          to: { index: endIndex, price: support },
          label: 'Support',
        },
      ],
    });
  }

  return results;
}

/**
 * Unified entry point for all Stage 2 structural pattern detectors with precedence deduplication.
 * Operates strictly on closed bars with zero look-ahead.
 */
export function detectStructuralPatterns(
  bars: DetectionBar[],
  config: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG,
  options?: { interval?: string; trapConfig?: TrapPatternConfig }
): DetectedPattern[] {
  if (bars.length === 0) return [];
  const pivots = findPivots(bars, config);

  const candidates: DetectedPattern[] = [
    ...detectIslandReversals(bars, options?.interval, config, options?.trapConfig),
  ];

  if (pivots.length >= 1) {
    candidates.push(
      ...detect2BReversals(bars, pivots, config, options?.trapConfig),
      ...detectBullBearTraps(bars, pivots, config, options?.trapConfig)
    );
  }

  if (pivots.length >= 3) {
    candidates.push(
      ...detectDoubleTopBottom(bars, pivots, config),
      ...detectTripleTopBottom(bars, pivots, config),
      ...detectHeadAndShoulders(bars, pivots, config),
      ...detectRectangles(bars, pivots, config),
      ...detectTrianglesAndWedges(bars, pivots, config),
      ...detectFlagsAndPennants(bars, pivots, config)
    );
  }

  return dedupeStructuralPatterns(candidates);
}
