import React from 'react';

export interface ExpandableChartCardProps {
  id: string;
  title: string;
  subtitle?: string;
  isExpanded: boolean;
  onToggleExpand?: () => void;
  /** Compact read-only mode (used inline in QI): hides the EXPAND/COLLAPSE control. */
  readOnly?: boolean;
  children: React.ReactNode;
  legend?: React.ReactNode;
  rightAction?: React.ReactNode;
  className?: string;
}

export const ExpandableChartCard: React.FC<ExpandableChartCardProps> = ({
  id,
  title,
  subtitle,
  isExpanded,
  onToggleExpand,
  children,
  legend,
  rightAction,
  readOnly = false,
  className = '',
}) => {
  return (
    <div
      id={id}
      className={`rounded border border-[#333] bg-[#050505] transition-all duration-200 flex flex-col overflow-hidden ${
        isExpanded ? 'col-span-full shadow-2xl border-[#ff9900]/70' : 'hover:border-[#444]'
      } ${className}`}
    >
      {/* Card Header Top: Title Row (Title on left, EXPAND/COLLAPSE on right) & Subtitle Row */}
      <div className="px-3 py-2.5 bg-[#0a0a0a] border-b border-[#262626] select-none flex flex-col gap-1">
        {/* Row 1: Title (left, wraps if needed) + Expand/Collapse button (top-right, shrink-0) */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="text-[13px] font-bold text-white uppercase tracking-wider block">
              {title}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {rightAction}
            {!readOnly && onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              title={isExpanded ? 'Collapse chart (Restore view)' : 'Expand chart (Full width)'}
              aria-label={isExpanded ? `Collapse ${title}` : `Expand ${title}`}
              className={`min-h-7 px-2.5 py-1 rounded text-xs font-mono font-bold uppercase transition-colors cursor-pointer border shrink-0 ${
                isExpanded
                  ? 'bg-[#1a1205] text-[#ff9900] border-[#ff9900]'
                  : 'bg-black text-zinc-300 border-[#333] hover:text-white hover:border-[#ff9900]'
              }`}
            >
              {isExpanded ? 'COLLAPSE' : 'EXPAND'}
            </button>
            )}
          </div>
        </div>

        {/* Row 2: Description on its own line directly under the title, left-aligned, always visible, natural wrapping */}
        {subtitle && (
          <div className="min-w-0">
            <span className="text-xs text-zinc-400 font-mono block leading-relaxed">
              {subtitle}
            </span>
          </div>
        )}
      </div>

      {/* Legend Row: Below the title row, left-aligned, single legend across all sizes */}
      {legend && (
        <div className="px-3 py-2 bg-[#080808] border-b border-[#1f1f1f] flex items-center flex-wrap gap-3 text-xs">
          {legend}
        </div>
      )}

      {/* Responsive Chart Container */}
      <div
        className={`w-full transition-all duration-200 p-3 flex flex-col justify-center min-h-0 ${
          isExpanded ? 'h-[440px]' : 'h-[250px]'
        }`}
      >
        {children}
      </div>
    </div>
  );
};

export default ExpandableChartCard;
