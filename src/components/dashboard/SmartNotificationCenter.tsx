/**
 * SmartNotificationCenter — TrueSpend Pulse Inbox Drawer
 *
 * Cross-device, server-persisted financial alert & briefing inbox.
 * Replaces the legacy ephemeral random-fact feed with actionable, stateful controls
 * (Mark Read/Unread, Snooze, Archive, Deep-Link Navigation) and a calm daily pulse strip.
 */

import React, { useEffect, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  Bell,
  Check,
  CheckCheck,
  Clock,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  InboxFilterTab,
  NotificationActionTab,
  NotificationPillar,
  NotificationPriority,
  PulseNotificationItem,
  SnoozePreset,
  UseNotificationsReturn,
} from '../../hooks/useNotifications';
import type { DashboardTab } from '../../types';

interface SmartNotificationCenterProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: UseNotificationsReturn;
  onNavigateTab?: (tab: DashboardTab) => void;
}

const PILLAR_LABELS: Record<NotificationPillar | 'all', string> = {
  all: 'All',
  guardrails: 'Guardrails',
  commitments: 'Commitments',
  wealth: 'Wealth',
  briefings: 'Briefings',
  system: 'System',
};

const PRIORITY_DOT_CLASS: Record<NotificationPriority, string> = {
  urgent: 'bg-rose-500',
  action: 'bg-amber-500',
  win: 'bg-emerald-500',
  info: 'bg-indigo-500',
};

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatMad(value: number): string {
  return `${Math.round(value).toLocaleString('en-US')} MAD`;
}

