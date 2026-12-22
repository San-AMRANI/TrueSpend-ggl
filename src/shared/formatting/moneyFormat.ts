import { getCurrencyDecimals, parseMoneyValue, roundMoney } from '../../lib/money';

export const DEFAULT_CURRENCY = 'MAD';
export const DEFAULT_MONEY_LOCALE = 'en-US';
export const PRIVACY_MASK = '••••••';

export interface FormatCurrencyOptions {
  currency?: string;
  locale?: string;
  showCurrency?: boolean;
  privacyMode?: boolean;
  decimals?: number;
  compact?: boolean;
}

/**
 * Masks sensitive monetary values cleanly when Privacy Mode is enabled.
 */
export function maskSensitiveAmount(
  currency = DEFAULT_CURRENCY,
  options?: { showCurrency?: boolean }
): string {
  const showCurrency = options?.showCurrency ?? true;
  const code = (currency || DEFAULT_CURRENCY).trim().toUpperCase();
  return showCurrency ? `${PRIVACY_MASK} ${code}` : PRIVACY_MASK;
}

/**
 * Formats a monetary value deterministically using the currency's canonical decimal scale
 * (e.g. MAD=2, EUR=2, JPY=0, USDT=6, BTC=8), with built-in Privacy Mode support.
 */
export function formatCurrencyAmount(
  value: string | number | null | undefined,
  options: FormatCurrencyOptions = {}
): string {
  const currency = (options.currency || DEFAULT_CURRENCY).trim().toUpperCase();
  const locale = options.locale || DEFAULT_MONEY_LOCALE;
  const showCurrency = options.showCurrency ?? true;

  if (options.privacyMode) {
    return maskSensitiveAmount(currency, { showCurrency });
  }

  const decimals = options.decimals ?? getCurrencyDecimals(currency);
  const rounded = roundMoney(parseMoneyValue(value), decimals);
  const normalized = Object.is(rounded, -0) ? 0 : rounded;

  const formattedNumber = new Intl.NumberFormat(locale, {
    minimumFractionDigits: options.compact ? 0 : decimals,
    maximumFractionDigits: options.compact ? Math.min(decimals, 2) : decimals,
    ...(options.compact ? { notation: 'compact' as const } : {}),
  }).format(normalized);

  return showCurrency ? `${formattedNumber} ${currency}` : formattedNumber;
}

/**
 * Formats a monetary delta with explicit `+` / `-` sign (zero carries no sign).
 */
export function formatSignedCurrencyAmount(
  value: string | number | null | undefined,
  options: FormatCurrencyOptions = {}
): string {
  const currency = (options.currency || DEFAULT_CURRENCY).trim().toUpperCase();
  const showCurrency = options.showCurrency ?? true;

  if (options.privacyMode) {
    return maskSensitiveAmount(currency, { showCurrency });
  }

  const decimals = options.decimals ?? getCurrencyDecimals(currency);
  const rounded = roundMoney(parseMoneyValue(value), decimals);
  if (rounded === 0) {
    return formatCurrencyAmount(0, options);
  }

  const sign = rounded > 0 ? '+' : '-';
  const absFormatted = formatCurrencyAmount(Math.abs(rounded), options);
  return `${sign}${absFormatted}`;
}
