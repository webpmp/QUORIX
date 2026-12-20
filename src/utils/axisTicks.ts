export interface NiceTicksInput {
  min: number;
  max: number;
  heightPx: number;
  minSpacingPx?: number;
  minTicks?: number;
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
  minTicks = 1,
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

  const buildTicks = (step: number): number[] => {
    const decimals = getStepDecimals(step);
    const eps = step * 1e-9;
    const firstIdx = Math.ceil((min - eps) / step);
    const lastIdx = Math.floor((max + eps) / step);

    const result: number[] = [];
    for (let i = firstIdx; i <= lastIdx; i += 1) {
      const raw = i * step;
      const rounded = Number(raw.toFixed(decimals));
      if (rounded >= min - eps && rounded <= max + eps) {
        result.push(Object.is(rounded, -0) ? 0 : rounded);
      }
    }
    return result;
  };

  let ticks = buildTicks(chosenStep);
  const maxTicks = Math.max(2, Math.floor((heightPx + 6) / 18));
  if (minTicks > 1 && ticks.length < minTicks) {
    // Step down the NICE_MANTISSAS * 10^k sequence until at least minTicks fit inside [min, max],
    // without exceeding maxTicks (spacing always beats minTicks).
    let exp = Math.floor(Math.log10(chosenStep));
    const scaled = chosenStep / 10 ** exp;
    let mIdx = NICE_MANTISSAS.findIndex((m) => Math.abs(m - scaled) < 1e-6);
    if (mIdx < 0) mIdx = NICE_MANTISSAS.length - 1;
    for (let attempt = 0; attempt < 6 && ticks.length < minTicks; attempt += 1) {
      mIdx -= 1;
      if (mIdx < 0) {
        mIdx = NICE_MANTISSAS.length - 1;
        exp -= 1;
      }
      const nextStep = NICE_MANTISSAS[mIdx] * 10 ** exp;
      if (nextStep <= 0) break;
      const nextTicks = buildTicks(nextStep);
      if (nextTicks.length > maxTicks) break;
      ticks = nextTicks;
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
