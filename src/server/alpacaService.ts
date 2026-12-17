import { redactSecrets } from './apiCredentials';

export interface AlpacaBar {
  t: string; // ISO timestamp
  o: number; // Open
  h: number; // High
  l: number; // Low
  c: number; // Close
  v: number; // Volume
  n?: number; // Trade count
  vw?: number; // Volume weighted average price
}

export interface AlpacaQuote {
  t: string;
  ax?: string; // Ask exchange
  ap: number; // Ask price
  as: number; // Ask size
  bx?: string; // Bid exchange
  bp: number; // Bid price
  bs: number; // Bid size
  c?: string[]; // Conditions
  z?: string; // Tape
}

export interface AlpacaTrade {
  t: string;
  x?: string; // Exchange
  p: number; // Price
  s: number; // Size
  c?: string[]; // Conditions
  i?: number; // Trade ID
  z?: string; // Tape
}

export interface AlpacaSnapshot {
  symbol: string;
  latestQuote?: AlpacaQuote;
  latestTrade?: AlpacaTrade;
  minuteBar?: AlpacaBar;
  dailyBar?: AlpacaBar;
  prevDailyBar?: AlpacaBar;
}

export interface AlpacaMoverItem {
  symbol: string;
  price: number;
  change: number;
  percent_change: number;
}

export interface AlpacaMoversResult {
  gainers: AlpacaMoverItem[];
  losers: AlpacaMoverItem[];
  last_updated: string;
  market_type: string;
}

export interface AlpacaActiveItem {
  symbol: string;
  volume: number;
  trade_count: number;
}

export interface AlpacaActivesResult {
  most_actives: AlpacaActiveItem[];
  last_updated: string;
}

export type AlpacaFeedClassification = 'IEX_ONLY' | 'CONSOLIDATED_SIP' | 'NONE';

export interface AlpacaFeedMetadata {
  feed: 'iex' | 'sip';
  volumeScope: AlpacaFeedClassification;
  isConsolidatedVolume: boolean;
  description: string;
}

export const ALPACA_FEED_METADATA: Record<
  | 'screener_movers'
  | 'screener_most_actives_volume'
  | 'screener_most_actives_trades'
  | 'basic_snapshot'
  | 'basic_quote'
  | 'basic_trade'
  | 'bars_iex'
  | 'bars_sip',
  AlpacaFeedMetadata
> = {
  screener_movers: {
    feed: 'sip',
    volumeScope: 'NONE',
    isConsolidatedVolume: false,
    description: 'Real-time market movers screener powered by consolidated SIP pricing; no volume measurement provided.',
  },
  screener_most_actives_volume: {
    feed: 'sip',
    volumeScope: 'CONSOLIDATED_SIP',
    isConsolidatedVolume: true,
    description: 'Real-time most active stocks screener ranked by consolidated SIP volume.',
  },
  screener_most_actives_trades: {
    feed: 'sip',
    volumeScope: 'NONE',
    isConsolidatedVolume: false,
    description: 'Real-time most active stocks screener ranked by trade count across consolidated SIP feed.',
  },
  basic_snapshot: {
    feed: 'iex',
    volumeScope: 'IEX_ONLY',
    isConsolidatedVolume: false,
    description: 'Real-time stock snapshot sourced from IEX only under Basic plan; not consolidated US market volume.',
  },
  basic_quote: {
    feed: 'iex',
    volumeScope: 'IEX_ONLY',
    isConsolidatedVolume: false,
    description: 'Latest quote sourced from IEX only under Basic plan.',
  },
  basic_trade: {
    feed: 'iex',
    volumeScope: 'IEX_ONLY',
    isConsolidatedVolume: false,
    description: 'Latest trade execution sourced from IEX only under Basic plan.',
  },
  bars_iex: {
    feed: 'iex',
    volumeScope: 'IEX_ONLY',
    isConsolidatedVolume: false,
    description: 'Historical bars sourced from IEX only; not consolidated US market volume.',
  },
  bars_sip: {
    feed: 'sip',
    volumeScope: 'CONSOLIDATED_SIP',
    isConsolidatedVolume: true,
    description: 'Historical bars queried via consolidated SIP feed (available for historical intervals where subscription permits).',
  },
};

export interface AlpacaProviderConfig {
  apiKey: string;
  apiSecret: string;
  dataUrl: string;
}

export interface AlpacaFetchResult<T> {
  success: boolean;
  data?: T;
  requestId: string | null;
  statusCode?: number;
  error?: string;
  isRateLimited?: boolean;
}

