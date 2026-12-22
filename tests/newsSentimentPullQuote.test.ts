import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeDailyMarketSentiment,
  isEligibleNewsArticle,
  isGenericUninformativeHeadline,
  isMalformedHeadline,
} from '../src/utils/newsSentiment';
import type { NewsItem } from '../src/types';

function makeItem(overrides: Partial<NewsItem> & { id: string; title: string }): NewsItem {
  return {
    source: 'Yahoo Finance',
    time: '1h ago',
    publishedAt: Date.now() - 3600_000,
    content: '',
    ...overrides,
  };
}

test('pickPullQuote rejects BC-Select Stock Indices and selects next meaningful Utilities headline with its URL', () => {
  const result = analyzeDailyMarketSentiment([
    makeItem({
      id: 'util-1',
      title: 'BC-Select Stock Indices',
      content: 'Change High Low Dow Jones 15 Utilities 1099.',
      url: 'https://finance.yahoo.com/markets/world-indices/articles/bc-select-stock-indices-223014598.html',
      category: 'UTILITIES',
    }),
    makeItem({
      id: 'util-2',
      title: 'Utility Stocks Rally on Lower Treasury Yields',
      content: 'Defensive power names gained as benchmark yields fell.',
      url: 'https://finance.yahoo.com/news/utility-stocks-rally-12345.html',
      category: 'UTILITIES',
    }),
  ]);

  const utilities = result.sectors.find((s) => s.name === 'UTILITIES');
  assert.ok(utilities?.pullQuote, 'Expected UTILITIES to have a pullQuote');
  assert.equal(utilities.pullQuote.text, 'Utility Stocks Rally on Lower Treasury Yields');
  assert.equal(utilities.pullQuote.url, 'https://finance.yahoo.com/news/utility-stocks-rally-12345.html');
  assert.equal(utilities.pullQuote.isHeadlineOnly, true);
});

test('pickPullQuote accepts a meaningful three-word headline', () => {
  const result = analyzeDailyMarketSentiment([
    makeItem({
      id: 'util-3',
      title: 'Utility Stocks Rally',
      content: 'Defensive power names gained as benchmark treasury yields fell.',
      url: 'https://finance.yahoo.com/news/utility-stocks-rally.html',
      category: 'UTILITIES',
    }),
    makeItem({
      id: 'fin-ref',
      title: 'Major Bank Earnings Exceed Consensus Estimates This Quarter',
      content: 'Financials led market gains.',
      url: 'https://finance.yahoo.com/news/bank-earnings.html',
      category: 'FINANCIALS',
    }),
  ]);

  const utilities = result.sectors.find((s) => s.name === 'UTILITIES');
  assert.ok(utilities?.pullQuote, 'Expected meaningful 3-word headline to be accepted');
  assert.equal(utilities.pullQuote.text, 'Utility Stocks Rally');
});

test('pickPullQuote never falls back to malformed article-body content', () => {
  const result = analyzeDailyMarketSentiment([
    makeItem({
      id: 'util-4',
      title: 'Market Update',
      content: 'Change High Low Dow Jones 15 Utilities 1099.',
      url: 'https://finance.yahoo.com/news/market-update.html',
      category: 'UTILITIES',
    }),
  ]);

  const utilities = result.sectors.find((s) => s.name === 'UTILITIES');
  assert.equal(utilities?.pullQuote ?? null, null);
});

test('pickPullQuote preserves valid Financials and Technology headlines', () => {
  const result = analyzeDailyMarketSentiment([
    makeItem({
      id: 'fin-1',
      title: 'U.S. stock futures steady after Wall St rises for 4th consecutive session',
      content: 'Major banks and financial stocks led gains ahead of earnings.',
      url: 'https://finance.yahoo.com/markets/stocks/articles/u-stock-futures-steady-wall-003856886.html',
      category: 'FINANCIALS',
    }),
    makeItem({
      id: 'tech-1',
      title: 'Stock Market Today, Dec. 21: Google Parent Alphabet Rises on Praise for Gemini Helium AI Model',
      content: 'Big tech software and semiconductor stocks rallied.',
      url: 'https://www.fool.com/coverage/stock-market-today/2026/12/21/stock-market-today-dec-21-google-parent-alphabet-rises-on-praise-for-gemini-helium-ai-model/',
      category: 'TECHNOLOGY',
    }),
  ]);

  const fin = result.sectors.find((s) => s.name === 'FINANCIALS');
  const tech = result.sectors.find((s) => s.name === 'TECHNOLOGY');
  assert.equal(
    fin?.pullQuote?.text,
    'U.S. stock futures steady after Wall St rises for 4th consecutive session'
  );
  assert.equal(
    tech?.pullQuote?.text,
    'Stock Market Today, Dec. 21: Google Parent Alphabet Rises on Praise for Gemini Helium AI Model'
  );
});

test('isEligibleNewsArticle excludes BC-Select Stock Indices and malformed AP table descriptions', () => {
  const bcItem = makeItem({
    id: 'ap-1',
    title: 'BC-Select Stock Indices',
    content: 'NEW YORK (AP) — Prices as of 5:30:00 PM Monday, December 21. Change High Low Dow Jones 15 Utilities 1099.',
    url: 'https://finance.yahoo.com/markets/world-indices/articles/bc-select-stock-indices-223014598.html',
  });
  assert.equal(isGenericUninformativeHeadline(bcItem.title), true);
  assert.equal(isMalformedHeadline(bcItem.content), true);
  assert.equal(isEligibleNewsArticle(bcItem), false);

  const genericWithValidDesc = makeItem({
    id: 'gen-1',
    title: 'Market Update',
    content: 'Stocks rose broadly on easing inflation expectations and strong earnings.',
  });
  assert.equal(isEligibleNewsArticle(genericWithValidDesc), false);
});

test('isEligibleNewsArticle retains legitimate concise headlines and articles with financial figures', () => {
  const concise = makeItem({
    id: 'ok-1',
    title: 'Utility Stocks Rally',
    content: 'Defensive power names gained as benchmark treasury yields fell.',
  });
  const withFigures = makeItem({
    id: 'ok-2',
    title: 'Duke Energy Foundation Awards $310,000 in Grants for Florida Community Relief',
    content: 'Duke Energy committed $310,000 across 12 regional food banks serving 40,000 families.',
    url: 'https://www.prnewswire.com/news-releases/duke-energy-302972396.html',
  });
  assert.equal(isEligibleNewsArticle(concise), true);
  assert.equal(isEligibleNewsArticle(withFigures), true);
});

test('shared eligibility filter preserves order and lets next eligible article fill vacant slot', () => {
  const items = [
    makeItem({
      id: 'ap-1',
      title: 'BC-Select Stock Indices',
      content: 'NEW YORK (AP) — Prices as of 5:30:00 PM Monday, December 21. Change High Low Dow Jones 15 Utilities 1099.',
    }),
    makeItem({
      id: 'ok-1',
      title: 'Utility Stocks Rally',
      url: 'https://example.com/1',
    }),
    makeItem({
      id: 'ok-2',
      title: 'NextEra Raises Full-Year Dividend',
      url: 'https://example.com/2',
    }),
  ];
  const eligible = items.filter(isEligibleNewsArticle);
  assert.deepEqual(
    eligible.map((i) => ({ id: i.id, url: i.url })),
    [
      { id: 'ok-1', url: 'https://example.com/1' },
      { id: 'ok-2', url: 'https://example.com/2' },
    ]
  );
});
