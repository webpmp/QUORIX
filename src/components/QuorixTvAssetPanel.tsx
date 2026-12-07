import React from 'react';
import type { QuorixTvAsset } from '../server/quorixTvAssetService';

interface QuorixTvAssetPanelProps {
  videoId: string;
  assets: QuorixTvAsset[];
  status: 'loading' | 'ok' | 'unavailable' | 'error';
  message?: string;
  onSelectAsset: (symbol: string) => void;
}

const Sparkline: React.FC<{
  data: number[];
  isPositive: boolean;
  animState: 'waiting' | 'animating' | 'done';
  onAnimationComplete?: () => void;
}> = ({ data, isPositive, animState, onAnimationComplete }) => {
  if (!data || data.length < 2) {
    return <div className="h-7 w-full flex items-center text-[10px] font-mono text-zinc-600">—</div>;
  }

  const width = 180;
  const height = 28;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;

  const points = data.map((val, idx) => {
    const x = (idx / (data.length - 1)) * width;
    const y = height - 2 - ((val - min) / range) * (height - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const strokeColor = isPositive ? '#22c55e' : '#ef4444';
  const tipColor = isPositive ? '#86efac' : '#fca5a5';
  const polylinePoints = points.join(' ');
  const pathD = points.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt}`).join(' ');
  const areaPoints = `0,${height} ${polylinePoints} ${width},${height}`;
  const dataKey = data.map((v) => v.toFixed(4)).join(',');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-7 overflow-visible"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`grad-${isPositive ? 'up' : 'dn'}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <polygon points={areaPoints} fill={`url(#grad-${isPositive ? 'up' : 'dn'})`} />
      <path
        key={animState === 'animating' ? `line-${dataKey}` : 'line-static'}
        d={pathD}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        onAnimationEnd={animState === 'animating' ? onAnimationComplete : undefined}
        style={
          animState === 'waiting'
            ? { strokeDasharray: 300, strokeDashoffset: 300 }
            : animState === 'done'
            ? { strokeDasharray: 300, strokeDashoffset: 0 }
            : undefined
        }
        className={animState === 'animating' ? 'qtv-sparkline-draw' : undefined}
      />
      <circle
        key={animState === 'animating' ? `tip-${dataKey}` : 'tip-static'}
        r="2.2"
        cx="0"
        cy="0"
        fill={tipColor}
        style={{
          offsetPath: `path('${pathD}')`,
          offsetRotate: '0deg',
          filter: `drop-shadow(0 0 3px ${strokeColor})`,
          ...(animState === 'waiting'
            ? { offsetDistance: '0%', opacity: 0 }
            : animState === 'done'
            ? { offsetDistance: '100%', opacity: 0.75 }
            : {}),
        }}
        className={animState === 'animating' ? 'qtv-sparkline-tip' : undefined}
      />
    </svg>
  );
};

function formatPrice(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return '—';
  if (price >= 1000) return `$${price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (price >= 1) return `$${price.toFixed(2)}`;
  return `$${price.toFixed(4)}`;
}

function formatChangePercent(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

export const QuorixTvAssetPanel: React.FC<QuorixTvAssetPanelProps> = ({
  videoId,
  assets,
  status,
  message,
  onSelectAsset,
}) => {
  const lastRenderedKeyRef = React.useRef<Map<string, string>>(new Map());
  const pendingQueueRef = React.useRef<Set<string>>(new Set());
  const [activeSymbol, setActiveSymbol] = React.useState<string | null>(null);
  const initialDelayTimerRef = React.useRef<number | null>(null);

  const getDataKey = (sparkline: number[]) => sparkline.map((v) => v.toFixed(4)).join(',');

  const advanceQueue = React.useCallback(
    (currentAssets: QuorixTvAsset[]) => {
      for (const a of currentAssets) {
        if (pendingQueueRef.current.has(a.symbol)) {
          setActiveSymbol(a.symbol);
          return;
        }
      }
      setActiveSymbol(null);
    },
    []
  );

  // Reset queue when video changes
  React.useEffect(() => {
    lastRenderedKeyRef.current.clear();
    pendingQueueRef.current.clear();
    setActiveSymbol(null);
    if (initialDelayTimerRef.current !== null) {
      window.clearTimeout(initialDelayTimerRef.current);
      initialDelayTimerRef.current = null;
    }
  }, [videoId]);

  // Enqueue any new or updated sparklines in visual top-to-bottom order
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
  return (
    <aside
      aria-label="Identified video assets"
      className="w-full md:w-[220px] lg:w-[240px] md:absolute md:top-0 md:right-0 md:bottom-0 bg-[#070707] border-t md:border-t-0 md:border-l border-[#262626] flex flex-col max-h-[260px] md:max-h-none min-h-0 overflow-hidden"
    >
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
        {status === 'loading' && (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="rounded border border-[#222] bg-[#0d0d0d] p-2.5 animate-pulse space-y-2"
              >
                <div className="flex justify-between">
                  <div className="h-3 w-12 bg-zinc-800 rounded" />
                  <div className="h-3 w-12 bg-zinc-800 rounded" />
                </div>
                <div className="h-5 w-20 bg-zinc-800 rounded" />
                <div className="h-6 w-full bg-zinc-900 rounded" />
              </div>
            ))}
          </div>
        )}

        {(status === 'unavailable' || status === 'error') && (
          <div className="h-full min-h-[120px] flex items-center justify-center p-3 text-center">
            <p className="text-xs font-mono text-zinc-500 leading-relaxed">
              {message || 'No financial assets identified for this video.'}
            </p>
          </div>
        )}

        {status === 'ok' &&
          assets.map((asset, idx) => {
            const isPositive = (asset.changePercent ?? 0) >= 0;
            return (
              <button
                key={`${videoId}:${asset.symbol}`}
                type="button"
                onClick={() => onSelectAsset(asset.symbol)}
                style={{ animationDelay: `${idx * 250}ms` }}
                className="qtv-card-reveal w-full text-left rounded border border-[#222] hover:border-[#3a3a3a] bg-[#0b0b0b] hover:bg-[#121212] p-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-mono font-semibold tracking-wide text-zinc-300">
                    {asset.symbol}
                  </span>
                  <span
                    className={`text-xs font-mono font-medium ${
                      isPositive ? 'text-[#22c55e]' : 'text-[#ef4444]'
                    }`}
                  >
                    {formatChangePercent(asset.changePercent)}
                  </span>
                </div>
                <div className="text-lg font-mono font-bold text-white tracking-tight leading-tight mb-1.5">
                  {asset.price !== null ? (
                    formatPrice(asset.price)
                  ) : (
                    <span className="text-[11px] font-normal text-zinc-500">QUOTE UNAVAILABLE</span>
                  )}
                </div>
                <Sparkline
                  data={asset.sparkline}
                  isPositive={isPositive}
                  animState={
                    activeSymbol === asset.symbol
                      ? 'animating'
                      : lastRenderedKeyRef.current.get(asset.symbol) === getDataKey(asset.sparkline)
                      ? 'done'
                      : 'waiting'
                  }
                  onAnimationComplete={() => handleSparklineComplete(asset.symbol, asset.sparkline)}
                />
              </button>
            );
          })}
      </div>
    </aside>
  );
};
