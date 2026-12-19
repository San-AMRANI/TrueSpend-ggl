import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AVAILABLE_AI_MODELS,
  MODEL_AUTO,
  MODEL_GEMINI_AUTO,
  MODEL_NVIDIA_AUTO,
  buildAiFailoverPlan,
  getAiProviderCategory,
  getAiProviderScope,
  getProviderModels,
  isProviderAutoSelection,
  normalizeAiModelChoice,
} from '../src/lib/aiModels.ts';
import {
  analyzeReconciliationVariance,
  compareStatementLinesToLedger,
  computeOverallReconciliationSummary,
  computeWalletReconciliationHealth,
  findDiscrepancyClues,
  getWalletLedgerSignedImpact,
  parseQuickStatementLines,
} from '../src/lib/reconciliationEngine.ts';
import type { Transaction, Wallet } from '../src/types/index.ts';

const NVIDIA_TEXT_IDS = getProviderModels('nvidia').models.map((m) => m.id);
const NVIDIA_VISION_IDS = getProviderModels('nvidia')
  .models.filter((m) => m.supportsVision)
  .map((m) => m.id);
const GEMINI_IDS = getProviderModels('gemini').models.map((m) => m.id);

test('AI model catalog cleanly separates NVIDIA NIM and Google Gemini sections', () => {
  const nvidia = getProviderModels('nvidia');
  const gemini = getProviderModels('gemini');

  assert.equal(nvidia.autoOption.id, MODEL_NVIDIA_AUTO);
  assert.equal(gemini.autoOption.id, MODEL_GEMINI_AUTO);
  assert.equal(nvidia.models.length, 12);
  assert.equal(gemini.models.length, 4);
  assert.equal(getAiProviderCategory(MODEL_AUTO), 'auto');
  assert.equal(getAiProviderCategory(MODEL_NVIDIA_AUTO), 'nvidia');
  assert.equal(getAiProviderCategory(MODEL_GEMINI_AUTO), 'gemini');
  assert.equal(getAiProviderScope(MODEL_NVIDIA_AUTO), 'nvidia');
  assert.equal(getAiProviderScope(MODEL_GEMINI_AUTO), 'gemini');
  assert.equal(getAiProviderScope(MODEL_AUTO), 'all');
  assert.equal(isProviderAutoSelection(MODEL_NVIDIA_AUTO), true);
  assert.equal(isProviderAutoSelection(MODEL_GEMINI_AUTO), true);
  assert.equal(isProviderAutoSelection(MODEL_AUTO), true);
  assert.equal(isProviderAutoSelection(NVIDIA_TEXT_IDS[0]), false);
  assert.ok(AVAILABLE_AI_MODELS.length >= 19);
});

test('nvidia:auto fails over strictly across working NVIDIA models and never leaks to Gemini', () => {
  const cooled = new Set([NVIDIA_TEXT_IDS[0], NVIDIA_TEXT_IDS[1]]);
  const plan = buildAiFailoverPlan({
    preferredModel: MODEL_NVIDIA_AUTO,
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: (id) => cooled.has(id),
  });

  assert.equal(plan.scope, 'nvidia');
  assert.equal(plan.isCategoryAuto, true);
  assert.equal(plan.providerUnavailableError, undefined);
  // First model must be the first healthy working NVIDIA model (index 2)
  assert.equal(plan.modelsToTry[0], NVIDIA_TEXT_IDS[2]);
  // Every model in the plan must be an NVIDIA model (zero Gemini models)
  assert.ok(plan.modelsToTry.every((id) => NVIDIA_TEXT_IDS.includes(id)));
  assert.ok(plan.modelsToTry.every((id) => !GEMINI_IDS.includes(id)));
  // Cooled-down NVIDIA models appear last as last-resort retries
  assert.deepEqual(plan.modelsToTry.slice(-2), [NVIDIA_TEXT_IDS[0], NVIDIA_TEXT_IDS[1]]);
});

test('nvidia:auto with images routes strictly to NVIDIA Vision VLM models', () => {
  const plan = buildAiFailoverPlan({
    preferredModel: MODEL_NVIDIA_AUTO,
    hasImages: true,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: () => false,
  });

  assert.equal(plan.scope, 'nvidia');
  assert.deepEqual(plan.modelsToTry, NVIDIA_VISION_IDS);
  assert.ok(plan.modelsToTry.every((id) => !GEMINI_IDS.includes(id)));
});

