/**
 * TrueSpend Canonical Budget Allocation & Progress Engine (Pure Domain Module)
 *
 * Strictly platform-agnostic (zero React, Express, DB, or DOM dependencies).
 * Single source of truth used across:
 * - BudgetsTab (allocation progress bars, Routine vs Combined insights, period comparison)
 * - SPEX AI Copilot (`aiContext.ts` — full current + historical period budget progress)
 * - Notifications (`useDashboardData.ts` & `NotificationSnapshotService.ts`)
 * - GoalsTab (true active-period budget surplus)
 * - Wishlist Engine (`wishlistEngine.ts` — payday-cycle-aware category budget caps)
 * - CoreAuditService (financial rule `budget_pace_crossed` checks)
 */

import type { CategoryBudget, FinancialContext, Transaction } from '../../../types/index.js';
import { normalizeCategory } from '../../../lib/categories.js';
import {
  computeFourPillarBreakdown,
  getCategoryPillar,
  getCategorySpending,
  getProjectContextIds,
  isInMonth,
  isInvestmentCategory,
  isSavingsRetentionCategory,
  isWealthAllocationCategory,
  monthLabel,
  netExpenseOf,
  type FinancialPillar,
  type FourPillarBreakdown,
} from '../../../lib/finance.js';
import {
  financialPeriodLabel,
  getCurrentFinancialMonth,
  getFinancialMonthBounds,
  getFinancialPeriods,
  getPreviousFinancialMonth,
  type FinancialMonthRef,
  type FinancialPeriod,
  type PayrollLike,
} from '../../../lib/financialMonth.js';

export type BudgetScopeMode = 'routine' | 'combined';

export type CategoryBudgetHealthStatus =
  | 'over'
  | 'at_risk'
  | 'on_track'
  | 'underused'
  | 'unbudgeted'
  | 'target_met'
  | 'in_progress';

export interface ResolvedBudgetPeriod {
  year: number;
  month: number;
  label: string;
  dateRangeLabel: string | null;
  startDate: string;
  endDate: string;
  isCurrentPeriod: boolean;
  isPaydayCycle: boolean;
  elapsedDays: number;
  totalDays: number;
  daysRemaining: number;
  elapsedPct: number;
  period: FinancialPeriod | null;
}

export interface CategoryBudgetProgressItem {
  category: string;
  pillar: FinancialPillar;
  isWealth: boolean;
  isSavings: boolean;
  isInvestment: boolean;
  baseBudget: number;
  rolloverAmount: number;
  allocated: number;
  spent: number;
  remaining: number;
  pctUsed: number;
  /** Difference between % of budget used and % of financial period elapsed. Positive = pacing faster than time. */
  paceDeltaPct: number;
  status: CategoryBudgetHealthStatus;
  txCount: number;
}

export interface PeriodBudgetReport {
  period: ResolvedBudgetPeriod;
  scope: BudgetScopeMode;
  fourPillar: FourPillarBreakdown;

  // Allocation & income totals
  periodIncome: number;
  totalAllocated: number;
  allocatedPctOfIncome: number;
  unallocatedIncome: number;
  overAllocatedBy: number;

  // Living vs Wealth breakdown
  livingAllocated: number;
  livingSpent: number;
  livingRemaining: number;
  livingPctUsed: number;

  obligationsAllocated: number;
  obligationsSpent: number;
  obligationsPctUsed: number;

  myselfAllocated: number;
  myselfSpent: number;
  myselfPctUsed: number;

  wealthAllocated: number;
  savingsAllocated: number;
  savingsActual: number;
  savingsPctOfTarget: number;
  investmentsAllocated: number;
  investmentsActual: number;
  investmentsPctOfTarget: number;

  // Routine vs Combined exact delta
  routineLivingSpent: number;
  combinedLivingSpent: number;
  projectExcludedSpent: number;
  routineLivingPctUsed: number;
  combinedLivingPctUsed: number;

  // Pacing & projection
  projectedLivingSpend: number;
  projectedVarianceVsCap: number; // positive = projected over cap, negative = projected under cap
  safeDailyBurnRemaining: number;
  avgDailyLivingSpend: number;

