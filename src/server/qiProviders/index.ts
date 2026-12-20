import {
  QI_SYSTEM_INSTRUCTION,
  GroundingSource,
  normalizeGroundingSources,
  insertInlineCitations,
} from '../qiGrounding';

export type QiProviderId = 'gemini' | 'local';

export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
export const GEMINI_FALLBACK_MODELS = (process.env.GEMINI_FALLBACK_MODELS || 'gemini-3.8-flash')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export function getGeminiThinkingLevel(
  modelId: string,
  purpose: 'answer' | 'summary' = 'answer'
): 'LOW' | 'MEDIUM' | 'HIGH' | undefined {
  if (!/^gemini-(?:2\.5|3|4)/i.test(modelId)) return undefined;
  const raw =
    purpose === 'summary'
      ? process.env.GEMINI_THINKING_SUMMARY || 'LOW'
      : process.env.GEMINI_THINKING_ANSWER || 'LOW';
  const upper = raw.trim().toUpperCase();
  if (upper === 'LOW' || upper === 'MEDIUM' || upper === 'HIGH') return upper;
  return undefined;
}

export const LOCAL_SYSTEM_INSTRUCTION = [
  QI_SYSTEM_INSTRUCTION,
  'You have no live web access and no live market prices.',
  'Do not state current prices, dates, or recent events from memory.',
  'If the needed data was not provided in the prompt context, say plainly that you do not have live data.',
  'Treat the supplied QUORIX financial data as the authoritative source for all numerical facts, prices, ratios, estimates, and reporting periods.',
  'NEVER use pretrained knowledge to replace retrieved numbers or fill missing financial metrics, prices, or reporting periods.',
  'Always identify the fiscal year or quarter (e.g. FY2025, Q1 2026) when presenting financial results, and clearly distinguish TTM/snapshot metrics from reported annual/quarterly filings.',
  'If a data category (such as segment revenue) is marked unavailable in the context, state plainly that it is unavailable rather than fabricating it.',
  'Synthesize the supplied data into meaningful financial analysis—explaining trends, drivers, and risks—rather than merely repeating raw numbers.',
  'Format groups of comparable financial metrics (such as annual/quarterly financial highlights, TTM snapshot, and market metrics) as Markdown tables (e.g. | Metric | Value |) rather than bullet lists.',
  'Do not write a sources list, references section, or any URLs/links; cite only with [n] markers.',
  'Policy interest rates (such as the Fed funds target rate) are not inflation targets; the Fed’s longer-run inflation goal is 2%.',
].join(' ');

export interface QiGenerateRequest {
  system: string;
  prompt: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  model?: string;
  thinkingPurpose?: 'answer' | 'summary';
  timeoutMs?: number;
  wantGrounding?: boolean;
  temperature?: number;
  maxTokens?: number;
}

export interface QiGenerateResult {
  text: string;
  sources: GroundingSource[];
  providerId: QiProviderId;
  modelId?: string;
  grounded: boolean;
}

export interface QiProvider {
  id: QiProviderId;
  isAvailable(): Promise<boolean>;
  getModelId?: () => Promise<string | null>;
  generate(req: QiGenerateRequest): Promise<QiGenerateResult>;
}

