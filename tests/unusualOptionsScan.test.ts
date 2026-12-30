import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { scanUnusualOptions } from '../src/server/options/service';
import { buildUnusualOptionsSymbolsKey } from '../src/components/UnusualOptionsTab';

describe('Unusual Options scan & filtering', () => {
  it('excludes non-equity symbols and keeps symbolsKey stable across price ticks', () => {
    const stocks1: Record<string, any> = {
      AAPL: { symbol: 'AAPL', price: 340 },
      BTC: { symbol: 'BTC', price: 95000 },
      SPX: { symbol: 'SPX', price: 6000 },
      NVDA: { symbol: 'NVDA', price: 138 },
      TNX: { symbol: 'TNX', price: 4.2 },
    };
    const stocks2: Record<string, any> = {
      ...stocks1,
      AAPL: { symbol: 'AAPL', price: 341.25 },
      NVDA: { symbol: 'NVDA', price: 138.9 },
    };
    const key1 = buildUnusualOptionsSymbolsKey(stocks1);
    const key2 = buildUnusualOptionsSymbolsKey(stocks2);
    assert.equal(key1, 'AAPL,NVDA');
    assert.equal(key2, key1);
  });

  it('excludes 0DTE by default and includes when include0dte is true, separating NEW rows', async () => {
    const now = new Date('2026-12-30T16:00:00Z');
    const mockFetch = async (input: URL | RequestInfo) => {
      const url = String(input);
      if (url.includes('/v1beta1/options/snapshots/')) {
        return new Response(
          JSON.stringify({
            snapshots: {
              // 0DTE elevated ratio
              TEST261230C00100000: {
                latestQuote: { bp: 1.0, ap: 1.2 },
                dailyBar: { t: '2026-12-30T15:55:00Z', v: 3000 },
              },
              // Non-0DTE elevated ratio (3.0x)
              TEST270115C00105000: {
                latestQuote: { bp: 2.0, ap: 2.2 },
                dailyBar: { t: '2026-12-30T15:55:00Z', v: 3000 },
              },
              // Non-0DTE NEW (OI = 0, vol = 1200 >= 1000)
              TEST270115P00095000: {
                latestQuote: { bp: 0, ap: 0.5 },
                dailyBar: { t: '2026-12-30T15:55:00Z', v: 1200 },
              },
            },
            next_page_token: null,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v2/options/contracts')) {
        return new Response(
          JSON.stringify({
            option_contracts: [
              { symbol: 'TEST261230C00100000', open_interest: '1000', open_interest_date: '2026-12-28' },
              { symbol: 'TEST270115C00105000', open_interest: '1000', open_interest_date: '2026-12-28' },
              { symbol: 'TEST270115P00095000', open_interest: '0', open_interest_date: '2026-12-28' },
            ],
            next_page_token: null,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ trade: { p: 100, t: '2026-12-30T15:59:00Z' } }), { status: 200 });
    };

    const deps = {
      apiKey: 'k',
      apiSecret: 's',
      now,
      fetchFn: mockFetch as typeof fetch,
    };

    const excluded = await scanUnusualOptions(['TEST'], false, deps);
    assert.equal(excluded.ratio_rows.length, 1);
    assert.equal(excluded.ratio_rows[0].symbol, 'TEST270115C00105000');
    assert.equal(excluded.new_rows.length, 1);
    assert.equal(excluded.new_rows[0].symbol, 'TEST270115P00095000');
    assert.equal(excluded.new_rows[0].mid, null); // zero-bid mid stays null

    const included = await scanUnusualOptions(['TEST'], true, deps);
    assert.equal(included.ratio_rows.length, 2);
  });
});
