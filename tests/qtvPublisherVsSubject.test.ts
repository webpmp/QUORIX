import assert from 'node:assert/strict';
import {
  extractCandidateEntities,
  stripPublisherBrandReferences,
} from '../src/server/quorixTvAssetService';

// 1. NYT report about NVIDIA -> NYT stripped from attribution, NVIDIA kept
{
  const title = "Megaspeed Executives Contacted China's Spy Agency: NYT";
  const cleaned = stripPublisherBrandReferences(title);
  assert.ok(!/\bNYT\b/.test(cleaned), `Expected NYT attribution stripped, got: ${cleaned}`);

  const desc = 'The New York Times reports that NVIDIA chips were discussed.';
  const descCandidates = extractCandidateEntities(stripPublisherBrandReferences(desc), 'title');
  assert.ok(!descCandidates.some((c) => /New York Times|NYT/i.test(c)), 'NYT publisher should be excluded');
  assert.ok(descCandidates.some((c) => /NVIDIA/i.test(c)), 'NVIDIA subject should be included');
}

// 2. CNBC report about Tesla -> TSLA/Tesla included, CNBC excluded
{
  const text = 'CNBC reports that Tesla is expanding production.';
  const candidates = extractCandidateEntities(stripPublisherBrandReferences(text), 'title');
  assert.ok(!candidates.some((c) => /CNBC/i.test(c)));
  assert.ok(candidates.some((c) => /Tesla/i.test(c)));
}

// 3. Bloomberg report about AAPL -> AAPL included, Bloomberg excluded
{
  const text = 'AAPL faces new EU probe | Bloomberg';
  const candidates = extractCandidateEntities(stripPublisherBrandReferences(text), 'title');
  assert.ok(!candidates.some((c) => /Bloomberg/i.test(c)));
  assert.ok(candidates.some((c) => /\bAAPL\b/.test(c)));
}

// 4. Reuters report about Microsoft -> Microsoft included, Reuters excluded
{
  const text = 'According to Reuters, Microsoft is investing in AI.';
  const candidates = extractCandidateEntities(stripPublisherBrandReferences(text), 'title');
  assert.ok(!candidates.some((c) => /Reuters/i.test(c)));
  assert.ok(candidates.some((c) => /Microsoft/i.test(c)));
}

// 5. Video substantively discussing NYT as a business -> NYT eligible
{
  const text = 'NYT digital subscriber growth beats estimates';
  const candidates = extractCandidateEntities(stripPublisherBrandReferences(text), 'title');
  assert.ok(candidates.some((c) => /\bNYT\b/.test(c)), 'NYT should remain eligible when it is the subject');
}

// 6. Video discussing NVIDIA and AMD substantively -> both included
{
  const text = 'NVIDIA and AMD compete in data center GPUs';
  const candidates = extractCandidateEntities(stripPublisherBrandReferences(text), 'title');
  assert.ok(candidates.some((c) => /NVIDIA/i.test(c)));
  assert.ok(candidates.some((c) => /\bAMD\b/.test(c)));
}

console.log('All QTV publisher-vs-subject regression checks passed.');
