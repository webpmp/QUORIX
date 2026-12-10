import { GEMINI_MODEL, GeminiQuotaBreaker } from './qiProviders';

export type QiModelMode = 'auto' | 'gemini' | 'local' | 'none';
export type QiGroundingMode = 'auto' | 'off';

export interface QiModelPrefs {
  mode?: QiModelMode;
  geminiModel?: string;
  localModel?: string;
  grounding?: QiGroundingMode;
}

// Static tier tags for known Gemini models (can go stale as Google updates pricing/tiers).
export const GEMINI_MODEL_TAGS: Record<string, 'FREE TIER' | 'PAID'> = {
  'gemini-4-hydrogen': 'FREE TIER',
  'gemini-3.8-flash': 'FREE TIER',
  'gemini-3.6-flash': 'FREE TIER',
  'gemini-3.5-flash-lite': 'FREE TIER',
  'gemini-4-argon': 'PAID',
  'gemini-4-carbon': 'PAID',
  'gemini-4-neon': 'PAID',
  'gemini-3.1-pro-preview': 'PAID',
};

const EXCLUDED_GEMINI_MODEL_RE =
  /image|live|tts|audio|embedding|imagen|veo|robotics|computer-use|aqa|omni|lyria|genie|banana/i;

export interface QiModelsResponse {
  defaults: {
    mode: QiModelMode;
    order: string;
    grounding: QiGroundingMode;
    geminiModel: string;
    localModel: string | null;
  };
  gemini: {
    configured: boolean;
    models: string[];
    allModels: string[];
    tags: Record<string, 'FREE TIER' | 'PAID'>;
    reason?: string;
    breaker: {
      state: string;
      groundingState?: string;
      lastOutcome: string;
    };
  };
  local: {
    reachable: boolean;
    models: string[];
    cachedAt: string;
  };
  allowSwitch: boolean;
}

export interface EffectiveModelConfig {
  mode: QiModelMode;
  order: string;
  grounding: QiGroundingMode;
  geminiModel: string;
  localModel?: string;
  sources: {
    mode: 'request' | 'env' | 'default';
    geminiModel: 'request' | 'env' | 'default';
    localModel: 'request' | 'env' | 'default';
    grounding: 'request' | 'env' | 'default';
  };
}

const GEMINI_LIST_TTL_MS = 10 * 60 * 1000;
const LOCAL_LIST_TTL_MS = 30 * 1000;

let cachedGeminiList: { models: string[]; allModels: string[]; reason?: string; expiresAt: number } | null = null;
let cachedLocalList: { reachable: boolean; models: string[]; cachedAt: string; expiresAt: number } | null = null;

export function clearModelRegistryCache(): void {
  cachedGeminiList = null;
  cachedLocalList = null;
}

