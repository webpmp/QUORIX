import type {
  ScreenerCompanyFactors,
  ScreenerCompanyFactorDetails,
  ScreenerCompanyPercentiles,
  ScreenerSnapshotCompany,
  CompanyAnomalyFlags,
  ProfitabilitySource,
} from './types';

export const QUALITY_GROWTH_SCORED_FACTORS = [
  'fcf_margin',
  'revenue_growth_yoy',
  'roic',
  'altman_z_book',
] as const;

export const QUALITY_GROWTH_ALL_FACTORS = [
  'fcf_margin',
  'revenue_growth_yoy',
  'roic',
  'altman_z_book',
  'operating_margin',
  'net_margin',
] as const;

export type QualityGrowthScoredFactorName = typeof QUALITY_GROWTH_SCORED_FACTORS[number];
export type QualityGrowthFactorName = typeof QUALITY_GROWTH_ALL_FACTORS[number];

/**
 * Checks whether an SIC code falls within the financial range 6000–6999 inclusive.
 */
export function isFinancialSic(sic?: string | null): boolean {
  if (!sic || typeof sic !== 'string') return false;
  const cleaned = sic.trim();
  if (!cleaned) return false;
  const num = parseInt(cleaned, 10);
  if (isNaN(num)) return false;
  return num >= 6000 && num <= 6999;
}

/**
 * Deterministically resolves a primary ticker symbol from filer_tickers array.
 */
export function resolvePrimaryTicker(tickers?: string[] | null): string | null {
  if (!tickers || !Array.isArray(tickers) || tickers.length === 0) return null;
  for (const t of tickers) {
    if (typeof t === 'string' && t.trim().length > 0) {
      return t.trim().toUpperCase();
    }
  }
  return null;
}

export interface CandidateCompanyPeriod {
  period_end: string;
  fiscal_year: number;
  factors: Partial<ScreenerCompanyFactors>;
  operating_margin: number | null;
  net_margin: number | null;
}

export interface CandidateCompany {
  cik: string;
  ticker: string;
  company_name: string;
  sic?: string;
  spine?: string;
  periods: Map<string, CandidateCompanyPeriod>;
}

export interface SelectedPeriodResult {
  period: CandidateCompanyPeriod;
  fallbackApplied: boolean;
  profitabilitySource: ProfitabilitySource;
}

/**
 * Period Selection Algorithm with Operating Profitability Gate & Controlled Net-Margin Fallback:
 * Evaluates candidate periods strictly by exact period_end:
 * 1. Filter out stale periods (> 18 months from reference date or future).
 * 2. Operating margin must be finite and strictly > 0.
 *    If operating margin is missing/null/undefined, checks if net margin is finite and strictly > 0 on the exact same period.
 *    If operating margin is finite and <= 0, net margin CANNOT override it (disqualified).
 * 3. fcf_margin is mandatory and finite.
 * 4. At least two of the remaining three scored factors are valid.
 * 5. Returns newest qualifying period, whether fallback was needed, and profitability source.
 */
