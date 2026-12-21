import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QuorixTvGuide } from '../src/components/QuorixTvGuide';
import { QuorixTvDiscovery } from '../src/components/QuorixTvDiscovery';
import type { QuorixTvBroadcasterSection, QuorixTvVideo } from '../src/components/quorixTvTypes';

function makeVideo(
  videoId: string,
  title: string,
  durationSeconds: number,
  broadcasterId = 'cnbc-international-live',
  broadcasterName = 'CNBC International Live'
): QuorixTvVideo {
  return {
    videoId,
    title,
    publishedAt: '2026-12-20T12:00:00Z',
    thumbnailUrl: 'https://example.com/thumb.jpg',
    channelId: 'UCF8HUTbUwPKh2Q-KpGOCVGw',
    broadcasterId,
    broadcasterName,
    url: `https://youtu.be/${videoId}`,
    broadcastStatus: 'recorded',
    durationSeconds,
  };
}

test('QuorixTvGuide and QuorixTvDiscovery expose the same CNBC International Live video collection including jNQntsqzNPw', () => {
  const videos = Array.from({ length: 15 }, (_, idx) => {
    if (idx === 9) {
      return makeVideo('jNQntsqzNPw', 'CNBC International Live Example Video', 900);
    }
    return makeVideo(`vid-${idx + 1}`, `Segment ${idx + 1}`, 1800);
  });

  const cnbcLiveChannel: QuorixTvBroadcasterSection = {
    id: 'cnbc-international-live',
    name: 'CNBC International Live',
    handle: 'CNBCInternationalLive',
    channelUrl: 'https://www.youtube.com/channel/UCF8HUTbUwPKh2Q-KpGOCVGw',
    channelId: 'UCF8HUTbUwPKh2Q-KpGOCVGw',
    videos,
  };

  const guideHtml = renderToStaticMarkup(
    React.createElement(QuorixTvGuide, {
      channels: [cnbcLiveChannel],
      selectedChannelId: cnbcLiveChannel.id,
      selectedVideoId: 'jNQntsqzNPw',
      playingVideoId: 'jNQntsqzNPw',
      playingBroadcasterId: cnbcLiveChannel.id,
      onSelectVideo: () => {},
    })
  );

  const discoveryHtml = renderToStaticMarkup(
    React.createElement(QuorixTvDiscovery, {
      channel: cnbcLiveChannel,
      loading: false,
      error: null,
      selectedVideoId: 'jNQntsqzNPw',
      playingVideoId: 'jNQntsqzNPw',
      pageSize: undefined,
      onSelectVideo: () => {},
      onRetry: () => {},
    })
  );

  for (const video of videos) {
    assert.match(guideHtml, new RegExp(video.title));
    assert.match(discoveryHtml, new RegExp(video.title));
  }
});

test('QuorixTvGuide continues to apply ticker filtering when isFiltered is true', () => {
  const cnbcLiveChannel: QuorixTvBroadcasterSection = {
    id: 'cnbc-international-live',
    name: 'CNBC International Live',
    handle: 'CNBCInternationalLive',
    channelUrl: 'https://www.youtube.com/channel/UCF8HUTbUwPKh2Q-KpGOCVGw',
    channelId: 'UCF8HUTbUwPKh2Q-KpGOCVGw',
    videos: [
      makeVideo('early-1', 'Macro Bond Markets Update', 7200),
      makeVideo('early-2', 'European Equities Wrap', 7200),
      makeVideo('jNQntsqzNPw', 'NVIDIA AI Chip Demand Outlook', 900),
    ],
  };

  const html = renderToStaticMarkup(
    React.createElement(QuorixTvGuide, {
      channels: [cnbcLiveChannel],
      selectedChannelId: cnbcLiveChannel.id,
      isFiltered: true,
      matchesVideoFilter: (video) => video.title.includes('NVIDIA'),
      onSelectVideo: () => {},
    })
  );

  assert.doesNotMatch(html, /Macro Bond Markets Update/);
  assert.doesNotMatch(html, /European Equities Wrap/);
  assert.match(html, /NVIDIA AI Chip Demand Outlook/);
});
