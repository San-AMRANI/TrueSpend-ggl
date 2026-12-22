/**
 * ADR-005 — Canonical API Request Validation & Error Contract.
 *
 * Guarantees every validated endpoint returns the canonical error envelope:
 *   { error: string, code: ApiErrorCode, details?: Record<string, unknown> }
 * without EVER exposing stack traces, SQL internals, or database schema names.
 * Existing `error` string and `code` properties remain 100% backward-compatible.
 */

import type { Response } from 'express';
import {
  normalizeConfidenceScore,
  type ReviewDecisionAction,
} from '../../src/features/capture/domain/reviewLifecycle.js';

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INVALID_STATE_TRANSITION'
  | 'UNPROCESSABLE_ENTITY'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface CanonicalErrorEnvelope {
  error: string;
  code: ApiErrorCode;
  details?: Record<string, unknown>;
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: ApiErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

const INTERNAL_LEAK_PATTERN =
  /(?:relation\s+"|column\s+"|syntax error at|violates\s+(?:foreign key|unique|check|not-null)\s+constraint|pg_|drizzle|ECONN|ETIMEDOUT|EAI_AGAIN|deadlock detected|stack trace|\bat\s+\S+\s+\()/i;

const TRANSIENT_PG_CODES = new Set([
  '53300',
  '57P01',
  '40P01',
  '40001',
  '08006',
  '08003',
]);

export function isTransientInfraError(err: unknown): boolean {
  const e = err as { message?: unknown; code?: unknown } | null;
  const msg = String(e?.message || '');
  const code = String(e?.code || '');
  return (
    TRANSIENT_PG_CODES.has(code) ||
    /ECONN|ETIMEDOUT|EAI_AGAIN|timeout|deadlock|connection|terminat|pool/i.test(msg)
  );
}

/**
 * Produces a safe client-facing canonical error body and HTTP status code.
 */
export function resolveCanonicalApiError(
  err: unknown,
  fallbackMessage = 'An unexpected error occurred.',
  fallbackStatus = 500
): { statusCode: number; body: CanonicalErrorEnvelope } {
  if (err instanceof ApiError) {
    return {
      statusCode: err.statusCode,
      body: {
        error: err.message,
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      },
    };
  }

  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : '';

  if (isTransientInfraError(err)) {
    return {
      statusCode: 503,
      body: {
        error: 'Database or upstream service is temporarily unavailable. Please retry.',
        code: 'SERVICE_UNAVAILABLE',
      },
    };
  }

  if (/not found/i.test(rawMsg) && !INTERNAL_LEAK_PATTERN.test(rawMsg)) {
    return {
      statusCode: 404,
      body: {
        error: rawMsg,
        code: 'NOT_FOUND',
      },
    };
  }

  if (/invalid review item transition/i.test(rawMsg)) {
    return {
      statusCode: 409,
      body: {
        error: rawMsg,
        code: 'INVALID_STATE_TRANSITION',
      },
    };
  }

  if (/does not belong to your account/i.test(rawMsg)) {
    return {
      statusCode: 403,
      body: {
        error: rawMsg,
        code: 'FORBIDDEN',
      },
    };
  }

  if (!rawMsg || INTERNAL_LEAK_PATTERN.test(rawMsg)) {
    return {
      statusCode: fallbackStatus,
      body: {
        error: fallbackMessage,
        code: fallbackStatus >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_ERROR',
      },
    };
  }

  const statusCode = fallbackStatus;
  const code: ApiErrorCode =
    statusCode === 400
      ? 'VALIDATION_ERROR'
      : statusCode === 401
      ? 'UNAUTHORIZED'
      : statusCode === 403
      ? 'FORBIDDEN'
      : statusCode === 404
      ? 'NOT_FOUND'
      : statusCode === 409
      ? 'CONFLICT'
      : statusCode === 422
      ? 'UNPROCESSABLE_ENTITY'
      : 'INTERNAL_ERROR';

  return {
    statusCode,
    body: {
      error: rawMsg,
      code,
    },
  };
}

export function sendApiError(
  res: Response,
  err: unknown,
  fallbackMessage = 'Internal Server Error',
  fallbackStatus = 500
): void {
  const { statusCode, body } = resolveCanonicalApiError(err, fallbackMessage, fallbackStatus);
  res.status(statusCode).json(body);
}

// ─── Declarative Boundary Validators ─────────────────────────────────────────

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_TRANSACTION_TYPES = new Set([
  'Income',
  'Expense',
  'Transfer',
  'Debt Repayment',
]);
const VALID_REVIEW_ACTIONS = new Set<ReviewDecisionAction>([
  'post_transaction',
  'link_existing',
  'reject',
  'mark_duplicate',
]);

export function assertUuidParam(value: unknown, fieldName = 'id'): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!UUID_REGEX.test(clean)) {
    throw new ApiError(400, 'VALIDATION_ERROR', `Invalid ${fieldName} format.`, {
      field: fieldName,
    });
  }
  return clean;
}

export function validateCreateTransactionPayload(body: unknown): Record<string, any> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  const input = body as Record<string, any>;

  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Amount must be a positive number.', {
      field: 'amount',
    });
  }

  if (typeof input.type !== 'string' || !VALID_TRANSACTION_TYPES.has(input.type)) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Transaction type must be Income, Expense, Transfer, or Debt Repayment.',
      { field: 'type' }
    );
  }

  if (input.currency !== undefined && input.currency !== null && input.currency !== '') {
    const cleanCurr = String(input.currency).trim().toUpperCase();
    if (!/^[A-Z]{2,6}$/.test(cleanCurr)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Currency code must be 2 to 6 letters.', {
        field: 'currency',
      });
    }
  }

  if (input.notes !== undefined && input.notes !== null && typeof input.notes !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Notes must be a text string.', {
      field: 'notes',
    });
  }

  return {
    ...input,
    amount,
  };
}

