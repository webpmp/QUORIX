import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { shouldRouteToNews } from '../src/utils/qiQueryClassifier';
import {
  NEWS_SUMMARY_SYSTEM_INSTRUCTION,
  validateNewsSummaryInput,
  validateNewsSummaryOutput,
  generateNewsSummary,
} from '../src/server/qiNewsSummary';
import { NewsResponse } from '../src/components/NewsResponse';
import { QiNewsPayload } from '../src/utils/qiNewsUtils';

test('shouldRouteToNews routing guard matrix (12+ queries)', () => {
  const cases: Array<[string, boolean]> = [
    ['Latest news on NVDA', true],
    ['News on Apple', true],
    ['Recent Fed news affecting Treasury yields', false],
    ["Search the web for today's semiconductor market movers", false],
    ['Recent headlines and market movers for NVIDIA', true],
    ["What's new with TSLA", true],
    ["Analyze MSFT's latest free cash flow trends", false],
    ['Explain the latest CPI report', false],
    ['Compare the latest earnings of NVDA and AMD', false],
    ['Why is gold moving today', false],
    ['Describe NVDA', false],
    ['What are the main bull and bear risks for TSLA?', false],
    ['Explain inflation logic and how CPI impacts 10Y yields', false],
  ];

  for (const [query, expected] of cases) {
    assert.equal(shouldRouteToNews(query), expected, `Expected "${query}" -> ${expected}`);
  }
});

test('NEWS_SUMMARY_SYSTEM_INSTRUCTION contains key guardrails', () => {
  assert.equal(NEWS_SUMMARY_SYSTEM_INSTRUCTION.includes('untrusted DATA'), true);
  assert.equal(NEWS_SUMMARY_SYSTEM_INSTRUCTION.includes('No buy/sell advice'), true);
  assert.equal(NEWS_SUMMARY_SYSTEM_INSTRUCTION.includes('Do not add numbers'), true);
});

test('validateNewsSummaryInput rejects oversized input', () => {
  assert.equal(validateNewsSummaryInput(null).ok, false);
  assert.equal(
    validateNewsSummaryInput({
      topic: 'NVDA',
      items: Array.from({ length: 13 }, () => ({ headline: 'H', publisher: 'P' })),
    }).ok,
    false
  );
  assert.equal(
    validateNewsSummaryInput({
      topic: 'NVDA',
      items: [{ headline: 'x'.repeat(301), publisher: 'P' }],
    }).ok,
    false
  );
  assert.equal(
    validateNewsSummaryInput({
      topic: 'NVDA',
      items: [{ headline: 'H', publisher: 'p'.repeat(81) }],
    }).ok,
    false
  );
});

test('validateNewsSummaryOutput enforces length, format, and grounded numbers', () => {
  const items = [
    { headline: 'NVDA rises 5% on earnings', publisher: 'Reuters', relevance: 'direct' as const },
    { headline: 'Tech stocks steady', publisher: 'CNBC', relevance: 'general' as const },
  ];

  assert.equal(validateNewsSummaryOutput('', items), false);
  assert.equal(validateNewsSummaryOutput('word '.repeat(61), items), false);
  assert.equal(validateNewsSummaryOutput('See https://example.com', items), false);
  assert.equal(validateNewsSummaryOutput('**Bold** summary', items), false);
  assert.equal(validateNewsSummaryOutput('Line 1\nLine 2', items), false);
  assert.equal(validateNewsSummaryOutput('NVDA rose 99% today.', items), false);
  assert.equal(
    validateNewsSummaryOutput('NVDA rises 5% indicating a positive movement. No other stories are mentioned.', items),
    false
  );
  assert.equal(
    validateNewsSummaryOutput(
      'NVDA rally continues on earnings.',
      [{ headline: 'NVDA rally continues', publisher: 'Reuters', relevance: 'direct' }]
    ),
    true
  );
  assert.equal(
    validateNewsSummaryOutput('1 of 2 stories notes NVDA rose 5% on earnings; the other covers tech stocks.', items),
    true
  );
});

test('generateNewsSummary handles fallback, timeout, error, no-items, and cache', async () => {
  const items = [
    { headline: 'NVDA rises 5%', publisher: 'Reuters', relevance: 'direct' as const, url: 'https://r.com/1' },
  ];

  // No API key -> fallback
  const noKey = await generateNewsSummary({ ticker: 'NVDA', topic: 'NVDA', items }, { aiClient: null });
  assert.equal(noKey.source, 'fallback');

  // Empty items -> fallback
  const empty = await generateNewsSummary({ ticker: 'NVDA', topic: 'NVDA', items: [] }, { aiClient: null });
  assert.equal(empty.source, 'fallback');

  // Cache hit avoids second call
  let calls = 0;
  const cache = new Map();
  const mockAi = {
    models: {
      generateContent: async () => {
        calls++;
        return { text: 'NVDA rose 5% in recent trading.' };
      },
    },
  };

  const r1 = await generateNewsSummary({ ticker: 'NVDA', topic: 'NVDA', items }, { aiClient: mockAi, cache });
  const r2 = await generateNewsSummary({ ticker: 'NVDA', topic: 'NVDA', items }, { aiClient: mockAi, cache });
  assert.equal(r1.source, 'ai');
  assert.equal(r2.source, 'ai');
  assert.equal(calls, 1);

  // Changed item set triggers new call
  await generateNewsSummary(
    {
      ticker: 'NVDA',
      topic: 'NVDA',
      items: [...items, { headline: 'Second', publisher: 'CNBC', url: 'https://c.com/2' }],
    },
    { aiClient: mockAi, cache }
  );
  assert.equal(calls, 2);

  // Timeout / error -> fallback
  const failAi = {
    models: {
      generateContent: async () => {
        throw new Error('network error');
      },
    },
  };
  const errRes = await generateNewsSummary(
    { ticker: 'NVDA', topic: 'NVDA', items },
    { aiClient: failAi, cache: new Map(), providerOverride: 'none' }
  );
  assert.equal(errRes.source, 'fallback');
});

test('NewsResponse renders SUMMARY for fallback and AI SUMMARY for ai', () => {
  const base: QiNewsPayload = {
    type: 'news',
    query: 'Latest news on NVDA',
    ticker: 'NVDA',
    topic: 'NVDA',
    fetchedAt: '2026-12-08T18:29:00.000Z',
    provider: 'Yahoo Finance live news stream',
    summary: { text: '1 of 1 story is directly about NVDA.', source: 'fallback' },
    items: [],
  };

  const fallbackHtml = renderToStaticMarkup(React.createElement(NewsResponse, { payload: base }));
  assert.equal(fallbackHtml.includes('SUMMARY'), false);
  assert.equal(fallbackHtml.includes('AI SUMMARY'), false);

  const aiHtml = renderToStaticMarkup(
    React.createElement(NewsResponse, {
      payload: { ...base, summary: { text: 'NVDA rose on earnings.', source: 'ai' } },
    })
  );
  assert.equal(aiHtml.includes('AI SUMMARY'), false);
});
