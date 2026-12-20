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
