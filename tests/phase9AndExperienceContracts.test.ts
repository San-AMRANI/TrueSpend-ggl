import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildFinancialActionCenter,
  filterActiveActionItems,
  type ActionSnoozeMap,
} from '../src/features/intelligence/domain/actionCenterEngine.js';
import { buildSpexMessageEvidence } from '../src/features/intelligence/domain/spexEvidence.js';
import {
  evaluateSafeRuleReplay,
  extractLearnedFinancialPatterns,
  mergePatternOverrides,
  previewRuleDryRun,
} from '../src/features/intelligence/domain/financialMemoryAndRules.js';
import {
  computeAdaptiveBudgetRecommendations,
  computeForecastAccuracyHistory,
} from '../src/features/intelligence/domain/adaptiveBudgetAndCalibration.js';
import { computeWalletForecast } from '../src/features/forecasting/domain/walletForecastEngine.js';
import { buildFullLedgerArchiveForSpex } from '../src/features/intelligence/domain/fullLedgerContextBuilder.js';
import {
  DEFAULT_COMMAND_CENTER_CARD_ORDER,
  DEFAULT_OVERVIEW_SECTION_ORDER,
  createDefaultOverviewLayout,
  isOverviewLayoutCustomized,
  moveOverviewSectionByStep,
  normalizeOverviewLayout,
  reorderCommandCenterCards,
  reorderOverviewSections,
  toggleOverviewSectionVisibility,
} from '../src/features/dashboard/domain/overviewLayout.js';
import { pruneContextForUserIntent } from '../src/lib/aiIntentAndActions.js';
import {
  isValidSpexConversationId,
  mergeSyncedMessages,
  reconcileSelectiveCloudSync,
  sanitizeConversationForCloudUpload,
  type SpexSyncConversation,
} from '../src/features/intelligence/domain/spexSyncEngine.js';

test('Phase 9.4 Action Center: prioritizes wallet shortfalls above low-priority items and respects snooze/dismiss', () => {
  const nowMs = Date.UTC(2026, 4, 15, 12, 0, 0);
  const walletForecast = computeWalletForecast({
    asOfDate: '2026-05-15',
    horizonDays: 30,
    scenario: 'expected',
    wallets: [
      { id: 'w-bank', name: 'CIH Bank', type: 'Bank', balance: 500, isMain: true },
    ],
    events: [
      {
        id: 'sub-rent',
        eventType: 'subscription',
        sourceType: 'subscription',
        sourceId: 'sub-rent',
        date: '2026-05-20',
        title: 'Rent',
        amountMad: 3000,
        direction: 'outflow',
        layer: 'scheduled',
        sourceWalletId: 'w-bank',
        confirmed: true,
      },
      {
        id: 'sub-unassigned',
        eventType: 'subscription',
        sourceType: 'subscription',
        sourceId: 'sub-unassigned',
        date: '2026-05-22',
        title: 'Fiber Internet',
        amountMad: 250,
        direction: 'outflow',
        layer: 'scheduled',
        sourceWalletId: null,
        confirmed: true,
      },
    ],
  });

  const actions = buildFinancialActionCenter({
    nowMs,
    currentYear: 2026,
    currentMonth: 5,
    cycleStartMs: Date.UTC(2026, 4, 1),
    cycleEndMs: Date.UTC(2026, 4, 31),
    wallets: [{ id: 'w-bank', name: 'CIH Bank', type: 'Bank', balance: 500 }],
    transactions: [
      { id: 't1', amount: 120, type: 'Expense', category: 'Uncategorized', createdAt: '2026-05-10T10:00:00Z' },
      { id: 't2', amount: 80, type: 'Expense', category: '', createdAt: '2026-05-11T10:00:00Z' },
    ],
    payrolls: [
      { id: 'p1', title: 'May Salary', scheduledFor: '2026-05-14', amount: 12000, status: 'expected' },
    ],
    debts: [],
    budgets: [],
    walletForecast,
    pendingReviewCount: 3,
  });

  assert.ok(actions.length >= 4, 'Expected multiple synthesized action items');
  assert.equal(actions[0].category, 'wallet_shortfall', 'Wallet shortfall must rank #1');
  assert.equal(actions[0].severity, 'critical');
  assert.ok(actions[0].whyShown.length > 0 && actions[0].consequenceIfIgnored.length > 0);

  const snoozeMap: ActionSnoozeMap = {
    [actions[0].id]: {
      state: 'snoozed',
      untilIso: new Date(nowMs + 12 * 3600 * 1000).toISOString(),
      updatedAt: new Date(nowMs).toISOString(),
    },
    [actions[1].id]: {
      state: 'dismissed',
      untilIso: null,
      updatedAt: new Date(nowMs).toISOString(),
    },
  };
  const filtered = filterActiveActionItems(actions, snoozeMap, nowMs);
  assert.equal(filtered.snoozedCount, 1);
  assert.equal(filtered.dismissedCount, 1);
  assert.equal(filtered.active.length, actions.length - 2);
});

