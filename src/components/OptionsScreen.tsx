import React, { useEffect, useMemo, useRef, useState } from 'react';
import CompanyLogo, { isCompanyEquitySymbol } from './CompanyLogo';
import ExpandableChartCard from './ExpandableChartCard';
import { InfoTooltipIcon } from './TerminalTooltip';
import TerminalSelect from './TerminalSelect';
import StickyScreenHeader from './StickyScreenHeader';
import OptionsStrategyCalcTab from './OptionsStrategyCalcTab';
import { formatUpdatedStamp } from '../utils/qiNewsUtils';
import { formatHiloSessionDate } from '../utils/hiloTakeaway';
import {
  buildIvSkewSeries,
  buildIvTermStructureSeries,
  buildOiByStrikeSeries,
  buildStrikeRows,
  filterContractsByStrikeRange,
  findAtmStrike,
  formatDash,
  formatIntDash,
  formatPctDash,
  selectDefaultExpiry,
  type OptionChainApiResponse,
  type OptionContractRecord,
} from '../utils/optionsAnalytics';

interface OptionsScreenProps {
  ticker: string;
  companyName?: string | null;
  exchange?: string | null;
}

/**
 * Same chart load animation mechanism as FundamentalsPanel.tsx:
 * requestAnimationFrame, durationMs = 850, easeOutCubic, prefers-reduced-motion,
 * and completedKeyRef so it only replays when dataKey changes.
 */
function useChartLoadAnimation(dataKey: string, durationMs = 850): number {
  const completedKeyRef = useRef<string>('');
  const [progress, setProgress] = useState<number>(() => {
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return prefersReduced ? 1 : 0;
  });

  useEffect(() => {
    if (!dataKey) return;
    if (completedKeyRef.current === dataKey) return;

    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      completedKeyRef.current = dataKey;
      setProgress(1);
      return;
    }

    setProgress(0);
    let rafId = 0;
    const startTime = performance.now();
    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, Math.max(0, elapsed / durationMs));
      setProgress(easeOutCubic(t));

      if (elapsed < durationMs) {
        rafId = requestAnimationFrame(tick);
      } else {
        completedKeyRef.current = dataKey;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [dataKey, durationMs]);

  return progress;
}

function buildLineSegments(points: Array<{ x: number; y: number | null }>): string[] {
  const segs: string[] = [];
  let current: string[] = [];
  for (const p of points) {
    if (p.y === null || !Number.isFinite(p.y)) {
      if (current.length > 0) {
        segs.push(current.join(' '));
        current = [];
      }
    } else {
      current.push(`${p.x},${p.y}`);
    }
  }
  if (current.length > 0) segs.push(current.join(' '));
  return segs;
}

