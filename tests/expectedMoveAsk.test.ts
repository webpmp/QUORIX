import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QiMarkdown } from '../src/components/QiMarkdown';
import {
  formatExpectedMoveAskAnswer,
  isExpectedMoveAskPrompt,
  resolveTargetExpiryDate,
} from '../src/server/options/expectedMoveAsk';
import type { OptionContractRecord } from '../src/utils/optionsAnalytics';

function makeContract(overrides: Partial<OptionContractRecord>): OptionContractRecord {
  return {
    symbol: 'NVDA261231C00180000',
    expiration_date: '2026-12-31',
    dte: 1,
    type: 'call',
    strike: 180,
    bid: 4.0,
    ask: 4.2,
    bid_size: 10,
    ask_size: 10,
    mid: 4.1,
    quote_usable: true,
    last: 4.1,
    volume: 1000,
    volume_date: '2026-12-30',
    volume_is_stale: false,
    prior_volume: null,
    open_interest: 500,
    open_interest_date: '2026-12-28',
    iv: 0.4,
    iv_source: 'provider',
    delta: 0.5,
    gamma: 0.02,
    theta: -0.1,
    vega: 0.1,
    greeks_source: 'provider',
    ...overrides,
  };
}

describe('expectedMoveAsk (Stage 5)', () => {
  it('detects expected-move ASK prompts', () => {
    assert.equal(isExpectedMoveAskPrompt('What move is priced into NVDA by Friday?'), true);
    assert.equal(isExpectedMoveAskPrompt('AAPL expected move'), true);
    assert.equal(isExpectedMoveAskPrompt('Summarize AAPL Q4 earnings'), false);
  });

  it('asked Wed Dec 30, 2026, "by Friday" uses Thu Dec 31 (Jan 1 is a holiday)', () => {
    const wed = new Date('2026-12-30T18:00:00Z'); // Wed Dec 30, 2026 13:00 ET
    const expirations = [
      { expiration_date: '2026-12-30', dte: 0 },
      { expiration_date: '2026-12-31', dte: 1 },
      { expiration_date: '2027-01-08', dte: 9 },
      { expiration_date: '2027-02-05', dte: 37 },
    ];
    const resolved = resolveTargetExpiryDate('What move is priced into NVDA by Friday?', expirations, wed);
    assert.equal(resolved.expirationDate, '2026-12-31');
    assert.equal(resolved.holidayAdjusted, true);
    assert.ok(resolved.holidayNote?.includes("New Year's Day"));
  });

  it('defaults to first expiry at least 30 days out when no date is given', () => {
    const wed = new Date('2026-12-30T18:00:00Z');
    const expirations = [
      { expiration_date: '2026-12-31', dte: 1 },
      { expiration_date: '2027-01-15', dte: 16 },
      { expiration_date: '2027-02-05', dte: 37 },
    ];
    const resolved = resolveTargetExpiryDate('NVDA expected move', expirations, wed);
    assert.equal(resolved.expirationDate, '2027-02-05');
    assert.equal(resolved.usedDefault30d, true);
  });

  it('formats deterministic answer with $ move, %, range, spot, expiry, as-of, and indicative/delayed', () => {
    const wed = new Date('2026-12-30T18:00:00Z');
    const answer = formatExpectedMoveAskAnswer(
      {
        symbol: 'NVDA',
        as_of: '2026-12-30T18:00:00Z',
        underlying_spot: 180,
        expirations: [{ expiration_date: '2026-12-31', dte: 1 }],
        contracts: [
          makeContract({ type: 'call', strike: 180, bid: 4.0, ask: 4.2 }),
          makeContract({ type: 'put', strike: 180, bid: 3.8, ask: 4.0 }),
        ],
      },
      'What move is priced into NVDA by Friday?',
      wed,
    );
    assert.ok(answer.includes('±$8.00 (4.4%)'));
    assert.ok(answer.includes('$172.00 – $188.00'));
    assert.ok(!answer.includes('\\$'));
    assert.ok(answer.includes('$180.00'));
    assert.ok(answer.includes('12/31/2026'));
    assert.ok(answer.includes('indicative / delayed 15 min'));
    assert.ok(answer.includes('UPDATED: DEC 30, 18:00 UTC'));
    assert.ok(!answer.includes('As of: UPDATED:'));
    assert.ok(!answer.includes('Market-implied ATM straddle'));
    assert.ok(answer.includes("New Year's Day"));
  });

  it('resolves explicit dates ("by Jan 8", "by January 15", "by 2/19") and rejects unrecognized dates', () => {
    const wed = new Date('2026-12-30T18:00:00Z');
    const expirations = [
      { expiration_date: '2026-12-31', dte: 1 },
      { expiration_date: '2027-01-08', dte: 9 },
      { expiration_date: '2027-01-15', dte: 16 },
      { expiration_date: '2027-02-19', dte: 51 },
    ];
    const r1 = resolveTargetExpiryDate('NVDA expected move by Jan 8', expirations, wed);
    assert.equal(r1.expirationDate, '2027-01-08');
    assert.equal(r1.usedDefault30d, false);

    const r2 = resolveTargetExpiryDate('AAPL expected move by January 15', expirations, wed);
    assert.equal(r2.expirationDate, '2027-01-15');
    assert.equal(r2.usedDefault30d, false);

    const r3 = resolveTargetExpiryDate('AAPL expected move by 2/19', expirations, wed);
    assert.equal(r3.expirationDate, '2027-02-19');
    assert.equal(r3.usedDefault30d, false);

    const bad = resolveTargetExpiryDate('AAPL expected move by 13/45', expirations, wed);
    assert.equal(bad.unrecognizedDate, true);
    assert.equal(bad.expirationDate, null);
  });

  it('reports unavailable without estimating when ATM leg is zero-bid or missing', () => {
    const wed = new Date('2026-12-30T18:00:00Z');
    const answer = formatExpectedMoveAskAnswer(
      {
        symbol: 'NVDA',
        as_of: '2026-12-30T18:00:00Z',
        underlying_spot: 180,
        expirations: [{ expiration_date: '2026-12-31', dte: 1 }],
        contracts: [
          makeContract({ type: 'call', strike: 180, bid: 0, ask: 4.2 }),
          makeContract({ type: 'put', strike: 180, bid: 3.8, ask: 4.0 }),
        ],
      },
      'What move is priced into NVDA by Friday?',
      wed,
    );
    assert.ok(answer.toLowerCase().includes('unavailable'));
    assert.ok(answer.includes('No estimate is provided'));
  });

  it('preserves both dollar signs in Range line when rendered through QiMarkdown', () => {
    const html = renderToStaticMarkup(
      React.createElement(QiMarkdown, { text: '- **Range:** $330.68 – $348.82' }),
    );
    assert.ok(html.includes('$330.68 – $348.82'), `Expected both $ signs in rendered HTML, got: ${html}`);
    assert.ok(!html.includes('\\$'), `Unexpected backslash escape in rendered HTML: ${html}`);
  });
});
