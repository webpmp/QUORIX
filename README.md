![QUORIX Terminal](./assets/quorix-gp-v1.png)

# QUORIX Terminal

A retro CRT-styled financial market terminal built with React, TypeScript, Tailwind CSS, and an Express backend proxy. QUORIX integrates live equity/index market data, Federal Reserve Economic Data (FRED), Polymarket prediction markets, institutional ownership data, multi-source financial news, portfolio risk analysis, correlation analysis, and AI-assisted research grounded with live market context. Company logos appear alongside equity ticker symbols across several primary screens.

---

## Quick Start

### Prerequisites
- **Node.js** (v20+ recommended)
- **npm** (or `bun`)

### Setup & Run
```bash
# 1. Install dependencies
npm install

# 2. Configure environment file (optional for basic features)
cp .env.example .env

# 3. Launch development server
npm run dev
```

Open **http://localhost:3000** in your browser.

*Note: Real-time equity quotes, candlestick charts, Polymarket prediction odds, and SEC Form 3/4/5 insider reports work immediately out of the box without any API keys.*

---

## Features

The QUORIX terminal interface is organized into 15 dedicated modules, accessible directly via the top command prompt or from the left sidebar navigation:

| Command | Module | Description |
|---|---|---|
| `ASK` | [Ask QUORIX](docs/modules.md#1-ask-quorix-ask) | AI financial and macro analyst assistant powered by Google Gemini with live Search Grounding (legacy alias: `BWRITE`). |
| `NEWS` | [News Hub](docs/modules.md#2-news-hub-news) | Multi-source real-time financial news stream combining Yahoo Finance, NewsAPI, and NewsData.io. |
| `GP` | [Graph Price](docs/modules.md#3-graph-price-gp) | Interactive OHLCV charts (`5M`–`1Y` timeframes, including unsampled daily `3M`/`6M`/`1Y` views) with live previous-close change readout, technical studies, automated candlestick, structural & trendline chart pattern recognition (triangles, wedges, broadening, flags, pennants, 2B reversals, bull/bear traps, and island reversals on daily views only: `3M`, `6M`, `1Y`; cup and handle and rounding bottom were deliberately left out because they depend on curve fitting) with family/status/sensitivity settings, terminal glossary modal, company logos, and SEC Forms 3, 4, and 5 insider ownership reports. |
| `CORR` | [Correlation Analyzer](docs/modules.md#4-correlation-analyzer-corr) | Multi-asset correlation matrix and pairwise relationship analyzer to evaluate co-movement and diversification boundaries. |
| `PRM` | [Portfolio Risk Monitor](docs/modules.md#5-portfolio-risk-monitor-prm) | Institutional-grade portfolio risk decomposition, GICS sector/industry exposure, and downside shock stress-testing. |
| `HP` | [Historical Pricing](docs/modules.md#6-historical-pricing-hp) | Tabular archive of historical OHLCV pricing, intraday bars, company logos, volume analysis, and earnings reporting dates. |
| `DES` | [Security Analytics](docs/modules.md#7-security-analytics-des) | Corporate bio and fundamentals with company logo, fixed header, quote matrix strip, and structured financial metrics. |
| `ANR` | [Analyst Recs](docs/modules.md#8-analyst-recs-anr) | Street consensus ratings, company logo, structured breakdown table, and 12-month analyst price target distributions. |
| `UA` | [Unusual Activity](docs/modules.md#9-unusual-activity-ua) | Real-time Alpaca-powered market scanner identifying price momentum, unusual relative volume, trade activity, and 52-week highs and lows using consolidated SIP market data. |
| `INST` | [Institutional Activity](docs/modules.md#10-institutional-activity-monitor-inst) | Form 13F ownership analytics via 3spread, 48px company logo, position changes, multi-period accumulation, manager profiles, and House Congressional Trading feed (`CONGRESS` tab; House PTRs only under Title I Ethics in Government Act, personal non-commercial research). |
| `CRNC` | [Currencies FX](docs/modules.md#11-currencies-fx-crnc) | Foreign exchange intelligence and cross-rates powered by St. Louis Fed FRED H.10 daily currency series. |
| `ECO` | [Economic Indicator](docs/modules.md#12-economic-indicator-eco) | Macroeconomic dashboard tracking GDP, CPI, PCE, unemployment, Fed Funds, Treasury yields, and FOMC calendar via FRED. |
| `POLY` | [Polymarket Screener](docs/modules.md#13-polymarket-screener-poly) | Real-time prediction market event screener tracking probabilities, volume, liquidity, and spreads via Polymarket Gamma API. |
| `SETT` | [System Settings](docs/modules.md#14-system-settings-sett) | Terminal configuration workspace for managing session API credentials at runtime and verifying masked status indicators. |
| `HELP` | [User Manual](docs/modules.md#15-user-manual-help) | Built-in CLI reference guide, navigation shortcuts, syntax rules, and terminal capability documentation. |

---

## Terminal Commands

Enter any command into the top command prompt (`>`) and press **Enter** or click **EXEC**. You can also click shortcuts directly in the left sidebar.

| Command | Left Sidebar Module | Description |
| --- | --- | --- |
| `ASK` | Ask QUORIX | AI financial and macro analyst with Search Grounding |
| `NEWS` | News Hub | Multi-source real-time financial news stream |
| `QTV` | QUORIX TV | Financial video discovery and playback with ticker-linked market information, optionally filtered by ticker |
| `GP` | Graph Price | Interactive OHLCV charts, technical studies, and insider ownership reports |
| `CORR` | Correlation Analyzer | Cross-asset correlation matrix and overlapping exposure analysis |
| `PRM` | Portfolio Risk Monitor | Portfolio exposure, concentration, and downside risk stress-testing |
| `HP` | Historical Pricing | Tabular historical OHLCV pricing and earnings calendar archive |
| `DES` | Security Analytics | Corporate profile, valuation fundamentals, and executive bio |
| `ANR` | Analyst Recs | Street consensus ratings, breakdown, and price target expectations |
| `UA` | Unusual Activity | Real-time scanner for price momentum, relative volume anomalies, trade velocity, and 52-week extremes |
| `INST` | Institutional Activity | Institutional Form 13F holdings, accumulation screening, and investor profiles |
| `CON` | Congressional Trading | Opens Institutional Activity Monitor (`CONGRESS` tab) filtered by politician name |
| `CRNC` | Currencies (FX) | Foreign exchange rates and cross-rate analysis via FRED |
| `ECO` | Economic Indicator | Macroeconomic indicator dashboard and release calendar via FRED |
| `POLY` | Polymarket Screener | Live prediction market odds, volumes, liquidity, and spreads |
| `SETT` | System Settings | Configure and inspect API credentials at runtime |
| `HELP` | User Manual | Command syntax guide, navigation rules, and keyboard shortcuts |

### Command Syntax & Ticker Handling

- **Single Global Active Ticker**: The terminal maintains one shared active ticker across all pages.
- **Command with Ticker**: Specifying a ticker updates the global active ticker and loads the destination page with that context:
  - `GP AAPL` sets the active ticker to Apple and displays Graph Price.
  - `NEWS META` sets the active ticker to Meta and displays Meta-filtered news.
  - `ANR GOOG` sets the active ticker to Alphabet and displays Analyst Recommendations.
  - `POLY TSLA` sets the active ticker to Tesla and displays related prediction markets.
- **Subcommands with Arguments**:
  - `QTV [TICKER]` (e.g., `QTV`, `QTV AAPL`, `QTVAAPL`, `QTV TSLA`) opens QUORIX TV, optionally filtering financial news videos by ticker (supports both spaced and unspaced syntax).
  - `CON [politician name]` (e.g., `CON Pelosi`, `CON Nancy Pelosi`, `CON Schumer`) directly opens the Institutional Activity Monitor to its `CONGRESS` tab and filters congressional trading records by politician name.
- **Command Without Ticker**: Submitting a screen code alone inherits the current global active ticker:
  - Submitting `GP` while Meta is active displays Graph Price for Meta.
  - Submitting `ANR` while Meta is active displays Analyst Recommendations for Meta.
  - Submitting `NEWS` opens the News Hub in **broad-market mode**, displaying unfiltered world and market news while keeping Meta as the active ticker for other screens.
- **Chained Shortcuts**: You can switch tickers by entering either `<COMMAND> <TICKER>` (e.g. `GP MSFT`) or `<TICKER> <COMMAND>` (e.g. `MSFT GP`), or simply enter the ticker symbol directly (`NVDA`) to update the active security.

---

## API Keys

| Environment Variable | Provider | Level | Affected Features |
|---|---|---|---|
| `GEMINI_API_KEY` | Google AI Studio | Recommended | Ask QUORIX (`ASK`), Security Analytics (`DES`), Analyst Recs (`ANR`) |
| `FRED_API_KEY` | Federal Reserve Bank of St. Louis | Recommended | Economic Indicator (`ECO`), Currencies FX (`CRNC`) |
| `3SPREAD_API_KEY` | 3spread | Required for INST | Institutional Activity Monitor (`INST`) Form 13F holdings & accumulation |
| `NEWS_API_KEY` | NewsAPI | Optional | News Hub (`NEWS`) global corporate news & news ticker crawl |
| `NEWSDATA_API_KEY` | NewsData.io | Optional | News Hub (`NEWS`) real-time business news & news ticker crawl |
| `ALPHA_VANTAGE_API_KEY` | Alpha Vantage | Optional | Secondary quote & intraday fallback for Graph Price (`GP`) |
| `YOUTUBE_API_KEY` | YouTube Data API v3 (Google Cloud) | Required for QUORIX TV | QUORIX TV (`QTV`): live financial broadcast discovery, video metadata retrieval, and broadcaster channel artwork (transcripts and market quotes use separate non-Data-API endpoints) |

*For account setup and registration instructions for each provider, see the [API Key Registration Guide](docs/api-keys.md).*

### Credential Security
- Never commit `.env` files or real API credentials to version control.
- Store credentials in the local `.env` file or configure session keys securely through `SETT`.
- Never use the `VITE_` prefix for API credentials because keys must remain server-side.

### YouTube Data API v3 Configuration

QUORIX TV (`QTV`) uses the YouTube Data API v3 for:
- Discovering live financial broadcasts.
- Retrieving video metadata (titles, descriptions, tags, and channel context).
- Displaying official broadcaster channel artwork.

#### QUORIX TV Capabilities

- **Video Discovery**: Channel-based video ingestion via RSS and YouTube Data API, live financial broadcast discovery, and periodic background channel refreshes.
- **Video Playback**: Integrated QUORIX TV player with pre-roll intro, automatic main-video playback, pause/resume, video switching, and playback-state preservation when navigating to `GP` and returning.
- **Transcript-Based Ticker Discovery**: Identifies financial instruments (stocks, ETFs, funds, and cryptocurrencies) from video titles, editorial descriptions, and available YouTube captions/transcripts using deterministic entity extraction and market-instrument validation (not every word or description mention qualifies).
- **Playback-Synchronized Market Information**: Metadata-derived tickers appear after the player's initial settling transition, while transcript-derived tickers are revealed in synchronization with the actual YouTube playback position, deduplicated against metadata assets, and validated for complete market data (current price, percentage change, and sparkline history). Sidebar visibility respects both the user's ON/OFF preference and the availability of qualifying assets.

1. Open Google Cloud Console: https://console.cloud.google.com/
2. Create or select a Google Cloud project.
3. Enable YouTube Data API v3: https://console.cloud.google.com/apis/library/youtube.googleapis.com
4. Open Credentials: https://console.cloud.google.com/apis/credentials
5. Create an API key.
6. Restrict the key to YouTube Data API v3 under API restrictions.
7. Add the following to `.env`:

```env
YOUTUBE_API_KEY=your_youtube_data_api_v3_key_here
```

8. Restart the QUORIX server.

#### Quota Information

Google's YouTube Data API v3 provides a default allocation of **10,000 quota units per day**. QUORIX minimizes API usage through RSS ingestion, consolidated searches, and server-side caching.

| Operation | Quota Cost | Cache Duration |
|---|---:|---|
| Channel video lists (RSS, non-Data-API) | 0 units | 5 minutes |
| Transcript / caption retrieval (timedtext, non-Data-API) | 0 units | 6 hours |
| Live broadcast discovery (`search.list`) | 100 units per call | 15 minutes |
| Video metadata (`videos.list` — feed/live status) | 1 unit per batch | 3 minutes |
| Video metadata (`videos.list` — asset identification) | 1 unit per call | 6 hours |
| Channel artwork (`channels.list`) | 1 unit per batch | 24 hours |

For details, see Google's [YouTube Data API Quota Cost](https://developers.google.com/youtube/v3/determine_quota_cost) documentation.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Motion
- **Backend**: Node.js, Express (`server.ts`), Vite development middleware
- **Logo Delivery**: Multi-tier client fallback architecture using Parqet SVG CDN as primary, Financial Modeling Prep (FMP) PNG CDN as secondary, and a local retro monospace monogram badge as fallback
- **Data Integrations**:
  - **Market Quotes & OHLCV History**: Yahoo Finance (no key required) and Alpha Vantage (optional fallback)
  - **Macroeconomic Data & FX**: Federal Reserve Economic Data (FRED API)
  - **Prediction Markets**: Polymarket Gamma API (no key required)
  - **Institutional Holdings**: 3spread API (Form 13F institutional ownership)
  - **Insider Disclosures**: SEC Forms 3, 4, and 5 (public SEC EDGAR disclosures)
  - **Financial News**: Yahoo Finance, NewsAPI, NewsData.io
  - **AI Analyst & Search Grounding**: Google Gemini (`@google/genai`)

---

## Build for Production

```bash
# Type-check TypeScript sources
npm run lint

# Build frontend and server bundles
npm run build

# Run test suite
npx tsx --test tests/*.test.ts

# Start production server
npm start
```

---

## Documentation & Project Structure

Detailed reference documentation is maintained in the `docs/` directory:
- [Module Documentation](docs/modules.md): In-depth guide to all 15 terminal screens, technical indicators, and disclosure timing.
- [API Key Registration Guide](docs/api-keys.md): Registration walkthroughs and developer portal links for all providers.
- [Architecture & Endpoints](docs/architecture.md): Backend API proxy routes, EDGAR integration, and detailed file tree.

### Top-Level Folders
```text
├── server.ts                  # Express backend & API proxy routes (port 3000)
├── src/
│   ├── components/            # UI screens, terminal widgets, logos & workspaces
│   └── utils/                 # Formatting, calculations, study algorithms & parsers
├── tests/                     # Automated test suites
└── docs/                      # Architectural, module, and API registration documentation
```

---

## Quorix Intelligence (QI)

Quorix Intelligence (`ASK` / `QI`) is the terminal's natural-language assistant (`POST /api/terminal/analyze` in `server.ts`, rendered by `src/components/MessageView.tsx`).

### Model Modes & Provider Setup
- **Modes (`auto`, `gemini`, `local`, `off`)** (`src/server/qiModelRegistry.ts`, `src/components/ModelSwitcher.tsx`):
  - `auto` (default): follows `QI_PROVIDER_ORDER` (default `gemini,local`), trying Gemini grounded → Yahoo headlines → Gemini ungrounded → local LLM → honest no-model message.
  - `gemini`: Gemini only (grounded then ungrounded failover).
  - `local`: Local OpenAI-compatible LLM only (no web grounding).
  - `off`: Deterministic data/inline blocks only; open-ended model queries return `"AI answers are turned off"` with a pointer to the model switcher.
- **Environment variables** (`server.ts`, `src/server/qiProviders/index.ts`, `src/server/qiModelRegistry.ts`):
  - `GEMINI_API_KEY` (or `API_KEY`), `GEMINI_FALLBACK_MODELS` (default `gemini-3.8-flash`)
  - `QI_PROVIDER_ORDER` (default `gemini,local`), `QI_PROVIDER` (`auto` | `gemini` | `local` | `none`), `QI_GROUNDING` (`auto` | `off`)
  - `LOCAL_LLM_BASE_URL` (default `http://localhost:1234/v1`), `LOCAL_LLM_MODEL`, `LOCAL_LLM_API_KEY` (default `lm-studio`), `LOCAL_LLM_TIMEOUT_MS` (default `45000`)
- **Quota breakers** (`src/server/qiProviders/index.ts`): `GeminiQuotaBreaker` tracks generate and grounding quotas separately per model, opening on `429` and respecting `retryAfter`.
- **No-model messages**: When `off`, returns `"AI answers are turned off"`; when `auto`/`gemini`/`local` fail, lists the providers tried and why each failed (`NO AI MODEL AVAILABLE`).

### Data-First Answers & Scoped Context
- **Data tools** (`src/server/qiData/`): Quotes (Alpaca → Alpha Vantage → Yahoo), fundamentals (`3SPREAD` via `fetchCompanyFundamentals` in `src/server/threeSpreadService.ts`), macro series (`FRED`), and news (`Yahoo Finance` + `NewsAPI` + `NewsData`).
- **Scoped context**: Macro and ticker context is injected only when the query involves rates/inflation/economy or a named ticker (`src/server/qiData/`).
- **Numeric grounding check**: `checkNumericGrounding` (`src/server/qiGrounding.ts`) verifies model-cited numbers against fetched data.

### Inline Blocks (No Model Call)
- **News (`QiNewsBlock` / `NewsResponse`)**: Triggered by news/headline queries (`shouldRouteToNews` in `src/utils/qiQueryClassifier.ts`).
- **Price Chart (`src/components/QiChartBlock.tsx`)**: Triggered by price chart cues (`1D`, `1W`, `1M`, `3M`, `6M`, `1Y`; `YTD` maps to `1Y` with a note). Fetches `/api/market/history?symbol=...&interval=...`, caches per `(ticker, period)` in `Workspace.tsx`, and provides a `GP <TICKER>` command button (`Run GP <TICKER> in the terminal`).
- **Fundamentals (`src/components/QiFundamentalsBlock.tsx`)**: Triggered by fundamentals metric terms (`revenue`, `sales`, `earnings`, `net income`, `eps`, `margins`, `fcf`, `debt`, `fundamentals`, `financials`; metric words win over generic `chart`). Reuses `FundamentalsChartCard` from `src/components/FundamentalsPanel.tsx` in compact `readOnly` mode, fed by `3SPREAD` (`/api/financials/fundamentals`, 6h cache), with `ANNUAL` / `QUARTERLY` toggle and `FND <TICKER>` command button.

### Conversation Context & Capability List
- **History & tickers** (`src/utils/qiConversationContext.ts`): `buildQiHistory` caps at 6 messages, trims assistant text to 1200 chars, and enforces a 3000-char total cap. `updateActiveTickers` keeps up to 5 recent tickers (up to 3 used per data plan) and resolves reference words (`their`, `it`, `the company`); missing tickers prompt `"Which company or ticker do you mean?"`.
- **Capability awareness** (`QI_SYSTEM_INSTRUCTION` in `src/server/qiGrounding.ts`): Lists `GP <ticker>`, `DES <ticker>`, `ANR <ticker>`, `FND <ticker>`, `INST <ticker>`, `SCR`, `NEWS`, and forbids claiming `"I don't have access"` to charts, financial statements, or price data.

### INST 13F Holdings
- `INST <ticker>` (`src/components/InstitutionalActivityScreen.tsx`, `src/server/threeSpreadService.ts`) displays Form 13F institutional ownership, position changes, multi-period accumulation, manager profiles, and House Congressional Trading (`CONGRESS` tab) powered by `THREESPREAD_API_KEY`.

### Dev Notes
- Dev server runs via `npm run dev` (`tsx watch server.ts`); restart after adding or changing routes.
- Tests & checks: `npm test` (**71/71** passing across 14 test files + `verify-terminal-commands.ts`) and `npm run check:typography` (**100** repo-wide baseline violations, 0 new violations).

### Known Limitations
- Conversations are not persisted across page reloads.
- One ticker per inline chart or fundamentals request; no multi-ticker chart comparison.
- Local model (`LM Studio`) answers can take 20–40 seconds.
- No ticker badge UI in QI message headers yet.
