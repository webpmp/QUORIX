import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHorizontalCardScrollLeft,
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

test('computeHorizontalCardScrollLeft scrolls right when selected card is past the horizontal viewport', () => {
  const targetLeft = computeHorizontalCardScrollLeft({
    currentScrollLeft: 0,
    rowLeft: 80,
    rowRight: 680,
    rowWidth: 600,
    cardLeft: 1200,
    cardRight: 1400,
  });
  assert.equal(targetLeft, 728);
});

test('computeHorizontalCardScrollLeft scrolls left when selected card is before the horizontal viewport', () => {
  const targetLeft = computeHorizontalCardScrollLeft({
    currentScrollLeft: 800,
    rowLeft: 80,
    rowRight: 680,
    rowWidth: 600,
    cardLeft: -120,
    cardRight: 80,
  });
  assert.equal(targetLeft, 592);
});

test('computeHorizontalCardScrollLeft returns null when selected card is already visible', () => {
  const targetLeft = computeHorizontalCardScrollLeft({
    currentScrollLeft: 0,
    rowLeft: 80,
    rowRight: 680,
    rowWidth: 600,
    cardLeft: 120,
    cardRight: 320,
  });
  assert.equal(targetLeft, null);
});

test('EPG does not scroll while player expansion animation is still in progress', () => {
  const shouldScroll = shouldScrollSelectedChannel({
    prevSelectedChannelId: undefined,
    selectedChannelId: 'cnbc',
    selectedVideoId: 'vid-1',
    playingVideoId: 'vid-1',
    autoScrollReady: false,
  });
  assert.equal(shouldScroll, false);
});

test('EPG scrolls once after player expansion completes and protects subsequent manual scroll', () => {
  const afterExpansion = shouldScrollSelectedChannel({
    prevSelectedChannelId: undefined,
    selectedChannelId: 'cnbc',
    selectedVideoId: 'vid-1',
    playingVideoId: 'vid-1',
    autoScrollReady: true,
  });
  assert.equal(afterExpansion, true);

  const afterManualScroll = shouldScrollSelectedChannel({
    prevSelectedChannelId: 'cnbc',
    selectedChannelId: 'cnbc',
    selectedVideoId: 'vid-1',
    playingVideoId: 'vid-1',
    autoScrollReady: true,
  });
  assert.equal(afterManualScroll, false);
});

test('Switching to GUIDE after expansion completes still reveals the selected video', () => {
  const shouldScroll = shouldScrollSelectedChannel({
    prevSelectedChannelId: undefined,
    selectedChannelId: 'bloomberg-tech',
    selectedVideoId: 'vid-2',
    playingVideoId: 'vid-2',
    autoScrollReady: true,
  });
  assert.equal(shouldScroll, true);
});
