import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  BookOpen,
  Search,
  RefreshCw,
  AlertCircle,
  ExternalLink,
  ChevronDown,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Check,
  Plus,
} from 'lucide-react';
import CompanyLogo, { isCompanyEquitySymbol } from './CompanyLogo';
import TerminalGlossaryModal from './PortfolioGlossaryModal';
import TerminalGlossaryButton from './TerminalGlossaryButton';
import { TerminalTooltip } from './TerminalTooltip';
import { formatOrdinalPercentile } from '../utils/screenerFormatting';
import type { ScreenerApiRow, ScreenerApiResponse, AllowedCompleteness, AllowedMinMarketCap } from '../server/screener/screenerApi';

export interface StockScreenerScreenProps {
  trackedTickers?: string[];
  onToggleTrackTicker?: (ticker: string) => void;
  onNavigateDes?: (ticker: string) => void;
  onNavigateFnd?: (ticker: string) => void;
  onNavigateGp?: (ticker: string) => void;
}

type SortColumn =
  | 'rank'
  | 'ticker'
  | 'company'
  | 'score'
  | 'fcf_margin'
  | 'revenue_growth_yoy'
  | 'roic'
  | 'altman_z'
  | 'marketCap'
  | 'period_end';

type SortDirection = 'asc' | 'desc';

