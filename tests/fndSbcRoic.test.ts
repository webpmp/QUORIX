import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { computeSbcPctOfFcf, FcfVsSbcChart, FundamentalsChartCard } from '../src/components/FundamentalsPanel';
import { FUNDAMENTALS_CARD_IDS, FOCUS_TO_CARD } from '../src/utils/fundamentalsCards';
import type { FundamentalsPeriodItem } from '../src/types';

test('computeSbcPctOfFcf calculates normal positive percentage', () => {
  assert.equal(computeSbcPctOfFcf(100, 10), '10.0%');
  assert.equal(computeSbcPctOfFcf(136_060_000_000, 13_790_000_000), '10.1%');
});

test('computeSbcPctOfFcf handles zero, negative, and missing FCF', () => {
  assert.equal(computeSbcPctOfFcf(0, 10), 'n/a');
  assert.equal(computeSbcPctOfFcf(-50, 10), 'n/a');
  assert.equal(computeSbcPctOfFcf(null, 10), 'n/a');
  assert.equal(computeSbcPctOfFcf(undefined, 10), 'n/a');
  assert.equal(computeSbcPctOfFcf(Number.NaN, 10), 'n/a');
});

test('computeSbcPctOfFcf handles missing, extreme, and negative SBC', () => {
  assert.equal(computeSbcPctOfFcf(100, null), 'n/a');
  assert.equal(computeSbcPctOfFcf(100, undefined), 'n/a');
  assert.equal(computeSbcPctOfFcf(100, Number.NaN), 'n/a');
  assert.equal(computeSbcPctOfFcf(10, 25), '250.0%');
  assert.equal(computeSbcPctOfFcf(100, -5), '-5.0%');
});

test('QI isolation: chart-fcf-sbc is not exposed in FUNDAMENTALS_CARD_IDS or FOCUS_TO_CARD', () => {
  assert.equal((FUNDAMENTALS_CARD_IDS as string[]).includes('chart-fcf-sbc'), false);
  assert.equal(Object.values(FOCUS_TO_CARD).includes('chart-fcf-sbc' as any), false);
  assert.deepEqual(FUNDAMENTALS_CARD_IDS, [
    'chart-revenue-earnings',
    'chart-profitability',
    'chart-cash-flow',
    'chart-financial-health',
  ]);
});

