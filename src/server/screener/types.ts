export interface FactorObservation {
  cik: string;
  filer_name?: string;
  filer_tickers?: string[];
  filer_sic?: string;
  spine?: string;
  period_end: string;
  fiscal_year: number;
  value: number | null;
  is_valid: boolean;
}

export type ProfitabilitySource = 'operating_margin' | 'net_margin';

export interface FactorPeriodDetail {
  value: number | null;
  period_end: string | null;
  fiscal_year: number | null;
}

export interface ScreenerCompanyFactors {
  fcf_margin: number;
  revenue_growth_yoy: number | null;
  roic: number | null;
  altman_z_book: number | null;
}

export interface ScreenerCompanyFactorDetails {
  fcf_margin: FactorPeriodDetail;
  revenue_growth_yoy: FactorPeriodDetail;
  roic: FactorPeriodDetail;
  altman_z_book: FactorPeriodDetail;
  operating_margin: FactorPeriodDetail;
  net_margin: FactorPeriodDetail;
}

export interface ScreenerCompanyPercentiles {
  fcf_margin: number;
  revenue_growth_yoy: number | null;
  roic: number | null;
  altman_z_book: number | null; // Capped at 4.0 for ranking
}

export interface CompanyAnomalyFlags {
  extreme_growth: boolean; // revenue_growth_yoy > 5.0 (> 500%)
  margin_turnaround: boolean; // prior year op margin < 0, current year op margin > 0
  flags: Array<'extreme_growth' | 'margin_turnaround'>;
}

export type CompletenessMode = 'strict' | 'all_qualified';

export interface ScreenerSnapshotCompany {
  cik: string;
  ticker: string;
  company_name: string;
  sic: string | null;
  period_end: string;
  fiscal_year: number;
  operating_margin: number | null;
  operating_margin_period_end: string | null;
  net_margin: number | null;
  net_margin_period_end: string | null;
  profitability_source: ProfitabilitySource;
  profitability_gate_passed: true;
  factors: ScreenerCompanyFactors;
  factor_details: ScreenerCompanyFactorDetails;
  percentiles: ScreenerCompanyPercentiles;
  scoring_altman_z_capped: number | null; // min(raw, 4.0) used for ranking
  composite_score: number; // Variant B neutral imputation
  composite_variants: {
    variant_a_plain_average: number;
    variant_b_neutral_imputation: number;
    variant_c_strict: number | null;
  };
  factor_count: 3 | 4;
  completeness: CompletenessMode;
  rank_all_qualified: number;
  rank_strict: number | null;
  period_fallback_applied: boolean;
  anomalies: CompanyAnomalyFlags;
  data_quality: {
    missing_factors: Array<keyof ScreenerCompanyFactors>;
    missing_factor_indicators: {
      fcf_margin: boolean;
      revenue_growth_yoy: boolean;
      roic: boolean;
      altman_z_book: boolean;
    };
    fcf_mandatory_satisfied: boolean;
    period_matched: boolean;
  };
}

export interface FactorIngestionMetadata {
  factor_name: string;
  requests_count: number;
  retries_count: number;
  status_codes: Record<number, number>;
  total_observations: number;
  valid_observations: number;
  distinct_ciks: number;
  ticker_resolved_ciks: number;
}

export interface ScreenerSnapshotMetadata {
  schema_version: string; // "1.3.0"
  preset: 'quality_growth';
  generated_at: string; // ISO 8601
  generation_duration_ms: number;
  fiscal_window: {
    fiscal_year_start: number;
    fiscal_year_end: number;
    period_type: 'FY';
    version: 'latest';
    spine: 'commercial_industrial';
  };
  request_summary: {
    total_3spread_requests: number;
    total_retries: number;
    per_factor: Record<string, FactorIngestionMetadata>;
  };
  universe_counts: {
    total_ciks_retrieved: number;
    excluded_missing_ticker: number;
    ciks_with_ticker: number;
    ciks_commercial_industrial: number;
    excluded_stale_filing: number;
    ciks_passing_freshness: number;
    excluded_financial_sic: number;
    ciks_pre_profitability_gate: number;
    profitability_gate_evaluated: number;
    excluded_missing_operating_margin: number;
    excluded_zero_operating_margin: number;
    excluded_negative_operating_margin: number;
    fallback_net_margin_used: number;
    ciks_passing_profitability_gate: number;
    excluded_missing_fcf: number;
    excluded_insufficient_factors: number;
    older_period_fallbacks_count: number;
    eligible_all_qualified: number;
    eligible_strict: number;
  };
  period_integrity: {
    total_scored_factor_mismatches: number;
    total_operating_margin_mismatches: number;
    total_net_margin_mismatches: number;
    mismatched_companies_count: number;
    older_than_12_months_count: number;
  };
  anomaly_counts: {
    total_extreme_growth: number;
    total_margin_turnaround: number;
    total_both_flags: number;
    total_with_any_flag: number;
  };
  percentile_population_sizes: {
    fcf_margin: number;
    revenue_growth_yoy: number;
    roic: number;
    altman_z_book: number;
  };
  ranking_rules: {
    primary_scoring_variant: 'variant_b_neutral_imputation';
    scoring_formula: '(fcf_pct + rev_pct + roic_pct + altman_pct) / 4 with 50 for missing non-fcf';
    tie_breakers: [
      'composite_score desc',
      'fcf_margin_pct desc',
      'roic_pct desc',
      'ticker asc'
    ];
    altman_z_ceiling_applied: true;
    altman_z_ceiling_threshold: 4.0;
  };
}

export interface ScreenerSnapshot {
  metadata: ScreenerSnapshotMetadata;
  companies: ScreenerSnapshotCompany[];
}

export type SnapshotState = 'READY' | 'WARMING_UP' | 'STALE' | 'FAILED';

export interface ScreenerStatusResponse {
  state: SnapshotState;
  generated_at: string | null;
  age_seconds: number | null;
  last_successful_build_time: string | null;
  can_build: boolean;
  companies_count: number;
  schema_version: string | null;
  requests_today: number;
  budget_remaining: number;
  active_build: boolean;
}
