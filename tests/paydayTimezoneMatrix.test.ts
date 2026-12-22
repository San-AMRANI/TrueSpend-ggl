import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPayrollDateBoundaryConflict,
  effectivePayrollBoundary,
  getCurrentFinancialMonth,
  getFinancialPeriods,
  isInPeriodBounds,
  validatePayrollBoundaries,
  type PayrollLike,
} from '../src/lib/financialMonth.js';
import { generateFinancialPeriodsLedger } from '../src/lib/cashFlowEngine.js';
import { computeFinancialState } from '../src/lib/financialEngine.js';
import type { Payroll, Transaction, Wallet } from '../src/types/index.js';

function makeTx(
  id: string,
  overrides: Partial<Transaction> & { amount: string; type: Transaction['type']; createdAt: string }
): Transaction {
  return {
    id,
    walletId: 'w-bank',
    category: overrides.type === 'Income' ? '💼 Salary' : '🍔 Dining & Takeaway',
    sourceWallet: 'Bank',
    ...overrides,
  } as Transaction;
}

const baseWallets: Wallet[] = [
  { id: 'w-bank', name: 'Main Bank', type: 'Bank', isMain: true, initialBalance: '0' } as Wallet,
  { id: 'w-cash', name: 'Cash', type: 'Cash', isMain: false, initialBalance: '0' } as Wallet,
  { id: 'w-save', name: 'Vault', type: 'Savings', isMain: false, initialBalance: '0' } as Wallet,
];

test('calendar-day boundaries keep midday T12:00:00Z payday entries & pre-confirmation expenses in the NEW cycle', () => {
  const payrolls: PayrollLike[] = [
    {
      id: 'p-nov',
      scheduledFor: '2026-11-25T00:00:00.000Z',
      amount: '15000',
      status: 'confirmed',
      confirmedAt: '2026-11-25T14:30:00.000Z',
    },
    {
      id: 'p-dec',
      scheduledFor: '2026-12-19T00:00:00.000Z',
      amount: '15000',
      status: 'confirmed',
      confirmedAt: '2026-12-19T16:45:00.000Z',
    },
    {
      id: 'p-jan',
      scheduledFor: '2027-01-23T00:00:00.000Z',
      amount: '15000',
      status: 'expected',
    },
  ];

  const periods = getFinancialPeriods(payrolls);
  assert.equal(periods.length, 2);

  // Even though p-dec was confirmed at 16:45 UTC, its boundary starts at 00:00:00.000 on Dec 19
  const decCycle = periods[0];
  const janCycle = periods[1];

  const morningCoffeeBeforeConfirmation = '2026-12-19T08:15:00.000Z';
  const noonDatePickerBill = '2026-12-19T12:00:00.000Z';
  const priorEveningCloseoutSweep = '2026-12-18T22:55:00.000Z';

  assert.equal(isInPeriodBounds(priorEveningCloseoutSweep, decCycle), true);
  assert.equal(isInPeriodBounds(priorEveningCloseoutSweep, janCycle), false);

  assert.equal(isInPeriodBounds(morningCoffeeBeforeConfirmation, decCycle), false);
  assert.equal(isInPeriodBounds(morningCoffeeBeforeConfirmation, janCycle), true);

  assert.equal(isInPeriodBounds(noonDatePickerBill, decCycle), false);
  assert.equal(isInPeriodBounds(noonDatePickerBill, janCycle), true);
});

test('Morocco Africa/Casablanca (UTC+1) midnight boundary and late-evening entries never double-count or drop', () => {
  const payrolls: PayrollLike[] = [
    { id: 'p-1', scheduledFor: '2026-09-24T00:00:00.000Z', amount: '12000', status: 'confirmed' },
    { id: 'p-2', scheduledFor: '2026-10-23T00:00:00.000Z', amount: '12000', status: 'confirmed' },
    { id: 'p-3', scheduledFor: '2026-11-25T00:00:00.000Z', amount: '12000', status: 'confirmed' },
  ];

  const periods = getFinancialPeriods(payrolls);
  const timestamps = [
    '2026-10-22T23:59:59.000+01:00', // 22:59:59Z on Oct 22 -> period 0
    '2026-10-23T00:00:00.000+01:00', // 23:00:00Z on Oct 22 -> depends on local TZ, must belong to EXACTLY ONE period!
    '2026-10-23T00:00:00.000Z',      // midnight UTC on Oct 23 -> period 1
    '2026-10-23T12:00:00.000Z',      // noon UTC date-picker -> period 1
    '2026-10-23T23:59:59.000+01:00', // 22:59:59Z on Oct 23 -> period 1
  ];

  for (const ts of timestamps) {
    const matches = periods.filter((p) => isInPeriodBounds(ts, p));
    assert.equal(matches.length, 1, `Timestamp ${ts} must belong to exactly 1 period (got ${matches.length})`);
  }
});

