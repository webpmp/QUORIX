export const MACRO_QUERY_RE =
  /\b(fred|macro|cpi|inflation|gdp|unemployment|fed|fomc|rate|rates|treasury|yield|yields|oil|crude|brent|wti|gold|commodity|commodities|fx|currency|currencies|polymarket)\b/i;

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

export type QiQueryRoute = 'status' | 'compare' | 'news' | 'anr' | 'des' | 'macro' | 'general';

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
