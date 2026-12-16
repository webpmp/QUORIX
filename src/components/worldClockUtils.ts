export type WorldClockCode = 'NYC' | 'LON' | 'TYO' | 'HKG' | 'FRA' | 'CHI' | 'SHA' | 'SYD';

export interface WorldClockConfig {
  label: WorldClockCode;
  timeZone: string;
}

export const WORLD_CLOCKS: readonly WorldClockConfig[] = [
  { label: 'NYC', timeZone: 'America/New_York' },
  { label: 'LON', timeZone: 'Europe/London' },
  { label: 'TYO', timeZone: 'Asia/Tokyo' },
  { label: 'HKG', timeZone: 'Asia/Hong_Kong' },
  { label: 'FRA', timeZone: 'Europe/Berlin' },
  { label: 'CHI', timeZone: 'America/Chicago' },
  { label: 'SHA', timeZone: 'Asia/Shanghai' },
  { label: 'SYD', timeZone: 'Australia/Sydney' },
] as const;

export function formatClockTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}
