import React, { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, Sparkles } from 'lucide-react';
import {
  formatRelativePublishedTime,
  type QuorixTvBroadcasterSection,
  type QuorixTvVideo,
} from './quorixTvTypes';

interface QuorixTvDiscoveryProps {
  channel: QuorixTvBroadcasterSection | undefined;
  loading: boolean;
  error: string | null;
  selectedVideoId: string | null;
  playingVideoId?: string | null;
  upNextVideoId?: string | null;
  watchedVideoIds?: Set<string>;
  seenVideoIds?: Set<string>;
  newVideoIds?: Set<string>;
  pageSize?: number;
  isActive?: boolean;
  onSelectVideo: (video: QuorixTvVideo) => void;
  onRetry: () => void;
}

export const QuorixTvDiscovery: React.FC<QuorixTvDiscoveryProps> = ({
  channel,
  loading,
  error,
  selectedVideoId,
  playingVideoId,
  upNextVideoId,
  watchedVideoIds,
  seenVideoIds,
  newVideoIds,
  pageSize,
  isActive = true,
  onSelectVideo,
  onRetry,
}) => {
  const [failedAvatarIds, setFailedAvatarIds] = useState<Record<string, boolean>>({});
  const [loadedThumbIds, setLoadedThumbIds] = useState<Record<string, boolean>>({});
  const sectionRef = useRef<HTMLElement | null>(null);

  // Smoothly scroll a target thumbnail into view.
  // When `onlyIfClipped` is true (used on playback start), do not scroll if the entire thumbnail is already visible.
  const runSmoothScroll = (targetVideoId: string, onlyIfClipped: boolean) => {
    let rafId = 0;
    let cancelled = false;
    let userScrolled = false;
    let animStartTime: number | null = null;
    let animStartScrollTop = 0;
    const DURATION_MS = 320;

    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const getTargetScrollTop = (scrollParent: HTMLElement, container: HTMLElement): number | null => {
      const target = container.querySelector<HTMLElement>(
        `[data-qtv-video-id="${CSS.escape(targetVideoId)}"]`
      );
      if (!target) return null;
      const parentRect = scrollParent.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      if (onlyIfClipped && targetRect.top >= parentRect.top - 1 && targetRect.bottom <= parentRect.bottom + 1) {
        return null;
      }
      const maxScroll = Math.max(0, scrollParent.scrollHeight - scrollParent.clientHeight);
      return Math.min(maxScroll, Math.max(0, scrollParent.scrollTop + (targetRect.top - parentRect.top)));
    };

    const step = (now: number) => {
      if (cancelled || userScrolled) return;
      const container = sectionRef.current;
      const scrollParent = container?.parentElement;
      if (!container || !scrollParent) return;

      const targetTop = getTargetScrollTop(scrollParent, container);
      if (targetTop === null) return;

      if (animStartTime === null) {
        if (Math.abs(targetTop - scrollParent.scrollTop) <= 1) return;
        animStartTime = now;
        animStartScrollTop = scrollParent.scrollTop;
      }

      const elapsed = now - animStartTime;
      const progress = Math.min(1, elapsed / DURATION_MS);
      const eased = easeInOutCubic(progress);
      scrollParent.scrollTop = animStartScrollTop + (targetTop - animStartScrollTop) * eased;

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        animStartTime = null;
      }
    };

    const startOrAdjustAnimation = () => {
      if (cancelled || userScrolled) return;
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(step);
    };

    const onUserScrollIntent = () => {
      userScrolled = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const scrollParent = sectionRef.current?.parentElement ?? null;
    scrollParent?.addEventListener('wheel', onUserScrollIntent, { passive: true });
    scrollParent?.addEventListener('touchstart', onUserScrollIntent, { passive: true });

    startOrAdjustAnimation();

    let resizeObserver: ResizeObserver | null = null;
    if (scrollParent && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (!cancelled && !userScrolled && !rafId) {
          startOrAdjustAnimation();
        }
      });
      resizeObserver.observe(scrollParent);
    }

    const stopTimer = window.setTimeout(() => {
      resizeObserver?.disconnect();
    }, 600);

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.clearTimeout(stopTimer);
      resizeObserver?.disconnect();
      scrollParent?.removeEventListener('wheel', onUserScrollIntent);
      scrollParent?.removeEventListener('touchstart', onUserScrollIntent);
    };
  };

  useEffect(() => {
    if (!isActive || !selectedVideoId) return;
    return runSmoothScroll(selectedVideoId, false);
  }, [isActive, selectedVideoId]);

  useEffect(() => {
    if (!isActive || !playingVideoId) return;
    return runSmoothScroll(playingVideoId, false);
  }, [isActive, playingVideoId, channel?.id]);

  if (loading && (!channel || channel.videos.length === 0)) {
    const skeletonCount = pageSize || 8;
    return (
      <section aria-busy="true" aria-label="Loading QUORIX TV videos">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-2.5 gap-y-4">
          {Array.from({ length: skeletonCount }).map((_, idx) => (
            <div
              key={idx}
              className="rounded overflow-hidden bg-[#0a0a0a] border border-[#262626] flex flex-col"
              aria-hidden="true"
            >
              <div className="w-full aspect-video bg-zinc-800/60 animate-pulse" />
              <div className="p-2 space-y-1.5">
                <div className="h-3 w-full bg-zinc-800/60 rounded animate-pulse" />
                <div className="h-3 w-4/5 bg-zinc-800/60 rounded animate-pulse" />
                <div className="h-2.5 w-16 bg-zinc-800/50 rounded animate-pulse pt-0.5" />
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (error && !channel) {
    return (
      <div className="text-center py-10 text-zinc-400 text-xs bg-black border border-[#333] rounded space-y-3">
        <p>{error}</p>
        <button
          type="button"
          onClick={onRetry}
          disabled={loading}
          className="px-3 py-1 bg-[#0a0a0a] border border-[#333] hover:border-[#38bdf8] disabled:opacity-50 text-[#38bdf8] rounded text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer"
        >
          {loading ? 'RETRYING...' : 'RETRY'}
        </button>
      </div>
    );
  }

  if (!channel) {
    return null;
  }

  const displayedVideos = pageSize ? channel.videos.slice(0, pageSize) : channel.videos;

  return (
    <section ref={sectionRef}>
      {displayedVideos.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-2.5 gap-y-4">
          {displayedVideos.map((video, idx) => {
            const isSelected = selectedVideoId === video.videoId;
            const isLive = video.broadcastStatus === 'live';
            const isThumbLoaded = Boolean(loadedThumbIds[video.videoId]);
            const staggerDelayMs = Math.min(idx, 11) * 65;
            const relTime = isLive ? '' : formatRelativePublishedTime(video.publishedAt);
            return (
              <button
                key={video.videoId}
                type="button"
                aria-pressed={isSelected}
                data-selected={isSelected ? 'true' : 'false'}
                data-qtv-video-id={video.videoId}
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
                      loading={idx < 8 ? 'eager' : 'lazy'}
                      onLoad={() =>
                        setLoadedThumbIds((prev) =>
                          prev[video.videoId] ? prev : { ...prev, [video.videoId]: true }
                        )
                      }
                      style={{ transitionDelay: `${staggerDelayMs}ms` }}
                      className={`w-full h-full object-cover transition-[opacity,transform] duration-[350ms] ease-out motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:scale-100 ${
                        isThumbLoaded
                          ? 'opacity-100 scale-100 group-hover:scale-[1.02]'
                          : 'opacity-0 scale-[0.94]'
                      }`}
                    />
                  )}
                  {newVideoIds?.has(video.videoId) && !seenVideoIds?.has(video.videoId) && !watchedVideoIds?.has(video.videoId) && (
                    <span
                      title="Recently published"
                      aria-label="Recently published"
                      className="absolute top-1.5 left-1.5 z-10 inline-flex items-center justify-center p-0.5 rounded bg-[#070b12]/90 border border-[#38bdf8]/80 text-[#38bdf8] shadow"
                    >
                      <Sparkles size={11} strokeWidth={2.5} />
                    </span>
                  )}
                  {playingVideoId === video.videoId ? (
                    <span className="absolute top-1.5 right-1.5 z-10 inline-flex items-center px-1.5 py-0.5 rounded bg-black/85 border border-[#38bdf8]/70 text-[#38bdf8] text-xs font-mono font-bold tracking-wider uppercase shadow">
                      NOW PLAYING
                    </span>
                  ) : (
                    <div className="absolute top-1.5 right-1.5 z-10 flex items-center gap-1">
                      {upNextVideoId === video.videoId && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-black/85 border border-[#38bdf8]/70 text-[#38bdf8] text-xs font-mono font-bold tracking-wider uppercase shadow">
                          UP NEXT
                        </span>
                      )}
                      {isLive && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-red-600/95 text-white text-xs font-mono font-bold tracking-wider uppercase shadow">
                          LIVE NOW
                        </span>
                      )}
                    </div>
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
                    <span className="absolute top-1.5 left-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/90 text-black text-xs font-mono font-bold tracking-wider uppercase shadow">
                      UPCOMING
                    </span>
                  )}
                </div>
                {!isLive && (
                  <div className="p-2 flex flex-col justify-between flex-1 gap-1.5">
                    <span
                      className={`text-xs font-sans font-medium leading-snug line-clamp-2 ${
                        isSelected ? 'text-[#38bdf8]' : 'text-zinc-200 group-hover:text-white'
                      }`}
                    >
                      {video.title}
                    </span>
                    <div className="flex items-center justify-between gap-2 text-xs font-mono text-zinc-400">
                      <span className="truncate">{video.broadcasterName}</span>
                      {relTime && <span className="shrink-0">{relTime}</span>}
                    </div>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="py-4 px-3 bg-[#0a0a0a] border border-[#222] rounded text-xs font-mono text-zinc-400">
          {channel.error || 'No recent videos available from this broadcaster.'}
        </div>
      )}
    </section>
  );
};
