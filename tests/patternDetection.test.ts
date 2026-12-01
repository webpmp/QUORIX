import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectCandlestickPatterns,
  detectPatterns,
  getPrecedingTrend,
  computePriorATR,
  filterVisiblePatterns,
  findHoveredPattern,
  formatPatternBadgeText,
  shouldDisplayPattern,
  DEFAULT_CANDLESTICK_CONFIG,
  type CandlestickConfig,
  type DetectedPattern,
} from '../src/utils/patternDetection';
import { computePatternLabelPlacement, PATTERN_RARITY_PRIORITY, PATTERN_SPACING } from '../src/components/PatternOverlayLayer';
import type { DetectionBar } from '../src/utils/detectionSeries';

function makeBar(
  timestamp: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume = 1000
): DetectionBar {
  return {
    date: `T${timestamp}`,
    timestamp,
    open,
    high,
    low,
    close,
    volume,
    isMarketCloseSnapshot: false,
  };
}

// Builds 15 flat warmup bars around price with small range, then appends trend bars
function makeWarmupBars(count = 15, basePrice = 100, barRange = 1): DetectionBar[] {
  const bars: DetectionBar[] = [];
  for (let i = 0; i < count; i++) {
    bars.push(
      makeBar(
        (i + 1) * 100,
        basePrice,
        basePrice + barRange / 2,
        basePrice - barRange / 2,
        basePrice + (i % 2 === 0 ? 0.1 : -0.1)
      )
    );
  }
  return bars;
}

// 5-bar downtrend where net close change exceeds 1.0x ATR
function makeDowntrend(startPrice = 120, step = 2): DetectionBar[] {
  const warmup = makeWarmupBars(15, startPrice, 1.0);
  const startTs = 1600;
  const trendBars: DetectionBar[] = [
    makeBar(startTs + 100, startPrice, startPrice + 1, startPrice - 1, startPrice - step),
    makeBar(startTs + 200, startPrice - step, startPrice - step + 1, startPrice - 2 * step - 1, startPrice - 2 * step),
    makeBar(startTs + 300, startPrice - 2 * step, startPrice - 2 * step + 1, startPrice - 3 * step - 1, startPrice - 3 * step),
    makeBar(startTs + 400, startPrice - 3 * step, startPrice - 3 * step + 1, startPrice - 4 * step - 1, startPrice - 4 * step),
    makeBar(startTs + 500, startPrice - 4 * step, startPrice - 4 * step + 1, startPrice - 5 * step - 1, startPrice - 5 * step),
  ];
  return [...warmup, ...trendBars];
}

// 5-bar uptrend where net close change exceeds 1.0x ATR
function makeUptrend(startPrice = 100, step = 2): DetectionBar[] {
  const warmup = makeWarmupBars(15, startPrice, 1.0);
  const startTs = 1600;
  const trendBars: DetectionBar[] = [
    makeBar(startTs + 100, startPrice, startPrice + step + 1, startPrice - 1, startPrice + step),
    makeBar(startTs + 200, startPrice + step, startPrice + 2 * step + 1, startPrice + step - 1, startPrice + 2 * step),
    makeBar(startTs + 300, startPrice + 2 * step, startPrice + 3 * step + 1, startPrice + 2 * step - 1, startPrice + 3 * step),
    makeBar(startTs + 400, startPrice + 3 * step, startPrice + 4 * step + 1, startPrice + 3 * step - 1, startPrice + 4 * step),
    makeBar(startTs + 500, startPrice + 4 * step, startPrice + 5 * step + 1, startPrice + 4 * step - 1, startPrice + 5 * step),
  ];
  return [...warmup, ...trendBars];
}

test('Trend detection rule: classifies downtrend, uptrend, and sideways using volatility-relative ATR', () => {
  const downBars = makeDowntrend();
  const upBars = makeUptrend();
  const sidewaysBars = makeWarmupBars(25, 100, 1.0);

  assert.equal(getPrecedingTrend(downBars, downBars.length, 5), 'downtrend');
  assert.equal(getPrecedingTrend(upBars, upBars.length, 5), 'uptrend');
  assert.equal(getPrecedingTrend(sidewaysBars, sidewaysBars.length, 5), 'sideways');
});

