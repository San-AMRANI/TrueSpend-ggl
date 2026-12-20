import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCashRecoveryTimestamp,
  computeClosingSweepTimestamp,
  computeNextPayrollDate,
  computeObligationsDueBeforePayday,
  computeYearlyAuditMetrics,
  findMatchingExpectedPayroll,
  planMonthlyPocketSweep,
  resolveClosingPeriodInfo,
} from '../src/lib/cycleCloseout.js';
import { computeFinancialState } from '../src/lib/financialEngine.js';
import { getCurrentFinancialMonth, hasExplicitFuturePayroll } from '../src/lib/financialMonth.js';

const WALLETS = [
  { id: 'w-bank', name: 'Main Bank', type: 'Bank', isMain: true, initialBalance: 500 },
  { id: 'w-cash', name: 'Cash Wallet', type: 'Cash', isMain: false, initialBalance: 20 },
  { id: 'w-save', name: 'Savings Reserve', type: 'Savings', isMain: false, initialBalance: 3000 },
  {
    id: 'w-cc',
    name: 'Credit Card',
    type: 'Bank',
    isMain: false,
    initialBalance: -200,
    accountSubtype: 'CreditCard',
    creditLimit: 5000,
  },
];

test('bank_and_cash_recover sweeps Bank + Cash to Savings and recovers Cash from incoming payroll with exact same-day timestamp cutoff', () => {
  const plan = planMonthlyPocketSweep({
    wallets: WALLETS,
    walletBalances: { 'w-bank': 450, 'w-cash': 20, 'w-save': 3000, 'w-cc': -200 },
    pendingPayablesMad: 0,
    dueBeforePaydayObligationsMad: 0,
    sweepMode: 'bank_and_cash_recover',
    depositWalletId: 'w-bank',
    destinationSavingsWalletId: 'w-save',
    incomingSalaryMad: 10000,
  });

  assert.equal(plan.sweptBankAmountMad, 450);
  assert.equal(plan.sweptCashAmountMad, 20);
  assert.equal(plan.totalSweptAmountMad, 470);
  assert.equal(plan.recoveredCashAmountMad, 20);
  assert.equal(plan.projectedDepositWalletBalanceMad, 9980);
  assert.equal(plan.sweeps.length, 2);
  assert.equal(plan.walletRecoveries.length, 1);
  assert.equal(plan.cashRecoveries[0].sourceBankWalletId, 'w-bank');
  assert.equal(plan.cashRecoveries[0].destinationCashWalletId, 'w-cash');
  assert.equal(plan.cashRecoveries[0].amountMad, 20);

  // Simulate payday on 2026-11-25 with clean calendar-day boundaries (matching f3f779db):
  //  - Pre-payday coffee (-50 MAD) on 2026-11-24T19:30:00Z (MUST stay in closing month!)
  //  - Pre-deposit sweeps on 2026-11-24T21:59:30Z & 21:59:34Z (MUST stay in closing month!)
  //  - Salary deposit (+10,000 MAD) on 2026-11-25T14:00:00Z (starts NEW month!)
  //  - Cash recovery (+20 MAD Bank -> Cash) on 2026-11-25T14:00:02Z (inside NEW month!)
  //  - Afternoon dinner (-100 MAD) on 2026-11-25T20:00:00Z (inside NEW month!)
  const receivedDate = new Date('2026-11-25T14:00:00.000Z');
  const prevDayCoffeeTs = new Date('2026-11-24T19:30:00.000Z');
  const bankSweepTs = computeClosingSweepTimestamp(receivedDate, 0);
  const cashSweepTs = computeClosingSweepTimestamp(receivedDate, 4);
  const cashRecoverTs = computeCashRecoveryTimestamp(receivedDate, 0);
  const afternoonDinnerTs = new Date('2026-11-25T20:00:00.000Z');

  assert.equal(bankSweepTs.toISOString().slice(0, 10), '2026-11-24', 'sweep must land on the day before payday');
  assert.ok(bankSweepTs.getTime() < receivedDate.getTime(), 'sweep must be strictly before salary deposit');
  assert.ok(cashRecoverTs.getTime() > receivedDate.getTime(), 'recovery must be strictly after salary deposit');

  const payrolls = [
    { id: 'p-oct', scheduledFor: '2026-10-25T12:00:00.000Z', amount: '10000', status: 'confirmed', confirmedAt: '2026-10-25T12:00:00.000Z' },
    { id: 'p-nov', scheduledFor: receivedDate.toISOString(), amount: '10000', status: 'confirmed', confirmedAt: receivedDate.toISOString() },
    { id: 'p-dec', scheduledFor: '2026-12-25T12:00:00.000Z', amount: '10000', status: 'expected' },
  ];

  const transactions = [
    {
      id: 'tx-prev-day-coffee',
      type: 'Expense' as const,
      amount: '50',
      walletId: 'w-bank',
      category: '☕ Coffee & Quick Food',
      createdAt: prevDayCoffeeTs.toISOString(),
    },
    {
      id: 'tx-sweep-bank',
      type: 'Transfer' as const,
      amount: '450',
      walletId: 'w-bank',
      destinationWalletId: 'w-save',
      category: '💰 Savings & Goals',
      createdAt: bankSweepTs.toISOString(),
    },
    {
      id: 'tx-sweep-cash',
      type: 'Transfer' as const,
      amount: '20',
      walletId: 'w-cash',
      destinationWalletId: 'w-save',
      category: '💰 Savings & Goals',
      createdAt: cashSweepTs.toISOString(),
    },
    {
      id: 'tx-salary',
      type: 'Income' as const,
      amount: '10000',
      walletId: 'w-bank',
      category: '📥 Income',
      createdAt: receivedDate.toISOString(),
    },
    {
      id: 'tx-recover-cash',
      type: 'Transfer' as const,
      amount: '20',
      walletId: 'w-bank',
      destinationWalletId: 'w-cash',
      category: '🔄 Transfer',
      createdAt: cashRecoverTs.toISOString(),
    },
  ];

  const liquidWallets = WALLETS.filter((w) => w.id !== 'w-cc');

  // 1) Just before midnight closing Nov 24 (2026-11-24T23:55Z): closing cycle includes coffee & 470 MAD swept!
  const closingState = computeFinancialState({
    transactions: transactions.slice(0, 3) as any,
    payrolls: payrolls as any,
    debts: [],
    budgets: [],
    wallets: liquidWallets as any,
    now: new Date('2026-11-24T23:55:00.000Z'),
  });
  assert.equal(closingState.walletBalances['w-bank'], 0);
  assert.equal(closingState.walletBalances['w-cash'], 0);
  assert.equal(closingState.walletBalances['w-save'], 3470);
  assert.equal(closingState.monthlyExpenses, 50);
  assert.equal(closingState.monthlySavingsFunded, 470);

  // 2) Right after salary lands (2026-11-25T15:00Z):
  //    - Cash pocket physically holds 20 MAD (recovered from incoming payroll)
  //    - Main Bank holds 9,980 MAD
  //    - Savings Reserve holds 3,470 MAD
  //    - Safe-to-Spend is EXACTLY 10,000 MAD
  //    - Previous day's coffee & closing sweeps are NOT counted in new cycle!
  const incomingState = computeFinancialState({
    transactions: transactions as any,
    payrolls: payrolls as any,
    debts: [],
    budgets: [],
    wallets: liquidWallets as any,
    now: new Date('2026-11-25T15:00:00.000Z'),
  });

  assert.equal(incomingState.walletBalances['w-cash'], 20);
  assert.equal(incomingState.walletBalances['w-bank'], 9980);
  assert.equal(incomingState.walletBalances['w-save'], 3470);
  assert.equal(incomingState.safeToSpend, 10000);
  assert.equal(incomingState.monthlyIncome, 10000);
  assert.equal(incomingState.monthlySavingsFunded, 0);
  assert.equal(incomingState.monthlyExpenses, 0);
  assert.equal(incomingState.dailySpent, 0);
  assert.equal(incomingState.daysUntilPayday, 30);
  assert.ok(Math.abs(incomingState.dailyAllowance - 10000 / 30) < 0.01);

  // 3) After afternoon dinner (-100 MAD at 20:00Z): counted cleanly in the NEW month & today's dailySpent!
  const eveningState = computeFinancialState({
    transactions: [
      ...transactions,
      {
        id: 'tx-dinner',
        type: 'Expense' as const,
        amount: '100',
        walletId: 'w-bank',
        category: '🍔 Dining & Takeaway',
        createdAt: afternoonDinnerTs.toISOString(),
      },
    ] as any,
    payrolls: payrolls as any,
    debts: [],
    budgets: [],
    wallets: liquidWallets as any,
    now: new Date('2026-11-25T21:00:00.000Z'),
  });
  assert.equal(eveningState.monthlyExpenses, 100);
  assert.equal(eveningState.dailySpent, 100);
  assert.equal(eveningState.walletBalances['w-bank'], 9880);
});

