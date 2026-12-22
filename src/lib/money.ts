/**
 * TrueSpend 2.0 Decimal-Safe Money & Arithmetic Contract (ADR-002).
 *
 * Uses scaled-integer BigInt arithmetic for addition, subtraction, summation,
 * rounding, FX conversion, and double-entry journal balance verification so
 * binary floating-point drift (e.g. 0.1 + 0.2 = 0.30000000000000004) never
 * corrupts balances, ledgers, or journal entries.
 */

export type RoundingMode = 'half-up' | 'half-even';

const CURRENCY_DECIMALS: Readonly<Record<string, number>> = {
  MAD: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  CAD: 2,
  CHF: 2,
  AED: 2,
  SAR: 2,
  JPY: 0,
  KRW: 0,
  USDT: 6,
  USDC: 6,
  BTC: 8,
  ETH: 8,
};

const MAX_SUPPORTED_DECIMALS = 8;

export function getCurrencyDecimals(currency?: string | null): number {
  if (!currency) return 2;
  const key = currency.trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(CURRENCY_DECIMALS, key)
    ? CURRENCY_DECIMALS[key]
    : 2;
}

function clampDecimals(decimals: number): number {
  if (!Number.isInteger(decimals) || decimals < 0) return 0;
  return Math.min(decimals, MAX_SUPPORTED_DECIMALS);
}

/**
 * Safely parses numeric input from API payloads, forms, or PostgreSQL `numeric` strings.
 * Returns 0 for null/undefined/empty/non-finite inputs (never NaN or Infinity).
 */
export function parseMoneyValue(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  const cleaned = String(value).trim().replace(/,/g, '');
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Normalizes a finite number or decimal string into a canonical decimal string
 * without scientific notation, returning null if invalid.
 */
function normalizeDecimalString(value: string | number): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    if (Object.is(value, -0) || value === 0) return '0';
    const str = String(value);
    if (!/[eE]/.test(str)) return str;
    return value.toFixed(12).replace(/\.?0+$/, '');
  }

  const trimmed = value.trim().replace(/,/g, '');
  if (!trimmed) return '0';
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(trimmed)) {
    return null;
  }
  if (!/[eE]/.test(trimmed)) {
    return trimmed;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  return num.toFixed(12).replace(/\.?0+$/, '');
}

/**
 * Divides a signed BigInt numerator by a positive BigInt denominator with deterministic rounding.
 */
function divRoundBigInt(numerator: bigint, denominator: bigint, mode: RoundingMode): bigint {
  if (denominator <= 0n) {
    throw new RangeError('Denominator must be positive');
  }
  const negative = numerator < 0n;
  const absNum = negative ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const twiceRem = remainder * 2n;

  let roundedAbs = quotient;
  if (twiceRem > denominator) {
    roundedAbs = quotient + 1n;
  } else if (twiceRem === denominator) {
    if (mode === 'half-up') {
      roundedAbs = quotient + 1n;
    } else {
      // half-even (banker's rounding)
      roundedAbs = quotient % 2n === 0n ? quotient : quotient + 1n;
    }
  }

  return negative ? -roundedAbs : roundedAbs;
}

/**
 * Converts a decimal number or string into exact integer minor units (e.g. centimes for MAD).
 */
export function toMinorUnits(
  value: string | number | null | undefined,
  decimals = 2,
  mode: RoundingMode = 'half-up'
): bigint {
  if (value === null || value === undefined) return 0n;
  const scale = clampDecimals(decimals);
  const normalized = normalizeDecimalString(value);
  if (!normalized) return 0n;

  const negative = normalized.startsWith('-');
  const unsigned = normalized.replace(/^[+-]/, '');
  const [rawInt = '0', rawFrac = ''] = unsigned.split('.');
  const intPart = rawInt.replace(/^0+(?=\d)/, '') || '0';

  if (rawFrac.length <= scale) {
    const padded = rawFrac.padEnd(scale, '0');
    const combined = BigInt(`${intPart}${padded}`);
    return negative ? -combined : combined;
  }

  const extraDigits = rawFrac.length - scale;
  const fullScaled = BigInt(`${intPart}${rawFrac}`);
  const divisor = 10n ** BigInt(extraDigits);
  const signedFull = negative ? -fullScaled : fullScaled;
  return divRoundBigInt(signedFull, divisor, mode);
}

/**
 * Converts integer minor units back to a canonical fixed-scale decimal string.
 */
export function minorUnitsToString(minorUnits: bigint, decimals = 2): string {
  const scale = clampDecimals(decimals);
  if (minorUnits === 0n) {
    return scale === 0 ? '0' : `0.${'0'.repeat(scale)}`;
  }
  const negative = minorUnits < 0n;
  const absStr = (negative ? -minorUnits : minorUnits).toString();
  if (scale === 0) {
    return `${negative ? '-' : ''}${absStr}`;
  }
  const padded = absStr.padStart(scale + 1, '0');
  const intPart = padded.slice(0, -scale);
  const fracPart = padded.slice(-scale);
  return `${negative ? '-' : ''}${intPart}.${fracPart}`;
}

/**
 * Converts integer minor units to a standard JavaScript number rounded at `decimals`.
 */
export function fromMinorUnits(minorUnits: bigint, decimals = 2): number {
  return Number(minorUnitsToString(minorUnits, decimals));
}

export function roundMoney(
  value: string | number | null | undefined,
  decimals = 2,
  mode: RoundingMode = 'half-up'
): number {
  const minor = toMinorUnits(value, decimals, mode);
  return fromMinorUnits(minor, decimals);
}

