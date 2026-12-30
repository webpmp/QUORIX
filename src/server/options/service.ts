import fs from "node:fs";
import path from "node:path";
import {
  fetchOptionContracts,
  fetchOptionSnapshots,
  fetchUnderlyingSpot,
  getEasternDateString,
  type AlpacaOptionsFetchDeps,
} from "./client";
import { bsmGreeks, isUsableQuote, solveImpliedVolatility } from "./math";
import { evaluateUnusualOption, UNUSUAL_OPTIONS_CONFIG } from "../../utils/optionsPayoff";
import type {
  ExpectedMoveSummary,
  ExpirationSummary,
  OptionChainResponse,
  OptionContractRecord,
  OptionType,
  RatioSummary,
  RawAlpacaOptionContract,
  RawAlpacaOptionSnapshot,
  ValueSource,
} from "./types";

const DEFAULT_RISK_FREE_RATE = 0.04;
const DEFAULT_DIVIDEND_YIELD = 0.0;

const SNAPSHOT_CACHE_TTL_MS = 60_000;
const CONTRACTS_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

const snapshotCache = new Map<
  string,
  { ts: number; data: Record<string, RawAlpacaOptionSnapshot>; pages: number; spot: number | null; spotAsOf: string | null; spotSource: "alpaca_iex_latest_trade" | null }
>();
const contractsCache = new Map<string, { ts: number; dateEt: string; data: RawAlpacaOptionContract[]; pages: number }>();

function toFiniteNumberOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function parseOccSymbol(symbol: string, todayEt: string): { expiration_date: string; dte: number; type: OptionType; strike: number } | null {
  const m = symbol.match(/^([A-Z.]+)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/);
  if (!m) return null;
  const expiration_date = `20${m[2]}-${m[3]}-${m[4]}`;
  const expMs = Date.parse(`${expiration_date}T00:00:00Z`);
  const todayMs = Date.parse(`${todayEt}T00:00:00Z`);
  const dte = Math.round((expMs - todayMs) / 86_400_000);
  const type: OptionType = m[5] === "C" ? "call" : "put";
  const strike = parseInt(m[6], 10) / 1000;
  return { expiration_date, dte, type, strike };
}

function computeRatio(
  contracts: OptionContractRecord[],
  picker: (c: OptionContractRecord) => number | null,
): RatioSummary {
  let putSum = 0;
  let callSum = 0;
  let included = 0;
  let excluded = 0;

  for (const c of contracts) {
    const val = picker(c);
    if (val === null) {
      excluded++;
      continue;
    }
    included++;
    if (c.type === "put") putSum += val;
    else callSum += val;
  }

  return {
    value: included > 0 && callSum > 0 ? putSum / callSum : null,
    numerator: included > 0 ? putSum : null,
    denominator: included > 0 ? callSum : null,
    included_contracts: included,
    excluded_contracts: excluded,
  };
}

/**
 * Convert a calendar date (`YYYY-MM-DD`) and `16:00` wall-clock time in
 * `America/New_York` into a UTC epoch millisecond timestamp, respecting EST/EDT.
 * Known limitations: does not adjust for early-close days (13:00 ET) or
 * late-closing ETF options (16:15 ET).
 */
export function getExpirationCloseUtcMs(expirationDate: string): number {
  const probeUtc = new Date(`${expirationDate}T16:00:00Z`);
  if (!Number.isFinite(probeUtc.getTime())) return NaN;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "shortOffset",
  }).formatToParts(probeUtc);
  const tzPart = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT-5";
  const m = tzPart.match(/GMT([+-]\d{1,2})(?::(\d{2}))?/);
  const offsetHours = m ? parseInt(m[1], 10) : -5;
  const offsetMins = m && m[2] ? parseInt(m[2], 10) : 0;
  const sign = offsetHours < 0 ? -1 : 1;
  const totalOffsetMs = (offsetHours * 60 + sign * offsetMins) * 60_000;
  return probeUtc.getTime() - totalOffsetMs;
}

