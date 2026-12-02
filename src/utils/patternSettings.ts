import type { DetectedPattern } from './patternDetection';
import {
  DEFAULT_STRUCTURAL_CONFIG,
  type StructuralPatternConfig,
} from './structuralPatterns';

export const PATTERN_SETTINGS_STORAGE_KEY = 'quorix_pattern_settings_v1';

export type PatternSensitivity = 'LOW' | 'MED' | 'HIGH';
export type PatternStatusFilter = 'ALL' | 'CONFIRMED';

export interface PatternSettings {
  families: {
    candles: boolean;
    structure: boolean;
    trendlines: boolean;
  };
  statusFilter: PatternStatusFilter;
  sensitivity: PatternSensitivity;
}

export const DEFAULT_PATTERN_SETTINGS: PatternSettings = {
  families: {
    candles: true,
    structure: true,
    trendlines: true,
  },
  statusFilter: 'ALL',
  sensitivity: 'MED',
};

export interface SensitivityThresholds {
  minDisplayConfidence: number;
  minSwingAtr: number;
  levelToleranceAtr: number;
}

/**
 * Sensitivity configuration table.
 * MED reproduces the default Stage 2/3 thresholds exactly.
 */
export const PATTERN_SENSITIVITY_CONFIG: Record<PatternSensitivity, SensitivityThresholds> = {
  LOW: {
    minDisplayConfidence: 0.8,
    minSwingAtr: 1.5,
    levelToleranceAtr: 0.35,
  },
  MED: {
    minDisplayConfidence: 0.5,
    minSwingAtr: DEFAULT_STRUCTURAL_CONFIG.minSwingAtr,
    levelToleranceAtr: DEFAULT_STRUCTURAL_CONFIG.levelToleranceAtr,
  },
  HIGH: {
    minDisplayConfidence: 0.35,
    minSwingAtr: 0.75,
    levelToleranceAtr: 0.65,
  },
};

export const TRENDLINE_PATTERN_KEYS = new Set<string>([
  'ascending_triangle',
  'descending_triangle',
  'symmetrical_triangle',
  'rising_wedge',
  'falling_wedge',
  'broadening',
  'bull_flag',
  'bear_flag',
  'pennant',
]);

export function sanitizePatternSettings(raw: unknown): PatternSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PATTERN_SETTINGS, families: { ...DEFAULT_PATTERN_SETTINGS.families } };
  const obj = raw as Record<string, unknown>;
  const fam = (obj.families && typeof obj.families === 'object' ? obj.families : {}) as Record<string, unknown>;

  const statusFilter: PatternStatusFilter =
    obj.statusFilter === 'CONFIRMED' ? 'CONFIRMED' : 'ALL';
  const sensitivity: PatternSensitivity =
    obj.sensitivity === 'LOW' || obj.sensitivity === 'HIGH' ? obj.sensitivity : 'MED';

  return {
    families: {
      candles: typeof fam.candles === 'boolean' ? fam.candles : true,
      structure: typeof fam.structure === 'boolean' ? fam.structure : true,
      trendlines: typeof fam.trendlines === 'boolean' ? fam.trendlines : true,
    },
    statusFilter,
    sensitivity,
  };
}

export function loadPatternSettings(storage?: Pick<Storage, 'getItem'> | null): PatternSettings {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return sanitizePatternSettings(null);
  try {
    const raw = store.getItem(PATTERN_SETTINGS_STORAGE_KEY);
    if (!raw) return sanitizePatternSettings(null);
    return sanitizePatternSettings(JSON.parse(raw));
  } catch {
    return sanitizePatternSettings(null);
  }
}

export function savePatternSettings(
  settings: PatternSettings,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(PATTERN_SETTINGS_STORAGE_KEY, JSON.stringify(sanitizePatternSettings(settings)));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function getStructuralConfigForSensitivity(
  sensitivity: PatternSensitivity,
  baseConfig: StructuralPatternConfig = DEFAULT_STRUCTURAL_CONFIG
): StructuralPatternConfig {
  const t = PATTERN_SENSITIVITY_CONFIG[sensitivity];
  return {
    ...baseConfig,
    minSwingAtr: t.minSwingAtr,
    levelToleranceAtr: t.levelToleranceAtr,
  };
}

/**
 * Applies family, status, and minimum display confidence filters in one place.
 */
export function filterPatternsBySettings(
  patterns: DetectedPattern[],
  settings: PatternSettings
): DetectedPattern[] {
  const minConf = PATTERN_SENSITIVITY_CONFIG[settings.sensitivity].minDisplayConfidence;
  return patterns.filter((p) => {
    if (p.confidence < minConf) return false;
    if (p.family === 'candlestick') {
      return settings.families.candles;
    }
    const isTrendline = TRENDLINE_PATTERN_KEYS.has(p.key);
    if (isTrendline && !settings.families.trendlines) return false;
    if (!isTrendline && !settings.families.structure) return false;
    if (settings.statusFilter === 'CONFIRMED' && p.status !== 'confirmed') return false;
    return true;
  });
}
