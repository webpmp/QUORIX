import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import {
  getEnabledBroadcasters,
  getBroadcasterByChannelId,
  isApprovedChannelId,
  type BroadcasterConfig,
} from './quorixTvBroadcasters.js';
import type {
  BroadcastStatus,
  QuorixTvBroadcasterSection,
  QuorixTvFeedResponse,
  QuorixTvTickerResponse,
  QuorixTvVideo,
} from '../components/quorixTvTypes.js';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const FEED_CACHE_TTL_MS = 5 * 60 * 1000;
const LIVE_DISCOVERY_CACHE_TTL_MS = 15 * 60 * 1000;
const CHANNEL_AVATAR_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const VIDEO_META_CACHE_TTL_MS = 3 * 60 * 1000;
const TICKER_CACHE_TTL_MS = 5 * 60 * 1000;
const QUOTA_BACKOFF_MS = 15 * 60 * 1000;
const MAX_VIDEOS_PER_BROADCASTER = 15;

const TICKER_ALIASES: Record<string, string[]> = {
  NVDA: ['NVDA', 'NVIDIA'],
  TSLA: ['TSLA', 'TESLA'],
  AAPL: ['AAPL', 'APPLE'],
  MSFT: ['MSFT', 'MICROSOFT'],
  AMZN: ['AMZN', 'AMAZON'],
  GOOGL: ['GOOGL', 'GOOG', 'ALPHABET', 'GOOGLE'],
  GOOG: ['GOOG', 'GOOGL', 'ALPHABET', 'GOOGLE'],
  META: ['META', 'FACEBOOK'],
  BTC: ['BTC', 'BITCOIN'],
  ETH: ['ETH', 'ETHEREUM'],
  TSM: ['TSM', 'TSMC', 'TAIWAN SEMICONDUCTOR'],
  TSMC: ['TSM', 'TSMC', 'TAIWAN SEMICONDUCTOR'],
  AMD: ['AMD', 'ADVANCED MICRO DEVICES'],
  INTC: ['INTC', 'INTEL'],
  NFLX: ['NFLX', 'NETFLIX'],
  JPM: ['JPM', 'JPMORGAN', 'JP MORGAN'],
  GS: ['GS', 'GOLDMAN SACHS'],
  BRK: ['BRK', 'BERKSHIRE HATHAWAY'],
  SPY: ['SPY', 'S&P 500', 'S&P500'],
  QQQ: ['QQQ', 'NASDAQ'],
};

interface VideoMetaCacheEntry {
  broadcastStatus: BroadcastStatus;
  concurrentViewers?: string;
  scheduledStartTime?: string;
  embeddable: boolean;
  channelId: string;
  durationSeconds?: number;
  fetchedAt: number;
}

export function parseIso8601DurationSeconds(iso?: string): number | undefined {
  if (!iso || typeof iso !== 'string') return undefined;
  const match = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(iso.trim());
  if (!match) return undefined;
  const days = match[1] ? Number(match[1]) : 0;
  const hours = match[2] ? Number(match[2]) : 0;
  const minutes = match[3] ? Number(match[3]) : 0;
  const seconds = match[4] ? Number(match[4]) : 0;
  const total = days * 86400 + hours * 3600 + minutes * 60 + seconds;
  if (!Number.isFinite(total) || total <= 0) return undefined;
  return Math.round(total);
}

const QTV_DISK_CACHE_PATH = path.resolve(process.cwd(), 'data', 'quorix-tv-cache.json');

export function loadQtvDiskCache(filePath = QTV_DISK_CACHE_PATH): QuorixTvFeedResponse | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<QuorixTvFeedResponse>;
    if (!parsed || !Array.isArray(parsed.broadcasters) || typeof parsed.fetchedAt !== 'number') {
      return null;
    }
    return {
      broadcasters: parsed.broadcasters.filter(
        (b): b is QuorixTvBroadcasterSection =>
          Boolean(b && typeof b.id === 'string' && Array.isArray(b.videos))
      ),
      liveVideos: Array.isArray(parsed.liveVideos) ? parsed.liveVideos : [],
      fetchedAt: parsed.fetchedAt,
      source: parsed.source === 'youtube_api' ? 'youtube_api' : 'rss_fallback',
    };
  } catch {
    return null;
  }
}