test('Phase 9.1 SPEX Evidence: classifies factual, calculation, and suggestion statements with workspace links', () => {
  const evidence = buildSpexMessageEvidence(
    'Your current Safe-to-Spend is 4,200 MAD across 3 wallets. Your dining budget forecast pace is 92%. I recommend trimming 300 MAD from dining this cycle.',
    {
      transactionCount: 48,
      walletCount: 3,
      budgetCount: 8,
      safeToSpendMad: 4200,
    }
  );

  assert.ok(evidence.statementKinds.includes('factual'));
  assert.ok(evidence.statementKinds.includes('calculation'));
  assert.ok(evidence.statementKinds.includes('suggestion'));
  assert.ok(evidence.sourceLinks.some((l) => l.targetTab === 'overview'));
  assert.ok(evidence.sourceLinks.some((l) => l.targetTab === 'accounts'));
  assert.ok(evidence.sourceLinks.some((l) => l.targetTab === 'budgets'));
  assert.ok(evidence.freshnessLabel.includes('Grounded in live ledger snapshot'));
});

test('Phase 9.3 Financial Memory: extracts deterministic patterns and applies non-destructive user overrides', () => {
  const patterns = extractLearnedFinancialPatterns({
    payrolls: [
      { id: 'p1', scheduledFor: '2026-01-28', amount: 12000, confirmedAmount: 12000, status: 'confirmed' },
      { id: 'p2', scheduledFor: '2026-02-28', amount: 12000, confirmedAmount: 12500, status: 'confirmed' },
      { id: 'p3', scheduledFor: '2026-03-28', amount: 12000, confirmedAmount: 12200, status: 'confirmed' },
    ],
    subscriptions: [
      { id: 's1', name: 'Fiber', amount: 250, billingCycle: 'monthly', status: 'active' },
      { id: 's2', name: 'Gym', amount: 300, billingCycle: 'monthly', status: 'active' },
    ],
    transactions: [
      { id: 't1', amount: 150, type: 'Expense', category: 'Food & Dining', notes: 'Marjane Market', createdAt: '2026-01-10T10:00:00Z' },
      { id: 't2', amount: 160, type: 'Expense', category: 'Food & Dining', notes: 'Marjane Market', createdAt: '2026-02-10T10:00:00Z' },
      { id: 't3', amount: 155, type: 'Expense', category: 'Food & Dining', notes: 'Marjane Market', createdAt: '2026-03-10T10:00:00Z' },
    ],
  });

  const payrollPattern = patterns.find((p) => p.category === 'payroll_cadence');
  assert.ok(payrollPattern, 'Expected inferred payroll range pattern');
  assert.equal(payrollPattern.status, 'inferred');
  assert.ok(payrollPattern.valueLabel.includes('Day 28'));

  const merged = mergePatternOverrides(patterns, {
    [payrollPattern.id]: {
      status: 'confirmed',
      customValueLabel: '12,200 MAD · Day 28 (Confirmed)',
      updatedAt: '2026-04-01T00:00:00Z',
    },
  });
  const updatedPayroll = merged.find((p) => p.id === payrollPattern.id)!;
  assert.equal(updatedPayroll.status, 'confirmed');
  assert.equal(updatedPayroll.valueLabel, '12,200 MAD · Day 28 (Confirmed)');
});

