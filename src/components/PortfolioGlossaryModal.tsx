import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Search, X } from 'lucide-react';
import { GP_GLOSSARY_TERMS, NEWS_GLOSSARY_TERMS } from '../utils/patternGlossary';
import { GlossaryPatternIllustration } from './GlossaryPatternIllustration';

export type TerminalGlossaryTermId =
  // Portfolio Risk Monitor terms
  | 'portfolio-overview'
  | 'portfolio-beta'
  | 'portfolio-volatility'
  | 'risk-assessment'
  | 'beta'
  | 'spy'
  | 'volatility'
  | 'max-drawdown'
  | 'hhi'
  | 'effective-holdings'
  | 'top-weight'
  | 'single-stock-vs-etf'
  | 'unrealized-pnl'
  | 'risk-share'
  | 'diversification-ratio'
  | 'correlation'
  | 'correlated-cluster'
  | 'unclassified'
  | 'leveraged-etf'
  | 'stress-test'
  | 'lookback'
  | 'form-13f'
  | 'institutional-accumulation'
  | 'relative-strength'
  | 'sector-momentum'
  | 'central-bank-rate'
  | 'fx-cross-rate'
  // Fundamentals terms
  | 'revenue'
  | 'net-income'
  | 'eps-diluted'
  | 'gross-margin'
  | 'operating-margin'
  | 'net-margin'
  | 'roe'
  | 'roic'
  | 'cfo'
  | 'capex'
  | 'fcf'
  | 'cash-and-equivalents'
  | 'total-debt'
  | 'current-ratio'
  | 'debt-to-equity'
  // Screener terms
  | 'scr-quality-growth-score'
  | 'scr-all-qualified'
  | 'scr-strict'
  | 'scr-fcf-margin'
  | 'scr-revenue-growth'
  | 'scr-roic'
  | 'scr-altman-z'
  | 'scr-percentile'
  | 'scr-factors-present'
  | 'scr-profitability-source'
  | 'scr-anomaly-flags'
  | 'scr-flag-spike'
  | 'scr-flag-turn'
  | 'scr-flag-net'
  | 'scr-period-end'
  // Graph Price (GP) terms
  | 'gp-hammer'
  | 'gp-inverted-hammer'
  | 'gp-hanging-man'
  | 'gp-shooting-star'
  | 'gp-bullish-engulfing'
  | 'gp-bearish-engulfing'
  | 'gp-morning-star'
  | 'gp-evening-star'
  | 'gp-three-white-soldiers'
  | 'gp-three-black-crows'
  | 'gp-double-top'
  | 'gp-double-bottom'
  | 'gp-triple-top'
  | 'gp-triple-bottom'
  | 'gp-head-and-shoulders'
  | 'gp-inverse-head-and-shoulders'
  | 'gp-rectangle'
  | 'gp-bias'
  | 'gp-preceding-trend'
  | 'gp-closed-bars-only'
  | 'gp-confirmation'
  | 'gp-atr'
  | 'gp-pattern-markers'
  | 'gp-pivot'
  | 'gp-neckline'
  | 'gp-forming-vs-confirmed'
  | 'gp-breakout'
  | string;

// Backward compatibility alias for PRM
export type PrmGlossaryTermId = TerminalGlossaryTermId;

export interface TerminalGlossaryEntry {
  id: TerminalGlossaryTermId;
  term: string;
  definition: string;
  formula?: string;
  interpretation?: readonly string[];
  goodBenchmark?: string;
  category?: 'PORTFOLIO' | 'DES' | 'FUNDAMENTALS' | 'SCREENER' | 'CANDLESTICK' | 'STRUCTURAL' | 'CONCEPT' | 'GP' | 'NEWS' | 'CORR' | 'HP' | 'ANR' | 'UA' | 'INST' | 'CRNC' | 'ECO' | 'POLY' | 'SETT' | 'HELP' | 'OPTIONS';
  screen?: 'PRM' | 'DES' | 'SCR' | 'GP' | 'NEWS' | 'CORR' | 'HP' | 'ANR' | 'UA' | 'INST' | 'CRNC' | 'ECO' | 'POLY' | 'SETT' | 'HELP' | 'OPTIONS';
}

export type PrmGlossaryEntry = TerminalGlossaryEntry;

