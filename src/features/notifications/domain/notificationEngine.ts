/**
 * TrueSpend Pulse — Pure Notification Signal & Schedule Domain Engine
 *
 * Zero React, zero Express, zero browser/DOM globals.
 * Shared across server evaluation/scheduler, Web client, and Android Capacitor scheduling.
 */

export type NotificationPillar =
  | 'guardrails'
  | 'commitments'
  | 'wealth'
  | 'briefings'
  | 'system';

export type NotificationPriority = 'urgent' | 'action' | 'info' | 'win';

export type NotificationStatus = 'unread' | 'read' | 'snoozed' | 'archived';

export type NotificationDeliveryMode =
  | 'instant_and_briefing'
  | 'briefing_only'
  | 'urgent_only';

export type NotificationSource = 'live_rule' | 'briefing' | 'automation' | 'test';

export type NotificationActionTab =
  | 'overview'
  | 'budgets'
  | 'subscriptions'
  | 'debts'
  | 'goals'
  | 'investments'
  | 'accounts'
  | 'transactions'
  | 'reports'
  | 'settings';

export type AndroidNotificationChannelId =
  | 'truespend_urgent'
  | 'truespend_commitments'
  | 'truespend_briefings';

export interface NotificationSmartRules {
  pillars: {
    guardrails: boolean;
    commitments: boolean;
    wealth: boolean;
    briefings: boolean;
  };
  /** Fire guardrail when any category budget hits this % (50–100, default 85) */
  budgetWarningPct: number;
  /** Fire guardrail when total liquid balance drops below this MAD threshold (0 = disabled, default 500) */
  lowBalanceThresholdMad: number;
  /** Remind about upcoming subscriptions/bills within N days (1–14, default 3) */
  billLeadDays: number;
  /** Remind about pending receivables/payables older than N days (3–60, default 14) */
  debtReminderDays: number;
  /** Alert on stock/crypto daily or P&L move beyond N% (2–30, default 5) */
  marketMovePct: number;
}

export interface PulsePreferences {
  enabled: boolean;
  deliveryMode: NotificationDeliveryMode;
  deliveryTime: string; // HH:mm (morning briefing)
  eveningWrapEnabled: boolean;
  eveningWrapTime: string; // HH:mm (evening wrap-up)
  timezone: string;
  quietHoursStart: string; // HH:mm
  quietHoursEnd: string; // HH:mm
  smartRules: NotificationSmartRules;
  // Legacy compatibility flags kept in sync with smartRules.pillars
  dailyInsightEnabled: boolean;
  budgetWarningEnabled: boolean;
  forecastWarningEnabled: boolean;
  debtReminderEnabled: boolean;
  anomalyEnabled: boolean;
  goalEnabled: boolean;
}

