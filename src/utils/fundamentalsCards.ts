// Shared FND card catalogue. These ids are the DOM/card ids used by the DES
// FUNDAMENTALS tab (FundamentalsPanel) and are reused verbatim by QI so both
// surfaces refer to the same cards.

export type FundamentalsCardId =
  | 'chart-revenue-earnings'
  | 'chart-profitability'
  | 'chart-cash-flow'
  | 'chart-financial-health';

export type FundamentalsPeriodType = 'annual' | 'quarterly';

export const FUNDAMENTALS_CARD_IDS: FundamentalsCardId[] = [
  'chart-revenue-earnings',
  'chart-profitability',
  'chart-cash-flow',
  'chart-financial-health',
];

export const FUNDAMENTALS_CARD_TITLES: Record<FundamentalsCardId, string> = {
  'chart-revenue-earnings': 'Revenue & Earnings Trends',
  'chart-profitability': 'Profitability Margins & ROE',
  'chart-cash-flow': 'Cash Flow Dynamics',
  'chart-financial-health': 'Financial Health & Liquidity',
};

/** Metric a QI request focused on; drives the caption, not the chart. */
export type FundamentalsFocus = 'revenue' | 'netIncome' | 'eps' | 'margins' | 'fcf' | 'health';

export const FOCUS_TO_CARD: Record<FundamentalsFocus, FundamentalsCardId> = {
  revenue: 'chart-revenue-earnings',
  netIncome: 'chart-revenue-earnings',
  eps: 'chart-revenue-earnings',
  margins: 'chart-profitability',
  fcf: 'chart-cash-flow',
  health: 'chart-financial-health',
};
