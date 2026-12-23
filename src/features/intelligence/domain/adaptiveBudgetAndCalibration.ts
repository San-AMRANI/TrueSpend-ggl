/**
 * Pure Forecast Accuracy Calibration (Phase 9.6) & Adaptive Budgeting Engine (Phase 9.7)
 *
 * - Forecast Accuracy Tracking compares prior-cycle baseline projections against actual
 *   closed financial cycle net outcomes with income/fixed/variable breakdown and honest
 *   low-sample warnings.
 * - Adaptive Budgeting Recommendations compute cycle-aware (payday-bounded, never
 *   calendar-month guessing) median/trimmed spend per category, damping single outlier
 *   spikes and requiring explicit user approval before any budget changes.
 */

import { getFinancialPeriods, financialMonthLabel, type PayrollLike } from '../../../lib/financialMonth.js';
import { normalizeCategory } from '../../../lib/categories.js';

export interface CalibrationTransactionLike {
  id: string;
  amount: number | string;
  type: string;
  category?: string | null;
  walletId?: string | null;
  destinationWalletId?: string | null;
  reimbursableAmount?: number | string | null;
  createdAt: string;
}

export interface CalibrationSubscriptionLike {
  id: string;
  amount: number | string;
  billingCycle?: string;
  status: string;
}

export interface CalibrationBudgetLike {
  id: string;
  category: string;
  amount: number | string;
  year: number;
  month: number;
}

export interface CalibrationWalletLike {
  id: string;
  type?: string;
}

export interface CycleForecastCalibrationPoint {
  periodKey: string;
  label: string;
  projectedNetDeltaMad: number;
  actualNetDeltaMad: number;
  errorMad: number; // actual - projected
  absErrorMad: number;
  errorPct: number;
  incomeVarianceMad: number;
  fixedVarianceMad: number;
  variableVarianceMad: number;
}

export interface ForecastAccuracyReport {
  sampleCycles: number;
  insufficientSample: boolean;
  warningMessage: string | null;
  meanAbsoluteErrorMad: number;
  meanAbsoluteErrorPct: number;
  biasDirection: 'optimistic' | 'conservative' | 'balanced';
  accuracyScorePct: number;
  cycles: CycleForecastCalibrationPoint[];
}

export interface AdaptiveBudgetRecommendation {
  category: string;
  currentLimitMad: number;
  recommendedLimitMad: number;
  suggestedDeltaMad: number;
  deltaPct: number;
  medianCycleSpendMad: number;
  trimmedMeanSpendMad: number;
  cyclesAnalyzed: number;
  outlierSpikesDamped: number;
  confidence: 'high' | 'medium' | 'low';
  direction: 'raise' | 'lower' | 'keep' | 'new';
  explanation: string;
}

export interface AdaptiveBudgetReport {
  cycleCount: number;
  insufficientHistory: boolean;
  historyNotice: string | null;
  totalCurrentLimitMad: number;
  totalRecommendedLimitMad: number;
  recommendations: AdaptiveBudgetRecommendation[];
}

const FIXED_CATEGORY_PATTERNS = [
  'rent',
  'housing',
  'utilities',
  'internet',
  'phone',
  'insurance',
  'subscription',
  'debt',
  'loan',
  'bill',
];

function toNum(v: number | string | null | undefined): number {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? '0'));
  return Number.isFinite(n) ? n : 0;
}

function netExpense(tx: CalibrationTransactionLike): number {
  return Math.max(0, toNum(tx.amount) - toNum(tx.reimbursableAmount));
}

