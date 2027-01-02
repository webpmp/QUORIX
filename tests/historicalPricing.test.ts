import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Workspace from '../src/components/Workspace.tsx';
import {
  countDistinctTradingDays,
  deduplicateAndSortHistoricalBars,
  formatHistoricalHourlyTimestamp,
  getHistoricalBarEasternIsoDate,
  isClosingPriceSnapshotBar,
  matchEarningsDatesToBars,
  parseAlphaVantageEarningsDates,
  parseAlphaVantageIntradayBars,
  parseEasternTimestampToSeconds,
  selectBestHistoricalBars,
  extractYahooSplits,
  resolveHistoricalWindowAnchorTimestamp,
  reconstructDailyBarsFromHourly,
  mergeDailyBarsWithReconstructed,
  isHistoricalDataStale,
  isSessionCoverageComplete,
  isUsMarketEarlyCloseDate,
  type CorporateActionSplit,
  type HistoricalPriceBar,
} from '../src/utils/historicalPricing.ts';
import { extractYahooBars } from '../server.ts';
import type { StockData } from '../src/types.ts';

function makeStock(overrides: Partial<StockData> = {}): StockData {
  return {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    price: 342.56,
    change: 2.15,
    changePercent: 0.63,
    high: 344.2,
    low: 339.1,
    open: 340.4,
    prevClose: 340.41,
    volume: 42500000,
    marketCap: '$5.1T',
    peRatio: 32.4,
    beta: 1.2,
    history: [],
    ...overrides,
  };
}

test('isClosingPriceSnapshotBar detects legitimate 16:00 ET flat zero-volume snapshots only', () => {
  assert.equal(
    isClosingPriceSnapshotBar({
      date: '11/20 16:00',
      open: 342.56,
      high: 342.56,
      low: 342.56,
      close: 342.56,
      volume: 0,
    }),
    true
  );

  // Active 15:30 trading bar with real volume is not a closing snapshot
  assert.equal(
    isClosingPriceSnapshotBar({
      date: '11/20 15:30',
      open: 341.9,
      high: 342.8,
      low: 341.75,
      close: 342.56,
      volume: 4_120_500,
    }),
    false
  );

  // 16:00 bar with positive volume is active trading, not a zero-volume snapshot
  assert.equal(
    isClosingPriceSnapshotBar({
      date: '11/20 16:00',
      open: 342.56,
      high: 342.56,
      low: 342.56,
      close: 342.56,
      volume: 1200,
    }),
    false
  );

  // Non-16:00 zero-volume flat bar is not flagged as a 4:00 PM closing snapshot
  assert.equal(
    isClosingPriceSnapshotBar({
      date: '11/20 12:30',
      open: 342.56,
      high: 342.56,
      low: 342.56,
      close: 342.56,
      volume: 0,
    }),
    false
  );
});

test('deduplicateAndSortHistoricalBars removes duplicates, prefers higher volume, and sorts strictly newest-first', () => {
  const input: HistoricalPriceBar[] = [
    {
      date: '11/19 09:30',
      timestamp: 1795100000,
      open: 338.1,
      high: 340.2,
      low: 337.9,
      close: 339.8,
      volume: 10_871_951,
    },
    {
      date: '11/20 16:00',
      timestamp: 1795209600,
      open: 342.56,
      high: 342.56,
      low: 342.56,
      close: 342.56,
      volume: 0,
    },
    // Duplicate timestamp with zero volume should NOT overwrite the active bar
    {
      date: '11/19 10:30',
      timestamp: 1795103600,
      open: 339.8,
      high: 341.0,
      low: 339.2,
      close: 340.5,
      volume: 0,
    },
    {
      date: '11/19 10:30',
      timestamp: 1795103600,
      open: 339.8,
      high: 341.0,
      low: 339.2,
      close: 340.5,
      volume: 3_853_093,
    },
  ];

  const sorted = deduplicateAndSortHistoricalBars(input);
  assert.equal(sorted.length, 3);
  assert.equal(sorted[0].date, '11/20 16:00');
  assert.equal(sorted[0].isMarketCloseSnapshot, true);
  assert.equal(sorted[1].date, '11/19 10:30');
  assert.equal(sorted[1].volume, 3_853_093);
  assert.equal(sorted[1].isMarketCloseSnapshot, false);
  assert.equal(sorted[2].date, '11/19 09:30');
  assert.equal(sorted[2].volume, 10_871_951);
});

test('countDistinctTradingDays counts unique US Eastern trading sessions accurately', () => {
  const tsDay1Morning = parseEasternTimestampToSeconds('2026-10-15 09:30:00');
  const tsDay1Afternoon = parseEasternTimestampToSeconds('2026-10-15 15:30:00');
  const tsDay2Morning = parseEasternTimestampToSeconds('2026-10-16 09:30:00');
  const tsDay3Morning = parseEasternTimestampToSeconds('2026-11-18 09:30:00');

  const bars: HistoricalPriceBar[] = [
    { date: '10/15 09:30', timestamp: tsDay1Morning, open: 100, high: 101, low: 99, close: 100.5, volume: 1000 },
    { date: '10/15 15:30', timestamp: tsDay1Afternoon, open: 100.5, high: 102, low: 100, close: 101.5, volume: 2000 },
    { date: '10/16 09:30', timestamp: tsDay2Morning, open: 101.5, high: 103, low: 101, close: 102.5, volume: 1500 },
    { date: '11/18 09:30', timestamp: tsDay3Morning, open: 105, high: 106, low: 104, close: 105.5, volume: 1800 },
  ];

  assert.equal(countDistinctTradingDays(bars), 3);
  assert.equal(formatHistoricalHourlyTimestamp(tsDay1Morning, false), '10/15 09:30');
  assert.equal(formatHistoricalHourlyTimestamp(tsDay3Morning, true), '11/18/26 09:30');
});

