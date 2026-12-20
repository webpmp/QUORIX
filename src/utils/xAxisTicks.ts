import { computeAdaptiveLabelStep } from './xAxisZoom.ts';

export const EXCHANGE_TZ = 'America/New_York';

export const CHART_DISPLAY_TZ: string | undefined =
  typeof Intl !== 'undefined'
    ? Intl.DateTimeFormat().resolvedOptions().timeZone
    : undefined;

export interface TimeAxisBar {
  timestamp?: number;
  date?: string;
}

export interface TimeAxisTick {
  index: number;
  label: string;
}

export interface ComputeTimeAxisTicksInput {
  bars: readonly TimeAxisBar[];
  interval: string;
  plotWidthPx: number;
  minLabelGapPx?: number;
  displayTz?: string;
}

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface ZonedParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  weekday: number; // 0..6 (Sun..Sat)
}

function getZonedParts(tsSec: number, timeZone?: string): ZonedParts {
  const d = new Date(tsSec * 1000);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    weekday: 'short',
    hour12: false,
  });
  const parts = fmt.formatToParts(d);
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let weekday = 0;
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value) % 24;
    else if (p.type === 'minute') minute = Number(p.value);
    else if (p.type === 'weekday') {
      const idx = WEEKDAY_SHORT.indexOf(p.value);
      if (idx >= 0) weekday = idx;
    }
  }
  return { year, month, day, hour, minute, weekday };
}

export function getTimeZoneAbbreviation(tsSec: number, timeZone: string | undefined = CHART_DISPLAY_TZ): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(new Date(tsSec * 1000));
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}

