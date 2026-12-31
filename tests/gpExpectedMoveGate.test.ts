import test from 'node:test';
import assert from 'node:assert/strict';
import { isCompanyEquitySymbol } from '../src/components/CompanyLogo';

test('isCompanyEquitySymbol gates GP expected-move off non-optionable assets', () => {
  // Crypto
  assert.equal(isCompanyEquitySymbol('BTC'), false);
  assert.equal(isCompanyEquitySymbol('ETH'), false);
  assert.equal(isCompanyEquitySymbol('SOL'), false);

  // Indices
  assert.equal(isCompanyEquitySymbol('SPX'), false);
  assert.equal(isCompanyEquitySymbol('DJI'), false);
  assert.equal(isCompanyEquitySymbol('IXIC'), false);
  assert.equal(isCompanyEquitySymbol('VIX'), false);
  assert.equal(isCompanyEquitySymbol('^GSPC'), false);

  // Futures & commodities
  assert.equal(isCompanyEquitySymbol('GC'), false);
  assert.equal(isCompanyEquitySymbol('CL'), false);
  assert.equal(isCompanyEquitySymbol('ES=F'), false);

  // FX / pairs
  assert.equal(isCompanyEquitySymbol('DXY'), false);
  assert.equal(isCompanyEquitySymbol('EUR/USD'), false);

  // Optionable stocks / ETFs remain allowed
  assert.equal(isCompanyEquitySymbol('AAPL'), true);
  assert.equal(isCompanyEquitySymbol('NVDA'), true);
  assert.equal(isCompanyEquitySymbol('SPY'), true);
});
