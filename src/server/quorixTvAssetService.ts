import type { GoogleGenAI } from '@google/genai';
import {
  isKnownRegistrySingleWordCompany,
  resolvePreferredCompanyEntry,
} from './quorixTvCompanyRegistry';

export type AssetCategory = 'STOCK' | 'ETF' | 'FUND' | 'CRYPTO';
export type AssetRelevance = 'PRIMARY' | 'SECONDARY' | 'MENTIONED';

export interface IdentifiedAssetRaw {
  symbol: string;
  name: string;
  category: AssetCategory;
  relevance: AssetRelevance;
  provenance?: CandidateWithProvenance;
}

export type RejectionReason =
  | 'ordinary_word'
  | 'person_name'
  | 'unrelated_company_match'
  | 'fund_or_etf_mismatch'
  | 'ambiguous_ticker'
  | 'insufficient_context'
  | 'no_source_evidence'
  | 'invalid_market_data';

export interface CandidateDiagnostic {
  candidate: string;
  symbol?: string;
  source: 'title' | 'description' | 'transcript';
  method: 'explicit_ticker' | 'crypto_alias' | 'company_name';
  excerpt: string;
  qualified: boolean;
  rejectionReason?: RejectionReason;
}

export interface QuorixTvAsset extends IdentifiedAssetRaw {
  price: number | null;
  change: number | null;
  changePercent: number | null;
  sparkline: number[];
}

export interface ProgressiveTranscriptAsset extends QuorixTvAsset {
  timestampSeconds: number;
}

export interface TranscriptSegment {
  text: string;
  startSeconds: number;
}

export interface QuorixTvAssetsResult {
  videoId: string;
  status: 'ok' | 'unavailable' | 'error';
  assets: QuorixTvAsset[];
  message?: string;
}

export interface YouTubeVideoMetadata {
  videoId: string;
  title: string;
  description: string;
  tags: string[];
  channelTitle: string;
  categoryId?: string;
  publishedAt?: string;
}

const METADATA_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const RESOLUTION_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const IDENTIFICATION_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const QUOTE_CACHE_TTL_MS = 60 * 1000; // 60 seconds

const metadataCache = new Map<string, { data: YouTubeVideoMetadata; timestamp: number }>();
const transcriptSegmentsCache = new Map<string, { segments: TranscriptSegment[]; timestamp: number }>();
const captionSegmentsCache = new Map<
  string,
  { segments: TranscriptSegment[]; available: boolean; timestamp: number }
>();
const CAPTION_UNAVAILABLE_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour negative cache
const resolutionCache = new Map<string, { asset: IdentifiedAssetRaw | null; timestamp: number }>();
const IDENTIFICATION_CACHE_VERSION = 'v3';
const identificationCache = new Map<
  string,
  { status: 'ok' | 'unavailable' | 'error'; assets: IdentifiedAssetRaw[]; message?: string; timestamp: number }
>();
const quoteCache = new Map<
  string,
  { price: number; change: number; changePercent: number; sparkline: number[]; timestamp: number }
>();

const FALSE_POSITIVE_SYMBOLS = new Set([
  'A', 'I', 'IT', 'ON', 'AT', 'IN', 'IS', 'TO', 'OF', 'OR', 'AS', 'BY', 'BE', 'DO', 'GO',
  'HE', 'IF', 'ME', 'MY', 'NO', 'SO', 'UP', 'US', 'WE', 'ALL', 'AND', 'ARE', 'BIG', 'BUT',
  'CAN', 'CEO', 'CFO', 'CPI', 'DAY', 'DOW', 'ETF', 'FED', 'FOR', 'GDP', 'GET', 'HAS', 'HER',
  'HIM', 'HIS', 'HOW', 'IPO', 'ITS', 'LET', 'LOW', 'MAN', 'MAY', 'NEW', 'NOT', 'NOW', 'OFF',
  'OLD', 'ONE', 'OUR', 'OUT', 'OWN', 'PUT', 'RAN', 'RED', 'RUN', 'SAW', 'SAY', 'SEC', 'SEE',
  'SET', 'SHE', 'THE', 'TOO', 'TOP', 'TWO', 'USE', 'WAR', 'WAS', 'WAY', 'WHO', 'WHY', 'WIN',
  'YES', 'YET', 'YOU', 'AI', 'UK', 'EU', 'USD', 'EUR', 'GBP', 'JPY', 'CNY', 'TV', 'LIVE',
  'SP', 'NYSE', 'NASDAQ', 'STAX',
]);

const PRIVATE_COMPANY_NAMES_OR_TICKERS = new Set<string>([]);

function isPrivateCompanyInstrument(candidate: string, symbol: string, name: string): boolean {
  const c = candidate.trim().toLowerCase();
  const s = symbol.trim().toLowerCase();
  const n = name.trim().toLowerCase();
  return (
    PRIVATE_COMPANY_NAMES_OR_TICKERS.has(c) ||
    PRIVATE_COMPANY_NAMES_OR_TICKERS.has(s) ||
    PRIVATE_COMPANY_NAMES_OR_TICKERS.has(n)
  );
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'why', 'how', 'what', 'when', 'where', 'who', 'which',
  'are', 'is', 'was', 'were', 'will', 'would', 'could', 'should', 'can', 'may', 'might',
  'call', 'calls', 'off', 'talks', 'talk', 'merger', 'deal', 'blockbuster', 'stock', 'stocks',
  'market', 'markets', 'leading', 'higher', 'lower', 'outlook', 'preview', 'watch', 'live',
  'breaking', 'update', 'today', 'news', 'amid', 'after', 'before', 'over', 'under', 'into',
  'from', 'about', 'more', 'most', 'some', 'many', 'such', 'than', 'then', 'this', 'that',
  'these', 'those', 'their', 'there', 'here', 'just', 'only', 'also', 'even', 'back', 'says',
  'say', 'said', 'new', 'big', 'top', 'best', 'worst', 'first', 'last', 'next', 'week',
  'month', 'year', 'years', 'day', 'days', 'time', 'semiconductor', 'tech', 'energy',
  'financial', 'finance', 'bloomberg', 'cnbc', 'reuters', 'yahoo', 'television', 'video',
  'subscribe', 'channel', 'follow', 'share', 'like', 'comment', 'headed', 'moving', 'shares',
  'slide', 'rally', 'surge', 'drop', 'fall', 'rise', 'gains', 'losses', 'report', 'reports',
  'earnings', 'quarter', 'q1', 'q2', 'q3', 'q4', '2024', '2025', '2026', '2027',
  'china', 'chinese', 'america', 'american', 'europe', 'european', 'britain', 'british',
  'japan', 'japanese', 'india', 'indian', 'russia', 'russian', 'ukraine', 'israel',
  'taiwan', 'korea', 'korean', 'canada', 'canadian', 'mexico', 'mexican', 'germany',
  'german', 'france', 'french', 'global', 'world', 'according', 'hugging', 'face',
  'openai', 'gemini', 'claude', 'chatgpt', 'frontier', 'nobody',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'jan', 'feb', 'mar', 'apr',
  'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'street',
]);

const CRYPTO_ALIASES: Record<string, { symbol: string; name: string }> = {
  bitcoin: { symbol: 'BTC', name: 'Bitcoin' },
  btc: { symbol: 'BTC', name: 'Bitcoin' },
  ethereum: { symbol: 'ETH', name: 'Ethereum' },
  eth: { symbol: 'ETH', name: 'Ethereum' },
  solana: { symbol: 'SOL', name: 'Solana' },
  sol: { symbol: 'SOL', name: 'Solana' },
  dogecoin: { symbol: 'DOGE', name: 'Dogecoin' },
  doge: { symbol: 'DOGE', name: 'Dogecoin' },
  xrp: { symbol: 'XRP', name: 'XRP' },
  ripple: { symbol: 'XRP', name: 'XRP' },
};

