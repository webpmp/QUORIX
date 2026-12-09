import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  QiDataResilience,
  buildQiDataPlan,
  checkNumericGrounding,
} from '../src/server/qiData';
import { SourcesSection } from '../src/components/MessageView';

test('buildQiDataPlan maps intents to tools and returns empty plan for open-ended queries', () => {
  assert.deepEqual(buildQiDataPlan("Who are Tesla's main competitors in China?", ['TSLA']), []);
  assert.deepEqual(buildQiDataPlan("What is Elon Musk's role at Tesla?", ['TSLA']), []);
  assert.deepEqual(buildQiDataPlan('Describe NVDA', ['NVDA']), ['overview', 'quote', 'earnings', 'analyst']);
  assert.deepEqual(buildQiDataPlan('What are the main bull and bear risks for TSLA?', ['TSLA']), ['overview', 'quote', 'earnings', 'analyst']);
  assert.deepEqual(buildQiDataPlan('Compare NVDA and AMD', ['NVDA', 'AMD']), ['overview', 'quote', 'earnings', 'analyst']);
  assert.deepEqual(buildQiDataPlan('Explain how CPI impacts 10Y yields', []), ['macro']);
  assert.deepEqual(buildQiDataPlan('Latest news on AAPL', ['AAPL']), ['news']);
  assert.deepEqual(buildQiDataPlan('Analyze MSFT free cash flow and margin trends', ['MSFT']), ['overview', 'quote', 'earnings', 'analyst']);
});

test('QiDataResilience handles TTL cache, in-flight deduplication, breaker, and daily budget', async () => {
  const res = new QiDataResilience();
  let calls = 0;
  const fetcher = async () => {
    calls++;
    return { price: 100 };
  };

  // In-flight deduplication
  const [a, b] = await Promise.all([
    res.getOrFetch('quote:NVDA', 30_000, fetcher),
    res.getOrFetch('quote:NVDA', 30_000, fetcher),
  ]);
  assert.deepEqual(a, { price: 100 });
  assert.deepEqual(b, { price: 100 });
  assert.equal(calls, 1);

  // Breaker & budget
  const t0 = Date.UTC(2026, 11, 8, 18, 0, 0);
  assert.equal(res.isProviderAvailable('alphavantage', 1, t0), true);
  res.recordProviderSuccess('alphavantage', t0);
  assert.equal(res.isProviderAvailable('alphavantage', 1, t0), false);

  res.recordProviderFailure('yahoo', 60_000, t0);
  assert.equal(res.isProviderAvailable('yahoo', undefined, t0 + 10_000), false);
  assert.equal(res.isProviderAvailable('yahoo', undefined, t0 + 61_000), true);
});

test('checkNumericGrounding accepts matching/rounded numbers and rejects invented ones', () => {
  const ctx = 'Fed funds rate: 3.88%. 10Y yield: 5.01%. CPI YoY: 3.7%.';
  assert.equal(checkNumericGrounding('The 10Y yield is 5.01% [1] and CPI is 3.7%.', ctx).ok, true);
  assert.equal(checkNumericGrounding('The 10Y yield is 9.99% and CPI is 8.5%.', ctx).ok, false);
});

test('SourcesSection renders link-less rows without <a> tag', () => {
  const html = renderToStaticMarkup(
    React.createElement(SourcesSection, {
      expanded: true,
      links: [{ title: 'Alpha Vantage', domain: 'alphavantage.co' }],
    })
  );
  assert.equal(html.includes('Alpha Vantage'), true);
  assert.equal(html.includes('<a '), false);
});
