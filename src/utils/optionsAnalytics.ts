export type OptionType = 'call' | 'put';
export type ValueSource = 'provider' | 'computed' | null;

export interface OptionContractRecord {
  symbol: string;
  expiration_date: string;
  dte: number;
  type: OptionType;
  strike: number;
  bid: number | null;
  ask: number | null;
  bid_size: number | null;
  ask_size: number | null;
  mid: number | null;
  quote_usable: boolean;
  last: number | null;
  volume: number | null;
  volume_date: string | null;
  volume_is_stale: boolean;
  prior_volume: number | null;
  open_interest: number | null;
  open_interest_date: string | null;
  iv: number | null;
  iv_source: ValueSource;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  greeks_source: ValueSource;
}

export interface RatioSummary {
  value: number | null;
  numerator: number | null;
  denominator: number | null;
  included_contracts: number;
  excluded_contracts: number;
}

export interface ExpectedMoveSummary {
  value: number | null;
  percent_of_spot: number | null;
  atm_strike: number | null;
  call_mid: number | null;
  put_mid: number | null;
  method: 'atm_straddle_x_0.85';
}

export interface ExpirationSummary {
  expiration_date: string;
  dte: number;
  contract_count: number;
  usable_quote_count: number;
  expected_move: ExpectedMoveSummary;
  put_call_volume_ratio: RatioSummary;
  put_call_oi_ratio: RatioSummary;
}

export interface OptionChainAssumptions {
  risk_free_rate_source: 'hardcoded_default';
  dividend_yield_source: 'hardcoded_default';
  theta_unit: 'per_calendar_day';
  vega_unit: 'per_1_pct_iv';
  expiry_time_convention: '16:00_ET';
  expiry_time_note: string;
  spot_time_aligned_with_options: boolean;
  spot_alignment_note: string;
}

export interface OptionChainApiResponse {
  success: boolean;
  error?: string;
  symbol: string;
  feed: 'indicative';
  delayed: true;
  as_of: string;
  trading_date_et: string;
  underlying_spot: number | null;
  underlying_spot_as_of: string | null;
  underlying_spot_source: 'alpaca_iex_latest_trade' | null;
  risk_free_rate: number;
  dividend_yield: number;
  assumptions: OptionChainAssumptions;
  open_interest_date: string | null;
  contract_count: number;
  snapshot_pages: number;
  contracts_pages: number;
  summary: {
    usable_quote_count: number;
    unusable_quote_count: number;
    missing_oi_count: number;
    stale_volume_count: number;
    put_call_volume_ratio: RatioSummary;
    put_call_oi_ratio: RatioSummary;
  };
  expirations: ExpirationSummary[];
  contracts: OptionContractRecord[];
}

export function formatDash(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toFixed(digits);
}

export function formatIntDash(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return Math.round(v).toLocaleString('en-US');
}