export async function fetchYouTubeVideoMetadata(
  videoId: string,
  fallbackTitle = ''
): Promise<YouTubeVideoMetadata> {
  const now = Date.now();
  const cached = metadataCache.get(videoId);
  if (cached && now - cached.timestamp < METADATA_CACHE_TTL_MS) {
    return cached.data;
  }

  const fallback: YouTubeVideoMetadata = {
    videoId,
    title: fallbackTitle,
    description: '',
    tags: [],
    channelTitle: '',
  };

  const apiKey = (process.env.YOUTUBE_API_KEY || '').trim();
  if (!apiKey || !videoId) {
    return fallback;
  }

  try {
    const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(
      videoId
    )}&fields=items(id,snippet(title,description,tags,channelTitle,categoryId,publishedAt))&key=${encodeURIComponent(
      apiKey
    )}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) return fallback;

    const json = (await res.json()) as {
      items?: Array<{
        snippet?: {
          title?: string;
          description?: string;
          tags?: string[];
          channelTitle?: string;
          categoryId?: string;
          publishedAt?: string;
        };
      }>;
    };

    const snippet = json?.items?.[0]?.snippet;
    if (!snippet) return fallback;

    const data: YouTubeVideoMetadata = {
      videoId,
      title: snippet.title || fallbackTitle,
      description: snippet.description || '',
      tags: Array.isArray(snippet.tags) ? snippet.tags : [],
      channelTitle: snippet.channelTitle || '',
      categoryId: snippet.categoryId,
      publishedAt: snippet.publishedAt,
    };
    metadataCache.set(videoId, { data, timestamp: now });
    return data;
  } catch {
    return fallback;
  }
}

const AMBIGUOUS_ORDINARY_WORDS = new Set([
  'target', 'zoom', 'snap', 'block', 'unity', 'match', 'charge', 'meta', 'square',
  'apple', 'amazon', 'oracle', 'ford', 'visa', 'shell', 'gap', 'best', 'coach',
  'washington', 'pearl', 'harbor', 'focus', 'bigger', 'margins', 'challenging',
  'toast', 'cava', 'robinhood',
  'great', 'people', 'good', 'best', 'first', 'next', 'open', 'true', 'real',
  'clear', 'fast', 'sure', 'full', 'free', 'early', 'late', 'major', 'minor',
  'single', 'final', 'total', 'simple', 'common', 'general', 'human', 'life',
  'power', 'money', 'health', 'care', 'food', 'water',
  'business', 'president', 'reed', 'falls', 'take', 'tape', 'blink', 'nasa',
  'step', 'turn', 'middle', 'scientists', 'bottom', 'access', 'cutting',
]);

const FINANCIAL_CONTEXT_RE =
  /\b(stock|stocks|shares|earnings|revenue|ceo|market|markets|ipo|merger|nasdaq|nyse|inc|corp|rally|rallied|slide|surge|drop|gains|guidance|quarter|valuation|invest|investor|investors|dividend|etf|fund)\b/i;

const CORPORATE_SUBJECT_CONTEXT_RE =
  /\b(ai|artificial intelligence|cloud|chip|chips|semiconductor|iphone|ipad|mac|macbook|ios|aws|prime|alexa|robot|robots|robotics|drone|drones|ev|evs|vehicle|vehicles|software|hardware|product|products|strategy|platform|app|apps|service|services|device|devices|tech|company|giant|maker|business|operations|launch|launches|launched|unveil|unveils|unveiled|announce|announces|announced|release|releases|released|build|builds|building|ship|ships|shipping|expand|expands|expanding|acquires|acquired|acquisition|antitrust|tariff|tariffs|supply chain|factory|factories|customers|users|subscribers|sales|growth|future|changing)\b/i;

export function hasFinancialContext(text: string): boolean {
  return FINANCIAL_CONTEXT_RE.test(text);
}

// Small, curated map reserved ONLY for genuine exceptions that cannot be derived
// reliably from the SEC company registry (brand vs. legal name, possessives,
// ticker preferences, or pre-IPO/alternative names).
const MANUAL_COMPANY_OVERRIDES: Record<string, string> = {
  google: 'Alphabet',
  'google llc': 'Alphabet',
  'google inc': 'Alphabet',
  schwab: 'SCHW',
  santander: 'Banco Santander',
  cigna: 'The Cigna Group',
  hershey: 'The Hershey Company',
  mcdonalds: "McDonald's Corporation",
  lufthansa: 'Deutsche Lufthansa',
  schlumberger: 'SLB',
  qorvo: 'QRVO',
  onsemi: 'ON',
  agilent: 'A',
  roku: 'ROKU',
  spacex: 'Space Exploration Technologies',
  lilly: 'Eli Lilly',
  nvidias: 'Nvidia',
  teslas: 'Tesla',
  apples: 'Apple',
  anthropic: 'ANT',
  zoom: 'ZM',
  'monday.com': 'MNDY',
  amazon: 'AMZN',
  jpmorgan: 'JPM',
};

const NON_CORPORATE_CONTEXT_NOUNS = new Set([
  'committee', 'arena', 'stadium', 'center', 'senate', 'house', 'states',
  'intelligence', 'department', 'agency', 'commission', 'board', 'court',
  'university', 'college', 'hospital', 'airport', 'bridge', 'highway',
  'rainforest', 'river', 'jungle', 'basin', 'tribe',
  'pie', 'orchard', 'cider', 'juice', 'sauce', 'tree',
]);

export interface CandidateWithProvenance {
  candidate: string;
  source: 'title' | 'description' | 'transcript';
  method: 'explicit_ticker' | 'crypto_alias' | 'company_name';
  excerpt: string;
}

const NON_COMPANY_PROPER_PHRASES = new Set([
  'silicon valley',
]);

export function extractCandidateEntities(
  text: string,
  source: 'title' | 'description' | 'transcript' = 'title'
): string[] {
  return extractCandidatesWithProvenance(text, source).map((c) => c.candidate);
}

export function isPersonEntityInContext(text: string, candidate: string): boolean {
  const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Followed by speaker/attribution/role cues (e.g. "Dan Ives Says", "Dan Ives, senior managing director", "Dan Ives of Wedbush")
  const afterRe = new RegExp(
    `\\b${escaped}\\b\\s*(?:,\\s*(?:senior|managing|executive|chief|head|director|analyst|strategist|economist|ceo|cfo|coo|cto|chair|chairman|president|founder|co-founder|partner)|\\b(?:says|said|speaks|spoke|joins|joined|explains|explained|warns|warned|notes|noted|argues|argued|believes|sees|tells|told|writes|writing)\\b|\\bof\\s+[A-Z])`,
    'i'
  );
  if (afterRe.test(text)) return true;

  // Preceded by person-role cues (e.g. "analyst Dan Ives", "interview with Dan Ives")
  const beforeRe = new RegExp(
    `\\b(?:analyst|strategist|economist|guest|host|anchor|reporter|correspondent|ceo|cfo|coo|cto|chairman|president|founder|interview\\s+with)\\s+${escaped}\\b`,
    'i'
  );
  return beforeRe.test(text);
}

