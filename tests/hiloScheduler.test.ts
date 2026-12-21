import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HiloScheduler, runHiloNightlyRefresh } from '../src/server/hiloScheduler';
import {
  HILO_FILTER_RULE_VERSION,
  loadHiloHistory,
  loadHiloLatest,
  saveHiloLatest,
  upsertHiloHistoryRecords,
  type HiloDailyRecord,
  type HiloLatestSnapshot,
} from '../src/server/hiloStorage';

function makeTempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-sched-test-'));
  return {
    dir,
    historyPath: path.join(dir, 'hilo_history.json'),
    latestPath: path.join(dir, 'hilo_latest.json'),
    lockPath: path.join(dir, '.hilo_build.lock'),
  };
}

function makeRecord(date: string, overrides: Partial<HiloDailyRecord> = {}): HiloDailyRecord {
  return {
    date,
    filterRuleVersion: HILO_FILTER_RULE_VERSION,
    provenance: 'prospective',
    eligibleCount: 5147,
    validBarCount: 100,
    sufficientHistoryCount: 100,
    evaluatedCount: 100,
    coverage: 1,
    isComplete: true,
    maturity: 1,
    isMature: true,
    intraday: { newHighs: 5, newLows: 2, netNewHighs: 3, highLowRatio: 2.5 },
    closing: { newHighs: 4, newLows: 1, netNewHighs: 3, highLowRatio: 4 },
    approachingHighCount: 1,
    approachingLowCount: 1,
    intradayHighSymbols: [],
    intradayLowSymbols: [],
    closingHighSymbols: [],
    closingLowSymbols: [],
    evaluatedSymbols: [],
    ...overrides,
  };
}

function makeLatest(asOfDate: string): HiloLatestSnapshot {
  return {
    schemaVersion: 1,
    runId: 'hilo-existing',
    filterRuleVersion: HILO_FILTER_RULE_VERSION,
    generatedAt: '2026-12-16T22:00:00Z',
    asOfDate,
    feed: 'sip',
    adjustment: 'split',
    eligibleUniverseCount: 5147,
    sufficientHistoryCount: 100,
    evaluatedCount: 100,
    skippedCount: 0,
    coverage: 1,
    isComplete: true,
    intraday: { newHighs: 5, newLows: 2, netNewHighs: 3, highLowRatio: 2.5 },
    closing: { newHighs: 4, newLows: 1, netNewHighs: 3, highLowRatio: 4 },
    approachingHighCount: 1,
    approachingLowCount: 1,
    rows: [],
  };
}

const mockConfig = {
  apiKey: 'test-key',
  apiSecret: 'test-secret',
  dataUrl: 'https://data.alpaca.markets',
};

test('HiloScheduler.start() starts only once on repeated calls', () => {
  const scheduler = new HiloScheduler(60_000);
  let recoverCalls = 0;
  (scheduler as any).recoverMissedDates = async () => {
    recoverCalls++;
    return { recoveredDates: [], skipped: false };
  };

  scheduler.start();
  scheduler.start();
  scheduler.start();

  assert.equal(recoverCalls, 1);
  assert.equal(scheduler.getStatus().started, true);

  scheduler.stop();
  assert.equal(scheduler.getStatus().started, false);
});

