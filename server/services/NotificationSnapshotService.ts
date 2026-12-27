import { and, desc, eq, gte } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import {
  categoryBudgets,
  debts,
  financialContexts,
  goals,
  notificationDeliveries,
  notificationPreferences,
  payrolls,
  stockPositions,
  subscriptions,
  transactions,
  users,
  wallets,
} from '../../src/db/schema.js';
import {
  normalizeSmartRules,
  type NotificationSmartRules,
  type PulseSnapshotInput,
} from '../../src/features/notifications/domain/notificationEngine.js';
import { computePeriodBudgetReport } from '../../src/features/budgets/domain/budgetPeriodEngine.js';
import { isCreditLiabilityWallet } from '../../src/lib/accountTaxonomy.js';
import { netExpenseOf } from '../../src/lib/finance.js';
import { kpiService } from './KpiService.js';

export class NotificationSnapshotService {
  /**
   * Loads the user's live financial snapshot and normalized notification smart rules
   * for evaluating Morning / Midday / Afternoon rotating notifications.
   */
  async buildUserFinancialSnapshot(
    userId: string,
    now = new Date(),
    dateKeyOverride?: string
  ): Promise<{
    snapshot: PulseSnapshotInput;
    smartRules: NotificationSmartRules;
  }> {
    const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!userRow) {
      return {
        snapshot: { now, dateKey: dateKeyOverride ?? now.toISOString().slice(0, 10) },
        smartRules: normalizeSmartRules({}),
      };
    }

