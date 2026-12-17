# Module Documentation

The documentation below details each module in the QUORIX left sidebar navigation.

---

### Ask QUORIX (`ASK`)

Ask QUORIX is the terminal's natural-language financial and macroeconomic research assistant. It combines market data, financial fundamentals, economic indicators, and news to answer questions about securities, markets, and the broader economy. It supports hosted Google Gemini as well as optional local open models.

- **Search Grounding**: Enriches prompts with live Google Search web grounding through the Gemini provider to capture breaking news and market-moving events.
- **Context Awareness**: Automatically pulls in quote data, price action, and macroeconomic context for the currently selected security or topic.
- **Macro Integration**: Combines Federal Reserve economic indicators and current market stats into AI synthesis.
- **Quick Prompts**: Supports natural language inquiries directly from the command bar (e.g., `Give me a brief analysis of NVDA`).

<img src="screenshots/ask.png" alt="QUORIX Ask QUORIX (ASK)" width="800">

#### Model Options

- **Auto:** Selects an available provider according to the configured provider preference.
- **Gemini:** Uses Google Gemini, with Search Grounding when enabled and available.
- **Local:** Uses a configured local OpenAI-compatible model server, such as LM Studio. Does not support Gemini Search Grounding.
- **Off:** Disables open-ended AI-generated answers while retaining supported deterministic data responses and inline data blocks.

#### Provider Configuration

**Google Gemini:**

- `GEMINI_API_KEY` (or `API_KEY`)
- `GEMINI_FALLBACK_MODELS`

**Local Open Models:**

- `LOCAL_LLM_BASE_URL` (default `http://localhost:1234/v1`)
- `LOCAL_LLM_MODEL`
- `LOCAL_LLM_API_KEY` (default `lm-studio`)
- `LOCAL_LLM_TIMEOUT_MS` (default `45000`)

**Provider Selection:**

- `QI_PROVIDER_ORDER` (default `gemini,local`)
- `QI_PROVIDER` (`auto`, `gemini`, `local`, or `none`)
- `QI_GROUNDING` (`auto` or `off`)

#### Research Capabilities
- Financial and macroeconomic research using natural-language questions.
- Market quotes and price information.
- Company fundamentals and financial performance.
- Economic indicators and Federal Reserve data.
- Current financial news and headlines.
- Context-aware follow-up questions about previously discussed securities.
- Numeric responses grounded against available market and financial data.

#### Inline Data Responses
Certain questions can produce structured responses directly in the conversation without requiring a generated AI answer:
- Financial news and headline summaries.
- Interactive price charts with supported timeframes.
- Company fundamentals and financial metric visualizations.
- Links or command shortcuts to open the corresponding terminal views where available.

#### Conversation Context
- ASK maintains conversational context during the active session.
- Follow-up questions can refer to previously discussed companies and tickers.
- It can request clarification when the security or topic is ambiguous.

