import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import StudiesModal from '../src/components/StudiesModal';
import type { DetectedPattern } from '../src/utils/patternDetection';
import { DEFAULT_STRUCTURAL_CONFIG } from '../src/utils/structuralPatterns';
import {
  DEFAULT_PATTERN_SETTINGS,
  filterPatternsBySettings,
  getStructuralConfigForSensitivity,
  loadPatternSettings,
  PATTERN_SENSITIVITY_CONFIG,
  PATTERN_SETTINGS_STORAGE_KEY,
  sanitizePatternSettings,
  savePatternSettings,
} from '../src/utils/patternSettings';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('loadPatternSettings & savePatternSettings validate and fall back to defaults', () => {
  const store = makeMemoryStorage();

  // Missing key -> defaults
  assert.deepEqual(loadPatternSettings(store), DEFAULT_PATTERN_SETTINGS);

  // Corrupt JSON -> defaults
  store.setItem(PATTERN_SETTINGS_STORAGE_KEY, '{bad json');
  assert.deepEqual(loadPatternSettings(store), DEFAULT_PATTERN_SETTINGS);

  // Invalid fields -> sanitized to defaults
  assert.deepEqual(
    sanitizePatternSettings({ families: { candles: 'yes' }, statusFilter: 'BOGUS', sensitivity: 'EXTREME' }),
    DEFAULT_PATTERN_SETTINGS
  );

  // Valid round-trip
  const custom = {
    families: { candles: false, structure: true, trendlines: false },
    statusFilter: 'CONFIRMED' as const,
    sensitivity: 'HIGH' as const,
  };
  savePatternSettings(custom, store);
  assert.deepEqual(loadPatternSettings(store), custom);
});

test('MED sensitivity reproduces DEFAULT_STRUCTURAL_CONFIG exactly', () => {
  const med = getStructuralConfigForSensitivity('MED');
  assert.equal(med.minSwingAtr, DEFAULT_STRUCTURAL_CONFIG.minSwingAtr);
  assert.equal(med.levelToleranceAtr, DEFAULT_STRUCTURAL_CONFIG.levelToleranceAtr);
  assert.equal(PATTERN_SENSITIVITY_CONFIG.MED.minDisplayConfidence, 0.5);
});

test('filterPatternsBySettings filters families, status, and confidence across all combinations', () => {
  const patterns: DetectedPattern[] = [
    {
      id: 'candle-1',
      key: 'hammer',
      name: 'Hammer',
      family: 'candlestick',
      sentiment: 'bullish',
      startIndex: 10,
      endIndex: 10,
      confirmedAtIndex: 10,
      confidence: 0.65,
      supportedChartTypes: ['candle'],
    },
    {
      id: 'struct-forming',
      key: 'double_top',
      name: 'Double Top',
      family: 'structural',
      sentiment: 'bearish',
      startIndex: 12,
      endIndex: 20,
      confirmedAtIndex: 22,
      confidence: 0.7,
      supportedChartTypes: ['candle'],
      status: 'forming',
    },
    {
      id: 'trend-confirmed',
      key: 'ascending_triangle',
      name: 'Ascending Triangle',
      family: 'structural',
      sentiment: 'bullish',
      startIndex: 25,
      endIndex: 40,
      confirmedAtIndex: 40,
      confidence: 0.85,
      supportedChartTypes: ['candle'],
      status: 'confirmed',
    },
  ];

  // Default (ALL, MED, all families on) -> all 3
  assert.equal(filterPatternsBySettings(patterns, DEFAULT_PATTERN_SETTINGS).length, 3);

  // CONFIRMED only -> excludes struct-forming
  const confirmedOnly = filterPatternsBySettings(patterns, {
    ...DEFAULT_PATTERN_SETTINGS,
    statusFilter: 'CONFIRMED',
  });
  assert.deepEqual(confirmedOnly.map((p) => p.id), ['candle-1', 'trend-confirmed']);

  // LOW sensitivity (minDisplayConfidence = 0.80) -> only trend-confirmed (0.85)
  const lowSens = filterPatternsBySettings(patterns, {
    ...DEFAULT_PATTERN_SETTINGS,
    sensitivity: 'LOW',
  });
  assert.deepEqual(lowSens.map((p) => p.id), ['trend-confirmed']);

  // Family toggles
  const noTrendlines = filterPatternsBySettings(patterns, {
    ...DEFAULT_PATTERN_SETTINGS,
    families: { candles: true, structure: true, trendlines: false },
  });
  assert.deepEqual(noTrendlines.map((p) => p.id), ['candle-1', 'struct-forming']);

  const onlyCandles = filterPatternsBySettings(patterns, {
    ...DEFAULT_PATTERN_SETTINGS,
    families: { candles: true, structure: false, trendlines: false },
  });
  assert.deepEqual(onlyCandles.map((p) => p.id), ['candle-1']);
});

