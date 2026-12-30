# Options Data API Research Spike

**Branch:** `feature/options-chain`  
**Initial Spike (After-Hours):** 2026-12-29 22:24 PT (2026-12-30 01:24 ET) — market **CLOSED**  
**Follow-Up Test (Market Hours):** 2026-12-30 06:44 PT (2026-12-30 09:44 ET) — market **OPEN**

> **Scope note:** Research only. No application code, UI, routes, or dependencies were modified. API keys were read from `.env` only and never printed, logged, or committed. Temporary probe scripts were created outside the repo and deleted after testing.

---

## 1. Provider Comparison Table

| Dimension | Alpaca (Market Data + Trading API) | Alpha Vantage | 3SPREAD | Yahoo Finance (unofficial v7) |
|---|---|---|---|---|
| **Official Options Endpoints** | `GET /v1beta1/options/snapshots/{underlying}`<br>`GET /v1beta1/options/snapshots` (up to 100 symbols)<br>`GET /v2/options/contracts` (paper/live trading API, for OI) | `REALTIME_OPTIONS`<br>`HISTORICAL_OPTIONS` | **None** (SEC filings API only) | `GET query1.finance.yahoo.com/v7/finance/options/{symbol}` (unofficial) |
| **Access on Current Plan** | `feed=indicative`: **200 OK**<br>`feed=opra`: **403 Forbidden** (`OPRA agreement is not signed`)<br>`/v2/options/contracts`: **200 OK** | **Blocked / Premium only** (live response returns artificial sample schema for `REALTIME_OPTIONS` and premium notice for `HISTORICAL_OPTIONS`) | **404 Route Not Found** | **429 Too Many Requests** (rate-limited/blocked on live call) |
| **Bid / Ask** | Yes (`latestQuote.bp`, `ap`) | Premium only (UNVERIFIED live) | No | Yes (in schema; UNVERIFIED live due to 429) |
| **Last Price** | Yes (`latestTrade.p`) | Premium only | No | Yes (in schema; UNVERIFIED live) |
| **Daily Volume** | Yes (`dailyBar.v`) | Premium only | No | Yes (in schema; UNVERIFIED live) |
| **Open Interest (+ Date)** | **Not in snapshots (100% missing).** Available on `/v2/options/contracts` (`open_interest`, `open_interest_date`) — **100% contract match** with proper filters | Premium only | No | `openInterest` in schema (no date; UNVERIFIED live) |
| **IV & Greeks** | Yes (`impliedVolatility`, `greeks.{delta,gamma,theta,vega}`) | Premium only (`require_greeks=true`) | No | `impliedVolatility` only; **no Greeks** |
| **Data Quality / Delay** | `indicative`: **modified/randomized quotes**, trades **15-min delayed** (free tier).<br>`opra`: real-time consolidated (requires paid tier + OPRA agreement) | Real-time / EOD on paid tiers | N/A | ~15-min delayed, unsupported |
| **Rate Limits** | **200 req/min** observed via `x-ratelimit-limit` on Basic/free tier (up to 10k rpm on paid) | Free: **25 req/day**, 5 req/min (live test also saw 1 req/sec throttle). Paid: 75–1,200 rpm | 600 rpm / 10k/day (SEC data only) | Undocumented; aggressive `429` / `403` / `999` blocking |
| **Pagination & Requests per Full Chain** | Snapshots (`limit=1000`): `AAPL` **4 reqs** (3,546), `PLAY` **1 req** (272), `SONO` **1 req** (118).<br>Contracts (`limit=10000`): **1 req** each for `AAPL`, `PLAY`, `SONO` | 1 req/chain (premium; UNVERIFIED) | N/A | 1 req per expiration (1 call to list expirations + N-1 calls for full chain) |
| **History (Prices & IV)** | Historical bars/trades via Alpaca options API (UNVERIFIED live on free plan) | 15+ years via `HISTORICAL_OPTIONS` (premium only) | None | None for historical options chains |
| **ToS / Reliability Risk** | Official API, stable, well-documented. Free `indicative` feed is **not** for live trading/execution | Official API, requires paid plan ($49.99+/mo; live message mentions 600/1200 rpm tiers for realtime) | Official API, no options support | **High risk:** Yahoo ToS prohibits automated scraping & commercial redistribution; no SLA; frequent breakage/429s |

> **Configuration gotcha discovered:** `ALPACA_DATA_URL` in `.env` includes a `/v2` path suffix (`.../v2`). Calling `${ALPACA_DATA_URL}/v1beta1/options/snapshots/...` returns **404**. The implementation must use the origin (`https://data.alpaca.markets`) or strip `/v2` before appending `/v1beta1/...`.

---

## 2. Live Test Results — Regular Market Hours (2026-12-30 09:44 ET)