test('Phase 3 recovery restores all non-deposit spendable wallets from depositWallet and NEVER drives any bank negative', () => {
  const multiWallets = [
    { id: 'w-main', name: 'CIH Main', type: 'Bank', isMain: true },
    { id: 'w-secondary', name: 'Attijari Checking', type: 'Bank', isMain: false },
    { id: 'w-cash', name: 'Pocket Cash', type: 'Cash', isMain: false },
    { id: 'w-save', name: 'Savings Reserve', type: 'Savings', isMain: false },
  ];

  // Case A: Salary lands in Secondary Bank (NOT Main Bank!).
  // Both CIH Main (400) and Pocket Cash (200) are swept to Savings AND recovered strictly from Attijari Checking!
  const planAltDeposit = planMonthlyPocketSweep({
    wallets: multiWallets,
    walletBalances: { 'w-main': 400, 'w-secondary': 150, 'w-cash': 200, 'w-save': 1000 },
    pendingPayablesMad: 0,
    dueBeforePaydayObligationsMad: 0,
    sweepMode: 'bank_and_cash_recover',
    depositWalletId: 'w-secondary',
    destinationSavingsWalletId: 'w-save',
    incomingSalaryMad: 8000,
  });

  assert.equal(planAltDeposit.depositWalletId, 'w-secondary');
  assert.equal(planAltDeposit.totalSweptAmountMad, 750); // 150 + 400 + 200
  assert.equal(planAltDeposit.walletRecoveries.length, 2);
  assert.ok(planAltDeposit.walletRecoveries.every((r) => r.sourceBankWalletId === 'w-secondary'));
  assert.equal(planAltDeposit.recoveredCashAmountMad, 600); // 400 back to CIH Main + 200 back to Cash
  assert.equal(planAltDeposit.projectedDepositWalletBalanceMad, 7400); // 8000 - 600 >= 0

  // Case B: Tiny salary (300 MAD) vs large swept non-deposit balances (600 MAD).
  // Recovery MUST be capped at 300 MAD so depositWallet ends at 0 MAD (NEVER negative!).
  const planSmallSalary = planMonthlyPocketSweep({
    wallets: multiWallets,
    walletBalances: { 'w-main': 500, 'w-secondary': 400, 'w-cash': 200, 'w-save': 1000 },
    pendingPayablesMad: 0,
    dueBeforePaydayObligationsMad: 0,
    sweepMode: 'bank_and_cash_recover',
    depositWalletId: 'w-main',
    destinationSavingsWalletId: 'w-save',
    incomingSalaryMad: 300,
  });

  assert.equal(planSmallSalary.recoveredCashAmountMad, 300);
  assert.equal(planSmallSalary.projectedDepositWalletBalanceMad, 0);
  assert.ok(planSmallSalary.projectedDepositWalletBalanceMad >= 0, 'deposit bank must never go negative');
});

