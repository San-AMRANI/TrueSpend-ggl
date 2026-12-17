import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeCandlestickDomain,
  detectCandlePattern,
  enrichPointsWithCandles,
  formatCandlePatternLabel,
  mapOhlcPriceToDisplay,
} from '../src/lib/candlestickEngine';
import { parseNaturalQuickLog } from '../src/lib/quickLogParser';
import { computeDailyDisciplineStreak } from '../src/components/dashboard/overview/overviewHelpers';
import {
  expandExpenseCategoryAllocations,
  parseCategorySplitsJson,
  primaryCategoryForSplits,
  validateCategorySplits,
} from '../src/lib/categorySplits';
import {
  computeMerchantIntelligence,
  normalizeMerchantName,
} from '../src/lib/merchantIntelligence';
import { findBankCapturePairing } from '../src/lib/bankCapturePairing';
import { generateProactiveSpexRoutines } from '../src/lib/spexRoutines';
import type { CategoryBudget, FinancialContext, Goal, KPI, Payroll, Transaction } from '../src/types';

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id || 'tx-1',
    userId: 'user-1',
    walletId: overrides.walletId || 'w-bank',
    type: overrides.type || 'Expense',
    amount: overrides.amount || '100',
    category: overrides.category || '☕ Coffee & Quick Food',
    notes: overrides.notes ?? '',
    createdAt: overrides.createdAt || new Date().toISOString(),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Candlestick Engine
// ---------------------------------------------------------------------------
test('candlestickEngine maps OHLC prices, detects classical patterns, and computes wick-aware domains', () => {
  // Price & percentage mapping
  assert.equal(mapOhlcPriceToDisplay(110, 'price', 100), 110);
  assert.equal(mapOhlcPriceToDisplay(110, 'pct_from_cost', 100), 10);
  assert.equal(mapOhlcPriceToDisplay(95, 'pct_change', 100), -5);

  // Pattern detection: Doji
  assert.equal(
    detectCandlePattern({ open: 100, high: 105, low: 95, close: 100.2 }),
    'doji'
  );
  assert.equal(formatCandlePatternLabel('doji'), 'Doji');

  // Pattern detection: Hammer
  assert.equal(
    detectCandlePattern({ open: 100, high: 100.5, low: 92, close: 100.8 }),
    'hammer'
  );

  // Pattern detection: Shooting Star
  assert.equal(
    detectCandlePattern({ open: 100, high: 109, low: 99.6, close: 99.2 }),
    'shooting_star'
  );

  // Pattern detection: Bullish Engulfing
  assert.equal(
    detectCandlePattern(
      { open: 97, high: 106, low: 96.5, close: 105 },
      { open: 102, high: 103, low: 97.5, close: 98 }
    ),
    'bullish_engulfing'
  );

  // Enrich points & wick-aware domain
  const enriched = enrichPointsWithCandles(
    [
      { date: '2026-01-01', open: 100, high: 104, low: 98, close: 102 },
      { date: '2026-01-02', open: 102, high: 112, low: 101, close: 110 },
    ],
    { mode: 'pct_from_cost', avgCostRef: 100 }
  );
  assert.equal(enriched.length, 2);
  assert.equal(enriched[1].isBullish, true);
  assert.deepEqual(enriched[1].candleRange, [1, 12]);

  const [minY, maxY] = computeCandlestickDomain(enriched, [0]);
  assert.ok(minY < -2, 'Domain min should pad below lowest wick');
  assert.ok(maxY > 12, 'Domain max should pad above highest wick');
});

