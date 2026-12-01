import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STRUCTURAL_CONFIG,
  findPivots,
  areLevelsWithinTolerance,
  evaluateLineAtIndex,
  getStructuralAtr,
  getStructuralPrecedingTrend,
  type StructuralPatternConfig,
} from '../src/utils/structuralPatterns.ts';
import type { DetectionBar } from '../src/utils/detectionSeries.ts';

function makeBar(
  index: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume = 1000
): DetectionBar {
  return {
    date: `T${index}`,
    timestamp: 1_700_000_000 + index * 900,
    open,
    high,
    low,
    close,
    volume,
  };
}

/**
 * Generates synthetic warmup bars with stable range (~2.0) and steady drift so ATR(14) ≈ 2.0.
 */
function buildWarmupBars(count: number, startPrice: number, stepPerBar: number, halfRange = 1.0): DetectionBar[] {
  const bars: DetectionBar[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = price + stepPerBar;
    const high = Math.max(open, close) + halfRange;
    const low = Math.min(open, close) - halfRange;
    bars.push(makeBar(i, open, high, low, close));
    price = close;
  }
  return bars;
}

/**
 * Appends bars linearly interpolating close prices from current price to targetPrice,
 * with configurable wick high/low override on the final bar.
 */
function appendLeg(
  bars: DetectionBar[],
  targetClose: number,
  steps: number,
  halfRange = 0.8,
  peakOverride?: { high?: number; low?: number }
): void {
  const startClose = bars.length > 0 ? bars[bars.length - 1].close : targetClose;
  for (let s = 1; s <= steps; s++) {
    const idx = bars.length;
    const prevClose = bars[bars.length - 1].close;
    const close = startClose + ((targetClose - startClose) * s) / steps;
    const open = prevClose;
    let high = Math.max(open, close) + halfRange;
    let low = Math.min(open, close) - halfRange;
    if (s === steps && peakOverride) {
      if (peakOverride.high !== undefined) high = peakOverride.high;
      if (peakOverride.low !== undefined) low = peakOverride.low;
    }
    bars.push(makeBar(idx, open, high, low, close));
  }
}

test('Part D: findPivots detects alternating swing highs and lows with confirmedAtIndex = index + strength', () => {
  const bars = buildWarmupBars(16, 100, 0.2, 0.8); // ATR ≈ 1.6..1.8
  // Build clear alternating swings: High (~114) -> Low (~104) -> High (~115) -> Low (~105) -> bounce
  appendLeg(bars, 113, 4, 0.7, { high: 114.5 });
  const h1Idx = bars.length - 1;
  appendLeg(bars, 105, 4, 0.7, { low: 104.0 });
  const l1Idx = bars.length - 1;
  appendLeg(bars, 114, 4, 0.7, { high: 115.0 });
  const h2Idx = bars.length - 1;
  appendLeg(bars, 106, 4, 0.7, { low: 104.5 });
  const l2Idx = bars.length - 1;
  appendLeg(bars, 110, 3, 0.7); // confirm l2

  const pivots = findPivots(bars);
  assert.ok(pivots.length >= 4, `Expected >= 4 pivots, got ${pivots.length}`);

  // Strictly alternating
  for (let i = 1; i < pivots.length; i++) {
    assert.notEqual(pivots[i].type, pivots[i - 1].type, 'Pivots must strictly alternate high/low');
  }

  // Exact indices and confirmedAtIndex
  const pH1 = pivots.find((p) => p.index === h1Idx);
  const pL1 = pivots.find((p) => p.index === l1Idx);
  const pH2 = pivots.find((p) => p.index === h2Idx);
  const pL2 = pivots.find((p) => p.index === l2Idx);

  assert.ok(pH1 && pH1.type === 'high' && pH1.confirmedAtIndex === h1Idx + DEFAULT_STRUCTURAL_CONFIG.pivotStrength);
  assert.ok(pL1 && pL1.type === 'low' && pL1.confirmedAtIndex === l1Idx + DEFAULT_STRUCTURAL_CONFIG.pivotStrength);
  assert.ok(pH2 && pH2.type === 'high' && pH2.confirmedAtIndex === h2Idx + DEFAULT_STRUCTURAL_CONFIG.pivotStrength);
  assert.ok(pL2 && pL2.type === 'low' && pL2.confirmedAtIndex === l2Idx + DEFAULT_STRUCTURAL_CONFIG.pivotStrength);

  // Prefix-invariance / NO LOOK-AHEAD: each pivot is absent at k = confirmedAtIndex and present at k = confirmedAtIndex + 1
  for (const p of [pH1!, pL1!, pH2!, pL2!]) {
    const beforeConfirm = findPivots(bars.slice(0, p.confirmedAtIndex));
    assert.equal(
      beforeConfirm.some((bp) => bp.index === p.index && bp.type === p.type),
      false,
      `Pivot at ${p.index} must not appear before confirmedAtIndex ${p.confirmedAtIndex}`
    );
    const atConfirm = findPivots(bars.slice(0, p.confirmedAtIndex + 1));
    assert.equal(
      atConfirm.some((bp) => bp.index === p.index && bp.type === p.type),
      true,
      `Pivot at ${p.index} must appear once confirmedAtIndex ${p.confirmedAtIndex} has closed`
    );
  }
});