export function extractCandidatesWithProvenance(
  text: string,
  source: 'title' | 'description' | 'transcript' = 'title'
): CandidateWithProvenance[] {
  if (!text || !text.trim()) return [];
  const candidates: CandidateWithProvenance[] = [];
  const seen = new Set<string>();

  const add = (
    val: string,
    method: CandidateWithProvenance['method'],
    excerpt: string
  ) => {
    const cleaned = val.trim();
    if (!cleaned || cleaned.length < 2) return;
    const key = cleaned.toLowerCase();
    if (STOP_WORDS.has(key) || seen.has(key)) return;
    if (method === 'company_name' && (NON_COMPANY_PROPER_PHRASES.has(key) || isPersonEntityInContext(text, val))) return;
    seen.add(key);
    candidates.push({ candidate: cleaned, source, method, excerpt: excerpt.slice(0, 120) });
  };

const TIMEZONE_ABBREVIATIONS = new Set([
  'ET', 'EST', 'EDT', 'CT', 'CST', 'CDT', 'MT', 'MST', 'MDT', 'PT', 'PST', 'PDT', 'UTC', 'GMT',
]);

function isTimezoneReference(text: string, matchIndex: number, matchText: string, sym: string, isBareWord: boolean): boolean {
  if (!TIMEZONE_ABBREVIATIONS.has(sym)) return false;
  // Explicit $TICKER (e.g. $ET) is always treated as a ticker
  if (matchText.startsWith('$')) return false;

  const before = text.slice(Math.max(0, matchIndex - 28), matchIndex);
  const after = text.slice(matchIndex + matchText.length, matchIndex + matchText.length + 24);

  // Preceded by clock time or time-of-day (e.g. "9:30 AM ET", "10am ET", "8:00 - 11:00 ET", "at 4 ET")
  if (/(?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|a\.?m\.?|p\.?m\.?|noon|midnight)\s*$/i.test(before)) {
    return true;
  }
  // Preceded or followed by explicit timezone / schedule words (e.g. "Eastern Time (ET)", "ET schedule")
  if (/\b(?:eastern|central|mountain|pacific|greenwich|coordinated|time|timezone|time\s+zone)\b/i.test(before)) {
    return true;
  }
  if (/^\s*(?:time|timezone|time\s+zone)\b/i.test(after)) {
    return true;
  }
  // 3-letter timezone abbreviations (EST, EDT, CST, CDT, MST, MDT, PST, PDT, UTC, GMT) as bare words
  if (isBareWord && sym.length === 3) {
    return true;
  }
  return false;
}

const TIME_PERIOD_ABBREVIATIONS = new Set(['AM', 'PM']);

function isTimePeriodReference(
  text: string,
  matchIndex: number,
  matchText: string,
  sym: string,
  isBareWord: boolean
): boolean {
  if (!TIME_PERIOD_ABBREVIATIONS.has(sym)) return false;
  // Explicit $AM / $PM is always treated as a ticker
  if (matchText.startsWith('$')) return false;

  const before = text.slice(Math.max(0, matchIndex - 32), matchIndex);
  const after = text.slice(matchIndex + matchText.length, matchIndex + matchText.length + 24);

  // Preceded by clock time or range (e.g. "8 AM", "3:30 PM", "8:00 - 11:00 AM")
  if (/(?:\d{1,2}(?::\d{2})?|noon|midnight|at|from|to|until|between)\s*[-–—]?\s*$/i.test(before)) {
    return true;
  }
  // Followed by timezone abbreviation or schedule/time words (e.g. "AM ET", "PM EST", "AM show")
  if (/^\s*(?:ET|EST|EDT|CT|CST|CDT|MT|MST|MDT|PT|PST|PDT|UTC|GMT|time|show|live|broadcast|session|bell|open|close)\b/i.test(after)) {
    return true;
  }
  // Bare AM/PM is always treated as an ordinary time-period reference (use $AM/$PM or company name for the security)
  if (isBareWord) {
    return true;
  }
  return false;
}

  // 1. Explicit $TICKER, (EXCHANGE: TICKER), (TICKER) in editorial text, or bare uppercase ticker in title
  const tickerRegex =
    source === 'title'
      ? /\$([A-Z]{1,5})\b|\((?:NASDAQ|NYSE|AMEX|CBOE)?\s*:?\s*([A-Z]{2,5})\)|\b([A-Z]{2,5})\b/g
      : /\$([A-Z]{1,5})\b|\((?:NASDAQ|NYSE|AMEX|CBOE)?\s*:?\s*([A-Z]{2,5})\)/g;
  let m: RegExpExecArray | null;
  while ((m = tickerRegex.exec(text)) !== null) {
    const sym = (m[1] || m[2] || m[3] || '').toUpperCase();
    const isBareTitleJdVance =
      Boolean(m[3]) &&
      sym === 'JD' &&
      /^\s+Vance\b/i.test(text.slice(m.index + m[0].length, m.index + m[0].length + 24));
    if (
      sym &&
      !isBareTitleJdVance &&
      !FALSE_POSITIVE_SYMBOLS.has(sym) &&
      !STOP_WORDS.has(sym.toLowerCase()) &&
      !isTimezoneReference(text, m.index, m[0], sym, Boolean(m[3])) &&
      !isTimePeriodReference(text, m.index, m[0], sym, Boolean(m[3]))
    ) {
      // Skip bare uppercase 2-letter US state/DC abbreviations after a comma
      // (e.g., "WASHINGTON, DC", "Austin, TX") or "Washington DC" without a comma.
      // Explicitly formatted tickers ($NVDA, (NYSE: ET)) and comma-separated ticker
      // lists (e.g., "EXTR, PLTR, ANET") must never be skipped.
      if (Boolean(m[3])) {
        const beforeToken = text.slice(Math.max(0, m.index - 24), m.index);
        if (
          sym.length === 2 &&
          /^(?:AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)$/.test(sym) &&
          (/(?:[A-Z][a-z]+|[a-z]{2,}),\s*$/.test(beforeToken) || /[A-Z]{6,},\s*$/.test(beforeToken))
        ) {
          continue;
        }
        if (sym === 'DC' && /\bWashington\s+$/i.test(beforeToken)) continue;
      }
      add(sym, 'explicit_ticker', m[0]);
    }
  }

  // 2. Crypto keywords
  const lower = text.toLowerCase();
  for (const key of Object.keys(CRYPTO_ALIASES)) {
    if (new RegExp(`\\b${key}\\b`, 'i').test(lower)) {
      add(key, 'crypto_alias', key);
    }
  }

  // 3. Company name candidates:
  //    - Known single-word companies (subject to AMBIGUOUS_ORDINARY_WORDS + hasFinancialContext)
  //    - Multi-word proper-noun phrases (e.g., "Goldman Sachs", "Beyond Meat", "Standard Lithium")
  //    - Never arbitrary single capitalized words (eliminates Sunshine, Capitol, Jack, Hour, Hello, etc.)
  if (source === 'title' || source === 'transcript') {
    const words = text.replace(/[^\w\s&.-]/g, ' ').split(/[\s\-\/–—]+/).filter(Boolean);
    const contextOk = hasFinancialContext(text) || CORPORATE_SUBJECT_CONTEXT_RE.test(text);
    for (let i = 0; i < words.length; i++) {
      const w1 = words[i];
      if (/^[A-Z][a-zA-Z0-9&.]{2,20}$/.test(w1) && !STOP_WORDS.has(w1.toLowerCase()) && !FALSE_POSITIVE_SYMBOLS.has(w1.toUpperCase())) {
        const w1Lower = w1.toLowerCase();
        const nextWordLower = i + 1 < words.length ? words[i + 1].toLowerCase().replace(/[^a-z]/g, '') : '';
        const isPossessiveInTitle =
          source === 'title' && new RegExp(`\\b${w1.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:'s|’s)\\b`).test(text);
        if (
          (MANUAL_COMPANY_OVERRIDES[w1Lower] || isKnownRegistrySingleWordCompany(w1Lower)) &&
          !NON_CORPORATE_CONTEXT_NOUNS.has(nextWordLower)
        ) {
          if (!(AMBIGUOUS_ORDINARY_WORDS.has(w1Lower) && !contextOk && !isPossessiveInTitle)) {
            add(w1, 'company_name', w1);
          }
        }
        if (i + 2 < words.length) {
          const w2 = words[i + 1];
          const w3 = words[i + 2];
          const w3Lower = w3.toLowerCase().replace(/[^a-z]/g, '');
          if (
            /^[A-Z][a-zA-Z0-9&.]{2,20}$/.test(w2) &&
            /^[A-Z][a-zA-Z0-9&.]{2,20}$/.test(w3) &&
            !STOP_WORDS.has(w3Lower) &&
            !NON_CORPORATE_CONTEXT_NOUNS.has(w3Lower)
          ) {
            const phrase3 = `${w1} ${w2} ${w3}`;
            const excerpt3 = source === 'transcript' ? text.slice(0, 140) : phrase3;
            add(phrase3, 'company_name', excerpt3);
          }
        }
        if (i + 1 < words.length) {
          const w2 = words[i + 1];
          const w3Raw = i + 2 < words.length ? words[i + 2] : '';
          const w3Lower = w3Raw.toLowerCase().replace(/[^a-z]/g, '');
          const w3IsCapitalizedContextNoun =
            /^[A-Z]/.test(w3Raw) && NON_CORPORATE_CONTEXT_NOUNS.has(w3Lower);
          if (
            /^[A-Z][a-zA-Z0-9&.]{2,20}$/.test(w2) &&
            !STOP_WORDS.has(w2.toLowerCase()) &&
            !NON_CORPORATE_CONTEXT_NOUNS.has(w1Lower) &&
            !NON_CORPORATE_CONTEXT_NOUNS.has(w2.toLowerCase()) &&
            !w3IsCapitalizedContextNoun
          ) {
            const phrase = `${w1} ${w2}`;
            const excerpt = source === 'transcript' ? text.slice(0, 140) : phrase;
            add(phrase, 'company_name', excerpt);
          }
        }
      }
    }
  }

  return candidates.slice(0, 15);
}