const DEFAULT_ALPACA_DATA_URL = 'https://data.alpaca.markets/v2';
const DEFAULT_TIMEOUT_MS = 8000;

export function normalizeAlpacaUrl(rawUrl: string): string {
  let cleaned = (rawUrl || '').trim();
  // Strip Markdown link formatting like [https://...](https://...) if accidentally passed
  const mdMatch = cleaned.match(/\[([^\]]+)\]\(([^)]+)\)/);
  if (mdMatch) {
    cleaned = mdMatch[2].trim();
  }
  if (cleaned.endsWith('/')) {
    cleaned = cleaned.slice(0, -1);
  }
  return cleaned || DEFAULT_ALPACA_DATA_URL;
}

export function getAlpacaConfig(): AlpacaProviderConfig {
  const apiKey = (process.env.ALPACA_API_KEY || '').trim();
  const apiSecret = (process.env.ALPACA_API_SECRET || '').trim();
  const dataUrl = normalizeAlpacaUrl(process.env.ALPACA_DATA_URL || DEFAULT_ALPACA_DATA_URL);
  return { apiKey, apiSecret, dataUrl };
}

export function isAlpacaConfigured(config: AlpacaProviderConfig = getAlpacaConfig()): boolean {
  return Boolean(config.apiKey && config.apiSecret);
}

/**
 * Executes an authenticated Alpaca Market Data request with timeout,
 * request ID capture, and sensitive credential redaction.
 */
export type AlpacaAdjustment = 'raw' | 'split' | 'dividend' | 'all';

export async function fetchAlpacaEndpoint<T>(
  endpointPath: string,
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options: {
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    maxRetries?: number;
  } = {}
): Promise<AlpacaFetchResult<T>> {
  const { apiKey, apiSecret, dataUrl } = config;

  if (!apiKey || !apiSecret) {
    return {
      success: false,
      requestId: null,
      error: 'Alpaca credentials not configured (ALPACA_API_KEY or ALPACA_API_SECRET missing).',
    };
  }

  // Support both /v2/ relative paths and full URLs or /v1beta1/ screener endpoints
  let url: string;
  if (endpointPath.startsWith('http://') || endpointPath.startsWith('https://')) {
    url = endpointPath;
  } else if (endpointPath.startsWith('/v1beta1/')) {
    const origin = new URL(dataUrl).origin;
    url = `${origin}${endpointPath}`;
  } else {
    const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
    url = `${dataUrl}${cleanPath}`;
  }

  const { timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch, maxRetries = 0 } = options;
  const secretsToRedact = [apiKey, apiSecret];

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        'APCA-API-KEY-ID': apiKey,
        'APCA-API-SECRET-KEY': secretKeyHeader(apiSecret),
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    const requestId = response.headers.get('x-request-id') || null;
    const statusCode = response.status;

    if (statusCode === 429) {
      if (attempt < maxRetries) {
        const retryAfterRaw = response.headers.get('retry-after');
        const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
        const delayMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(retryAfterSec * 1000, 30_000)
          : Math.min(1000 * Math.pow(2, attempt), 15_000);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      return {
        success: false,
        requestId,
        statusCode,
        isRateLimited: true,
        error: 'Alpaca rate limit exceeded (429 Too Many Requests).',
      };
    }

    let parsedBody: any = null;
    const rawText = await response.text();
    if (rawText) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        parsedBody = { raw: rawText.slice(0, 200) };
      }
    }

    if (!response.ok) {
      const serverMsg =
        parsedBody?.message ||
        parsedBody?.error ||
        (typeof parsedBody === 'string' ? parsedBody : `HTTP ${statusCode}`);
      const safeMsg = redactSecrets(String(serverMsg), {
        extraSecrets: secretsToRedact,
        maxLength: 240,
      });

      return {
        success: false,
        requestId,
        statusCode,
        error: `Alpaca request failed (${statusCode}): ${safeMsg}`,
      };
    }

    return {
      success: true,
      data: parsedBody as T,
      requestId,
      statusCode,
    };
  } catch (err: any) {
    const safeError = redactSecrets(err?.message || 'Network error', {
      extraSecrets: secretsToRedact,
      maxLength: 200,
    });

    const isTimeout = err?.name === 'TimeoutError' || safeError.toLowerCase().includes('timeout');
    return {
      success: false,
      requestId: null,
      error: isTimeout ? 'Alpaca request timed out.' : safeError,
    };
  }
  }
  return {
    success: false,
    requestId: null,
    isRateLimited: true,
    error: 'Alpaca rate limit exceeded after retries.',
  };
}

function secretKeyHeader(secret: string): string {
  return secret;
}

