import React, { useState } from 'react';
import { InfoTooltipIcon } from './TerminalTooltip';
import { ChartCard } from './ui';
import { CHART_PALETTE, COLORS } from '../design/tokens';

export interface HiloChartSeries {
  label: string;
  color: string;
  values: (number | null)[];
  dashed?: boolean;
  opacity?: number;
  strokeWidth?: number;
}

interface HiloTrendChartProps {
  title: string;
  subtitle?: string;
  helpText?: string;
  dates: string[];
  series: HiloChartSeries[];
  capOutliers?: boolean;
  alwaysShowZeroLine?: boolean;
  height?: number;
  bare?: boolean;
  animateOnMount?: boolean;
}

function buildGapPaths(
  values: (number | null)[],
  toX: (idx: number) => number,
  toY: (val: number) => number
): string[] {
  const paths: string[] = [];
  let current = '';
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v === null || !Number.isFinite(v)) {
      if (current) {
        paths.push(current);
        current = '';
      }
      continue;
    }
    const x = toX(i).toFixed(1);
    const y = toY(v).toFixed(1);
    current += current ? ` L ${x} ${y}` : `M ${x} ${y}`;
  }
  if (current) paths.push(current);
  return paths;
}

export const HiloTrendChart: React.FC<HiloTrendChartProps> = ({
  title,
  subtitle,
  helpText,
  dates,
  series,
  capOutliers = false,
  alwaysShowZeroLine = false,
  height = 220,
  bare = false,
  animateOnMount = false,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 960;
  const padL = 52;
  const padR = 16;
  const padT = 14;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals: number[] = [];
  for (const s of series) {
    for (const v of s.values) {
      if (v !== null && Number.isFinite(v)) allVals.push(v);
    }
  }

  let minVal = allVals.length > 0 ? Math.min(...allVals) : 0;
  let maxVal = allVals.length > 0 ? Math.max(...allVals) : 1;

  if (alwaysShowZeroLine) {
    if (minVal > 0) minVal = 0;
    if (maxVal < 0) maxVal = 0;
  }

  if (capOutliers && allVals.length > 10) {
    const sorted = [...allVals].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    if (p95 > 0 && maxVal > p95 * 2.5) {
      maxVal = p95 * 1.25;
    }
  }

  if (minVal === maxVal) {
    minVal -= 1;
    maxVal += 1;
  }

  const n = Math.max(dates.length, 1);
  const toX = (idx: number) => padL + (n === 1 ? plotW / 2 : (idx / (n - 1)) * plotW);
  const toY = (val: number) => {
    const clamped = capOutliers ? Math.max(minVal, Math.min(maxVal, val)) : val;
    return padT + plotH - ((clamped - minVal) / (maxVal - minVal)) * plotH;
  };

  const showZeroLine = alwaysShowZeroLine || (minVal < 0 && maxVal > 0);
  const zeroY = toY(0);
  const midVal = (minVal + maxVal) / 2;
  const midY = toY(midVal);

  const dateTicks: number[] = [];
  if (dates.length > 0) {
    const lastIdx = dates.length - 1;
    const lastX = toX(lastIdx);
    const step = Math.max(1, Math.floor(lastIdx / 4));
    for (let i = 0; i < lastIdx; i += step) {
      if (i === 0 || lastX - toX(i) >= 85) {
        dateTicks.push(i);
      }
    }
    if (dateTicks[dateTicks.length - 1] !== lastIdx) {
      dateTicks.push(lastIdx);
    }
  }

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dates.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * width;
    const ratio = (svgX - padL) / plotW;
    const idx = Math.max(0, Math.min(dates.length - 1, Math.round(ratio * (dates.length - 1))));
    setHoverIdx(idx);
  };

  const svg = (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-[220px] bg-black border border-[#2e2e2e] rounded cursor-crosshair"
      preserveAspectRatio="none"
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoverIdx(null)}
    >
        {/* Grid lines */}
        <line
          x1={padL}
          y1={padT}
          x2={width - padR}
          y2={padT}
          stroke={CHART_PALETTE.grid.stroke}
          strokeWidth={CHART_PALETTE.axis.strokeWidth}
          strokeDasharray={CHART_PALETTE.grid.strokeDasharray}
        />
        <line
          x1={padL}
          y1={midY}
          x2={width - padR}
          y2={midY}
          stroke={CHART_PALETTE.grid.stroke}
          strokeWidth={1}
          strokeDasharray={CHART_PALETTE.grid.strokeDasharray}
        />
        <line
          x1={padL}
          y1={padT + plotH}
          x2={width - padR}
          y2={padT + plotH}
          stroke={CHART_PALETTE.grid.stroke}
          strokeWidth={CHART_PALETTE.axis.strokeWidth}
        />
        {showZeroLine && (
          <line
            x1={padL}
            y1={zeroY}
            x2={width - padR}
            y2={zeroY}
            stroke="#71717a"
            strokeDasharray="4 3"
            strokeWidth="1"
          />
        )}

        {/* Y-axis labels */}
        {(!showZeroLine || Math.abs(zeroY - padT) >= 14) && (
          <text x={padL - 6} y={padT + 9} textAnchor="end" fill={CHART_PALETTE.axis.stroke} fontSize={CHART_PALETTE.axis.fontSize}>
            {maxVal.toFixed(capOutliers ? 1 : 0)}
          </text>
        )}
        {Math.abs(midY - padT) > 18 && Math.abs(midY - (padT + plotH)) > 18 && (!showZeroLine || Math.abs(midY - zeroY) > 14) && (
          <text x={padL - 6} y={midY + 4} textAnchor="end" fill={CHART_PALETTE.axis.stroke} fontSize={CHART_PALETTE.axis.fontSize}>
            {midVal.toFixed(capOutliers ? 1 : 0)}
          </text>
        )}
        {showZeroLine && (
          <text x={padL - 6} y={zeroY + 4} textAnchor="end" fill="#e4e4e7" fontSize={CHART_PALETTE.axis.fontSize} fontWeight="bold">
            0
          </text>
        )}
        {(!showZeroLine || Math.abs(zeroY - (padT + plotH)) >= 14) && (
          <text x={padL - 6} y={padT + plotH} textAnchor="end" fill={CHART_PALETTE.axis.stroke} fontSize={CHART_PALETTE.axis.fontSize}>
            {minVal.toFixed(capOutliers ? 1 : 0)}
          </text>
        )}

        {/* Series paths (breaking on nulls) */}
        {series.map((s) =>
          buildGapPaths(s.values, toX, toY).map((d, idx) => (
            <path
              key={`${s.label}-${idx}${animateOnMount ? `-${dates[0] ?? ''}-${dates[dates.length - 1] ?? ''}` : ''}`}
              d={d}
              fill="none"
              stroke={s.color}
              strokeOpacity={s.opacity ?? 1}
              strokeWidth={s.strokeWidth ?? (s.dashed ? 1.5 : 1.75)}
              strokeDasharray={s.dashed ? '4 3' : undefined}
              pathLength={animateOnMount && !s.dashed ? 1 : undefined}
              className={animateOnMount && !s.dashed ? 'hilo-line-draw' : undefined}
            />
          ))
        )}

        {/* Capped ratio spike markers */}
        {capOutliers &&
          series.map((s) =>
            s.values.map((v, i) =>
              v !== null && Number.isFinite(v) && v > maxVal ? (
                <circle
                  key={`cap-${s.label}-${i}`}
                  cx={toX(i)}
                  cy={padT + 4}
                  r={3.5}
                  fill={s.color}
                  stroke="#000000"
                  strokeWidth="1"
                />
              ) : null
            )
          )}

        {/* Hover crosshair */}
        {hoverIdx !== null && dates[hoverIdx] && (
          <line
            x1={toX(hoverIdx)}
            y1={padT}
            x2={toX(hoverIdx)}
            y2={padT + plotH}
            stroke={COLORS.amber}
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}

        {/* X-axis date labels */}
        {dateTicks.map((idx, i) => (
          <text
            key={dates[idx]}
            x={toX(idx)}
            y={height - 6}
            textAnchor={i === 0 ? 'start' : i === dateTicks.length - 1 ? 'end' : 'middle'}
            fill={CHART_PALETTE.axis.stroke}
            fontSize={CHART_PALETTE.axis.fontSize}
          >
            {dates[idx]}
          </text>
        ))}
      </svg>
  );

  const hoverReadout =
    hoverIdx !== null && dates[hoverIdx] ? (
      <span className="text-zinc-300 font-semibold">
        {dates[hoverIdx]}:{' '}
        {series.map((s) => {
          const v = s.values[hoverIdx];
          const formatted =
            v === null || !Number.isFinite(v)
              ? 'GAP'
              : capOutliers
              ? v.toFixed(2)
              : Math.round(v).toString();
          return (
            <span key={s.label} style={{ color: s.color }} className="ml-2">
              {s.label}={formatted}
              {capOutliers && v !== null && v > maxVal ? ' (capped)' : ''}
            </span>
          );
        })}
      </span>
    ) : null;

  if (bare) {
    return (
      <div className="space-y-1.5">
        <div className="flex justify-end min-h-[16px] text-xs">{hoverReadout}</div>
        {svg}
      </div>
    );
  }

  return (
    <ChartCard
      title={
        <>
          {title}
          {helpText && (
            <span className="ml-1.5 inline-flex items-center align-middle">
              <InfoTooltipIcon content={helpText} title={title} />
            </span>
          )}
        </>
      }
      subtitle={subtitle}
      legend={
        <div className="flex flex-wrap items-center gap-3">
          {hoverReadout ??
            series.map((s) => (
              <span key={s.label} className="inline-flex items-center gap-1.5 text-zinc-300">
                <span className="inline-block w-3 h-0.5" style={{ backgroundColor: s.color }} />
                {s.label}
              </span>
            ))}
        </div>
      }
    >
      {svg}
    </ChartCard>
  );
};
