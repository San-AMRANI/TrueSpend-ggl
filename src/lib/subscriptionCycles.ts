import { SubscriptionBillingCycle, Subscription, Payroll } from '../types';
import {
  getCurrentFinancialMonth,
  getFinancialPeriods,
  financialPeriodLabel,
  type FinancialPeriod,
} from './financialMonth';

export interface CycleMeta {
  id: SubscriptionBillingCycle;
  label: string;
  shortLabel: string;
  badgeLabel: string;
  months: number;
  days: number;
  isMultiMonth: boolean;
}

export const STANDARD_BILLING_CYCLES: CycleMeta[] = [
  {
    id: 'every_3_months',
    label: 'Every 3 Months (3-Month Term)',
    shortLabel: '3 Months',
    badgeLabel: '3-Mo Pass',
    months: 3,
    days: 90,
    isMultiMonth: true,
  },
  {
    id: 'monthly',
    label: 'Every Month (Monthly)',
    shortLabel: 'Monthly',
    badgeLabel: 'Monthly',
    months: 1,
    days: 30,
    isMultiMonth: false,
  },
  {
    id: 'every_2_months',
    label: 'Every 2 Months (2-Month Term)',
    shortLabel: '2 Months',
    badgeLabel: '2-Mo Pass',
    months: 2,
    days: 60,
    isMultiMonth: true,
  },
  {
    id: 'every_6_months',
    label: 'Every 6 Months (6-Month Term)',
    shortLabel: '6 Months',
    badgeLabel: '6-Mo Pass',
    months: 6,
    days: 180,
    isMultiMonth: true,
  },
  {
    id: 'every_10_months',
    label: 'Every 10 Months (10-Month Term)',
    shortLabel: '10 Months',
    badgeLabel: '10-Mo Pass',
    months: 10,
    days: 300,
    isMultiMonth: true,
  },
  {
    id: 'yearly',
    label: 'Every 12 Months (Yearly)',
    shortLabel: 'Yearly',
    badgeLabel: 'Annual',
    months: 12,
    days: 365,
    isMultiMonth: true,
  },
  {
    id: 'weekly',
    label: 'Every Week (7 Days)',
    shortLabel: 'Weekly',
    badgeLabel: 'Weekly',
    months: 12 / 52,
    days: 7,
    isMultiMonth: false,
  },
  {
    id: 'biweekly',
    label: 'Every 2 Weeks (14 Days)',
    shortLabel: '2 Weeks',
    badgeLabel: 'Bi-Weekly',
    months: 24 / 52,
    days: 14,
    isMultiMonth: false,
  },
];

/**
 * Resolves any billingCycle string (including legacy 'quarterly' or custom 'every_N_months' / 'every_N_days')
 * into structured cycle metadata.
 */
export function getCycleMeta(cycle?: string | null): CycleMeta {
  const raw = (cycle || 'monthly').trim().toLowerCase();

  if (raw === 'quarterly' || raw === 'every_3_months' || raw === '3_months' || raw === '3months') {
    return STANDARD_BILLING_CYCLES[0]; // Every 3 Months
  }

  const found = STANDARD_BILLING_CYCLES.find((c) => c.id === raw);
  if (found) return found;

  // Custom every_N_months pattern
  const customMonthsMatch = raw.match(/^every_(\d+)_months?$/);
  if (customMonthsMatch) {
    const n = Math.max(1, parseInt(customMonthsMatch[1], 10));
    return {
      id: `every_${n}_months` as SubscriptionBillingCycle,
      label: n === 1 ? 'Every Month' : `Every ${n} Months (${n}-Month Term)`,
      shortLabel: n === 1 ? 'Monthly' : `${n} Months`,
      badgeLabel: n === 1 ? 'Monthly' : `${n}-Mo Pass`,
      months: n,
      days: n * 30,
      isMultiMonth: n > 1,
    };
  }

  // Custom every_N_days pattern
  const customDaysMatch = raw.match(/^every_(\d+)_days?$/);
  if (customDaysMatch) {
    const d = Math.max(1, parseInt(customDaysMatch[1], 10));
    return {
      id: `every_${d}_days` as SubscriptionBillingCycle,
      label: `Every ${d} Days`,
      shortLabel: `${d} Days`,
      badgeLabel: `${d}-Day Pass`,
      months: d / 30.4375,
      days: d,
      isMultiMonth: d >= 45,
    };
  }

  return STANDARD_BILLING_CYCLES[1]; // Default monthly
}

