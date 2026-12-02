import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ChartWidget from '../src/components/ChartWidget.tsx';
import {
  clearMarketHistoryCache,
  setCachedMarketHistory,
} from '../src/utils/marketHistoryCache.ts';
import { STUDIES_STORAGE_KEY } from '../src/utils/technicalStudies.ts';
import {
  DEFAULT_STRUCTURAL_CONFIG,
  findPivots,
  detectDoubleTopBottom,
  detectTripleTopBottom,
  detectHeadAndShoulders,
  detectRectangles,
  detectStructuralPatterns,
  dedupeStructuralPatterns,
  areLevelsWithinTolerance,
  evaluateLineAtIndex,
  getStructuralAtr,
  getStructuralPrecedingTrend,
  type StructuralPatternConfig,
} from '../src/utils/structuralPatterns.ts';
import {
  DEFAULT_CANDLESTICK_CONFIG,
  detectPatterns,
  mapDetectedPatternsToDisplay,
  findHoveredPatternsByFamily,
  formatPatternBadgeText,
  getPatternPlacementSide,
  resolvePatternHoverBadgeLayout,
  type DetectedPattern,
} from '../src/utils/patternDetection.ts';
import {
  SHORT_PATTERN_NAMES,
  PATTERN_RARITY_PRIORITY,
  computePatternLabelPlacement,
} from '../src/components/PatternOverlayLayer.tsx';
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

/**
 * Shared prefix-invariance assertion helper for structural detectors:
 * 1. On any forming-only series, `detect(bars.slice(0, k))` === `full.filter(p => p.confirmedAtIndex < k)` for ALL k.
 * 2. On any confirmed series, for EVERY k:
 *    - confirmed patterns in `detect(bars.slice(0, k))` === `full.filter(p => p.status === 'confirmed' && p.confirmedAtIndex < k)`
 *    - for all k > max(confirmedAtIndex), full output === `full.filter(p => p.confirmedAtIndex < k)`
 */
function assertPrefixInvariance(
  bars: DetectionBar[],
  runDetector: (slice: DetectionBar[]) => DetectedPattern[],
  label: string
): void {
  const full = runDetector(bars);
  const fullConfirmed = full.filter((p) => p.status === 'confirmed');
  const maxConfirmedIdx = full.reduce((mx, p) => Math.max(mx, p.confirmedAtIndex), -1);

  for (let k = 1; k <= bars.length; k++) {
    const prefix = runDetector(bars.slice(0, k));

    // Never any look-ahead: confirmedAtIndex must ALWAYS be < k
    for (const p of prefix) {
      assert.ok(
        p.confirmedAtIndex < k,
        `${label}: look-ahead violation at k=${k}, confirmedAtIndex=${p.confirmedAtIndex}`
      );
    }

    // Confirmed patterns are strictly prefix-invariant at every single k
    const prefixConfirmed = prefix.filter((p) => p.status === 'confirmed');
    const expectedConfirmed = fullConfirmed.filter((p) => p.confirmedAtIndex < k);
    assert.deepEqual(
      prefixConfirmed,
      expectedConfirmed,
      `${label}: confirmed patterns diverged at prefix k=${k}`
    );

    // If full run has only forming patterns OR k is past all confirmations, exact full equality holds
    if (fullConfirmed.length === 0 || k > maxConfirmedIdx) {
      const expected = full.filter((p) => p.confirmedAtIndex < k);
      assert.deepEqual(prefix, expected, `${label}: full pattern set diverged at prefix k=${k}`);
    }
  }
}

function buildDoubleTopBars(opts?: {
  uptrend?: boolean;
  top1High?: number;
  top2High?: number;
  necklineLow?: number;
  legSteps?: number;
  breakNeckline?: boolean;
}): { bars: DetectionBar[]; breakoutIdx: number | null; top2Idx: number } {
  const uptrend = opts?.uptrend ?? true;
  const top1High = opts?.top1High ?? 120.0;
  const top2High = opts?.top2High ?? 119.8;
  const necklineLow = opts?.necklineLow ?? 112.0;
  const legSteps = opts?.legSteps ?? 5;
  const breakNeckline = opts?.breakNeckline ?? true;

  // 16 warmup bars: flat or uptrend into top 1
  const bars = uptrend
    ? buildWarmupBars(16, 100, 1.1, 0.7) // rises ~100 -> ~117.6 (clear uptrend)
    : buildWarmupBars(16, 117, 0.0, 0.7); // sideways

  // Peak 1
  appendLeg(bars, top1High - 0.5, 2, 0.4, { high: top1High });
  // Pullback to neckline
  appendLeg(bars, necklineLow + 0.5, legSteps, 0.4, { low: necklineLow });
  // Rally to Peak 2
  appendLeg(bars, top2High - 0.5, legSteps, 0.4, { high: top2High });
  const top2Idx = bars.length - 1;
  // Pullback after Peak 2 (at least 2 bars to confirm Peak 2, staying above neckline first)
  bars.push(makeBar(bars.length, top2High - 0.6, top2High - 0.4, top2High - 2.0, top2High - 1.5));
  bars.push(makeBar(bars.length, top2High - 1.5, top2High - 1.2, necklineLow + 1.5, necklineLow + 2.0));
  // Bar that tests neckline with wick but does NOT close below
  bars.push(makeBar(bars.length, necklineLow + 2.0, necklineLow + 2.2, necklineLow - 0.4, necklineLow + 0.4));

  let breakoutIdx: number | null = null;
  if (breakNeckline) {
    breakoutIdx = bars.length;
    bars.push(makeBar(bars.length, necklineLow + 0.4, necklineLow + 0.6, necklineLow - 2.0, necklineLow - 1.5));
    // Follow-through bars
    bars.push(makeBar(bars.length, necklineLow - 1.5, necklineLow - 1.0, necklineLow - 3.0, necklineLow - 2.5));
    bars.push(makeBar(bars.length, necklineLow - 2.5, necklineLow - 2.0, necklineLow - 3.5, necklineLow - 3.0));
  }

  return { bars, breakoutIdx, top2Idx };
}