/**
 * Compute time to expiry in years using 16:00 America/New_York as expiration close.
 * Returns 0 at or after expiry so callers return null rather than NaN/Infinity/extreme values.
 * Known limitations: assumes standard 16:00 ET equity close (excludes early-close days
 * and late-closing ETF options such as 16:15 ET).
 */
export function computeTimeToExpiryYears(expirationDate: string, now: Date): number {
  const expiryMs = getExpirationCloseUtcMs(expirationDate);
  if (!Number.isFinite(expiryMs)) return 0;
  const remainingMs = expiryMs - now.getTime();
  if (remainingMs <= 0) return 0;
  return remainingMs / (365 * 86_400_000);
}

function computeExpectedMove(contracts: OptionContractRecord[], spot: number | null): ExpectedMoveSummary {
  const empty: ExpectedMoveSummary = {
    value: null,
    percent_of_spot: null,
    atm_strike: null,
    call_mid: null,
    put_mid: null,
    method: "atm_straddle_x_0.85",
  };
  if (spot === null || spot <= 0 || contracts.length === 0) return empty;

  const byStrike = new Map<number, { call?: OptionContractRecord; put?: OptionContractRecord }>();
  for (const c of contracts) {
    const entry = byStrike.get(c.strike) ?? {};
    if (c.type === "call") entry.call = c;
    else entry.put = c;
    byStrike.set(c.strike, entry);
  }

  let bestStrike: number | null = null;
  let bestDist = Infinity;
  for (const strike of byStrike.keys()) {
    const dist = Math.abs(strike - spot);
    if (dist < bestDist) {
      bestDist = dist;
      bestStrike = strike;
    }
  }
  if (bestStrike === null) return empty;

  const pair = byStrike.get(bestStrike)!;
  const callMid = pair.call && pair.call.quote_usable ? pair.call.mid : null;
  const putMid = pair.put && pair.put.quote_usable ? pair.put.mid : null;

  if (callMid === null || putMid === null) {
    return {
      ...empty,
      atm_strike: bestStrike,
      call_mid: callMid,
      put_mid: putMid,
    };
  }

  const value = (callMid + putMid) * 0.85;
  return {
    value,
    percent_of_spot: spot > 0 ? (value / spot) * 100 : null,
    atm_strike: bestStrike,
    call_mid: callMid,
    put_mid: putMid,
    method: "atm_straddle_x_0.85",
  };
}

export interface BuildOptionChainInput {
  symbol: string;
  snapshots: Record<string, RawAlpacaOptionSnapshot>;
  contracts: RawAlpacaOptionContract[];
  underlyingSpot: number | null;
  underlyingSpotAsOf?: string | null;
  underlyingSpotSource?: "alpaca_iex_latest_trade" | null;
  snapshotPages: number;
  contractsPages: number;
  now?: Date;
  riskFreeRate?: number;
  dividendYield?: number;
}