test('Phase 9.5 Rule Dry-Run & Safe Replay: enforces safety separation, execution cap, and duplicate replay block', () => {
  const txs = [
    { id: 'tx1', amount: 400, type: 'Expense', category: 'Food & Dining', notes: 'Bistro', walletId: 'w1', createdAt: '2026-04-01' },
    { id: 'tx2', amount: 500, type: 'Expense', category: 'Food & Dining', notes: 'Bistro', walletId: 'w1', createdAt: '2026-04-05' },
    { id: 'tx3', amount: 600, type: 'Expense', category: 'Food & Dining', notes: 'Bistro', walletId: 'w1', createdAt: '2026-04-10' },
  ];

  const preview = previewRuleDryRun(
    {
      name: 'Auto-sweep Dining Overspend',
      field: 'category',
      operator: 'contains',
      value: 'food',
      actionLabel: 'Move 100 MAD to Buffer',
      safetyClass: 'money_mutating',
      maxExecutionsPerCycle: 2,
    },
    txs,
    [{ id: 'w1', name: 'Main Bank' }]
  );

  assert.equal(preview.matchedCount, 3);
  assert.equal(preview.capped, true);
  assert.equal(preview.effectiveExecutionCount, 2);
  assert.equal(preview.requiresExplicitApproval, true);
  assert.ok(preview.sampleMatches[0].proposedEffect.includes('[Approval Required]'));

  // Replay guard: already succeeded run cannot be replayed
  const blocked = evaluateSafeRuleReplay(
    { id: 'log1', ruleId: 'r1', status: 'executed', idempotencyKey: 'k1' },
    [{ id: 'log1', ruleId: 'r1', status: 'executed', idempotencyKey: 'k1' }]
  );
  assert.equal(blocked.canReplay, false);

  // Failed run without successful replay IS eligible once
  const allowed = evaluateSafeRuleReplay(
    { id: 'log2', ruleId: 'r1', status: 'failed', idempotencyKey: 'k2' },
    [{ id: 'log2', ruleId: 'r1', status: 'failed', idempotencyKey: 'k2' }]
  );
  assert.equal(allowed.canReplay, true);
});

test('Phase 9.6 Forecast Accuracy: warns honestly on low sample and computes cycle MAE & breakdown', () => {
  const lowSample = computeForecastAccuracyHistory([], [], [], Date.UTC(2026, 4, 15));
  assert.equal(lowSample.insufficientSample, true);
  assert.ok(lowSample.warningMessage && lowSample.warningMessage.length > 10);

  const payrolls = [
    { id: 'p1', scheduledFor: '2026-01-25', amount: 10000, status: 'confirmed' },
    { id: 'p2', scheduledFor: '2026-02-25', amount: 10000, status: 'confirmed' },
    { id: 'p3', scheduledFor: '2026-03-25', amount: 10000, status: 'confirmed' },
    { id: 'p4', scheduledFor: '2026-04-25', amount: 10000, status: 'confirmed' },
  ];
  const txs = [
    // Cycle 1
    { id: 'i1', amount: 10000, type: 'Income', category: 'Salary', createdAt: '2026-01-26T10:00:00Z' },
    { id: 'e1', amount: 3000, type: 'Expense', category: 'Rent & Housing', createdAt: '2026-01-28T10:00:00Z' },
    { id: 'e2', amount: 2000, type: 'Expense', category: 'Groceries', createdAt: '2026-02-05T10:00:00Z' },
    // Cycle 2
    { id: 'i2', amount: 10000, type: 'Income', category: 'Salary', createdAt: '2026-02-26T10:00:00Z' },
    { id: 'e3', amount: 3000, type: 'Expense', category: 'Rent & Housing', createdAt: '2026-02-28T10:00:00Z' },
    { id: 'e4', amount: 2200, type: 'Expense', category: 'Groceries', createdAt: '2026-03-05T10:00:00Z' },
    // Cycle 3
    { id: 'i3', amount: 10000, type: 'Income', category: 'Salary', createdAt: '2026-03-26T10:00:00Z' },
    { id: 'e5', amount: 3000, type: 'Expense', category: 'Rent & Housing', createdAt: '2026-03-28T10:00:00Z' },
    { id: 'e6', amount: 2100, type: 'Expense', category: 'Groceries', createdAt: '2026-04-05T10:00:00Z' },
  ];

  const report = computeForecastAccuracyHistory(txs, payrolls, [], Date.UTC(2026, 4, 15));
  assert.equal(report.insufficientSample, false);
  assert.equal(report.sampleCycles, 2);
  assert.ok(report.accuracyScorePct >= 90, `Expected high calibration score, got ${report.accuracyScorePct}`);
});