export function sanitizeLocalOutput(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  // Remove <think>...</think> and any unclosed <think>
  let cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '');

  // Remove leaked harmony/tool-call control tokens (e.g. <|channel|>commentary to=GP <|constrain|>json<|message|>...)
  cleaned = cleaned.replace(/<\|channel\|>[\s\S]*$/gi, '').replace(/<\|[^|>]+\|>/g, '');

  // Remove trailing Sources / References sections
  cleaned = cleaned.replace(/\n+(?:#{1,3}\s*)?(?:sources|references)\s*:?[\s\S]*$/i, '');

  // Remove lines that start with [[n] or [n]( or are bare citation-link lists
  const lines = cleaned.split('\n').filter((line) => {
    const t = line.trim();
    if (/^\[\[\d+\]/.test(t)) return false;
    if (/^\[\d+\]\([^)]+\)/.test(t)) return false;
    return true;
  });

  return lines.join('\n').trim();
}

export function filterInvalidCitations(text: string, maxSourceIndex: number): string {
  if (!text) return '';
  return text.replace(/\[(\d+)\]/g, (full, numStr) => {
    const n = parseInt(numStr, 10);
    if (maxSourceIndex > 0 && n >= 1 && n <= maxSourceIndex) {
      return full;
    }
    return '';
  });
}

export class GeminiQuotaBreaker {
  private globalAuthBlockedUntilMs = 0;
  private globalGroundingUnsupportedUntilMs = 0;
  private groundingReason = 'ok';
  private modelBlockedUntilMs = new Map<string, number>();
  private modelGroundingBlockedUntilMs = new Map<string, number>();
  private modelDailyCount = new Map<string, number>();
  private dailyDateKey = '';
  private lastOutcome = 'none';

  constructor(
    private readonly cooldownMs = 60 * 60 * 1000,
    private readonly dailyBudget?: number
  ) {}

  private utcDateKey(nowMs: number): string {
    return new Date(nowMs).toISOString().slice(0, 10);
  }

  private resetIfNewDay(nowMs: number): void {
    const key = this.utcDateKey(nowMs);
    if (this.dailyDateKey !== key) {
      this.dailyDateKey = key;
      this.modelDailyCount.clear();
    }
  }

  isOpen(modelId = GEMINI_MODEL, nowMs = Date.now()): boolean {
    this.resetIfNewDay(nowMs);
    if (this.globalAuthBlockedUntilMs > nowMs) return true;
    const blockedUntil = this.modelBlockedUntilMs.get(modelId) || 0;
    if (blockedUntil > nowMs) return true;
    if (this.dailyBudget !== undefined && this.dailyBudget > 0) {
      const count = this.modelDailyCount.get(modelId) || 0;
      if (count >= this.dailyBudget) return true;
    }
    return false;
  }

  recordSuccess(modelId = GEMINI_MODEL, nowMs = Date.now()): void {
    this.resetIfNewDay(nowMs);
    this.modelDailyCount.set(modelId, (this.modelDailyCount.get(modelId) || 0) + 1);
    this.lastOutcome = 'ok';
  }

  recordQuotaError(err: any, modelId = GEMINI_MODEL, nowMs = Date.now()): void {
    this.resetIfNewDay(nowMs);
    const retryAfterSec = Number(err?.retryAfterSeconds ?? err?.retryAfter);
    const waitMs =
      !isNaN(retryAfterSec) && retryAfterSec > 0
        ? retryAfterSec * 1000
        : this.cooldownMs;
    this.modelBlockedUntilMs.set(modelId, nowMs + waitMs);
    this.lastOutcome = `quota (${err?.status ?? 429}) on ${modelId}`;
  }

  recordNonQuotaError(err: any, modelId = GEMINI_MODEL, nowMs = Date.now()): 'auth' | 'model' | 'other' {
    this.resetIfNewDay(nowMs);
    const status = err?.status ?? err?.code ?? 'error';
    const msg = String(err?.message || err || '');
    if (status === 401 || status === 403 || /API_KEY_INVALID|API key not valid/i.test(msg)) {
      this.globalAuthBlockedUntilMs = nowMs + this.cooldownMs;
      this.lastOutcome = `auth (${status})`;
      return 'auth';
    }
    if (status === 404 || /not found|NOT_FOUND/i.test(msg)) {
      this.lastOutcome = `model-not-found (${status}) on ${modelId}`;
      return 'model';
    }
    this.lastOutcome = `error (${status}) on ${modelId}`;
    return 'other';
  }

  isGroundingOpen(modelId = GEMINI_MODEL, nowMs = Date.now()): boolean {
    if (this.globalAuthBlockedUntilMs > nowMs) return true;
    if (this.globalGroundingUnsupportedUntilMs > nowMs) return true;
    const blocked = this.modelGroundingBlockedUntilMs.get(modelId) || 0;
    return blocked > nowMs;
  }

  recordGroundingError(err: any, modelId = GEMINI_MODEL, nowMs = Date.now()): void {
    const status = err?.status ?? err?.code ?? 'error';
    const msg = String(err?.message || err || '');
    const isLimitZeroOrUnsupported =
      /limit:\s*0|not\s+supported|unsupported|permission|403|400|404/i.test(msg) ||
      status === 400 ||
      status === 403 ||
      status === 404;
    if (isLimitZeroOrUnsupported) {
      this.globalGroundingUnsupportedUntilMs = nowMs + 6 * 60 * 60 * 1000;
      this.groundingReason = "Search grounding: not available on this key's tier";
    } else {
      this.modelGroundingBlockedUntilMs.set(modelId, nowMs + 6 * 60 * 60 * 1000);
      this.groundingReason = 'daily limit reached, resets 00:00 Pacific';
    }
    this.lastOutcome = `grounding-unavailable (${status}) on ${modelId}`;
  }

  getGroundingStatus(modelId = GEMINI_MODEL, nowMs = Date.now()): string {
    if (this.isGroundingOpen(modelId, nowMs)) {
      return this.groundingReason;
    }
    return 'ok';
  }

  getLastOutcome(): string {
    return this.lastOutcome;
  }

  static isQuotaError(err: any): boolean {
    const status = err?.status ?? err?.code;
    if (status === 429) return true;
    const msg = String(err?.message || err || '');
    return /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg);
  }

  static isOverloadedError(err: any): boolean {
    const status = err?.status ?? err?.code;
    if (status === 503) return true;
    const msg = String(err?.message || err || '');
    return /503|UNAVAILABLE|overloaded/i.test(msg);
  }

  getStatus(nowMs = Date.now()): string {
    this.resetIfNewDay(nowMs);
    if (this.globalAuthBlockedUntilMs > nowMs) {
      const hhmm = new Date(this.globalAuthBlockedUntilMs).toISOString().slice(11, 16);
      return `auth cooling down until ${hhmm} UTC`;
    }
    const parts: string[] = [];
    for (const [m, until] of this.modelBlockedUntilMs.entries()) {
      if (until > nowMs) {
        const hhmm = new Date(until).toISOString().slice(11, 16);
        parts.push(`${m}: cooling down until ${hhmm} UTC`);
      }
    }
    if (this.dailyBudget !== undefined && this.dailyBudget > 0) {
      for (const [m, count] of this.modelDailyCount.entries()) {
        parts.push(`${m}: ${count}/${this.dailyBudget}`);
      }
    }
    return parts.length > 0 ? parts.join('; ') : 'available';
  }
}

