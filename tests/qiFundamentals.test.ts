import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseFundamentalsQuery, parseChartQuery, classifyVisualIntent, MAX_QUERY_LENGTH } from '../src/utils/qiQueryClassifier';
import { resolveQueryTickers } from '../src/utils/qiConversationContext';
import { buildQiFundamentalsPayload } from '../src/utils/qiFundamentals';
import { loadQiFundamentals } from '../src/server/qiFundamentals';
import { MessageView, QIMessage } from '../src/components/MessageView';
import { QI_SYSTEM_INSTRUCTION } from '../src/server/qiGrounding';
import type { CompanyFundamentalsResponse } from '../src/types';

const SHARED_AMD_FIXTURE: CompanyFundamentalsResponse = {
  success: true,
  symbol: 'AMD',
  companyName: 'Advanced Micro Devices, Inc.',
  periodType: 'annual',
  currency: 'USD',
  periods: [
    {
      periodLabel: 'FY2023',
      fiscalYear: 2023,
      fiscalQuarter: null,
      periodEnd: '2023-12-30',
      revenue: 22680000000,
      netIncome: 854000000,
      epsDiluted: 0.53,
      grossMargin: 0.461,
      operatingMargin: 0.018,
      netMargin: 0.038,
      roe: 0.015,
      roic: 0.012,
      cfo: 1667000000,
      capex: 546000000,
      fcf: 1121000000,
      sbc: null,
      dividendsPaid: null,
      shareRepurchases: null,
      sharesBasic: null,
      sharesDiluted: null,
      cashAndEquivalents: 3933000000,
      totalDebt: 2468000000,
      currentRatio: 2.51,
      debtToEquity: 0.04,
    },
    {
      periodLabel: 'FY2024',
      fiscalYear: 2024,
      fiscalQuarter: null,
      periodEnd: '2024-12-28',
      revenue: 25785000000,
      netIncome: 1641000000,
      epsDiluted: 1.0,
      grossMargin: 0.494,
      operatingMargin: 0.074,
      netMargin: 0.064,
      roe: 0.029,
      roic: 0.024,
      cfo: 3041000000,
      capex: 636000000,
      fcf: 2405000000,
      sbc: null,
      dividendsPaid: null,
      shareRepurchases: null,
      sharesBasic: null,
      sharesDiluted: null,
      cashAndEquivalents: 5132000000,
      totalDebt: 2207000000,
      currentRatio: 2.62,
      debtToEquity: 0.04,
    },
  ],
};

test('parseFundamentalsQuery detects metrics, periodType, and real FND cardIds', () => {
  const rev = parseFundamentalsQuery('show me AMD revenue');
  assert.equal(rev.isFundamentals, true);
  assert.equal(rev.periodType, 'annual');
  assert.deepEqual(rev.cardIds, ['chart-revenue-earnings']);

  const margins = parseFundamentalsQuery('AMD margins by quarter');
  assert.equal(margins.isFundamentals, true);
  assert.equal(margins.periodType, 'quarterly');
  assert.deepEqual(margins.cardIds, ['chart-profitability']);

  const fnd = parseFundamentalsQuery('show me NVDA fundamentals');
  assert.equal(fnd.isFundamentals, true);
  assert.equal(fnd.periodType, 'annual');
  assert.deepEqual(fnd.cardIds, ['chart-revenue-earnings', 'chart-profitability']);

  assert.equal(parseChartQuery('show me a 3 month chart for AMD').isChart, true);
});

test('QI fundamentals series equals FND series for the same ticker, metric, and period', async () => {
  const fndFetcher = async (_ticker: string, _periodType: 'annual' | 'quarterly') => SHARED_AMD_FIXTURE;
  const qiResult = await loadQiFundamentals(
    'AMD',
    'annual',
    [{ id: 'chart-revenue-earnings', focuses: ['revenue'] }],
    fndFetcher,
    () => true
  );

  assert.equal(qiResult.ok, true);
  if (!qiResult.ok) return;

  assert.equal(qiResult.payload.source, '3SPREAD');
  assert.deepEqual(qiResult.payload.periods, SHARED_AMD_FIXTURE.periods);
  assert.deepEqual(
    qiResult.payload.periods.map((p) => p.revenue),
    SHARED_AMD_FIXTURE.periods.map((p) => p.revenue)
  );
  assert.equal(qiResult.payload.cards[0].caption.includes('AMD revenue FY2024: $25.8B'), true);
});