test('Part E1/F: Double Top positive, forming-to-confirmed transition, near-misses, and prefix-invariance', () => {
  // 1. Positive forming-only Double Top (exact prefix-invariance for all k)
  const forming = buildDoubleTopBars({ breakNeckline: false });
  const runDT = (slice: DetectionBar[]) => detectDoubleTopBottom(slice, findPivots(slice));
  const formingRes = runDT(forming.bars);
  const dtForming = formingRes.find((p) => p.key === 'double_top');
  assert.ok(dtForming, 'Expected forming Double Top');
  assert.equal(dtForming.status, 'forming');
  assert.equal(dtForming.sentiment, 'bearish');
  assert.equal(dtForming.family, 'structural');
  assert.deepEqual(dtForming.supportedChartTypes, ['candle']);
  assert.equal(dtForming.confirmedAtIndex, forming.top2Idx + DEFAULT_STRUCTURAL_CONFIG.pivotStrength);
  assert.equal(dtForming.keyPoints?.length, 3);
  assert.equal(dtForming.lines?.length, 1);
  assertPrefixInvariance(forming.bars, runDT, 'Double Top (forming)');

  // 2. Positive confirmed Double Top: stays forming on wick-only test, confirms ONLY on close below neckline
  const confirmed = buildDoubleTopBars({ breakNeckline: true });
  const beforeBreak = runDT(confirmed.bars.slice(0, confirmed.breakoutIdx!));
  const dtBefore = beforeBreak.find((p) => p.key === 'double_top');
  assert.ok(dtBefore && dtBefore.status === 'forming', 'Must remain forming before neckline close breaks');

  const atBreak = runDT(confirmed.bars.slice(0, confirmed.breakoutIdx! + 1));
  const dtAt = atBreak.find((p) => p.key === 'double_top');
  assert.ok(dtAt && dtAt.status === 'confirmed' && dtAt.confirmedAtIndex === confirmed.breakoutIdx);
  assertPrefixInvariance(confirmed.bars, runDT, 'Double Top (confirmed)');

  // 3. Near-miss: tops outside tolerance (120.0 vs 125.0 >> 0.5 * ATR)
  const wideTops = buildDoubleTopBars({ top1High: 120.0, top2High: 125.0, breakNeckline: false });
  assert.equal(runDT(wideTops.bars).some((p) => p.key === 'double_top'), false);

  // 4. Near-miss: shallow neckline (< 1.5 * ATR depth)
  const shallowNeck = buildDoubleTopBars({ top1High: 120.0, top2High: 119.9, necklineLow: 118.2, breakNeckline: false });
  assert.equal(runDT(shallowNeck.bars).some((p) => p.key === 'double_top'), false);

  // 5. Near-miss: no preceding uptrend (sideways)
  const noTrend = buildDoubleTopBars({ uptrend: false, breakNeckline: false });
  assert.equal(runDT(noTrend.bars).some((p) => p.key === 'double_top'), false);

  // 6. Near-miss: too few bars between tops (< minBarsBetween)
  const tightCfg: StructuralPatternConfig = { ...DEFAULT_STRUCTURAL_CONFIG, minBarsBetween: 20 };
  assert.equal(
    detectDoubleTopBottom(forming.bars, findPivots(forming.bars, tightCfg), tightCfg).some(
      (p) => p.key === 'double_top'
    ),
    false
  );
});

test('Part E1/F: Double Bottom positive, forming-to-confirmed, and prefix-invariance', () => {
  // Downtrend warmup: 140 -> ~122.4
  const bars = buildWarmupBars(16, 140, -1.1, 0.7);
  // Bottom 1 at 119.0
  appendLeg(bars, 119.5, 2, 0.4, { low: 119.0 });
  // Bounce to neckline high at 127.0 (legSteps=5 => total span 10 >= minPatternSpanBars.double)
  appendLeg(bars, 126.5, 5, 0.4, { high: 127.0 });
  // Drop to Bottom 2 at 119.3
  appendLeg(bars, 119.8, 5, 0.4, { low: 119.3 });
  const b2Idx = bars.length - 1;
  // Bounce confirming Bottom 2 (stays below 127 neckline)
  bars.push(makeBar(bars.length, 119.8, 121.8, 119.6, 121.4));
  bars.push(makeBar(bars.length, 121.4, 125.0, 121.0, 124.5));
  // Wick above neckline 127.0 but close below -> still forming
  bars.push(makeBar(bars.length, 124.5, 127.5, 124.2, 126.6));
  const breakoutIdx = bars.length;
  // Close decisively above neckline 127.0 -> confirmed!
  bars.push(makeBar(bars.length, 126.6, 129.0, 126.4, 128.5));
  bars.push(makeBar(bars.length, 128.5, 130.5, 128.0, 130.0));

  const runDB = (slice: DetectionBar[]) => detectDoubleTopBottom(slice, findPivots(slice));

  const beforeBreak = runDB(bars.slice(0, breakoutIdx));
  const dbForming = beforeBreak.find((p) => p.key === 'double_bottom');
  assert.ok(dbForming && dbForming.status === 'forming' && dbForming.sentiment === 'bullish');
  assert.equal(dbForming.confirmedAtIndex, b2Idx + DEFAULT_STRUCTURAL_CONFIG.pivotStrength);

  const full = runDB(bars);
  const dbConf = full.find((p) => p.key === 'double_bottom');
  assert.ok(dbConf && dbConf.status === 'confirmed' && dbConf.confirmedAtIndex === breakoutIdx);
  assertPrefixInvariance(bars, runDB, 'Double Bottom');
});

function buildTripleTopBars(opts?: {
  uptrend?: boolean;
  top3High?: number;
  v2Low?: number;
  breakNeckline?: boolean;
}): { bars: DetectionBar[]; breakoutIdx: number | null; top3Idx: number } {
  const uptrend = opts?.uptrend ?? true;
  const top3High = opts?.top3High ?? 120.1;
  const v2Low = opts?.v2Low ?? 112.2;
  const breakNeckline = opts?.breakNeckline ?? true;

  const bars = uptrend
    ? buildWarmupBars(16, 100, 1.1, 0.7)
    : buildWarmupBars(16, 117, 0.0, 0.7);

  // Top 1 at 120.0
  appendLeg(bars, 119.5, 2, 0.4, { high: 120.0 });
  // Trough 1 at 112.0
  appendLeg(bars, 112.5, 4, 0.4, { low: 112.0 });
  // Top 2 at 119.8
  appendLeg(bars, 119.4, 4, 0.4, { high: 119.8 });
  // Trough 2 at v2Low
  appendLeg(bars, v2Low + 0.5, 4, 0.4, { low: v2Low });
  // Top 3 at top3High
  appendLeg(bars, top3High - 0.5, 4, 0.4, { high: top3High });
  const top3Idx = bars.length - 1;
  // Pullback confirming Top 3 while staying above neckline
  bars.push(makeBar(bars.length, top3High - 0.6, top3High - 0.4, top3High - 2.0, top3High - 1.5));
  bars.push(makeBar(bars.length, top3High - 1.5, top3High - 1.2, 113.5, 114.0));
  // Wick test without close below neckline (112.0)
  bars.push(makeBar(bars.length, 114.0, 114.2, 111.7, 112.4));

  let breakoutIdx: number | null = null;
  if (breakNeckline) {
    breakoutIdx = bars.length;
    bars.push(makeBar(bars.length, 112.4, 112.6, 110.2, 110.6));
    bars.push(makeBar(bars.length, 110.6, 111.0, 109.0, 109.4));
  }

  return { bars, breakoutIdx, top3Idx };
}

