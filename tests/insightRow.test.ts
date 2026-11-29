import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InsightRow } from '../src/components/InsightRow.tsx';
import {
  type CorrelationInsight,
  classifyCorrelationStrength,
} from '../src/utils/correlation.ts';

test('InsightRow: renders scenario (a) one insight with a warning tone, asserting two-column layout and typography', () => {
  const shortItem: CorrelationInsight = {
    id: 'short-test',
    category: 'WEAKENING_RELATIONSHIP',
    title: 'Weakening Relationship',
    summary: 'Short summary here.',
    metricLabel: 'Δ -0.16 (30D roll)',
    tone: 'warning',
  };

  const html = renderToStaticMarkup(
    React.createElement(InsightRow, { item: shortItem })
  );

  // Assert row has the responsive two-column layout classes
  assert.ok(
    html.includes('flex flex-col md:flex-row md:items-start md:justify-between gap-3 md:gap-6'),
    'Row must have flex flex-col md:flex-row md:items-start md:justify-between gap-3 md:gap-6'
  );

  // Assert left column width (60-65%): md:w-[62%] min-w-0
  assert.ok(
    html.includes('md:w-[62%] min-w-0 space-y-1.5'),
    'Left column must have md:w-[62%] min-w-0 space-y-1.5'
  );

  // Assert right column width (35-40%): md:w-[38%] with right alignment on md+
  assert.ok(
    html.includes('md:w-[38%] shrink-0 flex flex-col md:items-end text-left md:text-right'),
    'Right column must have md:w-[38%] shrink-0 flex flex-col md:items-end text-left md:text-right'
  );

  // Assert typography for conclusion (text-2xl font-bold uppercase)
  assert.ok(
    html.includes('text-2xl font-bold uppercase tracking-tight leading-none'),
    'Conclusion title must have text-2xl font-bold uppercase'
  );
  assert.ok(html.includes('Weakening Relationship'));
  assert.ok(html.includes('text-amber-400'));
  assert.ok(html.includes('Δ -0.16 (30D roll)'));
});

test('InsightRow: renders scenario (b) strength classifications and ticker interactions', () => {
  const strongPosItem: CorrelationInsight = {
    id: 'strong-pos-AAPL-MSFT',
    category: 'STRONG_RELATIONSHIP',
    title: 'Strong Relationship',
    summary: 'AAPL and MSFT exhibit a high linear correlation.',
    metricLabel: 'AAPL / MSFT: +0.78',
    metricTickers: ['AAPL', 'MSFT'],
    metricValue: '+0.78',
    correlation: 0.78,
    tone: 'positive',
  };

  const modNegItem: CorrelationInsight = {
    id: 'inverse-QQQ-TLT',
    category: 'INVERSE_RELATIONSHIP',
    title: 'Inverse Co-Movement',
    summary: 'QQQ and TLT show an inverse relationship.',
    metricLabel: 'QQQ / TLT: -0.65',
    metricTickers: ['QQQ', 'TLT'],
    metricValue: '-0.65',
    correlation: -0.65,
    tone: 'negative',
  };

  const htmlPos = renderToStaticMarkup(
    React.createElement(InsightRow, { item: strongPosItem, onPopulateTicker: () => {} })
  );
  const htmlNeg = renderToStaticMarkup(
    React.createElement(InsightRow, { item: modNegItem, onPopulateTicker: () => {} })
  );

  // Verify strong positive item conclusion
  assert.ok(htmlPos.includes('STRONG'));
  assert.ok(htmlPos.includes('POSITIVE CORRELATION'));
  assert.ok(htmlPos.includes('text-[#00ff00]'));
  assert.ok(htmlPos.includes('aria-label="Populate ticker input with AAPL"'));
  assert.ok(htmlPos.includes('aria-label="Populate ticker input with MSFT"'));
  assert.ok(htmlPos.includes('+0.78'));

  // Verify moderate negative item conclusion
  assert.ok(htmlNeg.includes('MODERATE'));
  assert.ok(htmlNeg.includes('NEGATIVE CORRELATION'));
  assert.ok(!htmlNeg.includes('CO-MOVEMENT')); // Redundant term removed
  assert.ok(htmlNeg.includes('text-[#ff4444]'));
  assert.ok(htmlNeg.includes('aria-label="Populate ticker input with QQQ"'));
  assert.ok(htmlNeg.includes('aria-label="Populate ticker input with TLT"'));
  assert.ok(htmlNeg.includes('-0.65'));
});

