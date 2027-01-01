import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGitHubIssueUrl, type QIMessage } from '../src/components/MessageView';

test('buildGitHubIssueUrl uses GitHub new issue base URL and labels', () => {
  const answer: QIMessage = {
    id: 'a-1',
    role: 'qi',
    text: 'NVDA is trading higher.',
    provider: 'gemini',
    modelId: 'gemini-2.5-flash',
    grounded: true,
    elapsedMs: 1200,
    dataProviders: ['Yahoo Finance', 'FRED'],
    createdAt: '',
  };

  const url = new URL(
    buildGitHubIssueUrl({
      question: 'Describe NVDA',
      answer,
      traceSteps: [
        { at: 1000, label: 'IDENTIFYING REQUEST SCOPE' },
        { at: 1020, label: 'FETCHING QUOTE' },
      ],
    })
  );

  assert.equal(`${url.origin}${url.pathname}`, 'https://github.com/webpmp/QUORIX/issues/new');
  assert.equal(url.searchParams.get('labels'), 'bug,ask');
  assert.equal(url.searchParams.get('title'), 'ASK Bug: Describe NVDA');

  const body = url.searchParams.get('body') ?? '';
  assert.ok(body.includes('### What happened?'));
  assert.ok(body.includes('Describe NVDA'));
  assert.ok(body.includes('Provider: gemini'));
  assert.ok(body.includes('Model ID: gemini-2.5-flash'));
  assert.ok(body.includes('Grounded: yes'));
  assert.ok(body.includes('Elapsed: 1.2s'));
  assert.ok(body.includes('Yahoo Finance, FRED'));
  assert.ok(body.includes('✓ IDENTIFYING REQUEST SCOPE (<0.1s)'));
  assert.ok(body.includes('✓ FETCHING QUOTE (1.2s)'));
  assert.ok(body.includes('NVDA is trading higher.'));
});

test('buildGitHubIssueUrl truncates long responses and long titles cleanly', () => {
  const longQuestion = 'Q'.repeat(120);
  const longResponse = 'A'.repeat(4000);
  const answer: QIMessage = {
    id: 'a-2',
    role: 'qi',
    text: longResponse,
    provider: 'fallback',
    createdAt: '',
  };

  const rawUrl = buildGitHubIssueUrl({ question: longQuestion, answer });
  const url = new URL(rawUrl);

  const title = url.searchParams.get('title') ?? '';
  assert.ok(title.startsWith('ASK Bug: '));
  assert.ok(title.length <= 95);
  assert.ok(title.endsWith('…'));

  const body = url.searchParams.get('body') ?? '';
  assert.ok(body.includes('...[truncated to fit URL length limit]'));
  assert.ok(!body.includes('A'.repeat(2600)));
  assert.ok(rawUrl.length < 6000);
});
