import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { StockData } from '../types';
import { Skeleton } from './Skeleton';
import { formatUpdatedStamp } from '../utils/qiNewsUtils';
import { formatHiloSessionDate } from '../utils/hiloTakeaway';
import { formatDash, formatIntDash, formatPctDash } from '../utils/optionsAnalytics';
import { isCompanyEquitySymbol } from './CompanyLogo';

interface UnusualOptionRow {
  underlying: string;
  symbol: string;
  expiration_date: string;
  dte: number;
  strike: number;
  type: 'call' | 'put';
  volume: number;
  open_interest: number;
  open_interest_date: string | null;
  vol_oi_ratio: number | null;
  display_vol_oi: string;
  is_new: boolean;
  mid: number | null;
  iv: number | null;
}

interface UnusualOptionsResponse {
  success: boolean;
  error?: string;
  as_of: string;
  feed: 'indicative';
  delayed: true;
  include_0dte: boolean;
  open_interest_date: string | null;
  scanning?: boolean;
  scanned_symbols: number;
  total_symbols?: number;
  failed_symbols: string[];
  new_rows: UnusualOptionRow[];
  ratio_rows: UnusualOptionRow[];
}

interface UnusualOptionsTabProps {
  stocks: Record<string, StockData>;
  onSelectTicker: (ticker: string) => void;
  tickerQuery?: string;
  minPrice?: number;
  refreshSignal?: number;
}

export function buildUnusualOptionsSymbolsKey(stocks: Record<string, StockData>): string {
  return Object.keys(stocks).filter(isCompanyEquitySymbol).sort().slice(0, 25).join(',');
}

