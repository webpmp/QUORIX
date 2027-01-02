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
import {
  MessageView,
  QIMessage,
  stripInlineCitations,
  linkReferencedArticleTitles,
} from '../src/components/MessageView';
import { isStatusQuery } from '../src/utils/qiQueryClassifier';

test('LOCAL_SYSTEM_INSTRUCTION includes no-web-access, no-sources-list, and 2% inflation goal rules', () => {
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('no live web access'), true);
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('Do not state current prices'), true);
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('do not have live data'), true);
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('Do not write a sources list'), true);
  assert.equal(LOCAL_SYSTEM_INSTRUCTION.includes('2%'), true);
  assert.match(LOCAL_SYSTEM_INSTRUCTION, /markdown\s+tables/i);
  assert.match(LOCAL_SYSTEM_INSTRUCTION, /comparable\s+financial\s+metrics/i);
  assert.match(LOCAL_SYSTEM_INSTRUCTION, /bullet\s+lists/i);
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

test('stripInlineCitations removes bracketed numeric markers like [4], [1], and 【4】', () => {
  assert.equal(
    stripInlineCitations('The market fell [4]. Rising volatility weighed on sentiment [1][2].'),
    'The market fell. Rising volatility weighed on sentiment.'
  );
  assert.equal(
    stripInlineCitations('The Fed minutes turned hawkish【4】. VIX rose to 18.10【4】.'),
    'The Fed minutes turned hawkish. VIX rose to 18.10.'
  );
  assert.equal(
    stripInlineCitations(
      'Broad selling hit 10 of 11 sectors [market snapshot]. Yields jumped 14.4 bps [Source: Reuters]. Tech fell 1.69% [Yahoo Finance] and volatility climbed [Bloomberg].'
    ),
    'Broad selling hit 10 of 11 sectors. Yields jumped 14.4 bps. Tech fell 1.69% and volatility climbed.'
  );
  assert.equal(
    stripInlineCitations(
      'NVDA rose 3.2% (Source: CNBC) on strong guidance (via Reuters) with revenue up 12% (Yahoo Finance).'
    ),
    'NVDA rose 3.2% on strong guidance with revenue up 12%.'
  );
  // Preserves legitimate financial data, tickers, dates, percentages, and prose
  assert.equal(
    stripInlineCitations('AAPL [Q1 2026] returned +4.2% (range -1.5% to +6.0%) with P/E at 28.4x.'),
    'AAPL [Q1 2026] returned +4.2% (range -1.5% to +6.0%) with P/E at 28.4x.'
  );
  // Removes [headline 1] and [source 3] while preserving markdown article-title hyperlinks
  assert.equal(
    stripInlineCitations(
      'As reported in [US closes lower as Fed favors more rate hikes](https://example.com/fed) [headline 1][source 3], yields jumped.'
    ),
    'As reported in [US closes lower as Fed favors more rate hikes](https://example.com/fed), yields jumped.'
  );
});

test('linkReferencedArticleTitles deterministically links matching plain-text titles to exact URLs', () => {
  const links = [
    {
      title: 'Reuters: US closes lower as Fed favors more rate hikes',
      url: 'https://www.reuters.com/markets/us-closes-lower-fed',
    },
    {
      title: 'Reuters: Treasury yields climb to multi-year highs',
      url: 'https://www.reuters.com/markets/yields',
    },
    {
      title: 'CNBC: Unreferenced corporate earnings roundup',
      url: 'https://www.cnbc.com/earnings',
    },
    {
      title: 'Yahoo: Ambiguous headline title for testing',
      url: 'https://example.com/a',
    },
    {
      title: 'Bloomberg: Ambiguous headline title for testing',
      url: 'https://example.com/b',
    },
    {
      title: 'Biztoc.com: Aggregator link that redirects to homepage',
      url: 'https://biztoc.com/x/5eb531cb94576023',
    },
  ];

  // Single match with quotes around title
  assert.equal(
    linkReferencedArticleTitles(
      "The strongest credible catalyst is the Fed's stance on further rate hikes, as reported in 'US closes lower as Fed favors more rate hikes.'",
      links
    ),
    "The strongest credible catalyst is the Fed's stance on further rate hikes, as reported in '[US closes lower as Fed favors more rate hikes](https://www.reuters.com/markets/us-closes-lower-fed).'"
  );

  // Multiple independent matches, skips unreferenced, ambiguous, and unusable aggregator URLs
  assert.equal(
    linkReferencedArticleTitles(
      'Fed moves cited in US closes lower as Fed favors more rate hikes while Treasury yields climb to multi-year highs. Ambiguous headline title for testing stays plain. Aggregator link that redirects to homepage stays plain.',
      links
    ),
    'Fed moves cited in [US closes lower as Fed favors more rate hikes](https://www.reuters.com/markets/us-closes-lower-fed) while [Treasury yields climb to multi-year highs](https://www.reuters.com/markets/yields). Ambiguous headline title for testing stays plain. Aggregator link that redirects to homepage stays plain.'
  );

  // Does not double-link already-linked markdown titles
  const alreadyLinked =
    'Reported in [US closes lower as Fed favors more rate hikes](https://www.reuters.com/markets/us-closes-lower-fed).';
  assert.equal(linkReferencedArticleTitles(alreadyLinked, links), alreadyLinked);

  // Unwraps malformed nested markdown links to a single clean link
  assert.equal(
    linkReferencedArticleTitles(
      'Reported in [US closes lower as Fed favors more rate hikes]([https://www.reuters.com/markets/us-closes-lower-fed](https://www.reuters.com/markets/us-closes-lower-fed)).',
      links
    ),
    'Reported in [US closes lower as Fed favors more rate hikes](https://www.reuters.com/markets/us-closes-lower-fed).'
  );
});

