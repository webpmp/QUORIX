import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  aggregateHiloEvaluations,
  buildDirectoryMap,
  calculateHiloSnapshot,
  classifyNameExclusion,
  evaluateSymbolBars,
  getHiloEligibleUniverse,
  loadNasdaqTraderDirectory,
  parseNasdaqListed,
  parseOtherListed,
} from '../src/server/hiloService';
import type { AlpacaBar } from '../src/server/alpacaService';

function makeBars(count: number, basePrice = 100): AlpacaBar[] {
  const bars: AlpacaBar[] = [];
  const start = new Date('2025-01-02T05:00:00Z').getTime();
  for (let i = 0; i < count; i++) {
    const t = new Date(start + i * 24 * 3600 * 1000).toISOString();
    bars.push({
      t,
      o: basePrice,
      h: basePrice + 2,
      l: basePrice - 2,
      c: basePrice,
      v: 100000,
    });
  }
  return bars;
}

describe('HILO Stage 1: Nasdaq Trader directory & universe filtering', () => {
  it('parses nasdaqlisted.txt and otherlisted.txt with headers, footers, and malformed rows', () => {
    const nasdaqRaw = [
      'Symbol|Security Name|Market Category|Test Issue|Financial Status|Round Lot Size|ETF|NextShares',
      'AAPL|Apple Inc. - Common Stock|Q|N|N|100|N|N',
      'QQQ|Invesco QQQ Trust|Q|N|N|100|Y|N',
      'MALFORMED|ONLY_TWO_COLS',
      'File Creation Time: 1216202621:31|||||||',
    ].join('\r\n');

    const otherRaw = [
      'ACT Symbol|Security Name|Exchange|CQS Symbol|ETF|Round Lot Size|Test Issue|NASDAQ Symbol',
      'A|Agilent Technologies, Inc. Common Stock|N|A|N|100|N|A',
      'SPY|SPDR S&P 500 ETF Trust|P|SPY|Y|100|N|SPY',
      'File Creation Time: 1216202621:31||||||',
    ].join('\r\n');

    const p1 = parseNasdaqListed(nasdaqRaw);
    assert.equal(p1.records.length, 2);
    assert.equal(p1.malformedCount, 1);
    assert.equal(p1.records[0].etf, false);
    assert.equal(p1.records[1].etf, true);

    const p2 = parseOtherListed(otherRaw);
    assert.equal(p2.records.length, 2);
    assert.equal(p2.malformedCount, 0);
    assert.equal(p2.records[1].etf, true);

    const dir = buildDirectoryMap(p1.records, p2.records, 1, '2026-12-16T00:00:00Z', 'live');
    assert.equal(dir.records['AAPL'].etf, false);
    assert.equal(dir.records['SPY'].etf, true);
  });

  it('excludes ETNs, CEFs, preferreds, notes, rights, units, warrants, and SPACs while retaining common stocks and ADRs', () => {
    assert.equal(classifyNameExclusion('MicroSectors FANG+ Index 3X Leveraged ETN'), 'etn_name');
    assert.equal(classifyNameExclusion('Nuveen Municipal Value Fund, Inc. Closed-End Fund'), 'cef_name');
    assert.equal(
      classifyNameExclusion('First Merchants Corporation - Depositary Shares, each representing a 1/100th interest in a share of 7.50% Non-Cumulative Perpetual Preferred Stock, Series A'),
      'preferred_stock'
    ); // FRMEP
    assert.equal(classifyNameExclusion('Preferred Bank - Common Stock'), null); // PFBC
    assert.equal(classifyNameExclusion('First Merchants Corporation - Common Stock'), null); // FRME
    assert.equal(classifyNameExclusion('CHS Inc Preferred Class B Series 2 Reset Rate'), 'preferred_stock'); // CHSCN
    assert.equal(classifyNameExclusion('Flaherty & Crumrine Preferred and Income Securities Fund Incorporated'), 'cef_name'); // FFC
    assert.equal(classifyNameExclusion('Flaherty & Crumrine Preferred and Income Opportunity Fund Incorporated'), 'cef_name'); // PFO
    assert.equal(classifyNameExclusion('BlackRock Science and Technology Trust Common Shares of Beneficial Interest'), 'cef_name'); // BST
    assert.equal(classifyNameExclusion('WeRide Inc. - American Depositary Shares'), null); // Common-stock ADR
    assert.equal(classifyNameExclusion('Alibaba Group Holding Limited American Depositary Shares'), null); // Common-stock ADR
    assert.equal(classifyNameExclusion('Abacus Global Management, Inc. 9.875% Fixed Rate Senior Notes due 2028'), 'notes_debt');
    assert.equal(classifyNameExclusion('Apogee Acquisition Corp - Rights'), 'rights');
    assert.equal(classifyNameExclusion('Ares Acquisition Corporation III - Units'), 'units');
    assert.equal(classifyNameExclusion('Armada Acquisition Corp. III - Warrant'), 'warrants');
    assert.equal(classifyNameExclusion('Ares Acquisition Corporation III Class A Ordinary Shares'), 'spac');
    assert.equal(classifyNameExclusion('Apple Inc. Common Stock'), null);
    assert.equal(classifyNameExclusion('TrustCo Bank Corp NY Common Stock'), null);
    assert.equal(classifyNameExclusion('Income Opportunity Realty Investors, Inc.'), null);
  });

  it('falls back to valid cache when live directory fails, and fails closed when no cache exists', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-dir-test-'));
    const cachePath = path.join(tmpDir, 'dir.json');

    const failingFetch = (async () => {
      throw new Error('Network down');
    }) as unknown as typeof fetch;

    await assert.rejects(
      () => loadNasdaqTraderDirectory({ fetchImpl: failingFetch, cachePath }),
      /HILO universe classification unavailable/
    );

    const records: Record<string, any> = {};
    for (let i = 0; i < 210; i++) {
      records[`SYM${i}`] = {
        symbol: `SYM${i}`,
        securityName: `Company ${i} Common Stock`,
        etf: false,
        testIssue: false,
        source: 'nasdaqlisted',
      };
    }
    fs.writeFileSync(
      cachePath,
      JSON.stringify({
        retrievedAt: '2026-12-15T00:00:00Z',
        source: 'live',
        records,
        duplicates: [],
        malformedCount: 0,
      })
    );

    const cached = await loadNasdaqTraderDirectory({ fetchImpl: failingFetch, cachePath });
    assert.equal(cached.source, 'cache');
    assert.equal(Object.keys(cached.records).length, 210);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('excludes ETFs, ETNs, CEFs, and ambiguous/missing symbols from HILO universe', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hilo-univ-test-'));
    const cachePath = path.join(tmpDir, 'dir.json');
    const records: Record<string, any> = {
      AAPL: { symbol: 'AAPL', securityName: 'Apple Inc.', etf: false, testIssue: false, source: 'nasdaqlisted' },
      SPY: { symbol: 'SPY', securityName: 'SPDR S&P 500 ETF', etf: true, testIssue: false, source: 'otherlisted' },
      FNGS: { symbol: 'FNGS', securityName: 'MicroSectors FANG+ ETN', etf: false, testIssue: false, source: 'otherlisted' },
      DUP: { symbol: 'DUP', securityName: 'Dup Corp', etf: false, testIssue: false, source: 'nasdaqlisted' },
    };
    for (let i = 0; i < 200; i++) {
      records[`T${i}`] = { symbol: `T${i}`, securityName: `Test ${i}`, etf: false, testIssue: false, source: 'nasdaqlisted' };
    }
    fs.writeFileSync(
      cachePath,
      JSON.stringify({
        retrievedAt: '2026-12-15T00:00:00Z',
        source: 'live',
        records,
        duplicates: ['DUP'],
        malformedCount: 0,
      })
    );

    const failingFetch = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;

    const report = await getHiloEligibleUniverse({
      fetchImpl: failingFetch,
      cachePath,
      eligibleSymbols: ['AAPL', 'SPY', 'FNGS', 'DUP', 'UNKNOWN'],
      assets: [
        { id: '1', class: 'us_equity', exchange: 'NASDAQ', symbol: 'AAPL', name: 'Apple Inc.', status: 'active', tradable: true },
        { id: '2', class: 'us_equity', exchange: 'ARCA', symbol: 'SPY', name: 'SPDR S&P 500 ETF', status: 'active', tradable: true },
        { id: '3', class: 'us_equity', exchange: 'ARCA', symbol: 'FNGS', name: 'MicroSectors FANG+ ETN', status: 'active', tradable: true },
        { id: '4', class: 'us_equity', exchange: 'NASDAQ', symbol: 'DUP', name: 'Dup Corp', status: 'active', tradable: true },
      ],
    });

    assert.equal(report.retainedCount, 1);
    assert.equal(report.retained[0].symbol, 'AAPL');
    assert.equal(report.exclusionCounts.etf_directory_flag, 1);
    assert.equal(report.exclusionCounts.etn_name, 1);
    assert.equal(report.exclusionCounts.ambiguous_directory, 1);
    assert.equal(report.exclusionCounts.missing_from_directory, 1);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});

describe('HILO Stage 1: Calculation engine', () => {
  it('requires all 251 prior sessions (252 total) before evaluating', () => {
    const res = evaluateSymbolBars('AAPL', makeBars(251));
    assert.equal(res.status, 'insufficient_history');
  });

  it('enforces strict > and < comparisons (ties do not count)', () => {
    const bars = makeBars(252, 100);
    // Prior 251 high is 102, low is 98, close is 100
    bars[251] = { ...bars[251], h: 102, l: 98, c: 100 };
    const tie = evaluateSymbolBars('TIE', bars);
    assert.equal(tie.status, 'evaluated');
    assert.equal(tie.isNewIntradayHigh, false);
    assert.equal(tie.isNewIntradayLow, false);
    assert.equal(tie.isNewClosingHigh, false);
    assert.equal(tie.isNewClosingLow, false);

    bars[251] = { ...bars[251], h: 102.01, l: 98, c: 100.01 };
    const strict = evaluateSymbolBars('STRICT', bars);
    assert.equal(strict.isNewIntradayHigh, true);
    assert.equal(strict.isNewClosingHigh, true);
    assert.equal(strict.isApproachingHigh, false);
  });

  it('classifies approaching high/low within 3% and excludes new intraday records', () => {
    const bars = makeBars(252, 100);
    // Prior 251 high = 102, low = 98
    // 100 is within 3% of 102 ((102-100)/102 = 1.96%) and within 3% of 98 ((100-98)/98 = 2.04%)
    bars[251] = { ...bars[251], h: 101, l: 99, c: 100 };
    const app = evaluateSymbolBars('APP', bars);
    assert.equal(app.isNewIntradayHigh, false);
    assert.equal(app.isApproachingHigh, true);
    assert.equal(app.isNewIntradayLow, false);
    assert.equal(app.isApproachingLow, true);

    // If it makes a new intraday high today, it cannot be approaching high
    bars[251] = { ...bars[251], h: 103, l: 99, c: 100 };
    const notApp = evaluateSymbolBars('NOTAPP', bars);
    assert.equal(notApp.isNewIntradayHigh, true);
    assert.equal(notApp.isApproachingHigh, false);
  });

  it('handles invalid prices and missing data explicitly', () => {
    const bars = makeBars(252, 100);
    bars[251] = { ...bars[251], h: 0, l: 98, c: 100 };
    assert.equal(evaluateSymbolBars('BAD', bars).status, 'invalid_data');
    assert.equal(evaluateSymbolBars('EMPTY', []).status, 'missing_data');
  });

  it('returns null high/low ratio when there are no lows and computes net new highs', () => {
    const barsHigh = makeBars(252, 100);
    barsHigh[251] = { ...barsHigh[251], h: 105, l: 99, c: 105 };
    const evalHigh = evaluateSymbolBars('H1', barsHigh);
    const agg = aggregateHiloEvaluations([evalHigh], 1, {
      requestCount: 1,
      retryCount: 0,
      rateLimitCount: 0,
      totalBarsRetrieved: 252,
      responseBytes: 1000,
      elapsedMs: 10,
    });
    assert.equal(agg.intraday.newHighs, 1);
    assert.equal(agg.intraday.newLows, 0);
    assert.equal(agg.intraday.netNewHighs, 1);
    assert.equal(agg.intraday.highLowRatio, null);
    assert.equal(agg.isComplete, true);
  });

  it('propagates feed=sip, adjustment=split, and follows next_page_token', async () => {
    const seenUrls: string[] = [];
    const mockFetch = (async (url: string) => {
      seenUrls.push(String(url));
      const isPage2 = String(url).includes('page_token=p2');
      return new Response(
        JSON.stringify({
          bars: {
            AAPL: isPage2 ? makeBars(126, 100) : makeBars(126, 100),
          },
          next_page_token: isPage2 ? null : 'p2',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const res = await calculateHiloSnapshot({
      symbols: ['AAPL'],
      config: { apiKey: 'k', apiSecret: 's', dataUrl: 'https://data.alpaca.markets/v2' },
      fetchImpl: mockFetch,
    });

    assert.equal(seenUrls.length, 2);
    assert.ok(seenUrls[0].includes('feed=sip'));
    assert.ok(seenUrls[0].includes('adjustment=split'));
    assert.ok(seenUrls[1].includes('page_token=p2'));
    assert.equal(res.evaluatedCount, 1);
    assert.equal(res.benchmarkStats.requestCount, 2);
  });

  it('reclassifies stale-bar symbols as missing_data when sessionDate !== asOfDate', () => {
    const current1 = evaluateSymbolBars('AAPL', makeBars(252, 100));
    const current2 = evaluateSymbolBars('MSFT', makeBars(252, 100));
    // Stale symbol: latest bar is 1 day earlier
    const staleBars = makeBars(252, 100).slice(0, 251);
    staleBars.unshift({ t: '2025-01-01T05:00:00Z', o: 90, h: 92, l: 88, c: 90, v: 1000 });
    staleBars[251] = { ...staleBars[251], h: 200, c: 200 }; // Would be a new high if not stale
    const staleEval = evaluateSymbolBars('DNMX', staleBars);
    assert.notEqual(staleEval.sessionDate, current1.sessionDate);

    const agg = aggregateHiloEvaluations([current1, current2, staleEval], 3, {
      requestCount: 1,
      retryCount: 0,
      rateLimitCount: 0,
      totalBarsRetrieved: 756,
      responseBytes: 100,
      elapsedMs: 10,
    });

    assert.equal(agg.asOfDate, current1.sessionDate);
    assert.equal(agg.evaluatedCount, 2);
    assert.equal(agg.missingOrInvalidCount, 1);
    assert.equal(agg.intraday.newHighs, 0);
    assert.equal(agg.coverage, 2 / 3);
    const dnmxRow = agg.rows.find((r) => r.symbol === 'DNMX');
    assert.equal(dnmxRow?.status, 'missing_data');
    assert.equal(dnmxRow?.isNewIntradayHigh, false);
  });
});
