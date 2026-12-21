import React from 'react';
import type { QuorixTvAsset } from '../server/quorixTvAssetService';

interface QuorixTvAssetPanelProps {
  videoId: string;
  broadcasterId?: string;
  broadcasterName?: string;
  assets: QuorixTvAsset[];
  status: 'loading' | 'ok' | 'unavailable' | 'error';
  message?: string;
  activeMentionSymbol?: string | null;
  isPlaying?: boolean;
  revealReady?: boolean;
  onSelectAsset: (symbol: string) => void;
}

type Direction = 'up' | 'down' | 'flat';

const ChartTileSvg: React.FC<{
  symbol: string;
  data: number[];
  openPrice?: number | null;
  direction: Direction;
  animState: 'waiting' | 'animating' | 'done';
  onAnimationComplete?: () => void;
}> = ({ symbol, data, openPrice, direction, animState, onAnimationComplete }) => {
  const uid = React.useId().replace(/:/g, '');
  if (!data || data.length < 2) return null;

  const W = 224;
  const H = 56;
  const PAD_R = 12;
  const PAD_Y = 10;
  const CHART_PCT = 50;
  const refOpen =
    typeof openPrice === 'number' && Number.isFinite(openPrice) ? openPrice : data[0];

  const allValues = [...data, refOpen];
  const min = Math.min(...allValues);
  const max = Math.max(...allValues);
  const range = max - min;

  const mapX = (idx: number) => (idx / (data.length - 1)) * (W - PAD_R);
  const mapY = (val: number) =>
    range === 0 ? H / 2 : PAD_Y + (1 - (val - min) / range) * (H - PAD_Y * 2);

  const points = data.map((val, idx) => `${mapX(idx).toFixed(1)},${mapY(val).toFixed(1)}`);

  const openY = mapY(refOpen);
  const lastX = mapX(data.length - 1);
  const lastY = mapY(data[data.length - 1]);

  const strokeColor =
    direction === 'up' ? '#22c55e' : direction === 'down' ? '#ef4444' : '#a1a1aa';
  const dotInnerColor =
    direction === 'up' ? '#86efac' : direction === 'down' ? '#fca5a5' : '#a1a1aa';

  const polylinePoints = points.join(' ');
  const pathD = points.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt}`).join(' ');
  const areaPoints = `${mapX(0).toFixed(1)},${H} ${polylinePoints} ${lastX.toFixed(1)},${H}`;
  const dataKey = data.map((v) => v.toFixed(4)).join(',');
  const gradId = `qtv-grad-${symbol.replace(/[^a-zA-Z0-9_-]/g, '')}-${uid}`;

  React.useEffect(() => {
    if (animState !== 'animating' || !onAnimationComplete) return;
    const timer = window.setTimeout(() => {
      onAnimationComplete();
    }, 650);
    return () => window.clearTimeout(timer);
  }, [animState, dataKey, onAnimationComplete]);

  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ height: `${CHART_PCT}%` }}
        className="absolute bottom-0 left-0 w-full pointer-events-none"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.38" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Subtle horizontal grid lines */}
        <line x1="0" y1="18" x2={W} y2="18" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
        <line x1="0" y1="36" x2={W} y2="36" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

        {/* Dashed open / previous-close reference line */}
        <line
          x1="0"
          y1={openY.toFixed(1)}
          x2={W}
          y2={openY.toFixed(1)}
          stroke="rgba(161,161,170,0.5)"
          strokeWidth="1"
          strokeDasharray="4 4"
        />

        {/* Area fill */}
        <polygon points={areaPoints} fill={`url(#${gradId})`} />

        {/* Main line */}
        <path
          key={animState === 'animating' ? `line-${dataKey}` : 'line-static'}
          d={pathD}
          pathLength={1}
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          onAnimationEnd={animState === 'animating' ? onAnimationComplete : undefined}
          style={
            animState === 'waiting'
              ? { strokeDasharray: 1, strokeDashoffset: 1 }
              : animState === 'done'
              ? { strokeDasharray: 1, strokeDashoffset: 0 }
              : undefined
          }
          className={animState === 'animating' ? 'qtv-sparkline-draw' : undefined}
        />

        {/* Traveling tip during draw animation */}
        {animState === 'animating' && (
          <g
            key={`tip-${dataKey}`}
            style={{
              offsetPath: `path('${pathD}')`,
              offsetRotate: '0deg',
            }}
            className="qtv-sparkline-tip"
          >
            <circle r="7" cx="0" cy="0" fill={strokeColor} fillOpacity="0.25" />
            <circle r="3" cx="0" cy="0" fill={dotInnerColor} />
          </g>
        )}
        {/* Subtle endpoint ripple after line-drawing completes */}
        {animState === 'done' && (
          <g key={`ripple-${dataKey}`}>
            <circle
              cx={lastX}
              cy={lastY}
              r="2.5"
              fill="none"
              stroke={strokeColor}
              strokeWidth="1"
              className="qtv-endpoint-ripple qtv-endpoint-ripple-1"
            />
            <circle
              cx={lastX}
              cy={lastY}
              r="2.5"
              fill="none"
              stroke={strokeColor}
              strokeWidth="1"
              className="qtv-endpoint-ripple qtv-endpoint-ripple-2"
            />
            <circle
              cx={lastX}
              cy={lastY}
              r="2.5"
              fill="none"
              stroke={strokeColor}
              strokeWidth="1"
              className="qtv-endpoint-ripple qtv-endpoint-ripple-3"
            />
          </g>
        )}
      </svg>

      {/* Circular HTML end dot (un-stretched at any sidebar width) */}
      {animState === 'done' && (
        <div
          aria-hidden="true"
          className="absolute pointer-events-none"
          style={{
            left: `${(lastX / W) * 100}%`,
            top: `${100 - CHART_PCT + (lastY / H) * CHART_PCT}%`,
            transform: 'translate(-50%, -50%)',
          }}
        >
          <div
            className="w-[14px] h-[14px] rounded-full flex items-center justify-center"
            style={{ backgroundColor: `${strokeColor}40` }}
          >
            <div
              className="w-[6px] h-[6px] rounded-full"
              style={{ backgroundColor: dotInnerColor }}
            />
          </div>
        </div>
      )}
    </>
  );
};

