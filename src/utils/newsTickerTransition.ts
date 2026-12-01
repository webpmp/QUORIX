import { NewsItem } from '../types';

export type NewsTickerSourceId = 'nyt' | 'news' | 'newsdata' | 'yahoo' | null;

export type NewsTickerTransitionPhase =
  | 'scrolling'
  | 'fading-out'
  | 'fading-in'
  | 'revealing';

export interface ConfiguredNewsSources {
  nyt: boolean;
  news: boolean;
  newsdata: boolean;
}

export interface TickerFeedSnapshot {
  news: NewsItem[];
  activeSource: NewsTickerSourceId;
  configuredSources: ConfiguredNewsSources;
  isSimulated: boolean;
  signature: string;
}

export interface VisibleItemRect {
  key: string;
  left: number;
  right: number;
  width: number;
}

export interface ViewportHorizontalBounds {
  left: number;
  right: number;
  width: number;
}

export interface StaggerPlan {
  delaysByKey: Record<string, number>;
  visibleCount: number;
  maxDelayMs: number;
  totalDurationMs: number;
}

export const FADE_OUT_ITEM_DURATION_MS = 220;
export const FADE_OUT_STAGGER_STEP_MS = 65;
export const FADE_OUT_MAX_STAGGER_SPAN_MS = 260;

export const FADE_IN_ITEM_DURATION_MS = 240;
export const FADE_IN_STAGGER_STEP_MS = 70;
export const FADE_IN_MAX_STAGGER_SPAN_MS = 280;

export const PHASE_SETTLE_BUFFER_MS = 24;
const FALLBACK_VISIBLE_SLOTS = 5;

/**
 * Builds a stable signature representing the displayed news source and headline content.
 * Changes whenever the active source switches or headlines are added, removed, reordered, or updated.
 */
export function computeTickerFeedSignature(
  activeSource: NewsTickerSourceId,
  items: readonly NewsItem[]
): string {
  return `${activeSource || ''}|${items
    .map((item) => `${item.id}:${item.title}:${item.url || ''}`)
    .join('|')}`;
}

/**
 * Computes left-to-right staggered opacity delays for headline items currently inside
 * the visible ticker viewport.
 *
 * - For `fading-out`: visible headlines sweep away left-to-right; off-screen headlines get 0ms.
 * - For `fading-in`: visible headlines sweep in left-to-right; off-screen headlines settle at maxDelayMs
 *   so they are already opaque before scrolling resumes.
 */
export function computeLeftToRightStaggerPlan(
  itemRects: readonly VisibleItemRect[],
  viewport: ViewportHorizontalBounds | null,
  direction: 'out' | 'in',
  fallbackSequenceLength = 0
): StaggerPlan {
  const itemDurationMs =
    direction === 'out' ? FADE_OUT_ITEM_DURATION_MS : FADE_IN_ITEM_DURATION_MS;
  const stepMs =
    direction === 'out' ? FADE_OUT_STAGGER_STEP_MS : FADE_IN_STAGGER_STEP_MS;
  const maxSpanMs =
    direction === 'out' ? FADE_OUT_MAX_STAGGER_SPAN_MS : FADE_IN_MAX_STAGGER_SPAN_MS;

  const delaysByKey: Record<string, number> = {};

  if (viewport && viewport.width > 0 && itemRects.length > 0) {
    const visible = itemRects
      .filter(
        (item) =>
          item.width > 0 && item.right > viewport.left + 1 && item.left < viewport.right - 1
      )
      .sort((a, b) => a.left - b.left);

    if (visible.length > 0) {
      const effectiveStep =
        visible.length <= 1
          ? 0
          : Math.min(stepMs, Math.floor(maxSpanMs / (visible.length - 1)));
      const maxDelayMs = visible.length <= 1 ? 0 : effectiveStep * (visible.length - 1);

      for (const item of itemRects) {
        delaysByKey[item.key] = direction === 'out' ? 0 : maxDelayMs;
      }
      visible.forEach((item, idx) => {
        delaysByKey[item.key] = idx * effectiveStep;
      });

      return {
        delaysByKey,
        visibleCount: visible.length,
        maxDelayMs,
        totalDurationMs: maxDelayMs + itemDurationMs + PHASE_SETTLE_BUFFER_MS,
      };
    }
  }

  // Deterministic fallback when layout measurements are unavailable (e.g., SSR or hidden container)
  const fallbackCount = Math.min(Math.max(0, fallbackSequenceLength), FALLBACK_VISIBLE_SLOTS);
  if (fallbackCount === 0) {
    return {
      delaysByKey,
      visibleCount: 0,
      maxDelayMs: 0,
      totalDurationMs: itemDurationMs + PHASE_SETTLE_BUFFER_MS,
    };
  }

  const effectiveStep =
    fallbackCount <= 1
      ? 0
      : Math.min(stepMs, Math.floor(maxSpanMs / (fallbackCount - 1)));
  const maxDelayMs = fallbackCount <= 1 ? 0 : effectiveStep * (fallbackCount - 1);

  for (let i = 0; i < fallbackSequenceLength; i++) {
    const delay = i < fallbackCount ? i * effectiveStep : direction === 'out' ? 0 : maxDelayMs;
    delaysByKey[`1-${i}`] = delay;
    delaysByKey[`2-${i}`] = direction === 'out' ? 0 : maxDelayMs;
  }

  return {
    delaysByKey,
    visibleCount: fallbackCount,
    maxDelayMs,
    totalDurationMs: maxDelayMs + itemDurationMs + PHASE_SETTLE_BUFFER_MS,
  };
}