function useContainerWidth(ref: React.RefObject<HTMLDivElement | null>, fallback: number): number {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const next = Math.floor(el.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

const TOOLTIP_CLASS =
  'absolute z-20 pointer-events-none bg-black/95 border border-[#3a3a3a] rounded shadow-2xl p-2.5 text-xs font-mono transition-all duration-75 min-w-[180px]';

function findNearestIndex(positions: number[], targetX: number): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < positions.length; i++) {
    const d = Math.abs(positions[i] - targetX);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

function OiBarChart({
  data,
  progress,
  expanded = false,
  spot = null,
}: {
  data: ReturnType<typeof buildOiByStrikeSeries>;
  progress: number;
  expanded?: boolean;
  spot?: number | null;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const measuredW = useContainerWidth(wrapRef, expanded ? 980 : 640);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data.length) {
    return <div className="text-xs text-zinc-400 py-16 text-center">No open interest data for this expiration.</div>;
  }
  const maxOi = Math.max(1, ...data.flatMap((d) => [d.callOi ?? 0, d.putOi ?? 0]));
  const w = measuredW;
  const h = expanded ? 430 : 210;
  const padL = 56;
  const padR = expanded ? 24 : 16;
  const padT = expanded ? 22 : 14;
  const padB = 34;
  const plotW = Math.max(60, w - padL - padR);
  const plotH = h - padT - padB;
  const baseY = padT + plotH;
  const step = plotW / data.length;
  const barW = Math.max(3, Math.min(expanded ? 24 : 18, step * 0.36));
  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const maxLabels = Math.max(3, Math.floor(plotW / 72));
  const labelEvery = Math.max(1, Math.ceil(data.length / maxLabels));
  const centers = data.map((_, i) => padL + i * step + step / 2);

  let spotX: number | null = null;
  if (expanded && spot !== null && Number.isFinite(spot) && data.length > 0) {
    const firstS = data[0].strike;
    const lastS = data[data.length - 1].strike;
    if (spot >= firstS && spot <= lastS && lastS > firstS) {
      for (let i = 0; i < data.length - 1; i++) {
        if (spot >= data[i].strike && spot <= data[i + 1].strike) {
          const frac = (spot - data[i].strike) / Math.max(1e-9, data[i + 1].strike - data[i].strike);
          spotX = centers[i] + frac * (centers[i + 1] - centers[i]);
          break;
        }
      }
    } else if (data.length === 1 && spot === firstS) {
      spotX = centers[0];
    }
  }

  const active = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;
  const activeX = hoverIdx !== null ? centers[hoverIdx] : 0;
  const pcRatio = active && active.callOi !== null && active.callOi > 0 && active.putOi !== null
    ? active.putOi / active.callOi
    : null;

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      onMouseLeave={() => setHoverIdx(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          setHoverIdx((prev) => (prev === null ? 0 : Math.min(data.length - 1, prev + 1)));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setHoverIdx((prev) => (prev === null ? data.length - 1 : Math.max(0, prev - 1)));
        }
      }}
      className="relative w-full focus:outline-none"
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full block"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const mx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * w;
          setHoverIdx(findNearestIndex(centers, mx));
        }}
      >
        {yTicks.map((t) => {
          const y = baseY - t * plotH;
          const val = t * maxOi;
          const label = val >= 1000 ? `${(val / 1000).toFixed(1)}k` : `${Math.round(val)}`;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke={t === 0 ? '#3a3a3a' : '#1e1e1e'} strokeDasharray={t === 0 ? undefined : '2 3'} strokeWidth="1" />
              <text x={padL - 8} y={y + 4} fontSize="12" fill="#888" textAnchor="end">
                {label}
              </text>
            </g>
          );
        })}
        {spotX !== null && (
          <g>
            <line x1={spotX} y1={padT} x2={spotX} y2={baseY} stroke="#ff9900" strokeDasharray="4 3" strokeWidth="1.2" opacity="0.85" />
            <text x={spotX} y={padT - 6} fontSize="11" fill="#ff9900" textAnchor="middle">
              {`Spot $${formatDash(spot, 2)}`}
            </text>
          </g>
        )}
        {active && (
          <line x1={activeX} y1={padT} x2={activeX} y2={baseY} stroke="#666" strokeDasharray="2 2" strokeWidth="1" />
        )}
        {data.map((d, i) => {
          const cx = centers[i];
          const cH = d.callOi !== null ? (d.callOi / maxOi) * plotH * progress : 0;
          const pH = d.putOi !== null ? (d.putOi / maxOi) * plotH * progress : 0;
          const showLabel = i % labelEvery === 0;
          return (
            <g key={d.strike}>
              {d.callOi !== null && (
                <rect x={cx - barW - 1} y={baseY - cH} width={barW} height={cH} fill="#22c55e" opacity="0.88">
                  <title>{`Strike ${d.strike} Call OI: ${d.callOi.toLocaleString()}`}</title>
                </rect>
              )}
              {d.putOi !== null && (
                <rect x={cx + 1} y={baseY - pH} width={barW} height={pH} fill="#ef4444" opacity="0.88">
                  <title>{`Strike ${d.strike} Put OI: ${d.putOi.toLocaleString()}`}</title>
                </rect>
              )}
              {showLabel && (
                <text x={cx} y={h - 10} fontSize="12" fill="#9ca3af" textAnchor="middle">
                  {d.strike}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {active && (
        <div
          className={TOOLTIP_CLASS}
          style={{
            top: 12,
            left: activeX > w * 0.6 ? Math.max(8, activeX - 200) : Math.min(w - 196, activeX + 12),
          }}
        >
          <div className="text-[#ff9900] font-bold mb-1">Strike {active.strike}</div>
          <div className="flex justify-between gap-4"><span className="text-zinc-400">Call OI</span><span className="text-green-400">{formatIntDash(active.callOi)}</span></div>
          <div className="flex justify-between gap-4"><span className="text-zinc-400">Put OI</span><span className="text-red-400">{formatIntDash(active.putOi)}</span></div>
          <div className="flex justify-between gap-4 border-t border-[#222] mt-1 pt-1"><span className="text-zinc-400">Put / Call</span><span className="text-zinc-100">{formatDash(pcRatio, 2)}</span></div>
        </div>
      )}
    </div>
  );
}

function IvSkewChart({
  data,
  progress,
  expanded = false,
  spot = null,
}: {
  data: ReturnType<typeof buildIvSkewSeries>;
  progress: number;
  expanded?: boolean;
  spot?: number | null;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const measuredW = useContainerWidth(wrapRef, expanded ? 980 : 640);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data.length) {
    return <div className="text-xs text-zinc-400 py-16 text-center">No usable IV quotes within ±10% of spot.</div>;
  }
  const vals = data.flatMap((d) => [d.callIv, d.putIv]).filter((v): v is number => v !== null);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(0.05, maxV - minV);
  const w = measuredW;
  const h = expanded ? 430 : 210;
  const padL = 56;
  const padR = expanded ? 24 : 16;
  const padT = expanded ? 22 : 14;
  const padB = 34;
  const plotW = Math.max(60, w - padL - padR);
  const plotH = h - padT - padB;
  const baseY = padT + plotH;

  const xOf = (i: number) => (data.length === 1 ? padL + plotW / 2 : padL + (i / (data.length - 1)) * plotW);
  const yOf = (v: number) => baseY - ((v - minV) / span) * plotH;
  const xs = data.map((_, i) => xOf(i));

  const callSegs = buildLineSegments(data.map((d, i) => ({ x: xs[i], y: d.callIv !== null ? yOf(d.callIv) : null })));
  const putSegs = buildLineSegments(data.map((d, i) => ({ x: xs[i], y: d.putIv !== null ? yOf(d.putIv) : null })));
  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const maxLabels = Math.max(3, Math.floor(plotW / 72));
  const labelEvery = Math.max(1, Math.ceil(data.length / maxLabels));

  let spotX: number | null = null;
  if (expanded && spot !== null && Number.isFinite(spot) && data.length > 0) {
    const firstS = data[0].strike;
    const lastS = data[data.length - 1].strike;
    if (spot >= firstS && spot <= lastS && lastS > firstS) {
      for (let i = 0; i < data.length - 1; i++) {
        if (spot >= data[i].strike && spot <= data[i + 1].strike) {
          const frac = (spot - data[i].strike) / Math.max(1e-9, data[i + 1].strike - data[i].strike);
          spotX = xs[i] + frac * (xs[i + 1] - xs[i]);
          break;
        }
      }
    } else if (data.length === 1 && spot === firstS) {
      spotX = xs[0];
    }
  }

  const active = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;
  const activeX = hoverIdx !== null ? xs[hoverIdx] : 0;
  const distPct = active && spot !== null && spot > 0 ? ((active.strike - spot) / spot) * 100 : null;

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      onMouseLeave={() => setHoverIdx(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          setHoverIdx((prev) => (prev === null ? 0 : Math.min(data.length - 1, prev + 1)));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setHoverIdx((prev) => (prev === null ? data.length - 1 : Math.max(0, prev - 1)));
        }
      }}
      className="relative w-full focus:outline-none"
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full block"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const mx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * w;
          setHoverIdx(findNearestIndex(xs, mx));
        }}
      >
        <defs>
          <clipPath id="options-iv-skew-clip">
            <rect x={padL - 4} y={0} width={(plotW + 8) * progress} height={h} />
          </clipPath>
        </defs>
        {yTicks.map((t) => {
          const y = baseY - t * plotH;
          const val = minV + t * span;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke={t === 0 ? '#3a3a3a' : '#1e1e1e'} strokeDasharray={t === 0 ? undefined : '2 3'} strokeWidth="1" />
              <text x={padL - 8} y={y + 4} fontSize="12" fill="#888" textAnchor="end">
                {(val * 100).toFixed(0)}%
              </text>
            </g>
          );
        })}
        {spotX !== null && (
          <g>
            <line x1={spotX} y1={padT} x2={spotX} y2={baseY} stroke="#ff9900" strokeDasharray="4 3" strokeWidth="1.2" opacity="0.85" />
            <text x={spotX} y={padT - 6} fontSize="11" fill="#ff9900" textAnchor="middle">
              {`Spot $${formatDash(spot, 2)}`}
            </text>
          </g>
        )}
        {active && (
          <line x1={activeX} y1={padT} x2={activeX} y2={baseY} stroke="#666" strokeDasharray="2 2" strokeWidth="1" />
        )}
        <g clipPath="url(#options-iv-skew-clip)">
          {callSegs.map((pts, idx) => (
            <polyline key={`c-${idx}`} fill="none" stroke="#22c55e" strokeWidth="2" points={pts} />
          ))}
          {putSegs.map((pts, idx) => (
            <polyline key={`p-${idx}`} fill="none" stroke="#ff9900" strokeWidth="2" points={pts} />
          ))}
          {data.map((d, i) => (
            <g key={`pt-${d.strike}`}>
              {d.callIv !== null && <circle cx={xs[i]} cy={yOf(d.callIv)} r={expanded && hoverIdx === i ? 4.5 : 2.5} fill="#22c55e" />}
              {d.putIv !== null && <circle cx={xs[i]} cy={yOf(d.putIv)} r={expanded && hoverIdx === i ? 4.5 : 2.5} fill="#ff9900" />}
            </g>
          ))}
        </g>
        {data.map((d, i) => {
          const showLabel = i % labelEvery === 0;
          return showLabel ? (
            <text key={d.strike} x={xs[i]} y={h - 10} fontSize="12" fill="#9ca3af" textAnchor="middle">
              {d.strike}
            </text>
          ) : null;
        })}
      </svg>
      {active && (
        <div
          className={TOOLTIP_CLASS}
          style={{
            top: 12,
            left: activeX > w * 0.6 ? Math.max(8, activeX - 200) : Math.min(w - 196, activeX + 12),
          }}
        >
          <div className="text-[#ff9900] font-bold mb-1">Strike {active.strike}</div>
          <div className="flex justify-between gap-4"><span className="text-zinc-400">vs Spot</span><span className="text-zinc-200">{distPct !== null ? `${distPct >= 0 ? '+' : ''}${distPct.toFixed(1)}%` : '—'}</span></div>
          <div className="flex justify-between gap-4"><span className="text-zinc-400">Call IV</span><span className="text-green-400">{formatPctDash(active.callIv, 1)}</span></div>
          <div className="flex justify-between gap-4"><span className="text-zinc-400">Put IV</span><span className="text-[#ff9900]">{formatPctDash(active.putIv, 1)}</span></div>
        </div>
      )}
    </div>
  );
}

