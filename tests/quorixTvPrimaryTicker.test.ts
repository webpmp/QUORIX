import assert from 'node:assert/strict';
import {
  filterIncidentalTranscriptEvidence,
  identifyAssetsFromMetadata,
  selectTranscriptAssetEvidence,
  type EntityResolverFn,
  type IdentifiedAssetRaw,
} from '../src/server/quorixTvAssetService';

const MOCK_INSTRUMENTS: Record<string, IdentifiedAssetRaw> = {
  chevron: { symbol: 'CVX', name: 'Chevron Corporation', category: 'STOCK', relevance: 'PRIMARY' },
  cvx: { symbol: 'CVX', name: 'Chevron Corporation', category: 'STOCK', relevance: 'PRIMARY' },
  nvidia: { symbol: 'NVDA', name: 'NVIDIA Corporation', category: 'STOCK', relevance: 'MENTIONED' },
  nvda: { symbol: 'NVDA', name: 'NVIDIA Corporation', category: 'STOCK', relevance: 'MENTIONED' },
  apple: { symbol: 'AAPL', name: 'Apple Inc.', category: 'STOCK', relevance: 'PRIMARY' },
  aapl: { symbol: 'AAPL', name: 'Apple Inc.', category: 'STOCK', relevance: 'PRIMARY' },
};

const mockResolver: EntityResolverFn = async (candidate, relevance) => {
  const hit = MOCK_INSTRUMENTS[candidate.trim().toLowerCase()];
  return hit ? { ...hit, relevance } : null;
};

async function run() {
  // 1. Interview with Chevron's CEO identifies CVX as PRIMARY
  const chevronMeta = await identifyAssetsFromMetadata({
    videoId: 'i0KSQSETArU',
    title: 'Chevron CEO Wirth on Blue Texas, Permitting Reform, Oil Market',
    description:
      'Chevron CEO Mike Wirth discusses the potential business impact of the blue wave in Texas and capex spend for 2027.',
    channelTitle: 'Bloomberg Television',
    tags: [],
  });
  assert.equal(chevronMeta[0]?.symbol, 'CVX', 'Expected CVX as primary ticker for Chevron CEO interview');
  assert.equal(chevronMeta[0]?.relevance, 'PRIMARY');

  // 2. Incidental mentions of NVIDIA / NVDA in a long transcript do not override or clutter CVX
  const longSegments = Array.from({ length: 25 }, (_, i) => ({
    startSeconds: i * 30,
    text:
      i === 10
        ? 'How does the AI trade and the NVIDIA story affect power demand?'
        : i === 18
          ? 'Do you find it odd that NVIDIA had this kind of run?'
          : 'We are focused on disciplined capital allocation in the Permian Basin.',
  }));
  const rawEvidence = await selectTranscriptAssetEvidence(longSegments, new Set(['CVX']), mockResolver);
  assert.equal(rawEvidence.length, 1);
  assert.equal(rawEvidence[0].asset.symbol, 'NVDA');
  assert.equal(rawEvidence[0].mentionCount, 2);

  const filtered = filterIncidentalTranscriptEvidence(rawEvidence, longSegments.length, true);
  assert.equal(filtered.length, 0, 'Incidental NVDA mentions (< 3 segments) should be filtered when PRIMARY exists');

  // 3. Multi-company discussion preserves primary subject and keeps repeatedly discussed secondary company
  const repeatedSegments = Array.from({ length: 25 }, (_, i) => ({
    startSeconds: i * 30,
    text:
      i === 2 || i === 8 || i === 14
        ? 'NVIDIA data center demand is driving natural gas power generation.'
        : 'Oil and gas supply remains balanced.',
  }));
  const repeatedEvidence = await selectTranscriptAssetEvidence(repeatedSegments, new Set(['CVX']), mockResolver);
  const kept = filterIncidentalTranscriptEvidence(repeatedEvidence, repeatedSegments.length, true);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].asset.symbol, 'NVDA');
  assert.equal(kept[0].asset.relevance, 'MENTIONED');

  // 4. Existing legitimate ticker identification continues to work
  const appleMeta = await identifyAssetsFromMetadata({
    videoId: 'test-aapl',
    title: 'Apple (AAPL) Q4 Earnings Breakdown',
    description: 'Analysts react to Apple hardware margins.',
    channelTitle: 'Market Desk',
    tags: [],
  });
  assert.equal(appleMeta[0]?.symbol, 'AAPL');
  assert.equal(appleMeta[0]?.relevance, 'PRIMARY');

  // 5. Videos without a confidently identifiable primary company do not receive an invented ticker
  const genericMeta = await identifyAssetsFromMetadata({
    videoId: 'test-generic',
    title: 'Macro Outlook: Inflation, Rates, and Bond Yields',
    description: 'Economists debate the path of interest rates in 2027.',
    channelTitle: 'Macro Live',
    tags: [],
  });
  assert.equal(genericMeta.length, 0, 'Generic macro video should not manufacture a ticker');

  console.log('All QUORIX TV primary ticker regression tests passed.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