export const TERMINAL_GLOSSARY_TERMS: readonly TerminalGlossaryEntry[] = [
  // OPTIONS terms
  {
    id: 'opt-spot',
    term: 'Spot',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'The current market price of the underlying stock. On options charts, the spot marker shows where that price falls among the strikes. It comes from the IEX feed, separate from the delayed option quotes.',
  },
  {
    id: 'opt-call',
    term: 'Call Option',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'A contract giving the buyer the right, but not the obligation, to buy 100 shares of the underlying equity at the strike price on or before expiration.',
  },
  {
    id: 'opt-put',
    term: 'Put Option',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'A contract giving the buyer the right, but not the obligation, to sell 100 shares of the underlying equity at the strike price on or before expiration.',
  },
  {
    id: 'opt-strike',
    term: 'Strike Price',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'The fixed price per share at which a call or put option can be exercised. Displayed in the center column of the chain table; QUORIX defaults to strikes within ±10% of spot.',
  },
  {
    id: 'opt-expiry',
    term: 'Expiry (Expiration Date)',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'The final date on which an option contract is valid. QUORIX calculates time-to-expiry against 16:00 America/New_York (EST/EDT aware); early-close days and late-closing ETF options (e.g. 16:15 ET) are not adjusted.',
  },
  {
    id: 'opt-dte',
    term: 'DTE (Days to Expiration)',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Calendar days remaining until the option expiration date. The OPTIONS screen defaults to the nearest expiration with DTE ≥ 1.',
  },
  {
    id: 'opt-bid',
    term: 'Bid',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Highest advertised price a buyer is currently quoting for a contract. Quotes with bid ≤ 0 are treated as unusable and excluded from mid-price, IV/Greeks fallback, and expected move calculations.',
  },
  {
    id: 'opt-ask',
    term: 'Ask',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Lowest advertised price a seller is currently quoting for a contract. Quotes with ask < bid (crossed) are treated as unusable and excluded from calculations.',
  },
  {
    id: 'opt-mid',
    term: 'Mid Price',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Midpoint between bid and ask: (bid + ask) / 2. Computed only for usable quotes (bid > 0 and ask ≥ bid); otherwise null (shown as —).',
    formula: '(bid + ask) / 2',
  },
  {
    id: 'opt-last',
    term: 'Last Price',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Price of the most recent reported trade for the contract on Alpaca’s indicative feed (15-minute delayed). Shown as — if no trade is reported.',
  },
  {
    id: 'opt-volume',
    term: 'Volume',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Number of contracts traded during the current Eastern Time session. Prior-session volume bars are flagged stale and displayed as — rather than counted as today’s volume.',
  },
  {
    id: 'opt-open-interest',
    term: 'Open Interest (OI)',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Total number of active, unclosed contracts outstanding as of the latest OCC report date (shown as "OI as of <date>"). Sourced from Alpaca /v2/options/contracts; missing OI stays null (—) and is never plotted or summed as 0.',
  },
  {
    id: 'opt-iv',
    term: 'Implied Volatility (IV)',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Market-implied annualized volatility backed out of the option price. When Alpaca does not supply IV, QUORIX computes a European Black-Scholes-Merton (BSM) fallback from usable mid quotes using hardcoded defaults (r = 4.0%, q = 0.0%) and marks computed values with a "c" superscript.',
  },
  {
    id: 'opt-delta',
    term: 'Delta',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Approximate change in an option’s price for a $1 move in the underlying stock (0 to 1 for calls, −1 to 0 for puts). Provider delta is used when available; otherwise computed via BSM from usable quotes and marked with a "c" superscript.',
  },
  {
    id: 'opt-gamma',
    term: 'Gamma',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Rate of change of delta for a $1 move in the underlying stock. Provider gamma is used when available; otherwise computed via BSM from usable quotes.',
  },
  {
    id: 'opt-theta',
    term: 'Theta',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Time decay of an option’s value. QUORIX expresses computed theta per calendar day (annualized BSM theta ÷ 365).',
  },
  {
    id: 'opt-vega',
    term: 'Vega',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Sensitivity of an option’s price to a 1 percentage point (0.01) change in implied volatility (BSM vega ÷ 100).',
  },
  {
    id: 'opt-moneyness',
    term: 'ATM / ITM / OTM',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Moneyness relative to spot price: ATM (At-the-Money) is the strike closest to spot (highlighted in the chain table); ITM (In-the-Money) has intrinsic value (call strike < spot, put strike > spot); OTM (Out-of-the-Money) has no intrinsic value.',
  },
  {
    id: 'opt-expected-move',
    term: 'Expected Move (Est.)',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Approximate ± dollar and % price range implied by the market through expiration. QUORIX uses the ATM straddle mid (call mid + put mid); returns — if either the ATM call or ATM put quote is unusable.',
    formula: 'call_mid + put_mid',
  },
  {
    id: 'opt-pc-ratios',
    term: 'Put/Call Ratios (Volume & OI)',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Total put volume ÷ call volume (today’s non-stale volume) and total put OI ÷ call OI. Hover or focus the ? tooltip for included/excluded contract counts. QUORIX shows "Low data" when fewer than half of contracts are included.',
  },
  {
    id: 'opt-iv-skew',
    term: 'IV Skew',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Implied volatility across strikes for a single expiration. QUORIX plots only usable quotes within ±10% of spot and breaks lines where data is missing.',
  },
  {
    id: 'opt-iv-term',
    term: 'IV Term Structure',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'ATM implied volatility plotted across upcoming expirations to show how expected volatility changes with time. Provider points appear in blue; computed BSM fallback points appear in amber.',
  },
  {
    id: 'opt-indicative-feed',
    term: 'Indicative Feed & Dashes (—)',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'QUORIX uses Alpaca’s free indicative options feed: quotes are indicative/modified and option trades are delayed 15 minutes, while underlying spot is a real-time IEX trade. Missing, stale, or unusable values always render as — (never 0).',
  },
  {
    id: 'opt-unusual-options',
    term: 'Unusual Options',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Flags tracked-equity option contracts with elevated today’s volume relative to open interest: Volume ≥ 1,000 AND Open Interest ≥ 100 AND Vol/OI ≥ 2.0x. Contracts with reported OI = 0 and Volume ≥ 1,000 are grouped separately as NEW. Missing (null) OI is never flagged and never NEW. Same-day (0DTE) expiries are excluded by default unless "Include 0DTE" is enabled.',
  },
  {
    id: 'opt-strategy-calc',
    term: 'Strategy Calculator',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Models covered calls, cash-secured puts, and vertical call/put spreads per contract (×100 shares) at expiration. Values exclude commissions, fees, slippage, dividends, and early assignment risk. Prefilled from the active option chain and editable by hand.',
  },
  {
    id: 'opt-expected-move-band',
    term: 'Expected-Move Band (GP & ASK)',
    category: 'OPTIONS',
    screen: 'OPTIONS',
    definition: 'Shows the market-implied ATM straddle range (spot ± (ATM call mid + ATM put mid)) on GP and in ASK answers. This reflects the size of the move priced in by the options market — it is not a directional forecast or guaranteed range.',
  },
  {
    id: 'hilo' as any,
    term: 'HILO',
    category: 'HILO' as any,
    definition: 'Market-breadth tool tracking how many eligible US stocks are making new 52-week highs or lows, using a 251-trading-session reference window.',
  },
  {
    id: 'market-breadth' as any,
    term: 'Market Breadth',
    category: 'HILO' as any,
    definition: 'How widely new highs and new lows are spread across stocks. It helps show whether market strength or weakness is shared by many stocks or concentrated in fewer names.',
  },
  {
    id: 'new-high' as any,
    term: 'New High',
    category: 'HILO' as any,
    definition: 'An intraday new high occurs when a stock\'s session high exceeds its highest intraday high over the prior 251 trading sessions. A closing new high occurs when its session close exceeds its highest close over those sessions.',
  },
  {
    id: 'new-low' as any,
    term: 'New Low',
    category: 'HILO' as any,
    definition: 'An intraday new low occurs when a stock\'s session low falls below its lowest intraday low over the prior 251 trading sessions. A closing new low occurs when its session close falls below its lowest close over those sessions.',
  },
  {
    id: 'net-new-highs' as any,
    term: 'Net New Highs',
    category: 'HILO' as any,
    definition: 'The number of new highs minus the number of new lows for a session. A positive value means highs outnumber lows; a negative value means lows outnumber highs.',
  },
  {
    id: 'approaching-high' as any,
    term: 'Approaching High',
    category: 'HILO' as any,
    definition: 'A stock whose close is within 3% of its highest price reference from the prior 251 trading sessions, without making a new intraday high that day.',
  },
  {
    id: 'approaching-low' as any,
    term: 'Approaching Low',
    category: 'HILO' as any,
    definition: 'A stock whose close is within 3% of its lowest price reference from the prior 251 trading sessions, without making a new intraday low that day.',
  },
  {
    id: '52-week-high' as any,
    term: '52-Week High',
    category: 'HILO' as any,
    definition: 'The highest price reference over the prior 251 trading sessions, excluding the current session. Intraday comparisons use prior intraday highs; closing comparisons use prior closes.',
  },
  {
    id: '52-week-low' as any,
    term: '52-Week Low',
    category: 'HILO' as any,
    definition: 'The lowest price reference over the prior 251 trading sessions, excluding the current session. Intraday comparisons use prior intraday lows; closing comparisons use prior closes.',
  },
  {
    id: 'trading-session' as any,
    term: 'Trading Session',
    category: 'HILO' as any,
    definition: 'A market trading day. HILO\'s 251-session reference window and 20-, 50-, and 200-session moving averages count trading sessions rather than calendar days.',
  },
  {
    id: 'evaluated-stocks' as any,
    term: 'Evaluated Stocks',
    category: 'HILO' as any,
    definition: 'Eligible stocks with sufficient prior trading history and valid current-session price data that can be included in HILO\'s calculations.',
  },
  {
    id: 'data-coverage' as any,
    term: 'Data Coverage',
    category: 'HILO' as any,
    definition: 'The percentage of stocks with at least 251 prior trading sessions that were successfully evaluated. Calculated as evaluated stocks divided by stocks with sufficient history.',
  },
  {
    id: 'sector-participation' as any,
    term: 'Sector Participation',
    category: 'HILO' as any,
    definition: 'A breakdown of HILO new-high and new-low activity across its Yahoo Finance-derived sector categories.',
  },
  {
    id: 'unclassified' as any,
    term: 'Unclassified',
    category: 'HILO' as any,
    definition: 'Eligible stocks for which no sector assignment is available.',
  },
  {
    id: 'moving-average' as any,
    term: 'Moving Average',
    category: 'HILO' as any,
    definition: 'A rolling average of daily net new highs over 20, 50, or 200 usable trading sessions. It helps show whether breadth is improving or weakening over time.',
  },
  // --- PRM OVERVIEW TERMS ---
  {
    id: 'portfolio-overview',
    term: 'Portfolio Overview',
    category: 'PORTFOLIO',
    definition:
      'Consolidated summary of portfolio market valuation, cash vs. invested exposure, historical volatility, beta vs. SPY, concentration (HHI), and transparent rule-based risk assessment.',
  },
  {
    id: 'portfolio-beta',
    term: 'Portfolio Beta',
    category: 'PORTFOLIO',
    definition:
      'Historical covariance-based sensitivity of weighted portfolio returns (including cash at 0% beta) against SPY over the active lookback window.',
  },
  {
    id: 'portfolio-volatility',
    term: 'Portfolio Volatility',
    category: 'PORTFOLIO',
    definition:
      'Annualized portfolio standard deviation computed via the full weight-covariance matrix, accounting for cross-asset correlations rather than averaging individual holding volatilities.',
  },
  // --- GRAPH PRICE (GP) TERMS ---
  ...GP_GLOSSARY_TERMS.map((t) => ({
    ...t,
    screen: 'GP' as const,
  })),
  // --- NEWS HUB (NEWS) TERMS ---
  ...NEWS_GLOSSARY_TERMS.map((t) => ({
    ...t,
    category: 'NEWS' as const,
    screen: 'NEWS' as const,
  })),
  // --- CORRELATION (CORR) TERMS ---
  {
    id: 'corr-matrix',
    term: 'Correlation Matrix',
    definition: 'Measures pairwise return correlation (-1.00 to +1.00) across selected equities, ETFs, or benchmarks over the chosen lookback window.',
    category: 'CORR',
    screen: 'CORR',
  },
  // --- HISTORICAL PRICES (HP) TERMS ---
  {
    id: 'hp-ohlcv',
    term: 'Historical OHLCV',
    definition: 'Daily Open, High, Low, Close, and Volume price history for the active ticker.',
    category: 'HP',
    screen: 'HP',
  },
  {
    id: 'hp-earnings-date',
    term: 'EARNINGS DATE',
    definition: "Indicates the date of a company's earnings announcement on the historical price chart.",
    category: 'HP',
    screen: 'HP',
  },
  // --- ANALYST RATINGS (ANR) TERMS ---
  {
    id: 'anr-consensus',
    term: 'Analyst Consensus & Price Targets',
    definition: 'Aggregated Buy/Hold/Sell ratings and analyst price targets (Low, Mean, High) relative to the current share price.',
    category: 'ANR',
    screen: 'ANR',
  },
  {
    id: 'anr-margin-efficiency',
    term: 'Margin Efficiency',
    definition:
      'Measures how effectively a company converts revenue into profit at different stages of its business. Gross Margin measures the percentage of revenue remaining after direct costs of producing goods or delivering services. Operating Margin measures the percentage of revenue remaining after operating expenses, including research and development, sales, marketing, and administration.',
    interpretation: [
      'Higher margins generally indicate stronger pricing power, cost control, and operating efficiency.',
      'A smaller gap between Gross Margin and Operating Margin generally indicates that less gross profit is consumed by operating expenses.',
      'Declining margins can indicate rising costs, competitive pressure, or deteriorating operating efficiency.',
    ],
    goodBenchmark:
      'Higher and stable or expanding margins are generally favorable. Appropriate benchmarks vary substantially by industry and business model. Compare companies against industry peers and their own historical performance.',
    category: 'ANR',
    screen: 'ANR',
  },
  {
    id: 'anr-revenue-growth-yoy',
    term: 'Revenue Growth (YoY)',
    definition:
      "Measures the percentage increase or decrease in a company's revenue compared with the same period one year earlier.",
    interpretation: [
      'Positive growth indicates expanding sales.',
      'Accelerating growth can indicate increasing demand, market share gains, or successful product expansion.',
      'Slowing growth can signal market saturation, competitive pressure, or weakening demand.',
      'Negative growth indicates declining revenue.',
    ],
    goodBenchmark:
      'Consistent, sustainable revenue growth is generally favorable. Double-digit annual growth is often attractive, although expectations differ considerably between industries and company maturity levels. Growth should be evaluated alongside profitability and cash flow.',
    category: 'ANR',
    screen: 'ANR',
  },
  {
    id: 'anr-earnings-growth-yoy',
    term: 'Earnings Growth (YoY)',
    definition:
      "Measures the percentage increase or decrease in a company's earnings compared with the same period one year earlier.",
    interpretation: [
      'Positive earnings growth indicates improving profitability.',
      'Earnings growing faster than revenue can indicate improving operating leverage and efficiency.',
      'Earnings growing more slowly than revenue can indicate rising costs or margin pressure.',
      'Negative earnings growth indicates declining profitability.',
    ],
    goodBenchmark:
      'Sustained earnings growth supported by revenue growth and operating cash flow is generally favorable. Be cautious when earnings growth is driven primarily by one-time gains, accounting adjustments, or unusually low prior-year earnings.',
    category: 'ANR',
    screen: 'ANR',
  },
  {
    id: 'anr-gross-margin',
    term: 'Gross Margin',
    definition:
      'The percentage of revenue remaining after subtracting the direct costs associated with producing goods or delivering services.',
    formula: 'Gross Profit / Revenue × 100',
    interpretation: [
      'Higher gross margins generally indicate pricing power, efficient production, or a favorable business model.',
    ],
    goodBenchmark:
      'Higher and stable or expanding gross margins are generally favorable. Compare against competitors in the same industry rather than applying one universal threshold.',
    category: 'ANR',
    screen: 'ANR',
  },
  {
    id: 'anr-operating-margin',
    term: 'Operating Margin',
    definition:
      'The percentage of revenue remaining after subtracting both direct costs and operating expenses.',
    formula: 'Operating Income / Revenue × 100',
    interpretation: [
      'Operating Margin shows how efficiently management runs the core business before interest and taxes.',
      'Higher operating margins generally indicate better cost management and stronger operating efficiency.',
    ],
    goodBenchmark:
      'Consistently positive and expanding operating margins are generally favorable. Compare against industry peers and historical results. Negative or declining operating margins deserve further investigation.',
    category: 'ANR',
    screen: 'ANR',
  },
  {
    id: 'anr-operating-margin-vs-growth',
    term: 'Operating Margin vs. Growth',
    definition:
      "Evaluates the relationship between a company's revenue expansion and its ability to maintain or improve operating profitability.",
    interpretation: [
      'High growth + expanding margins: Particularly attractive combination. The company is growing while improving efficiency.',
      'High growth + declining margins: Growth may be coming at the expense of profitability.',
      'Low growth + expanding margins: The company may be prioritizing efficiency and profitability over expansion.',
      'Low growth + declining margins: Potential warning sign that the business is weakening.',
    ],
    goodBenchmark:
      'Ideally, a company demonstrates sustainable revenue growth alongside stable or expanding operating margins. However, younger companies may intentionally sacrifice near-term margins to fund expansion. Evaluate whether that investment is translating into durable growth and a credible path to profitability.',
    category: 'ANR',
    screen: 'ANR',
  },
  {
    id: 'anr-forward-pe',
    term: 'Forward P/E',
    definition:
      "Forward Price-to-Earnings ratio compares a company's current share price with its estimated earnings per share over the next 12 months.",
    formula: 'Current Share Price / Estimated Forward EPS',
    interpretation: [
      'Lower Forward P/E means investors are paying less for each dollar of expected future earnings.',
      'Higher Forward P/E means investors are paying more for expected future earnings.',
      'A high multiple may be justified by strong expected growth and profitability.',
      'A low multiple may indicate an undervalued opportunity or reflect deteriorating business prospects.',
    ],
    goodBenchmark:
      'There is no universally ideal Forward P/E. A lower multiple relative to comparable companies can indicate attractive valuation, provided earnings estimates are credible and business fundamentals remain healthy. Always compare against industry peers, historical valuation, expected earnings growth, and earnings quality/financial stability. A low Forward P/E alone does not make a stock a good investment.',
    category: 'ANR',
    screen: 'ANR',
  },
  // --- UNUSUAL ACTIVITY (UA) TERMS ---
  {
    id: 'ua-signals',
    term: 'Unusual Activity',
    definition: 'Highlights abnormal volume spikes, price moves, or notable options/flow activity relative to recent baselines.',
    category: 'UA',
    screen: 'UA',
  },
  // --- INSTITUTIONAL (INST) TERMS ---
  {
    id: 'inst-holdings',
    term: 'Institutional Ownership & 13F',
    definition: 'Tracks top institutional holders, quarterly 13F position changes, and congressional/insider disclosures.',
    category: 'INST',
    screen: 'INST',
  },
  // --- CURRENCIES (CRNC) TERMS ---
  {
    id: 'crnc-fx',
    term: 'FX Cross Rates',
    definition: 'Live and historical foreign exchange spot rates across major global currency pairs.',
    category: 'CRNC',
    screen: 'CRNC',
  },
  // --- ECONOMIC CALENDAR (ECO) TERMS ---
  {
    id: 'eco-releases',
    term: 'Macro Economic Releases',
    definition: 'Scheduled macroeconomic indicators (CPI, PPI, NFP, FOMC, GDP) with Actual, Consensus, and Prior values.',
    category: 'ECO',
    screen: 'ECO',
  },
  // --- PREDICTION MARKETS (POLY) TERMS ---
  {
    id: 'poly-markets',
    term: 'Prediction Market Probabilities',
    definition: 'Implied event probabilities derived from Polymarket contract prices across macro, policy, and market-moving events.',
    category: 'POLY',
    screen: 'POLY',
  },
  // --- SETTINGS (SETT) TERMS ---
  {
    id: 'sett-preferences',
    term: 'Terminal Settings',
    definition: 'Configures workspace preferences, display options, and data source behavior.',
    category: 'SETT',
    screen: 'SETT',
  },
  // --- HELP (HELP) TERMS ---
  {
    id: 'help-commands',
    term: 'Terminal Commands',
    definition: 'Reference for QUORIX command-bar navigation (e.g., GP AAPL, NEWS, CORR, PRM, DES, SCR).',
    category: 'HELP',
    screen: 'HELP',
  },
  // --- SCREENER TERMS ---
  {
    id: 'scr-quality-growth-score',
    term: 'Quality Growth Score',
    definition:
      'Equally weighted average (0-100) of four fundamental factor percentiles: Free Cash Flow Margin, YoY Revenue Growth, Return on Invested Capital (ROIC), and Altman Z-Score. Missing non-FCF factors receive a neutral imputation of 50.0.',
    category: 'SCREENER',
  },
  {
    id: 'scr-all-qualified',
    term: 'ALL QUALIFIED',
    definition:
      'Shows companies that pass the profitability qualification and have enough available data to receive a valid score. Companies may have either 3/4 or 4/4 scoring factors present.',
    category: 'SCREENER',
  },
  {
    id: 'scr-strict',
    term: 'STRICT 4/4',
    definition:
      'Shows only companies with all four scoring factors available: FCF Margin, Revenue Growth, ROIC, and Altman Z. No factor is missing or assigned a neutral percentile.',
    category: 'SCREENER',
  },
  {
    id: 'scr-fcf-margin',
    term: 'FCF Margin',
    definition:
      'Free Cash Flow (Operating Cash Flow minus Capital Expenditures) divided by Total Revenue for the trailing fiscal year. Mandatory screening factor reflecting cash generation per dollar of revenue.',
    category: 'SCREENER',
  },
  {
    id: 'scr-revenue-growth',
    term: 'Revenue Growth (YoY)',
    definition:
      'Year-over-year percentage change in total recognized revenues compared to the prior fiscal year, measuring top-line expansion trajectory.',
    category: 'SCREENER',
  },
  {
    id: 'scr-roic',
    term: 'ROIC (Return on Invested Capital)',
    definition:
      'Operating income (or NOPAT proxy) divided by invested capital (Total Equity plus Long-Term Debt minus Cash), measuring capital deployment efficiency.',
    category: 'SCREENER',
  },
  {
    id: 'scr-altman-z',
    term: 'Altman Z-Score',
    definition:
      'Credit-strength metric assessing financial health and insolvency distance calculated using book-value equity. Capped at 4.0 during composite percentile scoring to prevent extreme values from distorting rankings.',
    category: 'SCREENER',
  },
  {
    id: 'scr-percentile',
    term: 'Factor Percentile',
    definition:
      'Rank-order position of a company on a 0.0 to 100.0 scale for a specific factor. For example, a percentile of 98th means the company scored better than about 98% of the companies the screener ranks.',
    category: 'SCREENER',
  },
  {
    id: 'scr-factors-present',
    term: 'Factors Present',
    definition:
      'Shows how many of the 4 screening factors are available for the company. Companies with all 4 factors show "4/4". Companies with 3 factors show "3/4", where the single missing factor is counted as a neutral 50th percentile in the composite score.',
    category: 'SCREENER',
  },
  {
    id: 'scr-flag-spike',
    term: 'SPIKE (Revenue Spike)',
    definition:
      'Revenue grew more than 500% year over year. This often comes from a very small starting point or a one-time payment, so check the financial statements before relying on the growth rate.',
    category: 'SCREENER',
  },
  {
    id: 'scr-flag-turn',
    term: 'TURN (Turned Profitable)',
    definition:
      'Turned profitable: operating margin was negative in the prior fiscal year and positive in this one, so growth and margin figures may look stronger than the company\'s longer record.',
    category: 'SCREENER',
  },
  {
    id: 'scr-flag-net',
    term: 'NET (Net Margin Fallback)',
    definition:
      'Operating margin is not reported for this company, so profitability was confirmed using net margin instead.',
    category: 'SCREENER',
  },
  {
    id: 'scr-period-end',
    term: 'Period End / Filing Recency',
    definition:
      'The balance sheet / fiscal period end date of the annual 10-K filing used for scoring. Statements older than 12 months display a warning indicator reflecting potential filing staleness.',
    category: 'SCREENER',
  },

  // --- FUNDAMENTALS TERMS ---
  {
    id: 'revenue',
    term: 'Revenue (Total Top-Line)',
    definition:
      'Total recognized gross sales or operating turnover from goods delivered and services rendered during the period, before deducting cost of goods sold or operating expenses.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'net-income',
    term: 'Net Income (Bottom-Line Profit)',
    definition:
      'Final accounting profit after all operating expenses, cost of sales, interest burden, depreciation, non-operating items, and corporate income taxes have been fully subtracted.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'eps-diluted',
    term: 'Diluted EPS',
    definition:
      'Net income attributable to common shareholders divided by the weighted-average diluted share count, reflecting full potential conversion of convertible debt, stock options, and warrants.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'gross-margin',
    term: 'Gross Margin',
    definition:
      'Gross profit expressed as a percentage of total revenue ([Revenue - Cost of Goods Sold] / Revenue). Highlights production pricing power and direct inventory cost efficiency.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'operating-margin',
    term: 'Operating Margin',
    definition:
      'Operating income (EBIT) as a percentage of revenue. Measures core operational profitability before financing structure (interest) and government taxation.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'net-margin',
    term: 'Net Profit Margin',
    definition:
      'Net income divided by total revenue. Measures the percentage of each dollar of sales that directly transforms into bottom-line profit for equity owners.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'roe',
    term: 'Return on Equity (ROE)',
    definition:
      'Net income divided by average stockholders’ equity. Measures how efficiently corporate management deploys shareholders’ contributed capital and retained earnings.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'roic',
    term: 'Return on Invested Capital (ROIC)',
    definition:
      'Net Operating Profit After Tax (NOPAT) divided by total invested capital (Debt + Equity - Cash). Gauges true business economic returns independent of financial leverage.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'cfo',
    term: 'Operating Cash Flow (CFO)',
    definition:
      'Net cash generated directly by the company’s core business operations, adjusting accounting net income for non-cash expenses (D&A) and working capital swings.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'capex',
    term: 'Capital Expenditures (CapEx)',
    definition:
      'Cash deployed to acquire, upgrade, or sustain physical capital assets, such as property, plant, machinery, data centers, and industrial facilities.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'fcf',
    term: 'Free Cash Flow (FCF)',
    definition:
      'Operating Cash Flow minus Capital Expenditures. The discretionary cash buffer available to repay lenders, pay cash dividends, repurchase stock, or fund acquisitions.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'cash-and-equivalents',
    term: 'Cash & Short-Term Equivalents',
    definition:
      'Highly liquid balance sheet assets, including bank currency deposits, Treasury bills, money market funds, and commercial paper with maturities under 90 days.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'total-debt',
    term: 'Total Debt (Short + Long-Term)',
    definition:
      'Combined interest-bearing obligations of the firm, encompassing short-term credit facilities, current debt maturities, and long-term senior/subordinated notes and bonds.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'current-ratio',
    term: 'Current Ratio',
    definition:
      'Current assets divided by current liabilities. A standard short-term liquidity gauge measuring the ability to settle obligations due within twelve months.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'debt-to-equity',
    term: 'Debt-to-Equity Ratio',
    definition:
      'Total debt divided by total stockholders’ equity. Measures corporate financial leverage and balance sheet risk relative to contributed equity capital.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'sbc-stock-based-compensation',
    term: 'SBC (Stock-Based Compensation)',
    definition:
      'Compensation paid to employees through equity awards such as stock options and restricted stock units. It is a non-cash expense but can contribute to shareholder dilution.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'dividends-paid',
    term: 'Dividends Paid',
    definition:
      'Company-wide cash distributions paid to shareholders (not dividends per share). The provider reports cash outflows as negative values, so the Capital Returns chart negates them for display.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'share-repurchases',
    term: 'Share Repurchases',
    definition:
      'Company-wide cash spent buying back the company’s own shares. The provider reports cash outflows as negative values, so the Capital Returns chart negates them for display.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'dividend-per-share-dps',
    term: 'Dividend Per Share (DPS)',
    definition:
      'Total cash dividends paid per share in a calendar year, grouped by ex-dividend date and including special dividends. Split-adjusted for historical comparability.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'dividend-growth-yoy',
    term: 'Dividend Growth (YoY)',
    definition:
      'Year-over-year percentage change in annual Dividend Per Share between consecutive completed calendar years. Partial current-year (YTD) totals and zero prior years are excluded.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'diluted-weighted-average-shares',
    term: 'Diluted Weighted-Average Shares',
    definition:
      'Average number of shares outstanding over a fiscal year including potentially dilutive securities such as options and RSUs. Diluted minus Basic is a weighted-average count difference, not actual shares issued or realized dilution. Older years are hidden when share counts are not comparable across periods. Reflects the combined effect of multiple equity activities.',
    category: 'FUNDAMENTALS',
  },
  {
    id: 'yoy-change-diluted-shares',
    term: 'Year-over-Year Change in Diluted Shares',
    definition:
      'Percentage change in annual diluted weighted-average shares between consecutive fiscal years. Share-count changes can reflect multiple forms of equity activity and do not independently prove buybacks, issuance, or SBC.',
    category: 'FUNDAMENTALS',
  },

  // --- DES OVERVIEW TERMS ---
  {
    id: 'des-market-cap',
    term: 'Market Capitalization',
    definition:
      'Total equity market value of a company’s outstanding shares, calculated as share price multiplied by shares outstanding.',
    category: 'DES',
  },
  {
    id: 'des-enterprise-value',
    term: 'Enterprise Value',
    definition:
      'Total value of a company’s operating business: market capitalization plus total debt minus cash and short-term equivalents.',
    category: 'DES',
  },
  {
    id: 'des-trailing-pe',
    term: 'Trailing P/E',
    definition:
      'Share price divided by trailing twelve-month diluted earnings per share. Reflects how much investors pay for past annual earnings.',
    category: 'DES',
  },
  {
    id: 'des-forward-pe',
    term: 'Forward P/E',
    definition:
      'Share price divided by estimated next-twelve-month earnings per share. Based on consensus analyst projections rather than reported results.',
    category: 'DES',
  },
  {
    id: 'des-price-to-sales',
    term: 'Price-to-Sales',
    definition:
      'Market capitalization divided by trailing twelve-month total revenue. Useful for comparing valuation across companies with differing profit margins.',
    category: 'DES',
  },
  {
    id: 'des-price-to-book',
    term: 'Price-to-Book',
    definition:
      'Share price divided by book value of equity per share. Compares market valuation to net accounting asset value.',
    category: 'DES',
  },
  {
    id: 'des-dividend-yield',
    term: 'Dividend Yield',
    definition:
      'Annualized dividend per share divided by current share price, expressed as a percentage. Indicates cash income relative to price.',
    category: 'DES',
  },
  {
    id: 'des-revenue-growth',
    term: 'Revenue Growth (YoY)',
    definition:
      'Year-over-year percentage change in total recognized revenue compared with the prior corresponding period.',
    category: 'DES',
  },

  // --- PORTFOLIO RISK MONITOR TERMS ---
  {
    id: 'risk-assessment',
    term: 'Risk Assessment',
    definition:
      'Overall rule-based rating (Low, Moderate, Elevated, or High) summarizing concentration, volatility, beta, and correlation risk across the portfolio.',
    category: 'PORTFOLIO',
  },
  {
    id: 'beta',
    term: 'Beta (vs SPY)',
    definition:
      'Measures how strongly portfolio returns move relative to the S&P 500. A beta of 3.0 means the portfolio has historically moved about 3x as much as the S&P 500.',
    category: 'PORTFOLIO',
  },
  {
    id: 'spy',
    term: 'SPY',
    definition:
      'Ticker symbol for the SPDR S&P 500 ETF, used as the broad U.S. stock market benchmark for beta and market-shock scenarios.',
    category: 'PORTFOLIO',
  },
  {
    id: 'volatility',
    term: 'Volatility (annualized)',
    definition:
      'Measures how widely portfolio returns swing over the lookback window, scaled to a full trading year (252 days) using how holdings move together.',
    category: 'PORTFOLIO',
  },
  {
    id: 'max-drawdown',
    term: 'Max Drawdown',
    definition:
      'The largest peak-to-trough percentage decline the portfolio would have experienced over the selected lookback window at current weights.',
    category: 'PORTFOLIO',
  },
  {
    id: 'hhi',
    term: 'HHI (Herfindahl-Hirschman Index)',
    definition:
      'A concentration score from 0 to 10,000 equal to the sum of squared percentage weights, where higher numbers mean more capital is packed into fewer holdings.',
    category: 'PORTFOLIO',
  },
  {
    id: 'effective-holdings',
    term: 'Effective Holdings',
    definition:
      'The number of equal-weight positions that would match your portfolio concentration (1 / Σw²), showing how concentrated the portfolio actually behaves.',
    category: 'PORTFOLIO',
  },
  {
    id: 'top-weight',
    term: 'Top 5 / Top 10 Weight',
    definition:
      'The combined share of total portfolio value concentrated in your 5 or 10 largest positions.',
    category: 'PORTFOLIO',
  },
  {
    id: 'single-stock-vs-etf',
    term: 'Single-Stock vs ETF Exposure',
    definition:
      'Splits portfolio weight between individual company stocks and pooled ETFs or funds to distinguish company-specific risk from fund exposure.',
    category: 'PORTFOLIO',
  },
  {
    id: 'unrealized-pnl',
    term: 'Unrealized P&L',
    definition:
      'Paper gain or loss on open holdings, calculated as current market value minus total entered cost basis.',
    category: 'PORTFOLIO',
  },
  {
    id: 'risk-share',
    term: 'Risk Share',
    definition:
      'Each holding’s percentage contribution to total portfolio volatility, factoring in both position size and how closely it moves with the rest of the portfolio.',
    category: 'PORTFOLIO',
  },
  {
    id: 'diversification-ratio',
    term: 'Diversification Ratio',
    definition:
      'Compares the weighted average volatility of individual holdings to total portfolio volatility; values above 1.0x mean imperfect correlations are smoothing swings.',
    category: 'PORTFOLIO',
  },
  {
    id: 'correlation',
    term: 'Correlation (r)',
    definition:
      'A score from -1.00 to +1.00 showing how closely two holdings move together day to day, where +1.00 means lockstep movement and negative values offset each other.',
    category: 'PORTFOLIO',
  },
  {
    id: 'correlated-cluster',
    term: 'Correlated Cluster',
    definition:
      'A group of holdings whose daily returns all move closely together above your high-correlation threshold, creating overlapping risk across multiple tickers.',
    category: 'PORTFOLIO',
  },
  {
    id: 'unclassified',
    term: 'Unclassified (Broad ETF / Fund)',
    definition:
      'Multi-sector funds, bond ETFs, leveraged products, or securities without a single GICS sector assignment, kept separate rather than forcing an inaccurate sector.',
    category: 'PORTFOLIO',
  },
  {
    id: 'leveraged-etf',
    term: 'Leveraged ETF',
    definition:
      'A fund built to deliver a daily multiple (such as 2x or 3x) of an underlying stock or index; several holdings can be 2x leveraged funds, which is why their beta and volatility are very high.',
    category: 'PORTFOLIO',
  },
  {
    id: 'stress-test',
    term: 'Stress Test',
    definition:
      'A hypothetical what-if scenario applying a historic market crisis or macro shock to current portfolio weights to project estimated portfolio impact.',
    category: 'PORTFOLIO',
  },
  {
    id: 'lookback',
    term: 'Lookback Window',
    definition:
      'The historical trading period (30D, 90D, or 1Y) used to calculate volatility, beta, and pairwise correlations from daily closing prices.',
    category: 'PORTFOLIO',
  },
  {
    id: 'form-13f',
    term: 'SEC Form 13F',
    definition:
      'A mandatory quarterly filing submitted by institutional investment managers with over $100M in qualifying U.S. equity assets under management, disclosing long equity holdings.',
    category: 'PORTFOLIO',
  },
  {
    id: 'institutional-accumulation',
    term: 'Institutional Accumulation',
    definition:
      'Net institutional share buying or position additions across large investment managers over the latest reported filing quarter.',
    category: 'PORTFOLIO',
  },
  {
    id: 'relative-strength',
    term: 'Relative Strength (RSI)',
    definition:
      'A momentum oscillator comparing recent gains to recent losses over a rolling window (commonly 14 periods) on a scale from 0 to 100.',
    category: 'PORTFOLIO',
  },
  {
    id: 'sector-momentum',
    term: 'Sector Momentum',
    definition:
      'Performance and relative return trajectory of GICS industry sectors over rolling timeframes to detect sector rotation patterns.',
    category: 'PORTFOLIO',
  },
  {
    id: 'central-bank-rate',
    term: 'Central Bank Policy Rate',
    definition:
      'Target policy benchmark rate set by monetary authorities (such as the Federal Reserve’s Fed Funds target range) anchoring short-term borrowing costs.',
    category: 'PORTFOLIO',
  },
  {
    id: 'fx-cross-rate',
    term: 'FX Cross Rate',
    definition:
      'The exchange rate between two international currencies expressed without directly quoting the U.S. dollar as the base or quote unit.',
    category: 'PORTFOLIO',
  },
];

