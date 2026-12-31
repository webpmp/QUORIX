import React from 'react';
import { NewsItem, StockData } from '../types';
import NewsPaywallBadge from './NewsPaywallBadge';
import { formatNewsSourceLabel, isNewsItemPaywalled } from '../utils/newsPaywall';

export function formatDisplayTime(dateStr?: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return dateStr;
  }
}

const HTML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&quot;': '"',
  '&apos;': "'",
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
  '&mdash;': '—',
  '&ndash;': '–',
};

export function decodeHtmlEntities(text: string): string {
  if (!text) return '';
  return text.replace(
    /&(?:amp|quot|apos|lt|gt|nbsp|mdash|ndash);|&#(\d+);|&#x([0-9a-f]+);/gi,
    (match, dec, hex) => {
      if (dec !== undefined) {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      if (hex !== undefined) {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      }
      return HTML_ENTITY_MAP[match.toLowerCase()] ?? match;
    }
  );
}

export function cleanHeadline(title: string, source?: string): string {
  if (!title) return '';
  let decoded = decodeHtmlEntities(title).trim();
  // Strip redundant leading prefixes while preserving the rest exactly.
  decoded = decoded.replace(/^Update:\s*/i, '');
  decoded = decoded.replace(/^Stock Market Today,\s+[^:]+:\s*/i, '');
  // Strip trailing source only when separated by whitespace on both sides (" - ", " – ", " — ", " | ")
  // AND the trailing segment is at the end of the title.
  // When source is provided, strip only if trailing segment matches source (or vice-versa).
  const match = decoded.match(/^(.*?)\s+[-–—|]\s+([^-–—|]+)$/);
  if (match) {
    const trailingSource = match[2].trim();
    if (!source) {
      return match[1].trim();
    }
    const cleanSource = source.replace(/\s*Business\b/gi, '').trim().toLowerCase();
    const sourceTokens = cleanSource.split(/[^a-z0-9]+/).filter(Boolean);
    const trailingLower = trailingSource.toLowerCase();

    const matchesSource =
      trailingLower.includes(cleanSource) ||
      cleanSource.includes(trailingLower) ||
      (sourceTokens.length > 0 && sourceTokens.some((tok) => tok.length >= 3 && trailingLower.includes(tok)));

    if (matchesSource) {
      return match[1].trim();
    }
  }
  return decoded;
}

export const cleanTitle = cleanHeadline;

export function cleanSummary(rawSummary?: string, headline?: string): string {
  if (!rawSummary || typeof rawSummary !== 'string') return '';
  // 1. Strip HTML tags
  let cleaned = rawSummary.replace(/<[^>]*>/g, ' ');
  // 2. Decode common HTML entities
  cleaned = decodeHtmlEntities(cleaned);
  // 3. Normalize whitespace and trim
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  // Suppress boilerplate summaries beginning with "(Updates"
  if (/^\(Updates\b/i.test(cleaned)) {
    return '';
  }

  // 4. Do not display if it merely repeats the headline
  if (headline) {
    const normSummary = cleaned.toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();
    const normHeadline = headline.toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();
    if (normSummary === normHeadline) {
      return '';
    }
  }

  return cleaned;
}

export interface NewsCardProps {
  item: NewsItem;
  showTickers?: boolean;
  relatedTickers?: string[];
  onSelectTicker?: (ticker: string) => void;
  primaryTicker?: string;
  primaryChangePercent?: number;
  primarySparkline?: number[];
  className?: string;
}

const MAX_VISIBLE_TICKERS = 3;
const GRID_PADDING_PX = 20;
const GRID_GAP_PX = 10;
const MIN_CARD_WIDTH_PX = 190;
const ESTIMATED_CARD_HEIGHT_PX = 170;

export interface NewsGridCapacity {
  columns: number;
  rows: number;
  pageSize: number;
}

export function computeNewsGridCapacity(width: number, height: number): NewsGridCapacity {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { columns: 1, rows: 1, pageSize: 9 };
  }
  const usableWidth = Math.max(MIN_CARD_WIDTH_PX, width - GRID_PADDING_PX);
  const columns = Math.max(1, Math.floor((usableWidth + GRID_GAP_PX) / (MIN_CARD_WIDTH_PX + GRID_GAP_PX)));
  const usableHeight = Math.max(ESTIMATED_CARD_HEIGHT_PX, height - GRID_PADDING_PX);
  const rows = Math.max(1, Math.floor((usableHeight + GRID_GAP_PX) / (ESTIMATED_CARD_HEIGHT_PX + GRID_GAP_PX)));
  return { columns, rows, pageSize: columns * rows };
}

export function extractSparklineCloses(stock?: Pick<StockData, 'history'>): number[] | undefined {
  if (!stock || !Array.isArray(stock.history) || stock.history.length < 2) {
    return undefined;
  }
  const closes = stock.history
    .slice(-12)
    .map((pt) => pt.close)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return closes.length >= 2 ? closes : undefined;
}

export function assignLeadTickers(
  articles: Array<{ symbol?: string; relatedTickers: string[] }>,
  stocks: Record<string, StockData>
): Array<string | undefined> {
  const used = new Set<string>();
  return articles.map((article) => {
    const candidates: string[] = [];
    const seen = new Set<string>();
    const addCandidate = (t?: string) => {
      if (!t || !/^[A-Z0-9-]{1,6}$/.test(t) || seen.has(t)) return;
      seen.add(t);
      candidates.push(t);
    };
    // Prefer validated relatedTickers (headline-level matches) over a conflicting article.symbol
    for (const t of article.relatedTickers) {
      addCandidate(t);
    }
    addCandidate(article.symbol);
    if (candidates.length === 0) return undefined;

    const hasSpark = (t: string) => Boolean(extractSparklineCloses(stocks[t]));
    const hasStock = (t: string) => Boolean(stocks[t]);

    const picked =
      candidates.find((t) => !used.has(t) && hasSpark(t)) ??
      candidates.find((t) => !used.has(t) && hasStock(t)) ??
      candidates.find((t) => !used.has(t)) ??
      candidates.find((t) => hasSpark(t)) ??
      candidates.find((t) => hasStock(t)) ??
      candidates[0];

    if (picked) {
      used.add(picked);
    }
    return picked;
  });
}

export function buildSparklinePoints(values: number[], width = 72, height = 26): string {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const padY = 3;
  const usableH = height - padY * 2;
  const stepX = values.length > 1 ? width / (values.length - 1) : width;
  return values
    .map((v, i) => {
      const x = (i * stepX).toFixed(1);
      const y = (height - padY - ((v - min) / range) * usableH).toFixed(1);
      return `${x},${y}`;
    })
    .join(' ');
}

export const NewsCard: React.FC<NewsCardProps> = ({
  item,
  showTickers = true,
  relatedTickers = [],
  onSelectTicker,
  primaryTicker,
  primaryChangePercent,
  primarySparkline,
  className = '',
}) => {
  const cleanedTitle = cleanHeadline(item.title, item.source);
  const paywalled = isNewsItemPaywalled(item);
  const rawSummary =
    item.content ||
    (item as { summary?: string; description?: string; snippet?: string }).summary ||
    (item as { description?: string }).description ||
    (item as { snippet?: string }).snippet;
  const cleanedItemSummary = cleanSummary(rawSummary, cleanedTitle);

  const visibleTickers = (
    primaryTicker ? relatedTickers.filter((t) => t !== primaryTicker) : relatedTickers
  ).slice(0, MAX_VISIBLE_TICKERS);
  const shouldRenderFooter = showTickers && visibleTickers.length > 0;
  const hasSparkline = Array.isArray(primarySparkline) && primarySparkline.length >= 2;
  const hasChange = typeof primaryChangePercent === 'number' && Number.isFinite(primaryChangePercent);
  const changeColor = hasChange && primaryChangePercent < 0 ? '#ef4444' : '#22c55e';

  return (
    <div
      className={`bg-black border border-[#1f2329] hover:border-[#38bdf8]/60 p-3 rounded-lg transition-colors flex flex-col gap-2 h-full font-mono ${className}`.trim()}
    >
      {primaryTicker && (
        <div className="flex justify-between items-center text-[13px] text-white min-h-[26px]">
          <span className="inline-flex items-center">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (onSelectTicker) {
                  onSelectTicker(primaryTicker);
                }
              }}
              aria-label={`Filter news by ${primaryTicker}`}
              className="bg-transparent border-0 p-0 font-semibold tracking-wide text-white hover:text-[#38bdf8] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] focus-visible:text-[#38bdf8] rounded-xs cursor-pointer transition-colors"
            >
              {primaryTicker}
            </button>
            {hasChange && (
              <span className="ml-1.5 font-normal" style={{ color: changeColor }}>
                {primaryChangePercent > 0 ? '+' : ''}
                {primaryChangePercent.toFixed(1)}%
              </span>
            )}
          </span>
          {hasSparkline && (
            <svg width="72" height="26" aria-hidden="true" className="shrink-0">
              <polyline
                points={buildSparklinePoints(primarySparkline)}
                fill="none"
                stroke={changeColor}
                strokeWidth="1.5"
              />
            </svg>
          )}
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

      {shouldRenderFooter && (
        <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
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
    </div>
  );
};

export default NewsCard;
