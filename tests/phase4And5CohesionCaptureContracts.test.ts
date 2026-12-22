import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  assertValidReviewTransition,
  buildCaptureIdempotencyKey,
  canTransitionReviewState,
  evaluateCaptureSafety,
  getCaptureSourceLabel,
  mapDecisionActionToTargetStatus,
  matchesReviewInboxFilter,
  normalizeConfidenceScore,
  scoreDuplicateCandidate,
} from '../src/features/capture/domain/reviewLifecycle';
import {
  classifyDataFreshness,
  computeSafeToSpendComposition,
  deduplicateForecastObligations,
  detectOverAllocatedSavingsWallets,
} from '../src/features/cohesion/domain/cohesionInvariants';
import {
  ApiError,
  assertUuidParam,
  resolveCanonicalApiError,
  validateBankNotificationPayload,
  validateCreateReviewItemPayload,
  validateCreateTransactionPayload,
  validateReviewDecisionPayload,
} from '../server/utils/apiContract';

const ROOT = process.cwd();

test('Phase 5: review lifecycle enforces allowed state transitions and blocks illegal mutations', () => {
  assert.equal(canTransitionReviewState('Captured', 'Posted'), true);
  assert.equal(canTransitionReviewState('Needs Review', 'Linked'), true);
  assert.equal(canTransitionReviewState('Needs Review', 'Rejected'), true);
  assert.equal(canTransitionReviewState('Needs Review', 'Duplicate'), true);
  assert.equal(canTransitionReviewState('Failed', 'Needs Review'), true);
  assert.equal(canTransitionReviewState('Conflict', 'Linked'), true);

  // Terminal states cannot mutate silently into conflicting outcomes
  assert.equal(canTransitionReviewState('Posted', 'Rejected'), false);
  assert.equal(canTransitionReviewState('Posted', 'Duplicate'), false);
  assert.equal(canTransitionReviewState('Rejected', 'Posted'), false);
  assert.equal(canTransitionReviewState('Duplicate', 'Posted'), false);
  assert.equal(canTransitionReviewState('Linked', 'Needs Review'), false);
  assert.equal(canTransitionReviewState('UnknownStatus', 'Posted'), false);

  assert.throws(
    () => assertValidReviewTransition('Posted', 'Rejected'),
    /Invalid review item transition/
  );

  assert.equal(mapDecisionActionToTargetStatus('post_transaction'), 'Posted');
  assert.equal(mapDecisionActionToTargetStatus('link_existing'), 'Linked');
  assert.equal(mapDecisionActionToTargetStatus('reject'), 'Rejected');
  assert.equal(mapDecisionActionToTargetStatus('mark_duplicate'), 'Duplicate');
  assert.equal(getCaptureSourceLabel('bank_notification'), 'Bank Notification');
});

