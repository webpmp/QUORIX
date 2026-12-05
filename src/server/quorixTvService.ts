import { XMLParser } from 'fast-xml-parser';

export interface QuorixTvVideo {
  videoId: string;
  title: string;
  publishedAt: string;
  thumbnailUrl: string;
  channelId: string;
  broadcasterId: string;
  broadcasterName: string;
  url: string;
}

export interface QuorixTvBroadcasterSection {
  id: string;
  name: string;
  handle: string;
  channelUrl: string;
  channelId: string | null;
  videos: QuorixTvVideo[];
  error?: string;
}

export interface QuorixTvFeedResponse {
  broadcasters: QuorixTvBroadcasterSection[];
  fetchedAt: number;
}

interface BroadcasterConfig {
  id: string;
  name: string;
  handle: string;
  channelUrl: string;
}

const BROADCASTERS: BroadcasterConfig[] = [
  {
    id: 'bloomberg',
    name: 'Bloomberg Television',
    handle: 'markets',
    channelUrl: 'https://www.youtube.com/@markets',
  },
  {
    id: 'yahoo-finance',
    name: 'Yahoo Finance',
    handle: 'YahooFinance',
    channelUrl: 'https://www.youtube.com/@YahooFinance',
  },
  {
    id: 'schwab-network',
    name: 'Schwab Network',
    handle: 'SchwabNetwork',
    channelUrl: 'https://www.youtube.com/@SchwabNetwork',
  },
  {
    id: 'cnbc-tv18',
    name: 'CNBC-TV18',
    handle: 'CNBC-TV18',
    channelUrl: 'https://www.youtube.com/@CNBC-TV18',
  },
];

const CHANNEL_ID_CACHE = new Map<string, string>();
const FEED_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_VIDEOS_PER_BROADCASTER = 15;

let cachedFeed: QuorixTvFeedResponse | null = null;
let inFlightFeed: Promise<QuorixTvFeedResponse> | null = null;

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
});

async function resolveChannelId(handle: string): Promise<string | null> {
  const cached = CHANNEL_ID_CACHE.get(handle);
  if (cached) return cached;

  try {
    const res = await fetch(`https://www.youtube.com/@${encodeURIComponent(handle)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; QUORIX/1.0)',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const match =
      html.match(/channel_id=([A-Za-z0-9_-]{24})/) ||
      html.match(/"externalId":"([A-Za-z0-9_-]{24})"/);
    if (!match?.[1]) return null;
    CHANNEL_ID_CACHE.set(handle, match[1]);
    return match[1];
  } catch {
    return null;
  }
}

function normalizeEntries(rawEntries: unknown): Record<string, unknown>[] {
  if (!rawEntries) return [];
  const list = Array.isArray(rawEntries) ? rawEntries : [rawEntries];
  return list.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
}

async function fetchBroadcasterVideos(
  broadcaster: BroadcasterConfig
): Promise<QuorixTvBroadcasterSection> {
  const channelId = await resolveChannelId(broadcaster.handle);
  if (!channelId) {
    return {
      ...broadcaster,
      channelId: null,
      videos: [],
      error: 'Channel unavailable',
    };
  }

  try {
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
    const res = await fetch(feedUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; QUORIX/1.0)' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        ...broadcaster,
        channelId,
        videos: [],
        error: `Feed unavailable (${res.status})`,
      };
    }

    const xml = await res.text();
    const parsed = xmlParser.parse(xml) as {
      feed?: { entry?: unknown };
    };
    const entries = normalizeEntries(parsed?.feed?.entry);

    const videos: QuorixTvVideo[] = [];
    for (const entry of entries) {
      const videoId = typeof entry['yt:videoId'] === 'string' ? entry['yt:videoId'].trim() : '';
      const title = typeof entry.title === 'string' ? entry.title.trim() : '';
      const publishedAt = typeof entry.published === 'string' ? entry.published.trim() : '';
      if (!videoId || !title) continue;

      const mediaGroup = entry['media:group'] as Record<string, unknown> | undefined;
      const mediaThumb = mediaGroup?.['media:thumbnail'] as Record<string, unknown> | undefined;
      const thumbnailUrl =
        (typeof mediaThumb?.['@_url'] === 'string' && mediaThumb['@_url'].trim()) ||
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      videos.push({
        videoId,
        title,
        publishedAt,
        thumbnailUrl,
        channelId,
        broadcasterId: broadcaster.id,
        broadcasterName: broadcaster.name,
        url: `https://www.youtube.com/watch?v=${videoId}`,
      });

      if (videos.length >= MAX_VIDEOS_PER_BROADCASTER) break;
    }

    return {
      ...broadcaster,
      channelId,
      videos,
      ...(videos.length === 0 ? { error: 'No recent videos available' } : {}),
    };
  } catch {
    return {
      ...broadcaster,
      channelId,
      videos: [],
      error: 'Unable to load videos',
    };
  }
}

export async function getQuorixTvVideos(forceRefresh = false): Promise<QuorixTvFeedResponse> {
  const now = Date.now();
  if (!forceRefresh && cachedFeed && now - cachedFeed.fetchedAt < FEED_CACHE_TTL_MS) {
    return cachedFeed;
  }

  if (inFlightFeed) {
    return inFlightFeed;
  }

  inFlightFeed = (async () => {
    try {
      const broadcasters = await Promise.all(BROADCASTERS.map(fetchBroadcasterVideos));
      const result: QuorixTvFeedResponse = {
        broadcasters,
        fetchedAt: Date.now(),
      };
      if (broadcasters.some((b) => b.videos.length > 0)) {
        cachedFeed = result;
      }
      return result;
    } finally {
      inFlightFeed = null;
    }
  })();

  return inFlightFeed;
}
