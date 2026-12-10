import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  resolveEffectiveModelConfig,
  buildQiModelsPayload,
  clearModelRegistryCache,
} from '../src/server/qiModelRegistry';
import { GeminiQuotaBreaker } from '../src/server/qiProviders';
import { ModelSwitcher, loadQiModelPrefs } from '../src/components/ModelSwitcher';
import { MessageView, QIMessage } from '../src/components/MessageView';

test('resolveEffectiveModelConfig validates overrides, ignores unknown values, and respects QI_ALLOW_MODEL_SWITCH=false', () => {
  const prevSwitch = process.env.QI_ALLOW_MODEL_SWITCH;
  delete process.env.QI_ALLOW_MODEL_SWITCH;

  const valid = resolveEffectiveModelConfig(
    { mode: 'local', geminiModel: 'gemini-2.5-flash', localModel: 'qwen3-4b', grounding: 'off' },
    ['gemini-2.5-flash'],
    ['qwen3-4b']
  );
  assert.equal(valid.mode, 'local');
  assert.equal(valid.sources.mode, 'request');
  assert.equal(valid.geminiModel, 'gemini-2.5-flash');
  assert.equal(valid.localModel, 'qwen3-4b');
  assert.equal(valid.grounding, 'off');

  const invalid = resolveEffectiveModelConfig(
    { mode: 'bogus', geminiModel: 'evil-model', localModel: 'not-in-list', grounding: 'maybe' },
    ['gemini-2.5-flash'],
    ['qwen3-4b']
  );
  assert.equal(invalid.mode, 'auto');
  assert.equal(invalid.sources.mode, 'default');
  assert.equal(invalid.localModel, undefined);

  process.env.QI_ALLOW_MODEL_SWITCH = 'false';
  const blocked = resolveEffectiveModelConfig(
    { mode: 'local', localModel: 'qwen3-4b' },
    ['gemini-2.5-flash'],
    ['qwen3-4b']
  );
  assert.equal(blocked.mode, 'auto');
  assert.equal(blocked.sources.mode, 'default');

  if (prevSwitch !== undefined) process.env.QI_ALLOW_MODEL_SWITCH = prevSwitch;
  else delete process.env.QI_ALLOW_MODEL_SWITCH;
});

test('buildQiModelsPayload contains no secrets or URLs', async () => {
  clearModelRegistryCache();
  const payload = await buildQiModelsPayload({
    aiClient: null,
    breaker: new GeminiQuotaBreaker(),
  });
  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes('http://'), false);
  assert.equal(serialized.includes('https://'), false);
  assert.equal(serialized.includes('AIza'), false);
  assert.equal(payload.gemini.configured, false);
});

test('loadQiModelPrefs tolerates missing window/localStorage', () => {
  assert.deepEqual(loadQiModelPrefs(), {});
});

test('ModelSwitcher SSR renders MODEL: AUTO and MODEL: LOCAL', () => {
  const autoHtml = renderToStaticMarkup(
    React.createElement(ModelSwitcher, { prefs: {}, onChangePrefs: () => {} })
  );
  assert.equal(autoHtml.includes('MODEL: AUTO'), true);

  const localHtml = renderToStaticMarkup(
    React.createElement(ModelSwitcher, { prefs: { mode: 'local' }, onChangePrefs: () => {} })
  );
  assert.equal(localHtml.includes('MODEL: LOCAL'), true);
});

test('MessageView renders GEMINI · <modelId> and LOCAL · <modelId>', () => {
  const base: QIMessage = {
    id: 'm1',
    role: 'qi',
    text: 'Answer',
    format: 'markdown',
    createdAt: '2026-12-08T18:00:00.000Z',
  };
  const gemHtml = renderToStaticMarkup(
    React.createElement(MessageView, {
      answer: { ...base, provider: 'gemini', modelId: 'gemini-2.5-flash', grounded: true },
    })
  );
  assert.equal(gemHtml.includes('GEMINI · gemini-2.5-flash'), true);
  assert.equal(gemHtml.includes('NO LIVE WEB SOURCES'), false);

  const gemNoSrcHtml = renderToStaticMarkup(
    React.createElement(MessageView, {
      answer: { ...base, provider: 'gemini', modelId: 'gemini-2.5-flash', grounded: false },
    })
  );
  assert.equal(gemNoSrcHtml.includes('GEMINI · gemini-2.5-flash · NO LIVE WEB SOURCES'), true);

  const gemDataHtml = renderToStaticMarkup(
    React.createElement(MessageView, {
      answer: { ...base, provider: 'gemini', modelId: 'gemini-4-hydrogen', dataProviders: ['FRED', 'YAHOO'], grounded: false },
    })
  );
  assert.equal(gemDataHtml.includes('GEMINI · gemini-4-hydrogen · DATA: FRED, YAHOO'), true);
  assert.equal(gemDataHtml.includes('NO LIVE WEB SOURCES'), false);

  const locHtml = renderToStaticMarkup(
    React.createElement(MessageView, {
      answer: { ...base, provider: 'local', modelId: 'qwen3-4b' },
    })
  );
  assert.equal(locHtml.includes('LOCAL · qwen3-4b'), true);
});
