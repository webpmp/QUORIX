import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMarketCausalContext,
  buildMarketCausalPrompt,
  buildDeterministicMarketSummary,
  filterRelevantMarketHeadlines,
  MARKET_CAUSAL_SYSTEM_INSTRUCTION,
  type MarketSessionSnapshot,
} from '../src/server/marketSessionSnapshot';

function makeSnapshot(): MarketSessionSnapshot {
  return {
    session: {
      state: 'CLOSED',
      sessionDate: '2026-12-31',
      isComplete: true,
      asOf: '2026-12-31T21:00:00.000Z',
      asOfEt: '16:00 ET',
      timezone: 'America/New_York',
      delayNote: 'data may be delayed',
      earlyClose: false,
    },
    indexes: [
      {
        symbol: '^GSPC',
        label: 'S&P 500',
        price: 5850,
        change: -68.5,
        changePercent: -1.16,
        quoteTime: '2026-12-31T21:00:00.000Z',
        quoteTimeEt: '16:00 ET',
      },
      {
        symbol: '^DJI',
        label: 'Dow Jones',
        price: 42100,
        change: -464,
        changePercent: -1.09,
        quoteTime: '2026-12-31T21:00:00.000Z',
        quoteTimeEt: '16:00 ET',
      },
      {
        symbol: '^IXIC',
        label: 'Nasdaq Composite',
        price: 19200,
        change: -245,
        changePercent: -1.26,
        quoteTime: '2026-12-31T21:00:00.000Z',
        quoteTimeEt: '16:00 ET',
      },
      {
        symbol: '^RUT',
        label: 'Russell 2000',
        price: 2210,
        change: -20.8,
        changePercent: -0.93,
        quoteTime: '2026-12-31T21:00:00.000Z',
        quoteTimeEt: '16:00 ET',
      },
    ],
    sectors: [
      {
        symbol: 'XLK',
        label: 'Technology',
        available: true,
        price: 230,
        change: -3.95,
        changePercent: -1.69,
        quoteTime: '2026-12-31T21:00:00.000Z',
        quoteTimeEt: '16:00 ET',
      },
      {
        symbol: 'XLI',
        label: 'Industrials',
        available: true,
        price: 132,
        change: -2.34,
        changePercent: -1.74,
        quoteTime: '2026-12-31T21:00:00.000Z',
        quoteTimeEt: '16:00 ET',
      },
      {
        symbol: 'XLE',
        label: 'Energy',
        available: true,
        price: 92,
        change: 0.45,
        changePercent: 0.49,
        quoteTime: '2026-12-31T21:00:00.000Z',
        quoteTimeEt: '16:00 ET',
      },
    ],
    indicators: [
      {
        symbol: '^VIX',
        label: 'VIX',
        kind: 'vix',
        available: true,
        value: 18.1,
        change: 1.17,
        changePercent: 6.89,
        changeBps: null,
        quoteTime: '2026-12-31T21:00:00.000Z',
        quoteTimeEt: '16:00 ET',
        sessionAligned: true,
      },
      {
        symbol: '^TNX',
        label: '10Y Treasury',
        kind: 'yield',
        available: true,
        value: 5.2,
        change: 0.144,
        changePercent: 2.85,
        changeBps: 14.4,
        quoteTime: '2026-12-31T20:00:00.000Z',
        quoteTimeEt: '15:00 ET',
        sessionAligned: true,
      },
      {
        symbol: 'CL=F',
        label: 'WTI Crude',
        kind: 'commodity',
        available: true,
        value: 74.5,
        change: 4.0,
        changePercent: 5.68,
        changeBps: null,
        quoteTime: '2026-12-31T20:45:00.000Z',
        quoteTimeEt: '15:45 ET',
        sessionAligned: false,
      },
      {
        symbol: 'GC=F',
        label: 'Gold',
        kind: 'commodity',
        available: false,
        value: null,
        change: null,
        changePercent: null,
        changeBps: null,
        quoteTime: null,
        quoteTimeEt: null,
        sessionAligned: false,
      },
      {
        symbol: 'DX-Y.NYB',
        label: 'US Dollar',
        kind: 'fx',
        available: true,
        value: 108.2,
        change: 0.42,
        changePercent: 0.39,
        changeBps: null,
        quoteTime: '2026-12-31T20:50:00.000Z',
        quoteTimeEt: '15:50 ET',
        sessionAligned: false,
      },
    ],
    sectorBreadth: {
      advancing: 1,
      declining: 10,
      unchanged: 0,
      best: { symbol: 'XLE', label: 'Energy', changePercent: 0.49 },
      worst: { symbol: 'XLI', label: 'Industrials', changePercent: -1.74 },
    },
    unavailableSymbols: ['GC=F'],
    retrievalMethod: 'batch',
    retrievedAt: '2026-12-31T21:01:00.000Z',
  };
}

