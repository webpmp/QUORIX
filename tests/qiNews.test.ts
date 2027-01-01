import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  formatRelativeAge,
  formatUpdatedStamp,
  dedupeNewsItems,
  buildDeterministicNewsSummary,
  groupAndSortNewsItems,
  QiNewsPayload,
} from '../src/utils/qiNewsUtils';
import { NewsResponse } from '../src/components/NewsResponse';
import { MessageView, QIMessage } from '../src/components/MessageView';

test('formatRelativeAge handles boundaries and future clamping', () => {
  const now = Date.UTC(2026, 11, 8, 18, 30, 0); // Dec 8, 2026 18:30 UTC

  // Future timestamp clamped to 0m ago
  assert.equal(formatRelativeAge(new Date(now + 120_000).toISOString(), now).label, '0m ago');
  // 59m ago
  assert.equal(formatRelativeAge(new Date(now - 59 * 60_000).toISOString(), now).label, '59m ago');
  // 60m -> 1h ago
  assert.equal(formatRelativeAge(new Date(now - 60 * 60_000).toISOString(), now).label, '1h ago');
  // 23h ago
  assert.equal(formatRelativeAge(new Date(now - 23 * 3600_000).toISOString(), now).label, '23h ago');
  // Yesterday (Dec 7)
  assert.equal(
    formatRelativeAge(new Date(Date.UTC(2026, 11, 7, 12, 0, 0)).toISOString(), now).label,
    'Yesterday'
  );
  // Older (Dec 6)
  assert.equal(
    formatRelativeAge(new Date(Date.UTC(2026, 11, 6, 12, 0, 0)).toISOString(), now).label,
    'Dec 6'
  );
});

test('formatUpdatedStamp formats UTC date and time', () => {
  assert.equal(formatUpdatedStamp('2026-12-08T18:29:00.000Z'), 'UPDATED: DEC 8, 18:29 UTC');
});

test('dedupeNewsItems deduplicates by URL and normalized headline', () => {
  const items = dedupeNewsItems([
    {
      headline: 'NVDA beats estimates',
      publisher: 'Reuters',
      publishedAt: '2026-12-08T18:00:00.000Z',
      url: 'https://reuters.com/1',
      relevance: 'direct',
    },
    {
      headline: 'NVDA beats estimates',
      publisher: 'Yahoo',
      publishedAt: '2026-12-08T18:05:00.000Z',
      url: 'https://yahoo.com/2',
      relevance: 'direct',
    },
    {
      headline: 'Different headline',
      publisher: 'Reuters',
      publishedAt: '2026-12-08T17:00:00.000Z',
      url: 'https://reuters.com/1',
      relevance: 'general',
    },
  ]);
  assert.equal(items.length, 1);
});

test('buildDeterministicNewsSummary covers all variants', () => {
  const direct = {
    headline: 'A',
    publisher: 'P',
    publishedAt: '2026-12-08T18:00:00.000Z',
    url: 'https://a.com',
    relevance: 'direct' as const,
  };
  const general = { ...direct, url: 'https://b.com', relevance: 'general' as const };

  assert.equal(
    buildDeterministicNewsSummary([direct, direct], 'NVDA'),
    '2 of 2 stories are directly about NVDA.'
  );
  assert.equal(
    buildDeterministicNewsSummary([direct, general], 'NVDA'),
    '1 of 2 stories are directly about NVDA; the rest are general market news.'
  );
  assert.equal(
    buildDeterministicNewsSummary([general], 'NVDA'),
    'No stories directly about NVDA; showing related market news.'
  );
  assert.equal(
    buildDeterministicNewsSummary([general, direct], undefined, 'semiconductor market movers'),
    '2 recent stories on semiconductor market movers.'
  );
});

test('groupAndSortNewsItems omits empty groups, sorts newest first, and leaves topic-only ungrouped', () => {
  const groups = groupAndSortNewsItems(
    [
      {
        headline: 'Older',
        publisher: 'P',
        publishedAt: '2026-12-08T16:00:00.000Z',
        url: 'https://a.com',
        relevance: 'direct',
      },
      {
        headline: 'Newer',
        publisher: 'P',
        publishedAt: '2026-12-08T18:00:00.000Z',
        url: 'https://b.com',
        relevance: 'direct',
      },
    ],
    true
  );
  assert.equal(groups.length, 1); // RELATED / GENERAL MARKET omitted
  assert.equal(groups[0].items[0].headline, 'Newer');

  const topicGroups = groupAndSortNewsItems(groups[0].items, false);
  assert.equal(topicGroups.length, 1);
  assert.equal(topicGroups[0].label, undefined);
});