test('Trend context: same absolute move qualifies on a quiet series but not on a highly volatile series', () => {
  // Move of $3 over 5 bars:
  // On quiet series (ATR = $1.0), move of $3 is 3.0x ATR -> qualifies as downtrend
  const quietWarmup = makeWarmupBars(15, 100, 1.0);
  const quietMove: DetectionBar[] = [
    makeBar(2000, 100, 100.5, 99.5, 99.4),
    makeBar(2100, 99.4, 99.8, 98.8, 98.8),
    makeBar(2200, 98.8, 99.0, 98.0, 98.2),
    makeBar(2300, 98.2, 98.5, 97.5, 97.6),
    makeBar(2400, 97.6, 97.8, 96.8, 97.0), // net change: 97.0 - 100 = -$3.0
  ];
  const quietSeries = [...quietWarmup, ...quietMove];
  assert.equal(getPrecedingTrend(quietSeries, quietSeries.length, 5), 'downtrend');

  // On highly volatile series (ATR = $6.0), move of $3 is only 0.5x ATR (< 1.0x ATR) -> sideways!
  const volatileWarmup = makeWarmupBars(15, 100, 6.0);
  const volatileSeries = [...volatileWarmup, ...quietMove];
  assert.equal(getPrecedingTrend(volatileSeries, volatileSeries.length, 5), 'sideways');
});

test('Warmup requirement: returns sideways when fewer than ATR / lookback bars are available', () => {
  const shortBars = [
    makeBar(100, 100, 105, 95, 96),
    makeBar(200, 96, 98, 90, 91),
    makeBar(300, 91, 92, 85, 86),
  ];
  assert.equal(computePriorATR(shortBars, 3, 14), null);
  assert.equal(getPrecedingTrend(shortBars, 3, 5), 'sideways');
});

test('Doji detector: triggers on tiny body and fails on wide body, sideways context, or flat noise', () => {
  // Baseline bars with an uptrend so preceding trend is not sideways:
  // 15 bars climbing upward
  const baselineBars: DetectionBar[] = [];
  for (let i = 0; i < 20; i++) {
    baselineBars.push(makeBar((i + 1) * 100, 100 + i * 2, 102.5 + i * 2, 99.5 + i * 2, 102.0 + i * 2));
  }

  // Positive: body is 0.2 across a 10 range (body/range = 0.02 <= 0.08) in uptrend context
  const positiveDoji = [...baselineBars, makeBar(3000, 140.0, 145.0, 135.0, 140.2)];
  const resPos = detectCandlestickPatterns(positiveDoji);
  const dojiAtEnd = resPos.find((p) => p.endIndex === positiveDoji.length - 1);
  assert.equal(dojiAtEnd?.key, 'doji');
  assert.equal(dojiAtEnd?.sentiment, 'neutral');
  assert.ok(dojiAtEnd!.confidence >= 0.35 && dojiAtEnd!.confidence <= 0.48);

  // Sideways context rejection: flat baseline
  const flatBars: DetectionBar[] = [];
  for (let i = 0; i < 20; i++) {
    flatBars.push(makeBar((i + 1) * 100, 100, 102, 98, 100));
  }
  const sidewaysDoji = [...flatBars, makeBar(3000, 100.0, 105.0, 95.0, 100.1)];
  const resSideways = detectCandlestickPatterns(sidewaysDoji);
  assert.equal(
    resSideways.some((p) => p.key === 'doji' && p.endIndex === sidewaysDoji.length - 1),
    false,
    'Doji must be rejected in sideways context'
  );

  // Near-miss: body is 1.5 across a 10 range (ratio = 0.15 > 0.08) -> MUST NOT trigger at end
  const nearMissDoji = [...baselineBars, makeBar(3000, 140.0, 145.0, 135.0, 141.5)];
  const resNearMiss = detectCandlestickPatterns(nearMissDoji);
  assert.equal(
    resNearMiss.some((p) => p.key === 'doji' && p.endIndex === nearMissDoji.length - 1),
    false
  );
});