test('MessageView renders market_session narrative with clickable article link and no raw inline citations', () => {
  const html = renderToStaticMarkup(
    React.createElement(MessageView, {
      question: 'why was the market down today?',
      answer: {
        id: 'ms-1',
        text: '',
        format: 'markdown',
        links: [
          {
            title: 'Reuters: US closes lower as Fed favors more rate hikes',
            url: 'https://www.reuters.com/markets/us-closes-lower-fed',
          },
        ],
        payload: {
          kind: 'market_session',
          narrative:
            'The strongest credible catalyst is “US closes lower as Fed favors more rate hikes” [1].',
          session: { state: 'CLOSED', sessionDate: '2026-12-31', asOfEt: '16:00 ET', label: 'CLOSED' },
          indexes: [],
          sectors: [],
          indicators: [],
          sectorBreadth: { advancing: 0, declining: 0, unchanged: 0, best: null, worst: null },
        } as any,
      } as any,
    })
  );
  assert.match(html, /href="https:\/\/www\.reuters\.com\/markets\/us-closes-lower-fed"/);
  assert.match(html, />US closes lower as Fed favors more rate hikes</);
  assert.equal(html.includes('[1]'), false);
});

test('QiTickerBlockHeader renders 32px logo and dispatches all 6 commands with ticker', async () => {
  const { QiTickerBlockHeader, QI_TICKER_COMMANDS } = await import(
    '../src/components/QiTickerBlockHeader'
  );
  const html = renderToStaticMarkup(
    React.createElement(QiTickerBlockHeader, {
      ticker: 'AMZN',
      name: 'Amazon.com, Inc.',
      exchange: 'NASDAQ',
      onOpenCommand: () => {},
    })
  );
  assert.match(html, /width:32px;height:32px/);
  assert.match(html, />AMZN</);
  assert.match(html, />Amazon\.com, Inc\.</);
  assert.doesNotMatch(html, />NASDAQ</);
  for (const cmd of QI_TICKER_COMMANDS) {
    assert.equal(html.includes(`>${cmd}<`), true);
    assert.equal(html.includes(`aria-label="Run ${cmd} AMZN in the terminal"`), true);
  }
});

test('QiTickerBlockHeader renders multi-ticker VS comparison without command buttons and hides when empty', async () => {
  const { QiTickerBlockHeader, QI_TICKER_COMMANDS } = await import(
    '../src/components/QiTickerBlockHeader'
  );
  const compareHtml = renderToStaticMarkup(
    React.createElement(QiTickerBlockHeader, {
      tickers: ['AAPL', 'NVDA'],
      onOpenCommand: () => {},
    })
  );
  assert.match(compareHtml, />AAPL</);
  assert.match(compareHtml, />NVDA</);
  assert.match(compareHtml, />VS</);
  assert.equal(compareHtml.includes('>COMPARE<'), false);
  assert.equal((compareHtml.match(/width:32px;height:32px/g) || []).length, 2);
  for (const cmd of QI_TICKER_COMMANDS) {
    assert.equal(compareHtml.includes(`>${cmd}<`), false);
  }

  const emptyHtml = renderToStaticMarkup(
    React.createElement(QiTickerBlockHeader, { tickers: [] })
  );
  assert.equal(emptyHtml, '');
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

test('MessageView renders provenance icons for local and limitReached cases', () => {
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
  assert.equal(localNoSrc.includes('Model &amp; data details: LOCAL'), true);
  assert.equal(localNoSrc.includes('DATA:'), false);

  const limitLocal = renderToStaticMarkup(
    React.createElement(MessageView, {
      answer: { ...base, provider: 'local', limitReached: true },
    })
  );
  assert.equal(limitLocal.includes('bg-[#ff9900]'), false);

  const geminiHtml = renderToStaticMarkup(
    React.createElement(MessageView, { answer: { ...base, provider: 'gemini', modelId: 'gemini-4-hydrogen' } })
  );
  assert.equal(geminiHtml.includes('Model &amp; data details: GEMINI gemini-4-hydrogen'), true);
  assert.equal(geminiHtml.includes('bg-[#ff9900]'), false);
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
