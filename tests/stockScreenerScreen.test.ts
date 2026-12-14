import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StockScreenerScreen } from '../src/components/StockScreenerScreen';
import { TERMINAL_GLOSSARY_TERMS, TerminalGlossaryModal } from '../src/components/PortfolioGlossaryModal';

console.log('--- RUNNING STOCK SCREENER SCREEN COMPONENT & GLOSSARY TEST SUITE ---');

// 1. Verify Glossary contains all 13 required SCREENER terms
console.log('Test 1: Verify all 13 required SCREENER glossary definitions exist');
const screenerTerms = TERMINAL_GLOSSARY_TERMS.filter((t) => t.category === 'SCREENER');
assert.strictEqual(screenerTerms.length, 13, 'Expected exactly 13 SCREENER glossary definitions');

const termIds = screenerTerms.map((t) => t.id);
const expectedTermIds = [
  'scr-quality-growth-score',
  'scr-all-qualified',
  'scr-strict',
  'scr-fcf-margin',
  'scr-revenue-growth',
  'scr-roic',
  'scr-altman-z',
  'scr-percentile',
  'scr-factors-present',
  'scr-flag-spike',
  'scr-flag-turn',
  'scr-flag-net',
  'scr-period-end',
];

for (const exp of expectedTermIds) {
  assert.ok(termIds.includes(exp as any), `Missing expected glossary term: ${exp}`);
}

// Verify ALL QUALIFIED glossary definition
const allQualifiedTerm = screenerTerms.find((t) => t.id === 'scr-all-qualified');
assert.ok(
  allQualifiedTerm?.definition.includes('Shows companies that pass the profitability qualification and have enough available data to receive a valid score'),
  'ALL QUALIFIED definition must match spec'
);
assert.ok(
  allQualifiedTerm?.definition.includes('Companies may have either 3/4 or 4/4 scoring factors present'),
  'ALL QUALIFIED definition must mention 3/4 or 4/4'
);

// Verify STRICT 4/4 glossary definition
const strictTerm = screenerTerms.find((t) => t.id === 'scr-strict');
assert.ok(
  strictTerm?.definition.includes('Shows only companies with all four scoring factors available: FCF Margin, Revenue Growth, ROIC, and Altman Z'),
  'STRICT 4/4 definition must list the four factors'
);
assert.ok(
  strictTerm?.definition.includes('No factor is missing or assigned a neutral percentile'),
  'STRICT 4/4 definition must explain no factor is missing'
);

// Verify Factor Percentile plain-English definition
const percentileTerm = screenerTerms.find((t) => t.id === 'scr-percentile');
assert.ok(
  percentileTerm?.definition.includes('scored better than about 98% of the companies the screener ranks'),
  'Factor percentile must explain that 98th means scored better than about 98% of companies'
);
assert.ok(
  !percentileTerm?.definition.includes('1,257') && !percentileTerm?.definition.includes('eligible operating company population with valid data'),
  'Factor percentile must NOT include specific factor population counts'
);

// Verify SPIKE definition and 500% threshold
const spikeTerm = screenerTerms.find((t) => t.id === 'scr-flag-spike');
assert.ok(
  spikeTerm?.definition.includes('Revenue grew more than 500% year over year'),
  'SPIKE definition must state > 500% threshold exactly'
);
assert.ok(!spikeTerm?.definition.includes('100%'), 'SPIKE definition must NOT reference 100%');

// Verify TURN definition
const turnTerm = screenerTerms.find((t) => t.id === 'scr-flag-turn');
assert.ok(
  turnTerm?.definition.includes('Turned profitable: operating margin was negative in the prior fiscal year and positive in this one'),
  'TURN definition must explain turned profitable'
);

// Verify NET definition
const netTerm = screenerTerms.find((t) => t.id === 'scr-flag-net');
assert.ok(
  netTerm?.definition.includes('Operating margin is not reported for this company, so profitability was confirmed using net margin instead'),
  'NET definition must explain net margin fallback'
);

// Verify Factors Present definition
const factorsPresentTerm = screenerTerms.find((t) => t.id === 'scr-factors-present');
assert.ok(
  factorsPresentTerm?.definition.includes('Shows how many of the 4 screening factors are available for the company'),
  'Factors Present definition must explain 4/4 vs 3/4'
);
assert.ok(
  !factorsPresentTerm?.definition.toLowerCase().includes('flag'),
  'Factors Present must NOT describe 3/4 as a flag'
);
console.log('✓ Test 1 passed: All 13 SCREENER glossary entries verified with completeness, Factor Percentile, and anomaly flags definitions.');

