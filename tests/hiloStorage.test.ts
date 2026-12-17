import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  HILO_FILTER_RULE_VERSION,
  loadBackfillCheckpoint,
  loadHiloHistory,
  loadHiloLatest,
  saveHiloLatest,
  toHiloDailyRecord,
  toHiloLatestSnapshot,
  upsertHiloHistoryRecords,
  type HiloDailyRecord,
  type HiloLatestSnapshot,
} from '../src/server/hiloStorage';
import { runHiloBackfill, isSessionEligibleForRefresh, HiloScheduler } from '../src/server/hiloScheduler';
import { calculateHiloSnapshot } from '../src/server/hiloService';
import { HiloBuildLock } from '../src/server/hiloStorage';
import type { AlpacaBar } from '../src/server/alpacaService';

function makeBars(count: number, base = 100): AlpacaBar[] {
  const bars: AlpacaBar[] = [];
  const start = new Date('2024-01-02T05:00:00Z').getTime();
  for (let i = 0; i < count; i++) {
    bars.push({
      t: new Date(start + i * 24 * 3600 * 1000).toISOString(),
      o: base,
      h: base + 2 + (i === count - 1 ? 10 : 0),
      l: base - 2,
      c: base + (i === count - 1 ? 10 : 0),
      v: 100000,
    });
  }
  return bars;
}

