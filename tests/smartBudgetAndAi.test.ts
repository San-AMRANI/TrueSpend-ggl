import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFinancialState } from '../src/lib/financialEngine.js';
import { computeSmartPatternBudget } from '../src/lib/smartPatternBudget.js';
import { buildAiContextSnapshot } from '../src/lib/aiContext.js';
import {
  buildExecutiveBriefingText,
  detectUserQueryDomains,
  pruneContextForUserIntent,
  resolveAiActionEntities,
} from '../src/lib/aiIntentAndActions.js';
import { buildAiFailoverPlan, MODEL_AUTO, MODEL_GEMINI_AUTO, MODEL_NVIDIA_AUTO } from '../src/lib/aiModels.js';
import { sanitizeAiActions } from '../server/services/AiActionGateway.js';

const NOW = new Date('2026-06-15T12:00:00.000Z');

const baseWallets = [
  { id: 'w-bank', name: 'CIH Main Bank', type: 'Bank' as const, isMain: true, initialBalance: '10000' },
  { id: 'w-sav', name: 'Emergency Vault', type: 'Savings' as const, isMain: false, initialBalance: '5000' },
  { id: 'w-inv', name: 'Brokerage', type: 'Investment' as const, isMain: false, initialBalance: '2000' },
  { id: 'w-cash', name: 'Cash Pocket', type: 'Cash' as const, isMain: false, initialBalance: '500' },
];

const basePayrolls = [
  { id: 'p-1', userId: 'u-1', scheduledFor: '2026-05-25', amount: '12000', status: 'confirmed' as const, createdAt: '2026-05-01T00:00:00.000Z' },
  { id: 'p-2', userId: 'u-1', scheduledFor: '2026-06-25', amount: '12000', status: 'expected' as const, createdAt: '2026-06-01T00:00:00.000Z' },
];

// ── 1. Real-Time Same-Day Daily Allowance Reactivity ──────────────────────────

test('dailyAllowance drops immediately on the same day when transferring Bank -> Savings', () => {
  const before = computeFinancialState({
    now: NOW,
    wallets: baseWallets,
    payrolls: basePayrolls,
    transactions: [],
    debts: [],
    budgets: [],
    userSettings: { emergencyBuffer: 0, salary: 12000, payday: 25 },
  });

  // Safe-to-Spend = 10000 (bank) + 500 (cash) = 10500, daysUntilPayday = 10 -> dailyAllowance = 1050
  assert.equal(before.daysUntilPayday, 10);
  assert.equal(before.safeToSpend, 10500);
  assert.equal(before.dailyAllowance, 1050);

  // Same-day Transfer of 2,500 MAD from Bank -> Savings
  const afterTransfer = computeFinancialState({
    now: NOW,
    wallets: baseWallets,
    payrolls: basePayrolls,
    transactions: [
      {
        id: 'tx-xfer',
        type: 'Transfer',
        amount: '2500',
        walletId: 'w-bank',
        destinationWalletId: 'w-sav',
        category: '🛟 Emergency & goals Fund',
        createdAt: '2026-06-15T10:00:00.000Z',
      } as any,
    ],
    debts: [],
    budgets: [],
    userSettings: { emergencyBuffer: 0, salary: 12000, payday: 25 },
  });

  assert.equal(afterTransfer.safeToSpend, 8000);
  assert.equal(afterTransfer.dailyAllowance, 800, 'dailyAllowance must react immediately on same day');
  assert.equal(afterTransfer.dailyRemaining, 800);
});

test('dailyAllowance increases immediately on same day when transferring Savings -> Bank or adding income', () => {
  const afterPull = computeFinancialState({
    now: NOW,
    wallets: baseWallets,
    payrolls: basePayrolls,
    transactions: [
      {
        id: 'tx-pull',
        type: 'Transfer',
        amount: '1500',
        walletId: 'w-sav',
        destinationWalletId: 'w-bank',
        category: '🔄 Transfer',
        createdAt: '2026-06-15T10:00:00.000Z',
      } as any,
    ],
    debts: [],
    budgets: [],
    userSettings: { emergencyBuffer: 0, salary: 12000, payday: 25 },
  });

  assert.equal(afterPull.safeToSpend, 12000);
  assert.equal(afterPull.dailyAllowance, 1200);
});

test('dailyAllowance drops immediately on same day when a Pending Payable debt is added', () => {
  const afterPayable = computeFinancialState({
    now: NOW,
    wallets: baseWallets,
    payrolls: basePayrolls,
    transactions: [],
    debts: [
      {
        id: 'd-1',
        type: 'Payable',
        status: 'Pending',
        contactName: 'Landlord',
        originalAmount: '2000',
        remainingBalance: '2000',
      } as any,
    ],
    budgets: [],
    userSettings: { emergencyBuffer: 0, salary: 12000, payday: 25 },
  });

  assert.equal(afterPayable.safeToSpend, 8500);
  assert.equal(afterPayable.dailyAllowance, 850);
});

