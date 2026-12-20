const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Formats an ISO date string (YYYY-MM-DD) into a readable date like "Dec 19, 2026".
 * Falls back cleanly to raw input when the string is not a valid ISO calendar date.
 */
export function formatReadableDate(
  isoDate: string | null | undefined,
  fallbackRaw?: string | null,
): string {
  if (isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const [y, m, d] = isoDate.split('-').map(Number);
    if (y && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
    }
  }
  if (isoDate && isoDate.trim().length > 0) return isoDate;
  if (fallbackRaw && fallbackRaw.trim().length > 0) return fallbackRaw;
  return '—';
}

/**
 * Formats an ISO timestamp string into a concise local date/time readout.
 */
export function formatReadableTimestamp(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Formats a numeric amount as USD currency. Preserves raw string fallback when non-numeric.
 */
export function formatUsd(
  value: number | null | undefined,
  fallbackRaw?: string | null,
  decimals = 2,
): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value);
  }
  if (fallbackRaw && fallbackRaw.trim().length > 0) return fallbackRaw;
  return '—';
}
