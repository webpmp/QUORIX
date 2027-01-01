import { computeAnrConsensus, type AnrConsensusTier } from './anrConsensus';

export interface QiAnalystBlockItem {
  ticker: string;
  name: string;
  label: AnrConsensusTier;
  mean: number;
  total: number;
  counts: {
    strongBuy: number;
    buy: number;
    hold: number;
    sell: number;
    strongSell: number;
  };
  currentPrice: number | null;
  lastClose?: number | null;
  targetMeanPrice: number | null;
  targetLowPrice?: number | null;
  targetHighPrice?: number | null;
  impliedUpsidePct: number | null;
  yahooConsensus: {
    label: string;
    mean: number | null;
    analystCount: number | null;
  } | null;
  summaryLine: string;
  adviceNote?: string;
  sources: Array<{ title: string; url: string; publisher?: string }>;
}

export interface QiAnalystPayload {
  type: 'analyst';
  items: QiAnalystBlockItem[];
}

export const BUY_ADVICE_QUERY_RE = /\b(should\s+i\s+(?:buy|sell)|is\s+[a-z0-9.-]+\s+a\s+buy)\b/i;

export function buildQiAnalystBlockItem(params: {
  ticker: string;
  summary: any;
  chart: any;
  isBuyAdviceQuery?: boolean;
}): QiAnalystBlockItem | null {
  const { ticker, summary, chart, isBuyAdviceQuery = false } = params;
  const sym = ticker.toUpperCase();
  const fin = summary?.financialData || {};
  const priceObj = summary?.price || {};
  const trend = Array.isArray(summary?.recommendationTrend?.trend)
    ? summary.recommendationTrend.trend
    : [];
  const currentTrend = trend.find(
    (row: any) => String(row?.period || '').trim().toLowerCase() === '0m'
  );

  const computed = computeAnrConsensus(currentTrend);
  if (computed.total === 0 || computed.mean === null || computed.label === 'N/A') {
    return null;
  }

  const counts = {
    strongBuy: Number(currentTrend?.strongBuy) || 0,
    buy: Number(currentTrend?.buy) || 0,
    hold: Number(currentTrend?.hold) || 0,
    sell: Number(currentTrend?.sell) || 0,
    strongSell: Number(currentTrend?.strongSell) || 0,
  };

  const currentPrice =
    typeof chart?.price === 'number' && chart.price > 0
      ? chart.price
      : typeof fin?.currentPrice?.raw === 'number' && fin.currentPrice.raw > 0
        ? fin.currentPrice.raw
        : null;
  const targetMeanPrice =
    typeof fin?.targetMeanPrice?.raw === 'number' && Number.isFinite(fin.targetMeanPrice.raw)
      ? fin.targetMeanPrice.raw
      : null;
  const targetLowPrice =
    typeof fin?.targetLowPrice?.raw === 'number' && Number.isFinite(fin.targetLowPrice.raw)
      ? fin.targetLowPrice.raw
      : null;
  const targetHighPrice =
    typeof fin?.targetHighPrice?.raw === 'number' && Number.isFinite(fin.targetHighPrice.raw)
      ? fin.targetHighPrice.raw
      : null;
  const impliedUpsidePct =
    currentPrice !== null && currentPrice > 0 && targetMeanPrice !== null
      ? ((targetMeanPrice - currentPrice) / currentPrice) * 100
      : null;

  const yahooKey =
    typeof fin?.recommendationKey === 'string' && fin.recommendationKey.trim()
      ? fin.recommendationKey.replace(/_/g, ' ').toUpperCase()
      : null;
  const yahooMean =
    typeof fin?.recommendationMean?.raw === 'number' && Number.isFinite(fin.recommendationMean.raw)
      ? fin.recommendationMean.raw
      : null;
  const yahooCount =
    typeof fin?.numberOfAnalystOpinions?.raw === 'number' &&
    Number.isFinite(fin.numberOfAnalystOpinions.raw)
      ? fin.numberOfAnalystOpinions.raw
      : null;

  const yahooConsensus =
    yahooKey && yahooKey !== computed.label
      ? { label: yahooKey, mean: yahooMean, analystCount: yahooCount }
      : null;

  let summaryLine = `${sym} consensus: ${computed.label} (mean ${computed.mean.toFixed(2)} on a 1-5 scale; 1 = Strong Buy, 5 = Strong Sell), ${computed.total} analysts.`;
  if (targetMeanPrice !== null && currentPrice !== null && impliedUpsidePct !== null) {
    const sign = impliedUpsidePct >= 0 ? '+' : '';
    summaryLine += ` Mean price target $${targetMeanPrice.toFixed(2)} (${sign}${impliedUpsidePct.toFixed(2)}% vs $${currentPrice.toFixed(2)} close).`;
  } else if (targetMeanPrice !== null) {
    summaryLine += ` Mean price target $${targetMeanPrice.toFixed(2)}.`;
  }

  if (yahooConsensus) {
    const yDetails = [
      yahooConsensus.mean !== null ? yahooConsensus.mean.toFixed(2) : null,
      yahooConsensus.analystCount !== null ? `${yahooConsensus.analystCount} analysts` : null,
    ]
      .filter(Boolean)
      .join(', ');
    summaryLine += ` Yahoo publishes a separate consensus of ${yahooConsensus.label}${yDetails ? ` (${yDetails})` : ''}, based on a different analyst set.`;
  }

  const name = priceObj.longName || priceObj.shortName || chart?.name || sym;

  return {
    ticker: sym,
    name,
    label: computed.label,
    mean: computed.mean,
    total: computed.total,
    counts,
    currentPrice,
    lastClose: currentPrice,
    targetMeanPrice,
    targetLowPrice,
    targetHighPrice,
    impliedUpsidePct,
    yahooConsensus,
    summaryLine,
    ...(isBuyAdviceQuery
      ? { adviceNote: 'Note: This reflects analyst consensus, not personal investment advice.' }
      : {}),
    sources: [
      {
        title: `Yahoo Finance Analyst Estimates: ${sym}`,
        url: `https://finance.yahoo.com/quote/${encodeURIComponent(sym)}/analysis`,
        publisher: 'Yahoo Finance',
      },
    ],
  };
}