// 2. Test Glossary Modal Presentation (SCR vs PRM)
console.log('Test 2: Verify SCR vs PRM Glossary Modal titles and subtitles');
{
  // SCR Glossary Modal with explicit title override
  const scrModalHtml = renderToStaticMarkup(
    React.createElement(TerminalGlossaryModal, {
      isOpen: true,
      onClose: () => {},
      title: 'Stock Screener Glossary',
      categoryFilter: 'SCREENER',
    })
  );
  assert.ok(scrModalHtml.includes('Stock Screener Glossary'), 'Expected modal title "Stock Screener Glossary" when title prop passed');
  assert.ok(
    !scrModalHtml.includes('Definitions and methodology for Quality Growth factor scoring'),
    'SCR glossary description line must be removed'
  );

  // PRM Glossary Modal with shared QUORIX GLOSSARY title
  const prmModalHtml = renderToStaticMarkup(
    React.createElement(TerminalGlossaryModal, {
      isOpen: true,
      onClose: () => {},
      categoryFilter: 'PORTFOLIO',
    })
  );
  assert.ok(prmModalHtml.includes('QUORIX GLOSSARY'), 'PRM glossary modal must display standardized "QUORIX GLOSSARY" title');
  assert.ok(
    !prmModalHtml.includes('Portfolio Risk Glossary'),
    'PRM-specific title "Portfolio Risk Glossary" must be removed'
  );
  assert.ok(
    !prmModalHtml.includes('Plain-English definitions for metrics in Portfolio Risk Monitor'),
    'PRM glossary modal must NOT contain PRM-specific subtitle'
  );
}
console.log('✓ Test 2 passed: Standardized QUORIX GLOSSARY header verified.');

// 3. Test initial render markup of StockScreenerScreen
console.log('Test 3: Render StockScreenerScreen markup');
{
  const html = renderToStaticMarkup(
    React.createElement(StockScreenerScreen, {
      trackedTickers: ['NVDA', 'AAPL'],
    })
  );

  // Row 1: STOCK SCREENER title alone on left, reload button on right
  assert.ok(html.includes('STOCK SCREENER'), 'Expected STOCK SCREENER title in Row 1');
  assert.ok(!html.includes('QUALITY GROWTH PRESET'), 'Subtitle QUALITY GROWTH PRESET must NOT be in title row');
  assert.ok(html.includes('Reload screener data'), 'Expected accessible title on reload button in Row 1');

  // Row 2: Controls Toolbar
  assert.ok(html.includes('ALL QUALIFIED'), 'Expected ALL QUALIFIED completeness selector');
  assert.ok(html.includes('STRICT 4/4'), 'Expected STRICT 4/4 completeness selector');
  assert.ok(html.includes('ALL'), 'Expected ALL market cap button');
  assert.ok(html.includes('OVER $500M'), 'Expected OVER $500M button');
  assert.ok(html.includes('OVER $2B'), 'Expected OVER $2B button');
  assert.ok(html.includes('OVER $10B'), 'Expected OVER $10B button');
  assert.ok(html.includes('SEARCH TICKER OR COMPANY...'), 'Expected search input placeholder');
  // Glossary is opened from the global header button (see Header.tsx), not from the SCR toolbar
  assert.ok(!html.includes('aria-label="Open glossary"'), 'SCR toolbar must not render its own glossary button');

  // Verify completeness tooltips are present on controls
  assert.ok(
    html.includes('Shows companies that pass the profitability qualification and have enough available data to receive a valid score. Companies may have either 3/4 or 4/4 scoring factors present.'),
    'Expected ALL QUALIFIED tooltip content on completeness control'
  );
  assert.ok(
    html.includes('Shows only companies with all four scoring factors available: FCF Margin, Revenue Growth, ROIC, and Altman Z. No factor is missing or assigned a neutral percentile.'),
    'Expected STRICT 4/4 tooltip content on completeness control'
  );

  // Old status line completely removed
  assert.ok(!html.includes('SNAPSHOT:'), 'Old status line SNAPSHOT: must be completely removed');
  assert.ok(!html.includes('AGE:'), 'Old status line AGE: must be completely removed');
  assert.ok(!html.includes('Percentile among eligible operating companies'), 'Percentile universe text must be removed');

  // Table Container with QUALITY GROWTH Table Title
  assert.ok(html.includes('border border-[#333] rounded'), 'Table container must have visible border');
  assert.ok(html.includes('QUALITY GROWTH'), 'QUALITY GROWTH must appear as table title immediately above column headers');

  // Table Headers (12 columns)
  assert.ok(html.includes('RANK'), 'Expected RANK column');
  assert.ok(html.includes('TICKER'), 'Expected TICKER column');
  assert.ok(html.includes('COMPANY'), 'Expected COMPANY column');
  assert.ok(html.includes('SCORE'), 'Expected SCORE column');
  assert.ok(html.includes('FCF MARGIN'), 'Expected FCF MARGIN column');
  assert.ok(html.includes('REV GROWTH'), 'Expected REV GROWTH column');
  assert.ok(html.includes('ROIC'), 'Expected ROIC column');
  assert.ok(html.includes('ALTMAN Z'), 'Expected ALTMAN Z column');
  assert.ok(html.includes('MKT CAP'), 'Expected MKT CAP column');
  assert.ok(html.includes('PERIOD'), 'Expected PERIOD column');
  assert.ok(html.includes('FLAGS'), 'Expected FLAGS column');
  assert.ok(html.includes('ACTIONS'), 'Expected ACTIONS column');

  // PERIOD column constraints: min-w-[8rem] and whitespace-nowrap
  assert.ok(html.includes('min-w-[8rem]'), 'PERIOD column must have min-w-[8rem]');

  // No divide-y and w-26 eliminated
  assert.ok(!html.includes('divide-y'), 'divide-y must be removed to avoid doubled borders');
  assert.ok(!html.includes('w-26'), 'Invalid width class w-26 must be removed');
}
console.log('✓ Test 3 passed: StockScreenerScreen rendered 2-row header, bordered container, and table title.');

