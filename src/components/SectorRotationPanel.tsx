import React, { useCallback, useMemo, useState } from 'react';
import { Skeleton } from './Skeleton';
import StatStrip from './StatStrip';
import DeltaCell from './DeltaCell';
import SortableTh from './SortableTh';
import InfoTip from './InfoTip';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpDown,
  Building2,
  ExternalLink,
  Info,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import type {
  InstitutionalPositionChangeRow,
  SectorId,
  SectorInsiderSentimentStatus,
  SectorInstitutionalTrend,
  SectorPerformancePeriod,
  SectorPriceHistoryPoint,
  SectorRotationItem,
  SectorRotationResponse,
  SectorRotationStatus,
} from '../types';
import {
  formatCompactShares,
  formatCompactUsd,
  formatIsoDateShort,
  formatQuarterLabel,
  formatQuarterShort,
  formatSignedPercent,
} from '../utils/institutionalActivity';

interface SectorRotationPanelProps {
  data: SectorRotationResponse | null;
  loading: boolean;
  error: string | null;
  windowDays: number;
  onWindowDaysChange: (days: number) => void;
  selectedPeriod?: SectorPerformancePeriod;
  onSelectedPeriodChange?: (period: SectorPerformancePeriod) => void;
  selectedSectorId?: string | null;
  onSelectedSectorIdChange?: (id: string | null) => void;
  onRefresh: () => void;
  onInspectSecurity: (security: { ticker?: string | null; cusip?: string; issuerName?: string }) => void;
  onInspectInvestor: (cik: string) => void;
  onSelectEtfTicker?: (ticker: string) => void;
}

type TableSortField =
  | 'name'
  | 'etfTicker'
  | 'latestPrice'
  | '1W'
  | '1M'
  | '3M'
  | '6M'
  | 'relativeStrength'
  | 'institutionalTrend'
  | 'insiderSentiment'
  | 'rotationStatus';

type DetailActivityTab = 'INCREASES' | 'DECREASES' | 'NEW' | 'EXITS' | 'HOLDINGS';

const PERIODS: SectorPerformancePeriod[] = ['1W', '1M', '3M', '6M'];
const INSIDER_WINDOWS = [30, 90, 180] as const;

function getSafeExternalUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return null;
}

function formatPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `$${val.toFixed(2)}`;
}

