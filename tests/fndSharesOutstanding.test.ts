import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  evaluateAnnualShareContinuity,
  type SplitEvent,
} from '../src/utils/shareContinuityGuard';
import { DilutedSharesChart } from '../src/components/FundamentalsPanel';
import { fetchYahooSplitHistory } from '../src/server/threeSpreadService';
import { FUNDAMENTALS_CARD_IDS, FOCUS_TO_CARD } from '../src/utils/fundamentalsCards';
import type { FundamentalsPeriodItem } from '../src/types';

function makeAnnual(
  fy: number,
  periodEnd: string,
  diluted: number | null,
  basic: number | null = null
): FundamentalsPeriodItem {
  return {
    periodLabel: `FY${fy}`,
    fiscalYear: fy,
    fiscalQuarter: null,
    periodEnd,
    revenue: null,
    netIncome: null,
    epsDiluted: null,
    grossMargin: null,
    operatingMargin: null,
    netMargin: null,
    roe: null,
    roic: null,
    cfo: null,
    capex: null,
    fcf: null,
    sbc: null,
    dividendsPaid: null,
    shareRepurchases: null,
    sharesBasic: basic,
    sharesDiluted: diluted,
    cashAndEquivalents: null,
    totalDebt: null,
    currentRatio: null,
    debtToEquity: null,
  };
}

test('NVDA-like 4x and 10x discontinuities cut newest-to-oldest at first break', () => {
  const periods = [
    makeAnnual(2019, '2019-01-27', 0.625e9, 0.608e9),
    makeAnnual(2020, '2020-01-26', 2.472e9, 2.439e9),
    makeAnnual(2021, '2021-01-31', 2.510e9, 2.467e9),
    makeAnnual(2022, '2022-01-30', 2.535e9, 2.496e9),
    makeAnnual(2023, '2023-01-29', 25.070e9, 24.870e9),
    makeAnnual(2024, '2024-01-28', 24.940e9, 24.690e9),
    makeAnnual(2025, '2025-01-26', 24.804e9, 24.555e9),
  ];
  const splits: SplitEvent[] = [
    { date: '2021-07-20', ratio: 4 },
    { date: '2024-06-10', ratio: 10 },
  ];

  const res = evaluateAnnualShareContinuity(periods, splits, true);
  assert.equal(res.cutoffType, 'split');
  assert.equal(res.omittedCount, 4); // FY2019-FY2022 omitted
  assert.equal(res.cutoffNote, 'FY2019–FY2022 omitted: not split-adjusted');
  assert.deepEqual(
    res.points.map((p) => p.period.fiscalYear),
    [2023, 2024, 2025]
  );
  assert.match(res.cutoffReason || '', /Split-related discontinuity/);
});

test('AMZN-like 20x discontinuity cuts older pre-split years', () => {
  const periods = [
    makeAnnual(2019, '2019-12-31', 0.504e9),
    makeAnnual(2020, '2020-12-31', 10.198e9),
    makeAnnual(2021, '2021-12-31', 10.296e9),
  ];
  const splits: SplitEvent[] = [{ date: '2022-06-06', ratio: 20 }];
  const res = evaluateAnnualShareContinuity(periods, splits, true);
  assert.equal(res.cutoffType, 'split');
  assert.equal(res.omittedCount, 1);
  assert.deepEqual(
    res.points.map((p) => p.period.fiscalYear),
    [2020, 2021]
  );
});

test('AAPL-like already-restated series keeps all years across split date', () => {
  const periods = [
    makeAnnual(2019, '2019-09-28', 18.596e9, 18.471e9),
    makeAnnual(2020, '2020-09-26', 17.528e9, 17.352e9),
    makeAnnual(2021, '2021-09-25', 16.865e9, 16.701e9),
  ];
  const splits: SplitEvent[] = [{ date: '2020-08-31', ratio: 4 }];
  const res = evaluateAnnualShareContinuity(periods, splits, true);
  assert.equal(res.cutoffType, 'none');
  assert.equal(res.omittedCount, 0);
  assert.equal(res.points.length, 3);
  assert.equal(res.points[0].spread, 18.596e9 - 18.471e9);
  assert.equal(res.points[0].yoyLabel, 'n/a');
  assert.ok(res.points[1].yoyPct !== null && res.points[1].yoyPct < 0);
});

