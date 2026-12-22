import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CANONICAL_DASHBOARD_TABS,
  buildTabUrlSearch,
  isValidDashboardTab,
  parseTabFromUrl,
  resolveAccessibleTab,
} from '../src/app/navigation/tabNavigation';
import {
  computeEqualFriendSplits,
  computePartialPaymentFromPaid,
  computePartialPaymentFromToggle,
  computePartialPaymentFromTotal,
  computePartialPaymentFromUnpaid,
  computePartialPaymentPreset,
  computeReimbursableSummary,
  resolveAssignedTransactionCategory,
  validateTransactionFormInput,
} from '../src/features/transactions/domain/transactionRules';
import {
  formatCurrencyAmount,
  formatSignedCurrencyAmount,
  maskSensitiveAmount,
} from '../src/shared/formatting/moneyFormat';
import {
  formatDateInTimezone,
  formatDateTimeInTimezone,
  toIsoCalendarDateInTimezone,
} from '../src/shared/formatting/dateFormat';

const ROOT = process.cwd();

test('tabNavigation: canonical 18 tabs stay synchronized with navigation config', () => {
  assert.equal(CANONICAL_DASHBOARD_TABS.length, 18);

  const navConfigSource = fs.readFileSync(
    path.join(ROOT, 'src/config/navigation.ts'),
    'utf8'
  );
  const declaredIds = Array.from(navConfigSource.matchAll(/id:\s*'([a-z-]+)'/g)).map(
    (m) => m[1]
  );

  for (const tab of CANONICAL_DASHBOARD_TABS) {
    assert.equal(isValidDashboardTab(tab), true);
    assert.ok(
      declaredIds.includes(tab),
      `Canonical tab "${tab}" must exist in src/config/navigation.ts`
    );
  }
  assert.equal(isValidDashboardTab('not-a-tab'), false);
  assert.equal(isValidDashboardTab(null), false);
});

test('tabNavigation: URL parsing, accessible fallback, and search builder preserve unrelated params', () => {
  assert.equal(parseTabFromUrl('?tab=analytics', ''), 'analytics');
  assert.equal(parseTabFromUrl('?foo=1&tab=investments', ''), 'investments');
  assert.equal(parseTabFromUrl('', '#tab=debts'), 'debts');
  assert.equal(parseTabFromUrl('?tab=unknown', '#tab=goals'), 'goals');
  assert.equal(parseTabFromUrl('?tab=unknown', ''), null);

  // Entitlement & RBAC fallback
  assert.equal(resolveAccessibleTab('investments', 'basic', 'user'), 'overview');
  assert.equal(resolveAccessibleTab('investments', 'advanced', 'user'), 'investments');
  assert.equal(resolveAccessibleTab('debts', 'basic', 'user'), 'debts');
  assert.equal(resolveAccessibleTab('users', 'advanced', 'user'), 'overview');
  assert.equal(resolveAccessibleTab('users', 'advanced', 'admin'), 'users');
  assert.equal(resolveAccessibleTab('not-a-tab', 'advanced', 'admin'), 'overview');

  // Search param builder
  assert.equal(buildTabUrlSearch('', 'overview'), '');
  assert.equal(buildTabUrlSearch('?tab=analytics&month=2026-12', 'overview'), '?month=2026-12');
  assert.equal(buildTabUrlSearch('?month=2026-12', 'debts'), '?month=2026-12&tab=debts');
  assert.equal(buildTabUrlSearch('', 'calendar'), '?tab=calendar');
});

