import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectCandlestickPatterns,
  detectPatterns,
  getPrecedingTrend,
  type CandlestickConfig,
} from '../src/utils/patternDetection';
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

// Generates 4 bars forming a consistent trend
function makeDowntrend(startPrice = 120, step = 2): DetectionBar[] {
  return [
    makeBar(100, startPrice, startPrice + 1, startPrice - 1, startPrice - step),
    makeBar(200, startPrice - step, startPrice - step + 1, startPrice - 2 * step - 1, startPrice - 2 * step),
    makeBar(300, startPrice - 2 * step, startPrice - 2 * step + 1, startPrice - 3 * step - 1, startPrice - 3 * step),
    makeBar(400, startPrice - 3 * step, startPrice - 3 * step + 1, startPrice - 4 * step - 1, startPrice - 4 * step),
  ];
}

function makeUptrend(startPrice = 100, step = 2): DetectionBar[] {
  return [
    makeBar(100, startPrice, startPrice + step + 1, startPrice - 1, startPrice + step),
    makeBar(200, startPrice + step, startPrice + 2 * step + 1, startPrice + step - 1, startPrice + 2 * step),
    makeBar(300, startPrice + 2 * step, startPrice + 3 * step + 1, startPrice + 2 * step - 1, startPrice + 3 * step),
    makeBar(400, startPrice + 3 * step, startPrice + 4 * step + 1, startPrice + 3 * step - 1, startPrice + 4 * step),
  ];
}

test('Trend detection rule: classifies downtrend, uptrend, and sideways without look-ahead', () => {
  const downBars = makeDowntrend();
  const upBars = makeUptrend();
  const sidewaysBars = [
    makeBar(100, 100, 101, 99, 100),
    makeBar(200, 100, 101, 99, 100.1),
    makeBar(300, 100.1, 101, 99, 99.9),
    makeBar(400, 99.9, 101, 99, 100),
  ];

  assert.equal(getPrecedingTrend(downBars, 4, 4), 'downtrend');
  assert.equal(getPrecedingTrend(upBars, 4, 4), 'uptrend');
  assert.equal(getPrecedingTrend(sidewaysBars, 4, 4), 'sideways');
});

test('Doji detector: triggers on tiny body and fails on wide body or flat noise', () => {
  const baselineBars = [
    makeBar(100, 100, 105, 95, 102),
    makeBar(200, 102, 106, 96, 101),
  ];

  // Positive: body is 0.2 across a 10 range (body/range = 0.02 <= 0.08)
  const positiveDoji = [...baselineBars, makeBar(300, 100.0, 105.0, 95.0, 100.2)];
  const resPos = detectCandlestickPatterns(positiveDoji);
  assert.equal(resPos.some((p) => p.key === 'doji'), true);
  assert.equal(resPos.find((p) => p.key === 'doji')?.sentiment, 'neutral');
  assert.equal(resPos.find((p) => p.key === 'doji')?.confidence, 0.45);

  // Near-miss: body is 1.5 across a 10 range (ratio = 0.15 > 0.08) -> MUST NOT trigger
  const nearMissDoji = [...baselineBars, makeBar(300, 100.0, 105.0, 95.0, 101.5)];
  const resNearMiss = detectCandlestickPatterns(nearMissDoji);
  assert.equal(resNearMiss.some((p) => p.key === 'doji'), false);
});