test('computeObligationsDueBeforePayday protects ONLY bills/payables strictly BEFORE planned payday (25th), ignoring bills on/after 25th', () => {
  const obligations = computeObligationsDueBeforePayday({
    plannedPaydayDate: '2026-11-25T12:00:00.000Z',
    debts: [
      { id: 'd-before', type: 'Payable', status: 'Pending', personName: 'Electric Bill', remainingBalance: '250', dueDate: '2026-11-22' },
      { id: 'd-on', type: 'Payable', status: 'Pending', personName: 'Rent on Payday', remainingBalance: '3000', dueDate: '2026-11-25' },
      { id: 'd-after', type: 'Payable', status: 'Pending', personName: 'Next Month Bill', remainingBalance: '400', dueDate: '2026-11-28' },
      { id: 'd-recv', type: 'Receivable', status: 'Pending', personName: 'Friend Owes Me', remainingBalance: '500', dueDate: '2026-11-20' },
    ],
    occurrences: [
      { id: 'o-before', sourceType: 'subscription', sourceId: 'sub-1', title: 'Internet', status: 'scheduled', expectedAmount: '150', expectedDate: '2026-11-24' },
      { id: 'o-after', sourceType: 'subscription', sourceId: 'sub-2', title: 'Gym', status: 'scheduled', expectedAmount: '300', expectedDate: '2026-11-27' },
      { id: 'o-income', sourceType: 'recurring_income', sourceId: 'inc-1', title: 'Side Gig', status: 'scheduled', expectedAmount: '900', expectedDate: '2026-11-20' },
    ],
    subscriptions: [
      // sub-1 is already in occurrences above -> MUST NOT double count!
      { id: 'sub-1', name: 'Internet', amount: '150', nextBillingDate: '2026-11-24', status: 'active' },
      // sub-3 has no occurrence yet -> MUST be protected because 2026-11-23 < 2026-11-25
      { id: 'sub-3', name: 'Water Bill', amount: '50', nextBillingDate: '2026-11-23', status: 'active' },
      // sub-4 due after payday -> MUST NOT be protected
      { id: 'sub-4', name: 'Cloud Storage', amount: '100', nextBillingDate: '2026-11-26', status: 'active' },
    ],
  });

  assert.equal(obligations.billCount, 3);
  assert.equal(obligations.totalMad, 450); // 250 debt + 150 Internet (deduped) + 50 Water Bill!

  const plan = planMonthlyPocketSweep({
    wallets: WALLETS,
    walletBalances: { 'w-bank': 500, 'w-cash': 20, 'w-save': 3000 },
    pendingPayablesMad: 3650,
    dueBeforePaydayObligationsMad: obligations.totalMad,
    sweepMode: 'bank_and_cash_recover',
    depositWalletId: 'w-bank',
    destinationSavingsWalletId: 'w-save',
    incomingSalaryMad: 10000,
  });

  // Main Bank had 500 MAD, 450 MAD is protected for pre-25th bills -> only 50 MAD swept from Main Bank!
  assert.equal(plan.protectedPayablesMad, 450);
  assert.equal(plan.sweptBankAmountMad, 50);
  assert.equal(plan.sweptCashAmountMad, 20);
  assert.equal(plan.recoveredCashAmountMad, 20);
  // Deposit wallet ends with 450 protected + 10,000 salary - 20 cash recovery = 10,430 MAD
  assert.equal(plan.projectedDepositWalletBalanceMad, 10430);
});

