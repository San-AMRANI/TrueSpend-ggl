/**
 * Financial periods are defined by consecutive calendar payrolls (matching f3f779db):
 * - A period starts at start-of-day on one payroll date (`scheduledFor`) and ends at
 *   23:59:59.999 on the day strictly BEFORE the next payroll date.
 * - This keeps every payday transaction (including date-picker T12:00:00Z entries)
 *   cleanly inside the new salary cycle and ensures pre-deposit closeout sweeps
 *   (dated the evening before payday) stay cleanly inside the closing cycle.
 * - If a past/active payroll exists with no future payroll configured yet, an
 *   open projected period (`isProjectedEnd: true`) is synthesized so live KPIs,
 *   daily allowance, and forecasts remain healthy until the user schedules the
 *   next payday (e.g. via Spex or the Calendar).
 */

export interface PayrollLike {
  id: string;
  scheduledFor: string | Date;
  amount: string | number;
  status?: string | null;
  confirmedAt?: string | Date | null;
}

export interface FinancialMonthRef {
  /** The calendar year of the payroll which closes this period. */
  year: number;
  /** The 1-based calendar month of the payroll which closes this period. */
  month: number;
}

export interface FinancialMonthBounds {
  start: Date;
  end: Date;
}

export interface FinancialPeriod extends FinancialMonthRef, FinancialMonthBounds {
  startPayroll: PayrollLike;
  endPayroll: PayrollLike;
  /** True when no future payroll is configured yet and `endPayroll` is projected. */
  isProjectedEnd?: boolean;
}

const asDate = (value: string | Date) => new Date(value);

const startOfDay = (value: string | Date) => {
  const date = asDate(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
};

const endOfPreviousDay = (value: string | Date) => {
  const date = startOfDay(value);
  date.setMilliseconds(-1);
  return date;
};

/**
 * Returns the canonical calendar-day start boundary for a payroll (`startOfDay(scheduledFor)`).
 * Using clean day boundaries (instead of midday `confirmedAt`) ensures manual date-picker
 * expenses logged on payday (T12:00:00Z) stay in the new salary cycle rather than leaking
 * backwards into the closing period.
 */
export function effectivePayrollBoundary(payroll: PayrollLike): Date {
  return startOfDay(payroll.scheduledFor);
}

const projectNextPayrollDate = (
  anchorDate: Date | string,
  preferredPaydayDay?: number | null
): Date => {
  const parsed = asDate(anchorDate);
  const baseYear = parsed.getUTCFullYear();
  const baseMonth = parsed.getUTCMonth();
  const desiredDay =
    preferredPaydayDay && Number.isInteger(preferredPaydayDay) && preferredPaydayDay >= 1 && preferredPaydayDay <= 31
      ? preferredPaydayDay
      : parsed.getUTCDate();

  const targetMonthIndex = baseMonth + 1;
  const targetYear = baseYear + Math.floor(targetMonthIndex / 12);
  const targetMonthZero = targetMonthIndex % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthZero + 1, 0)).getUTCDate();
  const clampedDay = Math.min(desiredDay, daysInTargetMonth);
  return new Date(Date.UTC(targetYear, targetMonthZero, clampedDay, 12, 0, 0, 0));
};

const sameRef = (left: FinancialMonthRef, right: FinancialMonthRef) =>
  left.year === right.year && left.month === right.month;

export function getFinancialPeriods(
  payrolls: PayrollLike[],
  options?: { includeProjectedCurrent?: boolean; preferredPaydayDay?: number | null; now?: Date }
): FinancialPeriod[] {
  const sorted = payrolls
    .filter((payroll) => !Number.isNaN(asDate(payroll.scheduledFor).getTime()))
    .slice()
    .sort((left, right) => effectivePayrollBoundary(left).getTime() - effectivePayrollBoundary(right).getTime());

  const periods: FinancialPeriod[] = [];
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const startPayroll = sorted[index];
    const endPayroll = sorted[index + 1];
    const startBoundary = effectivePayrollBoundary(startPayroll);
    const endBoundary = effectivePayrollBoundary(endPayroll);
    if (endBoundary.getTime() <= startBoundary.getTime()) continue;
    const endPayrollDate = asDate(endPayroll.scheduledFor);
    periods.push({
      startPayroll,
      endPayroll,
      start: startBoundary,
      end: endOfPreviousDay(endPayroll.scheduledFor),
      year: endPayrollDate.getFullYear(),
      month: endPayrollDate.getMonth() + 1,
      isProjectedEnd: false,
    });
  }

  if (options?.includeProjectedCurrent && sorted.length > 0) {
    const now = options.now ?? new Date();
    const lastPayroll = sorted[sorted.length - 1];
    const lastBoundary = effectivePayrollBoundary(lastPayroll);
    if (now.getTime() >= lastBoundary.getTime()) {
      let projectedEndDate = projectNextPayrollDate(lastPayroll.scheduledFor, options.preferredPaydayDay);
      // If the last payroll is older than 1 month, advance month-by-month until projected end is after `now`
      let guard = 0;
      while (startOfDay(projectedEndDate).getTime() <= now.getTime() && guard < 24) {
        projectedEndDate = projectNextPayrollDate(projectedEndDate, options.preferredPaydayDay);
        guard += 1;
      }
      const projectedEndPayroll: PayrollLike = {
        id: 'projected-next-payroll',
        scheduledFor: projectedEndDate.toISOString(),
        amount: lastPayroll.amount,
        status: 'expected',
      };
      const projectedBoundary = startOfDay(projectedEndDate);
      if (projectedBoundary.getTime() > lastBoundary.getTime()) {
        periods.push({
          startPayroll: lastPayroll,
          endPayroll: projectedEndPayroll,
          start: lastBoundary,
          end: endOfPreviousDay(projectedEndDate),
          year: projectedEndDate.getFullYear(),
          month: projectedEndDate.getMonth() + 1,
          isProjectedEnd: true,
        });
      }
    }
  }

  return periods;
}

