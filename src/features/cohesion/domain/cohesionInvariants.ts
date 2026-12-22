/**
 * Phase 4 — Cross-Feature Cohesion & Financial Integrity Invariants.
 *
 * Pure, framework-free domain module (zero React, Express, or DOM dependencies).
 * Enforces Roadmap §4.1–§4.10 invariants:
 * - Prevents multiple goals from double-counting a single savings wallet (§4.8).
 * - Prevents linked payrolls and commitments from double-counting in cash-flow forecasts (§4.4, §4.6).
 * - Classifies balance, FX rate, and market quote data freshness consistently (§4.1, §4.2, §4.9).
 * - Exposes exact Safe-to-Spend composition using BigInt minor-unit arithmetic (§4.1).
 */

import { addMoney, roundMoney, subMoney, sumMoney } from '../../../lib/money.js';

export interface WalletForGoalAudit {
  id: string;
  name: string;
  balance: number | string;
  type?: string | null;
}

export interface GoalForAllocationAudit {
  id: string;
  name: string;
  walletId?: string | null;
  currentAmount: number | string;
  targetAmount: number | string;
  fundingMode?: 'manual' | 'mirrored_wallet' | 'allocated_slice' | string | null;
}

export interface SavingsWalletAllocationIssue {
  walletId: string;
  walletName: string;
  walletBalanceMad: number;
  totalAllocatedMad: number;
  overAllocatedByMad: number;
  goalIds: string[];
  goalNames: string[];
  reason: 'multiple_mirrored_goals' | 'allocation_exceeds_wallet_balance';
  message: string;
}

/**
 * Detects when multiple goals linked to the same savings wallet would double-count
 * that wallet's balance or exceed its available funds (Roadmap §4.8).
 */
export function detectOverAllocatedSavingsWallets(
  goals: ReadonlyArray<GoalForAllocationAudit>,
  wallets: ReadonlyArray<WalletForGoalAudit>
): SavingsWalletAllocationIssue[] {
  const walletMap = new Map(wallets.map((w) => [w.id, w]));
  const goalsByWallet = new Map<string, GoalForAllocationAudit[]>();

  for (const goal of goals) {
    if (!goal.walletId) continue;
    const list = goalsByWallet.get(goal.walletId) || [];
    list.push(goal);
    goalsByWallet.set(goal.walletId, list);
  }

  const issues: SavingsWalletAllocationIssue[] = [];

  for (const [walletId, linkedGoals] of goalsByWallet.entries()) {
    const wallet = walletMap.get(walletId);
    if (!wallet) continue;

    const walletBalanceMad = Math.max(0, roundMoney(wallet.balance, 2));
    const mirroredGoals = linkedGoals.filter(
      (g) => (g.fundingMode || 'mirrored_wallet') === 'mirrored_wallet'
    );

    if (mirroredGoals.length >= 2) {
      const totalAllocatedMad = sumMoney(
        mirroredGoals.map(() => walletBalanceMad),
        2
      );
      const overAllocatedByMad = Math.max(
        0,
        subMoney(totalAllocatedMad, walletBalanceMad, 2)
      );
      issues.push({
        walletId,
        walletName: wallet.name,
        walletBalanceMad,
        totalAllocatedMad,
        overAllocatedByMad,
        goalIds: mirroredGoals.map((g) => g.id),
        goalNames: mirroredGoals.map((g) => g.name),
        reason: 'multiple_mirrored_goals',
        message: `${mirroredGoals.length} goals mirror "${wallet.name}" simultaneously — switch to allocated slices to avoid double-counting ${walletBalanceMad.toFixed(2)} MAD.`,
      });
      continue;
    }

    const totalAllocatedMad = sumMoney(
      linkedGoals.map((g) => Math.max(0, roundMoney(g.currentAmount, 2))),
      2
    );
    const overAllocatedByMad = subMoney(totalAllocatedMad, walletBalanceMad, 2);
    if (overAllocatedByMad > 0.01) {
      issues.push({
        walletId,
        walletName: wallet.name,
        walletBalanceMad,
        totalAllocatedMad,
        overAllocatedByMad,
        goalIds: linkedGoals.map((g) => g.id),
        goalNames: linkedGoals.map((g) => g.name),
        reason: 'allocation_exceeds_wallet_balance',
        message: `Goals linked to "${wallet.name}" allocate ${totalAllocatedMad.toFixed(2)} MAD, exceeding the wallet balance by ${overAllocatedByMad.toFixed(2)} MAD.`,
      });
    }
  }

  return issues;
}

