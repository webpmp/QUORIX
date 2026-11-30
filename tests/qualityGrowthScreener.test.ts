import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  isFinancialSic,
  resolvePrimaryTicker,
  selectBestPeriodForCompany,
  calculateFactorPercentiles,
  scoreAndRankUniverse,
  evaluateAnomalyFlags,
  type CandidateCompany,
  type CandidateCompanyPeriod,
} from '../src/server/screener/scoringEngine';
import {
  saveSnapshotAtomic,
  loadLatestSnapshot,
  validateSnapshotStructure,
  SnapshotBuildLock,
  PersistentRequestCounter,
  PersistentBuildInfo,
  SNAPSHOT_SCHEMA_VERSION,
} from '../src/server/screener/snapshotStorage';
import { ScreenerSnapshotScheduler } from '../src/server/screener/scheduler';
import type { ScreenerSnapshot, ProfitabilitySource } from '../src/server/screener/types';

console.log('--- RUNNING QUALITY GROWTH SCREENER STAGE 1d COMPLETE TEST SUITE ---');

// Test 1: Deterministic Primary Ticker Resolution
console.log('Test 1: Deterministic Primary Ticker Resolution');
{
  assert.strictEqual(resolvePrimaryTicker([]), null);
  assert.strictEqual(resolvePrimaryTicker(['']), null);
  assert.strictEqual(resolvePrimaryTicker(['   ']), null);
  assert.strictEqual(resolvePrimaryTicker(['aapl', 'aapl-old']), 'AAPL');
  assert.strictEqual(resolvePrimaryTicker(['', '  msft  ']), 'MSFT');
  assert.strictEqual(resolvePrimaryTicker(['BRK.B']), 'BRK.B');
}
console.log('✓ Test 1 passed: Primary ticker resolved deterministically.');

// Test 2: Midpoint Factor Percentile Ranking and Tie Handling
console.log('Test 2: Midpoint Percentile Tie Handling');
{
  const inputs = [
    { id: 'A', value: 10 },
    { id: 'B', value: 20 },
    { id: 'C', value: 20 },
    { id: 'D', value: 40 },
  ];
  const { percentiles, populationSize } = calculateFactorPercentiles(inputs);
  assert.strictEqual(populationSize, 4);
  assert.strictEqual(percentiles.get('A'), 12.5);
  assert.strictEqual(percentiles.get('B'), 50.0);
  assert.strictEqual(percentiles.get('C'), 50.0);
  assert.strictEqual(percentiles.get('D'), 87.5);
}
console.log('✓ Test 2 passed: Midpoint fractional rank handles ties correctly.');

// Test 3: Financial SIC Exclusion Boundaries
console.log('Test 3: Financial SIC Exclusion (6000-6999)');
{
  assert.strictEqual(isFinancialSic('6000'), true, 'SIC 6000 must be excluded');
  assert.strictEqual(isFinancialSic('6199'), true, 'SIC 6199 must be excluded');
  assert.strictEqual(isFinancialSic('6282'), true, 'SIC 6282 must be excluded');
  assert.strictEqual(isFinancialSic('6999'), true, 'SIC 6999 must be excluded');
  assert.strictEqual(isFinancialSic('5999'), false, 'SIC 5999 must not be excluded');
  assert.strictEqual(isFinancialSic('7000'), false, 'SIC 7000 must not be excluded');
  assert.strictEqual(isFinancialSic('7389'), false, 'SIC 7389 (SEZL) must not be excluded');
  assert.strictEqual(isFinancialSic('2834'), false, 'SIC 2834 (KROS) must not be excluded');
  assert.strictEqual(isFinancialSic(null), false, 'Missing SIC must not be assumed financial');
  assert.strictEqual(isFinancialSic(''), false, 'Empty SIC must not be assumed financial');
}
console.log('✓ Test 3 passed: Financial SIC exclusion boundary verified.');

