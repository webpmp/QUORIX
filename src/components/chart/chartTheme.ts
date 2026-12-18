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

export const CHART_THEME: ChartTheme = {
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
