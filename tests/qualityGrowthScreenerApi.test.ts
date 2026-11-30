import assert from 'assert';
import {
  parseScreenerQueryParams,
  handleQualityGrowthScreenerRequest,
  ALLOWED_COMPLETENESS,
  ALLOWED_MIN_MARKET_CAPS,
} from '../src/server/screener/screenerApi';
import {
  YahooMarketCapService,
} from '../src/server/screener/marketCapEnrichment';
import { screenerScheduler } from '../src/server/screener/scheduler';
import type { ScreenerSnapshot, ScreenerSnapshotCompany } from '../src/server/screener/types';

console.log('--- RUNNING QUALITY GROWTH SCREENER STAGE 2 API & ENRICHMENT TEST SUITE ---');

function createMockCompany(overrides: Partial<ScreenerSnapshotCompany> = {}): ScreenerSnapshotCompany {
  return {
    cik: '0000001',
    ticker: 'TEST',
    company_name: 'Test Corporation',
    sic: '7372',
    period_end: '2025-12-31',
    fiscal_year: 2025,
    operating_margin: 0.25,
    operating_margin_period_end: '2025-12-31',
    net_margin: 0.20,
    net_margin_period_end: '2025-12-31',
    profitability_source: 'operating_margin',
    profitability_gate_passed: true,
    factors: {
      fcf_margin: 0.30,
      revenue_growth_yoy: 0.15,
      roic: 0.25,
      altman_z_book: 5.50, // raw uncapped
    },
    factor_details: {
      fcf_margin: { value: 0.30, period_end: '2025-12-31', fiscal_year: 2025 },
      revenue_growth_yoy: { value: 0.15, period_end: '2025-12-31', fiscal_year: 2025 },
      roic: { value: 0.25, period_end: '2025-12-31', fiscal_year: 2025 },
      altman_z_book: { value: 5.50, period_end: '2025-12-31', fiscal_year: 2025 },
      operating_margin: { value: 0.25, period_end: '2025-12-31', fiscal_year: 2025 },
      net_margin: { value: 0.20, period_end: '2025-12-31', fiscal_year: 2025 },
    },
    percentiles: {
      fcf_margin: 85.0,
      revenue_growth_yoy: 60.0,
      roic: 75.0,
      altman_z_book: 90.0,
    },
    scoring_altman_z_capped: 4.0,
    composite_score: 77.5,
    composite_variants: {
      variant_a_plain_average: 77.5,
      variant_b_neutral_imputation: 77.5,
      variant_c_strict: 77.5,
    },
    factor_count: 4,
    completeness: 'strict',
    rank_all_qualified: 1,
    rank_strict: 1,
    period_fallback_applied: false,
    anomalies: {
      extreme_growth: false,
      margin_turnaround: false,
      flags: [],
    },
    data_quality: {
      missing_factors: [],
      missing_factor_indicators: {
        fcf_margin: false,
        revenue_growth_yoy: false,
        roic: false,
        altman_z_book: false,
      },
      fcf_mandatory_satisfied: true,
      period_matched: true,
    },
    ...overrides,
  };
}

