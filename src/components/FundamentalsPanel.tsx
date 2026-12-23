import React, { useEffect, useState, useRef, useLayoutEffect, useId } from 'react';
import {
  FUNDAMENTALS_CARD_IDS,
  FUNDAMENTALS_CARD_TITLES,
  type FundamentalsCardId,
} from '../utils/fundamentalsCards';
import { fetchFndFundamentals } from '../utils/fundamentalsClient';
import { Skeleton } from './Skeleton';
import { BookOpen, RefreshCw, AlertCircle } from 'lucide-react';
import type {
  CompanyDividendsResponse,
  CompanyFundamentalsResponse,
  DividendAnnualItem,
  FundamentalsPeriodItem,
} from '../types';
import {
  evaluateAnnualShareContinuity,
  type SplitEvent,
} from '../utils/shareContinuityGuard';
import ExpandableChartCard from './ExpandableChartCard';
import TerminalGlossaryModal from './PortfolioGlossaryModal';
import TerminalGlossaryButton from './TerminalGlossaryButton';

interface FundamentalsPanelProps {
  symbol: string;
}

// Instance-unique SVG id (React useId, stripped to characters safe inside url(#...)).
function useSvgId(prefix: string): string {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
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

// Formatters live in a shared util so QI captions format numbers identically.
import { formatCurrencyBillions, formatEps, formatPercent, formatRatio } from '../utils/fundamentalsFormat';
export { formatCurrencyBillions, formatEps, formatPercent, formatRatio };

// Negate provider cash-outflow values for display (no Math.abs: positive source becomes negative).
export function negateCashOutflow(raw: number | null | undefined): number | null {
  if (raw === null || raw === undefined || Number.isNaN(raw) || !Number.isFinite(raw)) {
    return null;
  }
  return raw === 0 ? 0 : -raw;
}

export function formatCapitalValue(raw: number | null | undefined): string {
  const negated = negateCashOutflow(raw);
  if (negated === null) return 'n/a';
  if (negated === 0) return '$0';
  return formatCurrencyBillions(negated);
}

// Exported pure helper for FCF vs SBC tooltip calculation (returns 'n/a' on zero/negative/missing FCF or missing SBC).
export function computeSbcPctOfFcf(
  fcf: number | null | undefined,
  sbc: number | null | undefined
): string {
  if (
    fcf === null ||
    fcf === undefined ||
    Number.isNaN(fcf) ||
    !Number.isFinite(fcf) ||
    fcf <= 0 ||
    sbc === null ||
    sbc === undefined ||
    Number.isNaN(sbc) ||
    !Number.isFinite(sbc)
  ) {
    return 'n/a';
  }
  return `${((sbc / fcf) * 100).toFixed(1)}%`;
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
  const [divData, setDivData] = useState<CompanyDividendsResponse | null>(null);
  const [divLoading, setDivLoading] = useState<boolean>(false);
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
      const json = await fetchFndFundamentals(symbol, periodType, force);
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

  useEffect(() => {
    if (!symbol) return;
    let cancelled = false;
    setDivLoading(true);
    fetch(`/api/financials/dividends?symbol=${encodeURIComponent(symbol)}`)
      .then((res) => res.json())
      .then((json: CompanyDividendsResponse) => {
        if (!cancelled) setDivData(json);
      })
      .catch(() => {
        if (!cancelled) {
          setDivData({
            success: false,
            symbol,
            status: 'error',
            provider: 'yahoo',
            annual: [],
            events: [],
            error: 'Unable to load dividend history.',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setDivLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol]);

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
          {FUNDAMENTALS_CARD_IDS.map((cardId) =>
            !expandedChartId || expandedChartId === cardId ? (
              <FundamentalsChartCard
                key={cardId}
                cardId={cardId}
                periods={periods}
                periodType={periodType}
                symbol={symbol}
                isExpanded={expandedChartId === cardId}
                onToggleExpand={() => toggleExpand(cardId)}
              />
            ) : null
          )}
          {(!expandedChartId || expandedChartId === 'chart-fcf-sbc') && (
            <ExpandableChartCard
              id="chart-fcf-sbc"
              title="FCF VS SBC"
              isExpanded={expandedChartId === 'chart-fcf-sbc'}
              onToggleExpand={() => toggleExpand('chart-fcf-sbc')}
              legend={
                <>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: '#00ff00' }} /> Free Cash Flow
                  </span>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: '#ff9900' }} /> SBC
                  </span>
                </>
              }
            >
              <FcfVsSbcChart
                periods={periods}
                periodType={periodType}
                symbol={symbol}
                isExpanded={expandedChartId === 'chart-fcf-sbc'}
              />
            </ExpandableChartCard>
          )}
          {(!expandedChartId || expandedChartId === 'chart-capital-returns') && (
            <ExpandableChartCard
              id="chart-capital-returns"
              title="CAPITAL RETURNS"
              isExpanded={expandedChartId === 'chart-capital-returns'}
              onToggleExpand={() => toggleExpand('chart-capital-returns')}
              legend={
                <>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: '#3498db' }} /> Dividends Paid
                  </span>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: '#ff9900' }} /> Share Repurchases
                  </span>
                  {data?.dividendsStatus === 'empty' && (
                    <span className="text-zinc-400 font-mono">No dividends reported</span>
                  )}
                </>
              }
            >
              <CapitalReturnsChart
                periods={periods}
                periodType={periodType}
                symbol={symbol}
                isExpanded={expandedChartId === 'chart-capital-returns'}
                dividendsStatus={data?.dividendsStatus}
                repurchasesStatus={data?.repurchasesStatus}
              />
            </ExpandableChartCard>
          )}
          {periodType === 'annual' && (!expandedChartId || expandedChartId === 'chart-dividend-per-share') && (
            <ExpandableChartCard
              id="chart-dividend-per-share"
              title="DIVIDEND PER SHARE"
              isExpanded={expandedChartId === 'chart-dividend-per-share'}
              onToggleExpand={() => toggleExpand('chart-dividend-per-share')}
              legend={
                <>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: '#2ecc71' }} /> Annual DPS
                  </span>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: '#ff9900' }} /> YTD (partial)
                  </span>
                </>
              }
            >
              <DividendPerShareChart
                annual={divData?.annual || []}
                status={divLoading && !divData ? 'loading' : divData?.status || 'empty'}
                error={divData?.error}
                symbol={symbol}
              />
            </ExpandableChartCard>
          )}
          {periodType === 'annual' && (!expandedChartId || expandedChartId === 'chart-shares-outstanding') && (
            <ExpandableChartCard
              id="chart-shares-outstanding"
              title="DILUTED SHARES"
              isExpanded={expandedChartId === 'chart-shares-outstanding'}
              onToggleExpand={() => toggleExpand('chart-shares-outstanding')}
              legend={
                <>
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: '#38bdf8' }} /> Weighted average
                  </span>
                  {evaluateAnnualShareContinuity(periods, data?.splits || [], Boolean(data?.splitsVerified)).points.some((p) => p.yoyLabel !== 'n/a') && (
                    <span className="inline-flex items-center gap-1 text-zinc-300">
                      <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: '#ff9900' }} /> YoY change
                    </span>
                  )}
                </>
              }
            >
              <DilutedSharesChart
                periods={periods}
                symbol={symbol}
                splits={data?.splits}
                splitsVerified={data?.splitsVerified}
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
// FND CHART CARD — the single card renderer for the DES FUNDAMENTALS tab.
// Also rendered inline by QI (QiFundamentalsBlock) in compact read-only mode
// (readOnly: no EXPAND button, no glossary modal). Do not duplicate.
// ---------------------------------------------------------------------------
const LEGEND_SWATCH: Record<FundamentalsCardId, Array<{ color: string; label: string; line?: boolean }>> = {
  'chart-revenue-earnings': [
    { color: '#3498db', label: 'Revenue' },
    { color: '#2ecc71', label: 'Net Income' },
    { color: '#f1c40f', label: 'Diluted EPS', line: true },
  ],
  'chart-profitability': [
    { color: '#3498db', label: 'Gross Margin', line: true },
    { color: '#e67e22', label: 'Operating Margin', line: true },
    { color: '#2ecc71', label: 'Net Margin', line: true },
    { color: '#9b59b6', label: 'ROE', line: true },
  ],
  'chart-cash-flow': [
    { color: '#1abc9c', label: 'CFO' },
    { color: '#e74c3c', label: 'Capex' },
    { color: '#00ff00', label: 'Free Cash Flow' },
  ],
  'chart-financial-health': [
    { color: '#2ecc71', label: 'Cash & Equiv' },
    { color: '#e74c3c', label: 'Total Debt' },
    { color: '#3498db', label: 'Current Ratio', line: true },
  ],
};

