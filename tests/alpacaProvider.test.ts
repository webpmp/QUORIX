import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getAlpacaConfig,
  isAlpacaConfigured,
  normalizeAlpacaUrl,
  fetchAlpacaEndpoint,
  getAlpacaStockSnapshot,
  getAlpacaMultiSnapshots,
  getAlpacaHistoricalBars,
  getAlpacaMarketMovers,
  getAlpacaMostActives,
  getAlpacaLatestQuote,
  getAlpacaLatestTrade,
  ALPACA_FEED_METADATA,
} from '../src/server/alpacaService';
import { app } from '../server';

test('Alpaca Provider: reads configuration from environment and sanitizes URLs', () => {
  const config = getAlpacaConfig();
  assert.ok(typeof config.apiKey === 'string');
  assert.ok(typeof config.apiSecret === 'string');
  assert.equal(config.dataUrl, 'https://data.alpaca.markets/v2');
  assert.doesNotMatch(config.dataUrl, /\[|\]|\(|\)/, 'URL must not contain Markdown link formatting');

  // Test normalizeAlpacaUrl against markdown-formatted or trailing slash input
  assert.equal(
    normalizeAlpacaUrl('[https://data.alpaca.markets/v2](https://data.alpaca.markets/v2)'),
    'https://data.alpaca.markets/v2'
  );
  assert.equal(
    normalizeAlpacaUrl('https://data.alpaca.markets/v2/'),
    'https://data.alpaca.markets/v2'
  );
  assert.equal(normalizeAlpacaUrl(''), 'https://data.alpaca.markets/v2');

  const unconfigured = isAlpacaConfigured({ apiKey: '', apiSecret: '', dataUrl: 'https://data.alpaca.markets/v2' });
  assert.equal(unconfigured, false);

  const configured = isAlpacaConfigured({ apiKey: 'KEY123', apiSecret: 'SEC123', dataUrl: 'https://data.alpaca.markets/v2' });
  assert.equal(configured, true);
});

test('Alpaca Provider: missing credentials produces a graceful error without throwing', async () => {
  const result = await fetchAlpacaEndpoint('/stocks/AAPL/snapshot', {
    apiKey: '',
    apiSecret: '',
    dataUrl: 'https://data.alpaca.markets/v2',
  });

  assert.equal(result.success, false);
  assert.equal(result.requestId, null);
  assert.match(result.error || '', /credentials not configured/i);
});

test('Alpaca Provider: invalid credentials returns failure with captured request ID and redacted secrets', async () => {
  const fakeSecret = 'super_secret_alpaca_key_xyz987';
  const customFetch: typeof fetch = async (_url, options) => {
    const headers = options?.headers as Record<string, string>;
    assert.equal(headers['APCA-API-KEY-ID'], 'FAKE_KEY');
    assert.equal(headers['APCA-API-SECRET-KEY'], fakeSecret);
    return new Response(JSON.stringify({ message: `invalid key ${fakeSecret}` }), {
      status: 401,
      headers: {
        'content-type': 'application/json',
        'x-request-id': 'req_alpaca_test_12345',
      },
    });
  };

  const result = await fetchAlpacaEndpoint(
    '/stocks/AAPL/snapshot',
    {
      apiKey: 'FAKE_KEY',
      apiSecret: fakeSecret,
      dataUrl: 'https://data.alpaca.markets/v2',
    },
    { fetchImpl: customFetch }
  );

  assert.equal(result.success, false);
  assert.equal(result.statusCode, 401);
  assert.equal(result.requestId, 'req_alpaca_test_12345');
  assert.ok(result.error);
  assert.doesNotMatch(result.error, new RegExp(fakeSecret));
  assert.match(result.error, /Alpaca request failed \(401\)/);
});

test('Alpaca Provider: rate limit 429 response is handled gracefully', async () => {
  const customFetch: typeof fetch = async () => {
    return new Response(JSON.stringify({ message: 'too many requests' }), {
      status: 429,
      headers: {
        'content-type': 'application/json',
        'x-request-id': 'req_rate_limit_999',
      },
    });
  };

  const result = await fetchAlpacaEndpoint(
    '/stocks/AAPL/snapshot',
    {
      apiKey: 'VALID_KEY',
      apiSecret: 'VALID_SECRET',
      dataUrl: 'https://data.alpaca.markets/v2',
    },
    { fetchImpl: customFetch }
  );

  assert.equal(result.success, false);
  assert.equal(result.statusCode, 429);
  assert.equal(result.isRateLimited, true);
  assert.equal(result.requestId, 'req_rate_limit_999');
  assert.match(result.error || '', /rate limit exceeded/i);
});

