import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { TerminalTooltip } from './TerminalTooltip';
import { getEasternTimeComponents, isUSMarketHoliday } from '../utils/marketHours';
import {
  computeCompositeSentiment,
  computeIntradayPriceSentiment,
  type CompositeClassification,
  type DailyMarketSentimentResult,
  type HeadlineSentiment,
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
}

type TimeOfDayPeriod = 'morning' | 'noon' | 'afternoon' | 'evening';

const TIME_PERIOD_IMAGES: Record<TimeOfDayPeriod, string> = {
  morning: morningImg,
  noon: noonImg,
  afternoon: afternoonImg,
  evening: eveningImg,
};

const ROTATION_INTERVAL_MS = 20000;
const MANUAL_PAUSE_MS = 30000;

const SECTORS_WITH_ETF_PROXY = new Set([
  'BROAD MARKET',
  'TECHNOLOGY',
  'AI',
  'SEMICONDUCTORS',
  'FINANCIALS',
  'HEALTHCARE',
  'ENERGY',
  'INDUSTRIALS',
  'CONSUMER & RETAIL',
  'CONSUMER STAPLES',
  'UTILITIES',
  'MATERIALS',
  'REAL ESTATE',
  'COMMUNICATION SERVICES',
  'CRYPTO & DIGITAL ASSETS',
  'INTERNATIONAL MARKETS',
  'MACRO & RATES',
  'COMMODITIES',
]);

