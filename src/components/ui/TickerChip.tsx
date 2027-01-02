import React from 'react';
import { X } from 'lucide-react';
import { UI_CLASSES } from '../../design/tokens';

export interface TickerChipProps {
  symbol: string;
  onRemove?: () => void;
  onClick?: () => void;
  removeLabel?: string;
  className?: string;
}

export const TickerChip: React.FC<TickerChipProps> = ({
  symbol,
  onRemove,
  onClick,
  removeLabel,
  className = '',
}) => {
  return (
    <span className={`${UI_CLASSES.tickerChip} ${className}`.trim()}>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="cursor-pointer hover:underline focus:outline-none"
        >
          {symbol}
        </button>
      ) : (
        <span>{symbol}</span>
      )}
      {onRemove && (
        <button
          type="button"
          aria-label={removeLabel ?? `Remove ${symbol} filter`}
          onClick={onRemove}
          className={UI_CLASSES.tickerChipRemove}
        >
          <X size={11} strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}
    </span>
  );
};
