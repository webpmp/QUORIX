import { TERMINAL_COMMANDS, type TerminalCommandEntry } from './terminalCommands';

export const TERMINAL_COMMAND_VISIBILITY_STORAGE_KEY = 'quorix_terminal_command_visibility_v1';
export const TERMINAL_COMMAND_VISIBILITY_VERSION = 1;
export const PERMANENT_VISIBLE_COMMAND_CODE = 'SETT';

export interface TerminalCommandVisibilityPreferences {
  version: typeof TERMINAL_COMMAND_VISIBILITY_VERSION;
  hiddenCommands: string[];
}

/**
 * Returns the default hidden command codes based on registry `hideInSidebar` flags.
 */
export function getDefaultHiddenCommands(
  registry: readonly TerminalCommandEntry[] = TERMINAL_COMMANDS,
): string[] {
  return registry
    .filter((cmd) => Boolean(cmd.hideInSidebar) && cmd.code !== PERMANENT_VISIBLE_COMMAND_CODE)
    .map((cmd) => cmd.code);
}

/**
 * Returns all registered commands in registry order (all commands are eligible for System Settings).
 */
export function getSidebarCommands(
  registry: readonly TerminalCommandEntry[] = TERMINAL_COMMANDS,
): TerminalCommandEntry[] {
  return [...registry];
}

/**
 * Returns all configurable commands (every registered command except SETT).
 */
export function getConfigurableSidebarCommands(
  registry: readonly TerminalCommandEntry[] = TERMINAL_COMMANDS,
): TerminalCommandEntry[] {
  return getSidebarCommands(registry).filter(
    (cmd) => cmd.code !== PERMANENT_VISIBLE_COMMAND_CODE,
  );
}

function getConfigurableCommandCodeSet(
  registry: readonly TerminalCommandEntry[] = TERMINAL_COMMANDS,
): Set<string> {
  return new Set(getConfigurableSidebarCommands(registry).map((cmd) => cmd.code));
}

export function sanitizeCommandVisibilityPreferences(
  raw: unknown,
  registry: readonly TerminalCommandEntry[] = TERMINAL_COMMANDS,
): TerminalCommandVisibilityPreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      version: TERMINAL_COMMAND_VISIBILITY_VERSION,
      hiddenCommands: getDefaultHiddenCommands(registry),
    };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.version !== TERMINAL_COMMAND_VISIBILITY_VERSION) {
    return {
      version: TERMINAL_COMMAND_VISIBILITY_VERSION,
      hiddenCommands: getDefaultHiddenCommands(registry),
    };
  }

  if (!Array.isArray(obj.hiddenCommands)) {
    return {
      version: TERMINAL_COMMAND_VISIBILITY_VERSION,
      hiddenCommands: getDefaultHiddenCommands(registry),
    };
  }

  const configurableCodes = getConfigurableCommandCodeSet(registry);
  const seen = new Set<string>();
  const hiddenCommands: string[] = [];

  for (const item of obj.hiddenCommands) {
    if (typeof item !== 'string') continue;
    if (item === PERMANENT_VISIBLE_COMMAND_CODE) continue;
    if (!configurableCodes.has(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    hiddenCommands.push(item);
  }

  return {
    version: TERMINAL_COMMAND_VISIBILITY_VERSION,
    hiddenCommands,
  };
}

export function loadCommandVisibilityPreferences(
  storage?: Pick<Storage, 'getItem'> | null,
  registry: readonly TerminalCommandEntry[] = TERMINAL_COMMANDS,
): TerminalCommandVisibilityPreferences {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) {
    return sanitizeCommandVisibilityPreferences(null, registry);
  }

  try {
    const raw = store.getItem(TERMINAL_COMMAND_VISIBILITY_STORAGE_KEY);
    if (!raw) {
      return sanitizeCommandVisibilityPreferences(null, registry);
    }
    return sanitizeCommandVisibilityPreferences(JSON.parse(raw), registry);
  } catch {
    return sanitizeCommandVisibilityPreferences(null, registry);
  }
}

