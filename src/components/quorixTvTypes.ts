export type BroadcastStatus = 'live' | 'upcoming' | 'recorded';

export interface QuorixTvVideo {
  videoId: string;
  title: string;
  publishedAt: string;
  thumbnailUrl: string;
  channelId: string;
  broadcasterId: string;
  broadcasterName: string;
  url: string;
  broadcastStatus?: BroadcastStatus;
  concurrentViewers?: string;
  scheduledStartTime?: string;
  channelAvatarUrl?: string;
  durationSeconds?: number;
}

export interface QuorixTvBroadcasterSection {
  id: string;
  name: string;
  handle: string;
  channelUrl: string;
  channelId: string | null;
  channelAvatarUrl?: string;
  category?: string;
  region?: string;
  liveEligible?: boolean;
  priority?: number;
  videos: QuorixTvVideo[];
  error?: string;
}

export interface QuorixTvFeedResponse {
  broadcasters: QuorixTvBroadcasterSection[];
  liveVideos?: QuorixTvVideo[];
  fetchedAt: number;
  source?: 'youtube_api' | 'rss_fallback';
  apiWarning?: string;
}

export interface QuorixTvTickerResponse {
  ticker: string;
  videos: QuorixTvVideo[];
  fetchedAt: number;
  source?: 'youtube_api' | 'rss_fallback';
  apiWarning?: string;
}

export function formatRelativePublishedTime(publishedAt: string): string {
  if (!publishedAt) return '';
  const ts = Date.parse(publishedAt);
  if (Number.isNaN(ts)) return '';

  const diffMs = Date.now() - ts;
  if (diffMs < 60_000) return 'JUST NOW';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}M AGO`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}H AGO`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}D AGO`;

  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  }).toUpperCase();
}

export const QTV_NEW_VIDEO_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function isRecentlyPublishedVideo(publishedAt: string | undefined, nowMs: number = Date.now()): boolean {
  if (!publishedAt) return false;
  const ts = Date.parse(publishedAt);
  if (Number.isNaN(ts)) return false;
  const ageMs = nowMs - ts;
  return ageMs >= 0 && ageMs <= QTV_NEW_VIDEO_MAX_AGE_MS;
}

export function findNextTvVideo(
  broadcasters: QuorixTvBroadcasterSection[],
  currentVideo: QuorixTvVideo,
  watchedVideoIds: Set<string>
): { channelIdx: number; video: QuorixTvVideo } | null {
  if (broadcasters.length === 0) return null;

  const playingChannelIdx = broadcasters.findIndex((b) => b.id === currentVideo.broadcasterId);
  if (playingChannelIdx === -1) return null;

  const playingChannel = broadcasters[playingChannelIdx];
  const nextUnplayed = playingChannel.videos.find(
    (v) => v.videoId !== currentVideo.videoId && !watchedVideoIds.has(v.videoId)
  );
  if (nextUnplayed) {
    return { channelIdx: playingChannelIdx, video: nextUnplayed };
  }

  for (let offset = 1; offset <= broadcasters.length; offset++) {
    const idx = (playingChannelIdx + offset) % broadcasters.length;
    const videos = broadcasters[idx]?.videos ?? [];
    if (videos.length === 0) continue;
    const unplayed = videos.find((v) => v.videoId !== currentVideo.videoId && !watchedVideoIds.has(v.videoId));
    if (unplayed) return { channelIdx: idx, video: unplayed };
    const fallback = videos.find((v) => v.videoId !== currentVideo.videoId) ?? videos[0];
    if (fallback) return { channelIdx: idx, video: fallback };
  }

  return null;
}

export function selectNextChannelQueueVideo(params: {
  queueVideos: QuorixTvVideo[] | undefined;
  currentVideo: QuorixTvVideo | null;
  cycleWatchedIds: Set<string>;
}): { video: QuorixTvVideo | null; startNewCycle: boolean } {
  const { queueVideos, currentVideo, cycleWatchedIds } = params;
  if (!currentVideo || currentVideo.broadcastStatus === 'live') {
    return { video: null, startNewCycle: false };
  }
  if (!queueVideos || queueVideos.length === 0) {
    return { video: null, startNewCycle: false };
  }

  const recorded = queueVideos.filter((v) => v.broadcastStatus !== 'live');
  const live = queueVideos.find((v) => v.broadcastStatus === 'live') ?? null;

  const currentIndex = recorded.findIndex((v) => v.videoId === currentVideo.videoId);
  const searchOrder = currentIndex >= 0 ? recorded.slice(currentIndex + 1) : recorded;

  const nextUnplayed = searchOrder.find(
    (v) => v.videoId !== currentVideo.videoId && !cycleWatchedIds.has(v.videoId)
  );
  if (nextUnplayed) {
    return { video: nextUnplayed, startNewCycle: false };
  }

  if (live && live.videoId !== currentVideo.videoId) {
    return { video: live, startNewCycle: false };
  }

  const firstNextCycle = recorded.find((v) => v.videoId !== currentVideo.videoId) ?? null;
  if (firstNextCycle) {
    return { video: firstNextCycle, startNewCycle: true };
  }

  return { video: null, startNewCycle: false };
}

export function hasValidFinancialAssets(
  assets: Array<{ symbol?: string | null }> | null | undefined
): boolean {
  if (!Array.isArray(assets) || assets.length === 0) return false;
  return assets.some((a) => typeof a?.symbol === 'string' && a.symbol.trim().length > 0);
}

export function deriveUpNextTvVideoId(params: {
  isFilteredMode: boolean;
  filteredVideos: QuorixTvVideo[] | undefined;
  broadcasters: QuorixTvBroadcasterSection[];
  currentVideo: QuorixTvVideo | null;
  watchedVideoIds: Set<string>;
}): string | null {
  const { filteredVideos, currentVideo, watchedVideoIds } = params;
  return (
    selectNextChannelQueueVideo({
      queueVideos: filteredVideos,
      currentVideo,
      cycleWatchedIds: watchedVideoIds,
    }).video?.videoId ?? null
  );
}
