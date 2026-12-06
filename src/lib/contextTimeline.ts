import { format, differenceInCalendarDays } from 'date-fns';
import { FinancialContextStatus } from '../types';

export function toDateKeyStr(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  if (typeof d === 'string') {
    const trimmed = d.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return null;
    return format(parsed, 'yyyy-MM-dd');
  }
  if (d instanceof Date) {
    if (Number.isNaN(d.getTime())) return null;
    return format(d, 'yyyy-MM-dd');
  }
  return null;
}

export function computeRealTimeContextStatus(
  startDate: string | Date | null | undefined,
  endDate: string | Date | null | undefined,
  fallbackStatus: FinancialContextStatus = 'Planned',
  now: Date = new Date()
): { status: FinancialContextStatus; isDateDriven: boolean; reason: string } {
  const startStr = toDateKeyStr(startDate);
  const endStr = toDateKeyStr(endDate);

  if (!startStr && !endStr) {
    return {
      status: fallbackStatus || 'Planned',
      isDateDriven: false,
      reason: 'Manual status (no dates set)',
    };
  }

  const todayStr = format(now, 'yyyy-MM-dd');

  if (startStr && endStr) {
    if (todayStr < startStr) {
      return {
        status: 'Planned',
        isDateDriven: true,
        reason: `Starts in the future (${startStr})`,
      };
    }
    if (todayStr >= startStr && todayStr <= endStr) {
      return {
        status: 'Active',
        isDateDriven: true,
        reason:
          startStr === endStr
            ? `Active today (${startStr})`
            : `Today (${todayStr}) is within ${startStr} → ${endStr}`,
      };
    }
    return {
      status: 'Completed',
      isDateDriven: true,
      reason: `Ended on ${endStr}`,
    };
  }

  if (startStr) {
    if (todayStr < startStr) {
      return {
        status: 'Planned',
        isDateDriven: true,
        reason: `Scheduled for ${startStr}`,
      };
    }
    if (todayStr === startStr) {
      return {
        status: 'Active',
        isDateDriven: true,
        reason: `Active today (${startStr})`,
      };
    }
    return {
      status: 'Completed',
      isDateDriven: true,
      reason: `Completed after ${startStr}`,
    };
  }

  if (endStr) {
    if (todayStr <= endStr) {
      return {
        status: 'Active',
        isDateDriven: true,
        reason: `Active until ${endStr}`,
      };
    }
    return {
      status: 'Completed',
      isDateDriven: true,
      reason: `Ended on ${endStr}`,
    };
  }

  return { status: fallbackStatus, isDateDriven: false, reason: 'Manual status' };
}

export function getContextTimelineMeta(
  startDate: string | Date | null | undefined,
  endDate: string | Date | null | undefined,
  now: Date = new Date()
) {
  const startStr = toDateKeyStr(startDate);
  const endStr = toDateKeyStr(endDate) || startStr;
  const todayStr = format(now, 'yyyy-MM-dd');

  if (!startStr && !endStr) {
    return {
      durationDays: 1,
      elapsedDays: 1,
      progressPct: 0,
      badgeText: 'Open-ended timeline',
      isTodayActive: false,
    };
  }

  const startObj = new Date(`${startStr || endStr}T12:00:00`);
  const endObj = new Date(`${endStr || startStr}T12:00:00`);
  const todayObj = new Date(`${todayStr}T12:00:00`);
  const durationDays = Math.max(1, differenceInCalendarDays(endObj, startObj) + 1);

  if (todayStr < (startStr || '')) {
    const daysUntil = Math.max(1, differenceInCalendarDays(startObj, todayObj));
    return {
      durationDays,
      elapsedDays: 0,
      progressPct: 0,
      badgeText:
        daysUntil === 1
          ? `Starts tomorrow • ${durationDays}d duration`
          : `Starts in ${daysUntil} days • ${durationDays}d duration`,
      isTodayActive: false,
    };
  }

  if (endStr && todayStr > endStr) {
    const daysAgo = Math.max(1, differenceInCalendarDays(todayObj, endObj));
    return {
      durationDays,
      elapsedDays: durationDays,
      progressPct: 100,
      badgeText:
        durationDays === 1
          ? `1-day event • Ended ${daysAgo === 1 ? 'yesterday' : `${daysAgo}d ago`}`
          : `${durationDays} days • Ended ${daysAgo === 1 ? 'yesterday' : `${daysAgo}d ago`}`,
      isTodayActive: false,
    };
  }

  const elapsedDays = Math.min(
    durationDays,
    Math.max(1, differenceInCalendarDays(todayObj, startObj) + 1)
  );
  const remainingDays = Math.max(0, durationDays - elapsedDays);
  const progressPct = Math.min(100, Math.round((elapsedDays / durationDays) * 100));

  return {
    durationDays,
    elapsedDays,
    progressPct,
    badgeText:
      durationDays === 1
        ? 'Active Today • 1-Day Event'
        : remainingDays === 0
        ? `Final Day (Day ${elapsedDays} of ${durationDays})`
        : `Day ${elapsedDays} of ${durationDays} • ${remainingDays}d left`,
    isTodayActive: true,
  };
}