/**
 * Normalizes any subscription amount & billing cycle into its monthly equivalent.
 */
export function getNormalizedMonthlyAmount(amountInput: string | number, cycle?: string | null): number {
  const amt = typeof amountInput === 'number' ? amountInput : parseFloat(String(amountInput)) || 0;
  if (amt <= 0) return 0;

  const raw = (cycle || 'monthly').trim().toLowerCase();
  if (raw === 'weekly') return (amt * 52) / 12;
  if (raw === 'biweekly') return (amt * 26) / 12;
  if (raw === 'yearly') return amt / 12;
  if (raw === 'quarterly' || raw === 'every_3_months') return amt / 3;
  if (raw === 'every_2_months') return amt / 2;
  if (raw === 'every_6_months') return amt / 6;
  if (raw === 'every_10_months') return amt / 10;

  const meta = getCycleMeta(raw);
  if (meta.months > 0) {
    return amt / meta.months;
  }
  return amt;
}

/**
 * Normalizes any subscription amount & billing cycle into its daily cost.
 */
export function getNormalizedDailyAmount(amountInput: string | number, cycle?: string | null): number {
  const amt = typeof amountInput === 'number' ? amountInput : parseFloat(String(amountInput)) || 0;
  if (amt <= 0) return 0;
  const meta = getCycleMeta(cycle);
  return amt / Math.max(1, meta.days);
}

/**
 * Adds or subtracts one billing cycle interval from a given reference date.
 */
export function shiftDateByCycle(baseDate: Date, cycle?: string | null, direction: 1 | -1 = 1): Date {
  const result = new Date(baseDate.getTime());
  const raw = (cycle || 'monthly').trim().toLowerCase();

  if (raw === 'weekly') {
    result.setDate(result.getDate() + 7 * direction);
    return result;
  }
  if (raw === 'biweekly') {
    result.setDate(result.getDate() + 14 * direction);
    return result;
  }
  if (raw === 'yearly') {
    result.setFullYear(result.getFullYear() + 1 * direction);
    return result;
  }
  if (raw === 'quarterly' || raw === 'every_3_months') {
    result.setMonth(result.getMonth() + 3 * direction);
    return result;
  }
  if (raw === 'every_2_months') {
    result.setMonth(result.getMonth() + 2 * direction);
    return result;
  }
  if (raw === 'every_6_months') {
    result.setMonth(result.getMonth() + 6 * direction);
    return result;
  }
  if (raw === 'every_10_months') {
    result.setMonth(result.getMonth() + 10 * direction);
    return result;
  }

  const customMonthsMatch = raw.match(/^every_(\d+)_months?$/);
  if (customMonthsMatch) {
    const n = Math.max(1, parseInt(customMonthsMatch[1], 10));
    result.setMonth(result.getMonth() + n * direction);
    return result;
  }

  const customDaysMatch = raw.match(/^every_(\d+)_days?$/);
  if (customDaysMatch) {
    const d = Math.max(1, parseInt(customDaysMatch[1], 10));
    result.setDate(result.getDate() + d * direction);
    return result;
  }

  result.setMonth(result.getMonth() + 1 * direction);
  return result;
}

/**
 * Computes term progress (start date, end/renewal date, elapsed days, total days, percent elapsed, and sinking fund target)
 * for any subscription or multi-month term pass.
 */