    const [prefsRow] = await db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, userId))
      .limit(1);

    const smartRules = normalizeSmartRules(prefsRow?.smartRulesJson, {
      dailyInsightEnabled: prefsRow?.dailyInsightEnabled,
      budgetWarningEnabled: prefsRow?.budgetWarningEnabled,
      forecastWarningEnabled: prefsRow?.forecastWarningEnabled,
      debtReminderEnabled: prefsRow?.debtReminderEnabled,
      goalEnabled: prefsRow?.goalEnabled,
      deliveryTime: prefsRow?.deliveryTime,
      eveningWrapEnabled: prefsRow?.eveningWrapEnabled,
      eveningWrapTime: prefsRow?.eveningWrapTime,
    });

    const todayKey = dateKeyOverride ?? now.toISOString().slice(0, 10);

    const [
      kpis,
      userBudgets,
      userTx,
      userSubs,
      userDebts,
      userGoals,
      userPayrolls,
      userPositions,
      userWallets,
      userContexts,
    ] = await Promise.all([
      kpiService.getKpisForUser(userRow).catch(() => null),
      db.select().from(categoryBudgets).where(eq(categoryBudgets.userId, userId)),
      db
        .select()
        .from(transactions)
        .where(eq(transactions.userId, userId))
        .orderBy(desc(transactions.createdAt))
        .limit(400),
      db.select().from(subscriptions).where(eq(subscriptions.userId, userId)),
      db.select().from(debts).where(eq(debts.userId, userId)),
      db.select().from(goals).where(eq(goals.userId, userId)),
      db.select().from(payrolls).where(eq(payrolls.userId, userId)),
      db
        .select()
        .from(stockPositions)
        .where(eq(stockPositions.userId, userId))
        .catch(() => []),
      db.select().from(wallets).where(eq(wallets.userId, userId)).catch(() => []),
      db.select().from(financialContexts).where(eq(financialContexts.userId, userId)).catch(() => []),
    ]);

    const normalizedTx = userTx.map((tx) => ({
      ...tx,
      amount: String(tx.amount ?? 0),
      reimbursableAmount:
        (tx as any).reimbursableAmount != null ? String((tx as any).reimbursableAmount) : undefined,
      createdAt: tx.createdAt instanceof Date ? tx.createdAt.toISOString() : String(tx.createdAt),
    }));

    const budgetReport = computePeriodBudgetReport({
      budgets: userBudgets.map((b) => ({
        ...b,
        amount: String(b.amount ?? 0),
        rolloverAmount: b.rolloverAmount != null ? String(b.rolloverAmount) : '0',
      })) as any,
      transactions: normalizedTx as any,
      payrolls: userPayrolls.map((p) => ({
        id: p.id,
        scheduledFor:
          p.scheduledFor instanceof Date ? p.scheduledFor.toISOString() : String(p.scheduledFor),
        amount: Number(p.amount ?? 0),
        status: p.status,
      })),
      wallets: userWallets.map((w) => ({ id: w.id, type: w.type })),
      contexts: userContexts as any,
      scope: 'routine',
      now,
      preferredPaydayDay: userRow.payday ?? null,
    });

    let todayExpenseMad = 0;
    for (const tx of normalizedTx) {
      if (tx.type !== 'Expense') continue;
      const dt = new Date(tx.createdAt);
      if (Number.isNaN(dt.getTime())) continue;
      if (dt.toISOString().slice(0, 10) === todayKey) {
        todayExpenseMad += netExpenseOf(tx as any);
      }
    }

    const totalLiquidBalance = ((kpis as any)?.accounts || [])
      .filter((a: any) => a.type !== 'Investment' && !isCreditLiabilityWallet(a))
      .reduce((sum: number, a: any) => sum + Number(a.balance ?? 0), 0);

    const snapshot: PulseSnapshotInput = {
      now,
      dateKey: todayKey,
      currency: userRow.baseCurrency || 'MAD',
      monthlyIncome: Number((kpis as any)?.monthlyIncome ?? 0),
      monthlyExpenses: Number((kpis as any)?.monthlyExpenses ?? 0),
      dailyAllowance: Number((kpis as any)?.dailyAllowance ?? 0),
      dailyRemaining: Number((kpis as any)?.dailyRemaining ?? 0),
      daysUntilPayday: Number((kpis as any)?.daysUntilPayday ?? 0),
      emergencyBuffer: Number((kpis as any)?.emergencyBuffer ?? userRow.emergencyBuffer ?? 0),
      totalLiquidBalance,
      todayExpenseMad,
      budgets: budgetReport.livingCategories
        .filter((c) => c.allocated > 0)
        .map((c) => ({
          category: c.category,
          amount: c.allocated,
          spent: c.spent,
        })),
      subscriptions: userSubs.map((s) => ({
        id: s.id,
        name: s.name,
        amount: Number(s.amount ?? 0),
        currency: s.currency,
        status: s.status,
        billingCycle: s.billingCycle,
        nextBillingDate: s.nextBillingDate,
      })),
      debts: userDebts.map((d) => ({
        id: d.id,
        contactName: d.contactName,
        type: d.type,
        status: d.status,
        amount: Number(d.originalAmount ?? 0),
        remainingAmount: Number(d.remainingBalance ?? d.originalAmount ?? 0),
        createdAt: d.createdAt,
      })),
      goals: userGoals.map((g) => ({
        id: g.id,
        name: g.name,
        targetAmount: Number(g.targetAmount ?? 0),
        currentAmount: Number(g.currentAmount ?? 0),
        deadline: g.deadline,
      })),
      payrolls: userPayrolls.map((p) => ({
        id: p.id,
        label: 'Scheduled Payroll',
        amount: Number(p.amount ?? 0),
        status: p.status,
        scheduledDate: p.scheduledFor,
      })),
      positions: (userPositions as any[]).map((pos) => ({
        symbol: pos.symbol,
        name: pos.name,
        dayChangePct:
          pos.dayChangePct !== undefined && pos.dayChangePct !== null
            ? Number(pos.dayChangePct)
            : null,
      })),
    };

    return { snapshot, smartRules };
  }

  /**
   * Returns recently sent `topicKey`s for `userId` over the last `windowDays` (oldest -> newest)
   * so the rotation selector strictly avoids repeating recent facts or subscriptions.
   */
  async getRecentTopicKeys(userId: string, windowDays = 7, now = new Date()): Promise<string[]> {
    const cutoff = new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000);
    const rows = await db
      .select({
        type: notificationDeliveries.type,
        metadata: notificationDeliveries.metadata,
        deliveredAt: notificationDeliveries.deliveredAt,
      })
      .from(notificationDeliveries)
      .where(
        and(
          eq(notificationDeliveries.userId, userId),
          gte(notificationDeliveries.deliveredAt, cutoff)
        )
      )
      .orderBy(desc(notificationDeliveries.deliveredAt))
      .limit(60);

    const keys: string[] = [];
    for (const row of [...rows].reverse()) {
      let extracted: string | null = null;
      if (row.metadata) {
        try {
          const parsed = JSON.parse(row.metadata);
          if (typeof parsed?.topicKey === 'string' && parsed.topicKey.trim()) {
            extracted = parsed.topicKey.trim();
          }
        } catch {
          // ignore malformed metadata
        }
      }
      if (!extracted && typeof row.type === 'string' && row.type.startsWith('slot:')) {
        // Legacy or encoded type format: "slot:morning:morning:safe-to-spend"
        const parts = row.type.split(':');
        if (parts.length >= 4) {
          extracted = parts.slice(2).join(':');
        }
      }
      if (extracted) {
        keys.push(extracted);
      }
    }

    return keys;
  }
}

export const notificationSnapshotService = new NotificationSnapshotService();
