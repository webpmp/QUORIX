import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { QuorixTvBroadcasterSection, QuorixTvVideo } from './quorixTvTypes';
import { projectChannelSchedule } from '../utils/qtvSchedule';
import type { QtvProgressMap } from '../utils/qtvProgress';

interface QuorixTvGuideProps {
  channels: QuorixTvBroadcasterSection[];
  selectedChannelId?: string | null;
  selectedVideoId?: string | null;
  playingBroadcasterId?: string | null;
  currentTimeSeconds?: number;
  progressByVideoId?: QtvProgressMap;
  isFiltered?: boolean;
  matchesVideoFilter?: (video: QuorixTvVideo) => boolean;
  onSelectVideo: (video: QuorixTvVideo) => void;
  loading?: boolean;
  error?: string | null;
}

const TIMELINE_HOURS = 3.5;
const SLOT_MINUTES = 30;

function formatTimeLabel(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDuration(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatLiveTitle(title: string): string {
  return title.replace(/🚨/g, '').replace(/\s+/g, ' ').trim();
}

export const QuorixTvGuide: React.FC<QuorixTvGuideProps> = ({
  channels,
  selectedChannelId,
  selectedVideoId,
  playingBroadcasterId,
  currentTimeSeconds = 0,
  progressByVideoId = {},
  isFiltered = false,
  matchesVideoFilter,
  onSelectVideo,
  loading,
  error,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const stickyHeaderRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const userHasScrolledRef = useRef<boolean>(false);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const prevSelectedChannelIdRef = useRef<string | null | undefined>(undefined);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const windowStartMs = useMemo(() => {
    const slotMs = SLOT_MINUTES * 60_000;
    return Math.floor(nowMs / slotMs) * slotMs;
  }, [nowMs]);

  const windowEndMs = windowStartMs + TIMELINE_HOURS * 60 * 60_000;

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      if (isProgrammaticScrollRef.current) return;
      userHasScrolledRef.current = true;
    };

    const handleScrollEnd = () => {
      isProgrammaticScrollRef.current = false;
      if (programmaticScrollTimerRef.current !== null) {
        window.clearTimeout(programmaticScrollTimerRef.current);
        programmaticScrollTimerRef.current = null;
      }
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    container.addEventListener('scrollend', handleScrollEnd, { passive: true });
    return () => {
      container.removeEventListener('scroll', handleScroll);
      container.removeEventListener('scrollend', handleScrollEnd);
      if (programmaticScrollTimerRef.current !== null) {
        window.clearTimeout(programmaticScrollTimerRef.current);
        programmaticScrollTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const isExplicitChannelChange =
      prevSelectedChannelIdRef.current !== undefined &&
      prevSelectedChannelIdRef.current !== selectedChannelId;
    prevSelectedChannelIdRef.current = selectedChannelId;

    if (!selectedChannelId) return;
    if (!isExplicitChannelChange && userHasScrolledRef.current) return;

    const container = scrollContainerRef.current;
    const row = rowRefs.current.get(selectedChannelId);
    if (!container || !row) return;

    const headerHeight = stickyHeaderRef.current?.getBoundingClientRect().height ?? 0;
    const containerRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const targetTop = Math.max(
      0,
      container.scrollTop + (rowRect.top - containerRect.top) - headerHeight
    );

    if (Math.abs(targetTop - container.scrollTop) < 1) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    isProgrammaticScrollRef.current = true;
    if (programmaticScrollTimerRef.current !== null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
      programmaticScrollTimerRef.current = null;
    }, prefersReducedMotion ? 50 : 600);

    container.scrollTo({
      top: targetTop,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  }, [selectedChannelId, channels]);

  if (loading && channels.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center border border-[#222] rounded bg-[#070707] text-zinc-400 text-xs font-sans uppercase tracking-wider">
        Loading QUORIX TV Guide...
      </div>
    );
  }

  if (error && channels.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center border border-[#222] rounded bg-[#070707] text-rose-400 text-xs font-sans">
        {error}
      </div>
    );
  }

  if (channels.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center border border-[#222] rounded bg-[#070707] text-zinc-400 text-xs font-sans uppercase tracking-wider">
        No channels available
      </div>
    );
  }

  return (
    <div
      className="flex-1 min-h-0 flex flex-col border border-[#222] rounded bg-[#070707] overflow-hidden"
      aria-label="QUORIX TV Electronic Program Guide"
    >
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-y-auto scrollbar-none"
      >
        <div className="flex flex-col">
          {/* Sticky compact time-context header */}
          <div ref={stickyHeaderRef} className="sticky top-0 z-20 flex items-center bg-[#0a0c10] border-b border-[#222]">
            <div className="w-20 shrink-0 px-2 py-2 bg-[#0a0c10] border-r border-[#222] flex items-center justify-center">
              <span className="text-xs font-sans font-bold uppercase tracking-wider text-zinc-400">
                CH
              </span>
            </div>
            <div className="flex-1 min-w-0 px-3 py-2 flex items-center justify-between gap-3">
              <span className="text-xs font-mono text-[#38bdf8] font-bold uppercase tracking-wider">
                {formatTimeLabel(nowMs)}
              </span>
              <span
                title="Recorded program times are projected from QTV queue order and available durations, not confirmed publisher schedules."
                className="text-[10px] font-sans font-semibold text-zinc-400 uppercase tracking-wide truncate"
              >
                Projected Lineup · {formatTimeLabel(windowStartMs)} – {formatTimeLabel(windowEndMs)}
              </span>
            </div>
          </div>

          {/* Channel rows */}
          <div className="divide-y divide-[#1a1d24]">
            {channels.map((channel) => {
              const isSelected = channel.id === selectedChannelId;
              const isPlayingChannel = Boolean(
                playingBroadcasterId && channel.id === playingBroadcasterId
              );
              const liveVideo = channel.videos.find((v) => v.broadcastStatus === 'live') ?? null;

              const videosForSchedule =
                isFiltered && matchesVideoFilter
                  ? channel.videos.filter(
                      (v) => v.broadcastStatus === 'live' || matchesVideoFilter(v)
                    )
                  : channel.videos;

              const projectedBlocks = projectChannelSchedule({
                broadcasterId: channel.id,
                videos: videosForSchedule,
                currentVideoId: selectedVideoId ?? null,
                currentBroadcasterId: playingBroadcasterId ?? null,
                currentTimeSeconds,
                nowMs,
              });

              const visibleBlocks = projectedBlocks.filter(
                (block) =>
                  block.isIndeterminate ||
                  (block.startMs !== null &&
                    block.endMs !== null &&
                    block.endMs > windowStartMs &&
                    block.startMs < windowEndMs)
              );

              return (
                <div
                  key={channel.id}
                  ref={(el) => {
                    if (el) {
                      rowRefs.current.set(channel.id, el);
                    } else {
                      rowRefs.current.delete(channel.id);
                    }
                  }}
                  className="relative flex min-h-[68px]"
                >
                  <div
                    title={channel.name}
                    aria-label={channel.name}
                    className={`w-20 shrink-0 self-stretch px-1 py-1 border-r border-[#222] flex items-center justify-center ${
                      isPlayingChannel
                        ? 'bg-[#0c1622]/80 border-l-2 border-l-[#38bdf8] text-white'
                        : isSelected
                          ? 'bg-[#070707] text-[#38bdf8]'
                          : 'bg-[#070707] text-zinc-200'
                    }`}
                  >
                    {channel.channelAvatarUrl ? (
                      <img
                        src={channel.channelAvatarUrl}
                        alt={channel.name}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="w-full h-full flex items-center justify-center text-xs font-mono font-bold uppercase text-zinc-400">
                        {channel.name.slice(0, 2)}
                      </span>
                    )}
                  </div>

                  {/* Unified horizontal program-card row */}
                  <div className="flex-1 min-w-0 bg-[#050608] flex items-center overflow-x-auto scrollbar-none px-2 py-1.5 gap-1.5">
                    {liveVideo && (() => {
                      const cleanLiveTitle = formatLiveTitle(liveVideo.title);
                      const isLivePlaying = liveVideo.videoId === selectedVideoId;
                      return (
                        <button
                          key={`live-${liveVideo.videoId}`}
                          type="button"
                          onClick={() => {
                            if (!isLivePlaying) {
                              onSelectVideo(liveVideo);
                            }
                          }}
                          aria-label={`LIVE: ${cleanLiveTitle}`}
                          title={`LIVE: ${cleanLiveTitle}`}
                          className={`w-[210px] shrink-0 px-2.5 py-1.5 rounded border text-left transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] flex flex-col justify-between gap-1 ${
                            isLivePlaying
                              ? 'border-[#38bdf8] bg-rose-950/30 text-zinc-100'
                              : 'border-rose-500/40 bg-rose-950/20 hover:border-[#38bdf8] text-zinc-200'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                            <span className="text-xs font-mono font-bold text-rose-400 uppercase tracking-wider shrink-0">
                              LIVE
                            </span>
                          </div>
                          <div className="text-xs font-sans leading-snug line-clamp-2 text-zinc-100">
                            {cleanLiveTitle}
                          </div>
                        </button>
                      );
                    })()}

                    {!liveVideo && visibleBlocks.length === 0 ? (
                      channel.error ? (
                        <div className="px-2.5 py-1 text-xs font-sans text-rose-400">
                          {channel.error}
                        </div>
                      ) : channel.videos.length === 0 ? (
                        <div className="px-2.5 py-1 text-xs font-sans text-zinc-400 uppercase tracking-wider">
                          No recent videos
                        </div>
                      ) : isFiltered ? (
                        <div className="px-2.5 py-1 text-xs font-sans text-zinc-400 uppercase tracking-wider">
                          No matching programs
                        </div>
                      ) : (
                        <div className="px-2.5 py-1 text-xs font-sans text-zinc-400 uppercase tracking-wider">
                          No scheduled programs
                        </div>
                      )
                    ) : (
                      visibleBlocks.map((block) => {
                        const isPlaying = block.videoId === selectedVideoId;
                        const progress = progressByVideoId[block.videoId];
                        const hasProgress = Boolean(progress);
                        const isCompleted = Boolean(
                          progress?.completed || (progress && progress.percent >= 98)
                        );
                        const isDimmed = Boolean(progress && progress.percent >= 80);
                        const durationLabel =
                          formatDuration(block.video.durationSeconds) ?? 'Duration unavailable';

                        return (
                          <button
                            key={block.videoId}
                            type="button"
                            onClick={() => {
                              if (!isPlaying) {
                                onSelectVideo(block.video);
                              }
                            }}
                            aria-label={`${block.video.title} (${durationLabel})`}
                            title={`${block.video.title} (${durationLabel})`}
                            className={`relative w-[200px] shrink-0 px-2 py-1.5 rounded border text-left overflow-hidden transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] flex flex-col justify-between gap-1 ${
                              isPlaying
                                ? 'border-[#38bdf8] bg-[#0c1622] text-zinc-100'
                                : 'border-[#262626] bg-[#0a0c10] hover:border-[#38bdf8]/70 text-zinc-200'
                            } ${isDimmed ? 'opacity-60' : ''}`}
                          >
                            <div className="flex items-start justify-between gap-1">
                              <span className="text-xs font-sans leading-snug line-clamp-2">
                                {block.video.title}
                              </span>
                              {isCompleted && (
                                <Check
                                  size={12}
                                  className="text-[#38bdf8] shrink-0 mt-0.5"
                                  aria-label="Completed"
                                />
                              )}
                            </div>
                            <div className="text-xs font-sans text-zinc-400 truncate">
                              {durationLabel}
                            </div>
                            {hasProgress && (
                              <div className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#14171d]">
                                <div
                                  style={{
                                    width: `${isCompleted ? 100 : progress!.percent}%`,
                                  }}
                                  className="h-full bg-[#38bdf8]"
                                />
                              </div>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
