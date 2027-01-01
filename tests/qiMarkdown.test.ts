import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QiMarkdown, isNumericCell } from '../src/components/QiMarkdown';
import { MessageView, SourcesSection, QIMessage } from '../src/components/MessageView';

test('isNumericCell detects numeric formats', () => {
  assert.equal(isNumericCell('$123.45'), true);
  assert.equal(isNumericCell('-4.2%'), true);
  assert.equal(isNumericCell('(1,234)'), true);
  assert.equal(isNumericCell('28.4x'), true);
  assert.equal(isNumericCell('Apple Inc.'), false);
});

test('QiMarkdown renders headings, bold, italic, lists, blockquote, rule, code, and tables', () => {
  const md = [
    '# Valuation Summary',
    'Line one\nLine two with **bold** and *italic* and `inline()`.',
    '',
    '- Top bullet',
    '  - Nested bullet',
    '1. First item',
    '',
    '> Key risk note',
    '',
    '---',
    '',
    '```ts',
    'const x = 1;',
    '```',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    '| P/E | 28.4x |',
    '| Margin | 25.3% |',
  ].join('\n');

  const html = renderToStaticMarkup(React.createElement(QiMarkdown, { text: md }));

  assert.equal(html.includes('Valuation Summary'), true);
  assert.equal(html.includes('<br/>'), true);
  assert.equal(html.includes('<strong'), true);
  assert.equal(html.includes('<em'), true);
  assert.equal(html.includes('<code'), true);
  assert.equal(html.includes('<blockquote'), true);
  assert.equal(html.includes('<hr'), true);
  assert.equal(html.includes('<pre'), true);
  assert.equal(html.includes('<table'), true);
  assert.equal(html.includes('text-right tabular-nums'), true);
});

test('QiMarkdown escapes raw HTML and rejects unsafe link schemes', () => {
  const md = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '[bad](javascript:alert(1))',
    '[bad2](data:text/html,hi)',
    '[good](https://example.com/a)',
  ].join('\n');

  const html = renderToStaticMarkup(React.createElement(QiMarkdown, { text: md }));

  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('javascript:alert(1)'), true); // rendered as plain text, not href
  assert.equal(html.includes('href="javascript:'), false);
  assert.equal(html.includes('href="data:'), false);
  assert.equal(html.includes('href="https://example.com/a"'), true);
  assert.equal(html.includes('rel="noopener noreferrer"'), true);

  const nestedHtml = renderToStaticMarkup(
    React.createElement(QiMarkdown, {
      text: '[[1]fred.stlouisfed.orgfred.stlouisfed.org](https://fred.stlouisfed.org/)',
    })
  );
  assert.equal(nestedHtml.includes('[[1]'), false);
  assert.equal(nestedHtml.includes('href="https://fred.stlouisfed.org/"'), true);

  const latexHtml = renderToStaticMarkup(
    React.createElement(QiMarkdown, {
      text: 'Yield is $5.01\\%$ and formula $$x + y = z$$.',
    })
  );
  assert.equal(latexHtml.includes('$'), false);
  assert.equal(latexHtml.includes('5.01\\%'), true);
});

test('QiMarkdown handles partial and malformed markdown without throwing', () => {
  const samples = [
    '```js\nconst unclosed = true;',
    '| Col1 | Col2 |\n| --- |',
    '- ',
    '|',
    '**unterminated bold',
  ];

  for (const sample of samples) {
    const html = renderToStaticMarkup(React.createElement(QiMarkdown, { text: sample }));
    assert.equal(typeof html, 'string');
  }
});

test('QiMarkdown renders matching [n] citations as buttons and non-matching as plain text', () => {
  const html = renderToStaticMarkup(
    React.createElement(QiMarkdown, {
      text: 'Revenue grew [1] while guidance held [9].',
      sourceCount: 2,
    })
  );
  assert.equal(html.includes('<button'), true);
  assert.equal(html.includes('Jump to source [1]'), true);
  assert.equal(html.includes('Jump to source [9]'), false);
});

test('QiMarkdown renders standalone bold subheaders as amber uppercase h3 while keeping inline bold unchanged', () => {
  const md = [
    '**Free Cash Flow Trend**',
    '',
    '- **Gross margin** dipped slightly.',
    '',
    '**Margin Trend**',
    '',
    'Operating leverage improved with **strong growth** in cloud.',
  ].join('\n');

  const html = renderToStaticMarkup(React.createElement(QiMarkdown, { text: md }));

  assert.equal(
    html.includes(
      '<h3 class="mt-5 first:mt-0 mb-2 text-sm font-bold uppercase tracking-wider text-[#ff9900]">Free Cash Flow Trend</h3>'
    ),
    true
  );
  assert.equal(
    html.includes(
      '<h3 class="mt-5 first:mt-0 mb-2 text-sm font-bold uppercase tracking-wider text-[#ff9900]">Margin Trend</h3>'
    ),
    true
  );
  assert.equal(html.includes('<strong class="text-white font-bold">Gross margin</strong>'), true);
  assert.equal(html.includes('<strong class="text-white font-bold">strong growth</strong>'), true);
});

test('QiMarkdown strips stray standalone hyphen paragraphs', () => {
  const html = renderToStaticMarkup(
    React.createElement(QiMarkdown, { text: 'Summary line.\n\n-\n\nNext line.' })
  );
  assert.equal(html.includes('>-<'), false);
  assert.equal(html.includes('Summary line.'), true);
  assert.equal(html.includes('Next line.'), true);
});

test('QiMarkdown unescapes backslash-escaped markdown punctuation without triggering emphasis', () => {
  const html = renderToStaticMarkup(
    React.createElement(QiMarkdown, { text: '\\*Market cap as of 2026-12-31.' })
  );
  assert.equal(html.includes('*Market cap as of 2026-12-31.'), true);
  assert.equal(html.includes('\\*'), false);
  assert.equal(html.includes('<em'), false);
});

test('SourcesSection numbers rows [1]..[N] when expanded', () => {
  const html = renderToStaticMarkup(
    React.createElement(SourcesSection, {
      expanded: true,
      links: [
        { title: 'Reuters', url: 'https://reuters.com/1' },
        { title: 'Bloomberg', url: 'https://bloomberg.com/2' },
      ],
    })
  );
  assert.equal(html.includes('[1]'), true);
  assert.equal(html.includes('[2]'), true);
});

test('MessageView preserves whitespace-pre-wrap for format="plain"', () => {
  const plainMsg: QIMessage = {
    id: 'p1',
    role: 'qi',
    format: 'plain',
    text: 'LIVE MARKET NEWS DISPATCH\n=========================',
    createdAt: '2026-12-08T18:29:00.000Z',
  };
  const html = renderToStaticMarkup(React.createElement(MessageView, { answer: plainMsg }));
  assert.equal(html.includes('whitespace-pre-wrap'), true);
});
