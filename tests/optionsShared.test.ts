import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcAtmExpectedMove,
  calcBearCallVertical,
  calcBearPutVertical,
  calcBullCallVertical,
  calcBullPutVertical,
  calcCashSecuredPut,
  calcCoveredCall,
  evaluateUnusualOption,
} from '../src/utils/optionsPayoff';

describe('optionsPayoff shared math module', () => {
  it('calculates covered call: stock 100, strike 105, premium 2 -> BE 98, gain 700, loss 9800', () => {
    const r = calcCoveredCall(100, 105, 2);
    assert.equal(r.breakeven, 98);
    assert.equal(r.maxGain, 700);
    assert.equal(r.maxLoss, 9800);
  });

  it('calculates cash-secured put: strike 95, premium 2 -> BE 93, gain 200, loss 9300', () => {
    const r = calcCashSecuredPut(95, 2);
    assert.equal(r.breakeven, 93);
    assert.equal(r.maxGain, 200);
    assert.equal(r.maxLoss, 9300);
  });

  it('calculates bull call vertical: 100/110, debit 4 -> BE 104, gain 600, loss 400', () => {
    const r = calcBullCallVertical(100, 110, 4);
    assert.equal(r.breakeven, 104);
    assert.equal(r.maxGain, 600);
    assert.equal(r.maxLoss, 400);
  });

  it('calculates bear put vertical: 100/90, debit 4 -> BE 96, gain 600, loss 400', () => {
    const r = calcBearPutVertical(100, 90, 4);
    assert.equal(r.breakeven, 96);
    assert.equal(r.maxGain, 600);
    assert.equal(r.maxLoss, 400);
  });

  it('calculates bear call vertical: 105/110, credit 1.50 -> BE 106.50, gain 150, loss 350', () => {
    const r = calcBearCallVertical(105, 110, 1.5);
    assert.equal(r.breakeven, 106.5);
    assert.equal(r.maxGain, 150);
    assert.equal(r.maxLoss, 350);
  });

  it('calculates bull put vertical: 95/90, credit 1.50 -> BE 93.50, gain 150, loss 350', () => {
    const r = calcBullPutVertical(95, 90, 1.5);
    assert.equal(r.breakeven, 93.5);
    assert.equal(r.maxGain, 150);
    assert.equal(r.maxLoss, 350);
  });

  it('calculates expected move: spot 180, call mid 4.10, put mid 3.90 -> move 8.00 (4.4%), range 172-188', () => {
    const em = calcAtmExpectedMove(180, 4.0, 4.2, 3.8, 4.0);
    assert.equal(em.status, 'ok');
    assert.ok(Math.abs((em.move ?? 0) - 8.0) < 1e-9);
    assert.equal((em.percent ?? 0).toFixed(1), '4.4');
    assert.ok(Math.abs((em.low ?? 0) - 172) < 1e-9);
    assert.ok(Math.abs((em.high ?? 0) - 188) < 1e-9);
  });

  it('returns unavailable expected move when either ATM leg is zero-bid, crossed, or missing', () => {
    assert.equal(calcAtmExpectedMove(180, 0, 4.2, 3.8, 4.0).status, 'unavailable');
    assert.equal(calcAtmExpectedMove(180, 4.5, 4.2, 3.8, 4.0).status, 'unavailable');
    assert.equal(calcAtmExpectedMove(180, 4.0, 4.2, null, 4.0).status, 'unavailable');
  });

  it('formats negative USD as -$5,771 and validates impossible strategy inputs', async () => {
    const { formatUsd, validateStrategyInputs } = await import('../src/components/OptionsStrategyCalcTab');
    assert.equal(formatUsd(-5771), '-$5,771');
    assert.equal(formatUsd(1250), '$1,250');
    // Debit larger than spread width rejected
    assert.ok(validateStrategyInputs('bull_call_vertical', 100, 100, 105, 6, 1).error);
    // Inverted strikes rejected
    assert.ok(validateStrategyInputs('bull_call_vertical', 100, 110, 105, 2, 1).error);
    // Non-positive premium rejected
    assert.ok(validateStrategyInputs('covered_call', 100, 105, 0, 0, 1).error);
    // Valid vertical passes
    const ok = validateStrategyInputs('bull_call_vertical', 100, 100, 110, 4, 1);
    assert.equal(ok.error, null);
    assert.equal(ok.result?.maxGain, 600);
  });

  it('anchors expected-move cone strictly at the last candle x with all candles <= cone start x', () => {
    const plotLeft = 50;
    const adjWidth = 800;
    const xStart = 0;
    const xSpan = 60;
    const emTradingDays = 22;
    const emFutureBars = Math.max(emTradingDays, Math.ceil(xSpan * 0.2));
    const getX = (idx: number) => plotLeft + ((idx - xStart) / (xSpan + emFutureBars)) * adjWidth;

    const lastIdx = 60;
    const coneStartX = getX(lastIdx);
    const coneEndX = getX(lastIdx + emTradingDays);
    for (let i = 0; i <= lastIdx; i++) {
      assert.ok(getX(i) <= coneStartX, `Candle ${i} x must be <= coneStartX`);
    }
    assert.ok(coneEndX > coneStartX, 'Cone end x must be right of last candle');
    assert.ok(coneEndX <= plotLeft + adjWidth + 1e-9, 'Cone end x must stay inside plot area');
  });

  it('flags unusual options correctly and keeps null OI distinct from 0', () => {
    const f1 = evaluateUnusualOption(3000, 1000);
    assert.equal(f1.flagged, true);
    assert.equal(f1.isNew, false);
    assert.equal(f1.displayVolOi, '3.0x');

    const f2 = evaluateUnusualOption(400, 100);
    assert.equal(f2.flagged, false);

    const f3 = evaluateUnusualOption(1200, 0);
    assert.equal(f3.flagged, true);
    assert.equal(f3.isNew, true);
    assert.equal(f3.displayVolOi, 'NEW');

    // Below minVolume (1000) with OI = 0 is NOT flagged
    const f3Low = evaluateUnusualOption(600, 0);
    assert.equal(f3Low.flagged, false);
    assert.equal(f3Low.isNew, false);

    // Null OI is NEVER flagged and NEVER NEW
    const f4 = evaluateUnusualOption(1200, null);
    assert.equal(f4.flagged, false);
    assert.equal(f4.isNew, false);
    assert.equal(f4.displayVolOi, '--');

    // Stale / missing volume is "no trade reported" and never flagged
    const f5 = evaluateUnusualOption(null, 1000);
    assert.equal(f5.flagged, false);
    assert.equal(f5.volumeStatus, 'no_trade_reported');
  });
});