export function formatPctDash(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(digits)}%`;
}

/** Pick the nearest expiration at least 1 day out (dte >= 1), falling back to dte >= 0. */
export function selectDefaultExpiry(expirations: ExpirationSummary[]): string | null {
  if (!expirations.length) return null;
  const future = expirations.filter((e) => e.dte >= 1).sort((a, b) => a.dte - b.dte);
  if (future.length > 0) return future[0].expiration_date;
  const upcoming = expirations.filter((e) => e.dte >= 0).sort((a, b) => a.dte - b.dte);
  if (upcoming.length > 0) return upcoming[0].expiration_date;
  return expirations[0].expiration_date;
}

/** Find the strike closest to spot. */
export function findAtmStrike(contracts: OptionContractRecord[], spot: number | null): number | null {
  if (spot === null || !Number.isFinite(spot) || spot <= 0 || !contracts.length) return null;
  let best: number | null = null;
  let bestDist = Infinity;
  for (const c of contracts) {
    const d = Math.abs(c.strike - spot);
    if (d < bestDist) {
      bestDist = d;
      best = c.strike;
    }
  }
  return best;
}

/** Filter contracts to strikes within +/- rangePct of spot (e.g. 0.10 = ±10%). */
export function filterContractsByStrikeRange(
  contracts: OptionContractRecord[],
  spot: number | null,
  rangePct = 0.10,
): OptionContractRecord[] {
  if (spot === null || !Number.isFinite(spot) || spot <= 0) return contracts;
  const lo = spot * (1 - rangePct);
  const hi = spot * (1 + rangePct);
  return contracts.filter((c) => c.strike >= lo && c.strike <= hi);
}

export interface StrikeChainRow {
  strike: number;
  call: OptionContractRecord | null;
  put: OptionContractRecord | null;
}

/** Pair calls and puts by strike, sorted ascending. */
export function buildStrikeRows(contracts: OptionContractRecord[]): StrikeChainRow[] {
  const map = new Map<number, StrikeChainRow>();
  for (const c of contracts) {
    const row = map.get(c.strike) ?? { strike: c.strike, call: null, put: null };
    if (c.type === 'call') row.call = c;
    else row.put = c;
    map.set(c.strike, row);
  }
  return Array.from(map.values()).sort((a, b) => a.strike - b.strike);
}

export interface OiByStrikePoint {
  strike: number;
  callOi: number | null;
  putOi: number | null;
}

/** Build OI by strike series, preserving null for missing OI. */
export function buildOiByStrikeSeries(contracts: OptionContractRecord[]): OiByStrikePoint[] {
  const rows = buildStrikeRows(contracts);
  return rows
    .map((r) => ({
      strike: r.strike,
      callOi: r.call?.open_interest ?? null,
      putOi: r.put?.open_interest ?? null,
    }))
    .filter((p) => p.callOi !== null || p.putOi !== null);
}

export interface IvSkewPoint {
  strike: number;
  callIv: number | null;
  putIv: number | null;
  callSource: ValueSource;
  putSource: ValueSource;
}

/** Build IV skew series for a single expiration, excluding unusable quotes. */
export function buildIvSkewSeries(contracts: OptionContractRecord[]): IvSkewPoint[] {
  const rows = buildStrikeRows(contracts);
  return rows
    .map((r) => {
      const callOk = r.call && r.call.quote_usable && r.call.iv !== null && Number.isFinite(r.call.iv);
      const putOk = r.put && r.put.quote_usable && r.put.iv !== null && Number.isFinite(r.put.iv);
      return {
        strike: r.strike,
        callIv: callOk ? r.call!.iv : null,
        putIv: putOk ? r.put!.iv : null,
        callSource: callOk ? r.call!.iv_source : null,
        putSource: putOk ? r.put!.iv_source : null,
      };
    })
    .filter((p) => p.callIv !== null || p.putIv !== null);
}

export interface IvTermPoint {
  expiration_date: string;
  dte: number;
  atmIv: number;
  source: ValueSource;
}

/**
 * Build ATM IV term structure across all expirations using only usable quotes.
 * Averages call and put ATM IV when both are usable; otherwise uses whichever is available.
 */
export function buildIvTermStructureSeries(
  contracts: OptionContractRecord[],
  spot: number | null,
): IvTermPoint[] {
  if (spot === null || !Number.isFinite(spot) || spot <= 0) return [];
  const byExp = new Map<string, OptionContractRecord[]>();
  for (const c of contracts) {
    if (c.dte < 0) continue;
    const arr = byExp.get(c.expiration_date) ?? [];
    arr.push(c);
    byExp.set(c.expiration_date, arr);
  }

  const out: IvTermPoint[] = [];
  for (const [expiration_date, group] of byExp.entries()) {
    const usable = group.filter((c) => c.quote_usable && c.iv !== null && Number.isFinite(c.iv));
    if (!usable.length) continue;
    const atmStrike = findAtmStrike(usable, spot);
    if (atmStrike === null) continue;
    const atAtm = usable.filter((c) => c.strike === atmStrike);
    const atmIv = atAtm.reduce((acc, c) => acc + (c.iv as number), 0) / atAtm.length;
    const hasComputed = atAtm.some((c) => c.iv_source === 'computed');
    out.push({
      expiration_date,
      dte: group[0].dte,
      atmIv,
      source: hasComputed ? 'computed' : 'provider',
    });
  }
  return out.sort((a, b) => a.dte - b.dte);
}
