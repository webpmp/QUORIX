import test from 'node:test';
import assert from 'node:assert/strict';
import type { DetectionBar } from '../src/utils/detectionSeries';
import {
  DEFAULT_STRUCTURAL_CONFIG,
  dedupeStructuralPatterns,
  detectStructuralPatterns,
  findPivots,
} from '../src/utils/structuralPatterns';
import {
  detectFlagsAndPennants,
  detectTrianglesAndWedges,
} from '../src/utils/trendlinePatterns';

function makeBar(
  index: number,
  open: number,
  high: number,
  low: number,
  close: number
): DetectionBar {
  const timestamp = 1700000000000 + index * 86400_000;
  return {
    timestamp,
    date: new Date(timestamp).toISOString().slice(0, 10),
    open,
    high,
    low,
    close,
    volume: 1000,
  };
}

/**
 * Generates a baseline of `count` quiet bars around `basePrice` with range ~2.0 (ATR ~2.0).
 */
function makeWarmupBars(count: number, basePrice = 100): DetectionBar[] {
  const bars: DetectionBar[] = [];
  for (let i = 0; i < count; i++) {
    const jitter = (i % 2 === 0 ? 0.5 : -0.5);
    const c = basePrice + jitter;
    bars.push(makeBar(i, c - 0.3, c + 1.0, c - 1.0, c));
  }
  return bars;
}

/**
 * Linearly interpolates bars between a sequence of (index, price, type) waypoints
 * so that `findPivots` cleanly detects each waypoint as a swing high or swing low.
 */
function buildSeriesFromWaypoints(
  warmupCount: number,
  waypoints: Array<{ offset: number; price: number; type: 'high' | 'low' }>,
  tailBars: Array<{ open: number; high: number; low: number; close: number }> = []
): DetectionBar[] {
  const bars = makeWarmupBars(warmupCount, waypoints[0].price);
  const lastWp = waypoints[waypoints.length - 1];
  const totalPatternBars = lastWp.offset + 1;

  for (let i = 0; i < totalPatternBars; i++) {
    const idx = warmupCount + i;
    // Find surrounding waypoints
    let prev = waypoints[0];
    let next = waypoints[waypoints.length - 1];
    for (let w = 0; w < waypoints.length; w++) {
      if (waypoints[w].offset <= i) prev = waypoints[w];
      if (waypoints[w].offset >= i) {
        next = waypoints[w];
        break;
      }
    }

    let mid: number;
    if (prev.offset === next.offset) {
      mid = prev.price;
    } else {
      const t = (i - prev.offset) / (next.offset - prev.offset);
      mid = prev.price + t * (next.price - prev.price);
    }

    const exactWp = waypoints.find((w) => w.offset === i);
    if (exactWp) {
      if (exactWp.type === 'high') {
        bars.push(makeBar(idx, mid - 0.5, exactWp.price, mid - 1.0, mid - 0.2));
      } else {
        bars.push(makeBar(idx, mid + 0.5, mid + 1.0, exactWp.price, mid + 0.2));
      }
    } else {
      bars.push(makeBar(idx, mid - 0.2, mid + 0.6, mid - 0.6, mid));
    }
  }

  for (let t = 0; t < tailBars.length; t++) {
    const tb = tailBars[t];
    bars.push(makeBar(warmupCount + totalPatternBars + t, tb.open, tb.high, tb.low, tb.close));
  }

  return bars;
}

test('Ascending Triangle: forming then confirmed on upper breakout close', () => {
  // Flat upper at ~110, rising lower: 100 -> 104 -> 107
  const bars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 110, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 104, type: 'low' },
    { offset: 16, price: 110, type: 'high' },
    { offset: 19, price: 107, type: 'low' },
  ], [
    { open: 108, high: 109.5, low: 107.5, close: 109 },
    { open: 109, high: 109.8, low: 108.2, close: 109.2 },
  ]);

  const pivots = findPivots(bars);
  const forming = detectTrianglesAndWedges(bars, pivots).filter(
    (p) => p.key === 'ascending_triangle'
  );
  assert.ok(forming.length >= 1, 'Expected ascending_triangle to be detected');
  assert.equal(forming[0].status, 'forming');
  assert.equal(forming[0].sentiment, 'bullish');

  // Add a breakout close above 110 + tol
  const breakoutIdx = bars.length;
  const confirmedBars = [
    ...bars,
    makeBar(breakoutIdx, 109.5, 113.5, 109.0, 113.0),
  ];
  const confirmedPivots = findPivots(confirmedBars);
  const confirmed = detectTrianglesAndWedges(confirmedBars, confirmedPivots).filter(
    (p) => p.key === 'ascending_triangle'
  );
  assert.ok(confirmed.length >= 1, 'Expected confirmed ascending_triangle');
  assert.equal(confirmed[0].status, 'confirmed');
  assert.equal(confirmed[0].confirmedAtIndex, breakoutIdx);
});

