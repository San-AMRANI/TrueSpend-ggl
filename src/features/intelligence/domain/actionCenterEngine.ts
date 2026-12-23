/**
 * Pure Financial Action Center Engine (Roadmap §3.4 + §9.4)
 *
 * Synthesizes prioritized, deduplicated, explainable action items across wallets,
 * payrolls, budgets, merchants, debts, and review queues. Framework-free.
 */

import type { DashboardTab } from '../../../types/index.js';
import type { WalletForecastResult } from '../../forecasting/domain/walletForecastEngine.js';
import type { MerchantIntelligenceSuite } from '../../merchants/domain/merchantAnalytics.js';
import { normalizeCategory } from '../../../lib/categories.js';

export type ActionItemSeverity = 'critical' | 'high' | 'medium' | 'low';

export type ActionItemCategory =
  | 'wallet_shortfall'
  | 'unassigned_bill'
  | 'payroll_due'
  | 'debt_due'
  | 'review_inbox'
  | 'budget_pace'
  | 'unusual_merchant'
  | 'uncategorized_tx'
  | 'stale_wallet';

export interface FinancialActionItem {
  id: string;
  category: ActionItemCategory;
  severity: ActionItemSeverity;
  priorityScore: number;
  title: string;
  whyShown: string;
  consequenceIfIgnored: string;
  effortLabel: string;
  targetTab: DashboardTab;
  actionLabel: string;
  amountMad?: number;
  dueDate?: string | null;
  transactionId?: string | null;
  accountsSection?: 'wallets' | 'review_inbox' | 'external_wealth_fx';
}

export interface ActionSnoozeEntry {
  state: 'snoozed' | 'dismissed';
  untilIso?: string | null;
  updatedAt: string;
}

export type ActionSnoozeMap = Record<string, ActionSnoozeEntry>;

export interface ActionCenterWalletLike {
  id: string;
  name: string;
  type?: string;
  balance?: number | string;
}

export interface ActionCenterTransactionLike {
  id: string;
  amount: number | string;
  type: string;
  category?: string | null;
  notes?: string | null;
  walletId?: string | null;
  reimbursableAmount?: number | string | null;
  createdAt: string;
}

export interface ActionCenterPayrollLike {
  id: string;
  title?: string;
  scheduledFor: string;
  amount: number | string;
  status?: string;
}

export interface ActionCenterDebtLike {
  id: string;
  contactName?: string;
  personName?: string;
  description?: string;
  type: string;
  remainingBalance?: number | string;
  originalAmount?: number | string;
  dueDate?: string | null;
  status: string;
}

export interface ActionCenterBudgetLike {
  id: string;
  category: string;
  amount: number | string;
  year: number;
  month: number;
}

export interface BuildFinancialActionCenterInput {
  nowMs?: number;
  currentYear: number;
  currentMonth: number;
  cycleStartMs?: number;
  cycleEndMs?: number;
  wallets: ReadonlyArray<ActionCenterWalletLike>;
  transactions: ReadonlyArray<ActionCenterTransactionLike>;
  payrolls: ReadonlyArray<ActionCenterPayrollLike>;
  debts: ReadonlyArray<ActionCenterDebtLike>;
  budgets: ReadonlyArray<ActionCenterBudgetLike>;
  walletForecast?: WalletForecastResult | null;
  merchantSuite?: MerchantIntelligenceSuite | null;
  pendingReviewCount?: number;
  maxItems?: number;
}

const SEVERITY_BASE_SCORE: Record<ActionItemSeverity, number> = {
  critical: 100,
  high: 75,
  medium: 50,
  low: 25,
};

function toNum(v: number | string | null | undefined): number {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? '0'));
  return Number.isFinite(n) ? n : 0;
}

function daysBetween(fromMs: number, toMs: number): number {
  return Math.floor((toMs - fromMs) / 86_400_000);
}

