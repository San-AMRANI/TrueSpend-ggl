import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateFinancialPeriodsLedger,
  verifyPeriodsLedgerIntegrity,
} from '../src/lib/cashFlowEngine';
import {
  checkPayrollDateBoundaryConflict,
  validatePayrollBoundaries,
  isInPeriodBounds,
} from '../src/lib/financialMonth';
import type { Payroll, Transaction } from '../src/types';

function makePayroll(
  id: string,
  scheduledFor: string,
  amount: string,
  status: Payroll['status'],
  confirmedAt?: string | null
): Payroll {
  return {
    id,
    userId: 'user-1',
    amount,
    scheduledFor,
    status,
    confirmedAt: confirmedAt ?? null,
    createdAt: scheduledFor,
  };
}

function makeTx(
  id: string,
  createdAt: string,
  type: Transaction['type'],
  amount: string,
  category: string,
  extra: Partial<Transaction> = {}
): Transaction {
  return {
    id,
    userId: 'user-1',
    walletId: 'wallet-bank',
    type,
    amount,
    category,
    notes: '',
    createdAt,
    ...extra,
  };
}

test('generateFinancialPeriodsLedger does not double-count payday salaries or boundary-day expenses', () => {
  const payrolls: Payroll[] = [
    makePayroll('p-oct', '2026-10-23T14:30:00.000Z', '17519.88', 'confirmed', '2026-10-23T14:30:00.000Z'),
    makePayroll('p-nov', '2026-11-25T15:10:00.000Z', '17519.88', 'confirmed', '2026-11-25T15:10:00.000Z'),
    makePayroll('p-dec', '2026-12-19T13:05:00.000Z', '17519.88', 'confirmed', '2026-12-19T13:05:00.000Z'),
    makePayroll('p-jan', '2027-01-23T00:00:00.000Z', '17519.88', 'expected', null),
  ];

  const transactions: Transaction[] = [
    // Opening prior-cycle balance builder
    makeTx('tx-seed', '2026-10-20T09:00:00.000Z', 'Income', '2800.00', '📥 Income'),
    // Morning expense on Oct 23 BEFORE Oct salary -> belongs BEFORE p-oct
    makeTx('tx-oct-pre', '2026-10-23T10:00:00.000Z', 'Expense', '139.32', '☕ Coffee & Quick Food'),
    // Oct 23 salary + post-salary spend
    makeTx('tx-oct-sal', '2026-10-23T14:30:00.000Z', 'Income', '17519.88', '📥 Income', { payrollId: 'p-oct' }),
    makeTx('tx-oct-exp', '2026-11-10T12:00:00.000Z', 'Expense', '5000.00', '🏠 Housing & Rent'),
    // Morning expense on Nov 25 BEFORE Nov salary -> belongs to Oct 23 – Nov 25
    makeTx('tx-nov-pre', '2026-11-25T09:30:00.000Z', 'Expense', '1443.82', '🛒 Groceries'),
    // Nov 25 salary + post-salary same-day expense -> belongs to Nov 25 – Dec 19
    makeTx('tx-nov-sal', '2026-11-25T15:10:00.000Z', 'Income', '17519.88', '📥 Income', { payrollId: 'p-nov' }),
    makeTx('tx-nov-post', '2026-11-25T18:45:00.000Z', 'Expense', '1489.00', '🍔 Dining & Takeaway'),
    makeTx('tx-nov-exp', '2026-12-05T11:00:00.000Z', 'Expense', '5863.16', '🛒 Groceries'),
    // Morning expense on Dec 19 BEFORE Dec salary -> belongs to Nov 25 – Dec 19
    makeTx('tx-dec-pre', '2026-12-19T08:15:00.000Z', 'Expense', '12.33', '☕ Coffee & Quick Food'),
    // Dec 19 salary + post-salary active-period expenses -> belongs to Dec 19 – Jan 23
    makeTx('tx-dec-sal', '2026-12-19T13:05:00.000Z', 'Income', '17519.88', '📥 Income', { payrollId: 'p-dec' }),
    makeTx('tx-dec-exp1', '2026-12-19T15:00:00.000Z', 'Expense', '23.67', '🚗 Transportation'),
    makeTx('tx-dec-exp2', '2026-12-19T17:00:00.000Z', 'Expense', '174.00', '🍔 Dining & Takeaway'),
  ];

  // Calculate exact current liquidity from all transactions
  const currentTotalLiquidity = transactions.reduce((sum, t) => {
    const amt = parseFloat(t.amount);
    if (t.type === 'Income') return sum + amt;
    if (t.type === 'Expense' || t.type === 'Debt Repayment') return sum - amt;
    return sum;
  }, 0);

  // `now` is ON payday Dec 19, 2026 after the salary landed
  const nowOnPayday = new Date('2026-12-19T18:00:00.000Z');
  const ledger = generateFinancialPeriodsLedger(transactions, payrolls, currentTotalLiquidity, [], nowOnPayday);

  assert.equal(ledger.length, 3);

  const [octPeriod, novPeriod, decPeriod] = ledger;

  // Each salary must be counted ONCE, never doubled to 35,039.76
  assert.equal(octPeriod.totalIncome, 17519.88);
  assert.equal(novPeriod.totalIncome, 17519.88);
  assert.equal(decPeriod.totalIncome, 17519.88);

  // Pre-salary vs post-salary same-day attribution
  assert.equal(octPeriod.transactionCount, 3); // sal + nov-10 exp + nov-25 morning
  assert.equal(novPeriod.transactionCount, 4); // sal + nov-25 evening + dec-05 exp + dec-19 morning
  assert.equal(decPeriod.transactionCount, 3); // sal + dec-19 15:00 + dec-19 17:00

  // Total counted transactions === total transactions inside the 3 periods (zero double counting)
  const totalCounted = ledger.reduce((sum, p) => sum + p.transactionCount, 0);
  assert.equal(totalCounted, 10);

  // Strictly ONE active period even on payday itself
  const activePeriods = ledger.filter((p) => p.isCurrent);
  assert.equal(activePeriods.length, 1);
  assert.equal(activePeriods[0].month, 1);
  assert.equal(activePeriods[0].year, 2027);
  assert.equal(novPeriod.isCurrent, false);

  // Exact per-period reconciliation: opening + netCashflowSaved === closing
  for (const period of ledger) {
    assert.ok(
      Math.abs(period.openingLiquidity + period.netCashflowSaved - period.closingLiquidity) < 0.01,
      `Period ${period.label}: ${period.openingLiquidity} + ${period.netCashflowSaved} !== ${period.closingLiquidity}`
    );
  }

  // Exact chaining across consecutive periods: prev.closing === next.opening
  for (let i = 0; i < ledger.length - 1; i++) {
    assert.ok(
      Math.abs(ledger[i].closingLiquidity - ledger[i + 1].openingLiquidity) < 0.01,
      `Chain break between ${ledger[i].label} (${ledger[i].closingLiquidity}) and ${ledger[i + 1].label} (${ledger[i + 1].openingLiquidity})`
    );
  }

  // Active period closing liquidity matches live total liquidity
  assert.equal(decPeriod.closingLiquidity, Math.round(currentTotalLiquidity * 100) / 100);
  // Prior period closing liquidity must NOT equal active period closing liquidity
  assert.notEqual(novPeriod.closingLiquidity, decPeriod.closingLiquidity);
});