export default function UnusualOptionsTab({
  stocks,
  onSelectTicker,
  tickerQuery = '',
  minPrice = 0,
  refreshSignal = 0,
}: UnusualOptionsTabProps) {
  const symbolsKey = useMemo(() => buildUnusualOptionsSymbolsKey(stocks), [stocks]);
  const [include0dte, setInclude0dte] = useState(false);
  const [data, setData] = useState<UnusualOptionsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runScan = useCallback(async () => {
    if (!symbolsKey) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        symbols: symbolsKey,
        include0dte: String(include0dte),
      });
      const res = await fetch(`/api/options/unusual?${qs}`);
      const json = (await res.json()) as UnusualOptionsResponse;
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setData(json);
    } catch (err: any) {
      setError(err?.message || 'Failed to scan unusual options.');
    } finally {
      setLoading(false);
    }
  }, [symbolsKey, include0dte]);

  useEffect(() => {
    runScan();
  }, [runScan, refreshSignal]);

  // Poll progressively while the server reports an active scan
  useEffect(() => {
    if (!data?.scanning) return;
    const id = window.setTimeout(() => {
      runScan();
    }, 1500);
    return () => window.clearTimeout(id);
  }, [data, runScan]);

  const query = tickerQuery.trim().toUpperCase();
  const matchesFilters = useCallback(
    (r: UnusualOptionRow) => {
      if (query && !r.underlying.toUpperCase().includes(query) && !r.symbol.toUpperCase().includes(query)) {
        return false;
      }
      if (minPrice > 0) {
        const spot = stocks[r.underlying]?.price;
        if (typeof spot !== 'number' || !Number.isFinite(spot) || spot < minPrice) {
          return false;
        }
      }
      return true;
    },
    [query, minPrice, stocks],
  );

  const visibleNewRows = useMemo(() => (data?.new_rows ?? []).filter(matchesFilters), [data, matchesFilters]);
  const visibleRatioRows = useMemo(() => (data?.ratio_rows ?? []).filter(matchesFilters), [data, matchesFilters]);

  const renderRow = (r: UnusualOptionRow) => (
    <tr
      key={r.symbol}
      onClick={() => onSelectTicker(r.underlying)}
      className="border-b border-[#181818] hover:bg-[#141414] cursor-pointer text-xs tabular-nums"
    >
      <td className="py-1.5 px-2 font-bold text-[#ff9900]">{r.underlying}</td>
      <td className="py-1.5 px-2 text-zinc-200 whitespace-nowrap">{formatHiloSessionDate(r.expiration_date)}</td>
      <td className="py-1.5 px-2 text-right text-zinc-200">{formatDash(r.strike, r.strike % 1 === 0 ? 0 : 2)}</td>
      <td className={`py-1.5 px-2 text-center font-bold ${r.type === 'call' ? 'text-green-400' : 'text-red-400'}`}>
        {r.type === 'call' ? 'C' : 'P'}
      </td>
      <td className="py-1.5 px-2 text-right text-zinc-100">{formatIntDash(r.volume)}</td>
      <td className="py-1.5 px-2 text-right text-zinc-300">{formatIntDash(r.open_interest)}</td>
      <td className="py-1.5 px-2 text-right font-bold text-[#ff9900]">
        {r.is_new ? (
          <span className="px-1.5 py-0.5 rounded border border-sky-500/60 bg-sky-950/40 text-sky-300 text-xs font-bold">
            NEW
          </span>
        ) : (
          r.display_vol_oi
        )}
      </td>
      <td className="py-1.5 px-2 text-right text-zinc-200">{r.mid !== null ? `$${formatDash(r.mid, 2)}` : '--'}</td>
      <td className="py-1.5 px-2 text-right text-zinc-200">{r.iv !== null ? formatPctDash(r.iv, 1) : '--'}</td>
    </tr>
  );

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-2 font-mono text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border border-[#222] rounded bg-[#080808]">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setInclude0dte((v) => !v)}
            className={`px-2 py-1 rounded border text-xs font-bold uppercase tracking-wider cursor-pointer ${
              include0dte
                ? 'border-[#ff9900] bg-amber-950/30 text-[#ff9900]'
                : 'border-[#3a3a3a] bg-black text-zinc-300 hover:border-[#ff9900]'
            }`}
          >
            {include0dte ? '0DTE Included' : 'Include 0DTE'}
          </button>
          <span className="text-zinc-400">Indicative · delayed 15 min</span>
          <span className="text-zinc-400">
            OI as of <span className="text-zinc-200">{formatHiloSessionDate(data?.open_interest_date)}</span>
          </span>
          {data?.scanning && (
            <span className="text-[#ff9900] font-bold uppercase tracking-wider">
              {data.scanned_symbols} / {data.total_symbols ?? data.scanned_symbols} SCANNED
            </span>
          )}
        </div>
        <span className="text-zinc-400 uppercase tracking-wider">
          {data?.as_of ? formatUpdatedStamp(data.as_of) : 'UPDATED: —'}
        </span>
      </div>

      <div className="flex-1 overflow-auto min-h-0 border border-[#222] rounded bg-black">
        {loading && !data ? (
          <div className="py-16 text-center text-[#ff9900] uppercase tracking-wider">
            Scanning tracked equities for unusual options...
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center h-56 gap-2 text-zinc-300 p-4 text-center">
            <AlertTriangle className="w-6 h-6 text-amber-500" />
            <span className="text-white font-bold">UNUSUAL OPTIONS UNAVAILABLE</span>
            <p className="text-xs text-zinc-400 max-w-md">{error}</p>
          </div>
        ) : (
          <table className="w-full min-w-[680px] border-collapse">
            <thead className="sticky top-0 z-10 bg-[#0d0d0d] border-b border-[#2a2a2a] text-xs uppercase text-zinc-400">
              <tr>
                <th className="py-2 px-2 text-left">Ticker</th>
                <th className="py-2 px-2 text-left">Expiry</th>
                <th className="py-2 px-2 text-right">Strike</th>
                <th className="py-2 px-2 text-center">C/P</th>
                <th className="py-2 px-2 text-right">Volume</th>
                <th className="py-2 px-2 text-right">OI</th>
                <th className="py-2 px-2 text-right">Vol/OI</th>
                <th className="py-2 px-2 text-right">Mid</th>
                <th className="py-2 px-2 text-right">IV</th>
              </tr>
            </thead>
            <tbody>
              {visibleNewRows.length > 0 && (
                <>
                  <tr className="bg-[#0a0a0a] border-b border-[#222]">
                    <td colSpan={9} className="py-1 px-2 text-xs font-bold uppercase tracking-wider text-sky-300">
                      NEW ({visibleNewRows.length})
                    </td>
                  </tr>
                  {visibleNewRows.map(renderRow)}
                </>
              )}
              {visibleRatioRows.length > 0 && (
                <>
                  <tr className="bg-[#0a0a0a] border-b border-[#222]">
                    <td colSpan={9} className="py-1 px-2 text-xs font-bold uppercase tracking-wider text-[#ff9900]">
                      Elevated Vol / OI ({visibleRatioRows.length})
                    </td>
                  </tr>
                  {visibleRatioRows.map(renderRow)}
                </>
              )}
              {data?.scanning && (
                <>
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <tr key={`skel-${idx}`} className="border-b border-[#181818]">
                      <td colSpan={9} className="py-2 px-2">
                        <Skeleton className="h-3 w-full bg-zinc-800/60" />
                      </td>
                    </tr>
                  ))}
                </>
              )}
              {data && !data.scanning && visibleNewRows.length === 0 && visibleRatioRows.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-zinc-400">
                    No unusual options flagged across {data.scanned_symbols} tracked equities.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
