import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeBudgetHistoryOverview,
  computePeriodBudgetReport,
  resolveActiveBudgetPeriod,
} from '../src/features/budgets/domain/budgetPeriodEngine.js';
import { buildAiContextSnapshot } from '../src/lib/aiContext.js';
import {
  computeCategorySpentThisMonth,
  evaluateWishlistAffordability,
  getActiveCategoryBudgetCap,
} from '../src/lib/wishlistEngine.js';
import type {
  CategoryBudget,
  FinancialContext,
  KPI,
  Payroll,
  Transaction,
} from '../src/types/index.js';

const PAYROLLS_25TH: Payroll[] = [
  {
    id: 'p-nov',
    userId: 'u-1',
    amount: '12000',
    scheduledFor: '2026-11-25T09:00:00.000Z',
    status: 'confirmed',
    createdAt: '2026-11-01T00:00:00.000Z',
  } as Payroll,
  {
    id: 'p-dec',
    userId: 'u-1',
    amount: '12000',
    scheduledFor: '2026-12-25T09:00:00.000Z',
    status: 'confirmed',
    createdAt: '2026-12-01T00:00:00.000Z',
  } as Payroll,
];

const PROJECT_CONTEXT: FinancialContext = {
  id: 'ctx-setup',
  userId: 'u-1',
  name: 'Desk Setup Upgrade',
  type: 'Project',
  status: 'Active',
  budget: '5000',
  createdAt: '2026-12-20T00:00:00.000Z',
} as FinancialContext;

const NOW_DEC_27 = new Date('2026-12-27T12:00:00.000Z');

test('resolveActiveBudgetPeriod maps Dec 27 (payday 25th) to January 2027 financial period, not Dec 2026', () => {
  const resolved = resolveActiveBudgetPeriod(PAYROLLS_25TH, NOW_DEC_27, 25);
  assert.equal(resolved.year, 2027);
  assert.equal(resolved.month, 1);
  assert.equal(resolved.isCurrentPeriod, true);
  assert.equal(resolved.isPaydayCycle, true);
  assert.equal(resolved.startDate, '2026-12-25');
  assert.equal(resolved.endDate, '2027-01-24');
  assert.equal(resolved.elapsedDays, 3);
  assert.equal(resolved.totalDays, 31);
  assert.equal(resolved.daysRemaining, 28);
});