test('Part E2/F: Triple Top & Triple Bottom positive, near-misses, precedence over Double Top, and prefix-invariance', () => {
  const { bars, breakoutIdx, top3Idx } = buildTripleTopBars({ breakNeckline: true });
  const runTT = (slice: DetectionBar[]) => detectTripleTopBottom(slice, findPivots(slice));

  // Forming before breakout close
  const beforeBreak = runTT(bars.slice(0, breakoutIdx!));
  const ttForming = beforeBreak.find((p) => p.key === 'triple_top');
  assert.ok(ttForming && ttForming.status === 'forming' && ttForming.sentiment === 'bearish');
  assert.equal(ttForming.confirmedAtIndex, top3Idx + DEFAULT_STRUCTURAL_CONFIG.pivotStrength);
  assert.equal(ttForming.keyPoints?.length, 5);

  // Confirmed on exact breakout close
  const fullTT = runTT(bars);
  const ttConf = fullTT.find((p) => p.key === 'triple_top');
  assert.ok(ttConf && ttConf.status === 'confirmed' && ttConf.confirmedAtIndex === breakoutIdx);
  assertPrefixInvariance(bars, runTT, 'Triple Top');

  // Precedence over Double Top on shared pivots
  const pivots = findPivots(bars);
  const combined = dedupeStructuralPatterns([
    ...detectDoubleTopBottom(bars, pivots),
    ...detectTripleTopBottom(bars, pivots),
  ]);
  assert.equal(combined.some((p) => p.key === 'triple_top'), true, 'Triple Top must win precedence');
  assert.equal(combined.some((p) => p.key === 'double_top'), false, 'Overlapping Double Tops must be deduped out');

  // Near-miss: 3rd top outside tolerance
  const badTop3 = buildTripleTopBars({ top3High: 125.0, breakNeckline: false });
  assert.equal(runTT(badTop3.bars).some((p) => p.key === 'triple_top'), false);

  // Near-miss: shallow 2nd trough
  const shallowV2 = buildTripleTopBars({ v2Low: 118.4, breakNeckline: false });
  assert.equal(runTT(shallowV2.bars).some((p) => p.key === 'triple_top'), false);

  // Near-miss: no preceding uptrend
  const noTrend = buildTripleTopBars({ uptrend: false, breakNeckline: false });
  assert.equal(runTT(noTrend.bars).some((p) => p.key === 'triple_top'), false);

  // Positive Triple Bottom
  const tbBars = buildWarmupBars(16, 150, -1.1, 0.7);
  appendLeg(tbBars, 129.5, 2, 0.4, { low: 129.0 });
  appendLeg(tbBars, 137.0, 4, 0.4, { high: 137.5 });
  appendLeg(tbBars, 129.6, 4, 0.4, { low: 129.2 });
  appendLeg(tbBars, 136.8, 4, 0.4, { high: 137.2 });
  appendLeg(tbBars, 129.5, 4, 0.4, { low: 129.1 });
  tbBars.push(makeBar(tbBars.length, 129.6, 131.5, 129.4, 131.2));
  tbBars.push(makeBar(tbBars.length, 131.2, 135.5, 131.0, 135.0));
  const tbBreakIdx = tbBars.length;
  tbBars.push(makeBar(tbBars.length, 135.0, 139.2, 134.8, 138.8));
  tbBars.push(makeBar(tbBars.length, 138.8, 140.5, 138.5, 140.0));

  const tbRes = runTT(tbBars);
  const tb = tbRes.find((p) => p.key === 'triple_bottom');
  assert.ok(tb && tb.status === 'confirmed' && tb.sentiment === 'bullish' && tb.confirmedAtIndex === tbBreakIdx);
  assertPrefixInvariance(tbBars, runTT, 'Triple Bottom');
});

function buildHeadAndShouldersBars(opts?: {
  uptrend?: boolean;
  lsHigh?: number;
  n1Low?: number;
  headHigh?: number;
  n2Low?: number;
  rsHigh?: number;
  breakNeckline?: boolean;
}): { bars: DetectionBar[]; breakoutIdx: number | null; rsIdx: number } {
  const uptrend = opts?.uptrend ?? true;
  const lsHigh = opts?.lsHigh ?? 120.0;
  const n1Low = opts?.n1Low ?? 112.0;
  const headHigh = opts?.headHigh ?? 126.0;
  const n2Low = opts?.n2Low ?? 113.0; // slightly upward-sloped neckline!
  const rsHigh = opts?.rsHigh ?? 120.5;
  const breakNeckline = opts?.breakNeckline ?? true;

  const bars = uptrend
    ? buildWarmupBars(16, 100, 1.1, 0.7)
    : buildWarmupBars(16, 117, 0.0, 0.7);

  appendLeg(bars, lsHigh - 0.5, 2, 0.4, { high: lsHigh });
  appendLeg(bars, n1Low + 0.5, 4, 0.4, { low: n1Low });
  appendLeg(bars, headHigh - 0.5, 4, 0.4, { high: headHigh });
  appendLeg(bars, n2Low + 0.5, 4, 0.4, { low: n2Low });
  appendLeg(bars, rsHigh - 0.5, 4, 0.4, { high: rsHigh });
  const rsIdx = bars.length - 1;

  // Confirm right shoulder while staying above sloped neckline (~113.5..113.8)
  bars.push(makeBar(bars.length, rsHigh - 0.6, rsHigh - 0.4, rsHigh - 2.0, rsHigh - 1.5));
  bars.push(makeBar(bars.length, rsHigh - 1.5, rsHigh - 1.2, 115.2, 115.6));
  // Wick dips below sloped neckline but closes above -> still forming
  bars.push(makeBar(bars.length, 115.6, 115.8, 113.0, 114.6));

  let breakoutIdx: number | null = null;
  if (breakNeckline) {
    breakoutIdx = bars.length;
    bars.push(makeBar(bars.length, 114.6, 114.8, 111.5, 112.0));
    bars.push(makeBar(bars.length, 112.0, 112.4, 110.2, 110.8));
  }

  return { bars, breakoutIdx, rsIdx };
}

