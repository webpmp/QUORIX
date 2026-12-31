import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import TerminalDropdown from './TerminalDropdown';
import { RefreshTimestamp } from './RefreshTimestamp';
import { Skeleton } from './Skeleton';
import {
  RefreshCw,
  Search,
  Activity,
  TrendingUp,
  BarChart2,
  Zap,
  ArrowUpRight,
  ArrowDownRight,
  ShieldCheck,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Layers,
  Info,
} from 'lucide-react';
import type { StockData } from '../types';
import StickyScreenHeader from './StickyScreenHeader';
import CompanyLogo from './CompanyLogo';
import { TerminalTooltip } from './TerminalTooltip';
import UnusualOptionsTab from './UnusualOptionsTab';

export interface ScannerCandidate {
  symbol: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number | null;
  volumeScope: 'CONSOLIDATED_SIP' | 'IEX_ONLY' | 'NONE';
  isConsolidatedVolume: boolean;
  relativeVolume: number | null;
  avgVolumeBaseline: number | null;
  tradeCount: number | null;
  signal: string;
  category: 'PRICE_MOMENTUM' | 'UNUSUAL_VOLUME' | 'TRADE_ACTIVITY' | 'NEW_HIGHS_LOWS';
  high52w?: number | null;
  low52w?: number | null;
  intradayHigh?: number | null;
  intradayLow?: number | null;
  highLowType?: '52W_HIGH' | '52W_LOW' | 'INTRADAY_HIGH' | 'INTRADAY_LOW' | 'NEAR_52W_HIGH' | 'NEAR_52W_LOW';
  feed: 'sip' | 'iex';
  lastUpdated: string;
  instrumentType: string;
}

export interface UnusualActivityScannerResponse {
  success: boolean;
  timestamp: string;
  marketSession: {
    isMarketOpen: boolean;
    session: 'CORE' | 'PRE' | 'POST' | 'CLOSED';
    description: string;
  };
  summary: {
    priceMomentumCount: number;
    unusualVolumeCount: number;
    tradeActivityCount: number;
    newHighsLowsCount: number;
    totalCandidates: number;
  };
  signals: {
    priceMomentum: ScannerCandidate[];
    unusualVolume: ScannerCandidate[];
    tradeActivity: ScannerCandidate[];
    newHighsLows: ScannerCandidate[];
  };
  metadata: {
    provider: string;
    feedNotice: string;
    dataIntegrity: {
      priceFeed: 'CONSOLIDATED_SIP';
      moversVolumeAvailable: false;
      mostActivesVolumeScope: 'CONSOLIDATED_SIP';
      tradeCountIsVolume: false;
      relativeVolumeBaselineDays: number;
    };
  };
  error?: string;
}

interface UnusualActivityScreenProps {
  selectedTicker: string;
  stocks: Record<string, StockData>;
  onSelectTicker?: (ticker: string) => void;
  filterTicker?: string | null;
}

type SignalTab = 'PRICE_MOMENTUM' | 'UNUSUAL_VOLUME' | 'TRADE_ACTIVITY' | 'NEW_HIGHS_LOWS';

interface SignalIndicatorProps {
  category: SignalTab;
  signal: string;
}

/**
 * Visual signal indicator component.
 * Renders compact, recognizable geometric glyphs/patterns according to signal category and intensity.
 * Contains no text labels to maintain a clean terminal presentation.
 */