export function saveQtvDiskCache(feed: QuorixTvFeedResponse, filePath = QTV_DISK_CACHE_PATH): void {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const existing = loadQtvDiskCache(filePath);
    const byId = new Map<string, QuorixTvBroadcasterSection>();
    if (existing) {
      for (const b of existing.broadcasters) {
        if (b.videos.length > 0) byId.set(b.id, b);
      }
    }
    for (const b of feed.broadcasters) {
      if (b.videos.length > 0) {
        byId.set(b.id, b);
      }
    }
    const payload: QuorixTvFeedResponse = {
      broadcasters: Array.from(byId.values()),
      liveVideos: feed.liveVideos ?? [],
      fetchedAt: feed.fetchedAt,
      source: feed.source,
    };
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Non-fatal: continue serving in-memory cache
  }
}

let cachedFeed: QuorixTvFeedResponse | null = loadQtvDiskCache();
let inFlightFeed: Promise<QuorixTvFeedResponse> | null = null;
let inFlightFeedForced = false;
let cachedLiveDiscovery: { liveVideos: QuorixTvVideo[]; warning?: string; fetchedAt: number } | null = null;
let inFlightLiveDiscovery: Promise<{ liveVideos: QuorixTvVideo[]; warning?: string }> | null = null;
let inFlightLiveDiscoveryForced = false;
const videoMetaCache = new Map<string, VideoMetaCacheEntry>();
const channelAvatarCache = new Map<string, { url: string; fetchedAt: number }>();
const tickerCache = new Map<string, QuorixTvTickerResponse>();
const inFlightTicker = new Map<string, Promise<QuorixTvTickerResponse>>();

let quotaExceededUntil = 0;
let invalidApiKeyDetected = false;

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
});

function getYouTubeApiKey(): string | null {
  const key = (process.env.YOUTUBE_API_KEY || '').trim();
  return key.length > 0 ? key : null;
}

function canUseYouTubeApi(): boolean {
  if (!getYouTubeApiKey()) return false;
  if (invalidApiKeyDetected) return false;
  if (Date.now() < quotaExceededUntil) return false;
  return true;
}

function handleYouTubeApiError(status: number, bodyText: string): string {
  const lower = bodyText.toLowerCase();
  if (
    status === 403 &&
    (lower.includes('quotaexceeded') || lower.includes('dailylimitexceeded'))
  ) {
    quotaExceededUntil = Date.now() + QUOTA_BACKOFF_MS;
    console.warn('[QUORIX TV] YouTube API quota exceeded; falling back to RSS for 15 minutes.');
    return 'YouTube API quota exceeded; using RSS fallback.';
  }
  if (
    (status === 400 || status === 403) &&
    (lower.includes('keyinvalid') || lower.includes('api_key_invalid') || lower.includes('key expired'))
  ) {
    invalidApiKeyDetected = true;
    console.error('[QUORIX TV] YouTube API key is invalid; falling back to RSS.');
    return 'YouTube API key invalid; using RSS fallback.';
  }
  console.warn(`[QUORIX TV] YouTube API error (${status}): ${bodyText.slice(0, 200)}`);
  return `YouTube API unavailable (${status}); using RSS fallback.`;
}

function normalizeEntries(rawEntries: unknown): Record<string, unknown>[] {
  if (!rawEntries) return [];
  const list = Array.isArray(rawEntries) ? rawEntries : [rawEntries];
  return list.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
}

function isShortsOrPortraitEntry(
  entry: Record<string, unknown>,
  mediaThumb: Record<string, unknown> | undefined,
  title: string
): boolean {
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
  if (/#shorts?\b/i.test(title)) {
    return true;
  }
  const w = Number(mediaThumb?.['@_width']);
  const h = Number(mediaThumb?.['@_height']);
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 && w <= h) {
    return true;
  }
  return false;
}