test('transactionRules: decimal-safe splits and reimbursable net expense calculation', () => {
  assert.equal(computeEqualFriendSplits('100', 2), '33.33');
  assert.equal(computeEqualFriendSplits(300, 1), '150.00');
  assert.equal(computeEqualFriendSplits('0', 2), null);
  assert.equal(computeEqualFriendSplits('100', 0), null);

  // Classic binary float drift case: 0.1 + 0.2 should equal exactly 0.30, leaving 0.70 net
  const summary = computeReimbursableSummary(
    '1.00',
    [
      { reimbursable_amount: '0.10', linked_contact_name: 'Alice' },
      { reimbursable_amount: '0.20', linked_contact_name: 'Bob' },
    ],
    true
  );
  assert.equal(summary.totalExpenseAmount, 1);
  assert.equal(summary.totalReimbursable, 0.3);
  assert.equal(summary.myNetExpense, 0.7);

  // When split is disabled, totalReimbursable is 0 and myNetExpense equals full expense
  const nonSplit = computeReimbursableSummary('250.50', [{ reimbursable_amount: '100', linked_contact_name: 'A' }], false);
  assert.equal(nonSplit.totalReimbursable, 0);
  assert.equal(nonSplit.myNetExpense, 250.5);
});

test('transactionRules: partial payment helpers conserve exact centimes', () => {
  // Odd centime bill 100.01 splits cleanly into 50.01 paid + 50.00 unpaid = 100.01
  const toggled = computePartialPaymentFromToggle('100.01', '');
  assert.deepEqual(toggled, {
    totalBill: '100.01',
    paidNow: '50.01',
    unpaid: '50.00',
  });
  assert.equal(computePartialPaymentFromToggle('100.01', '20'), null);

  assert.deepEqual(computePartialPaymentFromTotal('500', '150'), { unpaid: '350.00' });
  assert.deepEqual(computePartialPaymentFromTotal('500', '0'), {
    paidNow: '250.00',
    unpaid: '250.00',
  });

  assert.deepEqual(computePartialPaymentFromPaid('120', '500', '380'), { unpaid: '380.00' });
  assert.deepEqual(computePartialPaymentFromPaid('600', '500', '100'), { totalBill: '700.00' });
  assert.deepEqual(computePartialPaymentFromUnpaid('175.25', '224.75'), { totalBill: '400.00' });

  const preset25 = computePartialPaymentPreset('333.33', '0', '0', 0.25);
  assert.deepEqual(preset25, {
    totalBill: '333.33',
    paidNow: '83.33',
    unpaid: '250.00',
  });
});

test('transactionRules: validation enforces invariants and category resolution matches ledger rules', () => {
  const baseInput = {
    type: 'Expense',
    amount: '100',
    walletId: 'w1',
    toWalletId: 'w2',
    isSplit: false,
    splits: [],
    isPartialPayment: false,
    unpaidAmountInput: '',
    unpaidContactName: '',
    loanContactName: '',
    loanGivenContactName: '',
  };

  assert.equal(validateTransactionFormInput(baseInput).valid, true);
  assert.equal(validateTransactionFormInput({ ...baseInput, amount: '0' }).valid, false);
  assert.equal(
    validateTransactionFormInput({ ...baseInput, type: 'Transfer', walletId: 'w1', toWalletId: 'w1' }).valid,
    false
  );
  assert.equal(
    validateTransactionFormInput({
      ...baseInput,
      isSplit: true,
      splits: [{ reimbursable_amount: '120', linked_contact_name: 'Sara' }],
    }).valid,
    false
  );
  assert.equal(
    validateTransactionFormInput({
      ...baseInput,
      isSplit: true,
      splits: [{ reimbursable_amount: '40', linked_contact_name: '' }],
    }).valid,
    false
  );
  assert.equal(
    validateTransactionFormInput({
      ...baseInput,
      isPartialPayment: true,
      unpaidAmountInput: '50',
      unpaidContactName: '',
    }).valid,
    false
  );
  assert.equal(
    validateTransactionFormInput({ ...baseInput, type: 'Loan Received', loanContactName: '' }).valid,
    false
  );
  assert.equal(
    validateTransactionFormInput({ ...baseInput, type: 'Loan Given', loanGivenContactName: '' }).valid,
    false
  );

  // Category resolution
  assert.equal(resolveAssignedTransactionCategory('Loan Received', 'Other'), '🤝 Loan Received');
  assert.equal(resolveAssignedTransactionCategory('Loan Given', 'Other'), '🤝 Loan Given');
  assert.equal(resolveAssignedTransactionCategory('Transfer', '', 'Investment'), '📈 Investments');
  assert.equal(resolveAssignedTransactionCategory('Transfer', '', 'Savings'), '🛟 Emergency & goals Fund');
  assert.equal(resolveAssignedTransactionCategory('Transfer', '📈 Investments', 'Bank'), '🔄 Transfer');
  assert.equal(resolveAssignedTransactionCategory('Expense', '🍔 Food & Dining', null), '🍔 Food & Dining');
});

