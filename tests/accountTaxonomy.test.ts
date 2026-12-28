import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_SUBTYPE_CATALOG,
  ACCOUNTING_CLASS_ORDER,
  CANONICAL_ACCOUNT_SUBTYPES,
  LEGACY_SUBTYPE_ALIAS_MAP,
  SUBTYPES_BY_CLASS,
  VALID_ACCOUNT_SUBTYPES,
  computeBalanceSheetSummary,
  findPrimaryOperatingWallet,
  getAccountSubtypeMeta,
  getGlCodeForWallet,
  isCreditLiabilitySubtype,
  isCreditLiabilityWallet,
  isInvestmentWallet,
  isLiquidOperatingWallet,
  isProtectedReserveWallet,
  isSpendableBankWallet,
  normalizeAccountSubtype,
  resolveWalletClassification,
} from '../src/lib/accountTaxonomy.js';
import type { Wallet } from '../src/types/index.js';

const makeWallet = (overrides: Partial<Wallet>): Wallet => ({
  id: overrides.id || 'w-1',
  userId: 'u-1',
  name: overrides.name || 'Account',
  type: overrides.type || 'Bank',
  accountSubtype: overrides.accountSubtype,
  isMain: overrides.isMain ?? false,
  initialBalance: '0',
  balance: overrides.balance ?? 0,
  creditLimit: overrides.creditLimit ?? null,
  liabilityBalance: overrides.liabilityBalance ?? null,
  ...overrides,
});

test('Canonical account catalog has 7 distinct real-life types with zero duplicate labels or subtypes', () => {
  assert.equal(ACCOUNT_SUBTYPE_CATALOG.length, 7);
  assert.equal(CANONICAL_ACCOUNT_SUBTYPES.size, 7);

  const labels = new Set(ACCOUNT_SUBTYPE_CATALOG.map((item) => item.label.toLowerCase()));
  const shortLabels = new Set(ACCOUNT_SUBTYPE_CATALOG.map((item) => item.shortLabel.toLowerCase()));
  const subtypes = new Set(ACCOUNT_SUBTYPE_CATALOG.map((item) => item.subtype));

  assert.equal(labels.size, ACCOUNT_SUBTYPE_CATALOG.length, 'No duplicate account labels');
  assert.equal(shortLabels.size, ACCOUNT_SUBTYPE_CATALOG.length, 'No duplicate short labels');
  assert.equal(subtypes.size, ACCOUNT_SUBTYPE_CATALOG.length, 'No duplicate subtypes');

  // Every accounting class is covered cleanly
  for (const cls of ACCOUNTING_CLASS_ORDER) {
    assert.ok(SUBTYPES_BY_CLASS[cls].length >= 1, `Class ${cls} has at least one canonical subtype`);
  }
});

test('All legacy subtypes normalize cleanly to canonical types with zero breaking changes', () => {
  const expectedMappings: Array<[string, string, string, boolean]> = [
    ['PayrollHub', 'Checking', 'Bank', false],
    ['EmergencyVault', 'Savings', 'Savings', false],
    ['GoalVault', 'Savings', 'Savings', false],
    ['Retirement', 'Brokerage', 'Investment', false],
    ['Overdraft', 'CreditCard', 'Bank', true],
    ['BNPL', 'CreditCard', 'Bank', true],
    // Case & snake_case compatibility
    ['checking', 'Checking', 'Bank', false],
    ['credit_card', 'CreditCard', 'Bank', true],
    ['savings', 'Savings', 'Savings', false],
    ['digital_wallet', 'DigitalWallet', 'Bank', false],
    ['crypto_exchange', 'CryptoExchange', 'Investment', false],
  ];

  for (const [legacy, expectedCanonical, expectedParentType, expectedLiability] of expectedMappings) {
    const resolved = resolveWalletClassification(legacy);
    assert.equal(resolved.accountSubtype, expectedCanonical, `${legacy} -> ${expectedCanonical}`);
    assert.equal(resolved.type, expectedParentType, `${legacy} parentType -> ${expectedParentType}`);
    assert.equal(resolved.meta.isLiability, expectedLiability, `${legacy} isLiability`);
    assert.equal(isCreditLiabilitySubtype(legacy), expectedLiability);
  }

  for (const legacyKey of Object.keys(LEGACY_SUBTYPE_ALIAS_MAP)) {
    assert.ok(VALID_ACCOUNT_SUBTYPES.has(legacyKey), `VALID_ACCOUNT_SUBTYPES keeps ${legacyKey}`);
  }
});

test('Legacy Postgres default accountSubtype="Checking" on Cash/Savings/Investment rows self-heals via parentType', () => {
  assert.equal(normalizeAccountSubtype('Checking', 'Savings'), 'Savings');
  assert.equal(normalizeAccountSubtype('Checking', 'Cash'), 'Cash');
  assert.equal(normalizeAccountSubtype('Checking', 'Investment'), 'Brokerage');
  assert.equal(normalizeAccountSubtype('Checking', 'Bank'), 'Checking');

  // Explicit subtypes still win over mismatched fallbackType
  assert.equal(resolveWalletClassification('CreditCard', 'Cash').type, 'Bank');
  assert.equal(resolveWalletClassification('CryptoExchange', 'Bank').type, 'Investment');
  assert.equal(resolveWalletClassification('Savings', 'Bank').type, 'Savings');
});

