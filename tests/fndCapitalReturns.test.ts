import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  CapitalReturnsChart,
  formatCapitalValue,
  negateCashOutflow,
} from '../src/components/FundamentalsPanel';
import { FUNDAMENTALS_CARD_IDS, FOCUS_TO_CARD } from '../src/utils/fundamentalsCards';
import type { FundamentalsPeriodItem } from '../src/types';

function makePeriod(
  overrides: Partial<FundamentalsPeriodItem> & Pick<FundamentalsPeriodItem, 'periodLabel' | 'fiscalYear' | 'periodEnd'>
): FundamentalsPeriodItem {
  return {
    fiscalQuarter: null,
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
    sharesBasic: null,
    sharesDiluted: null,
    cashAndEquivalents: null,
    totalDebt: null,
    currentRatio: null,
    debtToEquity: null,
    ...overrides,
  };
}

test('negateCashOutflow negates source values without Math.abs and preserves null/zero', () => {
  assert.equal(negateCashOutflow(-15_720_000_000), 15_720_000_000);
  assert.equal(negateCashOutflow(5_000_000_000), -5_000_000_000);
  assert.equal(negateCashOutflow(0), 0);
  assert.equal(negateCashOutflow(null), null);
  assert.equal(negateCashOutflow(undefined), null);
  assert.equal(negateCashOutflow(Number.NaN), null);
});

test('formatCapitalValue distinguishes reported zero, missing, negative, and positive source values', () => {
  assert.equal(formatCapitalValue(null), 'n/a');
  assert.equal(formatCapitalValue(undefined), 'n/a');
  assert.equal(formatCapitalValue(0), '$0');
  assert.equal(formatCapitalValue(-15_720_000_000), '$15.7B');
  assert.equal(formatCapitalValue(5_000_000_000), '-$5.0B');
});

test('CapitalReturnsChart renders both series, omits null bars, handles zero, and puts unexpected positive source below zero baseline', () => {
  const periods: FundamentalsPeriodItem[] = [
    makePeriod({
      periodLabel: 'FY2023',
      fiscalYear: 2023,
      periodEnd: '2023-09-30',
      dividendsPaid: -15_000_000_000,
      shareRepurchases: -77_000_000_000,
    }),
    makePeriod({
      periodLabel: 'FY2024',
      fiscalYear: 2024,
      periodEnd: '2024-09-28',
      dividendsPaid: null,
      shareRepurchases: -94_000_000_000,
    }),
    makePeriod({
      periodLabel: 'FY2025',
      fiscalYear: 2025,
      periodEnd: '2025-09-27',
      dividendsPaid: -15_400_000_000,
      shareRepurchases: 0,
    }),
    makePeriod({
      periodLabel: 'FY2026',
      fiscalYear: 2026,
      periodEnd: '2026-09-26',
      dividendsPaid: 4_000_000_000, // unexpected positive source -> negated to -4B below zeroY
      shareRepurchases: null,
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(CapitalReturnsChart, {
      periods,
      periodType: 'annual',
      symbol: 'AAPL',
      isExpanded: false,
      dividendsStatus: 'ok',
      repurchasesStatus: 'ok',
    })
  );

  const zeroMatch = html.match(/<line[^>]*y1="([^"]+)"[^>]*stroke="#a1a1aa"/);
  assert.ok(zeroMatch, 'Expected zero baseline line');
  const zeroY = Number(zeroMatch[1]);

  const rectRegex = /<rect[^>]*y="([^"]+)"[^>]*fill="(#3498db|#ff9900)"/g;
  const divYs: number[] = [];
  const repYs: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = rectRegex.exec(html)) !== null) {
    const y = Number(m[1]);
    if (m[2] === '#3498db') divYs.push(y);
    else repYs.push(y);
  }

  // FY2024 has null dividends -> 3 dividend bars. FY2026 has null repurchases -> 3 repurchase bars.
  assert.equal(divYs.length, 3, 'Null dividendsPaid must not render a bar');
  assert.equal(repYs.length, 3, 'Null shareRepurchases must not render a bar');

  // FY2026 unexpected positive source dividend -> rendered at/below zero baseline
  assert.ok(divYs.some((y) => y >= zeroY), 'Unexpected positive dividend source must render below zero baseline');
  assert.match(html, /FY2023/);
  assert.match(html, /FY2026/);
});

