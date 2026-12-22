export const DEFAULT_TIMEZONE = 'Africa/Casablanca';
export const DEFAULT_DATE_LOCALE = 'en-US';

export type DateFormatPreset = 'short' | 'medium' | 'long' | 'monthYear';

function parseValidDate(input: Date | string | number | null | undefined): Date | null {
  if (input === null || input === undefined || input === '') return null;
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Formats a Date/timestamp into an ISO calendar date string (`YYYY-MM-DD`) in the target timezone
 * (defaults to `Africa/Casablanca` to align with TrueSpend's payday & ledger boundaries).
 */
export function toIsoCalendarDateInTimezone(
  input: Date | string | number | null | undefined,
  timeZone = DEFAULT_TIMEZONE
): string {
  const date = parseValidDate(input);
  if (!date) return '';

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;

  if (!year || !month || !day) return '';
  return `${year}-${month}-${day}`;
}

/**
 * Formats a date deterministically in the configured timezone and locale.
 */
export function formatDateInTimezone(
  input: Date | string | number | null | undefined,
  options?: {
    timeZone?: string;
    locale?: string;
    format?: DateFormatPreset;
    fallback?: string;
  }
): string {
  const date = parseValidDate(input);
  if (!date) return options?.fallback ?? '—';

  const timeZone = options?.timeZone || DEFAULT_TIMEZONE;
  const locale = options?.locale || DEFAULT_DATE_LOCALE;
  const preset = options?.format || 'medium';

  const formatOptions: Intl.DateTimeFormatOptions =
    preset === 'short'
      ? { timeZone, month: 'short', day: 'numeric' }
      : preset === 'long'
      ? { timeZone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }
      : preset === 'monthYear'
      ? { timeZone, month: 'long', year: 'numeric' }
      : { timeZone, month: 'short', day: 'numeric', year: 'numeric' };

  return new Intl.DateTimeFormat(locale, formatOptions).format(date);
}

/**
 * Formats both date and 24-hour time deterministically in the target timezone.
 */
export function formatDateTimeInTimezone(
  input: Date | string | number | null | undefined,
  options?: {
    timeZone?: string;
    locale?: string;
    fallback?: string;
  }
): string {
  const date = parseValidDate(input);
  if (!date) return options?.fallback ?? '—';

  const timeZone = options?.timeZone || DEFAULT_TIMEZONE;
  const locale = options?.locale || DEFAULT_DATE_LOCALE;

  return new Intl.DateTimeFormat(locale, {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}
