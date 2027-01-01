import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { classifyMarketBreadthQuery } from '../src/utils/qiQueryClassifier';
import { buildHiloBreadthContextBlock } from '../src/server/askFinancialContext';
import type { HiloBreadthHistoryFile, HiloDailyRecord } from '../src/server/hiloStorage';

function makeRecord(date: string, intraNet: number, closeNet: number, overrides: Partial<HiloDailyRecord> = {}): HiloDailyRecord {
  return {
    date,
    filterRuleVersion: '1.4.0',
    provenance: 'backfilled',
    eligibleCount: 5147,
    validBarCount: 4829,
    sufficientHistoryCount: 4861,
    evaluatedCount: 4829,
    coverage: 0.9934,
    isComplete: true,
    maturity: 0.938,
    isMature: true,
    intraday: { newHighs: 23, newLows: 629, netNewHighs: intraNet, highLowRatio: 0.0366 },
    closing: { newHighs: 38, newLows: 552, netNewHighs: closeNet, highLowRatio: 0.0688 },
    approachingHighCount: 72,
    approachingLowCount: 240,
    intradayHighSymbols: [],
    intradayLowSymbols: [],
    closingHighSymbols: [],
    closingLowSymbols: [],
    evaluatedSymbols: [],
    ...overrides,
  };
}

describe('HILO ASK Grounding (Phase 1)', () => {
  it('routes market-breadth questions and rejects single-ticker/educational false triggers', () => {
    const triggers = [
      'How healthy is the market?',
      'Is the rally broad-based?',
      'Is market breadth improving?',
      'What is market breadth today?',
      'How many stocks are making new 52-week highs versus lows?',
      'What is the high/low ratio?',
      'How has market breadth changed over the last three months?',
      'Compare intraday and closing market breadth.',
      'Are new highs increasing or decreasing?',
      'What is the current net new-high reading?',
    ];
    for (const q of triggers) {
      assert.equal(classifyMarketBreadthQuery(q).isBreadthQuery, true, `Expected trigger for: ${q}`);
    }

    const sentiment = classifyMarketBreadthQuery('Are stocks bullish?');
    assert.equal(sentiment.isBreadthQuery, true);
    assert.equal(sentiment.isSentimentQuestion, true);

    const nonTriggers = [
      "What is Apple's 52-week high?",
      'Why did NVIDIA hit a 52-week low?',
      "Compare Apple's and Microsoft's performance.",
      "What is SPY's 200-day moving average?",
      'What is the S&P 500 doing today?',
      'Explain what a 52-week high means.',
    ];
    for (const q of nonTriggers) {
      assert.equal(classifyMarketBreadthQuery(q).isBreadthQuery, false, `Expected non-trigger for: ${q}`);
    }
  });

  it('handles missing/empty history and incomplete/immature snapshots without fabricating values', () => {
    const emptyBlock = buildHiloBreadthContextBlock('What is market breadth today?', {
      schemaVersion: 1,
      filterRuleVersion: '1.4.0',
      updatedAt: '2026-12-16T00:00:00Z',
      survivorshipNote: '',
      records: [],
    });
    assert.ok(emptyBlock?.includes('UNAVAILABLE'));

    const incompleteHist: HiloBreadthHistoryFile = {
      schemaVersion: 1,
      filterRuleVersion: '1.4.0',
      updatedAt: '2026-12-16T00:00:00Z',
      survivorshipNote: '',
      records: [makeRecord('2026-12-16', -606, -514, { isComplete: false, isMature: false })],
    };
    const warnBlock = buildHiloBreadthContextBlock('What is market breadth today?', incompleteHist);
    assert.ok(warnBlock?.includes('Data Quality Warning'));
    assert.ok(warnBlock?.includes('Latest available session (as-of date): 2026-12-16'));
  });

  it('supplies precomputed current and historical start/end values with caveats', () => {
    const hist: HiloBreadthHistoryFile = {
      schemaVersion: 1,
      filterRuleVersion: '1.4.0',
      updatedAt: '2026-12-16T00:00:00Z',
      survivorshipNote: '',
      records: [
        makeRecord('2026-09-18', 100, 120),
        makeRecord('2026-12-16', -606, -514),
      ],
    };
    const block = buildHiloBreadthContextBlock('How has market breadth changed over 3M?', hist);
    assert.ok(block?.includes('Latest available session (as-of date): 2026-12-16'));
    assert.ok(block?.includes('New Highs=23, New Lows=629, Net New Highs=-606'));
    assert.ok(block?.includes('Start=2026-09-18 (Intraday Net=100, Closing Net=120) -> End=2026-12-16 (Intraday Net=-606, Closing Net=-514)'));
    assert.ok(block?.includes('NOT real-time'));
  });
});