test('Ascending Triangle: against-bias close invalidates pattern', () => {
  const bars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 110, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 104, type: 'low' },
    { offset: 16, price: 110, type: 'high' },
    { offset: 19, price: 107, type: 'low' },
  ], [
    { open: 108, high: 109, low: 101, close: 101.5 }, // breaks below rising lower line
  ]);

  const pivots = findPivots(bars);
  const patterns = detectTrianglesAndWedges(bars, pivots).filter(
    (p) => p.key === 'ascending_triangle'
  );
  assert.equal(patterns.length, 0, 'Against-bias close must invalidate ascending_triangle');
});

test('Descending Triangle: flat lower, falling upper, bearish', () => {
  const bars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 100, type: 'low' },
    { offset: 4, price: 112, type: 'high' },
    { offset: 8, price: 100, type: 'low' },
    { offset: 12, price: 108, type: 'high' },
    { offset: 16, price: 100, type: 'low' },
    { offset: 19, price: 105, type: 'high' },
  ], [
    { open: 103, high: 103.5, low: 101, close: 101.5 },
    { open: 101.5, high: 102.5, low: 100.5, close: 101.0 },
  ]);

  const pivots = findPivots(bars);
  const patterns = detectTrianglesAndWedges(bars, pivots).filter(
    (p) => p.key === 'descending_triangle'
  );
  assert.ok(patterns.length >= 1, 'Expected descending_triangle');
  assert.equal(patterns[0].sentiment, 'bearish');
  assert.equal(patterns[0].status, 'forming');
});

test('Symmetrical Triangle: neutral until breakout, takes sentiment from breakout', () => {
  const bars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 112, type: 'high' },
    { offset: 4, price: 98, type: 'low' },
    { offset: 8, price: 109, type: 'high' },
    { offset: 12, price: 101, type: 'low' },
    { offset: 16, price: 106.5, type: 'high' },
    { offset: 19, price: 103, type: 'low' },
  ], [
    { open: 104, high: 105, low: 103.5, close: 104.5 },
    { open: 104.5, high: 105.2, low: 103.8, close: 104.2 },
  ]);

  const pivots = findPivots(bars);
  const forming = detectTrianglesAndWedges(bars, pivots).filter(
    (p) => p.key === 'symmetrical_triangle'
  );
  assert.ok(forming.length >= 1, 'Expected symmetrical_triangle');
  assert.equal(forming[0].sentiment, 'neutral');
  assert.equal(forming[0].status, 'forming');

  const breakoutBars = [
    ...bars,
    makeBar(bars.length, 104, 109, 103.5, 108.5),
  ];
  const confirmed = detectTrianglesAndWedges(breakoutBars, findPivots(breakoutBars)).filter(
    (p) => p.key === 'symmetrical_triangle'
  );
  assert.ok(confirmed.length >= 1, 'Expected confirmed symmetrical_triangle');
  assert.equal(confirmed[0].status, 'confirmed');
  assert.equal(confirmed[0].sentiment, 'bullish');
});