export function computeTermProgress(nextBillingDateStr?: string | null, cycle?: string | null) {
  const meta = getCycleMeta(cycle);
  if (!nextBillingDateStr) {
    return {
      hasSchedule: false,
      startDate: null as Date | null,
      endDate: null as Date | null,
      totalDays: meta.days,
      elapsedDays: 0,
      daysRemaining: null as number | null,
      percentElapsed: 0,
      percentRemaining: 100,
    };
  }

  const endDate = new Date(nextBillingDateStr);
  if (isNaN(endDate.getTime())) {
    return {
      hasSchedule: false,
      startDate: null,
      endDate: null,
      totalDays: meta.days,
      elapsedDays: 0,
      daysRemaining: null,
      percentElapsed: 0,
      percentRemaining: 100,
    };
  }

  const startDate = shiftDateByCycle(endDate, cycle, -1);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startMidnight = new Date(startDate.getTime());
  startMidnight.setHours(0, 0, 0, 0);
  const endMidnight = new Date(endDate.getTime());
  endMidnight.setHours(0, 0, 0, 0);

  const totalDays = Math.max(1, Math.round((endMidnight.getTime() - startMidnight.getTime()) / 86400000));
  const daysRemaining = Math.round((endMidnight.getTime() - today.getTime()) / 86400000);
  const elapsedDays = Math.max(0, Math.min(totalDays, totalDays - daysRemaining));
  const percentElapsed = Math.max(0, Math.min(100, Math.round((elapsedDays / totalDays) * 100)));
  const percentRemaining = Math.max(0, 100 - percentElapsed);

  return {
    hasSchedule: true,
    startDate: startMidnight,
    endDate: endMidnight,
    totalDays,
    elapsedDays,
    daysRemaining,
    percentElapsed,
    percentRemaining,
  };
}

/**
 * Determines whether a subscription is a variable/usage-based bill (utilities, fuel, etc.),
 * supporting both the explicit `billingType` field and legacy "(Variable)" names.
 */
export function isVariableSubscription(sub?: { billingType?: string | null; name?: string | null } | null): boolean {
  if (!sub) return false;
  if ((sub.billingType || '').trim().toLowerCase() === 'variable') return true;
  if ((sub.billingType || '').trim().toLowerCase() === 'fixed') return false;
  return /\(variable\)/i.test(sub.name || '');
}

export interface ActivePeriodBounds {
  start: Date;
  end: Date;
  label: string;
  isFinancialPeriod: boolean;
  period: FinancialPeriod | null;
}

/**
 * Parses an ISO date or YYYY-MM-DD string into a local calendar midnight Date without
 * shifting days across timezones (e.g. '2026-12-15T00:00:00.000Z' stays Dec 15).
 */
export function parseCalendarDayLocal(value: string | Date): Date | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 0, 0, 0, 0);
  }
  const str = String(value || '').trim();
  if (!str) return null;
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    const localDate = new Date(y, m, d, 0, 0, 0, 0);
    if (!Number.isNaN(localDate.getTime())) return localDate;
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0, 0);
}

/**
 * Resolves the active financial period from consecutive payrolls, falling back to
 * the current calendar month only when payrolls do not define an active cycle.
 */
export function resolveActivePeriodBounds(
  payrolls: Array<{ id: string; scheduledFor: string | Date; amount: string | number }> = [],
  now = new Date()
): ActivePeriodBounds {
  const currentFm = getCurrentFinancialMonth(payrolls || [], now);
  if (currentFm) {
    return {
      start: new Date(
        currentFm.start.getFullYear(),
        currentFm.start.getMonth(),
        currentFm.start.getDate(),
        0,
        0,
        0,
        0
      ),
      end: new Date(
        currentFm.end.getFullYear(),
        currentFm.end.getMonth(),
        currentFm.end.getDate(),
        23,
        59,
        59,
        999
      ),
      label: financialPeriodLabel(currentFm),
      isFinancialPeriod: true,
      period: currentFm,
    };
  }

  const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  const label = start.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  return {
    start,
    end,
    label,
    isFinancialPeriod: false,
    period: null,
  };
}

export interface ForecastPeriodBucket {
  start: Date;
  end: Date;
  label: string;
  isFinancialPeriod: boolean;
}

/**
 * Builds `count` consecutive forecast buckets aligned to configured financial periods
 * (extending by 1-month intervals from the last configured payroll boundary if fewer
 * than `count` future periods exist), falling back to calendar months otherwise.
 */
