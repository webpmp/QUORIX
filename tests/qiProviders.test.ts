import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  GeminiQuotaBreaker,
  LOCAL_SYSTEM_INSTRUCTION,
  QiProvider,
  getGeminiThinkingLevel,
  sanitizeLocalOutput,
  filterInvalidCitations,
  runQiProviderChain,
} from '../src/server/qiProviders';
import { MessageView, QIMessage } from '../src/components/MessageView';
import { isStatusQuery } from '../src/utils/qiQueryClassifier';

test('LOCAL_SYSTEM_INSTRUCTION includes no-web-access, no-sources-list, and 2% inflation goal rules', () => {
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('no live web access'), true);
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('Do not state current prices'), true);
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('do not have live data'), true);
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('Do not write a sources list'), true);
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('2%'), true);
});

test('sanitizeLocalOutput strips closed, multiple, unclosed <think> blocks, and leaked sources', () => {
  assert.equal(sanitizeLocalOutput('<think>hmm</think>Answer here.'), 'Answer here.');
  assert.equal(
    sanitizeLocalOutput('<think>a</think>Part 1<think>b</think> Part 2'),
    'Part 1 Part 2'
  );
  assert.equal(sanitizeLocalOutput('Answer.<think>unclosed reasoning'), 'Answer.');
  assert.equal(
    sanitizeLocalOutput('CPI rose [1].\n[[1]fred.stlouisfed.orgfred.stlouisfed.org](https://fred.stlouisfed.org/)'),
    'CPI rose [1].'
  );
  assert.equal(
    sanitizeLocalOutput('CPI rose.\n\nSources:\n- [1] FRED'),
    'CPI rose.'
  );
});

test('filterInvalidCitations keeps valid [n] and strips out-of-range markers', () => {
  assert.equal(filterInvalidCitations('Fact [1] and [2] and [5].', 2), 'Fact [1] and [2] and .');
  assert.equal(filterInvalidCitations('Fact [1] with no sources.', 0), 'Fact  with no sources.');
});

test('GeminiQuotaBreaker opens on 429 per model, honors retryAfter, and enforces daily budget per model', () => {
  const breaker = new GeminiQuotaBreaker(60_000, 2);
  const t0 = Date.UTC(2026, 11, 8, 18, 0, 0);

  assert.equal(breaker.isOpen('gemini-4-hydrogen', t0), false);
  breaker.recordSuccess('gemini-4-hydrogen', t0);
  breaker.recordSuccess('gemini-4-hydrogen', t0);
  // Daily budget of 2 reached for gemini-4-hydrogen, but gemini-3.8-flash is still open
  assert.equal(breaker.isOpen('gemini-4-hydrogen', t0), true);
  assert.equal(breaker.isOpen('gemini-3.8-flash', t0), false);

  // Next UTC day resets budget
  const tNextDay = Date.UTC(2026, 11, 9, 0, 1, 0);
  assert.equal(breaker.isOpen('gemini-4-hydrogen', tNextDay), false);

  // 429 with retryAfterSeconds=10
  assert.equal(GeminiQuotaBreaker.isQuotaError({ status: 429 }), true);
  breaker.recordQuotaError({ status: 429, retryAfterSeconds: 10 }, 'gemini-4-hydrogen', tNextDay);
  assert.equal(breaker.isOpen('gemini-4-hydrogen', tNextDay + 5000), true);
  assert.equal(breaker.isOpen('gemini-4-hydrogen', tNextDay + 11000), false);

  // 401 auth failure blocks globally
  breaker.recordNonQuotaError({ status: 401 }, 'gemini-4-hydrogen', tNextDay + 12000);
  assert.equal(breaker.isOpen('gemini-3.8-flash', tNextDay + 12500), true);
});

