import test from 'node:test';
import assert from 'node:assert/strict';
import type { DetectionBar } from '../src/utils/detectionSeries';
import {
  detect2BReversals,
  detectBullBearTraps,
  detectIslandReversals,
  TRAP_SENSITIVITY_CONFIG,
} from '../src/utils/trapPatterns';
import {
  DEFAULT_STRUCTURAL_CONFIG,
  detectStructuralPatterns,
  findPivots,
} from '../src/utils/structuralPatterns';
import { resolveHoveredPattern, type DetectedPattern } from '../src/utils/patternDetection';
import {
  computePatternLabelPlacement,
  sortPatternsForLabelPlacement,
} from '../src/components/PatternOverlayLayer';

function makeBar(
  index: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume = 1000
): DetectionBar {
  const baseTs = Date.UTC(2025, 0, 1);
  const ts = baseTs + index * 86_400_000;
  return {
    date: new Date(ts).toISOString().slice(0, 10),
    timestamp: ts,
    open,
    high,
    low,
    close,
    volume,
  };
}

/**
 * Builds a clean warmup + swing high pivot at index 20 (price 110) followed by
 * a pullback so findPivots confirms the swing high.
 */
function buildSwingHighFixture(): DetectionBar[] {
  const bars: DetectionBar[] = [];
  // Warmup 0..15 around 100 with ATR ~ 2
  for (let i = 0; i < 16; i++) {
    const base = 100 + (i % 2 === 0 ? 0.5 : -0.5);
    bars.push(makeBar(i, base - 0.5, base + 1.0, base - 1.0, base + 0.5));
  }
  // Rally to swing high at index 20 (high = 110)
  bars.push(makeBar(16, 101, 103, 100.5, 102.5));
  bars.push(makeBar(17, 102.5, 105, 102, 104.5));
  bars.push(makeBar(18, 104.5, 107, 104, 106.5));
  bars.push(makeBar(19, 106.5, 109, 106, 108.5));
  bars.push(makeBar(20, 108.5, 110, 108, 109.0)); // Pivot High = 110
  // Pullback 21..26 to confirm pivot at 20 + strength(3) = 23
  bars.push(makeBar(21, 108.5, 109, 107, 107.5));
  bars.push(makeBar(22, 107.5, 108, 105.5, 106.0));
  bars.push(makeBar(23, 106.0, 107, 104.5, 105.0));
  bars.push(makeBar(24, 105.0, 106.5, 104, 106.0));
  bars.push(makeBar(25, 106.0, 108, 105.5, 107.5));
  bars.push(makeBar(26, 107.5, 109.5, 107, 109.0));
  return bars;
}

/**
 * Mirror fixture: swing low pivot at index 20 (low = 90).
 */
function buildSwingLowFixture(): DetectionBar[] {
  const bars: DetectionBar[] = [];
  for (let i = 0; i < 16; i++) {
    const base = 100 + (i % 2 === 0 ? 0.5 : -0.5);
    bars.push(makeBar(i, base + 0.5, base + 1.0, base - 1.0, base - 0.5));
  }
  bars.push(makeBar(16, 99, 99.5, 97, 97.5));
  bars.push(makeBar(17, 97.5, 98, 95, 95.5));
  bars.push(makeBar(18, 95.5, 96, 93, 93.5));
  bars.push(makeBar(19, 93.5, 94, 91, 91.5));
  bars.push(makeBar(20, 91.5, 92, 90, 91.0)); // Pivot Low = 90
  bars.push(makeBar(21, 91.5, 93, 91, 92.5));
  bars.push(makeBar(22, 92.5, 94.5, 92, 94.0));
  bars.push(makeBar(23, 94.0, 95.5, 93, 95.0));
  bars.push(makeBar(24, 95.0, 96, 93.5, 94.0));
  bars.push(makeBar(25, 94.0, 94.5, 92, 92.5));
  bars.push(makeBar(26, 92.5, 93, 90.5, 91.0));
  return bars;
}