const RSS_MAX_RETRIES = 2;
const RSS_RETRY_BASE_BACKOFF_MS = 500;
const RSS_RETRY_MAX_BACKOFF_MS = 2500;
const TRANSIENT_RSS_STATUSES = new Set([429, 500, 502, 503, 504]);

export function isTransientRssStatus(status: number): boolean {
  return TRANSIENT_RSS_STATUSES.has(status);
}

export interface FetchBroadcasterRssOptions {
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  maxRetries?: number;
  baseBackoffMs?: number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function fetchBroadcasterRss(
  broadcaster: BroadcasterConfig,
  options: FetchBroadcasterRssOptions = {}
): Promise<QuorixTvBroadcasterSection> {
  const { channelId } = broadcaster;
  const fetchFn = options.fetchFn ?? fetch;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const maxRetries = options.maxRetries ?? RSS_MAX_RETRIES;
  const baseBackoffMs = options.baseBackoffMs ?? RSS_RETRY_BASE_BACKOFF_MS;
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;

  let res: Response | undefined;
  let lastError: string | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      res = await fetchFn(feedUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; QUORIX/1.0)' },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        lastError = undefined;
        break;
      }
      lastError = `Feed unavailable (${res.status})`;
      if (!isTransientRssStatus(res.status) || attempt === maxRetries) {
        return {
          id: broadcaster.id,
          name: broadcaster.name,
          handle: broadcaster.handle,
          channelUrl: broadcaster.channelUrl,
          channelId,
          category: broadcaster.category,
          region: broadcaster.region,
          liveEligible: broadcaster.liveEligible,
          priority: broadcaster.priority,
          videos: [],
          error: lastError,
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Feed unavailable';
      if (attempt === maxRetries) {
        return {
          id: broadcaster.id,
          name: broadcaster.name,
          handle: broadcaster.handle,
          channelUrl: broadcaster.channelUrl,
          channelId,
          category: broadcaster.category,
          region: broadcaster.region,
          liveEligible: broadcaster.liveEligible,
          priority: broadcaster.priority,
          videos: [],
          error: lastError,
        };
      }
    }
    const expDelay = Math.min(RSS_RETRY_MAX_BACKOFF_MS, baseBackoffMs * Math.pow(2, attempt));
    const jitter = options.sleepFn ? 0 : Math.floor(Math.random() * 200);
    await sleepFn(expDelay + jitter);
  }

  if (!res || !res.ok) {
    return {
      id: broadcaster.id,
      name: broadcaster.name,
      handle: broadcaster.handle,
      channelUrl: broadcaster.channelUrl,
      channelId,
      category: broadcaster.category,
      region: broadcaster.region,
      liveEligible: broadcaster.liveEligible,
      priority: broadcaster.priority,
      videos: [],
      error: lastError || 'Feed unavailable',
    };
  }

  try {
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
        broadcastStatus: 'recorded',
      });

      if (videos.length >= MAX_VIDEOS_PER_BROADCASTER) break;
    }

    return {
      id: broadcaster.id,
      name: broadcaster.name,
      handle: broadcaster.handle,
      channelUrl: broadcaster.channelUrl,
      channelId,
      category: broadcaster.category,
      region: broadcaster.region,
      liveEligible: broadcaster.liveEligible,
      priority: broadcaster.priority,
      videos,
      ...(videos.length === 0 ? { error: 'No recent videos available' } : {}),
    };
  } catch {
    return {
      id: broadcaster.id,
      name: broadcaster.name,
      handle: broadcaster.handle,
      channelUrl: broadcaster.channelUrl,
      channelId,
      category: broadcaster.category,
      region: broadcaster.region,
      liveEligible: broadcaster.liveEligible,
      priority: broadcaster.priority,
      videos: [],
      error: 'Unable to load videos',
    };
  }
}