/**
 * Retrieves single stock snapshot from Alpaca (quote, trade, minute bar, daily bar, prev daily bar).
 */
export async function getAlpacaStockSnapshot(
  symbol: string,
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options?: { fetchImpl?: typeof fetch }
): Promise<AlpacaFetchResult<AlpacaSnapshot>> {
  const sym = encodeURIComponent(symbol.toUpperCase().trim());
  return fetchAlpacaEndpoint<AlpacaSnapshot>(`/stocks/${sym}/snapshot`, config, options);
}

/**
 * Retrieves multi-stock snapshots from Alpaca.
 */
export async function getAlpacaMultiSnapshots(
  symbols: string[],
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options?: { fetchImpl?: typeof fetch }
): Promise<AlpacaFetchResult<Record<string, AlpacaSnapshot>>> {
  if (symbols.length === 0) {
    return { success: true, data: {}, requestId: null };
  }
  const symList = symbols.map((s) => s.toUpperCase().trim()).join(',');
  return fetchAlpacaEndpoint<Record<string, AlpacaSnapshot>>(
    `/stocks/snapshots?symbols=${encodeURIComponent(symList)}`,
    config,
    options
  );
}

/**
 * Retrieves historical bars for a symbol from Alpaca.
 */
export async function getAlpacaHistoricalBars(
  symbol: string,
  params: {
    timeframe?: string;
    start?: string;
    end?: string;
    limit?: number;
    feed?: 'iex' | 'sip';
    adjustment?: AlpacaAdjustment;
  } = {},
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options?: { fetchImpl?: typeof fetch; maxRetries?: number }
): Promise<AlpacaFetchResult<{ bars: AlpacaBar[] | null; symbol: string; next_page_token: string | null }>> {
  const sym = encodeURIComponent(symbol.toUpperCase().trim());
  const queryParts: string[] = [];
  if (params.timeframe) queryParts.push(`timeframe=${encodeURIComponent(params.timeframe)}`);
  if (params.start) queryParts.push(`start=${encodeURIComponent(params.start)}`);
  if (params.end) queryParts.push(`end=${encodeURIComponent(params.end)}`);
  if (params.limit) queryParts.push(`limit=${params.limit}`);
  if (params.feed) queryParts.push(`feed=${encodeURIComponent(params.feed)}`);
  if (params.adjustment) queryParts.push(`adjustment=${encodeURIComponent(params.adjustment)}`);

  const qs = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
  return fetchAlpacaEndpoint(`/stocks/${sym}/bars${qs}`, config, options);
}

export interface AlpacaAsset {
  id: string;
  class: string;
  exchange: string;
  symbol: string;
  name: string;
  status: string;
  tradable: boolean;
}

/**
 * Retrieves active US equity assets from Alpaca Trading API.
 */
