import assert from 'node:assert';
import { computeHiloTakeaway, formatHiloSessionDate } from '../src/utils/hiloTakeaway';

const BASE = {
  evaluatedCount: 1000,
  isComplete: true,
  isMature: true,
};

console.log('--- RUNNING HILO TAKEAWAY TEST SUITE ---');

// Rule 1: missing data and zero/invalid evaluatedCount
const res1Missing = computeHiloTakeaway({ ...BASE, intraday: null, closing: { newHighs: 10, newLows: 5, netNewHighs: 5 } });
assert.strictEqual(res1Missing.ruleId, '1');
assert.strictEqual(res1Missing.displayLabel, 'UNAVAILABLE');
assert.strictEqual(res1Missing.sentiment, null);

const res1Zero = computeHiloTakeaway({
  ...BASE,
  evaluatedCount: 0,
  intraday: { newHighs: 10, newLows: 5, netNewHighs: 5 },
  closing: { newHighs: 10, newLows: 5, netNewHighs: 5 },
});
assert.strictEqual(res1Zero.ruleId, '1');
assert.strictEqual(res1Zero.displayLabel, 'UNAVAILABLE');

const res1NaN = computeHiloTakeaway({
  ...BASE,
  evaluatedCount: NaN,
  intraday: { newHighs: 10, newLows: 5, netNewHighs: 5 },
  closing: { newHighs: 10, newLows: 5, netNewHighs: 5 },
});
assert.strictEqual(res1NaN.ruleId, '1');
assert.strictEqual(res1NaN.displayLabel, 'UNAVAILABLE');

// Rule 2 & 3: precedence for incomplete over immature over breadth
const res2 = computeHiloTakeaway({
  evaluatedCount: 1000,
  isComplete: false,
  isMature: false,
  intraday: { newHighs: 100, newLows: 10, netNewHighs: 90 },
  closing: { newHighs: 100, newLows: 10, netNewHighs: 90 },
});
assert.strictEqual(res2.ruleId, '2');
assert.strictEqual(res2.headline, 'Data is incomplete, so no market reading is shown.');
assert.strictEqual(res2.displayLabel, 'PARTIAL DATA');
assert.strictEqual(res2.sentiment, null);

const res3 = computeHiloTakeaway({
  evaluatedCount: 1000,
  isComplete: true,
  isMature: false,
  intraday: { newHighs: 100, newLows: 10, netNewHighs: 90 },
  closing: { newHighs: 100, newLows: 10, netNewHighs: 90 },
});
assert.strictEqual(res3.ruleId, '3');
assert.strictEqual(res3.headline, 'Too few stocks have enough history for a market reading.');
assert.strictEqual(res3.displayLabel, 'LIMITED HISTORY');
assert.strictEqual(res3.sentiment, null);

// Rule 4a & 4b: elevated vs quiet balanced activity at 0.06 gross boundary
const res4a = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 30, newLows: 30, netNewHighs: 0 },
  closing: { newHighs: 30, newLows: 30, netNewHighs: 0 },
});
assert.strictEqual(res4a.ruleId, '4a');
assert.strictEqual(res4a.headline, 'Many new highs and new lows, in roughly equal numbers.');
assert.strictEqual(res4a.displayLabel, 'BALANCED');
assert.strictEqual(res4a.sentiment, 'NEUTRAL');

const res4b = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 4, newLows: 0, netNewHighs: 4 },
  closing: { newHighs: 29, newLows: 30, netNewHighs: -1 },
});
assert.strictEqual(res4b.ruleId, '4b');
assert.strictEqual(res4b.headline, 'Few stocks stand out: new highs and lows are roughly even.');
assert.strictEqual(res4b.displayLabel, 'BALANCED');
assert.strictEqual(res4b.sentiment, 'NEUTRAL');

// Rule 5a & 5b: mixed/divergent readings at +/-0.005 boundary
const res5a = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 20, newLows: 15, netNewHighs: 5 },
  closing: { newHighs: 15, newLows: 20, netNewHighs: -5 },
});
assert.strictEqual(res5a.ruleId, '5a');
assert.strictEqual(res5a.displayLabel, 'MIXED');
assert.strictEqual(res5a.sentiment, 'MIXED');

const res5b = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 15, newLows: 20, netNewHighs: -5 },
  closing: { newHighs: 20, newLows: 15, netNewHighs: 5 },
});
assert.strictEqual(res5b.ruleId, '5b');
assert.strictEqual(res5b.displayLabel, 'MIXED');
assert.strictEqual(res5b.sentiment, 'MIXED');

