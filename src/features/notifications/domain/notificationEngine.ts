/**
 * TrueSpend Daily Rotating Notification Engine (Pure Domain Module)
 *
 * Strictly platform-agnostic (zero React, Express, DB, or DOM dependencies).
 * Shared by:
 * - Backend scheduler (`NotificationScheduler` / Web Push)
 * - Web client (live 3-slot rotation preview + Web Push settings)
 * - Native Android Capacitor (`LocalNotifications` 7-day non-repeating schedule)
 *
 * Design principles:
 * 1. Three classified daily slots:
 *    - Morning  (default 09:00): Current state, Safe-to-Spend & daily runway
 *    - Midday   (default 13:30): Midday check-in & rotating real financial facts
 *    - Afternoon(default 18:30): Goals, portfolio, wealth progress & day wrap-up
 * 2. Strict anti-repetition:
 *    - Every fact/insight carries a unique `topicKey` and optional `entityKey`
 *    - Recently delivered `topicKey`s are excluded across days (rolling 7-day cooldown)
 *    - Multi-entity pools (subscriptions, budgets, goals, stocks, debts) rotate
 *      through every distinct item rather than getting stuck on #1 (e.g. Rent).
 * 3. Zero in-app inbox / read-unread tracking — pure OS notifications that deep-link
 *    directly to the relevant TrueSpend tab on tap.
 */

export type DailySlot = 'morning' | 'midday' | 'afternoon';

export type NotificationActionTab =
  | 'overview'
  | 'transactions'
  | 'budgets'
  | 'subscriptions'
  | 'debts'
  | 'goals'
  | 'investments'
  | 'calendar'
  | 'accounts'
  | 'settings';

export type NotificationPriority = 'urgent' | 'action' | 'info' | 'win';

export type NotificationPillar = 'guardrails' | 'commitments' | 'wealth' | 'briefings' | 'system';

export type NotificationDeliveryMode = 'instant_and_briefing' | 'briefing_only' | 'urgent_only';

export type NotificationTopicGroup =
  | 'spendingState'
  | 'budgets'
  | 'billsAndDebts'
  | 'wealthAndGoals';

export interface DailySlotConfig {
  enabled: boolean;
  time: string; // HH:MM (24h)
}

export interface NotificationSmartRules {
  slots: Record<DailySlot, DailySlotConfig>;
  topics: Record<NotificationTopicGroup, boolean>;
  budgetWarningPct: number; // 50..100
  lowCashFloorMad: number; // 0..1000000
  billLeadDays: number; // 1..14
  debtFollowUpDays: number; // 1..90
  stockMovePct: number; // 1..50
  /** Legacy compatibility mirror for older readers/tests */
  pillars: Record<'guardrails' | 'commitments' | 'wealth' | 'briefings', boolean>;
}

export interface PulsePreferences {
  enabled: boolean;
  deliveryMode: NotificationDeliveryMode;
  deliveryTime: string; // Synced with slots.morning.time (HH:MM)
  eveningWrapEnabled: boolean; // Synced with slots.afternoon.enabled
  eveningWrapTime: string; // Synced with slots.afternoon.time (HH:MM)
  timezone: string;
  quietHoursStart: string; // HH:MM
  quietHoursEnd: string; // HH:MM
  smartRules: NotificationSmartRules;
  // Legacy DB column mirrors
  dailyInsightEnabled?: boolean;
  budgetWarningEnabled?: boolean;
  forecastWarningEnabled?: boolean;
  debtReminderEnabled?: boolean;
  anomalyEnabled?: boolean;
  goalEnabled?: boolean;
}

export interface SnapshotBudget {
  category: string;
  amount: number;
  spent: number;
}

export interface SnapshotSubscription {
  id?: string;
  name: string;
  amount: number;
  currency?: string;
  status?: string;
  billingCycle?: string | null;
  nextBillingDate?: string | Date | null;
}

export interface SnapshotDebt {
  id?: string;
  contactName: string;
  type: 'OWED_TO_ME' | 'I_OWE' | string;
  status?: string;
  amount: number;
  remainingAmount?: number;
  createdAt?: string | Date | null;
}

export interface SnapshotGoal {
  id?: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  deadline?: string | Date | null;
}

export interface SnapshotPayroll {
  id?: string;
  label?: string;
  amount: number;
  status?: string;
  scheduledDate?: string | Date | null;
}

export interface SnapshotPosition {
  symbol: string;
  name?: string;
  dayChangePct?: number | null;
  valueMad?: number | null;
}

export interface PulseSnapshotInput {
  now?: Date;
  dateKey?: string; // YYYY-MM-DD in user's local timezone
  currency?: string;
  monthlyIncome?: number;
  monthlyExpenses?: number;
  dailyAllowance?: number;
  dailyRemaining?: number;
  daysUntilPayday?: number;
  emergencyBuffer?: number;
  totalLiquidBalance?: number;
  todayExpenseMad?: number;
  budgets?: SnapshotBudget[];
  subscriptions?: SnapshotSubscription[];
  debts?: SnapshotDebt[];
  goals?: SnapshotGoal[];
  payrolls?: SnapshotPayroll[];
  positions?: SnapshotPosition[];
}

export interface SlotNotificationCandidate {
  slot: DailySlot;
  topicKey: string; // Unique key for anti-repetition (e.g. "midday:sub:netflix")
  entityKey?: string; // Optional shared entity key to prevent consecutive repeats of same item
  topicGroup: NotificationTopicGroup;
  pillar: NotificationPillar;
  priority: NotificationPriority;
  categoryLabel: string; // Short human label (e.g. "Safe-to-Spend", "Budget Check", "Goal Progress")
  title: string;
  body: string;
  metricLabel: string | null;
  actionTab: NotificationActionTab;
  actionLabel: string;
  weight: number; // Higher = more relevant when fresh
}

export interface ScheduledAndroidNotificationSpec {
  id: number; // Deterministic integer ID in 300000..300999
  slot: DailySlot;
  topicKey: string;
  channelId: string;
  title: string;
  body: string;
  atIso: string;
  dateKey: string;
  actionTab: NotificationActionTab;
  pillar: NotificationPillar;
  priority: NotificationPriority;
  categoryLabel: string;
  metricLabel: string | null;
}

export interface DaySlotPreview {
  dayOffset: number;
  dateKey: string;
  dayLabel: string;
  items: Array<{
    slot: DailySlot;
    time: string;
    enabled: boolean;
    suppressedByQuietHours: boolean;
    notification: SlotNotificationCandidate | null;
  }>;
}

export const SLOT_META: Record<
  DailySlot,
  {
    label: string;
    shortLabel: string;
    defaultTime: string;
    channelId: string;
    description: string;
  }
> = {
  morning: {
    label: 'Morning',
    shortLabel: 'Morning',
    defaultTime: '09:00',
    channelId: 'truespend_morning',
    description: 'Current financial state, safe-to-spend allowance, cash buffer & cycle pace.',
  },
  midday: {
    label: 'Midday',
    shortLabel: 'Midday',
    defaultTime: '13:30',
    channelId: 'truespend_midday',
    description: 'Rotating facts from your budgets, recurring bills, receivables & midday pace.',
  },
  afternoon: {
    label: 'Afternoon',
    shortLabel: 'Afternoon',
    defaultTime: '18:30',
    channelId: 'truespend_afternoon',
    description: 'Savings goals, portfolio perspective, net cashflow momentum & day wrap-up.',
  },
};

export const DAILY_SLOTS: ReadonlyArray<DailySlot> = ['morning', 'midday', 'afternoon'];

export const DEFAULT_SMART_RULES: NotificationSmartRules = {
  slots: {
    morning: { enabled: true, time: '09:00' },
    midday: { enabled: true, time: '13:30' },
    afternoon: { enabled: true, time: '18:30' },
  },
  topics: {
    spendingState: true,
    budgets: true,
    billsAndDebts: true,
    wealthAndGoals: true,
  },
  budgetWarningPct: 85,
  lowCashFloorMad: 1000,
  billLeadDays: 3,
  debtFollowUpDays: 14,
  stockMovePct: 5,
  pillars: {
    guardrails: true,
    commitments: true,
    wealth: true,
    briefings: true,
  },
};