export interface ForecastObligationItem {
  id: string;
  sourceType: 'payroll' | 'subscription' | 'debt_installment' | 'recurring_income' | 'planned_bill' | string;
  sourceId: string;
  expectedDate: string; // YYYY-MM-DD
  amountMad: number | string;
  status?: string | null;
  linkedTransactionId?: string | null;
}

export interface DeduplicatedObligationsResult<T extends ForecastObligationItem> {
  unique: T[];
  removedDuplicates: Array<{ item: T; reason: 'already_posted_transaction' | 'duplicate_source_date' }>;
}

/**
 * Ensures the same payroll, debt installment, or recurring obligation never appears
 * twice in cash-flow projections (Roadmap §4.4 & §4.6).
 */
export function deduplicateForecastObligations<T extends ForecastObligationItem>(
  obligations: ReadonlyArray<T>,
  postedTransactionIds: ReadonlySet<string> = new Set()
): DeduplicatedObligationsResult<T> {
  const unique: T[] = [];
  const removedDuplicates: Array<{
    item: T;
    reason: 'already_posted_transaction' | 'duplicate_source_date';
  }> = [];

  const seenSourceDateKeys = new Set<string>();
  const seenLinkedTxIds = new Set<string>(postedTransactionIds);

  for (const item of obligations) {
    const linkedTxId = item.linkedTransactionId?.trim();
    if (linkedTxId && seenLinkedTxIds.has(linkedTxId)) {
      removedDuplicates.push({ item, reason: 'already_posted_transaction' });
      continue;
    }

    const dayKey = (item.expectedDate || '').slice(0, 10);
    const sourceKey = `${item.sourceType.toLowerCase()}::${item.sourceId}::${dayKey}`;
    if (seenSourceDateKeys.has(sourceKey)) {
      removedDuplicates.push({ item, reason: 'duplicate_source_date' });
      continue;
    }

    seenSourceDateKeys.add(sourceKey);
    if (linkedTxId) {
      seenLinkedTxIds.add(linkedTxId);
    }
    unique.push(item);
  }

  return { unique, removedDuplicates };
}

export type DataFreshnessLevel = 'fresh' | 'aging' | 'stale' | 'unknown';

export interface DataFreshnessAssessment {
  level: DataFreshnessLevel;
  ageMinutes: number | null;
  label: string;
  isReliableAsLive: boolean;
}

/**
 * Classifies freshness for account balances, FX rates, and market quotes so stale
 * prices never masquerade as live values (Roadmap §4.1, §4.2, §4.9).
 */