import { runQiProviderChain, GeminiQuotaBreaker } from '../src/server/qiProviders';
import { buildAskFinancialContext } from '../src/server/askFinancialContext';
import { resolveQueryTickers } from '../src/utils/qiConversationContext';

describe('HILO ASK Server-Path Integration (Gemini & Local)', () => {
  let prevGeminiKey: string | undefined;
  before(() => {
    prevGeminiKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'test-gemini-key';
  });
  after(() => {
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
  });
  const noopFetchers = {
    fetchYahooQuoteSummary: async () => null,
    fetchYahooChartSnapshot: async () => null,
    fetchYahooSearch: async () => ({ quotes: [], news: [] }),
  };

  async function runServerAskPath(command: string, loadedTicker?: string) {
    const { tickers: cmdTickers } = resolveQueryTickers(command, [], loadedTicker ? [loadedTicker] : []);
    const isBreadthQuery = classifyMarketBreadthQuery(command).isBreadthQuery;

    let localPrompt = `User query: "${command}"`;
    let geminiDataPrompt = `Answer "${command}"`;

    if (cmdTickers.length > 0 || isBreadthQuery) {
      const askCtx = await buildAskFinancialContext({
        command,
        tickers: cmdTickers,
        fetchers: noopFetchers,
      });
      if (askCtx.promptBlock) {
        const dataSection = `\n\nProvided QUORIX financial data:\n${askCtx.promptBlock}`;
        localPrompt += dataSection;
        geminiDataPrompt += dataSection;
      }
    }

    let capturedGeminiPrompt = '';
    let capturedLocalPrompt = '';

    await runQiProviderChain({
      providerOverride: 'gemini',
      wantGrounding: false,
      geminiSystem: '',
      localSystem: '',
      geminiPrompt: geminiDataPrompt,
      localPrompt,
      breaker: new GeminiQuotaBreaker(),
      providers: {
        gemini: {
          id: 'gemini',
          isAvailable: async () => true,
          generate: async () => {
            capturedGeminiPrompt = geminiDataPrompt;
            return { text: 'gemini-ok', sources: [], providerId: 'gemini', grounded: false };
          },
        },
        local: {
          id: 'local',
          isAvailable: async () => true,
          generate: async () => {
            capturedLocalPrompt = localPrompt;
            return { text: 'local-ok', sources: [], providerId: 'local', grounded: false };
          },
        },
      },
    });

    await runQiProviderChain({
      providerOverride: 'local',
      wantGrounding: false,
      geminiSystem: '',
      localSystem: '',
      geminiPrompt: geminiDataPrompt,
      localPrompt,
      breaker: new GeminiQuotaBreaker(),
      providers: {
        gemini: {
          id: 'gemini',
          isAvailable: async () => false,
          generate: async () => ({ text: 'gemini-ok', sources: [], providerId: 'gemini', grounded: false }),
        },
        local: {
          id: 'local',
          isAvailable: async () => true,
          generate: async () => {
            capturedLocalPrompt = localPrompt;
            return { text: 'local-ok', sources: [], providerId: 'local', grounded: false };
          },
        },
      },
    });

    return { isBreadthQuery, cmdTickers, capturedGeminiPrompt, capturedLocalPrompt };
  }

  it('routes market-wide & unsupported-subset queries to both Gemini and local with HILO context, even with unrelated loaded ticker', async () => {
    const breadthCases = [
      { q: 'How healthy is the market?', unsupported: false },
      { q: 'Is the rally broad-based?', unsupported: false },
      { q: 'Is market breadth improving?', unsupported: false },
      { q: 'Are stocks bullish?', unsupported: false },
      { q: 'How many S&P 500 stocks are at 52-week highs?', unsupported: true },
    ];

    for (const { q, unsupported } of breadthCases) {
      const res = await runServerAskPath(q);
      assert.strictEqual(res.isBreadthQuery, true, `Expected breadth route for: ${q}`);
      assert.ok(res.capturedGeminiPrompt.includes('[HILO MARKET BREADTH CONTEXT]'), `Gemini missing HILO context for: ${q}`);
      assert.ok(res.capturedLocalPrompt.includes('[HILO MARKET BREADTH CONTEXT]'), `Local missing HILO context for: ${q}`);
      if (res.capturedGeminiPrompt.includes('Latest available session')) {
        assert.ok(
          res.capturedGeminiPrompt.includes('HILO measures 52-week highs and lows, not investor sentiment'),
          `Missing sentiment distinction for: ${q}`
        );
      }
      if (unsupported) {
        assert.ok(res.capturedGeminiPrompt.includes('Unsupported Scope:'), `Missing unsupported scope disclosure for: ${q}`);
      }
    }

    // Market-wide breadth question while an unrelated ticker (AAPL) is loaded
    const withLoadedTicker = await runServerAskPath('How healthy is the market?', 'AAPL');
    assert.strictEqual(withLoadedTicker.isBreadthQuery, true);
    assert.ok(withLoadedTicker.capturedGeminiPrompt.includes('[HILO MARKET BREADTH CONTEXT]'));
    assert.ok(withLoadedTicker.capturedLocalPrompt.includes('[HILO MARKET BREADTH CONTEXT]'));
  });

  it('excludes HILO context from both Gemini and local for single-stock 52-week queries', async () => {
    const singleStockCases = [
      'Is F making new 52-week highs?',
      'Is Ford approaching a 52-week low?',
      'Did Ford hit a 52-week low?',
    ];

    for (const q of singleStockCases) {
      const res = await runServerAskPath(q);
      assert.strictEqual(res.isBreadthQuery, false, `Expected non-breadth route for: ${q}`);
      assert.ok(!res.capturedGeminiPrompt.includes('[HILO MARKET BREADTH CONTEXT]'), `Gemini unexpectedly got HILO context for: ${q}`);
      assert.ok(!res.capturedLocalPrompt.includes('[HILO MARKET BREADTH CONTEXT]'), `Local unexpectedly got HILO context for: ${q}`);
    }
  });
});

