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
  channelId?: string;
}

const BROADCASTERS: BroadcasterConfig[] = [
  {
    id: 'bloomberg',
    name: 'Bloomberg Television',
    handle: 'markets',
    channelUrl: 'https://www.youtube.com/@markets',
    channelId: 'UCIALMKvObZNtJ6AmdCLP7Lg',
  },
  {
    id: 'cnbc-television',
    name: 'CNBC Television',
    handle: 'CNBCtelevision',
    channelUrl: 'https://www.youtube.com/channel/UCrp_UI8XtuYfpiqluWLD7Lw',
    channelId: 'UCrp_UI8XtuYfpiqluWLD7Lw',
  },
  {
    id: 'yahoo-finance',
    name: 'Yahoo Finance',
    handle: 'YahooFinance',
    channelUrl: 'https://www.youtube.com/@YahooFinance',
    channelId: 'UCEAZeUIeJs0IjQiqTCdVSIg',
  },
  {
    id: 'schwab-network',
    name: 'Schwab Network',
    handle: 'SchwabNetwork',
    channelUrl: 'https://www.youtube.com/@SchwabNetwork',
    channelId: 'UCqoSrYgusd8ZddtMoWhjHYA',
  },
  {
    id: 'bloomberg-tech',
    name: 'Bloomberg Tech',
    handle: 'BloombergTechnology',
    channelUrl: 'https://www.youtube.com/channel/UCrM7B7SL_g1edFOnmj-SDKg',
    channelId: 'UCrM7B7SL_g1edFOnmj-SDKg',
  },
  {
    id: 'investors-business-daily',
    name: "Investor's Business Daily",
    handle: 'InvestorsBusinessDaily',
    channelUrl: 'https://www.youtube.com/channel/UC-eI-1B6GTB374jPK2Oewyw',
    channelId: 'UC-eI-1B6GTB374jPK2Oewyw',
  },
  {
    id: 'the-wall-street-journal',
    name: 'The Wall Street Journal',
    handle: 'wsj',
    channelUrl: 'https://www.youtube.com/channel/UCK7tptUDHh-RYDsdxO1-5QQ',
    channelId: 'UCK7tptUDHh-RYDsdxO1-5QQ',
  },
  {
    id: 'wsj-news',
    name: 'WSJ News',
    handle: 'WSJNews',
    channelUrl: 'https://www.youtube.com/channel/UCMliswJ7oukCeW35GSayhRA',
    channelId: 'UCMliswJ7oukCeW35GSayhRA',
  },
  {
    id: 'financial-times',
    name: 'Financial Times',
    handle: 'FinancialTimes',
    channelUrl: 'https://www.youtube.com/channel/UCoUxsWakJucWg46KW5RsvPw',
    channelId: 'UCoUxsWakJucWg46KW5RsvPw',
  },
  {
    id: 'fox-business',
    name: 'Fox Business',
    handle: 'FoxBusiness',
    channelUrl: 'https://www.youtube.com/channel/UCCXoCcu9Rp7NPbTzIvogpZg',
    channelId: 'UCCXoCcu9Rp7NPbTzIvogpZg',
  },
  {
    id: 'cnbc-international',
    name: 'CNBC International',
    handle: 'CNBCi',
    channelUrl: 'https://www.youtube.com/channel/UCo7a6riBFJ3tkeHjvkXPn1g',
    channelId: 'UCo7a6riBFJ3tkeHjvkXPn1g',
  },
  {
    id: 'cnbc-international-live',
    name: 'CNBC International Live',
    handle: 'CNBCInternationalLive',
    channelUrl: 'https://www.youtube.com/channel/UCF8HUTbUwPKh2Q-KpGOCVGw',
    channelId: 'UCF8HUTbUwPKh2Q-KpGOCVGw',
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
  const channelId = broadcaster.channelId || (await resolveChannelId(broadcaster.handle));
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

function isShortsOrPortraitEntry(
  entry: Record<string, unknown>,
  mediaThumb: Record<string, unknown> | undefined,
  title: string
): boolean {
  // 1. Check link href for /shorts/
  const rawLink = entry.link;
  const links = Array.isArray(rawLink) ? rawLink : rawLink ? [rawLink] : [];
  for (const l of links) {
    if (typeof l === 'object' && l !== null) {
      const href = (l as Record<string, unknown>)['@_href'];
      if (typeof href === 'string' && /\/shorts\//i.test(href)) {
        return true;
      }
    }
  }

  // 2. Check #shorts tag in title
  if (/#shorts?\b/i.test(title)) {
    return true;
  }

  // 3. Check explicit thumbnail dimensions when both are provided (exclude portrait or square: width <= height)
  const w = Number(mediaThumb?.['@_width']);
  const h = Number(mediaThumb?.['@_height']);
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 && w <= h) {
    return true;
  }

  return false;
}

    const videos: QuorixTvVideo[] = [];
    for (const entry of entries) {
      const videoId = typeof entry['yt:videoId'] === 'string' ? entry['yt:videoId'].trim() : '';
      const title = typeof entry.title === 'string' ? entry.title.trim() : '';
      const publishedAt = typeof entry.published === 'string' ? entry.published.trim() : '';
      if (!videoId || !title) continue;

      const mediaGroup = entry['media:group'] as Record<string, unknown> | undefined;
      const mediaThumb = mediaGroup?.['media:thumbnail'] as Record<string, unknown> | undefined;
      if (isShortsOrPortraitEntry(entry, mediaThumb, title)) continue;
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
