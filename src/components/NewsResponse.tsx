import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import {
  QiNewsPayload,
  formatRelativeAge,
  formatUpdatedStamp,
  groupAndSortNewsItems,
} from '../utils/qiNewsUtils';
import { isSafeHttpUrl, QILink, SourcesSection } from './MessageView';
import { derivePublisherAndDomain } from '../server/qiGrounding';

// Shared 60-second tick across mounted NewsResponse instances
let tickListeners = new Set<() => void>();
let tickTimer: ReturnType<typeof setInterval> | null = null;

function subscribeAgeTick(cb: () => void): () => void {
  tickListeners.add(cb);
  if (!tickTimer) {
    tickTimer = setInterval(() => {
      for (const listener of tickListeners) listener();
    }, 60_000);
  }
  return () => {
    tickListeners.delete(cb);
    if (tickListeners.size === 0 && tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  };
}

export interface NewsResponseProps {
  payload: QiNewsPayload;
  onRefresh?: (query: string) => Promise<boolean>;
}

export const NewsResponse: React.FC<NewsResponseProps> = ({ payload, onRefresh }) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [summary, setSummary] = useState(payload.summary);

  useEffect(() => {
    setSummary(payload.summary);
  }, [payload.summary, payload.fetchedAt]);

  const itemSetKey = useMemo(
    () =>
      `${payload.ticker || payload.topic}::${payload.items
        .map((i) => i.url || i.headline)
        .sort()
        .join('|')}`,
    [payload.ticker, payload.topic, payload.items]
  );

  useEffect(() => {
    if (payload.items.length === 0 || payload.summary?.source === 'ai') return;
    let cancelled = false;

    fetch('/api/qi/news-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ticker: payload.ticker,
        topic: payload.topic,
        items: payload.items.slice(0, 12).map((i) => ({
          headline: i.headline,
          publisher: i.publisher,
          relevance: i.relevance,
          url: i.url,
        })),
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.source === 'ai' && data?.text) {
          setSummary({ text: data.text, source: 'ai' });
        }
      })
      .catch(() => {
        // Silent fallback: keep deterministic summary
      });

    return () => {
      cancelled = true;
    };
  }, [itemSetKey]);

  useEffect(() => {
    return subscribeAgeTick(() => setNowMs(Date.now()));
  }, []);

  const handleRefresh = async () => {
    if (!onRefresh || isRefreshing) return;
    setIsRefreshing(true);
    setRefreshFailed(false);
    try {
      const ok = await onRefresh(payload.query);
      if (!ok) {
        setRefreshFailed(true);
        setTimeout(() => setRefreshFailed(false), 4000);
      }
    } catch {
      setRefreshFailed(true);
      setTimeout(() => setRefreshFailed(false), 4000);
    } finally {
      setIsRefreshing(false);
    }
  };

  const hasTicker = Boolean(payload.ticker);
  const groups = useMemo(
    () => groupAndSortNewsItems(payload.items, hasTicker),
    [payload.items, hasTicker]
  );

  const sourceLinks: QILink[] = useMemo(
    () =>
      payload.items
        .filter((item) => isSafeHttpUrl(item.url))
        .map((item) => {
          const { domain } = derivePublisherAndDomain(item.url);
          return {
            title: item.publisher || domain || 'Source',
            publisher: item.publisher || domain || 'Source',
            domain,
            url: item.url,
          };
        }),
    [payload.items]
  );

  const headerSubject = (payload.ticker || payload.topic || 'MARKET').toUpperCase();

  return (
    <div className="space-y-3 font-mono text-[13px]">
      {/* Title Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#222]">
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">
          RECENT NEWS · {headerSubject}
        </span>

        <div className="flex items-center gap-3 text-xs">
          <span className="text-zinc-400">
            {formatUpdatedStamp(payload.fetchedAt)}
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="text-xs font-bold uppercase tracking-wider text-[#ff9900] hover:text-white disabled:opacity-50 cursor-pointer"
            >
              {isRefreshing ? 'REFRESHING…' : 'REFRESH'}
            </button>
          )}
          {refreshFailed && (
            <span className="text-xs text-zinc-400">REFRESH FAILED</span>
          )}
        </div>
      </div>

      {/* Summary (reserved 2-line height) */}
      {summary?.text && (
        <div className="min-h-[3.25rem] space-y-0.5">
          <div className="text-xs text-zinc-400 font-bold uppercase tracking-wider">
            {summary.source === 'ai' ? 'AI SUMMARY' : 'SUMMARY'}
          </div>
          <p className="text-[13px] text-zinc-300 leading-relaxed">
            {summary.text}
          </p>
        </div>
      )}

      {/* Groups */}
      {groups.length === 0 ? (
        <div className="text-[13px] text-zinc-400 py-1">
          No live headlines matched this query.
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((group, gIdx) => (
            <div key={group.label || `group-${gIdx}`} className="space-y-1.5">
              {group.label && (
                <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900]">
                  {group.label === 'DIRECTLY ABOUT' && payload.ticker
                    ? `DIRECTLY ABOUT ${payload.ticker.toUpperCase()}`
                    : group.label}
                </div>
              )}

              <div className="divide-y divide-[#1a1a1a] border-t border-b border-[#1a1a1a]">
                {group.items.map((item, idx) => {
                  const { label: ageLabel, exactUtc } = formatRelativeAge(item.publishedAt, nowMs);
                  const safe = isSafeHttpUrl(item.url);
                  return (
                    <div key={`${item.url}-${idx}`} className="py-2 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        {safe ? (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#3498db] hover:underline text-[13px] leading-snug break-words"
                          >
                            {item.headline}
                          </a>
                        ) : (
                          <span className="text-zinc-300 text-[13px] leading-snug break-words">
                            {item.headline}
                          </span>
                        )}
                        {safe && (
                          <ExternalLink size={12} className="text-zinc-400 shrink-0 mt-0.5" />
                        )}
                      </div>
                      <div className="text-xs text-zinc-400">
                        <span>{item.publisher || 'MarketWire'}</span>
                        <span className="mx-1.5">·</span>
                        <span title={exactUtc || undefined}>{ageLabel}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <SourcesSection
        links={sourceLinks}
        footerText={`VIA ${payload.provider.toUpperCase()}`}
      />
    </div>
  );
};
