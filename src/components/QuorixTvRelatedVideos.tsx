import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatRelativePublishedTime, type QuorixTvVideo } from './quorixTvTypes';

interface QuorixTvRelatedVideosProps {
  broadcasterName: string;
  channelHandle?: string;
  channelUrl?: string;
  videos: QuorixTvVideo[];
  currentVideoId: string;
  cols: number;
  onSelectVideo: (video: QuorixTvVideo) => void;
}

export const QuorixTvRelatedVideos: React.FC<QuorixTvRelatedVideosProps> = ({
  broadcasterName,
  channelHandle,
  channelUrl,
  videos,
  currentVideoId,
  cols,
  onSelectVideo,
}) => {
  const initialCount = cols * 3;
  const batchSize = cols * 2;
  const [visibleCount, setVisibleCount] = useState<number>(initialCount);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingLockRef = useRef<boolean>(false);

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
  }, [broadcasterName, cols]);

  const hasMore = visibleCount < uniqueRelated.length;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry?.isIntersecting || loadingLockRef.current) return;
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
          const relTime = formatRelativePublishedTime(video.publishedAt);
          return (
            <button
              key={video.videoId}
              type="button"
              onClick={() => onSelectVideo(video)}
              className={`group text-left bg-[#0a0a0a] border rounded overflow-hidden transition-colors cursor-pointer flex flex-col ${
                isSelected
                  ? 'border-[#38bdf8] ring-1 ring-[#38bdf8]/40'
                  : 'border-[#262626] hover:border-[#38bdf8]/70'
              }`}
            >
              <div className="relative aspect-video w-full bg-black overflow-hidden">
                <img
                  src={video.thumbnailUrl}
                  alt={video.title}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                />
              </div>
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