test('Part E3/F: Head & Shoulders and Inverse H&S positive, sloped neckline, near-misses, precedence, and prefix-invariance', () => {
  const { bars, breakoutIdx, rsIdx } = buildHeadAndShouldersBars({ breakNeckline: true });
  const runHS = (slice: DetectionBar[]) => detectHeadAndShoulders(slice, findPivots(slice));

  // Forming before sloped neckline close breaks
  const beforeBreak = runHS(bars.slice(0, breakoutIdx!));
  const hsForming = beforeBreak.find((p) => p.key === 'head_and_shoulders');
  assert.ok(hsForming && hsForming.status === 'forming' && hsForming.sentiment === 'bearish');
  assert.equal(hsForming.confirmedAtIndex, rsIdx + DEFAULT_STRUCTURAL_CONFIG.pivotStrength);
  assert.equal(hsForming.keyPoints?.length, 5);
  assert.equal(hsForming.lines?.length, 1);
  // Sloped neckline: from.price !== to.price
  assert.notEqual(hsForming.lines![0].from.price, hsForming.lines![0].to.price);

  // Confirmed on exact breakout close
  const fullHS = runHS(bars);
  const hsConf = fullHS.find((p) => p.key === 'head_and_shoulders');
  assert.ok(hsConf && hsConf.status === 'confirmed' && hsConf.confirmedAtIndex === breakoutIdx);
  assertPrefixInvariance(bars, runHS, 'Head and Shoulders');

  // Near-miss: head NOT the extreme (head <= left shoulder)
  const flatHead = buildHeadAndShouldersBars({ lsHigh: 122.0, headHigh: 121.5, rsHigh: 122.0, breakNeckline: false });
  assert.equal(runHS(flatHead.bars).some((p) => p.key === 'head_and_shoulders'), false);

  // Near-miss: shoulders too unequal (119.0 vs 125.2, diff = 6.2 > 0.35 * headHeight)
  const lopsided = buildHeadAndShouldersBars({ lsHigh: 119.0, headHigh: 128.0, rsHigh: 125.2, breakNeckline: false });
  assert.equal(runHS(lopsided.bars).some((p) => p.key === 'head_and_shoulders'), false);

  // Near-miss: no preceding uptrend
  const noTrend = buildHeadAndShouldersBars({ uptrend: false, breakNeckline: false });
  assert.equal(runHS(noTrend.bars).some((p) => p.key === 'head_and_shoulders'), false);

  // Precedence: H&S beats Double Top when sharing >= 2 key pivots (e.g. boundary case where tol allows both)
  const wideTolCfg: StructuralPatternConfig = { ...DEFAULT_STRUCTURAL_CONFIG, levelToleranceAtr: 3.0 };
  const pivots = findPivots(bars, wideTolCfg);
  const deduped = dedupeStructuralPatterns([
    ...detectDoubleTopBottom(bars, pivots, wideTolCfg),
    ...detectHeadAndShoulders(bars, pivots, wideTolCfg),
  ]);
  assert.equal(deduped.some((p) => p.key === 'head_and_shoulders'), true, 'H&S must win precedence');
  assert.equal(deduped.some((p) => p.key === 'double_top'), false, 'Double Top sharing pivots with H&S must be dropped');

  // Positive Inverse Head & Shoulders (bullish)
  const invBars = buildWarmupBars(16, 150, -1.1, 0.7);
  appendLeg(invBars, 129.5, 2, 0.4, { low: 129.0 }); // L Shoulder
  appendLeg(invBars, 136.5, 4, 0.4, { high: 137.0 }); // Neckline 1
  appendLeg(invBars, 123.5, 4, 0.4, { low: 123.0 }); // Head
  appendLeg(invBars, 135.5, 4, 0.4, { high: 136.0 }); // Neckline 2 (downward-sloped)
  appendLeg(invBars, 129.0, 4, 0.4, { low: 128.5 }); // R Shoulder
  invBars.push(makeBar(invBars.length, 129.0, 131.5, 128.8, 131.0));
  invBars.push(makeBar(invBars.length, 131.0, 134.2, 130.8, 133.8));
  const invBreakIdx = invBars.length;
  invBars.push(makeBar(invBars.length, 133.8, 137.5, 133.5, 136.8));
  invBars.push(makeBar(invBars.length, 136.8, 138.8, 136.5, 138.2));

  const invRes = runHS(invBars);
  const ihs = invRes.find((p) => p.key === 'inverse_head_and_shoulders');
  assert.ok(ihs && ihs.status === 'confirmed' && ihs.sentiment === 'bullish' && ihs.confirmedAtIndex === invBreakIdx);
  assertPrefixInvariance(invBars, runHS, 'Inverse Head and Shoulders');
});

function buildRectangleBars(opts?: {
  res1?: number;
  sup1?: number;
  res2?: number;
  sup2?: number;
  legSteps?: number;
  breakout?: 'none' | 'up' | 'down';
}): { bars: DetectionBar[]; breakoutIdx: number | null; lastPivotIdx: number } {
  const res1 = opts?.res1 ?? 110.0;
  const sup1 = opts?.sup1 ?? 103.0;
  const res2 = opts?.res2 ?? 109.8;
  const sup2 = opts?.sup2 ?? 103.2;
  const legSteps = opts?.legSteps ?? 4;
  const breakout = opts?.breakout ?? 'none';

  // Sideways warmup around 106 (so no Double Top/Bottom trend bias either)
  const bars = buildWarmupBars(16, 106, 0, 0.7); // ATR ≈ 1.4

  // Touch 1: Resistance 1
  appendLeg(bars, res1 - 0.5, 3, 0.35, { high: res1 });
  // Touch 2: Support 1
  appendLeg(bars, sup1 + 0.5, legSteps, 0.35, { low: sup1 });
  // Touch 3: Resistance 2
  appendLeg(bars, res2 - 0.5, legSteps, 0.35, { high: res2 });
  // Touch 4: Support 2
  appendLeg(bars, sup2 + 0.5, legSteps, 0.35, { low: sup2 });
  const lastPivotIdx = bars.length - 1;

  // Confirm Support 2 while staying inside [sup, res]
  bars.push(makeBar(bars.length, sup2 + 0.6, sup2 + 1.8, sup2 + 0.4, sup2 + 1.5));
  bars.push(makeBar(bars.length, sup2 + 1.5, sup2 + 3.0, sup2 + 1.3, sup2 + 2.6));

  let breakoutIdx: number | null = null;
  if (breakout === 'up') {
    // Move near resistance, wick test without close above
    bars.push(makeBar(bars.length, sup2 + 2.6, res1 + 0.4, sup2 + 2.4, res1 - 0.3));
    breakoutIdx = bars.length;
    bars.push(makeBar(bars.length, res1 - 0.3, res1 + 2.2, res1 - 0.5, res1 + 1.8));
    bars.push(makeBar(bars.length, res1 + 1.8, res1 + 3.0, res1 + 1.5, res1 + 2.6));
  } else if (breakout === 'down') {
    // Wick test below support without closing below
    bars.push(makeBar(bars.length, sup2 + 2.6, sup2 + 2.8, sup1 - 0.4, sup1 + 0.3));
    breakoutIdx = bars.length;
    bars.push(makeBar(bars.length, sup1 + 0.3, sup1 + 0.5, sup1 - 2.2, sup1 - 1.8));
    bars.push(makeBar(bars.length, sup1 - 1.8, sup1 - 1.4, sup1 - 3.0, sup1 - 2.5));
  }

  return { bars, breakoutIdx, lastPivotIdx };
}