export function getFinancialForecastPeriods(
  payrolls: Array<{ id: string; scheduledFor: string | Date; amount: string | number }> = [],
  count = 3,
  now = new Date()
): ForecastPeriodBucket[] {
  const allPeriods = getFinancialPeriods(payrolls || []);
  const currentFm = getCurrentFinancialMonth(payrolls || [], now);
  if (currentFm && allPeriods.length > 0) {
    const startIdx = allPeriods.findIndex(
      (p) => p.year === currentFm.year && p.month === currentFm.month
    );
    const slice = startIdx >= 0 ? allPeriods.slice(startIdx, startIdx + count) : [currentFm];
    const buckets: ForecastPeriodBucket[] = slice.map((p) => ({
      start: new Date(p.start.getFullYear(), p.start.getMonth(), p.start.getDate(), 0, 0, 0, 0),
      end: new Date(p.end.getFullYear(), p.end.getMonth(), p.end.getDate(), 23, 59, 59, 999),
      label: financialPeriodLabel(p),
      isFinancialPeriod: true,
    }));

    while (buckets.length < count) {
      const prev = buckets[buckets.length - 1];
      const nextStart = new Date(prev.end.getFullYear(), prev.end.getMonth(), prev.end.getDate() + 1, 0, 0, 0, 0);
      const nextPayday = new Date(nextStart.getFullYear(), nextStart.getMonth() + 1, nextStart.getDate(), 0, 0, 0, 0);
      const nextEnd = new Date(nextPayday.getTime() - 1);
      const format = (d: Date, includeYear: boolean) =>
        d.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          ...(includeYear ? { year: 'numeric' } : {}),
        });
      buckets.push({
        start: nextStart,
        end: nextEnd,
        label: `${format(nextStart, nextStart.getFullYear() !== nextEnd.getFullYear())} – ${format(nextEnd, true)}`,
        isFinancialPeriod: true,
      });
    }
    return buckets;
  }

  return Array.from({ length: count }, (_, offset) => {
    const start = new Date(now.getFullYear(), now.getMonth() + offset, 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0, 23, 59, 59, 999);
    const label = start.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    return { start, end, label, isFinancialPeriod: false };
  });
}

export interface PeriodSubscriptionOccurrenceResult {
  occurrencesInPeriod: number;
  periodCommitmentAmount: number;
  isOverdue: boolean;
  isFuturePeriod: boolean;
  nextBillingDay: Date | null;
}

/**
 * Computes how many times a subscription falls due within `[periodStart, periodEnd]`.
 * - Subscriptions whose `nextBillingDate` is strictly after `periodEnd` are excluded (`0` due now, `isFuturePeriod: true`).
 * - When `options.includeOverdue` is true (active current period), unpaid overdue active subscriptions
 *   (`nextBillingDate < periodStart`) count 1 overdue obligation plus any scheduled cycles falling inside `[periodStart, periodEnd]`.
 * - When `options.includeOverdue` is false/omitted (e.g., future forecast periods), earlier `nextBillingDate` values advance cleanly along their billing cycle without being flagged as overdue.
 * - `planned` subscriptions only count in the period containing their `nextBillingDate` (and never repeat).
 */
