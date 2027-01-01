import { classifyMarketBreadthQuery } from '../utils/qiQueryClassifier';
import { loadHiloHistory, type HiloBreadthHistoryFile } from './hiloStorage';
import { buildHiloHistorySeries } from './hiloHistoryService';
import { computeHiloTakeaway } from '../utils/hiloTakeaway';
import type { CompanyFundamentalsResponse, FundamentalsPeriodItem } from '../types';
import { QiDataResilience, DATA_TOOL_TTL_MS } from './qiData/index';
import { fetchCompanyFundamentals, isThreeSpreadConfigured } from './threeSpreadService';
import { computeAnrConsensus } from '../utils/anrConsensus';

export type FreshnessState = 'FRESH' | 'CACHED' | 'STALE' | 'UNAVAILABLE';

export type AskQueryScope =
  | 'broad'
  | 'focused_market'
  | 'focused_fundamentals'
  | 'risks'
  | 'comparison';

export interface StructuredMetric {
  name: string;
  value: number | string | null;
  formattedValue: string;
  unit: string;
  provider: string;
  period: string;
  periodEnd?: string;
  retrievedAt: string;
  freshness: FreshnessState;
  sourceRef: string;
}

export interface TickerFinancialContext {
  ticker: string;
  companyName?: string;
  sector?: string;
  industry?: string;
  businessSummary?: string;
  marketData: StructuredMetric[];
  latestAnnual?: {
    periodLabel: string;
    periodEnd: string;
    provider: string;
    freshness: FreshnessState;
    metrics: StructuredMetric[];
  };
  latestQuarterly?: {
    periodLabel: string;
    periodEnd: string;
    provider: string;
    freshness: FreshnessState;
    metrics: StructuredMetric[];
  };
  ttmSnapshot: StructuredMetric[];
  analystConsensus: StructuredMetric[];
  recentNews: Array<{ title: string; publisher: string; link: string; publishedAt?: string }>;
  unavailableCategories: string[];
  sources: Array<{ title: string; publisher: string; domain: string; url: string }>;
}

export interface AskFinancialContextResult {
  scope: AskQueryScope;
  tickers: string[];
  contexts: TickerFinancialContext[];
  promptBlock: string;
  numericContext: string;
  providersCalled: string[];
  apiCallsConsumed: number;
  sources: Array<{ title: string; publisher: string; domain: string; url: string }>;
}

export interface AskContextFetchers {
  fetchYahooQuoteSummary: (symbol: string) => Promise<any | null>;
  fetchYahooChartSnapshot: (symbol: string) => Promise<any | null>;
  fetchYahooSearch: (query: string, quotesCount?: number, newsCount?: number) => Promise<{ quotes: any[]; news: any[] }>;
  fetchFundamentals?: (ticker: string, periodType: 'annual' | 'quarterly') => Promise<{ success: boolean; periods?: any[]; source?: string }>;
  isThreeSpreadConfigured?: () => boolean;
}

export const askDataResilience = new QiDataResilience();

export function classifyAskScope(command: string, tickers: string[]): AskQueryScope {
  if (tickers.length >= 2) return 'comparison';
  const cmd = (command || '').toLowerCase();
  if (/\b(risks?|bull|bear|headwinds?|threats?)\b/i.test(cmd)) return 'risks';
  if (/\b(market\s+cap|stock\s+price|share\s+price|current\s+price|quote|p\/e|pe\s+ratio|dividend\s+yield)\b/i.test(cmd) &&
      !/\b(revenue|margin|income|earnings|cash\s+flow|fcf|roe|roa|debt|balance\s+sheet|tell\s+me\s+about|overview|describe)\b/i.test(cmd)) {
    return 'focused_market';
  }
  if (/\b(revenue|sales|margins?|operating\s+margin|gross\s+margin|net\s+income|eps|fcf|free\s+cash\s+flow|cash\s+flow|roe|roa|debt|current\s+ratio|valuation|earnings)\b/i.test(cmd) &&
      !/\b(tell\s+me\s+about|overview|describe)\b/i.test(cmd)) {
    return 'focused_fundamentals';
  }
  return 'broad';
}

