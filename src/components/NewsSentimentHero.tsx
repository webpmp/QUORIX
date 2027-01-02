import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { InfoTooltipIcon } from './TerminalTooltip';
import HologramSentimentChart from './HologramSentimentChart';
import { getEasternTimeComponents, isUSMarketHoliday } from '../utils/marketHours';
import { formatQuoteWithPunctuation } from '../utils/headlineFormat';
import {
  computeCompositeSentiment,
  computeIntradayPriceSentiment,
  SECTORS_WITH_ETF_PROXY,
  type CompositeClassification,
  type DailyMarketSentimentResult,
  type HeadlineSentiment,
  type SectorSentimentIndicator,
  type SentimentConfidence,
  type TickerSentimentScreenData,
} from '../utils/newsSentiment';
import type { NewsHubEtfSignalsResponse } from '../server/sectorRotationService';
import morningImg from '../assets/wall-street/morning.jpg';
import noonImg from '../assets/wall-street/noon.jpg';
import afternoonImg from '../assets/wall-street/afternoon.jpg';
import eveningImg from '../assets/wall-street/evening.jpg';
import weekendImg from '../assets/wall-street/weekend.jpg';
import holidayImg from '../assets/wall-street/holiday.jpg';

interface NewsSentimentHeroProps {
  sentiment: DailyMarketSentimentResult;
  etfSignals: NewsHubEtfSignalsResponse | null;
  etfLoading?: boolean;
  etfError?: boolean;
  isLoading: boolean;
  headlinesReady?: boolean;
  lastRefreshed: number;
  tickerScreens?: TickerSentimentScreenData[];
  onNavigateGp?: (ticker: string) => void;
  onActiveStoryIdChange?: (articleId: string | null) => void;
}

type TimeOfDayPeriod = 'morning' | 'noon' | 'afternoon' | 'evening';

const TIME_PERIOD_IMAGES: Record<TimeOfDayPeriod, string> = {
  morning: morningImg,
  noon: noonImg,
  afternoon: afternoonImg,
  evening: eveningImg,
};

const MONTH_ABBR = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
] as const;

export function formatExposureGroupLabel(groupKey: string): string {
  return groupKey
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function formatSentimentDateLabel(dateStr: string): string {
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (isoMatch) {
    const monthIdx = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    if (monthIdx >= 0 && monthIdx < 12 && day >= 1 && day <= 31) {
      return `${MONTH_ABBR[monthIdx]} ${day}`;
    }
  }
  const parsed = new Date(dateStr);
  if (!Number.isNaN(parsed.getTime())) {
    return `${MONTH_ABBR[parsed.getUTCMonth()]} ${parsed.getUTCDate()}`;
  }
  return dateStr.toUpperCase();
}

const ROTATION_INTERVAL_MS = 20000;
const MANUAL_PAUSE_MS = 30000;

function getLocalTimePeriod(date: Date = new Date()): TimeOfDayPeriod {
  const hour = date.getHours();
  if (hour >= 5 && hour <= 10) return 'morning';
  if (hour >= 11 && hour <= 13) return 'noon';
  if (hour >= 14 && hour <= 17) return 'afternoon';
  return 'evening';
}

interface MarketWisdomQuote {
  text: string;
  author: string;
  tone: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
}

const MARKET_WISDOM_QUOTES: MarketWisdomQuote[] = [
  // BULLISH (12)
  { text: 'Know what you own, and know why you own it.', author: 'PETER LYNCH', tone: 'BULLISH' },
  { text: 'Bull markets are born on pessimism, grow on skepticism, mature on optimism, and die on euphoria.', author: 'JOHN TEMPLETON', tone: 'BULLISH' },
  { text: 'Time in the market beats timing the market.', author: 'BURTON MALKIEL', tone: 'BULLISH' },
  { text: 'Opportunities come infrequently. When it rains gold, put out the bucket, not the thimble.', author: 'WARREN BUFFETT', tone: 'BULLISH' },
  { text: 'Far more money has been lost by investors trying to anticipate corrections than in the corrections themselves.', author: 'PETER LYNCH', tone: 'BULLISH' },
  { text: 'The best time to plant a tree was 20 years ago. The second best time is now.', author: 'PROVERB', tone: 'BULLISH' },
  { text: 'Behind every stock is a company. Find out what it is doing.', author: 'PETER LYNCH', tone: 'BULLISH' },
  { text: 'The future is never clear; you pay a very high price in the stock market for a cheery consensus.', author: 'WARREN BUFFETT', tone: 'BULLISH' },
  { text: 'In investing, what is comfortable is rarely profitable.', author: 'ROBERT ARNOTT', tone: 'BULLISH' },
  { text: 'Someone is sitting in the shade today because someone planted a tree a long time ago.', author: 'WARREN BUFFETT', tone: 'BULLISH' },
  { text: 'The stock market is filled with individuals who know the price of everything, but the value of nothing.', author: 'PHILIP FISHER', tone: 'BULLISH' },
  { text: 'Compounding is the eighth wonder of the world.', author: 'ATTRIBUTED', tone: 'BULLISH' },
  // BEARISH (12)
  { text: 'Be fearful when others are greedy, and greedy when others are fearful.', author: 'WARREN BUFFETT', tone: 'BEARISH' },
  { text: 'The individual investor should act consistently as an investor and not as a speculator.', author: 'BENJAMIN GRAHAM', tone: 'BEARISH' },
  { text: 'You cannot predict. You can prepare.', author: 'HOWARD MARKS', tone: 'BEARISH' },
  { text: 'The four most dangerous words in investing are: this time it is different.', author: 'JOHN TEMPLETON', tone: 'BEARISH' },
  { text: 'Rule No. 1: Never lose money. Rule No. 2: Never forget Rule No. 1.', author: 'WARREN BUFFETT', tone: 'BEARISH' },
  { text: 'Only when the tide goes out do you discover who has been swimming naked.', author: 'WARREN BUFFETT', tone: 'BEARISH' },
  { text: 'The most important thing is to avoid big losses.', author: 'HOWARD MARKS', tone: 'BEARISH' },
  { text: 'Markets can stay irrational longer than you can stay solvent.', author: 'JOHN MAYNARD KEYNES', tone: 'BEARISH' },
  { text: 'Price is what you pay. Value is what you get.', author: 'WARREN BUFFETT', tone: 'BEARISH' },
  { text: 'The essence of investment management is the management of risks, not the management of returns.', author: 'BENJAMIN GRAHAM', tone: 'BEARISH' },
  { text: 'Invert, always invert.', author: 'CHARLIE MUNGER', tone: 'BEARISH' },
  { text: 'A margin of safety is always dependent on the price paid.', author: 'WARREN BUFFETT', tone: 'BEARISH' },
  // NEUTRAL (12)
  { text: 'The stock market is a device for transferring money from the impatient to the patient.', author: 'WARREN BUFFETT', tone: 'NEUTRAL' },
  { text: 'The big money is not in the buying and the selling, but in the waiting.', author: 'CHARLIE MUNGER', tone: 'NEUTRAL' },
  { text: 'In the short run, the market is a voting machine, but in the long run, it is a weighing machine.', author: 'BENJAMIN GRAHAM', tone: 'NEUTRAL' },
  { text: 'Diversifying well is the most important thing you need to do in order to invest well.', author: 'RAY DALIO', tone: 'NEUTRAL' },
  { text: 'It is not whether you are right or wrong, but how much money you make when you are right and how much you lose when you are wrong.', author: 'GEORGE SOROS', tone: 'NEUTRAL' },
  { text: 'Risk comes from not knowing what you are doing.', author: 'WARREN BUFFETT', tone: 'NEUTRAL' },
  { text: 'The intelligent investor is a realist who sells to optimists and buys from pessimists.', author: 'BENJAMIN GRAHAM', tone: 'NEUTRAL' },
  { text: 'Good investing requires a weird combination of patience and aggression.', author: 'CHARLIE MUNGER', tone: 'NEUTRAL' },
  { text: 'He who lives by the crystal ball will eat shattered glass.', author: 'RAY DALIO', tone: 'NEUTRAL' },
  { text: 'We do not have to be smarter than the rest. We have to be more disciplined than the rest.', author: 'WARREN BUFFETT', tone: 'NEUTRAL' },
  { text: 'Do not look for the needle in the haystack. Just buy the haystack.', author: 'JOHN BOGLE', tone: 'NEUTRAL' },
  { text: 'Success in investing does not correlate with IQ. What you need is the temperament to control urges.', author: 'WARREN BUFFETT', tone: 'NEUTRAL' },
];

function pickMarketWisdomQuote(
  classification: CompositeClassification | 'BULLISH' | 'NEUTRAL' | 'BEARISH',
  sectorIndex: number,
): MarketWisdomQuote {
  const tone = classification === 'BULLISH' || classification === 'BEARISH' ? classification : 'NEUTRAL';
  const matching = MARKET_WISDOM_QUOTES.filter((q) => q.tone === tone);
  const pool = matching.length > 0 ? matching : MARKET_WISDOM_QUOTES;
  const now = new Date();
  const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 0);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dayOfYear = Math.floor((today - startOfYear) / 86_400_000);
  const idx = (dayOfYear + Math.max(0, sectorIndex)) % pool.length;
  return pool[idx];
}

