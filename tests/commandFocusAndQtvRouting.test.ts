import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCommandFocusSpacingUpdate,
  findExactTickerSuggestionIndex,
  parseCommandLineInput,
} from '../src/utils/commandParser.ts';
import { resolveSidebarScreenTarget } from '../src/utils/commandVisibility.ts';
import fs from 'node:fs';
import path from 'node:path';

test('getCommandFocusSpacingUpdate inserts a single trailing space for bare terminal commands', () => {
  const commands = [
    'GP',
    'QTV',
    'NEWS',
    'DES',
    'ANR',
    'PRM',
    'HP',
    'CORR',
    'SCR',
    'INST',
    'CRNC',
    'ECO',
    'POLY',
  ];

  for (const cmd of commands) {
    const res = getCommandFocusSpacingUpdate(cmd);
    assert.deepEqual(res, {
      nextValue: `${cmd} `,
      cursorPosition: cmd.length + 1,
    });
  }
});

test('getCommandFocusSpacingUpdate does not add space when trailing space or remainder exists, or for non-commands', () => {
  assert.equal(getCommandFocusSpacingUpdate('GP '), null);
  assert.equal(getCommandFocusSpacingUpdate('GP AAPL'), null);
  assert.equal(getCommandFocusSpacingUpdate('QTV AAPL'), null);
  assert.equal(getCommandFocusSpacingUpdate('AAPL'), null);
  assert.equal(getCommandFocusSpacingUpdate('apple earnings'), null);
  assert.equal(getCommandFocusSpacingUpdate(''), null);
});

test('QTV command regex matches both spaced and unspaced ticker combinations', () => {
  const matchQtv = (rawCommand: string) => {
    const qtvMatch = rawCommand.trim().match(/^QTV(?:\s+(.+)|([A-Z0-9.-]{1,10}))?$/i);
    if (!qtvMatch) return null;
    const rawArgs = (qtvMatch[1] || qtvMatch[2] || '').trim();
    return rawArgs
      ? rawArgs.split(/\s+/).map((t) => t.trim().toUpperCase())
      : [];
  };

  assert.deepEqual(matchQtv('QTV'), []);
  assert.deepEqual(matchQtv('QTV AAPL'), ['AAPL']);
  assert.deepEqual(matchQtv('QTVAAPL'), ['AAPL']);
  assert.deepEqual(matchQtv('QTV TSLA'), ['TSLA']);
  assert.deepEqual(matchQtv('QTVTSLA'), ['TSLA']);
});

test('parseCommandLineInput preserves AAPL ticker and ordinary search text behavior', () => {
  assert.deepEqual(parseCommandLineInput('AAPL'), {
    type: 'TICKER_SCREEN',
    ticker: 'AAPL',
    screen: 'GP',
  });
  assert.deepEqual(parseCommandLineInput('apple earnings'), {
    type: 'AI_QUERY',
    prompt: 'apple earnings',
  });
});

test('dynamic typing, pasting, and backspace behavior with getCommandFocusSpacingUpdate', () => {
  const simulateChange = (prev: string, nextRaw: string) => {
    const upper = nextRaw.toUpperCase();
    const isDeletion = upper.length < prev.length;
    const update = !isDeletion ? getCommandFocusSpacingUpdate(upper) : null;
    return update
      ? { value: update.nextValue, cursorPosition: update.cursorPosition }
      : { value: upper, cursorPosition: upper.length };
  };

  // Typing GP character by character, then AAPL
  let state = simulateChange('', 'G');
  assert.equal(state.value, 'G');
  state = simulateChange(state.value, 'GP');
  assert.equal(state.value, 'GP ');
  assert.equal(state.cursorPosition, 3);
  state = simulateChange(state.value, 'GP AAPL');
  assert.equal(state.value, 'GP AAPL');

  // Backspace from "GP " to "GP" does not re-insert space
  state = simulateChange('GP ', 'GP');
  assert.equal(state.value, 'GP');

  // Pasting a recognized command inserts trailing space
  state = simulateChange('', 'qtv');
  assert.equal(state.value, 'QTV ');
  assert.equal(state.cursorPosition, 4);
});

test('findExactTickerSuggestionIndex highlights only exact ticker matches', () => {
  assert.equal(
    findExactTickerSuggestionIndex(
      [{ symbol: 'AAPL' }, { symbol: 'AAP' }, { symbol: 'AAPLX' }],
      'AAPL'
    ),
    0
  );
  assert.equal(
    findExactTickerSuggestionIndex(
      [{ symbol: 'NVDA' }, { symbol: 'NVDL' }],
      'nvda'
    ),
    0
  );
  assert.equal(
    findExactTickerSuggestionIndex(
      [{ symbol: 'GOOGL' }, { symbol: 'GOOG' }],
      '  goog  '
    ),
    1
  );
  // Partial or non-exact matches must return -1
  assert.equal(
    findExactTickerSuggestionIndex(
      [{ symbol: 'XYZA' }, { symbol: 'XYZB' }],
      'XYZ'
    ),
    -1
  );
  assert.equal(
    findExactTickerSuggestionIndex([{ symbol: 'AAPL' }], 'APPLE'),
    -1
  );
  assert.equal(findExactTickerSuggestionIndex([], 'AAPL'), -1);
});

test('BACK TO QTV routes through QTV target instead of NEWS to preserve TV tab and session', () => {
  assert.deepEqual(resolveSidebarScreenTarget('QTV'), {
    screen: 'NEWS',
    newsTab: 'TV',
  });
  assert.deepEqual(resolveSidebarScreenTarget('NEWS'), {
    screen: 'NEWS',
    newsTab: 'LATEST',
  });

  const workspaceSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/Workspace.tsx'),
    'utf8'
  );
  const backToQtvIdx = workspaceSource.indexOf('BACK TO QTV');
  assert.ok(backToQtvIdx > -1, 'Expected BACK TO QTV button in Workspace.tsx');

  const snippet = workspaceSource.slice(Math.max(0, backToQtvIdx - 400), backToQtvIdx + 50);
  assert.ok(
    snippet.includes("onSelectScreen ? onSelectScreen('QTV') : onExecuteCommand('QTV')"),
    'BACK TO QTV must navigate via QTV target so activeNewsTab is not reset to LATEST'
  );
  assert.ok(
    !snippet.includes("onSelectScreen('NEWS')"),
    'BACK TO QTV must not call onSelectScreen(\'NEWS\') which resets activeNewsTab to LATEST'
  );
});
