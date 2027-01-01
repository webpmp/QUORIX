export const SEMICONDUCTOR_UNIVERSE = [
  // Chip Designers & Compute
  'NVDA',
  'AVGO',
  'AMD',
  'QCOM',
  'ARM',
  'MRVL',
  'ALAB',
  'CRDO',
  'CBRS',
  // Foundries & IDMs
  'TSM',
  'INTC',
  'GFS',
  'UMC',
  'ASX',
  // Memory & Storage
  'MU',
  'SKHY',
  'SIMO',
  // Analog, Power & Embedded
  'TXN',
  'ADI',
  'MPWR',
  'NXPI',
  'STM',
  'MCHP',
  'ON',
  'LSCC',
  'SWKS',
  'MTSI',
  'SITM',
  // Wafer-Fab Equipment & Distributors
  'ASML',
  'AMAT',
  'LRCX',
  'KLAC',
  'ARW',
  'AVT',
] as const;

export const SEMICONDUCTOR_ETFS = [
  'SMH',
  'SOXX',
  'SOXQ',
  'XSD',
  'PSI',
] as const;

export const SEMICONDUCTOR_KEYWORDS = [
  'semiconductor',
  'semiconductors',
  'chip',
  'chips',
  'chipmaker',
  'chipmakers',
  'gpu',
  'foundry',
  'wafer',
  'dram',
  'nand',
  'hbm',
] as const;

const SECTOR_RE = /\b(semiconductors?|chip\s+stocks?|chip\s+sector|chipmakers?)\b/i;
const MOVER_CUE_RE = /\b(movers?|gainers?|losers?|today|moving)\b/i;

export function isSemiconductorMoversQuery(command: string): boolean {
  const cmd = (command || '').trim();
  if (!cmd) return false;
  return SECTOR_RE.test(cmd) && MOVER_CUE_RE.test(cmd);
}

export interface SectorMoverQuote {
  ticker: string;
  price: number;
  previousClose?: number | null;
  open?: number | null;
  change: number;
  changePct: number;
  volume?: number | null;
}

export function sortSectorMovers(quotes: SectorMoverQuote[]): {
  gainers: SectorMoverQuote[];
  losers: SectorMoverQuote[];
  sortedDesc: SectorMoverQuote[];
} {
  const valid = quotes.filter((q) => typeof q.changePct === 'number' && Number.isFinite(q.changePct));
  const sortedDesc = [...valid].sort((a, b) => b.changePct - a.changePct);
  const gainers = sortedDesc.filter((q) => q.changePct >= 0);
  const losers = [...sortedDesc].filter((q) => q.changePct < 0).sort((a, b) => a.changePct - b.changePct);
  return { gainers, losers, sortedDesc };
}

function fmtMoney(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  return `$${v.toFixed(2)}`;
}

function fmtSignedMoney(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  const sign = v >= 0 ? '+' : '-';
  return `${sign}$${Math.abs(v).toFixed(2)}`;
}

function fmtPct(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  const sign = v >= 0 ? '+' : '';
  return `${sign}${v.toFixed(2)}%`;
}

function fmtVol(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return '—';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return String(Math.round(v));
}

export function buildSectorMoversMarkdown(
  quotes: SectorMoverQuote[],
  topN = 5
): string {
  const { gainers, losers } = sortSectorMovers(quotes);
  if (gainers.length === 0 && losers.length === 0) {
    return 'No semiconductor quote data is currently available.';
  }

  const hasOpen = quotes.some((q) => typeof q.open === 'number' && Number.isFinite(q.open));
  const lines: string[] = [];
  const header = hasOpen
    ? '| Ticker | Price | Open | Change | % Change | Volume |'
    : '| Ticker | Price | Change | % Change | Volume |';
  const sep = hasOpen
    ? '| --- | ---: | ---: | ---: | ---: | ---: |'
    : '| --- | ---: | ---: | ---: | ---: |';
  const toRow = (q: SectorMoverQuote) => {
    const tickerLink = `[${q.ticker}](?cmd=${encodeURIComponent(`GP ${q.ticker}`)})`;
    return hasOpen
      ? `| ${tickerLink} | ${fmtMoney(q.price)} | ${fmtMoney(q.open)} | ${fmtSignedMoney(q.change)} | ${fmtPct(q.changePct)} | ${fmtVol(q.volume)} |`
      : `| ${tickerLink} | ${fmtMoney(q.price)} | ${fmtSignedMoney(q.change)} | ${fmtPct(q.changePct)} | ${fmtVol(q.volume)} |`;
  };

  lines.push('### Top Gainers');
  if (gainers.length > 0) {
    lines.push(header);
    lines.push(sep);
    for (const q of gainers.slice(0, topN)) lines.push(toRow(q));
  } else {
    lines.push('No positive gainers today—all tracked semiconductor tickers are down.');
  }
  lines.push('');

  lines.push('### Top Losers');
  if (losers.length > 0) {
    lines.push(header);
    lines.push(sep);
    for (const q of losers.slice(0, topN)) lines.push(toRow(q));
  } else {
    lines.push('No decliners today—all tracked semiconductor tickers are up.');
  }

  return lines.join('\n').trim();
}

export function filterNewsToSectorMovers<T extends { headline?: string; title?: string; summary?: string }>(
  items: T[],
  tickers: string[],
  keywords: readonly string[] = SEMICONDUCTOR_KEYWORDS
): T[] {
  const tickerRes = tickers
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean)
    .map((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
  const kwRes = keywords.map((k) => new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));

  return items.filter((item) => {
    const text = `${item.headline || ''} ${item.title || ''} ${item.summary || ''}`;
    return tickerRes.some((re) => re.test(text)) || kwRes.some((re) => re.test(text));
  });
}
