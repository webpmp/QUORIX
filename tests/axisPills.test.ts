import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clamp,
  computeLeftAxisPill,
  computeXAxisPill,
  doesPillOverlapTick,
} from '../src/utils/axisPills';

test('clamp clamps values within bounds', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(15, 0, 10), 10);
});

test('computeLeftAxisPill clamps vertically and stays inside left gutter', () => {
  const pill = computeLeftAxisPill({
    rawY: 10,
    plotTop: 20,
    plotBottom: 200,
    gutterRightX: 74,
    pillWidth: 56,
    pillHeight: 16,
  });
  assert.equal(pill.centerY, 28);
  assert.equal(pill.y, 20);
  assert.equal(pill.x, 14);
  assert.ok(pill.x >= 2);
  assert.ok(pill.x + pill.width <= 74);
});

test('doesPillOverlapTick detects overlapping and non-overlapping ticks', () => {
  assert.equal(doesPillOverlapTick(100, 16, 105), true);
  assert.equal(doesPillOverlapTick(100, 16, 120), false);
});

test('computeXAxisPill clamps near left and right edges without clipping', () => {
  const leftEdge = computeXAxisPill({
    rawX: 10,
    minX: 2,
    maxX: 1000,
    axisY: 250,
    pillWidth: 80,
  });
  assert.equal(leftEdge.x, 2);

  const rightEdge = computeXAxisPill({
    rawX: 995,
    minX: 2,
    maxX: 1000,
    axisY: 250,
    pillWidth: 80,
  });
  assert.equal(rightEdge.x, 920);
});