function fmtCurrency(val: number | null | undefined, unit = 'USD'): string {
  if (typeof val !== 'number' || !isFinite(val)) return 'UNAVAILABLE';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  const prefix = unit === 'USD' ? '$' : '';
  if (abs >= 1e12) return `${sign}${prefix}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${prefix}${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}${prefix}${(abs / 1e6).toFixed(2)}M`;
  return `${sign}${prefix}${abs.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function fmtPercent(val: number | null | undefined): string {
  if (typeof val !== 'number' || !isFinite(val)) return 'UNAVAILABLE';
  const pct = Math.abs(val) <= 1.5 ? val * 100 : val;
  return `${pct.toFixed(2)}%`;
}

function sortPeriodsByDateDesc(periods: any[]): any[] {
  return [...periods].sort((a, b) => {
    const da = Date.parse(a.periodEnd || '') || 0;
    const db = Date.parse(b.periodEnd || '') || 0;
    return db - da;
  });
}

function extractPeriodMetrics(
  p: any,
  provider: string,
  retrievedAt: string,
  freshness: FreshnessState,
  periodType: 'annual' | 'quarterly'
): StructuredMetric[] {
  const period = p.periodLabel || p.label || p.periodEnd;
  const periodEnd = p.periodEnd;
  const sourceRef = `${provider}:${period}`;
  const metrics: StructuredMetric[] = [];

  const pushNum = (name: string, val: number | null | undefined, isPct = false, unit = 'USD') => {
    if (typeof val !== 'number' || !isFinite(val)) return;
    metrics.push({
      name,
      value: val,
      formattedValue: isPct ? fmtPercent(val) : fmtCurrency(val, unit),
      unit: isPct ? '%' : unit,
      provider,
      period,
      periodEnd,
      retrievedAt,
      freshness,
      sourceRef,
    });
  };

  pushNum('Revenue', p.revenue);
  pushNum('Gross Profit', p.grossProfit);
  pushNum('Operating Income', p.operatingIncome);
  pushNum('Net Income', p.netIncome);
  const epsVal = p.epsDiluted ?? p.eps;
  if (typeof epsVal === 'number' && isFinite(epsVal)) {
    metrics.push({
      name: 'EPS',
      value: epsVal,
      formattedValue: `$${epsVal.toFixed(2)}`,
      unit: 'USD/share',
      provider,
      period,
      periodEnd,
      retrievedAt,
      freshness,
      sourceRef,
    });
  }
  pushNum('Operating Cash Flow', p.operatingCashFlow);
  pushNum('Capital Expenditures', p.capitalExpenditures);
  pushNum('Free Cash Flow', p.freeCashFlow);
  pushNum('Cash & Equivalents', p.cashAndEquivalents);
  pushNum('Total Debt', p.totalDebt);
  pushNum('Gross Margin', p.grossMargin, true);
  pushNum('Operating Margin', p.operatingMargin, true);
  pushNum('Net Margin', p.netMargin, true);
  pushNum(
    periodType === 'quarterly' ? 'ROE (Quarterly, unannualized)' : 'ROE (Annual)',
    p.roe,
    true
  );
  pushNum('ROA', p.roa, true);

  return metrics;
}

export function buildHiloBreadthContextBlock(
  command: string,
  historyOverride?: HiloBreadthHistoryFile
): string | null {
  const intent = classifyMarketBreadthQuery(command);
  if (!intent.isBreadthQuery) return null;

  const history = historyOverride ?? loadHiloHistory();
  if (!history || history.records.length === 0) {
    const unavailableLines = [
      '[HILO MARKET BREADTH CONTEXT]',
      'Status: UNAVAILABLE (No persisted HILO breadth history found).',
      'Breadth vs. Sentiment: HILO measures 52-week highs and lows, not investor sentiment.',
    ];
    if (intent.isUnsupportedSubset) {
      unavailableLines.push(
        'Unsupported Scope: HILO covers broad US common stocks only and does not compute specific index or sector subset counts.'
      );
    }
    unavailableLines.push(
      'Instruction: State clearly that HILO market-breadth data is currently unavailable. Do not fabricate values. Direct the user to HILO.'
    );
    return unavailableLines.join('\n');
  }

  const latestRec = history.records[history.records.length - 1];
  const takeaway = computeHiloTakeaway({
    evaluatedCount: latestRec.evaluatedCount,
    isComplete: latestRec.isComplete,
    isMature: latestRec.isMature,
    intraday: latestRec.intraday,
    closing: latestRec.closing,
  });
  const lines: string[] = [
    '[HILO MARKET BREADTH CONTEXT]',
    `Latest available session (as-of date): ${latestRec.date}`,
    `Overview Headline (breadth label: ${takeaway.displayLabel}): ${takeaway.headline}${takeaway.supportingSentence ? ` — ${takeaway.supportingSentence}` : ''}`,
    `Universe: ${latestRec.evaluatedCount} evaluated / ${latestRec.eligibleCount} eligible US common stocks (Coverage: ${(latestRec.coverage * 100).toFixed(2)}%, Complete: ${latestRec.isComplete}, Mature: ${latestRec.isMature}, Filter v${latestRec.filterRuleVersion})`,
    `Intraday (session high/low broke prior 251-session range; NOT real-time): New Highs=${latestRec.intraday.newHighs}, New Lows=${latestRec.intraday.newLows}, Net New Highs=${latestRec.intraday.netNewHighs}, H/L Ratio=${latestRec.intraday.highLowRatio !== null ? latestRec.intraday.highLowRatio.toFixed(2) : 'N/A (0 lows)'}`,
    `Closing: New Highs=${latestRec.closing.newHighs}, New Lows=${latestRec.closing.newLows}, Net New Highs=${latestRec.closing.netNewHighs}, H/L Ratio=${latestRec.closing.highLowRatio !== null ? latestRec.closing.highLowRatio.toFixed(2) : 'N/A (0 lows)'}`,
    `Approaching (within 3% of 52W): High=${latestRec.approachingHighCount}, Low=${latestRec.approachingLowCount}`,
  ];

  if (!latestRec.isComplete || !latestRec.isMature) {
    lines.push('Data Quality Warning: Latest session is incomplete or low-maturity. State this limitation explicitly.');
  }

  try {
    const seriesRes = buildHiloHistorySeries(history, null, intent.period);
    if (seriesRes.series.length > 0) {
      const firstPt = seriesRes.series[0];
      const lastPt = seriesRes.series[seriesRes.series.length - 1];
      lines.push(
        `Historical Trend (${intent.period}, ${seriesRes.returnedSessions} sessions): Start=${firstPt.date} (Intraday Net=${firstPt.intradayNetNewHighs ?? 'N/A'}, Closing Net=${firstPt.closingNetNewHighs ?? 'N/A'}) -> End=${lastPt.date} (Intraday Net=${lastPt.intradayNetNewHighs ?? 'N/A'}, Closing Net=${lastPt.closingNetNewHighs ?? 'N/A'})`
      );
    }
  } catch (err: any) {
    lines.push(`Historical Trend Unavailable: ${err?.message || 'Mixed filter versions'}`);
  }

  lines.push('Breadth vs. Sentiment: HILO measures 52-week highs and lows, not investor sentiment. A bullish or bearish breadth reading must not be described as proof that investors are bullish or bearish.');
  if (intent.isUnsupportedSubset) {
    lines.push('Unsupported Scope: ASK Phase 1 does not support sector rankings, S&P 500 constituent filtering, stock lists, or momentum streaks. State this clearly and direct the user to HILO.');
  }

  lines.push('Caveats: Historical records use today\'s eligible HILO universe. Explain the supplied figures without recalculating. Include a link/reference to HILO.');
  return lines.join('\n');
}

export function buildHiloDeterministicAnswer(
  command: string,
  historyOverride?: HiloBreadthHistoryFile
): { output: string; date: string | null } | null {
  const intent = classifyMarketBreadthQuery(command);
  if (!intent.isBreadthQuery) return null;

  const history = historyOverride ?? loadHiloHistory();
  if (!history || history.records.length === 0) {
    return {
      output: [
        'HILO market-breadth data is currently unavailable (no persisted HILO breadth history found).',
        '',
        '[Open HILO](?cmd=HILO)',
      ].join('\n'),
      date: null,
    };
  }

  const latestRec = history.records[history.records.length - 1];
  const takeaway = computeHiloTakeaway({
    evaluatedCount: latestRec.evaluatedCount,
    isComplete: latestRec.isComplete,
    isMature: latestRec.isMature,
    intraday: latestRec.intraday,
    closing: latestRec.closing,
  });

  const lines: string[] = [];
  if (intent.isImprovementQuery) {
    const validRecords = history.records.filter(
      (r) => r.isComplete && r.isMature && r.evaluatedCount > 0
    );
    if (validRecords.length < 40) {
      lines.push(
        `Market breadth improvement comparison is unavailable: at least 40 complete, mature sessions are required (currently ${validRecords.length} available).`
      );
      lines.push(
        'Note: HILO measures 52-week highs and lows (market breadth), not investor sentiment.'
      );
      lines.push('');
      lines.push('[HILO](?cmd=HILO)');
      return { output: lines.join('\n'), date: latestRec.date };
    }
    const prev20 = validRecords.slice(-40, -20);
    const latest20 = validRecords.slice(-20);
    const prevAvg = prev20.reduce((sum, r) => sum + r.closing.netNewHighs, 0) / 20;
    const latestAvg = latest20.reduce((sum, r) => sum + r.closing.netNewHighs, 0) / 20;
    const verdict =
      latestAvg > prevAvg ? 'Improved' : latestAvg < prevAvg ? 'Weakened' : 'Unchanged';
    lines.push(
      `**${verdict}** — 20-session average of daily closing net readings:`
    );
    lines.push(
      `- Latest 20 sessions (${latest20[0].date} to ${latest20[19].date}): **${latestAvg.toFixed(1)}**`
    );
    lines.push(
      `- Preceding 20 sessions (${prev20[0].date} to ${prev20[19].date}): **${prevAvg.toFixed(1)}**`
    );
    lines.push(
      'Note: HILO measures 52-week highs and lows (market breadth), not investor sentiment. A bullish or bearish breadth reading is not proof that investors are bullish or bearish.'
    );
    lines.push('');
    lines.push('[HILO](?cmd=HILO)');
    return { output: lines.join('\n'), date: latestRec.date };
  }

  if (intent.isUnsupportedSubset) {
    lines.push(
      'HILO covers the full eligible US common-stock universe and does not provide S&P 500 constituent-level filtering, sector rankings, or momentum streaks.'
    );
    lines.push('');
  }

  lines.push(`**${takeaway.headline}**`);
  if (takeaway.supportingSentence) {
    lines.push(takeaway.supportingSentence);
  }
  lines.push('');
  lines.push(
    `Latest available session (${latestRec.date}): **${latestRec.closing.newHighs} closing highs** and **${latestRec.closing.newLows} closing lows** (net ${latestRec.closing.netNewHighs}) across ${latestRec.evaluatedCount} evaluated / ${latestRec.eligibleCount} eligible US common stocks.`
  );

  if (intent.isHistoricalQuery) {
    try {
      const seriesRes = buildHiloHistorySeries(history, null, intent.period);
      const validPoints = seriesRes.series.filter((p) => p.closingNetNewHighs !== null);
      if (validPoints.length > 0) {
        const startPt = validPoints[0];
        const endPt = validPoints[validPoints.length - 1];
        const startNet = startPt.closingNetNewHighs as number;
        const endNet = endPt.closingNetNewHighs as number;
        const delta = endNet - startNet;
        const deltaStr = delta >= 0 ? `+${delta}` : `${delta}`;
        lines.push(
          `**${intent.period} Historical Breadth (${seriesRes.returnedSessions} sessions, latest ${latestRec.date})**: Start **${startPt.date}** (closing net ${startNet}) → End **${endPt.date}** (closing net ${endNet}), change **${deltaStr}**.`
        );
      }
    } catch (err: any) {
      lines.push(`Historical ${intent.period} trend unavailable: ${err?.message || 'Mixed filter versions'}.`);
    }
  }

  lines.push(
    'Note: HILO measures 52-week highs and lows (market breadth), not investor sentiment. A bullish or bearish breadth reading is not proof that investors are bullish or bearish.'
  );
  lines.push('');
  lines.push('[HILO](?cmd=HILO)');
  return { output: lines.join('\n'), date: latestRec.date };
}

export async function buildAskFinancialContext(params: {
  command: string;
  tickers: string[];
  fetchers: AskContextFetchers;
  resilience?: QiDataResilience;
}): Promise<AskFinancialContextResult> {
  const { command, tickers, fetchers } = params;
  const resilience = params.resilience || askDataResilience;
  const scope = classifyAskScope(command, tickers);
  const providersSet = new Set<string>();
  let apiCallsConsumed = 0;

  const needChartAndSummary = scope !== 'focused_fundamentals';
  const needFundamentals = scope !== 'focused_market';
  const needNews = scope === 'broad' || scope === 'risks';

  const fndFetcher = fetchers.fetchFundamentals || ((t, pt) => fetchCompanyFundamentals(t, pt, false));
  const threeSpreadOk = fetchers.isThreeSpreadConfigured ? fetchers.isThreeSpreadConfigured() : isThreeSpreadConfigured();

  const contexts: TickerFinancialContext[] = await Promise.all(
    tickers.slice(0, 4).map(async (sym) => {
      const nowIso = new Date().toISOString();
      const ctx: TickerFinancialContext = {
        ticker: sym,
        marketData: [],
        ttmSnapshot: [],
        analystConsensus: [],
        recentNews: [],
        unavailableCategories: ['Segment revenue & segment growth (not provided by current QUORIX data providers)'],
        sources: [],
      };

      const [summaryRes, chartRes, fyRes, qRes, newsRes] = await Promise.all([
        needChartAndSummary || scope === 'focused_fundamentals'
          ? resilience.getOrFetch(`ask:yahoo:summary:${sym}`, DATA_TOOL_TTL_MS.overview, async () => {
              apiCallsConsumed++;
              providersSet.add('YAHOO');
              return fetchers.fetchYahooQuoteSummary(sym);
            }).catch(() => null)
          : Promise.resolve(null),
        needChartAndSummary
          ? resilience.getOrFetch(`ask:yahoo:chart:${sym}`, DATA_TOOL_TTL_MS.quote, async () => {
              apiCallsConsumed++;
              providersSet.add('YAHOO');
              return fetchers.fetchYahooChartSnapshot(sym);
            }).catch(() => null)
          : Promise.resolve(null),
        needFundamentals && threeSpreadOk
          ? resilience.getOrFetch(`ask:3spread:FY:${sym}`, 6 * 60 * 60 * 1000, async () => {
              apiCallsConsumed++;
              providersSet.add('3SPREAD');
              return fndFetcher(sym, 'annual');
            }).catch(() => null)
          : Promise.resolve(null),
        needFundamentals && threeSpreadOk
          ? resilience.getOrFetch(`ask:3spread:Q:${sym}`, 6 * 60 * 60 * 1000, async () => {
              apiCallsConsumed++;
              providersSet.add('3SPREAD');
              return fndFetcher(sym, 'quarterly');
            }).catch(() => null)
          : Promise.resolve(null),
        needNews
          ? resilience.getOrFetch(`ask:yahoo:news:${sym}`, DATA_TOOL_TTL_MS.news, async () => {
              apiCallsConsumed++;
              providersSet.add('YAHOO');
              return fetchers.fetchYahooSearch(sym, 0, 5);
            }).catch(() => ({ quotes: [], news: [] }))
          : Promise.resolve({ quotes: [], news: [] }),
      ]);

      if (summaryRes || chartRes) {
        ctx.sources.push({
          title: `Yahoo Finance: ${sym}`,
          publisher: 'Yahoo Finance',
          domain: 'finance.yahoo.com',
          url: `https://finance.yahoo.com/quote/${encodeURIComponent(sym)}`,
        });
      }

      if (summaryRes) {
        ctx.companyName = summaryRes.price?.longName || summaryRes.price?.shortName || sym;
        ctx.sector = summaryRes.assetProfile?.sector;
        ctx.industry = summaryRes.assetProfile?.industry;
        ctx.businessSummary = summaryRes.assetProfile?.longBusinessSummary;

        const mktTimeSec = summaryRes.price?.regularMarketTime?.raw ?? summaryRes.price?.regularMarketTime;
        const marketDateStr =
          typeof mktTimeSec === 'number' && isFinite(mktTimeSec)
            ? new Date(mktTimeSec * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) + ' ET'
            : new Date().toLocaleDateString('en-CA');
        const price = chartRes?.price ?? summaryRes.price?.regularMarketPrice?.raw;
        if (typeof price === 'number' && isFinite(price)) {
          ctx.marketData.push({
            name: 'Current Price',
            value: price,
            formattedValue: `$${price.toFixed(2)}`,
            unit: 'USD',
            provider: 'YAHOO',
            period: `Quote as of ${marketDateStr}`,
            retrievedAt: nowIso,
            freshness: 'FRESH',
            sourceRef: `YAHOO:${sym}:price`,
          });
        }
        const mktCap = summaryRes.price?.marketCap?.raw ?? summaryRes.summaryDetail?.marketCap?.raw;
        if (typeof mktCap === 'number' && isFinite(mktCap)) {
          ctx.marketData.push({
            name: 'Market Cap',
            value: mktCap,
            formattedValue: fmtCurrency(mktCap),
            unit: 'USD',
            provider: 'YAHOO',
            period: 'Current Market',
            retrievedAt: nowIso,
            freshness: 'FRESH',
            sourceRef: `YAHOO:${sym}:marketCap`,
          });
        }
        const trailingPE = summaryRes.summaryDetail?.trailingPE?.raw;
        if (typeof trailingPE === 'number' && isFinite(trailingPE)) {
          ctx.marketData.push({
            name: 'Trailing P/E',
            value: trailingPE,
            formattedValue: `${trailingPE.toFixed(2)}x`,
            unit: 'x',
            provider: 'YAHOO',
            period: 'TTM',
            retrievedAt: nowIso,
            freshness: 'FRESH',
            sourceRef: `YAHOO:${sym}:trailingPE`,
          });
        }
        const divYield = summaryRes.summaryDetail?.dividendYield?.raw;
        if (typeof divYield === 'number' && isFinite(divYield)) {
          ctx.marketData.push({
            name: 'Dividend Yield',
            value: divYield,
            formattedValue: fmtPercent(divYield),
            unit: '%',
            provider: 'YAHOO',
            period: 'TTM',
            retrievedAt: nowIso,
            freshness: 'FRESH',
            sourceRef: `YAHOO:${sym}:dividendYield`,
          });
        }

        const fd = summaryRes.financialData || {};
        const addTtm = (name: string, raw: any, isPct = false) => {
          const val = raw?.raw;
          if (typeof val !== 'number' || !isFinite(val)) return;
          ctx.ttmSnapshot.push({
            name,
            value: val,
            formattedValue: isPct ? fmtPercent(val) : fmtCurrency(val),
            unit: isPct ? '%' : 'USD',
            provider: 'YAHOO',
            period: 'TTM Snapshot',
            retrievedAt: nowIso,
            freshness: 'FRESH',
            sourceRef: `YAHOO:${sym}:financialData`,
          });
        };
        addTtm('TTM Revenue', fd.totalRevenue);
        addTtm('Quarterly YoY Revenue Growth (MRQ)', fd.revenueGrowth, true);
        addTtm('TTM Gross Margin', fd.grossMargins, true);
        addTtm('TTM Operating Margin', fd.operatingMargins, true);
        addTtm('TTM Profit Margin', fd.profitMargins, true);
        addTtm('TTM Free Cash Flow', fd.freeCashflow);
        addTtm('TTM ROE', fd.returnOnEquity, true);
        addTtm('TTM ROA', fd.returnOnAssets, true);
        addTtm('Total Cash & Short-Term Investments (MRQ, incl. marketable securities)', fd.totalCash);
        addTtm('Total Debt (MRQ)', fd.totalDebt);
        if (typeof fd.debtToEquity?.raw === 'number') {
          ctx.ttmSnapshot.push({
            name: 'Debt-to-Equity',
            value: fd.debtToEquity.raw,
            formattedValue: `${fd.debtToEquity.raw.toFixed(2)}%`,
            unit: '%',
            provider: 'YAHOO',
            period: 'MRQ Snapshot',
            retrievedAt: nowIso,
            freshness: 'FRESH',
            sourceRef: `YAHOO:${sym}:financialData`,
          });
        }
        if (typeof fd.currentRatio?.raw === 'number') {
          ctx.ttmSnapshot.push({
            name: 'Current Ratio',
            value: fd.currentRatio.raw,
            formattedValue: `${fd.currentRatio.raw.toFixed(2)}x`,
            unit: 'x',
            provider: 'YAHOO',
            period: 'MRQ Snapshot',
            retrievedAt: nowIso,
            freshness: 'FRESH',
            sourceRef: `YAHOO:${sym}:financialData`,
          });
        }

        if (typeof fd.targetMeanPrice?.raw === 'number') {
          ctx.analystConsensus.push({
            name: 'Mean Price Target',
            value: fd.targetMeanPrice.raw,
            formattedValue: `$${fd.targetMeanPrice.raw.toFixed(2)}`,
            unit: 'USD',
            provider: 'YAHOO',
            period: 'Current',
            retrievedAt: nowIso,
            freshness: 'FRESH',
            sourceRef: `YAHOO:${sym}:priceTarget`,
          });
        }
        const trend = Array.isArray(summaryRes?.recommendationTrend?.trend)
          ? summaryRes.recommendationTrend.trend
          : [];
        const currentTrend = trend.find(
          (row: any) => String(row?.period || '').trim().toLowerCase() === '0m'
        );
        const computed = computeAnrConsensus(currentTrend);
        if (computed.total > 0 && computed.mean !== null) {
          const sb = Number(currentTrend?.strongBuy) || 0;
          const b = Number(currentTrend?.buy) || 0;
          const h = Number(currentTrend?.hold) || 0;
          const s = Number(currentTrend?.sell) || 0;
          const ss = Number(currentTrend?.strongSell) || 0;
          ctx.analystConsensus.push(
            {
              name: 'Computed Consensus Rating',
              value: computed.label,
              formattedValue: `${computed.label} (mean ${computed.mean.toFixed(2)} on a 1-5 scale; 1 = Strong Buy, 5 = Strong Sell)`,
              unit: 'rating',
              provider: 'YAHOO',
              period: '0m',
              retrievedAt: nowIso,
              freshness: 'FRESH',
              sourceRef: `YAHOO:${sym}:analyst`,
            },
            {
              name: 'Analyst Breakdown (0m)',
              value: `${sb}/${b}/${h}/${s}/${ss}`,
              formattedValue: `${sb} Strong Buy / ${b} Buy / ${h} Hold / ${s} Sell / ${ss} Strong Sell (${computed.total} analysts)`,
              unit: 'analysts',
              provider: 'YAHOO',
              period: '0m',
              retrievedAt: nowIso,
              freshness: 'FRESH',
              sourceRef: `YAHOO:${sym}:analyst`,
            }
          );
        }
        const yahooKey = fd.recommendationKey
          ? String(fd.recommendationKey).replace(/_/g, ' ').toUpperCase()
          : null;
        if (yahooKey && (computed.total === 0 || yahooKey !== computed.label)) {
          const yMean =
            typeof fd.recommendationMean?.raw === 'number'
              ? fd.recommendationMean.raw.toFixed(2)
              : null;
          const yCount =
            typeof fd.numberOfAnalystOpinions?.raw === 'number'
              ? fd.numberOfAnalystOpinions.raw
              : null;
          const yDetails = [yMean, yCount !== null ? `${yCount} analysts` : null]
            .filter(Boolean)
            .join(', ');
          ctx.analystConsensus.push({
            name: 'Yahoo Consensus (separate aggregate)',
            value: yahooKey,
            formattedValue: `Yahoo publishes a separate consensus of ${yahooKey}${yDetails ? ` (${yDetails})` : ''}, based on a different analyst set.`,
            unit: 'rating',
            provider: 'YAHOO',
            period: 'Current Consensus',
            retrievedAt: nowIso,
            freshness: 'FRESH',
            sourceRef: `YAHOO:${sym}:analyst`,
          });
        }
      }

      if (fyRes?.success && Array.isArray(fyRes.periods) && fyRes.periods.length > 0) {
        const sortedFy = sortPeriodsByDateDesc(fyRes.periods);
        const latest = sortedFy[0];
        ctx.latestAnnual = {
          periodLabel: latest.periodLabel || latest.label || latest.periodEnd,
          periodEnd: latest.periodEnd,
          provider: '3SPREAD',
          freshness: fyRes.source === 'cache' ? 'CACHED' : 'FRESH',
          metrics: extractPeriodMetrics(latest, '3SPREAD', nowIso, fyRes.source === 'cache' ? 'CACHED' : 'FRESH', 'annual'),
        };
        ctx.sources.push({
          title: `3spread Annual Financials: ${sym}`,
          publisher: '3spread',
          domain: '3spread.com',
          url: 'https://3spread.com',
        });
      } else if (needFundamentals) {
        ctx.unavailableCategories.push('Latest Annual Financial Statements (3SPREAD unavailable)');
      }

      if (qRes?.success && Array.isArray(qRes.periods) && qRes.periods.length > 0) {
        const sortedQ = sortPeriodsByDateDesc(qRes.periods);
        const latestQ = sortedQ[0];
        ctx.latestQuarterly = {
          periodLabel: latestQ.periodLabel || latestQ.label || latestQ.periodEnd,
          periodEnd: latestQ.periodEnd,
          provider: '3SPREAD',
          freshness: qRes.source === 'cache' ? 'CACHED' : 'FRESH',
          metrics: extractPeriodMetrics(latestQ, '3SPREAD', nowIso, qRes.source === 'cache' ? 'CACHED' : 'FRESH', 'quarterly'),
        };
      } else if (needFundamentals) {
        ctx.unavailableCategories.push('Latest Quarterly Financial Statements (3SPREAD unavailable)');
      }

      if (Array.isArray(newsRes?.news)) {
        ctx.recentNews = newsRes.news
          .filter((n: any) => n?.title && n?.link)
          .slice(0, 4)
          .map((n: any) => ({
            title: n.title,
            publisher: n.publisher || 'Yahoo Finance',
            link: n.link,
          }));
      }

      return ctx;
    })
  );

  // Build structured prompt block & numeric context
  const blocks: string[] = [];
  const allSources: Array<{ title: string; publisher: string; domain: string; url: string }> = [];

  for (const c of contexts) {
    const lines: string[] = [];
    lines.push(`=== ${c.ticker}${c.companyName ? ` (${c.companyName})` : ''} ===`);
    if (c.sector || c.industry) lines.push(`Sector/Industry: ${[c.sector, c.industry].filter(Boolean).join(' / ')}`);
    if (c.businessSummary) lines.push(`Business Summary: ${c.businessSummary.slice(0, 450)}`);

    if (c.marketData.length > 0) {
      lines.push(`\n[Current Market Data (${c.marketData[0].period}; retrieved ${new Date(c.marketData[0].retrievedAt).toLocaleDateString('en-CA')})]`);
      for (const m of c.marketData) {
        lines.push(`- ${m.name}: ${m.formattedValue} (${m.period}, ${m.provider}, ${m.freshness})`);
      }
    }
    if (c.latestAnnual && c.latestQuarterly) {
      const fyYearMatch = c.latestAnnual.periodLabel.match(/(\d{4})/) || c.latestAnnual.periodEnd.match(/^(\d{4})/);
      const qYearMatch = c.latestQuarterly.periodLabel.match(/(?:20)?(\d{2})\b/) || c.latestQuarterly.periodEnd.match(/^(\d{4})/);
      const fyYear = fyYearMatch ? parseInt(fyYearMatch[1].length === 2 ? `20${fyYearMatch[1]}` : fyYearMatch[1], 10) : NaN;
      const qYear = qYearMatch ? parseInt(qYearMatch[1].length === 2 ? `20${qYearMatch[1]}` : qYearMatch[1], 10) : NaN;
      if (!isNaN(fyYear) && !isNaN(qYear) && qYear > fyYear) {
        lines.push(`\nNote: FY${qYear} is in progress; FY${fyYear} is the latest completed fiscal year.`);
      }
    }
    if (c.latestAnnual) {
      lines.push(`\n[Latest Reported Annual: ${c.latestAnnual.periodLabel}, Period End: ${c.latestAnnual.periodEnd}, Provider: ${c.latestAnnual.provider}, Freshness: ${c.latestAnnual.freshness}]`);
      for (const m of c.latestAnnual.metrics) {
        lines.push(`- ${m.name}: ${m.formattedValue}`);
      }
    }
    if (c.latestQuarterly) {
      lines.push(`\n[Latest Reported Quarterly: ${c.latestQuarterly.periodLabel}, Period End: ${c.latestQuarterly.periodEnd}, Provider: ${c.latestQuarterly.provider}, Freshness: ${c.latestQuarterly.freshness}]`);
      for (const m of c.latestQuarterly.metrics) {
        lines.push(`- ${m.name}: ${m.formattedValue}`);
      }
    }
    if (c.ttmSnapshot.length > 0) {
      lines.push(`\n[TTM / MRQ Snapshot (YAHOO — NOT a substitute for annual/quarterly filings)]`);
      for (const m of c.ttmSnapshot) {
        lines.push(`- ${m.name}: ${m.formattedValue} (${m.period})`);
      }
    }
    if (c.analystConsensus.length > 0) {
      lines.push(`\n[Analyst Consensus (YAHOO)]`);
      for (const m of c.analystConsensus) {
        lines.push(`- ${m.name}: ${m.formattedValue}`);
      }
    }
    if (c.recentNews.length > 0) {
      lines.push(`\n[Recent News Headlines (YAHOO)]`);
      for (const n of c.recentNews) {
        lines.push(`- ${n.title} (${n.publisher})`);
      }
    }
    lines.push(`\n[Unavailable Data]`);
    for (const u of c.unavailableCategories) {
      lines.push(`- ${u}`);
    }

    blocks.push(lines.join('\n'));
    allSources.push(...c.sources);
  }

  const hiloBlock = buildHiloBreadthContextBlock(command);
  if (hiloBlock) {
    blocks.unshift(hiloBlock);
    providersSet.add('HILO');
  }

  const promptBlock = blocks.join('\n\n');
  return {
    scope,
    tickers,
    contexts,
    promptBlock,
    numericContext: promptBlock,
    providersCalled: Array.from(providersSet),
    apiCallsConsumed,
    sources: allSources.slice(0, 8),
  };
}

