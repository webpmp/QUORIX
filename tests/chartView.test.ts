import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deriveChartView, getChartVisualFlags } from '../src/utils/chartView';

test('deriveChartView: no bars + fetching -> loading', () => {
  const v = deriveChartView({
    barCount: 0,
    hasResolvedHistory: false,
    isFetching: true,
    fetchError: 'none',
    hasCachedBars: false,
  });
  assert.equal(v.kind, 'loading');
  assert.equal(v.showRetry, false);
  assert.equal(v.dimContent, false);
  assert.equal(v.showStaleTag, false);
});

test('deriveChartView: bars + fetching -> switching (dimmed, keep chart)', () => {
  const v = deriveChartView({
    barCount: 120,
    hasResolvedHistory: true,
    isFetching: true,
    fetchError: 'none',
    hasCachedBars: true,
  });
  assert.equal(v.kind, 'switching');
  assert.equal(v.dimContent, true);
  assert.equal(v.showRetry, false);
});

test('deriveChartView: no bars + resolved + no error -> empty', () => {
  const v = deriveChartView({
    barCount: 0,
    hasResolvedHistory: true,
    isFetching: false,
    fetchError: 'none',
    hasCachedBars: false,
  });
  assert.equal(v.kind, 'empty');
  assert.equal(v.message, 'No data for this range');
  assert.equal(v.showRetry, false);
});

test('deriveChartView: no bars + network error -> error (NOT empty) with retry', () => {
  const v = deriveChartView({
    barCount: 0,
    hasResolvedHistory: true,
    isFetching: false,
    fetchError: 'network',
    hasCachedBars: false,
  });
  assert.equal(v.kind, 'error');
  assert.equal(v.showRetry, true);
  assert.match(v.message || '', /Couldn't load data.*network/i);
});

test('deriveChartView: no bars + http error -> error with server error reason', () => {
  const v = deriveChartView({
    barCount: 0,
    hasResolvedHistory: true,
    isFetching: false,
    fetchError: 'http',
    hasCachedBars: false,
  });
  assert.equal(v.kind, 'error');
  assert.equal(v.showRetry, true);
  assert.match(v.message || '', /server error/i);
});

test('deriveChartView: no bars + timeout error -> error with timed out reason', () => {
  const v = deriveChartView({
    barCount: 0,
    hasResolvedHistory: true,
    isFetching: false,
    fetchError: 'timeout',
    hasCachedBars: false,
  });
  assert.equal(v.kind, 'error');
  assert.equal(v.showRetry, true);
  assert.match(v.message || '', /timed out/i);
});

test('deriveChartView: bars + error -> stale (dimmed, Stale tag, Retry)', () => {
  const v = deriveChartView({
    barCount: 120,
    hasResolvedHistory: true,
    isFetching: false,
    fetchError: 'http',
    hasCachedBars: true,
  });
  assert.equal(v.kind, 'stale');
  assert.equal(v.dimContent, true);
  assert.equal(v.showStaleTag, true);
  assert.equal(v.showRetry, true);
});

test('deriveChartView: bars + no error -> ready', () => {
  const v = deriveChartView({
    barCount: 120,
    hasResolvedHistory: true,
    isFetching: false,
    fetchError: 'none',
    hasCachedBars: true,
  });
  assert.equal(v.kind, 'ready');
  assert.equal(v.dimContent, false);
  assert.equal(v.showRetry, false);
  assert.equal(v.showStaleTag, false);
});

test('deriveChartView: bars + no error + dataQuality stale -> ready with showStaleTag', () => {
  const v = deriveChartView({
    barCount: 120,
    hasResolvedHistory: true,
    isFetching: false,
    fetchError: 'none',
    hasCachedBars: true,
    dataQuality: 'stale',
  });
  assert.equal(v.kind, 'ready');
  assert.equal(v.showStaleTag, true);
});

test('ChartWidget.tsx imports and calls deriveChartView', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ChartWidget.tsx'),
    'utf8'
  );
  assert.match(src, /import\s*\{[^}]*\bderiveChartView\b[^}]*\}\s*from\s*'\.\.\/utils\/chartView'/);
  assert.match(src, /\bderiveChartView\s*\(/);
});

test('getChartVisualFlags: loading enables skeleton only; switching enables progress line + dim', () => {
  assert.deepEqual(getChartVisualFlags('loading'), {
    showLoadingSkeleton: true,
    showProgressLine: false,
    dimContent: false,
    showRetry: false,
    showStaleTag: false,
  });
  assert.deepEqual(getChartVisualFlags('switching'), {
    showLoadingSkeleton: false,
    showProgressLine: true,
    dimContent: true,
    showRetry: false,
    showStaleTag: false,
  });
});

test('getChartVisualFlags: ready enables zero overlays unless dataQuality is stale', () => {
  assert.deepEqual(getChartVisualFlags('ready'), {
    showLoadingSkeleton: false,
    showProgressLine: false,
    dimContent: false,
    showRetry: false,
    showStaleTag: false,
  });
  assert.equal(getChartVisualFlags('ready', 'stale').showStaleTag, true);
});
