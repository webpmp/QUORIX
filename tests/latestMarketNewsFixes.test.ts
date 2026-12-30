import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  scoreArticleForTicker,
} from '../src/utils/gpNewsRelevance';
import {
  getNewsArticleKey,
  getRelatedTickers,
  mergeNewsArticles,
  parsePublishedTimestamp,
  resolveArticleRelatedTickers,
  resolveArticlesTickersMap,
  sortArticlesByPublishedAtDesc,
} from '../src/utils/newsSentiment';

test('parsePublishedTimestamp parses valid formats and rejects missing or invalid values', () => {
  assert.equal(parsePublishedTimestamp('2026-12-29T16:07:00Z'), Date.parse('2026-12-29T16:07:00Z'));
  assert.equal(parsePublishedTimestamp(1700000000000), 1700000000000);
  const d = new Date('2026-12-29T15:53:00Z');
  assert.equal(parsePublishedTimestamp(d), d.getTime());

  assert.equal(parsePublishedTimestamp(''), null);
  assert.equal(parsePublishedTimestamp('   '), null);
  assert.equal(parsePublishedTimestamp('not-a-date'), null);
  assert.equal(parsePublishedTimestamp(null), null);
  assert.equal(parsePublishedTimestamp(undefined), null);
  assert.equal(parsePublishedTimestamp(Number.NaN), null);
});

test('sortArticlesByPublishedAtDesc orders newest first, oldest last, including across dates', () => {
  const articles = [
    { id: '1', title: 'Oldest today', publishedAt: '2026-12-29T14:23:00Z' },
    { id: '2', title: 'Yesterday late', publishedAt: '2026-12-28T23:55:00Z' },
    { id: '3', title: 'Newest today', publishedAt: '2026-12-29T16:07:00Z' },
    { id: '4', title: 'Mid today', publishedAt: '2026-12-29T15:53:00Z' },
  ];

  const sorted = sortArticlesByPublishedAtDesc(articles);
  assert.deepEqual(
    sorted.map((a) => a.id),
    ['3', '4', '1', '2']
  );
  // Does not mutate input
  assert.deepEqual(
    articles.map((a) => a.id),
    ['1', '2', '3', '4']
  );
});

test('sortArticlesByPublishedAtDesc breaks equal timestamps deterministically and puts invalid dates last', () => {
  const articles = [
    { id: 'invalid', title: 'Bad date', publishedAt: 'invalid-date' },
    { id: 'missing', title: 'No date' },
    { id: 'b', title: 'Beta headline', publishedAt: '2026-12-29T15:25:00Z' },
    { id: 'a', title: 'Alpha headline', publishedAt: '2026-12-29T15:25:00Z' },
    { id: 'new', title: 'Newest headline', publishedAt: '2026-12-29T16:06:00Z' },
  ];

  const sorted = sortArticlesByPublishedAtDesc(articles);
  assert.deepEqual(
    sorted.map((a) => a.id),
    ['new', 'a', 'b', 'invalid', 'missing']
  );
});

test('mergeNewsArticles sorts newer later-arriving provider headlines ahead of older earlier-arriving ones', () => {
  const earlierProviderBatch = [
    { title: 'Mid 3:53', url: 'https://example.com/353', publishedAt: '2026-12-29T15:53:00Z' },
    { title: 'Old 2:23', url: 'https://example.com/223', publishedAt: '2026-12-29T14:23:00Z' },
  ];
  const laterProviderBatch = [
    { title: 'New 4:07', url: 'https://example.com/407', publishedAt: '2026-12-29T16:07:00Z' },
    { title: 'New 4:06', url: 'https://example.com/406', publishedAt: '2026-12-29T16:06:00Z' },
    // Duplicate of earlier article should be deduplicated
    { title: 'Mid 3:53 dup', url: 'https://example.com/353', publishedAt: '2026-12-29T15:53:00Z' },
  ];

  const merged = mergeNewsArticles(earlierProviderBatch, laterProviderBatch);
  assert.deepEqual(
    merged.map((a) => a.title),
    ['New 4:07', 'New 4:06', 'Mid 3:53', 'Old 2:23']
  );
});

