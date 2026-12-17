import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildHiloHistorySeries } from '../src/server/hiloHistoryService';
import type { HiloBreadthHistoryFile, HiloDailyRecord } from '../src/server/hiloStorage';

function makeRecord(
  date: string,
  net: number,
  overrides: Partial<HiloDailyRecord> = {}
): HiloDailyRecord {
  return {
    date,
    filterRuleVersion: '1.4.0',
    provenance: 'backfilled',
    eligibleCount: 5000,
    validBarCount: 4800,
    sufficientHistoryCount: 4800,
    evaluatedCount: 4800,
    coverage: 1,
    isComplete: true,
    maturity: 0.96,
    isMature: true,
    intraday: { newHighs: Math.max(0, net), newLows: Math.max(0, -net), netNewHighs: net, highLowRatio: net < 0 ? 0 : null },
    closing: { newHighs: Math.max(0, net), newLows: Math.max(0, -net), netNewHighs: net, highLowRatio: net < 0 ? 0 : null },
    approachingHighCount: 0,
    approachingLowCount: 0,
    intradayHighSymbols: [],
    intradayLowSymbols: [],
    closingHighSymbols: [],
    closingLowSymbols: [],
    evaluatedSymbols: [],
    ...overrides,
  };
}

function makeHistory(records: HiloDailyRecord[]): HiloBreadthHistoryFile {
  return {
    schemaVersion: 1,
    filterRuleVersion: '1.4.0',
    updatedAt: '2026-12-16T00:00:00Z',
    survivorshipNote: 'test',
    records,
  };
}

describe('HILO Stage 4: Historical trends & moving averages', () => {
  it('handles empty history', () => {
    const res = buildHiloHistorySeries(makeHistory([]), null, '1M');
    assert.equal(res.series.length, 0);
    assert.equal(res.filterRuleVersion, null);
  });

  it('rejects mixed filter rule versions', () => {
    const h = makeHistory([
      makeRecord('2026-12-15', 10, { filterRuleVersion: '1.3.0' }),
      makeRecord('2026-12-16', 20, { filterRuleVersion: '1.4.0' }),
    ]);
    assert.throws(() => buildHiloHistorySeries(h, null, '1M'), /Mixed filter rule versions/);
  });

  it('computes 20, 50, and 200-session MAs across full history before slicing to 1M', () => {
    const records: HiloDailyRecord[] = [];
    const start = new Date('2025-01-02T00:00:00Z').getTime();
    for (let i = 0; i < 220; i++) {
      const d = new Date(start + i * 24 * 3600 * 1000).toISOString().slice(0, 10);
      records.push(makeRecord(d, i + 1));
    }
    const res = buildHiloHistorySeries(makeHistory(records), null, '1M');
    assert.equal(res.series.length, 21);
    const last = res.series[res.series.length - 1];
    // Last 20 values: 201..220 -> mean = 210.5
    assert.equal(last.intradayMa20, 210.5);
    // Last 50 values: 171..220 -> mean = 195.5
    assert.equal(last.intradayMa50, 195.5);
    // Last 200 values: 21..220 -> mean = 120.5
    assert.equal(last.intradayMa200, 120.5);
  });

  it('propagates nulls for missing calendar dates, incomplete sessions, and immature sessions', () => {
    const records: HiloDailyRecord[] = [];
    const cal: string[] = [];
    const start = new Date('2026-01-02T00:00:00Z').getTime();
    for (let i = 0; i < 25; i++) {
      const d = new Date(start + i * 24 * 3600 * 1000).toISOString().slice(0, 10);
      cal.push(d);
      if (i === 10) continue; // Missing trading session
      if (i === 12) {
        records.push(makeRecord(d, 10, { isComplete: false })); // Incomplete
        continue;
      }
      if (i === 14) {
        records.push(makeRecord(d, 10, { isMature: false })); // Immature
        continue;
      }
      records.push(makeRecord(d, 10));
    }
    const res = buildHiloHistorySeries(makeHistory(records), cal, '1M');
    assert.equal(res.missingSessions, 1);
    assert.equal(res.incompleteOrImmatureSessions, 2);
    const missingRow = res.series.find((p) => p.date === cal[10]);
    assert.equal(missingRow?.isMissing, true);
    assert.equal(missingRow?.intradayNetNewHighs, null);
    // Because i=10, 12, 14 are invalid within the last 20 sessions, MA20 at i=24 must be null
    assert.equal(res.series[res.series.length - 1].intradayMa20, null);
  });

  it('handles insufficient history (< 20 sessions) and enforces chronological ordering', () => {
    // Out-of-order input records
    const records = [
      makeRecord('2026-12-16', 30),
      makeRecord('2026-12-14', 10),
      makeRecord('2026-12-15', 20),
    ];
    const res = buildHiloHistorySeries(makeHistory(records), null, '1M');
    assert.deepEqual(
      res.series.map((p) => p.date),
      ['2026-12-14', '2026-12-15', '2026-12-16']
    );
    assert.equal(res.series[2].intradayMa20, null);
    assert.equal(res.series[2].intradayMa50, null);
    assert.equal(res.series[2].intradayMa200, null);
  });
});
