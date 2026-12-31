import { expenseCategories, normalizeCategory } from './categories.js';
import {
  buildChronologicalPeriodPatternSummary,
  getCategoryPillar,
  monthLabel,
  type ChronologicalPatternAnalysis,
  type ChronologicalPeriodSummary,
} from './finance.js';
import type { PayrollLike } from './financialMonth.js';
import type { Transaction } from '../types/index.js';
import {
  MOROCCAN_INSURANCE_PRESETS,
  getInsurerDisplayName,
  sanitizeMedicalInsuranceProfile,
  summarizeMedicalPeriod,
  type MedicalInsuranceProfile,
} from './medicalInsurance.js';

export type SmartPatternMode = 'balanced' | 'saver' | 'comfortable';

export interface SmartPatternSubscriptionInput {
  name: string;
  amount: string | number;
  billingCycle?: string;
  billingType?: string;
  minExpectedAmount?: string | number | null;
  maxExpectedAmount?: string | number | null;
  variableStats?: {
    median?: number | null;
    avg?: number | null;
    max?: number | null;
    rollingAvgAmount?: number | null;
    actualMinAmount?: number | null;
    actualMaxAmount?: number | null;
    lastPaidAmount?: number | null;
  } | null;
  category?: string;
  status?: string;
}

export interface SmartPatternDebtInput {
  type: string;
  status: string;
  remainingBalance: string | number;
  dueDate?: string | null;
  contactName?: string;
}

export interface SmartPatternGoalInput {
  name: string;
  targetAmount: string | number;
  currentAmount: string | number;
  deadline?: string | null;
  status?: string;
}

export interface SmartPatternCategoryAllocation {
  category: string;
  pillar: 'obligations' | 'myself' | 'investments' | 'savings';
  amount: number;
  pctOfIncome: number;
  historicalNetAvgMad: number;
  historicalMedianMad: number;
  subscriptionFloorMad: number;
  activePeriodsCount: number;
  totalPeriodsAnalyzed: number;
  confidence: 'high' | 'medium' | 'low';
  patternTag: string;
  trendDirection: 'rising' | 'falling' | 'stable' | 'new';
  trendPct: number;
  volatilityCv: number;
  outliersDampenedCount: number;
  seasonalMatched: boolean;
  reasoning: string;
}

export interface SmartPatternBudgetResult {
  engine: 'truespend-smart-pattern-v2';
  mode: SmartPatternMode;
  targetYear: number;
  targetMonth: number;
  targetPeriodLabel: string;
  targetIncomeMad: number;
  minSavingsPctRequested: number;
  minSavingsFloorEnforced: boolean;
  totalReimbursementsStrippedMad: number;
  totalOutliersDampened: number;
  periodsAnalyzedCount: number;
  periodsOldestToCurrent: ChronologicalPeriodSummary[];
  executiveSummary: string;
  insights: string[];
  goalMonthlyPacingMad: number;
  activeSubscriptionsMonthlyMad: number;
  pendingPayableDebtMad: number;
  allocations: SmartPatternCategoryAllocation[];
  pillarSummary: {
    obligationsMad: number;
    obligationsPct: number;
    myselfMad: number;
    myselfPct: number;
    investmentsMad: number;
    investmentsPct: number;
    retainedInBankMad: number;
    retainedInBankPct: number;
  };
  rawPatternAnalysis: ChronologicalPatternAnalysis;
}

const MODE_DEFAULT_MIN_SAVINGS_PCT: Record<SmartPatternMode, number> = {
  balanced: 15,
  saver: 25,
  comfortable: 10,
};

const roundToStep = (val: number, step = 10): number => {
  if (!Number.isFinite(val) || val <= 0) return 0;
  if (val < 50) return Math.round(val);
  return Math.round(val / step) * step;
};

const computeMedian = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
};

const computePercentile = (values: number[], p: number): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const idx = Math.max(0, Math.min(sorted.length - 1, (sorted.length - 1) * p));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const frac = idx - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
};

const computeMeanAndStd = (values: number[]): { mean: number; std: number; cv: number } => {
  if (values.length === 0) return { mean: 0, std: 0, cv: 0 };
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  if (values.length === 1 || mean <= 0) return { mean, std: 0, cv: 0 };
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  const std = Math.sqrt(variance);
  return { mean, std, cv: std / mean };
};

