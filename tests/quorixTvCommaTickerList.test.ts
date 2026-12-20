import assert from 'node:assert/strict';
import {
  extractCandidatesWithProvenance,
  identifyAssetsFromMetadata,
} from '../src/server/quorixTvAssetService';

const originalFetch = globalThis.fetch;

const MOCK_QUOTES: Record<string, { symbol: string; shortname: string; longname: string }> = {
  EXTR: { symbol: 'EXTR', shortname: 'Extreme Networks, Inc.', longname: 'Extreme Networks, Inc.' },
  PLTR: { symbol: 'PLTR', shortname: 'Palantir Technologies Inc.', longname: 'Palantir Technologies Inc.' },
  ANET: { symbol: 'ANET', shortname: 'Arista Networks, Inc.', longname: 'Arista Networks, Inc.' },
  NVDA: { symbol: 'NVDA', shortname: 'NVIDIA Corporation', longname: 'NVIDIA Corporation' },
  MSFT: { symbol: 'MSFT', shortname: 'Microsoft Corporation', longname: 'Microsoft Corporation' },
  AAPL: { symbol: 'AAPL', shortname: 'Apple Inc.', longname: 'Apple Inc.' },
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
    // 1. Exact regression video title: _aGspBQHlb4
    const ibdTitle =
      'Dow Soars 1,000 As Santa Claus Rally Heats Up: EXTR, PLTR, ANET In Focus | Stock Market Today';
    const cands = extractCandidatesWithProvenance(ibdTitle, 'title')
      .filter((c) => c.method === 'explicit_ticker')
      .map((c) => c.candidate);
    assert.deepEqual(cands, ['EXTR', 'PLTR', 'ANET']);

    const assets = await identifyAssetsFromMetadata({
      videoId: '_aGspBQHlb4',
      title: ibdTitle,
      description: '',
      tags: [],
      channelTitle: "Investor's Business Daily",
    });
    assert.deepEqual(
      assets.map((a) => a.symbol),
      ['EXTR', 'PLTR', 'ANET']
    );

    // 2. Other comma-separated ticker lists preserve order
    const listTitle = 'Top Movers Today: NVDA, MSFT, AAPL Lead Tech Higher';
    const listCands = extractCandidatesWithProvenance(listTitle, 'title')
      .filter((c) => c.method === 'explicit_ticker')
      .map((c) => c.candidate);
    assert.deepEqual(listCands, ['NVDA', 'MSFT', 'AAPL']);

    // 3. Geographic state/DC abbreviations after a comma remain excluded
    const geo1 = extractCandidatesWithProvenance('Fed Meeting in WASHINGTON, DC Begins', 'title')
      .filter((c) => c.method === 'explicit_ticker')
      .map((c) => c.candidate);
    assert.ok(!geo1.includes('DC'), 'Expected DC after WASHINGTON, to be skipped');

    const geo2 = extractCandidatesWithProvenance('Factory Opening in Austin, TX Announced', 'title')
      .filter((c) => c.method === 'explicit_ticker')
      .map((c) => c.candidate);
    assert.ok(!geo2.includes('TX'), 'Expected TX after Austin, to be skipped');

    // 4. Ordinary uppercase words resembling tickers remain excluded
    const ordinary = extractCandidatesWithProvenance('BIG NEWS FOR ALL, NEW CEO NOW', 'title')
      .filter((c) => c.method === 'explicit_ticker')
      .map((c) => c.candidate);
    assert.deepEqual(ordinary, []);

    console.log('All QUORIX TV comma-separated ticker list regression tests passed.');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
