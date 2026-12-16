import test from 'node:test';
import assert from 'node:assert/strict';
import { formatHeadlineTitleCase, formatQuoteWithPunctuation } from '../src/utils/headlineFormat.js';

test('formats entirely uppercase headline into proper title case', () => {
  const input =
    'TURBO ENERGY SHAREHOLDERS APPROVE ACQUISITION TO EXPAND ITS INTEGRATED SOLAR, STORAGE AND ENERGY MANAGEMENT PLATFORM.';
  const expected =
    'Turbo Energy Shareholders Approve Acquisition to Expand Its Integrated Solar, Storage and Energy Management Platform.';

  assert.equal(formatHeadlineTitleCase(input), expected);
  assert.equal(formatQuoteWithPunctuation(input), expected);
});

test('keeps already correctly capitalized headlines intact', () => {
  const mixed = 'Apple Unveils New iPhone Lineup Ahead of Q4 Holiday Season';
  assert.equal(formatHeadlineTitleCase(mixed), mixed);
  assert.equal(formatQuoteWithPunctuation(mixed), `${mixed}.`);

  const sentence = 'Fed signals steady rates as inflation cools in November.';
  assert.equal(formatHeadlineTitleCase(sentence), sentence);
  assert.equal(formatQuoteWithPunctuation(sentence), sentence);
});

test('preserves meaningful acronyms and ticker/unit tokens in uppercase headlines', () => {
  const input = 'US SEC APPROVES NEW AI AND EV ETF FOR NASDAQ LISTING AFTER Q4 $500M RAISE';
  const expected = 'US SEC Approves New AI and EV ETF for NASDAQ Listing After Q4 $500M Raise';
  assert.equal(formatHeadlineTitleCase(input), expected);

  const dotted = 'U.S. LNG EXPORTS TO EU HIT RECORD HIGH';
  assert.equal(formatHeadlineTitleCase(dotted), 'U.S. LNG Exports to EU Hit Record High');
});

test('handles punctuation, hyphens, slashes, possessives, and colons', () => {
  const input = '"ENERGY UPDATE: FIRST-EVER AI-POWERED OIL/GAS PLATFORM BOOSTS COMPANY\'S MARGIN!"';
  const expected = 'Energy Update: First-Ever AI-Powered Oil/Gas Platform Boosts Company\'s Margin!';
  assert.equal(formatQuoteWithPunctuation(input), expected);
});

test('handles minor connecting words in title case', () => {
  const input = 'THE FUTURE OF SOLAR IN THE US: A GUIDE TO GROWTH AND SCALE BY 2030';
  const expected = 'The Future of Solar in the US: A Guide to Growth and Scale by 2030';
  assert.equal(formatHeadlineTitleCase(input), expected);

  const minorAtEnd = 'WHAT INVESTORS ARE LOOKING FOR';
  assert.equal(formatHeadlineTitleCase(minorAtEnd), 'What Investors Are Looking For');
});
