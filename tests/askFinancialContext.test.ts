import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQiDataPlan, checkNumericGrounding, QiDataResilience } from '../src/server/qiData/index';
import { shouldRouteToNews } from '../src/utils/qiQueryClassifier';
import { buildAskFinancialContext, classifyAskScope } from '../src/server/askFinancialContext';

test('buildQiDataPlan triggers retrieval for broad and focused ASK queries', () => {
  assert.deepEqual(buildQiDataPlan('TELL ME ABOUT AAPL', ['AAPL']), ['overview', 'quote', 'earnings', 'analyst']);
  assert.deepEqual(buildQiDataPlan("WHAT IS AAPL'S LATEST REVENUE?", ['AAPL']), ['overview', 'quote', 'earnings', 'analyst']);
  assert.deepEqual(buildQiDataPlan("WHAT IS AAPL'S CURRENT MARKET CAP?", ['AAPL']), ['overview', 'quote', 'earnings', 'analyst']);
  assert.deepEqual(buildQiDataPlan('WHAT ARE THE BIGGEST RISKS FOR TSLA?', ['TSLA']), ['overview', 'quote', 'earnings', 'analyst']);
});

test('classifyAskScope distinguishes broad, focused, risks, and comparison queries', () => {
  assert.equal(classifyAskScope('TELL ME ABOUT AAPL', ['AAPL']), 'broad');
  assert.equal(classifyAskScope('tell me about MSFT', ['MSFT']), 'broad');
  assert.equal(classifyAskScope('Analyze MSFT free cash flow and margin trends', ['MSFT']), 'focused_fundamentals');
  assert.equal(classifyAskScope("WHAT IS AAPL'S CURRENT MARKET CAP?", ['AAPL']), 'focused_market');
  assert.equal(classifyAskScope("WHAT IS NVDA'S OPERATING MARGIN?", ['NVDA']), 'focused_fundamentals');
  assert.equal(classifyAskScope('WHAT ARE THE BIGGEST RISKS FOR TSLA?', ['TSLA']), 'risks');
  assert.equal(classifyAskScope('COMPARE AAPL AND MSFT', ['AAPL', 'MSFT']), 'comparison');
});

test('buildAskFinancialContext sorts periods by periodEnd, separates TTM, and caches', async () => {
  const resilience = new QiDataResilience();
  let summaryCalls = 0;
  let fyCalls = 0;

  const fetchers = {
    fetchYahooQuoteSummary: async () => {
      summaryCalls++;
      return {
        price: { longName: 'Apple Inc.', regularMarketPrice: { raw: 245.5 }, marketCap: { raw: 3.7e12 } },
        summaryDetail: { trailingPE: { raw: 38.2 } },
        financialData: { totalRevenue: { raw: 400e9 }, operatingMargins: { raw: 0.315 } },
      };
    },
    fetchYahooChartSnapshot: async () => ({ price: 245.5 }),
    fetchYahooSearch: async () => ({ quotes: [], news: [{ title: 'Apple launches M5', publisher: 'Reuters', link: 'https://reuters.com/1' }] }),
    fetchFundamentals: async (_t: string, pt: 'annual' | 'quarterly') => {
      fyCalls++;
      return {
        success: true,
        symbol: 'AAPL',
        periodType: pt,
        source: 'live' as const,
        periods: [
          { periodEnd: '2023-09-30', label: 'FY2023', revenue: 383.3e9, netIncome: 97.0e9 },
          { periodEnd: '2025-09-27', label: 'FY2025', revenue: 416.2e9, netIncome: 112.0e9, operatingMargin: 0.321 },
        ],
      };
    },
    isThreeSpreadConfigured: () => true,
  };

  const res1 = await buildAskFinancialContext({ command: 'TELL ME ABOUT AAPL', tickers: ['AAPL'], fetchers, resilience });
  assert.equal(res1.contexts[0].latestAnnual?.periodLabel, 'FY2025');
  assert.ok(res1.promptBlock.includes('FY2025'));
  assert.ok(res1.promptBlock.includes('TTM / MRQ Snapshot (YAHOO — NOT a substitute for annual/quarterly filings)'));
  assert.ok(res1.promptBlock.includes('Segment revenue & segment growth'));
  assert.ok(res1.apiCallsConsumed > 0);

  // Second identical call should be served from cache with 0 API calls
  const res2 = await buildAskFinancialContext({ command: 'TELL ME ABOUT AAPL', tickers: ['AAPL'], fetchers, resilience });
  assert.equal(res2.apiCallsConsumed, 0);
  assert.equal(summaryCalls, 1);
  assert.equal(fyCalls, 2); // 1 FY + 1 Q
});

test('checkNumericGrounding rejects invented financial numbers but allows narrative years', () => {
  const ctx = 'Latest Reported Annual: FY2025, Revenue: $416.20B, Operating Margin: 32.10%';
  const good = checkNumericGrounding('Founded in 1976, Apple reported $416.20B in FY2025 revenue with a 32.1% operating margin.', ctx);
  assert.equal(good.ok, true);

  const bad = checkNumericGrounding('Apple reported $383.3B in revenue and 29.8% margin.', ctx);
  assert.equal(bad.ok, false);
  assert.ok(bad.unsupported.length > 0);
});

test('checkNumericGrounding recognizes equivalent B/M scales and percentage/decimal formats', () => {
  const ctx = 'Revenue: $478,830M, Operating Margin: 0.315';
  const res = checkNumericGrounding('Revenue was $478.83B with a 31.5% operating margin.', ctx);
  assert.equal(res.ok, true);
  assert.equal(res.unsupported.length, 0);
});