test('Phase 5: capture safety gate allows safe bulk approve only for unambiguous, below-threshold items', () => {
  const safe = evaluateCaptureSafety({
    status: 'Needs Review',
    sourceType: 'receipt_ocr',
    confidenceScore: 0.94,
    fieldConfidence: { amount: 0.96, merchant: 0.91, category: 0.88 },
    parsedAmount: 145.5,
    parsedDescription: 'Marjane Market',
    parsedCategory: '🛒 Groceries',
    walletId: 'wallet-1',
    duplicateScore: 0.1,
  });
  assert.equal(safe.eligibleForSafeBulkApprove, true);
  assert.equal(safe.severity, 'safe');
  assert.equal(safe.reviewReasons.length, 0);

  // High-impact amount blocked from bulk approval
  const highImpact = evaluateCaptureSafety({
    status: 'Needs Review',
    confidenceScore: 0.98,
    parsedAmount: 3200,
    parsedDescription: 'Rent Transfer',
    parsedCategory: '🏠 Housing',
    walletId: 'wallet-1',
  });
  assert.equal(highImpact.eligibleForSafeBulkApprove, false);
  assert.equal(highImpact.severity, 'high_risk');
  assert.ok(highImpact.reviewReasons.some((r) => /High-impact/i.test(r)));

  // Low field-level confidence blocked even if overall score looks high
  const lowField = evaluateCaptureSafety({
    status: 'Needs Review',
    confidenceScore: 0.9,
    fieldConfidence: { amount: 0.55 },
    parsedAmount: 210,
    parsedDescription: 'Cafe Atlas',
    parsedCategory: '🍽️ Dining',
    walletId: 'wallet-1',
  });
  assert.equal(lowField.eligibleForSafeBulkApprove, false);
  assert.equal(lowField.needsCorrection, true);
  assert.ok(lowField.reviewReasons.some((r) => /Low amount confidence/i.test(r)));

  // Duplicate candidate blocked from bulk approval
  const dup = evaluateCaptureSafety({
    status: 'Needs Review',
    confidenceScore: 0.95,
    parsedAmount: 85,
    parsedDescription: 'Uber Trip',
    parsedCategory: '🚗 Transport',
    walletId: 'wallet-1',
    duplicateScore: 0.82,
  });
  assert.equal(dup.eligibleForSafeBulkApprove, false);
  assert.equal(dup.isPossibleDuplicate, true);
  assert.ok(dup.reviewReasons.some((r) => /Possible duplicate/i.test(r)));

  // Legacy 0-100 confidence score normalizes cleanly
  assert.equal(normalizeConfidenceScore(88), 0.88);
  assert.equal(normalizeConfidenceScore(-5), 0);
});

test('Phase 5: deterministic capture idempotency keys, duplicate scoring, and inbox filtering', () => {
  const k1 = buildCaptureIdempotencyKey({
    sourceType: 'bank_notification',
    sourceRef: 'cih-notif-9912',
  });
  const k2 = buildCaptureIdempotencyKey({
    sourceType: 'bank_notification',
    sourceRef: 'cih-notif-9912',
  });
  assert.equal(k1, k2);
  assert.equal(k1, 'bank_notification:cih-notif-9912');

  const contentKey = buildCaptureIdempotencyKey({
    sourceType: 'receipt_ocr',
    dateStr: '2026-11-05',
    amount: 120.5,
    description: 'Carrefour Market!',
  });
  assert.equal(contentKey, 'receipt_ocr:2026-11-05:120.50:carrefour-market');

  const dupHigh = scoreDuplicateCandidate(
    { amount: 250, date: '2026-11-10', description: 'Marjane Casablanca', type: 'Expense', walletId: 'w1' },
    { amount: 250, date: '2026-11-10', description: 'Marjane Casablanca', type: 'Expense', walletId: 'w1' }
  );
  assert.equal(dupHigh.isPossibleDuplicate, true);
  assert.ok(dupHigh.score >= 0.9);

  const dupDistant = scoreDuplicateCandidate(
    { amount: 250, date: '2026-11-10', description: 'Marjane', type: 'Expense' },
    { amount: 250, date: '2026-11-28', description: 'Marjane', type: 'Expense' }
  );
  assert.equal(dupDistant.isPossibleDuplicate, false);

  const failedSafety = evaluateCaptureSafety({ status: 'Failed', parsedAmount: 100, confidenceScore: 0.9, parsedDescription: 'Test', parsedCategory: '🛒 Groceries' });
  assert.equal(matchesReviewInboxFilter('Failed', 'failed', failedSafety), true);
  assert.equal(matchesReviewInboxFilter('Posted', 'completed', failedSafety), true);
  assert.equal(matchesReviewInboxFilter('Posted', 'pending', failedSafety), false);
});

