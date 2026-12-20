export const FORCE_CHART_STATES = [
  'loading-initial',
  'loading-switch',
  'empty',
  'error-initial',
  'error-stale',
  'intraday-few-bars',
  'all-studies-insufficient',
] as const;

export type ForcedChartState = (typeof FORCE_CHART_STATES)[number];

/**
 * Pure parser for the dev/test-only `?forceState=<name>` chart state hook.
 * Strictly returns `null` when `isDevOrTest` is false (production builds).
 */
export function resolveForcedChartState(
  search: string,
  isDevOrTest: boolean
): ForcedChartState | null {
  if (!isDevOrTest) return null;
  const params = new URLSearchParams(search);
  const raw = params.get('forceState');
  if (!raw) return null;
  return (FORCE_CHART_STATES as readonly string[]).includes(raw)
    ? (raw as ForcedChartState)
    : null;
}

export function resolveForcedBarCount(
  search: string,
  isDevOrTest: boolean
): number | null {
  if (!isDevOrTest) return null;
  const params = new URLSearchParams(search);
  const raw = params.get('bars');
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface ChartStatusInput {
  forcedState: ForcedChartState | null;
  rawBarCount: number;
  hasResolvedHistory: boolean;
  isFetching: boolean;
  forcedBarCount?: number | null;
}

export interface ChartStatusResult {
  barSliceCount: number | 'all' | 'none';
  hasResolvedHistoryAttempt: boolean;
  isHistoryFetching: boolean;
}

/**
 * Pure status decision wired by ChartWidget.
 * When `forcedState` is null (normal loaded path or production build),
 * it passes through the live fetch state unchanged.
 */
export function resolveChartStatus(input: ChartStatusInput): ChartStatusResult {
  const { forcedState, rawBarCount, hasResolvedHistory, isFetching, forcedBarCount } = input;
  if (!forcedState) {
    return {
      barSliceCount: 'all',
      hasResolvedHistoryAttempt: rawBarCount > 0 || hasResolvedHistory,
      isHistoryFetching: isFetching,
    };
  }
  switch (forcedState) {
    case 'loading-initial':
      return { barSliceCount: 'none', hasResolvedHistoryAttempt: false, isHistoryFetching: true };
    case 'loading-switch':
      return { barSliceCount: 'all', hasResolvedHistoryAttempt: true, isHistoryFetching: true };
    case 'empty':
    case 'error-initial':
      return { barSliceCount: 'none', hasResolvedHistoryAttempt: true, isHistoryFetching: false };
    case 'error-stale':
      return { barSliceCount: 'all', hasResolvedHistoryAttempt: true, isHistoryFetching: false };
    case 'intraday-few-bars':
    case 'all-studies-insufficient':
      return {
        barSliceCount: forcedBarCount && forcedBarCount > 0 ? forcedBarCount : 3,
        hasResolvedHistoryAttempt: rawBarCount > 0,
        isHistoryFetching: false,
      };
  }
}
