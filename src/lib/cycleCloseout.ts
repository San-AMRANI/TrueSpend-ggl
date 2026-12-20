import { isReimbursementIncome, reimbursedAmountOf } from './finance.js';

export type PocketSweepMode =
  | 'bank_and_cash_recover'
  | 'main_bank_only'
  | 'safe_surplus_only'
  | 'all_pocket_no_recover'
  | 'disabled';

export const VALID_POCKET_SWEEP_MODES: readonly PocketSweepMode[] = [
  'bank_and_cash_recover',
  'main_bank_only',
  'safe_surplus_only',
  'all_pocket_no_recover',
  'disabled',
] as const;

export interface CloseoutWalletInput {
  id: string;
  name: string;
  type: string;
  isMain?: boolean | null;
  accountSubtype?: string | null;
}

export interface SweepTransferPlanItem {
  sourceWalletId: string;
  sourceWalletName: string;
  sourceWalletType: string;
  amountMad: number;
  kind: 'bank_sweep' | 'cash_sweep';
}

export interface CashRecoveryPlanItem {
  sourceBankWalletId: string;
  sourceBankWalletName: string;
  destinationCashWalletId: string;
  destinationCashWalletName: string;
  destinationWalletType?: string;
  amountMad: number;
}

export interface MonthlyPocketSweepPlan {
  sweepMode: PocketSweepMode;
  depositWalletId: string | null;
  depositWalletName: string | null;
  protectedPayablesMad: number;
  sweeps: SweepTransferPlanItem[];
  /** All Phase 3 spendable-wallet recoveries (Cash + any swept secondary Bank wallets). */
  walletRecoveries: CashRecoveryPlanItem[];
  /** Backward-compatible alias for `walletRecoveries`. */
  cashRecoveries: CashRecoveryPlanItem[];
  sweptBankAmountMad: number;
  sweptCashAmountMad: number;
  totalSweptAmountMad: number;
  recoveredCashAmountMad: number;
  /** Guaranteed >= 0 resulting balance on the deposit wallet after Phase 1 + Phase 2 + Phase 3. */
  projectedDepositWalletBalanceMad: number;
}

export interface ClosingPeriodInfo {
  closingYear: number;
  closingMonth: number;
  closingCycleKey: string;
  incomingYear: number;
  incomingMonth: number;
  isYearEnd: boolean;
  closingCalendarYear: number;
}

export interface DueBeforePaydayResult {
  totalMad: number;
  billCount: number;
  items: Array<{
    id: string;
    title: string;
    amountMad: number;
    dueDate: string;
    source: 'payable' | 'occurrence' | 'subscription';
  }>;
}

export interface YearlyMonthMetric {
  month: number; // 1..12
  label: string;
  earnedIncomeMad: number;
  livingSpendMad: number;
  savedMad: number;
  investedMad: number;
  netCashflowMad: number;
  savingsRatePercent: number;
  transactionCount: number;
}

export interface YearlyAuditSummary {
  year: number;
  generatedAt: string;
  earnedIncomeMad: number;
  reimbursementsExcludedMad: number;
  netLivingSpendMad: number;
  totalSavedAndSweptMad: number;
  totalInvestedMad: number;
  dividendsReceivedMad: number;
  debtRepaidMad: number;
  netCashflowMad: number;
  annualSavingsRatePercent: number;
  totalTransactions: number;
  payrollsConfirmedCount: number;
  monthlyBreakdown: YearlyMonthMetric[];
  bestMonth: { month: number; label: string; savingsRatePercent: number; netCashflowMad: number } | null;
  worstMonth: { month: number; label: string; savingsRatePercent: number; netCashflowMad: number } | null;
  topCategories: Array<{ category: string; amountMad: number; sharePercent: number }>;
  projectsAudit: {
    activeCount: number;
    completedOrExpiredToArchive: Array<{
      id: string;
      name: string;
      status: string;
      endDate: string | null;
      spentInYearMad: number;
      budgetLimitMad: number | null;
    }>;
    totalProjectSpendMad: number;
  };
  subscriptionsAudit: {
    activeCount: number;
    annualizedTotalMad: number;
    monthlySinkingFundMad: number;
    nonMonthlyAnnualTotalMad: number;
    nonMonthlySinkingFundMonthlyMad: number;
    nonMonthlyItems: Array<{
      id: string;
      name: string;
      billingCycle: string;
      cycleAmountMad: number;
      annualizedMad: number;
      monthlyReserveMad: number;
    }>;
  };
  debtCarryForward: {
    openReceivablesCount: number;
    openReceivablesMad: number;
    openPayablesCount: number;
    openPayablesMad: number;
    netDebtPositionMad: number;
  };
  goalsAudit: {
    totalGoalsCount: number;
    completedGoalsCount: number;
    totalFundedMad: number;
    totalTargetMad: number;
  };
  netWorthAudit: {
    startNetWorthMad: number | null;
    endNetWorthMad: number | null;
    deltaNetWorthMad: number | null;
    startSnapshotDate: string | null;
    endSnapshotDate: string | null;
  };
}

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

