export const MACRO_QUERY_RE =
  /\b(fred|macro|cpi|inflation|gdp|unemployment|fed|fomc|rate|rates|treasury|yield|yields|oil|crude|brent|wti|gold|commodity|commodities|fx|currency|currencies|polymarket)\b/i;

import { FOCUS_TO_CARD, type FundamentalsCardId, type FundamentalsFocus } from './fundamentalsCards';
import type { QiFundamentalsCardRequest } from './qiFundamentals';

export const COMPARE_QUERY_RE = /\b(compare|vs\.?|versus)\b/i;

export const NEWS_QUERY_RE = /\b(news|headline|headlines|movers|search the web|latest)\b/i;
export const EXPLICIT_NEWS_CUE_RE = /\b(news|headlines?|search the web|latest news|recent news|what's new)\b/i;
export const ANALYSIS_INTENT_RE =
  /\b(explain|analy[sz]e|compare|summari[sz]e|describe|why|how\s+(?:do|does|would|will)|what\s+(?:is|are)|impact|affects?)\b/i;

const FINANCIAL_METRIC_CUE_RE =
  /\b(revenue|sales|net\s+income|operating\s+income|gross\s+profit|ebitda|eps|margin|margins|cash\s+flow|fcf|free\s+cash\s+flow|market\s+cap|p\/e|pe\s+ratio|dividend|roe|roa|debt|balance\s+sheet|income\s+statement|earnings|valuation|fundamentals|financials)\b/i;

export function shouldRouteToNews(command: string, screen?: string): boolean {
  if (screen === 'NEWS') return true;
  const cmd = (command || '').trim();
  if (!cmd) return false;
  if (EXPLICIT_NEWS_CUE_RE.test(cmd)) return true;
  if (!NEWS_QUERY_RE.test(cmd)) return false;
  // Broad news match (e.g. "latest", "movers") without explicit news cue:
  // if it has financial-metric or analysis intent, route to data-first analysis instead.
  if (FINANCIAL_METRIC_CUE_RE.test(cmd)) return false;
  if (ANALYSIS_INTENT_RE.test(cmd)) return false;
  return true;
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
  /\b(chart|graph|plot|price\s+history|price\s+chart|stock\s+price|share\s+price|how\s+has\s+.+\s+(?:performed|traded|done)|over\s+the\s+(?:past|last))\b/i;

const EXPLICIT_PRICE_PHRASE_RE = /\b(price\s+chart|stock\s+price|share\s+price|price\s+history)\b/i;
const GENERIC_CHART_WORD_RE = /\b(chart|graph|plot)\b/i;
const PRICE_CUE_OR_PERIOD_RE =
  /\b(price\s+history|price\s+chart|stock\s+price|share\s+price|how\s+has\s+.+\s+(?:performed|traded|done)|over\s+the\s+(?:past|last)|1\s*d|1\s*day|today|intraday|5\s*d|5\s*days?|1\s*w|1\s*week|past\s+week|1\s*m|1\s*month|3\s*m|3\s*months?|three\s+months?|6\s*m|6\s*months?|six\s+months?|1\s*y|1\s*year|past\s+year|last\s+year|one\s+year|12\s*m|ytd|year\s+to\s+date|this\s+year)\b/i;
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
  /\b(earnings\s+(?:call|calls|date|dates|report|release|surprise|preview|season|transcript)|when\s+does\s+.+\s+report|next\s+earnings|explain|analy[sz]e|why)\b/i;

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
  if (!cmd || COMPARE_QUERY_RE.test(cmd) || EXPLICIT_NEWS_CUE_RE.test(cmd)) {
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

export type QiQueryRoute = 'status' | 'chart' | 'fundamentals' | 'compare' | 'news' | 'anr' | 'des' | 'macro' | 'general';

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
  if (isDesQuery && totalTickersCount >= 1 && !(isMacroQuery && equityTickersCount === 0)) return 'des';
  if (isNewsQuery) return 'news';
  if (isAnrQuery) return 'anr';
  if (isMacroQuery) return 'macro';
  return 'general';
}
