import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_NEWS_TAPE_AUTO_START,
  getDefaultNewsTapeSettings,
  getInitialNewsTapePausedState,
  loadNewsTapeSettings,
  NEWS_TAPE_SETTINGS_STORAGE_KEY,
  NEWS_TAPE_SETTINGS_VERSION,
  sanitizeNewsTapeSettings,
  saveNewsTapeSettings,
} from '../src/utils/newsTapeSettings';
import NewsTicker from '../src/components/NewsTicker';

class MemoryStorage implements Pick<Storage, 'getItem' | 'setItem'> {
  private map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

test('missing preference defaults to ON and retains current startup behavior', () => {
  const store = new MemoryStorage();
  assert.equal(DEFAULT_NEWS_TAPE_AUTO_START, true);
  assert.deepEqual(loadNewsTapeSettings(store), {
    version: NEWS_TAPE_SETTINGS_VERSION,
    autoStart: true,
  });
  assert.equal(getInitialNewsTapePausedState(store), false);
});

test('explicitly saved ON initializes scrolling and survives restart', () => {
  const store = new MemoryStorage();
  saveNewsTapeSettings({ version: NEWS_TAPE_SETTINGS_VERSION, autoStart: true }, store);

  assert.equal(loadNewsTapeSettings(store).autoStart, true);
  assert.equal(getInitialNewsTapePausedState(store), false);
});

test('explicitly saved OFF initializes paused and survives restart', () => {
  const store = new MemoryStorage();
  saveNewsTapeSettings({ version: NEWS_TAPE_SETTINGS_VERSION, autoStart: false }, store);

  assert.equal(loadNewsTapeSettings(store).autoStart, false);
  assert.equal(getInitialNewsTapePausedState(store), true);
});

test('corrupt, wrong-type, or unsupported-version storage falls back safely to ON', () => {
  const store = new MemoryStorage();
  store.setItem(NEWS_TAPE_SETTINGS_STORAGE_KEY, '{bad json');
  assert.deepEqual(loadNewsTapeSettings(store), getDefaultNewsTapeSettings());

  assert.deepEqual(sanitizeNewsTapeSettings(null), getDefaultNewsTapeSettings());
  assert.deepEqual(
    sanitizeNewsTapeSettings({ version: 999, autoStart: false }),
    getDefaultNewsTapeSettings(),
  );
  assert.deepEqual(
    sanitizeNewsTapeSettings({ version: NEWS_TAPE_SETTINGS_VERSION, autoStart: 'false' }),
    getDefaultNewsTapeSettings(),
  );
});

test('NewsTicker renders paused state on initial SSR when window.localStorage has autoStart=false', () => {
  const store = new MemoryStorage();
  saveNewsTapeSettings({ version: NEWS_TAPE_SETTINGS_VERSION, autoStart: false }, store);

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { localStorage: store };
  try {
    const html = renderToStaticMarkup(React.createElement(NewsTicker));
    assert.ok(html.includes('news-tape-controls-paused'));
    assert.ok(html.includes('Click to resume scrolling'));
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('NewsTicker renders scrolling state on initial SSR when window.localStorage has autoStart=true or is missing', () => {
  const store = new MemoryStorage();

  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { localStorage: store };
  try {
    const htmlMissing = renderToStaticMarkup(React.createElement(NewsTicker));
    assert.ok(htmlMissing.includes('bg-[#ffaa00]'));
    assert.ok(!htmlMissing.includes('bg-zinc-500'));
    assert.ok(htmlMissing.includes('Click to pause scrolling'));

    saveNewsTapeSettings({ version: NEWS_TAPE_SETTINGS_VERSION, autoStart: true }, store);
    const htmlOn = renderToStaticMarkup(React.createElement(NewsTicker));
    assert.ok(htmlOn.includes('bg-[#ffaa00]'));
    assert.ok(!htmlOn.includes('bg-zinc-500'));
    assert.ok(htmlOn.includes('Click to pause scrolling'));
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});
