import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  MessageView,
  SourcesSection,
  isSafeHttpUrl,
  dedupeLinks,
  formatResponseTime,
  QIMessage,
} from '../src/components/MessageView';

test('isSafeHttpUrl allows only http and https URLs', () => {
  assert.equal(isSafeHttpUrl('https://example.com/news'), true);
  assert.equal(isSafeHttpUrl('http://example.com/news'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl('not-a-url'), false);
  assert.equal(isSafeHttpUrl(''), false);
});

test('dedupeLinks filters unsafe URLs and deduplicates by URL', () => {
  const result = dedupeLinks([
    { title: 'Reuters', url: 'https://www.reuters.com/article/1' },
    { title: 'Reuters Dup', url: 'https://www.reuters.com/article/1' },
    { title: 'Bad', url: 'javascript:alert(1)' },
    { title: 'Bloomberg', url: 'https://bloomberg.com/news/2' },
  ]);
  assert.equal(result.length, 2);
  assert.equal(result[0].domain, 'reuters.com');
  assert.equal(result[1].domain, 'bloomberg.com');
});

test('SourcesSection always renders toggle and omits unsafe URLs', () => {
  const emptyHtml = renderToStaticMarkup(React.createElement(SourcesSection, { links: [] }));
  assert.equal(emptyHtml.includes('SOURCES'), true);

  const unsafeHtml = renderToStaticMarkup(
    React.createElement(SourcesSection, {
      links: [{ title: 'XSS', url: 'javascript:alert(1)' }],
      expanded: true,
    })
  );
  assert.equal(unsafeHtml.includes('SOURCES'), true);
  assert.equal(unsafeHtml.includes('javascript:'), false);
});

test('SourcesSection is collapsed by default with SOURCES', () => {
  const html = renderToStaticMarkup(
    React.createElement(SourcesSection, {
      links: [
        { title: 'Reuters', url: 'https://reuters.com/a' },
        { title: 'CNBC', url: 'https://cnbc.com/b' },
      ],
    })
  );
  assert.equal(html.includes('aria-expanded="false"'), true);
  assert.equal(html.includes('SOURCES'), true);
  assert.equal(html.includes('SOURCES (2)'), false);
  assert.equal(html.includes('https://reuters.com/a'), false);
});

test('MessageView renders standalone and paired QI blocks identically', () => {
  const answer: QIMessage = {
    id: 'a1',
    role: 'qi',
    text: 'AAPL closed higher.',
    links: [{ title: 'Reuters', url: 'https://reuters.com/aapl' }],
    createdAt: '2026-12-08T18:29:00.000Z',
  };
  const question: QIMessage = {
    id: 'q1',
    role: 'user',
    text: 'Latest news on AAPL',
    createdAt: '2026-12-08T18:28:55.000Z',
  };

  const standaloneHtml = renderToStaticMarkup(
    React.createElement(MessageView, { answer })
  );
  const pairedHtml = renderToStaticMarkup(
    React.createElement(MessageView, { question, answer })
  );

  assert.equal(standaloneHtml.includes('USER'), false);
  assert.equal(pairedHtml.includes('USER'), false);
  assert.equal(standaloneHtml.includes('User query:'), false);
  assert.equal(pairedHtml.includes('<span class="sr-only">User query:</span>'), true);
  assert.equal(pairedHtml.includes('aria-hidden="true">&gt;</span>'), true);
  assert.equal(pairedHtml.includes('Latest news on AAPL'), true);

  // Both contain the exact same QI inner block
  assert.equal(standaloneHtml.includes('AAPL closed higher.'), true);
  assert.equal(pairedHtml.includes('AAPL closed higher.'), true);
  assert.equal(standaloneHtml.includes('SOURCES'), true);
  assert.equal(pairedHtml.includes('SOURCES'), true);

  // Completed responses hide the top QI badge row to save vertical space
  assert.equal(standaloneHtml.includes('QUORIX INTELLIGENCE'), false);
  assert.equal(pairedHtml.includes('QUORIX INTELLIGENCE'), false);
  assert.equal(standaloneHtml.includes('role="img" aria-label="QUORIX Intelligence" title="QUORIX Intelligence"'), false);
  assert.equal(pairedHtml.includes('role="img" aria-label="QUORIX Intelligence" title="QUORIX Intelligence"'), false);
});

test('MessageView pending state shows live trace with QiBadge and no bare QI label', () => {
  const html = renderToStaticMarkup(
    React.createElement(MessageView, {
      question: {
        id: 'q1',
        role: 'user',
        text: 'Explain CPI',
        createdAt: '2026-12-08T19:00:00.000Z',
      },
      isPending: true,
    })
  );
  assert.equal(html.includes('CONNECTING TO MODEL'), true);
  assert.equal(html.includes('QUORIX INTELLIGENCE'), false);
  assert.equal(html.includes('aria-busy="true"'), true);
  assert.equal(html.includes('aria-hidden="true"'), true);
  assert.equal(html.includes('qi-skeleton-bar'), false);
  assert.equal(html.includes('<svg'), true);
  assert.equal(html.includes('aria-live="polite"'), true);
  assert.equal(html.includes('ANALYSING SEC'), false);
  // Cursor follows label text in render order
  assert.equal(html.indexOf('CONNECTING TO MODEL') < html.indexOf('qi-cursor-blink'), true);
});

test('formatResponseTime and completed MessageView timer display', () => {
  assert.equal(formatResponseTime(0), '<0.1s');
  assert.equal(formatResponseTime(50), '<0.1s');
  assert.equal(formatResponseTime(99), '<0.1s');
  assert.equal(formatResponseTime(100), '0.1s');
  assert.equal(formatResponseTime(420), '0.4s');
  assert.equal(formatResponseTime(9950), '9.9s');
  assert.equal(formatResponseTime(9960), '10.0s');
  assert.equal(formatResponseTime(10000), '10.0s');

  const fastHtml = renderToStaticMarkup(
    React.createElement(MessageView, {
      question: {
        id: 'q-fast',
        role: 'user',
        text: 'Quick question',
        createdAt: '2026-12-08T18:28:59.000Z',
      },
      answer: {
        id: 'a-fast',
        role: 'qi',
        text: 'Quick reply.',
        elapsedMs: 42,
        createdAt: '2026-12-08T18:29:00.000Z',
      },
    })
  );
  assert.equal(
    fastHtml.includes('title="Response time">&lt;0.1s</span>'),
    true
  );

  const slowHtml = renderToStaticMarkup(
    React.createElement(MessageView, {
      question: {
        id: 'q-slow',
        role: 'user',
        text: 'Longer question',
        createdAt: '2026-12-08T18:28:55.000Z',
      },
      answer: {
        id: 'a-slow',
        role: 'qi',
        text: 'Longer reply.',
        elapsedMs: 9960,
        createdAt: '2026-12-08T18:29:05.000Z',
      },
    })
  );
  assert.equal(
    slowHtml.includes('title="Response time">10.0s</span>'),
    true
  );
  // Both header timer and MODEL DETAILS modal use formatResponseTime(answer.elapsedMs)
  const expectedLabel = formatResponseTime(9960);
  assert.equal(expectedLabel, '10.0s');
});

test('MessageView renders derived query subheader for tickerless headingless markdown prose', () => {
  const html = renderToStaticMarkup(
    React.createElement(MessageView, {
      question: {
        id: 'q-macro',
        role: 'user',
        text: 'Explain inflation logic and how CPI impacts 10Y yields',
        createdAt: '2026-12-08T18:28:55.000Z',
      },
      answer: {
        id: 'a-macro',
        role: 'qi',
        text: 'Higher CPI raises inflation expectations and pushes 10Y yields higher.',
        format: 'markdown',
        createdAt: '2026-12-08T18:29:00.000Z',
      },
    })
  );
  assert.equal(
    html.includes(
      '<h3 class="mb-2 text-sm font-bold uppercase tracking-wider text-[#ff9900]">Inflation logic and how CPI impacts 10Y yields</h3>'
    ),
    true
  );
  assert.equal(html.includes('SOURCES'), true);
});

test('SourcesSection synthesizes provider and model rows when explicit URLs are empty', () => {
  const fredHtml = renderToStaticMarkup(
    React.createElement(SourcesSection, {
      links: [],
      dataProviders: ['FRED'],
      expanded: true,
    })
  );
  assert.equal(fredHtml.includes('SOURCES'), true);
  assert.equal(fredHtml.includes('FRED (Federal Reserve Economic Data)'), true);

  const modelHtml = renderToStaticMarkup(
    React.createElement(SourcesSection, {
      links: [],
      modelId: 'openai/gpt-oss-20b',
      expanded: true,
    })
  );
  assert.equal(modelHtml.includes('SOURCES'), true);
  assert.equal(modelHtml.includes('Model: openai/gpt-oss-20b (no external data sources)'), true);
});
