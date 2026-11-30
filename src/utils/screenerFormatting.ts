/**
 * Returns the English ordinal suffix ('st', 'nd', 'rd', 'th') for a given integer.
 * Handles standard numbers as well as teen numbers ending in 11, 12, 13.
 */
export function getOrdinalSuffix(n: number): string {
  const abs = Math.abs(Math.round(n));
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return 'th';
  }
  const mod10 = abs % 10;
  switch (mod10) {
    case 1:
      return 'st';
    case 2:
      return 'nd';
    case 3:
      return 'rd';
    default:
      return 'th';
  }
}

/**
 * Formats a percentile value (0 to 100) with its proper English ordinal suffix.
 * Returns '--' for null, undefined, or NaN.
 * E.g.: 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th",
 *       11 -> "11th", 12 -> "12th", 13 -> "13th",
 *       21 -> "21st", 22 -> "22nd", 23 -> "23rd",
 *       31 -> "31st", 99.4 -> "99th"
 */
export function formatOrdinalPercentile(val: number | null | undefined): string {
  if (val === null || val === undefined || isNaN(val)) {
    return '--';
  }
  const rounded = Math.round(val);
  return `${rounded}${getOrdinalSuffix(rounded)}`;
}
