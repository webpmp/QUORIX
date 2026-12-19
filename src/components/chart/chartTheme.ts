export interface ChartTheme {
  direction: {
    up: string;
    down: string;
    candleHollowFill: string;
  };
  ui: {
    select: string;
    action: string;
    text: string;
    textMuted: string;
    border: string;
    panelBg: string;
    grid: string;
    axisLabel: string;
    axisTick: string;
  };
  series: {
    ma3: string;
    ema9: string;
    ema20: string;
    sma50: string;
    vwap: string;
    bb: string;
    psar: string;
    rsi: string;
    macdLine: string;
    macdSignal: string;
    macdHistUp: string;
    macdHistDown: string;
    stochK: string;
    stochD: string;
    cci: string;
    adx: string;
    diPlus: string;
    diMinus: string;
    atr: string;
    obv: string;
    roc: string;
    volMa: string;
  };
  zones: {
    overbought: string;
    oversold: string;
  };
  pattern: {
    bullish: string;
    bearish: string;
    neutral: string;
    trendline: string;
  };
}

export const CURRENT_THEME: ChartTheme = {
  direction: {
    up: '#00ff00',
    down: '#ff4444',
    candleHollowFill: '#0a0a0a',
  },
  ui: {
    select: '#ff9900',
    action: '#3498db',
    text: '#e4e4e7',
    textMuted: '#a1a1aa',
    border: '#333',
    panelBg: '#09090b',
    grid: '#222',
    axisLabel: '#e4e4e7',
    axisTick: '#444',
  },
  series: {
    ma3: '#ff9900',
    ema9: '#38bdf8',
    ema20: '#f472b6',
    sma50: '#eab308',
    vwap: '#2dd4bf',
    bb: '#60a5fa',
    psar: '#fbbf24',
    rsi: '#9b59b6',
    macdLine: '#38bdf8',
    macdSignal: '#ff9900',
    macdHistUp: '#00ff00',
    macdHistDown: '#ff4444',
    stochK: '#22d3ee',
    stochD: '#f97316',
    cci: '#a3e635',
    adx: '#facc15',
    diPlus: '#22c55e',
    diMinus: '#ef4444',
    atr: '#f59e0b',
    obv: '#06b6d4',
    roc: '#ec4899',
    volMa: '#ff9900',
  },
  zones: {
    overbought: '#ef4444',
    oversold: '#22c55e',
  },
  pattern: {
    bullish: '#22c55e',
    bearish: '#ef4444',
    neutral: '#e879f9',
    trendline: '#d2b4de',
  },
};

/**
 * Converts a 3-digit or 6-digit hex color to an rgba() string with the given alpha.
 */
export function withAlpha(color: string, alpha: number): string {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1));
  const hex = color.trim().replace(/^#/, '');
  let r = 0;
  let g = 0;
  let b = 0;
  if (hex.length === 3) {
    r = parseInt(hex[0] + hex[0], 16);
    g = parseInt(hex[1] + hex[1], 16);
    b = parseInt(hex[2] + hex[2], 16);
  } else if (hex.length === 6) {
    r = parseInt(hex.slice(0, 2), 16);
    g = parseInt(hex.slice(2, 4), 16);
    b = parseInt(hex.slice(4, 6), 16);
  } else {
    return color;
  }
  return `rgba(${r}, ${g}, ${b}, ${clamped})`;
}

export type ChartPaletteName = 'CURRENT' | 'SOFT_PHOSPHOR' | 'DIAGNOSTIC';

export const SOFT_PHOSPHOR_THEME: ChartTheme = {
  ...CURRENT_THEME,
  direction: {
    ...CURRENT_THEME.direction,
    up: '#2bff88',
    down: '#ff5c5c',
  },
  series: {
    ...CURRENT_THEME.series,
    macdHistUp: '#2bff88',
    macdHistDown: '#ff5c5c',
  },
};

function hashTokenPath(path: string): number {
  let h = 2166136261;
  for (let i = 0; i < path.length; i += 1) {
    h ^= path.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hslToHex(hDeg: number, sPct: number, lPct: number): string {
  const s = sPct / 100;
  const l = lPct / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hDeg / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hDeg < 60) {
    r = c; g = x; b = 0;
  } else if (hDeg < 120) {
    r = x; g = c; b = 0;
  } else if (hDeg < 180) {
    r = 0; g = c; b = x;
  } else if (hDeg < 240) {
    r = 0; g = x; b = c;
  } else if (hDeg < 300) {
    r = x; g = 0; b = c;
  } else {
    r = c; g = 0; b = x;
  }
  const toByte = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function buildDiagnosticHex(path: string, forbidden: Set<string>): string {
  let salt = 0;
  while (salt < 1000) {
    const h = hashTokenPath(`${path}#${salt}`);
    const hue = h % 360;
    const hex = hslToHex(hue, 100, 50);
    if (!forbidden.has(hex.toLowerCase())) {
      forbidden.add(hex.toLowerCase());
      return hex;
    }
    salt += 1;
  }
  return '#ff00ff';
}

function buildDiagnosticTheme(base: ChartTheme): ChartTheme {
  const forbidden = new Set<string>();
  const collect = (obj: Record<string, unknown>) => {
    for (const v of Object.values(obj)) {
      if (typeof v === 'string') forbidden.add(v.toLowerCase());
      else if (v && typeof v === 'object') collect(v as Record<string, unknown>);
    }
  };
  collect(base as unknown as Record<string, unknown>);

  const mapObj = (obj: Record<string, unknown>, prefix: string): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      const p = `${prefix}.${k}`;
      if (typeof v === 'string') out[k] = buildDiagnosticHex(p, forbidden);
      else if (v && typeof v === 'object') out[k] = mapObj(v as Record<string, unknown>, p);
    }
    return out;
  };
  return mapObj(base as unknown as Record<string, unknown>, 'CHART_THEME') as unknown as ChartTheme;
}

export const DIAGNOSTIC_THEME: ChartTheme = buildDiagnosticTheme(CURRENT_THEME);

export function getActiveChartTheme(): ChartTheme {
  if (typeof window !== 'undefined' && (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV) {
    const param = new URLSearchParams(window.location.search).get('chartPalette');
    if (param === 'SOFT_PHOSPHOR') return SOFT_PHOSPHOR_THEME;
    if (param === 'DIAGNOSTIC') return DIAGNOSTIC_THEME;
  }
  return CURRENT_THEME;
}

export const CHART_THEME: ChartTheme = getActiveChartTheme();
