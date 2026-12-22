import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMoney,
  convertMoneyWithFx,
  divMoney,
  getCurrencyDecimals,
  isJournalBalanced,
  mulMoney,
  parseMoneyValue,
  roundMoney,
  subMoney,
  sumMoney,
  toDbNumericString,
  toMinorUnits,
} from '../src/lib/money.js';

test('eliminates binary floating-point drift on classic decimal additions and subtractions', () => {
  assert.equal(addMoney(0.1, 0.2), 0.3);
  assert.equal(addMoney('19.99', '0.01'), 20);
  assert.equal(subMoney(100, 99.99), 0.01);
  assert.equal(sumMoney(['0.10', '0.20', '0.30', '0.40']), 1);
  assert.equal(toDbNumericString(addMoney(0.1, 0.2), 2), '0.30');
});

test('enforces deterministic half-up and half-even rounding on half-cent boundaries', () => {
  assert.equal(roundMoney('1.005', 2, 'half-up'), 1.01);
  assert.equal(roundMoney('1.015', 2, 'half-up'), 1.02);
  assert.equal(roundMoney('-1.005', 2, 'half-up'), -1.01);

  assert.equal(roundMoney('1.005', 2, 'half-even'), 1.0);
  assert.equal(roundMoney('1.015', 2, 'half-even'), 1.02);
  assert.equal(roundMoney('1.025', 2, 'half-even'), 1.02);
  assert.equal(roundMoney('1.035', 2, 'half-even'), 1.04);
});

test('handles repeating decimals, fractional shares, and large MAD balances without precision loss', () => {
  assert.equal(divMoney(100, 3, 2), 33.33);
  assert.equal(divMoney(200, 3, 2), 66.67);

  // Fractional equity / crypto shares: 0.12345678 BTC * 987654.32 MAD
  const cryptoValueMad = mulMoney('0.12345678', '987654.32', 2);
  assert.equal(cryptoValueMad, 121932.62);

  // Fractional US stock: 3.3333 shares * 149.99 USD
  const stockCostUsd = mulMoney('3.3333', '149.99', 2);
  assert.equal(stockCostUsd, 499.96);

  // Large MAD balances (> 100M MAD) stay exact to the centime
  const largeSum = addMoney('125430890.45', '84569109.55', 2);
  assert.equal(largeSum, 210000000);
  assert.equal(toDbNumericString(addMoney('125430890.45', '0.55', 2), 2), '125430891.00');
});

test('maintains zero drift across 10,000 repeated micro-transfers', () => {
  const microTransfers = Array.from({ length: 10_000 }, () => '0.01');
  assert.equal(sumMoney(microTransfers, 2), 100);
  assert.equal(toMinorUnits('100.00', 2), 10000n);
});

test('supports currency-specific decimal registries and multi-currency FX conversion provenance', () => {
  assert.equal(getCurrencyDecimals('MAD'), 2);
  assert.equal(getCurrencyDecimals('JPY'), 0);
  assert.equal(getCurrencyDecimals('USDT'), 6);
  assert.equal(getCurrencyDecimals('BTC'), 8);

  const eurToMad = convertMoneyWithFx({
    amount: '149.95',
    sourceCurrency: 'EUR',
    targetCurrency: 'MAD',
    fxRate: '10.875',
    fxSource: 'bank_settlement',
    fxEffectiveDate: '2026-12-20',
  });
  assert.equal(eurToMad.nativeAmount, 149.95);
  assert.equal(eurToMad.convertedAmount, 1630.71);
  assert.equal(eurToMad.fxRateUsed, 10.875);
  assert.equal(eurToMad.fxSource, 'bank_settlement');
  assert.equal(eurToMad.fxEffectiveDate, '2026-12-20');

  const jpyToMad = convertMoneyWithFx({
    amount: '15000',
    sourceCurrency: 'JPY',
    targetCurrency: 'MAD',
    fxRate: '0.0654',
    fxSource: 'reference_feed',
    fxEffectiveDate: '2026-12-20',
  });
  assert.equal(jpyToMad.convertedAmount, 981);

  assert.throws(
    () =>
      convertMoneyWithFx({
        amount: 100,
        sourceCurrency: 'USD',
        fxRate: 0,
        fxSource: 'invalid',
        fxEffectiveDate: '2026-12-20',
      }),
    RangeError
  );
});

test('verifies double-entry journal balance in exact minor units and sanitizes bad inputs', () => {
  const balanced = isJournalBalanced([
    { debitMad: '33.33', creditMad: '0' },
    { debitMad: '33.33', creditMad: '0' },
    { debitMad: '33.34', creditMad: '0' },
    { debitMad: '0', creditMad: '100.00' },
  ]);
  assert.equal(balanced.balanced, true);
  assert.equal(balanced.totalDebits, 100);
  assert.equal(balanced.totalCredits, 100);
  assert.equal(balanced.variance, 0);

  const offByCentime = isJournalBalanced([
    { debitMad: '100.00', creditMad: '0' },
    { debitMad: '0', creditMad: '99.99' },
  ]);
  assert.equal(offByCentime.balanced, false);
  assert.equal(offByCentime.variance, 0.01);

  assert.equal(parseMoneyValue(null), 0);
  assert.equal(parseMoneyValue(undefined), 0);
  assert.equal(parseMoneyValue('not-a-number'), 0);
  assert.equal(parseMoneyValue(Number.NaN), 0);
  assert.equal(parseMoneyValue(Number.POSITIVE_INFINITY), 0);
  assert.equal(parseMoneyValue('1,234.56'), 1234.56);
});
