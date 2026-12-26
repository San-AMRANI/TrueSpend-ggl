import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BellOff,
  CalendarClock,
  CheckCircle2,
  Clock,
  Compass,
  Moon,
  Send,
  ShieldAlert,
  Smartphone,
  Sun,
  Sunset,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { SettingsVoiceSection } from './SettingsVoiceSection';
import type { UseNotificationsReturn } from '../../../hooks/useNotifications';
import {
  ANDROID_NOTIFICATION_CHANNELS,
  DAILY_SLOTS,
  SLOT_META,
  isWithinQuietHours,
  type DailySlot,
  type NotificationTopicGroup,
} from '../../../features/notifications/domain/notificationEngine';

interface SettingsNotificationsSectionProps {
  notifications: UseNotificationsReturn;
  onOpenBankAutoLogging?: () => void;
}

const SLOT_ICONS: Record<DailySlot, React.ComponentType<{ className?: string }>> = {
  morning: Sun,
  midday: Compass,
  afternoon: Sunset,
};

const SLOT_ICON_COLORS: Record<DailySlot, string> = {
  morning: 'text-amber-600 dark:text-amber-400',
  midday: 'text-indigo-600 dark:text-indigo-400',
  afternoon: 'text-emerald-600 dark:text-emerald-400',
};

const TOPIC_ROWS: ReadonlyArray<{
  key: NotificationTopicGroup;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: 'spendingState',
    title: 'Spending State & Daily Pace',
    description: 'Safe-to-Spend allowance, liquid cash cushion, burn pace, and daily wrap-ups.',
    icon: Wallet,
  },
  {
    key: 'budgets',
    title: 'Budgets & Top Drivers',
    description: 'Rotating category budget checks, headroom per day, and budget wins.',
    icon: ShieldAlert,
  },
  {
    key: 'billsAndDebts',
    title: 'Bills, Subscriptions & Receivables',
    description: 'Rotating recurring bill facts (never repeating the same bill), upcoming charges, and open debts.',
    icon: CalendarClock,
  },
  {
    key: 'wealthAndGoals',
    title: 'Goals & Portfolio Perspective',
    description: 'Savings goal milestones, deadline pace, and notable portfolio moves.',
    icon: TrendingUp,
  },
];

