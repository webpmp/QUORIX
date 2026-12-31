import type { MarketSessionSnapshot } from './marketSessionSnapshot';

export interface MultiSourceHeadline {
  title: string;
  publisher: string;
  publishedAt: string;
  url: string;
  sourceProvider: 'Alpaca' | 'NewsAPI' | 'NewsData' | 'Yahoo Finance';
  relatedTickers?: string[];
}

export interface MultiSourceNewsResult {
  queryUsed: string | null;
  topicRequested: string | null;
  topicEmptyNote: string | null;
  items: MultiSourceHeadline[];
  providersUsed: string[];
  fetchedAt: string;
}

export interface MultiSourceNewsDeps {
  fetchAlpaca?: (symbols: string[]) => Promise<any[]>;
  alpacaSymbols?: string[];
  fetchYahoo: (query: string, quotesCount: number, newsCount: number) => Promise<{ news: any[] }>;
  fetchNewsApi?: (query?: string) => Promise<any[]>;
  fetchNewsData?: (query?: string) => Promise<any[]>;
  nowMs?: number;
}

/**
 * Returns true if the ISO timestamp falls on the same UTC calendar day as `nowMs`.
 */
export function isFromToday(isoDate: string | undefined, nowMs = Date.now()): boolean {
  if (!isoDate) return false;
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return false;
  const d = new Date(ts);
  const n = new Date(nowMs);
  return (
    d.getUTCFullYear() === n.getUTCFullYear() &&
    d.getUTCMonth() === n.getUTCMonth() &&
    d.getUTCDate() === n.getUTCDate()
  );
}

const TITLE_STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'to', 'in', 'for', 'on', 'with', 'at', 'by', 'from', 'as', 'is', 'are',
  'was', 'were', 'be', 'been', 'it', 'its', 'and', 'or', 'but', 'that', 'this', 'how', 'what',
  'why', 'says', 'say', 'said', 'over', 'after', 'amid', 'into', 'new', 'more', 'about', 'up', 'down',
  'stock', 'stocks', 'share', 'shares', 'market', 'markets', 'today', 'wall', 'street', 'report',
  'reports', 'news', 'live', 'update', 'updates', 'here', 'could', 'will', 'may',
]);

function contentTokens(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !TITLE_STOPWORDS.has(w));
  return new Set(words);
}

function isNearDuplicate(a: string, b: string): boolean {
  const normA = a.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const normB = b.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  const setA = contentTokens(normA);
  const setB = contentTokens(normB);
  if (setA.size === 0 || setB.size === 0) return false;
  let intersect = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersect += 1;
  }
  const union = setA.size + setB.size - intersect;
  return union > 0 && intersect / union >= 0.6;
}

/**
 * Returns true if the headline mentions at least one meaningful topic token
 * (handles simple singular/plural like tariff/tariffs).
 */
export function headlineMatchesTopic(title: string, topic: string): boolean {
  const t = (topic || '').trim().toLowerCase();
  if (!t) return true;
  const lowerTitle = (title || '').toLowerCase();
  const tokens = t
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !TITLE_STOPWORDS.has(w));
  if (tokens.length === 0) return true;
  return tokens.some((tok) => {
    const stem = tok.length > 4 && tok.endsWith('s') ? tok.slice(0, -1) : tok;
    return lowerTitle.includes(stem);
  });
}

const NOISE_HEADLINE_RE =
  /\b(year\s+in\s+review|best\s+stocks\s+to\s+buy|worst\s+stocks\s+of|top\s+\d+\s+stocks|stocks?\s+to\s+watch\s+in\s+20\d{2}|retirement|celebrity|kardashian|swift|hollywood|nfl|nba|asx:|lse:|tsx:|nse:|bse:|hkex:|jpx:)\b/i;

export function isUsMarketFinanceNoise(title: string): boolean {
  return NOISE_HEADLINE_RE.test(title || '');
}

