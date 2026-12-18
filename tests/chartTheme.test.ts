import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CHART_THEME, withAlpha } from '../src/components/chart/chartTheme.ts';

describe('chartTheme', () => {
  it('withAlpha converts 6-digit hex to rgba', () => {
    assert.equal(withAlpha('#ff4444', 0.15), 'rgba(255, 68, 68, 0.15)');
  });

  it('withAlpha converts 3-digit hex to rgba', () => {
    assert.equal(withAlpha('#f0a', 0.5), 'rgba(255, 0, 170, 0.5)');
  });

  it('assigns #9b59b6 to series.rsi and #e879f9 to pattern.neutral', () => {
    assert.equal(CHART_THEME.series.rsi, '#9b59b6');
    assert.equal(CHART_THEME.pattern.neutral, '#e879f9');
  });
});