test('normal same-day Bank expense keeps dailyAllowance steady while reducing dailyRemaining, and Savings expense does not inflate dailyAllowance', () => {
  const afterExpense = computeFinancialState({
    now: NOW,
    wallets: baseWallets,
    payrolls: basePayrolls,
    transactions: [
      {
        id: 'tx-food',
        type: 'Expense',
        amount: '300',
        walletId: 'w-bank',
        category: '🛒 Groceries',
        createdAt: '2026-06-15T11:00:00.000Z',
      } as any,
    ],
    debts: [],
    budgets: [],
    userSettings: { emergencyBuffer: 0, salary: 12000, payday: 25 },
  });

  // Safe-to-Spend dropped from 10500 to 10200, dailySpent = 300, dailyAllowance stays 1050, dailyRemaining = 750
  assert.equal(afterExpense.safeToSpend, 10200);
  assert.equal(afterExpense.dailyAllowance, 1050);
  assert.equal(afterExpense.dailySpent, 300);
  assert.equal(afterExpense.dailyRemaining, 750);

  // Now spend 500 MAD from protected Savings wallet -> safeToSpend stays 10200, dailyAllowance must NOT jump to 1100!
  const withSavingsExpense = computeFinancialState({
    now: NOW,
    wallets: baseWallets,
    payrolls: basePayrolls,
    transactions: [
      {
        id: 'tx-food',
        type: 'Expense',
        amount: '300',
        walletId: 'w-bank',
        category: '🛒 Groceries',
        createdAt: '2026-06-15T11:00:00.000Z',
      } as any,
      {
        id: 'tx-sav-exp',
        type: 'Expense',
        amount: '500',
        walletId: 'w-sav',
        category: '🩺 Health & Medical',
        createdAt: '2026-06-15T11:30:00.000Z',
      } as any,
    ],
    debts: [],
    budgets: [],
    userSettings: { emergencyBuffer: 0, salary: 12000, payday: 25 },
  });

  assert.equal(withSavingsExpense.safeToSpend, 10200);
  assert.equal(withSavingsExpense.dailyAllowance, 1050);
  assert.equal(withSavingsExpense.dailySpent, 800);
});

// ── 2. Smart Non-AI Historical Pattern Budget Engine ──────────────────────────