function getLocalTimePeriod(date: Date = new Date()): TimeOfDayPeriod {
  const hour = date.getHours();
  if (hour >= 5 && hour <= 10) return 'morning';
  if (hour >= 11 && hour <= 13) return 'noon';
  if (hour >= 14 && hour <= 17) return 'afternoon';
  return 'evening';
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

function formatQuoteWithPunctuation(text: string): string {
  const stripped = text.trim().replace(/^["“”]+|["“”]+$/g, '').trim();
  if (!stripped) return stripped;
  if (/[.!?]$/.test(stripped)) return stripped;
  return `${stripped}.`;
}

export const NewsSentimentHero: React.FC<NewsSentimentHeroProps> = ({
  sentiment,
  etfSignals,
  etfLoading = false,
  etfError = false,
  isLoading,
  headlinesReady = true,
  tickerScreens = [],
}) => {
  const [timePeriod, setTimePeriod] = useState<TimeOfDayPeriod>(() => getLocalTimePeriod());
  const [activeSectorIndex, setActiveSectorIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [manualPauseUntil, setManualPauseUntil] = useState(0);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isSvgReady, setIsSvgReady] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  const carouselRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const sectors = sentiment.sectors || [];

  const tickersBySector = new Map<string, TickerSentimentScreenData[]>();
  const unmappedTickers: TickerSentimentScreenData[] = [];
  for (const t of tickerScreens) {
    if (t.sectorName && sectors.some((s) => s.name === t.sectorName)) {
      const list = tickersBySector.get(t.sectorName) || [];
      list.push(t);
      tickersBySector.set(t.sectorName, list);
    } else {
      unmappedTickers.push(t);
    }
  }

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
    if (isLoading || !isSvgReady || rotationItems.length <= 1 || isHovered) {
      return;
    }

    const now = Date.now();
    const remainingPause = Math.max(0, manualPauseUntil - now);
    const delay = remainingPause > 0 ? remainingPause : ROTATION_INTERVAL_MS;

    const timer = window.setTimeout(() => {
      if (!prefersReducedMotion) {
        setIsTransitioning(true);
        window.setTimeout(() => {
          setActiveSectorIndex((prev) => (prev + 1) % rotationItems.length);
          setIsTransitioning(false);
        }, 180);
      } else {
        setActiveSectorIndex((prev) => (prev + 1) % rotationItems.length);
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [isLoading, isSvgReady, rotationItems.length, isHovered, manualPauseUntil, activeSectorIndex, prefersReducedMotion]);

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
    if (!prefersReducedMotion) {
      setIsTransitioning(true);
      window.setTimeout(() => {
        setActiveSectorIndex(idx);
        setIsTransitioning(false);
      }, 150);
    } else {
      setActiveSectorIndex(idx);
    }
  };

  const scrollCarousel = (direction: 'left' | 'right') => {
    const el = carouselRef.current;
    if (!el) return;
    const cRect = el.getBoundingClientRect();
    const edgePad = 6;
    const cards = cardRefs.current.filter((c): c is HTMLButtonElement => c !== null);

    if (direction === 'right') {
      const nextClipped = cards.find((card) => card.getBoundingClientRect().right > cRect.right - 2);
      if (nextClipped) {
        const cardRect = nextClipped.getBoundingClientRect();
        el.scrollTo({
          left: el.scrollLeft + (cardRect.right - cRect.right) + edgePad,
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      }
    } else {
      const prevClipped = [...cards]
        .reverse()
        .find((card) => card.getBoundingClientRect().left < cRect.left + 2);
      if (prevClipped) {
        const cardRect = prevClipped.getBoundingClientRect();
        el.scrollTo({
          left: Math.max(0, el.scrollLeft + (cardRect.left - cRect.left) - edgePad),
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      }
    }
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
  const points =
    rawPoints.length > 0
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

  useEffect(() => {
    if (!headlinesReady) {
      setIsSvgReady(false);
      return;
    }
    if (points.length === 0 || prefersReducedMotion) {
      setIsSvgReady(true);
      return;
    }
    setIsSvgReady(false);
  }, [activeItemKey, headlinesReady, points.length, prefersReducedMotion]);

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
  const etNow = getEasternTimeComponents();
  const isWeekend = etNow.dayOfWeek === 0 || etNow.dayOfWeek === 6;
  const isHolidayBg = isUSMarketHoliday(etNow.year, etNow.month, etNow.day);
  const isWeekendBg = !isHolidayBg && isWeekend;
  const outlookLabel = isWeekendBg ? 'WEEKEND READING' : 'DAILY MARKET BRIEF';

  const methodologyTooltipContent = (
    <div className="space-y-2.5 text-[11px] leading-relaxed text-zinc-300">
      <div className="space-y-1">
        <p>Sentiment is calculated using ETF price performance across multiple funds representing each sector.</p>
        <ul className="space-y-0.5 text-zinc-200 pl-3 list-disc">
          <li><span className="font-semibold text-zinc-100">Bullish:</span> 58–100</li>
          <li><span className="font-semibold text-zinc-100">Neutral:</span> 43–57</li>
          <li><span className="font-semibold text-zinc-100">Bearish:</span> 0–42</li>
        </ul>
      </div>

      <p>Multiple ETFs are evaluated to measure sector-wide performance. Funds with similar exposure are grouped to avoid double-counting.</p>

      <p><span className="font-semibold text-zinc-100">Confidence</span> reflects data availability and agreement among ETF groups.</p>

      <p><span className="font-semibold text-zinc-100">Macro &amp; Rates</span> uses Treasury ETF performance rather than comparison with the S&amp;P 500.</p>

      <div className="border-t border-[#222831] pt-2 space-y-0.5">
        <div className="text-[10px] font-bold tracking-wider text-zinc-100 uppercase">
          CURRENT CALCULATION
        </div>
        <div className="text-zinc-200 space-y-0.5">
          <div>
            Confidence: <span className="font-bold">{composite.confidence}</span>
            {composite.confidenceReason && (
              <span className="text-zinc-400"> — {composite.confidenceReason}</span>
            )}
          </div>
          <div>
            ETF:{' '}
            <span className="font-bold">
              {composite.etfScore !== null
                ? `${composite.etfScore} (${Math.round(composite.etfWeight * 100)}% wt)`
                : 'N/A'}
            </span>
          </div>
        </div>
      </div>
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

  return (
    <section
      aria-label="Daily Market Sentiment"
      className="w-full border border-[#2a313c] rounded p-4 mb-4 font-mono relative overflow-hidden bg-[#06080c]"
    >
      {/* Calendar-Aware Background Layers */}
      <div className="absolute inset-0 pointer-events-none select-none" aria-hidden="true">
        {(Object.keys(TIME_PERIOD_IMAGES) as TimeOfDayPeriod[]).map((period) => (
          <img
            key={period}
            src={TIME_PERIOD_IMAGES[period]}
            alt=""
            className={`absolute inset-0 w-full h-full object-cover object-center ${
              prefersReducedMotion ? '' : 'transition-opacity duration-1000'
            } ${!isHolidayBg && !isWeekendBg && timePeriod === period ? 'opacity-75' : 'opacity-0'}`}
          />
        ))}
        <img
          src={weekendImg}
          alt=""
          className={`absolute inset-0 w-full h-full object-cover object-center ${
            prefersReducedMotion ? '' : 'transition-opacity duration-1000'
          } ${isWeekendBg ? 'opacity-75' : 'opacity-0'}`}
        />
        <img
          src={holidayImg}
          alt=""
          className={`absolute inset-0 w-full h-full object-cover object-center ${
            prefersReducedMotion ? '' : 'transition-opacity duration-1000'
          } ${isHolidayBg ? 'opacity-75' : 'opacity-0'}`}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#06080c]/45 via-[#06080c]/25 to-[#06080c]/55" />
      </div>

      {/* Foreground Content with unified darkened surface */}
      <div className="relative z-10 bg-[#06080c]/75 rounded p-3.5">
        {/* Section Title */}
        <div className="border-b border-[#2a313c] pb-2.5 mb-3">
          <h2 className="text-lg md:text-xl font-bold tracking-wider text-white uppercase drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
            DAILY MARKET SENTIMENT
          </h2>
        </div>

        {isLoading ? (
          <div className="h-[180px] flex items-center justify-center text-xs text-zinc-200 tracking-wider bg-[#06080c]/60 rounded">
            CALCULATING MARKET SENTIMENT...
          </div>
        ) : (
          <div className="space-y-4">
            {/* Shared Two-Column Content (2/3 Sentiment Panel | 1/3 Sector Observation) */}
            <div
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
              className={`grid grid-cols-1 md:grid-cols-12 gap-6 items-center ${
                prefersReducedMotion ? '' : 'transition-opacity duration-350'
              } ${isTransitioning ? 'opacity-25' : 'opacity-100'}`}
            >
              {/* Left 2/3: Sentiment Information */}
              <div className="md:col-span-8 space-y-2.5">
                {/* 1. Sector/Ticker Name + Classification (stationary single-line header) */}
                <div className="pl-4 min-h-[28px] flex items-center">
                  <div className="inline-flex flex-nowrap items-baseline gap-2.5 max-w-full whitespace-nowrap">
                    <span className="text-sm md:text-base font-bold tracking-wider text-zinc-200 uppercase">
                      {displayEntityName}
                    </span>
                    <span
                      className={`text-sm md:text-base font-bold tracking-widest uppercase whitespace-nowrap shrink-0 ${getClassificationCls(
                        composite.classification
                      )}`}
                    >
                      {composite.classification}
                    </span>
                  </div>
                </div>

                {/* 2. Sentiment Visualization */}
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-zinc-400 tracking-wider uppercase [writing-mode:vertical-rl] rotate-180 shrink-0">
                      SENTIMENT
                    </span>
                    {!headlinesReady ? (
                      <div
                        className="w-full h-[100px] md:h-[110px] flex items-center justify-center"
                        role="status"
                        aria-label={`Loading sentiment chart for ${displayEntityName}`}
                      >
                        <div className="w-5 h-5 border-2 border-[#ff9900]/25 border-t-[#ff9900] rounded-full animate-spin" />
                      </div>
                    ) : points.length === 0 ? (
                      <div className="w-full h-[100px] md:h-[110px] flex items-center justify-center text-[11px] text-zinc-500 tracking-wider uppercase">
                        INSUFFICIENT DATA
                      </div>
                    ) : (
                    <svg
                      viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                      className="w-full h-[100px] md:h-[110px] overflow-visible"
                      preserveAspectRatio="none"
                      role="img"
                      aria-label={`Headline sentiment chart for ${activeSectorName}`}
                    >
                      {!prefersReducedMotion && (
                        <defs>
                          <style>{`
                            @keyframes quorixChartReveal {
                              from { width: 0; }
                              to { width: ${chartWidth}px; }
                            }
                          `}</style>
                          <clipPath id={`sentiment-reveal-${activeSectorIndex}-${displayEntityName.replace(/[^a-zA-Z0-9_-]/g, '_')}`}>
                            <rect
                              key={`clip-${activeItemKey}`}
                              x="0"
                              y="0"
                              width={chartWidth}
                              height={chartHeight}
                              style={{
                                animation: 'quorixChartReveal 1.2s linear forwards',
                              }}
                              onAnimationEnd={() => {
                                if (activeItemKeyRef.current === activeItemKey) {
                                  setIsSvgReady(true);
                                }
                              }}
                            />
                          </clipPath>
                        </defs>
                      )}
                      <text x={padLeft - 5} y={padTop + 4} textAnchor="end" fill="#9ca3af" fontSize="10">
                        +
                      </text>
                      <text x={padLeft - 5} y={zeroY + 3} textAnchor="end" fill="#9ca3af" fontSize="10">
                        0
                      </text>
                      <text
                        x={padLeft - 5}
                        y={padTop + plotHeight + 2}
                        textAnchor="end"
                        fill="#9ca3af"
                        fontSize="10"
                      >
                        -
                      </text>

                      <g
                        clipPath={
                          prefersReducedMotion
                            ? undefined
                            : `url(#sentiment-reveal-${activeSectorIndex}-${displayEntityName.replace(/[^a-zA-Z0-9_-]/g, '_')})`
                        }
                      >
                        <line
                          x1={padLeft}
                          y1={zeroY}
                          x2={padLeft + plotWidth}
                          y2={zeroY}
                          stroke="#4b5563"
                          strokeWidth="1"
                          strokeDasharray="4 4"
                        />

                        {chartPoints.map((pt, idx) => {
                        const slotWidth = plotWidth / chartPoints.length;
                        const barWidth = Math.max(3, Math.min(48, slotWidth * 0.62));
                        const cx = padLeft + slotWidth * idx + slotWidth / 2;
                        const normalized = Math.max(-1, Math.min(1, pt.rawScore / maxAbsScore));
                        const barHeight = Math.abs(normalized) * (plotHeight / 2 - 4);
                        const color = getPointColor(pt.sentiment);

                        if (pt.sentiment === 'neutral' || barHeight < 2) {
                          return (
                            <rect
                              key={`${pt.id}-${idx}`}
                              x={cx - barWidth / 2}
                              y={zeroY - 5}
                              width={barWidth}
                              height={10}
                              rx="1"
                              fill={color}
                              opacity="0.85"
                            >
                              <title>{`${pt.title} (NEUTRAL)`}</title>
                            </rect>
                          );
                        }

                        const y = normalized > 0 ? zeroY - barHeight : zeroY;
                        return (
                          <rect
                            key={`${pt.id}-${idx}`}
                            x={cx - barWidth / 2}
                            y={y}
                            width={barWidth}
                            height={barHeight}
                            rx="1"
                            fill={color}
                            opacity="0.92"
                          >
                            <title>{`${pt.title} (${pt.sentiment.toUpperCase()})`}</title>
                          </rect>
                        );
                      })}
                      </g>
                    </svg>
                    )}
                  </div>
                </div>

                {/* Shared alignment wrapper for ETF performance */}
                <div className="pl-4 space-y-2">

                  {/* 3. ETF or Ticker Market Performance Details */}
                  <div>
                {activeTickerScreen ? (
                  activeTickerScreen.performanceLoading && !activeTickerScreen.performance ? (
                    <div className="text-[11px] text-zinc-400">LOADING TICKER DATA...</div>
                  ) : activeTickerScreen.performance ? (
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="text-[11px] font-bold text-zinc-300 uppercase">
                        {activeTickerScreen.ticker}
                      </span>
                      <div className="flex items-center gap-4 text-xs">
                        <div>
                          <span className="text-[10px] text-zinc-500 mr-1">1D</span>
                          <span className={`font-bold tabular-nums ${pctColor(activeTickerScreen.performance.return1D)}`}>
                            {formatPct(activeTickerScreen.performance.return1D)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-zinc-500 mr-1">5D</span>
                          <span className={`font-bold tabular-nums ${pctColor(activeTickerScreen.performance.return5D)}`}>
                            {formatPct(activeTickerScreen.performance.return5D)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-zinc-500 mr-1">1M</span>
                          <span className={`font-bold tabular-nums ${pctColor(activeTickerScreen.performance.return1M)}`}>
                            {formatPct(activeTickerScreen.performance.return1M)}
                          </span>
                        </div>
                        {composite.score !== null && (
                          <TerminalTooltip
                            title="SENTIMENT METHODOLOGY"
                            content={methodologyTooltipContent}
                            maxWidth={340}
                            ariaText="Sentiment methodology and current calculation details"
                          >
                            <div
                              tabIndex={0}
                              className="cursor-help focus:outline-none focus:ring-1 focus:ring-[#38bdf8]/60 rounded px-0.5 -mx-0.5"
                            >
                              <span className="text-[10px] text-zinc-500 mr-1">DMS:</span>
                              <span className="font-bold tabular-nums text-zinc-200">
                                {composite.score}/100
                              </span>
                            </div>
                          </TerminalTooltip>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-zinc-400">
                      {activeTickerScreen.ticker} PRICE DATA UNAVAILABLE.
                    </div>
                  )
                ) : !hasProxyDefined ? (
                  <div className="text-[11px] text-zinc-400">
                    NO DIRECT ETF PROXY FOR THIS THEME.
                  </div>
                ) : etfLoading && !activeEtfSignal ? (
                  <div className="text-[11px] text-zinc-400">LOADING ETF DATA...</div>
                ) : etfError && !activeEtfSignal ? (
                  <div className="text-[11px] text-zinc-400">ETF DATA UNAVAILABLE.</div>
                ) : activeEtfSignal ? (
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="text-[11px] font-bold text-zinc-300 uppercase">
                      {activeEtfSignal.primaryEtf}
                      {activeEtfSignal.secondaryEtf ? ` / ${activeEtfSignal.secondaryEtf}` : ''}
                    </span>
                    <div className="flex items-center gap-4 text-xs">
                      <div>
                        <span className="text-[10px] text-zinc-500 mr-1">1D</span>
                        <span className={`font-bold tabular-nums ${pctColor(activeEtfSignal.primary.return1D)}`}>
                          {formatPct(activeEtfSignal.primary.return1D)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-zinc-500 mr-1">5D</span>
                        <span className={`font-bold tabular-nums ${pctColor(activeEtfSignal.primary.return5D)}`}>
                          {formatPct(activeEtfSignal.primary.return5D)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-zinc-500 mr-1">1M</span>
                        <span className={`font-bold tabular-nums ${pctColor(activeEtfSignal.primary.return1M)}`}>
                          {formatPct(activeEtfSignal.primary.return1M)}
                        </span>
                      </div>
                      {composite.score !== null && (
                        <TerminalTooltip
                          title="SENTIMENT METHODOLOGY"
                          content={methodologyTooltipContent}
                          maxWidth={340}
                          ariaText="Sentiment methodology and current calculation details"
                        >
                          <div
                            tabIndex={0}
                            className="cursor-help focus:outline-none focus:ring-1 focus:ring-[#38bdf8]/60 rounded px-0.5 -mx-0.5"
                          >
                            <span className="text-[10px] text-zinc-500 mr-1">DMS:</span>
                            <span className="font-bold tabular-nums text-zinc-200">
                              {composite.score}/100
                            </span>
                          </div>
                        </TerminalTooltip>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-zinc-400">ETF DATA UNAVAILABLE.</div>
                )}
                  </div>
                </div>
              </div>

              {/* Right 1/3: Sector Observation (hidden when no qualifying article exists) */}
              {pullQuote && (
                <div className="md:col-span-4 flex items-center">
                  <div className="relative h-[140px] md:h-[156px] w-full flex items-center pl-4 pr-2.5 py-2">
                    {[
                      '-top-2 -left-2',
                      '-top-2 -right-2',
                      '-bottom-2 -left-2',
                      '-bottom-2 -right-2',
                    ].map((pos) => (
                      <svg
                        key={pos}
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={1.25}
                        aria-hidden="true"
                        className={`pointer-events-none absolute ${pos} w-4 h-4 text-slate-400/55`}
                      >
                        <line x1="12" y1="2" x2="12" y2="22" />
                        <line x1="2" y1="12" x2="22" y2="12" />
                      </svg>
                    ))}
                    <div className="min-w-0">
                      {outlookLabel && (
                        <div className="text-[10px] font-bold tracking-wider text-zinc-400 uppercase mb-1">
                          {outlookLabel}
                        </div>
                      )}
                      <p
                        className="text-base md:text-lg text-zinc-100 leading-relaxed font-normal drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                        style={{ fontFamily: "'IBM Plex Serif', Georgia, serif" }}
                      >
                        {pullQuote.url ? (
                          <a
                            href={pullQuote.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Read original article: ${pullQuote.text}`}
                            className="flex items-end gap-1.5 cursor-pointer no-underline text-inherit group"
                          >
                            <span className="line-clamp-4 flex-1 min-w-0">
                              {formatQuoteWithPunctuation(pullQuote.text)}
                            </span>
                            <span
                              aria-hidden="true"
                              className="shrink-0 text-xl leading-none text-[#38bdf8] group-hover:text-[#7dd3fc] transition-colors font-mono pb-0.5"
                            >
                              →
                            </span>
                          </a>
                        ) : (
                          <span className="line-clamp-4 block">
                            {formatQuoteWithPunctuation(pullQuote.text)}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Single-Row Horizontal Sector/Theme Carousel */}
            {sectors.length > 0 && (
              <div
                onMouseEnter={() => setIsHovered(true)}
                onMouseLeave={() => setIsHovered(false)}
                className="flex items-center gap-1.5"
              >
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
                  className="flex flex-nowrap items-center gap-2 overflow-x-auto scroll-smooth flex-1 min-w-0 no-scrollbar"
                  style={{ scrollbarWidth: 'none' }}
                >
                  {sectors.map((sec, idx) => {
                    const isSelected = sec.name === activeSectorName;
                    const secHasProxy = SECTORS_WITH_ETF_PROXY.has(sec.name);
                    const secEtfSignal = secHasProxy ? etfSignals?.signals?.[sec.name] || null : null;
                    const secComposite = computeCompositeSentiment(
                      secEtfSignal,
                      sec.score,
                      sec.confidence
                    );
                    return (
                      <button
                        key={sec.name}
                        ref={(el) => {
                          cardRefs.current[idx] = el;
                        }}
                        type="button"
                        onClick={() => handleSelectSector(idx)}
                        aria-pressed={isSelected}
                        className={`snap-start shrink-0 backdrop-blur-[2px] rounded px-3 py-1.5 flex items-center justify-between gap-3 cursor-pointer ${
                          prefersReducedMotion ? '' : 'transition-colors duration-300'
                        } ${
                          isSelected
                            ? 'bg-[#38bdf8]/15 border border-[#38bdf8]'
                            : 'bg-[#06080c]/70 border border-[#2a313c] hover:border-zinc-500'
                        }`}
                      >
                        <span
                          className={`text-xs font-medium whitespace-nowrap ${
                            isSelected ? 'text-[#38bdf8]' : 'text-zinc-100'
                          }`}
                        >
                          {sec.name}
                        </span>
                        <span
                          className={`text-xs font-bold whitespace-nowrap ${getClassificationCls(
                            secComposite.classification
                          )}`}
                        >
                          {secComposite.classification}
                        </span>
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
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
