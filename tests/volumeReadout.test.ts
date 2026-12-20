import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pickIdleVolumeBar } from '../src/utils/volumeReadout.ts';

describe('pickIdleVolumeBar', () => {
  it('returns the most recent bar with volume > 0 when trailing bars have 0 volume', () => {
    const bars = [
      { id: 1, volume: 100 },
      { id: 2, volume: 250 },
      { id: 3, volume: 0 },
      { id: 4, volume: 0 },
    ];
    assert.deepEqual(pickIdleVolumeBar(bars), { id: 2, volume: 250 });
  });

  it('returns the last bar when its volume is > 0', () => {
    const bars = [
      { id: 1, volume: 100 },
      { id: 2, volume: 50 },
    ];
    assert.deepEqual(pickIdleVolumeBar(bars), { id: 2, volume: 50 });
  });

  it('returns null when all bars have zero, missing, or non-finite volume', () => {
    assert.equal(pickIdleVolumeBar([]), null);
    assert.equal(pickIdleVolumeBar([{ volume: 0 }, { volume: null }, { volume: Number.NaN }]), null);
  });
});