test('computeSmartPatternBudget dampens outliers, strips reimbursements, protects subscriptions, and balances to 100% net income', () => {
  const multiPayrolls = [
    { id: 'p1', scheduledFor: '2026-01-25', amount: '12000', status: 'Received' },
    { id: 'p2', scheduledFor: '2026-02-25', amount: '12000', status: 'Received' },
    { id: 'p3', scheduledFor: '2026-03-25', amount: '12000', status: 'Received' },
    { id: 'p4', scheduledFor: '2026-04-25', amount: '12000', status: 'Received' },
    { id: 'p5', scheduledFor: '2026-05-25', amount: '12000', status: 'Received' },
    { id: 'p6', scheduledFor: '2026-06-25', amount: '12000', status: 'Expected' },
  ];

  const txs: any[] = [
    // Period 1 (Feb): Rent 3500, Groceries 1800, Dining 600 (+400 reimbursable -> 600 net)
    { id: 't1', type: 'Income', amount: '12000', category: 'Salary', createdAt: '2026-01-26T10:00:00Z', walletId: 'w-bank' },
    { id: 't2', type: 'Expense', amount: '3500', category: '🏢 Housing & Utilities', createdAt: '2026-02-01T10:00:00Z', walletId: 'w-bank' },
    { id: 't3', type: 'Expense', amount: '1800', category: '🛒 Groceries', createdAt: '2026-02-05T10:00:00Z', walletId: 'w-bank' },
    { id: 't4', type: 'Expense', amount: '1000', reimbursableAmount: '400', category: '🍔 Dining & Takeaway', createdAt: '2026-02-10T10:00:00Z', walletId: 'w-bank' },
    // Period 2 (Mar): Rent 3500, Groceries 1900, Dining 700
    { id: 't5', type: 'Income', amount: '12000', category: 'Salary', createdAt: '2026-02-26T10:00:00Z', walletId: 'w-bank' },
    { id: 't6', type: 'Expense', amount: '3500', category: '🏢 Housing & Utilities', createdAt: '2026-03-01T10:00:00Z', walletId: 'w-bank' },
    { id: 't7', type: 'Expense', amount: '1900', category: '🛒 Groceries', createdAt: '2026-03-05T10:00:00Z', walletId: 'w-bank' },
    { id: 't8', type: 'Expense', amount: '700', category: '🍔 Dining & Takeaway', createdAt: '2026-03-10T10:00:00Z', walletId: 'w-bank' },
    // Period 3 (Apr): Rent 3500, Groceries 1850, Dining 4500 (EXTREME OUTLIER SPIKE!)
    { id: 't9', type: 'Income', amount: '12000', category: 'Salary', createdAt: '2026-03-26T10:00:00Z', walletId: 'w-bank' },
    { id: 't10', type: 'Expense', amount: '3500', category: '🏢 Housing & Utilities', createdAt: '2026-04-01T10:00:00Z', walletId: 'w-bank' },
    { id: 't11', type: 'Expense', amount: '1850', category: '🛒 Groceries', createdAt: '2026-04-05T10:00:00Z', walletId: 'w-bank' },
    { id: 't12', type: 'Expense', amount: '4500', category: '🍔 Dining & Takeaway', createdAt: '2026-04-10T10:00:00Z', walletId: 'w-bank' },
    // Period 4 (May): Rent 3500, Groceries 1950, Dining 750
    { id: 't13', type: 'Income', amount: '12000', category: 'Salary', createdAt: '2026-04-26T10:00:00Z', walletId: 'w-bank' },
    { id: 't14', type: 'Expense', amount: '3500', category: '🏢 Housing & Utilities', createdAt: '2026-05-01T10:00:00Z', walletId: 'w-bank' },
    { id: 't15', type: 'Expense', amount: '1950', category: '🛒 Groceries', createdAt: '2026-05-05T10:00:00Z', walletId: 'w-bank' },
    { id: 't16', type: 'Expense', amount: '750', category: '🍔 Dining & Takeaway', createdAt: '2026-05-10T10:00:00Z', walletId: 'w-bank' },
  ];

  const subs = [
    { name: 'IAM Fiber', amount: '350', billingCycle: 'monthly', category: '📱 Telecom & Subscriptions', status: 'active' },
    { name: 'Electricity', amount: '400', billingCycle: 'monthly', billingType: 'variable', minExpectedAmount: '300', maxExpectedAmount: '600', category: '🏢 Housing & Utilities', status: 'active' },
  ];

  const balanced = computeSmartPatternBudget({
    transactions: txs,
    payrolls: multiPayrolls,
    targetYear: 2026,
    targetMonth: 7,
    subscriptions: subs,
    wallets: baseWallets,
    mode: 'balanced',
    now: NOW,
  });

  assert.equal(balanced.targetIncomeMad, 12000);
  assert.ok(balanced.totalReimbursementsStrippedMad >= 400, 'reimbursements must be stripped');
  assert.ok(balanced.totalOutliersDampened >= 1, 'extreme 4500 MAD dining spike must be dampened');

  const diningBal = balanced.allocations.find((a) => a.category === '🍔 Dining & Takeaway');
  assert.ok(diningBal && diningBal.amount < 1800, `Dining should be dampened far below outlier (got ${diningBal?.amount})`);

  const telecomBal = balanced.allocations.find((a) => a.category === '📱 Telecom & Subscriptions');
  assert.ok(telecomBal && telecomBal.amount >= 350, 'Subscription floor must be protected');

  const totalAllocated = balanced.allocations.reduce((s, a) => s + a.amount, 0);
  assert.equal(totalAllocated, 12000, 'Total allocations must reconcile to exactly 100% of net income');

  // Compare Saver vs Comfortable modes
  const saver = computeSmartPatternBudget({
    transactions: txs,
    payrolls: multiPayrolls,
    targetYear: 2026,
    targetMonth: 7,
    subscriptions: subs,
    wallets: baseWallets,
    mode: 'saver',
    minSavingsPct: 35,
    now: NOW,
  });

  const comfortable = computeSmartPatternBudget({
    transactions: txs,
    payrolls: multiPayrolls,
    targetYear: 2026,
    targetMonth: 7,
    subscriptions: subs,
    wallets: baseWallets,
    mode: 'comfortable',
    now: NOW,
  });

  assert.ok(
    saver.pillarSummary.retainedInBankMad > comfortable.pillarSummary.retainedInBankMad,
    'Lean Saver mode must retain more in bank than Cushioned mode',
  );
  assert.ok(
    saver.pillarSummary.retainedInBankPct >= 34.9,
    `Min savings floor 35% must be protected (got ${saver.pillarSummary.retainedInBankPct}%)`,
  );
});

