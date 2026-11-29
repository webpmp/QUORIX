import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCommandLineInput } from '../src/utils/commandParser';

console.log('--- Testing FND Command Parsing and SubTab Routing ---');

// 1. Direct FND commands with ticker
const fndAapl = parseCommandLineInput('FND AAPL');
assert.deepEqual(fndAapl, {
  type: 'TICKER_SCREEN',
  screen: 'DES',
  ticker: 'AAPL',
  subTab: 'FUNDAMENTALS',
});

const fndMsft = parseCommandLineInput('FND MSFT');
assert.deepEqual(fndMsft, {
  type: 'TICKER_SCREEN',
  screen: 'DES',
  ticker: 'MSFT',
  subTab: 'FUNDAMENTALS',
});

// 2. Case-insensitivity
const fndLower = parseCommandLineInput('fnd nvda');
assert.deepEqual(fndLower, {
  type: 'TICKER_SCREEN',
  screen: 'DES',
  ticker: 'NVDA',
  subTab: 'FUNDAMENTALS',
});

// 3. Reversed format "<TICKER> FND"
const tslaFnd = parseCommandLineInput('TSLA FND');
assert.deepEqual(tslaFnd, {
  type: 'TICKER_SCREEN',
  screen: 'DES',
  ticker: 'TSLA',
  subTab: 'FUNDAMENTALS',
});

// 4. Standalone FND command (without ticker)
const fndStandalone = parseCommandLineInput('FND');
assert.deepEqual(fndStandalone, {
  type: 'SCREEN',
  screen: 'DES',
  subTab: 'FUNDAMENTALS',
});

// 5. Standard DES command still defaults to regular DES screen without subTab override
const desAapl = parseCommandLineInput('DES AAPL');
assert.deepEqual(desAapl, {
  type: 'TICKER_SCREEN',
  screen: 'DES',
  ticker: 'AAPL',
});

const desStandalone = parseCommandLineInput('DES');
assert.deepEqual(desStandalone, {
  type: 'SCREEN',
  screen: 'DES',
});

// 6. Verify FND is NOT a top-level sidebar item
import { COMMAND_DEFINITIONS } from '../src/utils/commandParser';
const fndDef = COMMAND_DEFINITIONS.find((c) => c.code === 'FND');
assert.ok(fndDef, 'FND command definition must exist');
assert.equal(fndDef.hideInSidebar, true, 'FND must have hideInSidebar: true');

console.log('✓ All FND command and routing tests passed cleanly!');
