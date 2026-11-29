import React from 'react';
import {
  type CorrelationInsight,
  classifyCorrelationStrength,
} from '../utils/correlation.ts';

export interface InsightRowProps {
  item: CorrelationInsight;
  onPopulateTicker?: (ticker: string) => void;
}

/**
 * InsightRow renders a single analytical observation in the CORRELATION INSIGHTS panel.
 * Uses a two-column responsive layout:
 * - Left column (60-65% on md+): Observation text, clickable tickers, correlation coefficient.
 * - Right column (35-40% on md+): Prominent strength classification aligned to the upper-right corner.
 * On smaller screens, stacks vertically without compression or overflow.
 */
export const InsightRow: React.FC<InsightRowProps> = ({ item, onPopulateTicker }) => {
  // If the item carries a correlation value or is a correlation relationship, compute strength classification
  let primaryConclusion = item.title;
  let secondaryConclusion: string | null = null;
  let toneClass =
    item.tone === 'positive'
      ? 'text-[#00ff00]'
      : item.tone === 'negative'
      ? 'text-[#ff4444]'
      : item.tone === 'warning'
      ? 'text-amber-400'
      : 'text-[#3498db]';

  // Extract correlation coefficient if available:
  // 1. From item.correlation directly
  // 2. From item.metricValue if numeric (e.g. "+0.78" or "-0.65")
  let correlationValue: number | null = null;
  if (item.correlation !== undefined && item.correlation !== null && Number.isFinite(item.correlation)) {
    correlationValue = item.correlation;
  } else if (item.metricValue && /^[\s]*[+-]?\d+(?:\.\d+)?[\s]*$/.test(item.metricValue.trim())) {
    const parsed = parseFloat(item.metricValue.trim());
    if (Number.isFinite(parsed)) {
      correlationValue = parsed;
    }
  }

  if (
    correlationValue !== null ||
    item.category === 'STRONG_RELATIONSHIP' ||
    item.category === 'INVERSE_RELATIONSHIP'
  ) {
    const classification = classifyCorrelationStrength(correlationValue);
    primaryConclusion = classification.primaryHeadline;
    secondaryConclusion = classification.supportingLabel;

    if (classification.tone === 'positive') {
      toneClass = 'text-[#00ff00]';
    } else if (classification.tone === 'negative') {
      toneClass = 'text-[#ff4444]';
    } else {
      toneClass = 'text-zinc-400';
    }
  }

  return (
    <div className="py-3 first:pt-0 last:pb-0 flex flex-col md:flex-row md:items-start md:justify-between gap-3 md:gap-6">
      {/* Left column (60-65%): observation and supporting ticker/correlation value */}
      <div className="md:w-[62%] min-w-0 space-y-1.5">
        <p className="text-xs text-zinc-300 leading-relaxed">{item.summary}</p>
        <div className="text-[13px] font-bold text-zinc-200 tabular-nums">
          {item.metricTickers && item.metricTickers.length === 2 && item.metricValue ? (
            <>
              {onPopulateTicker ? (
                <button
                  type="button"
                  onClick={() => onPopulateTicker(item.metricTickers![0])}
                  title={`Populate ticker input with ${item.metricTickers[0]}`}
                  aria-label={`Populate ticker input with ${item.metricTickers[0]}`}
                  className="text-[#3498db] hover:text-[#ff9900] focus-visible:text-[#ff9900] font-bold cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] rounded-xs"
                >
                  {item.metricTickers[0]}
                </button>
              ) : (
                <span className="text-[#3498db] font-bold">{item.metricTickers[0]}</span>
              )}
              <span className="text-zinc-300"> / </span>
              {onPopulateTicker ? (
                <button
                  type="button"
                  onClick={() => onPopulateTicker(item.metricTickers![1])}
                  title={`Populate ticker input with ${item.metricTickers[1]}`}
                  aria-label={`Populate ticker input with ${item.metricTickers[1]}`}
                  className="text-[#3498db] hover:text-[#ff9900] focus-visible:text-[#ff9900] font-bold cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] rounded-xs"
                >
                  {item.metricTickers[1]}
                </button>
              ) : (
                <span className="text-[#3498db] font-bold">{item.metricTickers[1]}</span>
              )}
              <span>: {item.metricValue}</span>
            </>
          ) : item.metricTickers && item.metricTickers.length === 1 && item.metricValue ? (
            <>
              {onPopulateTicker ? (
                <button
                  type="button"
                  onClick={() => onPopulateTicker(item.metricTickers![0])}
                  title={`Populate ticker input with ${item.metricTickers[0]}`}
                  aria-label={`Populate ticker input with ${item.metricTickers[0]}`}
                  className="text-[#3498db] hover:text-[#ff9900] focus-visible:text-[#ff9900] font-bold cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#ff9900] rounded-xs"
                >
                  {item.metricTickers[0]}
                </button>
              ) : (
                <span className="text-[#3498db] font-bold">{item.metricTickers[0]}</span>
              )}
              <span> {item.metricValue}</span>
            </>
          ) : (
            item.metricLabel
          )}
        </div>
      </div>

      {/* Right column (35-40%): conclusion prominently aligned to upper-right corner */}
      <div className={`md:w-[38%] shrink-0 flex flex-col md:items-end text-left md:text-right ${toneClass}`}>
        <div className="text-2xl font-bold uppercase tracking-tight leading-none">
          {primaryConclusion}
        </div>
        {secondaryConclusion ? (
          <div className="text-xs font-bold uppercase tracking-wider mt-1">
            {secondaryConclusion}
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default InsightRow;
