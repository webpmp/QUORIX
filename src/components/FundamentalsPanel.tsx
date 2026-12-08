import React, { useEffect, useState, useRef, useLayoutEffect } from 'react';
import { Skeleton } from './Skeleton';
import { BookOpen, RefreshCw, AlertCircle } from 'lucide-react';
import type { CompanyFundamentalsResponse, FundamentalsPeriodItem } from '../types';
import ExpandableChartCard from './ExpandableChartCard';
import TerminalGlossaryModal from './PortfolioGlossaryModal';
import TerminalGlossaryButton from './TerminalGlossaryButton';

interface FundamentalsPanelProps {
  symbol: string;
}

// Custom hook to measure container DOM width and height via ResizeObserver
function useContainerDimensions() {
  const ref = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: 600,
    height: 200,
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setDimensions({
            width: Math.round(width),
            height: Math.round(height),
          });
        }
      }
    });

    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return { ref, width: dimensions.width, height: dimensions.height };
}

export function formatCurrencyBillions(num: number | null): string {
  if (num === null || num === undefined || Number.isNaN(num)) return 'N/A';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  return `${sign}$${abs.toLocaleString()}`;
}

export function formatEps(num: number | null): string {
  if (num === null || num === undefined || Number.isNaN(num)) return 'N/A';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  return `${sign}$${abs.toFixed(2)}`;
}

export function formatPercent(num: number | null): string {
  if (num === null || num === undefined || Number.isNaN(num)) return 'N/A';
  return `${(num * 100).toFixed(1)}%`;
}

export function formatRatio(num: number | null): string {
  if (num === null || num === undefined || Number.isNaN(num)) return 'N/A';
  return `${num.toFixed(2)}x`;
}

// Helper to compute a padded domain [min, max] that includes zero and prevents 0-height ranges
function computePaddedDomain(
  values: (number | null | undefined)[],
  defaultMax = 1
): { min: number; max: number; range: number } {
  const valid = values.filter((v): v is number => v !== null && v !== undefined && !Number.isNaN(v));
  if (valid.length === 0) {
    return { min: 0, max: defaultMax, range: defaultMax };
  }
  const dataMin = Math.min(...valid);
  const dataMax = Math.max(...valid);
  const rawMin = Math.min(0, dataMin);
  const rawMax = Math.max(0, dataMax);
  const spread = Math.max(0.01, rawMax - rawMin);
  const pad = spread * 0.08;
  const min = rawMin < 0 ? rawMin - pad : 0;
  const max = rawMax > 0 ? rawMax + pad : rawMin < 0 ? 0 : defaultMax;
  const range = Math.max(0.01, max - min);
  return { min, max, range };
}

// X-axis label thinning helper: skip rendering some labels if there are too many for available width
function shouldShowXLabel(index: number, total: number, availableWidth: number): boolean {
  if (total <= 6) return true;
  const maxLabels = Math.max(3, Math.floor(availableWidth / 65));
  if (total <= maxLabels) return true;
  const step = Math.ceil(total / maxLabels);
  return index % step === 0 || index === total - 1;
}

export interface TooltipSeriesItem {
  color: string;
  name: string;
  value: string;
}

interface ChartTooltipOverlayProps {
  periodLabel: string;
  series: TooltipSeriesItem[];
  pinned: boolean;
  x: number;
  y: number;
  containerWidth: number;
  containerHeight: number;
}

