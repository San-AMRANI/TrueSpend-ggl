/**
 * Phase 5 — Unified Financial Capture & Review Lifecycle Domain Rules.
 *
 * Pure, framework-free domain module (zero React, Express, or DOM dependencies).
 * Consolidates all capture sources (bank notifications, OCR receipts, voice drafts,
 * statement rows, rule proposals, duplicate detections) into one auditable lifecycle
 * with strict state transition enforcement, field-level confidence gating,
 * deterministic idempotency keys, and safe bulk-approval rules.
 */

export type CaptureSourceType =
  | 'bank_notification'
  | 'receipt_ocr'
  | 'voice_draft'
  | 'statement_row'
  | 'suspected_duplicate'
  | 'rule_draft'
  | 'rule_category_suggestion'
  | 'recurring_suggestion'
  | 'unmatched_investment';

export type ReviewItemStatus =
  | 'Captured'
  | 'Needs Review'
  | 'Confirmed'
  | 'Linked'
  | 'Posted'
  | 'Rejected'
  | 'Duplicate'
  | 'Failed'
  | 'Conflict';

export type ReviewDecisionAction =
  | 'post_transaction'
  | 'link_existing'
  | 'reject'
  | 'mark_duplicate';

export type ReviewInboxFilterMode =
  | 'pending'
  | 'needs_correction'
  | 'possible_duplicate'
  | 'failed'
  | 'completed'
  | 'all';

export interface FieldConfidenceMap {
  amount?: number;
  date?: number;
  merchant?: number;
  category?: number;
  wallet?: number;
}

export interface CaptureSafetyInput {
  status?: string | null;
  sourceType?: string | null;
  confidenceScore?: number | string | null;
  fieldConfidence?: FieldConfidenceMap | null;
  parsedAmount?: number | string | null;
  parsedDescription?: string | null;
  parsedCategory?: string | null;
  walletId?: string | null;
  duplicateScore?: number | null;
  highImpactThresholdMad?: number;
}

export interface CaptureSafetyEvaluation {
  /** Uncertain AI parses are never marked silently verified without explicit review/rule. */
  requiresReview: boolean;
  normalizedConfidence: number;
  severity: 'safe' | 'caution' | 'high_risk';
  reviewReasons: string[];
  eligibleForSafeBulkApprove: boolean;
  isPossibleDuplicate: boolean;
  needsCorrection: boolean;
}

export interface DuplicateCandidateInput {
  amount: number | string;
  date: string; // YYYY-MM-DD or ISO
  description?: string | null;
  type?: string | null;
  walletId?: string | null;
}

export interface DuplicateScoreResult {
  score: number;
  isPossibleDuplicate: boolean;
  reasons: string[];
}

export const DEFAULT_HIGH_IMPACT_THRESHOLD_MAD = 1500;
export const SAFE_BULK_MIN_CONFIDENCE = 0.85;
export const SAFE_FIELD_MIN_CONFIDENCE = 0.75;
export const POSSIBLE_DUPLICATE_THRESHOLD = 0.55;

export const CAPTURE_SOURCE_LABELS: Readonly<Record<CaptureSourceType, string>> = {
  bank_notification: 'Bank Notification',
  receipt_ocr: 'Receipt OCR',
  voice_draft: 'Voice Draft',
  statement_row: 'Statement Row',
  suspected_duplicate: 'Possible Duplicate',
  rule_draft: 'Rule Proposal',
  rule_category_suggestion: 'Category Rule',
  recurring_suggestion: 'Recurring Pattern',
  unmatched_investment: 'Investment Match',
};

