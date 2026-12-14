import assert from 'node:assert/strict';
import {
  extractCandidateEntities,
  parseCaptionPayload,
  selectTranscriptAssetEvidence,
  type IdentifiedAssetRaw,
  type EntityResolverFn,
} from '../src/server/quorixTvAssetService.js';

const MOCK_UNIVERSE: Record<string, IdentifiedAssetRaw> = {
  NVDA: { symbol: 'NVDA', name: 'NVIDIA Corporation', category: 'STOCK', relevance: 'MENTIONED' },
  ET: { symbol: 'ET', name: 'Energy Transfer LP', category: 'STOCK', relevance: 'MENTIONED' },
  AAPL: { symbol: 'AAPL', name: 'Apple Inc.', category: 'STOCK', relevance: 'MENTIONED' },
  MSFT: { symbol: 'MSFT', name: 'Microsoft Corporation', category: 'STOCK', relevance: 'MENTIONED' },
};

const mockResolver: EntityResolverFn = async (candidate, relevance) => {
  const upper = candidate.trim().toUpperCase();
  if (MOCK_UNIVERSE[upper]) {
    return { ...MOCK_UNIVERSE[upper], relevance };
  }
  const lower = candidate.trim().toLowerCase();
  if (lower.includes('energy transfer')) {
    return { ...MOCK_UNIVERSE.ET, relevance };
  }
  if (lower.includes('nvidia')) {
    return { ...MOCK_UNIVERSE.NVDA, relevance };
  }
  return null;
};

