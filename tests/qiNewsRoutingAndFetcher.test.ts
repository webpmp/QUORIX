import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldRouteToNews,
  extractNewsSearchTopic,
  classifyMarketSessionQuery,
} from '../src/utils/qiQueryClassifier';
import { buildQiDataPlan } from '../src/server/qiData';
import {
  fetchMultiSourceHeadlines,
  detectMarketPremiseCorrection,
  formatMarketNewsFallback,
  formatWorstSectorsAnswer,
  rankAndDedupeHeadlines,
} from '../src/server/qiNewsFetcher';
import { MARKET_SECTOR_SYMBOLS, type MarketSessionSnapshot } from '../src/server/marketSessionSnapshot';

test('Routing: bare news lookups including what/any/? stay in the news block', () => {
  assert.equal(shouldRouteToNews("What's the latest news on AAPL?"), true);
  assert.equal(shouldRouteToNews('any news on TSLA?'), true);
  assert.equal(shouldRouteToNews('AAPL news'), true);
  assert.equal(shouldRouteToNews('latest headlines'), true);
  assert.equal(shouldRouteToNews('News about tariffs'), true);
});

test('Routing: why/summarize/explain/compare go to the model, not the bare news block', () => {
  const q = 'can you summarize the news today? Why is the market down?';
  assert.equal(shouldRouteToNews(q), false);
  assert.equal(shouldRouteToNews('explain the latest news on tariffs'), false);
  assert.equal(shouldRouteToNews('compare AAPL and MSFT news'), false);
  assert.equal(shouldRouteToNews('why is NVDA news moving the stock?'), false);

  const sessionIntent = classifyMarketSessionQuery(q, []);
  assert.equal(sessionIntent.isMarketSession, true);
  assert.equal(sessionIntent.isCausal, true);

  assert.deepEqual(buildQiDataPlan(q, []), ['market_session', 'news']);
});

test('Routing: follow-up "which sectors are hit hardest?" routes to market_session + news', () => {
  const followUp = 'which sectors are hit hardest?';
  const sessionIntent = classifyMarketSessionQuery(followUp, []);
  assert.equal(sessionIntent.isMarketSession, true);
  assert.deepEqual(buildQiDataPlan(followUp, []), ['market_session', 'news']);
  assert.equal(MARKET_SECTOR_SYMBOLS.length, 11);
});

test('Search terms: extract clean topic, never raw user prose, never blind "stock market" default', () => {
  assert.equal(extractNewsSearchTopic('News about tariffs'), 'tariffs');
  assert.equal(extractNewsSearchTopic("What's the latest news on AAPL?", ['AAPL']), 'AAPL');
  assert.equal(
    extractNewsSearchTopic('can you summarize the news today? Why is the market down?'),
    undefined
  );
  assert.equal(extractNewsSearchTopic('latest news today'), undefined);
});

test('Multi-source headlines: combines providers, prefers today, falls back with note when topic empty', async () => {
  const nowMs = Date.parse('2026-12-31T18:00:00Z');
  const todayIso = '2026-12-31T15:30:00Z';
  const yesterdayIso = '2026-12-30T14:00:00Z';

  // Prefer today's stories & dedupe
  const ranked = rankAndDedupeHeadlines(
    [
      {
        title: 'Old story from yesterday',
        publisher: 'Yahoo',
        publishedAt: yesterdayIso,
        url: 'https://example.com/1',
        sourceProvider: 'Yahoo Finance',
      },
      {
        title: 'Fresh story from today',
        publisher: 'Reuters',
        publishedAt: todayIso,
        url: 'https://example.com/2',
        sourceProvider: 'NewsAPI',
      },
      {
        title: 'Fresh story from today!',
        publisher: 'Bloomberg',
        publishedAt: todayIso,
        url: 'https://example.com/3',
        sourceProvider: 'NewsData',
      },
    ],
    nowMs
  );
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].title, 'Fresh story from today');
  assert.equal(ranked[1].title, 'Old story from yesterday');

  // Empty topic search reports note before showing general headlines
  const yahooCalls: string[] = [];
  const res = await fetchMultiSourceHeadlines('rare-xyz-topic', {
    nowMs,
    fetchYahoo: async (q) => {
      yahooCalls.push(q);
      if (q === 'rare-xyz-topic') return { news: [] };
      return {
        news: [
          {
            title: 'Stocks close higher on broad rally',
            publisher: 'Reuters',
            providerPublishTime: Math.floor(Date.parse(todayIso) / 1000),
            link: 'https://example.com/general',
          },
        ],
      };
    },
    fetchNewsApi: async (q) => {
      if (q === 'rare-xyz-topic') return [];
      return [
        {
          title: 'Fed signals steady rates',
          source: { name: 'CNBC' },
          publishedAt: todayIso,
          url: 'https://example.com/cnbc',
        },
      ];
    },
    fetchNewsData: async (q) => {
      if (q === 'rare-xyz-topic') return [];
      return [
        {
          title: 'Tech leads market gains',
          source_name: 'MarketWatch',
          pubDate: todayIso,
          link: 'https://example.com/mw',
        },
      ];
    },
  });

  assert.match(res.topicEmptyNote || '', /No live headlines matched "rare-xyz-topic"/);
  assert.equal(res.items.length, 3);
  assert.deepEqual(
    res.providersUsed.sort(),
    ['NewsAPI', 'NewsData', 'Yahoo Finance']
  );
  assert.equal(yahooCalls[0], 'rare-xyz-topic');
  assert.equal(yahooCalls[1], 'stock market');
});

