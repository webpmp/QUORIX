import test from 'node:test';
import assert from 'node:assert/strict';
import { computeVideoProgressUpdate } from '../src/utils/qtvProgress';

test('computeVideoProgressUpdate calculates and clamps percentage', () => {
  const p1 = computeVideoProgressUpdate(undefined, {
    currentTimeSeconds: 30,
    durationSeconds: 120,
    nowMs: 1000,
  });
  assert.ok(p1);
  assert.equal(p1.percent, 25);
  assert.equal(p1.completed, false);

  const p2 = computeVideoProgressUpdate(p1, {
    currentTimeSeconds: 200,
    durationSeconds: 120,
    nowMs: 2000,
  });
  assert.ok(p2);
  assert.equal(p2.percent, 100);
  assert.equal(p2.completed, true);
});

test('computeVideoProgressUpdate ignores invalid or unavailable duration', () => {
  assert.equal(
    computeVideoProgressUpdate(undefined, { currentTimeSeconds: 10, durationSeconds: 0 }),
    null
  );
  assert.equal(
    computeVideoProgressUpdate(undefined, { currentTimeSeconds: 10, durationSeconds: -5 }),
    null
  );
  assert.equal(
    computeVideoProgressUpdate(undefined, { currentTimeSeconds: 10, durationSeconds: Number.NaN }),
    null
  );
});

test('computeVideoProgressUpdate distinguishes 80% watched from 98% completion and ENDED', () => {
  const at85 = computeVideoProgressUpdate(undefined, {
    currentTimeSeconds: 85,
    durationSeconds: 100,
  });
  assert.ok(at85);
  assert.equal(at85.percent, 85);
  assert.equal(at85.completed, false);

  const at98 = computeVideoProgressUpdate(at85, {
    currentTimeSeconds: 98,
    durationSeconds: 100,
  });
  assert.ok(at98);
  assert.equal(at98.percent, 100);
  assert.equal(at98.completed, true);

  const endedEarly = computeVideoProgressUpdate(at85, {
    currentTimeSeconds: 90,
    durationSeconds: 100,
    ended: true,
  });
  assert.ok(endedEarly);
  assert.equal(endedEarly.percent, 100);
  assert.equal(endedEarly.completed, true);
});

test('computeVideoProgressUpdate supports seeking backward', () => {
  const p1 = computeVideoProgressUpdate(undefined, {
    currentTimeSeconds: 60,
    durationSeconds: 100,
  });
  const p2 = computeVideoProgressUpdate(p1 ?? undefined, {
    currentTimeSeconds: 20,
    durationSeconds: 100,
  });
  assert.ok(p2);
  assert.equal(p2.percent, 20);
  assert.equal(p2.completed, false);
});