export type IncomingFeedAction =
  | 'noop'
  | 'enter-immediately'
  | 'start-fade-out'
  | 'replace-pending'
  | 'interrupt-to-fade-out';

export interface TransitionDecisionInput {
  phase: NewsTickerTransitionPhase;
  hasDisplayedHeadlines: boolean;
  displayedSignature: string;
  pendingSignature: string | null;
  incomingSignature: string;
}

/**
 * Pure transition coordinator that prevents overlapping transitions and stale overwrites
 * when automatic refreshes or source switches occur while a transition is already active.
 */
export function decideIncomingFeedTransition(
  input: TransitionDecisionInput
): IncomingFeedAction {
  const activeTargetSig = input.pendingSignature ?? input.displayedSignature;
  if (input.incomingSignature === activeTargetSig) {
    return 'noop';
  }

  if (!input.hasDisplayedHeadlines) {
    return 'enter-immediately';
  }

  if (input.phase === 'fading-out') {
    // Coalesce onto the in-flight fade-out so we never restart or stack fade-out timers
    return 'replace-pending';
  }

  if (input.phase === 'fading-in') {
    // Headlines are still mounted at opacity 0 prior to reveal; swap straight to the newest feed
    return 'enter-immediately';
  }

  if (input.phase === 'revealing') {
    // Interrupt the visible reveal cleanly and fade out before swapping to the newest feed
    return 'interrupt-to-fade-out';
  }

  return 'start-fade-out';
}

export type SelectableNewsTickerSourceId = Exclude<NewsTickerSourceId, null>;

export type EnabledNewsSources = Record<SelectableNewsTickerSourceId, boolean>;

export const DEFAULT_ENABLED_NEWS_SOURCES: EnabledNewsSources = {
  nyt: true,
  news: true,
  newsdata: true,
  yahoo: true,
};

const ALL_SELECTABLE_SOURCES: readonly SelectableNewsTickerSourceId[] = [
  'nyt',
  'news',
  'newsdata',
  'yahoo',
];

export function isTickerSourceConfigured(
  sourceId: SelectableNewsTickerSourceId,
  configuredSources: ConfiguredNewsSources
): boolean {
  if (sourceId === 'yahoo') return true;
  return Boolean(configuredSources[sourceId]);
}

export function getEnabledTickerSources(
  enabledSources: EnabledNewsSources,
  configuredSources?: ConfiguredNewsSources
): SelectableNewsTickerSourceId[] {
  return ALL_SELECTABLE_SOURCES.filter((id) => {
    if (!enabledSources[id]) return false;
    if (!configuredSources) return true;
    return isTickerSourceConfigured(id, configuredSources);
  });
}

export function toggleTickerSource(
  enabledSources: EnabledNewsSources,
  sourceId: SelectableNewsTickerSourceId
): EnabledNewsSources {
  return {
    ...enabledSources,
    [sourceId]: !enabledSources[sourceId],
  };
}

export function mapNewsItemSourceToId(
  source?: string
): SelectableNewsTickerSourceId | null {
  const normalized = (source || '').trim().toUpperCase();
  if (!normalized) return null;
  if (normalized.includes('NEW YORK TIMES') || normalized === 'NYT') return 'nyt';
  if (normalized.includes('NEWSDATA')) return 'newsdata';
  if (normalized.includes('NEWS API') || normalized === 'NEWSAPI' || normalized === 'NEWS') {
    return 'news';
  }
  if (normalized.includes('YAHOO')) return 'yahoo';
  return null;
}

export function filterTickerNewsByEnabledSources(
  items: NewsItem[],
  enabledSources: EnabledNewsSources
): NewsItem[] {
  return items.filter((item) => {
    const sourceId = mapNewsItemSourceToId(item?.source);
    if (!sourceId) return true;
    return Boolean(enabledSources[sourceId]);
  });
}

