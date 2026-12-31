import test from 'node:test';
import assert from 'node:assert/strict';
import { TERMINAL_COMMANDS, type TerminalCommandEntry } from '../src/utils/terminalCommands';
import {
  TERMINAL_COMMAND_VISIBILITY_STORAGE_KEY,
  TERMINAL_COMMAND_VISIBILITY_VERSION,
  getDefaultHiddenCommands,
  getSidebarCommands,
  getConfigurableSidebarCommands,
  getVisibleSidebarCommands,
  sanitizeCommandVisibilityPreferences,
  loadCommandVisibilityPreferences,
  saveCommandVisibilityPreferences,
  toggleCommandVisibility,
  showAllSidebarCommands,
  hideAllSidebarCommands,
  resolveSidebarScreenTarget,
  resolveSelectedSidebarCommand,
} from '../src/utils/commandVisibility';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    dump: () => Object.fromEntries(data.entries()),
  };
}

test('empty or missing storage preserves existing default sidebar visibility', () => {
  const storage = createMemoryStorage();
  const prefs = loadCommandVisibilityPreferences(storage);
  assert.deepEqual(prefs, {
    version: TERMINAL_COMMAND_VISIBILITY_VERSION,
    hiddenCommands: ['QTV', 'CON', 'FND'],
  });

  const visible = getVisibleSidebarCommands(prefs.hiddenCommands);
  const expected = TERMINAL_COMMANDS.filter((cmd) => !cmd.hideInSidebar);
  assert.deepEqual(
    visible.map((c) => c.code),
    expected.map((c) => c.code),
  );
});

test('saved empty array [] makes every configurable command visible, distinct from missing key', () => {
  const storage = createMemoryStorage({
    [TERMINAL_COMMAND_VISIBILITY_STORAGE_KEY]: JSON.stringify({
      version: 1,
      hiddenCommands: [],
    }),
  });
  const prefs = loadCommandVisibilityPreferences(storage);
  assert.deepEqual(prefs.hiddenCommands, []);

  const visibleCodes = getVisibleSidebarCommands(prefs.hiddenCommands).map((c) => c.code);
  assert.deepEqual(
    visibleCodes,
    TERMINAL_COMMANDS.map((c) => c.code),
  );
  assert.ok(visibleCodes.includes('QTV'));
  assert.ok(visibleCodes.includes('CON'));
  assert.ok(visibleCodes.includes('FND'));
});

test('every registered command except SETT is configurable, including QTV, CON, and FND', () => {
  const sidebarCodes = getSidebarCommands().map((c) => c.code);
  const configurableCodes = getConfigurableSidebarCommands().map((c) => c.code);

  assert.deepEqual(
    sidebarCodes,
    TERMINAL_COMMANDS.map((c) => c.code),
  );
  assert.ok(sidebarCodes.includes('SETT'));
  assert.ok(!configurableCodes.includes('SETT'));
  assert.ok(configurableCodes.includes('QTV'));
  assert.ok(configurableCodes.includes('CON'));
  assert.ok(configurableCodes.includes('FND'));

  assert.deepEqual(
    configurableCodes,
    sidebarCodes.filter((code) => code !== 'SETT'),
  );
});

test('individual toggles work for QTV, CON, and FND', () => {
  const initialHidden = getDefaultHiddenCommands();
  assert.ok(initialHidden.includes('QTV'));
  assert.ok(initialHidden.includes('CON'));
  assert.ok(initialHidden.includes('FND'));

  const afterEnableQtv = toggleCommandVisibility(initialHidden, 'QTV');
  assert.ok(!afterEnableQtv.includes('QTV'));
  assert.ok(getVisibleSidebarCommands(afterEnableQtv).some((c) => c.code === 'QTV'));

  const afterEnableCon = toggleCommandVisibility(afterEnableQtv, 'CON');
  assert.ok(!afterEnableCon.includes('CON'));
  assert.ok(getVisibleSidebarCommands(afterEnableCon).some((c) => c.code === 'CON'));

  const afterEnableFnd = toggleCommandVisibility(afterEnableCon, 'FND');
  assert.ok(!afterEnableFnd.includes('FND'));
  assert.ok(getVisibleSidebarCommands(afterEnableFnd).some((c) => c.code === 'FND'));

  const afterDisableQtv = toggleCommandVisibility(afterEnableFnd, 'QTV');
  assert.ok(afterDisableQtv.includes('QTV'));
  assert.ok(!getVisibleSidebarCommands(afterDisableQtv).some((c) => c.code === 'QTV'));
});

