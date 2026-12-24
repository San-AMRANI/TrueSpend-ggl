/**
 * SettingsNotificationsSection — TrueSpend Pulse Notification Settings Tab
 *
 * Completely rebuilt from scratch for the TrueSpend Pulse system:
 * - Delivery Mode (Instant + Briefings / Briefings Only / Urgent Only)
 * - Morning Briefing & Optional Evening Wrap-Up schedules + Quiet Hours
 * - 4 Smart Alert Pillars with user-customizable thresholds
 * - Android 3-channel native delivery status & Web Push device controls
 * - Single verified test delivery trigger
 *
 * Preserves SettingsVoiceSection and the Bank Notification Auto-Logging Listener shortcut card untouched.
 */

import React, { useState } from 'react';
import {
  Bell,
  CalendarClock,
  ChevronRight,
  Inbox,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { ANDROID_NOTIFICATION_CHANNELS } from '../../../features/notifications/domain/notificationEngine';
import type {
  NotificationDeliveryMode,
  UseNotificationsReturn,
} from '../../../hooks/useNotifications';
import { SettingsVoiceSection } from './SettingsVoiceSection';

export interface SettingsNotificationsSectionProps {
  notifications: UseNotificationsReturn;
  showToast: (msg: string) => void;
  onOpenNotificationListener?: () => void;
}

const DELIVERY_MODES: ReadonlyArray<{
  id: NotificationDeliveryMode;
  label: string;
  description: string;
}> = [
  {
    id: 'instant_and_briefing',
    label: 'Instant + Briefings',
    description: 'Immediate cash guardrails, timely bill reminders, and calm scheduled digests.',
  },
  {
    id: 'briefing_only',
    label: 'Briefings Only',
    description: 'Quiet daytime — delivers your scheduled briefing plus critical guardrails only.',
  },
  {
    id: 'urgent_only',
    label: 'Urgent Only',
    description: 'Silent unless daily safe-to-spend, budget limits, or low cash floors are breached.',
  },
];

export const SettingsNotificationsSection: React.FC<SettingsNotificationsSectionProps> = ({
  notifications,
  showToast,
  onOpenNotificationListener,
}) => {
  const [sendingTest, setSendingTest] = useState(false);
  const [togglingPush, setTogglingPush] = useState(false);

  const {
    supported,
    isNative,
    webPushSupported,
    permission,
    pushSubscribed,
    androidScheduledCount,
    preferences,
    savingPreferences,
    unreadCount,
    toggleMasterEnabled,
    updatePreferences,
    updateSmartRules,
    connectWebPush,
    disconnectWebPush,
    requestPermission,
    sendTestAlert,
  } = notifications;

  const rules = preferences.smartRules;

  const handleToggleMaster = async () => {
    const result = await toggleMasterEnabled();
    showToast(result.message);
  };

  const handleTest = async () => {
    setSendingTest(true);
    try {
      const result = await sendTestAlert();
      showToast(result.message);
    } finally {
      setSendingTest(false);
    }
  };

  const handleToggleWebPush = async () => {
    setTogglingPush(true);
    try {
      if (pushSubscribed) {
        await disconnectWebPush();
        showToast('Browser push disconnected on this device.');
      } else {
        if (permission !== 'granted') {
          const granted = await requestPermission();
          if (!granted) {
            showToast('Browser notification permission was denied.');
            return;
          }
        }
        const ok = await connectWebPush();
        showToast(
          ok
            ? 'Browser push connected on this device.'
            : 'Browser notifications enabled (server VAPID push optional).'
        );
      }
    } finally {
      setTogglingPush(false);
    }
  };

  const deviceStatusText = isNative
    ? permission === 'granted'
      ? `Android native channels active · ${androidScheduledCount} scheduled over next 7d`
      : 'Android notification permission needed'
    : !supported
    ? 'Browser notifications unavailable in this environment'
    : permission === 'denied'
    ? 'Blocked in browser site settings'
    : pushSubscribed
    ? `Web Push connected · ${preferences.subscribedDeviceCount || 1} device(s)`
    : permission === 'granted'
    ? 'Browser alerts allowed · Inbox synced across devices'
    : 'Inbox active · Enable browser permission for background push';

  return (
    <div className="space-y-6">
      {/* Preserved Voice Settings Section */}
      <SettingsVoiceSection showToast={showToast} />

      {/* 1. Pulse Delivery & Schedule */}
      <section className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <h3 className="text-base font-semibold text-gray-900 dark:text-gray-50">
                TrueSpend Pulse Notifications
              </h3>
              {savingPreferences && (
                <span className="text-xs text-gray-400 dark:text-gray-500">Saving…</span>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{deviceStatusText}</p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={preferences.enabled}
            aria-label="Toggle Pulse notifications"
            onClick={() => void handleToggleMaster()}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              preferences.enabled
                ? 'bg-indigo-600 dark:bg-indigo-500'
                : 'bg-gray-200 dark:bg-gray-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                preferences.enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Delivery Mode Selector */}
        <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-800/80">
          <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-2.5">
            Delivery style
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {DELIVERY_MODES.map((mode) => {
              const selected = preferences.deliveryMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => void updatePreferences({ deliveryMode: mode.id })}
                  className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'border-indigo-600 dark:border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/30'
                      : 'border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700 bg-transparent'
                  }`}
                >
                  <div
                    className={`text-xs font-semibold ${
                      selected
                        ? 'text-indigo-700 dark:text-indigo-300'
                        : 'text-gray-900 dark:text-gray-100'
                    }`}
                  >
                    {mode.label}
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                    {mode.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Schedule & Quiet Hours */}
        <div className="px-5 py-4 grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Briefings Schedule */}
          <div className="space-y-3">
            <div className="text-xs font-medium text-gray-700 dark:text-gray-300">
              Calm briefing schedule
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                  Morning briefing
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400">
                  Safe-to-Spend pace, payday countdown & bills due
                </div>
              </div>
              <input
                type="time"
                aria-label="Morning briefing time"
                value={preferences.deliveryTime}
                onChange={(e) => void updatePreferences({ deliveryTime: e.target.value })}
                className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950 text-sm font-mono tabular-nums text-gray-900 dark:text-gray-100"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <input
                  id="pulse-evening-wrap"
                  type="checkbox"
                  checked={preferences.eveningWrapEnabled}
                  onChange={(e) =>
                    void updatePreferences({ eveningWrapEnabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <label
                  htmlFor="pulse-evening-wrap"
                  className="min-w-0 cursor-pointer"
                >
                  <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    Evening wrap-up
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">
                    Quick check-in on today&apos;s spend vs allowance
                  </div>
                </label>
              </div>
              <input
                type="time"
                aria-label="Evening wrap-up time"
                disabled={!preferences.eveningWrapEnabled}
                value={preferences.eveningWrapTime}
                onChange={(e) => void updatePreferences({ eveningWrapTime: e.target.value })}
                className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950 text-sm font-mono tabular-nums text-gray-900 dark:text-gray-100 disabled:opacity-40"
              />
            </div>
          </div>

          {/* Quiet Hours */}
          <div className="space-y-3 md:border-l md:border-gray-100 md:dark:border-gray-800 md:pl-5">
            <div className="text-xs font-medium text-gray-700 dark:text-gray-300">
              Quiet hours ({preferences.timezone})
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
              Suppresses external push alerts overnight while still recording signals in your Pulse Inbox.
            </p>
            <div className="flex items-center gap-3 pt-1">
              <div className="flex-1">
                <label
                  htmlFor="pulse-quiet-start"
                  className="block text-[11px] text-gray-500 dark:text-gray-400 mb-1"
                >
                  From
                </label>
                <input
                  id="pulse-quiet-start"
                  type="time"
                  value={preferences.quietHoursStart}
                  onChange={(e) => void updatePreferences({ quietHoursStart: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950 text-sm font-mono tabular-nums text-gray-900 dark:text-gray-100"
                />
              </div>
              <div className="flex-1">
                <label
                  htmlFor="pulse-quiet-end"
                  className="block text-[11px] text-gray-500 dark:text-gray-400 mb-1"
                >
                  Until
                </label>
                <input
                  id="pulse-quiet-end"
                  type="time"
                  value={preferences.quietHoursEnd}
                  onChange={(e) => void updatePreferences({ quietHoursEnd: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-950 text-sm font-mono tabular-nums text-gray-900 dark:text-gray-100"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Smart Alert Pillars & Custom Thresholds */}
      <section className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-800">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-50">
            Smart alert rules & thresholds
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Only real financial triggers fire alerts — customize the exact thresholds that matter to you.
          </p>
        </div>

        <div className="divide-y divide-gray-100 dark:divide-gray-800/80">
          {/* Pillar 1: Cash & Budget Guardrails */}
          <div className="px-5 py-4 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <ShieldAlert className="h-4 w-4 text-rose-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    Cash & Budget Guardrails
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Daily Safe-to-Spend overruns, category budget warnings, and low liquid cash floors.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Enable Cash and Budget Guardrails"
                checked={rules.pillars.guardrails}
                onChange={(e) =>
                  void updateSmartRules({ pillars: { guardrails: e.target.checked } })
                }
                className="h-4 w-4 mt-1 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
              />
            </div>

            {rules.pillars.guardrails && (
              <div className="pl-7 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex items-center justify-between gap-2 text-xs text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-950/60 px-3 py-2 rounded-lg border border-gray-200/80 dark:border-gray-800">
                  <span>Budget warning at</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={50}
                      max={100}
                      step={5}
                      value={rules.budgetWarningPct}
                      onChange={(e) =>
                        void updateSmartRules({ budgetWarningPct: Number(e.target.value) })
                      }
                      className="w-16 text-right px-2 py-1 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 font-mono tabular-nums text-xs text-gray-900 dark:text-gray-100"
                    />
                    <span className="font-mono text-gray-400">%</span>
                  </div>
                </label>

                <label className="flex items-center justify-between gap-2 text-xs text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-950/60 px-3 py-2 rounded-lg border border-gray-200/80 dark:border-gray-800">
                  <span>Low cash floor</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={500000}
                      step={100}
                      value={rules.lowBalanceThresholdMad}
                      onChange={(e) =>
                        void updateSmartRules({ lowBalanceThresholdMad: Number(e.target.value) })
                      }
                      className="w-20 text-right px-2 py-1 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 font-mono tabular-nums text-xs text-gray-900 dark:text-gray-100"
                    />
                    <span className="font-mono text-gray-400">MAD</span>
                  </div>
                </label>
              </div>
            )}
          </div>

          {/* Pillar 2: Bills, Payday & Debts */}
          <div className="px-5 py-4 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <CalendarClock className="h-4 w-4 text-amber-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    Bills, Payday & Debts
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Upcoming subscription renewals, scheduled payroll arrivals, and aging open balances.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Enable Bills, Payday and Debts reminders"
                checked={rules.pillars.commitments}
                onChange={(e) =>
                  void updateSmartRules({ pillars: { commitments: e.target.checked } })
                }
                className="h-4 w-4 mt-1 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
              />
            </div>

            {rules.pillars.commitments && (
              <div className="pl-7 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex items-center justify-between gap-2 text-xs text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-950/60 px-3 py-2 rounded-lg border border-gray-200/80 dark:border-gray-800">
                  <span>Bill reminder lead</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={1}
                      max={14}
                      value={rules.billLeadDays}
                      onChange={(e) =>
                        void updateSmartRules({ billLeadDays: Number(e.target.value) })
                      }
                      className="w-16 text-right px-2 py-1 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 font-mono tabular-nums text-xs text-gray-900 dark:text-gray-100"
                    />
                    <span className="font-mono text-gray-400">days</span>
                  </div>
                </label>

                <label className="flex items-center justify-between gap-2 text-xs text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-950/60 px-3 py-2 rounded-lg border border-gray-200/80 dark:border-gray-800">
                  <span>Debt follow-up after</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={3}
                      max={60}
                      value={rules.debtReminderDays}
                      onChange={(e) =>
                        void updateSmartRules({ debtReminderDays: Number(e.target.value) })
                      }
                      className="w-16 text-right px-2 py-1 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 font-mono tabular-nums text-xs text-gray-900 dark:text-gray-100"
                    />
                    <span className="font-mono text-gray-400">days</span>
                  </div>
                </label>
              </div>
            )}
          </div>

          {/* Pillar 3: Portfolio & Wealth Milestones */}
          <div className="px-5 py-4 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <TrendingUp className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    Portfolio & Wealth Milestones
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Savings goal milestones (25%, 50%, 75%, 100%) and notable stock or crypto moves.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                aria-label="Enable Portfolio and Wealth Milestones"
                checked={rules.pillars.wealth}
                onChange={(e) =>
                  void updateSmartRules({ pillars: { wealth: e.target.checked } })
                }
                className="h-4 w-4 mt-1 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
              />
            </div>

            {rules.pillars.wealth && (
              <div className="pl-7 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex items-center justify-between gap-2 text-xs text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-950/60 px-3 py-2 rounded-lg border border-gray-200/80 dark:border-gray-800">
                  <span>Position move alert</span>
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-gray-400">±</span>
                    <input
                      type="number"
                      min={2}
                      max={30}
                      value={rules.marketMovePct}
                      onChange={(e) =>
                        void updateSmartRules({ marketMovePct: Number(e.target.value) })
                      }
                      className="w-16 text-right px-2 py-1 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 font-mono tabular-nums text-xs text-gray-900 dark:text-gray-100"
                    />
                    <span className="font-mono text-gray-400">%</span>
                  </div>
                </label>
              </div>
            )}
          </div>

          {/* Pillar 4: Calm Scheduled Briefings */}
          <div className="px-5 py-4 flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <Sparkles className="h-4 w-4 text-indigo-500 mt-0.5 shrink-0" />
              <div>
                <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                  Calm Scheduled Briefings
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  One concise morning cashflow summary instead of scattered trivia notifications.
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              aria-label="Enable Calm Scheduled Briefings"
              checked={rules.pillars.briefings}
              onChange={(e) =>
                void updateSmartRules({ pillars: { briefings: e.target.checked } })
              }
              className="h-4 w-4 mt-1 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
            />
          </div>
        </div>
      </section>

      {/* 3. Device Delivery Channels & Test Verification */}
      <section className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-50">
              {isNative ? 'Android notification channels & test' : 'Device push & test delivery'}
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {isNative
                ? 'Customize sound and vibration per channel anytime in Android App Info → Notifications.'
                : 'Verify end-to-end delivery to your Pulse Inbox and connected browser push endpoints.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('truespend:openNotifications'))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer"
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>Open Inbox{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
            </button>
            <button
              type="button"
              disabled={sendingTest}
              onClick={() => void handleTest()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sendingTest ? 'Sending…' : 'Send Test Alert'}</span>
            </button>
          </div>
        </div>

        {isNative ? (
          <div className="divide-y divide-gray-100 dark:divide-gray-800/80">
            {ANDROID_NOTIFICATION_CHANNELS.map((ch) => (
              <div key={ch.id} className="px-5 py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-medium text-gray-900 dark:text-gray-100">
                    {ch.name}
                  </div>
                  <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                    {ch.description}
                  </div>
                </div>
                <span className="text-[11px] font-mono text-gray-400 dark:text-gray-500 shrink-0">
                  {ch.importance === 4 ? 'High' : ch.importance === 3 ? 'Default' : 'Quiet'}
                </span>
              </div>
            ))}
          </div>
        ) : webPushSupported ? (
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-gray-600 dark:text-gray-400">
              {pushSubscribed
                ? 'This browser is subscribed for background Web Push alerts with instant tab deep-linking.'
                : 'Connect Web Push on this browser to receive urgent guardrails even when the tab is closed.'}
            </div>
            <button
              type="button"
              disabled={togglingPush || permission === 'denied'}
              onClick={() => void handleToggleWebPush()}
              className="px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            >
              {togglingPush
                ? 'Updating…'
                : pushSubscribed
                ? 'Disconnect This Browser'
                : 'Connect Browser Push'}
            </button>
          </div>
        ) : null}
      </section>

      {/* Preserved Bank Notification Auto-Logging Listener Shortcut Card (UNTOUCHED FEATURE) */}
      {onOpenNotificationListener && (
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <Smartphone className="h-4 w-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
            <div className="min-w-0">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                Android Bank Notification Auto-Logging
              </h4>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Configure automatic bank SMS & app notification capture under Automation &amp; Rules.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenNotificationListener}
            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer"
          >
            <span>Open Auto-Logger</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