export const DEFAULT_PULSE_PREFERENCES: PulsePreferences = {
  enabled: false,
  deliveryMode: 'instant_and_briefing',
  deliveryTime: '09:00',
  eveningWrapEnabled: true,
  eveningWrapTime: '18:30',
  timezone: 'Africa/Casablanca',
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
  smartRules: DEFAULT_SMART_RULES,
  dailyInsightEnabled: true,
  budgetWarningEnabled: true,
  forecastWarningEnabled: true,
  debtReminderEnabled: true,
  anomalyEnabled: true,
  goalEnabled: true,
};

export const ANDROID_NOTIFICATION_CHANNELS: ReadonlyArray<{
  id: string;
  name: string;
  description: string;
  importance: 3 | 4;
}> = [
  {
    id: 'truespend_morning',
    name: 'Morning Snapshot',
    description: 'Daily morning spending state, Safe-to-Spend allowance, and cash buffer check.',
    importance: 3,
  },
  {
    id: 'truespend_midday',
    name: 'Midday Facts & Check-In',
    description: 'Rotating midday insights across budgets, bills, subscriptions, and receivables.',
    importance: 3,
  },
  {
    id: 'truespend_afternoon',
    name: 'Afternoon Wealth & Wrap-Up',
    description: 'Afternoon goal milestones, portfolio perspective, and daily spending wrap-up.',
    importance: 3,
  },
  {
    id: 'truespend_urgent',
    name: 'Urgent Cashflow Alerts',
    description: 'Critical budget limit breaches and low liquid cash warnings.',
    importance: 4,
  },
];

// ── Validation & Normalization Helpers ──────────────────────────────────────

export function isValidTimeString(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

export function isValidDeliveryMode(value: unknown): value is NotificationDeliveryMode {
  return value === 'instant_and_briefing' || value === 'briefing_only' || value === 'urgent_only';
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function normalizeSmartRules(
  raw: unknown,
  legacyFlags?: {
    dailyInsightEnabled?: boolean | null;
    budgetWarningEnabled?: boolean | null;
    forecastWarningEnabled?: boolean | null;
    debtReminderEnabled?: boolean | null;
    goalEnabled?: boolean | null;
    deliveryTime?: string | null;
    eveningWrapEnabled?: boolean | null;
    eveningWrapTime?: string | null;
  }
): NotificationSmartRules {
  let parsed: Record<string, any> = {};
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const json = JSON.parse(raw);
      if (json && typeof json === 'object') parsed = json;
    } catch {
      parsed = {};
    }
  } else if (raw && typeof raw === 'object') {
    parsed = raw as Record<string, any>;
  }

  const rawSlots = parsed.slots && typeof parsed.slots === 'object' ? parsed.slots : {};
  const rawTopics = parsed.topics && typeof parsed.topics === 'object' ? parsed.topics : {};
  const rawPillars = parsed.pillars && typeof parsed.pillars === 'object' ? parsed.pillars : {};

  const morningTime = isValidTimeString(rawSlots.morning?.time)
    ? rawSlots.morning.time.trim()
    : isValidTimeString(legacyFlags?.deliveryTime)
    ? legacyFlags!.deliveryTime!.trim()
    : DEFAULT_SMART_RULES.slots.morning.time;

  const middayTime = isValidTimeString(rawSlots.midday?.time)
    ? rawSlots.midday.time.trim()
    : DEFAULT_SMART_RULES.slots.midday.time;

  const afternoonTime = isValidTimeString(rawSlots.afternoon?.time)
    ? rawSlots.afternoon.time.trim()
    : isValidTimeString(legacyFlags?.eveningWrapTime)
    ? legacyFlags!.eveningWrapTime!.trim()
    : DEFAULT_SMART_RULES.slots.afternoon.time;

  const slots: Record<DailySlot, DailySlotConfig> = {
    morning: {
      enabled:
        typeof rawSlots.morning?.enabled === 'boolean'
          ? rawSlots.morning.enabled
          : typeof legacyFlags?.dailyInsightEnabled === 'boolean'
          ? legacyFlags.dailyInsightEnabled
          : true,
      time: morningTime,
    },
    midday: {
      enabled: typeof rawSlots.midday?.enabled === 'boolean' ? rawSlots.midday.enabled : true,
      time: middayTime,
    },
    afternoon: {
      enabled:
        typeof rawSlots.afternoon?.enabled === 'boolean'
          ? rawSlots.afternoon.enabled
          : typeof legacyFlags?.eveningWrapEnabled === 'boolean'
          ? legacyFlags.eveningWrapEnabled
          : true,
      time: afternoonTime,
    },
  };

  const spendingState =
    typeof rawTopics.spendingState === 'boolean'
      ? rawTopics.spendingState
      : typeof rawPillars.briefings === 'boolean'
      ? rawPillars.briefings
      : true;

  const budgets =
    typeof rawTopics.budgets === 'boolean'
      ? rawTopics.budgets
      : typeof rawPillars.guardrails === 'boolean'
      ? rawPillars.guardrails
      : typeof legacyFlags?.budgetWarningEnabled === 'boolean'
      ? legacyFlags.budgetWarningEnabled
      : true;

  const billsAndDebts =
    typeof rawTopics.billsAndDebts === 'boolean'
      ? rawTopics.billsAndDebts
      : typeof rawPillars.commitments === 'boolean'
      ? rawPillars.commitments
      : typeof legacyFlags?.debtReminderEnabled === 'boolean'
      ? legacyFlags.debtReminderEnabled
      : true;

  const wealthAndGoals =
    typeof rawTopics.wealthAndGoals === 'boolean'
      ? rawTopics.wealthAndGoals
      : typeof rawPillars.wealth === 'boolean'
      ? rawPillars.wealth
      : typeof legacyFlags?.goalEnabled === 'boolean'
      ? legacyFlags.goalEnabled
      : true;

  return {
    slots,
    topics: {
      spendingState,
      budgets,
      billsAndDebts,
      wealthAndGoals,
    },
    budgetWarningPct: clampNumber(parsed.budgetWarningPct, DEFAULT_SMART_RULES.budgetWarningPct, 50, 100),
    lowCashFloorMad: clampNumber(parsed.lowCashFloorMad, DEFAULT_SMART_RULES.lowCashFloorMad, 0, 1_000_000),
    billLeadDays: clampNumber(parsed.billLeadDays, DEFAULT_SMART_RULES.billLeadDays, 1, 14),
    debtFollowUpDays: clampNumber(parsed.debtFollowUpDays, DEFAULT_SMART_RULES.debtFollowUpDays, 1, 90),
    stockMovePct: clampNumber(parsed.stockMovePct, DEFAULT_SMART_RULES.stockMovePct, 1, 50),
    pillars: {
      guardrails: budgets,
      commitments: billsAndDebts,
      wealth: wealthAndGoals,
      briefings: spendingState,
    },
  };
}

function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map((part) => Number(part));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

/**
 * Checks if `currentTime` ("HH:MM") falls within [start, end), supporting overnight ranges (e.g. 22:00 -> 07:00).
 */
export function isWithinQuietHours(
  currentTime: string,
  quietStart?: string | null,
  quietEnd?: string | null
): boolean {
  if (!isValidTimeString(currentTime) || !isValidTimeString(quietStart) || !isValidTimeString(quietEnd)) {
    return false;
  }
  const nowMin = parseTimeToMinutes(currentTime);
  const startMin = parseTimeToMinutes(quietStart);
  const endMin = parseTimeToMinutes(quietEnd);
  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  return nowMin >= startMin || nowMin < endMin;
}

// ── Formatting & Date Utilities ─────────────────────────────────────────────