test('QiFundamentalsBlock renders FND card in compact read-only mode (no EXPAND button), toggle, OPEN IN FND, and caption', () => {
  const payload = buildQiFundamentalsPayload(
    'AMD',
    'annual',
    [{ id: 'chart-revenue-earnings', focuses: ['revenue'] }],
    SHARED_AMD_FIXTURE
  );

  const msg: QIMessage = {
    id: 'f1',
    role: 'qi',
    text: payload.cards[0].caption,
    payload,
    dataProviders: ['3SPREAD'],
    provider: 'fallback',
    createdAt: '2026-12-09T22:40:00Z',
  };

  const html = renderToStaticMarkup(
    React.createElement(MessageView, {
      answer: msg,
      onChangeChartPeriod: async () => {},
      onOpenInGp: () => {},
      onChangeFundamentalsPeriod: async () => {},
      onOpenInFnd: () => {},
    })
  );

  assert.equal(html.includes('>AMD<'), true);
  assert.equal(html.includes('Revenue &amp; Earnings Trends'), true);
  for (const cmd of ['ANR', 'DES', 'FND', 'GP', 'NEWS', 'QTV']) {
    assert.equal(html.includes(`>${cmd}<`), true);
    assert.equal(html.includes(`Run ${cmd} AMD in the terminal`), true);
  }
  assert.equal(html.includes('EXPAND'), false);
  assert.equal(html.includes('AMD revenue FY2024: $25.8B'), true);
  assert.equal(html.includes('Model details:'), false);
});

test('QI_SYSTEM_INSTRUCTION includes FND <ticker> and inline fundamentals awareness', () => {
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('FND <ticker>'), true);
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('financial statements'), true);
});

test('classifyVisualIntent table-driven matrix: metric words win over generic chart', () => {
  const fundCases: Array<[string, string[], 'annual' | 'quarterly']> = [
    ['show me revenue chart for NVDA', ['chart-revenue-earnings'], 'annual'],
    ['NVDA revenue chart', ['chart-revenue-earnings'], 'annual'],
    ['chart NVDA revenue', ['chart-revenue-earnings'], 'annual'],
    ['graph of NVDA sales', ['chart-revenue-earnings'], 'annual'],
    ['NVDA earnings chart', ['chart-revenue-earnings'], 'annual'],
    ['NVDA revenue for the past month', ['chart-revenue-earnings'], 'annual'],
    ['NVDA quarterly revenue chart', ['chart-revenue-earnings'], 'quarterly'],
    ['show me NVDA profit margins', ['chart-profitability'], 'annual'],
    ['NVDA free cash flow trend', ['chart-cash-flow'], 'annual'],
    ['NVDA debt levels', ['chart-financial-health'], 'annual'],
    ['show me NVDA fundamentals', ['chart-revenue-earnings', 'chart-profitability'], 'annual'],
    ['NVDA revenue and margins', ['chart-revenue-earnings', 'chart-profitability'], 'annual'],
  ];
  for (const [input, expectedCards, expectedPeriod] of fundCases) {
    const res = classifyVisualIntent(input);
    assert.equal(res.kind, 'fundamentals', `Expected fundamentals for: ${input}`);
    if (res.kind === 'fundamentals') {
      assert.deepEqual(res.cardIds, expectedCards, `Cards mismatch for: ${input}`);
      assert.equal(res.periodType, expectedPeriod, `Period mismatch for: ${input}`);
    }
  }

  const priceCases: Array<[string, string, boolean]> = [
    ['show me a chart for AMD', '1M', false],
    ['AMD price chart past 3 months', '3M', false],
    ['plot NVDA over the last year', '1Y', false],
    ['how has NVDA performed this year', '1Y', true],
  ];
  for (const [input, expectedPeriod, expectNote] of priceCases) {
    const res = classifyVisualIntent(input);
    assert.equal(res.kind, 'price', `Expected price for: ${input}`);
    if (res.kind === 'price') {
      assert.equal(res.period, expectedPeriod, `Period mismatch for: ${input}`);
      assert.equal(Boolean(res.periodNote), expectNote, `YTD note mismatch for: ${input}`);
    }
  }

  assert.equal(classifyVisualIntent('when does NVDA report earnings').kind, 'none');
  assert.equal(classifyVisualIntent('NVDA next earnings date').kind, 'none');

  const clarify = classifyVisualIntent('price chart and revenue for NVDA');
  assert.equal(clarify.kind, 'clarify');
  if (clarify.kind === 'clarify') assert.equal(clarify.metricLabel, 'revenue');

  assert.equal(classifyVisualIntent('chart NVDA market share').kind, 'unsupported');

  // Ticker resolution with activeTickers
  assert.equal(resolveQueryTickers('show me the revenue chart', [], []).tickers.length, 0);
  assert.deepEqual(resolveQueryTickers('show me their revenue', [], ['NVDA']).tickers, ['NVDA']);
  assert.deepEqual(resolveQueryTickers('and their price chart', [], ['NVDA']).tickers, ['NVDA']);
});

test('classifyVisualIntent enforces MAX_QUERY_LENGTH and handles pathological whitespace safely', () => {
  assert.equal(classifyVisualIntent('when does AAPL report earnings?').kind, 'none');
  assert.equal(classifyVisualIntent('when does ' + '\t'.repeat(500) + 'report').kind, 'none');
  assert.equal(classifyVisualIntent('chart ' + ' '.repeat(500) + 'market share').kind, 'unsupported');
  assert.equal(classifyVisualIntent('show me revenue chart for NVDA ' + 'x'.repeat(MAX_QUERY_LENGTH)).kind, 'none');
});
