import React from 'react';

/**
 * Structured parsing and rendering for Security Analytics (DES) and Analyst Consensus (ANR) reports.
 */

export interface MetricItem {
  label: string;
  value: string;
}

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
          const countMetric = sec.metrics.find((m) => m.label.toUpperCase() === 'ANALYST COUNT');
          const otherMetrics = sec.metrics.filter(
            (m) => m.label.toUpperCase() !== 'RECOMMENDATION' && m.label.toUpperCase() !== 'ANALYST COUNT'
          );

          return (
            <div key={sIdx} className="space-y-3">
              {(recMetric || countMetric) && (
                <div className="flex flex-col sm:flex-row sm:items-stretch gap-3 w-full sm:w-fit">
                  {recMetric && (
                    <div className="bg-zinc-900/50 border border-[#333] rounded px-4 py-3 flex flex-col justify-center min-w-[180px]">
                      <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                        RECOMMENDATION
                      </span>
                      <span
                        className={`text-2xl sm:text-3xl font-extrabold font-mono uppercase tracking-wider leading-none ${consensusColorClass}`}
                      >
                        {consensusLabel || recMetric.value}
                      </span>
                    </div>
                  )}
                  {countMetric && (
                    <div className="bg-zinc-900/30 border border-[#2a2a2a] rounded px-4 py-3 flex flex-col justify-center">
                      <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1">
                        ANALYST COUNT
                      </span>
                      <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-zinc-100 leading-none">
                        {countMetric.value}
                      </span>
                    </div>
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
          const ratingCategories = [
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

          return (
            <div key={sIdx} className="space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] border-b border-[#2e2e2e] pb-1">
                {sec.heading || 'RATING BREAKDOWN (BY PERIOD)'}
              </div>

              {tableRows.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {tableRows.slice(0, 3).map((row, rIdx) => {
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
                          {ratingCategories.map((cat) => {
                            const count = counts[cat.key];
                            const pct = total > 0 ? (count / total) * 100 : 0;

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
                                    {count}
                                  </span>
                                </div>
                                <div className="h-1.5 w-full rounded-xs bg-zinc-900 overflow-hidden">
                                  {count > 0 && (
                                    <div
                                      style={{ width: `${pct}%` }}
                                      className={`h-full ${cat.barClass}`}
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
        }

        if (sec.type === 'drivers' && sec.listItems) {
          return (
            <div key={sIdx} className="space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#ff9900] border-b border-[#2e2e2e] pb-1">
                {sec.heading}
              </div>
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {sec.listItems.map((item, lIdx) => {
                  const cleaned = item.startsWith('•') ? item.slice(1).trim() : item;
                  const colonIdx = cleaned.indexOf(':');
                  if (colonIdx !== -1) {
                    const label = cleaned.slice(0, colonIdx).trim();
                    const val = cleaned.slice(colonIdx + 1).trim();
                    return (
                      <li
                        key={lIdx}
                        className="flex items-baseline justify-between gap-4 px-3 py-2 rounded bg-zinc-900/25 border border-[#222] text-xs"
                      >
                        <span className="text-zinc-400 font-medium">{label}</span>
                        <span className="text-zinc-100 font-semibold tabular-nums font-mono text-right">
                          {val}
                        </span>
                      </li>
                    );
                  }
                  return (
                    <li
                      key={lIdx}
                      className="px-3 py-2 rounded bg-zinc-900/25 border border-[#222] text-xs text-zinc-300"
                    >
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
    </div>
  );
};
