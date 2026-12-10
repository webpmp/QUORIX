// Pure QI fundamentals payload + caption builder. Used by the server (initial
// answer) and the client (ANNUAL/QUARTERLY toggle in the QI block). The series
// it carries is the unmodified `periods` array returned by the FND data path
// (fetchCompanyFundamentals -> /api/financials/fundamentals), so QI and the
// DES FUNDAMENTALS tab render identical numbers.

import type { CompanyFundamentalsResponse, FundamentalsPeriodItem } from '../types';
import type { FundamentalsCardId, FundamentalsFocus, FundamentalsPeriodType } from './fundamentalsCards';
import { formatCurrencyBillions, formatEps, formatPercent } from './fundamentalsFormat';

export const QI_FUNDAMENTALS_SOURCE = '3SPREAD';

export interface QiFundamentalsCardRequest {
  id: FundamentalsCardId;
  focuses: FundamentalsFocus[];
}

export interface QiFundamentalsCardPayload extends QiFundamentalsCardRequest {
  caption: string;
  /** False when the focused metric has no usable history: the block shows the caption only. */
  hasData: boolean;
}

export interface QiFundamentalsPayload {
  type: 'fundamentals';
  ticker: string;
  companyName?: string;
  periodType: FundamentalsPeriodType;
  cards: QiFundamentalsCardPayload[];
  /** Exactly CompanyFundamentalsResponse.periods from the FND data path. */
  periods: FundamentalsPeriodItem[];
  currency?: string;
  source: string;
}

type MetricKey = keyof Pick<
  FundamentalsPeriodItem,
  | 'revenue'
  | 'netIncome'
  | 'epsDiluted'
  | 'grossMargin'
  | 'operatingMargin'
  | 'netMargin'
  | 'fcf'
  | 'cfo'
  | 'cashAndEquivalents'
  | 'totalDebt'
>;

const FOCUS_METRIC: Record<FundamentalsFocus, { key: MetricKey; label: string; kind: 'currency' | 'eps' | 'ratio' }> = {
  revenue: { key: 'revenue', label: 'revenue', kind: 'currency' },
  netIncome: { key: 'netIncome', label: 'net income', kind: 'currency' },
  eps: { key: 'epsDiluted', label: 'diluted EPS', kind: 'eps' },
  margins: { key: 'netMargin', label: 'net margin', kind: 'ratio' },
  fcf: { key: 'fcf', label: 'free cash flow', kind: 'currency' },
  health: { key: 'cashAndEquivalents', label: 'cash & equivalents', kind: 'currency' },
};

const isNum = (v: unknown): v is number => typeof v === 'number' && !Number.isNaN(v);

function fmt(kind: 'currency' | 'eps' | 'ratio', v: number | null): string {
  if (kind === 'eps') return formatEps(v);
  if (kind === 'ratio') return formatPercent(v);
  return formatCurrencyBillions(v);
}

function comparisonIndex(periods: FundamentalsPeriodItem[], idx: number, periodType: FundamentalsPeriodType): number {
  if (periodType === 'annual') return idx - 1;
  const cur = periods[idx];
  if (!cur.fiscalQuarter) return -1;
  return periods.findIndex(
    (p) => p.fiscalQuarter === cur.fiscalQuarter && p.fiscalYear === cur.fiscalYear - 1
  );
}

function changeText(kind: 'currency' | 'eps' | 'ratio', cur: number, prev: number): string {
  if (kind === 'ratio') {
    const pts = (cur - prev) * 100;
    return `${pts >= 0 ? '+' : ''}${pts.toFixed(1)} pts`;
  }
  if (prev === 0) return 'n/a';
  const pct = ((cur - prev) / Math.abs(prev)) * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

/** Sentence for one focused metric: latest value, change vs comparison period, direction over the window. */
export function buildFocusSentence(
  ticker: string,
  focus: FundamentalsFocus,
  periods: FundamentalsPeriodItem[],
  periodType: FundamentalsPeriodType
): { text: string; hasData: boolean } {
  const { key, label, kind } = FOCUS_METRIC[focus];
  const valid = periods
    .map((p, idx) => ({ p, idx, v: p[key] as number | null }))
    .filter((r): r is { p: FundamentalsPeriodItem; idx: number; v: number } => isNum(r.v));

  if (valid.length === 0) {
    return { text: `No usable ${label} history for ${ticker} in FND data.`, hasData: false };
  }

  const latest = valid[valid.length - 1];
  const parts: string[] = [`${ticker} ${label} ${latest.p.periodLabel}: ${fmt(kind, latest.v)}`];

  const cmpIdx = comparisonIndex(periods, latest.idx, periodType);
  const cmp = cmpIdx >= 0 ? periods[cmpIdx] : null;
  const cmpVal = cmp ? (cmp[key] as number | null) : null;
  if (cmp && isNum(cmpVal)) {
    parts[0] += `, ${changeText(kind, latest.v, cmpVal)} vs ${cmp.periodLabel}`;
  }
  parts[0] += '.';

  if (valid.length >= 3) {
    let ups = 0;
    for (let i = 1; i < valid.length; i++) if (valid[i].v > valid[i - 1].v) ups++;
    const steps = valid.length - 1;
    const unit = periodType === 'annual' ? 'years' : 'quarters';
    const first = valid[0];
    const overall = changeText(kind, latest.v, first.v);
    const trend = ups === steps ? 'Up every period' : ups === 0 ? 'Down every period' : `Up in ${ups} of the last ${steps} ${unit}`;
    parts.push(`${trend} (${first.p.periodLabel}–${latest.p.periodLabel}, ${overall}).`);
  }

  if (focus === 'fcf' && valid.every((r) => r.v < 0)) {
    parts.push(`Free cash flow was negative in all ${valid.length} reported periods.`);
  }

  return { text: parts.join(' '), hasData: true };
}

export function buildQiFundamentalsPayload(
  ticker: string,
  periodType: FundamentalsPeriodType,
  cards: QiFundamentalsCardRequest[],
  response: CompanyFundamentalsResponse
): QiFundamentalsPayload {
  const periods = Array.isArray(response.periods) ? response.periods : [];
  return {
    type: 'fundamentals',
    ticker,
    companyName: response.companyName,
    periodType,
    periods,
    currency: response.currency,
    source: QI_FUNDAMENTALS_SOURCE,
    cards: cards.map((c) => {
      const sentences = c.focuses.map((f) => buildFocusSentence(ticker, f, periods, periodType));
      return {
        id: c.id,
        focuses: c.focuses,
        caption: sentences.map((s) => s.text).join(' '),
        hasData: sentences.some((s) => s.hasData),
      };
    }),
  };
}

export function fundamentalsFailureMessage(ticker: string): string {
  return `Couldn't load fundamentals for ${ticker} right now. Try FND ${ticker}.`;
}