async function ensureChannelAvatars(broadcasters: BroadcasterConfig[]): Promise<void> {
  if (!canUseYouTubeApi()) return;
  const now = Date.now();
  const missingIds = broadcasters
    .map((b) => b.channelId)
    .filter((id) => {
      const cached = channelAvatarCache.get(id);
      return !cached || now - cached.fetchedAt > CHANNEL_AVATAR_CACHE_TTL_MS;
    });
  if (missingIds.length === 0) return;

  const apiKey = getYouTubeApiKey()!;
  for (let i = 0; i < missingIds.length; i += 50) {
    if (!canUseYouTubeApi()) break;
    const batch = missingIds.slice(i, i + 50);
    const url = `${YOUTUBE_API_BASE}/channels?part=snippet&id=${encodeURIComponent(
      batch.join(',')
    )}&key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) break;
      const data = (await res.json()) as {
        items?: Array<{
          id?: string;
          snippet?: {
            thumbnails?: {
              high?: { url?: string };
              medium?: { url?: string };
              default?: { url?: string };
            };
          };
        }>;
      };
      for (const item of data.items || []) {
        if (!item.id) continue;
        const avatarUrl =
          item.snippet?.thumbnails?.high?.url ||
          item.snippet?.thumbnails?.medium?.url ||
          item.snippet?.thumbnails?.default?.url;
        if (avatarUrl) {
          channelAvatarCache.set(item.id, { url: avatarUrl, fetchedAt: Date.now() });
        }
      }
    } catch {
      // Ignore avatar fetch failure; UI falls back to CRT broadcaster nameplate
    }
  }
}

/**
 * Batch-fetches YouTube Data API v3 `videos.list` metadata for up to 50 video IDs per call.
 * Accurately determines `live`, `upcoming`, or `recorded` status using `liveBroadcastContent`
 * and `liveStreamingDetails` (never relying on title/thumbnail heuristics).
 */
async function enrichVideoMetadata(
  videoIds: string[],
  forceRefresh = false
): Promise<{ warning?: string }> {
  if (!canUseYouTubeApi() || videoIds.length === 0) {
    return {};
  }

  const now = Date.now();
  const uncachedIds = Array.from(new Set(videoIds)).filter((id) => {
    if (forceRefresh) return true;
    const cached = videoMetaCache.get(id);
    return !cached || now - cached.fetchedAt > VIDEO_META_CACHE_TTL_MS;
  });

  if (uncachedIds.length === 0) {
    return {};
  }

  const apiKey = getYouTubeApiKey()!;
  let warning: string | undefined;

  for (let i = 0; i < uncachedIds.length; i += 50) {
    if (!canUseYouTubeApi()) break;
    const batch = uncachedIds.slice(i, i + 50);
    const url = `${YOUTUBE_API_BASE}/videos?part=snippet,liveStreamingDetails,status,contentDetails&id=${encodeURIComponent(
      batch.join(',')
    )}&key=${encodeURIComponent(apiKey)}`;

    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        warning = handleYouTubeApiError(res.status, errText);
        break;
      }

      const data = (await res.json()) as {
        items?: Array<{
          id?: string;
          snippet?: {
            channelId?: string;
            liveBroadcastContent?: string;
          };
          liveStreamingDetails?: {
            actualStartTime?: string;
            actualEndTime?: string;
            scheduledStartTime?: string;
            concurrentViewers?: string;
          };
          status?: {
            embeddable?: boolean;
          };
          contentDetails?: {
            duration?: string;
          };
        }>;
      };

      for (const item of data.items || []) {
        if (!item.id) continue;
        const lbc = item.snippet?.liveBroadcastContent;
        const details = item.liveStreamingDetails;
        const hasEnded = Boolean(details?.actualEndTime);

        let broadcastStatus: BroadcastStatus = 'recorded';
        if (lbc === 'live' && !hasEnded) {
          broadcastStatus = 'live';
        } else if (lbc === 'upcoming' && !hasEnded) {
          broadcastStatus = 'upcoming';
        }

        const durationSeconds =
          broadcastStatus !== 'live'
            ? parseIso8601DurationSeconds(item.contentDetails?.duration)
            : undefined;

        videoMetaCache.set(item.id, {
          broadcastStatus,
          concurrentViewers: details?.concurrentViewers,
          scheduledStartTime: details?.scheduledStartTime,
          embeddable: item.status?.embeddable !== false,
          channelId: item.snippet?.channelId || '',
          durationSeconds,
          fetchedAt: Date.now(),
        });
      }
    } catch (err) {
      console.warn('[QUORIX TV] videos.list request failed:', err);
    }
  }

  return { warning };
}

/**
 * Queries YouTube Data API v3 `search.list` (`eventType=live`) using a single
 * consolidated query (100 quota units, cached 15 min) and strictly filters
 * results by `isApprovedChannelId`, then verifies each candidate via `videos.list`.
 */
async function discoverLiveBroadcasts(forceRefresh = false): Promise<{ liveVideos: QuorixTvVideo[]; warning?: string }> {
  if (!canUseYouTubeApi()) {
    return { liveVideos: [] };
  }

  const now = Date.now();
  if (!forceRefresh && cachedLiveDiscovery && now - cachedLiveDiscovery.fetchedAt < LIVE_DISCOVERY_CACHE_TTL_MS) {
    return { liveVideos: cachedLiveDiscovery.liveVideos, warning: cachedLiveDiscovery.warning };
  }

  if (inFlightLiveDiscovery && (!forceRefresh || inFlightLiveDiscoveryForced)) {
    return inFlightLiveDiscovery;
  }

  inFlightLiveDiscoveryForced = forceRefresh;
  inFlightLiveDiscovery = (async () => {
    try {
      const apiKey = getYouTubeApiKey()!;
      const query = 'Bloomberg|CNBC|Reuters|"Yahoo Finance"|"Fox Business"|Schwab|"BNN Bloomberg"|"Financial Times"';
      const url = `${YOUTUBE_API_BASE}/search?part=snippet&eventType=live&type=video&q=${encodeURIComponent(
        query
      )}&maxResults=25&key=${encodeURIComponent(apiKey)}`;

      const candidateVideos: QuorixTvVideo[] = [];
      let warning: string | undefined;

      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          warning = handleYouTubeApiError(res.status, errText);
        } else {
          const data = (await res.json()) as {
            items?: Array<{
              id?: { videoId?: string };
              snippet?: {
                title?: string;
                publishedAt?: string;
                channelId?: string;
                liveBroadcastContent?: string;
                thumbnails?: {
                  high?: { url?: string };
                  medium?: { url?: string };
                  default?: { url?: string };
                };
              };
            }>;
          };

          for (const item of data.items || []) {
            const videoId = item.id?.videoId;
            const channelId = item.snippet?.channelId || '';
            if (!videoId || !isApprovedChannelId(channelId)) continue;
            if (item.snippet?.liveBroadcastContent !== 'live') continue;

            const broadcaster = getBroadcasterByChannelId(channelId);
            if (!broadcaster || !broadcaster.liveEligible) continue;

            const thumb =
              item.snippet?.thumbnails?.high?.url ||
              item.snippet?.thumbnails?.medium?.url ||
              item.snippet?.thumbnails?.default?.url ||
              `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

            candidateVideos.push({
              videoId,
              title: item.snippet?.title || `${broadcaster.name} Live`,
              publishedAt: item.snippet?.publishedAt || new Date().toISOString(),
              thumbnailUrl: thumb,
              channelId,
              broadcasterId: broadcaster.id,
              broadcasterName: broadcaster.name,
              url: `https://www.youtube.com/watch?v=${videoId}`,
              broadcastStatus: 'live',
            });
          }
        }
      } catch {
        // Ignore search timeout; RSS + videos.list still runs
      }

      if (candidateVideos.length > 0) {
        const metaResult = await enrichVideoMetadata(candidateVideos.map((v) => v.videoId), forceRefresh);
        if (metaResult.warning) warning = metaResult.warning;
      }

      const verifiedLive: QuorixTvVideo[] = [];
      const seen = new Set<string>();
      for (const v of candidateVideos) {
        if (seen.has(v.videoId)) continue;
        const meta = videoMetaCache.get(v.videoId);
        if (meta && (meta.broadcastStatus !== 'live' || !meta.embeddable)) {
          continue;
        }
        seen.add(v.videoId);
        verifiedLive.push({
          ...v,
          broadcastStatus: 'live',
          concurrentViewers: meta?.concurrentViewers,
        });
      }

      const result = { liveVideos: verifiedLive, warning };
      cachedLiveDiscovery = { ...result, fetchedAt: Date.now() };
      return result;
    } finally {
      inFlightLiveDiscovery = null;
      inFlightLiveDiscoveryForced = false;
    }
  })();

  return inFlightLiveDiscovery;
}

