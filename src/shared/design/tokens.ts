/**
 * TrueSpend 2.0 Phase 3 — Semantic Design, Chart & Navigation Filter Tokens.
 *
 * Pure, framework-free contract so status semantics, chart color tokens, and
 * navigation search behavior stay consistent across all 12 light/dark themes
 * and can be unit-tested without React or DOM setup.
 */

export type SemanticStatus = 'positive' | 'negative' | 'warning' | 'info' | 'neutral';

export const STATUS_SEMANTIC_CLASSES: Readonly<Record<SemanticStatus, string>> = {
  positive:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70',
  negative:
    'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70',
  warning:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70',
  info:
    'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/70',
  neutral:
    'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800/80 dark:text-gray-300 dark:border-gray-700',
};

export const STATUS_DOT_CLASSES: Readonly<Record<SemanticStatus, string>> = {
  positive: 'bg-emerald-500 dark:bg-emerald-400',
  negative: 'bg-rose-500 dark:bg-rose-400',
  warning: 'bg-amber-500 dark:bg-amber-400',
  info: 'bg-sky-500 dark:bg-sky-400',
  neutral: 'bg-gray-400 dark:bg-gray-500',
};

/**
 * Semantic chart color tokens referencing CSS custom properties defined in `src/index.css`.
 * Keeps charts visually coherent across all 12 curated themes.
 */
export const CHART_SEMANTIC_TOKENS = {
  income: 'var(--ts-chart-income, #059669)',
  expense: 'var(--ts-chart-expense, #e11d48)',
  savings: 'var(--ts-chart-savings, #4f46e5)',
  investment: 'var(--ts-chart-investment, #7c3aed)',
  debt: 'var(--ts-chart-debt, #d97706)',
  forecast: 'var(--ts-chart-forecast, #0284c7)',
  grid: 'var(--ts-chart-grid, rgba(100, 116, 139, 0.16))',
  axis: 'var(--ts-chart-axis, #64748b)',
} as const;

export interface SearchableNavItem {
  id: string;
  label: string;
  shortLabel?: string;
  groupLabel?: string;
  description?: string;
  keywords?: string;
}

/**
 * Deterministic multi-token search filter for navigation menus & mobile drawers.
 * Matches every whitespace-separated term against label, shortLabel, groupLabel,
 * description, keywords, and canonical ID (case-insensitive).
 */
export function filterNavItemsByQuery<T extends SearchableNavItem>(
  items: readonly T[],
  rawQuery: string
): T[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [...items];

  const terms = query.split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const haystack = [
      item.id,
      item.label,
      item.shortLabel || '',
      item.groupLabel || '',
      item.description || '',
      item.keywords || '',
    ]
      .join(' ')
      .toLowerCase();

    return terms.every((term) => haystack.includes(term));
  });
}