export const StockScreenerScreen: React.FC<StockScreenerScreenProps> = ({
  trackedTickers = [],
  onToggleTrackTicker,
  onNavigateDes,
  onNavigateFnd,
  onNavigateGp,
}) => {
  // Query parameters state
  const [completeness, setCompleteness] = useState<AllowedCompleteness>('all_qualified');
  const [minMarketCap, setMinMarketCap] = useState<AllowedMinMarketCap>(2000000000);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [limit, setLimit] = useState<number>(50);

  // Sorting state
  const [sortColumn, setSortColumn] = useState<SortColumn>('rank');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  // API response state
  const [data, setData] = useState<ScreenerApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedTime, setLastUpdatedTime] = useState<number | null>(null);
  const [fetchTimestamp, setFetchTimestamp] = useState<number>(Date.now());
  const inFlightRequestRef = useRef<boolean>(false);

  // Glossary modal state
  const [glossaryOpen, setGlossaryOpen] = useState<boolean>(false);

  // Debounce search input by 300ms
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 300);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  // Fetch screener data from API
  const fetchData = useCallback(async (isManualRefresh = false) => {
    // Prevent duplicate simultaneous requests
    if (inFlightRequestRef.current) return;
    inFlightRequestRef.current = true;

    if (isManualRefresh) {
      setIsRefreshing(true);
    } else if (!data) {
      setLoading(true);
    }
    setError(null);

    try {
      const params = new URLSearchParams({
        completeness,
        minMarketCap: minMarketCap.toString(),
        limit: limit.toString(),
      });
      if (debouncedSearch) {
        params.set('q', debouncedSearch);
      }
      if (isManualRefresh) {
        params.set('refresh', 'true');
      }

      const res = await fetch(`/api/screener/quality-growth?${params.toString()}`);
      const json: ScreenerApiResponse = await res.json();

      if (res.status === 503 || json.status === 'WARMING_UP') {
        setData(json);
        setError('WARMING_UP');
      } else if (!res.ok || json.status === 'ERROR') {
        setError((json as any).error || `Error ${res.status}: Failed to load screener data.`);
      } else {
        setData(json);
        // Only advance timestamp on successful completion
        const resolvedTs = json.updatedAt
          ? new Date(json.updatedAt).getTime()
          : Date.now();
        setLastUpdatedTime(resolvedTs);
      }
    } catch (err: any) {
      setError(err.message || 'Network error fetching screener rankings.');
    } finally {
      inFlightRequestRef.current = false;
      setLoading(false);
      setIsRefreshing(false);
      setFetchTimestamp(Date.now());
    }
  }, [completeness, minMarketCap, limit, debouncedSearch, data]);

  useEffect(() => {
    fetchData(false);
  }, [completeness, minMarketCap, limit, debouncedSearch]);

  const handleRefreshClick = useCallback(() => {
    if (isRefreshing || loading || inFlightRequestRef.current) return;
    fetchData(true);
  }, [fetchData, isRefreshing, loading]);

  // Handle column header sort clicks
  const handleSort = (column: SortColumn) => {
    if (sortColumn === column) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(column);
      // Default natural order: strings & rank asc, financial metrics desc
      if (column === 'rank' || column === 'ticker' || column === 'company' || column === 'period_end') {
        setSortDirection('asc');
      } else {
        setSortDirection('desc');
      }
    }
  };

  // Sort rows client-side
  const sortedRows = useMemo(() => {
    if (!data?.rows) return [];
    const rows = [...data.rows];

    rows.sort((a, b) => {
      let valA: any = a[sortColumn];
      let valB: any = b[sortColumn];

      // Handle nulls always sorted to the end
      if (valA === null || valA === undefined) return 1;
      if (valB === null || valB === undefined) return -1;

      if (typeof valA === 'string') {
        const cmp = valA.localeCompare(valB);
        return sortDirection === 'asc' ? cmp : -cmp;
      }

      const cmp = valA < valB ? -1 : valA > valB ? 1 : 0;
      return sortDirection === 'asc' ? cmp : -cmp;
    });

    return rows;
  }, [data?.rows, sortColumn, sortDirection]);

  // Format numbers
  const formatPercent = (val: number | null) => {
    if (val === null || val === undefined || isNaN(val)) return '--';
    const pct = val * 100;
    return `${pct.toFixed(1)}%`;
  };

  const formatPercentile = (pct: number | null) => {
    return formatOrdinalPercentile(pct);
  };

  const formatAltmanZ = (val: number | null) => {
    if (val === null || val === undefined || isNaN(val)) return '--';
    return val.toFixed(2);
  };

  const formatMarketCap = (val: number | null) => {
    if (val === null || val === undefined || !Number.isFinite(val)) return '--';
    if (val >= 1e12) return `$${(val / 1e12).toFixed(2)}T`;
    if (val >= 1e9) return `$${(val / 1e9).toFixed(2)}B`;
    if (val >= 1e6) return `$${(val / 1e6).toFixed(1)}M`;
    return `$${val.toLocaleString()}`;
  };

  const isPeriodOlderThan12Months = (periodEnd: string) => {
    try {
      const filingDate = new Date(periodEnd).getTime();
      const diffDays = (Date.now() - filingDate) / (1000 * 60 * 60 * 24);
      return diffDays > 365;
    } catch {
      return false;
    }
  };

  const formattedUpdatedTime = useMemo(() => {
    const ts = lastUpdatedTime ?? (data?.snapshot?.generatedAt ? new Date(data.snapshot.generatedAt).getTime() : null);
    if (!ts) return null;
    try {
      const d = new Date(ts);
      return isNaN(d.getTime()) ? null : d.toLocaleTimeString();
    } catch {
      return null;
    }
  }, [lastUpdatedTime, data?.snapshot?.generatedAt]);

  return (
    <div className="bg-[#050505] border border-[#333] rounded p-4 animate-fade-in shadow-xl select-text flex flex-col flex-1 min-h-0 overflow-hidden font-mono text-zinc-200">
      {/* ======================================================== */}
      {/* ROW 1: HEADER - Title on left, UPDATED time + refresh right */}
      {/* ======================================================== */}
      <div className="shrink-0 border-b border-[#333] pb-2 mb-2 select-none flex flex-wrap justify-between items-center gap-2">
        <h1 className="text-white text-base font-bold uppercase tracking-wider block">
          STOCK SCREENER
        </h1>
        <div className="flex items-center gap-3">
          {formattedUpdatedTime && (
            <span className="text-xs text-zinc-300 font-mono">
              UPDATED: {formattedUpdatedTime}
            </span>
          )}
          <button
            type="button"
            onClick={handleRefreshClick}
            disabled={loading || isRefreshing}
            className="text-zinc-300 hover:text-[#00ff00] disabled:text-zinc-700 transition-colors cursor-pointer"
            title="Reload screener data"
            aria-label="Reload screener data"
          >
            <RefreshCw size={12} className={loading || isRefreshing ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* ======================================================== */}
      {/* ROW 2: CONTROLS TOOLBAR - Controls left, Glossary right  */}
      {/* ======================================================== */}
      <div className="shrink-0 px-4 py-2 border-b border-[#3a3a3a] bg-[#0a0a0a] flex flex-wrap items-center justify-between gap-3 mb-2">
        {/* Left: Controls & Search */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Completeness Selector */}
          <div className="flex items-center rounded border border-[#3a3a3a] bg-black p-0.5 text-xs">
            <TerminalTooltip
              title="ALL QUALIFIED"
              content="Shows companies that pass the profitability qualification and have enough available data to receive a valid score. Companies may have either 3/4 or 4/4 scoring factors present."
              maxWidth={300}
            >
              <button
                type="button"
                onClick={() => setCompleteness('all_qualified')}
                className={`min-h-7 px-2.5 py-1 rounded font-bold uppercase cursor-pointer transition-colors ${
                  completeness === 'all_qualified'
                    ? 'bg-[#1a1a1a] text-white border border-[#ff9900]'
                    : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                ALL QUALIFIED
              </button>
            </TerminalTooltip>
            <TerminalTooltip
              title="STRICT 4/4"
              content="Shows only companies with all four scoring factors available: FCF Margin, Revenue Growth, ROIC, and Altman Z. No factor is missing or assigned a neutral percentile."
              maxWidth={300}
            >
              <button
                type="button"
                onClick={() => setCompleteness('strict')}
                className={`min-h-7 px-2.5 py-1 rounded font-bold uppercase cursor-pointer transition-colors ${
                  completeness === 'strict'
                    ? 'bg-[#1a1a1a] text-white border border-[#ff9900]'
                    : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                STRICT 4/4
              </button>
            </TerminalTooltip>
          </div>

          {/* Market Cap Filter Selector */}
          <div className="flex items-center rounded border border-[#3a3a3a] bg-black p-0.5 text-xs">
            {(
              [
                { label: 'ALL', value: 0 },
                { label: 'OVER $500M', value: 500000000 },
                { label: 'OVER $2B', value: 2000000000 },
                { label: 'OVER $10B', value: 10000000000 },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setMinMarketCap(opt.value)}
                className={`min-h-7 px-2.5 py-1 rounded font-bold uppercase cursor-pointer transition-colors ${
                  minMarketCap === opt.value
                    ? 'bg-[#1a1a1a] text-white border border-[#ff9900]'
                    : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Search Box */}
          <div className="relative flex items-center">
            <Search size={14} className="absolute left-2.5 text-zinc-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="SEARCH TICKER OR COMPANY..."
              className="min-h-7 w-48 sm:w-60 pl-8 pr-3 py-1 bg-black border border-[#3a3a3a] rounded text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-[#ff9900]"
            />
          </div>
        </div>

        {/* Right: Glossary */}
        <div className="flex items-center gap-2">
          <TerminalGlossaryButton onClick={() => setGlossaryOpen(true)} />
        </div>
      </div>

      {/* ======================================================== */}
      {/* BANNERS: Enrichment Unavailable / Warming Up / Stale / Error */}
      {/* ======================================================== */}
      {error && error !== 'WARMING_UP' && (
        <div className="shrink-0 px-4 py-2 bg-rose-950/40 border border-rose-600/50 rounded mb-2 text-rose-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle size={15} className="text-rose-400 shrink-0" />
            <span className="truncate">
              <strong>REFRESH NOTICE:</strong> {error}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs text-rose-300 hover:text-white shrink-0 cursor-pointer uppercase"
          >
            DISMISS
          </button>
        </div>
      )}

      {error === 'WARMING_UP' && (
        <div className="shrink-0 px-4 py-2 bg-amber-950/40 border border-amber-600/50 rounded mb-2 text-amber-200 text-xs flex items-center gap-2">
          <AlertCircle size={15} className="text-amber-400 shrink-0" />
          <span>
            <strong>SCREENER WARMING UP:</strong> The screener snapshot is currently generating in the background. Results will be available shortly.
          </span>
        </div>
      )}

      {data?.enrichment?.status === 'UNAVAILABLE' && (
        <div className="shrink-0 px-4 py-2 bg-amber-950/40 border border-amber-600/50 rounded mb-2 text-amber-200 text-xs flex items-center gap-2">
          <AlertCircle size={15} className="text-amber-400 shrink-0" />
          <span>
            <strong>MARKET CAP ENRICHMENT UNAVAILABLE:</strong> Real-time market cap data from Yahoo Finance is temporarily unreachable. Market cap filtering is bypassed and results are displayed in raw ranking order.
          </span>
        </div>
      )}

      {data?.status === 'STALE' && (
        <div className="shrink-0 px-4 py-2 bg-zinc-900 border border-zinc-700 rounded mb-2 text-zinc-300 text-xs flex items-center gap-2">
          <AlertCircle size={15} className="text-amber-500 shrink-0" />
          <span>
            <strong>STALE SNAPSHOT:</strong> Snapshot data exceeds normal freshness window. Rankings remain functional.
          </span>
        </div>
      )}

      {/* ======================================================== */}
      {/* MAIN DATA TABLE - Bordered Container with Title          */}
      {/* ======================================================== */}
      <div className="flex-1 min-h-0 bg-black border border-[#333] rounded flex flex-col overflow-hidden">
        {/* Table Title Bar */}
        <div className="bg-[#0c0c0c] border-b border-[#333] px-3 py-1.5 flex items-center justify-between text-xs shrink-0 select-none">
          <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
            QUALITY GROWTH
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-auto">
          <table className="w-full border-collapse font-mono text-left" style={{ minWidth: 1100 }}>
            {/* Sticky Header */}
            <thead className="sticky top-0 z-10 bg-[#0c0c0c] border-b border-[#333]">
              <tr className="text-xs text-zinc-400 select-none">
                <th
                  scope="col"
                  aria-sort={sortColumn === 'rank' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => handleSort('rank')}
                  className="py-2.5 px-3 font-bold text-center w-14 cursor-pointer hover:text-white border-r border-[#2e2e2e]"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>RANK</span>
                    {sortColumn === 'rank' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </div>
                </th>

                <th
                  scope="col"
                  aria-sort={sortColumn === 'ticker' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => handleSort('ticker')}
                  className="py-2.5 px-3 font-bold cursor-pointer hover:text-white w-24 border-r border-[#2e2e2e]"
                >
                  <div className="flex items-center gap-1">
                    <span>TICKER</span>
                    {sortColumn === 'ticker' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </div>
                </th>

                <th
                  scope="col"
                  aria-sort={sortColumn === 'company' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => handleSort('company')}
                  className="py-2.5 px-3 font-bold cursor-pointer hover:text-white border-r border-[#2e2e2e]"
                >
                  <div className="flex items-center gap-1">
                    <span>COMPANY</span>
                    {sortColumn === 'company' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </div>
                </th>

                <th
                  scope="col"
                  aria-sort={sortColumn === 'score' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => handleSort('score')}
                  className="py-2.5 px-3 font-bold text-right cursor-pointer hover:text-white w-20 border-r border-[#2e2e2e]"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>SCORE</span>
                    {sortColumn === 'score' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </div>
                </th>

                <th
                  scope="col"
                  aria-sort={sortColumn === 'fcf_margin' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => handleSort('fcf_margin')}
                  className="py-2.5 px-3 font-bold text-right cursor-pointer hover:text-white w-28 border-r border-[#2e2e2e]"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>FCF MARGIN</span>
                    {sortColumn === 'fcf_margin' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </div>
                </th>

                <th
                  scope="col"
                  aria-sort={sortColumn === 'revenue_growth_yoy' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => handleSort('revenue_growth_yoy')}
                  className="py-2.5 px-3 font-bold text-right cursor-pointer hover:text-white w-28 border-r border-[#2e2e2e]"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>REV GROWTH</span>
                    {sortColumn === 'revenue_growth_yoy' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </div>
                </th>

                <th
                  scope="col"
                  aria-sort={sortColumn === 'roic' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => handleSort('roic')}
                  className="py-2.5 px-3 font-bold text-right cursor-pointer hover:text-white w-24 border-r border-[#2e2e2e]"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>ROIC</span>
                    {sortColumn === 'roic' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </div>
                </th>

                <th
                  scope="col"
                  aria-sort={sortColumn === 'altman_z' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => handleSort('altman_z')}
                  className="py-2.5 px-3 font-bold text-right cursor-pointer hover:text-white w-28 border-r border-[#2e2e2e]"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>ALTMAN Z</span>
                    {sortColumn === 'altman_z' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </div>
                </th>

                <th
                  scope="col"
                  aria-sort={sortColumn === 'marketCap' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => handleSort('marketCap')}
                  className="py-2.5 px-3 font-bold text-right cursor-pointer hover:text-white w-28 border-r border-[#2e2e2e]"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>MKT CAP</span>
                    {sortColumn === 'marketCap' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </div>
                </th>

                <th
                  scope="col"
                  aria-sort={sortColumn === 'period_end' ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'}
                  onClick={() => handleSort('period_end')}
                  className="py-2.5 px-3 font-bold text-center cursor-pointer hover:text-white w-32 min-w-[8rem] border-r border-[#2e2e2e]"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>PERIOD</span>
                    {sortColumn === 'period_end' && (sortDirection === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                  </div>
                </th>

                <th scope="col" className="py-2.5 px-3 font-bold w-40 min-w-[10rem] border-r border-[#2e2e2e]">
                  FLAGS
                </th>

                <th scope="col" className="py-2.5 px-3 font-bold text-center w-36">
                  ACTIONS
                </th>
              </tr>
            </thead>

            {/* Table Body - Explicit border-b on every row */}
            <tbody>
              {loading && !data && (
                <tr className="border-b border-[#2e2e2e]">
                  <td colSpan={12} className="py-12 text-center text-xs text-zinc-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw size={18} className="animate-spin text-[#ff9900]" />
                      <span>LOADING QUALITY GROWTH SCREENER RANKINGS...</span>
                    </div>
                  </td>
                </tr>
              )}

              {!loading && sortedRows.length === 0 && (
                <tr className="border-b border-[#2e2e2e]">
                  <td colSpan={12} className="py-12 text-center text-xs text-zinc-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <AlertCircle size={18} className="text-zinc-400" />
                      <span>NO SCREENER RESULTS FOUND MATCHING THE SELECTED CRITERIA.</span>
                    </div>
                  </td>
                </tr>
              )}

              {sortedRows.map((row) => {
                const isTracked = trackedTickers.includes(row.ticker);
                const oldPeriod = isPeriodOlderThan12Months(row.period_end);

                return (
                  <tr
                    key={row.ticker}
                    className="hover:bg-[#0c0c0c] transition-colors group border-b border-[#2e2e2e]"
                  >
                  {/* 1. RANK */}
                  <td className="py-2 px-3 text-center text-xs font-bold text-[#ff9900] border-r border-[#2e2e2e]">
                    {row.rank}
                  </td>

                  {/* 2. TICKER + LOGO */}
                  <td className="py-2 px-3 border-r border-[#2e2e2e]">
                    <div className="flex items-center gap-2">
                      {isCompanyEquitySymbol(row.ticker) && (
                        <CompanyLogo symbol={row.ticker} size={20} className="shrink-0" />
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigateDes?.(row.ticker)}
                        className="text-xs font-extrabold text-[#3498db] hover:text-[#ff9900] uppercase cursor-pointer transition-colors"
                        title={`View ${row.ticker} in DES Analytics`}
                      >
                        {row.ticker}
                      </button>
                    </div>
                  </td>

                  {/* 3. COMPANY NAME */}
                  <td className="py-2 px-3 text-xs text-zinc-200 font-bold truncate max-w-[200px] border-r border-[#2e2e2e]" title={row.company}>
                    {row.company}
                  </td>

                  {/* 4. SCORE */}
                  <td className="py-2 px-3 text-right text-xs border-r border-[#2e2e2e]">
                    <div className="font-extrabold text-white">{row.score.toFixed(1)}</div>
                    {row.factors_present === '3/4' ? (
                      <TerminalTooltip
                        content="Three of four scoring factors are available. The missing factor receives a neutral 50th-percentile value in the composite score."
                        title="FACTORS PRESENT (3/4)"
                      >
                        <div className="text-xs text-amber-400 font-normal cursor-help">
                          3/4
                        </div>
                      </TerminalTooltip>
                    ) : (
                      <TerminalTooltip
                        content="All four scoring factors are available and included in the composite score."
                        title="FACTORS PRESENT (4/4)"
                      >
                        <div className="text-xs text-zinc-400 font-normal cursor-help">
                          4/4
                        </div>
                      </TerminalTooltip>
                    )}
                  </td>

                  {/* 5. FCF MARGIN + PERCENTILE */}
                  <td className="py-2 px-3 text-right text-xs border-r border-[#2e2e2e]">
                    <div className="font-bold text-zinc-200">{formatPercent(row.fcf_margin)}</div>
                    <div className="text-xs text-zinc-400 font-normal">
                      {formatPercentile(row.fcf_margin_percentile)}
                    </div>
                  </td>

                  {/* 6. REV GROWTH + PERCENTILE */}
                  <td className="py-2 px-3 text-right text-xs border-r border-[#2e2e2e]">
                    <div className="font-bold text-zinc-200">{formatPercent(row.revenue_growth_yoy)}</div>
                    <div className="text-xs text-zinc-400 font-normal">
                      {formatPercentile(row.revenue_growth_yoy_percentile)}
                    </div>
                  </td>

                  {/* 7. ROIC + PERCENTILE */}
                  <td className="py-2 px-3 text-right text-xs border-r border-[#2e2e2e]">
                    <div className="font-bold text-zinc-200">{formatPercent(row.roic)}</div>
                    <div className="text-xs text-zinc-400 font-normal">
                      {formatPercentile(row.roic_percentile)}
                    </div>
                  </td>

                  {/* 8. ALTMAN Z + PERCENTILE (Raw Uncapped) */}
                  <td className="py-2 px-3 text-right text-xs border-r border-[#2e2e2e]">
                    <div className="font-bold text-zinc-200">{formatAltmanZ(row.altman_z)}</div>
                    <div className="text-xs text-zinc-400 font-normal">
                      {formatPercentile(row.altman_z_percentile)}
                    </div>
                  </td>

                  {/* 9. MARKET CAP */}
                  <td className="py-2 px-3 text-right text-xs font-bold text-zinc-300 border-r border-[#2e2e2e]">
                    {formatMarketCap(row.marketCap)}
                  </td>

                  {/* 10. PERIOD END */}
                  <td className="py-2 px-3 text-center text-xs w-32 min-w-[8rem] border-r border-[#2e2e2e]">
                    <div className="font-bold text-zinc-200 whitespace-nowrap">FY{row.fiscal_year}</div>
                    <div className={`whitespace-nowrap ${oldPeriod ? 'text-amber-400' : 'text-zinc-400'}`}>
                      {oldPeriod ? (
                        <TerminalTooltip
                          content={`Filing period end is older than 12 months (${row.period_end}). Reflects latest available annual report.`}
                          title="STALE FILING WARNING"
                        >
                          <span className="cursor-help underline decoration-dotted underline-offset-2 whitespace-nowrap">
                            {row.period_end}
                          </span>
                        </TerminalTooltip>
                      ) : (
                        <span className="whitespace-nowrap">{row.period_end}</span>
                      )}
                    </div>
                  </td>

                  {/* 11. FLAGS */}
                  <td className="py-2 px-3 text-xs w-40 min-w-[10rem] border-r border-[#2e2e2e]">
                    <div className="flex flex-nowrap items-center gap-1 whitespace-nowrap overflow-hidden">
                      {row.anomalies?.extreme_growth && (
                        <TerminalTooltip
                          content="Revenue grew more than 500% year over year. This often comes from a very small starting point or a one-time payment, so check the financial statements before relying on the growth rate."
                          title="REVENUE GROWTH SPIKE"
                        >
                          <span
                            tabIndex={0}
                            role="button"
                            aria-label="Revenue spike anomaly flag"
                            className="px-1.5 py-0.5 rounded bg-amber-950/60 text-amber-300 border border-amber-600/40 text-xs font-bold cursor-help whitespace-nowrap focus:outline-none focus:ring-1 focus:ring-amber-400"
                          >
                            SPIKE
                          </span>
                        </TerminalTooltip>
                      )}

                      {row.anomalies?.margin_turnaround && (
                        <TerminalTooltip
                          content="Turned profitable: operating margin was negative in the prior fiscal year and positive in this one, so growth and margin figures may look stronger than the company's longer record."
                          title="MARGIN TURNAROUND"
                        >
                          <span
                            tabIndex={0}
                            role="button"
                            aria-label="Margin turnaround anomaly flag"
                            className="px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-600/40 text-xs font-bold cursor-help whitespace-nowrap focus:outline-none focus:ring-1 focus:ring-emerald-400"
                          >
                            TURN
                          </span>
                        </TerminalTooltip>
                      )}

                      {row.profitability_source === 'net_margin' && (
                        <TerminalTooltip
                          content="Operating margin is not reported for this company, so profitability was confirmed using net margin instead."
                          title="NET MARGIN FALLBACK"
                        >
                          <span
                            tabIndex={0}
                            role="button"
                            aria-label="Net margin profitability fallback flag"
                            className="px-1.5 py-0.5 rounded bg-blue-950/60 text-blue-300 border border-blue-600/40 text-xs font-bold cursor-help whitespace-nowrap focus:outline-none focus:ring-1 focus:ring-blue-400"
                          >
                            NET
                          </span>
                        </TerminalTooltip>
                      )}
                    </div>
                  </td>

                  {/* 12. ACTIONS */}
                  <td className="py-2 px-3 text-center text-xs">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onNavigateGp?.(row.ticker)}
                        className="px-1.5 py-0.5 bg-black border border-[#3a3a3a] hover:border-[#ff9900] rounded text-xs text-zinc-300 hover:text-white font-bold cursor-pointer transition-colors"
                        title={`View ${row.ticker} GP`}
                      >
                        GP
                      </button>

                      <button
                        type="button"
                        onClick={() => onNavigateDes?.(row.ticker)}
                        className="px-1.5 py-0.5 bg-black border border-[#3a3a3a] hover:border-[#ff9900] rounded text-xs text-zinc-300 hover:text-white font-bold cursor-pointer transition-colors"
                        title={`View ${row.ticker} DES`}
                      >
                        DES
                      </button>

                      <button
                        type="button"
                        onClick={() => onNavigateFnd?.(row.ticker)}
                        className="px-1.5 py-0.5 bg-black border border-[#3a3a3a] hover:border-[#ff9900] rounded text-xs text-zinc-300 hover:text-white font-bold cursor-pointer transition-colors"
                        title={`View ${row.ticker} Fundamentals`}
                      >
                        FND
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleTrackTicker?.(row.ticker)}
                        className={`inline-flex items-center justify-center w-[22px] h-[22px] p-0 rounded text-xs font-bold cursor-pointer transition-colors border ${
                          isTracked
                            ? 'bg-[#1a1a1a] text-[#00ff00] border-[#00ff00]/60'
                            : 'bg-black text-zinc-300 hover:text-white border-[#3a3a3a] hover:border-[#ff9900]'
                        }`}
                        title={
                          isTracked
                            ? `Remove ${row.ticker} from tracked equities`
                            : `Add ${row.ticker} to tracked equities`
                        }
                        aria-label={
                          isTracked
                            ? `Remove ${row.ticker} from tracked equities`
                            : `Add ${row.ticker} to tracked equities`
                        }
                      >
                        {isTracked ? '−' : '+'}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ======================================================== */}
      {/* SHOW MORE / PAGINATION FOOTER                            */}
      {/* ======================================================== */}
      {sortedRows.length > 0 && (
        <div className="shrink-0 px-4 py-2 border-t border-[#3a3a3a] bg-[#050505] flex items-center justify-between text-xs text-zinc-400">
          <div>
            SHOWING <span className="text-white font-bold">{sortedRows.length}</span> RESULTS
          </div>

          {limit < 200 && data?.rows && data.rows.length === limit && (
            <button
              type="button"
              onClick={() => setLimit((prev) => Math.min(200, prev + 50))}
              disabled={loading || isRefreshing}
              className="min-h-7 px-3 py-1 bg-black border border-[#3a3a3a] hover:border-[#ff9900] rounded text-xs text-zinc-200 hover:text-white font-bold uppercase cursor-pointer flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <span>SHOW MORE (+50)</span>
            </button>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* GLOSSARY MODAL                                           */}
      {/* ======================================================== */}
      <TerminalGlossaryModal
        isOpen={glossaryOpen}
        onClose={() => setGlossaryOpen(false)}
        initialCode="SCR"
      />
    </div>
  </div>
);
};

export default StockScreenerScreen;
