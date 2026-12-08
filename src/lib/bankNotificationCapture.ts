import { Capacitor, registerPlugin } from '@capacitor/core';
import { shouldClearNativeSessionOnSync } from './bankNotificationRules';
import {
  setApiAccessToken,
  setNativeSessionReader,
  setStoredNativeRefreshToken,
} from '../services/api/apiClient';

export interface NotificationRule {
  id: string;
  enabled: boolean;
  packageName: string;
  appLabel: string;
  keywords: string[];
  keywordMode: 'ANY' | 'ALL';
  matchFields: ('TITLE' | 'TEXT')[];
  caseSensitive: boolean;
  captureAll?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InstalledNotificationApp {
  packageName: string;
  appName: string;
  icon?: string;
}

export interface CapturedNotificationEvent {
  eventId: string;
  ownerUserId: string;
  ruleIds: string[];
  packageName: string;
  appLabel: string;
  title: string;
  text: string;
  receivedAt: string;
  status: 'PENDING' | 'PROCESSING' | 'SUCCEEDED' | 'RETRYABLE_FAILED' | 'PERMANENT_FAILED';
  attemptCount: number;
  lastErrorCode?: string | null;
  serverTransactionId?: string | null;
}

export interface NativeNotificationPermissionStatus {
  granted: boolean;
  listenerConnected: boolean;
  postNotificationsGranted?: boolean;
  statusNotificationsEnabled?: boolean;
}

export interface NativeAuthSessionSnapshot {
  ownerUserId?: string;
  accessToken?: string;
  refreshToken?: string;
  apiBaseUrl?: string;
}

interface NotificationCapturePlugin {
  isSupported(): Promise<{ supported: boolean }>;
  isAccessGranted(): Promise<NativeNotificationPermissionStatus>;
  getPermissionStatus(): Promise<NativeNotificationPermissionStatus>;
  openNotificationAccessSettings(): Promise<void>;
  openAccessSettings(): Promise<void>;
  getInstalledApps(): Promise<{ apps?: InstalledNotificationApp[] } | InstalledNotificationApp[]>;
  getRules(): Promise<{ rules: NotificationRule[] }>;
  saveRule(options: NotificationRule): Promise<{ rule: NotificationRule }>;
  deleteRule(options: { ruleId: string }): Promise<void>;
  setRuleEnabled(options: { ruleId: string; enabled: boolean }): Promise<void>;
  setAutomationEnabled(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  getAutomationStatus(): Promise<{ enabled: boolean }>;
  setStatusNotificationsEnabled(options: {
    enabled: boolean;
  }): Promise<{ enabled: boolean; postNotificationsGranted?: boolean }>;
  getStatusNotificationsEnabled(): Promise<{
    enabled: boolean;
    postNotificationsGranted?: boolean;
  }>;
  setNativeSession(options: {
    ownerUserId?: string;
    accessToken?: string;
    refreshToken?: string;
    apiBaseUrl?: string;
    clear?: boolean;
  }): Promise<void>;
  getNativeSession(): Promise<NativeAuthSessionSnapshot>;
  getQueueSummary(): Promise<{
    pending: number;
    processing: number;
    succeeded: number;
    retryableFailed: number;
    permanentFailed: number;
  }>;
  getEventHistory(options?: { limit?: number; offset?: number }): Promise<{ events: CapturedNotificationEvent[] }>;
  retryPendingEvents(): Promise<void>;
  clearCompletedHistory(): Promise<void>;
  addListener(
    eventName: 'notificationCaptured',
    listenerFunc: (notification: CapturedNotificationEvent) => void
  ): Promise<{ remove(): Promise<void> }>;
  addListener(
    eventName: 'nativeSessionRefreshed',
    listenerFunc: (session: { accessToken?: string; refreshToken?: string }) => void
  ): Promise<{ remove(): Promise<void> }>;
  setEnabledPackages(options: { packages: string[] }): Promise<{ packages: string[] }>;
  getEnabledPackages(): Promise<{ packages: string[] }>;
  getCapturedNotifications(): Promise<{ notifications: CapturedNotificationEvent[] }>;
  removeCapturedNotification(options: { idempotencyKey: string }): Promise<void>;
}

const NotificationCapture = registerPlugin<NotificationCapturePlugin>('NotificationCapture');

let listenersInitialized = false;

export async function getNativeAuthSession(): Promise<NativeAuthSessionSnapshot | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await NotificationCapture.getNativeSession();
  } catch {
    return null;
  }
}