export function saveCommandVisibilityPreferences(
  preferences: TerminalCommandVisibilityPreferences,
  storage?: Pick<Storage, 'setItem'> | null,
  registry: readonly TerminalCommandEntry[] = TERMINAL_COMMANDS,
): TerminalCommandVisibilityPreferences {
  const sanitized = sanitizeCommandVisibilityPreferences(preferences, registry);
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) {
    return sanitized;
  }

  try {
    store.setItem(TERMINAL_COMMAND_VISIBILITY_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota, private browsing, or storage access errors; in-memory state still updates.
  }
  return sanitized;
}

/**
 * Computes visible sidebar commands, always enforcing SETT as visible.
 */
export function getVisibleSidebarCommands(
  hiddenCommands: readonly string[],
  registry: readonly TerminalCommandEntry[] = TERMINAL_COMMANDS,
): TerminalCommandEntry[] {
  const configurableCodes = getConfigurableCommandCodeSet(registry);
  const hiddenSet = new Set(
    hiddenCommands.filter(
      (code) => code !== PERMANENT_VISIBLE_COMMAND_CODE && configurableCodes.has(code),
    ),
  );

  return getSidebarCommands(registry).filter(
    (cmd) => cmd.code === PERMANENT_VISIBLE_COMMAND_CODE || !hiddenSet.has(cmd.code),
  );
}

export function toggleCommandVisibility(
  hiddenCommands: readonly string[],
  code: string,
  registry: readonly TerminalCommandEntry[] = TERMINAL_COMMANDS,
): string[] {
  if (code === PERMANENT_VISIBLE_COMMAND_CODE) {
    return hiddenCommands.filter((c) => c !== PERMANENT_VISIBLE_COMMAND_CODE);
  }

  const configurableCodes = getConfigurableCommandCodeSet(registry);
  if (!configurableCodes.has(code)) {
    return hiddenCommands.filter((c) => configurableCodes.has(c));
  }

  const hiddenSet = new Set(hiddenCommands.filter((c) => configurableCodes.has(c)));
  if (hiddenSet.has(code)) {
    hiddenSet.delete(code);
  } else {
    hiddenSet.add(code);
  }

  return getConfigurableSidebarCommands(registry)
    .map((cmd) => cmd.code)
    .filter((c) => hiddenSet.has(c));
}

export function showAllSidebarCommands(): string[] {
  return [];
}

export function hideAllSidebarCommands(
  registry: readonly TerminalCommandEntry[] = TERMINAL_COMMANDS,
): string[] {
  return getConfigurableSidebarCommands(registry).map((cmd) => cmd.code);
}

export interface SidebarScreenTarget {
  screen: string;
  newsTab?: 'LATEST' | 'TV';
  instTab?: 'HOLDINGS' | 'CONGRESS';
  desTab?: 'FUNDAMENTALS';
}

export function resolveSidebarScreenTarget(screenCode: string): SidebarScreenTarget {
  switch (screenCode) {
    case 'NEWS':
      return { screen: 'NEWS', newsTab: 'LATEST' };
    case 'QTV':
      return { screen: 'NEWS', newsTab: 'TV' };
    case 'INST':
      return { screen: 'INST', instTab: 'HOLDINGS' };
    case 'CON':
      return { screen: 'INST', instTab: 'CONGRESS' };
    case 'FND':
      return { screen: 'DES', desTab: 'FUNDAMENTALS' };
    default:
      return { screen: screenCode };
  }
}

export interface ActiveScreenTabs {
  newsTab?: string;
  instTab?: string;
  desTab?: string;
}

export function resolveSelectedSidebarCommand(
  activeScreen: string,
  tabs: ActiveScreenTabs = {},
): string {
  if (activeScreen === 'SETTINGS') return 'SETT';
  if (activeScreen === 'NEWS' && tabs.newsTab === 'TV') return 'QTV';
  if (activeScreen === 'INST' && tabs.instTab === 'CONGRESS') return 'CON';
  if (activeScreen === 'DES' && tabs.desTab === 'FUNDAMENTALS') return 'FND';
  return activeScreen;
}
