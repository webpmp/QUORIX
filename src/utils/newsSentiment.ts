import type { NewsItem } from '../types';

export type MarketSentimentLabel = 'BULLISH' | 'NEUTRAL' | 'BEARISH' | 'UNAVAILABLE';
export type HeadlineSentiment = 'positive' | 'negative' | 'neutral';

export interface SectorPullQuote {
  articleId?: string;
  text: string;
  isHeadlineOnly: boolean;
  source: string;
  time: string;
  publishedAt?: string;
  url?: string;
}

export type SentimentConfidence = 'HIGH' | 'LIMITED' | 'INSUFFICIENT';

export interface SectorSentimentIndicator {
  name: string;
  sentiment: 'BULLISH' | 'NEUTRAL' | 'BEARISH';
  score: number; // 0-100
  articleCount: number;
  timeframeLabel: string;
  headlinePoints: HeadlineSentimentPoint[];
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  confidence: SentimentConfidence;
  pullQuote: SectorPullQuote | null;
}

export interface HeadlineSentimentPoint {
  id: string;
  title: string;
  sentiment: HeadlineSentiment;
  rawScore: number;
}

export interface DailyMarketSentimentResult {
  overall: MarketSentimentLabel;
  score: number; // 0-100 (50 = neutral)
  narrativeHeadline: string;
  explanation: string;
  timeframeLabel: string;
  sectors: SectorSentimentIndicator[];
  headlinePoints: HeadlineSentimentPoint[];
  analyzedCount: number;
  uniqueClusterCount: number;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  isInsufficientData: boolean;
}

const POSITIVE_TERMS: ReadonlyMap<string, number> = new Map([
  ['surge', 2.0], ['surges', 2.0], ['surged', 2.0],
  ['rally', 1.8], ['rallies', 1.8], ['rallied', 1.8],
  ['soar', 2.0], ['soars', 2.0], ['soared', 2.0],
  ['jump', 1.6], ['jumps', 1.6], ['jumped', 1.6],
  ['gain', 1.4], ['gains', 1.4], ['gained', 1.4],
  ['beat', 1.8], ['beats', 1.8], ['beating', 1.6],
  ['outperform', 1.7], ['outperforms', 1.7], ['outperformed', 1.7],
  ['upgrade', 1.8], ['upgrades', 1.8], ['upgraded', 1.8],
  ['record', 1.4], ['breakthrough', 1.7], ['boom', 1.7],
  ['bullish', 1.9], ['optimism', 1.5], ['optimistic', 1.5],
  ['growth', 1.3], ['expand', 1.3], ['expansion', 1.4],
  ['profit', 1.4], ['profits', 1.4], ['profitable', 1.4],
  ['strong', 1.3], ['stronger', 1.4], ['strength', 1.3],
  ['boost', 1.5], ['boosts', 1.5], ['boosted', 1.5],
  ['rebound', 1.6], ['rebounds', 1.6], ['recovery', 1.5],
  ['approve', 1.6], ['approved', 1.6], ['approval', 1.6],
  ['raise', 1.3], ['raises', 1.3], ['raised', 1.3],
  ['upside', 1.5], ['accelerat', 1.4], ['momentum', 1.2],
  ['easing', 1.3], ['dovish', 1.4], ['stimulus', 1.4],
]);

const NEGATIVE_TERMS: ReadonlyMap<string, number> = new Map([
  ['plunge', 2.1], ['plunges', 2.1], ['plunged', 2.1],
  ['crash', 2.2], ['crashes', 2.2], ['crashed', 2.2],
  ['tumble', 1.9], ['tumbles', 1.9], ['tumbled', 1.9],
  ['slump', 1.8], ['slumps', 1.8], ['slumped', 1.8],
  ['drop', 1.5], ['drops', 1.5], ['dropped', 1.5],
  ['fall', 1.4], ['falls', 1.4], ['fell', 1.4],
  ['decline', 1.5], ['declines', 1.5], ['declined', 1.5],
  ['miss', 1.8], ['misses', 1.8], ['missed', 1.8],
  ['downgrade', 1.9], ['downgrades', 1.9], ['downgraded', 1.9],
  ['bearish', 1.9], ['selloff', 2.0], ['sell-off', 2.0],
  ['loss', 1.6], ['losses', 1.6], ['losing', 1.5],
  ['weak', 1.5], ['weaker', 1.5], ['weakness', 1.5],
  ['layoff', 1.8], ['layoffs', 1.8], ['cuts', 1.3],
  ['recession', 2.0], ['default', 2.1], ['bankruptcy', 2.3],
  ['probe', 1.5], ['investigation', 1.5], ['lawsuit', 1.5],
  ['penalty', 1.6], ['fine', 1.4], ['fined', 1.6],
  ['warning', 1.6], ['warns', 1.6], ['warned', 1.6],
  ['risk', 1.1], ['risks', 1.1], ['fear', 1.5], ['fears', 1.5],
  ['inflation', 1.2], ['hawkish', 1.4], ['tariff', 1.4], ['tariffs', 1.4],
  ['downside', 1.5], ['slowdown', 1.6], ['contraction', 1.8],
  ['halt', 1.6], ['halted', 1.6], ['suspend', 1.6], ['suspended', 1.6],
]);

const NEGATION_WORDS = new Set([
  'not', 'no', 'never', 'neither', 'nor', 'without', 'hardly', 'barely',
  "don't", "doesn't", "didn't", "won't", "wouldn't", "can't", "couldn't",
  'despite', 'avoids', 'avoided',
]);

const MARKET_IMPACT_PATTERNS = [
  /\b(earnings|revenue|eps|guidance|outlook|forecast|quarterly|q[1-4])\b/i,
  /\b(fed|federal reserve|fomc|ecb|boj|rate cut|rate hike|interest rate|cpi|ppi|gdp|payroll|jobs report|inflation)\b/i,
  /\b(merger|acquisition|acquire|buyout|ipo|sec|antitrust|tariff|sanction)\b/i,
  /\b(upgrade|downgrade|price target|dividend|buyback|repurchase)\b/i,
];

const OPINION_PATTERNS = [
  /\b(opinion|editorial|commentary|podcast|newsletter|why i|should you|top \d+ stocks|best stocks|stocks to buy|motley fool)\b/i,
  /\?\s*$/,
];

const ADMINISTRATIVE_PATTERNS = [
  /\b(declares? (?:quarterly|monthly|regular|special) (?:dividend|distribution)|coupon payment|form 8-k|shareholder alert|class action|reminds investors|deadline alert)\b/i,
  /\b(prices?\s+as\s+of|data\s+as\s+of|market\s+update\s+as\s+of|stocks?\s+at|market\s+snapshot)\b.*\b(\d{1,2}:\d{2}(\s*(?:am|pm))?(\s*(?:et|est|edt|utc|gmt))?|the\s+close)\b/i,
  /^(?:prices?|stocks?|market\s+data)\s+(?:as\s+of|at)\s+(?:\d{1,2}:\d{2}|the\s+close)\b/i,
];

const LOW_VALUE_OBSERVATION_RE =
  /\b(\d+\s+(?:popular|top|best|worst|hot|cheap|undervalued|growth|dividend|ai|tech|cloud)\s+stocks?|stocks?\s+to\s+(?:buy|watch|sell|avoid|own|hold)|best\s+stocks?\s+for\s+\d{4}|price\s+target|motley\s+fool|how\s+to\s+invest|should\s+you\s+buy|why\s+i\s+|potential\s+upside|one\s+analyst\s+says|this\s+stock\s+rose)\b|\?\s*$/i;

