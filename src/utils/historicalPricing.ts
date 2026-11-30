import type { StockData } from '../types';

export type HistoricalPriceBar = StockData['history'][number] & {
  isMarketCloseSnapshot?: boolean;
};

export interface AlphaVantageIntradayParseResult {
  bars: HistoricalPriceBar[];
  rateLimited: boolean;
  premiumRestricted: boolean;
  notice: string | null;
  errorMessage: string | null;
}

/**
 * Identifies legitimate exchange market-closing price snapshots emitted by Yahoo Finance
 * at 16:00 ET (open === high === low === close with zero interval volume, because regular
 * 15:30-16:00 trading volume is already recorded in the 15:30 hourly bar).
 */
export function isClosingPriceSnapshotBar(bar: {
  date?: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}): boolean {
  if (!bar) return false;
  const isFlat =
    Number.isFinite(bar.open) &&
    bar.open === bar.high &&
    bar.high === bar.low &&
    bar.low === bar.close;
  if (!isFlat || bar.volume !== 0) return false;
  return typeof bar.date === 'string' && /(?:^|\s)16:00(?::00)?$/.test(bar.date.trim());
}

/**
 * Formats a Unix timestamp (seconds) in US Eastern Time for the Historical Price hourly log.
 * Includes the 2-digit year when records span multiple calendar years so dates stay unambiguous.
 */