function normalizeAlpacaItem(item: any, fallbackIso: string): MultiSourceHeadline | null {
  const title = (item?.headline || item?.title || '').trim();
  if (!title) return null;
  return {
    title,
    publisher: item?.source || 'Alpaca',
    publishedAt: item?.created_at || item?.updated_at || fallbackIso,
    url: item?.url || '',
    sourceProvider: 'Alpaca',
    relatedTickers: Array.isArray(item?.symbols) ? item.symbols : undefined,
  };
}

/**
 * Deduplicates by normalized headline and near-duplicate token similarity,
 * filters noise, and sorts today's stories first, then by recency.
 */
export function rankAndDedupeHeadlines(
  raw: MultiSourceHeadline[],
  nowMs = Date.now(),
  limit = 10,
  topicFilter?: string
): MultiSourceHeadline[] {
  const deduped: MultiSourceHeadline[] = [];
  for (const item of raw) {
    const title = (item.title || '').trim();
    if (!title) continue;
    if (isUsMarketFinanceNoise(title)) continue;
    if (topicFilter && !headlineMatchesTopic(title, topicFilter)) continue;
    if (deduped.some((existing) => isNearDuplicate(existing.title, title))) continue;
    deduped.push({ ...item, title });
  }
  deduped.sort((a, b) => {
    const aToday = isFromToday(a.publishedAt, nowMs) ? 1 : 0;
    const bToday = isFromToday(b.publishedAt, nowMs) ? 1 : 0;
    if (aToday !== bToday) return bToday - aToday;
    const ta = Date.parse(a.publishedAt) || 0;
    const tb = Date.parse(b.publishedAt) || 0;
    return tb - ta;
  });
  return deduped.slice(0, limit);
}

function normalizeYahooItem(item: any, fallbackIso: string): MultiSourceHeadline | null {
  const title = (item?.title || '').trim();
  if (!title) return null;
  const publishedAt = item?.providerPublishTime
    ? new Date(item.providerPublishTime * 1000).toISOString()
    : fallbackIso;
  return {
    title,
    publisher: item?.publisher || 'Yahoo Finance',
    publishedAt,
    url: item?.link || '',
    sourceProvider: 'Yahoo Finance',
    relatedTickers: Array.isArray(item?.relatedTickers) ? item.relatedTickers : undefined,
  };
}

function normalizeNewsApiItem(item: any, fallbackIso: string): MultiSourceHeadline | null {
  const title = (item?.title || item?.headline || '').trim();
  if (!title) return null;
  return {
    title,
    publisher: item?.source?.name || item?.source || item?.publisher || 'NewsAPI',
    publishedAt: item?.publishedAt || item?.timestamp || fallbackIso,
    url: item?.url || '',
    sourceProvider: 'NewsAPI',
  };
}

function normalizeNewsDataItem(item: any, fallbackIso: string): MultiSourceHeadline | null {
  const title = (item?.title || item?.headline || '').trim();
  if (!title) return null;
  return {
    title,
    publisher: item?.source_name || item?.source_id || item?.source || item?.publisher || 'NewsData',
    publishedAt: item?.pubDate || item?.publishedAt || item?.timestamp || fallbackIso,
    url: item?.link || item?.url || '',
    sourceProvider: 'NewsData',
  };
}

/**
 * Fetches headlines from all available providers (NewsAPI, NewsData, Yahoo Finance),
 * preferring today's stories. If a specific topic search returns nothing, emits a
 * `topicEmptyNote` and falls back to general market headlines.
 */
