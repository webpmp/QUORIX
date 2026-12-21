import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isIbdChannel,
  resolveEntityToInstrument,
  shouldExcludeIbdBroadcasterTicker,
  shouldExcludeMorningstarBroadcasterTicker,
  stripPublisherBrandReferences,
} from '../src/server/quorixTvAssetService';

test('stripPublisherBrandReferences strips trailing | IBD and Investor\'s Business Daily attributions', () => {
  const title =
    "Inside Tesla's 2027 Valuation Reset: What Comes Next Without A SpaceX Merger? | IBD";
  const stripped = stripPublisherBrandReferences(title);
  assert.equal(
    stripped.trim(),
    "Inside Tesla's 2027 Valuation Reset: What Comes Next Without A SpaceX Merger?"
  );
  assert.equal(stripped.includes('IBD'), false);
});

test('IBD channel video without Inspire Corporate Bond ETF mention excludes IBD', () => {
  assert.equal(isIbdChannel("Investor's Business Daily"), true);
  assert.equal(
    shouldExcludeIbdBroadcasterTicker(
      'IBD',
      "Investor's Business Daily",
      "Inside Tesla's 2027 Valuation Reset: What Comes Next Without A SpaceX Merger? | IBD"
    ),
    true
  );
});

test('IBD channel video mentioning Tesla and SpaceX retains TSLA and SPCX', () => {
  const context =
    "Inside Tesla's 2027 Valuation Reset: What Comes Next Without A SpaceX Merger? | IBD";
  assert.equal(
    shouldExcludeIbdBroadcasterTicker('TSLA', "Investor's Business Daily", context),
    false
  );
  assert.equal(
    shouldExcludeIbdBroadcasterTicker('SPCX', "Investor's Business Daily", context),
    false
  );
});

test('IBD channel video explicitly mentioning Inspire Corporate Bond ETF retains IBD', () => {
  assert.equal(
    shouldExcludeIbdBroadcasterTicker(
      'IBD',
      "Investor's Business Daily",
      'Fixed Income Spotlight: Inspire Corporate Bond ETF (IBD) Yield Analysis'
    ),
    false
  );
});

test('Non-IBD channel discussing Inspire Corporate Bond ETF retains IBD', () => {
  assert.equal(isIbdChannel('CNBC Television'), false);
  assert.equal(
    shouldExcludeIbdBroadcasterTicker(
      'IBD',
      'CNBC Television',
      'ETF Edge: Inspire Corporate Bond ETF (IBD) flows'
    ),
    false
  );
});

test('Non-IBD channel discussing unrelated securities preserves existing extraction', () => {
  assert.equal(
    shouldExcludeIbdBroadcasterTicker('NVDA', 'Bloomberg Tech', 'Nvidia earnings preview'),
    false
  );
  assert.equal(
    shouldExcludeIbdBroadcasterTicker('IBD', 'Bloomberg Television', 'IBD ticker discussion'),
    false
  );
});

test('stripPublisherBrandReferences strips trailing | Morningstar attributions', () => {
  const title = '5 Cheap Stock Picks We Still Like for 2027 | Morningstar';
  const stripped = stripPublisherBrandReferences(title);
  assert.equal(stripped.includes('Morningstar'), false);
  assert.equal(stripped.includes('5 Cheap Stock Picks We Still Like for 2027'), true);
});

test('Morningstar channel video about general market news excludes automatic MORN assignment', () => {
  assert.equal(
    shouldExcludeMorningstarBroadcasterTicker(
      'MORN',
      'Morningstar, Inc.',
      '5 Cheap Stock Picks We Still Like for 2027 | Morningstar'
    ),
    true
  );
});

test('Morningstar channel video genuinely discussing Morningstar stock retains MORN', () => {
  assert.equal(
    shouldExcludeMorningstarBroadcasterTicker(
      'MORN',
      'Morningstar, Inc.',
      'Morningstar stock (NASDAQ: MORN) earnings and valuation outlook'
    ),
    false
  );
});

test('Another financial broadcaster discussing Morningstar stock retains MORN', () => {
  assert.equal(
    shouldExcludeMorningstarBroadcasterTicker(
      'MORN',
      'CNBC Television',
      'Morningstar (MORN) shares move on earnings'
    ),
    false
  );
});