export function validateUpdateTransactionPayload(body: unknown): Record<string, any> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  const input = body as Record<string, any>;

  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Amount must be a positive number.', {
      field: 'amount',
    });
  }

  if (input.type !== undefined && (typeof input.type !== 'string' || !VALID_TRANSACTION_TYPES.has(input.type))) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid transaction type.', {
      field: 'type',
    });
  }

  return {
    ...input,
    amount,
  };
}

export function validateBankNotificationPayload(body: unknown): {
  title: string;
  text: string;
  packageName: string;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Notification payload must be a JSON object.');
  }
  const input = body as Record<string, any>;
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  const packageName = typeof input.packageName === 'string' ? input.packageName.trim() : '';

  if (!title && !text) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Notification text is required.', {
      field: 'text',
    });
  }
  if (title.length + text.length > 4000) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Notification payload exceeds maximum length.', {
      field: 'text',
    });
  }

  return { title, text, packageName };
}

export function validateCreateReviewItemPayload(body: unknown): {
  sourceType: string;
  confidenceScore: number;
  parsedAmount: number;
  parsedCurrency: string;
  parsedDate: string;
  parsedDescription: string;
  parsedCategory: string;
  parsedType: 'Income' | 'Expense' | 'Transfer';
  walletId: string | null;
  rawPayloadJson?: string;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Review item payload must be a JSON object.');
  }
  const input = body as Record<string, any>;

  const parsedAmount = Number(input.parsedAmount);
  if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'parsedAmount must be a non-negative number.', {
      field: 'parsedAmount',
    });
  }

  const parsedDescription =
    typeof input.parsedDescription === 'string' ? input.parsedDescription.trim() : '';
  if (!parsedDescription) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'parsedDescription is required.', {
      field: 'parsedDescription',
    });
  }

  const rawType = typeof input.parsedType === 'string' ? input.parsedType : 'Expense';
  const parsedType: 'Income' | 'Expense' | 'Transfer' =
    rawType === 'Income' || rawType === 'Transfer' ? rawType : 'Expense';

  const parsedCurrency =
    typeof input.parsedCurrency === 'string' && /^[A-Za-z]{2,6}$/.test(input.parsedCurrency.trim())
      ? input.parsedCurrency.trim().toUpperCase()
      : 'MAD';

  const parsedDate =
    typeof input.parsedDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(input.parsedDate.trim())
      ? input.parsedDate.trim().slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  const walletId =
    typeof input.walletId === 'string' && UUID_REGEX.test(input.walletId.trim())
      ? input.walletId.trim()
      : null;

  return {
    sourceType:
      typeof input.sourceType === 'string' && input.sourceType.trim()
        ? input.sourceType.trim().slice(0, 64)
        : 'receipt_ocr',
    confidenceScore: normalizeConfidenceScore(input.confidenceScore ?? 0.85),
    parsedAmount,
    parsedCurrency,
    parsedDate,
    parsedDescription: parsedDescription.slice(0, 300),
    parsedCategory:
      typeof input.parsedCategory === 'string' && input.parsedCategory.trim()
        ? input.parsedCategory.trim()
        : '🛒 Groceries',
    parsedType,
    walletId,
    rawPayloadJson: typeof input.rawPayloadJson === 'string' ? input.rawPayloadJson : undefined,
  };
}

export function validateReviewDecisionPayload(body: unknown): {
  action: ReviewDecisionAction;
  walletId?: string;
  category?: string;
  amount?: number;
  description?: string;
  linkedTransactionId?: string;
  decisionNotes?: string;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Review decision payload must be a JSON object.');
  }
  const input = body as Record<string, any>;

  const action = input.action as ReviewDecisionAction;
  if (typeof action !== 'string' || !VALID_REVIEW_ACTIONS.has(action)) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Invalid review decision action. Expected post_transaction, link_existing, reject, or mark_duplicate.',
      { field: 'action' }
    );
  }

  let amount: number | undefined;
  if (input.amount !== undefined && input.amount !== null && input.amount !== '') {
    const parsedAmt = Number(input.amount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Review amount must be a positive number.', {
        field: 'amount',
      });
    }
    amount = parsedAmt;
  }

  if (action === 'link_existing') {
    const linkedId = typeof input.linkedTransactionId === 'string' ? input.linkedTransactionId.trim() : '';
    if (!linkedId || !UUID_REGEX.test(linkedId)) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'A valid existing transaction ID is required to link.',
        { field: 'linkedTransactionId' }
      );
    }
  }

  if (input.walletId !== undefined && input.walletId !== null && input.walletId !== '') {
    if (typeof input.walletId !== 'string' || !UUID_REGEX.test(input.walletId.trim())) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid walletId format.', {
        field: 'walletId',
      });
    }
  }

  return {
    action,
    walletId: typeof input.walletId === 'string' && input.walletId.trim() ? input.walletId.trim() : undefined,
    category: typeof input.category === 'string' && input.category.trim() ? input.category.trim() : undefined,
    amount,
    description: typeof input.description === 'string' && input.description.trim() ? input.description.trim().slice(0, 300) : undefined,
    linkedTransactionId:
      typeof input.linkedTransactionId === 'string' && input.linkedTransactionId.trim()
        ? input.linkedTransactionId.trim()
        : undefined,
    decisionNotes:
      typeof input.decisionNotes === 'string' && input.decisionNotes.trim()
        ? input.decisionNotes.trim().slice(0, 500)
        : undefined,
  };
}
