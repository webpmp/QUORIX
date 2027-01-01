import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { MessageView, QIMessage, TraceStep } from './MessageView';
import { ConversationStarters, pickStarterContext } from './ConversationStarters';
import { ModelSwitcher, ModelSwitcherDrawer, loadQiModelPrefs } from './ModelSwitcher';
import { buildQiHistory, updateActiveTickers } from '../utils/qiConversationContext';
import { RESERVED_COMMAND_TOKENS } from '../utils/terminalCommands';
import { fetchFndFundamentals } from '../utils/fundamentalsClient';
import { buildQiFundamentalsPayload, type QiFundamentalsPayload } from '../utils/qiFundamentals';
import type { QiChartPeriod, QiFundamentalsPeriod } from '../utils/qiQueryClassifier';
import type { QiChartPayload } from './QiChartBlock';
import type { QiModelPrefs, QiModelsResponse } from '../server/qiModelRegistry';
import { RefreshTimestamp } from './RefreshTimestamp';
import {
  getSidebarCommands,
  hideAllSidebarCommands,
  loadCommandVisibilityPreferences,
  PERMANENT_VISIBLE_COMMAND_CODE,
  saveCommandVisibilityPreferences,
  showAllSidebarCommands,
  TERMINAL_COMMAND_VISIBILITY_VERSION,
  toggleCommandVisibility,
} from '../utils/commandVisibility';
import {
  loadNewsTapeSettings,
  NEWS_TAPE_SETTINGS_VERSION,
  saveNewsTapeSettings,
} from '../utils/newsTapeSettings';
import TerminalGlossaryModal from './PortfolioGlossaryModal';
import {
  StockData,
  EconomicIndicator,
  CurrencyPair,
  FredMacroMetric,
  FredReleaseDate,
} from '../types';
import { FredFeedStatus } from '../App';
import ChartWidget from './ChartWidget';
import ErrorBoundary from './ErrorBoundary';
import {
  scoreArticleForTicker,
  isBroadMarketRoundup,
  getActiveTickerGroup,
  GP_STRONG_ALIASES,
  normalizeCompanyName,
} from '../utils/gpNewsRelevance';
import CorrelationAnalyzerScreen from './CorrelationAnalyzerScreen';
import { CurrenciesScreen } from './CurrenciesScreen';
import { InsiderTradingPanel } from './InsiderTradingPanel';
import PolymarketScreen from './PolymarketScreen';
import InstitutionalActivityScreen from './InstitutionalActivityScreen';
import PortfolioRiskMonitorScreen from './PortfolioRiskMonitorScreen';
import UnusualActivityScreen from './UnusualActivityScreen';
import HiloScreen from './HiloScreen';
import OptionsScreen from './OptionsScreen';
import {
  countDistinctTradingDays,
  deduplicateAndSortHistoricalBars,
  getHistoricalBarEasternIsoDate,
  isClosingPriceSnapshotBar,
  matchEarningsDatesToBars,
  selectBestHistoricalBars,
  groupHistoricalBarsByDay,
  isMarketOpen,
  getEasternDateParts,
  getMsUntilSessionClose,
  type HistoricalPriceBar,
} from '../utils/historicalPricing';
import NewsPaywallBadge from './NewsPaywallBadge';
import NewsCard, { assignLeadTickers, buildSparklinePoints, cleanHeadline, cleanSummary, computeNewsGridCapacity, extractSparklineCloses, formatDisplayTime } from './NewsCard';
import NewsRow from './NewsRow';
import { NewsSentimentHero } from './NewsSentimentHero';
import {
  analyzeDailyMarketSentiment,
  isEligibleNewsArticle,
  buildCardPerformanceFromDailyBars,
  buildTickerSentimentScreen,
  computeTickerPerformanceFromDailyBars,
  getNewsArticleKey,
  getPrimarySectorForTicker,
  getRelatedTickers,
  mergeNewsArticles,
  resolveArticleRelatedTickers,
  resolveArticlesTickersMap,
  resolveCardPerformance,
  type CardPerformanceSnapshot,
  type TickerPricePerformance,
  type TickerSentimentScreenData,
} from '../utils/newsSentiment';
import type { NewsHubEtfSignalsResponse } from '../server/sectorRotationService';
import {
  formatNewsSourceLabel,
  isNewsItemPaywalled,
  subscribePaywallUpdates,
  syncNewsPaywallStatuses,
} from '../utils/newsPaywall';
import { normalizeEcoCategory, ECO_RELEASE_CATEGORIES } from '../utils/ecoReleaseFilter';
import { Send, AlertCircle, RefreshCw, Search, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, X, Tv, CalendarRange, LayoutGrid, Eye, EyeOff, Star } from 'lucide-react';
import { QuorixTvGuide } from './QuorixTvGuide';
import {
  computeVideoProgressUpdate,
  loadQtvProgressStore,
  saveQtvProgressStore,
  type QtvProgressMap,
} from '../utils/qtvProgress';
import {
  buildQtvTickerKeywordSets,
  matchesQtvTickerFilter,
} from '../utils/qtvFilter';
import { QuorixTvDiscovery } from './QuorixTvDiscovery';
import { QuorixTvHeroPlayer } from './QuorixTvHeroPlayer';
import { QuorixTvRelatedVideos } from './QuorixTvRelatedVideos';
import {
  deriveUpNextTvVideoId,
  findNextTvVideo,
  isRecentlyPublishedVideo,
  selectNextChannelQueueVideo,
  type QuorixTvBroadcasterSection,
  type QuorixTvFeedResponse,
  type QuorixTvVideo,
} from './quorixTvTypes';
import CompanyLogo, { isCompanyEquitySymbol, splitReportTitleAndBody } from './CompanyLogo';
import { isInsiderTradingEligible } from '../utils/insiderTrading';
import {
  fetchSecurityDailyHistory,
  getCachedSecurityDailyHistory,
} from '../utils/dailyHistoryClient';
import CompanyIdentityBar from './CompanyIdentityBar';
import { StructuredDesReport, StructuredAnrReport } from '../utils/reportFormatting';
import FundamentalsPanel from './FundamentalsPanel';
import StockScreenerScreen from './StockScreenerScreen';
import { DesOverviewSkeleton, Skeleton } from './Skeleton';

interface WorkspaceProps {
  activeScreen: string;
  selectedTicker: string;
  hasResearchedTicker?: boolean;
  stocks: Record<string, StockData>;
  trackedTickers?: string[];
  onToggleTrackTicker?: (ticker: string) => void;
  corrSeedTicker?: { id: number; symbol: string } | null;
  currencies: CurrencyPair[];
  selectedCurrency?: string | null;
  onSelectCurrency?: (code: string) => void;
  economics: EconomicIndicator[];
  fredMacroMetrics?: FredMacroMetric[];
  fredReleases?: FredReleaseDate[];
  fredEconomicsStatus?: FredFeedStatus;
  fredCurrenciesStatus?: FredFeedStatus;
  selectedEcoCategory?: string | null;
  newsHubFilterTicker?: string | null;
  newsHubFilterTickers?: string[];
  activeNewsTab?: 'LATEST' | 'TV';
  onChangeNewsTab?: (tab: 'LATEST' | 'TV') => void;
  onRemoveNewsHubFilterTicker?: (ticker: string) => void;
  onClearNewsHubFilter?: () => void;
  onRefreshEconomics?: () => void;
  onRefreshCurrencies?: () => void;
  onExecuteCommand: (cmd: string) => void;
  onRunTerminalCommand?: (cmd: string) => void;
  onSelectScreen?: (screenCode: string) => void;
  onSelectTicker?: (ticker: string) => void;
  onFilterNewsTicker?: (ticker: string) => void;
  pendingAiQuery?: { id: number; text: string } | null;
  onClearPendingAiQuery?: () => void;
  askPrefillPrompt?: { id: number; text: string } | null;
  onClearAskPrefillPrompt?: () => void;
  focusAskQuorixSignal?: number;
  tickerCommandSubmissionSignal?: { id: number; screen: string; ticker: string } | null;
  congressSubmissionSignal?: { id: number; politician: string } | null;
  onActiveInstTabChange?: (tab: string) => void;
  activeDesTab?: 'OVERVIEW' | 'FUNDAMENTALS';
  onActiveDesTabChange?: (tab: 'OVERVIEW' | 'FUNDAMENTALS') => void;
  onCongressPoliticianSearchChange?: (query: string) => void;
  onTickTimeChange?: (val: string) => void;
  initialHpEarningsDates?: Record<string, string[]>;
}

type DiagnosticProviderId = 'ALPACA' | 'ALPHA_VANTAGE' | 'NEWS_API' | 'NEWSDATA' | 'FRED' | '3SPREAD';
type DiagnosticStatus = 'READY' | 'TESTING' | 'CONNECTED' | 'FAILED';

interface DiagnosticPipelineRow {
  id: DiagnosticProviderId;
  label: string;
  category: 'STOCK MARKET DATA' | 'NEWS & BUSINESS DATA' | 'INSTITUTIONAL DATA' | 'ECONOMIC DATA';
  description: string;
}

interface DiagnosticStatusEntry {
  status: DiagnosticStatus;
  message: string;
  latencyMs?: number;
}

const DIAGNOSTIC_PIPELINES: readonly DiagnosticPipelineRow[] = [
  {
    id: 'ALPACA',
    label: 'ALPACA API',
    category: 'STOCK MARKET DATA',
    description: 'Executes a lightweight market data request to verify Alpaca API authentication and connectivity.',
  },
  {
    id: 'ALPHA_VANTAGE',
    label: 'ALPHA VANTAGE',
    category: 'STOCK MARKET DATA',
    description: 'Executes a lightweight $AAPL quote lookup to verify Alpha Vantage authentication and market data connectivity.',
  },
  {
    id: 'NEWS_API',
    label: 'NEWS API',
    category: 'NEWS & BUSINESS DATA',
    description: 'Runs a minimal single-headline US business query to verify News API credentials and quota access.',
  },
  {
    id: 'NEWSDATA',
    label: 'NEWSDATA.IO',
    category: 'NEWS & BUSINESS DATA',
    description: 'Executes a minimal business news probe to validate Newsdata.io authentication and feed availability.',
  },
  {
    id: '3SPREAD',
    label: '3SPREAD',
    category: 'INSTITUTIONAL DATA',
    description: 'Queries the lightweight 3spread data-as-of metadata endpoint to confirm Form 13F API authentication.',
  },
  {
    id: 'FRED',
    label: 'FRED (ST. LOUIS FED)',
    category: 'ECONOMIC DATA',
    description: 'Fetches the latest Fed Funds (DFF) observation to verify St. Louis Fed FRED API authentication.',
  },
];

function createInitialDiagnosticsState(): Record<DiagnosticProviderId, DiagnosticStatusEntry> {
  return {
    ALPACA: { status: 'READY', message: '' },
    ALPHA_VANTAGE: { status: 'READY', message: '' },
    NEWS_API: { status: 'READY', message: '' },
    NEWSDATA: { status: 'READY', message: '' },
    FRED: { status: 'READY', message: '' },
    '3SPREAD': { status: 'READY', message: '' },
  };
}

import { getMarketTimeDetails } from '../utils/marketHours';

function getAnrConsensusRating(reportText: string): { label: string; colorClass: string } {
  if (!reportText) {
    return { label: '', colorClass: 'text-zinc-300' };
  }

  let raw = '';
  const recLineMatch = reportText.match(/RECOMMENDATION\s*:\s*([A-Z_ -]+?)(?:\s*\||\r?\n|$)/i);
  if (recLineMatch?.[1]) {
    raw = recLineMatch[1].replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
  } else {
    const fallbackMatch = reportText.match(
      /\b(STRONG[\s_]+BUY|STRONG[\s_]+SELL|OUTPERFORM|UNDERPERFORM|BUY|HOLD|SELL)\b/i
    );
    if (fallbackMatch?.[1]) {
      raw = fallbackMatch[1].replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
    }
  }

  if (!raw || raw === 'NONE' || raw === 'N/A') {
    return { label: 'N/A', colorClass: 'text-zinc-300' };
  }

  let colorClass = 'text-zinc-300';
  if (raw.includes('BUY') || raw === 'OUTPERFORM') {
    colorClass = 'text-[#00ff00]';
  } else if (raw.includes('SELL') || raw === 'UNDERPERFORM') {
    colorClass = 'text-[#ff4444]';
  } else if (raw === 'HOLD' || raw === 'NEUTRAL') {
    colorClass = 'text-[#ff9900]';
  }

  return { label: raw, colorClass };
}

function findMentionedTickers(title: string, stocks: Record<string, any>): string[] {
  const text = title.toUpperCase();
  const tickerList = Object.keys(stocks);
  const found: string[] = [];
  tickerList.forEach(ticker => {
    const regex = new RegExp(`\\b${ticker}\\b`, 'i');
    if (regex.test(text)) {
      found.push(ticker);
    }
  });
  return found;
}

