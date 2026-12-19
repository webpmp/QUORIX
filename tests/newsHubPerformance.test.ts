import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTickerPerformanceFromDailyBars } from '../src/utils/newsSentiment';

test('computeTickerPerformanceFromDailyBars computes 1D, 5D, and 1M from daily bars', () => {
  // 22 daily bars: index 0 = 100, index 16 (5D prior) = 110, index 20 (1D prior) = 120, index 21 (latest) = 132
  const bars = Array.from({ length: 22 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    close: 100 + i,
  }));
  bars[0].close = 100;
  bars[16].close = 110;
  bars[20].close = 120;
  bars[21].close = 132;

  const perf = computeTickerPerformanceFromDailyBars(bars);
  assert.ok(perf);
  assert.ok(Math.abs((perf.return1D ?? 0) - 10) < 1e-6); // (132 - 120) / 120 = 10%
  assert.ok(Math.abs((perf.return5D ?? 0) - 20) < 1e-6); // (132 - 110) / 110 = 20%
  assert.ok(Math.abs((perf.return1M ?? 0) - 32) < 1e-6); // (132 - 100) / 100 = 32%
});

test('computeTickerPerformanceFromDailyBars falls back to earliest bar when fewer than 22 daily bars exist (e.g. ANT with 21 bars)', () => {
  const bars = Array.from({ length: 21 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    close: 80 + i * 2,
  }));
  // latest = 120, 1D prior = 118, 5D prior (index 15) = 110, earliest (index 0) = 80
  const perf = computeTickerPerformanceFromDailyBars(bars);
  assert.ok(perf);
  assert.ok(Math.abs((perf.return1D ?? 0) - ((120 - 118) / 118) * 100) < 1e-6);
  assert.ok(Math.abs((perf.return5D ?? 0) - ((120 - 110) / 110) * 100) < 1e-6);
  assert.ok(Math.abs((perf.return1M ?? 0) - ((120 - 80) / 80) * 100) < 1e-6);
});

test('computeTickerPerformanceFromDailyBars returns null when fewer than 2 valid bars exist', () => {
  assert.equal(computeTickerPerformanceFromDailyBars([]), null);
  assert.equal(computeTickerPerformanceFromDailyBars([{ date: '2026-12-18', close: 100 }]), null);
  assert.equal(
    computeTickerPerformanceFromDailyBars([
      { date: '2026-12-17', close: Number.NaN },
      { date: '2026-12-18', close: 100 },
    ]),
    null
  );
});

import {
  buildCardPerformanceFromDailyBars,
  resolveCardPerformance,
} from '../src/utils/newsSentiment';

test('buildCardPerformanceFromDailyBars derives percentage and sparkline from the same daily bars', () => {
  const bars = Array.from({ length: 15 }, (_, i) => ({
    date: `2026-12-${String(i + 1).padStart(2, '0')}`,
    close: 100 + i * 2,
  }));
  // prev1D = 126, last = 128 -> +1.5873%
  const snap = buildCardPerformanceFromDailyBars(bars);
  assert.ok(snap);
  assert.equal(snap.sparkline.length, 12);
  assert.equal(snap.sparkline[snap.sparkline.length - 1], 128);
  assert.ok(Math.abs(snap.changePercent - ((128 - 126) / 126) * 100) < 1e-6);
});

test('buildCardPerformanceFromDailyBars returns null for missing, invalid, or insufficient history', () => {
  assert.equal(buildCardPerformanceFromDailyBars([]), null);
  assert.equal(buildCardPerformanceFromDailyBars([{ date: '2026-12-18', close: 100 }]), null);
  assert.equal(
    buildCardPerformanceFromDailyBars([
      { date: '2026-12-17', close: 0 },
      { date: '2026-12-18', close: 100 },
    ]),
    null
  );
  assert.equal(
    buildCardPerformanceFromDailyBars([
      { date: '2026-12-17', close: Number.NaN },
      { date: '2026-12-18', close: 100 },
    ]),
    null
  );
});

test('resolveCardPerformance associates data strictly with current primaryTicker and rejects fabricated 0.0% without sparkline', () => {
  const stocks = {
    MSFT: { changePercent: 0, history: [] },
    AAPL: { changePercent: 2.75, history: [{ close: 220 }, { close: 226 }] },
  };
  const cardPerfMap = {
    COP: { changePercent: 1.4, sparkline: [98, 99.4] },
    JPM: null,
  };

  // MSFT has 0.0% but no sparkline -> must not display fabricated 0.0%
  assert.deepEqual(resolveCardPerformance('MSFT', stocks, cardPerfMap), {
    changePercent: undefined,
    sparkline: undefined,
  });

  // AAPL has valid stocks data -> preserved
  assert.deepEqual(resolveCardPerformance('AAPL', stocks, cardPerfMap), {
    changePercent: 2.75,
    sparkline: [220, 226],
  });

  // COP resolved from cardPerfMap
  assert.deepEqual(resolveCardPerformance('COP', stocks, cardPerfMap), {
    changePercent: 1.4,
    sparkline: [98, 99.4],
  });

  // JPM failed/missing -> undefined, never substitutes another ticker
  assert.deepEqual(resolveCardPerformance('JPM', stocks, cardPerfMap), {
    changePercent: undefined,
    sparkline: undefined,
  });

  // Changing primaryTicker from AAPL to COP or JPM never leaks AAPL data
  assert.deepEqual(resolveCardPerformance('COP', stocks, cardPerfMap).changePercent, 1.4);
  assert.deepEqual(resolveCardPerformance('JPM', stocks, cardPerfMap).changePercent, undefined);
});
