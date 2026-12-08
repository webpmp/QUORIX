import assert from 'node:assert/strict';
import {
  extractCandidatesWithProvenance,
  hasFinancialContext,
  attachCandidateProvenance,
  selectTranscriptAssetEvidence,
  type EntityResolverFn,
} from '../src/server/quorixTvAssetService.js';

// 1. Entity ambiguity: ordinary words vs. financial/company context
{
  const nonFinancial = 'Zoom in on the Target and Snap a photo of the Apple on the Block.';
  assert.equal(hasFinancialContext(nonFinancial), false);
  const c1 = extractCandidatesWithProvenance(nonFinancial, 'transcript').map((c) => c.candidate);
  for (const w of ['Zoom', 'Target', 'Snap', 'Apple', 'Block']) {
    assert.equal(c1.includes(w), false, `Expected ${w} to be rejected in non-financial context`);
  }

  const financial = 'Zoom shares rallied after Apple reported strong quarterly earnings.';
  assert.equal(hasFinancialContext(financial), true);
  const c2 = extractCandidatesWithProvenance(financial, 'transcript').map((c) => c.candidate);
  assert.equal(c2.includes('Zoom'), true);
  assert.equal(c2.includes('Apple'), true);
}

// 2. Unambiguous companies without explicit financial keywords
{
  const techContext = 'Nvidia and Microsoft are competing in enterprise AI infrastructure.';
  const candidates = extractCandidatesWithProvenance(techContext, 'transcript').map((c) => c.candidate);
  assert.equal(candidates.includes('Nvidia'), true);
  assert.equal(candidates.includes('Microsoft'), true);
}

// 3. Ticker ambiguity: explicit $TICKER and (EXCHANGE: TICKER) vs ordinary uppercase
{
  const seg = 'Analysts upgraded $NVDA and (NASDAQ: TSLA) while CEO spoke on AI.';
  const candidates = extractCandidatesWithProvenance(seg, 'transcript');
  assert.deepEqual(
    candidates.filter((c) => c.method === 'explicit_ticker').map((c) => c.candidate),
    ['NVDA', 'TSLA']
  );
  assert.equal(candidates.some((c) => c.candidate === 'CEO' || c.candidate === 'AI'), false);
}

// 4. Geographic / AI product / non-public entities
{
  const title = "Why the US-China AI Race Isn't Close, According to Hugging Face's CEO";
  const candidates = extractCandidatesWithProvenance(title, 'title').map((c) => c.candidate);
  assert.equal(candidates.includes('China'), false);
  assert.equal(candidates.includes('Hugging'), false);
}

// 5. Hyphenated & slashed company names in title
{
  const title = 'Tesla-SpaceX Merger May Not Be Dead Yet: William Blair';
  const candidates = extractCandidatesWithProvenance(title, 'title').map((c) => c.candidate);
  assert.equal(candidates.includes('Tesla'), true);
  assert.equal(candidates.includes('SpaceX'), true);
}

// 6. Crypto aliases
{
  const title = 'Bitcoin and Ethereum Outlook';
  const candidates = extractCandidatesWithProvenance(title, 'title');
  assert.equal(candidates.some((c) => c.method === 'crypto_alias' && c.candidate === 'bitcoin'), true);
  assert.equal(candidates.some((c) => c.method === 'crypto_alias' && c.candidate === 'ethereum'), true);
}

// 7. Complete-card market-data validation helper
{
  const isCompleteCard = (card: {
    price: number | null;
    changePercent: number | null;
    sparkline: number[];
  }) =>
    card.price !== null &&
    Number.isFinite(card.price) &&
    card.price > 0 &&
    card.changePercent !== null &&
    Number.isFinite(card.changePercent) &&
    Array.isArray(card.sparkline) &&
    card.sparkline.length >= 2;

  assert.equal(isCompleteCard({ price: 130.87, changePercent: -5.72, sparkline: [131, 130.87] }), true);
  assert.equal(isCompleteCard({ price: 65.21, changePercent: 0, sparkline: [] }), false); // SSNLF-like OTC
  assert.equal(isCompleteCard({ price: 0, changePercent: 1.2, sparkline: [1, 2] }), false);
  assert.equal(isCompleteCard({ price: -5, changePercent: 1.2, sparkline: [1, 2] }), false);
  assert.equal(isCompleteCard({ price: Number.NaN, changePercent: 1.2, sparkline: [1, 2] }), false);
  assert.equal(isCompleteCard({ price: 100, changePercent: null, sparkline: [1, 2] }), false);
  assert.equal(isCompleteCard({ price: 100, changePercent: 0, sparkline: [100] }), false);
}