export function countSubscriptionOccurrencesInPeriod(
  sub: Pick<Subscription, 'amount' | 'billingCycle' | 'nextBillingDate' | 'status'>,
  periodStart: Date,
  periodEnd: Date,
  options?: { includePlanned?: boolean; includeOverdue?: boolean }
): PeriodSubscriptionOccurrenceResult {
  const statusOk =
    sub.status === 'active' || (Boolean(options?.includePlanned) && sub.status === 'planned');
  const amt = parseFloat(String(sub.amount || '0')) || 0;
  if (!statusOk || amt <= 0) {
    return {
      occurrencesInPeriod: 0,
      periodCommitmentAmount: 0,
      isOverdue: false,
      isFuturePeriod: false,
      nextBillingDay: null,
    };
  }

  const meta = getCycleMeta(sub.billingCycle);
  if (!sub.nextBillingDate) {
    if (meta.isMultiMonth || sub.status === 'planned') {
      return {
        occurrencesInPeriod: 0,
        periodCommitmentAmount: 0,
        isOverdue: false,
        isFuturePeriod: false,
        nextBillingDay: null,
      };
    }
    return {
      occurrencesInPeriod: 1,
      periodCommitmentAmount: Math.round(amt * 100) / 100,
      isOverdue: false,
      isFuturePeriod: false,
      nextBillingDay: null,
    };
  }

  const nextDay = parseCalendarDayLocal(sub.nextBillingDate);
  if (!nextDay) {
    return {
      occurrencesInPeriod: 0,
      periodCommitmentAmount: 0,
      isOverdue: false,
      isFuturePeriod: false,
      nextBillingDay: null,
    };
  }

  const pStart = new Date(
    periodStart.getFullYear(),
    periodStart.getMonth(),
    periodStart.getDate(),
    0,
    0,
    0,
    0
  );
  const pEnd = new Date(
    periodEnd.getFullYear(),
    periodEnd.getMonth(),
    periodEnd.getDate(),
    23,
    59,
    59,
    999
  );

  if (nextDay.getTime() > pEnd.getTime()) {
    return {
      occurrencesInPeriod: 0,
      periodCommitmentAmount: 0,
      isOverdue: false,
      isFuturePeriod: true,
      nextBillingDay: nextDay,
    };
  }

  if (sub.status === 'planned' && nextDay.getTime() < pStart.getTime()) {
    return {
      occurrencesInPeriod: 0,
      periodCommitmentAmount: 0,
      isOverdue: false,
      isFuturePeriod: false,
      nextBillingDay: nextDay,
    };
  }

  let count = 0;
  let isOverdue = false;
  let cursor = new Date(nextDay.getTime());
  let safety = 0;

  if (cursor.getTime() < pStart.getTime()) {
    if (options?.includeOverdue && sub.status === 'active') {
      isOverdue = true;
      // Count 1 overdue cycle and advance cursor up to periodStart before counting in-period cycles
      count += 1;
    }
    while (cursor.getTime() < pStart.getTime() && safety < 64) {
      cursor = shiftDateByCycle(cursor, sub.billingCycle, 1);
      safety += 1;
    }
  }

  while (cursor.getTime() >= pStart.getTime() && cursor.getTime() <= pEnd.getTime() && safety < 64) {
    count += 1;
    if (sub.status === 'planned') break;
    cursor = shiftDateByCycle(cursor, sub.billingCycle, 1);
    safety += 1;
  }

  return {
    occurrencesInPeriod: count,
    periodCommitmentAmount: Math.round(amt * count * 100) / 100,
    isOverdue,
    isFuturePeriod: false,
    nextBillingDay: nextDay,
  };
}

export interface WalletPeriodSubscriptionItem {
  sub: Subscription;
  occurrencesInPeriod: number;
  periodCommitmentAmount: number;
  isOverdue: boolean;
  nextBillingDay: Date | null;
}

export interface WalletSubscriptionsForPeriodResult {
  periodBounds: ActivePeriodBounds;
  dueItems: WalletPeriodSubscriptionItem[];
  futureItems: Array<{ sub: Subscription; nextBillingDay: Date | null }>;
  committedBills: number;
}

/**
 * Filters a wallet's assigned active subscriptions to those actually due during the
 * active financial period, separating next-period renewals so Safe-to-Spend respects
 * financial periods rather than assuming every subscription hits the current month.
 */
export function getWalletSubscriptionsForPeriod(params: {
  subscriptions: Subscription[];
  walletId: string;
  isMain?: boolean;
  payrolls?: Array<{ id: string; scheduledFor: string | Date; amount: string | number }>;
  now?: Date;
}): WalletSubscriptionsForPeriodResult {
  const { subscriptions = [], walletId, isMain = false, payrolls = [], now = new Date() } = params;
  const periodBounds = resolveActivePeriodBounds(payrolls, now);

  const assignedActive = (subscriptions || []).filter(
    (s) => s.status === 'active' && (s.walletId === walletId || (!s.walletId && Boolean(isMain)))
  );

  const dueItems: WalletPeriodSubscriptionItem[] = [];
  const futureItems: Array<{ sub: Subscription; nextBillingDay: Date | null }> = [];

  for (const sub of assignedActive) {
    const res = countSubscriptionOccurrencesInPeriod(sub, periodBounds.start, periodBounds.end, {
      includeOverdue: true,
    });
    if (res.occurrencesInPeriod > 0) {
      dueItems.push({
        sub,
        occurrencesInPeriod: res.occurrencesInPeriod,
        periodCommitmentAmount: res.periodCommitmentAmount,
        isOverdue: res.isOverdue,
        nextBillingDay: res.nextBillingDay,
      });
    } else if (res.isFuturePeriod) {
      futureItems.push({
        sub,
        nextBillingDay: res.nextBillingDay,
      });
    }
  }

  const committedBills =
    Math.round(dueItems.reduce((sum, item) => sum + item.periodCommitmentAmount, 0) * 100) / 100;

  return {
    periodBounds,
    dueItems,
    futureItems,
    committedBills,
  };
}