test('Hammer vs Hanging Man: identical shape is mutually exclusive based on preceding trend', () => {
  // Shape: Open=100, Close=102, High=102.5 (tiny upper wick 0.5), Low=85 (long lower wick 15), Range=17.5
  // Lower wick = 15 / 17.5 = 85.7% (>= 60%), Upper wick = 0.5 / 17.5 = 2.8% (<= 15%), Body = 2 / 17.5 = 11.4% (<= 35%)
  const hammerBar = makeBar(3000, 100, 102.5, 85, 102);

  // Positive Hammer in downtrend
  const downSeries = [...makeDowntrend(115, 2), hammerBar];
  const resDown = detectCandlestickPatterns(downSeries);
  const hammerPat = resDown.find((p) => p.endIndex === downSeries.length - 1);
  assert.equal(hammerPat?.key, 'hammer');
  assert.equal(hammerPat?.sentiment, 'bullish');
  assert.equal(
    resDown.some((p) => p.key === 'hanging_man' && p.endIndex === downSeries.length - 1),
    false,
    'cannot be both'
  );

  // Positive Hanging Man in uptrend
  const upSeries = [...makeUptrend(100, 2), hammerBar];
  const resUp = detectCandlestickPatterns(upSeries);
  const hangingPat = resUp.find((p) => p.endIndex === upSeries.length - 1);
  assert.equal(hangingPat?.key, 'hanging_man');
  assert.equal(hangingPat?.sentiment, 'bearish');
  assert.equal(
    resUp.some((p) => p.key === 'hammer' && p.endIndex === upSeries.length - 1),
    false,
    'cannot be both'
  );

  // Near-miss: upper wick too long (upper wick = 5 / 20 = 25% > 15%) -> Neither should trigger
  const badUpperWickBar = makeBar(3000, 100, 107, 87, 102);
  const resNearMiss = detectCandlestickPatterns([...makeDowntrend(115, 2), badUpperWickBar]);
  assert.equal(
    resNearMiss.some((p) => (p.key === 'hammer' || p.key === 'hanging_man') && p.endIndex === downSeries.length - 1),
    false
  );
});

test('Inverted Hammer vs Shooting Star: identical shape is mutually exclusive based on trend', () => {
  // Shape: Open=100, Close=102, Low=99.5 (tiny lower wick 0.5), High=115 (long upper wick 13), Range=15.5
  // Upper wick = 13 / 15.5 = 83.8% (>= 60%), Lower wick = 0.5 / 15.5 = 3.2% (<= 15%), Body = 2 / 15.5 = 12.9%
  const invBar = makeBar(3000, 100, 115, 99.5, 102);

  // Inverted Hammer in downtrend
  const downSeries = [...makeDowntrend(115, 2), invBar];
  const resDown = detectCandlestickPatterns(downSeries);
  const invPat = resDown.find((p) => p.endIndex === downSeries.length - 1);
  assert.equal(invPat?.key, 'inverted_hammer');
  assert.equal(invPat?.sentiment, 'bullish');
  assert.equal(resDown.some((p) => p.key === 'shooting_star' && p.endIndex === downSeries.length - 1), false);

  // Shooting Star in uptrend
  const upSeries = [...makeUptrend(100, 2), invBar];
  const resUp = detectCandlestickPatterns(upSeries);
  const starPat = resUp.find((p) => p.endIndex === upSeries.length - 1);
  assert.equal(starPat?.key, 'shooting_star');
  assert.equal(starPat?.sentiment, 'bearish');
  assert.equal(resUp.some((p) => p.key === 'inverted_hammer' && p.endIndex === upSeries.length - 1), false);
});

