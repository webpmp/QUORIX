import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QuorixTvDiscovery } from '../src/components/QuorixTvDiscovery';
import type { QuorixTvBroadcasterSection } from '../src/components/quorixTvTypes';

const emptyFilteredChannel: QuorixTvBroadcasterSection = {
  id: 'all-channels',
  name: 'NVDA',
  handle: '',
  channelUrl: '',
  channelId: null,
  videos: [],
};

test('QuorixTvDiscovery renders loading skeleton when loading=true and filtered channel has videos=[]', () => {
  const html = renderToStaticMarkup(
    React.createElement(QuorixTvDiscovery, {
      channel: emptyFilteredChannel,
      loading: true,
      error: null,
      selectedVideoId: null,
      playingVideoId: null,
      upNextVideoId: null,
      onSelectVideo: () => {},
      onRetry: () => {},
    })
  );

  assert.match(html, /aria-busy="true"/);
  assert.match(html, /Loading QUORIX TV videos/);
  assert.doesNotMatch(html, /No matching videos/i);
  assert.doesNotMatch(html, /No videos available/i);
});

test('QuorixTvDiscovery renders empty state when loading=false and channel has videos=[]', () => {
  const html = renderToStaticMarkup(
    React.createElement(QuorixTvDiscovery, {
      channel: { ...emptyFilteredChannel, error: 'No matching videos for NVDA.' },
      loading: false,
      error: null,
      selectedVideoId: null,
      playingVideoId: null,
      upNextVideoId: null,
      onSelectVideo: () => {},
      onRetry: () => {},
    })
  );

  assert.doesNotMatch(html, /aria-busy="true"/);
  assert.match(html, /No matching videos for NVDA\./);
});

test('QuorixTvDiscovery renders thumbnails when channel has videos', () => {
  const html = renderToStaticMarkup(
    React.createElement(QuorixTvDiscovery, {
      channel: {
        ...emptyFilteredChannel,
        videos: [
          {
            videoId: 'nvda1',
            title: 'NVDA Earnings Breakdown',
            url: 'https://example.com/nvda1',
            publishedAt: '2026-12-15T12:00:00Z',
            thumbnailUrl: 'https://example.com/nvda1.jpg',
            broadcasterId: 'cnbc',
            broadcasterName: 'CNBC Television',
            broadcastStatus: 'recorded',
          },
        ],
      },
      loading: false,
      error: null,
      selectedVideoId: null,
      playingVideoId: null,
      upNextVideoId: null,
      onSelectVideo: () => {},
      onRetry: () => {},
    })
  );

  assert.doesNotMatch(html, /aria-busy="true"/);
  assert.match(html, /NVDA Earnings Breakdown/);
});