test('Phase 9.7 Adaptive Budgeting: damps single one-off outlier spikes and never auto-mutates input budgets', () => {
  const payrolls = [
    { id: 'p1', scheduledFor: '2026-01-25', amount: 10000, status: 'confirmed' },
    { id: 'p2', scheduledFor: '2026-02-25', amount: 10000, status: 'confirmed' },
    { id: 'p3', scheduledFor: '2026-03-25', amount: 10000, status: 'confirmed' },
    { id: 'p4', scheduledFor: '2026-04-25', amount: 10000, status: 'confirmed' },
  ];
  const txs = [
    { id: 'g1', amount: 1000, type: 'Expense', category: 'Groceries', createdAt: '2026-01-28T10:00:00Z' },
    { id: 'g2', amount: 1050, type: 'Expense', category: 'Groceries', createdAt: '2026-02-28T10:00:00Z' },
    // One-off 4,500 MAD holiday spike!
    { id: 'g3', amount: 4500, type: 'Expense', category: 'Groceries', createdAt: '2026-03-28T10:00:00Z' },
  ];
  const budgets = [{ id: 'b1', category: 'Groceries', amount: 2000, year: 2026, month: 5 }];
  const budgetSnapshot = JSON.stringify(budgets);

  const report = computeAdaptiveBudgetRecommendations({
    transactions: txs,
    payrolls,
    budgets,
    targetYear: 2026,
    targetMonth: 5,
    nowMs: Date.UTC(2026, 4, 15),
  });

  // Never mutates input budgets
  assert.equal(JSON.stringify(budgets), budgetSnapshot);

  const groceryRec = report.recommendations.find((r) => r.category.toLowerCase().includes('grocer'));
  assert.ok(groceryRec, 'Expected Groceries recommendation');
  assert.equal(groceryRec.outlierSpikesDamped, 1, 'One-off spike must be damped');
  assert.ok(
    groceryRec.recommendedLimitMad < 1500,
    `Expected spike-damped limit well below 1500 MAD, got ${groceryRec.recommendedLimitMad}`
  );
  assert.equal(groceryRec.direction, 'lower');
});

