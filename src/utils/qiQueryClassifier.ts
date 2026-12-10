export const MACRO_QUERY_RE =
  /\b(fred|macro|cpi|inflation|gdp|unemployment|fed|fomc|rate|rates|treasury|yield|yields|oil|crude|brent|wti|gold|commodity|commodities|fx|currency|currencies|polymarket)\b/i;

import { FOCUS_TO_CARD, type FundamentalsCardId, type FundamentalsFocus } from './fundamentalsCards';
import type { QiFundamentalsCardRequest } from './qiFundamentals';

export const COMPARE_QUERY_RE = /\b(compare|vs\.?|versus)\b/i;

export const NEWS_QUERY_RE = /\b(news|headline|headlines|movers|search the web|latest)\b/i;
export const EXPLICIT_NEWS_CUE_RE = /\b(news|headlines?|search the web|latest news|recent news|what's new)\b/i;
export const ANALYSIS_INTENT_RE =
  /\b(explain|analy[sz]e|compare|summari[sz]e|describe|why|how\s+(?:do|does|would|will)|what\s+(?:is|are)|impact|affects?)\b/i;

export function shouldRouteToNews(command: string, screen?: string): boolean {
  if (screen === 'NEWS') return true;
  const cmd = (command || '').trim();
  if (!cmd) return false;
  if (EXPLICIT_NEWS_CUE_RE.test(cmd)) return true;
  if (!NEWS_QUERY_RE.test(cmd)) return false;
  // Broad news match (e.g. "latest", "movers") without explicit news cue:
  // if it also has analysis intent, route to Gemini/DES/macro instead.
  if (ANALYSIS_INTENT_RE.test(cmd)) return false;
  return true;
}

export const ANR_QUERY_RE = /\b(analyst|consensus|rating|ratings|price target|recommendations)\b/i;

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
  /\b(chart|graph|plot|price\s+history|how\s+has\s+.+\s+performed|over\s+the\s+past)\b/i;

export function parseChartQuery(command: string): {
  isChart: boolean;
  period: QiChartPeriod;
  periodNote?: string;
} {
  const cmd = (command || '').trim();
  if (!cmd || !CHART_INTENT_RE.test(cmd)) {
    return { isChart: false, period: '1M' };
  }
  if (/\b(1\s*d|1\s*day|today|intraday)\b/i.test(cmd)) {
    return { isChart: true, period: '1D' };
  }
  if (/\b(5\s*d|5\s*days?|1\s*w|1\s*week|past\s+week)\b/i.test(cmd)) {
    return { isChart: true, period: '1W' };
  }
  if (/\b(3\s*m|3\s*months?|three\s+months?|quarter)\b/i.test(cmd)) {
    return { isChart: true, period: '3M' };
  }
  if (/\b(6\s*m|6\s*months?|six\s+months?)\b/i.test(cmd)) {
    return { isChart: true, period: '6M' };
  }
  if (/\b(1\s*y|1\s*year|past\s+year|one\s+year|12\s*m)\b/i.test(cmd)) {
    return { isChart: true, period: '1Y' };
  }
  if (/\b(ytd|year\s+to\s+date)\b/i.test(cmd)) {
    return {
      isChart: true,
      period: '1Y',
      periodNote: 'Showing 1Y (nearest supported period for YTD)',
    };
  }
  return { isChart: true, period: '1M' };
}

// Card ids are the real FND card ids (see src/utils/fundamentalsCards.ts).
export type QiFundamentalsCardId = FundamentalsCardId;
export type QiFundamentalsPeriod = 'annual' | 'quarterly';

export type { QiFundamentalsCardRequest };

export const FUNDAMENTALS_INTENT_RE =
  /\b(revenue|sales|earnings|net\s+income|eps|margins?|free\s+cash\s+flow|fcf|fundamentals|financials)\b/i;

// Phrases that mention a metric word but are not asking for the statement series.
const FUNDAMENTALS_EXCLUDE_RE =
  /\b(earnings\s+(?:call|calls|date|dates|report|release|surprise|preview|season|transcript)|explain|analy[sz]e|why)\b/i;

const FOCUS_PATTERNS: Array<{ focus: FundamentalsFocus; re: RegExp }> = [
  { focus: 'revenue', re: /\b(revenue|sales)\b/i },
  { focus: 'netIncome', re: /\b(earnings|net\s+income)\b/i },
  { focus: 'eps', re: /\beps\b/i },
  { focus: 'margins', re: /\bmargins?\b/i },
  { focus: 'fcf', re: /\b(free\s+cash\s+flow|fcf)\b/i },
];

export function parseFundamentalsQuery(command: string): {
  isFundamentals: boolean;
  periodType: QiFundamentalsPeriod;
  cardIds: QiFundamentalsCardId[];
  cards: QiFundamentalsCardRequest[];
} {
  const cmd = (command || '').trim();
  if (
    !cmd ||
    !FUNDAMENTALS_INTENT_RE.test(cmd) ||
    FUNDAMENTALS_EXCLUDE_RE.test(cmd) ||
    EXPLICIT_NEWS_CUE_RE.test(cmd) ||
    COMPARE_QUERY_RE.test(cmd)
  ) {
    return { isFundamentals: false, periodType: 'annual', cardIds: [], cards: [] };
  }

  const periodType: QiFundamentalsPeriod = /\b(quarter|quarters|quarterly|qoq)\b/i.test(cmd)
    ? 'quarterly'
    : 'annual';

  const cards: QiFundamentalsCardRequest[] = [];
  for (const { focus, re } of FOCUS_PATTERNS) {
    if (!re.test(cmd)) continue;
    const id = FOCUS_TO_CARD[focus];
    const existing = cards.find((c) => c.id === id);
    if (existing) existing.focuses.push(focus);
    else cards.push({ id, focuses: [focus] });
  }
  if (cards.length === 0) {
    // "fundamentals" / "financials" with no metric: the two most useful FND cards.
    cards.push(
      { id: 'chart-revenue-earnings', focuses: ['revenue'] },
      { id: 'chart-profitability', focuses: ['margins'] }
    );
  }

  return { isFundamentals: true, periodType, cardIds: cards.map((c) => c.id), cards };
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