export function getFinancialMonthBounds(
  payrolls: PayrollLike[],
  year: number,
  month: number,
  preferredPaydayDay?: number | null
): FinancialMonthBounds | null {
  const period = getFinancialPeriods(payrolls, {
    includeProjectedCurrent: true,
    preferredPaydayDay,
  }).find((item) => item.year === year && item.month === month);
  return period ? { start: period.start, end: period.end } : null;
}

export function getFinancialMonthRef(
  date: Date,
  payrolls: PayrollLike[],
  preferredPaydayDay?: number | null
): FinancialMonthRef | null {
  const period = getFinancialPeriods(payrolls, {
    includeProjectedCurrent: true,
    preferredPaydayDay,
    now: date,
  }).find((item) => date.getTime() >= item.start.getTime() && date.getTime() <= item.end.getTime());
  return period ? { year: period.year, month: period.month } : null;
}

export function getCurrentFinancialMonth(
  payrolls: PayrollLike[],
  now = new Date(),
  preferredPaydayDay?: number | null
): FinancialPeriod | null {
  const periods = getFinancialPeriods(payrolls, {
    includeProjectedCurrent: true,
    preferredPaydayDay,
    now,
  });
  const exactMatch = periods.find(
    (item) => now.getTime() >= item.start.getTime() && now.getTime() <= item.end.getTime()
  );
  if (exactMatch) return exactMatch;

  // Fallback for calendar-day lookup if exact timestamp fell just before an unconfirmed boundary
  const day = startOfDay(now);
  return periods.find((item) => day.getTime() >= item.start.getTime() && day.getTime() <= item.end.getTime()) || null;
}

export function getPreviousFinancialMonth(payrolls: PayrollLike[], current: FinancialMonthRef): FinancialPeriod | null {
  const periods = getFinancialPeriods(payrolls, { includeProjectedCurrent: true });
  const index = periods.findIndex((item) => sameRef(item, current));
  return index > 0 ? periods[index - 1] : null;
}

/**
 * Returns true if the user has explicitly scheduled at least one future payroll
 * strictly after `now` (ignoring projected placeholders).
 */
export function hasExplicitFuturePayroll(payrolls: PayrollLike[], now = new Date()): boolean {
  const today = startOfDay(now).getTime();
  return payrolls.some((payroll) => {
    const dt = asDate(payroll.scheduledFor);
    if (Number.isNaN(dt.getTime())) return false;
    return startOfDay(dt).getTime() > today;
  });
}

export function getNextPayroll(
  payrolls: PayrollLike[],
  now = new Date(),
  preferredPaydayDay?: number | null
): PayrollLike | null {
  const today = startOfDay(now).getTime();
  const explicitNext = payrolls
    .filter((payroll) => {
      const dt = asDate(payroll.scheduledFor);
      return !Number.isNaN(dt.getTime()) && startOfDay(dt).getTime() > today;
    })
    .sort((left, right) => asDate(left.scheduledFor).getTime() - asDate(right.scheduledFor).getTime())[0];

  if (explicitNext) return explicitNext;

  // Synthesize projected next payroll when user has an active/past payroll but hasn't planned next month yet
  const current = getCurrentFinancialMonth(payrolls, now, preferredPaydayDay);
  if (current?.isProjectedEnd) {
    return current.endPayroll;
  }
  return null;
}

export function isInFinancialMonth(
  date: Date,
  payrolls: PayrollLike[],
  year: number,
  month: number,
  preferredPaydayDay?: number | null
): boolean {
  const bounds = getFinancialMonthBounds(payrolls, year, month, preferredPaydayDay);
  if (!bounds) {
    return (
      (date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month) ||
      (date.getFullYear() === year && date.getMonth() + 1 === month)
    );
  }
  return date.getTime() >= bounds.start.getTime() && date.getTime() <= bounds.end.getTime();
}

