import test from 'node:test';
import assert from 'node:assert/strict';
import { projectChannelSchedule, isReliableDuration } from '../src/utils/qtvSchedule';
import type { QuorixTvVideo } from '../src/components/quorixTvTypes';

function makeVideo(
  videoId: string,
  durationSeconds?: number,
  broadcastStatus: 'live' | 'recorded' | 'upcoming' = 'recorded'
): QuorixTvVideo {
  return {
    videoId,
    title: `Video ${videoId}`,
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

test('isReliableDuration accepts positive finite numbers and rejects invalid values', () => {
  assert.equal(isReliableDuration(120), true);
  assert.equal(isReliableDuration(0.5), true);
  assert.equal(isReliableDuration(0), false);
  assert.equal(isReliableDuration(-10), false);
  assert.equal(isReliableDuration(Number.NaN), false);
  assert.equal(isReliableDuration(Number.POSITIVE_INFINITY), false);
  assert.equal(isReliableDuration(undefined), false);
  assert.equal(isReliableDuration(null), false);
});

test('projectChannelSchedule computes remaining duration for current video and sequential times for upcoming videos', () => {
  const nowMs = Date.UTC(2026, 11, 12, 14, 0, 0);
  const videos = [makeVideo('v1', 600), makeVideo('v2', 1200), makeVideo('v3', 300)];

  const blocks = projectChannelSchedule({
    broadcasterId: 'bloomberg',
    videos,
    currentVideoId: 'v1',
    currentBroadcasterId: 'bloomberg',
    currentTimeSeconds: 150,
    nowMs,
  });

  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].isCurrent, true);
  assert.equal(blocks[0].startMs, nowMs);
  assert.equal(blocks[0].endMs, nowMs + 450_000);
  assert.equal(blocks[1].startMs, nowMs + 450_000);
  assert.equal(blocks[1].endMs, nowMs + 1_650_000);
  assert.equal(blocks[2].startMs, nowMs + 1_650_000);
  assert.equal(blocks[2].endMs, nowMs + 1_950_000);
});

test('projectChannelSchedule projects other channels from nowMs in original queue order', () => {
  const nowMs = Date.UTC(2026, 11, 12, 14, 0, 0);
  const videos = [makeVideo('a', 300), makeVideo('b', 600)];

  const blocks = projectChannelSchedule({
    broadcasterId: 'reuters',
    videos,
    currentVideoId: 'v1',
    currentBroadcasterId: 'bloomberg',
    currentTimeSeconds: 100,
    nowMs,
  });

  assert.deepEqual(
    blocks.map((b) => b.videoId),
    ['a', 'b']
  );
  assert.equal(blocks[0].isCurrent, false);
  assert.equal(blocks[0].startMs, nowMs);
  assert.equal(blocks[0].endMs, nowMs + 300_000);
  assert.equal(blocks[1].startMs, nowMs + 300_000);
  assert.equal(blocks[1].endMs, nowMs + 900_000);
});

test('projectChannelSchedule handles missing, zero, negative, NaN, and infinite durations without fabricating downstream times', () => {
  const nowMs = Date.UTC(2026, 11, 12, 14, 0, 0);
  const videos = [
    makeVideo('v1', 300),
    makeVideo('v2', undefined),
    makeVideo('v3', 600),
    makeVideo('v4', 0),
    makeVideo('v5', -50),
    makeVideo('v6', Number.NaN),
    makeVideo('v7', Number.POSITIVE_INFINITY),
  ];

  const blocks = projectChannelSchedule({
    broadcasterId: 'bloomberg',
    videos,
    currentVideoId: null,
    currentBroadcasterId: null,
    currentTimeSeconds: 0,
    nowMs,
  });

  assert.equal(blocks[0].isIndeterminate, false);
  assert.equal(blocks[0].endMs, nowMs + 300_000);

  assert.equal(blocks[1].isIndeterminate, true);
  assert.equal(blocks[1].startMs, nowMs + 300_000);
  assert.equal(blocks[1].endMs, null);

  for (let i = 2; i < blocks.length; i++) {
    assert.equal(blocks[i].isIndeterminate, true);
    assert.equal(blocks[i].startMs, null);
    assert.equal(blocks[i].endMs, null);
  }
});

test('projectChannelSchedule excludes live streams from recorded schedule projection', () => {
  const nowMs = Date.UTC(2026, 11, 12, 14, 0, 0);
  const videos = [makeVideo('live1', 9999, 'live'), makeVideo('rec1', 300, 'recorded')];

  const blocks = projectChannelSchedule({
    broadcasterId: 'bloomberg',
    videos,
    currentVideoId: null,
    currentBroadcasterId: null,
    currentTimeSeconds: 0,
    nowMs,
  });

  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].videoId, 'rec1');
});

test('projectChannelSchedule handles midnight and date boundary transitions accurately', () => {
  const nowMs = Date.UTC(2026, 11, 12, 23, 50, 0);
  const videos = [makeVideo('late', 1200)]; // 20 minutes -> 00:10 next day

  const blocks = projectChannelSchedule({
    broadcasterId: 'bloomberg',
    videos,
    currentVideoId: null,
    currentBroadcasterId: null,
    currentTimeSeconds: 0,
    nowMs,
  });

  assert.equal(blocks[0].startMs, nowMs);
  assert.equal(blocks[0].endMs, Date.UTC(2026, 11, 13, 0, 10, 0));
});
