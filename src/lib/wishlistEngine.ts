import type {
  CategoryBudget,
  Goal,
  KPI,
  Transaction,
  WishlistBundle,
  WishlistItem,
  WishlistPricePoint,
  WishlistPriority,
} from '../types/index.js';
import { isInMonth, netExpenseOf } from './finance.js';
import { normalizeCategory } from './categories.js';
import { getCurrentFinancialMonth, type PayrollLike } from './financialMonth.js';

export type WishlistAffordabilityVerdict =
  | 'ready_safe'
  | 'cooling_off'
  | 'budget_warning'
  | 'wait_payday'
  | 'impacts_buffer';

export interface CoolingOffEvaluation {
  isLocked: boolean;
  unlocked: boolean;
  remainingMs: number;
  remainingHours: number;
  remainingLabel: string | null;
  coolingOffUntil: string | null;
}

export interface PriceWatchEvaluation {
  currentPrice: number;
  initialPrice: number;
  targetPrice: number | null;
  deltaFromInitial: number;
  deltaPercent: number;
  hasPriceDrop: boolean;
  hasPriceIncrease: boolean;
  atOrBelowTarget: boolean;
  distanceToTarget: number;
  lowestObserved: number;
  highestObserved: number;
}

export interface WishlistAffordabilityEvaluation {
  verdict: WishlistAffordabilityVerdict;
  verdictLabel: string;
  verdictDetail: string;
  outlayMad: number;
  goalCoveredMad: number;
  outOfPocketAfterGoalMad: number;
  beforeSafeToSpendMad: number;
  afterSafeToSpendMad: number;
  afterSafeToSpendWithGoalMad: number;
  beforeDailyAllowanceMad: number;
  afterDailyAllowanceMad: number;
  breachesEmergencyBuffer: boolean;
  categoryCapMad: number | null;
  categorySpentMad: number;
  categoryRemainingBeforeMad: number | null;
  categoryRemainingAfterMad: number | null;
  exceedsCategoryBudget: boolean;
  shareOfSafeToSpendPct: number;
  suggestedBuyWindow: string;
}

export interface WishlistBundleEvaluation {
  bundle: WishlistBundle;
  activeItems: WishlistItem[];
  purchasedItems: WishlistItem[];
  totalActiveMad: number;
  totalPurchasedMad: number;
  lockedItemsCount: number;
  affordability: WishlistAffordabilityEvaluation;
}

export interface WishlistSummaryMetrics {
  activeCount: number;
  activeTotalMad: number;
  readySafeCount: number;
  readySafeTotalMad: number;
  coolingOffCount: number;
  coolingOffTotalMad: number;
  constrainedCount: number;
  priceDropsCount: number;
  atTargetCount: number;
  goalFundedCount: number;
  totalGoalEarmarkedMad: number;
  purchasedCount: number;
  purchasedPlannedMad: number;
  purchasedActualMad: number;
  netSavedVsPlanMad: number;
  archivedCount: number;
  avoidedImpulseSpendMad: number;
  activeBundleCount: number;
  safeToSpendAfterAllActiveMad: number;
}

const VALID_PRIORITIES = new Set<WishlistPriority>(['essential', 'high', 'medium', 'someday']);

const round2 = (n: number): number =>
  Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;

