import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import {
  categoryBudgets,
  debts,
  goals,
  notificationPreferences,
  payrolls,
  stockPositions,
  subscriptions,
  transactions,
  userNotifications,
  users,
} from '../../src/db/schema.js';
import {
  buildEveningWrapSignal,
  buildMorningBriefingSignal,
  buildPulseBriefingSummary,
  evaluatePulseSignals,
  normalizeSmartRules,
  type NotificationActionTab,
  type NotificationPillar,
  type NotificationPriority,
  type NotificationSource,
  type NotificationStatus,
  type PulseBriefingSummary,
  type PulseNotificationItem,
  type PulseSnapshotInput,
  type SignalCandidate,
} from '../../src/features/notifications/domain/notificationEngine.js';
import { kpiService } from './KpiService.js';

export type InboxItemAction =
  | 'mark_read'
  | 'mark_unread'
  | 'snooze'
  | 'unsnooze'
  | 'archive'
  | 'restore';

export type SnoozePreset = '2h' | 'tomorrow' | 'next_week';

const VALID_PILLARS: ReadonlySet<string> = new Set([
  'guardrails',
  'commitments',
  'wealth',
  'briefings',
  'system',
]);

const VALID_PRIORITIES: ReadonlySet<string> = new Set(['urgent', 'action', 'info', 'win']);