test('scoreArticleForTicker rejects fruit/nutrition apple false positives while preserving Apple Inc. news', () => {
  assert.equal(
    scoreArticleForTicker(
      {
        title: 'The Best Time to Eat an Apple for Better Blood Sugar, According to Experts',
        source: 'Health.com',
        url: 'https://www.health.com/best-time-to-eat-an-apple-for-blood-sugar-12376732',
      },
      'AAPL'
    ),
    0
  );
  assert.equal(
    scoreArticleForTicker(
      { title: 'Easy Apple Pie Recipe for Fall Baking', source: 'Food.com' },
      'AAPL'
    ),
    0
  );
  assert.ok(
    scoreArticleForTicker(
      { title: 'Yorkville Ives Reiterates Outperform Rating on Apple', source: 'Reuters' },
      'AAPL'
    ) > 0
  );
  assert.ok(
    scoreArticleForTicker(
      { title: 'Apple reports record iPhone revenue in fiscal Q4', source: 'CNBC' },
      'AAPL'
    ) > 0
  );
  assert.ok(
    scoreArticleForTicker(
      { title: 'AAPL shares climb ahead of earnings report', source: 'Bloomberg' },
      'AAPL'
    ) > 0
  );
  assert.ok(
    scoreArticleForTicker(
      { title: 'Apple (AAPL) Unveils New MacBook Pro', source: 'Reuters' },
      'AAPL'
    ) > 0
  );
});

test('GP ticker Headlines skeleton uses a single-column layout instead of two-column grid', () => {
  const workspacePath = path.resolve(process.cwd(), 'src/components/Workspace.tsx');
  const source = fs.readFileSync(workspacePath, 'utf8');
  const marker = 'aria-label="Loading headlines"';
  const idx = source.indexOf(marker);
  assert.notEqual(idx, -1, 'Expected GP headlines loading skeleton marker in Workspace.tsx');
  const snippet = source.slice(idx, idx + 450);
  assert.match(snippet, /className="flex flex-col"/);
  assert.doesNotMatch(snippet, /md:grid-cols-2/);
  assert.match(snippet, /animate-pulse/);
});

test('General News Hub uses independent staged publication with a bounded 5s deadline and ignores late responses', () => {
  const workspacePath = path.resolve(process.cwd(), 'src/components/Workspace.tsx');
  const source = fs.readFileSync(workspacePath, 'utf8');
  const start = source.indexOf("const providers = ['alpaca', 'newsapi', 'newsdata', 'yahoo'];");
  assert.notEqual(start, -1, 'Expected general News Hub providers array');
  const snippet = source.slice(start, start + 4200);
  assert.match(snippet, /INITIAL_NEWS_DEADLINE_MS = 5000/);
  assert.match(snippet, /Promise\.race\(\[allProvidersPromise, deadlinePromise\]\)/);
  assert.match(snippet, /if \(finalized \|\| currentRequestId !== newsRequestIdRef\.current\) return;/);
  assert.match(snippet, /finalized = true;/);
  assert.match(snippet, /let heroPublished = false;/);
  assert.match(snippet, /let leftPublished = false;/);
  assert.match(snippet, /let rightPublished = false;/);
  assert.match(snippet, /setHeroBriefReady\(true\)/);
  assert.match(snippet, /setLeftHeadlinesReady\(true\)/);
  assert.match(snippet, /setRightHeadlinesReady\(true\)/);
  assert.match(snippet, /mergeNewsArticles/);
  assert.match(snippet, /resolveArticlesTickersMap/);
  assert.doesNotMatch(snippet, /publishedFirstBatch/);
});

test('NewsSentimentHero does not wait for all news providers before rendering sentiment', () => {
  const workspacePath = path.resolve(process.cwd(), 'src/components/Workspace.tsx');
  const source = fs.readFileSync(workspacePath, 'utf8');
  assert.match(
    source,
    /isLoading=\{\(newsEtfLoading && !newsEtfSignals\) \|\| \(dailyMarketSentiment\.sectors\.length === 0 && !newsEtfSignals && !newsEtfError\)\}/
  );
  assert.match(source, /headlinesReady=\{heroBriefReady \|\| headlinesReady\}/);
});

