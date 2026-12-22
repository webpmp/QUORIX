import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

interface MarketSearchResult {
  symbol: string;
  name: string;
  instrumentType: string;
  exchange: string;
  supported: boolean;
}

const MARKET_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_MARKET_SEARCH_CACHE_ENTRIES = 200;

const LOCAL_ALIASES = [
  {
    symbol: '^GSPC',
    name: 'S&P 500 Index',
    instrumentType: 'INDEX',
    exchange: 'SNP',
    aliases: ['SPX', 'SP500', 'S&P'],
  },
];

function createMarketSearchHandler(
  fetchYahoo: (q: string) => Promise<{ ok: boolean; quotes: any[] }>,
  nowFn: () => number = () => Date.now()
) {
  const marketSearchCache = new Map<string, { timestamp: number; results: MarketSearchResult[] }>();

  async function handleSearch(rawInput: string) {
    const rawQuery = typeof rawInput === 'string' ? rawInput.trim() : '';
    if (!rawQuery) {
      return { success: true, results: [] as MarketSearchResult[], isCached: false };
    }
    const queryKey = rawQuery.toUpperCase();
    const now = nowFn();
    const cached = marketSearchCache.get(queryKey);
    if (cached && now - cached.timestamp < MARKET_SEARCH_CACHE_TTL_MS) {
      return { success: true, results: cached.results, isCached: true };
    }

    const merged: MarketSearchResult[] = [];
    const seen = new Set<string>();

    for (const alias of LOCAL_ALIASES) {
      const matched =
        alias.symbol === queryKey ||
        alias.aliases.some((a) => a.includes(queryKey) || queryKey.includes(a)) ||
        alias.name.toUpperCase().includes(queryKey);
      if (matched && !seen.has(alias.symbol)) {
        seen.add(alias.symbol);
        merged.push({
          symbol: alias.symbol,
          name: alias.name,
          instrumentType: alias.instrumentType,
          exchange: alias.exchange,
          supported: true,
        });
      }
    }

    const searchRes = await fetchYahoo(rawQuery);
    if (searchRes.ok) {
      for (const item of searchRes.quotes) {
        if (!item || typeof item !== 'object') continue;
        if (item.isYahooFinance === false) continue;
        const sym = typeof item.symbol === 'string' ? item.symbol.toUpperCase().trim() : '';
        if (!sym || seen.has(sym)) continue;
        seen.add(sym);
        merged.push({
          symbol: sym,
          name: String(item.longname || item.shortname || sym).trim(),
          instrumentType: String(item.quoteType || 'UNKNOWN').toUpperCase().trim(),
          exchange: String(item.exchDisp || item.exchange || 'US').trim(),
          supported: true,
        });
        if (merged.length >= 10) break;
      }
    }

    if (searchRes.ok) {
      if (marketSearchCache.size >= MAX_MARKET_SEARCH_CACHE_ENTRIES) {
        const oldest = marketSearchCache.keys().next().value;
        if (oldest) marketSearchCache.delete(oldest);
      }
      marketSearchCache.set(queryKey, { timestamp: now, results: merged });
    }

    return { success: true, results: merged, isCached: false };
  }

  return { handleSearch, marketSearchCache };
}

describe('/api/market/search negative-cache fix', () => {
  it('does not cache failed upstream Yahoo responses', async () => {
    let calls = 0;
    const { handleSearch, marketSearchCache } = createMarketSearchHandler(async () => {
      calls++;
      return { ok: false, quotes: [] };
    });

    const res = await handleSearch('ANT');
    assert.equal(calls, 1);
    assert.equal(res.success, true);
    assert.equal(res.isCached, false);
    assert.equal(res.results.length, 0);
    assert.equal(marketSearchCache.has('ANT'), false);
  });

  it('retries upstream Yahoo immediately after failure and returns populated results on recovery', async () => {
    let calls = 0;
    const { handleSearch, marketSearchCache } = createMarketSearchHandler(async () => {
      calls++;
      if (calls === 1) {
        return { ok: false, quotes: [] };
      }
      return {
        ok: true,
        quotes: [
          { symbol: 'ANT', shortname: 'Anthropic, PBC', quoteType: 'EQUITY', exchDisp: 'NASDAQ' },
        ],
      };
    });

    const first = await handleSearch('ANT');
    assert.equal(first.results.length, 0);
    assert.equal(first.isCached, false);
    assert.equal(marketSearchCache.has('ANT'), false);

    const second = await handleSearch('ANT');
    assert.equal(calls, 2);
    assert.equal(second.success, true);
    assert.equal(second.isCached, false);
    assert.equal(second.results.length, 1);
    assert.equal(second.results[0].symbol, 'ANT');
    assert.equal(marketSearchCache.has('ANT'), true);
  });

  it('caches successful responses for subsequent requests', async () => {
    let calls = 0;
    const { handleSearch } = createMarketSearchHandler(async () => {
      calls++;
      return {
        ok: true,
        quotes: [{ symbol: 'AAPL', shortname: 'Apple Inc.', quoteType: 'EQUITY', exchDisp: 'NASDAQ' }],
      };
    });

    const first = await handleSearch('AAP');
    assert.equal(calls, 1);
    assert.equal(first.isCached, false);

    const second = await handleSearch('AAP');
    assert.equal(calls, 1);
    assert.equal(second.isCached, true);
    assert.equal(second.results[0].symbol, 'AAPL');
  });

  it('preserves local alias results even when upstream fails, without caching the failure', async () => {
    let calls = 0;
    const { handleSearch, marketSearchCache } = createMarketSearchHandler(async () => {
      calls++;
      return { ok: false, quotes: [] };
    });

    const res = await handleSearch('SPX');
    assert.equal(calls, 1);
    assert.equal(res.success, true);
    assert.equal(res.isCached, false);
    assert.equal(res.results.length, 1);
    assert.equal(res.results[0].symbol, '^GSPC');
    assert.equal(marketSearchCache.has('SPX'), false);
  });

  it('normalizes case and whitespace for cache keys', async () => {
    let calls = 0;
    const { handleSearch } = createMarketSearchHandler(async () => {
      calls++;
      return {
        ok: true,
        quotes: [{ symbol: 'ANT', shortname: 'Anthropic, PBC', quoteType: 'EQUITY', exchDisp: 'NASDAQ' }],
      };
    });

    const r1 = await handleSearch('ANT');
    const r2 = await handleSearch('ant');
    const r3 = await handleSearch('  ANT  ');
    assert.equal(calls, 1);
    assert.equal(r1.isCached, false);
    assert.equal(r2.isCached, true);
    assert.equal(r3.isCached, true);
    assert.equal(r2.results[0].symbol, 'ANT');
    assert.equal(r3.results[0].symbol, 'ANT');
  });
});