const isCreditLiabilityWallet = (w: CloseoutWalletInput): boolean =>
  w.accountSubtype === 'CreditCard' || w.accountSubtype === 'Overdraft' || w.accountSubtype === 'BNPL';

const isSpendableWallet = (w: CloseoutWalletInput): boolean =>
  !isCreditLiabilityWallet(w) && (w.type === 'Bank' || w.type === 'Cash');

const toIsoDateDay = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
};

/**
 * Returns a timestamp strictly on the day BEFORE `receivedDate` (21:59:30Z–21:59:58Z)
 * so pre-deposit closeout sweeps belong cleanly to the closing financial period
 * under calendar-day period boundaries across UTC, Morocco (UTC+1), and Americas timezones.
 */
export function computeClosingSweepTimestamp(receivedDate: Date, offsetSeconds = 0): Date {
  const prevDayEndUtc = new Date(
    Date.UTC(
      receivedDate.getUTCFullYear(),
      receivedDate.getUTCMonth(),
      receivedDate.getUTCDate() - 1,
      21,
      59,
      30,
      0
    )
  );
  const clampedOffset = Math.max(0, Math.min(28, offsetSeconds));
  return new Date(prevDayEndUtc.getTime() + clampedOffset * 1000);
}

/**
 * Returns a timestamp strictly AFTER `receivedDate` (a few seconds after salary lands)
 * so post-deposit spendable wallet recoveries belong cleanly to the incoming financial month.
 */
export function computeCashRecoveryTimestamp(receivedDate: Date, index = 0): Date {
  return new Date(receivedDate.getTime() + (2 + index * 2) * 1000);
}

/**
 * Computes unpaid payables & pending bill/commitment occurrences whose due date is
 * strictly BEFORE the planned payday date (`dueDate < plannedPaydayDate`).
 * Bills due ON or AFTER the planned payday are paid from the new month's salary and
 * are intentionally NOT held back from the closing sweep.
 */
export function computeObligationsDueBeforePayday(params: {
  plannedPaydayDate: Date | string;
  debts?: Array<{
    id: string;
    type?: string | null;
    status?: string | null;
    personName?: string | null;
    remainingBalance?: string | number | null;
    dueDate?: Date | string | null;
  }>;
  occurrences?: Array<{
    id: string;
    sourceType?: string | null;
    sourceId?: string | null;
    kind?: string | null;
    title?: string | null;
    status?: string | null;
    expectedAmount?: string | number | null;
    amountExpected?: string | number | null;
    paidAmount?: string | number | null;
    expectedDate?: Date | string | null;
    dueDate?: Date | string | null;
    linkedDebtId?: string | null;
    isNonCashEvent?: boolean | null;
  }>;
  subscriptions?: Array<{
    id: string;
    name?: string | null;
    amount?: string | number | null;
    nextBillingDate?: Date | string | null;
    status?: string | null;
  }>;
}): DueBeforePaydayResult {
  const cutoffDay = toIsoDateDay(params.plannedPaydayDate);
  if (!cutoffDay) {
    return { totalMad: 0, billCount: 0, items: [] };
  }

  const items: DueBeforePaydayResult['items'] = [];
  const coveredDebtIds = new Set<string>();
  const coveredSubIds = new Set<string>();

  for (const occ of params.occurrences || []) {
    if (occ.isNonCashEvent) continue;
    const status = String(occ.status || '').toLowerCase();
    if (status !== 'scheduled' && status !== 'pending' && status !== 'overdue' && status !== 'partial') {
      continue;
    }
    const kind = String(occ.sourceType || occ.kind || '').toLowerCase();
    // Only protect outgoing obligations (bills, subscriptions, payable installments)
    if (
      kind === 'income' ||
      kind === 'recurring_income' ||
      kind === 'payroll' ||
      kind === 'debt_receivable' ||
      kind === 'receivable'
    ) {
      continue;
    }
    const dueDay = toIsoDateDay(occ.expectedDate ?? occ.dueDate);
    if (!dueDay || dueDay >= cutoffDay) continue;
    const expected = Number(occ.expectedAmount ?? occ.amountExpected ?? 0);
    const paid = status === 'partial' ? Number(occ.paidAmount ?? 0) : 0;
    const amt = round2(Math.max(0, expected - paid));
    if (!Number.isFinite(amt) || amt < 0.01) continue;
    if (occ.linkedDebtId) {
      coveredDebtIds.add(occ.linkedDebtId);
    }
    if (occ.sourceId) {
      if (kind === 'debt_installment' || kind === 'debt' || kind === 'payable') {
        coveredDebtIds.add(occ.sourceId);
      } else if (kind === 'subscription') {
        coveredSubIds.add(occ.sourceId);
      }
    }
    items.push({
      id: occ.id,
      title: occ.title || 'Scheduled bill',
      amountMad: amt,
      dueDate: dueDay,
      source: 'occurrence',
    });
  }

  for (const sub of params.subscriptions || []) {
    const status = String(sub.status || '').toLowerCase();
    if (status !== 'active') continue;
    if (coveredSubIds.has(sub.id)) continue;
    const dueDay = toIsoDateDay(sub.nextBillingDate);
    if (!dueDay || dueDay >= cutoffDay) continue;
    const amt = round2(Number(sub.amount || 0));
    if (!Number.isFinite(amt) || amt < 0.01) continue;
    items.push({
      id: sub.id,
      title: sub.name || 'Recurring bill',
      amountMad: amt,
      dueDate: dueDay,
      source: 'subscription',
    });
  }

  for (const debt of params.debts || []) {
    if (debt.type !== 'Payable' || debt.status !== 'Pending') continue;
    if (coveredDebtIds.has(debt.id)) continue;
    const dueDay = toIsoDateDay(debt.dueDate);
    // Only hold back payables explicitly due strictly BEFORE the planned payday
    if (!dueDay || dueDay >= cutoffDay) continue;
    const amt = round2(Number(debt.remainingBalance || 0));
    if (!Number.isFinite(amt) || amt < 0.01) continue;
    items.push({
      id: debt.id,
      title: debt.personName ? `Payable: ${debt.personName}` : 'Unpaid payable',
      amountMad: amt,
      dueDate: dueDay,
      source: 'payable',
    });
  }

  const totalMad = round2(items.reduce((sum, item) => sum + item.amountMad, 0));
  return {
    totalMad,
    billCount: items.length,
    items,
  };
}