export function buildFinancialActionCenter(
  input: BuildFinancialActionCenterInput
): FinancialActionItem[] {
  const nowMs = input.nowMs ?? Date.now();
  const maxItems = input.maxItems ?? 10;
  const items: FinancialActionItem[] = [];
  const seenIds = new Set<string>();

  const pushUnique = (item: FinancialActionItem) => {
    if (seenIds.has(item.id)) return;
    seenIds.add(item.id);
    items.push(item);
  };

  // 1. Wallet shortfall alerts (highest urgency — concrete cash risk)
  if (input.walletForecast) {
    for (const wf of input.walletForecast.wallets) {
      if (wf.shortfallWarning && wf.lowestBalanceMad < 0) {
        const deficit = Math.abs(wf.lowestBalanceMad);
        pushUnique({
          id: `shortfall:${wf.walletId}`,
          category: 'wallet_shortfall',
          severity: 'critical',
          priorityScore: SEVERITY_BASE_SCORE.critical + Math.min(20, deficit / 200),
          title: `${wf.walletName} projected to dip −${deficit.toFixed(0)} MAD`,
          whyShown: `Projected lowest balance hits ${wf.lowestBalanceMad.toFixed(0)} MAD on ${wf.lowestBalanceDate} across scheduled outflows.`,
          consequenceIfIgnored: 'Upcoming bills or spending on this wallet could bounce or force an unplanned overdraft.',
          effortLabel: '2 min · Rebalance',
          targetTab: 'forecast',
          actionLabel: 'Inspect Wallet Runway',
          amountMad: deficit,
          dueDate: wf.shortfallDate || wf.lowestBalanceDate,
        });
      }
    }

    // 2. Unassigned scheduled bills
    if (input.walletForecast.unassignedEvents.length > 0) {
      const totalUnassigned = input.walletForecast.unassignedEvents.reduce(
        (sum, ev) => sum + Math.abs(ev.amountMad),
        0
      );
      pushUnique({
        id: `unassigned_bills:${input.walletForecast.unassignedEvents.length}`,
        category: 'unassigned_bill',
        severity: 'high',
        priorityScore: SEVERITY_BASE_SCORE.high + 10,
        title: `${input.walletForecast.unassignedEvents.length} scheduled item${
          input.walletForecast.unassignedEvents.length > 1 ? 's' : ''
        } missing a wallet`,
        whyShown: `${totalUnassigned.toFixed(0)} MAD of upcoming commitments are not assigned to a specific Bank or Cash wallet.`,
        consequenceIfIgnored: 'Per-wallet shortfall alerts cannot protect the right account until assigned.',
        effortLabel: '1 min · Assign wallet',
        targetTab: 'subscriptions',
        actionLabel: 'Assign Wallets',
        amountMad: totalUnassigned,
      });
    }
  }

  // 3. Expected payrolls overdue or due within 3 days
  for (const p of input.payrolls || []) {
    if (String(p.status).toLowerCase() !== 'expected') continue;
    const schedMs = new Date(p.scheduledFor).getTime();
    if (!Number.isFinite(schedMs)) continue;
    const deltaDays = daysBetween(nowMs, schedMs);
    if (deltaDays <= 3) {
      const isOverdue = deltaDays < 0;
      const amt = toNum(p.amount);
      pushUnique({
        id: `payroll:${p.id}`,
        category: 'payroll_due',
        severity: isOverdue ? 'high' : 'medium',
        priorityScore: (isOverdue ? SEVERITY_BASE_SCORE.high : SEVERITY_BASE_SCORE.medium) + 8,
        title: isOverdue
          ? `Confirm overdue payroll (${amt.toFixed(0)} MAD)`
          : `Expected payroll arrives ${deltaDays === 0 ? 'today' : `in ${deltaDays}d`}`,
        whyShown: `${p.title || 'Scheduled payroll'} was expected on ${String(p.scheduledFor).slice(0, 10)} and is still unconfirmed.`,
        consequenceIfIgnored: 'Your payday cycle boundaries and Safe-to-Spend runway stay anchored to the previous period.',
        effortLabel: '1 min · Confirm',
        targetTab: 'calendar',
        actionLabel: 'Confirm Payroll',
        amountMad: amt,
        dueDate: String(p.scheduledFor).slice(0, 10),
      });
    }
  }

  // 4. Pending Review Inbox items
  if ((input.pendingReviewCount ?? 0) > 0) {
    const count = input.pendingReviewCount ?? 0;
    pushUnique({
      id: `review_inbox:${count}`,
      category: 'review_inbox',
      severity: count >= 5 ? 'high' : 'medium',
      priorityScore: SEVERITY_BASE_SCORE.medium + Math.min(18, count * 3),
      title: `${count} captured item${count > 1 ? 's' : ''} awaiting review`,
      whyShown: 'Pending notification or imported ledger captures have not been approved into your balances yet.',
      consequenceIfIgnored: 'Wallet balances and cycle spend remain slightly behind real-world card activity.',
      effortLabel: `${Math.max(1, Math.ceil(count / 3))} min · Triage`,
      targetTab: 'accounts',
      actionLabel: 'Open Review Inbox',
      accountsSection: 'review_inbox',
    });
  }

  // 5. Pending debts due within 7 days or overdue
  for (const d of input.debts || []) {
    if (String(d.status).toLowerCase() !== 'pending') continue;
    if (!d.dueDate) continue;
    const dueMs = new Date(d.dueDate).getTime();
    if (!Number.isFinite(dueMs)) continue;
    const deltaDays = daysBetween(nowMs, dueMs);
    if (deltaDays <= 7) {
      const remaining = toNum(d.remainingBalance ?? d.originalAmount);
      if (remaining <= 0) continue;
      const isPayable = String(d.type).toLowerCase() === 'payable' || (String(d.type).toLowerCase().includes('owe') && !String(d.type).toLowerCase().includes('owed to'));
      pushUnique({
        id: `debt:${d.id}`,
        category: 'debt_due',
        severity: deltaDays < 0 ? 'high' : 'medium',
        priorityScore: (deltaDays < 0 ? SEVERITY_BASE_SCORE.high : SEVERITY_BASE_SCORE.medium) + 5,
        title: `${isPayable ? 'Payable' : 'Receivable'} ${
          deltaDays < 0 ? 'overdue' : deltaDays === 0 ? 'due today' : `due in ${deltaDays}d`
        }: ${d.contactName || d.personName || d.description || 'Obligation'}`,
        whyShown: `${remaining.toFixed(0)} MAD remaining with due date ${String(d.dueDate).slice(0, 10)}.`,
        consequenceIfIgnored: isPayable
          ? 'Missing repayment affects your committed payables and cash buffer.'
          : 'Uncollected receivables stay tied up outside your liquid wallets.',
        effortLabel: '1 min · Settle',
        targetTab: 'debts',
        actionLabel: 'Open Debts',
        amountMad: remaining,
        dueDate: String(d.dueDate).slice(0, 10),
      });
    }
  }

  // 6. Budgets at >= 90% utilization in current financial cycle
  const currentBudgets = (input.budgets || []).filter(
    (b) => b.year === input.currentYear && b.month === input.currentMonth && toNum(b.amount) > 0
  );
  if (currentBudgets.length > 0) {
    const cycleStart = input.cycleStartMs ?? nowMs - 30 * 86_400_000;
    const cycleEnd = input.cycleEndMs ?? nowMs + 86_400_000;
    const spentByCat = new Map<string, number>();

    for (const tx of input.transactions || []) {
      if (tx.type !== 'Expense') continue;
      const ms = new Date(tx.createdAt).getTime();
      if (!Number.isFinite(ms) || ms < cycleStart || ms > cycleEnd) continue;
      const net = Math.max(0, toNum(tx.amount) - toNum(tx.reimbursableAmount));
      const cat = normalizeCategory(tx.category || '');
      spentByCat.set(cat, (spentByCat.get(cat) || 0) + net);
    }

    for (const b of currentBudgets) {
      const limit = toNum(b.amount);
      const normCat = normalizeCategory(b.category);
      const spent = spentByCat.get(normCat) || 0;
      const pct = limit > 0 ? (spent / limit) * 100 : 0;
      if (pct >= 90) {
        const isOver = pct > 100;
        pushUnique({
          id: `budget:${normCat}`,
          category: 'budget_pace',
          severity: isOver ? 'high' : 'medium',
          priorityScore: (isOver ? SEVERITY_BASE_SCORE.high : SEVERITY_BASE_SCORE.medium) + Math.min(12, (pct - 90) / 5),
          title: isOver
            ? `${b.category} over budget (${pct.toFixed(0)}%)`
            : `${b.category} nearing cap (${pct.toFixed(0)}%)`,
          whyShown: `Spent ${spent.toFixed(0)} MAD of your ${limit.toFixed(0)} MAD cycle limit.`,
          consequenceIfIgnored: 'Continued spending here eats directly into your remaining Safe-to-Spend buffer.',
          effortLabel: '2 min · Review',
          targetTab: 'budgets',
          actionLabel: 'Review Budgets',
          amountMad: Math.max(0, spent - limit),
        });
      }
    }
  }

  // 7. Unusual merchant spend anomalies
  if (input.merchantSuite && input.merchantSuite.merchants.length > 0) {
    const merchantWithAnomaly = input.merchantSuite.merchants.find(
      (m) => Array.isArray(m.anomalies) && m.anomalies.length > 0
    );
    if (merchantWithAnomaly) {
      const topAnomaly = merchantWithAnomaly.anomalies[0];
      pushUnique({
        id: `merchant_anomaly:${topAnomaly.transactionId}`,
        category: 'unusual_merchant',
        severity: 'medium',
        priorityScore: SEVERITY_BASE_SCORE.medium + 4,
        title: `Unusual charge at ${merchantWithAnomaly.canonicalName} (${topAnomaly.amountMad.toFixed(0)} MAD)`,
        whyShown: topAnomaly.reason,
        consequenceIfIgnored: 'Possible billing error, duplicate charge, or unbudgeted spike could go unverified.',
        effortLabel: '1 min · Verify',
        targetTab: 'analytics',
        actionLabel: 'Inspect Merchant',
        amountMad: topAnomaly.amountMad,
        transactionId: topAnomaly.transactionId,
      });
    }
  }

  // 8. Uncategorized recent expenses (last 30d)
  const thirtyDaysAgo = nowMs - 30 * 86_400_000;
  const uncategorizedRecent = (input.transactions || []).filter((tx) => {
    if (tx.type !== 'Expense') return false;
    const ms = new Date(tx.createdAt).getTime();
    if (!Number.isFinite(ms) || ms < thirtyDaysAgo) return false;
    const cat = String(tx.category || '').trim().toLowerCase();
    return !cat || cat === 'uncategorized' || cat === 'other';
  });
  if (uncategorizedRecent.length >= 2) {
    const totalUncat = uncategorizedRecent.reduce((s, t) => s + toNum(t.amount), 0);
    pushUnique({
      id: `uncategorized:${uncategorizedRecent.length}`,
      category: 'uncategorized_tx',
      severity: 'low',
      priorityScore: SEVERITY_BASE_SCORE.low + Math.min(15, uncategorizedRecent.length * 2),
      title: `${uncategorizedRecent.length} recent expenses need categorization`,
      whyShown: `${totalUncat.toFixed(0)} MAD in the last 30 days is uncategorized or labeled "Other".`,
      consequenceIfIgnored: 'Category budgets and adaptive recommendations will be less accurate.',
      effortLabel: '2 min · Clean up',
      targetTab: 'transactions',
      actionLabel: 'Filter Ledger',
      amountMad: totalUncat,
    });
  }

  // 9. Stale wallets (no activity > 35 days with significant non-zero balance)
  const latestByWallet = new Map<string, number>();
  for (const tx of input.transactions || []) {
    if (!tx.walletId) continue;
    const ms = new Date(tx.createdAt).getTime();
    if (!Number.isFinite(ms)) continue;
    const prev = latestByWallet.get(tx.walletId) ?? 0;
    if (ms > prev) latestByWallet.set(tx.walletId, ms);
  }
  for (const w of input.wallets || []) {
    const bal = toNum(w.balance);
    if (Math.abs(bal) < 200) continue;
    const lastMs = latestByWallet.get(w.id);
    if (lastMs && nowMs - lastMs > 35 * 86_400_000) {
      const staleDays = Math.floor((nowMs - lastMs) / 86_400_000);
      pushUnique({
        id: `stale_wallet:${w.id}`,
        category: 'stale_wallet',
        severity: 'low',
        priorityScore: SEVERITY_BASE_SCORE.low + 5,
        title: `${w.name} hasn't been updated in ${staleDays}d`,
        whyShown: `Balance sits at ${bal.toFixed(0)} MAD with no logged transactions in over a month.`,
        consequenceIfIgnored: 'Liquidity and wallet runway totals may drift from your real balance.',
        effortLabel: '1 min · Reconcile',
        targetTab: 'accounts',
        actionLabel: 'Verify Balance',
        amountMad: bal,
        accountsSection: 'wallets',
      });
    }
  }

  return items
    .sort((a, b) => b.priorityScore - a.priorityScore || a.title.localeCompare(b.title))
    .slice(0, maxItems);
}

export function filterActiveActionItems(
  items: ReadonlyArray<FinancialActionItem>,
  snoozeMap: ActionSnoozeMap,
  nowMs: number = Date.now()
): {
  active: FinancialActionItem[];
  snoozedCount: number;
  dismissedCount: number;
} {
  const active: FinancialActionItem[] = [];
  let snoozedCount = 0;
  let dismissedCount = 0;

  for (const item of items) {
    const entry = snoozeMap[item.id];
    if (!entry) {
      active.push(item);
      continue;
    }
    if (entry.state === 'dismissed') {
      dismissedCount++;
      continue;
    }
    if (entry.state === 'snoozed') {
      const untilMs = entry.untilIso ? new Date(entry.untilIso).getTime() : 0;
      if (Number.isFinite(untilMs) && untilMs > nowMs) {
        snoozedCount++;
        continue;
      }
    }
    active.push(item);
  }

  return { active, snoozedCount, dismissedCount };
}