export async function fetchGeminiModelsList(
  aiClient: any,
  forceRefresh = false
): Promise<{ models: string[]; allModels: string[]; reason?: string }> {
  if (!aiClient) {
    return { models: [], allModels: [], reason: 'Gemini API key not configured' };
  }
  const now = Date.now();
  if (!forceRefresh && cachedGeminiList && cachedGeminiList.expiresAt > now) {
    return { models: cachedGeminiList.models, allModels: cachedGeminiList.allModels, reason: cachedGeminiList.reason };
  }

  try {
    const pager = await aiClient.models.list();
    const models: string[] = [];
    const allModels: string[] = [];
    for await (const m of pager) {
      const name = String(m?.name || '').replace(/^models\//, '');
      const methods: string[] = Array.isArray(m?.supportedActions)
        ? m.supportedActions
        : Array.isArray(m?.supportedGenerationMethods)
        ? m.supportedGenerationMethods
        : [];
      if (!name || (methods.length > 0 && !methods.includes('generateContent'))) {
        continue;
      }
      allModels.push(name);
      const isTagged = Object.prototype.hasOwnProperty.call(GEMINI_MODEL_TAGS, name);
      if (isTagged || (name.startsWith('gemini-') && !EXCLUDED_GEMINI_MODEL_RE.test(name))) {
        models.push(name);
      }
    }
    const sortMain = (a: string, b: string) => {
      if (a === 'gemini-4-hydrogen') return -1;
      if (b === 'gemini-4-hydrogen') return 1;
      const rank = (id: string) => {
        const tag = GEMINI_MODEL_TAGS[id];
        if (tag === 'FREE TIER') return 0;
        if (tag === 'PAID') return 1;
        return 2;
      };
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      return b.localeCompare(a);
    };
    models.sort(sortMain);
    allModels.sort(sortMain);
    cachedGeminiList = { models, allModels, expiresAt: now + GEMINI_LIST_TTL_MS };
    return { models, allModels };
  } catch (err: any) {
    const status = err?.status ?? err?.code ?? 'error';
    const reason = `Failed to list Gemini models (${status})`;
    cachedGeminiList = { models: [], allModels: [], reason, expiresAt: now + 60_000 };
    return { models: [], allModels: [], reason };
  }
}

export async function fetchLocalModelsList(
  forceRefresh = false,
  fetchImpl: typeof fetch = fetch
): Promise<{ reachable: boolean; models: string[]; cachedAt: string }> {
  const now = Date.now();
  if (!forceRefresh && cachedLocalList && cachedLocalList.expiresAt > now) {
    return {
      reachable: cachedLocalList.reachable,
      models: cachedLocalList.models,
      cachedAt: cachedLocalList.cachedAt,
    };
  }

  const baseUrl = (process.env.LOCAL_LLM_BASE_URL || 'http://localhost:1234/v1').replace(/\/+$/, '');
  const apiKey = process.env.LOCAL_LLM_API_KEY || 'lm-studio';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  const cachedAt = new Date(now).toISOString();

  try {
    const res = await fetchImpl(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      cachedLocalList = { reachable: false, models: [], cachedAt, expiresAt: now + LOCAL_LIST_TTL_MS };
      return { reachable: false, models: [], cachedAt };
    }
    const data = await res.json();
    const models: string[] = Array.isArray(data?.data)
      ? data.data.map((m: any) => String(m?.id || '').trim()).filter(Boolean)
      : [];
    cachedLocalList = { reachable: models.length > 0, models, cachedAt, expiresAt: now + LOCAL_LIST_TTL_MS };
    return { reachable: models.length > 0, models, cachedAt };
  } catch {
    cachedLocalList = { reachable: false, models: [], cachedAt, expiresAt: now + LOCAL_LIST_TTL_MS };
    return { reachable: false, models: [], cachedAt };
  } finally {
    clearTimeout(timer);
  }
}

export async function buildQiModelsPayload(params: {
  aiClient: any;
  breaker: GeminiQuotaBreaker;
  forceRefresh?: boolean;
}): Promise<QiModelsResponse> {
  const [gem, loc] = await Promise.all([
    fetchGeminiModelsList(params.aiClient, params.forceRefresh),
    fetchLocalModelsList(params.forceRefresh),
  ]);

  const envModeRaw = (process.env.QI_PROVIDER || '').trim().toLowerCase();
  const defaultMode: QiModelMode =
    envModeRaw === 'local' || envModeRaw === 'none' || envModeRaw === 'gemini' ? envModeRaw : 'auto';
  const defaultGrounding: QiGroundingMode =
    (process.env.QI_GROUNDING || 'auto').trim().toLowerCase() === 'off' ? 'off' : 'auto';

  return {
    defaults: {
      mode: defaultMode,
      order: process.env.QI_PROVIDER_ORDER || 'gemini,local',
      grounding: defaultGrounding,
      geminiModel: GEMINI_MODEL,
      localModel: process.env.LOCAL_LLM_MODEL || loc.models[0] || null,
    },
    gemini: {
      configured: Boolean(params.aiClient),
      models: gem.models,
      allModels: gem.allModels,
      tags: GEMINI_MODEL_TAGS,
      ...(gem.reason ? { reason: gem.reason } : {}),
      breaker: {
        state: params.breaker.getStatus(),
        groundingState: params.breaker.getGroundingStatus(GEMINI_MODEL),
        lastOutcome: params.breaker.getLastOutcome(),
      },
    },
    local: loc,
    allowSwitch: (process.env.QI_ALLOW_MODEL_SWITCH || 'true').trim().toLowerCase() !== 'false',
  };
}

export function resolveEffectiveModelConfig(
  reqPrefs: any,
  allowedGeminiModels: string[],
  allowedLocalModels: string[]
): EffectiveModelConfig {
  const allowSwitch = (process.env.QI_ALLOW_MODEL_SWITCH || 'true').trim().toLowerCase() !== 'false';
  const envModeRaw = (process.env.QI_PROVIDER || '').trim().toLowerCase();
  const hasEnvMode = envModeRaw === 'local' || envModeRaw === 'none' || envModeRaw === 'gemini';
  const baseMode: QiModelMode = hasEnvMode ? (envModeRaw as QiModelMode) : 'auto';
  const baseOrder = process.env.QI_PROVIDER_ORDER || 'gemini,local';
  const hasEnvGrounding = (process.env.QI_GROUNDING || '').trim().toLowerCase() === 'off';
  const baseGrounding: QiGroundingMode = hasEnvGrounding ? 'off' : 'auto';
  const hasEnvGeminiModel = Boolean(process.env.GEMINI_MODEL);
  const baseGeminiModel = GEMINI_MODEL;
  const hasEnvLocalModel = Boolean(process.env.LOCAL_LLM_MODEL);
  const baseLocalModel = process.env.LOCAL_LLM_MODEL || undefined;

  const result: EffectiveModelConfig = {
    mode: baseMode,
    order: baseOrder,
    grounding: baseGrounding,
    geminiModel: baseGeminiModel,
    localModel: baseLocalModel,
    sources: {
      mode: hasEnvMode ? 'env' : 'default',
      geminiModel: hasEnvGeminiModel ? 'env' : 'default',
      localModel: hasEnvLocalModel ? 'env' : 'default',
      grounding: hasEnvGrounding ? 'env' : 'default',
    },
  };

  if (!allowSwitch || !reqPrefs || typeof reqPrefs !== 'object') {
    return result;
  }

  if (reqPrefs.mode !== undefined) {
    if (reqPrefs.mode === 'auto' || reqPrefs.mode === 'gemini' || reqPrefs.mode === 'local' || reqPrefs.mode === 'none') {
      result.mode = reqPrefs.mode;
      result.sources.mode = 'request';
    } else {
      console.warn(`[QI PREFS] Ignored unknown mode: ${String(reqPrefs.mode).slice(0, 32)}`);
    }
  }

  if (reqPrefs.grounding !== undefined) {
    if (reqPrefs.grounding === 'auto' || reqPrefs.grounding === 'off') {
      result.grounding = reqPrefs.grounding;
      result.sources.grounding = 'request';
    } else {
      console.warn(`[QI PREFS] Ignored unknown grounding: ${String(reqPrefs.grounding).slice(0, 32)}`);
    }
  }

  if (reqPrefs.geminiModel !== undefined) {
    const gm = String(reqPrefs.geminiModel).trim();
    if (gm && (gm === GEMINI_MODEL || allowedGeminiModels.includes(gm))) {
      result.geminiModel = gm;
      result.sources.geminiModel = 'request';
    } else {
      console.warn(`[QI PREFS] Ignored unknown geminiModel: ${gm.slice(0, 48)}`);
    }
  }

  if (reqPrefs.localModel !== undefined) {
    const lm = String(reqPrefs.localModel).trim();
    if (lm && allowedLocalModels.includes(lm)) {
      result.localModel = lm;
      result.sources.localModel = 'request';
    } else {
      console.warn(`[QI PREFS] Ignored unknown localModel: ${lm.slice(0, 48)}`);
    }
  }

  return result;
}
