import type { DetectionBar } from './detectionSeries';
import {
  computePriorATR,
  type DetectedPattern,
  type PatternLine,
} from './patternDetection';
import {
  DEFAULT_STRUCTURAL_CONFIG,
  type Pivot,
  type StructuralPatternConfig,
} from './structuralPatterns';
import type { PatternSensitivity } from './patternSettings';

export const DAILY_ISLAND_INTERVALS = new Set<string>(['3M', '6M', '1Y']);

export interface TrapPatternConfig {
  /** Minimum penetration beyond pivot (in ATR) for 2B reversal */
  twoBMinPenetrationAtr: number;
  /** Maximum penetration beyond pivot (in ATR) for 2B reversal */
  twoBMaxPenetrationAtr: number;
  /** Maximum bars after poke bar for price to reclaim the pivot level */
  twoBMaxReclaimBars: number;
  /** Minimum breakout close beyond pivot (in ATR) for Bull/Bear Trap */
  trapMinBreakoutAtr: number;
  /** Maximum breakout close beyond pivot (in ATR) for Bull/Bear Trap */
  trapMaxBreakoutAtr: number;
  /** Maximum bars after breakout close for price to fail back inside the level */
  trapMaxBars: number;
  /** Minimum gap size (in ATR) for Island Reversal */
  islandMinGapAtr: number;
  /** Minimum gap size (as fraction of price) for Island Reversal */
  islandMinGapPct: number;
  /** Maximum number of candles in the island */
  islandMaxBars: number;
}

export const TRAP_SENSITIVITY_CONFIG: Record<PatternSensitivity, TrapPatternConfig> = {
  LOW: {
    twoBMinPenetrationAtr: 0.25,
    twoBMaxPenetrationAtr: 0.7,
    twoBMaxReclaimBars: 1,
    trapMinBreakoutAtr: 0.45,
    trapMaxBreakoutAtr: 1.25,
    trapMaxBars: 2,
    islandMinGapAtr: 0.25,
    islandMinGapPct: 0.004,
    islandMaxBars: 3,
  },
  MED: {
    twoBMinPenetrationAtr: 0.2,
    twoBMaxPenetrationAtr: 0.85,
    twoBMaxReclaimBars: 2,
    trapMinBreakoutAtr: 0.35,
    trapMaxBreakoutAtr: 1.5,
    trapMaxBars: 3,
    islandMinGapAtr: 0.15,
    islandMinGapPct: 0.0025,
    islandMaxBars: 5,
  },
  HIGH: {
    twoBMinPenetrationAtr: 0.12,
    twoBMaxPenetrationAtr: 1.1,
    twoBMaxReclaimBars: 3,
    trapMinBreakoutAtr: 0.2,
    trapMaxBreakoutAtr: 2.0,
    trapMaxBars: 5,
    islandMinGapAtr: 0.08,
    islandMinGapPct: 0.0015,
    islandMaxBars: 7,
  },
};

export const DEFAULT_TRAP_CONFIG: TrapPatternConfig = TRAP_SENSITIVITY_CONFIG.MED;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * 2B Reversal (Top & Bottom)
 *
 * Distinction from Bull/Bear Trap:
 * - A 2B reversal is a quick poke/wick beyond a prior confirmed swing high/low
 *   followed by an immediate reclaim back inside the level within `twoBMaxReclaimBars`.
 * - A Bull/Bear Trap requires an actual breakout *close* beyond the level plus a
 *   failed follow-through that closes back inside within `trapMaxBars`.
 * - If both a 2B and a Trap fire on the same pivot and reclaim bar, `STRUCTURAL_PRECEDENCE`
 *   prefers the Trap (more specific).
 */
