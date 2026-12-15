import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveUpNextTvVideoId,
  selectNextChannelQueueVideo,
  type QuorixTvVideo,
} from '../src/components/quorixTvTypes';

function makeVideo(
  videoId: string,
  broadcastStatus: 'recorded' | 'live' = 'recorded'
): QuorixTvVideo {
  return {
    videoId,
    title: `Video ${videoId}`,
    url: `https://example.com/${videoId}`,
    publishedAt: '2026-12-14T12:00:00Z',
    thumbnailUrl: `https://example.com/${videoId}.jpg`,
    broadcasterId: 'ch1',
    broadcasterName: 'Channel 1',
    channelId: 'ch1',
    broadcastStatus,
  };
}

test('selectNextChannelQueueVideo selects the video immediately to the right', () => {
  const v1 = makeVideo('v1');
  const v2 = makeVideo('v2');
  const v3 = makeVideo('v3');

  const result = selectNextChannelQueueVideo({
    queueVideos: [v1, v2, v3],
    currentVideo: v1,
    cycleWatchedIds: new Set(),
  });

  assert.equal(result.video?.videoId, 'v2');
  assert.equal(result.startNewCycle, false);
});

test('selectNextChannelQueueVideo skips watched videos to the right and does not jump backward to the left', () => {
  const v1 = makeVideo('v1');
  const v2 = makeVideo('v2');
  const v3 = makeVideo('v3');
  const v4 = makeVideo('v4');

  const result = selectNextChannelQueueVideo({
    queueVideos: [v1, v2, v3, v4],
    currentVideo: v2,
    cycleWatchedIds: new Set(['v3']),
  });

  assert.equal(result.video?.videoId, 'v4');
  assert.equal(result.startNewCycle, false);
});

test('selectNextChannelQueueVideo falls back to live stream when recorded videos to the right are exhausted', () => {
  const v1 = makeVideo('v1');
  const v2 = makeVideo('v2');
  const live = makeVideo('live1', 'live');

  const result = selectNextChannelQueueVideo({
    queueVideos: [live, v1, v2],
    currentVideo: v2,
    cycleWatchedIds: new Set(['v1']),
  });

  assert.equal(result.video?.videoId, 'live1');
  assert.equal(result.startNewCycle, false);
});

test('deriveUpNextTvVideoId matches selectNextChannelQueueVideo', () => {
  const v1 = makeVideo('v1');
  const v2 = makeVideo('v2');
  const v3 = makeVideo('v3');
  const watchedVideoIds = new Set(['v2']);

  const expected = selectNextChannelQueueVideo({
    queueVideos: [v1, v2, v3],
    currentVideo: v1,
    cycleWatchedIds: watchedVideoIds,
  }).video?.videoId;

  const upNext = deriveUpNextTvVideoId({
    isFilteredMode: true,
    filteredVideos: [v1, v2, v3],
    broadcasters: [],
    currentVideo: v1,
    watchedVideoIds,
  });

  assert.equal(upNext, expected);
  assert.equal(upNext, 'v3');
});