test('SPEX Full Ledger Archive: packages 100% of transactions beyond old 160 cap with exact net math and bypasses intent pruning', () => {
  const wallets = [
    { id: 'w-main', name: 'CIH Checking', type: 'Bank', balance: 5000, isMain: true },
    { id: 'w-cash', name: 'Cash Wallet', type: 'Cash', balance: 400, isMain: false },
  ] as any[];
  // Build 220 transactions (well above the legacy 60/160 cap) including a reimbursable expense
  const txs = Array.from({ length: 220 }, (_, i) => {
    const day = String((i % 28) + 1).padStart(2, '0');
    const month = String((i % 12) + 1).padStart(2, '0');
    const isReimb = i === 0;
    return {
      id: `tx-${i + 1}`,
      amount: isReimb ? '1000' : String(50 + (i % 40)),
      type: isReimb ? 'Expense' : i % 15 === 0 ? 'Income' : 'Expense',
      category: isReimb ? 'Travel' : 'Groceries',
      walletId: i % 2 === 0 ? 'w-main' : 'w-cash',
      notes: isReimb ? 'Client flight | reimbursable' : `Merchant #${i + 1}`,
      createdAt: `2025-${month}-${day}T10:00:00Z`,
      reimbursableAmount: isReimb ? '600' : '0',
    };
  }) as any[];

  const archive = buildFullLedgerArchiveForSpex({
    kpis: { accounts: wallets } as any,
    transactions: txs,
    subscriptions: Array.from({ length: 4 }, (_, i) => ({ id: `s-${i}` })) as any[],
    debts: Array.from({ length: 2 }, (_, i) => ({ id: `d-${i}` })) as any[],
    goals: Array.from({ length: 3 }, (_, i) => ({ id: `g-${i}` })) as any[],
    budgets: Array.from({ length: 6 }, (_, i) => ({ id: `b-${i}` })) as any[],
    payrolls: Array.from({ length: 12 }, (_, i) => ({ id: `p-${i}` })) as any[],
    investmentsData: { positions: Array.from({ length: 5 }, (_, i) => ({ id: `inv-${i}` })) } as any,
  });

  assert.equal(archive.mode, 'full_ledger');
  assert.equal(archive.totalTransactionsInLedger, 220);
  assert.equal(archive.includedTransactionsCount, 220, 'Must include all 220 transactions without truncation');
  assert.equal(archive.truncatedTransactionsCount, 0);
  assert.equal(archive.domainCounts.wallets, 2);
  assert.equal(archive.domainCounts.payrolls, 12);
  assert.equal(archive.domainCounts.investmentPositions, 5);
  assert.equal(archive.transactionsRows.length, 220);

  // Verify exact reimbursable gross (1000), net (400), reimbursed (600), and pipe sanitization in notes
  const reimbRow = archive.transactionsRows.find((r) => r.endsWith('|tx-1'));
  assert.ok(reimbRow, 'Expected reimbursable transaction row');
  assert.ok(reimbRow.includes('|1000|400|600|Travel|CIH Checking|'), `Unexpected row encoding: ${reimbRow}`);
  assert.ok(!reimbRow.includes('flight | reimbursable'), 'Pipe character inside note must be sanitized');

  // Verify tight char ceiling reports truncation honestly
  const tightlyCapped = buildFullLedgerArchiveForSpex({
    kpis: { accounts: wallets } as any,
    transactions: txs,
    maxRowsChars: 600,
  });
  assert.ok(tightlyCapped.truncatedTransactionsCount > 0, 'Expected truncatedTransactionsCount > 0');
  assert.ok(tightlyCapped.includedTransactionsCount < 220 && tightlyCapped.includedTransactionsCount > 0);

  // Verify pruneContextForUserIntent NEVER prunes when fullLedgerMode === true
  const rawContext = {
    fullLedgerMode: true,
    fullLedgerArchive: archive,
    allRecentTransactions: txs.slice(0, 220),
    investments: { positions: [{ symbol: 'AAPL' }] },
    subscriptions: [{ name: 'Netflix' }],
    debts: [{ name: 'Loan' }],
  };
  const pruned = pruneContextForUserIntent(rawContext, 'hi') as Record<string, any>;
  assert.equal(pruned.fullLedgerMode, true);
  assert.equal(pruned.fullLedgerArchive.includedTransactionsCount, 220);
  assert.equal(pruned.allRecentTransactions.length, 220);
  assert.ok(pruned.investments && pruned.subscriptions && pruned.debts);
});

test('Overview Drag-and-Drop Layout: normalizes malformed state, reorders sections & spotlight cards, and protects non-hideable hero', () => {
  const def = createDefaultOverviewLayout();
  assert.deepEqual(def.order, [...DEFAULT_OVERVIEW_SECTION_ORDER]);
  assert.deepEqual(def.commandCenterCards, [...DEFAULT_COMMAND_CENTER_CARD_ORDER]);
  assert.equal(isOverviewLayoutCustomized(def), false);

  // Normalization strips invalid IDs, deduplicates, restores missing sections, and never hides hero_cockpit
  const normalized = normalizeOverviewLayout({
    order: ['command_center', 'command_center', 'invalid_widget', 'hero_cockpit'],
    hidden: ['hero_cockpit', 'operational_radar', 'not_real'],
    commandCenterCards: ['quick_templates', 'bogus_card'],
  });
  assert.equal(normalized.order[0], 'command_center');
  assert.equal(normalized.order[1], 'hero_cockpit');
  assert.equal(normalized.order.length, DEFAULT_OVERVIEW_SECTION_ORDER.length);
  assert.ok(!normalized.hidden.includes('hero_cockpit'), 'hero_cockpit must never be hidden');
  assert.deepEqual(normalized.hidden, ['operational_radar']);
  assert.equal(normalized.commandCenterCards[0], 'quick_templates');
  assert.equal(normalized.commandCenterCards.length, DEFAULT_COMMAND_CENTER_CARD_ORDER.length);

  // Reordering sections via drag-and-drop and step buttons
  const dragged = reorderOverviewSections(def, 'health_and_categories', 'hero_cockpit');
  assert.equal(dragged.order[0], 'health_and_categories');
  assert.equal(dragged.order[1], 'hero_cockpit');
  assert.equal(isOverviewLayoutCustomized(dragged), true);

  const movedDown = moveOverviewSectionByStep(dragged, 'health_and_categories', 1);
  assert.equal(movedDown.order[0], 'hero_cockpit');
  assert.equal(movedDown.order[1], 'health_and_categories');

  // Toggle visibility respects non-hideable hero_cockpit
  const tryHideHero = toggleOverviewSectionVisibility(def, 'hero_cockpit');
  assert.deepEqual(tryHideHero.hidden, []);
  const hideRadar = toggleOverviewSectionVisibility(def, 'operational_radar');
  assert.deepEqual(hideRadar.hidden, ['operational_radar']);
  assert.equal(isOverviewLayoutCustomized(hideRadar), true);
  const unhideRadar = toggleOverviewSectionVisibility(hideRadar, 'operational_radar');
  assert.deepEqual(unhideRadar.hidden, []);

  // Reordering Command Center 3 spotlight cards
  const reorderedCards = reorderCommandCenterCards(def, 'quick_templates', 'wallet_runway');
  assert.deepEqual(reorderedCards.commandCenterCards, ['quick_templates', 'wallet_runway', 'top_merchants']);
  assert.equal(isOverviewLayoutCustomized(reorderedCards), true);
});