test('SHOW ALL makes every configurable command visible, including QTV, CON, and FND', () => {
  const hidden = showAllSidebarCommands();
  assert.deepEqual(hidden, []);

  const visibleCodes = getVisibleSidebarCommands(hidden).map((c) => c.code);
  assert.deepEqual(
    visibleCodes,
    TERMINAL_COMMANDS.map((c) => c.code),
  );
  assert.ok(visibleCodes.includes('QTV'));
  assert.ok(visibleCodes.includes('CON'));
  assert.ok(visibleCodes.includes('FND'));
  assert.ok(visibleCodes.includes('SETT'));
});

test('HIDE ALL stores all configurable codes and leaves only SETT visible', () => {
  const hidden = hideAllSidebarCommands();
  const configurableCodes = getConfigurableSidebarCommands().map((c) => c.code);

  assert.deepEqual(hidden, configurableCodes);
  assert.ok(!hidden.includes('SETT'));
  assert.ok(hidden.includes('QTV'));
  assert.ok(hidden.includes('CON'));
  assert.ok(hidden.includes('FND'));

  const visibleCodes = getVisibleSidebarCommands(hidden).map((c) => c.code);
  assert.deepEqual(visibleCodes, ['SETT']);
});

test('existing saved preferences remain compatible and unknown codes are ignored', () => {
  const storage = createMemoryStorage({
    [TERMINAL_COMMAND_VISIBILITY_STORAGE_KEY]: JSON.stringify({
      version: 1,
      hiddenCommands: ['GP', 'UNKNOWN_CMD', 'QTV', 'SETT', 'GP', 123, null],
    }),
  });
  const prefs = loadCommandVisibilityPreferences(storage);
  assert.deepEqual(prefs.hiddenCommands, ['GP', 'QTV']);
});

test('SETT is always visible even if stored data attempts to hide it', () => {
  const storage = createMemoryStorage({
    [TERMINAL_COMMAND_VISIBILITY_STORAGE_KEY]: JSON.stringify({
      version: 1,
      hiddenCommands: ['SETT', 'GP'],
    }),
  });
  const prefs = loadCommandVisibilityPreferences(storage);
  assert.deepEqual(prefs.hiddenCommands, ['GP']);

  const visibleCodes = getVisibleSidebarCommands(['SETT', 'GP']).map((c) => c.code);
  assert.ok(visibleCodes.includes('SETT'));
  assert.ok(!visibleCodes.includes('GP'));

  assert.deepEqual(toggleCommandVisibility(['GP'], 'SETT'), ['GP']);
});

test('corrupt, wrong-type, and unsupported-version storage falls back safely to defaults', () => {
  const corruptStorage = createMemoryStorage({
    [TERMINAL_COMMAND_VISIBILITY_STORAGE_KEY]: '{not valid json',
  });
  assert.deepEqual(loadCommandVisibilityPreferences(corruptStorage), {
    version: TERMINAL_COMMAND_VISIBILITY_VERSION,
    hiddenCommands: ['QTV', 'CON', 'FND'],
  });

  for (const payload of [
    null,
    'GP',
    ['GP'],
    { version: 2, hiddenCommands: ['GP'] },
    { version: 1, hiddenCommands: 'GP' },
  ]) {
    const sanitized = sanitizeCommandVisibilityPreferences(payload);
    assert.deepEqual(sanitized, {
      version: TERMINAL_COMMAND_VISIBILITY_VERSION,
      hiddenCommands: ['QTV', 'CON', 'FND'],
    });
  }
});