function formatAmount(value: number, currency = 'MAD'): string {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(Math.abs(rounded));
  const sign = rounded < 0 ? '-' : '';
  return `${sign}${formatted} ${currency}`;
}

function slugify(input: string): string {
  return (
    String(input || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'item'
  );
}

function daysBetweenDates(from: Date, to: Date): number {
  const fromUtc = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const toUtc = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  return Math.round((toUtc - fromUtc) / (24 * 60 * 60 * 1000));
}

function parseDateSafe(input: string | Date | null | undefined): Date | null {
  if (!input) return null;
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : input;
  const parsed = new Date(input);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + deltaDays);
    return d.toISOString().slice(0, 10);
  }
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  return d.toISOString().slice(0, 10);
}

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function getMonthProgress(now: Date): { dayOfMonth: number; daysInMonth: number; elapsedPct: number } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const dayOfMonth = now.getUTCDate();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const elapsedPct = Math.max(1, Math.min(100, Math.round((dayOfMonth / daysInMonth) * 100)));
  return { dayOfMonth, daysInMonth, elapsedPct };
}

function normalizeMonthlySubCost(sub: SnapshotSubscription): number {
  const amt = Math.max(0, Number(sub.amount ?? 0));
  const cycle = String(sub.billingCycle || 'monthly').toLowerCase();
  if (cycle.includes('year') || cycle.includes('annual')) return amt / 12;
  if (cycle.includes('quarter')) return amt / 3;
  if (cycle.includes('week')) return (amt * 52) / 12;
  return amt;
}

// ── Classified Slot Candidate Builders ──────────────────────────────────────

/**
 * MORNING SLOT: Current financial state & what you can spend today.
 * Always produces multiple distinct morning angles so consecutive mornings feel fresh.
 */
