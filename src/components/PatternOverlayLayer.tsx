import React from 'react';
import type { DetectedPattern } from '../utils/patternDetection';
import type { DetectionBar, DisplayBar } from '../utils/detectionSeries';

export interface DisplayMappedPattern {
  pattern: DetectedPattern;
  displayStartIndex: number;
  displayEndIndex: number;
}

interface PatternOverlayLayerProps {
  mappedPatterns: DisplayMappedPattern[];
  displayBars: DisplayBar[];
  detectionBars: DetectionBar[];
  getX: (index: number) => number;
  getY: (price: number) => number;
  candleWidth: number;
}

export const PatternOverlayLayer: React.FC<PatternOverlayLayerProps> = ({
  mappedPatterns,
  displayBars,
  getX,
  getY,
  candleWidth,
}) => {
  if (mappedPatterns.length === 0 || displayBars.length === 0) {
    return null;
  }

  // Label cap: prioritize higher confidence and more recent patterns (max 6 text labels)
  const sortedForLabels = [...mappedPatterns].sort((a, b) => {
    if (b.pattern.confidence !== a.pattern.confidence) {
      return b.pattern.confidence - a.pattern.confidence;
    }
    return b.displayEndIndex - a.displayEndIndex;
  });

  const labeledPatternIds = new Set<string>();
  const occupiedLabelPositions: Array<{ x: number; y: number }> = [];

  for (const item of sortedForLabels) {
    if (labeledPatternIds.size >= 6) break;

    const bar = displayBars[item.displayEndIndex];
    if (!bar) continue;

    const x = getX(item.displayEndIndex);
    const y =
      item.pattern.sentiment === 'bullish'
        ? getY(bar.low) + 16
        : item.pattern.sentiment === 'bearish'
        ? getY(bar.high) - 16
        : getY((bar.high + bar.low) / 2) - 16;

    // Check collision with already placed labels (drop if within 40px x and 15px y)
    const collides = occupiedLabelPositions.some(
      (pos) => Math.abs(pos.x - x) < 42 && Math.abs(pos.y - y) < 14
    );

    if (!collides) {
      labeledPatternIds.add(item.pattern.id);
      occupiedLabelPositions.push({ x, y });
    }
  }

  return (
    <g className="gp-patterns-overlay pointer-events-none select-none">
      {mappedPatterns.map((item) => {
        const { pattern, displayStartIndex, displayEndIndex } = item;
        const targetBar = displayBars[displayEndIndex];
        if (!targetBar) return null;

        const x = getX(displayEndIndex);
        const isBullish = pattern.sentiment === 'bullish';
        const isBearish = pattern.sentiment === 'bearish';
        const isNeutral = pattern.sentiment === 'neutral';

        const color = isBullish ? '#00ff00' : isBearish ? '#ff4444' : '#eab308';
        const shouldShowLabel = labeledPatternIds.has(pattern.id);

        // Marker positions: bullish below signal low, bearish above signal high
        const highY = getY(targetBar.high);
        const lowY = getY(targetBar.low);

        const markerY = isBullish ? lowY + 7 : isBearish ? highY - 7 : (highY + lowY) / 2;

        const glyphSize = Math.max(4, Math.min(6, Math.floor(candleWidth * 0.6)));

        return (
          <g key={pattern.id}>
            {/* Multi-candle span bracket/underline */}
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

            {/* Glyph: Neutral small diamond/circle */}
            {isNeutral && (
              <circle
                cx={x}
                cy={markerY}
                r={glyphSize * 0.75}
                fill={color}
              />
            )}

            {/* Compact text badge if within 6-label cap */}
            {shouldShowLabel && (
              <text
                x={x}
                y={isBullish ? markerY + glyphSize + 9 : markerY - glyphSize - 4}
                textAnchor="middle"
                fill={color}
                fontSize="9.5"
                fontFamily="monospace"
                fontWeight="bold"
                className="pointer-events-none"
              >
                {pattern.name.toUpperCase()}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
};

export default PatternOverlayLayer;