test('shared formatting: currency precision, signed deltas, privacy mode, and timezone-safe dates', () => {
  assert.equal(formatCurrencyAmount(1234.5, { currency: 'MAD' }), '1,234.50 MAD');
  assert.equal(formatCurrencyAmount(1500, { currency: 'JPY' }), '1,500 JPY');
  assert.equal(formatCurrencyAmount(0.12345678, { currency: 'BTC' }), '0.12345678 BTC');
  assert.equal(formatCurrencyAmount(99.9, { currency: 'MAD', showCurrency: false }), '99.90');
  assert.equal(formatCurrencyAmount(5000, { currency: 'MAD', privacyMode: true }), '•••••• MAD');
  assert.equal(maskSensitiveAmount('EUR', { showCurrency: false }), '••••••');

  assert.equal(formatSignedCurrencyAmount(125.5, { currency: 'MAD' }), '+125.50 MAD');
  assert.equal(formatSignedCurrencyAmount(-40, { currency: 'MAD' }), '-40.00 MAD');
  assert.equal(formatSignedCurrencyAmount(0, { currency: 'MAD' }), '0.00 MAD');
  assert.equal(formatSignedCurrencyAmount(500, { currency: 'MAD', privacyMode: true }), '•••••• MAD');

  // Timezone boundary: 2026-06-24T23:30:00Z is already 2026-06-25 in Africa/Casablanca (UTC+1)
  assert.equal(toIsoCalendarDateInTimezone('2026-06-24T23:30:00Z', 'Africa/Casablanca'), '2026-06-25');
  assert.equal(toIsoCalendarDateInTimezone('2026-06-24T23:30:00Z', 'America/New_York'), '2026-06-24');
  assert.equal(toIsoCalendarDateInTimezone('invalid-date'), '');

  assert.equal(
    formatDateInTimezone('2026-06-24T23:30:00Z', { timeZone: 'Africa/Casablanca', format: 'medium' }),
    'Jun 25, 2026'
  );
  assert.equal(
    formatDateInTimezone('2026-06-24T23:30:00Z', { timeZone: 'Africa/Casablanca', format: 'monthYear' }),
    'June 2026'
  );
  assert.equal(formatDateInTimezone(null), '—');
  assert.match(
    formatDateTimeInTimezone('2026-06-24T23:30:00Z', { timeZone: 'Africa/Casablanca' }),
    /Jun 25, 2026.*00:30/
  );
});

test('Phase 2 architectural boundaries: pure domain modules never import React/Express or touch DOM globals', () => {
  const pureDomainFiles = [
    'src/lib/money.ts',
    'src/app/navigation/tabNavigation.ts',
    'src/features/transactions/domain/transactionRules.ts',
    'src/shared/formatting/moneyFormat.ts',
    'src/shared/formatting/dateFormat.ts',
  ];

  for (const relPath of pureDomainFiles) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.doesNotMatch(
      content,
      /from\s+['"](react|react-dom|express)['"]/,
      `${relPath} must remain framework-free (no React/Express imports)`
    );
    assert.doesNotMatch(
      content,
      /\b(window|document)\./,
      `${relPath} must not depend on browser DOM globals`
    );
  }

  // Ensure Phase 2 decomposition targets remain slim
  const appLines = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8').split('\n').length;
  const hookLines = fs
    .readFileSync(path.join(ROOT, 'src/hooks/useDashboardData.ts'), 'utf8')
    .split('\n').length;
  assert.ok(appLines <= 80, `src/App.tsx should remain slim (found ${appLines} lines)`);
  assert.ok(
    hookLines <= 650,
    `src/hooks/useDashboardData.ts should remain decomposed (found ${hookLines} lines)`
  );
});