test('Missing year is not a break, does not interpolate, and suppresses YoY across gap', () => {
  const periods = [
    makeAnnual(2022, '2022-12-31', 10.0e9),
    makeAnnual(2024, '2024-12-31', 9.8e9),
    makeAnnual(2025, '2025-12-31', 9.6e9),
  ];
  const res = evaluateAnnualShareContinuity(periods, [], true);
  assert.equal(res.omittedCount, 0);
  assert.equal(res.points.length, 3);
  assert.equal(res.points[1].yoyLabel, 'n/a'); // gap 2022 -> 2024
  assert.equal(res.points[2].yoyLabel, '-2.04%'); // 2024 -> 2025
});

test('Unverified split history still enforces threshold and explicitly qualifies warning', () => {
  const periods = [
    makeAnnual(2022, '2022-12-31', 2.0e9),
    makeAnnual(2023, '2023-12-31', 20.0e9),
    makeAnnual(2024, '2024-12-31', 19.5e9),
  ];
  const res = evaluateAnnualShareContinuity(periods, [], false);
  assert.equal(res.cutoffType, 'unexplained');
  assert.equal(res.omittedCount, 1);
  assert.equal(res.cutoffNote, 'FY2022 omitted: unexplained share jump (splits unverified)');
  assert.match(res.cutoffReason || '', /split history could not be verified/);
});

test('DilutedSharesChart renders bars, warning banner, empty state, and maintains QI isolation', () => {
  const periods = [
    makeAnnual(2022, '2022-01-30', 2.535e9),
    makeAnnual(2023, '2023-01-29', 25.070e9, 24.870e9),
    makeAnnual(2024, '2024-01-28', 24.940e9, 24.690e9),
  ];
  const html = renderToStaticMarkup(
    React.createElement(DilutedSharesChart, {
      periods,
      symbol: 'NVDA',
      splits: [{ date: '2024-06-10', ratio: 10 }],
      splitsVerified: true,
    })
  );
  assert.match(html, /fill="#38bdf8"/);
  assert.match(html, /FY2022 omitted: not split-adjusted/);
  const svgPart = html.slice(html.indexOf('<svg'));
  assert.doesNotMatch(svgPart, /FY2022/);
  assert.equal((svgPart.match(/fill="#38bdf8"/g) || []).length, 2);
  // FY2024 has YoY change vs FY2023 (-0.52%) rendered in tooltip orange (#ff9900); first retained year omits n/a label
  assert.match(svgPart, /fill="#ff9900" font-size="12">-0\.52%<\/text>/);
  assert.match(html, /text-\[#a1a1aa\][^>]*>FY2022 omitted: not split-adjusted/);
  assert.doesNotMatch(svgPart, />n\/a<\/text>/);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(DilutedSharesChart, { periods: [], symbol: 'EMPTY' })
  );
  assert.match(emptyHtml, /No annual diluted share-count history available/);

  assert.equal((FUNDAMENTALS_CARD_IDS as string[]).includes('chart-shares-outstanding'), false);
  assert.equal(Object.values(FOCUS_TO_CARD).includes('chart-shares-outstanding' as any), false);
});

test('fetchYahooSplitHistory handles verified splits, no-split valid response, and failed/malformed responses', async () => {
  const verified = await fetchYahooSplitHistory('NVDA', (async () =>
    new Response(
      JSON.stringify({
        chart: {
          result: [{
            events: {
              splits: {
                '1717977600': { date: 1717977600, numerator: 10, denominator: 1 },
              },
            },
          }],
        },
      }),
      { status: 200 }
    )) as any);
  assert.equal(verified.splitsVerified, true);
  assert.equal(verified.splits.length, 1);
  assert.equal(verified.splits[0].ratio, 10);

  const noSplit = await fetchYahooSplitHistory('MSFT', (async () =>
    new Response(JSON.stringify({ chart: { result: [{ events: {} }] } }), { status: 200 })) as any);
  assert.equal(noSplit.splitsVerified, true);
  assert.equal(noSplit.splits.length, 0);

  const failed = await fetchYahooSplitHistory('ERR', (async () =>
    new Response('error', { status: 503 })) as any);
  assert.equal(failed.splitsVerified, false);
  assert.equal(failed.splits.length, 0);

  const malformed = await fetchYahooSplitHistory('BAD', (async () =>
    new Response(JSON.stringify({ unexpected: true }), { status: 200 })) as any);
  assert.equal(malformed.splitsVerified, false);
  assert.equal(malformed.splits.length, 0);
});
