import React, { useState } from 'react';
import { FundamentalsChartCard } from './FundamentalsPanel';
import type { FundamentalsPeriodType } from '../utils/fundamentalsCards';
import type { QiFundamentalsPayload } from '../utils/qiFundamentals';

export type { QiFundamentalsPayload };

export const QiFundamentalsBlock: React.FC<{
  payload: QiFundamentalsPayload;
  onChangePeriodType: (ticker: string, periodType: FundamentalsPeriodType) => Promise<void>;
  onOpenInFnd: (ticker: string) => void;
}> = ({ payload, onChangePeriodType, onOpenInFnd }) => {
  const [loading, setLoading] = useState(false);
  const [errorInfo, setErrorInfo] = useState<{ message: string; periodType: FundamentalsPeriodType } | null>(null);

  const handleToggle = async (next: FundamentalsPeriodType, isRetry = false) => {
    if (loading || (!isRetry && next === payload.periodType)) return;
    setLoading(true);
    setErrorInfo(null);
    try {
      await onChangePeriodType(payload.ticker, next);
    } catch (err: any) {
      setErrorInfo({
        message: err?.message || `Couldn't load ${next} fundamentals.`,
        periodType: next,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3 font-mono text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#333]">
        <span className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">
          {payload.ticker} · FUNDAMENTALS ({payload.periodType.toUpperCase()})
        </span>
        <div className="flex items-center gap-1.5">
          {(['annual', 'quarterly'] as const).map((pt) => (
            <button
              key={pt}
              type="button"
              disabled={loading}
              aria-pressed={payload.periodType === pt}
              onClick={() => handleToggle(pt)}
              className={`px-2 py-0.5 rounded text-xs font-bold uppercase border transition-colors cursor-pointer ${
                payload.periodType === pt
                  ? 'bg-[#1a1205] text-[#ff9900] border-[#ff9900]'
                  : 'bg-black text-zinc-400 border-[#333] hover:text-white hover:border-zinc-500'
              }`}
            >
              {pt.toUpperCase()}
            </button>
          ))}
          <button
            type="button"
            disabled={loading}
            title={`Run FND ${payload.ticker} in the terminal`}
            aria-label={`Run FND ${payload.ticker} in the terminal`}
            onClick={() => onOpenInFnd(payload.ticker)}
            className="px-2 py-0.5 rounded text-xs font-bold uppercase border border-[#333] bg-black text-zinc-300 hover:text-white hover:border-[#ff9900] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            FND {payload.ticker}
          </button>
        </div>
      </div>

      <div className={`space-y-3 transition-opacity ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
        {payload.cards.map((card, idx) => (
          <div key={`${card.id}-${idx}`} className="space-y-1.5">
            {card.hasData && payload.periods.length > 0 ? (
              <FundamentalsChartCard
                cardId={card.id}
                periods={payload.periods}
                periodType={payload.periodType}
                symbol={payload.ticker}
                readOnly
                domId={`qi-${payload.ticker}-${card.id}-${idx}`}
              />
            ) : (
              <div className="rounded border border-[#333] bg-[#050505] p-3 text-xs text-zinc-400">
                {card.caption}
              </div>
            )}
            {card.hasData && (
              <div className="text-xs text-zinc-300 leading-relaxed px-0.5">
                {card.caption}
              </div>
            )}
          </div>
        ))}
      </div>
      {errorInfo && (
        <div role="alert" className="flex items-center justify-between gap-2 text-xs text-red-400">
          <span className="truncate">{errorInfo.message}</span>
          <button
            type="button"
            onClick={() => handleToggle(errorInfo.periodType, true)}
            className="px-1.5 py-0.5 rounded border border-red-500/50 text-red-300 hover:text-white hover:border-red-400 font-bold uppercase cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
};
