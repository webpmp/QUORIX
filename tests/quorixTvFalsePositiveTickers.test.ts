import assert from 'node:assert/strict';
import {
  extractCandidatesWithProvenance,
  filterIncidentalTranscriptEvidence,
  identifyAssetsFromMetadata,
  isPersonEntityInContext,
  resolveEntityToInstrument,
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

  // 12. Quantinuum (QNT) recognition without transcript evidence & no false positive for generic quantum computing
  const quantinuumTitleAssets = await identifyAssetsFromMetadata({
    videoId: '-ENt4xzEYrc',
    title: 'Quantinuum CEO Rajeeb Hazra on Monarch Quantum investment and cybersecurity',
    channelTitle: '',
    description: '',
    tags: [],
  });
  assert.ok(
    quantinuumTitleAssets.some((a) => a.symbol === 'QNT' && a.relevance === 'PRIMARY'),
    'Quantinuum title should identify QNT as PRIMARY without transcript evidence'
  );

  const qntExplicitCands = extractCandidatesWithProvenance('Analysts initiate coverage on $QNT', 'title');
  assert.ok(
    qntExplicitCands.some((c) => c.candidate === 'QNT' && c.method === 'explicit_ticker'),
    'Explicit QNT ticker symbol should be recognized'
  );

  const genericQuantumAssets = await identifyAssetsFromMetadata({
    videoId: 'quantum-generic-1',
    title: 'How Quantum Computing Works in 2026',
    channelTitle: 'Science Channel',
    description: 'An overview of qubits and quantum computing.',
    tags: [],
  });
  assert.ok(
    !genericQuantumAssets.some((a) => a.symbol === 'QNT'),
    'Unrelated quantum computing video must not automatically identify QNT'
  );

  // 13. Cross-industry single-word company recognition without transcript evidence
  const crossIndustryCases: Array<{ title: string; expectedSymbol: string }> = [
    { title: 'Cloudflare Expands Zero Trust Network', expectedSymbol: 'NET' },
    { title: 'Caterpillar Reports Strong Construction Demand', expectedSymbol: 'CAT' },
    { title: 'UnitedHealth Group Updates Care Outlook', expectedSymbol: 'UNH' },
    { title: 'JPMorgan Reports Strong Loan Growth', expectedSymbol: 'JPM' },
    { title: 'ConocoPhillips Increases Permian Production', expectedSymbol: 'COP' },
    { title: 'PepsiCo Launches New Beverage Lineup', expectedSymbol: 'PEP' },
  ];
  for (const tc of crossIndustryCases) {
    const assets = await identifyAssetsFromMetadata({
      videoId: `audit-${tc.expectedSymbol}`,
      title: tc.title,
      channelTitle: 'Market News',
      description: '',
      tags: [],
    });
    assert.ok(
      assets.some((a) => a.symbol === tc.expectedSymbol && a.relevance === 'PRIMARY'),
      `Expected ${tc.expectedSymbol} (PRIMARY) for title: ${tc.title}`
    );
  }

  // 14. Generic industry terms & ambiguous words do not produce false-positive tickers
  const genericIndustryAssets = await identifyAssetsFromMetadata({
    videoId: 'generic-tech-1',
    title: 'Artificial Intelligence and Cloud Computing Trends',
    channelTitle: 'Tech Explained',
    description: 'A look at semiconductors and cybersecurity.',
    tags: [],
  });
  assert.equal(genericIndustryAssets.length, 0, 'Generic industry terms must not produce ticker matches');

  const ambiguousWordsAssets = await identifyAssetsFromMetadata({
    videoId: 'ambiguous-words-1',
    title: 'Best Target Practice for Open Discussions',
    channelTitle: 'General Channel',
    description: '',
    tags: [],
  });
  assert.equal(ambiguousWordsAssets.length, 0, 'Ambiguous common English words without context must not produce tickers');

  // 15. Previously unresolved single-word companies now resolve via COMPANY_SEARCH_ALIASES
  const aliasCases: Array<{ title: string; expectedSymbol: string }> = [
    { title: 'Schwab Reports Strong Client Asset Growth', expectedSymbol: 'SCHW' },
    { title: 'Cigna Expands Healthcare Services', expectedSymbol: 'CI' },
    { title: 'Hershey Raises Cocoa Supply Outlook', expectedSymbol: 'HSY' },
    { title: 'Schlumberger Expands Offshore Drilling Services', expectedSymbol: 'SLB' },
  ];
  for (const tc of aliasCases) {
    const assets = await identifyAssetsFromMetadata({
      videoId: `alias-${tc.expectedSymbol}`,
      title: tc.title,
      channelTitle: 'Market News',
      description: '',
      tags: [],
    });
    assert.ok(
      assets.some((a) => a.symbol === tc.expectedSymbol && a.relevance === 'PRIMARY'),
      `Expected ${tc.expectedSymbol} (PRIMARY) for title: ${tc.title}`
    );
  }

  // 16. Direct-ticker fallback for recovered equities & rejection of invalid/preferred tickers
  const fallbackAliasCases: Array<{ title: string; expectedSymbol: string }> = [
    { title: 'Qorvo Expands RF Chip Production', expectedSymbol: 'QRVO' },
    { title: 'Agilent Announces New Lab Diagnostics', expectedSymbol: 'A' },
    { title: 'Roku Grows Streaming Ad Revenue', expectedSymbol: 'ROKU' },
  ];
  for (const tc of fallbackAliasCases) {
    const assets = await identifyAssetsFromMetadata({
      videoId: `fallback-${tc.expectedSymbol}`,
      title: tc.title,
      channelTitle: 'Market News',
      description: '',
      tags: [],
    });
    assert.ok(
      assets.some((a) => a.symbol === tc.expectedSymbol && a.relevance === 'PRIMARY'),
      `Expected ${tc.expectedSymbol} (PRIMARY) for title: ${tc.title}`
    );
  }

  const invalidTicker = await resolveEntityToInstrument('ZZZZZZ', 'PRIMARY', 'explicit_ticker');
  assert.equal(invalidTicker, null, 'Invalid ticker ZZZZZZ must be rejected');

  const preferredShare = await resolveEntityToInstrument('ALL-PI', 'PRIMARY', 'explicit_ticker');
  assert.equal(preferredShare, null, 'Preferred share ALL-PI must be rejected');

  const genericLetterA = await identifyAssetsFromMetadata({
    videoId: 'generic-letter-a',
    title: 'A New Era for Global Markets',
    channelTitle: 'Market News',
    description: '',
    tags: [],
  });
  assert.ok(
    !genericLetterA.some((a) => a.symbol === 'A'),
    'Generic title containing the letter A must not match Agilent (A)'
  );

  // 17. Generic "Silicon Valley" mentions must not produce SVAQ; explicit SVAQ still resolves
  const siliconValleyCands = extractCandidatesWithProvenance(
    'Silicon Valley startups and Silicon Valley investors are backing Anthropic and Google.',
    'transcript'
  );
  assert.ok(
    !siliconValleyCands.some((c) => c.candidate.toLowerCase() === 'silicon valley'),
    'Generic Silicon Valley phrase must not be extracted as a company_name candidate'
  );

  const explicitSvaq = await resolveEntityToInstrument('SVAQ', 'PRIMARY', 'explicit_ticker');
  assert.equal(explicitSvaq?.symbol, 'SVAQ', 'Explicit SVAQ ticker reference must still resolve');

  // 18. Deterministic check for Hmjn7lxsdGQ metadata: SVAQ absent, ANT and GOOG present (no live YouTube fetch)
  const hmjnAssets = await identifyAssetsFromMetadata({
    videoId: 'Hmjn7lxsdGQ',
    title: 'Silicon Valley startups and investors are backing Anthropic and Alphabet (GOOG).',
    channelTitle: 'Tech News',
    description: '',
    tags: [],
  });
  const hmjnSymbols = hmjnAssets.map((a) => a.symbol);
  assert.ok(!hmjnSymbols.includes('SVAQ'), 'Hmjn7lxsdGQ must not include SVAQ');
  assert.ok(hmjnSymbols.includes('ANT'), 'Hmjn7lxsdGQ must retain ANT');
  assert.ok(hmjnSymbols.includes('GOOG'), 'Hmjn7lxsdGQ must retain GOOG');

  // 19. JD Vance must not produce JD; JD.com and $JD still resolve to JD
  const jdVanceAssets = await identifyAssetsFromMetadata({
    videoId: 'jd-vance-generic',
    title: 'JD Vance speaks on economic policy',
    channelTitle: 'News Channel',
    description: '',
    tags: [],
  });
  assert.ok(!jdVanceAssets.some((a) => a.symbol === 'JD'), 'Generic JD Vance title must not produce JD');

  const { getQuorixTvVideoAssets } = await import('../src/server/quorixTvAssetService.js');
  const oTbAssets = await getQuorixTvVideoAssets('O-_TB8zcLO0', '', null);
  assert.ok(!oTbAssets.assets.some((a) => a.symbol === 'JD'), 'Video O-_TB8zcLO0 must not produce JD from JD Vance');

  const jdComResolved = await resolveEntityToInstrument('JD.com', 'PRIMARY', 'company_name');
  assert.equal(jdComResolved?.symbol, 'JD', 'Genuine JD.com reference must still resolve to JD');

  const explicitJdCands = extractCandidatesWithProvenance('Analysts upgrade $JD', 'title');
  assert.ok(
    explicitJdCands.some((c) => c.candidate === 'JD' && c.method === 'explicit_ticker'),
    'Explicit $JD ticker reference must still be recognized'
  );

  console.log('All QUORIX TV false-positive ticker tests passed.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