test('specific NVIDIA model with fallback stays strictly within NVIDIA pool', () => {
  const chosen = NVIDIA_TEXT_IDS[3];
  const plan = buildAiFailoverPlan({
    preferredModel: chosen,
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: (id) => id === NVIDIA_TEXT_IDS[0],
  });

  assert.equal(plan.scope, 'nvidia');
  assert.equal(plan.isExplicitManual, true);
  assert.equal(plan.modelsToTry[0], chosen);
  assert.ok(plan.modelsToTry.every((id) => NVIDIA_TEXT_IDS.includes(id)));
  assert.ok(!plan.modelsToTry.some((id) => GEMINI_IDS.includes(id)));
});

test('specific text-only NVIDIA model with images redirects to NVIDIA VLMs or errors when fallback disabled', () => {
  const textOnly = 'nvidia/nemotron-3-ultra-550b-a55b';
  const redirected = buildAiFailoverPlan({
    preferredModel: textOnly,
    hasImages: true,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: () => false,
  });

  assert.equal(redirected.visionRedirected, true);
  assert.ok(redirected.modelsToTry.every((id) => NVIDIA_VISION_IDS.includes(id)));

  const blocked = buildAiFailoverPlan({
    preferredModel: textOnly,
    hasImages: true,
    allowFallback: false,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: () => false,
  });

  assert.equal(blocked.modelsToTry.length, 0);
  assert.ok(blocked.providerUnavailableError?.includes('text-only'));
});

test('gemini:auto skips rate-limited Gemini models and strictly stays inside Google Gemini pool', () => {
  const cooled = new Set([GEMINI_IDS[0]]);
  const plan = buildAiFailoverPlan({
    preferredModel: MODEL_GEMINI_AUTO,
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: (id) => cooled.has(id),
  });

  assert.equal(plan.scope, 'gemini');
  assert.equal(plan.isCategoryAuto, true);
  assert.equal(plan.modelsToTry[0], GEMINI_IDS[1]);
  assert.ok(plan.modelsToTry.every((id) => GEMINI_IDS.includes(id)));
  assert.ok(!plan.modelsToTry.some((id) => NVIDIA_TEXT_IDS.includes(id)));
});

test('Smart Auto cascades across NVIDIA NIM and Google Gemini', () => {
  const plan = buildAiFailoverPlan({
    preferredModel: MODEL_AUTO,
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: () => false,
  });

  assert.equal(plan.scope, 'all');
  assert.equal(plan.modelsToTry[0], NVIDIA_TEXT_IDS[0]);
  assert.ok(plan.modelsToTry.includes(GEMINI_IDS[0]));
});

test('missing provider API key returns explicit providerUnavailableError for scoped sections', () => {
  const noNvidia = buildAiFailoverPlan({
    preferredModel: MODEL_NVIDIA_AUTO,
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: false,
    geminiConfigured: true,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: () => false,
  });
  assert.equal(noNvidia.modelsToTry.length, 0);
  assert.ok(noNvidia.providerUnavailableError?.includes('NVIDIA_API_KEY'));

  const noGemini = buildAiFailoverPlan({
    preferredModel: MODEL_GEMINI_AUTO,
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: false,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: () => false,
  });
  assert.equal(noGemini.modelsToTry.length, 0);
  assert.ok(noGemini.providerUnavailableError?.includes('GEMINI_API_KEY'));
});

test('normalizeAiModelChoice maps provider shorthand aliases cleanly for stock reports', () => {
  assert.equal(normalizeAiModelChoice(undefined), MODEL_AUTO);
  assert.equal(normalizeAiModelChoice(''), MODEL_AUTO);
  assert.equal(normalizeAiModelChoice('all'), MODEL_AUTO);
  assert.equal(normalizeAiModelChoice('AUTO'), MODEL_AUTO);
  assert.equal(normalizeAiModelChoice('nvidia'), MODEL_NVIDIA_AUTO);
  assert.equal(normalizeAiModelChoice('NVIDIA:AUTO'), MODEL_NVIDIA_AUTO);
  assert.equal(normalizeAiModelChoice('gemini'), MODEL_GEMINI_AUTO);
  assert.equal(normalizeAiModelChoice('Gemini:Auto'), MODEL_GEMINI_AUTO);
  assert.equal(
    normalizeAiModelChoice('nvidia/nemotron-3-ultra-550b-a55b'),
    'nvidia/nemotron-3-ultra-550b-a55b'
  );
  assert.equal(normalizeAiModelChoice('gemini-3-flash-preview'), 'gemini-3-flash-preview');

  // Stock report with 'gemini' shorthand strictly uses Gemini pool
  const geminiPlan = buildAiFailoverPlan({
    preferredModel: normalizeAiModelChoice('gemini'),
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: () => false,
  });
  assert.equal(geminiPlan.scope, 'gemini');
  assert.deepEqual(geminiPlan.modelsToTry, GEMINI_IDS);

  // Stock report with 'nvidia' shorthand strictly uses NVIDIA pool
  const nvidiaPlan = buildAiFailoverPlan({
    preferredModel: normalizeAiModelChoice('nvidia'),
    hasImages: false,
    allowFallback: true,
    nvidiaConfigured: true,
    geminiConfigured: true,
    nvidiaTextIds: NVIDIA_TEXT_IDS,
    nvidiaVisionIds: NVIDIA_VISION_IDS,
    geminiIds: GEMINI_IDS,
    isModelUnavailable: () => false,
  });
  assert.equal(nvidiaPlan.scope, 'nvidia');
  assert.deepEqual(nvidiaPlan.modelsToTry, NVIDIA_TEXT_IDS);
});

