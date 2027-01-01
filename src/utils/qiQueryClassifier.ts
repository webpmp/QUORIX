export const MAX_QUERY_LENGTH = 1000;

export const MACRO_QUERY_RE =
  /\b(fred|macro|cpi|inflation|gdp|unemployment|fed|fomc|rate|rates|treasury|yield|yields|oil|crude|brent|wti|gold|commodity|commodities|fx|currency|currencies|polymarket)\b/i;

import { FOCUS_TO_CARD, type FundamentalsCardId, type FundamentalsFocus } from './fundamentalsCards';
import type { QiFundamentalsCardRequest } from './qiFundamentals';
import { parseMarketSessionDate, MULTI_DAY_RANGE_RE } from './marketSessionDateParser';

export const COMPARE_QUERY_RE = /\b(compare|vs\.?|versus)\b/i;

export const NEWS_QUERY_RE = /\b(news|headline|headlines|movers|search the web|latest)\b/i;
export const EXPLICIT_NEWS_CUE_RE = /\b(news|headlines?|search the web|latest news|recent news|what's new)\b/i;
export const ANALYSIS_INTENT_RE =
  /\b(explain|analy[sz]e|compare|summari[sz]e|describe|why|how\s+(?:do|does|would|will)|what\s+(?:is|are)|impact|affects?)\b/i;

// Narrower intent check for explicit news lookups: do NOT treat "what", "how", or "?"
// alone as analysis intent so "What's the latest news on AAPL?" and "any news on TSLA?"
// stay in the news block. Only strong synthesis/causal cues go to the model.
export const NEWS_MODEL_INTENT_RE =
  /\b(why|summari[sz]e|explain|compare|analy[sz]e|vs\.?|versus|impact|affects?)\b/i;

const FINANCIAL_METRIC_CUE_RE =
  /\b(revenue|sales|net\s+income|operating\s+income|gross\s+profit|ebitda|eps|margin|margins|cash\s+flow|fcf|free\s+cash\s+flow|market\s+cap|p\/e|pe\s+ratio|dividend|roe|roa|debt|balance\s+sheet|income\s+statement|earnings|valuation|fundamentals|financials)\b/i;

export function shouldRouteToNews(command: string, screen?: string): boolean {
  if (screen === 'NEWS') return true;
  const cmd = (command || '').trim();
  if (!cmd) return false;
  if (/\bsearch\s+the\s+web\b/i.test(cmd)) return false;
  if (
    /\b(fed|federal\s+reserve|fomc|powell|treasury\s+yields?|interest\s+rates?|cpi|inflation)\b/i.test(cmd) &&
    !/\b[A-Z]{2,5}\b/.test(cmd.replace(/\b(FED|FOMC|CPI|TREASURY|US|USD|TNX|NEWS|RECENT|LATEST|TODAY)\b/g, ''))
  ) {
    return false;
  }
  if (EXPLICIT_NEWS_CUE_RE.test(cmd)) {
    if (NEWS_MODEL_INTENT_RE.test(cmd)) return false;
    return true;
  }
  if (!NEWS_QUERY_RE.test(cmd)) return false;
  // Broad news match (e.g. "latest", "movers") without explicit news cue:
  // if it has financial-metric or analysis intent, route to data-first analysis instead.
  if (FINANCIAL_METRIC_CUE_RE.test(cmd)) return false;
  if (ANALYSIS_INTENT_RE.test(cmd)) return false;
  return true;
}

const GENERIC_NEWS_TOPIC_WORDS = new Set([
  'market', 'markets', 'stock', 'stocks', 'stock market', 'today', "today's", 'tonight',
  'yesterday', 'this week', 'this morning', 'latest', 'recent', 'breaking', 'top',
  'general', 'business', 'financial', 'economy', 'equities', 'wall street', 'us', 'u.s.',
  'the', 'a', 'an', 'any', 'some', 'all', 'me', 'my', 'more', 'please', 'can', 'you',
  'could', 'would', 'should', 'give', 'show', 'tell', 'find', 'get', 'search', 'web',
  'what', "what's", 'whats', 'is', 'are', 'was', 'were', 'do', 'does', 'did',
  'news', 'headline', 'headlines', 'story', 'stories', 'update', 'updates', 'movers',
  'about', 'on', 'for', 'of', 'in', 'with', 'from', 'around', 'regarding',
]);

/**
 * Extracts a clean topic query for news search without ever returning raw
 * conversational prose. Returns `undefined` when there is no specific topic
 * (caller should fetch general market headlines instead).
 */
export function extractNewsSearchTopic(command: string, tickers: string[] = []): string | undefined {
  if (tickers.length > 0) {
    return tickers.map((t) => t.toUpperCase()).join(' ');
  }
  const cmd = (command || '').trim();
  if (!cmd) return undefined;

  // Reject multi-clause questions (e.g. "can you summarize the news today? Why is the market down?")
  // as raw topic strings; treat them as general market queries.
  const firstClause = cmd.split(/[.?!]/)[0] || '';
  const hasMultipleClauses = cmd.split(/[.?!]/).filter((s) => s.trim().length > 0).length > 1;
  if (hasMultipleClauses && NEWS_MODEL_INTENT_RE.test(cmd)) {
    return undefined;
  }

  // Prefer explicit topic after "about / on / for / regarding"
  const prepMatch = firstClause.match(
    /\b(?:news|headlines?|updates?|stories?|latest)\s+(?:about|on|for|regarding|around)\s+([^?!.]+)/i
  );
  let candidate = prepMatch ? prepMatch[1] : firstClause;

  // Strip leading/trailing filler & news cue words
  candidate = candidate
    .replace(/\b(can\s+you|could\s+you|would\s+you|please|give\s+me|show\s+me|tell\s+me|search\s+the\s+web\s+for|search\s+the\s+web|find\s+me|what'?s|what\s+is|what\s+are|any|some|the\s+latest|latest|recent|breaking|today'?s?|today|tonight|yesterday|this\s+morning|this\s+week|news|headlines?|movers|stories?|updates?)\b/gi, ' ')
    .replace(/\b(why|summari[sz]e|explain|compare|analy[sz]e)\b/gi, ' ')
    .replace(/^[\s,:;\-–—"'()]+|[\s,:;\-–—"'()]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!candidate) return undefined;

  const lower = candidate.toLowerCase();
  if (GENERIC_NEWS_TOPIC_WORDS.has(lower)) return undefined;

  // If every remaining word is generic filler, there is no specific topic.
  const words = lower.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.every((w) => GENERIC_NEWS_TOPIC_WORDS.has(w))) {
    return undefined;
  }
  // Guard against overly long conversational strings leaking into search providers.
  if (words.length > 5) return undefined;

  return candidate;
}

export const ANR_QUERY_RE =
  /\b(analysts?|consensus|recommendations?|price\s+target|(?:buy|sell|hold)\s+rating|is\s+[a-z0-9.-]+\s+a\s+buy|should\s+i\s+(?:buy|sell)|(?:stock|analyst|equity|consensus|buy|sell|hold)\s+ratings?|(?:stock|analyst|equity)\s+(?:upgrade|downgrade)s?|(?:upgrade|downgrade)s?\s+(?:for|on|of)\s+[a-z0-9.-]+)\b/i;

export function isAnalystQuery(command: string, resolvedTickers: string[] = []): boolean {
  const cmd = (command || '').trim();
  if (ANR_QUERY_RE.test(cmd)) return true;
  if (
    resolvedTickers.length > 0 &&
    /\bratings?\b/i.test(cmd) &&
    !/\b(esg|credit|bond|debt|sovereign|moody'?s|s&p|fitch)\s+ratings?\b/i.test(cmd)
  ) {
    return true;
  }
  return false;
}

export const DES_QUERY_RE =
  /\b(describe|description|overview|segment|segments|business|valuation|fundamentals|cash flow|margin|margins|bull|bear|risks|analyze)\b/i;

export const STATUS_PROVIDER_RE = /\b(gemini|local|lm\s+studio|provider|model|llm|which\s+ai)\b/i;
export const STATUS_USAGE_RE = /\b(using|use|running|connected|answering|active|configured|status|limit)\b/i;

export function isStatusQuery(command: string): boolean {
  const cmd = (command || '').trim();
  if (!cmd) return false;
  return STATUS_PROVIDER_RE.test(cmd) && STATUS_USAGE_RE.test(cmd);
}

export type QiChartPeriod = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y';

export const CHART_INTENT_RE =
  /\b(chart|graph|plot|price\s+history|price\s+chart|stock\s+price|share\s+price|how\s+has\s+(?:\S+\s+){1,12}(?:performed|traded|done)|over\s+the\s+(?:past|last))\b/i;

const EXPLICIT_PRICE_PHRASE_RE = /\b(price\s+chart|stock\s+price|share\s+price|price\s+history)\b/i;
const GENERIC_CHART_WORD_RE = /\b(chart|graph|plot)\b/i;
const PRICE_CUE_OR_PERIOD_RE =
  /\b(price\s+history|price\s+chart|stock\s+price|share\s+price|how\s+has\s+(?:\S+\s+){1,12}(?:performed|traded|done)|over\s+the\s+(?:past|last)|1\s*d|1\s*day|today|intraday|5\s*d|5\s*days?|1\s*w|1\s*week|past\s+week|1\s*m|1\s*month|3\s*m|3\s*months?|three\s+months?|6\s*m|6\s*months?|six\s+months?|1\s*y|1\s*year|past\s+year|last\s+year|one\s+year|12\s*m|ytd|year\s+to\s+date|this\s+year)\b/i;
const UNSUPPORTED_CHART_SUBJECT_RE =
  /\b(market\s+share|insider\s+trades?|holdings?|options?|short\s+interest|valuation|pe\s+ratio|dividends?)\b/i;

export function parseChartPeriod(cmd: string): { period: QiChartPeriod; periodNote?: string } {
  if (/\b(1\s*d|1\s*day|today|intraday)\b/i.test(cmd)) {
    return { period: '1D' };
  }
  if (/\b(5\s*d|5\s*days?|1\s*w|1\s*week|past\s+week)\b/i.test(cmd)) {
    return { period: '1W' };
  }
  if (/\b(3\s*m|3\s*months?|three\s+months?|quarter)\b/i.test(cmd)) {
    return { period: '3M' };
  }
  if (/\b(6\s*m|6\s*months?|six\s+months?)\b/i.test(cmd)) {
    return { period: '6M' };
  }
  if (/\b(1\s*y|1\s*year|past\s+year|last\s+year|one\s+year|12\s*m)\b/i.test(cmd)) {
    return { period: '1Y' };
  }
  if (/\b(ytd|year\s+to\s+date|this\s+year)\b/i.test(cmd)) {
    return {
      period: '1Y',
      periodNote: 'Showing 1Y (nearest supported period for YTD)',
    };
  }
  return { period: '1M' };
}

export function parseChartQuery(command: string): {
  isChart: boolean;
  period: QiChartPeriod;
  periodNote?: string;
} {
  const intent = classifyVisualIntent(command);
  if (intent.kind !== 'price') {
    return { isChart: false, period: '1M' };
  }
  return { isChart: true, period: intent.period, ...(intent.periodNote ? { periodNote: intent.periodNote } : {}) };
}

// Card ids are the real FND card ids (see src/utils/fundamentalsCards.ts).
export type QiFundamentalsCardId = FundamentalsCardId;
export type QiFundamentalsPeriod = 'annual' | 'quarterly';

export type { QiFundamentalsCardRequest };

export const FUNDAMENTALS_INTENT_RE =
  /\b(revenue|sales|top\s+line|earnings\s+per\s+share|earnings|net\s+income|income|profit\s+margins?|profitability|profit|eps|margins?|free\s+cash\s+flow|fcf|cash\s+flow|operating\s+cash\s+flow|capex|debt|leverage|balance\s+sheet|current\s+ratio|financial\s+health|liquidity|fundamentals|financials)\b/i;

// Phrases that mention a metric word but are not asking for the statement series.
const FUNDAMENTALS_EXCLUDE_RE =
  /\b(earnings\s+(?:call|calls|date|dates|report|release|surprise|preview|season|transcript)|when\s+does\s+(?:\S+\s+){1,12}report|next\s+earnings|explain|analy[sz]e|why)\b/i;

const FOCUS_PATTERNS: Array<{ focus: FundamentalsFocus; label: string; re: RegExp }> = [
  { focus: 'revenue', label: 'revenue', re: /\b(revenue|sales|top\s+line)\b/i },
  { focus: 'margins', label: 'margins', re: /\b(profit\s+margins?|gross\s+margin|operating\s+margin|margins?|profitability)\b/i },
  { focus: 'netIncome', label: 'earnings', re: /\b(earnings|net\s+income|income|profit(?!\s+margin))\b/i },
  { focus: 'eps', label: 'EPS', re: /\b(eps|earnings\s+per\s+share)\b/i },
  { focus: 'fcf', label: 'cash flow', re: /\b(free\s+cash\s+flow|fcf|operating\s+cash\s+flow|cash\s+flow|capex)\b/i },
  { focus: 'health', label: 'financial health', re: /\b(debt|leverage|balance\s+sheet|current\s+ratio|financial\s+health|liquidity)\b/i },
];

export type VisualIntent =
  | { kind: 'fundamentals'; periodType: QiFundamentalsPeriod; cardIds: QiFundamentalsCardId[]; cards: QiFundamentalsCardRequest[]; metricLabel: string; rule: number }
  | { kind: 'price'; period: QiChartPeriod; periodNote?: string; rule: number }
  | { kind: 'clarify'; metricLabel: string; rule: number }
  | { kind: 'unsupported'; rule: number }
  | { kind: 'none'; rule: number };

export function classifyVisualIntent(command: string): VisualIntent {
  const cmd = (command || '').trim();
  if (!cmd || cmd.length > MAX_QUERY_LENGTH || COMPARE_QUERY_RE.test(cmd) || EXPLICIT_NEWS_CUE_RE.test(cmd)) {
    return { kind: 'none', rule: 0 };
  }

  // Rule 2: Earnings dates/calls/reports are not charts.
  if (FUNDAMENTALS_EXCLUDE_RE.test(cmd)) {
    return { kind: 'none', rule: 2 };
  }

  const hasFundMetric = FUNDAMENTALS_INTENT_RE.test(cmd);
  const hasExplicitPrice = EXPLICIT_PRICE_PHRASE_RE.test(cmd);

  if (hasFundMetric) {
    const cards: QiFundamentalsCardRequest[] = [];
    let metricLabel = 'fundamentals';
    for (const { focus, label, re } of FOCUS_PATTERNS) {
      if (!re.test(cmd)) continue;
      if (metricLabel === 'fundamentals') metricLabel = label;
      const id = FOCUS_TO_CARD[focus];
      const existing = cards.find((c) => c.id === id);
      if (existing) existing.focuses.push(focus);
      else if (cards.length < 3) cards.push({ id, focuses: [focus] });
    }
    if (cards.length === 0) {
      cards.push(
        { id: 'chart-revenue-earnings', focuses: ['revenue'] },
        { id: 'chart-profitability', focuses: ['margins'] }
      );
    }

    // Rule 5: Both explicit price phrase and fundamentals metric -> clarify.
    if (hasExplicitPrice) {
      return { kind: 'clarify', metricLabel, rule: 5 };
    }

    // Rule 1 + 3: Fundamentals metric wins over generic chart/period words.
    const periodType: QiFundamentalsPeriod = /\b(quarter|quarters|quarterly|by\s+quarter|last\s+4\s+quarters|per\s+quarter)\b/i.test(cmd)
      ? 'quarterly'
      : 'annual';
    return { kind: 'fundamentals', periodType, cardIds: cards.map((c) => c.id), cards, metricLabel, rule: 1 };
  }

  // Rule 6: Unsupported chart request (generic chart/graph/plot with non-price, non-metric subject).
  if (GENERIC_CHART_WORD_RE.test(cmd) && UNSUPPORTED_CHART_SUBJECT_RE.test(cmd) && !PRICE_CUE_OR_PERIOD_RE.test(cmd)) {
    return { kind: 'unsupported', rule: 6 };
  }

  // Rule 2b: Single-date historical closing-price questions are ASK queries, not charts.
  if (
    /\bclos(?:e|ed|ing)(?:\s+price|\s+at)?\b/i.test(cmd) &&
    !/\b(?:chart|graph|plot|gp)\b/i.test(cmd) &&
    parseMarketSessionDate(cmd).dateStr
  ) {
    return { kind: 'none', rule: 2 };
  }

  // Rule 4: Price chart when there is a price cue.
  if (CHART_INTENT_RE.test(cmd)) {
    const { period, periodNote } = parseChartPeriod(cmd);
    return { kind: 'price', period, ...(periodNote ? { periodNote } : {}), rule: 4 };
  }

  return { kind: 'none', rule: 0 };
}

export function parseFundamentalsQuery(command: string): {
  isFundamentals: boolean;
  periodType: QiFundamentalsPeriod;
  cardIds: QiFundamentalsCardId[];
  cards: QiFundamentalsCardRequest[];
} {
  const intent = classifyVisualIntent(command);
  if (intent.kind !== 'fundamentals') {
    return { isFundamentals: false, periodType: 'annual', cardIds: [], cards: [] };
  }
  return {
    isFundamentals: true,
    periodType: intent.periodType,
    cardIds: intent.cardIds,
    cards: intent.cards,
  };
}

export type QiQueryRoute = 'status' | 'chart' | 'fundamentals' | 'compare' | 'news' | 'anr' | 'des' | 'macro' | 'market_session' | 'general';

export interface MarketSessionFocus {
  kind: 'index' | 'sector';
  symbol: string;
}

export interface MarketSessionIntent {
  isMarketSession: boolean;
  isCausal: boolean;
  isRange?: boolean;
  requestedDateStr?: string;
  focus?: MarketSessionFocus;
}

const MARKET_SESSION_INDEX_ALIASES: Array<{ re: RegExp; symbol: string }> = [
  { re: /\b(?:s\s*&\s*p(?:\s*500)?|spx)\b/i, symbol: '^GSPC' },
  { re: /\bnasdaq(?:\s+composite)?\b/i, symbol: '^IXIC' },
  { re: /\b(?:dow\s+jones|the\s+dow)\b/i, symbol: '^DJI' },
  { re: /\b(?:russell(?:\s*2000)?|small\s+caps?)\b/i, symbol: '^RUT' },
  { re: /\bvix\b/i, symbol: '^VIX' },
];

const MARKET_SESSION_SECTOR_ALIASES: Array<{ re: RegExp; symbol: string }> = [
  { re: /\b(?:financials?|banks?)\b/i, symbol: 'XLF' },
  { re: /\b(?:tech|technology)\b/i, symbol: 'XLK' },
  { re: /\benergy\b/i, symbol: 'XLE' },
  { re: /\b(?:health\s*care|healthcare)\b/i, symbol: 'XLV' },
  { re: /\bconsumer\s+discretionary\b/i, symbol: 'XLY' },
  { re: /\bconsumer\s+staples\b/i, symbol: 'XLP' },
  { re: /\bindustrials?\b/i, symbol: 'XLI' },
  { re: /\bmaterials?\b/i, symbol: 'XLB' },
  { re: /\butilities\b/i, symbol: 'XLU' },
  { re: /\breal\s+estate\b/i, symbol: 'XLRE' },
  { re: /\bcommunications?\b/i, symbol: 'XLC' },
];

const MARKET_SESSION_GENERAL_RE =
  /\b(?:what\s+happened\s+(?:today|yesterday|tomorrow|this\s+morning|tonight|on\s+\w+|last\s+\w+|this\s+\w+|\d{1,2}\/\d{1,2}(?:\/\d{4})?|\d{4}-\d{2}-\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|(?:the\s+day\s+before(?:\s+yesterday)?)|in\s+the\s+(?:stock\s+)?market(?:\s+(?:today|yesterday))?|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|what(?:'s|\s+is)\s+going\s+on\s+with\s+(?:the\s+)?(?:stock\s+)?(?:market|stocks?|equities)|how(?:'s|\s+is|\s+are|\s+did)\s+(?:the\s+)?(?:stock\s+)?(?:market|stocks?|equities)(?:\s+(?:doing|do|perform(?:ing)?))?(?:\s+(?:today|yesterday|on\s+\w+|last\s+\w+))?|market\s+(?:recap|summary|wrap)|(?:why|what)\s+(?:is|was|were|did)\s+(?:the\s+)?(?:stock\s+|u\.?s\.?\s+)?(?:market|stocks?|equities)\s+(?:down|up|fall(?:ing)?|drop(?:ping)?|sell(?:ing)?\s+off|rally(?:ing)?|ris(?:e|ing))|which\s+sectors?\s+(?:are|were)\s+(?:hit\s+hardest|down|up|falling|dropping|leading|lagging|worst|best|most\s+affected)|what\s+sectors?\s+(?:are|were)\s+(?:hit\s+hardest|down|up|leading|lagging))\b/i;

const MARKET_SESSION_FOCUSED_RE =
  /\b(?:how\s+(?:did|is|are)\s+(?:\S+\s+){1,12}(?:do|doing|perform(?:ing)?)|why\s+(?:is|was|were|did)\s+(?:\S+\s+){1,12}(?:down|up|fall(?:ing)?|drop(?:ping)?|rally(?:ing)?|ris(?:e|ing)))\b/i;

const MARKET_SESSION_FOLLOWUP_RE =
  /^(?:what\s+about\s+\S.{0,119}?|and\s+(?:the\s+day\s+before|yesterday|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday))(?:\s*\?)?$/i;

const MARKET_SESSION_CAUSAL_RE = /\b(?:why|what\s+drove|cause|reason)\b/i;

export function classifyMarketSessionQuery(
  command: string,
  tickers: string[] = [],
  options: { now?: Date; anchorDateStr?: string; hasPriorSession?: boolean } = {}
): MarketSessionIntent {
  const cmd = (command || '').trim();
  if (!cmd || cmd.length > MAX_QUERY_LENGTH) return { isMarketSession: false, isCausal: false };

  // Never intercept status or compare queries; allow explicit news queries ONLY when they
  // carry model/analysis intent (e.g. "summarize the news today? Why is the market down?").
  if (isStatusQuery(cmd) || COMPARE_QUERY_RE.test(cmd)) {
    return { isMarketSession: false, isCausal: false };
  }
  if (EXPLICIT_NEWS_CUE_RE.test(cmd) && !NEWS_MODEL_INTENT_RE.test(cmd)) {
    return { isMarketSession: false, isCausal: false };
  }

  // If explicit company tickers are present (other than DOW when explicit market context is used),
  // do not capture company-specific queries.
  const hasExplicitDowMarket = /\b(?:dow\s+jones|the\s+dow)\b/i.test(cmd) && !/\bdow\s+inc\b/i.test(cmd);
  const nonDowTickers = tickers.filter((t) => t.toUpperCase() !== 'DOW' || !hasExplicitDowMarket);
  if (nonDowTickers.length > 0) {
    return { isMarketSession: false, isCausal: false };
  }

  let focus: MarketSessionFocus | undefined;
  for (const alias of MARKET_SESSION_INDEX_ALIASES) {
    if (alias.re.test(cmd)) {
      focus = { kind: 'index', symbol: alias.symbol };
      break;
    }
  }
  if (!focus) {
    for (const alias of MARKET_SESSION_SECTOR_ALIASES) {
      if (alias.re.test(cmd)) {
        focus = { kind: 'sector', symbol: alias.symbol };
        break;
      }
    }
  }

  const parsedDate = parseMarketSessionDate(cmd, {
    now: options.now,
    anchorDateStr: options.anchorDateStr,
  });
  const MARKET_SESSION_STATUS_RE =
    /\b(?:is\s+(?:the\s+)?(?:stock\s+|u\.?s\.?\s+)?market\s+(?:open|closed)|when\s+does\s+(?:the\s+)?(?:stock\s+|u\.?s\.?\s+)?market\s+(?:open|close)|what\s+time\s+does\s+(?:the\s+)?(?:stock\s+|u\.?s\.?\s+)?market\s+(?:open|close)|is\s+trading\s+(?:happening|open|live)(?:\s+right\s+now|\s+today)?)\b/i;
  const isGeneral = MARKET_SESSION_GENERAL_RE.test(cmd) || MARKET_SESSION_STATUS_RE.test(cmd);
  const isFocused = Boolean(focus && MARKET_SESSION_FOCUSED_RE.test(cmd));
  const isFollowUp = Boolean(options.hasPriorSession && MARKET_SESSION_FOLLOWUP_RE.test(cmd));
  const isExplicitDateOnly = Boolean(
    parsedDate.dateStr &&
      /^(?:what\s+happened\s+)?(?:on\s+)?(?:\d{1,2}\/\d{1,2}(?:\/\d{4})?|\d{4}-\d{2}-\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:,?\s+\d{4})?)(?:\s*\?)?$/i.test(cmd)
  );
  const isRange = Boolean(parsedDate.isRange && (isGeneral || isFocused || MULTI_DAY_RANGE_RE.test(cmd)));

  if (!isGeneral && !isFocused && !isFollowUp && !isExplicitDateOnly && !isRange) {
    return { isMarketSession: false, isCausal: false };
  }

  return {
    isMarketSession: true,
    isCausal: MARKET_SESSION_CAUSAL_RE.test(cmd),
    ...(isRange ? { isRange: true } : {}),
    ...(parsedDate.dateStr ? { requestedDateStr: parsedDate.dateStr } : {}),
    ...(focus ? { focus } : {}),
  };
}

export interface MarketBreadthIntent {
  isBreadthQuery: boolean;
  isHistoricalQuery: boolean;
  isImprovementQuery: boolean;
  isSentimentQuestion: boolean;
  isUnsupportedSubset: boolean;
  period: '1M' | '3M' | '6M' | '1Y' | '2Y';
}

const BREADTH_SINGLE_TICKER_SUBJECT_RE =
  /\b(?:[Ii]s|[Aa]re|[Hh]as|[Dd]oes|[Dd]id)\s+(?!the\s+[Mm]arket\b|[Ss]tocks\b|[Ee]quities\b|[Mm]arket\b|[Bb]readth\b|the\s+[Rr]ally\b)(?:[A-Z]{1,5}|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:making|hitting|hit|at|near|approaching)\b/;
const BREADTH_POSSESSIVE_TICKER_RE = /\b(?!Today\b)(?:[A-Z]{1,5}|[A-Z][a-z]+)'s\s+breadth\b/;
const BREADTH_DOLLAR_TICKER_RE = /\$[A-Z]{1,5}\b/;
const BREADTH_EDUCATIONAL_RE = /^\s*(explain|what\s+does|define)\b.*\b52[- ]week\b/i;
const BREADTH_TRIGGER_RE =
  /\b(market\s+breadth|breadth|how\s+healthy\s+is\s+the\s+market|broad[- ]based|(?:new|at)\s+52[- ]week\s+highs?|new\s+highs?\s+and\s+lows?|high\/low\s+ratio|high[- ]low\s+ratio|net\s+new[- ]highs?|new\s+highs?\s+(?:vs\.?|versus|and|increasing|decreasing)|intraday\s+and\s+closing\s+market\s+breadth|are\s+stocks\s+bullish)\b/i;
const BREADTH_HISTORICAL_RE =
  /\b(changed|trending|improved|over\s+the\s+(?:last|past)|(?:past|last)\s+(?:month|6\s*months?|six\s+months?|year|2\s*years?|two\s+years?))\b/i;
const BREADTH_IMPROVEMENT_RE =
  /\b(?:improv(?:ing|ed)|weakening|getting\s+better|getting\s+worse)\b/i;

export function classifyUnsupportedHiloScope(
  command: string
): 'sector_ranking' | 'stock_list' | null {
  const trimmed = command.trim();
  if (!trimmed) return null;
  if (
    /\b(?:which|what)\s+sectors?\b.*\b(?:new|52[- ]week)\s+(?:highs?|lows?)\b/i.test(trimmed) ||
    /\bsector\s+(?:rankings?|leaders?)\b.*\b(?:highs?|lows?)\b/i.test(trimmed)
  ) {
    return 'sector_ranking';
  }
  if (
    /\b(?:which\s+stocks|show\s+me\s+stocks|list\s+stocks|stocks?\s+(?:making|at))\b.*\b(?:new\s+highs?|new\s+lows?|52[- ]week\s+(?:highs?|lows?))\b/i.test(
      trimmed
    )
  ) {
    return 'stock_list';
  }
  return null;
}

export function extractSingleStockHiloSubject(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed || BREADTH_EDUCATIONAL_RE.test(trimmed)) return null;
  const subjMatch =
    /\b(?:[Ii]s|[Aa]re|[Hh]as|[Dd]oes|[Dd]id)\s+(?!the\s+[Mm]arket\b|[Ss]tocks\b|[Ee]quities\b|[Mm]arket\b|[Bb]readth\b|the\s+[Rr]ally\b)([A-Z]{1,5}|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:making|hitting|hit|at|near|approaching)\b/.exec(
      trimmed
    );
  if (subjMatch) return subjMatch[1];
  const possMatch = /\b(?!Today\b)([A-Z]{1,5}|[A-Z][a-z]+)'s\s+breadth\b/.exec(trimmed);
  if (possMatch) return possMatch[1];
  const dollarMatch = /\$([A-Z]{1,5})\b/.exec(trimmed);
  if (dollarMatch && /\b52[- ]week\b/i.test(trimmed)) return dollarMatch[1];
  return null;
}

export function isSingleStockHiloQuery(command: string): boolean {
  return extractSingleStockHiloSubject(command) !== null;
}

export function classifyMarketBreadthQuery(
  command: string,
  tickers: string[] = []
): MarketBreadthIntent {
  const trimmed = command.trim();
  if (!trimmed || tickers.length > 0 || BREADTH_EDUCATIONAL_RE.test(trimmed)) {
    return { isBreadthQuery: false, isHistoricalQuery: false, isImprovementQuery: false, isSentimentQuestion: false, isUnsupportedSubset: false, period: '3M' };
  }
  if (
    BREADTH_DOLLAR_TICKER_RE.test(trimmed) ||
    BREADTH_SINGLE_TICKER_SUBJECT_RE.test(trimmed) ||
    BREADTH_POSSESSIVE_TICKER_RE.test(trimmed)
  ) {
    return { isBreadthQuery: false, isHistoricalQuery: false, isImprovementQuery: false, isSentimentQuestion: false, isUnsupportedSubset: false, period: '3M' };
  }
  if (!BREADTH_TRIGGER_RE.test(trimmed)) {
    return { isBreadthQuery: false, isHistoricalQuery: false, isImprovementQuery: false, isSentimentQuestion: false, isUnsupportedSubset: false, period: '3M' };
  }

  let period: '1M' | '3M' | '6M' | '1Y' | '2Y' = '3M';
  if (/\b(?:(?:past|last)\s+month|1\s*month|1m)\b/i.test(trimmed)) period = '1M';
  else if (/\b(?:(?:past|last)\s+(?:6|six)\s+months?|6\s*months?|6m)\b/i.test(trimmed)) period = '6M';
  else if (/\b(?:(?:past|last)\s+year|1\s*year|1y|12\s*months?)\b/i.test(trimmed)) period = '1Y';
  else if (/\b(?:(?:past|last)\s+(?:2|two)\s+years?|2\s*years?|2y|24\s*months?)\b/i.test(trimmed)) period = '2Y';

  return {
    isBreadthQuery: true,
    isHistoricalQuery: BREADTH_HISTORICAL_RE.test(trimmed),
    isImprovementQuery: BREADTH_IMPROVEMENT_RE.test(trimmed),
    isSentimentQuestion: /\bare\s+stocks\s+bullish\b/i.test(trimmed),
    isUnsupportedSubset: /\b(sector[- ]level|sector\s+participation|which\s+sectors|stock\s+lists?|s&p\s*500\s+(?:constituents?|stocks?)|momentum|relative\s+strength|streaks?)\b/i.test(trimmed),
    period,
  };
}

export function classifyQiQuery(
  command: string,
  equityTickersCount: number,
  totalTickersCount: number
): QiQueryRoute {
  if (isStatusQuery(command)) return 'status';
  const isMacroQuery = MACRO_QUERY_RE.test(command);
  const isCompare =
    equityTickersCount >= 2 ||
    (COMPARE_QUERY_RE.test(command) && totalTickersCount >= 2);
  const isNewsQuery = NEWS_QUERY_RE.test(command);
  const isAnrQuery = ANR_QUERY_RE.test(command);
  const isDesQuery = !isMacroQuery && DES_QUERY_RE.test(command);

  if (isCompare && totalTickersCount >= 2) return 'compare';
  if (isNewsQuery) return 'news';
  if (classifyMarketSessionQuery(command).isMarketSession && totalTickersCount === 0) {
    return 'market_session';
  }
  if (isDesQuery && totalTickersCount >= 1 && !(isMacroQuery && equityTickersCount === 0)) return 'des';
  if (isAnrQuery) return 'anr';
  if (isMacroQuery) return 'macro';
  return 'general';
}