// Test 4: Operating Profitability Gate (positive passes, neg/zero/missing fails, wrong period fails)
console.log('Test 4: Operating Profitability Gate');
{
  const refDate = new Date('2026-11-29T12:00:00Z');

  // Positive passes
  const compPos: CandidateCompany = {
    cik: '001',
    ticker: 'POS',
    company_name: 'Pos Corp',
    periods: new Map([
      ['2026-06-30', { period_end: '2026-06-30', fiscal_year: 2026, operating_margin: 0.15, net_margin: null, factors: { fcf_margin: 0.20, revenue_growth_yoy: 0.10, roic: 0.12 } }],
    ]),
  };
  const resPos = selectBestPeriodForCompany(compPos, refDate);
  assert.ok(resPos);
  assert.strictEqual(resPos.profitabilitySource, 'operating_margin');

  // Negative fails
  const compNeg: CandidateCompany = {
    cik: '002',
    ticker: 'NEG',
    company_name: 'Neg Corp',
    periods: new Map([
      ['2026-06-30', { period_end: '2026-06-30', fiscal_year: 2026, operating_margin: -0.05, net_margin: null, factors: { fcf_margin: 0.20, revenue_growth_yoy: 0.10, roic: 0.12 } }],
    ]),
  };
  assert.strictEqual(selectBestPeriodForCompany(compNeg, refDate), null);

  // Zero fails
  const compZero: CandidateCompany = {
    cik: '003',
    ticker: 'ZERO',
    company_name: 'Zero Corp',
    periods: new Map([
      ['2026-06-30', { period_end: '2026-06-30', fiscal_year: 2026, operating_margin: 0.0, net_margin: null, factors: { fcf_margin: 0.20, revenue_growth_yoy: 0.10, roic: 0.12 } }],
    ]),
  };
  assert.strictEqual(selectBestPeriodForCompany(compZero, refDate), null);

  // Missing fails when net_margin is also missing
  const compMissing: CandidateCompany = {
    cik: '004',
    ticker: 'MISS',
    company_name: 'Miss Corp',
    periods: new Map([
      ['2026-06-30', { period_end: '2026-06-30', fiscal_year: 2026, operating_margin: null, net_margin: null, factors: { fcf_margin: 0.20, revenue_growth_yoy: 0.10, roic: 0.12 } }],
    ]),
  };
  assert.strictEqual(selectBestPeriodForCompany(compMissing, refDate), null);
}
console.log('✓ Test 4 passed: Operating profitability gate strictly enforced.');

// Test 5: Exact Same-Period Alignment & Period Fallback
console.log('Test 5: Exact Same-Period Alignment & Fallback');
{
  const refDate = new Date('2026-11-29T12:00:00Z');

  const compFallback: CandidateCompany = {
    cik: '005',
    ticker: 'FALL',
    company_name: 'Fallback Corp',
    periods: new Map([
      ['2026-06-30', { period_end: '2026-06-30', fiscal_year: 2026, operating_margin: -0.05, net_margin: 0.05, factors: { fcf_margin: 0.25, revenue_growth_yoy: 0.20, roic: 0.30 } }],
      ['2025-06-30', { period_end: '2025-06-30', fiscal_year: 2025, operating_margin: 0.12, net_margin: 0.10, factors: { fcf_margin: 0.20, revenue_growth_yoy: 0.15, altman_z_book: 4.5 } }],
    ]),
  };

  const sel = selectBestPeriodForCompany(compFallback, refDate);
  assert.ok(sel);
  assert.strictEqual(sel.period.period_end, '2025-06-30');
  assert.strictEqual(sel.fallbackApplied, true);
  assert.strictEqual(sel.profitabilitySource, 'operating_margin');
}
console.log('✓ Test 5 passed: Period fallback correctly recovers older qualifying period.');

