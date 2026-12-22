/**
 * Pure, framework-free navigation tab resolution and deep-link helpers (Phase 2.3).
 *
 * Preserves canonical DashboardTab IDs, enforces Basic/Advanced entitlements and
 * role restrictions cleanly, and supports non-breaking `?tab=<id>` deep links
 * without altering pathnames or breaking Capacitor/Android native routing.
 */

import type { DashboardTab, ExperienceTier, UserRole } from '../../types/index.js';
import { isTabAvailableForUser } from '../../lib/entitlements.js';

export const CANONICAL_DASHBOARD_TABS: readonly DashboardTab[] = [
  'overview',
  'accounts',
  'transactions',
  'investments',
  'budgets',
  'calendar',
  'subscriptions',
  'debts',
  'goals',
  'wishlist',
  'forecast',
  'calculators',
  'analytics',
  'reports',
  'contexts',
  'chat',
  'users',
  'settings',
] as const;

const VALID_TAB_SET = new Set<string>(CANONICAL_DASHBOARD_TABS);

export function isValidDashboardTab(value: unknown): value is DashboardTab {
  return typeof value === 'string' && VALID_TAB_SET.has(value);
}

/**
 * Extracts a valid DashboardTab from URL search (`?tab=analytics`) or hash (`#tab=analytics`).
 */
export function parseTabFromUrl(search: string = '', hash: string = ''): DashboardTab | null {
  try {
    if (search) {
      const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
      const fromQuery = params.get('tab')?.trim().toLowerCase();
      if (isValidDashboardTab(fromQuery)) {
        return fromQuery;
      }
    }
    if (hash) {
      const cleanHash = hash.replace(/^#\/?/, '');
      if (cleanHash.startsWith('tab=')) {
        const fromHash = cleanHash.slice(4).split('&')[0]?.trim().toLowerCase();
        if (isValidDashboardTab(fromHash)) {
          return fromHash;
        }
      } else if (isValidDashboardTab(cleanHash.toLowerCase())) {
        return cleanHash.toLowerCase() as DashboardTab;
      }
    }
  } catch {
    // Ignore malformed query strings
  }
  return null;
}

/**
 * Resolves the safe active tab for the current user's experience tier and role.
 * Unknown or restricted tabs fall back cleanly to `'overview'`.
 */
export function resolveAccessibleTab(
  requestedTab: unknown,
  tier: ExperienceTier | string | null | undefined,
  role: UserRole | string | null | undefined
): DashboardTab {
  if (!isValidDashboardTab(requestedTab)) {
    return 'overview';
  }
  return isTabAvailableForUser(requestedTab, tier, role) ? requestedTab : 'overview';
}

/**
 * Builds the updated query string for a tab while preserving unrelated query parameters
 * (e.g. OAuth callbacks or filters). Omits `tab` when returning to `'overview'`.
 */
export function buildTabUrlSearch(currentSearch: string, tab: DashboardTab): string {
  const params = new URLSearchParams(currentSearch.startsWith('?') ? currentSearch.slice(1) : currentSearch);
  if (tab === 'overview') {
    params.delete('tab');
  } else {
    params.set('tab', tab);
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}