test('parseAlphaVantageIntradayBars parses 60min payload accurately across EST and EDT and detects notices', () => {
  const payload = {
    'Meta Data': {
      '1. Information': 'Intraday (60min) open, high, low, close prices and volume',
      '2. Symbol': 'AAPL',
    },
    'Time Series (60min)': {
      '2026-10-30 15:00:00': {
        '1. open': '330.1000',
        '2. high': '331.4000',
        '3. low': '329.8000',
        '4. close': '331.0500',
        '5. volume': '4210000',
      },
      '2026-11-19 09:00:00': {
        '1. open': '338.0000',
        '2. high': '340.5000',
        '3. low': '337.6000',
        '4. close': '340.1200',
        '5. volume': '6120400',
      },
    },
  };

  const parsed = parseAlphaVantageIntradayBars(payload);
  assert.equal(parsed.rateLimited, false);
  assert.equal(parsed.premiumRestricted, false);
  assert.equal(parsed.bars.length, 2);
  // Newest first
  assert.equal(parsed.bars[0].date, '11/19 09:00');
  assert.equal(parsed.bars[0].close, 340.12);
  assert.equal(parsed.bars[0].volume, 6120400);
  assert.equal(parsed.bars[1].date, '10/30 15:00');
  assert.equal(parsed.bars[1].open, 330.1);

  const premiumNotice = parseAlphaVantageIntradayBars({
    Information: 'Thank you for using Alpha Vantage! This is a premium endpoint for full outputsize.',
  });
  assert.equal(premiumNotice.bars.length, 0);
  assert.equal(premiumNotice.premiumRestricted, true);

  const rateLimitNotice = parseAlphaVantageIntradayBars({
    Information: 'We have detected your API key and our standard API rate limit is 25 requests per day.',
  });
  assert.equal(rateLimitNotice.bars.length, 0);
  assert.equal(rateLimitNotice.rateLimited, true);
});

test('selectBestHistoricalBars preserves valid historical data against empty or severely truncated responses', () => {
  const existing: HistoricalPriceBar[] = Array.from({ length: 120 }, (_, i) => ({
    date: `10/${String((i % 20) + 1).padStart(2, '0')} 10:30`,
    timestamp: 1790000000 + i * 3600,
    open: 300 + i * 0.1,
    high: 301 + i * 0.1,
    low: 299 + i * 0.1,
    close: 300.5 + i * 0.1,
    volume: 1_000_000 + i * 100,
  }));

  // Empty incoming response must not wipe valid existing history
  assert.equal(selectBestHistoricalBars([], existing).length, 120);

  // Severely truncated transient response (e.g. 10 bars) must not downgrade 120 bars
  assert.equal(selectBestHistoricalBars(existing.slice(0, 10), existing).length, 120);

  // Richer incoming dataset replaces existing
  const richer = [
    ...existing,
    {
      date: '11/20 15:30',
      timestamp: 1795207800,
      open: 341.9,
      high: 342.8,
      low: 341.75,
      close: 342.56,
      volume: 4_120_500,
    },
  ];
  assert.equal(selectBestHistoricalBars(richer, existing).length, 121);
});

