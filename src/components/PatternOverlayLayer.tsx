import React from 'react';
import { CHART_THEME } from './chart/chartTheme';
import {
  getPatternAnchorDisplayIndex,
  getPatternPlacementSide,
  type DisplayMappedPattern,
} from '../utils/patternDetection';
import type { DetectionBar, DisplayBar } from '../utils/detectionSeries';

export type { DisplayMappedPattern };

import {
  placePatternLabels,
  type LeaderLine,
  type PatternLabelInput,
  type Rect as PlacerRect,
} from '../utils/patternLabelPlacement';

export const PATTERN_TRENDLINE_STYLE = {
  strokeWidth: 1,
  strokeDasharray: '1.5,2.5',
  confirmedOpacity: 0.54,
  formingOpacity: 0.33,
} as const;

export const PATTERN_LABEL_HALO_STYLE = {
  strokeWidth: 3,
  paintOrder: 'stroke' as const,
  strokeLinejoin: 'round' as const,
};

export interface PatternOverlayLayerProps {
  mappedPatterns: DisplayMappedPattern[];
  displayBars: DisplayBar[];
  detectionBars: DetectionBar[];
  getX: (index: number) => number;
  getY: (price: number) => number;
  candleWidth: number;
  plotLeft?: number;
  plotRight?: number;
  plotTop?: number;
  plotBottom?: number;
  obstacles?: PlacerRect[];
}

export const SHORT_PATTERN_NAMES: Record<string, string> = {
  // Structural patterns (Stage 2)
  double_top: 'DBL TOP',
  double_bottom: 'DBL BTM',
  triple_top: 'TRI TOP',
  triple_bottom: 'TRI BTM',
  head_and_shoulders: 'H&S',
  inverse_head_and_shoulders: 'INV H&S',
  rectangle: 'RECTANGLE',
  // Structural patterns (Stage 3: Trendline)
  ascending_triangle: 'ASC TRI',
  descending_triangle: 'DESC TRI',
  symmetrical_triangle: 'SYM TRI',
  rising_wedge: 'RISE WEDGE',
  falling_wedge: 'FALL WEDGE',
  broadening: 'MEGAPHONE',
  bull_flag: 'BULL FLAG',
  bear_flag: 'BEAR FLAG',
  pennant: 'PENNANT',
  // Candlestick patterns (Stage 1)
  three_white_soldiers: '3 SOLDIERS',
  three_black_crows: '3 CROWS',
  bullish_engulfing: 'BULL ENGULF',
  bearish_engulfing: 'BEAR ENGULF',
  morning_star: 'MORNING STAR',
  evening_star: 'EVENING STAR',
  hammer: 'HAMMER',
  inverted_hammer: 'INV HAMMER',
  hanging_man: 'HANG MAN',
  shooting_star: 'SHOOT STAR',
  doji: 'DOJI',
};

/**
 * Pattern rarity / priority ranking for on-chart text labels (capped at 6 total).
 * Structural patterns rank strictly above candlestick patterns (7..10 vs 1..5),
 * following structural precedence (H&S > triple > double > rectangle) and candlestick rarity.
 */
export const PATTERN_RARITY_PRIORITY: Record<string, number> = {
  // Structural patterns (ranked above candlestick)
  head_and_shoulders: 10,
  inverse_head_and_shoulders: 10,
  triple_top: 9,
  triple_bottom: 9,
  double_top: 8,
  double_bottom: 8,
  rectangle: 7,
  // Candlestick patterns
  morning_star: 5,
  evening_star: 5,
  three_white_soldiers: 5,
  three_black_crows: 5,
  hammer: 4,
  hanging_man: 4,
  shooting_star: 4,
  inverted_hammer: 4,
  bullish_engulfing: 3,
  bearish_engulfing: 3,
  doji: 1,
};

export const PATTERN_SPACING = {
  candleToMarkerGap: 6,
  markerHeight: 10,
  markerToLabelGap: 4,
  labelHeight: 11, // font size 9.5px monospace with line box height
  stackTotalHeight: 31, // 6 + 10 + 4 + 11
};

export interface LabelPlacement {
  text: string;
  x: number;
  y: number; // Text baseline / anchor Y
  textAnchor: 'start' | 'middle' | 'end';
  renderLabel: boolean;
  markerY: number;
  renderMarker: boolean;
}