function applyCachedMetaToVideos(videos: QuorixTvVideo[]): QuorixTvVideo[] {
  return videos
    .filter((v) => {
      const meta = videoMetaCache.get(v.videoId);
      return !meta || meta.embeddable;
    })
    .map((v) => {
      const meta = videoMetaCache.get(v.videoId);
      if (!meta) return v;
      return {
        ...v,
        broadcastStatus: meta.broadcastStatus,
        concurrentViewers: meta.concurrentViewers,
        scheduledStartTime: meta.scheduledStartTime,
        durationSeconds: meta.broadcastStatus === 'live' ? undefined : meta.durationSeconds,
      };
    });
}

export function mergeBroadcasterWithPreviousCache(
  freshSection: QuorixTvBroadcasterSection,
  prevSection: QuorixTvBroadcasterSection | undefined
): QuorixTvBroadcasterSection {
  if (!freshSection.error || !prevSection) return freshSection;
  const hasFreshRecorded = freshSection.videos.some((v) => v.broadcastStatus !== 'live');
  if (hasFreshRecorded) return freshSection;
  const prevRecorded = prevSection.videos.filter((v) => v.broadcastStatus !== 'live');
  if (prevRecorded.length === 0) return freshSection;

  const seenIds = new Set(freshSection.videos.map((v) => v.videoId));
  const merged = [...freshSection.videos];
  for (const v of prevRecorded) {
    if (!seenIds.has(v.videoId)) {
      seenIds.add(v.videoId);
      merged.push(v);
    }
  }
  const { error: _ignored, ...withoutError } = freshSection;
  return {
    ...withoutError,
    videos: merged,
  };
}