function provenanceRank(p?: CandidateWithProvenance): number {
  if (!p) return -1;
  const srcScore = p.source === 'title' ? 30 : p.source === 'description' ? 20 : 10;
  const methodScore = p.method === 'explicit_ticker' ? 3 : p.method === 'crypto_alias' ? 2 : 1;
  return srcScore + methodScore;
}

export function attachCandidateProvenance(
  asset: IdentifiedAssetRaw,
  candidate: CandidateWithProvenance
): IdentifiedAssetRaw {
  if (provenanceRank(asset.provenance) >= provenanceRank(candidate)) {
    return asset;
  }
  return {
    ...asset,
    provenance: candidate,
  };
}

export async function resolveEntityToInstrument(
  candidate: string,
  relevance: AssetRelevance,
  method: CandidateWithProvenance['method'] = 'company_name'
): Promise<IdentifiedAssetRaw | null> {
  const trimmed = candidate.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (lower === 'anthropic') {
    return { symbol: 'ANT', name: 'Anthropic', category: 'STOCK', relevance };
  }
  if (CRYPTO_ALIASES[lower]) {
    const c = CRYPTO_ALIASES[lower];
    return { symbol: c.symbol, name: c.name, category: 'CRYPTO', relevance };
  }

  const cacheKey = lower;
  const now = Date.now();
  const cached = resolutionCache.get(cacheKey);
  if (cached && now - cached.timestamp < RESOLUTION_CACHE_TTL_MS) {
    return cached.asset ? { ...cached.asset, relevance } : null;
  }

  try {
    // 1. Manual company overrides (highest priority)
    const overrideTarget = MANUAL_COMPANY_OVERRIDES[lower];
    // 2. Local SEC company registry (when no manual override exists and method is company_name)
    const registryEntry =
      !overrideTarget && method === 'company_name'
        ? resolvePreferredCompanyEntry(trimmed)
        : null;

    if (
      registryEntry &&
      !FALSE_POSITIVE_SYMBOLS.has(registryEntry.ticker) &&
      !isPrivateCompanyInstrument(trimmed, registryEntry.ticker, registryEntry.name)
    ) {
      const asset: IdentifiedAssetRaw = {
        symbol: registryEntry.ticker,
        name: registryEntry.name,
        category: 'STOCK',
        relevance,
      };
      resolutionCache.set(cacheKey, { asset, timestamp: now });
      return asset;
    }

    // 3. Existing Yahoo Finance search fallback
    const aliasTarget = overrideTarget;
    const isAliasTicker = Boolean(aliasTarget && /^[A-Z]{1,5}$/.test(aliasTarget));
    const queryTerm = aliasTarget || trimmed;
    const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      queryTerm
    )}&quotesCount=5&newsCount=0`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      quotes?: Array<{
        symbol?: string;
        shortname?: string;
        longname?: string;
        quoteType?: string;
      }>;
    };

    const quotes = (data?.quotes ?? []).sort((a, b) => {
      const rank = (qt?: string) => (qt === 'EQUITY' ? 0 : qt === 'CRYPTOCURRENCY' ? 1 : qt === 'ETF' ? 2 : 3);
      return rank(a.quoteType?.toUpperCase()) - rank(b.quoteType?.toUpperCase());
    });
    for (const q of quotes) {
      const qt = (q.quoteType || '').toUpperCase();
      if (qt !== 'EQUITY' && qt !== 'ETF' && qt !== 'MUTUALFUND' && qt !== 'CRYPTOCURRENCY') {
        continue;
      }

      const rawSym = (q.symbol || '').toUpperCase().trim();
      const sym = rawSym.replace(/-USD$/, '');
      if (
        !sym ||
        (!isAliasTicker && FALSE_POSITIVE_SYMBOLS.has(sym)) ||
        (isAliasTicker && sym !== aliasTarget) ||
        !/^[A-Z0-9-]{1,6}$/.test(sym) ||
        /-P[A-Z]?$/i.test(sym)
      ) {
        continue;
      }

      if (qt === 'CRYPTOCURRENCY' && method === 'company_name' && !CRYPTO_ALIASES[lower]) {
        continue;
      }

      const assetName = q.longname || q.shortname || sym;
      const isFundOrEtf =
        qt === 'ETF' ||
        qt === 'MUTUALFUND' ||
        /\b(?:etf|etn|fund|trust|autocallable|mutual fund|index fund)\b/i.test(assetName);
      const candidateIndicatesFund = /\b(etf|fund|trust|index|ishares|spdr|vanguard|invesco|ark)\b/i.test(
        trimmed
      );
      if (isFundOrEtf && method === 'company_name' && !candidateIndicatesFund) {
        continue;
      }

      const shortLower = (q.shortname || '').toLowerCase();
      const longLower = (q.longname || '').toLowerCase();
      const exactSym = method === 'explicit_ticker' && sym === trimmed.toUpperCase();
      const searchTarget = (MANUAL_COMPANY_OVERRIDES[lower] || lower).toLowerCase();
      const startsWithWordRe = new RegExp(`^${searchTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      const startsWithCompany =
        startsWithWordRe.test(shortLower) || startsWithWordRe.test(longLower);
      const nameMatch =
        Boolean(MANUAL_COMPANY_OVERRIDES[lower]) ||
        (searchTarget.length >= 4 && startsWithCompany);

      if (!exactSym && !nameMatch) {
        continue;
      }

      if (qt === 'EQUITY' && isPrivateCompanyInstrument(trimmed, sym, assetName)) {
        continue;
      }

      const category: AssetCategory =
        qt === 'ETF'
          ? 'ETF'
          : qt === 'MUTUALFUND'
          ? 'FUND'
          : qt === 'CRYPTOCURRENCY'
          ? 'CRYPTO'
          : 'STOCK';

      const asset: IdentifiedAssetRaw = {
        symbol: sym,
        name: q.longname || q.shortname || sym,
        category,
        relevance,
      };
      resolutionCache.set(cacheKey, { asset, timestamp: now });
      return asset;
    }

    // Narrow direct-ticker fallback when Yahoo search misses an explicit ticker or verified ticker alias
    const isExplicitTicker = method === 'explicit_ticker' && /^[A-Z]{1,5}$/.test(trimmed.toUpperCase());
    if (isExplicitTicker || isAliasTicker) {
      const fallbackSym = isAliasTicker ? aliasTarget! : trimmed.toUpperCase();
      if (isAliasTicker || (!FALSE_POSITIVE_SYMBOLS.has(fallbackSym) && !STOP_WORDS.has(fallbackSym.toLowerCase()))) {
        try {
          const chartUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
            fallbackSym
          )}?range=1d&interval=1d`;
          const chartRes = await fetch(chartUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(5_000),
          });
          if (chartRes.ok) {
            const chartData = (await chartRes.json()) as {
              chart?: {
                result?: Array<{
                  meta?: {
                    symbol?: string;
                    instrumentType?: string;
                    shortName?: string;
                    longName?: string;
                    regularMarketPrice?: number;
                  };
                }>;
              };
            };
            const meta = chartData?.chart?.result?.[0]?.meta;
            const metaSym = (meta?.symbol || '').toUpperCase().trim();
            const metaType = (meta?.instrumentType || '').toUpperCase();
            const metaName = (meta?.longName || meta?.shortName || '').trim();
            const metaPrice = meta?.regularMarketPrice;
            const isPreferredOrFund =
              /\b(?:depo|depositary|preferred|pfd|etf|etn|fund|trust|mutual fund|index fund)\b/i.test(metaName);
            if (
              metaSym === fallbackSym &&
              metaType === 'EQUITY' &&
              metaName.length > 0 &&
              typeof metaPrice === 'number' &&
              Number.isFinite(metaPrice) &&
              metaPrice > 0 &&
              !isPreferredOrFund &&
              !isPrivateCompanyInstrument(trimmed, fallbackSym, metaName)
            ) {
              const asset: IdentifiedAssetRaw = {
                symbol: fallbackSym,
                name: metaName,
                category: 'STOCK',
                relevance,
              };
              resolutionCache.set(cacheKey, { asset, timestamp: now });
              return asset;
            }
          }
        } catch {
          // Ignore fallback network/parse errors and fall through to null
        }
      }
    }

    resolutionCache.set(cacheKey, { asset: null, timestamp: now });
    return null;
  } catch {
    return null;
  }
}

async function resolveCandidates(
  candidates: string[],
  relevance: AssetRelevance
): Promise<IdentifiedAssetRaw[]> {
  const resolved = await Promise.all(
    candidates.map((c) => {
      const method: CandidateWithProvenance['method'] = /^[A-Z]{2,5}$/.test(c.trim())
        ? 'explicit_ticker'
        : 'company_name';
      return resolveEntityToInstrument(c, relevance, method);
    })
  );
  const seen = new Set<string>();
  const out: IdentifiedAssetRaw[] = [];
  for (const item of resolved) {
    if (item && !seen.has(item.symbol)) {
      seen.add(item.symbol);
      out.push(item);
    }
  }
  return out;
}

export function isIbdChannel(channelTitle?: string): boolean {
  if (!channelTitle) return false;
  return /\binvestor['’]?s\s+business\s+daily\b|\bIBD\b/i.test(channelTitle);
}

export function shouldExcludeIbdBroadcasterTicker(
  symbol: string,
  channelTitle?: string,
  contextText?: string
): boolean {
  if (symbol.toUpperCase() !== 'IBD') return false;
  if (!isIbdChannel(channelTitle)) return false;
  return !/\binspire\s+corporate\s+bond\b/i.test(contextText || '');
}

export function isMorningstarChannel(channelTitle?: string): boolean {
  if (!channelTitle) return false;
  return /\bmorningstar\b/i.test(channelTitle);
}

export function shouldExcludeMorningstarBroadcasterTicker(
  symbol: string,
  channelTitle?: string,
  contextText?: string
): boolean {
  if (symbol.toUpperCase() !== 'MORN') return false;
  if (!isMorningstarChannel(channelTitle)) return false;
  return !/(?:\$MORN\b|\((?:NASDAQ\s*:)?\s*MORN\)|\bmorningstar\s+(?:stock|shares)\b)/i.test(
    contextText || ''
  );
}

export function shouldExcludeBareTwoLetterSpeakerPrefix(
  asset: IdentifiedAssetRaw,
  title: string,
  description: string
): boolean {
  const sym = asset.symbol.toUpperCase();
  if (!/^[A-Z]{2}$/.test(sym)) return false;
  // Must appear as a bare leading "XX: " prefix in the title (not $XX or (XX))
  const leadingPrefixRe = new RegExp(`^\\s*${sym}\\s*:`);
  if (!leadingPrefixRe.test(title)) return false;

  const fullText = `${title}\n${description}`;
  // Explicitly formatted ticker ($KG, (KG), (NYSE: KG)) anywhere always wins
  const explicitTickerRe = new RegExp(
    `\\$${sym}\\b|\\((?:NASDAQ|NYSE|AMEX|CBOE)?\\s*:?\\s*${sym}\\)`,
    'i'
  );
  if (explicitTickerRe.test(fullText)) return false;

  // Check whether the resolved company name is actually supported by context
  const primaryCompanyWord = (asset.name || '')
    .split(/\s+/)[0]
    ?.replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
  if (
    primaryCompanyWord &&
    primaryCompanyWord.length >= 3 &&
    new RegExp(`\\b${primaryCompanyWord}\\b`, 'i').test(fullText)
  ) {
    return false;
  }

  // Exclude when used as a speaker/guest reference in the description,
  // or when there is no supporting company-name context at all.
  return true;
}

export function stripPublisherBrandReferences(text: string): string {
  const outlets =
    '(?:The\\s+)?(?:New York Times|NYT|CNBC|Bloomberg|Reuters|Wall Street Journal|WSJ|Financial Times|FT|BBC|CNN|Fox Business|Yahoo Finance|Barron[\'’]s|MarketWatch|Morningstar|Investor[\'’]?s\\s+Business\\s+Daily|IBD)';
  return text
    .replace(/\bFox\s+Business(?:'s|’s)?\b/gi, '')
    .replace(/\|\s*FT\b/gi, '')
    .replace(/\bFT\s+(?:Rethink|Edit|Weekend|Live|News|Journalism|Content|Video|Podcast|Opinion|Lex|Alphaville|Money|Markets|Tech|Film|Series)\b/gi, '')
    .replace(/\b(?:The\s+)?FT(?:['’]s)?\b(?=\s+(?:journalism|content|correspondent|reporter|editor|columnist|video|podcast|newsletter|subscription)|['’]s\b)/gi, '')
    // Trailing/delimited source attribution (e.g. "...: NYT", "... | Reuters", "... - Bloomberg")
    .replace(new RegExp(`(?:[:|\\-–—]\\s*${outlets})\\s*$`, 'gi'), '')
    // Reporting/attribution phrases (e.g. "The New York Times reports", "according to Reuters", "a CNBC report")
    .replace(new RegExp(`\\b${outlets}\\s+(?:reports?|reported|reporting|says|said|writes|wrote|finds|found|reveals|revealed|article|story|investigation|exclusive|interview)\\b`, 'gi'), '')
    .replace(new RegExp(`\\b(?:according\\s+to|reported\\s+by|per|via|from)\\s+${outlets}\\b`, 'gi'), '')
    .replace(new RegExp(`\\ba\\s+${outlets}\\s+report\\b`, 'gi'), '');
}

export async function identifyAssetsFromMetadata(
  meta: YouTubeVideoMetadata
): Promise<IdentifiedAssetRaw[]> {
  const merged = new Map<string, IdentifiedAssetRaw>();

  // 1. Title (highest priority)
  const titleCandidates = extractCandidateEntities(stripPublisherBrandReferences(meta.title)).filter(
    (c) => !new RegExp(`(?::|—|-|,)\\s*${c.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}'s\\s+[A-Z][a-z]+\\s+[A-Z][a-z]+`, 'i').test(meta.title)
  );
  const titleAssets = await resolveCandidates(titleCandidates, 'PRIMARY');
  for (const a of titleAssets) merged.set(a.symbol, a);

  // 2. Description (secondary — strip promotional/URL boilerplate)
  if (meta.description) {
    const cleanDesc = meta.description
      .split('\n')
      .filter((line) => !/https?:\/\/|subscribe|follow us|podcast|newsletter|@/i.test(line))
      .slice(0, 6)
      .join(' ');
    const descText = stripPublisherBrandReferences(cleanDesc.slice(0, 800));
    const descWithProvenance = extractCandidatesWithProvenance(descText, 'description');
    const descHasFinance = hasFinancialContext(descText);
    const descCandidates = descWithProvenance
      .filter((c) => {
        if (CRYPTO_ALIASES[c.candidate.toLowerCase()]) return true;
        if (c.method === 'explicit_ticker') {
          // Explicitly formatted tickers ($TICKER, (TICKER), (EXCHANGE: TICKER)) are always allowed;
          // bare uppercase 2-5 letter acronyms in descriptions require financial context.
          const isExplicitlyFormatted =
            c.excerpt.startsWith('$') || c.excerpt.startsWith('(') || c.excerpt.includes(':');
          return isExplicitlyFormatted || descHasFinance;
        }
        return false;
      })
      .map((c) => c.candidate);
    const descAssets = await resolveCandidates(descCandidates, 'SECONDARY');
    for (const a of descAssets) {
      if (!merged.has(a.symbol)) merged.set(a.symbol, a);
    }
  }

  const fullContextText = `${meta.title}\n${meta.description || ''}`;
  return Array.from(merged.values())
    .filter((a) => !shouldExcludeIbdBroadcasterTicker(a.symbol, meta.channelTitle, fullContextText))
    .filter((a) => !shouldExcludeMorningstarBroadcasterTicker(a.symbol, meta.channelTitle, fullContextText))
    .filter((a) => !shouldExcludeBareTwoLetterSpeakerPrefix(a, meta.title, meta.description || ''))
    .slice(0, 10);
}

