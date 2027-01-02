import React from 'react';

export interface PageHeaderProps {
  title: React.ReactNode;
  rightSlot?: React.ReactNode;
  className?: string;
}

/**
 * Shared top-level page title bar matching the canonical HELP / NEWS HUB header.
 */
export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  rightSlot,
  className = '',
}) => {
  const hasMarginBottom = /\bmb-/.test(className);
  return (
    <div
      className={`border-b border-[#333] pb-2 ${hasMarginBottom ? '' : 'mb-4 '}flex flex-wrap justify-between items-center gap-2 shrink-0 select-none ${className}`.trim()}
    >
      <span className="text-white text-base font-bold uppercase tracking-wider">
        {title}
      </span>
      {rightSlot && <div className="flex items-center gap-3 shrink-0">{rightSlot}</div>}
    </div>
  );
};

export default PageHeader;
