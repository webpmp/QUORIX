import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyMarketSessionQuery, classifyQiQuery, MAX_QUERY_LENGTH } from '../src/utils/qiQueryClassifier';
import { buildQiDataPlan, QiDataResilience } from '../src/server/qiData';
import { resolveMarketSession } from '../src/server/marketSessionResolver';
import {
  ALL_MARKET_SESSION_SYMBOLS,
  getMarketSessionSnapshot,
  buildDeterministicMarketSummary,
  normalizeTnxYield,
  type RawYahooQuote,
} from '../src/server/marketSessionSnapshot';

function makeMockQuoteMap(overrides: Partial<Record<string, Partial<RawYahooQuote>>> = {}): Map<string, RawYahooQuote> {
  const map = new Map<string, RawYahooQuote>();
  const baseTime = Math.floor(new Date('2026-12-15T15:30:00-05:00').getTime() / 1000);
  for (const sym of ALL_MARKET_SESSION_SYMBOLS) {
    const defaultQuote: RawYahooQuote = {
      symbol: sym,
      regularMarketPrice: sym === '^TNX' ? 4.25 : sym === '^VIX' ? 18.4 : 100,
      regularMarketChange: sym === '^TNX' ? 0.05 : sym === '^VIX' ? 1.2 : 1.5,
      regularMarketChangePercent: sym === '^TNX' ? 1.19 : sym === '^VIX' ? 6.98 : sym === 'XLK' ? -2.1 : 0.85,
      regularMarketPreviousClose: 98.5,
      regularMarketTime: baseTime,
      marketState: 'REGULAR',
    };
    map.set(sym, { ...defaultQuote, ...(overrides[sym] || {}) });
  }
  return map;
}

test('Classifier routes market_session queries and preserves regressions', () => {
  assert.equal(classifyQiQuery('what happened today', 0, 0), 'market_session');
  assert.equal(classifyQiQuery("how's the market", 0, 0), 'market_session');
  assert.equal(classifyQiQuery('market recap', 0, 0), 'market_session');
  assert.equal(classifyQiQuery('why is the market down', 0, 0), 'market_session');

  const nasdaq = classifyMarketSessionQuery('why did the Nasdaq fall');
  assert.equal(nasdaq.isMarketSession, true);
  assert.equal(nasdaq.isCausal, true);
  assert.deepEqual(nasdaq.focus, { kind: 'index', symbol: '^IXIC' });

  const financials = classifyMarketSessionQuery('how did financials perform today');
  assert.equal(financials.isMarketSession, true);
  assert.deepEqual(financials.focus, { kind: 'sector', symbol: 'XLF' });

  const dowMarket = classifyMarketSessionQuery('how did the Dow do today', ['DOW']);
  assert.equal(dowMarket.isMarketSession, true);
  assert.deepEqual(dowMarket.focus, { kind: 'index', symbol: '^DJI' });

  // Dow Inc. ticker collision must remain company/ticker
  assert.equal(classifyMarketSessionQuery('DOW ASK', ['DOW']).isMarketSession, false);
  assert.equal(classifyMarketSessionQuery('tell me about DOW', ['DOW']).isMarketSession, false);

  // Regressions
  assert.equal(classifyQiQuery('latest news on AAPL', 1, 1), 'news');
  assert.equal(classifyQiQuery('compare NVDA and AMD', 2, 2), 'compare');
  assert.deepEqual(buildQiDataPlan('what happened today', []), ['market_session', 'news']);
  assert.deepEqual(buildQiDataPlan('latest news on AAPL', ['AAPL']), ['news']);
});