export default function Workspace({
  activeScreen,
  selectedTicker,
  hasResearchedTicker = false,
  stocks,
  trackedTickers = [],
  onToggleTrackTicker,
  corrSeedTicker = null,
  currencies,
  selectedCurrency,
  onSelectCurrency,
  economics,
  fredMacroMetrics = [],
  fredReleases = [],
  fredEconomicsStatus,
  fredCurrenciesStatus,
  selectedEcoCategory = null,
  newsHubFilterTicker = null,
  newsHubFilterTickers = [],
  activeNewsTab,
  onChangeNewsTab,
  onRemoveNewsHubFilterTicker,
  onClearNewsHubFilter,
  onRefreshEconomics,
  onRefreshCurrencies,
  onExecuteCommand,
  onRunTerminalCommand,
  onSelectScreen,
  onSelectTicker,
  onFilterNewsTicker,
  pendingAiQuery,
  onClearPendingAiQuery,
  askPrefillPrompt,
  onClearAskPrefillPrompt,
  tickerCommandSubmissionSignal,
  congressSubmissionSignal,
  focusAskQuorixSignal = 0,
  onTickTimeChange,
  initialHpEarningsDates,
  onActiveInstTabChange,
  activeDesTab = 'OVERVIEW',
  onActiveDesTabChange,
  onCongressPoliticianSearchChange,
}: WorkspaceProps) {
  // AI assistant conversational state (ASK)
  const [messages, setMessages] = useState<Array<{ sender: 'user' | 'terminal'; text: string; links?: any[] }>>([]);
  const [userInput, setUserInput] = useState(() => askPrefillPrompt?.text || '');
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [examplesExpanded, setExamplesExpanded] = useState(true);
  const [modelPanelOpen, setModelPanelOpen] = useState(false);
  const [releaseSearch, setReleaseSearch] = useState(() => selectedEcoCategory || '');
  const [pressReleasesOnly, setPressReleasesOnly] = useState(false);

  // Synchronize ECO command parameter into the RELEASE table filter input
  useEffect(() => {
    setReleaseSearch(selectedEcoCategory ? selectedEcoCategory.toUpperCase() : '');
  }, [selectedEcoCategory]);
  const lastProcessedQueryIdRef = useRef<number | null>(null);
  const lastProcessedPrefillIdRef = useRef<number | null>(null);
  const lastPrefillTextRef = useRef<string | null>(askPrefillPrompt?.text || null);
  const askScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastMessageRef = useRef<HTMLDivElement | null>(null);
  const prevMessagesLenRef = useRef<number>(0);
  const bwriteInputRef = useRef<HTMLInputElement | null>(null);
  const shouldRefocusAskRef = useRef<boolean>(false);

  useEffect(() => {
    if (isAiLoading || !shouldRefocusAskRef.current) return;
    shouldRefocusAskRef.current = false;
    const input = bwriteInputRef.current;
    if (!input) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== input) return;
    if (window.getSelection()?.toString()) return;
    input.focus();
  }, [isAiLoading]);

  useEffect(() => {
    try {
      localStorage.removeItem('quorix_ask_font_size_idx');
      localStorage.removeItem('quorix_bwrite_font_size_idx');
    } catch {
      // ignore storage errors
    }
  }, []);

  const [qiModelPrefs, setQiModelPrefs] = useState<QiModelPrefs>(() => loadQiModelPrefs());
  const [qiModelsData, setQiModelsData] = useState<QiModelsResponse | null>(null);
  const [activeTickers, setActiveTickers] = useState<string[]>([]);
  const [qiPendingStatus, setQiPendingStatus] = useState<string>('CONNECTING TO MODEL');
  const [qiTraceSteps, setQiTraceSteps] = useState<TraceStep[]>([]);
  const qiStatusQueueRef = useRef<{ current: string; lastShownAt: number }>({ current: 'CONNECTING TO MODEL', lastShownAt: 0 });
  const chartSwitchSeqRef = useRef<WeakMap<object, number>>(new WeakMap());
  const fndSwitchSeqRef = useRef<WeakMap<object, number>>(new WeakMap());
  const chartPeriodCacheRef = useRef<Map<string, QiChartPayload>>(new Map());

  const makeChartPeriodHandler = (targetMsg: any) => async (sym: string, period: QiChartPeriod) => {
    const seq = (chartSwitchSeqRef.current.get(targetMsg) ?? 0) + 1;
    chartSwitchSeqRef.current.set(targetMsg, seq);

    // Seed cache with the initial payload if not yet cached
    const initialPayload = targetMsg?.payload as QiChartPayload | undefined;
    if (initialPayload?.type === 'chart' && initialPayload.series?.length >= 2) {
      const initKey = `${initialPayload.ticker}:${initialPayload.period}`;
      if (!chartPeriodCacheRef.current.has(initKey)) {
        chartPeriodCacheRef.current.set(initKey, initialPayload);
      }
    }

    const cacheKey = `${sym}:${period}`;
    const cached = chartPeriodCacheRef.current.get(cacheKey);
    if (cached) {
      if (chartSwitchSeqRef.current.get(targetMsg) !== seq) return;
      setMessages((prev) =>
        prev.map((m) => (m === targetMsg ? { ...m, text: cached.caption, payload: cached } : m))
      );
      return;
    }

    const res = await fetch(`/api/market/history?symbol=${encodeURIComponent(sym)}&interval=${encodeURIComponent(period)}`);
    if (!res.ok) {
      throw new Error(`Couldn't load ${period} chart for ${sym} (${res.status}).`);
    }
    const json = await res.json();
    const raw: any[] = Array.isArray(json?.history) ? json.history : Array.isArray(json?.data) ? json.data : [];
    const sorted = [...raw].sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
    const series = sorted
      .map((p) => ({
        time: typeof p.time === 'string' ? p.time : new Date((Number(p.timestamp) || 0) * 1000).toISOString(),
        close: Number(p.close),
        high: typeof p.high === 'number' ? p.high : undefined,
        low: typeof p.low === 'number' ? p.low : undefined,
      }))
      .filter((p) => Number.isFinite(p.close));
    if (series.length < 2) {
      throw new Error(period === '1D' ? `No intraday data for ${sym} right now.` : `No ${period} data for ${sym} right now.`);
    }
    if (chartSwitchSeqRef.current.get(targetMsg) !== seq) return;
    const first = series[0].close;
    const last = series[series.length - 1].close;
    const pct = ((last - first) / first) * 100;
    const periodHigh = Math.max(...series.map((p) => p.high ?? p.close));
    const periodLow = Math.min(...series.map((p) => p.low ?? p.close));
    const caption = `${sym} ${period}: $${first.toFixed(2)} -> $${last.toFixed(2)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%), High $${periodHigh.toFixed(2)}, Low $${periodLow.toFixed(2)}`;
    const nextPayload: QiChartPayload = {
      type: 'chart',
      ticker: sym,
      period,
      periodNote: undefined,
      series,
      caption,
      source: 'YAHOO',
    };
    chartPeriodCacheRef.current.set(cacheKey, nextPayload);
    setMessages((prev) =>
      prev.map((m) => (m === targetMsg ? { ...m, text: caption, payload: nextPayload } : m))
    );
  };

  const makeFundamentalsPeriodHandler = (targetMsg: any) => async (sym: string, periodType: QiFundamentalsPeriod) => {
    const seq = (fndSwitchSeqRef.current.get(targetMsg) ?? 0) + 1;
    fndSwitchSeqRef.current.set(targetMsg, seq);
    const json = await fetchFndFundamentals(sym, periodType);
    if (fndSwitchSeqRef.current.get(targetMsg) !== seq) return;
    setMessages((prev) =>
      prev.map((m) => {
        if (m !== targetMsg) return m;
        const prevPayload = m.payload as QiFundamentalsPayload | undefined;
        const cardReqs = (prevPayload?.cards || [{ id: 'chart-revenue-earnings', focuses: ['revenue'] }]).map((c) => ({
          id: c.id,
          focuses: c.focuses,
        }));
        const nextPayload = buildQiFundamentalsPayload(sym, periodType, cardReqs, json);
        return {
          ...m,
          text: nextPayload.cards.map((c) => c.caption).join(' '),
          payload: nextPayload,
        };
      })
    );
  };

  const fetchQiModels = useCallback(async (forceRefresh = false) => {
    try {
      const res = await fetch(`/api/qi/models${forceRefresh ? '?refresh=1' : ''}`);
      if (res.ok) {
        const data = await res.json();
        setQiModelsData(data);
      }
    } catch {
      // ignore fetch errors
    }
  }, []);

  useEffect(() => {
    if (activeScreen === 'ASK' || activeScreen === 'BWRITE') {
      fetchQiModels(false);
    }
  }, [activeScreen, fetchQiModels]);

  const starterContext = useMemo(
    () =>
      pickStarterContext({
        selectedTicker,
        hasResearchedTicker,
        trackedTickers,
        stocks,
      }),
    [selectedTicker, hasResearchedTicker, trackedTickers, stocks]
  );

  // Screen-specific loading states for server-side AI contents
  const [desData, setDesData] = useState<string>('');
  const [desHeadlines, setDesHeadlines] = useState<Array<{ date?: string; source?: string; title: string; url?: string }>>([]);
  const [anrData, setAnrData] = useState<string>('');
  const [desLoading, setDesLoading] = useState(false);
  const [anrLoading, setAnrLoading] = useState(false);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsError, setNewsError] = useState<string | null>(null);
  const [newsArticles, setNewsArticles] = useState<any[]>([]);
  // Dedicated GRAPH PRICE news pool (isolated from newsArticles to support GOOG/GOOGL dual-symbol merge)
  const [gpNewsArticles, setGpNewsArticles] = useState<any[]>([]);
  // Verified single-stock underlying resolution for leveraged ETFs (e.g. SNXX -> SNDK)
  const [etfUnderlying, setEtfUnderlying] = useState<{
    symbol: string;
    name: string | null;
  } | null>(null);
  const [gpInstrumentMeta, setGpInstrumentMeta] = useState<{
    symbol: string;
    instrumentType: string | null;
  } | null>(null);
  const etfUnderlyingCacheRef = useRef<Map<string, { symbol: string; name: string | null } | null>>(new Map());
  const [, setPaywallSyncVersion] = useState<number>(0);
  const [lastRefreshed, setLastRefreshed] = useState<number>(0);
  const lastNewsTickerRef = useRef<string>('');
  const newsRequestIdRef = useRef<number>(0);

  // Historical Price (HP) expanded hourly history state & per-symbol client cache (5-minute TTL)
  interface HpCacheEntry {
    symbol: string;
    bars: HistoricalPriceBar[];
    tradingDays: number;
    fetchedAt: number;
    warning: string | null;
  }
  const hpCacheRef = useRef<Map<string, HpCacheEntry>>(new Map());
  const [hpSymbolData, setHpSymbolData] = useState<HpCacheEntry | null>(null);
  const [hpLoading, setHpLoading] = useState<boolean>(false);
  const [hpError, setHpError] = useState<string | null>(null);
  const [hpDayIntent, setHpDayIntent] = useState<Record<string, 'expanded' | 'collapsed'>>({});
  const [marketSession, setMarketSession] = useState<{ isOpen: boolean; etDate: string }>(() => ({
    isOpen: isMarketOpen(),
    etDate: getEasternDateParts().isoDate,
  }));

  const refreshMarketSession = React.useCallback(() => {
    const now = new Date();
    setMarketSession({
      isOpen: isMarketOpen(now),
      etDate: getEasternDateParts(now).isoDate,
    });
  }, []);

  useEffect(() => {
    setHpDayIntent({});
    refreshMarketSession();
  }, [selectedTicker, refreshMarketSession]);

  useEffect(() => {
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshMarketSession();
      }
    };
    window.addEventListener('focus', refreshMarketSession);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', refreshMarketSession);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [refreshMarketSession]);

  useEffect(() => {
    if (!marketSession.isOpen) return;
    const msUntilClose = getMsUntilSessionClose(new Date());
    if (msUntilClose === null) return;
    const timer = window.setTimeout(() => {
      refreshMarketSession();
    }, msUntilClose + 50);
    return () => window.clearTimeout(timer);
  }, [marketSession.isOpen, marketSession.etDate, selectedTicker, refreshMarketSession]);

  const activeHpSym = (stocks[selectedTicker]?.symbol || selectedTicker || '').toUpperCase();
  const hpDisplayBars = useMemo(() => {
    const expandedBars =
      hpSymbolData && hpSymbolData.symbol === activeHpSym ? hpSymbolData.bars : [];
    const stockHistory = stocks[selectedTicker]?.history;
    const fallbackBars: HistoricalPriceBar[] = Array.isArray(stockHistory)
      ? stockHistory
      : [];
    return expandedBars.length > 0
      ? expandedBars
      : deduplicateAndSortHistoricalBars(fallbackBars);
  }, [hpSymbolData, activeHpSym, stocks, selectedTicker]);

  const hpDayGroups = useMemo(
    () => groupHistoricalBarsByDay(hpDisplayBars),
    [hpDisplayBars]
  );

  useEffect(() => {
    refreshMarketSession();
  }, [hpDisplayBars, refreshMarketSession]);

  const isHpDayExpanded = React.useCallback(
    (dateKey: string) => {
      const intent = hpDayIntent[dateKey];
      if (intent === 'expanded') return true;
      if (intent === 'collapsed') return false;
      return marketSession.isOpen && dateKey === marketSession.etDate;
    },
    [hpDayIntent, marketSession.isOpen, marketSession.etDate]
  );

  const toggleHpDay = React.useCallback(
    (dateKey: string) => {
      setHpDayIntent((prev) => {
        const currentIntent = prev[dateKey];
        const currentlyExpanded =
          currentIntent === 'expanded'
            ? true
            : currentIntent === 'collapsed'
            ? false
            : marketSession.isOpen && dateKey === marketSession.etDate;
        return {
          ...prev,
          [dateKey]: currentlyExpanded ? 'collapsed' : 'expanded',
        };
      });
    },
    [marketSession.isOpen, marketSession.etDate]
  );

  interface HpEarningsCacheEntry {
    symbol: string;
    reportedDates: string[];
    fetchedAt: number;
  }
  const hpEarningsCacheRef = useRef<Map<string, HpEarningsCacheEntry>>(new Map());
  const [hpEarningsData, setHpEarningsData] = useState<{
    symbol: string;
    reportedDates: string[];
  } | null>(null);

  // Settings Screen States
  type SettingsKeyId =
    | 'ALPHA_VANTAGE_API_KEY'
    | 'NEWS_API_KEY'
    | 'NEWSDATA_API_KEY'
    | 'FRED_API_KEY'
    | '3SPREAD_API_KEY';
  type CredentialSource = 'environment' | 'runtime' | 'none';
  interface CredentialMetaEntry {
    configured: boolean;
    source: CredentialSource;
    maskedValue: string;
  }

  const createEmptyCredentialMeta = (): Record<SettingsKeyId, CredentialMetaEntry> => ({
    ALPHA_VANTAGE_API_KEY: { configured: false, source: 'none', maskedValue: '' },
    NEWS_API_KEY: { configured: false, source: 'none', maskedValue: '' },
    NEWSDATA_API_KEY: { configured: false, source: 'none', maskedValue: '' },
    FRED_API_KEY: { configured: false, source: 'none', maskedValue: '' },
    '3SPREAD_API_KEY': { configured: false, source: 'none', maskedValue: '' },
  });

  const [alphaVantageKey, setAlphaVantageKey] = useState('');
  const [newsApiKey, setNewsApiKey] = useState('');
  const [newsdataKey, setNewsdataKey] = useState('');
  const [fredKey, setFredKey] = useState('');
  const [threeSpreadKey, setThreeSpreadKey] = useState('');
  const [alpacaConfigured, setAlpacaConfigured] = useState(false);
  const [savedKeysSnapshot, setSavedKeysSnapshot] = useState<Record<SettingsKeyId, string>>({
    ALPHA_VANTAGE_API_KEY: '',
    NEWS_API_KEY: '',
    NEWSDATA_API_KEY: '',
    FRED_API_KEY: '',
    '3SPREAD_API_KEY': '',
  });
  const [credentialMeta, setCredentialMeta] = useState<Record<SettingsKeyId, CredentialMetaEntry>>(
    createEmptyCredentialMeta
  );
  const [keysLoading, setKeysLoading] = useState(false);
  const [keysSaving, setKeysSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [cancelNotice, setCancelNotice] = useState(false);
  const [diagnostics, setDiagnostics] = useState<Record<DiagnosticProviderId, DiagnosticStatusEntry>>(
    createInitialDiagnosticsState
  );
  const testingProvidersRef = useRef<Set<DiagnosticProviderId>>(new Set());

  const isMaskedPlaceholder = (value: string) =>
    value.includes('••••') || value.includes('●●●●');

  const applyServerKeyStatus = (
    maskedSource?: Partial<Record<SettingsKeyId, string>>,
    credentialsSource?: Partial<Record<SettingsKeyId, CredentialMetaEntry>>
  ) => {
    const keys: SettingsKeyId[] = [
      'ALPHA_VANTAGE_API_KEY',
      'NEWS_API_KEY',
      'NEWSDATA_API_KEY',
      'FRED_API_KEY',
      '3SPREAD_API_KEY',
    ];
    const nextSnapshot = {} as Record<SettingsKeyId, string>;
    const nextMeta = createEmptyCredentialMeta();

    for (const id of keys) {
      const meta = credentialsSource?.[id];
      const masked =
        typeof meta?.maskedValue === 'string'
          ? meta.maskedValue
          : typeof maskedSource?.[id] === 'string'
          ? maskedSource[id] || ''
          : '';
      nextSnapshot[id] = masked;
      nextMeta[id] = meta
        ? {
            configured: Boolean(meta.configured),
            source: meta.source || (masked ? 'runtime' : 'none'),
            maskedValue: masked,
          }
        : {
            configured: Boolean(masked),
            source: masked ? 'runtime' : 'none',
            maskedValue: masked,
          };
    }

    setAlphaVantageKey(nextSnapshot.ALPHA_VANTAGE_API_KEY);
    setNewsApiKey(nextSnapshot.NEWS_API_KEY);
    setNewsdataKey(nextSnapshot.NEWSDATA_API_KEY);
    setFredKey(nextSnapshot.FRED_API_KEY);
    setThreeSpreadKey(nextSnapshot['3SPREAD_API_KEY']);
    setSavedKeysSnapshot(nextSnapshot);
    setCredentialMeta(nextMeta);
  };

  const fetchCurrentKeys = async () => {
    setKeysLoading(true);
    try {
      const response = await fetch('/api/settings/keys');
      const data = await response.json();
      const keySource = data.maskedKeys || data.keys;
      if (data.alpaca) {
        setAlpacaConfigured(Boolean(data.alpaca.configured));
      }
      if (data.success && (keySource || data.credentials)) {
        applyServerKeyStatus(keySource, data.credentials);
      }
    } catch (err) {
      console.error('Failed to fetch current keys:', err);
    } finally {
      setKeysLoading(false);
    }
  };

  const [hiddenSidebarCommands, setHiddenSidebarCommands] = useState<string[]>(() =>
    loadCommandVisibilityPreferences().hiddenCommands,
  );
  const [expandedSettingsSections, setExpandedSettingsSections] = useState<{
    market: boolean;
    news: boolean;
    economic: boolean;
    diagnostics: boolean;
  }>({
    market: false,
    news: false,
    economic: false,
    diagnostics: false,
  });

  const [newsTapeAutoStart, setNewsTapeAutoStart] = useState<boolean>(
    () => loadNewsTapeSettings().autoStart,
  );

  const updateNewsTapeAutoStart = (nextAutoStart: boolean) => {
    const saved = saveNewsTapeSettings({
      version: NEWS_TAPE_SETTINGS_VERSION,
      autoStart: nextAutoStart,
    });
    setNewsTapeAutoStart(saved.autoStart);
  };

  const updateHiddenSidebarCommands = (nextHidden: string[]) => {
    const saved = saveCommandVisibilityPreferences({
      version: TERMINAL_COMMAND_VISIBILITY_VERSION,
      hiddenCommands: nextHidden,
    });
    setHiddenSidebarCommands(saved.hiddenCommands);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('quorix-command-visibility-changed', {
          detail: saved.hiddenCommands,
        }),
      );
    }
  };

  const toggleSettingsSection = (
    section: 'market' | 'news' | 'economic' | 'diagnostics',
  ) => {
    setExpandedSettingsSections((prev) => ({
      ...prev,
      [section]: !prev[section],
    }));
  };

  const renderApiFormActions = () => (
    <div className="flex flex-col sm:flex-row items-center gap-3 pt-3 mt-3 select-none border-t border-[#3a3a3a]">
      <button
        type="submit"
        disabled={keysSaving || keysLoading}
        className="w-full sm:w-auto px-5 py-2.5 bg-[#ff9900] text-black font-extrabold rounded text-xs select-none hover:bg-amber-500 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
      >
        {keysSaving ? (
          <>
            <RefreshCw size={12} className="animate-spin" />
            <span>SAVING CONFIG...</span>
          </>
        ) : (
          <span>SAVE API CONFIGURATION</span>
        )}
      </button>

      <button
        type="button"
        onClick={handleCancelKeys}
        disabled={keysSaving || keysLoading}
        className="w-full sm:w-auto px-5 py-2.5 bg-[#111] hover:bg-[#222] border border-[#333] hover:border-zinc-500 text-zinc-300 hover:text-white font-extrabold rounded text-xs select-none transition-colors flex items-center justify-center cursor-pointer"
      >
        <span>CANCEL</span>
      </button>

      {saveSuccess && (
        <span className="text-[#00ff00] font-bold text-xs">
          ● CREDENTIALS STORED SAFELY IN SERVER MEMORY
        </span>
      )}

      {saveError && (
        <span className="text-[#ff4444] font-bold text-xs">
          ● {saveError}
        </span>
      )}

      {cancelNotice && (
        <span className="text-zinc-300 font-bold text-xs">
          ● CHANGES DISCARDED
        </span>
      )}
    </div>
  );

  useEffect(() => {
    if (activeScreen === 'SETT' || activeScreen === 'SETTINGS') {
      setExpandedSettingsSections({
        market: false,
        news: false,
        economic: false,
        diagnostics: false,
      });
      fetchCurrentKeys();
    }
  }, [activeScreen]);

  const handleSaveKeys = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeysSaving(true);
    setSaveSuccess(false);
    setSaveError('');
    setCancelNotice(false);
    try {
      const currentValues: Record<SettingsKeyId, string> = {
        ALPHA_VANTAGE_API_KEY: alphaVantageKey,
        NEWS_API_KEY: newsApiKey,
        NEWSDATA_API_KEY: newsdataKey,
        FRED_API_KEY: fredKey,
        '3SPREAD_API_KEY': threeSpreadKey,
      };

      // Never submit unchanged masked placeholders or environment-managed credentials
      const payload: Partial<Record<SettingsKeyId, string>> = {};
      (Object.keys(currentValues) as SettingsKeyId[]).forEach((id) => {
        if (credentialMeta[id]?.source === 'environment') return;
        const val = currentValues[id];
        if (val === savedKeysSnapshot[id]) return;
        if (isMaskedPlaceholder(val)) return;
        payload[id] = val;
      });

      const response = await fetch('/api/settings/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (response.ok && data.success) {
        if (data.maskedKeys || data.credentials) {
          applyServerKeyStatus(data.maskedKeys, data.credentials);
        }
        if (Object.prototype.hasOwnProperty.call(payload, 'ALPHA_VANTAGE_API_KEY')) {
          hpCacheRef.current.clear();
          hpEarningsCacheRef.current.clear();
        }
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
        window.dispatchEvent(new Event('quorix-settings-updated'));
        onRefreshEconomics?.();
        onRefreshCurrencies?.();
      } else {
        setSaveError(
          typeof data?.error === 'string' && data.error.trim()
            ? data.error
            : 'Unable to save API configuration. Verify the entered values.'
        );
      }
    } catch (err) {
      console.error('Failed to save API keys:', err);
      setSaveError('Unable to reach server to save API configuration.');
    } finally {
      setKeysSaving(false);
    }
  };

  const handleCancelKeys = () => {
    setAlphaVantageKey(savedKeysSnapshot.ALPHA_VANTAGE_API_KEY);
    setNewsApiKey(savedKeysSnapshot.NEWS_API_KEY);
    setNewsdataKey(savedKeysSnapshot.NEWSDATA_API_KEY);
    setFredKey(savedKeysSnapshot.FRED_API_KEY);
    setThreeSpreadKey(savedKeysSnapshot['3SPREAD_API_KEY']);
    setSaveSuccess(false);
    setSaveError('');
    setCancelNotice(true);
    setTimeout(() => setCancelNotice(false), 3000);
  };

  const runDiagnosticTest = async (providerId: DiagnosticProviderId) => {
    if (testingProvidersRef.current.has(providerId)) return;
    testingProvidersRef.current.add(providerId);

    setDiagnostics((prev) => ({
      ...prev,
      [providerId]: { status: 'TESTING', message: '' },
    }));

    const providerKeyIdMap: Partial<Record<DiagnosticProviderId, SettingsKeyId>> = {
      ALPHA_VANTAGE: 'ALPHA_VANTAGE_API_KEY',
      NEWS_API: 'NEWS_API_KEY',
      NEWSDATA: 'NEWSDATA_API_KEY',
      FRED: 'FRED_API_KEY',
      '3SPREAD': '3SPREAD_API_KEY',
    };
    const providerValueMap: Partial<Record<DiagnosticProviderId, string>> = {
      ALPHA_VANTAGE: alphaVantageKey,
      NEWS_API: newsApiKey,
      NEWSDATA: newsdataKey,
      FRED: fredKey,
      '3SPREAD': threeSpreadKey,
    };

    const keyId = providerKeyIdMap[providerId];
    const currentVal = keyId ? providerValueMap[providerId] : undefined;
    const isEnvManaged = keyId ? credentialMeta[keyId]?.source === 'environment' : true;
    const hasUnsavedCandidate =
      !isEnvManaged &&
      keyId &&
      currentVal !== undefined &&
      currentVal !== savedKeysSnapshot[keyId] &&
      currentVal.trim() !== '' &&
      !isMaskedPlaceholder(currentVal);

    try {
      const response = await fetch('/api/settings/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          hasUnsavedCandidate
            ? { provider: providerId, apiKey: currentVal }
            : { provider: providerId }
        ),
      });
      const data = await response.json();
      const connected = Boolean(response.ok && data?.success && data?.status === 'CONNECTED');
      setDiagnostics((prev) => ({
        ...prev,
        [providerId]: {
          status: connected ? 'CONNECTED' : 'FAILED',
          message:
            typeof data?.message === 'string' && data.message.trim()
              ? data.message
              : connected
              ? 'Connection verified successfully.'
              : 'Connection test failed. Verify the configured API key.',
          latencyMs: typeof data?.latencyMs === 'number' ? data.latencyMs : undefined,
        },
      }));
    } catch {
      setDiagnostics((prev) => ({
        ...prev,
        [providerId]: {
          status: 'FAILED',
          message: 'Unable to reach diagnostic endpoint. Verify server connectivity and retry.',
        },
      }));
    } finally {
      testingProvidersRef.current.delete(providerId);
    }
  };

  const currentStock = stocks[selectedTicker] || {
    symbol: selectedTicker,
    name: selectedTicker,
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

  // Normalize active filter tickers for NEWS HUB (supports newsHubFilterTickers array or legacy newsHubFilterTicker)
  const activeNewsHubFilterTickers = useMemo(() => {
    if (newsHubFilterTickers && newsHubFilterTickers.length > 0) {
      return Array.from(new Set(newsHubFilterTickers.map((t) => t.toUpperCase())));
    }
    if (newsHubFilterTicker) {
      return [newsHubFilterTicker.toUpperCase()];
    }
    return [];
  }, [newsHubFilterTickers, newsHubFilterTicker]);

  // QUORIX TV state (session-scoped to NEWS HUB)
  const [localNewsHubTab, setLocalNewsHubTab] = useState<'LATEST' | 'TV'>('LATEST');
  const [isNewsGlossaryOpen, setIsNewsGlossaryOpen] = useState<boolean>(false);

  useEffect(() => {
    const handleOpenGlossary = (e: Event) => {
      const custom = e as CustomEvent<{ screen?: string }>;
      if (custom.detail?.screen === 'NEWS') {
        setIsNewsGlossaryOpen(true);
      }
    };
    window.addEventListener('quorix:open-glossary', handleOpenGlossary);
    return () => window.removeEventListener('quorix:open-glossary', handleOpenGlossary);
  }, []);
  const newsHubTab = activeNewsTab ?? localNewsHubTab;
  const setNewsHubTab = (tab: 'LATEST' | 'TV') => {
    setLocalNewsHubTab(tab);
    onChangeNewsTab?.(tab);
  };
  const [quorixTvBroadcasters, setQuorixTvBroadcasters] = useState<QuorixTvBroadcasterSection[]>([]);
  const [quorixTvLoading, setQuorixTvLoading] = useState<boolean>(false);
  const [quorixTvLastRefreshed, setQuorixTvLastRefreshed] = useState<number>(0);
  const [quorixTvRefreshStatus, setQuorixTvRefreshStatus] = useState<'idle' | 'updated' | 'error'>('idle');
  const [refreshTimestampVisible, setRefreshTimestampVisible] = useState<boolean>(false);
  const refreshFadeTimerRef = useRef<number | null>(null);
  const QTV_REFRESH_INTERVAL_MS = 30 * 60 * 1000;
  const lastTvRefreshAtRef = useRef<number>(0);
  const knownTvVideoIdsRef = useRef<Set<string> | null>(null);
  const [newTvVideoIds, setNewTvVideoIds] = useState<Set<string>>(() => new Set());
  const [quorixTvError, setQuorixTvError] = useState<string | null>(null);
  const [selectedTvVideo, setSelectedTvVideo] = useState<QuorixTvVideo | null>(() => {
    try {
      const raw = sessionStorage.getItem('quorix_tv_playback_state');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { video?: QuorixTvVideo };
      return parsed?.video ?? null;
    } catch {
      return null;
    }
  });
  const [tvPlaybackState, setTvPlaybackState] = useState<{
    videoId: string;
    timeSeconds: number;
    isPlaying: boolean;
  } | null>(() => {
    try {
      const raw = sessionStorage.getItem('quorix_tv_playback_state');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        video?: QuorixTvVideo;
        timeSeconds?: number;
        isPlaying?: boolean;
      };
      if (!parsed?.video?.videoId) return null;
      return {
        videoId: parsed.video.videoId,
        timeSeconds: typeof parsed.timeSeconds === 'number' ? parsed.timeSeconds : 0,
        isPlaying: typeof parsed.isPlaying === 'boolean' ? parsed.isPlaying : true,
      };
    } catch {
      return null;
    }
  });
  const [playingTvVideoId, setPlayingTvVideoId] = useState<string | null>(null);
  const [tvRevealDone, setTvRevealDone] = useState<boolean>(false);
  useEffect(() => {
    if (!playingTvVideoId) {
      setTvRevealDone(false);
    }
  }, [playingTvVideoId]);
  const [cycleWatchedByScope, setCycleWatchedByScope] = useState<Record<string, string[]>>({});
  const [watchedTvVideoIds, setWatchedTvVideoIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('quorix_tv_watched_videos');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(parsed.filter((id): id is string => typeof id === 'string'));
        }
      }
    } catch {
      // Ignore storage errors
    }
    return new Set();
  });
  const markTvVideoWatched = (videoId: string) => {
    setWatchedTvVideoIds((prev) => {
      if (prev.has(videoId)) return prev;
      const next = new Set(prev);
      next.add(videoId);
      try {
        localStorage.setItem('quorix_tv_watched_videos', JSON.stringify(Array.from(next)));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };
  const [seenTvVideoIds, setSeenTvVideoIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('quorix_tv_seen_videos');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(parsed.filter((id): id is string => typeof id === 'string'));
        }
      }
    } catch {
      // Ignore storage errors
    }
    return new Set();
  });
  const markTvVideoSeen = (videoId: string) => {
    setSeenTvVideoIds((prev) => {
      if (prev.has(videoId)) return prev;
      const next = new Set(prev);
      next.add(videoId);
      try {
        localStorage.setItem('quorix_tv_seen_videos', JSON.stringify(Array.from(next)));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };
  const [playIntroOnSelect, setPlayIntroOnSelect] = useState<boolean>(true);
  const [floatingQtvActive, setFloatingQtvActive] = useState<boolean>(false);
  const tvHeroSlotRef = useRef<HTMLDivElement | null>(null);
  const tvHeroOverlayRef = useRef<HTMLDivElement | null>(null);
  const [tvHeroSlotRect, setTvHeroSlotRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const [tvHeroHeight, setTvHeroHeight] = useState<number | null>(null);
  const hasPlayedTvIntroRef = useRef<boolean>(false);
  const DEFAULT_QTV_CHANNEL_ID = 'bloomberg';
  const getDefaultQtvChannelIndex = (
    broadcasters: QuorixTvBroadcasterSection[],
    hiddenIds: Set<string>
  ): number => {
    const allEligible = broadcasters
      .filter((b) => b.videos.length > 0 || Boolean(b.error && b.error !== 'No recent videos available'))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    const visible = allEligible.filter((b) => !hiddenIds.has(b.id));
    const list = visible.length > 0 ? visible : allEligible.slice(0, 1);
    const idx = list.findIndex((b) => b.id === DEFAULT_QTV_CHANNEL_ID);
    return idx !== -1 ? idx : 0;
  };
  const [selectedChannelIndex, setSelectedChannelIndex] = useState<number>(0);
  const [qtvViewMode, setQtvViewMode] = useState<'CHANNELS' | 'GUIDE'>('CHANNELS');
  const [isTvAssetSidebarVisible, setIsTvAssetSidebarVisible] = useState(false);
  const [tvVideoProgressById, setTvVideoProgressById] = useState<QtvProgressMap>(() =>
    loadQtvProgressStore()
  );
  const handleTvVideoProgress = useCallback(
    (videoId: string, currentTimeSeconds: number, durationSeconds: number, ended: boolean) => {
      setTvVideoProgressById((prev) => {
        const updated = computeVideoProgressUpdate(prev[videoId], {
          currentTimeSeconds,
          durationSeconds,
          ended,
        });
        if (!updated) return prev;
        const next = { ...prev, [videoId]: updated };
        saveQtvProgressStore(next);
        return next;
      });
    },
    []
  );
  const [hiddenTvChannelIds, setHiddenTvChannelIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('quorix_tv_channel_visibility_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { hiddenIds?: unknown } | unknown[];
        const ids = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object' && Array.isArray(parsed.hiddenIds)
            ? parsed.hiddenIds
            : [];
        return new Set(ids.filter((id): id is string => typeof id === 'string'));
      }
    } catch {
      // Ignore storage errors
    }
    return new Set();
  });

  const [favoriteTvChannelIds, setFavoriteTvChannelIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('quorix_tv_channel_favorites_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { favoriteIds?: unknown } | unknown[];
        const ids = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object' && Array.isArray(parsed.favoriteIds)
            ? parsed.favoriteIds
            : [];
        return new Set(ids.filter((id): id is string => typeof id === 'string'));
      }
    } catch {
      // Ignore storage errors
    }
    return new Set();
  });

  useEffect(() => {
    if (quorixTvBroadcasters.length === 0) return;
    const validIds = new Set(quorixTvBroadcasters.map((b) => b.id));
    setHiddenTvChannelIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      if (!changed) return prev;
      try {
        localStorage.setItem(
          'quorix_tv_channel_visibility_v1',
          JSON.stringify({ version: 1, hiddenIds: Array.from(next) })
        );
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    setFavoriteTvChannelIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      if (!changed) return prev;
      try {
        localStorage.setItem(
          'quorix_tv_channel_favorites_v1',
          JSON.stringify({ version: 1, favoriteIds: Array.from(next) })
        );
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, [quorixTvBroadcasters]);
  const [channelDropdownOpen, setChannelDropdownOpen] = useState<boolean>(false);
  const channelDropdownRef = useRef<HTMLDivElement | null>(null);
  const tvDiscoveryScrollRef = useRef<HTMLDivElement | null>(null);
  const browsedChannelOverrideRef = useRef<boolean>(false);
  const consecutiveTvErrorsRef = useRef<number>(0);

  useEffect(() => {
    const el = tvDiscoveryScrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
    el.scrollLeft = 0;
  }, [selectedChannelIndex]);

  useEffect(() => {
    if (!channelDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (channelDropdownRef.current && !channelDropdownRef.current.contains(e.target as Node)) {
        setChannelDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setChannelDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [channelDropdownOpen]);

  const activeNewsHeaderRefreshTs = newsHubTab === 'TV' ? quorixTvLastRefreshed : lastRefreshed;
  useEffect(() => {
    if (refreshFadeTimerRef.current !== null) {
      window.clearTimeout(refreshFadeTimerRef.current);
      refreshFadeTimerRef.current = null;
    }
    if (activeNewsHeaderRefreshTs > 0) {
      setRefreshTimestampVisible(true);
      refreshFadeTimerRef.current = window.setTimeout(() => {
        refreshFadeTimerRef.current = null;
        setRefreshTimestampVisible(false);
      }, 4000);
    } else {
      setRefreshTimestampVisible(false);
    }
    return () => {
      if (refreshFadeTimerRef.current !== null) {
        window.clearTimeout(refreshFadeTimerRef.current);
        refreshFadeTimerRef.current = null;
      }
    };
  }, [activeNewsHeaderRefreshTs]);

  const handleManualSelectTvVideo = (video: QuorixTvVideo) => {
    browsedChannelOverrideRef.current = false;
    consecutiveTvErrorsRef.current = 0;
    const shouldPlayIntro = !hasPlayedTvIntroRef.current;
    if (shouldPlayIntro) {
      hasPlayedTvIntroRef.current = true;
    }
    setPlayIntroOnSelect(shouldPlayIntro);
    setPlayingTvVideoId(null);
    setSelectedTvVideo(video);
  };

  const advanceToNextTvVideo = (isError: boolean, filteredVideos?: QuorixTvVideo[]) => {
    if (selectedTvVideo?.broadcastStatus === 'live') {
      return;
    }
    if (filteredVideos !== undefined) {
      if (filteredVideos.length === 0) return;
      if (isError) {
        consecutiveTvErrorsRef.current += 1;
        if (consecutiveTvErrorsRef.current >= filteredVideos.length) {
          return;
        }
      } else {
        consecutiveTvErrorsRef.current = 0;
      }

      if (!selectedTvVideo) return;
      const currentIdx = filteredVideos.findIndex((v) => v.videoId === selectedTvVideo.videoId);
      if (filteredVideos.length === 1 && currentIdx === 0) {
        return;
      }
      const nextIdx = currentIdx === -1 ? 0 : (currentIdx + 1) % filteredVideos.length;
      const nextVideo = filteredVideos[nextIdx];
      if (nextVideo && nextVideo.videoId !== selectedTvVideo.videoId) {
        setPlayIntroOnSelect(false);
        setPlayingTvVideoId(null);
        setSelectedTvVideo(nextVideo);
      }
      return;
    }

    const totalVideos = quorixTvBroadcasters.reduce((sum, b) => sum + b.videos.length, 0);
    if (totalVideos === 0) return;

    if (isError) {
      consecutiveTvErrorsRef.current += 1;
      if (consecutiveTvErrorsRef.current >= totalVideos) {
        return;
      }
    } else {
      consecutiveTvErrorsRef.current = 0;
    }

    const pickFirstFromChannel = (startIdx: number): { channelIdx: number; video: QuorixTvVideo } | null => {
      for (let offset = 0; offset < quorixTvBroadcasters.length; offset++) {
        const idx = (startIdx + offset) % quorixTvBroadcasters.length;
        const ch = quorixTvBroadcasters[idx];
        if (ch && ch.videos.length > 0) {
          return { channelIdx: idx, video: ch.videos[0] };
        }
      }
      return null;
    };

    if (browsedChannelOverrideRef.current) {
      browsedChannelOverrideRef.current = false;
      const next = pickFirstFromChannel(selectedChannelIndex);
      if (next) {
        setSelectedChannelIndex(next.channelIdx);
        setPlayIntroOnSelect(false);
        setPlayingTvVideoId(null);
        setSelectedTvVideo(next.video);
      }
      return;
    }

    if (!selectedTvVideo) return;
    markTvVideoWatched(selectedTvVideo.videoId);
    const isFiltered = activeNewsHubFilterTickers.length > 0;
    const scopeKey = isFiltered
      ? `filtered:${activeNewsHubFilterTickers.map((t) => t.trim().toUpperCase()).sort().join(',')}`
      : selectedTvVideo.broadcasterId;
    const scopeSet = new Set<string>(cycleWatchedByScope[scopeKey] ?? Array.from(watchedTvVideoIds));
    const playingChannelIdx = quorixTvBroadcasters.findIndex(
      (b) => b.id === selectedTvVideo.broadcasterId
    );
    const queueVideos = isFiltered
      ? quorixTvBroadcasters
          .flatMap((b) => b.videos)
          .filter((v) =>
            activeNewsHubFilterTickers.some((t) =>
              `${v.title} ${v.broadcasterName}`.toUpperCase().includes(t.toUpperCase())
            )
          )
      : playingChannelIdx !== -1
        ? quorixTvBroadcasters[playingChannelIdx].videos
        : [];
    const { video: nextVideo, startNewCycle } = selectNextChannelQueueVideo({
      queueVideos,
      currentVideo: selectedTvVideo,
      cycleWatchedIds: scopeSet,
    });
    setCycleWatchedByScope((prev) => ({
      ...prev,
      [scopeKey]: startNewCycle
        ? [selectedTvVideo.videoId]
        : Array.from(new Set([...(prev[scopeKey] ?? Array.from(watchedTvVideoIds)), selectedTvVideo.videoId])),
    }));
    if (nextVideo) {
      if (isFiltered) {
        const nextChIdx = quorixTvBroadcasters.findIndex((b) => b.id === nextVideo.broadcasterId);
        if (nextChIdx !== -1) setSelectedChannelIndex(nextChIdx);
      }
      setPlayIntroOnSelect(false);
      setPlayingTvVideoId(null);
      setSelectedTvVideo(nextVideo);
    }
  };
  const [tvCols, setTvCols] = useState<number>(() => {
    if (typeof window === 'undefined') return 4;
    if (window.matchMedia('(min-width: 1024px)').matches) return 4;
    if (window.matchMedia('(min-width: 640px)').matches) return 3;
    return 2;
  });
  const heroContentRef = useRef<HTMLDivElement | null>(null);
  const [heroHeight, setHeroHeight] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqLg = window.matchMedia('(min-width: 1024px)');
    const mqSm = window.matchMedia('(min-width: 640px)');
    const updateCols = () => {
      if (mqLg.matches) setTvCols(4);
      else if (mqSm.matches) setTvCols(3);
      else setTvCols(2);
    };
    updateCols();
    mqLg.addEventListener('change', updateCols);
    mqSm.addEventListener('change', updateCols);
    return () => {
      mqLg.removeEventListener('change', updateCols);
      mqSm.removeEventListener('change', updateCols);
    };
  }, []);

  useEffect(() => {
    const el = heroContentRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateHeight = () => {
      const nextHeight = Math.ceil(el.getBoundingClientRect().height);
      setHeroHeight(nextHeight);
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeScreen, newsHubTab, selectedTvVideo, floatingQtvActive]);

  const fetchQuorixTvVideos = async (forceRefresh = false) => {
    if (quorixTvLoading) return;
    setQuorixTvLoading(true);
    setQuorixTvError(null);
    if (forceRefresh) {
      setQuorixTvRefreshStatus('idle');
    }
    try {
      const res = await fetch(`/api/quorix-tv/videos${forceRefresh ? '?refresh=1' : ''}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as QuorixTvFeedResponse;
      if (!Array.isArray(data?.broadcasters)) {
        throw new Error('Invalid response format');
      }
      const currentIds = new Set<string>();
      for (const b of data.broadcasters) {
        for (const v of b.videos) {
          if (v.videoId) currentIds.add(v.videoId);
        }
      }
      const nowMs = Date.now();
      const recentlyPublished = new Set<string>();
      for (const b of data.broadcasters) {
        for (const v of b.videos) {
          if (isRecentlyPublishedVideo(v.publishedAt, nowMs)) {
            recentlyPublished.add(v.videoId);
          }
        }
      }
      if (knownTvVideoIdsRef.current === null) {
        knownTvVideoIdsRef.current = currentIds;
        setNewTvVideoIds(recentlyPublished);
      } else {
        const newlyDiscovered = new Set<string>(recentlyPublished);
        for (const id of currentIds) {
          if (!knownTvVideoIdsRef.current.has(id)) {
            newlyDiscovered.add(id);
          }
        }
        knownTvVideoIdsRef.current = currentIds;
        setNewTvVideoIds(newlyDiscovered);
      }
      lastTvRefreshAtRef.current = Date.now();
      setQuorixTvBroadcasters(data.broadcasters);
      setQuorixTvLastRefreshed(data.fetchedAt || Date.now());
      if (!forceRefresh) {
        if (quorixTvBroadcasters.length === 0) {
          setSelectedChannelIndex(getDefaultQtvChannelIndex(data.broadcasters, hiddenTvChannelIds));
        }
      } else {
        setQuorixTvRefreshStatus('updated');
        window.setTimeout(() => {
          setQuorixTvRefreshStatus((prev) => (prev === 'updated' ? 'idle' : prev));
        }, 2500);
      }
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
      if (forceRefresh) {
        setQuorixTvRefreshStatus('error');
      } else {
        setQuorixTvError(`Unable to load QUORIX TV broadcaster feeds${detail}.`);
      }
    } finally {
      setQuorixTvLoading(false);
    }
  };

  const prevActiveScreenRef = useRef(activeScreen);
  const isTransitioningFromQtv =
    prevActiveScreenRef.current === 'NEWS' &&
    activeScreen !== 'NEWS' &&
    newsHubTab === 'TV' &&
    Boolean(selectedTvVideo) &&
    !floatingQtvActive;
  const effectiveFloatingQtvActive = floatingQtvActive || isTransitioningFromQtv;

  useEffect(() => {
    const wasNews = prevActiveScreenRef.current === 'NEWS';
    prevActiveScreenRef.current = activeScreen;

    if (activeScreen === 'NEWS' && newsHubTab === 'TV' && floatingQtvActive) {
      setPlayIntroOnSelect(false);
      setFloatingQtvActive(false);
      return;
    }

    if (activeScreen !== 'NEWS') {
      if (wasNews && newsHubTab === 'TV' && selectedTvVideo && !floatingQtvActive) {
        setPlayIntroOnSelect(false);
        setFloatingQtvActive(true);
        return;
      }
      if (!floatingQtvActive) {
        setSelectedTvVideo(null);
        setNewsHubTab('LATEST');
        setSelectedChannelIndex(getDefaultQtvChannelIndex(quorixTvBroadcasters, hiddenTvChannelIds));
      }
    }
  }, [activeScreen, floatingQtvActive, newsHubTab, selectedTvVideo]);

  useEffect(() => {
    if (activeScreen !== 'NEWS' || newsHubTab !== 'TV' || !selectedTvVideo || floatingQtvActive) {
      return;
    }
    const updatePosition = () => {
      const slot = tvHeroSlotRef.current;
      if (slot) {
        const rect = slot.getBoundingClientRect();
        setTvHeroSlotRect((prev) =>
          prev && prev.top === rect.top && prev.left === rect.left && prev.width === rect.width
            ? prev
            : { top: rect.top, left: rect.left, width: rect.width }
        );
      }
      const overlay = tvHeroOverlayRef.current;
      if (overlay) {
        const h = overlay.offsetHeight;
        if (h > 0) {
          setTvHeroHeight((prev) => (prev === h ? prev : h));
        }
      }
    };
    updatePosition();
    const rafId = window.requestAnimationFrame(updatePosition);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updatePosition) : null;
    if (ro) {
      if (tvHeroSlotRef.current) ro.observe(tvHeroSlotRef.current);
      if (tvHeroOverlayRef.current) ro.observe(tvHeroOverlayRef.current);
    }
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [activeScreen, newsHubTab, selectedTvVideo, floatingQtvActive]);

  useEffect(() => {
    if (activeScreen === 'NEWS' && newsHubTab === 'TV' && quorixTvBroadcasters.length === 0 && !quorixTvLoading) {
      void fetchQuorixTvVideos(false);
    }
  }, [activeScreen, newsHubTab, quorixTvBroadcasters.length, quorixTvLoading]);

  // Refresh channel videos when returning to QTV only if >= 30 minutes since last refresh
  useEffect(() => {
    if (
      activeScreen === 'NEWS' &&
      newsHubTab === 'TV' &&
      quorixTvBroadcasters.length > 0 &&
      !quorixTvLoading &&
      Date.now() - lastTvRefreshAtRef.current >= QTV_REFRESH_INTERVAL_MS
    ) {
      void fetchQuorixTvVideos(false);
    }
  }, [activeScreen, newsHubTab, selectedChannelIndex]);

  // Periodically check all configured channels for new uploads every 30 minutes while viewing NEWS -> TV
  useEffect(() => {
    if (activeScreen !== 'NEWS' || newsHubTab !== 'TV') return;
    const interval = window.setInterval(() => {
      void fetchQuorixTvVideos(true);
    }, QTV_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [activeScreen, newsHubTab]);

  // Resolve underlying stock for leveraged ETFs (e.g. SNXX -> SNDK)
  useEffect(() => {
    const sym = (selectedTicker || '').trim().toUpperCase();
    if (!sym) {
      setEtfUnderlying(null);
      return;
    }

    if (etfUnderlyingCacheRef.current.has(sym)) {
      setEtfUnderlying(etfUnderlyingCacheRef.current.get(sym) || null);
      return;
    }

    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/etf/underlying?symbol=${encodeURIComponent(sym)}`);
        if (!res.ok) {
          etfUnderlyingCacheRef.current.set(sym, null);
          if (active) setEtfUnderlying(null);
          return;
        }
        const json = await res.json();
        if (active) {
          if (json.success && json.hasSingleStockUnderlying && json.underlyingSymbol) {
            const entry = {
              symbol: json.underlyingSymbol.toUpperCase(),
              name: json.underlyingName || null,
            };
            etfUnderlyingCacheRef.current.set(sym, entry);
            setEtfUnderlying(entry);
          } else {
            etfUnderlyingCacheRef.current.set(sym, null);
            setEtfUnderlying(null);
          }
        }
      } catch {
        if (active) {
          etfUnderlyingCacheRef.current.set(sym, null);
          setEtfUnderlying(null);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [selectedTicker]);

  useEffect(() => {
    if (activeScreen !== 'GP') return;
    const sym = (selectedTicker || '').trim().toUpperCase();
    if (!sym || !isCompanyEquitySymbol(sym)) {
      setGpInstrumentMeta(sym ? { symbol: sym, instrumentType: 'INDEX' } : null);
      return;
    }

    const cached = getCachedSecurityDailyHistory(sym);
    if (cached) {
      setGpInstrumentMeta({ symbol: sym, instrumentType: cached.instrumentType || 'UNKNOWN' });
      return;
    }

    let active = true;
    setGpInstrumentMeta({ symbol: sym, instrumentType: null });
    fetchSecurityDailyHistory(sym)
      .then((series) => {
        if (active) {
          setGpInstrumentMeta({ symbol: sym, instrumentType: series.instrumentType || 'UNKNOWN' });
        }
      })
      .catch(() => {
        if (active) {
          setGpInstrumentMeta({ symbol: sym, instrumentType: 'UNKNOWN' });
        }
      });

    return () => {
      active = false;
    };
  }, [activeScreen, selectedTicker]);

  // Fetch or simulate server-side description on ticker search, and fetch initial/ticker news
  useEffect(() => {
    const isNewTicker = lastNewsTickerRef.current !== selectedTicker;
    const joinedFilterTickers = activeNewsHubFilterTickers.join(',');

    if (lastRefreshed === 0) {
      if (activeScreen === 'NEWS' && activeNewsHubFilterTickers.length === 0) {
        fetchAggregatedNews('', false);
      } else if (activeScreen === 'NEWS') {
        fetchAggregatedNews(joinedFilterTickers);
      } else {
        fetchAggregatedNews(selectedTicker);
      }
    } else if (activeScreen === 'GP' && isNewTicker) {
      setGpNewsArticles([]);
      fetchAggregatedNews(selectedTicker);
    } else if (activeScreen === 'NEWS') {
      const targetNewsTicker = joinedFilterTickers;
      if (lastNewsTickerRef.current !== targetNewsTicker) {
        fetchAggregatedNews(targetNewsTicker);
      }
    }

    if (activeScreen === 'ANR') {
      fetchScreenData('ANR', selectedTicker, setAnrData, setAnrLoading);
    } else if (activeScreen === 'NEWS') {
      const details = getMarketTimeDetails();
      const isMarketActive = details.isPreMarket || details.isCoreHours || details.isAfterHours;
      const oneHourInMs = 60 * 60 * 1000;

      if (lastRefreshed > 0 && isMarketActive && Date.now() - lastRefreshed >= oneHourInMs) {
        fetchAggregatedNews(joinedFilterTickers);
      }
    }
  }, [selectedTicker, activeScreen, lastRefreshed, activeNewsHubFilterTickers]);

  // DES Overview: reload only when the screen or ticker changes (not on news refreshes).
  // Superseded requests are aborted and their results/loading updates are ignored.
  useEffect(() => {
    if (activeScreen !== 'DES') return;
    const controller = new AbortController();
    let cancelled = false;
    fetchScreenData('DES', selectedTicker, setDesData, setDesLoading, setDesHeadlines, {
      signal: controller.signal,
      isCurrent: () => !cancelled,
    });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeScreen, selectedTicker]);

  // Load expanded hourly Historical Price archive on demand when HP screen is active (per-symbol cached)
  useEffect(() => {
    if (activeScreen !== 'HP') return;
    const sym = (selectedTicker || '').trim().toUpperCase();
    if (!sym) return;

    const HP_CLIENT_CACHE_TTL_MS = 5 * 60 * 1000;
    const cached = hpCacheRef.current.get(sym);
    if (cached && cached.bars.length > 0) {
      setHpSymbolData(cached);
      setHpError(null);
      if (Date.now() - cached.fetchedAt < HP_CLIENT_CACHE_TTL_MS) {
        setHpLoading(false);
        return;
      }
    } else {
      setHpSymbolData(null);
    }

    const controller = new AbortController();
    let cancelled = false;
    setHpLoading(true);
    setHpError(null);

    fetch(`/api/market/history?symbol=${encodeURIComponent(sym)}&interval=hp`, {
      signal: controller.signal,
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const incoming: HistoricalPriceBar[] =
          data?.success && Array.isArray(data.history) ? data.history : [];
        const prevBars = hpCacheRef.current.get(sym)?.bars || [];
        const bestBars = selectBestHistoricalBars(incoming, prevBars);

        if (bestBars.length > 0) {
          const entry: HpCacheEntry = {
            symbol: sym,
            bars: bestBars,
            tradingDays:
              typeof data?.tradingDays === 'number' && incoming.length === bestBars.length
                ? data.tradingDays
                : countDistinctTradingDays(bestBars),
            fetchedAt: Date.now(),
            warning: typeof data?.warning === 'string' ? data.warning : null,
          };
          hpCacheRef.current.set(sym, entry);
          setHpSymbolData(entry);
          setHpError(null);
        } else {
          setHpError(
            typeof data?.error === 'string' && data.error
              ? data.error
              : `Unable to load expanded historical prices for ${sym}.`
          );
        }
      })
      .catch((err: any) => {
        if (cancelled || err?.name === 'AbortError') return;
        setHpError(err?.message || `Network error loading historical prices for ${sym}.`);
      })
      .finally(() => {
        if (!cancelled) setHpLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeScreen, selectedTicker]);

  // Load Alpha Vantage historical quarterly earnings reported dates for HP row highlighting (per-symbol cached)
  useEffect(() => {
    if (activeScreen !== 'HP') return;
    const sym = (selectedTicker || '').trim().toUpperCase();
    if (!sym) return;

    const HP_EARNINGS_CLIENT_CACHE_TTL_MS = 30 * 60 * 1000;
    const cached = hpEarningsCacheRef.current.get(sym);
    if (cached) {
      setHpEarningsData({ symbol: cached.symbol, reportedDates: cached.reportedDates });
      if (Date.now() - cached.fetchedAt < HP_EARNINGS_CLIENT_CACHE_TTL_MS) {
        return;
      }
    } else {
      setHpEarningsData(null);
    }

    const controller = new AbortController();
    let cancelled = false;

    fetch(`/api/market/earnings?symbol=${encodeURIComponent(sym)}`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.success && Array.isArray(data.reportedDates)) {
          const reportedDates = data.reportedDates.filter(
            (d: unknown): d is string => typeof d === 'string'
          );
          hpEarningsCacheRef.current.set(sym, {
            symbol: sym,
            reportedDates,
            fetchedAt: Date.now(),
          });
          setHpEarningsData({ symbol: sym, reportedDates });
        }
      })
      .catch((err: any) => {
        if (cancelled || err?.name === 'AbortError') return;
        // Degrade gracefully: keep Historical Price Log rendering normally without earnings highlights
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeScreen, selectedTicker]);

  // Set up periodic check (every 60 seconds) to auto-update once an hour during market hours
  useEffect(() => {
    const interval = setInterval(() => {
      if (activeScreen === 'NEWS') {
        const details = getMarketTimeDetails();
        const isMarketActive = details.isPreMarket || details.isCoreHours || details.isAfterHours;
        const oneHourInMs = 60 * 60 * 1000;
        
        if (isMarketActive && Date.now() - lastRefreshed >= oneHourInMs) {
          fetchAggregatedNews(activeNewsHubFilterTickers.join(','));
        }
      }
    }, 60000);
    return () => clearInterval(interval);
  }, [activeScreen, lastRefreshed, selectedTicker, activeNewsHubFilterTickers]);

  useEffect(() => {
    const handleForceNewsRefresh = () => {
      fetchAggregatedNews(activeScreen === 'NEWS' ? activeNewsHubFilterTickers.join(',') : selectedTicker, true);
    };
    window.addEventListener('quorix-news-refresh', handleForceNewsRefresh);
    return () => window.removeEventListener('quorix-news-refresh', handleForceNewsRefresh);
  }, [selectedTicker, activeScreen, activeNewsHubFilterTickers]);

  useEffect(() => {
    return subscribePaywallUpdates(() => {
      setPaywallSyncVersion((v) => v + 1);
    });
  }, []);

  const fetchScreenData = async (
    screenKey: string,
    ticker: string,
    setDataFn: (val: string) => void,
    setLoadingFn: (val: boolean) => void,
    setHeadlinesFn?: (headlines: Array<{ date?: string; source?: string; title: string; url?: string }>) => void,
    options?: { signal?: AbortSignal; isCurrent?: () => boolean }
  ) => {
    const isCurrent = options?.isCurrent ?? (() => true);
    setLoadingFn(true);
    if (setHeadlinesFn) setHeadlinesFn([]);
    try {
      const response = await fetch('/api/terminal/analyze', {
        signal: options?.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: `${ticker} ${screenKey}`,
          ticker,
          screen: screenKey
        })
      });
      const data = await response.json();
      if (!isCurrent()) return;
      if (data.success) {
        setDataFn(data.output);
        if (setHeadlinesFn && Array.isArray(data.headlines)) {
          setHeadlinesFn(data.headlines);
        }
      } else {
        setDataFn(data.output || 'LIVE AI ANALYSIS UNAVAILABLE. CHECK GEMINI_API_KEY.');
      }
    } catch {
      if (!isCurrent()) return;
      setDataFn('UNABLE TO REACH LIVE TERMINAL ANALYSIS SERVICE.');
    } finally {
      if (isCurrent()) setLoadingFn(false);
    }
  };

  const fetchAggregatedNews = async (targetTicker = selectedTicker, force = false) => {
    const prevTicker = lastNewsTickerRef.current;
    lastNewsTickerRef.current = targetTicker;
    const currentRequestId = ++newsRequestIdRef.current;
    const isTickerSwitch = Boolean(targetTicker) && targetTicker !== prevTicker;
    // Show loading state if we have no articles yet, or when switching to a new ticker
    if (
      newsArticles.length === 0 ||
      isTickerSwitch ||
      (Boolean(targetTicker) && gpNewsArticles.length === 0)
    ) {
      setNewsLoading(true);
      setNewsError(null);
    }
    try {
      const fetchEndpoint = async (tickerSymbol: string, provider?: string) => {
        const params = new URLSearchParams();
        if (tickerSymbol) params.set('ticker', tickerSymbol);
        if (force) params.set('force', 'true');
        if (provider) params.set('provider', provider);
        const query = params.toString() ? `?${params.toString()}` : '';
        const fetchUrl = `/api/news/ticker${query}`;
        const response = await fetch(fetchUrl, {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        const rawText = await response.text();
        if (!response.ok || !contentType.includes('application/json') || rawText.trimStart().startsWith('<')) {
          throw new Error(!response.ok ? `HTTP ${response.status}` : 'Non-JSON response from news endpoint');
        }
        return JSON.parse(rawText);
      };

      // Independent staged loading for general News Hub (no specific targetTicker):
      // Start all four providers concurrently. Publish each section independently
      // as soon as its required data is ready:
      //   1. Hero (Daily Market Sentiment & Brief) renders without waiting for all 4 providers.
      //   2. Left detailed column publishes once (3 articles) and never reorders on late responses.
      //   3. Right compact column publishes once (remaining deduplicated articles) independently.
      // Any provider responding after a section is published cannot reorder or replace it.
      if (!targetTicker) {
        const shouldShowLoading = !headlinesReady || lastNewsTickerRef.current !== '';
        if (shouldShowLoading) {
          setNewsLoading(true);
        }
        if (force || (!leftHeadlinesReady && !rightHeadlinesReady)) {
          setHeroBriefReady(false);
          setLeftHeadlinesReady(false);
          setRightHeadlinesReady(false);
          setLeftHeadlineArticles([]);
          setRightHeadlineArticles([]);
        }
        const providers = ['alpaca', 'newsapi', 'newsdata', 'yahoo'];
        const INITIAL_NEWS_DEADLINE_MS = 5000;
        let finalized = false;
        let heroPublished = false;
        let leftPublished = false;
        let rightPublished = false;
        const leftKeys = new Set<string>();
        const collected: any[][] = [];

        const tryPublishStages = (isFinal = false) => {
          if (currentRequestId !== newsRequestIdRef.current) return;
          const merged = collected.reduce<any[]>(
            (acc, incoming) => mergeNewsArticles(acc, incoming),
            []
          );
          if (merged.length === 0) return;

          const eligible = merged.filter(isEligibleNewsArticle);
          const nextResolved = resolveArticlesTickersMap(
            merged,
            stocks,
            resolvedTickerMapRef.current
          );
          resolvedTickerMapRef.current = nextResolved;
          setResolvedTickerMap(nextResolved);

          // Stage 1: Hero brief renders as soon as eligible article data arrives
          if (!heroPublished && (eligible.length >= 2 || (isFinal && eligible.length > 0))) {
            heroPublished = true;
            setGeneralNewsArticles(merged);
            setHeroBriefReady(true);
          }

          // Stage 2: Left detailed column locks its first 3 eligible articles once
          if (!leftPublished && (eligible.length >= 3 || (isFinal && eligible.length > 0))) {
            leftPublished = true;
            const initialLeft = eligible.slice(0, 3);
            for (const item of initialLeft) {
              const k = getNewsArticleKey(item);
              if (k) leftKeys.add(k);
            }
            setLeftHeadlineArticles(initialLeft);
            setLeftHeadlinesReady(true);
          }

          // Stage 3: Right compact column locks non-duplicate articles independently
          if (!rightPublished) {
            const candidates = eligible.filter((item) => !leftKeys.has(getNewsArticleKey(item)));
            if ((leftPublished && candidates.length >= 3) || (isFinal && candidates.length > 0)) {
              rightPublished = true;
              setRightHeadlineArticles(candidates);
              setRightHeadlinesReady(true);
            } else if (!leftPublished && eligible.length >= 6) {
              const reservedLeftKeys = new Set(eligible.slice(0, 3).map((item) => getNewsArticleKey(item)));
              const rightOnly = eligible.filter((item) => !reservedLeftKeys.has(getNewsArticleKey(item)));
              if (rightOnly.length > 0) {
                rightPublished = true;
                setRightHeadlineArticles(rightOnly);
                setRightHeadlinesReady(true);
              }
            }
          }
        };

        let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
        const deadlinePromise = new Promise<void>((resolve) => {
          deadlineTimer = setTimeout(resolve, INITIAL_NEWS_DEADLINE_MS);
        });

        const allProvidersPromise = Promise.all(
          providers.map(async (prov) => {
            try {
              const pData = await fetchEndpoint('', prov);
              if (finalized || currentRequestId !== newsRequestIdRef.current) return;
              if (pData?.success && Array.isArray(pData.data) && pData.data.length > 0) {
                collected.push(pData.data as any[]);
                tryPublishStages(false);
              }
            } catch {
              // Individual provider failure must not block other providers
            }
          })
        );

        await Promise.race([allProvidersPromise, deadlinePromise]);
        if (deadlineTimer !== undefined) {
          clearTimeout(deadlineTimer);
        }
        finalized = true;

        if (currentRequestId !== newsRequestIdRef.current) {
          return;
        }

        tryPublishStages(true);

        const cycleArticles = collected.reduce<any[]>(
          (acc, incoming) => mergeNewsArticles(acc, incoming),
          []
        );

        if (cycleArticles.length > 0) {
          const nextResolved = resolveArticlesTickersMap(
            cycleArticles,
            stocks,
            resolvedTickerMapRef.current
          );
          resolvedTickerMapRef.current = nextResolved;
          setResolvedTickerMap(nextResolved);
          setNewsArticles(cycleArticles);
          if (!heroPublished) {
            setGeneralNewsArticles(cycleArticles);
          }
          setLastRefreshed(Date.now());
          const urlsToEnrich = cycleArticles
            .filter((a) => a?.url && !a.content && !a.summary && !a.description && !a.snippet)
            .map((a) => a.url as string)
            .slice(0, 20);
          if (urlsToEnrich.length > 0) {
            fetch('/api/news/enrich-descriptions', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ urls: urlsToEnrich }),
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((res) => {
                if (!res?.success || !res.descriptions || currentRequestId !== newsRequestIdRef.current) return;
                const map = res.descriptions as Record<string, string>;
                if (Object.keys(map).length === 0) return;
                const applyMap = (prev: any[]) =>
                  prev.map((art) =>
                    art?.url && map[art.url] && !art.content && !art.summary && !art.description && !art.snippet
                      ? { ...art, description: map[art.url] }
                      : art
                  );
                setGeneralNewsArticles(applyMap);
                setNewsArticles(applyMap);
                setLeftHeadlineArticles(applyMap);
                setRightHeadlineArticles(applyMap);
              })
              .catch(() => {});
          }
        }
        setNewsLoading(false);
        setHeroBriefReady(true);
        setLeftHeadlinesReady(true);
        setRightHeadlinesReady(true);
        setHeadlinesReady(true);
        return;
      }

      // Standard single-endpoint fetch for ticker-specific queries
      const data = await fetchEndpoint(targetTicker);

      // Check if targetTicker has a single-stock underlying (e.g. SNXX -> SNDK)
      let resolvedUnderlyingSymbol: string | null = null;
      if (targetTicker) {
        const cachedEntry = etfUnderlyingCacheRef.current.get(targetTicker.toUpperCase());
        if (cachedEntry !== undefined) {
          resolvedUnderlyingSymbol = cachedEntry?.symbol || null;
        } else {
          try {
            const uRes = await fetch(`/api/etf/underlying?symbol=${encodeURIComponent(targetTicker)}`);
            if (uRes.ok) {
              const uJson = await uRes.json();
              if (uJson.success && uJson.hasSingleStockUnderlying && uJson.underlyingSymbol) {
                const uEntry = {
                  symbol: uJson.underlyingSymbol.toUpperCase(),
                  name: uJson.underlyingName || null,
                };
                etfUnderlyingCacheRef.current.set(targetTicker.toUpperCase(), uEntry);
                resolvedUnderlyingSymbol = uEntry.symbol;
                setEtfUnderlying(uEntry);
              } else {
                etfUnderlyingCacheRef.current.set(targetTicker.toUpperCase(), null);
              }
            }
          } catch {
            // ignore network errors for underlying check
          }
        }
      }

      // Dedicated fetch and merge for GRAPH PRICE:
      // If ETF has a verified underlying (e.g. SNXX -> SNDK), fetch underlying company news
      // If targetTicker belongs to GOOG / GOOGL alias group, merge both
      const gpGroup = resolvedUnderlyingSymbol
        ? [resolvedUnderlyingSymbol]
        : getActiveTickerGroup(targetTicker);

      let rawGpArticles: any[] = [];
      if (resolvedUnderlyingSymbol) {
        const underlyingData = await fetchEndpoint(resolvedUnderlyingSymbol);
        if (underlyingData?.success && Array.isArray(underlyingData?.data)) {
          rawGpArticles = [...underlyingData.data];
        }
      } else if (gpGroup.length > 1) {
        const settled = await Promise.allSettled(gpGroup.map((sym) => fetchEndpoint(sym)));
        settled.forEach((res) => {
          if (res.status === 'fulfilled' && res.value?.success && Array.isArray(res.value?.data)) {
            rawGpArticles.push(...res.value.data);
          }
        });
      } else if (data?.success && Array.isArray(data?.data)) {
        rawGpArticles = [...data.data];
      }

      // Ignore late responses if user already initiated a newer news request
      if (currentRequestId !== newsRequestIdRef.current) {
        return;
      }

      const processRawArticles = (rawList: any[]) => {
        const processed = rawList.map((item: any, idx: number) => {
          let publishedAt = item.publishedAt;
          if (!publishedAt) {
            publishedAt = new Date(Date.now() - idx * 15 * 60 * 1000).toISOString();
          }
          return { ...item, publishedAt };
        });

        // Deduplicate by URL and title word overlap
        const unique: any[] = [];
        const seenUrls = new Set<string>();
        for (const art of processed) {
          if (art.url && seenUrls.has(art.url)) continue;
          let isDup = false;
          for (const existing of unique) {
            const getWords = (t: string) =>
              t
                .toLowerCase()
                .replace(/[^\w\s]/g, '')
                .split(/\s+/)
                .filter(
                  (w) =>
                    w.length > 3 &&
                    ![
                      'with',
                      'that',
                      'from',
                      'this',
                      'have',
                      'been',
                      'about',
                      'will',
                      'after',
                      'over',
                      'amid',
                      'says',
                      'near',
                      'under',
                      'into',
                    ].includes(w)
                );

            const w1 = getWords(art.title || '');
            const w2 = getWords(existing.title || '');
            if (w1.length > 0 && w2.length > 0) {
              const common = w1.filter((w) => w2.includes(w));
              const overlap = common.length / Math.min(w1.length, w2.length);
              if (overlap > 0.5) {
                isDup = true;
                break;
              }
            }
          }
          if (!isDup) {
            if (art.url) seenUrls.add(art.url);
            unique.push(art);
          }
        }
        return unique;
      };

      if (data.success && Array.isArray(data.data)) {
        const nowMs = Date.now();
        const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
        const cutoffMs = nowMs - TWENTY_FOUR_HOURS_MS;

        // Filter strictly for articles published within the rolling 24-hour window
        // Exclude articles with missing, invalid, or unparseable publication timestamps
        const filtered = data.data.filter((item: any) => {
          const pubStr = item?.publishedAt;
          if (!pubStr || typeof pubStr !== 'string' || !pubStr.trim()) return false;
          try {
            const itemTimeMs = new Date(pubStr).getTime();
            if (Number.isNaN(itemTimeMs)) return false;
            return itemTimeMs >= cutoffMs;
          } catch {
            return false;
          }
        });

        const combined = [...filtered];

        // Sort descending by publishedAt (most recent first)
        combined.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

        // Deduplicate headlines by topic (word overlap)
        const uniqueArticles: any[] = [];
        for (const art of filtered) {
          let isDup = false;
          for (const existing of uniqueArticles) {
            const getWords = (t: string) => t.toLowerCase()
              .replace(/[^\w\s]/g, '')
              .split(/\s+/)
              .filter(w => w.length > 3 && !['with', 'that', 'from', 'this', 'have', 'been', 'about', 'will', 'after', 'over', 'amid', 'says', 'near', 'under', 'into'].includes(w));
            
            const w1 = getWords(art.title);
            const w2 = getWords(existing.title);
            
            if (w1.length > 0 && w2.length > 0) {
              const common = w1.filter(w => w2.includes(w));
              const overlap = common.length / Math.min(w1.length, w2.length);
              if (overlap > 0.5) {
                isDup = true;
                break;
              }
            }
          }
          if (!isDup) {
            uniqueArticles.push(art);
          }
        }

        syncNewsPaywallStatuses(uniqueArticles);
        setNewsArticles(uniqueArticles);
        if (!targetTicker) {
          setGeneralNewsArticles(uniqueArticles);
        }
        setLastRefreshed(Date.now());
      } else {
        setNewsArticles([]);
        if (!targetTicker) {
          setGeneralNewsArticles([]);
        }
      }

      // Process and store dedicated GRAPH PRICE pool (with dual GOOG/GOOGL merge if applicable)
      if (rawGpArticles.length > 0) {
        const uniqueGpArticles = processRawArticles(rawGpArticles);
        syncNewsPaywallStatuses(uniqueGpArticles);
        setGpNewsArticles(uniqueGpArticles);
      } else {
        setGpNewsArticles([]);
      }
    } catch (err) {
      if (currentRequestId !== newsRequestIdRef.current) return;
      console.error('Failed to load aggregated news:', err);
      setNewsError('FAILED TO RETRIEVE NEWS HEADLINES. PLEASE RETRY.');
      setNewsArticles([]);
      setGpNewsArticles([]);
    } finally {
      if (currentRequestId === newsRequestIdRef.current) {
        setNewsLoading(false);
      }
    }
  };

  const submitAiPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) return;

    // Direct terminal-command input belongs in Global Search, not ASK.
    const tokens = trimmed.split(/\s+/);
    const isDirectTerminalCommand =
      !/[?.!,]$/.test(trimmed) &&
      tokens.length >= 1 &&
      tokens.length <= 2 &&
      RESERVED_COMMAND_TOKENS.has(tokens[0].toUpperCase());
    if (isDirectTerminalCommand) {
      const upperTokens = tokens.map((t) => t.toUpperCase());
      const normalizedCmd = upperTokens.join(' ');
      const cmdHref = `?cmd=${encodeURIComponent(normalizedCmd)}`;
      setExamplesExpanded(false);

      if (upperTokens.length === 2) {
        const [cmdTok, symTok] = upperTokens;
        try {
          const searchRes = await fetch(`/api/market/search?q=${encodeURIComponent(symTok)}`);
          if (searchRes.ok) {
            const searchData = await searchRes.json();
            const quotes: Array<{ symbol?: string }> = Array.isArray(searchData?.results)
              ? searchData.results
              : Array.isArray(searchData?.quotes)
              ? searchData.quotes
              : Array.isArray(searchData)
              ? searchData
              : [];
            const exact = quotes.some((q) => (q?.symbol || '').toUpperCase() === symTok);
            if (!exact) {
              const suggestion = quotes[0]?.symbol?.toUpperCase();
              const suggestionText =
                suggestion && suggestion !== symTok
                  ? ` Did you mean [${cmdTok} ${suggestion}](?cmd=${encodeURIComponent(`${cmdTok} ${suggestion}`)})?`
                  : '';
              setMessages((prev) => [
                ...prev,
                { sender: 'user', text: trimmed },
                {
                  sender: 'terminal',
                  format: 'markdown',
                  text: `\`${normalizedCmd}\` looks like a terminal command, but \`${symTok}\` could not be validated as a ticker symbol.${suggestionText} Please enter terminal commands in **Search** at the top of the screen.`,
                },
              ]);
              return;
            }
          }
        } catch {
          // If validation request fails, fall back to standard guidance without blocking.
        }
      }

      setMessages((prev) => [
        ...prev,
        { sender: 'user', text: trimmed },
        {
          sender: 'terminal',
          format: 'markdown',
          text: `\`${normalizedCmd}\` is a terminal command. Please enter terminal commands in **Search** at the top of the screen, or click to run it now: [${normalizedCmd}](${cmdHref})`,
        },
      ]);
      return;
    }

    const history = buildQiHistory(messages);
    setExamplesExpanded(false);
    setMessages((prev) => [...prev, { sender: 'user', text: trimmed }]);
    setIsAiLoading(true);
    setQiPendingStatus('CONNECTING TO MODEL');
    setQiTraceSteps([]);
    let latestTraceSteps: Array<{ label: string; at: number }> = [];
    const requestStartedAt = Date.now();
    qiStatusQueueRef.current = { current: 'CONNECTING TO MODEL', lastShownAt: requestStartedAt };
    const reqId = `qi-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const warnTimer = setTimeout(() => {
      if (qiStatusQueueRef.current.current === 'CONNECTING TO MODEL') {
        console.warn(`[QI STATUS] no steps received for ${reqId}`);
      }
    }, 3000);

    const pollTimer = setInterval(async () => {
      try {
        const sRes = await fetch(`/api/qi/status/${encodeURIComponent(reqId)}`);
        if (!sRes.ok) return;
        const sData = await sRes.json();
        if (Array.isArray(sData?.steps) && sData.steps.length > 0) {
          latestTraceSteps = sData.steps;
          setQiTraceSteps(sData.steps);
        }
        const nextLabel = sData?.current;
        if (nextLabel && nextLabel !== qiStatusQueueRef.current.current) {
          const now = Date.now();
          if (now - qiStatusQueueRef.current.lastShownAt >= 600) {
            qiStatusQueueRef.current = { current: nextLabel, lastShownAt: now };
            setQiPendingStatus(nextLabel);
          }
        }
      } catch {
        // Silent fallback to PLANNING
      }
    }, 300);

    // Analysing input
    try {
      const response = await fetch('/api/terminal/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: trimmed,
          context: { currentTicker: selectedTicker },
          history,
          activeTickers,
          modelPrefs: qiModelPrefs,
          requestId: reqId,
        })
      });
      const data = await response.json();
      if (Array.isArray(data.resolvedTickers) && data.resolvedTickers.length > 0) {
        setActiveTickers((prev) => updateActiveTickers(prev, data.resolvedTickers));
      }
      
      setMessages((prev) => [
        ...prev,
        {
          sender: 'terminal',
          text: data.output || 'NO CORRESPONDING CORE METRICS RETURNED.',
          format: data.format === 'markdown' ? 'markdown' : 'plain',
          links: data.links,
          payload: data.payload,
          analyst: data.analyst,
          overview: data.overview,
          provider: data.provider,
          modelId: data.modelId,
          dataProviders: data.dataProviders,
          grounded: data.grounded,
          limitReached: data.limitReached,
          geminiUnavailable: data.geminiUnavailable,
          noModelAvailable: data.noModelAvailable,
          elapsedMs: typeof data.elapsedMs === 'number' ? data.elapsedMs : Date.now() - requestStartedAt,
          completedAt: data.completedAt || Date.now(),
          fallbackReason: data.fallbackReason,
          traceSteps: Array.isArray(data.traceSteps) && data.traceSteps.length > 0
            ? data.traceSteps
            : (latestTraceSteps.length > 0 ? latestTraceSteps : undefined)
        }
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          sender: 'terminal',
          text: 'UNABLE TO REACH LIVE TERMINAL ANALYSIS SERVICE. Check GEMINI_API_KEY configuration.',
          elapsedMs: Date.now() - requestStartedAt,
        }
      ]);
    } finally {
      clearInterval(pollTimer);
      clearTimeout(warnTimer);
      setIsAiLoading(false);
      requestAnimationFrame(() => bwriteInputRef.current?.focus({ preventScroll: true }));
    }
  };

  useEffect(() => {
    if (
      (activeScreen === 'ASK' || activeScreen === 'BWRITE') &&
      pendingAiQuery &&
      pendingAiQuery.text.trim() &&
      lastProcessedQueryIdRef.current !== pendingAiQuery.id
    ) {
      lastProcessedQueryIdRef.current = pendingAiQuery.id;
      submitAiPrompt(pendingAiQuery.text);
      onClearPendingAiQuery?.();
    }
  }, [activeScreen, pendingAiQuery]);

  useEffect(() => {
    if (
      (activeScreen === 'ASK' || activeScreen === 'BWRITE') &&
      askPrefillPrompt &&
      askPrefillPrompt.text &&
      lastProcessedPrefillIdRef.current !== askPrefillPrompt.id
    ) {
      lastProcessedPrefillIdRef.current = askPrefillPrompt.id;
      lastPrefillTextRef.current = askPrefillPrompt.text;
      setUserInput(askPrefillPrompt.text);
      onClearAskPrefillPrompt?.();
      const id = requestAnimationFrame(() => {
        if (bwriteInputRef.current) {
          bwriteInputRef.current.focus({ preventScroll: true });
          const len = askPrefillPrompt.text.length;
          bwriteInputRef.current.setSelectionRange(len, len);
        }
      });
      return () => cancelAnimationFrame(id);
    }
  }, [activeScreen, askPrefillPrompt]);

  // When leaving the ASK/BWRITE screen, clear stale prefill if the user never modified it.
  useEffect(() => {
    if (activeScreen !== 'ASK' && activeScreen !== 'BWRITE') {
      if (lastPrefillTextRef.current !== null && userInput === lastPrefillTextRef.current) {
        setUserInput('');
      }
      lastPrefillTextRef.current = null;
    }
  }, [activeScreen, userInput]);

  useEffect(() => {
    const container = askScrollContainerRef.current;
    if (activeScreen === 'BWRITE') {
      if (container) {
        container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
      }
      prevMessagesLenRef.current = messages.length;
      return;
    }
    if (activeScreen === 'ASK') {
      const lenIncreased = messages.length > prevMessagesLenRef.current;
      prevMessagesLenRef.current = messages.length;
      const lastMsg = messages[messages.length - 1];
      if (lenIncreased || isAiLoading) {
        shouldAutoScrollRef.current = true;
      }
      const scrollEl = askScrollContainerRef.current;
      if (!scrollEl) return;

      const scrollToLatest = () => {
        if (!shouldAutoScrollRef.current) return;
        const card = lastMessageRef.current;
        if (card && card.offsetHeight > scrollEl.clientHeight) {
          scrollEl.scrollTop = Math.max(0, card.offsetTop - 12);
        } else {
          scrollEl.scrollTop = scrollEl.scrollHeight;
        }
      };

      const onScroll = () => {
        const distanceFromBottom =
          scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight;
        shouldAutoScrollRef.current = distanceFromBottom <= 64;
      };

      scrollEl.addEventListener('scroll', onScroll, { passive: true });
      const observer = new MutationObserver(() => {
        if (shouldAutoScrollRef.current) {
          requestAnimationFrame(scrollToLatest);
        }
      });
      observer.observe(scrollEl, { childList: true, subtree: true });

      let rafId: number | undefined;
      if (lenIncreased || isAiLoading || lastMsg?.sender === 'terminal') {
        rafId = requestAnimationFrame(scrollToLatest);
      }

      return () => {
        if (rafId !== undefined) cancelAnimationFrame(rafId);
        observer.disconnect();
        scrollEl.removeEventListener('scroll', onScroll);
      };
    }
  }, [messages, isAiLoading, activeScreen, examplesExpanded]);

  useEffect(() => {
    if (activeScreen === 'ASK' || activeScreen === 'BWRITE') {
      const id = requestAnimationFrame(() => {
        if (bwriteInputRef.current) {
          bwriteInputRef.current.focus({ preventScroll: true });
          const len = bwriteInputRef.current.value.length;
          bwriteInputRef.current.setSelectionRange(len, len);
        }
      });
      return () => cancelAnimationFrame(id);
    }
  }, [activeScreen, focusAskQuorixSignal]);

  // Submit AI prompt from follow-up input
  const handleAiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userInput.trim() || isAiLoading) return;

    const userMsg = userInput;
    setUserInput('');
    await submitAiPrompt(userMsg);
  };

  const tickerNews = useMemo(() => {
    const now = Date.now();
    const twentyFourHoursAgo = now - 24 * 60 * 60 * 1000;
    // When selectedTicker is an ETF tracking a single stock (e.g. SNXX -> SNDK),
    // score headlines for the underlying company ticker and company name
    const targetScoreTicker = etfUnderlying?.symbol || selectedTicker;
    const companyName = etfUnderlying?.name || currentStock?.name;

    const scoredItems: Array<{ item: any; tier: 1 | 2 }> = [];

    for (const item of gpNewsArticles) {
      if (!item.publishedAt) {
        continue;
      }
      try {
        const pubTime = new Date(item.publishedAt).getTime();
        // Rolling 24-hour window filter with 5m future-skew buffer
        if (isNaN(pubTime) || pubTime < twentyFourHoursAgo || pubTime > now + 5 * 60 * 1000) {
          continue;
        }
      } catch {
        continue;
      }

      const tier = scoreArticleForTicker(item, targetScoreTicker, companyName);
      if (tier === 1 || tier === 2) {
        if (isBroadMarketRoundup(item.title || '')) {
          continue;
        }
        const distinctRelatedCount = Array.isArray(item.relatedTickers)
          ? new Set(item.relatedTickers.map((t: string) => String(t).toUpperCase().trim()).filter(Boolean)).size
          : 0;
        const hasExplicitSymbol =
          typeof item.symbol === 'string' &&
          item.symbol.toUpperCase().trim() === targetScoreTicker.toUpperCase().trim();
        // Exclude broad market stories where the ticker is only a secondary/content mention among many tickers.
        if (tier === 2 && !hasExplicitSymbol && distinctRelatedCount >= 4) {
          continue;
        }
        scoredItems.push({ item, tier });
      }
    }

    // Sort by tier ascending (Tier 1 first), then recency descending (newest first)
    scoredItems.sort((a, b) => {
      if (a.tier !== b.tier) {
        return a.tier - b.tier;
      }
      const timeA = new Date(a.item.publishedAt || 0).getTime();
      const timeB = new Date(b.item.publishedAt || 0).getTime();
      return timeB - timeA;
    });

    return scoredItems.slice(0, 5).map((entry) => entry.item);
  }, [gpNewsArticles, selectedTicker, etfUnderlying, currentStock?.name]);

  // Filtered news articles for NEWS HUB when filtered by ticker (e.g. NEWS GOOG, NEWS BTC NVDA)
  const filteredNewsHubArticles = useMemo(() => {
    if (activeNewsHubFilterTickers.length === 0) return null;

    const scored: Array<{ item: any; bestTier: 1 | 2 }> = [];
    for (const item of newsArticles) {
      let bestTier: 1 | 2 | null = null;
      for (const ticker of activeNewsHubFilterTickers) {
        const companyName = stocks[ticker]?.name;
        const tier = scoreArticleForTicker(item, ticker, companyName);
        if (tier === 1) {
          bestTier = 1;
          break; // Highest possible tier
        } else if (tier === 2) {
          bestTier = 2;
        }
      }

      if (bestTier !== null) {
        scored.push({ item, bestTier });
      }
    }

    // Sort by tier ascending (Tier 1 first), then newest first (recency descending)
    scored.sort((a, b) => {
      if (a.bestTier !== b.bestTier) {
        return a.bestTier - b.bestTier;
      }
      const timeA = new Date(a.item.publishedAt || 0).getTime();
      const timeB = new Date(b.item.publishedAt || 0).getTime();
      return timeB - timeA;
    });

    return scored.map((s) => s.item);
  }, [newsArticles, activeNewsHubFilterTickers, stocks]);

  const [generalNewsArticles, setGeneralNewsArticles] = useState<any[]>([]);
  const [newsPage, setNewsPage] = useState<number>(0);
  const [activeHeroArticleId, setActiveHeroArticleId] = useState<string | null>(null);
  const [newsGridPageSize, setNewsGridPageSize] = useState<number>(9);
  const newsGridViewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeScreen !== 'NEWS' || newsHubTab !== 'LATEST') return;
    const el = newsGridViewportRef.current;
    if (!el) return;

    const updateCapacity = (w: number, h: number) => {
      const { pageSize } = computeNewsGridCapacity(w, h);
      setNewsGridPageSize((prev) => (prev === pageSize ? prev : pageSize));
    };

    updateCapacity(el.clientWidth, el.clientHeight);
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        updateCapacity(entry.contentRect.width, entry.contentRect.height);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeScreen, newsHubTab]);
  const [headlinesReady, setHeadlinesReady] = useState<boolean>(false);
  const [heroBriefReady, setHeroBriefReady] = useState<boolean>(false);
  const [leftHeadlinesReady, setLeftHeadlinesReady] = useState<boolean>(false);
  const [rightHeadlinesReady, setRightHeadlinesReady] = useState<boolean>(false);
  const [leftHeadlineArticles, setLeftHeadlineArticles] = useState<any[]>([]);
  const [rightHeadlineArticles, setRightHeadlineArticles] = useState<any[]>([]);
  const [resolvedTickerMap, setResolvedTickerMap] = useState<Record<string, string[]>>({});
  const resolvedTickerMapRef = useRef<Record<string, string[]>>({});
  useEffect(() => {
    setNewsPage(0);
  }, [lastRefreshed, activeNewsHubFilterTickers]);
  const generalNewsRefreshInFlightRef = useRef(false);
  const seenNewsKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const item of newsArticles) {
      const k = String(item?.id || item?.url || item?.title || '');
      if (k) seenNewsKeysRef.current.add(k);
    }
  }, [newsArticles]);
  const eligibleGeneralNewsArticles = useMemo(
    () => generalNewsArticles.filter(isEligibleNewsArticle),
    [generalNewsArticles]
  );
  const dailyMarketSentiment = useMemo(
    () => analyzeDailyMarketSentiment(eligibleGeneralNewsArticles),
    [eligibleGeneralNewsArticles]
  );

  const [tickerPerformanceMap, setTickerPerformanceMap] = useState<Record<string, TickerPricePerformance | null>>({});
  const [tickerPerformanceLoading, setTickerPerformanceLoading] = useState<Record<string, boolean>>({});
  const tickerPerformanceInFlightRef = useRef<Set<string>>(new Set());
  const [cardPerformanceMap, setCardPerformanceMap] = useState<Record<string, CardPerformanceSnapshot | null>>({});
  const cardPerformanceInFlightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (activeScreen !== 'NEWS' || activeNewsHubFilterTickers.length === 0) return;

    activeNewsHubFilterTickers.forEach((sym) => {
      if (tickerPerformanceMap[sym] !== undefined || tickerPerformanceInFlightRef.current.has(sym)) return;
      tickerPerformanceInFlightRef.current.add(sym);
      setTickerPerformanceLoading((prev) => ({ ...prev, [sym]: true }));

      fetchSecurityDailyHistory(sym)
        .then((series) => {
          const perf = series?.error ? null : computeTickerPerformanceFromDailyBars(series?.bars || []);
          setTickerPerformanceMap((prev) => ({
            ...prev,
            [sym]: perf,
          }));
        })
        .catch(() => {
          setTickerPerformanceMap((prev) => ({ ...prev, [sym]: null }));
        })
        .finally(() => {
          tickerPerformanceInFlightRef.current.delete(sym);
          setTickerPerformanceLoading((prev) => ({ ...prev, [sym]: false }));
        });
    });
  }, [activeScreen, activeNewsHubFilterTickers]);

  const tickerSentimentScreens = useMemo<TickerSentimentScreenData[]>(() => {
    if (activeNewsHubFilterTickers.length === 0) return [];
    return activeNewsHubFilterTickers.map((sym) => {
      const stockMeta = stocks[sym];
      const primarySectorName = getPrimarySectorForTicker(sym);
      const sectorSentiment = primarySectorName
        ? dailyMarketSentiment.sectors.find((s) => s.name === primarySectorName) || null
        : null;
      const tickerArticles = newsArticles.filter((art) => {
        const companyName = stockMeta?.name;
        return scoreArticleForTicker(art, sym, companyName) > 0;
      });
      return buildTickerSentimentScreen({
        ticker: sym,
        companyName: stockMeta?.name || sym,
        tickerArticles,
        sectorSentiment,
        performance: tickerPerformanceMap[sym] ?? null,
        performanceLoading: Boolean(tickerPerformanceLoading[sym]),
      });
    });
  }, [
    activeNewsHubFilterTickers,
    stocks,
    dailyMarketSentiment.sectors,
    newsArticles,
    tickerPerformanceMap,
    tickerPerformanceLoading,
  ]);

  // Hourly (60-minute) refresh for Daily Market Sentiment news across all sectors.
  // Isolated from ticker-specific searches (e.g. NEWS APPL) and retains last valid data on failure.
  useEffect(() => {
    if (activeScreen !== 'NEWS') return;
    let cancelled = false;
    const HOURLY_REFRESH_MS = 60 * 60 * 1000;

    const refreshGeneralNews = (force: boolean) => {
      if (generalNewsRefreshInFlightRef.current) return;
      generalNewsRefreshInFlightRef.current = true;
      const url = force ? '/api/news/ticker?force=true' : '/api/news/ticker';
      fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!cancelled && data?.success && Array.isArray(data.data) && data.data.length > 0) {
            setGeneralNewsArticles(data.data);
          }
        })
        .catch(() => {
          // Retain last successfully loaded generalNewsArticles on transient failure
        })
        .finally(() => {
          generalNewsRefreshInFlightRef.current = false;
          if (!cancelled) {
            setHeadlinesReady(true);
          }
        });
    };

    if (generalNewsArticles.length === 0 && activeNewsHubFilterTickers.length > 0) {
      refreshGeneralNews(false);
    }

    const timer = window.setInterval(() => {
      refreshGeneralNews(true);
    }, HOURLY_REFRESH_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeScreen, generalNewsArticles.length, activeNewsHubFilterTickers.length]);

  const [newsEtfSignals, setNewsEtfSignals] = useState<NewsHubEtfSignalsResponse | null>(null);
  const [newsEtfLoading, setNewsEtfLoading] = useState<boolean>(false);
  const [newsEtfError, setNewsEtfError] = useState<boolean>(false);
  useEffect(() => {
    if (activeScreen !== 'NEWS') return;
    let cancelled = false;
    setNewsEtfLoading(true);
    setNewsEtfError(false);
    fetch('/api/news/etf-signals')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        if (!cancelled) {
          if (data?.success) {
            setNewsEtfSignals(data);
            setNewsEtfError(false);
          } else {
            setNewsEtfError(true);
          }
          setNewsEtfLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNewsEtfError(true);
          setNewsEtfLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeScreen, lastRefreshed]);

  return (
    <div className={`flex-1 min-w-0 bg-[#010101] p-4 font-mono text-zinc-300 relative select-text ${
      activeScreen === 'ASK' || activeScreen === 'BWRITE' || activeScreen === 'ECO' || activeScreen === 'HP' || activeScreen === 'DES' || activeScreen === 'SCR'
        ? 'flex flex-col overflow-hidden min-h-0'
        : activeScreen === 'POLY'
        ? 'flex flex-col overflow-y-auto lg:overflow-hidden min-h-0'
        : 'overflow-y-auto'
    }`}>
      
      {/* 1. GP: CHART GRAPH SCREEN */}
      {activeScreen === 'GP' && (
        <div className="space-y-4 animate-fade-in min-w-0">
          <ErrorBoundary
            compact
            fallbackTitle="PRICE CHART RENDER ERROR"
            resetKey={selectedTicker}
          >
            <ChartWidget stock={currentStock} onTickTimeChange={onTickTimeChange} onExecuteCommand={onExecuteCommand} />
          </ErrorBoundary>

          {/* Ticker Headlines */}
          <div className="bg-[#050505] border border-[#333] p-3 rounded">
            <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider block border-b border-[#333] pb-1.5 mb-2 select-none">
              {selectedTicker} Headlines
              {etfUnderlying?.symbol && (
                <span className="text-zinc-300 font-mono font-normal ml-2">
                  (UNDERLYING: {etfUnderlying.symbol})
                </span>
              )}
            </span>
            {newsLoading && tickerNews.length === 0 ? (
              <div
                aria-busy="true"
                aria-label="Loading headlines"
                className="flex flex-col"
              >
                {['w-11/12', 'w-3/4', 'w-5/6', 'w-2/3', 'w-10/12'].map((titleWidth, idx) => (
                  <div
                    key={idx}
                    className="border-b border-[#1f2329] py-2 flex items-center gap-2 font-mono text-xs min-w-0 animate-pulse"
                  >
                    <div className="w-16 h-3 bg-[#1a1a1a] rounded shrink-0" />
                    <div className={`h-4 bg-[#1a1a1a] rounded ${titleWidth} min-w-0`} />
                  </div>
                ))}
              </div>
            ) : !selectedTicker?.trim() ? (
              <div className="text-center py-4 font-mono select-none">
                <div className="text-zinc-300 text-xs uppercase font-bold tracking-wider">
                  NO TICKER SELECTED
                </div>
                <p className="text-xs text-zinc-400 mt-1">
                  Select a ticker to view headlines.
                </p>
              </div>
            ) : tickerNews.length === 0 ? (
              <div className="py-3 font-mono text-xs text-zinc-400">
                No recent {selectedTicker} headlines.
              </div>
            ) : (
              <div role="list" aria-label={`${selectedTicker} headlines`}>
                {tickerNews.map((item, idx) => (
                  <NewsRow
                    key={item.id || idx}
                    item={item}
                    variant="wire"
                    showPrimaryTicker={false}
                    showSummary={false}
                    showTickerChips={false}
                  />
                ))}
              </div>
            )}
            {selectedTicker?.trim() && (
              <div className="pt-2 mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <button
                  type="button"
                  onClick={() => {
                    const sym = selectedTicker.trim().toUpperCase();
                    if (onFilterNewsTicker) {
                      onFilterNewsTicker(sym);
                    } else {
                      onExecuteCommand(`NEWS ${sym}`);
                    }
                  }}
                  className="bg-transparent border-0 p-0 font-mono text-xs font-bold uppercase tracking-wider text-[#38bdf8] hover:text-[#7dd3fc] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] rounded-xs cursor-pointer transition-colors"
                >
                  MORE {selectedTicker.trim().toUpperCase()} NEWS →
                </button>
                <span className="text-zinc-600 select-none" aria-hidden="true">|</span>
                <button
                  type="button"
                  onClick={() => {
                    const sym = selectedTicker.trim().toUpperCase();
                    (onRunTerminalCommand ?? onExecuteCommand)(`QTV ${sym}`);
                  }}
                  className="bg-transparent border-0 p-0 font-mono text-xs font-bold uppercase tracking-wider text-[#38bdf8] hover:text-[#7dd3fc] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] rounded-xs cursor-pointer transition-colors"
                >
                  WATCH {selectedTicker.trim().toUpperCase()} ON QTV →
                </button>
              </div>
            )}
          </div>

          {/* Insider Trading (3spread SEC Form 3/4/5) */}
          {isInsiderTradingEligible(
            selectedTicker,
            gpInstrumentMeta?.symbol === (selectedTicker || '').trim().toUpperCase()
              ? gpInstrumentMeta.instrumentType
              : null
          ) && (
            <InsiderTradingPanel ticker={selectedTicker} underlyingInfo={etfUnderlying} />
          )}
        </div>
      )}

      {/* 1B. CORR: CORRELATION ANALYZER SCREEN */}
      {activeScreen === 'CORR' && (
        <CorrelationAnalyzerScreen
          stocks={stocks}
          trackedTickers={trackedTickers}
          seedTicker={corrSeedTicker}
          onExecuteCommand={onExecuteCommand}
        />
      )}

      {/* 1C. PRM: PORTFOLIO RISK MONITOR SCREEN */}
      {activeScreen === 'PRM' && (
        <PortfolioRiskMonitorScreen
          stocks={stocks}
          trackedTickers={trackedTickers}
          onSelectTicker={onSelectTicker}
          onExecuteCommand={onExecuteCommand}
          onOpenCorrWorkspace={() => {
            if (onSelectScreen) {
              onSelectScreen('CORR');
            } else {
              onExecuteCommand('CORR');
            }
          }}
        />
      )}

      {/* 2. HP: HISTORICAL PRICING TABLE */}
      {activeScreen === 'HP' && (() => {
        const expandedBars =
          hpSymbolData && hpSymbolData.symbol === activeHpSym ? hpSymbolData.bars : [];
        const displayBars = hpDisplayBars;
        const tradingDaysCount =
          hpSymbolData && hpSymbolData.symbol === activeHpSym && expandedBars.length > 0
            ? hpSymbolData.tradingDays
            : hpDayGroups.length;
        const allDaysExpanded =
          hpDayGroups.length > 0 && hpDayGroups.every((g) => isHpDayExpanded(g.dateKey));
        const handleToggleAllHpDays = () => {
          const nextIntent: 'expanded' | 'collapsed' = allDaysExpanded ? 'collapsed' : 'expanded';
          const updated: Record<string, 'expanded' | 'collapsed'> = {};
          for (const g of hpDayGroups) {
            updated[g.dateKey] = nextIntent;
          }
          setHpDayIntent(updated);
        };
        const hpWarningMsg =
          hpSymbolData && hpSymbolData.symbol === activeHpSym ? hpSymbolData.warning : null;
        const symbolEarningsDates =
          hpEarningsData && hpEarningsData.symbol === activeHpSym
            ? hpEarningsData.reportedDates
            : initialHpEarningsDates && Array.isArray(initialHpEarningsDates[activeHpSym])
            ? initialHpEarningsDates[activeHpSym]
            : [];
        const matchedEarningsDates = matchEarningsDatesToBars(symbolEarningsDates, displayBars);

        const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#050505] border border-[#333] rounded p-4 animate-fade-in shadow-lg">
            <div className="shrink-0 border-b border-[#333] pb-2 mb-2.5 flex flex-wrap items-center gap-2.5 select-none">
              {isCompanyEquitySymbol(currentStock.symbol) && (
                <CompanyLogo symbol={currentStock.symbol} size={28} className="shrink-0" />
              )}
              <span className="text-white text-md font-bold uppercase tracking-wider">
                {currentStock.symbol} Historical Price Log
              </span>
              {hpLoading && (
                <span className="inline-flex items-center gap-1 text-xs text-[#ff9900] font-mono uppercase">
                  <RefreshCw size={10} className="animate-spin" />
                  <span>LOADING ARCHIVE...</span>
                </span>
              )}
            </div>

            {hpWarningMsg && (
              <div className="shrink-0 mb-2.5 px-3 py-2 rounded bg-amber-950/25 border border-amber-600/40 text-amber-300 text-xs font-mono flex items-center gap-2">
                <AlertCircle size={12} className="shrink-0 text-amber-400" />
                <span>{hpWarningMsg}</span>
              </div>
            )}

            {hpError && displayBars.length === 0 && !hpLoading && (
              <div className="shrink-0 mb-2.5 px-3 py-2 rounded bg-red-950/25 border border-red-800/40 text-red-300 text-xs font-mono flex items-center gap-2">
                <AlertCircle size={12} className="shrink-0 text-[#ff4444]" />
                <span>{hpError}</span>
              </div>
            )}

            {displayBars.length > 0 && (
              <div className="shrink-0 flex flex-wrap items-center justify-end gap-2.5 mb-2 select-none">
                <span className="text-xs text-zinc-300 font-mono uppercase tabular-nums">
                  {tradingDaysCount} {tradingDaysCount === 1 ? 'DAY' : 'TRADING DAYS'} • 60M
                </span>
                <button
                  type="button"
                  onClick={handleToggleAllHpDays}
                  aria-label={allDaysExpanded ? 'Collapse all days' : 'Expand all days'}
                  title={allDaysExpanded ? 'Collapse all days' : 'Expand all days'}
                  className="text-xs font-bold text-zinc-300 uppercase cursor-pointer focus-visible:outline-none"
                >
                  {allDaysExpanded ? '[-]' : '[+]'}
                </button>
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-x-auto flex flex-col">
              <div className="min-w-[990px] flex-1 min-h-0 flex flex-col">
                <div className="shrink-0 overflow-y-auto [scrollbar-gutter:stable]">
                  <table className={`w-full table-fixed text-left ${'text-[13px]'} text-[#d4d4d4] border-collapse`}>
                    {hpColGroup}
                    <thead className="bg-[#050505]">
                      <tr className={`border-b border-[#333] text-zinc-300 ${'text-xs'} uppercase font-bold`}>
                        <th className="py-2.5 pl-2 pr-3 whitespace-nowrap bg-[#050505] shadow-[inset_0_-1px_0_0_#333]">DATE</th>
                        <th className="text-right px-3 whitespace-nowrap bg-[#050505] shadow-[inset_0_-1px_0_0_#333]">OPEN VALUE</th>
                        <th className="text-right px-3 whitespace-nowrap bg-[#050505] shadow-[inset_0_-1px_0_0_#333]">HIGH VALUE</th>
                        <th className="text-right px-3 whitespace-nowrap bg-[#050505] shadow-[inset_0_-1px_0_0_#333]">LOW VALUE</th>
                        <th className="text-right px-3 whitespace-nowrap bg-[#050505] shadow-[inset_0_-1px_0_0_#333]">CLOSE VALUE</th>
                        <th className="text-right px-3 whitespace-nowrap bg-[#050505] shadow-[inset_0_-1px_0_0_#333]">INTERVAL VOLUME</th>
                        <th className={`text-right ${hpDiffPaddingClass} whitespace-nowrap bg-[#050505] shadow-[inset_0_-1px_0_0_#333]`}>DIFFERENTIAL</th>
                      </tr>
                    </thead>
                  </table>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-gutter:stable]">
                  <table className={`w-full table-fixed text-left ${'text-[13px]'} text-[#d4d4d4] border-collapse`}>
                    {hpColGroup}
                    <tbody>
                  {displayBars.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-zinc-300 font-mono uppercase tracking-wider">
                        {hpLoading
                          ? `LOADING HISTORICAL HOURLY SESSIONS FOR ${currentStock.symbol}...`
                          : `NO HISTORICAL TICK SESSIONS RECOVERED FROM ARCHIVE FOR ${currentStock.symbol}.`}
                      </td>
                    </tr>
                  ) : (
                    hpDayGroups.map((dayGroup) => {
                      const isExpanded = isHpDayExpanded(dayGroup.dateKey);
                      const isLiveToday =
                        marketSession.isOpen && dayGroup.dateKey === marketSession.etDate;
                      const isDayEarningsDate = Boolean(
                        dayGroup.bars.some((b) => {
                          const iso = getHistoricalBarEasternIsoDate(b);
                          return Boolean(iso && matchedEarningsDates.has(iso));
                        })
                      );
                      const dayEarningsAttr = isDayEarningsDate ? dayGroup.dateKey : undefined;

                      const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
                        <React.Fragment key={dayGroup.dateKey}>
                          <tr
                            tabIndex={0}
                            aria-expanded={isExpanded}
                            data-earnings-date={dayEarningsAttr}
                            onClick={() => toggleHpDay(dayGroup.dateKey)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleHpDay(dayGroup.dateKey);
                              }
                            }}
                            className={`border-b border-[#3a3a3a] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#ff9900] ${
                              isDayEarningsDate
                                ? 'bg-[#ff9900]/12 hover:bg-[#ff9900]/18'
                                : 'hover:bg-[#111]'
                            } ${'text-[13px]'} font-mono`}
                          >
                            <td
                              className={`py-2.5 pl-2 pr-3 text-[#3498db] font-bold font-mono whitespace-nowrap${
                                isDayEarningsDate ? ' shadow-[inset_2px_0_0_0_#ff9900]' : ''
                              }`}
                            >
                              <span className="inline-flex items-center gap-1.5">
                                {isExpanded ? (
                                  <ChevronDown size={13} className="shrink-0" />
                                ) : (
                                  <ChevronRight size={13} className="shrink-0" />
                                )}
                                {isLiveToday && (
                                  <span
                                    className="inline-block w-1.5 h-1.5 rounded-full bg-[#00ff00] animate-pulse motion-reduce:animate-none shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                                <span>{dayGroup.displayDate}</span>
                              </span>
                            </td>
                            <td className="text-right px-3 font-mono whitespace-nowrap">${dayGroup.open.toFixed(2)}</td>
                            <td className="text-right px-3 font-mono text-[#00ff00] whitespace-nowrap">${dayGroup.high.toFixed(2)}</td>
                            <td className="text-right px-3 font-mono text-[#ff4444] whitespace-nowrap">${dayGroup.low.toFixed(2)}</td>
                            <td className="text-right px-3 font-mono text-zinc-150 font-bold whitespace-nowrap">${dayGroup.close.toFixed(2)}</td>
                            <td className="text-right px-3 text-zinc-300 font-mono whitespace-nowrap">{dayGroup.volume.toLocaleString()}</td>
                            <td className={`text-right ${hpDiffPaddingClass} font-bold font-mono whitespace-nowrap ${dayGroup.isUp ? 'text-[#00ff00]' : 'text-[#ff4444]'}`}>
                              {dayGroup.isUp ? '+' : ''}{dayGroup.differentialPct.toFixed(2)}%
                            </td>
                          </tr>
                          {isExpanded &&
                            dayGroup.bars.map((h, i) => {
                              const isUp = h.close >= h.open;
                              const diffRatio = h.open > 0 ? ((h.close - h.open) / h.open) * 100 : 0;
                              const barTimeMatch =
                                typeof h.date === 'string'
                                  ? h.date.trim().match(/(\d{1,2}:\d{2})$/)
                                  : null;
                              const barTimeLabel = barTimeMatch ? barTimeMatch[1] : h.date;
                              const barIsoDate = getHistoricalBarEasternIsoDate(h);
                              const isEarningsDate = Boolean(
                                (barIsoDate && matchedEarningsDates.has(barIsoDate)) || isDayEarningsDate
                              );
                              const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
                                <tr
                                  key={`${h.timestamp || h.date}-${i}`}
                                  data-earnings-date={isEarningsDate ? (barIsoDate ?? dayGroup.dateKey) : undefined}
                                  className={`border-b border-[#2a2a2a] ${
                                    isEarningsDate
                                      ? 'bg-[#ff9900]/12 hover:bg-[#ff9900]/18'
                                      : 'bg-[#020202] hover:bg-[#111]'
                                  } ${'text-[13px]'} font-mono`}
                                >
                                  <td
                                    title={h.date}
                                    className={`py-2.5 pl-7 pr-3 text-[#3498db] font-bold font-mono whitespace-nowrap${
                                      isEarningsDate ? ' shadow-[inset_2px_0_0_0_#ff9900]' : ''
                                    }`}
                                  >
                                    {barTimeLabel}
                                  </td>
                                  <td className="text-right px-3 font-mono whitespace-nowrap">${h.open.toFixed(2)}</td>
                                  <td className="text-right px-3 font-mono text-[#00ff00] whitespace-nowrap">${h.high.toFixed(2)}</td>
                                  <td className="text-right px-3 font-mono text-[#ff4444] whitespace-nowrap">${h.low.toFixed(2)}</td>
                                  <td className="text-right px-3 font-mono text-zinc-150 font-bold whitespace-nowrap">${h.close.toFixed(2)}</td>
                                  <td className="text-right px-3 text-zinc-300 font-mono whitespace-nowrap">{h.volume.toLocaleString()}</td>
                                  <td className={`text-right ${hpDiffPaddingClass} font-bold font-mono whitespace-nowrap ${isUp ? 'text-[#00ff00]' : 'text-[#ff4444]'}`}>
                                    {isUp ? '+' : ''}{diffRatio.toFixed(2)}%
                                  </td>
                                </tr>
                              );
                            })}
                        </React.Fragment>
                      );
                    })
                  )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 3. DES: INTEL BIOGRAPHY, DESCRIPTION OVERVIEWS & FUNDAMENTALS */}
      {activeScreen === 'DES' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#050505] border border-[#333] rounded p-4 animate-fade-in shadow-xl">
          {/* Row 1: The title "SECURITY ANALYTICS" on its own, without the ticker */}
          <div className="shrink-0 border-b border-[#333] pb-2 mb-2 select-none">
            <span className="text-white text-md font-bold uppercase tracking-wider block">
              SECURITY ANALYTICS
            </span>
          </div>

          {/* Row 2: Company Identity row on left, Tab group on right */}
          <div className="shrink-0 border-b border-[#333] pb-2 mb-3 select-none flex flex-wrap items-center justify-between gap-3">
            <CompanyIdentityBar
              symbol={currentStock.symbol}
              name={currentStock.name}
              exchange={currentStock.exchange}
              logoSize={32}
            />

            <div role="tablist" aria-label="Security Analytics views" className="inline-flex items-center gap-1.5 shrink-0 overflow-x-auto scrollbar-none">
              <button
                type="button"
                role="tab"
                id="des-tab-overview"
                aria-selected={activeDesTab === 'OVERVIEW'}
                aria-controls="des-tabpanel-overview"
                onClick={() => onActiveDesTabChange?.('OVERVIEW')}
                className={`px-3 py-1.5 rounded text-xs font-extrabold uppercase tracking-wider border transition-colors shrink-0 inline-flex items-center justify-center cursor-pointer ${
                  activeDesTab === 'OVERVIEW'
                    ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                    : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                }`}
              >
                <span>OVERVIEW</span>
              </button>
              <button
                type="button"
                role="tab"
                id="des-tab-fundamentals"
                aria-selected={activeDesTab === 'FUNDAMENTALS'}
                aria-controls="des-tabpanel-fundamentals"
                onClick={() => onActiveDesTabChange?.('FUNDAMENTALS')}
                className={`px-3 py-1.5 rounded text-xs font-extrabold uppercase tracking-wider border transition-colors shrink-0 inline-flex items-center justify-center cursor-pointer ${
                  activeDesTab === 'FUNDAMENTALS'
                    ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                    : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                }`}
              >
                <span>FUNDAMENTALS</span>
              </button>
            </div>
          </div>

          {activeDesTab === 'FUNDAMENTALS' ? (
            <FundamentalsPanel symbol={currentStock.symbol} />
          ) : desLoading ? (
            <DesOverviewSkeleton />
          ) : (() => {
            const { title, body } = splitReportTitleAndBody(desData);
            const showLogoHeader = Boolean(title && isCompanyEquitySymbol(currentStock.symbol));

            const quoteStripElement = (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-[#050505] border border-[#333] p-3 rounded">
                  <span className="text-zinc-300 block text-xs font-bold uppercase">Last Price</span>
                  <span className="text-white font-extrabold text-sm">
                    {currentStock.price > 0 ? `$${currentStock.price.toFixed(2)}` : '--'}
                  </span>
                </div>
                <div className="bg-[#050505] border border-[#333] p-3 rounded">
                  <span className="text-zinc-300 block text-xs font-bold uppercase">Day Range</span>
                  <span className="text-white font-extrabold text-sm">
                    {currentStock.low > 0 && currentStock.high > 0
                      ? `$${currentStock.low.toFixed(2)} - $${currentStock.high.toFixed(2)}`
                      : '--'}
                  </span>
                </div>
                <div className="bg-[#050505] border border-[#333] p-3 rounded">
                  <span className="text-zinc-300 block text-xs font-bold uppercase">Previous Close</span>
                  <span className="text-white font-extrabold text-sm">
                    {currentStock.prevClose > 0 ? `$${currentStock.prevClose.toFixed(2)}` : '--'}
                  </span>
                </div>
                <div className="bg-[#050505] border border-[#333] p-3 rounded">
                  <span className="text-zinc-300 block text-xs font-bold uppercase">Trading Volume</span>
                  <span className="text-[#3498db] font-extrabold text-sm">
                    {currentStock.volume > 0 ? currentStock.volume.toLocaleString() : '--'}
                  </span>
                </div>
              </div>
            );

            const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
              <div className="flex-1 min-h-0 overflow-y-auto pr-1">
                <div className="bg-black border border-[#333] p-4 rounded text-zinc-300 font-sans leading-relaxed text-xs">
                  <StructuredDesReport rawText={showLogoHeader ? body : desData} onSelectTicker={onSelectTicker} quoteStrip={quoteStripElement} headlines={desHeadlines} />
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* 4. ANR: RECOMMENDATIONS CONSENSUS REPORT VIEW */}
      {activeScreen === 'ANR' && (() => {
        const anrConsensus = getAnrConsensusRating(anrData);
        const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
        <div
          className="bg-[#050505] border border-[#333] rounded p-4 animate-fade-in shadow-xl flex flex-col h-full min-h-0 overflow-hidden"
        >
          {/* Row 1: Title matching SECURITY ANALYTICS */}
          <div className="shrink-0 border-b border-[#333] pb-2 mb-2 select-none">
            <span className="text-white text-md font-bold uppercase tracking-wider block">
              ANALYST CONSENSUS RATING
            </span>
          </div>

          {/* Row 2: Company Identity Bar matching SECURITY ANALYTICS */}
          <div className="shrink-0 border-b border-[#333] pb-2 mb-3 select-none flex flex-wrap items-center justify-between gap-3">
            <CompanyIdentityBar
              symbol={currentStock.symbol}
              name={currentStock.name}
              exchange={currentStock.exchange}
              logoSize={32}
            />
          </div>

          {anrLoading && !anrData ? (
            <div className="space-y-4 flex-1 min-h-0 overflow-y-auto pr-1" aria-busy="true" aria-label="Loading analyst consensus rating">
              <div className="bg-black border border-[#333] p-4 rounded">
                <div className="space-y-5 animate-pulse">
                  {/* A. Recommendation Summary Skeleton */}
                  <div className="flex flex-col sm:flex-row sm:items-stretch gap-3 w-full sm:w-fit">
                    <div className="bg-zinc-900/50 border border-[#333] rounded px-4 py-3 flex flex-col justify-center min-w-[180px] gap-2">
                      <div className="h-2.5 w-24 rounded-xs bg-zinc-800" />
                      <div className="h-7 w-16 rounded-xs bg-zinc-800" />
                    </div>
                    <div className="bg-zinc-900/30 border border-[#2a2a2a] rounded px-4 py-3 flex flex-col justify-center gap-2 min-w-[130px]">
                      <div className="h-2.5 w-20 rounded-xs bg-zinc-800" />
                      <div className="h-6 w-10 rounded-xs bg-zinc-800" />
                    </div>
                  </div>

                  {/* B. Rating Breakdown Skeleton */}
                  <div className="space-y-3">
                    <div className="border-b border-[#2e2e2e] pb-1.5">
                      <div className="h-3 w-44 rounded-xs bg-zinc-800" />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {[0, 1, 2].map((col) => (
                        <div
                          key={col}
                          className="p-3 rounded bg-zinc-900/30 border border-[#2a2a2a] flex flex-col gap-3"
                        >
                          <div className="border-b border-[#2a2a2a] pb-2">
                            <div className="h-3 w-24 rounded-xs bg-zinc-800" />
                          </div>
                          <div className="flex items-baseline gap-2">
                            <div className="h-5 w-8 rounded-xs bg-zinc-800" />
                            <div className="h-2.5 w-14 rounded-xs bg-zinc-800/80" />
                          </div>
                          <div className="space-y-2">
                            {[65, 85, 35, 15, 5].map((w, rowIdx) => (
                              <div key={rowIdx} className="space-y-1">
                                <div className="flex items-baseline justify-between gap-2">
                                  <div className="h-2.5 w-20 rounded-xs bg-zinc-800/80" />
                                  <div className="h-3 w-5 rounded-xs bg-zinc-800" />
                                </div>
                                <div className="h-1.5 w-full rounded-xs bg-zinc-900 overflow-hidden">
                                  <div className="h-full bg-zinc-800" style={{ width: `${w}%` }} />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* C. Key Fundamental Drivers Skeleton (Telemetry Cards) */}
                  <div className="space-y-2.5">
                    <div className="border-b border-[#2e2e2e] pb-1.5">
                      <div className="h-3 w-40 rounded-xs bg-zinc-800" />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {/* YOY GROWTH */}
                      <div className="p-3 rounded bg-zinc-900/30 border border-[#2a2a2a] flex flex-col justify-between gap-2.5">
                        <div className="h-3 w-20 rounded-xs bg-zinc-800" />
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <div className="h-2.5 w-20 rounded-xs bg-zinc-800/80" />
                            <div className="h-6 w-20 rounded-xs bg-zinc-800" />
                          </div>
                          <div className="border-l border-[#2a2a2a] pl-3 space-y-1.5">
                            <div className="h-2.5 w-20 rounded-xs bg-zinc-800/80" />
                            <div className="h-6 w-20 rounded-xs bg-zinc-800" />
                          </div>
                        </div>
                      </div>

                      {/* MARGIN EFFICIENCY */}
                      <div className="p-3 rounded bg-zinc-900/30 border border-[#2a2a2a] flex flex-col justify-between gap-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="h-3 w-28 rounded-xs bg-zinc-800" />
                          <div className="h-3 w-24 rounded-xs bg-zinc-800" />
                        </div>
                        <div className="space-y-1.5">
                          <div className="h-2 w-full rounded-xs bg-zinc-900 overflow-hidden">
                            <div className="h-full w-3/4 bg-zinc-800" />
                          </div>
                          <div className="flex justify-between">
                            <div className="h-2.5 w-24 rounded-xs bg-zinc-800/80" />
                            <div className="h-2.5 w-20 rounded-xs bg-zinc-800/80" />
                          </div>
                        </div>
                      </div>

                      {/* FORWARD P/E */}
                      <div className="md:col-span-2 p-3 rounded bg-zinc-900/30 border border-[#2a2a2a] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1.5">
                          <div className="h-3 w-20 rounded-xs bg-zinc-800" />
                          <div className="h-6 w-14 rounded-xs bg-zinc-800" />
                        </div>
                        <div className="flex-1 max-w-sm space-y-1.5">
                          <div className="h-2 w-full rounded-xs bg-zinc-800" />
                          <div className="flex justify-between">
                            <div className="h-2.5 w-5 rounded-xs bg-zinc-800/80" />
                            <div className="h-2.5 w-6 rounded-xs bg-zinc-800/80" />
                            <div className="h-2.5 w-7 rounded-xs bg-zinc-800/80" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (() => {
            const { title, body } = splitReportTitleAndBody(anrData);

            const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
              <div ref={newsGridViewportRef} className="space-y-4 flex-1 min-h-0 overflow-y-auto pr-1">
                <div className="bg-black border border-[#333] p-4 rounded text-zinc-300 font-sans leading-relaxed text-xs">
                  <StructuredAnrReport
                    key={currentStock.symbol}
                    rawText={title ? body : anrData}
                    consensusLabel={anrConsensus.label}
                    consensusColorClass={anrConsensus.colorClass}
                    onSelectTicker={onSelectTicker}
                  />
                </div>
              </div>
            );
          })()}
        </div>
        );
      })()}

      {/* 5. NEWS: CENTRAL SECURITIES NEWS GROUND-TRUTH FEED */}
      {activeScreen === 'NEWS' && (() => {
        const baseDisplayedNewsArticles =
          filteredNewsHubArticles !== null
            ? filteredNewsHubArticles.filter(isEligibleNewsArticle)
            : activeNewsHubFilterTickers.length === 0
              ? eligibleGeneralNewsArticles
              : newsArticles.filter(isEligibleNewsArticle);
        const displayedNewsArticles = baseDisplayedNewsArticles;

        const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
        <div
          className="bg-[#050505] border border-[#333] rounded p-4 animate-fade-in shadow-xl flex flex-col h-full min-h-0 overflow-hidden"
        >
          <TerminalGlossaryModal
            isOpen={isNewsGlossaryOpen}
            onClose={() => setIsNewsGlossaryOpen(false)}
            initialCode="NEWS"
          />
          <div className="border-b border-[#333] pb-2 mb-4 flex flex-wrap justify-between items-center gap-2 shrink-0">
            <span className="text-white text-md font-bold uppercase tracking-wider">
              NEWS HUB
            </span>
            <div className="flex items-center gap-3">
              <span
                className={`text-xs font-mono uppercase tracking-wider transition-opacity duration-[450ms] motion-reduce:transition-none ${
                  newsHubTab === 'TV' && !quorixTvLoading && quorixTvRefreshStatus === 'error'
                    ? 'text-red-400 opacity-100'
                    : refreshTimestampVisible && activeNewsHeaderRefreshTs > 0
                      ? 'text-zinc-400 opacity-100'
                      : 'text-zinc-400 opacity-0 pointer-events-none'
                }`}
              >
                {newsHubTab === 'TV' && !quorixTvLoading && quorixTvRefreshStatus === 'error'
                  ? 'REFRESH FAILED'
                  : activeNewsHeaderRefreshTs > 0
                    ? `UPDATED ${new Date(activeNewsHeaderRefreshTs).toLocaleTimeString([], {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}`
                    : ''}
              </span>
              <button 
                onClick={() =>
                  newsHubTab === 'TV'
                    ? fetchQuorixTvVideos(true)
                    : fetchAggregatedNews(activeNewsHubFilterTickers.join(','), true)
                } 
                disabled={newsHubTab === 'TV' ? quorixTvLoading : newsLoading}
                className="text-zinc-300 hover:text-[#00ff00] disabled:text-zinc-700 transition-colors cursor-pointer"
                title={newsHubTab === 'TV' ? 'Refresh QUORIX TV (live discovery cached 15m)' : 'Refresh news'}
              >
                <RefreshCw
                  size={12}
                  className={(newsHubTab === 'TV' ? quorixTvLoading : newsLoading) ? 'animate-spin' : ''}
                />
              </button>
            </div>
          </div>

          {newsHubTab === 'TV' ? (() => {
            const tvPageSize = tvCols * 2;
            const allEligibleTvBroadcasters = quorixTvBroadcasters
              .filter(
                (b) => b.videos.length > 0 || Boolean(b.error && b.error !== 'No recent videos available')
              )
              .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
            const rawVisibleBroadcasters = allEligibleTvBroadcasters.filter(
              (b) => !hiddenTvChannelIds.has(b.id)
            );
            const visibleBroadcasters =
              rawVisibleBroadcasters.length > 0
                ? rawVisibleBroadcasters
                : allEligibleTvBroadcasters.slice(0, 1);
            const favoriteTvBroadcasters = visibleBroadcasters.filter(
              (b) => favoriteTvChannelIds.has(b.id)
            );
            const regularActiveTvBroadcasters = visibleBroadcasters.filter(
              (b) => !favoriteTvChannelIds.has(b.id)
            );
            const eligibleTvBroadcasters = [
              ...favoriteTvBroadcasters,
              ...regularActiveTvBroadcasters,
            ];
            const hiddenEligibleTvBroadcasters = allEligibleTvBroadcasters.filter(
              (b) => hiddenTvChannelIds.has(b.id) && !eligibleTvBroadcasters.some((v) => v.id === b.id)
            );
            const toggleTvChannelFavorite = (channelId: string) => {
              setFavoriteTvChannelIds((prev) => {
                const next = new Set(prev);
                if (next.has(channelId)) {
                  next.delete(channelId);
                } else {
                  next.add(channelId);
                }
                try {
                  localStorage.setItem(
                    'quorix_tv_channel_favorites_v1',
                    JSON.stringify({ version: 1, favoriteIds: Array.from(next) })
                  );
                } catch {
                  // Ignore storage errors
                }
                return next;
              });
            };
            const toggleTvChannelVisibility = (channelId: string) => {
              const isCurrentlyHidden = hiddenTvChannelIds.has(channelId);
              if (!isCurrentlyHidden && eligibleTvBroadcasters.length <= 1) {
                return;
              }
              setHiddenTvChannelIds((prev) => {
                const next = new Set(prev);
                if (next.has(channelId)) {
                  next.delete(channelId);
                } else {
                  next.add(channelId);
                }
                try {
                  localStorage.setItem(
                    'quorix_tv_channel_visibility_v1',
                    JSON.stringify({ version: 1, hiddenIds: Array.from(next) })
                  );
                } catch {
                  // Ignore storage errors
                }
                return next;
              });
            };
            const safeChannelIndex = Math.min(
              selectedChannelIndex,
              Math.max(0, eligibleTvBroadcasters.length - 1)
            );
            const activeChannel = eligibleTvBroadcasters[safeChannelIndex];
            const isFilteredMode = activeNewsHubFilterTickers.length > 0;
            const qtvTickerKeywordSets = isFilteredMode
              ? buildQtvTickerKeywordSets(activeNewsHubFilterTickers, stocks)
              : [];
            const filteredChannel = (() => {
              if (!isFilteredMode) return activeChannel;

              const seenIds = new Set<string>();
              const matchedVideos = [];
              for (const broadcaster of quorixTvBroadcasters) {
                for (const v of broadcaster.videos) {
                  if (seenIds.has(v.videoId)) continue;
                  if (matchesQtvTickerFilter(v, qtvTickerKeywordSets)) {
                    seenIds.add(v.videoId);
                    matchedVideos.push(v);
                  }
                }
              }
              return {
                id: 'all-channels',
                name: selectedTvVideo ? selectedTvVideo.broadcasterName : 'ALL CHANNELS',
                handle: '',
                channelUrl: '',
                channelId: null,
                videos: matchedVideos,
                error:
                  matchedVideos.length === 0 &&
                  !quorixTvLoading &&
                  (quorixTvBroadcasters.length > 0 || Boolean(quorixTvError))
                    ? quorixTvError || `No recent videos matching ${activeNewsHubFilterTickers.join(', ')}.`
                    : undefined,
              };
            })();
            const displayedChannelName = isFilteredMode
              ? selectedTvVideo
                ? selectedTvVideo.broadcasterName
                : 'ALL CHANNELS'
              : activeChannel?.name;
            const playingChannel = selectedTvVideo
              ? quorixTvBroadcasters.find((b) => b.id === selectedTvVideo.broadcasterId)
              : undefined;
            const upNextQueueVideos = isFilteredMode
              ? filteredChannel?.videos
              : (playingChannel?.videos ?? filteredChannel?.videos);
            const cycleScopeKey = isFilteredMode
              ? `filtered:${activeNewsHubFilterTickers.map((t) => t.trim().toUpperCase()).sort().join(',')}`
              : (selectedTvVideo?.broadcasterId ?? filteredChannel?.id ?? '');
            const effectiveCycleWatchedIds = new Set<string>(
              cycleWatchedByScope[cycleScopeKey] ?? Array.from(watchedTvVideoIds)
            );
            const upNextTvVideoId = deriveUpNextTvVideoId({
              isFilteredMode,
              filteredVideos: upNextQueueVideos,
              broadcasters: quorixTvBroadcasters,
              currentVideo: selectedTvVideo,
              watchedVideoIds: effectiveCycleWatchedIds,
            });

            const handleSelectChannel = (nextIndex: number) => {
              setSelectedChannelIndex(nextIndex);
              browsedChannelOverrideRef.current = true;
            };

            const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
              <>
                <div className="shrink-0 bg-[#050505] border-b border-[#222] pb-2 mb-3">
                  <div
                    style={!selectedTvVideo && heroHeight !== null ? { height: `${heroHeight}px` } : undefined}
                    className="mb-3 transition-[height] duration-[1200ms] ease-in-out overflow-hidden"
                  >
                    <div ref={heroContentRef} className="flow-root">
                      {selectedTvVideo ? (
                        <div
                          ref={tvHeroSlotRef}
                          onTransitionEnd={(e) => {
                            if (e.target === e.currentTarget && e.propertyName === 'height' && playingTvVideoId) {
                              setTvRevealDone(true);
                            }
                          }}
                          style={
                            playingTvVideoId
                              ? (tvHeroHeight
                                  ? { height: `${tvHeroHeight}px` }
                                  : tvHeroSlotRect?.width
                                    ? { height: `${Math.round((tvHeroSlotRect.width * 9) / 16)}px` }
                                    : undefined)
                              : heroHeight !== null
                                ? { height: `${heroHeight}px` }
                                : undefined
                          }
                          className={
                            tvRevealDone
                              ? 'w-full transition-[height] duration-500 ease-in-out overflow-hidden'
                              : 'w-full transition-[height] duration-[1200ms] ease-in-out overflow-hidden'
                          }
                        />
                      ) : (
                        <NewsSentimentHero
                          sentiment={dailyMarketSentiment}
                          etfSignals={newsEtfSignals}
                          etfLoading={newsEtfLoading}
                          etfError={newsEtfError}
                          isLoading={(newsEtfLoading && !newsEtfSignals) || (dailyMarketSentiment.sectors.length === 0 && !newsEtfSignals && !newsEtfError)}
                          headlinesReady={heroBriefReady || headlinesReady}
                          lastRefreshed={lastRefreshed}
                          tickerScreens={tickerSentimentScreens}
                          onNavigateGp={(sym) => {
                            setPlayIntroOnSelect(false);
                            setFloatingQtvActive(true);
                            onSelectTicker?.(sym);
                            onSelectScreen ? onSelectScreen('GP') : onExecuteCommand(`GP ${sym}`);
                          }}
                        />
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 min-h-6">
                    <div className="flex items-center gap-2 text-xs font-bold tracking-wider uppercase">
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setSelectedTvVideo(null);
                          setNewsHubTab('LATEST');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedTvVideo(null);
                            setNewsHubTab('LATEST');
                          }
                        }}
                        className="text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                      >
                        LATEST MARKET NEWS
                      </span>
                      <span className="text-zinc-400">|</span>
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={() => setNewsHubTab('TV')}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setNewsHubTab('TV');
                          }
                        }}
                        className="text-[#38bdf8] cursor-pointer"
                      >
                        QUORIX TV
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {activeNewsHubFilterTickers.map((sym) => (
                        <span
                          key={sym}
                          className="inline-flex items-center gap-1.5 font-mono text-xs leading-none px-[7px] py-[3px] bg-[#0d1219] border border-[#2a313c] hover:border-[#38bdf8] hover:text-[#38bdf8] rounded text-[#7dd3fc] transition-colors"
                        >
                          <span>{sym}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${sym} filter`}
                            onClick={() =>
                              onRemoveNewsHubFilterTicker
                                ? onRemoveNewsHubFilterTicker(sym)
                                : onClearNewsHubFilter?.()
                            }
                            className="inline-flex items-center justify-center text-[#7dd3fc]/70 hover:text-[#38bdf8] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] rounded-sm cursor-pointer transition-colors"
                          >
                            <X size={11} strokeWidth={2.5} aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                      <div className="inline-flex items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setQtvViewMode((prev) => (prev === 'CHANNELS' ? 'GUIDE' : 'CHANNELS'))}
                          aria-label={qtvViewMode === 'CHANNELS' ? 'Switch to Guide' : 'Switch to Channels'}
                          title={qtvViewMode === 'CHANNELS' ? 'Switch to Guide' : 'Switch to Channels'}
                          className="w-6 h-6 inline-flex items-center justify-center rounded border border-[#262626] bg-[#0a0a0a] transition-colors text-[#38bdf8] hover:border-[#38bdf8]/70 hover:text-[#7dd3fc] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8]"
                        >
                          {qtvViewMode === 'CHANNELS' ? <CalendarRange size={14} /> : <LayoutGrid size={14} />}
                        </button>
                        {displayedChannelName && (
                          <div ref={channelDropdownRef} className="relative">
                            <button
                              type="button"
                              onClick={() => {
                                if (!isFilteredMode && eligibleTvBroadcasters.length > 0) {
                                  setChannelDropdownOpen((prev) => !prev);
                                }
                              }}
                              disabled={isFilteredMode || eligibleTvBroadcasters.length === 0}
                              aria-haspopup="listbox"
                              aria-expanded={channelDropdownOpen}
                              title={displayedChannelName}
                              className={`h-6 px-2.5 inline-flex items-center justify-center whitespace-nowrap rounded border border-[#262626] bg-[#0a0a0a] transition-colors text-xs font-mono font-bold uppercase tracking-wider focus:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] ${
                                isFilteredMode || eligibleTvBroadcasters.length === 0
                                  ? 'text-zinc-400 cursor-default'
                                  : 'text-[#38bdf8] hover:border-[#38bdf8]/70 hover:text-[#7dd3fc] cursor-pointer'
                              }`}
                            >
                              <span>{displayedChannelName}</span>
                            </button>
                            {channelDropdownOpen && !isFilteredMode && allEligibleTvBroadcasters.length > 0 && (
                              <div
                                role="listbox"
                                aria-label="Select broadcaster channel"
                                className="absolute right-0 top-full mt-2 z-50 w-max min-w-full max-w-[calc(100vw-2rem)] max-h-[264px] overflow-y-auto overflow-x-hidden rounded border border-[#444] bg-[#0a0a0a] shadow-2xl shadow-black/95 p-2 space-y-2"
                              >
                                {favoriteTvBroadcasters.length > 0 && (
                                  <div className="space-y-0.5">
                                    <div className="px-2 py-1 text-xs font-mono font-bold uppercase tracking-wider text-zinc-400">
                                      FAVORITES
                                    </div>
                                    {favoriteTvBroadcasters.map((b, favIdx) => {
                                      const idx = favIdx;
                                      const isActive = idx === safeChannelIndex;
                                      const isLastVisible = eligibleTvBroadcasters.length <= 1;
                                      return (
                                        <div
                                          key={b.id}
                                          className={`w-full flex items-center justify-between gap-2 rounded px-2.5 py-1.5 border-b border-[#2e2e2e] last:border-b-0 transition-colors ${
                                            isActive
                                              ? 'text-white bg-[#1e293b]'
                                              : 'text-zinc-300 hover:text-white hover:bg-[#1a1a1a]'
                                          }`}
                                        >
                                          <button
                                            type="button"
                                            role="option"
                                            aria-selected={isActive}
                                            onClick={() => {
                                              if (!isActive) {
                                                handleSelectChannel(idx);
                                              }
                                              setChannelDropdownOpen(false);
                                            }}
                                            className={`flex-1 min-w-0 flex items-center gap-2 text-left text-xs font-mono uppercase tracking-wider cursor-pointer ${
                                              isActive ? 'font-bold' : ''
                                            }`}
                                          >
                                            {b.channelAvatarUrl ? (
                                              <img
                                                src={b.channelAvatarUrl}
                                                alt=""
                                                className="w-4 h-4 rounded-full object-cover shrink-0 border border-[#262626]"
                                              />
                                            ) : (
                                              <span className="w-4 h-4 rounded-full bg-[#111827] border border-[#262626] shrink-0" />
                                            )}
                                            <span className="truncate">{b.name}</span>
                                          </button>
                                          <div className="flex items-center gap-0.5 shrink-0">
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                toggleTvChannelFavorite(b.id);
                                              }}
                                              aria-label={`Remove ${b.name} from favorites`}
                                              title="Remove from favorites"
                                              className="w-6 h-6 shrink-0 inline-flex items-center justify-center rounded text-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
                                            >
                                              <Star size={13} className="fill-amber-400" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                toggleTvChannelVisibility(b.id);
                                              }}
                                              disabled={isLastVisible}
                                              aria-label={isLastVisible ? 'Cannot hide last visible channel' : `Hide ${b.name}`}
                                              title={isLastVisible ? 'Cannot hide last visible channel' : 'Hide channel'}
                                              className={`w-6 h-6 shrink-0 inline-flex items-center justify-center rounded transition-colors ${
                                                isLastVisible
                                                  ? 'text-zinc-400 cursor-not-allowed'
                                                  : 'text-zinc-400 hover:text-[#38bdf8] cursor-pointer'
                                              }`}
                                            >
                                              <Eye size={14} />
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                                <div className={`space-y-0.5 ${favoriteTvBroadcasters.length > 0 ? 'pt-1 border-t border-[#1e242d]' : ''}`}>
                                  <div className="px-2 py-1 text-xs font-mono font-bold uppercase tracking-wider text-zinc-400">
                                    ACTIVE CHANNELS
                                  </div>
                                  {regularActiveTvBroadcasters.map((b, regIdx) => {
                                    const idx = favoriteTvBroadcasters.length + regIdx;
                                    const isActive = idx === safeChannelIndex;
                                    const isLastVisible = eligibleTvBroadcasters.length <= 1;
                                    return (
                                      <div
                                        key={b.id}
                                        className={`w-full flex items-center justify-between gap-2 rounded px-2.5 py-1.5 border-b border-[#2e2e2e] last:border-b-0 transition-colors ${
                                          isActive
                                            ? 'text-white bg-[#1e293b]'
                                            : 'text-zinc-300 hover:text-white hover:bg-[#1a1a1a]'
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          role="option"
                                          aria-selected={isActive}
                                          onClick={() => {
                                            if (!isActive) {
                                              handleSelectChannel(idx);
                                            }
                                            setChannelDropdownOpen(false);
                                          }}
                                          className={`flex-1 min-w-0 flex items-center gap-2 text-left text-xs font-mono uppercase tracking-wider cursor-pointer ${
                                            isActive ? 'font-bold' : ''
                                          }`}
                                        >
                                          {b.channelAvatarUrl ? (
                                            <img
                                              src={b.channelAvatarUrl}
                                              alt=""
                                              className="w-4 h-4 rounded-full object-cover shrink-0 border border-[#262626]"
                                            />
                                          ) : (
                                            <span className="w-4 h-4 rounded-full bg-[#111827] border border-[#262626] shrink-0" />
                                          )}
                                          <span className="truncate">{b.name}</span>
                                        </button>
                                        <div className="flex items-center gap-0.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              toggleTvChannelFavorite(b.id);
                                            }}
                                            aria-label={`Add ${b.name} to favorites`}
                                            title="Add to favorites"
                                            className="w-6 h-6 shrink-0 inline-flex items-center justify-center rounded text-zinc-400 hover:text-amber-400 transition-colors cursor-pointer"
                                          >
                                            <Star size={13} />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              toggleTvChannelVisibility(b.id);
                                            }}
                                            disabled={isLastVisible}
                                            aria-label={isLastVisible ? 'Cannot hide last visible channel' : `Hide ${b.name}`}
                                            title={isLastVisible ? 'Cannot hide last visible channel' : 'Hide channel'}
                                            className={`w-6 h-6 shrink-0 inline-flex items-center justify-center rounded transition-colors ${
                                              isLastVisible
                                                ? 'text-zinc-400 cursor-not-allowed'
                                                : 'text-zinc-400 hover:text-[#38bdf8] cursor-pointer'
                                            }`}
                                          >
                                            <Eye size={14} />
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                                {hiddenEligibleTvBroadcasters.length > 0 && (
                                  <div className="space-y-0.5 pt-1 border-t border-[#1e242d]">
                                    <div className="px-2 py-1 text-xs font-mono font-bold uppercase tracking-wider text-zinc-400">
                                      HIDDEN CHANNELS
                                    </div>
                                    {hiddenEligibleTvBroadcasters.map((b) => {
                                      const isFavorite = favoriteTvChannelIds.has(b.id);
                                      return (
                                        <div
                                          key={b.id}
                                          className="w-full flex items-center justify-between gap-2 rounded px-2 py-1.5 text-zinc-400 opacity-60 hover:opacity-90 hover:bg-[#111827] transition-colors"
                                        >
                                          <div className="flex-1 min-w-0 flex items-center gap-2 text-left text-xs font-mono uppercase tracking-wider">
                                            {b.channelAvatarUrl ? (
                                              <img
                                                src={b.channelAvatarUrl}
                                                alt=""
                                                className="w-4 h-4 rounded-full object-cover shrink-0 border border-[#262626]"
                                              />
                                            ) : (
                                              <span className="w-4 h-4 rounded-full bg-[#111827] border border-[#262626] shrink-0" />
                                            )}
                                            <span className="truncate">{b.name}</span>
                                          </div>
                                          <div className="flex items-center gap-0.5 shrink-0">
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                toggleTvChannelFavorite(b.id);
                                              }}
                                              aria-label={isFavorite ? `Remove ${b.name} from favorites` : `Add ${b.name} to favorites`}
                                              title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                                              className={`w-6 h-6 shrink-0 inline-flex items-center justify-center rounded transition-colors cursor-pointer ${
                                                isFavorite
                                                  ? 'text-amber-400 hover:text-amber-300'
                                                  : 'text-zinc-400 hover:text-amber-400'
                                              }`}
                                            >
                                              <Star size={13} className={isFavorite ? 'fill-amber-400' : undefined} />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                toggleTvChannelVisibility(b.id);
                                              }}
                                              aria-label={`Show ${b.name}`}
                                              title="Show channel"
                                              className="w-6 h-6 shrink-0 inline-flex items-center justify-center rounded text-zinc-400 hover:text-[#38bdf8] transition-colors cursor-pointer"
                                            >
                                              <EyeOff size={14} />
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="inline-flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSelectChannel(Math.max(0, safeChannelIndex - 1))}
                            disabled={isFilteredMode || safeChannelIndex <= 0 || eligibleTvBroadcasters.length === 0}
                            aria-label="Previous news channel"
                            title="Previous Channel"
                            className={`w-6 h-6 inline-flex items-center justify-center rounded border border-[#262626] bg-[#0a0a0a] transition-colors ${
                              isFilteredMode || safeChannelIndex <= 0 || eligibleTvBroadcasters.length === 0
                                ? 'text-zinc-400 cursor-default'
                                : 'text-[#38bdf8] hover:border-[#38bdf8]/70 hover:text-[#7dd3fc] cursor-pointer'
                            }`}
                          >
                            <ChevronLeft size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleSelectChannel(
                                Math.min(eligibleTvBroadcasters.length - 1, safeChannelIndex + 1)
                              )
                            }
                            disabled={
                              isFilteredMode ||
                              safeChannelIndex >= eligibleTvBroadcasters.length - 1 ||
                              eligibleTvBroadcasters.length === 0
                            }
                            aria-label="Next news channel"
                            title="Next Channel"
                            className={`w-6 h-6 inline-flex items-center justify-center rounded border border-[#262626] bg-[#0a0a0a] transition-colors ${
                              isFilteredMode ||
                              safeChannelIndex >= eligibleTvBroadcasters.length - 1 ||
                              eligibleTvBroadcasters.length === 0
                                ? 'text-zinc-400 cursor-default'
                                : 'text-[#38bdf8] hover:border-[#38bdf8]/70 hover:text-[#7dd3fc] cursor-pointer'
                            }`}
                          >
                            <ChevronRight size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                {qtvViewMode === 'GUIDE' && (
                  <QuorixTvGuide
                    channels={eligibleTvBroadcasters}
                    selectedChannelId={activeChannel?.id ?? null}
                    selectedVideoId={selectedTvVideo?.videoId ?? null}
                    playingVideoId={playingTvVideoId}
                    upNextVideoId={upNextTvVideoId}
                    watchedVideoIds={watchedTvVideoIds}
                    playingBroadcasterId={selectedTvVideo?.broadcasterId ?? null}
                    sidebarVisible={isTvAssetSidebarVisible && newsHubTab === 'TV'}
                    currentTimeSeconds={tvPlaybackState?.timeSeconds ?? 0}
                    progressByVideoId={tvVideoProgressById}
                    isFiltered={isFilteredMode}
                    matchesVideoFilter={(video) =>
                      matchesQtvTickerFilter(video, qtvTickerKeywordSets)
                    }
                    onSelectVideo={(video) => {
                      handleManualSelectTvVideo(video);
                      const chIdx = eligibleTvBroadcasters.findIndex(
                        (b) =>
                          b.videos.some((v) => v.videoId === video.videoId) ||
                          b.id === video.broadcasterId
                      );
                      if (chIdx !== -1) setSelectedChannelIndex(chIdx);
                    }}
                    loading={quorixTvLoading || (quorixTvBroadcasters.length === 0 && !quorixTvError)}
                    error={quorixTvError}
                  />
                )}
                <div
                  ref={tvDiscoveryScrollRef}
                  className={qtvViewMode === 'GUIDE' ? 'hidden' : 'flex-1 min-h-0 overflow-y-auto pr-1'}
                >
                  <QuorixTvDiscovery
                    channel={filteredChannel}
                    loading={quorixTvLoading || (quorixTvBroadcasters.length === 0 && !quorixTvError)}
                    error={quorixTvError}
                    selectedVideoId={selectedTvVideo?.videoId ?? null}
                    playingVideoId={playingTvVideoId}
                    upNextVideoId={upNextTvVideoId}
                    watchedVideoIds={watchedTvVideoIds}
                    seenVideoIds={seenTvVideoIds}
                    newVideoIds={newTvVideoIds}
                    pageSize={undefined}
                    isActive={qtvViewMode !== 'GUIDE'}
                    onSelectVideo={(video) => {
                      handleManualSelectTvVideo(video);
                      const chIdx = eligibleTvBroadcasters.findIndex(
                        (b) =>
                          b.videos.some((v) => v.videoId === video.videoId) ||
                          b.id === video.broadcasterId
                      );
                      if (chIdx !== -1) setSelectedChannelIndex(chIdx);
                    }}
                    onRetry={() => void fetchQuorixTvVideos(true)}
                  />
                </div>
              </>
            );
          })() : (
          <>
          {(() => {
            const PAGE_SIZE = newsGridPageSize;
            const totalPages = Math.max(1, Math.ceil(displayedNewsArticles.length / PAGE_SIZE));
            const safePage = Math.max(0, Math.min(newsPage, totalPages - 1));
            const pagedArticles = displayedNewsArticles.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
            let newStaggerIdx = 0;
            const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
              <>
          <div className="shrink-0 bg-[#050505] border-b border-[#222] pb-2 mb-3">
          <div
            style={heroHeight !== null ? { height: `${heroHeight}px` } : undefined}
            className="mb-3 transition-[height] duration-500 ease-in-out overflow-hidden"
          >
            <div ref={heroContentRef} className="flow-root">
              <NewsSentimentHero
                sentiment={dailyMarketSentiment}
                etfSignals={newsEtfSignals}
                etfLoading={newsEtfLoading}
                etfError={newsEtfError}
                isLoading={(newsEtfLoading && !newsEtfSignals) || (dailyMarketSentiment.sectors.length === 0 && !newsEtfSignals && !newsEtfError)}
                headlinesReady={heroBriefReady || headlinesReady}
                lastRefreshed={lastRefreshed}
                tickerScreens={tickerSentimentScreens}
                onActiveStoryIdChange={setActiveHeroArticleId}
                onNavigateGp={(sym) => {
                  onSelectTicker?.(sym);
                  onSelectScreen ? onSelectScreen('GP') : onExecuteCommand(`GP ${sym}`);
                }}
              />
            </div>
          </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 min-h-6">
                        <div className="flex items-center gap-2 text-xs font-bold tracking-wider uppercase">
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={() => setNewsHubTab('LATEST')}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setNewsHubTab('LATEST');
                              }
                            }}
                            className="text-[#38bdf8] cursor-pointer"
                          >
                            LATEST MARKET NEWS
                          </span>
                          <span className="text-zinc-400">|</span>
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={() => setNewsHubTab('TV')}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setNewsHubTab('TV');
                              }
                            }}
                            className="text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
                          >
                            QUORIX TV
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {activeNewsHubFilterTickers.map((sym) => (
                            <span
                              key={sym}
                              className="inline-flex items-center gap-1.5 font-mono text-xs leading-none px-[7px] py-[3px] bg-[#0d1219] border border-[#2a313c] hover:border-[#38bdf8] hover:text-[#38bdf8] rounded text-[#7dd3fc] transition-colors"
                            >
                              <span>{sym}</span>
                              <button
                                type="button"
                                aria-label={`Remove ${sym} filter`}
                                onClick={() => (onRemoveNewsHubFilterTicker ? onRemoveNewsHubFilterTicker(sym) : onClearNewsHubFilter?.())}
                                className="inline-flex items-center justify-center text-[#7dd3fc]/70 hover:text-[#38bdf8] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] rounded-sm cursor-pointer transition-colors"
                              >
                                <X size={11} strokeWidth={2.5} aria-hidden="true" />
                              </button>
                            </span>
                          ))}
                          <button
                            type="button"
                            onClick={() => setNewsPage((p) => Math.max(0, p - 1))}
                            disabled={safePage <= 0}
                            aria-label="Previous news page"
                            className={`bg-transparent border-0 p-0 h-6 inline-flex items-center justify-center transition-colors ${
                              safePage <= 0
                                ? 'text-zinc-400 cursor-default'
                                : 'text-[#38bdf8] hover:text-[#7dd3fc] cursor-pointer'
                            }`}
                          >
                            <ChevronLeft size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setNewsPage((p) => Math.min(totalPages - 1, p + 1))}
                            disabled={safePage >= totalPages - 1}
                            aria-label="Next news page"
                            className={`bg-transparent border-0 p-0 h-6 inline-flex items-center justify-center transition-colors ${
                              safePage >= totalPages - 1
                                ? 'text-zinc-400 cursor-default'
                                : 'text-[#38bdf8] hover:text-[#7dd3fc] cursor-pointer'
                            }`}
                          >
                            <ChevronRight size={15} />
                          </button>
                        </div>
                      </div>
          </div>

          <div ref={newsGridViewportRef} className="space-y-4 flex-1 min-h-0 overflow-y-auto pr-1">
            {newsLoading && activeNewsHubFilterTickers.length > 0 ? (
              <div className="bg-[#050505] rounded-xl px-3.5 py-2 space-y-2" aria-busy="true" aria-label="Loading filtered market news">
                <div className="flex items-center justify-between gap-4 pb-2 border-b border-[#1f2329] font-mono" aria-hidden="true">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div className="h-8 w-8 rounded-full bg-zinc-800/70 animate-pulse shrink-0" />
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <div className="h-4 w-12 bg-zinc-800/70 rounded animate-pulse" />
                      <div className="h-3.5 w-36 sm:w-48 bg-zinc-800/60 rounded animate-pulse" />
                      <div className="h-3 w-14 bg-zinc-800/60 rounded animate-pulse" />
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="h-3.5 w-12 bg-zinc-800/70 rounded animate-pulse" />
                    <div className="h-[26px] w-[72px] bg-zinc-800/60 rounded animate-pulse shrink-0" />
                  </div>
                </div>
                <div className="divide-y divide-[#1f2329]" aria-hidden="true">
                  {[
                    { titleW: 'w-11/12', hasSummary: true, summaryW: 'w-4/5', chips: 2 },
                    { titleW: 'w-5/6', hasSummary: false, summaryW: '', chips: 1 },
                    { titleW: 'w-full', hasSummary: true, summaryW: 'w-3/4', chips: 3 },
                    { titleW: 'w-4/5', hasSummary: true, summaryW: 'w-2/3', chips: 0 },
                    { titleW: 'w-10/12', hasSummary: false, summaryW: '', chips: 2 },
                    { titleW: 'w-3/4', hasSummary: true, summaryW: 'w-5/6', chips: 1 },
                  ].map((row, idx) => (
                    <div key={idx} className="py-2.5 space-y-1.5">
                      <div className="h-2.5 w-20 bg-zinc-800/70 rounded animate-pulse" />
                      <div className={`h-4 ${row.titleW} bg-zinc-800/60 rounded animate-pulse`} />
                      {row.hasSummary && (
                        <div className="space-y-1 pt-0.5">
                          <div className="h-3 w-full bg-zinc-800/50 rounded animate-pulse" />
                          <div className={`h-3 ${row.summaryW} bg-zinc-800/50 rounded animate-pulse`} />
                        </div>
                      )}
                      {row.chips > 0 && (
                        <div className="flex items-center gap-1.5 pt-1">
                          {Array.from({ length: row.chips }).map((_, chipIdx) => (
                            <div key={chipIdx} className="h-4 w-10 bg-zinc-800/60 rounded animate-pulse" />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (activeNewsHubFilterTickers.length > 0 && newsLoading) || (
                activeNewsHubFilterTickers.length === 0 &&
                !leftHeadlinesReady &&
                !rightHeadlinesReady &&
                displayedNewsArticles.some((item) => !Object.prototype.hasOwnProperty.call(resolvedTickerMap, getNewsArticleKey(item)))
              ) ? (
              <div className="bg-[#050505] rounded-xl px-3.5 py-2 flex flex-col" aria-busy="true" aria-label="Loading market news">
                {['w-11/12', 'w-4/5', 'w-5/6', 'w-3/4', 'w-10/12', 'w-2/3', 'w-11/12', 'w-4/5'].map((titleWidth, idx) => (
                  <div
                    key={idx}
                    className="border-b border-[#1f2329] py-2 flex items-center gap-2 font-mono text-xs min-w-0 animate-pulse"
                    aria-hidden="true"
                  >
                    <div className="w-16 h-3 bg-zinc-800/70 rounded shrink-0" />
                    <div className="w-14 h-3 bg-zinc-800/60 rounded shrink-0" />
                    <div className={`h-4 bg-zinc-800/60 rounded ${titleWidth} min-w-0`} />
                  </div>
                ))}
              </div>
            ) : displayedNewsArticles.length > 0 ? (
              <>
                <style>{`@keyframes quorixNewsFadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }`}</style>

                      {activeNewsHubFilterTickers.length > 0 ? (() => {
                        const activeFilterSet = new Set(activeNewsHubFilterTickers);
                        const activeTickerSymbol = activeNewsHubFilterTickers[0];
                        const primaryFilteredStock = stocks[activeTickerSymbol];
                        const filteredCompanyName = primaryFilteredStock?.name?.trim() || '';
                        const filteredExchange = primaryFilteredStock?.exchange?.trim() || '';
                        const filteredChangePercent = primaryFilteredStock ? primaryFilteredStock.changePercent : undefined;
                        const filteredSparkline = primaryFilteredStock && Array.isArray(primaryFilteredStock.history) && primaryFilteredStock.history.length >= 2
                          ? primaryFilteredStock.history.slice(-12).map((pt) => pt.close).filter((v) => typeof v === 'number' && Number.isFinite(v))
                          : undefined;
                        const hasFilteredChange = typeof filteredChangePercent === 'number' && Number.isFinite(filteredChangePercent);
                        const hasFilteredSparkline = Array.isArray(filteredSparkline) && filteredSparkline.length >= 2;
                        const filteredColor = hasFilteredChange && filteredChangePercent < 0 ? '#ef4444' : '#22c55e';
                        const tickerSelectHandler = onFilterNewsTicker ?? onSelectTicker;

                        return (
                          <div className="bg-[#050505] rounded-xl px-3.5 py-2 space-y-2">
                            <div className="flex items-center justify-between gap-4 pb-2 border-b border-[#1f2329] font-mono">
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                {isCompanyEquitySymbol(activeTickerSymbol) && (
                                  <div className="shrink-0 flex items-center justify-center">
                                    <CompanyLogo symbol={activeTickerSymbol} size={32} className="shrink-0" />
                                  </div>
                                )}
                                <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider leading-tight min-w-0">
                                  <span className="text-[#ff9900]">{activeTickerSymbol}</span>
                                  {filteredCompanyName && (
                                    <>
                                      <span className="text-zinc-300 font-normal">|</span>
                                      <span className="text-white truncate max-w-[260px] sm:max-w-none">
                                        {filteredCompanyName}
                                      </span>
                                    </>
                                  )}
                                  {filteredExchange && (
                                    <>
                                      <span className="text-zinc-300 font-normal">|</span>
                                      <span className="text-zinc-300 text-xs font-bold">{filteredExchange}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                              {(hasFilteredChange || hasFilteredSparkline) && (
                                <div className="flex items-center gap-3 shrink-0 text-[13px]">
                                  {hasFilteredChange && (
                                    <span style={{ color: filteredColor }}>
                                      {filteredChangePercent > 0 ? '+' : ''}
                                      {filteredChangePercent.toFixed(1)}%
                                    </span>
                                  )}
                                  {hasFilteredSparkline && (
                                    <svg width="72" height="26" aria-hidden="true" className="shrink-0">
                                      <polyline
                                        points={buildSparklinePoints(filteredSparkline)}
                                        fill="none"
                                        stroke={filteredColor}
                                        strokeWidth="1.5"
                                      />
                                    </svg>
                                  )}
                                </div>
                              )}
                            </div>
                            <div className="@container">
                              {pagedArticles.length <= 3 ? (
                                <div
                                  className="grid grid-cols-1 max-w-3xl"
                                  role="list"
                                  aria-label="Filtered market news"
                                >
                                  {pagedArticles.map((item, idx) => {
                                    const apiTickers: string[] = Array.isArray(item.relatedTickers)
                                      ? item.relatedTickers.filter((t: string) => /^[A-Z0-9-]{1,6}$/.test(t) && !t.includes('.'))
                                      : [];
                                    const relatedTickers = apiTickers.length > 0
                                      ? Array.from(new Set(apiTickers))
                                      : getRelatedTickers(item.title, item.content || '', stocks);
                                    const visibleRelated = relatedTickers.filter((t) => !activeFilterSet.has(t)).slice(0, 3);
                                    const itemKey = String(item.id || item.url || item.title || idx);

                                    return (
                                      <NewsRow
                                        key={itemKey}
                                        item={item}
                                        showPrimaryTicker={false}
                                        showSummary={true}
                                        showTickerChips={true}
                                        relatedTickers={visibleRelated}
                                        onSelectTicker={tickerSelectHandler}
                                      />
                                    );
                                  })}
                                </div>
                              ) : (
                                <div
                                  className="grid grid-cols-1 @3xl:grid-cols-[2fr_3fr] items-start gap-x-6 gap-y-4"
                                  role="list"
                                  aria-label="Filtered market news"
                                >
                                  <div className="min-w-0">
                                    {pagedArticles.slice(0, 3).map((item, idx) => {
                                      const apiTickers: string[] = Array.isArray(item.relatedTickers)
                                        ? item.relatedTickers.filter((t: string) => /^[A-Z0-9-]{1,6}$/.test(t) && !t.includes('.'))
                                        : [];
                                      const relatedTickers = apiTickers.length > 0
                                        ? Array.from(new Set(apiTickers))
                                        : getRelatedTickers(item.title, item.content || '', stocks);
                                      const visibleRelated = relatedTickers.filter((t) => !activeFilterSet.has(t)).slice(0, 3);
                                      const itemKey = String(item.id || item.url || item.title || idx);

                                      return (
                                        <NewsRow
                                          key={itemKey}
                                          item={item}
                                          showPrimaryTicker={false}
                                          showSummary={true}
                                          showTickerChips={true}
                                          relatedTickers={visibleRelated}
                                          onSelectTicker={tickerSelectHandler}
                                        />
                                      );
                                    })}
                                  </div>
                                  <div className="min-w-0">
                                    {pagedArticles.slice(3).map((item, idx) => {
                                      const itemKey = String(item.id || item.url || item.title || idx + 3);

                                      return (
                                        <NewsRow
                                          key={itemKey}
                                          item={item}
                                          variant="wire"
                                          showPrimaryTicker={false}
                                          showSummary={false}
                                          showTickerChips={false}
                                          onSelectTicker={tickerSelectHandler}
                                        />
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })() : (() => {
                        const leftSource = leftHeadlineArticles.length > 0 ? leftHeadlineArticles : pagedArticles.slice(0, 3);
                        const rightSource = rightHeadlineArticles.length > 0
                          ? rightHeadlineArticles
                          : pagedArticles.slice(3);
                        const hasIndependentColumns = activeNewsHubFilterTickers.length === 0 && (leftHeadlinesReady || rightHeadlinesReady);
                        const combinedForLeads = hasIndependentColumns
                          ? [...leftSource, ...rightSource]
                          : pagedArticles;
                        const pageArticlesWithTickers = combinedForLeads.map((item) => {
                          const key = getNewsArticleKey(item);
                          const relatedTickers =
                            key && Object.prototype.hasOwnProperty.call(resolvedTickerMap, key)
                              ? resolvedTickerMap[key]
                              : resolveArticleRelatedTickers(item, stocks);
                          return { item, relatedTickers };
                        });
                        const assignedLeads = assignLeadTickers(
                          pageArticlesWithTickers.map(({ item, relatedTickers }) => ({
                            symbol: item.symbol,
                            relatedTickers,
                          })),
                          stocks
                        );
                        const topStories = hasIndependentColumns
                          ? pageArticlesWithTickers.slice(0, leftSource.length)
                          : pageArticlesWithTickers.slice(0, 3);
                        const wireStories = hasIndependentColumns
                          ? pageArticlesWithTickers.slice(leftSource.length)
                          : pageArticlesWithTickers.slice(3);

                        return (
                      <div className="bg-[#050505] rounded-xl px-3.5 py-2 @container">
                        {wireStories.length === 0 ? (
                          <div className="grid grid-cols-1 max-w-3xl" role="list" aria-label="Latest market news">
                            {topStories.map(({ item, relatedTickers }, idx) => {
                              const primaryTicker = assignedLeads[idx] ?? 'MARKET';
                              const itemKey = String(item.id || item.url || item.title || idx);
                              const isNew = !seenNewsKeysRef.current.has(itemKey);
                              const delayMs = isNew ? Math.min(newStaggerIdx++ * 110, 1200) : 0;

                              return (
                                <div
                                  key={itemKey}
                                  className="min-w-0"
                                  style={
                                    isNew
                                      ? {
                                          opacity: 0,
                                          animation: 'quorixNewsFadeIn 280ms ease-out forwards',
                                          animationDelay: `${delayMs}ms`,
                                        }
                                      : undefined
                                  }
                                >
                                  <NewsRow
                                    item={item}
                                    showPrimaryTicker={true}
                                    primaryTicker={primaryTicker}
                                    showSummary={true}
                                    showTickerChips={true}
                                    relatedTickers={relatedTickers}
                                    onSelectTicker={onFilterNewsTicker ?? onSelectTicker}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 @3xl:grid-cols-[2fr_3fr] items-start gap-x-6 gap-y-4" role="list" aria-label="Latest market news">
                            <div className="min-w-0">
                              {!leftHeadlinesReady && activeNewsHubFilterTickers.length === 0 ? (
                                <div className="flex flex-col space-y-3" aria-busy="true" aria-label="Loading featured market news">
                                  {['w-11/12', 'w-5/6', 'w-full'].map((titleWidth, idx) => (
                                    <div key={idx} className="border-b border-[#1f2329] pb-3 space-y-1.5 animate-pulse" aria-hidden="true">
                                      <div className="h-2.5 w-20 bg-zinc-800/70 rounded" />
                                      <div className={`h-4 ${titleWidth} bg-zinc-800/60 rounded`} />
                                      <div className="h-3 w-full bg-zinc-800/50 rounded" />
                                      <div className="h-3 w-3/4 bg-zinc-800/50 rounded" />
                                    </div>
                                  ))}
                                </div>
                              ) : topStories.map(({ item, relatedTickers }, idx) => {
                                const primaryTicker = assignedLeads[idx] ?? 'MARKET';
                                const itemKey = String(item.id || item.url || item.title || idx);
                                const isNew = !seenNewsKeysRef.current.has(itemKey);
                                const delayMs = isNew ? Math.min(newStaggerIdx++ * 110, 1200) : 0;

                                return (
                                  <div
                                    key={itemKey}
                                    className="min-w-0"
                                    style={
                                      isNew
                                        ? {
                                            opacity: 0,
                                            animation: 'quorixNewsFadeIn 280ms ease-out forwards',
                                            animationDelay: `${delayMs}ms`,
                                          }
                                        : undefined
                                    }
                                  >
                                    <NewsRow
                                      item={item}
                                      showPrimaryTicker={true}
                                      primaryTicker={primaryTicker}
                                      showSummary={true}
                                      showTickerChips={true}
                                      relatedTickers={relatedTickers}
                                      onSelectTicker={onFilterNewsTicker ?? onSelectTicker}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                            <div className="min-w-0">
                              {!rightHeadlinesReady && activeNewsHubFilterTickers.length === 0 ? (
                                <div className="flex flex-col" aria-busy="true" aria-label="Loading compact market news">
                                  {['w-11/12', 'w-4/5', 'w-5/6', 'w-3/4', 'w-10/12', 'w-2/3'].map((titleWidth, idx) => (
                                    <div
                                      key={idx}
                                      className="border-b border-[#1f2329] py-2 flex items-center gap-2 font-mono text-xs min-w-0 animate-pulse"
                                      aria-hidden="true"
                                    >
                                      <div className="w-16 h-3 bg-zinc-800/70 rounded shrink-0" />
                                      <div className="w-14 h-3 bg-zinc-800/60 rounded shrink-0" />
                                      <div className={`h-4 bg-zinc-800/60 rounded ${titleWidth} min-w-0`} />
                                    </div>
                                  ))}
                                </div>
                              ) : wireStories.map(({ item }, idx) => {
                                const primaryTicker = assignedLeads[idx + 3] ?? 'MARKET';
                                const itemKey = String(item.id || item.url || item.title || idx + 3);
                                const isNew = !seenNewsKeysRef.current.has(itemKey);
                                const delayMs = isNew ? Math.min(newStaggerIdx++ * 110, 1200) : 0;

                                return (
                                  <div
                                    key={itemKey}
                                    className="min-w-0"
                                    style={
                                      isNew
                                        ? {
                                            opacity: 0,
                                            animation: 'quorixNewsFadeIn 280ms ease-out forwards',
                                            animationDelay: `${delayMs}ms`,
                                          }
                                        : undefined
                                    }
                                  >
                                    <NewsRow
                                      item={item}
                                      variant="wire"
                                      showPrimaryTicker={true}
                                      primaryTicker={primaryTicker}
                                      showSummary={false}
                                      showTickerChips={false}
                                      onSelectTicker={onFilterNewsTicker ?? onSelectTicker}
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                        );
                      })()}

              </>
            ) : activeNewsHubFilterTickers.length === 0 && !headlinesReady ? (
              <div className="bg-[#050505] rounded-xl px-3.5 py-2 flex flex-col" aria-busy="true" aria-label="Loading market news">
                {['w-11/12', 'w-4/5', 'w-5/6', 'w-3/4', 'w-10/12', 'w-2/3', 'w-11/12', 'w-4/5'].map((titleWidth, idx) => (
                  <div
                    key={idx}
                    className="border-b border-[#1f2329] py-2 flex items-center gap-2 font-mono text-xs min-w-0 animate-pulse"
                    aria-hidden="true"
                  >
                    <div className="w-16 h-3 bg-zinc-800/70 rounded shrink-0" />
                    <div className="w-14 h-3 bg-zinc-800/60 rounded shrink-0" />
                    <div className={`h-4 bg-zinc-800/60 rounded ${titleWidth} min-w-0`} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12 text-zinc-300 text-xs bg-black border border-[#333] rounded font-mono">
                {newsError
                  ? newsError
                  : activeNewsHubFilterTickers.length > 0
                    ? `NO RECENT HEADLINES SPECIFICALLY ABOUT ${activeNewsHubFilterTickers.join(', ')}.`
                    : 'NO RECENT WORLD OR BUSINESS NEWS POPULATED.'}
              </div>
            )}
          </div>
              </>
            );
          })()}
          </>
          )}
        </div>
        );
      })()}

      {/* 6. CRNC: FX MARKET INTELLIGENCE WORKSPACE (FRED H.10 + BIS) */}
      {activeScreen === 'CRNC' && (
        <CurrenciesScreen
          currencies={currencies}
          selectedCurrency={selectedCurrency}
          onSelectCurrency={onSelectCurrency}
          fredCurrenciesStatus={fredCurrenciesStatus}
          onRefreshCurrencies={onRefreshCurrencies}
        />
      )}

      {/* 7. ECO: ECONOMIC INDICATORS & CALENDAR (FRED) */}
      {activeScreen === 'ECO' && (
        <div className="flex-1 min-h-0 flex flex-col animate-fade-in select-none">
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#050505] border border-[#333] rounded p-4 shadow-xl">
            <div className="shrink-0 border-b border-[#333] pb-2 mb-4 flex justify-between items-center">
              <span className="text-white text-md font-bold uppercase tracking-wider">
                Global Economic Calendar (FRED)
              </span>
              <div className="flex items-center gap-3">
                {fredEconomicsStatus?.fetchedAt ? (
                  <RefreshTimestamp timestampMs={new Date(fredEconomicsStatus.fetchedAt).getTime()} />
                ) : (
                  <span className="text-xs text-zinc-300 font-mono">ST. LOUIS FED FRED API</span>
                )}
                {onRefreshEconomics && (
                  <button
                    onClick={onRefreshEconomics}
                    disabled={fredEconomicsStatus?.loading}
                    className="text-zinc-300 hover:text-[#00ff00] disabled:text-zinc-700 transition-colors cursor-pointer"
                    title="Refresh FRED economic indicators & calendar"
                  >
                    <RefreshCw size={12} className={fredEconomicsStatus?.loading ? 'animate-spin' : ''} />
                  </button>
                )}
              </div>
            </div>

            {fredEconomicsStatus?.requiresKey ? (
              <div className="bg-black border border-[#ff9900]/40 p-4 rounded text-xs text-zinc-300 space-y-2">
                <div className="flex items-center gap-2 text-[#ff9900] font-bold uppercase">
                  <AlertCircle size={14} />
                  <span>FRED_API_KEY Required</span>
                </div>
                <p className="text-zinc-300 leading-relaxed">
                  Add <span className="text-white font-bold">FRED_API_KEY</span> in AI Studio Secrets (or <span className="text-white font-bold">.env</span>) to load live St. Louis Fed FRED macroeconomic indicators, US Treasury yields, and official economic release dates.
                </p>
              </div>
            ) : fredEconomicsStatus?.loading && economics.length === 0 ? (
              <div className="flex flex-col items-center py-12 space-y-2 text-zinc-300 text-xs bg-black border border-[#333] rounded">
                <RefreshCw className="animate-spin text-[#3498db]" size={20} />
                <span>SYNCING ST. LOUIS FED FRED MACRO &amp; RELEASE CALENDAR...</span>
              </div>
            ) : fredEconomicsStatus?.error ? (
              <div className="bg-black border border-[#ff4444]/40 p-4 rounded text-xs text-[#ff4444] flex items-center gap-2">
                <AlertCircle size={14} />
                <span>{fredEconomicsStatus.error}</span>
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col gap-6">
                {/* US Macro & Treasury Rates Snapshot */}
                {fredMacroMetrics.length > 0 && (
                  <div className="shrink-0">
                    <div className="mb-2">
                      <div className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                        US Macro &amp; Treasury Benchmarks (FRED)
                      </div>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                      {fredMacroMetrics.map((metric) => (
                        <div key={metric.id} className="bg-black border border-[#3a3a3a] p-3 rounded">
                          <span className="text-zinc-300 block text-xs font-bold uppercase truncate">
                            {metric.label}
                          </span>
                          <span className="text-white font-extrabold text-sm block mt-1">
                            {metric.value}
                          </span>
                          <span className="text-xs text-zinc-300 font-mono block mt-1">
                            {metric.id}{metric.date ? ` • ${metric.date}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Global Macro Indicators Table */}
                <div className="shrink-0">
                  <div className="mb-2">
                    <div className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                      Global Macroeconomic Indicators
                    </div>
                  </div>
                  <table className="w-full text-left text-xs text-zinc-300 font-mono">
                    <thead>
                      <tr className="border-b border-[#333] text-zinc-300 text-xs uppercase font-bold text-left">
                        <th className="py-2.5">NATION/REGION</th>
                        <th className="text-right">GDP GROWTH</th>
                        <th className="text-right">UNEMPLOYMENT</th>
                        <th className="text-right">CPI INFLATION (YOY)</th>
                        <th className="text-right">POLICY RATE</th>
                        <th className="text-right">LATEST OBS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {economics.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-zinc-300">
                            NO FRED MACRO INDICATORS LOADED.
                          </td>
                        </tr>
                      ) : (
                        economics.map((eco, idx) => (
                          <tr key={idx} className="border-b border-[#3a3a3a] hover:bg-[#111] text-xs font-mono">
                            <td className="py-3 text-[#3498db] font-bold flex items-center space-x-2 font-mono">
                              <span>{eco.flag}</span>
                              <span>{eco.country}</span>
                            </td>
                            <td className="text-right font-bold text-[#00ff00] font-mono">{eco.gdpGrow}</td>
                            <td className="text-right font-mono text-zinc-300">{eco.unemployment}</td>
                            <td className="text-right font-mono text-zinc-300">{eco.inflation}</td>
                            <td className="text-right text-white font-bold font-mono">{eco.rate}</td>
                            <td className="text-right font-mono text-xs text-zinc-300">
                              {eco.updatedAt || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* FRED Release Calendar */}
                {(() => {
                  const normalizedQuery = releaseSearch.trim().toLowerCase();
                  const matchedCategory = normalizeEcoCategory(releaseSearch);
                  const filteredReleases = fredReleases.filter((rel) => {
                    if (pressReleasesOnly && !rel.pressRelease) return false;
                    if (!normalizedQuery) return true;
                    // If the input matches a recognized ECO category, also match its specific release IDs & keywords
                    if (matchedCategory) {
                      const meta = ECO_RELEASE_CATEGORIES[matchedCategory];
                      if (meta.releaseIds.includes(rel.releaseId)) return true;
                      const lowerName = rel.releaseName.toLowerCase();
                      if (meta.terms.some((term) => lowerName.includes(term))) return true;
                    }
                    const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
                      rel.releaseName.toLowerCase().includes(normalizedQuery) ||
                      rel.date.includes(normalizedQuery) ||
                      String(rel.releaseId).includes(normalizedQuery)
                    );
                  });

                  const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
                    <div className="flex-1 min-h-0 flex flex-col">
                      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 mb-2">
                        <div className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                          FRED Economic Release Calendar (Last 30 Days)
                        </div>
                        <div className="flex items-center gap-2 font-mono">
                          <div className="relative flex items-center">
                            <Search size={11} className="text-zinc-300 absolute left-2 pointer-events-none" />
                            <input
                              type="text"
                              value={releaseSearch}
                              onChange={(e) => setReleaseSearch(e.target.value)}
                              placeholder="FILTER RELEASES (CPI, FOMC, GDP...)"
                              className="bg-black border border-[#333] focus:border-[#ff9900] rounded pl-6 pr-2 py-1 text-xs text-white placeholder-zinc-600 focus:outline-none w-52 sm:w-64 uppercase"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (pressReleasesOnly) {
                                setPressReleasesOnly(false);
                              } else {
                                setReleaseSearch('');
                                setPressReleasesOnly(false);
                              }
                            }}
                            className={`px-2 py-1 rounded border text-xs font-bold uppercase transition-colors cursor-pointer ${
                              pressReleasesOnly
                                ? 'border-[#ff9900] bg-[#ff9900]/15 text-[#ff9900]'
                                : 'border-[#333] bg-black text-zinc-300 hover:border-zinc-500 hover:text-white'
                            }`}
                          >
                            {pressReleasesOnly ? 'PRESS RELEASES' : 'ALL RELEASES'}
                          </button>
                        </div>
                      </div>
                      <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto border border-[#3a3a3a] rounded bg-black">
                        <table className="w-full text-left text-xs text-zinc-300 font-mono">
                          <thead className="sticky top-0 bg-[#0a0a0a] z-10">
                            <tr className="border-b border-[#333] text-zinc-300 text-xs uppercase font-bold">
                              <th className="py-2 px-3 whitespace-nowrap">RELEASE DATE</th>
                              <th className="py-2 px-3 whitespace-nowrap">RELEASE ID</th>
                              <th className="py-2 px-3 whitespace-nowrap">ECONOMIC RELEASE</th>
                              <th className="py-2 px-3 text-right whitespace-nowrap">{filteredReleases.length} REPORTS</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredReleases.length === 0 ? (
                              <tr>
                                <td colSpan={4} className="py-6 text-center text-zinc-300">
                                  {fredReleases.length === 0
                                    ? 'NO RELEASE CALENDAR DATES RETURNED.'
                                    : 'NO RELEASES MATCH CURRENT FILTER.'}
                                </td>
                              </tr>
                            ) : (
                              filteredReleases.map((rel, idx) => {
                                const fredUrl = rel.fredUrl || `https://fred.stlouisfed.org/release?rid=${rel.releaseId}`;
                                const primaryUrl = rel.sourceUrl || fredUrl;

                                const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
                                  <tr key={`${rel.releaseId}-${rel.date}-${idx}`} className="border-b border-[#3a3a3a]/60 hover:bg-[#111] text-xs">
                                    <td className="py-2 px-3 text-[#00ff00] font-bold whitespace-nowrap">{rel.date}</td>
                                    <td className="py-2 px-3 text-zinc-300 whitespace-nowrap">#{rel.releaseId}</td>
                                    <td className="py-2 px-3 text-zinc-200">
                                      <a
                                        href={primaryUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="hover:text-[#ff9900] hover:underline inline-flex items-center gap-1.5 transition-colors"
                                        title={rel.sourceUrl ? `Open official report: ${rel.sourceUrl}` : `Open FRED release #${rel.releaseId}`}
                                      >
                                        <span>{rel.releaseName}</span>
                                        <ExternalLink size={10} className="text-zinc-300 shrink-0" />
                                      </a>
                                      {rel.pressRelease && (
                                        <span className="ml-2 text-xs text-[#ff9900] border border-[#ff9900]/40 bg-[#ff9900]/10 px-1 py-0.2 rounded uppercase">
                                          PRESS
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 px-3 text-right whitespace-nowrap">
                                      <div className="inline-flex items-center gap-2">
                                        {rel.sourceUrl && (
                                          <a
                                            href={rel.sourceUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-xs font-bold text-[#ff9900] hover:text-white border border-[#ff9900]/40 hover:border-[#ff9900] bg-[#ff9900]/10 px-1.5 py-0.5 rounded inline-flex items-center gap-1 transition-colors"
                                            title="Open official agency press release / report"
                                          >
                                            <span>SOURCE</span>
                                            <ExternalLink size={9} />
                                          </a>
                                        )}
                                        <a
                                          href={fredUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-xs font-bold text-[#3498db] hover:text-white border border-[#3498db]/40 hover:border-[#3498db] bg-[#3498db]/10 px-1.5 py-0.5 rounded inline-flex items-center gap-1 transition-colors"
                                          title={`Open FRED Release #${rel.releaseId} data & series`}
                                        >
                                          <span>FRED</span>
                                          <ExternalLink size={9} />
                                        </a>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      )}


      {/* 9. ASK: DIALOGING CHAT AND RESEARCH CONVERTER (formerly BWRITE) */}
      {(activeScreen === 'ASK' || activeScreen === 'BWRITE') && (
        <div className="bg-[#050505] border border-[#333] rounded flex flex-col flex-1 min-h-0 animate-fade-in shadow-xl overflow-hidden">
          
          <div className="relative z-20 shrink-0 border-b border-[#333] p-3 bg-black flex justify-between items-center select-none">
            <span className="text-white text-base font-bold uppercase tracking-wider">
              QUORIX INTELLIGENCE
            </span>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  setExamplesExpanded((prev) => {
                    const next = !prev;
                    if (next) setModelPanelOpen(false);
                    return next;
                  });
                }}
                className="text-xs font-bold uppercase tracking-wider text-zinc-300 hover:text-white flex items-center gap-1 cursor-pointer select-none"
                aria-expanded={examplesExpanded}
              >
                <span>EXAMPLES</span>
                <span>{examplesExpanded ? '[-]' : '[+]'}</span>
              </button>
              <ModelSwitcher
                prefs={qiModelPrefs}
                onChangePrefs={setQiModelPrefs}
                modelsData={qiModelsData}
                onRefreshLists={() => fetchQiModels(true)}
                open={modelPanelOpen}
                onOpenChange={(next) => {
                  setModelPanelOpen(next);
                  if (next) setExamplesExpanded(false);
                }}
              />
            </div>

            {modelPanelOpen && (
              <div className="absolute top-full left-0 right-0 z-40 shadow-2xl">
                <ModelSwitcherDrawer
                  prefs={qiModelPrefs}
                  onChangePrefs={setQiModelPrefs}
                  modelsData={qiModelsData}
                  onRefreshLists={() => fetchQiModels(true)}
                />
              </div>
            )}

            {examplesExpanded && (
              <div className="absolute top-full left-0 right-0 z-30 border-b border-[#333] bg-black/98 text-zinc-300 text-[13px] font-mono shadow-2xl text-left overflow-y-auto max-h-[50vh]">
                <div className="p-4 pt-3 grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Left Column */}
                  <div ref={newsGridViewportRef} className="space-y-4 flex-1 min-h-0 overflow-y-auto pr-1">
                    <div>
                      <div className="text-[#ff9900] font-bold text-xs uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2">
                        Company &amp; Stock Deep-Dives
                      </div>
                      <div className="space-y-1">
                        {[
                          'Describe NVDA',
                          "Summarize Apple's business segments and valuation",
                          'What are the main bull and bear risks for TSLA?',
                          'Analyze MSFT free cash flow and margin trends'
                        ].map((cmd) => (
                          <button
                            key={cmd}
                            type="button"
                            onClick={() => submitAiPrompt(cmd)}
                            className="block w-full text-left text-zinc-300 hover:text-[#00ff00] hover:bg-[#111] px-2 py-1 rounded transition-colors cursor-pointer"
                          >
                            {cmd}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className={`text-[#ff9900] font-bold ${'text-xs'} uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2`}>
                        Stock Comparisons
                      </div>
                      <div className="space-y-1">
                        {[
                          'Compare NVDA and AMD metrics',
                          'Compare AAPL vs MSFT P/E, beta, and growth outlook'
                        ].map((cmd) => (
                          <button
                            key={cmd}
                            type="button"
                            onClick={() => submitAiPrompt(cmd)}
                            className="block w-full text-left text-zinc-300 hover:text-[#00ff00] hover:bg-[#111] px-2 py-1 rounded transition-colors cursor-pointer"
                          >
                            {cmd}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right Column */}
                  <div ref={newsGridViewportRef} className="space-y-4 flex-1 min-h-0 overflow-y-auto pr-1">
                    <div>
                      <div className={`text-[#ff9900] font-bold ${'text-xs'} uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2`}>
                        Live News &amp; Web-Grounded Queries
                      </div>
                      <div className="space-y-1">
                        {[
                          'Latest news on AAPL',
                          "Search the web for today's semiconductor market movers",
                          'Recent Fed news affecting Treasury yields'
                        ].map((cmd) => (
                          <button
                            key={cmd}
                            type="button"
                            onClick={() => submitAiPrompt(cmd)}
                            className="block w-full text-left text-zinc-300 hover:text-[#00ff00] hover:bg-[#111] px-2 py-1 rounded transition-colors cursor-pointer"
                          >
                            {cmd}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className={`text-[#ff9900] font-bold ${'text-xs'} uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2`}>
                        Macro, Rates &amp; Commodities
                      </div>
                      <div className="space-y-1">
                        {[
                          'Explain inflation logic and how CPI impacts 10Y yields',
                          'Summarize recent crude oil and gold price trends',
                          'How do Fed rate cuts affect high-beta tech stocks?'
                        ].map((cmd) => (
                          <button
                            key={cmd}
                            type="button"
                            onClick={() => submitAiPrompt(cmd)}
                            className="block w-full text-left text-zinc-300 hover:text-[#00ff00] hover:bg-[#111] px-2 py-1 rounded transition-colors cursor-pointer"
                          >
                            {cmd}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Messages window area */}
          <div
            ref={askScrollContainerRef}
            style={{ overflowAnchor: 'none' }}
            className="relative flex-1 min-h-0 p-3 overflow-y-auto space-y-4 bg-black/95"
          >
            {(() => {
              type QiMsgShape = {
                sender: 'user' | 'terminal';
                text: string;
                format?: 'markdown' | 'plain';
                links?: any[];
                payload?: any;
                analyst?: any;
                provider?: 'gemini' | 'local' | 'fallback';
                modelId?: string;
                dataProviders?: string[];
                grounded?: boolean;
                limitReached?: boolean;
                geminiUnavailable?: boolean;
                noModelAvailable?: boolean;
                elapsedMs?: number;
                fallbackReason?: string;
                createdAt?: string;
              };
              type DisplayEntry =
                | { type: 'standalone-terminal'; message: QiMsgShape }
                | { type: 'qa'; question: QiMsgShape; answer?: QiMsgShape; isPending?: boolean };

              const entries: DisplayEntry[] = [];
              for (let i = 0; i < messages.length; i++) {
                const curr = messages[i];
                if (curr.sender === 'user') {
                  const next = messages[i + 1];
                  if (next && next.sender === 'terminal') {
                    entries.push({ type: 'qa', question: curr, answer: next });
                    i++;
                  } else {
                    entries.push({
                      type: 'qa',
                      question: curr,
                      isPending: isAiLoading && i === messages.length - 1
                    });
                  }
                } else {
                  entries.push({ type: 'standalone-terminal', message: curr });
                }
              }

              return entries.map((entry, idx) => {
                if (entry.type === 'standalone-terminal') {
                  const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
          <MessageView
            key={idx}
            answer={{
              id: `standalone-${idx}`,
              role: 'qi',
              text: entry.message.text,
              format: entry.message.format,
              links: entry.message.links,
              payload: entry.message.payload,
              analyst: entry.message.analyst,
              overview: (entry.message as any).overview,
              provider: entry.message.provider,
              modelId: entry.message.modelId,
              dataProviders: entry.message.dataProviders,
              grounded: entry.message.grounded,
              limitReached: entry.message.limitReached,
              geminiUnavailable: entry.message.geminiUnavailable,
              noModelAvailable: entry.message.noModelAvailable,
              elapsedMs: entry.message.elapsedMs,
              fallbackReason: entry.message.fallbackReason,
              createdAt: entry.message.createdAt || '',
            }}
            onChangeChartPeriod={makeChartPeriodHandler(entry.message)}
            onOpenInGp={(sym) => (onRunTerminalCommand ?? onExecuteCommand)(`GP ${sym}`)}
            onOpenCommand={(cmd) => (onRunTerminalCommand ?? onExecuteCommand)(cmd)}
            onChangeFundamentalsPeriod={makeFundamentalsPeriodHandler(entry.message)}
            onOpenInFnd={(sym) => (onRunTerminalCommand ?? onExecuteCommand)(`FND ${sym}`)}
            onOpenInAnr={(sym) => (onRunTerminalCommand ?? onExecuteCommand)(`ANR ${sym}`)}
            onRefreshNews={async (q) => {
              try {
                const res = await fetch('/api/terminal/analyze', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ command: q, context: { currentTicker: selectedTicker } }),
                });
                if (!res.ok) return false;
                const d = await res.json();
                if (!d?.payload || d.payload.type !== 'news') return false;
                setMessages((prev) =>
                  prev.map((m) =>
                    m === entry.message
                      ? { ...m, text: d.output || m.text, links: d.links, payload: d.payload }
                      : m
                  )
                );
                return true;
              } catch {
                return false;
              }
            }}
            onRefreshMarketSession={async () => {
              try {
                const res = await fetch('/api/terminal/analyze', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ command: 'market recap', forceRefresh: true }),
                });
                if (!res.ok) return;
                const d = await res.json();
                if (!d?.payload || d.payload.kind !== 'market_session') return;
                setMessages((prev) =>
                  prev.map((m) =>
                    m === entry.message
                      ? { ...m, text: d.output || m.text, links: d.links, payload: d.payload }
                      : m
                  )
                );
              } catch {
                // ignore
              }
            }}
          />
        );
      }

      const questionMsg: QIMessage = {
        id: `q-${idx}`,
        role: 'user',
        text: entry.question.text,
        createdAt: entry.question.createdAt || '',
      };
      const answerMsg: QIMessage | undefined = entry.answer
        ? {
            id: `a-${idx}`,
            role: 'qi',
            text: entry.answer.text,
            format: entry.answer.format,
            links: entry.answer.links,
            payload: entry.answer.payload,
            analyst: entry.answer.analyst,
            overview: (entry.answer as any).overview,
            provider: entry.answer.provider,
            modelId: entry.answer.modelId,
            dataProviders: entry.answer.dataProviders,
            grounded: entry.answer.grounded,
            limitReached: entry.answer.limitReached,
            geminiUnavailable: entry.answer.geminiUnavailable,
            noModelAvailable: entry.answer.noModelAvailable,
            elapsedMs: entry.answer.elapsedMs,
            fallbackReason: entry.answer.fallbackReason,
            createdAt: entry.answer.createdAt || '',
          }
        : undefined;

      return (
        <div
          key={idx}
          ref={idx === entries.length - 1 ? lastMessageRef : undefined}
        >
          <MessageView
            question={questionMsg}
          answer={answerMsg}
          isPending={entry.isPending}
          pendingStatus={entry.isPending ? qiPendingStatus : undefined}
          traceSteps={entry.isPending ? qiTraceSteps : (entry.answer as any)?.traceSteps}
          onChangeChartPeriod={entry.answer ? makeChartPeriodHandler(entry.answer) : async () => {}}
          onOpenInGp={(sym) => (onRunTerminalCommand ?? onExecuteCommand)(`GP ${sym}`)}
          onChangeFundamentalsPeriod={entry.answer ? makeFundamentalsPeriodHandler(entry.answer) : async () => {}}
          onOpenInFnd={(sym) => (onRunTerminalCommand ?? onExecuteCommand)(`FND ${sym}`)}
          onOpenInAnr={(sym) => (onRunTerminalCommand ?? onExecuteCommand)(`ANR ${sym}`)}
          onOpenCommand={(cmd) => (onRunTerminalCommand ?? onExecuteCommand)(cmd)}
          onRefreshNews={async (q) => {
            try {
              const res = await fetch('/api/terminal/analyze', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ command: q, context: { currentTicker: selectedTicker } }),
              });
              if (!res.ok) return false;
              const d = await res.json();
              if (!d?.payload || d.payload.type !== 'news') return false;
              setMessages((prev) =>
                prev.map((m) =>
                  m === entry.answer
                    ? { ...m, text: d.output || m.text, links: d.links, payload: d.payload }
                    : m
                )
              );
              return true;
            } catch {
              return false;
            }
          }}
        />
        </div>
      );
    });
  })()}
          </div>

          {/* Dialog prompt submit form */}
          <form
            onSubmit={(e) => {
              shouldRefocusAskRef.current = true;
              handleAiSubmit(e);
            }}
            className="shrink-0 p-2 border-t border-[#333] bg-[#0c0c0c] flex items-center gap-2"
          >
            <div className="relative flex-1 flex items-center">
              <input
                ref={bwriteInputRef}
                type="text"
                value={userInput}
                onChange={(e) => {
                  lastPrefillTextRef.current = null;
                  setUserInput(e.target.value);
                }}
                placeholder={
                  starterContext.currentTicker
                    ? `Ask QUORIX AI (e.g., Describe ${starterContext.currentTicker}, Latest news on ${starterContext.currentTicker}, Explain inflation logic...)`
                    : 'Ask QUORIX AI (e.g., Explain inflation logic, summarize crude oil trends, how do Fed rate cuts affect tech stocks?)'
                }
                className={`w-full bg-black border border-[#333] focus:border-[#3498db] rounded p-2 ${'text-[13px]'} font-mono text-[#00ff00] outline-none placeholder-zinc-700 ${isAiLoading ? 'caret-transparent' : ''}`}
                readOnly={isAiLoading}
              />
              {isAiLoading && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-[9px] top-1/2 -translate-y-1/2 w-[1px] h-[14px] bg-[#00ff00] ask-caret-blink"
                />
              )}
            </div>
            <button
              type="submit"
              disabled={isAiLoading}
              className="px-4 py-2 bg-[#ff9900] text-black font-extrabold rounded text-xs select-none hover:bg-amber-500 transition-colors flex items-center gap-1.5 h-full cursor-pointer"
            >
              <Send size={12} />
              <span>SEND</span>
            </button>
          </form>
        </div>
      )}

      {/* 9.5 POLY: POLYMARKET SYSTEM SCREEN */}
      {activeScreen === 'POLY' && (
        <PolymarketScreen 
          stocks={stocks}
          selectedTicker={selectedTicker}
          onSelectTicker={onSelectTicker}
          onResetTicker={() => {
            if (onSelectTicker) {
              onSelectTicker('');
            }
          }}
          submissionSignal={
            tickerCommandSubmissionSignal?.screen === 'POLY'
              ? tickerCommandSubmissionSignal
              : null
          }
        />
      )}

      {/* 9.6 INST: INSTITUTIONAL ACTIVITY MONITOR (3SPREAD 13F) */}
      {activeScreen === 'INST' && (
        <InstitutionalActivityScreen
          onExecuteCommand={onExecuteCommand}
          selectedTicker={selectedTicker}
          stocks={stocks}
          onSelectTicker={onSelectTicker}
          initialTab={congressSubmissionSignal ? 'CONGRESS' : 'HOLDINGS'}
          initialPoliticianSearch={congressSubmissionSignal?.politician}
          congressSubmissionSignal={congressSubmissionSignal}
          onActiveTabChange={onActiveInstTabChange}
          onPoliticianSearchChange={onCongressPoliticianSearchChange}
        />
      )}

      {/* 9.65 HILO: MARKET HIGHS & LOWS */}
      {activeScreen === 'HILO' && (
        <HiloScreen onSelectTicker={onSelectTicker} />
      )}

      {/* 9.66 OPTIONS: OPTIONS CHAIN */}
      {activeScreen === 'OPTIONS' && (() => {
        const optStock = stocks[selectedTicker] ?? stocks[selectedTicker.toUpperCase()];
        return (
          <OptionsScreen
            ticker={selectedTicker}
            companyName={optStock?.name ?? null}
            exchange={optStock?.exchange ?? null}
          />
        );
      })()}

      {/* 9.7 UA: UNUSUAL ACTIVITY (ALPACA CONSOLIDATED SIP SCANNER) */}
      {activeScreen === 'UA' && (
        <UnusualActivityScreen
          selectedTicker={selectedTicker}
          stocks={stocks}
          onSelectTicker={onSelectTicker}
          filterTicker={tickerCommandSubmissionSignal?.screen === 'UA' ? tickerCommandSubmissionSignal.ticker : null}
        />
      )}

      {/* 9.8 SETT: API SETTINGS PAGE */}
      {(activeScreen === 'SETT' || activeScreen === 'SETTINGS') && (
        <div className="bg-[#050505] border border-[#333] rounded p-5 animate-fade-in font-mono text-zinc-300">
          <div className="border-b border-[#333] pb-2 mb-4 flex justify-between items-center select-none">
            <span className="text-white text-md font-bold uppercase tracking-wider">
              SYSTEM SETTINGS
            </span>
          </div>

          <div className="text-xs">
          {/* 1. TERMINAL COMMANDS (Always expanded) */}
          <div className="mb-6">
            <div className="border-b border-[#333] pb-1.5 mb-3 flex items-center justify-between gap-2">
              <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                TERMINAL COMMANDS
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => updateHiddenSidebarCommands(showAllSidebarCommands())}
                  className="min-h-8 px-2.5 py-1 rounded border border-[#3a3a3a] bg-black text-xs font-bold uppercase text-zinc-200 hover:border-[#38bdf8] hover:text-[#38bdf8] transition-colors"
                >
                  SHOW ALL
                </button>
                <button
                  type="button"
                  onClick={() => updateHiddenSidebarCommands(hideAllSidebarCommands())}
                  className="min-h-8 px-2.5 py-1 rounded border border-[#3a3a3a] bg-black text-xs font-bold uppercase text-zinc-200 hover:border-[#ff9900] hover:text-[#ff9900] transition-colors"
                >
                  HIDE ALL
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {getSidebarCommands().map((cmd) => {
                if (cmd.code === PERMANENT_VISIBLE_COMMAND_CODE) {
                  return (
                    <div
                      key={cmd.code}
                      className="min-h-8 px-2.5 py-1.5 rounded border border-[#3a3a3a] bg-[#0a0a0a] flex items-center justify-between gap-2 select-none"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="bg-black border border-[#3a3a3a] px-1.5 py-0.5 rounded text-xs text-[#ff9900] font-bold shrink-0">
                          {cmd.code}
                        </span>
                        <span className="text-xs font-bold text-zinc-200 truncate">
                          {cmd.name}
                        </span>
                      </div>
                      <span className="text-xs font-bold uppercase text-zinc-400 shrink-0">
                        ALWAYS VISIBLE
                      </span>
                    </div>
                  );
                }

                const isVisible = !hiddenSidebarCommands.includes(cmd.code);
                return (
                  <button
                    key={cmd.code}
                    type="button"
                    aria-pressed={isVisible}
                    onClick={() =>
                      updateHiddenSidebarCommands(
                        toggleCommandVisibility(hiddenSidebarCommands, cmd.code),
                      )
                    }
                    className={`min-h-8 px-2.5 py-1.5 rounded border text-left flex items-center justify-between gap-2 transition-colors ${
                      isVisible
                        ? 'bg-black/60 border-[#38bdf8] text-zinc-100 hover:bg-[#0f172a]/50'
                        : 'bg-black/30 border-[#3a3a3a] text-zinc-400 hover:border-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="bg-black border border-[#3a3a3a] px-1.5 py-0.5 rounded text-xs text-[#ff9900] font-bold shrink-0">
                        {cmd.code}
                      </span>
                      <span className="text-xs font-bold truncate">
                        {cmd.name}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                        isVisible
                          ? 'border-[#38bdf8] text-[#38bdf8] bg-[#38bdf8]/10'
                          : 'border-[#3a3a3a] text-zinc-400 bg-black'
                      }`}
                    >
                      {isVisible ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* NEWS TAPE */}
          <div className="mb-6">
            <div className="border-b border-[#333] pb-1.5 mb-3 flex items-center justify-between gap-2">
              <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                NEWS TAPE
              </span>
            </div>

            <button
              type="button"
              aria-pressed={newsTapeAutoStart}
              onClick={() => updateNewsTapeAutoStart(!newsTapeAutoStart)}
              className={`w-full min-h-8 px-3 py-2 rounded border text-left flex items-center justify-between gap-4 transition-colors ${
                newsTapeAutoStart
                  ? 'bg-black/60 border-[#38bdf8] text-zinc-100 hover:bg-[#0f172a]/50'
                  : 'bg-black/30 border-[#3a3a3a] text-zinc-400 hover:border-zinc-400 hover:text-zinc-200'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-wider text-zinc-100">
                  AUTO-START
                </div>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Start the bottom news ticker scrolling automatically when QUORIX launches.
                </p>
              </div>
              <span
                className={`text-xs font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                  newsTapeAutoStart
                    ? 'border-[#38bdf8] text-[#38bdf8] bg-[#38bdf8]/10'
                    : 'border-[#3a3a3a] text-zinc-400 bg-black'
                }`}
              >
                {newsTapeAutoStart ? 'ON' : 'OFF'}
              </span>
            </button>
          </div>

          <p className="mb-4 leading-relaxed text-zinc-300">
            Configure third-party API connectivity keys in server memory for this session. Environment-provided credentials always take precedence and cannot be overwritten from this panel.
          </p>

          <form onSubmit={handleSaveKeys} className="space-y-4">
            {/* 2. MARKET & INVESTMENT DATA */}
            <div className="border-b border-[#333] pb-2">
              <button
                type="button"
                aria-expanded={expandedSettingsSections.market}
                onClick={() => toggleSettingsSection('market')}
                className="w-full min-h-8 flex items-center justify-between text-left py-1 hover:text-white transition-colors"
              >
                <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                  MARKET &amp; INVESTMENT DATA
                </span>
                <span className="text-xs font-bold text-zinc-300 uppercase">
                  {expandedSettingsSections.market ? '[-]' : '[+]'}
                </span>
              </button>
              <div className={expandedSettingsSections.market ? 'pt-3' : 'hidden'}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* ALPACA API */}
                <div className="bg-black/40 border border-[#3a3a3a] p-3 rounded hover:border-zinc-800 transition-all">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[#3498db] font-bold uppercase text-xs">ALPACA API</label>
                    {alpacaConfigured && (
                      <span className="text-xs font-bold uppercase text-emerald-400" title="Managed by server environment variables (takes precedence over runtime settings)">
                        ENV MANAGED
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-300 block mb-2 leading-snug">Used for retrieving market data, stock quotes, trade activity, and market scanner data.</span>
                  <div className="space-y-2">
                    <div>
                      <label className="text-xs text-zinc-400 font-mono uppercase block mb-1">ALPACA_API_KEY</label>
                      <input
                        type="password"
                        value={alpacaConfigured ? '••••••••••••••••••••••••' : ''}
                        readOnly
                        title="Configured via ALPACA_API_KEY environment variable"
                        placeholder="Not configured"
                        className="w-full bg-black border border-[#333] rounded p-2 text-xs font-mono text-[#00ff00] outline-none opacity-75 cursor-not-allowed"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-zinc-400 font-mono uppercase block mb-1">ALPACA_API_SECRET</label>
                      <input
                        type="password"
                        value={alpacaConfigured ? '••••••••••••••••••••••••' : ''}
                        readOnly
                        title="Configured via ALPACA_API_SECRET environment variable"
                        placeholder="Not configured"
                        className="w-full bg-black border border-[#333] rounded p-2 text-xs font-mono text-[#00ff00] outline-none opacity-75 cursor-not-allowed"
                      />
                    </div>
                  </div>
                </div>

                {/* Alpha Vantage */}
                <div className="bg-black/40 border border-[#3a3a3a] p-3 rounded hover:border-zinc-800 transition-all">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[#3498db] font-bold uppercase text-xs">ALPHA VANTAGE API KEY</label>
                    {credentialMeta.ALPHA_VANTAGE_API_KEY.source === 'environment' && (
                      <span className="text-xs font-bold uppercase text-emerald-400" title="Managed by server environment variable (takes precedence over runtime settings)">
                        ENV MANAGED
                      </span>
                    )}
                    {credentialMeta.ALPHA_VANTAGE_API_KEY.source === 'runtime' && (
                      <span className="text-xs font-bold uppercase text-zinc-300" title="Stored in server memory for the active session">
                        RUNTIME
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-300 block mb-2 leading-snug">Used for accurate real-time stock quote lookups and volume tracking.</span>
                  <input
                    type="password"
                    value={alphaVantageKey}
                    onChange={(e) => setAlphaVantageKey(e.target.value)}
                    readOnly={credentialMeta.ALPHA_VANTAGE_API_KEY.source === 'environment'}
                    title={credentialMeta.ALPHA_VANTAGE_API_KEY.source === 'environment' ? 'Configured via ALPHA_VANTAGE_API_KEY environment variable' : undefined}
                    placeholder="Enter Alpha Vantage API Key"
                    className={`w-full bg-black border border-[#333] rounded p-2 text-xs font-mono text-[#00ff00] outline-none focus:border-[#3498db] ${credentialMeta.ALPHA_VANTAGE_API_KEY.source === 'environment' ? 'opacity-75 cursor-not-allowed' : ''}`}
                  />
                </div>

                {/* 3SPREAD API */}
                <div className="bg-black/40 border border-[#3a3a3a] p-3 rounded hover:border-zinc-800 transition-all">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[#3498db] font-bold uppercase text-xs">3SPREAD API KEY</label>
                    {credentialMeta['3SPREAD_API_KEY'].source === 'environment' && (
                      <span className="text-xs font-bold uppercase text-emerald-400" title="Managed by server environment variable (takes precedence over runtime settings)">
                        ENV MANAGED
                      </span>
                    )}
                    {credentialMeta['3SPREAD_API_KEY'].source === 'runtime' && (
                      <span className="text-xs font-bold uppercase text-zinc-300" title="Stored in server memory for the active session">
                        RUNTIME
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-300 block mb-2 leading-snug">Used for retrieving institutional ownership data, institutional manager activity, and 13F filing information.</span>
                  <input
                    type="password"
                    value={threeSpreadKey}
                    onChange={(e) => setThreeSpreadKey(e.target.value)}
                    readOnly={credentialMeta['3SPREAD_API_KEY'].source === 'environment'}
                    title={credentialMeta['3SPREAD_API_KEY'].source === 'environment' ? 'Configured via 3SPREAD_API_KEY / THREESPREAD_API_KEY environment variable' : undefined}
                    placeholder="Enter 3SPREAD API Key"
                    className={`w-full bg-black border border-[#333] rounded p-2 text-xs font-mono text-[#00ff00] outline-none focus:border-[#3498db] ${credentialMeta['3SPREAD_API_KEY'].source === 'environment' ? 'opacity-75 cursor-not-allowed' : ''}`}
                  />
                </div>
              </div>
              {renderApiFormActions()}
            </div>
            </div>

            {/* 3. NEWS & BUSINESS DATA */}
            <div className="border-b border-[#333] pb-2">
              <button
                type="button"
                aria-expanded={expandedSettingsSections.news}
                onClick={() => toggleSettingsSection('news')}
                className="w-full min-h-8 flex items-center justify-between text-left py-1 hover:text-white transition-colors"
              >
                <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                  NEWS &amp; BUSINESS DATA
                </span>
                <span className="text-xs font-bold text-zinc-300 uppercase">
                  {expandedSettingsSections.news ? '[-]' : '[+]'}
                </span>
              </button>
              <div className={expandedSettingsSections.news ? 'pt-3' : 'hidden'}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* News API */}
                <div className="bg-black/40 border border-[#3a3a3a] p-3 rounded hover:border-zinc-800 transition-all">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[#3498db] font-bold uppercase text-xs">NEWS API KEY</label>
                    {credentialMeta.NEWS_API_KEY.source === 'environment' && (
                      <span className="text-xs font-bold uppercase text-emerald-400" title="Managed by server environment variable (takes precedence over runtime settings)">
                        ENV MANAGED
                      </span>
                    )}
                    {credentialMeta.NEWS_API_KEY.source === 'runtime' && (
                      <span className="text-xs font-bold uppercase text-zinc-300" title="Stored in server memory for the active session">
                        RUNTIME
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-300 block mb-2 leading-snug">Used for retrieving global corporate news headlines and media tickers.</span>
                  <input
                    type="password"
                    value={newsApiKey}
                    onChange={(e) => setNewsApiKey(e.target.value)}
                    readOnly={credentialMeta.NEWS_API_KEY.source === 'environment'}
                    title={credentialMeta.NEWS_API_KEY.source === 'environment' ? 'Configured via NEWS_API_KEY environment variable' : undefined}
                    placeholder="Enter News API Key"
                    className={`w-full bg-black border border-[#333] rounded p-2 text-xs font-mono text-[#00ff00] outline-none focus:border-[#3498db] ${credentialMeta.NEWS_API_KEY.source === 'environment' ? 'opacity-75 cursor-not-allowed' : ''}`}
                  />
                </div>

                {/* Newsdata.io */}
                <div className="bg-black/40 border border-[#3a3a3a] p-3 rounded hover:border-zinc-800 transition-all">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[#3498db] font-bold uppercase text-xs">NEWSDATA.IO API KEY</label>
                    {credentialMeta.NEWSDATA_API_KEY.source === 'environment' && (
                      <span className="text-xs font-bold uppercase text-emerald-400" title="Managed by server environment variable (takes precedence over runtime settings)">
                        ENV MANAGED
                      </span>
                    )}
                    {credentialMeta.NEWSDATA_API_KEY.source === 'runtime' && (
                      <span className="text-xs font-bold uppercase text-zinc-300" title="Stored in server memory for the active session">
                        RUNTIME
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-300 block mb-2 leading-snug">Used for real-time market event feeds and business data syndication.</span>
                  <input
                    type="password"
                    value={newsdataKey}
                    onChange={(e) => setNewsdataKey(e.target.value)}
                    readOnly={credentialMeta.NEWSDATA_API_KEY.source === 'environment'}
                    title={credentialMeta.NEWSDATA_API_KEY.source === 'environment' ? 'Configured via NEWSDATA_API_KEY environment variable' : undefined}
                    placeholder="Enter Newsdata.io API Key"
                    className={`w-full bg-black border border-[#333] rounded p-2 text-xs font-mono text-[#00ff00] outline-none focus:border-[#3498db] ${credentialMeta.NEWSDATA_API_KEY.source === 'environment' ? 'opacity-75 cursor-not-allowed' : ''}`}
                  />
                </div>
              </div>
              {renderApiFormActions()}
            </div>
            </div>

            {/* 4. ECONOMIC DATA */}
            <div className="border-b border-[#333] pb-2">
              <button
                type="button"
                aria-expanded={expandedSettingsSections.economic}
                onClick={() => toggleSettingsSection('economic')}
                className="w-full min-h-8 flex items-center justify-between text-left py-1 hover:text-white transition-colors"
              >
                <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                  ECONOMIC DATA
                </span>
                <span className="text-xs font-bold text-zinc-300 uppercase">
                  {expandedSettingsSections.economic ? '[-]' : '[+]'}
                </span>
              </button>
              <div className={expandedSettingsSections.economic ? 'pt-3' : 'hidden'}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* FRED API */}
                <div className="bg-black/40 border border-[#3a3a3a] p-3 rounded hover:border-zinc-800 transition-all">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[#3498db] font-bold uppercase text-xs">FRED API KEY (ST. LOUIS FED)</label>
                    {credentialMeta.FRED_API_KEY.source === 'environment' && (
                      <span className="text-xs font-bold uppercase text-emerald-400" title="Managed by server environment variable (takes precedence over runtime settings)">
                        ENV MANAGED
                      </span>
                    )}
                    {credentialMeta.FRED_API_KEY.source === 'runtime' && (
                      <span className="text-xs font-bold uppercase text-zinc-300" title="Stored in server memory for the active session">
                        RUNTIME
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-300 block mb-2 leading-snug">Used for live US Treasury yields, global macroeconomic indicators, economic release calendar, and H.10 FX rates.</span>
                  <input
                    type="password"
                    value={fredKey}
                    onChange={(e) => setFredKey(e.target.value)}
                    readOnly={credentialMeta.FRED_API_KEY.source === 'environment'}
                    title={credentialMeta.FRED_API_KEY.source === 'environment' ? 'Configured via FRED_API_KEY environment variable' : undefined}
                    placeholder="Enter FRED API Key"
                    className={`w-full bg-black border border-[#333] rounded p-2 text-xs font-mono text-[#00ff00] outline-none focus:border-[#3498db] ${credentialMeta.FRED_API_KEY.source === 'environment' ? 'opacity-75 cursor-not-allowed' : ''}`}
                  />
                </div>
              </div>
              {renderApiFormActions()}
            </div>
            </div>
          </form>

          {/* 5. DIAGNOSTIC & TEST PIPELINES */}
          <div className="mt-4">
            <button
              type="button"
              aria-expanded={expandedSettingsSections.diagnostics}
              onClick={() => toggleSettingsSection('diagnostics')}
              className="w-full min-h-8 flex items-center justify-between text-left py-1 hover:text-white transition-colors"
            >
              <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider">
                DIAGNOSTIC &amp; TEST PIPELINES
              </span>
              <span className="text-xs font-bold text-zinc-300 uppercase">
                {expandedSettingsSections.diagnostics ? '[-]' : '[+]'}
              </span>
            </button>
            <div className={expandedSettingsSections.diagnostics ? 'pt-2.5 space-y-4 flex-1 min-h-0 overflow-y-auto pr-1' : 'hidden'}>
              {(['STOCK MARKET DATA', 'NEWS & BUSINESS DATA', 'INSTITUTIONAL DATA', 'ECONOMIC DATA'] as const).map((categoryName) => {
                const categoryPipelines = DIAGNOSTIC_PIPELINES.filter((p) => p.category === categoryName);
                if (categoryPipelines.length === 0) return null;

                const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
                  <div key={categoryName} className="space-y-2">
                    <span className="text-zinc-400 text-xs font-bold uppercase tracking-wider block border-b border-[#222] pb-1">
                      {categoryName}
                    </span>
                    <div className="space-y-2.5">
                      {categoryPipelines.map((pipeline) => {
                        const diag = diagnostics[pipeline.id];
                        const isTesting = diag.status === 'TESTING';
                        const statusClass =
                          diag.status === 'CONNECTED'
                            ? 'text-[#00ff00] border-emerald-900/60 bg-emerald-950/30'
                            : diag.status === 'FAILED'
                            ? 'text-[#ff4444] border-red-900/60 bg-red-950/30'
                            : diag.status === 'TESTING'
                            ? 'text-[#ff9900] border-[#ff9900]/40 bg-[#ff9900]/10'
                            : 'text-zinc-300 border-zinc-800 bg-zinc-950';

                        const hpColGroup = (
          <colgroup>
            <col className="w-[100px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
          </colgroup>
        );
        const hpDiffPaddingClass = 'pl-3 pr-6';

        return (
                          <div key={pipeline.id} className="bg-black p-3.5 border border-[#3a3a3a] rounded">
                            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[#ff9900] font-bold text-xs uppercase">
                                    {pipeline.label}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-xs font-bold uppercase tracking-wider leading-none ${statusClass}`}
                                  >
                                    {diag.status}
                                  </span>
                                </div>
                                <span className="text-xs text-zinc-300 block leading-snug mt-0.5">
                                  {pipeline.description}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => runDiagnosticTest(pipeline.id)}
                                disabled={isTesting}
                                className="w-full md:w-auto shrink-0 bg-[#111] hover:bg-[#222] active:bg-[#333] border border-[#333] hover:border-zinc-500 text-zinc-300 hover:text-white font-extrabold py-2 px-3 rounded uppercase text-xs text-center transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                {isTesting ? (
                                  <>
                                    <RefreshCw size={11} className="animate-spin text-[#ff9900]" />
                                    <span>TESTING...</span>
                                  </>
                                ) : (
                                  <span>TEST CONNECTION</span>
                                )}
                              </button>
                            </div>

                            {(diag.status === 'CONNECTED' || diag.status === 'FAILED') && diag.message && (
                              <div
                                className={`mt-2.5 px-3 py-2 border text-xs rounded leading-relaxed break-words font-mono flex flex-wrap items-start justify-between gap-2 ${
                                  diag.status === 'CONNECTED'
                                    ? 'bg-emerald-950/20 text-[#00ff00] border-emerald-900/40'
                                    : 'bg-red-950/20 text-[#ff4444] border-red-900/40'
                                }`}
                              >
                                <span>
                                  <span className="font-bold">{diag.status}:</span> {diag.message}
                                </span>
                                {typeof diag.latencyMs === 'number' && (
                                  <span className="text-zinc-300 tabular-nums shrink-0">{diag.latencyMs}ms</span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 6. SYSTEM ARCHITECTURE & DATA ROUTING */}
          <div className="mt-5 bg-[#050505] border border-[#333] p-3 rounded text-xs text-zinc-300/90 leading-relaxed select-none">
            <span className="text-[#ff9900] text-xs font-bold uppercase tracking-wider block mb-1">
              SYSTEM ARCHITECTURE &amp; DATA ROUTING
            </span>
            Quorix routes external market data, economic indicators, foreign exchange rates, news, and AI requests through server-side API endpoints. This architecture centralizes external service integrations and helps protect API credentials from exposure in the browser.
          </div>
          </div>
        </div>
      )}

      {/* 10. HELP: INSTRUCTIONS DIRECTORY */}
      {activeScreen === 'HELP' && (
        <div className="bg-[#050505] border border-[#333] rounded p-4 animate-fade-in font-mono text-zinc-300">
          <div className="border-b border-[#333] pb-2 mb-4 flex justify-between items-center select-none">
            <span className="text-white text-md font-bold uppercase tracking-wider">
              Reference &amp; User Manual
            </span>
            <span className="text-xs text-zinc-300 font-mono">v1.0</span>
          </div>

          <div className="text-xs">
          <p className="mb-4 leading-relaxed text-zinc-300">
            Welcome to the QUORIX Reference &amp; User Manual. This section provides guidance on navigating the terminal, understanding its features, working with market data and research tools, and configuring system settings. Use these resources to learn how each workspace functions, understand available capabilities, and get the most out of the QUORIX financial terminal.
          </p>

          <h3 className="text-[#ff9900] text-xs font-bold uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2 select-none">Command Execution syntax</h3>
          <div className="space-y-2 mb-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 py-1 border-b border-[#3a3a3a]/35">
              <span className="text-[#3498db] font-bold">TICKER_SYMBOL &lt;EQUITY&gt; SCREEN</span>
              <span className="text-zinc-200">GP, HP, DES, ANR, INST, NEWS</span>
              <span className="text-zinc-300">e.g. typing "NVDA DES" or "AAPL INST" inside the input bar.</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 py-1 border-b border-[#3a3a3a]/35">
              <span className="text-[#3498db] font-bold">DIRECTORY_CODES</span>
              <span className="text-zinc-200">CORR, PRM, INST, CRNC, ECO, POLY, ASK, HELP</span>
              <span className="text-zinc-300">Instant directory modules access directly.</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 py-1">
              <span className="text-[#3498db] font-bold">CONVERSATIONAL_PROMPTING</span>
              <span className="text-zinc-200">ASK AI Helper</span>
              <span className="text-zinc-300">Ask any custom finance questions in standard natural English!</span>
            </div>
          </div>

          <h3 className="text-[#ff9900] text-xs font-bold uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2 select-none">
            Terminal Commands Reference
          </h3>
          <p className="text-zinc-300 mb-3">
            Type any command into the top <span className="text-[#ff9900] font-bold">&gt;</span> prompt and press{' '}
            <span className="text-zinc-200 font-bold">Enter</span> or click{' '}
            <span className="text-zinc-200 font-bold">EXEC</span>:
          </p>

          <div className="overflow-x-auto border border-[#3a3a3a] rounded mb-3 bg-black">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#0c0c0c] border-b border-[#333] text-xs uppercase tracking-wider text-zinc-300 select-none">
                  <th className="py-2 px-3 font-bold">Command</th>
                  <th className="py-2 px-3 font-bold">Module</th>
                  <th className="py-2 px-3 font-bold">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a1a1a]">
                {[
                  {
                    command: 'ASK',
                    module: 'Ask QUORIX',
                    description: 'AI financial & macro analyst with Search Grounding',
                  },
                  {
                    command: 'NEWS',
                    module: 'News Hub',
                    description: 'Live multi-source financial news feed. Filter headlines by ticker by entering a symbol after NEWS (e.g. NEWS NVDA)',
                  },
                  {
                    command: 'QTV',
                    module: 'QUORIX TV',
                    description: 'Opens QUORIX TV, displaying financial news videos. Filter videos by company by entering an optional ticker (e.g. QTV AAPL, QTV TSLA, or QTVAAPL).',
                  },
                  {
                    command: 'GP',
                    module: 'Graph Price',
                    description: 'Interactive OHLCV candlestick/line/area + Volume & RSI charts',
                  },
                  {
                    command: 'CORR',
                    module: 'Correlation Analyzer',
                    description: 'Security correlation & portfolio analysis',
                  },
                  {
                    command: 'PRM',
                    module: 'Portfolio Risk Monitor',
                    description: 'Personal portfolio exposure, concentration, volatility, correlation & downside stress testing',
                  },
                  {
                    command: 'HP',
                    module: 'Historical Pricing',
                    description: 'Tabular OHLCV historical price archive',
                  },
                  {
                    command: 'DES',
                    module: 'Security Analytics',
                    description: 'Core company overview, valuation metrics & bio',
                  },
                  {
                    command: 'FND',
                    module: 'Fundamentals',
                    description: 'Direct access to DES Financial Health, Margins, Cash Flow & Balance Sheet',
                  },
                  {
                    command: 'ANR',
                    module: 'Analyst Recs',
                    description: 'Street consensus estimates & rating breakdown',
                  },
                  {
                    command: 'UA',
                    module: 'Unusual Activity',
                    description: 'Market scanner for price momentum, unusual volume, trade velocity & 52-week extremes',
                  },
                  {
                    command: 'INST',
                    module: 'Institutional Activity',
                    description: 'Form 13F ownership analytics, accumulation screening & Congressional Trading feed',
                  },
                  {
                    command: 'CRNC',
                    module: 'Currencies (FX)',
                    description: 'Live foreign exchange rates via FRED',
                  },
                  {
                    command: 'ECO',
                    module: 'Economic Indicator',
                    description: 'Macroeconomic dashboard & release calendar via FRED',
                  },
                  {
                    command: 'POLY',
                    module: 'Polymarket Screener',
                    description: 'Real-time prediction market odds & spreads',
                  },
                  {
                    command: 'INST',
                    module: 'Institutional Activity Monitor',
                    description: 'Institutional holdings, 13F position changes, accumulation screening & investor profiles',
                  },
                  {
                    command: 'CON',
                    module: 'Congressional Trading',
                    description: 'Opens Institutional Activity Monitor (CONGRESS tab) filtered by politician name (e.g. CON PELOSI)',
                  },
                  {
                    command: 'SCR',
                    module: 'Stock Screener',
                    description: 'Quality Growth stock screener rankings, factor percentiles, and market capitalization filter',
                  },
                  {
                    command: 'SETT',
                    module: 'System Settings',
                    description: 'Configure API keys at runtime',
                  },
                  {
                    command: 'HELP',
                    module: 'User Manuals',
                    description: 'Command syntax & shortcut guide',
                  },
                ].map((row) => (
                  <tr key={row.command} className="hover:bg-[#0b0b0b] transition-colors">
                    <td className="py-2 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onExecuteCommand(row.command)}
                        className="text-[#3498db] hover:text-[#ff9900] font-bold cursor-pointer transition-colors"
                      >
                        {row.command}
                      </button>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap text-zinc-200 font-semibold">
                      {row.module}
                    </td>
                    <td className="py-2 px-3 text-zinc-300">{row.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-zinc-300 leading-relaxed">
            <span className="text-zinc-200 font-bold">Chained Commands:</span> Enter a screen command followed by a ticker symbol, e.g.{' '}
            <button
              type="button"
              onClick={() => onExecuteCommand('GP NVDA')}
              className="text-[#3498db] hover:text-[#ff9900] font-bold cursor-pointer transition-colors"
            >
              GP NVDA
            </button>
            ,{' '}
            <button
              type="button"
              onClick={() => onExecuteCommand('DES TSLA')}
              className="text-[#3498db] hover:text-[#ff9900] font-bold cursor-pointer transition-colors"
            >
              DES TSLA
            </button>
            ,{' '}
            <button
              type="button"
              onClick={() => onExecuteCommand('HP BTC')}
              className="text-[#3498db] hover:text-[#ff9900] font-bold cursor-pointer transition-colors"
            >
              HP BTC
            </button>
            , or type a ticker symbol (
            <button
              type="button"
              onClick={() => onExecuteCommand('AAPL')}
              className="text-[#3498db] hover:text-[#ff9900] font-bold cursor-pointer transition-colors"
            >
              AAPL
            </button>
            ) to switch the active security.
          </p>

          <div className="pt-4 mt-6 border-t border-[#3a3a3a]">
            <h3 className="text-[#ff9900] text-xs font-bold uppercase tracking-wider mb-2 select-none">LEGAL</h3>
            <div className="flex items-center gap-4 text-xs font-mono">
              <a
                href="https://github.com/webpmp/QUORIX/blob/main/docs/TERMS_OF_USE.md"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#3498db] hover:text-[#ff9900] font-bold transition-colors"
              >
                TERMS OF USE
              </a>
              <span className="text-[#3a3a3a]">|</span>
              <a
                href="https://github.com/webpmp/QUORIX/blob/main/docs/PRIVACY_POLICY.md"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#3498db] hover:text-[#ff9900] font-bold transition-colors"
              >
                PRIVACY POLICY
              </a>
            </div>
          </div>
          </div>
        </div>
      )}

      {/* 11. SCR: STOCK SCREENER */}
      {activeScreen === 'SCR' && (
        <StockScreenerScreen
          trackedTickers={trackedTickers}
          onToggleTrackTicker={onToggleTrackTicker}
          onNavigateDes={(sym) => {
            onSelectTicker?.(sym);
            onActiveDesTabChange?.('OVERVIEW');
            onSelectScreen ? onSelectScreen('DES') : onExecuteCommand(`DES ${sym}`);
          }}
          onNavigateFnd={(sym) => {
            onSelectTicker?.(sym);
            onActiveDesTabChange?.('FUNDAMENTALS');
            onSelectScreen ? onSelectScreen('DES') : onExecuteCommand(`FND ${sym}`);
          }}
          onNavigateGp={(sym) => {
            onSelectTicker?.(sym);
            onSelectScreen ? onSelectScreen('GP') : onExecuteCommand(`GP ${sym}`);
          }}
        />
      )}
      {selectedTvVideo &&
        (effectiveFloatingQtvActive || (activeScreen === 'NEWS' && newsHubTab === 'TV')) && (() => {
        const isFloatingQtv = effectiveFloatingQtvActive;
        const isFilteredMode = activeNewsHubFilterTickers.length > 0;
        return (
          <div
            ref={tvHeroOverlayRef}
            role={isFloatingQtv ? 'region' : undefined}
            aria-label={isFloatingQtv ? 'Floating QUORIX TV player' : undefined}
            style={
              !isFloatingQtv && tvHeroSlotRect
                ? {
                    top: tvHeroSlotRect.top,
                    left: tvHeroSlotRect.left,
                    width: tvHeroSlotRect.width,
                    ...(tvRevealDone
                      ? {}
                      : {
                          height: playingTvVideoId
                            ? Math.round((tvHeroSlotRect.width * 9) / 16)
                            : (heroHeight ?? undefined),
                        }),
                  }
                : !isFloatingQtv
                  ? { visibility: 'hidden', pointerEvents: 'none' }
                  : undefined
            }
            className={
              isFloatingQtv
                ? 'fixed bottom-5 right-5 z-50 w-[min(400px,calc(100vw-40px))] bg-[#050505] border border-[#262626] rounded shadow-2xl overflow-hidden'
                : tvRevealDone
                  ? 'fixed z-30 border border-[#262626] rounded overflow-hidden'
                  : 'fixed z-30 border border-[#262626] rounded overflow-hidden transition-[height] duration-[1200ms] ease-in-out'
            }
          >
            <QuorixTvHeroPlayer
              key={selectedTvVideo.videoId}
              video={selectedTvVideo}
              playIntro={playIntroOnSelect}
              introHeight={heroHeight}
              floating={isFloatingQtv}
              onAssetPanelVisibilityChange={setIsTvAssetSidebarVisible}
              initialTimeSeconds={
                tvPlaybackState?.videoId === selectedTvVideo.videoId
                  ? tvPlaybackState.timeSeconds
                  : undefined
              }
              initialPlaying={
                tvPlaybackState?.videoId === selectedTvVideo.videoId
                  ? tvPlaybackState.isPlaying
                  : true
              }
              onPlaybackStateChange={(videoId, timeSeconds, isPlaying) => {
                const next = { videoId, timeSeconds, isPlaying };
                setTvPlaybackState(next);
                try {
                  sessionStorage.setItem(
                    'quorix_tv_playback_state',
                    JSON.stringify({ video: selectedTvVideo, timeSeconds, isPlaying })
                  );
                } catch {
                  // ignore storage errors
                }
              }}
              onNavigateGp={(sym) => {
                setPlayIntroOnSelect(false);
                setFloatingQtvActive(true);
                onSelectTicker?.(sym);
                onSelectScreen ? onSelectScreen('GP') : onExecuteCommand(`GP ${sym}`);
              }}
              onVideoPlaying={(videoId) => {
                if (selectedTvVideo?.videoId === videoId) {
                  setPlayingTvVideoId(videoId);
                  markTvVideoSeen(videoId);
                }
              }}
              onVideoWatched={markTvVideoWatched}
              onVideoProgress={handleTvVideoProgress}
              onVideoEnded={() => advanceToNextTvVideo(false)}
              onVideoError={() => advanceToNextTvVideo(true)}
            />
            {isFloatingQtv && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#070707] border-t border-[#262626]">
                <button
                  type="button"
                  onClick={() => {
                    setFloatingQtvActive(false);
                    setPlayIntroOnSelect(false);
                    setNewsHubTab('TV');
                    onSelectScreen ? onSelectScreen('QTV') : onExecuteCommand('QTV');
                  }}
                  className="text-xs font-mono font-bold uppercase tracking-wider text-[#38bdf8] hover:text-[#7dd3fc] transition-colors cursor-pointer"
                >
                  BACK TO QTV
                </button>
                <button
                  type="button"
                  onClick={() => setFloatingQtvActive(false)}
                  aria-label="Close floating player"
                  title="Close"
                  className="p-0.5 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