export async function fetchMultiSourceHeadlines(
  topic: string | undefined,
  deps: MultiSourceNewsDeps,
  limit = 10
): Promise<MultiSourceNewsResult> {
  const nowMs = deps.nowMs ?? Date.now();
  const fetchedAt = new Date(nowMs).toISOString();
  const providersUsed = new Set<string>();

  const runForQuery = async (query: string | undefined): Promise<MultiSourceHeadline[]> => {
    // 1. Primary source: Alpaca news API (SPY, QQQ, DIA for market; ticker for stock)
    if (deps.fetchAlpaca) {
      try {
        const syms =
          deps.alpacaSymbols && deps.alpacaSymbols.length > 0
            ? deps.alpacaSymbols
            : ['SPY', 'QQQ', 'DIA'];
        const alpacaRaw = await deps.fetchAlpaca(syms);
        const alpacaItems = (alpacaRaw || [])
          .map((n) => normalizeAlpacaItem(n, fetchedAt))
          .filter((x): x is MultiSourceHeadline => x !== null);
        const ranked = rankAndDedupeHeadlines(alpacaItems, nowMs, limit, query);
        if (ranked.length > 0) {
          providersUsed.add('Alpaca');
          return ranked;
        }
      } catch {
        // Fall through to secondary providers
      }
    }

    // 2. Fallback: Yahoo Finance, NewsAPI, NewsData (filtered to US-market finance stories)
    const yahooQuery = query || 'stock market';
    const tasks: Array<Promise<MultiSourceHeadline[]>> = [
      deps
        .fetchYahoo(yahooQuery, 3, 8)
        .then((res) => {
          const items = (res?.news || [])
            .map((n) => normalizeYahooItem(n, fetchedAt))
            .filter((x): x is MultiSourceHeadline => x !== null);
          if (items.length > 0) providersUsed.add('Yahoo Finance');
          return items;
        })
        .catch(() => []),
    ];

    if (deps.fetchNewsApi) {
      tasks.push(
        deps
          .fetchNewsApi(query)
          .then((res) => {
            const items = (res || [])
              .map((n) => normalizeNewsApiItem(n, fetchedAt))
              .filter((x): x is MultiSourceHeadline => x !== null);
            if (items.length > 0) providersUsed.add('NewsAPI');
            return items;
          })
          .catch(() => [])
      );
    }

    if (deps.fetchNewsData) {
      tasks.push(
        deps
          .fetchNewsData(query)
          .then((res) => {
            const items = (res || [])
              .map((n) => normalizeNewsDataItem(n, fetchedAt))
              .filter((x): x is MultiSourceHeadline => x !== null);
            if (items.length > 0) providersUsed.add('NewsData');
            return items;
          })
          .catch(() => [])
      );
    }

    const results = await Promise.all(tasks);
    return rankAndDedupeHeadlines(results.flat(), nowMs, limit, query);
  };

  let items = await runForQuery(topic);
  let topicEmptyNote: string | null = null;
  let queryUsed: string | null = topic ?? null;

  if (topic && items.length === 0) {
    topicEmptyNote = `No live headlines matched "${topic}"; showing general market headlines instead.`;
    queryUsed = null;
    items = await runForQuery(undefined);
  }

  return {
    queryUsed,
    topicRequested: topic ?? null,
    topicEmptyNote,
    items,
    providersUsed: Array.from(providersUsed),
    fetchedAt,
  };
}

/**
 * Checks if the user's premise (e.g. "why is the market down?") contradicts
 * the actual S&P 500 move in the snapshot.
 */
export function detectMarketPremiseCorrection(
  command: string,
  sp500ChangePct: number | undefined
): string | null {
  if (typeof sp500ChangePct !== 'number' || !Number.isFinite(sp500ChangePct)) return null;
  const asksDown = /\b(down|fall(?:ing)?|drop(?:ping)?|sell[- ]?off|red|negative|lower)\b/i.test(command);
  const asksUp = /\b(up|rally(?:ing)?|ris(?:e|ing)|green|positive|higher|surge|surging)\b/i.test(command);
  if (asksDown && sp500ChangePct > 0.05) {
    return `Note: The market is actually **up** (${sp500ChangePct > 0 ? '+' : ''}${sp500ChangePct.toFixed(2)}% on the S&P 500), not down.`;
  }
  if (asksUp && sp500ChangePct < -0.05) {
    return `Note: The market is actually **down** (${sp500ChangePct.toFixed(2)}% on the S&P 500), not up.`;
  }
  return null;
}

