import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildAnnualDividendsSeries,
  clearYahooDividendsCache,
  fetchYahooDividends,
} from '../src/server/yahooDividendsService';
import { DividendPerShareChart } from '../src/components/FundamentalsPanel';
import { FUNDAMENTALS_CARD_IDS, FOCUS_TO_CARD } from '../src/utils/fundamentalsCards';

const NOW_2026 = Date.UTC(2026, 11, 22); // 2026-12-22

test('buildAnnualDividendsSeries aggregates by calendar year, deduplicates, counts payments, and includes special dividends', () => {
  const events = [
    { exDate: '2024-02-09', amount: 0.24 },
    { exDate: '2024-02-09', amount: 0.24 }, // duplicate
    { exDate: '2024-05-10', amount: 0.25 },
    { exDate: '2024-08-12', amount: 0.25 },
    { exDate: '2024-11-08', amount: 0.25 },
    { exDate: '2024-12-01', amount: 1.0 },  // special dividend
    { exDate: '2025-02-10', amount: 0.25 },
    { exDate: '2025-05-12', amount: 0.26 },
    { exDate: '2025-08-11', amount: 0.26 },
    { exDate: '2025-11-10', amount: 0.26 },
  ];

  const { events: deduped, annual } = buildAnnualDividendsSeries(events, NOW_2026);
  assert.equal(deduped.length, 9);
  assert.equal(annual.length, 3); // 2024, 2025, 2026 YTD
  assert.equal(annual[0].year, 2024);
  assert.equal(annual[0].dps, 1.99);
  assert.equal(annual[0].paymentCount, 5);
  assert.equal(annual[0].yoyLabel, 'n/a');
  assert.equal(annual[1].year, 2025);
  assert.equal(annual[1].dps, 1.03);
  assert.equal(annual[1].paymentCount, 4);
  assert.equal(annual[2].label, '2026 YTD');
  assert.equal(annual[2].yoyLabel, 'YTD');
  assert.equal(annual[2].isCurrentYear, true);
  assert.equal(annual[2].isSuspended, false);
});

test('buildAnnualDividendsSeries drops potentially partial first year of rolling 10-year window', () => {
  // Cutoff for NOW_2026 (2026-12-22) is 2016-12-22 -> 2016 is partial and must be dropped
  const events = [
    { exDate: '2016-12-28', amount: 0.14 },
    { exDate: '2017-02-09', amount: 0.1425 },
    { exDate: '2017-05-11', amount: 0.1575 },
    { exDate: '2017-08-10', amount: 0.1575 },
    { exDate: '2017-11-10', amount: 0.1575 },
  ];

  const { annual } = buildAnnualDividendsSeries(events, NOW_2026);
  assert.equal(annual[0].year, 2017);
  assert.equal(annual.some((a) => a.year === 2016), false);
});

test('buildAnnualDividendsSeries fills intervening zero years, marks Suspended, and sets growth n/a after zero year', () => {
  const events = [
    { exDate: '2022-03-01', amount: 1.0 },
    { exDate: '2024-03-01', amount: 0.5 }, // newly initiated after 2023 suspension
    { exDate: '2025-03-01', amount: 0.6 }, // +20.0%
  ];

  const { annual } = buildAnnualDividendsSeries(events, NOW_2026);
  assert.deepEqual(
    annual.map((a) => ({ y: a.year, dps: a.dps, label: a.yoyLabel, susp: a.isSuspended, ytd: a.isCurrentYear })),
    [
      { y: 2022, dps: 1.0, label: 'n/a', susp: false, ytd: false },
      { y: 2023, dps: 0, label: 'Suspended', susp: true, ytd: false },
      { y: 2024, dps: 0.5, label: 'n/a', susp: false, ytd: false },
      { y: 2025, dps: 0.6, label: '+20.0%', susp: false, ytd: false },
      { y: 2026, dps: 0, label: 'YTD', susp: false, ytd: true },
    ]
  );
});