/**
 * Pure envelope-aware layout calculation for placing pattern marker and text label.
 * - Horizontal extent calculated after edge clamping.
 * - Anchor clears highest high ('above') or lowest low ('below') across all displayed candles intersecting horizontal extent.
 * - Never flips to the other side of the candle/marker.
 * - If stack does not fit: drops label first, then drops marker if marker doesn't fit either.
 */
export function computePatternLabelPlacement(params: {
  text: string;
  candleX: number;
  signalHighY: number;
  signalLowY: number;
  envelopeHighY?: number; // Highest price Y (min Y coordinate) among candles intersecting label extent
  envelopeLowY?: number; // Lowest price Y (max Y coordinate) among candles intersecting label extent
  sentiment: 'bullish' | 'bearish' | 'neutral';
  placementSide?: 'above' | 'below' | 'center';
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
  existingLabels?: Array<{ left: number; right: number; top: number; bottom: number }>;
}): LabelPlacement {
  const {
    text,
    candleX,
    signalHighY,
    signalLowY,
    envelopeHighY = signalHighY,
    envelopeLowY = signalLowY,
    sentiment,
    placementSide,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    existingLabels = [],
  } = params;

  const {
    candleToMarkerGap,
    markerHeight,
    markerToLabelGap,
    labelHeight,
  } = PATTERN_SPACING;

  const side =
    placementSide ??
    (sentiment === 'bearish' ? 'above' : sentiment === 'bullish' ? 'below' : 'center');

  const estimatedWidth = text.length * 5.7; // ~5.7px per char for 9.5px monospace
  const halfWidth = estimatedWidth / 2;

  // 1. Horizontal placement and anchor switching (clamped inside plot)
  let textAnchor: 'start' | 'middle' | 'end' = 'middle';
  let x = candleX;
  let left = candleX - halfWidth;
  let right = candleX + halfWidth;

  if (left < plotLeft + 2) {
    textAnchor = 'start';
    x = Math.max(plotLeft + 2, candleX - markerHeight / 2);
    left = x;
    right = x + estimatedWidth;
  } else if (right > plotRight - 2) {
    textAnchor = 'end';
    x = Math.min(plotRight - 2, candleX + markerHeight / 2);
    right = x;
    left = x - estimatedWidth;
  }

  // 2. Vertical positioning outward from the candle envelope
  let markerY = 0;
  let labelY = 0;
  let labelTop = 0;
  let labelBottom = 0;
  let markerTop = 0;
  let markerBottom = 0;

  if (side === 'above') {
    // Stacks upward above highest candle high in envelope
    const anchorY = Math.min(signalHighY, envelopeHighY);
    markerBottom = anchorY - candleToMarkerGap;
    markerTop = markerBottom - markerHeight;
    markerY = (markerTop + markerBottom) / 2;

    labelBottom = markerTop - markerToLabelGap;
    labelTop = labelBottom - labelHeight;
    labelY = labelBottom; // baseline for SVG text
  } else if (side === 'below') {
    // Stacks downward below lowest candle low in envelope
    const anchorY = Math.max(signalLowY, envelopeLowY);
    markerTop = anchorY + candleToMarkerGap;
    markerBottom = markerTop + markerHeight;
    markerY = (markerTop + markerBottom) / 2;

    labelTop = markerBottom + markerToLabelGap;
    labelBottom = labelTop + labelHeight;
    labelY = labelBottom - 2; // baseline for SVG text
  } else {
    // Neutral candlestick (doji): placed at candle midpoint
    markerY = (signalHighY + signalLowY) / 2;
    markerTop = markerY - markerHeight / 2;
    markerBottom = markerY + markerHeight / 2;

    labelTop = markerBottom + markerToLabelGap;
    labelBottom = labelTop + labelHeight;
    labelY = labelBottom - 2;
  }

  // 3. Room & collision checking (Never flip onto candle bodies/wicks!)
  let renderMarker = true;
  let renderLabel = true;

  // Check marker fit
  if (markerTop < plotTop || markerBottom > plotBottom) {
    renderMarker = false;
    renderLabel = false;
  }

  // Check label fit
  if (renderLabel) {
    if (labelTop < plotTop || labelBottom > plotBottom) {
      renderLabel = false;
    }
  }

  // Check collision with already placed labels; nudge vertically once before dropping
  if (renderLabel && existingLabels.length > 0) {
    const hasCollision = (t: number, b: number) =>
      existingLabels.some(
        (box) => !(right < box.left - 4 || left > box.right + 4 || b < box.top - 2 || t > box.bottom + 2)
      );
    if (hasCollision(labelTop, labelBottom)) {
      const nudgeDir = sentiment === 'bullish' ? 12 : -12;
      const nudgedTop = labelTop + nudgeDir;
      const nudgedBottom = labelBottom + nudgeDir;
      if (nudgedTop >= plotTop && nudgedBottom <= plotBottom && !hasCollision(nudgedTop, nudgedBottom)) {
        labelTop = nudgedTop;
        labelBottom = nudgedBottom;
        labelY = labelBottom - 2;
      } else {
        renderLabel = false;
      }
    }
  }

  return {
    text,
    x,
    y: labelY,
    textAnchor,
    renderLabel,
    markerY,
    renderMarker,
  };
}