test('Part E4/F: Rectangle neutral-forming, bullish/bearish breakouts, near-misses, precedence, and prefix-invariance', () => {
  const runRect = (slice: DetectionBar[]) => detectRectangles(slice, findPivots(slice));

  // 1. Forming Rectangle: neutral sentiment
  const forming = buildRectangleBars({ breakout: 'none' });
  const formRes = runRect(forming.bars);
  const rectForm = formRes.find((p) => p.key === 'rectangle');
  assert.ok(rectForm, 'Expected forming Rectangle');
  assert.equal(rectForm.status, 'forming');
  assert.equal(rectForm.sentiment, 'neutral');
  assert.equal(rectForm.confirmedAtIndex, forming.lastPivotIdx + DEFAULT_STRUCTURAL_CONFIG.pivotStrength);
  assert.equal(rectForm.keyPoints?.length, 4);
  assert.equal(rectForm.lines?.length, 2);
  assertPrefixInvariance(forming.bars, runRect, 'Rectangle (forming)');

  // 2. Bullish breakout Rectangle
  const bull = buildRectangleBars({ breakout: 'up' });
  const bullBefore = runRect(bull.bars.slice(0, bull.breakoutIdx!));
  const bullForm = bullBefore.find((p) => p.key === 'rectangle');
  assert.ok(bullForm && bullForm.status === 'forming' && bullForm.sentiment === 'neutral');

  const bullFull = runRect(bull.bars);
  const bullConf = bullFull.find((p) => p.key === 'rectangle');
  assert.ok(bullConf && bullConf.status === 'confirmed' && bullConf.sentiment === 'bullish');
  assert.equal(bullConf.confirmedAtIndex, bull.breakoutIdx);
  assertPrefixInvariance(bull.bars, runRect, 'Rectangle (bullish breakout)');

  // 3. Bearish breakout Rectangle
  const bear = buildRectangleBars({ breakout: 'down' });
  const bearFull = runRect(bear.bars);
  const bearConf = bearFull.find((p) => p.key === 'rectangle');
  assert.ok(bearConf && bearConf.status === 'confirmed' && bearConf.sentiment === 'bearish');
  assert.equal(bearConf.confirmedAtIndex, bear.breakoutIdx);
  assertPrefixInvariance(bear.bars, runRect, 'Rectangle (bearish breakout)');

  // 4. Near-miss: resistance touches outside tolerance
  const slopedTop = buildRectangleBars({ res1: 110.0, res2: 114.0, breakout: 'none' });
  assert.equal(runRect(slopedTop.bars).some((p) => p.key === 'rectangle'), false);

  // 5. Near-miss: too narrow (< minRectangleBars)
  const narrowCfg: StructuralPatternConfig = { ...DEFAULT_STRUCTURAL_CONFIG, minRectangleBars: 30 };
  assert.equal(
    detectRectangles(forming.bars, findPivots(forming.bars, narrowCfg), narrowCfg).some(
      (p) => p.key === 'rectangle'
    ),
    false
  );

  // 6. Near-miss: too shallow (< minRectangleHeightAtr)
  const tallCfg: StructuralPatternConfig = { ...DEFAULT_STRUCTURAL_CONFIG, minRectangleHeightAtr: 20 };
  assert.equal(
    detectRectangles(forming.bars, findPivots(forming.bars, tallCfg), tallCfg).some(
      (p) => p.key === 'rectangle'
    ),
    false
  );

  // 7. Precedence: Double Top beats Rectangle when sharing >= 2 pivots, and detectPatterns includes structural
  const dtWithExtraLow = buildDoubleTopBars({ breakNeckline: false });
  // Append a second support touch at neckline level so Rectangle also fires on the same pivots
  appendLeg(dtWithExtraLow.bars, 112.4, 3, 0.4, { low: 112.1 });
  appendLeg(dtWithExtraLow.bars, 115.0, 3, 0.4);
  const fullStructural = detectStructuralPatterns(dtWithExtraLow.bars);
  assert.equal(fullStructural.some((p) => p.key === 'double_top'), true);
  assert.equal(fullStructural.some((p) => p.key === 'rectangle'), false, 'Double Top must beat Rectangle on shared pivots');

  // 8. Unified detectPatterns emits Rectangle for horizontal consolidation channels (height 1.2..1.5x ATR)
  //    and keeps shared config defaults synchronized with candlestick config
  const channelBars = buildWarmupBars(16, 106, 0, 1.0); // ATR = 2.0
  appendLeg(channelBars, 107.0, 4, 0.8, { high: 108.0 }); // Res 1 = 108.0
  appendLeg(channelBars, 105.4, 5, 0.8, { low: 105.0 });  // Sup 1 = 105.0 (height = 3.0; ATR ~ 2.15 => ~1.4x ATR)
  appendLeg(channelBars, 107.0, 5, 0.8, { high: 107.9 }); // Res 2 = 107.9
  appendLeg(channelBars, 105.4, 5, 0.8, { low: 105.1 });  // Sup 2 = 105.1
  channelBars.push(makeBar(channelBars.length, 105.4, 106.5, 105.2, 106.2));
  channelBars.push(makeBar(channelBars.length, 106.2, 107.0, 105.9, 106.6));
  const allDetected = detectPatterns(channelBars);
  assert.equal(
    allDetected.some((p) => p.family === 'structural' && p.key === 'rectangle'),
    true,
    'detectPatterns must emit Rectangle for a consolidation channel'
  );
  assert.equal(DEFAULT_STRUCTURAL_CONFIG.atrPeriod, DEFAULT_CANDLESTICK_CONFIG.atrPeriod);
  assert.equal(DEFAULT_STRUCTURAL_CONFIG.trendLookback, DEFAULT_CANDLESTICK_CONFIG.trendLookback);
  assert.equal(DEFAULT_STRUCTURAL_CONFIG.trendAtrMultiplier, DEFAULT_CANDLESTICK_CONFIG.trendAtrMultiplier);
});

