import assert from 'node:assert/strict';
import {
  extractCandidatesWithProvenance,
  resolveEntityToInstrument,
} from '../src/server/quorixTvAssetService';

const originalFetch = globalThis.fetch;

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = typeof input === 'string' ? input : input.toString();
  if (
    url.includes('query1.finance.yahoo.com/v1/finance/search') ||
    url.includes('query2.finance.yahoo.com/v1/finance/search')
  ) {
    const parsed = new URL(url);
    const q = (parsed.searchParams.get('q') || '').toLowerCase();
    if (q === 'alphabet' || q === 'goog' || q === 'googl') {
      return new Response(
        JSON.stringify({
          quotes: [
            {
              symbol: q === 'googl' ? 'GOOGL' : 'GOOG',
              shortname: 'Alphabet Inc.',
              longname: 'Alphabet Inc.',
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
  throw new Error(`Unexpected network request in quorixTvGoogleAlias.test.ts: ${url}`);
}) as typeof fetch;

async function run() {
  try {
    // 1. Google extracted from the actual video title
    const title = 'Google rolls out Gemini agent and virtual AI coworkers';
    const cands = extractCandidatesWithProvenance(title, 'title');
    assert.ok(
      cands.some((c) => c.candidate === 'Google' && c.method === 'company_name'),
      'Expected Google to be extracted from video title'
    );

    // 2. Google resolves to Alphabet (GOOG) via alias
    const googleRes = await resolveEntityToInstrument('Google', 'PRIMARY', 'company_name');
    assert.equal(googleRes?.symbol, 'GOOG');
    assert.equal(googleRes?.name, 'Alphabet Inc.');
    assert.equal(googleRes?.relevance, 'PRIMARY');

    // 3. Google LLC resolves to Alphabet (GOOG)
    const googleLlcRes = await resolveEntityToInstrument('Google LLC', 'PRIMARY', 'company_name');
    assert.equal(googleLlcRes?.symbol, 'GOOG');
    assert.equal(googleLlcRes?.name, 'Alphabet Inc.');

    // 4. Google Inc resolves to Alphabet (GOOG)
    const googleIncRes = await resolveEntityToInstrument('Google Inc', 'PRIMARY', 'company_name');
    assert.equal(googleIncRes?.symbol, 'GOOG');
    assert.equal(googleIncRes?.name, 'Alphabet Inc.');

    // 5. Alphabet resolves through direct lookup
    const alphabetRes = await resolveEntityToInstrument('Alphabet', 'PRIMARY', 'company_name');
    assert.equal(alphabetRes?.symbol, 'GOOG');
    assert.equal(alphabetRes?.name, 'Alphabet Inc.');

    // 6. Explicit GOOG / GOOGL share-class tickers remain unchanged
    const googRes = await resolveEntityToInstrument('GOOG', 'PRIMARY', 'explicit_ticker');
    assert.equal(googRes?.symbol, 'GOOG');
    const googlRes = await resolveEntityToInstrument('GOOGL', 'PRIMARY', 'explicit_ticker');
    assert.equal(googlRes?.symbol, 'GOOGL');

    console.log('All QUORIX TV Google-to-Alphabet alias tests passed.');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
