import React, { useState, useEffect, useCallback, useRef } from 'react';
import Header from './components/Header';
import TerminalGlossaryModal, { resolveGlossaryCodeForView, type TerminalGlossaryCode } from './components/PortfolioGlossaryModal';
import TickerTape, { TapeDisplayMode } from './components/TickerTape';
import { resolveSidebarScreenTarget, resolveSelectedSidebarCommand } from './utils/commandVisibility';

const TAPE_MODE_STORAGE_KEY = 'quorix_tape_display_mode_v1';

function loadTapeDisplayMode(): TapeDisplayMode {
  try {
    const saved = localStorage.getItem(TAPE_MODE_STORAGE_KEY);
    return saved === 'WORLD_CLOCKS' ? 'WORLD_CLOCKS' : 'INDEX_TAPE';
  } catch {
    return 'INDEX_TAPE';
  }
}
import CommandPanel from './components/CommandPanel';
import Workspace from './components/Workspace';
import NewsTicker from './components/NewsTicker';
import { INITIAL_STOCKS } from './data';
import {
  StockData,
  CurrencyPair,
  EconomicIndicator,
  FredMacroMetric,
  FredReleaseDate,
} from './types';
import {
  buildStockDataFromQuote,
  isValidQuotePayload,
  loadPersistedTrackedTickers,
  normalizeTickerSymbol,
  resolveEquitySearch,
  savePersistedTrackedTickers,
} from './utils/equityValidation';
import { parseCommandLineInput, formatCommandInput, extractRecognizedCommandPrefix } from './utils/commandParser';

export interface FredFeedStatus {
  loading: boolean;
  error: string | null;
  requiresKey: boolean;
  fetchedAt: string | null;
}

const TAPE_SYMBOLS = ['SPX', 'DJI', 'IXIC', 'GC', 'CL', 'TNX', 'BTC'];
const DEFAULT_TRACKED_TICKERS = ['AAPL', 'NVDA', 'TSLA', 'MSFT', 'GOOG', 'AMZN', 'META', 'WULF'];

