export type OhlcLegendMode = 'full' | 'short' | 'hidden';

export function computeOhlcChangePct(open: number, close: number): number | null {
  if (!Number.isFinite(open) || !Number.isFinite(close) || open <= 0) {
    return null;
  }
  return ((close - open) / open) * 100;
}

export function formatOhlcChangePct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) {
    return '';
  }
  const sign = pct >= 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

export function getOhlcDirection(open: number, close: number): 'up' | 'down' {
  return close >= open ? 'up' : 'down';
}

export function formatOhlcLegendText(
  bar: { open?: number; high?: number; low?: number; close?: number },
  mode: OhlcLegendMode,
  prevClose?: number,
): string {
  if (mode === 'hidden' || typeof bar.close !== 'number' || !Number.isFinite(bar.close)) {
    return '';
  }
  const basePrice =
    typeof prevClose === 'number' && Number.isFinite(prevClose) && prevClose > 0
      ? prevClose
      : bar.open;
  const pctStr =
    typeof basePrice === 'number'
      ? formatOhlcChangePct(computeOhlcChangePct(basePrice, bar.close))
      : '';
  if (mode === 'short') {
    return pctStr ? `C ${pctStr}` : `C ${bar.close.toFixed(2)}`;
  }
  const o = typeof bar.open === 'number' && Number.isFinite(bar.open) ? bar.open.toFixed(2) : '--';
  const h = typeof bar.high === 'number' && Number.isFinite(bar.high) ? bar.high.toFixed(2) : '--';
  const l = typeof bar.low === 'number' && Number.isFinite(bar.low) ? bar.low.toFixed(2) : '--';
  const c = bar.close.toFixed(2);
  return `O ${o} H ${h} L ${l} C ${c}${pctStr ? ` ${pctStr}` : ''}`;
}

export function pickIdleLegendBar<
  T extends { open?: number; high?: number; low?: number; close?: number; volume?: number },
>(history: T[]): { bar: T; prevClose?: number } | null {
  if (history.length === 0) return null;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const b = history[i];
    if (typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume > 0) {
      const prev = i > 0 ? history[i - 1]?.close : undefined;
      return { bar: b, prevClose: prev };
    }
  }
  const lastIdx = history.length - 1;
  return {
    bar: history[lastIdx],
    prevClose: lastIdx > 0 ? history[lastIdx - 1]?.close : undefined,
  };
}

export function pickOhlcLegendMode(
  availableWidth: number,
  fullWidth: number,
  shortWidth: number,
): OhlcLegendMode {
  if (availableWidth >= fullWidth) return 'full';
  if (availableWidth >= shortWidth) return 'short';
  return 'hidden';
}
