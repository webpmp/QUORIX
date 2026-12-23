import type { FundamentalsPeriodItem } from '../types';

export interface SplitEvent {
  date: string;  // YYYY-MM-DD
  ratio: number; // numerator / denominator (e.g. 4 for 4:1, 10 for 10:1)
}

export interface RetainedSharePoint {
  period: FundamentalsPeriodItem;
  diluted: number;
  basic: number | null;
  spread: number | null; // diluted - basic (weighted-avg count difference)
  yoyPct: number | null; // null for first retained year or gap > 1 fiscal year
  yoyLabel: string;
}

export interface ShareContinuityResult {
  points: RetainedSharePoint[];
  omittedCount: number;
  cutoffReason: string | null;
  cutoffNote: string | null;
  cutoffType: 'none' | 'split' | 'unexplained';
  splitsVerified: boolean;
}

/**
 * Conservative unexplained-change ratio threshold.
 * Rationale: normal annual diluted share-count movement for large-cap issuers
 * rarely exceeds ~10% buyback shrink or ~15% issuance/SBC expansion, while the
 * smallest common forward stock split is 2:1 (2.0x / 0.5x). A 1.6x threshold
 * (ratio >= 1.6 or <= 0.625) clears normal annual movement while reliably
 * flagging unadjusted 2:1, 3:1, 4:1, 10:1, and 20:1 splits.
 */
export const UNEXPLAINED_RATIO_HIGH = 1.6;
export const UNEXPLAINED_RATIO_LOW = 1 / UNEXPLAINED_RATIO_HIGH; // 0.625

/** Relative tolerance when matching an observed ratio to a split factor. */
export const SPLIT_MATCH_TOLERANCE = 0.15;

function ratioMatchesFactor(observed: number, factor: number): boolean {
  if (!Number.isFinite(observed) || !Number.isFinite(factor) || factor <= 0) return false;
  return Math.abs(observed / factor - 1) <= SPLIT_MATCH_TOLERANCE;
}

function getCandidateSplitFactors(splits: SplitEvent[], afterDate: string): number[] {
  const relevant = splits
    .filter((s) => s.date > afterDate && Number.isFinite(s.ratio) && s.ratio > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const factors = new Set<number>();
  let cumulative = 1;
  for (const s of relevant) {
    factors.add(s.ratio);
    factors.add(1 / s.ratio);
    cumulative *= s.ratio;
    factors.add(cumulative);
    factors.add(1 / cumulative);
  }
  return Array.from(factors);
}

/**
 * Evaluates annual diluted weighted-average share continuity from newest to
 * oldest. Never rescales historical values and never interpolates missing years.
 */
export function evaluateAnnualShareContinuity(
  periods: FundamentalsPeriodItem[],
  splits: SplitEvent[] = [],
  splitsVerified = true
): ShareContinuityResult {
  const valid = periods
    .filter(
      (p) =>
        typeof p.sharesDiluted === 'number' &&
        Number.isFinite(p.sharesDiluted) &&
        p.sharesDiluted > 0
    )
    .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));

  if (valid.length === 0) {
    return {
      points: [],
      omittedCount: 0,
      cutoffReason: null,
      cutoffNote: null,
      cutoffType: 'none',
      splitsVerified,
    };
  }

  let cutIndex = 0; // keep valid[cutIndex .. valid.length - 1]
  let cutoffReason: string | null = null;
  let cutoffType: 'none' | 'split' | 'unexplained' = 'none';

  for (let i = valid.length - 1; i >= 1; i--) {
    const newer = valid[i];
    const older = valid[i - 1];
    const observedRatio = newer.sharesDiluted! / older.sharesDiluted!;

    const candidateFactors = splitsVerified
      ? getCandidateSplitFactors(splits, older.periodEnd)
      : [];
    const matchedFactor = candidateFactors.find((f) => ratioMatchesFactor(observedRatio, f));

    if (matchedFactor !== undefined && Math.abs(matchedFactor - 1) > SPLIT_MATCH_TOLERANCE) {
      cutIndex = i;
      cutoffType = 'split';
      cutoffReason = `Split-related discontinuity detected between ${older.periodLabel} and ${newer.periodLabel} (${observedRatio.toFixed(2)}x ratio matching ${matchedFactor.toFixed(2)}x split factor).`;
      break;
    }

    if (observedRatio >= UNEXPLAINED_RATIO_HIGH || observedRatio <= UNEXPLAINED_RATIO_LOW) {
      cutIndex = i;
      cutoffType = 'unexplained';
      cutoffReason = splitsVerified
        ? `Unexplained large share-count change between ${older.periodLabel} and ${newer.periodLabel} (${observedRatio.toFixed(2)}x ratio).`
        : `Unexplained large share-count change between ${older.periodLabel} and ${newer.periodLabel} (${observedRatio.toFixed(2)}x ratio); split history could not be verified.`;
      break;
    }
  }

  const retained = valid.slice(cutIndex);
  let cutoffNote: string | null = null;
  if (cutIndex > 0) {
    const firstOmitted = valid[0].periodLabel;
    const lastOmitted = valid[cutIndex - 1].periodLabel;
    const range = cutIndex === 1 ? firstOmitted : `${firstOmitted}–${lastOmitted}`;
    const label = cutoffType === 'split' ? 'not split-adjusted' : 'unexplained share jump';
    cutoffNote = `${range} omitted: ${label}${splitsVerified ? '' : ' (splits unverified)'}`;
  }
  const points: RetainedSharePoint[] = retained.map((p, idx) => {
    const diluted = p.sharesDiluted!;
    const basic =
      typeof p.sharesBasic === 'number' && Number.isFinite(p.sharesBasic) && p.sharesBasic > 0
        ? p.sharesBasic
        : null;
    const spread = basic !== null ? diluted - basic : null;

    let yoyPct: number | null = null;
    let yoyLabel = 'n/a';
    if (idx > 0) {
      const prev = retained[idx - 1];
      // Suppress YoY across gaps greater than one fiscal year
      if (p.fiscalYear - prev.fiscalYear === 1 && prev.sharesDiluted! > 0) {
        yoyPct = ((diluted / prev.sharesDiluted!) - 1) * 100;
        const sign = yoyPct >= 0 ? '+' : '';
        yoyLabel = `${sign}${yoyPct.toFixed(2)}%`;
      }
    }

    return { period: p, diluted, basic, spread, yoyPct, yoyLabel };
  });

  return {
    points,
    omittedCount: cutIndex,
    cutoffReason,
    cutoffNote,
    cutoffType,
    splitsVerified,
  };
}