function isFixedExpenseCategory(cat: string): boolean {
  const lower = cat.toLowerCase();
  return FIXED_CATEGORY_PATTERNS.some((p) => lower.includes(p));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function roundToNearest50(amount: number): number {
  if (amount <= 0) return 0;
  if (amount < 100) return Math.ceil(amount / 10) * 10;
  return Math.round(amount / 50) * 50;
}

interface PeriodBucket {
  periodKey: string;
  label: string;
  year: number;
  month: number;
  startMs: number;
  endMs: number;
  isClosed: boolean;
  incomeMad: number;
  fixedSpendMad: number;
  variableSpendMad: number;
  categorySpend: Map<string, number>;
}

function buildCycleBuckets(
  transactions: ReadonlyArray<CalibrationTransactionLike>,
  payrolls: ReadonlyArray<PayrollLike>,
  nowMs: number
): PeriodBucket[] {
  const periods = payrolls && payrolls.length >= 2 ? getFinancialPeriods([...payrolls]) : [];

  if (periods.length > 0) {
    const buckets: PeriodBucket[] = periods
      .map((p) => ({
        periodKey: `${p.year}-${String(p.month).padStart(2, '0')}`,
        label: financialMonthLabel(p.year, p.month),
        year: p.year,
        month: p.month,
        startMs: p.start.getTime(),
        endMs: p.end.getTime(),
        isClosed: p.end.getTime() < nowMs,
        incomeMad: 0,
        fixedSpendMad: 0,
        variableSpendMad: 0,
        categorySpend: new Map<string, number>(),
      }))
      .sort((a, b) => a.startMs - b.startMs);

    for (const tx of transactions || []) {
      const ms = new Date(tx.createdAt).getTime();
      if (!Number.isFinite(ms)) continue;
      const bucket = buckets.find((b) => ms >= b.startMs && ms <= b.endMs);
      if (!bucket) continue;

      if (tx.type === 'Income') {
        bucket.incomeMad += toNum(tx.amount);
      } else if (tx.type === 'Expense') {
        const net = netExpense(tx);
        const cat = normalizeCategory(tx.category || '');
        if (isFixedExpenseCategory(cat)) {
          bucket.fixedSpendMad += net;
        } else {
          bucket.variableSpendMad += net;
        }
        if (cat && cat !== 'Uncategorized') {
          bucket.categorySpend.set(cat, (bucket.categorySpend.get(cat) || 0) + net);
        }
      }
    }
    return buckets;
  }

  // Fallback to observed calendar months ONLY when fewer than 2 payroll boundaries exist
  const map = new Map<string, PeriodBucket>();
  const nowDate = new Date(nowMs);
  const currentYm = `${nowDate.getUTCFullYear()}-${String(nowDate.getUTCMonth() + 1).padStart(2, '0')}`;

  for (const tx of transactions || []) {
    const d = new Date(tx.createdAt);
    if (!Number.isFinite(d.getTime())) continue;
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const periodKey = `${year}-${String(month).padStart(2, '0')}`;
    if (!map.has(periodKey)) {
      const startMs = Date.UTC(year, month - 1, 1);
      const endMs = Date.UTC(year, month, 0, 23, 59, 59, 999);
      map.set(periodKey, {
        periodKey,
        label: financialMonthLabel(year, month),
        year,
        month,
        startMs,
        endMs,
        isClosed: periodKey < currentYm,
        incomeMad: 0,
        fixedSpendMad: 0,
        variableSpendMad: 0,
        categorySpend: new Map<string, number>(),
      });
    }
    const bucket = map.get(periodKey)!;
    if (tx.type === 'Income') {
      bucket.incomeMad += toNum(tx.amount);
    } else if (tx.type === 'Expense') {
      const net = netExpense(tx);
      const cat = normalizeCategory(tx.category || '');
      if (isFixedExpenseCategory(cat)) {
        bucket.fixedSpendMad += net;
      } else {
        bucket.variableSpendMad += net;
      }
      if (cat && cat !== 'Uncategorized') {
        bucket.categorySpend.set(cat, (bucket.categorySpend.get(cat) || 0) + net);
      }
    }
  }

  return [...map.values()].sort((a, b) => a.startMs - b.startMs);
}

/**
 * Phase 9.6 — Forecast Accuracy Tracking
 * Backtests rolling prior-cycle projection against actual closed cycle outcomes.
 */
export function computeForecastAccuracyHistory(
  transactions: ReadonlyArray<CalibrationTransactionLike>,
  payrolls: ReadonlyArray<PayrollLike>,
  _subscriptions: ReadonlyArray<CalibrationSubscriptionLike> = [],
  nowMs: number = Date.now()
): ForecastAccuracyReport {
  const closedBuckets = buildCycleBuckets(transactions, payrolls, nowMs).filter(
    (b) => b.isClosed && (b.incomeMad > 0 || b.fixedSpendMad + b.variableSpendMad > 0)
  );

  if (closedBuckets.length < 2) {
    return {
      sampleCycles: Math.max(0, closedBuckets.length - 1),
      insufficientSample: true,
      warningMessage:
        'At least 2 closed financial cycles with activity are needed to measure forecast accuracy reliably.',
      meanAbsoluteErrorMad: 0,
      meanAbsoluteErrorPct: 0,
      biasDirection: 'balanced',
      accuracyScorePct: 0,
      cycles: [],
    };
  }

  const cycles: CycleForecastCalibrationPoint[] = [];

  for (let i = 1; i < closedBuckets.length; i++) {
    const historyWindow = closedBuckets.slice(Math.max(0, i - 3), i);
    const current = closedBuckets[i];

    const projIncome =
      historyWindow.reduce((s, b) => s + b.incomeMad, 0) / historyWindow.length;
    const projFixed =
      historyWindow.reduce((s, b) => s + b.fixedSpendMad, 0) / historyWindow.length;
    const projVariable =
      historyWindow.reduce((s, b) => s + b.variableSpendMad, 0) / historyWindow.length;

    const projectedNetDeltaMad = Math.round(projIncome - projFixed - projVariable);
    const actualNetDeltaMad = Math.round(
      current.incomeMad - current.fixedSpendMad - current.variableSpendMad
    );
    const errorMad = actualNetDeltaMad - projectedNetDeltaMad;
    const absErrorMad = Math.abs(errorMad);
    const denominator = Math.max(500, current.incomeMad, current.fixedSpendMad + current.variableSpendMad);
    const errorPct = Math.round((absErrorMad / denominator) * 1000) / 10;

    cycles.push({
      periodKey: current.periodKey,
      label: current.label,
      projectedNetDeltaMad,
      actualNetDeltaMad,
      errorMad,
      absErrorMad,
      errorPct,
      incomeVarianceMad: Math.round(current.incomeMad - projIncome),
      fixedVarianceMad: Math.round(current.fixedSpendMad - projFixed),
      variableVarianceMad: Math.round(current.variableSpendMad - projVariable),
    });
  }

  const recentCycles = cycles.slice(-6);
  const meanAbsoluteErrorMad = Math.round(
    recentCycles.reduce((s, c) => s + c.absErrorMad, 0) / recentCycles.length
  );
  const meanAbsoluteErrorPct =
    Math.round(
      (recentCycles.reduce((s, c) => s + c.errorPct, 0) / recentCycles.length) * 10
    ) / 10;
  const meanSignedError =
    recentCycles.reduce((s, c) => s + c.errorMad, 0) / recentCycles.length;

  const biasDirection: 'optimistic' | 'conservative' | 'balanced' =
    meanSignedError < -150
      ? 'optimistic'
      : meanSignedError > 150
      ? 'conservative'
      : 'balanced';

  const accuracyScorePct = Math.max(0, Math.min(100, Math.round(100 - meanAbsoluteErrorPct)));
  const insufficientSample = recentCycles.length < 2;

  return {
    sampleCycles: recentCycles.length,
    insufficientSample,
    warningMessage: insufficientSample
      ? 'Only 1 comparative closed cycle available so far — confidence improves after 3+ cycles.'
      : null,
    meanAbsoluteErrorMad,
    meanAbsoluteErrorPct,
    biasDirection,
    accuracyScorePct,
    cycles: recentCycles,
  };
}

/**
 * Phase 9.7 — Adaptive Budgeting Recommendations
 * Cycle-aware, spike-damped category limit suggestions requiring explicit user approval.
 */
export function computeAdaptiveBudgetRecommendations(input: {
  transactions: ReadonlyArray<CalibrationTransactionLike>;
  payrolls: ReadonlyArray<PayrollLike>;
  budgets: ReadonlyArray<CalibrationBudgetLike>;
  targetYear: number;
  targetMonth: number;
  nowMs?: number;
}): AdaptiveBudgetReport {
  const nowMs = input.nowMs ?? Date.now();
  const buckets = buildCycleBuckets(input.transactions, input.payrolls, nowMs);

  // Prefer closed cycles, falling back to all active cycles if fewer than 2 closed exist
  const closedWithSpend = buckets.filter(
    (b) => b.isClosed && b.fixedSpendMad + b.variableSpendMad > 0
  );
  const analysisBuckets = (
    closedWithSpend.length >= 2
      ? closedWithSpend
      : buckets.filter((b) => b.fixedSpendMad + b.variableSpendMad > 0)
  ).slice(-6);

  const currentBudgetsMap = new Map<string, number>();
  for (const b of input.budgets || []) {
    if (b.year === input.targetYear && b.month === input.targetMonth) {
      const cat = normalizeCategory(b.category);
      if (cat) currentBudgetsMap.set(cat, toNum(b.amount));
    }
  }

  const allCategories = new Set<string>(currentBudgetsMap.keys());
  for (const bucket of analysisBuckets) {
    for (const cat of bucket.categorySpend.keys()) {
      allCategories.add(cat);
    }
  }

  const recommendations: AdaptiveBudgetRecommendation[] = [];

  for (const cat of allCategories) {
    const cycleValues = analysisBuckets.map((b) => b.categorySpend.get(cat) || 0);
    const nonZeroValues = cycleValues.filter((v) => v > 0);
    const currentLimitMad = currentBudgetsMap.get(cat) || 0;

    if (nonZeroValues.length === 0 && currentLimitMad === 0) continue;
    if (nonZeroValues.length === 0) continue;

    const med = median(nonZeroValues);
    // Damp single one-off spikes (> 1.75x median when >= 3 non-zero cycles exist)
    let outlierSpikesDamped = 0;
    const dampedValues = nonZeroValues.map((v) => {
      if (nonZeroValues.length >= 3 && med > 0 && v > med * 1.75) {
        outlierSpikesDamped++;
        return med * 1.25;
      }
      return v;
    });

    const trimmedMean =
      dampedValues.reduce((s, v) => s + v, 0) / dampedValues.length;

    // Slight 5% breathing cushion on top of median/trimmed blend, rounded to clean 50 MAD
    const blended = med * 0.6 + trimmedMean * 0.4;
    const recommendedLimitMad = Math.max(50, roundToNearest50(blended * 1.05));
    const suggestedDeltaMad = Math.round(recommendedLimitMad - currentLimitMad);
    const deltaPct =
      currentLimitMad > 0
        ? Math.round((suggestedDeltaMad / currentLimitMad) * 100)
        : 100;

    let direction: 'raise' | 'lower' | 'keep' | 'new' = 'keep';
    if (currentLimitMad === 0) {
      direction = 'new';
    } else if (Math.abs(suggestedDeltaMad) < Math.max(50, currentLimitMad * 0.06)) {
      direction = 'keep';
    } else if (suggestedDeltaMad > 0) {
      direction = 'raise';
    } else {
      direction = 'lower';
    }

    const spikeNote =
      outlierSpikesDamped > 0
        ? ` · ${outlierSpikesDamped} one-off spike${outlierSpikesDamped > 1 ? 's' : ''} damped`
        : '';

    const explanation =
      direction === 'new'
        ? `No budget set yet. Based on ${nonZeroValues.length} cycle${nonZeroValues.length > 1 ? 's' : ''} (median ${Math.round(med)} MAD${spikeNote}).`
        : direction === 'raise'
        ? `Actual cycle spend averages ${Math.round(trimmedMean)} MAD (median ${Math.round(med)} MAD${spikeNote}) — current ${Math.round(currentLimitMad)} MAD limit is consistently tight.`
        : direction === 'lower'
        ? `Typical spend is ${Math.round(med)} MAD across ${nonZeroValues.length} cycle${nonZeroValues.length > 1 ? 's' : ''}${spikeNote} — freeing ${Math.abs(suggestedDeltaMad)} MAD to reallocate.`
        : `Well-calibrated against your ${Math.round(med)} MAD cycle median (${nonZeroValues.length} cycle${nonZeroValues.length > 1 ? 's' : ''}${spikeNote}).`;

    recommendations.push({
      category: cat,
      currentLimitMad: Math.round(currentLimitMad),
      recommendedLimitMad,
      suggestedDeltaMad,
      deltaPct,
      medianCycleSpendMad: Math.round(med),
      trimmedMeanSpendMad: Math.round(trimmedMean),
      cyclesAnalyzed: nonZeroValues.length,
      outlierSpikesDamped,
      confidence: nonZeroValues.length >= 3 ? 'high' : nonZeroValues.length === 2 ? 'medium' : 'low',
      direction,
      explanation,
    });
  }

  // Sort actionable adjustments first (raise/lower/new), then by absolute delta descending
  recommendations.sort((a, b) => {
    const aActionable = a.direction !== 'keep' ? 1 : 0;
    const bActionable = b.direction !== 'keep' ? 1 : 0;
    if (aActionable !== bActionable) return bActionable - aActionable;
    return Math.abs(b.suggestedDeltaMad) - Math.abs(a.suggestedDeltaMad);
  });

  const totalCurrentLimitMad = recommendations.reduce((s, r) => s + r.currentLimitMad, 0);
  const totalRecommendedLimitMad = recommendations.reduce((s, r) => s + r.recommendedLimitMad, 0);
  const insufficientHistory = analysisBuckets.length < 2;

  return {
    cycleCount: analysisBuckets.length,
    insufficientHistory,
    historyNotice: insufficientHistory
      ? 'Recommendations use your current activity — confidence improves automatically after 2+ closed payday cycles.'
      : null,
    totalCurrentLimitMad,
    totalRecommendedLimitMad,
    recommendations,
  };
}