test('Hammer vs Hanging Man: identical shape is mutually exclusive based on preceding trend', () => {
  // Shape: Open=100, Close=102, High=102.5 (tiny upper wick 0.5), Low=85 (long lower wick 15), Range=17.5
  // Lower wick = 15 / 17.5 = 85.7% (>= 60%), Upper wick = 0.5 / 17.5 = 2.8% (<= 15%), Body = 2 / 17.5 = 11.4% (<= 35%)
  const hammerBar = makeBar(500, 100, 102.5, 85, 102);

  // Positive Hammer in downtrend
  const downSeries = [...makeDowntrend(115, 2), hammerBar];
  const resDown = detectCandlestickPatterns(downSeries);
  const hammerPat = resDown.find((p) => p.endIndex === 4);
  assert.equal(hammerPat?.key, 'hammer');
  assert.equal(hammerPat?.sentiment, 'bullish');
  assert.equal(resDown.some((p) => p.key === 'hanging_man' && p.endIndex === 4), false, 'cannot be both');

  // Positive Hanging Man in uptrend
  const upSeries = [...makeUptrend(100, 2), hammerBar];
  const resUp = detectCandlestickPatterns(upSeries);
  const hangingPat = resUp.find((p) => p.endIndex === 4);
  assert.equal(hangingPat?.key, 'hanging_man');
  assert.equal(hangingPat?.sentiment, 'bearish');
  assert.equal(resUp.some((p) => p.key === 'hammer' && p.endIndex === 4), false, 'cannot be both');

  // Near-miss: upper wick too long (upper wick = 5 / 20 = 25% > 15%) -> Neither should trigger
  const badUpperWickBar = makeBar(500, 100, 107, 87, 102);
  const resNearMiss = detectCandlestickPatterns([...makeDowntrend(115, 2), badUpperWickBar]);
  assert.equal(resNearMiss.some((p) => (p.key === 'hammer' || p.key === 'hanging_man') && p.endIndex === 4), false);
});

test('Inverted Hammer vs Shooting Star: identical shape is mutually exclusive based on trend', () => {
  // Shape: Open=100, Close=102, Low=99.5 (tiny lower wick 0.5), High=115 (long upper wick 13), Range=15.5
  // Upper wick = 13 / 15.5 = 83.8% (>= 60%), Lower wick = 0.5 / 15.5 = 3.2% (<= 15%), Body = 2 / 15.5 = 12.9% (> 8% Doji max, <= 35% Hammer max)
  const invBar = makeBar(500, 100, 115, 99.5, 102);

  // Inverted Hammer in downtrend
  const downSeries = [...makeDowntrend(115, 2), invBar];
  const resDown = detectCandlestickPatterns(downSeries);
  const invPat = resDown.find((p) => p.endIndex === 4);
  assert.equal(invPat?.key, 'inverted_hammer');
  assert.equal(invPat?.sentiment, 'bullish');
  assert.equal(resDown.some((p) => p.key === 'shooting_star' && p.endIndex === 4), false);

  // Shooting Star in uptrend
  const upSeries = [...makeUptrend(100, 2), invBar];
  const resUp = detectCandlestickPatterns(upSeries);
  const starPat = resUp.find((p) => p.endIndex === 4);
  assert.equal(starPat?.key, 'shooting_star');
  assert.equal(starPat?.sentiment, 'bearish');
  assert.equal(resUp.some((p) => p.key === 'inverted_hammer' && p.endIndex === 4), false);
});

test('Bullish and Bearish Engulfing: 2-bar body containment and near-miss validation', () => {
  // Positive Bullish Engulfing: b1 red (100 -> 95), b2 green (94 -> 102)
  const bullEngulfingSeries = [
    ...makeDowntrend(120, 2),
    makeBar(500, 100, 101, 94.5, 95),
    makeBar(600, 94, 103, 93.5, 102),
  ];
  const resBull = detectCandlestickPatterns(bullEngulfingSeries);
  assert.equal(resBull.some((p) => p.key === 'bullish_engulfing'), true);

  // Near-miss Bullish Engulfing: b2 fails to close above b1 open (94 -> 99 < 100)
  const nearMissBull = [
    ...makeDowntrend(120, 2),
    makeBar(500, 100, 101, 94.5, 95),
    makeBar(600, 94, 100, 93.5, 99),
  ];
  assert.equal(detectCandlestickPatterns(nearMissBull).some((p) => p.key === 'bullish_engulfing'), false);

  // Positive Bearish Engulfing: b1 green (95 -> 100), b2 red (101 -> 93)
  const bearEngulfingSeries = [
    ...makeUptrend(90, 2),
    makeBar(500, 95, 100.5, 94.5, 100),
    makeBar(600, 101, 102, 92.5, 93),
  ];
  const resBear = detectCandlestickPatterns(bearEngulfingSeries);
  assert.equal(resBear.some((p) => p.key === 'bearish_engulfing'), true);
});