  // Unbudgeted spending (categories with spending > 0 and no cap set)
  unbudgetedSpent: number;
  unbudgetedCategories: CategoryBudgetProgressItem[];

  // Per-category breakdown & curated spotlights
  categories: CategoryBudgetProgressItem[];
  livingCategories: CategoryBudgetProgressItem[];
  wealthCategories: CategoryBudgetProgressItem[];
  overCapCategories: CategoryBudgetProgressItem[];
  pacingAheadCategories: CategoryBudgetProgressItem[];
  bestControlledCategory: CategoryBudgetProgressItem | null;
  biggestAllocationCategory: CategoryBudgetProgressItem | null;
  budgetedCategoryCount: number;
  onTrackCategoryCount: number;
}

export interface BudgetPeriodDelta {
  previousPeriodLabel: string;
  previousYear: number;
  previousMonth: number;
  allocatedDeltaMad: number;
  livingSpentDeltaMad: number;
  livingPctUsedDeltaPts: number;
  retainedSavedDeltaMad: number;
  previousTotalAllocated: number;
  previousLivingAllocated: number;
  previousLivingSpent: number;
  previousLivingPctUsed: number;
  previousRetainedSaved: number;
}

export interface HistoricalBudgetPeriodSummary {
  year: number;
  month: number;
  label: string;
  dateRangeLabel: string | null;
  isCurrent: boolean;
  periodIncome: number;
  totalAllocated: number;
  livingAllocated: number;
  livingSpent: number;
  livingPctUsed: number;
  unbudgetedSpent: number;
  projectExcludedSpent: number;
  retainedSaved: number;
  overCapCount: number;
  budgetedCategoryCount: number;
  onTrackCategoryCount: number;
}