/**
 * Formats a deterministic market + sectors + headlines summary when no LLM is available.
 */
export function formatMarketNewsFallback(params: {
  command: string;
  snapshot?: MarketSessionSnapshot | null;
  headlines: MultiSourceNewsResult;
}): string {
  const { command, snapshot, headlines } = params;
  const lines: string[] = [];

  if (snapshot) {
    const sp = snapshot.indexes.find((i) => i.symbol === '^GSPC');
    const correction = detectMarketPremiseCorrection(command, sp?.changePercent);
    if (correction) {
      lines.push(correction, '');
    }

    const asOfLabel = sp?.quoteTimeEt || snapshot.session?.asOfEt || snapshot.session?.sessionDate || headlines.fetchedAt;
    const closedTag = snapshot.session?.state && snapshot.session.state !== 'REGULAR' ? ' (market closed)' : '';
    lines.push(`**Market Snapshot** — as of ${asOfLabel}${closedTag}`);
    for (const idx of snapshot.indexes) {
      const sign = idx.changePercent >= 0 ? '+' : '';
      lines.push(`- ${idx.label}: ${idx.price.toFixed(2)} (${sign}${idx.changePercent.toFixed(2)}%)`);
    }
    if (snapshot.sectors && snapshot.sectors.length > 0) {
      const available = snapshot.sectors
        .filter((s) => s.available && typeof s.changePercent === 'number')
        .sort((a, b) => (a.changePercent ?? 0) - (b.changePercent ?? 0));
      if (available.length > 0) {
        lines.push('', '**Sectors (weakest to strongest)**');
        for (const s of available) {
          const pct = s.changePercent ?? 0;
          const sign = pct >= 0 ? '+' : '';
          lines.push(`- ${s.label} (${s.symbol}): ${sign}${pct.toFixed(2)}%`);
        }
      }
    }
    lines.push('');
  }

  if (headlines.topicEmptyNote) {
    lines.push(`*${headlines.topicEmptyNote}*`, '');
  }

  lines.push(`**Headlines**${headlines.providersUsed.length ? ` (${headlines.providersUsed.join(', ')})` : ''}`);
  if (headlines.items.length === 0) {
    lines.push('- No live headlines available right now.');
  } else {
    for (const item of headlines.items) {
      const stamp = item.publishedAt ? item.publishedAt.slice(0, 16).replace('T', ' ') + ' UTC' : 'LIVE';
      lines.push(`- [${item.publisher}] ${item.title} (${stamp})`);
    }
  }
  return lines.join('\n');
}

/**
 * Formats ONLY the worst 3-5 sectors with an "as of" stamp (no full dashboard).
 */
export function formatWorstSectorsAnswer(
  snapshot: MarketSessionSnapshot,
  limit = 5
): string {
  const available = (snapshot.sectors || [])
    .filter((s) => s.available && typeof s.changePercent === 'number')
    .sort((a, b) => (a.changePercent ?? 0) - (b.changePercent ?? 0))
    .slice(0, Math.max(3, Math.min(5, limit)));

  const sp = snapshot.indexes.find((i) => i.symbol === '^GSPC');
  const asOfLabel = sp?.quoteTimeEt || snapshot.session?.asOfEt || snapshot.session?.sessionDate || snapshot.retrievedAt;
  const closedTag = snapshot.session?.state && snapshot.session.state !== 'REGULAR' ? ' (market closed)' : '';

  if (available.length === 0) {
    return `Sector performance data is unavailable right now (as of ${asOfLabel}${closedTag}).`;
  }

  const lines = [`**Worst-performing sectors** — as of ${asOfLabel}${closedTag}`];
  for (const s of available) {
    const pct = s.changePercent ?? 0;
    const sign = pct >= 0 ? '+' : '';
    lines.push(`- **${s.label}** (${s.symbol}): ${sign}${pct.toFixed(2)}%`);
  }
  return lines.join('\n');
}