/** Pure builder used by both the live service and fixture-based unit tests. */
export function buildOptionChainResponse(input: BuildOptionChainInput): OptionChainResponse {
  const now = input.now ?? new Date();
  const tradingDateEt = getEasternDateString(now);
  const riskFreeRate = input.riskFreeRate ?? DEFAULT_RISK_FREE_RATE;
  const dividendYield = input.dividendYield ?? DEFAULT_DIVIDEND_YIELD;
  const spot = input.underlyingSpot;

  const contractMap = new Map<string, RawAlpacaOptionContract>();
  for (const c of input.contracts) {
    if (c.symbol) contractMap.set(c.symbol, c);
  }

  const records: OptionContractRecord[] = [];
  let oiDateHeader: string | null = null;
  let usableCount = 0;
  let unusableCount = 0;
  let missingOiCount = 0;
  let staleVolumeCount = 0;

  for (const [symbol, snap] of Object.entries(input.snapshots)) {
    const meta = contractMap.get(symbol);
    const parsed = parseOccSymbol(symbol, tradingDateEt);

    const expiration_date = meta?.expiration_date ?? parsed?.expiration_date;
    const strike = toFiniteNumberOrNull(meta?.strike_price) ?? parsed?.strike ?? null;
    const type: OptionType | null =
      meta?.type === "call" || meta?.type === "put" ? meta.type : (parsed?.type ?? null);

    if (!expiration_date || strike === null || !type) continue;

    const expMs = Date.parse(`${expiration_date}T00:00:00Z`);
    const todayMs = Date.parse(`${tradingDateEt}T00:00:00Z`);
    const dte = Math.round((expMs - todayMs) / 86_400_000);
    const timeYears = computeTimeToExpiryYears(expiration_date, now);

    const bid = toFiniteNumberOrNull(snap.latestQuote?.bp);
    const ask = toFiniteNumberOrNull(snap.latestQuote?.ap);
    const bid_size = toFiniteNumberOrNull(snap.latestQuote?.bs);
    const ask_size = toFiniteNumberOrNull(snap.latestQuote?.as);
    const quote_usable = isUsableQuote(bid, ask);
    const mid = quote_usable && bid !== null && ask !== null ? 0.5 * (bid + ask) : null;

    if (quote_usable) usableCount++;
    else unusableCount++;

    const last = toFiniteNumberOrNull(snap.latestTrade?.p);
    const rawVolume = toFiniteNumberOrNull(snap.dailyBar?.v);
    const volume_date = snap.dailyBar?.t ? getEasternDateString(new Date(snap.dailyBar.t)) : null;
    const volume_is_stale = volume_date !== null && volume_date !== tradingDateEt;
    if (volume_is_stale) staleVolumeCount++;

    const volume = rawVolume !== null && !volume_is_stale ? rawVolume : null;
    const prior_volume = rawVolume !== null && volume_is_stale ? rawVolume : null;

    const open_interest = toFiniteNumberOrNull(meta?.open_interest);
    const open_interest_date = meta?.open_interest_date ?? null;
    if (open_interest === null) missingOiCount++;
    if (!oiDateHeader && open_interest_date) oiDateHeader = open_interest_date;

    const providerIv = toFiniteNumberOrNull(snap.impliedVolatility);
    let iv: number | null = providerIv;
    let iv_source: ValueSource = providerIv !== null ? "provider" : null;

    if (iv === null && quote_usable && mid !== null && spot !== null && timeYears > 0) {
      const computedIv = solveImpliedVolatility(type, spot, strike, timeYears, riskFreeRate, dividendYield, mid);
      if (computedIv !== null) {
        iv = computedIv;
        iv_source = "computed";
      }
    }

    const pDelta = toFiniteNumberOrNull(snap.greeks?.delta);
    const pGamma = toFiniteNumberOrNull(snap.greeks?.gamma);
    const pTheta = toFiniteNumberOrNull(snap.greeks?.theta);
    const pVega = toFiniteNumberOrNull(snap.greeks?.vega);
    const hasProviderGreeks = pDelta !== null && pGamma !== null && pTheta !== null && pVega !== null;

    let delta: number | null = pDelta;
    let gamma: number | null = pGamma;
    let theta: number | null = pTheta;
    let vega: number | null = pVega;
    let greeks_source: ValueSource = hasProviderGreeks ? "provider" : null;

    if (!hasProviderGreeks && quote_usable && iv !== null && spot !== null && timeYears > 0) {
      const cg = bsmGreeks(type, spot, strike, timeYears, riskFreeRate, dividendYield, iv);
      if (cg) {
        delta = cg.delta;
        gamma = cg.gamma;
        theta = cg.theta;
        vega = cg.vega;
        greeks_source = "computed";
      }
    }

    records.push({
      symbol,
      expiration_date,
      dte,
      type,
      strike,
      bid,
      ask,
      bid_size,
      ask_size,
      mid,
      quote_usable,
      last,
      volume,
      volume_date,
      volume_is_stale,
      prior_volume,
      open_interest,
      open_interest_date,
      iv,
      iv_source,
      delta,
      gamma,
      theta,
      vega,
      greeks_source,
    });
  }

  records.sort((a, b) => {
    if (a.expiration_date !== b.expiration_date) return a.expiration_date.localeCompare(b.expiration_date);
    if (a.strike !== b.strike) return a.strike - b.strike;
    return a.type.localeCompare(b.type);
  });

  const byExp = new Map<string, OptionContractRecord[]>();
  for (const r of records) {
    const arr = byExp.get(r.expiration_date) ?? [];
    arr.push(r);
    byExp.set(r.expiration_date, arr);
  }

  const expirations: ExpirationSummary[] = Array.from(byExp.entries()).map(([expiration_date, group]) => ({
    expiration_date,
    dte: group[0].dte,
    contract_count: group.length,
    usable_quote_count: group.filter((c) => c.quote_usable).length,
    expected_move: computeExpectedMove(group, spot),
    put_call_volume_ratio: computeRatio(group, (c) => c.volume),
    put_call_oi_ratio: computeRatio(group, (c) => c.open_interest),
  }));

  return {
    symbol: input.symbol,
    feed: "indicative",
    delayed: true,
    as_of: now.toISOString(),
    trading_date_et: tradingDateEt,
    underlying_spot: spot,
    underlying_spot_as_of: input.underlyingSpotAsOf ?? null,
    underlying_spot_source: input.underlyingSpotSource ?? null,
    risk_free_rate: riskFreeRate,
    dividend_yield: dividendYield,
    assumptions: {
      risk_free_rate_source: "hardcoded_default",
      dividend_yield_source: "hardcoded_default",
      theta_unit: "per_calendar_day",
      vega_unit: "per_1_pct_iv",
      expiry_time_convention: "16:00_ET",
      expiry_time_note: "Assumes standard 16:00 America/New_York close (EST/EDT aware); does not adjust for early-close days or late-closing ETF options (e.g. 16:15 ET).",
      spot_time_aligned_with_options: false,
      spot_alignment_note: "Underlying spot is a real-time IEX latest trade while indicative option trades are 15-min delayed.",
    },
    open_interest_date: oiDateHeader,
    contract_count: records.length,
    snapshot_pages: input.snapshotPages,
    contracts_pages: input.contractsPages,
    summary: {
      usable_quote_count: usableCount,
      unusable_quote_count: unusableCount,
      missing_oi_count: missingOiCount,
      stale_volume_count: staleVolumeCount,
      put_call_volume_ratio: computeRatio(records, (c) => c.volume),
      put_call_oi_ratio: computeRatio(records, (c) => c.open_interest),
    },
    expirations,
    contracts: records,
  };
}

