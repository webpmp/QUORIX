import React, { useEffect, useMemo, useState } from 'react';
import CompanyLogo, { isCompanyEquitySymbol } from './CompanyLogo';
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

function OiBarChart({ data }: { data: ReturnType<typeof buildOiByStrikeSeries> }) {
  if (!data.length) {
    return <div className="text-xs text-zinc-500 py-8 text-center">No open interest data for this expiration.</div>;
  }
  const maxOi = Math.max(1, ...data.flatMap((d) => [d.callOi ?? 0, d.putOi ?? 0]));
  const w = 420;
  const h = 130;
  const padL = 36;
  const padB = 22;
  const plotW = w - padL - 8;
  const plotH = h - padB - 8;
  const step = plotW / data.length;
  const barW = Math.max(2, step * 0.36);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-36">
      <line x1={padL} y1={plotH + 4} x2={w - 8} y2={plotH + 4} stroke="#333" strokeWidth="1" />
      {data.map((d, i) => {
        const cx = padL + i * step + step / 2;
        const cH = d.callOi !== null ? (d.callOi / maxOi) * plotH : 0;
        const pH = d.putOi !== null ? (d.putOi / maxOi) * plotH : 0;
        const showLabel = data.length <= 10 || i % Math.ceil(data.length / 8) === 0;
        return (
          <g key={d.strike}>
            {d.callOi !== null && (
              <rect x={cx - barW - 0.5} y={plotH + 4 - cH} width={barW} height={cH} fill="#22c55e" opacity="0.85">
                <title>{`Strike ${d.strike} Call OI: ${d.callOi.toLocaleString()}`}</title>
              </rect>
            )}
            {d.putOi !== null && (
              <rect x={cx + 0.5} y={plotH + 4 - pH} width={barW} height={pH} fill="#ef4444" opacity="0.85">
                <title>{`Strike ${d.strike} Put OI: ${d.putOi.toLocaleString()}`}</title>
              </rect>
            )}
            {showLabel && (
              <text x={cx} y={h - 6} fontSize="8" fill="#888" textAnchor="middle">
                {d.strike}
              </text>
            )}
          </g>
        );
      })}
      <text x={padL - 4} y={12} fontSize="8" fill="#888" textAnchor="end">
        {maxOi >= 1000 ? `${(maxOi / 1000).toFixed(1)}k` : maxOi}
      </text>
    </svg>
  );
}

function IvSkewChart({ data }: { data: ReturnType<typeof buildIvSkewSeries> }) {
  if (!data.length) {
    return <div className="text-xs text-zinc-500 py-8 text-center">No usable IV quotes for this expiration.</div>;
  }
  const vals = data.flatMap((d) => [d.callIv, d.putIv]).filter((v): v is number => v !== null);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(0.05, maxV - minV);
  const w = 420;
  const h = 130;
  const padL = 36;
  const padB = 22;
  const plotW = w - padL - 8;
  const plotH = h - padB - 8;

  const xOf = (i: number) => (data.length === 1 ? padL + plotW / 2 : padL + (i / (data.length - 1)) * plotW);
  const yOf = (v: number) => plotH + 4 - ((v - minV) / span) * plotH;

  const callPts = data
    .map((d, i) => (d.callIv !== null ? `${xOf(i)},${yOf(d.callIv)}` : null))
    .filter(Boolean)
    .join(' ');
  const putPts = data
    .map((d, i) => (d.putIv !== null ? `${xOf(i)},${yOf(d.putIv)}` : null))
    .filter(Boolean)
    .join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-36">
      <line x1={padL} y1={plotH + 4} x2={w - 8} y2={plotH + 4} stroke="#333" strokeWidth="1" />
      {callPts && <polyline fill="none" stroke="#22c55e" strokeWidth="1.5" points={callPts} />}
      {putPts && <polyline fill="none" stroke="#ff9900" strokeWidth="1.5" points={putPts} />}
      {data.map((d, i) => {
        const showLabel = data.length <= 8 || i % Math.ceil(data.length / 6) === 0;
        return showLabel ? (
          <text key={d.strike} x={xOf(i)} y={h - 6} fontSize="8" fill="#888" textAnchor="middle">
            {d.strike}
          </text>
        ) : null;
      })}
      <text x={padL - 4} y={12} fontSize="8" fill="#888" textAnchor="end">
        {(maxV * 100).toFixed(0)}%
      </text>
      <text x={padL - 4} y={plotH + 4} fontSize="8" fill="#888" textAnchor="end">
        {(minV * 100).toFixed(0)}%
      </text>
    </svg>
  );
}