test('Selective SPEX Cloud Sync Engine: never auto-uploads local-only threads, merges offline edits deterministically, and honors cloud tombstones', () => {
  assert.equal(isValidSpexConversationId('conv_1735000000_ab12'), true);
  assert.equal(isValidSpexConversationId('../escape'), false);
  assert.equal(isValidSpexConversationId('x'), false);

  // Sanitization strips oversized base64 data URLs while preserving normal metadata
  const hugeDataUrl = `data:image/png;base64,${'A'.repeat(40_000)}`;
  const sanitized = sanitizeConversationForCloudUpload({
    id: 'conv_sync_1',
    title: '  Portfolio Tax Plan  ',
    createdAt: 1000,
    updatedAt: 2000,
    focusScopes: ['investments', 'invalid_scope' as any],
    responseDepth: 'balanced',
    pinned: true,
    messages: [
      { role: 'user', content: 'Analyze receipt', imageUrl: hugeDataUrl, timestamp: 1500 },
      { role: 'assistant', content: 'Done', modelUsed: 'gemini-3-flash', timestamp: 2000 },
    ],
  });
  assert.equal(sanitized.title, 'Portfolio Tax Plan');
  assert.deepEqual(sanitized.focusScopes, ['investments']);
  assert.equal(sanitized.messages[0].imageUrl, undefined);
  assert.equal(sanitized.messages[1].modelUsed, 'gemini-3-flash');

  // Local-only thread stays untouched and is NEVER queued for upload even if modified recently
  const localPrivate: SpexSyncConversation = {
    id: 'conv_local_private',
    title: 'Private Draft',
    createdAt: 1000,
    updatedAt: 9000,
    focusScopes: ['all'],
    responseDepth: 'deep_creative',
    cloudSync: false,
    messages: [{ role: 'user', content: 'Keep on laptop only', timestamp: 9000 }],
  };

  // Cloud-synced thread with concurrent offline edit on both devices
  const localSynced: SpexSyncConversation = {
    id: 'conv_shared_1',
    title: 'Shared Budget Review',
    createdAt: 1000,
    updatedAt: 5000,
    focusScopes: ['budgets'],
    responseDepth: 'balanced',
    cloudSync: true,
    pendingCloudSync: true,
    cloudOwnerId: 'user-1',
    messages: [
      { role: 'user', content: 'Base question', timestamp: 1000 },
      { role: 'user', content: 'Offline note from Android', timestamp: 4500 },
    ],
  };

  // Previously synced thread that another device removed from cloud
  const localRemovedRemotely: SpexSyncConversation = {
    id: 'conv_unsynced_other_device',
    title: 'Old Shared Chat',
    createdAt: 1000,
    updatedAt: 2000,
    focusScopes: ['all'],
    responseDepth: 'concise',
    cloudSync: true,
    cloudSyncedAt: 2100,
    cloudOwnerId: 'user-1',
    messages: [{ role: 'user', content: 'Old message', timestamp: 2000 }],
  };

  const reconciled = reconcileSelectiveCloudSync({
    localConversations: [localPrivate, localSynced, localRemovedRemotely],
    cloudConversations: [
      {
        id: 'conv_shared_1',
        title: 'Shared Budget Review (Renamed)',
        createdAt: 1000,
        updatedAt: 6000,
        focusScopes: ['budgets'],
        responseDepth: 'balanced',
        pinned: true,
        syncedAt: 6100,
        messages: [
          { role: 'user', content: 'Base question', timestamp: 1000 },
          { role: 'assistant', content: 'Web reply', timestamp: 5500 },
        ],
      },
      {
        id: 'conv_from_web',
        title: 'Created on Web',
        createdAt: 7000,
        updatedAt: 7500,
        focusScopes: ['investments'],
        responseDepth: 'deep_creative',
        pinned: false,
        syncedAt: 7600,
        messages: [{ role: 'user', content: 'Sync me to Android', timestamp: 7500 }],
      },
    ],
    cloudTombstones: [
      { id: 'conv_unsynced_other_device', deletedAt: 6500 },
      // Even if a tombstone existed for a local-only ID, local-only threads are never deleted
      { id: 'conv_local_private', deletedAt: 9999 },
    ],
    currentUserId: 'user-1',
  });

  // Local-only thread preserved untouched & NOT queued for upload
  const privateResult = reconciled.conversations.find((c) => c.id === 'conv_local_private');
  assert.ok(privateResult, 'Local-only thread must never be deleted by remote tombstones');
  assert.equal(privateResult?.cloudSync, false);
  assert.equal(
    reconciled.conversationsToPush.some((c) => c.id === 'conv_local_private'),
    false,
    'Local-only thread must NEVER be auto-pushed to cloud'
  );

  // Shared thread merged both offline messages deterministically and queued merged push
  const sharedResult = reconciled.conversations.find((c) => c.id === 'conv_shared_1');
  assert.ok(sharedResult);
  assert.equal(sharedResult?.title, 'Shared Budget Review (Renamed)');
  assert.equal(sharedResult?.messages.length, 3);
  assert.equal(sharedResult?.messages[1].content, 'Offline note from Android');
  assert.equal(sharedResult?.messages[2].content, 'Web reply');
  assert.equal(reconciled.conversationsToPush.some((c) => c.id === 'conv_shared_1'), true);

  // Thread created & synced on Web appeared locally with cloudSync: true
  const fromWeb = reconciled.conversations.find((c) => c.id === 'conv_from_web');
  assert.ok(fromWeb);
  assert.equal(fromWeb?.cloudSync, true);
  assert.equal(reconciled.addedFromCloudCount, 1);

  // Thread unsynced on another device was removed here via tombstone
  assert.equal(
    reconciled.conversations.some((c) => c.id === 'conv_unsynced_other_device'),
    false
  );
  assert.equal(reconciled.removedByTombstoneCount, 1);

  // Prefix merge fast path avoids duplicates
  const fastMerged = mergeSyncedMessages(
    [{ role: 'user', content: 'Hello', timestamp: 1000 }],
    [
      { role: 'user', content: 'Hello', timestamp: 1000 },
      { role: 'assistant', content: 'Hi sir', timestamp: 2000 },
    ],
    true
  );
  assert.equal(fastMerged.length, 2);
});

