import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import NewsCard, { assignLeadTickers, cleanSummary, computeNewsGridCapacity, extractSparklineCloses } from '../src/components/NewsCard';
import type { NewsItem, StockData } from '../src/types';

function makeItem(overrides: Partial<NewsItem> = {}): NewsItem {
  return {
    id: 'n1',
    title: 'Nvidia Faces New Probe',
    source: 'Reuters',
    time: '10:00 AM',
    sentiment: 'neutral',
    url: 'https://example.com/news/1',
    ...overrides,
  };
}

test('cleanSummary hides missing, empty, and whitespace-only descriptions', () => {
  assert.equal(cleanSummary(undefined, 'Nvidia Faces New Probe'), '');
  assert.equal(cleanSummary('', 'Nvidia Faces New Probe'), '');
  assert.equal(cleanSummary('   \n\t  ', 'Nvidia Faces New Probe'), '');
});

test('cleanSummary hides exact, case-insensitive, and punctuation-only duplicate descriptions', () => {
  assert.equal(cleanSummary('Nvidia Faces New Probe', 'Nvidia Faces New Probe'), '');
  assert.equal(cleanSummary('  nvidia faces new probe  ', 'Nvidia Faces New Probe'), '');
  assert.equal(cleanSummary('Nvidia Faces New Probe!', 'Nvidia Faces New Probe.'), '');
  assert.equal(cleanSummary('Nvidia: Faces New Probe?!', 'Nvidia Faces New Probe'), '');
});

test('cleanSummary keeps descriptions that share words with headline but add information', () => {
  const desc = 'Nvidia Faces New Probe over export rules in Asia.';
  assert.equal(cleanSummary(desc, 'Nvidia Faces New Probe'), desc);
});

test('NewsCard renders description with line-clamp-2 and omits <p> when hidden', () => {
  const withDesc = renderToStaticMarkup(
    <NewsCard item={makeItem({ content: 'Detailed market context for investors.' })} />
  );
  assert.match(withDesc, /<p[^>]*line-clamp-2[^>]*>Detailed market context for investors\.<\/p>/);

  const withoutDesc = renderToStaticMarkup(
    <NewsCard item={makeItem({ content: 'Nvidia Faces New Probe!' })} />
  );
  assert.doesNotMatch(withoutDesc, /<p\b/);
});

test('NewsCard ticker chips: 0, 1, 3, and >3 omit remaining without +N overflow', () => {
  const zero = renderToStaticMarkup(<NewsCard item={makeItem()} relatedTickers={[]} />);
  assert.doesNotMatch(zero, /Filter news by/);

  const one = renderToStaticMarkup(<NewsCard item={makeItem()} relatedTickers={['NVDA']} />);
  assert.match(one, /Filter news by NVDA/);
  assert.doesNotMatch(one, /\+\d+/);

  const three = renderToStaticMarkup(
    <NewsCard item={makeItem()} relatedTickers={['NVDA', 'AMD', 'INTC']} />
  );
  assert.match(three, /Filter news by NVDA/);
  assert.match(three, /Filter news by AMD/);
  assert.match(three, /Filter news by INTC/);
  assert.doesNotMatch(three, /\+\d+/);

  const five = renderToStaticMarkup(
    <NewsCard item={makeItem()} relatedTickers={['NVDA', 'AMD', 'INTC', 'TSM', 'AVGO']} />
  );
  assert.match(five, /Filter news by NVDA/);
  assert.match(five, /Filter news by AMD/);
  assert.match(five, /Filter news by INTC/);
  assert.doesNotMatch(five, /Filter news by TSM/);
  assert.doesNotMatch(five, /Filter news by AVGO/);
  assert.doesNotMatch(five, /\+\d+/);
});

function makeStock(symbol: string, closes?: number[]): StockData {
  return {
    symbol,
    name: `${symbol} Inc.`,
    price: 100,
    change: 1,
    changePercent: 1.0,
    high: 102,
    low: 98,
    open: 99,
    prevClose: 99,
    volume: 1000,
    marketCap: '10B',
    peRatio: 20,
    beta: 1,
    history: (closes ?? []).map((close, idx) => ({
      date: `2026-01-0${idx + 1}`,
      open: close,
      high: close,
      low: close,
      close,
      volume: 100,
    })),
  };
}

