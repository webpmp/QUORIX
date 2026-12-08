import assert from 'node:assert/strict';
import {
  extractCandidatesWithProvenance,
  filterIncidentalTranscriptEvidence,
  isPersonEntityInContext,
  selectTranscriptAssetEvidence,
  type EntityResolverFn,
  type IdentifiedAssetRaw,
} from '../src/server/quorixTvAssetService';

const MOCK_INSTRUMENTS: Record<string, IdentifiedAssetRaw> = {
  tesla: { symbol: 'TSLA', name: 'Tesla, Inc.', category: 'STOCK', relevance: 'PRIMARY' },
  tsla: { symbol: 'TSLA', name: 'Tesla, Inc.', category: 'STOCK', relevance: 'PRIMARY' },
  spacex: { symbol: 'SPCX', name: 'Space Exploration Technologies Corp.', category: 'STOCK', relevance: 'PRIMARY' },
  apple: { symbol: 'AAPL', name: 'Apple Inc.', category: 'STOCK', relevance: 'PRIMARY' },
  aapl: { symbol: 'AAPL', name: 'Apple Inc.', category: 'STOCK', relevance: 'PRIMARY' },
  nvda: { symbol: 'NVDA', name: 'NVIDIA Corporation', category: 'STOCK', relevance: 'MENTIONED' },
};

const mockResolver: EntityResolverFn = async (candidate, relevance) => {
  const hit = MOCK_INSTRUMENTS[candidate.trim().toLowerCase()];
  return hit ? { ...hit, relevance } : null;
};

async function run() {
  // 1. Dan Ives appearing as an interview guest must not generate Dan Ives / IVEA
  const danIvesTitle = 'Tesla, SpaceX Deal Could Still Happen, Dan Ives Says';
  assert.equal(isPersonEntityInContext(danIvesTitle, 'Dan Ives'), true);
  const titleCandidates = extractCandidatesWithProvenance(danIvesTitle, 'title').map((c) => c.candidate);
  assert.ok(!titleCandidates.includes('Dan Ives'), 'Dan Ives should be excluded as a person entity');
  assert.ok(titleCandidates.includes('Tesla'), 'Tesla should still be extracted');
  assert.ok(titleCandidates.includes('SpaceX'), 'SpaceX should still be extracted');

  // 2. Person names in role/attribution contexts must not become candidates
  assert.equal(isPersonEntityInContext('Jane Doe, managing director at Acme, joined', 'Jane Doe'), true);
  assert.equal(isPersonEntityInContext('We spoke with analyst John Smith on AI', 'John Smith'), true);
  assert.equal(isPersonEntityInContext('Bob Lee of Wedbush Securities explains', 'Bob Lee'), true);
  assert.equal(isPersonEntityInContext('Chevron CEO Mike Wirth on oil', 'Chevron'), false);

  // 3. Ordinary words / malformed fragments are not extracted as explicit tickers
  const noiseCands = extractCandidatesWithProvenance('THE AND FOR ARE BUT NOT YOU', 'transcript');
  assert.equal(noiseCands.length, 0, 'Common uppercase stop words should not become ticker candidates');

  // 4. Company discussed by full name is still discoverable
  const fullNameCands = extractCandidatesWithProvenance('Apple reports record services revenue', 'title');
  assert.ok(fullNameCands.some((c) => c.candidate === 'Apple' && c.method === 'company_name'));

  // 5. Explicitly discussed valid ticker is still recognized
  const explicitCands = extractCandidatesWithProvenance('Analysts react to $NVDA and (AAPL) earnings', 'title');
  assert.ok(explicitCands.some((c) => c.candidate === 'NVDA' && c.method === 'explicit_ticker'));
  assert.ok(explicitCands.some((c) => c.candidate === 'AAPL' && c.method === 'explicit_ticker'));

  // 6. Multiple genuinely discussed companies are identified
  const multiSegs = [{ startSeconds: 5, text: 'Tesla and SpaceX could explore a merger.' }];
  const multiEv = await selectTranscriptAssetEvidence(multiSegs, new Set(), mockResolver);
  assert.deepEqual(
    multiEv.map((e) => e.asset.symbol),
    ['TSLA', 'SPCX']
  );

  // 7. Incidental valid ticker mention in a long transcript is filtered when PRIMARY exists
  const longSegs = Array.from({ length: 25 }, (_, i) => ({
    startSeconds: i * 20,
    text: i === 12 ? 'Brief mention of $NVDA in passing.' : 'Tesla vehicle deliveries grew this quarter.',
  }));
  const rawEv = await selectTranscriptAssetEvidence(longSegs, new Set(['TSLA']), mockResolver);
  assert.equal(rawEv.length, 1);
  const filtered = filterIncidentalTranscriptEvidence(rawEv, longSegs.length, true);
  assert.equal(filtered.length, 0, 'Single incidental mention in long transcript should be filtered');

  console.log('All QUORIX TV false-positive ticker tests passed.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
