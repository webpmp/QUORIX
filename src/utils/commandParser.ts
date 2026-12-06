import { normalizeCurrencyCode } from './fxAnalytics';
import { normalizeEcoCategory } from './ecoReleaseFilter';

export interface CommandDefinition {
  code: string;
  name: string;
  desc: string;
  category: 'Tools' | 'Information' | 'Equities' | 'Macro';
  aliases?: string[];
  hideInSidebar?: boolean;
}

export const COMMAND_DEFINITIONS: CommandDefinition[] = [
  { code: 'ASK', name: 'ASK QUORIX', desc: 'Consult AI analyst', category: 'Tools', aliases: ['BWRITE', 'AI', 'QI'] },
  { code: 'NEWS', name: 'NEWS HUB', desc: 'Real-time grounding', category: 'Information', aliases: ['NEWS'] },
  { code: 'QTV', name: 'QUORIX TV', desc: 'Live market video feeds', category: 'Information', hideInSidebar: true },
  { code: 'GP', name: 'GRAPH PRICE', desc: 'Candlestick / Vol Chart', category: 'Equities', aliases: ['GRAPH', 'CHART'] },
  { code: 'CORR', name: 'CORRELATION ANALYZER', desc: 'Correlation & portfolio analysis', category: 'Equities', aliases: ['CORRELATION'] },
  { code: 'PRM', name: 'PORTFOLIO RISK MONITOR', desc: 'Exposure, risk & stress tests', category: 'Equities', aliases: ['RISK'] },
  { code: 'HP', name: 'HISTORICAL PRICING', desc: 'Price Archive table', category: 'Equities', aliases: ['HISTORICAL', 'PRICING'] },
  { code: 'DES', name: 'SECURITY ANALYTICS', desc: 'Core Info & Bio', category: 'Equities', aliases: ['ANALYTICS', 'SECURITY'] },
  { code: 'ANR', name: 'ANALYST RECS', desc: 'Consensus estimates', category: 'Equities', aliases: ['ANALYST', 'RECS', 'RECOMMENDATIONS'] },
  { code: 'UA', name: 'UNUSUAL ACTIVITY', desc: 'Market momentum & vol scanner', category: 'Equities', aliases: ['UNUSUAL ACTIVITY', 'UNUSUAL', 'ACTIVITY SCANNER', 'SCANNER'] },
  { code: 'INST', name: 'INSTITUTIONAL ACTIVITY', desc: '13F Holdings & Accumulation', category: 'Equities', aliases: ['13F', 'INSTITUTIONAL', 'ACTIVITY'] },
  { code: 'CON', name: 'CONGRESSIONAL TRADING', desc: 'House member trades filter', category: 'Equities', hideInSidebar: true },
  { code: 'FND', name: 'FUNDAMENTALS', desc: 'DES Financial Health & Cash Flow', category: 'Equities', hideInSidebar: true, aliases: ['FUNDAMENTALS'] },
  { code: 'SCR', name: 'STOCK SCREENER', desc: 'Quality Growth stock screener rankings', category: 'Equities', aliases: ['SCREENER'] },
  { code: 'CRNC', name: 'CURRENCIES (FX)', desc: 'Foreign Exchange Rates', category: 'Macro', aliases: ['CURRENCIES', 'FX', 'FOREX'] },
  { code: 'ECO', name: 'ECONOMIC INDICATOR', desc: 'FRED Macro & Calendar', category: 'Macro', aliases: ['ECONOMIC', 'INDICATOR', 'MACRO', 'FRED'] },
  { code: 'POLY', name: 'POLYMARKET SCREENER', desc: 'Predictive market arbitrage', category: 'Macro', aliases: ['POLYMARKET', 'PREDICTIONS', 'PREDICTION'] },
  { code: 'SETT', name: 'SYSTEM SETTINGS', desc: 'Configure API Keys', category: 'Tools', aliases: ['SETTINGS', 'CONFIG', 'KEYS'] },
  { code: 'HELP', name: 'USER MANUAL', desc: 'Syntax reference guide', category: 'Tools', aliases: ['HLP', 'MANUAL'] }
];

