import React from 'react';

/**
 * Structured parsing and rendering for Security Analytics (DES) and Analyst Consensus (ANR) reports.
 */

export interface MetricItem {
  label: string;
  value: string;
}

interface KeyFundamentalDriversProps {
  heading: string;
  revRaw: string;
  revVal: number | null;
  earnRaw: string;
  earnVal: number | null;
  grossRaw: string;
  grossVal: number | null;
  operRaw: string;
  operVal: number | null;
  peRaw: string;
  peVal: number | null;
  extraItems: string[];
}

const KeyFundamentalDriversCards: React.FC<KeyFundamentalDriversProps> = ({
  heading,
  revRaw,
  revVal,
  earnRaw,
  earnVal,
  grossRaw,
  grossVal,
  operRaw,
  operVal,
  peRaw,
  peVal,
  extraItems,
}) => {
  const dataKey = `${revRaw}|${earnRaw}|${grossRaw}|${operRaw}|${peRaw}`;
  const completedKeyRef = React.useRef<string>('');
  const [progress, setProgress] = React.useState<{ growth: number; margin: number; pe: number }>(() => {
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return prefersReduced ? { growth: 1, margin: 1, pe: 1 } : { growth: 0, margin: 0, pe: 0 };
  });

  React.useEffect(() => {
    if (completedKeyRef.current === dataKey) return;

    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      completedKeyRef.current = dataKey;
      setProgress({ growth: 1, margin: 1, pe: 1 });
      return;
    }

    setProgress({ growth: 0, margin: 0, pe: 0 });
    let rafId = 0;
    const startTime = performance.now();
    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const g = easeOutCubic(Math.min(1, Math.max(0, elapsed / 800)));
      const m = easeOutCubic(Math.min(1, Math.max(0, (elapsed - 120) / 850)));
      const p = easeOutCubic(Math.min(1, Math.max(0, (elapsed - 240) / 900)));

      setProgress({ growth: g, margin: m, pe: p });

      if (elapsed < 1140) {
        rafId = requestAnimationFrame(tick);
      } else {
        completedKeyRef.current = dataKey;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [dataKey]);

  const formatAnimatedPct = (raw: string, val: number | null, p: number) => {
    if (val === null) return 'N/A';
    if (p >= 1) return raw;
    const match = raw.match(/\.(\d+)/);
    const decimals = match ? match[1].length : 2;
    const current = val * p;
    const sign = raw.trim().startsWith('+') && current > 0 ? '+' : '';
    return `${sign}${current.toFixed(decimals)}%`;
  };

  const formatAnimatedPe = (raw: string, val: number | null, p: number) => {
    if (val === null || val <= 0) return 'N/A';
    if (p >= 1) return raw.toLowerCase().endsWith('x') ? raw : `${raw}x`;
    const match = raw.match(/\.(\d+)/);
    const decimals = match ? match[1].length : 2;
    return `${(val * p).toFixed(decimals)}x`;
  };

  const growthColor = (v: number | null) =>
    v === null ? 'text-zinc-400' : v > 0 ? 'text-[#00ff00]' : v < 0 ? 'text-[#ff4444]' : 'text-zinc-200';

  const marginColor = (v: number | null) =>
    v === null ? 'text-zinc-400' : v > 0 ? 'text-[#00ff00]' : v < 0 ? 'text-[#ff4444]' : 'text-zinc-200';

  const minMarginScale = Math.min(0, grossVal ?? 0, operVal ?? 0);
  const maxMarginScale = Math.max(100, grossVal ?? 0, operVal ?? 0);
  const marginSpan = maxMarginScale - minMarginScale || 100;
  const zeroPct = ((0 - minMarginScale) / marginSpan) * 100;

  const getMarginBarStyle = (v: number | null, p: number) => {
    if (v === null || v === 0) return null;
    const animatedVal = v * p;
    const widthPct = (Math.abs(animatedVal) / marginSpan) * 100;
    if (animatedVal > 0) {
      return { left: `${zeroPct}%`, width: `${Math.min(100 - zeroPct, widthPct)}%` };
    }
    return { left: `${Math.max(0, zeroPct - widthPct)}%`, width: `${Math.min(zeroPct, widthPct)}%` };
  };

  const grossBarStyle = getMarginBarStyle(grossVal, progress.margin);
  const operBarStyle = getMarginBarStyle(operVal, progress.margin);

  const isNegativePe = (peVal !== null && peVal < 0) || peRaw.toUpperCase() === 'N/M';
  const isValidPositivePe = peVal !== null && peVal > 0;
  const targetPePct = isValidPositivePe ? Math.min(100, Math.max(0, (peVal! / 50) * 100)) : 0;
  const peMarkerPct = targetPePct * progress.pe;
  const peDisplay = isNegativePe
    ? 'N/M'
    : isValidPositivePe
      ? formatAnimatedPe(peRaw, peVal, progress.pe)
      : 'N/A';

  const growthTooltip =
    'Unusually high growth can result from a low comparison-period base, acquisitions, or other unusual events.';

  return (
    <div className="space-y-2.5">
      <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] border-b border-[#2e2e2e] pb-1">
        {heading}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* A. YOY GROWTH CARD */}
        <div
          className="p-3 rounded bg-zinc-900/30 border border-[#2a2a2a] flex flex-col justify-between gap-2.5"
          title={growthTooltip}
        >
          <div className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-400">
            YOY GROWTH
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-xs text-zinc-400 mb-0.5">Revenue (YoY)</div>
              <div className={`text-lg font-bold font-mono tabular-nums ${growthColor(revVal)}`}>
                {formatAnimatedPct(revRaw, revVal, progress.growth)}
              </div>
            </div>
            <div className="border-l border-[#2a2a2a] pl-3">
              <div className="text-xs text-zinc-400 mb-0.5">Earnings (YoY)</div>
              <div className={`text-lg font-bold font-mono tabular-nums ${growthColor(earnVal)}`}>
                {formatAnimatedPct(earnRaw, earnVal, progress.growth)}
              </div>
            </div>
          </div>
        </div>

        {/* B. MARGIN EFFICIENCY CARD */}
        <div className="p-3 rounded bg-zinc-900/30 border border-[#2a2a2a] flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-400">
              MARGIN EFFICIENCY
            </span>
            <span className="text-xs font-mono tabular-nums">
              <span className={`font-bold ${marginColor(grossVal)}`}>
                {formatAnimatedPct(grossRaw, grossVal, progress.margin)}
              </span>
              <span className="text-zinc-400 mx-1">/</span>
              <span className={`font-bold ${marginColor(operVal)}`}>
                {formatAnimatedPct(operRaw, operVal, progress.margin)}
              </span>
            </span>
          </div>
          <div className="space-y-1.5">
            {/* Gross Margin Track */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-zinc-400 w-16 shrink-0">GROSS</span>
              <div className="h-2 flex-1 rounded-xs bg-zinc-900 relative overflow-hidden">
                <div
                  className="absolute top-0 bottom-0 w-px bg-zinc-500 z-10"
                  style={{ left: `${zeroPct}%` }}
                />
                {grossBarStyle && (
                  <div
                    className={`h-full absolute top-0 anr-grow ${grossVal! < 0 ? 'bg-[#ff4444]' : 'bg-[#00ff00]'}`}
                    style={grossBarStyle}
                  />
                )}
              </div>
            </div>
            {/* Operating Margin Track */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-zinc-400 w-16 shrink-0">OPERATING</span>
              <div className="h-2 flex-1 rounded-xs bg-zinc-900 relative overflow-hidden">
                <div
                  className="absolute top-0 bottom-0 w-px bg-zinc-500 z-10"
                  style={{ left: `${zeroPct}%` }}
                />
                {operBarStyle && (
                  <div
                    className={`h-full absolute top-0 anr-grow ${operVal! < 0 ? 'bg-[#ff4444]' : 'bg-[#00ff00]'}`}
                    style={operBarStyle}
                  />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* C. FORWARD P/E CARD */}
        <div className="md:col-span-2 p-3 rounded bg-zinc-900/30 border border-[#2a2a2a] flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
          <div className="shrink-0 sm:min-w-[110px]">
            <div className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-400">
              FORWARD P/E
            </div>
            <div
              className={`text-xl font-bold font-mono tabular-nums ${
                isNegativePe
                  ? 'text-[#ff4444]'
                  : isValidPositivePe
                    ? 'text-zinc-100'
                    : 'text-zinc-400'
              }`}
            >
              {peDisplay}
            </div>
          </div>
          {isNegativePe ? (
            <div className="flex-1 max-w-md rounded border border-[#ff4444]/30 bg-[#ff4444]/10 px-3 py-2 text-xs text-[#ff4444]">
              Forward earnings are negative. A conventional P/E valuation comparison is not meaningful.
            </div>
          ) : isValidPositivePe ? (
            <div className="flex-1 max-w-md space-y-1">
              <div className="h-2 w-full rounded-xs bg-zinc-900 relative overflow-hidden">
                <div className="h-full w-full bg-gradient-to-r from-[#00ff00]/45 via-[#ff9900]/45 to-[#ff4444]/45" />
                <div
                  className="absolute top-0 bottom-0 w-1 -translate-x-1/2 bg-white shadow-[0_0_6px_#fff] anr-marker"
                  style={{ left: `${peMarkerPct}%`, '--anr-left': `${peMarkerPct}%` } as React.CSSProperties}
                />
              </div>
              <div className="grid grid-cols-3 text-xs font-mono text-zinc-400">
                <span>0x</span>
                <span className="text-center">25x</span>
                <span className="text-right">50x+</span>
              </div>
            </div>
          ) : (
            <div className="text-xs font-mono text-zinc-400">
              Valuation scale unavailable
            </div>
          )}
        </div>
      </div>

      {extraItems.length > 0 && (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {extraItems.map((cleaned, lIdx) => (
            <li
              key={lIdx}
              className="px-3 py-2 rounded bg-zinc-900/25 border border-[#222] text-xs text-zinc-300"
            >
              {cleaned}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

interface RatingBreakdownRow {
  period: string;
  strongBuy: number | string;
  buy: number | string;
  hold: number | string;
  sell: number | string;
  strongSell: number | string;
}

export const RATING_CATEGORIES = [
  { key: 'strongBuy' as const, label: 'STRONG BUY', barClass: 'bg-[#00ff00]', textClass: 'text-[#00ff00]' },
  { key: 'buy' as const, label: 'BUY', barClass: 'bg-[#00ff00]/65', textClass: 'text-[#00ff00]' },
  { key: 'hold' as const, label: 'HOLD', barClass: 'bg-[#ff9900]', textClass: 'text-[#ff9900]' },
  { key: 'sell' as const, label: 'SELL', barClass: 'bg-[#ff4444]/70', textClass: 'text-[#ff4444]' },
  { key: 'strongSell' as const, label: 'STRONG SELL', barClass: 'bg-[#ff4444]', textClass: 'text-[#ff4444]' },
];

const formatPeriodLabel = (period: string): string => {
  const p = period.trim().toLowerCase();
  if (p === '0m') return 'CURRENT';
  if (p === '-1m') return '1 MONTH AGO';
  const match = p.match(/^-(\d+)m$/);
  if (match) return `${match[1]} MONTHS AGO`;
  return period.trim().toUpperCase();
};

const RatingBreakdownSection: React.FC<{ heading: string; tableRows: RatingBreakdownRow[] }> = ({
  heading,
  tableRows,
}) => {
  const rows = tableRows.slice(0, 3);
  const dataKey = rows
    .map((r) => `${r.period}:${r.strongBuy}:${r.buy}:${r.hold}:${r.sell}:${r.strongSell}`)
    .join('|');
  const completedKeyRef = React.useRef<string>('');
  const [catProgress, setCatProgress] = React.useState<number[]>(() => {
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return prefersReduced ? [1, 1, 1, 1, 1] : [0, 0, 0, 0, 0];
  });

  React.useEffect(() => {
    if (rows.length === 0) return;
    if (completedKeyRef.current === dataKey) return;

    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      completedKeyRef.current = dataKey;
      setCatProgress([1, 1, 1, 1, 1]);
      return;
    }

    setCatProgress([0, 0, 0, 0, 0]);
    let rafId = 0;
    const startTime = performance.now();
    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
    const staggerMs = 70;
    const durationMs = 800;
    const totalMs = staggerMs * 4 + durationMs;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const next = [0, 1, 2, 3, 4].map((idx) =>
        easeOutCubic(Math.min(1, Math.max(0, (elapsed - idx * staggerMs) / durationMs)))
      );
      setCatProgress(next);

      if (elapsed < totalMs) {
        rafId = requestAnimationFrame(tick);
      } else {
        completedKeyRef.current = dataKey;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [dataKey, rows.length]);

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] border-b border-[#2e2e2e] pb-1">
        {heading}
      </div>

      {rows.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {rows.map((row, rIdx) => {
            const counts = {
              strongBuy: Number(row.strongBuy) || 0,
              buy: Number(row.buy) || 0,
              hold: Number(row.hold) || 0,
              sell: Number(row.sell) || 0,
              strongSell: Number(row.strongSell) || 0,
            };
            const total =
              counts.strongBuy + counts.buy + counts.hold + counts.sell + counts.strongSell;

            return (
              <div
                key={rIdx}
                className="p-3 rounded bg-zinc-900/30 border border-[#2a2a2a] flex flex-col gap-3"
              >
                {/* Card Header */}
                <div className="border-b border-[#2a2a2a] pb-2">
                  <span className="text-xs font-bold font-mono uppercase tracking-wider text-zinc-200">
                    {formatPeriodLabel(row.period)}
                  </span>
                </div>

                {/* Analyst Total */}
                <div className="flex items-baseline gap-2">
                  <span className="text-xl font-bold font-mono tabular-nums text-zinc-100 leading-none">
                    {total}
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    {total === 1 ? 'ANALYST' : 'ANALYSTS'}
                  </span>
                </div>

                {/* Rating Categories */}
                <div className="space-y-2">
                  {RATING_CATEGORIES.map((cat, cIdx) => {
                    const count = counts[cat.key];
                    const p = catProgress[cIdx] ?? 1;
                    const pct = total > 0 ? (count / total) * 100 * p : 0;
                    const displayCount = p >= 1 ? count : Math.round(count * p);

                    return (
                      <div key={cat.key} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-medium text-zinc-300 uppercase tracking-wide">
                            {cat.label}
                          </span>
                          <span
                            className={`text-sm font-bold font-mono tabular-nums ${
                              count > 0 ? cat.textClass : 'text-zinc-400'
                            }`}
                          >
                            {displayCount}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-xs bg-zinc-900 overflow-hidden">
                          {count > 0 && (
                            <div
                              style={{ width: `${pct}%`, '--anr-delay': `${cIdx * 80}ms` } as React.CSSProperties}
                              className={`h-full anr-grow ${cat.barClass}`}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-zinc-400 text-xs italic">No breakdown trend data available.</div>
      )}
    </div>
  );
};

export function parseMetricPair(line: string): MetricItem[] {
  // Line format e.g.:
  // "  LAST PRICE   : $355.58 (+1.23 / +0.35%)"
  // "  MARKET CAP   : 5.17T    |  BETA         : 1.09"
  // "  CONSENSUS    : BUY (45 analysts) | MEAN TARGET: $260.00"
  const parts = line.split('|');
  const items: MetricItem[] = [];

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx !== -1) {
      const label = trimmed.slice(0, colonIdx).trim();
      const value = trimmed.slice(colonIdx + 1).trim();
      if (label && value) {
        items.push({ label, value });
      } else {
        items.push({ label: trimmed, value: '' });
      }
    } else {
      items.push({ label: trimmed, value: '' });
    }
  }

  return items;
}

export function isDividerLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.length > 0 && /^=+$/.test(trimmed);
}

export function isSectionHeading(line: string): boolean {
  const trimmed = line.trim();
  const knownHeadings = [
    'MARKET & VALUATION METRICS',
    'FINANCIAL HEALTH & CASH FLOW',
    'BUSINESS OVERVIEW',
    'KEY EXECUTIVES',
    'RECENT HEADLINES',
    'RATING BREAKDOWN',
    'KEY FUNDAMENTAL DRIVERS',
  ];
  return knownHeadings.some((h) => trimmed === h || trimmed.startsWith(`${h} (`));
}

export function renderMetricGrid(items: MetricItem[]) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 py-1">
      {items.map((item, idx) => (
        <div key={idx} className="flex items-baseline justify-between gap-3 text-xs leading-normal">
          <span className="text-zinc-400 font-medium tracking-wide shrink-0">
            {item.label}
          </span>
          <span className="text-zinc-100 font-semibold tabular-nums font-mono text-right truncate">
            {item.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export interface AnrTableRow {
  period: string;
  strongBuy: string;
  buy: string;
  hold: string;
  sell: string;
  strongSell: string;
}

export function parseAnrTable(lines: string[]): {
  tableRows: AnrTableRow[];
  remainingLines: string[];
} {
  // Find table header row
  // Header e.g.: "  PERIOD   STRONG BUY   BUY   HOLD   SELL   STRONG SELL"
  const headerIdx = lines.findIndex((l) =>
    /PERIOD\s+STRONG BUY\s+BUY\s+HOLD\s+SELL\s+STRONG SELL/i.test(l)
  );

  if (headerIdx === -1) {
    return { tableRows: [], remainingLines: lines };
  }

  const tableRows: AnrTableRow[] = [];
  let currIdx = headerIdx + 1;

  // Next line might be dashes: e.g. "  ------   ----------   ---   ----   ----   -----------"
  if (currIdx < lines.length && /^\s*[- ]+\s*$/.test(lines[currIdx])) {
    currIdx++;
  }

  // Parse subsequent period rows (up to empty line or heading)
  while (currIdx < lines.length) {
    const line = lines[currIdx];
    const trimmed = line.trim();
    if (!trimmed || isSectionHeading(line) || isDividerLine(line) || trimmed.startsWith('SOURCE:')) {
      break;
    }

    const tokens = trimmed.split(/\s+/);
    if (tokens.length >= 6) {
      // 0: period, 1: strongBuy, 2: buy, 3: hold, 4: sell, 5: strongSell
      tableRows.push({
        period: tokens[0],
        strongBuy: tokens[1],
        buy: tokens[2],
        hold: tokens[3],
        sell: tokens[4],
        strongSell: tokens[5],
      });
      currIdx++;
    } else {
      break;
    }
  }

  const remainingLines = [...lines.slice(0, headerIdx), ...lines.slice(currIdx)];
  return { tableRows, remainingLines };
}

/**
 * Sanitizes an external URL to allow only safe http(s) links.
 * Rejects javascript:, data:, and malformed or non-http protocols.
 */
export function sanitizeHeadlineUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface DesHeadlineItem {
  date?: string;
  source?: string;
  title: string;
  url?: string;
}

/**
 * Render structured DES (Security Analytics) Report
 */
interface StructuredDesReportProps {
  rawText: string;
  onSelectTicker?: (ticker: string) => void;
  quoteStrip?: React.ReactNode;
  headlines?: DesHeadlineItem[];
}

export const StructuredDesReport: React.FC<StructuredDesReportProps> = ({
  rawText,
  onSelectTicker,
  quoteStrip,
  headlines = [],
}) => {
  if (!rawText.trim()) return null;

  const lines = rawText.split('\n');

  // Filter out leading divider lines if present
  let startIdx = 0;
  while (startIdx < lines.length && (!lines[startIdx].trim() || isDividerLine(lines[startIdx]))) {
    startIdx++;
  }

  interface Section {
    type: 'meta' | 'metrics' | 'prose' | 'list' | 'footer' | 'raw';
    heading?: string;
    metrics?: MetricItem[];
    paragraphs?: string[];
    listItems?: string[];
    rawLines?: string[];
  }

  const sections: Section[] = [];
  let currentSection: Section | null = null;
  let yahooConsensusText: string | null = null;

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (isDividerLine(line)) {
      continue;
    }

    if (!trimmed) {
      // blank line: ends current paragraph or flushes
      continue;
    }

    if (isSectionHeading(line)) {
      if (currentSection) {
        sections.push(currentSection);
      }
      if (trimmed === 'MARKET & VALUATION METRICS' || trimmed === 'FINANCIAL HEALTH & CASH FLOW') {
        currentSection = { type: 'metrics', heading: trimmed, metrics: [] };
      } else if (trimmed === 'BUSINESS OVERVIEW') {
        currentSection = { type: 'prose', heading: trimmed, paragraphs: [] };
      } else if (trimmed === 'KEY EXECUTIVES' || trimmed.startsWith('RECENT HEADLINES')) {
        currentSection = { type: 'list', heading: trimmed, listItems: [] };
      } else {
        currentSection = { type: 'raw', heading: trimmed, rawLines: [] };
      }
      continue;
    }

    if (trimmed.startsWith('SOURCE:')) {
      if (
        trimmed.toUpperCase() === 'SOURCE: YAHOO FINANCE LIVE STREAM' ||
        trimmed.toUpperCase() === 'SOURCE: YAHOO FINANCE ANALYST DATA'
      ) {
        continue;
      }
      if (currentSection) {
        sections.push(currentSection);
      }
      currentSection = { type: 'footer', rawLines: [trimmed] };
      continue;
    }

    // Check top meta lines: SECTOR: ... | INDUSTRY: ... or HQ: ... | EMPLOYEES: ...
    if (
      !currentSection &&
      (trimmed.startsWith('SECTOR:') ||
        trimmed.startsWith('HQ:') ||
        trimmed.startsWith('EXCHANGE:'))
    ) {
      const items = parseMetricPair(line);
      const existingMetaSection = sections.find((s) => s.type === 'meta');
      if (existingMetaSection && existingMetaSection.metrics) {
        existingMetaSection.metrics.push(...items);
      } else {
        sections.push({ type: 'meta', metrics: items });
      }
      continue;
    }

    if (currentSection) {
      if (currentSection.type === 'metrics') {
        const items = parseMetricPair(line);
        currentSection.metrics!.push(...items);
      } else if (currentSection.type === 'prose') {
        currentSection.paragraphs!.push(trimmed);
      } else if (currentSection.type === 'list') {
        currentSection.listItems!.push(trimmed);
      } else if (currentSection.type === 'footer') {
        currentSection.rawLines!.push(trimmed);
      } else {
        currentSection.rawLines!.push(trimmed);
      }
    } else {
      // Uncategorized lines before any heading
      sections.push({ type: 'raw', rawLines: [trimmed] });
    }
  }

  if (currentSection) {
    sections.push(currentSection);
  }

  let renderedQuoteStrip = false;

  return (
    <div className="font-sans space-y-4 text-zinc-300">
      {sections.map((sec, sIdx) => {
        const isMarketValuation =
          sec.type === 'metrics' && sec.heading === 'MARKET & VALUATION METRICS';
        const shouldPrependQuoteStrip = quoteStrip && isMarketValuation && !renderedQuoteStrip;
        if (shouldPrependQuoteStrip) {
          renderedQuoteStrip = true;
        }

        const quoteStripNode = shouldPrependQuoteStrip ? (
          <div key="quote-strip-container">{quoteStrip}</div>
        ) : null;

        if (sec.type === 'meta' && sec.metrics) {
          // Desired order: SECTOR, INDUSTRY, EXCHANGE, HQ, EMPLOYEES, WEB
          const targetOrder = ['SECTOR', 'INDUSTRY', 'EXCHANGE', 'HQ', 'EMPLOYEES', 'WEB'];
          const isKnownMissing = (val: string) => {
            if (!val) return true;
            const clean = val.trim().toUpperCase();
            return clean === '' || clean === 'N/A' || clean === '--' || clean === '0' || clean === 'NONE';
          };

          const orderedItems: MetricItem[] = [];
          for (const key of targetOrder) {
            const found = sec.metrics.find((m) => m.label.toUpperCase() === key);
            if (found && !isKnownMissing(found.value)) {
              orderedItems.push(found);
            }
          }
          // Also append any non-standard/remaining metrics (excluding missing values)
          for (const m of sec.metrics) {
            const key = m.label.toUpperCase();
            if (!targetOrder.includes(key) && !isKnownMissing(m.value)) {
              orderedItems.push(m);
            }
          }

          if (orderedItems.length === 0) return null;

          return (
            <React.Fragment key={sIdx}>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-1.5 px-3 rounded bg-zinc-900/40 border border-[#222] text-xs">
                {orderedItems.map((m, mIdx) => (
                  <div key={mIdx} className="flex items-baseline gap-1.5 min-w-0 max-w-full">
                    <span className="text-zinc-400 font-semibold uppercase tracking-wider shrink-0">
                      {m.label}:
                    </span>
                    <span
                      className={`text-zinc-200 font-medium ${
                        m.label.toUpperCase() === 'WEB' ? 'truncate max-w-[280px] sm:max-w-md' : 'break-words'
                      }`}
                      title={m.value}
                    >
                      {m.value}
                    </span>
                  </div>
                ))}
              </div>
            </React.Fragment>
          );
        }

        if (sec.type === 'metrics' && sec.metrics) {
          return (
            <React.Fragment key={sIdx}>
              {quoteStripNode}
              <div className="space-y-1.5">
                {sec.heading && (
                  <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] border-b border-[#2e2e2e] pb-1">
                    {sec.heading}
                  </div>
                )}
                {renderMetricGrid(sec.metrics)}
              </div>
            </React.Fragment>
          );
        }

        if (sec.type === 'prose' && sec.paragraphs) {
          return (
            <div key={sIdx} className="space-y-2">
              {sec.heading && (
                <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] border-b border-[#2e2e2e] pb-1">
                  {sec.heading}
                </div>
              )}
              <div className="text-[13px] leading-relaxed text-zinc-300 space-y-2">
                {sec.paragraphs.map((para, pIdx) => (
                  <p key={pIdx}>{para}</p>
                ))}
              </div>
            </div>
          );
        }

        if (sec.type === 'list' && sec.listItems) {
          const isHeadlines = sec.heading?.startsWith('RECENT HEADLINES');

          return (
            <div key={sIdx} className="space-y-2">
              {sec.heading && (
                <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] border-b border-[#2e2e2e] pb-1">
                  {sec.heading}
                </div>
              )}
              <ul className="space-y-1.5 text-[13px] leading-relaxed">
                {sec.listItems.map((item, lIdx) => {
                  let cleaned = item.startsWith('•') ? item.slice(1).trim() : item;

                  if (isHeadlines) {
                    // format: [YYYY-MM-DD] Publisher: Title
                    const match = cleaned.match(/^(\[\d{4}-\d{2}-\d{2}\]|\[RECENT\])\s*([^:]+):\s*(.*)$/);
                    if (match) {
                      const [, date, publisher, headline] = match;

                      // Match structured headline: prefer positional index (stable 1-to-1 match with server output),
                      // falling back to title/source matching if indices don't align
                      const matchedItem =
                        headlines[lIdx] ||
                        headlines.find((h) => {
                          const hTitle = (h.title || '').trim().toLowerCase();
                          const targetTitle = headline.trim().toLowerCase();
                          return (
                            hTitle === targetTitle ||
                            targetTitle.includes(hTitle) ||
                            hTitle.includes(targetTitle)
                          );
                        });

                      const rawLink = matchedItem?.url;
                      const safeUrl = sanitizeHeadlineUrl(rawLink);

                      return (
                        <li key={lIdx} className="flex items-baseline gap-2">
                          <span className="text-zinc-400 font-mono text-xs tabular-nums shrink-0">
                            {date}
                          </span>
                          <span className="text-zinc-300 font-semibold shrink-0">
                            {publisher}:
                          </span>
                          {safeUrl ? (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-zinc-200 hover:text-[#00ff00] hover:underline transition-colors"
                            >
                              {headline}
                            </a>
                          ) : (
                            <span className="text-zinc-200">{headline}</span>
                          )}
                        </li>
                      );
                    }
                  }

                  // Executive format: Name — Title
                  const execParts = cleaned.split('—');
                  if (execParts.length === 2) {
                    return (
                      <li key={lIdx} className="flex items-baseline justify-between gap-4 text-xs">
                        <span className="text-zinc-200 font-semibold">{execParts[0].trim()}</span>
                        <span className="text-zinc-400">{execParts[1].trim()}</span>
                      </li>
                    );
                  }

                  return (
                    <li key={lIdx} className="text-zinc-300">
                      {cleaned}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        }

        if (sec.type === 'footer' && sec.rawLines) {
          return (
            <div key={sIdx} className="pt-2 border-t border-[#222] text-xs font-mono text-zinc-400">
              {sec.rawLines.join(' ')}
            </div>
          );
        }

        return (
          <div key={sIdx} className="space-y-1 text-zinc-300 text-[13px]">
            {sec.heading && (
              <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] border-b border-[#2e2e2e] pb-1">
                {sec.heading}
              </div>
            )}
            {sec.rawLines?.map((rl, rIdx) => (
              <div key={rIdx}>{rl}</div>
            ))}
          </div>
        );
      })}
      {quoteStrip && !renderedQuoteStrip && (
        <div key="quote-strip-fallback">{quoteStrip}</div>
      )}
    </div>
  );
};

/**
 * Render structured ANR (Analyst Consensus) Report
 */
interface StructuredAnrReportProps {
  rawText: string;
  consensusLabel?: string;
  consensusColorClass?: string;
  onSelectTicker?: (ticker: string) => void;
}

interface AnrMetricBoxProps {
  label: string;
  value: React.ReactNode;
  valueClassName?: string;
  footer?: React.ReactNode;
  title?: string;
  className?: string;
}

export const AnrBoxFooter: React.FC<{ bar?: React.ReactNode; caption: string }> = ({
  bar,
  caption,
}) => (
  <div className="mt-2 space-y-1.5">
    <div className="h-2 w-full rounded-xs bg-zinc-900 overflow-hidden">{bar}</div>
    <div className="h-4 text-xs font-mono text-zinc-400 leading-4 truncate" title={caption}>
      {caption}
    </div>
  </div>
);

export const AnrMetricBox: React.FC<AnrMetricBoxProps> = ({
  label,
  value,
  valueClassName = 'text-zinc-100',
  footer,
  title,
  className = '',
}) => (
  <div
    className={`bg-zinc-900/40 border border-[#333] rounded px-4 py-3 flex flex-col justify-start ${className}`.trim()}
    title={title}
  >
    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400 leading-4 mb-2">
      {label}
    </span>
    <div className="h-10 flex items-center">
      <span
        className={`text-2xl sm:text-3xl font-extrabold font-mono leading-none ${valueClassName}`}
      >
        {value}
      </span>
    </div>
    {footer}
  </div>
);

export const StructuredAnrReport: React.FC<StructuredAnrReportProps> = ({
  rawText,
  consensusLabel,
  consensusColorClass = 'text-zinc-300',
  onSelectTicker,
}) => {
  if (!rawText.trim()) return null;

  const lines = rawText.split('\n');

  // Extract Rating Breakdown Table
  const { tableRows, remainingLines } = parseAnrTable(lines);

  interface Section {
    type: 'summary' | 'table' | 'drivers' | 'footer' | 'raw';
    heading?: string;
    metrics?: MetricItem[];
    listItems?: string[];
    rawLines?: string[];
  }

  const sections: Section[] = [];
  let currentSection: Section | null = null;
  let yahooConsensusText: string | null = null;

  // Process remaining lines
  for (let i = 0; i < remainingLines.length; i++) {
    const line = remainingLines[i];
    const trimmed = line.trim();

    if (isDividerLine(line)) {
      continue;
    }

    if (!trimmed) {
      continue;
    }

    if (isSectionHeading(line)) {
      if (currentSection) {
        sections.push(currentSection);
      }
      if (trimmed.startsWith('RATING BREAKDOWN')) {
        currentSection = { type: 'table', heading: trimmed };
      } else if (trimmed === 'KEY FUNDAMENTAL DRIVERS') {
        currentSection = { type: 'drivers', heading: trimmed, listItems: [] };
      } else {
        currentSection = { type: 'raw', heading: trimmed, rawLines: [] };
      }
      continue;
    }

    if (trimmed.startsWith('SOURCE:')) {
      if (
        trimmed.toUpperCase() === 'SOURCE: YAHOO FINANCE LIVE STREAM' ||
        trimmed.toUpperCase() === 'SOURCE: YAHOO FINANCE ANALYST DATA'
      ) {
        continue;
      }
      if (currentSection) {
        sections.push(currentSection);
      }
      currentSection = { type: 'footer', rawLines: [trimmed] };
      continue;
    }

    if (!currentSection && trimmed.startsWith('YAHOO CONSENSUS:')) {
      yahooConsensusText = trimmed.replace(/^YAHOO CONSENSUS:\s*/i, '').trim();
      continue;
    }

    // Top summary section (RECOMMENDATION, CURRENT PRICE, TARGET MEAN, TARGET RANGE)
    if (
      !currentSection &&
      (trimmed.startsWith('RECOMMENDATION') ||
        trimmed.startsWith('CURRENT PRICE') ||
        trimmed.startsWith('TARGET MEAN') ||
        trimmed.startsWith('TARGET RANGE'))
    ) {
      if (!currentSection || (currentSection as Section).type !== 'summary') {
        currentSection = { type: 'summary', metrics: [] };
      }
      const items = parseMetricPair(line);
      currentSection.metrics!.push(...items);
      continue;
    }

    if (currentSection) {
      if (currentSection.type === 'drivers') {
        currentSection.listItems!.push(trimmed);
      } else if (currentSection.type === 'footer') {
        currentSection.rawLines!.push(trimmed);
      } else {
        if (!currentSection.rawLines) currentSection.rawLines = [];
        currentSection.rawLines.push(trimmed);
      }
    } else {
      sections.push({ type: 'raw', rawLines: [trimmed] });
    }
  }

  if (currentSection) {
    sections.push(currentSection);
  }

  return (
    <div className="font-sans space-y-5 text-zinc-300">
      {sections.map((sec, sIdx) => {
        if (sec.type === 'summary' && sec.metrics) {
          const recMetric = sec.metrics.find((m) => m.label.toUpperCase() === 'RECOMMENDATION');
          const meanMetric = sec.metrics.find((m) => m.label.toUpperCase() === 'MEAN');
          const countMetric = sec.metrics.find((m) => m.label.toUpperCase() === 'ANALYST COUNT');
          const otherMetrics = sec.metrics.filter(
            (m) =>
              m.label.toUpperCase() !== 'RECOMMENDATION' &&
              m.label.toUpperCase() !== 'MEAN' &&
              m.label.toUpperCase() !== 'ANALYST COUNT'
          );
          const meanMatch = meanMetric?.value.match(/(\d+(?:\.\d+)?)/);
          const parsedMean = meanMatch ? parseFloat(meanMatch[1]) : null;
          const validMean = parsedMean !== null && Number.isFinite(parsedMean) ? parsedMean : null;
          const gaugePct =
            validMean !== null
              ? Math.max(0, Math.min(100, ((validMean - 1) / 4) * 100))
              : null;

          const currentRow =
            tableRows.find((r) => r.period.trim().toLowerCase() === '0m') || tableRows[0];
          const sb = currentRow ? Number(currentRow.strongBuy) || 0 : 0;
          const b = currentRow ? Number(currentRow.buy) || 0 : 0;
          const h = currentRow ? Number(currentRow.hold) || 0 : 0;
          const s = currentRow ? Number(currentRow.sell) || 0 : 0;
          const ss = currentRow ? Number(currentRow.strongSell) || 0 : 0;
          const distTotal = sb + b + h + s + ss;

          const activeTier = (consensusLabel || recMetric?.value || '').trim().toUpperCase();
          const tierSegments = [
            { label: 'STRONG BUY', colorClass: 'bg-[#00ff00]' },
            { label: 'BUY', colorClass: 'bg-[#00ff00]/65' },
            { label: 'HOLD', colorClass: 'bg-[#ff9900]' },
            { label: 'SELL', colorClass: 'bg-[#ff4444]/70' },
            { label: 'STRONG SELL', colorClass: 'bg-[#ff4444]' },
          ];
          const yahooKeyOnly = yahooConsensusText
            ? yahooConsensusText.split('(')[0].trim().toUpperCase()
            : null;
          const recCaption =
            distTotal === 0 || activeTier === 'N/A'
              ? 'N/A'
              : yahooKeyOnly
                ? `YAHOO: ${yahooKeyOnly}`
                : 'CONSENSUS TIER';

          const meanCaption = validMean !== null ? 'LOWER = MORE BULLISH' : 'N/A';
          const countCaption =
            distTotal > 0
              ? `${sb + b} BUY · ${h} HOLD · ${s + ss} SELL`
              : 'N/A';

          return (
            <div key={sIdx} className="space-y-3">
              {(recMetric || meanMetric || countMetric) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-3xl">
                  {recMetric && (
                    <AnrMetricBox
                      label="RECOMMENDATION"
                      value={consensusLabel || recMetric.value}
                      valueClassName={`uppercase tracking-wider ${consensusColorClass}`}
                      title={yahooConsensusText ? `Yahoo consensus: ${yahooConsensusText}` : undefined}
                      footer={
                        <AnrBoxFooter
                          caption={recCaption}
                          bar={
                            distTotal > 0 && activeTier !== 'N/A' ? (
                              <div className="flex h-full w-full gap-0.5">
                                {tierSegments.map((seg, idx) => (
                                  <div
                                    key={seg.label}
                                    className={`h-full flex-1 anr-fade ${seg.colorClass}`}
                                    style={{
                                      '--anr-opacity': activeTier === seg.label ? 1 : 0.2,
                                      '--anr-delay': `${idx * 70}ms`,
                                    } as React.CSSProperties}
                                  />
                                ))}
                              </div>
                            ) : null
                          }
                        />
                      }
                    />
                  )}
                  {(meanMetric || recMetric) && (
                    <AnrMetricBox
                      label="MEAN SCORE"
                      value={
                        validMean !== null ? (
                          <>
                            <span className="tabular-nums">{validMean.toFixed(2)}</span>
                            <span className="text-sm text-zinc-400 font-normal ml-1.5">/ 5</span>
                          </>
                        ) : (
                          'N/A'
                        )
                      }
                      valueClassName={validMean !== null ? consensusColorClass : 'text-zinc-400'}
                      footer={
                        <AnrBoxFooter
                          caption={meanCaption}
                          bar={
                            gaugePct !== null ? (
                              <div className="relative h-full w-full bg-gradient-to-r from-[#00ff00] via-[#ff9900] to-[#ff4444]">
                                <div
                                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2.5 rounded-xs bg-white border border-black shadow anr-marker"
                                  style={{ left: `${gaugePct}%`, '--anr-left': `${gaugePct}%` } as React.CSSProperties}
                                />
                              </div>
                            ) : null
                          }
                        />
                      }
                    />
                  )}
                  {countMetric && (
                    <AnrMetricBox
                      label="ANALYST COUNT"
                      value={countMetric.value}
                      valueClassName="tabular-nums text-zinc-100"
                      footer={
                        <AnrBoxFooter
                          caption={countCaption}
                          bar={
                            distTotal > 0 ? (
                              <div className="flex h-full w-full anr-grow">
                                {[
                                  { count: sb, colorClass: 'bg-[#00ff00]' },
                                  { count: b, colorClass: 'bg-[#00ff00]/65' },
                                  { count: h, colorClass: 'bg-[#ff9900]' },
                                  { count: s, colorClass: 'bg-[#ff4444]/70' },
                                  { count: ss, colorClass: 'bg-[#ff4444]' },
                                ].map((seg, idx) =>
                                  seg.count > 0 ? (
                                    <div
                                      key={idx}
                                      className={`h-full ${seg.colorClass}`}
                                      style={{ width: `${(seg.count / distTotal) * 100}%` }}
                                    />
                                  ) : null
                                )}
                              </div>
                            ) : null
                          }
                        />
                      }
                    />
                  )}
                </div>
              )}

              {otherMetrics.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 p-3 rounded bg-zinc-900/30 border border-[#222]">
                  {otherMetrics.map((m, mIdx) => (
                    <div key={mIdx} className="flex items-baseline gap-2 text-xs leading-normal">
                      <span className="text-zinc-400 font-medium uppercase tracking-wider shrink-0">
                        {m.label}:
                      </span>
                      <span className="text-zinc-100 font-semibold tabular-nums font-mono truncate">
                        {m.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }

        if (sec.type === 'table') {
          return (
            <RatingBreakdownSection
              key={sIdx}
              heading={sec.heading || 'RATING BREAKDOWN (BY PERIOD)'}
              tableRows={tableRows}
            />
          );
        }

        if (sec.type === 'drivers' && sec.listItems) {
          const parseNum = (s: string): number | null => {
            const cleaned = s.replace(/[%x,\s]/g, '');
            if (!cleaned || cleaned === 'N/A' || cleaned === '--' || cleaned === '-') return null;
            const n = Number(cleaned);
            return Number.isFinite(n) ? n : null;
          };

          let revRaw = 'N/A';
          let revVal: number | null = null;
          let earnRaw = 'N/A';
          let earnVal: number | null = null;
          let grossRaw = 'N/A';
          let grossVal: number | null = null;
          let operRaw = 'N/A';
          let operVal: number | null = null;
          let peRaw = 'N/A';
          let peVal: number | null = null;
          const extraItems: string[] = [];

          for (const item of sec.listItems) {
            const cleaned = item.startsWith('•') ? item.slice(1).trim() : item;
            const colonIdx = cleaned.indexOf(':');
            if (colonIdx === -1) {
              if (cleaned) extraItems.push(cleaned);
              continue;
            }
            const label = cleaned.slice(0, colonIdx).trim().toLowerCase();
            const val = cleaned.slice(colonIdx + 1).trim();

            if (label.includes('revenue growth')) {
              revRaw = val || 'N/A';
              revVal = parseNum(val);
            } else if (label.includes('earnings growth')) {
              earnRaw = val || 'N/A';
              earnVal = parseNum(val);
            } else if (label.includes('gross') && label.includes('margin')) {
              const parts = val.split('/').map((p) => p.trim());
              grossRaw = parts[0] || 'N/A';
              grossVal = parseNum(grossRaw);
              if (parts[1] !== undefined) {
                operRaw = parts[1] || 'N/A';
                operVal = parseNum(operRaw);
              }
            } else if (label.includes('forward p/e')) {
              peRaw = val || 'N/A';
              peVal = parseNum(val);
            } else {
              extraItems.push(cleaned);
            }
          }

          return (
            <KeyFundamentalDriversCards
              key={sIdx}
              heading={sec.heading || 'KEY FUNDAMENTAL DRIVERS'}
              revRaw={revRaw}
              revVal={revVal}
              earnRaw={earnRaw}
              earnVal={earnVal}
              grossRaw={grossRaw}
              grossVal={grossVal}
              operRaw={operRaw}
              operVal={operVal}
              peRaw={peRaw}
              peVal={peVal}
              extraItems={extraItems}
            />
          );
        }

        if (sec.type === 'footer' && sec.rawLines) {
          return (
            <div key={sIdx} className="pt-2 border-t border-[#222] text-xs font-mono text-zinc-400">
              {sec.rawLines.join(' ')}
            </div>
          );
        }

        return (
          <div key={sIdx} className="space-y-1 text-zinc-300 text-[13px]">
            {sec.heading && (
              <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] border-b border-[#2e2e2e] pb-1">
                {sec.heading}
              </div>
            )}
            {sec.rawLines?.map((rl, rIdx) => (
              <div key={rIdx}>{rl}</div>
            ))}
          </div>
        );
      })}
    </div>
  );
};