test('Bullish and Bearish Engulfing: 2-bar body containment and near-miss validation', () => {
  // Positive Bullish Engulfing: b1 red (100 -> 95), b2 green (94 -> 102) after downtrend
  const bullEngulfingSeries = [
    ...makeDowntrend(120, 2),
    makeBar(3000, 100, 101, 94.5, 95),
    makeBar(3100, 94, 103, 93.5, 102),
  ];
  const resBull = detectCandlestickPatterns(bullEngulfingSeries);
  assert.equal(resBull.some((p) => p.key === 'bullish_engulfing'), true);

  // Rejection in Uptrend: Bullish Engulfing shape after uptrend MUST NOT fire
  const bullInUptrend = [
    ...makeUptrend(90, 2),
    makeBar(3000, 100, 101, 94.5, 95),
    makeBar(3100, 94, 103, 93.5, 102),
  ];
  assert.equal(detectCandlestickPatterns(bullInUptrend).some((p) => p.key === 'bullish_engulfing'), false);

  // Rejection in Sideways: Bullish Engulfing shape in sideways market MUST NOT fire
  const baselineBars: DetectionBar[] = [];
  for (let i = 0; i < 15; i++) {
    baselineBars.push(makeBar((i + 1) * 100, 100, 101.5, 99.5, 100.1));
  }
  const bullInSideways = [
    ...baselineBars,
    makeBar(3000, 100, 101, 94.5, 95),
    makeBar(3100, 94, 103, 93.5, 102),
  ];
  assert.equal(detectCandlestickPatterns(bullInSideways).some((p) => p.key === 'bullish_engulfing'), false);

  // Near-miss Bullish Engulfing: b2 fails to close above b1 open (94 -> 99 < 100)
  const nearMissBull = [
    ...makeDowntrend(120, 2),
    makeBar(3000, 100, 101, 94.5, 95),
    makeBar(3100, 94, 100, 93.5, 99),
  ];
  assert.equal(detectCandlestickPatterns(nearMissBull).some((p) => p.key === 'bullish_engulfing'), false);

  // Positive Bearish Engulfing: b1 green (95 -> 100), b2 red (101 -> 93) after uptrend
  const bearEngulfingSeries = [
    ...makeUptrend(90, 2),
    makeBar(3000, 95, 100.5, 94.5, 100),
    makeBar(3100, 101, 102, 92.5, 93),
  ];
  const resBear = detectCandlestickPatterns(bearEngulfingSeries);
  assert.equal(resBear.some((p) => p.key === 'bearish_engulfing'), true);

  // Rejection in Downtrend: Bearish Engulfing shape after downtrend MUST NOT fire
  const bearInDowntrend = [
    ...makeDowntrend(120, 2),
    makeBar(3000, 95, 100.5, 94.5, 100),
    makeBar(3100, 101, 102, 92.5, 93),
  ];
  assert.equal(detectCandlestickPatterns(bearInDowntrend).some((p) => p.key === 'bearish_engulfing'), false);

  // Size Filter Rejection: tiny engulfed body (< 0.25 * ATR)
  // makeDowntrend(120, 2) has ATR ~2.5. If engulfed body is 0.1 (100 -> 99.9), body = 0.1 < 0.25 * 2.5 = 0.625
  const tinyEngulfedSeries = [
    ...makeDowntrend(120, 2),
    makeBar(3000, 100, 100.5, 99.0, 99.9),
    makeBar(3100, 99.5, 103, 99.0, 102),
  ];
  assert.equal(
    detectCandlestickPatterns(tinyEngulfedSeries).some((p) => p.key === 'bullish_engulfing'),
    false,
    'tiny engulfed body (< 0.25 ATR) must reject'
  );

  // Size Filter Rejection: barely-larger body (< 1.15x engulfed body)
  // b1 body = 2.0 (100 -> 98). b2 body = 2.1 (97.9 -> 100.0) -> ratio = 2.1 / 2.0 = 1.05 < 1.15
  const barelyLargerSeries = [
    ...makeDowntrend(120, 2),
    makeBar(3000, 100, 100.5, 97.5, 98),
    makeBar(3100, 97.9, 100.5, 97.5, 100.0),
  ];
  assert.equal(
    detectCandlestickPatterns(barelyLargerSeries).some((p) => p.key === 'bullish_engulfing'),
    false,
    'barely-larger body (< 1.15x) must reject'
  );

  // Size Filter Rejection: engulfing body < 0.5 * ATR
  // With custom config where engulfedMinBodyAtrRatio=0.1, but engulfingMinBodyAtrRatio=0.5
  // b1 body = 0.3, b2 body = 0.4 (> 1.15x b1, but < 0.5 * 2.5 = 1.25 ATR)
  const smallEngulfingSeries = [
    ...makeDowntrend(120, 2),
    makeBar(3000, 100, 100.5, 99.0, 99.7),
    makeBar(3100, 99.6, 100.5, 99.5, 100.1),
  ];
  assert.equal(
    detectCandlestickPatterns(smallEngulfingSeries).some((p) => p.key === 'bullish_engulfing'),
    false,
    'engulfing body < 0.5 ATR must reject'
  );
});

test('Morning Star and Evening Star: 3-bar star reversal and gap/penetration validation', () => {
  // Positive Morning Star:
  // b1: long red (100 -> 90, body 10, range 11.5)
  // b2: small body star gapping down (open 88, close 87.2 -> body 0.8 / range 2.5 = 32% <= 45%)
  // b3: strong green closing > 50% into b1 (89 -> 96 > 95 midpoint)
  const morningStarSeries = [
    ...makeDowntrend(120, 3),
    makeBar(3000, 100, 101, 89.5, 90),
    makeBar(3100, 88, 88.5, 86.0, 87.2),
    makeBar(3200, 89, 97, 88.5, 96),
  ];
  const resMorn = detectCandlestickPatterns(morningStarSeries);
  assert.equal(resMorn.some((p) => p.key === 'morning_star'), true);

  // Near-miss Morning Star: b3 closes below 50% penetration of b1 (closes at 92 < 95)
  const nearMissMorn = [
    ...makeDowntrend(120, 3),
    makeBar(3000, 100, 101, 89.5, 90),
    makeBar(3100, 88, 88.5, 86.0, 87.2),
    makeBar(3200, 89, 93, 88.5, 92),
  ];
  assert.equal(detectCandlestickPatterns(nearMissMorn).some((p) => p.key === 'morning_star'), false);

  // Positive Evening Star:
  // b1: long green (90 -> 100)
  // b2: small body star gapping up (open 102, close 102.8 -> body 0.8 / range 2.5 = 32% <= 45%)
  // b3: strong red closing > 50% down into b1 (101 -> 94 < 95 midpoint)
  const eveningStarSeries = [
    ...makeUptrend(80, 2),
    makeBar(3000, 90, 100.5, 89.5, 100),
    makeBar(3100, 102, 104.0, 101.5, 102.8),
    makeBar(3200, 101, 101.5, 93.5, 94),
  ];
  const resEve = detectCandlestickPatterns(eveningStarSeries);
  assert.equal(resEve.some((p) => p.key === 'evening_star'), true);
});

