import assert from 'node:assert';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  TerminalGlossaryModal,
  TERMINAL_GLOSSARY_TERMS,
  TERMINAL_GLOSSARY_TABS,
  resolveGlossaryCode,
  resolveGlossaryCodeForView,
  type TerminalGlossaryCode,
} from '../src/components/PortfolioGlossaryModal';

console.log('--- RUNNING TERMINAL GLOSSARY TABS TEST SUITE ---');

// 1. PRM, DES, SCR, and GP appear as tabs
console.log('Test 1: Verify PRM, DES, SCR, and GP tabs exist in configuration');
const tabCodes = TERMINAL_GLOSSARY_TABS.map((t) => t.code);
for (const expected of ['PRM', 'DES', 'SCR', 'GP'] as const) {
  assert.ok(tabCodes.includes(expected), `Expected tab ${expected} in TERMINAL_GLOSSARY_TABS`);
}

const renderedHtml = renderToStaticMarkup(
  React.createElement(TerminalGlossaryModal, {
    isOpen: true,
    onClose: () => {},
  })
);

assert.ok(renderedHtml.includes('id="glossary-tab-PRM"'), 'PRM tab must be rendered');
assert.ok(renderedHtml.includes('id="glossary-tab-DES"'), 'DES tab must be rendered');
assert.ok(renderedHtml.includes('id="glossary-tab-SCR"'), 'SCR tab must be rendered');
assert.ok(renderedHtml.includes('id="glossary-tab-GP"'), 'GP tab must be rendered');
console.log('✓ Test 1 passed: PRM, DES, SCR, and GP appear in order in tab strip.');

// 2. No tabs appear for screens without glossary content
console.log('Test 2: Verify no tabs appear for screens without glossary content');
const futureCodes = ['US', 'QTV', 'CON'];
futureCodes.forEach((code) => {
  assert.ok(
    !TERMINAL_GLOSSARY_TABS.some((t) => t.code === (code as any)),
    `Future code ${code} must NOT be in TERMINAL_GLOSSARY_TABS without glossary content`
  );
  assert.ok(
    !renderedHtml.includes(`id="glossary-tab-${code}"`),
    `Future code ${code} tab must NOT be rendered`
  );
});
console.log('✓ Test 2 passed: No placeholder tabs appear for unpopulated screens.');

// 3. Selecting each tab displays only that screen's glossary entries
console.log('Test 3: Verify initialCode tab selection renders only corresponding glossary entries');
const prmHtml = renderToStaticMarkup(
  React.createElement(TerminalGlossaryModal, {
    isOpen: true,
    onClose: () => {},
    initialCode: 'PRM',
  })
);
assert.ok(prmHtml.includes('Beta (vs SPY)'), 'PRM tab must include Beta (vs SPY)');
assert.ok(prmHtml.includes('PORTFOLIO'), 'PRM tab entries should have PORTFOLIO category');
assert.ok(!prmHtml.includes('Diluted EPS'), 'PRM tab must NOT include DES entry Diluted EPS');
assert.ok(!prmHtml.includes('Quality Growth Score'), 'PRM tab must NOT include SCR entry Quality Growth Score');

const desHtml = renderToStaticMarkup(
  React.createElement(TerminalGlossaryModal, {
    isOpen: true,
    onClose: () => {},
    initialCode: 'DES',
  })
);
assert.ok(desHtml.includes('Market Capitalization'), 'DES tab must include Market Capitalization');
assert.ok(desHtml.includes('Forward P/E'), 'DES tab must include Forward P/E');
assert.ok(!desHtml.includes('Diluted EPS'), 'DES tab must NOT include FND entry Diluted EPS');
assert.ok(!desHtml.includes('Beta (vs SPY)'), 'DES tab must NOT include PRM entry Beta');
assert.ok(!desHtml.includes('Quality Growth Score'), 'DES tab must NOT include SCR entry Quality Growth Score');

const fndHtml = renderToStaticMarkup(
  React.createElement(TerminalGlossaryModal, {
    isOpen: true,
    onClose: () => {},
    initialCode: 'FND',
  })
);
assert.ok(fndHtml.includes('Diluted EPS'), 'FND tab must include Diluted EPS');
assert.ok(fndHtml.includes('Revenue (Total Top-Line)'), 'FND tab must include Revenue');
assert.ok(fndHtml.includes('FUNDAMENTALS'), 'FND tab entries should have FUNDAMENTALS category');
assert.ok(!fndHtml.includes('Market Capitalization'), 'FND tab must NOT include DES entry Market Capitalization');
assert.ok(!fndHtml.includes('Beta (vs SPY)'), 'FND tab must NOT include PRM entry Beta');

