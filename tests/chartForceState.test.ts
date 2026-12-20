import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FORCE_CHART_STATES,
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