const XML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
};

function decodeXmlEntities(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|apos);|&#(\d+);/gi, (match, code) => {
    if (code !== undefined) {
      const num = parseInt(code, 10);
      return Number.isFinite(num) && num >= 0 && num <= 0x10ffff
        ? String.fromCodePoint(num)
        : match;
    }
    return XML_ENTITY_MAP[match.toLowerCase()] ?? match;
  });
}

export async function fetchYouTubeTranscriptSegments(videoId: string): Promise<TranscriptSegment[]> {
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return [];
  }

  const now = Date.now();
  const cached = transcriptSegmentsCache.get(videoId);
  if (cached && now - cached.timestamp < METADATA_CACHE_TTL_MS) {
    return cached.segments;
  }

  try {
    const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'ANDROID',
            clientVersion: '20.10.38',
          },
        },
        videoId,
      }),
      signal: AbortSignal.timeout(8_000),
    });

    if (!playerRes.ok) return [];

    const playerData = (await playerRes.json()) as {
      captions?: {
        playerCaptionsTracklistRenderer?: {
          captionTracks?: Array<{
            baseUrl?: string;
            languageCode?: string;
            kind?: string;
          }>;
        };
      };
    };

    const tracks = playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!Array.isArray(tracks) || tracks.length === 0) return [];

    const preferredTrack =
      tracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr') ||
      tracks.find((t) => t.languageCode?.startsWith('en')) ||
      tracks[0];

    if (!preferredTrack?.baseUrl) return [];

    const captionRes = await fetch(preferredTrack.baseUrl, {
      headers: {
        'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip',
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (!captionRes.ok) return [];

    const xml = await captionRes.text();
    if (!xml || xml.length < 20) return [];

    const segments: TranscriptSegment[] = [];
    const tagRegex = /<(p|text)\b([^>]*)>([\s\S]*?)<\/\1>/g;
    let match: RegExpExecArray | null;
    while ((match = tagRegex.exec(xml)) !== null) {
      const attrs = match[2] || '';
      const tMatch = attrs.match(/\bt="(\d+)"/);
      const startMatch = attrs.match(/\bstart="([\d.]+)"/);
      const startSeconds = tMatch
        ? Number(tMatch[1]) / 1000
        : startMatch
        ? Number(startMatch[1])
        : 0;
      const cleaned = decodeXmlEntities(match[3].replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned) {
        segments.push({ text: cleaned, startSeconds: Number.isFinite(startSeconds) ? startSeconds : 0 });
      }
    }

    transcriptSegmentsCache.set(videoId, { segments, timestamp: now });
    return segments;
  } catch {
    return [];
  }
}

export function parseCaptionPayload(raw: string): TranscriptSegment[] {
  if (!raw || raw.length < 10) return [];
  const trimmed = raw.trim();

  // JSON3 format
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        events?: Array<{ tStartMs?: number; segs?: Array<{ utf8?: string }> }>;
      };
      if (Array.isArray(parsed.events)) {
        const segments: TranscriptSegment[] = [];
        for (const ev of parsed.events) {
          if (!Array.isArray(ev.segs)) continue;
          const text = ev.segs
            .map((s) => s.utf8 || '')
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (text) {
            segments.push({
              text,
              startSeconds: typeof ev.tStartMs === 'number' && Number.isFinite(ev.tStartMs) ? ev.tStartMs / 1000 : 0,
            });
          }
        }
        return segments;
      }
    } catch {
      // Fall through to XML/VTT parsing
    }
  }

  // WebVTT format
  if (trimmed.startsWith('WEBVTT')) {
    const segments: TranscriptSegment[] = [];
    const blocks = trimmed.split(/\r?\n\r?\n+/);
    for (const block of blocks) {
      const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const timeIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeIdx === -1) continue;
      const timeMatch = lines[timeIdx].match(/^(?:(\d+):)?(\d{2}):(\d{2}(?:\.\d+)?)/);
      let startSeconds = 0;
      if (timeMatch) {
        const hours = timeMatch[1] ? Number(timeMatch[1]) : 0;
        const mins = Number(timeMatch[2]);
        const secs = Number(timeMatch[3]);
        startSeconds = hours * 3600 + mins * 60 + secs;
      }
      const text = lines
        .slice(timeIdx + 1)
        .join(' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (text) {
        segments.push({ text, startSeconds: Number.isFinite(startSeconds) ? startSeconds : 0 });
      }
    }
    return segments;
  }

  // XML (<p> / <text>) format
  const segments: TranscriptSegment[] = [];
  const tagRegex = /<(p|text)\b([^>]*)>([\s\S]*?)<\/\1>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(raw)) !== null) {
    const attrs = match[2] || '';
    const tMatch = attrs.match(/\bt="(\d+)"/);
    const startMatch = attrs.match(/\bstart="([\d.]+)"/);
    const startSeconds = tMatch
      ? Number(tMatch[1]) / 1000
      : startMatch
      ? Number(startMatch[1])
      : 0;
    const cleaned = decodeXmlEntities(match[3].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned) {
      segments.push({ text: cleaned, startSeconds: Number.isFinite(startSeconds) ? startSeconds : 0 });
    }
  }
  return segments;
}

