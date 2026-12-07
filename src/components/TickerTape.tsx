import { useEffect, useState } from 'react';
import { StockData } from '../types';
import { getMarketTimeDetails, getMarketStatusBadgeStyle } from '../utils/marketHours';

export type TapeDisplayMode = 'INDEX_TAPE' | 'WORLD_CLOCKS';

interface TickerTapeProps {
  stocks: Record<string, StockData>;
  onSelectTicker?: (ticker: string) => void;
  mode?: TapeDisplayMode;
  onToggleMode?: () => void;
}

const WORLD_CLOCKS = [
  { label: 'NYC', timeZone: 'America/New_York' },
  { label: 'LON', timeZone: 'Europe/London' },
  { label: 'TYO', timeZone: 'Asia/Tokyo' },
  { label: 'HKG', timeZone: 'Asia/Hong_Kong' },
  { label: 'FRA', timeZone: 'Europe/Berlin' },
  { label: 'CHI', timeZone: 'America/Chicago' },
  { label: 'SHA', timeZone: 'Asia/Shanghai' },
  { label: 'SYD', timeZone: 'Australia/Sydney' },
] as const;

function formatClockTime(date: Date, timeZone: string): string {
  return date.toLocaleTimeString('en-GB', {
    timeZone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
}

const TAPE_ITEMS = [
  { name: 'S&P 500', symbol: 'SPX' },
  { name: 'DOW JONES', symbol: 'DJI' },
  { name: 'NASDAQ', symbol: 'IXIC' },
  { name: 'GOLD (OZ)', symbol: 'GC' },
  { name: 'WTI CRUDE', symbol: 'CL' },
  { name: 'US 10Y BOND', symbol: 'TNX' },
  { name: 'BITCOIN', symbol: 'BTC' }
];

export const getTickerSymbol = (name: string): string => {
  const norm = name.toUpperCase();
  if (norm.includes('S&P') || norm.includes('500')) return 'SPX';
  if (norm.includes('DOW') || norm.includes('JONES')) return 'DJI';
  if (norm.includes('NASDAQ')) return 'IXIC';
  if (norm.includes('GOLD')) return 'GC';
  if (norm.includes('CRUDE') || norm.includes('BRENT') || norm.includes('WTI')) return 'CL';
  if (norm.includes('BOND') || norm.includes('10Y')) return 'TNX';
  if (norm.includes('BITCOIN') || norm.includes('BTC')) return 'BTC';
  return name;
};

export default function TickerTape({
  stocks,
  onSelectTicker,
  mode = 'INDEX_TAPE',
  onToggleMode,
}: TickerTapeProps) {
  const [marketDetails, setMarketDetails] = useState(() => getMarketTimeDetails());
  const [, setTimerValue] = useState<number>(Date.now());
  const [clockNow, setClockNow] = useState<Date>(() => new Date());

  // Force re-renders periodically to clear expired tick flash animations precisely
  useEffect(() => {
    const reRenderInterval = setInterval(() => {
      setTimerValue(Date.now());
    }, 500);

    setMarketDetails(getMarketTimeDetails());

    const marketHoursInterval = setInterval(() => {
      setMarketDetails(getMarketTimeDetails());
    }, 15000);

    return () => {
      clearInterval(reRenderInterval);
      clearInterval(marketHoursInterval);
    };
  }, []);

  // Keep world clocks synchronized and updated once per minute
  useEffect(() => {
    setClockNow(new Date());
    let intervalId: ReturnType<typeof setInterval> | undefined;
    const now = new Date();
    const msUntilNextMinute = (60 - now.getSeconds()) * 1000 - now.getMilliseconds();

    const timeoutId = setTimeout(() => {
      setClockNow(new Date());
      intervalId = setInterval(() => setClockNow(new Date()), 60_000);
    }, Math.max(0, msUntilNextMinute));

    return () => {
      clearTimeout(timeoutId);
      if (intervalId) clearInterval(intervalId);
    };
  }, [mode]);

  const badgeStyle = getMarketStatusBadgeStyle(marketDetails.status);
  const isWorldClocks = mode === 'WORLD_CLOCKS';

  return (
    <div className="bg-[#1a1a1a] border-b border-[#333] select-none text-xs font-mono py-1 px-3 whitespace-nowrap overflow-hidden flex items-center gap-6 text-[#d4d4d4] shadow-inner">
      <div className="flex items-center space-x-2 shrink-0 bg-[#1a1a1a]">
        <button
          type="button"
          onClick={onToggleMode}
          aria-pressed={isWorldClocks}
          aria-label={
            isWorldClocks
              ? 'Switch to INDEX TAPE view'
              : 'Switch to WORLD CLOCKS view'
          }
          title={
            isWorldClocks
              ? 'Click to switch to INDEX TAPE'
              : 'Click to switch to WORLD CLOCKS'
          }
          className={`${badgeStyle.className} cursor-pointer hover:brightness-110 transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white`}
        >
          {isWorldClocks ? 'WORLD CLOCKS' : badgeStyle.text}
        </button>
      </div>
      <div className="flex space-x-6 items-center flex-1 min-w-0 overflow-x-auto overflow-y-hidden scrollbar-none">
        {isWorldClocks
          ? WORLD_CLOCKS.map((clock) => (
              <div
                key={clock.label}
                className="flex items-center space-x-1.5 px-2 py-0.5 rounded shrink-0"
              >
                <span className="text-zinc-400 font-semibold">{clock.label}</span>
                <span className="text-white font-bold tabular-nums">
                  {formatClockTime(clockNow, clock.timeZone)}
                </span>
              </div>
            ))
          : TAPE_ITEMS.map((item) => {
          const stock = stocks[item.symbol];
          if (!stock) return null;

          const hasPrice = stock.price > 0;
          const up = stock.change >= 0;
          const prefix = up ? '+' : '';
          
          let displayPrice = hasPrice
            ? stock.price.toLocaleString('en-US', { 
                minimumFractionDigits: stock.symbol === 'TNX' ? 3 : 2,
                maximumFractionDigits: stock.symbol === 'TNX' ? 3 : 2
              })
            : '--';
          
          if (hasPrice && stock.symbol === 'TNX') {
            displayPrice += '%';
          }

          const displayChange = hasPrice
            ? prefix + stock.change.toLocaleString('en-US', {
                minimumFractionDigits: stock.symbol === 'TNX' ? 3 : 2,
                maximumFractionDigits: stock.symbol === 'TNX' ? 3 : 2
              })
            : '--';

          const displayPercent = hasPrice ? prefix + stock.changePercent.toFixed(2) + '%' : '--';

          // Visual flash indicator for recent state updates
          const now = Date.now();
          const hasFlashedRecently = stock.lastTickTime && (now - stock.lastTickTime < 1500);
          const flashClass = hasFlashedRecently
            ? (stock.lastTickDirection === 'up'
                ? 'bg-emerald-500/25 text-emerald-400 scale-[1.02]'
                : 'bg-rose-500/25 text-rose-400 scale-[1.02]')
            : '';

          return (
            <div
              key={item.symbol}
              onClick={() => onSelectTicker?.(item.symbol)}
              className={`flex items-center space-x-1.5 px-2 py-0.5 rounded cursor-pointer transition-all duration-300 hover:bg-[#333]/50 hover:scale-[1.03] active:scale-[0.97] shrink-0 ${flashClass}`}
              title={`Click to open ${item.name} (${item.symbol}) in GRAPH PRICE`}
              id={`ticker-tape-${item.symbol}`}
            >
              <span className="text-zinc-400 font-semibold">{item.name}</span>
              <span className="text-white font-bold">{displayPrice}</span>
              <span className={`text-xs ${!hasPrice ? 'text-zinc-400' : up ? 'text-emerald-400' : 'text-rose-500'} font-mono`}>
                {hasPrice ? `${displayChange} (${displayPercent})` : '--'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
