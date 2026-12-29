import React, { useEffect, useRef, useState } from 'react';
import { getNetworkGeometricPalette } from './QuorixTvAssetPanel';
import { Check, SkipForward } from 'lucide-react';
import { decodeHtmlEntities } from './NewsCard';
import { QuorixTvBroadcasterSection, QuorixTvVideo } from './quorixTvTypes';
import { projectChannelSchedule } from '../utils/qtvSchedule';
import type { QtvProgressMap } from '../utils/qtvProgress';

interface QuorixTvGuideProps {
  channels: QuorixTvBroadcasterSection[];
  selectedChannelId?: string | null;
  selectedVideoId?: string | null;
  playingVideoId?: string | null;
  upNextVideoId?: string | null;
  watchedVideoIds?: Set<string>;
  playingBroadcasterId?: string | null;
  sidebarVisible?: boolean;
  autoScrollReady?: boolean;
  currentTimeSeconds?: number;
  progressByVideoId?: QtvProgressMap;
  isFiltered?: boolean;
  matchesVideoFilter?: (video: QuorixTvVideo) => boolean;
  onSelectVideo: (video: QuorixTvVideo) => void;
  loading?: boolean;
  error?: string | null;
}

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
  return decodeHtmlEntities(title)
    .replace(/🚨/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:LIVE\s*:\s*)+/i, '')
    .trim();
}

export function shouldScrollSelectedChannel(params: {
  prevSelectedChannelId: string | null | undefined;
  selectedChannelId: string | null | undefined;
  selectedVideoId: string | null | undefined;
  playingVideoId: string | null | undefined;
  autoScrollReady?: boolean;
}): boolean {
  const {
    prevSelectedChannelId,
    selectedChannelId,
    selectedVideoId,
    playingVideoId,
    autoScrollReady = true,
  } = params;
  if (!autoScrollReady) {
    return false;
  }
  const isInitialMount = prevSelectedChannelId === undefined;
  if (
    (!isInitialMount && selectedVideoId && !playingVideoId) ||
    !selectedChannelId ||
    prevSelectedChannelId === selectedChannelId
  ) {
    return false;
  }
  return true;
}

export function computeSelectedChannelScrollTop(params: {
  currentScrollTop: number;
  containerTop: number;
  rowTop: number;
  headerHeight: number;
}): number {
  const { currentScrollTop, containerTop, rowTop, headerHeight } = params;
  return Math.max(0, currentScrollTop + (rowTop - containerTop) - headerHeight);
}

export function computeHorizontalCardScrollLeft(params: {
  currentScrollLeft: number;
  rowLeft: number;
  rowRight: number;
  rowWidth: number;
  cardLeft: number;
  cardRight: number;
  nextCardRight?: number | null;
  leftMargin?: number;
  rightMargin?: number;
}): number | null {
  const {
    currentScrollLeft,
    rowLeft,
    rowRight,
    rowWidth,
    cardLeft,
    cardRight,
    nextCardRight = null,
    leftMargin = 8,
    rightMargin = 8,
  } = params;
  const combinedLeft = cardLeft;
  const combinedRight = nextCardRight !== null ? Math.max(cardRight, nextCardRight) : cardRight;

  if (combinedLeft < rowLeft - 1) {
    return Math.max(0, currentScrollLeft + (combinedLeft - rowLeft) - leftMargin);
  }
  if (combinedRight > rowRight - rightMargin + 1) {
    if (combinedRight - combinedLeft <= rowWidth - leftMargin - rightMargin) {
      return Math.max(0, currentScrollLeft + (combinedRight - (rowRight - rightMargin)));
    }
    return Math.max(0, currentScrollLeft + (combinedLeft - rowLeft) - leftMargin);
  }
  return null;
}

