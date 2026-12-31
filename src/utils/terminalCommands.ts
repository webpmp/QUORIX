export type CommandArgumentSpec = 'none' | 'ticker' | 'optional_ticker' | 'free_text';

export interface TerminalCommandEntry {
  code: string;
  name: string;
  description: string;
  category: 'Tools' | 'Information' | 'Equities' | 'Macro';
  aliases: string[];
  argumentSpec: CommandArgumentSpec;
  collidesWithTicker?: string;
  hideInSidebar?: boolean;
}

/**
 * Single source of truth for all QUORIX terminal commands.
 * Adding a new command requires editing only this registry (and regenerating docs/TERMINAL_COMMANDS.md).
 */
export const TERMINAL_COMMANDS: TerminalCommandEntry[] = [
  {
    code: 'ASK',
    name: 'ASK QUORIX',
    description: 'Consult AI analyst',
    category: 'Tools',
    aliases: ['BWRITE', 'AI', 'QI'],
    argumentSpec: 'free_text',
    collidesWithTicker: 'AI (C3.ai Inc., NYSE)',
  },
  {
    code: 'NEWS',
    name: 'NEWS HUB',
    description: 'Real-time grounding',
    category: 'Information',
    aliases: [],
    argumentSpec: 'optional_ticker',
  },
  {
    code: 'QTV',
    name: 'QUORIX TV',
    description: 'Live market video feeds',
    category: 'Information',
    aliases: [],
    argumentSpec: 'optional_ticker',
    hideInSidebar: true,
  },
  {
    code: 'GP',
    name: 'GRAPH PRICE',
    description: 'Candlestick / Vol Chart',
    category: 'Equities',
    aliases: ['GRAPH', 'CHART'],
    argumentSpec: 'optional_ticker',
    collidesWithTicker: 'Use $GP for Granite Point Mortgage Trust',
  },
  {
    code: 'CORR',
    name: 'CORRELATION ANALYZER',
    description: 'Correlation & portfolio analysis',
    category: 'Equities',
    aliases: ['CORRELATION'],
    argumentSpec: 'optional_ticker',
  },
  {
    code: 'PRM',
    name: 'PORTFOLIO RISK MONITOR',
    description: 'Exposure, risk & stress tests',
    category: 'Equities',
    aliases: ['RISK'],
    argumentSpec: 'none',
    collidesWithTicker: 'Use $PRM for Perimeter Solutions',
  },
  {
    code: 'HP',
    name: 'HISTORICAL PRICING',
    description: 'Price Archive table',
    category: 'Equities',
    aliases: ['HISTORICAL', 'PRICING'],
    argumentSpec: 'optional_ticker',
    collidesWithTicker: 'HP (HP Inc., NYSE)',
  },
  {
    code: 'DES',
    name: 'SECURITY ANALYTICS',
    description: 'Core Info & Bio',
    category: 'Equities',
    aliases: ['ANALYTICS', 'SECURITY'],
    argumentSpec: 'optional_ticker',
    collidesWithTicker: 'Use $DES for Despegar.com',
  },
  {
    code: 'ANR',
    name: 'ANALYST RECS',
    description: 'Consensus estimates',
    category: 'Equities',
    aliases: ['ANALYST', 'RECS', 'RECOMMENDATIONS'],
    argumentSpec: 'optional_ticker',
    collidesWithTicker: 'Use $RECS for RECS',
  },
  {
    code: 'UA',
    name: 'UNUSUAL ACTIVITY',
    description: 'Market momentum & vol scanner',
    category: 'Equities',
    aliases: ['UNUSUAL', 'ACTIVITY SCANNER', 'SCANNER'],
    argumentSpec: 'optional_ticker',
    collidesWithTicker: 'UA (Under Armour Inc., NYSE)',
  },
  {
    code: 'HILO',
    name: 'MARKET HIGHS & LOWS',
    description: '52-week highs, lows & breadth',
    category: 'Equities',
    aliases: ['HIGHS', 'LOWS', 'BREADTH'],
    argumentSpec: 'none',
  },
  {
    code: 'INST',
    name: 'INSTITUTIONAL ACTIVITY',
    description: '13F Holdings & Accumulation',
    category: 'Equities',
    aliases: ['13F', 'INSTITUTIONAL', 'ACTIVITY'],
    argumentSpec: 'optional_ticker',
  },
  {
    code: 'OPTIONS',
    name: 'OPTIONS CHAIN',
    description: 'Option chain, IV skew & term structure',
    category: 'Equities',
    aliases: ['OMON'],
    argumentSpec: 'optional_ticker',
  },
  {
    code: 'CON',
    name: 'CONGRESSIONAL TRADING',
    description: 'House member trades filter',
    category: 'Equities',
    aliases: [],
    argumentSpec: 'free_text',
    collidesWithTicker: 'Use $CON for CON',
    hideInSidebar: true,
  },
  {
    code: 'FND',
    name: 'FUNDAMENTALS',
    description: 'DES Financial Health & Cash Flow',
    category: 'Equities',
    aliases: ['FUNDAMENTALS'],
    argumentSpec: 'optional_ticker',
    collidesWithTicker: 'Use $FND for FND',
    hideInSidebar: true,
  },
  {
    code: 'SCR',
    name: 'STOCK SCREENER',
    description: 'Quality Growth stock screener rankings',
    category: 'Equities',
    aliases: ['SCREENER'],
    argumentSpec: 'none',
  },
  {
    code: 'CRNC',
    name: 'CURRENCIES (FX)',
    description: 'Foreign Exchange Rates',
    category: 'Macro',
    aliases: ['CURRENCIES', 'FX', 'FOREX'],
    argumentSpec: 'optional_ticker',
    collidesWithTicker: 'Use $CRNC for Cerence Inc.',
  },
  {
    code: 'ECO',
    name: 'ECONOMIC INDICATOR',
    description: 'FRED Macro & Calendar',
    category: 'Macro',
    aliases: ['ECONOMIC', 'INDICATOR', 'MACRO', 'FRED'],
    argumentSpec: 'optional_ticker',
    collidesWithTicker: 'Use $ECO for ECO',
  },
  {
    code: 'POLY',
    name: 'POLYMARKET SCREENER',
    description: 'Predictive market arbitrage',
    category: 'Macro',
    aliases: ['POLYMARKET', 'PREDICTIONS', 'PREDICTION'],
    argumentSpec: 'optional_ticker',
  },
  {
    code: 'SETT',
    name: 'SYSTEM SETTINGS',
    description: 'Configure API Keys',
    category: 'Tools',
    aliases: ['SETTINGS', 'CONFIG', 'KEYS'],
    argumentSpec: 'none',
    collidesWithTicker: 'Use $KEYS for Keysight Technologies',
  },
  {
    code: 'HELP',
    name: 'USER MANUAL',
    description: 'Syntax reference guide',
    category: 'Tools',
    aliases: ['HLP', 'MANUAL'],
    argumentSpec: 'none',
    collidesWithTicker: 'Use $HELP / $HLP for HELP / HLP',
  },
];

