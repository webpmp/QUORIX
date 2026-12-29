import React from 'react';
import { NewsItem } from '../types';
import NewsPaywallBadge from './NewsPaywallBadge';
import { isNewsItemPaywalled } from '../utils/newsPaywall';
import { cleanHeadline, cleanSummary, formatDisplayTime } from './NewsCard';

export interface NewsRowProps {
  item: NewsItem;
  variant?: 'row' | 'wire';
  showPrimaryTicker?: boolean;
  primaryTicker?: string;
  showSummary?: boolean;
  showTickerChips?: boolean;
  relatedTickers?: string[];
  onSelectTicker?: (ticker: string) => void;
  className?: string;
}

const MAX_VISIBLE_TICKERS = 3;

export const NewsRow: React.FC<NewsRowProps> = ({
  item,
  variant = 'row',
  showPrimaryTicker = false,
  primaryTicker,
  showSummary = true,
  showTickerChips = true,
  relatedTickers = [],
  onSelectTicker,
  className = '',
}) => {
  const displayTime = formatDisplayTime(item.publishedAt || item.time);
  const cleanedTitle = cleanHeadline(item.title, item.source);
  const paywalled = isNewsItemPaywalled(item);
  const rawSummary =
    item.content ||
    (item as { summary?: string; description?: string; snippet?: string }).summary ||
    (item as { description?: string }).description ||
    (item as { snippet?: string }).snippet;
  const cleanedItemSummary = showSummary ? cleanSummary(rawSummary, cleanedTitle) : '';
  const visibleTickers = showTickerChips
    ? (primaryTicker && primaryTicker !== 'MARKET'
        ? relatedTickers.filter((t) => t !== primaryTicker)
        : relatedTickers
      ).slice(0, MAX_VISIBLE_TICKERS)
    : [];
  const labelTicker = primaryTicker && primaryTicker.trim() ? primaryTicker.trim() : 'MARKET';
  const isMarketFallback = labelTicker === 'MARKET';

  const renderPrimaryTicker = (extraClassName = '') =>
    isMarketFallback ? (
      <span className={`text-zinc-400 font-semibold tracking-wide uppercase ${extraClassName}`.trim()}>
        MARKET
      </span>
    ) : (
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (onSelectTicker) {
            onSelectTicker(labelTicker);
          }
        }}
        aria-label={`Filter news by ${labelTicker}`}
        className={`bg-transparent border-0 p-0 font-semibold tracking-wide text-[#ff9900] hover:text-[#38bdf8] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] rounded-xs cursor-pointer transition-colors text-left ${extraClassName}`.trim()}
      >
        {labelTicker}
      </button>
    );

  if (variant === 'wire') {
    return (
      <article
        className={`border-b border-[#1f2329] py-2 flex items-baseline gap-2 font-mono text-xs min-w-0 ${className}`.trim()}
      >
        <span className="w-16 shrink-0 text-zinc-400 tabular-nums whitespace-nowrap">
          {displayTime}
        </span>
        {showPrimaryTicker && (
          <span className="w-14 shrink-0 truncate">
            {renderPrimaryTicker('truncate block max-w-full')}
          </span>
        )}
        <div className="flex items-baseline gap-1 min-w-0 flex-1">
          <a
            href={item.url || 'https://www.reuters.com'}
            target="_blank"
            rel="noopener noreferrer"
            title={cleanedTitle}
            className="text-zinc-100 hover:text-[#38bdf8] text-sm leading-[1.4] font-serif font-normal no-underline truncate min-w-0"
          >
            {cleanedTitle}
          </a>
          {paywalled && <NewsPaywallBadge className="shrink-0" />}
        </div>
      </article>
    );
  }

  return (
    <article
      className={`border-b border-[#1f2329] py-3 flex flex-col gap-1.5 font-mono min-w-0 ${className}`.trim()}
    >
      {(displayTime || showPrimaryTicker) && (
        <div className="flex items-center gap-2 text-xs text-zinc-400 min-w-0">
          {displayTime && <span className="shrink-0">{displayTime}</span>}
          {showPrimaryTicker && renderPrimaryTicker()}
        </div>
      )}

      <div className="leading-snug break-words">
        <a
          href={item.url || 'https://www.reuters.com'}
          target="_blank"
          rel="noopener noreferrer"
          className="text-zinc-100 hover:text-[#38bdf8] text-sm leading-[1.4] font-serif font-normal no-underline break-words"
        >
          {cleanedTitle}
        </a>
        {paywalled && (
          <>
            {' '}
            <NewsPaywallBadge className="ml-1" />
          </>
        )}
      </div>

      {cleanedItemSummary && (
        <p className="text-xs leading-[1.5] text-[#a1a1aa] font-normal font-sans line-clamp-2">
          {cleanedItemSummary}
        </p>
      )}

      {visibleTickers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {visibleTickers.map((t) => (
            <button
              key={t}
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (onSelectTicker) {
                  onSelectTicker(t);
                }
              }}
              aria-label={`Filter news by ${t}`}
              className="font-mono text-xs leading-none px-[7px] py-[3px] bg-[#0d1219] border border-[#2a313c] hover:border-[#38bdf8] hover:text-[#38bdf8] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] rounded text-[#7dd3fc] cursor-pointer transition-colors"
            >
              {t}
            </button>
          ))}
        </div>
      )}
    </article>
  );
};

export default NewsRow;
