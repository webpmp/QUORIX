import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRecognizedCommandPrefix } from '../src/utils/commandParser';

test('Phase 2 Recognition: Recognized commands followed by space and query', () => {
  // Helper to extract command & ticker query exactly as Header does
  function extractCommandAndTicker(input: string) {
    const prefixMatch = extractRecognizedCommandPrefix(input);
    if (!prefixMatch || !prefixMatch.prefix) return null;
    if (!prefixMatch.remainder || !/^\s/.test(prefixMatch.remainder)) return null;
    const tickerQuery = prefixMatch.remainder.trim();
    if (!tickerQuery) return null;
    return {
      prefix: prefixMatch.prefix,
      commandCode: prefixMatch.commandCode,
      tickerQuery,
      remainder: prefixMatch.remainder,
    };
  }

  // 1. GP AA -> command GP, ticker AA
  const gpAa = extractCommandAndTicker('GP AA');
  assert.ok(gpAa);
  assert.equal(gpAa.prefix, 'GP');
  assert.equal(gpAa.commandCode, 'GP');
  assert.equal(gpAa.tickerQuery, 'AA');

  // 2. NEWS AAPL -> command NEWS, ticker AAPL
  const newsAapl = extractCommandAndTicker('NEWS AAPL');
  assert.ok(newsAapl);
  assert.equal(newsAapl.prefix, 'NEWS');
  assert.equal(newsAapl.commandCode, 'NEWS');
  assert.equal(newsAapl.tickerQuery, 'AAPL');

  // 3. DES NV -> command DES, ticker NV
  const desNv = extractCommandAndTicker('DES NV');
  assert.ok(desNv);
  assert.equal(desNv.prefix, 'DES');
  assert.equal(desNv.commandCode, 'DES');
  assert.equal(desNv.tickerQuery, 'NV');

  // 4. FND MS -> command FND, ticker MS
  const fndMs = extractCommandAndTicker('FND MS');
  assert.ok(fndMs);
  assert.equal(fndMs.prefix, 'FND');
  assert.equal(fndMs.commandCode, 'FND');
  assert.equal(fndMs.tickerQuery, 'MS');

  // 5. CON PELOSI -> command CON, query PELOSI
  const conPelosi = extractCommandAndTicker('CON PELOSI');
  assert.ok(conPelosi);
  assert.equal(conPelosi.prefix, 'CON');
  assert.equal(conPelosi.commandCode, 'CON');
  assert.equal(conPelosi.tickerQuery, 'PELOSI');

  // 6. Command without space: GP -> null (no suggestions)
  assert.equal(extractCommandAndTicker('GP'), null);

  // 7. Command with space but no ticker query: GP  -> null (no suggestions)
  assert.equal(extractCommandAndTicker('GP '), null);
  assert.equal(extractCommandAndTicker('GP   '), null);

  // 8. Partial command text: G or NEW -> null (not recognized command)
  assert.equal(extractCommandAndTicker('G'), null);
  assert.equal(extractCommandAndTicker('G AA'), null);
  assert.equal(extractCommandAndTicker('NEW'), null);

  // 9. Plain ticker without command: AAPL -> null (no command prefix)
  assert.equal(extractCommandAndTicker('AAPL'), null);
});

test('Phase 3 Suggestion Selection: Preserves command and replaces only ticker query', () => {
  function applySuggestion(currentCommand: string, selectedSymbol: string) {
    const prefixMatch = extractRecognizedCommandPrefix(currentCommand);
    if (!prefixMatch || !prefixMatch.prefix) return currentCommand;
    const commandPart = currentCommand.slice(0, prefixMatch.prefix.length);
    const remainder = currentCommand.slice(prefixMatch.prefix.length);
    const leadingSpaces = remainder.match(/^\s+/)?.[0] || ' ';
    return `${commandPart}${leadingSpaces}${selectedSymbol}`;
  }

  // 1. GP AA -> select AAPL -> GP AAPL
  assert.equal(applySuggestion('GP AA', 'AAPL'), 'GP AAPL');

  // 2. NEWS AA -> select AAOI -> NEWS AAOI
  assert.equal(applySuggestion('NEWS AA', 'AAOI'), 'NEWS AAOI');

  // 3. DES NV -> select NVDA -> DES NVDA
  assert.equal(applySuggestion('DES NV', 'NVDA'), 'DES NVDA');

  // 4. FND MS -> select MSFT -> FND MSFT
  assert.equal(applySuggestion('FND MS', 'MSFT'), 'FND MSFT');

  // 5. Multi-word command alias: GRAPH PRICE AA -> select AAPL -> GRAPH PRICE AAPL
  assert.equal(applySuggestion('GRAPH PRICE AA', 'AAPL'), 'GRAPH PRICE AAPL');

  // 6. Preserves extra spacing: GP   AA -> select AAPL -> GP   AAPL
  assert.equal(applySuggestion('GP   AA', 'AAPL'), 'GP   AAPL');
});

