import assert from 'node:assert/strict';
import {
  extractCandidatesWithProvenance,
  identifyAssetsFromMetadata,
  resolveEntityToInstrument,
} from '../src/server/quorixTvAssetService';

const originalFetch = globalThis.fetch;

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input.toString();
  if (url.includes('finance.yahoo.com/v1/finance/search')) {
    const parsed = new URL(url);
    const q = (parsed.searchParams.get('q') || '').toUpperCase();
    if (q === 'BB' || q === 'BLACKBERRY') {
      return new Response(
        JSON.stringify({
          quotes: [
            {
              symbol: 'BB',
              shortname: 'BlackBerry Limited',
              longname: 'BlackBerry Limited',
              quoteType: 'EQUITY',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ quotes: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return originalFetch(input);
}) as typeof fetch;

async function run() {
  try {
    const title =
      'BlackBerry CEO: QNX is on fire thanks to transition to high-performance compute architecture';
    const description =
      "John Giamatteo, BlackBerry CEO, joins 'Power Lunch' to discuss Q3 earnings, the company's best year since 2003. Giamatteo discusses QNX software driving growth.";

    // 1. BlackBerry is extracted as a single-word company candidate from the title
    const cands = extractCandidatesWithProvenance(title, 'title');
    assert.ok(
      cands.some((c) => c.candidate === 'BlackBerry' && c.method === 'company_name'),
      'Expected BlackBerry to be extracted from video title'
    );

    // 2. BlackBerry resolves to BB (EQUITY) via the local company registry
    const resolved = await resolveEntityToInstrument('BlackBerry', 'PRIMARY', 'company_name');
    assert.equal(resolved?.symbol, 'BB');
    assert.ok(resolved?.name && /blackberry/i.test(resolved.name));
    assert.equal(resolved?.category, 'STOCK');
    assert.equal(resolved?.relevance, 'PRIMARY');

    // 3. Full metadata identification for video d7o2e-WG3aI includes BB as PRIMARY
    const assets = await identifyAssetsFromMetadata({
      videoId: 'd7o2e-WG3aI',
      title,
      description,
      tags: ['CNBC', 'Business', 'News', 'Power Lunch'],
      channelTitle: 'CNBC Television',
    });
    assert.ok(
      assets.some((a) => a.symbol === 'BB' && a.relevance === 'PRIMARY'),
      'Expected BB to be identified as a PRIMARY asset for video d7o2e-WG3aI'
    );

    console.log('All QUORIX TV BlackBerry-to-BB alias tests passed.');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
