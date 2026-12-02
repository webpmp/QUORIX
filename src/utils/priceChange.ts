/**
 * Pure helpers for computing and formatting regular-session and extended-hours
 * price change lines in the GP stats strip.
 */

export interface PriceChangeResult {
  change: number;
  changePercent: number;
}

/**
 * Shared Tailwind layout/typography classes for the secondary change line under
 * LAST PRICE and EXT HOURS. Reserves single-line height (`leading-4 min-h-4`)
 * to prevent vertical layout shift and allows wrapping instead of clipping at
 * narrow 2-column widths.
 */
export const PRICE_CHANGE_LINE_CLASS = 'text-xs font-bold leading-4 min-h-4 block whitespace-nowrap';

/**
 * Computes price change and percent change relative to a reference close price.
 * Returns null if either value is missing, non-finite, or referenceClose <= 0.
 */
export function computePriceChange(
  price: number | null | undefined,
  referenceClose: number | null | undefined
): PriceChangeResult | null {
  if (
    typeof price !== 'number' ||
    !Number.isFinite(price) ||
    price <= 0 ||
    typeof referenceClose !== 'number' ||
    !Number.isFinite(referenceClose) ||
    referenceClose <= 0
  ) {
    return null;
  }

  const rawChange = price - referenceClose;
  const rawPercent = (rawChange / referenceClose) * 100;

  // Normalize -0 to 0
  const change = Object.is(rawChange, -0) || rawChange === 0 ? 0 : rawChange;
  const changePercent = Object.is(rawPercent, -0) || rawPercent === 0 ? 0 : rawPercent;

  return { change, changePercent };
}

/**
 * Formats a price change and percent pair identically for LAST PRICE and EXT HOURS,
 * e.g. "+2.14 (+2.01%)", "-2.14 (-2.01%)", "0.00 (0.00%)", or "--" when unavailable.
 */
export function formatPriceChangeLine(
  change: number | null | undefined,
  changePercent: number | null | undefined
): string {
  if (
    typeof change !== 'number' ||
    !Number.isFinite(change) ||
    typeof changePercent !== 'number' ||
    !Number.isFinite(changePercent)
  ) {
    return '--';
  }

  // Prevent "-0.00" when tiny non-zero numbers round to zero at 2 decimals
  const normalizedChange = Math.abs(change) < 0.005 ? 0 : change;
  const normalizedPercent = Math.abs(changePercent) < 0.005 ? 0 : changePercent;

  const changeSign = normalizedChange > 0 ? '+' : '';
  const pctSign = normalizedPercent > 0 ? '+' : '';

  return `${changeSign}${normalizedChange.toFixed(2)} (${pctSign}${normalizedPercent.toFixed(2)}%)`;
}

/**
 * Returns the PRM-compliant color class for a price change value:
 * green (#00ff00) when positive, red (#ff4444) when negative, neutral (text-zinc-300) at 0 or missing.
 */
export function getPriceChangeColorClass(change: number | null | undefined): string {
  if (typeof change !== 'number' || !Number.isFinite(change)) {
    return 'text-zinc-300';
  }
  const normalizedChange = Math.abs(change) < 0.005 ? 0 : change;
  if (normalizedChange > 0) return 'text-[#00ff00]';
  if (normalizedChange < 0) return 'text-[#ff4444]';
  return 'text-zinc-300';
}

/**
 * Extracts the prior trading day's regular-session close from a Yahoo Finance chart result.
 * Avoids misusing `meta.chartPreviousClose` on multi-day ranges (where Yahoo sets
 * chartPreviousClose to the close BEFORE the requested range, e.g. 5 days ago).
 */
export function resolveYahooPriorRegularClose(result: {
  meta?: {
    regularMarketPreviousClose?: number;
    previousClose?: number;
    chartPreviousClose?: number;
    regularMarketTime?: number;
    exchangeTimezoneName?: string;
  };
  timestamp?: number[];
  indicators?: { quote?: Array<{ close?: Array<number | null> }> };
}): number | null {
  const meta = result?.meta;
  if (!meta) return null;

  if (
    typeof meta.regularMarketPreviousClose === 'number' &&
    Number.isFinite(meta.regularMarketPreviousClose) &&
    meta.regularMarketPreviousClose > 0
  ) {
    return meta.regularMarketPreviousClose;
  }

  if (
    typeof meta.previousClose === 'number' &&
    Number.isFinite(meta.previousClose) &&
    meta.previousClose > 0
  ) {
    return meta.previousClose;
  }

  // Fallback: derive the last regular-session close from the strictly preceding trading day in the chart bars
  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const closes = Array.isArray(result.indicators?.quote?.[0]?.close)
    ? result.indicators!.quote![0].close!
    : [];
  if (timestamps.length > 0 && closes.length > 0) {
    const tz = meta.exchangeTimezoneName || 'America/New_York';
    const dayFmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });

    let latestDay: string | null = null;
    if (typeof meta.regularMarketTime === 'number' && Number.isFinite(meta.regularMarketTime) && meta.regularMarketTime > 0) {
      latestDay = dayFmt.format(new Date(meta.regularMarketTime * 1000));
    } else {
      for (let i = timestamps.length - 1; i >= 0; i--) {
        if (typeof timestamps[i] === 'number' && typeof closes[i] === 'number' && Number.isFinite(closes[i]!)) {
          latestDay = dayFmt.format(new Date(timestamps[i] * 1000));
          break;
        }
      }
    }

    if (latestDay) {
      for (let i = timestamps.length - 1; i >= 0; i--) {
        const ts = timestamps[i];
        const c = closes[i];
        if (typeof ts !== 'number' || typeof c !== 'number' || !Number.isFinite(c) || c <= 0) continue;
        const barDay = dayFmt.format(new Date(ts * 1000));
        if (barDay < latestDay) {
          return c;
        }
      }
    }
  }

  if (
    typeof meta.chartPreviousClose === 'number' &&
    Number.isFinite(meta.chartPreviousClose) &&
    meta.chartPreviousClose > 0
  ) {
    return meta.chartPreviousClose;
  }

  return null;
}