export function buildMorningCandidates(
  snapshot: PulseSnapshotInput,
  rulesInput?: Partial<NotificationSmartRules>
): SlotNotificationCandidate[] {
  const rules = normalizeSmartRules(rulesInput);
  const now = snapshot.now ?? new Date();
  const currency = snapshot.currency || 'MAD';
  const candidates: SlotNotificationCandidate[] = [];

  const dailyAllowance = Number(snapshot.dailyAllowance ?? 0);
  const dailyRemaining = Number(snapshot.dailyRemaining ?? dailyAllowance);
  const daysUntilPayday = Math.max(0, Math.round(Number(snapshot.daysUntilPayday ?? 0)));
  const totalLiquid = Number(snapshot.totalLiquidBalance ?? 0);
  const emergencyBuffer = Number(snapshot.emergencyBuffer ?? 0);
  const monthlyIncome = Number(snapshot.monthlyIncome ?? 0);
  const monthlyExpenses = Number(snapshot.monthlyExpenses ?? 0);
  const { elapsedPct, dayOfMonth, daysInMonth } = getMonthProgress(now);
  const daysLeftInMonth = Math.max(1, daysInMonth - dayOfMonth + 1);

  // 1. Safe-to-Spend & Payday Runway
  if (rules.topics.spendingState) {
    if (dailyAllowance > 0 || dailyRemaining > 0) {
      const runwayText =
        daysUntilPayday > 0
          ? `${daysUntilPayday} day${daysUntilPayday === 1 ? '' : 's'} until payday.`
          : 'Stay steady with your budget rhythm.';
      candidates.push({
        slot: 'morning',
        topicKey: 'morning:safe-to-spend',
        topicGroup: 'spendingState',
        pillar: 'briefings',
        priority: dailyRemaining < 0 ? 'action' : 'info',
        categoryLabel: 'Safe-to-Spend',
        title:
          dailyRemaining >= 0
            ? `Morning State: ${formatAmount(dailyRemaining, currency)} Safe Today`
            : `Morning Alert: Daily Allowance Over by ${formatAmount(Math.abs(dailyRemaining), currency)}`,
        body:
          dailyRemaining >= 0
            ? `You can comfortably spend up to ${formatAmount(dailyRemaining, currency)} today (baseline ${formatAmount(dailyAllowance, currency)}/day). ${runwayText}`
            : `Today's allowance is already stretched. Keeping discretionary purchases paused helps restore your ${formatAmount(dailyAllowance, currency)}/day pace.`,
        metricLabel: formatAmount(dailyRemaining, currency),
        actionTab: 'overview',
        actionLabel: 'Open Overview',
        weight: 92,
      });
    }

    // 2. Liquid Cash vs Safety Floor
    if (totalLiquid > 0 || emergencyBuffer > 0) {
      const floor = Math.max(emergencyBuffer, rules.lowCashFloorMad);
      const deployable = totalLiquid - floor;
      const isTight = floor > 0 && totalLiquid < floor;
      candidates.push({
        slot: 'morning',
        topicKey: 'morning:liquid-runway',
        topicGroup: 'spendingState',
        pillar: isTight ? 'guardrails' : 'briefings',
        priority: isTight ? 'urgent' : 'info',
        categoryLabel: 'Cash Position',
        title: isTight
          ? `Cash Cushion Tight: ${formatAmount(totalLiquid, currency)} Liquid`
          : `Liquid Cash Check: ${formatAmount(totalLiquid, currency)} Ready`,
        body: isTight
          ? `Liquid cash is ${formatAmount(floor - totalLiquid, currency)} below your ${formatAmount(floor, currency)} safety floor. Focus on essentials today.`
          : floor > 0
          ? `That gives you ${formatAmount(deployable, currency)} above your ${formatAmount(floor, currency)} safety reserve—healthy breathing room for the day.`
          : `All liquid accounts total ${formatAmount(totalLiquid, currency)} across your wallets this morning.`,
        metricLabel: formatAmount(totalLiquid, currency),
        actionTab: 'accounts',
        actionLabel: 'View Wallets',
        weight: isTight ? 98 : 84,
      });
    }

    // 3. Monthly Burn Pace vs Calendar Progress
    if (monthlyIncome > 0 && monthlyExpenses > 0) {
      const spentPct = Math.round((monthlyExpenses / monthlyIncome) * 100);
      const paceDiff = spentPct - elapsedPct;
      const ahead = paceDiff > 8;
      candidates.push({
        slot: 'morning',
        topicKey: 'morning:cycle-burn-pace',
        topicGroup: 'spendingState',
        pillar: ahead ? 'guardrails' : 'briefings',
        priority: ahead ? 'action' : 'win',
        categoryLabel: 'Spending Pace',
        title: ahead
          ? `Spending Pace Check: ${spentPct}% Used at Day ${dayOfMonth}`
          : `Strong Cycle Pace: ${spentPct}% Used vs ${elapsedPct}% Elapsed`,
        body: ahead
          ? `We're ${elapsedPct}% through the month, and expenses (${formatAmount(monthlyExpenses, currency)}) are running ${paceDiff} pts ahead of schedule. Trimming one small outlay today evens the curve.`
          : `You've spent ${formatAmount(monthlyExpenses, currency)} of ${formatAmount(monthlyIncome, currency)} income with ${daysLeftInMonth} day${daysLeftInMonth === 1 ? '' : 's'} left in the month.`,
        metricLabel: `${spentPct}% used`,
        actionTab: 'overview',
        actionLabel: 'Check Cashflow',
        weight: ahead ? 88 : 80,
      });
    }

    // 4. Net Cashflow Savings Rate
    if (monthlyIncome > 0) {
      const net = monthlyIncome - monthlyExpenses;
      const savingsRate = Math.round((net / monthlyIncome) * 100);
      candidates.push({
        slot: 'morning',
        topicKey: 'morning:savings-rate',
        topicGroup: 'spendingState',
        pillar: 'wealth',
        priority: net >= 0 ? 'win' : 'action',
        categoryLabel: 'Cashflow Margin',
        title:
          net >= 0
            ? `Morning Margin: Keeping ${savingsRate}% of Monthly Income`
            : `Cashflow Watch: Expenses Exceed Income by ${formatAmount(Math.abs(net), currency)}`,
        body:
          net >= 0
            ? `Your current cycle net surplus sits at ${formatAmount(net, currency)} (${formatAmount(monthlyIncome, currency)} in vs ${formatAmount(monthlyExpenses, currency)} out).`
            : `Expenses (${formatAmount(monthlyExpenses, currency)}) are ahead of logged income (${formatAmount(monthlyIncome, currency)}). Review discretionary categories today.`,
        metricLabel: `${savingsRate}%`,
        actionTab: 'overview',
        actionLabel: 'View Cashflow',
        weight: 76,
      });
    }
  }

  // 5. Morning Tightest Budget Headroom (if budgets exist)
  if (rules.topics.budgets && (snapshot.budgets?.length ?? 0) > 0) {
    const ranked = (snapshot.budgets || [])
      .filter((b) => b.amount > 0)
      .map((b) => ({
        ...b,
        pct: Math.round((b.spent / b.amount) * 100),
        remaining: b.amount - b.spent,
      }))
      .sort((a, b) => b.pct - a.pct);

    const tightest = ranked[0];
    if (tightest) {
      const perDayLeft = Math.max(0, Math.round(tightest.remaining / daysLeftInMonth));
      candidates.push({
        slot: 'morning',
        topicKey: `morning:tightest-budget:${slugify(tightest.category)}`,
        entityKey: `budget:${slugify(tightest.category)}`,
        topicGroup: 'budgets',
        pillar: 'guardrails',
        priority: tightest.pct >= rules.budgetWarningPct ? 'action' : 'info',
        categoryLabel: 'Budget Headroom',
        title:
          tightest.remaining <= 0
            ? `${tightest.category} Budget Reached (${tightest.pct}%)`
            : `Budget Watch Today: ${tightest.category} at ${tightest.pct}%`,
        body:
          tightest.remaining <= 0
            ? `You've spent ${formatAmount(tightest.spent, currency)} of your ${formatAmount(tightest.amount, currency)} ${tightest.category} budget. Consider pausing extra ${tightest.category} spend.`
            : `${formatAmount(tightest.remaining, currency)} left in ${tightest.category} for the next ${daysLeftInMonth} days—about ${formatAmount(perDayLeft, currency)}/day.`,
        metricLabel: `${tightest.pct}%`,
        actionTab: 'budgets',
        actionLabel: 'Review Budgets',
        weight: tightest.pct >= rules.budgetWarningPct ? 90 : 75,
      });
    }
  }

  // 6. Upcoming Bill / Payday Lookout
  if (rules.topics.billsAndDebts) {
    const upcomingSubs = (snapshot.subscriptions || [])
      .filter((s) => (s.status || 'Active').toLowerCase() === 'active' && s.amount > 0)
      .map((s) => {
        const dt = parseDateSafe(s.nextBillingDate);
        return { sub: s, daysUntil: dt ? daysBetweenDates(now, dt) : null };
      })
      .filter((x) => x.daysUntil !== null && x.daysUntil >= 0 && x.daysUntil <= Math.max(5, rules.billLeadDays))
      .sort((a, b) => (a.daysUntil ?? 99) - (b.daysUntil ?? 99));

    if (upcomingSubs.length > 0) {
      const next = upcomingSubs[0];
      const when =
        next.daysUntil === 0
          ? 'today'
          : next.daysUntil === 1
          ? 'tomorrow'
          : `in ${next.daysUntil} days`;
      candidates.push({
        slot: 'morning',
        topicKey: `morning:upcoming-bill:${slugify(next.sub.name)}`,
        entityKey: `sub:${slugify(next.sub.name)}`,
        topicGroup: 'billsAndDebts',
        pillar: 'commitments',
        priority: (next.daysUntil ?? 9) <= 1 ? 'action' : 'info',
        categoryLabel: 'Bill Lookout',
        title: `Upcoming Bill ${when === 'today' ? 'Today' : when === 'tomorrow' ? 'Tomorrow' : 'Ahead'}: ${next.sub.name}`,
        body: `${next.sub.name} (${formatAmount(next.sub.amount, next.sub.currency || currency)}) renews ${when}. Keep that amount parked in your main wallet.`,
        metricLabel: formatAmount(next.sub.amount, next.sub.currency || currency),
        actionTab: 'subscriptions',
        actionLabel: 'View Bills',
        weight: (next.daysUntil ?? 9) <= 1 ? 94 : 82,
      });
    }

    const upcomingPayroll = (snapshot.payrolls || [])
      .filter((p) => (p.status || 'Pending').toLowerCase() === 'pending' && p.amount > 0)
      .map((p) => {
        const dt = parseDateSafe(p.scheduledDate);
        return { payroll: p, daysUntil: dt ? daysBetweenDates(now, dt) : null };
      })
      .filter((x) => x.daysUntil !== null && x.daysUntil >= 0 && x.daysUntil <= 10)
      .sort((a, b) => (a.daysUntil ?? 99) - (b.daysUntil ?? 99))[0];

    if (upcomingPayroll) {
      const when =
        upcomingPayroll.daysUntil === 0
          ? 'today'
          : upcomingPayroll.daysUntil === 1
          ? 'tomorrow'
          : `in ${upcomingPayroll.daysUntil} days`;
      candidates.push({
        slot: 'morning',
        topicKey: 'morning:payday-countdown',
        topicGroup: 'billsAndDebts',
        pillar: 'commitments',
        priority: 'win',
        categoryLabel: 'Payday Countdown',
        title: `Payday ${when === 'today' ? 'Arrives Today' : `in ${upcomingPayroll.daysUntil}d`}: ${formatAmount(upcomingPayroll.payroll.amount, currency)}`,
        body: `Your scheduled ${upcomingPayroll.payroll.label || 'payroll'} deposit is expected ${when}. Plan your savings sweep before it lands.`,
        metricLabel: formatAmount(upcomingPayroll.payroll.amount, currency),
        actionTab: 'calendar',
        actionLabel: 'Open Calendar',
        weight: 86,
      });
    }
  }

  // Fallback evergreen morning state if user has minimal data
  if (candidates.length === 0) {
    candidates.push({
      slot: 'morning',
      topicKey: 'morning:fresh-start',
      topicGroup: 'spendingState',
      pillar: 'briefings',
      priority: 'info',
      categoryLabel: 'Morning Check',
      title: 'Good Morning — Set Today’s Spending Intention',
      body: 'Start the day with a quick look at your wallet balances and decide your comfortable spend limit before stepping out.',
      metricLabel: null,
      actionTab: 'overview',
      actionLabel: 'Open TrueSpend',
      weight: 50,
    });
  }

  return candidates;
}

/**
 * MIDDAY SLOT: Midday reality check & rotating real financial facts.
 * Generates distinct candidates for EVERY budget, EVERY subscription, EVERY open debt/receivable,
 * plus aggregate fixed-cost & pace insights so it NEVER repeats the same Rent fact.
 */