export function createGeminiProvider(aiClient: any): QiProvider {
  return {
    id: 'gemini',
    async isAvailable() {
      return Boolean(aiClient);
    },
    async generate(req: QiGenerateRequest): Promise<QiGenerateResult> {
      if (!aiClient) throw new Error('Gemini client not configured');
      const usedModel = req.model || GEMINI_MODEL;
      const config: any = {
        systemInstruction: req.system,
      };
      if (req.temperature !== undefined) {
        config.temperature = req.temperature;
      }
      if (req.wantGrounding) {
        config.tools = [{ googleSearch: {} }];
      }
      const thinkingLevel = getGeminiThinkingLevel(usedModel, req.thinkingPurpose);
      if (thinkingLevel) {
        config.thinkingConfig = { thinkingLevel };
      }
      const timeoutMs = req.timeoutMs ?? 25000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        let response: any;
        const contentsPayload =
          Array.isArray(req.history) && req.history.length > 0
            ? [
                ...req.history.map((h) => ({
                  role: h.role === 'assistant' ? 'model' : 'user',
                  parts: [{ text: h.text }],
                })),
                { role: 'user', parts: [{ text: req.prompt }] },
              ]
            : req.prompt;
        try {
          const aiPromise = aiClient.models.generateContent({
            model: usedModel,
            contents: contentsPayload,
            config,
          });
          const timeoutPromise = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Gemini timeout')), timeoutMs);
          });
          response = await Promise.race([aiPromise, timeoutPromise]);
        } catch (firstErr: any) {
          if (config.thinkingConfig && (firstErr?.status === 400 || /thinking/i.test(String(firstErr?.message || '')))) {
            delete config.thinkingConfig;
            response = await aiClient.models.generateContent({
              model: usedModel,
              contents: req.prompt,
              config,
            });
          } else {
            throw firstErr;
          }
        }
        const rawText = response?.text || 'NO DATA RETURNED FROM SYSTEM CORE';
        const groundingMeta = response?.candidates?.[0]?.groundingMetadata;
        const chunks = groundingMeta?.groundingChunks || null;
        const supports = groundingMeta?.groundingSupports || null;
        const { sources, chunkIndexToSourceNumber } = await normalizeGroundingSources(chunks);
        const text = insertInlineCitations(rawText, supports, chunkIndexToSourceNumber);
        return {
          text,
          sources,
          providerId: 'gemini',
          modelId: usedModel,
          grounded: Boolean(req.wantGrounding && sources.length > 0),
        };
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}