export function detect2BReversals(
  bars: DetectionBar[],
  pivots: Pivot[],
  structuralConfig: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG,
  trapConfig: TrapPatternConfig = DEFAULT_TRAP_CONFIG
): DetectedPattern[] {
  if (bars.length === 0 || pivots.length === 0) return [];
  const results: DetectedPattern[] = [];

  for (const pivot of pivots) {
    const startSearch = Math.max(pivot.confirmedAtIndex + 1, pivot.index + structuralConfig.minBarsBetweenPivots);
    const endSearch = Math.min(bars.length, pivot.index + 60);
    if (startSearch >= endSearch) continue;

    // Look for the first poke beyond the pivot level
    for (let pokeIdx = startSearch; pokeIdx < endSearch; pokeIdx++) {
      const atr = computePriorATR(bars, pokeIdx, structuralConfig.atrPeriod);
      if (atr === null || atr <= 0) continue;

      const pokeBar = bars[pokeIdx];
      const minPen = trapConfig.twoBMinPenetrationAtr * atr;
      const maxPen = trapConfig.twoBMaxPenetrationAtr * atr;

      if (pivot.type === 'high') {
        const pen = pokeBar.high - pivot.price;
        if (pen < minPen || pen > maxPen) {
          // If price broke out far above pivot, this pivot is spent
          if (pen > maxPen && pokeBar.close > pivot.price + maxPen) break;
          continue;
        }

        // Check for reclaim (close back below pivot.price) within [pokeIdx, pokeIdx + twoBMaxReclaimBars]
        const maxReclaimIdx = Math.min(bars.length - 1, pokeIdx + trapConfig.twoBMaxReclaimBars);
        let reclaimIdx = -1;
        let invalidated = false;

        for (let k = pokeIdx; k <= maxReclaimIdx; k++) {
          if (bars[k].high - pivot.price > maxPen) {
            invalidated = true;
            break;
          }
          if (bars[k].close < pivot.price) {
            reclaimIdx = k;
            break;
          }
        }

        if (invalidated) break;

        if (reclaimIdx !== -1) {
          const penScore = clamp01(1 - Math.abs(pen - 0.35 * atr) / Math.max(atr, 1e-6));
          const speedScore = clamp01(1 - (reclaimIdx - pokeIdx) / (trapConfig.twoBMaxReclaimBars + 1));
          const confidence = Number(clamp01(0.55 + 0.25 * penScore + 0.2 * speedScore).toFixed(2));

          const lines: PatternLine[] = [
            {
              from: { index: pivot.index, price: pivot.price },
              to: { index: reclaimIdx, price: pivot.price },
              label: 'Pivot High',
              kind: 'boundary',
            },
          ];

          results.push({
            id: `two_b_top-${bars[reclaimIdx].timestamp}`,
            key: 'two_b_top',
            name: '2B TOP',
            family: 'structural',
            sentiment: 'bearish',
            startIndex: pivot.index,
            endIndex: reclaimIdx,
            confirmedAtIndex: reclaimIdx,
            confidence,
            supportedChartTypes: ['candle'],
            status: 'confirmed',
            keyPoints: [
              { index: pivot.index, price: pivot.price, label: 'Pivot High' },
              { index: pokeIdx, price: pokeBar.high, label: 'Poke' },
              { index: reclaimIdx, price: bars[reclaimIdx].close, label: 'Reclaim' },
            ],
            lines,
          });
          break;
        } else if (bars.length - 1 - pokeIdx < trapConfig.twoBMaxReclaimBars) {
          // Still within the reclaim window at the right edge -> forming
          const confidence = 0.55;
          results.push({
            id: `two_b_top-${bars[bars.length - 1].timestamp}`,
            key: 'two_b_top',
            name: '2B TOP',
            family: 'structural',
            sentiment: 'bearish',
            startIndex: pivot.index,
            endIndex: bars.length - 1,
            confirmedAtIndex: bars.length - 1,
            confidence,
            supportedChartTypes: ['candle'],
            status: 'forming',
            keyPoints: [
              { index: pivot.index, price: pivot.price, label: 'Pivot High' },
              { index: pokeIdx, price: pokeBar.high, label: 'Poke' },
            ],
            lines: [
              {
                from: { index: pivot.index, price: pivot.price },
                to: { index: bars.length - 1, price: pivot.price },
                label: 'Pivot High',
                kind: 'boundary',
              },
            ],
          });
          break;
        }
        break;
      } else {
        // Mirror image: 2B bottom below confirmed swing low
        const pen = pivot.price - pokeBar.low;
        if (pen < minPen || pen > maxPen) {
          if (pen > maxPen && pokeBar.close < pivot.price - maxPen) break;
          continue;
        }

        const maxReclaimIdx = Math.min(bars.length - 1, pokeIdx + trapConfig.twoBMaxReclaimBars);
        let reclaimIdx = -1;
        let invalidated = false;

        for (let k = pokeIdx; k <= maxReclaimIdx; k++) {
          if (pivot.price - bars[k].low > maxPen) {
            invalidated = true;
            break;
          }
          if (bars[k].close > pivot.price) {
            reclaimIdx = k;
            break;
          }
        }

        if (invalidated) break;

        if (reclaimIdx !== -1) {
          const penScore = clamp01(1 - Math.abs(pen - 0.35 * atr) / Math.max(atr, 1e-6));
          const speedScore = clamp01(1 - (reclaimIdx - pokeIdx) / (trapConfig.twoBMaxReclaimBars + 1));
          const confidence = Number(clamp01(0.55 + 0.25 * penScore + 0.2 * speedScore).toFixed(2));

          results.push({
            id: `two_b_bottom-${bars[reclaimIdx].timestamp}`,
            key: 'two_b_bottom',
            name: '2B BOTTOM',
            family: 'structural',
            sentiment: 'bullish',
            startIndex: pivot.index,
            endIndex: reclaimIdx,
            confirmedAtIndex: reclaimIdx,
            confidence,
            supportedChartTypes: ['candle'],
            status: 'confirmed',
            keyPoints: [
              { index: pivot.index, price: pivot.price, label: 'Pivot Low' },
              { index: pokeIdx, price: pokeBar.low, label: 'Poke' },
              { index: reclaimIdx, price: bars[reclaimIdx].close, label: 'Reclaim' },
            ],
            lines: [
              {
                from: { index: pivot.index, price: pivot.price },
                to: { index: reclaimIdx, price: pivot.price },
                label: 'Pivot Low',
                kind: 'boundary',
              },
            ],
          });
          break;
        } else if (bars.length - 1 - pokeIdx < trapConfig.twoBMaxReclaimBars) {
          results.push({
            id: `two_b_bottom-${bars[bars.length - 1].timestamp}`,
            key: 'two_b_bottom',
            name: '2B BOTTOM',
            family: 'structural',
            sentiment: 'bullish',
            startIndex: pivot.index,
            endIndex: bars.length - 1,
            confirmedAtIndex: bars.length - 1,
            confidence: 0.55,
            supportedChartTypes: ['candle'],
            status: 'forming',
            keyPoints: [
              { index: pivot.index, price: pivot.price, label: 'Pivot Low' },
              { index: pokeIdx, price: pokeBar.low, label: 'Poke' },
            ],
            lines: [
              {
                from: { index: pivot.index, price: pivot.price },
                to: { index: bars.length - 1, price: pivot.price },
                label: 'Pivot Low',
                kind: 'boundary',
              },
            ],
          });
          break;
        }
        break;
      }
    }
  }

  return results;
}

