import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { apiClient } from '../services/api/apiClient';
import {
  ANDROID_NOTIFICATION_CHANNELS,
  DEFAULT_PULSE_PREFERENCES,
  buildAndroidNotificationSchedule,
  buildMultiDaySlotPreview,
  normalizeSmartRules,
  type DaySlotPreview,
  type NotificationActionTab,
  type NotificationSmartRules,
  type PulsePreferences,
  type PulseSnapshotInput,
} from '../features/notifications/domain/notificationEngine';

export interface NotificationPreferences extends PulsePreferences {
  id?: string;
  userId?: string;
  subscribedDeviceCount?: number;
}

export type PermissionStateType = 'default' | 'granted' | 'denied' | 'unsupported';

const RECENT_TOPICS_STORAGE_KEY = 'truespend_notif_recent_topics_v2';
const MAX_RECENT_TOPIC_ENTRIES = 28;

interface RecentTopicEntry {
  topicKey: string;
  dateKey: string;
}

function loadRecentTopicEntries(): RecentTopicEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_TOPICS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is RecentTopicEntry =>
        entry &&
        typeof entry.topicKey === 'string' &&
        typeof entry.dateKey === 'string'
    );
  } catch {
    return [];
  }
}

function saveRecentTopicEntries(entries: RecentTopicEntry[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      RECENT_TOPICS_STORAGE_KEY,
      JSON.stringify(entries.slice(-MAX_RECENT_TOPIC_ENTRIES))
    );
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function getRecentTopicKeysForRotation(todayKey: string): string[] {
  // Only count entries from previous days (or already-passed slots) so re-syncing
  // on the same day produces stable previews while still rotating across days.
  const entries = loadRecentTopicEntries();
  return entries
    .filter((entry) => entry.dateKey < todayKey)
    .map((entry) => entry.topicKey);
}

function recordDeliveredOrPastTopicKeys(entriesToAdd: RecentTopicEntry[]) {
  if (entriesToAdd.length === 0) return;
  const existing = loadRecentTopicEntries();
  const seen = new Set(existing.map((e) => `${e.dateKey}|${e.topicKey}`));
  const merged = [...existing];
  for (const item of entriesToAdd) {
    const sig = `${item.dateKey}|${item.topicKey}`;
    if (!seen.has(sig)) {
      seen.add(sig);
      merged.push(item);
    }
  }
  saveRecentTopicEntries(merged);
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Casablanca';
  } catch {
    return 'Africa/Casablanca';
  }
}

/**
 * Purges ALL pending Capacitor LocalNotifications on Android (including any legacy
 * pre-refactor repeating schedules such as the old "Subscription Spotlight #1: Rent / Loyer"
 * alarm). NOTE: This only touches Capacitor LocalNotifications — it NEVER touches the
 * native Kotlin Bank Notification Auto-Logger (`NotificationListenerService`).
 */
async function purgeAllPendingAndroidLocalNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length > 0) {
      await LocalNotifications.cancel({
        notifications: pending.notifications.map((n) => ({ id: n.id })),
      });
    }
  } catch {
    // Ignore when native plugin is unavailable
  }
}