const SECTOR_RULES: Array<{ name: string; pattern: RegExp }> = [
  {
    name: 'AI',
    pattern: /\b(ai|artificial intelligence|openai|anthropic|llm|generative ai|machine learning)\b/i,
  },
  {
    name: 'SEMICONDUCTORS',
    pattern: /\b(semiconductor|chip|chips|gpu|nvidia|amd|intel|tsmc|broadcom|micron|qualcomm|asml)\b/i,
  },
  {
    name: 'TECHNOLOGY',
    pattern: /\b(cloud|software|saas|cybersecurity|apple|microsoft|google|alphabet|meta|amazon|tech|big tech)\b/i,
  },
  {
    name: 'MACRO & RATES',
    pattern: /\b(fed|federal reserve|fomc|inflation|cpi|ppi|gdp|treasury|yield|bond|bonds|rate|rates|jobs|payroll|unemployment|central bank|ecb|boj)\b/i,
  },
  {
    name: 'FINANCIALS',
    pattern: /\b(bank|banks|banking|jpmorgan|goldman|morgan stanley|citigroup|bank of america|wells fargo|blackrock|schwab|visa|mastercard|american express|paypal|credit|lending|fintech|insurance|insurer|brokerage|asset manager|payments|wall street)\b/i,
  },
  {
    name: 'ENERGY',
    pattern: /\b(oil|crude|brent|wti|opec|natural gas|energy|solar|wind|nuclear|exxon|chevron)\b/i,
  },
  {
    name: 'COMMODITIES',
    pattern: /\b(gold|silver|platinum|palladium|bullion|copper|aluminum|aluminium|nickel|zinc|lithium|iron ore|steel|wheat|corn|soybeans|soybean|coffee|cocoa|sugar|cotton|grain|crude oil|brent crude|wti|brent|opec|barrel|natural gas|lng|commodities|commodity|commodity futures|commodity prices|gold prices|silver prices|oil prices|precious metals|base metals|mining|metals)\b/i,
  },
  {
    name: 'HEALTHCARE',
    pattern: /\b(fda|pharma|biotech|drug|drugs|clinical|trial|healthcare|medical|vaccine|eli lilly|pfizer|unitedhealth)\b/i,
  },
  {
    name: 'CONSUMER & RETAIL',
    pattern: /\b(retail|consumer|walmart|target|costco|e-commerce|auto|ev|tesla|airline|travel|housing)\b/i,
  },
  {
    name: 'INDUSTRIALS',
    pattern: /\b(manufacturing|industrial|industrials|aerospace|defense|boeing|caterpillar|deere|honeywell|general electric|ge aerospace|raytheon|lockheed|logistics|shipping|freight|machinery|infrastructure|automation|construction equipment|capex|capital expenditure)\b/i,
  },
  {
    name: 'CRYPTO & DIGITAL ASSETS',
    pattern: /\b(bitcoin|btc|ethereum|eth|ether|crypto|cryptocurrency|blockchain|solana|stablecoin|coinbase|xrp|ripple|digital asset|digital assets|crypto etf|bitcoin etf|spot bitcoin|crypto selloff|crypto crash|liquidations|defi|microstrategy|binance|kraken)\b/i,
  },
  {
    name: 'COMMUNICATION SERVICES',
    pattern: /\b(meta|facebook|instagram|alphabet|google|youtube|netflix|disney|comcast|verizon|at&t|t-mobile|spotify|snap|pinterest|reddit|digital advertising|ad revenue|streaming|social media|telecom|telecommunications|wireless|broadband|media giant|box office)\b/i,
  },
  {
    name: 'UTILITIES',
    pattern: /\b(utility|utilities|electric|electricity|power grid|grid|nextera|duke energy|southern co|constellation energy|water utility)\b/i,
  },
  {
    name: 'MATERIALS',
    pattern: /\b(materials|chemical|chemicals|industrial gas|linde|air products|sherwin-williams|freeport|newmont|steel|aluminum|copper|mining|metals|packaging)\b/i,
  },
  {
    name: 'INTERNATIONAL MARKETS',
    pattern: /\b(china|europe|eurozone|uk|britain|japan|nikkei|ftse|dax|emerging markets|asia|global)\b/i,
  },
];

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'this', 'that', 'it', 'its', 'after', 'before', 'amid', 'over', 'under', 'says',
  'report', 'reports', 'new', 'more', 'most', 'will', 'may', 'can', 'could',
]);

function tokenizeForDedup(title: string): Set<string> {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function classifyHeadline(item: Pick<NewsItem, 'title' | 'content'>): {
  sentiment: HeadlineSentiment;
  rawScore: number;
  importanceWeight: number;
} {
  const titleText = (item.title || '').trim();
  const bodyText = (item.content || '').trim();
  const combined = `${titleText} ${bodyText}`.trim();

  if (!combined) {
    return { sentiment: 'neutral', rawScore: 0, importanceWeight: 1 };
  }

  const scoreSegment = (text: string, weight: number): number => {
    const tokens = text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
    let segScore = 0;
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const prev1 = i > 0 ? tokens[i - 1] : '';
      const prev2 = i > 1 ? tokens[i - 2] : '';
      const negated = NEGATION_WORDS.has(prev1) || NEGATION_WORDS.has(prev2);
      const sign = negated ? -0.75 : 1;

      const pos = POSITIVE_TERMS.get(tok);
      if (pos !== undefined) {
        segScore += pos * sign * weight;
      }
      const neg = NEGATIVE_TERMS.get(tok);
      if (neg !== undefined) {
        segScore -= neg * sign * weight;
      }
    }
    return segScore;
  };

  // Title carries more signal than body snippet
  const rawScore = scoreSegment(titleText, 1.0) + scoreSegment(bodyText, 0.45);

  let importanceWeight = 1.0;
  if (MARKET_IMPACT_PATTERNS.some((re) => re.test(combined))) {
    importanceWeight += 0.5;
  }
  if (OPINION_PATTERNS.some((re) => re.test(titleText))) {
    importanceWeight *= 0.55;
  }

  let sentiment: HeadlineSentiment = 'neutral';
  if (rawScore >= 0.85) sentiment = 'positive';
  else if (rawScore <= -0.85) sentiment = 'negative';

  return { sentiment, rawScore, importanceWeight };
}

