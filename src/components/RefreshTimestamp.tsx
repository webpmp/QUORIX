import React, { useEffect, useRef, useState } from 'react';

export function useRefreshTimestampVisible(timestampMs: number | null | undefined, visibleMs = 4000): boolean {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!timestampMs || timestampMs <= 0) {
      setVisible(false);
      return;
    }
    setVisible(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setVisible(false);
      timerRef.current = null;
    }, visibleMs);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [timestampMs, visibleMs]);

  return visible;
}

export interface RefreshTimestampProps {
  timestampMs: number | null | undefined;
  className?: string;
}

export const RefreshTimestamp: React.FC<RefreshTimestampProps> = ({ timestampMs, className = '' }) => {
  const visible = useRefreshTimestampVisible(timestampMs);
  const hasTs = Boolean(timestampMs && timestampMs > 0);
  const formatted = hasTs
    ? new Date(timestampMs as number).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '';

  return (
    <span
      className={`text-[11px] font-mono uppercase tracking-wider transition-opacity duration-[450ms] motion-reduce:transition-none ${
        visible && hasTs ? 'text-zinc-400 opacity-100' : 'opacity-0 pointer-events-none'
      } ${className}`.trim()}
    >
      {hasTs ? `UPDATED ${formatted}` : ''}
    </span>
  );
};

export default RefreshTimestamp;