test('generateFinancialPeriodsLedger reconciles periods containing reimbursement inflows and transfers', () => {
  const payrolls: Payroll[] = [
    makePayroll('p-1', '2026-10-01T12:00:00.000Z', '10000.00', 'confirmed', '2026-10-01T12:00:00.000Z'),
    makePayroll('p-2', '2026-11-01T12:00:00.000Z', '10000.00', 'confirmed', '2026-11-01T12:00:00.000Z'),
    makePayroll('p-3', '2026-12-01T00:00:00.000Z', '10000.00', 'expected', null),
  ];

  const transactions: Transaction[] = [
    makeTx('t1', '2026-10-01T12:00:00.000Z', 'Income', '10000.00', '📥 Income', { payrollId: 'p-1' }),
    makeTx('t2', '2026-10-05T12:00:00.000Z', 'Expense', '600.00', '🩺 Health & Medical', {
      reimbursableAmount: '400.00',
    }),
    makeTx('t3', '2026-10-15T12:00:00.000Z', 'Income', '400.00', '↩️ Reimbursement', {
      notes: 'Insurance reimbursement',
    }),
    makeTx('t4', '2026-10-20T12:00:00.000Z', 'Transfer', '2000.00', 'Transfer'),
    makeTx('t5', '2026-11-01T12:00:00.000Z', 'Income', '10000.00', '📥 Income', { payrollId: 'p-2' }),
  ];

  const totalLiq = 10000 - 600 + 400 + 10000;
  const ledger = generateFinancialPeriodsLedger(transactions, payrolls, totalLiq, [], new Date('2026-11-10T10:00:00.000Z'));

  assert.equal(ledger.length, 2);
  assert.equal(ledger[0].totalIncome, 10000);
  assert.equal(ledger[0].netCashflowSaved, 9800);
  assert.equal(ledger[0].openingLiquidity, 0);
  assert.equal(ledger[0].closingLiquidity, 9800);
  assert.equal(ledger[1].openingLiquidity, 9800);
  assert.equal(ledger[1].closingLiquidity, 19800);
  assert.equal(verifyPeriodsLedgerIntegrity(ledger).isHealthy, true);
});

