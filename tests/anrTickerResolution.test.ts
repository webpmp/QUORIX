import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTickersWithLowercaseSearch, runExistingApiFallback } from '../server';

test('with Yahoo Search blocked, known tickers still resolve and unknown XYZ returns clarification', async () => {
  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls++;
    throw new Error('Yahoo Search blocked');
  }) as typeof fetch;

  try {
    assert.deepEqual(await resolveTickersWithLowercaseSearch('AAPL analyst ratings'), ['AAPL']);
    assert.deepEqual(await resolveTickersWithLowercaseSearch('TELL ME ABOUT AAPL'), ['AAPL']);
    assert.deepEqual(await resolveTickersWithLowercaseSearch('SHOULD I BUY NVDA'), ['NVDA']);

    const unknownTickers = await resolveTickersWithLowercaseSearch('analyst ratings for XYZ');
    assert.deepEqual(unknownTickers, []);

    const fallback = await runExistingApiFallback({ command: 'analyst ratings for XYZ' });
    assert.match(fallback.output, /Which stock's analyst ratings would you like to see\?/i);
    assert.ok(fetchCalls >= 1, 'Expected Yahoo Search to have been attempted');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('resolveTickersWithLowercaseSearch escapes regex metacharacters and preserves valid tickers', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error('Yahoo Search blocked');
  }) as typeof fetch;

  try {
    assert.deepEqual(await resolveTickersWithLowercaseSearch('show $aapl price'), ['AAPL']);
    assert.deepEqual(await resolveTickersWithLowercaseSearch('show $BRK-B price'), ['BRK-B']);

    for (const malicious of ['(A+)+$', '.*', '[a-z]']) {
      const result = await resolveTickersWithLowercaseSearch('show price', malicious);
      assert.deepEqual(result, [malicious.toUpperCase()]);
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});
