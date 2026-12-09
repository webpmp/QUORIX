import assert from 'node:assert/strict';
import {
  extractCandidatesWithProvenance,
  filterIncidentalTranscriptEvidence,
  identifyAssetsFromMetadata,
  isPersonEntityInContext,
  selectTranscriptAssetEvidence,
  stripPublisherBrandReferences,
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

  // 8. Possessive known company in video title without financial keywords is still extracted
  const amazonTitleCands = extractCandidatesWithProvenance("Amazon's Robot Revolution is Just Beginning", 'title');
  assert.ok(
    amazonTitleCands.some((c) => c.candidate === 'Amazon' && c.method === 'company_name'),
    'Possessive company name in title should be extracted without requiring financial context'
  );

  const amazonNoFinTitleAssets = await identifyAssetsFromMetadata({
    videoId: 'amzn-nofin-1',
    title: 'Amazon Launches New Delivery Drones',
    channelTitle: 'Tech News',
    description: '',
    tags: [],
  });
  assert.ok(
    amazonNoFinTitleAssets.some((a) => a.symbol === 'AMZN' && a.relevance === 'PRIMARY'),
    'Amazon company-focused video without financial keywords should resolve to AMZN PRIMARY'
  );

  // 9. Incidental Amazon Rainforest documentary title should not extract Amazon
  const rainforestCands = extractCandidatesWithProvenance('Amazon Rainforest documentary', 'title');
  assert.ok(
    !rainforestCands.some((c) => c.candidate.toLowerCase() === 'amazon'),
    'Non-possessive Amazon Rainforest documentary should not extract Amazon'
  );

  // 9b. Apple false-negative fixes (title + transcript) and incidental filtering
  const applePossessiveAssets = await identifyAssetsFromMetadata({
    videoId: 'aapl-1',
    title: "Apple's Next Big Product",
    channelTitle: 'Tech News',
    description: '',
    tags: [],
  });
  assert.ok(
    applePossessiveAssets.some((a) => a.symbol === 'AAPL' && a.relevance === 'PRIMARY'),
    "Apple's Next Big Product should resolve to AAPL PRIMARY"
  );

  const appleAiAssets = await identifyAssetsFromMetadata({
    videoId: 'aapl-2',
    title: 'Apple Is Changing AI',
    channelTitle: 'Tech News',
    description: '',
    tags: [],
  });
  assert.ok(
    appleAiAssets.some((a) => a.symbol === 'AAPL' && a.relevance === 'PRIMARY'),
    'Apple Is Changing AI should resolve to AAPL PRIMARY'
  );

  const appleTranscriptSegs = [
    { startSeconds: 10, text: 'Apple unveiled its new MacBook and iPhone lineup today.' },
    { startSeconds: 30, text: 'Apple is pushing its on-device AI strategy forward.' },
  ];
  const appleTranscriptEv = await selectTranscriptAssetEvidence(appleTranscriptSegs, new Set(), mockResolver);
  assert.ok(
    appleTranscriptEv.some((e) => e.asset.symbol === 'AAPL'),
    'Apple company-focused transcript discussion should qualify AAPL'
  );

  const appleIncidentalSegs = Array.from({ length: 22 }, (_, i) => ({
    startSeconds: i * 30,
    text: i === 4 ? 'Even Apple devices use similar batteries.' : 'We are discussing general grid storage.',
  }));
  const appleIncidentalEv = await selectTranscriptAssetEvidence(
    appleIncidentalSegs,
    new Set(['TSLA']),
    async (cand, rel) =>
      cand.toLowerCase() === 'apple'
        ? { symbol: 'AAPL', name: 'Apple Inc.', category: 'STOCK', relevance: rel }
        : null
  );
  const appleIncidentalFiltered = filterIncidentalTranscriptEvidence(appleIncidentalEv, appleIncidentalSegs.length, true);
  assert.equal(appleIncidentalFiltered.length, 0, 'Incidental Apple mention in unrelated content should be filtered');

  // 10. FOX Business media-brand false-positive prevention
  const foxChannelMetaAssets = await identifyAssetsFromMetadata({
    videoId: 'fox-biz-1',
    title: 'Market Wrap Today',
    channelTitle: 'FOX Business',
    description: 'Watch more on FOX Business.',
    tags: [],
  });
  assert.ok(
    !foxChannelMetaAssets.some((a) => a.symbol === 'FOX'),
    'FOX Business channel metadata alone must not produce FOX'
  );

  const foxTitleCands = extractCandidatesWithProvenance(
    stripPublisherBrandReferences('FOX Business reports on markets'),
    'title'
  );
  assert.ok(
    !foxTitleCands.some((c) => c.candidate.toUpperCase() === 'FOX' || c.candidate.toLowerCase().includes('fox')),
    'FOX Business publisher attribution in title must not produce FOX'
  );

  const foxTranscriptSegs = [
    { startSeconds: 5, text: 'Welcome back to FOX Business.' },
    { startSeconds: 20, text: 'Here on FOX Business we are tracking the Fed.' },
    { startSeconds: 40, text: 'Stay tuned to FOX Business for more.' },
  ];
  const foxTranscriptEv = await selectTranscriptAssetEvidence(foxTranscriptSegs, new Set(), async (cand) => {
    if (cand.toLowerCase().includes('fox')) {
      return { symbol: 'FOX', name: 'Fox Corporation', category: 'STOCK', relevance: 'MENTIONED' };
    }
    return null;
  });
  assert.equal(foxTranscriptEv.length, 0, 'Repeated FOX Business mentions in transcript must not qualify FOX');

  // 11. Legitimate Fox Corporation discussion remains eligible
  const foxCorpEarningsCands = extractCandidatesWithProvenance('Fox Corporation reports Q3 earnings beat', 'title');
  assert.ok(
    foxCorpEarningsCands.some((c) => c.candidate === 'Fox Corporation' && c.method === 'company_name'),
    'Fox Corporation earnings discussion should remain eligible'
  );
  const foxCorpOpsCands = extractCandidatesWithProvenance('Fox Corporation expands streaming business operations', 'title');
  assert.ok(
    foxCorpOpsCands.some((c) => c.candidate === 'Fox Corporation' && c.method === 'company_name'),
    'Fox Corporation business operations discussion should remain eligible'
  );

  console.log('All QUORIX TV false-positive ticker tests passed.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
