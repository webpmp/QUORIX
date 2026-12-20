import React from 'react';

export interface StatStripItem {
  label: string;
  value: React.ReactNode;
  delta?: React.ReactNode;
  tone?: 'neutral' | 'positive' | 'negative' | 'accent' | 'info';
  onClick?: () => void;
  title?: string;
}

interface StatStripProps {
  items: StatStripItem[];
  className?: string;
}

const TONE_CLASS: Record<NonNullable<StatStripItem['tone']>, string> = {
  neutral: 'text-white',
  positive: 'text-[#00ff00]',
  negative: 'text-[#ff4444]',
  accent: 'text-[#ff9900]',
  info: 'text-[#3498db]',
};

export const StatStrip: React.FC<StatStripProps> = ({ items, className = '' }) => {
  return (
    <div
      className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums ${className}`}
    >
      {items.map((item, idx) => {
        const valueClass = TONE_CLASS[item.tone ?? 'neutral'];
        const content = (
          <>
            <span className="text-zinc-400 font-bold uppercase mr-1">{item.label}</span>
            <span className={`font-extrabold ${valueClass}`}>{item.value}</span>
            {item.delta !== undefined && item.delta !== null && (
              <span className="ml-1">{item.delta}</span>
            )}
          </>
        );

        return (
          <React.Fragment key={`${item.label}-${idx}`}>
            {idx > 0 && <span className="text-zinc-400 select-none">·</span>}
            {item.onClick ? (
              <button
                type="button"
                onClick={item.onClick}
                title={item.title}
                className="inline-flex items-center hover:underline cursor-pointer text-left"
              >
                {content}
              </button>
            ) : (
              <span title={item.title} className="inline-flex items-center">
                {content}
              </span>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

export default StatStrip;