test('buildAskFinancialContext uses provider regularMarketTime and distinguishes annual vs quarterly ROE', async () => {
  const resilience = new QiDataResilience();
  const fetchers = {
    fetchYahooQuoteSummary: async () => ({
      price: {
        longName: 'Apple Inc.',
        regularMarketPrice: { raw: 245.5 },
        regularMarketTime: 1797112800, // 2026-12-12 in America/New_York
      },
      summaryDetail: {},
      financialData: {},
    }),
    fetchYahooChartSnapshot: async () => ({ price: 245.5 }),
    fetchYahooSearch: async () => ({ quotes: [], news: [] }),
    fetchFundamentals: async (_t: string, pt: 'annual' | 'quarterly') => ({
      success: true,
      periods: [
        pt === 'annual'
          ? { periodEnd: '2026-09-26', periodLabel: 'FY2026', revenue: 450e9, roe: 1.4226 }
          : { periodEnd: '2026-09-26', periodLabel: 'Q4 2026', revenue: 110e9, roe: 0.2797 },
      ],
    }),
    isThreeSpreadConfigured: () => true,
  };

  const res = await buildAskFinancialContext({ command: 'TELL ME ABOUT AAPL', tickers: ['AAPL'], fetchers, resilience });
  assert.ok(res.promptBlock.includes('Quote as of 2026-12-12 ET'));
  assert.ok(res.promptBlock.includes('ROE (Annual): 142.26%'));
  assert.ok(res.promptBlock.includes('ROE (Quarterly, unannualized): 27.97%'));
});

test('shouldRouteToNews routes financial metric queries to data-first analysis while preserving news queries', () => {
  // Financial metric requests must NOT route to news
  assert.equal(shouldRouteToNews('LATEST REVENUE FOR AAPL'), false);
  assert.equal(shouldRouteToNews('LATEST NET INCOME FOR MSFT'), false);
  assert.equal(shouldRouteToNews("WHAT IS AAPL'S LATEST REVENUE?"), false);
  assert.equal(shouldRouteToNews('CURRENT MARKET CAP FOR NVDA'), false);
  assert.equal(shouldRouteToNews('LATEST QUARTERLY REVENUE FOR AMZN'), false);
  assert.equal(shouldRouteToNews('SHOW THE MOST RECENT ANNUAL REVENUE FOR MSFT'), false);

  // Actual news requests MUST continue routing to news
  assert.equal(shouldRouteToNews('LATEST NEWS FOR AAPL'), true);
  assert.equal(shouldRouteToNews('AAPL RECENT NEWS'), true);
  assert.equal(shouldRouteToNews('LATEST HEADLINES ABOUT MSFT'), true);

  // Data plan for LATEST REVENUE FOR AAPL
  assert.deepEqual(buildQiDataPlan('LATEST REVENUE FOR AAPL', ['AAPL']), ['overview', 'quote', 'earnings', 'analyst']);
});

test('buildAskFinancialContext uses Quarterly YoY Revenue Growth, Total Cash & Short-Term Investments, and dynamic fiscal-year note', async () => {
  const resilience = new QiDataResilience();
  const makeFetchers = (fyLabel: string, fyEnd: string, qLabel: string, qEnd: string) => ({
    fetchYahooQuoteSummary: async () => ({
      price: { longName: 'Alphabet Inc.', regularMarketPrice: { raw: 200.0 } },
      summaryDetail: {},
      financialData: { revenueGrowth: { raw: 0.247 }, totalCash: { raw: 265e9 } },
    }),
    fetchYahooChartSnapshot: async () => ({ price: 200.0 }),
    fetchYahooSearch: async () => ({ quotes: [], news: [] }),
    fetchFundamentals: async (_t: string, pt: 'annual' | 'quarterly') => ({
      success: true,
      periods: [
        pt === 'annual'
          ? { periodEnd: fyEnd, periodLabel: fyLabel, revenue: 402.84e9, cashAndEquivalents: 30.71e9 }
          : { periodEnd: qEnd, periodLabel: qLabel, revenue: 127.58e9, cashAndEquivalents: 56.33e9 },
      ],
    }),
    isThreeSpreadConfigured: () => true,
  });

  // Case 1: Quarterly period is in a newer fiscal year than Annual -> note appears
  const resNewerQ = await buildAskFinancialContext({
    command: 'TELL ME ABOUT GOOG',
    tickers: ['GOOG'],
    fetchers: makeFetchers('FY2025', '2025-12-31', "Q3'26", '2026-09-30'),
    resilience,
  });
  assert.ok(resNewerQ.promptBlock.includes('Quarterly YoY Revenue Growth (MRQ): 24.70%'));
  assert.ok(resNewerQ.promptBlock.includes('Total Cash & Short-Term Investments (MRQ, incl. marketable securities): $265.00B'));
  assert.ok(resNewerQ.promptBlock.includes('Note: FY2026 is in progress; FY2025 is the latest completed fiscal year.'));

  // Case 2: Both periods in same fiscal year -> note omitted
  const resSameFy = await buildAskFinancialContext({
    command: 'TELL ME ABOUT AAPL',
    tickers: ['AAPL'],
    fetchers: makeFetchers('FY2026', '2026-09-26', "Q4'26", '2026-09-26'),
    resilience,
  });
  assert.ok(!resSameFy.promptBlock.includes('is in progress'));
});

test('sanitizeGrossMargin returns null when below operating margin and preserves valid values', async () => {
  const { sanitizeGrossMargin } = await import('../src/server/threeSpreadService');
  assert.equal(sanitizeGrossMargin(0.1314, 0.165), null);
  assert.equal(sanitizeGrossMargin(0.1589, 0.2038), null);
  assert.equal(sanitizeGrossMargin(0.45, 0.3), 0.45);
  assert.equal(sanitizeGrossMargin(0.25, null), 0.25);
  assert.equal(sanitizeGrossMargin(null, 0.15), null);
});