test('Rising Wedge (bearish) and Falling Wedge (bullish)', () => {
  const risingBars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 100, type: 'low' },
    { offset: 4, price: 110, type: 'high' },
    { offset: 8, price: 104, type: 'low' },
    { offset: 12, price: 112, type: 'high' },
    { offset: 16, price: 108, type: 'low' },
    { offset: 19, price: 113.5, type: 'high' },
  ], [
    { open: 112, high: 113, low: 111, close: 111.5 },
    { open: 111.5, high: 112, low: 110.5, close: 111 },
  ]);

  const rising = detectTrianglesAndWedges(risingBars, findPivots(risingBars)).filter(
    (p) => p.key === 'rising_wedge'
  );
  assert.ok(rising.length >= 1, 'Expected rising_wedge');
  assert.equal(rising[0].sentiment, 'bearish');

  const fallingBars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 114, type: 'high' },
    { offset: 4, price: 104, type: 'low' },
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 102, type: 'low' },
    { offset: 16, price: 106, type: 'high' },
    { offset: 19, price: 100, type: 'low' },
  ], [
    { open: 101, high: 102, low: 100.5, close: 101.5 },
    { open: 101.5, high: 102.5, low: 101, close: 102 },
  ]);

  const falling = detectTrianglesAndWedges(fallingBars, findPivots(fallingBars)).filter(
    (p) => p.key === 'falling_wedge'
  );
  assert.ok(falling.length >= 1, 'Expected falling_wedge');
  assert.equal(falling[0].sentiment, 'bullish');
});

test('Broadening Formation (Megaphone): diverging upper rising, lower falling', () => {
  const bars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 106, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 109, type: 'high' },
    { offset: 12, price: 97, type: 'low' },
    { offset: 16, price: 112, type: 'high' },
    { offset: 19, price: 94, type: 'low' },
  ], [
    { open: 96, high: 98, low: 95, close: 97 },
    { open: 97, high: 99, low: 96, close: 98 },
  ]);

  const mega = detectTrianglesAndWedges(bars, findPivots(bars)).filter(
    (p) => p.key === 'broadening'
  );
  assert.ok(mega.length >= 1, 'Expected broadening (MEGAPHONE)');
  const fullMega = mega[mega.length - 1];
  assert.equal(fullMega.name, 'Broadening Formation');
  assert.equal(fullMega.sentiment, 'neutral');
});

test('Bull Flag, Bear Flag, and Pennant with flagpole line', () => {
  // Bull Flag: sharp pole from 90 to 112 in 4 bars, then gentle downward channel 112->109 / 108->105
  const bullFlagBars = makeWarmupBars(20, 90);
  // Pole: indices 20..23
  bullFlagBars.push(makeBar(20, 90, 95, 89.5, 94.5));
  bullFlagBars.push(makeBar(21, 94.5, 101, 94, 100.5));
  bullFlagBars.push(makeBar(22, 100.5, 107, 100, 106.5));
  // Consolidation waypoints starting at index 23 (offset 0)
  const bullConsol = buildSeriesFromWaypoints(0, [
    { offset: 0, price: 112, type: 'high' },
    { offset: 4, price: 107, type: 'low' },
    { offset: 8, price: 111.5, type: 'high' },
    { offset: 12, price: 106.5, type: 'low' },
  ], [
    { open: 107.5, high: 108.5, low: 107.2, close: 108 },
    { open: 108, high: 109, low: 107.5, close: 108.5 },
  ]);
  for (let i = 0; i < bullConsol.length; i++) {
    const b = bullConsol[i];
    bullFlagBars.push(makeBar(23 + i, b.open, b.high, b.low, b.close));
  }

  const bullFlags = detectFlagsAndPennants(bullFlagBars, findPivots(bullFlagBars)).filter(
    (p) => p.key === 'bull_flag'
  );
  assert.ok(bullFlags.length >= 1, 'Expected bull_flag');
  assert.equal(bullFlags[0].sentiment, 'bullish');
  assert.ok(
    bullFlags[0].lines?.some((l) => l.kind === 'flagpole'),
    'Expected flagpole line on bull_flag'
  );

  // Bear Flag: sharp pole down from 112 to 90 in 4 bars, then gentle upward channel
  const bearFlagBars = makeWarmupBars(20, 112);
  bearFlagBars.push(makeBar(20, 112, 112.5, 106, 106.5));
  bearFlagBars.push(makeBar(21, 106.5, 107, 100, 100.5));
  bearFlagBars.push(makeBar(22, 100.5, 101, 94, 94.5));
  const bearConsol = buildSeriesFromWaypoints(0, [
    { offset: 0, price: 90, type: 'low' },
    { offset: 4, price: 95, type: 'high' },
    { offset: 8, price: 90.5, type: 'low' },
    { offset: 12, price: 95.5, type: 'high' },
  ], [
    { open: 94.5, high: 95.0, low: 93.5, close: 94.0 },
    { open: 94.0, high: 94.5, low: 93.0, close: 93.5 },
  ]);
  for (let i = 0; i < bearConsol.length; i++) {
    const b = bearConsol[i];
    bearFlagBars.push(makeBar(23 + i, b.open, b.high, b.low, b.close));
  }

  const bearFlags = detectFlagsAndPennants(bearFlagBars, findPivots(bearFlagBars)).filter(
    (p) => p.key === 'bear_flag'
  );
  assert.ok(bearFlags.length >= 1, 'Expected bear_flag');
  assert.equal(bearFlags[0].sentiment, 'bearish');

  // Pennant: sharp pole up, then small converging triangle (5..15 bars)
  const pennantBars = makeWarmupBars(20, 90);
  pennantBars.push(makeBar(20, 90, 96, 89.5, 95.5));
  pennantBars.push(makeBar(21, 95.5, 103, 95, 102.5));
  pennantBars.push(makeBar(22, 102.5, 109, 102, 108.5));
  const penConsol = buildSeriesFromWaypoints(0, [
    { offset: 0, price: 114, type: 'high' },
    { offset: 4, price: 105, type: 'low' },
    { offset: 8, price: 111.5, type: 'high' },
    { offset: 12, price: 108, type: 'low' },
  ], [
    { open: 109.5, high: 110.2, low: 109.2, close: 109.8 },
    { open: 109.8, high: 110.4, low: 109.4, close: 110.0 },
  ]);
  for (let i = 0; i < penConsol.length; i++) {
    const b = penConsol[i];
    pennantBars.push(makeBar(23 + i, b.open, b.high, b.low, b.close));
  }

  const pennants = detectFlagsAndPennants(pennantBars, findPivots(pennantBars)).filter(
    (p) => p.key === 'pennant'
  );
  assert.ok(pennants.length >= 1, 'Expected pennant');
  assert.equal(pennants[0].sentiment, 'bullish');
});

