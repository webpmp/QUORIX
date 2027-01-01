import React from 'react';
import { CompanyIdentityBar } from './CompanyIdentityBar';
import { QiBlockButton } from './QiBlockButton';

export const QI_TICKER_COMMANDS = ['ANR', 'DES', 'FND', 'GP', 'NEWS', 'QTV'] as const;

export interface QiTickerBlockHeaderProps {
  ticker: string;
  name?: string | null;
  exchange?: string | null;
  subtitle?: string | null;
  disabled?: boolean;
  controls?: React.ReactNode;
  onOpenCommand?: (command: string) => void;
}

export const QiTickerBlockHeader: React.FC<QiTickerBlockHeaderProps> = ({
  ticker,
  name,
  exchange,
  subtitle,
  disabled = false,
  controls,
  onOpenCommand,
}) => {
  const sym = ticker.trim().toUpperCase();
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