export function buildMiddayCandidates(
  snapshot: PulseSnapshotInput,
  rulesInput?: Partial<NotificationSmartRules>
): SlotNotificationCandidate[] {
  const rules = normalizeSmartRules(rulesInput);
  const now = snapshot.now ?? new Date();
  const currency = snapshot.currency || 'MAD';
  const candidates: SlotNotificationCandidate[] = [];

  const todaySpent = Number(snapshot.todayExpenseMad ?? 0);
  const dailyAllowance = Number(snapshot.dailyAllowance ?? 0);
  const monthlyIncome = Number(snapshot.monthlyIncome ?? 0);
  const monthlyExpenses = Number(snapshot.monthlyExpenses ?? 0);

  // 1. Midday Spend Pace Check
  if (rules.topics.spendingState && dailyAllowance > 0) {
    const remainingToday = dailyAllowance - todaySpent;
    candidates.push({
      slot: 'midday',
      topicKey: 'midday:spend-pace',
      topicGroup: 'spendingState',
      pillar: 'briefings',
      priority: remainingToday < 0 ? 'action' : 'info',
      categoryLabel: 'Midday Pace',
      title:
        todaySpent === 0
          ? `Midday Check: Zero Spend Logged So Far`
          : remainingToday >= 0
          ? `Midday Check: ${formatAmount(remainingToday, currency)} Left for Today`
          : `Midday Check: Today’s Spend Is ${formatAmount(Math.abs(remainingToday), currency)} Over Pace`,
      body:
        todaySpent === 0
          ? `Your full ${formatAmount(dailyAllowance, currency)} daily allowance is still intact halfway through the day.`
          : remainingToday >= 0
          ? `You've logged ${formatAmount(todaySpent, currency)} so far today out of your ${formatAmount(dailyAllowance, currency)} daily budget.`
          : `You've logged ${formatAmount(todaySpent, currency)} today against a ${formatAmount(dailyAllowance, currency)} daily target—ease off this afternoon to stay on track.`,
      metricLabel: formatAmount(todaySpent, currency),
      actionTab: 'transactions',
      actionLabel: 'View Today',
      weight: 86,
    });

    // 2. Compounding Daily Savings Fact
    const microSave = Math.max(20, Math.round((dailyAllowance * 0.15) / 10) * 10);
    candidates.push({
      slot: 'midday',
      topicKey: 'midday:micro-savings-math',
      topicGroup: 'spendingState',
      pillar: 'wealth',
      priority: 'info',
      categoryLabel: 'Money Fact',
      title: `Midday Math: Saving ${formatAmount(microSave, currency)}/Day = ${formatAmount(microSave * 365, currency)}/Yr`,
      body: `Trimming just ${formatAmount(microSave, currency)} from your ${formatAmount(dailyAllowance, currency)} daily allowance frees up ${formatAmount(microSave * 30, currency)} every month for your goals.`,
      metricLabel: `${formatAmount(microSave * 30, currency)}/mo`,
      actionTab: 'goals',
      actionLabel: 'Open Goals',
      weight: 70,
    });
  }

  // 3. Rotating Per-Budget Category Spotlights (each category gets its own unique topicKey!)
  if (rules.topics.budgets && (snapshot.budgets?.length ?? 0) > 0) {
    const activeBudgets = (snapshot.budgets || []).filter((b) => b.amount > 0);
    for (const budget of activeBudgets) {
      const pct = Math.round((budget.spent / budget.amount) * 100);
      const remaining = budget.amount - budget.spent;
      const slug = slugify(budget.category);
      candidates.push({
        slot: 'midday',
        topicKey: `midday:budget:${slug}`,
        entityKey: `budget:${slug}`,
        topicGroup: 'budgets',
        pillar: 'guardrails',
        priority: pct >= 100 ? 'urgent' : pct >= rules.budgetWarningPct ? 'action' : 'info',
        categoryLabel: 'Category Fact',
        title:
          remaining <= 0
            ? `Midday Budget Fact: ${budget.category} at ${pct}%`
            : `${budget.category}: ${formatAmount(remaining, currency)} Left This Month`,
        body:
          remaining <= 0
            ? `${budget.category} is ${formatAmount(Math.abs(remaining), currency)} over its ${formatAmount(budget.amount, currency)} cap (${formatAmount(budget.spent, currency)} spent).`
            : `You've used ${formatAmount(budget.spent, currency)} of ${formatAmount(budget.amount, currency)} (${pct}%) in ${budget.category}.`,
        metricLabel: `${pct}%`,
        actionTab: 'budgets',
        actionLabel: 'Open Budgets',
        weight: pct >= rules.budgetWarningPct ? 89 : 78,
      });
    }

    // Aggregate top discretionary driver
    const topSpent = [...activeBudgets].sort((a, b) => b.spent - a.spent)[0];
    if (topSpent && topSpent.spent > 0 && monthlyExpenses > 0) {
      const share = Math.round((topSpent.spent / monthlyExpenses) * 100);
      candidates.push({
        slot: 'midday',
        topicKey: 'midday:top-category-share',
        topicGroup: 'budgets',
        pillar: 'guardrails',
        priority: 'info',
        categoryLabel: 'Spending Driver',
        title: `Top Spend Driver: ${topSpent.category} (${share}% of Month)`,
        body: `${topSpent.category} accounts for ${formatAmount(topSpent.spent, currency)} of your ${formatAmount(monthlyExpenses, currency)} monthly spending so far.`,
        metricLabel: `${share}% share`,
        actionTab: 'budgets',
        actionLabel: 'Inspect Budgets',
        weight: 81,
      });
    }
  }

  // 4. Rotating Subscriptions & Fixed-Cost Facts (NEVER stuck on #1 Rent — every sub is its own rotating card!)
  if (rules.topics.billsAndDebts) {
    const activeSubs = (snapshot.subscriptions || []).filter(
      (s) => (s.status || 'Active').toLowerCase() === 'active' && s.amount > 0
    );

    if (activeSubs.length > 0) {
      const totalMonthlyFixed = activeSubs.reduce((sum, s) => sum + normalizeMonthlySubCost(s), 0);
      const totalAnnualFixed = totalMonthlyFixed * 12;

      // Aggregate Fixed-Cost Fact
      const incomeShare =
        monthlyIncome > 0 ? Math.round((totalMonthlyFixed / monthlyIncome) * 100) : null;
      candidates.push({
        slot: 'midday',
        topicKey: 'midday:fixed-cost-ratio',
        topicGroup: 'billsAndDebts',
        pillar: 'commitments',
        priority: 'info',
        categoryLabel: 'Fixed Costs',
        title: `Fixed Commitments: ${formatAmount(totalMonthlyFixed, currency)}/mo (${activeSubs.length} Active)`,
        body:
          incomeShare !== null
            ? `Your ${activeSubs.length} recurring bills take ${incomeShare}% of monthly income (${formatAmount(totalAnnualFixed, currency)}/year).`
            : `Your ${activeSubs.length} active recurring bills add up to ${formatAmount(totalAnnualFixed, currency)} per year.`,
        metricLabel: `${formatAmount(totalMonthlyFixed, currency)}/mo`,
        actionTab: 'subscriptions',
        actionLabel: 'Review Bills',
        weight: 84,
      });

      // Individual rotating facts for each subscription (capped at 8 distinct entries to keep variety crisp)
      for (const sub of activeSubs.slice(0, 8)) {
        const slug = slugify(sub.name);
        const monthlyCost = normalizeMonthlySubCost(sub);
        const annualCost = monthlyCost * 12;
        const shareOfFixed =
          totalMonthlyFixed > 0 ? Math.round((monthlyCost / totalMonthlyFixed) * 100) : 0;
        const nextDt = parseDateSafe(sub.nextBillingDate);
        const daysUntil = nextDt ? daysBetweenDates(now, nextDt) : null;
        const renewalNote =
          daysUntil !== null && daysUntil >= 0 && daysUntil <= 30
            ? ` Next charge in ${daysUntil} day${daysUntil === 1 ? '' : 's'}.`
            : '';

        candidates.push({
          slot: 'midday',
          topicKey: `midday:sub:${slug}`,
          entityKey: `sub:${slug}`,
          topicGroup: 'billsAndDebts',
          pillar: 'commitments',
          priority: 'info',
          categoryLabel: 'Recurring Fact',
          title: `Recurring Cost Check: ${sub.name}`,
          body: `${sub.name} totals ${formatAmount(annualCost, sub.currency || currency)}/year (${shareOfFixed}% of recurring commitments).${renewalNote}`,
          metricLabel: `${formatAmount(monthlyCost, sub.currency || currency)}/mo`,
          actionTab: 'subscriptions',
          actionLabel: 'Open Bills',
          weight: 74,
        });
      }
    }

    // 5. Rotating Open Debts / Receivables / Medical Reimbursement Follow-ups
    const openDebts = (snapshot.debts || []).filter((d) => {
      const status = String(d.status || 'OPEN').toUpperCase();
      const remaining = Number(d.remainingAmount ?? d.amount ?? 0);
      return status !== 'SETTLED' && status !== 'PAID' && remaining > 0;
    });

    if (openDebts.length > 0) {
      const totalOwedToMe = openDebts
        .filter((d) => d.type === 'OWED_TO_ME')
        .reduce((sum, d) => sum + Number(d.remainingAmount ?? d.amount ?? 0), 0);
      const totalIOwe = openDebts
        .filter((d) => d.type !== 'OWED_TO_ME')
        .reduce((sum, d) => sum + Number(d.remainingAmount ?? d.amount ?? 0), 0);

      if (totalOwedToMe > 0) {
        candidates.push({
          slot: 'midday',
          topicKey: 'midday:receivables-summary',
          topicGroup: 'billsAndDebts',
          pillar: 'commitments',
          priority: 'action',
          categoryLabel: 'Receivables',
          title: `Money Owed to You: ${formatAmount(totalOwedToMe, currency)} Open`,
          body: `You have ${formatAmount(totalOwedToMe, currency)} waiting to be collected across your open receivables and reimbursements.`,
          metricLabel: formatAmount(totalOwedToMe, currency),
          actionTab: 'debts',
          actionLabel: 'Open Debts',
          weight: 85,
        });
      }

      if (totalIOwe > 0) {
        candidates.push({
          slot: 'midday',
          topicKey: 'midday:payables-summary',
          topicGroup: 'billsAndDebts',
          pillar: 'commitments',
          priority: 'info',
          categoryLabel: 'Obligations',
          title: `Open Balances You Owe: ${formatAmount(totalIOwe, currency)}`,
          body: `Tracking ${formatAmount(totalIOwe, currency)} in open payables—a small partial payoff this cycle reduces future drag.`,
          metricLabel: formatAmount(totalIOwe, currency),
          actionTab: 'debts',
          actionLabel: 'Review Debts',
          weight: 79,
        });
      }

      // Per-contact aging follow-up
      for (const debt of openDebts.slice(0, 5)) {
        const created = parseDateSafe(debt.createdAt);
        const ageDays = created ? Math.max(0, daysBetweenDates(created, now)) : 0;
        const remaining = Number(debt.remainingAmount ?? debt.amount ?? 0);
        const slug = slugify(debt.contactName);
        if (debt.type === 'OWED_TO_ME' && ageDays >= rules.debtFollowUpDays) {
          candidates.push({
            slot: 'midday',
            topicKey: `midday:debt:${slug}`,
            entityKey: `debt:${slug}`,
            topicGroup: 'billsAndDebts',
            pillar: 'commitments',
            priority: 'action',
            categoryLabel: 'Follow-Up',
            title: `Follow-Up Nudge: ${debt.contactName} (${formatAmount(remaining, currency)})`,
            body: `${debt.contactName} has had ${formatAmount(remaining, currency)} open for ${ageDays} days. A quick midday ping can close it out.`,
            metricLabel: `${ageDays}d open`,
            actionTab: 'debts',
            actionLabel: 'Open Debts',
            weight: 87,
          });
        }
      }
    }
  }

  // Fallback midday check if user has minimal data
  if (candidates.length === 0) {
    candidates.push({
      slot: 'midday',
      topicKey: 'midday:quick-log-check',
      topicGroup: 'spendingState',
      pillar: 'briefings',
      priority: 'info',
      categoryLabel: 'Midday Check',
      title: 'Midday Reality Check — Log Any Quick Purchases',
      body: 'Taking 15 seconds at lunch to log cash or card coffee/meal outlays keeps your daily allowance accurate.',
      metricLabel: null,
      actionTab: 'transactions',
      actionLabel: 'Log Expense',
      weight: 50,
    });
  }

  return candidates;
}