export interface BudgetHistoryOverview {
  current: PeriodBudgetReport;
  previousDelta: BudgetPeriodDelta | null;
  historicalPeriods: HistoricalBudgetPeriodSummary[];
}

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortDate(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function startOfDayLocal(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

/**
 * Resolves the canonical active financial period for budgets, using consecutive payrolls
 * (payday-to-payday) when configured, and falling back to calendar month cleanly.
 */
export function resolveActiveBudgetPeriod(
  payrolls: PayrollLike[] = [],
  now: Date = new Date(),
  preferredPaydayDay?: number | null
): ResolvedBudgetPeriod {
  const currentFm = getCurrentFinancialMonth(payrolls, now, preferredPaydayDay);
  const year = currentFm ? currentFm.year : now.getFullYear();
  const month = currentFm ? currentFm.month : now.getMonth() + 1;
  return resolveBudgetPeriodForRef(year, month, payrolls, now, preferredPaydayDay);
}

/**
 * Resolves period bounds, day counters, and labels for any specific `(year, month)` reference.
 */
export function resolveBudgetPeriodForRef(
  year: number,
  month: number,
  payrolls: PayrollLike[] = [],
  now: Date = new Date(),
  preferredPaydayDay?: number | null
): ResolvedBudgetPeriod {
  const periods = getFinancialPeriods(payrolls, {
    includeProjectedCurrent: true,
    preferredPaydayDay,
    now,
  });
  const matchedPeriod = periods.find((p) => p.year === year && p.month === month) ?? null;
  const currentFm = getCurrentFinancialMonth(payrolls, now, preferredPaydayDay);
  const isCurrentPeriod = currentFm
    ? currentFm.year === year && currentFm.month === month
    : now.getFullYear() === year && now.getMonth() + 1 === month;

  const bounds =
    matchedPeriod ??
    getFinancialMonthBounds(payrolls, year, month, preferredPaydayDay) ?? {
      start: new Date(year, month - 1, 1, 0, 0, 0, 0),
      end: new Date(year, month, 0, 23, 59, 59, 999),
    };

  const startDay = startOfDayLocal(bounds.start);
  const endDay = startOfDayLocal(bounds.end);
  const today = startOfDayLocal(now);

  const totalDays = Math.max(1, Math.round((endDay.getTime() - startDay.getTime()) / 86_400_000) + 1);

  let elapsedDays: number;
  if (today.getTime() < startDay.getTime()) {
    elapsedDays = 0;
  } else if (today.getTime() > endDay.getTime()) {
    elapsedDays = totalDays;
  } else {
    elapsedDays = Math.max(1, Math.round((today.getTime() - startDay.getTime()) / 86_400_000) + 1);
  }

  const daysRemaining = Math.max(0, totalDays - elapsedDays);
  const elapsedPct = round2(Math.min(100, Math.max(0, (elapsedDays / totalDays) * 100)));

  const dateRangeLabel = matchedPeriod
    ? financialPeriodLabel(matchedPeriod)
    : `${formatShortDate(bounds.start)} – ${formatShortDate(bounds.end)}`;

  return {
    year,
    month,
    label: monthLabel(year, month),
    dateRangeLabel,
    startDate: toIsoDate(bounds.start),
    endDate: toIsoDate(bounds.end),
    isCurrentPeriod,
    isPaydayCycle: Boolean(matchedPeriod),
    elapsedDays,
    totalDays,
    daysRemaining,
    elapsedPct,
    period: matchedPeriod,
  };
}

/**
 * Helper to compute the effective cap of a budget row (base amount + optional rollover).
 */
export function getEffectiveBudgetAmount(
  budget: Pick<CategoryBudget, 'amount' | 'rolloverEnabled' | 'rolloverAmount'> | undefined | null
): { baseBudget: number; rolloverAmount: number; effective: number } {
  if (!budget) return { baseBudget: 0, rolloverAmount: 0, effective: 0 };
  const baseBudget = Math.max(0, Number.parseFloat(String(budget.amount || '0')) || 0);
  const rolloverAmount = budget.rolloverEnabled
    ? Math.max(0, Number.parseFloat(String(budget.rolloverAmount || '0')) || 0)
    : 0;
  return {
    baseBudget: round2(baseBudget),
    rolloverAmount: round2(rolloverAmount),
    effective: round2(baseBudget + rolloverAmount),
  };
}

/**
 * Computes the complete, reconciled budget allocation & progress report for a given financial period.
 * Computes BOTH Routine Monthly (project-isolated) and Combined totals so every consumer
 * gets exact visibility into allocations, progress, unbudgeted spend, and pacing.
 */
export function computePeriodBudgetReport(params: {
  budgets: readonly CategoryBudget[];
  transactions: readonly Transaction[];
  payrolls?: PayrollLike[];
  wallets?: Array<{ id: string; type?: string }>;
  contexts?: Array<Pick<FinancialContext, 'id' | 'type'>>;
  year?: number;
  month?: number;
  scope?: BudgetScopeMode;
  now?: Date;
  preferredPaydayDay?: number | null;
}): PeriodBudgetReport {
  const {
    budgets = [],
    transactions = [],
    payrolls = [],
    wallets,
    contexts = [],
    scope = 'routine',
    now = new Date(),
    preferredPaydayDay = null,
  } = params;

  const resolvedPeriod =
    params.year !== undefined && params.month !== undefined
      ? resolveBudgetPeriodForRef(params.year, params.month, payrolls, now, preferredPaydayDay)
      : resolveActiveBudgetPeriod(payrolls, now, preferredPaydayDay);

  const { year, month, isCurrentPeriod, elapsedDays, totalDays, daysRemaining, elapsedPct } =
    resolvedPeriod;

  const projectContextIds = getProjectContextIds(contexts);
  const excludeForRoutine = projectContextIds.size > 0 ? projectContextIds : undefined;
  const activeExcludeIds = scope === 'routine' ? excludeForRoutine : undefined;

  const txArray = transactions as Transaction[];
  const budgetArray = budgets as CategoryBudget[];

  const routineFourPillar = computeFourPillarBreakdown({
    transactions: txArray,
    budgets: budgetArray,
    year,
    month,
    payrolls,
    wallets,
    isCurrentMonth: isCurrentPeriod,
    excludeContextIds: excludeForRoutine,
  });

  const combinedFourPillar =
    excludeForRoutine !== undefined
      ? computeFourPillarBreakdown({
          transactions: txArray,
          budgets: budgetArray,
          year,
          month,
          payrolls,
          wallets,
          isCurrentMonth: isCurrentPeriod,
          excludeContextIds: undefined,
        })
      : routineFourPillar;

  const fourPillar = scope === 'routine' ? routineFourPillar : combinedFourPillar;

  // Map normalized category -> summed budget (with rollover support)
  const periodBudgetRows = budgetArray.filter((b) => b.year === year && b.month === month);
  const budgetByCat = new Map<
    string,
    { baseBudget: number; rolloverAmount: number; allocated: number }
  >();

  for (const row of periodBudgetRows) {
    const norm = normalizeCategory(row.category);
    if (!norm) continue;
    const { baseBudget, rolloverAmount, effective } = getEffectiveBudgetAmount(row);
    const prev = budgetByCat.get(norm) || { baseBudget: 0, rolloverAmount: 0, allocated: 0 };
    budgetByCat.set(norm, {
      baseBudget: round2(prev.baseBudget + baseBudget),
      rolloverAmount: round2(prev.rolloverAmount + rolloverAmount),
      allocated: round2(prev.allocated + effective),
    });
  }

  // Count period transactions per normalized category & discover any active spend categories
  const txCountByCat = new Map<string, number>();
  const discoveredCategories = new Set<string>(budgetByCat.keys());

  for (const tx of txArray) {
    if (!isInMonth(tx, year, month, payrolls)) continue;
    if (
      activeExcludeIds &&
      tx.type === 'Expense' &&
      tx.contextId &&
      activeExcludeIds.has(tx.contextId)
    ) {
      continue;
    }

    let normCat: string | null = null;
    if (tx.type === 'Expense') {
      if (netExpenseOf(tx) <= 0) continue;
      normCat = normalizeCategory(tx.category) || 'Uncategorized';
    } else if (tx.type === 'Debt Repayment') {
      normCat = '💳 Debt & Obligations';
    } else if (tx.type === 'Transfer' && wallets && tx.destinationWalletId) {
      const dest = wallets.find((w) => w.id === tx.destinationWalletId);
      const destType = dest?.type?.toLowerCase();
      if (destType === 'investment') normCat = '📈 Investments';
      else if (destType === 'savings') normCat = '🛟 Emergency & goals Fund';
    }

    if (normCat) {
      discoveredCategories.add(normCat);
      txCountByCat.set(normCat, (txCountByCat.get(normCat) || 0) + 1);
    }
  }

  if (fourPillar.effectiveSavedForBudget > 0 || fourPillar.liveRetainedInBank > 0) {
    discoveredCategories.add('🛟 Emergency & goals Fund');
  }

  // Build per-category progress entries
  const categories: CategoryBudgetProgressItem[] = [];

  for (const cat of discoveredCategories) {
    const budgetInfo = budgetByCat.get(cat) || { baseBudget: 0, rolloverAmount: 0, allocated: 0 };
    const isSavings = isSavingsRetentionCategory(cat);
    const isInvestment = isInvestmentCategory(cat);
    const isWealth = isWealthAllocationCategory(cat);
    const pillar = getCategoryPillar(cat);

    const spent = round2(
      isSavings
        ? fourPillar.effectiveSavedForBudget
        : getCategorySpending(txArray, cat, year, month, payrolls, wallets, activeExcludeIds)
    );

    if (budgetInfo.allocated <= 0 && spent <= 0) continue;

    const remaining = round2(budgetInfo.allocated - spent);
    const pctUsed =
      budgetInfo.allocated > 0
        ? round2((spent / budgetInfo.allocated) * 100)
        : spent > 0
        ? 100
        : 0;
    const paceDeltaPct = budgetInfo.allocated > 0 ? round2(pctUsed - elapsedPct) : 0;

    let status: CategoryBudgetHealthStatus;
    if (isWealth) {
      if (budgetInfo.allocated <= 0) {
        status = 'in_progress';
      } else if (spent >= budgetInfo.allocated) {
        status = 'target_met';
      } else {
        status = 'in_progress';
      }
    } else if (budgetInfo.allocated <= 0) {
      status = 'unbudgeted';
    } else if (spent > budgetInfo.allocated) {
      status = 'over';
    } else if (pctUsed >= 80 || (isCurrentPeriod && elapsedDays >= 3 && paceDeltaPct > 15)) {
      status = 'at_risk';
    } else if (pctUsed < Math.max(25, elapsedPct * 0.5)) {
      status = 'underused';
    } else {
      status = 'on_track';
    }

    categories.push({
      category: cat,
      pillar,
      isWealth,
      isSavings,
      isInvestment,
      baseBudget: budgetInfo.baseBudget,
      rolloverAmount: budgetInfo.rolloverAmount,
      allocated: budgetInfo.allocated,
      spent,
      remaining,
      pctUsed,
      paceDeltaPct,
      status,
      txCount: txCountByCat.get(cat) || 0,
    });
  }

  categories.sort((a, b) => {
    // Living categories first, then highest % used or allocated
    if (a.isWealth !== b.isWealth) return a.isWealth ? 1 : -1;
    return b.allocated - a.allocated || b.spent - a.spent;
  });

  const livingCategories = categories.filter((c) => !c.isWealth);
  const wealthCategories = categories.filter((c) => c.isWealth);

  const obligationsAllocated = round2(
    livingCategories
      .filter((c) => c.pillar === 'obligations')
      .reduce((s, c) => s + c.allocated, 0)
  );
  const myselfAllocated = round2(
    livingCategories
      .filter((c) => c.pillar === 'myself')
      .reduce((s, c) => s + c.allocated, 0)
  );
  const livingAllocated = round2(obligationsAllocated + myselfAllocated);

  const savingsAllocated = round2(
    wealthCategories.filter((c) => c.isSavings).reduce((s, c) => s + c.allocated, 0)
  );
  const investmentsAllocated = round2(
    wealthCategories.filter((c) => c.isInvestment).reduce((s, c) => s + c.allocated, 0)
  );
  const wealthAllocated = round2(savingsAllocated + investmentsAllocated);
  const totalAllocated = round2(livingAllocated + wealthAllocated);

  const periodIncome = round2(fourPillar.periodIncome);
  const allocatedPctOfIncome =
    periodIncome > 0 ? round2((totalAllocated / periodIncome) * 100) : 0;
  const unallocatedIncome = periodIncome > 0 ? round2(Math.max(0, periodIncome - totalAllocated)) : 0;
  const overAllocatedBy = periodIncome > 0 ? round2(Math.max(0, totalAllocated - periodIncome)) : 0;

  const obligationsSpent = round2(fourPillar.spentOnObligations);
  const myselfSpent = round2(fourPillar.spentOnMyself);
  const livingSpent = round2(fourPillar.totalLivingSpent);
  const livingRemaining = round2(livingAllocated - livingSpent);
  const livingPctUsed = livingAllocated > 0 ? round2((livingSpent / livingAllocated) * 100) : 0;

  const obligationsPctUsed =
    obligationsAllocated > 0 ? round2((obligationsSpent / obligationsAllocated) * 100) : 0;
  const myselfPctUsed =
    myselfAllocated > 0 ? round2((myselfSpent / myselfAllocated) * 100) : 0;

  const savingsActual = round2(fourPillar.totalActualRetainedAndSaved);
  const savingsPctOfTarget =
    savingsAllocated > 0 ? round2((savingsActual / savingsAllocated) * 100) : 0;
  const investmentsActual = round2(fourPillar.investedAmount);
  const investmentsPctOfTarget =
    investmentsAllocated > 0 ? round2((investmentsActual / investmentsAllocated) * 100) : 0;

  const routineLivingSpent = round2(routineFourPillar.totalLivingSpent);
  const combinedLivingSpent = round2(combinedFourPillar.totalLivingSpent);
  const projectExcludedSpent = round2(routineFourPillar.excludedProjectSpent);
  const routineLivingPctUsed =
    livingAllocated > 0 ? round2((routineLivingSpent / livingAllocated) * 100) : 0;
  const combinedLivingPctUsed =
    livingAllocated > 0 ? round2((combinedLivingSpent / livingAllocated) * 100) : 0;

  const avgDailyLivingSpend = elapsedDays > 0 ? round2(livingSpent / elapsedDays) : 0;
  const projectedLivingSpend =
    isCurrentPeriod && elapsedDays > 0
      ? round2((livingSpent / elapsedDays) * totalDays)
      : livingSpent;
  const projectedVarianceVsCap =
    livingAllocated > 0 ? round2(projectedLivingSpend - livingAllocated) : 0;
  const safeDailyBurnRemaining =
    daysRemaining > 0 && livingRemaining > 0 ? round2(livingRemaining / daysRemaining) : 0;

  const unbudgetedCategories = livingCategories
    .filter((c) => c.allocated <= 0 && c.spent > 0)
    .sort((a, b) => b.spent - a.spent);
  const unbudgetedSpent = round2(unbudgetedCategories.reduce((s, c) => s + c.spent, 0));

  const budgetedLiving = livingCategories.filter((c) => c.allocated > 0);
  const overCapCategories = budgetedLiving
    .filter((c) => c.spent > c.allocated)
    .sort((a, b) => b.spent - b.allocated - (a.spent - a.allocated));

  const pacingAheadCategories = budgetedLiving
    .filter((c) => c.spent <= c.allocated && c.paceDeltaPct >= 10 && c.pctUsed >= 35)
    .sort((a, b) => b.paceDeltaPct - a.paceDeltaPct);

  const bestControlledCategory =
    budgetedLiving
      .filter((c) => c.allocated >= 100 && c.spent <= c.allocated)
      .sort((a, b) => a.pctUsed - b.pctUsed || b.remaining - a.remaining)[0] ?? null;

  const biggestAllocationCategory =
    [...budgetedLiving].sort((a, b) => b.allocated - a.allocated)[0] ?? null;

  const onTrackCategoryCount = budgetedLiving.filter((c) => c.spent <= c.allocated).length;

  return {
    period: resolvedPeriod,
    scope,
    fourPillar,
    periodIncome,
    totalAllocated,
    allocatedPctOfIncome,
    unallocatedIncome,
    overAllocatedBy,
    livingAllocated,
    livingSpent,
    livingRemaining,
    livingPctUsed,
    obligationsAllocated,
    obligationsSpent,
    obligationsPctUsed,
    myselfAllocated,
    myselfSpent,
    myselfPctUsed,
    wealthAllocated,
    savingsAllocated,
    savingsActual,
    savingsPctOfTarget,
    investmentsAllocated,
    investmentsActual,
    investmentsPctOfTarget,
    routineLivingSpent,
    combinedLivingSpent,
    projectExcludedSpent,
    routineLivingPctUsed,
    combinedLivingPctUsed,
    projectedLivingSpend,
    projectedVarianceVsCap,
    safeDailyBurnRemaining,
    avgDailyLivingSpend,
    unbudgetedSpent,
    unbudgetedCategories,
    categories,
    livingCategories,
    wealthCategories,
    overCapCategories,
    pacingAheadCategories,
    bestControlledCategory,
    biggestAllocationCategory,
    budgetedCategoryCount: budgetedLiving.length,
    onTrackCategoryCount,
  };
}

function getPreviousMonthRef(ref: FinancialMonthRef, payrolls: PayrollLike[]): FinancialMonthRef {
  const prevPeriod = getPreviousFinancialMonth(payrolls, ref);
  if (prevPeriod) return { year: prevPeriod.year, month: prevPeriod.month };
  const d = new Date(Date.UTC(ref.year, ref.month - 2, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/**
 * Computes the active (or selected) period budget report PLUS previous-period comparison
 * and multi-period historical budget adherence summaries (up to `maxHistoryPeriods` periods).
 */
export function computeBudgetHistoryOverview(params: {
  budgets: readonly CategoryBudget[];
  transactions: readonly Transaction[];
  payrolls?: PayrollLike[];
  wallets?: Array<{ id: string; type?: string }>;
  contexts?: Array<Pick<FinancialContext, 'id' | 'type'>>;
  year?: number;
  month?: number;
  scope?: BudgetScopeMode;
  now?: Date;
  preferredPaydayDay?: number | null;
  maxHistoryPeriods?: number;
}): BudgetHistoryOverview {
  const {
    budgets = [],
    transactions = [],
    payrolls = [],
    wallets,
    contexts = [],
    scope = 'routine',
    now = new Date(),
    preferredPaydayDay = null,
    maxHistoryPeriods = 6,
  } = params;

  const current = computePeriodBudgetReport({
    budgets,
    transactions,
    payrolls,
    wallets,
    contexts,
    year: params.year,
    month: params.month,
    scope,
    now,
    preferredPaydayDay,
  });

  // Previous period delta
  const prevRef = getPreviousMonthRef(
    { year: current.period.year, month: current.period.month },
    payrolls
  );
  const prevReport = computePeriodBudgetReport({
    budgets,
    transactions,
    payrolls,
    wallets,
    contexts,
    year: prevRef.year,
    month: prevRef.month,
    scope,
    now,
    preferredPaydayDay,
  });

  const hasPreviousData =
    prevReport.totalAllocated > 0 || prevReport.livingSpent > 0 || prevReport.periodIncome > 0;

  const previousDelta: BudgetPeriodDelta | null = hasPreviousData
    ? {
        previousPeriodLabel: prevReport.period.label,
        previousYear: prevReport.period.year,
        previousMonth: prevReport.period.month,
        allocatedDeltaMad: round2(current.totalAllocated - prevReport.totalAllocated),
        livingSpentDeltaMad: round2(current.livingSpent - prevReport.livingSpent),
        livingPctUsedDeltaPts: round2(current.livingPctUsed - prevReport.livingPctUsed),
        retainedSavedDeltaMad: round2(current.savingsActual - prevReport.savingsActual),
        previousTotalAllocated: prevReport.totalAllocated,
        previousLivingAllocated: prevReport.livingAllocated,
        previousLivingSpent: prevReport.livingSpent,
        previousLivingPctUsed: prevReport.livingPctUsed,
        previousRetainedSaved: prevReport.savingsActual,
      }
    : null;

  // Gather distinct candidate periods (from configured payroll periods + budget rows, newest first)
  const refKey = (r: FinancialMonthRef) => r.year * 100 + r.month;
  const candidateMap = new Map<number, FinancialMonthRef>();
  const currentRef: FinancialMonthRef = { year: current.period.year, month: current.period.month };
  candidateMap.set(refKey(currentRef), currentRef);

  const periods = getFinancialPeriods(payrolls, {
    includeProjectedCurrent: true,
    preferredPaydayDay,
    now,
  });
  for (const p of periods) {
    if (refKey(p) <= refKey(currentRef)) {
      candidateMap.set(refKey(p), { year: p.year, month: p.month });
    }
  }
  for (const b of budgets) {
    if (refKey(b) <= refKey(currentRef)) {
      candidateMap.set(refKey(b), { year: b.year, month: b.month });
    }
  }

  const orderedRefs = Array.from(candidateMap.entries())
    .sort((a, b) => b[0] - a[0])
    .slice(0, maxHistoryPeriods)
    .map(([, ref]) => ref);

  const historicalPeriods: HistoricalBudgetPeriodSummary[] = orderedRefs.map((ref) => {
    const rep =
      ref.year === current.period.year && ref.month === current.period.month
        ? current
        : ref.year === prevReport.period.year && ref.month === prevReport.period.month
        ? prevReport
        : computePeriodBudgetReport({
            budgets,
            transactions,
            payrolls,
            wallets,
            contexts,
            year: ref.year,
            month: ref.month,
            scope,
            now,
            preferredPaydayDay,
          });

    return {
      year: rep.period.year,
      month: rep.period.month,
      label: rep.period.label,
      dateRangeLabel: rep.period.dateRangeLabel,
      isCurrent: rep.period.isCurrentPeriod,
      periodIncome: rep.periodIncome,
      totalAllocated: rep.totalAllocated,
      livingAllocated: rep.livingAllocated,
      livingSpent: rep.livingSpent,
      livingPctUsed: rep.livingPctUsed,
      unbudgetedSpent: rep.unbudgetedSpent,
      projectExcludedSpent: rep.projectExcludedSpent,
      retainedSaved: rep.savingsActual,
      overCapCount: rep.overCapCategories.length,
      budgetedCategoryCount: rep.budgetedCategoryCount,
      onTrackCategoryCount: rep.onTrackCategoryCount,
    };
  });

  return {
    current,
    previousDelta,
    historicalPeriods,
  };
}