test('Staged publication locks left and right columns independently using deferred promises', async () => {
  const createDeferred = <T,>() => {
    let resolve!: (val: T) => void;
    const promise = new Promise<T>((res) => {
      resolve = res;
    });
    return { promise, resolve };
  };

  const p1 = createDeferred<Array<{ id: string; title: string; publishedAt: string }>>();
  const p2 = createDeferred<Array<{ id: string; title: string; publishedAt: string }>>();
  const p3 = createDeferred<Array<{ id: string; title: string; publishedAt: string }>>();
  const p4 = createDeferred<Array<{ id: string; title: string; publishedAt: string }>>();

  let currentRequestId = 1;
  let heroPublished = false;
  let leftPublished = false;
  let rightPublished = false;
  let left: Array<{ id: string; title: string }> = [];
  let right: Array<{ id: string; title: string }> = [];
  const leftKeys = new Set<string>();
  const collected: Array<Array<{ id: string; title: string; publishedAt: string }>> = [];

  const publish = (reqId: number) => {
    if (reqId !== currentRequestId) return;
    const merged = collected.reduce((acc, inc) => mergeNewsArticles(acc, inc), [] as Array<{ id: string; title: string; publishedAt: string }>);
    if (!heroPublished && merged.length >= 2) {
      heroPublished = true;
    }
    if (!leftPublished && merged.length >= 3) {
      leftPublished = true;
      left = merged.slice(0, 3);
      left.forEach((it) => leftKeys.add(it.id));
    }
    if (!rightPublished && leftPublished) {
      const candidates = merged.filter((it) => !leftKeys.has(it.id));
      if (candidates.length >= 3) {
        rightPublished = true;
        right = candidates;
      }
    }
  };

  const runProvider = async (reqId: number, d: Promise<Array<{ id: string; title: string; publishedAt: string }>>) => {
    const data = await d;
    if (reqId !== currentRequestId) return;
    collected.push(data);
    publish(reqId);
  };

  const tasks = [p1, p2, p3, p4].map((d) => runProvider(1, d.promise));

  // Fast provider 1 delivers 3 articles -> hero and left publish immediately
  p1.resolve([
    { id: 'a1', title: 'Alpha 1', publishedAt: '2026-12-29T16:00:00Z' },
    { id: 'a2', title: 'Alpha 2', publishedAt: '2026-12-29T15:59:00Z' },
    { id: 'a3', title: 'Alpha 3', publishedAt: '2026-12-29T15:58:00Z' },
  ]);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(heroPublished, true);
  assert.equal(leftPublished, true);
  assert.equal(rightPublished, false);
  assert.deepEqual(left.map((x) => x.id), ['a1', 'a2', 'a3']);

  // Provider 2 delivers 3 more -> right publishes independently without touching left
  p2.resolve([
    { id: 'b1', title: 'Beta 1 (newer)', publishedAt: '2026-12-29T16:05:00Z' },
    { id: 'b2', title: 'Beta 2', publishedAt: '2026-12-29T15:50:00Z' },
    { id: 'b3', title: 'Beta 3', publishedAt: '2026-12-29T15:49:00Z' },
  ]);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(rightPublished, true);
  assert.deepEqual(left.map((x) => x.id), ['a1', 'a2', 'a3']);
  assert.deepEqual(right.map((x) => x.id), ['b1', 'b2', 'b3']);

  // Late provider 3 arrives -> neither left nor right changes or reorders
  p3.resolve([{ id: 'c1', title: 'Late 1', publishedAt: '2026-12-29T16:10:00Z' }]);
  await Promise.resolve();
  assert.deepEqual(left.map((x) => x.id), ['a1', 'a2', 'a3']);
  assert.deepEqual(right.map((x) => x.id), ['b1', 'b2', 'b3']);

  // Superseded request guard: increment requestId before p4 resolves
  currentRequestId = 2;
  p4.resolve([{ id: 'stale', title: 'Stale', publishedAt: '2026-12-29T16:20:00Z' }]);
  await Promise.all(tasks);
  assert.deepEqual(left.map((x) => x.id), ['a1', 'a2', 'a3']);
  assert.deepEqual(right.map((x) => x.id), ['b1', 'b2', 'b3']);
});