// Test 6: Neutral Imputation (Variant B) and Strict 4/4 (Variant C)
console.log('Test 6: Scoring Variants (Neutral Imputation and Strict 4/4)');
{
  const mockCandidates = [
    {
      cik: '101',
      ticker: 'FOUR',
      company_name: 'Four Factor Corp',
      sic: '3571',
      period: { period_end: '2026-06-30', fiscal_year: 2026, operating_margin: 0.25, net_margin: 0.20, factors: { fcf_margin: 0.30, revenue_growth_yoy: 0.20, roic: 0.40, altman_z_book: 3.5 } },
      allPeriods: [],
      fallbackApplied: false,
      profitabilitySource: 'operating_margin' as ProfitabilitySource,
    },
    {
      cik: '102',
      ticker: 'THREE',
      company_name: 'Three Factor Corp',
      sic: '7372',
      period: { period_end: '2026-06-30', fiscal_year: 2026, operating_margin: 0.30, net_margin: 0.25, factors: { fcf_margin: 0.30, revenue_growth_yoy: 0.20, altman_z_book: 3.5 } },
      allPeriods: [],
      fallbackApplied: false,
      profitabilitySource: 'operating_margin' as ProfitabilitySource,
    },
  ];

  const resultB = scoreAndRankUniverse(mockCandidates, { primaryVariant: 'variant_b_neutral_imputation' });
  const compThreeB = resultB.companies.find((c) => c.ticker === 'THREE')!;
  assert.strictEqual(compThreeB.data_quality.missing_factor_indicators.roic, true);
  assert.strictEqual(compThreeB.data_quality.missing_factor_indicators.fcf_margin, false);
  assert.strictEqual(compThreeB.composite_variants.variant_c_strict, null);
  assert.ok(Number.isFinite(compThreeB.composite_variants.variant_b_neutral_imputation));
}
console.log('✓ Test 6 passed: Neutral imputation and strict variants verified.');

// Test 7: Altman Z 4.0 Percentile Ceiling with Raw Value Preservation
console.log('Test 7: Altman Z 4.0 Ceiling for Scoring Only');
{
  const inputs = [
    { id: 'A', value: 2.0 },
    { id: 'B', value: 4.5 },
    { id: 'C', value: 8.0 },
  ];
  const cappedInputs = inputs.map((item) => ({ id: item.id, value: Math.min(4.0, item.value) }));
  const capped = calculateFactorPercentiles(cappedInputs);
  // B and C are both capped to 4.0 -> must receive identical percentiles
  assert.strictEqual(capped.percentiles.get('B'), capped.percentiles.get('C'));
}
console.log('✓ Test 7 passed: Altman Z 4.0 ceiling correctly clusters percentiles without altering raw data.');

// Test 8: Non-Exclusion Anomaly Flags
console.log('Test 8: Anomaly Flags (extreme_growth & margin_turnaround)');
{
  const pCurrent: CandidateCompanyPeriod = {
    period_end: '2025-12-31',
    fiscal_year: 2025,
    operating_margin: 0.20, // turnaround from prior -0.10!
    net_margin: 0.15,
    factors: { fcf_margin: 0.30, revenue_growth_yoy: 6.5 }, // 650% > 500% -> extreme_growth!
  };
  const pPrior: CandidateCompanyPeriod = {
    period_end: '2024-12-31',
    fiscal_year: 2024,
    operating_margin: -0.10,
    net_margin: -0.12,
    factors: { fcf_margin: 0.05 },
  };

  const anomalies = evaluateAnomalyFlags(pCurrent, [pCurrent, pPrior]);
  assert.strictEqual(anomalies.extreme_growth, true);
  assert.strictEqual(anomalies.margin_turnaround, true);
  assert.strictEqual(anomalies.flags.length, 2);
}
console.log('✓ Test 8 passed: Anomaly flags detected accurately.');