function createMockSnapshot(companies: ScreenerSnapshotCompany[]): ScreenerSnapshot {
  return {
    metadata: {
      schema_version: '1.3.0',
      preset: 'quality_growth',
      generated_at: new Date().toISOString(),
      generation_duration_ms: 1000,
      fiscal_window: {
        fiscal_year_start: 2024,
        fiscal_year_end: 2026,
        period_type: 'FY',
        version: 'latest',
        spine: 'commercial_industrial',
      },
      request_summary: {
        total_3spread_requests: 447,
        total_retries: 0,
        per_factor: {},
      },
      universe_counts: {
        total_ciks_retrieved: 4775,
        excluded_missing_ticker: 755,
        ciks_with_ticker: 4020,
        ciks_commercial_industrial: 4020,
        excluded_stale_filing: 160,
        ciks_passing_freshness: 3860,
        excluded_financial_sic: 528,
        ciks_pre_profitability_gate: 3332,
        profitability_gate_evaluated: 3332,
        excluded_missing_operating_margin: 904,
        excluded_zero_operating_margin: 0,
        excluded_negative_operating_margin: 1129,
        fallback_net_margin_used: 69,
        ciks_passing_profitability_gate: 1418,
        excluded_missing_fcf: 767,
        excluded_insufficient_factors: 1308,
        older_period_fallbacks_count: 10,
        eligible_all_qualified: companies.length,
        eligible_strict: companies.filter((c) => c.completeness === 'strict').length,
      },
      period_integrity: {
        total_scored_factor_mismatches: 0,
        total_operating_margin_mismatches: 0,
        total_net_margin_mismatches: 0,
        mismatched_companies_count: 0,
        older_than_12_months_count: 0,
      },
      anomaly_counts: {
        total_extreme_growth: 0,
        total_margin_turnaround: 0,
        total_both_flags: 0,
        total_with_any_flag: 0,
      },
      percentile_population_sizes: {
        fcf_margin: companies.length,
        revenue_growth_yoy: companies.length,
        roic: companies.length,
        altman_z_book: companies.length,
      },
      ranking_rules: {
        primary_scoring_variant: 'variant_b_neutral_imputation',
        scoring_formula: '(fcf_pct + rev_pct + roic_pct + altman_pct) / 4 with 50 for missing non-fcf',
        tie_breakers: ['composite_score desc', 'fcf_margin_pct desc', 'roic_pct desc', 'ticker asc'],
        altman_z_ceiling_applied: true,
        altman_z_ceiling_threshold: 4.0,
      },
    },
    companies,
  };
}

function createMockReqRes(query: Record<string, any> = {}) {
  const req: any = { query };
  let statusCode = 200;
  let jsonBody: any = null;
  const res: any = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: any) {
      jsonBody = body;
      return this;
    },
  };
  return {
    req,
    res,
    getStatusCode: () => statusCode,
    getBody: () => jsonBody,
  };
}

