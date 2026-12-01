import type { DetectionBar } from './detectionSeries';
import type {
  DetectedPattern,
  PatternLine,
  PatternSentiment,
  PatternStatus,
} from './patternDetection';
import {
  DEFAULT_STRUCTURAL_CONFIG,
  getStructuralAtr,
  type Pivot,
  type StructuralPatternConfig,
} from './structuralPatterns';

export interface FittedTrendline {
  slope: number;
  intercept: number;
  evaluate: (index: number) => number;
}

export type SlopeClass = 'flat' | 'rising' | 'falling';

/**
 * Fits an ordinary least-squares line through 2 or more (index, price) points.
 */
export function fitTrendline(
  points: ReadonlyArray<{ index: number; price: number }>
): FittedTrendline | null {
  if (points.length < 2) return null;
  let sumX = 0;
  let sumY = 0;
  for (const p of points) {
    sumX += p.index;
    sumY += p.price;
  }
  const n = points.length;
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let den = 0;
  for (const p of points) {
    const dx = p.index - meanX;
    num += dx * (p.price - meanY);
    den += dx * dx;
  }
  if (Math.abs(den) < 1e-12) return null;

  const slope = num / den;
  const intercept = meanY - slope * meanX;
  return {
    slope,
    intercept,
    evaluate: (index: number) => slope * index + intercept,
  };
}

/**
 * Classifies trendline slope by its net drift over the pattern span in ATR multiples.
 */
export function classifySlopeByDrift(driftAtr: number, flatDriftAtr: number): SlopeClass {
  if (Math.abs(driftAtr) <= flatDriftAtr) return 'flat';
  return driftAtr > 0 ? 'rising' : 'falling';
}

/**
 * Computes the intersection bar index of two trendlines, or null if parallel.
 */
export function computeApexIndex(
  upper: FittedTrendline,
  lower: FittedTrendline
): number | null {
  const slopeDiff = upper.slope - lower.slope;
  if (Math.abs(slopeDiff) < 1e-12) return null;
  return (lower.intercept - upper.intercept) / slopeDiff;
}

interface TrendlinePatternSpec {
  key: string;
  name: string;
  sentiment: PatternSentiment;
  isNeutral: boolean;
}

function classifyConvergingPattern(
  upperClass: SlopeClass,
  lowerClass: SlopeClass,
  upperSlope: number,
  lowerSlope: number
): TrendlinePatternSpec | null {
  if (upperClass === 'flat' && lowerClass === 'rising') {
    return { key: 'ascending_triangle', name: 'Ascending Triangle', sentiment: 'bullish', isNeutral: false };
  }
  if (lowerClass === 'flat' && upperClass === 'falling') {
    return { key: 'descending_triangle', name: 'Descending Triangle', sentiment: 'bearish', isNeutral: false };
  }
  if (upperClass === 'falling' && lowerClass === 'rising') {
    return { key: 'symmetrical_triangle', name: 'Symmetrical Triangle', sentiment: 'neutral', isNeutral: true };
  }
  if (upperClass === 'rising' && lowerClass === 'rising' && lowerSlope > upperSlope) {
    return { key: 'rising_wedge', name: 'Rising Wedge', sentiment: 'bearish', isNeutral: false };
  }
  if (upperClass === 'falling' && lowerClass === 'falling' && upperSlope < lowerSlope) {
    return { key: 'falling_wedge', name: 'Falling Wedge', sentiment: 'bullish', isNeutral: false };
  }
  return null;
}

/**
 * Detects Triangles (Ascending, Descending, Symmetrical), Wedges (Rising, Falling),
 * and Broadening Formations (Megaphone) on alternating pivots.
 */
