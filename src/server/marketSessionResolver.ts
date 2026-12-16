/**
 * Market Session Resolver (NYSE / Nasdaq)
 *
 * Official Exchange Calendar Sources:
 * - NYSE Holidays & Trading Hours: https://www.nyse.com/markets/hours-calendars
 * - Nasdaq Trading Schedule: https://www.nasdaqtrader.com/trader.aspx?id=Calendar
 */

export type MarketSessionState = 'PRE' | 'REGULAR' | 'POST' | 'CLOSED' | 'WEEKEND' | 'HOLIDAY';

export interface MarketSessionResolution {
  state: MarketSessionState;
  sessionDate: string; // YYYY-MM-DD of the regular trading session being summarized
  isComplete: boolean;
  asOf: string; // ISO-8601 timestamp
  asOfEt: string; // Formatted ET time, e.g. "16:00 ET"
  timezone: 'America/New_York';
  delayNote: string;
  earlyClose: boolean;
}

export interface ResolveMarketSessionInput {
  now?: Date;
  yahooMarketState?: string;
  regularMarketTimeSec?: number;
}

export const MARKET_TIMEZONE = 'America/New_York' as const;

// Earliest daily data across the 4 required indexes (^DJI = 1992-02-01)
export const SUPPORTED_DATA_FLOOR = '1992-02-01' as const;

export const US_MARKET_HOLIDAY_NAMES: Record<string, string> = {
  '2026-01-01': "New Year's Day",
  '2026-01-19': 'Martin Luther King Jr. Day',
  '2026-02-16': "Washington's Birthday",
  '2026-04-03': 'Good Friday',
  '2026-05-25': 'Memorial Day',
  '2026-06-19': 'Juneteenth National Independence Day',
  '2026-07-03': 'Independence Day (Observed)',
  '2026-09-07': 'Labor Day',
  '2026-11-26': 'Thanksgiving Day',
  '2026-12-25': 'Christmas Day',
  '2027-01-01': "New Year's Day",
  '2027-01-18': 'Martin Luther King Jr. Day',
  '2027-02-15': "Washington's Birthday",
  '2027-03-26': 'Good Friday',
  '2027-05-31': 'Memorial Day',
  '2027-06-18': 'Juneteenth (Observed)',
  '2027-07-05': 'Independence Day (Observed)',
  '2027-09-06': 'Labor Day',
  '2027-11-25': 'Thanksgiving Day',
  '2027-12-24': 'Christmas Day (Observed)',
};

// Official NYSE/Nasdaq full-day market holidays (2026-2027)
export const US_MARKET_HOLIDAYS = new Set<string>([
  // 2026
  '2026-01-01', // New Year's Day
  '2026-01-19', // Martin Luther King Jr. Day
  '2026-02-16', // Washington's Birthday
  '2026-04-03', // Good Friday
  '2026-05-25', // Memorial Day
  '2026-06-19', // Juneteenth National Independence Day
  '2026-07-03', // Independence Day (Observed)
  '2026-09-07', // Labor Day
  '2026-11-26', // Thanksgiving Day
  '2026-12-25', // Christmas Day
  // 2027
  '2027-01-01', // New Year's Day
  '2027-01-18', // Martin Luther King Jr. Day
  '2027-02-15', // Washington's Birthday
  '2027-03-26', // Good Friday
  '2027-05-31', // Memorial Day
  '2027-06-18', // Juneteenth (Observed)
  '2027-07-05', // Independence Day (Observed)
  '2027-09-06', // Labor Day
  '2027-11-25', // Thanksgiving Day
  '2027-12-24', // Christmas Day (Observed)
]);

// Official NYSE/Nasdaq 1:00 PM ET early-close sessions (2026-2027)
export const US_MARKET_EARLY_CLOSES = new Set<string>([
  '2026-11-27', // Day after Thanksgiving 2026
  '2026-12-24', // Christmas Eve 2026
  '2027-11-26', // Day after Thanksgiving 2027
]);

