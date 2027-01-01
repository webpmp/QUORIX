export type QiNewsRelevance = 'direct' | 'related' | 'general';

export interface QiNewsItem {
  headline: string;
  publisher: string;
  publishedAt: string; // ISO UTC
  url: string;
  relevance: QiNewsRelevance;
}

export interface QiNewsPayload {
  type: 'news';
  query: string;
  ticker?: string;
  topic: string;
  fetchedAt: string; // ISO UTC
  provider: string;
  summary: {
    text: string;
    source: 'ai' | 'fallback';
  } | null;
  items: QiNewsItem[];
}

const MONTHS_UPPER = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTHS_TITLE = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatUpdatedStamp(isoUtc: string): string {
  const d = new Date(isoUtc);
  if (isNaN(d.getTime())) return 'UPDATED: LIVE';
  const mon = MONTHS_UPPER[d.getUTCMonth()];
  const day = d.getUTCDate();
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `UPDATED: ${mon} ${day}, ${hh}:${mm} UTC`;
}

export function formatExactUtc(isoUtc: string): string {
  const d = new Date(isoUtc);
  if (isNaN(d.getTime())) return '';
  const mon = MONTHS_TITLE[d.getUTCMonth()];
  const day = d.getUTCDate();
  const yyyy = d.getUTCFullYear();
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${mon} ${day}, ${yyyy} ${hh}:${mm} UTC`;
}

export function formatRelativeAge(
  publishedAtIso: string,
  nowMs: number = Date.now()
): { label: string; exactUtc: string } {
  const d = new Date(publishedAtIso);
  if (isNaN(d.getTime())) {
    return { label: 'LIVE', exactUtc: '' };
  }

  const exactUtc = formatExactUtc(publishedAtIso);
  const diffMs = Math.max(0, nowMs - d.getTime());
  const diffMins = Math.floor(diffMs / 60_000);

  if (diffMins < 60) {
    return { label: `${diffMins}m ago`, exactUtc };
  }

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) {
    return { label: `${diffHours}h ago`, exactUtc };
  }

  const nowDate = new Date(nowMs);
  const yesterdayStart = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate() - 1
  );
  const todayStart = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate()
  );

  if (d.getTime() >= yesterdayStart && d.getTime() < todayStart) {
    return { label: 'Yesterday', exactUtc };
  }

  const mon = MONTHS_TITLE[d.getUTCMonth()];
  const day = d.getUTCDate();
  return { label: `${mon} ${day}`, exactUtc };
}

export function dedupeNewsItems(items: QiNewsItem[]): QiNewsItem[] {
  const seenUrls = new Set<string>();
  const seenHeadlines = new Set<string>();
  const result: QiNewsItem[] = [];

  for (const item of items) {
    const normUrl = (item.url || '').trim();
    const normHeadline = (item.headline || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!normHeadline) continue;
    if (normUrl && seenUrls.has(normUrl)) continue;
    if (seenHeadlines.has(normHeadline)) continue;
    if (normUrl) seenUrls.add(normUrl);
    seenHeadlines.add(normHeadline);
    result.push(item);
  }

  return result;
}

export function buildDeterministicNewsSummary(
  items: QiNewsItem[],
  ticker?: string,
  topic?: string
): string {
  const total = items.length;
  if (total === 0) {
    return ticker
      ? `No recent stories found for ${ticker}.`
      : `No recent stories found for ${topic || 'this query'}.`;
  }

  if (!ticker) {
    return `${total} recent ${total === 1 ? 'story' : 'stories'} on ${topic || 'the market'}.`;
  }

  const directCount = items.filter((i) => i.relevance === 'direct').length;
  if (directCount === total) {
    return `${total} of ${total} ${total === 1 ? 'story is' : 'stories are'} directly about ${ticker}.`;
  }
  if (directCount === 0) {
    return `No stories directly about ${ticker}; showing related market news.`;
  }
  return `${directCount} of ${total} ${total === 1 ? 'story is' : 'stories are'} directly about ${ticker}; the rest are general market news.`;
}

export function groupAndSortNewsItems(
  items: QiNewsItem[],
  hasTicker: boolean
): Array<{ label?: string; items: QiNewsItem[] }> {
  const sortNewest = (arr: QiNewsItem[]) =>
    [...arr].sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

  if (!hasTicker) {
    const sorted = sortNewest(items);
    return sorted.length > 0 ? [{ items: sorted }] : [];
  }

  const direct = sortNewest(items.filter((i) => i.relevance === 'direct'));
  const other = sortNewest(items.filter((i) => i.relevance !== 'direct'));

  const groups: Array<{ label?: string; items: QiNewsItem[] }> = [];
  if (direct.length > 0) {
    groups.push({ label: 'DIRECTLY ABOUT', items: direct });
  }
  if (other.length > 0) {
    groups.push({ label: 'RELATED / GENERAL MARKET', items: other });
  }
  return groups;
}

const LEADING_COMMAND_VERB_RE =
  /^(?:search\s+the\s+web\s+for|search\s+for|look\s+up|find|summari[sz]e|summary\s+of|analy[sz]e|analysis\s+of|explain|describe|compare|outline|review|list|show\s+me|show|tell\s+me\s+about|tell\s+me|give\s+me|get\s+me|what\s+is|what\s+are|how\s+do|how\s+does|how\s+to|why\s+is|why\s+are|why\s+do|why\s+does)\s+/i;

const LEADING_FILLER_RE =
  /^(?:recent|latest|current|today['’]?s|todays|the|a|an|about|on|of|crude)\s+/i;

export function deriveQuerySubheader(query: string): string {
  let s = (query || '').trim().replace(/[?.!]+$/g, '').trim();
  if (!s) return '';

  // Repeatedly strip leading command verbs / question starters
  for (let i = 0; i < 3; i++) {
    const next = s.replace(LEADING_COMMAND_VERB_RE, '').trim();
    if (next === s) break;
    s = next;
  }

  // Repeatedly strip leading filler / time modifiers
  for (let i = 0; i < 3; i++) {
    const next = s.replace(LEADING_FILLER_RE, '').trim();
    if (next === s) break;
    s = next;
  }

  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}
