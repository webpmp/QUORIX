export const NEWS_TAPE_SETTINGS_STORAGE_KEY = 'quorix_news_tape_settings_v1';
export const NEWS_TAPE_SETTINGS_VERSION = 1;
export const DEFAULT_NEWS_TAPE_AUTO_START = true;

export interface NewsTapeSettingsPreferences {
  version: typeof NEWS_TAPE_SETTINGS_VERSION;
  autoStart: boolean;
}

export function getDefaultNewsTapeSettings(): NewsTapeSettingsPreferences {
  return {
    version: NEWS_TAPE_SETTINGS_VERSION,
    autoStart: DEFAULT_NEWS_TAPE_AUTO_START,
  };
}

export function sanitizeNewsTapeSettings(raw: unknown): NewsTapeSettingsPreferences {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return getDefaultNewsTapeSettings();
  }

  const obj = raw as Record<string, unknown>;
  if (obj.version !== NEWS_TAPE_SETTINGS_VERSION) {
    return getDefaultNewsTapeSettings();
  }

  if (typeof obj.autoStart !== 'boolean') {
    return getDefaultNewsTapeSettings();
  }

  return {
    version: NEWS_TAPE_SETTINGS_VERSION,
    autoStart: obj.autoStart,
  };
}

function getSafeLocalStorage(storage?: Pick<Storage, 'getItem' | 'setItem'>): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadNewsTapeSettings(
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): NewsTapeSettingsPreferences {
  const store = getSafeLocalStorage(storage);
  if (!store) {
    return getDefaultNewsTapeSettings();
  }

  try {
    const raw = store.getItem(NEWS_TAPE_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return getDefaultNewsTapeSettings();
    }
    return sanitizeNewsTapeSettings(JSON.parse(raw));
  } catch {
    return getDefaultNewsTapeSettings();
  }
}

export function saveNewsTapeSettings(
  preferences: NewsTapeSettingsPreferences,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): NewsTapeSettingsPreferences {
  const sanitized = sanitizeNewsTapeSettings(preferences);
  const store = getSafeLocalStorage(storage);
  if (!store) return sanitized;

  try {
    store.setItem(NEWS_TAPE_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage write errors (e.g. private browsing / quota exceeded)
  }

  return sanitized;
}

export function getInitialNewsTapePausedState(
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): boolean {
  return !loadNewsTapeSettings(storage).autoStart;
}