export async function getAlpacaActiveAssets(
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options?: { fetchImpl?: typeof fetch }
): Promise<AlpacaFetchResult<AlpacaAsset[]>> {
  const fetchFn = options?.fetchImpl ?? fetch;
  if (!config.apiKey || !config.apiSecret) {
    return { success: false, data: null, requestId: null, error: 'Alpaca credentials not configured' };
  }
  try {
    const res = await fetchFn('https://paper-api.alpaca.markets/v2/assets?status=active&asset_class=us_equity', {
      headers: {
        'APCA-API-KEY-ID': config.apiKey,
        'APCA-API-SECRET-KEY': config.apiSecret,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      return { success: false, data: null, requestId: null, error: `HTTP ${res.status}` };
    }
    const data = (await res.json()) as AlpacaAsset[];
    return { success: true, data, requestId: null };
  } catch (err: any) {
    return { success: false, data: null, requestId: null, error: err?.message || 'Asset fetch failed' };
  }
}

export interface AlpacaCalendarDay {
  date: string; // YYYY-MM-DD
  open: string; // HH:MM
  close: string; // HH:MM
  session_open?: string;
  session_close?: string;
}

/**
 * Retrieves official market calendar from Alpaca Trading API.
 */
export async function getAlpacaMarketCalendar(
  start: string,
  end: string,
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options?: { fetchImpl?: typeof fetch }
): Promise<AlpacaFetchResult<AlpacaCalendarDay[]>> {
  const fetchFn = options?.fetchImpl ?? fetch;
  if (!config.apiKey || !config.apiSecret) {
    return { success: false, data: null, requestId: null, error: 'Alpaca credentials not configured' };
  }
  try {
    const qs = `start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
    const res = await fetchFn(`https://paper-api.alpaca.markets/v2/calendar?${qs}`, {
      headers: {
        'APCA-API-KEY-ID': config.apiKey,
        'APCA-API-SECRET-KEY': secretKeyHeader(config.apiSecret),
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      return { success: false, data: null, requestId: null, error: `HTTP ${res.status}` };
    }
    const data = (await res.json()) as AlpacaCalendarDay[];
    return { success: true, data, requestId: null };
  } catch (err: any) {
    return { success: false, data: null, requestId: null, error: err?.message || 'Calendar fetch failed' };
  }
}

/**
 * Retrieves historical bars for multiple symbols in a single Alpaca request.
 */
export async function getAlpacaMultiHistoricalBars(
  symbols: string[],
  params: {
    timeframe?: string;
    start?: string;
    end?: string;
    limit?: number;
    feed?: 'iex' | 'sip';
    adjustment?: AlpacaAdjustment;
    page_token?: string;
  } = {},
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options?: { fetchImpl?: typeof fetch; maxRetries?: number }
): Promise<AlpacaFetchResult<{ bars: Record<string, AlpacaBar[]>; next_page_token: string | null }>> {
  if (symbols.length === 0) {
    return { success: true, data: { bars: {}, next_page_token: null }, requestId: null };
  }
  const symList = symbols.map((s) => s.toUpperCase().trim()).join(',');
  const queryParts: string[] = [`symbols=${encodeURIComponent(symList)}`];
  if (params.timeframe) queryParts.push(`timeframe=${encodeURIComponent(params.timeframe)}`);
  if (params.start) queryParts.push(`start=${encodeURIComponent(params.start)}`);
  if (params.end) queryParts.push(`end=${encodeURIComponent(params.end)}`);
  if (params.limit) queryParts.push(`limit=${params.limit}`);
  if (params.feed) queryParts.push(`feed=${encodeURIComponent(params.feed)}`);
  if (params.adjustment) queryParts.push(`adjustment=${encodeURIComponent(params.adjustment)}`);
  if (params.page_token) queryParts.push(`page_token=${encodeURIComponent(params.page_token)}`);

  return fetchAlpacaEndpoint(`/stocks/bars?${queryParts.join('&')}`, config, options);
}

/**
 * Retrieves latest stock quote from Alpaca (IEX only under Basic plan).
 */
export async function getAlpacaLatestQuote(
  symbol: string,
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options?: { fetchImpl?: typeof fetch }
): Promise<AlpacaFetchResult<{ quote: AlpacaQuote; symbol: string }>> {
  const sym = encodeURIComponent(symbol.toUpperCase().trim());
  return fetchAlpacaEndpoint<{ quote: AlpacaQuote; symbol: string }>(`/stocks/${sym}/quotes/latest`, config, options);
}

/**
 * Retrieves latest stock trade execution from Alpaca (IEX only under Basic plan).
 */
export async function getAlpacaLatestTrade(
  symbol: string,
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options?: { fetchImpl?: typeof fetch }
): Promise<AlpacaFetchResult<{ trade: AlpacaTrade; symbol: string }>> {
  const sym = encodeURIComponent(symbol.toUpperCase().trim());
  return fetchAlpacaEndpoint<{ trade: AlpacaTrade; symbol: string }>(`/stocks/${sym}/trades/latest`, config, options);
}

/**
 * Retrieves screener market movers (top gainers and losers).
 * Note: uses /v1beta1/screener/stocks/movers (powered by real-time consolidated SIP data).
 */
export async function getAlpacaMarketMovers(
  params: { top?: number } = {},
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options?: { fetchImpl?: typeof fetch }
): Promise<AlpacaFetchResult<AlpacaMoversResult>> {
  const top = params.top ? `?top=${params.top}` : '';
  return fetchAlpacaEndpoint<AlpacaMoversResult>(`/v1beta1/screener/stocks/movers${top}`, config, options);
}

/**
 * Queries screener most active stocks by volume or trades.
 * Note: uses /v1beta1/screener/stocks/most-actives.
 */
export async function getAlpacaMostActives(
  params: { by?: 'volume' | 'trades'; top?: number } = {},
  config: AlpacaProviderConfig = getAlpacaConfig(),
  options?: { fetchImpl?: typeof fetch }
): Promise<AlpacaFetchResult<AlpacaActivesResult>> {
  const parts: string[] = [];
  if (params.by) parts.push(`by=${encodeURIComponent(params.by)}`);
  if (params.top) parts.push(`top=${params.top}`);
  const qs = parts.length > 0 ? `?${parts.join('&')}` : '';
  return fetchAlpacaEndpoint<AlpacaActivesResult>(`/v1beta1/screener/stocks/most-actives${qs}`, config, options);
}
