import React from 'react';
import { CompanyIdentityBar } from './CompanyIdentityBar';
import { CompanyLogo } from './CompanyLogo';
import { QiBlockButton } from './QiBlockButton';

export const QI_TICKER_COMMANDS = ['ANR', 'DES', 'FND', 'GP', 'NEWS', 'QTV'] as const;

export interface QiTickerBlockHeaderProps {
  ticker?: string;
  tickers?: string[];
  name?: string | null;
  exchange?: string | null;
  subtitle?: string | null;
  disabled?: boolean;
  controls?: React.ReactNode;
  onOpenCommand?: (command: string) => void;
}

export const QiTickerBlockHeader: React.FC<QiTickerBlockHeaderProps> = ({
  ticker,
  tickers,
  name,
  exchange,
  subtitle,
  disabled = false,
  controls,
  onOpenCommand,
}) => {
  const normalizedTickers = Array.from(
    new Set(
      (tickers && tickers.length > 0 ? tickers : ticker ? [ticker] : [])
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean)
    )
  );

  if (normalizedTickers.length === 0) {
    return null;
  }

  if (normalizedTickers.length >= 2) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 mb-3 border-b border-[#333]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {normalizedTickers.map((sym, idx) => (
            <React.Fragment key={sym}>
              {idx > 0 && (
                <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 px-1">
                  VS
                </span>
              )}
              <span className="inline-flex items-center gap-2 shrink-0">
                <CompanyLogo symbol={sym} size={32} className="shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-[#ff9900]">
                  {sym}
                </span>
              </span>
            </React.Fragment>
          ))}
        </div>
        {controls && (
          <div className="flex flex-wrap items-center gap-1.5">
            {controls}
          </div>
        )}
      </div>
    );
  }

  const sym = normalizedTickers[0];
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#333]">
      <CompanyIdentityBar symbol={sym} name={name} exchange={exchange} subtitle={subtitle} logoSize={32} />
      <div className="flex flex-wrap items-center gap-1.5">
        {controls}
        <div className="flex flex-wrap items-center gap-1">
          {QI_TICKER_COMMANDS.map((cmd) => {
            const fullCmd = `${cmd} ${sym}`;
            return (
              <QiBlockButton
                key={cmd}
                variant="command"
                disabled={disabled}
                title={`Run ${fullCmd} in the terminal`}
                aria-label={`Run ${fullCmd} in the terminal`}
                onClick={() => onOpenCommand?.(fullCmd)}
                className="tracking-wider"
              >
                {cmd}
              </QiBlockButton>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default QiTickerBlockHeader;
