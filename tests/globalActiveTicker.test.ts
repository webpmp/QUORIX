import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseCommandLineInput } from '../src/utils/commandParser';

const appSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/App.tsx'),
  'utf8'
);

interface GlobalTickerState {
  selectedTicker: string;
  activeScreen: string;
  activeNewsTab: 'LATEST' | 'TV';
  newsHubFilterTickers: string[];
  hasResearchedTicker: boolean;
}

function createInitialState(): GlobalTickerState {
  return {
    selectedTicker: 'AAPL',
    activeScreen: 'GP',
    activeNewsTab: 'LATEST',
    newsHubFilterTickers: [],
    hasResearchedTicker: false,
  };
}

function simulateCommand(state: GlobalTickerState, rawInput: string): GlobalTickerState {
  const rawCommand = rawInput.trim();
  if (!rawCommand) return state;

  const qtvMatch = rawCommand.match(/^QTV(?:\s+(.+)|([A-Z0-9.-]{1,10}))?$/i);
  if (qtvMatch) {
    const rawArgs = (qtvMatch[1] || qtvMatch[2] || '').trim();
    const tokens = rawArgs
      ? Array.from(
          new Set(
            rawArgs
              .split(/\s+/)
              .map((t) => t.trim().toUpperCase())
              .filter((t) => /^[A-Z0-9.-]{1,10}$/.test(t))
          )
        )
      : [];
    return {
      ...state,
      activeScreen: 'NEWS',
      activeNewsTab: 'TV',
      newsHubFilterTickers: tokens,
      selectedTicker: tokens.length > 0 ? tokens[0] : state.selectedTicker,
      hasResearchedTicker: tokens.length > 0 ? true : state.hasResearchedTicker,
    };
  }

  const parsed = parseCommandLineInput(rawCommand);
  if (parsed.type === 'SCREEN') {
    return {
      ...state,
      activeScreen: parsed.screen,
      // Global active ticker is preserved when opening a module without a ticker
    };
  }

  if (parsed.type === 'TICKER_SCREEN') {
    const ticker = parsed.ticker.toUpperCase();
    return {
      ...state,
      activeScreen: parsed.screen,
      selectedTicker: ticker,
      hasResearchedTicker: true,
    };
  }

  return state;
}

test('App.tsx initializes authoritative selectedTicker state to AAPL fallback', () => {
  assert.match(
    appSrc,
    /const \[selectedTicker, setSelectedTicker\] = useState<string>\('AAPL'\);/,
    'App.tsx must keep AAPL as the single initial fallback for selectedTicker'
  );
});

test('App.tsx QTV command updates global selectedTicker when a ticker is supplied', () => {
  const qtvStart = appSrc.indexOf('const qtvMatch = rawCommand.match');
  assert.ok(qtvStart > -1, 'Expected qtvMatch handler in App.tsx');
  const qtvBlock = appSrc.slice(qtvStart, qtvStart + 1100);
  assert.ok(
    qtvBlock.includes('setSelectedTicker(primaryTicker)'),
    'QTV command must update global selectedTicker when ticker tokens are provided'
  );
  assert.ok(
    qtvBlock.includes('setHasResearchedTicker(true)'),
    'QTV command must mark hasResearchedTicker when ticker tokens are provided'
  );
});

test('App.tsx bare screen commands preserve global selectedTicker instead of clearing it', () => {
  const screenStart = appSrc.indexOf("if (parsed.type === 'SCREEN')");
  assert.ok(screenStart > -1, 'Expected SCREEN handler in App.tsx');
  const screenEnd = appSrc.indexOf("if (parsed.type === 'TICKER_SCREEN')", screenStart);
  const screenBlock = appSrc.slice(screenStart, screenEnd);
  const gpBlockStart = screenBlock.indexOf("parsed.screen === 'GP'");
  assert.ok(gpBlockStart > -1, 'Expected GP/HP/DES/ANR screen branch in App.tsx');
  const gpBlock = screenBlock.slice(gpBlockStart, screenBlock.indexOf("} else if (parsed.screen === 'NEWS')", gpBlockStart));
  assert.ok(
    !gpBlock.includes("setSelectedTicker('')"),
    'Opening GP/HP/DES/ANR/POLY/UA without a ticker must not clear the global active ticker'
  );
});

test('Global active ticker lifecycle: initial AAPL -> QTV ANT -> GP/DES/HP/ANR -> GP NVDA -> QTV/ANR', () => {
  let state = createInitialState();
  // 1. Initial fallback is AAPL
  assert.equal(state.selectedTicker, 'AAPL');

  // 2. QTV ANT sets active ticker to ANT
  state = simulateCommand(state, 'QTV ANT');
  assert.equal(state.selectedTicker, 'ANT');
  assert.equal(state.activeScreen, 'NEWS');
  assert.equal(state.activeNewsTab, 'TV');
  assert.deepEqual(state.newsHubFilterTickers, ['ANT']);

  // 3. GP, DES, HP, and ANR retain ANT when opened without a ticker
  for (const screen of ['GP', 'DES', 'HP', 'ANR']) {
    state = simulateCommand(state, screen);
    assert.equal(state.selectedTicker, 'ANT', `${screen} must retain active ticker ANT`);
    assert.equal(state.activeScreen, screen);
  }

  // 4. GP NVDA replaces ANT with NVDA
  state = simulateCommand(state, 'GP NVDA');
  assert.equal(state.selectedTicker, 'NVDA');
  assert.equal(state.activeScreen, 'GP');

  // 5. Switching back to QTV without a ticker retains NVDA
  state = simulateCommand(state, 'QTV');
  assert.equal(state.selectedTicker, 'NVDA');
  assert.equal(state.activeNewsTab, 'TV');

  // 6. Opening ANR without submitting a ticker uses NVDA
  state = simulateCommand(state, 'ANR');
  assert.equal(state.selectedTicker, 'NVDA');
  assert.equal(state.activeScreen, 'ANR');
});

test('Direct ticker commands continue parsing correctly for GP, DES, HP, and ANR', () => {
  assert.deepEqual(parseCommandLineInput('GP NVDA'), {
    type: 'TICKER_SCREEN',
    ticker: 'NVDA',
    screen: 'GP',
  });
  assert.deepEqual(parseCommandLineInput('DES ANT'), {
    type: 'TICKER_SCREEN',
    ticker: 'ANT',
    screen: 'DES',
  });
  assert.deepEqual(parseCommandLineInput('HP ANT'), {
    type: 'TICKER_SCREEN',
    ticker: 'ANT',
    screen: 'HP',
  });
  assert.deepEqual(parseCommandLineInput('ANR NVDA'), {
    type: 'TICKER_SCREEN',
    ticker: 'NVDA',
    screen: 'ANR',
  });
});