export function createLocalProvider(options?: {
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  apiKey?: string;
  fetchImpl?: typeof fetch;
}): QiProvider {
  const baseUrl = (options?.baseUrl || process.env.LOCAL_LLM_BASE_URL || 'http://localhost:1234/v1').replace(/\/+$/, '');
  const configuredModel = options?.model ?? process.env.LOCAL_LLM_MODEL;
  const defaultTimeoutMs = options?.timeoutMs ?? (Number(process.env.LOCAL_LLM_TIMEOUT_MS) || 45000);
  const apiKey = options?.apiKey || process.env.LOCAL_LLM_API_KEY || 'lm-studio';
  const fetchImpl = options?.fetchImpl ?? fetch;

  let cachedAvailable: { ok: boolean; model?: string; error?: unknown; expiresAt: number } | null = null;

  async function probeModels(): Promise<{ ok: boolean; model?: string; error?: unknown }> {
    const now = Date.now();
    if (cachedAvailable && cachedAvailable.expiresAt > now) {
      return { ok: cachedAvailable.ok, model: cachedAvailable.model, error: cachedAvailable.error };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetchImpl(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
      });
      if (!res.ok) {
        const httpErr = new Error(`Local LLM HTTP ${res.status}`);
        cachedAvailable = { ok: false, error: httpErr, expiresAt: now + 30_000 };
        return { ok: false, error: httpErr };
      }
      const data = await res.json();
      const firstModel = data?.data?.[0]?.id;
      const model = configuredModel || firstModel;
      cachedAvailable = { ok: Boolean(model), model, expiresAt: now + 30_000 };
      return { ok: Boolean(model), model };
    } catch (err) {
      cachedAvailable = { ok: false, error: err, expiresAt: now + 30_000 };
      return { ok: false, error: err };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    id: 'local',
    async isAvailable() {
      const probe = await probeModels();
      return probe.ok;
    },
    async getModelId() {
      const probe = await probeModels();
      return probe.model || null;
    },
    async generate(req: QiGenerateRequest): Promise<QiGenerateResult> {
      const probe = await probeModels();
      if (!probe.ok || !probe.model) {
        if (probe.error) throw probe.error;
        throw new Error('Local LLM unavailable');
      }
      const usedModel = req.model || probe.model;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? defaultTimeoutMs);
      try {
        const res = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: usedModel,
            messages: [
              { role: 'system', content: req.system },
              ...(Array.isArray(req.history)
                ? req.history.map((h) => ({ role: h.role, content: h.text }))
                : []),
              { role: 'user', content: req.prompt },
            ],
            temperature: req.temperature ?? 0.2,
            max_tokens: req.maxTokens ?? 700,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Local LLM HTTP ${res.status}`);
        }
        const data = await res.json();
        const raw = data?.choices?.[0]?.message?.content || '';
        const text = sanitizeLocalOutput(raw);
        if (!text) throw new Error('Local LLM empty response');
        return {
          text,
          sources: [],
          providerId: 'local',
          modelId: usedModel,
          grounded: false,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function classifyLocalProviderError(err: unknown): string {
  const e = err as { name?: string; code?: string; status?: number | string; message?: string; cause?: { code?: string } };
  const msg = String(e?.message || '');
  const code = String(e?.code || e?.cause?.code || '');
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError' || /timeout|timed\s*out/i.test(msg)) {
    return 'timeout';
  }
  if (/empty/i.test(msg)) {
    return 'empty response';
  }
  if (e?.status && /^\d{3}$/.test(String(e.status))) {
    return `HTTP ${e.status}`;
  }
  const httpMatch = msg.match(/\bHTTP\s+(\d{3})\b/i);
  if (httpMatch) {
    return `HTTP ${httpMatch[1]}`;
  }
  if (/ECONNREFUSED|ENOTFOUND|ECONNRESET|EHOSTUNREACH|fetch failed|local llm unavailable/i.test(`${code} ${msg}`)) {
    return 'unreachable';
  }
  return 'model error';
}

export async function runQiProviderChain(params: {
  providers: Record<QiProviderId, QiProvider | undefined>;
  breaker: GeminiQuotaBreaker;
  providerOverride?: string;
  providerOrder?: string;
  groundingSetting?: string;
  wantGrounding: boolean;
  geminiSystem: string;
  localSystem: string;
  geminiPrompt: string;
  localPrompt: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  localSources?: GroundingSource[];
  geminiModel?: string;
  localModel?: string;
  timeoutMs?: number;
  temperature?: number;
}): Promise<{
  result: QiGenerateResult | null;
  limitReached: boolean;
  geminiUnavailable: boolean;
  localError?: string;
}> {
  let localError: string | undefined;
  const override = (params.providerOverride ?? process.env.QI_PROVIDER ?? '').trim().toLowerCase();
  if (override === 'none') {
    return { result: null, limitReached: false, geminiUnavailable: false };
  }

  const orderRaw =
    override === 'local'
      ? 'local'
      : override === 'gemini'
      ? 'gemini'
      : (params.providerOrder ?? process.env.QI_PROVIDER_ORDER ?? 'gemini,local');
  const order = orderRaw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is QiProviderId => s === 'gemini' || s === 'local');

  const groundingOff =
    (params.groundingSetting ?? process.env.QI_GROUNDING ?? 'auto').trim().toLowerCase() === 'off';
  const effectiveGrounding = !groundingOff && params.wantGrounding;

  let limitReached = false;
  let geminiUnavailable = false;

  for (const id of order) {
    const provider = params.providers[id];
    if (!provider) continue;

    if (id === 'gemini') {
      const primaryModel = params.geminiModel || GEMINI_MODEL;
      const candidates = [primaryModel, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== primaryModel)];
      let attemptedAny = false;

      for (const candidateModel of candidates) {
        if (params.breaker.isOpen(candidateModel)) {
          limitReached = true;
          continue;
        }
        const candidateGrounding =
          effectiveGrounding && !params.breaker.isGroundingOpen(candidateModel);
        attemptedAny = true;
        try {
          const res = await provider.generate({
            system: params.geminiSystem,
            prompt: params.geminiPrompt,
            history: params.history,
            model: candidateModel,
            wantGrounding: candidateGrounding,
            timeoutMs: params.timeoutMs,
            temperature: params.temperature,
          });
          params.breaker.recordSuccess(candidateModel);
          return { result: res, limitReached, geminiUnavailable };
        } catch (err: any) {
          if (candidateGrounding && (GeminiQuotaBreaker.isQuotaError(err) || err?.status === 400 || err?.status === 403 || err?.status === 404)) {
            // Grounding failed: mark grounding unavailable ONLY (do not open generate breaker)
            params.breaker.recordGroundingError(err, candidateModel);
            continue;
          }
          if (GeminiQuotaBreaker.isQuotaError(err)) {
            params.breaker.recordQuotaError(err, candidateModel);
            limitReached = true;
            continue; // failover to next Gemini model
          }
          if (GeminiQuotaBreaker.isOverloadedError(err)) {
            params.breaker.recordNonQuotaError(err, candidateModel);
            geminiUnavailable = true;
            continue; // failover to next Gemini model
          }
          const kind = params.breaker.recordNonQuotaError(err, candidateModel);
          geminiUnavailable = true;
          const status = err?.status ?? err?.code ?? 'error';
          const msg = String(err?.message || err || '').replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]');
          console.error(`[QI GEMINI] outcome=${kind} status=${status} model=${candidateModel} msg=${msg.slice(0, 160)}`);
          break;
        }
      }
      if (!attemptedAny) {
        limitReached = true;
      }
      continue;
    }

    try {
      {
        const res = await provider.generate({
          system: params.localSystem,
          prompt: params.localPrompt,
          history: params.history,
          model: params.localModel,
          wantGrounding: false,
          timeoutMs: params.timeoutMs,
          temperature: params.temperature,
        });
        const allSources = params.localSources || [];
        const filteredText = filterInvalidCitations(res.text, allSources.length);
        // Keep only sources actually cited in filteredText, and renumber [n] -> [1..k]
        const citedIndices: number[] = [];
        const renumberMap = new Map<number, number>();
        filteredText.replace(/\[(\d+)\]/g, (_m, numStr) => {
          const oldNum = parseInt(numStr, 10);
          if (oldNum >= 1 && oldNum <= allSources.length && !renumberMap.has(oldNum)) {
            citedIndices.push(oldNum - 1);
            renumberMap.set(oldNum, citedIndices.length);
          }
          return _m;
        });
        const sources = citedIndices.map((idx) => allSources[idx]);
        const text =
          renumberMap.size > 0
            ? filteredText.replace(/\[(\d+)\]/g, (full, numStr) => {
                const mapped = renumberMap.get(parseInt(numStr, 10));
                return mapped ? `[${mapped}]` : full;
              })
            : filteredText;
        return {
          result: {
            ...res,
            text,
            sources,
            grounded: sources.length > 0,
          },
          limitReached,
          geminiUnavailable,
        };
      }
    } catch (err) {
      if (id === 'local') {
        localError = classifyLocalProviderError(err);
      }
      // Continue to next provider
    }
  }

  return { result: null, limitReached, geminiUnavailable, ...(localError ? { localError } : {}) };
}
