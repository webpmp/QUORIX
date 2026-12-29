import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { hasValidFinancialAssets, type QuorixTvVideo } from './quorixTvTypes';
import { QuorixTvAssetPanel } from './QuorixTvAssetPanel';
import type { QuorixTvAsset, ProgressiveTranscriptAsset } from '../server/quorixTvAssetService';

interface YTPlayerInstance {
  destroy: () => void;
  playVideo?: () => void;
  getCurrentTime?: () => number;
  getDuration?: () => number;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existingReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (existingReady) existingReady();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API failed to initialize'));
      }
    };

    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => reject(new Error('Failed to load YouTube IFrame API'));
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

interface QuorixTvHeroPlayerProps {
  video: QuorixTvVideo;
  playIntro: boolean;
  introHeight?: number | null;
  floating?: boolean;
  initialTimeSeconds?: number;
  initialPlaying?: boolean;
  onPlaybackStateChange?: (videoId: string, timeSeconds: number, isPlaying: boolean) => void;
  onVideoProgress?: (
    videoId: string,
    currentTimeSeconds: number,
    durationSeconds: number,
    ended: boolean
  ) => void;
  onNavigateGp?: (symbol: string) => void;
  onVideoPlaying?: (videoId: string) => void;
  onVideoWatched?: (videoId: string) => void;
  onVideoEnded?: () => void;
  onVideoError?: () => void;
  onAssetPanelVisibilityChange?: (visible: boolean) => void;
}

export type YouTubePlaybackErrorKind =
  | 'embed_disabled'
  | 'not_found'
  | 'temporary'
  | 'api_load_failed';

export interface YouTubePlaybackErrorInfo {
  kind: YouTubePlaybackErrorKind;
  confirmedUnavailable: boolean;
  label: string;
}

const confirmedUnavailableVideoIds = new Map<string, YouTubePlaybackErrorInfo>();

export function classifyYouTubeError(code: number | null | undefined): YouTubePlaybackErrorInfo {
  if (code === 100) {
    return {
      kind: 'not_found',
      confirmedUnavailable: true,
      label: 'SIGNAL UNAVAILABLE',
    };
  }
  if (code === 101 || code === 150) {
    return {
      kind: 'embed_disabled',
      confirmedUnavailable: true,
      label: 'EMBED RESTRICTED',
    };
  }
  return {
    kind: 'temporary',
    confirmedUnavailable: false,
    label: 'PLAYBACK INTERRUPTED',
  };
}

export function getConfirmedUnavailableError(videoId: string): YouTubePlaybackErrorInfo | null {
  return confirmedUnavailableVideoIds.get(videoId) ?? null;
}

export function isVideoConfirmedUnavailable(videoId: string): boolean {
  return confirmedUnavailableVideoIds.has(videoId);
}

export function markVideoConfirmedUnavailable(
  videoId: string,
  info: YouTubePlaybackErrorInfo
): void {
  if (info.confirmedUnavailable) {
    confirmedUnavailableVideoIds.set(videoId, info);
  }
}

export function clearConfirmedUnavailableVideos(): void {
  confirmedUnavailableVideoIds.clear();
}

const ASSET_PANEL_PREF_KEY = 'quorix_tv_asset_panel_open';

