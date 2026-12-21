export interface HiloTakeawayBreadthInput {
  newHighs: number;
  newLows: number;
  netNewHighs: number;
}

export interface HiloTakeawayInput {
  evaluatedCount: number;
  isComplete: boolean;
  isMature: boolean;
  intraday: HiloTakeawayBreadthInput | null | undefined;
  closing: HiloTakeawayBreadthInput | null | undefined;
}

export type HiloTakeawayRuleId =
  | '1'
  | '2'
  | '3'
  | '4a'
  | '4b'
  | '5a'
  | '5b'
  | '6a'
  | '6b'
  | '7a'
  | '7b'
  | '8a'
  | '8b'
  | '8c'
  | '8d';

export type HiloTakeawaySentiment = 'BULLISH' | 'BEARISH' | 'MIXED' | 'NEUTRAL';

export type HiloTakeawayDisplayLabel =
  | 'HIGHS DOMINATE'
  | 'HIGHS LEAD'
  | 'LOWS DOMINATE'
  | 'LOWS LEAD'
  | 'BALANCED'
  | 'MIXED'
  | 'LEANS HIGHS'
  | 'LEANS LOWS'
  | 'PARTIAL DATA'
  | 'LIMITED HISTORY'
  | 'UNAVAILABLE';

export interface HiloTakeawayResult {
  ruleId: HiloTakeawayRuleId;
  headline: string;
  supportingSentence: string;
  sentiment: HiloTakeawaySentiment | null;
  displayLabel: HiloTakeawayDisplayLabel;
}

function getDisplayLabelForRule(ruleId: HiloTakeawayRuleId): HiloTakeawayDisplayLabel {
  switch (ruleId) {
    case '1':
      return 'UNAVAILABLE';
    case '2':
      return 'PARTIAL DATA';
    case '3':
      return 'LIMITED HISTORY';
    case '4a':
    case '4b':
      return 'BALANCED';
    case '5a':
    case '5b':
      return 'MIXED';
    case '6a':
      return 'HIGHS DOMINATE';
    case '6b':
      return 'HIGHS LEAD';
    case '7a':
      return 'LOWS DOMINATE';
    case '7b':
      return 'LOWS LEAD';
    case '8a':
    case '8c':
      return 'LEANS HIGHS';
    case '8b':
    case '8d':
      return 'LEANS LOWS';
  }
}

function getSentimentForRule(ruleId: HiloTakeawayRuleId): HiloTakeawaySentiment | null {
  switch (ruleId) {
    case '6a':
    case '6b':
    case '8a':
    case '8c':
      return 'BULLISH';
    case '7a':
    case '7b':
    case '8b':
    case '8d':
      return 'BEARISH';
    case '5a':
    case '5b':
      return 'MIXED';
    case '4a':
    case '4b':
      return 'NEUTRAL';
    case '1':
    case '2':
    case '3':
    default:
      return null;
  }
}

export function formatHiloSessionDate(isoDate: string | null | undefined): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return '—';
  }
  const [y, m, d] = isoDate.split('-');
  return `${m}/${d}/${y}`;
}

function buildSupportingSentence(
  ruleId: HiloTakeawayRuleId,
  closing: HiloTakeawayBreadthInput
): string {
  const highs = closing.newHighs.toLocaleString();
  const lows = closing.newLows.toLocaleString();
  const netAbs = Math.abs(closing.netNewHighs).toLocaleString();

  if (ruleId === '4a' || ruleId === '4b') {
    return `${highs} stocks closed at new 52-week highs and ${lows} closed at new lows.`;
  }
  if (closing.netNewHighs > 0) {
    return `${highs} stocks closed at new 52-week highs, compared with ${lows} at new lows. That is a net of ${netAbs} more new highs.`;
  }
  if (closing.netNewHighs < 0) {
    return `${lows} stocks closed at new 52-week lows, compared with ${highs} at new highs. That is a net of ${netAbs} more new lows.`;
  }
  return `${highs} stocks closed at new 52-week highs and ${lows} closed at new lows.`;
}

export const HILO_BALANCE_BAND = 0.005;
export const HILO_STRONG_DIRECTIONAL = 0.03;
export const HILO_ELEVATED_GROSS = 0.06;

type NetCategory = 'pos' | 'neg' | 'neutral';

function categorizeNet(netRatio: number): NetCategory {
  if (netRatio >= HILO_BALANCE_BAND) return 'pos';
  if (netRatio <= -HILO_BALANCE_BAND) return 'neg';
  return 'neutral';
}

/**
 * Computes the deterministic HILO market-breadth takeaway headline using
 * exact precedence and normalized thresholds.
 */