function sortBroadcasterVideos(videos: QuorixTvVideo[]): QuorixTvVideo[] {
  const rank = (s?: BroadcastStatus) => (s === 'live' ? 0 : s === 'upcoming' ? 1 : 2);
  return [...videos].sort((a, b) => {
    const rDiff = rank(a.broadcastStatus) - rank(b.broadcastStatus);
    if (rDiff !== 0) return rDiff;
    return Date.parse(b.publishedAt || '0') - Date.parse(a.publishedAt || '0');
  });
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return results;
}

export const FEED_ERROR_CACHE_TTL_MS = 120_000;

export async function getQuorixTvVideos(forceRefresh = false): Promise<QuorixTvFeedResponse> {
  const now = Date.now();
  const hasCachedError = Boolean(cachedFeed?.broadcasters.some((b) => Boolean(b.error)));
  const effectiveTtl = hasCachedError ? FEED_ERROR_CACHE_TTL_MS : FEED_CACHE_TTL_MS;
  const hasUsableCache = Boolean(
    cachedFeed && cachedFeed.broadcasters.some((b) => b.videos.length > 0)
  );
  if (!forceRefresh && hasUsableCache && now - cachedFeed!.fetchedAt < effectiveTtl) {
    return cachedFeed!;
  }

  const startRefresh = (): Promise<QuorixTvFeedResponse> => {
    if (inFlightFeed && (!forceRefresh || inFlightFeedForced)) {
      return inFlightFeed;
    }

    inFlightFeedForced = forceRefresh;
    inFlightFeed = (async () => {
      try {
        const enabledBroadcasters = getEnabledBroadcasters();
        const prioritizedBroadcasters = [
          ...enabledBroadcasters.filter((b) => b.id === 'bloomberg-television'),
          ...enabledBroadcasters.filter((b) => b.id !== 'bloomberg-television'),
        ];
        const [rssSections, liveDiscovery] = await Promise.all([
          mapWithConcurrency(prioritizedBroadcasters, 4, fetchBroadcasterRss),
          discoverLiveBroadcasts(forceRefresh),
          ensureChannelAvatars(prioritizedBroadcasters),
        ]);

        const allRssVideoIds = rssSections.flatMap((s) => s.videos.map((v) => v.videoId));
        const metaResult = await enrichVideoMetadata(allRssVideoIds, forceRefresh);
        const apiWarning = liveDiscovery.warning || metaResult.warning;

        const liveByBroadcaster = new Map<string, QuorixTvVideo[]>();
        for (const lv of liveDiscovery.liveVideos) {
          const list = liveByBroadcaster.get(lv.broadcasterId) || [];
          list.push(lv);
          liveByBroadcaster.set(lv.broadcasterId, list);
        }

        const enrichedSections: QuorixTvBroadcasterSection[] = rssSections.map((section) => {
          const hasAvatar = Boolean(section.channelId && channelAvatarCache.get(section.channelId)?.url);
          const avatarUrl =
            hasAvatar && section.channelId
              ? `/api/quorix-tv/avatar?channelId=${encodeURIComponent(section.channelId)}`
              : undefined;
          const enrichedRss = applyCachedMetaToVideos(section.videos);
          const liveForChannel = liveByBroadcaster.get(section.id) || [];
          const seenIds = new Set<string>();
          const merged: QuorixTvVideo[] = [];

          for (const v of [...liveForChannel, ...enrichedRss]) {
            if (seenIds.has(v.videoId)) continue;
            seenIds.add(v.videoId);
            merged.push(avatarUrl ? { ...v, channelAvatarUrl: avatarUrl } : v);
          }

          const freshSection: QuorixTvBroadcasterSection = {
            ...section,
            ...(avatarUrl ? { channelAvatarUrl: avatarUrl } : {}),
            videos: sortBroadcasterVideos(merged).slice(0, MAX_VIDEOS_PER_BROADCASTER),
          };
          const prevSection = cachedFeed?.broadcasters.find((b) => b.id === section.id);
          return mergeBroadcasterWithPreviousCache(freshSection, prevSection);
        });

        const allLiveVideos: QuorixTvVideo[] = [];
        const seenLive = new Set<string>();
        for (const section of enrichedSections) {
          for (const v of section.videos) {
            if (v.broadcastStatus === 'live' && !seenLive.has(v.videoId)) {
              seenLive.add(v.videoId);
              allLiveVideos.push(v);
            }
          }
        }

        const result: QuorixTvFeedResponse = {
          broadcasters: enrichedSections,
          liveVideos: allLiveVideos,
          fetchedAt: Date.now(),
          source: canUseYouTubeApi() ? 'youtube_api' : 'rss_fallback',
          ...(apiWarning ? { apiWarning } : {}),
        };

        if (enrichedSections.some((b) => b.videos.length > 0)) {
          cachedFeed = result;
          saveQtvDiskCache(result);
        }
        return result;
      } finally {
        inFlightFeed = null;
        inFlightFeedForced = false;
      }
    })();

    return inFlightFeed;
  };

  // Stale-while-revalidate: serve cached feed immediately on initial load when TTL expired,
  // and refresh all broadcasters in the background so thumbnails appear right away.
  if (!forceRefresh && hasUsableCache) {
    void startRefresh().catch(() => {});
    return cachedFeed!;
  }

  return startRefresh();
}