function IvTermChart({
  data,
  progress,
  expanded = false,
}: {
  data: ReturnType<typeof buildIvTermStructureSeries>;
  progress: number;
  expanded?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const measuredW = useContainerWidth(wrapRef, 1280);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data.length) {
    return <div className="text-xs text-zinc-400 py-16 text-center">No usable ATM IV term structure data.</div>;
  }
  const vals = data.map((d) => d.atmIv);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(0.05, maxV - minV);
  const w = measuredW;
  const h = expanded ? 430 : 210;
  const padL = 64;
  const padR = 52;
  const padT = expanded ? 22 : 14;
  const padB = 34;
  const plotW = Math.max(60, w - padL - padR);
  const plotH = h - padT - padB;
  const baseY = padT + plotH;

  const xOf = (i: number) => (data.length === 1 ? padL + plotW / 2 : padL + (i / (data.length - 1)) * plotW);
  const yOf = (v: number) => baseY - ((v - minV) / span) * plotH;
  const xs = data.map((_, i) => xOf(i));
  const pts = data.map((d, i) => `${xs[i]},${yOf(d.atmIv)}`).join(' ');
  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const maxLabels = Math.max(3, Math.floor(plotW / 110));
  const labelEvery = Math.max(1, Math.ceil(data.length / maxLabels));

  const active = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;
  const activeX = hoverIdx !== null ? xs[hoverIdx] : 0;

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      onMouseLeave={() => setHoverIdx(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          setHoverIdx((prev) => (prev === null ? 0 : Math.min(data.length - 1, prev + 1)));
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setHoverIdx((prev) => (prev === null ? data.length - 1 : Math.max(0, prev - 1)));
        }
      }}
      className="relative w-full focus:outline-none"
    >
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full block"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const mx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * w;
          setHoverIdx(findNearestIndex(xs, mx));
        }}
      >
        <defs>
          <clipPath id="options-iv-term-clip">
            <rect x={padL - 4} y={0} width={(plotW + 8) * progress} height={h} />
          </clipPath>
        </defs>
        {yTicks.map((t) => {
          const y = baseY - t * plotH;
          const val = minV + t * span;
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke={t === 0 ? '#3a3a3a' : '#1e1e1e'} strokeDasharray={t === 0 ? undefined : '2 3'} strokeWidth="1" />
              <text x={padL - 8} y={y + 4} fontSize="12" fill="#888" textAnchor="end">
                {(val * 100).toFixed(0)}%
              </text>
            </g>
          );
        })}
        {active && (
          <line x1={activeX} y1={padT} x2={activeX} y2={baseY} stroke="#666" strokeDasharray="2 2" strokeWidth="1" />
        )}
        <g clipPath="url(#options-iv-term-clip)">
          <polyline fill="none" stroke="#38bdf8" strokeWidth="2" points={pts} />
          {data.map((d, i) => (
            <circle
              key={d.expiration_date}
              cx={xs[i]}
              cy={yOf(d.atmIv)}
              r={expanded && hoverIdx === i ? 5.5 : 3.5}
              fill={d.source === 'computed' ? '#ff9900' : '#38bdf8'}
            >
              <title>{`${formatHiloSessionDate(d.expiration_date)} (${d.dte}d): ${(d.atmIv * 100).toFixed(1)}%${d.source === 'computed' ? ' [computed]' : ''}`}</title>
            </circle>
          ))}
        </g>
        {data.map((d, i) => {
          const showLabel = i % labelEvery === 0;
          return showLabel ? (
            <text key={d.expiration_date} x={xs[i]} y={h - 10} fontSize="12" fill="#9ca3af" textAnchor="middle">
              {formatHiloSessionDate(d.expiration_date)}
            </text>
          ) : null;
        })}
      </svg>
      {active && (
        <div
          className={TOOLTIP_CLASS}
          style={{
            top: 12,
            left: activeX > w * 0.6 ? Math.max(8, activeX - 200) : Math.min(w - 196, activeX + 12),
          }}
        >
          <div className="text-[#ff9900] font-bold mb-1">{formatHiloSessionDate(active.expiration_date)}</div>
          <div className="flex justify-between gap-4"><span className="text-zinc-400">DTE</span><span className="text-zinc-100">{active.dte}d</span></div>
          <div className="flex justify-between gap-4"><span className="text-zinc-400">ATM IV</span><span className="text-sky-400">{formatPctDash(active.atmIv, 1)}</span></div>
          {active.source === 'computed' && (
            <div className="flex justify-between gap-4"><span className="text-zinc-400">Source</span><span className="text-[#ff9900]">Computed</span></div>
          )}
        </div>
      )}
    </div>
  );
}