test('ProfitabilityChart renders ROIC series, dots, and legend in FND mode and omits them in QI readOnly mode', () => {
  const samplePeriods: FundamentalsPeriodItem[] = [
    {
      periodLabel: 'FY2025',
      fiscalYear: 2025,
      fiscalQuarter: null,
      periodEnd: '2025-09-27',
      revenue: 400_000_000_000,
      netIncome: 100_000_000_000,
      epsDiluted: 6.5,
      grossMargin: 0.46,
      operatingMargin: 0.31,
      netMargin: 0.25,
      roe: 1.5,
      roic: 0.9,
      cfo: 111_000_000_000,
      capex: 12_000_000_000,
      fcf: 99_000_000_000,
      sbc: 12_800_000_000,
      dividendsPaid: null,
      shareRepurchases: null,
      sharesBasic: null,
      sharesDiluted: null,
      cashAndEquivalents: 60_000_000_000,
      totalDebt: 100_000_000_000,
      currentRatio: 1.0,
      debtToEquity: 1.5,
    },
    {
      periodLabel: 'FY2026',
      fiscalYear: 2026,
      fiscalQuarter: null,
      periodEnd: '2026-09-26',
      revenue: 430_000_000_000,
      netIncome: 115_000_000_000,
      epsDiluted: 7.5,
      grossMargin: 0.48,
      operatingMargin: 0.33,
      netMargin: 0.27,
      roe: 1.42,
      roic: 1.08,
      cfo: 145_000_000_000,
      capex: 9_000_000_000,
      fcf: 136_000_000_000,
      sbc: 13_800_000_000,
      dividendsPaid: null,
      shareRepurchases: null,
      sharesBasic: null,
      sharesDiluted: null,
      cashAndEquivalents: 65_000_000_000,
      totalDebt: 98_000_000_000,
      currentRatio: 1.1,
      debtToEquity: 1.4,
    },
  ];

  const fndHtml = renderToStaticMarkup(
    React.createElement(FundamentalsChartCard, {
      cardId: 'chart-profitability',
      periods: samplePeriods,
      periodType: 'annual',
      symbol: 'AAPL',
      readOnly: false,
    })
  );

  assert.match(fndHtml, />\s*ROIC</);
  assert.match(fndHtml, /<polyline[^>]*stroke="#06b6d4"/);
  assert.match(fndHtml, /<circle[^>]*fill="#06b6d4"/);

  const qiHtml = renderToStaticMarkup(
    React.createElement(FundamentalsChartCard, {
      cardId: 'chart-profitability',
      periods: samplePeriods,
      periodType: 'annual',
      symbol: 'AAPL',
      readOnly: true,
    })
  );

  assert.doesNotMatch(qiHtml, />\s*ROIC</);
  assert.doesNotMatch(qiHtml, /#06b6d4/);
});

test('FcfVsSbcChart renders positive, zero, and negative bars while omitting null bars', () => {
  const basePeriod: Omit<FundamentalsPeriodItem, 'periodLabel' | 'fiscalYear' | 'periodEnd' | 'fcf' | 'sbc'> = {
    fiscalQuarter: null,
    revenue: 100_000_000_000,
    netIncome: 20_000_000_000,
    epsDiluted: 2.0,
    grossMargin: 0.45,
    operatingMargin: 0.25,
    netMargin: 0.2,
    roe: 0.3,
    roic: 0.2,
    cfo: 30_000_000_000,
    capex: 5_000_000_000,
    dividendsPaid: null,
    shareRepurchases: null,
    sharesBasic: null,
    sharesDiluted: null,
    cashAndEquivalents: 10_000_000_000,
    totalDebt: 5_000_000_000,
    currentRatio: 1.5,
    debtToEquity: 0.5,
  };

  // 6 periods:
  // FY2021: positive FCF (+100B), positive SBC (+10B)   -> 2 bars (both above zeroY)
  // FY2022: null FCF, positive SBC (+12B)                -> 1 bar  (SBC only)
  // FY2023: positive FCF (+80B), null SBC                -> 1 bar  (FCF only)
  // FY2024: zero FCF (0), positive SBC (+8B)             -> 2 bars (zero FCF rendered, not omitted)
  // FY2025: negative FCF (-40B), positive SBC (+15B)     -> 2 bars (FCF below zeroY)
  // FY2026: positive FCF (+60B), negative SBC (-10B)     -> 2 bars (SBC below zeroY)
  const periods: FundamentalsPeriodItem[] = [
    { ...basePeriod, periodLabel: 'FY2021', fiscalYear: 2021, periodEnd: '2021-12-31', fcf: 100_000_000_000, sbc: 10_000_000_000 },
    { ...basePeriod, periodLabel: 'FY2022', fiscalYear: 2022, periodEnd: '2022-12-31', fcf: null, sbc: 12_000_000_000 },
    { ...basePeriod, periodLabel: 'FY2023', fiscalYear: 2023, periodEnd: '2023-12-31', fcf: 80_000_000_000, sbc: null },
    { ...basePeriod, periodLabel: 'FY2024', fiscalYear: 2024, periodEnd: '2024-12-31', fcf: 0, sbc: 8_000_000_000 },
    { ...basePeriod, periodLabel: 'FY2025', fiscalYear: 2025, periodEnd: '2025-12-31', fcf: -40_000_000_000, sbc: 15_000_000_000 },
    { ...basePeriod, periodLabel: 'FY2026', fiscalYear: 2026, periodEnd: '2026-12-31', fcf: 60_000_000_000, sbc: -10_000_000_000 },
  ];

  const html = renderToStaticMarkup(
    React.createElement(FcfVsSbcChart, {
      periods,
      periodType: 'annual',
      symbol: 'TEST',
      isExpanded: false,
    })
  );

  // Extract zero baseline y coordinate
  const zeroMatch = html.match(/<line[^>]*y1="([^"]+)"[^>]*stroke="#a1a1aa"/);
  assert.ok(zeroMatch, 'Expected zero baseline line to render');
  const zeroY = Number(zeroMatch[1]);

  // Extract FCF (#00ff00) and SBC (#ff9900) bar rects
  const rectRegex = /<rect[^>]*y="([^"]+)"[^>]*fill="(#00ff00|#ff9900)"/g;
  const fcfYs: number[] = [];
  const sbcYs: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = rectRegex.exec(html)) !== null) {
    const y = Number(m[1]);
    if (m[2] === '#00ff00') fcfYs.push(y);
    else sbcYs.push(y);
  }

  // FY2022 has null FCF -> 5 FCF bars total (not 6). FY2023 has null SBC -> 5 SBC bars total (not 6).
  assert.equal(fcfYs.length, 5, 'Null FCF must not render a bar');
  assert.equal(sbcYs.length, 5, 'Null SBC must not render a bar');

  // Exactly one FCF bar (FY2025 negative -40B) and one SBC bar (FY2026 negative -10B) start at/below zeroY.
  assert.ok(fcfYs.some((y) => y >= zeroY), 'Negative FCF bar must render at/below zero baseline');
  assert.ok(sbcYs.some((y) => y >= zeroY), 'Negative SBC bar must render at/below zero baseline');

  // Tooltip % helper checks for the same fixture periods
  assert.equal(computeSbcPctOfFcf(periods[0].fcf, periods[0].sbc), '10.0%');
  assert.equal(computeSbcPctOfFcf(periods[1].fcf, periods[1].sbc), 'n/a');
  assert.equal(computeSbcPctOfFcf(periods[2].fcf, periods[2].sbc), 'n/a');
  assert.equal(computeSbcPctOfFcf(periods[3].fcf, periods[3].sbc), 'n/a');
  assert.equal(computeSbcPctOfFcf(periods[4].fcf, periods[4].sbc), 'n/a');
  assert.equal(computeSbcPctOfFcf(periods[5].fcf, periods[5].sbc), '-16.7%');
});