const TICKER_SECTOR_MAP: ReadonlyMap<string, string[]> = new Map([
  ['AAPL', ['TECHNOLOGY']], ['MSFT', ['TECHNOLOGY']], ['ORCL', ['TECHNOLOGY']], ['CRM', ['TECHNOLOGY']], ['IBM', ['TECHNOLOGY']],
  ['XLK', ['TECHNOLOGY']], ['VGT', ['TECHNOLOGY']], ['QQQ', ['TECHNOLOGY']],
  ['NVDA', ['SEMICONDUCTORS', 'AI']], ['AMD', ['SEMICONDUCTORS']], ['AVGO', ['SEMICONDUCTORS']], ['TSM', ['SEMICONDUCTORS']], ['QCOM', ['SEMICONDUCTORS']], ['SOXX', ['SEMICONDUCTORS']], ['SMH', ['SEMICONDUCTORS']],
  ['ANT', ['AI']],
  ['JPM', ['FINANCIALS']], ['GS', ['FINANCIALS']], ['BAC', ['FINANCIALS']], ['C', ['FINANCIALS']], ['MS', ['FINANCIALS']], ['WFC', ['FINANCIALS']], ['BLK', ['FINANCIALS']], ['SCHW', ['FINANCIALS']], ['V', ['FINANCIALS']], ['MA', ['FINANCIALS']], ['AXP', ['FINANCIALS']], ['XLF', ['FINANCIALS']],
  ['GLD', ['COMMODITIES']], ['SLV', ['COMMODITIES']], ['PDBC', ['COMMODITIES']], ['DBC', ['COMMODITIES']], ['GSG', ['COMMODITIES']], ['COMT', ['COMMODITIES']], ['FCX', ['COMMODITIES', 'MATERIALS']], ['NEM', ['COMMODITIES', 'MATERIALS']],
  ['LLY', ['HEALTHCARE']], ['JNJ', ['HEALTHCARE']], ['UNH', ['HEALTHCARE']], ['ABBV', ['HEALTHCARE']], ['MRK', ['HEALTHCARE']], ['XLV', ['HEALTHCARE']],
  ['XOM', ['ENERGY']], ['CVX', ['ENERGY']], ['COP', ['ENERGY']], ['SLB', ['ENERGY']], ['EOG', ['ENERGY']], ['XLE', ['ENERGY']],
  ['CAT', ['INDUSTRIALS']], ['GE', ['INDUSTRIALS']], ['HON', ['INDUSTRIALS']], ['DE', ['INDUSTRIALS']], ['RTX', ['INDUSTRIALS']], ['XLI', ['INDUSTRIALS']],
  ['AMZN', ['CONSUMER & RETAIL']], ['TSLA', ['CONSUMER & RETAIL']], ['HD', ['CONSUMER & RETAIL']], ['MCD', ['CONSUMER & RETAIL']], ['NKE', ['CONSUMER & RETAIL']], ['XLY', ['CONSUMER & RETAIL']],
  ['WMT', ['CONSUMER STAPLES']], ['COST', ['CONSUMER STAPLES']], ['PG', ['CONSUMER STAPLES']], ['KO', ['CONSUMER STAPLES']], ['PEP', ['CONSUMER STAPLES']], ['XLP', ['CONSUMER STAPLES']],
  ['NEE', ['UTILITIES']], ['DUK', ['UTILITIES']], ['SO', ['UTILITIES']], ['CEG', ['UTILITIES']], ['XLU', ['UTILITIES']],
  ['PLD', ['REAL ESTATE']], ['AMT', ['REAL ESTATE']], ['EQIX', ['REAL ESTATE']], ['SPG', ['REAL ESTATE']], ['O', ['REAL ESTATE']], ['XLRE', ['REAL ESTATE']],
  ['LIN', ['MATERIALS']], ['APD', ['MATERIALS']], ['SHW', ['MATERIALS']], ['XLB', ['MATERIALS']],
  ['IBIT', ['CRYPTO & DIGITAL ASSETS']], ['FBTC', ['CRYPTO & DIGITAL ASSETS']], ['GBTC', ['CRYPTO & DIGITAL ASSETS']], ['ETHA', ['CRYPTO & DIGITAL ASSETS']], ['COIN', ['CRYPTO & DIGITAL ASSETS']], ['MSTR', ['CRYPTO & DIGITAL ASSETS']], ['VXUS', ['INTERNATIONAL MARKETS']], ['GOVT', ['MACRO & RATES']],
  ['XLC', ['COMMUNICATION SERVICES']], ['META', ['COMMUNICATION SERVICES']], ['GOOGL', ['COMMUNICATION SERVICES']], ['GOOG', ['COMMUNICATION SERVICES']], ['NFLX', ['COMMUNICATION SERVICES']], ['DIS', ['COMMUNICATION SERVICES']], ['CMCSA', ['COMMUNICATION SERVICES']], ['VZ', ['COMMUNICATION SERVICES']], ['T', ['COMMUNICATION SERVICES']], ['TMUS', ['COMMUNICATION SERVICES']], ['SPOT', ['COMMUNICATION SERVICES']],
]);

function detectSectors(text: string, title = '', relatedTickers?: string[]): string[] {
  const matched = new Set<string>();
  const headlineText = title || text;
  const isCryptoOnly =
    /\b(bitcoin|btc|ethereum|eth|crypto|cryptocurrency|blockchain|solana|coinbase)\b/i.test(text) &&
    !/\b(europe|eurozone|uk|britain|japan|nikkei|ftse|dax|china|ecb|boj)\b/i.test(text);
  const isAerospaceOrUnrelatedTech =
    /\b(spacex|starlink|rocket|spacecraft|iphone|android|social media)\b/i.test(headlineText);

  for (const rule of SECTOR_RULES) {
    if (rule.name === 'INTERNATIONAL MARKETS' && isCryptoOnly) {
      continue;
    }
    if (rule.name === 'COMMODITIES' && isAerospaceOrUnrelatedTech) {
      continue;
    }
    if (rule.pattern.test(text)) {
      matched.add(rule.name);
    }
  }

  if (Array.isArray(relatedTickers)) {
    for (const rawSym of relatedTickers) {
      const sym = String(rawSym).toUpperCase().trim();
      const mapped = TICKER_SECTOR_MAP.get(sym);
      if (!mapped) continue;
      for (const sec of mapped) {
        if (sec === 'INTERNATIONAL MARKETS' && isCryptoOnly) continue;
        if (sec === 'COMMODITIES' && isAerospaceOrUnrelatedTech) continue;
        matched.add(sec);
      }
    }
  }

  return matched.size > 0 ? Array.from(matched) : ['BROAD MARKET'];
}

function toSentimentLabel(score: number): 'BULLISH' | 'NEUTRAL' | 'BEARISH' {
  if (score >= 56) return 'BULLISH';
  if (score <= 44) return 'BEARISH';
  return 'NEUTRAL';
}

function computeTimeframeLabel(_articles: NewsItem[]): string {
  return 'LAST 24 HOURS';
}

const TABLE_HEADER_TERMS = ['change', 'high', 'low', 'open', 'close', 'volume', 'prev', 'chg'];
const GENERIC_HEADLINE_RE = /^(?:bc-[a-z0-9\s&-]*\b(?:stock|market|select|index|indices)\b[a-z0-9\s&-]*|(?:daily\s+)?(?:stock\s+)?markets?\s+(?:update|overview|news|wrap|brief|recap|summary|report|today)|stocks?\s+(?:news|update|overview|today))\.?$/i;

