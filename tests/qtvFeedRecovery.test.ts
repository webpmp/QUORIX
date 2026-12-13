import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeBroadcasterWithPreviousCache, mapWithConcurrency } from '../src/server/quorixTvService';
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
