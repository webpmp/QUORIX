import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import NewsRow from '../src/components/NewsRow';
import { cleanHeadline, cleanSummary } from '../src/components/NewsCard';
import { getRelatedTickers } from '../src/utils/newsSentiment';
import { isBroadMarketRoundup } from '../src/utils/gpNewsRelevance';
import type { NewsItem } from '../src/types';

const baseItem: NewsItem = {
  id: 'story-1',
  title: 'Markets edge higher on earnings',
  source: 'Reuters',
  time: '10:30 AM',
  sentiment: 'positive',
  content: 'Broad equities rose in morning trading.',
  url: 'https://example.com/story-1',
  paywalled: false,
  relatedTickers: ['IONQ', 'HD'],
};

test('cleanHeadline strips redundant leading prefixes only', () => {
  assert.equal(cleanHeadline('Update: Quantum stocks rally'), 'Quantum stocks rally');
  assert.equal(
    cleanHeadline('Stock Market Today, Dec 28: Stocks climb on retail data'),
    'Stocks climb on retail data'
  );
  assert.equal(
    cleanHeadline('Company gives Update: on new product'),
    'Company gives Update: on new product'
  );
});

test('cleanSummary suppresses boilerplate starting with (Updates', () => {
  assert.equal(cleanSummary('(Updates with closing prices and analyst comment)', 'Headline'), '');
  assert.equal(
    cleanSummary('Shares rose 4% (updates reflect afternoon trading)', 'Headline'),
    'Shares rose 4% (updates reflect afternoon trading)'
  );
});

test('getRelatedTickers avoids bogus AAPL/MSFT/NVDA fallback and matches IONQ/HD/LOW', () => {
  assert.deepEqual(
    getRelatedTickers('Regional town holds annual parade', 'Local residents celebrated.', {}),
    []
  );
  assert.ok(getRelatedTickers('IONQ announces quantum milestone', '', {}).includes('IONQ'));
  const hdLow = getRelatedTickers("Home Depot competes with Lowe's on spring sales", '', {});
  assert.ok(hdLow.includes('HD'));
  assert.ok(hdLow.includes('LOW'));
  assert.ok(!hdLow.includes('AAPL'));
});

test('NewsRow renders unfiltered MARKET fallback, compact mode, and paywall badge', () => {
  const html = renderToStaticMarkup(
    React.createElement(NewsRow, {
      item: { ...baseItem, paywalled: true },
      showPrimaryTicker: true,
      primaryTicker: 'MARKET',
      showSummary: false,
      showTickerChips: false,
      relatedTickers: ['IONQ'],
    })
  );
  assert.match(html, /MARKET/);
  assert.match(html, /10:30 AM/);
  assert.doesNotMatch(html, /Broad equities rose/);
  assert.doesNotMatch(html, /Filter news by IONQ/);
  assert.match(html, /PAYWALL|Subscriber|Subscription/i);
});

test('NewsRow renders filtered view with summary and chips but no primary ticker', () => {
  const html = renderToStaticMarkup(
    React.createElement(NewsRow, {
      item: baseItem,
      showPrimaryTicker: false,
      showSummary: true,
      showTickerChips: true,
      relatedTickers: ['IONQ', 'HD'],
    })
  );
  assert.match(html, /Broad equities rose/);
  assert.match(html, /Filter news by IONQ/);
  assert.match(html, /Filter news by HD/);
  assert.doesNotMatch(html, />MARKET</);
});

test('NewsRow wire variant renders compact single-line row with full title tooltip and no summary/chips', () => {
  const html = renderToStaticMarkup(
    React.createElement(NewsRow, {
      item: {
        ...baseItem,
        title: 'Update: Long market headline that should be truncated with an ellipsis on narrow panels',
        paywalled: true,
      },
      variant: 'wire',
      showPrimaryTicker: true,
      primaryTicker: 'IONQ',
      showSummary: true,
      showTickerChips: true,
      relatedTickers: ['HD'],
    })
  );
  assert.match(html, /w-16/);
  assert.match(html, /w-14/);
  assert.match(html, /truncate/);
  assert.match(
    html,
    /title="Long market headline that should be truncated with an ellipsis on narrow panels"/
  );
  assert.match(html, /Filter news by IONQ/);
  assert.doesNotMatch(html, /Broad equities rose/);
  assert.doesNotMatch(html, /Filter news by HD/);
  assert.match(html, /PAYWALL|Subscriber|Subscription/i);
});

test('isBroadMarketRoundup excludes index/futures roundups while keeping company-specific stories', () => {
  assert.equal(
    isBroadMarketRoundup('S&P 500, Nasdaq Futures Slip With AAPL, NVDA In Focus'),
    true
  );
  assert.equal(
    isBroadMarketRoundup('Dow Futures Fall Ahead of Open; Top Movers to Watch'),
    true
  );
  assert.equal(
    isBroadMarketRoundup('Apple reports record services revenue in fiscal Q4'),
    false
  );
  assert.equal(
    isBroadMarketRoundup('AAPL unveils new chip architecture for MacBook Pro'),
    false
  );
});
