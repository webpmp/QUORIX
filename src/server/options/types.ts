export type OptionType = "call" | "put";
export type ValueSource = "provider" | "computed" | null;

export interface RawAlpacaOptionQuote {
  t?: string;
  bp?: number | null;
  ap?: number | null;
  bs?: number | null;
  as?: number | null;
  bx?: string;
  ax?: string;
}

export interface RawAlpacaOptionTrade {
  t?: string;
  p?: number | null;
  s?: number | null;
  x?: string;
}

export interface RawAlpacaOptionBar {
  t?: string;
  o?: number | null;
  h?: number | null;
  l?: number | null;
  c?: number | null;
  v?: number | null;
}

export interface RawAlpacaOptionGreeks {
  delta?: number | null;
  gamma?: number | null;
  theta?: number | null;
  vega?: number | null;
  rho?: number | null;
}

export interface RawAlpacaOptionSnapshot {
  latestQuote?: RawAlpacaOptionQuote;
  latestTrade?: RawAlpacaOptionTrade;
  dailyBar?: RawAlpacaOptionBar;
  prevDailyBar?: RawAlpacaOptionBar;
  impliedVolatility?: number | null;
  greeks?: RawAlpacaOptionGreeks;
}

export interface RawAlpacaOptionContract {
  symbol: string;
  expiration_date?: string | null;
  strike_price?: string | number | null;
  type?: string | null;
  open_interest?: string | number | null;
  open_interest_date?: string | null;
  status?: string | null;
  tradable?: boolean;
}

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
  method: "atm_straddle_x_0.85";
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
  risk_free_rate_source: "hardcoded_default";
  dividend_yield_source: "hardcoded_default";
  theta_unit: "per_calendar_day";
  vega_unit: "per_1_pct_iv";
  expiry_time_convention: "16:00_ET";
  expiry_time_note: string;
  spot_time_aligned_with_options: boolean;
  spot_alignment_note: string;
}

export interface OptionChainResponse {
  symbol: string;
  feed: "indicative";
  delayed: true;
  as_of: string;
  trading_date_et: string;
  underlying_spot: number | null;
  underlying_spot_as_of: string | null;
  underlying_spot_source: "alpaca_iex_latest_trade" | null;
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