function firstTwoSentences(text?: string | null): string | null {
  if (!text || typeof text !== 'string') return null;
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  const matches = cleaned.match(/[^.!?]+[.!?]+(?:\s|$)/g);
  if (!matches || matches.length === 0) return cleaned;
  return matches.slice(0, 2).join('').trim();
}

function metricNum(metrics: StructuredMetric[] | undefined, name: string): number | null {
  const m = metrics?.find((x) => x.name === name);
  return typeof m?.value === 'number' && Number.isFinite(m.value) ? m.value : null;
}

function toFraction(v: number | null): number | null {
  if (v === null || !Number.isFinite(v)) return null;
  return Math.abs(v) > 1.5 ? v / 100 : v;
}

function buildPeriodOverview(
  period: TickerFinancialContext['latestAnnual']
): {
  label: string | null;
  revenue: number | null;
  eps: number | null;
  operatingMargin: number | null;
  totalDebt: number | null;
  cash: number | null;
} | null {
  if (!period) return null;
  return {
    label: period.periodLabel || period.periodEnd || null,
    revenue: metricNum(period.metrics, 'Revenue'),
    eps: metricNum(period.metrics, 'EPS'),
    operatingMargin: toFraction(metricNum(period.metrics, 'Operating Margin')),
    totalDebt: metricNum(period.metrics, 'Total Debt'),
    cash: metricNum(period.metrics, 'Cash & Equivalents'),
  };
}