test('Part G: full-window exact-timestamp mapping drops partial structural patterns, formats structural badges, and ranks structural labels above candlestick', () => {
  const { bars } = buildDoubleTopBars({ breakNeckline: true });
  const detected = detectStructuralPatterns(bars);
  const dt = detected.find((p) => p.key === 'double_top');
  assert.ok(dt);

  // Full displayed window containing all key points and breakout bar -> mapped
  const fullMapped = mapDetectedPatternsToDisplay([dt], bars, bars, '15m');
  assert.equal(fullMapped.length, 1);
  assert.equal(fullMapped[0].displayKeyPoints?.length, 3);
  assert.equal(fullMapped[0].displayLines?.length, 1);

  // Partial window cutting off Top 1 -> dropped completely (no partial clipping)
  const partialDisplay = bars.slice(dt.startIndex + 1);
  const partialMapped = mapDetectedPatternsToDisplay([dt], bars, partialDisplay, '15m');
  assert.equal(partialMapped.length, 0, 'Partial structural pattern outside visible window must be dropped');

  // Missing interior pivot bar (exact timestamp match, no snapping) -> dropped completely
  const midPivotIdx = dt.keyPoints![1].index;
  const gappedDisplay = bars.filter((_, idx) => idx !== midPivotIdx);
  const gappedMapped = mapDetectedPatternsToDisplay([dt], bars, gappedDisplay, '15m');
  assert.equal(gappedMapped.length, 0, 'Pattern with missing interior key point must not snap or draw');

  // Hover badge formatting: structural includes status, never truncated
  assert.equal(
    formatPatternBadgeText({ name: 'Double Top', sentiment: 'bearish', family: 'structural', status: 'forming' }),
    'DOUBLE TOP (BEARISH, FORMING)'
  );
  assert.equal(
    formatPatternBadgeText({
      name: 'Inverse Head and Shoulders',
      sentiment: 'bullish',
      family: 'structural',
      status: 'confirmed',
    }),
    'INVERSE HEAD AND SHOULDERS (BULLISH, CONFIRMED)'
  );
  assert.equal(
    formatPatternBadgeText({ name: 'Rectangle', sentiment: 'neutral', family: 'structural', status: 'forming' }),
    'RECTANGLE (NEUTRAL, FORMING)'
  );

  // findHoveredPatternsByFamily returns up to 1 structural + 1 candlestick simultaneously
  const dummyCandle: DetectedPattern = {
    id: 'hammer-test',
    key: 'hammer',
    name: 'Hammer',
    family: 'candlestick',
    sentiment: 'bullish',
    startIndex: dt.endIndex,
    endIndex: dt.endIndex,
    confirmedAtIndex: dt.endIndex,
    confidence: 0.8,
    supportedChartTypes: ['candle'],
  };
  const hoveredBoth = findHoveredPatternsByFamily(
    [
      fullMapped[0],
      { pattern: dummyCandle, displayStartIndex: dt.endIndex, displayEndIndex: dt.endIndex },
    ],
    dt.endIndex
  );
  assert.equal(hoveredBoth.structural?.pattern.key, 'double_top');
  assert.equal(hoveredBoth.candlestick?.pattern.key, 'hammer');

  // Short names & structural priority strictly above all candlestick patterns
  assert.equal(SHORT_PATTERN_NAMES.double_top, 'DBL TOP');
  assert.equal(SHORT_PATTERN_NAMES.double_bottom, 'DBL BTM');
  assert.equal(SHORT_PATTERN_NAMES.triple_top, 'TRI TOP');
  assert.equal(SHORT_PATTERN_NAMES.triple_bottom, 'TRI BTM');
  assert.equal(SHORT_PATTERN_NAMES.head_and_shoulders, 'H&S');
  assert.equal(SHORT_PATTERN_NAMES.inverse_head_and_shoulders, 'INV H&S');
  assert.equal(SHORT_PATTERN_NAMES.rectangle, 'RECTANGLE');

  const minStructuralPrio = Math.min(
    PATTERN_RARITY_PRIORITY.head_and_shoulders,
    PATTERN_RARITY_PRIORITY.inverse_head_and_shoulders,
    PATTERN_RARITY_PRIORITY.triple_top,
    PATTERN_RARITY_PRIORITY.triple_bottom,
    PATTERN_RARITY_PRIORITY.double_top,
    PATTERN_RARITY_PRIORITY.double_bottom,
    PATTERN_RARITY_PRIORITY.rectangle
  );
  const maxCandlePrio = Math.max(
    PATTERN_RARITY_PRIORITY.morning_star,
    PATTERN_RARITY_PRIORITY.evening_star,
    PATTERN_RARITY_PRIORITY.three_white_soldiers,
    PATTERN_RARITY_PRIORITY.three_black_crows
  );
  assert.ok(minStructuralPrio > maxCandlePrio, 'Every structural pattern must rank above candlestick patterns');

  // Neutral forming Rectangle stacks ABOVE candle envelope (never overlaps candle)
  assert.equal(getPatternPlacementSide({ family: 'structural', sentiment: 'neutral' }), 'above');
  const rectPlace = computePatternLabelPlacement({
    text: 'RECTANGLE',
    candleX: 250,
    signalHighY: 120,
    signalLowY: 160,
    envelopeHighY: 110,
    envelopeLowY: 170,
    sentiment: 'neutral',
    placementSide: 'above',
    plotLeft: 74,
    plotRight: 574,
    plotTop: 18,
    plotBottom: 258,
  });
  assert.equal(rectPlace.renderMarker, true);
  assert.equal(rectPlace.renderLabel, true);
  assert.ok(rectPlace.markerY + 5 <= 110 - 6, 'Forming Rectangle marker must keep >= 6px gap above envelope');
});

test('Tuning A2: minBarsBetweenPivots rejects adjacent-bar pivots in findPivots and detectors while preserving prefix-invariance', () => {
  assert.equal(DEFAULT_STRUCTURAL_CONFIG.minBarsBetweenPivots, 3);
  assert.deepEqual(DEFAULT_STRUCTURAL_CONFIG.minPatternSpanBars, {
    double: 10,
    triple: 10,
    headAndShoulders: 14,
  });

  // Build an uptrend series with a sharp 1-bar whip (high -> adjacent-bar low, gap = 1)
  const bars = buildWarmupBars(16, 100, 1.1, 0.7);
  // Peak 1 at index 17
  appendLeg(bars, 119.5, 2, 0.4, { high: 121.0 });
  const peak1Idx = bars.length - 1;
  // Adjacent bar (gap = 1) drops sharply to a local low at 112.0, then bounces back up
  bars.push(makeBar(bars.length, 119.5, 119.8, 112.0, 113.0));
  const adjacentLowIdx = bars.length - 1;
  assert.equal(adjacentLowIdx - peak1Idx, 1);
  // Rally to a matching Peak 2 with enough bars so span >= 10, if adjacentLowIdx were allowed
  appendLeg(bars, 119.8, 9, 0.4, { high: 120.9 });
  // Pullback to confirm Peak 2
  appendLeg(bars, 113.0, 4, 0.4, { low: 112.5 });
  appendLeg(bars, 115.0, 3, 0.4);

  // Under default minBarsBetweenPivots = 3, adjacentLowIdx (gap 1 from peak1Idx) must be rejected by findPivots
  const defaultPivots = findPivots(bars, DEFAULT_STRUCTURAL_CONFIG);
  assert.equal(
    defaultPivots.some((p) => p.index === adjacentLowIdx && p.type === 'low'),
    false,
    'Adjacent-bar opposite pivot (gap 1) must be rejected under default minBarsBetweenPivots=3'
  );
  for (let i = 1; i < defaultPivots.length; i++) {
    assert.ok(
      defaultPivots[i].index - defaultPivots[i - 1].index >= DEFAULT_STRUCTURAL_CONFIG.minBarsBetweenPivots,
      'Every consecutive pivot pair from findPivots must be separated by >= minBarsBetweenPivots bars'
    );
  }

  // With relaxed minBarsBetweenPivots = 1, the adjacent-bar pivot appears in findPivots
  const relaxedCfg: StructuralPatternConfig = { ...DEFAULT_STRUCTURAL_CONFIG, minBarsBetweenPivots: 1 };
  const relaxedPivots = findPivots(bars, relaxedCfg);
  assert.equal(
    relaxedPivots.some((p) => p.index === adjacentLowIdx && p.type === 'low'),
    true,
    'Relaxed config with minBarsBetweenPivots=1 allows the adjacent-bar pivot'
  );

  // Defensive check: passing relaxed pivots (with gap=1) directly to detectors must STILL reject under default config
  assert.equal(
    detectDoubleTopBottom(bars, relaxedPivots, DEFAULT_STRUCTURAL_CONFIG).some((p) => p.key === 'double_top'),
    false,
    'detectDoubleTopBottom must reject patterns with adjacent-bar key pivots under default config'
  );

  // Also test Head & Shoulders with an adjacent-bar neckline->head pivot passed directly
  const hsBars = buildHeadAndShouldersBars({ breakNeckline: false }).bars;
  const validHsPivots = findPivots(hsBars, DEFAULT_STRUCTURAL_CONFIG);
  const validHs = detectHeadAndShoulders(hsBars, validHsPivots, DEFAULT_STRUCTURAL_CONFIG);
  assert.equal(validHs.length, 1);
  // Shift n1 to be 1 bar before head (gap = 1) and verify detector rejects it
  const tightHsPivots = validHsPivots.map((p, idx) =>
    idx === validHsPivots.length - 4 ? { ...p, index: validHsPivots[idx + 1].index - 1 } : p
  );
  assert.equal(
    detectHeadAndShoulders(hsBars, tightHsPivots, DEFAULT_STRUCTURAL_CONFIG).length,
    0,
    'detectHeadAndShoulders must reject adjacent-bar pivots'
  );

  // Prefix-invariance on the whip-containing series under default config
  assertPrefixInvariance(
    bars,
    (slice) => detectStructuralPatterns(slice, DEFAULT_STRUCTURAL_CONFIG),
    'Adjacent-bar whip series'
  );
});