export function toDbNumericString(
  value: string | number | null | undefined,
  decimals = 2,
  mode: RoundingMode = 'half-up'
): string {
  const minor = toMinorUnits(value, decimals, mode);
  return minorUnitsToString(minor, decimals);
}

export function addMoney(
  a: string | number,
  b: string | number,
  decimals = 2,
  mode: RoundingMode = 'half-up'
): number {
  const sum = toMinorUnits(a, decimals, mode) + toMinorUnits(b, decimals, mode);
  return fromMinorUnits(sum, decimals);
}

export function subMoney(
  a: string | number,
  b: string | number,
  decimals = 2,
  mode: RoundingMode = 'half-up'
): number {
  const diff = toMinorUnits(a, decimals, mode) - toMinorUnits(b, decimals, mode);
  return fromMinorUnits(diff, decimals);
}

export function sumMoney(
  values: ReadonlyArray<string | number | null | undefined>,
  decimals = 2,
  mode: RoundingMode = 'half-up'
): number {
  let total = 0n;
  for (const val of values) {
    total += toMinorUnits(val, decimals, mode);
  }
  return fromMinorUnits(total, decimals);
}

/**
 * High-precision multiplication (e.g. fractional shares * unit price, or amount * FX rate).
 * Keeps intermediate precision at 10^-8 before rounding once at the target `decimals`.
 */
export function mulMoney(
  amount: string | number,
  factor: string | number,
  decimals = 2,
  mode: RoundingMode = 'half-up'
): number {
  const scale = clampDecimals(decimals);
  const internalScale = 8;
  const scaledA = toMinorUnits(amount, internalScale, mode);
  const scaledB = toMinorUnits(factor, internalScale, mode);
  const product = scaledA * scaledB;
  const shift = internalScale * 2 - scale;
  const divisor = 10n ** BigInt(shift);
  const rounded = divRoundBigInt(product, divisor, mode);
  return fromMinorUnits(rounded, scale);
}

/**
 * High-precision division rounded deterministically at `decimals`.
 * Returns 0 when divisor is zero or non-finite.
 */
export function divMoney(
  numerator: string | number,
  divisor: string | number,
  decimals = 2,
  mode: RoundingMode = 'half-up'
): number {
  const scale = clampDecimals(decimals);
  const internalScale = 8;
  const scaledNum = toMinorUnits(numerator, internalScale, mode);
  const scaledDiv = toMinorUnits(divisor, internalScale, mode);
  if (scaledDiv === 0n) return 0;

  const sign = (scaledNum < 0n) !== (scaledDiv < 0n) ? -1n : 1n;
  const absNum = scaledNum < 0n ? -scaledNum : scaledNum;
  const absDiv = scaledDiv < 0n ? -scaledDiv : scaledDiv;
  const targetScaled = divRoundBigInt(absNum * (10n ** BigInt(scale)), absDiv, mode);
  return fromMinorUnits(sign * targetScaled, scale);
}

export interface FxConversionResult {
  nativeAmount: number;
  sourceCurrency: string;
  convertedAmount: number;
  targetCurrency: string;
  fxRateUsed: number;
  fxSource: string;
  fxEffectiveDate: string;
}

/**
 * Converts a native monetary amount into a target reporting currency (default MAD)
 * using an explicit FX rate and recording full provenance metadata.
 */
export function convertMoneyWithFx(params: {
  amount: string | number;
  sourceCurrency: string;
  targetCurrency?: string;
  fxRate: string | number;
  fxSource: string;
  fxEffectiveDate: string;
  mode?: RoundingMode;
}): FxConversionResult {
  const sourceCurrency = params.sourceCurrency.trim().toUpperCase();
  const targetCurrency = (params.targetCurrency || 'MAD').trim().toUpperCase();
  const sourceDecimals = getCurrencyDecimals(sourceCurrency);
  const targetDecimals = getCurrencyDecimals(targetCurrency);
  const mode = params.mode ?? 'half-up';

  const nativeAmount = roundMoney(params.amount, sourceDecimals, mode);
  const rateNum = parseMoneyValue(params.fxRate);
  if (rateNum <= 0) {
    throw new RangeError(`FX rate must be positive for ${sourceCurrency}->${targetCurrency}`);
  }

  const effectiveRate = sourceCurrency === targetCurrency ? 1 : rateNum;
  const convertedAmount =
    sourceCurrency === targetCurrency
      ? roundMoney(nativeAmount, targetDecimals, mode)
      : mulMoney(nativeAmount, effectiveRate, targetDecimals, mode);

  return {
    nativeAmount,
    sourceCurrency,
    convertedAmount,
    targetCurrency,
    fxRateUsed: effectiveRate,
    fxSource: params.fxSource,
    fxEffectiveDate: params.fxEffectiveDate,
  };
}

/**
 * Verifies the double-entry journal invariant: Sum(debits) === Sum(credits)
 * using exact minor units for the reporting currency (default MAD = 2 decimals).
 */
export function isJournalBalanced(
  lines: ReadonlyArray<{ debitMad?: string | number | null; creditMad?: string | number | null }>,
  currency = 'MAD'
): { balanced: boolean; totalDebits: number; totalCredits: number; variance: number } {
  const decimals = getCurrencyDecimals(currency);
  let debitMinor = 0n;
  let creditMinor = 0n;
  for (const line of lines) {
    debitMinor += toMinorUnits(line.debitMad ?? 0, decimals);
    creditMinor += toMinorUnits(line.creditMad ?? 0, decimals);
  }
  const diffMinor = debitMinor - creditMinor;
  return {
    balanced: diffMinor === 0n,
    totalDebits: fromMinorUnits(debitMinor, decimals),
    totalCredits: fromMinorUnits(creditMinor, decimals),
    variance: fromMinorUnits(diffMinor, decimals),
  };
}
