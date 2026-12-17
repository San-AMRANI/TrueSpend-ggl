import { computeMerchantIntelligence } from './merchantIntelligence.js';
import { getCurrentFinancialMonth } from './financialMonth.js';
import { isInMonth, netExpenseOf } from './finance.js';
import { normalizeCategory } from './categories.js';
import type {
  CategoryBudget,
  Goal,
  KPI,
  Payroll,
  Subscription,
  Transaction,
} from '../types/index.js';

export type SpexRoutineKind =
  | 'mid_cycle_pace'
  | 'pre_payday_sweep'
  | 'post_payday_allocation'
  | 'merchant_drift';

export interface ProactiveSpexRoutine {
  id: string;
  kind: SpexRoutineKind;
  badge: string;
  title: string;
  summary: string;
  metricLabel: string;
  metricValue: string;
  tone: 'indigo' | 'emerald' | 'amber' | 'rose';
  ctaLabel: string;
  actionPrompt: string;
}

function round0(n: number): number {
  return Math.round(n);
}

/**
 * Generates deterministic, high-signal proactive copilot briefings for Spex AI
 * so users can trigger 1-tap Simulate → Approve → Execute routines based on
 * their real payday cycle, budgets, merchant drift, and Safe-to-Spend surplus.
 */
export function generateProactiveSpexRoutines(input: {
  kpis: KPI | null;
  transactions: readonly Transaction[];
  budgets: readonly CategoryBudget[];
  goals: readonly Goal[];
  subscriptions: readonly Subscription[];
  payrolls: readonly Payroll[];
  nowMs?: number;
}): ProactiveSpexRoutine[] {
  const {
    kpis,
    transactions,
    budgets,
    goals,
    payrolls,
    nowMs = Date.now(),
  } = input;

  if (!kpis) return [];

  const routines: ProactiveSpexRoutine[] = [];
  const daysUntilPayday = Math.max(0, Number(kpis.daysUntilPayday ?? 15));
  const safeToSpend = Number(kpis.safeToSpend ?? 0);
  const emergencyBuffer = Number(kpis.emergencyBuffer ?? 0);
  const currentFm = getCurrentFinancialMonth(payrolls as Payroll[], new Date(nowMs));

  // Compute cycle elapsed ratio
  const cycleElapsedPct = (() => {
    if (!currentFm) return 50;
    const totalMs = Math.max(86_400_000, currentFm.end.getTime() - currentFm.start.getTime());
    const elapsedMs = Math.max(0, Math.min(totalMs, nowMs - currentFm.start.getTime()));
    return Math.round((elapsedMs / totalMs) * 100);
  })();

  // 1. Post-Payday Allocation Proposal (first 5 days of cycle or recent payroll)
  const recentPayroll = payrolls
    .map((p) => ({ p, ts: new Date(p.confirmedAt || p.scheduledFor).getTime() }))
    .filter(({ ts }) => Number.isFinite(ts) && ts <= nowMs && nowMs - ts <= 5 * 86_400_000)
    .sort((a, b) => b.ts - a.ts)[0];

  if (recentPayroll || (cycleElapsedPct <= 18 && safeToSpend > 1500)) {
    const netSalary = recentPayroll
      ? Number.parseFloat(recentPayroll.p.confirmedAmount || recentPayroll.p.amount) ||
        kpis.monthlyIncome ||
        safeToSpend
      : kpis.monthlyIncome || safeToSpend;
    const topGoal = goals.find(
      (g) => (Number.parseFloat(g.currentAmount) || 0) < (Number.parseFloat(g.targetAmount) || 0),
    );
    const suggestedGoalSlice = Math.max(200, round0(netSalary * 0.15));
    routines.push({
      id: 'routine-post-payday-allocation',
      kind: 'post_payday_allocation',
      badge: 'Post-Payday Routine',
      title: 'Payday Allocation Proposal',
      summary: topGoal
        ? `Fresh cycle liquidity detected. Propose splitting ${round0(netSalary).toLocaleString()} MAD across monthly caps, "${topGoal.name}" (${suggestedGoalSlice.toLocaleString()} MAD), and investments.`
        : `Fresh cycle liquidity detected. Propose a clean Needs / Wants / Savings allocation plan for your ${round0(netSalary).toLocaleString()} MAD cycle inflow.`,
      metricLabel: 'Cycle Inflow',
      metricValue: `${round0(netSalary).toLocaleString()} MAD`,
      tone: 'emerald',
      ctaLabel: 'Simulate Plan',
      actionPrompt: topGoal
        ? `Run my Post-Payday Allocation Routine: I have ${round0(netSalary)} MAD cycle inflow and ${round0(safeToSpend)} MAD Safe-to-Spend. Propose concrete Simulate-before-Execute actions to fund my "${topGoal.name}" goal by ${suggestedGoalSlice} MAD and verify my category budgets for this cycle.`
        : `Run my Post-Payday Allocation Routine: I have ${round0(netSalary)} MAD cycle inflow and ${round0(safeToSpend)} MAD Safe-to-Spend. Propose concrete budget caps and savings transfers I can simulate and approve.`,
    });
  }

  // 2. Pre-Payday Sweep Preview (within 7 days of payday with positive Safe-to-Spend surplus)
  if (daysUntilPayday <= 7 && safeToSpend > 250) {
    const reserveDays = Math.max(1, daysUntilPayday) * Math.max(80, Number(kpis.avgDailySpend || 120));
    const sweepable = Math.max(0, round0(safeToSpend - Math.min(safeToSpend * 0.5, reserveDays)));
    const topGoal = goals.find(
      (g) => (Number.parseFloat(g.currentAmount) || 0) < (Number.parseFloat(g.targetAmount) || 0),
    );
    if (sweepable >= 150) {
      routines.push({
        id: 'routine-pre-payday-sweep',
        kind: 'pre_payday_sweep',
        badge: `${daysUntilPayday}d to Payday`,
        title: 'Pre-Payday Surplus Sweep',
        summary: topGoal
          ? `Projected ${sweepable.toLocaleString()} MAD sweepable surplus while preserving your ${round0(emergencyBuffer).toLocaleString()} MAD buffer. Ready to sweep into "${topGoal.name}".`
          : `Projected ${sweepable.toLocaleString()} MAD sweepable surplus before payday while keeping your emergency buffer intact.`,
        metricLabel: 'Sweepable',
        metricValue: `${sweepable.toLocaleString()} MAD`,
        tone: 'indigo',
        ctaLabel: 'Preview Sweep',
        actionPrompt: topGoal
          ? `Run my Pre-Payday Sweep Routine: I am ${daysUntilPayday} days from payday with ${round0(safeToSpend)} MAD Safe-to-Spend. Simulate sweeping ${sweepable} MAD into my "${topGoal.name}" goal and generate an approval action card.`
          : `Run my Pre-Payday Sweep Routine: I am ${daysUntilPayday} days from payday with ${round0(safeToSpend)} MAD Safe-to-Spend. Recommend how much of the ${sweepable} MAD surplus to sweep into Savings or Investments with an action card I can approve.`,
      });
    }
  }

  // 3. Mid-Cycle Pace Check (flags categories burning faster than cycle elapsed %)
  if (currentFm && budgets.length > 0) {
    const cycleBudgets = budgets.filter(
      (b) => b.year === currentFm.year && b.month === currentFm.month && (Number(b.amount) || 0) > 0,
    );
    const spentByCat = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.type !== 'Expense') continue;
      if (!isInMonth(tx, currentFm.year, currentFm.month, payrolls as Payroll[])) continue;
      const cat = normalizeCategory(tx.category || '');
      spentByCat.set(cat, (spentByCat.get(cat) || 0) + netExpenseOf(tx));
    }

    const pacingHot = cycleBudgets
      .map((b) => {
        const cat = normalizeCategory(b.category);
        const cap = Number(b.amount) || 0;
        const spent = spentByCat.get(cat) || 0;
        const usedPct = cap > 0 ? Math.round((spent / cap) * 100) : 0;
        return { category: cat, cap, spent, usedPct, excessPct: usedPct - Math.max(20, cycleElapsedPct) };
      })
      .filter((x) => x.usedPct >= 70 && x.excessPct >= 15)
      .sort((a, b) => b.usedPct - a.usedPct);

    if (pacingHot.length > 0) {
      const hottest = pacingHot[0];
      const cleanCat = hottest.category.replace(/^[^\w\s]+\s*/, '');
      routines.push({
        id: 'routine-mid-cycle-pace',
        kind: 'mid_cycle_pace',
        badge: `Cycle ${cycleElapsedPct}% Elapsed`,
        title: `Pace Alert: ${cleanCat}`,
        summary: `${cleanCat} is at ${hottest.usedPct}% of its ${round0(hottest.cap).toLocaleString()} MAD cap (${round0(hottest.spent).toLocaleString()} MAD spent) with ${daysUntilPayday}d left.`,
        metricLabel: 'Budget Used',
        metricValue: `${hottest.usedPct}%`,
        tone: hottest.usedPct >= 100 ? 'rose' : 'amber',
        ctaLabel: 'Rebalance Cap',
        actionPrompt: `Run my Mid-Cycle Pace Check: "${hottest.category}" is at ${hottest.usedPct}% (${round0(hottest.spent)} / ${round0(hottest.cap)} MAD) while only ${cycleElapsedPct}% of the cycle has elapsed. Diagnose why and propose a Simulate-before-Execute budget adjustment or daily cap plan.`,
      });
    }
  }

  // 4. Merchant Drift Briefing
  const merchantReport = computeMerchantIntelligence(transactions, nowMs);
  if (merchantReport.driftAlerts.length > 0) {
    const topDrift = merchantReport.driftAlerts[0];
    routines.push({
      id: 'routine-merchant-drift',
      kind: 'merchant_drift',
      badge: 'Merchant Drift',
      title: `${topDrift.merchant} Up +${topDrift.driftPct}%`,
      summary: topDrift.message,
      metricLabel: '30d Delta',
      metricValue: `+${round0(topDrift.driftDeltaMad).toLocaleString()} MAD`,
      tone: topDrift.severity === 'high' ? 'rose' : 'amber',
      ctaLabel: 'Audit Merchant',
      actionPrompt: `Audit my spending drift at "${topDrift.merchant}" (${topDrift.primaryCategory}): I spent ${round0(topDrift.current30dSpend)} MAD over the last 30 days vs my ${round0(topDrift.priorAvg30dSpend)} MAD monthly baseline (+${topDrift.driftPct}%). Break down the recent visits and suggest a concrete monthly cap action.`,
    });
  }

  // Always offer a helpful Mid-Cycle Pace Check if user has data and fewer than 2 routines triggered
  if (routines.length === 0) {
    const dailyRemaining = Number(kpis.dailyRemaining ?? 0);
    routines.push({
      id: 'routine-general-pace',
      kind: 'mid_cycle_pace',
      badge: `Cycle ${cycleElapsedPct}% Elapsed`,
      title: 'Mid-Cycle Pace & Runway Check',
      summary: `${daysUntilPayday} days until payday with ${round0(safeToSpend).toLocaleString()} MAD Safe-to-Spend and ${round0(dailyRemaining).toLocaleString()} MAD left in today's allowance.`,
      metricLabel: 'Safe-to-Spend',
      metricValue: `${round0(safeToSpend).toLocaleString()} MAD`,
      tone: safeToSpend < emergencyBuffer ? 'amber' : 'indigo',
      ctaLabel: 'Run Checkup',
      actionPrompt: `Run my Mid-Cycle Pace Check: I am ${cycleElapsedPct}% through my cycle with ${daysUntilPayday} days to payday and ${round0(safeToSpend)} MAD Safe-to-Spend. Audit my burn rate, flag any category at risk, and propose actionable next steps I can simulate.`,
    });
  }

  return routines.slice(0, 3);
}