export function selectBestPeriodForCompany(
  company: CandidateCompany,
  referenceDate: Date = new Date('2026-11-29T12:00:00Z'),
  maxStalenessDays = 548
): SelectedPeriodResult | null {
  const maxStalenessMs = maxStalenessDays * 24 * 60 * 60 * 1000;
  const periods = Array.from(company.periods.values()).sort((a, b) =>
    b.period_end.localeCompare(a.period_end)
  );

  if (periods.length === 0) return null;

  let qualifyingPeriod: CandidateCompanyPeriod | null = null;
  let selectedProfitabilitySource: ProfitabilitySource | null = null;
  let selectedIndex = -1;

  for (let i = 0; i < periods.length; i++) {
    const p = periods[i];
    const pDate = new Date(p.period_end);
    const ageMs = referenceDate.getTime() - pDate.getTime();
    if (isNaN(ageMs) || ageMs < 0 || ageMs > maxStalenessMs) {
      continue;
    }

    let profSource: ProfitabilitySource | null = null;

    if (
      p.operating_margin !== null &&
      p.operating_margin !== undefined &&
      Number.isFinite(p.operating_margin)
    ) {
      if (p.operating_margin > 0) {
        profSource = 'operating_margin';
      } else {
        // Explicit non-positive operating margin (<= 0) disqualifies this period; net margin cannot override it.
        continue;
      }
    } else {
      // Operating margin is missing/null/undefined; check net_margin fallback on EXACT SAME period
      if (
        p.net_margin !== null &&
        p.net_margin !== undefined &&
        Number.isFinite(p.net_margin) &&
        p.net_margin > 0
      ) {
        profSource = 'net_margin';
      } else {
        continue;
      }
    }

    const f = p.factors;
    if (f.fcf_margin === undefined || f.fcf_margin === null || !Number.isFinite(f.fcf_margin)) {
      continue;
    }

    const otherValidCount =
      (f.revenue_growth_yoy !== undefined && f.revenue_growth_yoy !== null && Number.isFinite(f.revenue_growth_yoy) ? 1 : 0) +
      (f.roic !== undefined && f.roic !== null && Number.isFinite(f.roic) ? 1 : 0) +
      (f.altman_z_book !== undefined && f.altman_z_book !== null && Number.isFinite(f.altman_z_book) ? 1 : 0);

    if (otherValidCount >= 2) {
      qualifyingPeriod = p;
      selectedProfitabilitySource = profSource;
      selectedIndex = i;
      break;
    }
  }

  if (!qualifyingPeriod || !selectedProfitabilitySource) return null;

  const fallbackApplied = selectedIndex > 0;
  return { period: qualifyingPeriod, fallbackApplied, profitabilitySource: selectedProfitabilitySource };
}

/**
 * Computes midpoint fractional percentile ranking for a factor.
 * Formula: P(x) = (count(v < x) + 0.5 * count(v == x)) / N * 100
 */
export function calculateFactorPercentiles(
  values: Array<{ id: string; value: number }>
): {
  percentiles: Map<string, number>;
  populationSize: number;
} {
  const N = values.length;
  const percentiles = new Map<string, number>();

  if (N === 0) {
    return { percentiles, populationSize: 0 };
  }

  const sorted = [...values].sort((a, b) => a.value - b.value);

  let i = 0;
  while (i < N) {
    const currentVal = sorted[i].value;
    let j = i;
    while (j < N && sorted[j].value === currentVal) {
      j++;
    }
    const countLessThan = i;
    const countEqual = j - i;
    const pct = ((countLessThan + 0.5 * countEqual) / N) * 100;

    for (let k = i; k < j; k++) {
      percentiles.set(sorted[k].id, pct);
    }
    i = j;
  }

  return { percentiles, populationSize: N };
}

export type ScoringVariantType = 'variant_a_plain_average' | 'variant_b_neutral_imputation' | 'variant_c_strict';

/**
 * Checks for anomaly flags:
 * - extreme_growth: revenue_growth_yoy > 5.0 (which is > 500%)
 * - margin_turnaround: prior year op margin < 0, current year op margin > 0
 */
export function evaluateAnomalyFlags(
  currentPeriod: CandidateCompanyPeriod,
  allPeriods: CandidateCompanyPeriod[]
): CompanyAnomalyFlags {
  const revGrowth = currentPeriod.factors.revenue_growth_yoy ?? null;
  const extreme_growth = revGrowth !== null && revGrowth > 5.0;

  // Margin turnaround check
  let margin_turnaround = false;
  const curOp = currentPeriod.operating_margin;
  if (curOp !== null && curOp > 0) {
    // Find prior fiscal year period
    const sorted = [...allPeriods].sort((a, b) => b.period_end.localeCompare(a.period_end));
    const curIdx = sorted.findIndex((p) => p.period_end === currentPeriod.period_end);
    if (curIdx >= 0 && curIdx + 1 < sorted.length) {
      const priorPeriod = sorted[curIdx + 1];
      const priorOp = priorPeriod.operating_margin;
      if (priorOp !== null && priorOp !== undefined && priorOp < 0) {
        margin_turnaround = true;
      }
    }
  }

  const flags: Array<'extreme_growth' | 'margin_turnaround'> = [];
  if (extreme_growth) flags.push('extreme_growth');
  if (margin_turnaround) flags.push('margin_turnaround');

  return {
    extreme_growth,
    margin_turnaround,
    flags,
  };
}