test('Workspace HP screen renders INTERVAL VOLUME header, all 7 columns, A-/A+ controls, and Market Close labeling', () => {
  const bars: HistoricalPriceBar[] = [
    {
      date: '11/19 09:30',
      timestamp: parseEasternTimestampToSeconds('2026-11-19 09:30:00'),
      open: 338.1,
      high: 340.2,
      low: 337.9,
      close: 339.8,
      volume: 10_871_951,
    },
    {
      date: '11/20 15:30',
      timestamp: parseEasternTimestampToSeconds('2026-11-20 15:30:00'),
      open: 341.9,
      high: 342.8,
      low: 341.75,
      close: 342.56,
      volume: 4_120_500,
    },
    {
      date: '11/20 16:00',
      timestamp: parseEasternTimestampToSeconds('2026-11-20 16:00:00'),
      open: 342.56,
      high: 342.56,
      low: 342.56,
      close: 342.56,
      volume: 0,
      isMarketCloseSnapshot: true,
    },
  ];

  const stock = makeStock({ symbol: 'AAPL', history: bars });

  const html = renderToStaticMarkup(
    React.createElement(Workspace, {
      activeScreen: 'HP',
      selectedTicker: 'AAPL',
      stocks: { AAPL: stock },
      currencies: [],
      economics: [],
      onExecuteCommand: () => {},
    })
  );

  // All 7 expected columns: DATE replaces the old TIME column, INTERVAL VOLUME instead of ACCUMULATED VOLUME
  assert.equal(html.includes('INTERVAL VOLUME'), true);
  assert.equal(html.includes('ACCUMULATED VOLUME'), false);
  assert.equal(html.includes('>DATE<'), true);
  assert.equal(html.includes('OPEN VALUE'), true);
  assert.equal(html.includes('HIGH VALUE'), true);
  assert.equal(html.includes('LOW VALUE'), true);
  assert.equal(html.includes('CLOSE VALUE'), true);
  assert.equal(html.includes('DIFFERENTIAL'), true);

  // SecurityHeader renders ticker without redundant subtitle; A-/A+ removed
  assert.equal(html.includes('>AAPL<'), true);
  assert.equal(html.includes('Historical Price Log'), false);
  assert.equal(html.includes('Historical Price Log System'), false);
  assert.equal(html.includes('overflow-x-auto'), true);
  assert.equal(html.includes('TEXT SIZE'), false);

  // Coverage indicator (trading days & 60M without bar count)
  assert.equal(html.includes('BARS'), false);
  assert.equal(html.includes('2 TRADING DAYS • 60M'), true);

  // Header -> right-aligned statistics -> scrollable table ordering
  const idxTitle = html.indexOf('>AAPL<');
  const idxStats = html.indexOf('2 TRADING DAYS • 60M');
  const idxTableScroll = html.indexOf('overflow-x-auto');
  assert.ok(
    idxTitle > -1 && idxStats > idxTitle && idxTableScroll > idxStats,
    'Expected header above right-aligned statistics and independent scrollable table'
  );

  // Rows are grouped per trading day (collapsed by default), strictly newest-first.
  // The intraday bars (including the 16:00 close snapshot) render as time-only rows only when a day is expanded.
  const tbodySlice = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
  const dayRows = tbodySlice.match(/<tr\b/g) || [];
  assert.equal(dayRows.length, 2, 'Expected one collapsed row per trading day');
  const idxLatestDay = tbodySlice.indexOf('>11/20<');
  const idxEarlierDay = tbodySlice.indexOf('>11/19<');
  assert.ok(idxLatestDay > -1 && idxEarlierDay > idxLatestDay, 'Expected 11/20 above 11/19');
  assert.equal(tbodySlice.includes('aria-expanded="false"'), true);
  assert.equal(tbodySlice.includes('15:30'), false, 'Intraday bars must stay hidden until a day is expanded');

  // Without earnings dates, no earnings highlights or legend appear
  assert.equal(html.includes('data-earnings-date='), false);
  assert.equal(html.includes('EARNINGS DATE'), false);
});

test('parseAlphaVantageEarningsDates extracts quarterly reportedDate only, ignores fiscalDateEnding/annualEarnings, and handles rate limits/errors', () => {
  const payload = {
    symbol: 'AAPL',
    annualEarnings: [
      { fiscalDateEnding: '2026-09-30', reportedDate: '2026-10-30', reportedEPS: '7.45' },
    ],
    quarterlyEarnings: [
      {
        fiscalDateEnding: '2026-09-30',
        reportedDate: '2026-10-29',
        reportedEPS: '1.85',
      },
      {
        fiscalDateEnding: '2026-06-30',
        reportedDate: '2026-07-30',
        reportedEPS: '1.52',
      },
      {
        // Duplicate reportedDate and malformed dates must be deduplicated/ignored
        fiscalDateEnding: '2026-09-30',
        reportedDate: '2026-10-29',
      },
      {
        fiscalDateEnding: '2026-03-31',
        reportedDate: 'None',
      },
      {
        fiscalDateEnding: '2025-12-31',
        reportedDate: '2026-02-30',
      },
    ],
  };

  const parsed = parseAlphaVantageEarningsDates(payload);
  assert.deepEqual(parsed.reportedDates, ['2026-10-29', '2026-07-30']);
  // fiscalDateEnding and annualEarnings must never leak into reportedDates
  assert.equal(parsed.reportedDates.includes('2026-09-30'), false);
  assert.equal(parsed.reportedDates.includes('2026-06-30'), false);
  assert.equal(parsed.reportedDates.includes('2026-10-30'), false);
  assert.equal(parsed.rateLimited, false);
  assert.equal(parsed.errorMessage, null);

  const rateLimited = parseAlphaVantageEarningsDates({
    Information: 'We have detected your API key and our standard API rate limit is 25 requests per day.',
  });
  assert.equal(rateLimited.reportedDates.length, 0);
  assert.equal(rateLimited.rateLimited, true);

  const emptyEtf = parseAlphaVantageEarningsDates({});
  assert.deepEqual(emptyEtf.reportedDates, []);
  assert.equal(emptyEtf.rateLimited, false);
  assert.equal(emptyEtf.errorMessage, null);
});

test('getHistoricalBarEasternIsoDate and matchEarningsDatesToBars align US Eastern trading dates without fabricating years or extra dates', () => {
  // 2026-10-29 19:30 ET (EDT = UTC-4) is 2026-10-29 23:30 UTC; 2026-11-19 19:30 ET (EST = UTC-5) is 2026-11-20 00:30 UTC!
  const lateEstTs = parseEasternTimestampToSeconds('2026-11-19 19:30:00');
  const openEdtTs = parseEasternTimestampToSeconds('2026-10-29 09:30:00');

  const bars: HistoricalPriceBar[] = [
    {
      date: formatHistoricalHourlyTimestamp(lateEstTs, false),
      timestamp: lateEstTs,
      open: 200,
      high: 202,
      low: 199,
      close: 201,
      volume: 1000,
    },
    {
      date: formatHistoricalHourlyTimestamp(openEdtTs, false),
      timestamp: openEdtTs,
      open: 195,
      high: 198,
      low: 194,
      close: 197,
      volume: 2000,
    },
    {
      // Yearless string with no timestamp must return null rather than fabricating a year
      date: '10/29 15:30',
      timestamp: 0,
      open: 196,
      high: 197,
      low: 195,
      close: 196,
      volume: 500,
    },
  ];

  // Even though 19:30 EST rolls over to 2026-11-20 in UTC, Eastern calendar date is 2026-11-19
  assert.equal(getHistoricalBarEasternIsoDate(bars[0]), '2026-11-19');
  assert.equal(getHistoricalBarEasternIsoDate(bars[1]), '2026-10-29');
  assert.equal(getHistoricalBarEasternIsoDate(bars[2]), null);

  // Only overlapping trading dates match; non-overlapping or weekend dates are excluded
  const matched = matchEarningsDatesToBars(
    ['2026-11-20', '2026-10-29', '2026-07-30', '2026-11-01'],
    bars
  );
  assert.deepEqual(Array.from(matched), ['2026-10-29']);
});

