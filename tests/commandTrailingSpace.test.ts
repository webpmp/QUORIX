import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  COMMAND_DEFINITIONS,
  formatCommandInput,
  getCommandFocusSpacingUpdate,
  parseCommandLineInput,
} from '../src/utils/commandParser';

const appSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/App.tsx'),
  'utf8'
);

test('Every available terminal command inserts exactly one trailing space via formatCommandInput', () => {
  const codes = new Set<string>(
    COMMAND_DEFINITIONS.map((def) => def.code.trim().toUpperCase()).filter(Boolean)
  );
  // Ensure explicitly required commands are always covered
  for (const required of ['QTV', 'NEWS', 'GP', 'DES', 'HP', 'ANR', 'POLY', 'UA', 'HILO', 'SCR', 'FND', 'CON', 'INST', 'CRNC', 'ECO']) {
    codes.add(required);
  }

  for (const code of codes) {
    const formatted = formatCommandInput(code);
    assert.equal(
      formatted,
      `${code} `,
      `Expected ${code} to format with exactly one trailing space`
    );
    assert.equal(
      formatted.endsWith('  '),
      false,
      `Expected ${code} not to have multiple trailing spaces`
    );

    const padded = formatCommandInput(`  ${code}  `);
    assert.equal(padded, `${code} `);
  }
});

test('Typing a ticker immediately after a formatted command produces the correct command', () => {
  assert.equal(`${formatCommandInput('QTV')}ANT`, 'QTV ANT');
  assert.equal(`${formatCommandInput('NEWS')}NVDA`, 'NEWS NVDA');
  assert.equal(`${formatCommandInput('GP')}NVDA`, 'GP NVDA');
  assert.equal(`${formatCommandInput('DES')}ANT`, 'DES ANT');
  assert.equal(`${formatCommandInput('HP')}ANT`, 'HP ANT');
  assert.equal(`${formatCommandInput('ANR')}NVDA`, 'ANR NVDA');

  assert.deepEqual(parseCommandLineInput(`${formatCommandInput('GP')}NVDA`), {
    type: 'TICKER_SCREEN',
    ticker: 'NVDA',
    screen: 'GP',
  });
  assert.deepEqual(parseCommandLineInput(`${formatCommandInput('DES')}ANT`), {
    type: 'TICKER_SCREEN',
    ticker: 'ANT',
    screen: 'DES',
  });
  assert.deepEqual(parseCommandLineInput(`${formatCommandInput('HP')}ANT`), {
    type: 'TICKER_SCREEN',
    ticker: 'ANT',
    screen: 'HP',
  });
  assert.deepEqual(parseCommandLineInput(`${formatCommandInput('ANR')}NVDA`), {
    type: 'TICKER_SCREEN',
    ticker: 'NVDA',
    screen: 'ANR',
  });
});

test('getCommandFocusSpacingUpdate positions cursor immediately after trailing space and leaves ticker-only searches alone', () => {
  const gp = getCommandFocusSpacingUpdate('GP');
  assert.deepEqual(gp, { nextValue: 'GP ', cursorPosition: 3 });

  const qtv = getCommandFocusSpacingUpdate('QTV');
  assert.deepEqual(qtv, { nextValue: 'QTV ', cursorPosition: 4 });

  const news = getCommandFocusSpacingUpdate('NEWS');
  assert.deepEqual(news, { nextValue: 'NEWS ', cursorPosition: 5 });

  // Ticker-only searches must not receive a trailing space
  assert.equal(getCommandFocusSpacingUpdate('AAPL'), null);
  assert.equal(getCommandFocusSpacingUpdate('NVDA'), null);
  assert.equal(getCommandFocusSpacingUpdate('ANT'), null);
});

test('App.tsx uses formatCommandInput for bare QTV, NEWS, CON, INST, and screen commands', () => {
  assert.ok(appSrc.includes("formatCommandInput('QTV')"));
  assert.ok(appSrc.includes("formatCommandInput('NEWS')"));
  assert.ok(appSrc.includes("formatCommandInput('CON')"));
  assert.ok(appSrc.includes("formatCommandInput('INST')"));
  assert.ok(appSrc.includes('formatCommandInput(prefix)'));
  assert.ok(appSrc.includes('formatCommandInput(screenCode)'));
});