test('month-end payday clamping handles 29/30/31 across 30-day months, Feb 28 (non-leap), and Feb 29 (leap year)', () => {
  // Non-leap year: Jan 31, 2027 -> projected Feb 28, 2027
  const nonLeap = getCurrentFinancialMonth(
    [{ id: 'p-jan27', scheduledFor: '2027-01-31T12:00:00.000Z', amount: '10000', status: 'confirmed' }],
    new Date('2027-02-10T12:00:00.000Z'),
    31
  );
  assert.ok(nonLeap);
  assert.equal(nonLeap.isProjectedEnd, true);
  assert.equal(new Date(nonLeap.endPayroll.scheduledFor).toISOString().slice(0, 10), '2027-02-28');

  // Leap year: Jan 31, 2028 -> projected Feb 29, 2028
  const leap = getCurrentFinancialMonth(
    [{ id: 'p-jan28', scheduledFor: '2028-01-31T12:00:00.000Z', amount: '10000', status: 'confirmed' }],
    new Date('2028-02-10T12:00:00.000Z'),
    31
  );
  assert.ok(leap);
  assert.equal(leap.isProjectedEnd, true);
  assert.equal(new Date(leap.endPayroll.scheduledFor).toISOString().slice(0, 10), '2028-02-29');

  // 30-day month clamping: Mar 31 -> Apr 30
  const thirtyDay = getCurrentFinancialMonth(
    [{ id: 'p-mar27', scheduledFor: '2027-03-31T12:00:00.000Z', amount: '10000', status: 'confirmed' }],
    new Date('2027-04-10T12:00:00.000Z'),
    31
  );
  assert.ok(thirtyDay);
  assert.equal(new Date(thirtyDay.endPayroll.scheduledFor).toISOString().slice(0, 10), '2027-04-30');
});

test('handles year rollover (Dec 25 -> Jan 25) and Jan 1 payday cleanly', () => {
  const payrolls: PayrollLike[] = [
    { id: 'p-dec26', scheduledFor: '2026-12-25T12:00:00.000Z', amount: '16000', status: 'confirmed' },
    { id: 'p-jan27', scheduledFor: '2027-01-25T12:00:00.000Z', amount: '16000', status: 'expected' },
  ];
  const periods = getFinancialPeriods(payrolls);
  assert.equal(periods.length, 1);
  assert.equal(periods[0].year, 2027);
  assert.equal(periods[0].month, 1);
  assert.equal(isInPeriodBounds('2026-12-31T23:59:59.000Z', periods[0]), true);
  assert.equal(isInPeriodBounds('2027-01-01T00:00:00.000Z', periods[0]), true);

  // Jan 1 payday rollover
  const jan1Payrolls: PayrollLike[] = [
    { id: 'p-dec1', scheduledFor: '2026-12-01T12:00:00.000Z', amount: '16000', status: 'confirmed' },
    { id: 'p-jan1', scheduledFor: '2027-01-01T12:00:00.000Z', amount: '16000', status: 'confirmed' },
    { id: 'p-feb1', scheduledFor: '2027-02-01T12:00:00.000Z', amount: '16000', status: 'expected' },
  ];
  const jan1Periods = getFinancialPeriods(jan1Payrolls);
  assert.equal(jan1Periods.length, 2);
  assert.equal(isInPeriodBounds('2026-12-31T23:59:59.000Z', jan1Periods[0]), true);
  assert.equal(isInPeriodBounds('2027-01-01T00:00:00.000Z', jan1Periods[0]), false);
  assert.equal(isInPeriodBounds('2027-01-01T00:00:00.000Z', jan1Periods[1]), true);
});

