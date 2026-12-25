import crypto from 'crypto';
import webpush from 'web-push';
import { and, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import {
  notificationDeliveries,
  notificationPreferences,
  pushSubscriptions,
} from '../../src/db/schema.js';
import {
  DEFAULT_PULSE_PREFERENCES,
  isValidDeliveryMode,
  isValidTimeString,
  normalizeSmartRules,
  type NotificationActionTab,
  type NotificationDeliveryMode,
  type NotificationPillar,
  type NotificationPriority,
  type NotificationSmartRules,
  type PulsePreferences,
} from '../../src/features/notifications/domain/notificationEngine.js';

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:support@truespend.app';

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  } catch (err) {
    console.warn('[PushService] Failed to configure VAPID details:', err);
  }
}

function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value.trim() });
    return true;
  } catch {
    return false;
  }
}

export type SafeNotificationPreferencesPatch = Partial<{
  enabled: boolean;
  dailyInsightEnabled: boolean;
  budgetWarningEnabled: boolean;
  forecastWarningEnabled: boolean;
  debtReminderEnabled: boolean;
  anomalyEnabled: boolean;
  goalEnabled: boolean;
  deliveryTime: string;
  timezone: string;
  quietHoursStart: string;
  quietHoursEnd: string;
  deliveryMode: NotificationDeliveryMode;
  eveningWrapEnabled: boolean;
  eveningWrapTime: string;
  smartRulesJson: string;
}>;

export interface PushNotificationPayload {
  title: string;
  body: string;
  icon?: string;
  url?: string;
  tag?: string;
  actionTab?: NotificationActionTab;
  actionLabel?: string;
  topicKey?: string;
  slot?: string;
  pillar?: NotificationPillar;
  priority?: NotificationPriority;
  metricLabel?: string | null;
  /** Retained for backward compatibility with callers; no inbox storage is used. */
  recordInInbox?: boolean;
  notificationId?: string;
}

export interface HydratedNotificationPreferences extends PulsePreferences {
  id?: string;
  userId: string;
  smartRulesJson: string;
  subscribedDeviceCount?: number;
}

export class PushService {
  static sanitizePreferencePatch(rawPayload: unknown): SafeNotificationPreferencesPatch {
    if (!rawPayload || typeof rawPayload !== 'object') {
      return {};
    }
    const payload = rawPayload as Record<string, unknown>;
    const safe: SafeNotificationPreferencesPatch = {};

    const booleanFields = [
      'enabled',
      'dailyInsightEnabled',
      'budgetWarningEnabled',
      'forecastWarningEnabled',
      'debtReminderEnabled',
      'anomalyEnabled',
      'goalEnabled',
      'eveningWrapEnabled',
    ] as const;

    for (const field of booleanFields) {
      if (typeof payload[field] === 'boolean') {
        safe[field] = payload[field];
      }
    }

    if (isValidTimeString(payload.deliveryTime)) {
      safe.deliveryTime = payload.deliveryTime.trim();
    }
    if (isValidTimeString(payload.eveningWrapTime)) {
      safe.eveningWrapTime = payload.eveningWrapTime.trim();
    }
    if (isValidTimeString(payload.quietHoursStart)) {
      safe.quietHoursStart = payload.quietHoursStart.trim();
    }
    if (isValidTimeString(payload.quietHoursEnd)) {
      safe.quietHoursEnd = payload.quietHoursEnd.trim();
    }
    if (isValidTimeZone(payload.timezone)) {
      safe.timezone = payload.timezone.trim();
    }
    if (isValidDeliveryMode(payload.deliveryMode)) {
      safe.deliveryMode = payload.deliveryMode;
    }

    if (payload.smartRules && typeof payload.smartRules === 'object') {
      const normalized = normalizeSmartRules(payload.smartRules);
      safe.smartRulesJson = JSON.stringify(normalized);
      // Keep legacy DB columns aligned with the 3-slot configuration
      safe.deliveryTime = normalized.slots.morning.time;
      safe.eveningWrapEnabled = normalized.slots.afternoon.enabled;
      safe.eveningWrapTime = normalized.slots.afternoon.time;
      safe.dailyInsightEnabled = normalized.slots.morning.enabled;
      safe.budgetWarningEnabled = normalized.topics.budgets;
      safe.forecastWarningEnabled = normalized.topics.spendingState;
      safe.debtReminderEnabled = normalized.topics.billsAndDebts;
      safe.anomalyEnabled = normalized.topics.budgets;
      safe.goalEnabled = normalized.topics.wealthAndGoals;
    }

    return safe;
  }