test('recoverMissedDates recovers only 12/17 and 12/18, skips weekends/holidays, and preserves existing prospective record', async () => {
  const { historyPath, latestPath, lockPath } = makeTempPaths();
  upsertHiloHistoryRecords([makeRecord('2026-12-16', { provenance: 'prospective', eligibleCount: 5147 })], historyPath);
  saveHiloLatest(makeLatest('2026-12-16'), latestPath);

  const scheduler = new HiloScheduler(60_000);
  let barsRequestStart: string | null = null;
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/v2/calendar')) {
      return new Response(
        JSON.stringify([
          { date: '2026-12-16', open: '09:30', close: '16:00' },
          { date: '2026-12-17', open: '09:30', close: '16:00' },
          { date: '2026-12-18', open: '09:30', close: '16:00' },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('bars')) {
      const parsed = new URL(url);
      barsRequestStart = parsed.searchParams.get('start');
      return new Response(JSON.stringify({ bars: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'unexpected fetch' }), { status: 500 });
  };

  const result = await scheduler.recoverMissedDates({
    historyPath,
    latestPath,
    lockPath,
    symbols: ['AAPL'],
    config: mockConfig,
    fetchImpl: fetchMock,
    now: new Date('2026-12-21T02:00:00Z'),
  });

  assert.deepEqual(result.recoveredDates, ['2026-12-17', '2026-12-18']);
  assert.equal(result.skipped, false);
  assert.ok(barsRequestStart && barsRequestStart.startsWith('2025-11-'), `Expected ~2025-11 lookback, got ${barsRequestStart}`);

  const after = loadHiloHistory(historyPath);
  const rec16 = after.records.find((r) => r.date === '2026-12-16');
  assert.ok(rec16);
  assert.equal(rec16.provenance, 'prospective');
  assert.equal(rec16.eligibleCount, 5147);
  assert.equal(rec16.isComplete, true);
});

test('recoverMissedDates does not refresh or fetch bars when already in sync', async () => {
  const { historyPath, latestPath, lockPath } = makeTempPaths();
  upsertHiloHistoryRecords([makeRecord('2026-12-18')], historyPath);
  saveHiloLatest(makeLatest('2026-12-18'), latestPath);

  const scheduler = new HiloScheduler(60_000);
  let barsCalled = false;
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/v2/calendar')) {
      return new Response(
        JSON.stringify([{ date: '2026-12-18', open: '09:30', close: '16:00' }]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    barsCalled = true;
    return new Response(JSON.stringify({}), { status: 500 });
  };

  const result = await scheduler.recoverMissedDates({
    historyPath,
    latestPath,
    lockPath,
    symbols: ['AAPL'],
    config: mockConfig,
    fetchImpl: fetchMock,
    now: new Date('2026-12-21T02:00:00Z'),
  });

  assert.deepEqual(result.recoveredDates, []);
  assert.equal(barsCalled, false);
  assert.equal(loadHiloLatest(latestPath)?.asOfDate, '2026-12-18');
});

test('recoverMissedDates ignores and warns about gaps before latest complete record', async () => {
  const { historyPath, latestPath, lockPath } = makeTempPaths();
  upsertHiloHistoryRecords([makeRecord('2026-12-18')], historyPath);
  saveHiloLatest(makeLatest('2026-12-18'), latestPath);

  const scheduler = new HiloScheduler(60_000);
  let barsCalled = false;
  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: any[]) => {
    warnings.push(args.join(' '));
  };

  try {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/v2/calendar')) {
        return new Response(
          JSON.stringify([
            { date: '2026-12-17', open: '09:30', close: '16:00' },
            { date: '2026-12-18', open: '09:30', close: '16:00' },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      barsCalled = true;
      return new Response(JSON.stringify({}), { status: 500 });
    };

    const result = await scheduler.recoverMissedDates({
      historyPath,
      latestPath,
      lockPath,
      symbols: ['AAPL'],
      config: mockConfig,
      fetchImpl: fetchMock,
      now: new Date('2026-12-21T02:00:00Z'),
    });

    assert.deepEqual(result.recoveredDates, []);
    assert.equal(barsCalled, false);
    assert.ok(warnings.some((w) => w.includes('2026-12-17')));
  } finally {
    console.warn = origWarn;
  }
});

test('checkAndRefresh does not run during the open session', async () => {
  const { historyPath } = makeTempPaths();
  upsertHiloHistoryRecords([makeRecord('2026-12-16')], historyPath);

  const scheduler = new HiloScheduler(60_000);
  let barsCalled = false;
  const fetchMock: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('/v2/calendar')) {
      return new Response(
        JSON.stringify([{ date: '2026-12-18', open: '09:30', close: '16:00' }]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    barsCalled = true;
    return new Response(JSON.stringify({}), { status: 500 });
  };

  await scheduler.checkAndRefresh({
    historyPath,
    config: mockConfig,
    fetchImpl: fetchMock,
    now: new Date('2026-12-18T20:00:00Z'),
  });

  assert.equal(barsCalled, false);
  assert.equal(scheduler.getStatus().lastAttemptAt, null);
});

test('recoverMissedDates reports failure in getStatus and leaves existing files untouched when calendar fetch fails', async () => {
  const { historyPath, latestPath, lockPath } = makeTempPaths();
  upsertHiloHistoryRecords([makeRecord('2026-12-16', { provenance: 'prospective', eligibleCount: 5147 })], historyPath);
  saveHiloLatest(makeLatest('2026-12-16'), latestPath);

  const scheduler = new HiloScheduler(60_000);
  const fetchMock: typeof fetch = async () =>
    new Response(JSON.stringify({ message: 'calendar down' }), {
      status: 503,
      headers: { 'content-type': 'application/json' },
    });

  const result = await scheduler.recoverMissedDates({
    historyPath,
    latestPath,
    lockPath,
    symbols: ['AAPL'],
    config: mockConfig,
    fetchImpl: fetchMock,
    now: new Date('2026-12-21T02:00:00Z'),
  });

  assert.deepEqual(result.recoveredDates, []);
  const status = scheduler.getStatus();
  assert.ok(status.lastAttemptAt);
  assert.equal(status.lastSuccessAt, null);
  assert.ok(status.lastError);

  const after = loadHiloHistory(historyPath);
  assert.equal(after.records.length, 1);
  assert.equal(after.records[0].provenance, 'prospective');
  assert.equal(after.records[0].eligibleCount, 5147);
  assert.equal(loadHiloLatest(latestPath)?.asOfDate, '2026-12-16');
});

test('runHiloNightlyRefresh leaves hilo_latest.json unwritten when asOfDate mismatches expectedAsOfDate', async () => {
  const { historyPath, latestPath, lockPath } = makeTempPaths();
  upsertHiloHistoryRecords([makeRecord('2026-12-18')], historyPath);
  saveHiloLatest(makeLatest('2026-12-16'), latestPath);

  const res = await runHiloNightlyRefresh({
    historyPath,
    latestPath,
    lockPath,
    expectedAsOfDate: '2026-12-18',
    skipHistoryWrite: true,
    config: mockConfig,
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: 'network unavailable' }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      }),
  });

  assert.equal(res.success, false);
  // Existing latest snapshot and history record remain untouched
  assert.equal(loadHiloLatest(latestPath)?.asOfDate, '2026-12-16');
  assert.equal(loadHiloHistory(historyPath).records[0].date, '2026-12-18');
});
