import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWishlistSummary,
  evaluateCoolingOffStatus,
  evaluatePriceWatch,
  evaluateWishlistAffordability,
  evaluateWishlistBundle,
  validateWishlistBundleInput,
  validateWishlistItemInput,
} from '../src/lib/wishlistEngine.js';
import type { CategoryBudget, Goal, KPI, Transaction, WishlistBundle, WishlistItem } from '../src/types/index.js';

const NOW_MS = Date.UTC(2026, 11, 8, 12, 0, 0);

const baseKpi = {
  totalLiquidity: 15000,
  bankBalance: 14000,
  cashOnHand: 1000,
  emergencyBuffer: 4000,
  investmentReserve: 0,
  pendingPayables: 0,
  pendingReceivables: 0,
  monthlyIncome: 12000,
  monthlyExpenses: 4000,
  adjustedTrueSpend: 4000,
  safeToSpend: 11000,
  dailyAllowance: 550,
  dailySpent: 0,
  dailyRemaining: 550,
  avgDailySpend: 200,
  daysUntilPayday: 20,
  runwayDays: 55,
  accounts: [],
} as unknown as KPI;

const makeItem = (overrides: Partial<WishlistItem> = {}): WishlistItem => ({
  id: 'item-1',
  userId: 'user-1',
  name: 'Standing Desk',
  estimatedPrice: 2500,
  currency: 'MAD',
  estimatedPriceMad: 2500,
  initialPrice: 2700,
  targetPrice: 2300,
  actualPaidPrice: null,
  category: '🛠️ Home, Tech & Equipment',
  priority: 'high',
  status: 'wanted',
  walletId: null,
  goalId: null,
  contextId: null,
  bundleId: null,
  merchant: 'IKEA',
  productUrl: null,
  notes: null,
  coolingOffHours: 0,
  coolingOffUntil: null,
  priceHistory: [{ price: 2700, recordedAt: '2026-12-01T10:00:00Z' }],
  linkedTransactionId: null,
  targetBuyDate: null,
  purchasedAt: null,
  archivedAt: null,
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  ...overrides,
});

test('validateWishlistItemInput and validateWishlistBundleInput enforce domain invariants', () => {
  assert.equal(validateWishlistItemInput({ name: '', estimatedPrice: 100 }).valid, false);
  assert.equal(validateWishlistItemInput({ name: 'Desk', estimatedPrice: 0 }).valid, false);
  assert.equal(validateWishlistItemInput({ name: 'Desk', estimatedPrice: 100, targetPrice: -5 }).valid, false);
  assert.equal(validateWishlistItemInput({ name: 'Desk', estimatedPrice: 100, productUrl: 'ftp://bad.test' }).valid, false);
  assert.equal(
    validateWishlistItemInput({
      name: 'Desk',
      estimatedPrice: 2500,
      targetPrice: 2200,
      priority: 'high',
      coolingOffHours: 72,
      productUrl: 'https://example.com/desk',
    }).valid,
    true
  );
  assert.equal(validateWishlistBundleInput({ name: '' }).valid, false);
  assert.equal(validateWishlistBundleInput({ name: 'Home Office' }).valid, true);
});

test('evaluateCoolingOffStatus detects active lock vs expired lock', () => {
  const locked = evaluateCoolingOffStatus(
    makeItem({
      coolingOffHours: 72,
      coolingOffUntil: new Date(NOW_MS + 36 * 3600 * 1000).toISOString(),
    }),
    NOW_MS
  );
  assert.equal(locked.isLocked, true);
  assert.equal(locked.unlocked, false);
  assert.ok(locked.remainingHours >= 35.9);

  const expired = evaluateCoolingOffStatus(
    makeItem({
      coolingOffHours: 24,
      coolingOffUntil: new Date(NOW_MS - 3600 * 1000).toISOString(),
    }),
    NOW_MS
  );
  assert.equal(expired.isLocked, false);
  assert.equal(expired.unlocked, true);
});

test('evaluatePriceWatch computes drops, increases, and target hits', () => {
  const dropHit = evaluatePriceWatch(
    makeItem({
      estimatedPrice: 2150,
      initialPrice: 2500,
      targetPrice: 2200,
      priceHistory: [
        { price: 2500, recordedAt: '2026-12-01T00:00:00Z' },
        { price: 2150, recordedAt: '2026-12-05T00:00:00Z' },
      ],
    })
  );
  assert.equal(dropHit.hasPriceDrop, true);
  assert.equal(dropHit.atOrBelowTarget, true);
  assert.equal(dropHit.deltaFromInitial, -350);
  assert.equal(dropHit.lowestObserved, 2150);
});