export function parsePriceHistory(raw: unknown): WishlistPricePoint[] {
  if (Array.isArray(raw)) {
    return raw
      .map((entry: any) => ({
        price: Number(entry?.price ?? 0),
        recordedAt: String(entry?.recordedAt || new Date().toISOString()),
        note: entry?.note ? String(entry.note) : null,
      }))
      .filter((entry) => Number.isFinite(entry.price) && entry.price >= 0);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      return parsePriceHistory(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  return [];
}

export function evaluateCoolingOffStatus(
  item: Pick<WishlistItem, 'status' | 'coolingOffUntil' | 'coolingOffHours'>,
  nowMs: number = Date.now(),
): CoolingOffEvaluation {
  if (item.status === 'purchased' || item.status === 'archived') {
    return {
      isLocked: false,
      unlocked: true,
      remainingMs: 0,
      remainingHours: 0,
      remainingLabel: null,
      coolingOffUntil: item.coolingOffUntil ?? null,
    };
  }

  if (!item.coolingOffUntil) {
    return {
      isLocked: false,
      unlocked: true,
      remainingMs: 0,
      remainingHours: 0,
      remainingLabel: null,
      coolingOffUntil: null,
    };
  }

  const untilMs = new Date(item.coolingOffUntil).getTime();
  if (!Number.isFinite(untilMs) || untilMs <= nowMs) {
    return {
      isLocked: false,
      unlocked: true,
      remainingMs: 0,
      remainingHours: 0,
      remainingLabel: null,
      coolingOffUntil: item.coolingOffUntil,
    };
  }

  const remainingMs = untilMs - nowMs;
  const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  const remainingHours = Math.ceil(remainingMs / 3_600_000);
  const days = Math.floor(remainingMs / 86_400_000);
  const hours = Math.floor((remainingMs % 86_400_000) / 3_600_000);
  const mins = Math.max(1, Math.floor((remainingMs % 3_600_000) / 60_000));

  let remainingLabel = `${remainingMinutes}m left`;
  if (days >= 1) {
    remainingLabel = hours > 0 ? `${days}d ${hours}h left` : `${days}d left`;
  } else if (remainingHours >= 1) {
    remainingLabel = `${Math.floor(remainingMs / 3_600_000)}h left`;
  } else {
    remainingLabel = `${mins}m left`;
  }

  return {
    isLocked: true,
    unlocked: false,
    remainingMs,
    remainingHours,
    remainingLabel,
    coolingOffUntil: item.coolingOffUntil,
  };
}

export function evaluatePriceWatch(
  item: Pick<WishlistItem, 'estimatedPrice' | 'initialPrice' | 'targetPrice' | 'priceHistory'>,
): PriceWatchEvaluation {
  const currentPrice = round2(Math.max(0, Number(item.estimatedPrice || 0)));
  const initialPrice = round2(
    Math.max(0, Number(item.initialPrice ?? item.estimatedPrice ?? 0)),
  );
  const rawTarget =
    item.targetPrice !== null && item.targetPrice !== undefined
      ? Number(item.targetPrice)
      : null;
  const targetPrice =
    rawTarget !== null && Number.isFinite(rawTarget) && rawTarget > 0
      ? round2(rawTarget)
      : null;

  const deltaFromInitial = round2(currentPrice - initialPrice);
  const deltaPercent =
    initialPrice > 0 ? round2((deltaFromInitial / initialPrice) * 100) : 0;
  const hasPriceDrop = deltaFromInitial < -0.009;
  const hasPriceIncrease = deltaFromInitial > 0.009;
  const atOrBelowTarget = targetPrice !== null && currentPrice <= targetPrice + 0.001;
  const distanceToTarget =
    targetPrice !== null ? round2(Math.max(0, currentPrice - targetPrice)) : 0;

  const observed = [
    currentPrice,
    initialPrice,
    ...parsePriceHistory(item.priceHistory).map((p) => p.price),
  ].filter((n) => Number.isFinite(n) && n > 0);

  const lowestObserved = observed.length > 0 ? round2(Math.min(...observed)) : currentPrice;
  const highestObserved = observed.length > 0 ? round2(Math.max(...observed)) : currentPrice;

  return {
    currentPrice,
    initialPrice,
    targetPrice,
    deltaFromInitial,
    deltaPercent,
    hasPriceDrop,
    hasPriceIncrease,
    atOrBelowTarget,
    distanceToTarget,
    lowestObserved,
    highestObserved,
  };
}

function resolveWishlistPeriod(
  nowMs: number,
  payrolls?: readonly PayrollLike[],
  preferredPaydayDay?: number | null,
): { year: number; month: number; usePayday: boolean } {
  const ref = new Date(nowMs);
  if ((payrolls && payrolls.length > 0) || (preferredPaydayDay && preferredPaydayDay >= 1)) {
    const active = getCurrentFinancialMonth([...(payrolls || [])], ref, preferredPaydayDay ?? null);
    if (active) {
      return { year: active.year, month: active.month, usePayday: true };
    }
  }
  return {
    year: ref.getUTCFullYear(),
    month: ref.getUTCMonth() + 1,
    usePayday: false,
  };
}

export function computeCategorySpentThisMonth(
  transactions: readonly Transaction[],
  category: string,
  nowMs: number = Date.now(),
  payrolls?: readonly PayrollLike[],
  preferredPaydayDay?: number | null,
): number {
  const normTarget = normalizeCategory(category);
  if (!normTarget) return 0;
  const { year, month, usePayday } = resolveWishlistPeriod(nowMs, payrolls, preferredPaydayDay);

  let total = 0;
  for (const tx of transactions) {
    if (tx.type !== 'Expense') continue;
    const d = new Date(tx.createdAt);
    if (Number.isNaN(d.getTime())) continue;
    if (usePayday) {
      if (!isInMonth(tx, year, month, [...(payrolls || [])])) continue;
    } else {
      if (d.getUTCFullYear() !== year || d.getUTCMonth() + 1 !== month) continue;
    }
    if (normalizeCategory(tx.category) !== normTarget) continue;
    total += netExpenseOf(tx);
  }
  return round2(total);
}

export function getActiveCategoryBudgetCap(
  budgets: readonly CategoryBudget[],
  category: string,
  nowMs: number = Date.now(),
  payrolls?: readonly PayrollLike[],
  preferredPaydayDay?: number | null,
): number | null {
  const normTarget = normalizeCategory(category);
  if (!normTarget) return null;
  const { year, month } = resolveWishlistPeriod(nowMs, payrolls, preferredPaydayDay);

  const match = budgets.find(
    (b) =>
      b.year === year &&
      b.month === month &&
      normalizeCategory(b.category) === normTarget,
  );
  if (!match) return null;
  const amount = Number(match.amount || 0);
  const rollover = match.rolloverEnabled ? Number(match.rolloverAmount || 0) : 0;
  const effectiveCap = round2(Math.max(0, amount + rollover));
  return effectiveCap > 0 ? effectiveCap : null;
}

export function evaluateWishlistAffordability({
  outlayMad,
  category = '🛠️ Home, Tech & Equipment',
  goal = null,
  kpis = null,
  budgets = [],
  transactions = [],
  coolingOff = null,
  payrolls = [],
  preferredPaydayDay = null,
  nowMs = Date.now(),
}: {
  outlayMad: number;
  category?: string;
  goal?: Goal | null;
  kpis?: KPI | null;
  budgets?: readonly CategoryBudget[];
  transactions?: readonly Transaction[];
  coolingOff?: CoolingOffEvaluation | null;
  payrolls?: readonly PayrollLike[];
  preferredPaydayDay?: number | null;
  nowMs?: number;
}): WishlistAffordabilityEvaluation {
  const cleanOutlay = round2(Math.max(0, Number(outlayMad || 0)));
  const goalSaved = goal ? Math.max(0, Number(goal.currentAmount || 0)) : 0;
  const goalCoveredMad = round2(Math.min(cleanOutlay, goalSaved));
  const outOfPocketAfterGoalMad = round2(Math.max(0, cleanOutlay - goalCoveredMad));

  const beforeSafeToSpendMad = round2(Number(kpis?.safeToSpend ?? 0));
  const daysUntilPayday = Math.max(1, Number(kpis?.daysUntilPayday ?? 15));
  const beforeDailyAllowanceMad = round2(
    Number(kpis?.dailyAllowance ?? Math.max(0, beforeSafeToSpendMad) / daysUntilPayday),
  );

  // If earmarked by a linked Goal bucket, outOfPocketAfterGoalMad represents un-earmarked cash strain.
  const effectiveCashStrain = goal ? outOfPocketAfterGoalMad : cleanOutlay;
  const afterSafeToSpendMad = round2(beforeSafeToSpendMad - cleanOutlay);
  const afterSafeToSpendWithGoalMad = round2(beforeSafeToSpendMad - effectiveCashStrain);
  const afterDailyAllowanceMad = round2(
    Math.max(0, afterSafeToSpendWithGoalMad) / daysUntilPayday,
  );

  const categoryCapMad = getActiveCategoryBudgetCap(
    budgets,
    category,
    nowMs,
    payrolls,
    preferredPaydayDay,
  );
  const categorySpentMad = computeCategorySpentThisMonth(
    transactions,
    category,
    nowMs,
    payrolls,
    preferredPaydayDay,
  );
  const categoryRemainingBeforeMad =
    categoryCapMad !== null ? round2(categoryCapMad - categorySpentMad) : null;
  const categoryRemainingAfterMad =
    categoryCapMad !== null ? round2(categoryCapMad - (categorySpentMad + cleanOutlay)) : null;
  const exceedsCategoryBudget =
    categoryRemainingAfterMad !== null && categoryRemainingAfterMad < -0.01;

  const breachesEmergencyBuffer = afterSafeToSpendWithGoalMad < -0.01;
  const shareOfSafeToSpendPct =
    beforeSafeToSpendMad > 0
      ? round2((effectiveCashStrain / beforeSafeToSpendMad) * 100)
      : effectiveCashStrain > 0
        ? 100
        : 0;

  const nextPaydayLabel = kpis?.nextPayrollDate
    ? new Date(kpis.nextPayrollDate).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      })
    : `payday (${daysUntilPayday}d)`;

  let verdict: WishlistAffordabilityVerdict = 'ready_safe';
  let verdictLabel = 'Ready · Safe to Buy';
  let verdictDetail =
    effectiveCashStrain === 0 && goalCoveredMad >= cleanOutlay && cleanOutlay > 0
      ? 'Fully funded by your linked Goal bucket without touching Safe-to-Spend.'
      : `Fits cleanly inside Safe-to-Spend (${afterSafeToSpendWithGoalMad.toLocaleString()} MAD left after buy).`;
  let suggestedBuyWindow = 'Ready now';

  if (coolingOff?.isLocked) {
    verdict = 'cooling_off';
    verdictLabel = `Cooling Off · ${coolingOff.remainingLabel || 'Locked'}`;
    verdictDetail = 'Impulse lock is active. Wait for timer expiry before confirming.';
    suggestedBuyWindow = coolingOff.remainingLabel
      ? `Unlocks in ${coolingOff.remainingLabel.replace(' left', '')}`
      : 'Wait for cooling-off';
  } else if (!kpis) {
    verdict = 'ready_safe';
    verdictLabel = 'Planned · Awaiting KPI Sync';
    verdictDetail = 'Add liquid wallet balances to compute exact Safe-to-Spend impact.';
    suggestedBuyWindow = 'Pending balance sync';
  } else if (breachesEmergencyBuffer) {
    verdict = 'impacts_buffer';
    verdictLabel = 'Impacts Emergency Buffer';
    const deficit = Math.abs(afterSafeToSpendWithGoalMad);
    verdictDetail = `Exceeds Safe-to-Spend by ${deficit.toLocaleString()} MAD and dips into your protected reserve.`;
    suggestedBuyWindow = `Wait until ${nextPaydayLabel}`;
  } else if (
    daysUntilPayday > 2 &&
    beforeDailyAllowanceMad > 0 &&
    afterDailyAllowanceMad < beforeDailyAllowanceMad * 0.35 &&
    effectiveCashStrain > beforeDailyAllowanceMad * 2
  ) {
    verdict = 'wait_payday';
    verdictLabel = 'Tight Until Payday';
    verdictDetail = `Squeezes daily allowance from ${beforeDailyAllowanceMad.toFixed(0)} to ${afterDailyAllowanceMad.toFixed(0)} MAD/day for ${daysUntilPayday}d.`;
    suggestedBuyWindow = `Better on ${nextPaydayLabel}`;
  } else if (exceedsCategoryBudget && categoryRemainingAfterMad !== null) {
    verdict = 'budget_warning';
    verdictLabel = 'Exceeds Category Cap';
    verdictDetail = `Pushes ${category} ${Math.abs(categoryRemainingAfterMad).toFixed(0)} MAD over this month's cap.`;
    suggestedBuyWindow = `Next budget cycle or adjust cap`;
  }

  return {
    verdict,
    verdictLabel,
    verdictDetail,
    outlayMad: cleanOutlay,
    goalCoveredMad,
    outOfPocketAfterGoalMad,
    beforeSafeToSpendMad,
    afterSafeToSpendMad,
    afterSafeToSpendWithGoalMad,
    beforeDailyAllowanceMad,
    afterDailyAllowanceMad,
    breachesEmergencyBuffer,
    categoryCapMad,
    categorySpentMad,
    categoryRemainingBeforeMad,
    categoryRemainingAfterMad,
    exceedsCategoryBudget,
    shareOfSafeToSpendPct,
    suggestedBuyWindow,
  };
}

