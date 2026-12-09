import {
  COMPARE_QUERY_RE,
  ANR_QUERY_RE,
  DES_QUERY_RE,
  MACRO_QUERY_RE,
  shouldRouteToNews,
} from '../../utils/qiQueryClassifier';

export type QiDataToolId =
  | 'quote'
  | 'overview'
  | 'earnings'
  | 'analyst'
  | 'institutional'
  | 'macro'
  | 'news';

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
  /\b(describe|overview|business|valuation|fundamentals|margin|margins|cash\s+flow|risks|bull|bear|analyze|analyse|price|quote|earnings|analyst|rating|ratings|target|compare|vs\.?|versus|segments)\b/i;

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
    ANR_QUERY_RE.test(cmd) ||
    DES_QUERY_RE.test(cmd) ||
    (tickers.length >= 1 && DATA_INTENT_RE.test(cmd))
  ) {
    return ['overview', 'quote', 'earnings', 'analyst'];
  }
  return [];
}

export const NUMERIC_GROUNDING_THRESHOLD = 0.75;

export function checkNumericGrounding(
  answerText: string,
  contextText: string
): { ok: boolean; grounded: number; total: number; threshold: number } {
  if (!answerText || !contextText) {
    return { ok: true, grounded: 0, total: 0, threshold: NUMERIC_GROUNDING_THRESHOLD };
  }
  // Strip [n] citation markers before extracting numbers
  const cleanedAnswer = answerText.replace(/\[\d+\]/g, '');
  const answerNums = cleanedAnswer.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) || [];
  if (answerNums.length === 0) {
    return { ok: true, grounded: 0, total: 0, threshold: NUMERIC_GROUNDING_THRESHOLD };
  }

  const normalizedContext = contextText.replace(/,/g, '');
  let grounded = 0;

  for (const rawNum of answerNums) {
    const norm = rawNum.replace(/,/g, '');
    if (normalizedContext.includes(norm)) {
      grounded++;
      continue;
    }
    // Allow 1-decimal rounding match (e.g. 3.88 -> 3.9)
    const val = parseFloat(norm);
    if (!isNaN(val)) {
      const rounded1 = val.toFixed(1);
      const rounded0 = Math.round(val).toString();
      if (normalizedContext.includes(rounded1) || normalizedContext.includes(rounded0)) {
        grounded++;
      }
    }
  }

  return {
    ok: grounded / answerNums.length >= NUMERIC_GROUNDING_THRESHOLD,
    grounded,
    total: answerNums.length,
    threshold: NUMERIC_GROUNDING_THRESHOLD,
  };
}
