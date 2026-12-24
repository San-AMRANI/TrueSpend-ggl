import crypto from 'crypto';
import webpush from 'web-push';
import { and, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import {
  notificationDeliveries,
  notificationPreferences,
  pushSubscriptions,
  userNotifications,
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
  type NotificationSource,
  type PulseNotificationItem,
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
  notificationId?: string;
  pillar?: NotificationPillar;
  priority?: NotificationPriority;
  metricLabel?: string | null;
  recordInInbox?: boolean;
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
      // Keep legacy columns synchronized so SQL exports and older callers remain consistent
      safe.dailyInsightEnabled = normalized.pillars.briefings;
      safe.budgetWarningEnabled = normalized.pillars.guardrails;
      safe.forecastWarningEnabled = normalized.pillars.guardrails;
      safe.debtReminderEnabled = normalized.pillars.commitments;
      safe.anomalyEnabled = normalized.pillars.guardrails;
      safe.goalEnabled = normalized.pillars.wealth;
    }

    return safe;
  }

  private hydratePreferencesRow(
    userId: string,
    row?: typeof notificationPreferences.$inferSelect | null
  ): HydratedNotificationPreferences {
    if (!row) {
      return {
        userId,
        ...DEFAULT_PULSE_PREFERENCES,
        smartRules: {
          ...DEFAULT_PULSE_PREFERENCES.smartRules,
          pillars: { ...DEFAULT_PULSE_PREFERENCES.smartRules.pillars },
        },
        smartRulesJson: JSON.stringify(DEFAULT_PULSE_PREFERENCES.smartRules),
      };
    }

    const smartRules: NotificationSmartRules = normalizeSmartRules(row.smartRulesJson, {
      dailyInsightEnabled: row.dailyInsightEnabled,
      budgetWarningEnabled: row.budgetWarningEnabled,
      forecastWarningEnabled: row.forecastWarningEnabled,
      debtReminderEnabled: row.debtReminderEnabled,
      goalEnabled: row.goalEnabled,
    });

    const deliveryMode: NotificationDeliveryMode = isValidDeliveryMode(row.deliveryMode)
      ? row.deliveryMode
      : 'instant_and_briefing';

    return {
      id: row.id,
      userId: row.userId,
      enabled: Boolean(row.enabled),
      deliveryMode,
      deliveryTime: isValidTimeString(row.deliveryTime) ? row.deliveryTime : '09:00',
      eveningWrapEnabled: Boolean(row.eveningWrapEnabled),
      eveningWrapTime: isValidTimeString(row.eveningWrapTime) ? row.eveningWrapTime : '20:30',
      timezone: isValidTimeZone(row.timezone) ? row.timezone : 'Africa/Casablanca',
      quietHoursStart: isValidTimeString(row.quietHoursStart) ? row.quietHoursStart : '22:00',
      quietHoursEnd: isValidTimeString(row.quietHoursEnd) ? row.quietHoursEnd : '07:00',
      smartRules,
      smartRulesJson: JSON.stringify(smartRules),
      dailyInsightEnabled: Boolean(row.dailyInsightEnabled),
      budgetWarningEnabled: Boolean(row.budgetWarningEnabled),
      forecastWarningEnabled: Boolean(row.forecastWarningEnabled),
      debtReminderEnabled: Boolean(row.debtReminderEnabled),
      anomalyEnabled: Boolean(row.anomalyEnabled),
      goalEnabled: Boolean(row.goalEnabled),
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

    const [updated] = await db
      .update(notificationPreferences)
      .set(safeUpdate)
      .where(eq(notificationPreferences.userId, userId))
      .returning();

    const hydrated = this.hydratePreferencesRow(userId, updated);
    hydrated.subscribedDeviceCount = await this.getSubscriptionCount(userId);
    return hydrated;
  }

  private async recordToInbox(
    userId: string,
    input: {
      dedupeKey: string;
      pillar: NotificationPillar;
      priority: NotificationPriority;
      title: string;
      body: string;
      metricLabel?: string | null;
      actionTab: NotificationActionTab;
      actionLabel: string;
      source: NotificationSource;
    }
  ): Promise<PulseNotificationItem> {
    const now = new Date();
    const [inserted] = await db
      .insert(userNotifications)
      .values({
        userId,
        dedupeKey: input.dedupeKey,
        pillar: input.pillar,
        priority: input.priority,
        title: input.title.slice(0, 140),
        body: input.body.slice(0, 500),
        metricLabel: input.metricLabel ? input.metricLabel.slice(0, 64) : null,
        actionTab: input.actionTab,
        actionLabel: input.actionLabel.slice(0, 48),
        status: 'unread',
        source: input.source,
        occurredAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [userNotifications.userId, userNotifications.dedupeKey],
        set: {
          title: input.title.slice(0, 140),
          body: input.body.slice(0, 500),
          metricLabel: input.metricLabel ? input.metricLabel.slice(0, 64) : null,
          status: 'unread',
          readAt: null,
          snoozedUntil: null,
          occurredAt: now,
          updatedAt: now,
        },
      })
      .returning();

    const toIso = (val: Date | string | null | undefined) =>
      val instanceof Date ? val.toISOString() : val ? String(val) : null;

    return {
      id: inserted.id,
      dedupeKey: inserted.dedupeKey,
      pillar: inserted.pillar as NotificationPillar,
      priority: inserted.priority as NotificationPriority,
      title: inserted.title,
      body: inserted.body,
      metricLabel: inserted.metricLabel ?? null,
      actionTab: inserted.actionTab as NotificationActionTab,
      actionLabel: inserted.actionLabel,
      status: inserted.status as PulseNotificationItem['status'],
      snoozedUntil: toIso(inserted.snoozedUntil),
      source: inserted.source as NotificationSource,
      occurredAt: toIso(inserted.occurredAt) || now.toISOString(),
      readAt: toIso(inserted.readAt),
      createdAt: toIso(inserted.createdAt) || now.toISOString(),
      updatedAt: toIso(inserted.updatedAt) || now.toISOString(),
    };
  }

  /**
   * Sends a Web Push notification to all subscribed devices for `userId` with idempotent delivery logging.
   * Also persists automation/system alerts into `user_notifications` so they show up in the cross-device Pulse Inbox.
   */
  async sendNotification(
    userId: string,
    type: string,
    scheduledFor: string,
    payload: PushNotificationPayload
  ): Promise<boolean> {
    // 1. Persist into cross-device inbox when triggered by automation/closeout/rules
    let recordedNotificationId = payload.notificationId;
    if (payload.recordInInbox !== false && !recordedNotificationId) {
      try {
        const recorded = await this.recordToInbox(userId, {
          dedupeKey: `push:${type}:${scheduledFor}`,
          pillar: payload.pillar ?? 'system',
          priority: payload.priority ?? 'info',
          title: payload.title,
          body: payload.body,
          metricLabel: payload.metricLabel ?? null,
          actionTab: payload.actionTab ?? 'overview',
          actionLabel: payload.actionLabel ?? 'Open',
          source: 'automation',
        });
        recordedNotificationId = recorded.id;
      } catch (inboxErr) {
        console.warn('[PushService] Could not mirror push alert to inbox:', inboxErr);
      }
    }

    // 2. Check idempotent delivery log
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

    // 3. Deliver Web Push to subscribed endpoints (when VAPID keys are configured)
    const subs = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));

    if (subs.length === 0 || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      return false;
    }

    const actionTab = payload.actionTab ?? 'overview';
    const deepLinkUrl =
      payload.url ||
      `/?tab=${encodeURIComponent(actionTab)}${recordedNotificationId ? `&notifId=${encodeURIComponent(recordedNotificationId)}` : ''}`;

    const pushPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || '/icon-192.png',
      url: deepLinkUrl,
      actionTab,
      notificationId: recordedNotificationId || null,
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
          metadata: JSON.stringify({ title: payload.title, sentCount }),
        })
        .onConflictDoNothing();
      return true;
    }

    return false;
  }

  /** Creates a test Pulse alert in the inbox and delivers a live Web Push if subscribed. */
  async sendTestNotification(userId: string) {
    const stamp = new Date().toISOString();
    const token = crypto.randomBytes(4).toString('hex');
    const title = 'TrueSpend Pulse Connected';
    const body =
      'Your real-time cashflow guardrails, upcoming bill alerts, and calm daily briefings are active across devices.';

    const notification = await this.recordToInbox(userId, {
      dedupeKey: `test:pulse:${stamp.slice(0, 16)}:${token}`,
      pillar: 'system',
      priority: 'win',
      title,
      body,
      metricLabel: 'Verified',
      actionTab: 'overview',
      actionLabel: 'Open Overview',
      source: 'test',
    });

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
        url: `/?tab=overview&notifId=${encodeURIComponent(notification.id)}`,
        actionTab: 'overview',
        notificationId: notification.id,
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
      notification,
      pushSentCount,
      subscribedDeviceCount: subs.length,
    };
  }
}

export const pushService = new PushService();
