import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSelectedChannelScrollTop,
  shouldScrollSelectedChannel,
} from '../src/components/QuorixTvGuide';

test('Initial GUIDE mount without a playing video scrolls selected channel into view accounting for sticky header', () => {
  const shouldScroll = shouldScrollSelectedChannel({
    prevSelectedChannelId: undefined,
    selectedChannelId: 'yahoo-finance',
    selectedVideoId: null,
    playingVideoId: null,
  });
  assert.equal(shouldScroll, true);

  const targetTop = computeSelectedChannelScrollTop({
    currentScrollTop: 0,
    containerTop: 100,
    rowTop: 520,
    headerHeight: 36,
  });
  assert.equal(targetTop, 384);
});

test('Initial GUIDE mount with a playing video scrolls selected channel into view', () => {
  const shouldScroll = shouldScrollSelectedChannel({
    prevSelectedChannelId: undefined,
    selectedChannelId: 'cnbc',
    selectedVideoId: 'vid-1',
    playingVideoId: 'vid-1',
  });
  assert.equal(shouldScroll, true);
});

test('Subsequent renders after manual scroll do not re-trigger automatic scrolling for the same channel', () => {
  const shouldScroll = shouldScrollSelectedChannel({
    prevSelectedChannelId: 'cnbc',
    selectedChannelId: 'cnbc',
    selectedVideoId: 'vid-1',
    playingVideoId: 'vid-1',
  });
  assert.equal(shouldScroll, false);
});

test('Explicit PREVIOUS/NEXT channel navigation triggers scrolling to the newly selected channel', () => {
  const shouldScroll = shouldScrollSelectedChannel({
    prevSelectedChannelId: 'cnbc',
    selectedChannelId: 'bloomberg-tech',
    selectedVideoId: 'vid-1',
    playingVideoId: 'vid-1',
  });
  assert.equal(shouldScroll, true);
});
