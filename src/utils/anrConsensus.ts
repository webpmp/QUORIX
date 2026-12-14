export interface AnrRatingCounts {
  strongBuy?: number | null;
  buy?: number | null;
  hold?: number | null;
  sell?: number | null;
  strongSell?: number | null;
}

export type AnrConsensusTier =
  | 'STRONG BUY'
  | 'BUY'
  | 'HOLD'
  | 'SELL'
  | 'STRONG SELL'
  | 'N/A';

export interface AnrConsensusResult {
  label: AnrConsensusTier;
  mean: number | null;
  total: number;
}

const toNonNegInt = (val: unknown): number =>
  typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;

/**
 * Derives the analyst consensus rating tier from the 5-bucket rating counts
 * using a 1..5 weighted mean (1 = Strong Buy, 5 = Strong Sell).
 */
export function computeAnrConsensus(counts?: AnrRatingCounts | null): AnrConsensusResult {
  if (!counts) {
    return { label: 'N/A', mean: null, total: 0 };
  }

  const sb = toNonNegInt(counts.strongBuy);
  const b = toNonNegInt(counts.buy);
  const h = toNonNegInt(counts.hold);
  const s = toNonNegInt(counts.sell);
  const ss = toNonNegInt(counts.strongSell);

  const total = sb + b + h + s + ss;
  if (total === 0) {
    return { label: 'N/A', mean: null, total: 0 };
  }

  const mean = (sb * 1 + b * 2 + h * 3 + s * 4 + ss * 5) / total;

  let label: AnrConsensusTier;
  if (mean <= 1.5) {
    label = 'STRONG BUY';
  } else if (mean <= 2.5) {
    label = 'BUY';
  } else if (mean <= 3.5) {
    label = 'HOLD';
  } else if (mean <= 4.5) {
    label = 'SELL';
  } else {
    label = 'STRONG SELL';
  }

  return { label, mean, total };
}

export function formatAnrConsensusDisplay(result: AnrConsensusResult): string {
  if (result.label === 'N/A' || result.mean === null) {
    return 'N/A';
  }
  return `${result.label} · ${result.mean.toFixed(2)}`;
}