export function filterRotationCandidates<T extends SelectableNewsTickerSourceId>(
  allCandidates: readonly T[],
  rawSourcesQuery?: string
): T[] {
  if (rawSourcesQuery === undefined) {
    return [...allCandidates];
  }
  const requested = new Set(
    rawSourcesQuery
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  return allCandidates.filter((id) => requested.has(id));
}

export interface NewsdataRateLimitInfo {
  isRateLimited: boolean;
  resetAtMs: number | null;
  limitType: 'rate' | 'quota' | 'unknown';
}

export function parseNewsdataRateLimit(
  status: number,
  headers: { get(name: string): string | null },
  body?: unknown,
  nowMs: number = Date.now()
): NewsdataRateLimitInfo {
  if (status !== 429) {
    return { isRateLimited: false, resetAtMs: null, limitType: 'unknown' };
  }

  let resetAtMs: number | null = null;
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const trimmed = retryAfter.trim();
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds > 0) {
      resetAtMs = nowMs + seconds * 1000;
    } else {
      const parsedDate = Date.parse(trimmed);
      if (Number.isFinite(parsedDate) && parsedDate > nowMs) {
        resetAtMs = parsedDate;
      }
    }
  }

  if (resetAtMs === null) {
    const resetHeader = headers.get('x-ratelimit-reset');
    if (resetHeader) {
      const numericReset = Number(resetHeader.trim());
      if (Number.isFinite(numericReset) && numericReset > 0) {
        const candidateMs = numericReset < 1e12 ? numericReset * 1000 : numericReset;
        if (candidateMs > nowMs) {
          resetAtMs = candidateMs;
        }
      }
    }
  }

  const bodyObj = body && typeof body === 'object' ? (body as Record<string, any>) : null;
  const rawMsg = String(
    bodyObj?.results?.message || bodyObj?.message || bodyObj?.results?.code || ''
  ).toLowerCase();

  let limitType: 'rate' | 'quota' | 'unknown' = 'unknown';
  if (rawMsg.includes('quota') || rawMsg.includes('credit') || rawMsg.includes('daily')) {
    limitType = 'quota';
  } else if (rawMsg.includes('rate') || rawMsg.includes('too many')) {
    limitType = 'rate';
  }

  return {
    isRateLimited: true,
    resetAtMs,
    limitType,
  };
}

export function formatNewsdataRateLimitMessage(
  rateLimit: { resetAtMs: number | null; limitType?: 'rate' | 'quota' | 'unknown' },
  nowMs: number = Date.now()
): string {
  if (
    typeof rateLimit.resetAtMs === 'number' &&
    Number.isFinite(rateLimit.resetAtMs) &&
    rateLimit.resetAtMs > nowMs
  ) {
    const formattedTime = new Date(rateLimit.resetAtMs).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    });
    const prefix =
      rateLimit.limitType === 'quota'
        ? 'NEWSDATA.IO HEADLINE LIMIT REACHED'
        : 'NEWSDATA.IO USAGE LIMIT REACHED';
    return `${prefix}. TRY AGAIN AT ${formattedTime}.`;
  }

  return 'NEWSDATA.IO USAGE LIMIT REACHED. RESET TIME UNAVAILABLE.';
}

export interface TickerSourceErrors {
  newsdata?: {
    code: 'rate_limit';
    resetAtMs: number | null;
    limitType?: 'rate' | 'quota' | 'unknown';
  };
}

export function getTickerEmptyStateMessage(params: {
  loading: boolean;
  enabledSources: EnabledNewsSources;
  configuredSources: ConfiguredNewsSources;
  sourceErrors?: TickerSourceErrors;
  nowMs?: number;
}): { message: string; isAllDisabled: boolean } {
  if (params.loading) {
    return {
      message: 'CONNECTING LIVE NYT / NEWSAPI / NEWSDATA WIRE...',
      isAllDisabled: false,
    };
  }

  const enabledConfigured = getEnabledTickerSources(
    params.enabledSources,
    params.configuredSources
  );
  if (enabledConfigured.length === 0) {
    return {
      message: 'CLICK A NEWS SOURCE TO SEE LATEST HEADLINES.',
      isAllDisabled: true,
    };
  }

  if (
    params.enabledSources.newsdata &&
    params.configuredSources.newsdata &&
    params.sourceErrors?.newsdata?.code === 'rate_limit'
  ) {
    return {
      message: formatNewsdataRateLimitMessage(
        params.sourceErrors.newsdata,
        params.nowMs
      ),
      isAllDisabled: false,
    };
  }

  return {
    message: 'NO LIVE NEWS HEADLINES AVAILABLE — CHECK NEWS API KEYS IN SETT.',
    isAllDisabled: false,
  };
}
