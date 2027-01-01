import React from 'react';

/**
 * Body of "tell me about <TICKER>". Rendered only from provider data,
 * never from model markdown.
 *
 * Units:
 *   money and EPS  raw dollars (67589000000, 18.81)
 *   margins, growth, roe, dividendYield  fractions (0.165 = 16.50%)
 *   debtToEquity   percent as Yahoo returns it (210.41 = 210.41%)
 *   currentRatio, trailingPE  plain multiples
 */
type Num = number | null | undefined;

export interface QiPeriodMetrics {
  label?: string | null; // "FY2025", "Q3'26"
  revenue?: Num;
  eps?: Num;
  operatingMargin?: Num;
  totalDebt?: Num;
  cash?: Num;
}

export interface QiTickerOverviewData {
  sector?: string | null;
  industry?: string | null;
  businessFocus?: string | null;
  annual?: QiPeriodMetrics | null;
  quarterly?: QiPeriodMetrics | null;
  ttm?: {
    revenue?: Num;
    revenueGrowth?: Num;
    grossMargin?: Num;
    operatingMargin?: Num;
    profitMargin?: Num;
    freeCashFlow?: Num;
    roe?: Num;
    debtToEquity?: Num;
    currentRatio?: Num;
  } | null;
  market?: {
    asOf?: string | null; // "2026-12-31"
    price?: Num;
    marketCap?: Num;
    trailingPE?: Num;
    dividendYield?: Num;
  } | null;
}

const MISSING = '--';
const has = (v: Num): v is number => typeof v === 'number' && Number.isFinite(v);

const money = (v: Num) => {
  if (!has(v)) return MISSING;
  const sign = v < 0 ? '-' : '';
  const a = Math.abs(v);
  if (a >= 1e12) return `${sign}$${(a / 1e12).toFixed(2)} T`;
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)} B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)} M`;
  return `${sign}$${a.toFixed(2)}`;
};
const pct = (v: Num) => (has(v) ? `${(v * 100).toFixed(2)}%` : MISSING);
const times = (v: Num) => (has(v) ? `${v.toFixed(2)}x` : MISSING);

type Row = [label: string, value: string];

const Heading = ({ children }: { children: React.ReactNode }) => (
  <h3 className="mb-1.5 pb-1 border-b border-[#3a3a3a] text-sm font-bold uppercase tracking-wider text-[#ff9900]">
    {children}
  </h3>
);

const MetricTable = ({ title, rows }: { title: string; rows: Row[] }) => (
  <section>
    <Heading>{title}</Heading>
    <div className="mt-1.5 mb-3 overflow-x-auto border border-[#333] rounded bg-[#050505]">
      <table className="w-full border-collapse text-left font-mono">
        <thead>
          <tr className="border-b border-[#333] bg-[#0d0d0d] text-xs text-zinc-300 uppercase tracking-wider">
            <th className="px-2.5 py-1.5 font-bold text-left">Metric</th>
            <th className="px-2.5 py-1.5 font-bold text-right">Value</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#1f1f1f] text-[13px] text-zinc-300">
          {rows.map(([label, value]) => (
            <tr key={label} className="hover:bg-[#0d0d0d]">
              <td className="px-2.5 py-1.5">{label}</td>
              <td className="px-2.5 py-1.5 text-right tabular-nums whitespace-nowrap">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </section>
);

const periodRows = (p?: QiPeriodMetrics | null): Row[] => [
  ['Revenue', money(p?.revenue)],
  ['EPS', money(p?.eps)],
  ['Operating Margin', pct(p?.operatingMargin)],
  ['Total Debt', money(p?.totalDebt)],
  ['Cash & Equivalents', money(p?.cash)],
];

const titled = (base: string, detail?: string | null) =>
  detail ? `${base} (${detail})` : base;

export default function QiTickerOverview({ data }: { data: QiTickerOverviewData }) {
  const { annual, quarterly, ttm, market } = data;
  const sector = [data.sector, data.industry].filter(Boolean).join(' – ');

  return (
    <div className="select-text space-y-4 font-mono text-[13px] text-zinc-300">
      <section>
        <Heading>Summary</Heading>
        <div className="space-y-1.5 leading-relaxed">
          <p>{data.businessFocus || MISSING}</p>
          <p>
            <span className="font-bold text-white">Sector/Industry: </span>
            {sector || MISSING}
          </p>
        </div>
      </section>

      <MetricTable
        title={titled('Key Financial Highlights', annual?.label)}
        rows={periodRows(annual)}
      />
      <MetricTable
        title={titled('Latest Quarterly', quarterly?.label)}
        rows={periodRows(quarterly)}
      />
      <MetricTable
        title="TTM / MRQ Snapshot"
        rows={[
          ['Revenue (TTM)', money(ttm?.revenue)],
          ['YoY Revenue Growth (MRQ)', pct(ttm?.revenueGrowth)],
          ['Gross Margin', pct(ttm?.grossMargin)],
          ['Operating Margin', pct(ttm?.operatingMargin)],
          ['Profit Margin', pct(ttm?.profitMargin)],
          ['Free Cash Flow', money(ttm?.freeCashFlow)],
          ['ROE', pct(ttm?.roe)],
          ['Debt-to-Equity', has(ttm?.debtToEquity) ? `${ttm.debtToEquity.toFixed(2)}%` : MISSING],
          ['Current Ratio', times(ttm?.currentRatio)],
        ]}
      />
      <MetricTable
        title={titled('Market Metrics', market?.asOf ? `as of ${market.asOf}` : null)}
        rows={[
          ['Current Price', money(market?.price)],
          ['Market Cap', money(market?.marketCap)],
          ['Trailing P/E', times(market?.trailingPE)],
          ['Dividend Yield', pct(market?.dividendYield)],
        ]}
      />
    </div>
  );
}