test('fetchYahooDividends caches ok and empty responses, never caches errors, and handles HTTP/malformed/network failures', async () => {
  clearYahooDividendsCache();
  let calls = 0;

  // 1. Valid response is cached
  const okFetch = async () => {
    calls++;
    return new Response(
      JSON.stringify({
        chart: {
          result: [{
            meta: { currency: 'USD' },
            events: {
              dividends: {
                '1739145600': { date: 1739145600, amount: 0.25 },
              },
            },
          }],
        },
      }),
      { status: 200 }
    );
  };
  const r1 = await fetchYahooDividends('AAPL', { nowMs: NOW_2026, fetchImpl: okFetch as any });
  const r2 = await fetchYahooDividends('AAPL', { nowMs: NOW_2026 + 1000, fetchImpl: okFetch as any });
  assert.equal(r1.status, 'ok');
  assert.equal(r2.status, 'ok');
  assert.equal(calls, 1);

  // 2. Empty valid response is cached as empty
  let emptyCalls = 0;
  const emptyFetch = async () => {
    emptyCalls++;
    return new Response(
      JSON.stringify({ chart: { result: [{ meta: { currency: 'USD' }, events: {} }] } }),
      { status: 200 }
    );
  };
  const e1 = await fetchYahooDividends('AMZN', { nowMs: NOW_2026, fetchImpl: emptyFetch as any });
  const e2 = await fetchYahooDividends('AMZN', { nowMs: NOW_2026 + 1000, fetchImpl: emptyFetch as any });
  assert.equal(e1.status, 'empty');
  assert.equal(e2.status, 'empty');
  assert.equal(emptyCalls, 1);

  // 3. HTTP error is NOT cached
  let errCalls = 0;
  const errFetch = async () => {
    errCalls++;
    return new Response('rate limited', { status: 429 });
  };
  const f1 = await fetchYahooDividends('ERR1', { nowMs: NOW_2026, fetchImpl: errFetch as any });
  const f2 = await fetchYahooDividends('ERR1', { nowMs: NOW_2026 + 1000, fetchImpl: errFetch as any });
  assert.equal(f1.status, 'error');
  assert.equal(f2.status, 'error');
  assert.equal(errCalls, 2);

  // 4. Malformed response is error
  const badFetch = async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 });
  const b1 = await fetchYahooDividends('BAD1', { nowMs: NOW_2026, fetchImpl: badFetch as any });
  assert.equal(b1.status, 'error');
});

test('DividendPerShareChart renders bars, YTD label, empty state, error state, and maintains QI isolation', () => {
  const { annual } = buildAnnualDividendsSeries(
    [
      { exDate: '2024-05-10', amount: 0.99 },
      { exDate: '2025-05-12', amount: 1.03 },
      { exDate: '2026-05-11', amount: 0.54 },
    ],
    NOW_2026
  );

  const okHtml = renderToStaticMarkup(
    React.createElement(DividendPerShareChart, { annual, status: 'ok', symbol: 'AAPL' })
  );
  assert.match(okHtml, /2024/);
  assert.match(okHtml, /2026 YTD/);
  assert.match(okHtml, /fill="#2ecc71"/);
  assert.match(okHtml, /fill="#ff9900"/);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(DividendPerShareChart, { annual: [], status: 'empty', symbol: 'AMZN' })
  );
  assert.match(emptyHtml, /No dividends reported/);

  const errHtml = renderToStaticMarkup(
    React.createElement(DividendPerShareChart, {
      annual: [],
      status: 'error',
      error: 'Yahoo timeout',
      symbol: 'AAPL',
    })
  );
  assert.match(errHtml, /Dividend Data Unavailable/);
  assert.doesNotMatch(errHtml, /No dividends reported/);

  assert.equal((FUNDAMENTALS_CARD_IDS as string[]).includes('chart-dividend-per-share'), false);
  assert.equal(Object.values(FOCUS_TO_CARD).includes('chart-dividend-per-share' as any), false);
});
