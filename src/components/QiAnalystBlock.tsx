import React from 'react';
import { QiBlockButton } from './QiBlockButton';
import { QiTickerBlockHeader } from './QiTickerBlockHeader';
import { CompanyLogo } from './CompanyLogo';
import {
  AnrMetricBox,
  AnrBoxFooter,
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
  onOpenCommand?: (command: string) => void;
  compact?: boolean;
}> = ({ item, onOpenInAnr, onOpenCommand, compact = false }) => {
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
    <div className={compact ? 'space-y-2.5 font-mono text-[13px]' : 'space-y-3 font-mono text-[13px]'}>
      {compact ? (
        <div className="flex items-center gap-2 pb-1.5 border-b border-[#333] min-w-0">
          <CompanyLogo symbol={item.ticker} size={32} className="shrink-0" />
          <span className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-[#ff9900] shrink-0">
            {item.ticker}
          </span>
          {(item as { name?: string | null }).name && (
            <>
              <span className="text-zinc-500 shrink-0">|</span>
              <span className="text-xs text-zinc-300 truncate">
                {(item as { name?: string | null }).name}
              </span>
            </>
          )}
        </div>
      ) : (
        <QiTickerBlockHeader
          ticker={item.ticker}
          name={(item as { name?: string | null }).name}
          exchange={(item as { exchange?: string | null }).exchange}
          onOpenCommand={onOpenCommand ?? ((cmd) => {
            if (cmd.startsWith('ANR ')) onOpenInAnr(item.ticker);
          })}
        />
      )}

      <div className={compact ? 'grid grid-cols-2 gap-2.5 w-full' : 'grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3 w-full'}>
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

        {(() => {
          const ext = item as {
            targetMeanPrice?: number | null;
            targetLowPrice?: number | null;
            targetHighPrice?: number | null;
            lastClose?: number | null;
            currentPrice?: number | null;
          };
          if (typeof ext.targetMeanPrice !== 'number' || !Number.isFinite(ext.targetMeanPrice)) {
            return null;
          }
          const meanTarget = ext.targetMeanPrice;
          const rawClose =
            typeof ext.lastClose === 'number' && Number.isFinite(ext.lastClose) && ext.lastClose > 0
              ? ext.lastClose
              : typeof ext.currentPrice === 'number' && Number.isFinite(ext.currentPrice) && ext.currentPrice > 0
                ? ext.currentPrice
                : null;
          const hasClose = rawClose !== null;
          const pct = hasClose ? ((meanTarget - rawClose) / rawClose) * 100 : null;
          const hasLow = typeof ext.targetLowPrice === 'number' && Number.isFinite(ext.targetLowPrice);
          const hasHigh = typeof ext.targetHighPrice === 'number' && Number.isFinite(ext.targetHighPrice);
          const hasRange = hasLow && hasHigh;

          let barNode: React.ReactNode = null;
          let tooltip: string | undefined;

          if (hasRange) {
            const low = Math.min(ext.targetLowPrice as number, ext.targetHighPrice as number);
            const high = Math.max(ext.targetLowPrice as number, ext.targetHighPrice as number);
            const scaleMin = hasClose ? Math.min(low, rawClose) : low;
            const scaleMax = hasClose ? Math.max(high, rawClose) : high;
            const span = scaleMax - scaleMin;
            const pos = (v: number) =>
              span > 0 ? Math.max(0, Math.min(100, ((v - scaleMin) / span) * 100)) : 50;

            const rangeLeft = pos(low);
            const rangeWidth = span > 0 ? Math.max(2, pos(high) - rangeLeft) : 100;
            const meanPct = pos(meanTarget);
            const closePct = hasClose ? pos(rawClose) : null;

            tooltip = [
              `Low $${low.toFixed(2)}`,
              `Mean $${meanTarget.toFixed(2)}`,
              `High $${high.toFixed(2)}`,
              hasClose ? `Close $${rawClose.toFixed(2)}` : null,
            ]
              .filter(Boolean)
              .join(' · ');

            barNode = (
              <div className="relative h-full w-full bg-zinc-800/60" title={tooltip}>
                <div
                  className="absolute top-0 bottom-0 bg-gradient-to-r from-[#ff4444]/60 via-[#ff9900]/70 to-[#00ff00]/70 anr-grow"
                  style={{ left: `${rangeLeft}%`, width: `${rangeWidth}%` }}
                />
                {closePct !== null && (
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-1.5 h-3 rounded-xs bg-[#ff9900] border border-black shadow anr-marker"
                    style={
                      {
                        left: `${closePct}%`,
                        '--anr-left': `${closePct}%`,
                      } as React.CSSProperties
                    }
                    title={`Last Close: $${rawClose.toFixed(2)}`}
                  />
                )}
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2.5 rounded-xs bg-white border border-black shadow anr-marker"
                  style={
                    {
                      left: `${meanPct}%`,
                      '--anr-left': `${meanPct}%`,
                    } as React.CSSProperties
                  }
                  title={`Mean Target: $${meanTarget.toFixed(2)}`}
                />
              </div>
            );
          }

          return (
            <AnrMetricBox
              label="PRICE TARGET"
              value={`$${meanTarget.toFixed(2)}`}
              valueClassName="tabular-nums text-zinc-100"
              title={tooltip}
              footer={
                <AnrBoxFooter
                  caption={
                    pct !== null && hasClose
                      ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}% vs $${rawClose.toFixed(2)}`
                      : 'MEAN TARGET'
                  }
                  bar={barNode}
                />
              }
            />
          );
        })()}
      </div>
    </div>
  );
};

export const QiAnalystBlock: React.FC<{
  payload: QiAnalystPayload;
  onOpenInAnr: (ticker: string) => void;
  onOpenCommand?: (command: string) => void;
}> = ({ payload, onOpenInAnr, onOpenCommand }) => {
  if (!payload.items || payload.items.length === 0) return null;
  const items = payload.items.slice(0, 3);
  if (items.length >= 2) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
        {items.map((item) => (
          <div
            key={item.ticker}
            className="min-w-0 space-y-2.5"
          >
            <QiAnalystCard
              item={item}
              compact
              onOpenInAnr={onOpenInAnr}
              onOpenCommand={onOpenCommand}
            />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {items.map((item) => (
        <QiAnalystCard key={item.ticker} item={item} onOpenInAnr={onOpenInAnr} onOpenCommand={onOpenCommand} />
      ))}
    </div>
  );
};