test('Phase 4: savings wallet double-count detection catches mirrored and over-allocated goals', () => {
  const wallets = [{ id: 'w-sav', name: 'Emergency Savings', balance: 10000, type: 'Savings' }];

  const mirroredIssues = detectOverAllocatedSavingsWallets(
    [
      { id: 'g1', name: 'Emergency Fund', walletId: 'w-sav', currentAmount: 10000, targetAmount: 20000, fundingMode: 'mirrored_wallet' },
      { id: 'g2', name: 'Travel Fund', walletId: 'w-sav', currentAmount: 10000, targetAmount: 15000, fundingMode: 'mirrored_wallet' },
    ],
    wallets
  );
  assert.equal(mirroredIssues.length, 1);
  assert.equal(mirroredIssues[0].reason, 'multiple_mirrored_goals');
  assert.equal(mirroredIssues[0].overAllocatedByMad, 10000);

  const sliceOverIssues = detectOverAllocatedSavingsWallets(
    [
      { id: 'g1', name: 'Emergency', walletId: 'w-sav', currentAmount: 7000, targetAmount: 10000, fundingMode: 'allocated_slice' },
      { id: 'g2', name: 'Laptop', walletId: 'w-sav', currentAmount: 5500, targetAmount: 8000, fundingMode: 'allocated_slice' },
    ],
    wallets
  );
  assert.equal(sliceOverIssues.length, 1);
  assert.equal(sliceOverIssues[0].reason, 'allocation_exceeds_wallet_balance');
  assert.equal(sliceOverIssues[0].overAllocatedByMad, 2500);

  const cleanSlices = detectOverAllocatedSavingsWallets(
    [
      { id: 'g1', name: 'Emergency', walletId: 'w-sav', currentAmount: 6000, targetAmount: 10000, fundingMode: 'allocated_slice' },
      { id: 'g2', name: 'Laptop', walletId: 'w-sav', currentAmount: 4000, targetAmount: 8000, fundingMode: 'allocated_slice' },
    ],
    wallets
  );
  assert.equal(cleanSlices.length, 0);
});

test('Phase 4: forecast obligation deduplication, data freshness, and Safe-to-Spend composition', () => {
  const { unique, removedDuplicates } = deduplicateForecastObligations(
    [
      { id: 'o1', sourceType: 'payroll', sourceId: 'pay-1', expectedDate: '2026-12-25', amountMad: 15000, linkedTransactionId: 'tx-posted-1' },
      { id: 'o2', sourceType: 'subscription', sourceId: 'sub-1', expectedDate: '2026-12-28', amountMad: 99 },
      { id: 'o3', sourceType: 'subscription', sourceId: 'sub-1', expectedDate: '2026-12-28', amountMad: 99 },
    ],
    new Set(['tx-posted-1'])
  );
  assert.equal(unique.length, 1);
  assert.equal(unique[0].id, 'o2');
  assert.equal(removedDuplicates.length, 2);

  const nowMs = Date.parse('2026-12-22T12:00:00.000Z');
  assert.equal(classifyDataFreshness('2026-12-22T11:50:00.000Z', { nowMs }).level, 'fresh');
  assert.equal(classifyDataFreshness('2026-12-22T06:00:00.000Z', { nowMs }).level, 'aging');
  const stale = classifyDataFreshness('2026-12-18T12:00:00.000Z', { nowMs });
  assert.equal(stale.level, 'stale');
  assert.equal(stale.isReliableAsLive, false);
  assert.equal(classifyDataFreshness(null, { nowMs }).level, 'unknown');

  const sts = computeSafeToSpendComposition({
    liquidSpendingBalanceMad: 5000.1,
    protectedReservesMad: 1000.05,
    upcomingBillsBeforePaydayMad: 800.05,
    creditCardDueBeforePaydayMad: 200,
    daysUntilPayday: 10,
  });
  assert.equal(sts.totalReservedMad, 2000.1);
  assert.equal(sts.safeToSpendMad, 3000);
  assert.equal(sts.dailyAllowanceMad, 300);

  const paydaySts = computeSafeToSpendComposition({
    liquidSpendingBalanceMad: 1200,
    upcomingBillsBeforePaydayMad: 200,
    daysUntilPayday: 0,
  });
  assert.equal(paydaySts.dailyAllowanceMad, 1000);
  assert.ok(/payday|final day/i.test(paydaySts.dailyAllowanceExplanation));
});

