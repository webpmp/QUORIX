export interface LeftAxisPillLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  centerY: number;
  textX: number;
  textY: number;
}

export interface XAxisPillLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  textX: number;
  textY: number;
}

export function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

/**
 * Computes the clamped layout for a left-axis price pill within the left gutter.
 */
export function computeLeftAxisPill(params: {
  rawY: number;
  plotTop: number;
  plotBottom: number;
  gutterRightX: number;
  pillWidth: number;
  pillHeight?: number;
}): LeftAxisPillLayout {
  const pillHeight = params.pillHeight ?? 16;
  const halfH = pillHeight / 2;
  const centerY = clamp(params.rawY, params.plotTop + halfH, params.plotBottom - halfH);
  const x = Math.max(2, params.gutterRightX - params.pillWidth - 4);
  const y = centerY - halfH;
  return {
    x,
    y,
    width: params.pillWidth,
    height: pillHeight,
    centerY,
    textX: x + params.pillWidth - 4,
    textY: centerY + 3.5,
  };
}

/**
 * Returns true if a left-axis pill centered at `pillCenterY` would overlap a tick label at `tickY`.
 */
export function doesPillOverlapTick(
  pillCenterY: number,
  pillHeight: number,
  tickY: number,
  minGap = 2,
): boolean {
  const tickHalfHeight = 5;
  return Math.abs(pillCenterY - tickY) < pillHeight / 2 + tickHalfHeight + minGap;
}

/**
 * Returns true if two vertical pill rects are within `minGap` px of each other.
 */
export function doPillsOverlap(
  a: { y: number; height: number },
  b: { y: number; height: number },
  minGap = 2,
): boolean {
  return a.y < b.y + b.height + minGap && b.y < a.y + a.height + minGap;
}

/**
 * Returns true if an x-axis pill is within `minGap` px of an x-axis tick label.
 */
export function doesXAxisPillOverlapTick(
  pill: { x: number; width: number },
  tickX: number,
  label: string,
  anchor: 'start' | 'middle' | 'end',
  minGap = 4,
): boolean {
  const tickW = label.length * 7.2;
  const tickLeft =
    anchor === 'start' ? tickX : anchor === 'end' ? tickX - tickW : tickX - tickW / 2;
  const tickRight = tickLeft + tickW;
  return pill.x < tickRight + minGap && tickLeft < pill.x + pill.width + minGap;
}

/**
 * Computes the clamped layout for an x-axis date/time pill.
 */
export function computeXAxisPill(params: {
  rawX: number;
  minX: number;
  maxX: number;
  axisY: number;
  pillWidth: number;
  pillHeight?: number;
}): XAxisPillLayout {
  const pillHeight = params.pillHeight ?? 16;
  const halfW = params.pillWidth / 2;
  const x = clamp(params.rawX - halfW, params.minX, params.maxX - params.pillWidth);
  return {
    x,
    y: params.axisY,
    width: params.pillWidth,
    height: pillHeight,
    textX: x + halfW,
    textY: params.axisY + pillHeight / 2 + 3.5,
  };
}
