import test from 'node:test';
import assert from 'node:assert/strict';
import type { QuorixTvBroadcasterSection, QuorixTvVideo } from '../src/components/quorixTvTypes';

function makeVideo(videoId: string, broadcasterId: string): QuorixTvVideo {
  return {
    videoId,
    title: `Video ${videoId}`,
    url: `https://example.com/${videoId}`,
    publishedAt: '2026-12-15T12:00:00Z',
    thumbnailUrl: `https://example.com/${videoId}.jpg`,
    broadcasterId,
    channelId: broadcasterId,
    broadcasterName: broadcasterId.toUpperCase(),
    broadcastStatus: 'recorded',
  };
}

function resolveContainingChannelIndex(
  channels: QuorixTvBroadcasterSection[],
  video: QuorixTvVideo
): number {
  return channels.findIndex(
    (b) =>
      b.videos.some((v) => v.videoId === video.videoId) ||
      b.id === video.broadcasterId
  );
}

test('clicking a video in normal GUIDE mode resolves its containing channel index', () => {
  const wsjVideo = makeVideo('wsj-1', 'wsj');
  const cnbcVideo = makeVideo('cnbc-1', 'cnbc');
  const forbesVideo = makeVideo('forbes-1', 'forbes');

  const channels: QuorixTvBroadcasterSection[] = [
    { id: 'wsj', name: 'WSJ News', handle: '', channelUrl: '', channelId: null, videos: [wsjVideo] },
    { id: 'cnbc', name: 'CNBC Television', handle: '', channelUrl: '', channelId: null, videos: [cnbcVideo] },
    { id: 'forbes', name: 'Forbes', handle: '', channelUrl: '', channelId: null, videos: [forbesVideo] },
  ];

  // User had WSJ (0) selected, clicks CNBC video -> index 1
  assert.equal(resolveContainingChannelIndex(channels, cnbcVideo), 1);

  // User clicks Forbes video -> index 2
  assert.equal(resolveContainingChannelIndex(channels, forbesVideo), 2);
});

test('containing channel lookup prefers actual video membership over broadcasterId metadata', () => {
  const crossListedVideo = makeVideo('shared-1', 'wsj');
  const channels: QuorixTvBroadcasterSection[] = [
    { id: 'cnbc', name: 'CNBC Television', handle: '', channelUrl: '', channelId: null, videos: [crossListedVideo] },
    { id: 'wsj', name: 'WSJ News', handle: '', channelUrl: '', channelId: null, videos: [] },
  ];

  assert.equal(resolveContainingChannelIndex(channels, crossListedVideo), 0);
});
