import test from 'node:test';
import assert from 'node:assert';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GP_GLOSSARY_TERMS } from '../src/utils/patternGlossary';
import { DEFAULT_CANDLESTICK_CONFIG } from '../src/utils/patternDetection';
import { DEFAULT_STRUCTURAL_CONFIG } from '../src/utils/structuralPatterns';
import {
  TerminalGlossaryModal,
  TERMINAL_GLOSSARY_TABS,
} from '../src/components/PortfolioGlossaryModal';

test('GP Glossary: every drawable candlestick and structural pattern has exactly one glossary entry', () => {
  // Drawable candlestick pattern keys (Doji excluded while showDoji defaults to false).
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

  const DRAWABLE_STRUCTURAL_PATTERN_KEYS = [
    'double_top',
    'double_bottom',
    'triple_top',
    'triple_bottom',
    'head_and_shoulders',
    'inverse_head_and_shoulders',
    'rectangle',
  ];

  for (const key of DRAWABLE_CANDLESTICK_PATTERN_KEYS) {
    const matchingEntries = GP_GLOSSARY_TERMS.filter((entry) => entry.patternKey === key);
    assert.strictEqual(
      matchingEntries.length,
      1,
      `Expected exactly 1 glossary entry for drawable candlestick key '${key}', found ${matchingEntries.length}`
    );
    assert.strictEqual(
      matchingEntries[0].category,
      'CANDLESTICK',
      `Expected category 'CANDLESTICK' for pattern key '${key}'`
    );
  }

  for (const key of DRAWABLE_STRUCTURAL_PATTERN_KEYS) {
    const matchingEntries = GP_GLOSSARY_TERMS.filter((entry) => entry.patternKey === key);
    assert.strictEqual(
      matchingEntries.length,
      1,
      `Expected exactly 1 glossary entry for drawable structural key '${key}', found ${matchingEntries.length}`
    );
    assert.strictEqual(
      matchingEntries[0].category,
      'STRUCTURAL',
      `Expected category 'STRUCTURAL' for pattern key '${key}'`
    );
  }

  // Confirm Doji has no glossary entry while showDoji defaults to false
  assert.strictEqual(DEFAULT_CANDLESTICK_CONFIG.showDoji, false);
  const dojiEntry = GP_GLOSSARY_TERMS.find((entry) => entry.patternKey === 'doji');
  assert.strictEqual(dojiEntry, undefined, 'Doji should not have an entry while showDoji defaults false');
});

test('GP Glossary: all term ids and terms are unique and cover structural concepts', () => {
  const ids = new Set<string>();
  const terms = new Set<string>();

  for (const entry of GP_GLOSSARY_TERMS) {
    assert.ok(!ids.has(entry.id), `Duplicate glossary entry id: ${entry.id}`);
    assert.ok(!terms.has(entry.term), `Duplicate glossary entry term: ${entry.term}`);
    ids.add(entry.id);
    terms.add(entry.term);
  }

  assert.strictEqual(GP_GLOSSARY_TERMS.length, 45, 'Expected 45 GP glossary entries (10 candlestick + 22 structural + 13 concept)');
  const candlestickCount = GP_GLOSSARY_TERMS.filter((e) => e.category === 'CANDLESTICK').length;
  const structuralCount = GP_GLOSSARY_TERMS.filter((e) => e.category === 'STRUCTURAL').length;
  const conceptCount = GP_GLOSSARY_TERMS.filter((e) => e.category === 'CONCEPT').length;
  assert.strictEqual(candlestickCount, 10, 'Expected 10 CANDLESTICK entries');
  assert.strictEqual(structuralCount, 22, 'Expected 22 STRUCTURAL entries');
  assert.strictEqual(conceptCount, 13, 'Expected 13 CONCEPT entries');

  for (const requiredId of ['gp-pivot', 'gp-neckline', 'gp-forming-vs-confirmed', 'gp-breakout']) {
    assert.ok(ids.has(requiredId), `Missing required structural concept entry: ${requiredId}`);
  }
});

