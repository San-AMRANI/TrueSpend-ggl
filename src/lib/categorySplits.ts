import { normalizeCategory } from './categories.js';

export interface CategorySplitAllocation {
  category: string;
  amount: number;
  notes?: string;
}

export interface CategorySplitValidationResult {
  valid: boolean;
  error?: string;
  normalized: CategorySplitAllocation[];
  allocatedTotal: number;
  remaining: number;
}

const EPSILON = 0.02;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Safely parses serialized category splits JSON from DB column `category_splits_json`.
 */
export function parseCategorySplitsJson(
  raw: unknown,
): CategorySplitAllocation[] {
  if (!raw) return [];
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const out: CategorySplitAllocation[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const category = normalizeCategory(String(rec.category || '').trim());
    const amount = Number(rec.amount);
    if (!category || !Number.isFinite(amount) || amount <= 0) continue;
    const notes = typeof rec.notes === 'string' && rec.notes.trim() ? rec.notes.trim() : undefined;
    out.push({
      category,
      amount: round2(amount),
      ...(notes ? { notes } : {}),
    });
  }
  return out;
}

/**
 * Validates that a set of category split lines covers the transaction amount cleanly
 * with at least 2 positive lines and zero over-allocation.
 */
export function validateCategorySplits(
  lines: ReadonlyArray<{ category?: string; amount?: number | string; notes?: string }>,
  totalAmount: number,
): CategorySplitValidationResult {
  const targetTotal = round2(Number(totalAmount) || 0);
  if (targetTotal <= 0) {
    return {
      valid: false,
      error: 'Enter a valid transaction amount before splitting across categories.',
      normalized: [],
      allocatedTotal: 0,
      remaining: 0,
    };
  }

  const normalized: CategorySplitAllocation[] = [];
  for (const line of lines) {
    const category = normalizeCategory((line.category || '').trim());
    const amount = round2(Number(line.amount) || 0);
    if (!category && amount <= 0) continue;
    if (!category) {
      return {
        valid: false,
        error: 'Each split line must have a category selected.',
        normalized,
        allocatedTotal: round2(normalized.reduce((s, l) => s + l.amount, 0)),
        remaining: round2(targetTotal - normalized.reduce((s, l) => s + l.amount, 0)),
      };
    }
    if (amount <= 0) {
      return {
        valid: false,
        error: `Split amount for ${category} must be greater than 0.`,
        normalized,
        allocatedTotal: round2(normalized.reduce((s, l) => s + l.amount, 0)),
        remaining: round2(targetTotal - normalized.reduce((s, l) => s + l.amount, 0)),
      };
    }
    const notes = line.notes?.trim() || undefined;
    normalized.push({ category, amount, ...(notes ? { notes } : {}) });
  }

  const allocatedTotal = round2(normalized.reduce((sum, l) => sum + l.amount, 0));
  const remaining = round2(targetTotal - allocatedTotal);

  if (normalized.length < 2) {
    return {
      valid: false,
      error: 'Add at least 2 category lines to split a transaction.',
      normalized,
      allocatedTotal,
      remaining,
    };
  }

  if (Math.abs(remaining) > EPSILON) {
    return {
      valid: false,
      error:
        remaining > 0
          ? `Split lines are short by ${remaining.toFixed(2)} MAD.`
          : `Split lines exceed transaction total by ${Math.abs(remaining).toFixed(2)} MAD.`,
      normalized,
      allocatedTotal,
      remaining,
    };
  }

  return {
    valid: true,
    normalized,
    allocatedTotal,
    remaining: 0,
  };
}

/**
 * Picks the dominant category from validated split lines to store as the primary
 * `transactions.category` for backwards-compatible indexes and summaries.
 */
export function primaryCategoryForSplits(
  lines: ReadonlyArray<CategorySplitAllocation>,
  fallbackCategory = '📦 Others',
): string {
  if (!lines.length) return normalizeCategory(fallbackCategory) || '📦 Others';
  const sorted = [...lines].sort((a, b) => b.amount - a.amount);
  return normalizeCategory(sorted[0].category) || '📦 Others';
}

/**
 * Expands an expense transaction into its per-category net amounts.
 * - If no category splits exist, returns `[{ category: normalized, amount: netExpense }]`.
 * - If category splits exist, proportionally scales them to `netExpense` so reimbursed
 *   portions never inflate category budgets and exact sum parity is guaranteed.
 */
export function expandExpenseCategoryAllocations(
  tx: {
    category?: string | null;
    categorySplits?: ReadonlyArray<CategorySplitAllocation> | null;
    categorySplitsJson?: string | null;
  },
  netExpense: number,
): Array<{ category: string; amount: number }> {
  const safeNet = Number.isFinite(netExpense) ? Math.max(0, netExpense) : 0;
  if (safeNet <= 0) return [];

  const splits =
    Array.isArray(tx.categorySplits) && tx.categorySplits.length > 0
      ? tx.categorySplits
      : parseCategorySplitsJson(tx.categorySplitsJson);

  if (splits.length < 2) {
    return [{ category: normalizeCategory(tx.category || '') || '📦 Others', amount: safeNet }];
  }

  const splitSum = splits.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
  if (splitSum <= 0) {
    return [{ category: normalizeCategory(tx.category || '') || '📦 Others', amount: safeNet }];
  }

  const scale = safeNet / splitSum;
  const merged = new Map<string, number>();
  let running = 0;

  splits.forEach((line, idx) => {
    const cat = normalizeCategory(line.category) || '📦 Others';
    const isLast = idx === splits.length - 1;
    const scaledAmt = isLast
      ? Math.max(0, round2(safeNet - running))
      : round2((Number(line.amount) || 0) * scale);
    running = round2(running + scaledAmt);
    merged.set(cat, round2((merged.get(cat) || 0) + scaledAmt));
  });

  return Array.from(merged.entries())
    .filter(([, amount]) => amount > 0)
    .map(([category, amount]) => ({ category, amount }));
}
