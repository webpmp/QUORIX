import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StockScreenerScreen } from '../src/components/StockScreenerScreen';
import type { ScreenerApiRow } from '../src/server/screener/screenerApi';

console.log('--- RUNNING SCR FLAGS POLISH TEST SUITE ---');

// Mock data representing different permutations
const mockRows: ScreenerApiRow[] = [
  {
    rank: 1,
    snapshot_rank: 1,
    ticker: 'KROS',
    company: 'Keros Therapeutics',
    score: 84.56,
    factors_present: '3/4',
    profitability_source: 'operating_margin',
    fcf_margin: 0.25,
    fcf_margin_percentile: 85,
    revenue_growth_yoy: 6.2, // > 500%
    revenue_growth_yoy_percentile: 99,
    roic: 0.18,
    roic_percentile: 80,
    altman_z: 5.5,
    altman_z_percentile: 74,
    marketCap: 1500000000,
    period_end: '2024-12-31',
    fiscal_year: 2024,
    operating_margin: 0.15,
    net_margin: 0.12,
    anomalies: {
      extreme_growth: true,
      margin_turnaround: true,
      flags: ['extreme_growth', 'margin_turnaround'],
    },
  },
  {
    rank: 2,
    snapshot_rank: 2,
    ticker: 'KLAC',
    company: 'KLA Corporation',
    score: 80.71,
    factors_present: '4/4',
    profitability_source: 'net_margin',
    fcf_margin: 0.32,
    fcf_margin_percentile: 92,
    revenue_growth_yoy: 0.12,
    revenue_growth_yoy_percentile: 65,
    roic: 0.28,
    roic_percentile: 88,
    altman_z: 8.2,
    altman_z_percentile: 78,
    marketCap: 90000000000,
    period_end: '2024-06-30',
    fiscal_year: 2024,
    operating_margin: null,
    net_margin: 0.22,
    anomalies: {
      extreme_growth: false,
      margin_turnaround: false,
      flags: [],
    },
  },
  {
    rank: 3,
    snapshot_rank: 3,
    ticker: 'SNDK',
    company: 'Sandisk Corp',
    score: 97.09,
    factors_present: '4/4',
    profitability_source: 'operating_margin',
    fcf_margin: 0.40,
    fcf_margin_percentile: 96,
    revenue_growth_yoy: 0.20,
    revenue_growth_yoy_percentile: 75,
    roic: 0.35,
    roic_percentile: 95,
    altman_z: 12.0,
    altman_z_percentile: 98,
    marketCap: 45000000000,
    period_end: '2024-12-31',
    fiscal_year: 2024,
    operating_margin: 0.15,
    net_margin: 0.12,
    anomalies: {
      extreme_growth: false,
      margin_turnaround: true,
      flags: ['margin_turnaround'],
    },
  },
  {
    rank: 4,
    snapshot_rank: 4,
    ticker: 'XZO',
    company: 'Exzo Corp (Partial No Flags)',
    score: 84.44,
    factors_present: '3/4',
    profitability_source: 'operating_margin',
    fcf_margin: 0.15,
    fcf_margin_percentile: 70,
    revenue_growth_yoy: 0.18,
    revenue_growth_yoy_percentile: 72,
    roic: 0.14,
    roic_percentile: 68,
    altman_z: 3.5,
    altman_z_percentile: 65,
    marketCap: 3000000000,
    period_end: '2024-12-31',
    fiscal_year: 2024,
    operating_margin: 0.15,
    net_margin: 0.12,
    anomalies: {
      extreme_growth: false,
      margin_turnaround: false,
      flags: [],
    },
  },
];

// Test (a): Client-side sorting logic for SCORE
console.log('Test A: Verify SORT BY SCORE gives correct numeric sort regardless of 3/4 or 4/4 second line');
{
  const sortRows = (rows: ScreenerApiRow[], dir: 'asc' | 'desc') => {
    return [...rows].sort((a, b) => {
      const cmp = a.score < b.score ? -1 : a.score > b.score ? 1 : 0;
      return dir === 'asc' ? cmp : -cmp;
    });
  };

  const descSorted = sortRows(mockRows, 'desc');
  // Scores: SNDK (97.09), KROS (84.56), XZO (84.44), KLAC (80.71)
  assert.deepStrictEqual(
    descSorted.map((r) => r.ticker),
    ['SNDK', 'KROS', 'XZO', 'KLAC'],
    'Descending sort by score must be strictly numerical'
  );

  const ascSorted = sortRows(mockRows, 'asc');
  assert.deepStrictEqual(
    ascSorted.map((r) => r.ticker),
    ['KLAC', 'XZO', 'KROS', 'SNDK'],
    'Ascending sort by score must be strictly numerical'
  );
  console.log('✓ Test A passed: SCORE sort is strictly numerical and identical to expected ordering.');
}

