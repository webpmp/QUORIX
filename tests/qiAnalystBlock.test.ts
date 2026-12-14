import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQiAnalystBlockItem } from '../src/utils/qiAnalyst';

test('AAPL analyst block payload: BUY, mean 2.48, 44 analysts, no Yahoo note when matching', () => {
  const item = buildQiAnalystBlockItem({
    ticker: 'AAPL',
    summary: {
      price: { shortName: 'Apple Inc.' },
      recommendationTrend: {
        trend: [{ period: '0m', strongBuy: 6, buy: 20, hold: 12, sell: 3, strongSell: 3 }],
      },
      financialData: {
        recommendationKey: 'buy',
        recommendationMean: { raw: 2.16 },
        numberOfAnalystOpinions: { raw: 38 },
        targetMeanPrice: { raw: 349.41 },
      },
    },
    chart: { price: 338.65 },
  });
  assert.ok(item);
  assert.equal(item.ticker, 'AAPL');
  assert.equal(item.label, 'BUY');
  assert.equal(item.total, 44);
  assert.ok(Math.abs(item.mean - 2.47727) < 0.01);
  assert.equal(item.yahooConsensus, null);
  assert.match(item.summaryLine, /AAPL consensus: BUY \(mean 2\.48 on a 1-5 scale/);
  assert.doesNotMatch(item.summaryLine, /Yahoo publishes a separate consensus/);
});

test('MU analyst block payload: BUY, mean 1.94, 49 analysts, includes Yahoo STRONG BUY note', () => {
  const item = buildQiAnalystBlockItem({
    ticker: 'MU',
    summary: {
      price: { shortName: 'Micron Technology, Inc.' },
      recommendationTrend: {
        trend: [{ period: '0m', strongBuy: 8, buy: 36, hold: 5, sell: 0, strongSell: 0 }],
      },
      financialData: {
        recommendationKey: 'strong_buy',
        recommendationMean: { raw: 1.37 },
        numberOfAnalystOpinions: { raw: 45 },
        targetMeanPrice: { raw: 1420.58 },
      },
    },
    chart: { price: 756.75 },
    isBuyAdviceQuery: true,
  });
  assert.ok(item);
  assert.equal(item.label, 'BUY');
  assert.equal(item.total, 49);
  assert.deepEqual(item.yahooConsensus, { label: 'STRONG BUY', mean: 1.37, analystCount: 45 });
  assert.match(item.summaryLine, /Yahoo publishes a separate consensus of STRONG BUY \(1\.37, 45 analysts\)/);
  assert.match(item.adviceNote || '', /not personal investment advice/);
});

test('returns null when 0m counts are missing or total === 0 (triggers text fallback)', () => {
  const item = buildQiAnalystBlockItem({
    ticker: 'XYZ',
    summary: {
      recommendationTrend: {
        trend: [{ period: '0m', strongBuy: 0, buy: 0, hold: 0, sell: 0, strongSell: 0 }],
      },
    },
    chart: null,
  });
  assert.equal(item, null);
});
