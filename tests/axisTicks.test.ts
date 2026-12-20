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

it('niceTicks with minTicks=3 steps down to guarantee >= 3 ticks for OBV, volume, and ADX 25', () => {
  const obv = niceTicks({ min: -122_000_000, max: 919_000_000, heightPx: 70, minSpacingPx: 24, minTicks: 3 });
  assert.ok(obv.length >= 3 && obv.includes(0), `obv=${JSON.stringify(obv)}`);

  const vol = niceTicks({ min: 0, max: 113_000_000, heightPx: 70, minSpacingPx: 24, minTicks: 3 });
  assert.ok(vol.length >= 3 && vol.includes(0), `vol=${JSON.stringify(vol)}`);

  const adx = niceTicks({ min: 0, max: 58, heightPx: 58, minSpacingPx: 14, minTicks: 3 });
  assert.ok(adx.length >= 3, `adx=${JSON.stringify(adx)}`);

  const cci = niceTicks({ min: -180, max: 180, heightPx: 58, minSpacingPx: 14, minTicks: 3 });
  assert.ok(cci.length >= 3 && cci.includes(0), `cci=${JSON.stringify(cci)}`);
});

it('niceTicks covers MACD ±4.2, ROC ±21%, CCI ±100/0, volume 0..113M with minTicks=3', () => {
  const macd = niceTicks({ min: -4.2, max: 4.2, heightPx: 92, minSpacingPx: 18, minTicks: 3 });
  assert.ok(macd.length >= 3 && macd.includes(0));
  const roc = niceTicks({ min: -21, max: 21, heightPx: 58, minSpacingPx: 14, minTicks: 3 });
  assert.ok(roc.length >= 3 && roc.includes(0));
  const cci = niceTicks({ min: -180, max: 180, heightPx: 58, minSpacingPx: 18, minTicks: 3 });
  assert.ok(cci.length >= 3 && cci.includes(0));
  const vol = niceTicks({ min: 0, max: 113_500_000, heightPx: 60, minSpacingPx: 18, minTicks: 3 });
  assert.ok(vol.length >= 3 && vol.includes(0));
});

it('minTicks yields to spacing on a 58px panel (OBV and CCI ranges)', () => {
  const maxTicks58 = Math.floor((58 + 6) / 18); // 3
  const obv = niceTicks({ min: -122_000_000, max: 919_000_000, heightPx: 58, minSpacingPx: 18, minTicks: 3 });
  assert.ok(obv.length <= maxTicks58, `obv=${JSON.stringify(obv)} exceeded maxTicks=${maxTicks58}`);
  const cci = niceTicks({ min: -180, max: 180, heightPx: 58, minSpacingPx: 18, minTicks: 3 });
  assert.ok(cci.length <= maxTicks58, `cci=${JSON.stringify(cci)} exceeded maxTicks=${maxTicks58}`);
});

it('label count rule allows 2 ticks under 70px and requires >= 3 otherwise', () => {
  const short = niceTicks({ min: 0, max: 19_800_000, heightPx: 58, minSpacingPx: 18, minTicks: 3 });
  assert.ok(short.length >= 2 && short.length <= 3, `short=${JSON.stringify(short)}`);
  const tall = niceTicks({ min: 0, max: 113_500_000, heightPx: 92, minSpacingPx: 18, minTicks: 3 });
  assert.ok(tall.length >= 3, `tall=${JSON.stringify(tall)}`);
});

it('sub-panel ticks are unique and sorted ascending', () => {
  for (const [min, max, h] of [[-4.2, 4.2, 92], [-122e6, 919e6, 92], [-21, 21, 58], [0, 58, 58]] as const) {
    const t = niceTicks({ min, max, heightPx: h, minSpacingPx: 18, minTicks: 3 });
    assert.equal(new Set(t).size, t.length);
    for (let i = 1; i < t.length; i++) assert.ok(t[i] > t[i - 1]);
  }
});
