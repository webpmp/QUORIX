import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySecuritySymbol,
  calculateHistoricalMetrics,
  runUnusualActivityScan,
} from '../src/server/unusualActivityService';
import {
  parseCommandLineInput,
  COMMAND_DEFINITIONS,
  COMMAND_ALIAS_MAP,
} from '../src/utils/commandParser';
import { app } from '../server';

test('Security classification: accurately identifies warrants, rights, units, and common stocks', () => {
  // Warrants
  assert.equal(classifySecuritySymbol('FGIWW').isCommonStock, false);
  assert.equal(classifySecuritySymbol('FGIWW').instrumentType, 'WARRANT');
  assert.equal(classifySecuritySymbol('AAPL.WS').isCommonStock, false);
  assert.equal(classifySecuritySymbol('AAPL.WS').instrumentType, 'WARRANT');

  // Rights
  assert.equal(classifySecuritySymbol('TRAD.RT').isCommonStock, false);
  assert.equal(classifySecuritySymbol('TRAD.RT').instrumentType, 'RIGHT');
  assert.equal(classifySecuritySymbol('XYZ.R').isCommonStock, false);

  // Units
  assert.equal(classifySecuritySymbol('SOAC.U').isCommonStock, false);
  assert.equal(classifySecuritySymbol('SOAC.U').instrumentType, 'UNIT');

  // Preferreds
  assert.equal(classifySecuritySymbol('BAC.PRB').isCommonStock, false);
  assert.equal(classifySecuritySymbol('BAC.PRB').instrumentType, 'PREFERRED');

  // Common stocks (legitimate tickers preserved)
  assert.equal(classifySecuritySymbol('AAPL').isCommonStock, true);
  assert.equal(classifySecuritySymbol('AAPL').instrumentType, 'COMMON_STOCK');
  assert.equal(classifySecuritySymbol('NVDA').isCommonStock, true);
  assert.equal(classifySecuritySymbol('BRK.B').isCommonStock, true);
  assert.equal(classifySecuritySymbol('SOXL').isCommonStock, true);
});

test('Command Parser: recognizes UA and UNUSUAL ACTIVITY commands with or without tickers', () => {
  // Direct command execution
  const res1 = parseCommandLineInput('UA');
  assert.equal(res1.type, 'SCREEN');
  assert.equal(res1.screen, 'UA');

  const resAlias = parseCommandLineInput('UNUSUAL ACTIVITY');
  assert.equal(resAlias.type, 'SCREEN');
  assert.equal(resAlias.screen, 'UA');

  const resAliasScanner = parseCommandLineInput('SCANNER');
  assert.equal(resAliasScanner.type, 'SCREEN');
  assert.equal(resAliasScanner.screen, 'UA');

  // Ticker screen: "UA NVDA"
  const resTicker1 = parseCommandLineInput('UA NVDA');
  assert.equal(resTicker1.type, 'TICKER_SCREEN');
  assert.equal(resTicker1.screen, 'UA');
  assert.equal(resTicker1.ticker, 'NVDA');

  // Reverse syntax: "NVDA UA"
  const resTicker2 = parseCommandLineInput('NVDA UA');
  assert.equal(resTicker2.type, 'TICKER_SCREEN');
  assert.equal(resTicker2.screen, 'UA');
  assert.equal(resTicker2.ticker, 'NVDA');

  // Multi-word alias with ticker: "UNUSUAL ACTIVITY AAPL"
  const resTicker3 = parseCommandLineInput('UNUSUAL ACTIVITY AAPL');
  assert.equal(resTicker3.type, 'TICKER_SCREEN');
  assert.equal(resTicker3.screen, 'UA');
  assert.equal(resTicker3.ticker, 'AAPL');

  // Command definitions check
  const uaDef = COMMAND_DEFINITIONS.find((c) => c.code === 'UA');
  assert.ok(uaDef, 'UA must be present in COMMAND_DEFINITIONS');
  assert.equal(uaDef?.category, 'Equities');
  assert.equal(COMMAND_ALIAS_MAP['UA'], 'UA');
  assert.equal(COMMAND_ALIAS_MAP['UNUSUAL ACTIVITY'], 'UA');
});