test('MarketSessionResolver handles REGULAR, PRE, POST, CLOSED, WEEKEND, HOLIDAY, and early close', () => {
  // Tuesday 2026-12-15 11:00 ET -> REGULAR
  const regular = resolveMarketSession({
    now: new Date('2026-12-15T11:00:00-05:00'),
    yahooMarketState: 'REGULAR',
  });
  assert.equal(regular.state, 'REGULAR');
  assert.equal(regular.sessionDate, '2026-12-15');
  assert.equal(regular.isComplete, false);
  assert.equal(regular.earlyClose, false);

  // Tuesday 2026-12-15 08:00 ET -> PRE (shows Monday 2026-12-14)
  const pre = resolveMarketSession({ now: new Date('2026-12-15T08:00:00-05:00') });
  assert.equal(pre.state, 'PRE');
  assert.equal(pre.sessionDate, '2026-12-14');
  assert.equal(pre.isComplete, true);

  // Tuesday 2026-12-15 17:00 ET -> POST
  const post = resolveMarketSession({ now: new Date('2026-12-15T17:00:00-05:00') });
  assert.equal(post.state, 'POST');
  assert.equal(post.sessionDate, '2026-12-15');
  assert.equal(post.isComplete, true);

  // Tuesday 2026-12-15 21:00 ET -> CLOSED
  const closed = resolveMarketSession({ now: new Date('2026-12-15T21:00:00-05:00') });
  assert.equal(closed.state, 'CLOSED');
  assert.equal(closed.sessionDate, '2026-12-15');
  assert.equal(closed.isComplete, true);

  // Saturday 2026-12-12 -> WEEKEND (shows Friday 2026-12-11)
  const sat = resolveMarketSession({ now: new Date('2026-12-12T12:00:00-05:00') });
  assert.equal(sat.state, 'WEEKEND');
  assert.equal(sat.sessionDate, '2026-12-11');

  // Sunday 2026-12-13 -> WEEKEND (shows Friday 2026-12-11)
  const sun = resolveMarketSession({ now: new Date('2026-12-13T12:00:00-05:00') });
  assert.equal(sun.state, 'WEEKEND');
  assert.equal(sun.sessionDate, '2026-12-11');

  // Friday 2026-12-25 (Christmas) -> HOLIDAY (shows Thursday 2026-12-24 early close)
  const holiday = resolveMarketSession({ now: new Date('2026-12-25T12:00:00-05:00') });
  assert.equal(holiday.state, 'HOLIDAY');
  assert.equal(holiday.sessionDate, '2026-12-24');
  assert.equal(holiday.earlyClose, true);

  // Thursday 2026-12-24 13:30 ET -> POST (because 13:00 ET early close)
  const earlyPost = resolveMarketSession({ now: new Date('2026-12-24T13:30:00-05:00') });
  assert.equal(earlyPost.state, 'POST');
  assert.equal(earlyPost.earlyClose, true);
});

