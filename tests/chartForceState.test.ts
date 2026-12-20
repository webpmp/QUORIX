import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FORCE_CHART_STATES,
  resolveChartStatus,
  resolveForcedBarCount,
  resolveForcedChartState,
} from '../src/utils/chartForceState';

test('chartForceState: ignores ?forceState in production builds (isDevOrTest=false)', () => {
  for (const state of FORCE_CHART_STATES) {
    assert.equal(resolveForcedChartState(`?forceState=${state}`, false), null);
  }
});

test('chartForceState: parses all 7 valid states in dev/test builds (isDevOrTest=true)', () => {
  for (const state of FORCE_CHART_STATES) {
    assert.equal(resolveForcedChartState(`?forceState=${state}`, true), state);
  }
});

test('chartForceState: returns null for missing or unknown forceState values', () => {
  assert.equal(resolveForcedChartState('', true), null);
  assert.equal(resolveForcedChartState('?foo=bar', true), null);
  assert.equal(resolveForcedChartState('?forceState=nonexistent', true), null);
});

test('resolveChartStatus: unset or production mode takes the live loaded path unchanged', () => {
  const prodForced = resolveForcedChartState('?forceState=empty', false);
  assert.equal(prodForced, null);
  assert.deepEqual(
    resolveChartStatus({
      forcedState: prodForced,
      rawBarCount: 120,
      hasResolvedHistory: true,
      isFetching: false,
    }),
    { barSliceCount: 'all', hasResolvedHistoryAttempt: true, isHistoryFetching: false }
  );
});

test('resolveChartStatus: loading-initial forces no bars and fetching=true', () => {
  assert.deepEqual(
    resolveChartStatus({
      forcedState: 'loading-initial',
      rawBarCount: 120,
      hasResolvedHistory: true,
      isFetching: false,
    }),
    { barSliceCount: 'none', hasResolvedHistoryAttempt: false, isHistoryFetching: true }
  );
});

test('resolveChartStatus: error-stale keeps cached bars with fetching=false', () => {
  assert.deepEqual(
    resolveChartStatus({
      forcedState: 'error-stale',
      rawBarCount: 120,
      hasResolvedHistory: true,
      isFetching: true,
    }),
    { barSliceCount: 'all', hasResolvedHistoryAttempt: true, isHistoryFetching: false }
  );
});

test('resolveChartStatus: all-studies-insufficient slices to 3 bars', () => {
  assert.deepEqual(
    resolveChartStatus({
      forcedState: 'all-studies-insufficient',
      rawBarCount: 120,
      hasResolvedHistory: true,
      isFetching: false,
    }),
    { barSliceCount: 3, hasResolvedHistoryAttempt: true, isHistoryFetching: false }
  );
});

test('ChartWidget.tsx imports and calls resolveChartStatus', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ChartWidget.tsx'),
    'utf8'
  );
  assert.match(src, /import\s*\{[^}]*\bresolveChartStatus\b[^}]*\}\s*from\s*'\.\.\/utils\/chartForceState'/);
  assert.match(src, /\bresolveChartStatus\s*\(/);
});

test('resolveForcedBarCount: ignored in production and parses positive integers in dev/test', () => {
  assert.equal(resolveForcedBarCount('?bars=5', false), null);
  assert.equal(resolveForcedBarCount('?bars=5', true), 5);
  assert.equal(resolveForcedBarCount('?bars=8', true), 8);
  assert.equal(resolveForcedBarCount('?bars=0', true), null);
  assert.equal(resolveForcedBarCount('', true), null);
});

test('resolveChartStatus: respects forcedBarCount for all-studies-insufficient', () => {
  assert.deepEqual(
    resolveChartStatus({
      forcedState: 'all-studies-insufficient',
      rawBarCount: 120,
      hasResolvedHistory: true,
      isFetching: false,
      forcedBarCount: 5,
    }),
    { barSliceCount: 5, hasResolvedHistoryAttempt: true, isHistoryFetching: false }
  );
});