function VisualSignalIndicator({ category, signal }: SignalIndicatorProps) {
  const sig = signal.toUpperCase();

  if (category === 'PRICE_MOMENTUM') {
    const isExtreme = sig.includes('EXTREME');
    const isUp = sig.includes('GAINER') || sig.includes('BREAKOUT') || (!sig.includes('DECLINE') && !sig.includes('BREAKDOWN'));

    if (isUp) {
      if (isExtreme) {
        // Double upward chevrons (extreme breakout) - vibrant sky/amber
        return (
          <div className="inline-flex items-center justify-end" title={signal} aria-label={signal}>
            <span className="flex flex-col items-center justify-center text-amber-400">
              <svg className="w-4 h-4 -mb-2" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="4 10 8 6 12 10" />
              </svg>
              <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="4 10 8 6 12 10" />
              </svg>
            </span>
          </div>
        );
      }
      // Single upward chevron (surge gainer) - emerald
      return (
        <div className="inline-flex items-center justify-end" title={signal} aria-label={signal}>
          <span className="flex items-center justify-center text-emerald-400">
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="4 10 8 6 12 10" />
            </svg>
          </span>
        </div>
      );
    } else {
      if (isExtreme) {
        // Double downward chevrons (extreme breakdown) - rose / intense
        return (
          <div className="inline-flex items-center justify-end" title={signal} aria-label={signal}>
            <span className="flex flex-col items-center justify-center text-rose-400">
              <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="4 6 8 10 12 6" />
              </svg>
              <svg className="w-4 h-4 -mt-2" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="4 6 8 10 12 6" />
              </svg>
            </span>
          </div>
        );
      }
      // Single downward chevron (sharp decline) - rose
      return (
        <div className="inline-flex items-center justify-end" title={signal} aria-label={signal}>
          <span className="flex items-center justify-center text-rose-400">
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="4 6 8 10 12 6" />
            </svg>
          </span>
        </div>
      );
    }
  }

  if (category === 'UNUSUAL_VOLUME') {
    // 4 vertical bars indicating relative volume tiers
    // Super-spike: 4 filled amber bars
    // Unusual high: 3 filled sky (#38bdf8) bars
    // Elevated: 2 filled zinc-300 bars
    // Moderate: 1 filled zinc-500 bar
    let level = 2;
    let colorClass = 'bg-zinc-300';
    if (sig.includes('SUPER-SPIKE') || sig.includes('>3X')) {
      level = 4;
      colorClass = 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.6)]';
    } else if (sig.includes('UNUSUAL HIGH') || sig.includes('>1.5X')) {
      level = 3;
      colorClass = 'bg-[#38bdf8] shadow-[0_0_6px_rgba(56,189,248,0.5)]';
    } else if (sig.includes('MODERATE') || sig.includes('<0.8X')) {
      level = 1;
      colorClass = 'bg-zinc-400';
    }

    return (
      <div className="inline-flex items-end justify-end gap-1 h-3.5" title={signal} aria-label={signal}>
        <div className={`w-1 rounded-xs transition-colors ${level >= 1 ? colorClass : 'bg-zinc-800'}`} style={{ height: '35%' }} />
        <div className={`w-1 rounded-xs transition-colors ${level >= 2 ? colorClass : 'bg-zinc-800'}`} style={{ height: '55%' }} />
        <div className={`w-1 rounded-xs transition-colors ${level >= 3 ? colorClass : 'bg-zinc-800'}`} style={{ height: '78%' }} />
        <div className={`w-1 rounded-xs transition-colors ${level >= 4 ? colorClass : 'bg-zinc-800'}`} style={{ height: '100%' }} />
      </div>
    );
  }

  if (category === 'TRADE_ACTIVITY') {
    // Horizontal velocity glyph / tiered dashes or arrows
    // Hyper-trade (>1M trades): 3 rightward chevrons in purple/sky with glow
    // Heavy order flow (>250K trades): 2 rightward chevrons in purple
    // Intense order flow: 1 rightward chevron in zinc-300
    let count = 1;
    let colorClass = 'text-zinc-300';
    if (sig.includes('HYPER') || sig.includes('>1M')) {
      count = 3;
      colorClass = 'text-purple-300 filter drop-shadow-[0_0_4px_rgba(192,132,252,0.7)]';
    } else if (sig.includes('HEAVY') || sig.includes('>250K')) {
      count = 2;
      colorClass = 'text-purple-400';
    }

    return (
      <div className={`inline-flex items-center justify-end -space-x-1.5 ${colorClass}`} title={signal} aria-label={signal}>
        {Array.from({ length: count }).map((_, i) => (
          <svg key={i} className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 3 11 8 6 13" />
          </svg>
        ))}
      </div>
    );
  }

  if (category === 'NEW_HIGHS_LOWS') {
    // 52-Week High Breakout vs 52-Week Low Breakdown
    const isHigh = sig.includes('HIGH');

    if (isHigh) {
      // Upward milestone target glyph: horizontal cap bar with upward arrow (emerald)
      return (
        <div className="inline-flex items-center justify-end" title={signal} aria-label={signal}>
          <span className="flex items-center justify-center text-emerald-400">
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="3" y1="3" x2="13" y2="3" strokeWidth="2.5" />
              <polyline points="4 9 8 5 12 9" strokeWidth="2" />
              <line x1="8" y1="5" x2="8" y2="13" strokeWidth="2" />
            </svg>
          </span>
        </div>
      );
    } else {
      // Downward floor breakdown glyph: horizontal floor bar with downward arrow (rose)
      return (
        <div className="inline-flex items-center justify-end" title={signal} aria-label={signal}>
          <span className="flex items-center justify-center text-rose-400">
            <svg className="w-4 h-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="3" y1="13" x2="13" y2="13" strokeWidth="2.5" />
              <polyline points="4 7 8 11 12 7" strokeWidth="2" />
              <line x1="8" y1="3" x2="8" y2="11" strokeWidth="2" />
            </svg>
          </span>
        </div>
      );
    }
  }

  return (
    <div className="inline-flex items-center justify-end" title={signal}>
      <Activity className="w-3.5 h-3.5 text-zinc-400" />
    </div>
  );
}

