import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCommandLineInput } from '../src/utils/commandParser';

console.log('--- Testing SCR Command Parsing and Routing ---');

// 1. Direct SCR command
const scrDirect = parseCommandLineInput('SCR');
assert.deepEqual(scrDirect, {
  type: 'SCREEN',
  screen: 'SCR',
});

// 2. Case-insensitivity
const scrLower = parseCommandLineInput('scr');
assert.deepEqual(scrLower, {
  type: 'SCREEN',
  screen: 'SCR',
});

// 3. SCREENER alias
const screenerUpper = parseCommandLineInput('SCREENER');
assert.deepEqual(screenerUpper, {
  type: 'SCREEN',
  screen: 'SCR',
});

const screenerLower = parseCommandLineInput('screener');
assert.deepEqual(screenerLower, {
  type: 'SCREEN',
  screen: 'SCR',
});

// 4. Command precedence over ticker symbols: SCR or SCREENER alone resolves to SCREEN 'SCR'
assert.equal(scrDirect.type, 'SCREEN');
assert.equal(scrDirect.screen, 'SCR');
assert.notEqual(scrDirect.type, 'TICKER_SCREEN');

console.log('✓ All SCR command parsing tests passed!');
