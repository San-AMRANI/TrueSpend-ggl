import cron from 'node-cron';
import { eq } from 'drizzle-orm';
import { db, ensureDatabaseSchema } from '../../src/db/index.js';
import { notificationPreferences, users } from '../../src/db/schema.js';
import {
  isValidDeliveryMode,
  isWithinQuietHours,
  shouldDispatchExternalPush,
  type NotificationDeliveryMode,
} from '../../src/features/notifications/domain/notificationEngine.js';
import { coreAuditService } from './CoreAuditService.js';
import { notificationInboxService } from './NotificationInboxService.js';
import { payrollService } from './PayrollService.js';
import { pushService } from './PushService.js';
import { decryptSecret } from './SecurityCrypto.js';
import { settingsService } from './SettingsService.js';

export function getZonedDateAndTimeParts(
  now: Date,
  rawTimezone?: string | null
): { dateString: string; timeString: string; timezone: string } {
  const candidateTz = (rawTimezone || 'Africa/Casablanca').trim() || 'Africa/Casablanca';
  let safeTz = 'Africa/Casablanca';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidateTz });
    safeTz = candidateTz;
  } catch {
    safeTz = 'UTC';
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const lookup = (type: string, fallback: string) =>
    parts.find((p) => p.type === type)?.value || fallback;

  const year = lookup('year', String(now.getUTCFullYear()));
  const month = lookup('month', String(now.getUTCMonth() + 1).padStart(2, '0'));
  const day = lookup('day', String(now.getUTCDate()).padStart(2, '0'));
  const rawHour = lookup('hour', String(now.getUTCHours()).padStart(2, '0'));
  const hour = rawHour === '24' ? '00' : rawHour.padStart(2, '0');
  const minute = lookup('minute', String(now.getUTCMinutes()).padStart(2, '0')).padStart(2, '0');

  return {
    dateString: `${year}-${month}-${day}`,
    timeString: `${hour}:${minute}`,
    timezone: safeTz,
  };
}

export class NotificationScheduler {
  start() {
    // TrueSpend Pulse evaluation & push dispatch every minute
    cron.schedule('* * * * *', async () => {
      try {
        await this.processNotifications();
      } catch (error) {
        console.error('[NotificationScheduler] Error processing Pulse notifications:', error);
      }
    });

    // Automated Drive Backup & Payday Closeout/Deposit check every 15 minutes
    cron.schedule('*/15 * * * *', async () => {
      try {
        await this.processAutomatedBackups();
      } catch (error) {
        console.error('[NotificationScheduler] Error checking automated backups:', error);
      }
      try {
        await this.processAutoPayrolls();
      } catch (error) {
        console.error('[NotificationScheduler] Error processing automated payday closeouts:', error);
      }
    });
  }

  async processAutoPayrolls() {
    try {
      await ensureDatabaseSchema();
      const activeUsers = await db
        .select({ id: users.id, status: users.status, emailVerifiedAt: users.emailVerifiedAt })
        .from(users);

      const now = new Date();
      for (const user of activeUsers) {
        if (user.status !== 'active' || !user.emailVerifiedAt) continue;
        await payrollService.processDueAutoPayrolls(user.id, now).catch((err) => {
          console.error(`[PayrollScheduler] Error processing auto-payroll for user ${user.id}:`, err);
        });
      }
    } catch (err) {
      console.error('[PayrollScheduler] Failed to query active users for auto-payrolls:', err);
    }
  }

  async processAutomatedBackups() {
    try {
      await ensureDatabaseSchema();
      const backupUsers = await db
        .select()
        .from(users)
        .where(eq(users.automatedDriveBackups, 1));

      for (const user of backupUsers) {
        if (!user.googleDriveToken || user.status !== 'active' || !user.emailVerifiedAt) continue;

        if (
          user.googleDriveTokenExpiry &&
          new Date(user.googleDriveTokenExpiry).getTime() < Date.now()
        ) {
          continue;
        }

        const decryptedToken = decryptSecret(user.googleDriveToken);
        if (!decryptedToken) continue;

        const lastBackup = user.lastDriveBackupDate
          ? new Date(user.lastDriveBackupDate).getTime()
          : 0;
        const frequency = user.driveBackupFrequency || 'weekly';
        const intervalMs =
          frequency === 'daily'
            ? 24 * 60 * 60 * 1000
            : frequency === '3days'
            ? 3 * 24 * 60 * 60 * 1000
            : 7 * 24 * 60 * 60 * 1000;

        if (Date.now() - lastBackup >= intervalMs) {
          try {
            const result = await settingsService.backupToGoogleDrive(user.id, decryptedToken);
            await settingsService.updateSettings(user.id, {
              lastDriveBackupDate: result.lastDriveBackupDate,
            });
          } catch (err) {
            console.error(`[BackupScheduler] Error backing up user ${user.id}:`, err);
          }
        }
      }
    } catch (err) {
      console.error('[BackupScheduler] Failed to query automated backup users:', err);
    }
  }

