import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { MarketSessionSnapshot } from '../server/marketSessionSnapshot';
import type { MarketSessionFocus } from '../utils/qiQueryClassifier';

export interface QiMarketSessionPayload {
  kind: 'market_session';
  snapshot?: MarketSessionSnapshot;
  summary?: string;
  narrative?: string;
  focus?: MarketSessionFocus;
  isCausal?: boolean;
  cacheHit?: boolean;
  error?: string;
  failedSource?: string;
}

interface QiMarketSessionBlockProps {
  payload: QiMarketSessionPayload;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  onOpenCommand?: (cmd: string) => void;
}

const SHORT_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

function getStatusChipText(snapshot: MarketSessionSnapshot): string {
  const { state, sessionDate } = snapshot.session;
  if (state === 'REGULAR') return 'INTRADAY';
  if (state === 'CLOSED') {
    const [y, m, d] = sessionDate.split('-').map(Number);
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return `CLOSED · ${SHORT_DAYS[wd]} ${sessionDate}`;
  }
  return `${state} (SHOWING ${sessionDate})`;
}

function formatSigned(val: number, decimals = 2): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(decimals)}`;
}

export const QiMarketSessionBlock: React.FC<QiMarketSessionBlockProps> = ({
  payload,
  onRefresh,
  isRefreshing = false,
  onOpenCommand,
}) => {
  if (payload.error || !payload.snapshot) {
    return (
      <div className="rounded border border-red-900/60 bg-zinc-950 p-4 text-zinc-100">
        <div className="mb-1 text-xs font-bold uppercase tracking-wider text-red-400">
          MARKET SESSION
        </div>
        <p className="text-sm text-zinc-200">
          {payload.error || 'Market data unavailable right now.'}
        </p>
        {payload.failedSource && (
          <p className="mt-1 text-xs text-zinc-400">
            Failed source: {payload.failedSource}
          </p>
        )}
      </div>
    );
  }

  const { snapshot, summary, focus } = payload;

  return (
    <div className="rounded border border-zinc-800 bg-zinc-950 p-4 text-zinc-100">
      {/* Header row: MARKET SESSION left, UPDATED + REFRESH right */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-2.5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">
          MARKET SESSION
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-zinc-400">
            UPDATED: {snapshot.session.sessionDate} {snapshot.session.asOfEt}
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              title="Refresh market session"
              className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-[#ff9900] hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>REFRESH</span>
            </button>
          )}
        </div>
      </div>

      {/* Notice line directly under title row when present */}
      {snapshot.notice?.message && (
        <div className="mt-2 text-xs text-zinc-300">
          {snapshot.notice.message}
        </div>
      )}

      {/* 1. Deterministic Summary */}
      {summary && (
        <p className="mt-3 text-sm leading-relaxed text-zinc-100">{summary}</p>
      )}

      {/* 2. Four Major Index Tiles */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {snapshot.indexes.map((idx) => {
          const isFocused = focus?.kind === 'index' && focus.symbol === idx.symbol;
          const isPos = idx.changePercent > 0;
          const isNeg = idx.changePercent < 0;
          const colorCls = isPos
            ? 'text-emerald-400'
            : isNeg
            ? 'text-red-400'
            : 'text-zinc-300';
          return (
            <div
              key={idx.symbol}
              className={`rounded border p-2.5 ${
                isFocused
                  ? 'border-[#ff9900] bg-zinc-900/90'
                  : 'border-zinc-800 bg-zinc-900/40'
              }`}
            >
              <div className="text-xs font-semibold text-zinc-300">{idx.label}</div>
              <div className="mt-1 font-mono text-sm font-bold text-white">
                {idx.price.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <div className={`mt-0.5 font-mono text-xs ${colorCls}`}>
                {formatSigned(idx.change)} ({formatSigned(idx.changePercent)}%)
              </div>
            </div>
          );
        })}
      </div>

      {/* 3. Sector Performance Table (11 sectors, bordered rows) */}
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <span>S&P 500 Sectors</span>
          <span>
            {snapshot.sectorBreadth.advancing} Adv · {snapshot.sectorBreadth.declining} Dec
          </span>
        </div>
        <div className="overflow-x-auto rounded border border-zinc-800">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                <th className="px-2.5 py-1.5 font-medium">Sector</th>
                <th className="px-2.5 py-1.5 font-medium">ETF</th>
                <th className="px-2.5 py-1.5 text-right font-medium">Price</th>
                <th className="px-2.5 py-1.5 text-right font-medium">Chg</th>
                <th className="px-2.5 py-1.5 text-right font-medium">% Chg</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.sectors.map((sec) => {
                const isFocused = focus?.kind === 'sector' && focus.symbol === sec.symbol;
                const pct = sec.changePercent ?? 0;
                const colorCls =
                  !sec.available
                    ? 'text-zinc-500'
                    : pct > 0
                    ? 'text-emerald-400'
                    : pct < 0
                    ? 'text-red-400'
                    : 'text-zinc-300';
                return (
                  <tr
                    key={sec.symbol}
                    className={`border-b border-zinc-800 ${
                      isFocused ? 'bg-[#ff9900]/15' : 'bg-zinc-950'
                    }`}
                  >
                    <td className="px-2.5 py-1.5 font-medium text-zinc-100">{sec.label}</td>
                    <td className="px-2.5 py-1.5 font-mono text-zinc-400">
                      {onOpenCommand ? (
                        <button
                          type="button"
                          onClick={() => onOpenCommand(`GP ${sec.symbol}`)}
                          title={`Open ${sec.symbol} in GP`}
                          className="text-[#3498db] hover:text-[#63b3ed] hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#3498db] rounded-xs"
                        >
                          {sec.symbol}
                        </button>
                      ) : (
                        sec.symbol
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-zinc-200">
                      {sec.available && sec.price !== null ? sec.price.toFixed(2) : 'N/A'}
                    </td>
                    <td className={`px-2.5 py-1.5 text-right font-mono ${colorCls}`}>
                      {sec.available && sec.change !== null ? formatSigned(sec.change) : '—'}
                    </td>
                    <td className={`px-2.5 py-1.5 text-right font-mono font-semibold ${colorCls}`}>
                      {sec.available && sec.changePercent !== null
                        ? `${formatSigned(sec.changePercent)}%`
                        : 'Unavailable'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Indicators Table */}
      <div className="mt-4">
        <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Market Indicators
        </div>
        <div className="overflow-x-auto rounded border border-zinc-800">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 bg-zinc-900/70 text-zinc-400">
                <th className="px-2.5 py-1.5 font-medium">Indicator</th>
                <th className="px-2.5 py-1.5 text-right font-medium">Level</th>
                <th className="px-2.5 py-1.5 text-right font-medium">Change</th>
                <th className="px-2.5 py-1.5 text-right font-medium">As Of</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.indicators.map((ind) => {
                const isYield = ind.kind === 'yield';
                const chgVal = isYield ? ind.changeBps ?? 0 : ind.change ?? 0;
                const colorCls = !ind.available
                  ? 'text-zinc-500'
                  : chgVal > 0
                  ? 'text-emerald-400'
                  : chgVal < 0
                  ? 'text-red-400'
                  : 'text-zinc-300';
                return (
                  <tr key={ind.symbol} className="border-b border-zinc-800 bg-zinc-950">
                    <td className="px-2.5 py-1.5 text-zinc-100">
                      <span className="font-medium">{ind.label}</span>
                      {!ind.sessionAligned && (
                        <span className="ml-1.5 text-xs text-zinc-400">(24h/Futures)</span>
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-zinc-200">
                      {ind.available && ind.value !== null
                        ? isYield
                          ? `${ind.value.toFixed(2)}%`
                          : ind.value.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })
                        : 'Unavailable'}
                    </td>
                    <td className={`px-2.5 py-1.5 text-right font-mono ${colorCls}`}>
                      {!ind.available
                        ? '—'
                        : isYield && ind.changeBps !== null
                        ? `${formatSigned(ind.changeBps, 1)} bps`
                        : ind.change !== null && ind.changePercent !== null
                        ? `${formatSigned(ind.change)} (${formatSigned(ind.changePercent)}%)`
                        : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-zinc-400">
                      {!ind.sessionAligned && snapshot.isHistorical
                        ? 'daily close'
                        : ind.quoteTimeEt || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
