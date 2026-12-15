import React from 'react';
import { formatCompactShares, formatSignedPercent } from '../utils/institutionalActivity';

interface DeltaCellProps {
  shares: number | null;
  percent: number | null;
  isNew?: boolean;
  isExit?: boolean;
  className?: string;
}

export const DeltaCell: React.FC<DeltaCellProps> = ({
  shares,
  percent,
  isNew = false,
  isExit = false,
  className = '',
}) => {
  const colorClass =
    shares === null
      ? 'text-zinc-300'
      : shares > 0
      ? 'text-[#00ff00]'
      : shares < 0
      ? 'text-[#ff4444]'
      : 'text-zinc-300';

  const exactPct = percent !== null ? formatSignedPercent(percent) : null;
  const isCapped = percent !== null && Math.abs(percent) > 999;
  const displayPct =
    percent === null
      ? null
      : isCapped
      ? `${percent > 0 ? '+' : '-'}>999%`
      : exactPct;

  return (
    <td
      className={`py-2 px-2.5 text-right font-bold whitespace-nowrap tabular-nums ${colorClass} ${className}`}
      title={isCapped && exactPct ? `Exact change: ${exactPct}` : undefined}
    >
      <span>{formatCompactShares(shares, true)}</span>
      {isNew ? (
        <span className="ml-1.5 px-1 py-0.5 rounded bg-[#00ff00]/15 border border-[#00ff00]/40 text-[#00ff00] text-xs font-bold uppercase">
          NEW
        </span>
      ) : isExit ? (
        <span className="ml-1 text-xs uppercase">EXIT</span>
      ) : (
        displayPct && <span className="ml-1 text-xs">({displayPct})</span>
      )}
    </td>
  );
};

export default DeltaCell;