export function computeHiloTakeaway(input: HiloTakeawayInput): HiloTakeawayResult {
  const { evaluatedCount, isComplete, isMature, intraday, closing } = input;

  if (
    !intraday ||
    !closing ||
    !Number.isFinite(evaluatedCount) ||
    evaluatedCount <= 0 ||
    !Number.isFinite(intraday.netNewHighs) ||
    !Number.isFinite(closing.netNewHighs) ||
    !Number.isFinite(closing.newHighs) ||
    !Number.isFinite(closing.newLows)
  ) {
    return {
      ruleId: '1',
      headline: 'Market breadth data is unavailable.',
      supportingSentence: '',
      sentiment: null,
      displayLabel: getDisplayLabelForRule('1'),
    };
  }

  if (!isComplete) {
    return {
      ruleId: '2',
      headline: 'Data is incomplete, so no market reading is shown.',
      supportingSentence: '',
      sentiment: null,
      displayLabel: getDisplayLabelForRule('2'),
    };
  }

  if (!isMature) {
    return {
      ruleId: '3',
      headline: 'Too few stocks have enough history for a market reading.',
      supportingSentence: '',
      sentiment: null,
      displayLabel: getDisplayLabelForRule('3'),
    };
  }

  const intraRatio = intraday.netNewHighs / evaluatedCount;
  const closeRatio = closing.netNewHighs / evaluatedCount;
  const closeGrossRatio = (closing.newHighs + closing.newLows) / evaluatedCount;

  const intraCat = categorizeNet(intraRatio);
  const closeCat = categorizeNet(closeRatio);

  if (intraCat === 'neutral' && closeCat === 'neutral') {
    const ruleId = closeGrossRatio >= HILO_ELEVATED_GROSS ? '4a' : '4b';
    const headline =
      ruleId === '4a'
        ? 'Many new highs and new lows, in roughly equal numbers.'
        : 'Few stocks stand out: new highs and lows are roughly even.';
    return {
      ruleId,
      headline,
      supportingSentence: buildSupportingSentence(ruleId, closing),
      sentiment: getSentimentForRule(ruleId),
      displayLabel: getDisplayLabelForRule(ruleId),
    };
  }

  if (intraCat === 'pos' && closeCat === 'neg') {
    return {
      ruleId: '5a',
      headline: 'New highs led intraday, but new lows led at the close.',
      supportingSentence: buildSupportingSentence('5a', closing),
      sentiment: getSentimentForRule('5a'),
      displayLabel: getDisplayLabelForRule('5a'),
    };
  }

  if (intraCat === 'neg' && closeCat === 'pos') {
    return {
      ruleId: '5b',
      headline: 'New lows led intraday, but new highs led at the close.',
      supportingSentence: buildSupportingSentence('5b', closing),
      sentiment: getSentimentForRule('5b'),
      displayLabel: getDisplayLabelForRule('5b'),
    };
  }

  if (intraCat === 'pos' && closeCat === 'pos') {
    const ruleId = intraRatio >= HILO_STRONG_DIRECTIONAL && closeRatio >= HILO_STRONG_DIRECTIONAL ? '6a' : '6b';
    const headline = ruleId === '6a' ? 'New highs far outnumber new lows.' : 'New highs outnumber new lows.';
    return {
      ruleId,
      headline,
      supportingSentence: buildSupportingSentence(ruleId, closing),
      sentiment: getSentimentForRule(ruleId),
      displayLabel: getDisplayLabelForRule(ruleId),
    };
  }

  if (intraCat === 'neg' && closeCat === 'neg') {
    const ruleId = intraRatio <= -HILO_STRONG_DIRECTIONAL && closeRatio <= -HILO_STRONG_DIRECTIONAL ? '7a' : '7b';
    const headline = ruleId === '7a' ? 'New lows far outnumber new highs.' : 'New lows outnumber new highs.';
    return {
      ruleId,
      headline,
      supportingSentence: buildSupportingSentence(ruleId, closing),
      sentiment: getSentimentForRule(ruleId),
      displayLabel: getDisplayLabelForRule(ruleId),
    };
  }

  if (intraCat === 'neutral' && closeCat === 'pos') {
    return {
      ruleId: '8a',
      headline: 'New highs led at the close; intraday was roughly even.',
      supportingSentence: buildSupportingSentence('8a', closing),
      sentiment: getSentimentForRule('8a'),
      displayLabel: getDisplayLabelForRule('8a'),
    };
  }

  if (intraCat === 'neutral' && closeCat === 'neg') {
    return {
      ruleId: '8b',
      headline: 'New lows led at the close; intraday was roughly even.',
      supportingSentence: buildSupportingSentence('8b', closing),
      sentiment: getSentimentForRule('8b'),
      displayLabel: getDisplayLabelForRule('8b'),
    };
  }

  if (intraCat === 'pos' && closeCat === 'neutral') {
    return {
      ruleId: '8c',
      headline: 'New highs led intraday; the close was roughly even.',
      supportingSentence: buildSupportingSentence('8c', closing),
      sentiment: getSentimentForRule('8c'),
      displayLabel: getDisplayLabelForRule('8c'),
    };
  }

  return {
    ruleId: '8d',
    headline: 'New lows led intraday; the close was roughly even.',
    supportingSentence: buildSupportingSentence('8d', closing),
    sentiment: getSentimentForRule('8d'),
    displayLabel: getDisplayLabelForRule('8d'),
  };
}