// ── 3. Auto-Budget AI Provider-Scoped Failover ───────────────────────────────

test('buildAiFailoverPlan isolates NVIDIA and Gemini pools cleanly for Auto-Budgeting', () => {
  const nvidiaPlan = buildAiFailoverPlan({
    preferredModel: MODEL_NVIDIA_AUTO,
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: ['nvidia/nemotron-3-ultra-550b-a55b', 'z-ai/glm-5.3-flash'],
    nvidiaVisionIds: [],
    geminiIds: ['gemini-4-hydrogen', 'gemini-3-flash-preview'],
    isModelUnavailable: () => false,
  });
  assert.equal(nvidiaPlan.scope, 'nvidia');
  assert.ok(nvidiaPlan.modelsToTry.every((m) => m.includes('/')), 'NVIDIA auto must stay inside NVIDIA pool');

  const geminiPlan = buildAiFailoverPlan({
    preferredModel: MODEL_GEMINI_AUTO,
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: ['nvidia/nemotron-3-ultra-550b-a55b'],
    nvidiaVisionIds: [],
    geminiIds: ['gemini-4-hydrogen', 'gemini-3-flash-preview'],
    isModelUnavailable: () => false,
  });
  assert.equal(geminiPlan.scope, 'gemini');
  assert.ok(geminiPlan.modelsToTry.every((m) => m.startsWith('gemini')), 'Gemini auto must stay inside Gemini pool');

  const autoPlan = buildAiFailoverPlan({
    preferredModel: MODEL_AUTO,
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: ['nvidia/nemotron-3-ultra-550b-a55b'],
    nvidiaVisionIds: [],
    geminiIds: ['gemini-4-hydrogen'],
    isModelUnavailable: () => false,
  });
  assert.equal(autoPlan.scope, 'all');
  assert.deepEqual(autoPlan.modelsToTry, ['nvidia/nemotron-3-ultra-550b-a55b', 'gemini-4-hydrogen']);
});

// ── 4. Enhanced AI Context, Grounding & Deterministic Entity Resolution ──────

test('buildAiContextSnapshot resolves projected period with preferredPaydayDay and includes smartPatternBudgetPreview', () => {
  // Only 1 past received payroll (next month not yet scheduled!)
  const singlePastPayroll = [
    { id: 'p-only', scheduledFor: new Date(Date.now() - 8 * 86_400_000).toISOString().slice(0, 10), amount: '12000', status: 'Received' },
  ];

  const snap = buildAiContextSnapshot({
    kpis: {
      safeToSpend: 9000,
      totalLiquidity: 14000,
      bankBalance: 9000,
      cashOnHand: 0,
      emergencyBuffer: 5000,
      investmentReserve: 0,
      pendingPayables: 0,
      monthlyIncome: 12000,
      monthlyExpenses: 3000,
      adjustedTrueSpend: 3000,
      dailyAllowance: 450,
      dailySpent: 100,
      dailyRemaining: 350,
      avgDailySpend: 300,
      daysUntilPayday: 20,
      runwayDays: 30,
      accounts: [{ id: 'w-bank', name: 'CIH Main Bank', type: 'Bank', balance: 9000, isMain: true }],
    } as any,
    transactions: [],
    debts: [],
    budgets: [],
    payrolls: singlePastPayroll as any,
    userSettings: { payday: 25, salary: 12000 },
  });

  assert.ok(snap.dayOfWeek && snap.dayOfWeek.length > 3);
  assert.ok((snap.financialPeriod as any).label, 'Projected period must be resolved when preferredPaydayDay is set');
  assert.equal((snap.financialPeriod as any).isProjected, true);
  assert.ok(snap.smartPatternBudgetPreview, 'Smart pattern budget preview must be attached');

  const briefing = buildExecutiveBriefingText(snap);
  assert.ok(briefing.includes('WALLETS DIRECTORY'));
  assert.ok(briefing.includes('id="w-bank"'));
  assert.ok(briefing.includes('Safe-to-Spend=9000'));
});