test('Wallet predicate helpers never misclassify Credit Liability wallets as spendable operating banks', () => {
  const creditCard = makeWallet({ id: 'w-cc', name: 'Visa Gold', type: 'Bank', accountSubtype: 'CreditCard', isMain: true, balance: -1200, creditLimit: 10000 });
  const legacyOverdraft = makeWallet({ id: 'w-od', name: 'Overdraft', type: 'Bank', accountSubtype: 'Overdraft', balance: -500 });
  const legacyBnpl = makeWallet({ id: 'w-bnpl', name: 'Split Pay', type: 'Bank', accountSubtype: 'BNPL', balance: -300 });
  const checking = makeWallet({ id: 'w-bank', name: 'CIH Bank', type: 'Bank', accountSubtype: 'Checking', isMain: false, balance: 8000 });
  const digital = makeWallet({ id: 'w-wise', name: 'Wise EUR', type: 'Bank', accountSubtype: 'DigitalWallet', balance: 2500 });
  const cash = makeWallet({ id: 'w-cash', name: 'Pocket Cash', type: 'Cash', accountSubtype: 'Cash', balance: 600 });
  const savings = makeWallet({ id: 'w-sav', name: 'Emergency Vault', type: 'Savings', accountSubtype: 'EmergencyVault', balance: 15000 });
  const crypto = makeWallet({ id: 'w-cry', name: 'Binance Spot', type: 'Investment', accountSubtype: 'CryptoExchange', balance: 4000 });

  assert.equal(isCreditLiabilityWallet(creditCard), true);
  assert.equal(isCreditLiabilityWallet(legacyOverdraft), true);
  assert.equal(isCreditLiabilityWallet(legacyBnpl), true);
  assert.equal(isSpendableBankWallet(creditCard), false);
  assert.equal(isLiquidOperatingWallet(creditCard), false);

  assert.equal(isSpendableBankWallet(checking), true);
  assert.equal(isSpendableBankWallet(digital), true);
  assert.equal(isLiquidOperatingWallet(cash), true);
  assert.equal(isProtectedReserveWallet(savings), true);
  assert.equal(isInvestmentWallet(crypto), true);

  // Even if CreditCard is first and mistakenly marked isMain, findPrimaryOperatingWallet skips it
  const primary = findPrimaryOperatingWallet([creditCard, legacyOverdraft, savings, checking, cash]);
  assert.equal(primary?.id, 'w-bank');
});

test('Balance sheet & GL codes aggregate canonical and legacy wallets accurately', () => {
  const wallets: Wallet[] = [
    makeWallet({ id: 'w-1', name: 'CIH Bank', type: 'Bank', accountSubtype: 'PayrollHub', isMain: true, balance: 10000 }),
    makeWallet({ id: 'w-2', name: 'Wise', type: 'Bank', accountSubtype: 'DigitalWallet', balance: 2000 }),
    makeWallet({ id: 'w-3', name: 'Cash', type: 'Cash', accountSubtype: 'Cash', balance: 500 }),
    makeWallet({ id: 'w-4', name: 'Emergency', type: 'Savings', accountSubtype: 'EmergencyVault', balance: 20000 }),
    makeWallet({ id: 'w-5', name: 'Goal Pocket', type: 'Savings', accountSubtype: 'GoalVault', balance: 5000 }),
    makeWallet({ id: 'w-6', name: 'IBKR', type: 'Investment', accountSubtype: 'Retirement', balance: 15000 }),
    makeWallet({ id: 'w-7', name: 'Visa', type: 'Bank', accountSubtype: 'CreditCard', balance: -1500, creditLimit: 10000 }),
    makeWallet({ id: 'w-8', name: 'BNPL', type: 'Bank', accountSubtype: 'BNPL', balance: -500 }),
  ];

  const sheet = computeBalanceSheetSummary(wallets);
  assert.equal(sheet.liquidAssetsMad, 12500);
  assert.equal(sheet.reserveAssetsMad, 25000);
  assert.equal(sheet.growthAssetsMad, 15000);
  assert.equal(sheet.creditLiabilitiesMad, 2000);
  assert.equal(sheet.netEquityMad, 12500 + 25000 + 15000 - 2000);

  const glBank = getGlCodeForWallet(wallets[0]);
  assert.equal(glBank.accountClass, 'Asset');
  assert.equal(glBank.glPrefix, '1010');

  const glBnpl = getGlCodeForWallet(wallets[7]);
  assert.equal(glBnpl.accountClass, 'Liability');
  assert.equal(glBnpl.glPrefix, '2010');

  // getAccountSubtypeMeta returns clean non-legacy labels for legacy wallets
  assert.equal(getAccountSubtypeMeta('PayrollHub', 'Bank').label, 'Bank Account');
  assert.equal(getAccountSubtypeMeta('EmergencyVault', 'Savings').label, 'Savings & Reserve Vault');
  assert.equal(getAccountSubtypeMeta('BNPL', 'Bank').label, 'Credit Card & Credit Line');
});
