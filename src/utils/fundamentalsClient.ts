// Client fetch used by BOTH the DES FUNDAMENTALS tab (FundamentalsPanel) and
// the QI fundamentals block's ANNUAL/QUARTERLY toggle. One URL, one parser.

import type { CompanyFundamentalsResponse } from '../types';
import type { FundamentalsPeriodType } from './fundamentalsCards';

export function fndFundamentalsUrl(symbol: string, periodType: FundamentalsPeriodType, force = false): string {
  return `/api/financials/fundamentals?symbol=${encodeURIComponent(symbol)}&periodType=${periodType}${
    force ? '&force=true' : ''
  }`;
}

export async function fetchFndFundamentals(
  symbol: string,
  periodType: FundamentalsPeriodType,
  force = false
): Promise<CompanyFundamentalsResponse> {
  const res = await fetch(fndFundamentalsUrl(symbol, periodType, force));
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Failed to load fundamentals for ${symbol}`);
  }
  return json as CompanyFundamentalsResponse;
}
