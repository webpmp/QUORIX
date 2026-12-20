import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeTimeAxisTicks } from '../src/utils/xAxisTicks.ts';

function makeDailyBars(startIso: string, countDays: number) {
  const startMs = Date.parse(`${startIso}T14:30:00Z`);
  const bars: Array<{ timestamp: number; date: string }> = [];
  for (let i = 0; i < countDays; i += 1) {
    const d = new Date(startMs + i * 86400000);
    const day = d.getUTCDay();
    if (day === 0 || day === 6) continue;
    bars.push({
      timestamp: Math.floor(d.getTime() / 1000),
      date: d.toISOString().slice(0, 10),
    });
  }
  return bars;
}

describe('computeTimeAxisTicks', () => {
  it('6M daily bars -> month starts Jul..Dec', () => {
    const bars = makeDailyBars('2026-07-01', 171); // through 2026-12-18
    const ticks = computeTimeAxisTicks({
      bars,
      interval: '6M',
      plotWidthPx: 900,
      minLabelGapPx: 60,
    });
    assert.deepEqual(
      ticks.map((t) => t.label),
      ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    );
  });

  it('3M daily bars -> Oct, Nov, Dec', () => {
    const bars = makeDailyBars('2026-09-18', 92); // through 2026-12-18
    const ticks = computeTimeAxisTicks({
      bars,
      interval: '3M',
      plotWidthPx: 900,
      minLabelGapPx: 60,
    });
    assert.deepEqual(
      ticks.map((t) => t.label),
      ['Oct', 'Nov', 'Dec'],
    );
  });

  it('1M daily bars -> Mondays Nov 23, Nov 30, Dec 7, Dec 14', () => {
    const bars = makeDailyBars('2026-11-19', 30); // through 2026-12-18
    const ticks = computeTimeAxisTicks({
      bars,
      interval: '1M',
      plotWidthPx: 900,
      minLabelGapPx: 60,
    });
    assert.deepEqual(
      ticks.map((t) => t.label),
      ['Nov 23', 'Nov 30', 'Dec 7', 'Dec 14'],
    );
  });

  it('1W intraday bars -> one label per session start', () => {
    const sessionDates = [
      '2026-12-11',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
    ];
    const bars: Array<{ timestamp: number; date: string }> = [];
    for (const d of sessionDates) {
      for (const hm of ['14:30', '16:00', '18:00', '20:00']) {
        bars.push({
          timestamp: Math.floor(Date.parse(`${d}T${hm}:00Z`) / 1000),
          date: `${d} ${hm}`,
        });
      }
    }
    const ticks = computeTimeAxisTicks({
      bars,
      interval: '1W',
      plotWidthPx: 900,
      minLabelGapPx: 60,
    });
    assert.deepEqual(
      ticks.map((t) => t.label),
      ['Fri 12/11', 'Mon 12/14', 'Tue 12/15', 'Wed 12/16', 'Thu 12/17', 'Fri 12/18'],
    );
  });

  it('falls back to computeAdaptiveLabelStep when timestamps are missing', () => {
    const bars = [{ date: 'A' }, { date: 'B' }, { date: 'C' }, { date: 'D' }];
    const ticks = computeTimeAxisTicks({
      bars,
      interval: '6M',
      plotWidthPx: 400,
      minLabelGapPx: 80,
    });
    assert.ok(ticks.length >= 1);
    assert.equal(ticks[0].label, 'A');
  });
});