test('unconfigured next-month payroll synthesizes projected open period so KPIs & dailyAllowance remain healthy while Spex knows to prompt', () => {
  const onlyCurrentPayrolls = [
    { id: 'p-nov', scheduledFor: '2026-11-19T14:00:00.000Z', amount: '10000', status: 'confirmed', confirmedAt: '2026-11-19T14:00:00.000Z' },
  ];

  const now = new Date('2026-11-20T10:00:00.000Z');
  assert.equal(hasExplicitFuturePayroll(onlyCurrentPayrolls, now), false);

  // Projected end anchors to user's preferred payday day (25th) -> Dec 25!
  const currentFm = getCurrentFinancialMonth(onlyCurrentPayrolls, now, 25);
  assert.ok(currentFm, 'should synthesize an open projected financial period');
  assert.equal(currentFm.isProjectedEnd, true);
  assert.equal(currentFm.endPayroll.scheduledFor.toString().slice(0, 10), '2026-12-25');

  const state = computeFinancialState({
    transactions: [
      {
        id: 'tx-sal',
        type: 'Income' as const,
        amount: '10000',
        walletId: 'w-bank',
        category: '📥 Income',
        createdAt: '2026-11-19T14:00:00.000Z',
      },
    ] as any,
    payrolls: onlyCurrentPayrolls as any,
    debts: [],
    budgets: [],
    wallets: [{ id: 'w-bank', name: 'Main Bank', type: 'Bank', isMain: true, initialBalance: 0 }] as any,
    userSettings: { payday: 25, salary: 10000 },
    now,
  });

  assert.equal(state.financialMonthReady, true);
  assert.equal(state.isProjectedPayday, true);
  assert.ok(state.daysUntilPayday > 0, 'daysUntilPayday should stay positive using projected payday');
  assert.ok(state.dailyAllowance > 0, 'dailyAllowance must not collapse to 0');
});

test('findMatchingExpectedPayroll detects early manual salary logs within 12 days and ignores unrelated income', () => {
  const payrolls = [
    { id: 'p-dec', scheduledFor: '2026-12-25T12:00:00.000Z', amount: '10000', status: 'expected', walletId: 'w-bank' },
  ];

  const earlyMatch = findMatchingExpectedPayroll(payrolls, '2026-12-19', 9800, 'w-bank');
  assert.equal(earlyMatch?.id, 'p-dec');

  const tinySideIncome = findMatchingExpectedPayroll(payrolls, '2026-12-19', 250, 'w-cash');
  assert.equal(tinySideIncome, null);

  const farDate = findMatchingExpectedPayroll(payrolls, '2026-12-01', 10000, 'w-bank');
  assert.equal(farDate, null);
});