export async function fetchYouTubeCaptionSegments(
  videoId: string,
  options?: { sinceSeconds?: number; forceRefresh?: boolean }
): Promise<TranscriptSegment[]> {
  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return [];
  }

  const now = Date.now();
  const cached = captionSegmentsCache.get(videoId);
  if (!options?.forceRefresh && cached) {
    const ttl = cached.available ? METADATA_CACHE_TTL_MS : CAPTION_UNAVAILABLE_CACHE_TTL_MS;
    if (now - cached.timestamp < ttl) {
      if (!cached.available) return [];
      return typeof options?.sinceSeconds === 'number'
        ? cached.segments.filter((s) => s.startSeconds > options.sinceSeconds!)
        : cached.segments;
    }
  }

  try {
    const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: '2.20250101.00.00',
          },
        },
        videoId,
      }),
      signal: AbortSignal.timeout(8_000),
    });

    if (!playerRes.ok) {
      captionSegmentsCache.set(videoId, { segments: [], available: false, timestamp: now });
      return [];
    }

    const playerData = (await playerRes.json()) as {
      captions?: {
        playerCaptionsTracklistRenderer?: {
          captionTracks?: Array<{
            baseUrl?: string;
            languageCode?: string;
            kind?: string;
          }>;
        };
      };
    };

    const tracks = playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (!Array.isArray(tracks) || tracks.length === 0) {
      captionSegmentsCache.set(videoId, { segments: [], available: false, timestamp: now });
      return [];
    }

    const preferredTrack =
      tracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr') ||
      tracks.find((t) => t.languageCode?.startsWith('en')) ||
      tracks[0];

    if (!preferredTrack?.baseUrl) {
      captionSegmentsCache.set(videoId, { segments: [], available: false, timestamp: now });
      return [];
    }

    const captionRes = await fetch(preferredTrack.baseUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (!captionRes.ok) {
      captionSegmentsCache.set(videoId, { segments: [], available: false, timestamp: now });
      return [];
    }

    const payload = await captionRes.text();
    const segments = parseCaptionPayload(payload);
    if (segments.length === 0) {
      captionSegmentsCache.set(videoId, { segments: [], available: false, timestamp: now });
      return [];
    }

    captionSegmentsCache.set(videoId, { segments, available: true, timestamp: now });
    return typeof options?.sinceSeconds === 'number'
      ? segments.filter((s) => s.startSeconds > options.sinceSeconds!)
      : segments;
  } catch {
    captionSegmentsCache.set(videoId, { segments: [], available: false, timestamp: now });
    return [];
  }
}

