import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIvSkewSeries,
  buildIvTermStructureSeries,
  buildOiByStrikeSeries,
  filterContractsByStrikeRange,
  findAtmStrike,
  formatDash,
  selectDefaultExpiry,
  type OptionContractRecord,
} from '../src/utils/optionsAnalytics';

function makeContract(overrides: Partial<OptionContractRecord>): OptionContractRecord {
  return {
    symbol: 'TEST270115C00100000',
    expiration_date: '2027-01-15',
    dte: 16,
    type: 'call',
    strike: 100,
    bid: 2.0,
    ask: 2.2,
    bid_size: 10,
    ask_size: 10,
    mid: 2.1,
    quote_usable: true,
    last: 2.1,
    volume: 50,
    volume_date: '2026-12-30',
    volume_is_stale: false,
    prior_volume: null,
    open_interest: 100,
    open_interest_date: '2026-12-29',
    iv: 0.30,
    iv_source: 'provider',
    delta: 0.5,
    gamma: 0.03,
    theta: -0.04,
    vega: 0.1,
    greeks_source: 'provider',
    ...overrides,
  };
}

describe('optionsAnalytics', () => {
  it('formats null/undefined/NaN as em dash, never 0', () => {
    assert.equal(formatDash(null), '—');
    assert.equal(formatDash(undefined), '—');
    assert.equal(formatDash(NaN), '—');
    assert.equal(formatDash(1.234, 2), '1.23');
  });

  it('selects nearest expiry at least 1 day out', () => {
    const pick = selectDefaultExpiry([
      { expiration_date: '2026-12-29', dte: -1 } as any,
      { expiration_date: '2026-12-30', dte: 0 } as any,
      { expiration_date: '2027-01-15', dte: 16 } as any,
      { expiration_date: '2026-12-31', dte: 1 } as any,
    ]);
    assert.equal(pick, '2026-12-31');
  });

  it('filters strikes within +/-10% of spot and finds ATM strike', () => {
    const contracts = [
      makeContract({ strike: 85 }),
      makeContract({ strike: 95 }),
      makeContract({ strike: 101 }),
      makeContract({ strike: 112 }),
    ];
    const filtered = filterContractsByStrikeRange(contracts, 100, 0.1);
    assert.deepEqual(filtered.map((c) => c.strike), [95, 101]);
    assert.equal(findAtmStrike(contracts, 100), 101);
  });

  it('excludes unusable quotes from IV skew and IV term structure', () => {
    const contracts = [
      makeContract({ expiration_date: '2027-01-15', dte: 16, strike: 100, type: 'call', iv: 0.30, quote_usable: true }),
      makeContract({ expiration_date: '2027-01-15', dte: 16, strike: 100, type: 'put', iv: 0.99, quote_usable: false, bid: 0 }),
      makeContract({ expiration_date: '2027-02-19', dte: 51, strike: 100, type: 'call', iv: 0.25, iv_source: 'computed', quote_usable: true }),
    ];

    const skew = buildIvSkewSeries(contracts.filter((c) => c.expiration_date === '2027-01-15'));
    assert.equal(skew.length, 1);
    assert.equal(skew[0].callIv, 0.30);
    assert.equal(skew[0].putIv, null);

    const term = buildIvTermStructureSeries(contracts, 100);
    assert.equal(term.length, 2);
    assert.equal(term[0].atmIv, 0.30);
    assert.equal(term[0].source, 'provider');
    assert.equal(term[1].atmIv, 0.25);
    assert.equal(term[1].source, 'computed');
  });

  it('reports provider vs computed sources for IV term structure legend filtering', () => {
    const providerOnly = buildIvTermStructureSeries(
      [makeContract({ expiration_date: '2027-01-15', dte: 16, strike: 100, iv: 0.3, iv_source: 'provider' })],
      100,
    );
    assert.equal(providerOnly.some((d) => d.source === 'provider'), true);
    assert.equal(providerOnly.some((d) => d.source === 'computed'), false);

    const computedOnly = buildIvTermStructureSeries(
      [makeContract({ expiration_date: '2027-01-15', dte: 16, strike: 100, iv: 0.3, iv_source: 'computed' })],
      100,
    );
    assert.equal(computedOnly.some((d) => d.source === 'provider'), false);
    assert.equal(computedOnly.some((d) => d.source === 'computed'), true);
  });

  it('omits strikes with completely null OI in OI chart series', () => {
    const contracts = [
      makeContract({ strike: 95, open_interest: null }),
      makeContract({ strike: 100, type: 'call', open_interest: 200 }),
      makeContract({ strike: 100, type: 'put', open_interest: null }),
    ];
    const oi = buildOiByStrikeSeries(contracts);
    assert.equal(oi.length, 1);
    assert.deepEqual(oi[0], { strike: 100, callOi: 200, putOi: null });
  });
});