test('assignLeadTickers prefers unused tickers, valid sparkline history, and is deterministic', () => {
  const stocks: Record<string, StockData> = {
    SPX: makeStock('SPX', [100, 101, 102]),
    NVDA: makeStock('NVDA', [130, 132, 135]),
    AAPL: makeStock('AAPL', [200, 198, 201]),
    NOHIST: makeStock('NOHIST', []),
  };

  const articles = [
    { symbol: 'SPX', relatedTickers: ['SPX', 'NVDA'] },
    { symbol: 'SPX', relatedTickers: ['SPX', 'AAPL'] },
    { symbol: 'NOHIST', relatedTickers: ['NOHIST', 'NVDA'] },
    { symbol: 'SPX', relatedTickers: ['SPX'] },
  ];

  const firstRun = assignLeadTickers(articles, stocks);
  const secondRun = assignLeadTickers(articles, stocks);
  assert.deepEqual(firstRun, ['SPX', 'AAPL', 'NVDA', 'SPX']);
  assert.deepEqual(firstRun, secondRun);
});

test('extractSparklineCloses handles valid, missing, and invalid history safely', () => {
  assert.equal(extractSparklineCloses(undefined), undefined);
  assert.equal(extractSparklineCloses({ history: [] }), undefined);
  assert.equal(extractSparklineCloses({ history: [{ date: '2026-01-01', open: 1, high: 1, low: 1, close: 10, volume: 1 }] }), undefined);
  assert.deepEqual(extractSparklineCloses(makeStock('NVDA', [10, 12, 11])), [10, 12, 11]);
});

test('NewsCard renders clickable lead ticker button and excludes it from related ticker chips', () => {
  const html = renderToStaticMarkup(
    <NewsCard
      item={makeItem()}
      primaryTicker="NVDA"
      primaryChangePercent={1.5}
      primarySparkline={[10, 11, 12]}
      relatedTickers={['NVDA', 'AMD', 'INTC']}
    />
  );
  const nvdaMatches = html.match(/Filter news by NVDA/g) ?? [];
  assert.equal(nvdaMatches.length, 1);
  assert.match(html, /<button[^>]*type="button"[^>]*aria-label="Filter news by NVDA"[^>]*>NVDA<\/button>/);
  assert.match(html, /Filter news by AMD/);
  assert.match(html, /Filter news by INTC/);
});

test('assignLeadTickers preserves all 9 articles without dropping any when tickers repeat', () => {
  const stocks: Record<string, StockData> = {
    NVDA: makeStock('NVDA', [100, 102, 104]),
  };
  const nineArticles = Array.from({ length: 9 }, () => ({
    symbol: 'NVDA',
    relatedTickers: ['NVDA'],
  }));
  const assigned = assignLeadTickers(nineArticles, stocks);
  assert.equal(assigned.length, 9);
  assert.ok(assigned.every((t) => t === 'NVDA'));
});

test('NewsCard with showTickers=false (GRAPH PRICE mode) omits ticker header, sparkline, and ticker chips', () => {
  const html = renderToStaticMarkup(
    <NewsCard
      item={makeItem({ content: 'Detailed BTC price action context.' })}
      showTickers={false}
      relatedTickers={['BTC', 'ETH', 'COIN']}
    />
  );
  assert.doesNotMatch(html, /Filter news by/);
  assert.doesNotMatch(html, /<svg\b/);
  assert.match(html, /href="https:\/\/example\.com\/news\/1"/);
  assert.match(html, /target="_blank"/);
  assert.match(html, /Nvidia Faces New Probe/);
  assert.match(html, /<p[^>]*line-clamp-2[^>]*>Detailed BTC price action context\.<\/p>/);
});

test('computeNewsGridCapacity calculates columns, rows, and pageSize from container dimensions', () => {
  const narrow = computeNewsGridCapacity(390, 400);
  assert.equal(narrow.columns, 1);
  assert.equal(narrow.rows, 2);
  assert.equal(narrow.pageSize, 2);

  const medium = computeNewsGridCapacity(620, 560);
  assert.equal(medium.columns, 3);
  assert.equal(medium.rows, 3);
  assert.equal(medium.pageSize, 9);

  const wide = computeNewsGridCapacity(900, 560);
  assert.equal(wide.columns, 4);
  assert.equal(wide.rows, 3);
  assert.equal(wide.pageSize, 12);

  const invalid = computeNewsGridCapacity(0, 0);
  assert.equal(invalid.pageSize, 9);
});