export const QuorixTvGuide: React.FC<QuorixTvGuideProps> = ({
  channels,
  selectedChannelId,
  selectedVideoId,
  playingVideoId,
  upNextVideoId,
  watchedVideoIds,
  playingBroadcasterId,
  sidebarVisible = true,
  autoScrollReady = true,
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
  const rowScrollRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const prevScrolledVideoIdRef = useRef<string | null>(null);
  const prevSelectedChannelIdRef = useRef<string | null | undefined>(undefined);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!autoScrollReady) return;
    const targetVideoId = playingVideoId || selectedVideoId || null;
    if (!targetVideoId || prevScrolledVideoIdRef.current === targetVideoId) return;

    const currentChannelId =
      channels.find((c) => c.videos.some((v) => v.videoId === targetVideoId))?.id ??
      playingBroadcasterId ??
      selectedChannelId;
    if (!currentChannelId) return;

    const container = scrollContainerRef.current;
    const currentRow = rowRefs.current.get(currentChannelId);
    if (!container || !currentRow) return;

    const upNextChannelId = upNextVideoId
      ? channels.find((c) => c.videos.some((v) => v.videoId === upNextVideoId))?.id ?? null
      : null;
    const upNextRow =
      upNextChannelId && upNextChannelId !== currentChannelId
        ? rowRefs.current.get(upNextChannelId) ?? null
        : null;

    const rafId = window.requestAnimationFrame(() => {

    const headerHeight = stickyHeaderRef.current?.getBoundingClientRect().height ?? 0;
    const containerRect = container.getBoundingClientRect();
    const visibleTop = containerRect.top + headerHeight;
    const visibleBottom = containerRect.bottom;
    const visibleHeight = visibleBottom - visibleTop;

    const currentRect = currentRow.getBoundingClientRect();
    const isCurrentVisible =
      currentRect.top >= visibleTop - 1 && currentRect.bottom <= visibleBottom + 1;

    const upNextRect = upNextRow?.getBoundingClientRect() ?? null;
    const isUpNextVisible =
      !upNextRect ||
      (upNextRect.top >= visibleTop - 1 && upNextRect.bottom <= visibleBottom + 1);

    const isInitialVideoScroll = prevScrolledVideoIdRef.current === null;
    if (!isInitialVideoScroll && isCurrentVisible && isUpNextVisible) {
      // No vertical scroll needed; still check horizontal scroll below.
    } else {

    let targetTop = container.scrollTop;
    if (isInitialVideoScroll) {
      targetTop = container.scrollTop + (currentRect.top - visibleTop);
    } else if (upNextRect) {
      const combinedTop = Math.min(currentRect.top, upNextRect.top);
      const combinedBottom = Math.max(currentRect.bottom, upNextRect.bottom);
      if (combinedBottom - combinedTop <= visibleHeight) {
        if (combinedTop < visibleTop) {
          targetTop = container.scrollTop + (combinedTop - visibleTop);
        } else if (combinedBottom > visibleBottom) {
          targetTop = container.scrollTop + (combinedBottom - visibleBottom);
        }
      } else if (!isCurrentVisible) {
        targetTop = container.scrollTop + (currentRect.top - visibleTop);
      }
    } else if (!isCurrentVisible) {
      if (currentRect.top < visibleTop) {
        targetTop = container.scrollTop + (currentRect.top - visibleTop);
      } else if (currentRect.bottom > visibleBottom) {
        targetTop = container.scrollTop + (currentRect.bottom - visibleBottom);
      }
    }

    targetTop = Math.max(0, targetTop);
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if ((isInitialVideoScroll || !(isCurrentVisible && isUpNextVisible)) && Math.abs(targetTop - container.scrollTop) >= 1) {
      container.scrollTo({
        top: targetTop,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    }
    }

    const rowScrollContainer = rowScrollRefs.current.get(currentChannelId);
    const targetCard = cardRefs.current.get(targetVideoId);
    if (rowScrollContainer && targetCard) {
      prevScrolledVideoIdRef.current = targetVideoId;
      const rowRect = rowScrollContainer.getBoundingClientRect();
      const cardRect = targetCard.getBoundingClientRect();
      const nextCard = targetCard.nextElementSibling as HTMLElement | null;
      const nextRect = nextCard?.getBoundingClientRect() ?? null;

      const targetLeft = computeHorizontalCardScrollLeft({
        currentScrollLeft: rowScrollContainer.scrollLeft,
        rowLeft: rowRect.left,
        rowRight: rowRect.right,
        rowWidth: rowRect.width,
        cardLeft: cardRect.left,
        cardRight: cardRect.right,
        nextCardRight: nextRect?.right ?? null,
      });
      if (targetLeft !== null && Math.abs(targetLeft - rowScrollContainer.scrollLeft) >= 1) {
        const prefersReducedMotion =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        rowScrollContainer.scrollTo({
          left: targetLeft,
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      }
    }
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [autoScrollReady, playingVideoId, selectedVideoId, upNextVideoId, channels, playingBroadcasterId, selectedChannelId]);

  useEffect(() => {
    if (
      !shouldScrollSelectedChannel({
        prevSelectedChannelId: prevSelectedChannelIdRef.current,
        selectedChannelId,
        selectedVideoId,
        playingVideoId,
        autoScrollReady,
      })
    ) {
      return;
    }

    const container = scrollContainerRef.current;
    const row = rowRefs.current.get(selectedChannelId);
    if (!container || !row) return;

    const rafId = window.requestAnimationFrame(() => {
      prevSelectedChannelIdRef.current = selectedChannelId;
      const headerHeight = stickyHeaderRef.current?.getBoundingClientRect().height ?? 0;
      const containerRect = container.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const targetTop = computeSelectedChannelScrollTop({
        currentScrollTop: container.scrollTop,
        containerTop: containerRect.top,
        rowTop: rowRect.top,
        headerHeight,
      });

      if (Math.abs(targetTop - container.scrollTop) < 1) return;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      container.scrollTo({
        top: targetTop,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [autoScrollReady, playingVideoId, selectedChannelId, channels]);

  const playingChannel =
    (playingVideoId
      ? channels.find((c) => c.videos.some((v) => v.videoId === playingVideoId))
      : undefined) ??
    (playingBroadcasterId ? channels.find((c) => c.id === playingBroadcasterId) : undefined) ??
    null;
  type HeaderPalettePhase = 'VISIBLE' | 'EXITING' | 'NEUTRAL' | 'ENTERING';
  const [phase, setPhase] = useState<HeaderPalettePhase>(() =>
    sidebarVisible && playingChannel ? 'VISIBLE' : 'NEUTRAL'
  );
  const [lockedChannel, setLockedChannel] = useState<typeof playingChannel>(() =>
    sidebarVisible ? playingChannel : null
  );

  const handleSelectVideo = (video: QuorixTvVideo) => {
    const targetChannel =
      channels.find((c) => c.videos.some((v) => v.videoId === video.videoId)) ??
      channels.find((c) => c.id === video.broadcasterId) ??
      null;
    if (
      lockedChannel &&
      targetChannel &&
      targetChannel.id !== lockedChannel.id &&
      (phase === 'VISIBLE' || phase === 'ENTERING')
    ) {
      if (prefersReducedMotion) {
        setPhase('NEUTRAL');
        setLockedChannel(null);
      } else {
        setPhase('EXITING');
      }
    }
    onSelectVideo(video);
  };

  useEffect(() => {
    if (phase === 'EXITING') {
      // Strictly freeze outgoing palette until clip-path exit transition completes.
      return;
    }
    if (sidebarVisible && playingChannel) {
      setLockedChannel(playingChannel);
      setPhase(prefersReducedMotion ? 'VISIBLE' : 'ENTERING');
    } else if (!sidebarVisible && (phase === 'VISIBLE' || phase === 'ENTERING')) {
      if (prefersReducedMotion) {
        setPhase('NEUTRAL');
        setLockedChannel(null);
      } else {
        setPhase('EXITING');
      }
    }
  }, [sidebarVisible, playingChannel, phase, prefersReducedMotion]);

  const channelPalette = lockedChannel
    ? getNetworkGeometricPalette(lockedChannel.id, lockedChannel.name)
    : null;
  const headerPrimaryColor = channelPalette?.primary ?? '#38bdf8';
  const headerSecondaryColor = channelPalette?.secondary ?? '#38bdf8';
  const headerPrimaryOpacity = channelPalette?.primaryOpacity ?? 0.12;
  const isBloombergTech = Boolean(
    lockedChannel &&
      (lockedChannel.id.toLowerCase().includes('bloomberg tech') ||
        lockedChannel.name.toLowerCase().includes('bloomberg tech'))
  );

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
            <div className="w-[100px] shrink-0 px-2 py-2 bg-[#0a0c10] border-r border-[#222] flex items-center justify-center">
              <span className="text-xs font-sans font-bold uppercase tracking-wider text-zinc-400">
                CH
              </span>
            </div>
            <div
              aria-hidden="true"
              className="relative overflow-hidden flex-1 min-w-0 self-stretch bg-[#0a0c10]"
            >
              <div
                className="absolute inset-0 pointer-events-none bg-[#0a0c10]"
                style={{
                  clipPath: phase === 'VISIBLE' || phase === 'ENTERING' ? 'inset(0 0 0 0)' : 'inset(0 0 0 100%)',
                  transition: prefersReducedMotion ? 'none' : 'clip-path 550ms ease-in-out',
                }}
                onTransitionEnd={(e) => {
                  if (e.target !== e.currentTarget || e.propertyName !== 'clip-path') return;
                  if (phase === 'EXITING') {
                    setPhase('NEUTRAL');
                    setLockedChannel(null);
                  } else if (phase === 'ENTERING') {
                    setPhase('VISIBLE');
                  }
                }}
              >
                {/* Layer 2: Narrow diagonal accent edge */}
                <div
                  className="absolute inset-0"
                  style={{
                    backgroundColor: headerPrimaryColor,
                    opacity: isBloombergTech ? headerPrimaryOpacity : 0.10,
                    clipPath: 'polygon(12px 100%, 84px 0, calc(18% + 84px) 0, calc(18% + 12px) 100%)',
                    transition: prefersReducedMotion
                      ? 'none'
                      : 'background-color 300ms ease-in-out, opacity 300ms ease-in-out',
                  }}
                />
                {/* Layer 3: Main branded plane */}
                <div
                  className="absolute inset-0"
                  style={{
                    backgroundColor: headerPrimaryColor,
                    opacity: headerPrimaryOpacity,
                    clipPath: 'polygon(calc(18% + 12px) 100%, calc(18% + 84px) 0, 100% 0, 100% 100%)',
                    transition: prefersReducedMotion
                      ? 'none'
                      : 'background-color 300ms ease-in-out, opacity 300ms ease-in-out',
                  }}
                />
                {/* Layer 4: Secondary branded plane */}
                <div
                  className="absolute inset-0"
                  style={{
                    backgroundColor: headerSecondaryColor,
                    opacity: 0.08,
                    clipPath: 'polygon(72% 100%, calc(72% + 32px) 0, 100% 0, 100% 100%)',
                    transition: prefersReducedMotion
                      ? 'none'
                      : 'background-color 300ms ease-in-out, opacity 300ms ease-in-out',
                  }}
                />
              </div>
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

              const visibleBlocks = projectedBlocks;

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
                    className="relative w-[100px] h-[100px] shrink-0 overflow-hidden border-r border-[#222] bg-[#070707] text-zinc-200 flex items-center justify-center"
                  >
                    {channel.channelAvatarUrl ? (
                      <img
                        src={channel.channelAvatarUrl}
                        alt={channel.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="w-full h-full flex items-center justify-center text-xs font-mono font-bold uppercase text-zinc-400">
                        {channel.name.slice(0, 2)}
                      </span>
                    )}
                  </div>

                  {/* Unified horizontal program-card row */}
                  <div
                    ref={(el) => {
                      if (el) {
                        rowScrollRefs.current.set(channel.id, el);
                      } else {
                        rowScrollRefs.current.delete(channel.id);
                      }
                    }}
                    className={`flex-1 min-w-0 flex items-center overflow-x-auto scrollbar-none px-2 py-2 gap-2.5 ${
                      isSelected ? 'bg-[#0a0c10]' : 'bg-[#050608]'
                    }`}
                  >
                    {liveVideo && (() => {
                      const cleanLiveTitle = formatLiveTitle(liveVideo.title);
                      const isLivePlaying = liveVideo.videoId === selectedVideoId;
                      const isLiveUpNext = !isLivePlaying && liveVideo.videoId === upNextVideoId;
                      return (
                        <button
                          key={`live-${liveVideo.videoId}`}
                          ref={(el) => {
                            if (el) {
                              cardRefs.current.set(liveVideo.videoId, el);
                            } else {
                              cardRefs.current.delete(liveVideo.videoId);
                            }
                          }}
                          type="button"
                          onClick={() => {
                            if (!isLivePlaying) {
                              handleSelectVideo(liveVideo);
                            }
                          }}
                          aria-label={`LIVE: ${cleanLiveTitle}`}
                          title={`LIVE: ${cleanLiveTitle}`}
                          className={`relative w-[260px] h-[84px] shrink-0 px-2.5 py-2 rounded text-left overflow-hidden transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] flex flex-col justify-between gap-1 ${
                            isLivePlaying
                              ? 'border border-[#38bdf8] bg-[#0c1622] text-zinc-100'
                              : 'bg-[#141821] hover:bg-[#1b2230] text-zinc-200'
                          }`}
                        >
                          {isLiveUpNext && (
                            <div className="absolute top-1.5 right-1.5 z-10 flex items-center gap-1">
                              <span
                                title="Up next"
                                aria-label="Up next"
                                className="inline-flex items-center justify-center p-0.5 rounded bg-black/85 border border-[#38bdf8]/70 text-[#38bdf8] shadow"
                              >
                                <SkipForward size={11} strokeWidth={2.5} />
                              </span>
                            </div>
                          )}
                          <div className={`flex items-center gap-1.5 ${isLiveUpNext ? 'pr-6' : ''}`}>
                            <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                            <span className="text-xs font-mono font-bold text-rose-400 uppercase tracking-wider shrink-0">
                              LIVE
                            </span>
                          </div>
                          <div className="text-sm font-sans leading-snug line-clamp-2 text-zinc-100">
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
                        const isUpNext = !isPlaying && block.videoId === upNextVideoId;
                        const progress = progressByVideoId[block.videoId];
                        const hasProgress = Boolean(progress);
                        const isCompleted = Boolean(
                          progress?.completed || (progress && progress.percent >= 98)
                        );
                        const isWatched = Boolean(isCompleted || watchedVideoIds?.has(block.videoId));
                        const isDimmed = Boolean(progress && progress.percent >= 80);
                        const decodedTitle = decodeHtmlEntities(block.video.title);
                        const durationLabel =
                          formatDuration(block.video.durationSeconds) ?? 'Duration unavailable';
                        const hasTopRightIcons = isWatched || isUpNext;
                        const topRightPaddingClass =
                          isWatched && isUpNext ? 'pr-12' : hasTopRightIcons ? 'pr-6' : '';

                        return (
                          <button
                            key={block.videoId}
                            ref={(el) => {
                              if (el) {
                                cardRefs.current.set(block.videoId, el);
                              } else {
                                cardRefs.current.delete(block.videoId);
                              }
                            }}
                            type="button"
                            onClick={() => {
                              if (!isPlaying) {
                                handleSelectVideo(block.video);
                              }
                            }}
                            aria-label={`${decodedTitle} (${durationLabel})`}
                            title={`${decodedTitle} (${durationLabel})`}
                            className={`relative w-[260px] h-[84px] shrink-0 px-2.5 py-2 rounded text-left overflow-hidden transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#38bdf8] flex flex-col justify-between gap-1 ${
                              isPlaying
                                ? 'border border-[#38bdf8] bg-[#0c1622] text-zinc-100'
                                : 'bg-[#141821] hover:bg-[#1b2230] text-zinc-200'
                            } ${isDimmed ? 'opacity-60' : ''}`}
                          >
                            {hasTopRightIcons && (
                              <div className="absolute top-1.5 right-1.5 z-10 flex items-center gap-1">
                                {isUpNext && (
                                  <span
                                    title="Up next"
                                    aria-label="Up next"
                                    className="inline-flex items-center justify-center p-0.5 rounded bg-black/85 border border-[#38bdf8]/70 text-[#38bdf8] shadow"
                                  >
                                    <SkipForward size={11} strokeWidth={2.5} />
                                  </span>
                                )}
                                {isWatched && (
                                  <span
                                    title="Watched"
                                    aria-label="Watched"
                                    className="inline-flex items-center justify-center p-0.5 rounded bg-black/85 border border-[#38bdf8]/70 text-[#38bdf8] shadow"
                                  >
                                    <Check size={11} strokeWidth={2.5} />
                                  </span>
                                )}
                              </div>
                            )}
                            <div className={`flex items-start justify-between gap-1 ${topRightPaddingClass}`}>
                              <span className="text-sm font-sans leading-snug line-clamp-2">
                                {decodedTitle}
                              </span>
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