export function isMalformedHeadline(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  // Reject HTML markup or CSS/DOM fragments
  if (/<\/?[a-z][^>]*>/i.test(trimmed) || /\b(class|style|className)\s*=\s*["']/i.test(trimmed)) {
    return true;
  }
  // Reject market-data table headers (2+ table header terms appearing together)
  const lowerWords = trimmed
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  const headerHits = new Set(lowerWords.filter((w) => TABLE_HEADER_TERMS.includes(w)));
  if (headerHits.size >= 2) return true;
  // Reject fragmented financial table rows (e.g. "Change High Low Dow Jones 15 Utilities 1099.")
  if (/\b(?:change|high|low|open|close)\b.*\d/i.test(trimmed) && (trimmed.match(/\b\d+(?:\.\d+)?\b/g)?.length ?? 0) >= 2) {
    return true;
  }
  // Reject repeated index-price columns / pipe- or tab-delimited numeric rows
  if (/[|\t]/.test(trimmed) && (trimmed.match(/\d+(?:\.\d+)?/g)?.length ?? 0) >= 2) {
    return true;
  }
  return false;
}

export function isGenericUninformativeHeadline(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  return GENERIC_HEADLINE_RE.test(trimmed);
}

/**
 * Shared display-eligibility check for both the NEWS HUB hero and LATEST MARKET NEWS list.
 */
export function isEligibleNewsArticle(item: Pick<NewsItem, 'title' | 'content'>): boolean {
  const title = (item?.title || '').trim();
  if (!title) return false;
  if (isMalformedHeadline(title)) return false;
  if (isGenericUninformativeHeadline(title)) return false;
  const content = (item?.content || '').trim();
  if (content && isMalformedHeadline(content)) return false;
  return true;
}

/**
 * Safely parse a news article's publication timestamp into epoch milliseconds.
 * Returns null for missing, empty, or invalid timestamps so callers can sort
 * valid dates strictly ahead of undated items without throwing or producing NaN.
 */
export function parsePublishedTimestamp(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const ms = new Date(trimmed).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

/**
 * Return a new array of news articles sorted descending by publication timestamp
 * (newest first, oldest last). Missing or invalid timestamps are placed after
 * valid timestamps. Ties are broken deterministically by title, then url/id.
 */
export function sortArticlesByPublishedAtDesc<
  T extends { publishedAt?: unknown; title?: string; url?: string; id?: string }
>(articles: readonly T[]): T[] {
  return [...articles].sort((a, b) => {
    const ta = parsePublishedTimestamp(a?.publishedAt);
    const tb = parsePublishedTimestamp(b?.publishedAt);
    if (ta !== null && tb !== null && ta !== tb) {
      return tb - ta;
    }
    if (ta !== null && tb === null) return -1;
    if (ta === null && tb !== null) return 1;
    const titleCmp = String(a?.title || '').localeCompare(String(b?.title || ''));
    if (titleCmp !== 0) return titleCmp;
    return String(a?.url || a?.id || '').localeCompare(String(b?.url || b?.id || ''));
  });
}

/**
 * Deduplicate and merge news articles from multiple sources, returning a single
 * array sorted descending by publication timestamp (newest first).
 */
export function mergeNewsArticles<
  T extends { publishedAt?: unknown; title?: string; url?: string; id?: string }
>(existing: readonly T[], incoming: readonly T[]): T[] {
  const seen = new Set<string>();
  const combined: T[] = [];
  for (const item of [...existing, ...incoming]) {
    if (!item?.title) continue;
    const key = (item.url || item.title).toLowerCase().trim();
    if (seen.has(key)) continue;
    seen.add(key);
    combined.push(item);
  }
  return sortArticlesByPublishedAtDesc(combined);
}

/**
 * Stable identifier used to cache resolved ticker classifications per article.
 */
export function getNewsArticleKey(item: { id?: string; url?: string; title?: string }): string {
  return String(item?.id || item?.url || item?.title || '').trim();
}

/**
 * Extract normalized related tickers for an article using provider-supplied
 * relatedTickers when present, otherwise falling back to getRelatedTickers
 * across title and available summary/body text.
 */
export function resolveArticleRelatedTickers(
  item: {
    title?: string;
    content?: string;
    summary?: string;
    description?: string;
    snippet?: string;
    relatedTickers?: unknown;
  },
  stocks: Parameters<typeof getRelatedTickers>[2]
): string[] {
  const title = item?.title || '';
  const body = item?.content || item?.summary || item?.description || item?.snippet || '';
  const apiTickers: string[] = Array.isArray(item?.relatedTickers)
    ? item.relatedTickers.filter(
        (t): t is string => typeof t === 'string' && /^[A-Z0-9-]{1,6}$/.test(t) && !t.includes('.')
      )
    : [];

  // Priority 1 & 2: explicit headline tickers and unambiguous headline company aliases
  const headlineMatches = getRelatedTickers(title, '', stocks);
  if (headlineMatches.length > 0) {
    return Array.from(new Set(headlineMatches));
  }

  // Priority 3: reliable provider-supplied ticker metadata
  if (apiTickers.length > 0) {
    return Array.from(new Set(apiTickers));
  }

  // Priority 4 & 5: body company aliases and broad category/index fallback
  return getRelatedTickers(title, body, stocks);
}

/**
 * Resolve ticker arrays for any articles not yet present in `existing`,
 * preserving previously resolved ticker lists so labels stay stable across
 * subsequent provider merges.
 */
export function resolveArticlesTickersMap(
  articles: ReadonlyArray<{
    id?: string;
    url?: string;
    title?: string;
    content?: string;
    summary?: string;
    description?: string;
    snippet?: string;
    relatedTickers?: unknown;
  }>,
  stocks: Parameters<typeof getRelatedTickers>[2],
  existing?: Readonly<Record<string, string[]>>
): Record<string, string[]> {
  const next: Record<string, string[]> = existing ? { ...existing } : {};
  for (const item of articles) {
    const key = getNewsArticleKey(item);
    if (!key) continue;
    if (Object.prototype.hasOwnProperty.call(next, key)) continue;
    next[key] = resolveArticleRelatedTickers(item, stocks);
  }
  return next;
}

export function analyzeDailyMarketSentiment(articles: NewsItem[]): DailyMarketSentimentResult {
  const validArticles = (articles || []).filter(
    (a) =>
      a &&
      typeof a.title === 'string' &&
      a.title.trim().length > 0 &&
      !ADMINISTRATIVE_PATTERNS.some((re) => re.test(a.title)) &&
      !LOW_VALUE_OBSERVATION_RE.test(a.title)
  );
  const timeframeLabel = computeTimeframeLabel(validArticles);

  if (validArticles.length < 2) {
    return {
      overall: 'UNAVAILABLE',
      score: 50,
      narrativeHeadline: 'INSUFFICIENT HEADLINE DATA',
      explanation: 'At least two distinct market headlines are required to compute a reliable daily sentiment reading.',
      timeframeLabel,
      sectors: [],
      headlinePoints: [],
      analyzedCount: validArticles.length,
      uniqueClusterCount: validArticles.length,
      positiveCount: 0,
      negativeCount: 0,
      neutralCount: validArticles.length,
      isInsufficientData: true,
    };
  }

  // Cluster substantially duplicate/syndicated stories
  interface Cluster {
    tokens: Set<string>;
    items: Array<{
      item: NewsItem;
      sentiment: HeadlineSentiment;
      rawScore: number;
      importanceWeight: number;
    }>;
  }

  const clusters: Cluster[] = [];
  for (const item of validArticles) {
    const tokens = tokenizeForDedup(item.title);
    const classified = classifyHeadline(item);
    let matchedCluster: Cluster | null = null;

    for (const cluster of clusters) {
      if (jaccardSimilarity(tokens, cluster.tokens) >= 0.52) {
        matchedCluster = cluster;
        break;
      }
    }

    if (matchedCluster) {
      matchedCluster.items.push({ item, ...classified });
    } else {
      clusters.push({ tokens, items: [{ item, ...classified }] });
    }
  }

  let weightedSum = 0;
  let totalWeight = 0;
  let positiveCount = 0;
  let negativeCount = 0;
  let neutralCount = 0;

  const sectorStats = new Map<
    string,
    {
      weightedSum: number;
      totalWeight: number;
      count: number;
      pos: number;
      neu: number;
      neg: number;
      articles: NewsItem[];
    }
  >();

  for (const cluster of clusters) {
    // Representative cluster values: average rawScore and max importanceWeight
    // so syndicated duplicates only count once.
    const avgRaw = cluster.items.reduce((acc, x) => acc + x.rawScore, 0) / cluster.items.length;
    const maxWeight = Math.max(...cluster.items.map((x) => x.importanceWeight));
    const rep = cluster.items[0];

    let clusterSent: HeadlineSentiment = 'neutral';
    if (avgRaw >= 0.85) {
      positiveCount++;
      clusterSent = 'positive';
    } else if (avgRaw <= -0.85) {
      negativeCount++;
      clusterSent = 'negative';
    } else {
      neutralCount++;
    }

    // Clamp per-cluster contribution to [-3, 3]
    const clamped = Math.max(-3, Math.min(3, avgRaw));
    weightedSum += clamped * maxWeight;
    totalWeight += maxWeight;

    const combinedText = `${rep.item.title} ${rep.item.content || ''}`;
    const sectors = detectSectors(combinedText, rep.item.title, rep.item.relatedTickers);
    for (const sec of sectors) {
      const prev = sectorStats.get(sec) || {
        weightedSum: 0,
        totalWeight: 0,
        count: 0,
        pos: 0,
        neu: 0,
        neg: 0,
        articles: [],
      };
      prev.weightedSum += clamped * maxWeight;
      prev.totalWeight += maxWeight;
      prev.count += 1;
      if (clusterSent === 'positive') prev.pos += 1;
      else if (clusterSent === 'negative') prev.neg += 1;
      else prev.neu += 1;
      // Push only the unique cluster representative so duplicates never create multiple chart observations
      prev.articles.push(rep.item);
      sectorStats.set(sec, prev);
    }
  }

  const normalizedAvg = totalWeight > 0 ? weightedSum / totalWeight : 0; // in [-3, 3]
  const score = Math.round(Math.max(0, Math.min(100, 50 + (normalizedAvg / 2.2) * 50)));
  const overall = toSentimentLabel(score);

  const buildOrderedPoints = (items: NewsItem[]): HeadlineSentimentPoint[] =>
    items
      .map((item, idx) => {
        const parsedTime = item.publishedAt ? new Date(item.publishedAt).getTime() : NaN;
        const classified = classifyHeadline(item);
        return {
          id: item.id || `h-${idx}`,
          title: item.title,
          sentiment: classified.sentiment,
          rawScore: Math.max(-3, Math.min(3, classified.rawScore)),
          sortTime: Number.isFinite(parsedTime) ? parsedTime : idx,
          origIdx: idx,
        };
      })
      .sort((a, b) => (a.sortTime !== b.sortTime ? a.sortTime - b.sortTime : a.origIdx - b.origIdx))
      .map(({ id, title, sentiment, rawScore }) => ({ id, title, sentiment, rawScore }));

  // Order unique cluster representatives oldest to newest for the overall visualization
  const uniqueRepArticles = clusters.map((c) => c.items[0].item);
  const headlinePoints = buildOrderedPoints(uniqueRepArticles);

  const getConfidence = (count: number): SentimentConfidence => {
    if (count >= 5) return 'HIGH';
    if (count >= 2) return 'LIMITED';
    return 'INSUFFICIENT';
  };

  const DANGLING_END_WORDS = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
    'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'composit',
  ]);
  const BOILERPLATE_RE = /(\(updates with|updates with market moves|reuters\s*[-–—]|\.\.\.$|…$)/i;

  const isCleanCompleteText = (text: string, minWords: number): boolean => {
    const trimmed = text.trim();
    if (!trimmed || BOILERPLATE_RE.test(trimmed)) return false;
    if (isMalformedHeadline(trimmed)) return false;
    if (isGenericUninformativeHeadline(trimmed)) return false;
    if (ADMINISTRATIVE_PATTERNS.some((re) => re.test(trimmed))) return false;
    if (LOW_VALUE_OBSERVATION_RE.test(trimmed)) return false;
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length < minWords || words.length > 30) return false;
    const lastWord = words[words.length - 1].toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!lastWord || DANGLING_END_WORDS.has(lastWord)) return false;
    return true;
  };

  const usedQuoteIds = new Set<string>();
  const pickPullQuote = (items: NewsItem[]): SectorPullQuote | null => {
    if (!items || items.length === 0) return null;

    // Prefer unused stories first
    const ordered = [
      ...items.filter((it) => !usedQuoteIds.has(it.id || it.title)),
      ...items.filter((it) => usedQuoteIds.has(it.id || it.title)),
    ];

    // Tier 1: strict clean headline check
    for (const candidate of ordered) {
      const title = (candidate.title || '').trim();

      // Use clean article title only; do not fall back to arbitrary article-body text
      if (isCleanCompleteText(title, 3)) {
        usedQuoteIds.add(candidate.id || title);
        return {
          articleId: candidate.id || undefined,
          text: title,
          isHeadlineOnly: true,
          source: candidate.source || 'Market News',
          time: candidate.time || '',
          publishedAt: candidate.publishedAt,
          url: candidate.url && /^https?:\/\//i.test(candidate.url) ? candidate.url : undefined,
        };
      }
    }

    // Tier 2: relaxed fallback — reject only empty or malformed titles
    for (const candidate of ordered) {
      const rawTitle = (candidate.title || '').trim();
      if (!rawTitle || isMalformedHeadline(rawTitle)) continue;
      const cleaned = rawTitle
        .replace(/^reuters\s*[-–—]\s*/i, '')
        .replace(/\s*(?:\.{3}|…)\s*$/, '')
        .trim();
      if (!cleaned) continue;
      usedQuoteIds.add(candidate.id || rawTitle);
      return {
        articleId: candidate.id || undefined,
        text: cleaned,
        isHeadlineOnly: true,
        source: candidate.source || 'Market News',
        time: candidate.time || '',
        publishedAt: candidate.publishedAt,
        url: candidate.url && /^https?:\/\//i.test(candidate.url) ? candidate.url : undefined,
      };
    }

    return null;
  };

  const minSectorArticles = clusters.length >= 10 ? 2 : 1;
  const specificSectors: SectorSentimentIndicator[] = Array.from(sectorStats.entries())
    .filter(([name, st]) => name !== 'BROAD MARKET' && st.count >= minSectorArticles)
    .sort((a, b) => b[1].count - a[1].count)
    .map(([name, st]) => {
      const secAvg = st.totalWeight > 0 ? st.weightedSum / st.totalWeight : 0;
      const secScore = Math.round(Math.max(0, Math.min(100, 50 + (secAvg / 2.2) * 50)));
      return {
        name,
        sentiment: toSentimentLabel(secScore),
        score: secScore,
        articleCount: st.count,
        timeframeLabel: computeTimeframeLabel(st.articles),
        headlinePoints: buildOrderedPoints(st.articles),
        positiveCount: st.pos,
        negativeCount: st.neg,
        neutralCount: st.neu,
        confidence: getConfidence(st.count),
        pullQuote: pickPullQuote(st.articles),
      };
    });

  const sectors: SectorSentimentIndicator[] = [
    {
      name: 'BROAD MARKET',
      sentiment: toSentimentLabel(score),
      score,
      articleCount: clusters.length,
      timeframeLabel,
      headlinePoints,
      positiveCount,
      negativeCount,
      neutralCount,
      confidence: getConfidence(clusters.length),
      pullQuote: pickPullQuote(uniqueRepArticles),
    },
    ...specificSectors,
  ];

  const topSectorNames = sectors.map((s) => s.name).join(', ');
  let narrativeHeadline = 'MIXED MARKET SIGNALS';
  if (overall === 'BULLISH') {
    narrativeHeadline = 'BULLISH MARKET SIGNALS';
  } else if (overall === 'BEARISH') {
    narrativeHeadline = 'BEARISH MARKET SIGNALS';
  }

  const explanation = `Analyzed ${validArticles.length} headlines (${clusters.length} unique stories): ${positiveCount} positive, ${negativeCount} negative, ${neutralCount} neutral.${topSectorNames ? ` Primary themes: ${topSectorNames}.` : ''}`;

  return {
    overall,
    score,
    narrativeHeadline,
    explanation,
    timeframeLabel,
    sectors,
    headlinePoints,
    analyzedCount: validArticles.length,
    uniqueClusterCount: clusters.length,
    positiveCount,
    negativeCount,
    neutralCount,
    isInsufficientData: false,
  };
}

