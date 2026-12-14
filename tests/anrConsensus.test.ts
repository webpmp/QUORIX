import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAnrConsensus, formatAnrConsensusDisplay } from '../src/utils/anrConsensus';

test('MU counts (8/36/5/0/0) -> BUY with mean ~1.94', () => {
  const res = computeAnrConsensus({
    strongBuy: 8,
    buy: 36,
    hold: 5,
    sell: 0,
    strongSell: 0,
  });
  assert.equal(res.total, 49);
  assert.equal(res.label, 'BUY');
  assert.ok(res.mean !== null && Math.abs(res.mean - 95 / 49) < 1e-9);
  assert.equal(formatAnrConsensusDisplay(res), 'BUY · 1.94');
});

test('all Strong Buy -> STRONG BUY with mean 1.00', () => {
  const res = computeAnrConsensus({
    strongBuy: 12,
    buy: 0,
    hold: 0,
    sell: 0,
    strongSell: 0,
  });
  assert.equal(res.total, 12);
  assert.equal(res.label, 'STRONG BUY');
  assert.equal(res.mean, 1);
  assert.equal(formatAnrConsensusDisplay(res), 'STRONG BUY · 1.00');
});

test('boundary mean === 1.5 -> STRONG BUY', () => {
  const res = computeAnrConsensus({
    strongBuy: 1,
    buy: 1,
    hold: 0,
    sell: 0,
    strongSell: 0,
  });
  assert.equal(res.mean, 1.5);
  assert.equal(res.label, 'STRONG BUY');
});

test('boundary mean === 2.5 -> BUY', () => {
  const res = computeAnrConsensus({
    strongBuy: 0,
    buy: 1,
    hold: 1,
    sell: 0,
    strongSell: 0,
  });
  assert.equal(res.mean, 2.5);
  assert.equal(res.label, 'BUY');
});

test('new report line format separates RECOMMENDATION, MEAN, and ANALYST COUNT', () => {
  const res = computeAnrConsensus({
    strongBuy: 8,
    buy: 36,
    hold: 5,
    sell: 0,
    strongSell: 0,
  });
  const line = `RECOMMENDATION : ${res.label}${
    res.mean !== null ? `  |  MEAN: ${res.mean.toFixed(2)} (1=STRONG BUY, 5=STRONG SELL)` : ''
  }  |  ANALYST COUNT: ${res.total}`;
  assert.equal(
    line,
    'RECOMMENDATION : BUY  |  MEAN: 1.94 (1=STRONG BUY, 5=STRONG SELL)  |  ANALYST COUNT: 49'
  );
  const recMatch = line.match(/RECOMMENDATION\s*:\s*([A-Z_ -]+?)(?:\s*\||\r?\n|$)/i);
  assert.equal(recMatch?.[1]?.trim(), 'BUY');
});

test('zero analysts -> N/A', () => {
  const res = computeAnrConsensus({
    strongBuy: 0,
    buy: 0,
    hold: 0,
    sell: 0,
    strongSell: 0,
  });
  assert.equal(res.total, 0);
  assert.equal(res.mean, null);
  assert.equal(res.label, 'N/A');
  assert.equal(formatAnrConsensusDisplay(res), 'N/A');
});