export interface PulseNotificationItem {
  id: string;
  dedupeKey: string;
  pillar: NotificationPillar;
  priority: NotificationPriority;
  title: string;
  body: string;
  metricLabel: string | null;
  actionTab: NotificationActionTab;
  actionLabel: string;
  status: NotificationStatus;
  snoozedUntil: string | null;
  source: NotificationSource;
  occurredAt: string;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SignalCandidate {
  dedupeKey: string;
  pillar: NotificationPillar;
  priority: NotificationPriority;
  title: string;
  body: string;
  metricLabel: string | null;
  actionTab: NotificationActionTab;
  actionLabel: string;
  source: NotificationSource;
}

export interface PulseBriefingSummary {
  greeting: string;
  headline: string;
  safeToSpendTodayMad: number;
  dailyAllowanceMad: number;
  daysUntilPayday: number;
  upcomingBillsCount: number;
  upcomingBillsTotalMad: number;
  urgentCount: number;
  liquidBalanceMad: number;
}

export interface PulseSnapshotInput {
  now?: Date;
  dateKey?: string; // yyyy-MM-dd in user timezone
  monthlyIncome?: number;
  monthlyExpenses?: number;
  dailyAllowance?: number;
  dailyRemaining?: number;
  daysUntilPayday?: number;
  emergencyBuffer?: number;
  totalLiquidBalance?: number;
  budgets?: Array<{
    category: string;
    amount: number;
    spent: number;
  }>;
  subscriptions?: Array<{
    id?: string;
    name: string;
    amount: number;
    currency?: string;
    status?: string;
    nextBillingDate?: string | Date | null;
  }>;
  debts?: Array<{
    id?: string;
    personName?: string;
    contactName?: string;
    type: string;
    status?: string;
    amount: number;
    remainingAmount?: number;
    createdAt?: string | Date | null;
    dueDate?: string | Date | null;
  }>;
  goals?: Array<{
    id?: string;
    name: string;
    targetAmount: number;
    currentAmount: number;
    deadline?: string | Date | null;
  }>;
  payrolls?: Array<{
    id?: string;
    label?: string;
    amount?: number;
    status?: string;
    scheduledDate?: string | Date | null;
    expectedDate?: string | Date | null;
  }>;
  positions?: Array<{
    symbol: string;
    name?: string;
    dayChangePct?: number | null;
    unrealizedPnlPct?: number | null;
    marketValueMad?: number | null;
  }>;
  todayExpenseMad?: number;
  yesterdayExpenseMad?: number;
}

export interface AndroidScheduledNotificationSpec {
  id: number;
  channelId: AndroidNotificationChannelId;
  title: string;
  body: string;
  scheduleAtIso: string;
  actionTab: NotificationActionTab;
  dedupeKey: string;
}

export const DEFAULT_SMART_RULES: NotificationSmartRules = {
  pillars: {
    guardrails: true,
    commitments: true,
    wealth: true,
    briefings: true,
  },
  budgetWarningPct: 85,
  lowBalanceThresholdMad: 500,
  billLeadDays: 3,
  debtReminderDays: 14,
  marketMovePct: 5,
};

export const DEFAULT_PULSE_PREFERENCES: PulsePreferences = {
  enabled: false,
  deliveryMode: 'instant_and_briefing',
  deliveryTime: '09:00',
  eveningWrapEnabled: false,
  eveningWrapTime: '20:30',
  timezone: 'Africa/Casablanca',
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
  smartRules: {
    ...DEFAULT_SMART_RULES,
    pillars: { ...DEFAULT_SMART_RULES.pillars },
  },
  dailyInsightEnabled: true,
  budgetWarningEnabled: true,
  forecastWarningEnabled: true,
  debtReminderEnabled: true,
  anomalyEnabled: true,
  goalEnabled: true,
};

export const ANDROID_NOTIFICATION_CHANNELS: ReadonlyArray<{
  id: AndroidNotificationChannelId;
  name: string;
  description: string;
  importance: 2 | 3 | 4;
}> = [
  {
    id: 'truespend_urgent',
    name: 'Urgent Cash & Risk Guardrails',
    description: 'Budget overruns, low cash runway, and daily safe-to-spend breaches.',
    importance: 4,
  },
  {
    id: 'truespend_commitments',
    name: 'Bills, Payday & Debt Reminders',
    description: 'Upcoming subscriptions, scheduled payroll arrivals, and open debts.',
    importance: 3,
  },
  {
    id: 'truespend_briefings',
    name: 'Calm Briefings & Wealth Milestones',
    description: 'Morning briefings, evening wrap-ups, goal milestones, and market moves.',
    importance: 2,
  },
];

const HH_MM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTimeString(value: unknown): value is string {
  return typeof value === 'string' && HH_MM_PATTERN.test(value.trim());
}

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeSmartRules(raw: unknown, legacyFlags?: Partial<PulsePreferences>): NotificationSmartRules {
  let parsed: Record<string, unknown> = {};
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const json = JSON.parse(raw);
      if (json && typeof json === 'object') {
        parsed = json as Record<string, unknown>;
      }
    } catch {
      parsed = {};
    }
  } else if (raw && typeof raw === 'object') {
    parsed = raw as Record<string, unknown>;
  }

  const rawPillars = (parsed.pillars && typeof parsed.pillars === 'object'
    ? parsed.pillars
    : {}) as Record<string, unknown>;

  const fallbackGuardrails =
    legacyFlags?.budgetWarningEnabled !== undefined || legacyFlags?.forecastWarningEnabled !== undefined
      ? Boolean(legacyFlags?.budgetWarningEnabled ?? true) || Boolean(legacyFlags?.forecastWarningEnabled ?? true)
      : DEFAULT_SMART_RULES.pillars.guardrails;
  const fallbackCommitments =
    legacyFlags?.debtReminderEnabled !== undefined
      ? Boolean(legacyFlags.debtReminderEnabled)
      : DEFAULT_SMART_RULES.pillars.commitments;
  const fallbackWealth =
    legacyFlags?.goalEnabled !== undefined
      ? Boolean(legacyFlags.goalEnabled)
      : DEFAULT_SMART_RULES.pillars.wealth;
  const fallbackBriefings =
    legacyFlags?.dailyInsightEnabled !== undefined
      ? Boolean(legacyFlags.dailyInsightEnabled)
      : DEFAULT_SMART_RULES.pillars.briefings;

  return {
    pillars: {
      guardrails:
        typeof rawPillars.guardrails === 'boolean' ? rawPillars.guardrails : fallbackGuardrails,
      commitments:
        typeof rawPillars.commitments === 'boolean' ? rawPillars.commitments : fallbackCommitments,
      wealth: typeof rawPillars.wealth === 'boolean' ? rawPillars.wealth : fallbackWealth,
      briefings:
        typeof rawPillars.briefings === 'boolean' ? rawPillars.briefings : fallbackBriefings,
    },
    budgetWarningPct: clampNumber(
      parsed.budgetWarningPct,
      50,
      100,
      DEFAULT_SMART_RULES.budgetWarningPct
    ),
    lowBalanceThresholdMad: clampNumber(
      parsed.lowBalanceThresholdMad,
      0,
      500000,
      DEFAULT_SMART_RULES.lowBalanceThresholdMad
    ),
    billLeadDays: clampNumber(parsed.billLeadDays, 1, 14, DEFAULT_SMART_RULES.billLeadDays),
    debtReminderDays: clampNumber(
      parsed.debtReminderDays,
      3,
      60,
      DEFAULT_SMART_RULES.debtReminderDays
    ),
    marketMovePct: clampNumber(parsed.marketMovePct, 2, 30, DEFAULT_SMART_RULES.marketMovePct),
  };
}

