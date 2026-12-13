import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQtvTickerKeywordSets, matchesQtvTickerFilter } from '../src/utils/qtvFilter';
import { projectChannelSchedule } from '../src/utils/qtvSchedule';
import type { QuorixTvVideo } from '../src/components/quorixTvTypes';

function makeVideo(
  videoId: string,
  title: string,
  durationSeconds?: number,
  broadcastStatus: 'live' | 'recorded' = 'recorded'
): QuorixTvVideo {
  return {
    videoId,
    title,
    publishedAt: '2026-12-12T12:00:00Z',
    thumbnailUrl: 'https://example.com/thumb.jpg',
    channelId: 'UC123',
    broadcasterId: 'bloomberg',
    broadcasterName: 'Bloomberg Television',
    url: `https://www.youtube.com/watch?v=${videoId}`,
    broadcastStatus,
    durationSeconds,
  };
}

const STOCKS = {
  NVDA: { name: 'NVIDIA Corporation' },
  AAPL: { name: 'Apple Inc.' },
};

test('matchesQtvTickerFilter returns true for all videos when no filters are active', () => {
  const kwSets = buildQtvTickerKeywordSets([], STOCKS);
  assert.equal(matchesQtvTickerFilter(makeVideo('v1', 'Macro Market Update', 600), kwSets), true);
});

test('matchesQtvTickerFilter matches single ticker and uses OR semantics for multiple tickers', () => {
  const single = buildQtvTickerKeywordSets(['NVDA'], STOCKS);
  assert.equal(matchesQtvTickerFilter(makeVideo('v1', 'NVDA Earnings Preview', 600), single), true);
  assert.equal(matchesQtvTickerFilter(makeVideo('v2', 'Apple iPhone Sales', 600), single), false);

  const multi = buildQtvTickerKeywordSets(['NVDA', 'AAPL'], STOCKS);
  assert.equal(matchesQtvTickerFilter(makeVideo('v1', 'NVDA Earnings Preview', 600), multi), true);
  assert.equal(matchesQtvTickerFilter(makeVideo('v2', 'Apple iPhone Sales', 600), multi), true);
  assert.equal(matchesQtvTickerFilter(makeVideo('v3', 'Fed Rate Decision', 600), multi), false);
});

test('filtered schedule recalculates timestamps sequentially from nowMs and clearing restores original timestamps', () => {
  const nowMs = Date.UTC(2026, 11, 12, 10, 0, 0);
  const queue = [
    makeVideo('a', 'NVDA Chip Demand', 1800),   // 10:00 - 10:30
    makeVideo('b', 'Oil Prices Drop', 1800),    // 10:30 - 11:00
    makeVideo('c', 'NVIDIA AI Outlook', 1800),  // 11:00 - 11:30
    makeVideo('d', 'Apple Services', 900),      // 11:30 - 11:45
  ];

  // 1. Apply NVDA filter: A and C match -> projected sequentially from 10:00
  const nvdaSets = buildQtvTickerKeywordSets(['NVDA'], STOCKS);
  const nvdaVideos = queue.filter((v) => matchesQtvTickerFilter(v, nvdaSets));
  const nvdaProjected = projectChannelSchedule({
    broadcasterId: 'bloomberg',
    videos: nvdaVideos,
    currentVideoId: null,
    currentBroadcasterId: null,
    currentTimeSeconds: 0,
    nowMs,
  });

  assert.equal(nvdaProjected.length, 2);
  assert.equal(nvdaProjected[0].videoId, 'a');
  assert.equal(nvdaProjected[0].startMs, nowMs);
  assert.equal(nvdaProjected[0].endMs, nowMs + 1_800_000);
  assert.equal(nvdaProjected[1].videoId, 'c');
  assert.equal(nvdaProjected[1].startMs, nowMs + 1_800_000);
  assert.equal(nvdaProjected[1].endMs, nowMs + 3_600_000);

  // 2. Switch to AAPL filter: only D matches -> starts at 10:00
  const aaplSets = buildQtvTickerKeywordSets(['AAPL'], STOCKS);
  const aaplVideos = queue.filter((v) => matchesQtvTickerFilter(v, aaplSets));
  const aaplProjected = projectChannelSchedule({
    broadcasterId: 'bloomberg',
    videos: aaplVideos,
    currentVideoId: null,
    currentBroadcasterId: null,
    currentTimeSeconds: 0,
    nowMs,
  });

  assert.equal(aaplProjected.length, 1);
  assert.equal(aaplProjected[0].videoId, 'd');
  assert.equal(aaplProjected[0].startMs, nowMs);
  assert.equal(aaplProjected[0].endMs, nowMs + 900_000);

  // 3. Clear filters: full unfiltered queue restored with original timestamps
  const unfilteredProjected = projectChannelSchedule({
    broadcasterId: 'bloomberg',
    videos: queue,
    currentVideoId: null,
    currentBroadcasterId: null,
    currentTimeSeconds: 0,
    nowMs,
  });

  assert.equal(unfilteredProjected.length, 4);
  assert.equal(unfilteredProjected[2].videoId, 'c');
  assert.equal(unfilteredProjected[2].startMs, nowMs + 3_600_000);
  assert.equal(unfilteredProjected[3].videoId, 'd');
  assert.equal(unfilteredProjected[3].startMs, nowMs + 5_400_000);
});

test('filtering preserves indeterminate-duration videos when they match', () => {
  const nowMs = Date.UTC(2026, 11, 12, 10, 0, 0);
  const queue = [makeVideo('u1', 'NVDA Live Recap', undefined)];
  const projected = projectChannelSchedule({
    broadcasterId: 'forbes',
    videos: queue,
    currentVideoId: null,
    currentBroadcasterId: null,
    currentTimeSeconds: 0,
    nowMs,
  });

  const kwSets = buildQtvTickerKeywordSets(['NVDA'], STOCKS);
  const filtered = projected.filter((block) => matchesQtvTickerFilter(block.video, kwSets));
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].isIndeterminate, true);
});