test('Pure domain hygiene: intelligence & dashboard domain modules never import React, Express, or DOM globals and use explicit .js ESM imports', () => {
  const dirsToCheck = [
    { rel: 'src/features/intelligence/domain', minCount: 6 },
    { rel: 'src/features/dashboard/domain', minCount: 1 },
  ];

  for (const { rel, minCount } of dirsToCheck) {
    const domainDir = path.resolve(process.cwd(), rel);
    const files = fs.readdirSync(domainDir).filter((f) => f.endsWith('.ts'));
    assert.ok(files.length >= minCount, `Expected at least ${minCount} files in ${rel}, got ${files.length}`);

    for (const file of files) {
      const content = fs.readFileSync(path.join(domainDir, file), 'utf8');
      assert.ok(!/from ['"]react['"]/.test(content), `${file} must not import React`);
      assert.ok(!/from ['"]express['"]/.test(content), `${file} must not import Express`);
      assert.ok(!/\b(window|document)\b/.test(content), `${file} must not reference DOM globals`);

      const relImports = [...content.matchAll(/from\s+['"](\.[^'"]+)['"]/g)].map((m) => m[1]);
      for (const spec of relImports) {
        assert.ok(
          spec.endsWith('.js'),
          `${file} relative import "${spec}" must end with .js for Vercel Node.js ESM`
        );
      }
    }
  }
});
