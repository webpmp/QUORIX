const MINOR_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'but',
  'by',
  'for',
  'in',
  'nor',
  'of',
  'on',
  'or',
  'per',
  'so',
  'the',
  'to',
  'up',
  'via',
  'vs',
  'vs.',
  'yet',
]);

const PRESERVED_ACRONYMS = new Set([
  'AI',
  'US',
  'UK',
  'EU',
  'UAE',
  'UN',
  'NATO',
  'OPEC',
  'SEC',
  'FED',
  'FOMC',
  'FDIC',
  'FTC',
  'DOJ',
  'FCC',
  'FAA',
  'FDA',
  'EPA',
  'DOE',
  'USDA',
  'IRS',
  'CDC',
  'WHO',
  'IMF',
  'ECB',
  'GDP',
  'CPI',
  'PPI',
  'PCE',
  'ETF',
  'ETFS',
  'IPO',
  'SPAC',
  'M&A',
  'R&D',
  'S&P',
  'ESG',
  'CEO',
  'CFO',
  'COO',
  'CTO',
  'CIO',
  'CMO',
  'EV',
  'EVS',
  'LNG',
  'LPG',
  'API',
  'IT',
  'TV',
  'Q1',
  'Q2',
  'Q3',
  'Q4',
  '1Q',
  '2Q',
  '3Q',
  '4Q',
  'YOY',
  'QOQ',
  'MOM',
  'EPS',
  'EBITDA',
  'ROI',
  'ROE',
  'PE',
  'B2B',
  'B2C',
  'NYSE',
  'NASDAQ',
  'AMEX',
  'TSX',
  'LSE',
  'ASX',
  'HKEX',
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'CNY',
  'CAD',
  'AUD',
  'CHF',
  'BTC',
  'ETH',
  'NASA',
  'IBM',
  'AMD',
  'TSMC',
  'ASML',
  'NVDA',
  'AAPL',
  'MSFT',
  'GOOG',
  'GOOGL',
  'AMZN',
  'META',
  'TSLA',
  'NFLX',
  'BRK',
  'JPM',
  'GS',
  'MS',
  'BAC',
  'WFC',
  'CITI',
  'GE',
  'GM',
  'BP',
  'LLC',
  'INC',
  'LP',
  'PLC',
  'SA',
  'AG',
  'NV',
  'G7',
  'G20',
  'U.S.',
  'U.K.',
  'E.U.',
  '3D',
  '4K',
  '5G',
  '6G',
]);

function isAllCapsHeadline(text: string): boolean {
  return /[A-Z]/.test(text) && !/[a-z]/.test(text);
}

function formatSimpleSegment(segment: string, forceCapitalize: boolean): string {
  if (!segment) return segment;

  // Preserve leading/trailing non-alphanumeric punctuation (e.g. quotes, parens, commas, colons)
  const match = segment.match(/^([^A-Za-z0-9$]*)(.*?)([^A-Za-z0-9%]*)$/);
  if (!match) return segment;

  const [, leading, core, trailing] = match;
  if (!core) return segment;

  const upperCore = core.toUpperCase();

  // Check dotted acronyms like U.S. or U.K. (trailing dot may be in `trailing` or `core`)
  if (PRESERVED_ACRONYMS.has(upperCore)) {
    return `${leading}${upperCore}${trailing}`;
  }
  if (trailing.startsWith('.') && PRESERVED_ACRONYMS.has(`${upperCore}.`)) {
    return `${leading}${upperCore}${trailing}`;
  }

  // Handle possessives / contractions like COMPANY'S, SEC'S, DON'T, IT'S
  const apostropheMatch = core.match(/^([A-Za-z0-9]+)([’'])([A-Za-z]+)$/);
  if (apostropheMatch) {
    const [, base, quoteChar, suffix] = apostropheMatch;
    const upperBase = base.toUpperCase();
    const formattedBase = PRESERVED_ACRONYMS.has(upperBase)
      ? upperBase
      : base.charAt(0).toUpperCase() + base.slice(1).toLowerCase();
    return `${leading}${formattedBase}${quoteChar}${suffix.toLowerCase()}${trailing}`;
  }

  // Preserve currency/number+unit tokens like $100M, $2B, 500MW, 10K
  if (/^\$?\d[\d.,]*[A-Za-z]+$/.test(core)) {
    return `${leading}${upperCore}${trailing}`;
  }

  const lowerCore = core.toLowerCase();
  if (!forceCapitalize && MINOR_WORDS.has(lowerCore)) {
    return `${leading}${lowerCore}${trailing}`;
  }

  return `${leading}${core.charAt(0).toUpperCase()}${core.slice(1).toLowerCase()}${trailing}`;
}

function formatToken(token: string, forceCapitalize: boolean): string {
  if (!token) return token;

  // Handle slash-separated tokens (e.g. OIL/GAS, U.S./CHINA)
  if (token.includes('/')) {
    return token
      .split('/')
      .map((part, idx) => formatToken(part, forceCapitalize || idx > 0))
      .join('/');
  }

  // Handle hyphenated tokens (e.g. AI-POWERED, FIRST-EVER)
  if (token.includes('-')) {
    return token
      .split('-')
      .map((part, idx) => formatSimpleSegment(part, forceCapitalize || idx > 0))
      .join('-');
  }

  return formatSimpleSegment(token, forceCapitalize);
}

/**
 * Formats an all-uppercase headline into title case while preserving acronyms
 * and leaving already mixed-case headlines untouched.
 */
export function formatHeadlineTitleCase(text: string): string {
  if (!text || !isAllCapsHeadline(text)) {
    return text;
  }

  const tokens = text.split(/(\s+)/);
  const wordIndices: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] && !/^\s+$/.test(tokens[i])) {
      wordIndices.push(i);
    }
  }

  const firstWordIdx = wordIndices[0] ?? -1;
  const lastWordIdx = wordIndices[wordIndices.length - 1] ?? -1;

  let capitalizeNext = false;

  return tokens
    .map((token, idx) => {
      if (!token || /^\s+$/.test(token)) {
        return token;
      }

      const isFirstOrLast = idx === firstWordIdx || idx === lastWordIdx;
      const forceCap = isFirstOrLast || capitalizeNext;
      const formatted = formatToken(token, forceCap);

      // Capitalize the word immediately following a colon or em/en-dash
      capitalizeNext = /[:—–]$/.test(token);

      return formatted;
    })
    .join('');
}

/**
 * Normalizes a hero headline/quote for display: strips outer quotation marks,
 * converts all-uppercase headlines to title case, and ensures trailing punctuation.
 */
export function formatQuoteWithPunctuation(text: string): string {
  const stripped = text.trim().replace(/^["“”]+|["“”]+$/g, '').trim();
  if (!stripped) return stripped;
  const cased = formatHeadlineTitleCase(stripped);
  if (/[.!?]$/.test(cased)) return cased;
  return `${cased}.`;
}
