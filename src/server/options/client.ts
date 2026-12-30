import { getAlpacaConfig } from "../alpacaService";
import type { RawAlpacaOptionContract, RawAlpacaOptionSnapshot } from "./types";

export const DEFAULT_ALPACA_DATA_ORIGIN = "https://data.alpaca.markets";
export const DEFAULT_ALPACA_TRADING_ORIGIN = "https://paper-api.alpaca.markets";

/**
 * Strip any path suffix (such as `/v2`) from ALPACA_DATA_URL so `/v1beta1/...`
 * options endpoints resolve cleanly without changing existing callers.
 */
export function resolveAlpacaDataOrigin(dataUrl?: string | null): string {
  const raw = (dataUrl ?? "").trim();
  if (!raw) return DEFAULT_ALPACA_DATA_ORIGIN;
  try {
    return new URL(raw).origin;
  } catch {
    return raw.replace(/\/+$/, "").replace(/\/v\d+$/, "") || DEFAULT_ALPACA_DATA_ORIGIN;
  }
}

/** Return YYYY-MM-DD in America/New_York timezone. */
export function getEasternDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Add calendar years to a YYYY-MM-DD string. */
export function addYearsToDateString(dateStr: string, years: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return `${y + years}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export interface AlpacaOptionsFetchDeps {
  apiKey?: string;
  apiSecret?: string;
  dataOrigin?: string;
  tradingOrigin?: string;
  fetchFn?: typeof fetch;
  now?: Date;
  maxPages?: number;
}

function getAuth(deps: AlpacaOptionsFetchDeps): { headers: Record<string, string>; dataOrigin: string; tradingOrigin: string } {
  const cfg = getAlpacaConfig();
  const apiKey = deps.apiKey ?? cfg.apiKey;
  const apiSecret = deps.apiSecret ?? cfg.apiSecret;
  if (!apiKey || !apiSecret) {
    throw new Error("Alpaca API credentials not configured (ALPACA_API_KEY or ALPACA_API_SECRET missing).");
  }
  const dataOrigin = resolveAlpacaDataOrigin(deps.dataOrigin ?? process.env.ALPACA_DATA_URL ?? cfg.dataUrl);
  const tradingOrigin = (deps.tradingOrigin ?? process.env.ALPACA_TRADING_URL ?? DEFAULT_ALPACA_TRADING_ORIGIN).replace(/\/+$/, "");
  return {
    headers: {
      "APCA-API-KEY-ID": apiKey,
      "APCA-API-SECRET-KEY": apiSecret,
    },
    dataOrigin,
    tradingOrigin,
  };
}

export async function fetchOptionSnapshots(
  symbol: string,
  deps: AlpacaOptionsFetchDeps = {},
): Promise<{ snapshots: Record<string, RawAlpacaOptionSnapshot>; pages: number }> {
  const { headers, dataOrigin } = getAuth(deps);
  const fetchFn = deps.fetchFn ?? fetch;
  const maxPages = deps.maxPages ?? 25;

  const merged: Record<string, RawAlpacaOptionSnapshot> = {};
  let pageToken: string | null = null;
  let pages = 0;

  while (pages < maxPages) {
    const qs = new URLSearchParams({ feed: "indicative", limit: "1000" });
    if (pageToken) qs.set("page_token", pageToken);

    const url = `${dataOrigin}/v1beta1/options/snapshots/${encodeURIComponent(symbol)}?${qs}`;
    const res = await fetchFn(url, { headers });
    pages++;
    if (!res.ok) {
      throw new Error(`Alpaca options snapshots HTTP ${res.status} for ${symbol}`);
    }
    const body = (await res.json()) as {
      snapshots?: Record<string, RawAlpacaOptionSnapshot>;
      next_page_token?: string | null;
    };
    if (body.snapshots) {
      Object.assign(merged, body.snapshots);
    }
    pageToken = body.next_page_token || null;
    if (!pageToken) break;
  }

  return { snapshots: merged, pages };
}

export async function fetchOptionContracts(
  symbol: string,
  deps: AlpacaOptionsFetchDeps = {},
): Promise<{ contracts: RawAlpacaOptionContract[]; pages: number }> {
  const { headers, tradingOrigin } = getAuth(deps);
  const fetchFn = deps.fetchFn ?? fetch;
  const maxPages = deps.maxPages ?? 25;

  const today = getEasternDateString(deps.now ?? new Date());
  const threeYearsOut = addYearsToDateString(today, 3);

  const contracts: RawAlpacaOptionContract[] = [];
  let pageToken: string | null = null;
  let pages = 0;

  while (pages < maxPages) {
    const qs = new URLSearchParams({
      underlying_symbols: symbol,
      status: "active",
      expiration_date_gte: today,
      expiration_date_lte: threeYearsOut,
      limit: "10000",
    });
    if (pageToken) qs.set("page_token", pageToken);

    const url = `${tradingOrigin}/v2/options/contracts?${qs}`;
    const res = await fetchFn(url, { headers });
    pages++;
    if (!res.ok) {
      throw new Error(`Alpaca options contracts HTTP ${res.status} for ${symbol}`);
    }
    const body = (await res.json()) as {
      option_contracts?: RawAlpacaOptionContract[];
      next_page_token?: string | null;
    };
    if (Array.isArray(body.option_contracts)) {
      contracts.push(...body.option_contracts);
    }
    pageToken = body.next_page_token || null;
    if (!pageToken) break;
  }

  return { contracts, pages };
}

export interface UnderlyingSpotResult {
  price: number | null;
  as_of: string | null;
  source: "alpaca_iex_latest_trade" | null;
}

export async function fetchUnderlyingSpot(
  symbol: string,
  deps: AlpacaOptionsFetchDeps = {},
): Promise<UnderlyingSpotResult> {
  const { headers, dataOrigin } = getAuth(deps);
  const fetchFn = deps.fetchFn ?? fetch;
  const url = `${dataOrigin}/v2/stocks/${encodeURIComponent(symbol)}/trades/latest?feed=iex`;
  const res = await fetchFn(url, { headers });
  if (!res.ok) return { price: null, as_of: null, source: null };
  const body = (await res.json()) as { trade?: { p?: number; t?: string } };
  const p = body.trade?.p;
  if (typeof p === "number" && Number.isFinite(p) && p > 0) {
    return {
      price: p,
      as_of: typeof body.trade?.t === "string" ? body.trade.t : null,
      source: "alpaca_iex_latest_trade",
    };
  }
  return { price: null, as_of: null, source: null };
}