export default function App() {
  const [trackedTickers, setTrackedTickers] = useState<string[]>(() =>
    loadPersistedTrackedTickers(
      typeof window !== 'undefined' ? window.localStorage : null,
      DEFAULT_TRACKED_TICKERS,
      TAPE_SYMBOLS
    )
  );
  const [stocks, setStocks] = useState<Record<string, StockData>>(() => {
    const initial = { ...INITIAL_STOCKS };
    const persisted = loadPersistedTrackedTickers(
      typeof window !== 'undefined' ? window.localStorage : null,
      DEFAULT_TRACKED_TICKERS,
      TAPE_SYMBOLS
    );
    for (const sym of persisted) {
      if (!initial[sym]) {
        initial[sym] = {
          symbol: sym,
          name: sym,
          price: 0,
          change: 0,
          changePercent: 0,
          high: 0,
          low: 0,
          open: 0,
          prevClose: 0,
          volume: 0,
          marketCap: '—',
          peRatio: 0,
          beta: 0,
          history: [],
        };
      }
    }
    return initial;
  });
  const [currencies, setCurrencies] = useState<CurrencyPair[]>([]);
  const [economics, setEconomics] = useState<EconomicIndicator[]>([]);
  const [fredMacroMetrics, setFredMacroMetrics] = useState<FredMacroMetric[]>([]);
  const [fredReleases, setFredReleases] = useState<FredReleaseDate[]>([]);
  const [selectedTicker, setSelectedTicker] = useState<string>('AAPL');
  const [hasResearchedTicker, setHasResearchedTicker] = useState<boolean>(false);
  const [selectedCurrency, setSelectedCurrency] = useState<string | null>(null);
  const [selectedEcoCategory, setSelectedEcoCategory] = useState<string | null>(null);
  const [newsHubFilterTickers, setNewsHubFilterTickers] = useState<string[]>([]);
  const [activeNewsTab, setActiveNewsTab] = useState<'LATEST' | 'TV'>('LATEST');
  const [globalGlossaryOpen, setGlobalGlossaryOpen] = useState<boolean>(false);
  const [globalGlossaryCode, setGlobalGlossaryCode] = useState<TerminalGlossaryCode>('GP');
  const [activeScreen, setActiveScreen] = useState<string>('GP');

  const [fredEconomicsStatus, setFredEconomicsStatus] = useState<FredFeedStatus>({
    loading: false,
    error: null,
    requiresKey: false,
    fetchedAt: null,
  });

  const [fredCurrenciesStatus, setFredCurrenciesStatus] = useState<FredFeedStatus>({
    loading: false,
    error: null,
    requiresKey: false,
    fetchedAt: null,
  });

  // Custom global command input state
  const [currentCommand, setCurrentCommand] = useState<string>('');
  const [tickerCommandSubmissionSignal, setTickerCommandSubmissionSignal] = useState<{ id: number; screen: string; ticker: string } | null>(null);
  const [congressSubmissionSignal, setCongressSubmissionSignal] = useState<{ id: number; politician: string } | null>(null);
  const [activeInstTab, setActiveInstTab] = useState<string>('HOLDINGS');
  const [activeDesTab, setActiveDesTab] = useState<'OVERVIEW' | 'FUNDAMENTALS'>('OVERVIEW');
  const [pendingAiQuery, setPendingAiQuery] = useState<{ id: number; text: string } | null>(null);
  const [askPrefillPrompt, setAskPrefillPrompt] = useState<{ id: number; text: string } | null>(null);
  const [corrSeedTicker, setCorrSeedTicker] = useState<{ id: number; symbol: string } | null>(null);
  const [focusAskQuorixSignal, setFocusAskQuorixSignal] = useState<number>(0);
  const [tickTime, setTickTime] = useState<string>('');
  const [commandError, setCommandError] = useState<string | null>(null);
  const activeValidationTokenRef = useRef<number>(0);
  const lastPrefilledCommandRef = useRef<string | null>(null);
  const [quoteLoadState, setQuoteLoadState] = useState<
    Record<string, 'loading' | 'ready' | 'unavailable' | 'invalid'>
  >({});

  const fetchLiveQuote = useCallback(async (ticker: string, isBatch = false, force = false) => {
    const sym = normalizeTickerSymbol(ticker);
    if (!sym) return;
    try {
      const response = await fetch(
        `/api/alpha-vantage/quote?symbol=${encodeURIComponent(sym)}${force ? '&force=true' : ''}`
      );
      const data = await response.json();
      if (isValidQuotePayload(data, sym)) {
        const q = data.quote;
        const resolvedSym = normalizeTickerSymbol(q.symbol) || sym;
        setStocks((prev) => ({
          ...prev,
          [resolvedSym]: buildStockDataFromQuote(q, prev[resolvedSym]),
        }));
        setQuoteLoadState((prev) => ({
          ...prev,
          [sym]: 'ready',
          [resolvedSym]: 'ready',
        }));
      } else if (data?.isInvalidTicker === true && !TAPE_SYMBOLS.includes(sym)) {
        // Remove stale persisted invalid tickers without affecting valid equities during transient outages
        setTrackedTickers((prev) => (prev.includes(sym) ? prev.filter((t) => t !== sym) : prev));
        setQuoteLoadState((prev) => ({ ...prev, [sym]: 'invalid' }));
      } else {
        setQuoteLoadState((prev) => (prev[sym] === 'loading' ? { ...prev, [sym]: 'unavailable' } : prev));
      }
    } catch (err) {
      if (!isBatch) {
        console.error(`Failed to fetch quote for ${sym}:`, err);
      }
      setQuoteLoadState((prev) => (prev[sym] === 'loading' ? { ...prev, [sym]: 'unavailable' } : prev));
    }
  }, []);

  const searchAndAddTrackedEquity = useCallback(async (ticker: string) => {
    const sym = normalizeTickerSymbol(ticker);
    if (!sym) return;

    setQuoteLoadState((prev) => (prev[sym] === 'ready' ? prev : { ...prev, [sym]: 'loading' }));

    const resolution = await resolveEquitySearch(sym);
    if (!resolution.accepted || !resolution.stock) {
      setQuoteLoadState((prev) => ({
        ...prev,
        [sym]: resolution.isInvalidTicker ? 'invalid' : 'unavailable',
      }));
      return resolution;
    }

    const resolvedStock = resolution.stock;
    const resolvedSym = resolvedStock.symbol;

    setStocks((prev) => ({
      ...prev,
      [resolvedSym]: buildStockDataFromQuote(
        resolution.quote || resolvedStock,
        prev[resolvedSym]
      ),
    }));

    setQuoteLoadState((prev) => ({
      ...prev,
      [sym]: 'ready',
      [resolvedSym]: 'ready',
    }));

    if (!TAPE_SYMBOLS.includes(resolvedSym)) {
      setTrackedTickers((prev) => (prev.includes(resolvedSym) ? prev : [...prev, resolvedSym]));
    }

    if (resolvedSym !== sym) {
      setSelectedTicker((prev) => (prev === sym ? resolvedSym : prev));
    }
    return resolution;
  }, []);

  const fetchFredEconomics = useCallback(async (force = false) => {
    setFredEconomicsStatus((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const res = await fetch(`/api/fred/economics${force ? '?force=true' : ''}`);
      const data = await res.json();
      if (data.success) {
        setEconomics(Array.isArray(data.indicators) ? data.indicators : []);
        setFredMacroMetrics(Array.isArray(data.macroMetrics) ? data.macroMetrics : []);
        setFredReleases(Array.isArray(data.releases) ? data.releases : []);
        setFredEconomicsStatus({
          loading: false,
          error: null,
          requiresKey: false,
          fetchedAt: data.fetchedAt || new Date().toISOString(),
        });
      } else {
        setFredEconomicsStatus({
          loading: false,
          error: data.error || 'Failed to load FRED economic data.',
          requiresKey: Boolean(data.requiresKey),
          fetchedAt: null,
        });
      }
    } catch (err: any) {
      setFredEconomicsStatus({
        loading: false,
        error: err.message || 'Network error loading FRED economic data.',
        requiresKey: false,
        fetchedAt: null,
      });
    }
  }, []);

  const fetchFredCurrencies = useCallback(async (force = false) => {
    setFredCurrenciesStatus((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const res = await fetch(`/api/fred/currencies${force ? '?force=true' : ''}`);
      const data = await res.json();
      if (data.success) {
        setCurrencies(Array.isArray(data.currencies) ? data.currencies : []);
        setFredCurrenciesStatus({
          loading: false,
          error: null,
          requiresKey: false,
          fetchedAt: data.fetchedAt || new Date().toISOString(),
        });
      } else {
        setFredCurrenciesStatus({
          loading: false,
          error: data.error || 'Failed to load FRED FX rates.',
          requiresKey: Boolean(data.requiresKey),
          fetchedAt: null,
        });
      }
    } catch (err: any) {
      setFredCurrenciesStatus({
        loading: false,
        error: err.message || 'Network error loading FRED FX rates.',
        requiresKey: false,
        fetchedAt: null,
      });
    }
  }, []);

  useEffect(() => {
    savePersistedTrackedTickers(
      typeof window !== 'undefined' ? window.localStorage : null,
      trackedTickers
    );
  }, [trackedTickers]);

  // Fetch initial live quotes and FRED macro/FX data on mount
  useEffect(() => {
    const allTickers = Array.from(new Set([...trackedTickers, ...TAPE_SYMBOLS]));
    Promise.allSettled(allTickers.map((ticker) => fetchLiveQuote(ticker, true, false)));
    fetchFredEconomics(false);
    fetchFredCurrencies(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchLiveQuote, fetchFredEconomics, fetchFredCurrencies]);

  // Poll live market quotes every 60 seconds
  useEffect(() => {
    const refreshInterval = setInterval(() => {
      const tracked = Array.from(new Set([selectedTicker, ...trackedTickers, ...TAPE_SYMBOLS]));
      Promise.allSettled(tracked.map((ticker) => fetchLiveQuote(ticker, true, true)));
    }, 60000);

    return () => clearInterval(refreshInterval);
  }, [selectedTicker, trackedTickers, fetchLiveQuote]);

  const ensureTickerSlot = (ticker: string, addToTracked = false) => {
    const sym = ticker.toUpperCase().trim();
    if (addToTracked && !TAPE_SYMBOLS.includes(sym)) {
      setTrackedTickers((prev) => (prev.includes(sym) ? prev : [...prev, sym]));
    }
    setStocks((prev) => {
      if (prev[sym]) return prev;
      return {
        ...prev,
        [sym]: {
          symbol: sym,
          name: sym,
          price: 0,
          change: 0,
          changePercent: 0,
          high: 0,
          low: 0,
          open: 0,
          prevClose: 0,
          volume: 0,
          marketCap: '—',
          peRatio: 0,
          beta: 0,
          history: [],
        },
      };
    });
  };

  const handleReorderTicker = (fromIndex: number, toIndex: number) => {
    setTrackedTickers((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleRemoveTicker = (ticker: string) => {
    const sym = ticker.toUpperCase().trim();
    setTrackedTickers((prev) => prev.filter((t) => t !== sym));
  };

  const handleResetTrackedTickers = () => {
    setTrackedTickers(DEFAULT_TRACKED_TICKERS);
    DEFAULT_TRACKED_TICKERS.forEach((sym) => fetchLiveQuote(sym, true, false));
  };

  // Execute a terminal command string
  const executeCommand = (commandInput: string) => {
    const rawCommand = commandInput.trim();
    if (!rawCommand) return;
    setCommandError(null);

    const qtvMatch = rawCommand.match(/^QTV(?:\s+(.+)|([A-Z0-9.-]{1,10}))?$/i);
    if (qtvMatch) {
      const rawArgs = (qtvMatch[1] || qtvMatch[2] || '').trim();
      const tokens = rawArgs
        ? Array.from(
            new Set(
              rawArgs
                .split(/\s+/)
                .map((t) => t.trim().toUpperCase())
                .filter((t) => /^[A-Z0-9.-]{1,10}$/.test(t))
            )
          )
        : [];
      setActiveScreen('NEWS');
      setActiveNewsTab('TV');
      setNewsHubFilterTickers(tokens);
      if (tokens.length > 0) {
        const primaryTicker = tokens[0];
        setSelectedTicker(primaryTicker);
        setHasResearchedTicker(true);
        setTickerCommandSubmissionSignal({ id: Date.now(), screen: 'NEWS', ticker: primaryTicker });
        if (trackedTickers.includes(primaryTicker) || TAPE_SYMBOLS.includes(primaryTicker) || stocks[primaryTicker]) {
          ensureTickerSlot(primaryTicker, false);
          fetchLiveQuote(primaryTicker, false, true);
        } else {
          void searchAndAddTrackedEquity(primaryTicker);
        }
      }
      const tickersStr = tokens.join(' ').trim();
      const cmd = tickersStr ? `QTV ${tickersStr}` : formatCommandInput('QTV');
      lastPrefilledCommandRef.current = cmd;
      setCurrentCommand(cmd);
      return;
    }

    const parsed = parseCommandLineInput(rawCommand);
    if (rawCommand.trim().toUpperCase() === 'NEWS') {
      setNewsHubFilterTickers([]);
      setActiveScreen('NEWS');
      const cmd = formatCommandInput('NEWS');
      lastPrefilledCommandRef.current = cmd;
      setCurrentCommand(cmd);
      return;
    }
    const executionToken = ++activeValidationTokenRef.current;

    if (parsed.type === 'INVALID_COMMAND') {
      setCommandError(parsed.error);
      return;
    }

    if (parsed.type === 'CONGRESS_SEARCH') {
      setActiveScreen('INST');
      setActiveInstTab('CONGRESS');
      setCongressSubmissionSignal({ id: Date.now(), politician: parsed.politician });
      const cmd = parsed.politician ? `CON ${parsed.politician}` : formatCommandInput('CON');
      lastPrefilledCommandRef.current = cmd;
      setCurrentCommand(cmd);
      return;
    }

    if (parsed.type === 'SCREEN') {
      if (parsed.screen === 'ECO') {
        setSelectedEcoCategory(null);
      }
      setActiveScreen(parsed.screen);
      if (parsed.screen === 'ASK') {
        setCurrentCommand('');
        setFocusAskQuorixSignal((n) => n + 1);
      } else if (parsed.screen === 'INST') {
        // User explicitly submitted bare INST without a ticker: clear selectedTicker so it is not restored
        setSelectedTicker('');
        setHasResearchedTicker(false);
        const cmd = formatCommandInput('INST');
        lastPrefilledCommandRef.current = cmd;
        setCurrentCommand(cmd);
      } else if (
        parsed.screen === 'GP' ||
        parsed.screen === 'HP' ||
        parsed.screen === 'POLY' ||
        parsed.screen === 'DES' ||
        parsed.screen === 'ANR' ||
        parsed.screen === 'UA'
      ) {
        if (parsed.screen === 'DES' && parsed.subTab === 'FUNDAMENTALS') {
          setActiveDesTab('FUNDAMENTALS');
        } else if (parsed.screen === 'DES' && !parsed.subTab) {
          // If plain DES entered, retain current subtab or default to OVERVIEW
        }
        // Preserve the global active ticker when switching to a module without an explicit ticker
        const prefix = parsed.screen === 'DES' && (parsed.subTab === 'FUNDAMENTALS' || (parsed.screen === 'DES' && activeDesTab === 'FUNDAMENTALS' && parsed.subTab !== 'OVERVIEW')) ? 'FND' : parsed.screen;
        const activeSym = (selectedTicker || '').trim().toUpperCase();
        const cmd = activeSym && parsed.screen !== 'UA' ? `${prefix} ${activeSym}` : formatCommandInput(prefix);
        lastPrefilledCommandRef.current = cmd;
        setCurrentCommand(cmd);
      } else if (parsed.screen === 'NEWS') {
        setActiveNewsTab('LATEST');
        const tickersStr = newsHubFilterTickers.join(' ').trim();
        const cmd = tickersStr ? `NEWS ${tickersStr}` : formatCommandInput('NEWS');
        lastPrefilledCommandRef.current = cmd;
        setCurrentCommand(cmd);
      }
      return;
    }

    if (parsed.type === 'TICKER_SCREEN') {
      const ticker = parsed.ticker.toUpperCase();
      const targetScreen = parsed.screen;

      // Special handling for Economic Indicator: "ECO <CATEGORY>"
      if (targetScreen === 'ECO') {
        setSelectedEcoCategory(ticker);
        setActiveScreen('ECO');
        return;
      }

      // Special handling for Currencies screen: "CRNC <CURRENCY>"
      if (targetScreen === 'CRNC') {
        setSelectedCurrency(ticker);
        setActiveScreen('CRNC');
        return;
      }

      // Special handling for News Hub filter: "NEWS <TICKER> [TICKER...]"
      if (targetScreen === 'NEWS') {
        const tickersToFilter = (parsed.tickers && parsed.tickers.length > 0)
          ? parsed.tickers.map((t) => t.toUpperCase())
          : [ticker];
        setNewsHubFilterTickers(tickersToFilter);
        if (tickersToFilter.length > 0) {
          setSelectedTicker(tickersToFilter[0]);
          setHasResearchedTicker(true);
        }
        setActiveScreen('NEWS');
        setTickerCommandSubmissionSignal({ id: Date.now(), screen: 'NEWS', ticker });

        tickersToFilter.forEach((sym) => {
          if (trackedTickers.includes(sym) || TAPE_SYMBOLS.includes(sym) || stocks[sym]) {
            ensureTickerSlot(sym, false);
            fetchLiveQuote(sym, false, true);
          } else {
            void searchAndAddTrackedEquity(sym).then((res) => {
              if (executionToken !== activeValidationTokenRef.current) return;
              if (res?.accepted && res.stock) {
                // Ensure ticker is populated
              }
            });
          }
        });
        return;
      }

      // If ticker is already validly tracked or in tape, navigate immediately
      if (trackedTickers.includes(ticker) || TAPE_SYMBOLS.includes(ticker) || stocks[ticker]) {
        if (targetScreen === 'DES' && parsed.subTab === 'FUNDAMENTALS') {
          setActiveDesTab('FUNDAMENTALS');
        }
        setSelectedTicker(ticker);
        setHasResearchedTicker(true);
        setActiveScreen(targetScreen);
        setTickerCommandSubmissionSignal({ id: Date.now(), screen: targetScreen, ticker });
        if (targetScreen === 'CORR') {
          setCorrSeedTicker({ id: Date.now(), symbol: ticker });
        }
        if (targetScreen === 'ASK') {
          setAskPrefillPrompt({ id: Date.now(), text: `Give me a brief analysis of ${ticker}` });
          setFocusAskQuorixSignal((n) => n + 1);
        }
        ensureTickerSlot(ticker, false);
        fetchLiveQuote(ticker, false, true);
        return;
      }

      // Untracked/unverified ticker: validate FIRST before changing screen or selected ticker
      void searchAndAddTrackedEquity(ticker).then((res) => {
        // Discard stale response if a newer command has already run
        if (executionToken !== activeValidationTokenRef.current) {
          return;
        }

        if (res?.accepted && res.stock) {
          const resolvedSym = res.stock.symbol || ticker;
          if (targetScreen === 'DES' && parsed.subTab === 'FUNDAMENTALS') {
            setActiveDesTab('FUNDAMENTALS');
          }
          setSelectedTicker(resolvedSym);
          setHasResearchedTicker(true);
          setActiveScreen(targetScreen);
          setTickerCommandSubmissionSignal({ id: Date.now(), screen: targetScreen, ticker: resolvedSym });
          if (targetScreen === 'CORR') {
            setCorrSeedTicker({ id: Date.now(), symbol: resolvedSym });
          }
          if (targetScreen === 'ASK') {
            setAskPrefillPrompt({ id: Date.now(), text: `Give me a brief analysis of ${resolvedSym}` });
            setFocusAskQuorixSignal((n) => n + 1);
          }
        } else {
          // Validation failed: stay on current screen and selected ticker, show visible feedback with up to 3 close matches
          const candidates = Array.from(
            new Set([
              ...Object.keys(stocks),
              ...trackedTickers,
              ...TAPE_SYMBOLS,
            ])
          ).filter((s) => s !== ticker);
          const closeMatches = candidates
            .filter((s) => s.includes(ticker) || ticker.includes(s) || s.startsWith(ticker.slice(0, 2)))
            .slice(0, 3);
          const suggestionSuffix =
            closeMatches.length > 0 ? ` (Did you mean: ${closeMatches.join(', ')}?)` : '';
          setCommandError(`No command or symbol found for ${ticker}${suggestionSuffix}`);
        }
      });
      return;
    }

    // Default: Conversational AI prompt
    setCurrentCommand('');
    setActiveScreen('ASK');
    setPendingAiQuery({ id: Date.now(), text: parsed.prompt });
  };

  const handleSelectScreen = (screenCode: string) => {
    const target = resolveSidebarScreenTarget(screenCode);
    setActiveScreen(target.screen);
    if (target.newsTab) {
      setActiveNewsTab(target.newsTab);
    }
    if (target.instTab) {
      setActiveInstTab(target.instTab);
      if (target.instTab === 'CONGRESS') {
        setCongressSubmissionSignal({ id: Date.now() });
      } else {
        setCongressSubmissionSignal(null);
      }
    }
    if (target.desTab) {
      setActiveDesTab(target.desTab);
    }
    if (screenCode === 'ASK' || screenCode === 'BWRITE') {
      setFocusAskQuorixSignal((n) => n + 1);
    }
    const formatted = formatCommandInput(screenCode);
    lastPrefilledCommandRef.current = formatted;
    setCurrentCommand(formatted);
    const terminalInput = document.getElementById('terminal-input') as HTMLInputElement | null;
    if (terminalInput) {
      terminalInput.focus();
      const len = formatted.length;
      terminalInput.setSelectionRange(len, len);
    }
  };

  // Submit terminal CLI input parser
  const handleCommandSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeCommand(currentCommand);
  };

  // Keep search input prepopulated when on NEWS HUB, GRAPH PRICE, HISTORICAL PRICING, INSTITUTIONAL ACTIVITY, POLYMARKET SCREENER, SECURITY ANALYTICS, ANALYST RECS, or CURRENCIES with active ticker/currency
  useEffect(() => {
    if (activeScreen === 'NEWS') {
      const tickersStr = newsHubFilterTickers.join(' ').trim();
      const cmd =
        activeNewsTab === 'TV'
          ? tickersStr
            ? `QTV ${tickersStr}`
            : formatCommandInput('QTV')
          : tickersStr
          ? `NEWS ${tickersStr}`
          : formatCommandInput('NEWS');
      lastPrefilledCommandRef.current = cmd;
      setCurrentCommand(cmd);
    } else if (
      activeScreen === 'GP' ||
      activeScreen === 'HP' ||
      activeScreen === 'POLY' ||
      activeScreen === 'DES' ||
      activeScreen === 'ANR'
    ) {
      const sym = (selectedTicker || '').trim().toUpperCase();
      const prefix = activeScreen === 'DES' && activeDesTab === 'FUNDAMENTALS' ? 'FND' : activeScreen;
      const cmd = sym ? `${prefix} ${sym}` : `${prefix} `;
      lastPrefilledCommandRef.current = cmd;
      setCurrentCommand(cmd);
    } else if (activeScreen === 'UA') {
      const cmd = 'UA ';
      lastPrefilledCommandRef.current = cmd;
      setCurrentCommand(cmd);
    } else if (activeScreen === 'INST') {
      if (activeInstTab === 'CONGRESS') {
        // In CONGRESS tab, global search is synchronized with the Congress filter
        // If the current command doesn't start with CON, sync to the congress filter or CON
        const currentTrim = (currentCommand || '').trim();
        if (!/^CON\b/i.test(currentTrim)) {
          const pol = (congressSubmissionSignal?.politician || '').trim();
          const cmd = pol ? `CON ${pol}` : formatCommandInput('CON');
          lastPrefilledCommandRef.current = cmd;
          setCurrentCommand(cmd);
        }
      } else {
        const sym = (selectedTicker || '').trim().toUpperCase();
        const cmd = sym ? `INST ${sym}` : 'INST ';
        lastPrefilledCommandRef.current = cmd;
        setCurrentCommand(cmd);
      }
    } else if (activeScreen === 'CRNC') {
      const code = (selectedCurrency || '').trim().toUpperCase();
      const cmd = code ? `CRNC ${code}` : 'CRNC ';
      lastPrefilledCommandRef.current = cmd;
      setCurrentCommand(cmd);
    } else if (activeScreen === 'ECO') {
      const cat = (selectedEcoCategory || '').trim().toUpperCase();
      const cmd = cat ? `ECO ${cat}` : 'ECO ';
      lastPrefilledCommandRef.current = cmd;
      setCurrentCommand(cmd);
    } else {
      if (lastPrefilledCommandRef.current !== null && currentCommand === lastPrefilledCommandRef.current) {
        setCurrentCommand('');
      }
      lastPrefilledCommandRef.current = null;
    }
  }, [activeScreen, selectedTicker, selectedCurrency, selectedEcoCategory, newsHubFilterTickers, activeInstTab, activeDesTab, activeNewsTab]);

  const [tapeDisplayMode, setTapeDisplayMode] = useState<TapeDisplayMode>(loadTapeDisplayMode);

  const handleToggleTapeMode = () => {
    setTapeDisplayMode((prev) => {
      const next: TapeDisplayMode = prev === 'INDEX_TAPE' ? 'WORLD_CLOCKS' : 'INDEX_TAPE';
      try {
        localStorage.setItem(TAPE_MODE_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleSelectTicker = (ticker: string) => {
    const sym = normalizeTickerSymbol(ticker);
    if (!sym) return;
    if (!stocks[sym] && quoteLoadState[sym] !== 'loading') {
      setQuoteLoadState((prev) => ({ ...prev, [sym]: 'loading' }));
    } else if (stocks[sym]) {
      ensureTickerSlot(sym, false);
    }
    setSelectedTicker(sym);
    setHasResearchedTicker(true);
    fetchLiveQuote(sym, false, true);
    if (!['GP', 'HP', 'DES', 'ANR', 'INST', 'NEWS', 'POLY', 'UA'].includes(activeScreen)) {
      setActiveScreen('GP');
    }
  };

  return (
    <div className="terminal-crt h-screen max-h-screen overflow-hidden bg-[#010101] text-zinc-200 font-mono flex flex-col antialiased">
      {/* Retro Header bar with dynamic input bar */}
      <Header
        currentCommand={currentCommand}
        onOpenGlossary={(screen) => {
          setGlobalGlossaryCode(resolveGlossaryCodeForView(screen, activeDesTab));
          setGlobalGlossaryOpen(true);
        }}
        onCommandChange={(val) => {
          lastPrefilledCommandRef.current = null;
          setCurrentCommand(val);
          if (commandError) {
            setCommandError(null);
          }

          // Scenario B: User edits Global Search while in CONGRESS tab
          if (activeScreen === 'INST' && activeInstTab === 'CONGRESS') {
            const trimmed = val.trim();
            if (/^CON\b/i.test(trimmed)) {
              const pol = trimmed.slice(3).trim();
              setCongressSubmissionSignal({ id: Date.now(), politician: pol });
            }
          }
        }}
        onCommandSubmit={handleCommandSubmit}
        activeScreen={activeScreen}
        tickTime={tickTime}
        errorMessage={commandError}
      />

      {/* Dynamic index tape scrolling */}
      <TickerTape
        stocks={stocks}
        mode={tapeDisplayMode}
        onToggleMode={handleToggleTapeMode}
        onSelectTicker={(ticker) => {
          handleSelectTicker(ticker);
          setActiveScreen('GP');
        }}
      />

      {/* Main dashboard space structure */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden border-t border-[#333]">
        {/* Left Hand selection console for stocks and shortcuts */}
        <CommandPanel
          stocks={stocks}
          trackedTickers={trackedTickers}
          selectedTicker={selectedTicker}
          onSelectTicker={(ticker) => {
            handleSelectTicker(ticker);
            setActiveScreen('GP');
          }}
          onReorderTicker={handleReorderTicker}
          onRemoveTicker={handleRemoveTicker}
          onResetTrackedTickers={handleResetTrackedTickers}
          activeScreen={resolveSelectedSidebarCommand(activeScreen, {
            newsTab: activeNewsTab,
            instTab: activeInstTab,
            desTab: activeDesTab,
          })}
          onSelectScreen={handleSelectScreen}
        />

        {/* Central view active workspace */}
        <Workspace
          activeScreen={activeScreen}
          selectedTicker={selectedTicker}
          hasResearchedTicker={hasResearchedTicker}
          stocks={stocks}
          trackedTickers={trackedTickers}
          onToggleTrackTicker={(sym) => {
            const normalized = sym.toUpperCase().trim();
            if (trackedTickers.includes(normalized)) {
              handleRemoveTicker(normalized);
            } else {
              searchAndAddTrackedEquity(normalized);
            }
          }}
          corrSeedTicker={corrSeedTicker}
          currencies={currencies}
          selectedCurrency={selectedCurrency}
          onSelectCurrency={setSelectedCurrency}
          economics={economics}
          fredMacroMetrics={fredMacroMetrics}
          fredReleases={fredReleases}
          fredEconomicsStatus={fredEconomicsStatus}
          fredCurrenciesStatus={fredCurrenciesStatus}
          selectedEcoCategory={selectedEcoCategory}
          newsHubFilterTickers={newsHubFilterTickers}
          activeNewsTab={activeNewsTab}
          onChangeNewsTab={setActiveNewsTab}
          onRemoveNewsHubFilterTicker={(tickerToRemove) => {
            const nextTickers = newsHubFilterTickers.filter(
              (t) => t.toUpperCase() !== tickerToRemove.toUpperCase()
            );
            setNewsHubFilterTickers(nextTickers);
            const cmd = nextTickers.length > 0 ? `NEWS ${nextTickers.join(' ')}` : 'NEWS ';
            lastPrefilledCommandRef.current = cmd;
            setCurrentCommand(cmd);
          }}
          onClearNewsHubFilter={() => {
            setNewsHubFilterTickers([]);
            lastPrefilledCommandRef.current = 'NEWS ';
            setCurrentCommand('NEWS ');
          }}
          onRefreshEconomics={() => fetchFredEconomics(true)}
          onRefreshCurrencies={() => fetchFredCurrencies(true)}
          onRunTerminalCommand={(cmd) => {
            setCurrentCommand(cmd);
            executeCommand(cmd);
          }}
          onExecuteCommand={(cmd) => {
            const trimmed = cmd.trim();
            const prefixMatch = extractRecognizedCommandPrefix(trimmed);
            const formatted = prefixMatch && !trimmed.includes(' ')
              ? formatCommandInput(trimmed)
              : cmd;
            setCurrentCommand(formatted);
            const terminalInput = document.getElementById('terminal-input') as HTMLInputElement | null;
            if (terminalInput) {
              terminalInput.focus();
              const len = formatted.length;
              terminalInput.setSelectionRange(len, len);
            }
          }}
          onSelectScreen={handleSelectScreen}
          onSelectTicker={(ticker) => {
            handleSelectTicker(ticker);
            if (activeScreen !== 'NEWS' && activeScreen !== 'INST' && activeScreen !== 'POLY' && activeScreen !== 'DES') {
              setActiveScreen('GP');
            }
          }}
          onFilterNewsTicker={(ticker) => {
            const sym = ticker.trim().toUpperCase();
            if (sym) {
              executeCommand(`NEWS ${sym}`);
            }
          }}
          pendingAiQuery={pendingAiQuery}
          onClearPendingAiQuery={() => setPendingAiQuery(null)}
          askPrefillPrompt={askPrefillPrompt}
          onClearAskPrefillPrompt={() => setAskPrefillPrompt(null)}
          tickerCommandSubmissionSignal={tickerCommandSubmissionSignal}
          congressSubmissionSignal={congressSubmissionSignal}
          onActiveInstTabChange={setActiveInstTab}
          activeDesTab={activeDesTab}
          onActiveDesTabChange={setActiveDesTab}
          onCongressPoliticianSearchChange={(query) => {
            if (activeScreen === 'INST') {
              const cmd = query.trim() ? `CON ${query.trim()}` : formatCommandInput('CON');
              lastPrefilledCommandRef.current = cmd;
              setCurrentCommand(cmd);
              setCongressSubmissionSignal({ id: Date.now(), politician: query.trim() });
            }
          }}
          focusAskQuorixSignal={focusAskQuorixSignal}
          onTickTimeChange={setTickTime}
        />
      </div>

      {/* Scrolling News Headline Ticker */}
      <NewsTicker />

      {/* Bottom status boundary line */}
      <footer className="bg-black text-xs text-zinc-300 border-t border-[#333] px-3 py-1.5 flex justify-center items-center gap-2 select-none font-mono">
        <span>
          {(() => {
            const currentYear = new Date().getFullYear();
            const copyrightYear = currentYear > 2026 ? `2026–${currentYear}` : "2026";
            return `QUORIX © ${copyrightYear} Chris Adkins`;
          })()}
        </span>
        <span aria-hidden="true" className="text-zinc-400">·</span>
        <a
          href="https://forms.gle/yy4kk11Mu47rxcZ28"
          target="_blank"
          rel="noopener noreferrer"
          className="text-zinc-300 hover:text-[#ff9900] hover:underline focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] rounded-xs transition-colors"
        >
          Feedback
        </a>
      </footer>
      <TerminalGlossaryModal
        isOpen={globalGlossaryOpen}
        onClose={() => setGlobalGlossaryOpen(false)}
        initialCode={globalGlossaryCode}
      />
    </div>
  );
}