export const PRM_GLOSSARY_TERMS = TERMINAL_GLOSSARY_TERMS;

export type TerminalGlossaryCode =
  | 'GP'
  | 'NEWS'
  | 'CORR'
  | 'PRM'
  | 'HP'
  | 'DES'
  | 'FND'
  | 'ANR'
  | 'UA'
  | 'INST'
  | 'SCR'
  | 'CRNC'
  | 'ECO'
  | 'HILO'
  | 'POLY'
  | 'SETT'
  | 'OPTIONS'
  | 'HELP';

export interface TerminalGlossaryTabConfig {
  code: TerminalGlossaryCode;
  category?: TerminalGlossaryEntry['category'];
}

export const TERMINAL_GLOSSARY_TABS: readonly TerminalGlossaryTabConfig[] = ([
  { code: 'GP', category: 'GP' },
  { code: 'HILO', category: 'HILO' as any },
  { code: 'NEWS', category: 'NEWS' },
  { code: 'CORR', category: 'CORR' },
  { code: 'PRM', category: 'PORTFOLIO' },
  { code: 'HP', category: 'HP' },
  { code: 'DES', category: 'DES' },
  { code: 'FND', category: 'FUNDAMENTALS' },
  { code: 'ANR', category: 'ANR' },
  { code: 'UA', category: 'UA' },
  { code: 'INST', category: 'INST' },
  { code: 'OPTIONS', category: 'OPTIONS' },
  { code: 'SCR', category: 'SCREENER' },
  { code: 'CRNC', category: 'CRNC' },
  { code: 'ECO', category: 'ECO' },
  { code: 'POLY', category: 'POLY' },
  { code: 'SETT', category: 'SETT' },
  { code: 'HELP', category: 'HELP' },
] as TerminalGlossaryTabConfig[]).sort((a, b) => a.code.localeCompare(b.code));