export const SettingsNotificationsSection: React.FC<SettingsNotificationsSectionProps> = ({
  notifications,
  onOpenBankAutoLogging,
}) => {
  const {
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
    updatePreferences,
    subscribeToPush,
    unsubscribeFromPush,
    sendTestNotification,
  } = notifications;

  const [testBanner, setTestBanner] = useState<{ ok: boolean; message: string } | null>(null);
  const [selectedPreviewDay, setSelectedPreviewDay] = useState<number>(0);

  const rules = preferences.smartRules;

  const handleToggleMaster = async () => {
    setTestBanner(null);
    if (preferences.enabled) {
      await unsubscribeFromPush();
    } else {
      await subscribeToPush();
    }
  };

  const handleSendTest = async () => {
    setTestBanner(null);
    const result = await sendTestNotification();
    setTestBanner(result);
  };

  const updateSlot = (slot: DailySlot, patch: { enabled?: boolean; time?: string }) => {
    void updatePreferences({
      smartRules: {
        ...rules,
        slots: {
          ...rules.slots,
          [slot]: {
            ...rules.slots[slot],
            ...patch,
          },
        },
      },
    });
  };

  const updateTopic = (key: NotificationTopicGroup, next: boolean) => {
    void updatePreferences({
      smartRules: {
        ...rules,
        topics: {
          ...rules.topics,
          [key]: next,
        },
      },
    });
  };

  const updateThreshold = (
    field: 'budgetWarningPct' | 'lowCashFloorMad' | 'billLeadDays' | 'debtFollowUpDays' | 'stockMovePct',
    value: number
  ) => {
    void updatePreferences({
      smartRules: {
        ...rules,
        [field]: value,
      },
    });
  };

  const enabledSlotsCount = useMemo(
    () => DAILY_SLOTS.filter((slot) => rules.slots[slot].enabled).length,
    [rules.slots]
  );

  const activeDayPreview = schedulePreview[selectedPreviewDay] ?? schedulePreview[0] ?? null;

  const statusText = useMemo(() => {
    if (!preferences.enabled) return 'Paused';
    if (permissionState === 'denied') return 'Blocked by OS';
    if (isNative) {
      return lastNativeSyncCount > 0
        ? `${lastNativeSyncCount} alerts queued (7d)`
        : 'Android Ready';
    }
    if (isSubscribed) return 'Browser Connected';
    return 'Active';
  }, [preferences.enabled, permissionState, isNative, isSubscribed, lastNativeSyncCount]);

  return (
    <div className="space-y-6">
      {/* 1. Master Control & Delivery Status */}
      <section className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              {preferences.enabled ? <Bell className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h2 className="text-base font-semibold text-gray-900 dark:text-white tracking-tight">
                  Daily Financial Notifications
                </h2>
                <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                  · {statusText}
                </span>
              </div>
              <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                Direct OS notifications up to {enabledSlotsCount}x per day—classified for Morning,
                Midday, and Afternoon—rotating fresh insights from your real numbers without
                repeating the same item.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleSendTest}
              disabled={isSendingTest}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {isSendingTest ? 'Sending…' : 'Send Test'}
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={preferences.enabled}
              aria-label="Enable Daily Financial Notifications"
              onClick={handleToggleMaster}
              disabled={loading || (!isSupported && !isNative)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                preferences.enabled ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                  preferences.enabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Permission / Error / Test Feedback */}
        {permissionState === 'denied' && (
          <div className="mt-4 flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {isNative
                ? 'Android notification permission is currently blocked. Enable TrueSpend notifications in Android Settings → Apps → TrueSpend.'
                : 'Browser notifications are blocked for this site. Allow notifications in your browser site settings and toggle back on.'}
            </span>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2.5 p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {testBanner && (
          <div
            className={`mt-4 flex items-start gap-2.5 p-3 rounded-lg border text-xs ${
              testBanner.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
                : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300'
            }`}
          >
            {testBanner.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{testBanner.message}</span>
          </div>
        )}
      </section>

      {/* 2. Daily 3-Slot Rhythm (Morning · Midday · Afternoon) + Quiet Hours */}
      <section className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Daily 3-Slot Schedule
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Each time of day delivers a different class of insight and rotates across your data
              for 7 days before repeating.
            </p>
          </div>
          <span className="text-xs font-mono text-gray-500 dark:text-gray-400 shrink-0">
            {preferences.timezone}
          </span>
        </div>

        <div className="divide-y divide-gray-100 dark:divide-gray-800">
          {DAILY_SLOTS.map((slot) => {
            const meta = SLOT_META[slot];
            const cfg = rules.slots[slot];
            const Icon = SLOT_ICONS[slot];
            const inQuietHours =
              cfg.enabled &&
              isWithinQuietHours(cfg.time, preferences.quietHoursStart, preferences.quietHoursEnd);

            return (
              <div
                key={slot}
                className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${SLOT_ICON_COLORS[slot]}`} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-gray-900 dark:text-white">
                        {meta.label}
                      </span>
                      {inQuietHours && (
                        <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          Inside quiet hours
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {meta.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <input
                    type="time"
                    aria-label={`${meta.label} notification time`}
                    value={cfg.time}
                    disabled={!cfg.enabled}
                    onChange={(e) => {
                      if (e.target.value) updateSlot(slot, { time: e.target.value });
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-xs font-mono tabular-nums text-gray-900 dark:text-white disabled:opacity-40 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    role="switch"
                    aria-checked={cfg.enabled}
                    aria-label={`Enable ${meta.label} notification`}
                    onClick={() => updateSlot(slot, { enabled: !cfg.enabled })}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      cfg.enabled ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                        cfg.enabled ? 'translate-x-4.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>
            );
          })}

          {/* Quiet Hours Row */}
          <div className="px-5 sm:px-6 py-4 bg-gray-50/60 dark:bg-gray-800/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Moon className="w-4 h-4 mt-0.5 text-gray-500 dark:text-gray-400 shrink-0" />
              <div>
                <span className="text-sm font-medium text-gray-900 dark:text-white">
                  Quiet Hours
                </span>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Suppress all OS notifications during your rest window.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <input
                type="time"
                aria-label="Quiet hours start"
                value={preferences.quietHoursStart}
                onChange={(e) => {
                  if (e.target.value) void updatePreferences({ quietHoursStart: e.target.value });
                }}
                className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs font-mono tabular-nums text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <span className="text-xs text-gray-400">to</span>
              <input
                type="time"
                aria-label="Quiet hours end"
                value={preferences.quietHoursEnd}
                onChange={(e) => {
                  if (e.target.value) void updatePreferences({ quietHoursEnd: e.target.value });
                }}
                className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-xs font-mono tabular-nums text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 3. Live 3-Day Rotation Preview (Proves every slot & day is distinct — NOT an inbox) */}
      {activeDayPreview && (
        <section className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                Upcoming Rotation Preview
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Sample of how your Morning, Midday, and Afternoon alerts rotate fresh facts from
                your live numbers.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-0.5 self-start sm:self-auto">
              {schedulePreview.map((day, idx) => (
                <button
                  key={day.dateKey}
                  type="button"
                  onClick={() => setSelectedPreviewDay(idx)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    selectedPreviewDay === idx
                      ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
                  }`}
                >
                  {day.dayLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-gray-100 dark:divide-gray-800">
            {activeDayPreview.items.map((item) => {
              const Icon = SLOT_ICONS[item.slot];
              const meta = SLOT_META[item.slot];
              return (
                <div key={item.slot} className="px-5 sm:px-6 py-3.5 flex items-start gap-3.5">
                  <div className="w-16 shrink-0 pt-0.5">
                    <div className="flex items-center gap-1.5">
                      <Icon className={`w-3.5 h-3.5 ${SLOT_ICON_COLORS[item.slot]}`} />
                      <span className="text-xs font-mono tabular-nums font-medium text-gray-700 dark:text-gray-300">
                        {item.time}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">
                      {meta.shortLabel}
                    </p>
                  </div>

                  <div className="min-w-0 flex-1">
                    {!item.enabled ? (
                      <p className="text-xs text-gray-400 dark:text-gray-500 italic">
                        Slot turned off
                      </p>
                    ) : item.suppressedByQuietHours ? (
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        Skipped during Quiet Hours ({preferences.quietHoursStart}–{preferences.quietHoursEnd})
                      </p>
                    ) : item.notification ? (
                      <>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-sm font-medium text-gray-900 dark:text-white">
                            {item.notification.title}
                          </p>
                          <span className="text-[11px] font-medium text-gray-400 dark:text-gray-500">
                            {item.notification.categoryLabel}
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5 leading-relaxed">
                          {item.notification.body}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        Add budgets, bills, or goals to personalize this slot.
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Topic Mix & Alert Thresholds */}
      <section className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-5 sm:p-6 space-y-5">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
            Topics Included in Rotation
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Choose which financial domains feed your daily Morning, Midday, and Afternoon alerts.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {TOPIC_ROWS.map((topic) => {
            const Icon = topic.icon;
            const enabled = rules.topics[topic.key];
            return (
              <div
                key={topic.key}
                className="flex items-start justify-between gap-3 p-3.5 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/30"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 text-gray-500 dark:text-gray-400 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white">
                      {topic.title}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {topic.description}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`Include ${topic.title}`}
                  onClick={() => updateTopic(topic.key, !enabled)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer mt-0.5 ${
                    enabled ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                      enabled ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>

        <div className="pt-4 border-t border-gray-100 dark:border-gray-800 grid grid-cols-2 sm:grid-cols-5 gap-3">
          <label className="block">
            <span className="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">
              Budget Alert (%)
            </span>
            <input
              type="number"
              min={50}
              max={100}
              value={rules.budgetWarningPct}
              onChange={(e) => updateThreshold('budgetWarningPct', Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-mono tabular-nums text-gray-900 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">
              Cash Floor (MAD)
            </span>
            <input
              type="number"
              min={0}
              step={100}
              value={rules.lowCashFloorMad}
              onChange={(e) => updateThreshold('lowCashFloorMad', Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-mono tabular-nums text-gray-900 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">
              Bill Lead (Days)
            </span>
            <input
              type="number"
              min={1}
              max={14}
              value={rules.billLeadDays}
              onChange={(e) => updateThreshold('billLeadDays', Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-mono tabular-nums text-gray-900 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">
              Debt Follow-Up (d)
            </span>
            <input
              type="number"
              min={1}
              max={90}
              value={rules.debtFollowUpDays}
              onChange={(e) => updateThreshold('debtFollowUpDays', Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-mono tabular-nums text-gray-900 dark:text-white"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">
              Market Move (%)
            </span>
            <input
              type="number"
              min={1}
              max={50}
              value={rules.stockMovePct}
              onChange={(e) => updateThreshold('stockMovePct', Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs font-mono tabular-nums text-gray-900 dark:text-white"
            />
          </label>
        </div>

        {/* Android Notification Channels Summary */}
        {isNative && (
          <div className="pt-4 border-t border-gray-100 dark:border-gray-800">
            <p className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-2">
              Android Notification Channels
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ANDROID_NOTIFICATION_CHANNELS.map((ch) => (
                <div
                  key={ch.id}
                  className="text-xs text-gray-600 dark:text-gray-400 flex items-baseline justify-between gap-2 py-1"
                >
                  <span className="font-medium text-gray-800 dark:text-gray-200">{ch.name}</span>
                  <span className="text-[11px] text-gray-400 truncate">{ch.description}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 5. Preserved Bank Auto-Logger Shortcut (Untouched Separate Feature) */}
      {onOpenBankAutoLogging && (
        <section className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                Android Bank Notification Auto-Logging
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Automatically capture incoming bank & card alerts (CIH, Attijari, BMCE, Barid) into
                transactions. Managed independently from daily financial alerts.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenBankAutoLogging}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors shrink-0 self-start sm:self-center cursor-pointer"
          >
            Configure Listener
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {/* 6. Preserved SPEX Voice Settings */}
      <SettingsVoiceSection />
    </div>
  );
};