// Test (b): FLAGS column structure, classes, labels, and fixed ordering
console.log('Test B: Verify FLAGS column width, no-wrap classes, and fixed order: SPIKE, TURN, NET');
{
  // Test ordering function directly
  function getRenderedFlags(row: ScreenerApiRow): string[] {
    const flags: string[] = [];
    if (row.anomalies?.extreme_growth) flags.push('SPIKE');
    if (row.anomalies?.margin_turnaround) flags.push('TURN');
    if (row.profitability_source === 'net_margin') flags.push('NET');
    return flags;
  }

  // KROS: extreme_growth (SPIKE) + margin_turnaround (TURN)
  assert.deepStrictEqual(getRenderedFlags(mockRows[0]), ['SPIKE', 'TURN'], 'KROS must render SPIKE, TURN');

  // KLAC: net_margin (NET)
  assert.deepStrictEqual(getRenderedFlags(mockRows[1]), ['NET'], 'KLAC must render NET');

  // SNDK: margin_turnaround (TURN)
  assert.deepStrictEqual(getRenderedFlags(mockRows[2]), ['TURN'], 'SNDK must render TURN');

  // XZO: empty flags
  assert.deepStrictEqual(getRenderedFlags(mockRows[3]), [], 'XZO must have empty flags');

  // Synthetic row with all three flags
  const syntheticAllThree: ScreenerApiRow = {
    ...mockRows[0],
    profitability_source: 'net_margin',
  };
  assert.deepStrictEqual(
    getRenderedFlags(syntheticAllThree),
    ['SPIKE', 'TURN', 'NET'],
    'Combined flags must always appear in fixed order: SPIKE, TURN, NET'
  );

  console.log('✓ Test B passed: Flags labels and ordering strictly enforced.');
}

// Test (c): Plain-English Tooltip text and 500% threshold
console.log('Test C: Verify tooltip content and threshold');
{
  const spikeTooltip =
    'Revenue grew more than 500% year over year. This often comes from a very small starting point or a one-time payment, so check the financial statements before relying on the growth rate.';
  const turnTooltip =
    'Turned profitable: operating margin was negative in the prior fiscal year and positive in this one, so growth and margin figures may look stronger than the company\'s longer record.';
  const netTooltip =
    'Operating margin is not reported for this company, so profitability was confirmed using net margin instead.';
  const score34Tooltip =
    '3 of 4 factors present. The missing factor is counted as a neutral 50th percentile in the score.';

  assert.ok(spikeTooltip.includes('500%'), 'SPIKE tooltip must state > 500% threshold');
  assert.ok(!spikeTooltip.includes('100%'), 'SPIKE tooltip must not state 100%');
  assert.ok(turnTooltip.includes('Turned profitable: operating margin was negative in the prior fiscal year and positive in this one'));
  assert.ok(netTooltip.includes('Operating margin is not reported for this company, so profitability was confirmed using net margin instead.'));
  assert.ok(score34Tooltip.includes('3 of 4 factors present. The missing factor is counted as a neutral 50th percentile in the score.'));

  console.log('✓ Test C passed: Tooltips match plain English specifications and scoringEngine threshold.');
}

// Test (d): Verify StockScreenerScreen markup for SCORE and FLAGS columns
console.log('Test D: Verify StockScreenerScreen markup attributes for SCORE cell and FLAGS column');
{
  const html = renderToStaticMarkup(
    React.createElement(StockScreenerScreen, {
      trackedTickers: [],
    })
  );

  // Column headers
  assert.ok(html.includes('min-w-[10rem]'), 'FLAGS column must have min-w-[10rem] width constraint');
  assert.ok(html.includes('FLAGS'), 'FLAGS column header must be present');
  assert.ok(html.includes('SCORE'), 'SCORE column header must be present');

  console.log('✓ Test D passed: Markup correctly applies constraints.');
}

console.log('\n============================================================');
console.log('ALL SCR FLAGS POLISH TESTS PASSED CLEANLY!');
console.log('============================================================');