/**
 * AFTERNOON / EVENING SLOT: Wealth perspective, goals, investments & day wrap-up.
 * Always produces multiple distinct afternoon angles so evenings rotate cleanly.
 */
export function buildAfternoonCandidates(
  snapshot: PulseSnapshotInput,
  rulesInput?: Partial<NotificationSmartRules>
): SlotNotificationCandidate[] {
  const rules = normalizeSmartRules(rulesInput);
  const now = snapshot.now ?? new Date();
  const currency = snapshot.currency || 'MAD';
  const candidates: SlotNotificationCandidate[] = [];

  const todaySpent = Number(snapshot.todayExpenseMad ?? 0);
  const dailyAllowance = Number(snapshot.dailyAllowance ?? 0);
  const monthlyIncome = Number(snapshot.monthlyIncome ?? 0);
  const monthlyExpenses = Number(snapshot.monthlyExpenses ?? 0);
  const totalLiquid = Number(snapshot.totalLiquidBalance ?? 0);
  const daysUntilPayday = Math.max(0, Math.round(Number(snapshot.daysUntilPayday ?? 0)));
  const { dayOfMonth, daysInMonth } = getMonthProgress(now);

  // 1. Day-in-Review / Zero-Spend Win
  if (rules.topics.spendingState) {
    if (todaySpent === 0 && dailyAllowance > 0) {
      candidates.push({
        slot: 'afternoon',
        topicKey: 'afternoon:zero-spend-win',
        topicGroup: 'spendingState',
        pillar: 'briefings',
        priority: 'win',
        categoryLabel: 'Daily Win',
        title: `Afternoon Win: Zero Spend Logged Today`,
        body: `If today stays spend-free, you pocket an extra ${formatAmount(dailyAllowance, currency)} toward your cushion or savings goals.`,
        metricLabel: `+${formatAmount(dailyAllowance, currency)}`,
        actionTab: 'overview',
        actionLabel: 'View Overview',
        weight: 88,
      });
    } else if (dailyAllowance > 0) {
      const diff = dailyAllowance - todaySpent;
      candidates.push({
        slot: 'afternoon',
        topicKey: 'afternoon:day-wrap',
        topicGroup: 'spendingState',
        pillar: 'briefings',
        priority: diff >= 0 ? 'win' : 'action',
        categoryLabel: 'Day Wrap',
        title:
          diff >= 0
            ? `Afternoon Wrap: ${formatAmount(diff, currency)} Under Daily Target`
            : `Afternoon Wrap: ${formatAmount(todaySpent, currency)} Spent Today`,
        body:
          diff >= 0
            ? `Today's logged spending is ${formatAmount(todaySpent, currency)} vs your ${formatAmount(dailyAllowance, currency)} allowance—solid discipline.`
            : `Today's total (${formatAmount(todaySpent, currency)}) ran ${formatAmount(Math.abs(diff), currency)} over your daily target. Tomorrow is a clean reset.`,
        metricLabel: formatAmount(todaySpent, currency),
        actionTab: 'transactions',
        actionLabel: 'Review Today',
        weight: 85,
      });
    }

    // 2. Projected End-of-Month Savings
    if (monthlyIncome > 0 && monthlyExpenses > 0 && dayOfMonth > 1) {
      const avgDailySpend = monthlyExpenses / dayOfMonth;
      const projectedMonthSpend = Math.round(avgDailySpend * daysInMonth);
      const projectedSavings = monthlyIncome - projectedMonthSpend;
      candidates.push({
        slot: 'afternoon',
        topicKey: 'afternoon:month-projection',
        topicGroup: 'spendingState',
        pillar: 'wealth',
        priority: projectedSavings >= 0 ? 'win' : 'action',
        categoryLabel: 'Month Forecast',
        title:
          projectedSavings >= 0
            ? `Month Forecast: On Track to Save ${formatAmount(projectedSavings, currency)}`
            : `Month Forecast: Projected ${formatAmount(Math.abs(projectedSavings), currency)} Deficit`,
        body:
          projectedSavings >= 0
            ? `At your current ${formatAmount(avgDailySpend, currency)}/day pace, you're projected to finish the month with ${formatAmount(projectedSavings, currency)} saved.`
            : `At ${formatAmount(avgDailySpend, currency)}/day, total spend would reach ${formatAmount(projectedMonthSpend, currency)}. Trimming daily averages protects your balance.`,
        metricLabel: formatAmount(projectedSavings, currency),
        actionTab: 'overview',
        actionLabel: 'Check Forecast',
        weight: 84,
      });
    }

    // 3. Payday Runway Perspective
    if (daysUntilPayday > 0 && totalLiquid > 0) {
      const rawPerDay = Math.round(totalLiquid / Math.max(1, daysUntilPayday));
      candidates.push({
        slot: 'afternoon',
        topicKey: 'afternoon:payday-cushion',
        topicGroup: 'spendingState',
        pillar: 'briefings',
        priority: 'info',
        categoryLabel: 'Runway View',
        title: `Payday Runway: ${daysUntilPayday} Day${daysUntilPayday === 1 ? '' : 's'} Left`,
        body: `Your ${formatAmount(totalLiquid, currency)} liquid balance equals ${formatAmount(rawPerDay, currency)}/day across the remaining ${daysUntilPayday} days to payday.`,
        metricLabel: `${daysUntilPayday}d left`,
        actionTab: 'overview',
        actionLabel: 'Open Overview',
        weight: 76,
      });
    }
  }

  // 4. Rotating Savings Goals Progress (each goal gets its own topicKey!)
  if (rules.topics.wealthAndGoals && (snapshot.goals?.length ?? 0) > 0) {
    for (const goal of (snapshot.goals || []).filter((g) => g.targetAmount > 0).slice(0, 6)) {
      const pct = Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100));
      const remaining = Math.max(0, goal.targetAmount - goal.currentAmount);
      const slug = slugify(goal.name);
      const deadlineDt = parseDateSafe(goal.deadline);
      const daysLeft = deadlineDt ? daysBetweenDates(now, deadlineDt) : null;
      const paceHint =
        remaining > 0 && daysLeft !== null && daysLeft > 0
          ? ` About ${formatAmount(Math.ceil(remaining / Math.max(1, daysLeft / 30)), currency)}/mo keeps you on deadline.`
          : '';

      candidates.push({
        slot: 'afternoon',
        topicKey: `afternoon:goal:${slug}`,
        entityKey: `goal:${slug}`,
        topicGroup: 'wealthAndGoals',
        pillar: 'wealth',
        priority: pct >= 75 ? 'win' : 'info',
        categoryLabel: 'Goal Progress',
        title:
          remaining === 0
            ? `Goal Complete: ${goal.name} Hit 100%!`
            : `Goal Spotlight: ${goal.name} at ${pct}%`,
        body:
          remaining === 0
            ? `You reached your ${formatAmount(goal.targetAmount, currency)} target for ${goal.name}. Time to celebrate or set your next milestone.`
            : `${formatAmount(goal.currentAmount, currency)} saved toward ${formatAmount(goal.targetAmount, currency)}—${formatAmount(remaining, currency)} to go.${paceHint}`,
        metricLabel: `${pct}%`,
        actionTab: 'goals',
        actionLabel: 'Open Goals',
        weight: pct >= 75 ? 90 : 81,
      });
    }
  }

  // 5. Rotating Portfolio / Market Perspective
  if (rules.topics.wealthAndGoals && (snapshot.positions?.length ?? 0) > 0) {
    const withMove = (snapshot.positions || [])
      .filter((p) => typeof p.dayChangePct === 'number' && Number.isFinite(p.dayChangePct))
      .sort((a, b) => Math.abs(b.dayChangePct ?? 0) - Math.abs(a.dayChangePct ?? 0));

    for (const pos of withMove.slice(0, 4)) {
      const move = Number(pos.dayChangePct ?? 0);
      const slug = slugify(pos.symbol);
      const dir = move >= 0 ? 'up' : 'down';
      const significant = Math.abs(move) >= rules.stockMovePct;
      candidates.push({
        slot: 'afternoon',
        topicKey: `afternoon:pos:${slug}`,
        entityKey: `pos:${slug}`,
        topicGroup: 'wealthAndGoals',
        pillar: 'wealth',
        priority: significant ? (move >= 0 ? 'win' : 'action') : 'info',
        categoryLabel: 'Portfolio Move',
        title: `${pos.symbol} ${move >= 0 ? '+' : ''}${move.toFixed(1)}% Today`,
        body: `${pos.name || pos.symbol} moved ${dir} ${Math.abs(move).toFixed(1)}% in the latest session. Check your allocation in Investments.`,
        metricLabel: `${move >= 0 ? '+' : ''}${move.toFixed(1)}%`,
        actionTab: 'investments',
        actionLabel: 'View Portfolio',
        weight: significant ? 91 : 75,
      });
    }
  }

  // 6. Best-Behaved Budget Win (Afternoon encouragement)
  if (rules.topics.budgets && (snapshot.budgets?.length ?? 0) > 0) {
    const wellPaced = (snapshot.budgets || [])
      .filter((b) => b.amount > 0 && b.spent >= 0 && b.spent < b.amount * 0.7)
      .sort((a, b) => a.spent / a.amount - b.spent / b.amount)[0];

    if (wellPaced) {
      const pct = Math.round((wellPaced.spent / wellPaced.amount) * 100);
      const left = wellPaced.amount - wellPaced.spent;
      candidates.push({
        slot: 'afternoon',
        topicKey: `afternoon:budget-win:${slugify(wellPaced.category)}`,
        entityKey: `budget:${slugify(wellPaced.category)}`,
        topicGroup: 'budgets',
        pillar: 'guardrails',
        priority: 'win',
        categoryLabel: 'Budget Win',
        title: `Budget Win: ${wellPaced.category} Only at ${pct}%`,
        body: `Great control on ${wellPaced.category}—you still have ${formatAmount(left, currency)} unspent out of ${formatAmount(wellPaced.amount, currency)}.`,
        metricLabel: `${pct}% used`,
        actionTab: 'budgets',
        actionLabel: 'View Budgets',
        weight: 78,
      });
    }
  }

  // Fallback evergreen afternoon reflection
  if (candidates.length === 0) {
    candidates.push({
      slot: 'afternoon',
      topicKey: 'afternoon:evening-reflection',
      topicGroup: 'spendingState',
      pillar: 'briefings',
      priority: 'info',
      categoryLabel: 'Afternoon Wrap',
      title: 'Afternoon Wrap-Up — Keep Your Momentum',
      body: 'A quick 20-second glance at your wallets and goals before evening keeps your financial radar sharp.',
      metricLabel: null,
      actionTab: 'overview',
      actionLabel: 'Open TrueSpend',
      weight: 50,
    });
  }

  return candidates;
}