export function normalizeCommandLookupKey(str: string): string {
  return str
    .toUpperCase()
    .replace(/[()]/g, ' ')
    .replace(/[^A-Z0-9\s]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

// Map of normalized phrase -> screen code (e.g. "GRAPH PRICE" -> "GP")
export const COMMAND_ALIAS_MAP: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const cmd of COMMAND_DEFINITIONS) {
    const code = cmd.code;
    map[normalizeCommandLookupKey(code)] = code;
    map[normalizeCommandLookupKey(cmd.name)] = code;

    // Also strip parentheses from name if any (e.g. "CURRENCIES (FX)" -> "CURRENCIES FX" and "CURRENCIES")
    const cleanName = cmd.name.replace(/\(.*?\)/g, '').trim();
    if (cleanName) {
      map[normalizeCommandLookupKey(cleanName)] = code;
    }

    if (cmd.aliases) {
      for (const alias of cmd.aliases) {
        map[normalizeCommandLookupKey(alias)] = code;
      }
    }
  }
  return map;
})();

export const SORTED_ALIAS_KEYS: string[] = Object.keys(COMMAND_ALIAS_MAP).sort(
  (a, b) => b.length - a.length
);

export interface RecognizedCommandPrefix {
  isMatch: boolean;
  prefix: string;
  remainder: string;
  commandCode: string;
}

/**
 * Parses the raw input to check if it begins with a recognized command or alias.
 * Preserves the exact user casing and whitespace of both the command and remainder.
 */
export function extractRecognizedCommandPrefix(rawInput: string): RecognizedCommandPrefix | null {
  if (!rawInput) return null;

  // We look for a match at the beginning of rawInput
  // Case-insensitive comparison against SORTED_ALIAS_KEYS
  for (const alias of SORTED_ALIAS_KEYS) {
    // Check if rawInput starts with alias followed by space or end-of-string
    if (rawInput.length >= alias.length) {
      const candidate = rawInput.slice(0, alias.length);
      const normalizedCandidate = normalizeCommandLookupKey(candidate);
      if (normalizedCandidate === alias) {
        // Must either be exact length or followed by whitespace
        if (rawInput.length === alias.length) {
          return {
            isMatch: true,
            prefix: candidate,
            remainder: '',
            commandCode: COMMAND_ALIAS_MAP[alias],
          };
        } else if (/\s/.test(rawInput[alias.length])) {
          return {
            isMatch: true,
            prefix: candidate,
            remainder: rawInput.slice(alias.length),
            commandCode: COMMAND_ALIAS_MAP[alias],
          };
        }
      }
    }
  }

  return null;
}

export type ParsedCommandResult =
  | { type: 'SCREEN'; screen: string; subTab?: string; ticker?: undefined; prompt?: undefined; error?: undefined; politician?: undefined; tickers?: undefined }
  | { type: 'TICKER_SCREEN'; screen: string; ticker: string; subTab?: string; prompt?: undefined; error?: undefined; politician?: undefined; tickers?: string[] }
  | { type: 'CONGRESS_SEARCH'; politician: string; screen?: undefined; ticker?: undefined; prompt?: undefined; error?: undefined; tickers?: undefined }
  | { type: 'INVALID_COMMAND'; screen: string; error: string; ticker?: undefined; prompt?: undefined; politician?: undefined; tickers?: undefined }
  | { type: 'AI_QUERY'; prompt: string; screen?: undefined; ticker?: undefined; error?: undefined; politician?: undefined; tickers?: undefined };

const TICKER_CMD_RE = /^(?:[A-Z]{1,5}(?:[.-][A-Z0-9]{1,4})?|[0-9]{3,5}\.[A-Z]{1,3})$/;

export function formatCommandInput(codeOrPhrase: string): string {
  const trimmed = (codeOrPhrase || '').trim();
  if (!trimmed) return '';
  return `${trimmed} `;
}

/**
 * When a terminal input containing a bare recognized command (no trailing space)
 * is focused, returns the command with a single trailing space and the cursor
 * position immediately after that space. Returns null if no change is needed.
 */
export function getCommandFocusSpacingUpdate(
  rawInput: string
): { nextValue: string; cursorPosition: number } | null {
  const prefixMatch = extractRecognizedCommandPrefix(rawInput);
  if (!prefixMatch || !prefixMatch.isMatch) return null;
  if (prefixMatch.remainder.length > 0) return null;

  const nextValue = `${prefixMatch.prefix} `;
  return {
    nextValue,
    cursorPosition: nextValue.length,
  };
}

