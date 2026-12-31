import {
  COMPARE_QUERY_RE,
  isAnalystQuery,
  DES_QUERY_RE,
  MACRO_QUERY_RE,
  shouldRouteToNews,
  classifyMarketSessionQuery,
} from '../../utils/qiQueryClassifier';

export type QiDataToolId =
  | 'quote'
  | 'overview'
  | 'earnings'
  | 'analyst'
  | 'institutional'
  | 'macro'
  | 'news'
  | 'market_session';

export interface QiDataSource {
  provider: string;
  label: string;
  url?: string;
  asOf: string;
}

export interface QiDataResult<T = unknown> {
  tool: QiDataToolId;
  data: T;
  sources: QiDataSource[];
  providerUsed: string;
}

export const DATA_TOOL_TTL_MS: Record<QiDataToolId, number> = {
  quote: 30 * 1000,
  news: 60 * 1000,
  macro: 15 * 60 * 1000,
  overview: 60 * 60 * 1000,
  earnings: 60 * 60 * 1000,
  analyst: 60 * 60 * 1000,
  institutional: 60 * 60 * 1000,
  market_session: 60 * 1000,
};

export class QiDataResilience {
  private cache = new Map<string, { value: any; expiresAt: number }>();
  private inFlight = new Map<string, Promise<any>>();
  private providerBlockedUntil = new Map<string, number>();
  private providerDailyCount = new Map<string, number>();
  private dailyDateKey = '';

  private resetIfNewDay(nowMs: number): void {
    const key = new Date(nowMs).toISOString().slice(0, 10);
    if (this.dailyDateKey !== key) {
      this.dailyDateKey = key;
      this.providerDailyCount.clear();
    }
  }

  isProviderAvailable(provider: string, budget?: number, nowMs = Date.now()): boolean {
    this.resetIfNewDay(nowMs);
    const blocked = this.providerBlockedUntil.get(provider) || 0;
    if (blocked > nowMs) return false;
    if (budget !== undefined && budget > 0) {
      const used = this.providerDailyCount.get(provider) || 0;
      if (used >= budget) return false;
    }
    return true;
  }

  recordProviderSuccess(provider: string, nowMs = Date.now()): void {
    this.resetIfNewDay(nowMs);
    this.providerDailyCount.set(provider, (this.providerDailyCount.get(provider) || 0) + 1);
  }

  recordProviderFailure(provider: string, cooldownMs = 5 * 60 * 1000, nowMs = Date.now()): void {
    this.providerBlockedUntil.set(provider, nowMs + cooldownMs);
  }

  async getOrFetch<T>(
    key: string,
    ttlMs: number,
    fetcher: () => Promise<T>,
    nowMs = Date.now()
  ): Promise<T> {
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > nowMs) {
      return cached.value as T;
    }

    const existing = this.inFlight.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const promise = fetcher()
      .then((val) => {
        this.cache.set(key, { value: val, expiresAt: Date.now() + ttlMs });
        this.inFlight.delete(key);
        return val;
      })
      .catch((err) => {
        this.inFlight.delete(key);
        throw err;
      });

    this.inFlight.set(key, promise);
    return promise;
  }
}

