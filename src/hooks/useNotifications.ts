/**
 * useNotifications — TrueSpend Pulse Cross-Device Notification Engine (Web + Android)
 *
 * Replaces the legacy random-fact notification stream with a persistent, server-backed,
 * actionable Signal Inbox synchronized across Web and Android, paired with:
 * - Android 3-channel native LocalNotifications + deterministic 7-day offline schedule + tap deep-links
 * - Web Push VAPID subscriptions + Service Worker deep-link routing
 * - Canonical apiClient integration (auto-handles Android API base URL & token refresh)
 *
 * Strictly separate from the Android Bank Notification Auto-Logger (untouched).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { apiClient, getApiAccessToken } from '../services/api/apiClient';
import {
  ANDROID_NOTIFICATION_CHANNELS,
  DEFAULT_PULSE_PREFERENCES,
  buildAndroidNotificationSchedule,
  buildPulseBriefingSummary,
  deterministicNotificationId,
  normalizeSmartRules,
  resolveAndroidChannelId,
  type NotificationActionTab,
  type NotificationDeliveryMode,
  type NotificationPillar,
  type NotificationSmartRules,
  type PulseBriefingSummary,
  type PulseNotificationItem,
  type PulsePreferences,
  type PulseSnapshotInput,
} from '../features/notifications/domain/notificationEngine';

export type {
  NotificationActionTab,
  NotificationDeliveryMode,
  NotificationPillar,
  NotificationPriority,
  NotificationSmartRules,
  NotificationStatus,
  PulseBriefingSummary,
  PulseNotificationItem,
  PulsePreferences,
  PulseSnapshotInput,
} from '../features/notifications/domain/notificationEngine';

export type SnoozePreset = '2h' | 'tomorrow' | 'next_week';
export type InboxFilterTab = 'unread' | 'all' | 'snoozed' | 'archived';

export interface InboxCounts {
  unread: number;
  urgentUnread: number;
  snoozed: number;
  archived: number;
  active: number;
}

export interface PulseHookPreferences extends PulsePreferences {
  subscribedDeviceCount: number;
}

export type PartialSmartRulesUpdate = Omit<Partial<NotificationSmartRules>, 'pillars'> & {
  pillars?: Partial<NotificationSmartRules['pillars']>;
};

const PULSE_ANDROID_ID_MIN = 200000;
const PULSE_ANDROID_ID_MAX = 299999;

const EMPTY_COUNTS: InboxCounts = {
  unread: 0,
  urgentUnread: 0,
  snoozed: 0,
  archived: 0,
  active: 0,
};

function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Casablanca';
  } catch {
    return 'Africa/Casablanca';
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function isPulseAndroidId(id: number): boolean {
  return Number.isInteger(id) && id >= PULSE_ANDROID_ID_MIN && id <= PULSE_ANDROID_ID_MAX;
}

export function useNotifications() {
  const isNative = Capacitor.isNativePlatform();
  const webNotificationSupported =
    !isNative && typeof window !== 'undefined' && 'Notification' in window;
  const webPushSupported =
    !isNative &&
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window;
  const supported = isNative || webNotificationSupported;

  const [permission, setPermission] = useState<NotificationPermission>(() => {
    if (isNative) return 'default';
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return window.Notification.permission;
    }
    return 'default';
  });

  const [preferences, setPreferences] = useState<PulseHookPreferences>(() => ({
    ...DEFAULT_PULSE_PREFERENCES,
    timezone: getBrowserTimezone(),
    smartRules: {
      ...DEFAULT_PULSE_PREFERENCES.smartRules,
      pillars: { ...DEFAULT_PULSE_PREFERENCES.smartRules.pillars },
    },
    subscribedDeviceCount: 0,
  }));

  const [items, setItems] = useState<PulseNotificationItem[]>([]);
  const [counts, setCounts] = useState<InboxCounts>(EMPTY_COUNTS);
  const [briefing, setBriefing] = useState<PulseBriefingSummary | null>(null);
  const [activeStatusTab, setActiveStatusTab] = useState<InboxFilterTab>('all');
  const [activePillar, setActivePillar] = useState<NotificationPillar | 'all'>('all');
  const [loadingInbox, setLoadingInbox] = useState<boolean>(false);
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [savingPreferences, setSavingPreferences] = useState<boolean>(false);
  const [pushSubscribed, setPushSubscribed] = useState<boolean>(false);
  const [androidScheduledCount, setAndroidScheduledCount] = useState<number>(0);

  const latestSnapshotRef = useRef<PulseSnapshotInput | null>(null);
  const lastEvalStampRef = useRef<number>(0);
  const channelsReadyRef = useRef<boolean>(false);
  const activeStatusRef = useRef<InboxFilterTab>('all');
  const activePillarRef = useRef<NotificationPillar | 'all'>('all');

  useEffect(() => {
    activeStatusRef.current = activeStatusTab;
  }, [activeStatusTab]);

  useEffect(() => {
    activePillarRef.current = activePillar;
  }, [activePillar]);

  // ── 1. Platform Permission & Android Channel Bootstrap ──────────────────
  const ensureAndroidChannels = useCallback(async () => {
    if (!isNative || channelsReadyRef.current) return;
    try {
      for (const ch of ANDROID_NOTIFICATION_CHANNELS) {
        await LocalNotifications.createChannel({
          id: ch.id,
          name: ch.name,
          description: ch.description,
          importance: ch.importance,
          visibility: 1,
          vibration: ch.importance >= 3,
        });
      }
      channelsReadyRef.current = true;
    } catch (err) {
      console.warn('[Pulse] Android channel setup notice:', err);
    }
  }, [isNative]);

  useEffect(() => {
    if (isNative) {
      void ensureAndroidChannels();
      LocalNotifications.checkPermissions()
        .then((res) => {
          setPermission(
            res.display === 'granted' ? 'granted' : res.display === 'denied' ? 'denied' : 'default'
          );
        })
        .catch(() => {});
    } else if (webPushSupported) {
      navigator.serviceWorker
        .getRegistration('/sw.js')
        .then((reg) => reg?.pushManager.getSubscription())
        .then((sub) => setPushSubscribed(Boolean(sub)))
        .catch(() => {});
    }
  }, [isNative, webPushSupported, ensureAndroidChannels]);

  // ── 2. Load Server Preferences & Inbox ──────────────────────────────────
  const fetchPreferences = useCallback(async () => {
    if (!getApiAccessToken()) return null;
    try {
      const data = await apiClient.get<any>('/api/notifications/preferences');
      const hydrated: PulseHookPreferences = {
        ...DEFAULT_PULSE_PREFERENCES,
        ...data,
        smartRules: normalizeSmartRules(data.smartRules ?? data.smartRulesJson, data),
        subscribedDeviceCount: Number(data.subscribedDeviceCount ?? 0),
      };
      setPreferences(hydrated);
      return hydrated;
    } catch (err) {
      console.warn('[Pulse] Failed to load notification preferences:', err);
      return null;
    }
  }, []);

  const fetchInbox = useCallback(
    async (options?: {
      status?: InboxFilterTab;
      pillar?: NotificationPillar | 'all';
      evaluate?: boolean;
    }) => {
      if (!getApiAccessToken()) return;
      const status = options?.status ?? activeStatusRef.current;
      const pillar = options?.pillar ?? activePillarRef.current;
      const shouldEval = Boolean(options?.evaluate);

      if (shouldEval) {
        setEvaluating(true);
      } else {
        setLoadingInbox(true);
      }

      try {
        const params = new URLSearchParams({
          status,
          pillar,
        });
        if (shouldEval) params.set('evaluate', 'true');

        const data = await apiClient.get<any>(`/api/notifications/inbox?${params.toString()}`);
        setItems(Array.isArray(data.items) ? data.items : []);
        if (data.counts) {
          setCounts({
            unread: Number(data.counts.unread ?? 0),
            urgentUnread: Number(data.counts.urgentUnread ?? 0),
            snoozed: Number(data.counts.snoozed ?? 0),
            archived: Number(data.counts.archived ?? 0),
            active: Number(data.counts.active ?? 0),
          });
        }
        if (data.briefing) {
          setBriefing(data.briefing);
        }
      } catch (err) {
        console.warn('[Pulse] Failed to fetch inbox:', err);
      } finally {
        setLoadingInbox(false);
        setEvaluating(false);
      }
    },
    []
  );

  // Initial hydrate on mount & whenever auth refreshes
  useEffect(() => {
    const hydrate = () => {
      if (!getApiAccessToken()) return;
      void fetchPreferences();
      void fetchInbox({ status: activeStatusRef.current, pillar: activePillarRef.current, evaluate: true });
    };
    hydrate();
    window.addEventListener('auth:refreshed', hydrate);
    return () => window.removeEventListener('auth:refreshed', hydrate);
  }, [fetchPreferences, fetchInbox]);

  const setStatusFilter = useCallback(
    (next: InboxFilterTab) => {
      setActiveStatusTab(next);
      activeStatusRef.current = next;
      void fetchInbox({ status: next, pillar: activePillarRef.current });
    },
    [fetchInbox]
  );

  const setPillarFilter = useCallback(
    (next: NotificationPillar | 'all') => {
      setActivePillar(next);
      activePillarRef.current = next;
      void fetchInbox({ status: activeStatusRef.current, pillar: next });
    },
    [fetchInbox]
  );

  // ── 3. Android 7-Day Deterministic Native Scheduler ─────────────────────
  const syncAndroidNativeSchedule = useCallback(
    async (snapshot: PulseSnapshotInput, prefs: PulsePreferences) => {
      if (!isNative) return;
      try {
        await ensureAndroidChannels();
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display !== 'granted') return;

        // Cancel ONLY previous Pulse-owned IDs (never touches Bank Auto-Logger!)
        const pending = await LocalNotifications.getPending();
        const pulsePendingIds = (pending.notifications || [])
          .filter((n) => isPulseAndroidId(n.id))
          .map((n) => ({ id: n.id }));

        if (pulsePendingIds.length > 0) {
          await LocalNotifications.cancel({ notifications: pulsePendingIds });
        }

        if (!prefs.enabled) {
          setAndroidScheduledCount(0);
          return;
        }

        const specs = buildAndroidNotificationSchedule(snapshot, prefs);
        if (specs.length === 0) {
          setAndroidScheduledCount(0);
          return;
        }

        await LocalNotifications.schedule({
          notifications: specs.map((spec) => ({
            id: spec.id,
            title: spec.title,
            body: spec.body,
            channelId: spec.channelId,
            schedule: { at: new Date(spec.scheduleAtIso), allowWhileIdle: true },
            extra: {
              actionTab: spec.actionTab,
              dedupeKey: spec.dedupeKey,
            },
          })),
        });
        setAndroidScheduledCount(specs.length);
      } catch (err) {
        console.warn('[Pulse] Android native schedule sync skipped:', err);
      }
    },
    [isNative, ensureAndroidChannels]
  );

  const syncFinancialSnapshot = useCallback(
    (snapshot: PulseSnapshotInput) => {
      latestSnapshotRef.current = snapshot;
      setBriefing((prev) =>
        buildPulseBriefingSummary(snapshot, counts.urgentUnread || prev?.urgentCount || 0)
      );

      if (isNative) {
        void syncAndroidNativeSchedule(snapshot, preferences);
      }

      const nowMs = Date.now();
      if (getApiAccessToken() && nowMs - lastEvalStampRef.current >= 45_000) {
        lastEvalStampRef.current = nowMs;
        void fetchInbox({
          status: activeStatusRef.current,
          pillar: activePillarRef.current,
          evaluate: true,
        });
      }
    },
    [counts.urgentUnread, fetchInbox, isNative, preferences, syncAndroidNativeSchedule]
  );

  // ── 4. Permission + Web Push Subscription Management ────────────────────
  const connectWebPush = useCallback(async (): Promise<boolean> => {
    if (!webPushSupported || !getApiAccessToken()) return false;

    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;

      const keyData = await apiClient.get<{ publicKey?: string }>('/api/notifications/vapid-public-key');
      if (!keyData?.publicKey) return false;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey) as BufferSource,
        });
      }

      const saveData = await apiClient.post<{ subscribedDeviceCount?: number }>(
        '/api/notifications/subscribe',
        { subscription: sub.toJSON() }
      );
      setPushSubscribed(true);
      setPreferences((prev) => ({
        ...prev,
        subscribedDeviceCount: Number(saveData?.subscribedDeviceCount ?? prev.subscribedDeviceCount),
      }));
      return true;
    } catch (err) {
      console.warn('[Pulse] Web Push subscription skipped:', err);
      return false;
    }
  }, [webPushSupported]);

  const disconnectWebPush = useCallback(async () => {
    if (!webPushSupported) return;
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
        if (getApiAccessToken()) {
          const data = await apiClient.post<{ subscribedDeviceCount?: number }>(
            '/api/notifications/unsubscribe',
            { endpoint }
          );
          setPreferences((prev) => ({
            ...prev,
            subscribedDeviceCount: Number(data?.subscribedDeviceCount ?? 0),
          }));
        }
      }
      setPushSubscribed(false);
    } catch (err) {
      console.warn('[Pulse] Failed to unsubscribe Web Push:', err);
    }
  }, [webPushSupported]);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (isNative) {
      try {
        await ensureAndroidChannels();
        const res = await LocalNotifications.requestPermissions();
        const granted = res.display === 'granted';
        setPermission(granted ? 'granted' : 'denied');
        return granted;
      } catch {
        return false;
      }
    }

    if (!webNotificationSupported) return false;
    try {
      const result = await window.Notification.requestPermission();
      setPermission(result);
      if (result === 'granted') {
        await connectWebPush();
      }
      return result === 'granted';
    } catch {
      return false;
    }
  }, [isNative, webNotificationSupported, ensureAndroidChannels, connectWebPush]);

  // ── 5. Preference Updates (Unified Server + Android Sync) ───────────────
  const updatePreferences = useCallback(
    async (
      patch: Partial<{
        enabled: boolean;
        deliveryMode: NotificationDeliveryMode;
        deliveryTime: string;
        eveningWrapEnabled: boolean;
        eveningWrapTime: string;
        timezone: string;
        quietHoursStart: string;
        quietHoursEnd: string;
        smartRules: NotificationSmartRules;
      }>
    ): Promise<PulseHookPreferences | null> => {
      const optimistic: PulseHookPreferences = {
        ...preferences,
        ...patch,
        smartRules: patch.smartRules
          ? normalizeSmartRules(patch.smartRules)
          : preferences.smartRules,
      };
      setPreferences(optimistic);

      if (!getApiAccessToken()) return optimistic;
      setSavingPreferences(true);
      try {
        const data = await apiClient.put<any>('/api/notifications/preferences', patch);
        const updated: PulseHookPreferences = {
          ...DEFAULT_PULSE_PREFERENCES,
          ...data,
          smartRules: normalizeSmartRules(data.smartRules ?? data.smartRulesJson, data),
          subscribedDeviceCount: Number(data.subscribedDeviceCount ?? optimistic.subscribedDeviceCount),
        };
        setPreferences(updated);

        if (isNative && latestSnapshotRef.current) {
          void syncAndroidNativeSchedule(latestSnapshotRef.current, updated);
        }
        return updated;
      } catch (err) {
        console.warn('[Pulse] Failed to save preferences:', err);
        return optimistic;
      } finally {
        setSavingPreferences(false);
      }
    },
    [isNative, preferences, syncAndroidNativeSchedule]
  );

  const updateSmartRules = useCallback(
    async (partial: PartialSmartRulesUpdate) => {
      const merged: NotificationSmartRules = normalizeSmartRules({
        ...preferences.smartRules,
        ...partial,
        pillars: {
          ...preferences.smartRules.pillars,
          ...(partial.pillars || {}),
        },
      });
      const updated = await updatePreferences({ smartRules: merged });
      void fetchInbox({
        status: activeStatusRef.current,
        pillar: activePillarRef.current,
        evaluate: true,
      });
      return updated;
    },
    [fetchInbox, preferences.smartRules, updatePreferences]
  );

  const toggleMasterEnabled = useCallback(async (): Promise<{
    enabled: boolean;
    message: string;
  }> => {
    const nextEnabled = !preferences.enabled;
    if (nextEnabled) {
      if (supported && permission !== 'granted') {
        const granted = await requestPermission();
        if (!granted) {
          return {
            enabled: false,
            message: isNative
              ? 'Notification permission denied. Enable TrueSpend notifications in Android Settings.'
              : 'Browser notification permission denied. Allow notifications in site settings.',
          };
        }
      } else if (!isNative && permission === 'granted' && !pushSubscribed) {
        await connectWebPush();
      }
      await updatePreferences({
        enabled: true,
        timezone: preferences.timezone || getBrowserTimezone(),
      });
      return {
        enabled: true,
        message: isNative
          ? 'Pulse notifications enabled with Android channels & 7-day schedule.'
          : 'Pulse notifications enabled.',
      };
    }

    await updatePreferences({ enabled: false });
    if (!isNative && pushSubscribed) {
      await disconnectWebPush();
    }
    return {
      enabled: false,
      message: 'Pulse notifications paused.',
    };
  }, [
    connectWebPush,
    disconnectWebPush,
    isNative,
    permission,
    preferences.enabled,
    preferences.timezone,
    pushSubscribed,
    requestPermission,
    supported,
    updatePreferences,
  ]);

  // ── 6. Inbox Item Actions (Persisted Cross-Device) ──────────────────────
  const performItemAction = useCallback(
    async (
      notificationId: string,
      action: 'mark_read' | 'mark_unread' | 'snooze' | 'unsnooze' | 'archive' | 'restore',
      snoozePreset: SnoozePreset = 'tomorrow'
    ) => {
      if (!getApiAccessToken()) return false;

      setItems((prev) =>
        prev
          .map((item) => {
            if (item.id !== notificationId) return item;
            if (action === 'mark_read')
              return { ...item, status: 'read' as const, readAt: new Date().toISOString() };
            if (action === 'mark_unread')
              return { ...item, status: 'unread' as const, readAt: null };
            if (action === 'snooze') return { ...item, status: 'snoozed' as const };
            if (action === 'archive') return { ...item, status: 'archived' as const };
            return { ...item, status: 'unread' as const, snoozedUntil: null };
          })
          .filter((item) => {
            const tab = activeStatusRef.current;
            if (tab === 'unread') return item.status === 'unread';
            if (tab === 'snoozed') return item.status === 'snoozed';
            if (tab === 'archived') return item.status === 'archived';
            return item.status === 'unread' || item.status === 'read';
          })
      );

      try {
        await apiClient.patch(`/api/notifications/${encodeURIComponent(notificationId)}`, {
          action,
          snoozePreset,
        });
        void fetchInbox({ status: activeStatusRef.current, pillar: activePillarRef.current });
        return true;
      } catch {
        return false;
      }
    },
    [fetchInbox]
  );

  const markRead = useCallback((id: string) => performItemAction(id, 'mark_read'), [performItemAction]);
  const markUnread = useCallback(
    (id: string) => performItemAction(id, 'mark_unread'),
    [performItemAction]
  );
  const snoozeItem = useCallback(
    (id: string, preset: SnoozePreset = 'tomorrow') => performItemAction(id, 'snooze', preset),
    [performItemAction]
  );
  const unsnoozeItem = useCallback(
    (id: string) => performItemAction(id, 'unsnooze'),
    [performItemAction]
  );
  const archiveItem = useCallback(
    (id: string) => performItemAction(id, 'archive'),
    [performItemAction]
  );
  const restoreItem = useCallback(
    (id: string) => performItemAction(id, 'restore'),
    [performItemAction]
  );

  const markAllRead = useCallback(async () => {
    if (!getApiAccessToken()) return;
    setItems((prev) =>
      activeStatusRef.current === 'unread'
        ? []
        : prev.map((it) => (it.status === 'unread' ? { ...it, status: 'read' } : it))
    );
    setCounts((prev) => ({ ...prev, unread: 0, urgentUnread: 0 }));

    try {
      await apiClient.post('/api/notifications/mark-all-read');
      void fetchInbox({ status: activeStatusRef.current, pillar: activePillarRef.current });
    } catch {
      // Non-fatal
    }
  }, [fetchInbox]);

  const clearArchived = useCallback(async () => {
    if (!getApiAccessToken()) return;
    if (activeStatusRef.current === 'archived') setItems([]);
    setCounts((prev) => ({ ...prev, archived: 0 }));
    try {
      await apiClient.delete('/api/notifications/archived');
      void fetchInbox({ status: activeStatusRef.current, pillar: activePillarRef.current });
    } catch {
      // Non-fatal
    }
  }, [fetchInbox]);

  const evaluateNow = useCallback(async () => {
    lastEvalStampRef.current = Date.now();
    await fetchInbox({
      status: activeStatusRef.current,
      pillar: activePillarRef.current,
      evaluate: true,
    });
  }, [fetchInbox]);

  // ── 7. Single Verified Test Delivery (Web Push / Browser SW / Android) ──
  const sendTestAlert = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    if (!getApiAccessToken()) {
      return { ok: false, message: 'Sign in first to test notifications.' };
    }

    if (supported && permission !== 'granted') {
      await requestPermission();
    }

    try {
      const data = await apiClient.post<{
        notification?: PulseNotificationItem;
        pushSentCount?: number;
      }>('/api/notifications/test');
      const notif = data?.notification;

      if (isNative) {
        await ensureAndroidChannels();
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display === 'granted') {
          await LocalNotifications.schedule({
            notifications: [
              {
                id: deterministicNotificationId(`test:${Date.now()}`),
                title: notif?.title || 'TrueSpend Pulse Connected',
                body:
                  notif?.body ||
                  'Your Android Pulse channels and 7-day cashflow schedule are working.',
                channelId: resolveAndroidChannelId('briefings', 'win'),
                schedule: { at: new Date(Date.now() + 800) },
                extra: {
                  actionTab: notif?.actionTab || 'overview',
                  notificationId: notif?.id || null,
                },
              },
            ],
          });
        }
      } else if (
        webNotificationSupported &&
        window.Notification.permission === 'granted' &&
        Number(data?.pushSentCount ?? 0) === 0
      ) {
        try {
          const reg = await navigator.serviceWorker?.getRegistration('/sw.js');
          if (reg) {
            await reg.showNotification(notif?.title || 'TrueSpend Pulse Connected', {
              body: notif?.body || 'Real-time Pulse alerts are active.',
              icon: '/icon-192.png',
              tag: 'truespend-pulse-test',
              data: {
                actionTab: notif?.actionTab || 'overview',
                notificationId: notif?.id || null,
                url: '/?tab=overview',
              },
            });
          } else {
            new window.Notification(notif?.title || 'TrueSpend Pulse Connected', {
              body: notif?.body || 'Real-time Pulse alerts are active.',
              icon: '/icon-192.png',
            });
          }
        } catch {
          // Non-fatal in restricted frames
        }
      }

      await fetchInbox({ status: activeStatusRef.current, pillar: activePillarRef.current });

      return {
        ok: true,
        message: isNative
          ? 'Test alert delivered to Android & added to your Pulse Inbox.'
          : Number(data?.pushSentCount ?? 0) > 0
          ? `Test Web Push delivered to ${data.pushSentCount} device(s) & added to Pulse Inbox.`
          : 'Test alert added to your Pulse Inbox.',
      };
    } catch {
      return { ok: false, message: 'Could not send test alert right now.' };
    }
  }, [
    ensureAndroidChannels,
    fetchInbox,
    isNative,
    permission,
    requestPermission,
    supported,
    webNotificationSupported,
  ]);

  // ── 8. Tap Deep-Link Listeners (Android Capacitor + Web Service Worker) ─
  useEffect(() => {
    const navigateFromNotification = (
      actionTab?: string | null,
      notificationId?: string | null
    ) => {
      if (notificationId) {
        void markRead(notificationId);
      }
      if (actionTab) {
        window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: actionTab }));
      }
    };

    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        const tabParam = url.searchParams.get('tab');
        const notifIdParam = url.searchParams.get('notifId');
        if (notifIdParam) {
          navigateFromNotification(tabParam, notifIdParam);
          url.searchParams.delete('notifId');
          window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
        }
      } catch {
        // Ignore invalid URL contexts
      }
    }

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'TRUESPEND_NOTIFICATION_CLICK') {
        navigateFromNotification(event.data.actionTab, event.data.notificationId);
      }
    };
    if (!isNative && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    let nativeHandle: { remove: () => Promise<void> } | null = null;
    if (isNative) {
      LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const extra = event.notification?.extra || {};
        navigateFromNotification(extra.actionTab, extra.notificationId);
      })
        .then((handle) => {
          nativeHandle = handle;
        })
        .catch(() => {});
    }

    return () => {
      if (!isNative && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
      if (nativeHandle) {
        void nativeHandle.remove();
      }
    };
  }, [isNative, markRead]);

  const unreadCount = useMemo(() => counts.unread, [counts.unread]);

  return {
    supported,
    isNative,
    webPushSupported,
    permission,
    pushSubscribed,
    androidScheduledCount,

    items,
    counts,
    unreadCount,
    briefing,
    activeStatusTab,
    activePillar,
    loadingInbox,
    evaluating,

    preferences,
    savingPreferences,

    setStatusFilter,
    setPillarFilter,
    evaluateNow,
    refreshInbox: () =>
      fetchInbox({ status: activeStatusRef.current, pillar: activePillarRef.current }),
    syncFinancialSnapshot,

    markRead,
    markUnread,
    snoozeItem,
    unsnoozeItem,
    archiveItem,
    restoreItem,
    markAllRead,
    clearArchived,

    requestPermission,
    toggleMasterEnabled,
    updatePreferences,
    updateSmartRules,
    connectWebPush,
    disconnectWebPush,
    sendTestAlert,
  };
}

export type UseNotificationsReturn = ReturnType<typeof useNotifications>;