function formatPrice(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return '—';
  if (price >= 1000) {
    return `$${price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (price >= 1) return `$${price.toFixed(2)}`;
  return `$${price.toFixed(4)}`;
}

const TickerChartTile: React.FC<{
  videoId: string;
  asset: QuorixTvAsset;
  idx: number;
  animState: 'waiting' | 'animating' | 'done';
  isRevealed: boolean;
  isActiveMention?: boolean;
  onAnimationComplete: () => void;
  onSelectAsset: (symbol: string) => void;
}> = ({ videoId, asset, animState, isRevealed, isActiveMention = false, onAnimationComplete, onSelectAsset }) => {
  const prevPriceRef = React.useRef<number | null>(asset.price);
  const [tickClass, setTickClass] = React.useState<string>('');

  React.useEffect(() => {
    if (
      prevPriceRef.current !== null &&
      asset.price !== null &&
      asset.price !== prevPriceRef.current
    ) {
      setTickClass(asset.price > prevPriceRef.current ? 'qtv-tick-up' : 'qtv-tick-down');
      const timer = window.setTimeout(() => setTickClass(''), 620);
      prevPriceRef.current = asset.price;
      return () => window.clearTimeout(timer);
    }
    prevPriceRef.current = asset.price;
  }, [asset.price]);

  const pct = asset.changePercent;
  const direction: Direction =
    pct === null || !Number.isFinite(pct) || pct === 0 ? 'flat' : pct > 0 ? 'up' : 'down';

  const cardStyle: React.CSSProperties =
    direction === 'up'
      ? {
          opacity: isRevealed ? 1 : 0,
          borderColor: '#14261a',
          background:
            'radial-gradient(120% 110% at 100% 0%, rgba(34,197,94,0.26) 0%, rgba(34,197,94,0.07) 45%, #0b0b0b 80%)',
        }
      : direction === 'down'
      ? {
          opacity: isRevealed ? 1 : 0,
          borderColor: '#2a1515',
          background:
            'radial-gradient(120% 110% at 100% 100%, rgba(239,68,68,0.28) 0%, rgba(239,68,68,0.08) 45%, #0b0b0b 80%)',
        }
      : {
          opacity: isRevealed ? 1 : 0,
          borderColor: '#262626',
          background:
            'radial-gradient(120% 110% at 100% 50%, rgba(161,161,170,0.14) 0%, rgba(161,161,170,0.04) 45%, #0b0b0b 80%)',
        };

  const pillStyle: React.CSSProperties =
    direction === 'up'
      ? { color: '#4ade80', backgroundColor: 'rgba(34,197,94,0.18)' }
      : direction === 'down'
      ? { color: '#f87171', backgroundColor: 'rgba(239,68,68,0.18)' }
      : { color: '#a1a1aa', backgroundColor: 'rgba(161,161,170,0.14)' };

  const arrow = direction === 'up' ? '▲ ' : direction === 'down' ? '▼ ' : '';
  const absPct = pct !== null && Number.isFinite(pct) ? `${Math.abs(pct).toFixed(2)}%` : '—';

  return (
    <button
      key={`${videoId}:${asset.symbol}`}
      type="button"
      onClick={() => onSelectAsset(asset.symbol)}
      aria-current={isActiveMention ? 'true' : undefined}
      style={cardStyle}
      className={`relative w-full aspect-[2.8/1] rounded-[4px] border overflow-hidden text-left cursor-pointer transition-[opacity,filter,transform] duration-[400ms] ease-out motion-reduce:transition-none hover:brightness-110 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500 ${
        isActiveMention ? 'bg-[#0c1622]/60' : ''
      }`}
    >
      <ChartTileSvg
        symbol={asset.symbol}
        data={asset.sparkline}
        openPrice={
          asset.price !== null && asset.change !== null ? asset.price - asset.change : undefined
        }
        direction={direction}
        animState={animState}
        onAnimationComplete={onAnimationComplete}
      />

      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[55%] pointer-events-none"
        style={{
          background: 'linear-gradient(to bottom, rgba(11,11,11,0.55), rgba(11,11,11,0))',
        }}
      />

      <div className="relative z-10 flex justify-between items-start gap-2 px-[12px] pt-[8px] pr-[10px]">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-mono font-semibold tracking-wide text-zinc-200 leading-none mb-1 truncate">
            {asset.symbol}
          </div>
          <div
            style={{ textShadow: '0 1px 6px rgba(0,0,0,0.6)' }}
            className={`inline-block max-w-full whitespace-nowrap rounded-[2px] px-0.5 -mx-0.5 text-xl font-mono font-semibold tabular-nums text-white leading-[1.2] ${tickClass}`}
          >
            {formatPrice(asset.price)}
          </div>
        </div>

        <span
          style={pillStyle}
          className="text-xs font-mono tabular-nums px-1.5 py-0.5 rounded-[3px] leading-none shrink-0 min-w-[62px] text-right whitespace-nowrap"
        >
          {arrow}
          {absPct}
        </span>
      </div>
    </button>
  );
};

interface NetworkGeometricPalette {
  primary: string;
  secondary: string;
  primaryOpacity?: number;
}

const DEFAULT_GEOMETRIC_PALETTE: NetworkGeometricPalette = {
  primary: '#1e293b',
  secondary: '#0f172a',
  primaryOpacity: 0.12,
};

const NETWORK_GEOMETRIC_PALETTES: Record<string, NetworkGeometricPalette> = {
  'cnbc television': { primary: '#001E5A', secondary: '#0076FF', primaryOpacity: 0.13 },
  'cnbc': { primary: '#001E5A', secondary: '#0076FF', primaryOpacity: 0.13 },
  'bloomberg television': { primary: '#3A18A4', secondary: '#6B52CC', primaryOpacity: 0.13 },
  'bloomberg': { primary: '#3A18A4', secondary: '#6B52CC', primaryOpacity: 0.13 },
  'reuters': { primary: '#18191B', secondary: '#FF8000', primaryOpacity: 0.09 },
  'yahoo finance': { primary: '#121318', secondary: '#6000D3', primaryOpacity: 0.11 },
  'schwab network': { primary: '#04247B', secondary: '#009DDB', primaryOpacity: 0.11 },
  'schwab': { primary: '#04247B', secondary: '#009DDB', primaryOpacity: 0.11 },
  'fox business': { primary: '#002654', secondary: '#C8102E', primaryOpacity: 0.13 },
  'bnn bloomberg': { primary: '#111317', secondary: '#D91A2A', primaryOpacity: 0.10 },
  'bloomberg tech': { primary: '#00B5D8', secondary: '#008B9E', primaryOpacity: 0.13 },
  'financial times': { primary: '#1A1A1A', secondary: '#990F3D', primaryOpacity: 0.12 },
  'the wall street journal': { primary: '#111111', secondary: '#016392', primaryOpacity: 0.12 },
  'wsj news': { primary: '#16181D', secondary: '#C72E29', primaryOpacity: 0.12 },
  'the economist': { primary: '#181A1F', secondary: '#E3120B', primaryOpacity: 0.10 },
  "investor's business daily": { primary: '#002B54', secondary: '#0066B2', primaryOpacity: 0.13 },
  'investors business daily': { primary: '#002B54', secondary: '#0066B2', primaryOpacity: 0.13 },
  'cnbc international': { primary: '#001E5A', secondary: '#0076FF', primaryOpacity: 0.13 },
  'cnbc international live': { primary: '#001E5A', secondary: '#D0021B', primaryOpacity: 0.13 },
  'cnbc tv18': { primary: '#08183A', secondary: '#005594', primaryOpacity: 0.14 },
  "barron's": { primary: '#142B45', secondary: '#FFFFFF', primaryOpacity: 0.13 },
  'barrons': { primary: '#142B45', secondary: '#FFFFFF', primaryOpacity: 0.13 },
  'nyse': { primary: '#71C5E8', secondary: '#0F364A', primaryOpacity: 0.13 },
  'nasdaq': { primary: '#0092BC', secondary: '#08062A', primaryOpacity: 0.13 },
  'morningstar': { primary: '#EA293C', secondary: '#0F3D7C', primaryOpacity: 0.13 },
};

export function getNetworkGeometricPalette(
  broadcasterId?: string,
  broadcasterName?: string
): NetworkGeometricPalette {
  const candidates = [broadcasterName, broadcasterId]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => v.trim().toLowerCase().replace(/[_-]+/g, ' '));

  for (const key of candidates) {
    if (NETWORK_GEOMETRIC_PALETTES[key]) {
      return NETWORK_GEOMETRIC_PALETTES[key];
    }
  }
  return DEFAULT_GEOMETRIC_PALETTE;
}

export const QuorixTvAssetPanel: React.FC<QuorixTvAssetPanelProps> = ({
  videoId,
  broadcasterId,
  broadcasterName,
  assets,
  status,
  message,
  activeMentionSymbol,
  isPlaying = true,
  revealReady = true,
  onSelectAsset,
}) => {
  const [revealedCount, setRevealedCount] = React.useState<number>(0);

  React.useEffect(() => {
    setRevealedCount(0);
  }, [videoId]);

  React.useEffect(() => {
    if (!revealReady || status !== 'ok' || assets.length === 0) {
      setRevealedCount(0);
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      setRevealedCount(assets.length);
      return;
    }
    let intervalId: number | null = null;
    const pauseTimer = window.setTimeout(() => {
      setRevealedCount((prev) => (prev < assets.length ? prev + 1 : prev));
      intervalId = window.setInterval(() => {
        setRevealedCount((prev) => {
          if (prev >= assets.length) {
            if (intervalId !== null) window.clearInterval(intervalId);
            return prev;
          }
          return prev + 1;
        });
      }, 750);
    }, 750);

    return () => {
      window.clearTimeout(pauseTimer);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [revealReady, status, assets.length, videoId]);
  const lastRenderedKeyRef = React.useRef<Map<string, string>>(new Map());
  const pendingQueueRef = React.useRef<Set<string>>(new Set());
  const [activeSymbol, setActiveSymbol] = React.useState<string | null>(null);
  const initialDelayTimerRef = React.useRef<number | null>(null);
  const listContainerRef = React.useRef<HTMLDivElement | null>(null);
  const [capacity, setCapacity] = React.useState<number>(4);
  const [groupIndex, setGroupIndex] = React.useState<number>(0);
  const [mentionPulseSymbol, setMentionPulseSymbol] = React.useState<string | null>(null);
  const ROTATION_INTERVAL_MS = 30_000;

  const isDevTestFixtureActive =
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).get('qtvTestTickers') === '1' ||
      window.localStorage.getItem('__qtv_test_tickers') === '1');

  const effectiveAssets: QuorixTvAsset[] = React.useMemo(() => {
    if (!isDevTestFixtureActive) return assets;
    const testSymbols = ['AAPL', 'NVDA', 'TSLA', 'AMD', 'MSFT', 'META', 'AMZN', 'GOOGL'];
    return testSymbols.map((sym, i) => ({
      symbol: sym,
      name: `${sym} [TEST FIXTURE]`,
      category: 'STOCK' as const,
      relevance: 'PRIMARY' as const,
      price: 100 + i * 15,
      change: i % 2 === 0 ? 1.25 : -0.85,
      changePercent: i % 2 === 0 ? 1.15 : -0.75,
      sparkline: [98 + i, 99 + i, 100 + i, 101 + i, 100 + i * 15],
    }));
  }, [isDevTestFixtureActive, assets]);

  const effectiveStatus = isDevTestFixtureActive ? 'ok' : status;

  React.useEffect(() => {
    const el = listContainerRef.current;
    if (!el) return;
    const measure = () => {
      const style = window.getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft || '0') + parseFloat(style.paddingRight || '0');
      const padY = parseFloat(style.paddingTop || '0') + parseFloat(style.paddingBottom || '0');
      const innerW = el.clientWidth - padX;
      const innerH = el.clientHeight - padY;
      if (innerW <= 0 || innerH <= 0) return;
      const cardH = innerW / 2.8;
      const gap = 6;
      const nextCap = Math.max(1, Math.floor((innerH + gap) / (cardH + gap)));
      setCapacity((prev) => (prev === nextCap ? prev : nextCap));
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  React.useEffect(() => {
    setGroupIndex(0);
    setMentionPulseSymbol(null);
  }, [videoId]);

  const MAX_VISIBLE_CARDS = 4;
  const totalGroups =
    effectiveStatus === 'ok' && effectiveAssets.length > MAX_VISIBLE_CARDS
      ? Math.ceil(effectiveAssets.length / MAX_VISIBLE_CARDS)
      : 1;

  React.useEffect(() => {
    setGroupIndex((prev) => (prev >= totalGroups ? 0 : prev));
  }, [totalGroups]);

  React.useEffect(() => {
    if (!isPlaying || totalGroups <= 1 || effectiveStatus !== 'ok') return;
    const timer = window.setInterval(() => {
      setGroupIndex((prev) => (prev + 1) % totalGroups);
    }, ROTATION_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isPlaying, totalGroups, effectiveStatus, videoId]);

  React.useEffect(() => {
    if (!activeMentionSymbol || effectiveStatus !== 'ok') {
      setMentionPulseSymbol(null);
      return;
    }
    const idx = effectiveAssets.findIndex((a) => a.symbol === activeMentionSymbol);
    if (idx !== -1) {
      const targetGroup = Math.floor(idx / capacity);
      setGroupIndex((prev) => (prev === targetGroup ? prev : targetGroup));
    }
    setMentionPulseSymbol(activeMentionSymbol);
    const t = window.setTimeout(() => {
      setMentionPulseSymbol((prev) => (prev === activeMentionSymbol ? null : prev));
    }, 1500);
    return () => window.clearTimeout(t);
  }, [activeMentionSymbol, effectiveAssets, capacity, effectiveStatus]);

  const visibleAssets =
    effectiveStatus === 'ok' && effectiveAssets.length > MAX_VISIBLE_CARDS
      ? effectiveAssets.slice(
          groupIndex * MAX_VISIBLE_CARDS,
          groupIndex * MAX_VISIBLE_CARDS + MAX_VISIBLE_CARDS
        )
      : effectiveAssets;

  const getDataKey = (sparkline: number[]) => sparkline.map((v) => v.toFixed(4)).join(',');

  const advanceQueue = React.useCallback((currentAssets: QuorixTvAsset[]) => {
    for (const a of currentAssets) {
      if (pendingQueueRef.current.has(a.symbol)) {
        setActiveSymbol(a.symbol);
        return;
      }
    }
    setActiveSymbol(null);
  }, []);

  React.useEffect(() => {
    lastRenderedKeyRef.current.clear();
    pendingQueueRef.current.clear();
    setActiveSymbol(null);
    if (initialDelayTimerRef.current !== null) {
      window.clearTimeout(initialDelayTimerRef.current);
      initialDelayTimerRef.current = null;
    }
  }, [videoId]);

  React.useEffect(() => {
    if (status !== 'ok' || assets.length === 0) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      for (const a of assets) {
        if (a.sparkline.length >= 2) {
          lastRenderedKeyRef.current.set(a.symbol, getDataKey(a.sparkline));
        }
      }
      pendingQueueRef.current.clear();
      setActiveSymbol(null);
      return;
    }

    const activeSet = new Set(assets.map((a) => a.symbol));
    for (const sym of Array.from(pendingQueueRef.current)) {
      if (!activeSet.has(sym)) pendingQueueRef.current.delete(sym);
    }

    const isInitialLoad = lastRenderedKeyRef.current.size === 0;
    for (const a of assets) {
      if (a.sparkline.length < 2) continue;
      const key = getDataKey(a.sparkline);
      if (lastRenderedKeyRef.current.get(a.symbol) !== key) {
        pendingQueueRef.current.add(a.symbol);
      }
    }

    if (activeSymbol === null && pendingQueueRef.current.size > 0) {
      if (isInitialLoad) {
        if (initialDelayTimerRef.current !== null) {
          window.clearTimeout(initialDelayTimerRef.current);
        }
        initialDelayTimerRef.current = window.setTimeout(() => {
          initialDelayTimerRef.current = null;
          advanceQueue(assets);
        }, 500);
      } else {
        advanceQueue(assets);
      }
    }
  }, [assets, status, activeSymbol, advanceQueue]);

  const handleSparklineComplete = React.useCallback(
    (symbol: string, sparkline: number[]) => {
      const key = getDataKey(sparkline);
      lastRenderedKeyRef.current.set(symbol, key);
      pendingQueueRef.current.delete(symbol);
      advanceQueue(assets);
    },
    [assets, advanceQueue]
  );

  const palette = getNetworkGeometricPalette(broadcasterId, broadcasterName);
  const primaryOpacity = palette.primaryOpacity ?? 0.12;

  return (
    <aside
      aria-label="Identified video assets"
      className="relative w-full md:w-[220px] lg:w-[240px] md:absolute md:top-0 md:right-0 md:bottom-0 bg-[#080D14] border-t md:border-t-0 md:border-l border-[#1a2230] flex flex-col max-h-[260px] md:max-h-none min-h-0 overflow-hidden"
    >
      {/* Angular broadcast geometric background */}
      <svg
        aria-hidden="true"
        viewBox="0 0 240 600"
        preserveAspectRatio="none"
        className="pointer-events-none select-none absolute inset-0 w-full h-full z-0"
      >
        {/* Primary brand-colored angular plane */}
        <polygon
          points="0,330 240,195 240,600 0,600"
          fill={palette.primary}
          fillOpacity={primaryOpacity}
        />
        {/* Secondary contrasting angular plane */}
        <polygon
          points="55,600 240,295 240,600"
          fill={palette.secondary}
          fillOpacity="0.08"
        />
        {/* Narrow diagonal accent edge */}
        <polygon
          points="0,330 240,195 240,204 0,339"
          fill={palette.primary}
          fillOpacity="0.10"
        />
      </svg>

      <div ref={listContainerRef} className="relative z-10 flex-1 min-h-0 overflow-hidden p-2 space-y-1.5">
        {effectiveStatus === 'loading' && (
          <div className="space-y-1.5">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="relative w-full aspect-[2.8/1] rounded-[4px] border border-dashed border-[#2a2a2a] bg-[#0b0b0b] p-[9px_10px_9px_12px] animate-pulse flex flex-col justify-between"
              >
                <div className="flex justify-between items-start">
                  <div className="space-y-1.5">
                    <div className="h-3 w-10 bg-[#1c1c1c] rounded-[2px]" />
                    <div className="h-5 w-20 bg-[#1c1c1c] rounded-[2px]" />
                  </div>
                  <div className="h-4 w-12 bg-[#1c1c1c] rounded-[2px]" />
                </div>
                <div className="h-5 w-full bg-[#1c1c1c] rounded-[2px]" />
              </div>
            ))}
          </div>
        )}

        {(effectiveStatus === 'unavailable' || effectiveStatus === 'error') && (
          <div className="h-full min-h-[120px] flex items-center justify-center p-3 text-center">
            <p className="text-xs font-mono text-zinc-400 leading-relaxed">
              No financial assets identified for this video.
            </p>
          </div>
        )}

        {effectiveStatus === 'ok' &&
          visibleAssets.map((asset, idx) => (
            <TickerChartTile
              key={`${videoId}:${asset.symbol}`}
              videoId={videoId}
              asset={asset}
              isRevealed={idx < revealedCount}
              animState={
                activeSymbol === asset.symbol
                  ? 'animating'
                  : lastRenderedKeyRef.current.get(asset.symbol) === getDataKey(asset.sparkline)
                  ? 'done'
                  : 'waiting'
              }
              onAnimationComplete={() => handleSparklineComplete(asset.symbol, asset.sparkline)}
              isActiveMention={mentionPulseSymbol === asset.symbol}
              onSelectAsset={onSelectAsset}
            />
          ))}
      </div>
    </aside>
  );
};
