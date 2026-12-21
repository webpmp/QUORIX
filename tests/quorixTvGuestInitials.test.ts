import assert from 'node:assert/strict';
import {
  identifyAssetsFromMetadata,
  shouldExcludeBareTwoLetterSpeakerPrefix,
} from '../src/server/quorixTvAssetService';

const originalFetch = globalThis.fetch;

const MOCK_QUOTES: Record<string, { symbol: string; shortname: string; longname: string }> = {
  KG: { symbol: 'KG', shortname: 'Kestrel Group Ltd', longname: 'Kestrel Group Ltd' },
  ANT: { symbol: 'ANT', shortname: 'Anthropic, PBC', longname: 'Anthropic, PBC' },
  ASML: { symbol: 'ASML', shortname: 'ASML Holding N.V.', longname: 'ASML Holding N.V.' },
  BA: { symbol: 'BA', shortname: 'The Boeing Company', longname: 'The Boeing Company' },
  GE: { symbol: 'GE', shortname: 'GE Aerospace', longname: 'GE Aerospace' },
};

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input.toString();
  if (url.includes('finance.yahoo.com/v1/finance/search')) {
    const parsed = new URL(url);
    const q = (parsed.searchParams.get('q') || '').toUpperCase();
    const hit = MOCK_QUOTES[q];
    return new Response(
      JSON.stringify({
        quotes: hit ? [{ ...hit, quoteType: 'EQUITY' }] : [],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  return originalFetch(input);
}) as typeof fetch;

async function run() {
  try {
    // 1. Exact Schwab video YTQGeFlyXqE: KG is guest Kevin Green, not Kestrel Group Ltd
    const schwabTitle =
      'KG: ANT Drags Down NDX as ASML, Global AI Stocks Move on U.S. Chip Restrictions';
    const schwabDesc =
      "The holiday-shortened trading week sees the Nasdaq-100 (NDX) moving lower thanks in large part to Anthropic (ANT) selling off. Kevin Green explains how index and ETF rebalancing ahead of the new year add volatility to Monday's session. KG then offers his takeaways on the greater tech trade following the U.S. Senate passing a bill restricting some AI chip exports. He argues ASML (ASML) and other international stocks tied to the AI trade will face headwinds from the domestic legislation.";

    const schwabAssets = await identifyAssetsFromMetadata({
      videoId: 'YTQGeFlyXqE',
      title: schwabTitle,
      description: schwabDesc,
      tags: [],
      channelTitle: 'Schwab Network',
    });
    const schwabSymbols = schwabAssets.map((a) => a.symbol);
    assert.ok(!schwabSymbols.includes('KG'), `Expected KG to be excluded, got ${schwabSymbols.join(', ')}`);
    assert.ok(schwabSymbols.includes('ANT'), 'Expected ANT to be retained');
    assert.ok(schwabSymbols.includes('ASML'), 'Expected ASML to be retained');

    // 2. Guest prefix KG without company discussion is excluded
    assert.equal(
      shouldExcludeBareTwoLetterSpeakerPrefix(
        { symbol: 'KG', name: 'Kestrel Group Ltd', category: 'STOCK', relevance: 'PRIMARY' },
        'KG: Tech Stocks Pull Back Ahead of Fed Meeting',
        'KG shares his outlook on rates and equities.'
      ),
      true
    );

    // 3. Legitimate KG mention with company context or explicit $KG / (KG) is preserved
    assert.equal(
      shouldExcludeBareTwoLetterSpeakerPrefix(
        { symbol: 'KG', name: 'Kestrel Group Ltd', category: 'STOCK', relevance: 'PRIMARY' },
        'KG: Kestrel Group Posts Strong Quarterly Earnings',
        'Kestrel Group reported revenue growth this quarter.'
      ),
      false
    );
    assert.equal(
      shouldExcludeBareTwoLetterSpeakerPrefix(
        { symbol: 'KG', name: 'Kestrel Group Ltd', category: 'STOCK', relevance: 'PRIMARY' },
        'KG: Shares Jump After Guidance Raise',
        'Analysts upgraded Kestrel Group (KG) following earnings.'
      ),
      false
    );

    // 4. Other short 2-letter tickers in normal title positions remain intact
    const shortAssets = await identifyAssetsFromMetadata({
      videoId: 'short-tickers-1',
      title: 'Industrials Rally: BA, GE Lead Gains Today',
      description: 'Boeing and GE Aerospace outperform.',
      tags: [],
      channelTitle: 'CNBC Television',
    });
    const shortSymbols = shortAssets.map((a) => a.symbol);
    assert.ok(shortSymbols.includes('BA'), 'Expected BA to be retained');
    assert.ok(shortSymbols.includes('GE'), 'Expected GE to be retained');

    // 5. BlackBerry (BB) via company registry remains intact
    const bbAssets = await identifyAssetsFromMetadata({
      videoId: 'd7o2e-WG3aI',
      title: 'BlackBerry CEO: QNX is on fire thanks to transition to high-performance compute architecture',
      description: '',
      tags: [],
      channelTitle: 'CNBC Television',
    });
    assert.ok(bbAssets.some((a) => a.symbol === 'BB'), 'Expected BB to be retained');

    console.log('All QUORIX TV guest initials / KG false-positive tests passed.');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
