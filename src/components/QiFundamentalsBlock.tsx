import React, { useState } from 'react';
import { FundamentalsChartCard } from './FundamentalsPanel';
import { QiBlockButton } from './QiBlockButton';
import { QiTickerBlockHeader } from './QiTickerBlockHeader';
import type { FundamentalsPeriodType } from '../utils/fundamentalsCards';
import type { QiFundamentalsPayload } from '../utils/qiFundamentals';

export type { QiFundamentalsPayload };

export const QiFundamentalsBlock: React.FC<{
  payload: QiFundamentalsPayload;
  onChangePeriodType: (ticker: string, periodType: FundamentalsPeriodType) => Promise<void>;
  onOpenInFnd: (ticker: string) => void;
  onOpenCommand?: (command: string) => void;
}> = ({ payload, onChangePeriodType, onOpenInFnd, onOpenCommand }) => {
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
      <QiTickerBlockHeader
        ticker={payload.ticker}
        name={(payload as { name?: string | null }).name}
        exchange={(payload as { exchange?: string | null }).exchange}
        disabled={loading}
        onOpenCommand={onOpenCommand ?? ((cmd) => {
          if (cmd.startsWith('FND ')) onOpenInFnd(payload.ticker);
        })}
        controls={
          <div className="flex items-center gap-1.5 mr-1">
            {(['annual', 'quarterly'] as const).map((pt) => (
              <QiBlockButton
                key={pt}
                variant="toggle"
                active={payload.periodType === pt}
                disabled={loading}
                aria-pressed={payload.periodType === pt}
                onClick={() => handleToggle(pt)}
              >
                {pt.toUpperCase()}
              </QiBlockButton>
            ))}
          </div>
        }
      />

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