/**
 * Returns header tooltip legend content for the currently active signal category tab.
 */
function getSignalCategoryLegend(tab: SignalTab) {
  switch (tab) {
    case 'PRICE_MOMENTUM':
      return {
        title: 'PRICE MOMENTUM SIGNALS',
        content: (
          <div className="space-y-1.5 text-xs font-mono whitespace-normal break-words">
            <div className="text-zinc-400 pb-1 border-b border-[#262626]">
              Intraday price momentum and breakout strength.
            </div>
            <div className="flex items-center gap-2">
              <span className="flex flex-col items-center text-amber-400 w-4 shrink-0">
                <svg className="w-3.5 h-3.5 -mb-2" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="4 10 8 6 12 10" /></svg>
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="4 10 8 6 12 10" /></svg>
              </span>
              <div>
                <span className="font-bold text-amber-300">EXTREME BREAKOUT:</span>{' '}
                <span className="text-zinc-300">Intraday gain &ge; +20.0%</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="flex items-center text-emerald-400 w-4 justify-center shrink-0">
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="4 10 8 6 12 10" /></svg>
              </span>
              <div>
                <span className="font-bold text-emerald-300">SURGE GAINER:</span>{' '}
                <span className="text-zinc-300">Positive mover with gain &lt; +20.0%</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="flex items-center text-rose-400 w-4 justify-center shrink-0">
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="4 6 8 10 12 6" /></svg>
              </span>
              <div>
                <span className="font-bold text-rose-300">SHARP DECLINE:</span>{' '}
                <span className="text-zinc-300">Negative mover with drop &gt; -20.0%</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="flex flex-col items-center text-rose-400 w-4 shrink-0">
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="4 6 8 10 12 6" /></svg>
                <svg className="w-3.5 h-3.5 -mt-2" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="4 6 8 10 12 6" /></svg>
              </span>
              <div>
                <span className="font-bold text-rose-400">EXTREME BREAKDOWN:</span>{' '}
                <span className="text-zinc-300">Intraday decline &le; -20.0%</span>
              </div>
            </div>
          </div>
        ),
      };

    case 'UNUSUAL_VOLUME':
      return {
        title: 'UNUSUAL VOLUME SIGNALS',
        content: (
          <div className="space-y-1.5 text-xs font-mono whitespace-normal break-words">
            <div className="text-zinc-400 pb-1 border-b border-[#262626]">
              Volume intensity compared against 20-day historical baseline.
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-end gap-0.5 h-3 w-4 shrink-0">
                <div className="w-0.5 bg-amber-400 h-[35%]" />
                <div className="w-0.5 bg-amber-400 h-[55%]" />
                <div className="w-0.5 bg-amber-400 h-[78%]" />
                <div className="w-0.5 bg-amber-400 h-full" />
              </div>
              <div>
                <span className="font-bold text-amber-300">SUPER-SPIKE VOL:</span>{' '}
                <span className="text-zinc-300">&gt; 3.0x 20D baseline</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-end gap-0.5 h-3 w-4 shrink-0">
                <div className="w-0.5 bg-[#38bdf8] h-[35%]" />
                <div className="w-0.5 bg-[#38bdf8] h-[55%]" />
                <div className="w-0.5 bg-[#38bdf8] h-[78%]" />
                <div className="w-0.5 bg-zinc-800 h-full" />
              </div>
              <div>
                <span className="font-bold text-[#38bdf8]">UNUSUAL HIGH VOL:</span>{' '}
                <span className="text-zinc-300">&ge; 1.5x 20D baseline</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-end gap-0.5 h-3 w-4 shrink-0">
                <div className="w-0.5 bg-zinc-300 h-[35%]" />
                <div className="w-0.5 bg-zinc-300 h-[55%]" />
                <div className="w-0.5 bg-zinc-800 h-[78%]" />
                <div className="w-0.5 bg-zinc-800 h-full" />
              </div>
              <div>
                <span className="font-bold text-zinc-200">ELEVATED CONSOLIDATED:</span>{' '}
                <span className="text-zinc-300">0.8x &le; Vol &lt; 1.5x 20D</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-end gap-0.5 h-3 w-4 shrink-0">
                <div className="w-0.5 bg-zinc-400 h-[35%]" />
                <div className="w-0.5 bg-zinc-800 h-[55%]" />
                <div className="w-0.5 bg-zinc-800 h-[78%]" />
                <div className="w-0.5 bg-zinc-800 h-full" />
              </div>
              <div>
                <span className="font-bold text-zinc-400">MODERATE VOL:</span>{' '}
                <span className="text-zinc-300">&lt; 0.8x 20D baseline</span>
              </div>
            </div>
          </div>
        ),
      };

    case 'TRADE_ACTIVITY':
      return {
        title: 'TRADE VELOCITY SIGNALS',
        content: (
          <div className="space-y-1.5 text-xs font-mono whitespace-normal break-words">
            <div className="text-zinc-400 pb-1 border-b border-[#262626]">
              Consolidated execution intensity and trade count velocity.
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center text-purple-300 -space-x-1.5 w-6 shrink-0">
                <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="6 3 11 8 6 13" /></svg>
                <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="6 3 11 8 6 13" /></svg>
                <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="6 3 11 8 6 13" /></svg>
              </div>
              <div>
                <span className="font-bold text-purple-300">HYPER-TRADE VELOCITY:</span>{' '}
                <span className="text-zinc-300">&ge; 1,000,000 trades</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center text-purple-400 -space-x-1.5 w-6 shrink-0">
                <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="6 3 11 8 6 13" /></svg>
                <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="6 3 11 8 6 13" /></svg>
              </div>
              <div>
                <span className="font-bold text-purple-400">HEAVY ORDER FLOW:</span>{' '}
                <span className="text-zinc-300">&ge; 250,000 trades</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center text-zinc-300 w-6 shrink-0">
                <svg className="w-3 h-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="6 3 11 8 6 13" /></svg>
              </div>
              <div>
                <span className="font-bold text-zinc-200">INTENSE ORDER FLOW:</span>{' '}
                <span className="text-zinc-300">&lt; 250,000 trades</span>
              </div>
            </div>
          </div>
        ),
      };

    case 'NEW_HIGHS_LOWS':
      return {
        title: '52-WEEK HIGH / LOW SIGNALS',
        content: (
          <div className="space-y-1.5 text-xs font-mono whitespace-normal break-words">
            <div className="text-zinc-400 pb-1 border-b border-[#262626]">
              Price testing or breaking 52-week historical boundary extremes.
            </div>
            <div className="flex items-center gap-2">
              <span className="flex items-center text-emerald-400 w-4 justify-center shrink-0">
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="3" y1="3" x2="13" y2="3" strokeWidth="2.5" />
                  <polyline points="4 9 8 5 12 9" strokeWidth="2" />
                  <line x1="8" y1="5" x2="8" y2="13" strokeWidth="2" />
                </svg>
              </span>
              <div>
                <span className="font-bold text-emerald-300">52-WEEK HIGH BREAKOUT:</span>{' '}
                <span className="text-zinc-300">Price within 0.5% of 52W ceiling</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="flex items-center text-rose-400 w-4 justify-center shrink-0">
                <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="3" y1="13" x2="13" y2="13" strokeWidth="2.5" />
                  <polyline points="4 7 8 11 12 7" strokeWidth="2" />
                  <line x1="8" y1="3" x2="8" y2="11" strokeWidth="2" />
                </svg>
              </span>
              <div>
                <span className="font-bold text-rose-300">52-WEEK LOW BREAKDOWN:</span>{' '}
                <span className="text-zinc-300">Price within 0.5% of 52W floor</span>
              </div>
            </div>
          </div>
        ),
      };
  }
}