test('Reconciliation engine computes signed impacts, freshness health, and overall coverage', () => {
  const now = new Date('2026-05-10T12:00:00Z');
  const wallets: Wallet[] = [
    {
      id: 'w-bank',
      userId: 'u-1',
      name: 'CIH Checking',
      type: 'Bank',
      isMain: true,
      initialBalance: '5000',
      balance: 6250,
      currency: 'MAD',
      lastReconciledAt: '2026-05-08T10:00:00Z',
    },
    {
      id: 'w-cash',
      userId: 'u-1',
      name: 'Cash Pocket',
      type: 'Cash',
      isMain: false,
      initialBalance: '500',
      balance: 700,
      currency: 'MAD',
      lastReconciledAt: null,
    },
  ];

  const txs: Transaction[] = [
    {
      id: 't1',
      userId: 'u-1',
      walletId: 'w-bank',
      type: 'Income',
      category: 'Salary',
      amount: '2000',
      notes: 'Bonus',
      createdAt: '2026-05-05T10:00:00Z',
    },
    {
      id: 't2',
      userId: 'u-1',
      walletId: 'w-bank',
      type: 'Expense',
      category: 'Groceries',
      amount: '550',
      notes: 'Marjane',
      createdAt: '2026-05-09T14:00:00Z',
    },
    {
      id: 't3',
      userId: 'u-1',
      walletId: 'w-bank',
      destinationWalletId: 'w-cash',
      type: 'Transfer',
      category: 'Transfer',
      amount: '200',
      notes: 'ATM withdrawal',
      createdAt: '2026-05-09T15:00:00Z',
    },
  ];

  assert.equal(getWalletLedgerSignedImpact(txs[0], 'w-bank'), 2000);
  assert.equal(getWalletLedgerSignedImpact(txs[1], 'w-bank'), -550);
  assert.equal(getWalletLedgerSignedImpact(txs[2], 'w-bank'), -200);
  assert.equal(getWalletLedgerSignedImpact(txs[2], 'w-cash'), 200);

  const bankHealth = computeWalletReconciliationHealth(wallets[0], txs, now);
  assert.equal(bankHealth.freshness, 'verified');
  assert.equal(bankHealth.daysSinceReconciled, 2);
  assert.equal(bankHealth.unreconciledTxCount, 2);
  assert.equal(bankHealth.unreconciledNetDelta, -750);
  assert.equal(bankHealth.computedBookBalance, 6250);

  const summary = computeOverallReconciliationSummary(wallets, txs, now);
  assert.equal(summary.verifiedCount, 1);
  assert.equal(summary.neverReconciledCount, 1);
  assert.equal(summary.coveragePercent, 50);
  assert.equal(summary.oldestUnreconciledWalletId, 'w-cash');
});