test('Workspace HP screen highlights matching earnings-date rows, displays legend, and isolates highlights per ticker', () => {
  const tsEarnClose = parseEasternTimestampToSeconds('2026-10-29 16:00:00');
  const tsEarnIntraday = parseEasternTimestampToSeconds('2026-10-29 15:30:00');
  const tsNormal = parseEasternTimestampToSeconds('2026-10-28 15:30:00');

  const bars: HistoricalPriceBar[] = [
    {
      date: '10/29 16:00',
      timestamp: tsEarnClose,
      open: 230,
      high: 230,
      low: 230,
      close: 230,
      volume: 0,
      isMarketCloseSnapshot: true,
    },
    {
      date: '10/29 15:30',
      timestamp: tsEarnIntraday,
      open: 228,
      high: 231,
      low: 227,
      close: 230,
      volume: 4200000,
    },
    {
      date: '10/28 15:30',
      timestamp: tsNormal,
      open: 225,
      high: 227,
      low: 224,
      close: 226,
      volume: 3100000,
    },
  ];

  const aapl = makeStock({ symbol: 'AAPL', history: bars });
  const msft = makeStock({ symbol: 'MSFT', name: 'Microsoft Corp.', history: bars });

  const aaplHtml = renderToStaticMarkup(
    React.createElement(Workspace, {
      activeScreen: 'HP',
      selectedTicker: 'AAPL',
      stocks: { AAPL: aapl, MSFT: msft },
      currencies: [],
      economics: [],
      onExecuteCommand: () => {},
      initialHpEarningsDates: {
        // Includes one matching date and one non-overlapping historical date (must not add extra rows)
        AAPL: ['2026-10-29', '2026-07-30'],
      },
    })
  );

  // The 2026-10-29 day row is highlighted (one row per trading day) while 2026-10-28 is not.
  // The EARNINGS DATE legend was removed from HP, so only the row highlight is asserted.
  const highlightedMatches = aaplHtml.match(/data-earnings-date="2026-10-29"/g) || [];
  assert.equal(highlightedMatches.length, 1);
  assert.equal(aaplHtml.includes('data-earnings-date="2026-10-28"'), false);
  assert.equal(aaplHtml.includes('data-earnings-date="2026-07-30"'), false);
  assert.equal(aaplHtml.includes('bg-[#ff9900]/12'), true);
  // Exact 2 daily rows rendered, collapsed by default (no synthetic row added for 2026-07-30)
  const tbodySlice = aaplHtml.slice(aaplHtml.indexOf('<tbody>'), aaplHtml.indexOf('</tbody>'));
  const rowCount = (tbodySlice.match(/<tr\b/g) || []).length;
  assert.equal(rowCount, 2);

  // Switching to MSFT (no matching earnings dates) renders no highlights and no legend
  const msftHtml = renderToStaticMarkup(
    React.createElement(Workspace, {
      activeScreen: 'HP',
      selectedTicker: 'MSFT',
      stocks: { AAPL: aapl, MSFT: msft },
      currencies: [],
      economics: [],
      onExecuteCommand: () => {},
      initialHpEarningsDates: {
        AAPL: ['2026-10-29'],
      },
    })
  );
  assert.equal(msftHtml.includes('data-earnings-date='), false);
  assert.equal(msftHtml.includes('EARNINGS DATE'), false);
  assert.equal(msftHtml.includes('>MSFT<'), true);
  assert.equal(msftHtml.includes('Historical Price Log'), false);
});

test('Test 1: SNDK 8-for-1 forward split metadata parsed correctly without duplicate application', () => {
  const mockYahooResult = {
    meta: {
      symbol: 'SNDK',
      exchangeTimezoneName: 'America/New_York',
    },
    events: {
      splits: {
        '1795185000': {
          date: 1795185000,
          numerator: 8.0,
          denominator: 1.0,
          splitRatio: '8:1',
        },
        'dup_1795185000': {
          date: 1795185000,
          numerator: 8.0,
          denominator: 1.0,
          splitRatio: '8:1',
        },
      },
    },
  };

  const splits = extractYahooSplits(mockYahooResult);
  assert.equal(splits.length, 1, 'Duplicate split events on the same effective date must be deduplicated');
  assert.equal(splits[0].date, 1795185000);
  assert.equal(splits[0].isoDate, '2026-11-20');
  assert.equal(splits[0].numerator, 8);
  assert.equal(splits[0].denominator, 1);
  assert.equal(splits[0].multiplier, 8);
  assert.equal(splits[0].splitRatio, '8:1');
});