function getEtParts(date: Date): {
  dateStr: string;
  weekday: number; // 0=Sun..6=Sat
  hour: number;
  minute: number;
  minutesSinceMidnight: number;
} {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: MARKET_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = map.year;
  const month = map.month;
  const day = map.day;
  const hour = Number(map.hour === '24' ? '0' : map.hour);
  const minute = Number(map.minute);
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    dateStr: `${year}-${month}-${day}`,
    weekday: weekdayMap[map.weekday] ?? 0,
    hour,
    minute,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

export function isTradingDay(dateStr: string, weekday: number): boolean {
  if (weekday === 0 || weekday === 6) return false;
  if (US_MARKET_HOLIDAYS.has(dateStr)) return false;
  return true;
}

export function getMostRecentCompletedTradingDay(fromDate: Date): string {
  // Walk backwards day by day in ET until we find a valid trading day
  const cursor = new Date(fromDate.getTime());
  for (let i = 0; i < 14; i++) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    const parts = getEtParts(cursor);
    if (isTradingDay(parts.dateStr, parts.weekday)) {
      return parts.dateStr;
    }
  }
  return getEtParts(fromDate).dateStr;
}

export function formatEtTime(date: Date): string {
  const parts = getEtParts(date);
  const hh = String(parts.hour).padStart(2, '0');
  const mm = String(parts.minute).padStart(2, '0');
  return `${hh}:${mm} ET`;
}

export function resolveMarketSession(input: ResolveMarketSessionInput = {}): MarketSessionResolution {
  const now = input.now ?? new Date();
  const et = getEtParts(now);
  const isEarlyCloseToday = US_MARKET_EARLY_CLOSES.has(et.dateStr);
  const closeMinutes = isEarlyCloseToday ? 13 * 60 : 16 * 60; // 13:00 ET or 16:00 ET
  const preOpenMinutes = 4 * 60; // 04:00 ET
  const regularOpenMinutes = 9 * 60 + 30; // 09:30 ET
  const postCloseMinutes = 20 * 60; // 20:00 ET

  const asOfDate =
    typeof input.regularMarketTimeSec === 'number' &&
    Number.isFinite(input.regularMarketTimeSec) &&
    input.regularMarketTimeSec > 0
      ? new Date(input.regularMarketTimeSec * 1000)
      : now;

  let state: MarketSessionState;
  let sessionDate: string;
  let isComplete: boolean;
  let earlyClose = false;

  if (et.weekday === 0 || et.weekday === 6) {
    state = 'WEEKEND';
    sessionDate = getMostRecentCompletedTradingDay(now);
    isComplete = true;
    earlyClose = US_MARKET_EARLY_CLOSES.has(sessionDate);
  } else if (US_MARKET_HOLIDAYS.has(et.dateStr)) {
    state = 'HOLIDAY';
    sessionDate = getMostRecentCompletedTradingDay(now);
    isComplete = true;
    earlyClose = US_MARKET_EARLY_CLOSES.has(sessionDate);
  } else {
    // Weekday, non-holiday
    const yahooState = (input.yahooMarketState || '').toUpperCase();
    if (yahooState === 'REGULAR' && et.minutesSinceMidnight >= regularOpenMinutes && et.minutesSinceMidnight < closeMinutes) {
      state = 'REGULAR';
      sessionDate = et.dateStr;
      isComplete = false;
      earlyClose = isEarlyCloseToday;
    } else if (et.minutesSinceMidnight >= regularOpenMinutes && et.minutesSinceMidnight < closeMinutes) {
      state = 'REGULAR';
      sessionDate = et.dateStr;
      isComplete = false;
      earlyClose = isEarlyCloseToday;
    } else if (et.minutesSinceMidnight >= preOpenMinutes && et.minutesSinceMidnight < regularOpenMinutes) {
      state = 'PRE';
      sessionDate = getMostRecentCompletedTradingDay(now);
      isComplete = true;
      earlyClose = US_MARKET_EARLY_CLOSES.has(sessionDate);
    } else if (et.minutesSinceMidnight >= closeMinutes && et.minutesSinceMidnight < postCloseMinutes) {
      state = 'POST';
      sessionDate = et.dateStr;
      isComplete = true;
      earlyClose = isEarlyCloseToday;
    } else if (et.minutesSinceMidnight < preOpenMinutes) {
      state = 'CLOSED';
      sessionDate = getMostRecentCompletedTradingDay(now);
      isComplete = true;
      earlyClose = US_MARKET_EARLY_CLOSES.has(sessionDate);
    } else {
      state = 'CLOSED';
      sessionDate = et.dateStr;
      isComplete = true;
      earlyClose = isEarlyCloseToday;
    }
  }

  return {
    state,
    sessionDate,
    isComplete,
    asOf: asOfDate.toISOString(),
    asOfEt: formatEtTime(asOfDate),
    timezone: MARKET_TIMEZONE,
    delayNote: 'Yahoo Finance data may be delayed',
    earlyClose,
  };
}

export interface MarketSessionNotice {
  message: string;
  reason: 'weekend' | 'holiday' | 'not_opened';
}