export const SmartNotificationCenter: React.FC<SmartNotificationCenterProps> = ({
  isOpen,
  onClose,
  notifications,
  onNavigateTab,
}) => {
  const [openSnoozeId, setOpenSnoozeId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setOpenSnoozeId(null);
      void notifications.evaluateNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const {
    items,
    counts,
    briefing,
    activeStatusTab,
    activePillar,
    loadingInbox,
    evaluating,
    isNative,
    setStatusFilter,
    setPillarFilter,
    evaluateNow,
    markRead,
    markUnread,
    snoozeItem,
    unsnoozeItem,
    archiveItem,
    restoreItem,
    markAllRead,
    clearArchived,
  } = notifications;

  const statusTabs: Array<{ id: InboxFilterTab; label: string; count: number }> = [
    { id: 'unread', label: 'Unread', count: counts.unread },
    { id: 'all', label: 'Inbox', count: counts.active },
    { id: 'snoozed', label: 'Snoozed', count: counts.snoozed },
    { id: 'archived', label: 'Archive', count: counts.archived },
  ];

  const pillarOptions: Array<NotificationPillar | 'all'> = [
    'all',
    'guardrails',
    'commitments',
    'wealth',
    'briefings',
  ];

  const handleOpenAction = (item: PulseNotificationItem) => {
    if (item.status === 'unread') {
      void markRead(item.id);
    }
    const targetTab: NotificationActionTab = item.actionTab || 'overview';
    if (onNavigateTab) {
      onNavigateTab(targetTab);
    } else {
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: targetTab }));
      onClose();
    }
  };

  const handleOpenSettings = () => {
    if (onNavigateTab) {
      onNavigateTab('settings');
    } else {
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: 'settings' }));
      onClose();
    }
    // Focus notifications section in Settings on next tick
    window.setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('truespend:openSettingsSection', { detail: 'notifications' })
      );
    }, 60);
  };

  const handleSnooze = (id: string, preset: SnoozePreset) => {
    setOpenSnoozeId(null);
    void snoozeItem(id, preset);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-gray-950/35 dark:bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="TrueSpend Pulse Notification Inbox"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex h-full w-full max-w-[440px] flex-col bg-white dark:bg-gray-950 border-l border-gray-200 dark:border-gray-800 shadow-2xl">
        {/* Header */}
        <header className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-gray-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight text-gray-900 dark:text-gray-50">
                Pulse Inbox
              </h2>
              {counts.unread > 0 && (
                <span className="text-xs font-mono tabular-nums font-semibold text-indigo-600 dark:text-indigo-400">
                  {counts.unread} unread
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate">
              {briefing?.headline || 'Actionable alerts & calm daily cashflow briefings'}
            </p>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void evaluateNow()}
              disabled={evaluating}
              aria-label="Refresh signals"
              title="Re-evaluate live financial signals"
              className="p-2 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-900 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${evaluating ? 'animate-spin' : ''}`} />
            </button>
            {counts.unread > 0 && (
              <button
                type="button"
                onClick={() => void markAllRead()}
                aria-label="Mark all read"
                title="Mark all notifications as read"
                className="p-2 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-900 transition-colors cursor-pointer"
              >
                <CheckCheck className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenSettings}
              aria-label="Notification rules"
              title="Pulse rules & delivery schedule"
              className="p-2 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-900 transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Pulse Inbox"
              className="p-2 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-900 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Calm Today's Pulse Strip */}
        {briefing && (
          <div className="grid grid-cols-3 divide-x divide-gray-200 dark:divide-gray-800 border-b border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/40">
            <div className="px-4 py-2.5">
              <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                Safe today
              </div>
              <div
                className={`text-sm font-semibold font-mono tabular-nums mt-0.5 ${
                  briefing.safeToSpendTodayMad < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-gray-900 dark:text-gray-100'
                }`}
              >
                {formatMad(briefing.safeToSpendTodayMad)}
              </div>
            </div>
            <div className="px-4 py-2.5">
              <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                Next payday
              </div>
              <div className="text-sm font-semibold font-mono tabular-nums text-gray-900 dark:text-gray-100 mt-0.5">
                {briefing.daysUntilPayday === 0 ? 'Today' : `${briefing.daysUntilPayday}d`}
              </div>
            </div>
            <div className="px-4 py-2.5">
              <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                7d renewals
              </div>
              <div className="text-sm font-semibold font-mono tabular-nums text-gray-900 dark:text-gray-100 mt-0.5">
                {briefing.upcomingBillsCount > 0
                  ? `${briefing.upcomingBillsCount} · ${Math.round(briefing.upcomingBillsTotalMad).toLocaleString('en-US')}`
                  : 'None'}
              </div>
            </div>
          </div>
        )}

        {/* Segmented Status Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-gray-200 dark:border-gray-800 space-y-2.5">
          <div
            className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-gray-100 dark:bg-gray-900"
            role="tablist"
            aria-label="Inbox status"
          >
            {statusTabs.map((tab) => {
              const isSelected = activeStatusTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-50 shadow-xs'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-gray-400 dark:text-gray-500">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Quiet Pillar Text Filter */}
          <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-3">
              {pillarOptions.map((pillar) => {
                const selected = activePillar === pillar;
                return (
                  <button
                    key={pillar}
                    type="button"
                    onClick={() => setPillarFilter(pillar)}
                    className={`text-xs pb-1 border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                      selected
                        ? 'border-indigo-600 dark:border-indigo-400 text-gray-900 dark:text-gray-50 font-medium'
                        : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                    }`}
                  >
                    {PILLAR_LABELS[pillar]}
                  </button>
                );
              })}
            </div>

            {activeStatusTab === 'archived' && counts.archived > 0 && (
              <button
                type="button"
                onClick={() => void clearArchived()}
                className="inline-flex items-center gap-1 text-xs text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer pb-1"
              >
                <Trash2 className="h-3 w-3" />
                Clear all
              </button>
            )}
          </div>
        </div>

        {/* Feed List */}
        <div className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800/80">
          {loadingInbox && items.length === 0 ? (
            <div className="p-5 space-y-4">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="space-y-2 animate-pulse">
                  <div className="h-3.5 w-2/3 rounded bg-gray-100 dark:bg-gray-800" />
                  <div className="h-3 w-full rounded bg-gray-100 dark:bg-gray-800" />
                  <div className="h-3 w-1/2 rounded bg-gray-100 dark:bg-gray-800" />
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center px-8 py-16">
              <div className="h-10 w-10 rounded-full border border-gray-200 dark:border-gray-800 flex items-center justify-center text-gray-400 dark:text-gray-500 mb-3">
                <Bell className="h-4 w-4" />
              </div>
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                {activeStatusTab === 'unread'
                  ? 'You are all caught up'
                  : activeStatusTab === 'snoozed'
                  ? 'No snoozed alerts'
                  : activeStatusTab === 'archived'
                  ? 'Archive is empty'
                  : 'All signals are clear'}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-[260px] leading-relaxed">
                {activeStatusTab === 'unread'
                  ? 'New cash guardrails, bill reminders, and daily briefings will appear here automatically.'
                  : 'Adjust thresholds or test delivery anytime in Pulse notification settings.'}
              </p>
              <button
                type="button"
                onClick={handleOpenSettings}
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Configure alert rules
              </button>
            </div>
          ) : (
            items.map((item) => {
              const isUnread = item.status === 'unread';
              const isSnoozed = item.status === 'snoozed';
              const isArchived = item.status === 'archived';
              const snoozeOpen = openSnoozeId === item.id;

              return (
                <article
                  key={item.id}
                  className={`px-5 py-4 transition-colors ${
                    isUnread
                      ? 'bg-indigo-50/25 dark:bg-indigo-950/15'
                      : 'bg-white dark:bg-gray-950'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                        PRIORITY_DOT_CLASS[item.priority] || 'bg-indigo-500'
                      } ${!isUnread ? 'opacity-40' : ''}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3
                          className={`text-sm leading-snug ${
                            isUnread
                              ? 'font-semibold text-gray-900 dark:text-gray-50'
                              : 'font-medium text-gray-700 dark:text-gray-300'
                          }`}
                        >
                          {item.title}
                        </h3>
                        <span className="text-[11px] font-mono tabular-nums text-gray-400 dark:text-gray-500 shrink-0">
                          {formatRelativeTime(item.occurredAt)}
                        </span>
                      </div>

                      <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 font-mono tabular-nums">
                        {PILLAR_LABELS[item.pillar] || 'System'}
                        {item.metricLabel ? ` · ${item.metricLabel}` : ''}
                        {isSnoozed && item.snoozedUntil
                          ? ` · Wakes ${new Date(item.snoozedUntil).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}`
                          : ''}
                      </div>

                      <p className="text-xs text-gray-600 dark:text-gray-400 mt-1.5 leading-relaxed">
                        {item.body}
                      </p>

                      {/* Action Row */}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenAction(item)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 cursor-pointer"
                        >
                          <span>{item.actionLabel || 'Open'}</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>

                        <div className="flex items-center gap-1">
                          {!isArchived && !isSnoozed && (
                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setOpenSnoozeId(snoozeOpen ? null : item.id)}
                                title="Snooze alert"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                              >
                                <Clock className="h-3 w-3" />
                                <span>Snooze</span>
                              </button>

                              {snoozeOpen && (
                                <div className="absolute right-0 bottom-full mb-1 z-20 w-40 rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-lg py-1">
                                  <button
                                    type="button"
                                    onClick={() => handleSnooze(item.id, '2h')}
                                    className="w-full text-left px-3 py-1.5 text-xs text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                                  >
                                    Later today (2h)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSnooze(item.id, 'tomorrow')}
                                    className="w-full text-left px-3 py-1.5 text-xs text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                                  >
                                    Tomorrow 09:00
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSnooze(item.id, 'next_week')}
                                    className="w-full text-left px-3 py-1.5 text-xs text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                                  >
                                    Next week
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          {isSnoozed && (
                            <button
                              type="button"
                              onClick={() => void unsnoozeItem(item.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Wake</span>
                            </button>
                          )}

                          {!isArchived && !isSnoozed && (
                            <button
                              type="button"
                              onClick={() => void (isUnread ? markRead(item.id) : markUnread(item.id))}
                              title={isUnread ? 'Mark as read' : 'Mark as unread'}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                              <span>{isUnread ? 'Read' : 'Unread'}</span>
                            </button>
                          )}

                          {isArchived ? (
                            <button
                              type="button"
                              onClick={() => void restoreItem(item.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Restore</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void archiveItem(item.id)}
                              title="Archive alert"
                              aria-label="Archive alert"
                              className="p-1.5 rounded-md text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Quiet Footer */}
        <footer className="flex items-center justify-between px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-900/40 text-xs text-gray-500 dark:text-gray-400">
          <span>
            {isNative ? 'Synced with Android channels' : 'Synced across Web & Android'}
          </span>
          <button
            type="button"
            onClick={handleOpenSettings}
            className="font-medium text-gray-700 dark:text-gray-200 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
          >
            Notification rules →
          </button>
        </footer>
      </div>
    </div>
  );
};