export function evaluateWishlistBundle({
  bundle,
  items,
  kpis = null,
  budgets = [],
  transactions = [],
  goals = [],
  payrolls = [],
  preferredPaydayDay = null,
  nowMs = Date.now(),
}: {
  bundle: WishlistBundle;
  items: readonly WishlistItem[];
  kpis?: KPI | null;
  budgets?: readonly CategoryBudget[];
  transactions?: readonly Transaction[];
  goals?: readonly Goal[];
  payrolls?: readonly PayrollLike[];
  preferredPaydayDay?: number | null;
  nowMs?: number;
}): WishlistBundleEvaluation {
  const bundleItems = items.filter((item) => item.bundleId === bundle.id);
  const activeItems = bundleItems.filter(
    (item) => item.status !== 'purchased' && item.status !== 'archived',
  );
  const purchasedItems = bundleItems.filter((item) => item.status === 'purchased');

  const totalActiveMad = round2(
    activeItems.reduce((sum, item) => sum + Number(item.estimatedPriceMad || item.estimatedPrice || 0), 0),
  );
  const totalPurchasedMad = round2(
    purchasedItems.reduce(
      (sum, item) => sum + Number(item.actualPaidPrice ?? item.estimatedPriceMad ?? item.estimatedPrice ?? 0),
      0,
    ),
  );

  let lockedItemsCount = 0;
  let totalGoalCoveredMad = 0;
  const goalBalanceRemaining = new Map<string, number>();
  for (const g of goals) {
    goalBalanceRemaining.set(g.id, Math.max(0, Number(g.currentAmount || 0)));
  }

  for (const item of activeItems) {
    const cool = evaluateCoolingOffStatus(item, nowMs);
    if (cool.isLocked) lockedItemsCount += 1;

    if (item.goalId && goalBalanceRemaining.has(item.goalId)) {
      const avail = goalBalanceRemaining.get(item.goalId) || 0;
      const itemPrice = Number(item.estimatedPriceMad || item.estimatedPrice || 0);
      const covered = Math.min(avail, itemPrice);
      totalGoalCoveredMad += covered;
      goalBalanceRemaining.set(item.goalId, Math.max(0, avail - covered));
    }
  }

  const syntheticGoal: Goal | null =
    totalGoalCoveredMad > 0
      ? ({
          id: 'bundle-goal-aggregate',
          userId: bundle.userId,
          name: 'Linked Goals',
          targetAmount: String(totalActiveMad),
          currentAmount: String(round2(totalGoalCoveredMad)),
          category: 'Goals',
          createdAt: bundle.createdAt,
          updatedAt: bundle.updatedAt,
        } as Goal)
      : null;

  const syntheticCoolingOff: CoolingOffEvaluation | null =
    lockedItemsCount > 0
      ? {
          isLocked: true,
          unlocked: false,
          remainingMs: 3_600_000,
          remainingHours: 1,
          remainingLabel: `${lockedItemsCount} locked`,
          coolingOffUntil: null,
        }
      : null;

  const affordability = evaluateWishlistAffordability({
    outlayMad: totalActiveMad,
    category: activeItems[0]?.category || '🛠️ Home, Tech & Equipment',
    goal: syntheticGoal,
    kpis,
    budgets,
    transactions,
    coolingOff: syntheticCoolingOff,
    payrolls,
    preferredPaydayDay,
    nowMs,
  });

  if (lockedItemsCount > 0) {
    affordability.verdict = 'cooling_off';
    affordability.verdictLabel = `${lockedItemsCount} Item${lockedItemsCount === 1 ? '' : 's'} Cooling Off`;
    affordability.verdictDetail = `${lockedItemsCount} item${lockedItemsCount === 1 ? ' still has' : 's still have'} an active impulse cooling-off timer.`;
  }

  return {
    bundle,
    activeItems,
    purchasedItems,
    totalActiveMad,
    totalPurchasedMad,
    lockedItemsCount,
    affordability,
  };
}