test('InsightRow: renders scenario (c) neutral tone item with single ticker', () => {
  const neutralItem: CorrelationInsight = {
    id: 'diversify-PG',
    category: 'POTENTIAL_DIVERSIFICATION',
    title: 'Lower Historical Co-Movement',
    summary: 'PG exhibits the lowest average historical correlation with the other securities.',
    metricLabel: 'PG avg r: -0.13',
    metricTickers: ['PG'],
    metricValue: 'avg r: -0.13',
    tone: 'neutral',
  };

  const html = renderToStaticMarkup(
    React.createElement(InsightRow, { item: neutralItem, onPopulateTicker: () => {} })
  );

  assert.ok(html.includes('md:w-[62%] min-w-0'));
  assert.ok(html.includes('md:w-[38%] shrink-0'));
  assert.ok(html.includes('text-[#3498db]'));
  assert.ok(html.includes('Lower Historical Co-Movement'));
  assert.ok(html.includes('aria-label="Populate ticker input with PG"'));
  assert.ok(html.includes('avg r: -0.13'));
});

test('classifyCorrelationStrength: satisfies all representative values and boundary conditions', () => {
  // Representative values
  assert.deepEqual(classifyCorrelationStrength(0.85), {
    primaryHeadline: 'STRONG',
    supportingLabel: 'POSITIVE CORRELATION',
    tone: 'positive',
  });
  assert.deepEqual(classifyCorrelationStrength(0.45), {
    primaryHeadline: 'MODERATE',
    supportingLabel: 'POSITIVE CORRELATION',
    tone: 'positive',
  });
  assert.deepEqual(classifyCorrelationStrength(0.15), {
    primaryHeadline: 'WEAK',
    supportingLabel: 'POSITIVE CORRELATION',
    tone: 'positive',
  });
  assert.deepEqual(classifyCorrelationStrength(-0.15), {
    primaryHeadline: 'WEAK',
    supportingLabel: 'NEGATIVE CORRELATION',
    tone: 'negative',
  });
  assert.deepEqual(classifyCorrelationStrength(-0.38), {
    primaryHeadline: 'MODERATE',
    supportingLabel: 'NEGATIVE CORRELATION',
    tone: 'negative',
  });
  assert.deepEqual(classifyCorrelationStrength(-0.85), {
    primaryHeadline: 'STRONG',
    supportingLabel: 'NEGATIVE CORRELATION',
    tone: 'negative',
  });
  assert.deepEqual(classifyCorrelationStrength(0.00), {
    primaryHeadline: 'NEGLIGIBLE',
    supportingLabel: 'NO MEANINGFUL CORRELATION',
    tone: 'neutral',
  });

  // Boundary conditions: Positive
  // Strong boundary at 0.70
  assert.equal(classifyCorrelationStrength(1.0).primaryHeadline, 'STRONG');
  assert.equal(classifyCorrelationStrength(0.70).primaryHeadline, 'STRONG');
  assert.equal(classifyCorrelationStrength(0.69999).primaryHeadline, 'MODERATE');

  // Moderate boundary at 0.30
  assert.equal(classifyCorrelationStrength(0.30).primaryHeadline, 'MODERATE');
  assert.equal(classifyCorrelationStrength(0.29999).primaryHeadline, 'WEAK');

  // Weak boundary at 0.01
  assert.equal(classifyCorrelationStrength(0.01).primaryHeadline, 'WEAK');
  assert.equal(classifyCorrelationStrength(0.01).supportingLabel, 'POSITIVE CORRELATION');
  assert.equal(classifyCorrelationStrength(0.00999).primaryHeadline, 'NEGLIGIBLE');
  assert.equal(classifyCorrelationStrength(0.00999).supportingLabel, 'NO MEANINGFUL CORRELATION');

  // Boundary conditions: Negative
  // Strong boundary at -0.70
  assert.equal(classifyCorrelationStrength(-1.0).primaryHeadline, 'STRONG');
  assert.equal(classifyCorrelationStrength(-0.70).primaryHeadline, 'STRONG');
  assert.equal(classifyCorrelationStrength(-0.69999).primaryHeadline, 'MODERATE');

  // Moderate boundary at -0.30
  assert.equal(classifyCorrelationStrength(-0.30).primaryHeadline, 'MODERATE');
  assert.equal(classifyCorrelationStrength(-0.29999).primaryHeadline, 'WEAK');

  // Weak boundary at -0.01
  assert.equal(classifyCorrelationStrength(-0.01).primaryHeadline, 'WEAK');
  assert.equal(classifyCorrelationStrength(-0.01).supportingLabel, 'NEGATIVE CORRELATION');
  assert.equal(classifyCorrelationStrength(-0.00999).primaryHeadline, 'NEGLIGIBLE');
  assert.equal(classifyCorrelationStrength(-0.00999).supportingLabel, 'NO MEANINGFUL CORRELATION');
  assert.equal(classifyCorrelationStrength(-0.00999).tone, 'neutral');

  // Edge cases: null, undefined, NaN
  assert.equal(classifyCorrelationStrength(null).primaryHeadline, 'NEGLIGIBLE');
  assert.equal(classifyCorrelationStrength(undefined).primaryHeadline, 'NEGLIGIBLE');
  assert.equal(classifyCorrelationStrength(NaN).primaryHeadline, 'NEGLIGIBLE');
});