test('pruneContextForUserIntent trims stock catalog on everyday expense questions but preserves it on investment queries', () => {
  const sampleCtx = {
    wallets: [{ id: 'w1', name: 'CIH Bank' }],
    stockPortfolio: {
      curatedStockCatalogSample: Array.from({ length: 20 }, (_, i) => ({ ticker: `T${i}` })),
      recentTrades: Array.from({ length: 20 }, (_, i) => ({ id: `tr-${i}` })),
    },
    allRecentTransactions: Array.from({ length: 50 }, (_, i) => ({ id: `tx-${i}` })),
  };

  assert.deepEqual(detectUserQueryDomains('Log 45 MAD coffee at Starbucks'), ['transactions']);
  const prunedEveryday = pruneContextForUserIntent(sampleCtx, 'Log 45 MAD coffee at Starbucks') as any;
  assert.equal(prunedEveryday.stockPortfolio.curatedStockCatalogSample.length, 0);
  assert.equal(prunedEveryday.stockPortfolio.recentTrades.length, 5);

  const keptInv = pruneContextForUserIntent(sampleCtx, 'Analyze my NVDA stock portfolio and Binance trades') as any;
  assert.equal(keptInv.stockPortfolio.curatedStockCatalogSample.length, 20);
});

test('resolveAiActionEntities fixes wallet names, omitted payrollId, "last" transaction, fuzzy names, and categories', () => {
  const ctx = {
    financialPeriod: { currentYear: 2026, currentMonth: 6, nextMonthYear: 2026, nextMonth: 7 },
    wallets: [
      { id: '11111111-1111-1111-1111-111111111111', name: 'CIH Main Bank', type: 'Bank', isMain: true },
      { id: '22222222-2222-2222-2222-222222222222', name: 'Cash Pocket', type: 'Cash', isMain: false },
    ],
    payrolls: [
      { id: '33333333-3333-3333-3333-333333333333', scheduledFor: '2026-06-25', amount: 12000, status: 'Expected' },
    ],
    currentPeriodTransactions: [
      { id: '44444444-4444-4444-4444-444444444444', date: '2026-06-15', amount: 45, type: 'Expense', category: '☕ Coffee & Quick Food', note: 'Starbucks latte' },
    ],
    subscriptions: [
      { id: '55555555-5555-5555-5555-555555555555', name: 'Spotify Premium', amount: 45 },
    ],
    debts: [
      { id: '66666666-6666-6666-6666-666666666666', contactName: 'Youssef Benali', type: 'Payable', status: 'Pending', remainingBalance: 300 },
    ],
  };

  const resolved = resolveAiActionEntities(
    [
      {
        type: 'create_transaction',
        summary: 'Log groceries from Cash',
        parameters: { type: 'Expense', amount: 220, walletId: 'Cash', category: 'Groceries' },
      },
      {
        type: 'update_transaction',
        summary: 'Edit my last coffee transaction to 55 MAD',
        parameters: { transactionId: 'last', amount: 55 },
      },
      {
        type: 'confirm_payroll',
        summary: 'Confirm salary deposit',
        parameters: { confirmedAmount: 12000 },
      },
      {
        type: 'delete_subscription',
        summary: 'Cancel Spotify',
        parameters: { name: 'Spotify' },
      },
      {
        type: 'settle_debt',
        summary: 'Pay Youssef',
        parameters: { contactName: 'Youssef', amount: 300 },
      },
      {
        type: 'apply_smart_pattern_budget',
        summary: 'Apply smart pattern budget for next month',
        parameters: { mode: 'saver', minSavingsPct: 25 },
      },
    ],
    ctx,
  );

  const resolvedParams = resolved.map((r) => r.parameters as Record<string, any>);
  assert.equal(resolvedParams[0].walletId, '22222222-2222-2222-2222-222222222222');
  assert.equal(resolvedParams[0].category, '🛒 Groceries');
  assert.equal(resolvedParams[1].transactionId, '44444444-4444-4444-4444-444444444444');
  assert.equal(resolvedParams[2].payrollId, '33333333-3333-3333-3333-333333333333');
  assert.equal(resolvedParams[3].subscriptionId, '55555555-5555-5555-5555-555555555555');
  assert.equal(resolvedParams[4].debtId, '66666666-6666-6666-6666-666666666666');
  assert.equal(resolvedParams[5].year, 2026);
  assert.equal(resolvedParams[5].month, 7);

  // Confirm sanitizeAiActions permits all 8 new action types
  const sanitized = sanitizeAiActions([
    { type: 'update_transaction', parameters: {}, summary: 'u' },
    { type: 'delete_transaction', parameters: {}, summary: 'd' },
    { type: 'update_payroll', parameters: {}, summary: 'up' },
    { type: 'delete_payroll', parameters: {}, summary: 'dp' },
    { type: 'update_wallet', parameters: {}, summary: 'uw' },
    { type: 'delete_subscription', parameters: {}, summary: 'ds' },
    { type: 'delete_debt', parameters: {}, summary: 'dd' },
    { type: 'apply_smart_pattern_budget', parameters: {}, summary: 'sp' },
  ]);
  assert.equal(sanitized.length, 8);
});