/**
 * 60-second freshness threshold for Unusual Activity market scans.
 * Results retrieved within this threshold are reused when navigating back to the screen.
 */
export const UNUSUAL_ACTIVITY_FRESHNESS_MS = 60_000;

interface UnusualActivityCacheEntry {
  data: UnusualActivityScannerResponse;
  timestamp: number;
  minPrice: number;
}

// Module-level cache and in-flight request tracker surviving component unmounts
let globalScanCache: UnusualActivityCacheEntry | null = null;
let globalInFlightScanPromise: Promise<UnusualActivityScannerResponse> | null = null;
let globalInFlightMinPrice: number | null = null;

export default function UnusualActivityScreen({
  selectedTicker,
  stocks,
  onSelectTicker,
  filterTicker,
}: UnusualActivityScreenProps) {
  const [activeTab, setActiveTab] = useState<SignalTab | 'UNUSUAL_OPTIONS'>('PRICE_MOMENTUM');
  const [optionsRefreshSignal, setOptionsRefreshSignal] = useState(0);
  const [scanData, setScanData] = useState<UnusualActivityScannerResponse | null>(() => globalScanCache?.data || null);
  const [isLoading, setIsLoading] = useState<boolean>(() => !globalScanCache?.data);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [tickerQuery, setTickerQuery] = useState<string>(() => filterTicker || '');
  const [minPrice, setMinPrice] = useState<number>(() => globalScanCache?.minPrice ?? 1.0);
  const [sortField, setSortField] = useState<string>('signalRank');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const latestRequestIdRef = useRef<number>(0);

  // Synchronize ticker query if external filter ticker prop changes
  useEffect(() => {
    if (filterTicker) {
      setTickerQuery(filterTicker.toUpperCase());
    }
  }, [filterTicker]);

  const executeScan = useCallback(
    async (force = false, targetMinPrice = minPrice): Promise<UnusualActivityScannerResponse> => {
      // If there is already an in-flight scan for the exact same parameters and not forcing, reuse it
      if (globalInFlightScanPromise && !force && globalInFlightMinPrice === targetMinPrice) {
        return globalInFlightScanPromise;
      }

      const scanPromise = (async () => {
        const res = await fetch(`/api/unusual-activity/scan?force=${force}&minPrice=${targetMinPrice}`);
        const data: UnusualActivityScannerResponse = await res.json();
        return data;
      })();

      globalInFlightScanPromise = scanPromise;
      globalInFlightMinPrice = targetMinPrice;

      try {
        const data = await scanPromise;
        if (data.success) {
          globalScanCache = {
            data,
            timestamp: Date.now(),
            minPrice: targetMinPrice,
          };
        }
        return data;
      } finally {
        if (globalInFlightScanPromise === scanPromise) {
          globalInFlightScanPromise = null;
        }
      }
    },
    [minPrice]
  );

  const fetchScan = useCallback(
    async (force = false) => {
      const now = Date.now();
      const hasUsableCache =
        globalScanCache &&
        globalScanCache.data?.signals &&
        globalScanCache.minPrice === minPrice;
      const isFresh = hasUsableCache && now - globalScanCache.timestamp < UNUSUAL_ACTIVITY_FRESHNESS_MS;

      // When not forced and cached data is within the freshness threshold, use immediately without fetching
      if (!force && isFresh && globalScanCache) {
        setScanData(globalScanCache.data);
        setIsLoading(false);
        setIsRefreshing(false);
        setErrorMessage(null);
        return;
      }

      const requestId = ++latestRequestIdRef.current;

      // If we have cached results or existing results on screen, keep them visible while refreshing
      if (hasUsableCache && globalScanCache) {
        setScanData(globalScanCache.data);
        setIsLoading(false);
        setIsRefreshing(true);
      } else if (force || scanData !== null) {
        setIsLoading(false);
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      try {
        const data = await executeScan(force, minPrice);
        if (requestId !== latestRequestIdRef.current) return;

        if (data.success) {
          setScanData(data);
          setErrorMessage(null);
        } else {
          setErrorMessage(data.error || 'Failed to retrieve scan results.');
          if (data.signals) {
            setScanData(data);
          }
        }
      } catch (err: any) {
        if (requestId !== latestRequestIdRef.current) return;
        setErrorMessage(err?.message || 'Network error fetching scan results.');
      } finally {
        if (requestId === latestRequestIdRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [minPrice, executeScan]
  );

  useEffect(() => {
    fetchScan(false);
  }, [fetchScan]);

  const handleRefresh = () => {
    if (activeTab === 'UNUSUAL_OPTIONS') {
      setOptionsRefreshSignal((n) => n + 1);
      return;
    }
    if (isRefreshing) return;
    fetchScan(true);
  };

  // Filter candidates by tab, ticker query, and minimum price
  const filteredCandidates = useMemo(() => {
    if (!scanData?.signals) return [];
    let list: ScannerCandidate[] = [];

    if (activeTab === 'PRICE_MOMENTUM') list = scanData.signals.priceMomentum;
    else if (activeTab === 'UNUSUAL_VOLUME') list = scanData.signals.unusualVolume;
    else if (activeTab === 'TRADE_ACTIVITY') list = scanData.signals.tradeActivity;
    else if (activeTab === 'NEW_HIGHS_LOWS') list = scanData.signals.newHighsLows;

    if (tickerQuery.trim()) {
      const q = tickerQuery.trim().toUpperCase();
      list = list.filter((c) => c.symbol.includes(q));
    }

    if (minPrice > 0) {
      list = list.filter((c) => c.price >= minPrice);
    }

    // Sort list
    return [...list].sort((a, b) => {
      let valA = 0;
      let valB = 0;

      if (sortField === 'symbol') {
        const comp = a.symbol.localeCompare(b.symbol);
        return sortAsc ? comp : -comp;
      } else if (sortField === 'price') {
        valA = a.price;
        valB = b.price;
      } else if (sortField === 'changePercent') {
        valA = a.changePercent;
        valB = b.changePercent;
      } else if (sortField === 'volume') {
        valA = a.volume || 0;
        valB = b.volume || 0;
      } else if (sortField === 'relativeVolume') {
        valA = a.relativeVolume || 0;
        valB = b.relativeVolume || 0;
      } else if (sortField === 'tradeCount') {
        valA = a.tradeCount || 0;
        valB = b.tradeCount || 0;
      } else {
        // Default ranking
        if (activeTab === 'PRICE_MOMENTUM') {
          valA = Math.abs(a.changePercent);
          valB = Math.abs(b.changePercent);
        } else if (activeTab === 'UNUSUAL_VOLUME') {
          valA = a.relativeVolume !== null ? a.relativeVolume : (a.volume || 0) / 1000000;
          valB = b.relativeVolume !== null ? b.relativeVolume : (b.volume || 0) / 1000000;
        } else if (activeTab === 'TRADE_ACTIVITY') {
          valA = a.tradeCount || 0;
          valB = b.tradeCount || 0;
        } else {
          valA = Math.abs(a.changePercent);
          valB = Math.abs(b.changePercent);
        }
      }

      return sortAsc ? valA - valB : valB - valA;
    });
  }, [scanData, activeTab, tickerQuery, minPrice, sortField, sortAsc]);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  const formatUsd = (num: number) => {
    return num.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  const formatCompactNumber = (num: number | null) => {
    if (num === null || num === undefined) return 'N/A';
    if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
    if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
    if (num >= 1e3) return (num / 1e3).toFixed(1) + 'K';
    return num.toLocaleString();
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#050505] text-zinc-200 font-mono text-xs select-none overflow-hidden">
      <StickyScreenHeader>
        <div className="border-b border-[#333] pb-2 mb-4 flex flex-wrap justify-between items-center gap-2">
          <span className="text-white text-base font-bold uppercase tracking-wider">
            UNUSUAL ACTIVITY
          </span>
          <div className="flex items-center gap-3">
            <RefreshTimestamp timestampMs={scanData?.timestamp ? new Date(scanData.timestamp).getTime() : 0} />
            {(activeTab !== 'PRICE_MOMENTUM' || (!isLoading && !errorMessage && filteredCandidates.length > 0)) && (
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="text-zinc-300 hover:text-[#00ff00] transition-colors cursor-pointer"
                title="Refresh unusual activity"
                aria-label="Refresh unusual activity"
              >
                <RefreshCw size={12} className={isRefreshing ? 'animate-spin' : ''} />
              </button>
            )}
          </div>
        </div>

        {/* Filter and Query Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          {/* Signal Category Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            {(
              [
                { id: 'PRICE_MOMENTUM', label: 'PRICE MOMENTUM' },
                { id: 'UNUSUAL_VOLUME', label: 'UNUSUAL VOLUME' },
                { id: 'TRADE_ACTIVITY', label: 'TRADE ACTIVITY' },
                { id: 'NEW_HIGHS_LOWS', label: 'NEW HIGHS / LOWS' },
                { id: 'UNUSUAL_OPTIONS', label: 'UNUSUAL OPTIONS' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded text-xs font-extrabold uppercase tracking-wider border transition-colors shrink-0 inline-flex items-center justify-center cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[#ff9900]/15 border-[#ff9900] text-[#ff9900]'
                    : 'bg-black border-[#3a3a3a] text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                }`}
              >
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          {/* Interactive Filters */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-[#111] border border-[#333] px-2 py-1 rounded">
              <Search className="w-3.5 h-3.5 text-zinc-300" />
              <input
                type="text"
                placeholder="FILTER TICKER..."
                value={tickerQuery}
                onChange={(e) => setTickerQuery(e.target.value.toUpperCase())}
                className="bg-transparent border-none text-white text-xs placeholder-zinc-600 focus:outline-none w-28 uppercase font-mono"
              />
              {tickerQuery && (
                <button
                  onClick={() => setTickerQuery('')}
                  className="text-zinc-300 hover:text-zinc-300 text-xs"
                >
                  ×
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs font-mono text-zinc-300">
              <span className="text-zinc-300">MIN PX:</span>
              <TerminalDropdown
                aria-label="Minimum price filter"
                sizeVariant="base"
                value={String(minPrice)}
                onChange={(v) => setMinPrice(Number(v))}
                options={[
                  { value: '0', label: 'ALL' },
                  { value: '0.5', label: '$0.50' },
                  { value: '1', label: '$1.00' },
                  { value: '5', label: '$5.00' },
                  { value: '10', label: '$10.00' },
                ]}
              />
            </div>
          </div>
        </div>
      </StickyScreenHeader>

      {/* Main Table Area */}
      {activeTab === 'UNUSUAL_OPTIONS' ? (
        <UnusualOptionsTab
          stocks={stocks}
          onSelectTicker={onSelectTicker}
          tickerQuery={tickerQuery}
          minPrice={minPrice}
          refreshSignal={optionsRefreshSignal}
        />
      ) : (
      <div className="flex-1 overflow-auto min-h-0 border border-[#222] rounded bg-black mt-1">
        {isLoading && !scanData ? (
          <div className="p-3 space-y-2.5" aria-busy="true" aria-label="Loading unusual activity">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="grid grid-cols-6 gap-3 py-2 border-b border-zinc-900">
                <Skeleton className="h-3.5 w-14 bg-zinc-800/70" />
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-3.5 w-16" />
                <Skeleton className="h-3.5 w-20" />
                <Skeleton className="h-3.5 w-16 ml-auto" />
              </div>
            ))}
          </div>
        ) : errorMessage && (!scanData?.signals || filteredCandidates.length === 0) ? (
          <div className="flex flex-col items-center justify-center h-64 gap-2 text-zinc-300 font-mono p-4 text-center">
            <AlertTriangle className="w-6 h-6 text-amber-500" />
            <span className="text-white font-bold">SCANNER DATA UNAVAILABLE</span>
            <p className="text-xs text-zinc-300 max-w-md">{errorMessage}</p>
            <button
              onClick={() => fetchScan(true)}
              className="mt-2 px-3 py-1 bg-[#1a1a1a] hover:bg-[#2a2a2a] border border-[#444] rounded text-white text-xs font-bold"
            >
              RETRY SCAN
            </button>
          </div>
        ) : filteredCandidates.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 gap-1 text-zinc-300 font-mono text-center px-4">
            {activeTab === 'NEW_HIGHS_LOWS' ? (
              <span>
                No stocks met the 52-week highs or lows criteria with Minimum Price set to{' '}
                {minPrice <= 0 ? 'ALL' : `$${minPrice.toFixed(2)}`}.
              </span>
            ) : (
              <>
                <span>NO QUALIFYING CANDIDATES FOUND</span>
                <span className="text-xs text-zinc-300">
                  Try adjusting the minimum price filter or searching for a different ticker.
                </span>
              </>
            )}
          </div>
        ) : (
          <table className="w-full text-left border-collapse font-mono text-xs">
            <thead className="sticky top-0 bg-[#0d0d0d] border-b border-[#2a2a2a] text-zinc-300 uppercase tracking-wider text-xs select-none z-10">
              <tr>
                <th
                  onClick={() => handleSort('symbol')}
                  className="py-2 px-3 font-bold cursor-pointer hover:text-white"
                >
                  <div className="flex items-center gap-1">
                    <span>SYMBOL</span>
                    {sortField === 'symbol' && (sortAsc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('price')}
                  className="py-2 px-3 font-bold cursor-pointer hover:text-white text-right"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>PRICE</span>
                    {sortField === 'price' && (sortAsc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('changePercent')}
                  className="py-2 px-3 font-bold cursor-pointer hover:text-white text-right"
                >
                  <div className="flex items-center justify-end gap-1">
                    <span>CHANGE</span>
                    {sortField === 'changePercent' && (sortAsc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                  </div>
                </th>

                {/* Category-specific columns */}
                {activeTab === 'UNUSUAL_VOLUME' && (
                  <>
                    <th
                      onClick={() => handleSort('volume')}
                      className="py-2 px-3 font-bold cursor-pointer hover:text-white text-right"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>CONS. VOLUME</span>
                        {sortField === 'volume' && (sortAsc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('relativeVolume')}
                      className="py-2 px-3 font-bold cursor-pointer hover:text-white text-right"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>REL VOL (20D)</span>
                        {sortField === 'relativeVolume' && (sortAsc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                      </div>
                    </th>
                  </>
                )}

                {activeTab === 'TRADE_ACTIVITY' && (
                  <>
                    <th
                      onClick={() => handleSort('tradeCount')}
                      className="py-2 px-3 font-bold cursor-pointer hover:text-white text-right"
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>TRADE COUNT</span>
                        {sortField === 'tradeCount' && (sortAsc ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />)}
                      </div>
                    </th>
                    <th className="py-2 px-3 font-bold text-right">
                      <span>CONS. VOLUME</span>
                    </th>
                  </>
                )}

                {activeTab === 'NEW_HIGHS_LOWS' && (
                  <>
                    <th className="py-2 px-3 font-bold text-right">
                      <span>52W HIGH</span>
                    </th>
                    <th className="py-2 px-3 font-bold text-right">
                      <span>52W LOW</span>
                    </th>
                  </>
                )}

                <th className="py-2 px-3 font-bold text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <span>SIGNAL</span>
                    <TerminalTooltip
                      title={getSignalCategoryLegend(activeTab).title}
                      content={getSignalCategoryLegend(activeTab).content}
                      maxWidth={480}
                      align="right"
                    >
                      <button
                        type="button"
                        aria-label="Signal Legend"
                        className="text-zinc-300 hover:text-[#38bdf8] focus:text-[#38bdf8] focus:outline-none transition-colors cursor-help inline-flex items-center justify-center p-0.5 rounded"
                      >
                        <Info className="w-3.5 h-3.5" />
                      </button>
                    </TerminalTooltip>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#181818]">
              {filteredCandidates.map((cand) => {
                const isSelected = selectedTicker.toUpperCase() === cand.symbol.toUpperCase();
                const isPositive = cand.changePercent > 0;
                const isNegative = cand.changePercent < 0;

                const selectedCellClass = isSelected
                  ? 'border-transparent shadow-[inset_0_1px_0_0_#38bdf8,inset_0_-1px_0_0_#38bdf8]'
                  : 'border-transparent border-b-[#181818]';
                const selectedFirstCellClass = isSelected
                  ? 'border-transparent shadow-[inset_1px_0_0_0_#38bdf8,inset_0_1px_0_0_#38bdf8,inset_0_-1px_0_0_#38bdf8]'
                  : 'border-transparent border-b-[#181818]';
                const selectedLastCellClass = isSelected
                  ? 'border-transparent shadow-[inset_-1px_0_0_0_#38bdf8,inset_0_1px_0_0_#38bdf8,inset_0_-1px_0_0_#38bdf8]'
                  : 'border-transparent border-b-[#181818]';

                return (
                  <tr
                    key={cand.symbol}
                    onClick={() => onSelectTicker?.(cand.symbol)}
                    className={`hover:bg-[#121212] cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#152535]' : ''
                    }`}
                  >
                    <td
                      className={`py-2.5 px-3 border-b ${selectedFirstCellClass}`}
                    >
                      <div className="flex items-center gap-2">
                        <CompanyLogo symbol={cand.symbol} size={20} />
                        <div>
                          <span
                            className={`font-bold ${
                              isSelected ? 'text-[#38bdf8]' : 'text-white'
                            }`}
                          >
                            {cand.symbol}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td
                      className={`py-2.5 px-3 text-right text-white font-bold border-b ${selectedCellClass}`}
                    >
                      ${cand.price > 0 ? formatUsd(cand.price) : '--'}
                    </td>

                    <td
                      className={`py-2.5 px-3 text-right font-bold border-b ${selectedCellClass} ${
                        isPositive ? 'text-[#00ff00]' : isNegative ? 'text-[#ff4444]' : 'text-zinc-300'
                      }`}
                    >
                      <div className="flex items-center justify-end gap-1">
                        {isPositive ? (
                          <ArrowUpRight className="w-3 h-3 inline" />
                        ) : isNegative ? (
                          <ArrowDownRight className="w-3 h-3 inline" />
                        ) : null}
                        <span>
                          {isPositive ? '+' : ''}
                          {cand.changePercent.toFixed(2)}%
                        </span>
                      </div>
                    </td>

                    {/* Unusual Volume Tab Columns */}
                    {activeTab === 'UNUSUAL_VOLUME' && (
                      <>
                        <td
                          className={`py-2.5 px-3 text-right text-zinc-200 border-b ${selectedCellClass}`}
                        >
                          {formatCompactNumber(cand.volume)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-bold border-b ${selectedCellClass}`}
                        >
                          {cand.relativeVolume !== null ? (
                            <span
                              className={`px-1.5 py-0.5 rounded text-xs ${
                                cand.relativeVolume >= 3.0
                                  ? 'bg-amber-950/60 text-amber-300 border border-amber-600/40'
                                  : cand.relativeVolume >= 1.5
                                  ? 'bg-sky-950/60 text-[#38bdf8] border border-sky-500/30'
                                  : 'text-zinc-300'
                              }`}
                            >
                              {cand.relativeVolume.toFixed(2)}x
                            </span>
                          ) : (
                            <span className="text-zinc-400">UNAVAILABLE</span>
                          )}
                        </td>
                      </>
                    )}

                    {/* Trade Activity Tab Columns */}
                    {activeTab === 'TRADE_ACTIVITY' && (
                      <>
                        <td
                          className={`py-2.5 px-3 text-right text-purple-300 font-bold border-b ${selectedCellClass}`}
                        >
                          {formatCompactNumber(cand.tradeCount)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right text-zinc-300 border-b ${selectedCellClass}`}
                        >
                          {formatCompactNumber(cand.volume)}
                        </td>
                      </>
                    )}

                    {/* 52W Highs / Lows Tab Columns */}
                    {activeTab === 'NEW_HIGHS_LOWS' && (
                      <>
                        <td
                          className={`py-2.5 px-3 text-right text-emerald-400 border-b ${selectedCellClass}`}
                        >
                          {cand.high52w ? `$${formatUsd(cand.high52w)}` : '--'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right text-rose-400 border-b ${selectedCellClass}`}
                        >
                          {cand.low52w ? `$${formatUsd(cand.low52w)}` : '--'}
                        </td>
                      </>
                    )}

                    <td
                      className={`py-2.5 px-3 text-right border-b ${selectedLastCellClass}`}
                    >
                      <VisualSignalIndicator category={activeTab} signal={cand.signal} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      )}

    </div>
  );
}