export function normalizeCommandLookupKey(str: string): string {
  return str
    .toUpperCase()
    .replace(/[()]/g, ' ')
    .replace(/[^A-Z0-9\s]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Map of normalized phrase -> screen code (e.g. "GRAPH PRICE" -> "GP")
 */
export const COMMAND_ALIAS_MAP: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const cmd of TERMINAL_COMMANDS) {
    const code = cmd.code;
    map[normalizeCommandLookupKey(code)] = code;
    map[normalizeCommandLookupKey(cmd.name)] = code;

    const cleanName = cmd.name.replace(/\(.*?\)/g, '').trim();
    if (cleanName) {
      map[normalizeCommandLookupKey(cleanName)] = code;
    }

    for (const alias of cmd.aliases) {
      map[normalizeCommandLookupKey(alias)] = code;
    }
  }
  return map;
})();

/**
 * All single-word command codes and aliases, uppercased.
 */
export const RESERVED_COMMAND_TOKENS: Set<string> = (() => {
  const set = new Set<string>();
  for (const cmd of TERMINAL_COMMANDS) {
    set.add(cmd.code.toUpperCase());
    for (const alias of cmd.aliases) {
      const upper = alias.trim().toUpperCase();
      if (upper && !upper.includes(' ')) {
        set.add(upper);
      }
    }
  }
  return set;
})();

/**
 * Placeholder derived from the registry.
 */
export const TERMINAL_INPUT_PLACEHOLDER = (() => {
  const gp = TERMINAL_COMMANDS.find((c) => c.code === 'GP')?.code ?? 'GP';
  const crnc = TERMINAL_COMMANDS.find((c) => c.code === 'CRNC')?.code ?? 'CRNC';
  return `Enter command or ticker (e.g., AAPL, ${gp} AAPL, ${crnc})`;
})();