function IvTermChart({ data }: { data: ReturnType<typeof buildIvTermStructureSeries> }) {
  if (!data.length) {
    return <div className="text-xs text-zinc-500 py-8 text-center">No usable ATM IV term structure data.</div>;
  }
  const vals = data.map((d) => d.atmIv);
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(0.05, maxV - minV);
  const w = 420;
  const h = 130;
  const padL = 36;
  const padB = 22;
  const plotW = w - padL - 8;
  const plotH = h - padB - 8;

  const xOf = (i: number) => (data.length === 1 ? padL + plotW / 2 : padL + (i / (data.length - 1)) * plotW);
  const yOf = (v: number) => plotH + 4 - ((v - minV) / span) * plotH;
  const pts = data.map((d, i) => `${xOf(i)},${yOf(d.atmIv)}`).join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-36">
      <line x1={padL} y1={plotH + 4} x2={w - 8} y2={plotH + 4} stroke="#333" strokeWidth="1" />
      <polyline fill="none" stroke="#38bdf8" strokeWidth="1.5" points={pts} />
      {data.map((d, i) => {
        const showLabel = data.length <= 8 || i % Math.ceil(data.length / 6) === 0;
        return (
          <g key={d.expiration_date}>
            <circle cx={xOf(i)} cy={yOf(d.atmIv)} r="2.5" fill={d.source === 'computed' ? '#ff9900' : '#38bdf8'}>
              <title>{`${d.expiration_date} (${d.dte}d): ${(d.atmIv * 100).toFixed(1)}% [${d.source}]`}</title>
            </circle>
            {showLabel && (
              <text x={xOf(i)} y={h - 6} fontSize="8" fill="#888" textAnchor="middle">
                {`${d.dte}d`}
              </text>
            )}
          </g>
        );
      })}
      <text x={padL - 4} y={12} fontSize="8" fill="#888" textAnchor="end">
        {(maxV * 100).toFixed(0)}%
      </text>
      <text x={padL - 4} y={plotH + 4} fontSize="8" fill="#888" textAnchor="end">
        {(minV * 100).toFixed(0)}%
      </text>
    </svg>
  );
}

function renderIvCell(c: OptionContractRecord | null) {
  if (!c || c.iv === null) return <span className="text-zinc-600">—</span>;
  const isComputed = c.iv_source === 'computed';
  return (
    <span
      className={isComputed ? 'text-sky-300' : 'text-zinc-200'}
      title={isComputed ? 'Computed via BSM from usable mid quote' : 'Provider IV'}
    >
      {formatPctDash(c.iv, 1)}
      {isComputed && <sup className="ml-0.5 text-[9px] text-[#ff9900]">c</sup>}
    </span>
  );
}

function renderDeltaCell(c: OptionContractRecord | null) {
  if (!c || c.delta === null) return <span className="text-zinc-600">—</span>;
  const isComputed = c.greeks_source === 'computed';
  return (
    <span
      className={isComputed ? 'text-sky-300' : 'text-zinc-200'}
      title={isComputed ? 'Computed via BSM from usable mid quote' : 'Provider delta'}
    >
      {formatDash(c.delta, 2)}
      {isComputed && <sup className="ml-0.5 text-[9px] text-[#ff9900]">c</sup>}
    </span>
  );
}