const ChartTooltipOverlay: React.FC<ChartTooltipOverlayProps> = ({
  periodLabel,
  series,
  pinned,
  x,
  y,
  containerWidth,
  containerHeight,
}) => {
  const tooltipWidth = 195;
  const approxHeight = 36 + series.length * 20;

  // Horizontal position: flip if overflowing right
  let left = x + 12;
  if (left + tooltipWidth > containerWidth - 10) {
    left = Math.max(10, x - tooltipWidth - 12);
  }

  // Vertical position: flip if overflowing bottom
  let top = y + 10;
  if (top + approxHeight > containerHeight - 10) {
    top = Math.max(10, containerHeight - approxHeight - 10);
  }

  return (
    <div
      style={{ left: `${left}px`, top: `${top}px` }}
      className="absolute z-20 pointer-events-none bg-black/95 border border-[#3a3a3a] rounded shadow-2xl p-2.5 text-xs font-mono transition-all duration-75 min-w-[180px]"
    >
      <div className="flex items-center justify-between border-b border-[#262626] pb-1.5 mb-2">
        <span className="font-bold text-white tracking-wider uppercase">{periodLabel}</span>
        {pinned && (
          <span className="text-xs uppercase tracking-wider text-[#ff9900] font-bold border border-[#ff9900]/40 px-1 py-0.5 rounded bg-[#ff9900]/10">
            PINNED
          </span>
        )}
      </div>
      <div className="space-y-1">
        {series.map((s, idx) => (
          <div key={idx} className="flex items-center justify-between gap-3 text-xs leading-tight">
            <span className="inline-flex items-center gap-1.5 text-zinc-300 truncate">
              <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: s.color }} />
              <span className="truncate">{s.name}</span>
            </span>
            <span className="font-semibold tabular-nums text-zinc-100 text-right shrink-0">
              {s.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const FundamentalsPanel: React.FC<FundamentalsPanelProps> = ({ symbol }) => {
  const [periodType, setPeriodType] = useState<'annual' | 'quarterly'>('annual');
  const [data, setData] = useState<CompanyFundamentalsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedChartId, setExpandedChartId] = useState<string | null>(null);
  const [glossaryOpen, setGlossaryOpen] = useState<boolean>(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const savedScrollTopRef = useRef<number>(0);
  const prevExpandedIdRef = useRef<string | null>(null);

  const fetchFundamentals = async (force = false) => {
    if (!symbol) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/financials/fundamentals?symbol=${encodeURIComponent(symbol)}&periodType=${periodType}${
          force ? '&force=true' : ''
        }`
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to load fundamentals for ${symbol}`);
      }
      setData(json);
    } catch (err: any) {
      setError(err?.message || 'Failed to load company fundamentals');
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFundamentals();
  }, [symbol, periodType]);

  const toggleExpand = (id: string) => {
    if (expandedChartId === null && scrollContainerRef.current) {
      savedScrollTopRef.current = scrollContainerRef.current.scrollTop;
    }
    setExpandedChartId((prev) => (prev === id ? null : id));
  };

  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) {
      prevExpandedIdRef.current = expandedChartId;
      return;
    }

    if (expandedChartId !== null && prevExpandedIdRef.current === null) {
      container.scrollTo({ top: 0, behavior: 'auto' });
    } else if (expandedChartId === null && prevExpandedIdRef.current !== null) {
      container.scrollTo({ top: savedScrollTopRef.current, behavior: 'auto' });
    }

    prevExpandedIdRef.current = expandedChartId;
  }, [expandedChartId]);

  const periods: FundamentalsPeriodItem[] = data?.periods || [];

  return (
    <div ref={scrollContainerRef} className="flex-1 min-h-0 flex flex-col font-mono overflow-y-auto scrollbar-none pr-1">
      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 py-2 mb-3 border-b border-[#262626] bg-black/40 select-none">
        {/* Period Selector Toggle */}
        <div className="inline-flex items-center gap-4 font-mono">
          <button
            type="button"
            aria-pressed={periodType === 'annual'}
            onClick={() => setPeriodType('annual')}
            className={`py-1 text-xs font-bold uppercase font-mono transition-colors cursor-pointer border-b ${
              periodType === 'annual'
                ? 'text-[#ff9900] border-[#ff9900]'
                : 'text-zinc-400 hover:text-white border-transparent'
            }`}
          >
            ANNUAL
          </button>
          <button
            type="button"
            aria-pressed={periodType === 'quarterly'}
            onClick={() => setPeriodType('quarterly')}
            className={`py-1 text-xs font-bold uppercase font-mono transition-colors cursor-pointer border-b ${
              periodType === 'quarterly'
                ? 'text-[#ff9900] border-[#ff9900]'
                : 'text-zinc-400 hover:text-white border-transparent'
            }`}
          >
            QUARTERLY
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      {loading && !data ? (
        <div className="flex-1 p-4 space-y-3 overflow-hidden" aria-busy="true" aria-label="Loading financials">
          <div className="grid grid-cols-5 gap-3 pb-2 border-b border-zinc-800">
            <Skeleton className="h-3.5 w-32 bg-zinc-800/70" />
            <Skeleton className="h-3.5 w-16 ml-auto bg-zinc-800/70" />
            <Skeleton className="h-3.5 w-16 ml-auto bg-zinc-800/70" />
            <Skeleton className="h-3.5 w-16 ml-auto bg-zinc-800/70" />
            <Skeleton className="h-3.5 w-16 ml-auto bg-zinc-800/70" />
          </div>
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="grid grid-cols-5 gap-3 py-1.5 border-b border-zinc-900">
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-3 w-14 ml-auto" />
              <Skeleton className="h-3 w-14 ml-auto" />
              <Skeleton className="h-3 w-14 ml-auto" />
              <Skeleton className="h-3 w-14 ml-auto" />
            </div>
          ))}
        </div>
      ) : error && periods.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-24 px-4 text-center">
          <AlertCircle size={28} className="text-[#e74c3c] mb-2" />
          <span className="text-white text-sm font-bold uppercase mb-1">Financial Data Unavailable</span>
          <p className="text-xs text-zinc-400 max-w-md">{error}</p>
        </div>
      ) : periods.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-24 text-zinc-400 text-xs text-center">
          <span>NO STANDARDIZED FINANCIAL STATEMENTS FOUND FOR {symbol}.</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pb-4">
          {/* 1. REVENUE AND EARNINGS */}
          {(!expandedChartId || expandedChartId === 'chart-revenue-earnings') && (
          <ExpandableChartCard
            id="chart-revenue-earnings"
            title="Revenue & Earnings Trends"
            isExpanded={expandedChartId === 'chart-revenue-earnings'}
            onToggleExpand={() => toggleExpand('chart-revenue-earnings')}
            legend={
              <>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2.5 h-2.5 bg-[#3498db] rounded-xs" /> Revenue
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2.5 h-2.5 bg-[#2ecc71] rounded-xs" /> Net Income
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2 h-0.5 bg-[#f1c40f]" /> Diluted EPS
                </span>
              </>
            }
          >
            <RevenueEarningsChart
              periods={periods}
              periodType={periodType}
              symbol={symbol}
              isExpanded={expandedChartId === 'chart-revenue-earnings'}
            />
          </ExpandableChartCard>
          )}

          {/* 2. PROFITABILITY */}
          {(!expandedChartId || expandedChartId === 'chart-profitability') && (
          <ExpandableChartCard
            id="chart-profitability"
            title="Profitability Margins & ROE"
            isExpanded={expandedChartId === 'chart-profitability'}
            onToggleExpand={() => toggleExpand('chart-profitability')}
            legend={
              <>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2 h-0.5 bg-[#3498db]" /> Gross Margin
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2 h-0.5 bg-[#e67e22]" /> Operating Margin
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2 h-0.5 bg-[#2ecc71]" /> Net Margin
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2 h-0.5 bg-[#9b59b6]" /> ROE
                </span>
              </>
            }
          >
            <ProfitabilityChart
              periods={periods}
              periodType={periodType}
              symbol={symbol}
              isExpanded={expandedChartId === 'chart-profitability'}
            />
          </ExpandableChartCard>
          )}

          {/* 3. CASH FLOW */}
          {(!expandedChartId || expandedChartId === 'chart-cash-flow') && (
          <ExpandableChartCard
            id="chart-cash-flow"
            title="Cash Flow Dynamics"
            isExpanded={expandedChartId === 'chart-cash-flow'}
            onToggleExpand={() => toggleExpand('chart-cash-flow')}
            legend={
              <>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2.5 h-2.5 bg-[#1abc9c] rounded-xs" /> CFO
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2.5 h-2.5 bg-[#e74c3c] rounded-xs" /> Capex
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2.5 h-2.5 bg-[#00ff00] rounded-xs" /> Free Cash Flow
                </span>
              </>
            }
          >
            <CashFlowChart
              periods={periods}
              periodType={periodType}
              symbol={symbol}
              isExpanded={expandedChartId === 'chart-cash-flow'}
            />
          </ExpandableChartCard>
          )}

          {/* 4. FINANCIAL HEALTH */}
          {(!expandedChartId || expandedChartId === 'chart-financial-health') && (
          <ExpandableChartCard
            id="chart-financial-health"
            title="Financial Health & Liquidity"
            isExpanded={expandedChartId === 'chart-financial-health'}
            onToggleExpand={() => toggleExpand('chart-financial-health')}
            legend={
              <>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2.5 h-2.5 bg-[#2ecc71] rounded-xs" /> Cash & Equiv
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2.5 h-2.5 bg-[#e74c3c] rounded-xs" /> Total Debt
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-300">
                  <span className="w-2 h-0.5 bg-[#3498db]" /> Current Ratio
                </span>
              </>
            }
          >
            <FinancialHealthChart
              periods={periods}
              periodType={periodType}
              symbol={symbol}
              isExpanded={expandedChartId === 'chart-financial-health'}
            />
          </ExpandableChartCard>
          )}
        </div>
      )}

      {/* Shared Glossary Modal */}
      <TerminalGlossaryModal
        isOpen={glossaryOpen}
        onClose={() => setGlossaryOpen(false)}
        initialCode="DES"
      />
    </div>
  );
};

// ---------------------------------------------------------------------------
// SVG CHART 1: REVENUE AND EARNINGS
// ---------------------------------------------------------------------------
const useChartLoadAnimation = (dataKey: string, delayMs = 0, durationMs = 850): number => {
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
    const totalMs = delayMs + durationMs;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, Math.max(0, (elapsed - delayMs) / durationMs));
      setProgress(easeOutCubic(t));

      if (elapsed < totalMs) {
        rafId = requestAnimationFrame(tick);
      } else {
        completedKeyRef.current = dataKey;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [dataKey, delayMs, durationMs]);

  return progress;
};

const RevenueEarningsChart: React.FC<{
  periods: FundamentalsPeriodItem[];
  periodType: string;
  symbol: string;
  isExpanded: boolean;
}> = ({ periods, periodType, symbol }) => {
  const { ref, width, height } = useContainerDimensions();
  const padding = { top: 20, right: 65, bottom: 32, left: 75 };

  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Clear interaction state on periodType or symbol switch
  useEffect(() => {
    setActiveIdx(null);
    setPinnedIdx(null);
  }, [periodType, symbol]);

  const innerW = Math.max(10, width - padding.left - padding.right);
  const innerH = Math.max(10, height - padding.top - padding.bottom);
  const animProgress = useChartLoadAnimation(
    `${symbol}|${periodType}|${periods.map((p) => `${p.periodEnd}:${p.revenue}:${p.netIncome}:${p.epsDiluted}`).join(',')}`,
    0,
    850
  );

  // Data domain for left axis (Revenue & Net Income)
  const leftDomain = computePaddedDomain(
    periods.flatMap((p) => [p.revenue, p.netIncome]),
    10_000_000
  );

  // Data domain for right axis (Diluted EPS)
  const epsDomain = computePaddedDomain(
    periods.map((p) => p.epsDiluted),
    1.0
  );

  const getYLeft = (val: number | null) => {
    if (val === null || Number.isNaN(val)) return null;
    return padding.top + innerH - ((val - leftDomain.min) / leftDomain.range) * innerH;
  };

  const getYEps = (val: number | null) => {
    if (val === null || Number.isNaN(val)) return null;
    return padding.top + innerH - ((val - epsDomain.min) / epsDomain.range) * innerH;
  };

  const zeroYLeft = getYLeft(0)!;

  const n = periods.length;
  const colWidth = innerW / Math.max(1, n);
  const barW = Math.max(6, Math.min(28, (colWidth - 16) / 2));

  // Handle column snapping from mouse client coordinates
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (n === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;
    setMousePos({ x: clientX, y: clientY });

    if (pinnedIdx === null) {
      const plotX = clientX - padding.left;
      const idx = Math.max(0, Math.min(n - 1, Math.floor(plotX / colWidth)));
      setActiveIdx(idx);
    }
  };

  const handleMouseLeave = () => {
    if (pinnedIdx === null) {
      setActiveIdx(null);
    }
  };

  const handleClickColumn = (idx: number) => {
    if (pinnedIdx === idx) {
      setPinnedIdx(null);
    } else {
      setPinnedIdx(idx);
      setActiveIdx(idx);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    const cur = activeIdx ?? 0;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = Math.min(n - 1, cur + 1);
      setActiveIdx(next);
      setPinnedIdx(next);
      setMousePos({ x: padding.left + next * colWidth + colWidth / 2, y: padding.top + innerH / 2 });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = Math.max(0, cur - 1);
      setActiveIdx(prev);
      setPinnedIdx(prev);
      setMousePos({ x: padding.left + prev * colWidth + colWidth / 2, y: padding.top + innerH / 2 });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setPinnedIdx(null);
      setActiveIdx(null);
    }
  };

  // EPS line points
  const linePoints = periods
    .map((p, idx) => {
      if (p.epsDiluted === null) return null;
      const x = padding.left + idx * colWidth + colWidth / 2;
      const y = getYEps(p.epsDiluted);
      if (y === null) return null;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(' ');

  const currentHighlightIdx = pinnedIdx !== null ? pinnedIdx : activeIdx;
  const activePeriod = currentHighlightIdx !== null ? periods[currentHighlightIdx] : null;

  return (
    <div
      ref={ref}
      tabIndex={0}
      role="region"
      aria-label="Revenue and Earnings Chart. Use arrow keys to navigate periods, Escape to unpin."
      onKeyDown={handleKeyDown}
      className="w-full h-full min-h-0 overflow-hidden relative outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900]/50"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className="w-full h-full select-none font-mono block"
      >
        {/* Background horizontal gridlines & left Y-axis labels */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padding.top + innerH * (1 - ratio);
          const val = leftDomain.min + leftDomain.range * ratio;
          return (
            <g key={ratio}>
              <line
                x1={padding.left}
                y1={y}
                x2={width - padding.right}
                y2={y}
                stroke="#1f1f1f"
                strokeDasharray="3 3"
              />
              <text x={padding.left - 8} y={y + 4} textAnchor="end" fill="#a1a1aa" fontSize="12">
                {formatCurrencyBillions(val)}
              </text>
            </g>
          );
        })}

        {/* Visible Zero Baseline */}
        {zeroYLeft >= padding.top && zeroYLeft <= padding.top + innerH && (
          <line
            x1={padding.left}
            y1={zeroYLeft}
            x2={width - padding.right}
            y2={zeroYLeft}
            stroke="#a1a1aa"
            strokeWidth="1.25"
          />
        )}

        {/* Right Y-axis labels for EPS */}
        {[0, 0.5, 1].map((ratio) => {
          const y = padding.top + innerH * (1 - ratio);
          const epsVal = epsDomain.min + epsDomain.range * ratio;
          return (
            <text
              key={ratio}
              x={width - padding.right + 8}
              y={y + 4}
              textAnchor="start"
              fill="#f1c40f"
              fontSize="12"
            >
              {formatEps(epsVal)}
            </text>
          );
        })}

        {/* Column Highlight Background & Vertical Guide Line */}
        {currentHighlightIdx !== null && (
          <g>
            <rect
              x={padding.left + currentHighlightIdx * colWidth}
              y={padding.top}
              width={colWidth}
              height={innerH}
              fill="#ffffff"
              fillOpacity="0.04"
            />
            <line
              x1={padding.left + currentHighlightIdx * colWidth + colWidth / 2}
              y1={padding.top}
              x2={padding.left + currentHighlightIdx * colWidth + colWidth / 2}
              y2={padding.top + innerH}
              stroke="#ff9900"
              strokeWidth="1.5"
              strokeDasharray={pinnedIdx !== null ? undefined : '3 3'}
            />
          </g>
        )}

        {/* Dual Bars per period */}
        {periods.map((p, idx) => {
          const isCurrent = currentHighlightIdx === idx;
          const xGroup = padding.left + idx * colWidth + (colWidth - barW * 2 - 4) / 2;
          const showLabel = shouldShowXLabel(idx, periods.length, innerW);

          let revBar = null;
          if (p.revenue !== null) {
            const yTop = getYLeft(p.revenue)!;
            const barH = Math.max(1, Math.abs(yTop - zeroYLeft)) * animProgress;
            const barY = yTop < zeroYLeft ? zeroYLeft - barH : zeroYLeft;
            revBar = (
              <rect
                x={xGroup}
                y={barY}
                width={barW}
                height={barH}
                fill="#3498db"
                opacity={currentHighlightIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
            );
          }

          let niBar = null;
          if (p.netIncome !== null) {
            const yTop = getYLeft(p.netIncome)!;
            const barH = Math.max(1, Math.abs(yTop - zeroYLeft)) * animProgress;
            const barY = yTop < zeroYLeft ? zeroYLeft - barH : zeroYLeft;
            niBar = (
              <rect
                x={xGroup + barW + 4}
                y={barY}
                width={barW}
                height={barH}
                fill="#2ecc71"
                opacity={currentHighlightIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
            );
          }

          return (
            <g key={p.periodEnd}>
              {revBar}
              {niBar}

              {/* X-axis Label */}
              {showLabel && (
                <text
                  x={padding.left + idx * colWidth + colWidth / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fill={isCurrent ? '#ffffff' : '#a1a1aa'}
                  fontWeight={isCurrent ? 'bold' : 'normal'}
                  fontSize="12"
                >
                  {p.periodLabel}
                </text>
              )}
            </g>
          );
        })}

        {/* EPS Line & Points */}
        {linePoints && (
          <g clipPath="url(#rev-eps-clip)">
            <defs>
              <clipPath id="rev-eps-clip">
                <rect x={padding.left} y={0} width={Math.max(0, innerW * animProgress)} height={height} />
              </clipPath>
            </defs>
            <polyline fill="none" stroke="#f1c40f" strokeWidth="2" points={linePoints} />
            {periods.map((p, idx) => {
              if (p.epsDiluted === null) return null;
              const isCurrent = currentHighlightIdx === idx;
              const cx = padding.left + idx * colWidth + colWidth / 2;
              const cy = getYEps(p.epsDiluted);
              if (cy === null) return null;
              return (
                <circle
                  key={idx}
                  cx={cx}
                  cy={cy}
                  r={isCurrent ? 5.5 : 3.5}
                  fill="#f1c40f"
                  stroke={isCurrent ? '#ffffff' : '#000'}
                  strokeWidth={isCurrent ? 2 : 1}
                />
              );
            })}
          </g>
        )}

        {/* Transparent Interactive Full-Height Column Hit Areas */}
        {periods.map((p, idx) => (
          <rect
            key={`hit-${p.periodEnd}`}
            x={padding.left + idx * colWidth}
            y={padding.top}
            width={colWidth}
            height={innerH}
            fill="transparent"
            className="cursor-pointer"
            onClick={() => handleClickColumn(idx)}
          />
        ))}
      </svg>

      {/* Floating Custom Interactive Tooltip */}
      {activePeriod && (
        <ChartTooltipOverlay
          periodLabel={activePeriod.periodLabel}
          pinned={pinnedIdx !== null}
          x={mousePos.x}
          y={mousePos.y}
          containerWidth={width}
          containerHeight={height}
          series={[
            { color: '#3498db', name: 'Revenue', value: formatCurrencyBillions(activePeriod.revenue) },
            { color: '#2ecc71', name: 'Net Income', value: formatCurrencyBillions(activePeriod.netIncome) },
            { color: '#f1c40f', name: 'Diluted EPS', value: formatEps(activePeriod.epsDiluted) },
          ]}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// SVG CHART 2: PROFITABILITY MARGINS & ROE
// ---------------------------------------------------------------------------
const ProfitabilityChart: React.FC<{
  periods: FundamentalsPeriodItem[];
  periodType: string;
  symbol: string;
  isExpanded: boolean;
}> = ({ periods, periodType, symbol }) => {
  const { ref, width, height } = useContainerDimensions();
  const padding = { top: 20, right: 30, bottom: 32, left: 65 };

  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    setActiveIdx(null);
    setPinnedIdx(null);
  }, [periodType, symbol]);

  const innerW = Math.max(10, width - padding.left - padding.right);
  const innerH = Math.max(10, height - padding.top - padding.bottom);
  const animProgress = useChartLoadAnimation(
    `${symbol}|${periodType}|${periods.map((p) => `${p.periodEnd}:${p.grossMargin}:${p.operatingMargin}:${p.netMargin}:${p.roe}`).join(',')}`,
    100,
    850
  );

  const allVals = periods
    .flatMap((p) => [p.grossMargin, p.operatingMargin, p.netMargin, p.roe])
    .filter((v): v is number => v !== null && !Number.isNaN(v));

  const hasData = allVals.length > 0;
  const domain = computePaddedDomain(allVals, 0.6);

  const getY = (val: number | null) => {
    if (val === null || Number.isNaN(val)) return null;
    return padding.top + innerH - ((val - domain.min) / domain.range) * innerH;
  };

  const zeroY = getY(0)!;

  const n = periods.length;
  const colWidth = innerW / Math.max(1, n);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (n === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;
    setMousePos({ x: clientX, y: clientY });

    if (pinnedIdx === null) {
      const plotX = clientX - padding.left;
      const idx = Math.max(0, Math.min(n - 1, Math.floor(plotX / colWidth)));
      setActiveIdx(idx);
    }
  };

  const handleMouseLeave = () => {
    if (pinnedIdx === null) {
      setActiveIdx(null);
    }
  };

  const handleClickColumn = (idx: number) => {
    if (pinnedIdx === idx) {
      setPinnedIdx(null);
    } else {
      setPinnedIdx(idx);
      setActiveIdx(idx);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    const cur = activeIdx ?? 0;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = Math.min(n - 1, cur + 1);
      setActiveIdx(next);
      setPinnedIdx(next);
      setMousePos({ x: padding.left + next * colWidth + colWidth / 2, y: padding.top + innerH / 2 });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = Math.max(0, cur - 1);
      setActiveIdx(prev);
      setPinnedIdx(prev);
      setMousePos({ x: padding.left + prev * colWidth + colWidth / 2, y: padding.top + innerH / 2 });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setPinnedIdx(null);
      setActiveIdx(null);
    }
  };

  const getPoints = (getter: (p: FundamentalsPeriodItem) => number | null) => {
    const validPoints = periods
      .map((p, idx) => {
        const val = getter(p);
        const y = getY(val);
        if (y === null) return null;
        const x = padding.left + idx * colWidth + colWidth / 2;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .filter(Boolean);
    return validPoints.length > 1 ? validPoints.join(' ') : null;
  };

  const grossPoints = getPoints((p) => p.grossMargin);
  const opPoints = getPoints((p) => p.operatingMargin);
  const netPoints = getPoints((p) => p.netMargin);
  const roePoints = getPoints((p) => p.roe);

  const currentHighlightIdx = pinnedIdx !== null ? pinnedIdx : activeIdx;
  const activePeriod = currentHighlightIdx !== null ? periods[currentHighlightIdx] : null;

  return (
    <div
      ref={ref}
      tabIndex={0}
      role="region"
      aria-label="Profitability Margins and ROE Chart. Use arrow keys to navigate periods, Escape to unpin."
      onKeyDown={handleKeyDown}
      className="w-full h-full min-h-0 overflow-hidden relative outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900]/50"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className="w-full h-full select-none font-mono block"
      >
        {/* Grid lines & Y-axis labels */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padding.top + innerH * (1 - ratio);
          const val = domain.min + domain.range * ratio;
          return (
            <g key={ratio}>
              <line
                x1={padding.left}
                y1={y}
                x2={width - padding.right}
                y2={y}
                stroke="#1f1f1f"
                strokeDasharray="3 3"
              />
              <text x={padding.left - 8} y={y + 4} textAnchor="end" fill="#a1a1aa" fontSize="12">
                {formatPercent(val)}
              </text>
            </g>
          );
        })}

        {/* Visible Zero Baseline */}
        {zeroY >= padding.top && zeroY <= padding.top + innerH && (
          <line
            x1={padding.left}
            y1={zeroY}
            x2={width - padding.right}
            y2={zeroY}
            stroke="#a1a1aa"
            strokeWidth="1.25"
          />
        )}

        {/* Column Highlight Background & Vertical Guide Line */}
        {currentHighlightIdx !== null && (
          <g>
            <rect
              x={padding.left + currentHighlightIdx * colWidth}
              y={padding.top}
              width={colWidth}
              height={innerH}
              fill="#ffffff"
              fillOpacity="0.04"
            />
            <line
              x1={padding.left + currentHighlightIdx * colWidth + colWidth / 2}
              y1={padding.top}
              x2={padding.left + currentHighlightIdx * colWidth + colWidth / 2}
              y2={padding.top + innerH}
              stroke="#ff9900"
              strokeWidth="1.5"
              strokeDasharray={pinnedIdx !== null ? undefined : '3 3'}
            />
          </g>
        )}

        {/* Lines */}
        <defs>
          <clipPath id="prof-lines-clip">
            <rect x={padding.left} y={0} width={Math.max(0, innerW * animProgress)} height={height} />
          </clipPath>
        </defs>
        <g clipPath="url(#prof-lines-clip)">
          {grossPoints && <polyline fill="none" stroke="#3498db" strokeWidth="2" points={grossPoints} />}
          {opPoints && <polyline fill="none" stroke="#e67e22" strokeWidth="2" points={opPoints} />}
          {netPoints && <polyline fill="none" stroke="#2ecc71" strokeWidth="2" points={netPoints} />}
          {roePoints && <polyline fill="none" stroke="#9b59b6" strokeWidth="2" strokeDasharray="4 2" points={roePoints} />}
        </g>

        {/* Dots on Gross, Operating, Net, and ROE for all periods */}
        {periods.map((p, idx) => {
          const isCurrent = currentHighlightIdx === idx;
          const x = padding.left + idx * colWidth + colWidth / 2;
          const showLabel = shouldShowXLabel(idx, periods.length, innerW);
          return (
            <g key={p.periodEnd}>
              {showLabel && (
                <text
                  x={x}
                  y={height - 8}
                  textAnchor="middle"
                  fill={isCurrent ? '#ffffff' : '#a1a1aa'}
                  fontWeight={isCurrent ? 'bold' : 'normal'}
                  fontSize="12"
                >
                  {p.periodLabel}
                </text>
              )}
              {p.grossMargin !== null && (
                <circle
                  cx={x}
                  cy={getY(p.grossMargin)!}
                  r={isCurrent ? 5.5 : 3.5}
                  fill="#3498db"
                  stroke={isCurrent ? '#ffffff' : '#000'}
                  strokeWidth={isCurrent ? 2 : 1}
                />
              )}
              {p.operatingMargin !== null && (
                <circle
                  cx={x}
                  cy={getY(p.operatingMargin)!}
                  r={isCurrent ? 5.5 : 3.5}
                  fill="#e67e22"
                  stroke={isCurrent ? '#ffffff' : '#000'}
                  strokeWidth={isCurrent ? 2 : 1}
                />
              )}
              {p.netMargin !== null && (
                <circle
                  cx={x}
                  cy={getY(p.netMargin)!}
                  r={isCurrent ? 5.5 : 3.5}
                  fill="#2ecc71"
                  stroke={isCurrent ? '#ffffff' : '#000'}
                  strokeWidth={isCurrent ? 2 : 1}
                />
              )}
              {p.roe !== null && (
                <circle
                  cx={x}
                  cy={getY(p.roe)!}
                  r={isCurrent ? 5.5 : 3.5}
                  fill="#9b59b6"
                  stroke={isCurrent ? '#ffffff' : '#000'}
                  strokeWidth={isCurrent ? 2 : 1}
                />
              )}
            </g>
          );
        })}

        {/* Transparent Interactive Full-Height Column Hit Areas */}
        {periods.map((p, idx) => (
          <rect
            key={`hit-${p.periodEnd}`}
            x={padding.left + idx * colWidth}
            y={padding.top}
            width={colWidth}
            height={innerH}
            fill="transparent"
            className="cursor-pointer"
            onClick={() => handleClickColumn(idx)}
          />
        ))}
      </svg>

      {!hasData && (
        <div className="absolute inset-0 flex items-center justify-center text-xs text-zinc-400 bg-black/40">
          N/A (Standardized margin series not applicable for this institution archetype)
        </div>
      )}

      {/* Floating Custom Tooltip */}
      {activePeriod && (
        <ChartTooltipOverlay
          periodLabel={activePeriod.periodLabel}
          pinned={pinnedIdx !== null}
          x={mousePos.x}
          y={mousePos.y}
          containerWidth={width}
          containerHeight={height}
          series={[
            { color: '#3498db', name: 'Gross Margin', value: formatPercent(activePeriod.grossMargin) },
            { color: '#e67e22', name: 'Operating Margin', value: formatPercent(activePeriod.operatingMargin) },
            { color: '#2ecc71', name: 'Net Margin', value: formatPercent(activePeriod.netMargin) },
            { color: '#9b59b6', name: 'ROE', value: formatPercent(activePeriod.roe) },
          ]}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// SVG CHART 3: CASH FLOW DYNAMICS
// ---------------------------------------------------------------------------
const CashFlowChart: React.FC<{
  periods: FundamentalsPeriodItem[];
  periodType: string;
  symbol: string;
  isExpanded: boolean;
}> = ({ periods, periodType, symbol }) => {
  const { ref, width, height } = useContainerDimensions();
  const padding = { top: 20, right: 30, bottom: 32, left: 75 };

  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    setActiveIdx(null);
    setPinnedIdx(null);
  }, [periodType, symbol]);

  const innerW = Math.max(10, width - padding.left - padding.right);
  const innerH = Math.max(10, height - padding.top - padding.bottom);
  const animProgress = useChartLoadAnimation(
    `${symbol}|${periodType}|${periods.map((p) => `${p.periodEnd}:${p.cfo}:${p.capex}:${p.fcf}`).join(',')}`,
    200,
    850
  );

  const domain = computePaddedDomain(
    periods.flatMap((p) => [p.cfo, p.capex, p.fcf]),
    10_000_000
  );

  const getY = (val: number | null) => {
    if (val === null || Number.isNaN(val)) return null;
    return padding.top + innerH - ((val - domain.min) / domain.range) * innerH;
  };

  const zeroY = getY(0)!;

  const n = periods.length;
  const colWidth = innerW / Math.max(1, n);
  const barW = Math.max(5, Math.min(22, (colWidth - 16) / 3));

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (n === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;
    setMousePos({ x: clientX, y: clientY });

    if (pinnedIdx === null) {
      const plotX = clientX - padding.left;
      const idx = Math.max(0, Math.min(n - 1, Math.floor(plotX / colWidth)));
      setActiveIdx(idx);
    }
  };

  const handleMouseLeave = () => {
    if (pinnedIdx === null) {
      setActiveIdx(null);
    }
  };

  const handleClickColumn = (idx: number) => {
    if (pinnedIdx === idx) {
      setPinnedIdx(null);
    } else {
      setPinnedIdx(idx);
      setActiveIdx(idx);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    const cur = activeIdx ?? 0;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = Math.min(n - 1, cur + 1);
      setActiveIdx(next);
      setPinnedIdx(next);
      setMousePos({ x: padding.left + next * colWidth + colWidth / 2, y: padding.top + innerH / 2 });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = Math.max(0, cur - 1);
      setActiveIdx(prev);
      setPinnedIdx(prev);
      setMousePos({ x: padding.left + prev * colWidth + colWidth / 2, y: padding.top + innerH / 2 });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setPinnedIdx(null);
      setActiveIdx(null);
    }
  };

  const currentHighlightIdx = pinnedIdx !== null ? pinnedIdx : activeIdx;
  const activePeriod = currentHighlightIdx !== null ? periods[currentHighlightIdx] : null;

  return (
    <div
      ref={ref}
      tabIndex={0}
      role="region"
      aria-label="Cash Flow Dynamics Chart. Use arrow keys to navigate periods, Escape to unpin."
      onKeyDown={handleKeyDown}
      className="w-full h-full min-h-0 overflow-hidden relative outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900]/50"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className="w-full h-full select-none font-mono block"
      >
        {/* Gridlines & Y-axis labels */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padding.top + innerH * (1 - ratio);
          const val = domain.min + domain.range * ratio;
          return (
            <g key={ratio}>
              <line
                x1={padding.left}
                y1={y}
                x2={width - padding.right}
                y2={y}
                stroke="#1f1f1f"
                strokeDasharray="3 3"
              />
              <text x={padding.left - 8} y={y + 4} textAnchor="end" fill="#a1a1aa" fontSize="12">
                {formatCurrencyBillions(val)}
              </text>
            </g>
          );
        })}

        {/* Visible Zero Baseline */}
        {zeroY >= padding.top && zeroY <= padding.top + innerH && (
          <line
            x1={padding.left}
            y1={zeroY}
            x2={width - padding.right}
            y2={zeroY}
            stroke="#a1a1aa"
            strokeWidth="1.25"
          />
        )}

        {/* Column Highlight Background & Vertical Guide Line */}
        {currentHighlightIdx !== null && (
          <g>
            <rect
              x={padding.left + currentHighlightIdx * colWidth}
              y={padding.top}
              width={colWidth}
              height={innerH}
              fill="#ffffff"
              fillOpacity="0.04"
            />
            <line
              x1={padding.left + currentHighlightIdx * colWidth + colWidth / 2}
              y1={padding.top}
              x2={padding.left + currentHighlightIdx * colWidth + colWidth / 2}
              y2={padding.top + innerH}
              stroke="#ff9900"
              strokeWidth="1.5"
              strokeDasharray={pinnedIdx !== null ? undefined : '3 3'}
            />
          </g>
        )}

        {/* Tri-bars per period */}
        {periods.map((p, idx) => {
          const isCurrent = currentHighlightIdx === idx;
          const xGroup = padding.left + idx * colWidth + (colWidth - barW * 3 - 6) / 2;
          const showLabel = shouldShowXLabel(idx, periods.length, innerW);

          // CFO
          let cfoBar = null;
          if (p.cfo !== null) {
            const yTop = getY(p.cfo)!;
            const barH = Math.max(1, Math.abs(yTop - zeroY)) * animProgress;
            const barY = yTop < zeroY ? zeroY - barH : zeroY;
            cfoBar = (
              <rect
                x={xGroup}
                y={barY}
                width={barW}
                height={barH}
                fill="#1abc9c"
                opacity={currentHighlightIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
            );
          }

          // Capex
          let capexBar = null;
          if (p.capex !== null) {
            const yTop = getY(p.capex)!;
            const barH = Math.max(1, Math.abs(yTop - zeroY)) * animProgress;
            const barY = yTop < zeroY ? zeroY - barH : zeroY;
            capexBar = (
              <rect
                x={xGroup + barW + 2}
                y={barY}
                width={barW}
                height={barH}
                fill="#e74c3c"
                opacity={currentHighlightIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
            );
          }

          // FCF (frequently negative)
          let fcfBar = null;
          if (p.fcf !== null) {
            const yTop = getY(p.fcf)!;
            const barH = Math.max(1, Math.abs(yTop - zeroY)) * animProgress;
            const barY = yTop < zeroY ? zeroY - barH : zeroY;
            fcfBar = (
              <rect
                x={xGroup + (barW + 2) * 2}
                y={barY}
                width={barW}
                height={barH}
                fill="#00ff00"
                opacity={currentHighlightIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
            );
          }

          return (
            <g key={p.periodEnd}>
              {cfoBar}
              {capexBar}
              {fcfBar}

              {/* Label */}
              {showLabel && (
                <text
                  x={padding.left + idx * colWidth + colWidth / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fill={isCurrent ? '#ffffff' : '#a1a1aa'}
                  fontWeight={isCurrent ? 'bold' : 'normal'}
                  fontSize="12"
                >
                  {p.periodLabel}
                </text>
              )}
            </g>
          );
        })}

        {/* Transparent Interactive Full-Height Column Hit Areas */}
        {periods.map((p, idx) => (
          <rect
            key={`hit-${p.periodEnd}`}
            x={padding.left + idx * colWidth}
            y={padding.top}
            width={colWidth}
            height={innerH}
            fill="transparent"
            className="cursor-pointer"
            onClick={() => handleClickColumn(idx)}
          />
        ))}
      </svg>

      {/* Floating Custom Tooltip */}
      {activePeriod && (
        <ChartTooltipOverlay
          periodLabel={activePeriod.periodLabel}
          pinned={pinnedIdx !== null}
          x={mousePos.x}
          y={mousePos.y}
          containerWidth={width}
          containerHeight={height}
          series={[
            { color: '#1abc9c', name: 'Operating Cash Flow', value: formatCurrencyBillions(activePeriod.cfo) },
            { color: '#e74c3c', name: 'Capex', value: formatCurrencyBillions(activePeriod.capex) },
            { color: '#00ff00', name: 'Free Cash Flow', value: formatCurrencyBillions(activePeriod.fcf) },
          ]}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// SVG CHART 4: FINANCIAL HEALTH & CAPITAL STRUCTURE
// ---------------------------------------------------------------------------
const FinancialHealthChart: React.FC<{
  periods: FundamentalsPeriodItem[];
  periodType: string;
  symbol: string;
  isExpanded: boolean;
}> = ({ periods, periodType, symbol }) => {
  const { ref, width, height } = useContainerDimensions();
  const padding = { top: 20, right: 55, bottom: 32, left: 75 };

  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    setActiveIdx(null);
    setPinnedIdx(null);
  }, [periodType, symbol]);

  const innerW = Math.max(10, width - padding.left - padding.right);
  const innerH = Math.max(10, height - padding.top - padding.bottom);
  const animProgress = useChartLoadAnimation(
    `${symbol}|${periodType}|${periods.map((p) => `${p.periodEnd}:${p.cashAndEquivalents}:${p.totalDebt}:${p.currentRatio}`).join(',')}`,
    300,
    850
  );

  // Left axis domain (Cash vs Debt)
  const leftDomain = computePaddedDomain(
    periods.flatMap((p) => [p.cashAndEquivalents, p.totalDebt]),
    10_000_000
  );

  // Right axis domain (Current Ratio)
  const ratioDomain = computePaddedDomain(
    periods.map((p) => p.currentRatio),
    2.0
  );

  const getYLeft = (val: number | null) => {
    if (val === null || Number.isNaN(val)) return null;
    return padding.top + innerH - ((val - leftDomain.min) / leftDomain.range) * innerH;
  };

  const getYRatio = (val: number | null) => {
    if (val === null || Number.isNaN(val)) return null;
    return padding.top + innerH - ((val - ratioDomain.min) / ratioDomain.range) * innerH;
  };

  const zeroYLeft = getYLeft(0)!;

  const n = periods.length;
  const colWidth = innerW / Math.max(1, n);
  const barW = Math.max(6, Math.min(28, (colWidth - 16) / 2));

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (n === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;
    setMousePos({ x: clientX, y: clientY });

    if (pinnedIdx === null) {
      const plotX = clientX - padding.left;
      const idx = Math.max(0, Math.min(n - 1, Math.floor(plotX / colWidth)));
      setActiveIdx(idx);
    }
  };

  const handleMouseLeave = () => {
    if (pinnedIdx === null) {
      setActiveIdx(null);
    }
  };

  const handleClickColumn = (idx: number) => {
    if (pinnedIdx === idx) {
      setPinnedIdx(null);
    } else {
      setPinnedIdx(idx);
      setActiveIdx(idx);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    const cur = activeIdx ?? 0;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = Math.min(n - 1, cur + 1);
      setActiveIdx(next);
      setPinnedIdx(next);
      setMousePos({ x: padding.left + next * colWidth + colWidth / 2, y: padding.top + innerH / 2 });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = Math.max(0, cur - 1);
      setActiveIdx(prev);
      setPinnedIdx(prev);
      setMousePos({ x: padding.left + prev * colWidth + colWidth / 2, y: padding.top + innerH / 2 });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setPinnedIdx(null);
      setActiveIdx(null);
    }
  };

  const crPoints = periods
    .map((p, idx) => {
      if (p.currentRatio === null) return null;
      const x = padding.left + idx * colWidth + colWidth / 2;
      const y = getYRatio(p.currentRatio);
      if (y === null) return null;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(' ');

  const currentHighlightIdx = pinnedIdx !== null ? pinnedIdx : activeIdx;
  const activePeriod = currentHighlightIdx !== null ? periods[currentHighlightIdx] : null;

  return (
    <div
      ref={ref}
      tabIndex={0}
      role="region"
      aria-label="Financial Health and Liquidity Chart. Use arrow keys to navigate periods, Escape to unpin."
      onKeyDown={handleKeyDown}
      className="w-full h-full min-h-0 overflow-hidden relative outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900]/50"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className="w-full h-full select-none font-mono block"
      >
        {/* Gridlines & Left Y-axis */}
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padding.top + innerH * (1 - ratio);
          const val = leftDomain.min + leftDomain.range * ratio;
          return (
            <g key={ratio}>
              <line
                x1={padding.left}
                y1={y}
                x2={width - padding.right}
                y2={y}
                stroke="#1f1f1f"
                strokeDasharray="3 3"
              />
              <text x={padding.left - 8} y={y + 4} textAnchor="end" fill="#a1a1aa" fontSize="12">
                {formatCurrencyBillions(val)}
              </text>
            </g>
          );
        })}

        {/* Visible Zero Baseline for Left Axis */}
        {zeroYLeft >= padding.top && zeroYLeft <= padding.top + innerH && (
          <line
            x1={padding.left}
            y1={zeroYLeft}
            x2={width - padding.right}
            y2={zeroYLeft}
            stroke="#a1a1aa"
            strokeWidth="1.25"
          />
        )}

        {/* Right Y-axis for Current Ratio */}
        {[0, 0.5, 1].map((ratio) => {
          const y = padding.top + innerH * (1 - ratio);
          const rVal = ratioDomain.min + ratioDomain.range * ratio;
          return (
            <text
              key={ratio}
              x={width - padding.right + 6}
              y={y + 4}
              textAnchor="start"
              fill="#3498db"
              fontSize="12"
            >
              {rVal.toFixed(1)}x
            </text>
          );
        })}

        {/* Column Highlight Background & Vertical Guide Line */}
        {currentHighlightIdx !== null && (
          <g>
            <rect
              x={padding.left + currentHighlightIdx * colWidth}
              y={padding.top}
              width={colWidth}
              height={innerH}
              fill="#ffffff"
              fillOpacity="0.04"
            />
            <line
              x1={padding.left + currentHighlightIdx * colWidth + colWidth / 2}
              y1={padding.top}
              x2={padding.left + currentHighlightIdx * colWidth + colWidth / 2}
              y2={padding.top + innerH}
              stroke="#ff9900"
              strokeWidth="1.5"
              strokeDasharray={pinnedIdx !== null ? undefined : '3 3'}
            />
          </g>
        )}

        {/* Dual Bars: Cash vs Debt */}
        {periods.map((p, idx) => {
          const isCurrent = currentHighlightIdx === idx;
          const xGroup = padding.left + idx * colWidth + (colWidth - barW * 2 - 4) / 2;
          const showLabel = shouldShowXLabel(idx, periods.length, innerW);

          let cashBar = null;
          if (p.cashAndEquivalents !== null) {
            const yTop = getYLeft(p.cashAndEquivalents)!;
            const barH = Math.max(1, Math.abs(yTop - zeroYLeft)) * animProgress;
            const barY = yTop < zeroYLeft ? zeroYLeft - barH : zeroYLeft;
            cashBar = (
              <rect
                x={xGroup}
                y={barY}
                width={barW}
                height={barH}
                fill="#2ecc71"
                opacity={currentHighlightIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
            );
          }

          let debtBar = null;
          if (p.totalDebt !== null) {
            const yTop = getYLeft(p.totalDebt)!;
            const barH = Math.max(1, Math.abs(yTop - zeroYLeft)) * animProgress;
            const barY = yTop < zeroYLeft ? zeroYLeft - barH : zeroYLeft;
            debtBar = (
              <rect
                x={xGroup + barW + 4}
                y={barY}
                width={barW}
                height={barH}
                fill="#e74c3c"
                opacity={currentHighlightIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
            );
          }

          return (
            <g key={p.periodEnd}>
              {cashBar}
              {debtBar}

              {/* Label */}
              {showLabel && (
                <text
                  x={padding.left + idx * colWidth + colWidth / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fill={isCurrent ? '#ffffff' : '#a1a1aa'}
                  fontWeight={isCurrent ? 'bold' : 'normal'}
                  fontSize="12"
                >
                  {p.periodLabel}
                </text>
              )}
            </g>
          );
        })}

        {/* Current Ratio Line */}
        {crPoints && (
          <g clipPath="url(#fh-ratio-clip)">
            <defs>
              <clipPath id="fh-ratio-clip">
                <rect x={padding.left} y={0} width={Math.max(0, innerW * animProgress)} height={height} />
              </clipPath>
            </defs>
            <polyline fill="none" stroke="#3498db" strokeWidth="2" points={crPoints} />
            {periods.map((p, idx) => {
              if (p.currentRatio === null) return null;
              const isCurrent = currentHighlightIdx === idx;
              const cx = padding.left + idx * colWidth + colWidth / 2;
              const cy = getYRatio(p.currentRatio);
              if (cy === null) return null;
              return (
                <circle
                  key={idx}
                  cx={cx}
                  cy={cy}
                  r={isCurrent ? 5.5 : 3.5}
                  fill="#3498db"
                  stroke={isCurrent ? '#ffffff' : '#000'}
                  strokeWidth={isCurrent ? 2 : 1}
                />
              );
            })}
          </g>
        )}

        {/* Transparent Interactive Full-Height Column Hit Areas */}
        {periods.map((p, idx) => (
          <rect
            key={`hit-${p.periodEnd}`}
            x={padding.left + idx * colWidth}
            y={padding.top}
            width={colWidth}
            height={innerH}
            fill="transparent"
            className="cursor-pointer"
            onClick={() => handleClickColumn(idx)}
          />
        ))}
      </svg>

      {/* Floating Custom Tooltip */}
      {activePeriod && (
        <ChartTooltipOverlay
          periodLabel={activePeriod.periodLabel}
          pinned={pinnedIdx !== null}
          x={mousePos.x}
          y={mousePos.y}
          containerWidth={width}
          containerHeight={height}
          series={[
            { color: '#2ecc71', name: 'Cash & Equiv', value: formatCurrencyBillions(activePeriod.cashAndEquivalents) },
            { color: '#e74c3c', name: 'Total Debt', value: formatCurrencyBillions(activePeriod.totalDebt) },
            { color: '#3498db', name: 'Current Ratio', value: formatRatio(activePeriod.currentRatio) },
          ]}
        />
      )}
    </div>
  );
};

export default FundamentalsPanel;
