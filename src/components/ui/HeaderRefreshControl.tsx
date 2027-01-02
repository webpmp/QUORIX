import React from 'react';
import { RefreshCw } from 'lucide-react';

export interface HeaderRefreshControlProps {
  /** Optional formatted timestamp node or string (e.g. `UPDATED 8:45 PM`). */
  timestamp?: React.ReactNode;
  /** Optional slot placed immediately before the refresh button (e.g. `?` help icon on CORR). */
  prefixSlot?: React.ReactNode;
  onRefresh?: () => void;
  disabled?: boolean;
  loading?: boolean;
  refreshTitle?: string;
  refreshAriaLabel?: string;
  className?: string;
}

/**
 * Shared canonical `UPDATED` timestamp + refresh button control for `<PageHeader rightSlot={...} />`.
 */
export const HeaderRefreshControl: React.FC<HeaderRefreshControlProps> = ({
  timestamp,
  prefixSlot,
  onRefresh,
  disabled = false,
  loading = false,
  refreshTitle = 'Refresh data',
  refreshAriaLabel = 'Refresh data',
  className = '',
}) => {
  return (
    <div className={`flex items-center gap-2 shrink-0 ${className}`.trim()}>
      {timestamp && (
        <span className="text-xs font-mono uppercase tracking-wider text-zinc-400 tabular-nums">
          {timestamp}
        </span>
      )}
      {prefixSlot}
      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          disabled={disabled}
          title={refreshTitle}
          aria-label={refreshAriaLabel}
          className="p-1.5 rounded bg-[#0c0c0c] border border-[#333] hover:border-[#ff9900] text-zinc-300 hover:text-[#ff9900] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

export default HeaderRefreshControl;