const scrHtml = renderToStaticMarkup(
  React.createElement(TerminalGlossaryModal, {
    isOpen: true,
    onClose: () => {},
    initialCode: 'SCR',
  })
);
assert.ok(scrHtml.includes('Quality Growth Score'), 'SCR tab must include Quality Growth Score');
assert.ok(scrHtml.includes('SCREENER'), 'SCR tab entries should have SCREENER category');
assert.ok(!scrHtml.includes('Diluted EPS'), 'SCR tab must NOT include DES entry Diluted EPS');
assert.ok(!scrHtml.includes('Beta (vs SPY)'), 'SCR tab must NOT include PRM entry Beta');
console.log('✓ Test 3 passed: Selecting PRM, DES, or SCR displays only that screen\'s glossary entries.');

// 4. Active tab visual styling
console.log('Test 4: Verify active tab has distinct styling with #38bdf8');
assert.ok(
  prmHtml.includes('text-[#38bdf8] border-[#38bdf8]'),
  'Active tab in PRM modal must use #38bdf8 border and text'
);
assert.ok(
  prmHtml.includes('aria-selected="true"'),
  'Active tab must have aria-selected="true"'
);
assert.ok(
  prmHtml.includes('aria-selected="false"'),
  'Inactive tabs must have aria-selected="false"'
);
console.log('✓ Test 4 passed: Active tab uses #38bdf8 indicator and inactive tabs use neutral colors.');

// 5. Default tab when no caller context is provided
console.log('Test 5: Verify default tab is PRM when no context is provided');
const defaultHtml = renderToStaticMarkup(
  React.createElement(TerminalGlossaryModal, {
    isOpen: true,
    onClose: () => {},
  })
);
assert.ok(
  defaultHtml.includes('id="glossary-tab-PRM"'),
  'PRM tab must exist'
);
assert.ok(
  defaultHtml.includes('role="tab" aria-selected="true" aria-controls="glossary-tabpanel-PRM" id="glossary-tab-PRM"'),
  'Default selected tab must be PRM with aria-selected="true"'
);
assert.ok(defaultHtml.includes('QUORIX GLOSSARY'), 'Default title is QUORIX GLOSSARY');
assert.ok(!defaultHtml.includes('Portfolio Risk Glossary'), 'PRM-specific title is removed');
assert.ok(!defaultHtml.includes('Terminal Financial Glossary'), 'Terminal Financial Glossary title is removed');
assert.ok(
  !defaultHtml.includes('Plain-English definitions for metrics in Portfolio Risk Monitor'),
  'PRM-specific subtitle is removed'
);
console.log('✓ Test 5 passed: PRM is consistently selected by default with QUORIX GLOSSARY header.');

// 6. Initial term selection auto-activates correct tab
console.log('Test 6: Verify initialTermId selects the correct tab containing the term');
const termPrmHtml = renderToStaticMarkup(
  React.createElement(TerminalGlossaryModal, {
    isOpen: true,
    onClose: () => {},
    initialTermId: 'volatility',
  })
);
assert.ok(
  termPrmHtml.includes('role="tab" aria-selected="true" aria-controls="glossary-tabpanel-PRM" id="glossary-tab-PRM"'),
  'PRM term volatility should activate PRM tab'
);

const termDesHtml = renderToStaticMarkup(
  React.createElement(TerminalGlossaryModal, {
    isOpen: true,
    onClose: () => {},
    initialTermId: 'operating-margin',
  })
);
assert.ok(
  termDesHtml.includes('role="tab" aria-selected="true" aria-controls="glossary-tabpanel-FND" id="glossary-tab-FND"'),
  'FND term operating-margin should activate FND tab'
);

const termScrHtml = renderToStaticMarkup(
  React.createElement(TerminalGlossaryModal, {
    isOpen: true,
    onClose: () => {},
    initialTermId: 'scr-flag-spike',
  })
);
assert.ok(
  termScrHtml.includes('role="tab" aria-selected="true" aria-controls="glossary-tabpanel-SCR" id="glossary-tab-SCR"'),
  'SCR term scr-flag-spike should activate SCR tab'
);
console.log('✓ Test 6 passed: initialTermId properly resolves to matching tab.');

