import type { OptionType } from "./types";

const SQRT_2PI = Math.sqrt(2 * Math.PI);

/** Standard normal PDF. */
export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / SQRT_2PI;
}

/** Standard normal CDF (Abramowitz & Stegun approximation, max error ~7.5e-8). */
export function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

/** Quote is usable only when bid > 0 and ask >= bid. */
export function isUsableQuote(bid: number | null, ask: number | null): boolean {
  return (
    bid !== null &&
    ask !== null &&
    Number.isFinite(bid) &&
    Number.isFinite(ask) &&
    bid > 0 &&
    ask >= bid
  );
}

/** Black-Scholes-Merton European option price. */
export function bsmPrice(
  type: OptionType,
  spot: number,
  strike: number,
  timeYears: number,
  rate: number,
  dividendYield: number,
  sigma: number,
): number {
  if (timeYears <= 0 || sigma <= 0 || spot <= 0 || strike <= 0) {
    return Math.max(0, type === "call" ? spot - strike : strike - spot);
  }
  const sqrtT = Math.sqrt(timeYears);
  const d1 = (Math.log(spot / strike) + (rate - dividendYield + 0.5 * sigma * sigma) * timeYears) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const discS = spot * Math.exp(-dividendYield * timeYears);
  const discK = strike * Math.exp(-rate * timeYears);
  if (type === "call") {
    return discS * normCdf(d1) - discK * normCdf(d2);
  }
  return discK * normCdf(-d2) - discS * normCdf(-d1);
}

export interface ComputedGreeks {
  delta: number;
  gamma: number;
  theta: number; // per calendar day
  vega: number; // per 1.00% change in IV (0.01)
}

/** Closed-form BSM Greeks. Returns null if inputs are invalid. */
export function bsmGreeks(
  type: OptionType,
  spot: number,
  strike: number,
  timeYears: number,
  rate: number,
  dividendYield: number,
  sigma: number,
): ComputedGreeks | null {
  if (timeYears <= 0 || sigma <= 0 || spot <= 0 || strike <= 0 || !Number.isFinite(sigma)) {
    return null;
  }
  const sqrtT = Math.sqrt(timeYears);
  const d1 = (Math.log(spot / strike) + (rate - dividendYield + 0.5 * sigma * sigma) * timeYears) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const eqT = Math.exp(-dividendYield * timeYears);
  const erT = Math.exp(-rate * timeYears);
  const pdf = normPdf(d1);

  const delta = type === "call" ? eqT * normCdf(d1) : eqT * (normCdf(d1) - 1);
  const gamma = (eqT * pdf) / (spot * sigma * sqrtT);
  const vega = (spot * eqT * pdf * sqrtT) / 100;

  const term1 = -(spot * eqT * pdf * sigma) / (2 * sqrtT);
  const thetaAnnual =
    type === "call"
      ? term1 - rate * strike * erT * normCdf(d2) + dividendYield * spot * eqT * normCdf(d1)
      : term1 + rate * strike * erT * normCdf(-d2) - dividendYield * spot * eqT * normCdf(-d1);
  const theta = thetaAnnual / 365;

  if (![delta, gamma, theta, vega].every(Number.isFinite)) {
    return null;
  }
  return { delta, gamma, theta, vega };
}

/**
 * Solve BSM implied volatility from a usable mid price via bisection.
 * Returns null if intrinsic value exceeds mid price or no root exists in [0.001, 5.0].
 */
export function solveImpliedVolatility(
  type: OptionType,
  spot: number,
  strike: number,
  timeYears: number,
  rate: number,
  dividendYield: number,
  midPrice: number,
): number | null {
  if (timeYears <= 0 || spot <= 0 || strike <= 0 || midPrice <= 0) {
    return null;
  }
  const discS = spot * Math.exp(-dividendYield * timeYears);
  const discK = strike * Math.exp(-rate * timeYears);
  const intrinsic = Math.max(0, type === "call" ? discS - discK : discK - discS);
  const upperBound = type === "call" ? discS : discK;
  if (midPrice < intrinsic - 1e-6 || midPrice >= upperBound) {
    return null;
  }

  let low = 0.001;
  let high = 5.0;
  const fLow = bsmPrice(type, spot, strike, timeYears, rate, dividendYield, low) - midPrice;
  const fHigh = bsmPrice(type, spot, strike, timeYears, rate, dividendYield, high) - midPrice;
  if (fLow > 0 || fHigh < 0) {
    return null;
  }

  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (low + high);
    const diff = bsmPrice(type, spot, strike, timeYears, rate, dividendYield, mid) - midPrice;
    if (Math.abs(diff) < 1e-5 || high - low < 1e-5) {
      return Number.isFinite(mid) ? mid : null;
    }
    if (diff > 0) {
      high = mid;
    } else {
      low = mid;
    }
  }
  const result = 0.5 * (low + high);
  return Number.isFinite(result) ? result : null;
}