const monthlySubscriptionAmount = (
  sub: SmartPatternSubscriptionInput,
  mode: SmartPatternMode,
): number => {
  const baseAmt = Number.parseFloat(String(sub.amount)) || 0;
  const isVariable = sub.billingType === 'variable';
  let effectiveCycleAmount = baseAmt;

  if (isVariable) {
    const minExp = sub.minExpectedAmount != null ? Number(sub.minExpectedAmount) : 0;
    const maxExp = sub.maxExpectedAmount != null ? Number(sub.maxExpectedAmount) : 0;
    const statMed =
      sub.variableStats?.median != null
        ? Number(sub.variableStats.median)
        : sub.variableStats?.rollingAvgAmount != null
          ? Number(sub.variableStats.rollingAvgAmount)
          : sub.variableStats?.avg != null
            ? Number(sub.variableStats.avg)
            : 0;
    const statMax =
      sub.variableStats?.max != null
        ? Number(sub.variableStats.max)
        : sub.variableStats?.actualMaxAmount != null
          ? Number(sub.variableStats.actualMaxAmount)
          : 0;

    if (maxExp > 0 && minExp > 0 && maxExp >= minExp) {
      if (mode === 'comfortable') {
        effectiveCycleAmount = minExp + (maxExp - minExp) * 0.75;
      } else if (mode === 'saver') {
        effectiveCycleAmount = statMed > 0 ? Math.min(statMed, (minExp + maxExp) / 2) : (minExp + maxExp) * 0.45;
      } else {
        effectiveCycleAmount = statMed > 0 ? statMed * 0.6 + ((minExp + maxExp) / 2) * 0.4 : (minExp + maxExp) / 2;
      }
    } else if (statMed > 0) {
      effectiveCycleAmount = mode === 'comfortable' && statMax > statMed ? (statMed + statMax) / 2 : statMed;
    }
  }

  if (effectiveCycleAmount <= 0) return 0;
  const cycle = (sub.billingCycle || 'monthly').trim().toLowerCase();
  if (cycle === 'weekly') return (effectiveCycleAmount * 52) / 12;
  if (cycle === 'biweekly') return (effectiveCycleAmount * 26) / 12;
  if (cycle === 'yearly') return effectiveCycleAmount / 12;
  if (cycle === 'quarterly' || cycle === 'every_3_months') return effectiveCycleAmount / 3;
  if (cycle === 'every_2_months') return effectiveCycleAmount / 2;
  if (cycle === 'every_6_months') return effectiveCycleAmount / 6;
  if (cycle === 'every_10_months') return effectiveCycleAmount / 10;
  const customMonths = cycle.match(/^every_(\d+)_months?$/);
  if (customMonths) return effectiveCycleAmount / Math.max(1, parseInt(customMonths[1], 10));
  const customDays = cycle.match(/^every_(\d+)_days?$/);
  if (customDays) return (effectiveCycleAmount * 30.4375) / Math.max(1, parseInt(customDays[1], 10));
  return effectiveCycleAmount;
};

/**
 * Pure, deterministic, zero-AI Historical Pattern Budget Engine.
 * Analyzes all prior financial periods (oldest -> current), dampens one-off outliers,
 * applies exponential recency decay + median blending, checks same-month seasonality,
 * protects recurring subscription floors & payable debt obligations, and guarantees
 * clean 100%-of-net-income allocation with Bank-as-Savings retention.
 */
