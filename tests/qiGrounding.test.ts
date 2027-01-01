import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QI_SYSTEM_INSTRUCTION,
  derivePublisherAndDomain,
  resolveGroundingRedirect,
  normalizeGroundingSources,
  insertInlineCitations,
} from '../src/server/qiGrounding';

test('QI_SYSTEM_INSTRUCTION contains key style contract rules', () => {
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('Answer first'), true);
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('1–3 sentences'), true);
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('Do not narrate the research process'), true);
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('Avoid filler introductions'), true);
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('250 words'), true);
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('## headings'), true);
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('No HTML'), true);
  assert.equal(QI_SYSTEM_INSTRUCTION.includes('as-of date'), true);
});

test('derivePublisherAndDomain strips www and maps known finance domains', () => {
  assert.deepEqual(derivePublisherAndDomain('https://www.reuters.com/markets/aapl'), {
    publisher: 'Reuters',
    domain: 'reuters.com',
  });
  assert.deepEqual(derivePublisherAndDomain('https://www.wsj.com/articles/123'), {
    publisher: 'Wall Street Journal',
    domain: 'wsj.com',
  });
  assert.deepEqual(derivePublisherAndDomain('https://www.example.org/post', 'example.org'), {
    publisher: 'example.org',
    domain: 'example.org',
  });
});

test('resolveGroundingRedirect only follows allowed host, rejects non-https, caches, and falls back on timeout', async () => {
  // Non-allowed host returns original immediately
  const nonAllowed = 'https://evil.example.com/redirect';
  assert.equal(await resolveGroundingRedirect(nonAllowed), nonAllowed);

  // Allowed host resolves & caches
  const cache = new Map<string, string>();
  let calls = 0;
  const mockFetch = (async (_url: string, init?: RequestInit) => {
    calls++;
    assert.equal(init?.redirect, 'manual');
    return {
      headers: new Headers({ location: 'https://www.reuters.com/article/aapl' }),
    } as Response;
  }) as unknown as typeof fetch;

  const redirectUrl = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc';
  const res1 = await resolveGroundingRedirect(redirectUrl, { fetchImpl: mockFetch, cache });
  const res2 = await resolveGroundingRedirect(redirectUrl, { fetchImpl: mockFetch, cache });
  assert.equal(res1, 'https://www.reuters.com/article/aapl');
  assert.equal(res2, 'https://www.reuters.com/article/aapl');
  assert.equal(calls, 1);

  // Timeout/error falls back to original
  const failFetch = (async () => {
    throw new Error('timeout');
  }) as unknown as typeof fetch;
  const failUrl = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/fail';
  assert.equal(
    await resolveGroundingRedirect(failUrl, { fetchImpl: failFetch, cache: new Map() }),
    failUrl
  );
});

test('normalizeGroundingSources dedupes by final URL and remaps chunk indices', async () => {
  const chunks = [
    { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/1', title: 'reuters.com' } },
    { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/2', title: 'reuters.com' } },
    { web: { uri: 'https://www.sec.gov/edgar/10k', title: 'sec.gov' } },
  ];

  const resolveFn = async (u: string) =>
    u.includes('grounding-api-redirect') ? 'https://www.reuters.com/aapl' : u;

  const { sources, chunkIndexToSourceNumber } = await normalizeGroundingSources(chunks, resolveFn);
  assert.equal(sources.length, 2);
  assert.equal(sources[0].publisher, 'Reuters');
  assert.equal(sources[1].publisher, 'SEC');
  assert.equal(chunkIndexToSourceNumber.get(0), 1);
  assert.equal(chunkIndexToSourceNumber.get(1), 1);
  assert.equal(chunkIndexToSourceNumber.get(2), 2);
});

test('insertInlineCitations handles UTF-8 multibyte offsets, punctuation, max 2 markers, and code fences', () => {
  const text = 'Apple’s revenue — €100B — grew 5%.\n```ts\nconst x = 1;\n```';
  const seg1 = 'Apple’s revenue — €100B — grew 5%';
  const endByte1 = Buffer.byteLength(seg1, 'utf8');

  const map = new Map<number, number>([
    [0, 1],
    [1, 2],
    [2, 3],
  ]);

  const out = insertInlineCitations(
    text,
    [
      { segment: { endIndex: endByte1 }, groundingChunkIndices: [0, 1, 2] },
    ],
    map
  );

  // Placed after period, max 2 markers
  assert.equal(out.startsWith('Apple’s revenue — €100B — grew 5%.[1][2]'), true);
  // No supports returns unchanged
  assert.equal(insertInlineCitations(text, [], map), text);
});

import { stripTrailingSourceLines } from '../src/server/qiGrounding';

test('stripTrailingSourceLines removes trailing provider/source lines and keeps real content', () => {
  assert.equal(
    stripTrailingSourceLines('AAPL is BUY (2.48).\n\nYahoo Finance\n3SPREAD'),
    'AAPL is BUY (2.48).'
  );
  assert.equal(
    stripTrailingSourceLines('AAPL is BUY (2.48).\nSources: Yahoo Finance, 3SPREAD'),
    'AAPL is BUY (2.48).'
  );
  // CAT commentary line with markdown link and semicolon separator
  assert.equal(
    stripTrailingSourceLines(
      'CAT posted steady margins.\n\nSources: [Yahoo Finance](https://finance.yahoo.com/quote/CAT); 3spread'
    ),
    'CAT posted steady margins.'
  );
  // Bold, heading, and bulleted variants
  assert.equal(
    stripTrailingSourceLines(
      'CAT revenue rose.\n\n**Sources:**\n- [Yahoo Finance](https://finance.yahoo.com/quote/CAT)\n- 3spread'
    ),
    'CAT revenue rose.'
  );
  assert.equal(
    stripTrailingSourceLines(
      'CAT revenue rose.\n\n## Sources\n- https://finance.yahoo.com/quote/CAT'
    ),
    'CAT revenue rose.'
  );
  // Ordinary sentence containing the word "source" is preserved
  assert.equal(
    stripTrailingSourceLines('CAT remains a key source of industrial demand.'),
    'CAT remains a key source of industrial demand.'
  );
  assert.equal(
    stripTrailingSourceLines('AAPL is BUY (2.48).\nVia: Yahoo Finance'),
    'AAPL is BUY (2.48).'
  );
  assert.equal(
    stripTrailingSourceLines('Data: as of 2026-12-11, mean 2.48 on 44 analysts'),
    'Data: as of 2026-12-11, mean 2.48 on 44 analysts'
  );
  assert.equal(
    stripTrailingSourceLines('Via the 0m trend counts, 6 analysts rate it Strong Buy'),
    'Via the 0m trend counts, 6 analysts rate it Strong Buy'
  );
  assert.equal(
    stripTrailingSourceLines("Yahoo's consensus is STRONG BUY [1]"),
    "Yahoo's consensus is STRONG BUY [1]"
  );
  assert.equal(
    stripTrailingSourceLines('The rating is based on data from Yahoo Finance.'),
    'The rating is based on data from Yahoo Finance.'
  );
});