export const QuorixTvHeroPlayer: React.FC<QuorixTvHeroPlayerProps> = ({
  video,
  playIntro,
  introHeight,
  floating = false,
  initialTimeSeconds,
  initialPlaying = true,
  onPlaybackStateChange,
  onVideoProgress,
  onNavigateGp,
  onVideoPlaying,
  onVideoWatched,
  onVideoEnded,
  onVideoError,
  onAssetPanelVisibilityChange,
}) => {
  const introVideoRef = useRef<HTMLVideoElement | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const hasAdvancedRef = useRef<boolean>(false);
  const hasMarkedWatchedRef = useRef<boolean>(false);
  const onVideoPlayingRef = useRef(onVideoPlaying);
  const onVideoWatchedRef = useRef(onVideoWatched);
  const onVideoEndedRef = useRef(onVideoEnded);
  const onVideoErrorRef = useRef(onVideoError);
  onVideoPlayingRef.current = onVideoPlaying;
  onVideoWatchedRef.current = onVideoWatched;
  onVideoEndedRef.current = onVideoEnded;
  onVideoErrorRef.current = onVideoError;

  const [introActive, setIntroActive] = useState<boolean>(playIntro);
  const [introFadingOut, setIntroFadingOut] = useState<boolean>(false);
  const [blackHoldActive, setBlackHoldActive] = useState<boolean>(false);
  const [youtubeReady, setYoutubeReady] = useState<boolean>(false);
  const [youtubeErrorInfo, setYoutubeErrorInfo] = useState<YouTubePlaybackErrorInfo | null>(null);
  const youtubeError = youtubeErrorInfo !== null;
  const [hasStartedPlayingOnce, setHasStartedPlayingOnce] = useState<boolean>(false);
  const [activeMentionSymbol, setActiveMentionSymbol] = useState<string | null>(null);
  const fadeOutTimerRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);

  const [isPanelOpen, setIsPanelOpen] = useState<boolean>(() => {
    try {
      const saved = sessionStorage.getItem(ASSET_PANEL_PREF_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [userOpenedEmpty, setUserOpenedEmpty] = useState<boolean>(false);
  const [assetState, setAssetState] = useState<{
    videoId: string;
    status: 'idle' | 'loading' | 'ok' | 'unavailable' | 'error';
    assets: QuorixTvAsset[];
    message?: string;
  }>({
    videoId: video.videoId,
    status: 'idle',
    assets: [],
    message: undefined,
  });
  const isCurrentVideoAssetState = assetState.videoId === video.videoId;
  const assetStatus = isCurrentVideoAssetState ? assetState.status : 'idle';
  const assets = isCurrentVideoAssetState ? assetState.assets : [];
  const assetMessage = isCurrentVideoAssetState ? assetState.message : undefined;
  const pendingTranscriptAssetsRef = useRef<ProgressiveTranscriptAsset[]>([]);
  const activeVideoIdRef = useRef<string>(video.videoId);
  activeVideoIdRef.current = video.videoId;
  const isPlayingRef = useRef<boolean>(initialPlaying);
  const pendingAutoplayRef = useRef<boolean>(initialPlaying);
  const onPlaybackStateChangeRef = useRef(onPlaybackStateChange);
  onPlaybackStateChangeRef.current = onPlaybackStateChange;
  const onVideoProgressRef = useRef(onVideoProgress);
  onVideoProgressRef.current = onVideoProgress;

  const togglePanel = () => {
    const currentlyVisible = showSidebarToggle && layoutSettled && isPanelOpen && (assets.length > 0 || userOpenedEmpty);
    const next = !currentlyVisible;
    setUserOpenedEmpty(next);
    setIsPanelOpen(next);
    try {
      sessionStorage.setItem(ASSET_PANEL_PREF_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  };

  // Restore cached asset state for this video if available, otherwise reset (preserve user's sidebar preference)
  useEffect(() => {
    setUserOpenedEmpty(false);
    pendingTranscriptAssetsRef.current = [];
    const targetVideoId = video.videoId;
    try {
      const raw = sessionStorage.getItem(`quorix_tv_assets_v2_${targetVideoId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          status?: 'ok' | 'unavailable';
          assets?: QuorixTvAsset[];
          message?: string;
        };
        if (parsed && (parsed.status === 'ok' || parsed.status === 'unavailable') && Array.isArray(parsed.assets)) {
          setAssetState({
            videoId: targetVideoId,
            status: parsed.status,
            assets: parsed.assets,
            message: parsed.message,
          });
          return;
        }
      }
    } catch {
      // ignore storage errors
    }
    setAssetState({
      videoId: targetVideoId,
      status: 'idle',
      assets: [],
      message: undefined,
    });
  }, [video.videoId]);

  // Persist asset state per video so unmount/remount preserves ticker contents and order
  useEffect(() => {
    if (assetState.videoId !== video.videoId) return;
    if (assetState.status !== 'ok' && assetState.status !== 'unavailable') return;
    try {
      sessionStorage.setItem(
        `quorix_tv_assets_v2_${video.videoId}`,
        JSON.stringify({ status: assetState.status, assets: assetState.assets, message: assetState.message })
      );
    } catch {
      // ignore storage errors
    }
  }, [video.videoId, assetState]);

  // Two-stage asset identification: title-first (instant), then transcript+AI (background)
  useEffect(() => {
    if (!video.videoId) {
      return;
    }

    const controller = new AbortController();
    const requestVideoId = video.videoId;
    let hasTitleAssets = false;
    setAssetState((prev) =>
      prev.videoId === requestVideoId && prev.status === 'idle'
        ? { ...prev, status: 'loading' }
        : prev
    );

    const params = new URLSearchParams({
      videoId: requestVideoId,
      title: video.title || '',
    });

    // Stage 1: Instant title-based identification
    fetch(`/api/quorix-tv/assets/title?${params.toString()}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (controller.signal.aborted || activeVideoIdRef.current !== requestVideoId) return;
        if (data?.status === 'ok' && Array.isArray(data.assets) && data.assets.length > 0) {
          hasTitleAssets = true;
          setAssetState((prev) => {
            if (prev.videoId !== requestVideoId) return prev;
            const map = new Map<string, QuorixTvAsset>();
            for (const a of prev.assets) map.set(a.symbol, a);
            for (const a of data.assets as QuorixTvAsset[]) {
              if (!map.has(a.symbol)) map.set(a.symbol, a);
            }
            return {
              videoId: requestVideoId,
              status: 'ok',
              assets: Array.from(map.values()),
              message: undefined,
            };
          });
        }
      })
      .catch(() => {
        // Title endpoint failure is non-fatal; transcript stage will still run
      });

    // Stage 2: Authoritative transcript + metadata identification (reconciles any stale cached symbols)
    fetch(`/api/quorix-tv/assets?${params.toString()}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (controller.signal.aborted || activeVideoIdRef.current !== requestVideoId) return;
        if (data?.status === 'ok' && Array.isArray(data.assets) && data.assets.length > 0) {
          setAssetState((prev) => {
            if (prev.videoId !== requestVideoId) return prev;
            const authoritative = new Map<string, QuorixTvAsset>();
            for (const a of data.assets as QuorixTvAsset[]) {
              if (!authoritative.has(a.symbol)) authoritative.set(a.symbol, a);
            }
            return {
              videoId: requestVideoId,
              status: 'ok',
              assets: Array.from(authoritative.values()),
              message: undefined,
            };
          });
        } else if (!hasTitleAssets) {
          setAssetState((prev) => {
            if (prev.videoId !== requestVideoId || prev.assets.length > 0) return prev;
            return {
              videoId: requestVideoId,
              status: 'unavailable',
              assets: [],
              message: undefined,
            };
          });
        }
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || activeVideoIdRef.current !== requestVideoId || hasTitleAssets) return;
        setAssetState((prev) => {
          if (prev.videoId !== requestVideoId || prev.assets.length > 0) return prev;
          return {
            videoId: requestVideoId,
            status: 'unavailable',
            assets: [],
            message: undefined,
          };
        });
      });

    // Stage 3: Progressive timestamped transcript discovery (queued by playback timestamp)
    fetch(`/api/quorix-tv/assets/transcript?${params.toString()}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (controller.signal.aborted || activeVideoIdRef.current !== requestVideoId) return;
        if (data?.status === 'ok' && Array.isArray(data.assets) && data.assets.length > 0) {
          pendingTranscriptAssetsRef.current = data.assets;
        }
      })
      .catch(() => {
        // Transcript unavailability is non-fatal; preserve metadata-derived cards
      });

    return () => controller.abort();
  }, [video.videoId, video.title, introActive, youtubeReady, youtubeError]);

  const tickerKey = assets.map((a) => `${a.symbol}:${a.category}`).join(',');

  // Periodically refresh quotes every 60s without overlapping requests or re-running AI
  useEffect(() => {
    if (assetStatus !== 'ok' || !tickerKey) return;
    let inFlight = false;
    const controller = new AbortController();

    const interval = window.setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      fetch(`/api/quorix-tv/assets/quotes?items=${encodeURIComponent(tickerKey)}`, {
        signal: controller.signal,
      })
        .then((r) => r.json())
        .then((data) => {
          if (controller.signal.aborted || !data?.quotes) return;
          setAssetState((prev) => {
            if (prev.videoId !== video.videoId) return prev;
            return {
              ...prev,
              assets: prev.assets.map((a) => {
              const q = data.quotes[a.symbol];
              if (
                !q ||
                typeof q.price !== 'number' ||
                !Number.isFinite(q.price) ||
                q.price <= 0 ||
                typeof q.changePercent !== 'number' ||
                !Number.isFinite(q.changePercent) ||
                !Array.isArray(q.sparkline) ||
                q.sparkline.length < 2
              ) {
                return a;
              }
              return { ...a, ...q };
            }),
            };
          });
        })
        .catch(() => {
          // Preserve previous valid quotes on temporary refresh failure
        })
        .finally(() => {
          inFlight = false;
        });
    }, 60_000);

    return () => {
      window.clearInterval(interval);
      controller.abort();
    };
  }, [assetStatus, tickerKey, video.videoId]);

  const clearTransitionTimers = () => {
    if (fadeOutTimerRef.current !== null) {
      window.clearTimeout(fadeOutTimerRef.current);
      fadeOutTimerRef.current = null;
    }
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  // Reset pre-roll and YouTube state whenever a new video is selected
  useEffect(() => {
    clearTransitionTimers();
    hasAdvancedRef.current = false;
    hasMarkedWatchedRef.current = false;
    pendingAutoplayRef.current = true;
    setIntroActive(playIntro);
    setIntroFadingOut(false);
    setBlackHoldActive(false);
    setYoutubeReady(false);
    const cachedError = getConfirmedUnavailableError(video.videoId);
    setYoutubeErrorInfo(cachedError);
    if (cachedError && !hasAdvancedRef.current) {
      hasAdvancedRef.current = true;
      onVideoErrorRef.current?.();
    }
    setHasStartedPlayingOnce(false);
    setLayoutSettled(() => {
      try {
        return sessionStorage.getItem(`quorix_tv_layout_settled_${video.videoId}`) === 'true';
      } catch {
        return false;
      }
    });
    remainingSettlingMsRef.current = 15_000;
    settlingStartedAtRef.current = null;
    if (settlingTimerRef.current !== null) {
      window.clearTimeout(settlingTimerRef.current);
      settlingTimerRef.current = null;
    }
    return () => clearTransitionTimers();
  }, [video.videoId]);

  // Safety timeout, explicit play() check, & cleanup for the 10-second pre-roll intro
  useEffect(() => {
    if (!introActive) return;

    const videoEl = introVideoRef.current;
    if (videoEl) {
      videoEl.muted = false;
      const playPromise = videoEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          videoEl.muted = true;
          const mutedPlay = videoEl.play();
          if (mutedPlay && typeof mutedPlay.catch === 'function') {
            mutedPlay.catch(() => setIntroActive(false));
          }
        });
      }
    }

    const safetyTimer = window.setTimeout(() => {
      setIntroActive(false);
    }, 12_000);

    return () => {
      window.clearTimeout(safetyTimer);
      if (introVideoRef.current) {
        introVideoRef.current.pause();
        introVideoRef.current.removeAttribute('src');
        introVideoRef.current.load();
      }
    };
  }, [introActive, video.videoId]);

  // Mount YouTube IFrame Player API immediately (behind pre-roll if introActive) so it is ready when pre-roll ends
  useEffect(() => {
    if (youtubeError) return;

    let cancelled = false;

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !playerContainerRef.current) return;

        if (ytPlayerRef.current) {
          ytPlayerRef.current.destroy();
          ytPlayerRef.current = null;
        }

        const mountEl = document.createElement('div');
        mountEl.className = 'w-full h-full';
        playerContainerRef.current.innerHTML = '';
        playerContainerRef.current.appendChild(mountEl);

        ytPlayerRef.current = new YT.Player(mountEl, {
          videoId: video.videoId,
          playerVars: {
            autoplay: !introActive ? 1 : 0,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            ...(initialTimeSeconds && initialTimeSeconds > 0
              ? { start: Math.floor(initialTimeSeconds) }
              : {}),
          },
          events: {
            onReady: (event: { target: YTPlayerInstance }) => {
              if (!cancelled) {
                setYoutubeReady(true);
                if (!introActive && pendingAutoplayRef.current) {
                  event?.target?.playVideo?.();
                }
              }
            },
            onStateChange: (event) => {
              // YT.PlayerState.PLAYING === 1, PAUSED === 2
              if (!cancelled && event.data === 1) {
                pendingAutoplayRef.current = false;
                isPlayingRef.current = true;
                setIsPlayerPlaying(true);
                setHasStartedPlayingOnce(true);
                onVideoPlayingRef.current?.(video.videoId);
                const t = ytPlayerRef.current?.getCurrentTime?.() ?? 0;
                onPlaybackStateChangeRef.current?.(video.videoId, t, true);
              } else if (!cancelled && event.data === 2) {
                pendingAutoplayRef.current = false;
                isPlayingRef.current = false;
                setIsPlayerPlaying(false);
                const t = ytPlayerRef.current?.getCurrentTime?.() ?? 0;
                const d = ytPlayerRef.current?.getDuration?.() ?? 0;
                onPlaybackStateChangeRef.current?.(video.videoId, t, false);
                if (video.broadcastStatus !== 'live' && Number.isFinite(d) && d > 0) {
                  onVideoProgressRef.current?.(video.videoId, t, d, false);
                }
              }
              // YT.PlayerState.ENDED === 0
              if (!cancelled && event.data === 0 && !hasAdvancedRef.current) {
                hasAdvancedRef.current = true;
                const d = ytPlayerRef.current?.getDuration?.() ?? 0;
                const t = ytPlayerRef.current?.getCurrentTime?.() ?? d;
                if (video.broadcastStatus !== 'live') {
                  onVideoProgressRef.current?.(video.videoId, t, d, true);
                }
                onVideoEndedRef.current?.();
              }
            },
            onError: (event) => {
              if (!cancelled && !hasAdvancedRef.current) {
                hasAdvancedRef.current = true;
                const info = classifyYouTubeError(event?.data);
                if (info.confirmedUnavailable) {
                  markVideoConfirmedUnavailable(video.videoId, info);
                }
                setYoutubeErrorInfo(info);
                onVideoErrorRef.current?.();
              }
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          setYoutubeErrorInfo({
            kind: 'api_load_failed',
            confirmedUnavailable: false,
            label: 'PLAYER UNAVAILABLE',
          });
        }
      });

    return () => {
      cancelled = true;
      if (ytPlayerRef.current) {
        ytPlayerRef.current.destroy();
        ytPlayerRef.current = null;
      }
    };
  }, [youtubeError, video.videoId]);

  // Poll actual YouTube playback position for progressive transcript assets and watched-status (>= 80%)
  useEffect(() => {
    if (!youtubeReady || introActive || youtubeError) {
      return;
    }
    const timer = window.setInterval(() => {
      if (!ytPlayerRef.current) return;
      const currentTime = ytPlayerRef.current.getCurrentTime?.();
      const duration = ytPlayerRef.current.getDuration?.();
      if (typeof currentTime === 'number' && Number.isFinite(currentTime)) {
        if (pendingTranscriptAssetsRef.current.length > 0) {
          const eligible = pendingTranscriptAssetsRef.current.filter(
            (a) => a.timestampSeconds <= currentTime
          );
          const latestMention = eligible.length > 0 ? eligible[eligible.length - 1].symbol : null;
          setActiveMentionSymbol((prev) => (prev === latestMention ? prev : latestMention));
          if (isPlayingRef.current) {
            const eligibleSymbols = new Set(eligible.map((e) => e.symbol));
            const allTranscriptSymbols = new Set(pendingTranscriptAssetsRef.current.map((t) => t.symbol));
            setAssetState((prev) => {
              if (prev.videoId !== video.videoId) return prev;
              const base = prev.assets.filter(
                (p) => !allTranscriptSymbols.has(p.symbol) || eligibleSymbols.has(p.symbol)
              );
              const existing = new Set(base.map((p) => p.symbol));
              const additions = eligible.filter((e) => !existing.has(e.symbol));
              if (additions.length === 0 && base.length === prev.assets.length) return prev;
              return {
                videoId: video.videoId,
                status: eligible.length > 0 ? 'ok' : prev.status,
                assets: [...base, ...additions],
                message: prev.message,
              };
            });
          }
        }
      }
      if (
        video.broadcastStatus !== 'live' &&
        typeof currentTime === 'number' &&
        typeof duration === 'number' &&
        Number.isFinite(currentTime) &&
        Number.isFinite(duration) &&
        duration > 0
      ) {
        onVideoProgressRef.current?.(video.videoId, currentTime, duration, false);
        if (!hasMarkedWatchedRef.current && currentTime / duration >= 0.8) {
          hasMarkedWatchedRef.current = true;
          onVideoWatchedRef.current?.(video.videoId);
        }
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [youtubeReady, introActive, youtubeError, video.videoId, video.broadcastStatus]);

  const handleIntroComplete = () => {
    if (introFadingOut || !introActive) return;
    setIntroFadingOut(true);
    clearTransitionTimers();
    // 1. Fade pre-roll to solid black over 300ms
    fadeOutTimerRef.current = window.setTimeout(() => {
      fadeOutTimerRef.current = null;
      setIntroActive(false);
      setIntroFadingOut(false);
      setBlackHoldActive(true);
      if (pendingAutoplayRef.current) {
        ytPlayerRef.current?.playVideo?.();
      }
      // 2. Hold solid black for 500ms before revealing the stream
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        setBlackHoldActive(false);
      }, 500);
    }, 300);
  };

  const [wasFloating, setWasFloating] = useState<boolean>(floating);
  const showBlackCurtain = !floating && !wasFloating && !youtubeError && (introActive || !youtubeReady || blackHoldActive || !hasStartedPlayingOnce);

  useEffect(() => {
    if (floating) {
      setWasFloating(true);
    }
  }, [floating]);

  const [isPlayerPlaying, setIsPlayerPlaying] = useState<boolean>(initialPlaying);
  const [layoutSettled, setLayoutSettled] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(`quorix_tv_layout_settled_${video.videoId}`) === 'true';
    } catch {
      return false;
    }
  });
  const settlingTimerRef = useRef<number | null>(null);
  const remainingSettlingMsRef = useRef<number>(15_000);
  const settlingStartedAtRef = useRef<number | null>(null);
  const [controlsVisible, setControlsVisible] = useState<boolean>(false);
  const controlsTimerRef = useRef<number | null>(null);

  const bumpControlsVisibility = () => {
    setControlsVisible(true);
    if (controlsTimerRef.current !== null) {
      window.clearTimeout(controlsTimerRef.current);
      controlsTimerRef.current = null;
    }
    if (isPlayerPlaying) {
      controlsTimerRef.current = window.setTimeout(() => {
        controlsTimerRef.current = null;
        setControlsVisible(false);
      }, 4000);
    }
  };

  useEffect(() => {
    if (!introActive && youtubeReady && !youtubeError) {
      bumpControlsVisibility();
    }
    return () => {
      if (controlsTimerRef.current !== null) {
        window.clearTimeout(controlsTimerRef.current);
        controlsTimerRef.current = null;
      }
    };
  }, [video.videoId, introActive, youtubeReady, youtubeError, isPlayerPlaying]);

  // 15-second continuous-playback settling timer before revealing sidebar & resizing
  useEffect(() => {
    if (layoutSettled || introActive || !youtubeReady || youtubeError) return;

    if (isPlayerPlaying) {
      settlingStartedAtRef.current = Date.now();
      settlingTimerRef.current = window.setTimeout(() => {
        settlingTimerRef.current = null;
        settlingStartedAtRef.current = null;
        remainingSettlingMsRef.current = 0;
        setLayoutSettled(true);
      }, remainingSettlingMsRef.current);
    } else if (settlingStartedAtRef.current !== null) {
      const elapsed = Date.now() - settlingStartedAtRef.current;
      remainingSettlingMsRef.current = Math.max(0, remainingSettlingMsRef.current - elapsed);
      settlingStartedAtRef.current = null;
    }

    return () => {
      if (settlingTimerRef.current !== null) {
        window.clearTimeout(settlingTimerRef.current);
        settlingTimerRef.current = null;
      }
      if (settlingStartedAtRef.current !== null) {
        const elapsed = Date.now() - settlingStartedAtRef.current;
        remainingSettlingMsRef.current = Math.max(0, remainingSettlingMsRef.current - elapsed);
        settlingStartedAtRef.current = null;
      }
    };
  }, [layoutSettled, introActive, youtubeReady, youtubeError, isPlayerPlaying, video.videoId]);

  useEffect(() => {
    if (!layoutSettled) return;
    try {
      sessionStorage.setItem(`quorix_tv_layout_settled_${video.videoId}`, 'true');
    } catch {
      // ignore storage errors
    }
  }, [layoutSettled, video.videoId]);

  const showSidebarToggle = !floating && !introActive && youtubeReady && !youtubeError;
  const hasValidAssets = hasValidFinancialAssets(assets);
  const [sidebarDelayReady, setSidebarDelayReady] = useState(false);
  useEffect(() => {
    if (floating || introActive || !youtubeReady || youtubeError) {
      if (!wasFloating) {
        setSidebarDelayReady(false);
      }
      return;
    }
    if (wasFloating || layoutSettled) {
      setSidebarDelayReady(true);
      return;
    }
    setSidebarDelayReady(false);
    const timer = window.setTimeout(() => {
      setSidebarDelayReady(true);
    }, 12_000);
    return () => window.clearTimeout(timer);
  }, [video.videoId, floating, wasFloating, layoutSettled, introActive, youtubeReady, youtubeError]);
  const effectiveSidebarDelayReady = wasFloating || layoutSettled || sidebarDelayReady;
  const panelOpen = !floating && !introActive && !youtubeError && layoutSettled && effectiveSidebarDelayReady && isPanelOpen && hasValidAssets;

  useEffect(() => {
    onAssetPanelVisibilityChange?.(panelOpen);
  }, [panelOpen, onAssetPanelVisibilityChange]);
  const [sidebarTransitionComplete, setSidebarTransitionComplete] = useState(false);

  useEffect(() => {
    if (!panelOpen) {
      setSidebarTransitionComplete(false);
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isMobile =
      typeof window !== 'undefined' &&
      !window.matchMedia?.('(min-width: 768px)').matches;
    if (reducedMotion || isMobile) {
      setSidebarTransitionComplete(true);
    }
  }, [panelOpen, video.videoId]);

  return (
    <div
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === 'padding-right' && panelOpen) {
          setSidebarTransitionComplete(true);
        }
      }}
      className={
        floating
          ? 'bg-black overflow-hidden relative w-full'
          : `bg-[#070707] border border-[#262626] rounded overflow-hidden relative flex flex-col md:block transition-[padding] duration-500 ease-in-out ${
              panelOpen ? 'md:pr-[220px] lg:pr-[240px]' : ''
            }`
      }
    >
      <div
        style={
          floating
            ? undefined
            : introActive && introHeight
              ? { height: `${introHeight}px` }
              : undefined
        }
        className={
          floating
            ? 'relative aspect-video w-full bg-black group'
            : introActive && introHeight
              ? 'relative w-full overflow-hidden bg-black group'
              : 'relative aspect-video w-full overflow-hidden bg-black group'
        }
        onMouseMove={bumpControlsVisibility}
        onMouseEnter={bumpControlsVisibility}
        onTouchStart={bumpControlsVisibility}
      >
        {/* YouTube-style icon-only toggle ~30px left of YouTube volume/speaker control */}
        {showSidebarToggle && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              bumpControlsVisibility();
              togglePanel();
            }}
            onFocus={bumpControlsVisibility}
            aria-label={panelOpen ? 'Hide sidebar' : 'Show sidebar'}
            aria-expanded={panelOpen}
            title={panelOpen ? 'Hide sidebar' : 'Show sidebar'}
            className={`absolute top-[6px] right-[174px] z-[100] bg-transparent border-0 p-[6px] cursor-pointer inline-flex items-center justify-center hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-[0.85] hover:scale-[1.06] active:scale-[0.96] transition-[opacity,transform] duration-[600ms] ease-in-out [filter:drop-shadow(0_1px_3px_rgba(0,0,0,0.75))] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/60 ${
              controlsVisible ? 'opacity-[0.85]' : 'opacity-0'
            }`}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#ffffff"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="4" width="18" height="16" rx="3" />
              {isPanelOpen && <line x1="15" y1="4" x2="15" y2="20" />}
            </svg>
          </button>
        )}
        {/* 10-second QUORIX TV pre-roll introduction */}
        {introActive && (
          <video
            ref={introVideoRef}
            src="/videos/quorix-tv-intro.mp4"
            autoPlay
            playsInline
            preload="auto"
            onEnded={handleIntroComplete}
            onError={handleIntroComplete}
            className={`absolute inset-0 z-20 w-full h-full object-cover bg-black transition-opacity duration-300 ${
              introFadingOut ? 'opacity-0' : 'opacity-100'
            }`}
          />
        )}

        {/* YouTube player (mounted behind pre-roll so it is ready immediately) */}
        {!youtubeError && (
          <div ref={playerContainerRef} className="absolute inset-0 z-0 w-full h-full" />
        )}

        {/* Solid black curtain (z-10, between z-0 YouTube and z-20 pre-roll) that fades out over 400ms once playback starts */}
        {!youtubeError && (
          <div
            aria-hidden="true"
            className={`absolute inset-0 z-10 bg-black pointer-events-none transition-opacity duration-[400ms] ${
              showBlackCurtain ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {/* Minimal CRT-styled playback fallback */}
        {youtubeErrorInfo && !introActive && (
          <div
            role="status"
            aria-label={youtubeErrorInfo.label}
            className="absolute inset-0 flex flex-col items-center justify-center bg-[#050608] border border-[#1f2937] p-4 text-center gap-2.5"
            style={{
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0px, rgba(255,255,255,0.025) 1px, transparent 1px, transparent 3px)',
            }}
          >
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded border border-[#38bdf8]/30 bg-black/70">
              <span className="w-1.5 h-1.5 rounded-full bg-[#38bdf8]/80" aria-hidden="true" />
              <span className="text-xs font-mono uppercase tracking-[0.14em] text-zinc-200">
                {youtubeErrorInfo.label}
              </span>
            </div>
            <a
              href={video.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-[#38bdf8] hover:text-[#7dd3fc] transition-colors"
            >
              <span>WATCH ON YOUTUBE</span>
              <ExternalLink size={12} />
            </a>
          </div>
        )}
      </div>

      {panelOpen && (
        <QuorixTvAssetPanel
          videoId={video.videoId}
          broadcasterId={video.broadcasterId}
          broadcasterName={video.broadcasterName}
          assets={assets}
          status={assetStatus === 'idle' ? 'loading' : assetStatus}
          message={assetMessage}
          activeMentionSymbol={activeMentionSymbol}
          isPlaying={isPlayerPlaying}
          revealReady={sidebarTransitionComplete}
          onSelectAsset={(sym) => onNavigateGp?.(sym)}
        />
      )}
    </div>
  );
};