export function computeSmartPatternBudget({
  transactions,
  payrolls,
  targetYear,
  targetMonth,
  targetIncomeMad,
  subscriptions = [],
  debts = [],
  goals = [],
  wallets = [],
  excludeContextIds,
  mode = 'balanced',
  minSavingsPct,
  medicalInsurance,
  now = new Date(),
}: {
  transactions: Transaction[];
  payrolls: PayrollLike[];
  targetYear: number;
  targetMonth: number;
  targetIncomeMad?: number;
  subscriptions?: SmartPatternSubscriptionInput[];
  debts?: SmartPatternDebtInput[];
  goals?: SmartPatternGoalInput[];
  wallets?: Array<{ id: string; type?: string }>;
  excludeContextIds?: Set<string> | string[];
  mode?: SmartPatternMode;
  minSavingsPct?: number;
  medicalInsurance?: MedicalInsuranceProfile | null;
  now?: Date;
}): SmartPatternBudgetResult {
  const medProfile = sanitizeMedicalInsuranceProfile(medicalInsurance);
  const medPreset =
    MOROCCAN_INSURANCE_PRESETS[medProfile.planId] || MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_standard;
  const medInsurerName = getInsurerDisplayName(medProfile);
  const effectiveMinSavingsPct = Math.max(
    0,
    Math.min(60, minSavingsPct ?? MODE_DEFAULT_MIN_SAVINGS_PCT[mode]),
  );

  const rawPatternAnalysis = buildChronologicalPeriodPatternSummary({
    transactions,
    payrolls,
    targetYear,
    targetMonth,
    targetIncomeMad,
    subscriptions,
    debts,
    wallets,
    excludeContextIds,
    now,
  });

  const targetIncome = Math.max(0, Math.round(rawPatternAnalysis.targetIncomeBaselineMad));
  const periods = rawPatternAnalysis.periodsOldestToCurrent;
  const totalPeriods = periods.length;

  // 1. Compute active monthly subscription floors per canonical category
  const subFloorByCategory: Record<string, number> = {};
  let activeSubscriptionsMonthlyMad = 0;
  for (const sub of subscriptions) {
    if (sub.status && sub.status !== 'active' && sub.status !== 'planned') continue;
    const monthlyAmt = monthlySubscriptionAmount(sub, mode);
    if (monthlyAmt <= 0) continue;
    activeSubscriptionsMonthlyMad += monthlyAmt;
    const cat = normalizeCategory(sub.category || '📱 Telecom & Subscriptions');
    subFloorByCategory[cat] = (subFloorByCategory[cat] || 0) + monthlyAmt;
  }

  // 2. Compute pending payable debt obligation
  const activePayables = debts.filter((d) => d.type === 'Payable' && d.status === 'Pending');
  const pendingPayableDebtMad = activePayables.reduce(
    (sum, d) => sum + (Number.parseFloat(String(d.remainingBalance)) || 0),
    0,
  );
  let urgentDebtDueMad = 0;
  let deferredDebtMad = 0;
  const targetEndTs = Date.UTC(targetYear, targetMonth, 0, 23, 59, 59);
  for (const d of activePayables) {
    const rem = Number.parseFloat(String(d.remainingBalance)) || 0;
    if (rem <= 0) continue;
    if (d.dueDate) {
      const dueTs = new Date(d.dueDate).getTime();
      if (!Number.isNaN(dueTs) && dueTs <= targetEndTs + 15 * 86_400_000) {
        urgentDebtDueMad += rem;
        continue;
      }
    }
    deferredDebtMad += rem;
  }
  const recommendedDebtMad =
    pendingPayableDebtMad <= 0
      ? 0
      : Math.min(
          pendingPayableDebtMad,
          targetIncome > 0 ? Math.round(targetIncome * 0.28) : pendingPayableDebtMad,
          Math.round(urgentDebtDueMad + deferredDebtMad / 3),
        );

  // 3. Compute active savings goals monthly pacing (informational + target boost for Bank Retention)
  let goalMonthlyPacingMad = 0;
  for (const g of goals) {
    if (g.status && g.status !== 'active') continue;
    const remaining = Math.max(0, (Number(g.targetAmount) || 0) - (Number(g.currentAmount) || 0));
    if (remaining <= 0) continue;
    if (g.deadline) {
      const deadlineDate = new Date(g.deadline);
      if (!Number.isNaN(deadlineDate.getTime())) {
        const monthsLeft = Math.max(
          1,
          (deadlineDate.getUTCFullYear() - targetYear) * 12 + (deadlineDate.getUTCMonth() + 1 - targetMonth) + 1,
        );
        goalMonthlyPacingMad += remaining / monthsLeft;
        continue;
      }
    }
    goalMonthlyPacingMad += remaining / 12;
  }
  goalMonthlyPacingMad = Math.round(goalMonthlyPacingMad);

  // 4. Analyze each canonical expense category (excluding '🛟 Emergency & goals Fund', computed as Bank Retention remainder)
  const workingItems: Array<{
    category: string;
    pillar: 'obligations' | 'myself' | 'investments' | 'savings';
    amount: number;
    floorAmount: number;
    historicalNetAvgMad: number;
    historicalMedianMad: number;
    subscriptionFloorMad: number;
    activePeriodsCount: number;
    confidence: 'high' | 'medium' | 'low';
    patternTag: string;
    trendDirection: 'rising' | 'falling' | 'stable' | 'new';
    trendPct: number;
    volatilityCv: number;
    outliersDampenedCount: number;
    seasonalMatched: boolean;
    reasoning: string;
  }> = [];

  let totalOutliersDampened = 0;

  for (const category of expenseCategories) {
    if (category === '🛟 Emergency & goals Fund') continue;
    const pillar = getCategoryPillar(category);
    const subFloor = Math.round(subFloorByCategory[category] || 0);

    // Extract per-period net values (oldest -> current)
    const series = periods.map((p) => {
      const rawNet = p.categoryNetSpend[category]?.net || 0;
      // Gently prorate current in-progress period only for variable lifestyle/groceries when >= 35% elapsed
      let adjustedNet = rawNet;
      if (p.isCurrentPeriod && rawNet > 0 && p.elapsedRatio >= 0.35 && p.elapsedRatio < 0.92) {
        const isVariableLike =
          pillar === 'myself' ||
          category === '🛒 Groceries' ||
          category === '🚗 Transportation';
        if (isVariableLike) {
          // Conservative partial projection (blend 50% actual + 50% projected pace, capped at 1.8x actual)
          const projected = Math.min(rawNet * 1.8, rawNet / p.elapsedRatio);
          adjustedNet = rawNet * 0.5 + projected * 0.5;
        }
      }
      return {
        year: p.year,
        month: p.month,
        isCurrent: p.isCurrentPeriod,
        rawNet,
        adjustedNet,
      };
    });

    const activeSeries = series.filter((s) => s.rawNet > 0);
    const activeCount = activeSeries.length;
    const activeValues = activeSeries.map((s) => s.adjustedNet);

    // Special case: Debt & Obligations strictly driven by real pending payables
    if (category === '💳 Debt & Obligations') {
      if (recommendedDebtMad <= 0 && subFloor <= 0) continue;
      const amt = roundToStep(Math.max(recommendedDebtMad, subFloor));
      if (amt <= 0) continue;
      workingItems.push({
        category,
        pillar,
        amount: amt,
        floorAmount: subFloor,
        historicalNetAvgMad: activeValues.length > 0 ? Math.round(computeMeanAndStd(activeValues).mean) : 0,
        historicalMedianMad: Math.round(computeMedian(activeValues)),
        subscriptionFloorMad: subFloor,
        activePeriodsCount: activeCount,
        confidence: 'high',
        patternTag: urgentDebtDueMad > 0 ? 'Due This Cycle' : 'Debt Paydown',
        trendDirection: 'stable',
        trendPct: 0,
        volatilityCv: 0,
        outliersDampenedCount: 0,
        seasonalMatched: false,
        reasoning: `Locked to active pending payables (${pendingPayableDebtMad.toFixed(0)} MAD remaining${urgentDebtDueMad > 0 ? `, ${urgentDebtDueMad.toFixed(0)} MAD due soon` : ''}).`,
      });
      continue;
    }

    if (activeCount === 0 && subFloor <= 0) continue;

    // 4a. Outlier dampening via Tukey IQR upper fence (when >= 3 active periods)
    let outliersDampenedCount = 0;
    let cleanedSeries = series.map((s) => ({ ...s, cleanVal: s.adjustedNet }));
    if (activeValues.length >= 3) {
      const q1 = computePercentile(activeValues, 0.25);
      const med = computeMedian(activeValues);
      const q3 = computePercentile(activeValues, 0.75);
      const iqr = Math.max(0, q3 - q1);
      const upperFence = Math.max(q3 + 1.5 * iqr, med * 2.15);
      cleanedSeries = series.map((s) => {
        if (s.adjustedNet > upperFence && upperFence > 0) {
          outliersDampenedCount += 1;
          return { ...s, cleanVal: upperFence };
        }
        return { ...s, cleanVal: s.adjustedNet };
      });
      totalOutliersDampened += outliersDampenedCount;
    }

    const cleanedActiveValues = cleanedSeries.filter((s) => s.rawNet > 0).map((s) => s.cleanVal);
    const medianVal = computeMedian(cleanedActiveValues);
    const { mean: cleanedMean, cv } = computeMeanAndStd(cleanedActiveValues);
    const p70Val = computePercentile(cleanedActiveValues, 0.7);

    // 4b. Exponential recency-weighted average over active periods (decay 0.68 per period back)
    let recencyNum = 0;
    let recencyDen = 0;
    cleanedSeries.forEach((s, idx) => {
      if (s.rawNet <= 0) return;
      const age = cleanedSeries.length - 1 - idx;
      const weight = Math.pow(0.68, age);
      recencyNum += s.cleanVal * weight;
      recencyDen += weight;
    });
    const recencyWeightedMean = recencyDen > 0 ? recencyNum / recencyDen : 0;

    // 4c. Frequency dampening for sporadic categories (e.g., Clothing or Tech bought 1 of 6 months)
    const activeRatio = totalPeriods > 0 ? activeCount / totalPeriods : 1;
    const isSporadic = totalPeriods >= 3 && activeRatio < 0.45 && subFloor === 0;

    // 4d. Trend detection (older half vs newer half)
    let trendDirection: 'rising' | 'falling' | 'stable' | 'new' = 'stable';
    let trendPct = 0;
    if (cleanedActiveValues.length >= 2) {
      const splitIdx = Math.floor(cleanedActiveValues.length / 2);
      const olderAvg =
        cleanedActiveValues.slice(0, splitIdx).reduce((a, b) => a + b, 0) / Math.max(1, splitIdx);
      const newerAvg =
        cleanedActiveValues.slice(splitIdx).reduce((a, b) => a + b, 0) /
        Math.max(1, cleanedActiveValues.length - splitIdx);
      if (olderAvg > 0) {
        trendPct = Math.round(((newerAvg - olderAvg) / olderAvg) * 100);
        if (trendPct >= 10) trendDirection = 'rising';
        else if (trendPct <= -10) trendDirection = 'falling';
      }
    } else if (activeCount === 1) {
      trendDirection = 'new';
    }

    // 4e. Same-month prior-year seasonality check
    const sameMonthPrior = cleanedSeries.filter(
      (s) => s.month === targetMonth && s.year < targetYear && s.rawNet > 0,
    );
    const seasonalMatched = sameMonthPrior.length > 0;
    const seasonalAvg = seasonalMatched
      ? sameMonthPrior.reduce((sum, s) => sum + s.cleanVal, 0) / sameMonthPrior.length
      : 0;

    // 4f. Synthesize base target allocation
    let baseEstimate =
      activeCount > 0
        ? recencyWeightedMean * 0.55 + medianVal * 0.45
        : subFloor;

    if (seasonalMatched && seasonalAvg > 0) {
      baseEstimate = baseEstimate * 0.75 + seasonalAvg * 0.25;
    }

    if (isSporadic) {
      // Spread sporadic spending across periods so rare big purchases don't permanently eat every month
      baseEstimate = baseEstimate * Math.max(0.45, Math.min(0.85, activeRatio + 0.22));
    }

    // 4g. Apply Calibration Mode ('balanced' | 'saver' | 'comfortable')
    let calibrated = baseEstimate;
    if (mode === 'balanced') {
      if (pillar === 'obligations') {
        // Gentle CV cushion for essential bills
        const cvCushion = cv > 0.25 ? 1.05 : 1.02;
        calibrated = baseEstimate * cvCushion;
      } else if (pillar === 'myself') {
        // Curb rising discretionary creep by 8%, otherwise hold true habit
        calibrated = trendDirection === 'rising' ? baseEstimate * 0.92 : baseEstimate;
      } else if (pillar === 'investments') {
        calibrated = Math.max(baseEstimate, medianVal);
      }
    } else if (mode === 'saver') {
      if (pillar === 'obligations') {
        // Keep essentials tight to median/recency blend without inflating
        calibrated = Math.min(baseEstimate, medianVal > 0 ? medianVal * 1.02 : baseEstimate);
      } else if (pillar === 'myself') {
        // Lean saver cuts lifestyle 15% (20% if rising)
        calibrated = trendDirection === 'rising' ? baseEstimate * 0.8 : baseEstimate * 0.85;
      } else if (pillar === 'investments') {
        calibrated = baseEstimate * 1.05;
      }
    } else if (mode === 'comfortable') {
      if (pillar === 'obligations') {
        calibrated = Math.max(baseEstimate * 1.08, p70Val > 0 ? p70Val * 1.04 : baseEstimate * 1.08);
      } else if (pillar === 'myself') {
        calibrated = Math.max(baseEstimate * 1.06, p70Val > 0 ? p70Val : baseEstimate * 1.06);
      } else if (pillar === 'investments') {
        calibrated = baseEstimate;
      }
    }

    // Always respect active recurring subscription floor
    const finalAmt = roundToStep(Math.max(calibrated, subFloor));
    if (finalAmt <= 0) continue;

    // Confidence & pattern tag
    const confidence: 'high' | 'medium' | 'low' =
      subFloor >= finalAmt * 0.6 || (activeRatio >= 0.6 && activeCount >= 2 && cv < 0.35)
        ? 'high'
        : activeRatio >= 0.35 || activeCount >= 2
          ? 'medium'
          : 'low';

    let patternTag = 'Steady Habit';
    if (subFloor > 0 && subFloor >= finalAmt * 0.65) {
      patternTag = 'Recurring Floor';
    } else if (outliersDampenedCount > 0) {
      patternTag = 'Outlier Dampened';
    } else if (seasonalMatched) {
      patternTag = 'Seasonal Match';
    } else if (isSporadic) {
      patternTag = 'Sporadic Sinking';
    } else if (trendDirection === 'rising') {
      patternTag = `Rising +${trendPct}%`;
    } else if (trendDirection === 'falling') {
      patternTag = `Cooling ${trendPct}%`;
    } else if (cv < 0.15 && activeCount >= 2) {
      patternTag = 'Fixed Habit';
    }

    const reasonParts: string[] = [];
    if (activeCount > 0) {
      reasonParts.push(
        `Active in ${activeCount}/${Math.max(1, totalPeriods)} periods (median ${Math.round(medianVal)} MAD, recency avg ${Math.round(recencyWeightedMean)} MAD)`,
      );
    }
    if (subFloor > 0) {
      reasonParts.push(`protects ${subFloor} MAD/mo in recurring bills`);
    }
    if (outliersDampenedCount > 0) {
      reasonParts.push(`${outliersDampenedCount} extreme outlier spike dampened`);
    }
    if (seasonalMatched) {
      reasonParts.push(`calibrated with prior ${monthLabel(targetYear, targetMonth).split(' ')[0]} spend`);
    }
    if (mode === 'saver' && pillar === 'myself') {
      reasonParts.push(
        trendDirection === 'rising' ? 'trimmed 20% to curb upward drift' : 'trimmed 15% for lean bank retention',
      );
    } else if (mode === 'balanced' && pillar === 'myself' && trendDirection === 'rising') {
      reasonParts.push('trimmed 8% to gently curb rising drift');
    } else if (mode === 'comfortable' && pillar !== 'investments') {
      reasonParts.push('cushioned toward P70 comfort range');
    }

    const medReimbStrippedForCat =
      category === '🩺 Health & Medical'
        ? periods.reduce((s, p) => s + (p.categoryNetSpend[category]?.reimbursed || 0), 0)
        : 0;
    if (category === '🩺 Health & Medical' && medProfile.planId !== 'none') {
      if (medReimbStrippedForCat > 0) {
        if (patternTag === 'Steady Habit' || patternTag === 'Sporadic Sinking' || patternTag === 'Fixed Habit') {
          patternTag = 'Net of Insurance';
        }
        reasonParts.push(
          `calibrated on net out-of-pocket spend after ${Math.round(medReimbStrippedForCat)} MAD in ${medInsurerName} reimbursements`,
        );
      } else {
        reasonParts.push(`net-aware for ${medInsurerName} coverage`);
      }
    }

    workingItems.push({
      category,
      pillar,
      amount: finalAmt,
      floorAmount: subFloor,
      historicalNetAvgMad: Math.round(cleanedMean),
      historicalMedianMad: Math.round(medianVal),
      subscriptionFloorMad: subFloor,
      activePeriodsCount: activeCount,
      confidence,
      patternTag,
      trendDirection,
      trendPct,
      volatilityCv: Math.round(cv * 100) / 100,
      outliersDampenedCount,
      seasonalMatched,
      reasoning: `${reasonParts.join('; ')}.`,
    });
  }

  // 5. Zero-history graceful fallback (brand new user with no expenses yet)
  if (workingItems.length === 0 && targetIncome > 0) {
    const starterHealthPct = medPreset.recommendedBudgetIncomePct;
    const starterHousingTrim = starterHealthPct >= 0.04 ? 0.02 : 0.01;
    const starterMap: Record<string, number> =
      mode === 'saver'
        ? {
            '🏢 Housing & Utilities': 0.25 - starterHousingTrim,
            '🛒 Groceries': 0.14,
            '🚗 Transportation': 0.08,
            '🩺 Health & Medical': starterHealthPct,
            '📱 Telecom & Subscriptions': 0.05,
            '🍔 Dining & Takeaway': 0.06,
            '☕ Coffee & Quick Food': 0.03,
            '👕 Personal & Clothing': 0.04,
            '📈 Investments': 0.1,
          }
        : mode === 'comfortable'
          ? {
              '🏢 Housing & Utilities': 0.28 - starterHousingTrim,
              '🛒 Groceries': 0.16,
              '🚗 Transportation': 0.1,
              '🩺 Health & Medical': starterHealthPct,
              '📱 Telecom & Subscriptions': 0.06,
              '🍔 Dining & Takeaway': 0.11,
              '☕ Coffee & Quick Food': 0.05,
              '👕 Personal & Clothing': 0.06,
              '🎬 Entertainment': 0.04,
              '📈 Investments': 0.04,
            }
          : {
              '🏢 Housing & Utilities': 0.26 - starterHousingTrim,
              '🛒 Groceries': 0.15,
              '🚗 Transportation': 0.09,
              '🩺 Health & Medical': starterHealthPct,
              '📱 Telecom & Subscriptions': 0.05,
              '🍔 Dining & Takeaway': 0.09,
              '☕ Coffee & Quick Food': 0.04,
              '👕 Personal & Clothing': 0.05,
              '🎬 Entertainment': 0.04,
              '📈 Investments': 0.08,
            };

    for (const [cat, ratio] of Object.entries(starterMap)) {
      const subFloor = Math.round(subFloorByCategory[cat] || 0);
      const amt = roundToStep(Math.max(targetIncome * ratio, subFloor));
      const isStarterHealth = cat === '🩺 Health & Medical';
      workingItems.push({
        category: cat,
        pillar: getCategoryPillar(cat),
        amount: amt,
        floorAmount: subFloor,
        historicalNetAvgMad: 0,
        historicalMedianMad: 0,
        subscriptionFloorMad: subFloor,
        activePeriodsCount: 0,
        confidence: 'low',
        patternTag: isStarterHealth && medProfile.planId !== 'none' ? 'Net of Insurance' : 'Starter Baseline',
        trendDirection: 'new',
        trendPct: 0,
        volatilityCv: 0,
        outliersDampenedCount: 0,
        seasonalMatched: false,
        reasoning: isStarterHealth
          ? medProfile.planId !== 'none'
            ? `Sized to ${Math.round(starterHealthPct * 100)}% net out-of-pocket baseline for your ${medInsurerName} coverage.`
            : `Sized to ${Math.round(starterHealthPct * 100)}% self-pay medical buffer (no insurance active).`
          : 'Starter allocation — auto-calibrates automatically once historical financial periods accumulate.',
      });
    }
  }

  // 6. Enforce Minimum Bank Retention Floor & 100%-of-Net-Income Reconciliation
  let minSavingsFloorEnforced = false;
  if (targetIncome > 0) {
    const desiredRetentionMad = Math.round((targetIncome * effectiveMinSavingsPct) / 100);
    const maxNonSavingsAllowed = Math.max(0, targetIncome - desiredRetentionMad);
    const sumNonSavings = () => workingItems.reduce((s, item) => s + item.amount, 0);

    let excess = sumNonSavings() - maxNonSavingsAllowed;
    if (excess > 0) {
      minSavingsFloorEnforced = true;

      // Pass 1: Trim discretionary 'myself' categories down to their floor (never below subscription floor)
      const trimBucket = (
        predicate: (item: (typeof workingItems)[number]) => boolean,
        keepMinRatio: number,
      ) => {
        if (excess <= 0) return;
        const candidates = workingItems.filter(predicate);
        const reducibleTotal = candidates.reduce((s, item) => {
          const minKeep = Math.max(item.floorAmount, Math.round(item.amount * keepMinRatio));
          return s + Math.max(0, item.amount - minKeep);
        }, 0);
        if (reducibleTotal <= 0) return;
        const cutRatio = Math.min(1, excess / reducibleTotal);
        for (const item of candidates) {
          const minKeep = Math.max(item.floorAmount, Math.round(item.amount * keepMinRatio));
          const maxCut = Math.max(0, item.amount - minKeep);
          const cut = Math.round(maxCut * cutRatio);
          if (cut > 0) {
            item.amount = Math.max(minKeep, item.amount - cut);
            item.reasoning = `${item.reasoning} Scaled -${cut} MAD to protect your ${effectiveMinSavingsPct}% Bank Retention floor.`;
          }
        }
        excess = sumNonSavings() - maxNonSavingsAllowed;
      };

      // Priority 1: trim discretionary lifestyle up to 45%
      trimBucket((i) => i.pillar === 'myself', 0.55);
      // Priority 2: trim investments up to 40% if still over budget
      trimBucket((i) => i.pillar === 'investments', 0.6);
      // Priority 3: trim flexible obligations (not below subscription floor) up to 25%
      trimBucket((i) => i.pillar === 'obligations' && i.category !== '💳 Debt & Obligations', 0.75);
      // Priority 4: hard cap to ensure total never exceeds 100% of net income
      const hardExcess = sumNonSavings() - targetIncome;
      if (hardExcess > 0) {
        const total = sumNonSavings();
        const factor = total > 0 ? targetIncome / total : 1;
        for (const item of workingItems) {
          item.amount = Math.max(0, Math.floor(item.amount * factor));
        }
      }
    }
  }

  // 7. Compute Bank-as-Savings Remainder ('🛟 Emergency & goals Fund')
  const nonSavingsSum = workingItems.reduce((s, item) => s + item.amount, 0);
  const retainedInBankMad = targetIncome > 0 ? Math.max(0, Math.round(targetIncome - nonSavingsSum)) : 0;

  if (retainedInBankMad > 0 || targetIncome > 0) {
    const retainedPct = targetIncome > 0 ? ((retainedInBankMad / targetIncome) * 100).toFixed(1) : '0.0';
    const goalNote =
      goalMonthlyPacingMad > 0
        ? ` Covers ${Math.min(100, Math.round((retainedInBankMad / goalMonthlyPacingMad) * 100))}% of your ${goalMonthlyPacingMad} MAD/mo active goal pacing.`
        : '';
    workingItems.push({
      category: '🛟 Emergency & goals Fund',
      pillar: 'savings',
      amount: retainedInBankMad,
      floorAmount: 0,
      historicalNetAvgMad:
        periods.length > 0
          ? Math.round(periods.reduce((s, p) => s + p.retainedInBankMad, 0) / periods.length)
          : 0,
      historicalMedianMad: Math.round(computeMedian(periods.map((p) => p.retainedInBankMad))),
      subscriptionFloorMad: 0,
      activePeriodsCount: periods.length,
      confidence: 'high',
      patternTag: minSavingsFloorEnforced ? `${effectiveMinSavingsPct}% Floor Protected` : 'Bank Retention',
      trendDirection: 'stable',
      trendPct: 0,
      volatilityCv: 0,
      outliersDampenedCount: 0,
      seasonalMatched: false,
      reasoning: `Zero-Transaction Bank Retention: ${retainedInBankMad} MAD (${retainedPct}% of net income) stays untouched in your bank after all obligations, lifestyle, and investments.${goalNote}`,
    });
  }

  // 8. Final sorted allocations & pillar rollup
  const pillarOrder: Record<string, number> = { obligations: 1, myself: 2, investments: 3, savings: 4 };
  const allocations: SmartPatternCategoryAllocation[] = workingItems
    .filter((i) => i.amount > 0 || i.category === '🛟 Emergency & goals Fund')
    .map((item) => ({
      category: item.category,
      pillar: item.pillar,
      amount: item.amount,
      pctOfIncome: targetIncome > 0 ? Math.round((item.amount / targetIncome) * 1000) / 10 : 0,
      historicalNetAvgMad: item.historicalNetAvgMad,
      historicalMedianMad: item.historicalMedianMad,
      subscriptionFloorMad: item.subscriptionFloorMad,
      activePeriodsCount: item.activePeriodsCount,
      totalPeriodsAnalyzed: totalPeriods,
      confidence: item.confidence,
      patternTag: item.patternTag,
      trendDirection: item.trendDirection,
      trendPct: item.trendPct,
      volatilityCv: item.volatilityCv,
      outliersDampenedCount: item.outliersDampenedCount,
      seasonalMatched: item.seasonalMatched,
      reasoning: item.reasoning,
    }))
    .sort((a, b) => {
      if (pillarOrder[a.pillar] !== pillarOrder[b.pillar]) {
        return pillarOrder[a.pillar] - pillarOrder[b.pillar];
      }
      return b.amount - a.amount;
    });

  const obligationsMad = allocations.filter((a) => a.pillar === 'obligations').reduce((s, a) => s + a.amount, 0);
  const myselfMad = allocations.filter((a) => a.pillar === 'myself').reduce((s, a) => s + a.amount, 0);
  const investmentsMad = allocations.filter((a) => a.pillar === 'investments').reduce((s, a) => s + a.amount, 0);
  const savingsMad = allocations.filter((a) => a.pillar === 'savings').reduce((s, a) => s + a.amount, 0);

  const pct = (v: number) => (targetIncome > 0 ? Math.round((v / targetIncome) * 1000) / 10 : 0);

  const modeTitle =
    mode === 'saver' ? 'Lean Saver' : mode === 'comfortable' ? 'Cushioned Comfort' : 'Balanced Habit Match';
  const targetPeriodLabel = monthLabel(targetYear, targetMonth);

  const insights: string[] = [];
  if (totalPeriods > 0) {
    insights.push(
      `Analyzed ${totalPeriods} chronological financial period${totalPeriods === 1 ? '' : 's'} (${periods[0].monthName} → ${periods[totalPeriods - 1].monthName}) with exponential recency weighting.`,
    );
  } else {
    insights.push('Initialized from starter ratios & active bills — auto-calibrates as financial periods complete.');
  }
  if (rawPatternAnalysis.totalReimbursementsStrippedMad > 0) {
    insights.push(
      `Stripped ${Math.round(rawPatternAnalysis.totalReimbursementsStrippedMad)} MAD of friend & insurance reimbursements so categories reflect true net out-of-pocket spend.`,
    );
  }
  const medPeriodSummary = summarizeMedicalPeriod({
    transactions,
    year: targetYear,
    month: targetMonth,
    payrolls,
    now,
  });
  if (medProfile.planId !== 'none' && (medPeriodSummary.pendingClaimsCount > 0 || medPeriodSummary.grossPaidMad > 0)) {
    insights.push(
      `Health & Medical uses net out-of-pocket cost under ${medInsurerName} (${Math.round(medPeriodSummary.grossPaidMad)} MAD gross → ${Math.round(medPeriodSummary.netOutOfPocketMad)} MAD net${medPeriodSummary.nonReimbursableMad > 0 ? `, incl. ${Math.round(medPeriodSummary.nonReimbursableMad)} MAD non-covered` : ''}${medPeriodSummary.pendingClaimsCount > 0 ? `, ${medPeriodSummary.pendingClaimsCount} open dossier${medPeriodSummary.pendingClaimsCount === 1 ? '' : 's'} totaling ${Math.round(medPeriodSummary.pendingReimbursementMad)} MAD` : ''}).`,
    );
  }
  if (totalOutliersDampened > 0) {
    insights.push(
      `Dampened ${totalOutliersDampened} extreme one-off spending spike${totalOutliersDampened === 1 ? '' : 's'} so freak months do not distort ${targetPeriodLabel}.`,
    );
  }
  if (activeSubscriptionsMonthlyMad > 0) {
    insights.push(
      `Protected ${Math.round(activeSubscriptionsMonthlyMad)} MAD/mo across active recurring subscriptions & utilities.`,
    );
  }
  if (minSavingsFloorEnforced) {
    insights.push(
      `Scaled flexible lifestyle budgets to guarantee your ${effectiveMinSavingsPct}% Bank Retention floor (${savingsMad} MAD).`,
    );
  }

  const executiveSummary = `Instant ${modeTitle} calibration for ${targetPeriodLabel} across ${totalPeriods} period${totalPeriods === 1 ? '' : 's'} (no AI required): allocates ${obligationsMad} MAD (${pct(obligationsMad)}%) to Obligations, ${myselfMad} MAD (${pct(myselfMad)}%) to Myself, ${investmentsMad} MAD (${pct(investmentsMad)}%) to Investments, and keeps ${savingsMad} MAD (${pct(savingsMad)}%) Retained in Bank.`;

  return {
    engine: 'truespend-smart-pattern-v2',
    mode,
    targetYear,
    targetMonth,
    targetPeriodLabel,
    targetIncomeMad: targetIncome,
    minSavingsPctRequested: effectiveMinSavingsPct,
    minSavingsFloorEnforced,
    totalReimbursementsStrippedMad: rawPatternAnalysis.totalReimbursementsStrippedMad,
    totalOutliersDampened,
    periodsAnalyzedCount: totalPeriods,
    periodsOldestToCurrent: periods,
    executiveSummary,
    insights,
    goalMonthlyPacingMad,
    activeSubscriptionsMonthlyMad: Math.round(activeSubscriptionsMonthlyMad),
    pendingPayableDebtMad: Math.round(pendingPayableDebtMad),
    allocations,
    pillarSummary: {
      obligationsMad,
      obligationsPct: pct(obligationsMad),
      myselfMad,
      myselfPct: pct(myselfMad),
      investmentsMad,
      investmentsPct: pct(investmentsMad),
      retainedInBankMad: savingsMad,
      retainedInBankPct: pct(savingsMad),
    },
    rawPatternAnalysis,
  };
}