test('GP Glossary: dynamic config numbers match DEFAULT_CANDLESTICK_CONFIG and DEFAULT_STRUCTURAL_CONFIG', () => {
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

  const pivotEntry = GP_GLOSSARY_TERMS.find((e) => e.id === 'gp-pivot');
  assert.ok(pivotEntry, 'Expected gp-pivot entry to exist');
  assert.ok(pivotEntry.definition.includes(`${DEFAULT_STRUCTURAL_CONFIG.pivotStrength} closed bars`));
  assert.ok(pivotEntry.definition.includes(`${DEFAULT_STRUCTURAL_CONFIG.minSwingAtr} ATR`));

  const doubleTopEntry = GP_GLOSSARY_TERMS.find((e) => e.id === 'gp-double-top');
  assert.ok(doubleTopEntry);
  assert.ok(doubleTopEntry.definition.includes(`${DEFAULT_STRUCTURAL_CONFIG.levelToleranceAtr} ATR`));
  assert.ok(doubleTopEntry.definition.includes(`${DEFAULT_STRUCTURAL_CONFIG.minBarsBetween} bars`));
  assert.ok(doubleTopEntry.definition.includes(`${DEFAULT_STRUCTURAL_CONFIG.minDepthAtr} ATR`));

  const hsEntry = GP_GLOSSARY_TERMS.find((e) => e.id === 'gp-head-and-shoulders');
  assert.ok(hsEntry);
  assert.ok(hsEntry.definition.includes(`${DEFAULT_STRUCTURAL_CONFIG.headMinExcessAtr} ATR`));
  assert.ok(hsEntry.definition.includes(`${Math.round(DEFAULT_STRUCTURAL_CONFIG.shoulderMaxDiffFraction * 100)}%`));

  const rectEntry = GP_GLOSSARY_TERMS.find((e) => e.id === 'gp-rectangle');
  assert.ok(rectEntry);
  assert.ok(rectEntry.definition.includes(`${DEFAULT_STRUCTURAL_CONFIG.minRectangleBars} bars`));
  assert.ok(rectEntry.definition.includes(`${DEFAULT_STRUCTURAL_CONFIG.minRectangleHeightAtr} ATR`));

  const markersEntry = GP_GLOSSARY_TERMS.find((e) => e.id === 'gp-pattern-markers');
  assert.ok(markersEntry);
  assert.ok(
    markersEntry.definition.includes('Candlestick patterns appear on views with wider candles'),
    'GP glossary must document candlestick bar-spacing density rule'
  );
});

test('TerminalGlossaryModal: GP tab renders alongside PRM, DES, SCR and displays candlestick + structural terms', () => {
  const tabCodes = TERMINAL_GLOSSARY_TABS.map((t) => t.code);
  for (const code of ['PRM', 'DES', 'SCR', 'GP'] as const) {
    assert.ok(tabCodes.includes(code), `Expected ${code} tab to be present`);
  }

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

  // Confirms GP candlestick, structural, and concept content is present
  assert.ok(gpHtml.includes('Hammer (Bullish)'), 'GP tab must include Hammer');
  assert.ok(gpHtml.includes('Three Black Crows (Bearish)'), 'GP tab must include Three Black Crows');
  assert.ok(gpHtml.includes('Double Top (Bearish)'), 'GP tab must include Double Top');
  assert.ok(gpHtml.includes('Head and Shoulders (Bearish)'), 'GP tab must include Head and Shoulders');
  assert.ok(gpHtml.includes('Rectangle (Neutral / Breakout)'), 'GP tab must include Rectangle');
  assert.ok(gpHtml.includes('Pivot (Swing High/Low)'), 'GP tab must include Pivot concept');
  assert.ok(gpHtml.includes('Forming vs Confirmed'), 'GP tab must include Forming vs Confirmed concept');
  assert.ok(gpHtml.includes('CANDLESTICK'), 'GP tab must display CANDLESTICK category badge');
  assert.ok(gpHtml.includes('STRUCTURAL'), 'GP tab must display STRUCTURAL category badge');
  assert.ok(gpHtml.includes('CONCEPT'), 'GP tab must display CONCEPT category badge');

  // Confirms isolation from other screen tabs
  assert.ok(!gpHtml.includes('Beta (vs SPY)'), 'GP tab must NOT display PRM terms');
  assert.ok(!gpHtml.includes('Diluted EPS'), 'GP tab must NOT display DES terms');
  assert.ok(!gpHtml.includes('Quality Growth Score'), 'GP tab must NOT display SCR terms');
});

test('TerminalGlossaryModal: Search filtering matches term name and description on GP tab', () => {
  const matchingTerms = GP_GLOSSARY_TERMS.filter(
    (e) =>
      e.term.toLowerCase().includes('neckline') || e.definition.toLowerCase().includes('neckline')
  );
  assert.ok(matchingTerms.length >= 6, 'Neckline query should match structural patterns and Neckline concept');

  const closedBarsMatches = GP_GLOSSARY_TERMS.filter(
    (e) =>
      e.term.toLowerCase().includes('closed bars') || e.definition.toLowerCase().includes('closed bars')
  );
  assert.ok(closedBarsMatches.some((e) => e.id === 'gp-closed-bars-only'), 'Should match Closed Bars Only');
});
