/**
 * Picks the most recent bar with positive finite volume for the idle volume header.
 * Returns null if no bar has volume > 0.
 */
export function pickIdleVolumeBar<T extends { volume?: number | null }>(
  bars: readonly T[],
): T | null {
  for (let i = bars.length - 1; i >= 0; i -= 1) {
    const vol = bars[i]?.volume;
    if (typeof vol === 'number' && Number.isFinite(vol) && vol > 0) {
      return bars[i];
    }
  }
  return null;
}