export async function getOptionChain(
  rawSymbol: string,
  deps: AlpacaOptionsFetchDeps = {},
): Promise<OptionChainResponse> {
  const symbol = rawSymbol.trim().toUpperCase();
  const now = deps.now ?? new Date();
  const nowMs = now.getTime();
  const todayEt = getEasternDateString(now);

  let snapEntry = snapshotCache.get(symbol);
  if (!snapEntry || nowMs - snapEntry.ts > SNAPSHOT_CACHE_TTL_MS) {
    const [snaps, spotRes] = await Promise.all([
      fetchOptionSnapshots(symbol, deps),
      fetchUnderlyingSpot(symbol, deps),
    ]);
    snapEntry = {
      ts: nowMs,
      data: snaps.snapshots,
      pages: snaps.pages,
      spot: spotRes.price,
      spotAsOf: spotRes.as_of,
      spotSource: spotRes.source,
    };
    snapshotCache.set(symbol, snapEntry);
  }

  let contractEntry = contractsCache.get(symbol);
  if (!contractEntry || contractEntry.dateEt !== todayEt || nowMs - contractEntry.ts > CONTRACTS_CACHE_TTL_MS) {
    const c = await fetchOptionContracts(symbol, deps);
    contractEntry = { ts: nowMs, dateEt: todayEt, data: c.contracts, pages: c.pages };
    contractsCache.set(symbol, contractEntry);
  }

  return buildOptionChainResponse({
    symbol,
    snapshots: snapEntry.data,
    contracts: contractEntry.data,
    underlyingSpot: snapEntry.spot,
    underlyingSpotAsOf: snapEntry.spotAsOf,
    underlyingSpotSource: snapEntry.spotSource,
    snapshotPages: snapEntry.pages,
    contractsPages: contractEntry.pages,
    now,
  });
}

