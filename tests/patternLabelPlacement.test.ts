import test from 'node:test';
import assert from 'node:assert/strict';
import {
  placePatternLabels,
  type PatternLabelInput,
  type Rect,
} from '../src/utils/patternLabelPlacement';

function rectsOverlap(a: Rect, b: Rect, gap = 0): boolean {
  return (
    a.x < b.x + b.w + gap &&
    a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap &&
    a.y + a.h + gap > b.y
  );
}

const DEFAULT_BOUNDS: Rect = { x: 0, y: 0, w: 900, h: 300 };

test('patternLabelPlacement: three "2B TOP" labels within 40px horizontally do not overlap and maintain 4px gap', () => {
  const items: PatternLabelInput[] = [
    { id: '2b-1', anchor: { x: 200, y: 120 }, size: { w: 36, h: 10 }, priority: 3, side: 'above' },
    { id: '2b-2', anchor: { x: 218, y: 120 }, size: { w: 36, h: 10 }, priority: 2, side: 'above' },
    { id: '2b-3', anchor: { x: 236, y: 120 }, size: { w: 36, h: 10 }, priority: 1, side: 'above' },
  ];

  const placed = placePatternLabels(items, DEFAULT_BOUNDS);
  const visible = placed.filter((p) => !p.hidden && p.rect);
  assert.ok(visible.length >= 2, 'at least two labels should fit');

  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) {
      assert.equal(
        rectsOverlap(visible[i].rect!, visible[j].rect!, 4),
        false,
        `labels ${visible[i].id} and ${visible[j].id} must keep >= 4px gap`
      );
    }
  }
});

test('patternLabelPlacement: two labels with the same anchor are separated without overlap', () => {
  const items: PatternLabelInput[] = [
    { id: 'same-hi', anchor: { x: 300, y: 150 }, size: { w: 48, h: 10 }, priority: 10, side: 'above' },
    { id: 'same-lo', anchor: { x: 300, y: 150 }, size: { w: 48, h: 10 }, priority: 5, side: 'above' },
  ];

  const placed = placePatternLabels(items, DEFAULT_BOUNDS);
  assert.equal(placed[0].hidden, false);
  assert.equal(placed[1].hidden, false);
  assert.ok(placed[0].rect && placed[1].rect);
  assert.equal(rectsOverlap(placed[0].rect, placed[1].rect, 4), false);
});

test('patternLabelPlacement: label at right edge near price gutter stays inside plot and out of gutter', () => {
  const gutterRight = 68;
  const items: PatternLabelInput[] = [
    { id: 'right-edge', anchor: { x: 820, y: 140 }, size: { w: 50, h: 10 }, priority: 1, side: 'above' },
  ];

  const placed = placePatternLabels(items, DEFAULT_BOUNDS, [], { gutterRight });
  assert.equal(placed[0].hidden, false);
  assert.ok(placed[0].rect);
  assert.ok(
    placed[0].rect.x + placed[0].rect.w <= DEFAULT_BOUNDS.x + DEFAULT_BOUNDS.w - gutterRight,
    'label must not enter the right price gutter'
  );
});

test('patternLabelPlacement: label at top edge under header legend avoids legend obstacle', () => {
  const legend: Rect = { x: 0, y: 0, w: 900, h: 24 };
  const items: PatternLabelInput[] = [
    { id: 'top-edge', anchor: { x: 200, y: 28 }, size: { w: 44, h: 10 }, priority: 1, side: 'above' },
  ];

  const placed = placePatternLabels(items, DEFAULT_BOUNDS, [legend]);
  assert.equal(placed[0].hidden, false);
  assert.ok(placed[0].rect);
  assert.equal(rectsOverlap(placed[0].rect, legend, 3), false);
});

test('patternLabelPlacement: label colliding with amber pill obstacle is displaced with leader line', () => {
  const amberPill: Rect = { x: 380, y: 95, w: 60, h: 18 };
  const items: PatternLabelInput[] = [
    { id: 'pill-collide', anchor: { x: 410, y: 120 }, size: { w: 48, h: 10 }, priority: 1, side: 'above' },
  ];

  const placed = placePatternLabels(items, DEFAULT_BOUNDS, [amberPill]);
  assert.equal(placed[0].hidden, false);
  assert.ok(placed[0].rect);
  assert.equal(rectsOverlap(placed[0].rect, amberPill, 3), false);
  assert.ok(placed[0].leaderLine, 'displaced label > 8px should emit a 1px leader line');
  assert.equal(placed[0].leaderLine.strokeWidth, 1);
});