test('early and late payroll confirmation preserve deterministic scheduledFor calendar-day boundaries', () => {
  const earlyConfirmed: PayrollLike = {
    id: 'p-early',
    scheduledFor: '2026-10-25T12:00:00.000Z',
    amount: '15000',
    status: 'confirmed',
    confirmedAt: '2026-10-23T09:00:00.000Z',
  };
  const lateConfirmed: PayrollLike = {
    id: 'p-late',
    scheduledFor: '2026-11-25T12:00:00.000Z',
    amount: '15000',
    status: 'confirmed',
    confirmedAt: '2026-11-27T18:30:00.000Z',
  };
  assert.equal(effectivePayrollBoundary(earlyConfirmed).getDate(), 25);
  assert.equal(effectivePayrollBoundary(lateConfirmed).getDate(), 25);
});

test('rejects same-day collisions and duplicate-month payrolls cleanly', () => {
  const existing: PayrollLike[] = [
    { id: 'p-nov', scheduledFor: '2026-11-25T12:00:00.000Z', amount: '15000', status: 'confirmed' },
    { id: 'p-dec', scheduledFor: '2026-12-19T12:00:00.000Z', amount: '15000', status: 'confirmed' },
  ];

  const sameDay = checkPayrollDateBoundaryConflict('2026-12-19T18:00:00.000Z', existing);
  assert.equal(sameDay?.code, 'same_day_collision');

  const dupMonth = checkPayrollDateBoundaryConflict('2026-12-28T12:00:00.000Z', existing);
  assert.equal(dupMonth?.code, 'duplicate_month');

  // Amending an existing payroll in-place (excludePayrollId) is permitted
  const amendSelf = checkPayrollDateBoundaryConflict('2026-12-22T12:00:00.000Z', existing, 'p-dec');
  assert.equal(amendSelf, null);

  const issues = validatePayrollBoundaries([
    ...existing,
    { id: 'p-dup', scheduledFor: '2026-12-20T12:00:00.000Z', amount: '15000', status: 'expected' },
  ]);
  assert.equal(issues.some((i) => i.code === 'duplicate_month'), true);
});

test('projected payroll never fabricates wallet cash while keeping KPIs and runway healthy', () => {
  const onlyPastPayroll: Payroll[] = [
    {
      id: 'p-nov',
      scheduledFor: '2026-11-25T12:00:00.000Z',
      amount: '15000',
      status: 'confirmed',
    } as Payroll,
  ];
  const txs: Transaction[] = [
    makeTx('tx-sal', {
      type: 'Income',
      amount: '15000',
      category: '💼 Salary',
      payrollId: 'p-nov',
      createdAt: '2026-11-25T09:00:00.000Z',
    }),
    makeTx('tx-rent', {
      type: 'Expense',
      amount: '4000',
      category: '🏢 Housing & Utilities',
      createdAt: '2026-11-26T12:00:00.000Z',
    }),
  ];

  const state = computeFinancialState({
    transactions: txs,
    payrolls: onlyPastPayroll,
    debts: [],
    budgets: [],
    wallets: baseWallets,
    userSettings: { payday: 25, salary: 15000, emergencyBuffer: 1000 },
    now: new Date('2026-12-05T12:00:00.000Z'),
  });

  // Total liquidity MUST equal actual transactions (15000 - 4000 = 11000), never adding projected future salary
  assert.equal(state.totalLiquidity, 11000);
  assert.equal(state.isProjectedPayday, true);
  assert.equal(state.daysUntilPayday, 20);
  assert.ok(state.dailyAllowance > 0);
});

