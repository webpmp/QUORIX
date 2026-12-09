import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreArticleForTicker } from '../src/utils/gpNewsRelevance';
import { runQiProviderChain, GeminiQuotaBreaker } from '../src/server/qiProviders';
import { generateNewsSummary } from '../src/server/qiNewsSummary';
import { QI_SYSTEM_INSTRUCTION } from '../src/server/qiGrounding';

test('server modules and gpNewsRelevance exports resolve cleanly', () => {
  assert.equal(typeof scoreArticleForTicker, 'function');
  assert.equal(typeof runQiProviderChain, 'function');
  assert.equal(typeof GeminiQuotaBreaker, 'function');
  assert.equal(typeof generateNewsSummary, 'function');
  assert.equal(typeof QI_SYSTEM_INSTRUCTION, 'string');
});