function buildTickerKeywords(ticker: string, companyName?: string): string[] {
  const upper = ticker.trim().toUpperCase();
  const keywords = new Set<string>([upper]);
  const aliases = TICKER_ALIASES[upper];
  if (aliases) {
    aliases.forEach((a) => keywords.add(a));
  }
  if (companyName && companyName.trim().length >= 3) {
    keywords.add(companyName.trim().toUpperCase());
    const firstWord = companyName.trim().toUpperCase().split(/\s+/)[0];
    if (firstWord && firstWord.length >= 3) {
      keywords.add(firstWord);
    }
  }
  return Array.from(keywords);
}

function matchesTickerKeywords(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![A-Z0-9])${escaped}(?![A-Z0-9])`, 'i').test(text);
  });
}

/**
 * Ticker-aware video discovery strictly scoped to approved financial broadcasters.
 * Never searches the general YouTube platform or relaxes publisher-quality rules.
 */
export async function getQuorixTvTickerVideos(
  ticker: string,
  companyName?: string,
  forceRefresh = false
): Promise<QuorixTvTickerResponse> {
  const normTicker = ticker.trim().toUpperCase();
  const cacheKey = `${normTicker}:${(companyName || '').trim().toUpperCase()}`;
  const now = Date.now();

  if (!forceRefresh) {
    const cached = tickerCache.get(cacheKey);
    if (cached && now - cached.fetchedAt < TICKER_CACHE_TTL_MS) {
      return cached;
    }
  }

  const existingInFlight = inFlightTicker.get(cacheKey);
  if (existingInFlight) return existingInFlight;

  const promise = (async (): Promise<QuorixTvTickerResponse> => {
    try {
      const feed = await getQuorixTvVideos(forceRefresh);
      const keywords = buildTickerKeywords(normTicker, companyName);
      const matched: QuorixTvVideo[] = [];
      const seen = new Set<string>();

      for (const broadcaster of feed.broadcasters) {
        if (!broadcaster.channelId || !isApprovedChannelId(broadcaster.channelId)) continue;
        for (const v of broadcaster.videos) {
          if (seen.has(v.videoId)) continue;
          if (matchesTickerKeywords(v.title, keywords)) {
            seen.add(v.videoId);
            matched.push(v);
          }
        }
      }

      const sorted = sortBroadcasterVideos(matched);
      const result: QuorixTvTickerResponse = {
        ticker: normTicker,
        videos: sorted,
        fetchedAt: Date.now(),
        source: feed.source,
        ...(feed.apiWarning ? { apiWarning: feed.apiWarning } : {}),
      };
      tickerCache.set(cacheKey, result);
      return result;
    } finally {
      inFlightTicker.delete(cacheKey);
    }
  })();

  inFlightTicker.set(cacheKey, promise);
  return promise;
}

/**
 * Related videos from approved financial broadcasters only, excluding the active video.
 */
export async function getQuorixTvRelatedVideos(
  videoId: string,
  ticker?: string
): Promise<QuorixTvVideo[]> {
  const feed = await getQuorixTvVideos(false);
  const seen = new Set<string>([videoId]);
  const related: QuorixTvVideo[] = [];

  if (ticker && ticker.trim()) {
    const tickerRes = await getQuorixTvTickerVideos(ticker.trim());
    for (const v of tickerRes.videos) {
      if (seen.has(v.videoId)) continue;
      if (!isApprovedChannelId(v.channelId)) continue;
      seen.add(v.videoId);
      related.push(v);
    }
  }

  for (const broadcaster of feed.broadcasters) {
    if (!broadcaster.channelId || !isApprovedChannelId(broadcaster.channelId)) continue;
    for (const v of broadcaster.videos) {
      if (seen.has(v.videoId)) continue;
      seen.add(v.videoId);
      related.push(v);
      if (related.length >= 16) break;
    }
    if (related.length >= 16) break;
  }

  return sortBroadcasterVideos(related).slice(0, 12);
}

export async function getQuorixTvChannelAvatarUrl(channelId: string): Promise<string | null> {
  if (!isApprovedChannelId(channelId)) return null;
  const cached = channelAvatarCache.get(channelId);
  if (cached && Date.now() - cached.fetchedAt <= CHANNEL_AVATAR_CACHE_TTL_MS) {
    return cached.url;
  }
  const broadcaster = getBroadcasterByChannelId(channelId);
  if (!broadcaster) return null;
  await ensureChannelAvatars([broadcaster]);
  return channelAvatarCache.get(channelId)?.url || null;
}

export { getBroadcasterByChannelId, isApprovedChannelId };