export function detectTrianglesAndWedges(
  bars: DetectionBar[],
  pivots: Pivot[],
  config: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG
): DetectedPattern[] {
  const results: DetectedPattern[] = [];
  if (pivots.length < 4) return results;

  for (let start = 0; start <= pivots.length - 4; start++) {
    for (let end = start + 3; end < pivots.length; end++) {
      const firstPivot = pivots[start];
      const lastPivot = pivots[end];
      const span = lastPivot.index - firstPivot.index;

      if (span < config.trendlineMinSpanBars) continue;
      if (span > config.trendlineMaxSpanBars) break;

      const atr = getStructuralAtr(bars, lastPivot.index, config);
      if (atr === null || atr <= 0) continue;

      const windowPivots = pivots.slice(start, end + 1);
      const upperPivots = windowPivots.filter((p) => p.type === 'high');
      const lowerPivots = windowPivots.filter((p) => p.type === 'low');
      if (upperPivots.length < 2 || lowerPivots.length < 2) continue;

      const upper = fitTrendline(upperPivots);
      const lower = fitTrendline(lowerPivots);
      if (!upper || !lower) continue;

      const tol = config.levelToleranceAtr * atr;

      // Every pivot must lie within levelToleranceAtr * ATR of its line
      let pivotsFit = true;
      for (const p of upperPivots) {
        if (Math.abs(p.price - upper.evaluate(p.index)) > tol) {
          pivotsFit = false;
          break;
        }
      }
      if (!pivotsFit) continue;
      for (const p of lowerPivots) {
        if (Math.abs(p.price - lower.evaluate(p.index)) > tol) {
          pivotsFit = false;
          break;
        }
      }
      if (!pivotsFit) continue;

      // No close inside the pattern may breach either line by more than tol
      let cleanInterior = true;
      for (let i = firstPivot.index; i <= lastPivot.index; i++) {
        const c = bars[i].close;
        if (c > upper.evaluate(i) + tol || c < lower.evaluate(i) - tol) {
          cleanInterior = false;
          break;
        }
      }
      if (!cleanInterior) continue;

      const wStart = upper.evaluate(firstPivot.index) - lower.evaluate(firstPivot.index);
      const wEnd = upper.evaluate(lastPivot.index) - lower.evaluate(lastPivot.index);
      if (wStart < config.minWidthAtr * atr || wEnd <= 0) continue;

      const upperDriftAtr = (upper.evaluate(lastPivot.index) - upper.evaluate(firstPivot.index)) / atr;
      const lowerDriftAtr = (lower.evaluate(lastPivot.index) - lower.evaluate(firstPivot.index)) / atr;
      const upperClass = classifySlopeByDrift(upperDriftAtr, config.flatDriftAtr);
      const lowerClass = classifySlopeByDrift(lowerDriftAtr, config.flatDriftAtr);

      let spec: TrendlinePatternSpec | null = null;
      const isBroadening =
        upperClass === 'rising' && lowerClass === 'falling' && wEnd > wStart;

      if (isBroadening) {
        spec = {
          key: 'broadening',
          name: 'Broadening Formation',
          sentiment: 'neutral',
          isNeutral: true,
        };
      } else {
        // Converging check
        if (wEnd > config.convergenceRatio * wStart) continue;
        const apexIndex = computeApexIndex(upper, lower);
        if (apexIndex === null || apexIndex <= lastPivot.index) continue;
        const distanceToApex = apexIndex - firstPivot.index;
        if (distanceToApex <= 0 || span / distanceToApex > config.maxApexProgress) continue;

        spec = classifyConvergingPattern(upperClass, lowerClass, upper.slope, lower.slope);
      }

      if (!spec) continue;

      // Check breakout / invalidation on closed bars after lastPivot.index
      let status: PatternStatus = 'forming';
      let sentiment: PatternSentiment = spec.sentiment;
      let endIndex = lastPivot.index;
      let confirmedAtIndex = lastPivot.confirmedAtIndex;
      let invalidated = false;

      const maxLookahead = Math.min(
        bars.length - 1,
        lastPivot.index + config.maxBreakoutLookaheadBars
      );

      for (let b = lastPivot.index + 1; b <= maxLookahead; b++) {
        const c = bars[b].close;
        const upBreak = c > upper.evaluate(b) + tol;
        const dnBreak = c < lower.evaluate(b) - tol;

        if (!upBreak && !dnBreak) continue;

        if (spec.isNeutral) {
          status = 'confirmed';
          sentiment = upBreak ? 'bullish' : 'bearish';
          endIndex = b;
          confirmedAtIndex = Math.max(lastPivot.confirmedAtIndex, b);
          break;
        } else if (spec.sentiment === 'bullish') {
          if (dnBreak) {
            invalidated = true;
            break;
          }
          if (upBreak) {
            status = 'confirmed';
            endIndex = b;
            confirmedAtIndex = Math.max(lastPivot.confirmedAtIndex, b);
            break;
          }
        } else if (spec.sentiment === 'bearish') {
          if (upBreak) {
            invalidated = true;
            break;
          }
          if (dnBreak) {
            status = 'confirmed';
            endIndex = b;
            confirmedAtIndex = Math.max(lastPivot.confirmedAtIndex, b);
            break;
          }
        }
      }

      if (invalidated) continue;
      if (status === 'forming' && bars.length - 1 - lastPivot.index > Math.max(10, Math.round(0.5 * span))) {
        continue;
      }

      const totalTouches = upperPivots.length + lowerPivots.length;
      const touchBonus = Math.min(0.18, (totalTouches - 4) * 0.045);
      const confidence = Number(
        Math.min(0.95, (status === 'confirmed' ? 0.72 : 0.62) + touchBonus).toFixed(2)
      );

      const lineEndIndex = endIndex;
      const lines: PatternLine[] = [
        {
          from: { index: upperPivots[0].index, price: upper.evaluate(upperPivots[0].index) },
          to: { index: lineEndIndex, price: upper.evaluate(lineEndIndex) },
          label: 'Upper',
          kind: 'boundary',
        },
        {
          from: { index: lowerPivots[0].index, price: lower.evaluate(lowerPivots[0].index) },
          to: { index: lineEndIndex, price: lower.evaluate(lineEndIndex) },
          label: 'Lower',
          kind: 'boundary',
        },
      ];

      const keyPoints = windowPivots.map((p, idx) => ({
        index: p.index,
        price: p.price,
        label: `${p.type === 'high' ? 'H' : 'L'}${idx + 1}`,
      }));

      results.push({
        id: `${spec.key}-${bars[endIndex].timestamp}`,
        key: spec.key,
        name: spec.name,
        family: 'structural',
        sentiment,
        startIndex: firstPivot.index,
        endIndex,
        confirmedAtIndex,
        confidence,
        supportedChartTypes: ['candle'],
        keyPoints,
        lines,
        status,
      });
    }
  }

  return results;
}

