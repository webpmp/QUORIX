import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseChartQuery, MAX_QUERY_LENGTH } from '../src/utils/qiQueryClassifier';
import { QiChartBlock, QiChartPayload } from '../src/components/QiChartBlock';
import { MessageView, QIMessage } from '../src/components/MessageView';
import { QI_SYSTEM_INSTRUCTION } from '../src/server/qiGrounding';

test('parseChartQuery detects chart intent and parses periods', () => {
  assert.deepEqual(parseChartQuery('can you show me a 1 month chart for AMD'), {
    isChart: true,
    period: '1M',
  });
  assert.deepEqual(parseChartQuery('show me their 3 month chart'), {
    isChart: true,
    period: '3M',
  });
  assert.deepEqual(parseChartQuery('chart NVDA for the past year'), {
    isChart: true,
    period: '1Y',
  });
  assert.equal(parseChartQuery('show me AMD year to date').isChart, false);
  assert.deepEqual(parseChartQuery('chart AMD year to date'), {
    isChart: true,
    period: '1Y',
    periodNote: 'Showing 1Y (nearest supported period for YTD)',
  });
  assert.deepEqual(parseChartQuery('What is a covered call?'), {
    isChart: false,
    period: '1M',
  });
});

test('QiChartBlock renders compact SVG chart, period buttons, OPEN IN GP, and caption', () => {
  const payload: QiChartPayload = {
    type: 'chart',
    ticker: 'AMD',
    period: '1M',
    series: [
      { time: '2026-11-10T00:00:00Z', close: 140 },
      { time: '2026-12-09T00:00:00Z', close: 152 },
    ],
    caption: 'AMD 1M: $140.00 -> $152.00 (+8.57%), High $155.00, Low $138.00',
    source: 'YAHOO',
  };

  const msg: QIMessage = {
    id: 'c1',
    role: 'qi',
    text: payload.caption,
    payload,
    dataProviders: ['YAHOO'],
    provider: 'fallback',
    createdAt: '2026-12-09T22:00:00Z',
  };

  const html = renderToStaticMarkup(
    React.createElement(MessageView, {
      answer: msg,
      onChangeChartPeriod: async () => {},
      onOpenInGp: () => {},
      onChangeFundamentalsPeriod: async () => {},
      onOpenInFnd: () => {},
    })
  );

  assert.equal(html.includes('>AMD<'), true);
  assert.equal(html.includes('<polyline'), true);
  assert.equal(html.includes('>1W<'), true);
  assert.equal(html.includes('>5D<'), false);
  for (const cmd of ['ANR', 'DES', 'FND', 'GP', 'NEWS', 'QTV']) {
    assert.equal(html.includes(`>${cmd}<`), true);
    assert.equal(html.includes(`Run ${cmd} AMD in the terminal`), true);
  }
  assert.equal(html.includes('AMD 1M: $140.00 -&gt; $152.00'), true);
  assert.equal(html.includes('Data sources:'), false); // chart block renders SourcesSection, no model icon
  assert.equal(html.includes('Model details:'), false);
});

test('QI_SYSTEM_INSTRUCTION includes terminal commands and no-access rule', () => {
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('GP <ticker>'), true);
  assert.equal(QI_SYSTEM_INSTRUCTION.includes("I don't have access"), true);
});

test('parseChartQuery handles repeated whitespace and oversized inputs safely', () => {
  assert.equal(parseChartQuery('how has NVDA performed this year').isChart, true);
  assert.equal(parseChartQuery('how has ' + '\t'.repeat(500) + 'performed').isChart, false);
  assert.equal(parseChartQuery('how has ' + ' '.repeat(500) + 'traded').isChart, false);
  assert.equal(parseChartQuery('chart NVDA ' + '\t'.repeat(MAX_QUERY_LENGTH + 50)).isChart, true);
  const oversized = 'how has NVDA performed ' + 'a'.repeat(MAX_QUERY_LENGTH);
  assert.deepEqual(parseChartQuery(oversized), { isChart: false, period: '1M' });
});
