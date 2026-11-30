import React from 'react';
import type { DetectedPattern } from '../utils/patternDetection';
import type { DetectionBar, DisplayBar } from '../utils/detectionSeries';

export interface DisplayMappedPattern {
  pattern: DetectedPattern;
  displayStartIndex: number;
  displayEndIndex: number;
}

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
}

export const SHORT_PATTERN_NAMES: Record<string, string> = {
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
 * Pattern rarity ranking: higher number = rarer / higher priority for on-chart text labels.
 * Ensures rare patterns (stars, soldiers/crows, hammers, shooting star, hanging man) take precedence
 * over frequent patterns (engulfing, doji) so common patterns cannot crowd out the 6 label slots.
 */
export const PATTERN_RARITY_PRIORITY: Record<string, number> = {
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
 * - Anchor clears highest high (bearish) or lowest low (bullish) across all displayed candles intersecting horizontal extent.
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

  const isBullish = sentiment === 'bullish';
  const isBearish = sentiment === 'bearish';
  const isNeutral = sentiment === 'neutral';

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

  if (isBearish) {
    // Stacks upward above highest candle high in envelope
    const anchorY = Math.min(signalHighY, envelopeHighY);
    markerBottom = anchorY - candleToMarkerGap;
    markerTop = markerBottom - markerHeight;
    markerY = (markerTop + markerBottom) / 2;

    labelBottom = markerTop - markerToLabelGap;
    labelTop = labelBottom - labelHeight;
    labelY = labelBottom; // baseline for SVG text
  } else if (isBullish) {
    // Stacks downward below lowest candle low in envelope
    const anchorY = Math.max(signalLowY, envelopeLowY);
    markerTop = anchorY + candleToMarkerGap;
    markerBottom = markerTop + markerHeight;
    markerY = (markerTop + markerBottom) / 2;

    labelTop = markerBottom + markerToLabelGap;
    labelBottom = labelTop + labelHeight;
    labelY = labelBottom - 2; // baseline for SVG text
  } else {
    // Neutral (doji): placed at candle midpoint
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

  // Check collision with already placed labels
  if (renderLabel && existingLabels.length > 0) {
    const collides = existingLabels.some((box) => {
      return !(
        right < box.left - 4 ||
        left > box.right + 4 ||
        labelBottom < box.top - 2 ||
        labelTop > box.bottom + 2
      );
    });
    if (collides) {
      renderLabel = false;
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

  // Label cap: prioritize rarity first, then confidence, then recency (max 6 text labels)
  const sortedForLabels = [...mappedPatterns].sort((a, b) => {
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

  const labelPlacements = new Map<string, LabelPlacement>();
  const placedBoxes: Array<{ left: number; right: number; top: number; bottom: number }> = [];
  let labeledCount = 0;

  for (const item of sortedForLabels) {
    if (labeledCount >= 6) break;

    const bar = displayBars[item.displayEndIndex];
    if (!bar) continue;

    const x = getX(item.displayEndIndex);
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

    const placement = computePatternLabelPlacement({
      text: shortName,
      candleX: x,
      signalHighY: getY(bar.high),
      signalLowY: getY(bar.low),
      envelopeHighY,
      envelopeLowY,
      sentiment: item.pattern.sentiment,
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
      existingLabels: placedBoxes,
    });

    labelPlacements.set(item.pattern.id, placement);

    if (placement.renderLabel) {
      let bLeft = placement.x - estWidth / 2;
      let bRight = placement.x + estWidth / 2;
      if (placement.textAnchor === 'start') {
        bLeft = placement.x;
        bRight = placement.x + estWidth;
      } else if (placement.textAnchor === 'end') {
        bRight = placement.x;
        bLeft = placement.x - estWidth;
      }
      placedBoxes.push({
        left: bLeft,
        right: bRight,
        top: placement.y - PATTERN_SPACING.labelHeight,
        bottom: placement.y + 2,
      });
      labeledCount++;
    }
  }

  return (
    <g className="gp-patterns-overlay pointer-events-none select-none">
      {mappedPatterns.map((item) => {
        const { pattern, displayStartIndex, displayEndIndex } = item;
        // Anchored on the LAST candle of the pattern (the confirming bar)
        const targetBar = displayBars[displayEndIndex];
        if (!targetBar) return null;

        const x = getX(displayEndIndex);
        const isBullish = pattern.sentiment === 'bullish';
        const isBearish = pattern.sentiment === 'bearish';
        const isNeutral = pattern.sentiment === 'neutral';

        // Stage 1.11: Candlestick pattern markers, labels, and underlines use the PATTERNS study color (#e879f9).
        // Sentiment is conveyed by direction (bullish = triangle below, bearish = triangle above).
        const color = '#e879f9';
        const placement = labelPlacements.get(pattern.id);

        // Fallback default marker calculation if not in map
        const highY = getY(targetBar.high);
        const lowY = getY(targetBar.low);
        const defaultMarkerY = isBullish
          ? lowY + PATTERN_SPACING.candleToMarkerGap + PATTERN_SPACING.markerHeight / 2
          : isBearish
          ? highY - PATTERN_SPACING.candleToMarkerGap - PATTERN_SPACING.markerHeight / 2
          : (highY + lowY) / 2;

        const markerY = placement ? placement.markerY : defaultMarkerY;
        const renderMarker = placement ? placement.renderMarker : true;
        const glyphSize = PATTERN_SPACING.markerHeight / 2; // 5px radius / half-height = 10px marker height

        if (!renderMarker) {
          return null;
        }

        return (
          <g key={pattern.id}>
            {/* Multi-candle span bracket/underline spanning from first to last candle */}
            {displayEndIndex > displayStartIndex && (
              (() => {
                const startX = getX(displayStartIndex);
                const endX = getX(displayEndIndex);
                // Baseline anchored at candleToMarkerGap from high/low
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

            {/* Glyph: Bullish triangle pointing up (height = 10px: markerY + 5 to markerY - 5) */}
            {isBullish && (
              <polygon
                points={`${x},${markerY - glyphSize} ${x - glyphSize},${markerY + glyphSize} ${x + glyphSize},${markerY + glyphSize}`}
                fill={color}
              />
            )}

            {/* Glyph: Bearish triangle pointing down (height = 10px: markerY - 5 to markerY + 5) */}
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
