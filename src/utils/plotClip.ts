export interface PlotClipRectInput {
  plotLeft: number;
  plotWidth: number;
  top: number;
  height: number;
  slackX?: number;
}

export interface PlotClipRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes an SVG clipPath rect for a chart plot area with horizontal slack
 * so edge bars/candles/histograms are not clipped in half.
 */
export function getPlotClipRect({
  plotLeft,
  plotWidth,
  top,
  height,
  slackX = 8,
}: PlotClipRectInput): PlotClipRect {
  const safeSlack = Number.isFinite(slackX) ? Math.max(0, slackX) : 8;
  return {
    x: plotLeft - safeSlack,
    y: top,
    width: Math.max(0, plotWidth + safeSlack * 2),
    height: Math.max(0, height),
  };
}