/**
 * Returns the index of the autocomplete suggestion whose symbol exactly matches
 * the normalized ticker query, or -1 if no exact match exists.
 */
export function findExactTickerSuggestionIndex(
  suggestions: readonly { symbol: string }[],
  rawQuery: string
): number {
  const normalizedQuery = (rawQuery || '').trim().toUpperCase();
  if (!normalizedQuery) return -1;
  return suggestions.findIndex(
    (item) => (item.symbol || '').trim().toUpperCase() === normalizedQuery
  );
}

export function parseCommandLineInput(rawInput: string): ParsedCommandResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { type: 'SCREEN', screen: 'GP' };
  }

  // Global command: CON [politician name]
  // Directly opens Institutional Activity Monitor -> CONGRESS tab with politician search query.
  // When no politician name is provided (e.g. "CON"), opens CONGRESS tab with empty filter (all politicians).
  if (/^CON\b/i.test(trimmed)) {
    const rawRemainder = trimmed.slice(3).trim();
    return {
      type: 'CONGRESS_SEARCH',
      politician: rawRemainder,
    };
  }

  const normalized = normalizeCommandLookupKey(trimmed);

  // 1. Direct match for multi-word or single-word command names/aliases (e.g. "GRAPH PRICE", "PORTFOLIO RISK MONITOR", "ASK")
  if (COMMAND_ALIAS_MAP[normalized]) {
    const matchedScreen = COMMAND_ALIAS_MAP[normalized];
    if (normalized === 'FND' || normalized === 'FUNDAMENTALS') {
      return {
        type: 'SCREEN',
        screen: 'DES',
        subTab: 'FUNDAMENTALS',
      };
    }
    return {
      type: 'SCREEN',
      screen: matchedScreen,
    };
  }

  // 1.2 Dedicated handler for FND (DES Fundamentals) commands:
  // e.g. "FND AAPL" or "AAPL FND"
  for (const fndAlias of ['FND', 'FUNDAMENTALS']) {
    if (normalized.startsWith(fndAlias + ' ')) {
      const remainder = normalized.slice(fndAlias.length + 1).trim();
      if (remainder && remainder.split(' ').length === 1 && TICKER_CMD_RE.test(remainder)) {
        return {
          type: 'TICKER_SCREEN',
          ticker: remainder,
          screen: 'DES',
          subTab: 'FUNDAMENTALS',
        };
      }
    }
    if (normalized.endsWith(' ' + fndAlias)) {
      const remainder = normalized.slice(0, normalized.length - fndAlias.length - 1).trim();
      if (remainder && remainder.split(' ').length === 1 && TICKER_CMD_RE.test(remainder)) {
        return {
          type: 'TICKER_SCREEN',
          ticker: remainder,
          screen: 'DES',
          subTab: 'FUNDAMENTALS',
        };
      }
    }
  }

  // Special match for Currencies commands: "CRNC <CURRENCY_ALIAS_OR_CODE>" or "<CURRENCY_ALIAS_OR_CODE> CRNC"
  // Handles multi-word currency aliases like "CRNC BRITISH POUND" or "CRNC SWISS FRANC"
  for (const crncAlias of ['CRNC', 'CURRENCIES FX', 'CURRENCIES', 'FX', 'FOREX']) {
    if (normalized.startsWith(crncAlias + ' ')) {
      const remainder = normalized.slice(crncAlias.length + 1).trim();
      const resolvedCurr = normalizeCurrencyCode(remainder);
      if (resolvedCurr) {
        return {
          type: 'TICKER_SCREEN',
          ticker: resolvedCurr,
          screen: 'CRNC',
        };
      }
    }
    if (normalized.endsWith(' ' + crncAlias)) {
      const remainder = normalized.slice(0, normalized.length - crncAlias.length - 1).trim();
      const resolvedCurr = normalizeCurrencyCode(remainder);
      if (resolvedCurr) {
        return {
          type: 'TICKER_SCREEN',
          ticker: resolvedCurr,
          screen: 'CRNC',
        };
      }
    }
  }

  // 1.5 Dedicated handler for ECO (Economic Indicator) release categories:
  // Commands like "ECO CPI", "ECO FOMC", "ECO CLAIMS", etc.
  const ECO_ALIASES = ['ECONOMIC INDICATOR', 'ECONOMIC', 'INDICATOR', 'MACRO', 'FRED', 'ECO'];
  for (const ecoAlias of ECO_ALIASES) {
    if (normalized === ecoAlias) {
      return {
        type: 'SCREEN',
        screen: 'ECO',
      };
    }
    if (normalized.startsWith(ecoAlias + ' ')) {
      const remainder = normalized.slice(ecoAlias.length + 1).trim();
      if (remainder) {
        const cat = normalizeEcoCategory(remainder);
        if (cat) {
          return {
            type: 'TICKER_SCREEN',
            ticker: cat,
            screen: 'ECO',
          };
        } else {
          return {
            type: 'INVALID_COMMAND',
            screen: 'ECO',
            error: `Unrecognized release category: "${remainder}". Valid categories: CPI, PPI, PCE, FOMC, GDP, NFP, CLAIMS, JOLTS, RETAIL, DURABLE, INDPRO, HOUSING, SOFR, RATES, VIX.`,
          };
        }
      }
    }
  }

  // 1.6 Dedicated handler for NEWS commands with single or multiple ticker symbols:
  // e.g. "NEWS BTC", "NEWS BTC NVDA", "NEWS BTC NVDA AMD", "NEWS HUB BTC NVDA"
  const NEWS_ALIASES = ['NEWS HUB', 'NEWS'];
  for (const newsAlias of NEWS_ALIASES) {
    if (normalized === newsAlias) {
      return {
        type: 'SCREEN',
        screen: 'NEWS',
      };
    }
    if (normalized.startsWith(newsAlias + ' ')) {
      const remainder = normalized.slice(newsAlias.length + 1).trim();
      if (remainder) {
        const tokens = remainder.split(/\s+/).filter(Boolean);
        const validTickers = tokens.filter((t) => TICKER_CMD_RE.test(t));
        // If all tokens are valid tickers, parse as multi/single ticker NEWS command
        if (validTickers.length > 0 && validTickers.length === tokens.length) {
          const uniqueTickers = Array.from(new Set(validTickers));
          return {
            type: 'TICKER_SCREEN',
            screen: 'NEWS',
            ticker: uniqueTickers[0],
            ...(uniqueTickers.length > 1 ? { tickers: uniqueTickers } : {}),
          };
        }
      }
    }
  }

  // 2. Multi-word and single-word command matching with ticker:
  // Check if phrase matches `<TICKER> <COMMAND>` or `<COMMAND> <TICKER>`
  for (const alias of SORTED_ALIAS_KEYS) {
    const screen = COMMAND_ALIAS_MAP[alias];
    const wordsInAlias = alias.split(' ').length;

    // Pattern 1: `<TICKER> <ALIAS>` (e.g., "AAPL GRAPH PRICE", "AAPL GP", "AAPL ASK")
    if (normalized.endsWith(' ' + alias)) {
      const remainder = normalized.slice(0, normalized.length - alias.length - 1).trim();
      // Ensure remainder is a single token formatted like a ticker
      if (remainder && remainder.split(' ').length === 1 && TICKER_CMD_RE.test(remainder)) {
        return {
          type: 'TICKER_SCREEN',
          ticker: remainder,
          screen,
        };
      }
    }

    // Pattern 2: `<ALIAS> <TICKER>` (e.g., "GRAPH PRICE AAPL", "GP AAPL", "ASK AAPL")
    if (normalized.startsWith(alias + ' ')) {
      const remainder = normalized.slice(alias.length + 1).trim();
      if (remainder && remainder.split(' ').length === 1 && TICKER_CMD_RE.test(remainder)) {
        return {
          type: 'TICKER_SCREEN',
          ticker: remainder,
          screen,
        };
      }
    }
  }

  // 3. Fallback: Check if input is a single ticker alone (e.g. "AAPL")
  const tokens = normalized.split(/\s+/);
  if (tokens.length === 1 && TICKER_CMD_RE.test(tokens[0])) {
    return {
      type: 'TICKER_SCREEN',
      ticker: tokens[0],
      screen: 'GP',
    };
  }

  // 4. Default: Conversational AI analyst prompt
  return {
    type: 'AI_QUERY',
    prompt: trimmed,
  };
}