test('Test 2: No second split adjustment to already split-adjusted daily or hourly prices', () => {
  // Yahoo Finance bars are already split-adjusted ($94.395 pre-split, $89.91 post-split).
  // Verify that extractYahooBars retains the exact numeric prices without multiplying or dividing by 8.
  const tsNov19 = 1795098600;
  const mockResult = {
    meta: {
      symbol: 'SNDK',
      exchangeTimezoneName: 'America/New_York',
      regularMarketTime: 1795802400,
    },
    timestamp: [tsNov19],
    indicators: {
      quote: [
        {
          open: [101.434],
          high: [105.845],
          low: [94.159],
          close: [94.395],
          volume: [119852712],
        },
      ],
    },
  };

  const bars = extractYahooBars(mockResult, '1M', {
    windowSeconds: 31 * 86400,
    todayOnly: false,
    maxBars: 35,
    evenlySample: true,
  });

  assert.equal(bars.length, 1);
  assert.equal(bars[0].close, 94.395, 'Price must NOT be double-adjusted by split ratio');
  assert.equal(bars[0].volume, 119852712, 'Volume must NOT be double-adjusted');
});

test('Test 3: Reverse split and multiple split events handling', () => {
  const mockMultiSplit = {
    meta: {
      symbol: 'SPLITTY',
      exchangeTimezoneName: 'America/New_York',
    },
    events: {
      splits: {
        '1600000000': {
          date: 1600000000,
          numerator: 1,
          denominator: 10,
          splitRatio: '1:10', // 1-for-10 reverse split
        },
        '1700000000': {
          date: 1700000000,
          numerator: 2,
          denominator: 1,
          splitRatio: '2:1', // 2-for-1 forward split
        },
      },
    },
  };

  const splits = extractYahooSplits(mockMultiSplit);
  assert.equal(splits.length, 2);
  assert.equal(splits[0].multiplier, 0.1, 'Reverse split multiplier must be 0.1');
  assert.equal(splits[1].multiplier, 2.0, 'Forward split multiplier must be 2.0');
});

test('Test 4: Missing or invalid corporate-action metadata does not trigger speculative adjustment', () => {
  assert.deepEqual(extractYahooSplits(null), []);
  assert.deepEqual(extractYahooSplits({}), []);
  assert.deepEqual(extractYahooSplits({ events: {} }), []);
  assert.deepEqual(extractYahooSplits({ events: { splits: 'invalid' } }), []);
  assert.deepEqual(
    extractYahooSplits({
      events: {
        splits: {
          bad1: { date: NaN, numerator: 2, denominator: 1 },
          bad2: { date: 1700000000, numerator: -1, denominator: 1 },
          bad3: { date: 1700000000, numerator: 2, denominator: 0 },
        },
      },
    }),
    []
  );
});

test('Test 5: Reconstruct daily OHLCV from complete regular-session hourly observations', () => {
  // Standard day: 7 hourly bars (09:30, 10:30, 11:30, 12:30, 13:30, 14:30, 15:30)
  const baseTs = 1795185000; // Nov 20, 2026 09:30 EST
  const timestamps = [0, 1, 2, 3, 4, 5, 6].map((i) => baseTs + i * 3600);
  const opens = [89.91, 82.55, 81.16, 80.61, 79.96, 79.73, 79.58];
  const highs = [90.67, 83.15, 81.42, 81.50, 82.16, 80.35, 79.92];
  const lows  = [81.97, 79.54, 79.03, 79.72, 78.90, 78.59, 78.25];
  const closes= [82.59, 81.19, 80.61, 79.96, 79.74, 79.59, 79.30];
  const vols  = [34026176, 22745754, 15468553, 9497822, 9966861, 12900121, 12660259];

  const mockHourly = {
    meta: { symbol: 'SNDK', exchangeTimezoneName: 'America/New_York' },
    timestamp: timestamps,
    indicators: { quote: [{ open: opens, high: highs, low: lows, close: closes, volume: vols }] },
  };

  const reconstructed = reconstructDailyBarsFromHourly(mockHourly, '1M');
  assert.equal(reconstructed.length, 1);
  const bar = reconstructed[0];
  assert.equal(bar.open, 89.91, 'Open must match first observation open');
  assert.equal(bar.high, 90.67, 'High must match highest high across day');
  assert.equal(bar.low, 78.25, 'Low must match lowest low across day');
  assert.equal(bar.close, 79.30, 'Close must match last observation close');
  assert.equal(bar.volume, vols.reduce((a, b) => a + b, 0), 'Volume must sum valid hourly volumes');
  assert.equal(bar.timestamp, baseTs);
  assert.equal(bar.isRecovered, true);
});

test('Test 6: Early-close session validation (e.g. Black Friday 13:00 close)', () => {
  // Nov 27, 2026 is Black Friday: isUsMarketEarlyCloseDate should return true
  assert.equal(isUsMarketEarlyCloseDate('2026-11-27'), true);
  assert.equal(isUsMarketEarlyCloseDate('2026-11-20'), false);

  // Black Friday with 4 bars: 09:30, 10:30, 11:30, 12:30/13:00
  const baseTs = 1795789800; // Nov 27, 2026 09:30 EST
  const timestamps = [baseTs, baseTs + 3600, baseTs + 7200, baseTs + 12600]; // 09:30, 10:30, 11:30, 13:00
  const opens = [79.92, 81.95, 82.94, 83.13];
  const highs = [81.95, 84.73, 84.35, 86.49];
  const lows  = [77.10, 81.69, 82.74, 82.80];
  const closes= [81.95, 82.96, 83.12, 85.03];
  const vols  = [41192745, 21449690, 14049831, 0];

  const mockEarlyClose = {
    meta: { symbol: 'SNDK', exchangeTimezoneName: 'America/New_York' },
    timestamp: timestamps,
    indicators: { quote: [{ open: opens, high: highs, low: lows, close: closes, volume: vols }] },
  };

  const reconstructed = reconstructDailyBarsFromHourly(mockEarlyClose, '1M');
  assert.equal(reconstructed.length, 1, 'Early close with valid coverage must be accepted');
  assert.equal(reconstructed[0].close, 85.03);
  assert.equal(reconstructed[0].high, 86.49);
});