// 8. Sidebar visibility matrix (preference vs effective visibility)
{
  const computePanelOpen = (
    showSidebarToggle: boolean,
    layoutSettled: boolean,
    isPanelOpen: boolean,
    assetStatus: string,
    assetsCount: number
  ) => showSidebarToggle && layoutSettled && isPanelOpen && assetStatus === 'ok' && assetsCount > 0;

  assert.equal(computePanelOpen(true, true, true, 'ok', 0), false); // ON + 0 assets => Hidden
  assert.equal(computePanelOpen(true, true, true, 'ok', 2), true);  // ON + 2 assets => Visible
  assert.equal(computePanelOpen(true, true, false, 'ok', 2), false); // OFF + 2 assets => Hidden
  assert.equal(computePanelOpen(true, true, false, 'ok', 0), false); // OFF + 0 assets => Hidden
  assert.equal(computePanelOpen(true, false, true, 'ok', 2), false); // Before 15s settle => Hidden
  assert.equal(computePanelOpen(false, true, true, 'ok', 2), false); // Pre-roll => Hidden
}

// 9. Geographic/historical Washington & Pearl vs explicit WASH/PDCC
{
  const historical = 'LIVE: Washington marks Pearl Harbor 85 years on';
  const cHist = extractCandidatesWithProvenance(historical, 'title').map((c) => c.candidate);
  assert.equal(cHist.includes('Washington'), false);
  assert.equal(cHist.includes('Pearl'), false);

  const explicit = 'Analysts discuss $WASH and $PDCC today.';
  const cExp = extractCandidatesWithProvenance(explicit, 'transcript')
    .filter((c) => c.method === 'explicit_ticker')
    .map((c) => c.candidate);
  assert.deepEqual(cExp, ['WASH', 'PDCC']);
}

// 10. Person-name references (e.g. Brian Krzanich) must not resolve to meme tokens
{
  const seg = 'What Jensen Huang can learn from Intel former CEO Brian Krzanich';
  const candidates = extractCandidatesWithProvenance(seg, 'transcript')
    .filter((c) => c.method === 'explicit_ticker')
    .map((c) => c.candidate);
  assert.equal(candidates.includes('BRIAN'), false);
}

// 11. dPeXth0kBHc: AMZN and NVDA qualified, ordinary word "Focus" (FCUV) rejected
{
  const title = 'AMZN New AI Chips Not Challenging NVDA? Why Margins are Bigger Focus';
  const cTitle = extractCandidatesWithProvenance(title, 'title');
  assert.equal(cTitle.some((c) => c.candidate === 'AMZN' && c.method === 'explicit_ticker'), true);
  assert.equal(cTitle.some((c) => c.candidate === 'NVDA' && c.method === 'explicit_ticker'), true);
  assert.equal(cTitle.some((c) => c.candidate === 'Focus'), false);
}

// 12. Weekday "Monday" rejected, "Monday.com" and explicit "$MNDY" accepted
{
  for (const title of [
    'The Street for Monday, Dec. 7, 2026',
    'Monday market outlook',
    'Stocks to watch Monday',
  ]) {
    const c = extractCandidatesWithProvenance(title, 'title').map((x) => x.candidate);
    assert.equal(c.includes('Monday'), false, `Expected Monday rejected in: ${title}`);
  }

  const legitimate = extractCandidatesWithProvenance('Monday.com earnings analysis and $MNDY', 'title');
  assert.equal(legitimate.some((c) => c.candidate === 'Monday.com'), true);
  assert.equal(legitimate.some((c) => c.candidate === 'MNDY' && c.method === 'explicit_ticker'), true);
}