test('Three White Soldiers and Three Black Crows: 3-bar directional staircase', () => {
  // Positive Three White Soldiers: 3 progressive long green bars with opens inside previous body
  const soldiersSeries = [
    ...makeWarmupBars(15, 100, 2.0),
    makeBar(2000, 100, 106, 99.5, 105), // c1
    makeBar(2100, 102, 111, 101.5, 110), // c2 (open 102 within 100-105, close 110 > 105)
    makeBar(2200, 107, 116, 106.5, 115), // c3 (open 107 within 102-110, close 115 > 110)
  ];
  const resSoldiers = detectCandlestickPatterns(soldiersSeries);
  assert.equal(resSoldiers.some((p) => p.key === 'three_white_soldiers'), true);

  // Positive Three Black Crows: 3 progressive long red bars with opens inside previous body
  const crowsSeries = [
    ...makeWarmupBars(15, 120, 2.0),
    makeBar(2000, 120, 120.5, 114, 115), // c1
    makeBar(2100, 118, 118.5, 109, 110), // c2 (open 118 within 120-115, close 110 < 115)
    makeBar(2200, 113, 113.5, 104, 105), // c3 (open 113 within 118-110, close 105 < 110)
  ];
  const resCrows = detectCandlestickPatterns(crowsSeries);
  assert.equal(resCrows.some((p) => p.key === 'three_black_crows'), true);

  // Near-miss Soldiers: Bar 3 has huge upper wick rejection (high 130 vs close 115 with body 8: wick 15 > 2.8)
  const badWickSoldiers = [
    ...makeWarmupBars(15, 100, 2.0),
    makeBar(2000, 100, 106, 99.5, 105),
    makeBar(2100, 102, 111, 101.5, 110),
    makeBar(2200, 107, 130, 106.5, 115),
  ];
  assert.equal(detectCandlestickPatterns(badWickSoldiers).some((p) => p.key === 'three_white_soldiers'), false);
});

test('No look-ahead verification: confirmedAtIndex never exceeds current evaluation bar', () => {
  const series = [
    ...makeDowntrend(120, 2),
    makeBar(3000, 100, 102.5, 85, 102), // Hammer at idx 20
    makeBar(3100, 102, 105, 101, 104),
  ];

  const patterns = detectPatterns(series);
  for (const pat of patterns) {
    assert.ok(
      pat.confirmedAtIndex <= pat.endIndex,
      `confirmedAtIndex ${pat.confirmedAtIndex} must not exceed endIndex ${pat.endIndex}`
    );
  }
});

test('Label Placement: clamps, switches anchors at edges, and drops on collision', () => {
  const plotLeft = 74;
  const plotRight = 574;
  const plotTop = 18;
  const plotBottom = 258;

  // 1. Left Edge: when candle is near plotLeft (x = 80), textAnchor switches to 'start' so text doesn't cross left edge
  const leftPlacement = computePatternLabelPlacement({
    text: 'BULL ENGULF',
    candleX: 80,
    signalHighY: 100,
    signalLowY: 120,
    sentiment: 'bullish',
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
  });
  assert.equal(leftPlacement.renderLabel, true);
  assert.equal(leftPlacement.textAnchor, 'start');
  assert.ok(leftPlacement.x >= plotLeft);

  // 2. Right Edge: when candle is near plotRight (x = 565), textAnchor switches to 'end' so text doesn't cross right edge
  const rightPlacement = computePatternLabelPlacement({
    text: 'BEAR ENGULF',
    candleX: 565,
    signalHighY: 100,
    signalLowY: 120,
    sentiment: 'bearish',
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
  });
  assert.equal(rightPlacement.renderLabel, true);
  assert.equal(rightPlacement.textAnchor, 'end');
  assert.ok(rightPlacement.x <= plotRight);

  // 3. Collision Culling: label overlapping an existing placed box is dropped (renderLabel: false)
  const existingBox = {
    left: 280,
    right: 320,
    top: 90,
    bottom: 110,
  };
  const collidingPlacement = computePatternLabelPlacement({
    text: 'DOJI',
    candleX: 300,
    signalHighY: 80,
    signalLowY: 82, // midpoint 81 -> labelTop is around 81 + 5 + 4 = 90 (collides with 90..110)
    sentiment: 'neutral',
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    existingLabels: [existingBox],
  });
  assert.equal(collidingPlacement.renderLabel, false);
});