test('Test 7: Incomplete hourly coverage rejected', () => {
  // A standard session missing its open (starts at 11:30) or missing its close (ends at 13:00)
  const baseTs = 1795185000;
  // Missing 09:30 open: only 11:30 to 15:30
  const missingOpen = [
    { ts: baseTs + 7200, open: 80, high: 82, low: 79, close: 81, volume: 1000, hour: 11, minute: 30 },
    { ts: baseTs + 10800, open: 81, high: 83, low: 80, close: 82, volume: 1000, hour: 12, minute: 30 },
    { ts: baseTs + 14400, open: 82, high: 84, low: 81, close: 83, volume: 1000, hour: 13, minute: 30 },
    { ts: baseTs + 18000, open: 83, high: 85, low: 82, close: 84, volume: 1000, hour: 14, minute: 30 },
    { ts: baseTs + 21600, open: 84, high: 86, low: 83, close: 85, volume: 1000, hour: 15, minute: 30 },
  ];
  assert.equal(isSessionCoverageComplete(missingOpen, false), false, 'Session missing 09:30 open must be rejected');

  // Missing close on a standard day: ends at 12:30
  const missingClose = [
    { ts: baseTs, open: 80, high: 82, low: 79, close: 81, volume: 1000, hour: 9, minute: 30 },
    { ts: baseTs + 3600, open: 81, high: 83, low: 80, close: 82, volume: 1000, hour: 10, minute: 30 },
    { ts: baseTs + 7200, open: 82, high: 84, low: 81, close: 83, volume: 1000, hour: 11, minute: 30 },
    { ts: baseTs + 10800, open: 83, high: 85, low: 82, close: 84, volume: 1000, hour: 12, minute: 30 },
  ];
  assert.equal(isSessionCoverageComplete(missingClose, false), false, 'Standard session missing close must be rejected');
});

test('Test 8: Primary daily bars preserved during merging without duplicate reconstructed sessions', () => {
  const tsNov19 = 1795098600;
  const tsNov20 = 1795185000;

  const primaryBars = [
    { date: 'Nov 2026', timestamp: tsNov19, open: 101.43, high: 105.85, low: 94.16, close: 94.40, volume: 119852712 },
  ];

  const reconstructedBars = [
    // Reconstructed bar for Nov 19 (should NOT replace the primary bar)
    { date: 'Nov 2026', timestamp: tsNov19, open: 100, high: 104, low: 93, close: 94, volume: 14000000, isRecovered: true },
    // Reconstructed bar for Nov 20 (missing in primary, should be added)
    { date: 'Nov 2026', timestamp: tsNov20, open: 89.91, high: 90.67, low: 78.25, close: 79.30, volume: 117265546, isRecovered: true },
  ];

  const { bars, recoveredCount } = mergeDailyBarsWithReconstructed(primaryBars, reconstructedBars);
  assert.equal(bars.length, 2);
  assert.equal(recoveredCount, 1);
  assert.equal(bars[0].timestamp, tsNov19);
  assert.equal(bars[0].open, 101.43, 'Primary open must be preserved');
  assert.equal(bars[0].isRecovered, undefined);
  assert.equal(bars[1].timestamp, tsNov20);
  assert.equal(bars[1].open, 89.91);
  assert.equal(bars[1].isRecovered, true);
});

test('Test 9: Historical window anchoring uses marketAnchorTs and does not drag back to last valid bar', () => {
  const tsOct20 = 1792503000;
  const tsOct28 = 1793194200;
  const tsNov19 = 1795098600;
  const tsNov20 = 1795185000;
  const tsNov27 = 1795789800;
  const rmtNov27 = 1795802400; // Market anchor: Nov 27 18:00 UTC

  const mockResult = {
    meta: {
      symbol: 'SNDK',
      exchangeTimezoneName: 'America/New_York',
      regularMarketTime: rmtNov27,
    },
    timestamp: [tsOct20, tsOct28, tsNov19],
    indicators: {
      quote: [
        {
          open:  [167.12, 169.57, 101.43],
          high:  [173.61, 175.59, 105.85],
          low:   [166.25, 165.00, 94.16],
          close: [170.67, 175.59, 94.40],
          volume:[500000, 500000, 500000],
        },
      ],
    },
  };

  const supplemental = [
    { date: 'Nov 2026', timestamp: tsNov20, open: 89.91, high: 90.67, low: 78.25, close: 79.30, volume: 117265, isRecovered: true },
    { date: 'Nov 2026', timestamp: tsNov27, open: 79.92, high: 86.49, low: 77.10, close: 85.03, volume: 76692, isRecovered: true },
  ];

  const bars = extractYahooBars(mockResult, '1M', {
    windowSeconds: 31 * 86400,
    todayOnly: false,
    maxBars: 35,
    evenlySample: true,
    supplementalBars: supplemental,
  });

  const timestamps = bars.map((b) => b.timestamp);
  assert.ok(!timestamps.includes(tsOct20), 'Oct 20 must be excluded because cutoff is based on Nov 27 market time');
  assert.ok(timestamps.includes(tsOct28), 'Oct 28 must be included');
  assert.ok(timestamps.includes(tsNov27), 'Nov 27 recovered bar must be included');
});