test('Carousel activeHeroArticleId does not filter or reshuffle LATEST MARKET NEWS headlines', () => {
  const workspacePath = path.resolve(process.cwd(), 'src/components/Workspace.tsx');
  const source = fs.readFileSync(workspacePath, 'utf8');
  assert.match(source, /const displayedNewsArticles = baseDisplayedNewsArticles;/);
  assert.doesNotMatch(source, /baseDisplayedNewsArticles\.filter\(\(item\) => item\.id !== activeHeroArticleId\)/);
});

test('getRelatedTickers extracts explicit parenthetical tickers like (UFO) and ignores common acronyms', () => {
  const ufo = getRelatedTickers(
    'Procure Holdings LLC: Procure Space ETF (UFO) Declares Quarterly Distribution',
    '',
    {}
  );
  assert.ok(ufo.includes('UFO'));

  const exchange = getRelatedTickers('Widget Corp (NASDAQ: WGT) reports earnings', '', {});
  assert.ok(exchange.includes('WGT'));

  // Legitimate MARKET headlines with no identifiable ticker remain empty
  const rbi = getRelatedTickers(
    'Cybersecurity Incidents At RBI-Regulated Entities Double In 2026',
    '',
    {}
  );
  assert.deepEqual(rbi, []);

  const pw = getRelatedTickers(
    'Physicswallah is Set to Acquire up to 65.85% of SmartSchool',
    '',
    {}
  );
  assert.deepEqual(pw, []);

  // Common non-ticker parenthetical acronyms are ignored
  const acronymOnly = getRelatedTickers('Quarterly report (ETF) released in (USD)', '', {});
  assert.deepEqual(acronymOnly, []);
});

test('resolveArticleRelatedTickers checks description/summary/snippet when content is empty', () => {
  const tickers = resolveArticleRelatedTickers(
    {
      title: 'EV maker expands deliveries in Q4',
      description: 'Tesla Inc. posted higher quarterly shipments.',
    },
    {}
  );
  assert.ok(tickers.includes('TSLA'));
});

test('resolveArticlesTickersMap preserves previously resolved ticker lists and supports final MARKET classification', () => {
  const initialBatch = [
    { id: 'a1', title: 'Tesla launches new model', content: '' },
    { id: 'a2', title: 'Regional town holds annual parade', content: 'Local residents celebrated.' },
  ];
  const initialMap = resolveArticlesTickersMap(initialBatch, {});
  assert.ok(initialMap[getNewsArticleKey(initialBatch[0])].includes('TSLA'));
  assert.deepEqual(initialMap[getNewsArticleKey(initialBatch[1])], []);

  // Subsequent batch with duplicate id and a new article keeps existing entries stable
  const secondBatch = [
    { id: 'a1', title: 'Tesla launches new model', content: '', relatedTickers: ['AAPL'] },
    { id: 'a3', title: 'Nvidia reports record demand', content: '' },
  ];
  const mergedMap = resolveArticlesTickersMap(secondBatch, {}, initialMap);
  assert.ok(mergedMap[getNewsArticleKey(initialBatch[0])].includes('TSLA'));
  assert.ok(!mergedMap[getNewsArticleKey(initialBatch[0])].includes('AAPL'));
  assert.ok(mergedMap[getNewsArticleKey(secondBatch[1])].includes('NVDA'));
});

test('LATEST MARKET NEWS gates rendering on explicit per-article resolvedTickerMap readiness', () => {
  const workspacePath = path.resolve(process.cwd(), 'src/components/Workspace.tsx');
  const source = fs.readFileSync(workspacePath, 'utf8');
  assert.match(source, /displayedNewsArticles\.some\(\(item\) => !Object\.prototype\.hasOwnProperty\.call\(resolvedTickerMap, getNewsArticleKey\(item\)\)\)/);
  assert.doesNotMatch(source, /Object\.keys\(stocks\)\.length === 0/);
});