test('Stage 1.7 Placement & Envelope: label clears high neighbors, narrow wicks, never flips onto candle body', () => {
  const plotLeft = 74;
  const plotRight = 574;
  const plotTop = 18;
  const plotBottom = 258;

  // 1. Bearish stack with higher neighbor in horizontal extent:
  // Signal candle high is at Y=70, but neighbor candle high is higher (Y=55).
  // The stack must clear Y=55, not Y=70!
  const neighborHighPlacement = computePatternLabelPlacement({
    text: 'BEAR ENGULF',
    candleX: 300,
    signalHighY: 70,
    signalLowY: 90,
    envelopeHighY: 55, // neighbor wick is at Y=55
    envelopeLowY: 90,
    sentiment: 'bearish',
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
  });

  // Stack order: anchorY (55) - 6 (gap) = markerBottom (49). markerTop = 49 - 10 = 39.
  // labelBottom = 39 - 4 = 35. labelTop = 35 - 11 = 24.
  // Both fit comfortably inside [18, 258]!
  assert.equal(neighborHighPlacement.renderLabel, true);
  assert.equal(neighborHighPlacement.renderMarker, true);
  // Verify marker bottom <= 55 - 6 (clears neighbor high)
  assert.ok(neighborHighPlacement.markerY <= 55 - PATTERN_SPACING.candleToMarkerGap - PATTERN_SPACING.markerHeight / 2);
  // Verify label bottom <= markerTop - 4
  assert.ok(neighborHighPlacement.y <= 55 - PATTERN_SPACING.stackTotalHeight + PATTERN_SPACING.labelHeight);

  // 2. With adequate plot room (plotTop = 0):
  const roomyPlacement = computePatternLabelPlacement({
    text: 'BEAR ENGULF',
    candleX: 300,
    signalHighY: 60,
    signalLowY: 80,
    envelopeHighY: 50, // neighbor's wick enters the label span at Y=50
    envelopeLowY: 80,
    sentiment: 'bearish',
    plotLeft,
    plotRight,
    plotTop: 0,
    plotBottom,
  });
  assert.equal(roomyPlacement.renderLabel, true);
  assert.equal(roomyPlacement.renderMarker, true);
  // Verify label bottom is strictly above the neighbor's high (Y=50)
  assert.ok(roomyPlacement.y <= 50 - PATTERN_SPACING.candleToMarkerGap - PATTERN_SPACING.markerHeight - PATTERN_SPACING.markerToLabelGap);
  // Verify it is NEVER placed onto the candle body (signalHighY=60 to signalLowY=80)
  assert.ok(roomyPlacement.y < 60);

  // 3. Bullish stack near bottom: clears lowest low of neighbors
  const bullishPlacement = computePatternLabelPlacement({
    text: 'HAMMER',
    candleX: 300,
    signalHighY: 180,
    signalLowY: 200,
    envelopeHighY: 180,
    envelopeLowY: 215, // neighbor wick dips down to Y=215
    sentiment: 'bullish',
    plotLeft,
    plotRight,
    plotTop,
    plotBottom: 300,
  });
  assert.equal(bullishPlacement.renderLabel, true);
  assert.equal(bullishPlacement.renderMarker, true);
  // Marker top >= 215 + 6 = 221. Label top >= 221 + 10 + 4 = 235.
  assert.ok(bullishPlacement.markerY >= 215 + PATTERN_SPACING.candleToMarkerGap + PATTERN_SPACING.markerHeight / 2);
  assert.ok(bullishPlacement.y >= 215 + PATTERN_SPACING.stackTotalHeight - 2);

  // 4. No-Room Fallback: text dropped first, then marker dropped when no room
  // Case A: room for marker [18, 28], but not for label [-3, 8]
  const tightPlacement = computePatternLabelPlacement({
    text: 'BEAR ENGULF',
    candleX: 300,
    signalHighY: 34,
    signalLowY: 60,
    sentiment: 'bearish',
    plotLeft,
    plotRight,
    plotTop: 18,
    plotBottom,
  });
  // markerBottom = 34 - 6 = 28, markerTop = 18. Fits [18, 258]!
  // labelBottom = 18 - 4 = 14, labelTop = 3 < 18. Drops text!
  assert.equal(tightPlacement.renderLabel, false, 'Text must be dropped when it crosses plotTop');
  assert.equal(tightPlacement.renderMarker, true, 'Marker must be kept when it fits');

  // Case B: no room even for marker (candle high at Y=20 -> markerBottom=14 < 18)
  const noRoomPlacement = computePatternLabelPlacement({
    text: 'BEAR ENGULF',
    candleX: 300,
    signalHighY: 20,
    signalLowY: 50,
    sentiment: 'bearish',
    plotLeft,
    plotRight,
    plotTop: 18,
    plotBottom,
  });
  assert.equal(noRoomPlacement.renderLabel, false);
  assert.equal(noRoomPlacement.renderMarker, false, 'Marker must also be dropped when it crosses plotTop');

  // 5. Verification: NEVER flips to other side of candle body
  // Even when completely out of room at the top, y and markerY are NOT flipped to below the candle!
  assert.ok(noRoomPlacement.markerY < 20, 'Marker must stay on its preferred bearish side');
});