/**
 * Bull Trap & Bear Trap
 *
 * - Bull Trap (bearish): price *closes* above a prior confirmed swing high by at least
 *   `trapMinBreakoutAtr * ATR`, then fails and closes back below that level within `trapMaxBars`.
 * - Bear Trap (bullish): mirror image below a prior confirmed swing low.
 */
export function detectBullBearTraps(
  bars: DetectionBar[],
  pivots: Pivot[],
  structuralConfig: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG,
  trapConfig: TrapPatternConfig = DEFAULT_TRAP_CONFIG
): DetectedPattern[] {
  if (bars.length === 0 || pivots.length === 0) return [];
  const results: DetectedPattern[] = [];

  for (const pivot of pivots) {
    const startSearch = Math.max(pivot.confirmedAtIndex + 1, pivot.index + structuralConfig.minBarsBetweenPivots);
    const endSearch = Math.min(bars.length, pivot.index + 60);
    if (startSearch >= endSearch) continue;

    for (let brkIdx = startSearch; brkIdx < endSearch; brkIdx++) {
      const atr = computePriorATR(bars, brkIdx, structuralConfig.atrPeriod);
      if (atr === null || atr <= 0) continue;

      const brkBar = bars[brkIdx];
      const minBrk = trapConfig.trapMinBreakoutAtr * atr;
      const maxBrk = trapConfig.trapMaxBreakoutAtr * atr;

      if (pivot.type === 'high') {
        const breakoutMargin = brkBar.close - pivot.price;
        if (breakoutMargin < minBrk) continue;
        if (breakoutMargin > maxBrk) break;

        const maxFailIdx = Math.min(bars.length - 1, brkIdx + trapConfig.trapMaxBars);
        let failIdx = -1;
        for (let k = brkIdx + 1; k <= maxFailIdx; k++) {
          if (bars[k].close < pivot.price) {
            failIdx = k;
            break;
          }
        }

        if (failIdx !== -1) {
          const speedScore = clamp01(1 - (failIdx - brkIdx) / (trapConfig.trapMaxBars + 1));
          const confidence = Number(clamp01(0.6 + 0.25 * speedScore).toFixed(2));

          results.push({
            id: `bull_trap-${bars[failIdx].timestamp}`,
            key: 'bull_trap',
            name: 'BULL TRAP',
            family: 'structural',
            sentiment: 'bearish',
            startIndex: pivot.index,
            endIndex: failIdx,
            confirmedAtIndex: failIdx,
            confidence,
            supportedChartTypes: ['candle'],
            status: 'confirmed',
            keyPoints: [
              { index: pivot.index, price: pivot.price, label: 'Resistance' },
              { index: brkIdx, price: brkBar.close, label: 'Breakout' },
              { index: failIdx, price: bars[failIdx].close, label: 'Failure' },
            ],
            lines: [
              {
                from: { index: pivot.index, price: pivot.price },
                to: { index: failIdx, price: pivot.price },
                label: 'Resistance',
                kind: 'boundary',
              },
            ],
          });
          break;
        }
        break;
      } else {
        const breakoutMargin = pivot.price - brkBar.close;
        if (breakoutMargin < minBrk) continue;
        if (breakoutMargin > maxBrk) break;

        const maxFailIdx = Math.min(bars.length - 1, brkIdx + trapConfig.trapMaxBars);
        let failIdx = -1;
        for (let k = brkIdx + 1; k <= maxFailIdx; k++) {
          if (bars[k].close > pivot.price) {
            failIdx = k;
            break;
          }
        }

        if (failIdx !== -1) {
          const speedScore = clamp01(1 - (failIdx - brkIdx) / (trapConfig.trapMaxBars + 1));
          const confidence = Number(clamp01(0.6 + 0.25 * speedScore).toFixed(2));

          results.push({
            id: `bear_trap-${bars[failIdx].timestamp}`,
            key: 'bear_trap',
            name: 'BEAR TRAP',
            family: 'structural',
            sentiment: 'bullish',
            startIndex: pivot.index,
            endIndex: failIdx,
            confirmedAtIndex: failIdx,
            confidence,
            supportedChartTypes: ['candle'],
            status: 'confirmed',
            keyPoints: [
              { index: pivot.index, price: pivot.price, label: 'Support' },
              { index: brkIdx, price: brkBar.close, label: 'Breakdown' },
              { index: failIdx, price: bars[failIdx].close, label: 'Reclaim' },
            ],
            lines: [
              {
                from: { index: pivot.index, price: pivot.price },
                to: { index: failIdx, price: pivot.price },
                label: 'Support',
                kind: 'boundary',
              },
            ],
          });
          break;
        }
        break;
      }
    }
  }

  return results;
}

