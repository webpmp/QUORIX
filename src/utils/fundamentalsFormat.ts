// Number formatters shared by the FND tab charts (FundamentalsPanel) and the
// QI fundamentals captions so both show identical number formatting.

export function formatCurrencyBillions(num: number | null): string {
  if (num === null || num === undefined || Number.isNaN(num)) return 'N/A';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  return `${sign}$${abs.toLocaleString()}`;
}

export function formatEps(num: number | null): string {
  if (num === null || num === undefined || Number.isNaN(num)) return 'N/A';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  return `${sign}$${abs.toFixed(2)}`;
}

export function formatPercent(num: number | null): string {
  if (num === null || num === undefined || Number.isNaN(num)) return 'N/A';
  return `${(num * 100).toFixed(1)}%`;
}

export function formatRatio(num: number | null): string {
  if (num === null || num === undefined || Number.isNaN(num)) return 'N/A';
  return `${num.toFixed(2)}x`;
}