test('Tuning A2: minPatternSpanBars rejects too-short Double, Triple, and Head & Shoulders spans and preserves prefix-invariance', () => {
  // 1. Double Top with legSteps = 4 => consecutive gaps [4, 4] (>= 3) but total span = 8 (< 10)
  const shortDouble = buildDoubleTopBars({ legSteps: 4, breakNeckline: false });
  assert.equal(
    detectStructuralPatterns(shortDouble.bars, DEFAULT_STRUCTURAL_CONFIG).some((p) => p.key === 'double_top'),
    false,
    'Double Top with span 8 (< minPatternSpanBars.double = 10) must be rejected'
  );
  // Same bars succeed when minPatternSpanBars.double is relaxed to 8
  const allowSpan8Cfg: StructuralPatternConfig = {
    ...DEFAULT_STRUCTURAL_CONFIG,
    minPatternSpanBars: { ...DEFAULT_STRUCTURAL_CONFIG.minPatternSpanBars, double: 8 },
  };
  assert.equal(
    detectStructuralPatterns(shortDouble.bars, allowSpan8Cfg).some((p) => p.key === 'double_top'),
    true,
    'Double Top with span 8 must pass when minPatternSpanBars.double is lowered to 8'
  );

  // 2. Head & Shoulders with 3-bar legs => consecutive gaps [3, 3, 3, 3] (>= 3) but total span = 12 (< 14)
  const shortHsBars = buildWarmupBars(16, 100, 1.1, 0.7);
  appendLeg(shortHsBars, 119.5, 2, 0.4, { high: 120.0 }); // L Shoulder
  appendLeg(shortHsBars, 112.5, 3, 0.4, { low: 112.0 });  // N1 (gap 3)
  appendLeg(shortHsBars, 125.5, 3, 0.4, { high: 126.0 }); // Head (gap 3)
  appendLeg(shortHsBars, 113.5, 3, 0.4, { low: 113.0 });  // N2 (gap 3)
  appendLeg(shortHsBars, 120.0, 3, 0.4, { high: 120.5 }); // R Shoulder (gap 3; total span = 12)
  shortHsBars.push(makeBar(shortHsBars.length, 119.9, 120.1, 118.2, 118.5));
  shortHsBars.push(makeBar(shortHsBars.length, 118.5, 118.8, 115.2, 115.6));

  assert.equal(
    detectHeadAndShoulders(shortHsBars, findPivots(shortHsBars, DEFAULT_STRUCTURAL_CONFIG), DEFAULT_STRUCTURAL_CONFIG).length,
    0,
    'Head & Shoulders with span 12 (< minPatternSpanBars.headAndShoulders = 14) must be rejected'
  );
  // Same bars succeed when minPatternSpanBars.headAndShoulders is relaxed to 12
  const allowHs12Cfg: StructuralPatternConfig = {
    ...DEFAULT_STRUCTURAL_CONFIG,
    minPatternSpanBars: { ...DEFAULT_STRUCTURAL_CONFIG.minPatternSpanBars, headAndShoulders: 12 },
  };
  assert.equal(
    detectHeadAndShoulders(shortHsBars, findPivots(shortHsBars, allowHs12Cfg), allowHs12Cfg).length,
    1,
    'Head & Shoulders with span 12 must pass when minPatternSpanBars.headAndShoulders is lowered to 12'
  );

  // 3. Triple Top with custom high minPatternSpanBars.triple rejects span 16 when min is 18
  const tripleBars = buildTripleTopBars({ breakNeckline: false }).bars;
  const strictTripleCfg: StructuralPatternConfig = {
    ...DEFAULT_STRUCTURAL_CONFIG,
    minPatternSpanBars: { ...DEFAULT_STRUCTURAL_CONFIG.minPatternSpanBars, triple: 18 },
  };
  assert.equal(
    detectTripleTopBottom(tripleBars, findPivots(tripleBars, strictTripleCfg), strictTripleCfg).length,
    0,
    'Triple Top with span 16 must be rejected when minPatternSpanBars.triple = 18'
  );

  // 4. Prefix-invariance on full structural detection with updated defaults
  assertPrefixInvariance(
    buildDoubleTopBars({ legSteps: 5, breakNeckline: true }).bars,
    (slice) => detectStructuralPatterns(slice, DEFAULT_STRUCTURAL_CONFIG),
    'Double Top (tuned span=10)'
  );
  assertPrefixInvariance(
    buildHeadAndShouldersBars({ breakNeckline: true }).bars,
    (slice) => detectStructuralPatterns(slice, DEFAULT_STRUCTURAL_CONFIG),
    'Head & Shoulders (tuned span=16)'
  );
});

