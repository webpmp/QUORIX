import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  findNextTvVideo,
  isRecentlyPublishedVideo,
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

  console.log('All QUORIX TV thumbnail badge tests passed.');
}

run();