export function computeWishlistSummary({
  items,
  bundles = [],
  kpis = null,
  budgets = [],
  transactions = [],
  goals = [],
  payrolls = [],
  preferredPaydayDay = null,
  nowMs = Date.now(),
}: {
  items: readonly WishlistItem[];
  bundles?: readonly WishlistBundle[];
  kpis?: KPI | null;
  budgets?: readonly CategoryBudget[];
  transactions?: readonly Transaction[];
  goals?: readonly Goal[];
  payrolls?: readonly PayrollLike[];
  preferredPaydayDay?: number | null;
  nowMs?: number;
}): WishlistSummaryMetrics {
  const goalById = new Map(goals.map((g) => [g.id, g]));
  let activeCount = 0;
  let activeTotalMad = 0;
  let readySafeCount = 0;
  let readySafeTotalMad = 0;
  let coolingOffCount = 0;
  let coolingOffTotalMad = 0;
  let constrainedCount = 0;
  let priceDropsCount = 0;
  let atTargetCount = 0;
  let goalFundedCount = 0;
  let totalGoalEarmarkedMad = 0;
  let purchasedCount = 0;
  let purchasedPlannedMad = 0;
  let purchasedActualMad = 0;
  let archivedCount = 0;
  let avoidedImpulseSpendMad = 0;

  for (const item of items) {
    const estMad = Number(item.estimatedPriceMad || item.estimatedPrice || 0);
    if (item.status === 'purchased') {
      purchasedCount += 1;
      purchasedPlannedMad += Number(item.initialPrice || estMad);
      purchasedActualMad += Number(item.actualPaidPrice ?? estMad);
      continue;
    }
    if (item.status === 'archived') {
      archivedCount += 1;
      avoidedImpulseSpendMad += estMad;
      continue;
    }

    activeCount += 1;
    activeTotalMad += estMad;

    const priceEval = evaluatePriceWatch(item);
    if (priceEval.hasPriceDrop) priceDropsCount += 1;
    if (priceEval.atOrBelowTarget) atTargetCount += 1;

    const linkedGoal = item.goalId ? goalById.get(item.goalId) ?? null : null;
    if (linkedGoal) {
      goalFundedCount += 1;
      totalGoalEarmarkedMad += Math.min(estMad, Math.max(0, Number(linkedGoal.currentAmount || 0)));
    }

    const cool = evaluateCoolingOffStatus(item, nowMs);
    const aff = evaluateWishlistAffordability({
      outlayMad: estMad,
      category: item.category,
      goal: linkedGoal,
      kpis,
      budgets,
      transactions,
      coolingOff: cool,
      payrolls,
      preferredPaydayDay,
      nowMs,
    });

    if (cool.isLocked) {
      coolingOffCount += 1;
      coolingOffTotalMad += estMad;
    } else if (aff.verdict === 'ready_safe') {
      readySafeCount += 1;
      readySafeTotalMad += estMad;
    } else {
      constrainedCount += 1;
    }
  }

  const netGoalEarmark = round2(totalGoalEarmarkedMad);
  const netCashNeededForActive = Math.max(0, round2(activeTotalMad) - netGoalEarmark);
  const safeToSpendAfterAllActiveMad = round2(
    Number(kpis?.safeToSpend ?? 0) - netCashNeededForActive,
  );

  return {
    activeCount,
    activeTotalMad: round2(activeTotalMad),
    readySafeCount,
    readySafeTotalMad: round2(readySafeTotalMad),
    coolingOffCount,
    coolingOffTotalMad: round2(coolingOffTotalMad),
    constrainedCount,
    priceDropsCount,
    atTargetCount,
    goalFundedCount,
    totalGoalEarmarkedMad: netGoalEarmark,
    purchasedCount,
    purchasedPlannedMad: round2(purchasedPlannedMad),
    purchasedActualMad: round2(purchasedActualMad),
    netSavedVsPlanMad: round2(purchasedPlannedMad - purchasedActualMad),
    archivedCount,
    avoidedImpulseSpendMad: round2(avoidedImpulseSpendMad),
    activeBundleCount: bundles.filter((b) => b.status === 'active').length,
    safeToSpendAfterAllActiveMad,
  };
}