async function runTests() {
  // 1 & 2. Parse manually supplied XML captions
  const xmlPayload = `<?xml version="1.0" encoding="utf-8" ?>
    <transcript>
      <text start="12.5" dur="4.0">NVDA shares are rallying today ahead of earnings.</text>
      <text start="25.0" dur="3.5">We are also watching Energy Transfer stock for pipeline yield.</text>
    </transcript>`;
  const xmlSegments = parseCaptionPayload(xmlPayload);
  assert.equal(xmlSegments.length, 2, 'Should parse 2 XML caption segments');
  assert.equal(xmlSegments[0].startSeconds, 12.5);

  // 3. Parse automatically generated JSON3 captions
  const json3Payload = JSON.stringify({
    events: [
      { tStartMs: 5000, segs: [{ utf8: 'Welcome back at 9:30 AM ET.' }] },
      { tStartMs: 15000, segs: [{ utf8: 'NVDA and AAPL are leading the market.' }] },
    ],
  });
  const json3Segments = parseCaptionPayload(json3Payload);
  assert.equal(json3Segments.length, 2, 'Should parse 2 JSON3 caption segments');
  assert.equal(json3Segments[0].startSeconds, 5);

  // 4. Parse WebVTT captions & handle empty/malformed payloads gracefully
  const vttPayload = `WEBVTT

00:00:10.000 --> 00:00:14.000
MSFT cloud revenue beat expectations.
`;
  const vttSegments = parseCaptionPayload(vttPayload);
  assert.equal(vttSegments.length, 1, 'Should parse 1 WebVTT caption segment');
  assert.equal(vttSegments[0].startSeconds, 10);
  assert.deepEqual(parseCaptionPayload(''), [], 'Empty payload returns []');
  assert.deepEqual(parseCaptionPayload('{invalid json'), [], 'Malformed payload returns []');

  // 5, 6, 7, 8, 9. Extract NVDA & Energy Transfer (ET), reject Eastern Time (ET) & ordinary words, deduplicate
  const mixedSegments = [
    { startSeconds: 10, text: 'Good morning, markets open at 9:30 AM ET and 6:30 AM PT.' },
    { startSeconds: 20, text: 'ALL investors CAN see NOW that FOR the BIG move, $NVDA stock is leading.' },
    { startSeconds: 30, text: 'Energy Transfer LP (NYSE: ET) shares are up 2% on strong volume.' },
    { startSeconds: 40, text: '$NVDA continues to gain, and $NVDA volume is surging.' },
  ];

  const evidence = await selectTranscriptAssetEvidence(mixedSegments, new Set(), mockResolver);
  const symbols = evidence.map((e) => e.asset.symbol);
  assert.ok(symbols.includes('NVDA'), 'Should identify NVDA from caption');
  assert.ok(symbols.includes('ET'), 'Should identify ET from Energy Transfer in securities context');
  assert.equal(
    symbols.filter((s) => s === 'NVDA').length,
    1,
    'Should not create duplicate entries for repeated NVDA mentions'
  );

  // 7. Pure Eastern Time reference must NOT identify ET
  const etOnlySegments = [
    { startSeconds: 5, text: 'Join us live at 4:00 PM ET for the closing bell.' },
  ];
  const etOnlyEvidence = await selectTranscriptAssetEvidence(etOnlySegments, new Set(), mockResolver);
  assert.equal(
    etOnlyEvidence.some((e) => e.asset.symbol === 'ET'),
    false,
    'Should not identify ET from Eastern Time reference'
  );

  // 10. Incremental live-stream segment filtering
  const liveBatch1 = mixedSegments.filter((s) => s.startSeconds <= 20);
  const liveBatch2 = mixedSegments.filter((s) => s.startSeconds > 20);
  const ev1 = await selectTranscriptAssetEvidence(liveBatch1, new Set(), mockResolver);
  const existingAfterBatch1 = new Set(ev1.map((e) => e.asset.symbol));
  const ev2 = await selectTranscriptAssetEvidence(liveBatch2, existingAfterBatch1, mockResolver);
  assert.deepEqual(
    ev1.map((e) => e.asset.symbol),
    ['NVDA'],
    'First live batch should identify NVDA'
  );
  assert.deepEqual(
    ev2.map((e) => e.asset.symbol),
    ['ET'],
    'Second live batch should incrementally identify ET without duplicating NVDA'
  );

  // 11. Video isolation: separate calls with separate existingSymbols do not leak state
  const videoA = await selectTranscriptAssetEvidence(
    [{ startSeconds: 1, text: '$NVDA stock is up today.' }],
    new Set(),
    mockResolver
  );
  const videoB = await selectTranscriptAssetEvidence(
    [{ startSeconds: 1, text: '$MSFT stock is up today.' }],
    new Set(),
    mockResolver
  );
  assert.deepEqual(videoA.map((e) => e.asset.symbol), ['NVDA']);
  assert.deepEqual(videoB.map((e) => e.asset.symbol), ['MSFT']);

  // 12. AM/PM time-period false-positive protections
  assert.equal(
    extractCandidateEntities('Live Market Coverage 8 AM - 3:30 PM ET', 'title').includes('AM'),
    false,
    '8 AM should not be extracted as ticker AM'
  );
  assert.equal(
    extractCandidateEntities('Live Market Coverage 8 AM - 3:30 PM ET', 'title').includes('PM'),
    false,
    '3:30 PM should not be extracted as ticker PM'
  );
  assert.equal(
    extractCandidateEntities('This morning and tomorrow afternoon broadcast schedule', 'title').length,
    0,
    'Morning/afternoon schedule references should not generate ticker candidates'
  );
  assert.equal(
    extractCandidateEntities('I am going to check the pm session', 'title').length,
    0,
    'Ordinary lowercase am/pm should not be treated as securities'
  );
  assert.ok(
    extractCandidateEntities('Antero Midstream ($AM) and Philip Morris ($PM) stock rally', 'title').includes('AM'),
    'Explicit $AM in financial context should still be accepted'
  );
  assert.ok(
    extractCandidateEntities('Antero Midstream ($AM) and Philip Morris ($PM) stock rally', 'title').includes('PM'),
    'Explicit $PM in financial context should still be accepted'
  );
  for (const phrase of [
    'this AM',
    'this PM',
    'AM market update',
    'PM market update',
    'stocks to watch this AM',
    'PM earnings show',
  ]) {
    const extracted = extractCandidateEntities(phrase, 'title');
    assert.equal(extracted.includes('AM'), false, `"${phrase}" should not extract AM`);
    assert.equal(extracted.includes('PM'), false, `"${phrase}" should not extract PM`);
  }
  assert.ok(
    extractCandidateEntities('Antero Midstream and Philip Morris report earnings', 'title').includes('Antero Midstream'),
    'Company name Antero Midstream should remain supported'
  );
  assert.ok(
    extractCandidateEntities('Antero Midstream and Philip Morris report earnings', 'title').includes('Philip Morris'),
    'Company name Philip Morris should remain supported'
  );

  // 13. ELON / MAIN false-positive protections (including ALL-CAPS transcripts like wbTKq0K2Rc4)
  const elonMainTranscript = [
    { startSeconds: 10, text: 'ELON MUSK TESTIFIED ABOUT THE MAIN REASON FOR THE DELAY.' },
    { startSeconds: 20, text: 'Mainly, the main issue was supply chain timing.' },
  ];
  const elonMainEvidence = await selectTranscriptAssetEvidence(elonMainTranscript, new Set(), mockResolver);
  assert.equal(
    elonMainEvidence.some((e) => e.asset.symbol === 'ELON'),
    false,
    'Elon Musk mention without security context should not extract ELON'
  );
  assert.equal(
    elonMainEvidence.some((e) => e.asset.symbol === 'MAIN'),
    false,
    'Ordinary word MAIN/main should not extract MAIN'
  );

  const explicitElonMain = [
    { startSeconds: 10, text: 'Traders are watching $ELON token and Main Street Capital ($MAIN) dividend.' },
  ];
  const explicitEvidence = await selectTranscriptAssetEvidence(
    explicitElonMain,
    new Set(),
    async (candidate, relevance) => {
      const upper = candidate.trim().toUpperCase();
      if (upper === 'ELON') return { symbol: 'ELON', name: 'Dogelon Mars', category: 'CRYPTO', relevance };
      if (upper === 'MAIN' || candidate.toLowerCase().includes('main street capital')) {
        return { symbol: 'MAIN', name: 'Main Street Capital', category: 'STOCK', relevance };
      }
      return null;
    }
  );
  assert.ok(
    explicitEvidence.some((e) => e.asset.symbol === 'ELON'),
    'Explicit $ELON crypto reference should be accepted'
  );
  assert.ok(
    explicitEvidence.some((e) => e.asset.symbol === 'MAIN'),
    'Explicit $MAIN / Main Street Capital reference should be accepted'
  );

  // 14. SanDisk (SNDK) and Bitcoin (BTC) from NjpUng4NQr8 transcript excerpts
  const njpSegments = [
    { startSeconds: 18.351, text: 'IN SOME OF THE SELLING AS WELL. SANDISK, ONE OF YOUR BIGGEST' },
    { startSeconds: 31.564, text: 'KEEP AN EYE ON THE CRYPTO WORLD AS WELL AFTER BITCOIN DROPPED' },
    { startSeconds: 50.0, text: 'Traders also noted $SNDK and $BTC volume.' },
  ];
  const njpEvidence = await selectTranscriptAssetEvidence(
    njpSegments,
    new Set(),
    async (candidate, relevance) => {
      const upper = candidate.trim().toUpperCase();
      if (upper === 'SANDISK' || upper === 'SNDK') {
        return { symbol: 'SNDK', name: 'Sandisk Corporation', category: 'STOCK', relevance };
      }
      if (upper === 'BITCOIN' || upper === 'BTC') {
        return { symbol: 'BTC', name: 'Bitcoin', category: 'CRYPTO', relevance };
      }
      return null;
    }
  );
  assert.ok(
    njpEvidence.some((e) => e.asset.symbol === 'SNDK'),
    'SanDisk mention without explicit ticker should extract SNDK'
  );
  assert.ok(
    njpEvidence.some((e) => e.asset.symbol === 'BTC'),
    'Bitcoin mention without explicit ticker should extract BTC'
  );

  // 15. Full-transcript extraction beyond 4,000 characters (prevents truncation regression)
  const fillerText = 'Markets are digesting macroeconomic data and bond yields today. '.repeat(75); // > 4,500 chars
  assert.ok(fillerText.length > 4000, 'Filler must exceed 4,000 characters');
  const longTranscriptSegments = [
    { startSeconds: 15, text: 'SanDisk shares are moving higher in early trading.' },
    { startSeconds: 120, text: fillerText },
    { startSeconds: 450, text: 'Meanwhile, Bitcoin is trading higher on strong volume.' },
    { startSeconds: 460, text: 'SanDisk also reported strong enterprise demand.' },
  ];
  const longEvidence = await selectTranscriptAssetEvidence(
    longTranscriptSegments,
    new Set(),
    async (candidate, relevance) => {
      const upper = candidate.trim().toUpperCase();
      if (upper === 'SANDISK' || upper === 'SNDK') {
        return { symbol: 'SNDK', name: 'Sandisk Corporation', category: 'STOCK', relevance };
      }
      if (upper === 'BITCOIN' || upper === 'BTC') {
        return { symbol: 'BTC', name: 'Bitcoin', category: 'CRYPTO', relevance };
      }
      return null;
    }
  );
  assert.deepEqual(
    longEvidence.map((e) => ({ symbol: e.asset.symbol, ts: e.timestampSeconds })),
    [
      { symbol: 'SNDK', ts: 15 },
      { symbol: 'BTC', ts: 450 },
    ],
    'Should extract both early (<4000 chars) and late (>4000 chars) mentions in chronological order without duplicates'
  );

  // 13. Explicit cashtags and exchange-qualified tickers after a comma are deliberate and must not be
  //     mistaken for geographic abbreviations (regression: "the BIG move, $NVDA" returned nothing)
  assert.deepEqual(
    extractCandidateEntities('the BIG move, $NVDA stock is leading.', 'transcript'),
    ['NVDA'],
    'Cashtag after a comma must still be extracted'
  );
  assert.deepEqual(
    extractCandidateEntities('Shares rose today, (NYSE: ET) is up.', 'transcript'),
    ['ET'],
    'Exchange-qualified ticker after a comma must still be extracted'
  );
  assert.equal(
    extractCandidateEntities('Meeting in Washington, DC today.', 'transcript').includes('DC'),
    false,
    'Geographic DC after a comma must still be skipped'
  );

  console.log('All QUORIX TV caption fallback tests passed.');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
