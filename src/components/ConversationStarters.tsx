import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { classifyQiQuery, QiQueryRoute } from '../utils/qiQueryClassifier';

export interface StarterContext {
  currentTicker?: string;
  currentCompanyName?: string;
  secondTicker?: string;
}

export interface StarterCategory {
  title: string;
  column: 'left' | 'right';
  items: string[];
}

export interface BuiltStarters {
  categories: StarterCategory[];
  hint?: string;
}

const NON_EQUITY_SYMBOLS = new Set([
  'SPX', 'IXIC', 'DJI', 'RUT', 'VIX', 'NDX', 'TNX', 'TYX', 'FVX', 'IRX',
  'CL', 'BZ', 'GC', 'SI', 'NG', 'HG', 'BTC', 'ETH', 'SOL', 'XRP', 'DOGE',
  'DXY', 'EURUSD', 'GBPUSD', 'USDJPY', 'USDCAD', 'AUDUSD', 'USDCHF',
]);

export function isNonEquitySymbol(symbol: string): boolean {
  const sym = (symbol || '').trim().toUpperCase();
  if (!sym) return true;
  if (NON_EQUITY_SYMBOLS.has(sym)) return true;
  if (sym.startsWith('^') || sym.endsWith('=F') || sym.endsWith('=X') || sym.endsWith('-USD')) {
    return true;
  }
  return false;
}