export function validateWishlistItemInput(input: {
  name?: unknown;
  estimatedPrice?: unknown;
  targetPrice?: unknown;
  priority?: unknown;
  currency?: unknown;
  coolingOffHours?: unknown;
  productUrl?: unknown;
}): { valid: boolean; error?: string } {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) {
    return { valid: false, error: 'Item name is required.' };
  }
  if (name.length > 140) {
    return { valid: false, error: 'Item name must be 140 characters or fewer.' };
  }

  const price = Number(input.estimatedPrice);
  if (!Number.isFinite(price) || price <= 0) {
    return { valid: false, error: 'Estimated price must be a positive number.' };
  }

  if (input.targetPrice !== undefined && input.targetPrice !== null && input.targetPrice !== '') {
    const target = Number(input.targetPrice);
    if (!Number.isFinite(target) || target <= 0) {
      return { valid: false, error: 'Target price must be a positive number.' };
    }
  }

  if (input.priority !== undefined && input.priority !== null) {
    const prio = String(input.priority) as WishlistPriority;
    if (!VALID_PRIORITIES.has(prio)) {
      return { valid: false, error: 'Invalid priority selected.' };
    }
  }

  if (input.coolingOffHours !== undefined && input.coolingOffHours !== null) {
    const hours = Number(input.coolingOffHours);
    if (!Number.isFinite(hours) || hours < 0 || hours > 24 * 365) {
      return { valid: false, error: 'Cooling-off duration must be between 0 and 8,760 hours.' };
    }
  }

  if (typeof input.productUrl === 'string' && input.productUrl.trim()) {
    try {
      const parsed = new URL(input.productUrl.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, error: 'Product link must use http:// or https://.' };
      }
    } catch {
      return { valid: false, error: 'Product link must be a valid URL (e.g. https://...).' };
    }
  }

  return { valid: true };
}

export function validateWishlistBundleInput(input: {
  name?: unknown;
}): { valid: boolean; error?: string } {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) {
    return { valid: false, error: 'Bundle name is required.' };
  }
  if (name.length > 120) {
    return { valid: false, error: 'Bundle name must be 120 characters or fewer.' };
  }
  return { valid: true };
}