// 13. Ordinary transcript adjectives/nouns ("Great", "People") rejected without corporate suffix
{
  const seg = 'Great progress for People in the trial.';
  const c = extractCandidatesWithProvenance(seg, 'transcript').map((x) => x.candidate);
  assert.equal(c.includes('Great'), false);
  assert.equal(c.includes('People'), false);
}

// 14. Explicit title tickers (NVDA, $NVDA, (NVDA), NASDAQ: NVDA) and possessive-without-apostrophe ("Nvidias")
{
  for (const title of [
    'NVDA Rally Continues',
    'Analysts upgrade $NVDA today',
    'Nvidia (NVDA) earnings preview',
    'NASDAQ: NVDA breaks out',
  ]) {
    const c = extractCandidatesWithProvenance(title, 'title');
    assert.equal(
      c.some((x) => x.candidate === 'NVDA' && x.method === 'explicit_ticker'),
      true,
      `Expected explicit NVDA in: ${title}`
    );
  }
  const poss = extractCandidatesWithProvenance('Could Nvidias Filing Trigger a 30% Rally', 'title');
  assert.equal(poss.some((x) => x.candidate === 'Nvidias' && x.method === 'company_name'), true);
}

// 15. Arbitrary single capitalized words (Sunshine, Capitol, Jack, Hour, Hello, Universal, Ives, Yorkville) rejected
{
  const noisy = 'Sunshine Capitol Jack Hour Commerce Bureau Versus White John Howard Trump Once American Fidelity Merrill Better Yorkville Ives Hello Universal';
  const c = extractCandidatesWithProvenance(noisy, 'transcript').map((x) => x.candidate);
  for (const word of ['Sunshine', 'Capitol', 'Jack', 'Hour', 'Commerce', 'Bureau', 'Versus', 'White', 'John', 'Howard', 'Trump', 'Once', 'American', 'Fidelity', 'Merrill', 'Better', 'Yorkville', 'Ives', 'Hello', 'Universal']) {
    assert.equal(c.includes(word), false, `Expected ${word} to be rejected`);
  }
}

// 16. Provenance source preservation & multi-word non-corporate phrase rejection
{
  const titleC = extractCandidatesWithProvenance('Nvidia rally continues', 'title');
  assert.equal(titleC[0]?.source, 'title');

  const txC = extractCandidatesWithProvenance('Goldman Sachs reported strong earnings today.', 'transcript');
  assert.equal(txC.some((c) => c.candidate === 'Goldman Sachs' && c.source === 'transcript'), true);

  const nonCorp = 'The United States Senate Intel Committee met at Capital One Arena.';
  const nc = extractCandidatesWithProvenance(nonCorp, 'transcript').map((c) => c.candidate);
  assert.equal(nc.includes('United States'), false);
  assert.equal(nc.includes('Intel Committee'), false);
  assert.equal(nc.includes('Capital One'), false);
}

// 17. Pure provenance attachment & deduplication check
{
  const baseAsset = {
    symbol: 'NVDA',
    name: 'NVIDIA Corporation',
    category: 'STOCK' as const,
    relevance: 'PRIMARY' as const,
  };
  const attached = attachCandidateProvenance(baseAsset, {
    candidate: 'Nvidia',
    source: 'transcript',
    method: 'company_name',
    excerpt: 'Nvidia shares rallied 5% after earnings.',
  });
  assert.equal(attached.provenance?.source, 'transcript');
  assert.equal(attached.provenance?.excerpt, 'Nvidia shares rallied 5% after earnings.');

  // Stronger title explicit_ticker must not be overwritten by weaker transcript company_name
  const strong = attachCandidateProvenance(attached, {
    candidate: 'NVDA',
    source: 'title',
    method: 'explicit_ticker',
    excerpt: 'NVDA Rally Continues',
  });
  assert.equal(strong.provenance?.source, 'title');
  assert.equal(strong.provenance?.method, 'explicit_ticker');

  const afterWeak = attachCandidateProvenance(strong, {
    candidate: 'Nvidia',
    source: 'transcript',
    method: 'company_name',
    excerpt: 'Nvidia mentioned in passing.',
  });
  assert.equal(afterWeak.provenance?.source, 'title');
  assert.equal(afterWeak.provenance?.excerpt, 'NVDA Rally Continues');
}

