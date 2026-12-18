import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeCappedVolumeMax } from '../src/utils/volumeScale.ts';

describe('computeCappedVolumeMax', () => {
  it('caps at 1.5 * p95 when trueMax > 2 * p95', () => {
    const vols = Array.from({ length: 100 }, () => 10_000_000);
    vols[99] = 261_800_000;
    const res = computeCappedVolumeMax(vols);
    assert.equal(res.isCapped, true);
    assert.equal(res.p95, 10_000_000);
    assert.equal(res.trueMax, 261_800_000);
    assert.equal(res.maxVolume, 15_000_000);
  });

  it('uses trueMax when trueMax <= 2 * p95', () => {
    const vols = [100, 120, 140, 160, 180, 200];
    const res = computeCappedVolumeMax(vols);
    assert.equal(res.isCapped, false);
    assert.equal(res.maxVolume, 200);
  });

  it('handles empty or all-zero volumes safely', () => {
    assert.deepEqual(computeCappedVolumeMax([]), {
      maxVolume: 1,
      trueMax: 0,
      p95: 0,
      isCapped: false,
    });
    assert.deepEqual(computeCappedVolumeMax([0, 0, 0]), {
      maxVolume: 1,
      trueMax: 0,
      p95: 0,
      isCapped: false,
    });
  });
});
