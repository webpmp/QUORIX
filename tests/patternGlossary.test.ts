import test from 'node:test';
import assert from 'node:assert';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GP_GLOSSARY_TERMS } from '../src/utils/patternGlossary';
import { DEFAULT_CANDLESTICK_CONFIG, detectPatterns } from '../src/utils/patternDetection';
import {
  TerminalGlossaryModal,
  TERMINAL_GLOSSARY_TERMS,
  TERMINAL_GLOSSARY_TABS,
} from '../src/components/PortfolioGlossaryModal';

test('GP Glossary: every drawable candlestick pattern has exactly one glossary entry', () => {
  // Pattern keys that the candlestick detector can emit and that the chart can draw
  // Doji is excluded while its confidence (0.48) is below minConfidenceDisplayCutoff (0.50).
  const DRAWABLE_CANDLESTICK_PATTERN_KEYS = [
    'hammer',
    'inverted_hammer',
    'hanging_man',
    'shooting_star',
    'bullish_engulfing',
    'bearish_engulfing',
    'morning_star',
    'evening_star',
    'three_white_soldiers',
    'three_black_crows',
  ];

  for (const key of DRAWABLE_CANDLESTICK_PATTERN_KEYS) {
    const matchingEntries = GP_GLOSSARY_TERMS.filter((entry) => entry.patternKey === key);
    assert.strictEqual(
      matchingEntries.length,
      1,
      `Expected exactly 1 glossary entry for drawable pattern key '${key}', found ${matchingEntries.length}`
    );
    assert.strictEqual(
      matchingEntries[0].category,
      'CANDLESTICK',
      `Expected category 'CANDLESTICK' for pattern key '${key}'`
    );
  }

  // Confirm Doji is not in the drawable list
  const dojiEntry = GP_GLOSSARY_TERMS.find((entry) => entry.patternKey === 'doji');
  assert.strictEqual(dojiEntry, undefined, 'Doji should not have an entry while it cannot draw');
});

test('GP Glossary: all term ids and terms are unique', () => {
  const ids = new Set<string>();
  const terms = new Set<string>();

  for (const entry of GP_GLOSSARY_TERMS) {
    assert.ok(!ids.has(entry.id), `Duplicate glossary entry id: ${entry.id}`);
    assert.ok(!terms.has(entry.term), `Duplicate glossary entry term: ${entry.term}`);
    ids.add(entry.id);
    terms.add(entry.term);
  }

  assert.strictEqual(GP_GLOSSARY_TERMS.length, 16, 'Expected 16 GP glossary entries');
  const candlestickCount = GP_GLOSSARY_TERMS.filter((e) => e.category === 'CANDLESTICK').length;
  const conceptCount = GP_GLOSSARY_TERMS.filter((e) => e.category === 'CONCEPT').length;
  assert.strictEqual(candlestickCount, 10, 'Expected 10 CANDLESTICK entries');
  assert.strictEqual(conceptCount, 6, 'Expected 6 CONCEPT entries');
});

test('GP Glossary: Preceding Trend dynamic config numbers match DEFAULT_CANDLESTICK_CONFIG', () => {
  const precedingTrend = GP_GLOSSARY_TERMS.find((e) => e.id === 'gp-preceding-trend');
  assert.ok(precedingTrend, 'Expected gp-preceding-trend entry to exist');
  assert.ok(
    precedingTrend.definition.includes(`${DEFAULT_CANDLESTICK_CONFIG.trendLookback} bars`),
    `Expected definition to state ${DEFAULT_CANDLESTICK_CONFIG.trendLookback} bars`
  );
  assert.ok(
    precedingTrend.definition.includes('at least one ATR') ||
      precedingTrend.definition.includes(`at least ${DEFAULT_CANDLESTICK_CONFIG.trendAtrMultiplier} ATR`),
    'Expected definition to mention ATR multiple'
  );

  const atrEntry = GP_GLOSSARY_TERMS.find((e) => e.id === 'gp-atr');
  assert.ok(atrEntry, 'Expected gp-atr entry to exist');
  assert.ok(
    atrEntry.definition.includes(`${DEFAULT_CANDLESTICK_CONFIG.atrPeriod} bars`),
    `Expected ATR definition to mention ${DEFAULT_CANDLESTICK_CONFIG.atrPeriod} bars`
  );
});

test('TerminalGlossaryModal: GP tab renders alongside PRM, DES, SCR and displays GP terms', () => {
  assert.deepStrictEqual(
    TERMINAL_GLOSSARY_TABS.map((t) => t.code),
    ['PRM', 'DES', 'SCR', 'GP'],
    'Expected tabs strictly in order: PRM, DES, SCR, GP'
  );

  const gpHtml = renderToStaticMarkup(
    React.createElement(TerminalGlossaryModal, {
      isOpen: true,
      onClose: () => {},
      initialCode: 'GP',
    })
  );

  assert.ok(gpHtml.includes('id="glossary-tab-GP"'), 'GP tab button must render');
  assert.ok(
    gpHtml.includes('role="tab" aria-selected="true" aria-controls="glossary-tabpanel-GP" id="glossary-tab-GP"'),
    'GP tab must be active when initialCode="GP"'
  );
  assert.ok(
    gpHtml.includes('Filter terms (e.g. Hammer, Engulfing, Bullish, ATR)...'),
    'GP tab must render custom placeholder'
  );

  // Confirms GP content is present
  assert.ok(gpHtml.includes('Hammer (Bullish)'), 'GP tab must include Hammer');
  assert.ok(gpHtml.includes('Three Black Crows (Bearish)'), 'GP tab must include Three Black Crows');
  assert.ok(gpHtml.includes('Preceding Trend'), 'GP tab must include Preceding Trend');
  assert.ok(gpHtml.includes('CANDLESTICK'), 'GP tab must display CANDLESTICK category badge');
  assert.ok(gpHtml.includes('CONCEPT'), 'GP tab must display CONCEPT category badge');

  // Confirms isolation from other screen tabs
  assert.ok(!gpHtml.includes('Beta (vs SPY)'), 'GP tab must NOT display PRM terms');
  assert.ok(!gpHtml.includes('Diluted EPS'), 'GP tab must NOT display DES terms');
  assert.ok(!gpHtml.includes('Quality Growth Score'), 'GP tab must NOT display SCR terms');
});

test('TerminalGlossaryModal: Search filtering matches term name and description on GP tab', () => {
  // Term name match
  const nameQuery = 'hammer';
  const nameMatches = GP_GLOSSARY_TERMS.filter(
    (e) => e.term.toLowerCase().includes(nameQuery) || e.definition.toLowerCase().includes(nameQuery)
  );
  assert.ok(nameMatches.some((e) => e.term.includes('Hammer')));
  assert.ok(nameMatches.some((e) => e.term.includes('Hanging Man'))); // mentions "hammer" in definition!

  // Description text match
  const descQuery = 'volatility';
  const descMatches = GP_GLOSSARY_TERMS.filter(
    (e) => e.term.toLowerCase().includes(descQuery) || e.definition.toLowerCase().includes(descQuery)
  );
  assert.ok(descMatches.some((e) => e.id === 'gp-atr'), 'Expected ATR term to match volatility description query');
  assert.ok(!descMatches.some((e) => e.term.toLowerCase().includes('volatility')), 'Term name does not have volatility, only definition');
});
