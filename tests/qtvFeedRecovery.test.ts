import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  fetchBroadcasterRss,
  isTransientRssStatus,
  loadQtvDiskCache,
  saveQtvDiskCache,
  mergeBroadcasterWithPreviousCache,
  mapWithConcurrency,
} from '../src/server/quorixTvService';
import type { QuorixTvBroadcasterSection, QuorixTvVideo } from '../src/components/quorixTvTypes';

function makeVideo(videoId: string, broadcastStatus: 'live' | 'recorded' = 'recorded'): QuorixTvVideo {
  return {
    videoId,
    title: `Video ${videoId}`,
    publishedAt: '2026-12-12T12:00:00Z',
    thumbnailUrl: 'https://example.com/thumb.jpg',
    channelId: 'UCqoSrYgusd8ZddtMoWhjHYA',
    broadcasterId: 'schwab-network',
    broadcasterName: 'Schwab Network',
    url: `https://www.youtube.com/watch?v=${videoId}`,
    broadcastStatus,
  };
}

function makeSection(
  videos: QuorixTvVideo[],
  error?: string
): QuorixTvBroadcasterSection {
  return {
    id: 'schwab-network',
    name: 'Schwab Network',
    handle: 'SchwabNetwork',
    channelUrl: 'https://www.youtube.com/@SchwabNetwork',
    channelId: 'UCqoSrYgusd8ZddtMoWhjHYA',
    videos,
    ...(error ? { error } : {}),
  };
}

test('mergeBroadcasterWithPreviousCache preserves error when no prior recorded videos exist', () => {
  const fresh = makeSection([], 'Feed unavailable (503)');
  const merged = mergeBroadcasterWithPreviousCache(fresh, undefined);
  assert.equal(merged.error, 'Feed unavailable (503)');
  assert.equal(merged.videos.length, 0);
});

test('mergeBroadcasterWithPreviousCache retains prior recorded videos alongside fresh LIVE stream on RSS 503', () => {
  const prev = makeSection([makeVideo('live1', 'live'), makeVideo('rec1', 'recorded'), makeVideo('rec2', 'recorded')]);
  const fresh = makeSection([makeVideo('live1', 'live')], 'Feed unavailable (503)');

  const merged = mergeBroadcasterWithPreviousCache(fresh, prev);
  assert.equal(merged.error, undefined);
  assert.deepEqual(
    merged.videos.map((v) => v.videoId),
    ['live1', 'rec1', 'rec2']
  );
});

test('mergeBroadcasterWithPreviousCache uses fresh recorded videos when RSS recovers', () => {
  const prev = makeSection([makeVideo('rec1', 'recorded')]);
  const fresh = makeSection([makeVideo('live1', 'live'), makeVideo('rec3', 'recorded')]);

  const merged = mergeBroadcasterWithPreviousCache(fresh, prev);
  assert.equal(merged.error, undefined);
  assert.deepEqual(
    merged.videos.map((v) => v.videoId),
    ['live1', 'rec3']
  );
});