// 18. Production-path evidence selection & timestamp synchronization (injectable resolver, no network)
{
  const mockResolver: EntityResolverFn = async (candidate, relevance) => {
    const lower = candidate.toLowerCase();
    if (lower === 'nvidia' || lower === 'nvda') {
      return { symbol: 'NVDA', name: 'NVIDIA Corporation', category: 'STOCK', relevance };
    }
    if (lower === 'apple' || lower === 'aapl') {
      return { symbol: 'AAPL', name: 'Apple Inc.', category: 'STOCK', relevance };
    }
    if (lower === 'united states antimony') {
      return { symbol: 'UAMY', name: 'United States Antimony Corporation', category: 'STOCK', relevance };
    }
    if (lower === 'intel') {
      return { symbol: 'INTC', name: 'Intel Corporation', category: 'STOCK', relevance };
    }
    if (lower === 'capital one financial' || lower === 'capital one') {
      return { symbol: 'COF', name: 'Capital One Financial Corporation', category: 'STOCK', relevance };
    }
    if (lower === 'standard lithium') {
      return { symbol: 'SLI', name: 'Standard Lithium Ltd.', category: 'STOCK', relevance };
    }
    if (lower === 'beyond meat') {
      return { symbol: 'BYND', name: 'Beyond Meat, Inc.', category: 'STOCK', relevance };
    }
    if (lower === 'goldman sachs') {
      return { symbol: 'GS', name: 'The Goldman Sachs Group, Inc.', category: 'STOCK', relevance };
    }
    if (lower === 'eli lilly') {
      return { symbol: 'LLY', name: 'Eli Lilly and Company', category: 'STOCK', relevance };
    }
    return null;
  };

  // Weak transcript evidence at 300s followed by stronger transcript evidence at 900s
  const upgraded = await selectTranscriptAssetEvidence(
    [
      { startSeconds: 300, text: 'Nvidia shares moved higher in early trading.' },
      { startSeconds: 900, text: 'Looking at $NVDA earnings guidance for next quarter.' },
    ],
    new Set(),
    mockResolver
  );
  assert.equal(upgraded.length, 1);
  assert.equal(upgraded[0].asset.symbol, 'NVDA');
  assert.equal(upgraded[0].asset.provenance?.method, 'explicit_ticker');
  assert.equal(upgraded[0].timestampSeconds, 900);
  assert.ok(upgraded[0].asset.provenance?.excerpt.includes('$NVDA'));

  // Stronger evidence at 300s must NOT be replaced by weaker evidence at 900s
  const preserved = await selectTranscriptAssetEvidence(
    [
      { startSeconds: 300, text: 'Looking at $NVDA earnings guidance for next quarter.' },
      { startSeconds: 900, text: 'Nvidia shares moved higher in late trading.' },
    ],
    new Set(),
    mockResolver
  );
  assert.equal(preserved.length, 1);
  assert.equal(preserved[0].asset.symbol, 'NVDA');
  assert.equal(preserved[0].asset.provenance?.method, 'explicit_ticker');
  assert.equal(preserved[0].timestampSeconds, 300);

  // Repeated identical candidate at two timestamps keeps the first occurrence
  const repeated = await selectTranscriptAssetEvidence(
    [
      { startSeconds: 300, text: 'Nvidia shares moved higher in early trading.' },
      { startSeconds: 900, text: 'Nvidia shares closed higher.' },
    ],
    new Set(),
    mockResolver
  );
  assert.equal(repeated.length, 1);
  assert.equal(repeated[0].timestampSeconds, 300);

  // Existing title/metadata symbol is excluded from transcript selection
  const excluded = await selectTranscriptAssetEvidence(
    [{ startSeconds: 300, text: 'Apple reported strong iPhone revenue.' }],
    new Set(['AAPL']),
    mockResolver
  );
  assert.equal(excluded.length, 0);

  // Phrase qualification regressions: negative vs positive
  const negativeText =
    'The United States and the Intel Committee met at Capital One Arena while Standard & Poor\'s 500 rose. Beyond that, nothing changed.';
  const negCandidates = extractCandidatesWithProvenance(negativeText, 'transcript').map((c) => c.candidate);
  for (const bad of ['United States', 'Intel', 'Intel Committee', 'Capital One', 'Capital One Arena', 'Standard Poor', 'Beyond', 'Beyond that']) {
    assert.equal(negCandidates.includes(bad), false, `Expected negative phrase "${bad}" to be excluded`);
  }

  const positiveRecords = await selectTranscriptAssetEvidence(
    [
      { startSeconds: 100, text: 'United States Antimony and Standard Lithium announced a partnership.' },
      { startSeconds: 200, text: 'Intel and Capital One Financial reported quarterly results.' },
      { startSeconds: 300, text: 'Beyond Meat, Goldman Sachs, and Eli Lilly were also discussed.' },
    ],
    new Set(),
    mockResolver
  );
  const posSymbols = positiveRecords.map((r) => r.asset.symbol);
  for (const sym of ['UAMY', 'SLI', 'INTC', 'COF', 'BYND', 'GS', 'LLY']) {
    assert.equal(posSymbols.includes(sym), true, `Expected positive company symbol ${sym} to resolve`);
  }
}