/**
 * Matches an incoming manual Income transaction against an `'expected'` payroll within ±12 days
 * so the user can 1-click confirm the planned payroll instead of creating a duplicate deposit.
 */
export function findMatchingExpectedPayroll<
  T extends { id: string; scheduledFor: string | Date; amount: string | number; status?: string | null; walletId?: string | null }
>(
  payrolls: T[],
  txDate: Date | string,
  txAmountMad: number,
  txWalletId?: string | null,
  windowDays = 12
): T | null {
  const target = new Date(txDate);
  if (Number.isNaN(target.getTime()) || !Number.isFinite(txAmountMad) || txAmountMad <= 0) {
    return null;
  }
  const windowMs = windowDays * 86_400_000;

  const candidates = payrolls
    .filter((p) => (p.status || 'expected') === 'expected')
    .map((p) => {
      const pDate = new Date(p.scheduledFor);
      const diffMs = Math.abs(pDate.getTime() - target.getTime());
      const pAmt = Number(p.amount || 0);
      const amountRatio = pAmt > 0 ? Math.abs(txAmountMad - pAmt) / pAmt : 1;
      const sameWallet = Boolean(txWalletId && p.walletId && txWalletId === p.walletId);
      return { payroll: p, diffMs, amountRatio, sameWallet };
    })
    .filter((c) => c.diffMs <= windowMs && (c.amountRatio <= 0.3 || (c.sameWallet && c.amountRatio <= 0.5)))
    .sort((a, b) => a.diffMs - b.diffMs);

  return candidates[0]?.payroll ?? null;
}

/**
 * Computes next calendar month's payroll YYYY-MM-DD date, clamping to the last valid
 * day of shorter months (e.g. Jan 31 -> Feb 28/29).
 */