export function isValidDeliveryMode(value: unknown): value is NotificationDeliveryMode {
  return value === 'instant_and_briefing' || value === 'briefing_only' || value === 'urgent_only';
}

export function isWithinQuietHours(
  currentTimeHHMM: string,
  quietStartHHMM: string,
  quietEndHHMM: string
): boolean {
  if (
    !isValidTimeString(currentTimeHHMM) ||
    !isValidTimeString(quietStartHHMM) ||
    !isValidTimeString(quietEndHHMM)
  ) {
    return false;
  }
  if (quietStartHHMM === quietEndHHMM) return false;
  if (quietStartHHMM < quietEndHHMM) {
    return currentTimeHHMM >= quietStartHHMM && currentTimeHHMM < quietEndHHMM;
  }
  // Overnight span (e.g. 22:00 -> 07:00)
  return currentTimeHHMM >= quietStartHHMM || currentTimeHHMM < quietEndHHMM;
}

export function shouldDispatchExternalPush(
  priority: NotificationPriority,
  source: NotificationSource,
  prefs: Pick<PulsePreferences, 'enabled' | 'deliveryMode' | 'quietHoursStart' | 'quietHoursEnd'>,
  currentLocalTimeHHMM: string
): boolean {
  if (!prefs.enabled) return false;
  if (source === 'test') return true;
  if (isWithinQuietHours(currentLocalTimeHHMM, prefs.quietHoursStart, prefs.quietHoursEnd)) {
    return false;
  }
  if (prefs.deliveryMode === 'urgent_only') {
    return priority === 'urgent';
  }
  if (prefs.deliveryMode === 'briefing_only') {
    return source === 'briefing' || priority === 'urgent';
  }
  return true;
}

export function resolveAndroidChannelId(
  pillar: NotificationPillar,
  priority: NotificationPriority
): AndroidNotificationChannelId {
  if (priority === 'urgent' || pillar === 'guardrails') {
    return 'truespend_urgent';
  }
  if (pillar === 'commitments') {
    return 'truespend_commitments';
  }
  return 'truespend_briefings';
}

/** Deterministic positive integer ID in [200000, 299999] for Capacitor Android local notifications. */
export function deterministicNotificationId(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 200000 + ((hash >>> 0) % 100000);
}

function formatMadCompact(amount: number): string {
  const rounded = Math.round(amount);
  return `${rounded.toLocaleString('en-US')} MAD`;
}

function parseDateSafe(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function daysBetweenUtc(from: Date, to: Date): number {
  const fromUtc = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const toUtc = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.round((toUtc - fromUtc) / 86400000);
}

function slugKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'item';
}

