import cron from 'node-cron';
import { eq } from 'drizzle-orm';
import { db, ensureDatabaseSchema } from '../../src/db/index.js';
import { notificationPreferences, users } from '../../src/db/schema.js';
import {
  DAILY_SLOTS,
  isWithinQuietHours,
  normalizeSmartRules,
  selectSlotNotification,
  type DailySlot,
} from '../../src/features/notifications/domain/notificationEngine.js';
import { coreAuditService } from './CoreAuditService.js';
import { notificationSnapshotService } from './NotificationSnapshotService.js';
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
    // 3-slot classified rotating notification scheduler every minute
    cron.schedule('* * * * *', async () => {
      try {
        await this.processNotifications();
      } catch (error) {
        console.error('[NotificationScheduler] Error processing daily notifications:', error);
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
   * 3-Slot Classified Daily Scheduler:
   * - Morning  (default 09:00): Current state & safe-to-spend allowance
   * - Midday   (default 13:30): Rotating real financial facts & check-in
   * - Afternoon(default 18:30): Goals, portfolio perspective & day wrap-up
   *
   * Reads the last 7 days of sent `topicKey`s from `notification_deliveries` so
   * consecutive days never repeat the same fact or subscription.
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

      const smartRules = normalizeSmartRules(prefs.smartRulesJson, {
        dailyInsightEnabled: prefs.dailyInsightEnabled,
        budgetWarningEnabled: prefs.budgetWarningEnabled,
        forecastWarningEnabled: prefs.forecastWarningEnabled,
        debtReminderEnabled: prefs.debtReminderEnabled,
        goalEnabled: prefs.goalEnabled,
        deliveryTime: prefs.deliveryTime,
        eveningWrapEnabled: prefs.eveningWrapEnabled,
        eveningWrapTime: prefs.eveningWrapTime,
      });

      const matchingSlots: DailySlot[] = DAILY_SLOTS.filter(
        (slot) => smartRules.slots[slot].enabled && smartRules.slots[slot].time === userTime
      );

      const minutePart = userTime.slice(3, 5);
      const isAutomationSweep = minutePart === '00' || minutePart === '30';

      if (matchingSlots.includes('morning') || isAutomationSweep) {
        await coreAuditService.evaluateUpcomingCommitmentRules(user.id).catch(() => undefined);
        await coreAuditService.processPendingOutboxEvents(user.id).catch(() => undefined);
      }

      if (matchingSlots.length === 0) {
        continue;
      }

      if (isWithinQuietHours(userTime, prefs.quietHoursStart, prefs.quietHoursEnd)) {
        continue;
      }

      const [{ snapshot }, recentTopicKeys] = await Promise.all([
        notificationSnapshotService.buildUserFinancialSnapshot(user.id, now, todayString),
        notificationSnapshotService.getRecentTopicKeys(user.id, 7, now),
      ]);

      const rollingHistory = [...recentTopicKeys];

      for (const slot of matchingSlots) {
        const chosen = selectSlotNotification(slot, snapshot, smartRules, rollingHistory, 0);
        if (!chosen) continue;

        rollingHistory.push(chosen.topicKey);

        // Idempotent per-slot-per-day delivery key ("slot:morning", "slot:midday", "slot:afternoon")
        // while storing `topicKey` in delivery metadata for 7-day anti-repetition history.
        await pushService
          .sendNotification(user.id, `slot:${slot}`, todayString, {
            title: chosen.title,
            body: chosen.body,
            actionTab: chosen.actionTab,
            actionLabel: chosen.actionLabel,
            topicKey: chosen.topicKey,
            slot,
            pillar: chosen.pillar,
            priority: chosen.priority,
            metricLabel: chosen.metricLabel,
            tag: `truespend-${slot}-${todayString}`,
          })
          .catch(() => undefined);
      }
    }
  }
}

export const notificationScheduler = new NotificationScheduler();