export function financialMonthLabel(year: number, month: number): string {
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function financialPeriodLabel(period: FinancialPeriod): string {
  const format = (date: Date, includeYear: boolean) => date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
  return `${format(period.start, period.start.getFullYear() !== period.end.getFullYear())} – ${format(period.end, true)}`;
}

/** All complete configured financial periods, newest first. */
export function getFinancialMonthsFromTransactions(_transactions: { createdAt: string }[], payrolls: PayrollLike[]): FinancialPeriod[] {
  return getFinancialPeriods(payrolls).slice().reverse();
}

/**
 * Exact timestamp membership check for any FinancialPeriod or FinancialMonthBounds.
 * Always use this instead of inclusive YYYY-MM-DD string comparisons so payday
 * boundary transactions are never counted in two adjacent periods.
 */
export function isInPeriodBounds(
  value: Date | string | number,
  bounds: FinancialMonthBounds
): boolean {
  const ms = typeof value === 'number' ? value : asDate(value).getTime();
  if (Number.isNaN(ms)) return false;
  return ms >= bounds.start.getTime() && ms <= bounds.end.getTime();
}

export interface PayrollBoundaryIssue {
  code: 'same_day_collision' | 'duplicate_month' | 'boundary_inversion';
  payrollId: string;
  conflictingPayrollId: string;
  message: string;
}

const utcDayKey = (value: Date | string): string => {
  const d = asDate(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

const utcMonthKey = (value: Date | string): string => {
  const d = asDate(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/**
 * Validates that a candidate payroll date/timestamp will not collide on the same
 * calendar day or calendar month with any existing payroll or invert boundary ordering.
 */
export function checkPayrollDateBoundaryConflict(
  candidateDate: Date | string,
  payrolls: PayrollLike[],
  excludePayrollId?: string
): PayrollBoundaryIssue | null {
  const candidate = asDate(candidateDate);
  if (Number.isNaN(candidate.getTime())) return null;

  const candidateDay = utcDayKey(candidate);
  const candidateMonth = utcMonthKey(candidate);
  const candidateMs = candidate.getTime();

  for (const other of payrolls) {
    if (excludePayrollId && other.id === excludePayrollId) continue;
    const otherBoundary = effectivePayrollBoundary(other);
    if (Number.isNaN(otherBoundary.getTime())) continue;

    const otherDay = utcDayKey(otherBoundary);
    const otherMonth = utcMonthKey(other.scheduledFor);

    if (otherDay === candidateDay) {
      return {
        code: 'same_day_collision',
        payrollId: excludePayrollId || 'candidate',
        conflictingPayrollId: other.id,
        message: `Another payroll already lands on ${otherDay}. Choose a different date so financial periods stay cleanly separated.`,
      };
    }

    if (otherMonth === candidateMonth) {
      return {
        code: 'duplicate_month',
        payrollId: excludePayrollId || 'candidate',
        conflictingPayrollId: other.id,
        message: `Calendar month ${candidateMonth} already has a payroll on ${otherDay}. Edit or confirm that payroll instead of creating a second boundary.`,
      };
    }

    // Prevent confirming a payroll too close (within 1 hour) of an existing boundary timestamp
    if (Math.abs(candidateMs - otherBoundary.getTime()) < 60 * 60 * 1000) {
      return {
        code: 'boundary_inversion',
        payrollId: excludePayrollId || 'candidate',
        conflictingPayrollId: other.id,
        message: `This salary timestamp is too close to the payroll on ${otherDay}. Pick a date strictly separated from adjacent paydays.`,
      };
    }
  }

  return null;
}

/**
 * Scans all payrolls for duplicate-month, same-day, or timestamp-inverted boundaries.
 */
export function validatePayrollBoundaries(payrolls: PayrollLike[]): PayrollBoundaryIssue[] {
  const issues: PayrollBoundaryIssue[] = [];
  const valid = payrolls.filter((p) => !Number.isNaN(effectivePayrollBoundary(p).getTime()));

  for (let i = 0; i < valid.length; i += 1) {
    for (let j = i + 1; j < valid.length; j += 1) {
      const a = valid[i];
      const b = valid[j];
      const aBoundary = effectivePayrollBoundary(a);
      const bBoundary = effectivePayrollBoundary(b);
      const aDay = utcDayKey(aBoundary);
      const bDay = utcDayKey(bBoundary);
      const aMonth = utcMonthKey(a.scheduledFor);
      const bMonth = utcMonthKey(b.scheduledFor);

      if (aDay === bDay) {
        issues.push({
          code: 'same_day_collision',
          payrollId: a.id,
          conflictingPayrollId: b.id,
          message: `Two payrolls share the same boundary date (${aDay}), which can collapse a financial period.`,
        });
      } else if (aMonth === bMonth) {
        issues.push({
          code: 'duplicate_month',
          payrollId: a.id,
          conflictingPayrollId: b.id,
          message: `Multiple payrolls exist in ${aMonth} (${aDay} and ${bDay}).`,
        });
      }
    }
  }

  return issues;
}