describe('HILO Stage 2: Persistence & Interrupt/Resume', () => {
  it('protects complete records from being overwritten by incomplete records', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-store-'));
    const latestPath = path.join(tmpDir, 'latest.json');
    const historyPath = path.join(tmpDir, 'history.json');

    const completeSnap: HiloLatestSnapshot = {
      schemaVersion: 1,
      filterRuleVersion: HILO_FILTER_RULE_VERSION,
      generatedAt: '2026-12-16T21:00:00Z',
      asOfDate: '2026-12-16',
      feed: 'sip',
      adjustment: 'split',
      eligibleUniverseCount: 100,
      sufficientHistoryCount: 100,
      evaluatedCount: 98,
      skippedCount: 2,
      coverage: 0.98,
      isComplete: true,
      intraday: { newHighs: 5, newLows: 2, netNewHighs: 3, highLowRatio: 2.5 },
      closing: { newHighs: 4, newLows: 1, netNewHighs: 3, highLowRatio: 4 },
      approachingHighCount: 3,
      approachingLowCount: 1,
      rows: [],
    };
    saveHiloLatest(completeSnap, latestPath);
    saveHiloLatest({ ...completeSnap, evaluatedCount: 10, coverage: 0.1, isComplete: false }, latestPath);
    assert.equal(loadHiloLatest(latestPath)?.evaluatedCount, 98);

    const completeRec: HiloDailyRecord = {
      date: '2026-12-16',
      filterRuleVersion: HILO_FILTER_RULE_VERSION,
      provenance: 'prospective',
      eligibleCount: 100,
      validBarCount: 98,
      sufficientHistoryCount: 100,
      evaluatedCount: 98,
      coverage: 0.98,
      isComplete: true,
      maturity: 0.98,
      isMature: true,
      intraday: { newHighs: 5, newLows: 2, netNewHighs: 3, highLowRatio: 2.5 },
      closing: { newHighs: 4, newLows: 1, netNewHighs: 3, highLowRatio: 4 },
      approachingHighCount: 3,
      approachingLowCount: 1,
      intradayHighSymbols: ['AAPL'],
      intradayLowSymbols: [],
      closingHighSymbols: ['AAPL'],
      closingLowSymbols: [],
      evaluatedSymbols: ['AAPL'],
    };
    upsertHiloHistoryRecords([completeRec], historyPath);
    upsertHiloHistoryRecords([{ ...completeRec, evaluatedCount: 5, isComplete: false }], historyPath);
    assert.equal(loadHiloHistory(historyPath).records[0].evaluatedCount, 98);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('interrupts after 1 batch, persists checkpoint, and resumes to match a clean run', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-resume-'));
    const cleanHist = path.join(tmpDir, 'clean.json');
    const cleanCkpt = path.join(tmpDir, 'clean-ckpt.json');
    const resHist = path.join(tmpDir, 'resumed.json');
    const resCkpt = path.join(tmpDir, 'resumed-ckpt.json');

    const symbols = ['AAPL', 'MSFT', 'NVDA', 'TSLA'];
    const mockFetch = (async (url: string) => {
      const u = new URL(String(url));
      const syms = (u.searchParams.get('symbols') || '').split(',');
      const bars: Record<string, AlpacaBar[]> = {};
      for (const s of syms) {
        bars[s] = makeBars(260, 100);
      }
      return new Response(JSON.stringify({ bars, next_page_token: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const cfg = { apiKey: 'k', apiSecret: 's', dataUrl: 'https://data.alpaca.markets/v2' };

    // Clean run
    const clean = await runHiloBackfill({
      symbols,
      batchSize: 2,
      maxTargetDates: 5,
      historyPath: cleanHist,
      checkpointPath: cleanCkpt,
      config: cfg,
      fetchImpl: mockFetch,
    });
    assert.equal(clean.success, true);
    assert.equal(clean.interrupted, false);
    assert.equal(clean.completedBatches, 2);

    // Interrupted run (stop after 1 batch)
    const part1 = await runHiloBackfill({
      symbols,
      batchSize: 2,
      maxTargetDates: 5,
      stopAfterBatches: 1,
      historyPath: resHist,
      checkpointPath: resCkpt,
      config: cfg,
      fetchImpl: mockFetch,
    });
    assert.equal(part1.interrupted, true);
    assert.equal(part1.completedBatches, 1);
    assert.deepEqual(loadBackfillCheckpoint(resCkpt)?.completedBatches, [0]);

    // Resume
    const part2 = await runHiloBackfill({
      symbols,
      batchSize: 2,
      maxTargetDates: 5,
      historyPath: resHist,
      checkpointPath: resCkpt,
      config: cfg,
      fetchImpl: mockFetch,
    });
    assert.equal(part2.interrupted, false);
    assert.equal(part2.completedBatches, 2);
    assert.equal(loadBackfillCheckpoint(resCkpt), null);

    const hClean = loadHiloHistory(cleanHist);
    const hResumed = loadHiloHistory(resHist);
    assert.equal(hResumed.records.length, hClean.records.length);
    assert.equal(hResumed.records[0].evaluatedCount, hClean.records[0].evaluatedCount);
    assert.equal(hResumed.records[0].provenance, 'backfilled');

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('handles market calendar holidays, regular closes, and early closes', () => {
    assert.equal(isSessionEligibleForRefresh(undefined, 17 * 60), false); // Holiday
    assert.equal(isSessionEligibleForRefresh({ date: '2026-12-16', open: '09:30', close: '16:00' }, 16 * 60 + 15), false); // Too early
    assert.equal(isSessionEligibleForRefresh({ date: '2026-12-16', open: '09:30', close: '16:00' }, 16 * 60 + 30), true); // Regular close + 30m
    assert.equal(isSessionEligibleForRefresh({ date: '2026-11-27', open: '09:30', close: '13:00' }, 13 * 60 + 30), true); // Early close + 30m
  });

  it('detects missed trading dates and incomplete records on startup recovery', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-recover-'));
    const historyPath = path.join(tmpDir, 'history.json');
    const rec: HiloDailyRecord = {
      date: '2026-12-14',
      filterRuleVersion: HILO_FILTER_RULE_VERSION,
      provenance: 'backfilled',
      eligibleCount: 100,
      validBarCount: 100,
      sufficientHistoryCount: 100,
      evaluatedCount: 100,
      coverage: 1,
      isComplete: true,
      maturity: 1,
      isMature: true,
      intraday: { newHighs: 1, newLows: 0, netNewHighs: 1, highLowRatio: null },
      closing: { newHighs: 1, newLows: 0, netNewHighs: 1, highLowRatio: null },
      approachingHighCount: 0,
      approachingLowCount: 0,
      intradayHighSymbols: [],
      intradayLowSymbols: [],
      closingHighSymbols: [],
      closingLowSymbols: [],
      evaluatedSymbols: ['AAPL'],
    };
    upsertHiloHistoryRecords([
      rec,
      { ...rec, date: '2026-12-15', isComplete: false, coverage: 0.5 },
    ], historyPath);

    const mockFetch = (async (url: string) => {
      if (String(url).includes('/v2/calendar')) {
        return new Response(
          JSON.stringify([
            { date: '2026-12-14', open: '09:30', close: '16:00' },
            { date: '2026-12-15', open: '09:30', close: '16:00' },
            { date: '2026-12-16', open: '09:30', close: '16:00' },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ bars: {}, next_page_token: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const scheduler = new HiloScheduler();
    const res = await scheduler.recoverMissedDates({
      historyPath,
      config: { apiKey: 'k', apiSecret: 's', dataUrl: 'https://data.alpaca.markets/v2' },
      fetchImpl: mockFetch,
      now: new Date('2026-12-16T22:00:00Z'), // 17:00 ET
    });
    assert.deepEqual(res.recoveredDates, ['2026-12-15', '2026-12-16']);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('prevents overlapping concurrent backfill/scheduler operations via HiloBuildLock', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-lock-'));
    const lockPath = path.join(tmpDir, '.lock');
    const lock1 = new HiloBuildLock(lockPath);
    const lock2 = new HiloBuildLock(lockPath);
    assert.equal(lock1.acquire(), true);
    assert.equal(lock2.acquire(), false);
    lock1.release();
    assert.equal(lock2.acquire(), true);
    lock2.release();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('keeps summary counts, stock lists, and historical record identical for the same collection run', () => {
    const calcResult = {
      asOfDate: '2026-12-16',
      feed: 'sip' as const,
      adjustment: 'split' as const,
      eligibleUniverseCount: 3,
      sufficientHistoryCount: 3,
      evaluatedCount: 3,
      skippedCount: 0,
      insufficientHistoryCount: 0,
      missingOrInvalidCount: 0,
      coverage: 1,
      isComplete: true,
      intraday: { newHighs: 1, newLows: 1, netNewHighs: 0, highLowRatio: 1 },
      closing: { newHighs: 1, newLows: 0, netNewHighs: 1, highLowRatio: null },
      approachingHighCount: 0,
      approachingLowCount: 0,
      rows: [
        { symbol: 'AAPL', status: 'evaluated' as const, barCount: 252, isNewIntradayHigh: true, isNewIntradayLow: false, isNewClosingHigh: true, isNewClosingLow: false, isApproachingHigh: false, isApproachingLow: false },
        { symbol: 'NVDA', status: 'evaluated' as const, barCount: 252, isNewIntradayHigh: false, isNewIntradayLow: true, isNewClosingHigh: false, isNewClosingLow: false, isApproachingHigh: false, isApproachingLow: false },
        { symbol: 'MSFT', status: 'evaluated' as const, barCount: 252, isNewIntradayHigh: false, isNewIntradayLow: false, isNewClosingHigh: false, isNewClosingLow: false, isApproachingHigh: false, isApproachingLow: false },
      ],
      benchmarkStats: { requestCount: 1, retryCount: 0, rateLimitCount: 0, totalBarsRetrieved: 756, responseBytes: 100, elapsedMs: 10 },
    };
    const runId = 'test-run-123';
    const snap = toHiloLatestSnapshot(calcResult, runId);
    const rec = toHiloDailyRecord(calcResult, runId);
    assert.equal(snap.runId, rec.runId);
    assert.equal(snap.intraday.newHighs, rec.intradayHighSymbols.length);
    assert.equal(snap.intraday.newLows, rec.intradayLowSymbols.length);
    assert.equal(snap.closing.newHighs, rec.closingHighSymbols.length);
    assert.equal(snap.closing.newLows, rec.closingLowSymbols.length);
  });

  it('proves nightly (calculateHiloSnapshot) and backfill (runHiloBackfill) produce identical results for identical inputs including stale bars', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-parity-'));
    const historyPath = path.join(tmpDir, 'history.json');
    const checkpointPath = path.join(tmpDir, 'ckpt.json');

    const symbols = ['AAPL', 'NVDA', 'STALE'];
    const barsBySym: Record<string, AlpacaBar[]> = {
      AAPL: makeBars(260, 100), // New intraday & closing high on last bar
      NVDA: makeBars(260, 100).map((b, i) => (i === 259 ? { ...b, h: 101, l: 80, c: 80 } : b)), // New intraday & closing low
      STALE: makeBars(259, 100), // Missing latest session (ends 1 day earlier)
    };

    const mockFetch = (async (url: string) => {
      const u = new URL(String(url));
      const syms = (u.searchParams.get('symbols') || '').split(',');
      const bars: Record<string, AlpacaBar[]> = {};
      for (const s of syms) {
        if (barsBySym[s]) bars[s] = barsBySym[s];
      }
      return new Response(JSON.stringify({ bars, next_page_token: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const cfg = { apiKey: 'k', apiSecret: 's', dataUrl: 'https://data.alpaca.markets/v2' };

    const nightly = await calculateHiloSnapshot({ symbols, config: cfg, fetchImpl: mockFetch });
    const bf = await runHiloBackfill({
      symbols,
      batchSize: 10,
      maxTargetDates: 10,
      historyPath,
      checkpointPath,
      config: cfg,
      fetchImpl: mockFetch,
    });
    assert.equal(bf.success, true);

    const hist = loadHiloHistory(historyPath);
    const lastRec = hist.records.find((r) => r.date === nightly.asOfDate)!;
    assert.ok(lastRec);
    assert.equal(nightly.evaluatedCount, 2);
    assert.equal(lastRec.evaluatedCount, nightly.evaluatedCount);
    assert.equal(lastRec.intraday.newHighs, nightly.intraday.newHighs);
    assert.equal(lastRec.intraday.newLows, nightly.intraday.newLows);
    assert.equal(lastRec.closing.newHighs, nightly.closing.newHighs);
    assert.equal(lastRec.closing.newLows, nightly.closing.newLows);
    assert.deepEqual(
      lastRec.intradayHighSymbols.sort(),
      nightly.rows.filter((r) => r.isNewIntradayHigh).map((r) => r.symbol).sort()
    );
    assert.deepEqual(
      lastRec.intradayLowSymbols.sort(),
      nightly.rows.filter((r) => r.isNewIntradayLow).map((r) => r.symbol).sort()
    );

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