  /**
   * TrueSpend Pulse Scheduler:
   * - Runs calm Morning Briefing at user's deliveryTime
   * - Runs optional Evening Wrap-Up at user's eveningWrapTime
   * - Evaluates real-time urgent guardrails & upcoming commitment rules on the half-hour (:00 / :30)
   * - Persists everything into `user_notifications` and dispatches Web Push respecting deliveryMode & quiet hours
   */
  async processNotifications() {
    await ensureDatabaseSchema();
    const allPrefs = await db
      .select({
        prefs: notificationPreferences,
        user: users,
      })
      .from(notificationPreferences)
      .innerJoin(users, eq(notificationPreferences.userId, users.id))
      .where(eq(notificationPreferences.enabled, true));

    const now = new Date();

    for (const { prefs, user } of allPrefs) {
      if (user.status !== 'active' || !user.emailVerifiedAt) {
        continue;
      }

      const { dateString: todayString, timeString: userTime } = getZonedDateAndTimeParts(
        now,
        prefs.timezone || user.timezone || 'Africa/Casablanca'
      );

      const morningTime = prefs.deliveryTime || '09:00';
      const eveningTime = prefs.eveningWrapTime || '20:30';
      const isMorningWindow = userTime === morningTime;
      const isEveningWindow = Boolean(prefs.eveningWrapEnabled) && userTime === eveningTime;
      const minutePart = userTime.slice(3, 5);
      const isGuardrailSweep = minutePart === '00' || minutePart === '30';

      if (!isMorningWindow && !isEveningWindow && !isGuardrailSweep) {
        continue;
      }

      // Always keep commitment rules and outbox flowing on scheduled ticks
      if (isMorningWindow || isGuardrailSweep) {
        await coreAuditService.evaluateUpcomingCommitmentRules(user.id).catch(() => undefined);
        await coreAuditService.processPendingOutboxEvents(user.id).catch(() => undefined);
      }

      const includeBriefing = isMorningWindow ? 'morning' : isEveningWindow ? 'evening' : null;
      const { newlyCreated } = await notificationInboxService.evaluateForUser(user.id, {
        includeBriefing,
        dateKey: todayString,
        now,
      });

      if (newlyCreated.length === 0) continue;

      if (isWithinQuietHours(userTime, prefs.quietHoursStart, prefs.quietHoursEnd)) {
        continue;
      }

      const deliveryMode: NotificationDeliveryMode = isValidDeliveryMode(prefs.deliveryMode)
        ? prefs.deliveryMode
        : 'instant_and_briefing';

      // Select highest-priority eligible signal for push delivery (max 2 pushes per tick to avoid noise)
      const eligible = newlyCreated
        .filter((item) =>
          shouldDispatchExternalPush(
            item.priority,
            item.source,
            {
              enabled: Boolean(prefs.enabled),
              deliveryMode,
              quietHoursStart: prefs.quietHoursStart,
              quietHoursEnd: prefs.quietHoursEnd,
            },
            userTime
          )
        )
        .sort((a, b) => {
          const rank: Record<string, number> = { urgent: 0, action: 1, win: 2, info: 3 };
          return (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9);
        })
        .slice(0, 2);

      for (const item of eligible) {
        await pushService
          .sendNotification(user.id, item.dedupeKey, todayString, {
            title: item.title,
            body: item.body,
            actionTab: item.actionTab,
            actionLabel: item.actionLabel,
            notificationId: item.id,
            pillar: item.pillar,
            priority: item.priority,
            metricLabel: item.metricLabel,
            recordInInbox: false, // Already persisted in user_notifications above
            tag: `pulse-${item.pillar}`,
          })
          .catch(() => undefined);
      }
    }
  }
}

export const notificationScheduler = new NotificationScheduler();