export function classifyDataFreshness(
  updatedAt: string | Date | number | null | undefined,
  options: {
    nowMs?: number;
    freshMaxMinutes?: number;
    agingMaxMinutes?: number;
  } = {}
): DataFreshnessAssessment {
  if (updatedAt === null || updatedAt === undefined || updatedAt === '') {
    return {
      level: 'unknown',
      ageMinutes: null,
      label: 'Update time unknown',
      isReliableAsLive: false,
    };
  }

  const parsedMs =
    updatedAt instanceof Date
      ? updatedAt.getTime()
      : typeof updatedAt === 'number'
      ? updatedAt
      : Date.parse(String(updatedAt));

  if (!Number.isFinite(parsedMs)) {
    return {
      level: 'unknown',
      ageMinutes: null,
      label: 'Update time unknown',
      isReliableAsLive: false,
    };
  }

  const nowMs = options.nowMs ?? Date.now();
  const ageMinutes = Math.max(0, Math.round((nowMs - parsedMs) / 60_000));
  const freshMax = options.freshMaxMinutes ?? 30;
  const agingMax = options.agingMaxMinutes ?? 1440; // 24 hours

  if (ageMinutes <= freshMax) {
    return {
      level: 'fresh',
      ageMinutes,
      label: ageMinutes <= 1 ? 'Just updated' : `Updated ${ageMinutes}m ago`,
      isReliableAsLive: true,
    };
  }

  if (ageMinutes <= agingMax) {
    const hours = Math.max(1, Math.round(ageMinutes / 60));
    return {
      level: 'aging',
      ageMinutes,
      label: `Updated ${hours}h ago`,
      isReliableAsLive: true,
    };
  }

  const days = Math.max(1, Math.round(ageMinutes / 1440));
  return {
    level: 'stale',
    ageMinutes,
    label: `Stale (${days}d ago)`,
    isReliableAsLive: false,
  };
}

export interface SafeToSpendCompositionInput {
  liquidSpendingBalanceMad: number | string;
  protectedReservesMad?: number | string;
  upcomingBillsBeforePaydayMad?: number | string;
  creditCardDueBeforePaydayMad?: number | string;
  daysUntilPayday?: number;
}

export interface SafeToSpendComposition {
  liquidSpendingBalanceMad: number;
  protectedReservesMad: number;
  upcomingBillsBeforePaydayMad: number;
  creditCardDueBeforePaydayMad: number;
  totalReservedMad: number;
  safeToSpendMad: number;
  dailyAllowanceMad: number;
  dailyAllowanceExplanation: string;
}

/**
 * Exact, auditable Safe-to-Spend & daily allowance calculation (Roadmap §4.1).
 * Keeps liquid spending money, protected reserves, and due liabilities strictly separated.
 */
export function computeSafeToSpendComposition(
  input: SafeToSpendCompositionInput
): SafeToSpendComposition {
  const liquid = roundMoney(input.liquidSpendingBalanceMad, 2);
  const protectedReserves = Math.max(0, roundMoney(input.protectedReservesMad ?? 0, 2));
  const upcomingBills = Math.max(0, roundMoney(input.upcomingBillsBeforePaydayMad ?? 0, 2));
  const creditDue = Math.max(0, roundMoney(input.creditCardDueBeforePaydayMad ?? 0, 2));

  const totalReservedMad = addMoney(
    protectedReserves,
    addMoney(upcomingBills, creditDue, 2),
    2
  );
  const safeToSpendMad = subMoney(liquid, totalReservedMad, 2);

  const rawDays = input.daysUntilPayday;
  const days =
    typeof rawDays === 'number' && Number.isFinite(rawDays)
      ? Math.max(0, Math.floor(rawDays))
      : 0;

  if (days <= 0) {
    return {
      liquidSpendingBalanceMad: liquid,
      protectedReservesMad: protectedReserves,
      upcomingBillsBeforePaydayMad: upcomingBills,
      creditCardDueBeforePaydayMad: creditDue,
      totalReservedMad,
      safeToSpendMad,
      dailyAllowanceMad: Math.max(0, safeToSpendMad),
      dailyAllowanceExplanation: 'Payday / final day of cycle — remaining safe balance applies today.',
    };
  }

  const dailyAllowanceMad = Math.max(0, roundMoney(safeToSpendMad / days, 2));
  return {
    liquidSpendingBalanceMad: liquid,
    protectedReservesMad: protectedReserves,
    upcomingBillsBeforePaydayMad: upcomingBills,
    creditCardDueBeforePaydayMad: creditDue,
    totalReservedMad,
    safeToSpendMad,
    dailyAllowanceMad,
    dailyAllowanceExplanation: `Split evenly across ${days} day${days === 1 ? '' : 's'} remaining until payday.`,
  };
}