test('checkPayrollDateBoundaryConflict prevents same-day, duplicate-month, and near-timestamp collisions', () => {
  const payrolls: Payroll[] = [
    makePayroll('p-nov', '2026-11-25T15:10:00.000Z', '17519.88', 'confirmed', '2026-11-25T15:10:00.000Z'),
    makePayroll('p-dec', '2026-12-19T00:00:00.000Z', '17519.88', 'expected', null),
  ];

  // Confirming Dec payroll early onto Nov 25 collides on the same day
  const sameDay = checkPayrollDateBoundaryConflict('2026-11-25T12:00:00.000Z', payrolls, 'p-dec');
  assert.ok(sameDay);
  assert.equal(sameDay.code, 'same_day_collision');

  // Confirming Dec payroll onto Nov 28 creates duplicate month with p-nov
  const dupMonth = checkPayrollDateBoundaryConflict('2026-11-28T12:00:00.000Z', payrolls, 'p-dec');
  assert.ok(dupMonth);
  assert.equal(dupMonth.code, 'duplicate_month');

  // Confirming Dec payroll onto Dec 18 or Dec 19 is completely clean
  assert.equal(checkPayrollDateBoundaryConflict('2026-12-18T12:00:00.000Z', payrolls, 'p-dec'), null);
  assert.equal(checkPayrollDateBoundaryConflict('2026-12-19T13:05:00.000Z', payrolls, 'p-dec'), null);
});

test('validatePayrollBoundaries flags overlapping payrolls and stays quiet on healthy schedules', () => {
  const healthy: Payroll[] = [
    makePayroll('p-1', '2026-10-23T14:30:00.000Z', '17519.88', 'confirmed', '2026-10-23T14:30:00.000Z'),
    makePayroll('p-2', '2026-11-25T15:10:00.000Z', '17519.88', 'confirmed', '2026-11-25T15:10:00.000Z'),
    makePayroll('p-3', '2026-12-19T13:05:00.000Z', '17519.88', 'confirmed', '2026-12-19T13:05:00.000Z'),
  ];
  assert.equal(validatePayrollBoundaries(healthy).length, 0);

  const collided: Payroll[] = [
    makePayroll('p-1', '2026-11-25T10:00:00.000Z', '17519.88', 'confirmed', '2026-11-25T10:00:00.000Z'),
    makePayroll('p-2', '2026-11-25T18:00:00.000Z', '17519.88', 'confirmed', '2026-11-25T18:00:00.000Z'),
  ];
  const issues = validatePayrollBoundaries(collided);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, 'same_day_collision');
});

test('isInPeriodBounds enforces strict millisecond separation on boundary days', () => {
  const bounds = {
    start: new Date('2026-11-25T15:10:00.000Z'),
    end: new Date('2026-12-19T13:04:59.999Z'),
  };
  assert.equal(isInPeriodBounds('2026-11-25T15:09:59.999Z', bounds), false);
  assert.equal(isInPeriodBounds('2026-11-25T15:10:00.000Z', bounds), true);
  assert.equal(isInPeriodBounds('2026-12-19T13:04:59.999Z', bounds), true);
  assert.equal(isInPeriodBounds('2026-12-19T13:05:00.000Z', bounds), false);
});

test('verifyPeriodsLedgerIntegrity detects dual active periods and chain breaks', () => {
  const badLedger = [
    {
      label: 'P1',
      monthNameLabel: 'Nov',
      displayLabel: 'P1',
      startDate: '2026-10-23',
      endDate: '2026-11-25',
      year: 2026,
      month: 11,
      isCurrent: true,
      isFuture: false,
      openingLiquidity: 1000,
      closingLiquidity: 5000,
      salaryIncome: 4000,
      otherIncome: 0,
      totalIncome: 4000,
      grossOutflow: 0,
      netLivingExpense: 0,
      spentOnMyself: 0,
      spentOnObligations: 0,
      reimbursableAmount: 0,
      debtRepayments: 0,
      investmentDeployed: 0,
      netCashflowSaved: 4000,
      netEconomicSaved: 4000,
      cashSavingsRate: 100,
      economicSavingsRate: 100,
      transactionCount: 1,
    },
    {
      label: 'P2',
      monthNameLabel: 'Dec',
      displayLabel: 'P2',
      startDate: '2026-11-25',
      endDate: '2026-12-19',
      year: 2026,
      month: 12,
      isCurrent: true,
      isFuture: false,
      openingLiquidity: 3000,
      closingLiquidity: 5000,
      salaryIncome: 2000,
      otherIncome: 0,
      totalIncome: 2000,
      grossOutflow: 0,
      netLivingExpense: 0,
      spentOnMyself: 0,
      spentOnObligations: 0,
      reimbursableAmount: 0,
      debtRepayments: 0,
      investmentDeployed: 0,
      netCashflowSaved: 2000,
      netEconomicSaved: 2000,
      cashSavingsRate: 100,
      economicSavingsRate: 100,
      transactionCount: 1,
    },
  ];
  const report = verifyPeriodsLedgerIntegrity(badLedger);
  assert.equal(report.isHealthy, false);
  assert.equal(report.activeCount, 2);
  assert.equal(report.chainBreaks.length, 1);
  assert.equal(report.chainBreaks[0].diff, 2000);
});