const VALID_ACTION_TABS: ReadonlySet<string> = new Set([
  'overview',
  'budgets',
  'subscriptions',
  'debts',
  'goals',
  'investments',
  'accounts',
  'transactions',
  'reports',
  'settings',
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function serializeNotificationRow(row: typeof userNotifications.$inferSelect): PulseNotificationItem {
  const toIso = (val: Date | string | null | undefined): string | null => {
    if (!val) return null;
    if (val instanceof Date) return val.toISOString();
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? String(val) : d.toISOString();
  };

  return {
    id: row.id,
    dedupeKey: row.dedupeKey,
    pillar: (VALID_PILLARS.has(row.pillar) ? row.pillar : 'system') as NotificationPillar,
    priority: (VALID_PRIORITIES.has(row.priority) ? row.priority : 'info') as NotificationPriority,
    title: row.title,
    body: row.body,
    metricLabel: row.metricLabel ?? null,
    actionTab: (VALID_ACTION_TABS.has(row.actionTab) ? row.actionTab : 'overview') as NotificationActionTab,
    actionLabel: row.actionLabel || 'Open',
    status: (row.status as NotificationStatus) || 'unread',
    snoozedUntil: toIso(row.snoozedUntil),
    source: (row.source as NotificationSource) || 'live_rule',
    occurredAt: toIso(row.occurredAt) || new Date().toISOString(),
    readAt: toIso(row.readAt),
    createdAt: toIso(row.createdAt) || new Date().toISOString(),
    updatedAt: toIso(row.updatedAt) || new Date().toISOString(),
  };
}

function resolveSnoozeUntil(preset: SnoozePreset, now = new Date()): Date {
  if (preset === '2h') {
    return new Date(now.getTime() + 2 * 60 * 60 * 1000);
  }
  if (preset === 'next_week') {
    const next = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    next.setHours(9, 0, 0, 0);
    return next;
  }
  // 'tomorrow' -> tomorrow at 09:00 local server/UTC baseline
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  tomorrow.setHours(9, 0, 0, 0);
  return tomorrow;
}

export class NotificationInboxService {
  /** Wake any snoozed notifications whose snoozed_until has passed. */
  async wakeExpiredSnoozes(userId: string, now = new Date()): Promise<void> {
    await db
      .update(userNotifications)
      .set({
        status: 'unread',
        snoozedUntil: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(userNotifications.userId, userId),
          eq(userNotifications.status, 'snoozed'),
          lte(userNotifications.snoozedUntil, now)
        )
      );
  }

  async getInbox(
    userId: string,
    options?: {
      status?: 'all' | 'unread' | 'snoozed' | 'archived';
      pillar?: NotificationPillar | 'all';
      limit?: number;
    }
  ): Promise<{
    items: PulseNotificationItem[];
    counts: {
      unread: number;
      urgentUnread: number;
      snoozed: number;
      archived: number;
      active: number;
    };
  }> {
    await this.wakeExpiredSnoozes(userId);

    const limit = Math.min(100, Math.max(1, Number(options?.limit ?? 60)));
    const rows = await db
      .select()
      .from(userNotifications)
      .where(eq(userNotifications.userId, userId))
      .orderBy(desc(userNotifications.occurredAt))
      .limit(200);

    let unread = 0;
    let urgentUnread = 0;
    let snoozed = 0;
    let archived = 0;
    let active = 0;

    for (const r of rows) {
      if (r.status === 'unread') {
        unread += 1;
        active += 1;
        if (r.priority === 'urgent') urgentUnread += 1;
      } else if (r.status === 'read') {
        active += 1;
      } else if (r.status === 'snoozed') {
        snoozed += 1;
      } else if (r.status === 'archived') {
        archived += 1;
      }
    }

    const filterStatus = options?.status ?? 'all';
    const filterPillar = options?.pillar ?? 'all';

    const filtered = rows
      .filter((r) => {
        if (filterStatus === 'unread') return r.status === 'unread';
        if (filterStatus === 'snoozed') return r.status === 'snoozed';
        if (filterStatus === 'archived') return r.status === 'archived';
        // 'all' = active inbox (unread + read, excluding snoozed & archived)
        return r.status === 'unread' || r.status === 'read';
      })
      .filter((r) => {
        if (filterPillar === 'all') return true;
        return r.pillar === filterPillar;
      })
      .slice(0, limit)
      .map(serializeNotificationRow);

    return {
      items: filtered,
      counts: {
        unread,
        urgentUnread,
        snoozed,
        archived,
        active,
      },
    };
  }

  /**
   * Idempotently upserts signal candidates for a user.
   * - New dedupeKeys are inserted as 'unread'.
   * - Existing unread/read items update their latest message & metric without resetting read status.
   * - Archived or actively snoozed items are NOT resurrected so user dismissals are respected.
   */
  async upsertSignals(
    userId: string,
    candidates: SignalCandidate[],
    now = new Date()
  ): Promise<{ newlyCreated: PulseNotificationItem[] }> {
    if (!candidates.length) {
      return { newlyCreated: [] };
    }

    const dedupeKeys = Array.from(new Set(candidates.map((c) => c.dedupeKey)));
    const existingRows = await db
      .select()
      .from(userNotifications)
      .where(
        and(
          eq(userNotifications.userId, userId),
          inArray(userNotifications.dedupeKey, dedupeKeys)
        )
      );

    const existingMap = new Map(existingRows.map((row) => [row.dedupeKey, row]));
    const newlyCreated: PulseNotificationItem[] = [];

    for (const candidate of candidates) {
      const existing = existingMap.get(candidate.dedupeKey);
      if (!existing) {
        const [inserted] = await db
          .insert(userNotifications)
          .values({
            userId,
            dedupeKey: candidate.dedupeKey,
            pillar: candidate.pillar,
            priority: candidate.priority,
            title: candidate.title.slice(0, 140),
            body: candidate.body.slice(0, 500),
            metricLabel: candidate.metricLabel ? candidate.metricLabel.slice(0, 64) : null,
            actionTab: candidate.actionTab,
            actionLabel: candidate.actionLabel.slice(0, 48),
            status: 'unread',
            source: candidate.source,
            occurredAt: now,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing()
          .returning();

        if (inserted) {
          newlyCreated.push(serializeNotificationRow(inserted));
        }
      } else if (existing.status === 'unread' || existing.status === 'read') {
        const changed =
          existing.title !== candidate.title ||
          existing.body !== candidate.body ||
          (existing.metricLabel ?? null) !== (candidate.metricLabel ?? null) ||
          existing.priority !== candidate.priority;
        if (changed) {
          await db
            .update(userNotifications)
            .set({
              title: candidate.title.slice(0, 140),
              body: candidate.body.slice(0, 500),
              metricLabel: candidate.metricLabel ? candidate.metricLabel.slice(0, 64) : null,
              priority: candidate.priority,
              updatedAt: now,
            })
            .where(and(eq(userNotifications.id, existing.id), eq(userNotifications.userId, userId)));
        }
      }
    }

    return { newlyCreated };
  }

  /** Build the user's live financial snapshot for signal evaluation and briefing summary. */
  async buildUserFinancialSnapshot(
    userId: string,
    now = new Date(),
    dateKeyOverride?: string
  ): Promise<{
    snapshot: PulseSnapshotInput;
    smartRules: ReturnType<typeof normalizeSmartRules>;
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
    });

    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth() + 1;
    const todayKey = dateKeyOverride ?? now.toISOString().slice(0, 10);

    const [kpis, userBudgets, userTx, userSubs, userDebts, userGoals, userPayrolls, userPositions] =
      await Promise.all([
        kpiService.getKpisForUser(userRow).catch(() => null),
        db
          .select()
          .from(categoryBudgets)
          .where(
            and(
              eq(categoryBudgets.userId, userId),
              eq(categoryBudgets.year, currentYear),
              eq(categoryBudgets.month, currentMonth)
            )
          ),
        db
          .select()
          .from(transactions)
          .where(eq(transactions.userId, userId))
          .orderBy(desc(transactions.createdAt))
          .limit(300),
        db.select().from(subscriptions).where(eq(subscriptions.userId, userId)),
        db.select().from(debts).where(eq(debts.userId, userId)),
        db.select().from(goals).where(eq(goals.userId, userId)),
        db.select().from(payrolls).where(eq(payrolls.userId, userId)),
        db
          .select()
          .from(stockPositions)
          .where(eq(stockPositions.userId, userId))
          .catch(() => []),
      ]);

    const spentByCategory = new Map<string, number>();
    let todayExpenseMad = 0;

    for (const tx of userTx) {
      if (tx.type !== 'Expense') continue;
      const dt = tx.createdAt instanceof Date ? tx.createdAt : new Date(tx.createdAt);
      if (Number.isNaN(dt.getTime())) continue;
      const amt = Number(tx.amount ?? 0);
      if (dt.getUTCFullYear() === currentYear && dt.getUTCMonth() + 1 === currentMonth) {
        if (tx.category) {
          spentByCategory.set(tx.category, (spentByCategory.get(tx.category) || 0) + amt);
        }
      }
      if (dt.toISOString().slice(0, 10) === todayKey) {
        todayExpenseMad += amt;
      }
    }

    const totalLiquidBalance = ((kpis as any)?.accounts || [])
      .filter((a: any) => a.type !== 'Investment')
      .reduce((sum: number, a: any) => sum + Number(a.balance ?? 0), 0);

    const snapshot: PulseSnapshotInput = {
      now,
      dateKey: todayKey,
      monthlyIncome: Number((kpis as any)?.monthlyIncome ?? 0),
      monthlyExpenses: Number((kpis as any)?.monthlyExpenses ?? 0),
      dailyAllowance: Number((kpis as any)?.dailyAllowance ?? 0),
      dailyRemaining: Number((kpis as any)?.dailyRemaining ?? 0),
      daysUntilPayday: Number((kpis as any)?.daysUntilPayday ?? 0),
      emergencyBuffer: Number((kpis as any)?.emergencyBuffer ?? userRow.emergencyBuffer ?? 0),
      totalLiquidBalance,
      todayExpenseMad,
      budgets: userBudgets.map((b) => ({
        category: b.category,
        amount: Number(b.amount ?? 0),
        spent: spentByCategory.get(b.category) ?? 0,
      })),
      subscriptions: userSubs.map((s) => ({
        id: s.id,
        name: s.name,
        amount: Number(s.amount ?? 0),
        currency: s.currency,
        status: s.status,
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

  async evaluateForUser(
    userId: string,
    options?: {
      includeBriefing?: 'morning' | 'evening' | null;
      dateKey?: string;
      now?: Date;
    }
  ): Promise<{
    newlyCreated: PulseNotificationItem[];
    briefing: PulseBriefingSummary;
    inbox: Awaited<ReturnType<NotificationInboxService['getInbox']>>;
  }> {
    const now = options?.now ?? new Date();
    const { snapshot, smartRules } = await this.buildUserFinancialSnapshot(
      userId,
      now,
      options?.dateKey
    );

    const candidates = evaluatePulseSignals(snapshot, smartRules);

    if (options?.includeBriefing === 'morning' && smartRules.pillars.briefings) {
      const urgentCount = candidates.filter((c) => c.priority === 'urgent').length;
      candidates.push(buildMorningBriefingSignal(snapshot, urgentCount));
    } else if (options?.includeBriefing === 'evening' && smartRules.pillars.briefings) {
      candidates.push(buildEveningWrapSignal(snapshot));
    }

    const { newlyCreated } = await this.upsertSignals(userId, candidates, now);
    const inbox = await this.getInbox(userId, { status: 'all' });
    const briefing = buildPulseBriefingSummary(snapshot, inbox.counts.urgentUnread);

    return { newlyCreated, briefing, inbox };
  }

  async updateNotificationStatus(
    userId: string,
    notificationId: string,
    action: InboxItemAction,
    snoozePreset: SnoozePreset = 'tomorrow'
  ): Promise<PulseNotificationItem | null> {
    if (!UUID_REGEX.test(notificationId)) {
      return null;
    }

    const now = new Date();
    let patch: Partial<typeof userNotifications.$inferInsert>;

    switch (action) {
      case 'mark_read':
        patch = { status: 'read', readAt: now, snoozedUntil: null, updatedAt: now };
        break;
      case 'mark_unread':
        patch = { status: 'unread', readAt: null, snoozedUntil: null, updatedAt: now };
        break;
      case 'snooze':
        patch = {
          status: 'snoozed',
          snoozedUntil: resolveSnoozeUntil(snoozePreset, now),
          updatedAt: now,
        };
        break;
      case 'unsnooze':
      case 'restore':
        patch = { status: 'unread', snoozedUntil: null, updatedAt: now };
        break;
      case 'archive':
        patch = { status: 'archived', snoozedUntil: null, readAt: now, updatedAt: now };
        break;
      default:
        return null;
    }

    const [updated] = await db
      .update(userNotifications)
      .set(patch)
      .where(and(eq(userNotifications.id, notificationId), eq(userNotifications.userId, userId)))
      .returning();

    return updated ? serializeNotificationRow(updated) : null;
  }

  async markAllRead(userId: string): Promise<number> {
    const now = new Date();
    const updated = await db
      .update(userNotifications)
      .set({ status: 'read', readAt: now, updatedAt: now })
      .where(and(eq(userNotifications.userId, userId), eq(userNotifications.status, 'unread')))
      .returning({ id: userNotifications.id });
    return updated.length;
  }

  async clearArchived(userId: string): Promise<number> {
    const deleted = await db
      .delete(userNotifications)
      .where(and(eq(userNotifications.userId, userId), eq(userNotifications.status, 'archived')))
      .returning({ id: userNotifications.id });
    return deleted.length;
  }

  async recordSystemOrTestNotification(
    userId: string,
    candidate: SignalCandidate
  ): Promise<PulseNotificationItem> {
    const now = new Date();
    const [inserted] = await db
      .insert(userNotifications)
      .values({
        userId,
        dedupeKey: candidate.dedupeKey,
        pillar: candidate.pillar,
        priority: candidate.priority,
        title: candidate.title.slice(0, 140),
        body: candidate.body.slice(0, 500),
        metricLabel: candidate.metricLabel ? candidate.metricLabel.slice(0, 64) : null,
        actionTab: candidate.actionTab,
        actionLabel: candidate.actionLabel.slice(0, 48),
        status: 'unread',
        source: candidate.source,
        occurredAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [userNotifications.userId, userNotifications.dedupeKey],
        set: {
          title: candidate.title.slice(0, 140),
          body: candidate.body.slice(0, 500),
          metricLabel: candidate.metricLabel ? candidate.metricLabel.slice(0, 64) : null,
          status: 'unread',
          readAt: null,
          snoozedUntil: null,
          occurredAt: now,
          updatedAt: now,
        },
      })
      .returning();

    return serializeNotificationRow(inserted);
  }
}

export const notificationInboxService = new NotificationInboxService();