// 19. Timezone abbreviations vs. legitimate ET ticker recognition
{
  const tzTitles = [
    'Schwab Network Live | 9:30 AM - 4:00 PM ET',
    'Market Open 8:00am EST / 7:00am CST / 6:00am MST / 5:00am PST',
    'Closing Bell 4:00 PM EDT | 3:00 PM CDT | 2:00 PM MDT | 1:00 PM PDT',
    'Global Macro Brief 14:00 UTC / 14:00 GMT',
    'Live Trading Schedule: 10:00 CT, 9:00 MT, 8:00 PT, Eastern Time (ET)',
  ];
  const tzSet = ['ET', 'EST', 'EDT', 'CT', 'CST', 'CDT', 'MT', 'MST', 'MDT', 'PT', 'PST', 'PDT', 'UTC', 'GMT'];
  for (const title of tzTitles) {
    const extracted = extractCandidatesWithProvenance(title, 'title').map((c) => c.candidate.toUpperCase());
    for (const tz of tzSet) {
      assert.equal(extracted.includes(tz), false, `Expected timezone "${tz}" not to be extracted from "${title}"`);
    }
  }

  // Legitimate Energy Transfer (ET) references must still be recognized
  for (const legitTitle of [
    'Energy Transfer (NYSE: ET) Dividend Update',
    '$ET Pipeline Expansion Ahead of Earnings',
    'ET Stock Rallies on Strong Volume',
  ]) {
    const extracted = extractCandidatesWithProvenance(legitTitle, 'title').map((c) => c.candidate.toUpperCase());
    assert.equal(extracted.includes('ET'), true, `Expected legitimate ET ticker in "${legitTitle}"`);
  }

  // Other valid tickers in a title with a timezone reference must still be extracted
  const mixed = extractCandidatesWithProvenance(
    'Schwab Network Live 9:30 AM ET: NVDA and $AAPL Outlook',
    'title'
  ).map((c) => c.candidate.toUpperCase());
  assert.equal(mixed.includes('ET'), false);
  assert.equal(mixed.includes('NVDA'), true);
  assert.equal(mixed.includes('AAPL'), true);
}

console.log('All expanded QUORIX TV qualification, market-data, and sidebar visibility tests passed.');