export function getCaptureSourceLabel(sourceType?: string | null): string {
  if (!sourceType) return 'Captured Item';
  const key = sourceType.trim() as CaptureSourceType;
  if (Object.prototype.hasOwnProperty.call(CAPTURE_SOURCE_LABELS, key)) {
    return CAPTURE_SOURCE_LABELS[key];
  }
  return sourceType
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Explicit allowed state transition matrix for Review Inbox items (Roadmap §5.1).
 * Terminal states (`Posted`, `Linked`, `Rejected`, `Duplicate`) cannot silently mutate
 * into conflicting outcomes; `Failed` and `Conflict` can be returned to `Needs Review`
 * or dismissed cleanly.
 */
export const ALLOWED_REVIEW_TRANSITIONS: Readonly<
  Record<ReviewItemStatus, ReadonlyArray<ReviewItemStatus>>
> = {
  Captured: [
    'Needs Review',
    'Confirmed',
    'Linked',
    'Posted',
    'Rejected',
    'Duplicate',
    'Failed',
    'Conflict',
  ],
  'Needs Review': [
    'Confirmed',
    'Linked',
    'Posted',
    'Rejected',
    'Duplicate',
    'Failed',
    'Conflict',
  ],
  Confirmed: ['Posted', 'Linked', 'Rejected', 'Failed', 'Conflict'],
  Failed: ['Needs Review', 'Rejected', 'Duplicate'],
  Conflict: ['Needs Review', 'Linked', 'Rejected', 'Duplicate'],
  Posted: [],
  Linked: [],
  Rejected: [],
  Duplicate: [],
};

export function isKnownReviewStatus(status: string): status is ReviewItemStatus {
  return Object.prototype.hasOwnProperty.call(ALLOWED_REVIEW_TRANSITIONS, status);
}

export function isPendingReviewStatus(status?: string | null): boolean {
  return (
    status === 'Captured' ||
    status === 'Needs Review' ||
    status === 'Confirmed' ||
    status === 'Conflict'
  );
}

export function isTerminalReviewStatus(status?: string | null): boolean {
  return (
    status === 'Posted' ||
    status === 'Linked' ||
    status === 'Rejected' ||
    status === 'Duplicate'
  );
}

export function mapDecisionActionToTargetStatus(
  action: ReviewDecisionAction
): ReviewItemStatus {
  switch (action) {
    case 'post_transaction':
      return 'Posted';
    case 'link_existing':
      return 'Linked';
    case 'reject':
      return 'Rejected';
    case 'mark_duplicate':
      return 'Duplicate';
  }
}

export function canTransitionReviewState(
  fromStatus: string,
  toStatus: ReviewItemStatus
): boolean {
  if (!isKnownReviewStatus(fromStatus)) return false;
  return ALLOWED_REVIEW_TRANSITIONS[fromStatus].includes(toStatus);
}

export function assertValidReviewTransition(
  fromStatus: string,
  toStatus: ReviewItemStatus
): void {
  if (!canTransitionReviewState(fromStatus, toStatus)) {
    throw new Error(
      `Invalid review item transition from "${fromStatus}" to "${toStatus}".`
    );
  }
}

/**
 * Normalizes a confidence value that may arrive as 0..1 (preferred) or 0..100 (legacy OCR).
 */
export function normalizeConfidenceScore(raw: number | string | null | undefined): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  if (n > 1 && n <= 100) return Math.min(1, Number((n / 100).toFixed(4)));
  return Math.min(1, Number(n.toFixed(4)));
}

/**
 * Evaluates capture safety, review reasons, and whether an item is eligible for
 * safe bulk approval (Roadmap §5.2 & §5.4).
 *
 * Guarantees:
 * - Low-confidence, missing-field, duplicate-suspected, or high-impact items
 *   are ALWAYS blocked from bulk approval and explain clearly why they need review.
 */
