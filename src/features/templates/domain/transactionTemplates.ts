import { normalizeMerchantName } from '../../../lib/merchantIntelligence.js';
import { roundMoney } from '../../../lib/money.js';

export type SmartTemplateTransactionType = 'Expense' | 'Income' | 'Transfer';

export interface TransactionTemplateRecord {
  id: string;
  userId?: string;
  name: string;
  transactionType: SmartTemplateTransactionType;
  defaultAmount: number | null;
  currency: string;
  sourceWalletId: string | null;
  destinationWalletId: string | null;
  category: string | null;
  merchantCanonical: string | null;
  notesTemplate: string | null;
  contextId: string | null;
  isFavorite: boolean;
  usageCount: number;
  lastUsedAt: string | null;
  createdAt?: string | null;
}

export interface TemplateWalletOption {
  id: string;
  name: string;
  type?: string;
  isMain?: boolean;
}

export interface TemplatePrefillResolution {
  templateId: string;
  templateName: string;
  type: SmartTemplateTransactionType;
  amount: string;
  walletId: string;
  toWalletId: string;
  category: string;
  notes: string;
  contextId: string | null;
  idempotencyKey: string;
  walletNeedsSelection: boolean;
  destinationNeedsSelection: boolean;
  warnings: string[];
  autoPostAllowed: false;
}

export interface TemplateValidationResult {
  valid: boolean;
  error?: string;
  normalized?: {
    name: string;
    transactionType: SmartTemplateTransactionType;
    defaultAmount: number | null;
    currency: string;
    sourceWalletId: string | null;
    destinationWalletId: string | null;
    category: string | null;
    merchantCanonical: string | null;
    notesTemplate: string | null;
    contextId: string | null;
    isFavorite: boolean;
  };
}

export interface TemplateSuggestionSourceTx {
  id: string;
  type: string;
  amount: number | string;
  category?: string | null;
  notes?: string | null;
  walletId?: string | null;
  createdAt: string;
}

export interface SmartTemplateSuggestion {
  signature: string;
  suggestedName: string;
  transactionType: 'Expense' | 'Income';
  defaultAmount: number;
  category: string;
  sourceWalletId: string | null;
  merchantCanonical: string | null;
  notesTemplate: string;
  occurrences: number;
  reason: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

/**
 * Generates a unique idempotency key per template application so double-tapping Save
 * deduplicates the single attempt while applying the same template again later
 * creates a brand new transaction.
 */
export function buildTemplateApplicationIdempotencyKey(
  templateId: string,
  nowMs: number = Date.now(),
  nonce: string = Math.random().toString(36).slice(2, 10)
): string {
  return `tpl:${templateId}:${nowMs}:${nonce}`;
}

/**
 * Validates user-submitted template creation/update payloads (ADR-010).
 * Only standard Expense, Income, and Transfer templates are permitted;
 * complex loan/debt settlements stay explicit in their dedicated flows.
 */
export function validateTransactionTemplateInput(raw: Record<string, unknown>): TemplateValidationResult {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length < 2 || name.length > 80) {
    return { valid: false, error: 'Template name must be between 2 and 80 characters.' };
  }

  const txType = String(raw.transactionType ?? raw.type ?? '').trim();
  if (txType !== 'Expense' && txType !== 'Income' && txType !== 'Transfer') {
    return { valid: false, error: 'Template type must be Expense, Income, or Transfer.' };
  }