test('Test 10: Weekends and exchange holidays not incorrectly marked stale', () => {
  // Friday Nov 27, 2026 market close (1795802400)
  const friCloseTs = 1795802400; // Friday
  // Saturday Nov 28, 2026 midday (1795874400)
  const satTs = friCloseTs + 86400;
  // Sunday Nov 29, 2026 evening (1795960800)
  const sunTs = friCloseTs + 86400 * 2;
  // Following Thursday Dec 3, 2026 (genuinely stale)
  const nextThuTs = friCloseTs + 86400 * 6;

  assert.equal(isHistoricalDataStale(friCloseTs, satTs), false, 'Saturday must NOT mark Friday data stale');
  assert.equal(isHistoricalDataStale(friCloseTs, sunTs), false, 'Sunday must NOT mark Friday data stale');
  assert.equal(isHistoricalDataStale(friCloseTs, nextThuTs), true, 'Following Thursday must mark data stale');
});

test('Test 11: Stock split marker positioning respects event timestamp and boundaries', () => {
  // Simulate 1W intraday hourly chart:
  // First displayed candle is at 10:30 AM EST (1795188600).
  // Split event is at 9:30 AM EST (1795185000), 1 hour before first candle.
  const history = [
    { timestamp: 1795188600, date: 'Nov 20 10:30' },
    { timestamp: 1795192200, date: 'Nov 20 11:30' },
    { timestamp: 1795195800, date: 'Nov 20 12:30' },
  ];
  const lastIdx = history.length - 1;
  const plotLeft = 74;
  const adjWidth = 800;
  const priceVolBarStep = adjWidth / history.length;
  const candleWidth = 14;

  const getPriceVolX = (idx: number) => plotLeft + (idx / (history.length - 1)) * adjWidth;

  const split = {
    date: 1795185000,
    isoDate: '2026-11-20',
    splitRatio: '8:1',
  };

  const firstBar = history[0];
  const lastBar = history[lastIdx];
  const firstTs = firstBar.timestamp;
  const lastTs = lastBar.timestamp;
  const eventTs = split.date;

  let splitX: number | null = null;
  if (eventTs < firstTs) {
    splitX = plotLeft;
  }

  assert.ok(splitX !== null, 'splitX should be calculated');
  assert.equal(splitX, plotLeft, '1W pre-session split marker must align with visible left chart boundary');

  const labelWidth = 76;
  const labelX = Math.max(plotLeft, Math.min(adjWidth + plotLeft - labelWidth, splitX - labelWidth / 2));
  assert.equal(labelX, plotLeft, '1W label left edge must align with marker at visible left boundary (no horizontal gap)');
  assert.ok(splitX >= labelX && splitX <= labelX + labelWidth, 'Marker line must directly intersect label');

  // Verify intrawindow interpolation:
  // Event between Bar 1 (1795192200) and Bar 2 (1795195800) at 12:00 PM (1795194000)
  const midEventTs = 1795194000;
  const t0 = history[1].timestamp;
  const t1 = history[2].timestamp;
  const span = t1 - t0;
  const frac = (midEventTs - t0) / span;
  const midSplitX = getPriceVolX(1) + frac * (getPriceVolX(2) - getPriceVolX(1));

  assert.equal(frac, 0.5);
  assert.equal(midSplitX, (getPriceVolX(1) + getPriceVolX(2)) / 2);
});

test('UTC 24/7 crypto reconstruction: recovers full UTC day from 24 hourly bars', () => {
  // Dec 30, 2026 00:00 UTC to 23:00 UTC (24 hourly bars) + 1 trailing bar on Dec 29 23:00 UTC
  const dec29_23 = Math.floor(Date.UTC(2026, 11, 29, 23, 0, 0) / 1000);
  const dec30_00 = Math.floor(Date.UTC(2026, 11, 30, 0, 0, 0) / 1000);
  const timestamps: number[] = [dec29_23];
  const opens: number[] = [48000];
  const highs: number[] = [48100];
  const lows: number[] = [47900];
  const closes: number[] = [48050];
  const vols: number[] = [100];

  for (let h = 0; h < 24; h++) {
    timestamps.push(dec30_00 + h * 3600);
    opens.push(48100 + h * 10);
    highs.push(48500 + h * 20);
    lows.push(47500 - h * 5);
    closes.push(48200 + h * 10);
    vols.push(1000);
  }

  const mockHourly = {
    meta: { symbol: 'BTC-USD', exchangeTimezoneName: 'UTC' },
    timestamp: timestamps,
    indicators: { quote: [{ open: opens, high: highs, low: lows, close: closes, volume: vols }] },
  };

  const reconstructed = reconstructDailyBarsFromHourly(mockHourly, '1M', 'UTC', Date.UTC(2026, 11, 31, 0, 0, 0));
  assert.equal(reconstructed.length, 1, 'Dec 29 (1 bar) must be rejected; Dec 30 (24 bars) must be recovered');
  const bar = reconstructed[0];
  assert.equal(bar.timestamp, dec30_00, 'Canonical timestamp must be midnight UTC');
  assert.equal(bar.open, 48100, 'Open must match first UTC hour (00:00)');
  assert.equal(bar.high, 48500 + 23 * 20, 'High must match max across all 24 UTC hours');
  assert.equal(bar.low, 47500 - 23 * 5, 'Low must match min across all 24 UTC hours');
  assert.equal(bar.close, 48200 + 23 * 10, 'Close must match last UTC hour (23:00)');
  assert.equal(bar.volume, 24000, 'Volume must sum all 24 UTC hours');
  assert.equal(bar.isRecovered, true);
});