test('runQiProviderChain fails over from primary 429 to GEMINI_FALLBACK_MODELS', async () => {
  const calls: string[] = [];
  const fakeGemini: QiProvider = {
    id: 'gemini',
    isAvailable: async () => true,
    generate: async (req) => {
      const m = req.model || 'gemini-4-hydrogen';
      calls.push(m);
      if (m === 'gemini-4-hydrogen') {
        const err: any = new Error('429 RESOURCE_EXHAUSTED');
        err.status = 429;
        throw err;
      }
      return { text: 'Failover answer', sources: [], providerId: 'gemini', modelId: m, grounded: false };
    },
  };

  const res = await runQiProviderChain({
    providers: { gemini: fakeGemini, local: undefined },
    breaker: new GeminiQuotaBreaker(),
    wantGrounding: false,
    geminiSystem: 'sys',
    localSystem: 'sys',
    geminiPrompt: 'p',
    localPrompt: 'p',
  });

  assert.deepEqual(calls, ['gemini-4-hydrogen', 'gemini-3.8-flash']);
  assert.equal(res.result?.modelId, 'gemini-3.8-flash');
  assert.equal(res.result?.text, 'Failover answer');
  assert.equal(res.limitReached, true);
});

test('GeminiQuotaBreaker separates generate and grounding breakers', () => {
  const breaker = new GeminiQuotaBreaker();
  const t0 = Date.UTC(2026, 11, 8, 18, 0, 0);

  assert.equal(breaker.isGroundingOpen('gemini-4-hydrogen', t0), false);
  assert.equal(breaker.isOpen('gemini-4-hydrogen', t0), false);

  // Grounding limit 0 / unsupported marks grounding open globally, but generate stays closed
  breaker.recordGroundingError({ status: 429, message: 'limit: 0' }, 'gemini-4-hydrogen', t0);
  assert.equal(breaker.isGroundingOpen('gemini-4-hydrogen', t0), true);
  assert.equal(breaker.isGroundingOpen('gemini-3.8-flash', t0), true);
  assert.equal(breaker.isOpen('gemini-4-hydrogen', t0), false);
  assert.equal(
    breaker.getGroundingStatus('gemini-4-hydrogen', t0),
    "Search grounding: not available on this key's tier"
  );
});

test('getGeminiThinkingLevel applies to Gemini 2.5+/3+/4+ only', () => {
  assert.equal(getGeminiThinkingLevel('gemini-4-hydrogen', 'answer'), 'LOW');
  assert.equal(getGeminiThinkingLevel('gemini-1.5-pro', 'answer'), undefined);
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

test('isStatusQuery matches provider/model + usage keywords and rejects non-status queries', () => {
  assert.equal(isStatusQuery('re you using local server or gemini?'), true);
  assert.equal(isStatusQuery('which model are you using'), true);
  assert.equal(isStatusQuery('is lm studio connected'), true);
  assert.equal(isStatusQuery('Describe NVDA'), false);
  assert.equal(isStatusQuery('Latest news on AAPL'), false);
  assert.equal(isStatusQuery('Explain how CPI impacts 10Y yields'), false);
});

test('runQiProviderChain tries Gemini ungrounded when grounding is open, before local', async () => {
  const breaker = new GeminiQuotaBreaker();
  breaker.recordGroundingError({ status: 429, message: 'limit: 0' }, 'gemini-4-hydrogen');

  let localCalled = false;
  const fakeGemini: QiProvider = {
    id: 'gemini',
    isAvailable: async () => true,
    generate: async (req) => {
      assert.equal(req.wantGrounding, false);
      return { text: 'Gemini ungrounded answer', sources: [], providerId: 'gemini', modelId: 'gemini-4-hydrogen', grounded: false };
    },
  };
  const fakeLocal: QiProvider = {
    id: 'local',
    isAvailable: async () => true,
    generate: async () => {
      localCalled = true;
      return { text: 'Local answer', sources: [], providerId: 'local', grounded: false };
    },
  };

  const res = await runQiProviderChain({
    providers: { gemini: fakeGemini, local: fakeLocal },
    breaker,
    wantGrounding: true,
    geminiSystem: 'sys',
    localSystem: 'sys',
    geminiPrompt: 'p',
    localPrompt: 'p',
  });
  assert.equal(res.result?.providerId, 'gemini');
  assert.equal(localCalled, false);
});
