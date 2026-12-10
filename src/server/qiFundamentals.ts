// QI fundamentals loader. Uses the exact FND data path: the same
// fetchCompanyFundamentals() that backs GET /api/financials/fundamentals
// (DES FUNDAMENTALS tab), so it shares its 6h cache key
// (fnd:fundamentals:<TICKER>:<FY|Q>), the 3spread request guard and the
// upstream rate-limit cooldown. No model call.

import type { CompanyFundamentalsResponse } from '../types';
import type { FundamentalsPeriodType } from '../utils/fundamentalsCards';
import {
  buildQiFundamentalsPayload,
  fundamentalsFailureMessage,
  type QiFundamentalsCardRequest,
  type QiFundamentalsPayload,
} from '../utils/qiFundamentals';
import { fetchCompanyFundamentals, isThreeSpreadConfigured } from './threeSpreadService';

export type FundamentalsFetcher = (
  ticker: string,
  periodType: FundamentalsPeriodType
) => Promise<CompanyFundamentalsResponse>;

/** The FND tab's fetcher. Exported so tests can assert QI uses the same function. */
export const FND_FUNDAMENTALS_FETCHER: FundamentalsFetcher = (ticker, periodType) =>
  fetchCompanyFundamentals(ticker, periodType, false);

export type QiFundamentalsResult =
  | { ok: true; payload: QiFundamentalsPayload; output: string }
  | { ok: false; output: string; reason: string };

export async function loadQiFundamentals(
  ticker: string,
  periodType: FundamentalsPeriodType,
  cards: QiFundamentalsCardRequest[],
  fetcher: FundamentalsFetcher = FND_FUNDAMENTALS_FETCHER,
  configured: () => boolean = isThreeSpreadConfigured
): Promise<QiFundamentalsResult> {
  if (!configured()) {
    return { ok: false, output: fundamentalsFailureMessage(ticker), reason: 'THREESPREAD_API_KEY not configured' };
  }
  try {
    const response = await fetcher(ticker, periodType);
    if (!response?.success || !Array.isArray(response.periods) || response.periods.length === 0) {
      return {
        ok: false,
        output: fundamentalsFailureMessage(ticker),
        reason: response?.error || 'no periods returned',
      };
    }
    const payload = buildQiFundamentalsPayload(ticker, periodType, cards, response);
    return { ok: true, payload, output: payload.cards.map((c) => c.caption).join(' ') };
  } catch (err: any) {
    return { ok: false, output: fundamentalsFailureMessage(ticker), reason: err?.message || 'fetch failed' };
  }
}
