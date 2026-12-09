import {
  QI_SYSTEM_INSTRUCTION,
  GroundingSource,
  normalizeGroundingSources,
  insertInlineCitations,
} from '../qiGrounding';

export type QiProviderId = 'gemini' | 'local';

export const LOCAL_SYSTEM_INSTRUCTION = [
  QI_SYSTEM_INSTRUCTION,
  'You have no live web access and no live market prices.',
  'Do not state current prices, dates, or recent events from memory.',
  'If the needed data was not provided in the prompt context, say plainly that you do not have live data.',
].join(' ');

export interface QiGenerateRequest {
  system: string;
  prompt: string;
  timeoutMs?: number;
  wantGrounding?: boolean;
  temperature?: number;
  maxTokens?: number;
}

export interface QiGenerateResult {
  text: string;
  sources: GroundingSource[];
  providerId: QiProviderId;
  grounded: boolean;
}

export interface QiProvider {
  id: QiProviderId;
  isAvailable(): Promise<boolean>;
  generate(req: QiGenerateRequest): Promise<QiGenerateResult>;
}

export function sanitizeLocalOutput(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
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
  private blockedUntilMs = 0;
  private dailyCount = 0;
  private dailyDateKey = '';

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
      this.dailyCount = 0;
    }
  }

  isOpen(nowMs = Date.now()): boolean {
    this.resetIfNewDay(nowMs);
    if (this.blockedUntilMs > nowMs) return true;
    if (this.dailyBudget !== undefined && this.dailyBudget > 0 && this.dailyCount >= this.dailyBudget) {
      return true;
    }
    return false;
  }

  recordSuccess(nowMs = Date.now()): void {
    this.resetIfNewDay(nowMs);
    this.dailyCount++;
  }

  recordQuotaError(err: any, nowMs = Date.now()): void {
    this.resetIfNewDay(nowMs);
    const retryAfterSec = Number(err?.retryAfterSeconds ?? err?.retryAfter);
    const waitMs =
      !isNaN(retryAfterSec) && retryAfterSec > 0
        ? retryAfterSec * 1000
        : this.cooldownMs;
    this.blockedUntilMs = nowMs + waitMs;
  }

  static isQuotaError(err: any): boolean {
    const status = err?.status ?? err?.code;
    if (status === 429) return true;
    const msg = String(err?.message || err || '');
    return /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg);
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
      const config: any = {
        systemInstruction: req.system,
      };
      if (req.temperature !== undefined) {
        config.temperature = req.temperature;
      }
      if (req.wantGrounding) {
        config.tools = [{ googleSearch: {} }];
      }

      const timeoutMs = req.timeoutMs ?? 25000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const aiPromise = aiClient.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: req.prompt,
          config,
        });
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Gemini timeout')), timeoutMs);
        });
        const response = await Promise.race([aiPromise, timeoutPromise]);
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

  let cachedAvailable: { ok: boolean; model?: string; expiresAt: number } | null = null;

  async function probeModels(): Promise<{ ok: boolean; model?: string }> {
    const now = Date.now();
    if (cachedAvailable && cachedAvailable.expiresAt > now) {
      return { ok: cachedAvailable.ok, model: cachedAvailable.model };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetchImpl(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
      });
      if (!res.ok) {
        cachedAvailable = { ok: false, expiresAt: now + 30_000 };
        return { ok: false };
      }
      const data = await res.json();
      const firstModel = data?.data?.[0]?.id;
      const model = configuredModel || firstModel;
      cachedAvailable = { ok: Boolean(model), model, expiresAt: now + 30_000 };
      return { ok: Boolean(model), model };
    } catch {
      cachedAvailable = { ok: false, expiresAt: now + 30_000 };
      return { ok: false };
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
    async generate(req: QiGenerateRequest): Promise<QiGenerateResult> {
      const probe = await probeModels();
      if (!probe.ok || !probe.model) {
        throw new Error('Local LLM unavailable');
      }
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
            model: probe.model,
            messages: [
              { role: 'system', content: req.system },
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
          grounded: false,
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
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
  localSources?: GroundingSource[];
  timeoutMs?: number;
  temperature?: number;
}): Promise<{
  result: QiGenerateResult | null;
  limitReached: boolean;
}> {
  const override = (params.providerOverride ?? process.env.QI_PROVIDER ?? '').trim().toLowerCase();
  if (override === 'none') {
    return { result: null, limitReached: false };
  }

  const orderRaw =
    override === 'local'
      ? 'local'
      : (params.providerOrder ?? process.env.QI_PROVIDER_ORDER ?? 'gemini,local');
  const order = orderRaw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is QiProviderId => s === 'gemini' || s === 'local');

  const groundingOff =
    (params.groundingSetting ?? process.env.QI_GROUNDING ?? 'auto').trim().toLowerCase() === 'off';
  const effectiveGrounding = !groundingOff && params.wantGrounding;

  let limitReached = false;

  for (const id of order) {
    const provider = params.providers[id];
    if (!provider) continue;

    if (id === 'gemini' && params.breaker.isOpen()) {
      limitReached = true;
      continue;
    }

    if (!(await provider.isAvailable())) continue;

    try {
      if (id === 'gemini') {
        const res = await provider.generate({
          system: params.geminiSystem,
          prompt: params.geminiPrompt,
          wantGrounding: effectiveGrounding,
          timeoutMs: params.timeoutMs,
          temperature: params.temperature,
        });
        params.breaker.recordSuccess();
        return { result: res, limitReached };
      } else {
        const res = await provider.generate({
          system: params.localSystem,
          prompt: params.localPrompt,
          wantGrounding: false,
          timeoutMs: params.timeoutMs,
          temperature: params.temperature,
        });
        const sources = params.localSources || [];
        const text = filterInvalidCitations(res.text, sources.length);
        return {
          result: {
            ...res,
            text,
            sources,
            grounded: sources.length > 0,
          },
          limitReached,
        };
      }
    } catch (err) {
      if (id === 'gemini' && GeminiQuotaBreaker.isQuotaError(err)) {
        params.breaker.recordQuotaError(err);
        limitReached = true;
      }
      // Continue to next provider
    }
  }

  return { result: null, limitReached };
}