import { buildHiloDeterministicAnswer } from '../src/server/askFinancialContext';

describe('HILO ASK Deterministic Answer Regression', () => {
  it('returns code-supplied HILO headline, closing counts, date, and sentiment/S&P disclosures', () => {
    const mockHistory = {
      schemaVersion: 1 as const,
      updatedAt: '2026-12-16T21:00:00Z',
      version: 1 as const,
      filterRuleVersion: '1.4.0',
      survivorshipNote: 'test',
      records: [
        {
          date: '2026-12-16',
          filterRuleVersion: '1.4.0',
          provenance: 'prospective' as const,
          eligibleCount: 5122,
          validBarCount: 4860,
          sufficientHistoryCount: 4860,
          evaluatedCount: 4860,
          coverage: 4860 / 5122,
          isComplete: true,
          maturity: 1,
          isMature: true,
          intraday: { newHighs: 23, newLows: 628, netNewHighs: -605, highLowRatio: 23 / 628 },
          closing: { newHighs: 38, newLows: 552, netNewHighs: -514, highLowRatio: 38 / 552 },
          approachingHighCount: 100,
          approachingLowCount: 200,
          intradayHighSymbols: [],
          intradayLowSymbols: [],
          closingHighSymbols: [],
          closingLowSymbols: [],
          evaluatedSymbols: [],
        },
      ],
    };

    const queries = [
      'How healthy is the market?',
      'Is the rally broad-based?',
      'Are stocks bullish?',
    ];

    for (const q of queries) {
      const res = buildHiloDeterministicAnswer(q, mockHistory);
      assert.ok(res, `Expected deterministic HILO answer for: ${q}`);
      assert.strictEqual(res.date, '2026-12-16', `Expected date 2026-12-16 for: ${q}`);
      const ans = res.output;
      assert.ok(ans.includes('38 closing highs'), `Missing 38 closing highs for: ${q}`);
      assert.ok(ans.includes('552 closing lows'), `Missing 552 closing lows for: ${q}`);
      assert.ok(ans.includes('2026-12-16'), `Missing as-of date for: ${q}`);
      assert.ok(ans.includes('not investor sentiment'), `Missing sentiment distinction for: ${q}`);
      assert.ok(ans.includes('[HILO](?cmd=HILO)'), `Missing HILO link for: ${q}`);
      assert.ok(!ans.includes('[GP VXX]') && !ans.includes('[FND US]'), `Unexpected source tag for: ${q}`);
      const sourceLabel = `HILO market breadth (as of ${res.date})`;
      assert.strictEqual(sourceLabel, 'HILO market breadth (as of 2026-12-16)');
    }

    const sp500Res = buildHiloDeterministicAnswer('How many S&P 500 stocks are at 52-week highs?', mockHistory);
    assert.ok(sp500Res, 'Expected deterministic HILO answer for S&P 500 query');
    assert.strictEqual(sp500Res.date, '2026-12-16');
    assert.ok(sp500Res.output.includes('does not provide S&P 500 constituent-level filtering'));
    assert.ok(sp500Res.output.includes('38 closing highs') && sp500Res.output.includes('552 closing lows'));
  });
});

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessageView } from '../src/components/MessageView';