export function evaluateCaptureSafety(
  input: CaptureSafetyInput
): CaptureSafetyEvaluation {
  const confidence = normalizeConfidenceScore(input.confidenceScore ?? 0);
  const amount = Math.abs(Number(input.parsedAmount ?? 0));
  const threshold =
    typeof input.highImpactThresholdMad === 'number' &&
    Number.isFinite(input.highImpactThresholdMad) &&
    input.highImpactThresholdMad > 0
      ? input.highImpactThresholdMad
      : DEFAULT_HIGH_IMPACT_THRESHOLD_MAD;

  const reasons: string[] = [];
  let needsCorrection = false;
  let highRisk = false;

  if (!Number.isFinite(amount) || amount <= 0) {
    reasons.push('Amount is missing or zero');
    needsCorrection = true;
    highRisk = true;
  } else if (amount > threshold) {
    reasons.push(`High-impact amount (> ${threshold.toLocaleString('en-US')} MAD)`);
    highRisk = true;
  }

  const cleanDesc = (input.parsedDescription || '').trim();
  if (!cleanDesc || /^captured financial item$/i.test(cleanDesc)) {
    reasons.push('Merchant or description needs confirmation');
    needsCorrection = true;
  }

  if (!input.parsedCategory || !input.parsedCategory.trim()) {
    reasons.push('Category not assigned');
    needsCorrection = true;
  }

  if (!input.walletId) {
    reasons.push('Target wallet not confirmed');
  }

  if (confidence < SAFE_BULK_MIN_CONFIDENCE) {
    reasons.push(`Extraction confidence is ${Math.round(confidence * 100)}%`);
    if (confidence < 0.7) {
      needsCorrection = true;
      highRisk = true;
    }
  }

  const fieldConf = input.fieldConfidence || null;
  if (fieldConf) {
    const fieldLabels: Array<[keyof FieldConfidenceMap, string]> = [
      ['amount', 'amount'],
      ['date', 'date'],
      ['merchant', 'merchant'],
      ['category', 'category'],
      ['wallet', 'wallet'],
    ];
    for (const [key, label] of fieldLabels) {
      const val = fieldConf[key];
      if (val !== undefined && val !== null) {
        const norm = normalizeConfidenceScore(val);
        if (norm < SAFE_FIELD_MIN_CONFIDENCE) {
          reasons.push(`Low ${label} confidence (${Math.round(norm * 100)}%)`);
          needsCorrection = true;
          if (key === 'amount') highRisk = true;
        }
      }
    }
  }

  const dupScore =
    typeof input.duplicateScore === 'number' && Number.isFinite(input.duplicateScore)
      ? Math.max(0, Math.min(1, input.duplicateScore))
      : 0;
  const isPossibleDuplicate =
    input.sourceType === 'suspected_duplicate' ||
    input.status === 'Conflict' ||
    dupScore >= POSSIBLE_DUPLICATE_THRESHOLD;

  if (isPossibleDuplicate) {
    reasons.push(
      dupScore >= POSSIBLE_DUPLICATE_THRESHOLD
        ? `Possible duplicate (${Math.round(dupScore * 100)}% match)`
        : 'Flagged as possible duplicate or conflict'
    );
    highRisk = true;
  }

  if (input.status === 'Failed') {
    reasons.push('Previous capture or posting attempt failed');
    highRisk = true;
  }

  const statusAllowsBulk =
    !input.status || input.status === 'Captured' || input.status === 'Needs Review';

  const eligibleForSafeBulkApprove =
    statusAllowsBulk &&
    !highRisk &&
    !needsCorrection &&
    !isPossibleDuplicate &&
    confidence >= SAFE_BULK_MIN_CONFIDENCE &&
    amount > 0 &&
    amount <= threshold &&
    Boolean(cleanDesc) &&
    Boolean(input.parsedCategory?.trim());

  const severity: CaptureSafetyEvaluation['severity'] = highRisk
    ? 'high_risk'
    : reasons.length > 0
    ? 'caution'
    : 'safe';

  return {
    requiresReview: true,
    normalizedConfidence: confidence,
    severity,
    reviewReasons: reasons,
    eligibleForSafeBulkApprove,
    isPossibleDuplicate,
    needsCorrection,
  };
}

/**
 * Deterministic idempotency key builder for capture retries and offline queue replays.
 */