async function runTests() {
  // Test 1: Default query parameters
  console.log('Test 1: Default query parameters');
  {
    const parsed = parseScreenerQueryParams({});
    assert.strictEqual(parsed.valid, true);
    assert.strictEqual(parsed.params?.completeness, 'all_qualified');
    assert.strictEqual(parsed.params?.minMarketCap, 2000000000);
    assert.strictEqual(parsed.params?.limit, 50);
    assert.strictEqual(parsed.params?.q, undefined);
  }
  console.log('✓ Test 1 passed: Default query parameters verified.');

  // Test 2: Invalid completeness values
  console.log('Test 2: Invalid completeness values');
  {
    const parsed = parseScreenerQueryParams({ completeness: 'invalid_mode' });
    assert.strictEqual(parsed.valid, false);
    assert.ok(parsed.error?.includes('Invalid completeness'));
  }
  console.log('✓ Test 2 passed: Invalid completeness rejected.');

  // Test 3: Invalid market-cap thresholds
  console.log('Test 3: Invalid market-cap thresholds');
  {
    const parsed1 = parseScreenerQueryParams({ minMarketCap: '1000' });
    assert.strictEqual(parsed1.valid, false);
    assert.ok(parsed1.error?.includes('Invalid minMarketCap'));

    const parsed2 = parseScreenerQueryParams({ minMarketCap: 'abc' });
    assert.strictEqual(parsed2.valid, false);
  }
  console.log('✓ Test 3 passed: Invalid market-cap threshold rejected.');

  // Test 4: Invalid limits
  console.log('Test 4: Invalid limits (zero, negative, non-integer, > 200)');
  {
    assert.strictEqual(parseScreenerQueryParams({ limit: '0' }).valid, false);
    assert.strictEqual(parseScreenerQueryParams({ limit: '-5' }).valid, false);
    assert.strictEqual(parseScreenerQueryParams({ limit: '201' }).valid, false);
    assert.strictEqual(parseScreenerQueryParams({ limit: '10.5' }).valid, false);
    assert.strictEqual(parseScreenerQueryParams({ limit: 'foo' }).valid, false);
  }
  console.log('✓ Test 4 passed: Invalid limits rejected.');

  // Test 5: Ticker search
  console.log('Test 5: Ticker search');
  {
    const compA = createMockCompany({ ticker: 'NVDA', company_name: 'NVIDIA Corp', rank_all_qualified: 1 });
    const compB = createMockCompany({ ticker: 'AAPL', company_name: 'Apple Inc', rank_all_qualified: 2 });
    const mockSnap = createMockSnapshot([compA, compB]);
    (screenerScheduler as any).cachedSnapshot = mockSnap;

    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => ({
        status: 200,
        results: syms.map((s) => ({ symbol: s, marketCap: 3000000000 })),
      }),
    });

    const { req, res, getStatusCode, getBody } = createMockReqRes({ q: 'nvd', minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });

    assert.strictEqual(getStatusCode(), 200);
    const body = getBody();
    assert.strictEqual(body.rows.length, 1);
    assert.strictEqual(body.rows[0].ticker, 'NVDA');
  }
  console.log('✓ Test 5 passed: Ticker search filter verified.');

  // Test 6: Company-name search
  console.log('Test 6: Company-name search');
  {
    const compA = createMockCompany({ ticker: 'NVDA', company_name: 'NVIDIA Corp', rank_all_qualified: 1 });
    const compB = createMockCompany({ ticker: 'AAPL', company_name: 'Apple Inc', rank_all_qualified: 2 });
    (screenerScheduler as any).cachedSnapshot = createMockSnapshot([compA, compB]);

    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => ({
        status: 200,
        results: syms.map((s) => ({ symbol: s, marketCap: 3000000000 })),
      }),
    });

    const { req, res, getStatusCode, getBody } = createMockReqRes({ q: 'apple', minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });

    assert.strictEqual(getStatusCode(), 200);
    const body = getBody();
    assert.strictEqual(body.rows.length, 1);
    assert.strictEqual(body.rows[0].ticker, 'AAPL');
  }
  console.log('✓ Test 6 passed: Company-name search filter verified.');

  // Test 7: All Qualified versus Strict selection
  console.log('Test 7: All Qualified versus Strict selection');
  {
    const comp1 = createMockCompany({ ticker: 'ALL1', factor_count: 3, completeness: 'all_qualified', rank_all_qualified: 1, rank_strict: null });
    const comp2 = createMockCompany({ ticker: 'STR1', factor_count: 4, completeness: 'strict', rank_all_qualified: 2, rank_strict: 1 });
    (screenerScheduler as any).cachedSnapshot = createMockSnapshot([comp1, comp2]);

    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => ({
        status: 200,
        results: syms.map((s) => ({ symbol: s, marketCap: 5000000000 })),
      }),
    });

    const rAll = createMockReqRes({ completeness: 'all_qualified', minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(rAll.req, rAll.res, { marketCapService: mockService });
    assert.strictEqual(rAll.getBody().rows.length, 2);

    const rStrict = createMockReqRes({ completeness: 'strict', minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(rStrict.req, rStrict.res, { marketCapService: mockService });
    assert.strictEqual(rStrict.getBody().rows.length, 1);
    assert.strictEqual(rStrict.getBody().rows[0].ticker, 'STR1');
    assert.strictEqual(rStrict.getBody().rows[0].snapshot_rank, 1);
  }
  console.log('✓ Test 7 passed: All Qualified vs Strict filtering verified.');

  // Test 8: Market-cap filtering order
  console.log('Test 8: Market-cap filtering order');
  {
    const compA = createMockCompany({ ticker: 'BIG', rank_all_qualified: 1 });
    const compB = createMockCompany({ ticker: 'SMALL', rank_all_qualified: 2 });
    (screenerScheduler as any).cachedSnapshot = createMockSnapshot([compA, compB]);

    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => ({
        status: 200,
        results: [
          { symbol: 'BIG', marketCap: 15000000000 },
          { symbol: 'SMALL', marketCap: 500000000 },
        ],
      }),
    });

    const { req, res, getBody } = createMockReqRes({ minMarketCap: 2000000000 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });
    const rows = getBody().rows;
    assert.strictEqual(rows.length, 1);
    assert.strictEqual(rows[0].ticker, 'BIG');
  }
  console.log('✓ Test 8 passed: Market cap filtering preserves original ranking.');

  // Test 9: Sequential returned ranks and preserved snapshot_rank
  console.log('Test 9: Sequential returned ranks and preserved snapshot_rank');
  {
    const comp1 = createMockCompany({ ticker: 'T1', rank_all_qualified: 1 });
    const comp2 = createMockCompany({ ticker: 'T2', rank_all_qualified: 2 });
    const comp3 = createMockCompany({ ticker: 'T3', rank_all_qualified: 3 });
    (screenerScheduler as any).cachedSnapshot = createMockSnapshot([comp1, comp2, comp3]);

    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => ({
        status: 200,
        results: [
          { symbol: 'T1', marketCap: 100000000 }, // filtered out
          { symbol: 'T2', marketCap: 5000000000 },
          { symbol: 'T3', marketCap: 6000000000 },
        ],
      }),
    });

    const { req, res, getBody } = createMockReqRes({ minMarketCap: 2000000000 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });
    const rows = getBody().rows;
    assert.strictEqual(rows.length, 2);
    assert.strictEqual(rows[0].rank, 1);
    assert.strictEqual(rows[0].snapshot_rank, 2);
    assert.strictEqual(rows[1].rank, 2);
    assert.strictEqual(rows[1].snapshot_rank, 3);
  }
  console.log('✓ Test 9 passed: Sequential returned rank and preserved snapshot_rank verified.');

  // Test 10: Batch size never exceeding 100
  console.log('Test 10: Batch size never exceeding 100');
  {
    const requestedBatchSizes: number[] = [];
    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => {
        requestedBatchSizes.push(syms.length);
        return {
          status: 200,
          results: syms.map((s) => ({ symbol: s, marketCap: 5000000000 })),
        };
      },
    });

    const candidates = Array.from({ length: 150 }, (_, i) => ({ ticker: `SYM${i}` }));
    await mockService.enrichRankedSymbols(candidates, { limit: 150, minMarketCap: 2000000000 });
    assert.ok(requestedBatchSizes.every((sz) => sz <= 100));
    assert.deepStrictEqual(requestedBatchSizes, [100, 50]);
  }
  console.log('✓ Test 10 passed: Batch size bounded strictly at 100.');

  // Test 11: Fetching additional batches until requested limit is reached
  console.log('Test 11: Fetching additional batches until limit reached');
  {
    let batchCallCount = 0;
    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => {
        batchCallCount++;
        // First batch has only 2 qualifying items, second batch has 3 qualifying items
        return {
          status: 200,
          results: syms.map((s, idx) => ({
            symbol: s,
            marketCap: idx % 3 === 0 ? 5000000000 : 100000000,
          })),
        };
      },
    });

    const candidates = Array.from({ length: 30 }, (_, i) => ({ ticker: `S${i}` }));
    const res = await mockService.enrichRankedSymbols(candidates, {
      limit: 5,
      minMarketCap: 2000000000,
      batchSize: 10,
    });

    assert.ok(res.batchesCount > 1, 'Should fetch multiple batches until limit reached');
    assert.strictEqual(batchCallCount, res.batchesCount);
  }
  console.log('✓ Test 11 passed: Multi-batch collection verified.');

  // Test 12: Stopping when ranked list is exhausted
  console.log('Test 12: Stopping when ranked list is exhausted');
  {
    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => ({
        status: 200,
        results: syms.map((s) => ({ symbol: s, marketCap: 5000000000 })),
      }),
    });

    const candidates = [{ ticker: 'ONLY1' }, { ticker: 'ONLY2' }];
    const res = await mockService.enrichRankedSymbols(candidates, { limit: 50, minMarketCap: 2000000000 });
    assert.strictEqual(res.marketCaps.size, 2);
    assert.strictEqual(res.batchesCount, 1);
  }
  console.log('✓ Test 12 passed: Stopped gracefully on exhausted list.');

  // Test 13: Stopping after ten batches
  console.log('Test 13: Stopping after ten batches');
  {
    let batchesRun = 0;
    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => {
        batchesRun++;
        // None qualify
        return {
          status: 200,
          results: syms.map((s) => ({ symbol: s, marketCap: 1000000 })),
        };
      },
    });

    const candidates = Array.from({ length: 1500 }, (_, i) => ({ ticker: `T${i}` }));
    const res = await mockService.enrichRankedSymbols(candidates, {
      limit: 10,
      minMarketCap: 2000000000,
      maxBatches: 10,
      batchSize: 100,
    });

    assert.strictEqual(res.batchesCount, 10);
    assert.strictEqual(batchesRun, 10);
  }
  console.log('✓ Test 13 passed: Stopped strictly at 10 batches.');

  // Test 14: Correct batch and symbol counters
  console.log('Test 14: Correct batch and symbol counters');
  {
    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => ({
        status: 200,
        results: syms.map((s) => ({ symbol: s, marketCap: 5000000000 })),
      }),
    });

    const candidates = Array.from({ length: 45 }, (_, i) => ({ ticker: `SYM_${i}` }));
    const res = await mockService.enrichRankedSymbols(candidates, {
      limit: 20,
      minMarketCap: 2000000000,
      batchSize: 20,
    });

    assert.strictEqual(res.batchesCount, 1);
    assert.strictEqual(res.symbolsRequestedCount, 20);
  }
  console.log('✓ Test 14 passed: Counters verified.');

  // Test 15: Partial enrichment when some market caps are missing
  console.log('Test 15: Partial enrichment when some market caps missing');
  {
    const compA = createMockCompany({ ticker: 'HAS_CAP', rank_all_qualified: 1 });
    const compB = createMockCompany({ ticker: 'NO_CAP', rank_all_qualified: 2 });
    (screenerScheduler as any).cachedSnapshot = createMockSnapshot([compA, compB]);

    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => ({
        status: 200,
        results: [{ symbol: 'HAS_CAP', marketCap: 5000000000 }], // NO_CAP omitted
      }),
    });

    const { req, res, getBody } = createMockReqRes({ minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });
    const body = getBody();
    assert.strictEqual(body.enrichment.status, 'PARTIAL');
    assert.strictEqual(body.rows.length, 2);
    assert.strictEqual(body.rows[0].marketCap, 5000000000);
    assert.strictEqual(body.rows[1].marketCap, null);
  }
  console.log('✓ Test 15 passed: Partial enrichment status reported accurately.');

  // Test 16: Total Yahoo failure fallback
  console.log('Test 16: Total Yahoo failure fallback');
  {
    const compA = createMockCompany({ ticker: 'A', rank_all_qualified: 1 });
    const compB = createMockCompany({ ticker: 'B', rank_all_qualified: 2 });
    (screenerScheduler as any).cachedSnapshot = createMockSnapshot([compA, compB]);

    const mockService = new YahooMarketCapService({
      customFetcher: async () => ({
        status: 500,
        error: 'Yahoo backend crash',
      }),
    });

    const { req, res, getBody } = createMockReqRes({ minMarketCap: 2000000000 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });
    const body = getBody();
    assert.strictEqual(body.enrichment.status, 'UNAVAILABLE');
    assert.ok(body.enrichment.message?.includes('Market cap filter bypassed'));
    assert.strictEqual(body.rows.length, 2);
    assert.strictEqual(body.rows[0].marketCap, null);
  }
  console.log('✓ Test 16 passed: Total Yahoo failure bypasses filter and returns ranked rows.');

  // Test 17: HTTP 401 handling
  console.log('Test 17: HTTP 401 handling');
  {
    const mockService = new YahooMarketCapService({
      customFetcher: async () => ({ status: 401, error: 'Unauthorized crumb' }),
    });
    const res = await mockService.enrichRankedSymbols([{ ticker: 'T1' }], { limit: 10, minMarketCap: 0 });
    assert.strictEqual(res.providerStatus, 'UNAVAILABLE');
  }
  console.log('✓ Test 17 passed: HTTP 401 handled cleanly as UNAVAILABLE.');

  // Test 18: HTTP 429 handling
  console.log('Test 18: HTTP 429 handling');
  {
    const mockService = new YahooMarketCapService({
      customFetcher: async () => ({ status: 429, error: 'Too many requests' }),
    });
    const res = await mockService.enrichRankedSymbols([{ ticker: 'T1' }], { limit: 10, minMarketCap: 0 });
    assert.strictEqual(res.providerStatus, 'UNAVAILABLE');
  }
  console.log('✓ Test 18 passed: HTTP 429 handled cleanly as UNAVAILABLE.');

  // Test 19: HTTP 5xx handling
  console.log('Test 19: HTTP 5xx handling');
  {
    const mockService = new YahooMarketCapService({
      customFetcher: async () => ({ status: 503, error: 'Service Unavailable' }),
    });
    const res = await mockService.enrichRankedSymbols([{ ticker: 'T1' }], { limit: 10, minMarketCap: 0 });
    assert.strictEqual(res.providerStatus, 'UNAVAILABLE');
  }
  console.log('✓ Test 19 passed: HTTP 5xx handled cleanly as UNAVAILABLE.');

  // Test 20: Timeout handling
  console.log('Test 20: Timeout handling');
  {
    const mockService = new YahooMarketCapService({
      customFetcher: async () => ({ status: 504, error: 'Yahoo request timed out' }),
    });
    const res = await mockService.enrichRankedSymbols([{ ticker: 'T1' }], { limit: 10, minMarketCap: 0 });
    assert.strictEqual(res.providerStatus, 'UNAVAILABLE');
  }
  console.log('✓ Test 20 passed: Timeout handled cleanly as UNAVAILABLE.');

  // Test 21: Null market cap behavior with threshold 0
  console.log('Test 21: Null market cap retained when minMarketCap=0');
  {
    const compA = createMockCompany({ ticker: 'NOCAP', rank_all_qualified: 1 });
    (screenerScheduler as any).cachedSnapshot = createMockSnapshot([compA]);

    const mockService = new YahooMarketCapService({
      customFetcher: async () => ({ status: 200, results: [] }),
    });

    const { req, res, getBody } = createMockReqRes({ minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });
    assert.strictEqual(getBody().rows.length, 1);
    assert.strictEqual(getBody().rows[0].marketCap, null);
  }
  console.log('✓ Test 21 passed: Null market cap retained under minMarketCap=0.');

  // Test 22: Null market cap exclusion with nonzero thresholds
  console.log('Test 22: Null market cap excluded when minMarketCap > 0');
  {
    const compA = createMockCompany({ ticker: 'NOCAP', rank_all_qualified: 1 });
    (screenerScheduler as any).cachedSnapshot = createMockSnapshot([compA]);

    const mockService = new YahooMarketCapService({
      customFetcher: async () => ({ status: 200, results: [] }),
    });

    const { req, res, getBody } = createMockReqRes({ minMarketCap: 500000000 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });
    assert.strictEqual(getBody().rows.length, 0);
  }
  console.log('✓ Test 22 passed: Null market cap excluded under minMarketCap > 0.');

  // Test 23: 15-minute cache behavior
  console.log('Test 23: 15-minute cache behavior');
  {
    let fetchCount = 0;
    const mockService = new YahooMarketCapService({
      cacheTtlMs: 15 * 60 * 1000,
      customFetcher: async (syms) => {
        fetchCount++;
        return { status: 200, results: syms.map((s) => ({ symbol: s, marketCap: 8000000000 })) };
      },
    });

    // First fetch
    await mockService.enrichRankedSymbols([{ ticker: 'AAPL' }], { limit: 1, minMarketCap: 0 });
    assert.strictEqual(fetchCount, 1);
    assert.strictEqual(mockService.getCacheSize(), 1);

    // Second fetch immediately -> must hit cache
    const res2 = await mockService.enrichRankedSymbols([{ ticker: 'AAPL' }], { limit: 1, minMarketCap: 0 });
    assert.strictEqual(fetchCount, 1, 'Should use cache instead of making second request');
    assert.strictEqual(res2.symbolsRequestedCount, 0);
    assert.strictEqual(res2.batchesCount, 0);
  }
  console.log('✓ Test 23 passed: 15-minute cache avoids duplicate fetches.');

  // Test 24: Single-flight concurrent request behavior
  console.log('Test 24: Single-flight concurrent request behavior');
  {
    let fetchCalls = 0;
    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => {
        fetchCalls++;
        await new Promise((resolve) => setTimeout(resolve, 50));
        return { status: 200, results: syms.map((s) => ({ symbol: s, marketCap: 12000000000 })) };
      },
    });

    // Fire two simultaneous requests for the same symbol
    const [p1, p2] = await Promise.all([
      mockService.enrichRankedSymbols([{ ticker: 'MSFT' }], { limit: 1, minMarketCap: 0 }),
      mockService.enrichRankedSymbols([{ ticker: 'MSFT' }], { limit: 1, minMarketCap: 0 }),
    ]);

    assert.strictEqual(p1.marketCaps.get('MSFT'), 12000000000);
    assert.strictEqual(p2.marketCaps.get('MSFT'), 12000000000);
    assert.strictEqual(fetchCalls, 1, 'Single-flight must collapse simultaneous requests into 1 call');
  }
  console.log('✓ Test 24 passed: Single-flight deduplication verified.');

  // Test 25: WARMING_UP response when no snapshot exists
  console.log('Test 25: WARMING_UP response when no snapshot exists');
  {
    const prevSnapshot = (screenerScheduler as any).cachedSnapshot;
    (screenerScheduler as any).cachedSnapshot = null;

    const { req, res, getStatusCode, getBody } = createMockReqRes();
    await handleQualityGrowthScreenerRequest(req, res);
    assert.strictEqual(getStatusCode(), 503);
    assert.strictEqual(getBody().status, 'WARMING_UP');
    assert.strictEqual(getBody().rows.length, 0);

    // restore
    (screenerScheduler as any).cachedSnapshot = prevSnapshot;
  }
  console.log('✓ Test 25 passed: WARMING_UP returns HTTP 503 with empty rows.');

  // Test 26: STALE response when snapshot exceeds existing freshness threshold
  console.log('Test 26: STALE response when snapshot exceeds freshness threshold');
  {
    const staleSnapshot = createMockSnapshot([createMockCompany()]);
    // Set generated_at to 30 hours ago (beyond 24h threshold)
    staleSnapshot.metadata.generated_at = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
    (screenerScheduler as any).cachedSnapshot = staleSnapshot;

    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => ({
        status: 200,
        results: syms.map((s) => ({ symbol: s, marketCap: 5000000000 })),
      }),
    });

    const { req, res, getStatusCode, getBody } = createMockReqRes({ minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });

    assert.strictEqual(getStatusCode(), 200);
    assert.strictEqual(getBody().status, 'STALE');
    assert.strictEqual(getBody().rows.length, 1);
  }
  console.log('✓ Test 26 passed: STALE status returned while still serving usable data.');

  // Test 27: READY response for a current snapshot
  console.log('Test 27: READY response for a current snapshot');
  {
    const currentSnapshot = createMockSnapshot([createMockCompany()]);
    currentSnapshot.metadata.generated_at = new Date().toISOString();
    (screenerScheduler as any).cachedSnapshot = currentSnapshot;

    const mockService = new YahooMarketCapService({
      customFetcher: async (syms) => ({
        status: 200,
        results: syms.map((s) => ({ symbol: s, marketCap: 5000000000 })),
      }),
    });

    const { req, res, getStatusCode, getBody } = createMockReqRes({ minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });

    assert.strictEqual(getStatusCode(), 200);
    assert.strictEqual(getBody().status, 'READY');
    assert.strictEqual(getBody().rows.length, 1);
    assert.deepStrictEqual(getBody().snapshot.percentileUniverse, {
      fcf_margin: 1,
      revenue_growth_yoy: 1,
      roic: 1,
      altman_z_book: 1,
    });
    assert.strictEqual(getBody().enrichment.nullMarketCapCount, 0);
  }
  console.log('✓ Test 27 passed: READY response verified.');

  // Test 28: No API keys, tokens, cookies, crumbs, stack traces, or filesystem paths in responses
  console.log('Test 28: Security and sanitize response audit');
  {
    const compA = createMockCompany({ ticker: 'SEC_TEST' });
    (screenerScheduler as any).cachedSnapshot = createMockSnapshot([compA]);

    const mockService = new YahooMarketCapService({
      customFetcher: async () => ({ status: 200, results: [{ symbol: 'SEC_TEST', marketCap: 3000000000 }] }),
    });

    const { req, res, getBody } = createMockReqRes({ minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(req, res, { marketCapService: mockService });
    const jsonStr = JSON.stringify(getBody());

    assert.strictEqual(jsonStr.includes('api_key'), false);
    assert.strictEqual(jsonStr.includes('cookie'), false);
    assert.strictEqual(jsonStr.includes('crumb'), false);
    assert.strictEqual(jsonStr.includes('/Users/'), false);
    assert.strictEqual(jsonStr.includes('Error:'), false);
  }
  console.log('✓ Test 28 passed: No credentials, filesystem paths, or stack traces in API response.');

  // Test 29: Refresh parameter bypasses cache and returns updatedAt
  console.log('Test 29: Refresh parameter forces fresh market-cap fetch and sets updatedAt');
  {
    const compA = createMockCompany({ ticker: 'REFRESH_TEST' });
    (screenerScheduler as any).cachedSnapshot = createMockSnapshot([compA]);

    let fetchCount = 0;
    const mockService = new YahooMarketCapService({
      customFetcher: async () => {
        fetchCount++;
        return {
          status: 200,
          results: [{ symbol: 'REFRESH_TEST', marketCap: 5000000000 + fetchCount * 1000 }],
        };
      },
    });

    // First request without refresh
    const req1 = createMockReqRes({ minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(req1.req, req1.res, { marketCapService: mockService });
    assert.strictEqual(fetchCount, 1, 'Initial request should fetch quotes once');
    const body1 = req1.getBody();
    assert.ok(body1.updatedAt, 'API response must include updatedAt timestamp');

    // Second request without refresh: should use cache
    const req2 = createMockReqRes({ minMarketCap: 0 });
    await handleQualityGrowthScreenerRequest(req2.req, req2.res, { marketCapService: mockService });
    assert.strictEqual(fetchCount, 1, 'Second request without refresh must hit cache');

    // Third request with refresh=true: should bypass cache
    const req3 = createMockReqRes({ minMarketCap: 0, refresh: 'true' });
    await handleQualityGrowthScreenerRequest(req3.req, req3.res, { marketCapService: mockService });
    assert.strictEqual(fetchCount, 2, 'Request with refresh=true must force a fresh fetch');
    const body3 = req3.getBody();
    assert.strictEqual(body3.rows[0].marketCap, 5000002000, 'Row market cap should reflect fresh quote');
    assert.ok(body3.updatedAt, 'API response must include fresh updatedAt timestamp');
  }
  console.log('✓ Test 29 passed: Refresh parameter bypasses cache and updates market caps.');

  console.log('\n================================================================');
  console.log('ALL 29 STAGE 2 SCREENER API & ENRICHMENT TESTS PASSED CLEANLY (29/29)!');
  console.log('================================================================');
}

runTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