function renderVolumeCell(c: OptionContractRecord | null) {
  if (!c) return <span className="text-zinc-600">—</span>;
  if (c.volume === null) {
    const title = c.volume_is_stale
      ? `Prior session (${c.volume_date}): ${c.prior_volume?.toLocaleString() ?? '—'} (excluded from today)`
      : 'No volume reported today';
    return (
      <span className="text-zinc-600" title={title}>
        —
      </span>
    );
  }
  return <span className="text-zinc-200">{formatIntDash(c.volume)}</span>;
}

export default function OptionsScreen({ ticker, companyName, exchange }: OptionsScreenProps) {
  const cleanTicker = (ticker || '').trim().toUpperCase();
  const [data, setData] = useState<OptionChainApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedExpiry, setSelectedExpiry] = useState<string | null>(null);
  const [showAllStrikes, setShowAllStrikes] = useState(false);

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
  const oiSeries = useMemo(() => buildOiByStrikeSeries(visibleContracts), [visibleContracts]);
  const skewSeries = useMemo(() => buildIvSkewSeries(visibleContracts), [visibleContracts]);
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

      {/* Row A: spot price left; UPDATED <time> right */}
      <div className="px-3 py-1.5 border-b border-[#1f2329] flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-zinc-200 tabular-nums font-bold">
          Spot: {data?.underlying_spot != null ? `$${formatDash(data.underlying_spot, 2)}` : '—'}
        </span>
        <span className="text-zinc-400 text-[11px] uppercase tracking-wider">
          {data?.underlying_spot_as_of ? formatUpdatedStamp(data.underlying_spot_as_of) : 'UPDATED: —'}
        </span>
      </div>

      {/* Row B: single combined badge + Open interest as of <date> */}
      <div className="px-3 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
        <span className="px-2 py-0.5 rounded border border-amber-600/60 bg-amber-950/40 text-amber-300 text-[10px] font-bold uppercase tracking-wider">
          Indicative · Spot live · Options delayed 15 min
        </span>
        <span className="text-zinc-400">
          Open interest as of <span className="text-zinc-200">{formatHiloSessionDate(data?.open_interest_date)}</span>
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
      {/* Header */}
      {headerBlock}

      {/* Controls + Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-4 border border-[#2a2a2a] bg-[#080808] rounded p-2.5 flex flex-wrap items-center gap-2">
          <label htmlFor="options-expiry-select" className="text-[11px] text-zinc-400 uppercase tracking-wider">
            Expiry
          </label>
          <select
            id="options-expiry-select"
            value={selectedExpiry ?? ''}
            onChange={(e) => setSelectedExpiry(e.target.value)}
            className="bg-black border border-[#3a3a3a] rounded px-2 py-1 text-xs text-zinc-100 focus:outline-none focus:border-[#ff9900]"
          >
            {data.expirations.map((e) => (
              <option key={e.expiration_date} value={e.expiration_date}>
                {formatHiloSessionDate(e.expiration_date)} ({e.dte}d)
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowAllStrikes((v) => !v)}
            className="ml-auto px-2 py-1 rounded border border-[#3a3a3a] bg-black hover:border-[#ff9900] text-[11px] text-zinc-200"
          >
            {showAllStrikes ? 'Within ±10%' : 'Show all strikes'}
          </button>
        </div>

        <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="border border-[#2a2a2a] bg-[#080808] rounded px-3 py-2">
            <div className="text-[10px] text-zinc-400 uppercase tracking-wider">Expected Move (Est.)</div>
            <div className="text-sm font-bold text-[#ff9900] tabular-nums">
              {em?.value !== null && em?.value !== undefined
                ? `±$${formatDash(em.value, 2)} (${formatDash(em.percent_of_spot, 2)}%)`
                : '—'}
            </div>
            <div className="text-[10px] text-zinc-500">ATM straddle × 0.85</div>
          </div>

          <div className="border border-[#2a2a2a] bg-[#080808] rounded px-3 py-2">
            <div className="text-[10px] text-zinc-400 uppercase tracking-wider">P/C Volume Ratio</div>
            <div className="text-sm font-bold text-zinc-100 tabular-nums">
              {pcv?.value !== null && pcv?.value !== undefined ? formatDash(pcv.value, 2) : '—'}
            </div>
            <div className="text-[10px] text-zinc-500">
              {pcv ? `incl ${pcv.included_contracts} · excl ${pcv.excluded_contracts}` : '—'}
            </div>
          </div>

          <div className="border border-[#2a2a2a] bg-[#080808] rounded px-3 py-2">
            <div className="text-[10px] text-zinc-400 uppercase tracking-wider">P/C OI Ratio</div>
            <div className="text-sm font-bold text-zinc-100 tabular-nums">
              {pco?.value !== null && pco?.value !== undefined ? formatDash(pco.value, 2) : '—'}
            </div>
            <div className="text-[10px] text-zinc-500">
              {pco ? `incl ${pco.included_contracts} · excl ${pco.excluded_contracts}` : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="border border-[#2a2a2a] bg-[#080808] rounded p-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-400 mb-1">
            <span>OI by Strike</span>
            <span className="text-zinc-500">
              <span className="text-green-400">Call</span> / <span className="text-red-400">Put</span>
            </span>
          </div>
          <OiBarChart data={oiSeries} />
        </div>

        <div className="border border-[#2a2a2a] bg-[#080808] rounded p-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-400 mb-1">
            <span>IV Skew</span>
            <span className="text-zinc-500">
              <span className="text-green-400">Call</span> / <span className="text-[#ff9900]">Put</span>
            </span>
          </div>
          <IvSkewChart data={skewSeries} />
        </div>

        <div className="border border-[#2a2a2a] bg-[#080808] rounded p-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-400 mb-1">
            <span>IV Term Structure</span>
            <span className="text-zinc-500">ATM usable</span>
          </div>
          <IvTermChart data={termSeries} />
        </div>
      </div>

      {/* Chain Table */}
      <div className="border border-[#2a2a2a] bg-[#080808] rounded overflow-hidden">
        <div className="px-3 py-1.5 border-b border-[#222] flex items-center justify-between text-[10px] text-zinc-400">
          <span className="uppercase tracking-wider">
            Chain · {rows.length} {rows.length === 1 ? 'strike' : 'strikes'} {!showAllStrikes ? '(within ±10% of spot)' : '(all strikes)'}
          </span>
          <span>
            <span className="text-sky-300">value</span>
            <sup className="text-[#ff9900] ml-0.5">c</sup> = computed BSM · <span className="text-zinc-600">—</span> = missing/stale
          </span>
        </div>
        <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
          <table className="w-full text-[11px] tabular-nums border-collapse">
            <thead className="sticky top-0 z-10 bg-[#0d0d0d]">
              <tr className="border-b border-[#222] text-[10px] uppercase text-zinc-400 bg-[#0d0d0d]">
                <th colSpan={7} className="py-1 text-center text-green-400 border-r border-[#2a2a2a]">
                  Calls
                </th>
                <th className="py-1 px-2 text-center text-[#ff9900] border-r border-[#2a2a2a]">Strike</th>
                <th colSpan={7} className="py-1 text-center text-red-400">
                  Puts
                </th>
              </tr>
              <tr className="border-b border-[#2a2a2a] text-[10px] text-zinc-500 bg-[#0a0a0a]">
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
                  <td colSpan={15} className="py-6 text-center text-zinc-500">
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
                      <td className={`py-1 px-1.5 text-right ${c && !c.quote_usable ? 'text-zinc-600' : 'text-zinc-200'}`}>
                        {formatDash(c?.bid)}
                      </td>
                      <td className={`py-1 px-1.5 text-right ${c && !c.quote_usable ? 'text-zinc-600' : 'text-zinc-200'}`}>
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

                      <td className={`py-1 px-1.5 text-right ${p && !p.quote_usable ? 'text-zinc-600' : 'text-zinc-200'}`}>
                        {formatDash(p?.bid)}
                      </td>
                      <td className={`py-1 px-1.5 text-right ${p && !p.quote_usable ? 'text-zinc-600' : 'text-zinc-200'}`}>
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
    </div>
  );
}
