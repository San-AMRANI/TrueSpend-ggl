import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_WIDGET_DEFINITIONS,
  buildWidgetSnapshotFromDashboard,
} from '../src/lib/androidWidgets.js';

test('ANDROID_WIDGET_DEFINITIONS exposes 5 unique home-screen widgets including spex_live', () => {
  assert.equal(ANDROID_WIDGET_DEFINITIONS.length, 5);
  const ids = new Set(ANDROID_WIDGET_DEFINITIONS.map((w) => w.id));
  assert.equal(ids.size, 5);
  assert.equal(ids.has('spex_live'), true);
});

test('buildWidgetSnapshotFromDashboard computes top category, top budgets, and recent activity accurately', () => {
  const now = new Date();
  const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const ymYear = nextMonth.getFullYear();
  const ymMonth = nextMonth.getMonth() + 1;

  const snapshot = buildWidgetSnapshotFromDashboard({
    currency: 'MAD',
    ownerUserId: 'user_123',
    payrolls: [
      { id: 'p1', userId: 'user_123', scheduledFor: prevMonth.toISOString(), amount: '15000', createdAt: now.toISOString() },
      { id: 'p2', userId: 'user_123', scheduledFor: nextMonth.toISOString(), amount: '15000', createdAt: now.toISOString() },
    ],
    budgets: [
      {
        id: 'b1',
        userId: 'user_123',
        category: 'Food & Dining',
        year: ymYear,
        month: ymMonth,
        amount: '2000',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
      {
        id: 'b2',
        userId: 'user_123',
        category: 'Transport & Fuel',
        year: ymYear,
        month: ymMonth,
        amount: '1000',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ],
    transactions: [
      {
        id: 't1',
        amount: '1200',
        type: 'Expense',
        category: 'Food & Dining',
        notes: 'Carrefour Market',
        createdAt: now.toISOString(),
      } as any,
      {
        id: 't2',
        amount: '400',
        type: 'Expense',
        category: 'Transport & Fuel',
        notes: 'Shell Station',
        createdAt: new Date(now.getTime() - 3600_000).toISOString(),
      } as any,
      {
        id: 't3',
        amount: '15000',
        type: 'Income',
        category: 'Salary',
        notes: 'Monthly Salary',
        createdAt: new Date(now.getTime() - 7200_000).toISOString(),
      } as any,
    ],
    kpis: {
      accounts: [],
      totalLiquidity: 34820,
      bankBalance: 22400,
      cashOnHand: 2100,
      monthlyExpenses: 1600,
      monthlyIncome: 15000,
      adjustedTrueSpend: 1600,
      daysUntilPayday: 12,
      dailyAllowance: 350,
      dailySpent: 105,
      dailyRemaining: 245,
      dailyUsagePercent: 30,
      dailyStatus: 'on_track',
      payday: 1,
      emergencyBuffer: 5000,
      currentFinancialAmount: 15000,
      financialPeriodStart: prevMonth.toISOString(),
      financialPeriodEnd: nextMonth.toISOString(),
      nextPayrollDate: nextMonth.toISOString(),
      financialMonthReady: true,
      financialMonthMessage: null,
      safeToSpend: 8400,
      pendingPayables: 200,
      pendingReceivables: 500,
      runwayDays: 94,
      avgDailySpend: 215,
      forecast: {} as any,
      walletBalances: { Savings: 10320, Investment: 4000 },
      healthScore: 86,
      healthFactors: [],
    },
  });

  assert.equal(snapshot.signedIn, true);
  assert.equal(snapshot.currency, 'MAD');
  assert.equal(snapshot.dailyRemaining, 245);
  assert.equal(snapshot.healthScore, 86);
  assert.equal(snapshot.savingsBalance, 10320);
  assert.equal(snapshot.netCashflow, 13400);
  assert.equal(snapshot.topCategoryName, '🍔 Dining & Takeaway');
  assert.equal(snapshot.topCategorySpent, 1200);
  assert.equal(snapshot.topCategoryPercent, 75);
  assert.equal(snapshot.topBudgets.length, 2);
  assert.equal(snapshot.topBudgets[0].category, '🍔 Dining & Takeaway');
  assert.equal(snapshot.topBudgets[0].percent, 60);
  assert.equal(snapshot.recentTransactions.length, 3);
  assert.equal(snapshot.recentTransactions[0].title, 'Carrefour Market');
});