  private hydratePreferencesRow(
    userId: string,
    row?: typeof notificationPreferences.$inferSelect | null
  ): HydratedNotificationPreferences {
    if (!row) {
      const defaultRules = normalizeSmartRules(DEFAULT_PULSE_PREFERENCES.smartRules);
      return {
        userId,
        ...DEFAULT_PULSE_PREFERENCES,
        smartRules: defaultRules,
        smartRulesJson: JSON.stringify(defaultRules),
      };
    }

    const smartRules: NotificationSmartRules = normalizeSmartRules(row.smartRulesJson, {
      dailyInsightEnabled: row.dailyInsightEnabled,
      budgetWarningEnabled: row.budgetWarningEnabled,
      forecastWarningEnabled: row.forecastWarningEnabled,
      debtReminderEnabled: row.debtReminderEnabled,
      goalEnabled: row.goalEnabled,
      deliveryTime: row.deliveryTime,
      eveningWrapEnabled: row.eveningWrapEnabled,
      eveningWrapTime: row.eveningWrapTime,
    });

    const deliveryMode: NotificationDeliveryMode = isValidDeliveryMode(row.deliveryMode)
      ? row.deliveryMode
      : 'instant_and_briefing';

    return {
      id: row.id,
      userId: row.userId,
      enabled: Boolean(row.enabled),
      deliveryMode,
      deliveryTime: smartRules.slots.morning.time,
      eveningWrapEnabled: smartRules.slots.afternoon.enabled,
      eveningWrapTime: smartRules.slots.afternoon.time,
      timezone: isValidTimeZone(row.timezone) ? row.timezone : 'Africa/Casablanca',
      quietHoursStart: isValidTimeString(row.quietHoursStart) ? row.quietHoursStart : '22:00',
      quietHoursEnd: isValidTimeString(row.quietHoursEnd) ? row.quietHoursEnd : '07:00',
      smartRules,
      smartRulesJson: JSON.stringify(smartRules),
      dailyInsightEnabled: smartRules.slots.morning.enabled,
      budgetWarningEnabled: smartRules.topics.budgets,
      forecastWarningEnabled: smartRules.topics.spendingState,
      debtReminderEnabled: smartRules.topics.billsAndDebts,
      anomalyEnabled: smartRules.topics.budgets,
      goalEnabled: smartRules.topics.wealthAndGoals,
    };
  }

  getVapidPublicKey() {
    return VAPID_PUBLIC_KEY;
  }

  async saveSubscription(
    userId: string,
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    userAgent?: string
  ) {
    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      throw new Error('Invalid push subscription payload');
    }

