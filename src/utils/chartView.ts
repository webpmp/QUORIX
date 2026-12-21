export type ChartFetchError = 'none' | 'network' | 'http' | 'timeout';

export type ChartViewKind =
  | 'loading'
  | 'switching'
  | 'empty'
  | 'error'
  | 'stale'
  | 'ready';

export interface ChartViewInput {
  barCount: number;
  hasResolvedHistory: boolean;
  isFetching: boolean;
  fetchError: ChartFetchError;
  hasCachedBars: boolean;
  dataQuality?: 'complete' | 'recovered' | 'incomplete' | 'stale';
}

export interface ChartViewModel {
  kind: ChartViewKind;
  message: string | null;
  showRetry: boolean;
  dimContent: boolean;
  showStaleTag: boolean;
}

export interface ChartVisualFlags {
  showLoadingSkeleton: boolean;
  showProgressLine: boolean;
  dimContent: boolean;
  showRetry: boolean;
  showStaleTag: boolean;
}

/**
 * Pure mapping from chart view kind to minimal visual flags.
 * Loaded ('ready') state enables zero extra visual overlays.
 */
export function getChartVisualFlags(
  kind: ChartViewKind,
  dataQuality?: 'complete' | 'recovered' | 'incomplete' | 'stale'
): ChartVisualFlags {
  return {
    showLoadingSkeleton: kind === 'loading',
    showProgressLine: kind === 'switching',
    dimContent: kind === 'switching' || kind === 'stale',
    showRetry: kind === 'error' || kind === 'stale',
    showStaleTag: kind === 'stale' || dataQuality === 'stale',
  };
}

const ERROR_REASONS: Record<Exclude<ChartFetchError, 'none'>, string> = {
  network: 'network',
  http: 'server error',
  timeout: 'timed out',
};

/**
 * Pure view-model derivation for the Graph Price panel.
 * Distinguishes loading, switching, empty, error, stale, and ready states
 * without altering the loaded layout geometry.
 */
export function deriveChartView(input: ChartViewInput): ChartViewModel {
  const hasBars = input.barCount > 0;
  const hasError = input.fetchError !== 'none';

  if (input.isFetching) {
    if (!hasBars) {
      return {
        kind: 'loading',
        message: 'Loading price history…',
        showRetry: false,
        dimContent: false,
        showStaleTag: false,
      };
    }
    return {
      kind: 'switching',
      message: null,
      showRetry: false,
      dimContent: true,
      showStaleTag: input.dataQuality === 'stale',
    };
  }

  if (hasError) {
    const reason = ERROR_REASONS[input.fetchError as Exclude<ChartFetchError, 'none'>];
    if (!hasBars) {
      return {
        kind: 'error',
        message: `Couldn't load data (${reason})`,
        showRetry: true,
        dimContent: false,
        showStaleTag: false,
      };
    }
    return {
      kind: 'stale',
      message: `Showing cached data (${reason})`,
      showRetry: true,
      dimContent: true,
      showStaleTag: true,
    };
  }

  if (!hasBars) {
    if (!input.hasResolvedHistory) {
      return {
        kind: 'loading',
        message: 'Loading price history…',
        showRetry: false,
        dimContent: false,
        showStaleTag: false,
      };
    }
    return {
      kind: 'empty',
      message: 'No data for this range',
      showRetry: false,
      dimContent: false,
      showStaleTag: false,
    };
  }

  return {
    kind: 'ready',
    message: null,
    showRetry: false,
    dimContent: false,
    showStaleTag: input.dataQuality === 'stale',
  };
}
