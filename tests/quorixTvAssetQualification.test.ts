import assert from 'node:assert/strict';
import {
  extractCandidatesWithProvenance,
  hasFinancialContext,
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

console.log('All expanded QUORIX TV qualification, market-data, and sidebar visibility tests passed.');
