import test from 'node:test';
import assert from 'node:assert/strict';
import { QiStatusTracker, sanitizeStatusLabel } from '../src/server/qiStatusTracker';

test('sanitizeStatusLabel enforces whitelist and blocks raw errors/URLs/prompts', () => {
  assert.equal(sanitizeStatusLabel('PLANNING'), 'PLANNING');
  assert.equal(sanitizeStatusLabel('PLANNED · OVERVIEW · QUOTE · EARNINGS · ANALYST'), 'PLANNED · OVERVIEW · QUOTE · EARNINGS · ANALYST');
  assert.equal(sanitizeStatusLabel('DATA PULLED · NVDA, AMD · YAHOO'), 'DATA PULLED · NVDA, AMD · YAHOO');
  assert.equal(sanitizeStatusLabel('SEARCHING THE WEB'), 'SEARCHING THE WEB');
  assert.equal(sanitizeStatusLabel('GEMINI LIMIT REACHED, SWITCHED TO LOCAL'), 'GEMINI LIMIT REACHED, SWITCHED TO LOCAL');
  assert.equal(sanitizeStatusLabel('ASKING GEMINI · gemini-4-hydrogen'), 'ASKING GEMINI · gemini-4-hydrogen');
  assert.equal(sanitizeStatusLabel('ASKING LOCAL · openai/gpt-oss-20b'), 'ASKING LOCAL · openai/gpt-oss-20b');
  assert.equal(sanitizeStatusLabel('CHECKING NUMBERS'), 'CHECKING NUMBERS');
  // Disallowed strings fall back to PLANNING
  assert.equal(sanitizeStatusLabel('https://evil.com/leak'), 'PLANNING');
  assert.equal(sanitizeStatusLabel('Error: API key AIza123 invalid'), 'PLANNING');
});

test('QiStatusTracker expires entries after ~2 minutes and stays bounded', () => {
  const tracker = new QiStatusTracker();
  const t0 = 1_700_000_000_000;

  tracker.emit('req-1', 'PLANNING', t0);
  tracker.emit('req-1', 'CHECKING NUMBERS', t0 + 500);
  const entry = tracker.get('req-1', t0 + 1000);
  assert.ok(entry);
  assert.equal(entry.current, 'CHECKING NUMBERS');
  assert.equal(entry.steps.length, 2);

  // Expired after > 2 minutes
  assert.equal(tracker.get('req-1', t0 + 2 * 60 * 1000 + 5000), null);
});
