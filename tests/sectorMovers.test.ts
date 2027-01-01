import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEMICONDUCTOR_UNIVERSE,
  SEMICONDUCTOR_ETFS,
  isSemiconductorMoversQuery,
  sortSectorMovers,
  buildSectorMoversMarkdown,
  filterNewsToSectorMovers,
} from '../src/server/sectorMovers';

test('isSemiconductorMoversQuery matches sector mover queries and ignores unrelated ones', () => {
  assert.equal(isSemiconductorMoversQuery("Search the web for today's semiconductor market movers"), true);
  assert.equal(isSemiconductorMoversQuery('chip stocks gainers today'), true);
  assert.equal(isSemiconductorMoversQuery('Tell me about AAPL'), false);
  assert.equal(isSemiconductorMoversQuery('Latest news on NVDA'), false);
  assert.equal(SEMICONDUCTOR_UNIVERSE.includes('NVDA'), true);
  assert.equal(SEMICONDUCTOR_UNIVERSE.includes('AMD'), true);
  assert.equal(SEMICONDUCTOR_UNIVERSE.includes('ALAB'), true);
  assert.equal(SEMICONDUCTOR_UNIVERSE.includes('ASML'), true);
  assert.equal(SEMICONDUCTOR_UNIVERSE.includes('SMH' as any), false);
  assert.equal(SEMICONDUCTOR_UNIVERSE.length, 34);
  assert.deepEqual(SEMICONDUCTOR_ETFS, ['SMH', 'SOXX', 'SOXQ', 'XSD', 'PSI']);
});

test('sortSectorMovers and buildSectorMoversMarkdown produce sorted gainers/losers tables', () => {
  const quotes = [
    { ticker: 'INTC', price: 24.5, open: 25.0, change: -0.5, changePct: -2.0, volume: 45_000_000 },
    { ticker: 'NVDA', price: 142.0, open: 138.0, change: 4.0, changePct: 2.9, volume: 62_000_000 },
    { ticker: 'AMD', price: 165.0, open: 160.0, change: 5.0, changePct: 3.12, volume: 38_000_000 },
    { ticker: 'MU', price: 98.0, open: 100.0, change: -2.0, changePct: -2.04, volume: 21_000_000 },
  ];

  const { gainers, losers } = sortSectorMovers(quotes);
  assert.equal(gainers[0].ticker, 'AMD');
  assert.equal(gainers[1].ticker, 'NVDA');
  assert.equal(losers[0].ticker, 'MU');
  assert.equal(losers[1].ticker, 'INTC');

  const md = buildSectorMoversMarkdown(quotes);
  assert.equal(md.includes('### Top Gainers'), true);
  assert.equal(md.includes('### Top Losers'), true);
  assert.equal(md.includes('| [AMD](?cmd=GP%20AMD) | $165.00 | $160.00 | +$5.00 | +3.12% | 38.00M |'), true);
  assert.equal(md.includes('| [MU](?cmd=GP%20MU) | $98.00 | $100.00 | -$2.00 | -2.04% | 21.00M |'), true);
});

test('buildSectorMoversMarkdown handles all-red days and omits Open column when unavailable', () => {
  const allRed = [
    { ticker: 'INTC', price: 24.5, open: null, change: -0.5, changePct: -2.0, volume: 45_000_000 },
    { ticker: 'MU', price: 98.0, open: null, change: -2.0, changePct: -2.04, volume: 21_000_000 },
  ];
  const md = buildSectorMoversMarkdown(allRed);
  assert.equal(md.includes('### Top Gainers'), true);
  assert.equal(md.includes('No positive gainers today'), true);
  assert.equal(md.includes('### Top Losers'), true);
  assert.equal(md.includes('| Open |'), false);
  assert.equal(md.includes('| [MU](?cmd=GP%20MU) | $98.00 | -$2.00 | -2.04% | 21.00M |'), true);
});

test('filterNewsToSectorMovers strips unrelated broad-market headlines', () => {
  const items = [
    { headline: 'AMD surges after new AI chip launch', summary: 'Strong data center demand.' },
    { headline: 'Local parking fines rise across major cities', summary: 'Municipal budget update.' },
    { headline: 'Semiconductor equipment orders hit record high', summary: 'Foundry capex expands.' },
    { headline: 'Housing starts dip in December', summary: 'Mortgage rates remain elevated.' },
  ];

  const filtered = filterNewsToSectorMovers(items, ['AMD', 'NVDA']);
  assert.equal(filtered.length, 2);
  assert.equal(filtered[0].headline.includes('AMD'), true);
  assert.equal(filtered[1].headline.includes('Semiconductor'), true);
});