#### INST and Congressional Trading
For institutional Form 13F holdings and House congressional member trade records, see [Institutional Activity Monitor (`INST`)](#10-institutional-activity-monitor-inst) and [Congressional Trading (`CON`)](#congressional-trading-con).

#### Known Limitations
- Conversations are not persisted across page reloads.
- One ticker per inline chart or fundamentals request; no multi-ticker chart comparison.
- Local model response times depend on the selected local model and hardware.

---

### News Hub (`NEWS`)

The News Hub provides a consolidated, real-time stream of financial and market news from multiple independent wire services and news organizations.

- **Multi-Source Aggregation**: Synthesizes headlines from Yahoo Finance (ticker-specific coverage), The New York Times Business Top Stories, NewsAPI, and NewsData.io.
- **Broad-Market vs. Ticker-Filtered Modes**:
  - Entering `NEWS` displays the unfiltered broad-market business feed across macro, industry, and world finance.
  - Entering `NEWS <TICKER>` (e.g., `NEWS META`) filters the feed using the Balanced relevance algorithm to display stories specifically relevant to that company.
  - Clicking **SHOW ALL** returns the workspace to the broad-market news stream while preserving the global active ticker context.
- **Live News Ticker Tape**: A continuous, auto-scrolling news ticker at the bottom of the screen displays real-time headlines with source indicators and hover-to-pause capability.

<img src="screenshots/news.png" alt="QUORIX News Hub (NEWS)" width="800">

---

### QUORIX TV (`QTV`)

QUORIX TV (`QTV`) provides financial video discovery, an electronic program guide (EPG), and live/on-demand playback with ticker-linked market context.

- **Video Discovery:** Browse financial programming through a visual thumbnail grid or switch to the Electronic Program Guide (EPG) for a program-guide view of available broadcasts.
- **Ticker-Filtered Discovery:** Supports `QTV [TICKER]` (e.g., `QTV AAPL`, `QTVAAPL`, `QTV TSLA`) to filter financial video streams by security.
- **Integrated Playback:** Watch broadcasts alongside live market quotes and transcripts.

<img src="screenshots/qtv.png" alt="QUORIX TV (QTV)" width="800">

---

### Graph Price (`GP`)

Graph Price is the primary technical analysis and chart workspace in QUORIX. It includes interactive charting, technical indicators, automated chart pattern recognition, a dedicated terminal glossary modal, company logo header display, and SEC insider ownership disclosures.

- **Company Logo Header & Stats Strip**: Real-time equity logo rendered alongside ticker symbol, corporate name, exchange, and a layout-stable stats strip showing `LAST PRICE` (with regular-session change and percent vs. prior trading day's close), `EXT HOURS`, `OPEN`, `HIGH`, `LOW`, `DAY TOTAL`, and `RSI`.
- **Timeframes (`5M`–`1Y`) & High-Density Rendering**: Supports intraday (`5M`, `15M`, `30M`, `1H`, `1D`, `1W`) and daily (`1M`, `3M`, `6M`, `1Y`) views with validated local persistence. `3M` (~63 bars), `6M` (~126 bars), and `1Y` (~252 bars) serve unsampled daily candles with pre-window history warmup so overlays and oscillators (`50 SMA`, `RSI`, `MACD`, `ATR`, `OBV`) populate from the first visible bar, dynamically scaling candle widths, wicks, hover stripes, and sub-panel strokes with bar spacing and rendering non-overlapping date axis ticks (`Nov 28`, `Nov '25`).
- **Terminal Glossary (`GLOSSARY`)**: Opens the unified QUORIX Terminal Glossary pre-filtered to the `GP` tab, defining classic candlestick formations (Hammer, Engulfing, Stars, Soldiers/Crows), structural patterns (Double Top/Bottom, Triple Top/Bottom, Head and Shoulders / Inverse, Rectangle, Ascending/Descending/Symmetrical Triangles, Rising/Falling Wedges, Broadening Formation/Megaphone, Bull/Bear Flags, Pennant), and core concepts (Bullish/Bearish Bias, Preceding Trend, Closed Bars Only, Confirmation, ATR, Pattern Markers, Pivot, Neckline, Forming vs Confirmed, Breakout, Trendline, Convergence/Apex, Flagpole) with real-time text and definition search.

<img src="screenshots/gp.png" alt="QUORIX Graph Price (GP)" width="800">

#### Technical Studies & Indicators

Click **STUDIES** in the Graph Price (`GP`) toolbar to toggle technical indicators. Selections persist automatically in local state. Defaults: `3MA`, `VOLUME`, `RSI (14)`.

##### Price Overlays
- **3MA**: *3-Period Simple Moving Average* (`OVERLAY`): Fast 3-bar simple moving average tracking immediate short-term price slope.
- **9 EMA**: *9-Period Exponential Moving Average* (`OVERLAY`): Responsive short-term EMA weighted toward recent closes for momentum entries.
- **20 EMA**: *20-Period Exponential Moving Average* (`OVERLAY`): Dynamic intermediate trend support/resistance benchmark (pairs with `9 EMA`).
- **50 SMA**: *50-Period Simple Moving Average* (`OVERLAY`): Classic medium-term institutional trendline across the active timeframe.
- **VWAP**: *Volume-Weighted Average Price* (`OVERLAY`): Session-reset benchmark weighting typical price by cumulative share volume.
- **BB (20,2)**: *Bollinger Bands (20, 2σ)* (`OVERLAY`): 20-bar SMA envelope with ±2 standard deviation upper and lower volatility bands.
- **PSAR**: *Parabolic SAR (0.02, 0.2)* (`OVERLAY`): Trailing stop-and-reverse dots above/below candles indicating trend shifts.
- **HI/LO/PC**: *Window High / Low & Prev Close* (`OVERLAY`): Horizontal reference lines for visible high, low, and previous close.
- **PATTERNS**: *Chart Pattern Recognition* (`OVERLAY`, off by default): Automated, zero-look-ahead detection evaluated strictly on completed closed bars using cached contiguous detection series (including daily warmup series up to 320 bars for `3M`/`6M`/`1Y`). Includes Stage 1 candlestick patterns (Hammer, Inverted Hammer, Shooting Star, Hanging Man, Bullish/Bearish Engulfing, Morning/Evening Star, Three White Soldiers/Black Crows; Doji opt-in via `showDoji`; automatically suppressed when bar spacing falls below `minBarSpacingPxForDisplay = 12px` on narrow-candle views), Stage 2 pivot-based structural patterns (Double Top/Bottom, Triple Top/Bottom, Head and Shoulders / Inverse, Rectangle; enforcing `minBarsBetweenPivots = 3` and minimum pattern spans of 10 bars for Double/Triple and 14 bars for Head & Shoulders), and Stage 3 trendline patterns (`src/utils/trendlinePatterns.ts`: Ascending/Descending/Symmetrical Triangles, Rising/Falling Wedges, Broadening Formation/Megaphone, Bull/Bear Flags, Pennant) with forming vs. confirmed breakout states, price invalidation, forming-pattern expiry (`maxFormingBars`), dashed necklines/boundaries/flagpoles, pivot dots, dual-family hover badges, and Stage 4 pattern settings (`src/utils/patternSettings.ts`, persisted in `quorix_pattern_settings_v1`: family toggles `CANDLES`/`STRUCTURE`/`TRENDLINES`, status filter `ALL`/`CONFIRMED`, and sensitivity `LOW`/`MED`/`HIGH`).

##### Volume & Volatility
- **VOLUME**: *Volume Histogram* (`SUB-PANEL`): Bar-by-bar share volume colored green on up closes and red on down closes.
- **VOL MA(20)**: *Volume 20-Period Moving Average* (`VOLUME OVERLAY`): 20-bar average line on the Volume panel to spot unusual volume spikes.
- **ATR (14)**: *Average True Range (14)* (`SUB-PANEL`): Wilder volatility gauge measuring average price range per bar in dollars.
- **OBV**: *On-Balance Volume* (`SUB-PANEL`): Cumulative volume flow adding up-bar volume and subtracting down-bar volume.

##### Momentum & Trend
- **RSI (14)**: *Relative Strength Index (14)* (`SUB-PANEL`): Wilder momentum oscillator scaled 0–100 with 70 Overbought and 30 Oversold zones.
- **MACD**: *MACD (12, 26, 9)* (`SUB-PANEL`): 12/26 EMA spread, 9-bar signal line, and divergence histogram around zero.
- **STOCH**: *Slow Stochastic (14, 3, 3)* (`SUB-PANEL`): `%K` and `%D` momentum lines (0–100) highlighting 80 OB / 20 OS turning points.
- **CCI (20)**: *Commodity Channel Index (20)* (`SUB-PANEL`): Cyclical deviation from 20-bar typical price mean with `+100` / `-100` thresholds.
- **ADX / DMI**: *ADX & Directional Movement (14)* (`SUB-PANEL`): Measures trend strength (`ADX`) alongside bullish (`+DI`) and bearish (`-DI`) pressure.
- **ROC (12)**: *Rate of Change (12)* (`SUB-PANEL`): Percentage price change vs. 12 bars ago plotted around a `0.0%` baseline.

##### Insider Ownership Reports
Graph Price (`GP`) displays direct SEC insider ownership filings below the chart:
- **Form 3**: Initial statement of beneficial ownership filed when an individual becomes a corporate insider (director, officer, or 10%+ owner).
- **Form 4**: Statement of changes in beneficial ownership documenting insider trades (open-market purchases, sales, option exercises, and grants).
- **Form 5**: Annual statement of changes in beneficial ownership reporting transactions exempt from prior Form 4 reporting or eligible for deferred reporting.

*Note: SEC insider disclosures reflect reported filings and should not be interpreted as confirmation of future stock performance or investment recommendations. Insider reports do not require an API key.*



---

### Market Highs & Lows (`HILO`)

Market Highs & Lows (`HILO`) monitors 52-week highs, lows, and overall market breadth across eligible US equities. It provides an Overview market takeaway alongside historical trending charts, sector participation, and stock-level records.

<img src="screenshots/hilo.png" alt="QUORIX Market Highs & Lows (HILO)" width="800">

---

### Correlation Analyzer (`CORR`)

The Correlation Analyzer evaluates statistical price movement relationships between securities to identify shared market behavior, redundant risk, and diversification opportunities.

- **Cross-Asset Correlation Matrix**: Compares daily returns across a custom basket of equities, indices, and assets.
- **Directional Relationships**: Distinguishes between strongly positive correlations (co-moving assets), neutral correlations, and negative correlations (hedging assets).
- **Overlapping Exposure Detection**: Identifies assets that appear diversified on the surface but share high correlation coefficients.
- **Historical Basis**: Computes rolling correlation coefficients based on historical price series. Historical correlation does not guarantee identical relationships during future volatility regimes.

<img src="screenshots/corr.png" alt="QUORIX Correlation Analyzer (CORR)" width="800">

---

### Portfolio Risk Monitor (`PRM`)

The Portfolio Risk Monitor provides institutional-grade portfolio risk decomposition, exposure diagnostics, and downside scenario analysis.

- **Portfolio Concentration**: Pinpoints individual positions representing disproportionate percentages of net portfolio value.
- **Sector & Industry Exposure**: Evaluates allocation across GICS sectors and industries to reveal inadvertent concentration.
- **Position Sizing & Weights**: Inspects individual portfolio weights against diversification guidelines.
- **Volatility & Diversification Scoring**: Evaluates portfolio-level volatility, weighted beta, and effective diversification benefits.
- **Downside Risk & Stress Testing**: Analyzes potential portfolio drawdowns across historical market shock scenarios.
- **Input Methods**: Supports interactive manual position entry, CSV portfolio file upload, and saved portfolio configurations.

<img src="screenshots/prm.png" alt="QUORIX Portfolio Risk Monitor (PRM)" width="800">

---

### Historical Pricing (`HP`)

Historical Pricing provides an expansive, tabular view of historical market pricing, volume history, and corporate reporting milestones.

- **Company Logo Header**: Displays corporate logo alongside the ticker historical price log title.
- **Tabular OHLCV Log**: Browse open, high, low, close, volume, and percentage change records by session or intraday bar.
- **Earnings Highlights**: Integrates historical earnings report dates and announcement timing directly into the price history log.
- **Data Export & Analysis**: Allows traders to inspect historical volatility, gap behavior, and price levels across multi-year lookback windows.

<img src="screenshots/hp.png" alt="QUORIX Historical Pricing (HP)" width="800">

---

### Security Analytics (`DES`)

Security Analytics (`DES`) acts as the company descriptive bio and fundamentals dashboard for the selected equity.

- **Fixed Header & Company Logo**: Features a fixed top title bar, corporate logo display (`[LOGO] COMPANY NAME (TICKER)`), and scrollable body.
- **Corporate Profile**: Displays sector, industry, corporate headquarters, executive leadership, and business description.
- **Structured Typography & Metric Grid**: Formatted using structured label/value responsive grids and clean typography rather than raw monospace text.
- **Live Quote Matrix**: A four-card quote strip (`Last Price`, `Day Range`, `Previous Close`, `Trading Volume`) positioned directly above the Market & Valuation Metrics section.
- **Valuation & Fundamentals**: Summarizes key metrics including market capitalization, P/E ratio, enterprise value, beta, 52-week ranges, dividend yield, revenue, margins, and free cash flow.
- **Executive Roster & Headlines**: Structured executive personnel breakdown and recent news headline feed.

<img src="screenshots/des.png" alt="QUORIX Security Analytics (DES)" width="800">

---

### Analyst Recs (`ANR`)

The Analyst Recommendations screen aggregates sell-side equity research ratings and price target consensus.

- **Company Logo Header**: Features corporate logo display with company title.
- **Consensus Rating Summary**: Calculates the aggregate street rating (Strong Buy, Moderate Buy, Hold, Moderate Sell, Strong Sell) with color-coded rating badges.
- **Structured Rating Breakdown Table**: Renders an interactive, tabular consensus breakdown across historical reporting periods (`Current`, `1 MONTH AGO`, `2 MONTHS AGO`) with tabular numbers and sentiment highlights.
- **Price Target Distribution**: Displays the mean, median, high, and low 12-month analyst price targets alongside implied upside/downside percentages.
- **Key Fundamental Drivers**: Structured label/value list of revenue growth, earnings growth, margins, and forward valuation multiples.

<img src="screenshots/anr.png" alt="QUORIX Analyst Recs (ANR)" width="800">

---

### Unusual Activity (`UA`)

The Unusual Activity workspace (`UA`) is a real-time market scanner that screens US equities for intraday price breakouts, extreme volume spikes against 20-day historical baselines, rapid trade order flow, and 52-week price extremes.

<img src="screenshots/ua.png" alt="QUORIX Unusual Activity (UA)" width="800">

#### Scanner Categories

The scanner categorizes market anomalies across four dedicated signal tabs:

1. **PRICE MOMENTUM**:
   - Identifies top intraday percentage gainers and losers across the market.
   - Categorizes movements into **EXTREME BREAKOUT** (gain $\ge$ +20.0%), **SURGE GAINER** (positive mover with gain < +20.0%), **SHARP DECLINE** (negative mover with drop > -20.0%), and **EXTREME BREAKDOWN** (decline $\le$ -20.0%).
2. **UNUSUAL VOLUME**:
   - Evaluates real-time consolidated volume against a 20-day historical daily volume baseline calculated prior to the active session.
   - Categorizes relative volume into **SUPER-SPIKE VOL** (> 3.0x 20D baseline), **UNUSUAL HIGH VOL** ($\ge$ 1.5x 20D baseline), **ELEVATED CONSOLIDATED** (0.8x to 1.5x 20D baseline), and **MODERATE VOL** (< 0.8x 20D baseline).
3. **TRADE ACTIVITY**:
   - Ranks equities by raw execution count to detect anomalous institutional or retail order velocity.
   - Categorizes trade count intensity into **HYPER-TRADE VELOCITY** ($\ge$ 1,000,000 trades), **HEAVY ORDER FLOW** ($\ge$ 250,000 trades), and **INTENSE ORDER FLOW** (< 250,000 trades).
4. **52W HIGHS / LOWS**:
   - Detects securities testing or breaking boundary price milestones across a minimum 180-day trading history.
   - Highlights **52-WEEK HIGH BREAKOUT** (price within 0.5% of 52-week ceiling) and **52-WEEK LOW BREAKDOWN** (price within 0.5% of 52-week floor).

#### Data Provider & Feed Classification

- **Provider**: Alpaca Market Data API (`https://data.alpaca.markets/v2`).
- **Consolidated SIP Screener Feeds**: Screener endpoints query consolidated Securities Information Processor (SIP) market data across all US exchanges:
  - **Movers**: Powered by consolidated SIP pricing without volume metrics.
  - **Most Actives by Volume**: Ranked by consolidated US market volume (`CONSOLIDATED_SIP`).
  - **Most Actives by Trade Count**: Ranked by consolidated transaction count order frequency (`tradeCountIsVolume: false`).
  - **Historical Daily Bars**: Queried via consolidated SIP feed for 20-day baseline and 52-week extreme calculations.
  - *Note on Data Coverage*: Screener feeds reflect consolidated SIP data available through the configured Alpaca Market Data subscription. Stock snapshots and single-quote endpoints fall back to IEX-only coverage under Alpaca's Basic free tier. Market data availability is subject to market session status, exchange operating hours, and upstream provider rate limits; real-time delivery or exhaustive universe coverage is not guaranteed. Non-common equities (warrants, rights, units, preferred shares) are automatically classified and filtered out of common stock scanner results.

#### Screen Functionality & Controls

- **Candidate Tables & Metrics**:
  - Displays symbol, live price, dollar change, percentage change, trading volume, relative volume ratio (vs. 20D baseline), consolidated trade count, feed scope badge (`SIP`), and visual signal glyphs.
  - Clicking any candidate row sets the terminal-wide active security to that ticker and enables seamless switching to chart (`GP`), bio (`DES`), or news (`NEWS`).
- **Filtering & Search**:
  - **Ticker Filter**: Input filter to isolate a specific symbol or prefix (e.g. `TSLA`, `NVDA`). Synchronizes with command argument when invoked as `UA <TICKER>`.
  - **Minimum Price Filter**: Configurable floor control (defaults to `$1.00`, adjustable between `$0.00` and `$50.00+`) to exclude micro-cap penny stocks and illiquid sub-dollar issues.
  - **Sort Controls**: Column headers support ascending and descending toggles across ticker, price, change percentage, volume, relative volume, trade count, and signal rank.
- **Cache & Refresh Behavior**:
  - **Client Freshness (60 Seconds)**: Screen results are cached in client memory with a 60-second freshness window (`UNUSUAL_ACTIVITY_FRESHNESS_MS = 60000`). Returning to the screen within 60 seconds displays cached results immediately without triggering redundant network calls.
  - **Server-Side Cache (45 Seconds)**: The backend maintains an in-memory scanner cache (`SCANNER_CACHE_TTL_MS = 45000`) and deduplicates concurrent refresh requests using in-flight promise sharing.
  - **Background Refresh & Stale Display**: When triggering a manual refresh or when cache expires, existing stale data remains fully visible on screen with an active spinner indicator until fresh data arrives, preventing UI layout jumps or empty flashing.

#### Visual Signal Indicators

To maintain a clean CRT terminal aesthetic without textual clutter, the Signal column renders distinct geometric glyphs:

| Category | Visual Glyph | Meaning |
|---|---|---|
| **Price Momentum** | Double upward amber chevrons (`˄˄`) | Extreme Breakout ($\ge$ +20.0% gain) |
| | Single upward emerald chevron (`˄`) | Surge Gainer (positive gain < +20.0%) |
| | Single downward rose chevron (`˅`) | Sharp Decline (drop > -20.0%) |
| | Double downward rose chevrons (`˅˅`) | Extreme Breakdown ($\le$ -20.0% decline) |
| **Unusual Volume** | 4 filled amber vertical bars | Super-Spike Volume (> 3.0x 20D baseline) |
| | 3 filled sky-blue vertical bars | Unusual High Volume ($\ge$ 1.5x 20D baseline) |
| | 2 filled zinc vertical bars | Elevated Consolidated Volume (0.8x to 1.5x 20D) |
| | 1 filled muted zinc bar | Moderate Volume (< 0.8x 20D baseline) |
| **Trade Activity** | 3 purple rightward chevrons (`⟫`) with glow | Hyper-Trade Velocity ($\ge$ 1,000,000 trades) |
| | 2 purple rightward chevrons (`»`) | Heavy Order Flow ($\ge$ 250,000 trades) |
| | 1 zinc rightward chevron (`›`) | Intense Order Flow (< 250,000 trades) |
| **52W Highs / Lows** | Emerald ceiling cap with upward arrow | 52-Week High Breakout (within 0.5% of ceiling) |
| | Rose floor bar with downward arrow | 52-Week Low Breakdown (within 0.5% of floor) |

Hovering or clicking the info icon (`ⓘ`) in the table header opens a contextual signal legend for the active category.

#### Configuration

Unusual Activity requires server-side Alpaca credentials:

- `ALPACA_API_KEY`: Alpaca Market Data API key ID.
- `ALPACA_API_SECRET`: Alpaca Market Data API secret key.
- `ALPACA_DATA_URL`: Optional base URL override (defaults to `https://data.alpaca.markets/v2`).

Credentials can be configured either through the server `.env` file or at runtime in the **System Settings** (`SETT`) workspace. Credentials remain exclusively on the server backend and are never sent to the browser or logged in error messages.


---

### Institutional Activity Monitor (`INST`)

The Institutional Activity Monitor provides visibility into institutional ownership patterns, quarterly SEC Form 13F filings, and institutional accumulation trends powered by the **3spread** API.

- **Issuer Summary Header with Company Logo**: Features a prominent 48×48 company logo alongside the issuer name, ticker, and CUSIP summary.
- **Institutional Holdings Search**: Search institutional positions by ticker symbol, CUSIP, or issuer name.
- **Position Changes**: Review quarter-over-quarter institutional movements:
  - New positions established.
  - Increased positions (additions).
  - Decreased positions (trims).
  - Exited positions (full liquidations).
  - Unchanged holdings.
- **Multi-Period Accumulation Screener**: Identify securities experiencing sustained institutional accumulation across consecutive reporting cycles.
- **Investor Profiles**: Inspect institutional investment managers, total 13F portfolio values, top holdings, and concentration metrics.
- **Sector Rotation Analysis**: Evaluate institutional cohort capital rotation across all 11 GICS sectors.
- **Congressional Trading Monitor (`CONGRESS` Tab)**: Feed of U.S. House of Representatives STOCK Act Periodic Transaction Reports (PTRs).
  - **Parsed Digital Filings**: Full transaction extraction including ticker symbol, raw asset description, transaction type (Buy, Sell, Exchange), execution date (`TX DATE`), notification date (`NOTIFIED`), filing date (`FILED`), reporting gap days (`GAP`), amount range, and owner type.
  - **Single Header Refresh & Unified Timestamp**: Controlled exclusively by the main INST header `REFRESH` button and header timestamp (showing updated time with amber `STALE` indicator when > 24 hours old).
  - **Date Anomaly Indicators**: Dates as filed that occur in the future or after disclosure dates feature a focused amber warning icon with an accessible tooltip detailing the exact filed date and reason.
  - **Derivative Identification**: Call and put options are highlighted with dedicated purple `OPTION` badges.
  - **Scanned Filing Links**: Direct links to official House Clerk PDF records for paper filings without embedded text streams.
  - **Legislator Enrichment**: Enriched with party affiliation and district details via `unitedstates/congress-legislators` (CC0 Public Domain).
  - **Asset Grouping & Filtering**: Filter between Equities & ETFs and Fixed Income & Other, or filter by specific ticker, party, owner, and date ranges.
  - **Compliance & Legal Notice**: Sourced under Title I of the Ethics in Government Act (5 U.S.C. app. § 105). Disclosures arrive up to 45 days after trade execution (members must report within 30 days of notification and no later than 45 days after the trade). Amounts are statutory ranges, not exact figures. Disclosed transactions are public records and imply no wrongdoing. Not investment advice. Disclosures do not require a 3spread API key. Sourced exclusively from the U.S. House of Representatives; U.S. Senate disclosures are excluded.
- **Disclosure Timing**: Institutional holdings reflect quarterly SEC Form 13F filings. Institutional investment managers have up to 45 days after the end of each calendar quarter to file Form 13F with the SEC. Data reflects filed holdings, not real-time trading activity.

<img src="screenshots/inst.png" alt="QUORIX Institutional Activity Monitor (INST)" width="800">

---

### Congressional Trading (`CON`)

The Congressional Trading command (`CON` or `CON [politician name]`) opens the Institutional Activity Monitor directly to its `CONGRESS` tab, displaying U.S. House of Representatives STOCK Act Periodic Transaction Reports (PTRs) with optional politician filtering (e.g., `CON Pelosi`).

<img src="screenshots/con.png" alt="QUORIX Congressional Trading (CON)" width="800">

---

### Currencies FX (`CRNC`)

The Currencies screen provides foreign exchange market intelligence, cross-rates, and central bank FX series powered by Federal Reserve Economic Data (FRED).

- **Major Crosses**: Tracks currency pairs including `EUR/USD`, `USD/JPY`, `GBP/USD`, `USD/CHF`, `USD/CAD`, `AUD/USD`, and `USD/CNY`.
- **H.10 Daily Rates**: Connects directly to the Federal Reserve Board's H.10 release for official foreign exchange rates.
- **Historical FX Trajectories**: Chart and inspect multi-year currency strength trends and volatility.

<img src="screenshots/crnc.png" alt="QUORIX Currencies FX (CRNC)" width="800">

---

### Economic Indicator (`ECO`)

The Economic Indicator workspace delivers macro surveillance by connecting to the Federal Reserve Bank of St. Louis FRED database.

- **Core Macro Dashboard**: Track critical economic indicators:
  - **Inflation**: Consumer Price Index (CPI), Core CPI, Personal Consumption Expenditures (PCE).
  - **Labor**: Nonfarm Payrolls (NFP), Unemployment Rate, Initial Jobless Claims, JOLTS.
  - **Growth & Output**: Real GDP, Industrial Production, Retail Sales, Durable Goods.
  - **Monetary & Rates**: Effective Federal Funds Rate, Treasury Yields (2Y, 10Y, 30Y), 10Y–2Y Yield Curve Spread, SOFR.
- **FRED Release Calendar**: Interactive calendar tracking upcoming economic releases and FOMC policy announcements.

<img src="screenshots/eco.png" alt="QUORIX Economic Indicator (ECO)" width="800">

---

### Polymarket Screener (`POLY`)

The Polymarket Screener surfaces live predictive market odds, trading volume, liquidity, and probability spreads powered by the decentralized Polymarket Gamma API.

- **Real-Time Probabilities**: Monitor market-implied odds on political events, economic outcomes, interest rate decisions, and tech milestones.
- **Volume & Liquidity**: Screen active markets by 24-hour volume, total market liquidity, and open interest.
- **Search & Ticker Linking**: Filter prediction events by ticker symbol or keyword to discover markets relevant to active securities.

<img src="screenshots/poly.png" alt="QUORIX Polymarket Screener (POLY)" width="800">

---

### System Settings (`SETT`)

System Settings provides security-focused management of API integrations, connection diagnostics, and session credentials.

- **Credential Status Monitoring**: Inspect which API integrations are active, whether credentials originate from the server environment (`.env`) or session runtime memory, and check masked status indicators.
- **Runtime Key Configuration**: Add or update API credentials in server process memory without modifying files on disk. Runtime keys are never written to disk or browser storage and expire when the server process stops.
- **Environment Precedence**: Credentials defined in `.env` are protected by the backend and cannot be overwritten by runtime inputs.
- **Sidebar Navigation Customization**: Choose which terminal command buttons appear in the left sidebar, hiding commands you rarely use and keeping your most frequently accessed screens readily available for faster navigation.

<img src="screenshots/sett.png" alt="QUORIX System Settings (SETT)" width="800">

---

### User Manual (`HELP`)

The User Manual provides terminal syntax rules, keyboard navigation reference, screen alias dictionaries, and CLI command formatting guidelines.

<img src="screenshots/help.png" alt="QUORIX User Manual (HELP)" width="800">
