import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_VISIBLE_X_BARS,
  clampXRange,
  computeAdaptiveLabelStep,
  computeCursorCenteredXZoom,
  panXRange,
  xPixelToCursorRatio,
} from '../src/utils/xAxisZoom';

test('computeCursorCenteredXZoom anchors the bar under the cursor across left, center, and right positions', () => {
  const totalBars = 100;
  for (const cursorRatio of [0.1, 0.5, 0.9]) {
    const initialAnchor = cursorRatio * (totalBars - 1);
    const zoomed = computeCursorCenteredXZoom({
      currentRange: null,
      totalBars,
      cursorRatio,
      factor: 2,
    });
    assert.ok(zoomed !== null, `Zoomed range should not be null at cursorRatio=${cursorRatio}`);
    const newAnchor = zoomed.start + cursorRatio * (zoomed.end - zoomed.start);
    assert.ok(
      Math.abs(newAnchor - initialAnchor) < 1e-6,
      `Anchored index (${newAnchor}) must match initial (${initialAnchor}) at cursorRatio=${cursorRatio}`
    );
  }
});

test('computeCursorCenteredXZoom enforces minimum visible bars and returns null when zoomed out to full range', () => {
  const totalBars = 60;
  let range: { start: number; end: number } | null = null;
  for (let i = 0; i < 40; i++) {
    range = computeCursorCenteredXZoom({
      currentRange: range,
      totalBars,
      cursorRatio: 0.5,
      factor: 1.4,
    });
  }
  assert.ok(range !== null);
  const span = range.end - range.start;
  assert.ok(Math.abs(span - (MIN_VISIBLE_X_BARS - 1)) < 1e-6, `Expected min span ${MIN_VISIBLE_X_BARS - 1}, got ${span}`);

  // Zooming all the way back out returns null (full range)
  let outRange = range;
  for (let i = 0; i < 40; i++) {
    outRange = computeCursorCenteredXZoom({
      currentRange: outRange,
      totalBars,
      cursorRatio: 0.5,
      factor: 0.7,
    });
    if (outRange === null) break;
  }
  assert.equal(outRange, null);
});

test('clampXRange prevents invalid, inverted, or out-of-bounds ranges', () => {
  const clamped = clampXRange({ start: -10, end: 200 }, 50);
  assert.equal(clamped.start, 0);
  assert.equal(clamped.end, 49);

  const tiny = clampXRange({ start: 20, end: 20 }, 50);
  assert.ok(tiny.end - tiny.start >= MIN_VISIBLE_X_BARS - 1);
});

test('panXRange shifts visible window while preserving span and bounds', () => {
  const initial = { start: 20, end: 40 };
  const pannedRight = panXRange({ currentRange: initial, totalBars: 100, deltaBars: 15 });
  assert.deepEqual(pannedRight, { start: 35, end: 55 });

  const pannedPastEnd = panXRange({ currentRange: initial, totalBars: 100, deltaBars: 200 });
  assert.deepEqual(pannedPastEnd, { start: 79, end: 99 });

  const pannedPastStart = panXRange({ currentRange: initial, totalBars: 100, deltaBars: -100 });
  assert.deepEqual(pannedPastStart, { start: 0, end: 20 });
});

test('computeAdaptiveLabelStep snaps to graduated steps for stability and adapts to zoom', () => {
  const plotWidth = 960;
  const minGap = 96; // maxLabels = 10

  const defaultStep = computeAdaptiveLabelStep(200, plotWidth, minGap);
  const slightlyZoomedStep = computeAdaptiveLabelStep(192, plotWidth, minGap);
  const zoomedInStep = computeAdaptiveLabelStep(50, plotWidth, minGap);
  const deepZoomStep = computeAdaptiveLabelStep(10, plotWidth, minGap);
  const zoomedOutStep = computeAdaptiveLabelStep(400, plotWidth, minGap);

  assert.equal(defaultStep, 20);
  assert.equal(slightlyZoomedStep, 20); // stable across small incremental zoom
  assert.equal(zoomedInStep, 5);
  assert.equal(deepZoomStep, 1);
  assert.equal(zoomedOutStep, 45);
  assert.ok(zoomedInStep < defaultStep, 'Zooming in must reduce step to reveal intermediate dates');
  assert.ok(zoomedOutStep > defaultStep, 'Zooming out must increase step to prevent crowding');
});

test('xPixelToCursorRatio normalizes SVG X coordinates within [0, 1]', () => {
  assert.equal(xPixelToCursorRatio(58, 58, 1000), 0);
  assert.equal(xPixelToCursorRatio(558, 58, 1000), 0.5);
  assert.equal(xPixelToCursorRatio(1058, 58, 1000), 1);
  assert.equal(xPixelToCursorRatio(10, 58, 1000), 0);
  assert.equal(xPixelToCursorRatio(2000, 58, 1000), 1);
});
