import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TERMINAL_COMMANDS, RESERVED_COMMAND_TOKENS } from '../src/utils/terminalCommands';
import { parseCommandLineInput } from '../src/utils/commandParser';
import { pickExactTickerMatch } from '../src/utils/equityValidation';
import { buildTerminalCommandsDoc } from './generate-terminal-commands-doc';

// 1. Duplicate code / alias check
const seen = new Map<string, string>();
for (const cmd of TERMINAL_COMMANDS) {
  const tokens = [cmd.code, ...cmd.aliases];
  for (const raw of tokens) {
    const key = raw.trim().toUpperCase();
    const prev = seen.get(key);
    assert.equal(
      prev,
      undefined,
      `Duplicate command code/alias "${key}" found in "${cmd.code}" (already used by "${prev}")`
    );
    seen.set(key, cmd.code);
  }
}

// 2. Collision check against bundled NASDAQ Trader exchange symbol list
const symbolsPath = path.resolve(process.cwd(), 'src/data/exchange-symbols.json');
const BUNDLED_EXCHANGE_SYMBOLS: Array<{ symbol: string; name: string }> = JSON.parse(
  fs.readFileSync(symbolsPath, 'utf8')
);
assert.ok(
  BUNDLED_EXCHANGE_SYMBOLS.length > 1000,
  `Expected full exchange symbol list (>1000), got ${BUNDLED_EXCHANGE_SYMBOLS.length}`
);
for (const entry of BUNDLED_EXCHANGE_SYMBOLS) {
  const ticker = entry.symbol.toUpperCase();
  if (RESERVED_COMMAND_TOKENS.has(ticker)) {
    const owner = TERMINAL_COMMANDS.find(
      (c) => c.code.toUpperCase() === ticker || c.aliases.some((a) => a.toUpperCase() === ticker)
    );
    assert.ok(
      owner?.collidesWithTicker,
      `Command "${owner?.code}" (token "${ticker}" - ${entry.name}) collides with a listed ticker and must set collidesWithTicker.`
    );
  }
}

// Exact-match resolver check (e.g. COIN when BTC is first)
const coinMatch = pickExactTickerMatch(
  [
    { symbol: 'BTC', name: 'Bitcoin USD' },
    { symbol: 'COIN', name: 'Coinbase Global, Inc.' },
  ],
  'coin'
);
assert.equal(coinMatch?.symbol, 'COIN', 'pickExactTickerMatch must prefer exact symbol match over rank order');

// 3. Resolution rules
assert.deepEqual(parseCommandLineInput('$WEAT'), { type: 'TICKER_SCREEN', ticker: 'WEAT', screen: 'GP' });
assert.deepEqual(parseCommandLineInput('$GP'), { type: 'TICKER_SCREEN', ticker: 'GP', screen: 'GP' });
assert.deepEqual(parseCommandLineInput('$UA'), { type: 'TICKER_SCREEN', ticker: 'UA', screen: 'GP' });
assert.deepEqual(parseCommandLineInput('GP'), { type: 'SCREEN', screen: 'GP' });
assert.deepEqual(parseCommandLineInput('HELP'), { type: 'SCREEN', screen: 'HELP' });
assert.deepEqual(parseCommandLineInput('GP GP'), { type: 'TICKER_SCREEN', ticker: 'GP', screen: 'GP' });
assert.deepEqual(parseCommandLineInput('GP WEAT'), { type: 'TICKER_SCREEN', ticker: 'WEAT', screen: 'GP' });
assert.deepEqual(parseCommandLineInput('AAPL'), { type: 'TICKER_SCREEN', ticker: 'AAPL', screen: 'GP' });
assert.deepEqual(parseCommandLineInput('explain apple earnings'), {
  type: 'AI_QUERY',
  prompt: 'explain apple earnings',
});

// 4. Doc sync check
const docPath = path.resolve(process.cwd(), 'docs/TERMINAL_COMMANDS.md');
assert.ok(fs.existsSync(docPath), 'docs/TERMINAL_COMMANDS.md must exist');
const actualDoc = fs.readFileSync(docPath, 'utf8');
const expectedDoc = buildTerminalCommandsDoc();
assert.equal(actualDoc, expectedDoc, 'docs/TERMINAL_COMMANDS.md is out of sync with TERMINAL_COMMANDS');

console.log('All terminal command registry, collision, resolution, and doc sync checks passed.');