test('Part D: findPivots zigzag keeps the more extreme of consecutive same-type pivots and filters sub-ATR noise swings', () => {
  const bars = buildWarmupBars(16, 100, 0, 1.0); // ATR = 2.0, minSwingAtr = 1.0 => swing >= 2.0 required
  // Peak 1 at 108.0
  appendLeg(bars, 107.4, 3, 0.6, { high: 108.0 });
  const firstPeakIdx = bars.length - 1;
  // Tiny pullback staying >= 106.8 (max swing 1.2 < ATR ~2.1) — must NOT qualify as an opposite pivot low
  bars.push(makeBar(bars.length, 107.4, 107.5, 107.0, 107.1));
  bars.push(makeBar(bars.length, 107.1, 107.3, 106.9, 107.0));
  bars.push(makeBar(bars.length, 107.0, 107.8, 106.95, 107.6));
  // Higher peak at 111.0 — consecutive same-type high must replace firstPeakIdx
  appendLeg(bars, 110.2, 3, 0.5, { high: 111.0 });
  const higherPeakIdx = bars.length - 1;
  // Pullback >= 2.0 ATR to confirm higherPeakIdx and form a valid low
  appendLeg(bars, 103.0, 4, 0.7, { low: 101.8 });
  const validLowIdx = bars.length - 1;
  appendLeg(bars, 106.0, 3, 0.7);

  const pivots = findPivots(bars);
  assert.equal(
    pivots.some((p) => p.index === firstPeakIdx),
    false,
    'Weaker consecutive high must be replaced by more extreme high'
  );
  assert.equal(
    pivots.some((p) => p.index === higherPeakIdx && p.type === 'high'),
    true,
    'More extreme consecutive high must be retained'
  );
  assert.equal(
    pivots.some((p) => p.index === validLowIdx && p.type === 'low'),
    true,
    'Qualifying opposite swing low must be accepted'
  );
  for (let i = 1; i < pivots.length; i++) {
    assert.notEqual(pivots[i].type, pivots[i - 1].type);
  }
});

test('Part D: shared helpers (ATR, tolerance, preceding trend, line evaluation)', () => {
  const bars = buildWarmupBars(20, 100, 1.0, 0.5);
  const atr = getStructuralAtr(bars, 19);
  assert.ok(atr !== null && atr > 0);

  assert.equal(areLevelsWithinTolerance(100, 100 + atr * 0.49, atr), true);
  assert.equal(areLevelsWithinTolerance(100, 100 + atr * 0.51, atr), false);
  assert.equal(areLevelsWithinTolerance(100, 100, 0), false);

  const trend = getStructuralPrecedingTrend(bars, 19);
  assert.equal(trend.direction, 'uptrend');

  assert.equal(evaluateLineAtIndex({ index: 10, price: 100 }, { index: 20, price: 110 }, 15), 105);
  assert.equal(evaluateLineAtIndex({ index: 10, price: 100 }, { index: 20, price: 110 }, 25), 115);
  assert.equal(evaluateLineAtIndex({ index: 10, price: 100 }, { index: 10, price: 105 }, 12), 105);

  const customCfg: StructuralPatternConfig = { ...DEFAULT_STRUCTURAL_CONFIG, levelToleranceAtr: 0.25 };
  assert.equal(areLevelsWithinTolerance(100, 100 + atr * 0.3, atr, customCfg), false);
});