test('ADR-005: canonical API error contract strips SQL/stack leaks and validates payloads', () => {
  // Never leaks SQL relation/column internals
  const sqlLeak = resolveCanonicalApiError(
    new Error('error: relation "financial_review_items" violates foreign key constraint "fk_1"'),
    'Unable to save record',
    500
  );
  assert.equal(sqlLeak.statusCode, 500);
  assert.equal(sqlLeak.body.code, 'INTERNAL_ERROR');
  assert.equal(sqlLeak.body.error, 'Unable to save record');
  assert.ok(!sqlLeak.body.error.includes('relation'));

  // Transient PG deadlock maps to 503 SERVICE_UNAVAILABLE
  const deadlock = resolveCanonicalApiError(Object.assign(new Error('deadlock detected'), { code: '40P01' }));
  assert.equal(deadlock.statusCode, 503);
  assert.equal(deadlock.body.code, 'SERVICE_UNAVAILABLE');

  // Invalid review state transition maps to 409 INVALID_STATE_TRANSITION
  const illegalTransition = resolveCanonicalApiError(
    new Error('Invalid review item transition from "Posted" to "Rejected".'),
    'Failed',
    400
  );
  assert.equal(illegalTransition.statusCode, 409);
  assert.equal(illegalTransition.body.code, 'INVALID_STATE_TRANSITION');

  // Boundary validators
  assert.throws(() => assertUuidParam('not-a-uuid', 'id'), (err: unknown) => err instanceof ApiError && err.statusCode === 400);
  assert.equal(
    assertUuidParam('123e4567-e89b-12d3-a456-426614174000', 'id'),
    '123e4567-e89b-12d3-a456-426614174000'
  );

  assert.throws(
    () => validateCreateTransactionPayload({ amount: -10, type: 'Expense' }),
    (err: unknown) => err instanceof ApiError && err.code === 'VALIDATION_ERROR'
  );
  const validTx = validateCreateTransactionPayload({ amount: '125.50', type: 'Expense', currency: 'MAD' });
  assert.equal(validTx.amount, 125.5);

  assert.throws(
    () => validateBankNotificationPayload({ title: '', text: '' }),
    (err: unknown) => err instanceof ApiError && err.code === 'VALIDATION_ERROR'
  );

  assert.throws(
    () => validateReviewDecisionPayload({ action: 'link_existing' }),
    (err: unknown) => err instanceof ApiError && err.code === 'VALIDATION_ERROR'
  );
  const validReview = validateCreateReviewItemPayload({
    sourceType: 'receipt_ocr',
    confidenceScore: 92,
    parsedAmount: 85.5,
    parsedDescription: 'Aswak Assalam',
  });
  assert.equal(validReview.confidenceScore, 0.92);
});

test('Architecture hygiene: Phase 4 & 5 pure domain modules stay framework-free and CoreAuditService enforces ADR-006', () => {
  const pureFiles = [
    'src/features/capture/domain/reviewLifecycle.ts',
    'src/features/cohesion/domain/cohesionInvariants.ts',
  ];
  for (const relPath of pureFiles) {
    const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    assert.ok(!/from\s+['"]react['"]/.test(src), `${relPath} must not import React`);
    assert.ok(!/from\s+['"]express['"]/.test(src), `${relPath} must not import Express`);
    assert.ok(!/\b(window|document)\./.test(src), `${relPath} must not reference DOM globals`);
  }

  const coreAuditSrc = fs.readFileSync(path.join(ROOT, 'server/services/CoreAuditService.ts'), 'utf8');
  assert.ok(coreAuditSrc.includes('isJournalBalanced(lines'), 'CoreAuditService must enforce exact minor-unit journal balance');
  assert.ok(coreAuditSrc.includes('assertValidReviewTransition('), 'CoreAuditService must enforce review lifecycle state machine');
  assert.ok(coreAuditSrc.includes('Selected wallet does not belong to your account'), 'CoreAuditService must verify wallet ownership on review posting');
});
