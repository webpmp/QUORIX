import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyYouTubeError,
  clearConfirmedUnavailableVideos,
  getConfirmedUnavailableError,
  isVideoConfirmedUnavailable,
  markVideoConfirmedUnavailable,
} from '../src/components/QuorixTvHeroPlayer';

test('classifyYouTubeError treats 100 as confirmed unavailable (not_found)', () => {
  const info = classifyYouTubeError(100);
  assert.equal(info.kind, 'not_found');
  assert.equal(info.confirmedUnavailable, true);
  assert.equal(info.label, 'SIGNAL UNAVAILABLE');
});

test('classifyYouTubeError treats 101 and 150 as confirmed unavailable (embed_disabled)', () => {
  for (const code of [101, 150]) {
    const info = classifyYouTubeError(code);
    assert.equal(info.kind, 'embed_disabled');
    assert.equal(info.confirmedUnavailable, true);
    assert.equal(info.label, 'EMBED RESTRICTED');
  }
});

test('classifyYouTubeError treats 2, 5, and unknown codes as temporary failures', () => {
  for (const code of [2, 5, 999, undefined, null]) {
    const info = classifyYouTubeError(code);
    assert.equal(info.kind, 'temporary');
    assert.equal(info.confirmedUnavailable, false);
    assert.equal(info.label, 'PLAYBACK INTERRUPTED');
  }
});

test('confirmed unavailable video cache stores 100/101/150 and ignores temporary failures', () => {
  clearConfirmedUnavailableVideos();

  const embedError = classifyYouTubeError(150);
  markVideoConfirmedUnavailable('yBU57albgBM', embedError);
  assert.equal(isVideoConfirmedUnavailable('yBU57albgBM'), true);
  assert.deepEqual(getConfirmedUnavailableError('yBU57albgBM'), embedError);

  const tempError = classifyYouTubeError(5);
  markVideoConfirmedUnavailable('temp-video-1', tempError);
  assert.equal(isVideoConfirmedUnavailable('temp-video-1'), false);
  assert.equal(getConfirmedUnavailableError('temp-video-1'), null);

  clearConfirmedUnavailableVideos();
  assert.equal(isVideoConfirmedUnavailable('yBU57albgBM'), false);
});