test('computePeriodBudgetReport accurately computes Routine vs Combined, rollover caps, reimbursements, and unbudgeted spend', () => {
  const budgets: CategoryBudget[] = [
    // Current financial period (Jan 2027 = Dec 25 -> Jan 24)
    {
      id: 'b-food-jan',
      userId: 'u-1',
      category: '🛒 Food & Groceries',
      amount: '2000',
      rolloverEnabled: true,
      rolloverAmount: '200',
      year: 2027,
      month: 1,
    } as CategoryBudget,
    {
      id: 'b-housing-jan',
      userId: 'u-1',
      category: '🏠 Housing & Rent',
      amount: '3500',
      rolloverEnabled: false,
      rolloverAmount: '0',
      year: 2027,
      month: 1,
    } as CategoryBudget,
    {
      id: 'b-savings-jan',
      userId: 'u-1',
      category: '🛟 Emergency & goals Fund',
      amount: '2500',
      year: 2027,
      month: 1,
    } as CategoryBudget,
    // Previous financial period (Dec 2026 = Nov 25 -> Dec 24) — MUST NOT leak into Jan 2027!
    {
      id: 'b-food-dec',
      userId: 'u-1',
      category: '🛒 Food & Groceries',
      amount: '1500',
      year: 2026,
      month: 12,
    } as CategoryBudget,
  ];

  const transactions: Transaction[] = [
    // Salary arriving Dec 25 (starts Jan 2027 financial period)
    {
      id: 'tx-sal',
      userId: 'u-1',
      walletId: 'w-main',
      type: 'Income',
      category: '💼 Salary & Income',
      amount: '12000',
      createdAt: '2026-12-25T10:00:00.000Z',
    } as Transaction,
    // Rent paid Dec 26 (Obligation)
    {
      id: 'tx-rent',
      userId: 'u-1',
      walletId: 'w-main',
      type: 'Expense',
      category: '🏠 Housing & Rent',
      amount: '3500',
      createdAt: '2026-12-26T10:00:00.000Z',
    } as Transaction,
    // Groceries Dec 26 with 200 MAD reimbursement (net = 600 MAD)
    {
      id: 'tx-food',
      userId: 'u-1',
      walletId: 'w-main',
      type: 'Expense',
      category: '🛒 Food & Groceries',
      amount: '800',
      reimbursableAmount: '200',
      createdAt: '2026-12-26T14:00:00.000Z',
    } as Transaction,
    // Project-tagged Tech purchase Dec 27 (excluded from Routine Monthly, included in Combined)
    {
      id: 'tx-proj',
      userId: 'u-1',
      walletId: 'w-main',
      type: 'Expense',
      category: '🛠️ Home, Tech & Equipment',
      amount: '1500',
      contextId: PROJECT_CONTEXT.id,
      createdAt: '2026-12-27T09:00:00.000Z',
    } as Transaction,
    // Unbudgeted Transport expense Dec 27 (250 MAD)
    {
      id: 'tx-trans',
      userId: 'u-1',
      walletId: 'w-main',
      type: 'Expense',
      category: '🚗 Transport & Mobility',
      amount: '250',
      createdAt: '2026-12-27T11:00:00.000Z',
    } as Transaction,
    // Previous period expense Dec 10 (belongs to Dec 2026 period)
    {
      id: 'tx-prev-food',
      userId: 'u-1',
      walletId: 'w-main',
      type: 'Expense',
      category: '🛒 Food & Groceries',
      amount: '1200',
      createdAt: '2026-12-10T11:00:00.000Z',
    } as Transaction,
  ];

  const report = computePeriodBudgetReport({
    budgets,
    transactions,
    payrolls: PAYROLLS_25TH,
    wallets: [{ id: 'w-main', type: 'Bank' }],
    contexts: [PROJECT_CONTEXT],
    scope: 'routine',
    now: NOW_DEC_27,
    preferredPaydayDay: 25,
  });

  assert.equal(report.period.year, 2027);
  assert.equal(report.period.month, 1);
  assert.equal(report.periodIncome, 12000);
  // 2200 (2000 + 200 rollover) + 3500 + 2500 = 8200 MAD total allocated
  assert.equal(report.totalAllocated, 8200);
  // Living allocated = 2200 + 3500 = 5700 MAD
  assert.equal(report.livingAllocated, 5700);
  // Routine living spent = 3500 (rent) + 600 (net food) + 250 (unbudgeted transport) = 4350 MAD
  assert.equal(report.routineLivingSpent, 4350);
  // Project excluded = 1500 MAD -> Combined living spent = 5850 MAD
  assert.equal(report.projectExcludedSpent, 1500);
  assert.equal(report.combinedLivingSpent, 5850);
  assert.equal(report.unbudgetedSpent, 250);
  assert.equal(report.unbudgetedCategories.length, 1);
  assert.equal(report.unbudgetedCategories[0].category, '🚗 Transport & Mobility');

  const food = report.categories.find((c) => c.category === '🛒 Food & Groceries');
  assert.ok(food, 'Food category should be present');
  assert.equal(food.baseBudget, 2000);
  assert.equal(food.rolloverAmount, 200);
  assert.equal(food.allocated, 2200);
  assert.equal(food.spent, 600);
  assert.equal(food.remaining, 1600);

  // Previous period delta & history
  const overview = computeBudgetHistoryOverview({
    budgets,
    transactions,
    payrolls: PAYROLLS_25TH,
    wallets: [{ id: 'w-main', type: 'Bank' }],
    contexts: [PROJECT_CONTEXT],
    scope: 'routine',
    now: NOW_DEC_27,
    preferredPaydayDay: 25,
    maxHistoryPeriods: 6,
  });

  assert.ok(overview.previousDelta, 'Previous period delta should exist');
  assert.equal(overview.previousDelta.previousYear, 2026);
  assert.equal(overview.previousDelta.previousMonth, 12);
  assert.equal(overview.previousDelta.previousTotalAllocated, 1500);
  assert.equal(overview.previousDelta.previousLivingSpent, 1200);
  assert.ok(overview.historicalPeriods.length >= 2);
  assert.equal(overview.historicalPeriods[0].year, 2027);
  assert.equal(overview.historicalPeriods[0].month, 1);
  assert.equal(overview.historicalPeriods[1].year, 2026);
  assert.equal(overview.historicalPeriods[1].month, 12);
});

