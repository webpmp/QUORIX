import type { Request, Response } from 'express';
import { screenerScheduler } from './scheduler';
import { yahooMarketCapService, YahooMarketCapService } from './marketCapEnrichment';
import type { ScreenerSnapshotCompany } from './types';

export const ALLOWED_COMPLETENESS = ['all_qualified', 'strict'] as const;
export type AllowedCompleteness = typeof ALLOWED_COMPLETENESS[number];

export const ALLOWED_MIN_MARKET_CAPS = [0, 500000000, 2000000000, 10000000000] as const;
export type AllowedMinMarketCap = typeof ALLOWED_MIN_MARKET_CAPS[number];

export interface ScreenerApiRow {
  /**
   * Sequential 1-based rank in the returned result set after applying
   * completeness filtering, optional search (q), and market capitalization filtering.
   */
  rank: number;
  /**
   * Original ranking in the snapshot for the selected completeness population
   * (rank_all_qualified or rank_strict) BEFORE any market-cap filtering or search.
   */
  snapshot_rank: number;
  ticker: string;
  company: string;
  score: number;
  fcf_margin: number;
  fcf_margin_percentile: number;
  revenue_growth_yoy: number | null;
  revenue_growth_yoy_percentile: number | null;
  roic: number | null;
  roic_percentile: number | null;
  altman_z: number | null;
  altman_z_percentile: number | null;
  factors_present: '3/4' | '4/4';
  profitability_source: 'operating_margin' | 'net_margin';
  operating_margin: number | null;
  net_margin: number | null;
  period_end: string;
  fiscal_year: number;
  anomalies: {
    extreme_growth: boolean;
    margin_turnaround: boolean;
    flags: Array<'extreme_growth' | 'margin_turnaround'>;
  };
  marketCap: number | null;
}

export interface ScreenerApiResponse {
  status: 'READY' | 'STALE' | 'WARMING_UP' | 'ERROR';
  updatedAt?: string;
  snapshot?: {
    generatedAt: string;
    schemaVersion: string;
    universeSize: number;
    eligibleCount: number;
    strictCount: number;
    percentileUniverse: {
      fcf_margin: number;
      revenue_growth_yoy: number;
      roic: number;
      altman_z_book: number;
    };
  };
  enrichment: {
    status: 'OK' | 'PARTIAL' | 'UNAVAILABLE';
    batches: number;
    symbolsRequested: number;
    nullMarketCapCount: number;
    message?: string;
  };
  rows: ScreenerApiRow[];
}

export function parseScreenerQueryParams(query: Request['query']): {
  valid: boolean;
  error?: string;
  params?: {
    completeness: AllowedCompleteness;
    minMarketCap: AllowedMinMarketCap;
    limit: number;
    q?: string;
    refresh?: boolean;
  };
} {
  // 1. completeness
  const completenessRaw = query.completeness !== undefined ? String(query.completeness).trim() : 'all_qualified';
  if (!ALLOWED_COMPLETENESS.includes(completenessRaw as AllowedCompleteness)) {
    return {
      valid: false,
      error: `Invalid completeness parameter: "${completenessRaw}". Allowed values are: ${ALLOWED_COMPLETENESS.join(', ')}.`,
    };
  }
  const completeness = completenessRaw as AllowedCompleteness;

  // 2. minMarketCap
  const minMarketCapRaw = query.minMarketCap !== undefined ? String(query.minMarketCap).trim() : '2000000000';
  const minMarketCapNum = Number(minMarketCapRaw);
  if (
    isNaN(minMarketCapNum) ||
    !ALLOWED_MIN_MARKET_CAPS.includes(minMarketCapNum as AllowedMinMarketCap)
  ) {
    return {
      valid: false,
      error: `Invalid minMarketCap parameter: "${minMarketCapRaw}". Allowed values are: ${ALLOWED_MIN_MARKET_CAPS.join(', ')}.`,
    };
  }
  const minMarketCap = minMarketCapNum as AllowedMinMarketCap;

  // 3. limit
  const limitRaw = query.limit !== undefined ? String(query.limit).trim() : '50';
  const limitNum = Number(limitRaw);
  if (
    isNaN(limitNum) ||
    !Number.isInteger(limitNum) ||
    limitNum < 1 ||
    limitNum > 200
  ) {
    return {
      valid: false,
      error: `Invalid limit parameter: "${limitRaw}". Limit must be an integer between 1 and 200.`,
    };
  }
  const limit = limitNum;

  // 4. q (optional filter)
  let q: string | undefined = undefined;
  if (query.q !== undefined) {
    const trimmed = String(query.q).trim();
    if (trimmed.length > 0) {
      q = trimmed.toLowerCase();
    }
  }

  // 5. refresh (optional force cache bypass)
  const refresh = query.refresh === 'true' || query.refresh === '1';

  return {
    valid: true,
    params: { completeness, minMarketCap, limit, q, refresh },
  };
}

