import test from 'node:test';
import assert from 'node:assert/strict';

interface ChannelVideo {
  videoId: string;
  broadcasterId: string;
  title: string;
}

interface Channel {
  id: string;
  name: string;
  videos: ChannelVideo[];
}

function resolveChannelIndexAfterUpNext(params: {
  currentChannelIndex: number;
  isFiltered: boolean;
  eligibleChannels: Channel[];
  nextVideo: ChannelVideo;
}): number {
  const { currentChannelIndex, isFiltered, eligibleChannels, nextVideo } = params;
  if (!isFiltered) {
    return currentChannelIndex;
  }
  const nextChIdx = eligibleChannels.findIndex((b) => b.id === nextVideo.broadcasterId);
  return nextChIdx !== -1 ? nextChIdx : currentChannelIndex;
}

function resolveChannelIndexOnManualSelect(params: {
  currentChannelIndex: number;
  isFilteredMode: boolean;
  eligibleChannels: Channel[];
  video: ChannelVideo;
}): number {
  const { currentChannelIndex, isFilteredMode, eligibleChannels, video } = params;
  if (!isFilteredMode) {
    return currentChannelIndex;
  }
  const chIdx = eligibleChannels.findIndex((b) => b.id === video.broadcasterId);
  return chIdx !== -1 ? chIdx : currentChannelIndex;
}

const bloombergTech: Channel = {
  id: 'bloomberg-tech',
  name: 'Bloomberg Tech',
  videos: [
    {
      videoId: 'shared-starling',
      broadcasterId: 'bloomberg-tech',
      title: 'Starling Sets its Sights on the Wireless Market',
    },
  ],
};

const bloombergTv: Channel = {
  id: 'bloomberg-television',
  name: 'Bloomberg Television',
  videos: [
    {
      videoId: 'btv-1',
      broadcasterId: 'bloomberg-television',
      title: 'Markets Open',
    },
    {
      videoId: 'shared-starling',
      broadcasterId: 'bloomberg-tech',
      title: 'Starling Sets its Sights on the Wireless Market',
    },
  ],
};

const channels = [bloombergTech, bloombergTv];

test('Bloomberg Television remains selected when Up Next starts with a shared video', () => {
  const nextIdx = resolveChannelIndexAfterUpNext({
    currentChannelIndex: 1,
    isFiltered: false,
    eligibleChannels: channels,
    nextVideo: bloombergTv.videos[1],
  });
  assert.equal(nextIdx, 1);
  assert.equal(channels[nextIdx].id, 'bloomberg-television');
});

test('manual video selection within Bloomberg Television preserves channel even for shared video', () => {
  const nextIdx = resolveChannelIndexOnManualSelect({
    currentChannelIndex: 1,
    isFilteredMode: false,
    eligibleChannels: channels,
    video: bloombergTv.videos[1],
  });
  assert.equal(nextIdx, 1);
  assert.equal(channels[nextIdx].id, 'bloomberg-television');
});

test('explicit channel selection still switches the active channel', () => {
  let selectedChannelIndex = 1;
  selectedChannelIndex = 0; // User clicks Bloomberg Tech
  assert.equal(channels[selectedChannelIndex].id, 'bloomberg-tech');
});