// Rule 6a & 6b: strong vs moderate highs at 0.03 boundary
const res6a = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 40, newLows: 10, netNewHighs: 30 },
  closing: { newHighs: 40, newLows: 10, netNewHighs: 30 },
});
assert.strictEqual(res6a.ruleId, '6a');
assert.strictEqual(res6a.displayLabel, 'HIGHS DOMINATE');
assert.strictEqual(res6a.sentiment, 'BULLISH');

const res6b = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 40, newLows: 10, netNewHighs: 30 },
  closing: { newHighs: 39, newLows: 10, netNewHighs: 29 },
});
assert.strictEqual(res6b.ruleId, '6b');
assert.strictEqual(res6b.displayLabel, 'HIGHS LEAD');
assert.strictEqual(res6b.sentiment, 'BULLISH');

// Rule 7a & 7b: strong vs moderate lows at -0.03 boundary
const res7a = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 10, newLows: 40, netNewHighs: -30 },
  closing: { newHighs: 10, newLows: 40, netNewHighs: -30 },
});
assert.strictEqual(res7a.ruleId, '7a');
assert.strictEqual(res7a.displayLabel, 'LOWS DOMINATE');
assert.strictEqual(res7a.sentiment, 'BEARISH');

const res7b = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 10, newLows: 40, netNewHighs: -30 },
  closing: { newHighs: 10, newLows: 39, netNewHighs: -29 },
});
assert.strictEqual(res7b.ruleId, '7b');
assert.strictEqual(res7b.displayLabel, 'LOWS LEAD');
assert.strictEqual(res7b.sentiment, 'BEARISH');

// Rule 8a-8d: one neutral and one directional at +/-0.005 boundary
const res8a = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 10, newLows: 6, netNewHighs: 4 },
  closing: { newHighs: 20, newLows: 15, netNewHighs: 5 },
});
assert.strictEqual(res8a.ruleId, '8a');
assert.strictEqual(res8a.displayLabel, 'LEANS HIGHS');
assert.strictEqual(res8a.sentiment, 'BULLISH');

const res8b = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 6, newLows: 10, netNewHighs: -4 },
  closing: { newHighs: 15, newLows: 20, netNewHighs: -5 },
});
assert.strictEqual(res8b.ruleId, '8b');
assert.strictEqual(res8b.displayLabel, 'LEANS LOWS');
assert.strictEqual(res8b.sentiment, 'BEARISH');

const res8c = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 20, newLows: 15, netNewHighs: 5 },
  closing: { newHighs: 10, newLows: 6, netNewHighs: 4 },
});
assert.strictEqual(res8c.ruleId, '8c');
assert.strictEqual(res8c.displayLabel, 'LEANS HIGHS');
assert.strictEqual(res8c.sentiment, 'BULLISH');

const res8d = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 15, newLows: 20, netNewHighs: -5 },
  closing: { newHighs: 6, newLows: 10, netNewHighs: -4 },
});
assert.strictEqual(res8d.ruleId, '8d');
assert.strictEqual(res8d.displayLabel, 'LEANS LOWS');
assert.strictEqual(res8d.sentiment, 'BEARISH');

// Regression: August 26, 2026
const aug26 = computeHiloTakeaway({
  evaluatedCount: 4752,
  isComplete: true,
  isMature: true,
  intraday: { newHighs: 79, newLows: 73, netNewHighs: 6 },
  closing: { newHighs: 81, newLows: 98, netNewHighs: -17 },
});
assert.strictEqual(aug26.ruleId, '4b');
assert.strictEqual(aug26.headline, 'Few stocks stand out: new highs and lows are roughly even.');

// Regression: December 16, 2026
const dec16 = computeHiloTakeaway({
  evaluatedCount: 4829,
  isComplete: true,
  isMature: true,
  intraday: { newHighs: 23, newLows: 629, netNewHighs: -606 },
  closing: { newHighs: 38, newLows: 552, netNewHighs: -514 },
});
assert.strictEqual(dec16.ruleId, '7a');
assert.strictEqual(dec16.headline, 'New lows far outnumber new highs.');

// formatHiloSessionDate: MM/DD/YYYY and missing/invalid fallback
assert.strictEqual(formatHiloSessionDate('2026-12-16'), '12/16/2026');
assert.strictEqual(formatHiloSessionDate('2026-01-05'), '01/05/2026');
assert.strictEqual(formatHiloSessionDate(undefined), '—');
assert.strictEqual(formatHiloSessionDate(null), '—');
assert.strictEqual(formatHiloSessionDate(''), '—');
assert.strictEqual(formatHiloSessionDate('12/16/2026'), '—');

console.log('ALL 15 HILO TAKEAWAY RULES & REGRESSION TESTS PASSED!');