export async function fetchYouTubeTranscript(videoId: string): Promise<string | null> {
  const segments = await fetchYouTubeTranscriptSegments(videoId);
  if (segments.length === 0) return null;
  const fullText = segments.map((s) => s.text).join(' ').trim();
  return fullText.length >= 40 ? fullText.slice(0, 12_000) : null;
}

export interface TranscriptEvidenceRecord {
  asset: IdentifiedAssetRaw;
  timestampSeconds: number;
  mentionCount?: number;
}

export type EntityResolverFn = (
  candidate: string,
  relevance: AssetRelevance,
  method?: CandidateWithProvenance['method']
) => Promise<IdentifiedAssetRaw | null>;

export async function selectTranscriptAssetEvidence(
  segments: Array<{ startSeconds: number; text: string }>,
  existingSymbols: Set<string>,
  resolver: EntityResolverFn = resolveEntityToInstrument
): Promise<TranscriptEvidenceRecord[]> {
  const resolvedByCandidateKey = new Map<string, IdentifiedAssetRaw | null>();
  const evidenceBySymbol = new Map<string, TranscriptEvidenceRecord>();

  for (const seg of segments) {
    const candidates = extractCandidatesWithProvenance(stripPublisherBrandReferences(seg.text), 'transcript');
    for (const c of candidates) {
      const key = `${c.method}:${c.candidate.toLowerCase()}`;
      let resolved: IdentifiedAssetRaw | null;
      if (resolvedByCandidateKey.has(key)) {
        resolved = resolvedByCandidateKey.get(key) ?? null;
      } else {
        resolved = await resolver(c.candidate, 'MENTIONED', c.method);
        resolvedByCandidateKey.set(key, resolved);
      }

      if (resolved && !existingSymbols.has(resolved.symbol)) {
        const existing = evidenceBySymbol.get(resolved.symbol);
        if (existing) {
          const updatedAsset = attachCandidateProvenance(existing.asset, c);
          evidenceBySymbol.set(resolved.symbol, {
            asset: updatedAsset,
            timestampSeconds: updatedAsset !== existing.asset ? seg.startSeconds : existing.timestampSeconds,
            mentionCount: (existing.mentionCount ?? 1) + 1,
          });
        } else {
          evidenceBySymbol.set(resolved.symbol, {
            asset: attachCandidateProvenance(resolved, c),
            timestampSeconds: seg.startSeconds,
            mentionCount: 1,
          });
        }
      }
    }
  }

  return Array.from(evidenceBySymbol.values()).slice(0, 10);
}

export function filterIncidentalTranscriptEvidence(
  records: TranscriptEvidenceRecord[],
  totalSegments: number,
  hasPrimaryMetadataAsset: boolean
): TranscriptEvidenceRecord[] {
  if (totalSegments < 20 || !hasPrimaryMetadataAsset) {
    return records;
  }
  return records.filter(
    (r) =>
      r.asset.relevance !== 'MENTIONED' ||
      r.asset.category === 'CRYPTO' ||
      (r.mentionCount ?? 1) >= 3
  );
}

export async function getQuorixTvProgressiveTranscriptAssets(
  videoId: string,
  title: string,
  options?: { sinceSeconds?: number; forceRefresh?: boolean }
): Promise<{ videoId: string; status: 'ok' | 'unavailable'; assets: ProgressiveTranscriptAsset[] }> {
  if (!videoId) return { videoId: '', status: 'unavailable', assets: [] };

  const [meta, transcriptSegments] = await Promise.all([
    fetchYouTubeVideoMetadata(videoId, title),
    fetchYouTubeTranscriptSegments(videoId),
  ]);

  let segments = transcriptSegments;
  if (segments.length === 0) {
    segments = await fetchYouTubeCaptionSegments(videoId, options);
  } else if (typeof options?.sinceSeconds === 'number') {
    segments = segments.filter((s) => s.startSeconds > options.sinceSeconds!);
  }

  if (segments.length === 0) {
    return { videoId, status: 'unavailable', assets: [] };
  }

  const metadataAssets = await identifyAssetsFromMetadata(meta);
  const existingSymbols = new Set(metadataAssets.map((a) => a.symbol));

  const hasPrimaryMetadataAsset = metadataAssets.some((a) => a.relevance === 'PRIMARY');
  const rawEvidenceRecords = await selectTranscriptAssetEvidence(segments, existingSymbols);
  const transcriptContextText = `${meta?.title || ''}\n${meta?.description || ''}\n${segments.map((s) => s.text).join(' ')}`;
  const evidenceRecords = filterIncidentalTranscriptEvidence(
    rawEvidenceRecords,
    segments.length,
    hasPrimaryMetadataAsset
  )
    .filter((r) => !shouldExcludeIbdBroadcasterTicker(r.asset.symbol, meta?.channelTitle, transcriptContextText))
    .filter((r) => !shouldExcludeMorningstarBroadcasterTicker(r.asset.symbol, meta?.channelTitle, transcriptContextText));
  if (evidenceRecords.length === 0) {
    return { videoId, status: 'unavailable', assets: [] };
  }

  const timestampBySymbol = new Map(
    evidenceRecords.map((r) => [r.asset.symbol, r.timestampSeconds])
  );
  const enriched = await enrichAssetsWithQuotes(evidenceRecords.map((r) => r.asset));
  const progressive: ProgressiveTranscriptAsset[] = enriched.map((asset) => ({
    ...asset,
    timestampSeconds: timestampBySymbol.get(asset.symbol) ?? 0,
  }));

  progressive.sort((a, b) => a.timestampSeconds - b.timestampSeconds);
  return {
    videoId,
    status: progressive.length > 0 ? 'ok' : 'unavailable',
    assets: progressive,
  };
}

