const MARKET_TZ = 'America/New_York';

export interface ParsedMarketSessionDate {
  dateStr?: string; // YYYY-MM-DD in America/New_York
  isRange: boolean;
  isRelativeToAnchor: boolean;
}

const WEEKDAY_MAP: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export function getEtTodayStr(now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: MARKET_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now);
}

export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getWeekdayOfDateStr(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export const MULTI_DAY_RANGE_RE =
  /\b(?:this\s+week|last\s+week|this\s+month|last\s+month|year\s+to\s+date|ytd)\b/i;

export function parseMarketSessionDate(
  command: string,
  options: { now?: Date; anchorDateStr?: string } = {}
): ParsedMarketSessionDate {
  const cmd = (command || '').trim();
  const todayEt = getEtTodayStr(options.now ?? new Date());
  const anchor = options.anchorDateStr || todayEt;

  if (!cmd) {
    return { isRange: false, isRelativeToAnchor: false };
  }

  if (MULTI_DAY_RANGE_RE.test(cmd)) {
    return { isRange: true, isRelativeToAnchor: false };
  }

  if (/\btomorrow\b/i.test(cmd)) {
    return { dateStr: addDaysToDateStr(todayEt, 1), isRange: false, isRelativeToAnchor: false };
  }

  if (/\b(?:the\s+day\s+before\s+yesterday)\b/i.test(cmd)) {
    return { dateStr: addDaysToDateStr(todayEt, -2), isRange: false, isRelativeToAnchor: false };
  }

  if (/\b(?:the\s+day\s+before)\b/i.test(cmd)) {
    return { dateStr: addDaysToDateStr(anchor, -1), isRange: false, isRelativeToAnchor: Boolean(options.anchorDateStr) };
  }

  if (/\byesterday\b/i.test(cmd)) {
    return { dateStr: addDaysToDateStr(todayEt, -1), isRange: false, isRelativeToAnchor: false };
  }

  if (/\b(?:today|this\s+morning|tonight)\b/i.test(cmd)) {
    return { dateStr: todayEt, isRange: false, isRelativeToAnchor: false };
  }

  // ISO YYYY-MM-DD
  const isoMatch = cmd.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    return { dateStr: `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`, isRange: false, isRelativeToAnchor: false };
  }

  // Numeric M/D/YYYY or M/D
  const slashMatch = cmd.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/);
  if (slashMatch) {
    const month = Number(slashMatch[1]);
    const day = Number(slashMatch[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      if (slashMatch[3]) {
        return { dateStr: `${slashMatch[3]}-${pad2(month)}-${pad2(day)}`, isRange: false, isRelativeToAnchor: false };
      }
      const currentYear = Number(todayEt.slice(0, 4));
      let candidate = `${currentYear}-${pad2(month)}-${pad2(day)}`;
      if (candidate > todayEt) {
        candidate = `${currentYear - 1}-${pad2(month)}-${pad2(day)}`;
      }
      return { dateStr: candidate, isRange: false, isRelativeToAnchor: false };
    }
  }

  // Month name + day (e.g., "Dec 14", "December 14", "December 14, 2025")
  const monthNameMatch = cmd.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:,?\s+(\d{4}))?\b/i
  );
  if (monthNameMatch) {
    const month = MONTH_MAP[monthNameMatch[1].toLowerCase()];
    const day = Number(monthNameMatch[2]);
    if (month && day >= 1 && day <= 31) {
      if (monthNameMatch[3]) {
        return { dateStr: `${monthNameMatch[3]}-${pad2(month)}-${pad2(day)}`, isRange: false, isRelativeToAnchor: false };
      }
      const currentYear = Number(todayEt.slice(0, 4));
      let candidate = `${currentYear}-${pad2(month)}-${pad2(day)}`;
      if (candidate > todayEt) {
        candidate = `${currentYear - 1}-${pad2(month)}-${pad2(day)}`;
      }
      return { dateStr: candidate, isRange: false, isRelativeToAnchor: false };
    }
  }

  // Weekday names: "last Friday", "on Friday", "Friday"
  const weekdayMatch = cmd.match(
    /\b(?:(last)\s+)?(?:on\s+)?(sunday|sun|monday|mon|tuesday|tues?|wednesday|wed|thursday|thurs?|friday|fri|saturday|sat)\b/i
  );
  if (weekdayMatch) {
    const isLast = Boolean(weekdayMatch[1]);
    const targetDay = WEEKDAY_MAP[weekdayMatch[2].toLowerCase()];
    const refStr = options.anchorDateStr && /^\s*and\b/i.test(cmd) ? options.anchorDateStr : todayEt;
    const refWeekday = getWeekdayOfDateStr(refStr);
    let diff = (refWeekday - targetDay + 7) % 7;
    if (isLast && diff === 0) {
      diff = 7;
    }
    return {
      dateStr: addDaysToDateStr(refStr, -diff),
      isRange: false,
      isRelativeToAnchor: refStr === options.anchorDateStr,
    };
  }

  return { isRange: false, isRelativeToAnchor: false };
}
