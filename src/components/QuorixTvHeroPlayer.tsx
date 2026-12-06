import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { type QuorixTvVideo } from './quorixTvTypes';

interface YTPlayerInstance {
  destroy: () => void;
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
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: () => void;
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
  onVideoPlaying?: (videoId: string) => void;
  onVideoWatched?: (videoId: string) => void;
  onVideoEnded?: () => void;
  onVideoError?: () => void;
}

export const QuorixTvHeroPlayer: React.FC<QuorixTvHeroPlayerProps> = ({
  video,
  playIntro,
  onVideoPlaying,
  onVideoWatched,
  onVideoEnded,
  onVideoError,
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
  const [youtubeError, setYoutubeError] = useState<boolean>(false);
  const fadeOutTimerRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);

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
    setIntroActive(playIntro);
    setIntroFadingOut(false);
    setBlackHoldActive(false);
    setYoutubeReady(false);
    setYoutubeError(false);
    return () => clearTransitionTimers();
  }, [video.videoId, playIntro]);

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

  // Mount YouTube IFrame Player API only after pre-roll completes
  useEffect(() => {
    if (introActive || youtubeError) return;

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
            autoplay: 1,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
          },
          events: {
            onReady: () => {
              if (!cancelled) setYoutubeReady(true);
            },
            onStateChange: (event) => {
              // YT.PlayerState.PLAYING === 1
              if (!cancelled && event.data === 1) {
                onVideoPlayingRef.current?.(video.videoId);
              }
              // YT.PlayerState.ENDED === 0
              if (!cancelled && event.data === 0 && !hasAdvancedRef.current) {
                hasAdvancedRef.current = true;
                onVideoEndedRef.current?.();
              }
            },
            onError: () => {
              if (!cancelled && !hasAdvancedRef.current) {
                hasAdvancedRef.current = true;
                setYoutubeError(true);
                onVideoErrorRef.current?.();
              }
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          setYoutubeError(true);
        }
      });

    return () => {
      cancelled = true;
      if (ytPlayerRef.current) {
        ytPlayerRef.current.destroy();
        ytPlayerRef.current = null;
      }
    };
  }, [introActive, youtubeError, video.videoId]);

  // Poll actual YouTube playback position vs duration; mark watched at >= 80%
  useEffect(() => {
    if (!youtubeReady || introActive || youtubeError || video.broadcastStatus === 'live') {
      return;
    }
    const timer = window.setInterval(() => {
      if (hasMarkedWatchedRef.current || !ytPlayerRef.current) return;
      const currentTime = ytPlayerRef.current.getCurrentTime?.();
      const duration = ytPlayerRef.current.getDuration?.();
      if (
        typeof currentTime === 'number' &&
        typeof duration === 'number' &&
        Number.isFinite(currentTime) &&
        Number.isFinite(duration) &&
        duration > 0 &&
        currentTime / duration >= 0.8
      ) {
        hasMarkedWatchedRef.current = true;
        onVideoWatchedRef.current?.(video.videoId);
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
      // 2. Hold solid black for 500ms before revealing the stream
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        setBlackHoldActive(false);
      }, 500);
    }, 300);
  };

  const showBlackCurtain = !introActive && !youtubeError && (!youtubeReady || blackHoldActive);

  return (
    <div className="bg-[#070707] border border-[#262626] rounded overflow-hidden">
      <div className="relative aspect-video w-full bg-black">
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
            className={`w-full h-full object-cover bg-black transition-opacity duration-300 ${
              introFadingOut ? 'opacity-0' : 'opacity-100'
            }`}
          />
        )}

        {/* Render YouTube player only after pre-roll completes */}
        {!introActive && !youtubeError && (
          <div ref={playerContainerRef} className="w-full h-full" />
        )}

        {/* Solid black curtain that fades out over 400ms once the stream is ready */}
        {!introActive && !youtubeError && (
          <div
            aria-hidden="true"
            className={`absolute inset-0 bg-black pointer-events-none transition-opacity duration-[400ms] ${
              showBlackCurtain ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {/* Graceful unavailable fallback */}
        {youtubeError && !introActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black p-4 text-center space-y-2">
            <p className="text-xs font-mono text-zinc-300">
              This video is unavailable for embedded playback.
            </p>
            <a
              href={video.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-[#38bdf8] hover:text-[#7dd3fc] transition-colors"
            >
              <span>WATCH ON YOUTUBE</span>
              <ExternalLink size={12} />
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