test('Morning Star and Evening Star: 3-bar star reversal and gap/penetration validation', () => {
  // Positive Morning Star:
  // b1: long red (100 -> 90, body 10, range 11.5)
  // b2: small body star gapping down (open 88, close 87.2 -> body 0.8 / range 2.5 = 32% <= 45%)
  // b3: strong green closing > 50% into b1 (89 -> 96 > 95 midpoint)
  const morningStarSeries = [
    ...makeDowntrend(120, 3),
    makeBar(500, 100, 101, 89.5, 90),
    makeBar(600, 88, 88.5, 86.0, 87.2),
    makeBar(700, 89, 97, 88.5, 96),
  ];
  const resMorn = detectCandlestickPatterns(morningStarSeries);
  assert.equal(resMorn.some((p) => p.key === 'morning_star'), true);

  // Near-miss Morning Star: b3 closes below 50% penetration of b1 (closes at 92 < 95)
  const nearMissMorn = [
    ...makeDowntrend(120, 3),
    makeBar(500, 100, 101, 89.5, 90),
    makeBar(600, 88, 88.5, 86.0, 87.2),
    makeBar(700, 89, 93, 88.5, 92),
  ];
  assert.equal(detectCandlestickPatterns(nearMissMorn).some((p) => p.key === 'morning_star'), false);

  // Positive Evening Star:
  // b1: long green (90 -> 100)
  // b2: small body star gapping up (open 102, close 102.8 -> body 0.8 / range 2.5 = 32% <= 45%)
  // b3: strong red closing > 50% down into b1 (101 -> 94 < 95 midpoint)
  const eveningStarSeries = [
    ...makeUptrend(80, 2),
    makeBar(500, 90, 100.5, 89.5, 100),
    makeBar(600, 102, 104.0, 101.5, 102.8),
    makeBar(700, 101, 101.5, 93.5, 94),
  ];
  const resEve = detectCandlestickPatterns(eveningStarSeries);
  assert.equal(resEve.some((p) => p.key === 'evening_star'), true);
});

test('Three White Soldiers and Three Black Crows: 3-bar directional staircase', () => {
  // Positive Three White Soldiers: 3 progressive long green bars with opens inside previous body
  const soldiersSeries = [
    makeBar(100, 100, 101, 99, 100),
    makeBar(200, 100, 106, 99.5, 105), // c1
    makeBar(300, 102, 111, 101.5, 110), // c2 (open 102 within 100-105, close 110 > 105)
    makeBar(400, 107, 116, 106.5, 115), // c3 (open 107 within 102-110, close 115 > 110)
  ];
  const resSoldiers = detectCandlestickPatterns(soldiersSeries);
  assert.equal(resSoldiers.some((p) => p.key === 'three_white_soldiers'), true);

  // Positive Three Black Crows: 3 progressive long red bars with opens inside previous body
  const crowsSeries = [
    makeBar(100, 120, 121, 119, 120),
    makeBar(200, 120, 120.5, 114, 115), // c1
    makeBar(300, 118, 118.5, 109, 110), // c2 (open 118 within 120-115, close 110 < 115)
    makeBar(400, 113, 113.5, 104, 105), // c3 (open 113 within 118-110, close 105 < 110)
  ];
  const resCrows = detectCandlestickPatterns(crowsSeries);
  assert.equal(resCrows.some((p) => p.key === 'three_black_crows'), true);

  // Near-miss Soldiers: Bar 3 has huge upper wick rejection (high 130 vs close 115 with body 8: wick 15 > 2.8)
  const badWickSoldiers = [
    makeBar(100, 100, 101, 99, 100),
    makeBar(200, 100, 106, 99.5, 105),
    makeBar(300, 102, 111, 101.5, 110),
    makeBar(400, 107, 130, 106.5, 115),
  ];
  assert.equal(detectCandlestickPatterns(badWickSoldiers).some((p) => p.key === 'three_white_soldiers'), false);
});

test('No look-ahead verification: confirmedAtIndex never exceeds current evaluation bar', () => {
  const series = [
    ...makeDowntrend(120, 2),
    makeBar(500, 100, 102.5, 85, 102), // Hammer at idx 4
    makeBar(600, 102, 105, 101, 104),
  ];

  const patterns = detectPatterns(series);
  for (const pat of patterns) {
    assert.ok(pat.confirmedAtIndex <= pat.endIndex, `confirmedAtIndex ${pat.confirmedAtIndex} must not exceed endIndex ${pat.endIndex}`);
  }
});