/**
 * Scores and ranks the universe of qualified companies:
 * 1. Factor Percentiles calculated per-factor across valid observations.
 * 2. Altman Z ceiling of 4.0 strictly applied for percentile ranking; raw preserved.
 * 3. Variant B (neutral imputation: 50 for missing non-FCF factors) as default composite.
 * 4. Strict period integrity: per-factor period metadata preserved.
 */
export function scoreAndRankUniverse(
  qualifiedCandidates: Array<{
    cik: string;
    ticker: string;
    company_name: string;
    sic: string | null;
    period: CandidateCompanyPeriod;
    allPeriods: CandidateCompanyPeriod[];
    fallbackApplied: boolean;
    profitabilitySource: ProfitabilitySource;
  }>,
  options: {
    applyAltmanZCeiling?: boolean;
    primaryVariant?: ScoringVariantType;
  } = {}
): {
  companies: ScreenerSnapshotCompany[];
  percentilePopulationSizes: Record<QualityGrowthScoredFactorName, number>;
} {
  // Altman Z 4.0 ceiling restored as requested in Stage 1c
  const applyCeiling = options.applyAltmanZCeiling !== undefined ? options.applyAltmanZCeiling : true;
  const primaryVariant = options.primaryVariant ?? 'variant_b_neutral_imputation';

  const factorInputs: Record<QualityGrowthScoredFactorName, Array<{ id: string; value: number }>> = {
    fcf_margin: [],
    revenue_growth_yoy: [],
    roic: [],
    altman_z_book: [],
  };

  for (const c of qualifiedCandidates) {
    const f = c.period.factors;
    if (f.fcf_margin !== undefined && f.fcf_margin !== null && Number.isFinite(f.fcf_margin)) {
      factorInputs.fcf_margin.push({ id: c.cik, value: f.fcf_margin });
    }
    if (f.revenue_growth_yoy !== undefined && f.revenue_growth_yoy !== null && Number.isFinite(f.revenue_growth_yoy)) {
      factorInputs.revenue_growth_yoy.push({ id: c.cik, value: f.revenue_growth_yoy });
    }
    if (f.roic !== undefined && f.roic !== null && Number.isFinite(f.roic)) {
      factorInputs.roic.push({ id: c.cik, value: f.roic });
    }
    if (f.altman_z_book !== undefined && f.altman_z_book !== null && Number.isFinite(f.altman_z_book)) {
      const scoringVal = applyCeiling ? Math.min(4.0, f.altman_z_book) : f.altman_z_book;
      factorInputs.altman_z_book.push({ id: c.cik, value: scoringVal });
    }
  }

  const pResults = {
    fcf_margin: calculateFactorPercentiles(factorInputs.fcf_margin),
    revenue_growth_yoy: calculateFactorPercentiles(factorInputs.revenue_growth_yoy),
    roic: calculateFactorPercentiles(factorInputs.roic),
    altman_z_book: calculateFactorPercentiles(factorInputs.altman_z_book),
  };

  const percentilePopulationSizes: Record<QualityGrowthScoredFactorName, number> = {
    fcf_margin: pResults.fcf_margin.populationSize,
    revenue_growth_yoy: pResults.revenue_growth_yoy.populationSize,
    roic: pResults.roic.populationSize,
    altman_z_book: pResults.altman_z_book.populationSize,
  };

  const companyModels: Array<{
    cik: string;
    ticker: string;
    company_name: string;
    sic: string | null;
    period_end: string;
    fiscal_year: number;
    operating_margin: number | null;
    net_margin: number | null;
    profitability_source: ProfitabilitySource;
    factors: ScreenerCompanyFactors;
    factor_details: ScreenerCompanyFactorDetails;
    percentiles: ScreenerCompanyPercentiles;
    scoring_altman_z_capped: number | null;
    composite_score: number;
    composite_variants: {
      variant_a_plain_average: number;
      variant_b_neutral_imputation: number;
      variant_c_strict: number | null;
    };
    factor_count: 3 | 4;
    is_strict: boolean;
    fallbackApplied: boolean;
    anomalies: CompanyAnomalyFlags;
  }> = [];

  for (const c of qualifiedCandidates) {
    const pEnd = c.period.period_end;
    const fy = c.period.fiscal_year;
    const f = c.period.factors;

    const fcfMarginVal = f.fcf_margin!;
    const revVal = f.revenue_growth_yoy ?? null;
    const roicVal = f.roic ?? null;
    const altmanVal = f.altman_z_book ?? null;

    const fcfPct = pResults.fcf_margin.percentiles.get(c.cik) ?? 0;
    const revPct = revVal !== null ? (pResults.revenue_growth_yoy.percentiles.get(c.cik) ?? null) : null;
    const roicPct = roicVal !== null ? (pResults.roic.percentiles.get(c.cik) ?? null) : null;
    const altmanPct = altmanVal !== null ? (pResults.altman_z_book.percentiles.get(c.cik) ?? null) : null;

    const contributingPcts: number[] = [fcfPct];
    if (revPct !== null) contributingPcts.push(revPct);
    if (roicPct !== null) contributingPcts.push(roicPct);
    if (altmanPct !== null) contributingPcts.push(altmanPct);

    const factorCount = contributingPcts.length as 3 | 4;
    const isStrict = factorCount === 4;

    const variantA = contributingPcts.reduce((sum, p) => sum + p, 0) / contributingPcts.length;

    const imputedRev = revPct !== null ? revPct : 50;
    const imputedRoic = roicPct !== null ? roicPct : 50;
    const imputedAltman = altmanPct !== null ? altmanPct : 50;
    const variantB = (fcfPct + imputedRev + imputedRoic + imputedAltman) / 4;

    const variantC = isStrict ? variantA : null;

    let selectedComposite: number;
    if (primaryVariant === 'variant_a_plain_average') selectedComposite = variantA;
    else if (primaryVariant === 'variant_c_strict') selectedComposite = variantC ?? variantB;
    else selectedComposite = variantB;

    const factorDetails: ScreenerCompanyFactorDetails = {
      fcf_margin: { value: fcfMarginVal, period_end: pEnd, fiscal_year: fy },
      revenue_growth_yoy: { value: revVal, period_end: revVal !== null ? pEnd : null, fiscal_year: revVal !== null ? fy : null },
      roic: { value: roicVal, period_end: roicVal !== null ? pEnd : null, fiscal_year: roicVal !== null ? fy : null },
      altman_z_book: { value: altmanVal, period_end: altmanVal !== null ? pEnd : null, fiscal_year: altmanVal !== null ? fy : null },
      operating_margin: {
        value: c.period.operating_margin,
        period_end: c.period.operating_margin !== null ? pEnd : null,
        fiscal_year: c.period.operating_margin !== null ? fy : null,
      },
      net_margin: {
        value: c.period.net_margin,
        period_end: c.period.net_margin !== null ? pEnd : null,
        fiscal_year: c.period.net_margin !== null ? fy : null,
      },
    };

    const scoringAltmanZCapped = altmanVal !== null ? Math.min(4.0, altmanVal) : null;
    const anomalies = evaluateAnomalyFlags(c.period, c.allPeriods);

    companyModels.push({
      cik: c.cik,
      ticker: c.ticker,
      company_name: c.company_name,
      sic: c.sic,
      period_end: pEnd,
      fiscal_year: fy,
      operating_margin: c.period.operating_margin,
      net_margin: c.period.net_margin,
      profitability_source: c.profitabilitySource,
      factors: {
        fcf_margin: fcfMarginVal,
        revenue_growth_yoy: revVal,
        roic: roicVal,
        altman_z_book: altmanVal, // Raw displayed value
      },
      factor_details: factorDetails,
      percentiles: {
        fcf_margin: fcfPct,
        revenue_growth_yoy: revPct,
        roic: roicPct,
        altman_z_book: altmanPct,
      },
      scoring_altman_z_capped: scoringAltmanZCapped,
      composite_score: selectedComposite,
      composite_variants: {
        variant_a_plain_average: variantA,
        variant_b_neutral_imputation: variantB,
        variant_c_strict: variantC,
      },
      factor_count: factorCount,
      is_strict: isStrict,
      fallbackApplied: c.fallbackApplied,
      anomalies,
    });
  }

  companyModels.sort((a, b) => {
    if (Math.abs(b.composite_score - a.composite_score) > 1e-9) {
      return b.composite_score - a.composite_score;
    }
    if (Math.abs(b.percentiles.fcf_margin - a.percentiles.fcf_margin) > 1e-9) {
      return b.percentiles.fcf_margin - a.percentiles.fcf_margin;
    }
    const aRoic = a.percentiles.roic ?? -1;
    const bRoic = b.percentiles.roic ?? -1;
    if (Math.abs(bRoic - aRoic) > 1e-9) {
      return bRoic - aRoic;
    }
    return a.ticker.localeCompare(b.ticker);
  });

  let strictRank = 0;
  const companies: ScreenerSnapshotCompany[] = companyModels.map((c, idx) => {
    let currentStrictRank: number | null = null;
    if (c.is_strict) {
      strictRank++;
      currentStrictRank = strictRank;
    }

    const missingFactors: Array<keyof ScreenerCompanyFactors> = [];
    if (c.factors.revenue_growth_yoy === null) missingFactors.push('revenue_growth_yoy');
    if (c.factors.roic === null) missingFactors.push('roic');
    if (c.factors.altman_z_book === null) missingFactors.push('altman_z_book');

    return {
      cik: c.cik,
      ticker: c.ticker,
      company_name: c.company_name,
      sic: c.sic,
      period_end: c.period_end,
      fiscal_year: c.fiscal_year,
      operating_margin: c.operating_margin,
      operating_margin_period_end: c.operating_margin !== null ? c.period_end : null,
      net_margin: c.net_margin,
      net_margin_period_end: c.net_margin !== null ? c.period_end : null,
      profitability_source: c.profitability_source,
      profitability_gate_passed: true,
      factors: c.factors,
      factor_details: c.factor_details,
      percentiles: c.percentiles,
      scoring_altman_z_capped: c.scoring_altman_z_capped,
      composite_score: c.composite_score,
      composite_variants: c.composite_variants,
      factor_count: c.factor_count,
      completeness: c.is_strict ? 'strict' : 'all_qualified',
      rank_all_qualified: idx + 1,
      rank_strict: currentStrictRank,
      period_fallback_applied: c.fallbackApplied,
      anomalies: c.anomalies,
      data_quality: {
        missing_factors: missingFactors,
        missing_factor_indicators: {
          fcf_margin: false,
          revenue_growth_yoy: c.factors.revenue_growth_yoy === null,
          roic: c.factors.roic === null,
          altman_z_book: c.factors.altman_z_book === null,
        },
        fcf_mandatory_satisfied: true,
        period_matched: true,
      },
    };
  });

  return {
    companies,
    percentilePopulationSizes,
  };
}