test('2B Reversal: positive 2B top, mirror 2B bottom, and near-miss negatives', () => {
  // Positive 2B Top: poke above 110 (high 110.8) then close back below 110
  const topBars = buildSwingHighFixture();
  topBars.push(makeBar(27, 109.0, 110.8, 108.8, 109.5)); // Poke + immediate reclaim on same bar
  const topPivots = findPivots(topBars, DEFAULT_STRUCTURAL_CONFIG);
  const topRes = detect2BReversals(topBars, topPivots, DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  const twoBTop = topRes.find((p) => p.key === 'two_b_top');
  assert.ok(twoBTop, 'Expected 2B TOP to be detected');
  assert.strictEqual(twoBTop.sentiment, 'bearish');
  assert.strictEqual(twoBTop.status, 'confirmed');
  assert.strictEqual(twoBTop.endIndex, 27);

  // Mirror: 2B Bottom
  const botBars = buildSwingLowFixture();
  botBars.push(makeBar(27, 91.0, 91.2, 89.2, 90.5));
  const botPivots = findPivots(botBars, DEFAULT_STRUCTURAL_CONFIG);
  const botRes = detect2BReversals(botBars, botPivots, DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  const twoBBot = botRes.find((p) => p.key === 'two_b_bottom');
  assert.ok(twoBBot, 'Expected 2B BOTTOM to be detected');
  assert.strictEqual(twoBBot.sentiment, 'bullish');
  assert.strictEqual(twoBBot.status, 'confirmed');

  // Near-miss: poke too large (> maxPenetrationAtr * ATR)
  const tooLargeBars = buildSwingHighFixture();
  tooLargeBars.push(makeBar(27, 109.5, 115.0, 109.0, 114.0));
  tooLargeBars.push(makeBar(28, 114.0, 114.5, 108.0, 108.5));
  const tooLargePivots = findPivots(tooLargeBars, DEFAULT_STRUCTURAL_CONFIG);
  const tooLargeRes = detect2BReversals(tooLargeBars, tooLargePivots, DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  assert.strictEqual(tooLargeRes.filter((p) => p.key === 'two_b_top').length, 0, 'Poke too large should not fire 2B');

  // Near-miss: reclaim too slow (> twoBMaxReclaimBars = 3)
  const tooSlowBars = buildSwingHighFixture();
  tooSlowBars.push(makeBar(27, 109.0, 110.6, 108.8, 110.2));
  tooSlowBars.push(makeBar(28, 110.2, 110.7, 109.8, 110.3));
  tooSlowBars.push(makeBar(29, 110.3, 110.6, 109.9, 110.2));
  tooSlowBars.push(makeBar(30, 110.2, 110.5, 109.8, 110.1));
  tooSlowBars.push(makeBar(31, 110.1, 110.2, 108.5, 108.8)); // 4 bars later -> too slow for MED (3)
  const tooSlowPivots = findPivots(tooSlowBars, DEFAULT_STRUCTURAL_CONFIG);
  const tooSlowRes = detect2BReversals(tooSlowBars, tooSlowPivots, DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  assert.strictEqual(tooSlowRes.filter((p) => p.key === 'two_b_top').length, 0, 'Reclaim too slow should not fire 2B');
});

test('Bull Trap & Bear Trap: positive, mirror, near-miss, and precedence over 2B', () => {
  // Positive Bull Trap: breakout close above 110, then close back below 110
  const bullTrapBars = buildSwingHighFixture();
  bullTrapBars.push(makeBar(27, 109.0, 111.2, 108.8, 110.9)); // Breakout close above 110
  bullTrapBars.push(makeBar(28, 110.8, 111.0, 108.5, 108.9)); // Failure close below 110
  const pivots = findPivots(bullTrapBars, DEFAULT_STRUCTURAL_CONFIG);
  const traps = detectBullBearTraps(bullTrapBars, pivots, DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  const bullTrap = traps.find((p) => p.key === 'bull_trap');
  assert.ok(bullTrap, 'Expected BULL TRAP to be detected');
  assert.strictEqual(bullTrap.sentiment, 'bearish');
  assert.strictEqual(bullTrap.status, 'confirmed');

  // Deduplication: detectStructuralPatterns should prefer bull_trap over two_b_top on the same pivot/reclaim
  const combined = detectStructuralPatterns(bullTrapBars, DEFAULT_STRUCTURAL_CONFIG, { interval: '3M' });
  assert.ok(combined.some((p) => p.key === 'bull_trap'), 'Combined should include bull_trap');

  // Mirror: Bear Trap
  const bearTrapBars = buildSwingLowFixture();
  bearTrapBars.push(makeBar(27, 91.0, 91.2, 88.8, 89.1)); // Breakdown close below 90
  bearTrapBars.push(makeBar(28, 89.2, 91.5, 89.0, 91.2)); // Reclaim close above 90
  const botPivots = findPivots(bearTrapBars, DEFAULT_STRUCTURAL_CONFIG);
  const botTraps = detectBullBearTraps(bearTrapBars, botPivots, DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  const bearTrap = botTraps.find((p) => p.key === 'bear_trap');
  assert.ok(bearTrap, 'Expected BEAR TRAP to be detected');
  assert.strictEqual(bearTrap.sentiment, 'bullish');

  // Near-miss: breakout close too shallow (< trapMinBreakoutAtr * ATR)
  const shallowBars = buildSwingHighFixture();
  shallowBars.push(makeBar(27, 109.0, 110.2, 108.8, 110.05)); // 0.05 above 110, < 0.15 * ATR(~2.0)
  shallowBars.push(makeBar(28, 110.0, 110.1, 108.5, 108.8));
  const shallowPivots = findPivots(shallowBars, DEFAULT_STRUCTURAL_CONFIG);
  const shallowRes = detectBullBearTraps(shallowBars, shallowPivots, DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  assert.strictEqual(shallowRes.filter((p) => p.key === 'bull_trap').length, 0, 'Shallow close should not fire Bull Trap');
});

test('Island Reversal: positive top/bottom on daily, near-miss small gap, and silent skip on intraday', () => {
  // Build warmup 0..15 around 100
  const makeWarmup = (): DetectionBar[] => {
    const b: DetectionBar[] = [];
    for (let i = 0; i < 16; i++) {
      b.push(makeBar(i, 99.5, 101.0, 99.0, 100.5));
    }
    return b;
  };

  // Island Top: gap up at 16 (low 103 > prev high 101), 2-bar island, gap down at 18 (high 100 < island low 102.5)
  const topBars = makeWarmup();
  topBars.push(makeBar(16, 103.5, 105.0, 103.0, 104.5));
  topBars.push(makeBar(17, 104.0, 104.8, 102.5, 103.0));
  topBars.push(makeBar(18, 99.5, 100.0, 98.0, 98.5));

  const topRes = detectIslandReversals(topBars, '3M', DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  assert.strictEqual(topRes.length, 1);
  assert.strictEqual(topRes[0].key, 'island_reversal_top');
  assert.strictEqual(topRes[0].sentiment, 'bearish');

  // Intraday gating: must return [] silently on 5m, 15m, 1h, 1D, 1W
  for (const intraday of ['5m', '15m', '30m', '1h', '1D', '1W']) {
    const intraRes = detectIslandReversals(topBars, intraday, DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
    assert.strictEqual(intraRes.length, 0, `Island reversal must not fire on intraday interval ${intraday}`);
  }

  // Mirror: Island Bottom on 1Y
  const botBars = makeWarmup();
  botBars.push(makeBar(16, 97.0, 97.5, 95.5, 96.0)); // Gap down: high 97.5 < prev low 99.0
  botBars.push(makeBar(17, 96.5, 97.8, 96.0, 97.2)); // Stays below 99.0
  botBars.push(makeBar(18, 100.5, 102.0, 100.0, 101.5)); // Gap up: low 100.0 > island max high 97.8

  const botRes = detectIslandReversals(botBars, '1Y', DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  assert.strictEqual(botRes.length, 1);
  assert.strictEqual(botRes[0].key, 'island_reversal_bottom');
  assert.strictEqual(botRes[0].sentiment, 'bullish');

  // Near-miss: tiny gap (< minGapAtr * ATR)
  const tinyGapBars = makeWarmup();
  tinyGapBars.push(makeBar(16, 101.1, 102.0, 101.05, 101.5)); // gap = 0.05
  tinyGapBars.push(makeBar(17, 100.0, 100.9, 99.5, 100.0));
  const tinyRes = detectIslandReversals(tinyGapBars, '6M', DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  assert.strictEqual(tinyRes.length, 0, 'Tiny gap should not fire Island Reversal');

  // Near-miss: island too long (> islandMaxBars = 5 at MED)
  const longIslandBars = makeWarmup();
  for (let k = 0; k < 6; k++) {
    longIslandBars.push(makeBar(16 + k, 103.5, 104.5, 102.5, 103.8));
  }
  longIslandBars.push(makeBar(22, 99.5, 100.0, 98.0, 98.5));
  const longRes = detectIslandReversals(longIslandBars, '3M', DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  assert.strictEqual(longRes.length, 0, 'Island longer than islandMaxBars should not fire');
});

test('2B Reversal: poke too small, forming expiry/invalidation, and 2B+Trap dedup', () => {
  // Near-miss: poke too small (< twoBMinPenetrationAtr * ATR)
  const tinyPokeBars = buildSwingHighFixture();
  tinyPokeBars.push(makeBar(27, 109.0, 110.05, 108.8, 109.5)); // 0.05 < 0.10 * ATR(~2.0)
  const tinyPivots = findPivots(tinyPokeBars, DEFAULT_STRUCTURAL_CONFIG);
  const tinyRes = detect2BReversals(tinyPokeBars, tinyPivots, DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  assert.strictEqual(tinyRes.filter((p) => p.key === 'two_b_top').length, 0, 'Poke too small should not fire 2B');

  // Unconfirmed poke invalidated when price breaks out above maxPenetration
  const formingBars = buildSwingHighFixture();
  formingBars.push(makeBar(27, 109.0, 110.6, 108.8, 110.3)); // Poke without reclaim
  formingBars.push(makeBar(28, 110.3, 114.0, 110.0, 113.5)); // Exceeds maxPenetration -> invalidated
  const invPivots = findPivots(formingBars, DEFAULT_STRUCTURAL_CONFIG);
  const invRes = detect2BReversals(formingBars, invPivots, DEFAULT_STRUCTURAL_CONFIG, TRAP_SENSITIVITY_CONFIG.MED);
  assert.strictEqual(invRes.filter((p) => p.key === 'two_b_top').length, 0, 'Invalidated 2B should expire');

  // Dedup: 2B and Bull Trap on same pivot/reclaim produce one label (bull_trap)
  const overlapBars = buildSwingHighFixture();
  overlapBars.push(makeBar(27, 109.0, 111.2, 108.8, 110.9));
  overlapBars.push(makeBar(28, 110.8, 111.0, 108.5, 108.9));
  const combined = detectStructuralPatterns(overlapBars, DEFAULT_STRUCTURAL_CONFIG, { interval: '3M' });
  const atBar28 = combined.filter((p) => p.endIndex === 28 && (p.key === 'bull_trap' || p.key === 'two_b_top'));
  assert.strictEqual(atBar28.length, 1, '2B and Bull Trap on same pivot/candles should dedup to one label');
  assert.strictEqual(atBar28[0].key, 'bull_trap');
});

test('Existing structural detectors output on fixed fixture is unchanged', () => {
  const bars = buildSwingHighFixture();
  const patterns = detectStructuralPatterns(bars, DEFAULT_STRUCTURAL_CONFIG);
  assert.ok(Array.isArray(patterns));
  // No 2B, trap, or island should fire on the base swing-high fixture
  assert.strictEqual(
    patterns.filter((p) =>
      ['two_b_top', 'two_b_bottom', 'bull_trap', 'bear_trap', 'island_reversal_top', 'island_reversal_bottom'].includes(
        p.key
      )
    ).length,
    0
  );
});

test('resolveHoveredPattern: deterministic single-pattern resolution', () => {
  const mkItem = (
    id: string,
    key: string,
    family: 'candlestick' | 'structural',
    sentiment: 'bullish' | 'bearish',
    start: number,
    end: number,
    confidence = 0.8
  ) => ({
    pattern: {
      id,
      key,
      name: key.toUpperCase(),
      family,
      sentiment,
      startIndex: start,
      endIndex: end,
      confirmedAtIndex: end,
      confidence,
      supportedChartTypes: ['candle' as const],
    } satisfies DetectedPattern,
    displayStartIndex: start,
    displayEndIndex: end,
  });

  const wedge = mkItem('wedge-1', 'falling_wedge', 'structural', 'bullish', 120, 160, 0.85);
  const crows = mkItem('crows-1', 'three_black_crows', 'candlestick', 'bearish', 134, 136, 0.8);
  const twoB = mkItem('2b-1', 'two_b_bottom', 'structural', 'bullish', 125, 136, 0.75);
  const trap = mkItem('trap-1', 'bull_trap', 'structural', 'bearish', 125, 136, 0.75);

  // 1. Anchored candle pattern inside a wider opposite-bias structural pattern resolves to the candle pattern
  assert.strictEqual(resolveHoveredPattern([wedge, crows], 136)?.pattern.key, 'three_black_crows');

  // 2. Plain bar inside only a wide pattern resolves to that pattern
  assert.strictEqual(resolveHoveredPattern([wedge, crows], 145)?.pattern.key, 'falling_wedge');

  // 3. Two anchored patterns of opposite sentiment resolve by precedence deterministically
  assert.strictEqual(resolveHoveredPattern([twoB, trap], 136)?.pattern.key, 'bull_trap');

  // 4. Order-independence: reversed input array produces identical output
  assert.strictEqual(
    resolveHoveredPattern([trap, twoB, wedge], 136)?.pattern.id,
    resolveHoveredPattern([wedge, twoB, trap], 136)?.pattern.id
  );

  // 5. Equal-span opposite-sentiment patterns (real MARA 3M indices): marker bar & signal bar each resolve to their own pattern
  const maraBearTrap = mkItem('mara-bear-trap', 'bear_trap', 'structural', 'bullish', 154, 164, 0.8);
  const maraTwoBTop = mkItem('mara-2b-top', 'two_b_top', 'structural', 'bearish', 157, 167, 0.75);
  assert.strictEqual(resolveHoveredPattern([maraBearTrap, maraTwoBTop], 159)?.pattern.key, 'bear_trap');
  assert.strictEqual(resolveHoveredPattern([maraBearTrap, maraTwoBTop], 164)?.pattern.key, 'bear_trap');
  assert.strictEqual(resolveHoveredPattern([maraBearTrap, maraTwoBTop], 162)?.pattern.key, 'two_b_top');
  assert.strictEqual(resolveHoveredPattern([maraBearTrap, maraTwoBTop], 167)?.pattern.key, 'two_b_top');

  // 6. Unlabeled patterns (in visiblePatterns even if text label was dropped by collision) still resolve by hover
  const unlabeled = mkItem('unlabeled-1', 'two_b_bottom', 'structural', 'bullish', 154, 158, 0.7);
  assert.strictEqual(resolveHoveredPattern([unlabeled], 156)?.pattern.key, 'two_b_bottom');
});

test('Label placement: structural priority, vertical nudge away from marker, non-colliding pair, and 6-label cap', () => {
  const mkMapped = (
    id: string,
    key: string,
    family: 'candlestick' | 'structural',
    sentiment: 'bullish' | 'bearish',
    endIndex: number,
    confidence = 0.8
  ) => ({
    pattern: {
      id,
      key,
      name: key.toUpperCase(),
      family,
      sentiment,
      startIndex: endIndex - 2,
      endIndex,
      confirmedAtIndex: endIndex,
      confidence,
      supportedChartTypes: ['candle' as const],
    } satisfies DetectedPattern,
    displayStartIndex: endIndex - 2,
    displayEndIndex: endIndex,
  });

  // 1. Structural sorts ahead of candlestick even if candlestick has higher rarity/confidence
  const crows = mkMapped('crows', 'three_black_crows', 'candlestick', 'bearish', 50, 0.95);
  const twoB = mkMapped('twob', 'two_b_top', 'structural', 'bearish', 50, 0.65);
  const sorted = sortPatternsForLabelPlacement([crows, twoB]);
  assert.strictEqual(sorted[0].pattern.key, 'two_b_top');
  assert.strictEqual(sorted[1].pattern.key, 'three_black_crows');

  // 2. Colliding label with free vertical space is nudged away from its marker/candle instead of dropped
  const base = computePatternLabelPlacement({
    text: '2B TOP',
    sentiment: 'bearish',
    candleX: 200,
    signalHighY: 100,
    signalLowY: 120,
    plotTop: 10,
    plotBottom: 260,
    plotLeft: 20,
    plotRight: 500,
    existingLabels: [],
  });
  assert.strictEqual(base.renderLabel, true);
  const nudged = computePatternLabelPlacement({
    text: 'BEARISH',
    sentiment: 'bearish',
    candleX: 200,
    signalHighY: 100,
    signalLowY: 120,
    plotTop: 10,
    plotBottom: 260,
    plotLeft: 20,
    plotRight: 500,
    existingLabels: [{ left: 175, right: 225, top: base.y - 6, bottom: base.y + 2 }],
  });
  assert.strictEqual(nudged.renderLabel, true, 'Colliding bearish label with free space should be nudged');
  assert.ok(nudged.y < base.y, 'Bearish label nudge must move upward, away from its marker and candle');

  // 3. Non-colliding pair: both kept
  const far = computePatternLabelPlacement({
    text: 'BEAR TRAP',
    sentiment: 'bullish',
    candleX: 350,
    signalHighY: 100,
    signalLowY: 120,
    plotTop: 10,
    plotBottom: 260,
    plotLeft: 20,
    plotRight: 500,
    existingLabels: [{ left: 175, right: 225, top: base.y - 6, bottom: base.y + 2 }],
  });
  assert.strictEqual(far.renderLabel, true);

  // 4. Cap of 6 labels: structural patterns fill the cap before candlesticks
  const many = [
    mkMapped('c1', 'three_black_crows', 'candlestick', 'bearish', 10, 0.95),
    mkMapped('s1', 'two_b_top', 'structural', 'bearish', 20, 0.7),
    mkMapped('s2', 'two_b_bottom', 'structural', 'bullish', 30, 0.7),
    mkMapped('s3', 'bull_trap', 'structural', 'bearish', 40, 0.7),
    mkMapped('s4', 'bear_trap', 'structural', 'bullish', 50, 0.7),
    mkMapped('s5', 'island_reversal_top', 'structural', 'bearish', 60, 0.7),
    mkMapped('s6', 'island_reversal_bottom', 'structural', 'bullish', 70, 0.7),
  ];
  const top6 = sortPatternsForLabelPlacement(many).slice(0, 6);
  assert.strictEqual(top6.every((p) => p.pattern.family === 'structural'), true);
});