export function cleanCompanyName(rawName?: string, fallbackTicker?: string): string {
  const fallback = (fallbackTicker || '').trim().toUpperCase();
  if (!rawName || typeof rawName !== 'string') return fallback;

  let cleaned = rawName
    .replace(/,?\s+\b(Class\s+[AB]|Inc\.?|Corp\.?|Corporation|Ltd\.?|Co\.?|PLC)\b\.?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length > 25 || !/^[A-Za-z0-9\s&'.-]+$/.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

function fillAndValidateStarter(
  template: string,
  expectedRoute: QiQueryRoute,
  ticker: string,
  companyName: string,
  secondTicker?: string
): string | null {
  const tickerCount = secondTicker ? 2 : 1;

  const withCompany = template
    .replace(/\{TICKER\}/g, ticker)
    .replace(/\{COMPANY\}/g, companyName)
    .replace(/\{SECOND\}/g, secondTicker || '');

  if (classifyQiQuery(withCompany, tickerCount, tickerCount) === expectedRoute) {
    return withCompany;
  }

  if (companyName !== ticker) {
    const withTicker = template
      .replace(/\{TICKER\}/g, ticker)
      .replace(/\{COMPANY\}/g, ticker)
      .replace(/\{SECOND\}/g, secondTicker || '');
    if (classifyQiQuery(withTicker, tickerCount, tickerCount) === expectedRoute) {
      return withTicker;
    }
  }

  return null;
}

export const MACRO_STARTERS: string[] = [
  'Explain inflation logic and how CPI impacts 10Y yields',
  'Summarize recent crude oil and gold price trends',
  'How do Fed rate cuts affect high-beta tech stocks?',
];

export function buildQiStarters(context: StarterContext): BuiltStarters {
  const ticker = context.currentTicker?.trim().toUpperCase();
  const second = context.secondTicker?.trim().toUpperCase();

  if (!ticker || isNonEquitySymbol(ticker)) {
    return {
      categories: [
        {
          title: 'Macro, Rates & Commodities',
          column: 'left',
          items: MACRO_STARTERS,
        },
      ],
      hint: 'Type a ticker to get stock-specific suggestions.',
    };
  }

  const company = cleanCompanyName(context.currentCompanyName, ticker);

  const deepDiveTemplates: Array<{ template: string; route: QiQueryRoute }> = [
    { template: 'Describe {TICKER}', route: 'des' },
    { template: "Summarize {COMPANY}'s business segments and valuation", route: 'des' },
    { template: 'What are the main bull and bear risks for {TICKER}?', route: 'des' },
    { template: 'Analyze {TICKER} free cash flow and margin trends', route: 'des' },
  ];

  const deepDiveItems = deepDiveTemplates
    .map((t) => fillAndValidateStarter(t.template, t.route, ticker, company))
    .filter((x): x is string => x !== null);

  const newsTemplates: Array<{ template: string; route: QiQueryRoute }> = [
    { template: 'Latest news on {TICKER}', route: 'news' },
    { template: 'Recent headlines and market movers for {COMPANY}', route: 'news' },
  ];

  const newsItems = newsTemplates
    .map((t) => fillAndValidateStarter(t.template, t.route, ticker, company))
    .filter((x): x is string => x !== null);

  const categories: StarterCategory[] = [];

  if (deepDiveItems.length > 0) {
    categories.push({
      title: 'Company & Stock Deep-Dives',
      column: 'left',
      items: deepDiveItems,
    });
  }

  if (second && second !== ticker && !isNonEquitySymbol(second)) {
    const compareItem = fillAndValidateStarter(
      'Compare {TICKER} and {SECOND}',
      'compare',
      ticker,
      company,
      second
    );
    if (compareItem) {
      categories.push({
        title: 'Stock Comparisons',
        column: 'left',
        items: [compareItem],
      });
    }
  }

  if (newsItems.length > 0) {
    categories.push({
      title: 'Live News & Web-Grounded Queries',
      column: 'right',
      items: newsItems,
    });
  }

  categories.push({
    title: 'Macro, Rates & Commodities',
    column: 'right',
    items: MACRO_STARTERS,
  });

  return { categories };
}

export function pickStarterContext(params: {
  selectedTicker?: string;
  hasResearchedTicker?: boolean;
  trackedTickers?: string[];
  stocks?: Record<string, { name?: string; sector?: string }>;
}): StarterContext {
  const { selectedTicker, hasResearchedTicker, trackedTickers = [], stocks = {} } = params;

  const candidateCurrent =
    hasResearchedTicker && selectedTicker && !isNonEquitySymbol(selectedTicker)
      ? selectedTicker.trim().toUpperCase()
      : undefined;

  const firstTrackedEquity = trackedTickers
    .map((t) => t.trim().toUpperCase())
    .find((t) => t && !isNonEquitySymbol(t));

  const currentTicker = candidateCurrent || firstTrackedEquity;
  if (!currentTicker) return {};

  const currentStock = stocks[currentTicker];
  const currentSector = currentStock?.sector;

  const otherTracked = trackedTickers
    .map((t) => t.trim().toUpperCase())
    .filter((t) => t && t !== currentTicker && !isNonEquitySymbol(t));

  const sameSectorSecond = currentSector
    ? otherTracked.find((t) => stocks[t]?.sector && stocks[t]?.sector === currentSector)
    : undefined;

  const secondTicker = sameSectorSecond || otherTracked[0];

  return {
    currentTicker,
    currentCompanyName: currentStock?.name,
    secondTicker,
  };
}

export interface ConversationStartersProps {
  context: StarterContext;
  expanded: boolean;
  onToggle: () => void;
  onSelectStarter: (cmd: string) => void;
}

export const ConversationStarters: React.FC<ConversationStartersProps> = ({
  context,
  expanded,
  onToggle,
  onSelectStarter,
}) => {
  const [displayed, setDisplayed] = useState<BuiltStarters>(() => buildQiStarters(context));
  const wasExpandedRef = useRef(expanded);

  useEffect(() => {
    const justOpened = expanded && !wasExpandedRef.current;
    wasExpandedRef.current = expanded;

    // Recompute when panel opens or when context changes while collapsed.
    // Never reshuffle while the panel is already open.
    if (!expanded || justOpened) {
      setDisplayed(buildQiStarters(context));
    }
  }, [
    expanded,
    context.currentTicker,
    context.currentCompanyName,
    context.secondTicker,
  ]);

  const leftCategories = displayed.categories.filter((c) => c.column === 'left');
  const rightCategories = displayed.categories.filter((c) => c.column === 'right');

  return (
    <div className="w-full rounded border border-[#333] bg-black text-zinc-300 text-[13px] font-mono shadow-sm text-left overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="w-full px-4 py-2.5 flex items-center justify-between hover:bg-[#0c0c0c] transition-colors cursor-pointer select-none"
        aria-expanded={expanded}
      >
        <span className="text-xs text-zinc-300 font-bold uppercase tracking-wider flex items-center gap-1.5">
          {expanded ? (
            <ChevronDown size={13} className="text-[#ff9900]" />
          ) : (
            <ChevronRight size={13} className="text-[#ff9900]" />
          )}
          QI — ASK COMMAND EXAMPLES
        </span>
        <span className="text-xs text-zinc-300 font-bold uppercase tracking-wider">
          {expanded ? 'COLLAPSE' : 'EXPAND'}
        </span>
      </button>

      {expanded && (
        <div className="p-4 pt-3 border-t border-[#3a3a3a] space-y-3">
          {displayed.hint && (
            <div className="text-xs text-zinc-400">
              {displayed.hint}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-4">
              {leftCategories.map((cat) => (
                <div key={cat.title}>
                  <div className="text-[#ff9900] font-bold text-xs uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2">
                    {cat.title}
                  </div>
                  <div className="space-y-1">
                    {cat.items.map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        onClick={() => onSelectStarter(cmd)}
                        className="block w-full text-left text-zinc-300 hover:text-[#00ff00] hover:bg-[#111] px-2 py-1 rounded transition-colors cursor-pointer"
                      >
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {rightCategories.length > 0 && (
              <div className="space-y-4">
                {rightCategories.map((cat) => (
                  <div key={cat.title}>
                    <div className="text-[#ff9900] font-bold text-xs uppercase tracking-wider border-b border-[#3a3a3a] pb-1 mb-2">
                      {cat.title}
                    </div>
                    <div className="space-y-1">
                      {cat.items.map((cmd) => (
                        <button
                          key={cmd}
                          type="button"
                          onClick={() => onSelectStarter(cmd)}
                          className="block w-full text-left text-zinc-300 hover:text-[#00ff00] hover:bg-[#111] px-2 py-1 rounded transition-colors cursor-pointer"
                        >
                          {cmd}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