test('Historical Metrics: requires sufficient depth (180 days) for 52-week High/Low and 5 days for 20D vol baseline', async (t) => {
  const prevKey = process.env.ALPACA_API_KEY;
  const prevSec = process.env.ALPACA_API_SECRET;
  process.env.ALPACA_API_KEY = 'test_key';
  process.env.ALPACA_API_SECRET = 'test_secret';

  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    if (prevKey !== undefined) process.env.ALPACA_API_KEY = prevKey;
    else delete process.env.ALPACA_API_KEY;
    if (prevSec !== undefined) process.env.ALPACA_API_SECRET = prevSec;
    else delete process.env.ALPACA_API_SECRET;
  });

  // Mock insufficient bars (only 20 bars)
  globalThis.fetch = async (url: any) => {
    const bars = Array.from({ length: 20 }, (_, i) => ({
      t: new Date(Date.now() - (20 - i) * 86400000).toISOString(),
      o: 100,
      h: 110,
      l: 95,
      c: 105,
      v: 1000000,
    }));
    return new Response(JSON.stringify({ bars, symbol: 'TEST' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const metrics = await calculateHistoricalMetrics('TEST');
  assert.equal(metrics.hasSufficient52wData, false, 'Should reject 52w high/low calculation with <180 bars');
  assert.equal(metrics.high52w, null);
  assert.equal(metrics.low52w, null);
  assert.ok(metrics.avgVolume20d !== null && metrics.avgVolume20d > 0);
  assert.equal(metrics.relativeVolume, 1.0);
});

test('Scanner Engine: candidate discovery, volume classification, and min price filtering with mocked Alpaca endpoints', async (t) => {
  const prevKey = process.env.ALPACA_API_KEY;
  const prevSec = process.env.ALPACA_API_SECRET;
  process.env.ALPACA_API_KEY = 'test_key';
  process.env.ALPACA_API_SECRET = 'test_secret';

  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    if (prevKey !== undefined) process.env.ALPACA_API_KEY = prevKey;
    else delete process.env.ALPACA_API_KEY;
    if (prevSec !== undefined) process.env.ALPACA_API_SECRET = prevSec;
    else delete process.env.ALPACA_API_SECRET;
  });

  globalThis.fetch = async (urlInput: any) => {
    const urlStr = String(urlInput);

    if (urlStr.includes('/screener/stocks/movers')) {
      return new Response(
        JSON.stringify({
          gainers: [
            { symbol: 'HIGHGAIN', price: 15.5, change: 3.5, percent_change: 29.17 },
            { symbol: 'PENNYW', price: 0.25, change: 0.1, percent_change: 66.67 }, // Warrant + sub-$1
            { symbol: 'PENNYSTK', price: 0.85, change: 0.25, percent_change: 41.67 }, // Sub-$1
          ],
          losers: [
            { symbol: 'SHARPDROP', price: 42.0, change: -8.0, percent_change: -16.0 },
          ],
          last_updated: '2026-11-28T16:00:00Z',
          market_type: 'stocks',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (urlStr.includes('/screener/stocks/most-actives?by=volume')) {
      return new Response(
        JSON.stringify({
          most_actives: [
            { symbol: 'HIGHGAIN', volume: 85000000, trade_count: 500000 },
          ],
          last_updated: '2026-11-28T16:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (urlStr.includes('/screener/stocks/most-actives?by=trades')) {
      return new Response(
        JSON.stringify({
          most_actives: [
            { symbol: 'HIGHGAIN', volume: 85000000, trade_count: 500000 },
          ],
          last_updated: '2026-11-28T16:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (urlStr.includes('/snapshot')) {
      return new Response(
        JSON.stringify({
          latestTrade: { p: 16.0, t: '2026-11-28T16:00:00Z' },
          dailyBar: { o: 12.0, h: 16.0, l: 11.8, c: 16.0, v: 85000000 },
          prevDailyBar: { c: 12.0 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (urlStr.includes('/bars')) {
      const bars = Array.from({ length: 200 }, (_, i) => ({
        t: new Date(Date.now() - (200 - i) * 86400000).toISOString(),
        o: 10,
        h: i === 199 ? 16.0 : 14.0,
        l: 9,
        c: 12,
        v: i === 199 ? 85000000 : 20000000, // 20M avg vs today 85M -> 4.25x rVol
      }));
      return new Response(JSON.stringify({ bars, symbol: 'HIGHGAIN' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({}), { status: 404 });
  };

  const scan = await runUnusualActivityScan({ force: true, minPrice: 1.0 });
  assert.equal(scan.success, true);

  // Price momentum: PENNYW (warrant) and PENNYSTK (<$1) should be filtered out
  const pmSymbols = scan.signals.priceMomentum.map((c) => c.symbol);
  assert.ok(pmSymbols.includes('HIGHGAIN'));
  assert.ok(pmSymbols.includes('SHARPDROP'));
  assert.equal(pmSymbols.includes('PENNYW'), false, 'Warrant should be excluded');
  assert.equal(pmSymbols.includes('PENNYSTK'), false, 'Stock below minPrice $1.00 should be excluded');

  // Verify volume classifications
  const pmCandidate = scan.signals.priceMomentum.find((c) => c.symbol === 'HIGHGAIN');
  assert.equal(pmCandidate?.volume, null, 'Movers must never infer volume');
  assert.equal(pmCandidate?.volumeScope, 'NONE');
  assert.equal(pmCandidate?.isConsolidatedVolume, false);

  const volCandidate = scan.signals.unusualVolume.find((c) => c.symbol === 'HIGHGAIN');
  assert.ok(volCandidate, 'Must have unusual volume candidate');
  assert.equal(volCandidate?.volumeScope, 'CONSOLIDATED_SIP');
  assert.equal(volCandidate?.isConsolidatedVolume, true);
  assert.ok(typeof volCandidate?.relativeVolume === 'number' && volCandidate.relativeVolume > 3.0);
  assert.equal(volCandidate?.signal, 'SUPER-SPIKE VOL (>3x 20D)');

  // Verify trade count classification
  const tradeCandidate = scan.signals.tradeActivity.find((c) => c.symbol === 'HIGHGAIN');
  assert.ok(tradeCandidate);
  assert.equal(tradeCandidate?.tradeCount, 500000);
  assert.equal(tradeCandidate?.signal, 'HEAVY ORDER FLOW (>250K TRADES)');

  // Verify 52-week breakout detection
  const highLowCandidate = scan.signals.newHighsLows.find((c) => c.symbol === 'HIGHGAIN');
  assert.ok(highLowCandidate, 'Must detect 52-week high breakout when current price >= 52w high');
  assert.equal(highLowCandidate?.highLowType, '52W_HIGH');
  assert.equal(highLowCandidate?.signal, '52-WEEK HIGH BREAKOUT');
});

test('HTTP Route: GET /api/unusual-activity/scan responds with correct structure and respects minPrice', async (t) => {
  const prevKey = process.env.ALPACA_API_KEY;
  const prevSec = process.env.ALPACA_API_SECRET;
  process.env.ALPACA_API_KEY = 'test_key';
  process.env.ALPACA_API_SECRET = 'test_secret';

  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    if (prevKey !== undefined) process.env.ALPACA_API_KEY = prevKey;
    else delete process.env.ALPACA_API_KEY;
    if (prevSec !== undefined) process.env.ALPACA_API_SECRET = prevSec;
    else delete process.env.ALPACA_API_SECRET;
  });

  globalThis.fetch = async (urlInput: any) => {
    const urlStr = String(urlInput);
    if (urlStr.includes('/screener/stocks/movers')) {
      return new Response(
        JSON.stringify({
          gainers: [{ symbol: 'AAPL', price: 220.0, change: 5.0, percent_change: 2.33 }],
          losers: [],
          last_updated: '2026-11-28T16:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('/screener/stocks/most-actives?by=volume')) {
      return new Response(
        JSON.stringify({
          most_actives: [{ symbol: 'AAPL', volume: 60000000, trade_count: 800000 }],
          last_updated: '2026-11-28T16:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('/screener/stocks/most-actives?by=trades')) {
      return new Response(
        JSON.stringify({
          most_actives: [{ symbol: 'AAPL', volume: 60000000, trade_count: 800000 }],
          last_updated: '2026-11-28T16:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('/snapshot')) {
      return new Response(
        JSON.stringify({
          latestTrade: { p: 220.0 },
          dailyBar: { c: 220.0, v: 60000000 },
          prevDailyBar: { c: 215.0 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('/bars')) {
      const bars = Array.from({ length: 200 }, (_, i) => ({
        t: new Date(Date.now() - (200 - i) * 86400000).toISOString(),
        o: 200,
        h: 225,
        l: 195,
        c: 220,
        v: 50000000,
      }));
      return new Response(JSON.stringify({ bars, symbol: 'AAPL' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return origFetch(urlInput);
  };

  const server = app.listen(0);
  t.after(() => {
    server.close();
  });

  const port = (server.address() as any).port;
  const res = await fetch(`http://127.0.0.1:${port}/api/unusual-activity/scan?force=true&minPrice=50`);
  assert.equal(res.status, 200);

  const payload: any = await res.json();
  assert.equal(payload.success, true);
  assert.ok(payload.summary);
  assert.ok(payload.signals);
  assert.ok(payload.metadata);
  assert.equal(payload.metadata.dataIntegrity.priceFeed, 'CONSOLIDATED_SIP');
  assert.equal(payload.metadata.dataIntegrity.moversVolumeAvailable, false);
  assert.equal(payload.metadata.dataIntegrity.tradeCountIsVolume, false);
});

test('Client Freshness Threshold: UNUSUAL_ACTIVITY_FRESHNESS_MS is 60 seconds (60000ms)', async () => {
  const { UNUSUAL_ACTIVITY_FRESHNESS_MS } = await import('../src/components/UnusualActivityScreen');
  assert.equal(UNUSUAL_ACTIVITY_FRESHNESS_MS, 60000);
});
