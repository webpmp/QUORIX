import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildIndexesFromSnapshot,
  getCandidateTickers,
  isAmbiguousCompanyMatch,
  isKnownRegistrySingleWordCompany,
  loadCompanyRegistry,
  lookupCompanyEntries,
  normalizeCompanyName,
  resetCompanyRegistryCache,
  resolvePreferredCompanyEntry,
} from '../src/server/quorixTvCompanyRegistry';
import {
  buildCompanyRegistry,
  validateAndTransformSecPayload,
} from '../scripts/build-company-registry';
import {
  extractCandidatesWithProvenance,
  resolveEntityToInstrument,
} from '../src/server/quorixTvAssetService';

async function run() {
  // 1. Legal-suffix normalization preserves meaningful words
  assert.equal(normalizeCompanyName('Apple Inc.'), 'apple');
  assert.equal(normalizeCompanyName('NVIDIA Corporation'), 'nvidia');
  assert.equal(normalizeCompanyName('NVIDIA CORP'), 'nvidia');
  assert.equal(normalizeCompanyName('BlackBerry Ltd.'), 'blackberry');
  assert.equal(normalizeCompanyName('BlackBerry Limited'), 'blackberry');
  assert.equal(normalizeCompanyName('SomeBank PLC'), 'somebank');
  assert.equal(normalizeCompanyName('Palantir Technologies Inc.'), 'palantir technologies');
  assert.equal(normalizeCompanyName('Cerebras Systems Inc.'), 'cerebras systems');
  assert.equal(normalizeCompanyName('Acme Group Holdings Inc.'), 'acme group holdings');
  assert.equal(normalizeCompanyName('Global Financial International Ltd.'), 'global financial international');

  // 2. Live local snapshot lookup
  resetCompanyRegistryCache();
  const registry = loadCompanyRegistry();
  assert.equal(registry.loaded, true, 'Expected local snapshot to load');
  assert.ok(registry.recordCount > 1000, 'Expected substantial SEC registry record count');

  // Target companies
  assert.equal(resolvePreferredCompanyEntry('BlackBerry', registry)?.ticker, 'BB');
  assert.equal(resolvePreferredCompanyEntry('BlackBerry Limited', registry)?.ticker, 'BB');
  assert.equal(resolvePreferredCompanyEntry('Cerebras Systems', registry)?.ticker, 'CBRS');
  assert.equal(resolvePreferredCompanyEntry('Cerebras Systems Inc.', registry)?.ticker, 'CBRS');
  assert.equal(resolvePreferredCompanyEntry('Palantir Technologies Inc.', registry)?.ticker, 'PLTR');
  assert.equal(resolvePreferredCompanyEntry('Snowflake', registry)?.ticker, 'SNOW');
  assert.equal(resolvePreferredCompanyEntry('NVIDIA', registry)?.ticker, 'NVDA');
  assert.equal(resolvePreferredCompanyEntry('Apple', registry)?.ticker, 'AAPL');

  // Single-word recognition from registry
  assert.equal(isKnownRegistrySingleWordCompany('blackberry', registry), true);
  assert.equal(isKnownRegistrySingleWordCompany('snowflake', registry), true);
  assert.equal(isKnownRegistrySingleWordCompany('nvidia', registry), true);
  assert.equal(isKnownRegistrySingleWordCompany('apple', registry), true);

  // 3. Multiple share classes & exchange preservation (Alphabet: GOOG + GOOGL)
  const alphabetEntries = lookupCompanyEntries('Alphabet Inc.', registry);
  const alphabetTickers = getCandidateTickers('Alphabet Inc.', registry);
  assert.ok(alphabetEntries.length >= 2, 'Expected multiple Alphabet share classes');
  assert.ok(alphabetTickers.includes('GOOG'), 'Expected GOOG in Alphabet tickers');
  assert.ok(alphabetTickers.includes('GOOGL'), 'Expected GOOGL in Alphabet tickers');
  assert.equal(isAmbiguousCompanyMatch(alphabetEntries), false, 'Same CIK share classes are not ambiguous');
  assert.ok(alphabetEntries.every((e) => e.exchange === 'Nasdaq'), 'Expected Nasdaq exchange preserved');
  assert.equal(resolvePreferredCompanyEntry('Alphabet', registry)?.ticker, 'GOOG');

  // 4. Ambiguity protection (multiple distinct CIKs)
  const syntheticAmbiguous = buildIndexesFromSnapshot({
    recordCount: 2,
    uniqueCiks: 2,
    records: [
      { cik: 1, name: 'Apex Corp.', ticker: 'APXA', exchange: 'NYSE' },
      { cik: 2, name: 'Apex Inc.', ticker: 'APXB', exchange: 'Nasdaq' },
    ],
  });
  const apexEntries = lookupCompanyEntries('Apex', syntheticAmbiguous);
  assert.equal(apexEntries.length, 2);
  assert.equal(isAmbiguousCompanyMatch(apexEntries), true);
  assert.equal(resolvePreferredCompanyEntry('Apex', syntheticAmbiguous), null);

  // 5. Ordinary / ambiguous word context guard in QTV extraction
  const ordinaryCands = extractCandidatesWithProvenance('Target your fitness goals today', 'title');
  assert.ok(
    !ordinaryCands.some((c) => c.candidate === 'Target'),
    'Expected ordinary word Target to be skipped without financial context'
  );

  // 6. BlackBerry resolves to BB through QTV pipeline offline
  const bbAsset = await resolveEntityToInstrument('BlackBerry', 'PRIMARY', 'company_name');
  assert.equal(bbAsset?.symbol, 'BB');
  assert.equal(bbAsset?.category, 'STOCK');

  // 7. Failure handling: missing snapshot, corrupt JSON, empty registry
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qtv-registry-test-'));
  try {
    resetCompanyRegistryCache();
    const missing = loadCompanyRegistry(path.join(tmpDir, 'does-not-exist.json'));
    assert.equal(missing.loaded, false);
    assert.equal(missing.recordCount, 0);

    const corruptPath = path.join(tmpDir, 'corrupt.json');
    fs.writeFileSync(corruptPath, '{not valid json', 'utf8');
    resetCompanyRegistryCache();
    const corrupt = loadCompanyRegistry(corruptPath);
    assert.equal(corrupt.loaded, false);
    assert.equal(corrupt.recordCount, 0);

    const emptyPath = path.join(tmpDir, 'empty.json');
    fs.writeFileSync(emptyPath, JSON.stringify({ records: [] }), 'utf8');
    resetCompanyRegistryCache();
    const empty = loadCompanyRegistry(emptyPath);
    assert.equal(empty.loaded, true);
    assert.equal(empty.recordCount, 0);

    // Failed SEC download does not overwrite valid existing snapshot
    const protectedPath = path.join(tmpDir, 'protected.json');
    fs.writeFileSync(protectedPath, JSON.stringify({ records: [{ cik: 1, name: 'Keep Inc.', ticker: 'KEEP', exchange: 'NYSE' }] }), 'utf8');
    await assert.rejects(
      () =>
        buildCompanyRegistry({
          outputPath: protectedPath,
          fetchImpl: async () => new Response('Server Error', { status: 500 }),
        }),
      /HTTP 500/
    );
    const stillValid = JSON.parse(fs.readFileSync(protectedPath, 'utf8'));
    assert.equal(stillValid.records[0].ticker, 'KEEP');

    // Invalid SEC dataset structure throws
    assert.throws(
      () => validateAndTransformSecPayload({ fields: ['wrong'], data: [] }),
      /Unexpected SEC dataset fields/
    );
    assert.throws(
      () => validateAndTransformSecPayload({ fields: ['cik', 'name', 'ticker', 'exchange'], data: [] }),
      /missing or empty/
    );
  } finally {
    resetCompanyRegistryCache();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('All QUORIX TV company registry tests passed.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