export function buildSlotCandidates(
  slot: DailySlot,
  snapshot: PulseSnapshotInput,
  rulesInput?: Partial<NotificationSmartRules>
): SlotNotificationCandidate[] {
  if (slot === 'morning') return buildMorningCandidates(snapshot, rulesInput);
  if (slot === 'midday') return buildMiddayCandidates(snapshot, rulesInput);
  return buildAfternoonCandidates(snapshot, rulesInput);
}

// ── Strict Non-Repeating Rotation Selector ──────────────────────────────────

/**
 * Selects a single fresh notification for `slot` while strictly avoiding anything
 * in `recentTopicKeys` (ordered oldest -> newest, or any list of recently sent keys).
 *
 * Anti-repetition guarantees:
 * 1. Exact `topicKey`s present in `recentTopicKeys` are filtered out first.
 * 2. Shared `entityKey`s (e.g. `sub:rent-loyer`) recently mentioned in another topic
 *    are deprioritized when alternatives exist.
 * 3. Deterministic day-seeded rotation picks across the fresh pool so consecutive days
 *    naturally explore different angles instead of locking onto index 0.
 * 4. If all candidates were recently used, chooses the least-recently-used candidate.
 */
export function selectSlotNotification(
  slot: DailySlot,
  snapshot: PulseSnapshotInput,
  rulesInput?: Partial<NotificationSmartRules>,
  recentTopicKeys: ReadonlyArray<string> = [],
  dayOffset = 0
): SlotNotificationCandidate | null {
  const candidates = buildSlotCandidates(slot, snapshot, rulesInput);
  if (candidates.length === 0) return null;

  const recentSet = new Set(recentTopicKeys);

  // Extract entity keys from recent topic keys (e.g. "midday:sub:rent-loyer" -> "sub:rent-loyer")
  const recentEntities = new Set<string>();
  for (const key of recentTopicKeys) {
    const parts = key.split(':');
    if (parts.length >= 3) {
      recentEntities.add(`${parts[1]}:${parts.slice(2).join(':')}`);
    }
  }

  const freshExact = candidates.filter((c) => !recentSet.has(c.topicKey));
  const freshEntity = freshExact.filter((c) => !c.entityKey || !recentEntities.has(c.entityKey));

  const pool = freshEntity.length > 0 ? freshEntity : freshExact;

  const baseDateKey = snapshot.dateKey ?? (snapshot.now ?? new Date()).toISOString().slice(0, 10);
  const effectiveDateKey = dayOffset === 0 ? baseDateKey : addDaysToDateKey(baseDateKey, dayOffset);

  if (pool.length > 0) {
    // Urgent signals (e.g. budget over 100% or cash below safety floor) jump to front if fresh
    const urgentFresh = pool.filter((c) => c.priority === 'urgent');
    const activePool = urgentFresh.length > 0 ? urgentFresh : pool;

    // Sort deterministically by weight desc, then topicKey asc for stability
    const ordered = [...activePool].sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      return a.topicKey.localeCompare(b.topicKey);
    });

    // Rotate deterministically across the top fresh candidates so every day delivers a distinct angle
    const rotationSpan = Math.min(ordered.length, 6);
    const pickIndex = stableHash(`${effectiveDateKey}|${slot}|${dayOffset}`) % rotationSpan;
    return ordered[pickIndex];
  }

  // Entire pool was exhausted within cooldown: pick the least-recently-used item
  const lastIndexMap = new Map<string, number>();
  recentTopicKeys.forEach((key, idx) => lastIndexMap.set(key, idx));

  const lruOrdered = [...candidates].sort((a, b) => {
    const aIdx = lastIndexMap.get(a.topicKey) ?? -1;
    const bIdx = lastIndexMap.get(b.topicKey) ?? -1;
    if (aIdx !== bIdx) return aIdx - bIdx;
    return a.topicKey.localeCompare(b.topicKey);
  });

  return lruOrdered[0] ?? null;
}