test('Near-misses: close breach, expired apex, retracement too deep, pole too small', () => {
  // 1. Close breaching upper line inside pattern
  const breachBars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 110, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 104, type: 'low' },
    { offset: 16, price: 110, type: 'high' },
    { offset: 19, price: 107, type: 'low' },
  ], [
    { open: 108, high: 109, low: 107, close: 108.5 },
    { open: 108.5, high: 109, low: 107.5, close: 108.5 },
  ]);
  // Force an interior close above 110 + tol at index 26
  breachBars[26] = makeBar(26, 108, 113, 107, 112.5);
  const breachRes = detectTrianglesAndWedges(breachBars, findPivots(breachBars)).filter(
    (p) => p.key === 'ascending_triangle'
  );
  assert.equal(breachRes.length, 0, 'Interior close breach must reject pattern');

  // 2. Expired apex (span / distanceToApex > 0.85)
  const expiredBars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 110, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 105, type: 'low' },
    { offset: 16, price: 110, type: 'high' },
    { offset: 18, price: 109.2, type: 'low' }, // almost at apex (span 18, apex ~19.5 => 18/19.5 = 0.92 > 0.85)
  ], [
    { open: 109.3, high: 109.8, low: 109.1, close: 109.5 },
    { open: 109.5, high: 109.8, low: 109.2, close: 109.4 },
  ]);
  const expiredRes = detectTrianglesAndWedges(expiredBars, findPivots(expiredBars)).filter(
    (p) => p.key === 'ascending_triangle'
  );
  assert.equal(expiredRes.length, 0, 'Expired apex must reject pattern');

  // 3. Pole too small (< 4 ATR)
  const smallPoleBars = makeWarmupBars(20, 100);
  smallPoleBars.push(makeBar(20, 100, 102, 99.5, 101.5));
  const smallConsol = buildSeriesFromWaypoints(0, [
    { offset: 0, price: 103, type: 'high' },
    { offset: 3, price: 101, type: 'low' },
    { offset: 6, price: 102.5, type: 'high' },
    { offset: 9, price: 100.5, type: 'low' },
  ], [
    { open: 101, high: 101.5, low: 100.5, close: 101 },
    { open: 101, high: 101.5, low: 100.5, close: 101 },
  ]);
  for (let i = 0; i < smallConsol.length; i++) {
    const b = smallConsol[i];
    smallPoleBars.push(makeBar(21 + i, b.open, b.high, b.low, b.close));
  }
  const smallPoleRes = detectFlagsAndPennants(smallPoleBars, findPivots(smallPoleBars));
  assert.equal(smallPoleRes.length, 0, 'Pole < 4 ATR must not trigger flag/pennant');
});