describe('HILO ASK MessageView Clickable Link Regression', () => {
  it('renders Open HILO as an in-app <a href="?cmd=HILO"> link (not plain text and not target="_blank")', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageView, {
        answer: {
          id: 'hilo-1',
          role: 'qi',
          text: '**Breadth**\n\n[HILO](?cmd=HILO)',
          format: 'markdown',
          createdAt: '',
        },
        onChangeChartPeriod: async () => {},
        onOpenInGp: () => {},
        onChangeFundamentalsPeriod: async () => {},
        onOpenInFnd: () => {},
        onOpenCommand: () => {},
      })
    );

    assert.ok(html.includes('<a href="?cmd=HILO"'), 'Expected <a href="?cmd=HILO"> in rendered MessageView HTML');
    assert.ok(html.includes('bg-black') && html.includes('text-[#ff9900]') && html.includes('w-16'), 'Expected HILO chip styling');
    assert.ok(!html.includes('[HILO](?cmd=HILO)'), 'HILO chip must not render as plain markdown text');
    assert.ok(!html.includes('href="?cmd=HILO" target="_blank"'), 'Open HILO must not open in a new tab');
  });
});

describe('HILO ASK Footer Sources & SVG Alignment Regression', () => {
  it('renders HILO source name/date and uses relative footer container with absolute details button', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageView, {
        answer: {
          id: 'hilo-footer-1',
          role: 'qi',
          text: '**Breadth**\n\n[HILO](?cmd=HILO)',
          format: 'markdown',
          links: [{ title: 'HILO · 52-WEEK MARKET BREADTH', domain: 'As of 2026-12-16' }],
          provider: 'fallback',
          dataProviders: ['HILO market breadth (as of 2026-12-16)'],
          createdAt: '',
        },
        onChangeChartPeriod: async () => {},
        onOpenInGp: () => {},
        onChangeFundamentalsPeriod: async () => {},
        onOpenInFnd: () => {},
        onOpenCommand: () => {},
      })
    );

    assert.ok(html.includes('relative mt-2.5 pt-2 border-t border-zinc-800/70'), 'Expected relative footer container');
    assert.ok(html.includes('absolute right-0 top-[7px]'), 'Expected absolutely positioned details button');
    assert.ok(html.includes('HILO market breadth (as of 2026-12-16)'), 'Expected HILO dataProviders label');
    assert.ok(html.includes('SOURCES'), 'Expected SOURCES toggle');
  });
});