export function buildQiTickerOverviewData(ctx: TickerFinancialContext | undefined | null) {
  if (!ctx) return null;
  const priceMetric = ctx.marketData.find((m) => m.name === 'Current Price');
  const asOfMatch = priceMetric?.period?.match(/(\d{4}-\d{2}-\d{2})/);
  return {
    sector: ctx.sector || null,
    industry: ctx.industry || null,
    businessFocus: firstTwoSentences(ctx.businessSummary),
    annual: buildPeriodOverview(ctx.latestAnnual),
    quarterly: buildPeriodOverview(ctx.latestQuarterly),
    ttm: {
      revenue: metricNum(ctx.ttmSnapshot, 'TTM Revenue'),
      revenueGrowth: toFraction(metricNum(ctx.ttmSnapshot, 'Quarterly YoY Revenue Growth (MRQ)')),
      grossMargin: toFraction(metricNum(ctx.ttmSnapshot, 'TTM Gross Margin')),
      operatingMargin: toFraction(metricNum(ctx.ttmSnapshot, 'TTM Operating Margin')),
      profitMargin: toFraction(metricNum(ctx.ttmSnapshot, 'TTM Profit Margin')),
      freeCashFlow: metricNum(ctx.ttmSnapshot, 'TTM Free Cash Flow'),
      roe: toFraction(metricNum(ctx.ttmSnapshot, 'TTM ROE')),
      debtToEquity: metricNum(ctx.ttmSnapshot, 'Debt-to-Equity'),
      currentRatio: metricNum(ctx.ttmSnapshot, 'Current Ratio'),
    },
    market: {
      asOf: asOfMatch ? asOfMatch[1] : null,
      price: metricNum(ctx.marketData, 'Current Price'),
      marketCap: metricNum(ctx.marketData, 'Market Cap'),
      trailingPE: metricNum(ctx.marketData, 'Trailing P/E'),
      dividendYield: toFraction(metricNum(ctx.marketData, 'Dividend Yield')),
    },
  };
}