test('LATEST MARKET NEWS loading skeletons use a single-column compact row layout', () => {
  const workspacePath = path.resolve(process.cwd(), 'src/components/Workspace.tsx');
  const source = fs.readFileSync(workspacePath, 'utf8');
  const marker = 'aria-label="Loading market news"';
  const indices: number[] = [];
  let from = 0;
  while (true) {
    const idx = source.indexOf(marker, from);
    if (idx === -1) break;
    indices.push(idx);
    from = idx + marker.length;
  }
  assert.equal(indices.length, 2, 'Expected both general Loading market news skeleton sites');
  for (const idx of indices) {
    const snippet = source.slice(Math.max(0, idx - 100), idx + 650);
    assert.match(snippet, /flex flex-col/);
    assert.match(snippet, /border-b border-\[#1f2329\] py-2/);
    assert.match(snippet, /w-16 h-3/);
    assert.match(snippet, /w-14 h-3/);
    assert.doesNotMatch(snippet, /grid-cols-\[repeat\(auto-fit/);
    assert.doesNotMatch(snippet, /md:grid-cols-2/);
  }
});

test('Company name recognition maps Brink\'s, Nordson, Boeing, Palo Alto Networks, Micron, and IonQ correctly', () => {
  // Brink's -> BCO, not BAC (even with noisy provider metadata)
  assert.deepEqual(
    resolveArticleRelatedTickers(
      {
        title: "Why Brink's Stock Topped the Market",
        content: 'Shares outperformed Wall Street banking stocks today.',
        relatedTickers: ['BAC'],
      },
      {}
    ),
    ['BCO']
  );

  // Nordson -> NDSN, not SPX (even when body references S&P 500 or provider tags SPX)
  assert.deepEqual(
    resolveArticleRelatedTickers(
      {
        title: 'Nordson Stock Has One Thing Left to Prove',
        content: 'The company trailed the S&P 500 over the last quarter.',
        relatedTickers: ['SPX'],
      },
      {}
    ),
    ['NDSN']
  );

  // Boeing -> BA (not MARKET)
  assert.deepEqual(
    resolveArticleRelatedTickers(
      {
        title: 'Should You Buy Boeing Stock Now or Wait?',
        content: '',
      },
      {}
    ),
    ['BA']
  );

  // Palo Alto Networks -> PANW, not SPX
  assert.deepEqual(
    resolveArticleRelatedTickers(
      {
        title: "After 167%, Palo Alto Networks' Upside Starts Small",
        content: 'Performance relative to the S&P 500 remains strong.',
        relatedTickers: ['SPX'],
      },
      {}
    ),
    ['PANW']
  );

  // Micron -> MU
  assert.deepEqual(
    resolveArticleRelatedTickers(
      {
        title: 'Nasdaq Slides as Micron Leads Tech Sell-Off',
        content: '',
      },
      {}
    ),
    ['MU']
  );

  // IonQ -> IONQ
  assert.deepEqual(
    resolveArticleRelatedTickers(
      {
        title: 'IonQ Jumps on S&P MidCap 400 Inclusion',
        content: '',
      },
      {}
    ),
    ['IONQ']
  );

  // Word-boundary safeguard prevents partial-word matches (e.g. pineapple != AAPL)
  assert.deepEqual(
    getRelatedTickers('Pineapple demand grows in tropical markets', '', {}),
    []
  );

  // Ambiguous names do not generate false positives
  assert.deepEqual(
    getRelatedTickers('Open road travel hits record as next season begins', '', {}),
    []
  );

  // Legitimate MARKET headlines with no identifiable company remain empty
  assert.deepEqual(
    resolveArticleRelatedTickers(
      {
        title: 'Global shipping lanes remain steady overnight',
        content: 'Freight volumes held flat across major ports.',
      },
      {}
    ),
    []
  );
});
