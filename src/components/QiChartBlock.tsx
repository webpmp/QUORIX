import React, { useState } from 'react';
import type { QiChartPeriod } from '../utils/qiQueryClassifier';

export interface QiChartPoint {
  time: string;
  close: number;
  high?: number;
  low?: number;
}

export interface QiChartPayload {
  type: 'chart';
  ticker: string;
  period: QiChartPeriod;
  periodNote?: string;
  series: QiChartPoint[];
  caption: string;
  source: string;
}

const PERIODS: QiChartPeriod[] = ['1D', '1W', '1M', '3M', '6M', '1Y'];

export const QiChartBlock: React.FC<{
  payload: QiChartPayload;
  onChangePeriod: (ticker: string, period: QiChartPeriod) => Promise<void>;
  onOpenInGp: (ticker: string) => void;
}> = ({ payload, onChangePeriod, onOpenInGp }) => {
  const [loadingPeriod, setLoadingPeriod] = useState<QiChartPeriod | null>(null);
  const [errorInfo, setErrorInfo] = useState<{ message: string; period: QiChartPeriod } | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pts = payload.series || [];
  const closes = pts.map((p) => p.close);
  const minVal = closes.length ? Math.min(...closes) : 0;
  const maxVal = closes.length ? Math.max(...closes) : 1;
  const span = maxVal - minVal || 1;

  const width = 560;
  const height = 160;
  const padL = 8;
  const padR = 54;
  const padT = 10;
  const padB = 10;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const coords = pts.map((p, i) => {
    const x = padL + (i / Math.max(1, pts.length - 1)) * plotW;
    const y = padT + plotH - ((p.close - minVal) / span) * plotH;
    return { x, y };
  });

  const polyPoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPoints =
    coords.length >= 2
      ? `${coords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} ${polyPoints} ${coords[coords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)}`
      : '';

  const isUp = pts.length >= 2 ? pts[pts.length - 1].close >= pts[0].close : true;
  const strokeColor = isUp ? '#00ff00' : '#ff4444';
  const gradId = `qi-chart-grad-${payload.ticker}-${isUp ? 'up' : 'dn'}`;

  const yTicks = [maxVal, minVal + span / 2, minVal];

  const handlePeriod = async (p: QiChartPeriod, isRetry = false) => {
    if (!isRetry && p === (loadingPeriod ?? payload.period)) return;
    setLoadingPeriod(p);
    setErrorInfo(null);
    try {
      await onChangePeriod(payload.ticker, p);
    } catch (err: any) {
      setErrorInfo({
        message: err?.message || `Couldn't load ${p} chart for ${payload.ticker}.`,
        period: p,
      });
    } finally {
      setLoadingPeriod((cur) => (cur === p ? null : cur));
    }
  };

  const hovered = hoverIdx !== null && pts[hoverIdx] ? pts[hoverIdx] : null;
  const hoveredCoord = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : null;

  return (
    <div className="space-y-2 font-mono text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#333]">
        <span className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">
          {payload.ticker} · {payload.period} PRICE CHART
        </span>
        <div className="flex items-center gap-1.5">
          {PERIODS.map((p) => {
            const isActive = (loadingPeriod ?? payload.period) === p;
            return (
              <button
                key={p}
                type="button"
                disabled={Boolean(loadingPeriod)}
                aria-pressed={isActive}
                onClick={() => handlePeriod(p)}
                className={`px-1.5 py-0.5 rounded border text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  isActive
                    ? 'bg-[#00ff00] text-black border-[#00ff00] font-extrabold'
                    : 'border-[#333] text-zinc-400 hover:text-white'
                }`}
              >
                {p}
              </button>
            );
          })}
          <button
            type="button"
            disabled={Boolean(loadingPeriod)}
            title={`Run GP ${payload.ticker} in the terminal`}
            aria-label={`Run GP ${payload.ticker} in the terminal`}
            onClick={() => onOpenInGp(payload.ticker)}
            className="ml-1 px-2 py-0.5 rounded border border-[#3498db]/50 text-[#3498db] hover:border-[#3498db] text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            GP {payload.ticker}
          </button>
        </div>
      </div>

      <div
        className={`relative w-full h-[175px] rounded border border-[#333] bg-[#010101] p-1 transition-opacity ${
          loadingPeriod ? 'opacity-60 pointer-events-none' : ''
        }`}
      >
        {pts.length >= 2 ? (
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-full"
            preserveAspectRatio="none"
            onMouseLeave={() => setHoverIdx(null)}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / rect.width) * width;
              const ratio = Math.max(0, Math.min(1, (relX - padL) / plotW));
              setHoverIdx(Math.round(ratio * (pts.length - 1)));
            }}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {yTicks.map((val, idx) => {
              const y = padT + (idx / 2) * plotH;
              return (
                <g key={idx}>
                  <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#222" strokeWidth="1" />
                  <text
                    x={width - padR + 6}
                    y={y + 3.5}
                    fill="#e4e4e7"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    ${val.toFixed(2)}
                  </text>
                </g>
              );
            })}

            {areaPoints && <polygon fill={`url(#${gradId})`} points={areaPoints} />}
            <polyline fill="none" stroke={strokeColor} strokeWidth="1.8" points={polyPoints} />

            {hoveredCoord && (
              <line
                x1={hoveredCoord.x}
                y1={padT}
                x2={hoveredCoord.x}
                y2={padT + plotH}
                stroke="#ff9900"
                strokeWidth="1"
                strokeDasharray="2,2"
              />
            )}
          </svg>
        ) : (
          <div className="h-full flex items-center justify-center text-xs text-zinc-400">
            NO CHART POINTS
          </div>
        )}

        {hovered && (
          <div className="absolute top-2 left-2 px-2 py-0.5 rounded border border-[#333] bg-black/90 text-xs text-zinc-200 pointer-events-none">
            {hovered.time.slice(0, 10)} · ${hovered.close.toFixed(2)}
          </div>
        )}
      </div>

      {errorInfo && (
        <div role="alert" className="flex items-center justify-between gap-2 text-xs text-red-400">
          <span className="truncate">{errorInfo.message}</span>
          <button
            type="button"
            onClick={() => handlePeriod(errorInfo.period, true)}
            className="px-1.5 py-0.5 rounded border border-red-500/50 text-red-300 hover:text-white hover:border-red-400 font-bold uppercase cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      <div className="text-xs text-zinc-300">
        {payload.caption}
        {payload.periodNote ? ` (${payload.periodNote})` : ''}
      </div>
    </div>
  );
};