test('patternLabelPlacement: case with no room returns hidden and never overlaps', () => {
  const tinyBounds: Rect = { x: 0, y: 0, w: 20, h: 20 };
  const items: PatternLabelInput[] = [
    { id: 'no-room', anchor: { x: 10, y: 10 }, size: { w: 60, h: 12 }, priority: 1, side: 'above' },
  ];

  const placed = placePatternLabels(items, tinyBounds);
  assert.equal(placed.length, 1);
  assert.equal(placed[0].hidden, true);
  assert.equal(placed[0].rect, undefined);
});

test('patternLabelPlacement: determinism (running twice yields deep-equal results)', () => {
  const items: PatternLabelInput[] = [
    { id: 'd1', anchor: { x: 150, y: 100 }, size: { w: 40, h: 10 }, priority: 3, side: 'above' },
    { id: 'd2', anchor: { x: 162, y: 100 }, size: { w: 40, h: 10 }, priority: 2, side: 'above' },
    { id: 'd3', anchor: { x: 174, y: 100 }, size: { w: 40, h: 10 }, priority: 1, side: 'below' },
  ];
  const obstacles: Rect[] = [{ x: 0, y: 0, w: 900, h: 22 }];

  const run1 = placePatternLabels(items, DEFAULT_BOUNDS, obstacles);
  const run2 = placePatternLabels(items, DEFAULT_BOUNDS, obstacles);
  assert.deepEqual(run1, run2);
});

import {
  PATTERN_LABEL_HALO_STYLE,
  PATTERN_TRENDLINE_STYLE,
} from '../src/components/PatternOverlayLayer';

test('patternLabelPlacement: priority ensures lower-priority item is hidden or displaced', () => {
  const tightBounds: Rect = { x: 0, y: 0, w: 80, h: 42 };
  const items: PatternLabelInput[] = [
    { id: 'high', anchor: { x: 40, y: 30 }, size: { w: 50, h: 10 }, priority: 100, side: 'above' },
    { id: 'low', anchor: { x: 40, y: 30 }, size: { w: 50, h: 10 }, priority: 1, side: 'above' },
  ];

  const placed = placePatternLabels(items, tightBounds);
  assert.equal(placed[0].id, 'high');
  assert.equal(placed[0].hidden, false);
  assert.equal(placed[1].id, 'low');
  assert.equal(placed[1].hidden, true);
});

test('PatternOverlayLayer: label halo style uses 3px stroke painted behind text', () => {
  assert.equal(PATTERN_LABEL_HALO_STYLE.strokeWidth, 3);
  assert.equal(PATTERN_LABEL_HALO_STYLE.paintOrder, 'stroke');
  assert.equal(PATTERN_LABEL_HALO_STYLE.strokeLinejoin, 'round');
});

test('PatternOverlayLayer: trendline style reduces width to 1px, finer dash, and ~40% lower opacity', () => {
  assert.equal(PATTERN_TRENDLINE_STYLE.strokeWidth, 1);
  assert.equal(PATTERN_TRENDLINE_STYLE.strokeDasharray, '1.5,2.5');
  assert.equal(PATTERN_TRENDLINE_STYLE.confirmedOpacity, 0.54);
  assert.equal(PATTERN_TRENDLINE_STYLE.formingOpacity, 0.33);
});

test('patternLabelPlacement: uncontested label at tier 0 gets no leader line', () => {
  const items: PatternLabelInput[] = [
    { id: 'uncontested', anchor: { x: 200, y: 120 }, size: { w: 40, h: 10 }, priority: 1, side: 'above' },
  ];
  const placed = placePatternLabels(items, DEFAULT_BOUNDS);
  assert.equal(placed[0].hidden, false);
  assert.equal(placed[0].leaderLine, undefined);
});

test('patternLabelPlacement: label pushed two tiers gets a 1px leader line', () => {
  // Block tier 0 and tier 1 above and below with obstacles so label must move >= 2 tiers (24px > 8px)
  const items: PatternLabelInput[] = [
    { id: 'pushed', anchor: { x: 300, y: 150 }, size: { w: 40, h: 10 }, priority: 1, side: 'above' },
  ];
  const obstacles: Rect[] = [
    { x: 260, y: 115, w: 80, h: 28 }, // blocks tier 0/1 above
    { x: 260, y: 155, w: 80, h: 28 }, // blocks tier 0/1 below
  ];
  const placed = placePatternLabels(items, DEFAULT_BOUNDS, obstacles);
  assert.equal(placed[0].hidden, false);
  assert.ok(placed[0].leaderLine, 'label pushed >= 2 tiers should emit a leader line');
  assert.equal(placed[0].leaderLine.strokeWidth, 1);
});
