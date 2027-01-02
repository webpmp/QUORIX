import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import InstitutionalActivityScreen from '../src/components/InstitutionalActivityScreen';
import { INITIAL_STOCKS } from '../src/data';

const instSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/InstitutionalActivityScreen.tsx'),
  'utf8'
);

test('INST ticker header renders immediately before Institutional Holders data resolves', () => {
  const html = renderToStaticMarkup(
    React.createElement(InstitutionalActivityScreen, {
      selectedTicker: 'AAPL',
      stocks: INITIAL_STOCKS,
    })
  );

  // Immediately displays ticker and existing company name from stocks
  assert.ok(html.includes('>AAPL<'), 'Expected active ticker AAPL to render immediately');
  assert.ok(!html.includes('Open AAPL chart'), 'Expected non-clickable SecurityHeader ticker for AAPL');
  assert.ok(html.includes('Apple Inc.'), 'Expected company name from existing stocks metadata');
});

test('INST ticker header renders unknown ticker immediately without fabricating company name or CUSIP', () => {
  const html = renderToStaticMarkup(
    React.createElement(InstitutionalActivityScreen, {
      selectedTicker: 'ANT',
      stocks: INITIAL_STOCKS,
    })
  );

  assert.ok(html.includes('>ANT<'), 'Expected active ticker ANT to render immediately');
  assert.ok(!html.includes('Open ANT chart'), 'Expected non-clickable SecurityHeader ticker for ANT');
  assert.ok(!html.includes('CUSIP:'), 'Must not fabricate CUSIP before holdings data resolves');
  assert.ok(!html.includes('Apple Inc.'), 'Must not show stale AAPL company name for ANT');
});

test('Changing selectedTicker updates the INST header immediately', () => {
  const htmlNvda = renderToStaticMarkup(
    React.createElement(InstitutionalActivityScreen, {
      selectedTicker: 'NVDA',
      stocks: INITIAL_STOCKS,
    })
  );

  assert.ok(htmlNvda.includes('>NVDA<'), 'Expected header to update to NVDA');
  assert.ok(!htmlNvda.includes('>AAPL<'), 'Expected previous AAPL ticker to be replaced');
});

test('INST header rendering is decoupled from holdingsLoading and holdingsError and preserves 13F PERIOD selector', () => {
  assert.ok(
    instSrc.includes('const shouldShowTickerHeader = Boolean(activeHeaderTicker);'),
    'Header visibility must be driven by activeHeaderTicker independently of holdings loading'
  );
  assert.ok(
    instSrc.includes('matchesResolvedTicker'),
    'Header metadata enrichment must guard against stale holdingsResolved from a previous ticker'
  );
  assert.ok(
    instSrc.includes('id="inst-period-select"') && instSrc.includes('13F PERIOD'),
    '13F PERIOD selector must remain present and unchanged'
  );
  // Header section must not be gated by holdingsLoading or holdingsError
  const headerStart = instSrc.indexOf('2. COMPANY/SECURITY & REPORTING CONTROLS');
  const headerEnd = instSrc.indexOf('id="inst-period-select"', headerStart);
  const headerBlock = instSrc.slice(headerStart, headerEnd);
  assert.ok(!headerBlock.includes('holdingsLoading'), 'Header must not be hidden by holdingsLoading');
  assert.ok(!headerBlock.includes('holdingsError'), 'Header must not be hidden by holdingsError');
});