/**
 * Island Reversal (Top & Bottom)
 *
 * - Daily views only (`DAILY_ISLAND_INTERVALS`: 3M, 6M, 1Y). On intraday views, returns [] silently.
 * - True gaps only (`low > prev.high` or `high < prev.low`) exceeding both ATR and % thresholds.
 * - Island length limited to `1..islandMaxBars`.
 */
export function detectIslandReversals(
  bars: DetectionBar[],
  interval?: string,
  structuralConfig: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG,
  trapConfig: TrapPatternConfig = DEFAULT_TRAP_CONFIG
): DetectedPattern[] {
  if (!interval || !DAILY_ISLAND_INTERVALS.has(interval)) return [];
  if (bars.length < 3) return [];

  const results: DetectedPattern[] = [];

  for (let i = 1; i < bars.length - 1; i++) {
    const atr = computePriorATR(bars, i, structuralConfig.atrPeriod);
    if (atr === null || atr <= 0) continue;

    const prev = bars[i - 1];
    const first = bars[i];

    // Island Top: gap up then gap down
    const gapUp = first.low - prev.high;
    if (gapUp >= trapConfig.islandMinGapAtr * atr && gapUp >= trapConfig.islandMinGapPct * prev.high) {
      let islandMinLow = first.low;
      const maxEnd = Math.min(bars.length - 2, i + trapConfig.islandMaxBars - 1);

      for (let end = i; end <= maxEnd; end++) {
        if (bars[end].low <= prev.high) break;
        islandMinLow = Math.min(islandMinLow, bars[end].low);

        const next = bars[end + 1];
        const gapDown = islandMinLow - next.high;
        if (
          gapDown >= trapConfig.islandMinGapAtr * atr &&
          gapDown >= trapConfig.islandMinGapPct * islandMinLow
        ) {
          const gapScore = clamp01(Math.min(gapUp, gapDown) / Math.max(atr, 1e-6));
          const confidence = Number(clamp01(0.62 + 0.3 * gapScore).toFixed(2));

          results.push({
            id: `island_reversal_top-${next.timestamp}`,
            key: 'island_reversal_top',
            name: 'ISLAND REVERSAL TOP',
            family: 'structural',
            sentiment: 'bearish',
            startIndex: i,
            endIndex: end + 1,
            confirmedAtIndex: end + 1,
            confidence,
            supportedChartTypes: ['candle'],
            status: 'confirmed',
            keyPoints: [
              { index: i - 1, price: prev.high, label: 'Pre-Gap' },
              { index: i, price: first.low, label: 'Island Start' },
              { index: end + 1, price: next.high, label: 'Gap Down' },
            ],
            lines: [
              {
                from: { index: i - 1, price: prev.high },
                to: { index: i, price: first.low },
                label: 'Gap Up',
                kind: 'boundary',
              },
              {
                from: { index: end, price: islandMinLow },
                to: { index: end + 1, price: next.high },
                label: 'Gap Down',
                kind: 'boundary',
              },
            ],
          });
          i = end + 1;
          break;
        }
      }
      continue;
    }

    // Island Bottom: gap down then gap up
    const gapDown = prev.low - first.high;
    if (gapDown >= trapConfig.islandMinGapAtr * atr && gapDown >= trapConfig.islandMinGapPct * prev.low) {
      let islandMaxHigh = first.high;
      const maxEnd = Math.min(bars.length - 2, i + trapConfig.islandMaxBars - 1);

      for (let end = i; end <= maxEnd; end++) {
        if (bars[end].high >= prev.low) break;
        islandMaxHigh = Math.max(islandMaxHigh, bars[end].high);

        const next = bars[end + 1];
        const gapUpConfirm = next.low - islandMaxHigh;
        if (
          gapUpConfirm >= trapConfig.islandMinGapAtr * atr &&
          gapUpConfirm >= trapConfig.islandMinGapPct * islandMaxHigh
        ) {
          const gapScore = clamp01(Math.min(gapDown, gapUpConfirm) / Math.max(atr, 1e-6));
          const confidence = Number(clamp01(0.62 + 0.3 * gapScore).toFixed(2));

          results.push({
            id: `island_reversal_bottom-${next.timestamp}`,
            key: 'island_reversal_bottom',
            name: 'ISLAND REVERSAL BOTTOM',
            family: 'structural',
            sentiment: 'bullish',
            startIndex: i,
            endIndex: end + 1,
            confirmedAtIndex: end + 1,
            confidence,
            supportedChartTypes: ['candle'],
            status: 'confirmed',
            keyPoints: [
              { index: i - 1, price: prev.low, label: 'Pre-Gap' },
              { index: i, price: first.high, label: 'Island Start' },
              { index: end + 1, price: next.low, label: 'Gap Up' },
            ],
            lines: [
              {
                from: { index: i - 1, price: prev.low },
                to: { index: i, price: first.high },
                label: 'Gap Down',
                kind: 'boundary',
              },
              {
                from: { index: end, price: islandMaxHigh },
                to: { index: end + 1, price: next.low },
                label: 'Gap Up',
                kind: 'boundary',
              },
            ],
          });
          i = end + 1;
          break;
        }
      }
    }
  }

  return results;
}
