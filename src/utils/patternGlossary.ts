import { DEFAULT_CANDLESTICK_CONFIG } from './patternDetection';

export interface GpGlossaryEntry {
  id: string;
  term: string;
  definition: string;
  category: 'CANDLESTICK' | 'CONCEPT';
  patternKey?: string; // Links entry to candlestick detector pattern key if applicable
}

/**
 * Graph Price (GP) Glossary Terms.
 * Covers candlestick patterns and core chart/volatility concepts.
 * Numbers for Preceding Trend are dynamically drawn from DEFAULT_CANDLESTICK_CONFIG.
 */
export const GP_GLOSSARY_TERMS: readonly GpGlossaryEntry[] = [
  // --- CANDLESTICK PATTERNS ---
  {
    id: 'gp-hammer',
    term: 'Hammer (Bullish)',
    patternKey: 'hammer',
    category: 'CANDLESTICK',
    definition:
      "A small body near the top of the candle with a long lower wick and little or no upper wick, appearing after a decline. Sellers pushed price down but buyers drove it back up, which can mark a bottom. The candle's color matters less than its shape.",
  },
  {
    id: 'gp-inverted-hammer',
    term: 'Inverted Hammer (Bullish)',
    patternKey: 'inverted_hammer',
    category: 'CANDLESTICK',
    definition:
      'A small body near the bottom with a long upper wick, appearing after a decline. Buyers tried to push price higher; a following up candle strengthens the signal.',
  },
  {
    id: 'gp-hanging-man',
    term: 'Hanging Man (Bearish)',
    patternKey: 'hanging_man',
    category: 'CANDLESTICK',
    definition:
      'The same shape as a hammer, but appearing after an advance. It shows selling pressure entering near a top; a following down candle strengthens the signal.',
  },
  {
    id: 'gp-shooting-star',
    term: 'Shooting Star (Bearish)',
    patternKey: 'shooting_star',
    category: 'CANDLESTICK',
    definition:
      'A small body near the bottom with a long upper wick, appearing after an advance. Buyers pushed price higher but sellers rejected it, which can mark a top.',
  },
  {
    id: 'gp-bullish-engulfing',
    term: 'Bullish Engulfing (Bullish)',
    patternKey: 'bullish_engulfing',
    category: 'CANDLESTICK',
    definition:
      'After a decline, an up candle whose body fully covers the body of the prior down candle. Buyers overwhelmed the previous selling.',
  },
  {
    id: 'gp-bearish-engulfing',
    term: 'Bearish Engulfing (Bearish)',
    patternKey: 'bearish_engulfing',
    category: 'CANDLESTICK',
    definition:
      'After an advance, a down candle whose body fully covers the body of the prior up candle. Sellers overwhelmed the previous buying.',
  },
  {
    id: 'gp-morning-star',
    term: 'Morning Star (Bullish)',
    patternKey: 'morning_star',
    category: 'CANDLESTICK',
    definition:
      "A three-candle reversal after a decline: a large down candle, a small candle that gaps lower, then a large up candle that closes at least halfway into the first candle's body.",
  },
  {
    id: 'gp-evening-star',
    term: 'Evening Star (Bearish)',
    patternKey: 'evening_star',
    category: 'CANDLESTICK',
    definition:
      "A three-candle reversal after an advance: a large up candle, a small candle that gaps higher, then a large down candle that closes at least halfway into the first candle's body.",
  },
  {
    id: 'gp-three-white-soldiers',
    term: 'Three White Soldiers (Bullish)',
    patternKey: 'three_white_soldiers',
    category: 'CANDLESTICK',
    definition:
      'Three consecutive long up candles, each opening within the prior candle\'s body and closing higher. Shows persistent buying pressure.',
  },
  {
    id: 'gp-three-black-crows',
    term: 'Three Black Crows (Bearish)',
    patternKey: 'three_black_crows',
    category: 'CANDLESTICK',
    definition:
      'Three consecutive long down candles, each opening within the prior candle\'s body and closing lower. Shows persistent selling pressure.',
  },

  // --- CONCEPT TERMS ---
  {
    id: 'gp-bias',
    term: 'Bullish / Bearish Bias',
    category: 'CONCEPT',
    definition:
      'The direction a pattern has traditionally suggested for the next move. QUORIX derives it from the candle shape and the trend before it, not from whether the candle closed up or down. A bias is a tendency, not a prediction.',
  },
  {
    id: 'gp-preceding-trend',
    term: 'Preceding Trend',
    category: 'CONCEPT',
    definition: `Most patterns only count in the right context. QUORIX treats the ${DEFAULT_CANDLESTICK_CONFIG.trendLookback} bars before a pattern as a trend when price moved at least ${DEFAULT_CANDLESTICK_CONFIG.trendAtrMultiplier === 1.0 ? 'one' : DEFAULT_CANDLESTICK_CONFIG.trendAtrMultiplier} ATR over them; otherwise it is sideways and trend-dependent patterns are not marked.`,
  },
  {
    id: 'gp-closed-bars-only',
    term: 'Closed Bars Only',
    category: 'CONCEPT',
    definition:
      'Patterns are evaluated only on completed candles. The candle still forming is never marked, so markers do not appear and disappear as price ticks.',
  },
  {
    id: 'gp-confirmation',
    term: 'Confirmation',
    category: 'CONCEPT',
    definition:
      'Many patterns are stronger when the next candle moves in the expected direction. QUORIX marks a pattern when its last candle closes, not after confirmation.',
  },
  {
    id: 'gp-atr',
    term: 'ATR (Average True Range)',
    category: 'CONCEPT',
    definition: `The average size of a bar's trading range over ${DEFAULT_CANDLESTICK_CONFIG.atrPeriod} bars. QUORIX uses it to judge whether a move or a candle is large relative to recent volatility.`,
  },
  {
    id: 'gp-pattern-markers',
    term: 'Pattern Markers',
    category: 'CONCEPT',
    definition:
      '▲ below a candle marks a bullish bias, ▼ above a candle marks a bearish bias. A dashed underline spans multi-candle patterns. Informational only, not financial advice.',
  },
];