### 2.1 Open Interest Coverage (`/v2/options/contracts`)
Parameters: `status=active`, `expiration_date_gte=2026-12-30`, `expiration_date_lte=2029-12-30`, `limit=10000`, following `page_token`.

| Symbol | Spot | Contracts (Pages) | Snapshots (Pages) | Coverage vs Snapshots | Missing `open_interest` | Matched & Have OI |
|---|---:|---:|---:|---:|---:|---:|
| **`AAPL`** | `$342.80` | 3,546 (1 page) | 3,546 (4 pages) | **100.0%** (3,546/3,546) | 24.0% (852/3,546) | 76.0% (2,694/3,546) |
| **`PLAY`** | `$10.135` | 272 (1 page) | 272 (1 page) | **100.0%** (272/272) | 28.3% (77/272) | 71.7% (195/272) |
| **`SONO`** | `$20.05` | 118 (1 page) | 118 (1 page) | **100.0%** (118/118) | 47.5% (56/118) | 52.5% (62/118) |

Adding `status=active`, `expiration_date_gte=today`, `expiration_date_lte=+3y`, and `limit=10000` resolved the earlier partial-list gap completely (previously 242/3,510 for `AAPL` and 0 for `PLAY` without those filters).

### 2.2 Usable Quotes & Near-Money / Near-Term Breakdown

Usable quote defined as: `bid > 0 && ask >= bid`.  
Buckets: **NEAR** = `|strike - spot| / spot <= 10%` AND `0 <= DTE <= 60`; **OTHER** = everything else.

| Symbol | Bucket | Count | Usable Quote | Unusable Quote | Missing IV / Greeks | Missing Last | Missing Vol (`dailyBar.v`) |
|---|---|---:|---:|---:|---:|---:|---:|
| **`AAPL`** | ALL | 3,546 | 83.4% (2,956) | 16.6% (590) | 33.6% (1,193) | 14.7% (521) | 14.7% (521) |
| **`AAPL`** | **NEAR** | 528 | **88.8%** (469) | **11.2%** (59) | **23.3%** (123) | 12.5% (66) | 12.5% (66) |
| **`AAPL`** | OTHER | 3,018 | 82.4% (2,487) | 17.6% (531) | 35.5% (1,070) | 15.1% (455) | 15.1% (455) |
| **`PLAY`** | ALL | 272 | 84.2% (229) | 15.8% (43) | 39.3% (107) | 17.6% (48) | 18.0% (49) |
| **`PLAY`** | **NEAR** | 8 | **100.0%** (8) | **0.0%** (0) | **0.0%** (0) | 0.0% (0) | 0.0% (0) |
| **`PLAY`** | OTHER | 264 | 83.7% (221) | 16.3% (43) | 40.5% (107) | 18.2% (48) | 18.6% (49) |
| **`SONO`** | ALL | 118 | 70.3% (83) | 29.7% (35) | 49.2% (58) | 44.1% (52) | 44.1% (52) |
| **`SONO`** | **NEAR** | 4 | **100.0%** (4) | **0.0%** (0) | **0.0%** (0) | 0.0% (0) | 0.0% (0) |
| **`SONO`** | OTHER | 114 | 69.3% (79) | 30.7% (35) | 50.9% (58) | 45.6% (52) | 45.6% (52) |

### 2.3 Other Providers (Verified After-Hours)
- **Alpha Vantage `REALTIME_OPTIONS`:** HTTP `200`, artificial sample schema + premium upgrade prompt.
- **Alpha Vantage `HISTORICAL_OPTIONS`:** HTTP `200`, `"This is a premium endpoint"` message.
- **3SPREAD `/v1/options/AAPL`:** HTTP `404` (`Route Not Found`).
- **Yahoo Finance `v7/finance/options/{AAPL,JACK}`:** HTTP `429` (`Too Many Requests`).

---

## 3. Scan Feasibility (Within Rate Limits)

Using **Alpaca free tier (200 req/min)** with verified request counts:
- **Contracts (`limit=10000`):** **1 req/symbol** for `AAPL`, `PLAY`, and `SONO` (OI updates once daily, so cache once per trading day).
- **Snapshots (`limit=1000`):** **1 req/symbol** for typical/thin stocks (`PLAY`, `SONO`); **4 reqs** for mega-caps (`AAPL`). Average ~1.5 req/symbol across a mixed watchlist.

| Universe | Snapshots Reqs | Contracts (OI) Reqs (1x/day) | Total Reqs (Cold) | Est. Time @ 200 req/min | Practicality |
|---|---:|---:|---:|---:|---|
| **(a) Tracked equities (~50–100 symbols)** | ~75–150 | 50–100 | ~125–250 | **~0.6–1.3 min** (snapshots only: **~0.4–0.8 min**) | **Feasible** on free tier with caching |
| **(b) Broad optionable universe (~3,000–4,000 symbols)** | ~4,500–6,000 | 3,000–4,000 | ~7,500–10,000 | **~37–50 min** (snapshots only: **~22–30 min**) | **Slow** for intraday scanning; viable as an infrequent/EOD batch |