test('alternative sweep modes (main_bank_only, safe_surplus_only, all_pocket_no_recover, disabled) compute accurately', () => {
  const bankOnly = planMonthlyPocketSweep({
    wallets: WALLETS,
    walletBalances: { 'w-bank': 500, 'w-cash': 20, 'w-save': 3000 },
    pendingPayablesMad: 150,
    sweepMode: 'main_bank_only',
    depositWalletId: 'w-bank',
    destinationSavingsWalletId: 'w-save',
    incomingSalaryMad: 10000,
  });
  assert.equal(bankOnly.sweptBankAmountMad, 500);
  assert.equal(bankOnly.sweptCashAmountMad, 0);
  assert.equal(bankOnly.recoveredCashAmountMad, 0);

  const safeOnly = planMonthlyPocketSweep({
    wallets: WALLETS,
    walletBalances: { 'w-bank': 500, 'w-cash': 20, 'w-save': 3000 },
    pendingPayablesMad: 150,
    sweepMode: 'safe_surplus_only',
    depositWalletId: 'w-bank',
    destinationSavingsWalletId: 'w-save',
    incomingSalaryMad: 10000,
  });
  assert.equal(safeOnly.sweptBankAmountMad, 350);
  assert.equal(safeOnly.sweptCashAmountMad, 0);

  const allNoRecover = planMonthlyPocketSweep({
    wallets: WALLETS,
    walletBalances: { 'w-bank': 500, 'w-cash': 20, 'w-save': 3000 },
    pendingPayablesMad: 0,
    sweepMode: 'all_pocket_no_recover',
    depositWalletId: 'w-bank',
    destinationSavingsWalletId: 'w-save',
    incomingSalaryMad: 10000,
  });
  assert.equal(allNoRecover.totalSweptAmountMad, 520);
  assert.equal(allNoRecover.recoveredCashAmountMad, 0);

  const disabled = planMonthlyPocketSweep({
    wallets: WALLETS,
    walletBalances: { 'w-bank': 500, 'w-cash': 20, 'w-save': 3000 },
    pendingPayablesMad: 0,
    sweepMode: 'disabled',
    depositWalletId: 'w-bank',
    destinationSavingsWalletId: 'w-save',
    incomingSalaryMad: 10000,
  });
  assert.equal(disabled.totalSweptAmountMad, 0);
  assert.equal(disabled.sweeps.length, 0);
});

test('computeNextPayrollDate handles month-end clamping, year rollover, and anchoring early confirmation back to planned payday day', () => {
  assert.equal(computeNextPayrollDate('2026-01-31T12:00:00.000Z', 31), '2026-02-28');
  assert.equal(computeNextPayrollDate('2028-01-31T12:00:00.000Z', 31), '2028-02-29');
  assert.equal(computeNextPayrollDate('2026-12-25T12:00:00.000Z', 25), '2027-01-25');
  // Early confirmation on Nov 19 with planned payday day 25 -> next month anchors to Dec 25!
  assert.equal(computeNextPayrollDate('2026-11-19T12:00:00.000Z', 25), '2026-12-25');
});

test('resolveClosingPeriodInfo detects Year-End accurately for both late-month and 1st-of-month paydays', () => {
  const nov = resolveClosingPeriodInfo('2026-11-25T12:00:00.000Z', 25);
  assert.equal(nov.closingCycleKey, '2026-11');
  assert.equal(nov.incomingYear, 2026);
  assert.equal(nov.incomingMonth, 12);
  assert.equal(nov.isYearEnd, false);

  const dec25 = resolveClosingPeriodInfo('2026-12-25T12:00:00.000Z', 25);
  assert.equal(dec25.closingCycleKey, '2026-12');
  assert.equal(dec25.incomingYear, 2027);
  assert.equal(dec25.incomingMonth, 1);
  assert.equal(dec25.isYearEnd, true);
  assert.equal(dec25.closingCalendarYear, 2026);

  const jan1 = resolveClosingPeriodInfo('2027-01-01T12:00:00.000Z', 1);
  assert.equal(jan1.isYearEnd, true);
  assert.equal(jan1.closingCalendarYear, 2026);
});