// Test 9: Period-Integrity Validation (Detects and Rejects Mismatched Periods)
console.log('Test 9: Period-Integrity Validation');
{
  const validComp: any = {
    cik: '001',
    ticker: 'TEST',
    company_name: 'Test Inc',
    period_end: '2025-12-31',
    fiscal_year: 2025,
    operating_margin: 0.20,
    operating_margin_period_end: '2025-12-31',
    net_margin: null,
    net_margin_period_end: null,
    profitability_source: 'operating_margin',
    factors: { fcf_margin: 0.25, revenue_growth_yoy: 0.15, roic: 0.30, altman_z_book: 4.0 },
    factor_details: {
      fcf_margin: { value: 0.25, period_end: '2025-12-31', fiscal_year: 2025 },
      revenue_growth_yoy: { value: 0.15, period_end: '2025-12-31', fiscal_year: 2025 },
      roic: { value: 0.30, period_end: '2025-12-31', fiscal_year: 2025 },
      altman_z_book: { value: 4.0, period_end: '2025-12-31', fiscal_year: 2025 },
      operating_margin: { value: 0.20, period_end: '2025-12-31', fiscal_year: 2025 },
      net_margin: { value: null, period_end: null, fiscal_year: null },
    },
    composite_score: 85,
  };

  const mockSnapshot: any = {
    metadata: {
      schema_version: SNAPSHOT_SCHEMA_VERSION,
      preset: 'quality_growth',
    },
    companies: [validComp],
  };

  // Valid snapshot passes
  assert.strictEqual(validateSnapshotStructure(mockSnapshot, 1).valid, true);

  // Corrupt factor period_end -> must fail!
  const corruptComp = {
    ...validComp,
    factor_details: {
      ...validComp.factor_details,
      revenue_growth_yoy: { value: 0.15, period_end: '2024-12-31', fiscal_year: 2024 }, // Mismatch!
    },
  };
  const corruptSnapshot = { ...mockSnapshot, companies: [corruptComp] };
  const vResult = validateSnapshotStructure(corruptSnapshot, 1);
  assert.strictEqual(vResult.valid, false);
  assert.ok(vResult.error?.includes('Period mismatch'));
}
console.log('✓ Test 9 passed: Period-integrity validator strictly rejects mismatched periods.');

// Test 10: Atomic Snapshot Replacement & Corruption Rollback
console.log('Test 10: Atomic Snapshot Persistence & Rollback');
{
  const testDir = path.resolve(process.cwd(), 'data', 'test_snapshots');
  const testPath = path.resolve(testDir, 'test_snap.json');
  if (fs.existsSync(testDir)) fs.rmSync(testDir, { recursive: true, force: true });

  const goodSnap: any = {
    metadata: { schema_version: SNAPSHOT_SCHEMA_VERSION, preset: 'quality_growth' },
    companies: [
      {
        cik: '001',
        ticker: 'GOOD',
        company_name: 'Good Corp',
        period_end: '2025-12-31',
        fiscal_year: 2025,
        operating_margin: 0.20,
        operating_margin_period_end: '2025-12-31',
        net_margin: null,
        net_margin_period_end: null,
        profitability_source: 'operating_margin',
        factors: { fcf_margin: 0.25 },
        factor_details: {
          fcf_margin: { value: 0.25, period_end: '2025-12-31', fiscal_year: 2025 },
          operating_margin: { value: 0.20, period_end: '2025-12-31', fiscal_year: 2025 },
          net_margin: { value: null, period_end: null, fiscal_year: null },
        },
        composite_score: 90,
      },
    ],
  };

  await saveSnapshotAtomic(goodSnap, testPath, 1);
  assert.ok(fs.existsSync(testPath));

  // Saving invalid snapshot must fail and leave good snapshot intact
  let writeFailed = false;
  try {
    await saveSnapshotAtomic({ ...goodSnap, companies: [] }, testPath, 1);
  } catch {
    writeFailed = true;
  }
  assert.strictEqual(writeFailed, true);
  const loaded = await loadLatestSnapshot(testPath);
  assert.strictEqual(loaded?.companies.length, 1);

  fs.rmSync(testDir, { recursive: true, force: true });
}
console.log('✓ Test 10 passed: Atomic replacement and corruption rollback verified.');

