export function mapToYahooSymbol(cacheKey: string): string {
  const key = cacheKey.toUpperCase().trim();
  if (key === 'SPX') return '^GSPC';
  if (key === 'DJI') return '^DJI';
  if (key === 'IXIC') return '^IXIC';
  if (key === 'VIX') return '^VIX';
  if (key === 'RUT') return '^RUT';
  if (key === 'GC') return 'GC=F';
  if (key === 'CL') return 'CL=F';
  if (key === 'BZ') return 'BZ=F';
  if (key === 'TNX') return '^TNX';
  if (key === 'BTC') return 'BTC-USD';
  if (key === 'ETH') return 'ETH-USD';
  if (key === 'SOL') return 'SOL-USD';
  if (key === 'DXY') return 'DX-Y.NYB';
  // Convert US class-share dot notation (e.g., BRK.B -> BRK-B, BF.B -> BF-B)
  if (/^[A-Z0-9]+\.[A-Z]$/.test(key)) return key.replace('.', '-');
  return key;
}

const YAHOO_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export interface MarketCapCacheEntry {
  marketCap: number | null;
  timestamp: number;
}

export interface YahooSessionAuth {
  cookie: string;
  crumb: string;
}

export type YahooQuoteFetcher = (
  symbols: string[],
  auth: YahooSessionAuth | null
) => Promise<{
  results?: Array<{ symbol: string; marketCap?: number | null }>;
  status: number;
  error?: string;
}>;

export interface MarketCapBatchResult {
  marketCaps: Map<string, number | null>;
  batchesCount: number;
  symbolsRequestedCount: number;
  providerStatus: 'OK' | 'PARTIAL' | 'UNAVAILABLE';
  errorDetails?: string;
}

export class YahooMarketCapService {
  private cache = new Map<string, MarketCapCacheEntry>();
  private inFlight = new Map<string, Promise<number | null>>();
  private yahooCrumbCache: { cookie: string; crumb: string; timestamp: number } | null = null;
  private readonly crumbTtlMs = 30 * 60 * 1000;
  private readonly cacheTtlMs: number;
  private readonly negativeCacheTtlMs: number;
  private customFetcher?: YahooQuoteFetcher;

  constructor(options: {
    cacheTtlMs?: number;
    negativeCacheTtlMs?: number;
    customFetcher?: YahooQuoteFetcher;
  } = {}) {
    this.cacheTtlMs = options.cacheTtlMs ?? 15 * 60 * 1000; // 15 minutes
    this.negativeCacheTtlMs = options.negativeCacheTtlMs ?? 5 * 60 * 1000; // 5 minutes negative cache
    this.customFetcher = options.customFetcher;
  }

  public getCacheSize(): number {
    return this.cache.size;
  }

  public clearCache(): void {
    this.cache.clear();
    this.inFlight.clear();
    this.yahooCrumbCache = null;
  }

  public setCustomFetcher(fetcher?: YahooQuoteFetcher): void {
    this.customFetcher = fetcher;
  }

  public async getYahooCrumb(forceRefresh = false): Promise<YahooSessionAuth | null> {
    const now = Date.now();
    if (!forceRefresh && this.yahooCrumbCache && now - this.yahooCrumbCache.timestamp < this.crumbTtlMs) {
      return { cookie: this.yahooCrumbCache.cookie, crumb: this.yahooCrumbCache.crumb };
    }
    try {
      const cRes = await fetch('https://fc.yahoo.com', { headers: { 'User-Agent': YAHOO_UA } });
      const getSetCookie = (cRes.headers as any).getSetCookie;
      const rawCookies: string[] = typeof getSetCookie === 'function'
        ? getSetCookie.call(cRes.headers)
        : [cRes.headers.get('set-cookie')].filter((v): v is string => Boolean(v));
      const cookie = rawCookies.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
      if (!cookie) return null;

      const crumbRes = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
        headers: { 'User-Agent': YAHOO_UA, Cookie: cookie },
      });
      if (!crumbRes.ok) return null;
      const crumb = (await crumbRes.text()).trim();
      if (!crumb || crumb.includes('<')) return null;