export function buildCaptureIdempotencyKey(params: {
  sourceType: string;
  sourceRef?: string | null;
  dateStr?: string | null;
  amount?: number | string | null;
  description?: string | null;
}): string {
  const cleanSource = (params.sourceType || 'capture')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');

  const explicitRef = (params.sourceRef || '').trim();
  if (explicitRef) {
    return `${cleanSource}:${explicitRef.slice(0, 96)}`;
  }

  const datePart = (params.dateStr || '').trim().slice(0, 10) || 'nodate';
  const amtNum = Math.abs(Number(params.amount ?? 0));
  const amtPart = Number.isFinite(amtNum) ? amtNum.toFixed(2) : '0.00';
  const descSlug = (params.description || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'item';

  return `${cleanSource}:${datePart}:${amtPart}:${descSlug}`;
}

function tokenizeDescription(text?: string | null): Set<string> {
  if (!text) return new Set();
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  return new Set(tokens);
}

function toDayUtcMs(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const isoDay = dateStr.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) return null;
  const ms = Date.parse(`${isoDay}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Scores likelihood (0..1) that an incoming capture duplicates an existing ledger transaction.
 */
export function scoreDuplicateCandidate(
  incoming: DuplicateCandidateInput,
  existing: DuplicateCandidateInput
): DuplicateScoreResult {
  const reasons: string[] = [];
  let score = 0;

  const incAmt = Math.abs(Number(incoming.amount));
  const extAmt = Math.abs(Number(existing.amount));
  if (!Number.isFinite(incAmt) || !Number.isFinite(extAmt) || incAmt <= 0 || extAmt <= 0) {
    return { score: 0, isPossibleDuplicate: false, reasons: [] };
  }

  if (incoming.type && existing.type && incoming.type !== existing.type) {
    return { score: 0, isPossibleDuplicate: false, reasons: [] };
  }

  const amtDiff = Math.abs(incAmt - extAmt);
  const relDiff = amtDiff / Math.max(incAmt, extAmt);
  if (amtDiff <= 0.01) {
    score += 0.45;
    reasons.push('Exact amount match');
  } else if (relDiff <= 0.01) {
    score += 0.3;
    reasons.push('Near-identical amount (<1% diff)');
  } else {
    return { score: 0, isPossibleDuplicate: false, reasons: [] };
  }

  const incDay = toDayUtcMs(incoming.date);
  const extDay = toDayUtcMs(existing.date);
  if (incDay !== null && extDay !== null) {
    const dayDiff = Math.abs(incDay - extDay) / 86_400_000;
    if (dayDiff === 0) {
      score += 0.3;
      reasons.push('Same calendar date');
    } else if (dayDiff <= 2) {
      score += 0.2;
      reasons.push(`Within ${Math.round(dayDiff)} day(s)`);
    } else if (dayDiff <= 4) {
      score += 0.08;
    } else {
      return { score: Number(Math.min(0.25, score * 0.4).toFixed(2)), isPossibleDuplicate: false, reasons: [] };
    }
  }

  const incTokens = tokenizeDescription(incoming.description);
  const extTokens = tokenizeDescription(existing.description);
  if (incTokens.size > 0 && extTokens.size > 0) {
    let overlap = 0;
    for (const token of incTokens) {
      if (extTokens.has(token)) overlap++;
    }
    const union = new Set([...incTokens, ...extTokens]).size;
    const jaccard = union > 0 ? overlap / union : 0;
    if (jaccard >= 0.5) {
      score += 0.2;
      reasons.push('Matching merchant/description');
    } else if (jaccard > 0) {
      score += 0.1;
      reasons.push('Partial merchant match');
    }
  }

  if (incoming.walletId && existing.walletId && incoming.walletId === existing.walletId) {
    score += 0.05;
  }

  const finalScore = Number(Math.min(1, score).toFixed(2));
  return {
    score: finalScore,
    isPossibleDuplicate: finalScore >= POSSIBLE_DUPLICATE_THRESHOLD,
    reasons,
  };
}

/**
 * Unified Review Inbox filter matching (Roadmap §5.4).
 */
export function matchesReviewInboxFilter(
  status: string | null | undefined,
  filter: ReviewInboxFilterMode,
  safety: CaptureSafetyEvaluation
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'pending':
      return isPendingReviewStatus(status);
    case 'needs_correction':
      return isPendingReviewStatus(status) && safety.needsCorrection;
    case 'possible_duplicate':
      return (
        status === 'Duplicate' ||
        status === 'Conflict' ||
        (isPendingReviewStatus(status) && safety.isPossibleDuplicate)
      );
    case 'failed':
      return status === 'Failed' || status === 'Conflict';
    case 'completed':
      return isTerminalReviewStatus(status);
  }
}