test('buildMarketCausalContext includes indexes, breadth, sectors, VIX, yields in bps, commodities/FX, and timestamps', () => {
  const ctx = buildMarketCausalContext(makeSnapshot());
  assert.match(ctx, /S&P 500: -1\.16%/);
  assert.match(ctx, /Dow Jones: -1\.09%/);
  assert.match(ctx, /Nasdaq Composite: -1\.26%/);
  assert.match(ctx, /Russell 2000: -0\.93%/);
  assert.match(ctx, /Sector breadth: 1 advancing, 10 declining, 0 unchanged \(of 11\)\./);
  assert.match(ctx, /Industrials \(XLI\): -1\.74%/);
  assert.match(ctx, /Technology \(XLK\): -1\.69%/);
  assert.match(ctx, /Energy \(XLE\): \+0\.49%/);
  assert.match(ctx, /VIX: 18\.10 \(\+6\.89%\)/);
  assert.match(ctx, /10Y Treasury: 5\.20% \(\+14\.4 bps\) \(as of 15:00 ET\)/);
  assert.match(ctx, /WTI Crude: 74\.50 \(\+5\.68%\) \(as of 15:45 ET, not session-aligned\)/);
  assert.match(ctx, /US Dollar: 108\.20 \(\+0\.39%\) \(as of 15:50 ET, not session-aligned\)/);
  // Unavailable Gold is omitted safely
  assert.equal(ctx.includes('Gold:'), false);
  assert.equal(ctx.includes('NaN'), false);
  assert.equal(ctx.includes('null'), false);
});

test('MARKET_CAUSAL_SYSTEM_INSTRUCTION and buildMarketCausalPrompt enforce causal discipline and preserve citations', () => {
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /market observations/i);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /potential catalysts/i);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /technical indicators/i);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /death cross/i);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /correlation.*causation/i);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /No other headline directly explains/i);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /omit catalyst discussion/i);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /No headline in the supplied list/i);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /The available evidence does not establish/i);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /There is no confirmed catalyst/i);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /\[Exact Article Title\]\(URL\)/);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /Never paraphrase, rewrite, or invent article titles/);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /according to a headline/);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /the headline suggests/);
  assert.match(MARKET_CAUSAL_SYSTEM_INSTRUCTION, /verified publisher article URL/);

  const prompt = buildMarketCausalPrompt({
    command: 'why is the market down today',
    snapshot: makeSnapshot(),
    headlineLines: '[1] Reuters: Stocks slip as yields rise (https://reuters.com/article)',
  });
  assert.match(prompt, /Do NOT claim technical indicators/);
  assert.match(prompt, /do NOT summarize unrelated headlines/i);
  assert.match(prompt, /\[Exact Article Title\]\(URL\)/);
  assert.match(prompt, /Never paraphrase titles/);
  assert.match(prompt, /10Y Treasury: 5\.20% \(\+14\.4 bps\)/);
  assert.equal(prompt.includes('briefly summarize what the top market headlines do report'), false);
});

test('buildDeterministicMarketSummary preserves existing MARKET SESSION behavior', () => {
  const summary = buildDeterministicMarketSummary(makeSnapshot(), { isCausal: false });
  assert.match(summary, /The S&P 500 fell 1\.16% in the 2026-12-31 session\./);
  assert.match(summary, /10 of 11 sectors declined, with Industrials \(-1\.74%\) the weakest\./);
  assert.match(summary, /The VIX rose to 18\.10\./);
});

test('filterRelevantMarketHeadlines keeps market catalysts and excludes unrelated stories', () => {
  const headlines = [
    { title: 'The Early-2000s Poncho Trend Is Back This Winter' },
    { title: 'Cut Triglycerides by About 80%. Can It Turn Data Into Sales?' },
    { title: 'US closes lower as Fed favors more rate hikes' },
    { title: 'Caleb Williams responds to Detroit Lions fans Pro Bowl scheme' },
    { title: 'Treasury yields jump as inflation expectations rise' },
    { title: 'After SimCity Blew Up, Maxis Bought a Studio to Build SimRefinery' },
  ];
  const filtered = filterRelevantMarketHeadlines(headlines);
  assert.deepEqual(
    filtered.map((h) => h.title),
    [
      'US closes lower as Fed favors more rate hikes',
      'Treasury yields jump as inflation expectations rise',
    ]
  );

  // Falls back safely when none match
  const unrelatedOnly = [{ title: 'Fashion trend roundup' }, { title: 'Movie box office report' }];
  assert.deepEqual(filterRelevantMarketHeadlines(unrelatedOnly), unrelatedOnly);
});
