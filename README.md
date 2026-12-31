<div align="center">
  <img src="docs/screenshots/gp.png"
       alt="QUORIX Graph Price"
       width="900">
</div>

<div align="center">
  <a href="docs/screenshots/news.png">
    <img src="docs/screenshots/news.png"
         alt="QUORIX News Hub"
         width="200">
  </a>
  <a href="docs/screenshots/qtv.png">
    <img src="docs/screenshots/qtv.png"
         alt="QUORIX TV"
         width="200">
  </a>
  <a href="docs/screenshots/qtv-epg.png">
    <img src="docs/screenshots/qtv-epg.png"
         alt="QUORIX TV Electronic Program Guide"
         width="200">
  </a>
</div>

# QUORIX Terminal

A retro CRT-styled financial market terminal built with React, TypeScript, Tailwind CSS, and an Express backend proxy. QUORIX integrates live equity/index market data, Federal Reserve Economic Data (FRED), Polymarket prediction markets, institutional ownership data, multi-source financial news, portfolio risk analysis, correlation analysis, and AI-assisted research grounded with live market context. Company logos appear alongside equity ticker symbols across several primary screens.

<p align="center">
  <a href="https://github.com/webpmp/QUORIX/actions/workflows/ci.yml">
    <img src="https://github.com/webpmp/QUORIX/actions/workflows/ci.yml/badge.svg?branch=main" alt="GitHub Actions CI Status" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.8" />
  <img src="https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 6" />
  <img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 20+" />
  <img src="https://img.shields.io/badge/Express-4-000000?style=flat-square&logo=express&logoColor=white" alt="Express 4" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
</p>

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

*Note: Real-time equity quotes, candlestick charts, Polymarket prediction odds, and SEC Form 3/4/5 insider reports work immediately out of the box without any API keys.*

---

## Terminal Modules & Commands

The QUORIX terminal provides 17 commands covering financial research, market analysis, institutional activity, economic intelligence, and system configuration. Enter a command in the top command prompt (`>`) and press **Enter** or click **EXEC**. Commands can also be accessed through the sidebar navigation where available.

| Command | Module | Description |
|---|---|---|
| `ANR` | [Analyst Recs](docs/modules.md#analyst-recs-anr) | Street consensus ratings, company logo, structured breakdown table, and 12-month analyst price target distributions. |
| `ASK` | [Ask QUORIX](docs/modules.md#ask-quorix-ask) | AI financial and macro analyst assistant powered by Google Gemini with live Search Grounding, plus optional local open-model support through LM Studio or another OpenAI-compatible model server. |
| `CON` | [Congressional Trading](docs/modules.md#congressional-trading-con) | Opens Institutional Activity Monitor (`CONGRESS` tab) filtered by politician name. |
| `CORR` | [Correlation Analyzer](docs/modules.md#correlation-analyzer-corr) | Multi-asset correlation matrix and pairwise relationship analyzer to evaluate co-movement and diversification boundaries. |
| `CRNC` | [Currencies FX](docs/modules.md#currencies-fx-crnc) | Foreign exchange intelligence and cross-rates powered by St. Louis Fed FRED H.10 daily currency series. |
| `DES` | [Security Analytics](docs/modules.md#security-analytics-des) | Corporate bio and fundamentals with company logo, fixed header, quote matrix strip, and structured financial metrics. |
| `ECO` | [Economic Indicator](docs/modules.md#economic-indicator-eco) | Macroeconomic dashboard tracking GDP, CPI, PCE, unemployment, Fed Funds, Treasury yields, and FOMC calendar via FRED. |
| `GP` | [Graph Price](docs/modules.md#graph-price-gp) | Interactive OHLCV charts (`5M`–`1Y` timeframes, including unsampled daily `3M`/`6M`/`1Y` views) with live previous-close change readout, technical studies, automated candlestick, structural & trendline chart pattern recognition (triangles, wedges, broadening, flags, pennants, 2B reversals, bull/bear traps, and island reversals on daily views only: `3M`, `6M`, `1Y`; cup and handle and rounding bottom were deliberately left out because they depend on curve fitting) with family/status/sensitivity settings, terminal glossary modal, company logos, and SEC Forms 3, 4, and 5 insider ownership reports. |
| `HELP` | [User Manual](docs/modules.md#user-manual-help) | Built-in CLI reference guide, navigation shortcuts, syntax rules, and terminal capability documentation. |
| `HILO` | [Market Highs & Lows](docs/modules.md#market-highs--lows-hilo) | Market-wide 52-week highs, lows, and breadth monitor with historical, sector, and stock-level views. |
| `HP` | [Historical Pricing](docs/modules.md#historical-pricing-hp) | Tabular archive of historical OHLCV pricing, intraday bars, company logos, volume analysis, and earnings reporting dates. |
| `INST` | [Institutional Activity](docs/modules.md#institutional-activity-monitor-inst) | Form 13F ownership analytics via 3spread, 48px company logo, position changes, multi-period accumulation, manager profiles, and House Congressional Trading feed (`CONGRESS` tab; House PTRs only under Title I Ethics in Government Act, personal non-commercial research). |
| `NEWS` | [News Hub](docs/modules.md#news-hub-news) | Multi-source real-time financial news stream combining Yahoo Finance, NewsAPI, and NewsData.io. |
| `OPTIONS` | [Options Chain](docs/modules.md#options-chain-options) | Option chain screen (`OMON` alias) with indicative quotes, open interest, expected move, put/call ratios, OI by strike, IV skew, and IV term structure. |
| `POLY` | [Polymarket Screener](docs/modules.md#polymarket-screener-poly) | Real-time prediction market event screener tracking probabilities, volume, liquidity, and spreads via Polymarket Gamma API. |
| `PRM` | [Portfolio Risk Monitor](docs/modules.md#portfolio-risk-monitor-prm) | Institutional-grade portfolio risk decomposition, GICS sector/industry exposure, and downside shock stress-testing. |
| `QTV` | [QUORIX TV](docs/modules.md#quorix-tv-qtv) | Financial video discovery and playback with ticker-linked market information, optionally filtered by ticker. |
| `SETT` | [System Settings](docs/modules.md#system-settings-sett) | Terminal configuration workspace for managing session API credentials at runtime and verifying masked status indicators. |
| `UA` | [Unusual Activity](docs/modules.md#unusual-activity-ua) | Real-time Alpaca-powered market scanner identifying price momentum, unusual relative volume, trade activity, and 52-week highs and lows using consolidated SIP market data. |

### Command Syntax & Ticker Handling

- **Single Global Active Ticker**: The terminal maintains one shared active ticker across all pages.
- **Command with Ticker**: Specifying a ticker updates the global active ticker and loads the destination page with that context:
  - `GP AAPL` sets the active ticker to Apple and displays Graph Price.
  - `NEWS META` sets the active ticker to Meta and displays Meta-filtered news.
  - `ANR GOOG` sets the active ticker to Alphabet and displays Analyst Recommendations.
  - `POLY TSLA` sets the active ticker to Tesla and displays related prediction markets.
  - `OPTIONS SPY` sets the active ticker to SPY and displays the Options Chain.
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

For YouTube Data API v3 setup, QUORIX TV capabilities, and quota details, see the [API Key Registration Guide](docs/api-keys.md#7-youtube-data-api-v3-youtube_api_key).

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