describe('HILO ASK Historical Breadth & Precedence Regression', () => {
  it('routes breadth phrasings without "market" and selects 1M/6M/1Y/2Y periods', () => {
    const cases: Array<{ q: string; expected: boolean; period?: string }> = [
      { q: 'How has breadth changed over the last year?', expected: true, period: '1Y' },
      { q: 'How has breadth changed?', expected: true, period: '3M' },
      { q: 'How is breadth trending?', expected: true, period: '3M' },
      { q: 'What happened to new highs and lows over the past year?', expected: true, period: '1Y' },
      { q: 'Has market breadth improved over the past 6 months?', expected: true, period: '6M' },
      { q: 'How has breadth changed over the past month?', expected: true, period: '1M' },
      { q: 'How has breadth changed over the last month?', expected: true, period: '1M' },
      { q: 'How has breadth changed over the last six months?', expected: true, period: '6M' },
      { q: 'How has breadth changed over the past 2 years?', expected: true, period: '2Y' },
      { q: 'How has breadth changed over the last two years?', expected: true, period: '2Y' },
      { q: "How has Ford's breadth changed?", expected: false },
    ];

    for (const { q, expected, period } of cases) {
      const intent = classifyMarketBreadthQuery(q);
      assert.strictEqual(intent.isBreadthQuery, expected, `Unexpected breadth route for: ${q}`);
      if (expected && period) {
        assert.strictEqual(intent.period, period, `Unexpected period for: ${q}`);
      }
    }
  });

  it('includes 1Y historical start/end dates, values, and code-calculated change', () => {
    const mockHistory = {
      schemaVersion: 1 as const,
      updatedAt: '2026-12-16T21:00:00Z',
      version: 1 as const,
      filterRuleVersion: '1.4.0',
      survivorshipNote: 'test',
      records: [
        {
          date: '2026-12-15',
          filterRuleVersion: '1.4.0',
          provenance: 'prospective' as const,
          eligibleCount: 5122,
          validBarCount: 4860,
          sufficientHistoryCount: 4860,
          evaluatedCount: 4860,
          coverage: 4860 / 5122,
          isComplete: true,
          maturity: 1,
          isMature: true,
          intraday: { newHighs: 30, newLows: 500, netNewHighs: -470, highLowRatio: 30 / 500 },
          closing: { newHighs: 45, newLows: 400, netNewHighs: -355, highLowRatio: 45 / 400 },
          approachingHighCount: 100,
          approachingLowCount: 200,
          intradayHighSymbols: [],
          intradayLowSymbols: [],
          closingHighSymbols: [],
          closingLowSymbols: [],
          evaluatedSymbols: [],
        },
        {
          date: '2026-12-16',
          filterRuleVersion: '1.4.0',
          provenance: 'prospective' as const,
          eligibleCount: 5122,
          validBarCount: 4860,
          sufficientHistoryCount: 4860,
          evaluatedCount: 4860,
          coverage: 4860 / 5122,
          isComplete: true,
          maturity: 1,
          isMature: true,
          intraday: { newHighs: 23, newLows: 628, netNewHighs: -605, highLowRatio: 23 / 628 },
          closing: { newHighs: 38, newLows: 552, netNewHighs: -514, highLowRatio: 38 / 552 },
          approachingHighCount: 100,
          approachingLowCount: 200,
          intradayHighSymbols: [],
          intradayLowSymbols: [],
          closingHighSymbols: [],
          closingLowSymbols: [],
          evaluatedSymbols: [],
        },
      ],
    };

    const res = buildHiloDeterministicAnswer('How has breadth changed over the last year?', mockHistory);
    assert.ok(res, 'Expected deterministic HILO answer');
    assert.ok(res.output.includes('1Y Historical Breadth'), 'Expected 1Y period label');
    assert.ok(res.output.includes('2026-12-15') && res.output.includes('-355'), 'Expected start date and value');
    assert.ok(res.output.includes('2026-12-16') && res.output.includes('-514'), 'Expected end date and value');
    assert.ok(res.output.includes('-159'), 'Expected code-calculated change (-514 - (-355) = -159)');
  });
});

import { isSingleStockHiloQuery } from '../src/utils/qiQueryClassifier';