// ---------------------------------------------------------------------------
// 2. Natural-Language Quick Log Parser
// ---------------------------------------------------------------------------
test('parseNaturalQuickLog parses expense, currency, wallet, #context, and Safe-to-Spend impact', () => {
  const wallets = [
    { id: 'w-bank', name: 'CIH Bank', type: 'Bank' },
    { id: 'w-cash', name: 'Pocket Cash', type: 'Cash' },
  ];
  const contexts: FinancialContext[] = [
    {
      id: 'ctx-work',
      userId: 'user-1',
      name: 'Work',
      type: 'Project',
      startDate: null,
      endDate: null,
      budget: null,
      status: 'Active',
      notes: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  // Expense with currency, wallet, context, and Safe-to-Spend preview
  const res = parseNaturalQuickLog('45 MAD coffee cash #work', {
    wallets,
    contexts,
    kpis: { safeToSpend: 2000, dailyRemaining: 180 },
  });
  assert.ok(res);
  assert.equal(res.type, 'Expense');
  assert.equal(res.amount, 45);
  assert.equal(res.currency, 'MAD');
  assert.equal(res.category, '☕ Coffee & Quick Food');
  assert.equal(res.walletId, 'w-cash');
  assert.equal(res.contextId, 'ctx-work');
  assert.equal(res.safeToSpendAfter, 1955);
  assert.equal(res.dailyRemainingAfter, 135);

  // Income with + sign and EUR conversion
  const inc = parseNaturalQuickLog('+100 EUR freelance bank', {
    wallets,
    contexts,
    kpis: { safeToSpend: 2000, dailyRemaining: 180 },
  });
  assert.ok(inc);
  assert.equal(inc.type, 'Income');
  assert.equal(inc.currency, 'EUR');
  assert.equal(inc.amountMad, 1085);
  assert.equal(inc.walletId, 'w-bank');
  assert.equal(inc.safeToSpendAfter, 3085);

  // Rejects pure math expressions so inline calculator keeps priority
  assert.equal(parseNaturalQuickLog('120 + 45'), null);
  assert.equal(parseNaturalQuickLog('=45*3'), null);
  assert.equal(parseNaturalQuickLog('45'), null);
});

// ---------------------------------------------------------------------------
// 3. Cold-Start Discipline Streak Fix
// ---------------------------------------------------------------------------
test('computeDailyDisciplineStreak returns 0 streak on cold-start accounts and accurate streaks when active', () => {
  const now = Date.UTC(2026, 4, 15, 12, 0, 0);

  // Zero-expense account must NOT claim a fake 30-day streak
  const emptyStats = computeDailyDisciplineStreak([], 200, now);
  assert.equal(emptyStats.streakDays, 0);
  assert.equal(emptyStats.daysUnderIn30d, 0);
  assert.equal(emptyStats.activeExpenseDays, 0);
  assert.equal(emptyStats.hasMinimumActivity, false);

  // Active account with expenses under daily cap today & yesterday, over cap 3 days ago
  const txs: Transaction[] = [
    makeTx({ id: 't1', amount: '80', createdAt: new Date(now).toISOString() }),
    makeTx({ id: 't2', amount: '120', createdAt: new Date(now - 1 * 86_400_000).toISOString() }),
    makeTx({ id: 't3', amount: '350', createdAt: new Date(now - 3 * 86_400_000).toISOString() }),
  ];
  const activeStats = computeDailyDisciplineStreak(txs, 200, now);
  assert.equal(activeStats.hasMinimumActivity, true);
  assert.equal(activeStats.activeExpenseDays, 3);
  assert.equal(activeStats.streakDays, 3); // days 0, 1, 2 under cap; day 3 broke streak
  assert.equal(activeStats.daysUnderIn30d, 29);
});

// ---------------------------------------------------------------------------
// 4. Multi-Category Split Transactions
// ---------------------------------------------------------------------------
test('categorySplits validates sums, selects primary category, and preserves exact net-expense parity', () => {
  const valid = validateCategorySplits(
    [
      { category: '🛒 Groceries', amount: 220 },
      { category: '🏠 Household & Family', amount: 80 },
    ],
    300
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.remaining, 0);
  assert.equal(primaryCategoryForSplits(valid.normalized), '🛒 Groceries');

  // Unbalanced split rejected
  const unbalanced = validateCategorySplits(
    [
      { category: '🛒 Groceries', amount: 200 },
      { category: '🏠 Household & Family', amount: 50 },
    ],
    300
  );
  assert.equal(unbalanced.valid, false);
  assert.match(unbalanced.error || '', /short by 50\.00/i);

  // Proportional scaling with reimbursement keeps exact net parity (300 gross -> 150 net)
  const serialized = JSON.stringify(valid.normalized);
  assert.equal(parseCategorySplitsJson(serialized).length, 2);

  const allocs = expandExpenseCategoryAllocations(
    { category: '🛒 Groceries', categorySplitsJson: serialized },
    150
  );
  assert.equal(allocs.length, 2);
  assert.equal(allocs[0].amount, 110);
  assert.equal(allocs[1].amount, 40);
  assert.equal(
    allocs.reduce((s, a) => s + a.amount, 0),
    150
  );
});

// ---------------------------------------------------------------------------
// 5. Merchant Normalization & Drift Alerts
// ---------------------------------------------------------------------------
test('merchantIntelligence merges noisy aliases and detects 30d spending drift spikes', () => {
  assert.equal(normalizeMerchantName('PAIEMENT TPE STARBUCKS MAARIF 00412'), 'Starbucks');
  assert.equal(normalizeMerchantName('SB CASA'), 'Starbucks');
  assert.equal(normalizeMerchantName('Carrefour Market Casablanca'), 'Carrefour');

  const now = Date.UTC(2026, 4, 15, 12, 0, 0);
  const day = 86_400_000;
  const txs: Transaction[] = [
    // Prior 3 months baseline at Starbucks: 100 MAD/month across 3 distinct calendar months (Feb, Mar, Apr)
    makeTx({ id: 'p1', amount: '100', notes: 'STARBUCKS MAARIF', createdAt: new Date(Date.UTC(2026, 3, 10, 12)).toISOString() }),
    makeTx({ id: 'p2', amount: '100', notes: 'SB CASA', createdAt: new Date(Date.UTC(2026, 2, 10, 12)).toISOString() }),
    makeTx({ id: 'p3', amount: '100', notes: 'Starbucks', createdAt: new Date(Date.UTC(2026, 1, 10, 12)).toISOString() }),
    // Current 30 days: 260 MAD (+160% drift, +160 MAD delta)
    makeTx({ id: 'c1', amount: '140', notes: 'PAIEMENT TPE STARBUCKS', createdAt: new Date(now - 5 * day).toISOString() }),
    makeTx({ id: 'c2', amount: '120', notes: 'SB CASA', createdAt: new Date(now - 12 * day).toISOString() }),
  ];

  const report = computeMerchantIntelligence(txs, now);
  assert.equal(report.merchants.length, 1);
  assert.equal(report.merchants[0].merchant, 'Starbucks');
  assert.ok(report.mergedAliasCount >= 3);
  assert.equal(report.driftAlerts.length, 1);
  assert.equal(report.driftAlerts[0].merchant, 'Starbucks');
  assert.equal(report.driftAlerts[0].driftPct, 160);
  assert.equal(report.driftAlerts[0].severity, 'high');
});

// ---------------------------------------------------------------------------
// 6. Bank-Capture Refund, Internal Transfer & Duplicate Pairing
// ---------------------------------------------------------------------------
test('findBankCapturePairing detects refunds, internal transfers, and duplicates', () => {
  const now = Date.UTC(2026, 4, 15, 12, 0, 0);
  const hour = 3_600_000;

  const recent: Transaction[] = [
    makeTx({
      id: 'exp-zara',
      type: 'Expense',
      amount: '499',
      notes: 'ZARA CASABLANCA',
      walletId: 'w-bank',
      createdAt: new Date(now - 10 * hour).toISOString(),
    }),
    makeTx({
      id: 'exp-atm',
      type: 'Expense',
      amount: '600',
      notes: 'Retrait GAB CIH',
      walletId: 'w-bank',
      createdAt: new Date(now - 3 * hour).toISOString(),
    }),
    makeTx({
      id: 'exp-glovo',
      type: 'Expense',
      amount: '125',
      notes: 'Glovo Order',
      walletId: 'w-bank',
      createdAt: new Date(now - 1 * hour).toISOString(),
    }),
  ];

  // Refund match
  const refund = findBankCapturePairing(
    { amount: 499, type: 'Income', merchant: 'Zara', notes: 'Remboursement Zara', timestampMs: now, walletId: 'w-bank' },
    recent
  );
  assert.equal(refund?.kind, 'likely_refund');
  assert.equal(refund?.matchedTransactionId, 'exp-zara');

  // Internal transfer match (opposite wallet + ATM hint)
  const transfer = findBankCapturePairing(
    { amount: 600, type: 'Income', notes: 'Cash withdrawal deposit', timestampMs: now, walletId: 'w-cash' },
    recent
  );
  assert.equal(transfer?.kind, 'likely_internal_transfer');
  assert.equal(transfer?.matchedTransactionId, 'exp-atm');

  // Duplicate match
  const duplicate = findBankCapturePairing(
    { amount: 125, type: 'Expense', merchant: 'Glovo', notes: 'Glovo delivery', timestampMs: now, walletId: 'w-bank' },
    recent
  );
  assert.equal(duplicate?.kind, 'likely_duplicate');
  assert.equal(duplicate?.matchedTransactionId, 'exp-glovo');
});

// ---------------------------------------------------------------------------
// 7. Proactive Spex AI Copilot Routines
// ---------------------------------------------------------------------------
test('generateProactiveSpexRoutines surfaces payday allocation, sweep, and pace alerts', () => {
  const now = Date.UTC(2026, 4, 24, 12, 0, 0);
  const day = 86_400_000;

  const kpis = {
    totalLiquidity: 18000,
    bankBalance: 15000,
    cashOnHand: 3000,
    walletBalances: { Bank: 15000, Cash: 3000 },
    monthlyIncome: 12000,
    monthlyExpenses: 4200,
    safeToSpend: 4500,
    emergencyBuffer: 2000,
    daysUntilPayday: 4,
    avgDailySpend: 180,
    dailyAllowance: 250,
    dailySpent: 40,
    dailyRemaining: 210,
    dailyUsagePercent: 16,
    dailyStatus: 'on_track',
    runwayDays: 60,
    healthScore: 82,
    pendingReceivables: 0,
    pendingPayables: 0,
    accounts: [],
  } as unknown as KPI;

  const payrolls: Payroll[] = [
    {
      id: 'pay-1',
      userId: 'user-1',
      scheduledFor: new Date(now - 2 * day).toISOString(),
      amount: '12000',
      status: 'confirmed',
      confirmedAmount: '12000',
      confirmedAt: new Date(now - 2 * day).toISOString(),
      createdAt: new Date(now - 2 * day).toISOString(),
    },
    {
      id: 'pay-2',
      userId: 'user-1',
      scheduledFor: new Date(now + 28 * day).toISOString(),
      amount: '12000',
      status: 'expected',
      createdAt: new Date(now - 2 * day).toISOString(),
    },
  ];

  const goals: Goal[] = [
    {
      id: 'goal-1',
      userId: 'user-1',
      name: 'MacBook Studio Fund',
      targetAmount: '20000',
      currentAmount: '6000',
      createdAt: new Date(now - 30 * day).toISOString(),
    } as Goal,
  ];

  const budgets: CategoryBudget[] = [
    {
      id: 'b-1',
      userId: 'user-1',
      category: '🍔 Dining & Takeaway',
      amount: '1000',
      month: 5,
      year: 2026,
    } as CategoryBudget,
  ];

  const txs: Transaction[] = [
    makeTx({
      id: 'tx-hot',
      category: '🍔 Dining & Takeaway',
      amount: '920',
      notes: 'Glovo dinner',
      createdAt: new Date(now - 1 * day).toISOString(),
    }),
  ];

  const routines = generateProactiveSpexRoutines({
    kpis,
    transactions: txs,
    budgets,
    goals,
    subscriptions: [],
    payrolls,
    nowMs: now,
  });

  assert.ok(routines.length >= 2, 'Expected at least 2 proactive routines');
  const kinds = new Set(routines.map((r) => r.kind));
  assert.ok(kinds.has('post_payday_allocation'));
  assert.ok(kinds.has('pre_payday_sweep'));
  assert.ok(routines.every((r) => r.actionPrompt.length > 20));
});
