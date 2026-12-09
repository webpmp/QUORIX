import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  GeminiQuotaBreaker,
  LOCAL_SYSTEM_INSTRUCTION,
  QiProvider,
  sanitizeLocalOutput,
  filterInvalidCitations,
  runQiProviderChain,
} from '../src/server/qiProviders';
import { MessageView, QIMessage } from '../src/components/MessageView';

test('LOCAL_SYSTEM_INSTRUCTION includes no-web-access and no-memory-prices rules', () => {
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('no live web access'), true);
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('Do not state current prices'), true);
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('do not have live data'), true);
});

test('sanitizeLocalOutput strips closed, multiple, and unclosed <think> blocks', () => {
  assert.equal(sanitizeLocalOutput('<think>hmm</think>Answer here.'), 'Answer here.');
  assert.equal(
    sanitizeLocalOutput('<think>a</think>Part 1<think>b</think> Part 2'),
    'Part 1 Part 2'
  );
  assert.equal(sanitizeLocalOutput('Answer.<think>unclosed reasoning'), 'Answer.');
});

test('filterInvalidCitations keeps valid [n] and strips out-of-range markers', () => {
  assert.equal(filterInvalidCitations('Fact [1] and [2] and [5].', 2), 'Fact [1] and [2] and .');
  assert.equal(filterInvalidCitations('Fact [1] with no sources.', 0), 'Fact  with no sources.');
});

test('GeminiQuotaBreaker opens on 429, honors retryAfter, and enforces daily budget', () => {
  const breaker = new GeminiQuotaBreaker(60_000, 2);
  const t0 = Date.UTC(2026, 11, 8, 18, 0, 0);

  assert.equal(breaker.isOpen(t0), false);
  breaker.recordSuccess(t0);
  breaker.recordSuccess(t0);
  // Daily budget of 2 reached
  assert.equal(breaker.isOpen(t0), true);

  // Next UTC day resets budget
  const tNextDay = Date.UTC(2026, 11, 9, 0, 1, 0);
  assert.equal(breaker.isOpen(tNextDay), false);

  // 429 with retryAfterSeconds=10
  assert.equal(GeminiQuotaBreaker.isQuotaError({ status: 429 }), true);
  breaker.recordQuotaError({ status: 429, retryAfterSeconds: 10 }, tNextDay);
  assert.equal(breaker.isOpen(tNextDay + 5000), true);
  assert.equal(breaker.isOpen(tNextDay + 11000), false);
});

test('runQiProviderChain respects QI_PROVIDER=local, none, QI_GROUNDING=off, and fallbacks', async () => {
  let geminiCalls = 0;
  let localCalls = 0;
  let lastWantGrounding: boolean | undefined;

  const fakeGemini: QiProvider = {
    id: 'gemini',
    isAvailable: async () => true,
    generate: async (req) => {
      geminiCalls++;
      lastWantGrounding = req.wantGrounding;
      return { text: 'Gemini answer', sources: [], providerId: 'gemini', grounded: false };
    },
  };

  const fakeLocal: QiProvider = {
    id: 'local',
    isAvailable: async () => true,
    generate: async () => {
      localCalls++;
      return { text: 'Local answer [1] [9]', sources: [], providerId: 'local', grounded: false };
    },
  };

  // QI_PROVIDER=local never calls Gemini
  const localOnly = await runQiProviderChain({
    providers: { gemini: fakeGemini, local: fakeLocal },
    breaker: new GeminiQuotaBreaker(),
    providerOverride: 'local',
    wantGrounding: true,
    geminiSystem: 'sys',
    localSystem: 'sys',
    geminiPrompt: 'p',
    localPrompt: 'p',
    localSources: [{ title: 'Reuters', publisher: 'Reuters', domain: 'reuters.com', url: 'https://reuters.com/1' }],
  });
  assert.equal(geminiCalls, 0);
  assert.equal(localCalls, 1);
  assert.equal(localOnly.result?.text, 'Local answer [1] ');

  // QI_PROVIDER=none calls neither
  const noneRes = await runQiProviderChain({
    providers: { gemini: fakeGemini, local: fakeLocal },
    breaker: new GeminiQuotaBreaker(),
    providerOverride: 'none',
    wantGrounding: true,
    geminiSystem: 'sys',
    localSystem: 'sys',
    geminiPrompt: 'p',
    localPrompt: 'p',
  });
  assert.equal(noneRes.result, null);
  assert.equal(geminiCalls, 0);
  assert.equal(localCalls, 1);

  // QI_GROUNDING=off passes wantGrounding=false to Gemini
  await runQiProviderChain({
    providers: { gemini: fakeGemini, local: fakeLocal },
    breaker: new GeminiQuotaBreaker(),
    groundingSetting: 'off',
    wantGrounding: true,
    geminiSystem: 'sys',
    localSystem: 'sys',
    geminiPrompt: 'p',
    localPrompt: 'p',
  });
  assert.equal(geminiCalls, 1);
  assert.equal(lastWantGrounding, false);
});

test('MessageView renders provenance lines for local and limitReached cases only', () => {
  const base: QIMessage = {
    id: 'm1',
    role: 'qi',
    text: 'Answer',
    format: 'markdown',
    createdAt: '2026-12-08T18:00:00.000Z',
  };

  const localNoSrc = renderToStaticMarkup(
    React.createElement(MessageView, { answer: { ...base, provider: 'local', grounded: false } })
  );
  assert.equal(localNoSrc.includes('LOCAL MODEL · NO LIVE WEB SOURCES'), true);

  const localWithSrc = renderToStaticMarkup(
    React.createElement(MessageView, {
      answer: {
        ...base,
        provider: 'local',
        links: [{ title: 'Reuters', url: 'https://reuters.com/1' }],
      },
    })
  );
  assert.equal(localWithSrc.includes('LOCAL MODEL'), true);
  assert.equal(localWithSrc.includes('NO LIVE WEB SOURCES'), false);

  const limitLocal = renderToStaticMarkup(
    React.createElement(MessageView, {
      answer: { ...base, provider: 'local', limitReached: true },
    })
  );
  assert.equal(limitLocal.includes('GEMINI LIMIT REACHED · LOCAL MODEL'), true);

  const limitFallback = renderToStaticMarkup(
    React.createElement(MessageView, {
      answer: { ...base, provider: 'fallback', limitReached: true },
    })
  );
  assert.equal(limitFallback.includes('GEMINI LIMIT REACHED'), true);

  const geminiHtml = renderToStaticMarkup(
    React.createElement(MessageView, { answer: { ...base, provider: 'gemini' } })
  );
  assert.equal(geminiHtml.includes('LOCAL MODEL'), false);
  assert.equal(geminiHtml.includes('LIMIT REACHED'), false);
});