export type ResolvedRequestedSessionResult =
  | {
      ok: true;
      requestedDate: string;
      resolvedSession: MarketSessionResolution;
      isHistorical: boolean;
      notice?: MarketSessionNotice;
    }
  | {
      ok: false;
      error: string;
      code: 'future_date' | 'before_floor';
    };

const SHORT_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function formatShortDayAndDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${SHORT_DAY_NAMES[wd]} ${dateStr}`;
}

function getMostRecentTradingDayBefore(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const cursor = new Date(Date.UTC(y, m - 1, d));
  for (let i = 0; i < 14; i++) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    const s = cursor.toISOString().slice(0, 10);
    const wd = cursor.getUTCDay();
    if (isTradingDay(s, wd)) return s;
  }
  return dateStr;
}

export function resolveRequestedMarketSession(input: {
  requestedDate?: string;
  now?: Date;
  yahooMarketState?: string;
  regularMarketTimeSec?: number;
}): ResolvedRequestedSessionResult {
  const now = input.now ?? new Date();
  const etNow = getEtParts(now);
  const requestedDate = input.requestedDate || etNow.dateStr;

  if (requestedDate > etNow.dateStr) {
    return {
      ok: false,
      error: 'That date has not happened yet.',
      code: 'future_date',
    };
  }

  if (requestedDate < SUPPORTED_DATA_FLOOR) {
    return {
      ok: false,
      error: `Historical market data is only available from ${SUPPORTED_DATA_FLOOR} onward.`,
      code: 'before_floor',
    };
  }

  // Requesting today (in ET)
  if (requestedDate === etNow.dateStr) {
    const resolved = resolveMarketSession({
      now,
      yahooMarketState: input.yahooMarketState,
      regularMarketTimeSec: input.regularMarketTimeSec,
    });
    let notice: MarketSessionNotice | undefined;
    if (resolved.state === 'PRE' || (resolved.state === 'CLOSED' && resolved.sessionDate !== requestedDate)) {
      notice = {
        reason: 'not_opened',
        message: `${formatShortDayAndDate(requestedDate)} session has not opened. Showing ${formatShortDayAndDate(resolved.sessionDate)}.`,
      };
    } else if (resolved.state === 'WEEKEND') {
      notice = {
        reason: 'weekend',
        message: `${formatShortDayAndDate(requestedDate)} was not a trading day (weekend). Showing ${formatShortDayAndDate(resolved.sessionDate)}.`,
      };
    } else if (resolved.state === 'HOLIDAY') {
      const hName = US_MARKET_HOLIDAY_NAMES[requestedDate] || 'market holiday';
      notice = {
        reason: 'holiday',
        message: `${formatShortDayAndDate(requestedDate)} was not a trading day (${hName}). Showing ${formatShortDayAndDate(resolved.sessionDate)}.`,
      };
    }
    return {
      ok: true,
      requestedDate,
      resolvedSession: resolved,
      isHistorical: resolved.sessionDate !== etNow.dateStr || resolved.isComplete,
      ...(notice ? { notice } : {}),
    };
  }

  // Requesting a past date
  const [y, m, d] = requestedDate.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const isWeekend = wd === 0 || wd === 6;
  const isHoliday = US_MARKET_HOLIDAYS.has(requestedDate);

  const sessionDate = isWeekend || isHoliday ? getMostRecentTradingDayBefore(requestedDate) : requestedDate;
  const earlyClose = US_MARKET_EARLY_CLOSES.has(sessionDate);

  let notice: MarketSessionNotice | undefined;
  if (isWeekend) {
    notice = {
      reason: 'weekend',
      message: `${formatShortDayAndDate(requestedDate)} was not a trading day (weekend). Showing ${formatShortDayAndDate(sessionDate)}.`,
    };
  } else if (isHoliday) {
    const hName = US_MARKET_HOLIDAY_NAMES[requestedDate] || 'market holiday';
    notice = {
      reason: 'holiday',
      message: `${formatShortDayAndDate(requestedDate)} was not a trading day (${hName}). Showing ${formatShortDayAndDate(sessionDate)}.`,
    };
  }

  return {
    ok: true,
    requestedDate,
    isHistorical: true,
    resolvedSession: {
      state: 'CLOSED',
      sessionDate,
      isComplete: true,
      asOf: now.toISOString(),
      asOfEt: formatEtTime(now),
      timezone: MARKET_TIMEZONE,
      delayNote: 'Yahoo Finance daily bar close',
      earlyClose,
    },
    ...(notice ? { notice } : {}),
  };
}