/**
 * Projects a subscription's billing dates (`YYYY-MM-DD`) onto a target UTC calendar month
 * `(year, monthZeroIndexed)` when no backend `commitment_occurrence` already covers it.
 * Never projects backward before `nextBillingDate` and supports day-based cycles too.
 */
export function getSubscriptionProjectionDatesForMonth(
  sub: Pick<Subscription, 'id' | 'billingCycle' | 'nextBillingDate' | 'status'>,
  year: number,
  monthZeroIndexed: number,
  existingSubDates: Set<string>,
  existingSubMonthKeys: Set<string>
): string[] {
  if (sub.status !== 'active' && sub.status !== 'planned') return [];

  const viewMonthKey = `${year}-${String(monthZeroIndexed + 1).padStart(2, '0')}`;
  const daysInViewMonth = new Date(Date.UTC(year, monthZeroIndexed + 1, 0)).getUTCDate();
  const rawCycle = (sub.billingCycle || 'monthly').trim().toLowerCase();

  let billDay = 1;
  let anchorYear = year;
  let anchorMonth = monthZeroIndexed;
  let hasNextDate = false;
  let anchorDateUtc: Date | null = null;

  if (sub.nextBillingDate) {
    const localCal = parseCalendarDayLocal(sub.nextBillingDate);
    if (localCal) {
      hasNextDate = true;
      billDay = localCal.getDate();
      anchorYear = localCal.getFullYear();
      anchorMonth = localCal.getMonth();
      anchorDateUtc = new Date(Date.UTC(anchorYear, anchorMonth, billDay));
    }
  }

  const customDaysMatch = rawCycle.match(/^every_(\d+)_days?$/);
  const stepDays =
    rawCycle === 'weekly'
      ? 7
      : rawCycle === 'biweekly'
      ? 14
      : customDaysMatch
      ? Math.max(1, parseInt(customDaysMatch[1], 10))
      : 0;

  if (stepDays > 0) {
    const monthStartUtc = new Date(Date.UTC(year, monthZeroIndexed, 1));
    const monthEndUtc = new Date(Date.UTC(year, monthZeroIndexed, daysInViewMonth));
    let cursor = anchorDateUtc
      ? new Date(anchorDateUtc.getTime())
      : new Date(Date.UTC(year, monthZeroIndexed, 1));

    if (cursor > monthEndUtc) return [];

    let safety = 0;
    while (cursor < monthStartUtc && safety < 400) {
      cursor.setUTCDate(cursor.getUTCDate() + stepDays);
      safety += 1;
    }

    const dates: string[] = [];
    while (cursor <= monthEndUtc && safety < 460) {
      const key = cursor.toISOString().slice(0, 10);
      if (!existingSubDates.has(`${sub.id}:${key}`)) {
        dates.push(key);
      }
      if (sub.status === 'planned') break;
      cursor.setUTCDate(cursor.getUTCDate() + stepDays);
      safety += 1;
    }
    return dates;
  }

  if (existingSubMonthKeys.has(`${sub.id}:${viewMonthKey}`)) {
    return [];
  }

  let intervalMonths = 1;
  if (rawCycle === 'yearly') intervalMonths = 12;
  else if (rawCycle === 'every_6_months') intervalMonths = 6;
  else if (rawCycle === 'every_10_months') intervalMonths = 10;
  else if (rawCycle === 'quarterly' || rawCycle === 'every_3_months') intervalMonths = 3;
  else if (rawCycle === 'every_2_months') intervalMonths = 2;
  else {
    const mMatch = rawCycle.match(/^every_(\d+)_months?$/);
    if (mMatch) intervalMonths = Math.max(1, parseInt(mMatch[1], 10));
  }

  if (hasNextDate) {
    const monthDiff = (year - anchorYear) * 12 + (monthZeroIndexed - anchorMonth);
    if (monthDiff < 0) return [];
    if (sub.status === 'planned' && monthDiff !== 0) return [];
    if (intervalMonths > 1 && monthDiff % intervalMonths !== 0) return [];
  }

  const effectiveDay = Math.min(Math.max(1, billDay), daysInViewMonth);
  const subDate = new Date(Date.UTC(year, monthZeroIndexed, effectiveDay)).toISOString().slice(0, 10);
  if (existingSubDates.has(`${sub.id}:${subDate}`)) return [];
  return [subDate];
}