      this.yahooCrumbCache = { cookie, crumb, timestamp: now };
      return { cookie, crumb };
    } catch {
      return null;
    }
  }

  /**
   * Fetches quotes from Yahoo /v7/finance/quote endpoint in batches up to 100 symbols.
   */
  private async executeFetchQuotes(
    symbols: string[],
    auth: YahooSessionAuth | null
  ): Promise<{ results?: Array<{ symbol: string; marketCap?: number | null }>; status: number; error?: string }> {
    if (this.customFetcher) {
      return this.customFetcher(symbols, auth);
    }

    if (!auth) {
      return { status: 401, error: 'Yahoo authentication session failed' };
    }

    try {
      const encodedSymbols = encodeURIComponent(symbols.join(','));
      const encodedCrumb = encodeURIComponent(auth.crumb);
      const url = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodedSymbols}&crumb=${encodedCrumb}`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const res = await fetch(url, {
        headers: {
          'User-Agent': YAHOO_UA,
          Cookie: auth.cookie,
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!res.ok) {
        return { status: res.status, error: `Yahoo returned HTTP ${res.status}` };
      }

      const data = await res.json();
      const results = data?.quoteResponse?.result || [];
      return { status: 200, results };
    } catch (err: any) {
      const isTimeout = err.name === 'AbortError' || err.message?.includes('timeout') || err.message?.includes('aborted');
      return {
        status: isTimeout ? 504 : 500,
        error: isTimeout ? 'Yahoo request timed out' : 'Yahoo request network failure',
      };
    }
  }

  /**
   * Enriches an ordered list of candidate tickers using single-flight deduplication and batching.
   * Pulls symbols in batches of up to 100, stops when limit qualifying items are found, ranked list is exhausted, or 10 batches reached.
   */
  public async enrichRankedSymbols(
    candidates: Array<{ ticker: string }>,
    options: {
      limit: number;
      minMarketCap: number;
      maxBatches?: number;
      batchSize?: number;
      forceRefresh?: boolean;
    }
  ): Promise<MarketCapBatchResult> {
    const maxBatches = Math.min(options.maxBatches ?? 10, 10);
    const batchSize = Math.min(options.batchSize ?? 100, 100);
    const minCap = options.minMarketCap;
    const forceRefresh = Boolean(options.forceRefresh);

    const resultMap = new Map<string, number | null>();
    let batchesCount = 0;
    let symbolsRequestedCount = 0;
    let candidateIndex = 0;
    let qualifyingCount = 0;
    let totalYahooFailure = false;
    let lastError = '';

    while (
      candidateIndex < candidates.length &&
      qualifyingCount < options.limit &&
      batchesCount < maxBatches
    ) {
      // Collect up to batchSize symbols that need processing
      const currentBatchSymbols: string[] = [];
      const symbolsToFetch: string[] = [];

      while (
        candidateIndex < candidates.length &&
        currentBatchSymbols.length < batchSize
      ) {
        const item = candidates[candidateIndex++];
        const sym = item.ticker;
        currentBatchSymbols.push(sym);

        const cached = !forceRefresh ? this.getCachedMarketCap(sym) : undefined;
        if (cached !== undefined) {
          resultMap.set(sym, cached);
          if (this.isQualifyingMarketCap(cached, minCap)) {
            qualifyingCount++;
          }
        } else {
          symbolsToFetch.push(sym);
        }
      }

      if (symbolsToFetch.length > 0) {
        batchesCount++;
        symbolsRequestedCount += symbolsToFetch.length;

        // Perform batch fetch with single-flight
        const batchFetchPromise = this.fetchSymbolsDeduplicated(symbolsToFetch, forceRefresh);
        const batchResults = await batchFetchPromise;

        if (batchResults.isUnavailable) {
          totalYahooFailure = true;
          lastError = batchResults.error || 'Yahoo provider error';
          break;
        }

        for (const sym of symbolsToFetch) {
          const cap = batchResults.caps.has(sym) ? batchResults.caps.get(sym)! : null;
          resultMap.set(sym, cap);
          if (this.isQualifyingMarketCap(cap, minCap)) {
            qualifyingCount++;
          }
        }
      }
    }

    if (totalYahooFailure) {
      return {
        marketCaps: resultMap,
        batchesCount,
        symbolsRequestedCount,
        providerStatus: 'UNAVAILABLE',
        errorDetails: lastError,
      };
    }

    // Check if any requested symbol is missing a market cap
    let hasMissing = false;
    for (const [_, val] of resultMap.entries()) {
      if (val === null) {
        hasMissing = true;
        break;
      }
    }

    return {
      marketCaps: resultMap,
      batchesCount,
      symbolsRequestedCount,
      providerStatus: hasMissing ? 'PARTIAL' : 'OK',
    };
  }

  private isQualifyingMarketCap(cap: number | null, minCap: number): boolean {
    if (minCap === 0) return true;
    return cap !== null && cap !== undefined && Number.isFinite(cap) && cap >= minCap;
  }

  private getCachedMarketCap(symbol: string): number | null | undefined {
    const entry = this.cache.get(symbol.toUpperCase());
    if (!entry) return undefined;
    const now = Date.now();
    const ttl = entry.marketCap === null ? this.negativeCacheTtlMs : this.cacheTtlMs;
    if (now - entry.timestamp > ttl) {
      this.cache.delete(symbol.toUpperCase());
      return undefined;
    }
    return entry.marketCap;
  }

  /**
   * Single-flight deduplication across concurrently requested symbols.
   */
  private async fetchSymbolsDeduplicated(
    symbols: string[],
    forceRefresh = false
  ): Promise<{ caps: Map<string, number | null>; isUnavailable: boolean; error?: string }> {
    const now = Date.now();
    const caps = new Map<string, number | null>();
    const neededSymbols: string[] = [];
    const inFlightPromises: Array<Promise<{ symbol: string; cap: number | null }>> = [];

    for (const s of symbols) {
      const symUpper = s.toUpperCase();
      const cached = !forceRefresh ? this.getCachedMarketCap(symUpper) : undefined;
      if (cached !== undefined) {
        caps.set(symUpper, cached);
      } else if (this.inFlight.has(symUpper)) {
        inFlightPromises.push(
          this.inFlight.get(symUpper)!.then((cap) => ({ symbol: symUpper, cap }))
        );
      } else {
        neededSymbols.push(symUpper);
      }
    }

    if (neededSymbols.length > 0) {
      // Create single promise for this batch of symbols
      const batchPromise = (async () => {
        let auth = await this.getYahooCrumb(false);
        let resp = await this.executeFetchQuotes(
          neededSymbols.map((s) => mapToYahooSymbol(s)),
          auth
        );

        if (resp.status === 401 || resp.status === 403) {
          // Invalidate crumb and retry once
          this.yahooCrumbCache = null;
          auth = await this.getYahooCrumb(true);
          resp = await this.executeFetchQuotes(
            neededSymbols.map((s) => mapToYahooSymbol(s)),
            auth
          );
        }

        if (resp.status !== 200 || !resp.results) {
          return {
            isUnavailable: true,
            status: resp.status,
            error: resp.error || `HTTP ${resp.status}`,
            resultsMap: new Map<string, number | null>(),
          };
        }

        // Map response results back to our symbols
        const resMap = new Map<string, number | null>();
        const returnedSymbols = new Map<string, number>();

        for (const item of resp.results) {
          if (!item.symbol) continue;
          const returnedSymUpper = item.symbol.toUpperCase();
          if (typeof item.marketCap === 'number' && Number.isFinite(item.marketCap) && item.marketCap > 0) {
            returnedSymbols.set(returnedSymUpper, item.marketCap);
          }
        }

        for (const originalSym of neededSymbols) {
          const yfSym = mapToYahooSymbol(originalSym).toUpperCase();
          const cap = returnedSymbols.has(yfSym)
            ? returnedSymbols.get(yfSym)!
            : returnedSymbols.has(originalSym)
            ? returnedSymbols.get(originalSym)!
            : null;

          resMap.set(originalSym, cap);
          // Store in cache
          this.cache.set(originalSym, { marketCap: cap, timestamp: Date.now() });
        }

        return {
          isUnavailable: false,
          status: 200,
          resultsMap: resMap,
        };
      })();

      // Register in-flight promise for each symbol
      for (const s of neededSymbols) {
        this.inFlight.set(
          s,
          batchPromise.then((res) => {
            if (res.isUnavailable) return null;
            return res.resultsMap.get(s) ?? null;
          })
        );
      }

      try {
        const batchRes = await batchPromise;
        if (batchRes.isUnavailable) {
          return {
            caps,
            isUnavailable: true,
            error: batchRes.error,
          };
        }
        for (const [k, v] of batchRes.resultsMap.entries()) {
          caps.set(k, v);
        }
      } finally {
        for (const s of neededSymbols) {
          this.inFlight.delete(s);
        }
      }
    }

    if (inFlightPromises.length > 0) {
      const inFlightResults = await Promise.all(inFlightPromises);
      for (const res of inFlightResults) {
        caps.set(res.symbol, res.cap);
      }
    }

    return { caps, isUnavailable: false };
  }
}

export const yahooMarketCapService = new YahooMarketCapService();