export async function identifyAssetsFromTranscriptWithGemini(
  transcript: string,
  title: string,
  aiClient: GoogleGenAI
): Promise<IdentifiedAssetRaw[]> {
  const prompt = `Identify financial instruments (stocks, ETFs, funds, cryptocurrencies) discussed in this transcript.
Video Title: ${title}
Transcript: ${transcript}
Return JSON array of { "symbol": string, "name": string, "category": "STOCK"|"ETF"|"FUND"|"CRYPTO", "relevance": "PRIMARY"|"SECONDARY"|"MENTIONED" }.`;

  const response = await aiClient.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: { responseMimeType: 'application/json', temperature: 0.1 },
  });

  const rawText = (response.text || '[]').trim();
  const parsed = JSON.parse(rawText.match(/\[[\s\S]*\]/)?.[0] || rawText);
  if (!Array.isArray(parsed)) return [];

  const out: IdentifiedAssetRaw[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const sym = typeof rec.symbol === 'string' ? rec.symbol.toUpperCase().trim().replace(/-USD$/, '') : '';
    if (!sym || FALSE_POSITIVE_SYMBOLS.has(sym)) continue;
    const resolved = await resolveEntityToInstrument(sym, 'MENTIONED');
    if (resolved) out.push(resolved);
  }
  return out;
}

export async function fetchAssetQuoteAndSparkline(
  symbol: string,
  category: AssetCategory
): Promise<{ price: number; change: number; changePercent: number; sparkline: number[] } | null> {
  const cacheKey = `${symbol}:${category}`;
  const now = Date.now();
  const cached = quoteCache.get(cacheKey);
  if (cached && now - cached.timestamp < QUOTE_CACHE_TTL_MS) {
    return {
      price: cached.price,
      change: cached.change,
      changePercent: cached.changePercent,
      sparkline: cached.sparkline,
    };
  }

  const yfSymbol = category === 'CRYPTO' && !symbol.includes('-') ? `${symbol}-USD` : symbol;
  try {
    const url = `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      yfSymbol
    )}?interval=15m&range=1d`;
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
          };
          indicators?: {
            quote?: Array<{ close?: Array<number | null> }>;
          };
        }>;
      };
    };

    const result = data?.chart?.result?.[0];
    const price = result?.meta?.regularMarketPrice;
    if (typeof price !== 'number' || !Number.isFinite(price)) return null;

    const prevClose = result?.meta?.chartPreviousClose ?? result?.meta?.previousClose ?? price;
    const change = price - prevClose;
    const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
    const rawCloses = result?.indicators?.quote?.[0]?.close ?? [];
    const sparkline = rawCloses
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
      .slice(-24);

    const quote = { price, change, changePercent, sparkline };
    quoteCache.set(cacheKey, { ...quote, timestamp: now });
    return quote;
  } catch {
    return null;
  }
}

async function enrichAssetsWithQuotes(rawAssets: IdentifiedAssetRaw[]): Promise<QuorixTvAsset[]> {
  const enriched = await Promise.all(
    rawAssets.map(async (asset) => {
      const quote = await fetchAssetQuoteAndSparkline(asset.symbol, asset.category);
      if (
        !quote ||
        !Number.isFinite(quote.price) ||
        quote.price <= 0 ||
        !Number.isFinite(quote.changePercent) ||
        !Array.isArray(quote.sparkline) ||
        quote.sparkline.length < 2
      ) {
        return null;
      }
      return { ...asset, ...quote } satisfies QuorixTvAsset;
    })
  );
  return enriched.filter((a): a is QuorixTvAsset => a !== null);
}

export async function getQuorixTvTitleAssets(
  videoId: string,
  title: string
): Promise<QuorixTvAssetsResult> {
  if (!videoId) {
    return { videoId: '', status: 'unavailable', assets: [] };
  }
  const meta = await fetchYouTubeVideoMetadata(videoId, title);
  const raw = await identifyAssetsFromMetadata(meta);
  if (raw.length === 0) {
    return { videoId, status: 'unavailable', assets: [] };
  }
  const enriched = await enrichAssetsWithQuotes(raw);
  return { videoId, status: 'ok', assets: enriched };
}

export async function getQuorixTvVideoAssets(
  videoId: string,
  title: string,
  aiClient: GoogleGenAI | null
): Promise<QuorixTvAssetsResult> {
  if (!videoId) {
    return { videoId: '', status: 'unavailable', assets: [], message: 'NO FINANCIAL ASSETS IDENTIFIED' };
  }

  const meta = await fetchYouTubeVideoMetadata(videoId, title);
  const metadataAssets = await identifyAssetsFromMetadata(meta);

  const now = Date.now();
  const cacheKey = `${videoId}:${IDENTIFICATION_CACHE_VERSION}`;
  const cached = identificationCache.get(cacheKey);
  let transcriptAssets: IdentifiedAssetRaw[] = [];
  let status: 'ok' | 'unavailable' | 'error' = 'ok';
  let message: string | undefined;

  if (cached && now - cached.timestamp < IDENTIFICATION_CACHE_TTL_MS) {
    transcriptAssets = cached.assets;
    status = cached.status;
    message = cached.message;
  } else {
    const hasPrimaryMetadataAsset = metadataAssets.some((a) => a.relevance === 'PRIMARY');
    const transcriptSegments = await fetchYouTubeTranscriptSegments(videoId);
    if (transcriptSegments.length > 0) {
      const existingSymbols = new Set(metadataAssets.map((a) => a.symbol));
      const rawEvidence = await selectTranscriptAssetEvidence(transcriptSegments, existingSymbols);
      const transcriptContextText = `${meta?.title || ''}\n${meta?.description || ''}\n${transcriptSegments.map((s) => s.text).join(' ')}`;
      const evidenceRecords = filterIncidentalTranscriptEvidence(
        rawEvidence,
        transcriptSegments.length,
        hasPrimaryMetadataAsset
      )
        .filter((r) => !shouldExcludeIbdBroadcasterTicker(r.asset.symbol, meta?.channelTitle, transcriptContextText))
        .filter((r) => !shouldExcludeMorningstarBroadcasterTicker(r.asset.symbol, meta?.channelTitle, transcriptContextText));
      transcriptAssets = evidenceRecords.map((r) => r.asset);
      identificationCache.set(cacheKey, { status: 'ok', assets: transcriptAssets, timestamp: now });
    } else {
      const captionSegments = await fetchYouTubeCaptionSegments(videoId);
      if (captionSegments.length > 0) {
        const existingSymbols = new Set(metadataAssets.map((a) => a.symbol));
        const rawEvidence = await selectTranscriptAssetEvidence(captionSegments, existingSymbols);
        const captionContextText = `${meta?.title || ''}\n${meta?.description || ''}\n${captionSegments.map((s) => s.text).join(' ')}`;
        const evidenceRecords = filterIncidentalTranscriptEvidence(
          rawEvidence,
          captionSegments.length,
          hasPrimaryMetadataAsset
        )
          .filter((r) => !shouldExcludeIbdBroadcasterTicker(r.asset.symbol, meta?.channelTitle, captionContextText))
          .filter((r) => !shouldExcludeMorningstarBroadcasterTicker(r.asset.symbol, meta?.channelTitle, captionContextText));
        transcriptAssets = evidenceRecords.map((r) => r.asset);
        identificationCache.set(cacheKey, { status: 'ok', assets: transcriptAssets, timestamp: now });
      } else if (metadataAssets.length === 0) {
        status = 'unavailable';
        message = undefined;
        identificationCache.set(cacheKey, { status, assets: [], message, timestamp: now });
      }
    }
  }

  const mergedMap = new Map<string, IdentifiedAssetRaw>();
  for (const a of metadataAssets) mergedMap.set(a.symbol, a);
  for (const a of transcriptAssets) {
    if (!mergedMap.has(a.symbol)) mergedMap.set(a.symbol, a);
  }

  const mergedRaw = Array.from(mergedMap.values()).slice(0, 10);
  if (mergedRaw.length === 0) {
    return {
      videoId,
      status,
      assets: [],
      message: message || 'NO FINANCIAL ASSETS IDENTIFIED',
    };
  }

  const enriched = await enrichAssetsWithQuotes(mergedRaw);
  return { videoId, status: 'ok', assets: enriched };
}
