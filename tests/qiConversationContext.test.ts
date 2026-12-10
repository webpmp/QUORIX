import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQiHistory,
  updateActiveTickers,
  resolveQueryTickers,
} from '../src/utils/qiConversationContext';

test('buildQiHistory caps at 6 messages, trims assistant text, and enforces 3000-char total cap', () => {
  const longMsgs = Array.from({ length: 15 }, (_, i) => ({
    sender: (i % 2 === 0 ? 'user' : 'terminal') as 'user' | 'terminal',
    text: i % 2 === 1 ? 'x'.repeat(1500) : `User question ${i}`,
  }));

  const hist = buildQiHistory(longMsgs);
  assert.equal(hist.length <= 6, true);
  const totalChars = hist.reduce((s, m) => s + m.text.length, 0);
  assert.equal(totalChars <= 3000, true);
});

test('updateActiveTickers keeps most recent first, deduped, max 5', () => {
  let list = updateActiveTickers([], ['WULF']);
  list = updateActiveTickers(list, ['MARA']);
  list = updateActiveTickers(list, ['NVDA', 'AMD', 'TSLA', 'AAPL']);
  assert.deepEqual(list, ['NVDA', 'AMD', 'TSLA', 'AAPL', 'MARA']);
  list = updateActiveTickers(list, ['WULF']);
  assert.equal(list[0], 'WULF');
  assert.equal(list.length, 5);
});

test('resolveQueryTickers resolves reference words and flags unresolved references', () => {
  assert.deepEqual(resolveQueryTickers('who are their competitors?', [], ['WULF']), {
    tickers: ['WULF'],
    unresolvedReference: false,
  });
  assert.deepEqual(resolveQueryTickers('who are their competitors?', [], ['MARA', 'WULF']), {
    tickers: ['MARA', 'WULF'],
    unresolvedReference: false,
  });
  assert.deepEqual(resolveQueryTickers('who are their competitors?', [], []), {
    tickers: [],
    unresolvedReference: true,
  });
  assert.deepEqual(resolveQueryTickers("what are NVDA's competitors?", ['NVDA'], ['WULF']), {
    tickers: ['NVDA'],
    unresolvedReference: false,
  });
});
