import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { niceTicks } from '../src/utils/axisTicks.ts';

describe('niceTicks', () => {
  it('returns [280, 300, 320, 340, 360] for AAPL-like 261.56..377.38 at 200px', () => {
    assert.deepEqual(
      niceTicks({ min: 261.56, max: 377.38, heightPx: 200 }),
      [280, 300, 320, 340, 360],
    );
  });

  it('returns quarter-dollar ticks for tight range 389.21..390.78 at 200px', () => {
    assert.deepEqual(
      niceTicks({ min: 389.21, max: 390.78, heightPx: 200 }),
      [389.25, 389.5, 389.75, 390, 390.25, 390.5, 390.75],
    );
  });

  it('handles sub-$1 prices cleanly', () => {
    const ticks = niceTicks({ min: 0.123, max: 0.487, heightPx: 180 });
    assert.deepEqual(ticks, [0.2, 0.3, 0.4]);
  });

  it('handles a very flat range (min === max)', () => {
    assert.deepEqual(
      niceTicks({ min: 150.25, max: 150.25, heightPx: 200 }),
      [150.25],
    );
  });

  it('handles a very wide range', () => {
    const ticks = niceTicks({ min: 120, max: 4850, heightPx: 200 });
    assert.deepEqual(ticks, [1000, 2000, 3000, 4000]);
  });
});

it('niceTicks produces >= 3 round in-range ticks for sub-panel ranges', () => {
  const macd = niceTicks({ min: -4.2, max: 4.2, heightPx: 92, minSpacingPx: 18 });
  assert.ok(macd.length >= 3 && macd.includes(0));

  const obv = niceTicks({ min: -122_000_000, max: 919_000_000, heightPx: 92, minSpacingPx: 18 });
  assert.ok(obv.length >= 3 && obv.includes(0));

  const roc = niceTicks({ min: -21, max: 21, heightPx: 58, minSpacingPx: 14 });
  assert.ok(roc.length >= 3 && roc.includes(0));

  const adx = niceTicks({ min: 0, max: 50, heightPx: 58, minSpacingPx: 14 });
  assert.ok(adx.length >= 3);

  const cci = niceTicks({ min: -180, max: 180, heightPx: 58, minSpacingPx: 14 });
  assert.ok(cci.length >= 3 && cci.includes(0));
});