export function sortPatternsForLabelPlacement(
  mappedPatterns: DisplayMappedPattern[]
): DisplayMappedPattern[] {
  return [...mappedPatterns].sort((a, b) => {
    const famA = a.pattern.family === 'structural' ? 1 : 0;
    const famB = b.pattern.family === 'structural' ? 1 : 0;
    if (famB !== famA) {
      return famB - famA;
    }
    const rarityA = PATTERN_RARITY_PRIORITY[a.pattern.key] ?? 2;
    const rarityB = PATTERN_RARITY_PRIORITY[b.pattern.key] ?? 2;
    if (rarityB !== rarityA) {
      return rarityB - rarityA;
    }
    if (b.pattern.confidence !== a.pattern.confidence) {
      return b.pattern.confidence - a.pattern.confidence;
    }
    return b.displayEndIndex - a.displayEndIndex;
  });
}

export const PatternOverlayLayer: React.FC<PatternOverlayLayerProps> = ({
  mappedPatterns,
  displayBars,
  getX,
  getY,
  candleWidth,
  plotLeft = 74,
  plotRight = 74 + 500,
  plotTop = 18,
  plotBottom = 18 + 240,
}) => {
  if (mappedPatterns.length === 0 || displayBars.length === 0) {
    return null;
  }

  // Label cap: prioritize structural/trap over candlestick, then rarity, confidence, recency (max 6 text labels)
  const sortedForLabels = sortPatternsForLabelPlacement(mappedPatterns);

  const getPlacementKey = (p: { key: string; startIndex: number; endIndex: number; sentiment: string }) =>
    `${p.key}:${p.startIndex}:${p.endIndex}:${p.sentiment}`;

  const labelPlacements = new Map<string, LabelPlacement>();
  const placedBoxes: Array<{ left: number; right: number; top: number; bottom: number }> = [];
  let labeledCount = 0;

  for (const item of sortedForLabels) {
    const anchorIdx = getPatternAnchorDisplayIndex(item);
    const bar = displayBars[anchorIdx];
    if (!bar) continue;

    const x = getX(anchorIdx);
    const shortName = SHORT_PATTERN_NAMES[item.pattern.key] || item.pattern.name.toUpperCase();
    const estWidth = shortName.length * 5.7;
    const halfWidth = estWidth / 2;

    // Calculate clamped horizontal span [clampedLeft, clampedRight]
    let candLeft = x - halfWidth;
    let candRight = x + halfWidth;
    if (candLeft < plotLeft + 2) {
      candLeft = Math.max(plotLeft + 2, x - PATTERN_SPACING.markerHeight / 2);
      candRight = candLeft + estWidth;
    } else if (candRight > plotRight - 2) {
      candRight = Math.min(plotRight - 2, x + PATTERN_SPACING.markerHeight / 2);
      candLeft = candRight - estWidth;
    }

    // Envelope computation: find all displayed candles intersecting [candLeft, candRight]
    let envelopeHighY = getY(bar.high);
    let envelopeLowY = getY(bar.low);

    for (let cIdx = 0; cIdx < displayBars.length; cIdx++) {
      const cX = getX(cIdx);
      const cLeft = cX - candleWidth / 2;
      const cRight = cX + candleWidth / 2;
      if (!(candRight < cLeft || candLeft > cRight)) {
        const cBar = displayBars[cIdx];
        if (cBar) {
          const cHighY = getY(cBar.high);
          const cLowY = getY(cBar.low);
          envelopeHighY = Math.min(envelopeHighY, cHighY); // highest price = lowest Y
          envelopeLowY = Math.max(envelopeLowY, cLowY);   // lowest price = highest Y
        }
      }
    }

    // For structural patterns, also ensure envelope clears any pivot prices within the horizontal span
    if (item.pattern.family === 'structural' && item.displayKeyPoints) {
      for (const kp of item.displayKeyPoints) {
        const kpX = getX(kp.displayIndex);
        if (kpX >= candLeft - 4 && kpX <= candRight + 4) {
          const kpY = getY(kp.price);
          envelopeHighY = Math.min(envelopeHighY, kpY);
          envelopeLowY = Math.max(envelopeLowY, kpY);
        }
      }
    }

    const placementSide = getPatternPlacementSide(item.pattern);
    const placement = computePatternLabelPlacement({
      text: shortName,
      candleX: x,
      signalHighY: getY(bar.high),
      signalLowY: getY(bar.low),
      envelopeHighY,
      envelopeLowY,
      sentiment: item.pattern.sentiment,
      placementSide,
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
      existingLabels: placedBoxes,
    });

    // Enforce global 6-label cap while still preserving marker placement eligibility
    const effectivePlacement: LabelPlacement =
      labeledCount >= 6 ? { ...placement, renderLabel: false } : placement;

    labelPlacements.set(getPlacementKey(item.pattern), effectivePlacement);

    if (effectivePlacement.renderLabel) {
      let bLeft = effectivePlacement.x - estWidth / 2;
      let bRight = effectivePlacement.x + estWidth / 2;
      if (effectivePlacement.textAnchor === 'start') {
        bLeft = effectivePlacement.x;
        bRight = effectivePlacement.x + estWidth;
      } else if (effectivePlacement.textAnchor === 'end') {
        bRight = effectivePlacement.x;
        bLeft = effectivePlacement.x - estWidth;
      }
      placedBoxes.push({
        left: bLeft,
        right: bRight,
        top: effectivePlacement.y - PATTERN_SPACING.labelHeight,
        bottom: effectivePlacement.y + 2,
      });
      labeledCount++;
    }
  }

  // Run pure deterministic label placer on the cap-approved labels (preserving priority order)
  const placerInputs: PatternLabelInput[] = [];
  for (const item of sortedForLabels) {
    const key = getPlacementKey(item.pattern);
    const p = labelPlacements.get(key);
    if (!p || !p.renderLabel) continue;
    const anchorIdx = getPatternAnchorDisplayIndex(item);
    const x = getX(anchorIdx);
    const estWidth = Math.max(24, p.text.length * 5.7);
    const placementSide = getPatternPlacementSide(item.pattern);
    placerInputs.push({
      id: key,
      anchor: { x, y: p.markerY },
      size: { w: estWidth, h: PATTERN_SPACING.labelHeight },
      priority: placerInputs.length === 0 ? 100 : Math.max(1, 100 - placerInputs.length),
      side: placementSide === 'below' ? 'below' : 'above',
    });
  }
  const placerBounds: PlacerRect = {
    x: plotLeft,
    y: plotTop,
    w: Math.max(0, plotRight - plotLeft),
    h: Math.max(0, plotBottom - plotTop),
  };
  const placedLabels = placePatternLabels(placerInputs, placerBounds, []);
  const leaderLines = new Map<string, LeaderLine>();
  for (const pl of placedLabels) {
    const existing = labelPlacements.get(pl.id);
    if (!existing) continue;
    if (pl.hidden || !pl.rect) {
      labelPlacements.set(pl.id, { ...existing, renderLabel: false });
    } else {
      labelPlacements.set(pl.id, {
        ...existing,
        x: pl.rect.x + pl.rect.w / 2,
        y: pl.rect.y + pl.rect.h - 2,
        textAnchor: 'middle',
      });
      if (pl.leaderLine) {
        leaderLines.set(pl.id, pl.leaderLine);
      }
    }
  }

  return (
    <g className="gp-patterns-overlay pointer-events-none select-none">
      {mappedPatterns.map((item) => {
        const { pattern, displayStartIndex, displayEndIndex, displayKeyPoints, displayLines } = item;
        const color = CHART_THEME.pattern.neutral;
        const placement = labelPlacements.get(getPlacementKey(pattern));
        const isBullish = pattern.sentiment === 'bullish';
        const isBearish = pattern.sentiment === 'bearish';
        const isNeutral = pattern.sentiment === 'neutral';
        const glyphSize = PATTERN_SPACING.markerHeight / 2;

        if (pattern.family === 'structural') {
          const anchorIdx = getPatternAnchorDisplayIndex(item);
          const anchorBar = displayBars[anchorIdx];
          if (!anchorBar) return null;

          const x = getX(anchorIdx);
          const isConfirmed = pattern.status === 'confirmed';
          const lineOpacity = isConfirmed
            ? PATTERN_TRENDLINE_STYLE.confirmedOpacity
            : PATTERN_TRENDLINE_STYLE.formingOpacity;
          const lineWidth = PATTERN_TRENDLINE_STYLE.strokeWidth;
          const dotRadius = isConfirmed ? 3 : 2.5;
          const dotOpacity = isConfirmed ? 0.95 : 0.7;
          const leaderLine = leaderLines.get(getPlacementKey(pattern));

          // Subtle shaded region for 2-line horizontal channels (Rectangle), never hiding candles
          const shadeRect =
            displayLines && displayLines.length === 2
              ? (() => {
                  const x1 = Math.min(getX(displayLines[0].from.displayIndex), getX(displayLines[0].to.displayIndex));
                  const x2 = Math.max(getX(displayLines[0].from.displayIndex), getX(displayLines[0].to.displayIndex));
                  const y1 = Math.min(getY(displayLines[0].from.price), getY(displayLines[1].from.price));
                  const y2 = Math.max(getY(displayLines[0].from.price), getY(displayLines[1].from.price));
                  return { x: x1, y: y1, width: Math.max(0, x2 - x1), height: Math.max(0, y2 - y1) };
                })()
              : null;

                  return (
            <g
              key={pattern.id}
              className="pointer-events-none"
              data-pattern-id={pattern.id}
              data-pattern-type={pattern.name}
              data-pattern-key={pattern.key}
              data-pattern-direction={pattern.sentiment}
              data-pattern-confidence={pattern.confidence}
              data-pattern-start={displayStartIndex}
              data-pattern-end={displayEndIndex}
            >
              {shadeRect && shadeRect.width > 0 && shadeRect.height > 0 && (
                <rect
                  x={shadeRect.x}
                  y={shadeRect.y}
                  width={shadeRect.width}
                  height={shadeRect.height}
                  fill={color}
                  fillOpacity={isConfirmed ? 0.08 : 0.04}
                  className="pointer-events-none"
                />
              )}

              {/* Dashed (2,2) neckline / support / resistance lines */}
              {(displayLines ?? []).map((line, lIdx) => (
                <line
                  key={`${pattern.id}-line-${lIdx}`}
                  x1={getX(line.from.displayIndex)}
                  y1={getY(line.from.price)}
                  x2={getX(line.to.displayIndex)}
                  y2={getY(line.to.price)}
                  stroke={color}
                  strokeWidth={lineWidth}
                  strokeDasharray={PATTERN_TRENDLINE_STYLE.strokeDasharray}
                  opacity={line.kind === 'flagpole' ? lineOpacity * 0.6 : lineOpacity}
                  className="pointer-events-none"
                />
              ))}

              {/* Key pivot dots at exact pivot prices */}
              {(displayKeyPoints ?? []).map((kp, kIdx) => (
                <circle
                  key={`${pattern.id}-kp-${kIdx}`}
                  cx={getX(kp.displayIndex)}
                  cy={getY(kp.price)}
                  r={dotRadius}
                  fill={color}
                  opacity={dotOpacity}
                  className="pointer-events-none"
                />
              ))}

            {/* Directional marker + short label following envelope placement rules */}
              {placement && placement.renderMarker && (
                <g
                  className="pointer-events-auto"
                  data-pattern-tooltip={pattern.name}
                  style={{ cursor: 'help' }}
                >
                  <title>{pattern.name}</title>
                  {isBullish && (
                    <polygon
                      points={`${x},${placement.markerY - glyphSize} ${x - glyphSize},${placement.markerY + glyphSize} ${x + glyphSize},${placement.markerY + glyphSize}`}
                      fill={color}
                      opacity={dotOpacity}
                    />
                  )}
                  {isBearish && (
                    <polygon
                      points={`${x},${placement.markerY + glyphSize} ${x - glyphSize},${placement.markerY - glyphSize} ${x + glyphSize},${placement.markerY - glyphSize}`}
                      fill={color}
                      opacity={dotOpacity}
                    />
                  )}
                  {isNeutral && (
                    <circle
                      cx={x}
                      cy={placement.markerY}
                      r={glyphSize * 0.75}
                      fill={color}
                      opacity={dotOpacity}
                    />
                  )}
                </g>
              )}

              {placement && placement.renderLabel && (
                <>
                  {leaderLine && (
                    <line
                      x1={leaderLine.x1}
                      y1={leaderLine.y1}
                      x2={leaderLine.x2}
                      y2={leaderLine.y2}
                      stroke={color}
                      strokeWidth={leaderLine.strokeWidth}
                      opacity={0.7}
                      className="pointer-events-none"
                    />
                  )}
                  <text
                    x={placement.x}
                    y={placement.y}
                    textAnchor={placement.textAnchor}
                    fill={color}
                    opacity={isConfirmed ? 1 : 0.85}
                    fontSize="9.5"
                    fontFamily="monospace"
                    fontWeight="bold"
                    stroke={CHART_THEME.ui.panelBg}
                    strokeWidth={PATTERN_LABEL_HALO_STYLE.strokeWidth}
                    paintOrder={PATTERN_LABEL_HALO_STYLE.paintOrder}
                    strokeLinejoin={PATTERN_LABEL_HALO_STYLE.strokeLinejoin}
                    className="pointer-events-none"
                  >
                    {placement.text}
                  </text>
                </>
              )}
            </g>
          );
        }

        // Candlestick patterns (Stage 1 — unchanged visual geometry)
        const targetBar = displayBars[displayEndIndex];
        if (!targetBar) return null;

        const x = getX(displayEndIndex);
        const highY = getY(targetBar.high);
        const lowY = getY(targetBar.low);
        const defaultMarkerY = isBullish
          ? lowY + PATTERN_SPACING.candleToMarkerGap + PATTERN_SPACING.markerHeight / 2
          : isBearish
          ? highY - PATTERN_SPACING.candleToMarkerGap - PATTERN_SPACING.markerHeight / 2
          : (highY + lowY) / 2;

        const markerY = placement ? placement.markerY : defaultMarkerY;
        const renderMarker = placement ? placement.renderMarker : true;

        if (!renderMarker) {
          return null;
        }

              return (
          <g
            key={pattern.id}
            className="pointer-events-none"
            data-pattern-id={pattern.id}
            data-pattern-type={pattern.name}
            data-pattern-key={pattern.key}
            data-pattern-direction={pattern.sentiment}
            data-pattern-confidence={pattern.confidence}
            data-pattern-start={displayStartIndex}
            data-pattern-end={displayEndIndex}
          >
            {/* Multi-candle span bracket/underline spanning from first to last candle */}
            {displayEndIndex > displayStartIndex && (
              (() => {
                const startX = getX(displayStartIndex);
                const endX = getX(displayEndIndex);
                const spanY = isBullish
                  ? lowY + PATTERN_SPACING.candleToMarkerGap
                  : highY - PATTERN_SPACING.candleToMarkerGap;
                              return (
                  <path
                    d={`M${startX - candleWidth / 2},${spanY} L${endX + candleWidth / 2},${spanY}`}
                    fill="none"
                    stroke={color}
                    strokeWidth="1"
                    strokeDasharray="2,2"
                    opacity="0.6"
                  />
                );
              })()
            )}

            {/* Glyph: Bullish triangle pointing up */}
            <g className="pointer-events-auto" data-pattern-tooltip={pattern.name} style={{ cursor: 'help' }}>
              <title>{pattern.name}</title>
              {isBullish && (
                <polygon
                  points={`${x},${markerY - glyphSize} ${x - glyphSize},${markerY + glyphSize} ${x + glyphSize},${markerY + glyphSize}`}
                  fill={color}
                />
              )}

              {/* Glyph: Bearish triangle pointing down */}
              {isBearish && (
                <polygon
                  points={`${x},${markerY + glyphSize} ${x - glyphSize},${markerY - glyphSize} ${x + glyphSize},${markerY - glyphSize}`}
                  fill={color}
                />
              )}

              {/* Glyph: Neutral small circle */}
              {isNeutral && (
                <circle
                  cx={x}
                  cy={markerY}
                  r={glyphSize * 0.75}
                  fill={color}
                />
              )}
            </g>

            {/* Compact clamped text badge if rendered */}
            {placement && placement.renderLabel && (
              <text
                x={placement.x}
                y={placement.y}
                textAnchor={placement.textAnchor}
                fill={color}
                fontSize="9.5"
                fontFamily="monospace"
                fontWeight="bold"
                stroke={CHART_THEME.ui.panelBg}
                strokeWidth={PATTERN_LABEL_HALO_STYLE.strokeWidth}
                paintOrder={PATTERN_LABEL_HALO_STYLE.paintOrder}
                strokeLinejoin={PATTERN_LABEL_HALO_STYLE.strokeLinejoin}
                className="pointer-events-none"
              >
                {placement.text}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
};

export default PatternOverlayLayer;
