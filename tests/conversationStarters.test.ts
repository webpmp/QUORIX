import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildQiStarters,
  cleanCompanyName,
  ConversationStarters,
  pickStarterContext,
} from '../src/components/ConversationStarters';
import { classifyQiQuery } from '../src/utils/qiQueryClassifier';

test('cleanCompanyName strips legal suffixes and falls back on long/odd names', () => {
  assert.equal(cleanCompanyName('NVIDIA Corporation', 'NVDA'), 'NVIDIA');
  assert.equal(cleanCompanyName('Apple Inc.', 'AAPL'), 'Apple');
  assert.equal(cleanCompanyName('Alphabet Inc. Class A', 'GOOGL'), 'Alphabet');
  assert.equal(cleanCompanyName('Very Long Company Name That Exceeds Twenty Five Chars Ltd.', 'LONG'), 'LONG');
  assert.equal(cleanCompanyName('Weird@Name!', 'ODD'), 'ODD');
  assert.equal(cleanCompanyName(undefined, 'MSFT'), 'MSFT');
});

test('buildQiStarters full context routes every starter correctly and never outputs AAPL', () => {
  const built = buildQiStarters({
    currentTicker: 'NVDA',
    currentCompanyName: 'NVIDIA Corporation',
    secondTicker: 'AMD',
  });

  assert.equal(built.hint, undefined);
  assert.equal(built.categories.length, 4);

  const allText = built.categories.flatMap((c) => c.items).join('\n');
  assert.equal(allText.includes('AAPL'), false);

  for (const cat of built.categories) {
    for (const item of cat.items) {
      if (cat.title === 'Company & Stock Deep-Dives') {
        assert.equal(classifyQiQuery(item, 1, 1), 'des');
      } else if (cat.title === 'Stock Comparisons') {
        assert.equal(classifyQiQuery(item, 2, 2), 'compare');
      } else if (cat.title === 'Live News & Web-Grounded Queries') {
        assert.equal(classifyQiQuery(item, 1, 1), 'news');
      }
    }
  }
});

test('buildQiStarters one ticker omits Stock Comparisons', () => {
  const built = buildQiStarters({
    currentTicker: 'MSFT',
    currentCompanyName: 'Microsoft Corporation',
  });
  assert.equal(built.categories.some((c) => c.title === 'Stock Comparisons'), false);
  assert.equal(built.categories.length, 3);
});

test('buildQiStarters no ticker or non-equity shows only Macro + hint', () => {
  const noTicker = buildQiStarters({});
  assert.equal(noTicker.categories.length, 1);
  assert.equal(noTicker.categories[0].title, 'Macro, Rates & Commodities');
  assert.equal(noTicker.hint, 'Type a ticker to get stock-specific suggestions.');

  const nonEquity = buildQiStarters({ currentTicker: 'SPX' });
  assert.equal(nonEquity.categories.length, 1);
  assert.equal(nonEquity.hint, 'Type a ticker to get stock-specific suggestions.');
});

test('buildQiStarters falls back to ticker when company name triggers macro keyword (e.g. Gold Fields)', () => {
  const built = buildQiStarters({
    currentTicker: 'GFI',
    currentCompanyName: 'Gold Fields Ltd.',
  });
  const deepDive = built.categories.find((c) => c.title === 'Company & Stock Deep-Dives');
  assert.ok(deepDive);
  const segmentsItem = deepDive.items.find((i) => i.includes('business segments'));
  assert.ok(segmentsItem);
  assert.equal(segmentsItem.includes('GFI'), true);
  assert.equal(segmentsItem.includes('Gold Fields'), false);
  assert.equal(classifyQiQuery(segmentsItem, 1, 1), 'des');
});

test('pickStarterContext prefers same-sector secondTicker and skips non-equity current', () => {
  const ctx = pickStarterContext({
    selectedTicker: 'SPX',
    hasResearchedTicker: true,
    trackedTickers: ['NVDA', 'JPM', 'AMD'],
    stocks: {
      NVDA: { name: 'NVIDIA Corp.', sector: 'Technology' },
      JPM: { name: 'JPMorgan Chase & Co.', sector: 'Financials' },
      AMD: { name: 'Advanced Micro Devices, Inc.', sector: 'Technology' },
    },
  });
  assert.equal(ctx.currentTicker, 'NVDA');
  assert.equal(ctx.secondTicker, 'AMD');
});

test('ConversationStarters renders collapsed and expanded states', () => {
  const collapsedHtml = renderToStaticMarkup(
    React.createElement(ConversationStarters, {
      context: { currentTicker: 'NVDA' },
      expanded: false,
      onToggle: () => {},
      onSelectStarter: () => {},
    })
  );
  assert.equal(collapsedHtml.includes('aria-expanded="false"'), true);
  assert.equal(collapsedHtml.includes('Describe NVDA'), false);

  const expandedHtml = renderToStaticMarkup(
    React.createElement(ConversationStarters, {
      context: { currentTicker: 'NVDA' },
      expanded: true,
      onToggle: () => {},
      onSelectStarter: () => {},
    })
  );
  assert.equal(expandedHtml.includes('aria-expanded="true"'), true);
  assert.equal(expandedHtml.includes('Describe NVDA'), true);
});