test('Label Priority & Rarity: rare patterns and higher confidence take precedence over doji and engulfing', () => {
  // Check rarity map ordering:
  // morning_star (5) > hammer (4) > bullish_engulfing (3) > doji (1)
  const patterns = [
    { key: 'doji', confidence: 0.45, displayEndIndex: 10 },
    { key: 'bullish_engulfing', confidence: 0.85, displayEndIndex: 9 },
    { key: 'hammer', confidence: 0.75, displayEndIndex: 8 },
    { key: 'morning_star', confidence: 0.80, displayEndIndex: 7 },
  ];

  const sorted = [...patterns].sort((a, b) => {
    const rarityA = PATTERN_RARITY_PRIORITY[a.key] ?? 2;
    const rarityB = PATTERN_RARITY_PRIORITY[b.key] ?? 2;
    if (rarityB !== rarityA) {
      return rarityB - rarityA;
    }
    if (b.confidence !== a.confidence) {
      return b.confidence - a.confidence;
    }
    return b.displayEndIndex - a.displayEndIndex;
  });

  assert.equal(sorted[0].key, 'morning_star');
  assert.equal(sorted[1].key, 'hammer');
  assert.equal(sorted[2].key, 'bullish_engulfing');
  assert.equal(sorted[3].key, 'doji');
});

test('Stage 1.8 Mode-Aware Pattern Filtering & Hover Lookup', () => {
  const dummyCandlePattern: DetectedPattern = {
    id: 'hammer-100',
    key: 'hammer',
    name: 'Hammer',
    family: 'candlestick',
    sentiment: 'bullish',
    startIndex: 5,
    endIndex: 5,
    confirmedAtIndex: 5,
    confidence: 0.85,
    supportedChartTypes: ['candle'],
  };

  const dummyStructuralPattern: DetectedPattern = {
    id: 'double_bottom-200',
    key: 'double_bottom',
    name: 'Double Bottom',
    family: 'structural',
    sentiment: 'bullish',
    startIndex: 10,
    endIndex: 20,
    confirmedAtIndex: 20,
    confidence: 0.90,
    supportedChartTypes: ['candle', 'line', 'area'],
  };

  const mappedList = [
    { pattern: dummyCandlePattern, displayStartIndex: 5, displayEndIndex: 5 },
    { pattern: dummyStructuralPattern, displayStartIndex: 10, displayEndIndex: 20 },
  ];

  // 1. Filtering by chartType:
  // In 'candle' mode: both candlestick and structural patterns are visible
  const candleVisible = filterVisiblePatterns(mappedList, 'candle');
  assert.equal(candleVisible.length, 2);
  assert.equal(candleVisible[0].pattern.key, 'hammer');
  assert.equal(candleVisible[1].pattern.key, 'double_bottom');

  // In 'line' mode: candlestick patterns return empty; structural patterns remain
  const lineVisible = filterVisiblePatterns(mappedList, 'line');
  assert.equal(lineVisible.length, 1);
  assert.equal(lineVisible[0].pattern.key, 'double_bottom');

  // In 'area' mode: candlestick patterns return empty; structural patterns remain
  const areaVisible = filterVisiblePatterns(mappedList, 'area');
  assert.equal(areaVisible.length, 1);
  assert.equal(areaVisible[0].pattern.key, 'double_bottom');

  // When only candlestick patterns exist: line and area return empty array []
  const candleOnlyList = [{ pattern: dummyCandlePattern, displayStartIndex: 5, displayEndIndex: 5 }];
  assert.deepEqual(filterVisiblePatterns(candleOnlyList, 'line'), []);
  assert.deepEqual(filterVisiblePatterns(candleOnlyList, 'area'), []);

  // 2. Hover Lookup:
  // Inside the pattern index range (bar 5): returns the pattern
  const hoveredAtBar5 = findHoveredPattern(candleVisible, 5);
  assert.ok(hoveredAtBar5 !== null);
  assert.equal(hoveredAtBar5?.pattern.key, 'hammer');

  // Inside multi-candle pattern range (bar 15): returns double_bottom
  const hoveredAtBar15 = findHoveredPattern(candleVisible, 15);
  assert.ok(hoveredAtBar15 !== null);
  assert.equal(hoveredAtBar15?.pattern.key, 'double_bottom');

  // Outside any pattern range (bar 0, bar 7, bar 25): returns null
  assert.equal(findHoveredPattern(candleVisible, 0), null);
  assert.equal(findHoveredPattern(candleVisible, 7), null);
  assert.equal(findHoveredPattern(candleVisible, 25), null);
  assert.equal(findHoveredPattern(candleVisible, -1), null);

  // 3. Fallback when marker/label was dropped:
  // findHoveredPattern operates strictly on the visible patterns list,
  // NOT on the list of rendered marker elements, so it still finds the pattern
  const droppedMarkerList = [{ pattern: dummyCandlePattern, displayStartIndex: 5, displayEndIndex: 5 }];
  const hoveredDropped = findHoveredPattern(droppedMarkerList, 5);
  assert.equal(hoveredDropped?.pattern.key, 'hammer');
});