// ── Multi-Day Preview & 7-Day Android Non-Repeating Schedule ────────────────

/**
 * Generates a read-only multi-day preview of Morning / Midday / Afternoon notifications
 * so the user can inspect how their 3 classified daily slots rotate with zero repetition.
 */
export function buildMultiDaySlotPreview(
  snapshot: PulseSnapshotInput,
  prefs: Pick<
    PulsePreferences,
    'deliveryTime' | 'eveningWrapEnabled' | 'eveningWrapTime' | 'quietHoursStart' | 'quietHoursEnd' | 'smartRules'
  >,
  recentTopicKeys: ReadonlyArray<string> = [],
  days = 3
): DaySlotPreview[] {
  const rules = normalizeSmartRules(prefs.smartRules, {
    deliveryTime: prefs.deliveryTime,
    eveningWrapEnabled: prefs.eveningWrapEnabled,
    eveningWrapTime: prefs.eveningWrapTime,
  });

  const baseDateKey = snapshot.dateKey ?? (snapshot.now ?? new Date()).toISOString().slice(0, 10);
  const rollingHistory = [...recentTopicKeys];
  const previews: DaySlotPreview[] = [];

  for (let dayOffset = 0; dayOffset < Math.max(1, Math.min(14, days)); dayOffset += 1) {
    const dateKey = addDaysToDateKey(baseDateKey, dayOffset);
    const dayLabel =
      dayOffset === 0 ? 'Today' : dayOffset === 1 ? 'Tomorrow' : `In ${dayOffset} Days`;

    const items: DaySlotPreview['items'] = [];

    for (const slot of DAILY_SLOTS) {
      const cfg = rules.slots[slot];
      const suppressedByQuietHours = isWithinQuietHours(
        cfg.time,
        prefs.quietHoursStart,
        prefs.quietHoursEnd
      );

      if (!cfg.enabled) {
        items.push({
          slot,
          time: cfg.time,
          enabled: false,
          suppressedByQuietHours,
          notification: null,
        });
        continue;
      }

      const chosen = selectSlotNotification(slot, snapshot, rules, rollingHistory, dayOffset);
      if (chosen) {
        rollingHistory.push(chosen.topicKey);
      }

      items.push({
        slot,
        time: cfg.time,
        enabled: true,
        suppressedByQuietHours,
        notification: chosen,
      });
    }

    previews.push({ dayOffset, dateKey, dayLabel, items });
  }

  return previews;
}

/**
 * Builds up to 7 days x 3 classified daily slots (Morning, Midday, Afternoon = up to 21 OS notifications)
 * for native Android Capacitor `LocalNotifications`.
 *
 * Every single notification across the 7-day window feeds its `topicKey` into the rolling
 * exclusion list so consecutive days never repeat the same fact or subscription!
 */
export function buildAndroidNotificationSchedule(
  snapshot: PulseSnapshotInput,
  prefs: Pick<
    PulsePreferences,
    | 'enabled'
    | 'deliveryMode'
    | 'deliveryTime'
    | 'eveningWrapEnabled'
    | 'eveningWrapTime'
    | 'quietHoursStart'
    | 'quietHoursEnd'
    | 'smartRules'
  >,
  recentTopicKeys: ReadonlyArray<string> = []
): ScheduledAndroidNotificationSpec[] {
  if (!prefs.enabled) return [];

  const now = snapshot.now ?? new Date();
  const rules = normalizeSmartRules(prefs.smartRules, {
    deliveryTime: prefs.deliveryTime,
    eveningWrapEnabled: prefs.eveningWrapEnabled,
    eveningWrapTime: prefs.eveningWrapTime,
  });

  const baseDateKey = snapshot.dateKey ?? now.toISOString().slice(0, 10);
  const rollingHistory = [...recentTopicKeys];
  const specs: ScheduledAndroidNotificationSpec[] = [];

  const slotIndexMap: Record<DailySlot, number> = {
    morning: 0,
    midday: 1,
    afternoon: 2,
  };

  for (let dayOffset = 0; dayOffset < 7; dayOffset += 1) {
    const dateKey = addDaysToDateKey(baseDateKey, dayOffset);

    for (const slot of DAILY_SLOTS) {
      const cfg = rules.slots[slot];
      if (!cfg.enabled) continue;
      if (isWithinQuietHours(cfg.time, prefs.quietHoursStart, prefs.quietHoursEnd)) {
        continue;
      }

      const [hour, minute] = cfg.time.split(':').map(Number);
      const target = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + dayOffset,
        Number.isFinite(hour) ? hour : 9,
        Number.isFinite(minute) ? minute : 0,
        0,
        0
      );

      if (target.getTime() <= now.getTime() + 60_000) {
        continue;
      }

      const chosen = selectSlotNotification(slot, snapshot, rules, rollingHistory, dayOffset);
      if (!chosen) continue;

      rollingHistory.push(chosen.topicKey);

      const id = 300000 + dayOffset * 10 + slotIndexMap[slot];
      specs.push({
        id,
        slot,
        topicKey: chosen.topicKey,
        channelId: SLOT_META[slot].channelId,
        title: chosen.title,
        body: chosen.body,
        atIso: target.toISOString(),
        dateKey,
        actionTab: chosen.actionTab,
        pillar: chosen.pillar,
        priority: chosen.priority,
        categoryLabel: chosen.categoryLabel,
        metricLabel: chosen.metricLabel,
      });
    }
  }

  return specs;
}
