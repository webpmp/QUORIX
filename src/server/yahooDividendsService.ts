import type {
  CompanyDividendsResponse,
  DividendAnnualItem,
  DividendEventItem,
} from '../types';

const YAHOO_CHART_BASE = 'https://query1.finance.yahoo.com/v8/finance/chart';
const DIVIDENDS_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_CACHE_ENTRIES = 250;

interface CacheEntry {
  expiresAt: number;
  value: CompanyDividendsResponse;
}

const cache = new Map<string, CacheEntry>();

export function clearYahooDividendsCache(): void {
  cache.clear();
}

export function normalizeTicker(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '');
}

/**
 * Pure aggregation helper: deduplicates events, drops potentially partial first
 * calendar year of a rolling 10-year window, fills intervening zero-payment
 * years, and calculates YoY growth with all required special-case rules.
 */
export function buildAnnualDividendsSeries(
  rawEvents: DividendEventItem[],
  nowMs: number = Date.now(),
  windowStartYear?: number
): { events: DividendEventItem[]; annual: DividendAnnualItem[] } {
  const nowDate = new Date(nowMs);
  const currentYear = nowDate.getUTCFullYear();

  // Deduplicate by (exDate, rounded amount)
  const seen = new Set<string>();
  const deduped: DividendEventItem[] = [];
  for (const ev of rawEvents) {
    if (!ev || typeof ev.exDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ev.exDate)) continue;
    if (typeof ev.amount !== 'number' || !Number.isFinite(ev.amount) || ev.amount < 0) continue;
    const key = `${ev.exDate}:${ev.amount.toFixed(6)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push({ exDate: ev.exDate, amount: ev.amount });
  }
  deduped.sort((a, b) => a.exDate.localeCompare(b.exDate));

  if (deduped.length === 0) {
    return { events: [], annual: [] };
  }

  // Determine rolling 10-year window cutoff: if a calendar year started before
  // the 10-year boundary (i.e. Jan 1 was outside the window), drop that year.
  const cutoffDate = new Date(nowMs);
  cutoffDate.setUTCFullYear(cutoffDate.getUTCFullYear() - 10);
  const isPartialFirstYear =
    windowStartYear !== undefined
      ? windowStartYear
      : cutoffDate.getUTCMonth() !== 0 || cutoffDate.getUTCDate() !== 1
        ? cutoffDate.getUTCFullYear()
        : -1;

  const filteredEvents = deduped.filter((ev) => {
    const y = Number(ev.exDate.slice(0, 4));
    return y !== isPartialFirstYear;
  });

  if (filteredEvents.length === 0) {
    return { events: [], annual: [] };
  }

  const byYear = new Map<number, { dps: number; count: number }>();
  let firstYear = Infinity;
  for (const ev of filteredEvents) {
    const y = Number(ev.exDate.slice(0, 4));
    if (y > currentYear) continue;
    if (y < firstYear) firstYear = y;
    const cur = byYear.get(y) || { dps: 0, count: 0 };
    cur.dps += ev.amount;
    cur.count += 1;
    byYear.set(y, cur);
  }

  if (!Number.isFinite(firstYear)) {
    return { events: filteredEvents, annual: [] };
  }

  const annual: DividendAnnualItem[] = [];
  for (let y = firstYear; y <= currentYear; y++) {
    const entry = byYear.get(y) || { dps: 0, count: 0 };
    const dps = Number(entry.dps.toFixed(6));
    const isCurrentYear = y === currentYear;
    const prev = annual.length > 0 ? annual[annual.length - 1] : null;
    const isSuspended = !isCurrentYear && dps === 0 && prev !== null && prev.dps > 0;

    let yoyGrowthPct: number | null = null;
    let yoyLabel = 'n/a';

    if (isCurrentYear) {
      yoyGrowthPct = null;
      yoyLabel = 'YTD';
    } else if (isSuspended) {
      yoyGrowthPct = null;
      yoyLabel = 'Suspended';
    } else if (prev === null || prev.dps <= 0) {
      yoyGrowthPct = null;
      yoyLabel = 'n/a';
    } else {
      yoyGrowthPct = ((dps / prev.dps) - 1) * 100;
      const sign = yoyGrowthPct >= 0 ? '+' : '';
      yoyLabel = `${sign}${yoyGrowthPct.toFixed(1)}%`;
    }

    annual.push({
      year: y,
      label: isCurrentYear ? `${y} YTD` : String(y),
      dps,
      paymentCount: entry.count,
      yoyGrowthPct,
      yoyLabel,
      isCurrentYear,
      isSuspended,
    });
  }

  return { events: filteredEvents, annual };
}

export interface FetchYahooDividendsOptions {
  force?: boolean;
  nowMs?: number;
  fetchImpl?: typeof fetch;
}

export async function fetchYahooDividends(
  symbolInput: string,
  options: FetchYahooDividendsOptions = {}
): Promise<CompanyDividendsResponse> {
  const ticker = normalizeTicker(symbolInput);
  if (!ticker) {
    return {
      success: false,
      symbol: '',
      status: 'error',
      provider: 'yahoo',
      annual: [],
      events: [],
      error: 'Valid ticker symbol is required.',
    };
  }

  const nowMs = options.nowMs ?? Date.now();
  const cacheKey = `fnd:dps:${ticker}`;
  if (!options.force) {
    const hit = cache.get(cacheKey);
    if (hit && nowMs < hit.expiresAt) {
      return hit.value;
    }
    if (hit) cache.delete(cacheKey);
  }

  const doFetch = options.fetchImpl ?? fetch;
  const url = `${YAHOO_CHART_BASE}/${encodeURIComponent(ticker)}?range=10y&interval=1mo&events=div`;

  let res: Response;
  try {
    res = await doFetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err: any) {
    return {
      success: false,
      symbol: ticker,
      status: 'error',
      provider: 'yahoo',
      annual: [],
      events: [],
      error: err?.name === 'TimeoutError'
        ? 'Yahoo Finance dividend request timed out.'
        : 'Unable to reach Yahoo Finance for dividend history.',
    };
  }

  if (!res.ok) {
    return {
      success: false,
      symbol: ticker,
      status: 'error',
      provider: 'yahoo',
      annual: [],
      events: [],
      error: `Yahoo Finance returned HTTP ${res.status}.`,
    };
  }

  let json: any;
  try {
    json = await res.json();
  } catch {
    return {
      success: false,
      symbol: ticker,
      status: 'error',
      provider: 'yahoo',
      annual: [],
      events: [],
      error: 'Malformed JSON received from Yahoo Finance.',
    };
  }

  const result = json?.chart?.result?.[0];
  if (!result || typeof result !== 'object') {
    return {
      success: false,
      symbol: ticker,
      status: 'error',
      provider: 'yahoo',
      annual: [],
      events: [],
      error: 'Malformed Yahoo Finance dividend response structure.',
    };
  }

  const currency = typeof result?.meta?.currency === 'string' ? result.meta.currency : 'USD';
  const rawDivObj = result?.events?.dividends;
  const rawEvents: DividendEventItem[] = [];

  if (rawDivObj && typeof rawDivObj === 'object') {
    for (const val of Object.values(rawDivObj)) {
      const entry = val as any;
      if (typeof entry?.date !== 'number' || typeof entry?.amount !== 'number') continue;
      if (!Number.isFinite(entry.date) || !Number.isFinite(entry.amount)) continue;
      const exDate = new Date(entry.date * 1000).toISOString().slice(0, 10);
      rawEvents.push({ exDate, amount: entry.amount });
    }
  }

  const { events, annual } = buildAnnualDividendsSeries(rawEvents, nowMs);
  const status: 'ok' | 'empty' = annual.length > 0 ? 'ok' : 'empty';

  const payload: CompanyDividendsResponse = {
    success: true,
    symbol: ticker,
    currency,
    status,
    provider: 'yahoo',
    annual,
    events,
  };

  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(cacheKey, { expiresAt: nowMs + DIVIDENDS_CACHE_TTL_MS, value: payload });
  return payload;
}