export function formatHistoricalHourlyTimestamp(tsSeconds: number, includeYear: boolean): string {
  const date = new Date(tsSeconds * 1000);
  const md = date.toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    month: 'numeric',
    day: 'numeric',
    ...(includeYear ? { year: '2-digit' as const } : {}),
  });
  const hm = date.toLocaleTimeString('en-US', {
    timeZone: 'America/New_York',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${md} ${hm}`;
}

/**
 * Deduplicates historical bars by timestamp (or formatted date fallback) and returns
 * them strictly ordered newest-first. When duplicate timestamps occur, prefers the record
 * with higher positive volume so legitimate trading bars are never overwritten by zero-volume duplicates.
 */
export function deduplicateAndSortHistoricalBars(
  bars: HistoricalPriceBar[]
): HistoricalPriceBar[] {
  if (!Array.isArray(bars) || bars.length === 0) return [];

  const byKey = new Map<string, HistoricalPriceBar>();
  for (const bar of bars) {
    if (
      !bar ||
      typeof bar.open !== 'number' ||
      typeof bar.high !== 'number' ||
      typeof bar.low !== 'number' ||
      typeof bar.close !== 'number' ||
      !Number.isFinite(bar.open) ||
      !Number.isFinite(bar.high) ||
      !Number.isFinite(bar.low) ||
      !Number.isFinite(bar.close)
    ) {
      continue;
    }

    const ts = typeof bar.timestamp === 'number' && Number.isFinite(bar.timestamp) ? bar.timestamp : 0;
    const key = ts > 0 ? `ts:${ts}` : `dt:${bar.date}`;
    const normalized: HistoricalPriceBar = {
      ...bar,
      timestamp: ts,
      volume: typeof bar.volume === 'number' && Number.isFinite(bar.volume) ? bar.volume : 0,
      isMarketCloseSnapshot:
        bar.isMarketCloseSnapshot ?? isClosingPriceSnapshotBar(bar),
    };

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, normalized);
    } else if (normalized.volume > existing.volume) {
      byKey.set(key, normalized);
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const tsA = typeof a.timestamp === 'number' ? a.timestamp : 0;
    const tsB = typeof b.timestamp === 'number' ? b.timestamp : 0;
    if (tsA !== tsB) return tsB - tsA;
    return String(b.date || '').localeCompare(String(a.date || ''));
  });
}

/**
 * Counts distinct US Eastern trading dates represented in a historical bar list.
 */
export function countDistinctTradingDays(bars: HistoricalPriceBar[]): number {
  if (!Array.isArray(bars) || bars.length === 0) return 0;
  const days = new Set<string>();
  for (const bar of bars) {
    if (typeof bar.timestamp === 'number' && bar.timestamp > 0) {
      const dayKey = new Date(bar.timestamp * 1000).toLocaleDateString('en-US', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      days.add(dayKey);
    } else if (typeof bar.date === 'string' && bar.date.trim()) {
      days.add(bar.date.trim().split(' ')[0]);
    }
  }
  return days.size;
}

/**
 * Parses an Alpha Vantage US Eastern timestamp string ("YYYY-MM-DD HH:mm:ss")
 * into Unix epoch seconds accurately accounting for EST (-05:00) vs EDT (-04:00).
 */
export function parseEasternTimestampToSeconds(raw: string): number {
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return 0;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6] || '0');

  // Approximate UTC then refine offset using America/New_York wall-clock check
  const guessUtcMs = Date.UTC(year, month - 1, day, hour + 5, minute, second);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(guessUtcMs));

  const renderedHour = Number(parts.find((p) => p.type === 'hour')?.value ?? hour);
  const deltaHours = renderedHour - hour;
  let adjustedMs = guessUtcMs;
  if (deltaHours === 1 || deltaHours === -23) {
    // Daylight saving time (EDT = UTC-4, so UTC is 1 hour earlier than EST guess)
    adjustedMs = guessUtcMs - 3600_000;
  } else if (deltaHours === -1 || deltaHours === 23) {
    adjustedMs = guessUtcMs + 3600_000;
  }
  return Math.floor(adjustedMs / 1000);
}

/**
 * Parses Alpha Vantage TIME_SERIES_INTRADAY (60min) payload into normalized,
 * deduplicated, newest-first HistoricalPriceBar entries while identifying rate-limit
 * or premium subscription notices cleanly.
 */
export function parseAlphaVantageIntradayBars(rawPayload: any): AlphaVantageIntradayParseResult {
  if (!rawPayload || typeof rawPayload !== 'object') {
    return {
      bars: [],
      rateLimited: false,
      premiumRestricted: false,
      notice: null,
      errorMessage: 'Empty Alpha Vantage response.',
    };
  }

  const noticeText =
    typeof rawPayload.Information === 'string'
      ? rawPayload.Information
      : typeof rawPayload.Note === 'string'
      ? rawPayload.Note
      : null;

  const errorMessage =
    typeof rawPayload['Error Message'] === 'string' ? rawPayload['Error Message'] : null;

  const premiumRestricted = Boolean(
    noticeText && /premium|subscription|paid|outputsize/i.test(noticeText)
  );
  const rateLimited = Boolean(
    noticeText && /rate limit|25 requests|per day|per minute|higher api call frequency/i.test(noticeText)
  );

  const seriesKey = Object.keys(rawPayload).find((k) => /^Time Series \(\d+min\)$/i.test(k));
  const series = seriesKey ? rawPayload[seriesKey] : null;
  if (!series || typeof series !== 'object') {
    return {
      bars: [],
      rateLimited,
      premiumRestricted,
      notice: noticeText,
      errorMessage,
    };
  }

  const rawEntries = Object.entries(series);
  const years = new Set<string>();
  for (const [tsStr] of rawEntries) {
    const y = tsStr.slice(0, 4);
    if (/^\d{4}$/.test(y)) years.add(y);
  }
  const includeYear = years.size > 1;

  const parsed: HistoricalPriceBar[] = [];
  for (const [tsStr, row] of rawEntries) {
    const rec = row as Record<string, string>;
    const open = parseFloat(rec?.['1. open']);
    const high = parseFloat(rec?.['2. high']);
    const low = parseFloat(rec?.['3. low']);
    const close = parseFloat(rec?.['4. close']);
    const volume = parseInt(rec?.['5. volume'] || '0', 10);
    if (
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close)
    ) {
      continue;
    }

    const timestamp = parseEasternTimestampToSeconds(tsStr);
    const formattedDate =
      timestamp > 0
        ? formatHistoricalHourlyTimestamp(timestamp, includeYear)
        : tsStr.slice(0, 16);

    const bar: HistoricalPriceBar = {
      date: formattedDate,
      timestamp,
      open: parseFloat(open.toFixed(3)),
      high: parseFloat(high.toFixed(3)),
      low: parseFloat(low.toFixed(3)),
      close: parseFloat(close.toFixed(3)),
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    };
    bar.isMarketCloseSnapshot = isClosingPriceSnapshotBar(bar);
    parsed.push(bar);
  }

  return {
    bars: deduplicateAndSortHistoricalBars(parsed),
    rateLimited,
    premiumRestricted,
    notice: noticeText,
    errorMessage,
  };
}

/**
 * Selects the richer non-empty historical bar set so a transient incomplete response
 * never silently replaces valid historical data already held for the same symbol.
 */
export function selectBestHistoricalBars(
  incoming: HistoricalPriceBar[],
  existing: HistoricalPriceBar[]
): HistoricalPriceBar[] {
  const cleanIncoming = deduplicateAndSortHistoricalBars(incoming);
  const cleanExisting = deduplicateAndSortHistoricalBars(existing);
  if (cleanIncoming.length === 0) return cleanExisting;
  if (cleanExisting.length === 0) return cleanIncoming;
  // Never downgrade a richer historical dataset to a severely truncated response
  if (cleanIncoming.length < cleanExisting.length && cleanIncoming.length <= 20) {
    return cleanExisting;
  }
  return cleanIncoming;
}

export interface AlphaVantageEarningsParseResult {
  reportedDates: string[];
  rateLimited: boolean;
  premiumRestricted: boolean;
  notice: string | null;
  errorMessage: string | null;
}

/**
 * Validates that a string is a real ISO calendar date in YYYY-MM-DD format.
 */
export function isValidIsoCalendarDate(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  const m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Parses Alpha Vantage EARNINGS API payloads and extracts validated quarterly
 * `reportedDate` strings (YYYY-MM-DD), strictly ignoring `fiscalDateEnding`
 * and `annualEarnings`.
 */
export function parseAlphaVantageEarningsDates(
  rawPayload: unknown
): AlphaVantageEarningsParseResult {
  if (!rawPayload || typeof rawPayload !== 'object') {
    return {
      reportedDates: [],
      rateLimited: false,
      premiumRestricted: false,
      notice: null,
      errorMessage: 'Empty Alpha Vantage earnings response.',
    };
  }

  const payload = rawPayload as Record<string, unknown>;
  const noticeText =
    typeof payload.Information === 'string'
      ? payload.Information
      : typeof payload.Note === 'string'
      ? payload.Note
      : null;

  const errorMessage =
    typeof payload['Error Message'] === 'string' ? payload['Error Message'] : null;

  const premiumRestricted = Boolean(
    noticeText && /premium|subscription|paid/i.test(noticeText)
  );
  const rateLimited = Boolean(
    noticeText && /rate limit|25 requests|per day|per minute|higher api call frequency/i.test(noticeText)
  );

  const quarterly = payload.quarterlyEarnings;
  if (!Array.isArray(quarterly)) {
    return {
      reportedDates: [],
      rateLimited,
      premiumRestricted,
      notice: noticeText,
      errorMessage,
    };
  }

  const uniqueDates = new Set<string>();
  for (const record of quarterly) {
    if (!record || typeof record !== 'object') continue;
    const rawReportedDate = (record as Record<string, unknown>).reportedDate;
    if (isValidIsoCalendarDate(rawReportedDate)) {
      uniqueDates.add(rawReportedDate.trim());
    }
  }

  return {
    reportedDates: Array.from(uniqueDates).sort((a, b) => b.localeCompare(a)),
    rateLimited,
    premiumRestricted,
    notice: noticeText,
    errorMessage,
  };
}

/**
 * Derives the US Eastern Time (America/New_York) calendar date (YYYY-MM-DD) for a
 * Historical Price Log bar using the same timezone convention as timestamp display
 * and trading-day counting. Never fabricates a year if none is present.
 */
export function getHistoricalBarEasternIsoDate(
  bar: Pick<HistoricalPriceBar, 'timestamp' | 'date'>
): string | null {
  if (!bar) return null;

  if (typeof bar.timestamp === 'number' && Number.isFinite(bar.timestamp) && bar.timestamp > 0) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date(bar.timestamp * 1000));

    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      const iso = `${year}-${month}-${day}`;
      return isValidIsoCalendarDate(iso) ? iso : null;
    }
  }

  if (typeof bar.date === 'string') {
    const trimmed = bar.date.trim();
    const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:\b|\s|$)/);
    if (isoMatch && isValidIsoCalendarDate(isoMatch[1])) {
      return isoMatch[1];
    }

    const usWithYearMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:\s|$)/);
    if (usWithYearMatch) {
      const month = usWithYearMatch[1].padStart(2, '0');
      const day = usWithYearMatch[2].padStart(2, '0');
      const rawYear = usWithYearMatch[3];
      const fullYear = rawYear.length === 2 ? `20${rawYear}` : rawYear;
      const iso = `${fullYear}-${month}-${day}`;
      return isValidIsoCalendarDate(iso) ? iso : null;
    }
  }

  return null;
}

/**
 * Returns the subset of earnings `reportedDate` values (YYYY-MM-DD) that match
 * actual trading dates present in the displayed Historical Price Log bars.
 */
export function matchEarningsDatesToBars(
  reportedDates: readonly string[],
  bars: readonly HistoricalPriceBar[]
): Set<string> {
  const matched = new Set<string>();
  if (!Array.isArray(reportedDates) || reportedDates.length === 0) return matched;
  if (!Array.isArray(bars) || bars.length === 0) return matched;

  const reportedSet = new Set<string>();
  for (const dateStr of reportedDates) {
    if (isValidIsoCalendarDate(dateStr)) {
      reportedSet.add(dateStr.trim());
    }
  }
  if (reportedSet.size === 0) return matched;

  for (const bar of bars) {
    const barIso = getHistoricalBarEasternIsoDate(bar);
    if (barIso && reportedSet.has(barIso)) {
      matched.add(barIso);
    }
  }

  return matched;
}

export interface CorporateActionSplit {
  date: number; // timestamp in seconds
  isoDate: string; // YYYY-MM-DD
  numerator: number;
  denominator: number;
  splitRatio: string;
  multiplier: number; // numerator / denominator (e.g. 8 for 8:1 forward split; 0.1 for 1:10 reverse)
}

/**
 * Extracts and normalizes stock split events from Yahoo Finance chart result metadata.
 *
 * Rules:
 * - Reads `result.events.splits`.
 * - Validates finite positive numbers for numerator and denominator.
 * - Parses and formats effective ISO date in market exchange timezone.
 * - Deduplicates events by effective date.
 * - Sorts chronologically ascending.
 */
export function extractYahooSplits(
  result: any,
  tz = 'America/New_York'
): CorporateActionSplit[] {
  const rawSplits = result?.events?.splits;
  if (!rawSplits || typeof rawSplits !== 'object') {
    return [];
  }

  const byDate = new Map<string, CorporateActionSplit>();

  for (const key of Object.keys(rawSplits)) {
    const entry = rawSplits[key];
    if (!entry || typeof entry !== 'object') continue;

    const rawDate = typeof entry.date === 'number' ? entry.date : Number(key);
    const num = Number(entry.numerator);
    const den = Number(entry.denominator);

    if (
      Number.isFinite(rawDate) &&
      rawDate > 0 &&
      Number.isFinite(num) &&
      num > 0 &&
      Number.isFinite(den) &&
      den > 0
    ) {
      const dt = new Date(rawDate * 1000);
      const isoDate = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(dt);

      const splitRatio =
        typeof entry.splitRatio === 'string' && entry.splitRatio.trim()
          ? entry.splitRatio.trim()
          : `${num}:${den}`;

      if (!byDate.has(isoDate)) {
        byDate.set(isoDate, {
          date: Math.floor(rawDate),
          isoDate,
          numerator: num,
          denominator: den,
          splitRatio,
          multiplier: num / den,
        });
      }
    }
  }

  const splits = Array.from(byDate.values());
  splits.sort((a, b) => a.date - b.date);
  return splits;
}

/**
 * Resolves a reliable market-time anchor timestamp (in seconds) for lookback window calculations.
 *
 * Prevents missing or invalid trailing OHLC bars (e.g. unpopulated provider sessions) from
 * dragging the entire lookback window backwards into older calendar dates.
 *
 * Precedence:
 * 1. meta.regularMarketTime: if finite number > 0.
 * 2. meta.currentTradingPeriod.regular.end: if finite number > 0.
 * 3. Latest finite raw timestamp from the provider's un-filtered result.timestamp array.
 * 4. Fallback anchor (e.g. fallbackNowSeconds or Date.now() / 1000): if finite number > 0.
 */
export function resolveHistoricalWindowAnchorTimestamp(
  result: any,
  fallbackNowSeconds?: number
): number | null {
  const meta = result?.meta;

  const rmt = meta?.regularMarketTime;
  if (typeof rmt === 'number' && Number.isFinite(rmt) && rmt > 0) {
    return Math.floor(rmt);
  }

  const regEnd = meta?.currentTradingPeriod?.regular?.end;
  if (typeof regEnd === 'number' && Number.isFinite(regEnd) && regEnd > 0) {
    return Math.floor(regEnd);
  }

  const rawTimestamps: any[] = Array.isArray(result?.timestamp) ? result.timestamp : [];
  for (let i = rawTimestamps.length - 1; i >= 0; i--) {
    const ts = rawTimestamps[i];
    if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
      return Math.floor(ts);
    }
  }

  if (typeof fallbackNowSeconds === 'number' && Number.isFinite(fallbackNowSeconds) && fallbackNowSeconds > 0) {
    return Math.floor(fallbackNowSeconds);
  }

  return null;
}

export interface ReconstructedDailyBar {
  date: string;
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isMarketCloseSnapshot?: boolean;
  isRecovered?: boolean;
}

interface HourlyObservation {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  hour: number;
  minute: number;
}

/**
 * Validates whether a set of hourly observations constitutes a complete trading session.
 *
 * Rules:
 * - A standard US trading session runs 09:30 to 16:00 ET (6.5 hours).
 * - A scheduled early-close session (e.g. day after Thanksgiving, Christmas Eve) ends at 13:00 ET.
 * - To accept a reconstructed session:
 *   - The opening interval (09:30 ET) MUST be present.
 *   - The closing interval (15:00-16:00 for standard, or 12:30-13:00 for early close) MUST be present.
 *   - At least 5 hourly intervals for a standard session, or at least 3 intervals for an early close.
 */
export function isSessionCoverageComplete(
  obsList: HourlyObservation[],
  isEarlyClose = false
): boolean {
  if (!obsList || obsList.length === 0) return false;

  const minutesList = obsList.map((o) => o.hour * 60 + o.minute);
  const minMin = Math.min(...minutesList);
  const maxMin = Math.max(...minutesList);

  // Must observe market open at 09:30 ET
  if (minMin > 9 * 60 + 35) {
    return false;
  }

  if (isEarlyClose) {
    // Early close ends at 13:00 (780 min); must have observations through at least 12:30 (750 min)
    if (maxMin < 12 * 60 + 30) return false;
    return obsList.length >= 3;
  }

  // Standard session ends at 16:00 (960 min); must have observations through at least 15:30 (930 min)
  if (maxMin < 15 * 60 + 30) return false;
  return obsList.length >= 5;
}

/**
 * Checks whether a given trading date was a scheduled early close in the US equity markets.
 * Includes known early-close schedule rules (e.g., Friday after Thanksgiving, Christmas Eve, July 3rd).
 */
export function isUsMarketEarlyCloseDate(isoDate: string): boolean {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  const d = parseInt(dStr, 10);

  // Day after Thanksgiving: 4th Thursday + 1 day in November
  if (m === 11) {
    // Determine 4th Thursday in November
    const nov1 = new Date(Date.UTC(y, 10, 1));
    const dayOfWeek = nov1.getUTCDay(); // 0 = Sun, 4 = Thu
    const firstThu = 1 + ((4 - dayOfWeek + 7) % 7);
    const fourthThu = firstThu + 21;
    const dayAfter = fourthThu + 1;
    if (d === dayAfter) return true;
  }

  // Christmas Eve (Dec 24) when not on a weekend
  if (m === 12 && d === 24) return true;

  // July 3rd when July 4th falls on a weekday
  if (m === 7 && d === 3) return true;

  return false;
}

/**
 * Reconstructs daily OHLCV bars from verified regular-session hourly observations.
 *
 * Excludes pre-market (< 09:30 ET) and after-hours (> 16:00 ET).
 * Validates strict session coverage before accepting any reconstructed candle.
 */
export function reconstructDailyBarsFromHourly(
  hourlyResult: any,
  intervalForDateLabel = '1M',
  tz = 'America/New_York'
): ReconstructedDailyBar[] {
  const timestamps: number[] = Array.isArray(hourlyResult?.timestamp) ? hourlyResult.timestamp : [];
  const quote = hourlyResult?.indicators?.quote?.[0] || {};
  const opens: any[] = Array.isArray(quote.open) ? quote.open : [];
  const highs: any[] = Array.isArray(quote.high) ? quote.high : [];
  const lows: any[] = Array.isArray(quote.low) ? quote.low : [];
  const closes: any[] = Array.isArray(quote.close) ? quote.close : [];
  const volumes: any[] = Array.isArray(quote.volume) ? quote.volume : [];

  const byDate = new Map<string, HourlyObservation[]>();

  for (let i = 0; i < timestamps.length; i++) {
    const ts = timestamps[i];
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    const v = volumes[i];

    if (
      typeof ts === 'number' &&
      typeof o === 'number' &&
      typeof h === 'number' &&
      typeof l === 'number' &&
      typeof c === 'number' &&
      Number.isFinite(ts) &&
      Number.isFinite(o) &&
      Number.isFinite(h) &&
      Number.isFinite(l) &&
      Number.isFinite(c)
    ) {
      const dt = new Date(ts * 1000);
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(dt);

      const year = parts.find((p) => p.type === 'year')?.value;
      const month = parts.find((p) => p.type === 'month')?.value;
      const day = parts.find((p) => p.type === 'day')?.value;
      const hour = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
      const minute = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);

      if (year && month && day) {
        const dateKey = `${year}-${month}-${day}`;
        const totalMinutes = hour * 60 + minute;
        // Strictly regular trading session: 09:30 to 16:00 ET
        if (totalMinutes >= 9 * 60 + 30 && totalMinutes <= 16 * 60) {
          if (!byDate.has(dateKey)) {
            byDate.set(dateKey, []);
          }
          byDate.get(dateKey)!.push({
            ts,
            open: o,
            high: h,
            low: l,
            close: c,
            volume: typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0,
            hour,
            minute,
          });
        }
      }
    }
  }

  const reconstructed: ReconstructedDailyBar[] = [];

  for (const [dateKey, obsList] of byDate.entries()) {
    obsList.sort((a, b) => a.ts - b.ts);

    const isEarlyClose = isUsMarketEarlyCloseDate(dateKey);
    if (!isSessionCoverageComplete(obsList, isEarlyClose)) {
      continue;
    }

    const [y, m, d] = dateKey.split('-').map(Number);
    const firstObs = obsList[0];
    const dtFirst = new Date(firstObs.ts * 1000);
    const tzOffset = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'shortOffset',
    })
      .formatToParts(dtFirst)
      .find((p) => p.type === 'timeZoneName')?.value;
    let offsetHours = 5;
    if (tzOffset && tzOffset.includes('-04')) {
      offsetHours = 4;
    }
    const canonicalSessionTs = Math.floor(Date.UTC(y, m - 1, d, 9 + offsetHours, 30, 0) / 1000);

    const open = parseFloat(obsList[0].open.toFixed(3));
    const high = parseFloat(Math.max(...obsList.map((o) => o.high)).toFixed(3));
    const low = parseFloat(Math.min(...obsList.map((o) => o.low)).toFixed(3));
    const close = parseFloat(obsList[obsList.length - 1].close.toFixed(3));
    const volume = obsList.reduce((sum, o) => sum + o.volume, 0);

    const formattedDate =
      intervalForDateLabel === '1M'
        ? new Date(canonicalSessionTs * 1000).toLocaleDateString('en-US', {
            timeZone: tz,
            month: 'short',
            year: 'numeric',
          })
        : new Date(canonicalSessionTs * 1000).toLocaleDateString('en-US', {
            timeZone: tz,
            month: 'short',
            day: 'numeric',
          });

    reconstructed.push({
      date: formattedDate,
      timestamp: canonicalSessionTs,
      open,
      high,
      low,
      close,
      volume,
      isMarketCloseSnapshot: false,
      isRecovered: true,
    });
  }

  reconstructed.sort((a, b) => a.timestamp - b.timestamp);
  return reconstructed;
}

/**
 * Merges primary daily bars with reconstructed daily bars.
 * If a date exists in primary daily bars with valid finite OHLC, it is kept.
 * Missing/unpopulated dates are filled from reconstructed bars.
 * Result is sorted chronologically ascending.
 */
export function mergeDailyBarsWithReconstructed(
  primaryBars: any[],
  reconstructedBars: ReconstructedDailyBar[],
  tz = 'America/New_York'
): { bars: any[]; recoveredCount: number } {
  const getDayKey = (ts: number) =>
    new Date(ts * 1000).toLocaleDateString('en-US', { timeZone: tz });

  const byDay = new Map<string, any>();
  for (const bar of primaryBars) {
    if (typeof bar.timestamp === 'number') {
      byDay.set(getDayKey(bar.timestamp), bar);
    }
  }

  let recoveredCount = 0;
  for (const rec of reconstructedBars) {
    const dayKey = getDayKey(rec.timestamp);
    if (!byDay.has(dayKey)) {
      byDay.set(dayKey, rec);
      recoveredCount++;
    }
  }

  const merged = Array.from(byDay.values());
  merged.sort((a, b) => a.timestamp - b.timestamp);
  return { bars: merged, recoveredCount };
}

/**
 * Evaluates whether a historical bar series is stale, accounting for weekends and non-trading days.
 *
 * Rules:
 * - Compares the latest available bar timestamp against the expected latest market session anchor.
 * - Does not flag Friday close as stale when inspected on Saturday or Sunday.
 * - Flags as stale only when more than 3 business days (or > 4 calendar days) have elapsed since
 *   the latest available bar without an intervening weekend justification.
 */
export function isHistoricalDataStale(
  latestBarTs: number,
  marketAnchorTs: number,
  tz = 'America/New_York'
): boolean {
  if (!latestBarTs || !marketAnchorTs || latestBarTs >= marketAnchorTs) {
    return false;
  }

  const barDate = new Date(latestBarTs * 1000);
  const anchorDate = new Date(marketAnchorTs * 1000);

  const barDayStr = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(barDate);
  const anchorDayStr = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(anchorDate);

  if (barDayStr === anchorDayStr) {
    return false;
  }

  // Calculate day difference in calendar days
  const diffDays = Math.floor((anchorDate.getTime() - barDate.getTime()) / (24 * 3600 * 1000));

  // If difference is <= 3 days, check if the anchor is weekend (Sat/Sun) following a Friday bar
  if (diffDays <= 3) {
    const barDayOfWeek = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(barDate);
    const anchorDayOfWeek = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(anchorDate);
    if (barDayOfWeek === 'Fri' && (anchorDayOfWeek === 'Sat' || anchorDayOfWeek === 'Sun')) {
      return false;
    }
  }

  return diffDays > 3;
}