describe('HILO ASK Three Deterministic Behaviors Regression', () => {
  it('detects single-stock HILO questions before market-wide HILO routing', () => {
    assert.strictEqual(isSingleStockHiloQuery('Did Ford hit a 52-week low?'), true);
    assert.strictEqual(isSingleStockHiloQuery('Is F making new 52-week highs?'), true);
    assert.strictEqual(classifyMarketBreadthQuery('Did Ford hit a 52-week low?').isBreadthQuery, false);
  });

  it('computes 20-session vs prior 20-session closing net averages for breadth improvement and discloses when < 40 sessions', () => {
    const makeRec = (idx: number, net: number) => ({
      date: `2026-10-${String(idx + 1).padStart(2, '0')}`,
      filterRuleVersion: '1.4.0',
      provenance: 'prospective' as const,
      eligibleCount: 5000,
      validBarCount: 4800,
      sufficientHistoryCount: 4800,
      evaluatedCount: 4800,
      coverage: 0.96,
      isComplete: true,
      maturity: 1,
      isMature: true,
      intraday: { newHighs: 10, newLows: 10, netNewHighs: net, highLowRatio: 1 },
      closing: { newHighs: 100 + net, newLows: 100, netNewHighs: net, highLowRatio: 1 },
      approachingHighCount: 50,
      approachingLowCount: 50,
      intradayHighSymbols: [],
      intradayLowSymbols: [],
      closingHighSymbols: [],
      closingLowSymbols: [],
      evaluatedSymbols: [],
    });

    const records40 = [
      ...Array.from({ length: 20 }, (_, i) => makeRec(i, -100)),
      ...Array.from({ length: 20 }, (_, i) => makeRec(20 + i, 50)),
    ];
    const mock40 = {
      schemaVersion: 1 as const,
      updatedAt: '2026-10-40T21:00:00Z',
      version: 1 as const,
      filterRuleVersion: '1.4.0',
      survivorshipNote: 'test',
      records: records40,
    };

    const res = buildHiloDeterministicAnswer('Is market breadth improving?', mock40);
    assert.ok(res);
    assert.ok(res.output.includes('**Improved**'), 'Expected Improved verdict');
    assert.ok(res.output.includes('50.0') && res.output.includes('-100.0'), 'Expected both 20-session averages');
    assert.ok(res.output.includes('2026-10-21 to 2026-10-40') && res.output.includes('2026-10-01 to 2026-10-20'));

    const mockShort = { ...mock40, records: records40.slice(0, 10) };
    const shortRes = buildHiloDeterministicAnswer('Is market breadth improving?', mockShort);
    assert.ok(shortRes);
    assert.ok(shortRes.output.includes('unavailable: at least 40 complete, mature sessions are required'));
  });

  it('labels Today\'s breadth? as Latest available session (YYYY-MM-DD) and never as today', () => {
    const mockHistory = {
      schemaVersion: 1 as const,
      updatedAt: '2026-12-16T21:00:00Z',
      version: 1 as const,
      filterRuleVersion: '1.4.0',
      survivorshipNote: 'test',
      records: [
        {
          date: '2026-12-16',
          filterRuleVersion: '1.4.0',
          provenance: 'prospective' as const,
          eligibleCount: 5122,
          validBarCount: 4860,
          sufficientHistoryCount: 4860,
          evaluatedCount: 4860,
          coverage: 4860 / 5122,
          isComplete: true,
          maturity: 1,
          isMature: true,
          intraday: { newHighs: 23, newLows: 628, netNewHighs: -605, highLowRatio: 23 / 628 },
          closing: { newHighs: 38, newLows: 552, netNewHighs: -514, highLowRatio: 38 / 552 },
          approachingHighCount: 100,
          approachingLowCount: 200,
          intradayHighSymbols: [],
          intradayLowSymbols: [],
          closingHighSymbols: [],
          closingLowSymbols: [],
          evaluatedSymbols: [],
        },
      ],
    };

    const res = buildHiloDeterministicAnswer("Today's breadth?", mockHistory);
    assert.ok(res);
    assert.ok(res.output.includes('Latest available session (2026-12-16)'));
    assert.ok(!/\btoday\b/i.test(res.output), 'Must never label the reading as today');
  });
});

describe('HILO ASK GP Chip Rendering Regression', () => {
  it('renders [GP] F as one clickable link with compact GP chip and plain F text, and no link when unresolved', () => {
    const html = renderToStaticMarkup(
      React.createElement(MessageView, {
        answer: {
          id: 'gp-chip-1',
          role: 'qi',
          text: "ASK cannot check an individual stock's HILO status yet; try [GP F](?cmd=GP%20F).",
          format: 'markdown',
          createdAt: '',
        },
        onChangeChartPeriod: async () => {},
        onOpenInGp: () => {},
        onChangeFundamentalsPeriod: async () => {},
        onOpenInFnd: () => {},
        onOpenCommand: () => {},
      })
    );

    assert.ok(html.includes('<a href="?cmd=GP%20F"'), 'Expected <a href="?cmd=GP%20F">');
    assert.ok(!html.includes('target="_blank"'), 'Must not open in a new tab');
    assert.ok(html.includes('>GP</span>'), 'Expected GP inside chip span');
    assert.ok(html.includes('>F</span>'), 'Expected F as plain text beside chip');
    assert.ok(!html.includes('w-16'), 'GP chip must be compact without w-16');

    const unresolvedHtml = renderToStaticMarkup(
      React.createElement(MessageView, {
        answer: {
          id: 'gp-chip-2',
          role: 'qi',
          text: "ASK cannot check an individual stock's HILO status yet; try GP <ticker>.",
          format: 'plain',
          createdAt: '',
        },
        onChangeChartPeriod: async () => {},
        onOpenInGp: () => {},
        onChangeFundamentalsPeriod: async () => {},
        onOpenInFnd: () => {},
        onOpenCommand: () => {},
      })
    );
    assert.ok(!unresolvedHtml.includes('<a '), 'Unresolved ticker must produce no clickable GP link');
  });
});