export function computeNextPayrollDate(
  currentScheduledFor: Date | string,
  preferredPaydayDay?: number | null
): string {
  const parsed = new Date(currentScheduledFor);
  const baseYear = parsed.getUTCFullYear();
  const baseMonth = parsed.getUTCMonth(); // 0-indexed
  const desiredDay =
    preferredPaydayDay && Number.isInteger(preferredPaydayDay) && preferredPaydayDay >= 1 && preferredPaydayDay <= 31
      ? preferredPaydayDay
      : parsed.getUTCDate();

  const targetMonthIndex = baseMonth + 1;
  const targetYear = baseYear + Math.floor(targetMonthIndex / 12);
  const targetMonthZero = targetMonthIndex % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthZero + 1, 0)).getUTCDate();
  const clampedDay = Math.min(desiredDay, daysInTargetMonth);

  return `${targetYear}-${String(targetMonthZero + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

/**
 * Resolves the closing period (YYYY-MM), incoming period (YYYY-MM), and whether
 * this closeout completes a calendar year (closing day falls in December).
 */
export function resolveClosingPeriodInfo(
  scheduledFor: Date | string,
  preferredPaydayDay?: number | null
): ClosingPeriodInfo {
  const scheduled = new Date(scheduledFor);
  const closingYear = scheduled.getUTCFullYear();
  const closingMonth = scheduled.getUTCMonth() + 1;
  const closingCycleKey = `${closingYear}-${String(closingMonth).padStart(2, '0')}`;

  const nextDateStr = computeNextPayrollDate(scheduled, preferredPaydayDay);
  const [nextYearStr, nextMonthStr] = nextDateStr.split('-');
  const incomingYear = Number(nextYearStr);
  const incomingMonth = Number(nextMonthStr);

  // The closing period ends right before the payroll date.
  // For Dec 25 payday -> closingEnd is Dec 24 (month 11, year Y).
  // For Jan 1 payday -> closingEnd is Dec 31 (month 11, year Y-1).
  const closingEnd = new Date(
    Date.UTC(scheduled.getUTCFullYear(), scheduled.getUTCMonth(), scheduled.getUTCDate() - 1, 12, 0, 0)
  );
  const isYearEnd = closingEnd.getUTCMonth() === 11;
  const closingCalendarYear = closingEnd.getUTCFullYear();

  return {
    closingYear,
    closingMonth,
    closingCycleKey,
    incomingYear,
    incomingMonth,
    isYearEnd,
    closingCalendarYear,
  };
}

/**
 * Pure planner for end-of-cycle pocket sweeps & post-deposit spendable-wallet recovery.
 *
 * Key invariants:
 *  1. `depositWallet` (the exact wallet receiving the salary in Phase 2) protects unpaid
 *     obligations due strictly BEFORE the planned payday (`dueBeforePaydayObligationsMad`),
 *     plus `pendingPayablesMad` in `safe_surplus_only` mode. Bills due on/after the planned
 *     payday are NOT held back from the sweep.
 *  2. In `bank_and_cash_recover` mode:
 *     - Phase 1 sweeps excess balance from `depositWallet` AND 100% of all other spendable
 *       wallets (Cash wallets + secondary non-deposit Bank wallets) to Savings at the close
 *       of the ending cycle.
 *     - Phase 2 deposits `incomingSalaryMad` into `depositWallet`.
 *     - Phase 3 restores EVERY non-deposit spendable wallet that was swept back to its exact
 *       pre-sweep physical balance strictly FROM `depositWallet` (because the virtual savings
 *       sweep does not move money in real banks/pockets), capped at `depositWallet`'s available
 *       post-deposit balance (`>= 0`) so NO bank wallet can EVER go negative.
 */
export function planMonthlyPocketSweep(params: {
  wallets: CloseoutWalletInput[];
  walletBalances: Record<string, number>;
  pendingPayablesMad: number;
  /** Unpaid payables & bills due strictly BEFORE the originally planned payday. */
  dueBeforePaydayObligationsMad?: number;
  sweepMode: PocketSweepMode;
  depositWalletId?: string | null;
  destinationSavingsWalletId?: string | null;
  incomingSalaryMad: number;
}): MonthlyPocketSweepPlan {
  const {
    wallets,
    walletBalances,
    pendingPayablesMad,
    dueBeforePaydayObligationsMad = 0,
    sweepMode,
    depositWalletId,
    destinationSavingsWalletId,
    incomingSalaryMad,
  } = params;

  const eligibleWallets = wallets.filter(
    (w) => isSpendableWallet(w) && w.id !== destinationSavingsWalletId
  );

  // Resolve the exact wallet that receives the incoming payroll deposit in Phase 2
  const depositWallet =
    eligibleWallets.find((w) => w.id === depositWalletId) ||
    wallets.find((w) => w.id === depositWalletId && !isCreditLiabilityWallet(w) && w.id !== destinationSavingsWalletId) ||
    eligibleWallets.find((w) => w.type === 'Bank' && w.isMain) ||
    eligibleWallets.find((w) => w.type === 'Bank') ||
    eligibleWallets[0] ||
    null;

  const depositRawBal = depositWallet ? Number(walletBalances[depositWallet.id] ?? 0) : 0;

  if (sweepMode === 'disabled') {
    return {
      sweepMode,
      depositWalletId: depositWallet?.id ?? null,
      depositWalletName: depositWallet?.name ?? null,
      protectedPayablesMad: 0,
      sweeps: [],
      walletRecoveries: [],
      cashRecoveries: [],
      sweptBankAmountMad: 0,
      sweptCashAmountMad: 0,
      totalSweptAmountMad: 0,
      recoveredCashAmountMad: 0,
      projectedDepositWalletBalanceMad: round2(depositRawBal + Math.max(0, incomingSalaryMad)),
    };
  }

  const protectedAmountMad =
    sweepMode === 'safe_surplus_only'
      ? round2(Math.max(0, pendingPayablesMad, dueBeforePaydayObligationsMad))
      : round2(Math.max(0, dueBeforePaydayObligationsMad));

  const sweeps: SweepTransferPlanItem[] = [];
  const walletRecoveries: CashRecoveryPlanItem[] = [];

  let depositSweptMad = 0;

  // 1) Sweep the deposit wallet (protecting obligations due strictly before planned payday)
  if (depositWallet) {
    const rawBal = Number(walletBalances[depositWallet.id] ?? 0);
    const sweepAmt = round2(Math.max(0, rawBal - protectedAmountMad));
    if (sweepAmt >= 0.01) {
      depositSweptMad = sweepAmt;
      sweeps.push({
        sourceWalletId: depositWallet.id,
        sourceWalletName: depositWallet.name,
        sourceWalletType: depositWallet.type,
        amountMad: sweepAmt,
        kind: depositWallet.type === 'Cash' ? 'cash_sweep' : 'bank_sweep',
      });
    }
  }

  // Remaining obligations not covered by depositWallet can still be protected across other spendable wallets
  let remainingProtectionMad = round2(
    Math.max(0, protectedAmountMad - Math.max(0, depositRawBal - depositSweptMad))
  );

  // 2) Sweep other spendable wallets (Cash + any secondary Bank wallets)
  const shouldSweepOtherSpendable =
    sweepMode === 'bank_and_cash_recover' || sweepMode === 'all_pocket_no_recover';

  // Phase 3 recovery MUST come strictly from `depositWallet` after salary lands,
  // and NEVER exceed `depositWallet`'s post-deposit spendable balance (excluding protected bills).
  const depositPostSweepBal = round2(depositRawBal - depositSweptMad);
  const depositAvailableAfterSalary = round2(
    Math.max(0, depositPostSweepBal + Math.max(0, incomingSalaryMad) - Math.min(protectedAmountMad, Math.max(0, depositPostSweepBal)))
  );
  // Absolute ceiling so depositWallet balance itself can NEVER drop below 0
  const hardCeilingAfterSalary = round2(Math.max(0, depositPostSweepBal + Math.max(0, incomingSalaryMad)));
  let remainingRecoveryCapacity = Math.min(depositAvailableAfterSalary, hardCeilingAfterSalary);

  if (shouldSweepOtherSpendable) {
    const otherSpendableWallets = eligibleWallets.filter((w) => w.id !== depositWallet?.id);

    for (const wallet of otherSpendableWallets) {
      const rawBal = round2(Math.max(0, Number(walletBalances[wallet.id] ?? 0)));
      if (rawBal < 0.01) continue;

      const keptForObligations = round2(Math.min(rawBal, remainingProtectionMad));
      remainingProtectionMad = round2(remainingProtectionMad - keptForObligations);

      const sweepAmt = round2(Math.max(0, rawBal - keptForObligations));
      if (sweepAmt < 0.01) continue;

      sweeps.push({
        sourceWalletId: wallet.id,
        sourceWalletName: wallet.name,
        sourceWalletType: wallet.type,
        amountMad: sweepAmt,
        kind: wallet.type === 'Cash' ? 'cash_sweep' : 'bank_sweep',
      });

      // Phase 3: restore exact swept amount back to this spendable wallet from the incoming payroll in depositWallet
      if (sweepMode === 'bank_and_cash_recover' && depositWallet && remainingRecoveryCapacity >= 0.01) {
        const recoverAmt = round2(Math.min(sweepAmt, remainingRecoveryCapacity));
        if (recoverAmt >= 0.01) {
          walletRecoveries.push({
            sourceBankWalletId: depositWallet.id,
            sourceBankWalletName: depositWallet.name,
            destinationCashWalletId: wallet.id,
            destinationCashWalletName: wallet.name,
            destinationWalletType: wallet.type,
            amountMad: recoverAmt,
          });
          remainingRecoveryCapacity = round2(remainingRecoveryCapacity - recoverAmt);
        }
      }
    }
  }

  const sweptBankAmountMad = round2(
    sweeps.filter((s) => s.kind === 'bank_sweep').reduce((sum, s) => sum + s.amountMad, 0)
  );
  const sweptCashAmountMad = round2(
    sweeps.filter((s) => s.kind === 'cash_sweep').reduce((sum, s) => sum + s.amountMad, 0)
  );
  const totalSweptAmountMad = round2(sweptBankAmountMad + sweptCashAmountMad);
  const recoveredCashAmountMad = round2(
    walletRecoveries.reduce((sum, r) => sum + r.amountMad, 0)
  );
  const projectedDepositWalletBalanceMad = round2(
    depositPostSweepBal + Math.max(0, incomingSalaryMad) - recoveredCashAmountMad
  );

  return {
    sweepMode,
    depositWalletId: depositWallet?.id ?? null,
    depositWalletName: depositWallet?.name ?? null,
    protectedPayablesMad: protectedAmountMad,
    sweeps,
    walletRecoveries,
    cashRecoveries: walletRecoveries,
    sweptBankAmountMad,
    sweptCashAmountMad,
    totalSweptAmountMad,
    recoveredCashAmountMad,
    projectedDepositWalletBalanceMad,
  };
}

const INVESTMENT_CATEGORIES = new Set([
  '📈 Investments',
  'Investments & Brokerage',
  'Investments',
  'Investment',
  'Stocks & Crypto',
  'Investment Funding',
  'Trading',
  'Crypto Purchase',
  'Investment Returns & Capital Gains',
  '📈 Investment Returns / Dividends',
]);

const SAVINGS_CATEGORIES = new Set([
  '🛟 Emergency & goals Fund',
  '💰 Savings & Goals',
]);

const DEBT_CATEGORIES = new Set([
  '💳 Debt & Obligations',
  'Debt Repayment',
  'Loan',
]);

const MONTH_LABELS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function annualizeSubscriptionAmount(amount: number, billingCycle: string): number {
  const raw = (billingCycle || 'monthly').trim().toLowerCase();
  if (raw === 'yearly') return amount;
  if (raw === 'every_6_months') return amount * 2;
  if (raw === 'quarterly' || raw === 'every_3_months') return amount * 4;
  if (raw === 'every_2_months') return amount * 6;
  if (raw === 'weekly') return amount * 52;
  if (raw === 'biweekly') return amount * 26;
  const customMonths = raw.match(/^every_(\d+)_months?$/);
  if (customMonths) return (amount * 12) / Math.max(1, parseInt(customMonths[1], 10));
  const customDays = raw.match(/^every_(\d+)_days?$/);
  if (customDays) return (amount * 365) / Math.max(1, parseInt(customDays[1], 10));
  return amount * 12;
}

/**
 * Pure aggregator for the Yearly Financial Audit & Year-End Closeout report.
 */
export function computeYearlyAuditMetrics(params: {
  year: number;
  transactions: any[];
  wallets: CloseoutWalletInput[];
  payrolls: any[];
  subscriptions: any[];
  debts: any[];
  goals: any[];
  contexts: any[];
  snapshots: Array<{ snapshotDate: string; totalNetWorthMad: string | number }>;
  liveNetWorthMad?: number | null;
}): YearlyAuditSummary {
  const {
    year,
    transactions,
    wallets,
    payrolls,
    subscriptions,
    debts,
    goals,
    contexts,
    snapshots,
    liveNetWorthMad = null,
  } = params;

  const walletById = new Map(wallets.map((w) => [w.id, w]));

  const monthlyBuckets: YearlyMonthMetric[] = MONTH_LABELS.map((label, idx) => ({
    month: idx + 1,
    label,
    earnedIncomeMad: 0,
    livingSpendMad: 0,
    savedMad: 0,
    investedMad: 0,
    netCashflowMad: 0,
    savingsRatePercent: 0,
    transactionCount: 0,
  }));

  let earnedIncomeMad = 0;
  let reimbursementsExcludedMad = 0;
  let netLivingSpendMad = 0;
  let totalSavedAndSweptMad = 0;
  let totalInvestedMad = 0;
  let dividendsReceivedMad = 0;
  let debtRepaidMad = 0;
  let totalTransactions = 0;

  const categoryTotals = new Map<string, number>();
  const projectSpendInYear = new Map<string, number>();

  for (const tx of transactions) {
    const dt = new Date(tx.createdAt);
    if (Number.isNaN(dt.getTime()) || dt.getUTCFullYear() !== year) continue;

    const monthIdx = dt.getUTCMonth();
    const bucket = monthlyBuckets[monthIdx];
    const amount = Number(tx.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    totalTransactions += 1;
    bucket.transactionCount += 1;

    const category = tx.category || 'Uncategorized';
    const srcWallet = tx.walletId ? walletById.get(tx.walletId) : undefined;
    const destWalletId = tx.destinationWalletId || tx.toWalletId;
    const destWallet = destWalletId ? walletById.get(destWalletId) : undefined;
    const isInvestmentWalletTx = srcWallet?.type === 'Investment';
    const isSavingsWalletTx = srcWallet?.type === 'Savings';
    const isInvestmentCategory = INVESTMENT_CATEGORIES.has(category);
    const isSavingsCategory = SAVINGS_CATEGORIES.has(category);
    const isPayableTx = tx.linkedDebtType === 'Payable' || category === 'Debt Repayment';

    if (tx.type === 'Income') {
      if (isReimbursementIncome(tx)) {
        reimbursementsExcludedMad += amount;
      } else {
        earnedIncomeMad += amount;
        bucket.earnedIncomeMad += amount;
        if (
          isInvestmentCategory ||
          isInvestmentWalletTx ||
          category.toLowerCase().includes('dividend')
        ) {
          dividendsReceivedMad += amount;
        }
      }
    } else if (tx.type === 'Transfer') {
      const destType = destWallet?.type?.toLowerCase();
      if (destType === 'savings' && !isSavingsWalletTx) {
        totalSavedAndSweptMad += amount;
        bucket.savedMad += amount;
      } else if (destType === 'investment' && !isInvestmentWalletTx) {
        totalInvestedMad += amount;
        bucket.investedMad += amount;
      } else if (!destWallet && isSavingsCategory) {
        totalSavedAndSweptMad += amount;
        bucket.savedMad += amount;
      } else if (!destWallet && isInvestmentCategory) {
        totalInvestedMad += amount;
        bucket.investedMad += amount;
      }
    } else if (tx.type === 'Expense' || tx.type === 'Debt Repayment') {
      const reimbursable = tx.type === 'Expense' && !isPayableTx ? reimbursedAmountOf(tx) : 0;
      const netExpense = Math.max(0, amount - reimbursable);

      if (tx.type === 'Debt Repayment' || DEBT_CATEGORIES.has(category)) {
        debtRepaidMad += netExpense;
      }

      if (isInvestmentCategory || isInvestmentWalletTx) {
        if (!isInvestmentWalletTx) {
          totalInvestedMad += netExpense;
          bucket.investedMad += netExpense;
        }
      } else if (isSavingsCategory) {
        if (!isSavingsWalletTx) {
          totalSavedAndSweptMad += netExpense;
          bucket.savedMad += netExpense;
        }
      } else {
        netLivingSpendMad += netExpense;
        bucket.livingSpendMad += netExpense;
        categoryTotals.set(category, (categoryTotals.get(category) || 0) + netExpense);
        if (tx.contextId) {
          projectSpendInYear.set(
            tx.contextId,
            (projectSpendInYear.get(tx.contextId) || 0) + netExpense
          );
        }
      }
    }
  }

  // Finalize monthly metrics
  for (const b of monthlyBuckets) {
    b.earnedIncomeMad = round2(b.earnedIncomeMad);
    b.livingSpendMad = round2(b.livingSpendMad);
    b.savedMad = round2(b.savedMad);
    b.investedMad = round2(b.investedMad);
    b.netCashflowMad = round2(b.earnedIncomeMad - b.livingSpendMad);
    b.savingsRatePercent =
      b.earnedIncomeMad > 0
        ? round2(((b.earnedIncomeMad - b.livingSpendMad) / b.earnedIncomeMad) * 100)
        : 0;
  }

  const activeMonths = monthlyBuckets.filter((m) => m.earnedIncomeMad > 0 || m.livingSpendMad > 0);
  const sortedByPerf = [...activeMonths].sort((a, b) => {
    if (b.savingsRatePercent !== a.savingsRatePercent) {
      return b.savingsRatePercent - a.savingsRatePercent;
    }
    return b.netCashflowMad - a.netCashflowMad;
  });

  const bestMonth = sortedByPerf.length
    ? {
        month: sortedByPerf[0].month,
        label: sortedByPerf[0].label,
        savingsRatePercent: sortedByPerf[0].savingsRatePercent,
        netCashflowMad: sortedByPerf[0].netCashflowMad,
      }
    : null;
  const worstMonth =
    sortedByPerf.length > 1
      ? {
          month: sortedByPerf[sortedByPerf.length - 1].month,
          label: sortedByPerf[sortedByPerf.length - 1].label,
          savingsRatePercent: sortedByPerf[sortedByPerf.length - 1].savingsRatePercent,
          netCashflowMad: sortedByPerf[sortedByPerf.length - 1].netCashflowMad,
        }
      : bestMonth;

  const topCategories = Array.from(categoryTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([category, amountMad]) => ({
      category,
      amountMad: round2(amountMad),
      sharePercent: netLivingSpendMad > 0 ? round2((amountMad / netLivingSpendMad) * 100) : 0,
    }));

  // Payrolls confirmed in target year
  const payrollsConfirmedCount = payrolls.filter((p) => {
    const dt = new Date(p.confirmedAt || p.scheduledFor);
    return (
      !Number.isNaN(dt.getTime()) &&
      dt.getUTCFullYear() === year &&
      (p.status === 'confirmed' || p.status === 'matched' || Boolean(p.linkedTransactionId))
    );
  }).length;

  // Subscriptions & multi-month sinking-fund audit
  const activeSubs = subscriptions.filter((s) => (s.status || 'active') === 'active');
  let annualizedTotalMad = 0;
  let nonMonthlyAnnualTotalMad = 0;
  const nonMonthlyItems: YearlyAuditSummary['subscriptionsAudit']['nonMonthlyItems'] = [];

  for (const sub of activeSubs) {
    const amt = Number(sub.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const cycle = (sub.billingCycle || 'monthly').toLowerCase();
    const annualized = round2(annualizeSubscriptionAmount(amt, cycle));
    annualizedTotalMad += annualized;
    if (cycle !== 'monthly' && cycle !== 'weekly' && cycle !== 'biweekly') {
      nonMonthlyAnnualTotalMad += annualized;
      nonMonthlyItems.push({
        id: sub.id,
        name: sub.name,
        billingCycle: cycle,
        cycleAmountMad: round2(amt),
        annualizedMad: annualized,
        monthlyReserveMad: round2(annualized / 12),
      });
    }
  }
  nonMonthlyItems.sort((a, b) => b.annualizedMad - a.annualizedMad);

  // Projects / FinancialContexts archival review
  const yearEndCutoff = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
  let activeCount = 0;
  const completedOrExpiredToArchive: YearlyAuditSummary['projectsAudit']['completedOrExpiredToArchive'] = [];
  let totalProjectSpendMad = 0;

  for (const ctx of contexts) {
    const spent = round2(projectSpendInYear.get(ctx.id) || 0);
    totalProjectSpendMad += spent;
    const status = String(ctx.status || 'Active');
    if (status === 'Active') activeCount += 1;
    const endDate = ctx.endDate ? new Date(ctx.endDate) : null;
    const isExpired = endDate && !Number.isNaN(endDate.getTime()) && endDate <= yearEndCutoff;
    if (status === 'Completed' || (status === 'Active' && isExpired)) {
      completedOrExpiredToArchive.push({
        id: ctx.id,
        name: ctx.name,
        status,
        endDate: ctx.endDate ? new Date(ctx.endDate).toISOString().slice(0, 10) : null,
        spentInYearMad: spent,
        budgetLimitMad: ctx.budgetLimit ? round2(Number(ctx.budgetLimit)) : null,
      });
    }
  }

  // Open Debt Carry-Forward Summary
  const openReceivables = debts.filter(
    (d) => d.type === 'Receivable' && d.status !== 'Cleared' && Number(d.remainingBalance || 0) > 0
  );
  const openPayables = debts.filter(
    (d) => d.type === 'Payable' && d.status !== 'Cleared' && Number(d.remainingBalance || 0) > 0
  );
  const openReceivablesMad = round2(
    openReceivables.reduce((sum, d) => sum + Number(d.remainingBalance || 0), 0)
  );
  const openPayablesMad = round2(
    openPayables.reduce((sum, d) => sum + Number(d.remainingBalance || 0), 0)
  );

  // Goals Audit
  let completedGoalsCount = 0;
  let totalFundedMad = 0;
  let totalTargetMad = 0;
  for (const g of goals) {
    const curr = Number(g.currentAmount || 0);
    const target = Number(g.targetAmount || 0);
    totalFundedMad += curr;
    totalTargetMad += target;
    if (target > 0 && curr >= target) {
      completedGoalsCount += 1;
    }
  }

  // Net Worth Growth (First vs Last Snapshot in Target Year)
  const yearSnapshots = snapshots
    .filter((s) => typeof s.snapshotDate === 'string' && s.snapshotDate.startsWith(`${year}-`))
    .sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));

  const startSnap = yearSnapshots[0] || null;
  const endSnap = yearSnapshots.length > 0 ? yearSnapshots[yearSnapshots.length - 1] : null;
  const startNetWorthMad = startSnap ? round2(Number(startSnap.totalNetWorthMad || 0)) : null;
  const endNetWorthMad = endSnap
    ? round2(Number(endSnap.totalNetWorthMad || 0))
    : liveNetWorthMad !== null
    ? round2(liveNetWorthMad)
    : null;
  const deltaNetWorthMad =
    startNetWorthMad !== null && endNetWorthMad !== null
      ? round2(endNetWorthMad - startNetWorthMad)
      : null;

  const netCashflowMad = round2(earnedIncomeMad - netLivingSpendMad);
  const annualSavingsRatePercent =
    earnedIncomeMad > 0
      ? round2(((earnedIncomeMad - netLivingSpendMad) / earnedIncomeMad) * 100)
      : 0;

  return {
    year,
    generatedAt: new Date().toISOString(),
    earnedIncomeMad: round2(earnedIncomeMad),
    reimbursementsExcludedMad: round2(reimbursementsExcludedMad),
    netLivingSpendMad: round2(netLivingSpendMad),
    totalSavedAndSweptMad: round2(totalSavedAndSweptMad),
    totalInvestedMad: round2(totalInvestedMad),
    dividendsReceivedMad: round2(dividendsReceivedMad),
    debtRepaidMad: round2(debtRepaidMad),
    netCashflowMad,
    annualSavingsRatePercent,
    totalTransactions,
    payrollsConfirmedCount,
    monthlyBreakdown: monthlyBuckets,
    bestMonth,
    worstMonth,
    topCategories,
    projectsAudit: {
      activeCount,
      completedOrExpiredToArchive,
      totalProjectSpendMad: round2(totalProjectSpendMad),
    },
    subscriptionsAudit: {
      activeCount: activeSubs.length,
      annualizedTotalMad: round2(annualizedTotalMad),
      monthlySinkingFundMad: round2(annualizedTotalMad / 12),
      nonMonthlyAnnualTotalMad: round2(nonMonthlyAnnualTotalMad),
      nonMonthlySinkingFundMonthlyMad: round2(nonMonthlyAnnualTotalMad / 12),
      nonMonthlyItems,
    },
    debtCarryForward: {
      openReceivablesCount: openReceivables.length,
      openReceivablesMad,
      openPayablesCount: openPayables.length,
      openPayablesMad,
      netDebtPositionMad: round2(openReceivablesMad - openPayablesMad),
    },
    goalsAudit: {
      totalGoalsCount: goals.length,
      completedGoalsCount,
      totalFundedMad: round2(totalFundedMad),
      totalTargetMad: round2(totalTargetMad),
    },
    netWorthAudit: {
      startNetWorthMad,
      endNetWorthMad,
      deltaNetWorthMad,
      startSnapshotDate: startSnap?.snapshotDate || null,
      endSnapshotDate: endSnap?.snapshotDate || null,
    },
  };
}