export function evaluatePulseSignals(
  snapshot: PulseSnapshotInput,
  rulesInput?: Partial<NotificationSmartRules>
): SignalCandidate[] {
  const now = snapshot.now ?? new Date();
  const dateKey = snapshot.dateKey ?? now.toISOString().slice(0, 10);
  const monthKey = dateKey.slice(0, 7);
  const rules = normalizeSmartRules(rulesInput);
  const signals: SignalCandidate[] = [];

  const dailyAllowance = Number(snapshot.dailyAllowance ?? 0);
  const dailyRemaining = Number(snapshot.dailyRemaining ?? 0);
  const daysUntilPayday = Math.max(0, Math.round(Number(snapshot.daysUntilPayday ?? 0)));
  const totalLiquidBalance = Number(snapshot.totalLiquidBalance ?? 0);
  const emergencyBuffer = Number(snapshot.emergencyBuffer ?? 0);

  // ── 1. GUARDRAILS PILLAR ─────────────────────────────────────────────────
  if (rules.pillars.guardrails) {
    // 1a. Daily Safe-to-Spend exceeded
    if (dailyAllowance > 0 && dailyRemaining < 0) {
      const overBy = Math.abs(dailyRemaining);
      signals.push({
        dedupeKey: `guardrail:daily_overrun:${dateKey}`,
        pillar: 'guardrails',
        priority: 'urgent',
        title: 'Daily Safe-to-Spend exceeded',
        body: `You are ${formatMadCompact(overBy)} past today's ${formatMadCompact(dailyAllowance)} allowance with ${daysUntilPayday}d left until payday.`,
        metricLabel: `-${formatMadCompact(overBy)}`,
        actionTab: 'transactions',
        actionLabel: 'Inspect Spending',
        source: 'live_rule',
      });
    }

    // 1b. Low liquid cash guardrail or emergency buffer breach
    const effectiveFloor = Math.max(rules.lowBalanceThresholdMad, emergencyBuffer);
    if (effectiveFloor > 0 && totalLiquidBalance > 0 && totalLiquidBalance < effectiveFloor) {
      const floorLabel =
        emergencyBuffer > 0 && emergencyBuffer >= rules.lowBalanceThresholdMad
          ? `your ${formatMadCompact(emergencyBuffer)} emergency buffer`
          : `your ${formatMadCompact(rules.lowBalanceThresholdMad)} cash floor`;
      signals.push({
        dedupeKey: `guardrail:low_cash:${dateKey}`,
        pillar: 'guardrails',
        priority: 'urgent',
        title: 'Liquid cash below guardrail',
        body: `Available cash across bank and cash wallets is ${formatMadCompact(totalLiquidBalance)}, below ${floorLabel}.`,
        metricLabel: formatMadCompact(totalLiquidBalance),
        actionTab: 'accounts',
        actionLabel: 'Check Wallets',
        source: 'live_rule',
      });
    }

    // 1c. Category budget warnings & overruns (using user's custom %)
    const budgets = Array.isArray(snapshot.budgets) ? snapshot.budgets : [];
    const flaggedBudgets = budgets
      .filter((b) => Number(b.amount) > 0 && Number(b.spent) > 0)
      .map((b) => ({
        category: b.category,
        amount: Number(b.amount),
        spent: Number(b.spent),
        pct: Math.round((Number(b.spent) / Number(b.amount)) * 100),
      }))
      .filter((b) => b.pct >= rules.budgetWarningPct)
      .sort((a, b) => b.pct - a.pct)
      .slice(0, 3);

    for (const b of flaggedBudgets) {
      const exceeded = b.spent > b.amount;
      const tier = exceeded ? 'exceeded' : 'warning';
      const delta = exceeded ? b.spent - b.amount : b.amount - b.spent;
      signals.push({
        dedupeKey: `guardrail:budget:${slugKey(b.category)}:${tier}:${monthKey}`,
        pillar: 'guardrails',
        priority: exceeded ? 'urgent' : 'action',
        title: exceeded ? `${b.category} budget exceeded` : `${b.category} nearing budget limit`,
        body: exceeded
          ? `${formatMadCompact(b.spent)} spent against ${formatMadCompact(b.amount)} (${formatMadCompact(delta)} over).`
          : `${formatMadCompact(b.spent)} of ${formatMadCompact(b.amount)} used — ${formatMadCompact(delta)} remaining this month.`,
        metricLabel: `${b.pct}% used`,
        actionTab: 'budgets',
        actionLabel: 'Review Budgets',
        source: 'live_rule',
      });
    }
  }

  // ── 2. COMMITMENTS PILLAR ────────────────────────────────────────────────
  if (rules.pillars.commitments) {
    // 2a. Upcoming active subscriptions within billLeadDays
    const subs = Array.isArray(snapshot.subscriptions) ? snapshot.subscriptions : [];
    const dueSoon = subs
      .filter((s) => (s.status || 'active') === 'active' && Number(s.amount) > 0)
      .map((s) => {
        const due = parseDateSafe(s.nextBillingDate);
        if (!due) return null;
        const daysAway = daysBetweenUtc(now, due);
        return {
          ...s,
          due,
          dueKey: due.toISOString().slice(0, 10),
          daysAway,
        };
      })
      .filter((s): s is NonNullable<typeof s> => s !== null && s.daysAway >= 0 && s.daysAway <= rules.billLeadDays)
      .sort((a, b) => a.daysAway - b.daysAway)
      .slice(0, 4);

    for (const sub of dueSoon) {
      const timing =
        sub.daysAway === 0 ? 'today' : sub.daysAway === 1 ? 'tomorrow' : `in ${sub.daysAway} days`;
      signals.push({
        dedupeKey: `commitment:sub:${sub.id || slugKey(sub.name)}:${sub.dueKey}`,
        pillar: 'commitments',
        priority: sub.daysAway <= 1 ? 'action' : 'info',
        title: `${sub.name} renews ${timing}`,
        body: `Expected charge of ${formatMadCompact(Number(sub.amount))} on ${sub.dueKey}. Confirm your wallet has room before renewal.`,
        metricLabel: `${formatMadCompact(Number(sub.amount))} · ${sub.daysAway === 0 ? 'Today' : `${sub.daysAway}d`}`,
        actionTab: 'subscriptions',
        actionLabel: 'Open Subscriptions',
        source: 'live_rule',
      });
    }

    // 2b. Upcoming scheduled payroll within 2 days
    const payrolls = Array.isArray(snapshot.payrolls) ? snapshot.payrolls : [];
    const upcomingPayroll = payrolls
      .filter((p) => (p.status || 'Scheduled').toLowerCase() === 'scheduled')
      .map((p) => {
        const dt = parseDateSafe(p.scheduledDate ?? p.expectedDate);
        if (!dt) return null;
        return {
          ...p,
          dt,
          dueKey: dt.toISOString().slice(0, 10),
          daysAway: daysBetweenUtc(now, dt),
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null && p.daysAway >= 0 && p.daysAway <= 2)
      .sort((a, b) => a.daysAway - b.daysAway)[0];

    if (upcomingPayroll) {
      const when =
        upcomingPayroll.daysAway === 0
          ? 'today'
          : upcomingPayroll.daysAway === 1
          ? 'tomorrow'
          : 'in 2 days';
      const amt = Number(upcomingPayroll.amount ?? 0);
      signals.push({
        dedupeKey: `commitment:payroll:${upcomingPayroll.id || upcomingPayroll.dueKey}:${upcomingPayroll.dueKey}`,
        pillar: 'commitments',
        priority: 'info',
        title: `Payday scheduled ${when}`,
        body: `${upcomingPayroll.label || 'Scheduled payroll'}${amt > 0 ? ` (${formatMadCompact(amt)})` : ''} is queued for ${upcomingPayroll.dueKey}.`,
        metricLabel: amt > 0 ? `+${formatMadCompact(amt)}` : when,
        actionTab: 'overview',
        actionLabel: 'View Cashflow',
        source: 'live_rule',
      });
    }

    // 2c. Aging pending debts / receivables older than debtReminderDays
    const debts = Array.isArray(snapshot.debts) ? snapshot.debts : [];
    const agingDebts = debts
      .filter((d) => (d.status || 'Pending') === 'Pending')
      .map((d) => {
        const remaining = Number(d.remainingAmount ?? d.amount ?? 0);
        const created = parseDateSafe(d.createdAt);
        const ageDays = created ? Math.max(0, daysBetweenUtc(created, now)) : 0;
        return {
          ...d,
          name: d.personName || d.contactName || 'Contact',
          remaining,
          ageDays,
        };
      })
      .filter((d) => d.remaining > 0 && d.ageDays >= rules.debtReminderDays)
      .sort((a, b) => b.remaining - a.remaining)
      .slice(0, 2);

    for (const debt of agingDebts) {
      const isReceivable = debt.type === 'Receivable';
      const weekBucket = `${dateKey.slice(0, 7)}-w${Math.ceil(now.getUTCDate() / 7)}`;
      signals.push({
        dedupeKey: `commitment:debt:${debt.id || slugKey(debt.name)}:${weekBucket}`,
        pillar: 'commitments',
        priority: 'action',
        title: isReceivable
          ? `Follow up with ${debt.name}`
          : `Open balance owed to ${debt.name}`,
        body: isReceivable
          ? `${formatMadCompact(debt.remaining)} receivable has been open for ${debt.ageDays} days.`
          : `${formatMadCompact(debt.remaining)} payable has been pending for ${debt.ageDays} days.`,
        metricLabel: `${formatMadCompact(debt.remaining)} · ${debt.ageDays}d`,
        actionTab: 'debts',
        actionLabel: 'Manage Debts',
        source: 'live_rule',
      });
    }
  }

  // ── 3. WEALTH & PORTFOLIO PILLAR ─────────────────────────────────────────
  if (rules.pillars.wealth) {
    // 3a. Goal milestones (25%, 50%, 75%, 100%)
    const goals = Array.isArray(snapshot.goals) ? snapshot.goals : [];
    for (const g of goals) {
      const target = Number(g.targetAmount ?? 0);
      const current = Number(g.currentAmount ?? 0);
      if (target <= 0 || current <= 0) continue;
      const pct = Math.floor((current / target) * 100);
      const milestone =
        pct >= 100 ? 100 : pct >= 75 ? 75 : pct >= 50 ? 50 : pct >= 25 ? 25 : 0;
      if (milestone > 0) {
        signals.push({
          dedupeKey: `wealth:goal_milestone:${g.id || slugKey(g.name)}:${milestone}`,
          pillar: 'wealth',
          priority: 'win',
          title:
            milestone === 100
              ? `Goal reached: ${g.name}`
              : `${g.name} passed ${milestone}%`,
          body:
            milestone === 100
              ? `You hit ${formatMadCompact(current)} of your ${formatMadCompact(target)} target.`
              : `${formatMadCompact(current)} saved of ${formatMadCompact(target)} (${formatMadCompact(Math.max(0, target - current))} to go).`,
          metricLabel: `${Math.min(pct, 100)}%`,
          actionTab: 'goals',
          actionLabel: 'Open Goals',
          source: 'live_rule',
        });
      }
    }

    // 3b. Significant market position movers
    const positions = Array.isArray(snapshot.positions) ? snapshot.positions : [];
    const movers = positions
      .filter((p) => p.symbol && p.dayChangePct !== null && p.dayChangePct !== undefined)
      .filter((p) => Math.abs(Number(p.dayChangePct)) >= rules.marketMovePct)
      .sort((a, b) => Math.abs(Number(b.dayChangePct ?? 0)) - Math.abs(Number(a.dayChangePct ?? 0)))
      .slice(0, 2);

    for (const pos of movers) {
      const pct = Number(pos.dayChangePct ?? 0);
      const sign = pct >= 0 ? '+' : '';
      signals.push({
        dedupeKey: `wealth:mover:${slugKey(pos.symbol)}:${dateKey}`,
        pillar: 'wealth',
        priority: pct >= 0 ? 'win' : 'action',
        title: `${pos.symbol.toUpperCase()} moved ${sign}${pct.toFixed(1)}%`,
        body: `${pos.name || pos.symbol.toUpperCase()} crossed your ±${rules.marketMovePct}% watchlist threshold today.`,
        metricLabel: `${sign}${pct.toFixed(1)}%`,
        actionTab: 'investments',
        actionLabel: 'Open Portfolio',
        source: 'live_rule',
      });
    }
  }

  return signals;
}

export function buildMorningBriefingSignal(
  snapshot: PulseSnapshotInput,
  urgentCount: number
): SignalCandidate {
  const now = snapshot.now ?? new Date();
  const dateKey = snapshot.dateKey ?? now.toISOString().slice(0, 10);
  const safeToday = Math.max(0, Number(snapshot.dailyRemaining ?? snapshot.dailyAllowance ?? 0));
  const daysToPayday = Math.max(0, Math.round(Number(snapshot.daysUntilPayday ?? 0)));
  const dueToday = (snapshot.subscriptions || []).filter((s) => {
    if ((s.status || 'active') !== 'active') return false;
    const dt = parseDateSafe(s.nextBillingDate);
    return dt ? daysBetweenUtc(now, dt) === 0 : false;
  });

  const parts: string[] = [];
  if (safeToday > 0) {
    parts.push(`Safe to spend today: ${formatMadCompact(safeToday)}`);
  }
  if (daysToPayday > 0) {
    parts.push(`${daysToPayday}d to payday`);
  }
  if (dueToday.length > 0) {
    const dueTotal = dueToday.reduce((sum, s) => sum + Number(s.amount || 0), 0);
    parts.push(`${dueToday.length} bill${dueToday.length > 1 ? 's' : ''} due (${formatMadCompact(dueTotal)})`);
  }
  if (urgentCount > 0) {
    parts.push(`${urgentCount} guardrail alert${urgentCount > 1 ? 's' : ''} active`);
  }

  return {
    dedupeKey: `briefing:morning:${dateKey}`,
    pillar: 'briefings',
    priority: urgentCount > 0 ? 'action' : 'info',
    title: 'Morning Cashflow Briefing',
    body:
      parts.length > 0
        ? `${parts.join(' · ')}.`
        : 'All accounts, budgets, and upcoming bills are on track today.',
    metricLabel: safeToday > 0 ? `${formatMadCompact(safeToday)} / day` : 'On track',
    actionTab: 'overview',
    actionLabel: 'Open Overview',
    source: 'briefing',
  };
}

export function buildEveningWrapSignal(snapshot: PulseSnapshotInput): SignalCandidate {
  const now = snapshot.now ?? new Date();
  const dateKey = snapshot.dateKey ?? now.toISOString().slice(0, 10);
  const todaySpend = Math.max(0, Number(snapshot.todayExpenseMad ?? 0));
  const dailyAllowance = Math.max(0, Number(snapshot.dailyAllowance ?? 0));

  if (todaySpend === 0) {
    return {
      dedupeKey: `briefing:evening:${dateKey}`,
      pillar: 'briefings',
      priority: 'win',
      title: 'Evening Wrap-Up: Zero-spend day',
      body: 'No expenses logged today — your daily allowance carries straight into the rest of this cycle.',
      metricLabel: '0 MAD spent',
      actionTab: 'overview',
      actionLabel: 'Review Day',
      source: 'briefing',
    };
  }

  const underBudget = dailyAllowance > 0 && todaySpend <= dailyAllowance;
  return {
    dedupeKey: `briefing:evening:${dateKey}`,
    pillar: 'briefings',
    priority: underBudget ? 'win' : 'info',
    title: 'Evening Cashflow Wrap-Up',
    body:
      dailyAllowance > 0
        ? `Today's spend totaled ${formatMadCompact(todaySpend)} vs your ${formatMadCompact(dailyAllowance)} daily pace.`
        : `You logged ${formatMadCompact(todaySpend)} in expenses today.`,
    metricLabel: formatMadCompact(todaySpend),
    actionTab: 'transactions',
    actionLabel: 'Inspect Today',
    source: 'briefing',
  };
}

export function buildPulseBriefingSummary(
  snapshot: PulseSnapshotInput,
  unreadUrgentCount: number
): PulseBriefingSummary {
  const now = snapshot.now ?? new Date();
  const hour = now.getHours();
  const greeting =
    hour < 12 ? 'Morning Pulse' : hour < 18 ? 'Midday Pulse' : 'Evening Pulse';
  const dailyAllowanceMad = Math.max(0, Number(snapshot.dailyAllowance ?? 0));
  const safeToSpendTodayMad = Number(snapshot.dailyRemaining ?? dailyAllowanceMad);
  const daysUntilPayday = Math.max(0, Math.round(Number(snapshot.daysUntilPayday ?? 0)));
  const liquidBalanceMad = Number(snapshot.totalLiquidBalance ?? 0);

  const upcomingBills = (snapshot.subscriptions || []).filter((s) => {
    if ((s.status || 'active') !== 'active') return false;
    const dt = parseDateSafe(s.nextBillingDate);
    if (!dt) return false;
    const d = daysBetweenUtc(now, dt);
    return d >= 0 && d <= 7;
  });
  const upcomingBillsTotalMad = upcomingBills.reduce((s, item) => s + Number(item.amount || 0), 0);

  const headline =
    unreadUrgentCount > 0
      ? `${unreadUrgentCount} guardrail alert${unreadUrgentCount > 1 ? 's need' : ' needs'} attention`
      : upcomingBills.length > 0
      ? `${upcomingBills.length} upcoming renewal${upcomingBills.length > 1 ? 's' : ''} in the next 7 days`
      : 'Cashflow and budgets are steady';

  return {
    greeting,
    headline,
    safeToSpendTodayMad,
    dailyAllowanceMad,
    daysUntilPayday,
    upcomingBillsCount: upcomingBills.length,
    upcomingBillsTotalMad,
    urgentCount: unreadUrgentCount,
    liquidBalanceMad,
  };
}

/**
 * Computes deterministic upcoming 7-day Android LocalNotification schedule specs.
 * Ensures Android delivers real notifications even when the app is closed, with unique
 * per-event IDs and proper Android Notification Channel assignment.
 */
export function buildAndroidNotificationSchedule(
  snapshot: PulseSnapshotInput,
  prefs: PulsePreferences
): AndroidScheduledNotificationSpec[] {
  if (!prefs.enabled) return [];

  const now = snapshot.now ?? new Date();
  const rules = normalizeSmartRules(prefs.smartRules, prefs);
  const specs: AndroidScheduledNotificationSpec[] = [];

  const [morningH, morningM] = (isValidTimeString(prefs.deliveryTime)
    ? prefs.deliveryTime
    : '09:00'
  )
    .split(':')
    .map(Number);

  const [eveningH, eveningM] = (isValidTimeString(prefs.eveningWrapTime)
    ? prefs.eveningWrapTime
    : '20:30'
  )
    .split(':')
    .map(Number);

  const makeLocalDate = (daysFromNow: number, hours: number, minutes: number): Date => {
    const dt = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + daysFromNow,
      hours,
      minutes,
      0,
      0
    );
    return dt;
  };

  // 1. Morning Briefings for next 5 days (unless urgent_only or briefings pillar disabled)
  if (prefs.deliveryMode !== 'urgent_only' && rules.pillars.briefings) {
    const safeDaily = Math.max(0, Number(snapshot.dailyRemaining ?? snapshot.dailyAllowance ?? 0));
    const daysToPayday = Math.max(0, Math.round(Number(snapshot.daysUntilPayday ?? 0)));

    for (let offset = 0; offset < 5; offset += 1) {
      const target = makeLocalDate(offset, morningH, morningM);
      if (target.getTime() <= now.getTime() + 60_000) continue;
      const dateKey = target.toISOString().slice(0, 10);
      const dedupeKey = `android:morning_briefing:${dateKey}`;
      specs.push({
        id: deterministicNotificationId(dedupeKey),
        channelId: 'truespend_briefings',
        title: 'TrueSpend Morning Briefing',
        body:
          safeDaily > 0
            ? `Daily Safe-to-Spend pace: ${formatMadCompact(safeDaily)}${daysToPayday > offset ? ` · ${daysToPayday - offset}d to payday` : ''}. Tap to review today's pulse.`
            : 'Check your daily Safe-to-Spend pace and upcoming cashflow commitments.',
        scheduleAtIso: target.toISOString(),
        actionTab: 'overview',
        dedupeKey,
      });
    }

    // 2. Optional Evening Wrap-Up for next 3 days
    if (prefs.eveningWrapEnabled) {
      for (let offset = 0; offset < 3; offset += 1) {
        const target = makeLocalDate(offset, eveningH, eveningM);
        if (target.getTime() <= now.getTime() + 60_000) continue;
        const dateKey = target.toISOString().slice(0, 10);
        const dedupeKey = `android:evening_wrap:${dateKey}`;
        specs.push({
          id: deterministicNotificationId(dedupeKey),
          channelId: 'truespend_briefings',
          title: 'TrueSpend Evening Wrap-Up',
          body: 'Take 30 seconds to verify today’s spending and keep your daily streak accurate.',
          scheduleAtIso: target.toISOString(),
          actionTab: 'transactions',
          dedupeKey,
        });
      }
    }
  }

  // 3. Upcoming Subscription & Bill Renewals in next 7 days (on reminder day at morningH:morningM)
  if (prefs.deliveryMode === 'instant_and_briefing' && rules.pillars.commitments) {
    const subs = Array.isArray(snapshot.subscriptions) ? snapshot.subscriptions : [];
    for (const sub of subs) {
      if ((sub.status || 'active') !== 'active' || Number(sub.amount) <= 0) continue;
      const due = parseDateSafe(sub.nextBillingDate);
      if (!due) continue;
      const daysUntilDue = daysBetweenUtc(now, due);
      if (daysUntilDue < 0 || daysUntilDue > 7) continue;

      const remindOffset = Math.max(0, daysUntilDue - Math.min(1, rules.billLeadDays));
      const fireAt = makeLocalDate(remindOffset, morningH, Math.min(59, morningM + 5));
      if (fireAt.getTime() <= now.getTime() + 60_000) continue;

      const dueKey = due.toISOString().slice(0, 10);
      const dedupeKey = `android:bill:${sub.id || slugKey(sub.name)}:${dueKey}`;
      specs.push({
        id: deterministicNotificationId(dedupeKey),
        channelId: 'truespend_commitments',
        title: `${sub.name} renewing soon`,
        body: `${formatMadCompact(Number(sub.amount))} scheduled for ${dueKey}. Tap to review subscriptions.`,
        scheduleAtIso: fireAt.toISOString(),
        actionTab: 'subscriptions',
        dedupeKey,
      });
    }

    // 4. Upcoming Scheduled Payroll in next 7 days
    const payrolls = Array.isArray(snapshot.payrolls) ? snapshot.payrolls : [];
    for (const payroll of payrolls) {
      if ((payroll.status || 'Scheduled').toLowerCase() !== 'scheduled') continue;
      const dt = parseDateSafe(payroll.scheduledDate ?? payroll.expectedDate);
      if (!dt) continue;
      const daysAway = daysBetweenUtc(now, dt);
      if (daysAway < 0 || daysAway > 7) continue;

      const fireAt = makeLocalDate(daysAway, morningH, Math.min(59, morningM + 10));
      if (fireAt.getTime() <= now.getTime() + 60_000) continue;

      const dueKey = dt.toISOString().slice(0, 10);
      const dedupeKey = `android:payroll:${payroll.id || dueKey}:${dueKey}`;
      const amt = Number(payroll.amount ?? 0);
      specs.push({
        id: deterministicNotificationId(dedupeKey),
        channelId: 'truespend_commitments',
        title: 'Payday Arriving Today',
        body: `${payroll.label || 'Scheduled payroll'}${amt > 0 ? ` (${formatMadCompact(amt)})` : ''} is scheduled today.`,
        scheduleAtIso: fireAt.toISOString(),
        actionTab: 'overview',
        dedupeKey,
      });
    }
  }

  return specs.slice(0, 24);
}