export interface UnusualOptionRow {
  underlying: string;
  symbol: string;
  expiration_date: string;
  dte: number;
  strike: number;
  type: OptionType;
  volume: number;
  open_interest: number;
  open_interest_date: string | null;
  vol_oi_ratio: number | null;
  display_vol_oi: string;
  is_new: boolean;
  mid: number | null;
  iv: number | null;
}

export interface UnusualOptionsScanResponse {
  as_of: string;
  feed: "indicative";
  delayed: true;
  include_0dte: boolean;
  thresholds: typeof UNUSUAL_OPTIONS_CONFIG;
  open_interest_date: string | null;
  scanning?: boolean;
  scanned_symbols: number;
  total_symbols?: number;
  failed_symbols: string[];
  new_rows: UnusualOptionRow[];
  ratio_rows: UnusualOptionRow[];
}

const UNUSUAL_MAX_DTE = 60;
const UNUSUAL_CACHE_FILE = path.resolve(process.cwd(), "data/unusual-options-cache.json");
const lastUnusualScanCache = new Map<string, UnusualOptionsScanResponse>();
let activeUnusualScan: Promise<UnusualOptionsScanResponse> | null = null;
let activeScanProgress: UnusualOptionsScanResponse | null = null;

function loadUnusualScanCacheFromDisk(): void {
  try {
    if (!fs.existsSync(UNUSUAL_CACHE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(UNUSUAL_CACHE_FILE, "utf8")) as Record<string, UnusualOptionsScanResponse>;
    for (const [k, v] of Object.entries(raw || {})) {
      if (v && Array.isArray(v.new_rows) && Array.isArray(v.ratio_rows)) {
        lastUnusualScanCache.set(k, { ...v, scanning: false });
      }
    }
  } catch {
    // ignore corrupt cache
  }
}

function saveUnusualScanCacheToDisk(): void {
  try {
    fs.mkdirSync(path.dirname(UNUSUAL_CACHE_FILE), { recursive: true });
    const obj: Record<string, UnusualOptionsScanResponse> = {};
    for (const [k, v] of lastUnusualScanCache.entries()) {
      obj[k] = { ...v, scanning: false };
    }
    fs.writeFileSync(UNUSUAL_CACHE_FILE, JSON.stringify(obj), "utf8");
  } catch {
    // ignore disk write errors
  }
}

loadUnusualScanCacheFromDisk();

export async function scanUnusualOptions(
  rawSymbols: string[],
  include0dte = false,
  deps: AlpacaOptionsFetchDeps = {},
): Promise<UnusualOptionsScanResponse> {
  const symbols = Array.from(
    new Set(rawSymbols.map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z0-9.\-_]{1,16}$/.test(s))),
  );
  const cacheKey = `${include0dte ? "1" : "0"}:${symbols.join(",")}`;
  const isCustomTest = Boolean(deps.fetchFn);

  // For live requests, return the cached scan immediately if one exists and trigger at most one background refresh.
  if (!isCustomTest) {
    const startBackground = () => {
      if (activeUnusualScan) return;
      activeScanProgress = {
        as_of: new Date().toISOString(),
        feed: "indicative",
        delayed: true,
        include_0dte: include0dte,
        thresholds: UNUSUAL_OPTIONS_CONFIG,
        open_interest_date: null,
        scanning: true,
        scanned_symbols: 0,
        total_symbols: symbols.length,
        failed_symbols: [],
        new_rows: [],
        ratio_rows: [],
      };
      activeUnusualScan = runUnusualOptionsScan(symbols, include0dte, deps, (partial) => {
        activeScanProgress = partial;
      })
        .then((fresh) => {
          const done = { ...fresh, scanning: false, total_symbols: symbols.length };
          lastUnusualScanCache.set(cacheKey, done);
          saveUnusualScanCacheToDisk();
          return done;
        })
        .finally(() => {
          activeUnusualScan = null;
          activeScanProgress = null;
        });
    };

    const cached = lastUnusualScanCache.get(cacheKey);
    if (cached) {
      startBackground();
      return { ...cached, scanning: Boolean(activeUnusualScan) };
    }
    if (!activeUnusualScan) {
      startBackground();
    }
    if (activeScanProgress) {
      return { ...activeScanProgress };
    }
    return activeUnusualScan!;
  }

  return runUnusualOptionsScan(symbols, include0dte, deps);
}

