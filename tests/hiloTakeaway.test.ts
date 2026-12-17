import assert from 'node:assert';
import { computeHiloTakeaway } from '../src/utils/hiloTakeaway';

const BASE = {
  evaluatedCount: 1000,
  isComplete: true,
  isMature: true,
};

console.log('--- RUNNING HILO TAKEAWAY TEST SUITE ---');

// Rule 1: missing data and zero/invalid evaluatedCount
assert.strictEqual(
  computeHiloTakeaway({ ...BASE, intraday: null, closing: { newHighs: 10, newLows: 5, netNewHighs: 5 } }).ruleId,
  '1'
);
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    evaluatedCount: 0,
    intraday: { newHighs: 10, newLows: 5, netNewHighs: 5 },
    closing: { newHighs: 10, newLows: 5, netNewHighs: 5 },
  }).ruleId,
  '1'
);
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    evaluatedCount: NaN,
    intraday: { newHighs: 10, newLows: 5, netNewHighs: 5 },
    closing: { newHighs: 10, newLows: 5, netNewHighs: 5 },
  }).ruleId,
  '1'
);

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

const res3 = computeHiloTakeaway({
  evaluatedCount: 1000,
  isComplete: true,
  isMature: false,
  intraday: { newHighs: 100, newLows: 10, netNewHighs: 90 },
  closing: { newHighs: 100, newLows: 10, netNewHighs: 90 },
});
assert.strictEqual(res3.ruleId, '3');
assert.strictEqual(res3.headline, 'Too few stocks have enough history for a market reading.');

// Rule 4a & 4b: elevated vs quiet balanced activity at 0.06 gross boundary
const res4a = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 30, newLows: 30, netNewHighs: 0 },
  closing: { newHighs: 30, newLows: 30, netNewHighs: 0 },
});
assert.strictEqual(res4a.ruleId, '4a');
assert.strictEqual(res4a.headline, 'Many new highs and new lows, in roughly equal numbers.');

const res4b = computeHiloTakeaway({
  ...BASE,
  intraday: { newHighs: 4, newLows: 0, netNewHighs: 4 },
  closing: { newHighs: 29, newLows: 30, netNewHighs: -1 },
});
assert.strictEqual(res4b.ruleId, '4b');
assert.strictEqual(res4b.headline, 'Few stocks stand out: new highs and lows are roughly even.');

// Rule 5a & 5b: mixed/divergent readings
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    intraday: { newHighs: 20, newLows: 15, netNewHighs: 5 },
    closing: { newHighs: 15, newLows: 20, netNewHighs: -5 },
  }).ruleId,
  '5a'
);
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    intraday: { newHighs: 15, newLows: 20, netNewHighs: -5 },
    closing: { newHighs: 20, newLows: 15, netNewHighs: 5 },
  }).ruleId,
  '5b'
);

// Rule 6a & 6b: strong vs moderate highs at 0.03 boundary
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    intraday: { newHighs: 40, newLows: 10, netNewHighs: 30 },
    closing: { newHighs: 40, newLows: 10, netNewHighs: 30 },
  }).ruleId,
  '6a'
);
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    intraday: { newHighs: 40, newLows: 10, netNewHighs: 30 },
    closing: { newHighs: 39, newLows: 10, netNewHighs: 29 },
  }).ruleId,
  '6b'
);

// Rule 7a & 7b: strong vs moderate lows at -0.03 boundary
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    intraday: { newHighs: 10, newLows: 40, netNewHighs: -30 },
    closing: { newHighs: 10, newLows: 40, netNewHighs: -30 },
  }).ruleId,
  '7a'
);
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    intraday: { newHighs: 10, newLows: 40, netNewHighs: -30 },
    closing: { newHighs: 10, newLows: 39, netNewHighs: -29 },
  }).ruleId,
  '7b'
);

// Rule 8a-8d: one neutral and one directional
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    intraday: { newHighs: 10, newLows: 6, netNewHighs: 4 },
    closing: { newHighs: 20, newLows: 15, netNewHighs: 5 },
  }).ruleId,
  '8a'
);
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    intraday: { newHighs: 6, newLows: 10, netNewHighs: -4 },
    closing: { newHighs: 15, newLows: 20, netNewHighs: -5 },
  }).ruleId,
  '8b'
);
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    intraday: { newHighs: 20, newLows: 15, netNewHighs: 5 },
    closing: { newHighs: 10, newLows: 6, netNewHighs: 4 },
  }).ruleId,
  '8c'
);
assert.strictEqual(
  computeHiloTakeaway({
    ...BASE,
    intraday: { newHighs: 15, newLows: 20, netNewHighs: -5 },
    closing: { newHighs: 6, newLows: 10, netNewHighs: -4 },
  }).ruleId,
  '8d'
);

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

console.log('ALL 15 HILO TAKEAWAY RULES & REGRESSION TESTS PASSED!');
