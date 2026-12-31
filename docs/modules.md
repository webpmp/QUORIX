# Module Documentation

The documentation below details each module in the QUORIX left sidebar navigation.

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

### Ask QUORIX (`ASK`)

Ask QUORIX is the terminal's natural-language financial and macroeconomic research assistant, combining market data, fundamentals, economic indicators, and news to answer questions about securities and markets.

- **Natural-Language Research**: Answers questions about equities, market conditions, and macroeconomic trends using live market quotes, fundamentals, and Federal Reserve data.
- **Search Grounding & Context**: Enriches prompts with live Google Search web grounding (via Gemini) and automatically incorporates context for the active security or prior session turns.
- **Flexible Model Support**: Supports hosted Google Gemini, optional local OpenAI-compatible model servers (such as LM Studio), an `Auto` provider mode, and an `Off` mode for deterministic data-only responses.
- **Inline Data Responses**: Renders structured news summaries, interactive price charts, fundamental metrics, and terminal command shortcuts directly in the conversation.

Configure provider credentials in [System Settings (`SETT`)](#system-settings-sett) or see the [API Key Registration Guide](api-keys.md).

<img src="screenshots/ask.png" alt="QUORIX Ask QUORIX (ASK)" width="800">

---

### Congressional Trading (`CON`)

The Congressional Trading command (`CON` or `CON [politician name]`) opens the [Institutional Activity Monitor (`INST`)](#institutional-activity-monitor-inst) directly to its `CONGRESS` tab for U.S. House of Representatives STOCK Act disclosures.

- **House PTR Feed**: Displays Periodic Transaction Reports (PTRs) with ticker symbol, transaction type, execution and filing dates, statutory amount ranges, and owner type.
- **Politician & Asset Filtering**: Supports direct politician filtering (e.g., `CON Pelosi`) as well as filtering by ticker, party, owner, asset class, and date range.
- **Filing Context & Links**: Highlights derivative options, flags date anomalies, enriches legislator party/district details, and links to official House Clerk PDF records.

<img src="screenshots/con.png" alt="QUORIX Congressional Trading (CON)" width="800">

---

### Correlation Analyzer (`CORR`)

The Correlation Analyzer evaluates statistical price movement relationships between securities to identify shared market behavior, redundant risk, and diversification opportunities.

- **Cross-Asset Correlation Matrix**: Compares daily returns across a custom basket of equities, indices, and assets.
- **Directional Relationships**: Distinguishes between strongly positive correlations (co-moving assets), neutral correlations, and negative correlations (hedging assets).
- **Overlapping Exposure Detection**: Identifies assets that appear diversified on the surface but share high correlation coefficients.
- **Historical Basis**: Computes rolling correlation coefficients based on historical price series. Historical correlation does not guarantee identical relationships during future volatility regimes.

<img src="screenshots/corr.png" alt="QUORIX Correlation Analyzer (CORR)" width="800">

---

### Currencies FX (`CRNC`)

The Currencies screen provides foreign exchange market intelligence, cross-rates, and central bank FX series powered by Federal Reserve Economic Data (FRED).

- **Major Crosses**: Tracks currency pairs including `EUR/USD`, `USD/JPY`, `GBP/USD`, `USD/CHF`, `USD/CAD`, `AUD/USD`, and `USD/CNY`.
- **H.10 Daily Rates**: Connects directly to the Federal Reserve Board's H.10 release for official foreign exchange rates.
- **Historical FX Trajectories**: Chart and inspect multi-year currency strength trends and volatility.

<img src="screenshots/crnc.png" alt="QUORIX Currencies FX (CRNC)" width="800">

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

### Economic Indicator (`ECO`)

The Economic Indicator workspace delivers macro surveillance by connecting to the Federal Reserve Bank of St. Louis FRED database.

- **Inflation & Labor**: Tracks Consumer Price Index (CPI), Core CPI, PCE, Nonfarm Payrolls (NFP), Unemployment Rate, Initial Jobless Claims, and JOLTS.
- **Growth & Output**: Monitors Real GDP, Industrial Production, Retail Sales, and Durable Goods.
- **Monetary & Rates**: Displays Effective Federal Funds Rate, Treasury Yields (2Y, 10Y, 30Y), 10Y–2Y Yield Curve Spread, and SOFR.
- **FRED Release Calendar**: Interactive calendar tracking upcoming economic releases and FOMC policy announcements.

<img src="screenshots/eco.png" alt="QUORIX Economic Indicator (ECO)" width="800">

---

### Graph Price (`GP`)

Graph Price is the primary technical analysis and charting workspace in QUORIX, combining interactive price charts, technical studies, automated pattern recognition, and SEC insider disclosures.

- **Interactive Charting & Timeframes**: Supports intraday (`5M`, `15M`, `30M`, `1H`, `1D`, `1W`) and daily (`1M`, `3M`, `6M`, `1Y`) views with a company logo header and live stats strip (`LAST PRICE`, `EXT HOURS`, `OPEN`, `HIGH`, `LOW`, `DAY TOTAL`, `RSI`).
- **Technical Studies (`STUDIES`)**: Toggles price overlays (`3MA`, `9 EMA`, `20 EMA`, `50 SMA`, `VWAP`, `BB (20,2)`, `PSAR`, `HI/LO/PC`), volume/volatility gauges (`VOLUME`, `VOL MA(20)`, `ATR (14)`, `OBV`), and momentum/trend oscillators (`RSI (14)`, `MACD`, `STOCH`, `CCI (20)`, `ADX / DMI`, `ROC (12)`).
- **Automated Pattern Recognition (`PATTERNS`)**: Detects closed-bar candlestick formations, pivot-based structural patterns (Double/Triple Tops & Bottoms, Head & Shoulders, Rectangles), and trendline patterns (Triangles, Wedges, Flags, Pennants, Broadening Formations) with configurable sensitivity.
- **Terminal Glossary (`GLOSSARY`)**: Opens the searchable QUORIX Terminal Glossary pre-filtered to `GP` pattern and indicator definitions.
- **SEC Insider Ownership**: Displays direct SEC Forms 3, 4, and 5 insider filings below the chart without requiring an API key.

*Note: SEC insider disclosures reflect reported filings and are not investment recommendations.*

<img src="screenshots/gp.png" alt="QUORIX Graph Price (GP)" width="800">

---

### User Manual (`HELP`)

The User Manual provides an in-terminal reference for navigating QUORIX, executing commands, and discovering available modules.

- **Command Syntax & Aliases**: Documents CLI command formatting, ticker-argument shortcuts (e.g., `GP AAPL`, `NEWS META`), and screen alias dictionaries.
- **Keyboard Navigation**: Lists keyboard shortcuts for rapid command-bar focus, module switching, and workspace navigation.
- **Screen Directory**: Summarizes all available terminal modules and their primary functions.

<img src="screenshots/help.png" alt="QUORIX User Manual (HELP)" width="800">

---

### Market Highs & Lows (`HILO`)

Market Highs & Lows (`HILO`) monitors 52-week highs, lows, and overall market breadth across eligible US equities.

- **Market Breadth Overview**: Summarizes net new highs versus new lows with an Overview market takeaway.
- **Historical Trending**: Charts historical 52-week high/low breadth trends over time to highlight market regime shifts.
- **Sector & Stock Records**: Breaks down breadth participation by sector and lists individual equities reaching new 52-week extremes.

<img src="screenshots/hilo.png" alt="QUORIX Market Highs & Lows (HILO)" width="800">

---

### Historical Pricing (`HP`)

Historical Pricing provides an expansive, tabular view of historical market pricing, volume history, and corporate reporting milestones.

- **Company Logo Header**: Displays corporate logo alongside the ticker historical price log title.
- **Tabular OHLCV Log**: Browse open, high, low, close, volume, and percentage change records by session or intraday bar.
- **Earnings Highlights**: Integrates historical earnings report dates and announcement timing directly into the price history log.
- **Data Export & Analysis**: Allows traders to inspect historical volatility, gap behavior, and price levels across multi-year lookback windows.

<img src="screenshots/hp.png" alt="QUORIX Historical Pricing (HP)" width="800">

---

### Institutional Activity Monitor (`INST`)

The Institutional Activity Monitor tracks institutional ownership patterns, quarterly SEC Form 13F filings (powered by the **3spread** API), and U.S. House congressional trading disclosures.

- **Institutional Holdings & Changes**: Search positions by ticker, CUSIP, or issuer name and review quarter-over-quarter new, increased, decreased, exited, and unchanged holdings.
- **Accumulation & Investor Profiles**: Screen for multi-period institutional accumulation and inspect manager portfolios, top holdings, and concentration metrics.
- **Sector Rotation Analysis**: Evaluate institutional cohort capital rotation across all 11 GICS sectors.
- **Congressional Trading (`CONGRESS` Tab)**: Displays U.S. House STOCK Act Periodic Transaction Reports (PTRs) with option badges, date-anomaly indicators, legislator party/district enrichment, and links to official House Clerk PDFs.
- **Disclosure Timing**: Form 13F filings have up to a 45-day post-quarter reporting window; House PTRs are reported up to 45 days after trade execution (statutory ranges, public records, not investment advice; Senate disclosures excluded).

<img src="screenshots/inst.png" alt="QUORIX Institutional Activity Monitor (INST)" width="800">

---

### News Hub (`NEWS`)

The News Hub provides a consolidated, real-time stream of financial and market news from multiple independent wire services and news organizations.

- **Multi-Source Aggregation**: Synthesizes headlines from Yahoo Finance (ticker-specific coverage), The New York Times Business Top Stories, NewsAPI, and NewsData.io.
- **Broad-Market & Ticker Modes**: Entering `NEWS` shows the broad-market business feed, while `NEWS <TICKER>` (e.g., `NEWS META`) filters stories by company relevance; **SHOW ALL** returns to the broad-market stream.
- **Live News Ticker Tape**: A continuous, auto-scrolling ticker at the bottom of the screen displays real-time headlines with source indicators and hover-to-pause capability.

<img src="screenshots/news.png" alt="QUORIX News Hub (NEWS)" width="800">

---

### Options Chain (`OPTIONS`)

Options Chain (`OPTIONS`, hidden alias `OMON`) displays equity option chains, implied volatility curves, and positioning analytics powered by Alpaca's indicative options snapshots and `/v2/options/contracts` open interest data.

- **Chain Table & Expiry Selector**: Calls left, strike center, puts right, defaulting to the nearest expiration at least 1 day out and strikes within ±10% of spot (with a toggle to show all strikes). Highlights the at-the-money strike, marks missing or stale values as `—`, and flags computed Black-Scholes-Merton IV and delta fallbacks with a `c` superscript.
- **Summary Metrics**: Expected Move (`ATM call mid + ATM put mid`, matching `GP` and `ASK`), Put/Call Volume ratio (today's non-stale volume), and Put/Call OI ratio with included/excluded contract counts and low-data qualifications in tooltips.
- **Interactive Charts**: Expandable OI by Strike, IV Skew (±10% of spot), and IV Term Structure charts with load animations, hover/keyboard crosshairs, and spot price markers.
- **Strategy Calculator (`STRATEGY CALC` tab)**: Covered calls, cash-secured puts, and bull and bear call and put verticals, prefilled from the selected expiry and editable. Shows breakeven, max gain, max loss, and a payoff chart at expiration, excluding fees and early assignment.
- **Unusual Options (`UA` → Unusual Options)**:
  - Scans tracked equities for expiries within 60 days. Flags volume of at least 1,000 with open interest of at least 100 and volume/OI of at least 2.0x. Contracts with zero reported OI and at least 1,000 volume are marked `NEW`; unknown OI is never flagged.
  - Same-day expiries are hidden unless `INCLUDE 0DTE` is on. Supports ticker and minimum underlying price filters.
- **Expected Move (`GP` and `ASK`)**:
  - `GP`: The `STUDIES` menu adds an expected-move cone on daily views (3M, 6M, 1Y), defaulting to the first expiry at least 30 days out.
  - `ASK`: Answers questions such as "What move is priced into NVDA by Friday?" from calculated values, adjusting for market holidays. It does not predict direction.
  - The estimate is the at-the-money call mid plus put mid, using indicative, delayed option quotes.
- **Data Disclosure**: Labels indicative quotes and 15-minute delayed option data alongside the real-time IEX spot price and open interest date.

<img src="screenshots/options.png" alt="QUORIX Options Chain (OPTIONS)" width="800">

---

### Polymarket Screener (`POLY`)

The Polymarket Screener surfaces live predictive market odds, trading volume, liquidity, and probability spreads powered by the decentralized Polymarket Gamma API.

- **Real-Time Probabilities**: Monitor market-implied odds on political events, economic outcomes, interest rate decisions, and tech milestones.
- **Volume & Liquidity**: Screen active markets by 24-hour volume, total market liquidity, and open interest.
- **Search & Ticker Linking**: Filter prediction events by ticker symbol or keyword to discover markets relevant to active securities.

<img src="screenshots/poly.png" alt="QUORIX Polymarket Screener (POLY)" width="800">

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

### QUORIX TV (`QTV`)

QUORIX TV (`QTV`) provides financial video discovery, an electronic program guide (EPG), and live/on-demand playback with ticker-linked market context.

- **Video Discovery**: Browse financial programming through a visual thumbnail grid or switch to the Electronic Program Guide (EPG) for a program-guide view of available broadcasts.
- **Ticker-Filtered Discovery**: Supports `QTV [TICKER]` (e.g., `QTV AAPL`, `QTVAAPL`, `QTV TSLA`) to filter financial video streams by security.
- **Integrated Playback**: Watch broadcasts alongside live market quotes and transcripts.

<table>
  <tr>
    <th align="center">THUMBNAIL VIEW</th>
    <th align="center">GUIDE / EPG VIEW</th>
  </tr>
  <tr>
    <td align="center"><img src="screenshots/qtv.png" alt="QUORIX TV (QTV) Thumbnail View" width="400"></td>
    <td align="center"><img src="screenshots/qtv-epg.png" alt="QUORIX TV (QTV) Guide / EPG View" width="400"></td>
  </tr>
</table>

---

### System Settings (`SETT`)

System Settings provides security-focused management of API integrations, connection diagnostics, and session credentials.

- **Credential Status Monitoring**: Inspect which API integrations are active, whether credentials originate from the server environment (`.env`) or session runtime memory, and check masked status indicators.
- **Runtime Key Configuration**: Add or update API credentials in server process memory without modifying files on disk. Runtime keys are never written to disk or browser storage and expire when the server process stops.
- **Environment Precedence**: Credentials defined in `.env` are protected by the backend and cannot be overwritten by runtime inputs.
- **Sidebar Navigation Customization**: Choose which terminal command buttons appear in the left sidebar, hiding commands you rarely use and keeping your most frequently accessed screens readily available for faster navigation.

<img src="screenshots/sett.png" alt="QUORIX System Settings (SETT)" width="800">

---

### Unusual Activity (`UA`)

The Unusual Activity workspace (`UA`) is a real-time US equity scanner powered by the **Alpaca Market Data API** that screens common stocks for intraday anomalies.

- **Price Momentum**: Identifies top intraday percentage gainers and losers, highlighting extreme breakouts and breakdowns.
- **Unusual Volume**: Compares real-time consolidated volume against each security's 20-day historical baseline.
- **Trade Activity**: Ranks equities by raw consolidated execution count to surface anomalous order velocity.
- **52-Week Highs / Lows**: Detects securities testing or breaking 52-week price ceilings and floors.
- **Interactive Screening & Navigation**: Supports ticker filtering (`UA <TICKER>`), minimum price floors, column sorting, and one-click ticker selection into `GP`, `DES`, or `NEWS`.

*Note: Screener feeds use consolidated SIP data where supported by your Alpaca subscription; real-time delivery and exhaustive universe coverage are not guaranteed. Configure Alpaca credentials in [System Settings (`SETT`)](#system-settings-sett) or see the [API Key Registration Guide](api-keys.md).*

<img src="screenshots/ua.png" alt="QUORIX Unusual Activity (UA)" width="800">