async function runUnusualOptionsScan(
  symbols: string[],
  include0dte: boolean,
  deps: AlpacaOptionsFetchDeps,
  onProgress?: (partial: UnusualOptionsScanResponse) => void,
): Promise<UnusualOptionsScanResponse> {
  const now = deps.now ?? new Date();
  const newRows: UnusualOptionRow[] = [];
  const ratioRows: UnusualOptionRow[] = [];
  const failedSymbols: string[] = [];
  let oiDateSample: string | null = null;
  let scanned = 0;

  for (const sym of symbols) {
    try {
      const chain = await getOptionChain(sym, deps);
      if (!oiDateSample && chain.open_interest_date) {
        oiDateSample = chain.open_interest_date;
      }
      for (const c of chain.contracts) {
        if (c.dte > UNUSUAL_MAX_DTE) continue;
        if (!include0dte && c.dte <= 0) continue;
        const flag = evaluateUnusualOption(c.volume, c.open_interest);
        if (!flag.flagged) continue;
        const row: UnusualOptionRow = {
          underlying: sym,
          symbol: c.symbol,
          expiration_date: c.expiration_date,
          dte: c.dte,
          strike: c.strike,
          type: c.type,
          volume: c.volume as number,
          open_interest: c.open_interest as number,
          open_interest_date: c.open_interest_date,
          vol_oi_ratio: flag.ratio,
          display_vol_oi: flag.displayVolOi,
          is_new: flag.isNew,
          mid: c.quote_usable ? c.mid : null,
          iv: c.iv,
        };
        if (flag.isNew) newRows.push(row);
        else ratioRows.push(row);
      }
    } catch {
      failedSymbols.push(sym);
    }
    scanned++;
    if (onProgress) {
      onProgress({
        as_of: now.toISOString(),
        feed: "indicative",
        delayed: true,
        include_0dte: include0dte,
        thresholds: UNUSUAL_OPTIONS_CONFIG,
        open_interest_date: oiDateSample,
        scanning: true,
        scanned_symbols: scanned,
        total_symbols: symbols.length,
        failed_symbols: [...failedSymbols],
        new_rows: [...newRows].sort((a, b) => b.volume - a.volume),
        ratio_rows: [...ratioRows].sort((a, b) => (b.vol_oi_ratio ?? 0) - (a.vol_oi_ratio ?? 0)),
      });
    }
  }

  newRows.sort((a, b) => b.volume - a.volume);
  ratioRows.sort((a, b) => (b.vol_oi_ratio ?? 0) - (a.vol_oi_ratio ?? 0));

  return {
    as_of: now.toISOString(),
    feed: "indicative",
    delayed: true,
    include_0dte: include0dte,
    thresholds: UNUSUAL_OPTIONS_CONFIG,
    open_interest_date: oiDateSample,
    scanning: false,
    scanned_symbols: symbols.length,
    total_symbols: symbols.length,
    failed_symbols: failedSymbols,
    new_rows: newRows,
    ratio_rows: ratioRows,
  };
}
