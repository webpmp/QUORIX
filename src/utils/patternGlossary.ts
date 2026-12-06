import { DEFAULT_CANDLESTICK_CONFIG } from './patternDetection';
import { DEFAULT_STRUCTURAL_CONFIG } from './structuralPatterns';

export interface GpGlossaryEntry {
  id: string;
  term: string;
  definition: string;
  category: 'CANDLESTICK' | 'STRUCTURAL' | 'CONCEPT';
  patternKey?: string; // Links entry to detector pattern key if applicable
}

/**
 * Graph Price (GP) Glossary Terms.
 * Covers candlestick patterns, structural patterns, and core chart/volatility concepts.
 * Numeric thresholds are read directly from DEFAULT_CANDLESTICK_CONFIG and DEFAULT_STRUCTURAL_CONFIG.
 */
export interface NewsGlossaryEntry {
  id: string;
  term: string;
  definition: string;
  category: 'SENTIMENT';
}

/**
 * News Hub (NEWS) Glossary Terms.
 */
export const NEWS_GLOSSARY_TERMS: readonly NewsGlossaryEntry[] = [
  {
    id: 'news-quorix-sentiment',
    term: 'QUORIX SENTIMENT',
    category: 'SENTIMENT',
    definition:
      'A 0–100 market sentiment score (100% ETF-derived, 0% news-weighted) measuring sector and broad-market positioning from constituent ETF price action. Each sector aggregates its proxy ETFs’ 1-day, 5-day, and 1-month returns and relative strength versus SPY, averaged across exposure groups onto a 0–100 scale. Scores >= 58 are classified BULLISH, <= 42 are BEARISH, and 43–57 are NEUTRAL. The accompanying SVG chart plots the 20-trading-day historical ETF-derived consensus series using this same methodology.',
  },
];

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
      "Three consecutive long up candles, each opening within the prior candle's body and closing higher. Shows persistent buying pressure.",
  },
  {
    id: 'gp-three-black-crows',
    term: 'Three Black Crows (Bearish)',
    patternKey: 'three_black_crows',
    category: 'CANDLESTICK',
    definition:
      "Three consecutive long down candles, each opening within the prior candle's body and closing lower. Shows persistent selling pressure.",
  },

  // --- STRUCTURAL PATTERNS ---
  {
    id: 'gp-double-top',
    term: 'Double Top (Bearish)',
    patternKey: 'double_top',
    category: 'STRUCTURAL',
    definition: `Two swing highs near the same price (within ${DEFAULT_STRUCTURAL_CONFIG.levelToleranceAtr} ATR), at least ${DEFAULT_STRUCTURAL_CONFIG.minBarsBetween} bars apart after an advance, with an intervening trough at least ${DEFAULT_STRUCTURAL_CONFIG.minDepthAtr} ATR deep. Confirms when a closed candle finishes below the neckline.`,
  },
  {
    id: 'gp-double-bottom',
    term: 'Double Bottom (Bullish)',
    patternKey: 'double_bottom',
    category: 'STRUCTURAL',
    definition: `Two swing lows near the same price (within ${DEFAULT_STRUCTURAL_CONFIG.levelToleranceAtr} ATR), at least ${DEFAULT_STRUCTURAL_CONFIG.minBarsBetween} bars apart after a decline, with an intervening peak at least ${DEFAULT_STRUCTURAL_CONFIG.minDepthAtr} ATR high. Confirms when a closed candle finishes above the neckline.`,
  },
  {
    id: 'gp-triple-top',
    term: 'Triple Top (Bearish)',
    patternKey: 'triple_top',
    category: 'STRUCTURAL',
    definition: `Three swing highs near the same resistance level (within ${DEFAULT_STRUCTURAL_CONFIG.levelToleranceAtr} ATR), each at least ${DEFAULT_STRUCTURAL_CONFIG.minBarsBetween} bars apart after an advance, separated by two troughs at least ${DEFAULT_STRUCTURAL_CONFIG.minDepthAtr} ATR deep. Confirms on a close below the neckline.`,
  },
  {
    id: 'gp-triple-bottom',
    term: 'Triple Bottom (Bullish)',
    patternKey: 'triple_bottom',
    category: 'STRUCTURAL',
    definition: `Three swing lows near the same support level (within ${DEFAULT_STRUCTURAL_CONFIG.levelToleranceAtr} ATR), each at least ${DEFAULT_STRUCTURAL_CONFIG.minBarsBetween} bars apart after a decline, separated by two peaks at least ${DEFAULT_STRUCTURAL_CONFIG.minDepthAtr} ATR high. Confirms on a close above the neckline.`,
  },
  {
    id: 'gp-head-and-shoulders',
    term: 'Head and Shoulders (Bearish)',
    patternKey: 'head_and_shoulders',
    category: 'STRUCTURAL',
    definition: `After an advance, three peaks where the middle peak (head) rises at least ${DEFAULT_STRUCTURAL_CONFIG.headMinExcessAtr} ATR above both shoulders and the shoulders sit within ${Math.round(DEFAULT_STRUCTURAL_CONFIG.shoulderMaxDiffFraction * 100)}% of head height. Confirms on a close below the neckline linking the two troughs.`,
  },
  {
    id: 'gp-inverse-head-and-shoulders',
    term: 'Inverse Head and Shoulders (Bullish)',
    patternKey: 'inverse_head_and_shoulders',
    category: 'STRUCTURAL',
    definition: `After a decline, three troughs where the middle trough (head) extends at least ${DEFAULT_STRUCTURAL_CONFIG.headMinExcessAtr} ATR below both shoulders and the shoulders sit within ${Math.round(DEFAULT_STRUCTURAL_CONFIG.shoulderMaxDiffFraction * 100)}% of head height. Confirms on a close above the neckline linking the two peaks.`,
  },
  {
    id: 'gp-rectangle',
    term: 'Rectangle (Neutral / Breakout)',
    patternKey: 'rectangle',
    category: 'STRUCTURAL',
    definition: `A horizontal trading range with at least two touches on resistance and two on support (within ${DEFAULT_STRUCTURAL_CONFIG.levelToleranceAtr} ATR), at least ${DEFAULT_STRUCTURAL_CONFIG.minRectangleBars} bars wide and ${DEFAULT_STRUCTURAL_CONFIG.minRectangleHeightAtr} ATR tall. Neutral while forming; bias follows a closing breakout.`,
  },
  {
    id: 'gp-ascending-triangle',
    term: 'Ascending Triangle (Bullish)',
    patternKey: 'ascending_triangle',
    category: 'STRUCTURAL',
    definition: `Converging consolidation (${DEFAULT_STRUCTURAL_CONFIG.trendlineMinSpanBars} to ${DEFAULT_STRUCTURAL_CONFIG.trendlineMaxSpanBars} bars) with a flat upper line (drift within ${DEFAULT_STRUCTURAL_CONFIG.flatDriftAtr} ATR) and rising lower line. Confirms on a close above resistance; a close below support invalidates it.`,
  },
  {
    id: 'gp-descending-triangle',
    term: 'Descending Triangle (Bearish)',
    patternKey: 'descending_triangle',
    category: 'STRUCTURAL',
    definition: `Converging consolidation (${DEFAULT_STRUCTURAL_CONFIG.trendlineMinSpanBars} to ${DEFAULT_STRUCTURAL_CONFIG.trendlineMaxSpanBars} bars) with a flat lower line (drift within ${DEFAULT_STRUCTURAL_CONFIG.flatDriftAtr} ATR) and falling upper line. Confirms on a close below support; a close above resistance invalidates it.`,
  },
  {
    id: 'gp-symmetrical-triangle',
    term: 'Symmetrical Triangle (Neutral / Breakout)',
    patternKey: 'symmetrical_triangle',
    category: 'STRUCTURAL',
    definition: `Converging consolidation (${DEFAULT_STRUCTURAL_CONFIG.trendlineMinSpanBars} to ${DEFAULT_STRUCTURAL_CONFIG.trendlineMaxSpanBars} bars) with a falling upper line and rising lower line. Neutral while forming; sentiment follows the closing breakout direction.`,
  },
  {
    id: 'gp-rising-wedge',
    term: 'Rising Wedge (Bearish)',
    patternKey: 'rising_wedge',
    category: 'STRUCTURAL',
    definition: `Converging upward-sloping boundaries (${DEFAULT_STRUCTURAL_CONFIG.trendlineMinSpanBars} to ${DEFAULT_STRUCTURAL_CONFIG.trendlineMaxSpanBars} bars) where support rises steeper than resistance. Confirms on a close below support; a close above resistance invalidates it.`,
  },
  {
    id: 'gp-falling-wedge',
    term: 'Falling Wedge (Bullish)',
    patternKey: 'falling_wedge',
    category: 'STRUCTURAL',
    definition: `Converging downward-sloping boundaries (${DEFAULT_STRUCTURAL_CONFIG.trendlineMinSpanBars} to ${DEFAULT_STRUCTURAL_CONFIG.trendlineMaxSpanBars} bars) where resistance falls steeper than support. Confirms on a close above resistance; a close below support invalidates it.`,
  },
  {
    id: 'gp-broadening',
    term: 'Broadening Formation / Megaphone (Neutral / Breakout)',
    patternKey: 'broadening',
    category: 'STRUCTURAL',
    definition: `Diverging range (${DEFAULT_STRUCTURAL_CONFIG.trendlineMinSpanBars} to ${DEFAULT_STRUCTURAL_CONFIG.trendlineMaxSpanBars} bars) with a rising upper line and falling lower line, at least two touches per side. Neutral while forming; sentiment follows the closing breakout.`,
  },
  {
    id: 'gp-bull-flag',
    term: 'Bull Flag (Bullish)',
    patternKey: 'bull_flag',
    category: 'STRUCTURAL',
    definition: `A sharp upward flagpole followed by a parallel flat or downward channel (${DEFAULT_STRUCTURAL_CONFIG.flagMinSpanBars} to ${DEFAULT_STRUCTURAL_CONFIG.flagMaxSpanBars} bars) retracing at most ${Math.round(DEFAULT_STRUCTURAL_CONFIG.flagMaxRetracement * 100)}% of the pole. Confirms on a close above the channel.`,
  },
  {
    id: 'gp-bear-flag',
    term: 'Bear Flag (Bearish)',
    patternKey: 'bear_flag',
    category: 'STRUCTURAL',
    definition: `A sharp downward flagpole followed by a parallel flat or upward channel (${DEFAULT_STRUCTURAL_CONFIG.flagMinSpanBars} to ${DEFAULT_STRUCTURAL_CONFIG.flagMaxSpanBars} bars) retracing at most ${Math.round(DEFAULT_STRUCTURAL_CONFIG.flagMaxRetracement * 100)}% of the pole. Confirms on a close below the channel.`,
  },
  {
    id: 'gp-pennant',
    term: 'Pennant (Continuation)',
    patternKey: 'pennant',
    category: 'STRUCTURAL',
    definition: `A sharp flagpole followed by a small converging triangle (${DEFAULT_STRUCTURAL_CONFIG.flagMinSpanBars} to ${DEFAULT_STRUCTURAL_CONFIG.pennantMaxSpanBars} bars) retracing at most ${Math.round(DEFAULT_STRUCTURAL_CONFIG.flagMaxRetracement * 100)}% of the pole. Sentiment follows the pole and confirms on a closing breakout.`,
  },
  {
    id: 'gp-two-b-top',
    term: '2B Top (Bearish)',
    patternKey: 'two_b_top',
    category: 'STRUCTURAL',
    definition:
      'A quick poke or wick above a prior confirmed swing high followed by an immediate close back below that level within a few bars. Unlike a Bull Trap, a 2B does not require a sustained breakout close beyond resistance.',
  },
  {
    id: 'gp-two-b-bottom',
    term: '2B Bottom (Bullish)',
    patternKey: 'two_b_bottom',
    category: 'STRUCTURAL',
    definition:
      'A quick poke or wick below a prior confirmed swing low followed by an immediate close back above that level within a few bars. Unlike a Bear Trap, a 2B does not require a sustained breakdown close below support.',
  },
  {
    id: 'gp-bull-trap',
    term: 'Bull Trap (Bearish)',
    patternKey: 'bull_trap',
    category: 'STRUCTURAL',
    definition:
      'Price breaks and closes above a prior confirmed swing high (resistance), then fails and closes back below that level within a short window, trapping breakout buyers.',
  },
  {
    id: 'gp-bear-trap',
    term: 'Bear Trap (Bullish)',
    patternKey: 'bear_trap',
    category: 'STRUCTURAL',
    definition:
      'Price breaks and closes below a prior confirmed swing low (support), then fails and closes back above that level within a short window, trapping breakdown sellers.',
  },
  {
    id: 'gp-island-reversal-top',
    term: 'Island Reversal Top (Bearish)',
    patternKey: 'island_reversal_top',
    category: 'STRUCTURAL',
    definition:
      'On daily views (3M/6M/1Y), price gaps up above the prior high, trades in an isolated 1-5 bar cluster, and then gaps down below the island low, signaling an abrupt bearish reversal.',
  },
  {
    id: 'gp-island-reversal-bottom',
    term: 'Island Reversal Bottom (Bullish)',
    patternKey: 'island_reversal_bottom',
    category: 'STRUCTURAL',
    definition:
      'On daily views (3M/6M/1Y), price gaps down below the prior low, trades in an isolated 1-5 bar cluster, and then gaps up above the island high, signaling an abrupt bullish reversal.',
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
      'Many patterns are stronger when the next candle moves in the expected direction. QUORIX marks a candlestick pattern when its last candle closes, and marks structural patterns as Confirmed once a closed bar breaks the neckline or boundary.',
  },
  {
    id: 'gp-atr',
    term: 'ATR (Average True Range)',
    category: 'CONCEPT',
    definition: `The average size of a bar's trading range over ${DEFAULT_CANDLESTICK_CONFIG.atrPeriod} bars. QUORIX uses it to judge whether a move, swing, or candle is large relative to recent volatility.`,
  },
  {
    id: 'gp-pattern-markers',
    term: 'Pattern Markers',
    category: 'CONCEPT',
    definition:
      '▲ below a candle marks a bullish bias, ▼ above a candle marks a bearish bias. Dots mark structural pivots and dashed lines mark necklines, range boundaries, or multi-candle spans. Candlestick patterns appear on views with wider candles. Informational only, not financial advice.',
  },
  {
    id: 'gp-pivot',
    term: 'Pivot (Swing High/Low)',
    category: 'CONCEPT',
    definition: `A closed bar whose high is the highest (or low is the lowest) across ${DEFAULT_STRUCTURAL_CONFIG.pivotStrength} closed bars on each side, with a swing of at least ${DEFAULT_STRUCTURAL_CONFIG.minSwingAtr} ATR from the prior opposite pivot. A pivot is only available after those ${DEFAULT_STRUCTURAL_CONFIG.pivotStrength} following bars close.`,
  },
  {
    id: 'gp-neckline',
    term: 'Neckline',
    category: 'CONCEPT',
    definition:
      'The support or resistance line connecting the intervening pivot(s) between the peaks or troughs of a Double, Triple, or Head and Shoulders pattern. Necklines can be horizontal or sloped.',
  },
  {
    id: 'gp-forming-vs-confirmed',
    term: 'Forming vs Confirmed',
    category: 'CONCEPT',
    definition:
      'A structural pattern is Forming once all of its key pivots have closed, and becomes Confirmed only when a later completed candle closes beyond its neckline or range boundary.',
  },
  {
    id: 'gp-breakout',
    term: 'Breakout',
    category: 'CONCEPT',
    definition:
      'A completed candle closing beyond a structural neckline, resistance, or support level. Wicks that briefly cross and pull back before the close do not confirm a breakout.',
  },
  {
    id: 'gp-trendline',
    term: 'Trendline',
    category: 'CONCEPT',
    definition: `A straight boundary fitted through at least two swing highs or two swing lows, with every pivot within ${DEFAULT_STRUCTURAL_CONFIG.levelToleranceAtr} ATR and no interior close breaching it. Slope is classified as flat when net drift over the span is within ${DEFAULT_STRUCTURAL_CONFIG.flatDriftAtr} ATR.`,
  },
  {
    id: 'gp-convergence-apex',
    term: 'Convergence / Apex',
    category: 'CONCEPT',
    definition: `Converging patterns narrow to at most ${Math.round(DEFAULT_STRUCTURAL_CONFIG.convergenceRatio * 100)}% of their starting width (minimum ${DEFAULT_STRUCTURAL_CONFIG.minWidthAtr} ATR) and meet at an apex ahead of the last pivot. Patterns past ${Math.round(DEFAULT_STRUCTURAL_CONFIG.maxApexProgress * 100)}% of the distance to the apex expire.`,
  },
  {
    id: 'gp-flagpole',
    term: 'Flagpole',
    category: 'CONCEPT',
    definition: `A sharp impulse move of at least ${DEFAULT_STRUCTURAL_CONFIG.flagpoleMinAtr} ATR within at most ${DEFAULT_STRUCTURAL_CONFIG.flagpoleMaxBars} bars ending right where a flag or pennant consolidation begins.`,
  },
];