export async function handleQualityGrowthScreenerRequest(
  req: Request,
  res: Response,
  options: {
    marketCapService?: YahooMarketCapService;
  } = {}
): Promise<Response> {
  const parsed = parseScreenerQueryParams(req.query);
  if (!parsed.valid || !parsed.params) {
    return res.status(400).json({
      error: parsed.error,
    });
  }

  const { completeness, minMarketCap, limit, q, refresh } = parsed.params;
  const mcService = options.marketCapService ?? yahooMarketCapService;

  try {
    const statusInfo = screenerScheduler.getStatus();
    const snapshot = await screenerScheduler.getLatestSnapshot();

    if (!snapshot || statusInfo.state === 'WARMING_UP') {
      const responseBody: ScreenerApiResponse = {
        status: 'WARMING_UP',
        updatedAt: new Date().toISOString(),
        enrichment: {
          status: 'UNAVAILABLE',
          batches: 0,
          symbolsRequested: 0,
          nullMarketCapCount: 0,
          message: 'Screener snapshot is generating. Service temporarily warming up.',
        },
        rows: [],
      };
      return res.status(503).json(responseBody);
    }

    const state: 'READY' | 'STALE' = statusInfo.state === 'STALE' ? 'STALE' : 'READY';
    const allCompanies = snapshot.companies;

    // 1. Select completeness mode population
    let targetPopulation: ScreenerSnapshotCompany[];
    if (completeness === 'strict') {
      targetPopulation = allCompanies.filter((c) => c.completeness === 'strict');
    } else {
      targetPopulation = allCompanies;
    }

    // 2. Apply optional q filter without reordering
    if (q) {
      targetPopulation = targetPopulation.filter(
        (c) =>
          c.ticker.toLowerCase().includes(q) ||
          c.company_name.toLowerCase().includes(q)
      );
    }

    // 3. Batch enrichment with Yahoo market-cap (bypasses cache when refresh is requested)
    const enrichmentResult = await mcService.enrichRankedSymbols(targetPopulation, {
      limit,
      minMarketCap,
      maxBatches: 10,
      batchSize: 100,
      forceRefresh: refresh,
    });

    const isYahooUnavailable = enrichmentResult.providerStatus === 'UNAVAILABLE';
    const rows: ScreenerApiRow[] = [];

    for (const c of targetPopulation) {
      const cap = enrichmentResult.marketCaps.has(c.ticker)
        ? enrichmentResult.marketCaps.get(c.ticker)!
        : null;

      if (!isYahooUnavailable) {
        // Enforce market cap filter
        if (minMarketCap > 0) {
          if (cap === null || cap === undefined || !Number.isFinite(cap) || cap < minMarketCap) {
            continue;
          }
        }
      }

      const factorsPresent: '3/4' | '4/4' = c.factor_count === 4 ? '4/4' : '3/4';

      rows.push({
        rank: rows.length + 1,
        snapshot_rank: completeness === 'strict' ? (c.rank_strict ?? c.rank_all_qualified) : c.rank_all_qualified,
        ticker: c.ticker,
        company: c.company_name,
        score: Number(c.composite_score.toFixed(2)),
        fcf_margin: c.factors.fcf_margin,
        fcf_margin_percentile: Number(c.percentiles.fcf_margin.toFixed(1)),
        revenue_growth_yoy: c.factors.revenue_growth_yoy,
        revenue_growth_yoy_percentile:
          c.percentiles.revenue_growth_yoy !== null ? Number(c.percentiles.revenue_growth_yoy.toFixed(1)) : null,
        roic: c.factors.roic,
        roic_percentile: c.percentiles.roic !== null ? Number(c.percentiles.roic.toFixed(1)) : null,
        altman_z: c.factors.altman_z_book,
        altman_z_percentile:
          c.percentiles.altman_z_book !== null ? Number(c.percentiles.altman_z_book.toFixed(1)) : null,
        factors_present: factorsPresent,
        profitability_source: c.profitability_source,
        operating_margin: c.operating_margin,
        net_margin: c.net_margin,
        period_end: c.period_end,
        fiscal_year: c.fiscal_year,
        anomalies: c.anomalies,
        marketCap: isYahooUnavailable ? null : cap,
      });

      if (rows.length >= limit) {
        break;
      }
    }

    const eligibleCount = snapshot.metadata.universe_counts.eligible_all_qualified;
    const strictCount = snapshot.metadata.universe_counts.eligible_strict;
    const nullMarketCapCount = rows.filter((r) => r.marketCap === null).length;

    const responseBody: ScreenerApiResponse = {
      status: state,
      updatedAt: new Date().toISOString(),
      snapshot: {
        generatedAt: snapshot.metadata.generated_at,
        schemaVersion: snapshot.metadata.schema_version,
        universeSize: snapshot.metadata.universe_counts.total_ciks_retrieved,
        eligibleCount,
        strictCount,
        percentileUniverse: {
          fcf_margin: snapshot.metadata.percentile_population_sizes.fcf_margin,
          revenue_growth_yoy: snapshot.metadata.percentile_population_sizes.revenue_growth_yoy,
          roic: snapshot.metadata.percentile_population_sizes.roic,
          altman_z_book: snapshot.metadata.percentile_population_sizes.altman_z_book,
        },
      },
      enrichment: {
        status: enrichmentResult.providerStatus,
        batches: enrichmentResult.batchesCount,
        symbolsRequested: enrichmentResult.symbolsRequestedCount,
        nullMarketCapCount,
        ...(isYahooUnavailable
          ? { message: 'Market capitalization enrichment unavailable. Market cap filter bypassed.' }
          : {}),
      },
      rows,
    };

    return res.json(responseBody);
  } catch (err: any) {
    return res.status(500).json({
      status: 'ERROR',
      error: 'An internal error occurred while processing the screener query.',
    });
  }
}
