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
): string {
  if (mode === 'hidden' || typeof bar.close !== 'number' || !Number.isFinite(bar.close)) {
    return '';
  }
  const pctStr =
    typeof bar.open === 'number'
      ? formatOhlcChangePct(computeOhlcChangePct(bar.open, bar.close))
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

export function pickOhlcLegendMode(
  availableWidth: number,
  fullWidth: number,
  shortWidth: number,
): OhlcLegendMode {
  if (availableWidth >= fullWidth) return 'full';
  if (availableWidth >= shortWidth) return 'short';
  return 'hidden';
}