test('InsightRow: renders all strength classification tiers with appropriate colors', () => {
  const cases: Array<{ r: number; headline: string; label: string; toneClass: string }> = [
    { r: 0.85, headline: 'STRONG', label: 'POSITIVE CORRELATION', toneClass: 'text-[#00ff00]' },
    { r: 0.45, headline: 'MODERATE', label: 'POSITIVE CORRELATION', toneClass: 'text-[#00ff00]' },
    { r: 0.15, headline: 'WEAK', label: 'POSITIVE CORRELATION', toneClass: 'text-[#00ff00]' },
    { r: -0.15, headline: 'WEAK', label: 'NEGATIVE CORRELATION', toneClass: 'text-[#ff4444]' },
    { r: -0.38, headline: 'MODERATE', label: 'NEGATIVE CORRELATION', toneClass: 'text-[#ff4444]' },
    { r: -0.85, headline: 'STRONG', label: 'NEGATIVE CORRELATION', toneClass: 'text-[#ff4444]' },
    { r: 0.00, headline: 'NEGLIGIBLE', label: 'NO MEANINGFUL CORRELATION', toneClass: 'text-zinc-400' },
  ];

  for (const c of cases) {
    const item: CorrelationInsight = {
      id: `test-${c.r}`,
      category: 'STRONG_RELATIONSHIP',
      title: 'Observation',
      summary: `Observation for correlation ${c.r}`,
      metricLabel: `r = ${c.r}`,
      metricTickers: ['A', 'B'],
      metricValue: `${c.r}`,
      correlation: c.r,
      tone: c.r > 0 ? 'positive' : c.r < 0 ? 'negative' : 'neutral',
    };

    const html = renderToStaticMarkup(React.createElement(InsightRow, { item }));
    assert.ok(html.includes(c.headline), `Expected headline ${c.headline} for r=${c.r}`);
    assert.ok(html.includes(c.label), `Expected label ${c.label} for r=${c.r}`);
    assert.ok(html.includes(c.toneClass), `Expected tone class ${c.toneClass} for r=${c.r}`);
  }
});