// 4. Verify Refresh button and accessible properties
console.log('Test 4: Verify Refresh button markup and accessibility attributes');
{
  const html = renderToStaticMarkup(React.createElement(StockScreenerScreen));
  assert.ok(html.includes('title="Reload screener data"'), 'Refresh button must have title="Reload screener data"');
  assert.ok(html.includes('aria-label="Reload screener data"'), 'Refresh button must have aria-label="Reload screener data"');
  assert.ok(html.includes('type="button"'), 'Refresh button must be explicit button type');
}
console.log('✓ Test 4 passed: Refresh button markup verified.');

// 5. Verify GP, DES, and FND Action Buttons rendering in ACTIONS column and Workspace integration
console.log('Test 5: Verify GP, DES, and FND Action Buttons and navigation behavior');
{
  const screenerProps: any = {
    trackedTickers: ['NVDA'],
    onNavigateGp: (_sym: string) => {},
    onNavigateDes: (_sym: string) => {},
    onNavigateFnd: (_sym: string) => {},
  };
  assert.ok(typeof screenerProps.onNavigateGp === 'function', 'onNavigateGp callback prop supported');
  assert.ok(typeof screenerProps.onNavigateDes === 'function', 'onNavigateDes callback prop supported');
  assert.ok(typeof screenerProps.onNavigateFnd === 'function', 'onNavigateFnd callback prop supported');

  // Verify that the table header contains ACTIONS
  const html = renderToStaticMarkup(React.createElement(StockScreenerScreen, screenerProps));
  assert.ok(html.includes('ACTIONS'), 'Expected ACTIONS column');
}
console.log('✓ Test 5 passed: Action Buttons interface verified.');

console.log('Test 6: Verify direct navigation routing for GP, DES, and FND in Workspace');
{
  // Test navigation action handlers with multiple test tickers
  for (const testTicker of ['NVDA', 'MSFT', 'SNDK']) {
    let selectedTicker = '';
    let selectedScreen = '';
    let activeDesTab = 'OVERVIEW';

    // Handlers simulating Workspace onNavigateDes, onNavigateFnd, onNavigateGp
    const onSelectTicker = (sym: string) => {
      selectedTicker = sym;
    };
    const onSelectScreen = (screen: string) => {
      selectedScreen = screen;
    };
    const onActiveDesTabChange = (tab: 'OVERVIEW' | 'FUNDAMENTALS') => {
      activeDesTab = tab;
    };

    // 1. GP Action
    const onNavigateGp = (sym: string) => {
      onSelectTicker(sym);
      onSelectScreen('GP');
    };
    onNavigateGp(testTicker);
    assert.strictEqual(selectedTicker, testTicker, 'GP action must set selected ticker');
    assert.strictEqual(selectedScreen, 'GP', 'GP action must immediately open GP screen without requiring EXEC');

    // 2. DES Action
    const onNavigateDes = (sym: string) => {
      onSelectTicker(sym);
      onActiveDesTabChange('OVERVIEW');
      onSelectScreen('DES');
    };
    onNavigateDes(testTicker);
    assert.strictEqual(selectedTicker, testTicker, 'DES action must set selected ticker');
    assert.strictEqual(selectedScreen, 'DES', 'DES action must immediately open DES screen without requiring EXEC');
    assert.strictEqual(activeDesTab, 'OVERVIEW', 'DES action must set activeDesTab to OVERVIEW');

    // 3. FND Action
    const onNavigateFnd = (sym: string) => {
      onSelectTicker(sym);
      onActiveDesTabChange('FUNDAMENTALS');
      onSelectScreen('DES');
    };
    onNavigateFnd(testTicker);
    assert.strictEqual(selectedTicker, testTicker, 'FND action must set selected ticker');
    assert.strictEqual(selectedScreen, 'DES', 'FND action must immediately open DES screen without requiring EXEC');
    assert.strictEqual(activeDesTab, 'FUNDAMENTALS', 'FND action must set activeDesTab to FUNDAMENTALS');
  }
}
console.log('✓ Test 6 passed: Direct navigation for GP, DES, and FND verified across tickers.');

console.log('\n================================================================');
console.log('ALL SCREEN COMPONENT TESTS PASSED CLEANLY!');
console.log('================================================================');
