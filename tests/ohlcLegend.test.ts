import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeOhlcChangePct,
  formatOhlcChangePct,
  formatOhlcLegendText,
  getOhlcDirection,
  pickIdleLegendBar,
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

test('pickOhlcLegendMode collapses full -> short -> hidden at 300/72 boundaries', () => {
  assert.equal(pickOhlcLegendMode(300, 300, 72), 'full');
  assert.equal(pickOhlcLegendMode(299, 300, 72), 'short');
  assert.equal(pickOhlcLegendMode(72, 300, 72), 'short');
  assert.equal(pickOhlcLegendMode(71, 300, 72), 'hidden');
});

test('pickIdleLegendBar skips trailing zero-volume bars and uses previous close', () => {
  const bars = [
    { open: 100, high: 102, low: 99, close: 100, volume: 1000 },
    { open: 100, high: 105, low: 100, close: 104, volume: 2000 },
    { open: 104, high: 104, low: 104, close: 104, volume: 0 },
  ];
  const picked = pickIdleLegendBar(bars);
  assert.ok(picked);
  assert.equal(picked.bar.close, 104);
  assert.equal(picked.prevClose, 100);
  assert.equal(
    formatOhlcLegendText(picked.bar, 'full', picked.prevClose),
    'O 100.00 H 105.00 L 100.00 C 104.00 +4.0%',
  );
});

test('pickOhlcLegendMode uses header room rather than shrink-wrapped left container clientWidth', () => {
  const shrinkWrappedLeftClientW = 79;
  const headerW = 1076;
  const rightControlsW = 120;
  const nonLegendW = 91; // 79px + 12px gap
  const availableW = Math.max(0, headerW - rightControlsW - nonLegendW);
  assert.ok(shrinkWrappedLeftClientW < nonLegendW);
  assert.equal(pickOhlcLegendMode(availableW, 300, 72), 'full');
});
