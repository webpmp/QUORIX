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

export interface LabelPlacement {
  text: string;
  x: number;
  y: number;
  textAnchor: 'start' | 'middle' | 'end';
  renderLabel: boolean;
}

/**
 * Pure layout calculation for placing a pattern text label inside plot bounds.
 * Handles clamping, anchor switching at left/right edges, vertical flipping, and overlap culling.
 */
export function computePatternLabelPlacement(params: {
  text: string;
  candleX: number;
  markerY: number;
  isBullish: boolean;
  glyphSize: number;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
  existingLabels?: Array<{ left: number; right: number; top: number; bottom: number }>;
}): LabelPlacement {
  const {
    text,
    candleX,
    markerY,
    isBullish,
    glyphSize,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    existingLabels = [],
  } = params;

  const estimatedWidth = text.length * 5.7; // ~5.7px per char for 9.5px monospace
  const halfWidth = estimatedWidth / 2;
  const labelHeight = 11;

  // 1. Determine natural Y position (bullish labels below marker, bearish above marker)
  let y = isBullish ? markerY + glyphSize + 9 : markerY - glyphSize - 4;

  // 2. Check vertical bounds; if crossing top or bottom, flip to opposite side
  if (y + 2 > plotBottom) {
    // Flip above
    y = markerY - glyphSize - 4;
  } else if (y - labelHeight < plotTop) {
    // Flip below
    y = markerY + glyphSize + 9;
  }

  // If still crossing vertical bounds after flip, drop label
  if (y - labelHeight < plotTop || y + 2 > plotBottom) {
    return { text, x: candleX, y, textAnchor: 'middle', renderLabel: false };
  }

  // 3. Horizontal placement & anchor switching
  let textAnchor: 'start' | 'middle' | 'end' = 'middle';
  let x = candleX;
  let left = candleX - halfWidth;
  let right = candleX + halfWidth;

  if (left < plotLeft + 2) {
    // Near left edge: anchor start
    textAnchor = 'start';
    x = Math.max(plotLeft + 2, candleX - glyphSize);
    left = x;
    right = x + estimatedWidth;
  } else if (right > plotRight - 2) {
    // Near right edge: anchor end
    textAnchor = 'end';
    x = Math.min(plotRight - 2, candleX + glyphSize);
    right = x;
    left = x - estimatedWidth;
  }

  const top = y - labelHeight;
  const bottom = y + 2;

  // 4. Overlap check with already placed labels (drop if colliding)
  const collides = existingLabels.some((box) => {
    return !(
      right < box.left - 4 ||
      left > box.right + 4 ||
      bottom < box.top - 2 ||
      top > box.bottom + 2
    );
  });

  if (collides) {
    return { text, x, y, textAnchor, renderLabel: false };
  }

  return { text, x, y, textAnchor, renderLabel: true };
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
    const isBullish = item.pattern.sentiment === 'bullish';
    const isBearish = item.pattern.sentiment === 'bearish';
    const highY = getY(bar.high);
    const lowY = getY(bar.low);
    const markerY = isBullish ? lowY + 7 : isBearish ? highY - 7 : (highY + lowY) / 2;
    const glyphSize = Math.max(4, Math.min(6, Math.floor(candleWidth * 0.6)));

    const shortName = SHORT_PATTERN_NAMES[item.pattern.key] || item.pattern.name.toUpperCase();

    const placement = computePatternLabelPlacement({
      text: shortName,
      candleX: x,
      markerY,
      isBullish,
      glyphSize,
      plotLeft,
      plotRight,
      plotTop,
      plotBottom,
      existingLabels: placedBoxes,
    });

    if (placement.renderLabel) {
      labelPlacements.set(item.pattern.id, placement);
      const estWidth = shortName.length * 5.7;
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
        top: placement.y - 11,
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

        const color = isBullish ? '#00ff00' : isBearish ? '#ff4444' : '#eab308';
        const placement = labelPlacements.get(pattern.id);

        const highY = getY(targetBar.high);
        const lowY = getY(targetBar.low);

        const markerY = isBullish ? lowY + 7 : isBearish ? highY - 7 : (highY + lowY) / 2;
        const glyphSize = Math.max(4, Math.min(6, Math.floor(candleWidth * 0.6)));

        return (
          <g key={pattern.id}>
            {/* Multi-candle span bracket/underline spanning from first to last candle */}
            {displayEndIndex > displayStartIndex && (
              (() => {
                const startX = getX(displayStartIndex);
                const endX = getX(displayEndIndex);
                const spanY = isBullish ? lowY + 12 : highY - 12;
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