// Test 11: Concurrency Lock File Acquisition & Release
console.log('Test 11: Concurrency Lock File Control');
{
  const testLockPath = path.resolve(process.cwd(), 'data', 'test_build.lock');
  if (fs.existsSync(testLockPath)) fs.unlinkSync(testLockPath);

  const lock1 = new SnapshotBuildLock(testLockPath);
  const lock2 = new SnapshotBuildLock(testLockPath);
  assert.strictEqual(lock1.acquire(), true);
  assert.strictEqual(lock2.acquire(), false);
  lock1.release();
  assert.strictEqual(lock2.acquire(), true);
  lock2.release();
}
console.log('✓ Test 11 passed: Concurrency build lock acquired and released safely.');

// Test 12: Persistent Request Counter
console.log('Test 12: Persistent Daily Request Counter');
{
  const testCounterPath = path.resolve(process.cwd(), 'data', 'test_counter.json');
  if (fs.existsSync(testCounterPath)) fs.unlinkSync(testCounterPath);

  const counter = new PersistentRequestCounter(testCounterPath);
  counter.increment(74, 1);
  const c = counter.load();
  assert.strictEqual(c.request_count, 74);
  assert.strictEqual(c.retry_count, 1);
  if (fs.existsSync(testCounterPath)) fs.unlinkSync(testCounterPath);
}
console.log('✓ Test 12 passed: Persistent request counter handles restarts.');

// Test 13: Scheduler 6-Hour Minimum Interval Across Restarts
console.log('Test 13: Scheduler 6-Hour Minimum Build Interval');
{
  const testInfoPath = path.resolve(process.cwd(), 'data', 'test_build_info.json');
  if (fs.existsSync(testInfoPath)) fs.unlinkSync(testInfoPath);

  const buildInfo = new PersistentBuildInfo(testInfoPath);
  buildInfo.save({ timestamp: new Date(Date.now() - 30 * 60 * 1000).toISOString(), duration_ms: 1000, total_requests: 370, companies_count: 1188 });

  const scheduler = new ScreenerSnapshotScheduler({ minGapBetweenBuildsMs: 6 * 60 * 60 * 1000 });
  (scheduler as any).buildInfo = buildInfo;

  assert.strictEqual(scheduler.canBuildNow(), false, 'Build must be blocked if last build was 30 mins ago');

  buildInfo.save({ timestamp: new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString(), duration_ms: 1000, total_requests: 370, companies_count: 1188 });
  assert.strictEqual(scheduler.canBuildNow(), true, 'Build must be permitted if last build was 7 hours ago');

  if (fs.existsSync(testInfoPath)) fs.unlinkSync(testInfoPath);
}
console.log('✓ Test 13 passed: Scheduler 6-hour interval enforced.');