test('multi-cycle ledger maintains exact liquidity chaining with closing sweep and next-day cash recovery', () => {
  const payrolls: Payroll[] = [
    { id: 'p1', scheduledFor: '2026-09-24T12:00:00.000Z', amount: '15000', status: 'confirmed' } as Payroll,
    { id: 'p2', scheduledFor: '2026-10-23T12:00:00.000Z', amount: '15000', status: 'confirmed' } as Payroll,
    { id: 'p3', scheduledFor: '2026-11-25T12:00:00.000Z', amount: '17500', status: 'confirmed' } as Payroll,
    { id: 'p4', scheduledFor: '2026-12-19T12:00:00.000Z', amount: '17500', status: 'confirmed' } as Payroll,
    { id: 'p5', scheduledFor: '2027-01-23T12:00:00.000Z', amount: '17500', status: 'expected' } as Payroll,
  ];

  const txs: Transaction[] = [
    // Cycle 1: Sep 24 - Oct 22
    makeTx('t1', { type: 'Income', amount: '15000', payrollId: 'p1', createdAt: '2026-09-24T09:00:00.000Z' }),
    makeTx('t2', { type: 'Expense', amount: '4500', category: '🏢 Housing & Utilities', createdAt: '2026-09-26T12:00:00.000Z' }),
    makeTx('t3', { type: 'Expense', amount: '1200', category: '🍔 Dining & Takeaway', createdAt: '2026-10-10T12:00:00.000Z' }),
    // Closing sweep dated evening before Oct 23 payday (internal transfer -> net liquidity change 0)
    makeTx('t3-sweep', {
      type: 'Transfer',
      amount: '5000',
      walletId: 'w-bank',
      destinationWalletId: 'w-save',
      category: '🛟 Emergency & goals Fund',
      notes: 'Cycle closeout sweep',
      createdAt: '2026-10-22T23:55:00.000Z',
    }),
    // Cycle 2: Oct 23 - Nov 24
    makeTx('t4-recover', {
      type: 'Transfer',
      amount: '500',
      walletId: 'w-save',
      destinationWalletId: 'w-cash',
      category: '🔄 Transfer',
      notes: 'Cash float recovery',
      createdAt: '2026-10-23T00:05:00.000Z',
    }),
    makeTx('t4', { type: 'Income', amount: '15000', payrollId: 'p2', createdAt: '2026-10-23T09:00:00.000Z' }),
    makeTx('t5', { type: 'Expense', amount: '3500', category: '🛒 Groceries', createdAt: '2026-11-01T12:00:00.000Z' }),
    // Cycle 3: Nov 25 - Dec 18
    makeTx('t6', { type: 'Income', amount: '17500', payrollId: 'p3', createdAt: '2026-11-25T09:00:00.000Z' }),
    makeTx('t7', { type: 'Expense', amount: '6000', category: '🏢 Housing & Utilities', createdAt: '2026-12-01T12:00:00.000Z' }),
    // Cycle 4: Dec 19 - Jan 22 (Active)
    makeTx('t8', { type: 'Income', amount: '17500', payrollId: 'p4', createdAt: '2026-12-19T09:00:00.000Z' }),
    makeTx('t9', { type: 'Expense', amount: '250', category: '☕ Coffee & Quick Food', createdAt: '2026-12-19T12:00:00.000Z' }),
  ];

  // Live liquidity = 15000 - 4500 - 1200 + 15000 - 3500 + 17500 - 6000 + 17500 - 250 = 49550
  const currentTotalLiquidity = 49550;
  const ledger = generateFinancialPeriodsLedger(
    txs,
    payrolls,
    currentTotalLiquidity,
    baseWallets,
    new Date('2026-12-21T12:00:00.000Z')
  );

  assert.equal(ledger.length, 4);

  // Every transaction counted in exactly one period (sum of period tx counts === total txs)
  const totalCountedTxs = ledger.reduce((sum, entry) => sum + entry.transactionCount, 0);
  assert.equal(totalCountedTxs, txs.length);

  // Exactly one active period
  assert.equal(ledger.filter((e) => e.isCurrent).length, 1);

  // Strict liquidity identity & chain continuity across every period
  for (let i = 0; i < ledger.length; i += 1) {
    const entry = ledger[i];
    assert.ok(
      Math.abs(entry.openingLiquidity + entry.netCashflowSaved - entry.closingLiquidity) < 0.01,
      `Period ${entry.label} must satisfy opening + netCashflowSaved === closing`
    );
    if (i > 0) {
      assert.ok(
        Math.abs(ledger[i - 1].closingLiquidity - entry.openingLiquidity) < 0.01,
        `Period ${entry.label} openingLiquidity must equal prior closingLiquidity`
      );
    }
  }

  assert.equal(ledger[0].openingLiquidity, 0);
  assert.equal(ledger[ledger.length - 1].closingLiquidity, currentTotalLiquidity);
});