  let defaultAmount: number | null = null;
  if (raw.defaultAmount !== undefined && raw.defaultAmount !== null && raw.defaultAmount !== '') {
    const parsed = Number.parseFloat(String(raw.defaultAmount));
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100_000_000) {
      return { valid: false, error: 'Default amount must be a positive number.' };
    }
    defaultAmount = roundMoney(parsed);
  }

  const currency =
    typeof raw.currency === 'string' && raw.currency.trim().length >= 3
      ? raw.currency.trim().toUpperCase().slice(0, 6)
      : 'MAD';

  const sourceWalletId =
    raw.sourceWalletId === null || raw.sourceWalletId === undefined || raw.sourceWalletId === ''
      ? null
      : isUuid(raw.sourceWalletId)
        ? raw.sourceWalletId.trim()
        : '__invalid__';
  if (sourceWalletId === '__invalid__') {
    return { valid: false, error: 'Invalid source wallet ID.' };
  }

  const destinationWalletId =
    raw.destinationWalletId === null ||
    raw.destinationWalletId === undefined ||
    raw.destinationWalletId === ''
      ? null
      : isUuid(raw.destinationWalletId)
        ? raw.destinationWalletId.trim()
        : '__invalid__';
  if (destinationWalletId === '__invalid__') {
    return { valid: false, error: 'Invalid destination wallet ID.' };
  }

  if (txType === 'Transfer' && sourceWalletId && destinationWalletId && sourceWalletId === destinationWalletId) {
    return {
      valid: false,
      error: 'Transfer templates must use two different wallets.',
    };
  }

  const contextId =
    raw.contextId === null || raw.contextId === undefined || raw.contextId === ''
      ? null
      : isUuid(raw.contextId)
        ? raw.contextId.trim()
        : '__invalid__';
  if (contextId === '__invalid__') {
    return { valid: false, error: 'Invalid context ID.' };
  }

  const category =
    typeof raw.category === 'string' && raw.category.trim()
      ? raw.category.trim().slice(0, 80)
      : null;
  const merchantCanonical =
    typeof raw.merchantCanonical === 'string' && raw.merchantCanonical.trim()
      ? raw.merchantCanonical.trim().slice(0, 80)
      : null;
  const notesTemplate =
    typeof raw.notesTemplate === 'string' && raw.notesTemplate.trim()
      ? raw.notesTemplate.trim().slice(0, 240)
      : null;

  return {
    valid: true,
    normalized: {
      name,
      transactionType: txType,
      defaultAmount,
      currency,
      sourceWalletId,
      destinationWalletId: txType === 'Transfer' ? destinationWalletId : null,
      category,
      merchantCanonical,
      notesTemplate,
      contextId,
      isFavorite: Boolean(raw.isFavorite),
    },
  };
}

/**
 * Revalidates a saved template against the user's current active wallets before
 * prefilling TransactionForm. Never auto-posts; always emits a fresh idempotencyKey.
 */
export function resolveTemplateForForm(
  template: TransactionTemplateRecord,
  availableWallets: TemplateWalletOption[],
  nowMs: number = Date.now(),
  nonce?: string
): TemplatePrefillResolution {
  const warnings: string[] = [];
  const walletIds = new Set(availableWallets.map((w) => w.id));

  const primaryFallback =
    availableWallets.find((w) => w.isMain)?.id ||
    availableWallets.find((w) => w.type === 'Bank')?.id ||
    availableWallets[0]?.id ||
    '';

  let walletId = '';
  let walletNeedsSelection = false;
  if (template.sourceWalletId) {
    if (walletIds.has(template.sourceWalletId)) {
      walletId = template.sourceWalletId;
    } else {
      walletNeedsSelection = true;
      walletId = primaryFallback;
      warnings.push(
        `Saved wallet for "${template.name}" was removed. Please confirm the wallet before saving.`
      );
    }
  } else {
    walletId = primaryFallback;
  }

  let toWalletId = '';
  let destinationNeedsSelection = false;
  if (template.transactionType === 'Transfer') {
    const secondaryFallback =
      availableWallets.find((w) => w.id !== walletId && w.type === 'Cash')?.id ||
      availableWallets.find((w) => w.id !== walletId)?.id ||
      '';

    if (template.destinationWalletId) {
      if (walletIds.has(template.destinationWalletId) && template.destinationWalletId !== walletId) {
        toWalletId = template.destinationWalletId;
      } else {
        destinationNeedsSelection = true;
        toWalletId = secondaryFallback;
        warnings.push(
          `Saved destination wallet for "${template.name}" is unavailable. Please verify the destination wallet.`
        );
      }
    } else {
      destinationNeedsSelection = !secondaryFallback;
      toWalletId = secondaryFallback;
    }
  }

  return {
    templateId: template.id,
    templateName: template.name,
    type: template.transactionType,
    amount:
      template.defaultAmount !== null && template.defaultAmount > 0
        ? String(roundMoney(template.defaultAmount))
        : '',
    walletId,
    toWalletId,
    category: template.category || '',
    notes: template.notesTemplate || template.merchantCanonical || '',
    contextId: template.contextId || null,
    idempotencyKey: buildTemplateApplicationIdempotencyKey(template.id, nowMs, nonce),
    walletNeedsSelection,
    destinationNeedsSelection,
    warnings,
    autoPostAllowed: false,
  };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? roundMoney((sorted[mid - 1] + sorted[mid]) / 2)
    : roundMoney(sorted[mid]);
}

