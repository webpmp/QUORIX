import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeOhlcChangePct,
  formatOhlcChangePct,
  formatOhlcLegendText,
  getOhlcDirection,
  pickOhlcLegendMode,
} from '../src/utils/ohlcLegend';

test('computeOhlcChangePct and formatOhlcChangePct format positive and negative changes', () => {
  const pctUp = computeOhlcChangePct(100, 101.2);
  assert.equal(formatOhlcChangePct(pctUp), '+1.2%');
  const pctDown = computeOhlcChangePct(100, 98.5);
  assert.equal(formatOhlcChangePct(pctDown), '-1.5%');
  assert.equal(computeOhlcChangePct(0, 100), null);
});

test('getOhlcDirection returns up when close >= open and down otherwise', () => {
  assert.equal(getOhlcDirection(100, 100), 'up');
  assert.equal(getOhlcDirection(100, 102), 'up');
  assert.equal(getOhlcDirection(100, 99), 'down');
});

test('formatOhlcLegendText formats full, short, and hidden modes', () => {
  const bar = { open: 334.1, high: 336.2, low: 333.8, close: 335.77 };
  assert.equal(
    formatOhlcLegendText(bar, 'full'),
    'O 334.10 H 336.20 L 333.80 C 335.77 +0.5%',
  );
  assert.equal(formatOhlcLegendText(bar, 'short'), 'C +0.5%');
  assert.equal(formatOhlcLegendText(bar, 'hidden'), '');
});

test('pickOhlcLegendMode collapses full -> short -> hidden based on available width', () => {
  assert.equal(pickOhlcLegendMode(400, 260, 70), 'full');
  assert.equal(pickOhlcLegendMode(120, 260, 70), 'short');
  assert.equal(pickOhlcLegendMode(50, 260, 70), 'hidden');
});