test('Variance analyzer reconciles cleared gap to zero when pending transaction is unchecked', () => {
  const txs: Transaction[] = [
    {
      id: 't1',
      userId: 'u-1',
      walletId: 'w-bank',
      type: 'Expense',
      category: 'Dining',
      amount: '250',
      notes: 'Pending restaurant hold',
      createdAt: '2026-05-09T12:00:00Z',
    },
    {
      id: 't2',
      userId: 'u-1',
      walletId: 'w-bank',
      type: 'Expense',
      category: 'Utilities',
      amount: '400',
      notes: 'Electric bill',
      createdAt: '2026-05-08T12:00:00Z',
    },
  ];

  // Book is 1000, bank statement is 1250 because t1 (-250) hasn't posted at the bank yet.
  const analysis = analyzeReconciliationVariance({
    bookBalance: 1000,
    statementBalance: 1250,
    walletTransactions: txs,
    clearedTxIds: new Set(['t2']), // t1 unchecked as pending
    walletId: 'w-bank',
  });

  assert.equal(analysis.variance, 250);
  assert.equal(analysis.isMatched, false);
  assert.equal(analysis.clearedBookBalance, 1250);
  assert.equal(analysis.clearedGap, 0);
  assert.equal(analysis.isClearedMatched, true);
});

test('Discrepancy Detective detects exact match, flipped-sign 2x error, duplicates, pair match, and rule-of-9', () => {
  const txs: Transaction[] = [
    {
      id: 't1',
      userId: 'u-1',
      walletId: 'w-bank',
      type: 'Expense',
      category: 'Shopping',
      amount: '180',
      notes: 'Zara Casablanca',
      createdAt: '2026-05-09T10:00:00Z',
    },
    {
      id: 't2',
      userId: 'u-1',
      walletId: 'w-bank',
      type: 'Expense',
      category: 'Shopping',
      amount: '180',
      notes: 'Zara Casablanca dup',
      createdAt: '2026-05-09T10:05:00Z',
    },
    {
      id: 't3',
      userId: 'u-1',
      walletId: 'w-bank',
      type: 'Expense',
      category: 'Transport',
      amount: '70',
      notes: 'Fuel station',
      createdAt: '2026-05-07T08:00:00Z',
    },
  ];

  // Exact + duplicate clue for 180
  const exactClues = findDiscrepancyClues(180, txs, 'w-bank', 'MAD');
  assert.ok(exactClues.some((c) => c.type === 'exact_match' && c.relatedTxIds.includes('t1')));
  assert.ok(exactClues.some((c) => c.type === 'duplicate_entry'));

  // Flipped sign: +360 variance matches 2x an expense of 180
  const flippedClues = findDiscrepancyClues(360, txs, 'w-bank', 'MAD');
  assert.ok(flippedClues.some((c) => c.type === 'flipped_sign' && c.relatedTxIds.includes('t1')));

  // Pair match: 180 + 70 = 250
  const pairClues = findDiscrepancyClues(250, txs, 'w-bank', 'MAD');
  assert.ok(pairClues.some((c) => c.type === 'pair_match'));

  // Rule of 9 transposition hint (90 MAD)
  const nineClues = findDiscrepancyClues(90, [], 'w-bank', 'MAD');
  assert.ok(nineClues.some((c) => c.type === 'transposition'));
});

test('Statement paste parser handles ISO/DMY dates and European comma decimals, and diffs against ledger', () => {
  const pasted = [
    'Date,Description,Amount',
    '2026-05-09,Marjane Hypermarket,-550.00',
    '09/05/2026;Cafe Paul;-45,50 MAD',
  ].join('\n');

  const lines = parseQuickStatementLines(pasted, 'MAD');
  assert.equal(lines.length, 2);
  assert.equal(lines[0].date, '2026-05-09');
  assert.equal(lines[0].amount, -550);
  assert.equal(lines[1].date, '2026-05-09');
  assert.equal(lines[1].amount, -45.5);

  const ledgerTxs: Transaction[] = [
    {
      id: 'tx-marjane',
      userId: 'u-1',
      walletId: 'w-bank',
      type: 'Expense',
      category: 'Groceries',
      amount: '550',
      notes: 'Marjane',
      createdAt: '2026-05-09T14:00:00Z',
    },
    {
      id: 'tx-extra',
      userId: 'u-1',
      walletId: 'w-bank',
      type: 'Expense',
      category: 'Other',
      amount: '99',
      notes: 'Only in app',
      createdAt: '2026-05-09T16:00:00Z',
    },
  ];

  const diff = compareStatementLinesToLedger(lines, ledgerTxs, 'w-bank');
  assert.equal(diff.matched.length, 1);
  assert.equal(diff.matched[0].transaction.id, 'tx-marjane');
  assert.equal(diff.missingInLedger.length, 1);
  assert.equal(diff.missingInLedger[0].description, 'Cafe Paul');
  assert.equal(diff.onlyInLedger.length, 1);
  assert.equal(diff.onlyInLedger[0].id, 'tx-extra');
});