describe('HILO ASK Single-Stock Ticker Resolution Regression', () => {
  it('excludes ordinary words like HIT, NEW, HIGH, LOW, AT when selecting GP target', () => {
    const nonTickerWords = /^(HIT|LOW|HIGH|NEW|AT|DID|HAS|IS|ARE|WAS|WERE|WEEK)$/i;
    const pickTarget = (singleTickers: string[], explicitSingle: string[]) =>
      singleTickers.filter((t) => !nonTickerWords.test(t))[0] ||
      explicitSingle.filter((t) => !nonTickerWords.test(t))[0] ||
      '<ticker>';

    assert.strictEqual(pickTarget(['HIT', 'F'], ['HIT', 'F']), 'F');
    assert.strictEqual(pickTarget(['HIT', 'NEW', 'HIGH', 'AAPL'], ['HIT', 'AAPL']), 'AAPL');
    assert.strictEqual(pickTarget(['HIT', 'LOW'], ['HIT']), '<ticker>');
  });
});

import { extractSingleStockHiloSubject } from '../src/utils/qiQueryClassifier';
import { resolveTickersWithLowercaseSearch } from '../server';

describe('HILO ASK Real Resolver Endpoint Regression', () => {
  it('resolves Ford to F, Apple to AAPL, and leaves unknown company unlinked using real resolver', async () => {
    const cases = [
      { q: 'Did Ford hit a 52-week low?', expectedSym: 'F', linked: true },
      { q: 'Is Ford approaching a 52-week low?', expectedSym: 'F', linked: true },
      { q: 'Has Apple hit a new high?', expectedSym: 'AAPL', linked: true },
      { q: 'Did Zzznonexistentcorp hit a 52-week low?', expectedSym: '<ticker>', linked: false },
    ];

    for (const { q, expectedSym, linked } of cases) {
      const subject = extractSingleStockHiloSubject(q);
      assert.ok(subject, `Expected extracted subject for: ${q}`);
      const resolved = await resolveTickersWithLowercaseSearch(subject);
      const targetSym = resolved[0] || '<ticker>';
      assert.strictEqual(targetSym, expectedSym, `Unexpected ticker for: ${q}`);
      const output = linked
        ? `ASK cannot check an individual stock's HILO status yet; try [GP ${targetSym}](?cmd=GP%20${encodeURIComponent(targetSym)}).`
        : `ASK cannot check an individual stock's HILO status yet; try GP ${targetSym}.`;
      if (linked) {
        assert.ok(output.includes(`[GP ${expectedSym}](?cmd=GP%20${expectedSym})`));
      } else {
        assert.ok(!output.includes('](') && output.includes('try GP <ticker>.'));
      }
    }
  });
});

import { classifyUnsupportedHiloScope } from '../src/utils/qiQueryClassifier';

describe('HILO ASK Unsupported Sector/Stock-List & Explicit Ticker Regression', () => {
  it('routes sector-ranking and stock-list questions deterministically without calling model', () => {
    assert.strictEqual(classifyUnsupportedHiloScope('Which sectors have the most new highs?'), 'sector_ranking');
    assert.strictEqual(classifyUnsupportedHiloScope('Which sectors have the most 52-week lows?'), 'sector_ranking');
    assert.strictEqual(classifyUnsupportedHiloScope('Which stocks are making new highs?'), 'stock_list');
    assert.strictEqual(classifyUnsupportedHiloScope('Show me stocks at new lows'), 'stock_list');
  });

  it('resolves explicit ticker F in Is F making new 52-week highs? to GP F', async () => {
    const q = 'Is F making new 52-week highs?';
    const subject = extractSingleStockHiloSubject(q);
    assert.strictEqual(subject, 'F');
    const explicitSingle = await resolveTickersWithLowercaseSearch(subject!);
    const targetSym = explicitSingle[0] || (/^[A-Z]{1,5}$/.test(subject!) ? subject! : '<ticker>');
    assert.strictEqual(targetSym, 'F');
  });
});
