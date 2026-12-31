export type DataFreshness = 'fresh' | 'cached' | 'stale' | 'unavailable';

export const CONTRACT_MULTIPLIER = 100;

export const UNUSUAL_OPTIONS_CONFIG = {
  minVolume: 1000,
  minOi: 100,
  minVolOiRatio: 2.0,
} as const;

export interface StrategyPayoffResult {
  strategy:
    | 'covered_call'
    | 'cash_secured_put'
    | 'bull_call_vertical'
    | 'bear_put_vertical'
    | 'bear_call_vertical'
    | 'bull_put_vertical';
  breakeven: number;
  maxGain: number;
  maxLoss: number;
  multiplier: number;
}

export function calcCoveredCall(
  stockPrice: number,
  strike: number,
  premium: number,
): StrategyPayoffResult {
  const breakeven = stockPrice - premium;
  const maxGain = (strike - stockPrice + premium) * CONTRACT_MULTIPLIER;
  const maxLoss = breakeven * CONTRACT_MULTIPLIER;
  return { strategy: 'covered_call', breakeven, maxGain, maxLoss, multiplier: CONTRACT_MULTIPLIER };
}

export function calcCashSecuredPut(strike: number, premium: number): StrategyPayoffResult {
  const breakeven = strike - premium;
  const maxGain = premium * CONTRACT_MULTIPLIER;
  const maxLoss = breakeven * CONTRACT_MULTIPLIER;
  return { strategy: 'cash_secured_put', breakeven, maxGain, maxLoss, multiplier: CONTRACT_MULTIPLIER };
}

export function calcBullCallVertical(
  longStrike: number,
  shortStrike: number,
  debit: number,
): StrategyPayoffResult {
  const width = shortStrike - longStrike;
  return {
    strategy: 'bull_call_vertical',
    breakeven: longStrike + debit,
    maxGain: (width - debit) * CONTRACT_MULTIPLIER,
    maxLoss: debit * CONTRACT_MULTIPLIER,
    multiplier: CONTRACT_MULTIPLIER,
  };
}

export function calcBearPutVertical(
  longStrike: number,
  shortStrike: number,
  debit: number,
): StrategyPayoffResult {
  const width = longStrike - shortStrike;
  return {
    strategy: 'bear_put_vertical',
    breakeven: longStrike - debit,
    maxGain: (width - debit) * CONTRACT_MULTIPLIER,
    maxLoss: debit * CONTRACT_MULTIPLIER,
    multiplier: CONTRACT_MULTIPLIER,
  };
}

export function calcBearCallVertical(
  shortStrike: number,
  longStrike: number,
  credit: number,
): StrategyPayoffResult {
  const width = longStrike - shortStrike;
  return {
    strategy: 'bear_call_vertical',
    breakeven: shortStrike + credit,
    maxGain: credit * CONTRACT_MULTIPLIER,
    maxLoss: (width - credit) * CONTRACT_MULTIPLIER,
    multiplier: CONTRACT_MULTIPLIER,
  };
}

export function calcBullPutVertical(
  shortStrike: number,
  longStrike: number,
  credit: number,
): StrategyPayoffResult {
  const width = shortStrike - longStrike;
  return {
    strategy: 'bull_put_vertical',
    breakeven: shortStrike - credit,
    maxGain: credit * CONTRACT_MULTIPLIER,
    maxLoss: (width - credit) * CONTRACT_MULTIPLIER,
    multiplier: CONTRACT_MULTIPLIER,
  };
}

export function isQuoteUsable(bid: number | null, ask: number | null): boolean {
  return (
    bid !== null &&
    ask !== null &&
    Number.isFinite(bid) &&
    Number.isFinite(ask) &&
    bid > 0 &&
    ask >= bid
  );
}

export function quoteMid(bid: number | null, ask: number | null): number | null {
  if (!isQuoteUsable(bid, ask) || bid === null || ask === null) return null;
  return 0.5 * (bid + ask);
}

export interface AtmExpectedMoveResult {
  status: 'ok' | 'unavailable';
  move: number | null;
  percent: number | null;
  low: number | null;
  high: number | null;
  callMid: number | null;
  putMid: number | null;
  reason?: string;
}

/**
 * Expected move (raw ATM straddle): move = ATM call mid + ATM put mid; range = spot +/- move.
 * Returns status 'unavailable' if either ATM leg is zero-bid, crossed, or missing.
 */
export function calcAtmExpectedMove(
  spot: number | null,
  callBid: number | null,
  callAsk: number | null,
  putBid: number | null,
  putAsk: number | null,
): AtmExpectedMoveResult {
  const callMid = quoteMid(callBid, callAsk);
  const putMid = quoteMid(putBid, putAsk);
  if (spot === null || !Number.isFinite(spot) || spot <= 0) {
    return { status: 'unavailable', move: null, percent: null, low: null, high: null, callMid, putMid, reason: 'missing spot' };
  }
  if (callMid === null || putMid === null) {
    return {
      status: 'unavailable',
      move: null,
      percent: null,
      low: null,
      high: null,
      callMid,
      putMid,
      reason: 'ATM leg quote is missing, zero-bid, or crossed',
    };
  }
  const move = callMid + putMid;
  return {
    status: 'ok',
    move,
    percent: (move / spot) * 100,
    low: spot - move,
    high: spot + move,
    callMid,
    putMid,
  };
}

export interface UnusualOptionFlag {
  flagged: boolean;
  isNew: boolean;
  ratio: number | null;
  displayVolOi: string;
  volumeStatus: 'ok' | 'no_trade_reported';
}

/**
 * Evaluates a contract against UNUSUAL_OPTIONS_CONFIG.
 * - Null OI is distinct from 0: never flagged and never NEW.
 * - OI === 0 with volume >= minVolume shows as NEW (not a ratio).
 * - Stale/missing volume (volume === null) is treated as "no trade reported" and never flagged.
 */
export function evaluateUnusualOption(
  volume: number | null,
  openInterest: number | null,
  config = UNUSUAL_OPTIONS_CONFIG,
): UnusualOptionFlag {
  if (volume === null || !Number.isFinite(volume)) {
    return { flagged: false, isNew: false, ratio: null, displayVolOi: '--', volumeStatus: 'no_trade_reported' };
  }
  if (openInterest === null || !Number.isFinite(openInterest)) {
    return { flagged: false, isNew: false, ratio: null, displayVolOi: '--', volumeStatus: 'ok' };
  }
  if (openInterest === 0) {
    const isNew = volume >= config.minVolume;
    return { flagged: isNew, isNew, ratio: null, displayVolOi: isNew ? 'NEW' : '--', volumeStatus: 'ok' };
  }
  const ratio = volume / openInterest;
  const flagged = volume >= config.minVolume && openInterest >= config.minOi && ratio >= config.minVolOiRatio;
  return { flagged, isNew: false, ratio, displayVolOi: `${ratio.toFixed(1)}x`, volumeStatus: 'ok' };
}