/**
 * Detects Bull Flag, Bear Flag, and Pennant patterns preceded by a sharp flagpole impulse.
 */
export function detectFlagsAndPennants(
  bars: DetectionBar[],
  pivots: Pivot[],
  config: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG
): DetectedPattern[] {
  const results: DetectedPattern[] = [];
  if (pivots.length < 4) return results;

  for (let start = 0; start <= pivots.length - 4; start++) {
    const firstPivot = pivots[start];
    if (firstPivot.index < 1) continue;

    const atr = getStructuralAtr(bars, firstPivot.index, config);
    if (atr === null || atr <= 0) continue;

    // Determine flagpole direction from firstPivot type:
    // Bullish pole peaks at a 'high' pivot; Bearish pole bottoms at a 'low' pivot.
    const isBullPole = firstPivot.type === 'high';
    const minPoleStart = Math.max(0, firstPivot.index - config.flagpoleMaxBars);
    let bestPoleStart = -1;
    let bestPoleHeight = 0;
    let bestPoleStartPrice = 0;

    for (let k = minPoleStart; k < firstPivot.index; k++) {
      const startPrice = isBullPole ? bars[k].low : bars[k].high;
      const height = isBullPole
        ? firstPivot.price - startPrice
        : startPrice - firstPivot.price;
      if (height > bestPoleHeight) {
        bestPoleHeight = height;
        bestPoleStart = k;
        bestPoleStartPrice = startPrice;
      }
    }

    if (bestPoleStart < 0 || bestPoleHeight < config.flagpoleMinAtr * atr) continue;

    for (let end = start + 3; end < pivots.length; end++) {
      const lastPivot = pivots[end];
      const span = lastPivot.index - firstPivot.index;

      if (span < config.flagMinSpanBars) continue;
      if (span > config.flagMaxSpanBars) break;

      const windowPivots = pivots.slice(start, end + 1);
      const upperPivots = windowPivots.filter((p) => p.type === 'high');
      const lowerPivots = windowPivots.filter((p) => p.type === 'low');
      if (upperPivots.length < 2 || lowerPivots.length < 2) continue;

      const upper = fitTrendline(upperPivots);
      const lower = fitTrendline(lowerPivots);
      if (!upper || !lower) continue;

      const tol = config.levelToleranceAtr * atr;

      let pivotsFit = true;
      for (const p of upperPivots) {
        if (Math.abs(p.price - upper.evaluate(p.index)) > tol) {
          pivotsFit = false;
          break;
        }
      }
      if (!pivotsFit) continue;
      for (const p of lowerPivots) {
        if (Math.abs(p.price - lower.evaluate(p.index)) > tol) {
          pivotsFit = false;
          break;
        }
      }
      if (!pivotsFit) continue;

      // Check interior closes and retracement
      let cleanInterior = true;
      let maxRetrace = 0;
      for (let i = firstPivot.index; i <= lastPivot.index; i++) {
        const c = bars[i].close;
        if (c > upper.evaluate(i) + tol || c < lower.evaluate(i) - tol) {
          cleanInterior = false;
          break;
        }
        const retrace = isBullPole
          ? firstPivot.price - bars[i].low
          : bars[i].high - firstPivot.price;
        if (retrace > maxRetrace) maxRetrace = retrace;
      }
      if (!cleanInterior) continue;
      if (maxRetrace > config.flagMaxRetracement * bestPoleHeight) continue;

      const wStart = upper.evaluate(firstPivot.index) - lower.evaluate(firstPivot.index);
      const wEnd = upper.evaluate(lastPivot.index) - lower.evaluate(lastPivot.index);
      if (wStart <= 0 || wEnd <= 0) continue;

      const upperDriftAtr = (upper.evaluate(lastPivot.index) - upper.evaluate(firstPivot.index)) / atr;
      const lowerDriftAtr = (lower.evaluate(lastPivot.index) - lower.evaluate(firstPivot.index)) / atr;
      const upperClass = classifySlopeByDrift(upperDriftAtr, config.flatDriftAtr);
      const lowerClass = classifySlopeByDrift(lowerDriftAtr, config.flatDriftAtr);

      const isParallel = Math.abs(upperDriftAtr - lowerDriftAtr) <= config.flatDriftAtr;
      const slopesValidForFlag = isBullPole
        ? upperClass !== 'rising' && lowerClass !== 'rising'
        : upperClass !== 'falling' && lowerClass !== 'falling';

      let key: string | null = null;
      let name: string | null = null;

      if (isParallel && slopesValidForFlag) {
        key = isBullPole ? 'bull_flag' : 'bear_flag';
        name = isBullPole ? 'Bull Flag' : 'Bear Flag';
      } else if (span <= config.pennantMaxSpanBars && wEnd <= config.convergenceRatio * wStart) {
        const apexIndex = computeApexIndex(upper, lower);
        if (apexIndex !== null && apexIndex > lastPivot.index) {
          const distanceToApex = apexIndex - firstPivot.index;
          if (distanceToApex > 0 && span / distanceToApex <= config.maxApexProgress) {
            key = 'pennant';
            name = 'Pennant';
          }
        }
      }

      if (!key || !name) continue;

      const sentiment: PatternSentiment = isBullPole ? 'bullish' : 'bearish';
      let status: PatternStatus = 'forming';
      let endIndex = lastPivot.index;
      let confirmedAtIndex = lastPivot.confirmedAtIndex;
      let invalidated = false;

      const maxLookahead = Math.min(
        bars.length - 1,
        lastPivot.index + config.maxBreakoutLookaheadBars
      );

      for (let b = lastPivot.index + 1; b <= maxLookahead; b++) {
        const c = bars[b].close;
        const upBreak = c > upper.evaluate(b) + tol;
        const dnBreak = c < lower.evaluate(b) - tol;
        if (!upBreak && !dnBreak) continue;

        if (isBullPole) {
          if (dnBreak) {
            invalidated = true;
            break;
          }
          if (upBreak) {
            status = 'confirmed';
            endIndex = b;
            confirmedAtIndex = Math.max(lastPivot.confirmedAtIndex, b);
            break;
          }
        } else {
          if (upBreak) {
            invalidated = true;
            break;
          }
          if (dnBreak) {
            status = 'confirmed';
            endIndex = b;
            confirmedAtIndex = Math.max(lastPivot.confirmedAtIndex, b);
            break;
          }
        }
      }

      if (invalidated) continue;
      if (status === 'forming' && bars.length - 1 - lastPivot.index > Math.max(10, Math.round(0.5 * span))) {
        continue;
      }

      const totalTouches = upperPivots.length + lowerPivots.length;
      const touchBonus = Math.min(0.18, (totalTouches - 4) * 0.045);
      const confidence = Number(
        Math.min(0.95, (status === 'confirmed' ? 0.74 : 0.64) + touchBonus).toFixed(2)
      );

      const lines: PatternLine[] = [
        {
          from: { index: bestPoleStart, price: bestPoleStartPrice },
          to: { index: firstPivot.index, price: firstPivot.price },
          label: 'Flagpole',
          kind: 'flagpole',
        },
        {
          from: { index: upperPivots[0].index, price: upper.evaluate(upperPivots[0].index) },
          to: { index: endIndex, price: upper.evaluate(endIndex) },
          label: 'Upper',
          kind: 'boundary',
        },
        {
          from: { index: lowerPivots[0].index, price: lower.evaluate(lowerPivots[0].index) },
          to: { index: endIndex, price: lower.evaluate(endIndex) },
          label: 'Lower',
          kind: 'boundary',
        },
      ];

      const keyPoints = windowPivots.map((p, idx) => ({
        index: p.index,
        price: p.price,
        label: `${p.type === 'high' ? 'H' : 'L'}${idx + 1}`,
      }));

      results.push({
        id: `${key}-${bars[endIndex].timestamp}`,
        key,
        name,
        family: 'structural',
        sentiment,
        startIndex: firstPivot.index,
        endIndex,
        confirmedAtIndex,
        confidence,
        supportedChartTypes: ['candle'],
        keyPoints,
        lines,
        status,
      });
    }
  }

  return results;
}
