import test from 'node:test';
import assert from 'node:assert/strict';
import { getRelatedTickers } from '../src/utils/newsSentiment';

const mockStocks: Record<string, { name?: string }> = {
  A: { name: 'Agilent Technologies, Inc.' },
  AN: { name: 'AutoNation, Inc.' },
  ALL: { name: 'The Allstate Corporation' },
  NVDA: { name: 'NVIDIA Corporation' },
  AAPL: { name: 'Apple Inc.' },
  MSFT: { name: 'Microsoft Corporation' },
};

test('Nvidia headline with "an" does not produce AN or A', () => {
  const tickers = getRelatedTickers(
    "Nvidia Stock's Recovery Is an Uphill Battle",
    'Nvidia shares face a challenging path forward.',
    mockStocks
  );
  assert.equal(tickers.includes('AN'), false);
  assert.equal(tickers.includes('A'), false);
  assert.equal(tickers.includes('NVDA'), true);
});

test('Unrelated market articles with "a" or "all" do not produce A or ALL', () => {
  const tickers = getRelatedTickers(
    'A broad rally lifts all major indexes',
    'Investors saw a strong session across equities.',
    mockStocks
  );
  assert.equal(tickers.includes('A'), false);
  assert.equal(tickers.includes('ALL'), false);
});

test('Genuine articles about Agilent still identify A', () => {
  const byName = getRelatedTickers(
    'Agilent Technologies beats quarterly estimates',
    'Agilent reported strong life sciences demand.',
    mockStocks
  );
  assert.equal(byName.includes('A'), true);

  const byCashtag = getRelatedTickers(
    'Life sciences roundup: $A rises after earnings',
    '',
    mockStocks
  );
  assert.equal(byCashtag.includes('A'), true);
});

test('Genuine articles about AutoNation still identify AN', () => {
  const byName = getRelatedTickers(
    'AutoNation reports record quarterly vehicle sales',
    'Dealership margins improved.',
    mockStocks
  );
  assert.equal(byName.includes('AN'), true);

  const byExchange = getRelatedTickers(
    'AutoNation (NYSE: AN) expands service network',
    '',
    mockStocks
  );
  assert.equal(byExchange.includes('AN'), true);

  const byNasdaqColon = getRelatedTickers(
    'AutoNation NASDAQ: AN beats Q4 delivery expectations',
    '',
    mockStocks
  );
  assert.equal(byNasdaqColon.includes('AN'), true);
});

test('Company-keyword and category-keyword matching remain intact', () => {
  const tickers = getRelatedTickers(
    'Semiconductor demand lifts Apple and Nvidia',
    'Strong GPU and iPhone demand.',
    mockStocks
  );
  assert.equal(tickers.includes('AAPL'), true);
  assert.equal(tickers.includes('NVDA'), true);
  assert.equal(tickers.includes('AMD'), true);
});

test('Existing valid ticker extraction for longer symbols remains unchanged', () => {
  const tickers = getRelatedTickers(
    'AAPL and MSFT lead mega-cap tech higher',
    'Both AAPL and MSFT posted gains.',
    mockStocks
  );
  assert.equal(tickers.includes('AAPL'), true);
  assert.equal(tickers.includes('MSFT'), true);
});
