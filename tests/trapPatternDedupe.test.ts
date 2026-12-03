import test from 'node:test';
import assert from 'node:assert/strict';
import { dedupeStructuralPatterns } from '../src/utils/structuralPatterns';
import { detect2BReversals } from '../src/utils/trapPatterns';
import {
  getPatternAnchorDisplayIndex,
  mapDetectedPatternsToDisplay,
  type DetectedPattern,
} from '../src/utils/patternDetection';

test('dedupeStructuralPatterns collapses identical duplicates even without keyPoints', () => {
  const dupA: DetectedPattern = {
    id: 'two_b_top-10-20-bearish',
    key: 'two_b_top',
    name: '2B TOP',
    family: 'structural',
    sentiment: 'bearish',
    startIndex: 10,
    endIndex: 20,
    confirmedAtIndex: 20,
    confidence: 0.78,
    supportedChartTypes: ['candle'],
    status: 'confirmed',
  };
  const dupB: DetectedPattern = { ...dupA };

  const deduped = dedupeStructuralPatterns([dupA, dupB]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].id, 'two_b_top-10-20-bearish');
});

test('detect2BReversals emits at most one 2B per reclaim bar, keeping the closest pivot', () => {
  const bars = Array.from({ length: 40 }, (_, i) => ({
    date: `2026-01-${String(i + 1).padStart(2, '0')}`,
    timestamp: 1_700_000_000 + i * 86400,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 1000,
  }));

  // Two swing highs at ~105 (index 10 and index 20)
  bars[10] = { ...bars[10], open: 104, high: 105, low: 103, close: 104.5 };
  bars[20] = { ...bars[20], open: 104, high: 105, low: 103, close: 104.5 };
  // Poke above 105 and reclaim below 105 on bar 30
  bars[30] = { ...bars[30], open: 104.5, high: 105.7, low: 103.5, close: 104.0 };

  const pivots = [
    { index: 10, price: 105, type: 'high' as const, confirmedAtIndex: 12 },
    { index: 20, price: 105, type: 'high' as const, confirmedAtIndex: 22 },
  ];

  const results = detect2BReversals(bars, pivots);
  assert.equal(results.length, 1);
  assert.equal(results[0].startIndex, 20);
  assert.equal(results[0].endIndex, 30);
  assert.equal(results[0].id, 'two_b_top-20-30-bearish');
});

test('mapped pattern anchor, keyPoints, and lines always use integer display indices', () => {
  const detectionBars = Array.from({ length: 30 }, (_, i) => ({
    date: `2026-01-${String(i + 1).padStart(2, '0')}`,
    timestamp: 1_700_000_000 + i * 86400,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 1000,
  }));
  const displayBars = detectionBars.slice(5, 25);

  const pat: DetectedPattern = {
    id: 'two_b_top-8-19-bearish',
    key: 'two_b_top',
    name: '2B TOP',
    family: 'structural',
    sentiment: 'bearish',
    startIndex: 8,
    endIndex: 19,
    confirmedAtIndex: 19,
    confidence: 0.8,
    supportedChartTypes: ['candle'],
    status: 'confirmed',
    keyPoints: [
      { index: 8, price: 105, label: 'Pivot High' },
      { index: 18, price: 105.7, label: 'Poke' },
      { index: 19, price: 104, label: 'Reclaim' },
    ],
    lines: [
      { from: { index: 8, price: 105 }, to: { index: 19, price: 105 }, label: 'Pivot High', kind: 'boundary' },
    ],
  };

  const mapped = mapDetectedPatternsToDisplay([pat], detectionBars, displayBars, '6M');
  assert.equal(mapped.length, 1);
  assert.equal(Number.isInteger(mapped[0].displayStartIndex), true);
  assert.equal(Number.isInteger(mapped[0].displayEndIndex), true);
  assert.equal(Number.isInteger(getPatternAnchorDisplayIndex(mapped[0])), true);
  for (const kp of mapped[0].displayKeyPoints ?? []) {
    assert.equal(Number.isInteger(kp.displayIndex), true);
  }
  for (const line of mapped[0].displayLines ?? []) {
    assert.equal(Number.isInteger(line.from.displayIndex), true);
    assert.equal(Number.isInteger(line.to.displayIndex), true);
  }
});