test('newly added eligible registry commands are visible by default, including after HIDE ALL', () => {
  const hiddenAfterHideAll = hideAllSidebarCommands(TERMINAL_COMMANDS);
  const extendedRegistry: TerminalCommandEntry[] = [
    ...TERMINAL_COMMANDS,
    {
      code: 'NEWCMD',
      name: 'NEW COMMAND',
      description: 'Future command',
      category: 'Tools',
      aliases: [],
      argumentSpec: 'none',
    },
  ];

  const configurableCodes = getConfigurableSidebarCommands(extendedRegistry).map((c) => c.code);
  assert.ok(configurableCodes.includes('NEWCMD'));

  const visibleCodes = getVisibleSidebarCommands(hiddenAfterHideAll, extendedRegistry).map(
    (c) => c.code,
  );
  assert.deepEqual(visibleCodes, ['SETT', 'NEWCMD']);
});

test('failed localStorage save does not throw and returns sanitized preferences', () => {
  const throwingStorage = {
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };

  const result = saveCommandVisibilityPreferences(
    { version: 1, hiddenCommands: ['GP', 'SETT'] },
    throwingStorage,
  );
  assert.deepEqual(result, {
    version: TERMINAL_COMMAND_VISIBILITY_VERSION,
    hiddenCommands: ['GP'],
  });
});

test('resolveSidebarScreenTarget maps QTV, INST, CON, and FND to renderable Workspace destinations', () => {
  assert.deepEqual(resolveSidebarScreenTarget('QTV'), { screen: 'NEWS', newsTab: 'TV' });
  assert.deepEqual(resolveSidebarScreenTarget('INST'), { screen: 'INST', instTab: 'HOLDINGS' });
  assert.deepEqual(resolveSidebarScreenTarget('CON'), { screen: 'INST', instTab: 'CONGRESS' });
  assert.deepEqual(resolveSidebarScreenTarget('FND'), { screen: 'DES', desTab: 'FUNDAMENTALS' });

  const renderableScreens = new Set([
    'ASK',
    'NEWS',
    'GP',
    'CORR',
    'PRM',
    'HP',
    'DES',
    'ANR',
    'UA',
    'HILO',
    'INST',
    'OPTIONS',
    'SCR',
    'CRNC',
    'ECO',
    'POLY',
    'SETT',
    'HELP',
  ]);

  for (const cmd of getSidebarCommands()) {
    const target = resolveSidebarScreenTarget(cmd.code);
    assert.ok(
      renderableScreens.has(target.screen),
      `Sidebar command ${cmd.code} resolved to non-renderable screen ${target.screen}`,
    );
  }
});

test('resolveSelectedSidebarCommand keeps CON, QTV, and FND selected on their parent screens', () => {
  assert.equal(resolveSelectedSidebarCommand('INST', { instTab: 'CONGRESS' }), 'CON');
  assert.equal(resolveSelectedSidebarCommand('INST', { instTab: 'HOLDINGS' }), 'INST');
  assert.equal(resolveSelectedSidebarCommand('NEWS', { newsTab: 'TV' }), 'QTV');
  assert.equal(resolveSelectedSidebarCommand('NEWS', { newsTab: 'FEED' }), 'NEWS');
  assert.equal(resolveSelectedSidebarCommand('DES', { desTab: 'FUNDAMENTALS' }), 'FND');
  assert.equal(resolveSelectedSidebarCommand('DES', { desTab: 'OVERVIEW' }), 'DES');
  assert.equal(resolveSelectedSidebarCommand('SETTINGS'), 'SETT');
});

test('NEWS HUB and QTV sidebar selection switches cleanly in both directions', () => {
  let activeScreen = 'NEWS';
  let newsTab: 'LATEST' | 'TV' = 'TV';

  const selectSidebar = (code: string) => {
    const target = resolveSidebarScreenTarget(code);
    activeScreen = target.screen;
    if (target.newsTab) {
      newsTab = target.newsTab;
    }
    return resolveSelectedSidebarCommand(activeScreen, { newsTab });
  };

  assert.equal(resolveSelectedSidebarCommand(activeScreen, { newsTab }), 'QTV');
  assert.equal(selectSidebar('NEWS'), 'NEWS');
  assert.equal(selectSidebar('QTV'), 'QTV');
  assert.equal(selectSidebar('NEWS'), 'NEWS');
  assert.equal(selectSidebar('QTV'), 'QTV');
});
