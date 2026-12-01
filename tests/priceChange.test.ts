import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePriceChange,
  formatPriceChangeLine,
  getPriceChangeColorClass,
  resolveYahooPriorRegularClose,
} from '../src/utils/priceChange.ts';

test('Part B: computePriceChange calculates positive, negative, and zero changes accurately', () => {
  const up = computePriceChange(108.6, 106.46);
  assert.ok(up);
  assert.equal(Number(up.change.toFixed(2)), 2.14);
  assert.equal(Number(up.changePercent.toFixed(2)), 2.01);
  assert.equal(formatPriceChangeLine(up.change, up.changePercent), '+2.14 (+2.01%)');
  assert.equal(getPriceChangeColorClass(up.change), 'text-[#00ff00]');

  const down = computePriceChange(104.32, 106.46);
  assert.ok(down);
  assert.equal(Number(down.change.toFixed(2)), -2.14);
  assert.equal(Number(down.changePercent.toFixed(2)), -2.01);
  assert.equal(formatPriceChangeLine(down.change, down.changePercent), '-2.14 (-2.01%)');
  assert.equal(getPriceChangeColorClass(down.change), 'text-[#ff4444]');

  const flat = computePriceChange(100, 100);
  assert.ok(flat);
  assert.equal(flat.change, 0);
  assert.equal(flat.changePercent, 0);
  assert.equal(formatPriceChangeLine(flat.change, flat.changePercent), '0.00 (0.00%)');
  assert.equal(getPriceChangeColorClass(flat.change), 'text-zinc-300');
});

test('Part B: computePriceChange guards missing, NaN, zero, and negative previous close or price', () => {
  assert.equal(computePriceChange(150, null), null);
  assert.equal(computePriceChange(150, undefined), null);
  assert.equal(computePriceChange(150, 0), null);
  assert.equal(computePriceChange(150, -10), null);
  assert.equal(computePriceChange(150, Number.NaN), null);
  assert.equal(computePriceChange(null, 150), null);
  assert.equal(computePriceChange(0, 150), null);

  assert.equal(formatPriceChangeLine(null, null), '--');
  assert.equal(formatPriceChangeLine(undefined, undefined), '--');
  assert.equal(getPriceChangeColorClass(null), 'text-zinc-300');
  assert.equal(getPriceChangeColorClass(undefined), 'text-zinc-300');
});

test('Part B: formatPriceChangeLine avoids -0.00 on tiny negative deltas', () => {
  assert.equal(formatPriceChangeLine(-0.001, -0.0005), '0.00 (0.00%)');
  assert.equal(getPriceChangeColorClass(-0.001), 'text-zinc-300');
});

test('Part B: resolveYahooPriorRegularClose avoids stale multi-day chartPreviousClose', () => {
  // Case 1: previousClose present alongside stale 5-day chartPreviousClose
  assert.equal(
    resolveYahooPriorRegularClose({
      meta: {
        previousClose: 358.54,
        chartPreviousClose: 342.56,
        regularMarketTime: Date.UTC(2026, 10, 30, 21, 0, 0) / 1000,
        exchangeTimezoneName: 'America/New_York',
      },
    }),
    358.54
  );

  // Case 2: previousClose omitted, derives prior trading day regular close from bars instead of 5d chartPreviousClose
  const priorDayCloseTs = Date.UTC(2026, 10, 27, 17, 30, 0) / 1000;
  const currentDayTs = Date.UTC(2026, 10, 30, 15, 30, 0) / 1000;
  assert.equal(
    resolveYahooPriorRegularClose({
      meta: {
        chartPreviousClose: 342.56,
        regularMarketTime: Date.UTC(2026, 10, 30, 21, 0, 0) / 1000,
        exchangeTimezoneName: 'America/New_York',
      },
      timestamp: [
        Date.UTC(2026, 10, 25, 20, 30, 0) / 1000,
        priorDayCloseTs,
        currentDayTs,
      ],
      indicators: {
        quote: [{ close: [355.58, 358.54, 354.0] }],
      },
    }),
    358.54
  );

  // Case 3: regularMarketPreviousClose takes top priority when present
  assert.equal(
    resolveYahooPriorRegularClose({
      meta: {
        regularMarketPreviousClose: 359.0,
        previousClose: 358.54,
        chartPreviousClose: 342.56,
      },
    }),
    359.0
  );
});
