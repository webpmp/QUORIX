import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  aggregateHiloSectors,
  buildHiloSectorHistory,
  fetchYahooSectorForSymbol,
  HILO_SECTOR_SCHEMA_VERSION,
  HILO_SECTOR_TTL_MS,
  isSectorEntryFresh,
  loadHiloSectorMap,
  mergeSectorEntry,
  runHiloSectorBatch,
  saveHiloSectorMap,
  type HiloSectorEntry,
} from '../src/server/hiloSectorCache';
import type { HiloDailyRecord } from '../src/server/hiloStorage';

describe('HILO Stage 5: Sector cache & aggregation', () => {
  it('persists atomically and handles schema version mismatch', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-sec-'));
    const cachePath = path.join(tmpDir, 'sectors.json');

    saveHiloSectorMap(
      {
        schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
        taxonomy: 'gics_aligned',
        updatedAt: '2026-12-16T00:00:00Z',
        entries: {
          AAPL: {
            symbol: 'AAPL',
            name: 'Apple Inc.',
            sector: 'TECHNOLOGY',
            source: 'yahoo_search',
            taxonomy: 'gics_aligned',
            classifiedAt: '2026-12-16T00:00:00Z',
            lastVerifiedAt: '2026-12-16T00:00:00Z',
            status: 'classified',
            schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
          },
        },
      },
      cachePath
    );

    const loaded = loadHiloSectorMap(cachePath);
    assert.equal(loaded.entries['AAPL']?.sector, 'TECHNOLOGY');

    fs.writeFileSync(cachePath, JSON.stringify({ schemaVersion: 999, entries: { X: {} } }));
    const reset = loadHiloSectorMap(cachePath);
    assert.equal(Object.keys(reset.entries).length, 0);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('enforces 30-day TTL for classified and unclassified, and always retries error', () => {
    const now = Date.now();
    const fresh: HiloSectorEntry = {
      symbol: 'AAPL',
      name: 'Apple',
      sector: 'TECHNOLOGY',
      source: 'yahoo_search',
      taxonomy: 'gics_aligned',
      classifiedAt: new Date(now).toISOString(),
      lastVerifiedAt: new Date(now - 1000).toISOString(),
      status: 'classified',
      schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
    };
    assert.equal(isSectorEntryFresh(fresh, now), true);
    assert.equal(isSectorEntryFresh({ ...fresh, lastVerifiedAt: new Date(now - HILO_SECTOR_TTL_MS - 1000).toISOString() }, now), false);
    assert.equal(isSectorEntryFresh({ ...fresh, status: 'unclassified', sector: null }, now), true);
    assert.equal(isSectorEntryFresh({ ...fresh, status: 'error', sector: null }, now), false);
  });

  it('preserves previously valid classified sector when a temporary provider error occurs', () => {
    const prev: HiloSectorEntry = {
      symbol: 'AAPL',
      name: 'Apple',
      sector: 'TECHNOLOGY',
      source: 'yahoo_search',
      taxonomy: 'gics_aligned',
      classifiedAt: '2026-12-01T00:00:00Z',
      lastVerifiedAt: '2026-12-01T00:00:00Z',
      status: 'classified',
      schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
    };
    const merged = mergeSectorEntry(prev, 'AAPL', 'Apple', 'NASDAQ', {
      status: 'error',
      sector: null,
      reason: 'HTTP 429',
    });
    assert.equal(merged.status, 'classified');
    assert.equal(merged.sector, 'TECHNOLOGY');
  });

  it('normalizes dot-class symbols (CIG.C -> CIG-C) and handles unsupported sectors', async () => {
    const seen: string[] = [];
    const mockFetch = (async (url: string) => {
      seen.push(String(url));
      if (String(url).includes('CIG-C')) {
        return new Response(JSON.stringify({ quotes: [{ symbol: 'CIG-C', sector: 'Utilities' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ quotes: [] }), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await fetchYahooSectorForSymbol('CIG.C', { fetchImpl: mockFetch });
    assert.equal(seen.length, 2);
    assert.equal(res.status, 'classified');
    assert.equal(res.sector, 'UTILITIES');
  });

  it('reconciles sector totals plus Unclassified exactly to market-wide evaluated totals', () => {
    const rec: HiloDailyRecord = {
      date: '2026-12-16',
      filterRuleVersion: '1.4.0',
      provenance: 'prospective',
      eligibleCount: 3,
      validBarCount: 3,
      sufficientHistoryCount: 3,
      evaluatedCount: 3,
      coverage: 1,
      isComplete: true,
      maturity: 1,
      isMature: true,
      intraday: { newHighs: 2, newLows: 1, netNewHighs: 1, highLowRatio: 2 },
      closing: { newHighs: 1, newLows: 1, netNewHighs: 0, highLowRatio: 1 },
      approachingHighCount: 0,
      approachingLowCount: 0,
      intradayHighSymbols: ['AAPL', 'UNK'],
      intradayLowSymbols: ['JPM'],
      closingHighSymbols: ['AAPL'],
      closingLowSymbols: ['JPM'],
      evaluatedSymbols: ['AAPL', 'JPM', 'UNK'],
    };
    const mapFile = {
      schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
      taxonomy: 'gics_aligned' as const,
      updatedAt: '2026-12-16T00:00:00Z',
      entries: {
        AAPL: {
          symbol: 'AAPL',
          name: 'Apple',
          sector: 'TECHNOLOGY' as const,
          source: 'yahoo_search' as const,
          taxonomy: 'gics_aligned' as const,
          classifiedAt: '2026-12-16T00:00:00Z',
          lastVerifiedAt: '2026-12-16T00:00:00Z',
          status: 'classified' as const,
          schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
        },
        JPM: {
          symbol: 'JPM',
          name: 'JPMorgan',
          sector: 'FINANCIALS' as const,
          source: 'yahoo_search' as const,
          taxonomy: 'gics_aligned' as const,
          classifiedAt: '2026-12-16T00:00:00Z',
          lastVerifiedAt: '2026-12-16T00:00:00Z',
          status: 'classified' as const,
          schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
        },
      },
    };
    const agg = aggregateHiloSectors(rec, mapFile);
    const sumEval = agg.rows.reduce((s, r) => s + r.evaluatedCount, 0);
    const sumIH = agg.rows.reduce((s, r) => s + r.intradayHighs, 0);
    const sumIL = agg.rows.reduce((s, r) => s + r.intradayLows, 0);
    assert.equal(sumEval, 3);
    assert.equal(sumIH, 2);
    assert.equal(sumIL, 1);
    assert.equal(agg.classifiedEvaluated, 2);
  });

  it('computes historical sector net new highs % with sector denominator and null gaps', () => {
    const rec1: HiloDailyRecord = {
      date: '2026-12-15',
      filterRuleVersion: '1.4.0',
      provenance: 'backfilled',
      eligibleCount: 3,
      validBarCount: 3,
      sufficientHistoryCount: 3,
      evaluatedCount: 3,
      coverage: 1,
      isComplete: true,
      maturity: 1,
      isMature: true,
      intraday: { newHighs: 1, newLows: 0, netNewHighs: 1, highLowRatio: null },
      closing: { newHighs: 1, newLows: 1, netNewHighs: 0, highLowRatio: 1 },
      approachingHighCount: 0,
      approachingLowCount: 0,
      intradayHighSymbols: ['AAPL'],
      intradayLowSymbols: [],
      closingHighSymbols: ['AAPL'],
      closingLowSymbols: ['MSFT'],
      evaluatedSymbols: ['AAPL', 'MSFT', 'JPM'],
    };
    const rec2: HiloDailyRecord = { ...rec1, date: '2026-12-16', isComplete: false };
    const mapFile = {
      schemaVersion: HILO_SECTOR_SCHEMA_VERSION,
      taxonomy: 'gics_aligned' as const,
      updatedAt: '2026-12-16T00:00:00Z',
      entries: {
        AAPL: { symbol: 'AAPL', name: 'Apple', sector: 'TECHNOLOGY' as const, source: 'yahoo_search' as const, taxonomy: 'gics_aligned' as const, classifiedAt: '2026-12-16T00:00:00Z', lastVerifiedAt: '2026-12-16T00:00:00Z', status: 'classified' as const, schemaVersion: HILO_SECTOR_SCHEMA_VERSION },
        MSFT: { symbol: 'MSFT', name: 'Microsoft', sector: 'TECHNOLOGY' as const, source: 'yahoo_search' as const, taxonomy: 'gics_aligned' as const, classifiedAt: '2026-12-16T00:00:00Z', lastVerifiedAt: '2026-12-16T00:00:00Z', status: 'classified' as const, schemaVersion: HILO_SECTOR_SCHEMA_VERSION },
      },
    };
    const hist = { schemaVersion: 1, filterRuleVersion: '1.4.0', updatedAt: '2026-12-16T00:00:00Z', survivorshipNote: '', records: [rec1, rec2] };
    const res = buildHiloSectorHistory(hist, ['2026-12-15', '2026-12-16'], mapFile, 'TECHNOLOGY', '1M');
    assert.equal(res.series[0].evaluatedCount, 2);
    assert.equal(res.series[0].netNewHighsPct, 0); // (1 - 1) / 2 * 100
    assert.equal(res.series[1].netNewHighsPct, null); // Incomplete -> null

    const energyRes = buildHiloSectorHistory(hist, ['2026-12-15'], mapFile, 'ENERGY', '1M');
    assert.equal(energyRes.series[0].evaluatedCount, 0);
    assert.equal(energyRes.series[0].netNewHighsPct, null); // 0 evaluated -> null
  });

  it('tracks lastRunStats accurately including normalization and 429 retries', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-stats-'));
    const cachePath = path.join(tmpDir, 'sectors.json');

    let attempt429 = 0;
    const mockFetch = (async (url: string) => {
      const q = new URL(String(url)).searchParams.get('q') || '';
      if (q === 'CIG.C') return new Response(JSON.stringify({ quotes: [] }), { status: 200 });
      if (q === 'CIG-C') return new Response(JSON.stringify({ quotes: [{ symbol: 'CIG-C', sector: 'Utilities' }] }), { status: 200 });
      if (q === 'RATE') {
        attempt429++;
        if (attempt429 === 1) return new Response('rate limited', { status: 429 });
        return new Response(JSON.stringify({ quotes: [{ symbol: 'RATE', sector: 'Technology' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ quotes: [{ symbol: 'AAPL', sector: 'Technology' }] }), { status: 200 });
    }) as unknown as typeof fetch;

    const items = [
      { symbol: 'AAPL', name: 'Apple' },
      { symbol: 'CIG.C', name: 'Cemig' },
      { symbol: 'RATE', name: 'RateCo' },
    ];

    const run1 = await runHiloSectorBatch(items, { filePath: cachePath, fetchImpl: mockFetch, concurrency: 5 });
    assert.equal(run1.stats.symbolsRequiringLookup, 3);
    assert.equal(run1.stats.httpRequests, 4); // AAPL (1) + CIG.C (1) + CIG-C (1) + RATE (1)
    assert.equal(run1.stats.normalizationRequests, 1);
    assert.equal(run1.stats.rateLimit429s, 1);
    assert.equal(run1.stats.successfulResponses, 2);

    const run2 = await runHiloSectorBatch(items, { filePath: cachePath, fetchImpl: mockFetch, concurrency: 5 });
    assert.equal(run2.stats.cacheHitsClassified, 2);
    assert.equal(run2.stats.retries, 1);
    assert.equal(run2.stats.httpRequests, 1);
    assert.equal(run2.stats.successfulResponses, 1);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('interrupts runHiloSectorBatch after 1 batch and resumes without refetching completed symbols', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-sec-resume-'));
    const cleanPath = path.join(tmpDir, 'clean.json');
    const resPath = path.join(tmpDir, 'resumed.json');

    const fetchCounts = new Map<string, number>();
    const mockFetch = (async (url: string) => {
      const q = new URL(String(url)).searchParams.get('q') || '';
      fetchCounts.set(q, (fetchCounts.get(q) || 0) + 1);
      return new Response(JSON.stringify({ quotes: [{ symbol: q, sector: 'Technology' }] }), { status: 200 });
    }) as unknown as typeof fetch;

    const items = [
      { symbol: 'AAPL', name: 'Apple' },
      { symbol: 'MSFT', name: 'Microsoft' },
      { symbol: 'NVDA', name: 'Nvidia' },
      { symbol: 'TSLA', name: 'Tesla' },
    ];

    await runHiloSectorBatch(items, { filePath: cleanPath, fetchImpl: mockFetch, concurrency: 2 });
    fetchCounts.clear();

    const part1 = await runHiloSectorBatch(items, {
      filePath: resPath,
      fetchImpl: mockFetch,
      concurrency: 2,
      stopAfterBatches: 1,
    });
    assert.equal(part1.interrupted, true);
    assert.equal(part1.processed, 2);
    assert.equal(fetchCounts.get('AAPL'), 1);
    assert.equal(fetchCounts.get('MSFT'), 1);
    assert.equal(fetchCounts.get('NVDA'), undefined);

    const part2 = await runHiloSectorBatch(items, {
      filePath: resPath,
      fetchImpl: mockFetch,
      concurrency: 2,
    });
    assert.equal(part2.interrupted, false);
    assert.equal(part2.processed, 2);
    assert.equal(part2.stats.cacheHitsClassified, 2);
    assert.equal(fetchCounts.get('AAPL'), 1); // Not refetched
    assert.equal(fetchCounts.get('MSFT'), 1); // Not refetched
    assert.equal(fetchCounts.get('NVDA'), 1);
    assert.equal(fetchCounts.get('TSLA'), 1);

    const cleanMap = loadHiloSectorMap(cleanPath);
    const resMap = loadHiloSectorMap(resPath);
    assert.deepEqual(Object.keys(resMap.entries).sort(), Object.keys(cleanMap.entries).sort());

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
