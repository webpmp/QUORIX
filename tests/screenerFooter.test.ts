import assert from 'node:assert/strict';

console.log('--- Testing Screener Footer and SHOW MORE Logic ---');

// Simulated logic matching StockScreenerScreen.tsx
function computeFooterState(limit: number, returnedRowsCount: number) {
  const footerText = `SHOWING ${returnedRowsCount} RESULTS`;
  const canShowMore = limit < 200 && returnedRowsCount === limit;
  return { footerText, canShowMore };
}

// 1. Requested 50, returned 50: SHOW MORE available
{
  const state = computeFooterState(50, 50);
  assert.equal(state.footerText, 'SHOWING 50 RESULTS');
  assert.equal(state.canShowMore, true, 'SHOW MORE should be available when returned == limit and limit < 200');
}

// 2. Requested 50, returned 37: SHOW MORE hidden/disabled
{
  const state = computeFooterState(50, 37);
  assert.equal(state.footerText, 'SHOWING 37 RESULTS');
  assert.equal(state.canShowMore, false, 'SHOW MORE should be hidden when returned < limit');
}

// 3. Requested 100, returned 100: SHOW MORE available
{
  const state = computeFooterState(100, 100);
  assert.equal(state.footerText, 'SHOWING 100 RESULTS');
  assert.equal(state.canShowMore, true, 'SHOW MORE should be available when returned == limit and limit < 200');
}

// 4. Requested 100, returned 63: SHOW MORE hidden/disabled
{
  const state = computeFooterState(100, 63);
  assert.equal(state.footerText, 'SHOWING 63 RESULTS');
  assert.equal(state.canShowMore, false, 'SHOW MORE should be hidden when returned < limit');
}

// 5. At 200 rows: SHOW MORE hidden
{
  const state = computeFooterState(200, 200);
  assert.equal(state.footerText, 'SHOWING 200 RESULTS');
  assert.equal(state.canShowMore, false, 'SHOW MORE should be hidden when limit reaches 200');
}

console.log('✓ All footer wording and SHOW MORE logic tests passed!');