export interface FundamentalsChartCardProps {
  cardId: FundamentalsCardId;
  periods: FundamentalsPeriodItem[];
  periodType: 'annual' | 'quarterly';
  symbol: string;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  /** Compact read-only mode for QI: no EXPAND button. */
  readOnly?: boolean;
  /** DOM id override so an inline copy does not duplicate the FND tab's card id. */
  domId?: string;
  className?: string;
}

export const FundamentalsChartCard: React.FC<FundamentalsChartCardProps> = ({
  cardId,
  periods,
  periodType,
  symbol,
  isExpanded = false,
  onToggleExpand,
  readOnly = false,
  domId,
  className,
}) => {
  const chartProps = { periods, periodType, symbol, isExpanded };
  return (
    <ExpandableChartCard
      id={domId || cardId}
      title={FUNDAMENTALS_CARD_TITLES[cardId]}
      isExpanded={isExpanded}
      onToggleExpand={onToggleExpand}
      readOnly={readOnly}
      className={className}
      legend={
        <>
          {LEGEND_SWATCH[cardId].map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1 text-zinc-300">
              <span
                className={item.line ? 'w-2 h-0.5' : 'w-2.5 h-2.5 rounded-xs'}
                style={{ backgroundColor: item.color }}
              />{' '}
              {item.label}
            </span>
          ))}
          {cardId === 'chart-profitability' && !readOnly && (
            <span className="inline-flex items-center gap-1 text-zinc-300">
              <span className="w-2 h-0.5" style={{ backgroundColor: '#06b6d4' }} /> ROIC
            </span>
          )}
        </>
      }
    >
      {cardId === 'chart-revenue-earnings' ? (
        <RevenueEarningsChart {...chartProps} />
      ) : cardId === 'chart-profitability' ? (
        <ProfitabilityChart {...chartProps} showRoic={!readOnly} />
      ) : cardId === 'chart-cash-flow' ? (
        <CashFlowChart {...chartProps} />
      ) : (
        <FinancialHealthChart {...chartProps} />
      )}
    </ExpandableChartCard>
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
  // Unique per instance: FND and QI (or several QI answers) can be mounted at once.
  const clipId = useSvgId('rev-eps-clip');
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
          <g clipPath={`url(#${clipId})`}>
            <defs>
              <clipPath id={clipId}>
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
  showRoic?: boolean;
}> = ({ periods, periodType, symbol, showRoic = false }) => {
  const { ref, width, height } = useContainerDimensions();
  // Unique per instance: FND and QI (or several QI answers) can be mounted at once.
  const clipId = useSvgId('prof-lines-clip');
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
    `${symbol}|${periodType}|${showRoic}|${periods.map((p) => `${p.periodEnd}:${p.grossMargin}:${p.operatingMargin}:${p.netMargin}:${p.roe}:${p.roic}`).join(',')}`,
    100,
    850
  );

  const allVals = periods
    .flatMap((p) =>
      showRoic
        ? [p.grossMargin, p.operatingMargin, p.netMargin, p.roe, p.roic]
        : [p.grossMargin, p.operatingMargin, p.netMargin, p.roe]
    )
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
  const roicPoints = showRoic ? getPoints((p) => p.roic) : null;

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
          <clipPath id={clipId}>
            <rect x={padding.left} y={0} width={Math.max(0, innerW * animProgress)} height={height} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          {grossPoints && <polyline fill="none" stroke="#3498db" strokeWidth="2" points={grossPoints} />}
          {opPoints && <polyline fill="none" stroke="#e67e22" strokeWidth="2" points={opPoints} />}
          {netPoints && <polyline fill="none" stroke="#2ecc71" strokeWidth="2" points={netPoints} />}
          {roePoints && <polyline fill="none" stroke="#9b59b6" strokeWidth="2" strokeDasharray="4 2" points={roePoints} />}
          {roicPoints && <polyline fill="none" stroke="#06b6d4" strokeWidth="2" strokeDasharray="6 3" points={roicPoints} />}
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
              {showRoic && p.roic !== null && (
                <circle
                  cx={x}
                  cy={getY(p.roic)!}
                  r={isCurrent ? 5.5 : 3.5}
                  fill="#06b6d4"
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
            ...(showRoic
              ? [{ color: '#06b6d4', name: 'ROIC', value: formatPercent(activePeriod.roic) }]
              : []),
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
  // Unique per instance: FND and QI (or several QI answers) can be mounted at once.
  const clipId = useSvgId('fh-ratio-clip');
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
          <g clipPath={`url(#${clipId})`}>
            <defs>
              <clipPath id={clipId}>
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

// ---------------------------------------------------------------------------
// SVG CHART 5 (FND-ONLY): FCF VS SBC
// ---------------------------------------------------------------------------
export const FcfVsSbcChart: React.FC<{
  periods: FundamentalsPeriodItem[];
  periodType: string;
  symbol: string;
  isExpanded: boolean;
}> = ({ periods, periodType, symbol }) => {
  const { ref, width, height } = useContainerDimensions();
  const padding = { top: 20, right: 24, bottom: 32, left: 75 };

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
    `${symbol}|${periodType}|sbc|${periods.map((p) => `${p.periodEnd}:${p.fcf}:${p.sbc}`).join(',')}`,
    250,
    850
  );

  const allVals = periods
    .flatMap((p) => [p.fcf, p.sbc])
    .filter((v): v is number => v !== null && v !== undefined && !Number.isNaN(v));
  const hasData = allVals.length > 0;
  const domain = computePaddedDomain(allVals, 1_000_000);

  const getY = (val: number | null) => {
    if (val === null || val === undefined || Number.isNaN(val)) return null;
    return padding.top + innerH - ((val - domain.min) / domain.range) * innerH;
  };

  const zeroY = getY(0)!;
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
    if (pinnedIdx === null) setActiveIdx(null);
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
      aria-label="Free Cash Flow vs Stock-Based Compensation Chart. Use arrow keys to navigate periods, Escape to unpin."
      onKeyDown={handleKeyDown}
      className="w-full h-full min-h-0 overflow-hidden relative outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900]/50"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className="w-full h-full select-none font-mono block"
      >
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

        {periods.map((p, idx) => {
          const isCurrent = currentHighlightIdx === idx;
          const xGroup = padding.left + idx * colWidth + (colWidth - barW * 2 - 4) / 2;
          const showLabel = shouldShowXLabel(idx, periods.length, innerW);

          let fcfBar = null;
          if (p.fcf !== null && p.fcf !== undefined && !Number.isNaN(p.fcf)) {
            const yTop = getY(p.fcf)!;
            const barH = Math.max(1, Math.abs(yTop - zeroY)) * animProgress;
            const barY = yTop < zeroY ? zeroY - barH : zeroY;
            fcfBar = (
              <rect
                x={xGroup}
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

          let sbcBar = null;
          if (p.sbc !== null && p.sbc !== undefined && !Number.isNaN(p.sbc)) {
            const yTop = getY(p.sbc)!;
            const barH = Math.max(1, Math.abs(yTop - zeroY)) * animProgress;
            const barY = yTop < zeroY ? zeroY - barH : zeroY;
            sbcBar = (
              <rect
                x={xGroup + barW + 4}
                y={barY}
                width={barW}
                height={barH}
                fill="#ff9900"
                opacity={currentHighlightIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
            );
          }

          return (
            <g key={p.periodEnd}>
              {fcfBar}
              {sbcBar}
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
          N/A (No FCF or SBC history available)
        </div>
      )}

      {activePeriod && (
        <ChartTooltipOverlay
          periodLabel={activePeriod.periodLabel}
          pinned={pinnedIdx !== null}
          x={mousePos.x}
          y={mousePos.y}
          containerWidth={width}
          containerHeight={height}
          series={[
            { color: '#00ff00', name: 'Free Cash Flow', value: formatCurrencyBillions(activePeriod.fcf) },
            { color: '#ff9900', name: 'SBC', value: formatCurrencyBillions(activePeriod.sbc) },
            { color: '#a1a1aa', name: 'SBC % of FCF', value: computeSbcPctOfFcf(activePeriod.fcf, activePeriod.sbc) },
          ]}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// SVG CHART 6 (FND-ONLY): CAPITAL RETURNS (DIVIDENDS PAID + SHARE REPURCHASES)
// ---------------------------------------------------------------------------
export const CapitalReturnsChart: React.FC<{
  periods: FundamentalsPeriodItem[];
  periodType: string;
  symbol: string;
  isExpanded: boolean;
  dividendsStatus?: 'ok' | 'empty' | 'error';
  repurchasesStatus?: 'ok' | 'empty' | 'error';
}> = ({
  periods,
  periodType,
  symbol,
  dividendsStatus,
  repurchasesStatus,
}) => {
  const { ref, width, height } = useContainerDimensions();
  const padding = { top: 20, right: 24, bottom: 32, left: 75 };

  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    setActiveIdx(null);
    setPinnedIdx(null);
  }, [periodType, symbol]);

  const bothError = dividendsStatus === 'error' && repurchasesStatus === 'error';
  const partialError =
    !bothError && (dividendsStatus === 'error' || repurchasesStatus === 'error');
  if (bothError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center text-center px-4 text-xs font-mono">
        <AlertCircle size={20} className="text-[#e74c3c] mb-1.5" />
        <span className="text-white font-bold uppercase mb-0.5">Capital Returns Data Error</span>
        <span className="text-zinc-400">
          Unable to retrieve dividends paid or share repurchases.
        </span>
      </div>
    );
  }

  const innerW = Math.max(10, width - padding.left - padding.right);
  const innerH = Math.max(10, height - padding.top - padding.bottom);
  const animProgress = useChartLoadAnimation(
    `${symbol}|${periodType}|cap|${periods.map((p) => `${p.periodEnd}:${p.dividendsPaid}:${p.shareRepurchases}`).join(',')}`,
    300,
    850
  );

  const displayValues = periods
    .flatMap((p) => [negateCashOutflow(p.dividendsPaid), negateCashOutflow(p.shareRepurchases)])
    .filter((v): v is number => v !== null && !Number.isNaN(v));
  const hasData = displayValues.length > 0;
  const domain = computePaddedDomain(displayValues, 1_000_000);

  const getY = (val: number | null) => {
    if (val === null || Number.isNaN(val)) return null;
    return padding.top + innerH - ((val - domain.min) / domain.range) * innerH;
  };

  const zeroY = getY(0)!;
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
    if (pinnedIdx === null) setActiveIdx(null);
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
      aria-label="Capital Returns Chart. Use arrow keys to navigate periods, Escape to unpin."
      onKeyDown={handleKeyDown}
      className="w-full h-full min-h-0 overflow-hidden relative outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900]/50"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className="w-full h-full select-none font-mono block"
      >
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

        {periods.map((p, idx) => {
          const isCurrent = currentHighlightIdx === idx;
          const xGroup = padding.left + idx * colWidth + (colWidth - barW * 2 - 4) / 2;
          const showLabel = shouldShowXLabel(idx, periods.length, innerW);

          const divDisplay = negateCashOutflow(p.dividendsPaid);
          let divBar = null;
          if (divDisplay !== null && dividendsStatus !== 'empty' && dividendsStatus !== 'error') {
            const yTop = getY(divDisplay)!;
            const barH = Math.max(1, Math.abs(yTop - zeroY)) * animProgress;
            const barY = yTop < zeroY ? zeroY - barH : zeroY;
            divBar = (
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

          const repDisplay = negateCashOutflow(p.shareRepurchases);
          let repBar = null;
          if (repDisplay !== null && repurchasesStatus !== 'empty' && repurchasesStatus !== 'error') {
            const yTop = getY(repDisplay)!;
            const barH = Math.max(1, Math.abs(yTop - zeroY)) * animProgress;
            const barY = yTop < zeroY ? zeroY - barH : zeroY;
            repBar = (
              <rect
                x={xGroup + barW + 4}
                y={barY}
                width={barW}
                height={barH}
                fill="#ff9900"
                opacity={currentHighlightIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
            );
          }

          return (
            <g key={p.periodEnd}>
              {divBar}
              {repBar}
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
          {dividendsStatus === 'empty'
            ? 'No dividends reported'
            : 'N/A (No capital returns history available)'}
        </div>
      )}

      {dividendsStatus === 'empty' && hasData && (
        <div className="absolute top-1.5 right-3 text-xs text-zinc-400 font-mono pointer-events-none">
          No dividends reported
        </div>
      )}

      {partialError && (
        <div className="absolute top-1.5 right-3 text-xs text-[#ff4444] font-mono pointer-events-none">
          {dividendsStatus === 'error'
            ? 'Dividends unavailable (error)'
            : 'Repurchases unavailable (error)'}
        </div>
      )}

      {activePeriod && (
        <ChartTooltipOverlay
          periodLabel={activePeriod.periodLabel}
          pinned={pinnedIdx !== null}
          x={mousePos.x}
          y={mousePos.y}
          containerWidth={width}
          containerHeight={height}
          series={[
            {
              color: '#3498db',
              name: 'Dividends Paid',
              value:
                dividendsStatus === 'error'
                  ? 'Unavailable (error)'
                  : dividendsStatus === 'empty'
                    ? 'No dividends reported'
                    : formatCapitalValue(activePeriod.dividendsPaid),
            },
            {
              color: '#ff9900',
              name: 'Share Repurchases',
              value:
                repurchasesStatus === 'error'
                  ? 'Unavailable (error)'
                  : repurchasesStatus === 'empty'
                    ? 'n/a'
                    : formatCapitalValue(activePeriod.shareRepurchases),
            },
          ]}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// SVG CHART 7 (FND-ONLY): DIVIDEND PER SHARE (YAHOO FINANCE, CALENDAR YEAR)
// ---------------------------------------------------------------------------
export const DividendPerShareChart: React.FC<{
  annual: DividendAnnualItem[];
  status: 'loading' | 'ok' | 'empty' | 'error';
  error?: string;
  symbol: string;
}> = ({ annual, status, error, symbol }) => {
  const { ref, width, height } = useContainerDimensions();
  const padding = { top: 34, right: 24, bottom: 32, left: 65 };

  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    setActiveIdx(null);
    setPinnedIdx(null);
  }, [symbol]);

  if (status === 'loading') {
    return (
      <div className="w-full h-full flex items-center justify-center text-xs text-zinc-400 font-mono">
        Loading dividend history...
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center text-center px-4 text-xs font-mono">
        <AlertCircle size={20} className="text-[#e74c3c] mb-1.5" />
        <span className="text-white font-bold uppercase mb-0.5">Dividend Data Unavailable</span>
        <span className="text-zinc-400">{error || 'Unable to load dividend history from Yahoo Finance.'}</span>
      </div>
    );
  }

  if (status === 'empty' || annual.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center text-xs text-zinc-400 font-mono">
        No dividends reported
      </div>
    );
  }

  const innerW = Math.max(10, width - padding.left - padding.right);
  const innerH = Math.max(10, height - padding.top - padding.bottom);
  const domain = computePaddedDomain(annual.map((a) => a.dps), 0.1);
  const getY = (val: number) => padding.top + innerH - ((val - domain.min) / domain.range) * innerH;
  const zeroY = getY(0);
  const n = annual.length;
  const colWidth = innerW / Math.max(1, n);
  const barW = Math.max(10, Math.min(36, colWidth - 14));

  const formatDps = (v: number) => (v === 0 ? '$0' : `$${v.toFixed(v < 0.1 ? 4 : 2)}`);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;
    setMousePos({ x: clientX, y: clientY });
    if (pinnedIdx === null) {
      const idx = Math.max(0, Math.min(n - 1, Math.floor((clientX - padding.left) / colWidth)));
      setActiveIdx(idx);
    }
  };

  const currentIdx = pinnedIdx !== null ? pinnedIdx : activeIdx;
  const activeItem = currentIdx !== null ? annual[currentIdx] : null;

  return (
    <div
      ref={ref}
      tabIndex={0}
      role="region"
      aria-label="Dividend Per Share Chart"
      className="w-full h-full min-h-0 overflow-hidden relative outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900]/50"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => { if (pinnedIdx === null) setActiveIdx(null); }}
        className="w-full h-full select-none font-mono block"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padding.top + innerH * (1 - ratio);
          const val = domain.min + domain.range * ratio;
          return (
            <g key={ratio}>
              <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="#1f1f1f" strokeDasharray="3 3" />
              <text x={padding.left - 8} y={y + 4} textAnchor="end" fill="#a1a1aa" fontSize="12">
                {formatDps(val)}
              </text>
            </g>
          );
        })}
        <line x1={padding.left} y1={zeroY} x2={width - padding.right} y2={zeroY} stroke="#a1a1aa" strokeWidth="1.25" />

        {annual.map((item, idx) => {
          const isCurrent = currentIdx === idx;
          const xCenter = padding.left + idx * colWidth + colWidth / 2;
          const barX = xCenter - barW / 2;
          const yTop = getY(item.dps);
          const barH = Math.max(item.dps > 0 ? 2 : 1, zeroY - yTop);
          const barColor = item.isSuspended ? '#ff4444' : item.isCurrentYear ? '#ff9900' : '#2ecc71';
          return (
            <g key={item.year}>
              <rect
                x={barX}
                y={zeroY - barH}
                width={barW}
                height={barH}
                fill={barColor}
                opacity={currentIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
              {shouldShowXLabel(idx, n, innerW) && (
                <text
                  x={xCenter}
                  y={height - 8}
                  textAnchor="middle"
                  fill={isCurrent ? '#ffffff' : '#a1a1aa'}
                  fontWeight={isCurrent ? 'bold' : 'normal'}
                  fontSize="12"
                >
                  {item.label}
                </text>
              )}
              <rect
                x={padding.left + idx * colWidth}
                y={padding.top}
                width={colWidth}
                height={innerH}
                fill="transparent"
                className="cursor-pointer"
                onClick={() => {
                  if (pinnedIdx === idx) setPinnedIdx(null);
                  else { setPinnedIdx(idx); setActiveIdx(idx); }
                }}
              />
            </g>
          );
        })}
      </svg>

      {activeItem && (
        <ChartTooltipOverlay
          periodLabel={activeItem.label}
          pinned={pinnedIdx !== null}
          x={mousePos.x}
          y={mousePos.y}
          containerWidth={width}
          containerHeight={height}
          series={[
            { color: '#2ecc71', name: 'Annual DPS', value: formatDps(activeItem.dps) },
            { color: '#ff9900', name: 'YoY Growth', value: activeItem.yoyLabel },
            { color: '#a1a1aa', name: 'Payments', value: String(activeItem.paymentCount) },
            { color: '#a1a1aa', name: 'Basis', value: 'Ex-date · incl. special' },
          ]}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// SVG CHART 8 (FND-ONLY, ANNUAL): DILUTED SHARES (WEIGHTED AVG)
// ---------------------------------------------------------------------------
function formatSharesCount(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return 'n/a';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(3)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1)}M`;
  return `${sign}${Math.round(abs).toLocaleString()}`;
}

export const DilutedSharesChart: React.FC<{
  periods: FundamentalsPeriodItem[];
  symbol: string;
  splits?: SplitEvent[];
  splitsVerified?: boolean;
}> = ({ periods, symbol, splits = [], splitsVerified = false }) => {
  const { ref, width, height } = useContainerDimensions();
  const padding = { top: 34, right: 24, bottom: 32, left: 65 };
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    setActiveIdx(null);
    setPinnedIdx(null);
  }, [symbol]);

  const continuity = evaluateAnnualShareContinuity(periods, splits, splitsVerified);
  const { points, omittedCount, cutoffNote } = continuity;

  if (points.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center text-xs text-zinc-400 font-mono">
        N/A (No annual diluted share-count history available)
      </div>
    );
  }

  const innerW = Math.max(10, width - padding.left - padding.right);
  const innerH = Math.max(10, height - padding.top - padding.bottom);
  const domain = computePaddedDomain(points.map((p) => p.diluted), 1);
  const getY = (val: number) => padding.top + innerH - ((val - domain.min) / domain.range) * innerH;
  const zeroY = getY(0);
  const n = points.length;
  const colWidth = innerW / Math.max(1, n);
  const barW = Math.max(10, Math.min(36, colWidth - 14));

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clientX = e.clientX - rect.left;
    const clientY = e.clientY - rect.top;
    setMousePos({ x: clientX, y: clientY });
    if (pinnedIdx === null) {
      const idx = Math.max(0, Math.min(n - 1, Math.floor((clientX - padding.left) / colWidth)));
      setActiveIdx(idx);
    }
  };

  const currentIdx = pinnedIdx !== null ? pinnedIdx : activeIdx;
  const activePoint = currentIdx !== null ? points[currentIdx] : null;

  return (
    <div
      ref={ref}
      tabIndex={0}
      role="region"
      aria-label="Diluted Weighted-Average Shares Chart"
      className="w-full h-full min-h-0 overflow-hidden relative outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900]/50"
    >
      {omittedCount > 0 && cutoffNote && (
        <div className="absolute top-0.5 left-2 right-2 z-10 text-xs text-[#a1a1aa] font-mono whitespace-nowrap pointer-events-none">
          {cutoffNote}
        </div>
      )}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => { if (pinnedIdx === null) setActiveIdx(null); }}
        className="w-full h-full select-none font-mono block"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padding.top + innerH * (1 - ratio);
          const val = domain.min + domain.range * ratio;
          return (
            <g key={ratio}>
              <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="#1f1f1f" strokeDasharray="3 3" />
              <text x={padding.left - 8} y={y + 4} textAnchor="end" fill="#a1a1aa" fontSize="12">
                {formatSharesCount(val)}
              </text>
            </g>
          );
        })}
        <line x1={padding.left} y1={zeroY} x2={width - padding.right} y2={zeroY} stroke="#a1a1aa" strokeWidth="1.25" />

        {points.map((pt, idx) => {
          const isCurrent = currentIdx === idx;
          const xCenter = padding.left + idx * colWidth + colWidth / 2;
          const barX = xCenter - barW / 2;
          const yTop = getY(pt.diluted);
          const barH = Math.max(2, zeroY - yTop);
          return (
            <g key={pt.period.periodEnd}>
              <rect
                x={barX}
                y={zeroY - barH}
                width={barW}
                height={barH}
                fill="#38bdf8"
                opacity={currentIdx !== null && !isCurrent ? 0.45 : 1}
                stroke={isCurrent ? '#ffffff' : undefined}
                strokeWidth={isCurrent ? 1.5 : 0}
                rx={1}
              />
              {pt.yoyLabel !== 'n/a' && (
                <text
                  x={xCenter}
                  y={Math.max(padding.top - 10, zeroY - barH - 6)}
                  textAnchor="middle"
                  fill="#ff9900"
                  fontSize="12"
                >
                  {pt.yoyLabel}
                </text>
              )}
              {shouldShowXLabel(idx, n, innerW) && (
                <text
                  x={xCenter}
                  y={height - 8}
                  textAnchor="middle"
                  fill={isCurrent ? '#ffffff' : '#a1a1aa'}
                  fontWeight={isCurrent ? 'bold' : 'normal'}
                  fontSize="12"
                >
                  {pt.period.periodLabel}
                </text>
              )}
              <rect
                x={padding.left + idx * colWidth}
                y={padding.top}
                width={colWidth}
                height={innerH}
                fill="transparent"
                className="cursor-pointer"
                onClick={() => {
                  if (pinnedIdx === idx) setPinnedIdx(null);
                  else { setPinnedIdx(idx); setActiveIdx(idx); }
                }}
              />
            </g>
          );
        })}
      </svg>

      {activePoint && (
        <ChartTooltipOverlay
          periodLabel={activePoint.period.periodLabel}
          pinned={pinnedIdx !== null}
          x={mousePos.x}
          y={mousePos.y}
          containerWidth={width}
          containerHeight={height}
          series={[
            { color: '#38bdf8', name: 'Diluted Shares', value: formatSharesCount(activePoint.diluted) },
            { color: '#ff9900', name: 'YoY Change', value: activePoint.yoyLabel },
            {
              color: '#a1a1aa',
              name: 'Diluted − Basic',
              value: activePoint.spread !== null ? formatSharesCount(activePoint.spread) : 'n/a',
            },
          ]}
        />
      )}
    </div>
  );
};

export default FundamentalsPanel;