function renderIvCell(c: OptionContractRecord | null) {
  if (!c || c.iv === null) return <span className="text-zinc-400">—</span>;
  const isComputed = c.iv_source === 'computed';
  return (
    <span
      className={isComputed ? 'text-sky-300' : 'text-zinc-200'}
      title={isComputed ? 'Computed via BSM from usable mid quote' : 'Provider IV'}
    >
      {formatPctDash(c.iv, 1)}
      {isComputed && <sup className="ml-0.5 text-[10px] text-[#ff9900]">c</sup>}
    </span>
  );
}

function renderDeltaCell(c: OptionContractRecord | null) {
  if (!c || c.delta === null) return <span className="text-zinc-400">—</span>;
  const isComputed = c.greeks_source === 'computed';
  return (
    <span
      className={isComputed ? 'text-sky-300' : 'text-zinc-200'}
      title={isComputed ? 'Computed via BSM from usable mid quote' : 'Provider delta'}
    >
      {formatDash(c.delta, 2)}
      {isComputed && <sup className="ml-0.5 text-[10px] text-[#ff9900]">c</sup>}
    </span>
  );
}

function renderVolumeCell(c: OptionContractRecord | null) {
  if (!c) return <span className="text-zinc-400">—</span>;
  if (c.volume === null) {
    const title = c.volume_is_stale
      ? `Prior session (${c.volume_date}): ${c.prior_volume?.toLocaleString() ?? '—'} (excluded from today)`
      : 'No volume reported today';
    return (
      <span className="text-zinc-400" title={title}>
        —
      </span>
    );
  }
  return <span className="text-zinc-200">{formatIntDash(c.volume)}</span>;
}

function isLowDataRatio(r: { value: number | null; included_contracts: number; excluded_contracts: number } | undefined | null): boolean {
  if (!r || r.value === null) return false;
  const total = r.included_contracts + r.excluded_contracts;
  return total > 0 && r.included_contracts < total / 2;
}

