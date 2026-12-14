import React from 'react';
import { QiBlockButton } from './QiBlockButton';
import {
  AnrMetricBox,
  AnrBoxFooter,
  RATING_CATEGORIES,
} from '../utils/reportFormatting';
import type { QiAnalystBlockItem, QiAnalystPayload } from '../utils/qiAnalyst';

export type { QiAnalystPayload };

const getTierColorClass = (label: string): string => {
  if (label.includes('BUY')) return 'text-[#00ff00]';
  if (label.includes('SELL')) return 'text-[#ff4444]';
  if (label === 'HOLD') return 'text-[#ff9900]';
  return 'text-zinc-300';
};

const TIER_SEGMENTS = [
  { label: 'STRONG BUY', colorClass: 'bg-[#00ff00]' },
  { label: 'BUY', colorClass: 'bg-[#00ff00]/65' },
  { label: 'HOLD', colorClass: 'bg-[#ff9900]' },
  { label: 'SELL', colorClass: 'bg-[#ff4444]/70' },
  { label: 'STRONG SELL', colorClass: 'bg-[#ff4444]' },
] as const;

const QiAnalystCard: React.FC<{
  item: QiAnalystBlockItem;
  onOpenInAnr: (ticker: string) => void;
}> = ({ item, onOpenInAnr }) => {
  const colorClass = getTierColorClass(item.label);
  const gaugePct = Math.max(0, Math.min(100, ((item.mean - 1) / 4) * 100));
  const { strongBuy: sb, buy: b, hold: h, sell: s, strongSell: ss } = item.counts;
  const distTotal = item.total;

  const yahooTooltip = item.yahooConsensus
    ? `Yahoo consensus: ${item.yahooConsensus.label}${
        item.yahooConsensus.mean !== null || item.yahooConsensus.analystCount !== null
          ? ` (${[
              item.yahooConsensus.mean !== null ? item.yahooConsensus.mean.toFixed(2) : null,
              item.yahooConsensus.analystCount !== null
                ? `${item.yahooConsensus.analystCount} analysts`
                : null,
            ]
              .filter(Boolean)
              .join(', ')})`
          : ''
      }`
    : undefined;

  const recCaption = item.yahooConsensus
    ? `YAHOO: ${item.yahooConsensus.label}`
    : 'CONSENSUS TIER';

  return (
    <div className="space-y-3 font-mono text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#333]">
        <span className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">
          {item.ticker} · ANALYST CONSENSUS
        </span>
        <QiBlockButton
          variant="command"
          title={`Run ANR ${item.ticker} in the terminal`}
          aria-label={`Run ANR ${item.ticker} in the terminal`}
          onClick={() => onOpenInAnr(item.ticker)}
          className="tracking-wider"
        >
          ANR {item.ticker}
        </QiBlockButton>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3 w-full">
        <AnrMetricBox
          label="RECOMMENDATION"
          value={item.label}
          valueClassName={`uppercase tracking-wider ${colorClass}`}
          title={yahooTooltip}
          footer={
            <AnrBoxFooter
              caption={recCaption}
              bar={
                <div className="flex h-full w-full gap-0.5">
                  {TIER_SEGMENTS.map((seg, idx) => (
                    <div
                      key={seg.label}
                      className={`h-full flex-1 anr-fade ${seg.colorClass}`}
                      style={
                        {
                          '--anr-opacity': item.label === seg.label ? 1 : 0.2,
                          '--anr-delay': `${idx * 70}ms`,
                        } as React.CSSProperties
                      }
                    />
                  ))}
                </div>
              }
            />
          }
        />

        <AnrMetricBox
          label="MEAN SCORE"
          value={
            <>
              <span className="tabular-nums">{item.mean.toFixed(2)}</span>
              <span className="text-sm text-zinc-400 font-normal ml-1.5">/ 5</span>
            </>
          }
          valueClassName={colorClass}
          footer={
            <AnrBoxFooter
              caption="LOWER = MORE BULLISH"
              bar={
                <div className="relative h-full w-full bg-gradient-to-r from-[#00ff00] via-[#ff9900] to-[#ff4444]">
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2.5 rounded-xs bg-white border border-black shadow anr-marker"
                    style={
                      {
                        left: `${gaugePct}%`,
                        '--anr-left': `${gaugePct}%`,
                      } as React.CSSProperties
                    }
                  />
                </div>
              }
            />
          }
        />

        <AnrMetricBox
          label="ANALYST COUNT"
          value={item.total}
          valueClassName="tabular-nums text-zinc-100"
          footer={
            <AnrBoxFooter
              caption={`${sb + b} BUY · ${h} HOLD · ${s + ss} SELL`}
              bar={
                distTotal > 0 ? (
                  <div className="flex h-full w-full anr-grow">
                    {[
                      { count: sb, colorClass: 'bg-[#00ff00]' },
                      { count: b, colorClass: 'bg-[#00ff00]/65' },
                      { count: h, colorClass: 'bg-[#ff9900]' },
                      { count: s, colorClass: 'bg-[#ff4444]/70' },
                      { count: ss, colorClass: 'bg-[#ff4444]' },
                    ].map((seg, idx) =>
                      seg.count > 0 ? (
                        <div
                          key={idx}
                          className={`h-full ${seg.colorClass}`}
                          style={{ width: `${(seg.count / distTotal) * 100}%` }}
                        />
                      ) : null
                    )}
                  </div>
                ) : null
              }
            />
          }
        />
      </div>

      {/* CURRENT Rating Breakdown Bars */}
      <div className="p-3 rounded bg-zinc-900/30 border border-[#2a2a2a] space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 border-b border-[#2a2a2a] pb-1">
          CURRENT ({item.total} {item.total === 1 ? 'ANALYST' : 'ANALYSTS'})
        </div>
        {RATING_CATEGORIES.map((cat, cIdx) => {
          const count = item.counts[cat.key];
          const pct = distTotal > 0 ? (count / distTotal) * 100 : 0;
          return (
            <div key={cat.key} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300 uppercase tracking-wide">
                  {cat.label}
                </span>
                <span
                  className={`text-sm font-bold font-mono tabular-nums ${
                    count > 0 ? cat.textClass : 'text-zinc-400'
                  }`}
                >
                  {count}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-xs bg-zinc-900 overflow-hidden">
                {count > 0 && (
                  <div
                    style={
                      {
                        width: `${pct}%`,
                        '--anr-delay': `${cIdx * 80}ms`,
                      } as React.CSSProperties
                    }
                    className={`h-full anr-grow ${cat.barClass}`}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-xs font-sans text-zinc-300 leading-relaxed">
        {item.summaryLine}
        {item.adviceNote ? (
          <span className="block text-zinc-400 italic mt-1">{item.adviceNote}</span>
        ) : null}
      </p>
    </div>
  );
};

export const QiAnalystBlock: React.FC<{
  payload: QiAnalystPayload;
  onOpenInAnr: (ticker: string) => void;
}> = ({ payload, onOpenInAnr }) => {
  if (!payload.items || payload.items.length === 0) return null;
  return (
    <div className="space-y-4">
      {payload.items.slice(0, 3).map((item) => (
        <QiAnalystCard key={item.ticker} item={item} onOpenInAnr={onOpenInAnr} />
      ))}
    </div>
  );
};
