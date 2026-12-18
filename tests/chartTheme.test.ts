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

  it('DIAGNOSTIC_THEME has unique hexes and no token equals any CURRENT value', async () => {
    const { DIAGNOSTIC_THEME } = await import('../src/components/chart/chartTheme.ts');
    const currentVals = new Set<string>();
    const diagVals: string[] = [];
    const collect = (obj: Record<string, unknown>, out: string[]) => {
      for (const v of Object.values(obj)) {
        if (typeof v === 'string') out.push(v.toLowerCase());
        else if (v && typeof v === 'object') collect(v as Record<string, unknown>, out);
      }
    };
    const cList: string[] = [];
    collect(CHART_THEME as unknown as Record<string, unknown>, cList);
    cList.forEach((v) => currentVals.add(v));
    collect(DIAGNOSTIC_THEME as unknown as Record<string, unknown>, diagVals);

    assert.equal(new Set(diagVals).size, diagVals.length);
    for (const v of diagVals) {
      assert.equal(currentVals.has(v), false, `DIAGNOSTIC token ${v} collides with CURRENT`);
    }
  });