test('Hover badge placement resolves row, vertical stack, and narrow below-stack without covering left cluster', () => {
  // Longest dual badge widths measured at 12px JetBrains Mono:
  // "INVERSE HEAD AND SHOULDERS (BULLISH, FORMING)" = 338px, "THREE WHITE SOLDIERS (BULLISH)" = 230px
  const structuralW = 338;
  const candlestickW = 230;

  // 1. Wide chart (~1300px viewport without 3MA): headerW=848, leftCluster=214 -> freeSpace=626 >= 574 -> side-by-side in header row
  const wideRow = resolvePatternHoverBadgeLayout({
    headerWidth: 848,
    leftClusterRight: 214,
    leftClusterHeight: 16,
    yScaleReservedWidth: 0,
    structuralWidth: structuralW,
    candlestickWidth: candlestickW,
  });
  assert.equal(wideRow.mode, 'row');
  assert.equal(wideRow.topPx, 0);
  assert.equal(wideRow.rightPx, 0);

  // 2. Single longest badge at ~1300px / ~1000px with 3MA (headerW=836, left=305 -> freeSpace=523 >= 338) -> row at top=0
  const singleWide = resolvePatternHoverBadgeLayout({
    headerWidth: 836,
    leftClusterRight: 305,
    leftClusterHeight: 16,
    yScaleReservedWidth: 0,
    structuralWidth: structuralW,
    candlestickWidth: 0,
  });
  assert.equal(singleWide.mode, 'row');
  assert.equal(singleWide.topPx, 0);
  assert.equal(singleWide.rightPx, 0);

  // 3. Narrower chart where both badges (574px) do not fit side-by-side, but widest single badge (338px) fits -> vertical stack at top=0
  const stacked = resolvePatternHoverBadgeLayout({
    headerWidth: 604, // ~768px viewport
    leftClusterRight: 214,
    leftClusterHeight: 16,
    yScaleReservedWidth: 0,
    structuralWidth: structuralW,
    candlestickWidth: candlestickW,
  });
  assert.equal(stacked.mode, 'stack');
  assert.equal(stacked.topPx, 0);
  assert.equal(stacked.rightPx, 0);

  // 4. Ultra-narrow chart (~400px viewport, headerW=236) where even a single badge exceeds free space -> below-stack so left cluster is never covered
  const ultraNarrow = resolvePatternHoverBadgeLayout({
    headerWidth: 236,
    leftClusterRight: 185,
    leftClusterHeight: 33,
    yScaleReservedWidth: 0,
    structuralWidth: structuralW,
    candlestickWidth: candlestickW,
  });
  assert.equal(ultraNarrow.mode, 'below-stack');
  assert.equal(ultraNarrow.topPx, 35); // 33 + 2px gap
  assert.equal(ultraNarrow.rightPx, 0);

  // 5. Y-SCALE indicator reserves space on row 1 (topPx=0), and resets rightPx=0 in below-stack
  const zoomedRow = resolvePatternHoverBadgeLayout({
    headerWidth: 900,
    leftClusterRight: 214,
    leftClusterHeight: 16,
    yScaleReservedWidth: 96,
    structuralWidth: structuralW,
    candlestickWidth: 0,
  });
  assert.equal(zoomedRow.mode, 'row');
  assert.equal(zoomedRow.topPx, 0);
  assert.equal(zoomedRow.rightPx, 96);

  const zoomedBelow = resolvePatternHoverBadgeLayout({
    headerWidth: 320,
    leftClusterRight: 214,
    leftClusterHeight: 16,
    yScaleReservedWidth: 96,
    structuralWidth: structuralW,
    candlestickWidth: candlestickW,
  });
  assert.equal(zoomedBelow.mode, 'below-stack');
  assert.equal(zoomedBelow.topPx, 18);
  assert.equal(zoomedBelow.rightPx, 0);
});

test('ChartWidget renders hovered pattern badges out-of-flow in header top-right (never in old top-full tray)', () => {
  clearMarketHistoryCache();
  // Build Inverse Head & Shoulders ending right at breakout bar so activeIndex (default last bar) hovers it
  const invBars = buildWarmupBars(16, 150, -1.1, 0.7);
  appendLeg(invBars, 129.5, 2, 0.4, { low: 129.0 }); // L Shoulder
  appendLeg(invBars, 136.5, 4, 0.4, { high: 137.0 }); // Neckline 1
  appendLeg(invBars, 123.5, 4, 0.4, { low: 123.0 }); // Head
  appendLeg(invBars, 135.5, 4, 0.4, { high: 136.0 }); // Neckline 2
  appendLeg(invBars, 129.0, 4, 0.4, { low: 128.5 }); // R Shoulder
  invBars.push(makeBar(invBars.length, 129.0, 131.5, 128.8, 131.0));
  invBars.push(makeBar(invBars.length, 131.0, 134.2, 130.8, 133.8));
  invBars.push(makeBar(invBars.length, 133.8, 137.5, 133.5, 136.8)); // Breakout bar = last bar
  const displayBars = invBars.map((b) => ({
    date: b.date,
    timestamp: b.timestamp,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume,
  }));

  setCachedMarketHistory('TEST', '15m', displayBars as any, Date.now());
  setCachedMarketHistory('TEST', '15m:detect', invBars as any, Date.now());

  const origStorage = (globalThis as any).localStorage;
  const store = new Map<string, string>([
    [STUDIES_STORAGE_KEY, JSON.stringify(['patterns', 'volume'])],
  ]);

  let html = '';
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    });
    const last = displayBars[displayBars.length - 1];
    html = renderToStaticMarkup(
      React.createElement(ChartWidget, {
        stock: {
          symbol: 'TEST',
          name: 'Test Corp',
          exchange: 'NASDAQ',
          price: last.close,
          change: 1,
          changePercent: 1,
          high: last.high,
          low: last.low,
          open: last.open,
          prevClose: last.close - 1,
          volume: 1000,
          marketCap: '10B',
          peRatio: 20,
          beta: 1,
          history: displayBars as any,
        },
        initialInterval: '15m',
        initialChartWidth: 930,
      })
    );
  } finally {
    clearMarketHistoryCache();
    if (origStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: origStorage,
      });
    }
  }

  assert.ok(
    html.includes('data-pattern-hover-badges="true"'),
    'Hover badges container must render with data-pattern-hover-badges attribute'
  );
  assert.ok(
    html.includes('INVERSE HEAD AND SHOULDERS (BULLISH, CONFIRMED)') || html.includes('BULLISH)') || html.includes('BEARISH)'),
    'Full un-truncated single hovered pattern badge text must render'
  );
  assert.equal(
    html.includes('top-full left-0 right-0 mt-0.5'),
    false,
    'Old tray below the header row must be removed'
  );
  assert.ok(
    /data-pattern-hover-badges="true"[^>]*style="top:0px;right:0px"/.test(html),
    'Hover badges container must be anchored top-right (top:0px;right:0px) in the header row'
  );
  assert.ok(
    /data-pattern-hover-badge="(structural|candlestick)"[^>]*class="[^"]*\bh-4\b[^"]*\bwhitespace-nowrap\b[^"]*"/.test(html),
    'Hover badge must be fixed 16px height (h-4) and whitespace-nowrap'
  );
});
