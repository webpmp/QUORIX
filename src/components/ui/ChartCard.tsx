import React from 'react';
import { UI_CLASSES } from '../../design/tokens';

export interface ChartCardProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerRight?: React.ReactNode;
  legend?: React.ReactNode;
  onExpand?: () => void;
  expandLabel?: string;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export const ChartCard: React.FC<ChartCardProps> = ({
  title,
  subtitle,
  headerRight,
  legend,
  onExpand,
  expandLabel = 'Expand chart',
  className = '',
  bodyClassName = 'p-3',
  children,
}) => {
  return (
    <div className={`${UI_CLASSES.chartCard} ${className}`.trim()}>
      <div className={UI_CLASSES.chartCardHeader}>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={UI_CLASSES.chartCardTitle}>{title}</span>
          </div>
          {subtitle && (
            <p className="text-xs text-zinc-400 mt-0.5 normal-case tracking-normal font-normal">
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {headerRight}
          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              aria-label={expandLabel}
              title={expandLabel}
              className="px-1.5 py-0.5 text-xs font-mono text-zinc-400 hover:text-[#ff9900] border border-[#262626] hover:border-[#ff9900]/70 rounded bg-black cursor-pointer transition-colors"
            >
              [+]
            </button>
          )}
        </div>
      </div>
      {legend && <div className={UI_CLASSES.chartCardLegend}>{legend}</div>}
      <div className={bodyClassName}>{children}</div>
    </div>
  );
};