const SCREEN_TO_GLOSSARY_MAP: Record<string, TerminalGlossaryCode> = {
  GP: 'GP',
  NEWS: 'NEWS',
  'NEWS HUB': 'NEWS',
  QTV: 'NEWS',
  CORR: 'CORR',
  PRM: 'PRM',
  PORTFOLIO: 'PRM',
  HP: 'HP',
  DES: 'DES',
  FND: 'FND',
  FUNDAMENTALS: 'FND',
  ANR: 'ANR',
  UA: 'UA',
  INST: 'INST',
  OPTIONS: 'OPTIONS',
  OMON: 'OPTIONS',
  SCR: 'SCR',
  SCREENER: 'SCR',
  CRNC: 'CRNC',
  ECO: 'ECO',
  HILO: 'HILO',
  POLY: 'POLY',
  SETT: 'SETT',
  HELP: 'HELP',
};

export function resolveGlossaryCode(screen?: string): TerminalGlossaryCode {
  const key = (screen || '').trim().toUpperCase();
  return SCREEN_TO_GLOSSARY_MAP[key] || 'GP';
}

export function resolveGlossaryCodeForView(
  activeScreen?: string,
  activeDesTab?: 'OVERVIEW' | 'FUNDAMENTALS'
): TerminalGlossaryCode {
  const key = (activeScreen || '').trim().toUpperCase();
  if (key === 'DES' && activeDesTab === 'FUNDAMENTALS') {
    return 'FND';
  }
  return resolveGlossaryCode(key);
}

