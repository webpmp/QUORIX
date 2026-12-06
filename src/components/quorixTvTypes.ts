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