export function useNotifications(token?: string | null) {
  const isNative = Capacitor.isNativePlatform();

  const [preferences, setPreferences] = useState<NotificationPreferences>(() => ({
    ...DEFAULT_PULSE_PREFERENCES,
    timezone: getBrowserTimeZone(),
  }));
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [permissionState, setPermissionState] = useState<PermissionStateType>('default');
  const [loading, setLoading] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastNativeSyncCount, setLastNativeSyncCount] = useState(0);
  const [latestSnapshot, setLatestSnapshot] = useState<PulseSnapshotInput | null>(null);

  const lastSnapshotRef = useRef<PulseSnapshotInput | null>(null);
  const lastAndroidSyncHashRef = useRef<string>('');
  const channelsCreatedRef = useRef(false);

  const isSupported = useMemo(() => {
    if (isNative) return true;
    return (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
    );
  }, [isNative]);

  const ensureAndroidChannels = useCallback(async () => {
    if (!isNative || channelsCreatedRef.current) return;
    try {
      for (const ch of ANDROID_NOTIFICATION_CHANNELS) {
        await LocalNotifications.createChannel({
          id: ch.id,
          name: ch.name,
          description: ch.description,
          importance: ch.importance,
          visibility: 1,
          vibration: true,
        }).catch(() => undefined);
      }
      channelsCreatedRef.current = true;
    } catch {
      // Ignore if running in browser shim
    }
  }, [isNative]);

  // Listen for notification taps on Android and Web Service Worker to deep-link straight to the relevant tab
  useEffect(() => {
    if (!token) return;

    const handleServiceWorkerMessage = (event: MessageEvent) => {
      const data = event.data;
      if (data?.type !== 'TRUESPEND_NOTIFICATION_CLICK') return;
      const tab = data.actionTab as NotificationActionTab | undefined;
      if (tab) {
        window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: tab }));
      }
    };

    if (!isNative && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    }

    let nativeListenerHandle: { remove: () => Promise<void> } | null = null;
    if (isNative) {
      void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        const extra = action.notification?.extra as Record<string, any> | undefined;
        const tab = extra?.actionTab as NotificationActionTab | undefined;
        const topicKey = typeof extra?.topicKey === 'string' ? extra.topicKey : null;
        const dateKey = typeof extra?.dateKey === 'string' ? extra.dateKey : new Date().toISOString().slice(0, 10);
        if (topicKey) {
          recordDeliveredOrPastTopicKeys([{ topicKey, dateKey }]);
        }
        if (tab) {
          window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: tab }));
        }
      })
        .then((handle) => {
          nativeListenerHandle = handle;
        })
        .catch(() => undefined);
    }

    return () => {
      if (!isNative && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
      }
      if (nativeListenerHandle) {
        void nativeListenerHandle.remove().catch(() => undefined);
      }
    };
  }, [token, isNative]);

  // Initialize OS permission & Web Push / Android channel state
  useEffect(() => {
    let active = true;

    async function checkState() {
      if (!isSupported) {
        if (active) setPermissionState('unsupported');
        return;
      }

      if (isNative) {
        await ensureAndroidChannels();
        try {
          const perm = await LocalNotifications.checkPermissions();
          if (!active) return;
          const mapped: PermissionStateType =
            perm.display === 'granted'
              ? 'granted'
              : perm.display === 'denied'
              ? 'denied'
              : 'default';
          setPermissionState(mapped);
          setIsSubscribed(mapped === 'granted');
        } catch {
          if (active) setPermissionState('default');
        }
        return;
      }

      if (active) {
        setPermissionState(Notification.permission as PermissionStateType);
      }
      try {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        if (reg) {
          const sub = await reg.pushManager.getSubscription();
          if (active) setIsSubscribed(Boolean(sub));
        }
      } catch {
        // Ignore registration check failure
      }
    }

    void checkState();
    return () => {
      active = false;
    };
  }, [isSupported, isNative, ensureAndroidChannels]);

  const fetchPreferences = useCallback(async () => {
    if (!token) return;
    try {
      const data = await apiClient.get<any>('/api/notifications/preferences', token);
      if (data) {
        const smartRules = normalizeSmartRules(data.smartRules ?? data.smartRulesJson, {
          dailyInsightEnabled: data.dailyInsightEnabled,
          budgetWarningEnabled: data.budgetWarningEnabled,
          forecastWarningEnabled: data.forecastWarningEnabled,
          debtReminderEnabled: data.debtReminderEnabled,
          goalEnabled: data.goalEnabled,
          deliveryTime: data.deliveryTime,
          eveningWrapEnabled: data.eveningWrapEnabled,
          eveningWrapTime: data.eveningWrapTime,
        });
        setPreferences({
          ...DEFAULT_PULSE_PREFERENCES,
          ...data,
          smartRules,
          deliveryTime: smartRules.slots.morning.time,
          eveningWrapEnabled: smartRules.slots.afternoon.enabled,
          eveningWrapTime: smartRules.slots.afternoon.time,
          timezone: data.timezone || getBrowserTimeZone(),
        });
      }
    } catch {
      // Non-critical offline fallback
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void fetchPreferences();
  }, [token, fetchPreferences]);

  const syncAndroidSchedule = useCallback(
    async (snapshot: PulseSnapshotInput, prefs: NotificationPreferences, force = false) => {
      if (!isNative) return;
      try {
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display !== 'granted') return;

        await ensureAndroidChannels();

        // Always purge ALL pending Capacitor LocalNotifications (kills stale legacy repeating alarms like Rent #1!)
        if (!prefs.enabled) {
          await purgeAllPendingAndroidLocalNotifications();
          lastAndroidSyncHashRef.current = 'disabled';
          setLastNativeSyncCount(0);
          return;
        }

        const todayKey = snapshot.dateKey ?? (snapshot.now ?? new Date()).toISOString().slice(0, 10);
        const recentTopicKeys = getRecentTopicKeysForRotation(todayKey);
        const specs = buildAndroidNotificationSchedule(snapshot, prefs, recentTopicKeys);
        const syncHash = JSON.stringify(
          specs.map((s) => `${s.id}|${s.atIso}|${s.topicKey}|${s.title}`)
        );

        if (!force && syncHash === lastAndroidSyncHashRef.current) {
          return;
        }

        await purgeAllPendingAndroidLocalNotifications();

        if (specs.length > 0) {
          await LocalNotifications.schedule({
            notifications: specs.map((spec) => ({
              id: spec.id,
              title: spec.title,
              body: spec.body,
              channelId: spec.channelId,
              schedule: { at: new Date(spec.atIso), allowWhileIdle: true },
              smallIcon: 'ic_stat_truespend',
              extra: {
                actionTab: spec.actionTab,
                slot: spec.slot,
                topicKey: spec.topicKey,
                dateKey: spec.dateKey,
                pillar: spec.pillar,
                priority: spec.priority,
              },
            })),
          });
        }

        // Remember today's scheduled topics so tomorrow's re-sync avoids repeating them
        const todayScheduled = specs
          .filter((s) => s.dateKey === todayKey)
          .map((s) => ({ topicKey: s.topicKey, dateKey: s.dateKey }));
        recordDeliveredOrPastTopicKeys(todayScheduled);

        lastAndroidSyncHashRef.current = syncHash;
        setLastNativeSyncCount(specs.length);
      } catch (err) {
        console.warn('[useNotifications] Native Android schedule sync skipped:', err);
      }
    },
    [isNative, ensureAndroidChannels]
  );

  /** Called by Dashboard when financial KPIs/budgets/subscriptions/goals refresh. */
  const syncFinancialSnapshot = useCallback(
    (snapshot: PulseSnapshotInput) => {
      lastSnapshotRef.current = snapshot;
      setLatestSnapshot(snapshot);
      if (isNative) {
        void syncAndroidSchedule(snapshot, preferences);
      }
    },
    [isNative, preferences, syncAndroidSchedule]
  );

  // Re-sync native Android schedule whenever preferences change
  useEffect(() => {
    if (isNative && lastSnapshotRef.current) {
      void syncAndroidSchedule(lastSnapshotRef.current, preferences, true);
    }
  }, [isNative, preferences, syncAndroidSchedule]);

  // Purge legacy repeating Android alarms immediately on app open when native & notifications disabled
  useEffect(() => {
    if (!isNative || !token) return;
    if (!preferences.enabled) {
      void purgeAllPendingAndroidLocalNotifications();
    }
  }, [isNative, token, preferences.enabled]);

  /** Read-only 3-day preview of Morning / Midday / Afternoon rotating notifications for Settings UI. */
  const schedulePreview: DaySlotPreview[] = useMemo(() => {
    const snap: PulseSnapshotInput = latestSnapshot ?? {
      now: new Date(),
      dateKey: new Date().toISOString().slice(0, 10),
    };
    const todayKey = snap.dateKey ?? new Date().toISOString().slice(0, 10);
    const recentTopicKeys = getRecentTopicKeysForRotation(todayKey);
    return buildMultiDaySlotPreview(snap, preferences, recentTopicKeys, 3);
  }, [latestSnapshot, preferences]);

  const updatePreferences = useCallback(
    async (
      updates: Partial<NotificationPreferences> & {
        smartRules?: Partial<NotificationSmartRules>;
      }
    ) => {
      if (!token) return;
      setError(null);

      const mergedSmartRules = updates.smartRules
        ? normalizeSmartRules({
            ...preferences.smartRules,
            ...updates.smartRules,
            slots: {
              morning: {
                ...preferences.smartRules.slots.morning,
                ...(updates.smartRules.slots?.morning || {}),
              },
              midday: {
                ...preferences.smartRules.slots.midday,
                ...(updates.smartRules.slots?.midday || {}),
              },
              afternoon: {
                ...preferences.smartRules.slots.afternoon,
                ...(updates.smartRules.slots?.afternoon || {}),
              },
            },
            topics: {
              ...preferences.smartRules.topics,
              ...(updates.smartRules.topics || {}),
            },
          })
        : preferences.smartRules;

      const optimistic: NotificationPreferences = {
        ...preferences,
        ...updates,
        smartRules: mergedSmartRules,
        deliveryTime: mergedSmartRules.slots.morning.time,
        eveningWrapEnabled: mergedSmartRules.slots.afternoon.enabled,
        eveningWrapTime: mergedSmartRules.slots.afternoon.time,
      };
      setPreferences(optimistic);

      try {
        const saved = await apiClient.put<any>(
          '/api/notifications/preferences',
          {
            ...updates,
            smartRules: mergedSmartRules,
            deliveryTime: mergedSmartRules.slots.morning.time,
            eveningWrapEnabled: mergedSmartRules.slots.afternoon.enabled,
            eveningWrapTime: mergedSmartRules.slots.afternoon.time,
            timezone: updates.timezone || optimistic.timezone || getBrowserTimeZone(),
          },
          token
        );
        const normalizedSaved: NotificationPreferences = {
          ...optimistic,
          ...saved,
          smartRules: normalizeSmartRules(saved.smartRules ?? saved.smartRulesJson, {
            deliveryTime: saved.deliveryTime,
            eveningWrapEnabled: saved.eveningWrapEnabled,
            eveningWrapTime: saved.eveningWrapTime,
          }),
        };
        setPreferences(normalizedSaved);
      } catch (err: any) {
        setError(err?.message || 'Failed to save preferences');
        void fetchPreferences();
      }
    },
    [token, preferences, fetchPreferences]
  );

  const subscribeToPush = useCallback(async () => {
    if (!token) return false;
    setLoading(true);
    setError(null);

    try {
      if (isNative) {
        await ensureAndroidChannels();
        let perm = await LocalNotifications.checkPermissions();
        if (perm.display !== 'granted') {
          perm = await LocalNotifications.requestPermissions();
        }
        if (perm.display !== 'granted') {
          setPermissionState('denied');
          setError('Notification permission denied. Allow TrueSpend alerts in Android Settings.');
          return false;
        }
        setPermissionState('granted');
        setIsSubscribed(true);
        await updatePreferences({
          enabled: true,
          timezone: getBrowserTimeZone(),
        });
        return true;
      }

      if (!isSupported) {
        setError('Web Push notifications are not supported by this browser.');
        return false;
      }

      const permission = await Notification.requestPermission();
      setPermissionState(permission as PermissionStateType);

      if (permission !== 'granted') {
        setError('Browser notification permission was blocked.');
        return false;
      }

      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;

      const keyData = await apiClient
        .get<{ publicKey?: string }>('/api/notifications/vapid-public-key', token)
        .catch(() => ({ publicKey: '' }));

      if (keyData.publicKey) {
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(keyData.publicKey) as unknown as BufferSource,
          });
        }

        await apiClient.post('/api/notifications/subscribe', { subscription }, token);
        setIsSubscribed(true);
      }

      await updatePreferences({
        enabled: true,
        timezone: getBrowserTimeZone(),
      });
      return true;
    } catch (err: any) {
      setError(err?.message || 'Failed to enable notifications.');
      return false;
    } finally {
      setLoading(false);
    }
  }, [token, isNative, isSupported, ensureAndroidChannels, updatePreferences]);

  const unsubscribeFromPush = useCallback(async () => {
    if (!token) return false;
    setLoading(true);
    setError(null);

    try {
      if (isNative) {
        await purgeAllPendingAndroidLocalNotifications();
        setLastNativeSyncCount(0);
        setIsSubscribed(false);
        await updatePreferences({ enabled: false });
        return true;
      }

      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        if (reg) {
          const sub = await reg.pushManager.getSubscription();
          if (sub) {
            await apiClient.post(
              '/api/notifications/unsubscribe',
              { endpoint: sub.endpoint },
              token
            );
            await sub.unsubscribe();
          }
        }
      }

      setIsSubscribed(false);
      await updatePreferences({ enabled: false });
      return true;
    } catch (err: any) {
      setError(err?.message || 'Failed to turn off notifications.');
      return false;
    } finally {
      setLoading(false);
    }
  }, [token, isNative, updatePreferences]);

  const sendTestNotification = useCallback(async () => {
    if (!token) return { ok: false, message: 'Sign in required' };
    setIsSendingTest(true);
    setError(null);
    try {
      // Pick today's current slot preview so the test feels authentic and useful
      const todayPreview = schedulePreview[0]?.items.find((item) => item.notification)?.notification;
      const testTitle = todayPreview?.title || 'TrueSpend Daily Alerts Active';
      const testBody =
        todayPreview?.body ||
        'Morning state, midday facts, and afternoon wrap-ups will rotate fresh every day.';

      if (isNative) {
        await ensureAndroidChannels();
        let perm = await LocalNotifications.checkPermissions();
        if (perm.display !== 'granted') {
          perm = await LocalNotifications.requestPermissions();
        }
        if (perm.display === 'granted') {
          await LocalNotifications.schedule({
            notifications: [
              {
                id: Math.floor(390000 + (Date.now() % 9000)),
                title: testTitle,
                body: testBody,
                channelId: 'truespend_morning',
                schedule: { at: new Date(Date.now() + 1500), allowWhileIdle: true },
                smallIcon: 'ic_stat_truespend',
                extra: { actionTab: todayPreview?.actionTab || 'overview' },
              },
            ],
          });
          return { ok: true, message: 'Test notification scheduled on this phone (arrives in ~2s).' };
        }
        return { ok: false, message: 'Android notification permission is blocked.' };
      }

      const data = await apiClient.post<{ pushSentCount?: number }>(
        '/api/notifications/test',
        {},
        token
      );

      // Also display a local browser notification immediately if permission is granted and no server VAPID push was sent
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        (data.pushSentCount ?? 0) === 0
      ) {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js').catch(() => null);
        if (reg && 'showNotification' in reg) {
          await reg.showNotification(testTitle, {
            body: testBody,
            icon: '/icon-192.png',
            badge: '/icon-192.png',
            tag: 'truespend-test',
            data: { actionTab: todayPreview?.actionTab || 'overview', url: '/?tab=overview' },
          });
        } else {
          new Notification(testTitle, { body: testBody, icon: '/icon-192.png' });
        }
        return { ok: true, message: 'Test notification delivered to your browser.' };
      }

      return {
        ok: true,
        message:
          (data.pushSentCount ?? 0) > 0
            ? `Test push delivered to ${data.pushSentCount} device(s).`
            : 'Enable browser notifications above to receive live OS banners.',
      };
    } catch (err: any) {
      const msg = err?.message || 'Could not send test notification.';
      setError(msg);
      return { ok: false, message: msg };
    } finally {
      setIsSendingTest(false);
    }
  }, [token, isNative, ensureAndroidChannels, schedulePreview]);

  return {
    isNative,
    isSupported,
    isSubscribed,
    permissionState,
    preferences,
    schedulePreview,
    loading,
    isSendingTest,
    error,
    lastNativeSyncCount,
    fetchPreferences,
    updatePreferences,
    subscribeToPush,
    unsubscribeFromPush,
    sendTestNotification,
    syncFinancialSnapshot,
  };
}

export type UseNotificationsReturn = ReturnType<typeof useNotifications>;
