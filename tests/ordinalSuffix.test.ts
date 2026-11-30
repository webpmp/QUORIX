import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getOrdinalSuffix, formatOrdinalPercentile } from '../src/utils/screenerFormatting';

console.log('--- Testing Percentile Ordinal Suffixes ---');

// 1. Test 1st, 2nd, 3rd, 4th
assert.equal(getOrdinalSuffix(1), 'st');
assert.equal(getOrdinalSuffix(2), 'nd');
assert.equal(getOrdinalSuffix(3), 'rd');
assert.equal(getOrdinalSuffix(4), 'th');

// 2. Test 11th, 12th, 13th
assert.equal(getOrdinalSuffix(11), 'th');
assert.equal(getOrdinalSuffix(12), 'th');
assert.equal(getOrdinalSuffix(13), 'th');

// 3. Test 21st, 22nd, 23rd
assert.equal(getOrdinalSuffix(21), 'st');
assert.equal(getOrdinalSuffix(22), 'nd');
assert.equal(getOrdinalSuffix(23), 'rd');

// 4. Test 31st
assert.equal(getOrdinalSuffix(31), 'st');

// 5. Test additional numbers above 31 (e.g. 52, 73, 94, 100, 111, 112)
assert.equal(getOrdinalSuffix(52), 'nd');
assert.equal(getOrdinalSuffix(73), 'rd');
assert.equal(getOrdinalSuffix(94), 'th');
assert.equal(getOrdinalSuffix(100), 'th');
assert.equal(getOrdinalSuffix(111), 'th');
assert.equal(getOrdinalSuffix(112), 'th');

// 6. Test formatOrdinalPercentile helper
assert.equal(formatOrdinalPercentile(1), '1st');
assert.equal(formatOrdinalPercentile(2), '2nd');
assert.equal(formatOrdinalPercentile(3), '3rd');
assert.equal(formatOrdinalPercentile(4), '4th');
assert.equal(formatOrdinalPercentile(11), '11th');
assert.equal(formatOrdinalPercentile(12), '12th');
assert.equal(formatOrdinalPercentile(13), '13th');
assert.equal(formatOrdinalPercentile(21), '21st');
assert.equal(formatOrdinalPercentile(22), '22nd');
assert.equal(formatOrdinalPercentile(23), '23rd');
assert.equal(formatOrdinalPercentile(31), '31st');
assert.equal(formatOrdinalPercentile(85.4), '85th');
assert.equal(formatOrdinalPercentile(null), '--');
assert.equal(formatOrdinalPercentile(undefined), '--');

console.log('✓ All percentile ordinal suffix tests passed!');