export default function OptionsScreen({ ticker, companyName, exchange }: OptionsScreenProps) {
  const cleanTicker = (ticker || '').trim().toUpperCase();
  const [data, setData] = useState<OptionChainApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedExpiry, setSelectedExpiry] = useState<string | null>(null);
  const [showAllStrikes, setShowAllStrikes] = useState(false);
  const [expandedChartId, setExpandedChartId] = useState<string | null>(null);
  const [optionsViewTab, setOptionsViewTab] = useState<'CHAIN' | 'STRATEGY_CALC'>('CHAIN');

  useEffect(() => {
    if (!expandedChartId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setExpandedChartId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedChartId]);

  useEffect(() => {
    if (!cleanTicker) {
      setData(null);
      setError('No ticker selected. Run OPTIONS <TICKER> (e.g. OPTIONS AAPL).');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setShowAllStrikes(false);

    fetch(`/api/options/chain?symbol=${encodeURIComponent(cleanTicker)}`)
      .then(async (res) => {
        const json = (await res.json()) as OptionChainApiResponse;
        if (!res.ok || !json.success) {
          throw new Error(json.error || `HTTP ${res.status} loading options for ${cleanTicker}`);
        }
        return json;
      })
      .then((json) => {
        if (cancelled) return;
        setData(json);
        setSelectedExpiry(selectDefaultExpiry(json.expirations));
      })
      .catch((err: any) => {
        if (cancelled) return;
        setData(null);
        setError(err?.message || `Failed to load options chain for ${cleanTicker}.`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cleanTicker]);

  const expiryContracts = useMemo(() => {
    if (!data || !selectedExpiry) return [];
    return data.contracts.filter((c) => c.expiration_date === selectedExpiry);
  }, [data, selectedExpiry]);

  const activeExpirySummary = useMemo(() => {
    if (!data || !selectedExpiry) return null;
    return data.expirations.find((e) => e.expiration_date === selectedExpiry) ?? null;
  }, [data, selectedExpiry]);

  const visibleContracts = useMemo(() => {
    if (showAllStrikes) return expiryContracts;
    return filterContractsByStrikeRange(expiryContracts, data?.underlying_spot ?? null, 0.1);
  }, [expiryContracts, data?.underlying_spot, showAllStrikes]);

  const rows = useMemo(() => buildStrikeRows(visibleContracts), [visibleContracts]);
  const atmStrike = useMemo(
    () => findAtmStrike(expiryContracts, data?.underlying_spot ?? null),
    [expiryContracts, data?.underlying_spot],
  );
  const hasCurrentData = Boolean(data && data.symbol === cleanTicker && optionsViewTab === 'CHAIN');
  const oiAnimKey = hasCurrentData && selectedExpiry
    ? `${cleanTicker}:${selectedExpiry}:${expandedChartId === 'options-chart-oi' ? 'exp' : 'cmp'}`
    : '';
  const skewAnimKey = hasCurrentData && selectedExpiry
    ? `${cleanTicker}:${selectedExpiry}:${expandedChartId === 'options-chart-iv-skew' ? 'exp' : 'cmp'}`
    : '';
  const termAnimKey = hasCurrentData
    ? `${cleanTicker}:${expandedChartId === 'options-chart-iv-term' ? 'exp' : 'cmp'}`
    : '';
  const oiProgress = useChartLoadAnimation(oiAnimKey, 850);
  const skewProgress = useChartLoadAnimation(skewAnimKey, 850);
  const termProgress = useChartLoadAnimation(termAnimKey, 850);

  const oiSeries = useMemo(() => buildOiByStrikeSeries(visibleContracts), [visibleContracts]);
  const nearExpiryContracts = useMemo(
    () => filterContractsByStrikeRange(expiryContracts, data?.underlying_spot ?? null, 0.1),
    [expiryContracts, data?.underlying_spot],
  );
  const skewSeries = useMemo(() => buildIvSkewSeries(nearExpiryContracts), [nearExpiryContracts]);
  const termSeries = useMemo(
    () => (data ? buildIvTermStructureSeries(data.contracts, data.underlying_spot) : []),
    [data],
  );

  const headerBlock = (
    <div className="border border-[#2a2a2a] bg-[#080808] rounded overflow-hidden">
      {/* Standard ticker header: logo | ticker | company name | exchange */}
      <div className="px-3 py-2 border-b border-[#1f2329] flex items-center gap-2 min-w-0 font-mono">
        {cleanTicker && isCompanyEquitySymbol(cleanTicker) && (
          <CompanyLogo symbol={cleanTicker} size={32} className="shrink-0" />
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider leading-tight min-w-0">
          <span className="text-[#ff9900]">{cleanTicker || '—'}</span>
          {companyName && (
            <>
              <span className="text-zinc-300 font-normal">|</span>
              <span className="text-white truncate max-w-[260px] sm:max-w-none">{companyName}</span>
            </>
          )}
          {exchange && (
            <>
              <span className="text-zinc-300 font-normal">|</span>
              <span className="text-zinc-300 text-xs font-bold">{exchange}</span>
            </>
          )}
        </div>
      </div>

      {/* Single compact status row under ticker header */}
      <div className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-zinc-400">
          <span className="text-zinc-200 tabular-nums font-bold">
            Spot: {data?.underlying_spot != null ? `$${formatDash(data.underlying_spot, 2)}` : '—'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <span>Options delayed 15 min</span>
            <InfoTooltipIcon
              label="Indicative options feed info"
              title="Indicative & Delayed"
              content={<p>Alpaca’s free indicative feed provides modified quotes and 15-minute delayed option trades. Spot is a real-time IEX trade.</p>}
            />
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <span>
              OI{' '}
              <span className="text-zinc-200">
                {(() => {
                  const full = formatHiloSessionDate(data?.open_interest_date);
                  if (full === '—') return '—';
                  const curYear = String(new Date().getFullYear());
                  const parts = full.split('/');
                  return parts.length === 3 && parts[2] === curYear ? `${parts[0]}/${parts[1]}` : full;
                })()}
              </span>
            </span>
            <InfoTooltipIcon
              label="Open interest date info"
              title="Open Interest Date"
              content={<p>Open interest is published once per day by the OCC, typically one business day behind (T+1).</p>}
            />
          </span>
        </div>
        <span className="text-zinc-400 text-xs uppercase tracking-wider">
          {data?.underlying_spot_as_of ? formatUpdatedStamp(data.underlying_spot_as_of) : 'UPDATED: —'}
        </span>
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="h-full overflow-y-auto bg-black text-zinc-300 font-mono p-3 space-y-3 text-xs">
        {headerBlock}
        <div className="py-12 flex items-center justify-center">
          <div className="text-xs tracking-widest uppercase text-[#ff9900]">
            Loading option chain for {cleanTicker}...
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-full overflow-y-auto bg-black text-zinc-300 font-mono p-3 space-y-3 text-xs">
        {headerBlock}
        <div className="border border-red-900/70 bg-red-950/20 rounded p-4 max-w-xl">
          <div className="text-xs font-bold text-red-400 uppercase tracking-wider mb-1">
            Options Chain Unavailable
          </div>
          <div className="text-xs text-zinc-300">{error}</div>
        </div>
      </div>
    );
  }

  if (!data || data.contract_count === 0) {
    return (
      <div className="h-full overflow-y-auto bg-black text-zinc-300 font-mono p-3 space-y-3 text-xs">
        {headerBlock}
        <div className="border border-[#2a2a2a] bg-[#0a0a0a] rounded p-4 max-w-xl">
          <div className="text-xs font-bold text-[#ff9900] uppercase tracking-wider mb-1">
            No Options Available
          </div>
          <div className="text-xs text-zinc-400">
            No active option contracts were returned for {cleanTicker || 'this ticker'}.
          </div>
        </div>
      </div>
    );
  }

  const em = activeExpirySummary?.expected_move;
  const pcv = activeExpirySummary?.put_call_volume_ratio;
  const pco = activeExpirySummary?.put_call_oi_ratio;

  return (
    <div className="h-full overflow-y-auto bg-black text-zinc-200 font-mono p-3 space-y-3 text-xs">
      <StickyScreenHeader className="space-y-2.5">
        {/* Header */}
        {headerBlock}

        {/* View Switcher: Chain vs Strategy Calc */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOptionsViewTab('CHAIN')}
            className={`px-3 py-1 rounded border text-xs font-bold uppercase tracking-wider cursor-pointer ${
              optionsViewTab === 'CHAIN'
                ? 'border-[#ff9900] bg-[#ff9900]/15 text-[#ff9900]'
                : 'border-[#3a3a3a] bg-black text-zinc-300 hover:border-[#ff9900]'
            }`}
          >
            Chain
          </button>
          <button
            type="button"
            onClick={() => setOptionsViewTab('STRATEGY_CALC')}
            className={`px-3 py-1 rounded border text-xs font-bold uppercase tracking-wider cursor-pointer ${
              optionsViewTab === 'STRATEGY_CALC'
                ? 'border-[#ff9900] bg-[#ff9900]/15 text-[#ff9900]'
                : 'border-[#3a3a3a] bg-black text-zinc-300 hover:border-[#ff9900]'
            }`}
          >
            Strategy Calc
          </button>
          {optionsViewTab === 'STRATEGY_CALC' && (
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs text-zinc-400 uppercase tracking-wider">Expiry</span>
              <TerminalSelect
                id="strategy-calc-expiry-select"
                sizeVariant="sm"
                value={selectedExpiry ?? ''}
                onChange={(e) => setSelectedExpiry(e.target.value)}
                aria-label="Select strategy expiration date"
              >
                {data.expirations.map((e) => (
                  <option key={e.expiration_date} value={e.expiration_date}>
                    {formatHiloSessionDate(e.expiration_date)} ({e.dte}d)
                  </option>
                ))}
              </TerminalSelect>
            </div>
          )}
        </div>

        {optionsViewTab === 'CHAIN' && (
          /* Compact single-row subheader: Expiry left; metrics right */
          <div className="border border-[#2a2a2a] bg-[#080808] rounded px-3 py-2 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
            <div className="flex items-center gap-2">
              <label htmlFor="options-expiry-select" className="text-xs text-zinc-400 uppercase tracking-wider">
                Expiry
              </label>
              <TerminalSelect
                id="options-expiry-select"
                sizeVariant="sm"
                value={selectedExpiry ?? ''}
                onChange={(e) => setSelectedExpiry(e.target.value)}
                aria-label="Select option expiration date"
              >
                {data.expirations.map((e) => (
                  <option key={e.expiration_date} value={e.expiration_date}>
                    {formatHiloSessionDate(e.expiration_date)} ({e.dte}d)
                  </option>
                ))}
              </TerminalSelect>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-zinc-400 uppercase tracking-wider">Expected Move</span>
                <span className="font-bold text-[#ff9900] tabular-nums">
                  {em?.value !== null && em?.value !== undefined
                    ? `±$${formatDash(em.value, 2)} (${formatDash(em.percent_of_spot, 2)}%)`
                    : '—'}
                </span>
                <InfoTooltipIcon
                  label="Expected Move info"
                  title="EXPECTED MOVE (EST.)"
                  content={
                    <div className="space-y-1">
                      <p>Estimates the price movement implied by the options market through the selected expiration.</p>
                      <p>Calculated as <span className="text-zinc-100 font-bold">ATM call midpoint + ATM put midpoint</span>.</p>
                      <p>Shown in dollars (±$) and as a percentage of spot (%). This is an estimate, not a prediction or guaranteed trading range.</p>
                      {em?.value === null && (
                        <p className="text-amber-400">Unavailable (—) because either the ATM call or ATM put quote is missing or unusable.</p>
                      )}
                    </div>
                  }
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs text-zinc-400 uppercase tracking-wider">P/C Volume</span>
                <span className="font-bold text-zinc-100 tabular-nums">
                  {pcv?.value !== null && pcv?.value !== undefined ? formatDash(pcv.value, 2) : '—'}
                </span>
                <InfoTooltipIcon
                  label="P/C Volume info"
                  title={isLowDataRatio(pcv) ? 'P/C VOLUME RATIO (LOW DATA)' : 'P/C VOLUME RATIO'}
                  content={
                    pcv ? (
                      <div className="space-y-1">
                        <p>Compares today’s non-stale <span className="text-zinc-100 font-bold">put volume ÷ call volume</span>.</p>
                        <p>Below <span className="text-zinc-100 font-bold">1.00</span> means more call volume; above <span className="text-zinc-100 font-bold">1.00</span> means more put volume.</p>
                        <p>Included: <span className="text-zinc-100 font-bold">{pcv.included_contracts}</span> · Excluded: <span className="text-zinc-100 font-bold">{pcv.excluded_contracts}</span></p>
                        {isLowDataRatio(pcv) && (
                          <p className="text-amber-400">Low data: fewer than half of contracts are included ({pcv.included_contracts} of {pcv.included_contracts + pcv.excluded_contracts}; remaining excluded as stale or missing).</p>
                        )}
                        {pcv.value === null && (
                          <p className="text-amber-400">Shown as — because there is no non-stale call volume reported today.</p>
                        )}
                      </div>
                    ) : (
                      <p>No volume ratio data available.</p>
                    )
                  }
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-xs text-zinc-400 uppercase tracking-wider">P/C OI</span>
                <span className="font-bold text-zinc-100 tabular-nums">
                  {pco?.value !== null && pco?.value !== undefined ? formatDash(pco.value, 2) : '—'}
                </span>
                <InfoTooltipIcon
                  label="P/C OI info"
                  title="P/C OPEN INTEREST RATIO"
                  content={
                    pco ? (
                      <div className="space-y-1">
                        <p><span className="text-zinc-100 font-bold">OI (Open Interest)</span> is the number of outstanding option contracts that have not been closed or exercised.</p>
                        <p>Compares <span className="text-zinc-100 font-bold">put OI ÷ call OI</span>. Below <span className="text-zinc-100 font-bold">1.00</span> means more open calls; above <span className="text-zinc-100 font-bold">1.00</span> means more open puts.</p>
                        <p>Unlike trading volume, OI reflects accumulated open positions rather than today’s trading activity.</p>
                        <p>Included: <span className="text-zinc-100 font-bold">{pco.included_contracts}</span> · Excluded: <span className="text-zinc-100 font-bold">{pco.excluded_contracts}</span></p>
                        {pco.value === null && (
                          <p className="text-amber-400">Shown as — because there is no valid call open interest reported.</p>
                        )}
                      </div>
                    ) : (
                      <p>No OI ratio data available.</p>
                    )
                  }
                />
              </div>
            </div>
          </div>
        )}
      </StickyScreenHeader>

      {optionsViewTab === 'STRATEGY_CALC' ? (
        <OptionsStrategyCalcTab
          spot={data.underlying_spot}
          contracts={expiryContracts}
          expiryDate={selectedExpiry ? formatHiloSessionDate(selectedExpiry) : null}
        />
      ) : (
      <>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {(!expandedChartId || expandedChartId === 'options-chart-oi') && (
          <ExpandableChartCard
            id="options-chart-oi"
            title="OI by Strike"
            isExpanded={expandedChartId === 'options-chart-oi'}
            onToggleExpand={() =>
              setExpandedChartId((prev) => (prev === 'options-chart-oi' ? null : 'options-chart-oi'))
            }
            legend={
              <div className="flex items-center gap-3 text-xs text-zinc-400">
                <span><span className="text-green-400">●</span> Call OI</span>
                <span><span className="text-red-400">●</span> Put OI</span>
              </div>
            }
          >
            <div className={expandedChartId === 'options-chart-oi' ? 'p-1' : 'p-3'}>
              <OiBarChart
                data={oiSeries}
                progress={oiProgress}
                expanded={expandedChartId === 'options-chart-oi'}
                spot={data.underlying_spot}
              />
            </div>
          </ExpandableChartCard>
        )}

        {(!expandedChartId || expandedChartId === 'options-chart-iv-skew') && (
          <ExpandableChartCard
            id="options-chart-iv-skew"
            title="IV Skew (±10% of spot)"
            isExpanded={expandedChartId === 'options-chart-iv-skew'}
            onToggleExpand={() =>
              setExpandedChartId((prev) => (prev === 'options-chart-iv-skew' ? null : 'options-chart-iv-skew'))
            }
            legend={
              <div className="flex items-center gap-3 text-xs text-zinc-400">
                <span><span className="text-green-400">●</span> Call IV</span>
                <span><span className="text-[#ff9900]">●</span> Put IV</span>
              </div>
            }
          >
            <div className={expandedChartId === 'options-chart-iv-skew' ? 'p-1' : 'p-3'}>
              <IvSkewChart
                data={skewSeries}
                progress={skewProgress}
                expanded={expandedChartId === 'options-chart-iv-skew'}
                spot={data.underlying_spot}
              />
            </div>
          </ExpandableChartCard>
        )}

        {(!expandedChartId || expandedChartId === 'options-chart-iv-term') && (
          <ExpandableChartCard
            id="options-chart-iv-term"
            title="IV Term Structure"
            isExpanded={expandedChartId === 'options-chart-iv-term'}
            onToggleExpand={() =>
              setExpandedChartId((prev) => (prev === 'options-chart-iv-term' ? null : 'options-chart-iv-term'))
            }
            className={expandedChartId === 'options-chart-iv-term' ? '' : 'lg:col-span-2'}
            legend={
              termSeries.some((d) => d.source === 'computed') ? (
                <div className="flex items-center gap-3 text-xs text-zinc-400">
                  <span><span className="text-sky-400">●</span> ATM IV</span>
                  <span><span className="text-[#ff9900]">●</span> ATM IV (computed)</span>
                </div>
              ) : undefined
            }
          >
            <div className={expandedChartId === 'options-chart-iv-term' ? 'p-1' : 'p-3'}>
              <IvTermChart
                data={termSeries}
                progress={termProgress}
                expanded={expandedChartId === 'options-chart-iv-term'}
              />
            </div>
          </ExpandableChartCard>
        )}
      </div>

      {/* Chain Table */}
      <div className="border border-[#2a2a2a] bg-[#080808] rounded overflow-hidden">
        <div className="px-3 py-1.5 border-b border-[#222] flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
          <div className="flex items-center gap-2.5">
            <span className="uppercase tracking-wider">
              Chain · {rows.length} {rows.length === 1 ? 'strike' : 'strikes'} {!showAllStrikes ? '(within ±10% of spot)' : '(all strikes)'}
            </span>
            <button
              type="button"
              onClick={() => setShowAllStrikes((v) => !v)}
              className="px-2 py-0.5 rounded border border-[#3a3a3a] bg-black hover:border-[#ff9900] text-xs text-zinc-200 cursor-pointer"
            >
              {showAllStrikes ? 'Within ±10%' : 'Show all strikes'}
            </button>
          </div>
          <span>
            <sup className="text-[10px] text-[#ff9900] mr-0.5">c</sup>= computed by QUORIX · <span className="text-zinc-400">—</span> = missing or stale
          </span>
        </div>
        <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
          <table className="w-full min-w-[820px] text-xs tabular-nums border-collapse">
            <thead className="sticky top-0 z-10 bg-[#0d0d0d]">
              <tr className="border-b border-[#222] text-xs uppercase text-zinc-400 bg-[#0d0d0d]">
                <th colSpan={7} className="py-1 text-center text-green-400 border-r border-[#2a2a2a]">
                  Calls
                </th>
                <th className="py-1 px-2 text-center text-[#ff9900] border-r border-[#2a2a2a]">Strike</th>
                <th colSpan={7} className="py-1 text-center text-red-400">
                  Puts
                </th>
              </tr>
              <tr className="border-b border-[#2a2a2a] text-xs text-zinc-400 bg-[#0a0a0a]">
                <th className="py-1 px-1.5 text-right">Bid</th>
                <th className="py-1 px-1.5 text-right">Ask</th>
                <th className="py-1 px-1.5 text-right">Last</th>
                <th className="py-1 px-1.5 text-right">Vol</th>
                <th className="py-1 px-1.5 text-right">OI</th>
                <th className="py-1 px-1.5 text-right">IV</th>
                <th className="py-1 px-1.5 text-right border-r border-[#2a2a2a]">Delta</th>
                <th className="py-1 px-2 text-center border-r border-[#2a2a2a]">Strike</th>
                <th className="py-1 px-1.5 text-right">Bid</th>
                <th className="py-1 px-1.5 text-right">Ask</th>
                <th className="py-1 px-1.5 text-right">Last</th>
                <th className="py-1 px-1.5 text-right">Vol</th>
                <th className="py-1 px-1.5 text-right">OI</th>
                <th className="py-1 px-1.5 text-right">IV</th>
                <th className="py-1 px-1.5 text-right">Delta</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={15} className="py-6 text-center text-zinc-400">
                    No strikes within ±10% of spot. Click &ldquo;Show all strikes&rdquo;.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const isAtm = atmStrike !== null && r.strike === atmStrike;
                  const c = r.call;
                  const p = r.put;
                  return (
                    <tr
                      key={r.strike}
                      className={`border-b border-[#181818] hover:bg-[#141414] ${
                        isAtm ? 'bg-amber-950/25 border-amber-700/40' : ''
                      }`}
                    >
                      <td className={`py-1 px-1.5 text-right ${c && !c.quote_usable ? 'text-zinc-400' : 'text-zinc-200'}`}>
                        {formatDash(c?.bid)}
                      </td>
                      <td className={`py-1 px-1.5 text-right ${c && !c.quote_usable ? 'text-zinc-400' : 'text-zinc-200'}`}>
                        {formatDash(c?.ask)}
                      </td>
                      <td className="py-1 px-1.5 text-right text-zinc-300">{formatDash(c?.last)}</td>
                      <td className="py-1 px-1.5 text-right">{renderVolumeCell(c)}</td>
                      <td className="py-1 px-1.5 text-right text-zinc-300">{formatIntDash(c?.open_interest)}</td>
                      <td className="py-1 px-1.5 text-right">{renderIvCell(c)}</td>
                      <td className="py-1 px-1.5 text-right border-r border-[#2a2a2a]">{renderDeltaCell(c)}</td>

                      <td
                        className={`py-1 px-2 text-center font-bold border-r border-[#2a2a2a] ${
                          isAtm ? 'text-[#ff9900] bg-amber-950/40' : 'text-zinc-100 bg-[#0d0d0d]'
                        }`}
                      >
                        {formatDash(r.strike, r.strike % 1 === 0 ? 0 : 2)}
                      </td>

                      <td className={`py-1 px-1.5 text-right ${p && !p.quote_usable ? 'text-zinc-400' : 'text-zinc-200'}`}>
                        {formatDash(p?.bid)}
                      </td>
                      <td className={`py-1 px-1.5 text-right ${p && !p.quote_usable ? 'text-zinc-400' : 'text-zinc-200'}`}>
                        {formatDash(p?.ask)}
                      </td>
                      <td className="py-1 px-1.5 text-right text-zinc-300">{formatDash(p?.last)}</td>
                      <td className="py-1 px-1.5 text-right">{renderVolumeCell(p)}</td>
                      <td className="py-1 px-1.5 text-right text-zinc-300">{formatIntDash(p?.open_interest)}</td>
                      <td className="py-1 px-1.5 text-right">{renderIvCell(p)}</td>
                      <td className="py-1 px-1.5 text-right">{renderDeltaCell(p)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