test('Alpaca Provider: validates URL construction, hostname, and endpoints across all types', async () => {
  const calledUrls: string[] = [];
  const customFetch: typeof fetch = async (url) => {
    const sUrl = String(url);
    calledUrls.push(sUrl);
    assert.doesNotMatch(sUrl, /\[|\]|\(|\)/, 'Requested URL must never contain Markdown link formatting');
    const parsed = new URL(sUrl);
    assert.equal(parsed.hostname, 'data.alpaca.markets', 'Hostname must strictly be data.alpaca.markets');
    assert.equal(parsed.protocol, 'https:', 'Protocol must be https');

    if (sUrl.includes('/snapshot')) {
      return new Response(
        JSON.stringify({
          symbol: 'AAPL',
          dailyBar: { c: 230.5, o: 228.0, h: 231.0, l: 227.5, v: 4500000, t: '2026-11-27T05:00:00Z' },
          prevDailyBar: { c: 225.0, o: 224.0, h: 226.0, l: 223.5, v: 5100000, t: '2026-11-26T05:00:00Z' },
          latestTrade: { p: 230.75, s: 100, t: '2026-11-27T19:59:00Z' },
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_snap_1' } }
      );
    }
    if (sUrl.includes('/quotes/latest')) {
      return new Response(
        JSON.stringify({ symbol: 'AAPL', quote: { ap: 230.8, as: 10, bp: 230.7, bs: 20, t: '2026-11-27T19:59:00Z' } }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_quote_1' } }
      );
    }
    if (sUrl.includes('/trades/latest')) {
      return new Response(
        JSON.stringify({ symbol: 'AAPL', trade: { p: 230.75, s: 100, t: '2026-11-27T19:59:00Z' } }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_trade_1' } }
      );
    }
    if (sUrl.includes('/bars')) {
      return new Response(
        JSON.stringify({
          bars: [{ c: 150, o: 149, h: 151, l: 148, v: 120000, t: '2026-11-20T05:00:00Z' }],
          symbol: 'AAPL',
          next_page_token: null,
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_bars_1' } }
      );
    }
    if (sUrl.includes('/movers')) {
      return new Response(
        JSON.stringify({
          gainers: [{ symbol: 'XYZ', price: 10.5, change: 2.5, percent_change: 31.25 }],
          losers: [{ symbol: 'ABC', price: 5.0, change: -1.0, percent_change: -16.67 }],
          last_updated: '2026-11-27T21:00:00Z',
          market_type: 'stocks',
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_movers_1' } }
      );
    }
    if (sUrl.includes('/most-actives')) {
      return new Response(
        JSON.stringify({
          most_actives: [{ symbol: 'NVDA', volume: 150000000, trade_count: 950000 }],
          last_updated: '2026-11-27T21:00:00Z',
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_actives_1' } }
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const config = {
    apiKey: 'VALID_KEY',
    apiSecret: 'VALID_SECRET',
    dataUrl: 'https://data.alpaca.markets/v2',
  };

  // 1. Snapshot URL check
  await getAlpacaStockSnapshot('AAPL', config, { fetchImpl: customFetch });
  assert.equal(calledUrls[calledUrls.length - 1], 'https://data.alpaca.markets/v2/stocks/AAPL/snapshot');

  // 2. Latest Quote URL check
  await getAlpacaLatestQuote('AAPL', config, { fetchImpl: customFetch });
  assert.equal(calledUrls[calledUrls.length - 1], 'https://data.alpaca.markets/v2/stocks/AAPL/quotes/latest');

  // 3. Latest Trade URL check
  await getAlpacaLatestTrade('AAPL', config, { fetchImpl: customFetch });
  assert.equal(calledUrls[calledUrls.length - 1], 'https://data.alpaca.markets/v2/stocks/AAPL/trades/latest');

  // 4. Historical Bars URL check
  await getAlpacaHistoricalBars('AAPL', { timeframe: '1Hour', limit: 25, feed: 'iex' }, config, { fetchImpl: customFetch });
  assert.equal(calledUrls[calledUrls.length - 1], 'https://data.alpaca.markets/v2/stocks/AAPL/bars?timeframe=1Hour&limit=25&feed=iex');

  // 5. Movers URL check (routes to /v1beta1/)
  await getAlpacaMarketMovers({ top: 10 }, config, { fetchImpl: customFetch });
  assert.equal(calledUrls[calledUrls.length - 1], 'https://data.alpaca.markets/v1beta1/screener/stocks/movers?top=10');

  // 6. Most-Actives URL check (routes to /v1beta1/)
  await getAlpacaMostActives({ by: 'volume', top: 5 }, config, { fetchImpl: customFetch });
  assert.equal(calledUrls[calledUrls.length - 1], 'https://data.alpaca.markets/v1beta1/screener/stocks/most-actives?by=volume&top=5');
});

test('Alpaca Provider: parses stock snapshot correctly (classified as IEX-only under Basic plan)', async () => {
  const customFetch: typeof fetch = async (url) => {
    assert.match(String(url), /\/stocks\/AAPL\/snapshot/);
    return new Response(
      JSON.stringify({
        symbol: 'AAPL',
        dailyBar: { c: 230.5, o: 228.0, h: 231.0, l: 227.5, v: 4500000, t: '2026-11-27T05:00:00Z' },
        prevDailyBar: { c: 225.0, o: 224.0, h: 226.0, l: 223.5, v: 5100000, t: '2026-11-26T05:00:00Z' },
        latestTrade: { p: 230.75, s: 100, t: '2026-11-27T19:59:00Z' },
      }),
      {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'x-request-id': 'req_snap_ok_123',
        },
      }
    );
  };

  const result = await getAlpacaStockSnapshot(
    'AAPL',
    {
      apiKey: 'VALID_KEY',
      apiSecret: 'VALID_SECRET',
      dataUrl: 'https://data.alpaca.markets/v2',
    },
    { fetchImpl: customFetch }
  );

  assert.equal(result.success, true);
  assert.equal(result.requestId, 'req_snap_ok_123');
  assert.equal(result.data?.symbol, 'AAPL');
  assert.equal(result.data?.dailyBar?.c, 230.5);
  assert.equal(result.data?.latestTrade?.p, 230.75);

  const meta = ALPACA_FEED_METADATA.basic_snapshot;
  assert.equal(meta.feed, 'iex');
  assert.equal(meta.volumeScope, 'IEX_ONLY');
  assert.equal(meta.isConsolidatedVolume, false);
});

test('Alpaca Provider: latest quote and latest trade are classified as IEX-only under Basic plan', async () => {
  const customFetch: typeof fetch = async (url) => {
    const sUrl = String(url);
    if (sUrl.includes('/quotes/latest')) {
      return new Response(
        JSON.stringify({
          symbol: 'AAPL',
          quote: { ap: 230.8, as: 10, bp: 230.7, bs: 20, t: '2026-11-27T19:59:00Z' },
        }),
        { status: 200, headers: { 'x-request-id': 'req_quote_ok' } }
      );
    }
    return new Response(
      JSON.stringify({
        symbol: 'AAPL',
        trade: { p: 230.75, s: 100, t: '2026-11-27T19:59:00Z' },
      }),
      { status: 200, headers: { 'x-request-id': 'req_trade_ok' } }
    );
  };

  const config = {
    apiKey: 'VALID_KEY',
    apiSecret: 'VALID_SECRET',
    dataUrl: 'https://data.alpaca.markets/v2',
  };

  const quoteRes = await getAlpacaLatestQuote('AAPL', config, { fetchImpl: customFetch });
  assert.equal(quoteRes.success, true);
  assert.equal(quoteRes.data?.quote.ap, 230.8);
  assert.equal(ALPACA_FEED_METADATA.basic_quote.volumeScope, 'IEX_ONLY');
  assert.equal(ALPACA_FEED_METADATA.basic_quote.isConsolidatedVolume, false);

  const tradeRes = await getAlpacaLatestTrade('AAPL', config, { fetchImpl: customFetch });
  assert.equal(tradeRes.success, true);
  assert.equal(tradeRes.data?.trade.p, 230.75);
  assert.equal(ALPACA_FEED_METADATA.basic_trade.volumeScope, 'IEX_ONLY');
  assert.equal(ALPACA_FEED_METADATA.basic_trade.isConsolidatedVolume, false);
});

test('Alpaca Provider: market movers use SIP feed but provide no consolidated volume', async () => {
  const customFetch: typeof fetch = async () => {
    return new Response(
      JSON.stringify({
        gainers: [{ symbol: 'XYZ', price: 10.5, change: 2.5, percent_change: 31.25 }],
        losers: [{ symbol: 'ABC', price: 5.0, change: -1.0, percent_change: -16.67 }],
        last_updated: '2026-11-27T21:00:00Z',
        market_type: 'stocks',
      }),
      {
        status: 200,
        headers: { 'x-request-id': 'req_movers_ok' },
      }
    );
  };

  const config = {
    apiKey: 'VALID_KEY',
    apiSecret: 'VALID_SECRET',
    dataUrl: 'https://data.alpaca.markets/v2',
  };

  const moversRes = await getAlpacaMarketMovers({ top: 5 }, config, { fetchImpl: customFetch });
  assert.equal(moversRes.success, true);
  assert.equal(moversRes.data?.gainers[0].symbol, 'XYZ');

  const moversMeta = ALPACA_FEED_METADATA.screener_movers;
  assert.equal(moversMeta.feed, 'sip');
  assert.equal(moversMeta.volumeScope, 'NONE');
  assert.equal(moversMeta.isConsolidatedVolume, false);
  assert.match(moversMeta.description, /no volume measurement provided/i);
});

test('Alpaca Provider: most-actives by volume and trades are classified accurately', async () => {
  const customFetch: typeof fetch = async (url) => {
    const sUrl = String(url);
    if (sUrl.includes('by=trades')) {
      return new Response(
        JSON.stringify({
          most_actives: [{ symbol: 'NVDA', volume: 186000000, trade_count: 2400000 }],
          last_updated: '2026-11-27T21:00:00Z',
        }),
        { status: 200, headers: { 'x-request-id': 'req_trades_ok' } }
      );
    }
    return new Response(
      JSON.stringify({
        most_actives: [{ symbol: 'SOXL', volume: 290000000, trade_count: 1800000 }],
        last_updated: '2026-11-27T21:00:00Z',
      }),
      { status: 200, headers: { 'x-request-id': 'req_volume_ok' } }
    );
  };

  const config = {
    apiKey: 'VALID_KEY',
    apiSecret: 'VALID_SECRET',
    dataUrl: 'https://data.alpaca.markets/v2',
  };

  const activesVolRes = await getAlpacaMostActives({ by: 'volume', top: 5 }, config, { fetchImpl: customFetch });
  assert.equal(activesVolRes.success, true);
  assert.equal(activesVolRes.data?.most_actives[0].symbol, 'SOXL');

  const volMeta = ALPACA_FEED_METADATA.screener_most_actives_volume;
  assert.equal(volMeta.feed, 'sip');
  assert.equal(volMeta.volumeScope, 'CONSOLIDATED_SIP');
  assert.equal(volMeta.isConsolidatedVolume, true);
  assert.match(volMeta.description, /ranked by consolidated SIP volume/i);

  const activesTradesRes = await getAlpacaMostActives({ by: 'trades', top: 5 }, config, { fetchImpl: customFetch });
  assert.equal(activesTradesRes.success, true);
  assert.equal(activesTradesRes.data?.most_actives[0].symbol, 'NVDA');

  const tradesMeta = ALPACA_FEED_METADATA.screener_most_actives_trades;
  assert.equal(tradesMeta.feed, 'sip');
  assert.equal(tradesMeta.volumeScope, 'NONE');
  assert.equal(tradesMeta.isConsolidatedVolume, false);
  assert.match(tradesMeta.description, /ranked by trade count/i);
});

test('Alpaca Provider: historical bars with feed=sip and feed=iex format URLs and classifications correctly', async () => {
  let requestedUrl = '';
  const customFetch: typeof fetch = async (url) => {
    requestedUrl = String(url);
    return new Response(
      JSON.stringify({
        bars: [{ c: 150, o: 149, h: 151, l: 148, v: 120000, t: '2026-11-20T05:00:00Z' }],
        symbol: 'AAPL',
        next_page_token: null,
      }),
      { status: 200, headers: { 'x-request-id': 'req_bars_ok' } }
    );
  };

  const config = {
    apiKey: 'VALID_KEY',
    apiSecret: 'VALID_SECRET',
    dataUrl: 'https://data.alpaca.markets/v2',
  };

  const iexBars = await getAlpacaHistoricalBars(
    'AAPL',
    { timeframe: '1Hour', feed: 'iex', limit: 20 },
    config,
    { fetchImpl: customFetch }
  );
  assert.equal(iexBars.success, true);
  assert.match(requestedUrl, /feed=iex/);
  assert.match(requestedUrl, /timeframe=1Hour/);
  assert.match(requestedUrl, /limit=20/);
  assert.equal(ALPACA_FEED_METADATA.bars_iex.volumeScope, 'IEX_ONLY');
  assert.equal(ALPACA_FEED_METADATA.bars_iex.isConsolidatedVolume, false);

  const sipBars = await getAlpacaHistoricalBars(
    'AAPL',
    { timeframe: '1Day', feed: 'sip', limit: 10 },
    config,
    { fetchImpl: customFetch }
  );
  assert.equal(sipBars.success, true);
  assert.match(requestedUrl, /feed=sip/);
  assert.match(requestedUrl, /timeframe=1Day/);
  assert.match(requestedUrl, /limit=10/);
  assert.equal(ALPACA_FEED_METADATA.bars_sip.volumeScope, 'CONSOLIDATED_SIP');
  assert.equal(ALPACA_FEED_METADATA.bars_sip.isConsolidatedVolume, true);
});

test('Alpaca API Routes: HTTP responses strictly match ALPACA_FEED_METADATA definitions with mocked outbound requests', async () => {
  // Mock global fetch for outbound Alpaca API requests to isolate the test from external network/credentials
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    const urlStr = String(input?.url || input);
    // If this is a local request to our test express server, use originalFetch
    if (urlStr.includes('localhost:') || urlStr.includes('127.0.0.1:')) {
      return originalFetch(input, init);
    }

    // Assert that outbound requests are directed to data.alpaca.markets without markdown formatting
    assert.doesNotMatch(urlStr, /\[|\]|\(|\)/, 'Outbound URL must not contain Markdown link formatting');
    const parsed = new URL(urlStr);
    assert.equal(parsed.hostname, 'data.alpaca.markets');

    if (urlStr.includes('/movers')) {
      return new Response(
        JSON.stringify({
          gainers: [{ symbol: 'XYZ', price: 10.5, change: 2.5, percent_change: 31.25 }],
          losers: [{ symbol: 'ABC', price: 5.0, change: -1.0, percent_change: -16.67 }],
          last_updated: '2026-11-27T21:00:00Z',
          market_type: 'stocks',
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_mock_movers' } }
      );
    }
    if (urlStr.includes('/most-actives')) {
      return new Response(
        JSON.stringify({
          most_actives: [{ symbol: 'NVDA', volume: 150000000, trade_count: 950000 }],
          last_updated: '2026-11-27T21:00:00Z',
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_mock_actives' } }
      );
    }
    if (urlStr.includes('/snapshot')) {
      return new Response(
        JSON.stringify({
          symbol: 'AAPL',
          dailyBar: { c: 230.5, o: 228.0, h: 231.0, l: 227.5, v: 4500000, t: '2026-11-27T05:00:00Z' },
          prevDailyBar: { c: 225.0, o: 224.0, h: 226.0, l: 223.5, v: 5100000, t: '2026-11-26T05:00:00Z' },
          latestTrade: { p: 230.75, s: 100, t: '2026-11-27T19:59:00Z' },
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_mock_snap' } }
      );
    }
    if (urlStr.includes('/bars')) {
      return new Response(
        JSON.stringify({
          bars: [{ c: 150, o: 149, h: 151, l: 148, v: 120000, t: '2026-11-20T05:00:00Z' }],
          symbol: 'AAPL',
          next_page_token: null,
        }),
        { status: 200, headers: { 'content-type': 'application/json', 'x-request-id': 'req_mock_bars' } }
      );
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  const prevAlpacaKey = process.env.ALPACA_API_KEY;
  const prevAlpacaSecret = process.env.ALPACA_API_SECRET;
  process.env.ALPACA_API_KEY = 'test-alpaca-key';
  process.env.ALPACA_API_SECRET = 'test-alpaca-secret';

  const server = app.listen(0);
  const port = (server.address() as any).port;

  try {
    // 1. /api/alpaca/movers
    const moversRes = await fetch(`http://localhost:${port}/api/alpaca/movers?top=2`);
    assert.equal(moversRes.status, 200);
    const moversJson = await moversRes.json();
    const expectedMoversMeta = ALPACA_FEED_METADATA.screener_movers;
    assert.equal(moversJson.feed, expectedMoversMeta.feed);
    assert.equal(moversJson.volumeScope, expectedMoversMeta.volumeScope);
    assert.equal(moversJson.isConsolidatedVolume, expectedMoversMeta.isConsolidatedVolume);
    assert.equal(moversJson.notice, expectedMoversMeta.description);
    assert.equal(moversJson.volumeScope, 'NONE', 'Movers must have volumeScope NONE');
    assert.equal(moversJson.isConsolidatedVolume, false, 'Movers must have isConsolidatedVolume false');

    // 2. /api/alpaca/most-actives?by=volume
    const activesVolRes = await fetch(`http://localhost:${port}/api/alpaca/most-actives?by=volume&top=2`);
    assert.equal(activesVolRes.status, 200);
    const activesVolJson = await activesVolRes.json();
    const expectedVolMeta = ALPACA_FEED_METADATA.screener_most_actives_volume;
    assert.equal(activesVolJson.feed, expectedVolMeta.feed);
    assert.equal(activesVolJson.volumeScope, expectedVolMeta.volumeScope);
    assert.equal(activesVolJson.isConsolidatedVolume, expectedVolMeta.isConsolidatedVolume);
    assert.equal(activesVolJson.notice, expectedVolMeta.description);
    assert.equal(activesVolJson.isConsolidatedVolume, true);

    // 3. /api/alpaca/most-actives?by=trades
    const activesTradesRes = await fetch(`http://localhost:${port}/api/alpaca/most-actives?by=trades&top=2`);
    assert.equal(activesTradesRes.status, 200);
    const activesTradesJson = await activesTradesRes.json();
    const expectedTradesMeta = ALPACA_FEED_METADATA.screener_most_actives_trades;
    assert.equal(activesTradesJson.feed, expectedTradesMeta.feed);
    assert.equal(activesTradesJson.feed, 'sip');
    assert.equal(activesTradesJson.volumeScope, expectedTradesMeta.volumeScope);
    assert.equal(activesTradesJson.volumeScope, 'NONE', 'Most-actives by trades must have volumeScope NONE');
    assert.equal(activesTradesJson.isConsolidatedVolume, expectedTradesMeta.isConsolidatedVolume);
    assert.equal(activesTradesJson.isConsolidatedVolume, false, 'Most-actives by trades must have isConsolidatedVolume false');
    assert.equal(activesTradesJson.notice, expectedTradesMeta.description);

    // 4. /api/alpaca/snapshot?symbol=AAPL
    const snapshotRes = await fetch(`http://localhost:${port}/api/alpaca/snapshot?symbol=AAPL`);
    assert.equal(snapshotRes.status, 200);
    const snapshotJson = await snapshotRes.json();
    const expectedSnapshotMeta = ALPACA_FEED_METADATA.basic_snapshot;
    assert.equal(snapshotJson.feed, expectedSnapshotMeta.feed);
    assert.equal(snapshotJson.volumeScope, expectedSnapshotMeta.volumeScope);
    assert.equal(snapshotJson.isConsolidatedVolume, expectedSnapshotMeta.isConsolidatedVolume);
    assert.equal(snapshotJson.notice, expectedSnapshotMeta.description);

    // 5. /api/alpaca/bars with feed=iex
    const barsIexRes = await fetch(`http://localhost:${port}/api/alpaca/bars?symbol=AAPL&timeframe=1Day&feed=iex&limit=2`);
    assert.equal(barsIexRes.status, 200);
    const barsIexJson = await barsIexRes.json();
    const expectedBarsIexMeta = ALPACA_FEED_METADATA.bars_iex;
    assert.equal(barsIexJson.feed, expectedBarsIexMeta.feed);
    assert.equal(barsIexJson.volumeScope, expectedBarsIexMeta.volumeScope);
    assert.equal(barsIexJson.isConsolidatedVolume, expectedBarsIexMeta.isConsolidatedVolume);
    assert.equal(barsIexJson.notice, expectedBarsIexMeta.description);

    // 6. /api/alpaca/bars with feed=sip (eligible historical)
    const barsSipRes = await fetch(`http://localhost:${port}/api/alpaca/bars?symbol=AAPL&timeframe=1Day&feed=sip&start=2024-01-01&end=2024-01-05&limit=2`);
    assert.equal(barsSipRes.status, 200);
    const barsSipJson = await barsSipRes.json();
    const expectedBarsSipMeta = ALPACA_FEED_METADATA.bars_sip;
    assert.equal(barsSipJson.feed, expectedBarsSipMeta.feed);
    assert.equal(barsSipJson.volumeScope, expectedBarsSipMeta.volumeScope);
    assert.equal(barsSipJson.isConsolidatedVolume, expectedBarsSipMeta.isConsolidatedVolume);
    assert.equal(barsSipJson.notice, expectedBarsSipMeta.description);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevAlpacaKey === undefined) delete process.env.ALPACA_API_KEY;
    else process.env.ALPACA_API_KEY = prevAlpacaKey;
    if (prevAlpacaSecret === undefined) delete process.env.ALPACA_API_SECRET;
    else process.env.ALPACA_API_SECRET = prevAlpacaSecret;
    server.close();
  }
});

test('Alpaca API Routes: rejects invalid inputs with HTTP 400 without falling back to defaults', async () => {
  const prevAlpacaKey = process.env.ALPACA_API_KEY;
  const prevAlpacaSecret = process.env.ALPACA_API_SECRET;
  process.env.ALPACA_API_KEY = 'test-alpaca-key';
  process.env.ALPACA_API_SECRET = 'test-alpaca-secret';

  const server = app.listen(0);
  const port = (server.address() as any).port;

  try {
    // 1. Snapshot invalid/missing symbols
    const missingSymRes = await fetch(`http://localhost:${port}/api/alpaca/snapshot`);
    assert.equal(missingSymRes.status, 400);
    const missingSymJson = await missingSymRes.json();
    assert.match(missingSymJson.error, /Symbol is required/i);

    const invalidSymRes = await fetch(`http://localhost:${port}/api/alpaca/snapshot?symbol=INVALID$$$SYMBOL`);
    assert.equal(invalidSymRes.status, 400);
    const invalidSymJson = await invalidSymRes.json();
    assert.match(invalidSymJson.error, /Invalid symbol format/i);

    // 2. Bars invalid limit, timeframe, feed
    const nanLimitRes = await fetch(`http://localhost:${port}/api/alpaca/bars?symbol=AAPL&limit=not-a-number`);
    assert.equal(nanLimitRes.status, 400);
    const nanLimitJson = await nanLimitRes.json();
    assert.match(nanLimitJson.error, /Invalid limit/i);

    const zeroLimitRes = await fetch(`http://localhost:${port}/api/alpaca/bars?symbol=AAPL&limit=0`);
    assert.equal(zeroLimitRes.status, 400);

    const negLimitRes = await fetch(`http://localhost:${port}/api/alpaca/bars?symbol=AAPL&limit=-5`);
    assert.equal(negLimitRes.status, 400);

    const excessiveLimitRes = await fetch(`http://localhost:${port}/api/alpaca/bars?symbol=AAPL&limit=5000`);
    assert.equal(excessiveLimitRes.status, 400);

    const badTimeframeRes = await fetch(`http://localhost:${port}/api/alpaca/bars?symbol=AAPL&timeframe=2Hours`);
    assert.equal(badTimeframeRes.status, 400);
    const badTimeframeJson = await badTimeframeRes.json();
    assert.match(badTimeframeJson.error, /Invalid timeframe/i);

    const badFeedRes = await fetch(`http://localhost:${port}/api/alpaca/bars?symbol=AAPL&feed=nasdaq`);
    assert.equal(badFeedRes.status, 400);
    const badFeedJson = await badFeedRes.json();
    assert.match(badFeedJson.error, /Invalid feed/i);

    // 3. Movers invalid top
    const badMoversTopRes = await fetch(`http://localhost:${port}/api/alpaca/movers?top=abc`);
    assert.equal(badMoversTopRes.status, 400);
    const badMoversTopJson = await badMoversTopRes.json();
    assert.match(badMoversTopJson.error, /Invalid top parameter/i);

    const zeroMoversTopRes = await fetch(`http://localhost:${port}/api/alpaca/movers?top=0`);
    assert.equal(zeroMoversTopRes.status, 400);

    const excessiveMoversTopRes = await fetch(`http://localhost:${port}/api/alpaca/movers?top=100`);
    assert.equal(excessiveMoversTopRes.status, 400);

    // 4. Most-actives invalid by and top
    const badActivesByRes = await fetch(`http://localhost:${port}/api/alpaca/most-actives?by=vol`);
    assert.equal(badActivesByRes.status, 400);
    const badActivesByJson = await badActivesByRes.json();
    assert.match(badActivesByJson.error, /Invalid by parameter/i);

    const badActivesTopRes = await fetch(`http://localhost:${port}/api/alpaca/most-actives?top=NaN`);
    assert.equal(badActivesTopRes.status, 400);

    const excessiveActivesTopRes = await fetch(`http://localhost:${port}/api/alpaca/most-actives?top=200`);
    assert.equal(excessiveActivesTopRes.status, 400);
  } finally {
    if (prevAlpacaKey === undefined) delete process.env.ALPACA_API_KEY;
    else process.env.ALPACA_API_KEY = prevAlpacaKey;
    if (prevAlpacaSecret === undefined) delete process.env.ALPACA_API_SECRET;
    else process.env.ALPACA_API_SECRET = prevAlpacaSecret;
    server.close();
  }
});

test('Alpaca Security: configuration-status, diagnostic, and error endpoints never expose credentials', async () => {
  const secretKey = 'ALPACA_SUPER_SECRET_KEY_12345';
  const secretSecret = 'ALPACA_SUPER_SECRET_VALUE_67890';
  const prevKey = process.env.ALPACA_API_KEY;
  const prevSec = process.env.ALPACA_API_SECRET;
  process.env.ALPACA_API_KEY = secretKey;
  process.env.ALPACA_API_SECRET = secretSecret;

  const server = app.listen(0);
  const address = server.address() as any;
  const port = address.port;

  try {
    // 1. GET /api/settings/keys must not expose any characters of secretKey or secretSecret
    const keysRes = await fetch(`http://localhost:${port}/api/settings/keys`);
    assert.equal(keysRes.status, 200);
    const keysJson = await keysRes.json();
    const keysRaw = JSON.stringify(keysJson);

    assert.equal(keysRaw.includes(secretKey), false, 'Configuration-status must not leak ALPACA_API_KEY');
    assert.equal(keysRaw.includes(secretSecret), false, 'Configuration-status must not leak ALPACA_API_SECRET');
    assert.equal(keysJson.alpaca?.configured, true);
    assert.equal(keysJson.alpaca?.source, 'environment');

    // 2. POST /api/settings/test-connection for ALPACA must not leak credentials on error or failure
    const diagRes = await fetch(`http://localhost:${port}/api/settings/test-connection`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'ALPACA' }),
    });
    const diagJson = await diagRes.json();
    const diagRaw = JSON.stringify(diagJson);
    assert.equal(diagRaw.includes(secretKey), false, 'Diagnostic test must not leak ALPACA_API_KEY');
    assert.equal(diagRaw.includes(secretSecret), false, 'Diagnostic test must not leak ALPACA_API_SECRET');

    // 3. Simulated upstream 401 response with echoed credentials must be redacted
    const mockEchoingFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ message: `invalid token ${secretSecret} for key ${secretKey}` }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });

    const errorResult = await fetchAlpacaEndpoint(
      '/stocks/AAPL/snapshot',
      {
        apiKey: secretKey,
        apiSecret: secretSecret,
        dataUrl: 'https://data.alpaca.markets/v2',
      },
      { fetchImpl: mockEchoingFetch }
    );
    assert.equal(errorResult.success, false);
    assert.ok(errorResult.error);
    assert.equal(errorResult.error.includes(secretKey), false, 'fetchAlpacaEndpoint must redact raw apiKey');
    assert.equal(errorResult.error.includes(secretSecret), false, 'fetchAlpacaEndpoint must redact raw apiSecret');
    assert.match(errorResult.error, /\[REDACTED\]/);
  } finally {
    if (prevKey !== undefined) process.env.ALPACA_API_KEY = prevKey;
    else delete process.env.ALPACA_API_KEY;
    if (prevSec !== undefined) process.env.ALPACA_API_SECRET = prevSec;
    else delete process.env.ALPACA_API_SECRET;
    server.close();
  }
});
