import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Download,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldAlert,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Button } from '../../ui/Button';
import {
  getCapacitorApiBaseUrl,
  getPlatformName,
  isNativePlatform,
} from '../../../lib/capacitorBridge';
import {
  bankNotificationCapture,
  getNativeAuthSession,
  syncNativeAuthSession,
  type CapturedNotificationEvent,
  type InstalledNotificationApp,
  type NotificationRule,
} from '../../../lib/bankNotificationCapture';
import { resolveListenerRuleDraft } from '../../../lib/bankNotificationRules';
import { getLatestAndroidApkUrl, type AndroidRelease } from '../../../lib/androidRelease';
import { getStoredNativeRefreshToken } from '../../../services/api/apiClient';

export interface NotificationListenerCardProps {
  user?: { id?: string; uid?: string } | null;
  token: string | null;
  latestAndroidRelease: AndroidRelease | null;
  onDataChange?: () => Promise<void> | void;
  showToast: (msg: string) => void;
}

const PRESET_KEYWORDS = ['Paiement', 'Virement', 'MAD', 'Débit', 'Card', 'Purchase'];

export const NotificationListenerCard: React.FC<NotificationListenerCardProps> = ({
  user,
  token,
  latestAndroidRelease,
  onDataChange,
  showToast,
}) => {
  const isNative = isNativePlatform();
  const [bankNotificationAccess, setBankNotificationAccess] = useState(false);
  const [listenerConnected, setListenerConnected] = useState(false);
  const [notificationAutomationEnabled, setNotificationAutomationEnabled] = useState(true);
  const [postNotificationsGranted, setPostNotificationsGranted] = useState(true);
  const [statusNotificationsEnabled, setStatusNotificationsEnabled] = useState(true);
  const [captureAllAlerts, setCaptureAllAlerts] = useState(false);
  const [bankNotificationSelectedApp, setBankNotificationSelectedApp] = useState('');
  const [bankNotificationManualPackage, setBankNotificationManualPackage] = useState('');
  const [appFilterQuery, setAppFilterQuery] = useState('');
  const [bankNotificationKeywords, setBankNotificationKeywords] = useState('');
  const [bankNotificationMode, setBankNotificationMode] = useState<'ANY' | 'ALL'>('ANY');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [notificationApps, setNotificationApps] = useState<InstalledNotificationApp[]>([]);
  const [notificationAppsLoading, setNotificationAppsLoading] = useState(false);
  const [notificationAppsError, setNotificationAppsError] = useState<string | null>(null);
  const [notificationRules, setNotificationRules] = useState<NotificationRule[]>([]);
  const [rulesLoading, setRulesLoading] = useState(false);
  const [rulesLoadError, setRulesLoadError] = useState<string | null>(null);
  const [ruleFormError, setRuleFormError] = useState<string | null>(null);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [nativeOwnerUserId, setNativeOwnerUserId] = useState<string>('');
  const [syncingSession, setSyncingSession] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [notificationQueue, setNotificationQueue] = useState({
    pending: 0,
    processing: 0,
    succeeded: 0,
    retryableFailed: 0,
    permanentFailed: 0,
  });
  const [notificationEvents, setNotificationEvents] = useState<CapturedNotificationEvent[]>([]);

  const activeUserId = (user?.id || user?.uid || '').trim();

  const reloadRules = React.useCallback(async () => {
    if (!isNative) return;
    setRulesLoading(true);
    setRulesLoadError(null);
    try {
      const rules = await bankNotificationCapture.getRules();
      setNotificationRules(Array.isArray(rules) ? rules : []);
    } catch (error) {
      setRulesLoadError(
        error instanceof Error ? error.message : 'Unable to load saved bank listener rules.'
      );
    } finally {
      setRulesLoading(false);
    }
  }, [isNative]);

  useEffect(() => {
    if (!isNative) return;
    let cancelled = false;
    const refreshQueueAndHistory = () => {
      bankNotificationCapture
        .getQueueSummary()
        .then((summary) => {
          if (!cancelled) setNotificationQueue(summary);
        })
        .catch(() => {});
      bankNotificationCapture
        .getEventHistory(8, 0)
        .then((events) => {
          if (!cancelled) setNotificationEvents(events);
        })
        .catch(() => {});
    };
    const ensureSessionThenLoad = async () => {
      try {
        const snap = await getNativeAuthSession();
        const currentNativeOwner = snap?.ownerUserId?.trim() || '';
        if (!cancelled) setNativeOwnerUserId(currentNativeOwner);
        if (activeUserId && currentNativeOwner !== activeUserId) {
          await syncNativeAuthSession({
            ownerUserId: activeUserId,
            accessToken: token || undefined,
            refreshToken: getStoredNativeRefreshToken(),
            apiBaseUrl: getCapacitorApiBaseUrl(),
          }).catch(() => {});
          const refreshedSnap = await getNativeAuthSession().catch(() => null);
          if (!cancelled) {
            setNativeOwnerUserId(refreshedSnap?.ownerUserId?.trim() || activeUserId);
          }
        }
      } catch {}
      if (cancelled) return;
      reloadRules();
      refreshQueueAndHistory();
    };
    const loadNativeStatus = () => {
      bankNotificationCapture
        .getPermissionStatus()
        .then((result) => {
          if (cancelled) return;
          setBankNotificationAccess(Boolean(result.granted));
          setListenerConnected(Boolean(result.listenerConnected));
          setPostNotificationsGranted(result.postNotificationsGranted !== false);
          setStatusNotificationsEnabled(result.statusNotificationsEnabled !== false);
        })
        .catch(() => {
          if (cancelled) return;
          setBankNotificationAccess(false);
          setListenerConnected(false);
        });
      bankNotificationCapture
        .getInstalledApps()
        .then((apps) => {
          if (cancelled) return;
          setNotificationApps(apps);
          setNotificationAppsError(
            apps.length === 0 ? 'No launchable apps were returned by Android.' : null
          );
        })
        .catch((error) => {
          if (cancelled) return;
          setNotificationApps([]);
          setNotificationAppsError(
            error instanceof Error ? error.message : 'Unable to query Android apps.'
          );
        });
      bankNotificationCapture
        .getAutomationStatus()
        .then((result) => {
          if (!cancelled) setNotificationAutomationEnabled(Boolean(result.enabled));
        })
        .catch(() => {
          if (!cancelled) setNotificationAutomationEnabled(true);
        });
      void ensureSessionThenLoad();
    };
    const handleNotificationCaptured = (event: Event) => {
      refreshQueueAndHistory();
      const detail = (event as CustomEvent<CapturedNotificationEvent>).detail;
      if (detail?.status === 'SUCCEEDED' && onDataChange) {
        Promise.resolve(onDataChange()).catch(() => {});
      }
    };
    loadNativeStatus();
    window.addEventListener('focus', loadNativeStatus);
    document.addEventListener('resume', loadNativeStatus);
    window.addEventListener('truespend:notification-captured', handleNotificationCaptured);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', loadNativeStatus);
      document.removeEventListener('resume', loadNativeStatus);
      window.removeEventListener('truespend:notification-captured', handleNotificationCaptured);
    };
  }, [isNative, activeUserId, token, onDataChange, reloadRules]);

  const filteredApps = useMemo(() => {
    const q = appFilterQuery.trim().toLowerCase();
    if (!q) return notificationApps;
    return notificationApps.filter(
      (app) =>
        app.appName.toLowerCase().includes(q) ||
        app.packageName.toLowerCase().includes(q)
    );
  }, [notificationApps, appFilterQuery]);

  const activeRulesCount = useMemo(
    () => notificationRules.filter((r) => r.enabled).length,
    [notificationRules]
  );

  const handleAppendKeyword = (keyword: string) => {
    const existing = bankNotificationKeywords
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (existing.some((item) => item.toLowerCase() === keyword.toLowerCase())) return;
    setBankNotificationKeywords([...existing, keyword].join(', '));
  };

  const handleSyncNativeSession = async () => {
    if (!user) {
      setStatusNotice('Sign in to your TrueSpend account first to sync background auto-logging.');
      return;
    }
    setSyncingSession(true);
    try {
      const resolvedOwner = (user.id || user.uid || '').trim();
      await syncNativeAuthSession({
        ownerUserId: resolvedOwner,
        accessToken: token || undefined,
        refreshToken: getStoredNativeRefreshToken(),
        apiBaseUrl: getCapacitorApiBaseUrl(),
        enableAutomation: notificationAutomationEnabled,
      });
      setNativeOwnerUserId(resolvedOwner);
      setRuleFormError(null);
      await reloadRules();
      setStatusNotice('Background listener session synced with your account.');
      showToast('Background listener session synced.');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to sync native session.';
      setStatusNotice(msg);
      showToast(msg);
    } finally {
      setSyncingSession(false);
    }
  };

  const handleToggleStatusNotifications = async () => {
    const next = !statusNotificationsEnabled;
    try {
      if (next && !postNotificationsGranted) {
        const perm = await LocalNotifications.requestPermissions();
        const grantedNow = perm?.display === 'granted';
        setPostNotificationsGranted(grantedNow);
        if (!grantedNow) {
          setStatusNotice('Allow notifications in Android App Settings to receive phone confirmation alerts.');
          return;
        }
      }
      const res = await bankNotificationCapture.setStatusNotificationsEnabled(next);
      setStatusNotificationsEnabled(Boolean(res.enabled));
      if (typeof res.postNotificationsGranted === 'boolean') {
        setPostNotificationsGranted(res.postNotificationsGranted);
      }
      const msg = res.enabled
        ? 'Phone confirmation alerts enabled for bank notifications.'
        : 'Phone confirmation alerts paused.';
      setStatusNotice(msg);
      showToast(msg);
    } catch (error) {
      setStatusNotice(error instanceof Error ? error.message : 'Could not update phone alert setting.');
    }
  };

  const handleToggleMasterCapture = async () => {
    const next = !notificationAutomationEnabled;
    try {
      await bankNotificationCapture.setAutomationEnabled(next);
      setNotificationAutomationEnabled(next);
      const msg = next
        ? 'Notification listener capture enabled.'
        : 'Notification listener capture paused.';
      setStatusNotice(msg);
      showToast(msg);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not update capture state.';
      setStatusNotice(msg);
    }
  };

  const handleRefreshApps = async () => {
    setNotificationAppsLoading(true);
    setNotificationAppsError(null);
    try {
      const apps = await bankNotificationCapture.getInstalledApps();
      setNotificationApps(apps);
      setNotificationAppsError(
        apps.length === 0 ? 'No launchable apps were returned by Android.' : null
      );
      setStatusNotice(
        apps.length === 0
          ? 'No launchable apps were returned. Enter a package name manually below.'
          : `${apps.length} installed apps loaded.`
      );
    } catch (error) {
      setNotificationApps([]);
      const msg = error instanceof Error ? error.message : 'Unable to query Android apps.';
      setNotificationAppsError(msg);
      setStatusNotice(msg);
    } finally {
      setNotificationAppsLoading(false);
    }
  };

  const handleSaveRule = async () => {
    setRuleFormError(null);
    const resolved = resolveListenerRuleDraft({
      selectedAppPackage: bankNotificationSelectedApp,
      manualPackage: bankNotificationManualPackage,
      installedApps: notificationApps,
      keywordsInput: bankNotificationKeywords,
      captureAll: captureAllAlerts,
      keywordMode: bankNotificationMode,
    });
    if ('error' in resolved) {
      setRuleFormError(resolved.error);
      setStatusNotice(resolved.error);
      showToast(resolved.error);
      return;
    }
    if (!activeUserId) {
      const msg = 'Sign in to your TrueSpend account first before adding bank listener rules.';
      setRuleFormError(msg);
      setStatusNotice(msg);
      showToast(msg);
      return;
    }

    const { packageName, appLabel, keywords, keywordMode, captureAll } = resolved.draft;
    setSavingRule(true);
    const now = new Date().toISOString();
    try {
      // Ensure native ownerUserId is bound before saving so SQLite never rejects or hides rules.
      const nativeSnap = await getNativeAuthSession();
      if (!nativeSnap?.ownerUserId || nativeSnap.ownerUserId.trim() !== activeUserId) {
        await syncNativeAuthSession({
          ownerUserId: activeUserId,
          accessToken: token || undefined,
          refreshToken: getStoredNativeRefreshToken(),
          apiBaseUrl: getCapacitorApiBaseUrl(),
          enableAutomation: notificationAutomationEnabled,
        });
        setNativeOwnerUserId(activeUserId);
      }
      await bankNotificationCapture.saveRule({
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `rule-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        enabled: true,
        packageName,
        appLabel,
        keywords,
        keywordMode,
        matchFields: ['TITLE', 'TEXT'],
        caseSensitive: false,
        captureAll,
        createdAt: now,
        updatedAt: now,
      });
      const updatedRules = await bankNotificationCapture.getRules();
      setNotificationRules(Array.isArray(updatedRules) ? updatedRules : []);
      setRulesLoadError(null);
      setBankNotificationSelectedApp('');
      setBankNotificationManualPackage('');
      setBankNotificationKeywords('');
      setCaptureAllAlerts(false);
      setRuleFormError(null);
      setStatusNotice(`Listener rule saved for ${appLabel}.`);
      showToast(`Saved listener rule for ${appLabel}.`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'The notification rule could not be saved.';
      setRuleFormError(msg);
      setStatusNotice(msg);
      showToast(msg);
    } finally {
      setSavingRule(false);
    }
  };

  return (
    <section
      id="notification-listener-card"
      className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 divide-y divide-gray-100 dark:divide-gray-800"
    >
      {/* 1. Header, Live Status & Primary Control */}
      <div className="p-4 sm:p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-2">
            <BellRing className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>Bank Notification Auto-Logging</span>
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed max-w-2xl">
            Opt-in Android notification listener that detects bank alerts matching your rules,
            extracts clean merchant notes, and automatically logs transactions to your account.
          </p>

          {/* Clean Unboxed Status Metadata (Zero-Pill) */}
          {isNative ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs tabular-nums">
              <span
                className={`font-medium inline-flex items-center gap-1 ${
                  bankNotificationAccess
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {bankNotificationAccess ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                )}
                {bankNotificationAccess ? 'Android Access Granted' : 'Android Access Required'}
              </span>
              <span aria-hidden="true" className="text-gray-300 dark:text-gray-700">·</span>
              <span
                className={
                  listenerConnected
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-gray-500 dark:text-gray-400'
                }
              >
                Listener {listenerConnected ? 'Connected' : 'Standby'}
              </span>
              <span aria-hidden="true" className="text-gray-300 dark:text-gray-700">·</span>
              <span
                className={
                  notificationAutomationEnabled
                    ? 'text-gray-700 dark:text-gray-300 font-medium'
                    : 'text-amber-600 dark:text-amber-400 font-medium'
                }
              >
                Capture {notificationAutomationEnabled ? 'Active' : 'Paused'}
              </span>
              <span aria-hidden="true" className="text-gray-300 dark:text-gray-700">·</span>
              <span
                className={
                  statusNotificationsEnabled && postNotificationsGranted
                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                    : 'text-amber-600 dark:text-amber-400 font-medium'
                }
              >
                {!postNotificationsGranted
                  ? 'Phone Alerts Blocked'
                  : statusNotificationsEnabled
                  ? 'Phone Alerts On'
                  : 'Phone Alerts Off'}
              </span>
              <span aria-hidden="true" className="text-gray-300 dark:text-gray-700">·</span>
              <span className="text-gray-500 dark:text-gray-400">
                {activeRulesCount} of {notificationRules.length} rule
                {notificationRules.length === 1 ? '' : 's'} active
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs">
              <span className="font-medium text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                Server Auto-Ingest Ready
              </span>
              <span aria-hidden="true" className="text-gray-300 dark:text-gray-700">·</span>
              <span className="text-gray-500 dark:text-gray-400">
                Runtime: {getPlatformName() === 'web' ? 'Desktop / Web Browser' : getPlatformName()}
              </span>
              <span aria-hidden="true" className="text-gray-300 dark:text-gray-700">·</span>
              <span className="text-gray-500 dark:text-gray-400">
                Device rules managed in Android app
              </span>
            </div>
          )}
        </div>

        {/* Right Primary Control */}
        <div className="shrink-0 flex items-center gap-3 self-stretch sm:self-start">
          {isNative ? (
            !bankNotificationAccess ? (
              <Button
                type="button"
                size="sm"
                onClick={async () => {
                  await bankNotificationCapture.openNotificationAccessSettings();
                  setStatusNotice(
                    'Enable TrueSpend in Android Notification Access, then return here.'
                  );
                }}
                className="w-full sm:w-auto h-11 sm:h-9 px-4 text-xs whitespace-nowrap gap-1.5"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Grant Android Access
              </Button>
            ) : (
              <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
                <span className="text-xs font-medium text-gray-700 dark:text-gray-300 whitespace-nowrap">
                  Auto-Logging
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-label="Toggle bank notification auto-logging capture"
                  aria-checked={notificationAutomationEnabled}
                  onClick={handleToggleMasterCapture}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
                    notificationAutomationEnabled
                      ? 'bg-indigo-600'
                      : 'bg-gray-300 dark:bg-gray-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                      notificationAutomationEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            )
          ) : (
            <a
              href={latestAndroidRelease?.apkUrl || getLatestAndroidApkUrl()}
              download="TrueSpend.apk"
              target="_blank"
              rel="noreferrer"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-11 sm:h-9 px-4 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Get Android App
            </a>
          )}
        </div>
      </div>

      {/* 2. Native Android Full Listener Controls */}
      {isNative ? (
        <>
          {/* Queue Metrics & Quick Action Toolbar */}
          <div className="p-4 sm:p-6 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              <div className="py-1.5">
                <p className="text-xs text-gray-500 dark:text-gray-400">Queued</p>
                <p className="text-lg font-semibold text-gray-900 dark:text-white font-mono tabular-nums mt-0.5">
                  {notificationQueue.pending + notificationQueue.processing}
                </p>
              </div>
              <div className="py-1.5">
                <p className="text-xs text-gray-500 dark:text-gray-400">Auto-Logged</p>
                <p className="text-lg font-semibold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-0.5">
                  {notificationQueue.succeeded}
                </p>
              </div>
              <div className="py-1.5">
                <p className="text-xs text-gray-500 dark:text-gray-400">Retrying</p>
                <p className="text-lg font-semibold text-amber-600 dark:text-amber-400 font-mono tabular-nums mt-0.5">
                  {notificationQueue.retryableFailed}
                </p>
              </div>
              <div className="py-1.5">
                <p className="text-xs text-gray-500 dark:text-gray-400">Ignored / Failed</p>
                <p className="text-lg font-semibold text-gray-700 dark:text-gray-300 font-mono tabular-nums mt-0.5">
                  {notificationQueue.permanentFailed}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 pt-3 border-t border-gray-100 dark:border-gray-800">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  await bankNotificationCapture.openNotificationAccessSettings();
                  setStatusNotice(
                    'In Android Notification Access, ensure TrueSpend is turned on.'
                  );
                }}
                className="h-11 sm:h-9 text-xs whitespace-nowrap gap-1.5 justify-center"
              >
                <Settings2 className="h-3.5 w-3.5 shrink-0" />
                Android Access
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={syncingSession}
                onClick={handleSyncNativeSession}
                className="h-11 sm:h-9 text-xs whitespace-nowrap gap-1.5 justify-center"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                {syncingSession ? 'Syncing...' : 'Sync Auto-Login'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={notificationAppsLoading}
                onClick={handleRefreshApps}
                className="h-11 sm:h-9 text-xs whitespace-nowrap gap-1.5 justify-center"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 shrink-0 ${
                    notificationAppsLoading ? 'animate-spin' : ''
                  }`}
                />
                {notificationAppsLoading ? 'Loading...' : 'Refresh Apps'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleToggleStatusNotifications}
                className="h-11 sm:h-9 text-xs whitespace-nowrap gap-1.5 justify-center"
              >
                <BellRing className="h-3.5 w-3.5 shrink-0" />
                {!postNotificationsGranted
                  ? 'Allow Phone Alerts'
                  : statusNotificationsEnabled
                  ? 'Phone Alerts: On'
                  : 'Phone Alerts: Off'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  await bankNotificationCapture.retryPendingEvents();
                  setNotificationQueue(await bankNotificationCapture.getQueueSummary());
                  setNotificationEvents(await bankNotificationCapture.getEventHistory(8, 0));
                  setStatusNotice('Queued notifications rescheduled for delivery.');
                  showToast('Retry queue triggered.');
                }}
                className="h-11 sm:h-9 text-xs whitespace-nowrap gap-1.5 justify-center"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                Retry Queue
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  await bankNotificationCapture.clearCompletedHistory();
                  setNotificationQueue(await bankNotificationCapture.getQueueSummary());
                  setNotificationEvents(await bankNotificationCapture.getEventHistory(8, 0));
                  setStatusNotice('Completed and failed history cleared.');
                  showToast('Notification history cleared.');
                }}
                className="col-span-2 sm:col-span-1 h-11 sm:h-9 text-xs whitespace-nowrap gap-1.5 justify-center"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                Clear History
              </Button>
            </div>

            {statusNotice && (
              <p
                role="status"
                className="text-xs text-indigo-600 dark:text-indigo-400 font-medium"
              >
                {statusNotice}
              </p>
            )}
          </div>

          {/* Add Listener Rule Form */}
          <div className="p-4 sm:p-6 space-y-4">
            <div>
              <h4 className="text-xs font-semibold text-gray-900 dark:text-white">
                Add App Listener Rule
              </h4>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Choose a bank or payment app and define which notification keywords trigger automatic logging.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Installed App Selector + Optional Quick Filter */}
              <div className="space-y-1.5">
                <label
                  htmlFor="notif-listener-app-select"
                  className="block text-xs font-medium text-gray-700 dark:text-gray-300"
                >
                  Installed Android App
                </label>
                {notificationApps.length > 8 && (
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={appFilterQuery}
                      onChange={(e) => setAppFilterQuery(e.target.value)}
                      placeholder="Filter installed apps..."
                      aria-label="Filter installed Android apps"
                      className="w-full h-10 sm:h-8 pl-8 pr-3 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder:text-gray-400"
                    />
                  </div>
                )}
                <select
                  id="notif-listener-app-select"
                  value={bankNotificationSelectedApp}
                  onChange={(e) => {
                    const packageName = e.target.value;
                    setBankNotificationSelectedApp(packageName);
                    setBankNotificationManualPackage(packageName);
                  }}
                  className="w-full h-11 sm:h-9 px-3 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                >
                  <option value="">
                    Select an installed app ({filteredApps.length})
                  </option>
                  {filteredApps.map((app) => (
                    <option key={app.packageName} value={app.packageName}>
                      {app.appName} ({app.packageName})
                    </option>
                  ))}
                </select>
              </div>

              {/* Manual Package Input */}
              <div className="space-y-1.5">
                <label
                  htmlFor="notif-listener-package-input"
                  className="block text-xs font-medium text-gray-700 dark:text-gray-300"
                >
                  Package Name (Auto-filled or Manual)
                </label>
                <input
                  id="notif-listener-package-input"
                  type="text"
                  value={bankNotificationManualPackage}
                  onChange={(e) => {
                    const nextPkg = e.target.value;
                    setBankNotificationManualPackage(nextPkg);
                    setRuleFormError(null);
                    if (
                      bankNotificationSelectedApp &&
                      nextPkg.trim() !== bankNotificationSelectedApp
                    ) {
                      setBankNotificationSelectedApp('');
                    }
                  }}
                  placeholder="e.g. com.attijariwafabank.lbankalik"
                  className="w-full h-11 sm:h-9 px-3 text-xs font-mono rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder:text-gray-400"
                />
                {notificationAppsError && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    {notificationAppsError} You can enter the exact package name above.
                  </p>
                )}
              </div>

              {/* Keywords Input + Capture All Switch + Quick Presets */}
              <div className="space-y-2 sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="notif-listener-keywords"
                    className="block text-xs font-medium text-gray-700 dark:text-gray-300"
                  >
                    Trigger Keywords (comma-separated, accent-insensitive)
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={captureAllAlerts}
                      onChange={(e) => setCaptureAllAlerts(e.target.checked)}
                      className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Capture every notification from this app (*)</span>
                  </label>
                </div>
                <input
                  id="notif-listener-keywords"
                  type="text"
                  disabled={captureAllAlerts}
                  value={captureAllAlerts ? '* (All notifications from selected app)' : bankNotificationKeywords}
                  onChange={(e) => setBankNotificationKeywords(e.target.value)}
                  placeholder="Paiement, Virement, MAD, Débit"
                  className="w-full h-11 sm:h-9 px-3 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder:text-gray-400 disabled:opacity-60"
                />
                {!captureAllAlerts && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[11px] text-gray-500 dark:text-gray-400 mr-1">
                      Quick add:
                    </span>
                    {PRESET_KEYWORDS.map((kw) => (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => handleAppendKeyword(kw)}
                        className="min-h-[32px] sm:min-h-[28px] px-2.5 py-1 text-[11px] font-medium rounded-md border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        + {kw}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Match Mode Segmented Control & Save CTA */}
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Match Condition
                </span>
                <div className="grid grid-cols-2 p-1 rounded-lg bg-gray-100 dark:bg-gray-800">
                  {(
                    [
                      { id: 'ANY', label: 'Match ANY keyword' },
                      { id: 'ALL', label: 'Match ALL keywords' },
                    ] as const
                  ).map((opt) => {
                    const active = bankNotificationMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setBankNotificationMode(opt.id)}
                        className={`h-9 sm:h-7 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-2xs'
                            : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={savingRule}
                  onClick={handleSaveRule}
                  className="w-full h-11 sm:h-9 text-xs font-semibold whitespace-nowrap"
                >
                  {savingRule ? 'Saving Rule...' : 'Save Listener Rule'}
                </Button>
              </div>
            </div>

            {ruleFormError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{ruleFormError}</span>
              </div>
            )}

            {activeUserId && !nativeOwnerUserId && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                <span>Background session is not yet synced with your account.</span>
                <button
                  type="button"
                  onClick={handleSyncNativeSession}
                  className="font-semibold underline hover:no-underline cursor-pointer"
                >
                  Sync now
                </button>
              </div>
            )}
          </div>

          {/* Active Listener Rules List */}
          <div className="p-4 sm:p-6 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="text-xs font-semibold text-gray-900 dark:text-white">
                Configured Bank Rules ({notificationRules.length})
              </h4>
              <span className="text-[11px] text-gray-500 dark:text-gray-400">
                Matches title and body text
              </span>
            </div>

            {rulesLoadError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
              >
                <span>{rulesLoadError}</span>
                <button
                  type="button"
                  onClick={() => void reloadRules()}
                  className="font-semibold underline hover:no-underline shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {rulesLoading && notificationRules.length === 0 ? (
              <p className="text-xs text-gray-500 dark:text-gray-400 py-2">
                Loading configured bank listener rules...
              </p>
            ) : notificationRules.length === 0 ? (
              <p className="text-xs text-gray-500 dark:text-gray-400 py-2">
                No bank app listener rules configured yet. Select your bank app and keywords above to start auto-logging.
              </p>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-800 border-t border-gray-100 dark:border-gray-800">
                {notificationRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-semibold text-gray-900 dark:text-white truncate">
                          {rule.appLabel}
                        </span>
                        <span aria-hidden="true" className="text-gray-300 dark:text-gray-700">·</span>
                        <span
                          className={
                            rule.enabled
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : 'text-gray-500 dark:text-gray-400'
                          }
                        >
                          {rule.enabled ? 'Active' : 'Paused'}
                        </span>
                        <span aria-hidden="true" className="text-gray-300 dark:text-gray-700">·</span>
                        <span className="text-gray-500 dark:text-gray-400">
                          Match {rule.keywordMode}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 font-mono truncate">
                        {rule.packageName}
                      </p>
                      <p className="text-xs text-gray-600 dark:text-gray-300">
                        Keywords: {Array.isArray(rule.keywords) && rule.keywords.includes('*') ? 'All notifications (*)' : (Array.isArray(rule.keywords) ? rule.keywords : []).join(', ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyRuleId === rule.id}
                        onClick={async () => {
                          setBusyRuleId(rule.id);
                          try {
                            await bankNotificationCapture.setRuleEnabled(rule.id, !rule.enabled);
                            setNotificationRules(await bankNotificationCapture.getRules());
                          } catch (err) {
                            const msg = err instanceof Error ? err.message : 'Could not update listener rule.';
                            setRulesLoadError(msg);
                            showToast(msg);
                          } finally {
                            setBusyRuleId(null);
                          }
                        }}
                        className="flex-1 sm:flex-none h-10 sm:h-8 px-3 text-xs whitespace-nowrap"
                      >
                        {rule.enabled ? 'Pause' : 'Enable'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyRuleId === rule.id}
                        onClick={async () => {
                          setBusyRuleId(rule.id);
                          try {
                            await bankNotificationCapture.deleteRule(rule.id);
                            setNotificationRules(await bankNotificationCapture.getRules());
                            showToast(`Removed rule for ${rule.appLabel}.`);
                          } catch (err) {
                            const msg = err instanceof Error ? err.message : 'Could not remove listener rule.';
                            setRulesLoadError(msg);
                            showToast(msg);
                          } finally {
                            setBusyRuleId(null);
                          }
                        }}
                        className="flex-1 sm:flex-none h-10 sm:h-8 px-3 text-xs whitespace-nowrap text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Captured Notifications Log */}
          <div className="p-4 sm:p-6 space-y-3">
            <h4 className="text-xs font-semibold text-gray-900 dark:text-white">
              Recent Detected Notifications
            </h4>
            {notificationEvents.length === 0 ? (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                No captured bank notifications yet. Matching alerts will appear here as soon as they arrive.
              </p>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-800 border-t border-gray-100 dark:border-gray-800">
                {notificationEvents.map((ev) => (
                  <div
                    key={ev.eventId}
                    className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium text-gray-900 dark:text-gray-100 truncate">
                        {ev.appLabel}
                        {ev.title ? ` · ${ev.title}` : ''}
                      </p>
                      {ev.text && (
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 line-clamp-2 sm:truncate">
                          {ev.text}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 font-mono tabular-nums text-[11px]">
                      {ev.receivedAt && !Number.isNaN(new Date(ev.receivedAt).getTime()) && (
                        <span className="text-gray-400 dark:text-gray-500">
                          {new Date(ev.receivedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                      <span
                        className={`font-semibold ${
                          ev.status === 'SUCCEEDED'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : ev.status === 'PERMANENT_FAILED'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {ev.status === 'SUCCEEDED'
                          ? 'LOGGED'
                          : ev.lastErrorCode
                          ? `${ev.status} (${ev.lastErrorCode})`
                          : ev.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        /* 3. Desktop & Mobile Web Browser View (Always Visible, Responsive 2-Column) */
        <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">
              <Smartphone className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              How Android Auto-Logging Works
            </h4>
            <ol className="space-y-2 text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
              <li>
                <span className="font-semibold text-gray-900 dark:text-white">01.</span> Install the
                TrueSpend Android app and sign in to sync your background session automatically.
              </li>
              <li>
                <span className="font-semibold text-gray-900 dark:text-white">02.</span> Open{' '}
                <strong className="font-medium text-gray-800 dark:text-gray-200">
                  Settings → Payday &amp; Automation
                </strong>{' '}
                on Android and grant Notification Access.
              </li>
              <li>
                <span className="font-semibold text-gray-900 dark:text-white">03.</span> Pick your
                bank apps and trigger keywords — matching alerts are parsed into clean merchant
                transactions automatically.
              </li>
            </ol>
          </div>

          <div className="space-y-3 pt-4 md:pt-0 md:pl-5 border-t md:border-t-0 md:border-l border-gray-100 dark:border-gray-800">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-gray-900 dark:text-white">
                Background Listener &amp; Parser Capabilities
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                Android OS restricts Notification Listener Services to installed native apps. Your
                TrueSpend backend is already active and ready to receive bank captures from your phone.
              </p>
            </div>
            <div className="space-y-1 text-xs text-gray-600 dark:text-gray-400 tabular-nums">
              <p>
                Supported triggers:{' '}
                <span className="font-mono text-gray-800 dark:text-gray-200">
                  {PRESET_KEYWORDS.join(', ')}
                </span>
              </p>
              <p>
                Clean note extraction:{' '}
                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                  Enabled (strips package &amp; amount noise)
                </span>
              </p>
              {latestAndroidRelease && (
                <p>
                  Latest APK:{' '}
                  <span className="font-mono text-gray-800 dark:text-gray-200">
                    {latestAndroidRelease.tagName}
                  </span>
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
