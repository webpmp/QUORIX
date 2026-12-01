import { getThreeSpreadApiKey } from '../threeSpreadService';
import type { FactorIngestionMetadata, FactorObservation } from './types';
import { QUALITY_GROWTH_ALL_FACTORS, type QualityGrowthFactorName } from './scoringEngine';

const THREE_SPREAD_BASE_URL = 'https://api.3spread.com';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface FactorFetchResult {
  metadata: FactorIngestionMetadata;
  observations: FactorObservation[];
}

export interface IngestionOptions {
  fiscalYearStart?: number;
  fiscalYearEnd?: number;
  apiKey?: string;
  pageSize?: number;
  onProgress?: (factor: string, page: number, totalRows: number) => void;
}

/**
 * Fetches all observations for a single factor across the specified fiscal year window.
 */
export async function fetchFactorObservations(
  factor: QualityGrowthFactorName,
  options: IngestionOptions = {}
): Promise<FactorFetchResult> {
  const apiKey = options.apiKey || getThreeSpreadApiKey() || '';
  if (!apiKey) {
    throw new Error('THREESPREAD_API_KEY is not configured.');
  }

  const fiscalStart = options.fiscalYearStart ?? 2024;
  const fiscalEnd = options.fiscalYearEnd ?? 2026;
  const limit = Math.min(100, Math.max(10, options.pageSize ?? 100));

  const metadata: FactorIngestionMetadata = {
    factor_name: factor,
    requests_count: 0,
    retries_count: 0,
    status_codes: {},
    total_observations: 0,
    valid_observations: 0,
    distinct_ciks: 0,
    ticker_resolved_ciks: 0,
  };

  const observations: FactorObservation[] = [];
  const ciks = new Set<string>();
  const tickerCiks = new Set<string>();

  let cursor: string | null = null;
  let hasMore = true;
  let page = 0;

  while (hasMore) {
    page++;
    let url = `${THREE_SPREAD_BASE_URL}/v1/financials/factors?factor_name=${factor}&period_type=FY&version=latest&spine=commercial_industrial&fiscal_year_start=${fiscalStart}&fiscal_year_end=${fiscalEnd}&limit=${limit}`;
    if (cursor) {
      url += `&cursor=${encodeURIComponent(cursor)}`;
    }

    let success = false;
    let attempts = 0;

    while (!success && attempts < 5) {
      attempts++;
      metadata.requests_count++;
      if (attempts > 1) {
        metadata.retries_count++;
        await sleep(attempts * 1000);
      }

      try {
        const res = await fetch(url, {
          headers: {
            apikey: apiKey,
            'User-Agent': 'QUORIX/1.0',
          },
        });

        const status = res.status;
        metadata.status_codes[status] = (metadata.status_codes[status] || 0) + 1;

        if (status === 200) {
          const json: any = await res.json();
          success = true;

          const data: any[] = Array.isArray(json.data) ? json.data : [];
          for (const item of data) {
            metadata.total_observations++;
            const numVal =
              item.value !== null && item.value !== undefined && item.value !== ''
                ? parseFloat(item.value)
                : NaN;
            const isValid = item.is_valid !== false && Number.isFinite(numVal);
            if (isValid) {
              metadata.valid_observations++;
            }

            if (item.cik) {
              ciks.add(item.cik);
              if (
                item.filer_tickers &&
                Array.isArray(item.filer_tickers) &&
                item.filer_tickers.length > 0 &&
                item.filer_tickers[0].trim().length > 0
              ) {
                tickerCiks.add(item.cik);
              }
            }

            observations.push({
              cik: item.cik,
              filer_name: item.filer_name,
              filer_tickers: item.filer_tickers,
              filer_sic: item.filer_sic,
              spine: item.spine,
              period_end: item.period_end,
              fiscal_year: item.fiscal_year || (item.period_end ? parseInt(item.period_end.slice(0, 4), 10) : 0),
              value: isValid ? numVal : null,
              is_valid: isValid,
            });
          }

          hasMore = Boolean(json.has_more && json.next_cursor);
          cursor = json.next_cursor || null;
          if (options.onProgress) {
            options.onProgress(factor, page, metadata.total_observations);
          }
        } else if (status === 429) {
          await sleep(2000);
        } else if (status >= 500) {
          await sleep(1000);
        } else {
          const message =
            status === 401 || status === 403
              ? `3spread API rejected the configured THREESPREAD_API_KEY (status ${status}).`
              : `3spread API error: status ${status}`;
          const err = new Error(message) as Error & { nonRetryable?: boolean };
          err.nonRetryable = true;
          throw err;
        }
      } catch (err: any) {
        if (err?.nonRetryable || attempts >= 5) {
          throw err;
        }
        await sleep(1000);
      }
    }

    await sleep(20);
  }

  metadata.distinct_ciks = ciks.size;
  metadata.ticker_resolved_ciks = tickerCiks.size;

  return { metadata, observations };
}