---

## 4. Recommendation

- **Primary:** **Alpaca** (`GET /v1beta1/options/snapshots/{symbol}?feed=indicative` + `GET /v2/options/contracts` with `status=active`, `expiration_date_gte=today`, `expiration_date_lte=+3y`, `limit=10000` for Open Interest).
- **Fallback:** **None usable on current free plans.** Alpha Vantage requires a paid plan, 3SPREAD has no options data, and Yahoo Finance is unofficial/ToS-restricted and returned `429`.

---

## 5. What We Can Compute Ourselves (and Assumptions)

| Metric | How to Compute | Key Assumptions / Limitations |
|---|---|---|
| **Implied Volatility (IV)** | Black-Scholes-Merton (BSM) Newton-Raphson / Brent root-finder on mid-price `(bid+ask)/2` | European BSM approximation for American-style equity options; requires underlying spot `S`, risk-free rate `r` (e.g., FRED DGS3MO), and dividend yield `q`. Only run on usable quotes (`bid > 0 && ask >= bid`). |
| **Greeks (Δ, Γ, Θ, ν)** | Closed-form BSM partial derivatives using computed or provider IV | Same European BSM assumptions; early-exercise premium ignored for deep ITM puts/dividend calls. |
| **Expected Move** | **ATM straddle × 0.85** (`(C_ATM_mid + P_ATM_mid) * 0.85`) | Standardized single method using nearest-to-spot call and put mid-prices for the selected expiration. Requires usable quotes on both legs. |
| **Put/Call Ratio** | `sum(put_volume) / sum(call_volume)` and `sum(put_OI) / sum(call_OI)` | OI ratio merges `/v2/options/contracts`; volume ratio works from snapshots alone. |
| **IV Skew & Term Structure** | Group contracts by expiration and strike/moneyness (e.g., 25-delta put vs call IV, ATM IV across DTEs) | Filter out unusable quotes (`bid <= 0` or `ask < bid`) to avoid noisy spikes. |

---

## 6. Gaps, Risks & Open Questions

1. **Indicative feed caveat:** Alpaca's free `indicative` feed has modified/randomized quotes and 15-min delayed trades. The UI **must** display an `Indicative / Delayed` badge.
2. **Missing `open_interest`:** Even with 100% contract matching, 24.0% (`AAPL`), 28.3% (`PLAY`), and 47.5% (`SONO`) of contracts have `null` `open_interest`. Treat `null` OI as unknown (not `0`) in `volume / OI` ratios.
3. **Unusable quotes / missing IV outside near-term:** Deep OTM/far-dated contracts have higher unusable quote rates (16–31%) and missing provider IV/Greeks (35–51%), though the NEAR bucket (±10% strike, ≤60 DTE) is strong (89–100% usable).
4. **No paid plan assumption:** Until an OPRA agreement / paid tier is approved, Unusual Options should stay scoped to tracked equities and be labeled indicative.
5. **Base URL parsing:** `.env`'s `ALPACA_DATA_URL` ends with `/v2`, so the options client must resolve the origin (`https://data.alpaca.markets`).

---

## 7. Staged Implementation Plan

1. **Market-Hours Verification (Complete ✅)**
   - Verified `/v2/options/contracts` 100% match with `status=active`, `expiration_date_gte=today`, `expiration_date_lte=+3y`, `limit=10000`.
   - Verified usable quotes, NEAR vs OTHER breakdown, and 200 req/min rate limit during regular market hours.
2. **Phase 1 — Server Options Module (`src/server/options/`)**
   - Build modular options code under `src/server/options/` (not inline in `server.ts`):
     - Alpaca client (`snapshots` + daily-cached `contracts` OI merge, origin-normalized URL)
     - Quote filtering (`bid > 0 && ask >= bid`), BSM fallback IV/Greeks
     - Analytics: Expected Move (`ATM straddle × 0.85`), Put/Call ratio, OI by strike, IV skew, term structure
     - In-memory TTL cache (short TTL during market hours, longer after hours)
   - Wire minimal route registration from `server.ts` into `src/server/options/`.
3. **Phase 2 — `OPTIONS <TICKER>` Screen**
   - Register the `OPTIONS` terminal command and build the chain table (calls/puts by expiration, strikes, bid/ask/last/vol/OI/IV/Greeks).
   - Add summary panel: expected move, put/call ratio, OI by strike chart, IV skew, and term structure.
   - Display a clear `Indicative / Delayed` badge and `open_interest_date`.
4. **Phase 3 — Unusual Options Tab (Later)**
   - Add a background scanner over tracked equities (respecting 200 req/min with queuing) computing `volume / OI` (excluding `null` OI) and surfacing notable contracts in Unusual Activity.