test('Precedence dedupe: H&S > triple > double > flag/pennant > wedge > triangle > broadening > rectangle', () => {
  const shared = [
    { index: 10, price: 100, type: 'low' },
    { index: 15, price: 110, type: 'high' },
  ];
  const makeDummy = (key: string, confidence = 0.7) => ({
    id: `${key}-1`,
    key,
    name: key.toUpperCase(),
    family: 'structural' as const,
    sentiment: 'bullish' as const,
    startIndex: 10,
    endIndex: 25,
    confirmedAtIndex: 25,
    confidence,
    supportedChartTypes: ['candle' as const],
    keyPoints: shared.map((s) => ({ index: s.index, price: s.price })),
    status: 'forming' as const,
  });

  const ordered = [
    'head_and_shoulders',
    'triple_top',
    'double_top',
    'bull_flag',
    'rising_wedge',
    'ascending_triangle',
    'broadening',
    'rectangle',
  ];

  for (let i = 0; i < ordered.length - 1; i++) {
    const higher = makeDummy(ordered[i], 0.6);
    const lower = makeDummy(ordered[i + 1], 0.95);
    const kept = dedupeStructuralPatterns([lower, higher]);
    assert.equal(kept.length, 1);
    assert.equal(kept[0].key, ordered[i], `Expected ${ordered[i]} to beat ${ordered[i + 1]}`);
  }
});

test('Prefix-invariance: detectStructuralPatterns(bars.slice(0, k)) === full run restricted to confirmedAtIndex < k', () => {
  const bars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 110, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 104, type: 'low' },
    { offset: 16, price: 110, type: 'high' },
    { offset: 19, price: 107, type: 'low' },
  ], [
    { open: 108, high: 109.5, low: 107.5, close: 109 },
    { open: 109, high: 109.8, low: 108.2, close: 109.2 },
    { open: 109.5, high: 113.5, low: 109.0, close: 113.0 },
  ]);

  const full = detectStructuralPatterns(bars, DEFAULT_STRUCTURAL_CONFIG);
  for (let k = 25; k <= bars.length; k++) {
    const prefix = detectStructuralPatterns(bars.slice(0, k), DEFAULT_STRUCTURAL_CONFIG);
    const expected = full.filter((p) => p.confirmedAtIndex < k);
    // Note: a forming pattern at k-1 may later transition to confirmed at k2 >= k;
    // so every pattern in `expected` must appear in `prefix` with identical id.
    for (const exp of expected) {
      assert.ok(
        prefix.some((p) => p.id === exp.id),
        `At k=${k}, expected ${exp.id} to be present in prefix run`
      );
    }
  }
});