test('StudiesModal renders pattern settings only when PATTERNS is active, with accessible groups and no nested buttons', () => {
  const inactiveHtml = renderToStaticMarkup(
    React.createElement(StudiesModal, {
      isOpen: true,
      onClose: () => {},
      activeStudies: [],
      onToggleStudy: () => {},
      onResetDefaults: () => {},
      onClearAll: () => {},
      patternSettings: DEFAULT_PATTERN_SETTINGS,
      onPatternSettingsChange: () => {},
    })
  );
  assert.ok(!inactiveHtml.includes('data-testid="pattern-settings-subrow"'));
  assert.ok(!inactiveHtml.includes('data-testid="patterns-active-card"'));

  const activeHtml = renderToStaticMarkup(
    React.createElement(StudiesModal, {
      isOpen: true,
      onClose: () => {},
      activeStudies: ['patterns'],
      onToggleStudy: () => {},
      onResetDefaults: () => {},
      onClearAll: () => {},
      patternSettings: DEFAULT_PATTERN_SETTINGS,
      onPatternSettingsChange: () => {},
    })
  );
  assert.ok(activeHtml.includes('data-testid="patterns-active-card"'));
  assert.ok(activeHtml.includes('data-testid="pattern-settings-subrow"'));
  assert.ok(activeHtml.includes('>SHOW<'));
  assert.ok(activeHtml.includes('>STATUS<'));
  assert.ok(activeHtml.includes('>SENSITIVITY<'));

  // Exactly one checked radio per radiogroup (2 radiogroups -> 2 aria-checked="true")
  const checkedRadios = activeHtml.match(/role="radio"[^>]*aria-checked="true"/g) ?? [];
  assert.equal(checkedRadios.length, 2);

  // No nested <button> inside <button>
  assert.ok(!/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/s.test(activeHtml));
});

test('quorix_pattern_settings_v1 back-compat: old saved object without new keys loads defaults and filters new patterns', () => {
  const oldSaved = sanitizePatternSettings({
    families: { candles: false, structure: true },
    statusFilter: 'CONFIRMED',
  });
  assert.equal(oldSaved.families.candles, false);
  assert.equal(oldSaved.families.structure, true);
  assert.equal(oldSaved.families.trendlines, true);
  assert.equal(oldSaved.statusFilter, 'CONFIRMED');
  assert.equal(oldSaved.sensitivity, 'MED');

  const newPatterns = [
    { id: '1', key: 'two_b_top', name: '2B TOP', family: 'structural' as const, sentiment: 'bearish' as const, startIndex: 1, endIndex: 5, confirmedAtIndex: 5, confidence: 0.75, supportedChartTypes: ['candle' as const], status: 'confirmed' as const },
    { id: '2', key: 'bull_trap', name: 'BULL TRAP', family: 'structural' as const, sentiment: 'bearish' as const, startIndex: 1, endIndex: 5, confirmedAtIndex: 5, confidence: 0.65, supportedChartTypes: ['candle' as const], status: 'forming' as const },
    { id: '3', key: 'island_reversal_top', name: 'ISLAND REVERSAL TOP', family: 'structural' as const, sentiment: 'bearish' as const, startIndex: 1, endIndex: 5, confirmedAtIndex: 5, confidence: 0.85, supportedChartTypes: ['candle' as const], status: 'confirmed' as const },
  ];

  // Respects STRUCTURE toggle and CONFIRMED filter
  assert.equal(filterPatternsBySettings(newPatterns, oldSaved).length, 2);
  assert.equal(
    filterPatternsBySettings(newPatterns, { ...oldSaved, families: { ...oldSaved.families, structure: false } }).length,
    0
  );
  // Respects LOW sensitivity confidence cutoff (0.80)
  assert.equal(
    filterPatternsBySettings(newPatterns, { ...oldSaved, statusFilter: 'ALL', sensitivity: 'LOW' }).length,
    1
  );
});