export async function initBankNotificationCapture(): Promise<void> {
  setNativeSessionReader(getNativeAuthSession);
  if (!Capacitor.isNativePlatform() || listenersInitialized) return;
  listenersInitialized = true;
  try {
    await NotificationCapture.addListener('nativeSessionRefreshed', (session) => {
      if (session?.accessToken) {
        setApiAccessToken(session.accessToken);
      }
      if (session?.refreshToken) {
        setStoredNativeRefreshToken(session.refreshToken);
      }
      if (session?.accessToken) {
        window.dispatchEvent(
          new CustomEvent('auth:refreshed', {
            detail: { token: session.accessToken, fromNative: true },
          })
        );
      }
    });
    await NotificationCapture.addListener('notificationCaptured', (notification) => {
      window.dispatchEvent(
        new CustomEvent('truespend:notification-captured', {
          detail: notification,
        })
      );
    });
  } catch {
    listenersInitialized = false;
  }
}

export async function clearNativeAuthSession(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  setNativeSessionReader(getNativeAuthSession);
  await NotificationCapture.setNativeSession({ clear: true });
}

export async function syncNativeAuthSession(options: {
  ownerUserId?: string;
  accessToken?: string;
  refreshToken?: string | null;
  apiBaseUrl?: string;
  enableAutomation?: boolean;
  clear?: boolean;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  setNativeSessionReader(getNativeAuthSession);
  if (shouldClearNativeSessionOnSync(options)) {
    await NotificationCapture.setNativeSession({ clear: true });
    return;
  }
  const cleanOwnerUserId = options.ownerUserId?.trim();
  if (!cleanOwnerUserId) {
    // Never wipe existing native ownerUserId/tokens on partial cold-boot refreshes.
    return;
  }
  await NotificationCapture.setNativeSession({
    ownerUserId: cleanOwnerUserId,
    accessToken: options.accessToken,
    refreshToken: options.refreshToken || undefined,
    apiBaseUrl: options.apiBaseUrl,
  });
  if (options.enableAutomation) {
    await NotificationCapture.setAutomationEnabled({ enabled: true }).catch(() => {});
  }
}

export const bankNotificationCapture = {
  isSupported: () => NotificationCapture.isSupported(),
  isAccessGranted: () => NotificationCapture.isAccessGranted(),
  getPermissionStatus: () => NotificationCapture.getPermissionStatus(),
  openNotificationAccessSettings: () => NotificationCapture.openNotificationAccessSettings(),
  openAccessSettings: () => NotificationCapture.openAccessSettings(),
  getInstalledApps: async () => {
    const result = await NotificationCapture.getInstalledApps();
    return Array.isArray(result) ? result : (result.apps || []);
  },
  getRules: async () => {
    const result = await NotificationCapture.getRules();
    return result.rules || [];
  },
  saveRule: (rule: NotificationRule) => NotificationCapture.saveRule(rule),
  deleteRule: (ruleId: string) => NotificationCapture.deleteRule({ ruleId }),
  setRuleEnabled: (ruleId: string, enabled: boolean) =>
    NotificationCapture.setRuleEnabled({ ruleId, enabled }),
  setAutomationEnabled: (enabled: boolean) =>
    NotificationCapture.setAutomationEnabled({ enabled }),
  getAutomationStatus: () => NotificationCapture.getAutomationStatus(),
  setStatusNotificationsEnabled: (enabled: boolean) =>
    NotificationCapture.setStatusNotificationsEnabled({ enabled }),
  getStatusNotificationsEnabled: () => NotificationCapture.getStatusNotificationsEnabled(),
  getNativeSession: getNativeAuthSession,
  getQueueSummary: () => NotificationCapture.getQueueSummary(),
  getEventHistory: (limit = 50, offset = 0) =>
    NotificationCapture.getEventHistory({ limit, offset }).then((result) => result.events || []),
  retryPendingEvents: () => NotificationCapture.retryPendingEvents(),
  clearCompletedHistory: () => NotificationCapture.clearCompletedHistory(),
  setEnabledPackages: (packages: string[]) =>
    NotificationCapture.setEnabledPackages({ packages }),
  getEnabledPackages: () => NotificationCapture.getEnabledPackages(),
};