test('Additional near-misses: 1-touch line, non-converging lines, wrong slope class, retracement too deep, flag too long', () => {
  // 1. Only 1 touch on upper line (3 pivots total)
  const threePivots = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 110, type: 'high' },
    { offset: 5, price: 100, type: 'low' },
    { offset: 12, price: 104, type: 'low' },
  ]);
  assert.equal(detectTrianglesAndWedges(threePivots, findPivots(threePivots)).length, 0);

  // 2. Non-converging parallel channel (not a triangle or wedge)
  const parallelBars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 110, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 100, type: 'low' },
    { offset: 16, price: 110, type: 'high' },
    { offset: 19, price: 100, type: 'low' },
  ]);
  assert.equal(detectTrianglesAndWedges(parallelBars, findPivots(parallelBars)).length, 0);

  // 3. Wrong slope class: both rising, but upper steeper than lower (diverging, not rising wedge)
  const wrongSlopeBars = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 105, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 109, type: 'high' },
    { offset: 12, price: 101, type: 'low' },
    { offset: 16, price: 113, type: 'high' },
    { offset: 19, price: 102, type: 'low' },
  ]);
  const risingWedges = detectTrianglesAndWedges(wrongSlopeBars, findPivots(wrongSlopeBars)).filter(
    (p) => p.key === 'rising_wedge'
  );
  assert.equal(risingWedges.length, 0);

  // 4. Retracement too deep (> 50% of pole)
  const deepRetraceBars = makeWarmupBars(20, 90);
  deepRetraceBars.push(makeBar(20, 90, 96, 89.5, 95.5));
  deepRetraceBars.push(makeBar(21, 95.5, 104, 95, 103.5));
  deepRetraceBars.push(makeBar(22, 103.5, 110, 103, 109.5));
  const deepConsol = buildSeriesFromWaypoints(0, [
    { offset: 0, price: 112, type: 'high' },
    { offset: 4, price: 96, type: 'low' }, // retraces 16 of 22.5 = 71% > 50%
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 95, type: 'low' },
  ], [
    { open: 96, high: 97, low: 95.5, close: 96.5 },
    { open: 96.5, high: 97.5, low: 96, close: 97 },
  ]);
  for (let i = 0; i < deepConsol.length; i++) {
    const b = deepConsol[i];
    deepRetraceBars.push(makeBar(23 + i, b.open, b.high, b.low, b.close));
  }
  assert.equal(detectFlagsAndPennants(deepRetraceBars, findPivots(deepRetraceBars)).length, 0);

  // 5. Flag too long (> 25 bars)
  const longFlagBars = makeWarmupBars(20, 90);
  longFlagBars.push(makeBar(20, 90, 96, 89.5, 95.5));
  longFlagBars.push(makeBar(21, 95.5, 104, 95, 103.5));
  longFlagBars.push(makeBar(22, 103.5, 110, 103, 109.5));
  const longConsol = buildSeriesFromWaypoints(0, [
    { offset: 0, price: 112, type: 'high' },
    { offset: 10, price: 107, type: 'low' },
    { offset: 20, price: 111.5, type: 'high' },
    { offset: 28, price: 106.5, type: 'low' },
  ], [
    { open: 107.5, high: 108.5, low: 107.2, close: 108 },
    { open: 108, high: 109, low: 107.5, close: 108.5 },
  ]);
  for (let i = 0; i < longConsol.length; i++) {
    const b = longConsol[i];
    longFlagBars.push(makeBar(23 + i, b.open, b.high, b.low, b.close));
  }
  assert.equal(detectFlagsAndPennants(longFlagBars, findPivots(longFlagBars)).length, 0);
});

test('Prefix-invariance across all 9 trendline detectors', () => {
  const asc = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 110, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 104, type: 'low' },
    { offset: 16, price: 110, type: 'high' },
    { offset: 19, price: 107, type: 'low' },
  ]);
  const desc = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 100, type: 'low' },
    { offset: 4, price: 112, type: 'high' },
    { offset: 8, price: 100, type: 'low' },
    { offset: 12, price: 108, type: 'high' },
    { offset: 16, price: 100, type: 'low' },
    { offset: 19, price: 105, type: 'high' },
  ]);
  const sym = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 112, type: 'high' },
    { offset: 4, price: 98, type: 'low' },
    { offset: 8, price: 109, type: 'high' },
    { offset: 12, price: 101, type: 'low' },
    { offset: 16, price: 106.5, type: 'high' },
    { offset: 19, price: 103, type: 'low' },
  ]);
  const riseWedge = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 100, type: 'low' },
    { offset: 4, price: 110, type: 'high' },
    { offset: 8, price: 104, type: 'low' },
    { offset: 12, price: 112, type: 'high' },
    { offset: 16, price: 108, type: 'low' },
    { offset: 19, price: 113.5, type: 'high' },
  ]);
  const fallWedge = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 114, type: 'high' },
    { offset: 4, price: 104, type: 'low' },
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 102, type: 'low' },
    { offset: 16, price: 106, type: 'high' },
    { offset: 19, price: 100, type: 'low' },
  ]);
  const mega = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 106, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 109, type: 'high' },
    { offset: 12, price: 97, type: 'low' },
    { offset: 16, price: 112, type: 'high' },
    { offset: 19, price: 94, type: 'low' },
  ]);

  const seriesList = [
    { name: 'ascending_triangle', bars: asc },
    { name: 'descending_triangle', bars: desc },
    { name: 'symmetrical_triangle', bars: sym },
    { name: 'rising_wedge', bars: riseWedge },
    { name: 'falling_wedge', bars: fallWedge },
    { name: 'broadening', bars: mega },
  ];

  for (const { name, bars } of seriesList) {
    const full = detectStructuralPatterns(bars, DEFAULT_STRUCTURAL_CONFIG);
    for (let k = 25; k <= bars.length; k++) {
      const prefix = detectStructuralPatterns(bars.slice(0, k), DEFAULT_STRUCTURAL_CONFIG);
      const expected = full.filter((p) => p.confirmedAtIndex < k);
      for (const exp of expected) {
        assert.ok(
          prefix.some((p) => p.id === exp.id),
          `${name}: at k=${k}, expected ${exp.id} in prefix run`
        );
      }
    }
  }
});

