import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { formatRelativePublishedTime, type QuorixTvVideo } from './quorixTvTypes';

interface QuorixTvRelatedVideosProps {
  broadcasterName: string;
  channelHandle?: string;
  channelUrl?: string;
  videos: QuorixTvVideo[];
  currentVideoId: string;
  playingVideoId?: string | null;
  upNextVideoId?: string | null;
  watchedVideoIds?: Set<string>;
  cols: number;
  onSelectVideo: (video: QuorixTvVideo) => void;
}

export const QuorixTvRelatedVideos: React.FC<QuorixTvRelatedVideosProps> = ({
  broadcasterName,
  channelHandle,
  channelUrl,
  videos,
  currentVideoId,
  playingVideoId,
  upNextVideoId,
  watchedVideoIds,
  cols,
  onSelectVideo,
}) => {
  const initialCount = cols * 3;
  const batchSize = cols * 2;
  const [visibleCount, setVisibleCount] = useState<number>(initialCount);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [failedAvatarIds, setFailedAvatarIds] = useState<Record<string, boolean>>({});
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingLockRef = useRef<boolean>(false);
  const hasUserScrolledRef = useRef<boolean>(false);

  const uniqueRelated = useMemo(() => {
    const seen = new Set<string>();
    const list: QuorixTvVideo[] = [];
    for (const v of videos) {
      if (seen.has(v.videoId)) continue;
      seen.add(v.videoId);
      list.push(v);
    }
    return list;
  }, [videos]);

  useEffect(() => {
    setVisibleCount(cols * 3);
    setLoadingMore(false);
    loadingLockRef.current = false;
    hasUserScrolledRef.current = false;
  }, [broadcasterName, cols]);

  useEffect(() => {
    const onScroll = () => {
      hasUserScrolledRef.current = true;
    };
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => window.removeEventListener('scroll', onScroll, { capture: true });
  }, []);

  const hasMore = visibleCount < uniqueRelated.length;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry?.isIntersecting || loadingLockRef.current || !hasUserScrolledRef.current) return;
        loadingLockRef.current = true;
        setLoadingMore(true);
        window.setTimeout(() => {
          setVisibleCount((prev) => Math.min(uniqueRelated.length, prev + batchSize));
          setLoadingMore(false);
          loadingLockRef.current = false;
        }, 120);
      },
      { rootMargin: '120px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, batchSize, uniqueRelated.length]);

  if (uniqueRelated.length === 0) {
    return null;
  }

  const displayed = uniqueRelated.slice(0, visibleCount);

  return (
    <div className="mb-3 space-y-2">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-2.5 gap-y-4">
        {displayed.map((video) => {
          const isSelected = video.videoId === currentVideoId;
          const isLive = video.broadcastStatus === 'live';
          const relTime = isLive ? '' : formatRelativePublishedTime(video.publishedAt);
          return (
            <button
              key={video.videoId}
              type="button"
              aria-pressed={isSelected}
              data-selected={isSelected ? 'true' : 'false'}
              onClick={() => onSelectVideo(video)}
              className={`group text-left rounded overflow-hidden transition-colors cursor-pointer flex flex-col ${
                isSelected
                  ? 'bg-[#0c1622] border-2 border-[#38bdf8] ring-2 ring-[#38bdf8]/40'
                  : 'bg-[#0a0a0a] border border-[#262626] hover:border-[#38bdf8]/70'
              }`}
            >
              <div
                className={`relative w-full bg-[#070b12] overflow-hidden ${
                  isLive ? 'flex-1 min-h-[124px]' : 'aspect-video'
                }`}
              >
                {isLive ? (
                  video.channelAvatarUrl && !failedAvatarIds[video.videoId] ? (
                    <img
                      src={video.channelAvatarUrl}
                      alt={video.broadcasterName}
                      loading="lazy"
                      onError={() =>
                        setFailedAvatarIds((prev) => ({ ...prev, [video.videoId]: true }))
                      }
                      className="absolute inset-0 block w-full h-full max-w-none object-cover object-center group-hover:scale-[1.02] transition-transform duration-200"
                    />
                  ) : (
                    <div className="w-full h-full bg-[#070b12]" />
                  )
                ) : (
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                )}
                {playingVideoId === video.videoId ? (
                  <span className="absolute top-1.5 right-1.5 z-10 inline-flex items-center px-1.5 py-0.5 rounded bg-black/85 border border-[#38bdf8]/70 text-[#38bdf8] text-[9px] font-mono font-bold tracking-wider uppercase shadow">
                    NOW PLAYING
                  </span>
                ) : isLive ? (
                  <span className="absolute top-1.5 right-1.5 z-10 inline-flex items-center px-1.5 py-0.5 rounded bg-red-600/95 text-white text-[9px] font-mono font-bold tracking-wider uppercase shadow">
                    LIVE NOW
                  </span>
                ) : null}
                {!isLive && playingVideoId !== video.videoId && upNextVideoId === video.videoId && (
                  <span className="absolute top-1.5 right-1.5 z-10 inline-flex items-center px-1.5 py-0.5 rounded bg-black/85 border border-[#38bdf8]/70 text-[#38bdf8] text-[9px] font-mono font-bold tracking-wider uppercase shadow">
                    UP NEXT
                  </span>
                )}
                {!isLive &&
                  playingVideoId !== video.videoId &&
                  upNextVideoId !== video.videoId &&
                  watchedVideoIds?.has(video.videoId) && (
                    <span
                      title="Watched"
                      aria-label="Watched"
                      className="absolute top-1.5 right-1.5 z-10 inline-flex items-center justify-center p-0.5 rounded bg-black/85 border border-[#38bdf8]/70 text-[#38bdf8] shadow"
                    >
                      <Check size={11} strokeWidth={2.5} />
                    </span>
                  )}
                {video.broadcastStatus === 'upcoming' && (
                  <span className="absolute top-1.5 left-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/90 text-black text-[9px] font-mono font-bold tracking-wider uppercase shadow">
                    UPCOMING
                  </span>
                )}
              </div>
              {!isLive && (
                <div className="p-2 flex flex-col justify-between flex-1 gap-1">
                  <span
                    className={`text-xs font-sans font-medium leading-snug line-clamp-2 ${
                      isSelected ? 'text-[#38bdf8]' : 'text-zinc-200 group-hover:text-white'
                    }`}
                  >
                    {video.title}
                  </span>
                  {relTime && (
                    <span className="text-[10px] font-mono text-zinc-500">{relTime}</span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </div>
      {hasMore && (
        <div ref={sentinelRef} className="min-h-[20px] py-1 text-center text-[10px] font-mono text-zinc-500">
          {loadingMore ? 'LOADING MORE...' : ''}
        </div>
      )}
    </div>
  );
};