export interface TerminalGlossaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTermId?: TerminalGlossaryTermId | null;
  initialQuery?: string;
  initialCode?: TerminalGlossaryCode;
  title?: string;
  subtitle?: string;
  categoryFilter?: 'PORTFOLIO' | 'FUNDAMENTALS' | 'SCREENER' | 'GP';
}

export type PortfolioGlossaryModalProps = TerminalGlossaryModalProps;

export const TerminalGlossaryModal: React.FC<TerminalGlossaryModalProps> = ({
  isOpen,
  onClose,
  initialTermId = null,
  initialQuery = '',
  initialCode,
  title,
  subtitle,
  categoryFilter,
}) => {
  // Determine initial selected tab:
  // 1. Explicit initialCode prop if provided
  // 2. Derive from categoryFilter if provided ('PORTFOLIO' -> 'PRM', 'FUNDAMENTALS' -> 'DES', 'SCREENER' -> 'SCR', 'GP' -> 'GP')
  // 3. Derive from initialTermId if provided
  // 4. Fallback to 'PRM'
  const determineInitialCode = (): TerminalGlossaryCode => {
    if (initialCode) return initialCode;
    if (categoryFilter === 'FUNDAMENTALS') return 'DES';
    if (categoryFilter === 'SCREENER') return 'SCR';
    if (categoryFilter === 'GP') return 'GP';
    if (initialTermId) {
      const termEntry = TERMINAL_GLOSSARY_TERMS.find((t) => t.id === initialTermId);
      if (termEntry?.screen) {
        return termEntry.screen;
      }
      if (termEntry?.category) {
        const matchingTab = TERMINAL_GLOSSARY_TABS.find((tab) => tab.category === termEntry.category);
        if (matchingTab) return matchingTab.code;
      }
    }
    return 'PRM';
  };

  const [activeCode, setActiveCode] = useState<TerminalGlossaryCode>(determineInitialCode);
  const [query, setQuery] = useState<string>('');
  const [highlightedId, setHighlightedId] = useState<TerminalGlossaryTermId | null>(null);
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const tabpanelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  // When modal opens or initial props change, sync active tab and clear query/highlight
  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setHighlightedId(null);
      return;
    }

    // Set initial tab based on caller context
    const code = determineInitialCode();
    setActiveCode(code);
    setQuery('');

    if (initialTermId) {
      // If an initial term was provided, ensure the tab containing that term is active
      const termEntry = TERMINAL_GLOSSARY_TERMS.find((t) => t.id === initialTermId);
      if (termEntry?.screen) {
        setActiveCode(termEntry.screen);
      } else if (termEntry?.category) {
        const matchingTab = TERMINAL_GLOSSARY_TABS.find((tab) => tab.category === termEntry.category);
        if (matchingTab) {
          setActiveCode(matchingTab.code);
        }
      }

      setHighlightedId(initialTermId);
      const timer = setTimeout(() => {
        if (tabpanelRef.current) {
          tabpanelRef.current.scrollTop = 0;
        }
      }, 40);
      return () => clearTimeout(timer);
    } else {
      setHighlightedId(null);
      const timer = setTimeout(() => {
        closeButtonRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, initialTermId, initialQuery, initialCode, categoryFilter]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Handle tab switching
  const handleTabChange = (code: TerminalGlossaryCode) => {
    setActiveCode(code);
    setQuery('');
    setHighlightedId(null);
  };

  // Resolve active category or screen based on activeCode
  const activeTabConfig = TERMINAL_GLOSSARY_TABS.find((tab) => tab.code === activeCode) || TERMINAL_GLOSSARY_TABS[0];
  const tabListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const rafId = requestAnimationFrame(() => {
      const list = tabListRef.current;
      if (!list) return;
      const btn = list.querySelector<HTMLButtonElement>(`#glossary-tab-${activeCode}`);
      if (!btn) return;
      const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
      const rawLeft = btn.offsetLeft - (list.clientWidth - btn.offsetWidth) / 2;
      const targetLeft = Math.max(0, Math.min(maxScroll, rawLeft));
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      list.scrollTo({
        left: targetLeft,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
    });
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, activeCode]);

  const filteredTerms = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = TERMINAL_GLOSSARY_TERMS.filter((entry) => {
      if (activeTabConfig.code === 'GP') {
        return entry.screen === 'GP';
      }
      return entry.category === activeTabConfig.category;
    });
    if (!q) {
      if (!highlightedId) return base;
      const pinned = base.find((entry) => entry.id === highlightedId);
      if (!pinned) return base;
      return [pinned, ...base.filter((entry) => entry.id !== highlightedId)];
    }
    return base
      .filter(
        (entry) =>
          entry.term.toLowerCase().includes(q) || entry.definition.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const aTerm = a.term.toLowerCase();
        const bTerm = b.term.toLowerCase();
        const aExact = aTerm === q ? 0 : aTerm.startsWith(q) ? 1 : aTerm.includes(q) ? 2 : 3;
        const bExact = bTerm === q ? 0 : bTerm.startsWith(q) ? 1 : bTerm.includes(q) ? 2 : 3;
        return aExact - bExact;
      });
  }, [query, activeTabConfig, highlightedId]);

  const resolvedTitle = title || 'QUORIX GLOSSARY';
  const resolvedSubtitle = subtitle !== undefined ? subtitle : undefined;

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-[2px] p-4 font-mono"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="terminal-glossary-title"
    >
      <div
        className="w-full max-w-2xl h-[85vh] bg-[#080808] border border-[#333] rounded shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#333] bg-[#050505] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen size={16} className="text-[#ff9900] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="terminal-glossary-title"
                className="text-sm font-extrabold text-white tracking-wider uppercase"
              >
                {resolvedTitle}
              </h2>
              {resolvedSubtitle && (
                <p className="text-xs text-zinc-300 mt-0.5 truncate">
                  {resolvedSubtitle}
                </p>
              )}
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close glossary"
            className="min-h-8 min-w-8 px-2 py-1.5 rounded border border-[#333] bg-black text-zinc-300 hover:text-white hover:border-[#ff9900] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X size={15} />
          </button>
        </div>

        {/* Terminal Code Tab Strip */}
        <div className="px-4 py-2 border-b border-[#222] bg-[#050505] shrink-0">
          <div
            ref={tabListRef}
            role="tablist"
            aria-label="Glossary screen sections"
            className="relative flex items-center gap-2 overflow-x-auto scrollbar-none whitespace-nowrap"
          >
            {TERMINAL_GLOSSARY_TABS.map((tab) => {
              const isActive = activeCode === tab.code;
              return (
                <button
                  key={tab.code}
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`glossary-tabpanel-${tab.code}`}
                  id={`glossary-tab-${tab.code}`}
                  type="button"
                  onClick={() => handleTabChange(tab.code)}
                  className={`px-2.5 py-1 text-xs font-bold font-mono tracking-wider transition-colors cursor-pointer border rounded-xs uppercase ${
                    isActive
                      ? 'text-[#38bdf8] border-[#38bdf8] bg-[#38bdf8]/10 shadow-[0_0_8px_rgba(56,189,248,0.2)]'
                      : 'text-zinc-400 border-transparent hover:text-zinc-200 hover:border-[#333] bg-transparent'
                  }`}
                >
                  {tab.code}
                </button>
              );
            })}
          </div>
        </div>

        {/* Search bar */}
        <div className="px-4 py-3 border-b border-[#222] bg-[#080808] shrink-0">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightedId(null);
              }}
              aria-label="Filter glossary terms"
              placeholder={
                activeCode === 'GP'
                  ? 'Filter terms (e.g. Hammer, Engulfing, Bullish, ATR)...'
                  : 'Filter terms (e.g. Free Cash Flow, ROE, Margin, Beta)...'
              }
              className="w-full min-h-8 bg-black border border-[#333] focus:border-[#ff9900] rounded pl-9 pr-8 py-1.5 text-xs text-white placeholder-zinc-400 focus:outline-none transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear glossary filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Definitions list */}
        <div
          ref={tabpanelRef}
          role="tabpanel"
          id={`glossary-tabpanel-${activeCode}`}
          aria-labelledby={`glossary-tab-${activeCode}`}
          className="flex-1 overflow-y-auto p-4 space-y-2.5"
        >
          {filteredTerms.length === 0 ? (
            <div className="text-xs text-zinc-300 text-center py-6">
              No glossary terms match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <>
              <dl className="space-y-2.5">
              {filteredTerms.map((entry) => {
                const isHighlighted = highlightedId === entry.id;
                return (
                  <div
                    key={entry.id}
                    id={`terminal-glossary-term-${entry.id}`}
                    ref={(el) => {
                      itemRefs.current[entry.id] = el;
                    }}
                    className={`rounded border px-3 py-2.5 transition-colors ${
                      isHighlighted
                        ? 'bg-[#17120a] border-[#ff9900]'
                        : 'bg-black border-[#222]'
                    }`}
                  >
                    <dt className="text-xs font-bold text-[#ff9900] flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        {entry.id === 'hp-earnings-date' && (
                          <span
                            className="inline-block w-3 h-3 rounded-xs bg-[#ff9900]/15 border border-[#ff9900]/50 border-l-2 border-l-[#ff9900] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        {entry.term}
                      </span>
                      {entry.category && (
                        <span className="text-xs uppercase font-mono text-zinc-400 border border-zinc-800 px-1.5 py-0.5 rounded">
                          {entry.category}
                        </span>
                      )}
                    </dt>
                    {(entry.category === 'CANDLESTICK' || entry.category === 'STRUCTURAL' || entry.category === 'OPTIONS') && (
                      <GlossaryPatternIllustration entryId={entry.id} />
                    )}
                    <dd className="text-xs text-zinc-200 mt-1 leading-relaxed">
                      {entry.definition}
                    </dd>
                    {entry.formula && (
                      <div className="mt-2 px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-800 text-xs font-mono text-[#38bdf8]">
                        <span className="text-zinc-400 uppercase mr-2">Formula:</span>
                        {entry.formula}
                      </div>
                    )}
                    {entry.interpretation && entry.interpretation.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-zinc-900">
                        <div className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-1">
                          How to interpret it
                        </div>
                        <ul className="space-y-1 text-xs text-zinc-300 list-disc list-inside leading-relaxed">
                          {entry.interpretation.map((point, idx) => (
                            <li key={idx}>{point}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {entry.goodBenchmark && (
                      <div className="mt-2 pt-2 border-t border-zinc-900">
                        <div className="text-xs font-bold uppercase tracking-wider text-[#00ff00]/80 mb-1">
                          What is considered good
                        </div>
                        <p className="text-xs text-zinc-300 leading-relaxed">{entry.goodBenchmark}</p>
                      </div>
                    )}
                    {entry.id === 'hp-earnings-date' && (
                      <div className="mt-2.5 space-y-1.5">
                        <svg
                          viewBox="0 0 640 72"
                          className="w-full h-auto block rounded border border-[#2a2a2a] bg-black font-mono"
                          role="img"
                          aria-label="Example of an HP earnings announcement row"
                        >
                          <rect width="640" height="72" fill="#000000" />
                          {/* Header row */}
                          <rect x="0" y="0" width="640" height="26" fill="#0b0b0b" />
                          <line x1="0" y1="26" x2="640" y2="26" stroke="#262626" strokeWidth="1" />
                          <text x="16" y="17" fill="#a1a1aa" fontSize="10" fontWeight="700">DATE</text>
                          <text x="155" y="17" fill="#a1a1aa" fontSize="10" fontWeight="700" textAnchor="end">OPEN</text>
                          <text x="235" y="17" fill="#a1a1aa" fontSize="10" fontWeight="700" textAnchor="end">HIGH</text>
                          <text x="315" y="17" fill="#a1a1aa" fontSize="10" fontWeight="700" textAnchor="end">LOW</text>
                          <text x="395" y="17" fill="#a1a1aa" fontSize="10" fontWeight="700" textAnchor="end">CLOSE</text>
                          <text x="520" y="17" fill="#a1a1aa" fontSize="10" fontWeight="700" textAnchor="end">VOLUME</text>
                          <text x="624" y="17" fill="#a1a1aa" fontSize="10" fontWeight="700" textAnchor="end">CHANGE</text>

                          {/* Earnings data row */}
                          <rect x="0" y="27" width="640" height="45" fill="#ff9900" fillOpacity="0.08" />
                          <rect x="0" y="27" width="4" height="45" fill="#ff9900" />
                          {/* Right-facing chevron */}
                          <path
                            d="M14 44 L19 49 L14 54"
                            fill="none"
                            stroke="#ff9900"
                            strokeWidth="1.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <text x="27" y="53" fill="#3498db" fontSize="12" fontWeight="700">11/24</text>
                          <text x="155" y="53" fill="#e4e4e7" fontSize="12" textAnchor="end">$28.50</text>
                          <text x="235" y="53" fill="#e4e4e7" fontSize="12" textAnchor="end">$28.88</text>
                          <text x="315" y="53" fill="#e4e4e7" fontSize="12" textAnchor="end">$27.70</text>
                          <text x="395" y="53" fill="#e4e4e7" fontSize="12" textAnchor="end">$27.93</text>
                          <text x="520" y="53" fill="#a1a1aa" fontSize="12" textAnchor="end">19,649,184</text>
                          <text x="624" y="53" fill="#ff4444" fontSize="12" fontWeight="700" textAnchor="end">-3.41%</text>
                        </svg>
                        <p className="text-xs text-zinc-400 leading-relaxed">
                          Example of an earnings announcement row. The orange indicator identifies an earnings date on the historical price chart. Expand the row to view the associated historical trading data.
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </dl>
            {activeCode === 'ANR' && (
              <div className="mt-4 rounded border border-[#ff9900]/40 bg-[#141008] p-3.5 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">
                  WHAT MAKES A STRONG FUNDAMENTAL INVESTMENT?
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">
                  A compelling fundamental profile generally combines:
                </p>
                <ol className="space-y-1.5 text-xs text-zinc-200 list-decimal list-inside leading-relaxed">
                  <li>
                    <span className="font-semibold text-zinc-100">Revenue Growth:</span> Sustainable expansion in sales.
                  </li>
                  <li>
                    <span className="font-semibold text-zinc-100">Earnings Growth:</span> Profits growing alongside or faster than revenue.
                  </li>
                  <li>
                    <span className="font-semibold text-zinc-100">Margin Efficiency:</span> Healthy and preferably expanding gross and operating margins.
                  </li>
                  <li>
                    <span className="font-semibold text-zinc-100">Reasonable Valuation:</span> Forward P/E that is attractive relative to growth, industry peers, and historical valuation.
                  </li>
                  <li>
                    <span className="font-semibold text-zinc-100">Consistency:</span> Fundamentals that remain healthy over multiple reporting periods.
                  </li>
                </ol>
                <p className="text-xs text-zinc-400 border-t border-[#ff9900]/20 pt-2 leading-relaxed">
                  <span className="font-semibold text-[#ff9900]">Caution:</span> No single metric determines whether a stock is a good investment. Evaluate these metrics together alongside debt, free cash flow, competitive position, and business risks.
                </p>
              </div>
            )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// Default export preserving PortfolioGlossaryModal name for existing PRM code
export default TerminalGlossaryModal;