test('Accuracy & no-model fallback: corrects premise, stamps "as of", shows sectors and headlines', () => {
  assert.match(
    detectMarketPremiseCorrection('Why is the market down?', 1.25) || '',
    /actually \*\*up\*\* \(\+1\.25%/i
  );
  assert.equal(detectMarketPremiseCorrection('Why is the market down?', -1.25), null);

  const snapshot = {
    session: {
      state: 'CLOSED',
      sessionDate: '2026-12-31',
      asOfEt: 'Dec 31, 4:00 PM ET',
    },
    indexes: [
      {
        symbol: '^GSPC',
        label: 'S&P 500',
        price: 6000.5,
        change: 45.2,
        changePercent: 0.76,
        quoteTime: '2026-12-31T21:00:00Z',
        quoteTimeEt: 'Dec 31, 4:00 PM ET',
      },
    ],
    sectors: [
      {
        symbol: 'XLE',
        label: 'Energy',
        available: true,
        price: 88.1,
        change: -1.2,
        changePercent: -1.34,
        quoteTime: null,
        quoteTimeEt: null,
      },
      {
        symbol: 'XLK',
        label: 'Technology',
        available: true,
        price: 230.4,
        change: 2.8,
        changePercent: 1.23,
        quoteTime: null,
        quoteTimeEt: null,
      },
    ],
  } as unknown as MarketSessionSnapshot;

  const fallback = formatMarketNewsFallback({
    command: 'can you summarize the news today? Why is the market down?',
    snapshot,
    headlines: {
      queryUsed: null,
      topicRequested: null,
      topicEmptyNote: null,
      providersUsed: ['NewsAPI', 'Yahoo Finance'],
      fetchedAt: '2026-12-31T21:05:00Z',
      items: [
        {
          title: 'Tech leads late-year rally',
          publisher: 'Reuters',
          publishedAt: '2026-12-31T20:30:00Z',
          url: 'https://example.com/1',
          sourceProvider: 'NewsAPI',
        },
      ],
    },
  });

  assert.match(fallback, /actually \*\*up\*\* \(\+0\.76%/i);
  assert.match(fallback, /as of Dec 31, 4:00 PM ET \(market closed\)/);
  assert.match(fallback, /Energy \(XLE\): -1\.34%/);
  assert.match(fallback, /Technology \(XLK\): \+1\.23%/);
  assert.match(fallback, /Tech leads late-year rally/);

  // Worst sectors answer omits full dashboard / indexes
  const worst = formatWorstSectorsAnswer(snapshot, 5);
  assert.match(worst, /Worst-performing sectors/);
  assert.match(worst, /\*\*Energy\*\* \(XLE\): -1\.34%/);
  assert.doesNotMatch(worst, /S&P 500/);
});

test('Tariffs: filters off-topic stories and collapses near-duplicate titles', () => {
  const nowMs = Date.parse('2026-12-31T18:00:00Z');
  const todayIso = '2026-12-31T16:00:00Z';
  const filtered = rankAndDedupeHeadlines(
    [
      {
        title: 'White House announces new tariffs on imported steel and aluminum',
        publisher: 'Reuters',
        publishedAt: todayIso,
        url: 'https://example.com/1',
        sourceProvider: 'NewsAPI',
      },
      {
        title: 'White House announces new tariffs on imported steel and aluminum today',
        publisher: 'CNBC',
        publishedAt: todayIso,
        url: 'https://example.com/2',
        sourceProvider: 'NewsData',
      },
      {
        title: 'Best dividend stocks to buy for retirement in 2027',
        publisher: 'Yahoo Finance',
        publishedAt: todayIso,
        url: 'https://example.com/3',
        sourceProvider: 'Yahoo Finance',
      },
    ],
    nowMs,
    10,
    'tariffs'
  );
  assert.equal(filtered.length, 1);
  assert.match(filtered[0].title, /tariffs/i);
});

test('Market and ticker variants resolve to market_session+news or ticker data plan', () => {
  const marketVariants = [
    'why is the market down',
    'why is the stock market down today?',
    "what's going on with stocks",
  ];
  for (const q of marketVariants) {
    assert.equal(classifyMarketSessionQuery(q, []).isMarketSession, true, q);
    assert.deepEqual(buildQiDataPlan(q, []), ['market_session', 'news'], q);
  }
});