function formatReturnCell(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

function getReturnColorClass(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'text-zinc-300';
  if (val > 0.005) return 'text-[#00ff00]';
  if (val < -0.005) return 'text-[#ff4444]';
  return 'text-zinc-300';
}

function getRotationBadgeMeta(status: SectorRotationStatus): { label: string; cls: string; rank: number } {
  switch (status) {
    case 'LEADING':
      return {
        label: 'LEADING',
        cls: 'text-[#00ff00] border-[#00ff00]/45 bg-[#00ff00]/10',
        rank: 4,
      };
    case 'IMPROVING':
      return {
        label: 'IMPROVING',
        cls: 'text-[#3498db] border-[#3498db]/45 bg-[#3498db]/10',
        rank: 3,
      };
    case 'WEAKENING':
      return {
        label: 'WEAKENING',
        cls: 'text-amber-400 border-amber-500/45 bg-amber-950/35',
        rank: 2,
      };
    case 'LAGGING':
      return {
        label: 'LAGGING',
        cls: 'text-[#ff4444] border-[#ff4444]/45 bg-[#ff4444]/10',
        rank: 1,
      };
    case 'INSUFFICIENT_DATA':
    default:
      return {
        label: 'N/A',
        cls: 'text-zinc-300 border-zinc-800 bg-zinc-950',
        rank: 0,
      };
  }
}

function getInstitutionalBadgeMeta(trend: SectorInstitutionalTrend): { label: string; cls: string; rank: number } {
  switch (trend) {
    case 'ACCUMULATING':
      return {
        label: 'ACCUMULATING',
        cls: 'text-emerald-400 border-emerald-500/40 bg-emerald-950/35',
        rank: 3,
      };
    case 'NEUTRAL':
      return {
        label: 'NEUTRAL',
        cls: 'text-zinc-300 border-zinc-700 bg-zinc-900/50',
        rank: 2,
      };
    case 'DISTRIBUTING':
      return {
        label: 'DISTRIBUTING',
        cls: 'text-amber-400 border-amber-500/40 bg-amber-950/35',
        rank: 1,
      };
    case 'INSUFFICIENT_DATA':
    default:
      return {
        label: 'UNAVAILABLE',
        cls: 'text-zinc-300 border-zinc-800 bg-zinc-950',
        rank: 0,
      };
  }
}

function getInsiderBadgeMeta(sentiment: SectorInsiderSentimentStatus): { label: string; cls: string; rank: number } {
  switch (sentiment) {
    case 'NET_BUYING':
      return {
        label: 'NET BUYING',
        cls: 'text-[#00ff00] border-[#00ff00]/40 bg-[#00ff00]/10',
        rank: 3,
      };
    case 'BALANCED':
      return {
        label: 'BALANCED',
        cls: 'text-[#3498db] border-[#3498db]/40 bg-[#3498db]/10',
        rank: 2,
      };
    case 'NET_SELLING':
      return {
        label: 'NET SELLING',
        cls: 'text-[#ff4444] border-[#ff4444]/40 bg-[#ff4444]/10',
        rank: 1,
      };
    case 'UNAVAILABLE':
    default:
      return {
        label: 'UNAVAILABLE',
        cls: 'text-zinc-300 border-zinc-800 bg-zinc-950',
        rank: 0,
      };
  }
}

interface NormalizedSeriesPoint {
  date: string;
  sectorPct: number;
  spyPct: number | null;
  sectorClose: number;
  spyClose: number | null;
}

function buildNormalizedComparisonSeries(
  sectorBars: SectorPriceHistoryPoint[],
  spyBars: SectorPriceHistoryPoint[],
  startDate: string | null
): NormalizedSeriesPoint[] {
  if (!sectorBars.length || !startDate) return [];
  const filteredSector = sectorBars.filter((b) => b.date >= startDate);
  if (filteredSector.length < 2) return [];

  const spyMap = new Map<string, number>();
  for (const b of spyBars) {
    spyMap.set(b.date, b.close);
  }

  const baseSector = filteredSector[0].close;
  if (!Number.isFinite(baseSector) || baseSector <= 0) return [];

  // Find anchor SPY close on or closest before first sector bar date
  let baseSpy: number | null = spyMap.get(filteredSector[0].date) ?? null;
  if (baseSpy === null) {
    for (let i = spyBars.length - 1; i >= 0; i--) {
      if (spyBars[i].date <= filteredSector[0].date) {
        baseSpy = spyBars[i].close;
        break;
      }
    }
  }

  return filteredSector.map((bar) => {
    const spyClose = spyMap.get(bar.date) ?? null;
    const sectorPct = ((bar.close - baseSector) / baseSector) * 100;
    const spyPct =
      spyClose !== null && baseSpy !== null && baseSpy > 0
        ? ((spyClose - baseSpy) / baseSpy) * 100
        : null;
    return {
      date: bar.date,
      sectorPct,
      spyPct,
      sectorClose: bar.close,
      spyClose,
    };
  });
}

const SectorComparisonChart: React.FC<{
  sectorTicker: string;
  sectorBars: SectorPriceHistoryPoint[];
  spyBars: SectorPriceHistoryPoint[];
  startDate: string | null;
  period: SectorPerformancePeriod;
}> = ({ sectorTicker, sectorBars, spyBars, startDate, period }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const series = useMemo(
    () => buildNormalizedComparisonSeries(sectorBars, spyBars, startDate),
    [sectorBars, spyBars, startDate]
  );

  if (series.length < 2) {
    return (
      <div className="h-[220px] flex items-center justify-center bg-[#060606] border border-[#3a3a3a] rounded text-zinc-300 text-xs">
        Insufficient historical daily bars for {sectorTicker} vs SPY ({period}).
      </div>
    );
  }

  const width = 620;
  const height = 210;
  const padLeft = 46;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  let minVal = 0;
  let maxVal = 0;
  for (const pt of series) {
    if (pt.sectorPct < minVal) minVal = pt.sectorPct;
    if (pt.sectorPct > maxVal) maxVal = pt.sectorPct;
    if (pt.spyPct !== null) {
      if (pt.spyPct < minVal) minVal = pt.spyPct;
      if (pt.spyPct > maxVal) maxVal = pt.spyPct;
    }
  }
  const range = Math.max(1, maxVal - minVal);
  const yMin = minVal - range * 0.12;
  const yMax = maxVal + range * 0.12;

  const xFor = (idx: number) =>
    padLeft + (idx / Math.max(1, series.length - 1)) * plotW;
  const yFor = (val: number) =>
    padTop + ((yMax - val) / Math.max(0.0001, yMax - yMin)) * plotH;

  const sectorPath = series
    .map((pt, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(pt.sectorPct).toFixed(1)}`)
    .join(' ');

  const spyPath = series
    .filter((pt) => pt.spyPct !== null)
    .map((pt, idx) => {
      const origIdx = series.indexOf(pt);
      return `${idx === 0 ? 'M' : 'L'}${xFor(origIdx).toFixed(1)},${yFor(pt.spyPct!).toFixed(1)}`;
    })
    .join(' ');

  const zeroY = yFor(0);
  const midIdx = Math.floor(series.length / 2);
  const activePoint = hoverIdx !== null && series[hoverIdx] ? series[hoverIdx] : series[series.length - 1];
  const activeSpread =
    activePoint.spyPct !== null ? activePoint.sectorPct - activePoint.spyPct : null;

  const yTicks = [yMax, (yMax + yMin) / 2, yMin];

  return (
    <div className="bg-[#060606] border border-[#3a3a3a] rounded p-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-bold text-[#ff9900]">
            <span className="w-2.5 h-0.5 bg-[#ff9900] inline-block" />
            {sectorTicker}: {formatReturnCell(activePoint.sectorPct)}
          </span>
          <span className="inline-flex items-center gap-1.5 font-bold text-[#3498db]">
            <span className="w-2.5 h-0.5 bg-[#3498db] inline-block" />
            SPY: {formatReturnCell(activePoint.spyPct)}
          </span>
          {activeSpread !== null && (
            <span className={`font-bold tabular-nums ${getReturnColorClass(activeSpread)}`}>
              RS: {formatReturnCell(activeSpread)}
            </span>
          )}
        </div>
        <span className="text-zinc-300 tabular-nums">
          NORMALIZED (%)
        </span>
      </div>

      <svg
        role="img"
        aria-label={`${sectorTicker} ${formatReturnCell(activePoint.sectorPct)} vs SPY ${formatReturnCell(activePoint.spyPct)} over ${period}, relative strength ${formatReturnCell(activePoint.sectorPct - activePoint.spyPct)}`}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[185px] select-none overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0) return;
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const norm = Math.max(0, Math.min(1, (relX - padLeft) / plotW));
          const idx = Math.round(norm * (series.length - 1));
          setHoverIdx(idx);
        }}
      >
        {/* Horizontal grid lines */}
        {yTicks.map((tick, idx) => {
          const y = yFor(tick);
          return (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#1c1c1c"
                strokeWidth="1"
              />
              <text
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                fill="#a1a1aa"
                fontSize="12"
                fontFamily="monospace"
              >
                {tick > 0 ? `+${tick.toFixed(1)}%` : `${tick.toFixed(1)}%`}
              </text>
            </g>
          );
        })}

        {/* Zero baseline */}
        {zeroY >= padTop && zeroY <= height - padBottom && (
          <line
            x1={padLeft}
            y1={zeroY}
            x2={width - padRight}
            y2={zeroY}
            stroke="#3f3f46"
            strokeDasharray="3 3"
            strokeWidth="1"
          />
        )}

        {/* SPY Benchmark Line */}
        {spyPath && (
          <path d={spyPath} fill="none" stroke="#3498db" strokeWidth="1.6" strokeOpacity="0.9" />
        )}

        {/* Sector ETF Line */}
        <path d={sectorPath} fill="none" stroke="#ff9900" strokeWidth="2.1" />

        {/* Hover crosshair */}
        {hoverIdx !== null && series[hoverIdx] && (
          <g>
            <line
              x1={xFor(hoverIdx)}
              y1={padTop}
              x2={xFor(hoverIdx)}
              y2={height - padBottom}
              stroke="#52525b"
              strokeDasharray="2 2"
              strokeWidth="1"
            />
            <circle
              cx={xFor(hoverIdx)}
              cy={yFor(series[hoverIdx].sectorPct)}
              r="3.2"
              fill="#ff9900"
              stroke="#000"
              strokeWidth="1"
            />
            {series[hoverIdx].spyPct !== null && (
              <circle
                cx={xFor(hoverIdx)}
                cy={yFor(series[hoverIdx].spyPct!)}
                r="2.8"
                fill="#3498db"
                stroke="#000"
                strokeWidth="1"
              />
            )}
          </g>
        )}

        {/* X axis date labels */}
        <text x={padLeft} y={height - 6} textAnchor="start" fill="#a1a1aa" fontSize="12" fontFamily="monospace">
          {series[0].date}
        </text>
        <text
          x={xFor(midIdx)}
          y={height - 6}
          textAnchor="middle"
          fill="#a1a1aa"
          fontSize="12"
          fontFamily="monospace"
        >
          {series[midIdx].date}
        </text>
        <text
          x={width - padRight}
          y={height - 6}
          textAnchor="end"
          fill="#a1a1aa"
          fontSize="12"
          fontFamily="monospace"
        >
          {series[series.length - 1].date}
        </text>
      </svg>
    </div>
  );
};

export default function SectorRotationPanel({
  data,
  loading,
  error,
  windowDays,
  onWindowDaysChange,
  selectedPeriod: controlledPeriod,
  onSelectedPeriodChange,
  selectedSectorId: controlledSectorId,
  onSelectedSectorIdChange,
  onRefresh,
  onInspectSecurity,
  onInspectInvestor,
  onSelectEtfTicker,
}: SectorRotationPanelProps) {
  const [internalPeriod, setInternalPeriod] = useState<SectorPerformancePeriod>('3M');
  const selectedPeriod = controlledPeriod ?? internalPeriod;
  const setSelectedPeriod = useCallback(
    (p: SectorPerformancePeriod) => {
      if (onSelectedPeriodChange) {
        onSelectedPeriodChange(p);
      } else {
        setInternalPeriod(p);
      }
    },
    [onSelectedPeriodChange]
  );
  const [sortField, setSortField] = useState<TableSortField>('relativeStrength');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [internalSectorId, setInternalSectorId] = useState<SectorId | null>(null);
  const selectedSectorId = (controlledSectorId !== undefined ? controlledSectorId : internalSectorId) as SectorId | null;
  const setSelectedSectorId = useCallback(
    (id: SectorId | null) => {
      if (onSelectedSectorIdChange) {
        onSelectedSectorIdChange(id);
      } else {
        setInternalSectorId(id);
      }
    },
    [onSelectedSectorIdChange]
  );
  const [detailActivityTab, setDetailActivityTab] = useState<DetailActivityTab>('INCREASES');
  const [detailSort, setDetailSort] = useState<{
    key: 'manager' | 'security' | 'change' | 'value';
    dir: 'asc' | 'desc';
  }>({ key: 'value', dir: 'desc' });
  const handleDetailSort = useCallback(
    (key: 'manager' | 'security' | 'change' | 'value') => {
      setDetailSort((prev) =>
        prev.key === key
          ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
          : { key, dir: key === 'manager' || key === 'security' ? 'asc' : 'desc' }
      );
    },
    []
  );

  const handleSortClick = (field: TableSortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir(field === 'name' || field === 'etfTicker' ? 'asc' : 'desc');
    }
  };

  const sortedSectors = useMemo(() => {
    if (!data?.sectors) return [];
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...data.sectors].sort((a, b) => {
      switch (sortField) {
        case 'name':
          return a.name.localeCompare(b.name) * dir;
        case 'etfTicker':
          return a.etfTicker.localeCompare(b.etfTicker) * dir;
        case 'latestPrice':
          return ((a.market.latestPrice ?? -Infinity) - (b.market.latestPrice ?? -Infinity)) * dir;
        case '1W':
        case '1M':
        case '3M':
        case '6M':
          return (
            ((a.market.returns[sortField].returnPct ?? -Infinity) -
              (b.market.returns[sortField].returnPct ?? -Infinity)) *
            dir
          );
        case 'institutionalTrend': {
          const rankDiff =
            (getInstitutionalBadgeMeta(a.institutional.trend).rank -
              getInstitutionalBadgeMeta(b.institutional.trend).rank) *
            dir;
          if (rankDiff !== 0) return rankDiff;
          return ((a.institutional.netPercentChange ?? -Infinity) - (b.institutional.netPercentChange ?? -Infinity)) * dir;
        }
        case 'insiderSentiment': {
          const rankDiff =
            (getInsiderBadgeMeta(a.insider.sentiment).rank -
              getInsiderBadgeMeta(b.insider.sentiment).rank) *
            dir;
          if (rankDiff !== 0) return rankDiff;
          return ((a.insider.buySellRatio ?? -Infinity) - (b.insider.buySellRatio ?? -Infinity)) * dir;
        }
        case 'rotationStatus': {
          const rankDiff =
            (getRotationBadgeMeta(a.market.rotationStatus[selectedPeriod]).rank -
              getRotationBadgeMeta(b.market.rotationStatus[selectedPeriod]).rank) *
            dir;
          if (rankDiff !== 0) return rankDiff;
          return (
            ((a.market.relativeStrength[selectedPeriod] ?? -Infinity) -
              (b.market.relativeStrength[selectedPeriod] ?? -Infinity)) *
            dir
          );
        }
        case 'relativeStrength':
        default:
          return (
            ((a.market.relativeStrength[selectedPeriod] ?? -Infinity) -
              (b.market.relativeStrength[selectedPeriod] ?? -Infinity)) *
            dir
          );
      }
    });
  }, [data, sortField, sortDir, selectedPeriod]);

  const selectedSector: SectorRotationItem | null = useMemo(() => {
    if (!selectedSectorId || !data?.sectors) return null;
    return data.sectors.find((s) => s.id === selectedSectorId) || null;
  }, [selectedSectorId, data]);

  const activeOverview = data?.overviewByPeriod?.[selectedPeriod] || null;

  const openSectorDetail = (id: SectorId) => {
    setSelectedSectorId(id);
    setDetailActivityTab('INCREASES');
  };

  if (loading && !data) {
    return (
      <div className="flex-1 min-h-0 bg-black border border-[#3a3a3a] rounded p-4 space-y-4 overflow-hidden" aria-busy="true" aria-label="Loading sector rotation">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="bg-[#050505] border border-zinc-800 rounded p-3 space-y-2">
              <div className="flex items-center justify-between">
                <Skeleton className="h-3.5 w-16 bg-zinc-800/70" />
                <Skeleton className="h-3.5 w-12" />
              </div>
              <Skeleton className="h-3 w-28 bg-zinc-800/50" />
            </div>
          ))}
        </div>
        <div className="space-y-2 pt-2 border-t border-zinc-800/80">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="grid grid-cols-5 gap-3 py-1.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-16 ml-auto" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center bg-black border border-[#3a3a3a] rounded p-6">
        <div className="max-w-lg w-full bg-[#0a0a0a] border border-red-900/50 rounded p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-[#ff4444] font-bold text-xs uppercase">
            <AlertCircle size={14} />
            <span>SECTOR ROTATION DATA UNAVAILABLE</span>
          </div>
          <p className="text-zinc-300 text-xs leading-relaxed">{error}</p>
          <button
            type="button"
            onClick={onRefresh}
            className="px-3 py-1 bg-[#ff9900] hover:bg-amber-500 text-black font-extrabold text-xs uppercase rounded cursor-pointer"
          >
            RETRY
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const benchmarkReturn = data.benchmark.returns[selectedPeriod]?.returnPct ?? null;

  // =========================================================================
  // SECTOR DETAIL VIEW
  // =========================================================================
  if (selectedSector) {
    const rotMeta = getRotationBadgeMeta(selectedSector.market.rotationStatus[selectedPeriod]);
    const instMeta = getInstitutionalBadgeMeta(selectedSector.institutional.trend);
    const insMeta = getInsiderBadgeMeta(selectedSector.insider.sentiment);
    const activePeriodPoint = selectedSector.market.returns[selectedPeriod];
    const activeChangesRows: InstitutionalPositionChangeRow[] =
      detailActivityTab === 'INCREASES'
        ? selectedSector.institutional.largestIncreases
        : detailActivityTab === 'DECREASES'
        ? selectedSector.institutional.largestDecreases
        : detailActivityTab === 'NEW'
        ? selectedSector.institutional.recentNewPositions
        : detailActivityTab === 'EXITS'
        ? selectedSector.institutional.recentExits
        : [];

    const insiderBuyPct =
      selectedSector.insider.buySellRatio !== null
        ? Math.max(0, Math.min(100, selectedSector.insider.buySellRatio * 100))
        : null;

    const prevQShort = formatQuarterShort(data.institutionalMeta.previousPeriod || '');
    const currQShort = formatQuarterShort(data.institutionalMeta.reportingPeriod || '');
    const quarterTransition = (() => {
      const [pq, py] = prevQShort.split(' ');
      const [cq, cy] = currQShort.split(' ');
      if (pq && py && cq && cy && py === cy) return `${pq}→${cq}`;
      return `${prevQShort}→${currQShort}`;
    })();

    const asOfDate = data.benchmark.latestDate;
    const displayedInsiderUntil =
      selectedSector.insider.until && asOfDate && selectedSector.insider.until > asOfDate
        ? asOfDate
        : selectedSector.insider.until;

    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden space-y-2.5">
        {/* Fixed Detail Toolbar */}
        <div className="bg-black border border-[#3a3a3a] rounded px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 select-none">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-zinc-300 font-bold uppercase">RETURN</span>
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setSelectedPeriod(p)}
                className={`px-2 py-0.5 rounded text-xs font-extrabold border transition-colors cursor-pointer ${
                  selectedPeriod === p
                    ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                    : 'bg-[#0a0a0a] border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <span
            className="text-xs text-zinc-400 font-bold uppercase tabular-nums ml-auto"
            title={`${formatQuarterLabel(data.institutionalMeta.previousPeriod || '')} → ${formatQuarterLabel(data.institutionalMeta.reportingPeriod || '')} · Insider window ${selectedSector.insider.since || '—'} → ${displayedInsiderUntil || '—'} · ${data.institutionalMeta.managersAnalyzed} cohort managers`}
          >
            {quarterTransition} · INSIDER {windowDays}D · {data.institutionalMeta.managersAnalyzed} MGRS
          </span>
        </div>

        {/* Scrolling Detail Content */}
        <div className="flex-1 min-h-0 overflow-y-auto scrollbar-none pr-1 space-y-3">

        {/* Row 1: Historical ETF vs SPY Chart + Multi-Period Performance Table */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <div>
            <SectorComparisonChart
              sectorTicker={selectedSector.etfTicker}
              sectorBars={selectedSector.market.history}
              spyBars={data.benchmark.history}
              startDate={activePeriodPoint?.startDate || null}
              period={selectedPeriod}
            />
          </div>

          <div className="bg-black border border-[#3a3a3a] rounded p-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                  RELATIVE PERFORMANCE VS SPY
                </span>
                <span className="text-xs text-zinc-300 uppercase">DAILY CLOSING PRICES</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#3a3a3a] text-xs text-zinc-300 uppercase">
                      <th className="py-1.5 pr-2">PERIOD</th>
                      <th className="py-1.5 px-2 text-right">{selectedSector.etfTicker}</th>
                      <th className="py-1.5 px-2 text-right">SPY</th>
                      <th className="py-1.5 px-2 text-right">REL STR</th>
                      <th className="py-1.5 px-2 text-right">RANK</th>
                      <th className="py-1.5 pl-2 text-right">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#151515]">
                    {PERIODS.map((p) => {
                      const secR = selectedSector.market.returns[p].returnPct;
                      const spyR = data.benchmark.returns[p].returnPct;
                      const rs = selectedSector.market.relativeStrength[p];
                      const rank = selectedSector.market.relativeStrengthRank[p];
                      const pStatus = getRotationBadgeMeta(selectedSector.market.rotationStatus[p]);
                      const isSel = p === selectedPeriod;
                      return (
                        <tr
                          key={p}
                          onClick={() => setSelectedPeriod(p)}
                          className={`cursor-pointer transition-colors ${
                            isSel ? 'bg-[#ff9900]/10' : 'hover:bg-[#0d0d0d]'
                          }`}
                        >
                          <td className="py-2 pr-2 font-bold text-zinc-200">{p}</td>
                          <td className={`py-2 px-2 text-right font-bold ${getReturnColorClass(secR)}`}>
                            {formatReturnCell(secR)}
                          </td>
                          <td className={`py-2 px-2 text-right ${getReturnColorClass(spyR)}`}>
                            {formatReturnCell(spyR)}
                          </td>
                          <td className={`py-2 px-2 text-right font-bold ${getReturnColorClass(rs)}`}>
                            {formatReturnCell(rs)}
                          </td>
                          <td className="py-2 px-2 text-right text-zinc-100 font-bold tabular-nums">
                            {rank !== null ? `#${rank}` : '—'}
                          </td>
                          <td className="py-2 pl-2 text-right">
                            <span className={`px-1.5 py-0.5 rounded border text-xs font-bold ${pStatus.cls}`}>
                              {pStatus.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        </div>

        {/* Row 2: Institutional Positioning (13F) & Insider Activity (Form 4) — Strictly Separated */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Institutional 13F Panel */}
          <div className="bg-black border border-[#3a3a3a] rounded p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 border-b border-[#2e2e2e] pb-2">
              <div className="flex items-center gap-1.5 text-[#3498db] text-xs font-bold uppercase tracking-wider">
                <Building2 size={12} />
                <span>13F POSITIONING</span>
                <InfoTip
                  label="13F Positioning Disclaimer"
                  text="DELAYED QUARTERLY 13F FILINGS • NOT REAL-TIME FLOWS"
                />
              </div>
              <span className={`px-2 py-0.5 rounded border text-xs font-extrabold shrink-0 ${instMeta.cls}`}>
                {instMeta.label}
              </span>
            </div>

            {!selectedSector.institutional.available ? (
              <div className="py-2 text-xs text-zinc-300">
                {data.institutionalMeta.error ||
                  'Institutional Form 13F positioning data is currently unavailable.'}
              </div>
            ) : selectedSector.institutional.classifiedSecuritiesCount === 0 ? (
              <div className="py-2 text-xs text-zinc-300">
                No classified securities in the current comparable 13F manager cohort mapped to {selectedSector.name}.
              </div>
            ) : (
              <StatStrip
                items={[
                  {
                    label: 'Q/Q MOVERS',
                    value: (
                      <span>
                        <span className="text-[#00ff00]">↑{selectedSector.institutional.managersIncreasing}</span>
                        <span className="text-zinc-400 mx-0.5">/</span>
                        <span className="text-[#ff4444]">↓{selectedSector.institutional.managersDecreasing}</span>
                      </span>
                    ),
                    title: `${selectedSector.institutional.activeManagersCount} active of ${selectedSector.institutional.comparableManagersTotal} cohort (Q/Q movers includes exited managers with 0 current shares)`,
                  },
                  {
                    label: 'NET SHARES',
                    value: formatCompactShares(selectedSector.institutional.netShareChange, true),
                    delta: (
                      <span className="text-zinc-300">
                        ({formatSignedPercent(selectedSector.institutional.netPercentChange)})
                      </span>
                    ),
                    tone:
                      selectedSector.institutional.netShareChange > 0
                        ? 'positive'
                        : selectedSector.institutional.netShareChange < 0
                        ? 'negative'
                        : 'neutral',
                  },
                  {
                    label: 'VALUE',
                    value: formatCompactUsd(selectedSector.institutional.aggregateValueUsd),
                    title: `${selectedSector.institutional.classifiedSecuritiesCount} classified securities`,
                  },
                  {
                    label: 'NEW',
                    value: selectedSector.institutional.newPositions,
                    tone: 'positive',
                    onClick: () => setDetailActivityTab('NEW'),
                    title: 'Filter 13F activity to new positions',
                  },
                  {
                    label: 'EXITED',
                    value: selectedSector.institutional.exitedPositions,
                    tone: 'negative',
                    onClick: () => setDetailActivityTab('EXITS'),
                    title: 'Filter 13F activity to exited positions',
                  },
                ]}
              />
            )}
          </div>

          {/* Insider Form 4 Panel (Strictly Separate) */}
          <div className="bg-black border border-[#3a3a3a] rounded p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 border-b border-[#2e2e2e] pb-2">
              <div className="flex items-center gap-1.5 text-emerald-400 text-xs font-bold uppercase tracking-wider">
                <Users size={12} />
                <span>INSIDER (FORM 4)</span>
                <InfoTip
                  label="Insider Form 4 Disclaimer"
                  text={`SEPARATE FROM 13F • ${
                    selectedSector.insider.unavailableReason ||
                    `Aggregated from 3spread Form 4 filings across ${selectedSector.insider.sicCodesWithActivity}/${selectedSector.insider.sicCodesQueried.length} representative SIC codes (${selectedSector.insider.sicCodesQueried.join(', ')})`
                  } • ${selectedSector.insider.sicCodesWithActivity}/${selectedSector.insider.sicCodesQueried.length} SICs active`}
                />
              </div>
              <span className={`px-2 py-0.5 rounded border text-xs font-extrabold shrink-0 ${insMeta.cls}`}>
                {insMeta.label}
              </span>
            </div>

            {!selectedSector.insider.available ? (
              <div className="py-2 text-xs text-zinc-300 leading-relaxed">
                {selectedSector.insider.unavailableReason ||
                  'No qualifying Form 4 open-market insider transactions available for this sector.'}
              </div>
            ) : (
              <div className="space-y-2">
                <StatStrip
                  items={[
                    {
                      label: 'BUYING',
                      value: formatCompactUsd(selectedSector.insider.buysDollars),
                      delta: <span className="text-zinc-300">({selectedSector.insider.buysCount ?? 0} tx)</span>,
                      tone: 'positive',
                    },
                    {
                      label: 'SELLING',
                      value: formatCompactUsd(selectedSector.insider.sellsDollars),
                      delta: <span className="text-zinc-300">({selectedSector.insider.sellsCount ?? 0} tx)</span>,
                      tone: 'negative',
                    },
                    {
                      label: 'BUY SHARE',
                      value: insiderBuyPct !== null ? `${insiderBuyPct.toFixed(1)}%` : '—',
                      title: `${selectedSector.insider.sicCodesWithActivity}/${selectedSector.insider.sicCodesQueried.length} SICs active`,
                    },
                  ]}
                />

                {insiderBuyPct !== null && (
                  <div
                    role="img"
                    aria-label={`${insiderBuyPct.toFixed(1)}% of insider dollar volume was buying`}
                    className="h-1.5 w-full rounded bg-[#ff4444]/35 overflow-hidden flex"
                  >
                    <div
                      className="h-full bg-[#00ff00]"
                      style={{ width: `${insiderBuyPct.toFixed(1)}%` }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Row 3: Sector Institutional Activity Drill-Down */}
        <div className="bg-black border border-[#3a3a3a] rounded overflow-hidden">
          <div className="px-3 py-2 bg-[#0a0a0a] border-b border-[#3a3a3a] flex flex-wrap items-center justify-between gap-2">
            <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
              13F ACTIVITY
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  {
                    id: 'INCREASES',
                    label: `INCREASES ${selectedSector.institutional.largestIncreases.length}`,
                  },
                  {
                    id: 'DECREASES',
                    label: `DECREASES ${selectedSector.institutional.largestDecreases.length}`,
                  },
                  {
                    id: 'NEW',
                    label: `NEW ${selectedSector.institutional.recentNewPositions.length}`,
                  },
                  {
                    id: 'EXITS',
                    label: `EXITS ${selectedSector.institutional.recentExits.length}`,
                  },
                  {
                    id: 'HOLDINGS',
                    label: `TOP ${selectedSector.institutional.topSecurities.length}`,
                  },
                ] as const
              ).map((tab) => {
                const isActive = detailActivityTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setDetailActivityTab(tab.id)}
                    className={`px-2 py-0.5 rounded text-xs font-extrabold uppercase tracking-wider border transition-colors shrink-0 inline-flex items-center justify-center cursor-pointer ${
                      isActive
                        ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                        : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                    }`}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {detailActivityTab === 'HOLDINGS' ? (
            selectedSector.institutional.topSecurities.length === 0 ? (
              <div className="p-6 text-center text-zinc-300 text-xs">
                No classified securities available in this sector for the current 13F cohort.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#080808] border-b border-[#3a3a3a] text-xs text-zinc-300 uppercase">
                      <th className="py-2 px-3">SECURITY</th>
                      <th className="py-2 px-2.5 text-right">INC / NEW</th>
                      <th className="py-2 px-2.5 text-right">DEC / EXIT</th>
                      <th className="py-2 px-2.5 text-right">NET SHARE CHG</th>
                      <th className="py-2 px-2.5 text-right">% CHG</th>
                      <th className="py-2 px-3 text-right">REPORTED VALUE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#161616]">
                    {selectedSector.institutional.topSecurities.map((sec) => (
                      <tr key={sec.cusip} className="hover:bg-[#0d0d0d]">
                        <td className="py-2 px-3">
                          <button
                            type="button"
                            onClick={() =>
                              onInspectSecurity({
                                ticker: sec.ticker,
                                cusip: sec.cusip,
                                issuerName: sec.issuerName,
                              })
                            }
                            className="text-left group cursor-pointer"
                          >
                            <span className="font-bold text-white group-hover:text-[#ff9900] transition-colors">
                              {sec.ticker ? `${sec.ticker} — ` : ''}
                              {sec.issuerName}
                            </span>
                            <span className="block text-xs text-zinc-300">CUSIP: {sec.cusip}</span>
                          </button>
                        </td>
                        <td className="py-2 px-2.5 text-right text-[#00ff00] font-bold">
                          +{sec.institutionsIncreasing} / {sec.newPositions} new
                        </td>
                        <td className="py-2 px-2.5 text-right text-[#ff4444]">
                          -{sec.institutionsDecreasing} / {sec.exitedPositions} exit
                        </td>
                        <td
                          className={`py-2 px-2.5 text-right font-bold ${
                            sec.netShareChange >= 0 ? 'text-[#00ff00]' : 'text-[#ff4444]'
                          }`}
                        >
                          {formatCompactShares(sec.netShareChange, true)}
                        </td>
                        <td
                          className={`py-2 px-2.5 text-right font-bold ${getReturnColorClass(
                            sec.netPercentChange
                          )}`}
                        >
                          {formatSignedPercent(sec.netPercentChange)}
                        </td>
                        <td className="py-2 px-3 text-right text-white font-bold">
                          {formatCompactUsd(sec.totalValueUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : activeChangesRows.length === 0 ? (
            <div className="p-6 text-center text-zinc-300 text-xs">
              No {detailActivityTab.toLowerCase()} recorded in {selectedSector.name} for the current comparable 13F period.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs tabular-nums">
                <thead className="sticky top-0 z-10 bg-[#080808]">
                  <tr className="border-b border-[#3a3a3a] text-xs text-zinc-300 uppercase">
                    <SortableTh label="MANAGER" sortKey="manager" currentSort={detailSort} onSort={handleDetailSort} />
                    <SortableTh label="SECURITY" sortKey="security" currentSort={detailSort} onSort={handleDetailSort} />
                    <SortableTh label="CHANGE" sortKey="change" align="right" currentSort={detailSort} onSort={handleDetailSort} />
                    <SortableTh label="VALUE" sortKey="value" align="right" currentSort={detailSort} onSort={handleDetailSort} />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#161616]">
                  {(() => {
                    const mgrCounts = new Map<string, number>();
                    for (const r of activeChangesRows) {
                      mgrCounts.set(r.managerCik, (mgrCounts.get(r.managerCik) || 0) + 1);
                    }
                    const dir = detailSort.dir === 'asc' ? 1 : -1;
                    const sorted = [...activeChangesRows].sort((a, b) => {
                      switch (detailSort.key) {
                        case 'manager':
                          return a.managerName.localeCompare(b.managerName) * dir;
                        case 'security':
                          return (a.ticker || a.issuerName).localeCompare(b.ticker || b.issuerName) * dir;
                        case 'change':
                          return (a.shareChange - b.shareChange) * dir;
                        case 'value':
                        default:
                          return ((a.currentValueUsd || a.previousValueUsd) - (b.currentValueUsd || b.previousValueUsd)) * dir;
                      }
                    });
                    return sorted.map((row) => {
                      const safeUrl = getSafeExternalUrl(row.sourceUrl);
                      const count = mgrCounts.get(row.managerCik) || 1;
                      const filedText = row.filingDate ? `FILED ${formatIsoDateShort(row.filingDate)}` : '';
                      return (
                        <tr
                          key={row.id}
                          className="hover:bg-[#0d0d0d]"
                          title={filedText ? `${row.previousPeriod} → ${row.currentPeriod} · ${filedText}` : `${row.previousPeriod} → ${row.currentPeriod}`}
                        >
                          <td className="py-2 px-2.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onInspectInvestor(row.managerCik)}
                                className="text-left font-bold text-[#3498db] hover:underline cursor-pointer"
                              >
                                {row.managerName}
                              </button>
                              {count > 1 && (
                                <span className="px-1 py-0.5 rounded bg-[#1a1a1a] border border-[#333] text-zinc-300 text-xs font-bold">
                                  ×{count}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-zinc-400 flex items-center gap-1.5">
                              <span>CIK {row.managerCik}</span>
                              {safeUrl && (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-zinc-300 hover:text-[#ff9900] inline-flex items-center gap-0.5"
                                >
                                  <span>EDGAR</span>
                                  <ExternalLink size={8} />
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-2.5">
                            <button
                              type="button"
                              title={`CUSIP: ${row.cusip}`}
                              onClick={() =>
                                onInspectSecurity({
                                  ticker: row.ticker,
                                  cusip: row.cusip,
                                  issuerName: row.issuerName,
                                })
                              }
                              className="text-left group cursor-pointer"
                            >
                              <span className="font-bold text-white group-hover:text-[#ff9900]">
                                {row.ticker ? `${row.ticker} — ` : ''}
                                {row.issuerName}
                              </span>
                            </button>
                          </td>
                          <DeltaCell
                            shares={row.shareChange}
                            percent={row.percentChange}
                            isNew={row.category === 'NEW'}
                            isExit={row.category === 'EXITED'}
                          />
                          <td
                            className="py-2 px-2.5 text-right text-white font-bold whitespace-nowrap"
                            title={detailActivityTab === 'EXITS' ? 'Prior-period value (current shares are zero)' : undefined}
                          >
                            {formatCompactUsd(row.currentValueUsd || row.previousValueUsd)}
                            {detailActivityTab === 'EXITS' && (
                              <span className="ml-1 text-zinc-400 text-xs font-normal">(prev)</span>
                            )}
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
    );
  }

  // =========================================================================
  // PRIMARY SECTOR ROTATION OVERVIEW + COMPARISON TABLE
  // =========================================================================
  const cov = data.institutionalMeta.coverage;

  const prevQShort = formatQuarterShort(data.institutionalMeta.previousPeriod || '');
  const currQShort = formatQuarterShort(data.institutionalMeta.reportingPeriod || '');
  const quarterTransition = (() => {
    const [pq, py] = prevQShort.split(' ');
    const [cq, cy] = currQShort.split(' ');
    if (pq && py && cq && cy && py === cy) {
      return `${pq}→${cq}`;
    }
    return `${prevQShort}→${currQShort}`;
  })();

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden space-y-2.5">
      {/* Merged Controls Toolbar & Summary Strip */}
      <div className="bg-black border border-[#3a3a3a] rounded shrink-0 select-none">
        <div className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-zinc-300 font-bold uppercase">RETURN</span>
              <div className="flex items-center gap-1">
                {PERIODS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setSelectedPeriod(p)}
                    className={`px-2 py-0.5 rounded text-xs font-extrabold border transition-colors cursor-pointer ${
                      selectedPeriod === p
                        ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                        : 'bg-[#0a0a0a] border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <span className="text-zinc-800 hidden sm:inline">|</span>

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-zinc-300 font-bold uppercase">INSIDER</span>
              <div className="flex items-center gap-1">
                {INSIDER_WINDOWS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onWindowDaysChange(d)}
                    className={`px-2 py-0.5 rounded text-xs font-bold border transition-colors cursor-pointer ${
                      windowDays === d
                        ? 'bg-[#3498db]/15 border-[#3498db] text-[#3498db]'
                        : 'bg-[#0a0a0a] border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                    }`}
                  >
                    {d}D
                  </button>
                ))}
              </div>
            </div>
          </div>

          {data.institutionalMeta.available && (
            <span
              className="text-xs text-zinc-400 font-bold uppercase tabular-nums ml-auto"
              title={`${formatQuarterLabel(data.institutionalMeta.previousPeriod || '')} → ${formatQuarterLabel(data.institutionalMeta.reportingPeriod || '')} · ${cov.classifiedSecuritiesCount} / ${cov.totalSecuritiesInCohort} securities · ${cov.classifiedValuePct !== null ? `${cov.classifiedValuePct.toFixed(1)}%` : '—'} of cohort USD · Excluded broad ETFs/funds: ${cov.unclassifiedFundOrEtfCount} · Unmapped: ${cov.unclassifiedUnknownCount}`}
            >
              {data.institutionalMeta.managersAnalyzed} MGRS · {quarterTransition} ·{' '}
              {cov.classifiedValuePct !== null ? `${Math.round(cov.classifiedValuePct)}%` : '—'} CLASSIFIED
            </span>
          )}
        </div>

        {/* Summary Strip Row */}
        {activeOverview && (
          <div className="border-t border-[#2e2e2e] px-3 py-1.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs tabular-nums">
            {/* Strongest */}
            <div className="flex items-center gap-1.5">
              <span className="text-zinc-400 font-bold uppercase">STRONGEST</span>
              {activeOverview.strongestSector ? (
                <button
                  type="button"
                  onClick={() => openSectorDetail(activeOverview.strongestSector!.id)}
                  className="inline-flex items-center gap-1.5 hover:text-[#ff9900] cursor-pointer"
                >
                  <span className="text-white font-bold">{activeOverview.strongestSector.name}</span>
                  <span className="text-[#ff9900] font-extrabold">{activeOverview.strongestSector.etfTicker}</span>
                  <span className={`font-bold ${getReturnColorClass(activeOverview.strongestSector.returnPct)}`}>
                    {formatReturnCell(activeOverview.strongestSector.returnPct)}
                  </span>
                </button>
              ) : (
                <span className="text-zinc-400">Unavailable</span>
              )}
            </div>

            {/* Weakest */}
            <div className="flex items-center gap-1.5">
              <span className="text-zinc-400 font-bold uppercase">WEAKEST</span>
              {activeOverview.weakestSector ? (
                <button
                  type="button"
                  onClick={() => openSectorDetail(activeOverview.weakestSector!.id)}
                  className="inline-flex items-center gap-1.5 hover:text-[#ff9900] cursor-pointer"
                >
                  <span className="text-white font-bold">{activeOverview.weakestSector.name}</span>
                  <span className="text-[#ff9900] font-extrabold">{activeOverview.weakestSector.etfTicker}</span>
                  <span className={`font-bold ${getReturnColorClass(activeOverview.weakestSector.returnPct)}`}>
                    {formatReturnCell(activeOverview.weakestSector.returnPct)}
                  </span>
                </button>
              ) : (
                <span className="text-zinc-400">Unavailable</span>
              )}
            </div>

            {/* Breadth */}
            <div className="flex items-center gap-2">
              <span className="text-zinc-400 font-bold uppercase">BREADTH</span>
              <span className="text-[#00ff00] font-extrabold">{activeOverview.outperformingCount}↑</span>
              <span className="text-[#ff4444] font-extrabold">{activeOverview.underperformingCount}↓</span>
              <div
                role="img"
                aria-label={`${activeOverview.outperformingCount} of ${
                  activeOverview.outperformingCount + activeOverview.underperformingCount
                } sectors outperforming SPY`}
                className="h-1.5 w-14 rounded bg-[#ff4444]/35 overflow-hidden flex"
              >
                <div
                  className="h-full bg-[#00ff00]"
                  style={{
                    width: `${
                      activeOverview.outperformingCount + activeOverview.underperformingCount > 0
                        ? (activeOverview.outperformingCount /
                            (activeOverview.outperformingCount + activeOverview.underperformingCount)) *
                          100
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>

            {/* Momentum */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-zinc-400 font-bold uppercase">MOMENTUM</span>
              <span className="text-[#3498db] font-bold">▲</span>
              {activeOverview.improvingSectors.length === 0 ? (
                <span className="text-zinc-400">none</span>
              ) : (
                activeOverview.improvingSectors.slice(0, 4).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => openSectorDetail(s.id)}
                    className="px-1.5 py-0.5 rounded bg-[#3498db]/15 border border-[#3498db]/40 text-[#3498db] hover:border-[#3498db] text-xs font-bold cursor-pointer"
                  >
                    {s.etfTicker}
                  </button>
                ))
              )}
              <span className="text-amber-400 font-bold ml-1">▼</span>
              {activeOverview.weakeningSectors.length === 0 ? (
                <span className="text-zinc-400">none</span>
              ) : (
                activeOverview.weakeningSectors.slice(0, 4).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => openSectorDetail(s.id)}
                    className="px-1.5 py-0.5 rounded bg-amber-950/40 border border-amber-500/40 text-amber-300 hover:border-amber-400 text-xs font-bold cursor-pointer"
                  >
                    {s.etfTicker}
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Partial Availability Banner (when 3spread is unconfigured or rate-limited) */}
      {!data.institutionalMeta.available && data.institutionalMeta.error && (
        <div className="px-3 py-2 rounded bg-amber-950/25 border border-amber-600/40 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert size={13} className="text-amber-400 shrink-0" />
            <span>
              Market ETF rotation data is active. Institutional 13F &amp; Form 4 insider signals unavailable:{' '}
              {data.institutionalMeta.error}
            </span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="px-2 py-0.5 rounded border border-amber-500/50 text-amber-300 hover:bg-amber-500/15 text-xs font-bold uppercase cursor-pointer"
          >
            RETRY
          </button>
        </div>
      )}

      {/* Primary Sector Rotation Comparison Table */}
      <div className="flex-1 min-h-0 bg-black border border-[#3a3a3a] rounded flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 overflow-auto">
          <table className="w-full text-left border-collapse text-xs tabular-nums">
            <thead className="sticky top-0 z-10 bg-[#080808]">
              <tr className="border-b border-[#3a3a3a] text-xs text-zinc-300 uppercase select-none">
                {(
                  [
                    { field: 'name', label: 'SECTOR', align: 'left', tint: '', title: 'GICS Sector' },
                    { field: 'etfTicker', label: 'ETF', align: 'left', tint: '', title: 'Sector Benchmark ETF' },
                    { field: 'latestPrice', label: 'PRICE', align: 'right', tint: '', title: 'Latest ETF Price (Return controls)' },
                    { field: '1W', label: '1W', align: 'right', tint: '', title: '1-Week Return' },
                    { field: '1M', label: '1M', align: 'right', tint: '', title: '1-Month Return' },
                    { field: '3M', label: '3M', align: 'right', tint: '', title: '3-Month Return' },
                    { field: '6M', label: '6M', align: 'right', tint: '', title: '6-Month Return' },
                    { field: 'relativeStrength', label: `REL STR ${selectedPeriod}`, align: 'right', tint: '', title: `Relative Strength vs SPY over ${selectedPeriod} window` },
                    { field: 'institutionalTrend', label: '13F', align: 'left', tint: 'text-[#3498db]', title: 'Institutional 13F Positioning' },
                    { field: 'insiderSentiment', label: `INSIDER ${windowDays}D`, align: 'left', tint: 'text-emerald-400', title: `Form 4 Insider Sentiment (${windowDays}D window)` },
                    { field: 'rotationStatus', label: 'ROTATION STATUS', align: 'right', tint: '', title: 'Combined Rotation Status' },
                  ] as const
                ).map((col) => {
                  const isActiveSort = sortField === col.field;
                  const isActivePeriodCol = col.field === selectedPeriod;
                  const ariaSort = isActiveSort
                    ? sortDir === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none';
                  return (
                    <th
                      key={col.field}
                      aria-sort={ariaSort}
                      title={col.title}
                      className={`py-2 px-2.5 whitespace-nowrap ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      } ${isActivePeriodCol ? 'text-[#ff9900] bg-[#ff9900]/5' : col.tint}`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSortClick(col.field)}
                        className={`inline-flex items-center gap-1 hover:text-white cursor-pointer ${
                          isActiveSort ? 'text-[#ff9900]' : ''
                        }`}
                      >
                        <span>{col.label}</span>
                        {isActiveSort && (
                          <span className="text-xs">{sortDir === 'asc' ? '▲' : '▼'}</span>
                        )}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#151515]">
              {sortedSectors.map((sector) => {
                const rot = getRotationBadgeMeta(sector.market.rotationStatus[selectedPeriod]);
                const inst = getInstitutionalBadgeMeta(sector.institutional.trend);
                const ins = getInsiderBadgeMeta(sector.insider.sentiment);
                const rsVal = sector.market.relativeStrength[selectedPeriod];
                const rsRank = sector.market.relativeStrengthRank[selectedPeriod];

                return (
                  <tr
                    key={sector.id}
                    onClick={() => openSectorDetail(sector.id)}
                    className="hover:bg-[#0f0f0f] transition-colors cursor-pointer group"
                  >
                    <td className="py-2.5 px-2.5">
                      <div className="font-bold text-white group-hover:text-[#ff9900] transition-colors whitespace-nowrap">
                        {sector.name}
                      </div>
                      <div className="text-xs text-zinc-300 truncate max-w-[180px]">
                        {sector.institutional.classifiedSecuritiesCount > 0
                          ? `${sector.institutional.classifiedSecuritiesCount} 13F sec • ${formatCompactUsd(
                              sector.institutional.aggregateValueUsd
                            )}`
                          : 'Click for breakdown'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectEtfTicker?.(sector.etfTicker);
                        }}
                        title={`Open ${sector.etfTicker} in Graph Price (GP)`}
                        aria-label={`Open ${sector.etfTicker} in Graph Price`}
                        className="font-extrabold text-[#ff9900] hover:text-amber-300 hover:underline underline-offset-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] rounded px-1 -mx-1 py-0.5 transition-colors cursor-pointer"
                      >
                        {sector.etfTicker}
                      </button>
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-zinc-200 font-bold">
                      {formatPrice(sector.market.latestPrice)}
                    </td>
                    {PERIODS.map((p) => {
                      const val = sector.market.returns[p].returnPct;
                      const isSel = p === selectedPeriod;
                      return (
                        <td
                          key={p}
                          className={`py-2.5 px-2.5 text-right font-bold ${getReturnColorClass(val)} ${
                            isSel ? 'bg-[#ff9900]/5' : ''
                          }`}
                        >
                          {formatReturnCell(val)}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                      <div className={`font-bold ${getReturnColorClass(rsVal)}`}>
                        {formatReturnCell(rsVal)}
                      </div>
                      <div className="text-xs text-zinc-300">
                        {rsRank !== null ? `RANK #${rsRank}` : '—'}
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      <span className={`inline-block px-1.5 py-0.5 rounded border text-xs font-extrabold ${inst.cls}`}>
                        {inst.label}
                      </span>
                      {sector.institutional.available && sector.institutional.activeManagersCount > 0 ? (
                        <div className="text-xs text-zinc-300 mt-0.5">
                          <span className="text-[#00ff00]">↑{sector.institutional.managersIncreasing}</span>
                          {' / '}
                          <span className="text-[#ff4444]">↓{sector.institutional.managersDecreasing}</span>
                          {sector.institutional.netPercentChange !== null
                            ? ` (${formatSignedPercent(sector.institutional.netPercentChange)})`
                            : ''}
                        </div>
                      ) : (
                        <div className="text-xs text-zinc-300 mt-0.5">No cohort coverage</div>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                      <span className={`inline-block px-1.5 py-0.5 rounded border text-xs font-extrabold ${ins.cls}`}>
                        {ins.label}
                      </span>
                      {sector.insider.available && sector.insider.buySellRatio !== null ? (
                        <div className="text-xs text-zinc-300 mt-0.5 whitespace-nowrap">
                          {(sector.insider.buySellRatio * 100).toFixed(0)}% buy (
                          {(sector.insider.buysCount ?? 0) + (sector.insider.sellsCount ?? 0)} tx)
                        </div>
                      ) : (
                        <div className="text-xs text-zinc-300 mt-0.5">Form 4 n/a</div>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                      <span className={`inline-block px-2 py-0.5 rounded border text-xs font-extrabold ${rot.cls}`}>
                        {rot.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Classification Coverage & Methodology Footer */}
      {/* Collapsed Methodology & Data Sources Disclosure */}
      <details className="bg-[#080808] border border-[#3a3a3a] rounded px-3 py-2 text-xs text-zinc-300 shrink-0">
        <summary className="flex items-center gap-1.5 text-[#ff9900] text-xs font-bold uppercase tracking-wider cursor-pointer select-none">
          <Info size={11} className="text-[#ff9900] shrink-0" />
          <span>METHODOLOGY &amp; DATA SOURCES</span>
        </summary>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs leading-relaxed pt-2 mt-2 border-t border-[#2e2e2e]">
          <div>
            <span className="text-zinc-200 font-bold">Market Rotation: </span>
            {data.methodology.rotationClassification}
          </div>
          <div>
            <span className="text-zinc-200 font-bold">Institutional (Form 13F): </span>
            {data.methodology.institutionalPositioning}
          </div>
          <div>
            <span className="text-zinc-200 font-bold">Insider Sentiment (Form 4): </span>
            {data.methodology.insiderSentiment}
          </div>
          <div>
            <span className="text-zinc-200 font-bold">Sector Benchmarks: </span>
            {data.methodology.marketPerformance}
          </div>
        </div>
      </details>
    </div>
  );
}