/**
 * Detects repeated user logging patterns (>= 3 occurrences) to offer optional
 * Smart Transaction Template suggestions (Roadmap §8.6).
 *
 * Guardrails:
 * - Ignores Transfers, Loans, and Debt Repayments.
 * - Requires at least 3 matching transactions (no one-off noise).
 * - Excludes patterns already covered by an existing template or dismissed by the user.
 */
export function detectTemplateSuggestions(
  transactions: TemplateSuggestionSourceTx[],
  existingTemplates: TransactionTemplateRecord[] = [],
  dismissedSignatures: string[] = []
): SmartTemplateSuggestion[] {
  const dismissed = new Set(dismissedSignatures.map((s) => s.toLowerCase()));
  const existingKeys = new Set(
    existingTemplates.map((t) =>
      [
        t.transactionType,
        (t.merchantCanonical || t.notesTemplate || t.name || '').trim().toLowerCase(),
        (t.category || '').trim().toLowerCase(),
      ].join('|')
    )
  );

  const buckets = new Map<
    string,
    {
      txType: 'Expense' | 'Income';
      canonical: string;
      category: string;
      walletCounts: Map<string, number>;
      amounts: number[];
      rawNotesSample: string;
    }
  >();

  for (const tx of transactions) {
    if (tx.type !== 'Expense' && tx.type !== 'Income') continue;
    const amt = Number.parseFloat(String(tx.amount ?? 0));
    if (!Number.isFinite(amt) || amt <= 0) continue;

    const category = (tx.category || '').trim();
    if (!category || /salary|payroll|transfer|loan|debt/i.test(category)) continue;

    const rawNote = (tx.notes || '').trim();
    if (rawNote.length < 2) continue;

    const canonical = normalizeMerchantName(rawNote) || rawNote;
    const signature = `${tx.type}|${canonical.toLowerCase()}|${category.toLowerCase()}`;
    if (dismissed.has(signature.toLowerCase()) || existingKeys.has(signature.toLowerCase())) {
      continue;
    }

    let bucket = buckets.get(signature);
    if (!bucket) {
      bucket = {
        txType: tx.type,
        canonical,
        category,
        walletCounts: new Map(),
        amounts: [],
        rawNotesSample: rawNote,
      };
      buckets.set(signature, bucket);
    }
    bucket.amounts.push(amt);
    if (tx.walletId) {
      bucket.walletCounts.set(tx.walletId, (bucket.walletCounts.get(tx.walletId) || 0) + 1);
    }
  }

  const suggestions: SmartTemplateSuggestion[] = [];
  for (const [signature, bucket] of buckets.entries()) {
    if (bucket.amounts.length < 3) continue;
    const topWallet = Array.from(bucket.walletCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const typicalAmount = median(bucket.amounts);

    suggestions.push({
      signature,
      suggestedName: bucket.canonical.slice(0, 60),
      transactionType: bucket.txType,
      defaultAmount: typicalAmount,
      category: bucket.category,
      sourceWalletId: topWallet,
      merchantCanonical: bucket.canonical,
      notesTemplate: bucket.canonical || bucket.rawNotesSample,
      occurrences: bucket.amounts.length,
      reason: `Logged ${bucket.amounts.length} times in ${bucket.category} (typical ${typicalAmount.toFixed(0)} MAD).`,
    });
  }

  return suggestions.sort((a, b) => b.occurrences - a.occurrences).slice(0, 6);
}