test('Stage 1.9 Badge Text Formatter: returns complete unabridged string for longest names', () => {
  const cases = [
    {
      input: { name: 'Three White Soldiers', sentiment: 'bullish' },
      expected: 'THREE WHITE SOLDIERS (BULLISH)',
    },
    {
      input: { name: 'Bullish Engulfing', sentiment: 'bullish' },
      expected: 'BULLISH ENGULFING (BULLISH)',
    },
    {
      input: { name: 'Bearish Engulfing', sentiment: 'bearish' },
      expected: 'BEARISH ENGULFING (BEARISH)',
    },
    {
      input: { name: 'Inverted Hammer', sentiment: 'bullish' },
      expected: 'INVERTED HAMMER (BULLISH)',
    },
    {
      input: { name: 'Three Black Crows', sentiment: 'bearish' },
      expected: 'THREE BLACK CROWS (BEARISH)',
    },
    {
      input: { name: 'Doji', sentiment: 'neutral' },
      expected: 'DOJI (NEUTRAL)',
    },
  ];

  for (const { input, expected } of cases) {
    const formatted = formatPatternBadgeText(input);
    assert.equal(formatted, expected);
    assert.equal(formatted.includes('...'), false);
    assert.equal(formatted.includes('…'), false);
  }
});

test('Part C: showDoji config flag defaults false and gates Doji display eligibility', () => {
  assert.equal(DEFAULT_CANDLESTICK_CONFIG.showDoji, false);

  const dojiPattern = { key: 'doji', confidence: 0.48 };
  const minFloorDoji = { key: 'doji', confidence: 0.35 };
  const subFloorDoji = { key: 'doji', confidence: 0.30 };
  const hammerPattern = { key: 'hammer', confidence: 0.75 };
  const lowConfOther = { key: 'hammer', confidence: 0.48 };

  // Default (showDoji: false): doji never draws, other patterns follow minConfidenceDisplayCutoff (0.50)
  assert.equal(shouldDisplayPattern(dojiPattern, DEFAULT_CANDLESTICK_CONFIG), false);
  assert.equal(shouldDisplayPattern(minFloorDoji, DEFAULT_CANDLESTICK_CONFIG), false);
  assert.equal(shouldDisplayPattern(hammerPattern, DEFAULT_CANDLESTICK_CONFIG), true);
  assert.equal(shouldDisplayPattern(lowConfOther, DEFAULT_CANDLESTICK_CONFIG), false);

  // Explicit opt-in (showDoji: true): doji bypasses the 0.50 cutoff down to its 0.35 floor
  const withDojiConfig: CandlestickConfig = { ...DEFAULT_CANDLESTICK_CONFIG, showDoji: true };
  assert.equal(shouldDisplayPattern(dojiPattern, withDojiConfig), true);
  assert.equal(shouldDisplayPattern(minFloorDoji, withDojiConfig), true);
  assert.equal(shouldDisplayPattern(subFloorDoji, withDojiConfig), false);
  // Non-doji patterns are still gated by minConfidenceDisplayCutoff
  assert.equal(shouldDisplayPattern(lowConfOther, withDojiConfig), false);
  assert.equal(shouldDisplayPattern(hammerPattern, withDojiConfig), true);
});