function getClassificationCls(label: CompositeClassification | 'BULLISH' | 'NEUTRAL' | 'BEARISH'): string {
  switch (label) {
    case 'BULLISH':
      return 'text-[#22c55e]';
    case 'BEARISH':
      return 'text-[#ef4444]';
    case 'MIXED':
      return 'text-[#f59e0b]';
    case 'NEUTRAL':
    case 'INSUFFICIENT DATA':
    default:
      return 'text-zinc-400';
  }
}

function getPointColor(sentiment: HeadlineSentiment): string {
  switch (sentiment) {
    case 'positive':
      return '#22c55e';
    case 'negative':
      return '#ef4444';
    case 'neutral':
    default:
      return '#64748b';
  }
}

function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '--';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

function pctColor(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'text-zinc-400';
  if (val > 0) return 'text-[#22c55e]';
  if (val < 0) return 'text-[#ef4444]';
  return 'text-zinc-300';
}

export const NewsSentimentHero: React.FC<NewsSentimentHeroProps> = ({
  sentiment,
  etfSignals,
  etfLoading = false,
  etfError = false,
  isLoading,
  headlinesReady = true,
  tickerScreens = [],
  onNavigateGp,
  onActiveStoryIdChange,
}) => {
  const [timePeriod, setTimePeriod] = useState<TimeOfDayPeriod>(() => getLocalTimePeriod());
  const [activeSectorIndex, setActiveSectorIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isTooltipOpen, setIsTooltipOpen] = useState(false);
  const [manualPauseUntil, setManualPauseUntil] = useState(0);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isSvgReady, setIsSvgReady] = useState(false);
  const [sectorNavCount, setSectorNavCount] = useState(0);
  const [isRevealArmed, setIsRevealArmed] = useState(false);
  const hasCompletedInitialSvgRevealRef = useRef(false);
  const [isHeroImageReady, setIsHeroImageReady] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  const carouselRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const carouselAnimRafRef = useRef<number | null>(null);
  const sectors = useMemo<SectorSentimentIndicator[]>(() => {
    const base = sentiment.sectors || [];
    if (!etfSignals?.signals) return base;
    const existing = new Set(base.map((s) => s.name));
    const extras: SectorSentimentIndicator[] = [];
    for (const name of SECTORS_WITH_ETF_PROXY) {
      if (name === 'BROAD MARKET' || existing.has(name)) continue;
      const sig = etfSignals.signals[name];
      if (!sig) continue;
      const comp = computeCompositeSentiment(sig, null, 'INSUFFICIENT');
      if (comp.score === null) continue;
      extras.push({
        name,
        sentiment: comp.classification === 'BULLISH' ? 'BULLISH' : comp.classification === 'BEARISH' ? 'BEARISH' : 'NEUTRAL',
        score: comp.score,
        articleCount: 0,
        timeframeLabel: base[0]?.timeframeLabel || '',
        headlinePoints: [],
        positiveCount: 0,
        negativeCount: 0,
        neutralCount: 0,
        confidence: 'INSUFFICIENT',
        pullQuote: null,
      });
    }
    return extras.length > 0 ? [...base, ...extras] : base;
  }, [sentiment.sectors, etfSignals]);

  const { tickersBySector, unmappedTickers } = useMemo(() => {
    const map = new Map<string, TickerSentimentScreenData[]>();
    const unmapped: TickerSentimentScreenData[] = [];
    for (const t of tickerScreens) {
      if (t.sectorName && sectors.some((s) => s.name === t.sectorName)) {
        const list = map.get(t.sectorName) || [];
        list.push(t);
        map.set(t.sectorName, list);
      } else {
        unmapped.push(t);
      }
    }
    return { tickersBySector: map, unmappedTickers: unmapped };
  }, [tickerScreens, sectors]);

  const sectorComposites = useMemo(
    () =>
      sectors.map((sec) => {
        const secHasProxy = SECTORS_WITH_ETF_PROXY.has(sec.name);
        const secEtfSignal = secHasProxy ? etfSignals?.signals?.[sec.name] || null : null;
        return {
          secHasProxy,
          secEtfSignal,
          composite: computeCompositeSentiment(secEtfSignal, sec.score, sec.confidence),
        };
      }),
    [sectors, etfSignals]
  );

  const rotationItems: Array<
    | { kind: 'ticker'; data: TickerSentimentScreenData }
    | { kind: 'sector'; data: (typeof sectors)[number] }
  > = [];
  for (const sec of sectors) {
    const matchingTickers = tickersBySector.get(sec.name);
    if (matchingTickers && matchingTickers.length > 0) {
      for (const t of matchingTickers) {
        rotationItems.push({ kind: 'ticker', data: t });
      }
    } else {
      rotationItems.push({ kind: 'sector', data: sec });
    }
  }
  for (const t of unmappedTickers) {
    rotationItems.push({ kind: 'ticker', data: t });
  }

  const tickerKey = tickerScreens.map((t) => t.ticker).join(',');
  useEffect(() => {
    if (tickerScreens.length === 0) {
      setActiveSectorIndex(0);
      return;
    }
    const firstTicker = tickerScreens[0].ticker;
    const firstIdx = rotationItems.findIndex(
      (item) => item.kind === 'ticker' && item.data.ticker === firstTicker
    );
    setActiveSectorIndex(firstIdx >= 0 ? firstIdx : 0);
  }, [tickerKey, sectors.length]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);

  return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    Object.values(TIME_PERIOD_IMAGES).forEach((src) => {
      const img = new Image();
      img.src = src;
    });

    const interval = window.setInterval(() => {
      const next = getLocalTimePeriod();
      setTimePeriod((prev) => (prev !== next ? next : prev));
    }, 60_000);


  return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (rotationItems.length === 0 || activeSectorIndex >= rotationItems.length) {
      setActiveSectorIndex(0);
    }
  }, [rotationItems.length, activeSectorIndex]);

  useEffect(() => {
    if (isLoading || !isSvgReady || rotationItems.length <= 1 || isHovered || isTooltipOpen) {
      return;
    }

    const now = Date.now();
    const remainingPause = Math.max(0, manualPauseUntil - now);
    const delay = remainingPause > 0 ? remainingPause : ROTATION_INTERVAL_MS;

    const timer = window.setTimeout(() => {
      const nextIdx = (activeSectorIndex + 1) % rotationItems.length;
      if (nextIdx !== activeSectorIndex) {
        transitionToSector(nextIdx);
      }
    }, delay);


  return () => window.clearTimeout(timer);
  }, [isLoading, isSvgReady, rotationItems.length, isHovered, isTooltipOpen, manualPauseUntil, activeSectorIndex, prefersReducedMotion]);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      const container = carouselRef.current;
      const card = cardRefs.current[activeSectorIndex];
      if (!container || !card) return;

      const cRect = container.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const edgePad = 6;
      if (cardRect.left < cRect.left + edgePad) {
        container.scrollTo({
          left: Math.max(0, container.scrollLeft + (cardRect.left - cRect.left) - edgePad),
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      } else if (cardRect.right > cRect.right - edgePad) {
        container.scrollTo({
          left: container.scrollLeft + (cardRect.right - cRect.right) + edgePad,
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      }
    });

  return () => window.cancelAnimationFrame(rafId);
  }, [activeSectorIndex, prefersReducedMotion]);

  const transitionToSector = (idx: number) => {
    setActiveSectorIndex(idx);
    if (!prefersReducedMotion) {
      setIsSvgReady(false);
      setIsRevealArmed(false);
      setSectorNavCount((c) => c + 1);
    }
  };

  const handleSelectSector = (carouselIdx: number) => {
    setManualPauseUntil(Date.now() + MANUAL_PAUSE_MS);
    const clickedSector = sectors[carouselIdx];
    if (!clickedSector) return;
    const targetIdx = rotationItems.findIndex((item) =>
      item.kind === 'sector'
        ? item.data.name === clickedSector.name
        : item.data.sectorName === clickedSector.name
    );
    const idx = targetIdx >= 0 ? targetIdx : 0;
    if (idx === activeSectorIndex) return;
    transitionToSector(idx);
  };

  useEffect(() => {
    return () => {
      if (carouselAnimRafRef.current !== null) {
        window.cancelAnimationFrame(carouselAnimRafRef.current);
      }
    };
  }, []);

  const scrollCarousel = (direction: 'left' | 'right') => {
    const el = carouselRef.current;
    if (!el) return;
    if (carouselAnimRafRef.current !== null) {
      window.cancelAnimationFrame(carouselAnimRafRef.current);
      carouselAnimRafRef.current = null;
    }
    const startLeft = el.scrollLeft;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const step = Math.max(160, Math.round(el.clientWidth * 0.65));
    const targetLeft = Math.max(
      0,
      Math.min(maxScroll, startLeft + (direction === 'right' ? step : -step))
    );
    const delta = targetLeft - startLeft;
    if (Math.abs(delta) < 1) return;

    if (prefersReducedMotion) {
      el.scrollLeft = targetLeft;
      return;
    }

    const durationMs = 800;
    const startTime = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.scrollLeft = startLeft + delta * eased;
      if (progress < 1) {
        carouselAnimRafRef.current = window.requestAnimationFrame(tick);
      } else {
        carouselAnimRafRef.current = null;
      }
    };
    carouselAnimRafRef.current = window.requestAnimationFrame(tick);
  };

  const activeRotationItem = rotationItems[activeSectorIndex] || null;
  const activeTickerScreen = activeRotationItem?.kind === 'ticker' ? activeRotationItem.data : null;
  const activeSector = activeRotationItem?.kind === 'sector' ? activeRotationItem.data : null;
  const activeItemKey = activeTickerScreen
    ? `ticker:${activeTickerScreen.ticker}`
    : `sector:${activeSector?.name || 'BROAD MARKET'}`;
  const activeItemKeyRef = useRef(activeItemKey);
  activeItemKeyRef.current = activeItemKey;
  const activeSectorName = activeTickerScreen
    ? activeTickerScreen.sectorName || ''
    : activeSector?.name || 'BROAD MARKET';
  const displayEntityName = activeTickerScreen ? activeTickerScreen.companyName : activeSectorName;
  const hasProxyDefined = !activeTickerScreen && SECTORS_WITH_ETF_PROXY.has(activeSectorName);
  const activeEtfSignal = hasProxyDefined ? etfSignals?.signals?.[activeSectorName] || null : null;

  const rawPoints = activeTickerScreen
    ? activeTickerScreen.headlinePoints
    : activeSector
      ? activeSector.headlinePoints
      : sentiment.headlinePoints || [];
  const etfSentimentPoints = useMemo(() => {
    if (activeTickerScreen || !activeEtfSignal?.sentimentHistory?.length) return [];
    return activeEtfSignal.sentimentHistory.map((pt, idx) => ({
      id: `${activeSectorName}-etf-${pt.date}-${idx}`,
      title: `${activeSectorName} ETF Consensus (${pt.date}): ${pt.score}/100`,
      sentiment: (pt.score >= 58 ? 'positive' : pt.score <= 42 ? 'negative' : 'neutral') as HeadlineSentiment,
      rawScore: Math.max(-3, Math.min(3, (pt.score - 50) / (50 / 3))),
    }));
  }, [activeTickerScreen, activeEtfSignal, activeSectorName]);

  const points =
    !activeTickerScreen
      ? etfSentimentPoints
      : rawPoints.length > 0
        ? rawPoints
        : activeTickerScreen?.performance
        ? ([
            { label: '1D', val: activeTickerScreen.performance.return1D },
            { label: '5D', val: activeTickerScreen.performance.return5D },
            { label: '1M', val: activeTickerScreen.performance.return1M },
          ]
            .filter((d): d is { label: string; val: number } => d.val !== null && Number.isFinite(d.val))
            .map((d) => ({
              id: `${activeTickerScreen.ticker}-${d.label}`,
              title: `${activeTickerScreen.ticker} ${d.label}: ${d.val >= 0 ? '+' : ''}${d.val.toFixed(2)}%`,
              sentiment: (d.val > 0.25 ? 'positive' : d.val < -0.25 ? 'negative' : 'neutral') as HeadlineSentiment,
              rawScore: Math.max(-3, Math.min(3, d.val / 3)),
            })))
        : [];
  const chartPoints = points;
  const sentimentHistory = !activeTickerScreen ? activeEtfSignal?.sentimentHistory || [] : [];
  const hologramData = useMemo(() => {
    if (!activeTickerScreen) {
      return sentimentHistory;
    }
    return points.map((pt, idx) => ({
      date: `${idx + 1}`,
      score: Math.round(50 + pt.rawScore * (50 / 3)),
    }));
  }, [activeTickerScreen, sentimentHistory, points]);
  const hasSessionDateLabels =
    !activeTickerScreen && sentimentHistory.length > 0 && chartPoints.length > 0;
  const oldestDateLabel = hasSessionDateLabels
    ? formatSentimentDateLabel(sentimentHistory[0].date)
    : '';
  const newestDateLabel = hasSessionDateLabels
    ? formatSentimentDateLabel(sentimentHistory[sentimentHistory.length - 1].date)
    : '';
  const sessionCountLabel = hasSessionDateLabels
    ? `${chartPoints.length} TRADING ${chartPoints.length === 1 ? 'SESSION' : 'SESSIONS'}`
    : '';

  useEffect(() => {
    if (prefersReducedMotion) {
      setIsSvgReady(true);
      return;
    }
    if (hasCompletedInitialSvgRevealRef.current) {
      return;
    }
    setIsSvgReady(false);
  }, [prefersReducedMotion]);

  const activeNewsScore = activeSector ? activeSector.score : sentiment.score;
  const activeConfidence: SentimentConfidence = activeSector?.confidence || 'INSUFFICIENT';
  const composite = activeTickerScreen
    ? {
        classification: activeTickerScreen.classification,
        score: activeTickerScreen.score,
        etfScore: null,
        newsScore: activeTickerScreen.score,
        etfWeight: 0,
        newsWeight: 1,
        confidence: activeTickerScreen.score !== null ? ('MODERATE' as const) : ('INSUFFICIENT' as const),
        confidenceReason: activeTickerScreen.score !== null
          ? 'Ticker-specific news headline sentiment'
          : 'Insufficient ticker-specific news',
        disagreement: false,
      }
    : computeCompositeSentiment(activeEtfSignal, activeNewsScore, activeConfidence);
  const activeTimeframe = activeSector ? activeSector.timeframeLabel : sentiment.timeframeLabel;
  const posCount = activeSector ? activeSector.positiveCount : sentiment.positiveCount;
  const neuCount = activeSector ? activeSector.neutralCount : sentiment.neutralCount;
  const negCount = activeSector ? activeSector.negativeCount : sentiment.negativeCount;
  const uniqueCount = activeSector ? activeSector.articleCount : sentiment.uniqueClusterCount;
  const pullQuote = activeTickerScreen
    ? activeTickerScreen.pullQuote
    : activeSector?.pullQuote || null;

  useEffect(() => {
    if (onActiveStoryIdChange) {
      onActiveStoryIdChange(pullQuote?.articleId ?? null);
    }
  }, [pullQuote?.articleId, onActiveStoryIdChange]);
  const etNow = getEasternTimeComponents();
  const isWeekend = etNow.dayOfWeek === 0 || etNow.dayOfWeek === 6;
  const isHolidayBg = isUSMarketHoliday(etNow.year, etNow.month, etNow.day);
  const isWeekendBg = !isHolidayBg && isWeekend;
  const outlookLabel = isWeekendBg ? 'WEEKEND READING' : 'DAILY MARKET BRIEF';

  const consensus = !activeTickerScreen ? activeEtfSignal?.consensus : undefined;
  const consensusRows = consensus
    ? Object.entries(consensus.exposureScores).map(([groupKey, groupScore]) => {
        const symbols = (consensus.exposureSymbols?.[groupKey] || []).map((sym) => ({
          symbol: sym,
          score: consensus.etfScores[sym],
        }));
        return {
          groupKey,
          label: formatExposureGroupLabel(groupKey),
          symbols,
          groupScore,
        };
      })
    : [];

  const methodologyTooltipContent = (
    <div className="space-y-2.5 text-[11px] leading-relaxed text-zinc-300 font-mono">
      <div className="text-[10px] tracking-wider text-zinc-400 uppercase">
        {consensus?.benchmarkUsed === 'SPY'
          ? 'ETF RETURNS + RELATIVE STRENGTH VS SPY'
          : 'ETF RETURNS'}
      </div>

      {consensusRows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[380px] table-fixed border-collapse text-left">
            <colgroup>
              <col className="w-[42%]" />
              <col className="w-[38%]" />
              <col className="w-[20%]" />
            </colgroup>
            <thead>
              <tr className="border-b border-[#2a313c] text-[10px] text-zinc-500 uppercase tracking-wider">
                <th className="py-1 pr-3 font-medium whitespace-nowrap">Exposure group</th>
                <th className="py-1 pr-3 font-medium whitespace-nowrap">Constituent ETFs</th>
                <th className="py-1 text-right font-medium whitespace-nowrap">Group score</th>
              </tr>
            </thead>
            <tbody>
              {consensusRows.map((row) => (
                <tr key={row.groupKey} className="border-b border-[#1c2128] last:border-b-0">
                  <td className="py-1 pr-3 text-zinc-200 whitespace-nowrap">{row.label}</td>
                  <td className="py-1 pr-3 text-zinc-400 tabular-nums whitespace-nowrap">
                    {row.symbols.length === 0
                      ? '—'
                      : row.symbols.map((item, idx) => (
                          <React.Fragment key={item.symbol}>
                            {idx > 0 && ', '}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onNavigateGp?.(item.symbol);
                              }}
                              className="font-bold text-zinc-300 hover:text-[#38bdf8] uppercase cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8]/60 rounded px-0.5 -mx-0.5 transition-colors"
                            >
                              {item.symbol}
                            </button>
                            {item.score !== undefined && ` ${item.score}`}
                          </React.Fragment>
                        ))}
                  </td>
                  <td className="py-1 text-right font-bold text-zinc-100 tabular-nums whitespace-nowrap">
                    {row.groupScore}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {composite.score !== null && (
        <div className="border-t border-[#2a313c] pt-2 text-[10px] font-bold tracking-wider uppercase tabular-nums">
          <span className="text-zinc-400">SECTOR CONSENSUS: </span>
          <span className={getClassificationCls(composite.classification)}>
            {composite.score}/100 {composite.classification}
          </span>
        </div>
      )}
    </div>
  );

  const chartWidth = 440;
  const chartHeight = 104;
  const padLeft = 28;
  const padRight = 10;
  const padTop = 10;
  const padBottom = 10;
  const plotWidth = chartWidth - padLeft - padRight;
  const plotHeight = chartHeight - padTop - padBottom;
  const zeroY = padTop + plotHeight / 2;
  const maxAbsScore = 3;

  const activeBgImage = isHolidayBg
    ? holidayImg
    : isWeekendBg
      ? weekendImg
      : TIME_PERIOD_IMAGES[timePeriod];

  const isSectorArticleReady = Boolean(pullQuote) || !isLoading;
  const isPrimaryChartPending = !activeTickerScreen
    ? (etfLoading && !activeEtfSignal) || !headlinesReady || !isSectorArticleReady
    : !headlinesReady && points.length === 0;

  const isHeroFullyReady =
    headlinesReady || sectors.length > 0 || Boolean(pullQuote) || !isLoading;

  useEffect(() => {
    if (prefersReducedMotion) {
      setIsRevealArmed(true);
      return;
    }
    if (isPrimaryChartPending || points.length === 0) {
      setIsRevealArmed(false);
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setIsRevealArmed(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [sectorNavCount, isPrimaryChartPending, points.length, prefersReducedMotion]);

  return (
    <section
      aria-label="Daily Market Sentiment"
      className="w-full border border-[#2a313c] rounded p-4 mb-4 font-mono relative overflow-hidden bg-[#06080c]"
    >
      {/* Centered Monochrome CRT Warm-Up Q Loading Indicator */}
      <div
        aria-hidden={isHeroFullyReady}
        role={isHeroFullyReady ? undefined : 'status'}
        aria-label={isHeroFullyReady ? undefined : 'Loading market sentiment'}
        className={`absolute inset-0 z-20 flex items-center justify-center pointer-events-none ${
          prefersReducedMotion ? '' : 'transition-opacity duration-500'
        } ${isHeroFullyReady ? 'opacity-0' : 'opacity-100'}`}
      >
        {!isHeroFullyReady && !prefersReducedMotion && (
          <style>{`
            @keyframes quorixCrtScan {
              0% { background-position: 0 0; }
              50% { background-position: 0 -24px; }
              100% { background-position: 0 12px; }
            }
            @keyframes quorixCrtFlicker {
              0%, 100% { opacity: 0.55; }
              42% { opacity: 0.7; }
              45% { opacity: 0.45; }
              48% { opacity: 0.68; }
              80% { opacity: 0.52; }
            }
          `}</style>
        )}
        <div className="relative inline-block text-6xl md:text-7xl font-black select-none leading-none">
          <span className="text-zinc-400/55">Q</span>
          {!prefersReducedMotion && !isHeroFullyReady && (
            <span
              aria-hidden="true"
              className="absolute inset-0 text-transparent bg-clip-text"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(to bottom, rgba(244,244,245,0.55) 0px, rgba(244,244,245,0.55) 2px, transparent 2px, transparent 6px)',
                backgroundSize: '100% 24px',
                animation: 'quorixCrtScan 1.1s linear infinite, quorixCrtFlicker 2.8s ease-in-out infinite',
              }}
            >
              Q
            </span>
          )}
        </div>
      </div>
      {/* Calendar-Aware Background Layer (loads only the active image, fades in independently) */}
      <div className="absolute inset-0 pointer-events-none select-none" aria-hidden="true">
        <img
          src={activeBgImage}
          alt=""
          onLoad={() => setIsHeroImageReady(true)}
          onError={() => setIsHeroImageReady(true)}
          className={`absolute inset-0 w-full h-full object-cover object-center ${
            prefersReducedMotion ? '' : 'transition-opacity duration-1000'
          } ${isHeroImageReady ? 'opacity-75' : 'opacity-0'}`}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#06080c]/45 via-[#06080c]/25 to-[#06080c]/55" />
      </div>

      {/* Foreground Content with unified darkened surface */}
      <div className="relative z-10 bg-[#06080c]/75 rounded p-3.5">
        {/* Section Title */}
        <div className="border-b border-[#2a313c] pb-2.5 mb-3 min-h-[38px] flex items-center">
          {sectors.length === 0 && isLoading ? (
            <div className="h-5 w-48 bg-zinc-800/70 rounded animate-pulse" aria-hidden="true" />
          ) : (
            <h2 className="text-lg md:text-xl font-bold tracking-wider uppercase drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)] inline-flex flex-nowrap items-center gap-3">
              <span className="text-white">{displayEntityName}</span>
              <span className="inline-flex items-center gap-1.5">
                <span className={getClassificationCls(composite.classification)}>
                  {composite.classification}
                </span>
                {!activeTickerScreen && consensus && composite.score !== null && (
                  <InfoTooltipIcon
                    label="Market sentiment methodology"
                    title="MARKET SENTIMENT METHODOLOGY"
                    term="QUORIX SENTIMENT"
                    content={methodologyTooltipContent}
                    maxWidth={440}
                    scrollable
                    onOpenChange={setIsTooltipOpen}
                    buttonClassName="text-zinc-400 hover:text-zinc-200 focus:text-zinc-100"
                  />
                )}
              </span>
            </h2>
          )}
        </div>

        <div className="space-y-4">
            {/* Shared Two-Column Content (2/3 Sentiment Panel | 1/3 Sector Observation) */}
            <div
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
              className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center"
            >
              {/* Left 2/3: Sentiment Information */}
              <div className="md:col-span-8 space-y-2.5">

                {/* 2. Sentiment Visualization */}
                <div className="pl-4">
                  <div
                    className={`flex items-baseline gap-2.5 mb-1.5 ${
                      prefersReducedMotion ? '' : 'transition-opacity duration-300'
                    } ${
                      !isPrimaryChartPending && points.length > 0
                        ? 'opacity-100'
                        : 'opacity-0'
                    }`}
                  >
                    <span className="text-xs font-bold text-zinc-400 tracking-wider uppercase">
                      QUORIX SENTIMENT
                    </span>
                    {composite.score !== null && (
                      <span className={`text-xs font-bold tabular-nums ${getClassificationCls(composite.classification)}`}>
                        {composite.score}/100
                      </span>
                    )}
                  </div>
                  <div className="flex items-center">
                    {isPrimaryChartPending ? (
                      <div className="w-full h-[100px] md:h-[110px]" aria-hidden="true" />
                    ) : points.length === 0 ? (
                      <div
                        className={`w-full h-[100px] md:h-[110px] flex items-center justify-center text-xs text-zinc-400 tracking-wider uppercase ${
                          prefersReducedMotion ? '' : 'transition-opacity duration-300'
                        } opacity-100`}
                      >
                        INSUFFICIENT DATA
                      </div>
                    ) : (
                      <HologramSentimentChart
                        data={hologramData}
                        label={activeSectorName}
                        onRevealEnd={() => {
                          hasCompletedInitialSvgRevealRef.current = true;
                          setIsSvgReady(true);
                        }}
                      />
                    )}
                  </div>
                  {hasSessionDateLabels && (
                    <div
                      className={`mt-1 flex items-center justify-between text-[10px] font-mono tabular-nums tracking-wider text-zinc-500 uppercase pl-[6.36%] pr-[2.27%] ${
                        prefersReducedMotion ? '' : 'transition-opacity duration-300'
                      } ${!isPrimaryChartPending && points.length > 0 ? 'opacity-100' : 'opacity-0'}`}
                      data-testid="sentiment-chart-date-labels"
                    >
                      <span>{oldestDateLabel}</span>
                      <span>{sessionCountLabel}</span>
                      <span>{newestDateLabel}</span>
                    </div>
                  )}
                </div>

                {/* Shared alignment wrapper for ETF performance */}
                <div className="pl-4 space-y-2">

                  {/* 3. ETF or Ticker Market Performance Details */}
                  <div
                    className={`${
                      prefersReducedMotion ? '' : 'transition-opacity duration-300'
                    } ${
                      headlinesReady && !(isLoading && points.length === 0)
                        ? 'opacity-100'
                        : 'opacity-0'
                    }`}
                  >
                {activeTickerScreen ? (
                  activeTickerScreen.performanceLoading && !activeTickerScreen.performance ? (
                    <div className="text-xs text-zinc-400">LOADING TICKER DATA...</div>
                  ) : activeTickerScreen.performance ? (
                    <div className="flex flex-wrap items-center gap-4">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onNavigateGp?.(activeTickerScreen.ticker);
                        }}
                        className="text-xs font-bold text-zinc-300 hover:text-[#38bdf8] uppercase cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#38bdf8]/60 rounded px-0.5 -mx-0.5 transition-colors"
                      >
                        {activeTickerScreen.ticker}
                      </button>
                      <div className="flex items-center gap-4 text-xs">
                        <div>
                          <span className="text-xs text-zinc-400 mr-1">1D</span>
                          <span className={`font-bold tabular-nums ${pctColor(activeTickerScreen.performance.return1D)}`}>
                            {formatPct(activeTickerScreen.performance.return1D)}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-zinc-400 mr-1">5D</span>
                          <span className={`font-bold tabular-nums ${pctColor(activeTickerScreen.performance.return5D)}`}>
                            {formatPct(activeTickerScreen.performance.return5D)}
                          </span>
                        </div>
                        <div>
                          <span className="text-xs text-zinc-400 mr-1">1M</span>
                          <span className={`font-bold tabular-nums ${pctColor(activeTickerScreen.performance.return1M)}`}>
                            {formatPct(activeTickerScreen.performance.return1M)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-zinc-400">
                      {activeTickerScreen.ticker} PRICE DATA UNAVAILABLE.
                    </div>
                  )
                ) : !hasProxyDefined ? (
                  <div className="text-xs text-zinc-400">
                    NO DIRECT ETF PROXY FOR THIS THEME.
                  </div>
                ) : etfLoading && !activeEtfSignal ? (
                  <div className="text-xs text-zinc-400">LOADING ETF DATA...</div>
                ) : etfError && !activeEtfSignal ? (
                  <div className="text-xs text-zinc-400">ETF DATA UNAVAILABLE.</div>
                ) : activeEtfSignal ? (
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="inline-flex items-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onNavigateGp?.(activeEtfSignal.primaryEtf);
                        }}
                        className="text-xs font-bold text-zinc-300 hover:text-[#38bdf8] uppercase cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#38bdf8]/60 rounded px-0.5 -mx-0.5 transition-colors"
                      >
                        {activeEtfSignal.primaryEtf}
                      </button>
                      {activeEtfSignal.secondaryEtf && (
                        <>
                          <span className="text-xs font-bold text-zinc-400 mx-1">/</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onNavigateGp?.(activeEtfSignal.secondaryEtf!);
                            }}
                            className="text-xs font-bold text-zinc-300 hover:text-[#38bdf8] uppercase cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#38bdf8]/60 rounded px-0.5 -mx-0.5 transition-colors"
                          >
                            {activeEtfSignal.secondaryEtf}
                          </button>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-4 text-xs">
                      <div>
                        <span className="text-xs text-zinc-400 mr-1">1D</span>
                        <span className={`font-bold tabular-nums ${pctColor(activeEtfSignal.primary.return1D)}`}>
                          {formatPct(activeEtfSignal.primary.return1D)}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-zinc-400 mr-1">5D</span>
                        <span className={`font-bold tabular-nums ${pctColor(activeEtfSignal.primary.return5D)}`}>
                          {formatPct(activeEtfSignal.primary.return5D)}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-zinc-400 mr-1">1M</span>
                        <span className={`font-bold tabular-nums ${pctColor(activeEtfSignal.primary.return1M)}`}>
                          {formatPct(activeEtfSignal.primary.return1M)}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-zinc-400">ETF DATA UNAVAILABLE.</div>
                )}
                  </div>
                </div>
              </div>

              {/* Right 1/3: Sector Observation or Curated Market Wisdom Quote */}
              <div className="md:col-span-4 flex items-center">
                {!prefersReducedMotion && (
                  <style>{`
                    @keyframes quorixArticleReveal {
                      from { clip-path: inset(-12px calc(100% + 12px) -12px -12px); }
                      to { clip-path: inset(-12px -12px -12px -12px); }
                    }
                  `}</style>
                )}
                <div
                  key={`article-nav-${sectorNavCount}`}
                  className="relative h-[146px] md:h-[162px] w-full flex items-center pl-4 pr-2.5 py-2"
                  style={
                    prefersReducedMotion || (!pullQuote && isLoading)
                      ? undefined
                      : isSvgReady
                        ? { animation: 'quorixArticleReveal 1.2s linear forwards' }
                        : { clipPath: 'inset(-12px calc(100% + 12px) -12px -12px)' }
                  }
                >
                  {(pullQuote || !isLoading) &&
                    [
                        {
                          pos: '-top-2 -left-2',
                          lines: [
                            { x1: 2, y1: 2, x2: 14, y2: 2 },
                            { x1: 2, y1: 2, x2: 2, y2: 14 },
                          ],
                        },
                        {
                          pos: '-top-2 right-[-1px]',
                          lines: [
                            { x1: 10, y1: 2, x2: 22, y2: 2 },
                            { x1: 22, y1: 2, x2: 22, y2: 14 },
                          ],
                        },
                        {
                          pos: '-bottom-2 -left-2',
                          lines: [
                            { x1: 2, y1: 10, x2: 2, y2: 22 },
                            { x1: 2, y1: 22, x2: 14, y2: 22 },
                          ],
                        },
                        {
                          pos: '-bottom-2 right-[-1px]',
                          lines: [
                            { x1: 22, y1: 10, x2: 22, y2: 22 },
                            { x1: 10, y1: 22, x2: 22, y2: 22 },
                          ],
                        },
                      ].map(({ pos, lines }) => (
                        <svg
                          key={pos}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.25}
                          aria-hidden="true"
                          className={`pointer-events-none absolute ${pos} w-4 h-4 text-slate-400/55`}
                        >
                          {lines.map((line, idx) => (
                            <line key={idx} {...line} />
                          ))}
                        </svg>
                      ))}
                    {pullQuote ? (
                      <div className="min-w-0">
                        {outlookLabel && (
                          <div className="text-xs font-bold tracking-wider text-zinc-400 uppercase mb-1">
                            {outlookLabel}
                          </div>
                        )}
                        {pullQuote.url ? (
                          <a
                            href={pullQuote.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Read original article: ${pullQuote.text}`}
                            className="block cursor-pointer no-underline text-inherit group"
                          >
                            <p
                              className="text-base md:text-lg text-zinc-100 group-hover:text-[#38bdf8] transition-colors leading-snug xl:leading-relaxed font-normal drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                              style={{ fontFamily: "'IBM Plex Serif', Georgia, serif" }}
                            >
                              <span className="line-clamp-5 xl:line-clamp-4">
                                {formatQuoteWithPunctuation(pullQuote.text)}
                              </span>
                            </p>
                          </a>
                        ) : (
                          <p
                            className="text-base md:text-lg text-zinc-100 leading-snug xl:leading-relaxed font-normal drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                            style={{ fontFamily: "'IBM Plex Serif', Georgia, serif" }}
                          >
                            <span className="line-clamp-5 xl:line-clamp-4">
                              {formatQuoteWithPunctuation(pullQuote.text)}
                            </span>
                          </p>
                        )}
                      </div>
                    ) : !isLoading ? (
                      (() => {
                        const wisdom = pickMarketWisdomQuote(composite.classification, activeSectorIndex);
                        return (
                          <div className="min-w-0">
                            <div className="text-xs font-bold tracking-wider text-zinc-400 uppercase mb-1">
                              MARKET WISDOM
                            </div>
                            <p
                              className="text-base md:text-lg text-zinc-100 leading-snug xl:leading-relaxed font-normal drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                              style={{ fontFamily: "'IBM Plex Serif', Georgia, serif" }}
                            >
                              <span className="line-clamp-5 xl:line-clamp-4">
                                {formatQuoteWithPunctuation(wisdom.text)}
                              </span>
                            </p>
                            <div className="mt-1.5 text-[10px] font-mono tracking-wider text-zinc-400 uppercase">
                              — {wisdom.author}
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <div className="w-full space-y-2" aria-hidden="true">
                        <div className="h-2.5 w-24 bg-zinc-800/70 rounded animate-pulse" />
                        <div className="h-4 w-full bg-zinc-800/60 rounded animate-pulse" />
                        <div className="h-4 w-5/6 bg-zinc-800/60 rounded animate-pulse" />
                      </div>
                    )}
                  </div>
                </div>
            </div>

            {/* Single-Row Horizontal Sector/Theme Carousel (always reserves height to prevent layout shift) */}
            <div
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
              className={`min-h-[34px] flex items-center gap-1.5 ${
                prefersReducedMotion ? '' : 'transition-opacity duration-300'
              } ${sectors.length > 0 ? 'opacity-100' : 'opacity-0'}`}
            >
              {sectors.length > 0 && (
                <>
                <button
                  type="button"
                  onClick={() => scrollCarousel('left')}
                  aria-label="Scroll sectors left"
                  className="shrink-0 p-1.5 rounded bg-[#06080c]/70 backdrop-blur-[2px] border border-[#2a313c] text-zinc-200 hover:text-white hover:border-zinc-500 transition-colors cursor-pointer"
                >
                  <ChevronLeft size={14} />
                </button>

                <div
                  ref={carouselRef}
                  className="flex flex-nowrap items-center gap-2 overflow-x-auto flex-1 min-w-0 scrollbar-none"
                >
                  {sectors.map((sec, idx) => {
                    const isSelected = sec.name === activeSectorName;
                    const { secHasProxy, secEtfSignal, composite: secComposite } =
                      sectorComposites[idx];

  return (
                      <button
                        key={sec.name}
                        ref={(el) => {
                          cardRefs.current[idx] = el;
                        }}
                        type="button"
                        onClick={() => handleSelectSector(idx)}
                        aria-pressed={isSelected}
                        className={`shrink-0 backdrop-blur-[2px] rounded px-3 py-1.5 flex items-center justify-between gap-3 cursor-pointer ${
                          prefersReducedMotion ? '' : 'transition-all duration-300'
                        } ${
                          isSelected
                            ? 'bg-[#38bdf8]/15 border border-[#38bdf8]'
                            : 'bg-[#06080c]/70 border border-[#2a313c] hover:border-zinc-500'
                        }`}
                        style={
                          prefersReducedMotion
                            ? undefined
                            : { transitionDelay: `${idx * 35}ms` }
                        }
                      >
                        <span
                          className={`text-xs font-medium whitespace-nowrap ${
                            isSelected ? 'text-[#38bdf8]' : 'text-zinc-100'
                          }`}
                        >
                          {sec.name}
                        </span>
                        {!headlinesReady || (secHasProxy && etfLoading && !secEtfSignal) ? (
                          <span className="inline-block w-12 h-3 bg-zinc-800/70 rounded animate-pulse" aria-hidden="true" />
                        ) : (
                          <span
                            className={`text-xs font-bold whitespace-nowrap ${getClassificationCls(
                              secComposite.classification
                            )}`}
                          >
                            {secComposite.classification}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => scrollCarousel('right')}
                  aria-label="Scroll sectors right"
                  className="shrink-0 p-1.5 rounded bg-[#06080c]/70 backdrop-blur-[2px] border border-[#2a313c] text-zinc-200 hover:text-white hover:border-zinc-500 transition-colors cursor-pointer"
                >
                  <ChevronRight size={14} />
                </button>
                </>
              )}
            </div>
          </div>
      </div>
    </section>
  );
};
