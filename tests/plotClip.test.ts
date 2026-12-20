import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getPlotClipRect } from '../src/utils/plotClip.ts';

describe('getPlotClipRect', () => {
  it('applies default 8px horizontal slack on both sides', () => {
    assert.deepEqual(
      getPlotClipRect({ plotLeft: 60, plotWidth: 800, top: 10, height: 200 }),
      { x: 52, y: 10, width: 816, height: 200 },
    );
  });

  it('supports custom slackX', () => {
    assert.deepEqual(
      getPlotClipRect({ plotLeft: 40, plotWidth: 500, top: 5, height: 100, slackX: 4 }),
      { x: 36, y: 5, width: 508, height: 100 },
    );
  });

  it('clamps negative slackX, plotWidth, and height safely', () => {
    assert.deepEqual(
      getPlotClipRect({ plotLeft: 20, plotWidth: -10, top: 0, height: -5, slackX: -3 }),
      { x: 20, y: 0, width: 0, height: 0 },
    );
  });
});