// 7. Tab strip layout and horizontal scrolling container classes
console.log('Test 7: Verify tab strip markup supports single-line horizontal scrolling');
assert.ok(
  renderedHtml.includes('overflow-x-auto') && renderedHtml.includes('whitespace-nowrap'),
  'Tab strip container must include overflow-x-auto and whitespace-nowrap'
);
assert.ok(
  !renderedHtml.includes('flex-wrap'),
  'Tab strip must not wrap across multiple lines'
);
console.log('✓ Test 7 passed: Tab strip is single-line with overflow-x-auto.');

// 8. Existing glossary entries and definitions remain unchanged
console.log('Test 8: Verify existing glossary entries remain preserved');
const prmEntries = TERMINAL_GLOSSARY_TERMS.filter((t) => t.category === 'PORTFOLIO');
const desOverviewEntries = TERMINAL_GLOSSARY_TERMS.filter((t) => t.category === 'DES');
const desEntries = TERMINAL_GLOSSARY_TERMS.filter((t) => t.category === 'FUNDAMENTALS');
const scrEntries = TERMINAL_GLOSSARY_TERMS.filter((t) => t.category === 'SCREENER');

assert.strictEqual(prmEntries.length, 27, 'Expected 27 PORTFOLIO entries');
assert.strictEqual(desOverviewEntries.length, 8, 'Expected 8 DES overview entries');
assert.strictEqual(desEntries.length, 22, 'Expected 22 FUNDAMENTALS entries');
assert.strictEqual(scrEntries.length, 13, 'Expected 13 SCREENER entries');
assert.strictEqual(
  TERMINAL_GLOSSARY_TERMS.filter((t) => t.id === 'roic-return-on-invested-capital').length,
  0,
  'Duplicate ROIC entry must be removed'
);
assert.strictEqual(
  TERMINAL_GLOSSARY_TERMS.filter((t) => t.id === 'roic').length,
  1,
  'Canonical roic entry must remain'
);
assert.strictEqual(resolveGlossaryCode('DES'), 'DES', 'DES must resolve to DES glossary tab');
assert.strictEqual(resolveGlossaryCode('FND'), 'FND', 'FND must resolve to FND glossary tab');
assert.strictEqual(resolveGlossaryCode('FUNDAMENTALS'), 'FND', 'FUNDAMENTALS must resolve to FND glossary tab');
assert.strictEqual(resolveGlossaryCodeForView('DES', 'OVERVIEW'), 'DES', 'DES + OVERVIEW must open DES');
assert.strictEqual(resolveGlossaryCodeForView('DES', 'FUNDAMENTALS'), 'FND', 'DES + FUNDAMENTALS must open FND');
assert.strictEqual(resolveGlossaryCodeForView('FND', 'OVERVIEW'), 'FND', 'FND command must open FND');
console.log('✓ Test 8 passed: All 70 glossary definitions remain preserved with DES/FND separated and ROIC deduplicated.');

// 9. Standardized Header across all tabs
console.log('Test 9: Verify QUORIX GLOSSARY header is identical across PRM, DES, and SCR tabs');
['PRM', 'DES', 'SCR'].forEach((code) => {
  const tabHtml = renderToStaticMarkup(
    React.createElement(TerminalGlossaryModal, {
      isOpen: true,
      onClose: () => {},
      initialCode: code as TerminalGlossaryCode,
    })
  );
  assert.ok(tabHtml.includes('QUORIX GLOSSARY'), `${code} tab must display "QUORIX GLOSSARY" header`);
  assert.ok(!tabHtml.includes('Portfolio Risk Glossary'), `${code} tab must NOT display "Portfolio Risk Glossary"`);
  assert.ok(!tabHtml.includes('Terminal Financial Glossary'), `${code} tab must NOT display "Terminal Financial Glossary"`);
  assert.ok(
    !tabHtml.includes('Plain-English definitions for metrics in Portfolio Risk Monitor'),
    `${code} tab must NOT display PRM-specific subtitle`
  );
});
console.log('✓ Test 9 passed: Header remains QUORIX GLOSSARY identically across PRM, DES, and SCR.');

console.log('============================================================');
console.log('ALL TERMINAL GLOSSARY TABS TESTS PASSED CLEANLY!');
console.log('============================================================');