test('CapitalReturnsChart displays No dividends reported when dividendsStatus is empty', () => {
  const periods: FundamentalsPeriodItem[] = [
    makePeriod({
      periodLabel: 'FY2024',
      fiscalYear: 2024,
      periodEnd: '2024-12-31',
      dividendsPaid: null,
      shareRepurchases: -6_000_000_000,
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(CapitalReturnsChart, {
      periods,
      periodType: 'annual',
      symbol: 'AMZN',
      isExpanded: false,
      dividendsStatus: 'empty',
      repurchasesStatus: 'ok',
    })
  );

  assert.match(html, /No dividends reported/);
  assert.doesNotMatch(html, /fill="#3498db"/);
  assert.match(html, /fill="#ff9900"/);
});

test('CapitalReturnsChart renders quarterly labels distinctly from annual labels', () => {
  const periods: FundamentalsPeriodItem[] = [
    makePeriod({
      periodLabel: "Q1'26",
      fiscalYear: 2026,
      fiscalQuarter: 1,
      periodEnd: '2025-12-27',
      dividendsPaid: -3_920_000_000,
      shareRepurchases: -24_700_000_000,
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(CapitalReturnsChart, {
      periods,
      periodType: 'quarterly',
      symbol: 'AAPL',
      isExpanded: false,
      dividendsStatus: 'ok',
      repurchasesStatus: 'ok',
    })
  );

  assert.match(html, /Q1&#x27;26|Q1'26/);
});

test('CapitalReturnsChart renders full error state when both provider requests fail', () => {
  const html = renderToStaticMarkup(
    React.createElement(CapitalReturnsChart, {
      periods: [],
      periodType: 'annual',
      symbol: 'AAPL',
      isExpanded: false,
      dividendsStatus: 'error',
      repurchasesStatus: 'error',
    })
  );

  assert.match(html, /Capital Returns Data Error/i);
  assert.doesNotMatch(html, /No dividends reported/);
});

test('CapitalReturnsChart preserves repurchases when only dividends request fails', () => {
  const periods: FundamentalsPeriodItem[] = [
    makePeriod({
      periodLabel: 'FY2025',
      fiscalYear: 2025,
      periodEnd: '2025-09-27',
      dividendsPaid: null,
      shareRepurchases: -90_000_000_000,
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(CapitalReturnsChart, {
      periods,
      periodType: 'annual',
      symbol: 'AAPL',
      isExpanded: false,
      dividendsStatus: 'error',
      repurchasesStatus: 'ok',
    })
  );

  assert.match(html, /Dividends unavailable \(error\)/);
  assert.doesNotMatch(html, /No dividends reported/);
  assert.doesNotMatch(html, /fill="#3498db"/);
  assert.match(html, /fill="#ff9900"/);
});

test('CapitalReturnsChart preserves dividends when only repurchases request fails', () => {
  const periods: FundamentalsPeriodItem[] = [
    makePeriod({
      periodLabel: 'FY2025',
      fiscalYear: 2025,
      periodEnd: '2025-09-27',
      dividendsPaid: -15_000_000_000,
      shareRepurchases: null,
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(CapitalReturnsChart, {
      periods,
      periodType: 'annual',
      symbol: 'AAPL',
      isExpanded: false,
      dividendsStatus: 'ok',
      repurchasesStatus: 'error',
    })
  );

  assert.match(html, /Repurchases unavailable \(error\)/);
  assert.match(html, /fill="#3498db"/);
  assert.doesNotMatch(html, /fill="#ff9900"/);
});

test('QI isolation: chart-capital-returns is not in FUNDAMENTALS_CARD_IDS or FOCUS_TO_CARD', () => {
  assert.equal((FUNDAMENTALS_CARD_IDS as string[]).includes('chart-capital-returns'), false);
  assert.equal(Object.values(FOCUS_TO_CARD).includes('chart-capital-returns' as any), false);
});