export function formatClockTime(tsSec: number, timeZone: string | undefined = CHART_DISPLAY_TZ): string {
  const { hour, minute } = getZonedParts(tsSec, timeZone);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function formatMonthDay(tsSec: number, timeZone: string | undefined = EXCHANGE_TZ): string {
  const { month, day } = getZonedParts(tsSec, timeZone);
  return `${MONTH_SHORT[month - 1]} ${day}`;
}

/**
 * Computes time-axis ticks on real calendar/session boundaries for the visible window.
 * Falls back to computeAdaptiveLabelStep when timestamps are missing.
 */
export function computeTimeAxisTicks({
  bars,
  interval,
  plotWidthPx,
  minLabelGapPx = 64,
  displayTz = CHART_DISPLAY_TZ,
}: ComputeTimeAxisTicksInput): TimeAxisTick[] {
  const n = bars.length;
  if (n === 0) return [];

  const hasAllTimestamps = bars.every(
    (b) => typeof b.timestamp === 'number' && Number.isFinite(b.timestamp),
  );
  if (!hasAllTimestamps) {
    const step = computeAdaptiveLabelStep(n, plotWidthPx, minLabelGapPx);
    const ticks: TimeAxisTick[] = [];
    for (let i = 0; i < n; i += step) {
      ticks.push({ index: i, label: bars[i].date ?? '' });
    }
    return ticks;
  }

  const firstTs = bars[0].timestamp as number;
  const lastTs = bars[n - 1].timestamp as number;
  const spanSec = Math.max(0, lastTs - firstTs);
  const spanDays = spanSec / 86400;
  const isDaily = ['1M', '3M', '6M', '1Y', '1D_BAR', 'daily'].includes(interval) || spanDays >= 10;
  const barPx = n > 1 ? plotWidthPx / (n - 1) : plotWidthPx;

  const filterByGap = (candidates: TimeAxisTick[]): TimeAxisTick[] => {
    const out: TimeAxisTick[] = [];
    let lastX = -Infinity;
    for (const c of candidates) {
      const x = n > 1 ? (c.index / (n - 1)) * plotWidthPx : plotWidthPx / 2;
      if (x - lastX >= minLabelGapPx || out.length === 0) {
        out.push(c);
        lastX = x;
      }
    }
    return out;
  };

  // 1. Windows <= 1 hour: round minutes from {1, 2, 5, 10, 15, 30}
  if (spanSec <= 3600 && !isDaily) {
    const minuteSteps = [1, 2, 5, 10, 15, 30];
    const barDurationMin = n > 1 ? spanSec / 60 / (n - 1) : 1;
    const minStepMin = barDurationMin > 0 ? (minLabelGapPx / Math.max(barPx, 1)) * barDurationMin : 5;
    const chosenMin = minuteSteps.find((m) => m >= minStepMin) ?? 30;
    const candidates: TimeAxisTick[] = [];
    let lastBucket = -1;
    for (let i = 0; i < n; i += 1) {
      const ts = bars[i].timestamp as number;
      const p = getZonedParts(ts, displayTz);
      const totalMin = p.hour * 60 + p.minute;
      const bucket = Math.floor(totalMin / chosenMin);
      if (totalMin % chosenMin === 0 && bucket !== lastBucket) {
        lastBucket = bucket;
        candidates.push({ index: i, label: formatClockTime(ts, displayTz) });
      }
    }
    return filterByGap(candidates);
  }

  // 2. Single-day intraday (1D): round clock times (hourly, or half-hourly if room)
  if (spanDays <= 1.2 && interval !== '1W' && !isDaily) {
    const estHours = Math.max(1, spanSec / 3600);
    const halfHourFits = plotWidthPx / (estHours * 2) >= minLabelGapPx;
    const stepMin = halfHourFits ? 30 : 60;
    const candidates: TimeAxisTick[] = [];
    let lastBucket = -1;
    for (let i = 0; i < n; i += 1) {
      const ts = bars[i].timestamp as number;
      const p = getZonedParts(ts, displayTz);
      const totalMin = p.hour * 60 + p.minute;
      const bucket = Math.floor(totalMin / stepMin);
      if (totalMin % stepMin === 0 && bucket !== lastBucket) {
        lastBucket = bucket;
        candidates.push({ index: i, label: formatClockTime(ts, displayTz) });
      }
    }
    return filterByGap(candidates);
  }

  // 3. Multi-day intraday (1W): one label per session start, like "Fri 12/11"
  if (interval === '1W' || (spanDays > 1.2 && spanDays < 10 && ['5m', '15m', '30m', '1h', '1W'].includes(interval))) {
    const candidates: TimeAxisTick[] = [];
    let prevDateKey = '';
    for (let i = 0; i < n; i += 1) {
      const ts = bars[i].timestamp as number;
      const p = getZonedParts(ts, EXCHANGE_TZ);
      const dateKey = `${p.year}-${p.month}-${p.day}`;
      if (dateKey !== prevDateKey) {
        prevDateKey = dateKey;
        candidates.push({
          index: i,
          label: `${WEEKDAY_SHORT[p.weekday]} ${p.month}/${p.day}`,
        });
      }
    }
    return filterByGap(candidates);
  }

  // 4. Daily bars 5-21 days: each day
  if (spanDays < 21) {
    const candidates: TimeAxisTick[] = [];
    let prevDateKey = '';
    for (let i = 0; i < n; i += 1) {
      const ts = bars[i].timestamp as number;
      const p = getZonedParts(ts, EXCHANGE_TZ);
      const dateKey = `${p.year}-${p.month}-${p.day}`;
      if (dateKey !== prevDateKey) {
        prevDateKey = dateKey;
        candidates.push({
          index: i,
          label: `${MONTH_SHORT[p.month - 1]} ${p.day}`,
        });
      }
    }
    return filterByGap(candidates);
  }

  // 5. 21-90 days: Mondays (or first trading bar of that week if Monday is a holiday), e.g. "Dec 7"
  if (spanDays <= 90) {
    const candidates: TimeAxisTick[] = [];
    let prevWeekKey = '';
    for (let i = 0; i < n; i += 1) {
      const ts = bars[i].timestamp as number;
      const p = getZonedParts(ts, EXCHANGE_TZ);
      // Compute Monday-based week key using UTC date of exchange calendar day
      const utcDay = Date.UTC(p.year, p.month - 1, p.day);
      const offsetFromMonday = (p.weekday + 6) % 7; // Mon=0 .. Sun=6
      const mondayMs = utcDay - offsetFromMonday * 86400000;
      const weekKey = String(mondayMs);
      if (weekKey !== prevWeekKey) {
        prevWeekKey = weekKey;
        if (p.weekday === 1 || i > 0) {
          candidates.push({
            index: i,
            label: `${MONTH_SHORT[p.month - 1]} ${p.day}`,
          });
        }
      }
    }
    return filterByGap(candidates);
  }

  // 6. 90-270 days: every month start
  // 7. >= 270 days: month starts, thinned by whole months to keep the gap; January shows the year
  const monthStarts: Array<{ index: number; year: number; month: number }> = [];
  let prevMonthKey = '';
  for (let i = 0; i < n; i += 1) {
    const ts = bars[i].timestamp as number;
    const p = getZonedParts(ts, EXCHANGE_TZ);
    const monthKey = `${p.year}-${p.month}`;
    if (monthKey !== prevMonthKey) {
      prevMonthKey = monthKey;
      if (i > 0 || p.day <= 5) {
        monthStarts.push({ index: i, year: p.year, month: p.month });
      }
    }
  }

  const showYearOnJan = spanDays >= 270;
  let monthStep = 1;
  if (spanDays >= 270 && monthStarts.length > 1) {
    const avgMonthPx = plotWidthPx / monthStarts.length;
    if (avgMonthPx < minLabelGapPx) {
      monthStep = Math.max(1, Math.ceil(minLabelGapPx / Math.max(avgMonthPx, 1)));
    }
  }

  const candidates: TimeAxisTick[] = [];
  for (let mIdx = 0; mIdx < monthStarts.length; mIdx += monthStep) {
    const ms = monthStarts[mIdx];
    const label =
      showYearOnJan && ms.month === 1
        ? `Jan '${String(ms.year).slice(-2)}`
        : MONTH_SHORT[ms.month - 1];
    candidates.push({ index: ms.index, label });
  }
  return candidates;
}