test('computeYearlyAuditMetrics produces accurate annual financial report across income, expenses, sweeps, subscriptions, projects, debts, and net worth', () => {
  const summary = computeYearlyAuditMetrics({
    year: 2026,
    wallets: [
      { id: 'w-bank', name: 'Main Bank', type: 'Bank', isMain: true },
      { id: 'w-save', name: 'Savings', type: 'Savings', isMain: false },
      { id: 'w-inv', name: 'Brokerage', type: 'Investment', isMain: false },
    ],
    transactions: [
      {
        id: 't1',
        type: 'Income',
        amount: '10000',
        walletId: 'w-bank',
        category: '📥 Income',
        createdAt: '2026-01-25T12:00:00.000Z',
      },
      {
        id: 't2',
        type: 'Income',
        amount: '400',
        walletId: 'w-bank',
        category: 'Debt Repayment',
        notes: 'Reimbursement from Omar',
        createdAt: '2026-02-10T12:00:00.000Z',
      },
      {
        id: 't3',
        type: 'Expense',
        amount: '3000',
        walletId: 'w-bank',
        category: '🛒 Groceries',
        createdAt: '2026-01-28T12:00:00.000Z',
      },
      {
        id: 't4',
        type: 'Transfer',
        amount: '2500',
        walletId: 'w-bank',
        destinationWalletId: 'w-save',
        category: '💰 Savings & Goals',
        createdAt: '2026-02-24T22:55:00.000Z',
      },
      {
        id: 't5',
        type: 'Transfer',
        amount: '1500',
        walletId: 'w-bank',
        destinationWalletId: 'w-inv',
        category: '📈 Investments',
        createdAt: '2026-03-01T12:00:00.000Z',
      },
      {
        id: 't6',
        type: 'Expense',
        amount: '2000',
        walletId: 'w-bank',
        category: '🖥️ Home, Tech & Equipment',
        contextId: 'ctx-desk',
        createdAt: '2026-06-15T12:00:00.000Z',
      },
    ],
    payrolls: [
      { id: 'p1', scheduledFor: '2026-01-25T12:00:00.000Z', amount: '10000', status: 'confirmed' },
    ],
    subscriptions: [
      { id: 's1', name: 'Car Insurance', amount: '3600', billingCycle: 'yearly', status: 'active' },
      { id: 's2', name: 'Mobile Plan', amount: '100', billingCycle: 'monthly', status: 'active' },
    ],
    debts: [
      { id: 'd1', type: 'Receivable', status: 'Pending', remainingBalance: '600' },
      { id: 'd2', type: 'Payable', status: 'Pending', remainingBalance: '250' },
    ],
    goals: [
      { id: 'g1', name: 'Emergency', currentAmount: '10000', targetAmount: '10000' },
      { id: 'g2', name: 'Laptop', currentAmount: '2000', targetAmount: '8000' },
    ],
    contexts: [
      { id: 'ctx-desk', name: 'Room Setup', status: 'Active', endDate: '2026-10-01', budgetLimit: '5000' },
    ],
    snapshots: [
      { snapshotDate: '2026-01-25', totalNetWorthMad: '12000' },
      { snapshotDate: '2026-12-25', totalNetWorthMad: '19500' },
    ],
  });

  assert.equal(summary.earnedIncomeMad, 10000);
  assert.equal(summary.reimbursementsExcludedMad, 400);
  assert.equal(summary.netLivingSpendMad, 5000);
  assert.equal(summary.totalSavedAndSweptMad, 2500);
  assert.equal(summary.totalInvestedMad, 1500);
  assert.equal(summary.annualSavingsRatePercent, 50);
  assert.equal(summary.subscriptionsAudit.annualizedTotalMad, 4800);
  assert.equal(summary.subscriptionsAudit.nonMonthlyAnnualTotalMad, 3600);
  assert.equal(summary.subscriptionsAudit.nonMonthlySinkingFundMonthlyMad, 300);
  assert.equal(summary.projectsAudit.completedOrExpiredToArchive.length, 1);
  assert.equal(summary.projectsAudit.completedOrExpiredToArchive[0].spentInYearMad, 2000);
  assert.equal(summary.debtCarryForward.openReceivablesMad, 600);
  assert.equal(summary.debtCarryForward.openPayablesMad, 250);
  assert.equal(summary.goalsAudit.completedGoalsCount, 1);
  assert.equal(summary.netWorthAudit.deltaNetWorthMad, 7500);
});