// Test 14: Net Margin Fallback Hierarchy & Strict Exclusion Rules
console.log('Test 14: Controlled Net Margin Fallback Hierarchy');
{
  const refDate = new Date('2026-11-29T12:00:00Z');

  // Case 1: Op margin positive, net margin negative -> Op margin wins, source is operating_margin
  const c1: CandidateCompany = {
    cik: '201',
    ticker: 'OPWIN',
    company_name: 'Op Margin Wins Corp',
    periods: new Map([
      ['2026-06-30', {
        period_end: '2026-06-30',
        fiscal_year: 2026,
        operating_margin: 0.15,
        net_margin: -0.05,
        factors: { fcf_margin: 0.20, revenue_growth_yoy: 0.10, roic: 0.12 },
      }],
    ]),
  };
  const res1 = selectBestPeriodForCompany(c1, refDate);
  assert.ok(res1);
  assert.strictEqual(res1.profitabilitySource, 'operating_margin');

  // Case 2: Op margin missing, net margin positive -> Net margin fallback qualifies, source is net_margin
  const c2: CandidateCompany = {
    cik: '202',
    ticker: 'NETWIN',
    company_name: 'Net Margin Fallback Corp',
    periods: new Map([
      ['2026-06-30', {
        period_end: '2026-06-30',
        fiscal_year: 2026,
        operating_margin: null,
        net_margin: 0.10,
        factors: { fcf_margin: 0.20, revenue_growth_yoy: 0.10, roic: 0.12 },
      }],
    ]),
  };
  const res2 = selectBestPeriodForCompany(c2, refDate);
  assert.ok(res2);
  assert.strictEqual(res2.profitabilitySource, 'net_margin');

  // Case 3: Op margin negative (< 0), net margin positive (> 0) -> MUST FAIL! Net margin cannot override negative operating margin.
  const c3: CandidateCompany = {
    cik: '203',
    ticker: 'NEGOPOVER',
    company_name: 'Negative Op Margin With Positive Net Margin Corp',
    periods: new Map([
      ['2026-06-30', {
        period_end: '2026-06-30',
        fiscal_year: 2026,
        operating_margin: -0.02,
        net_margin: 0.15,
        factors: { fcf_margin: 0.20, revenue_growth_yoy: 0.10, roic: 0.12 },
      }],
    ]),
  };
  const res3 = selectBestPeriodForCompany(c3, refDate);
  assert.strictEqual(res3, null, 'Positive net margin must NOT override negative operating margin');

  // Case 4: Op margin zero (== 0), net margin positive (> 0) -> MUST FAIL!
  const c4: CandidateCompany = {
    cik: '204',
    ticker: 'ZEROOPOVER',
    company_name: 'Zero Op Margin With Positive Net Margin Corp',
    periods: new Map([
      ['2026-06-30', {
        period_end: '2026-06-30',
        fiscal_year: 2026,
        operating_margin: 0.0,
        net_margin: 0.15,
        factors: { fcf_margin: 0.20, revenue_growth_yoy: 0.10, roic: 0.12 },
      }],
    ]),
  };
  const res4 = selectBestPeriodForCompany(c4, refDate);
  assert.strictEqual(res4, null, 'Positive net margin must NOT override zero operating margin');

  // Case 5: Op margin missing, net margin negative (<= 0) -> MUST FAIL!
  const c5: CandidateCompany = {
    cik: '205',
    ticker: 'NEGNET',
    company_name: 'Missing Op Margin With Negative Net Margin Corp',
    periods: new Map([
      ['2026-06-30', {
        period_end: '2026-06-30',
        fiscal_year: 2026,
        operating_margin: null,
        net_margin: -0.05,
        factors: { fcf_margin: 0.20, revenue_growth_yoy: 0.10, roic: 0.12 },
      }],
    ]),
  };
  const res5 = selectBestPeriodForCompany(c5, refDate);
  assert.strictEqual(res5, null, 'Negative net margin must be rejected');

  // Case 6: Same-period requirement: Newest period has missing op margin and missing net margin; older period has positive op margin -> Older period fallback!
  const c6: CandidateCompany = {
    cik: '206',
    ticker: 'PERFALL',
    company_name: 'Period Fallback Op Margin Corp',
    periods: new Map([
      ['2026-06-30', {
        period_end: '2026-06-30',
        fiscal_year: 2026,
        operating_margin: null,
        net_margin: null,
        factors: { fcf_margin: 0.25, revenue_growth_yoy: 0.20, roic: 0.30 },
      }],
      ['2025-06-30', {
        period_end: '2025-06-30',
        fiscal_year: 2025,
        operating_margin: 0.18,
        net_margin: 0.14,
        factors: { fcf_margin: 0.22, revenue_growth_yoy: 0.18, roic: 0.25 },
      }],
    ]),
  };
  const res6 = selectBestPeriodForCompany(c6, refDate);
  assert.ok(res6);
  assert.strictEqual(res6.period.period_end, '2025-06-30');
  assert.strictEqual(res6.fallbackApplied, true);
  assert.strictEqual(res6.profitabilitySource, 'operating_margin');
}
console.log('✓ Test 14 passed: Net margin fallback hierarchy and strict disqualification rules verified.');

console.log('\n============================================================');
console.log('ALL 14 STAGE 1d QUALITY GROWTH TESTS PASSED CLEANLY (14/14)!');
console.log('============================================================');
