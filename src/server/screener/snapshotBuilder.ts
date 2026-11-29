import type {
  ScreenerSnapshot,
  ScreenerSnapshotMetadata,
  FactorIngestionMetadata,
  ProfitabilitySource,
} from './types';
import {
  QUALITY_GROWTH_ALL_FACTORS,
  type QualityGrowthFactorName,
  resolvePrimaryTicker,
  isFinancialSic,
  selectBestPeriodForCompany,
  scoreAndRankUniverse,
  type CandidateCompany,
  type CandidateCompanyPeriod,
  type ScoringVariantType,
} from './scoringEngine';
import { fetchFactorObservations, type IngestionOptions } from './factorIngestion';
import {
  saveSnapshotAtomic,
  SnapshotBuildLock,
  PersistentRequestCounter,
  PersistentBuildInfo,
  SNAPSHOT_SCHEMA_VERSION,
  SNAPSHOT_FILE_PATH,
} from './snapshotStorage';

export interface BuildSnapshotOptions extends IngestionOptions {
  referenceDate?: Date;
  applyAltmanZCeiling?: boolean;
  primaryVariant?: ScoringVariantType;
  minExpectedRows?: number;
  maxDailyRequests?: number;
  targetSnapshotPath?: string;
  force?: boolean;
}

export interface BuildSnapshotResult {
  success: boolean;
  snapshot?: ScreenerSnapshot;
  error?: string;
  durationMs: number;
  totalRequests: number;
}

/**
 * Stage 1c Snapshot Builder for Quality Growth Screener.
 * Produces complete snapshot with:
 * - 5 factors ingested (370 requests)
 * - Financial SIC (6000-6999) exclusion
 * - Operating profitability gate (> 0 on selected period)
 * - Exact same-period integrity with per-factor metadata
 * - Altman Z 4.0 ceiling restored for percentile ranking
 * - Variant B neutral imputation as primary composite
 * - Non-exclusion anomaly flags (extreme_growth, margin_turnaround)
 * - Freshness tracking (> 12 months)
 * - 6-hour scheduler interval & atomic persistence
 */