test('Suggestion Data Formatting: Maps API results correctly into ticker suggestions', () => {
  const rawApiResults = [
    { symbol: 'AAPL', name: 'Apple Inc.', instrumentType: 'EQUITY', exchange: 'NASDAQ', supported: true },
    { symbol: 'AAOI', name: 'Applied Optoelectronics, Inc.', instrumentType: 'EQUITY', exchange: 'NASDAQ', supported: true },
    { symbol: 'BAD', name: 'Unsupported', instrumentType: 'EQUITY', exchange: 'OTC', supported: false },
  ];

  const suggestions = rawApiResults
    .filter((r: any) => r?.supported !== false)
    .slice(0, 6)
    .map((r: any) => ({
      symbol: String(r.symbol || '').toUpperCase(),
      name: String(r.name || r.symbol || ''),
      instrumentType: String(r.instrumentType || 'EQUITY'),
      exchange: String(r.exchange || ''),
    }));

  assert.equal(suggestions.length, 2);
  assert.deepEqual(suggestions[0], {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    instrumentType: 'EQUITY',
    exchange: 'NASDAQ',
  });
  assert.deepEqual(suggestions[1], {
    symbol: 'AAOI',
    name: 'Applied Optoelectronics, Inc.',
    instrumentType: 'EQUITY',
    exchange: 'NASDAQ',
  });
});


test('Phase 2 & 3: History selection executes command, closes history and autocomplete, and suppresses autocomplete reopening', () => {
  // Model state transitions matching Header.tsx
  let currentCommand = '';
  let isHistoryOpen = true;
  let isSuggestionsOpen = true;
  let suggestions = [{ symbol: 'SNDK', name: 'Sandisk', instrumentType: 'EQUITY', exchange: 'NASDAQ' }];
  let isUserTyping = false;
  let executedCommand = '';

  const onCommandChange = (cmd: string) => {
    currentCommand = cmd;
  };

  const onCommandSubmit = (e: any) => {
    executedCommand = currentCommand;
  };

  const handleSelectHistoryItem = (entry: string) => {
    isUserTyping = false;
    isHistoryOpen = false;
    isSuggestionsOpen = false;
    suggestions = [];
    onCommandChange(entry);
    // Programmatic submit triggered by requestSubmit
    onCommandSubmit({ preventDefault: () => {} });
  };

  // 1. User clicks GP SNDK in history
  handleSelectHistoryItem('GP SNDK');

  assert.equal(currentCommand, 'GP SNDK', 'Input must update to GP SNDK');
  assert.equal(executedCommand, 'GP SNDK', 'Execution must receive exact command GP SNDK');
  assert.equal(isHistoryOpen, false, 'History dropdown must close');
  assert.equal(isSuggestionsOpen, false, 'Suggestions dropdown must close');
  assert.equal(suggestions.length, 0, 'Suggestions list must be empty');

  // 2. Destination screen updates currentCommand / prefill (simulating App.tsx prefill effect)
  // Since isUserTyping is false, autocomplete should NOT activate
  const canActivateAutocomplete = (cmd: string, typing: boolean) => {
    if (!typing) return false;
    const prefixMatch = extractRecognizedCommandPrefix(cmd);
    if (!prefixMatch || !prefixMatch.prefix) return false;
    if (!prefixMatch.remainder || !/^\s/.test(prefixMatch.remainder)) return false;
    return Boolean(prefixMatch.remainder.trim());
  };

  assert.equal(canActivateAutocomplete(currentCommand, isUserTyping), false, 'Autocomplete must remain dormant when not typing');

  // 3. Normal typing resumes: user begins typing
  isUserTyping = true;
  assert.equal(canActivateAutocomplete('GP AA', isUserTyping), true, 'Autocomplete activates when user types a recognized command and ticker');
});


test('Immediate Submission: Suggestion selection (click or Enter) executes completed command immediately without second Enter', () => {
  let currentCommand = 'GP SND';
  let isSuggestionsOpen = true;
  let suggestions = [
    { symbol: 'SNDK', name: 'SanDisk Corporation', instrumentType: 'EQUITY', exchange: 'NASDAQ' }
  ];
  let highlightedIndex = 0;
  let isUserTyping = true;
  let submittedCount = 0;
  let submittedCommand = '';

  const onCommandChange = (cmd: string) => {
    currentCommand = cmd;
  };

  const onCommandSubmit = () => {
    submittedCount++;
    submittedCommand = currentCommand;
  };

  // Simulating handleSelectSuggestion from Header.tsx
  const handleSelectSuggestion = (opt: any) => {
    isUserTyping = false;
    const prefixMatch = extractRecognizedCommandPrefix(currentCommand);
    if (!prefixMatch || !prefixMatch.prefix) return;

    const commandPart = currentCommand.slice(0, prefixMatch.prefix.length);
    const remainder = currentCommand.slice(prefixMatch.prefix.length);
    const leadingSpaces = remainder.match(/^\s+/)?.[0] || ' ';
    const newCommand = `${commandPart}${leadingSpaces}${opt.symbol}`;

    setIsSuggestionsOpen(false);
    suggestions = [];
    highlightedIndex = -1;
    onCommandChange(newCommand);
    // Programmatic submission via requestSubmit effect
    onCommandSubmit();
  };

  const setIsSuggestionsOpen = (val: boolean) => {
    isSuggestionsOpen = val;
  };

  // Simulate user pressing Enter on highlighted suggestion (or clicking it)
  handleSelectSuggestion(suggestions[highlightedIndex]);

  // 1. Completed command must be GP SNDK, NOT previous partial GP SND
  assert.equal(currentCommand, 'GP SNDK');
  assert.equal(submittedCommand, 'GP SNDK');
  assert.equal(submittedCount, 1, 'Must execute exactly once on selection');

  // 2. Dropdown and suggestions must close immediately
  assert.equal(isSuggestionsOpen, false);
  assert.equal(suggestions.length, 0);
  assert.equal(highlightedIndex, -1);
  assert.equal(isUserTyping, false);
});