export async function withProviderTimeout<T>(
  fn: () => Promise<T>,
  timeoutMs = 3000
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Provider timeout')), timeoutMs);
    });
    return await Promise.race([fn(), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const DATA_INTENT_RE =
  /\b(tell\s+me\s+about|about|describe|overview|profile|summary|business|valuation|fundamentals|financials|revenue|sales|income|profit|ebitda|eps|margin|margins|cash\s+flow|fcf|free\s+cash\s+flow|debt|roe|roa|current\s+ratio|market\s+cap|dividend|yield|risks?|bull|bear|analyze|analyse|performance|outlook|price|quote|earnings|analyst|rating|ratings|target|compare|vs\.?|versus|segments|latest|current)\b/i;

export function buildQiDataPlan(
  command: string,
  tickers: string[],
  screen?: string
): QiDataToolId[] {
  const cmd = (command || '').trim();
  if (!cmd && tickers.length === 0) return [];

  if (shouldRouteToNews(cmd, screen)) {
    return ['news'];
  }
  if (classifyMarketSessionQuery(cmd, tickers).isMarketSession) {
    return ['market_session', 'news'];
  }
  if (screen === 'INST' || /\b(inst|institutional|13f|holdings)\b/i.test(cmd)) {
    return ['institutional'];
  }
  if (MACRO_QUERY_RE.test(cmd) && tickers.length === 0) {
    return ['macro'];
  }
  if (
    COMPARE_QUERY_RE.test(cmd) && tickers.length >= 2
  ) {
    return ['overview', 'quote', 'earnings', 'analyst'];
  }
  if (
    screen === 'DES' ||
    screen === 'ANR' ||
    isAnalystQuery(cmd, tickers) ||
    DES_QUERY_RE.test(cmd) ||
    (tickers.length >= 1 && DATA_INTENT_RE.test(cmd))
  ) {
    return ['overview', 'quote', 'earnings', 'analyst'];
  }
  return [];
}

export const NUMERIC_GROUNDING_THRESHOLD = 0.75;

const FINANCIAL_CLAIM_RE =
  /(?:\$\s*\d+(?:,\d{3})*(?:\.\d+)?(?:\s*[BMKTbmkt](?:illion|rillion)?)?|\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%|percent|billion|million|trillion|[BMKT]|\bx\b))/gi;

export function checkNumericGrounding(
  answerText: string,
  contextText: string
): { ok: boolean; grounded: number; total: number; threshold: number; unsupported: string[] } {
  if (!answerText || !contextText) {
    return { ok: true, grounded: 0, total: 0, threshold: NUMERIC_GROUNDING_THRESHOLD, unsupported: [] };
  }
  // Strip [n] citation markers before extracting financial claims
  const cleanedAnswer = answerText.replace(/\[\d+\]/g, '');
  const claims = cleanedAnswer.match(FINANCIAL_CLAIM_RE) || [];
  if (claims.length === 0) {
    return { ok: true, grounded: 0, total: 0, threshold: NUMERIC_GROUNDING_THRESHOLD, unsupported: [] };
  }

  const normalizedContext = contextText.replace(/,/g, '');
  let grounded = 0;
  const unsupported: string[] = [];

  for (const claim of claims) {
    const numMatch = claim.match(/\d+(?:,\d{3})*(?:\.\d+)?/);
    if (!numMatch) {
      grounded++;
      continue;
    }
    const norm = numMatch[0].replace(/,/g, '');
    const val = parseFloat(norm);
    const candidates = [norm];
    if (!isNaN(val)) {
      candidates.push(val.toFixed(1), val.toFixed(2), Math.round(val).toString());
      // Scale conversions: B <-> M <-> T
      if (/(?:b|billion)\b/i.test(claim)) {
        candidates.push((val * 1000).toFixed(0), (val * 1000).toFixed(1), (val / 1000).toFixed(2));
      } else if (/(?:m|million)\b/i.test(claim)) {
        candidates.push((val / 1000).toFixed(2), (val / 1000).toFixed(1));
      } else if (/(?:t|trillion)\b/i.test(claim)) {
        candidates.push((val * 1000).toFixed(1), (val * 1000).toFixed(2));
      }
      // Percentage <-> decimal (e.g. 31.5% <-> 0.315)
      if (/%|percent/i.test(claim)) {
        candidates.push((val / 100).toFixed(3), (val / 100).toFixed(2));
      }
    }
    if (candidates.some((c) => normalizedContext.includes(c))) {
      grounded++;
    } else {
      unsupported.push(claim.trim());
    }
  }

  return {
    ok: grounded / claims.length >= NUMERIC_GROUNDING_THRESHOLD,
    grounded,
    total: claims.length,
    threshold: NUMERIC_GROUNDING_THRESHOLD,
    unsupported,
  };
}