test('buildAiFinancialContext never truncates current-period budgets even with 80+ older rows and exposes full progress', () => {
  const manyOldBudgets: CategoryBudget[] = [];
  for (let m = 1; m <= 12; m += 1) {
    for (let i = 0; i < 7; i += 1) {
      manyOldBudgets.push({
        id: `old-2025-${m}-${i}`,
        userId: 'u-1',
        category: i === 0 ? '🛒 Food & Groceries' : '🚗 Transport & Mobility',
        amount: '1000',
        year: 2025,
        month: m,
      } as CategoryBudget);
    }
  }
  // Add active period budgets at the very END (simulating asc(year), asc(month) repository order!)
  const now = new Date();
  const active = resolveActiveBudgetPeriod(PAYROLLS_25TH, now, 25);
  manyOldBudgets.push({
    id: 'active-food',
    userId: 'u-1',
    category: '🛒 Food & Groceries',
    amount: '2400',
    year: active.year,
    month: active.month,
  } as CategoryBudget);

  const ctx = buildAiContextSnapshot({
    kpis: {
      accounts: [{ id: 'w-1', name: 'Main Bank', type: 'Bank', balance: 15000 }] as any,
      safeToSpend: 9000,
      dailyAllowance: 300,
      daysUntilPayday: 20,
      monthlyIncome: 12000,
      monthlyExpenses: 2000,
      emergencyBuffer: 3000,
    } as KPI,
    transactions: [
      {
        id: 'tx-active-food',
        userId: 'u-1',
        walletId: 'w-1',
        type: 'Expense',
        category: '🛒 Food & Groceries',
        amount: '600',
        createdAt: now.toISOString(),
      } as Transaction,
    ],
    debts: [],
    budgets: manyOldBudgets,
    payrolls: PAYROLLS_25TH,
    goals: [],
    subscriptions: [],
    contexts: [],
    userSettings: { payday: 25 },
    // Intentionally narrow focus scope to prove budgetAllocations is STILL populated!
    focusScopes: ['transactions'],
  });

  assert.equal(ctx.budgetAllocations.activePeriod.year, active.year);
  assert.equal(ctx.budgetAllocations.activePeriod.month, active.month);
  assert.equal(ctx.budgetAllocations.summary.totalAllocatedMad, 2400);
  const foodRow = ctx.budgetAllocations.categories.find(
    (c) => c.category === '🛒 Food & Groceries'
  );
  assert.ok(foodRow, 'Active period Food budget must not be truncated');
  assert.equal(foodRow.allocatedMad, 2400);
  assert.equal(foodRow.spentMad, 600);
  assert.equal(foodRow.remainingMad, 1800);
  assert.equal(foodRow.pctUsed, 25);
  assert.equal(ctx.budgets[0].year, active.year);
  assert.equal(ctx.budgets[0].month, active.month);
});

test('wishlistEngine honors payday-to-payday financial period caps and spending when payrolls are provided', () => {
  const budgets: CategoryBudget[] = [
    // Dec 2026 (old period) cap = 500
    {
      id: 'b-tech-dec',
      userId: 'u-1',
      category: '🛠️ Home, Tech & Equipment',
      amount: '500',
      year: 2026,
      month: 12,
    } as CategoryBudget,
    // Jan 2027 (active period on Dec 27!) cap = 3000
    {
      id: 'b-tech-jan',
      userId: 'u-1',
      category: '🛠️ Home, Tech & Equipment',
      amount: '3000',
      year: 2027,
      month: 1,
    } as CategoryBudget,
  ];
  const transactions: Transaction[] = [
    // Previous cycle spend Dec 10 (must NOT count against Jan 2027 cap)
    {
      id: 'tx-tech-old',
      userId: 'u-1',
      walletId: 'w-1',
      type: 'Expense',
      category: '🛠️ Home, Tech & Equipment',
      amount: '450',
      createdAt: '2026-12-10T10:00:00.000Z',
    } as Transaction,
    // Current cycle spend Dec 26 (MUST count against Jan 2027 cap)
    {
      id: 'tx-tech-new',
      userId: 'u-1',
      walletId: 'w-1',
      type: 'Expense',
      category: '🛠️ Home, Tech & Equipment',
      amount: '1000',
      createdAt: '2026-12-26T10:00:00.000Z',
    } as Transaction,
  ];

  const cap = getActiveCategoryBudgetCap(
    budgets,
    '🛠️ Home, Tech & Equipment',
    NOW_DEC_27.getTime(),
    PAYROLLS_25TH,
    25
  );
  const spent = computeCategorySpentThisMonth(
    transactions,
    '🛠️ Home, Tech & Equipment',
    NOW_DEC_27.getTime(),
    PAYROLLS_25TH,
    25
  );
  assert.equal(cap, 3000);
  assert.equal(spent, 1000);

  const evalRes = evaluateWishlistAffordability({
    outlayMad: 1500,
    category: '🛠️ Home, Tech & Equipment',
    kpis: { safeToSpend: 8000, dailyAllowance: 300, daysUntilPayday: 28 } as KPI,
    budgets,
    transactions,
    payrolls: PAYROLLS_25TH,
    preferredPaydayDay: 25,
    nowMs: NOW_DEC_27.getTime(),
  });
  assert.equal(evalRes.categoryCapMad, 3000);
  assert.equal(evalRes.categorySpentMad, 1000);
  assert.equal(evalRes.categoryRemainingAfterMad, 500);
  assert.equal(evalRes.exceedsCategoryBudget, false);
});

test('budgetPeriodEngine maintains pure domain isolation (zero React/Express/DB/DOM imports)', () => {
  const enginePath = path.resolve(
    process.cwd(),
    'src/features/budgets/domain/budgetPeriodEngine.ts'
  );
  const source = fs.readFileSync(enginePath, 'utf8');
  assert.doesNotMatch(source, /from\s+['"]react['"]/);
  assert.doesNotMatch(source, /from\s+['"]express['"]/);
  assert.doesNotMatch(source, /from\s+['"].*db\/index/);
  assert.doesNotMatch(source, /\bwindow\b|\bdocument\b|\blocalStorage\b/);
});