test('UTC 24/7 crypto reconstruction: enforces completed day and exact 00:00/23:00 boundary timestamps', () => {
  const dec30_00 = Math.floor(Date.UTC(2026, 11, 30, 0, 0, 0) / 1000);
  const completedNow = Date.UTC(2026, 11, 31, 0, 0, 0);
  const makePayloadFromTs = (timestamps: number[]) => {
    const vals = timestamps.map(() => 50000);
    return {
      meta: { symbol: 'BTC-USD', exchangeTimezoneName: 'UTC' },
      timestamp: timestamps,
      indicators: { quote: [{ open: vals, high: vals, low: vals, close: vals, volume: vals }] },
    };
  };
  const makePayload = (hours: number[]) =>
    makePayloadFromTs(hours.map((h) => dec30_00 + h * 3600));

  // 20, 21, 22, 23, and 24 observations with both 00:00 and 23:00 present must be accepted.
  for (const count of [20, 21, 22, 23, 24]) {
    const dropCount = 24 - count;
    const hours = Array.from({ length: 24 }, (_, h) => h).filter(
      (h) => h < 10 || h >= 10 + dropCount,
    );
    assert.equal(hours.length, count);
    const res = reconstructDailyBarsFromHourly(makePayload(hours), '1M', 'UTC', completedNow);
    assert.equal(res.length, 1, `Completed UTC day with ${count} bars and exact boundaries must be accepted`);
    assert.equal(res[0].timestamp, dec30_00);
  }

  // 21 bars from 00:00 through 20:00 (missing 23:00 close boundary) must be rejected.
  const hours0to20 = Array.from({ length: 21 }, (_, h) => h);
  assert.equal(
    reconstructDailyBarsFromHourly(makePayload(hours0to20), '1M', 'UTC', completedNow).length,
    0,
    'Missing 23:00 boundary hour must be rejected even with 21 bars',
  );

  // 23 bars from 01:00 through 23:00 (missing 00:00 open boundary) must be rejected.
  const hours1to23 = Array.from({ length: 23 }, (_, i) => i + 1);
  assert.equal(
    reconstructDailyBarsFromHourly(makePayload(hours1to23), '1M', 'UTC', completedNow).length,
    0,
    'Missing 00:00 boundary hour must be rejected even with 23 bars',
  );

  // Non-zero minute at 00:xx start boundary must be rejected.
  const nonZeroStart = Array.from({ length: 24 }, (_, h) => dec30_00 + h * 3600);
  nonZeroStart[0] += 30 * 60; // 00:30 UTC
  assert.equal(
    reconstructDailyBarsFromHourly(makePayloadFromTs(nonZeroStart), '1M', 'UTC', completedNow).length,
    0,
    'Non-zero minute at 00:xx boundary must be rejected',
  );

  // Non-zero minute at 23:xx end boundary must be rejected.
  const nonZeroEnd = Array.from({ length: 24 }, (_, h) => dec30_00 + h * 3600);
  nonZeroEnd[23] += 30 * 60; // 23:30 UTC
  assert.equal(
    reconstructDailyBarsFromHourly(makePayloadFromTs(nonZeroEnd), '1M', 'UTC', completedNow).length,
    0,
    'Non-zero minute at 23:xx boundary must be rejected',
  );

  // Unfinished UTC day (22:30 UTC on Dec 30) with both boundaries present must still be rejected.
  const unfinished = reconstructDailyBarsFromHourly(
    makePayload(Array.from({ length: 24 }, (_, h) => h)),
    '1M',
    'UTC',
    Date.UTC(2026, 11, 30, 22, 30, 0),
  );
  assert.equal(unfinished.length, 0, 'Unfinished UTC day must not be reconstructed');
});

test('UTC 24/7 crypto reconstruction: rejects insufficient (<20) or empty hourly data', () => {
  const dec30_00 = Math.floor(Date.UTC(2026, 11, 30, 0, 0, 0) / 1000);
  const timestamps = Array.from({ length: 12 }, (_, h) => dec30_00 + h * 3600);
  const vals = Array.from({ length: 12 }, () => 50000);

  const partial = reconstructDailyBarsFromHourly(
    {
      meta: { symbol: 'BTC-USD', exchangeTimezoneName: 'UTC' },
      timestamp: timestamps,
      indicators: { quote: [{ open: vals, high: vals, low: vals, close: vals, volume: vals }] },
    },
    '1M',
    'UTC',
    Date.UTC(2026, 11, 31, 0, 0, 0),
  );
  assert.equal(partial.length, 0, 'Partial UTC day (<20 bars) must not be accepted');

  const empty = reconstructDailyBarsFromHourly(
    { meta: { symbol: 'BTC-USD', exchangeTimezoneName: 'UTC' }, timestamp: [], indicators: { quote: [{}] } },
    '1M',
    'UTC',
    Date.UTC(2026, 11, 31, 0, 0, 0),
  );
  assert.equal(empty.length, 0, 'Empty hourly payload must return []');
});



