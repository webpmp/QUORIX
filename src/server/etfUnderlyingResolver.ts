/**
 * ETF Underlying Stock Resolver
 *
 * Resolves single-stock underlying company tickers for leveraged ETFs
 * (e.g., SNXX -> SNDK, NVDL -> NVDA, TSLL -> TSLA) using verified Yahoo Finance
 * quote summary and equity search metadata.
 *
 * Rejects multi-asset, index, commodity, currency, and sector ETFs so they retain
 * normal behavior without false mappings.
 */

export interface EtfUnderlyingResolution {
  isEtf: boolean;
  etfSymbol: string;
  hasSingleStockUnderlying: boolean;
  underlyingSymbol: string | null;
  underlyingName: string | null;
  source: 'yahoo_quote_summary' | null;
}

const STOPWORDS = new Set([
  'DAILY', 'TARGET', 'SHARES', 'ETF', 'BULL', 'BEAR', 'LONG', 'SHORT',
  'THE', 'AND', 'PRICE', 'FINANCIAL', 'EACH', 'THIS', 'SUCH', 'INDEX',
  'AT', 'ITS', 'AN', 'A', 'ONE', 'TWO', 'STOCK', 'OF', 'FUND', 'IN', 'TO'
]);

/**
 * Extracts a candidate underlying equity ticker symbol from ETF name or business summary.
 */
export function extractUnderlyingCandidate(
  longName: string,
  shortName: string,
  summary: string
): string | null {
  const combinedName = `${longName || ''} ${shortName || ''}`;

  // Name patterns:
  // "Tradr 2X Long SNDK Daily ETF"
  // "GraniteShares 2x Long NVDA Daily ETF"
  // "Direxion Daily TSLA Bull 2X Shares"
  // "Defiance Daily Target 2X Long MSTR ETF"
  const namePatterns = [
    /(?:Long|Short|Bull|Bear|Target)\s+(?:[0-9]+[X%]?\s+)?([A-Z]{1,5})\s+(?:Daily|Target|Shares|ETF)/i,
    /(?:[0-9]+[X%]\s+(?:Long|Short|Bull|Bear))\s+([A-Z]{1,5})\b/i,
    /\b([A-Z]{1,5})\s+(?:Bull|Bear)\s+[0-9]+[X%]?/i,
  ];

  for (const pat of namePatterns) {
    const m = combinedName.match(pat);
    if (m && m[1]) {
      const candidate = m[1].toUpperCase();
      if (!STOPWORDS.has(candidate)) {
        return candidate;
      }
    }
  }

  // Summary patterns:
  // "exposure to the price performance of NVDA"
  // "two times leveraged exposure to the daily performance of SNDK"
  // "invests in MSFT that is equal"
  // "securities of TSLA and financial instruments"
  if (summary) {
    const sumPatterns = [
      /exposure to(?: the)?(?: daily)?(?: price)? performance of ([A-Z]{1,5})\b/i,
      /(?:(?:price\s+)?performance of|securities of|invests in|exposure to)\s+(?:the\s+)?(?:common stock of\s+)?([A-Z]{1,5})\b/i,
      /share price of\s+(?:the\s+)?([A-Z]{1,5})\b/i,
    ];

    for (const pat of sumPatterns) {
      const m = summary.match(pat);
      if (m && m[1]) {
        const candidate = m[1].toUpperCase();
        if (!STOPWORDS.has(candidate)) {
          return candidate;
        }
      }
    }
  }

  return null;
}

// In-memory cache for resolved underlying tickers (24 hours TTL)
interface CacheEntry {
  timestamp: number;
  data: EtfUnderlyingResolution;
}

const etfUnderlyingCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export async function resolveEtfUnderlying(
  symbol: string,
  fetchQuoteSummaryFn: (sym: string) => Promise<any | null>,
  fetchSearchFn: (q: string) => Promise<any | null>,
  force = false
): Promise<EtfUnderlyingResolution> {
  const normSymbol = (symbol || '').trim().toUpperCase();
  if (!normSymbol) {
    return {
      isEtf: false,
      etfSymbol: '',
      hasSingleStockUnderlying: false,
      underlyingSymbol: null,
      underlyingName: null,
      source: null,
    };
  }

  const now = Date.now();
  const cached = etfUnderlyingCache.get(normSymbol);
  if (!force && cached && now - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const summaryData = await fetchQuoteSummaryFn(normSymbol);
    const quoteTypeObj = summaryData?.quoteType;
    const isEtf = quoteTypeObj?.quoteType === 'ETF';

    if (!isEtf) {
      const result: EtfUnderlyingResolution = {
        isEtf: false,
        etfSymbol: normSymbol,
        hasSingleStockUnderlying: false,
        underlyingSymbol: null,
        underlyingName: null,
        source: null,
      };
      etfUnderlyingCache.set(normSymbol, { timestamp: now, data: result });
      return result;
    }

    const longName = quoteTypeObj?.longName || '';
    const shortName = quoteTypeObj?.shortName || '';
    const summary = summaryData?.summaryProfile?.longBusinessSummary || '';

    const candidate = extractUnderlyingCandidate(longName, shortName, summary);
    if (!candidate || candidate === normSymbol) {
      const result: EtfUnderlyingResolution = {
        isEtf: true,
        etfSymbol: normSymbol,
        hasSingleStockUnderlying: false,
        underlyingSymbol: null,
        underlyingName: null,
        source: null,
      };
      etfUnderlyingCache.set(normSymbol, { timestamp: now, data: result });
      return result;
    }

    // Verify candidate through Yahoo search: candidate must be an active EQUITY
    const searchData = await fetchSearchFn(candidate);
    const quotes = Array.isArray(searchData?.quotes) ? searchData.quotes : [];
    const verifiedEquity = quotes.find(
      (q: any) =>
        String(q?.symbol || '').toUpperCase() === candidate &&
        String(q?.quoteType || '').toUpperCase() === 'EQUITY'
    );

    if (!verifiedEquity) {
      const result: EtfUnderlyingResolution = {
        isEtf: true,
        etfSymbol: normSymbol,
        hasSingleStockUnderlying: false,
        underlyingSymbol: null,
        underlyingName: null,
        source: null,
      };
      etfUnderlyingCache.set(normSymbol, { timestamp: now, data: result });
      return result;
    }

    const underlyingName =
      verifiedEquity.shortname || verifiedEquity.longname || candidate;

    const result: EtfUnderlyingResolution = {
      isEtf: true,
      etfSymbol: normSymbol,
      hasSingleStockUnderlying: true,
      underlyingSymbol: candidate,
      underlyingName,
      source: 'yahoo_quote_summary',
    };
    etfUnderlyingCache.set(normSymbol, { timestamp: now, data: result });
    return result;
  } catch (err) {
    console.warn(`[resolveEtfUnderlying] Failed to resolve ETF underlying for ${normSymbol}:`, err);
    return {
      isEtf: false,
      etfSymbol: normSymbol,
      hasSingleStockUnderlying: false,
      underlyingSymbol: null,
      underlyingName: null,
      source: null,
    };
  }
}