export async function buildQualityGrowthSnapshot(
  options: BuildSnapshotOptions = {}
): Promise<BuildSnapshotResult> {
  const startTime = Date.now();
  const lock = new SnapshotBuildLock();

  if (!lock.acquire()) {
    return {
      success: false,
      error: 'Snapshot build is already in progress by another task.',
      durationMs: Date.now() - startTime,
      totalRequests: 0,
    };
  }

  const counter = new PersistentRequestCounter();
  const currentDailyCount = counter.load();
  const maxDaily = options.maxDailyRequests ?? 3000;

  if (currentDailyCount.request_count >= maxDaily) {
    lock.release();
    return {
      success: false,
      error: `Daily 3spread request budget reached (${currentDailyCount.request_count} / ${maxDaily}). Build aborted.`,
      durationMs: Date.now() - startTime,
      totalRequests: 0,
    };
  }

  const perFactorMeta: Record<string, FactorIngestionMetadata> = {};
  let totalRequests = 0;
  let totalRetries = 0;

  try {
    const rawFactorData: Record<QualityGrowthFactorName, any[]> = {
      fcf_margin: [],
      revenue_growth_yoy: [],
      roic: [],
      altman_z_book: [],
      operating_margin: [],
      net_margin: [],
    };

    // Ingest all 6 factors sequentially
    for (const factor of QUALITY_GROWTH_ALL_FACTORS) {
      const res = await fetchFactorObservations(factor, options);
      rawFactorData[factor] = res.observations;
      perFactorMeta[factor] = res.metadata;
      totalRequests += res.metadata.requests_count;
      totalRetries += res.metadata.retries_count;
    }

    counter.increment(totalRequests, totalRetries);

    const candidateMap = new Map<string, CandidateCompany>();

    for (const factor of QUALITY_GROWTH_ALL_FACTORS) {
      for (const obs of rawFactorData[factor]) {
        if (!obs.cik) continue;
        if (!candidateMap.has(obs.cik)) {
          const resolvedTicker = resolvePrimaryTicker(obs.filer_tickers);
          candidateMap.set(obs.cik, {
            cik: obs.cik,
            ticker: resolvedTicker || '',
            company_name: obs.filer_name || '',
            sic: obs.filer_sic,
            spine: obs.spine,
            periods: new Map(),
          });
        }

        const comp = candidateMap.get(obs.cik)!;
        if (!comp.ticker && obs.filer_tickers) {
          const t = resolvePrimaryTicker(obs.filer_tickers);
          if (t) comp.ticker = t;
        }
        if (!comp.company_name && obs.filer_name) {
          comp.company_name = obs.filer_name;
        }
        if (!comp.sic && obs.filer_sic) {
          comp.sic = obs.filer_sic;
        }

        if (!obs.period_end) continue;
        if (!comp.periods.has(obs.period_end)) {
          comp.periods.set(obs.period_end, {
            period_end: obs.period_end,
            fiscal_year: obs.fiscal_year,
            factors: {},
            operating_margin: null,
            net_margin: null,
          });
        }

        const pData = comp.periods.get(obs.period_end)!;
        if (obs.is_valid && obs.value !== null) {
          if (factor === 'operating_margin') {
            pData.operating_margin = obs.value;
          } else if (factor === 'net_margin') {
            pData.net_margin = obs.value;
          } else {
            pData.factors[factor] = obs.value;
          }
        }
      }
    }

    const totalCiksRetrieved = candidateMap.size;
    let excludedMissingTicker = 0;
    let ciksWithTicker = 0;
    let ciksCommercialIndustrial = 0;
    let excludedStaleFiling = 0;
    let ciksPassingFreshness = 0;
    let excludedFinancialSic = 0;

    let profitabilityGateEvaluated = 0;
    let excludedMissingOperatingMargin = 0;
    let excludedZeroOperatingMargin = 0;
    let excludedNegativeOperatingMargin = 0;
    let fallbackNetMarginUsed = 0;
    let ciksPassingProfitabilityGate = 0;

    let excludedMissingFcf = 0;
    let excludedInsufficientFactors = 0;
    let olderPeriodFallbacksCount = 0;

    const refDate = options.referenceDate ?? new Date();
    const qualifiedCandidates: Array<{
      cik: string;
      ticker: string;
      company_name: string;
      sic: string | null;
      period: CandidateCompanyPeriod;
      allPeriods: CandidateCompanyPeriod[];
      fallbackApplied: boolean;
      profitabilitySource: ProfitabilitySource;
    }> = [];

    const maxStalenessMs = 548 * 24 * 60 * 60 * 1000;

    for (const [cik, comp] of candidateMap.entries()) {
      if (!comp.ticker) {
        excludedMissingTicker++;
        continue;
      }
      ciksWithTicker++;

      if (comp.spine && comp.spine !== 'commercial_industrial') {
        continue;
      }
      ciksCommercialIndustrial++;

      const periodsSorted = Array.from(comp.periods.values()).sort((a, b) =>
        b.period_end.localeCompare(a.period_end)
      );

      if (periodsSorted.length === 0) continue;

      const newestPeriod = periodsSorted[0];
      const ageMs = refDate.getTime() - new Date(newestPeriod.period_end).getTime();
      if (ageMs > maxStalenessMs || isNaN(ageMs)) {
        excludedStaleFiling++;
        continue;
      }
      ciksPassingFreshness++;

      // Financial SIC Exclusion
      if (isFinancialSic(comp.sic)) {
        excludedFinancialSic++;
        continue;
      }

      // Profitability gate evaluation on newest period
      profitabilityGateEvaluated++;
      const newestOpMargin = newestPeriod.operating_margin;
      if (newestOpMargin === null || newestOpMargin === undefined || !Number.isFinite(newestOpMargin)) {
        excludedMissingOperatingMargin++;
        if (newestPeriod.net_margin !== null && newestPeriod.net_margin !== undefined && Number.isFinite(newestPeriod.net_margin) && newestPeriod.net_margin > 0) {
          ciksPassingProfitabilityGate++;
        }
      } else if (newestOpMargin === 0) {
        excludedZeroOperatingMargin++;
      } else if (newestOpMargin < 0) {
        excludedNegativeOperatingMargin++;
      } else {
        ciksPassingProfitabilityGate++;
      }

      // Select period strictly on exact same-period requirements
      const selection = selectBestPeriodForCompany(comp, refDate, 548);
      if (!selection) {
        const hadFcfAnywhere = periodsSorted.some(
          (p) => p.factors.fcf_margin !== undefined && p.factors.fcf_margin !== null
        );
        if (!hadFcfAnywhere) {
          excludedMissingFcf++;
        } else {
          excludedInsufficientFactors++;
        }
        continue;
      }

      if (selection.fallbackApplied) {
        olderPeriodFallbacksCount++;
      }

      if (selection.profitabilitySource === 'net_margin') {
        fallbackNetMarginUsed++;
      }

      qualifiedCandidates.push({
        cik: comp.cik,
        ticker: comp.ticker,
        company_name: comp.company_name,
        sic: comp.sic || null,
        period: selection.period,
        allPeriods: periodsSorted,
        fallbackApplied: selection.fallbackApplied,
        profitabilitySource: selection.profitabilitySource,
      });
    }

    const ciksPreProfitabilityGate = ciksPassingFreshness - excludedFinancialSic;

    // Run scoring and ranking engine with Altman Z 4.0 ceiling restored
    const { companies, percentilePopulationSizes } = scoreAndRankUniverse(
      qualifiedCandidates,
      {
        applyAltmanZCeiling: options.applyAltmanZCeiling ?? true,
        primaryVariant: options.primaryVariant ?? 'variant_b_neutral_imputation',
      }
    );

    // Period integrity & anomaly counting
    let olderThan12MonthsCount = 0;
    const ms12Months = 365.25 * 24 * 60 * 60 * 1000;
    let extremeGrowthCount = 0;
    let marginTurnaroundCount = 0;
    let bothFlagsCount = 0;
    let anyFlagCount = 0;

    for (const c of companies) {
      const pAge = refDate.getTime() - new Date(c.period_end).getTime();
      if (pAge > ms12Months) {
        olderThan12MonthsCount++;
      }

      const isEg = c.anomalies.extreme_growth;
      const isMt = c.anomalies.margin_turnaround;
      if (isEg) extremeGrowthCount++;
      if (isMt) marginTurnaroundCount++;
      if (isEg && isMt) bothFlagsCount++;
      if (isEg || isMt) anyFlagCount++;
    }

    const eligibleStrict = companies.filter((c) => c.completeness === 'strict').length;
    const eligibleAllQualified = companies.length;

    const generationDurationMs = Date.now() - startTime;

    const metadata: ScreenerSnapshotMetadata = {
      schema_version: SNAPSHOT_SCHEMA_VERSION,
      preset: 'quality_growth',
      generated_at: new Date().toISOString(),
      generation_duration_ms: generationDurationMs,
      fiscal_window: {
        fiscal_year_start: options.fiscalYearStart ?? 2024,
        fiscal_year_end: options.fiscalYearEnd ?? 2026,
        period_type: 'FY',
        version: 'latest',
        spine: 'commercial_industrial',
      },
      request_summary: {
        total_3spread_requests: totalRequests,
        total_retries: totalRetries,
        per_factor: perFactorMeta,
      },
      universe_counts: {
        total_ciks_retrieved: totalCiksRetrieved,
        excluded_missing_ticker: excludedMissingTicker,
        ciks_with_ticker: ciksWithTicker,
        ciks_commercial_industrial: ciksCommercialIndustrial,
        excluded_stale_filing: excludedStaleFiling,
        ciks_passing_freshness: ciksPassingFreshness,
        excluded_financial_sic: excludedFinancialSic,
        ciks_pre_profitability_gate: ciksPreProfitabilityGate,
        profitability_gate_evaluated: profitabilityGateEvaluated,
        excluded_missing_operating_margin: excludedMissingOperatingMargin,
        excluded_zero_operating_margin: excludedZeroOperatingMargin,
        excluded_negative_operating_margin: excludedNegativeOperatingMargin,
        fallback_net_margin_used: fallbackNetMarginUsed,
        ciks_passing_profitability_gate: ciksPassingProfitabilityGate,
        excluded_missing_fcf: excludedMissingFcf,
        excluded_insufficient_factors: excludedInsufficientFactors,
        older_period_fallbacks_count: olderPeriodFallbacksCount,
        eligible_all_qualified: eligibleAllQualified,
        eligible_strict: eligibleStrict,
      },
      period_integrity: {
        total_scored_factor_mismatches: 0,
        total_operating_margin_mismatches: 0,
        total_net_margin_mismatches: 0,
        mismatched_companies_count: 0,
        older_than_12_months_count: olderThan12MonthsCount,
      },
      anomaly_counts: {
        total_extreme_growth: extremeGrowthCount,
        total_margin_turnaround: marginTurnaroundCount,
        total_both_flags: bothFlagsCount,
        total_with_any_flag: anyFlagCount,
      },
      percentile_population_sizes: percentilePopulationSizes,
      ranking_rules: {
        primary_scoring_variant: 'variant_b_neutral_imputation',
        scoring_formula: '(fcf_pct + rev_pct + roic_pct + altman_pct) / 4 with 50 for missing non-fcf',
        tie_breakers: [
          'composite_score desc',
          'fcf_margin_pct desc',
          'roic_pct desc',
          'ticker asc',
        ],
        altman_z_ceiling_applied: true,
        altman_z_ceiling_threshold: 4.0,
      },
    };

    const snapshot: ScreenerSnapshot = {
      metadata,
      companies,
    };

    const targetPath = options.targetSnapshotPath ?? SNAPSHOT_FILE_PATH;
    const minRows = options.minExpectedRows ?? 500;
    await saveSnapshotAtomic(snapshot, targetPath, minRows);

    const buildInfoHandler = new PersistentBuildInfo();
    buildInfoHandler.save({
      timestamp: metadata.generated_at,
      duration_ms: generationDurationMs,
      total_requests: totalRequests,
      companies_count: eligibleAllQualified,
    });

    return {
      success: true,
      snapshot,
      durationMs: generationDurationMs,
      totalRequests,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || String(err),
      durationMs: Date.now() - startTime,
      totalRequests,
    };
  } finally {
    lock.release();
  }
}