    const existing = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.endpoint, subscription.endpoint))
      .limit(1);

    if (existing.length > 0) {
      return db
        .update(pushSubscriptions)
        .set({
          userId,
          p256dh: subscription.keys.p256dh,
          auth: subscription.keys.auth,
          userAgent: userAgent?.slice(0, 250) || null,
          updatedAt: new Date(),
        })
        .where(eq(pushSubscriptions.endpoint, subscription.endpoint))
        .returning();
    }

    return db
      .insert(pushSubscriptions)
      .values({
        userId,
        endpoint: subscription.endpoint,
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
        userAgent: userAgent?.slice(0, 250) || null,
      })
      .returning();
  }

  async deleteSubscription(endpoint: string, userId: string) {
    if (!endpoint || !userId) return [];
    return db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, userId)))
      .returning();
  }

  async getSubscriptionCount(userId: string): Promise<number> {
    const rows = await db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));
    return rows.length;
  }

  async getPreferences(userId: string): Promise<HydratedNotificationPreferences> {
    const [existing] = await db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, userId))
      .limit(1);

    if (existing) {
      const hydrated = this.hydratePreferencesRow(userId, existing);
      hydrated.subscribedDeviceCount = await this.getSubscriptionCount(userId);
      return hydrated;
    }

    const [created] = await db
      .insert(notificationPreferences)
      .values({
        userId,
        enabled: false,
        deliveryMode: DEFAULT_PULSE_PREFERENCES.deliveryMode,
        deliveryTime: DEFAULT_PULSE_PREFERENCES.deliveryTime,
        eveningWrapEnabled: DEFAULT_PULSE_PREFERENCES.eveningWrapEnabled,
        eveningWrapTime: DEFAULT_PULSE_PREFERENCES.eveningWrapTime,
        timezone: DEFAULT_PULSE_PREFERENCES.timezone,
        quietHoursStart: DEFAULT_PULSE_PREFERENCES.quietHoursStart,
        quietHoursEnd: DEFAULT_PULSE_PREFERENCES.quietHoursEnd,
        smartRulesJson: JSON.stringify(DEFAULT_PULSE_PREFERENCES.smartRules),
      })
      .returning();

    const hydrated = this.hydratePreferencesRow(userId, created);
    hydrated.subscribedDeviceCount = await this.getSubscriptionCount(userId);
    return hydrated;
  }

  async updatePreferences(userId: string, payload: unknown): Promise<HydratedNotificationPreferences> {
    const existing = await this.getPreferences(userId);
    const safeUpdate = PushService.sanitizePreferencePatch(payload);

    if (Object.keys(safeUpdate).length === 0) {
      return existing;
    }

    // If caller updated top-level deliveryTime / eveningWrap fields without passing smartRules,
    // keep smartRulesJson synchronized so hydrated preferences reflect the update accurately.
    if (
      !safeUpdate.smartRulesJson &&
      (safeUpdate.deliveryTime !== undefined ||
        safeUpdate.eveningWrapTime !== undefined ||
        safeUpdate.eveningWrapEnabled !== undefined ||
        safeUpdate.dailyInsightEnabled !== undefined)
    ) {
      const mergedRules = normalizeSmartRules({
        ...existing.smartRules,
        slots: {
          morning: {
            enabled:
              safeUpdate.dailyInsightEnabled !== undefined
                ? safeUpdate.dailyInsightEnabled
                : existing.smartRules.slots.morning.enabled,
            time: safeUpdate.deliveryTime ?? existing.smartRules.slots.morning.time,
          },
          midday: existing.smartRules.slots.midday,
          afternoon: {
            enabled:
              safeUpdate.eveningWrapEnabled !== undefined
                ? safeUpdate.eveningWrapEnabled
                : existing.smartRules.slots.afternoon.enabled,
            time: safeUpdate.eveningWrapTime ?? existing.smartRules.slots.afternoon.time,
          },
        },
      });
      safeUpdate.smartRulesJson = JSON.stringify(mergedRules);
    }

    const [updated] = await db
      .update(notificationPreferences)
      .set(safeUpdate)
      .where(eq(notificationPreferences.userId, userId))
      .returning();

    const hydrated = this.hydratePreferencesRow(userId, updated);
    hydrated.subscribedDeviceCount = await this.getSubscriptionCount(userId);
    return hydrated;
  }

  /**
   * Sends a Web Push notification to all subscribed devices for `userId` with idempotent delivery logging.
   * Pure OS notification delivery — no in-app inbox / read-unread records are created.
   */
  async sendNotification(
    userId: string,
    type: string,
    scheduledFor: string,
    payload: PushNotificationPayload
  ): Promise<boolean> {
    // 1. Check idempotent delivery log
    const existingDelivery = await db
      .select()
      .from(notificationDeliveries)
      .where(
        and(
          eq(notificationDeliveries.userId, userId),
          eq(notificationDeliveries.type, type),
          eq(notificationDeliveries.scheduledFor, scheduledFor)
        )
      )
      .limit(1);

    if (existingDelivery.length > 0) {
      return false;
    }

    // 2. Deliver Web Push to subscribed endpoints (when VAPID keys are configured)
    const subs = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));

    if (subs.length === 0 || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      return false;
    }

    const actionTab = payload.actionTab ?? 'overview';
    const deepLinkUrl = payload.url || `/?tab=${encodeURIComponent(actionTab)}`;

    const pushPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || '/icon-192.png',
      url: deepLinkUrl,
      actionTab,
      slot: payload.slot || null,
      pillar: payload.pillar ?? 'system',
      priority: payload.priority ?? 'info',
      tag: payload.tag || `truespend-${type}`,
    });

    let sentCount = 0;

    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          pushPayload
        );
        sentCount += 1;
      } catch (err: any) {
        if (err?.statusCode === 410 || err?.statusCode === 404) {
          await this.deleteSubscription(sub.endpoint, userId);
        } else {
          console.error('[PushService] Error delivering Web Push:', err?.message || err);
        }
      }
    }

    if (sentCount > 0) {
      await db
        .insert(notificationDeliveries)
        .values({
          userId,
          type,
          scheduledFor,
          status: 'sent',
          metadata: JSON.stringify({
            title: payload.title,
            topicKey: payload.topicKey || null,
            slot: payload.slot || null,
            sentCount,
          }),
        })
        .onConflictDoNothing();
      return true;
    }

    return false;
  }

  /** Sends a live direct Web Push test notification without writing to any in-app inbox. */
  async sendTestNotification(userId: string) {
    const token = crypto.randomBytes(4).toString('hex');
    const title = 'TrueSpend Daily Alerts Active';
    const body =
      'Morning state, midday facts, and afternoon wrap-ups will rotate fresh every day with zero repeats.';

    const subs = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));

    let pushSentCount = 0;
    if (subs.length > 0 && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
      const pushPayload = JSON.stringify({
        title,
        body,
        icon: '/icon-192.png',
        url: '/?tab=overview',
        actionTab: 'overview',
        pillar: 'system',
        priority: 'win',
        tag: `truespend-test-${token}`,
      });

      for (const sub of subs) {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            pushPayload
          );
          pushSentCount += 1;
        } catch (err: any) {
          if (err?.statusCode === 410 || err?.statusCode === 404) {
            await this.deleteSubscription(sub.endpoint, userId);
          }
        }
      }
    }

    return {
      title,
      body,
      pushSentCount,
      subscribedDeviceCount: subs.length,
    };
  }
}

export const pushService = new PushService();