test('NewsResponse escapes HTML, blocks unsafe URLs, and renders via MessageView', () => {
  const payload: QiNewsPayload = {
    type: 'news',
    query: 'Latest news on NVDA',
    ticker: 'NVDA',
    topic: 'NVDA',
    fetchedAt: '2026-12-08T18:29:00.000Z',
    provider: 'Yahoo Finance live news stream',
    summary: {
      text: '1 of 2 stories are directly about NVDA; the rest are general market news.',
      source: 'fallback',
    },
    items: [
      {
        headline: '<script>alert(1)</script> NVDA Rally',
        publisher: 'Reuters',
        publishedAt: '2026-12-08T18:19:00.000Z',
        url: 'https://www.reuters.com/nvda',
        relevance: 'direct',
      },
      {
        headline: 'Unsafe Link',
        publisher: 'Bad',
        publishedAt: '2026-12-08T17:00:00.000Z',
        url: 'javascript:alert(1)',
        relevance: 'general',
      },
    ],
  };

  const msg: QIMessage = {
    id: 'n1',
    role: 'qi',
    text: 'LEGACY TEXT',
    format: 'plain',
    payload,
    createdAt: '2026-12-08T18:29:00.000Z',
  };

  const html = renderToStaticMarkup(
    React.createElement(MessageView, { answer: msg, onRefreshNews: async () => true })
  );

  assert.equal(html.includes('RECENT NEWS · NVDA'), false);
  assert.equal(html.includes('UPDATED: DEC 8, 18:29 UTC'), false);
  assert.equal(html.includes('REFRESH'), false);
  assert.equal(html.includes('SUMMARY'), false);
  assert.equal(html.includes('width:32px;height:32px'), true);
  assert.equal(html.includes('LATEST NEWS'), true);
  assert.equal(html.includes('DIRECTLY ABOUT NVDA'), false);
  assert.equal(html.includes('RELATED / GENERAL MARKET'), true);
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.equal(html.includes('href="javascript:'), false);
  assert.equal(html.includes('SOURCES'), true);
  assert.equal(html.includes('SOURCES (1)'), false);
  assert.equal(html.includes('LEGACY TEXT'), false);
});

test('deriveQuerySubheader strips leading filler phrases and NewsResponse renders it only when tickerless', async () => {
  const { deriveQuerySubheader } = await import('../src/utils/qiNewsUtils');
  assert.equal(
    deriveQuerySubheader("Search the web for today's semiconductor market movers"),
    'Semiconductor market movers'
  );
  assert.equal(
    deriveQuerySubheader('Summarize recent crude oil and gold price trends'),
    'Oil and gold price trends'
  );
  assert.equal(deriveQuerySubheader('Look up AI chip demand'), 'AI chip demand');
  assert.equal(
    deriveQuerySubheader('How do Fed rate cuts affect high-beta tech stocks?'),
    'Fed rate cuts affect high-beta tech stocks'
  );

  const tickerlessPayload: QiNewsPayload = {
    type: 'news',
    query: "Search the web for today's semiconductor market movers",
    topic: 'semiconductor',
    fetchedAt: '2026-12-08T18:29:00.000Z',
    provider: 'Yahoo Finance',
    summary: { text: '1 story matched.', source: 'fallback' },
    items: [
      {
        headline: 'Chip stocks rally',
        publisher: 'Reuters',
        url: 'https://reuters.com/chips',
        publishedAt: '2026-12-08T18:00:00.000Z',
        relevance: 'direct',
      },
    ],
  };

  const tickerlessHtml = renderToStaticMarkup(
    React.createElement(NewsResponse, {
      payload: tickerlessPayload,
      query: "Search the web for today's semiconductor market movers",
    })
  );
  assert.equal(
    tickerlessHtml.includes('Semiconductor market movers'),
    true
  );
  assert.equal(tickerlessHtml.includes('text-[#ff9900]'), true);
});

test('shouldRouteToNews does not short-circuit "Search the web for..." queries to broad-market news', async () => {
  const { shouldRouteToNews } = await import('../src/utils/qiQueryClassifier');
  assert.equal(shouldRouteToNews("Search the web for today's semiconductor market movers"), false);
  assert.equal(shouldRouteToNews('Recent Fed news affecting Treasury yields'), false);
  assert.equal(shouldRouteToNews('Latest news on AAPL'), true);
});
