import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  fetchOptionContracts,
  fetchOptionSnapshots,
  resolveAlpacaDataOrigin,
} from "../src/server/options/client";
import { isUsableQuote } from "../src/server/options/math";
import { buildOptionChainResponse, computeTimeToExpiryYears } from "../src/server/options/service";

describe("options chain Phase 1", () => {
  it("strips /v2 suffix from ALPACA_DATA_URL without altering origin", () => {
    assert.equal(resolveAlpacaDataOrigin("https://data.alpaca.markets/v2"), "https://data.alpaca.markets");
    assert.equal(resolveAlpacaDataOrigin("https://data.alpaca.markets/v2/"), "https://data.alpaca.markets");
    assert.equal(resolveAlpacaDataOrigin("https://data.alpaca.markets"), "https://data.alpaca.markets");
    assert.equal(resolveAlpacaDataOrigin(""), "https://data.alpaca.markets");
  });

  it("validates usable quotes strictly (bid > 0 && ask >= bid)", () => {
    assert.equal(isUsableQuote(1.0, 1.2), true);
    assert.equal(isUsableQuote(1.0, 1.0), true);
    assert.equal(isUsableQuote(0, 1.2), false);
    assert.equal(isUsableQuote(-0.1, 1.2), false);
    assert.equal(isUsableQuote(1.5, 1.2), false);
    assert.equal(isUsableQuote(null, 1.2), false);
    assert.equal(isUsableQuote(1.0, null), false);
  });

  it("keeps missing OI null, detects stale volume, excludes unusable quotes, and computes fallback IV/greeks", () => {
    const now = new Date("2026-12-30T15:00:00Z"); // 10:00 ET on 2026-12-30
    const res = buildOptionChainResponse({
      symbol: "TEST",
      now,
      underlyingSpot: 100,
      snapshotPages: 1,
      contractsPages: 1,
      snapshots: {
        // Call ATM with usable quote, missing provider IV/greeks (should compute), fresh today volume, valid OI
        TEST270129C00100000: {
          latestQuote: { bp: 5.0, ap: 5.4, bs: 10, as: 12 },
          latestTrade: { p: 5.2 },
          dailyBar: { t: "2026-12-30T14:55:00Z", v: 200 },
        },
        // Put ATM with usable quote, provider IV/greeks, stale prior-session volume, MISSING OI
        TEST270129P00100000: {
          latestQuote: { bp: 4.6, ap: 5.0, bs: 8, as: 9 },
          latestTrade: { p: 4.8 },
          dailyBar: { t: "2026-12-22T05:00:00Z", v: 500 },
          impliedVolatility: 0.35,
          greeks: { delta: -0.48, gamma: 0.04, theta: -0.05, vega: 0.11 },
        },
        // Call OTM with ZERO BID (unusable quote) -> must NOT compute fallback IV/greeks, mid must be null
        TEST270129C00110000: {
          latestQuote: { bp: 0, ap: 0.5, bs: 0, as: 50 },
          dailyBar: { t: "2026-12-30T14:55:00Z", v: 100 },
        },
        // Put OTM with CROSSED QUOTE (ask < bid) -> unusable quote
        TEST270129P00090000: {
          latestQuote: { bp: 2.0, ap: 1.5, bs: 5, as: 5 },
          dailyBar: { t: "2026-12-30T14:55:00Z", v: 50 },
        },
      },
      contracts: [
        {
          symbol: "TEST270129C00100000",
          expiration_date: "2027-01-29",
          strike_price: "100",
          type: "call",
          open_interest: "1200",
          open_interest_date: "2026-12-29",
        },
        {
          symbol: "TEST270129P00100000",
          expiration_date: "2027-01-29",
          strike_price: "100",
          type: "put",
          open_interest: null,
          open_interest_date: null,
        },
        {
          symbol: "TEST270129C00110000",
          expiration_date: "2027-01-29",
          strike_price: "110",
          type: "call",
          open_interest: "300",
          open_interest_date: "2026-12-29",
        },
        {
          symbol: "TEST270129P00090000",
          expiration_date: "2027-01-29",
          strike_price: "90",
          type: "put",
          open_interest: "600",
          open_interest_date: "2026-12-29",
        },
      ],
    });

    assert.equal(res.feed, "indicative");
    assert.equal(res.delayed, true);
    assert.equal(res.trading_date_et, "2026-12-30");
    assert.equal(res.open_interest_date, "2026-12-29");
    assert.equal(res.summary.usable_quote_count, 2);
    assert.equal(res.summary.unusable_quote_count, 2);
    assert.equal(res.summary.missing_oi_count, 1);
    assert.equal(res.summary.stale_volume_count, 1);

    const bySym = new Map(res.contracts.map((c) => [c.symbol, c]));

    // Computed fallback IV & greeks on usable call
    const c100 = bySym.get("TEST270129C00100000")!;
    assert.equal(c100.quote_usable, true);
    assert.equal(c100.mid, 5.2);
    assert.equal(c100.iv_source, "computed");
    assert.ok(c100.iv !== null && c100.iv > 0);
    assert.equal(c100.greeks_source, "computed");
    assert.ok(c100.delta !== null && c100.delta > 0);
    assert.equal(c100.volume, 200);
    assert.equal(c100.volume_is_stale, false);

    // Provider IV & greeks + stale volume + missing OI on put
    const p100 = bySym.get("TEST270129P00100000")!;
    assert.equal(p100.iv_source, "provider");
    assert.equal(p100.greeks_source, "provider");
    assert.equal(p100.volume, null);
    assert.equal(p100.prior_volume, 500);
    assert.equal(p100.volume_date, "2026-12-22");
    assert.equal(p100.volume_is_stale, true);
    assert.equal(p100.open_interest, null);

    // Zero bid excluded
    const c110 = bySym.get("TEST270129C00110000")!;
    assert.equal(c110.quote_usable, false);
    assert.equal(c110.mid, null);
    assert.equal(c110.iv, null);
    assert.equal(c110.iv_source, null);
    assert.equal(c110.greeks_source, null);

    // Crossed quote excluded
    const p90 = bySym.get("TEST270129P00090000")!;
    assert.equal(p90.quote_usable, false);
    assert.equal(p90.mid, null);

    // Ratios report excluded contracts (1 stale volume excluded; 1 missing OI excluded)
    assert.equal(res.summary.put_call_volume_ratio.included_contracts, 3);
    assert.equal(res.summary.put_call_volume_ratio.excluded_contracts, 1);
    assert.equal(res.summary.put_call_oi_ratio.included_contracts, 3);
    assert.equal(res.summary.put_call_oi_ratio.excluded_contracts, 1);

    // Expected move: (5.2 + 4.8) * 0.85 = 8.5 (8.5% of $100 spot)
    const exp = res.expirations[0];
    assert.equal(exp.expected_move.method, "atm_straddle_x_0.85");
    assert.ok(exp.expected_move.value !== null);
    assert.ok(Math.abs(exp.expected_move.value - 8.5) < 1e-9);
    assert.ok(exp.expected_move.percent_of_spot !== null);
    assert.ok(Math.abs(exp.expected_move.percent_of_spot - 8.5) < 1e-9);

    // Assumptions object
    assert.equal(res.assumptions.risk_free_rate_source, "hardcoded_default");
    assert.equal(res.assumptions.dividend_yield_source, "hardcoded_default");
    assert.equal(res.assumptions.theta_unit, "per_calendar_day");
    assert.equal(res.assumptions.vega_unit, "per_1_pct_iv");
    assert.equal(res.assumptions.spot_time_aligned_with_options, false);
  });

  it("handles 0 DTE just before and after expiry for both EST and EDT without NaN/Infinity", () => {
    // EST date: 2026-12-30 -> 16:00 EST is 21:00 UTC
    const estBefore = new Date("2026-12-30T20:30:00Z"); // 30m before expiry
    const estAfter = new Date("2026-12-30T21:05:00Z");  // 5m after expiry
    assert.ok(computeTimeToExpiryYears("2026-12-30", estBefore) > 0);
    assert.equal(computeTimeToExpiryYears("2026-12-30", estAfter), 0);

    // EDT date: 2026-07-17 -> 16:00 EDT is 20:00 UTC
    const edtBefore = new Date("2026-07-17T19:30:00Z"); // 30m before expiry
    const edtAfter = new Date("2026-07-17T20:05:00Z");  // 5m after expiry
    assert.ok(computeTimeToExpiryYears("2026-07-17", edtBefore) > 0);
    assert.equal(computeTimeToExpiryYears("2026-07-17", edtAfter), 0);

    const resBefore = buildOptionChainResponse({
      symbol: "TEST",
      now: estBefore,
      underlyingSpot: 100,
      snapshotPages: 1,
      contractsPages: 1,
      snapshots: {
        TEST261230C00100000: { latestQuote: { bp: 0.4, ap: 0.5 } },
      },
      contracts: [],
    });
    const cb = resBefore.contracts[0];
    if (cb.iv !== null) assert.ok(Number.isFinite(cb.iv));
    if (cb.delta !== null) assert.ok(Number.isFinite(cb.delta));
    if (cb.gamma !== null) assert.ok(Number.isFinite(cb.gamma));
    if (cb.theta !== null) assert.ok(Number.isFinite(cb.theta));
    if (cb.vega !== null) assert.ok(Number.isFinite(cb.vega));

    const resAfter = buildOptionChainResponse({
      symbol: "TEST",
      now: edtAfter,
      underlyingSpot: 100,
      snapshotPages: 1,
      contractsPages: 1,
      snapshots: {
        TEST260717C00100000: { latestQuote: { bp: 0.4, ap: 0.5 } },
      },
      contracts: [],
    });
    const ca = resAfter.contracts[0];
    assert.equal(ca.iv, null);
    assert.equal(ca.iv_source, null);
    assert.equal(ca.delta, null);
    assert.equal(ca.greeks_source, null);
  });

  it("returns null expected_move when either ATM leg is unusable", () => {
    const now = new Date("2026-12-30T15:00:00Z");
    const res = buildOptionChainResponse({
      symbol: "TEST",
      now,
      underlyingSpot: 100,
      snapshotPages: 1,
      contractsPages: 1,
      snapshots: {
        TEST270129C00100000: { latestQuote: { bp: 5.0, ap: 5.4 } },
        TEST270129P00100000: { latestQuote: { bp: 0, ap: 5.0 } },
      },
      contracts: [],
    });
    assert.equal(res.expirations[0].expected_move.value, null);
    assert.equal(res.expirations[0].expected_move.call_mid, 5.2);
    assert.equal(res.expirations[0].expected_move.put_mid, null);
  });

  it("follows next_page_token pagination for snapshots and contracts", async () => {
    const snapCalls: string[] = [];
    const mockSnapFetch = async (input: URL | RequestInfo) => {
      const url = String(input);
      snapCalls.push(url);
      if (!url.includes("page_token=p2")) {
        return new Response(
          JSON.stringify({
            snapshots: { AAPL270129C00100000: { latestQuote: { bp: 1, ap: 2 } } },
            next_page_token: "p2",
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          snapshots: { AAPL270129P00100000: { latestQuote: { bp: 1, ap: 2 } } },
          next_page_token: null,
        }),
        { status: 200 },
      );
    };

    const snaps = await fetchOptionSnapshots("AAPL", {
      apiKey: "k",
      apiSecret: "s",
      dataOrigin: "https://data.alpaca.markets/v2",
      fetchFn: mockSnapFetch as typeof fetch,
    });
    assert.equal(snaps.pages, 2);
    assert.equal(Object.keys(snaps.snapshots).length, 2);
    assert.ok(snapCalls[0].startsWith("https://data.alpaca.markets/v1beta1/options/snapshots/AAPL?"));

    const contractCalls: string[] = [];
    const mockContractFetch = async (input: URL | RequestInfo) => {
      const url = String(input);
      contractCalls.push(url);
      if (!url.includes("page_token=c2")) {
        return new Response(
          JSON.stringify({
            option_contracts: [{ symbol: "AAPL270129C00100000", open_interest: "100" }],
            next_page_token: "c2",
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          option_contracts: [{ symbol: "AAPL270129P00100000", open_interest: "200" }],
          next_page_token: null,
        }),
        { status: 200 },
      );
    };

    const contracts = await fetchOptionContracts("AAPL", {
      apiKey: "k",
      apiSecret: "s",
      tradingOrigin: "https://paper-api.alpaca.markets",
      now: new Date("2026-12-30T15:00:00Z"),
      fetchFn: mockContractFetch as typeof fetch,
    });
    assert.equal(contracts.pages, 2);
    assert.equal(contracts.contracts.length, 2);
    assert.ok(contractCalls[0].includes("status=active"));
    assert.ok(contractCalls[0].includes("expiration_date_gte=2026-12-30"));
    assert.ok(contractCalls[0].includes("expiration_date_lte=2029-12-30"));
    assert.ok(contractCalls[0].includes("limit=10000"));
  });
});
