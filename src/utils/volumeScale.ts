export interface CappedVolumeResult {
  maxVolume: number;
  trueMax: number;
  p95: number;
  isCapped: boolean;
}

/**
 * Computes a capped volume axis maximum over the visible window.
 * If trueMax > 2 * p95, caps the axis at 1.5 * p95 so one extreme spike
 * does not flatten the rest of the volume bars.
 */
export function computeCappedVolumeMax(volumes: readonly number[]): CappedVolumeResult {
  const valid = volumes
    .filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);

  if (valid.length === 0) {
    return { maxVolume: 1, trueMax: 0, p95: 0, isCapped: false };
  }

  const trueMax = valid[valid.length - 1];
  const p95Idx = Math.min(valid.length - 1, Math.floor(0.95 * (valid.length - 1)));
  const p95 = valid[p95Idx];

  if (p95 > 0 && trueMax > 2 * p95) {
    return {
      maxVolume: 1.5 * p95,
      trueMax,
      p95,
      isCapped: true,
    };
  }

  return {
    maxVolume: Math.max(trueMax, 1),
    trueMax,
    p95,
    isCapped: false,
  };
}
