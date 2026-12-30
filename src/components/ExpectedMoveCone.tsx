import React, { useEffect, useMemo, useState } from 'react';
import { calcAtmExpectedMove } from '../utils/optionsPayoff';
import { findAtmStrike, formatDash, type OptionChainApiResponse } from '../utils/optionsAnalytics';
import { formatHiloSessionDate } from '../utils/hiloTakeaway';
import { formatUpdatedStamp } from '../utils/qiNewsUtils';
import TerminalSelect from './TerminalSelect';

interface ExpectedMoveConeProps {
  ticker: string;
}

export function selectDefaultBandExpiry(expirations: Array<{ expiration_date: string; dte: number }>): string | null {
  if (!expirations.length) return null;
  const monthPlus = expirations.filter((e) => e.dte >= 30).sort((a, b) => a.dte - b.dte);
  if (monthPlus.length > 0) return monthPlus[0].expiration_date;
  const weekPlus = expirations.filter((e) => e.dte >= 7).sort((a, b) => a.dte - b.dte);
  if (weekPlus.length > 0) return weekPlus[0].expiration_date;
  const future = expirations.filter((e) => e.dte >= 1).sort((a, b) => a.dte - b.dte);
  if (future.length > 0) return future[0].expiration_date;
  return expirations[0].expiration_date;
}

export default function ExpectedMoveCone({ ticker }: ExpectedMoveConeProps) {
  const cleanTicker = (ticker || '').trim().toUpperCase();
  const [data, setData] = useState<OptionChainApiResponse | null>(null);
  const [selectedExpiry, setSelectedExpiry] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!cleanTicker) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/options/chain?symbol=${encodeURIComponent(cleanTicker)}`)
      .then(async (res) => {
        const json = (await res.json()) as OptionChainApiResponse;
        if (!res.ok || !json.success) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        return json;
      })
      .then((json) => {
        if (cancelled) return;
        setData(json);
        setSelectedExpiry(selectDefaultBandExpiry(json.expirations));
      })
      .catch((err: any) => {
        if (cancelled) return;
        setData(null);
        setError(err?.message || 'Unable to load expected move.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cleanTicker]);

  const em = useMemo(() => {
    if (!data || !selectedExpiry || data.underlying_spot === null) return null;
    const expContracts = data.contracts.filter((c) => c.expiration_date === selectedExpiry);
    const atmStrike = findAtmStrike(expContracts, data.underlying_spot);
    if (atmStrike === null) {
      return calcAtmExpectedMove(data.underlying_spot, null, null, null, null);
    }
    const call = expContracts.find((c) => c.strike === atmStrike && c.type === 'call');
    const put = expContracts.find((c) => c.strike === atmStrike && c.type === 'put');
    return calcAtmExpectedMove(
      data.underlying_spot,
      call?.bid ?? null,
      call?.ask ?? null,
      put?.bid ?? null,
      put?.ask ?? null,
    );
  }, [data, selectedExpiry]);

  const activeExp = useMemo(
    () => data?.expirations.find((e) => e.expiration_date === selectedExpiry) ?? null,
    [data, selectedExpiry],
  );

  return (
    <div className="rounded border border-[#2a2a2a] bg-[#080808] p-2.5 font-mono text-xs space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-bold text-[#ff9900] uppercase tracking-wider">Expected-Move Cone</span>
          {data && data.expirations.length > 0 && (
            <TerminalSelect
              id="gp-expected-move-expiry"
              sizeVariant="sm"
              value={selectedExpiry ?? ''}
              onChange={(e) => setSelectedExpiry(e.target.value)}
              aria-label="Select expected move expiration date"
            >
              {data.expirations.map((e) => (
                <option key={e.expiration_date} value={e.expiration_date}>
                  {formatHiloSessionDate(e.expiration_date)} ({e.dte}d)
                </option>
              ))}
            </TerminalSelect>
          )}
          <span className="text-zinc-400">Market-implied move size (not a forecast)</span>
        </div>
        <span className="text-zinc-400 uppercase tracking-wider">
          {data?.as_of ? formatUpdatedStamp(data.as_of) : 'UPDATED: —'}
        </span>
      </div>

      {loading && !data ? (
        <div className="py-4 text-center text-zinc-400">Loading expected move for {cleanTicker}...</div>
      ) : error ? (
        <div className="py-3 text-amber-400">Expected move unavailable: {error}</div>
      ) : !em || em.status !== 'ok' || em.move === null || em.low === null || em.high === null || data?.underlying_spot === null ? (
        <div className="py-3 text-amber-400">
          Expected move unavailable for this expiry (ATM call or put quote is missing, zero-bid, or crossed).
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs tabular-nums">
            <span>
              <span className="text-zinc-400 uppercase mr-1">Move</span>
              <span className="font-bold text-[#ff9900]">±${formatDash(em.move, 2)} ({formatDash(em.percent, 1)}%)</span>
            </span>
            <span>
              <span className="text-zinc-400 uppercase mr-1">Range</span>
              <span className="font-bold text-zinc-100">
                ${formatDash(em.low, 2)} – ${formatDash(em.high, 2)}
              </span>
            </span>
            <span>
              <span className="text-zinc-400 uppercase mr-1">Spot</span>
              <span className="text-zinc-200">${formatDash(data!.underlying_spot, 2)}</span>
            </span>
            {activeExp && (
              <span className="text-zinc-400">
                {formatHiloSessionDate(activeExp.expiration_date)} ({activeExp.dte}d)
              </span>
            )}
          </div>

          <svg viewBox="0 0 640 96" className="w-full h-24 block">
            {/* Past anchor line */}
            <line x1="24" y1="48" x2="180" y2="48" stroke="#52525b" strokeWidth="1.5" strokeDasharray="3 3" />
            {/* Cone polygon */}
            <polygon points="180,48 560,16 560,80" fill="#38bdf8" opacity="0.14" />
            <line x1="180" y1="48" x2="560" y2="16" stroke="#38bdf8" strokeWidth="1.75" />
            <line x1="180" y1="48" x2="560" y2="80" stroke="#38bdf8" strokeWidth="1.75" />
            <line x1="180" y1="48" x2="560" y2="48" stroke="#52525b" strokeWidth="1" strokeDasharray="2 3" />
            <circle cx="180" cy="48" r="4" fill="#ff9900" />
            <text x="180" y="34" fontSize="11" fill="#ff9900" textAnchor="middle">
              Spot ${formatDash(data!.underlying_spot, 2)}
            </text>
            <text x="568" y="20" fontSize="11" fill="#38bdf8" textAnchor="start">
              ${formatDash(em.high, 2)}
            </text>
            <text x="568" y="52" fontSize="11" fill="#a1a1aa" textAnchor="start">
              ±${formatDash(em.move, 2)}
            </text>
            <text x="568" y="84" fontSize="11" fill="#38bdf8" textAnchor="start">
              ${formatDash(em.low, 2)}
            </text>
          </svg>
        </div>
      )}
    </div>
  );
}