test('mapWithConcurrency caps simultaneous requests at 3 and preserves item order', async () => {
  let active = 0;
  let maxObserved = 0;
  const items = [1, 2, 3, 4, 5, 6, 7, 8];

  const results = await mapWithConcurrency(items, 3, async (item) => {
    active++;
    maxObserved = Math.max(maxObserved, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return item * 10;
  });

  assert.equal(maxObserved, 3);
  assert.deepEqual(results, [10, 20, 30, 40, 50, 60, 70, 80]);
});

const sampleBroadcaster = {
  id: 'bloomberg',
  name: 'Bloomberg Television',
  handle: 'markets',
  channelUrl: 'https://www.youtube.com/@markets',
  channelId: 'UCIALMKvObZNtJ6AmdCLP7Lg',
  category: 'markets_tv' as const,
  enabled: true,
  liveEligible: true,
  priority: 100,
  region: 'GLOBAL' as const,
};

const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
  <entry>
    <yt:videoId>vid12345678</yt:videoId>
    <title>Market Close Recap</title>
    <published>2026-12-28T20:00:00+00:00</published>
  </entry>
</feed>`;

test('fetchBroadcasterRss retries HTTP 503 with backoff and succeeds', async () => {
  let calls = 0;
  const delays: number[] = [];
  const result = await fetchBroadcasterRss(sampleBroadcaster, {
    maxRetries: 2,
    baseBackoffMs: 10,
    sleepFn: async (ms) => {
      delays.push(ms);
    },
    fetchFn: async () => {
      calls++;
      if (calls === 1) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response(sampleXml, { status: 200 });
    },
  });

  assert.equal(calls, 2);
  assert.deepEqual(delays, [10]);
  assert.equal(result.error, undefined);
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0].videoId, 'vid12345678');
});

test('fetchBroadcasterRss does not retry permanent 404 failures', async () => {
  let calls = 0;
  const result = await fetchBroadcasterRss(sampleBroadcaster, {
    maxRetries: 2,
    baseBackoffMs: 10,
    sleepFn: async () => {},
    fetchFn: async () => {
      calls++;
      return new Response('Not Found', { status: 404 });
    },
  });

  assert.equal(calls, 1);
  assert.equal(isTransientRssStatus(404), false);
  assert.equal(isTransientRssStatus(503), true);
  assert.equal(result.videos.length, 0);
  assert.match(result.error || '', /404/);
});

test('fetchBroadcasterRss returns error after exhausted 503 retries', async () => {
  let calls = 0;
  const delays: number[] = [];
  const result = await fetchBroadcasterRss(sampleBroadcaster, {
    maxRetries: 2,
    baseBackoffMs: 10,
    sleepFn: async (ms) => {
      delays.push(ms);
    },
    fetchFn: async () => {
      calls++;
      return new Response('Service Unavailable', { status: 503 });
    },
  });

  assert.equal(calls, 3);
  assert.deepEqual(delays, [10, 20]);
  assert.equal(result.videos.length, 0);
  assert.match(result.error || '', /503/);
});

test('disk cache persists last-known-good videos, ignores failed empties, and handles malformed JSON', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qtv-cache-test-'));
  const cacheFile = path.join(tmpDir, 'quorix-tv-cache.json');
  try {
    // Missing file returns null safely
    assert.equal(loadQtvDiskCache(cacheFile), null);

    // Save initial good feed
    saveQtvDiskCache(
      {
        broadcasters: [
          {
            ...sampleBroadcaster,
            videos: [
              {
                videoId: 'vid12345678',
                title: 'Market Close Recap',
                publishedAt: '2026-12-28T20:00:00+00:00',
                thumbnailUrl: 'https://i.ytimg.com/vi/vid12345678/hqdefault.jpg',
                channelId: sampleBroadcaster.channelId,
                broadcasterId: sampleBroadcaster.id,
                broadcasterName: sampleBroadcaster.name,
                url: 'https://www.youtube.com/watch?v=vid12345678',
                broadcastStatus: 'recorded',
              },
            ],
          },
        ],
        liveVideos: [],
        fetchedAt: 1000,
        source: 'rss_fallback',
      },
      cacheFile
    );

    // Saving a failed empty update does not overwrite last-known-good videos
    saveQtvDiskCache(
      {
        broadcasters: [{ ...sampleBroadcaster, videos: [], error: 'Feed unavailable (503)' }],
        liveVideos: [],
        fetchedAt: 2000,
        source: 'rss_fallback',
      },
      cacheFile
    );

    const loaded = loadQtvDiskCache(cacheFile);
    assert.ok(loaded);
    assert.equal(loaded.broadcasters.length, 1);
    assert.equal(loaded.broadcasters[0].videos.length, 1);
    assert.equal(loaded.broadcasters[0].videos[0].videoId, 'vid12345678');

    // Malformed JSON returns null safely
    fs.writeFileSync(cacheFile, '{not valid json', 'utf8');
    assert.equal(loadQtvDiskCache(cacheFile), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