export type CompositeClassification =
  | 'BULLISH'
  | 'BEARISH'
  | 'MIXED'
  | 'NEUTRAL'
  | 'INSUFFICIENT DATA';

export interface CompositeSentimentResult {
  classification: CompositeClassification;
  score: number | null; // 0-100, null when INSUFFICIENT DATA
  etfScore: number | null;
  newsScore: number | null;
  etfWeight: number;
  newsWeight: number;
  confidence: 'HIGH' | 'MODERATE' | 'LOW' | 'INSUFFICIENT';
  confidenceReason?: string;
  disagreement: boolean;
}

export interface EtfSignalInput {
  primary: {
    return1D: number | null;
    return5D: number | null;
    return1M: number | null;
    rs1D: number | null;
    rs5D: number | null;
    rs1M: number | null;
  };
  confirmation: 'CONFIRMED' | 'DIVERGING' | 'UNAVAILABLE';
  consensus?: {
    score: number | null;
    validExposures: number;
    totalExposures: number;
    minExposures: number;
    agreementCount: number;
    agreementDirection: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'MIXED' | 'INSUFFICIENT';
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function computeEtfScore(etfSignal: EtfSignalInput | null | undefined): number | null {
  if (!etfSignal) return null;
  const { return1D, return5D, return1M, rs1D, rs5D, rs1M } = etfSignal.primary;
  if (return1D === null || return5D === null || return1M === null) {
    return null;
  }

  const weightedReturn = return1M * 0.45 + return5D * 0.35 + return1D * 0.2;
  const baseScore = 50 + clamp(weightedReturn / 8, -1, 1) * 40;

  let rsAdj = 0;
  if (rs1M !== null && rs5D !== null && rs1D !== null) {
    const weightedRs = rs1M * 0.45 + rs5D * 0.35 + rs1D * 0.2;
    rsAdj = clamp(weightedRs / 5, -1, 1) * 10;
  }

  let confAdj = 0;
  if (etfSignal.confirmation === 'CONFIRMED') confAdj = 3;
  else if (etfSignal.confirmation === 'DIVERGING') confAdj = -3;

  return Math.round(clamp(baseScore + rsAdj + confAdj, 0, 100));
}

export function getPrimarySectorForTicker(ticker: string): string | null {
  const sym = String(ticker || '').toUpperCase().trim();
  if (!sym) return null;
  const mapped = TICKER_SECTOR_MAP.get(sym);
  return mapped && mapped.length > 0 ? mapped[0] : null;
}

export interface TickerPricePerformance {
  return1D: number | null;
  return5D: number | null;
  return1M: number | null;
}

/**
 * Computes 1D, 5D, and 1M percentage returns from chronologically ordered daily price bars.
 * Uses 1, 5, and 21 trading-day lookbacks (falling back to the earliest bar when history is shorter).
 */
export function computeTickerPerformanceFromDailyBars(
  bars: ReadonlyArray<{ date?: string; timestamp?: number; close?: number }>
): TickerPricePerformance | null {
  const validBars = bars
    .filter((b) => typeof b?.close === 'number' && Number.isFinite(b.close))
    .sort((a, b) => {
      const ta = a.timestamp ?? (a.date ? Date.parse(a.date) : 0);
      const tb = b.timestamp ?? (b.date ? Date.parse(b.date) : 0);
      return ta - tb;
    });

  if (validBars.length < 2) return null;

  const closes = validBars.map((b) => b.close as number);
  const last = closes[closes.length - 1];
  const prev1D = closes[closes.length - 2];
  const prev5D = closes.length >= 6 ? closes[closes.length - 6] : closes[0];
  const prev1M = closes.length >= 22 ? closes[closes.length - 22] : closes[0];
  const calcPct = (curr: number, base: number) => (base > 0 ? ((curr - base) / base) * 100 : null);

  return {
    return1D: calcPct(last, prev1D),
    return5D: calcPct(last, prev5D),
    return1M: calcPct(last, prev1M),
  };
}

export interface CardPerformanceSnapshot {
  changePercent: number;
  sparkline: number[];
}

/**
 * Builds consistent 1D percentage change and sparkline closes from daily bars.
 * Returns null when history is missing or has fewer than 2 valid closes.
 */
export function buildCardPerformanceFromDailyBars(
  bars: ReadonlyArray<{ date?: string; timestamp?: number; close?: number }>
): CardPerformanceSnapshot | null {
  const validBars = bars
    .filter((b) => typeof b?.close === 'number' && Number.isFinite(b.close))
    .sort((a, b) => {
      const ta = a.timestamp ?? (a.date ? Date.parse(a.date) : 0);
      const tb = b.timestamp ?? (b.date ? Date.parse(b.date) : 0);
      return ta - tb;
    });

  if (validBars.length < 2) return null;

  const closes = validBars.map((b) => b.close as number);
  const last = closes[closes.length - 1];
  const prev1D = closes[closes.length - 2];
  if (prev1D <= 0) return null;

  return {
    changePercent: ((last - prev1D) / prev1D) * 100,
    sparkline: closes.slice(-12),
  };
}

/**
 * Resolves a card's percentage change and sparkline strictly for its current primaryTicker.
 * Never mixes tickers or displays a fabricated 0.0% without a valid sparkline.
 */
export function resolveCardPerformance(
  primaryTicker: string | undefined,
  stocks: Record<string, { changePercent?: number; history?: Array<{ close?: number }> } | undefined>,
  cardPerformanceMap: Record<string, CardPerformanceSnapshot | null | undefined>
): { changePercent: number | undefined; sparkline: number[] | undefined } {
  if (!primaryTicker) {
    return { changePercent: undefined, sparkline: undefined };
  }

  const fetched = cardPerformanceMap[primaryTicker];
  if (fetched && Number.isFinite(fetched.changePercent) && fetched.sparkline.length >= 2) {
    return {
      changePercent: fetched.changePercent,
      sparkline: fetched.sparkline,
    };
  }

  const matchedStock = stocks[primaryTicker];
  if (matchedStock && typeof matchedStock.changePercent === 'number' && Number.isFinite(matchedStock.changePercent)) {
    const closes = Array.isArray(matchedStock.history)
      ? matchedStock.history
          .slice(-12)
          .map((pt) => pt?.close)
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
      : [];
    if (closes.length >= 2) {
      return {
        changePercent: matchedStock.changePercent,
        sparkline: closes,
      };
    }
  }

  return { changePercent: undefined, sparkline: undefined };
}

const SHORT_TICKER_COMPANY_SUFFIX_RE =
  /\b(inc\.?|incorporated|corp\.?|corporation|co\.?|company|ltd\.?|limited|llc|plc|pbc|holdings?|group|technologies|technology|class\s+[a-z]|common\s+stock)\b/gi;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasStrongShortTickerEvidence(
  ticker: string,
  rawText: string,
  upperText: string,
  companyName?: string
): boolean {
  const escaped = escapeRegExp(ticker);
  // Explicit ticker notation: $A, (A), (NYSE: A), NASDAQ: AN, etc.
  const explicitPatterns = [
    new RegExp(`\\$${escaped}\\b`),
    new RegExp(`\\(\\s*(?:(?:NYSE|NASDAQ|AMEX|TSX|LSE)\\s*:\\s*)?${escaped}\\s*\\)`),
    new RegExp(`\\b(?:NYSE|NASDAQ|AMEX|TICKER)\\s*:\\s*${escaped}\\b`),
  ];
  if (explicitPatterns.some((re) => re.test(rawText))) {
    return true;
  }

  if (companyName) {
    const cleaned = companyName
      .replace(SHORT_TICKER_COMPANY_SUFFIX_RE, ' ')
      .replace(/[^a-zA-Z0-9\s&-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
    if (cleaned.length >= 4) {
      const nameRegex = new RegExp(`\\b${escapeRegExp(cleaned)}\\b`);
      if (nameRegex.test(upperText)) {
        return true;
      }
    }
  }

  return false;
}

export const COMPANY_ALIAS_MAP: Record<string, string[]> = {
  AAPL: ['APPLE', 'IPHONE', 'IPAD', 'MACBOOK', 'IOS'],
  NVDA: ['NVIDIA', 'GEFORCE', 'AI CHIP', 'CUDA', 'BLACKWELL', 'H100', 'JEN-HSUN'],
  TSLA: ['TESLA', 'ELON MUSK', 'MODEL S', 'MODEL 3', 'MODEL Y', 'MODEL X', 'CYBERTRUCK'],
  MSFT: ['MICROSOFT', 'WINDOWS', 'AZURE', 'COPILOT', 'SATYA'],
  GOOG: ['GOOGLE', 'ALPHABET', 'ANDROID', 'GEMINI', 'PICHAI'],
  AMZN: ['AMAZON', 'AWS', 'BEZOS', 'KINDLE'],
  META: ['META', 'FACEBOOK', 'INSTAGRAM', 'WHATSAPP', 'ZUCKERBERG'],
  IONQ: ['IONQ', 'IONQ INC'],
  HD: ['HOME DEPOT'],
  LOW: ["LOWE'S", 'LOWES'],
  BCO: ["BRINK'S", 'BRINKS'],
  NDSN: ['NORDSON'],
  BA: ['BOEING'],
  PANW: ['PALO ALTO NETWORKS'],
  MU: ['MICRON', 'MICRON TECHNOLOGY'],
  BTC: ['BITCOIN', 'BTC-USD', 'IBIT'],
  ETH: ['ETHEREUM', 'ETH-USD'],
  SOL: ['SOLANA', 'SOL-USD'],
  GC: ['GOLD FUTURES', 'GOLD PRICE', 'BULLION'],
  CL: ['CRUDE OIL', 'WTI CRUDE', 'BRENT CRUDE'],
};

export const INDEX_ALIAS_MAP: Record<string, string[]> = {
  SPX: ['S&P 500', 'S&P500'],
  DJI: ['DOW JONES'],
  IXIC: ['NASDAQ'],
};

function matchesAliasWordBoundary(upperText: string, alias: string): boolean {
  const escaped = escapeRegExp(alias.toUpperCase());
  // Handle leading/trailing apostrophes/possessives cleanly without matching partial words
  const re = new RegExp(`(?<![A-Z0-9])${escaped}(?:'S|S'|')?(?![A-Z0-9])`);
  return re.test(upperText);
}

/**
 * Extracts related ticker symbols from article title and content while preventing
 * ordinary English words from matching short (1-2 char) or lowercase ticker symbols.
 */
export function getRelatedTickers(
  title: string,
  content: string,
  stocks: Record<string, { name?: string }>
): string[] {
  const titleText = title || '';
  const bodyText = content || '';
  const rawText = `${titleText} ${bodyText}`;
  const upperTitle = titleText.toUpperCase();
  const upperText = rawText.toUpperCase();
  const found = new Set<string>();

  // 1. Explicit ticker symbols in the headline (parenthetical / exchange-qualified / exact stocks)
  const NON_TICKER_PAREN_TOKENS = new Set([
    'AI', 'AM', 'AP', 'AR', 'AS', 'AT', 'BY', 'CA', 'CC', 'CD', 'CEO', 'CFO', 'CMO', 'COO', 'CPA',
    'CPI', 'CTO', 'DC', 'DJ', 'DO', 'DR', 'EC', 'EL', 'EM', 'EN', 'EP', 'EPS', 'ES', 'ET', 'ETA',
    'ETF', 'ETN', 'EU', 'EUR', 'EX', 'FA', 'FAQ', 'FBI', 'FDA', 'FED', 'FI', 'FO', 'FX', 'FY',
    'GBP', 'GDP', 'GO', 'GP', 'HR', 'ID', 'IF', 'IN', 'IO', 'IP', 'IPO', 'IR', 'IRS', 'IS', 'IT',
    'JP', 'JPY', 'LA', 'LLC', 'LP', 'MA', 'MD', 'ME', 'MI', 'ML', 'MM', 'MO', 'MP', 'MR', 'MS',
    'MY', 'NA', 'NB', 'NC', 'ND', 'NE', 'NO', 'NR', 'NT', 'NY', 'NYC', 'OF', 'OH', 'OK', 'ON',
    'OP', 'OR', 'OS', 'OTC', 'PA', 'PC', 'PD', 'PE', 'PM', 'PR', 'PT', 'QA', 'QE', 'QOQ', 'RE',
    'RI', 'RO', 'RS', 'SA', 'SC', 'SD', 'SE', 'SEC', 'SF', 'SI', 'SO', 'SP', 'ST', 'TO', 'TV',
    'TX', 'UK', 'UN', 'UP', 'US', 'USA', 'USD', 'UTC', 'VA', 'VC', 'VP', 'VS', 'WA', 'WI', 'WS',
    'WSJ', 'WTI', 'WV', 'WY', 'YOY', 'YTD',
  ]);
  const parenTickerRe = /\((?:(?:NASDAQ|NYSE|AMEX|ARCA|BATS|OTC|TSX):\s*)?([A-Z]{2,5})\)/g;
  let parenMatch: RegExpExecArray | null;
  while ((parenMatch = parenTickerRe.exec(titleText)) !== null) {
    const sym = parenMatch[1];
    if (sym && !NON_TICKER_PAREN_TOKENS.has(sym)) {
      found.add(sym);
    }
  }

  const tickerList = Object.keys(stocks);
  for (const ticker of tickerList) {
    if (!ticker) continue;
    if (ticker.length <= 2) {
      if (hasStrongShortTickerEvidence(ticker, titleText, upperTitle, stocks[ticker]?.name)) {
        found.add(ticker);
      }
    } else {
      const caseSensitiveRegex = new RegExp(`\\b${escapeRegExp(ticker)}\\b`);
      if (caseSensitiveRegex.test(titleText)) {
        found.add(ticker);
      }
    }
  }

  // 2. Unambiguous company-name aliases in the headline (word-boundary, possessive-safe)
  Object.entries(COMPANY_ALIAS_MAP).forEach(([ticker, keywords]) => {
    if (keywords.some((keyword) => matchesAliasWordBoundary(upperTitle, keyword))) {
      found.add(ticker);
    }
  });

  // If called for headline-only matching (empty body), stop here so caller can prioritize
  // explicit tickers & unambiguous headline company aliases over metadata/body/category baskets.
  if (found.size > 0 && !bodyText.trim()) {
    return Array.from(found);
  }

  // 3. Body ticker & company-name aliases when headline had no specific match
  for (const ticker of tickerList) {
    if (!ticker) continue;
    if (ticker.length <= 2) {
      if (hasStrongShortTickerEvidence(ticker, rawText, upperText, stocks[ticker]?.name)) {
        found.add(ticker);
      }
    } else {
      const caseSensitiveRegex = new RegExp(`\\b${escapeRegExp(ticker)}\\b`);
      if (caseSensitiveRegex.test(rawText)) {
        found.add(ticker);
      }
    }
  }

  Object.entries(COMPANY_ALIAS_MAP).forEach(([ticker, keywords]) => {
    if (keywords.some((keyword) => matchesAliasWordBoundary(upperText, keyword))) {
      found.add(ticker);
    }
  });

  // Keep headline-only calls strict; allow category baskets when full article text is supplied
  if (found.size > 0 && !bodyText.trim()) {
    return Array.from(found);
  }

  // 4. Broad index aliases (fallback only)
  if (found.size === 0) {
    Object.entries(INDEX_ALIAS_MAP).forEach(([ticker, keywords]) => {
      if (keywords.some((keyword) => matchesAliasWordBoundary(upperText, keyword))) {
        found.add(ticker);
      }
    });
  }

  // 5. Broad sector/category keyword baskets (fallback only)
  const categoryKeywords: Array<{ keywords: string[]; tickers: string[] }> = [
    {
      keywords: ['OIL', 'BRENT', 'CRUDE', 'ENERGY', 'GAS', 'OPEC', 'PETROLEUM', 'STRAIT OF HORMUZ', 'SAUDI', 'DRILLING', 'MIDDLE EAST', 'IRAN', 'ATTACKS', 'STRAIT'],
      tickers: ['COP', 'XOM', 'CVX', 'FANG', 'VLO'],
    },
    {
      keywords: ['CHIP', 'SEMICONDUCTOR', 'GPU', 'FOUNDRY', 'TSMC', 'AMD', 'INTEL', 'ASML', 'NVIDIA'],
      tickers: ['NVDA', 'AMD', 'TSM', 'AVGO', 'QCOM', 'INTC', 'ASML'],
    },
    {
      keywords: ['RETAIL', 'COMMERCE', 'SHOP', 'CONSUMER', 'STORE', 'WALMART', 'AMAZON', 'COSTCO'],
      tickers: ['AMZN', 'WMT', 'TGT', 'COST', 'HD'],
    },
    {
      keywords: ['FED', 'INTEREST', 'RATE', 'INFLATION', 'TREASURY', 'YIELD', 'BANK', 'FINANCE', 'FEDERAL RESERVE', 'WALL STREET'],
      tickers: ['JPM', 'BAC', 'MS', 'GS', 'C', 'WFC'],
    },
    {
      keywords: ['PHARMA', 'DRUG', 'VACCINE', 'HEALTHCARE', 'BIOTECH', 'MEDICINE', 'CANCER', 'GLP-1'],
      tickers: ['LLY', 'JNJ', 'PFE', 'MRK', 'ABBV', 'AMGN'],
    },
    {
      keywords: ['DEFENSE', 'MILITARY', 'PENTAGON', 'AEROSPACE', 'WEAPON', 'WAR', 'CONFLICT', 'MISSILE'],
      tickers: ['LMT', 'RTX', 'GD', 'NOC', 'BA'],
    },
  ];

  categoryKeywords.forEach(({ keywords, tickers }) => {
    if (keywords.some((kw) => new RegExp(`\\b${escapeRegExp(kw)}\\b`).test(upperText))) {
      tickers.forEach((t) => found.add(t));
    }
  });

  if (found.size === 0) {
    return [];
  }

  return Array.from(found);
}

export interface TickerSentimentScreenData {
  ticker: string;
  companyName: string;
  sectorName: string | null;
  classification: 'BULLISH' | 'NEUTRAL' | 'BEARISH' | 'INSUFFICIENT DATA';
  score: number | null;
  headlinePoints: HeadlineSentimentPoint[];
  pullQuote: SectorPullQuote | null;
  performance: TickerPricePerformance | null;
  performanceLoading?: boolean;
}

export function buildTickerSentimentScreen(params: {
  ticker: string;
  companyName?: string;
  tickerArticles: NewsItem[];
  sectorSentiment: SectorSentimentIndicator | null;
  performance: TickerPricePerformance | null;
  performanceLoading?: boolean;
}): TickerSentimentScreenData {
  const sym = params.ticker.toUpperCase().trim();
  const sectorName = params.sectorSentiment?.name ?? getPrimarySectorForTicker(sym);
  const analyzed = analyzeDailyMarketSentiment(params.tickerArticles);

  // Use the non-headline price-performance sentiment methodology
  const perf = params.performance;
  const priceScore = perf
    ? computeEtfScore({
        primary: {
          return1D: perf.return1D,
          return5D: perf.return5D,
          return1M: perf.return1M,
          rs1D: null,
          rs5D: null,
          rs1M: null,
        },
        confirmation: 'UNAVAILABLE',
      })
    : null;

  let classification: TickerSentimentScreenData['classification'] = 'INSUFFICIENT DATA';
  let score: number | null = null;

  if (priceScore !== null) {
    score = clamp(Math.round(priceScore), 0, 100);
    if (score >= 58) classification = 'BULLISH';
    else if (score <= 42) classification = 'BEARISH';
    else classification = 'NEUTRAL';
  }

  // Pick featured article from ticker-specific news first, falling back to sector pullQuote
  const tickerPullQuote =
    analyzed.sectors.find((s) => s.pullQuote)?.pullQuote ||
    (params.tickerArticles.length > 0
      ? {
          text: params.tickerArticles[0].title,
          isHeadlineOnly: true,
          source: params.tickerArticles[0].source || '',
          time: params.tickerArticles[0].time || '',
          publishedAt: params.tickerArticles[0].publishedAt,
          url: params.tickerArticles[0].url,
        }
      : null);

  return {
    ticker: sym,
    companyName: (params.companyName || sym).toUpperCase(),
    sectorName,
    classification,
    score,
    headlinePoints: analyzed.headlinePoints,
    pullQuote: tickerPullQuote,
    performance: params.performance,
    performanceLoading: params.performanceLoading,
  };
}

export const SECTORS_WITH_ETF_PROXY = new Set([
  'BROAD MARKET',
  'TECHNOLOGY',
  'AI',
  'SEMICONDUCTORS',
  'FINANCIALS',
  'HEALTHCARE',
  'ENERGY',
  'INDUSTRIALS',
  'CONSUMER & RETAIL',
  'CONSUMER STAPLES',
  'UTILITIES',
  'MATERIALS',
  'REAL ESTATE',
  'COMMUNICATION SERVICES',
  'CRYPTO & DIGITAL ASSETS',
  'INTERNATIONAL MARKETS',
  'MACRO & RATES',
  'COMMODITIES',
]);

export function computeCompositeSentiment(
  etfSignal: EtfSignalInput | null | undefined,
  _newsScoreInput: number | null,
  _newsConfidence: SentimentConfidence
): CompositeSentimentResult {
  const consensus = etfSignal?.consensus;
  const etfScore = consensus ? consensus.score : computeEtfScore(etfSignal);

  if (etfScore === null) {
    return {
      classification: 'INSUFFICIENT DATA',
      score: null,
      etfScore: null,
      newsScore: null,
      etfWeight: 0,
      newsWeight: 0,
      confidence: 'INSUFFICIENT',
      confidenceReason: consensus
        ? `Insufficient valid ETF exposures (${consensus.validExposures}/${consensus.minExposures} required)`
        : 'Insufficient ETF price data',
      disagreement: false,
    };
  }

  const finalScore = clamp(Math.round(etfScore), 0, 100);
  let confidence: CompositeSentimentResult['confidence'] = 'MODERATE';
  let confidenceReason = 'Multi-ETF market consensus';

  if (consensus) {
    const { validExposures, totalExposures, agreementCount, agreementDirection } = consensus;
    const agreeRatio = validExposures > 0 ? agreementCount / validExposures : 0;
    if (validExposures >= 3 && agreeRatio >= 0.75) {
      confidence = 'HIGH';
      confidenceReason = `${agreementCount}/${validExposures} distinct ETF exposures agree (${agreementDirection.toLowerCase()})`;
    } else if (validExposures >= 2 && agreeRatio >= 0.5) {
      confidence = 'MODERATE';
      confidenceReason = `${agreementCount}/${validExposures} distinct ETF exposures agree (${totalExposures} configured)`;
    } else {
      confidence = 'LOW';
      confidenceReason = `Mixed ETF signals (${agreementCount}/${validExposures} agree)`;
    }
  } else if (etfSignal?.confirmation === 'DIVERGING') {
    confidence = 'LOW';
    confidenceReason = 'Primary and secondary ETFs diverging';
  }

  let classification: CompositeClassification;
  if (finalScore >= 58) {
    classification = 'BULLISH';
  } else if (finalScore <= 42) {
    classification = 'BEARISH';
  } else {
    classification = 'NEUTRAL';
  }

  return {
    classification,
    score: finalScore,
    etfScore: finalScore,
    newsScore: null,
    etfWeight: 1.0,
    newsWeight: 0.0,
    confidence,
    confidenceReason,
    disagreement: false,
  };
}

export function computeIntradayPriceSentiment(
  etfPoints: Array<{ rawScore: number; sentiment?: HeadlineSentiment }> | null | undefined,
  sessionLabel: 'TODAY' | 'LAST SESSION' = 'TODAY'
): CompositeSentimentResult {
  if (!etfPoints || etfPoints.length === 0) {
    return {
      classification: 'INSUFFICIENT DATA',
      score: null,
      etfScore: null,
      newsScore: null,
      etfWeight: 0,
      newsWeight: 0,
      confidence: 'INSUFFICIENT',
      confidenceReason: 'No intraday ETF observations',
      disagreement: false,
    };
  }

  const latest = etfPoints[etfPoints.length - 1];
  const latestPct = latest.rawScore * 1.5;
  const score = Math.round(clamp(50 + (latestPct / 2.5) * 40, 0, 100));

  let classification: CompositeClassification;
  if (score >= 58) classification = 'BULLISH';
  else if (score <= 42) classification = 'BEARISH';
  else classification = 'NEUTRAL';

  // Evaluate intraday data sufficiency, directional consistency, and freshness
  const latestSign = latest.rawScore > 0.05 ? 1 : latest.rawScore < -0.05 ? -1 : 0;
  const sameDirCount =
    latestSign === 0
      ? etfPoints.filter((p) => Math.abs(p.rawScore) <= 0.15).length
      : etfPoints.filter((p) => (latestSign > 0 ? p.rawScore > 0 : p.rawScore < 0)).length;
  const consistency = sameDirCount / etfPoints.length;

  let confidence: CompositeSentimentResult['confidence'] = 'LOW';
  let confidenceReason = 'Limited intraday observations';

  if (etfPoints.length < 3) {
    confidence = 'LOW';
    confidenceReason = 'Limited intraday observations';
  } else if (sessionLabel === 'LAST SESSION') {
    confidence = consistency >= 0.5 ? 'MODERATE' : 'LOW';
    confidenceReason = 'Prior trading session data';
  } else if (etfPoints.length >= 8 && consistency >= 0.7) {
    confidence = 'HIGH';
    confidenceReason = 'Consistent intraday price direction';
  } else if (etfPoints.length >= 4 && consistency >= 0.5) {
    confidence = 'MODERATE';
    confidenceReason = 'Developing intraday direction';
  } else {
    confidence = 'LOW';
    confidenceReason = 'Inconsistent intraday price action';
  }

  return {
    classification,
    score,
    etfScore: score,
    newsScore: null,
    etfWeight: 1.0,
    newsWeight: 0.0,
    confidence,
    confidenceReason,
    disagreement: false,
  };
}
