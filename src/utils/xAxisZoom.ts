export interface XRange {
  start: number;
  end: number;
}

export const MIN_VISIBLE_X_BARS = 5;

/**
 * Clamps a fractional index range [start, end] within [0, totalBars - 1],
 * enforcing a minimum visible span and preventing empty or inverted ranges.
 */
export function clampXRange(
  range: XRange,
  totalBars: number,
  minVisibleBars: number = MIN_VISIBLE_X_BARS
): XRange {
  if (!Number.isFinite(totalBars) || totalBars <= 1) {
    return { start: 0, end: 0 };
  }
  const fullSpan = totalBars - 1;
  const effectiveMinSpan = Math.min(fullSpan, Math.max(1, minVisibleBars - 1));

  const rawStart = Number.isFinite(range.start) ? range.start : 0;
  const rawEnd = Number.isFinite(range.end) ? range.end : fullSpan;
  const rawSpan = Math.max(effectiveMinSpan, Math.min(fullSpan, rawEnd - rawStart));

  let start = rawStart;
  let end = start + rawSpan;

  if (start < 0) {
    start = 0;
    end = rawSpan;
  }
  if (end > fullSpan) {
    end = fullSpan;
    start = Math.max(0, fullSpan - rawSpan);
  }

  return { start, end };
}

/**
 * Converts a cursor X coordinate (in SVG space) to a normalized [0, 1] ratio
 * within the plotting area [plotLeft, plotLeft + plotWidth].
 */
export function xPixelToCursorRatio(
  cursorX: number,
  plotLeft: number,
  plotWidth: number
): number {
  if (!Number.isFinite(cursorX) || !Number.isFinite(plotLeft) || !Number.isFinite(plotWidth) || plotWidth <= 0) {
    return 0.5;
  }
  return Math.max(0, Math.min(1, (cursorX - plotLeft) / plotWidth));
}

/**
 * Computes a new X-axis visible range zoomed by `factor` (>1 zooms in, <1 zooms out)
 * while keeping the fractional bar index at `cursorRatio` fixed at the same relative position.
 */
export function computeCursorCenteredXZoom(params: {
  currentRange: XRange | null;
  totalBars: number;
  cursorRatio: number;
  factor: number;
  minVisibleBars?: number;
}): XRange | null {
  const { currentRange, totalBars, cursorRatio, factor, minVisibleBars = MIN_VISIBLE_X_BARS } = params;
  if (!Number.isFinite(totalBars) || totalBars <= 1) return null;
  if (!Number.isFinite(factor) || factor <= 0) return currentRange;

  const fullSpan = totalBars - 1;
  const effectiveMinSpan = Math.min(fullSpan, Math.max(1, minVisibleBars - 1));
  const base = currentRange ? clampXRange(currentRange, totalBars, minVisibleBars) : { start: 0, end: fullSpan };
  const currentSpan = Math.max(effectiveMinSpan, base.end - base.start);

  const t = Number.isFinite(cursorRatio) ? Math.max(0, Math.min(1, cursorRatio)) : 0.5;
  const anchorIndex = base.start + t * currentSpan;

  const newSpan = Math.max(effectiveMinSpan, Math.min(fullSpan, currentSpan / factor));
  if (newSpan >= fullSpan - 1e-6) {
    return null;
  }

  const newStart = anchorIndex - t * newSpan;
  const newEnd = newStart + newSpan;
  return clampXRange({ start: newStart, end: newEnd }, totalBars, minVisibleBars);
}

/**
 * Pans an X-axis visible range by `deltaBars` (positive pans right/forward in time),
 * preserving the current visible span and clamping to [0, totalBars - 1].
 */
const GRADUATED_LABEL_STEPS = [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 250, 365, 500];

/**
 * Computes an adaptive integer bar step for X-axis date labels based on the
 * currently visible bar count and available plot width, snapping to graduated
 * discrete steps so small incremental zoom changes do not rearrange labels.
 */
export function computeAdaptiveLabelStep(
  visibleBarCount: number,
  plotWidthPx: number,
  minLabelGapPx: number
): number {
  if (!Number.isFinite(visibleBarCount) || visibleBarCount <= 1) return 1;
  const safeWidth = Number.isFinite(plotWidthPx) && plotWidthPx > 0 ? plotWidthPx : 1;
  const safeGap = Number.isFinite(minLabelGapPx) && minLabelGapPx > 0 ? minLabelGapPx : 96;
  const maxLabels = Math.max(3, Math.floor(safeWidth / safeGap));
  const rawStep = Math.max(1, Math.ceil(visibleBarCount / maxLabels));
  for (const step of GRADUATED_LABEL_STEPS) {
    if (step >= rawStep) return step;
  }
  return rawStep;
}

export function panXRange(params: {
  currentRange: XRange | null;
  totalBars: number;
  deltaBars: number;
  minVisibleBars?: number;
}): XRange | null {
  const { currentRange, totalBars, deltaBars, minVisibleBars = MIN_VISIBLE_X_BARS } = params;
  if (!currentRange || !Number.isFinite(totalBars) || totalBars <= 1) return currentRange;
  if (!Number.isFinite(deltaBars) || deltaBars === 0) return currentRange;

  const clamped = clampXRange(currentRange, totalBars, minVisibleBars);
  return clampXRange(
    { start: clamped.start + deltaBars, end: clamped.end + deltaBars },
    totalBars,
    minVisibleBars
  );
}