test('MarketSessionSnapshot maps 21 symbols, normalizes ^TNX, sorts sectors, and handles failures', async () => {
  const resilience = new QiDataResilience();
  let batchCalls = 0;
  const now = new Date('2026-12-15T11:00:00-05:00');

  const res = await getMarketSessionSnapshot({
    now,
    resilience,
    fetchers: {
      fetchBatchQuotes: async () => {
        batchCalls += 1;
        return makeMockQuoteMap();
      },
      fetchSingleQuote: async () => null,
    },
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.cacheHit, false);
  assert.equal(res.snapshot.indexes.length, 4);
  assert.equal(res.snapshot.sectors.length, 11);
  assert.equal(res.snapshot.indicators.length, 6);
  assert.equal(res.snapshot.sectorBreadth.advancing, 10);
  assert.equal(res.snapshot.sectorBreadth.declining, 1);
  assert.equal(res.snapshot.sectorBreadth.worst?.symbol, 'XLK');

  const tnx = res.snapshot.indicators.find((i) => i.symbol === '^TNX');
  assert.equal(tnx?.value, 4.25);
  assert.equal(tnx?.changeBps, 5);
  assert.deepEqual(normalizeTnxYield(42.5, 0.5), { yieldPct: 4.25, changeBps: 5 });

  // Cache hit within 60s
  const cached = await getMarketSessionSnapshot({
    now: new Date(now.getTime() + 10_000),
    resilience,
    fetchers: {
      fetchBatchQuotes: async () => {
        batchCalls += 1;
        return makeMockQuoteMap();
      },
      fetchSingleQuote: async () => null,
    },
  });
  assert.equal(cached.ok, true);
  if (cached.ok) assert.equal(cached.cacheHit, true);
  assert.equal(batchCalls, 1);

  // Missing major index fails snapshot
  const failRes = await getMarketSessionSnapshot({
    now,
    forceRefresh: true,
    resilience: new QiDataResilience(),
    fetchers: {
      fetchBatchQuotes: async () => {
        const m = makeMockQuoteMap();
        m.delete('^GSPC');
        return m;
      },
      fetchSingleQuote: async () => null,
    },
  });
  assert.equal(failRes.ok, false);
  if (!failRes.ok) {
    assert.equal(failRes.error, 'Market data unavailable right now.');
  }
});

test('Deterministic summary includes as-of time, focus, and causal disclaimer without LLM', async () => {
  const res = await getMarketSessionSnapshot({
    now: new Date('2026-12-15T11:00:00-05:00'),
    resilience: new QiDataResilience(),
    fetchers: {
      fetchBatchQuotes: async () => makeMockQuoteMap(),
      fetchSingleQuote: async () => null,
    },
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const summary = buildDeterministicMarketSummary(res.snapshot, {
    focus: { kind: 'index', symbol: '^IXIC' },
    isCausal: true,
  });
  assert.match(summary, /^Nasdaq Composite/);
  assert.match(summary, /As of .* ET \(data may be delayed\)\./);
  assert.match(summary, /Driver analysis is not available yet\. This recap shows what moved, not why\./);
  assert.doesNotMatch(summary, /\b(closed|ended|finished the session)\b/i);
});

import { parseMarketSessionDate } from '../src/utils/marketSessionDateParser';
import { resolveRequestedMarketSession } from '../src/server/marketSessionResolver';

test('Phase 1.2 Date parser handles relative, weekday, explicit, range, and regression queries', () => {
  const fixedNow = new Date('2026-12-15T17:00:00-05:00'); // Tuesday, Dec 15, 2026

  assert.equal(parseMarketSessionDate('what happened yesterday', { now: fixedNow }).dateStr, '2026-12-14');
  assert.equal(parseMarketSessionDate('what happened Monday', { now: fixedNow }).dateStr, '2026-12-14');
  assert.equal(parseMarketSessionDate('what happened last Monday', { now: fixedNow }).dateStr, '2026-12-14');
  assert.equal(parseMarketSessionDate('what happened Friday', { now: fixedNow }).dateStr, '2026-12-11');
  assert.equal(parseMarketSessionDate('what happened last Friday', { now: fixedNow }).dateStr, '2026-12-11');
  assert.equal(parseMarketSessionDate('December 14', { now: fixedNow }).dateStr, '2026-12-14');
  assert.equal(parseMarketSessionDate('12/14', { now: fixedNow }).dateStr, '2026-12-14');
  assert.equal(parseMarketSessionDate('12/14/2025', { now: fixedNow }).dateStr, '2025-12-14');
  assert.equal(parseMarketSessionDate('12/20', { now: fixedNow }).dateStr, '2025-12-20');
  assert.equal(parseMarketSessionDate('tomorrow', { now: fixedNow }).dateStr, '2026-12-16');

  const range1 = classifyMarketSessionQuery('what happened last week', [], { now: fixedNow });
  assert.equal(range1.isMarketSession, true);
  assert.equal(range1.isRange, true);

  const range2 = classifyMarketSessionQuery('this month', [], { now: fixedNow });
  assert.equal(range2.isMarketSession, true);
  assert.equal(range2.isRange, true);

  const finMon = classifyMarketSessionQuery('how did financials do on Monday', [], { now: fixedNow });
  assert.equal(finMon.isMarketSession, true);
  assert.equal(finMon.requestedDateStr, '2026-12-14');
  assert.deepEqual(finMon.focus, { kind: 'sector', symbol: 'XLF' });

  // Ticker regressions
  assert.equal(classifyMarketSessionQuery('what happened with AAPL yesterday', ['AAPL'], { now: fixedNow }).isMarketSession, false);
  assert.equal(classifyMarketSessionQuery('AAPL on Friday', ['AAPL'], { now: fixedNow }).isMarketSession, false);
  assert.equal(classifyMarketSessionQuery('what happened with AAPL last week', ['AAPL'], { now: fixedNow }).isMarketSession, false);
  assert.equal(classifyMarketSessionQuery('DOW yesterday', ['DOW'], { now: fixedNow }).isMarketSession, false);
  assert.equal(classifyMarketSessionQuery('how did the Dow do yesterday', ['DOW'], { now: fixedNow }).isMarketSession, true);
});

test('Phase 1.2 Date-to-session resolver handles weekends, holidays, not-opened, PT/ET shift, future, and floor', () => {
  // Sunday Dec 13 -> yesterday is Sat Dec 12 -> Fri Dec 11 with weekend notice
  const sunYesterday = resolveRequestedMarketSession({
    requestedDate: '2026-12-12',
    now: new Date('2026-12-13T12:00:00-05:00'),
  });
  assert.equal(sunYesterday.ok, true);
  if (sunYesterday.ok) {
    assert.equal(sunYesterday.resolvedSession.sessionDate, '2026-12-11');
    assert.match(sunYesterday.notice?.message || '', /weekend/i);
  }

  // Monday Dec 14, 08:00 ET -> today has not opened -> Fri Dec 11 with notice
  const monPre = resolveRequestedMarketSession({
    requestedDate: '2026-12-14',
    now: new Date('2026-12-14T08:00:00-05:00'),
  });
  assert.equal(monPre.ok, true);
  if (monPre.ok) {
    assert.equal(monPre.resolvedSession.sessionDate, '2026-12-11');
    assert.match(monPre.notice?.message || '', /has not opened/i);
  }

  // PT 22:30 on Dec 15 = ET 01:30 on Dec 16 -> ET date is 2026-12-16 (not opened -> Dec 15)
  const ptLate = resolveRequestedMarketSession({
    now: new Date('2026-12-15T22:30:00-08:00'),
  });
  assert.equal(ptLate.ok, true);
  if (ptLate.ok) {
    assert.equal(ptLate.requestedDate, '2026-12-16');
    assert.equal(ptLate.resolvedSession.sessionDate, '2026-12-15');
  }

  // Verified holiday requested directly -> holiday notice + previous completed session
  const xmas = resolveRequestedMarketSession({
    requestedDate: '2026-12-25',
    now: new Date('2026-12-28T12:00:00-05:00'),
  });
  assert.equal(xmas.ok, true);
  if (xmas.ok) {
    assert.equal(xmas.resolvedSession.sessionDate, '2026-12-24');
    assert.match(xmas.notice?.message || '', /Christmas Day/);
  }

  // Future date
  const future = resolveRequestedMarketSession({
    requestedDate: '2026-12-16',
    now: new Date('2026-12-15T17:00:00-05:00'),
  });
  assert.equal(future.ok, false);
  if (!future.ok) assert.equal(future.error, 'That date has not happened yet.');

  // Before floor
  const beforeFloor = resolveRequestedMarketSession({
    requestedDate: '1990-01-01',
    now: new Date('2026-12-15T17:00:00-05:00'),
  });
  assert.equal(beforeFloor.ok, false);
  if (!beforeFloor.ok) assert.match(beforeFloor.error, /1992-02-01/);
});

test('Phase 1.2 Historical snapshot calculates 1d bar changes, omits missing optional rows, and caches 24h', async () => {
  const resilience = new QiDataResilience();
  let histCalls = 0;
  const now = new Date('2026-12-15T17:00:00-05:00');

  const res = await getMarketSessionSnapshot({
    now,
    requestedDate: '2026-12-14',
    resilience,
    fetchers: {
      fetchBatchQuotes: async () => new Map(),
      fetchSingleQuote: async () => null,
      fetchHistoricalDailyBars: async (sym) => {
        histCalls += 1;
        if (sym === 'XLC') return null; // simulate pre-inception / missing optional ETF
        return {
          symbol: sym,
          bars: [
            { dateStr: '2026-12-11', close: 100, timestampSec: 1797022800 },
            { dateStr: '2026-12-14', close: 102, timestampSec: 1797282000 },
          ],
        };
      },
    },
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.snapshot.retrievalMethod, 'historical_1d');
  assert.equal(res.snapshot.indexes[0].changePercent, 2);
  assert.equal(res.snapshot.sectorBreadth.advancing, 10);
  assert.ok(res.snapshot.unavailableSymbols.includes('XLC'));
  assert.equal(histCalls, 21);

  // Repeat request for same historical date -> 0 fetches
  const cached = await getMarketSessionSnapshot({
    now: new Date(now.getTime() + 60 * 60 * 1000),
    requestedDate: '2026-12-14',
    resilience,
    fetchers: {
      fetchBatchQuotes: async () => new Map(),
      fetchSingleQuote: async () => null,
      fetchHistoricalDailyBars: async () => {
        histCalls += 1;
        return null;
      },
    },
  });
  assert.equal(cached.ok, true);
  if (cached.ok) assert.equal(cached.cacheHit, true);
  assert.equal(histCalls, 21);
});

test('classifyMarketSessionQuery handles follow-ups, explicit dates, trailing punctuation, and pathological inputs', () => {
  const fixedNow = new Date('2026-12-15T17:00:00-05:00');

  assert.equal(
    classifyMarketSessionQuery('what about yesterday ?', [], { now: fixedNow, hasPriorSession: true }).isMarketSession,
    true
  );
  assert.equal(
    classifyMarketSessionQuery('and the day before?   ', [], { now: fixedNow, hasPriorSession: true }).isMarketSession,
    true
  );
  assert.equal(
    classifyMarketSessionQuery('12/14/2025 ?', [], { now: fixedNow }).isMarketSession,
    true
  );
  assert.equal(
    classifyMarketSessionQuery('what happened on Jan 15, 2025?  ', [], { now: fixedNow }).isMarketSession,
    true
  );
  assert.equal(
    classifyMarketSessionQuery('what\tabout\t' + '\t'.repeat(500) + 'x', [], { now: fixedNow, hasPriorSession: true }).isMarketSession,
    true
  );
  assert.equal(
    classifyMarketSessionQuery('and\ttoday' + '\t'.repeat(500) + 'x', [], { now: fixedNow, hasPriorSession: true }).isMarketSession,
    false
  );
  assert.equal(
    classifyMarketSessionQuery('how did ' + '\t'.repeat(500) + 'perform', [], { now: fixedNow }).isMarketSession,
    false
  );
  assert.equal(
    classifyMarketSessionQuery('12/14/2025' + '\t'.repeat(500) + 'x', [], { now: fixedNow }).isMarketSession,
    false
  );
  assert.deepEqual(
    classifyMarketSessionQuery('what happened today ' + 'a'.repeat(MAX_QUERY_LENGTH), [], { now: fixedNow }),
    { isMarketSession: false, isCausal: false }
  );
});

test('past-tense causal market queries classify as market_session with isCausal: true', async () => {
  const { classifyQiQuery } = await import('../src/utils/qiQueryClassifier');
  const positives = [
    'why was the market down today?',
    'why was the market up yesterday?',
    'why were stocks down today?',
    'why is the market down today?',
    'why was the Nasdaq down today?',
  ];
  for (const q of positives) {
    assert.equal(classifyQiQuery(q, 0, 0), 'market_session', `classifyQiQuery failed for: ${q}`);
    const intent = classifyMarketSessionQuery(q);
    assert.equal(intent.isMarketSession, true, `isMarketSession failed for: ${q}`);
    assert.equal(intent.isCausal, true, `isCausal failed for: ${q}`);
  }

  const negatives = [
    'what is the P/E ratio of Apple?',
    'who was the CEO of Microsoft in 2010?',
    'why was Apple revenue up in FY2024?',
    'compare AAPL vs MSFT',
  ];
  for (const q of negatives) {
    assert.equal(
      classifyMarketSessionQuery(q).isMarketSession,
      false,
      `should not route to market_session: ${q}`
    );
  }
});
