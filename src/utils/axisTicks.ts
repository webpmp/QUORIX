export interface NiceTicksInput {
  min: number;
  max: number;
  heightPx: number;
  minSpacingPx?: number;
}

const NICE_MANTISSAS = [1, 2, 2.5, 5];

function getStepDecimals(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const exp = Math.floor(Math.log10(step));
  const scaled = step / 10 ** exp;
  // 2.5 * 10^k needs one extra decimal place compared to 1, 2, 5
  const hasHalf = Math.abs(scaled - 2.5) < 1e-6;
  return Math.max(0, -exp + (hasHalf ? 1 : 0));
}

/**
 * Computes nice round tick values inside [min, max] using steps in
 * {1, 2, 2.5, 5} * 10^k, choosing the smallest step whose pixel spacing
 * is at least minSpacingPx.
 */
export function niceTicks({
  min,
  max,
  heightPx,
  minSpacingPx = 28,
}: NiceTicksInput): number[] {
  if (
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    !Number.isFinite(heightPx) ||
    heightPx <= 0 ||
    max < min
  ) {
    return [];
  }

  const range = max - min;
  if (range === 0) {
    return [min];
  }

  const safeSpacing =
    Number.isFinite(minSpacingPx) && minSpacingPx > 0 ? minSpacingPx : 28;
  const minStep = (range * safeSpacing) / heightPx;
  const baseExp = Math.floor(Math.log10(minStep));

  let chosenStep = minStep;
  outer: for (let exp = baseExp; exp <= baseExp + 2; exp += 1) {
    const scale = 10 ** exp;
    for (const m of NICE_MANTISSAS) {
      const candidate = m * scale;
      if (candidate >= minStep * (1 - 1e-12)) {
        chosenStep = candidate;
        break outer;
      }
    }
  }

  const decimals = getStepDecimals(chosenStep);
  const eps = chosenStep * 1e-9;
  const firstIdx = Math.ceil((min - eps) / chosenStep);
  const lastIdx = Math.floor((max + eps) / chosenStep);

  const ticks: number[] = [];
  for (let i = firstIdx; i <= lastIdx; i += 1) {
    const raw = i * chosenStep;
    const rounded = Number(raw.toFixed(decimals));
    if (rounded >= min - eps && rounded <= max + eps) {
      ticks.push(Object.is(rounded, -0) ? 0 : rounded);
    }
  }
  return ticks;
}

/**
 * Returns the number of decimal places to display for a given tick step,
 * preserving at least 2 decimals for prices >= 10.
 */
export function getNiceTickStep(ticks: readonly number[], fallbackStep: number): number {
  if (ticks.length >= 2) {
    const diff = Math.abs(ticks[1] - ticks[0]);
    if (Number.isFinite(diff) && diff > 0) return diff;
  }
  return fallbackStep;
}