test('evaluateWishlistAffordability respects Safe-to-Spend, Goal funding, Category caps, and Buffer breach', () => {
  const budgets: CategoryBudget[] = [
    {
      id: 'b-1',
      userId: 'user-1',
      category: '🛠️ Home, Tech & Equipment',
      year: 2026,
      month: 12,
      amount: '3000',
    } as CategoryBudget,
  ];
  const txs: Transaction[] = [
    {
      id: 'tx-1',
      amount: '1000',
      type: 'Expense',
      category: '🛠️ Home, Tech & Equipment',
      createdAt: '2026-12-03T10:00:00Z',
    } as Transaction,
  ];
  const goal: Goal = {
    id: 'goal-1',
    userId: 'user-1',
    name: 'Tech Pocket',
    targetAmount: '3000',
    currentAmount: '1500',
    autoSyncBalance: false,
    deadline: null,
    category: 'Savings',
    notes: '',
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  // 2500 + 1000 spent = 3500 > 3000 cap -> budget_warning even though Safe-to-Spend is 11000
  const budgetWarn = evaluateWishlistAffordability({
    outlayMad: 2500,
    category: '🛠️ Home, Tech & Equipment',
    goal: null,
    kpis: baseKpi,
    budgets,
    transactions: txs,
    nowMs: NOW_MS,
  });
  assert.equal(budgetWarn.verdict, 'budget_warning');
  assert.equal(budgetWarn.exceedsCategoryBudget, true);

  // With goal covering 1500 out of 2500, out-of-pocket is only 1000 (safe = 10000)
  const funded = evaluateWishlistAffordability({
    outlayMad: 2500,
    category: '📦 Others',
    goal,
    kpis: baseKpi,
    budgets: [],
    transactions: [],
    nowMs: NOW_MS,
  });
  assert.equal(funded.verdict, 'ready_safe');
  assert.equal(funded.goalCoveredMad, 1500);
  assert.equal(funded.outOfPocketAfterGoalMad, 1000);
  assert.equal(funded.afterSafeToSpendWithGoalMad, 10000);

  // Outlay exceeding Safe-to-Spend triggers impacts_buffer
  const breach = evaluateWishlistAffordability({
    outlayMad: 12500,
    category: '📦 Others',
    goal: null,
    kpis: baseKpi,
    budgets: [],
    transactions: [],
    nowMs: NOW_MS,
  });
  assert.equal(breach.verdict, 'impacts_buffer');
  assert.equal(breach.breachesEmergencyBuffer, true);
});

test('evaluateWishlistBundle and computeWishlistSummary compute totals accurately', () => {
  const bundle: WishlistBundle = {
    id: 'bun-1',
    userId: 'user-1',
    name: 'Workspace Setup',
    description: null,
    contextId: null,
    targetDate: null,
    status: 'active',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  const items: WishlistItem[] = [
    makeItem({ id: 'i1', estimatedPrice: 2500, estimatedPriceMad: 2500, initialPrice: 2700, bundleId: 'bun-1' }),
    makeItem({
      id: 'i2',
      name: 'Keyboard',
      estimatedPrice: 900,
      estimatedPriceMad: 900,
      initialPrice: 950,
      bundleId: 'bun-1',
      coolingOffHours: 24,
      coolingOffUntil: new Date(NOW_MS + 10 * 3600 * 1000).toISOString(),
    }),
    makeItem({
      id: 'i3',
      name: 'Monitor',
      status: 'purchased',
      initialPrice: 3000,
      estimatedPrice: 2600,
      estimatedPriceMad: 2600,
      actualPaidPrice: 2600,
    }),
    makeItem({
      id: 'i4',
      name: 'Impulse Watch',
      status: 'archived',
      estimatedPrice: 1800,
      estimatedPriceMad: 1800,
    }),
  ];

  const bundleEval = evaluateWishlistBundle({
    bundle,
    items,
    goals: [],
    kpis: baseKpi,
    budgets: [],
    transactions: [],
    nowMs: NOW_MS,
  });
  assert.equal(bundleEval.activeItems.length, 2);
  assert.equal(bundleEval.totalActiveMad, 3400);
  assert.equal(bundleEval.lockedItemsCount, 1);

  const summary = computeWishlistSummary({
    items,
    bundles: [bundle],
    goals: [],
    kpis: baseKpi,
    budgets: [],
    transactions: [],
    nowMs: NOW_MS,
  });
  assert.equal(summary.activeCount, 2);
  assert.equal(summary.activeTotalMad, 3400);
  assert.equal(summary.purchasedCount, 1);
  assert.equal(summary.netSavedVsPlanMad, 400);
  assert.equal(summary.archivedCount, 1);
  assert.equal(summary.avoidedImpulseSpendMad, 1800);
});
