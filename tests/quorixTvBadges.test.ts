import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  deriveUpNextTvVideoId,
  findNextTvVideo,
  hasValidFinancialAssets,
  isRecentlyPublishedVideo,
  selectNextChannelQueueVideo,
  QTV_NEW_VIDEO_MAX_AGE_MS,
  type QuorixTvBroadcasterSection,
  type QuorixTvVideo,
} from '../src/components/quorixTvTypes';

function makeVideo(id: string, broadcasterId: string, publishedAt: string): QuorixTvVideo {
  return {
    videoId: id,
    title: `Video ${id}`,
    publishedAt,
    thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    channelId: `ch-${broadcasterId}`,
    broadcasterId,
    broadcasterName: broadcasterId.toUpperCase(),
    url: `https://www.youtube.com/watch?v=${id}`,
  };
}

function run() {
  const nowMs = Date.UTC(2026, 11, 8, 15, 0, 0);
  const recentIso = new Date(nowMs - 2 * 60 * 60 * 1000).toISOString(); // 2h ago
  const oldIso = new Date(nowMs - 48 * 60 * 60 * 1000).toISOString(); // 48h ago

  // 1. NEW classification on initial load & safe handling of missing/invalid timestamps
  assert.equal(QTV_NEW_VIDEO_MAX_AGE_MS, 24 * 60 * 60 * 1000);
  assert.equal(isRecentlyPublishedVideo(recentIso, nowMs), true, '2h old video should be NEW');
  assert.equal(isRecentlyPublishedVideo(oldIso, nowMs), false, '48h old video should not be NEW');
  assert.equal(isRecentlyPublishedVideo('', nowMs), false, 'Empty publishedAt should not throw or be NEW');
  assert.equal(isRecentlyPublishedVideo('not-a-date', nowMs), false, 'Invalid publishedAt should not be NEW');
  assert.equal(isRecentlyPublishedVideo(undefined, nowMs), false, 'Undefined publishedAt should not be NEW');

  // 2. UP NEXT derivation and updates when playback or watched state changes
  const v1 = makeVideo('i0KSQSETArU', 'bloomberg', recentIso);
  const v2 = makeVideo('vid2', 'bloomberg', oldIso);
  const v3 = makeVideo('vid3', 'cnbc', recentIso);

  const broadcasters: QuorixTvBroadcasterSection[] = [
    {
      id: 'bloomberg',
      name: 'Bloomberg',
      handle: '@bloomberg',
      channelUrl: 'https://youtube.com/@bloomberg',
      channelId: 'ch-bloomberg',
      videos: [v1, v2],
    },
    {
      id: 'cnbc',
      name: 'CNBC',
      handle: '@cnbc',
      channelUrl: 'https://youtube.com/@cnbc',
      channelId: 'ch-cnbc',
      videos: [v3],
    },
  ];

  const watched = new Set<string>();
  const next1 = findNextTvVideo(broadcasters, v1, watched);
  assert.equal(next1?.video.videoId, 'vid2', 'Next unplayed video in same channel should be UP NEXT');

  // When vid2 is watched, UP NEXT wraps to next channel
  watched.add('vid2');
  const next2 = findNextTvVideo(broadcasters, v1, watched);
  assert.equal(next2?.video.videoId, 'vid3', 'When channel has no unplayed videos, UP NEXT wraps to next channel');

  // 3. Verify Workspace.tsx wires playingVideoId, upNextVideoId, watchedVideoIds, newVideoIds
  const workspaceSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/Workspace.tsx'),
    'utf8'
  );
  assert.ok(
    workspaceSrc.includes('playingVideoId={playingTvVideoId}'),
    'Workspace.tsx must pass playingVideoId={playingTvVideoId} to QuorixTvDiscovery'
  );
  assert.ok(
    workspaceSrc.includes('upNextVideoId={upNextTvVideoId}'),
    'Workspace.tsx must pass upNextVideoId={upNextTvVideoId} to QuorixTvDiscovery'
  );
  assert.ok(
    workspaceSrc.includes('watchedVideoIds={watchedTvVideoIds}'),
    'Workspace.tsx must pass watchedVideoIds={watchedTvVideoIds} to QuorixTvDiscovery'
  );
  assert.ok(
    workspaceSrc.includes('newVideoIds={newTvVideoIds}'),
    'Workspace.tsx must pass newVideoIds={newTvVideoIds} to QuorixTvDiscovery'
  );
  assert.ok(
    workspaceSrc.includes("localStorage.getItem('quorix_tv_watched_videos')"),
    'Workspace.tsx must persist watched video IDs in localStorage'
  );
  assert.ok(
    workspaceSrc.includes('const playingChannel = selectedTvVideo') &&
      workspaceSrc.includes('filteredVideos: upNextQueueVideos'),
    'Workspace.tsx must derive UP NEXT from the playing channel queue rather than the browsed channel'
  );

  // 4. Verify badge priority in QuorixTvDiscovery.tsx (NOW PLAYING > UP NEXT > Watched, plus NEW)
  const discoverySrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/QuorixTvDiscovery.tsx'),
    'utf8'
  );
  const nowPlayingIdx = discoverySrc.indexOf('NOW PLAYING');
  const upNextIdx = discoverySrc.indexOf('UP NEXT');
  const watchedIdx = discoverySrc.indexOf('aria-label="Watched"');
  assert.ok(nowPlayingIdx !== -1 && upNextIdx !== -1 && watchedIdx !== -1);
  assert.ok(nowPlayingIdx < upNextIdx && upNextIdx < watchedIdx, 'Badge priority order must be preserved');

  // 5. deriveUpNextTvVideoId when Discovery filters change
  const nvda1 = makeVideo('nvda-1', 'cnbc', recentIso);
  const nvda2 = makeVideo('nvda-2', 'cnbc', recentIso);
  const tsla1 = makeVideo('tsla-1', 'bloomberg', recentIso);

  // Unrelated video playing, filter to NVDA with 1 eligible unplayed video
  assert.equal(
    deriveUpNextTvVideoId({
      isFilteredMode: true,
      filteredVideos: [nvda1],
      broadcasters,
      currentVideo: v1,
      watchedVideoIds: new Set(),
    }),
    'nvda-1',
    'Unrelated playing video should select first eligible unplayed filtered video even when length is 1'
  );

  // NVDA video playing, filter to NVDA -> skips currently playing nvda-1, selects nvda-2
  assert.equal(
    deriveUpNextTvVideoId({
      isFilteredMode: true,
      filteredVideos: [nvda1, nvda2],
      broadcasters,
      currentVideo: nvda1,
      watchedVideoIds: new Set(),
    }),
    'nvda-2'
  );

  // Switch filter to TSLA -> selects tsla-1
  assert.equal(
    deriveUpNextTvVideoId({
      isFilteredMode: true,
      filteredVideos: [tsla1],
      broadcasters,
      currentVideo: nvda1,
      watchedVideoIds: new Set(),
    }),
    'tsla-1'
  );

  // Filter with all videos watched -> loops to first eligible recorded video within filtered results
  assert.equal(
    deriveUpNextTvVideoId({
      isFilteredMode: true,
      filteredVideos: [tsla1, nvda2],
      broadcasters,
      currentVideo: nvda1,
      watchedVideoIds: new Set(['tsla-1', 'nvda-2']),
    }),
    'tsla-1'
  );

  // Clear all filters -> recalculates against current channel's Discovery queue
  assert.equal(
    deriveUpNextTvVideoId({
      isFilteredMode: false,
      filteredVideos: [v1, v2],
      broadcasters,
      currentVideo: v1,
      watchedVideoIds: new Set(),
    }),
    'vid2'
  );

  // Unfiltered playback with all recorded videos watched and no live stream -> loops to first recorded video
  const loopRes = selectNextChannelQueueVideo({
    queueVideos: [v1, v2],
    currentVideo: v2,
    cycleWatchedIds: new Set([v1.videoId, v2.videoId]),
  });
  assert.equal(loopRes.video?.videoId, v1.videoId);
  assert.equal(loopRes.startNewCycle, true);

  // Unfiltered playback with only the currently playing video should return null
  assert.equal(
    deriveUpNextTvVideoId({
      isFilteredMode: false,
      filteredVideos: undefined,
      broadcasters: [
        {
          id: 'solo',
          name: 'Solo',
          handle: '@solo',
          channelUrl: 'https://youtube.com/@solo',
          channelId: 'ch-solo',
          videos: [v1],
        },
      ],
      currentVideo: v1,
      watchedVideoIds: new Set(),
    }),
    null,
    'Unfiltered playback with only the currently playing video should return null'
  );

  // Live-stream exclusion in deriveUpNextTvVideoId (filtered and unfiltered)
  const live1: QuorixTvVideo = { ...makeVideo('live-1', 'bloomberg', recentIso), broadcastStatus: 'live' };
  const live2: QuorixTvVideo = { ...makeVideo('live-2', 'bloomberg', recentIso), broadcastStatus: 'live' };

  assert.equal(
    deriveUpNextTvVideoId({
      isFilteredMode: false,
      filteredVideos: [live1, v2],
      broadcasters,
      currentVideo: v1,
      watchedVideoIds: new Set(),
    }),
    'vid2',
    'Live stream at index 0 should be skipped in favor of first eligible recorded video'
  );

  assert.equal(
    deriveUpNextTvVideoId({
      isFilteredMode: true,
      filteredVideos: [live1, live2, nvda1],
      broadcasters,
      currentVideo: v1,
      watchedVideoIds: new Set(),
    }),
    'nvda-1',
    'Multiple leading live streams should be skipped in filtered Discovery'
  );

  assert.equal(
    deriveUpNextTvVideoId({
      isFilteredMode: false,
      filteredVideos: [live1, live2, v1],
      broadcasters,
      currentVideo: v1,
      watchedVideoIds: new Set(),
    }),
    'live-1',
    'When all recorded videos are exhausted and channel has live stream, selects live stream'
  );

  assert.equal(
    deriveUpNextTvVideoId({
      isFilteredMode: false,
      filteredVideos: [],
      broadcasters,
      currentVideo: v1,
      watchedVideoIds: new Set(),
    }),
    null,
    'Empty channel returns null'
  );

  // hasValidFinancialAssets guard
  assert.equal(hasValidFinancialAssets([{ symbol: 'NVDA' }, { symbol: 'AVGO' }]), true);
  assert.equal(hasValidFinancialAssets([{ symbol: 'CVX' }]), true);
  assert.equal(hasValidFinancialAssets([]), false);
  assert.equal(hasValidFinancialAssets(null), false);
  assert.equal(hasValidFinancialAssets(undefined), false);
  assert.equal(hasValidFinancialAssets([{ symbol: '' }, { symbol: null }]), false);

  console.log('All QUORIX TV thumbnail badge tests passed.');
}

run();