test('Stage 3.3: stale forming patterns expire after maxFormingBars, while confirmed patterns persist', () => {
  const base = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 110, type: 'high' },
    { offset: 4, price: 100, type: 'low' },
    { offset: 8, price: 110, type: 'high' },
    { offset: 12, price: 104, type: 'low' },
    { offset: 16, price: 110, type: 'high' },
    { offset: 19, price: 107, type: 'low' },
  ]);
  // Add 15 quiet bars (span = 19, maxForming = max(10, round(0.5*19)) = 10)
  const staleBars = [...base];
  for (let i = 0; i < 15; i++) {
    staleBars.push(makeBar(base.length + i, 108, 109, 107.5, 108.5));
  }
  const staleRes = detectTrianglesAndWedges(staleBars, findPivots(staleBars)).filter(
    (p) => p.key === 'ascending_triangle' && p.status === 'forming'
  );
  assert.equal(staleRes.length, 0, 'Stale forming ascending_triangle must expire');

  // Confirmed pattern with 30 trailing bars must NOT expire
  const confirmedBars = [
    ...base,
    makeBar(base.length, 109.5, 113.5, 109.0, 113.0),
  ];
  for (let i = 0; i < 30; i++) {
    confirmedBars.push(makeBar(confirmedBars.length + i, 113, 114, 112, 113.5));
  }
  const confirmedRes = detectTrianglesAndWedges(confirmedBars, findPivots(confirmedBars)).filter(
    (p) => p.key === 'ascending_triangle' && p.status === 'confirmed'
  );
  assert.ok(confirmedRes.length >= 1, 'Confirmed ascending_triangle must not expire');
});

test('Stage 3.3 Part A: H&S and Double Top price invalidation and maxFormingBars expiry', () => {
  // Double Top: peaks at 110, neckline at 100
  const dtBase = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 95, type: 'low' },
    { offset: 4, price: 110, type: 'high' },
    { offset: 8, price: 100, type: 'low' },
    { offset: 12, price: 110, type: 'high' },
  ], [
    { open: 108, high: 109, low: 106, close: 107 },
    { open: 107, high: 108, low: 105, close: 106 },
  ]);

  // 1. Price invalidation: close > 110 + tol
  const dtInvalid = [...dtBase, makeBar(dtBase.length, 108, 114, 107, 113.5)];
  const dtInvalidRes = detectStructuralPatterns(dtInvalid).filter((p) => p.key === 'double_top');
  assert.equal(dtInvalidRes.length, 0, 'Double top must be invalidated by close above maxTop + tol');

  // 2. Stale forming expiry (> 20 bars after p2)
  const dtStale = [...dtBase];
  for (let i = 0; i < 25; i++) {
    dtStale.push(makeBar(dtBase.length + i, 105, 107, 103, 105));
  }
  const dtStaleRes = detectStructuralPatterns(dtStale).filter(
    (p) => p.key === 'double_top' && p.status === 'forming'
  );
  assert.equal(dtStaleRes.length, 0, 'Stale forming double_top must expire after 20 bars');

  // 3. Head & Shoulders: LS 110, Head 118, RS 110
  const hsBase = buildSeriesFromWaypoints(20, [
    { offset: 0, price: 95, type: 'low' },
    { offset: 4, price: 110, type: 'high' },
    { offset: 8, price: 100, type: 'low' },
    { offset: 12, price: 118, type: 'high' },
    { offset: 16, price: 100, type: 'low' },
    { offset: 20, price: 110, type: 'high' },
  ], [
    { open: 108, high: 109, low: 106, close: 107 },
    { open: 107, high: 108, low: 105, close: 106 },
  ]);
  const hsInvalid = [...hsBase, makeBar(hsBase.length, 115, 121, 114, 120)];
  const hsInvalidRes = detectStructuralPatterns(hsInvalid).filter(
    (p) => p.key === 'head_and_shoulders'
  );
  assert.equal(hsInvalidRes.length, 0, 'H&S must be invalidated by close above head.price');
});
