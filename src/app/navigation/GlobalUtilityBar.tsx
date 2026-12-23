import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCircle2, CloudOff, Inbox, RefreshCw, Search, WifiOff } from 'lucide-react';
import { QuickActionsMenu } from './QuickActionsMenu';
import { WorkspacePreferencesMenu } from './WorkspacePreferencesMenu';
import { useAuth } from '../../context/AuthContext';
import {
  flushOfflineOutbox,
  getOfflineOutbox,
  type OfflineOutboxItem,
} from '../../lib/offlineOutbox';
import type { ThemeId, ThemePresetMeta } from '../../context/ThemeContext';
import type { DashboardTab } from '../../types';

interface GlobalUtilityBarProps {
  quickMenuRef: React.RefObject<HTMLDivElement | null>;
  themeMenuRef: React.RefObject<HTMLDivElement | null>;
  isQuickMenuOpen: boolean;
  isThemeMenuOpen: boolean;
  onToggleQuickMenu: () => void;
  onCloseQuickMenu: () => void;
  onToggleThemeMenu: () => void;
  onCloseThemeMenu: () => void;
  desktopNavLayout: 'side' | 'top';
  isAdvancedTier: boolean;
  isPrivacyMode: boolean;
  theme: ThemeId;
  resolvedTheme: string;
  activePreset: ThemePresetMeta;
  outboxCount: number;
  unreadNotifCount: number;
  pendingReviewCount?: number;
  onTogglePrivacy: () => void;
  onSwitchExperienceTier: (next: 'basic' | 'advanced') => Promise<void>;
  onSetTheme: (theme: ThemeId) => void;
  onSetDesktopNavLayout: (layout: 'side' | 'top') => void;
  onSelectTab: (tab: DashboardTab) => void;
}

function formatOldestAge(items: OfflineOutboxItem[]): string {
  if (items.length === 0) return 'none';
  let oldestMs = Infinity;
  for (const item of items) {
    const ms = new Date(item.createdAt).getTime();
    if (Number.isFinite(ms) && ms < oldestMs) oldestMs = ms;
  }
  if (!Number.isFinite(oldestMs)) return 'just now';
  const mins = Math.max(0, Math.floor((Date.now() - oldestMs) / 60_000));
  if (mins < 1) return '<1m ago';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export const GlobalUtilityBar: React.FC<GlobalUtilityBarProps> = ({
  quickMenuRef,
  themeMenuRef,
  isQuickMenuOpen,
  isThemeMenuOpen,
  onToggleQuickMenu,
  onCloseQuickMenu,
  onToggleThemeMenu,
  onCloseThemeMenu,
  desktopNavLayout,
  isAdvancedTier,
  isPrivacyMode,
  theme,
  resolvedTheme,
  activePreset,
  outboxCount,
  unreadNotifCount,
  pendingReviewCount = 0,
  onTogglePrivacy,
  onSwitchExperienceTier,
  onSetTheme,
  onSetDesktopNavLayout,
  onSelectTab,
}) => {
  const { token } = useAuth();
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [outboxItems, setOutboxItems] = useState<OfflineOutboxItem[]>(() => getOfflineOutbox());
  const [isSyncPopoverOpen, setIsSyncPopoverOpen] = useState(false);
  const [isRetryingSync, setIsRetryingSync] = useState(false);
  const [syncResultMsg, setSyncResultMsg] = useState<string | null>(null);
  const syncMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const refreshQueue = () => setOutboxItems(getOfflineOutbox());
    const handleOnline = () => {
      setIsOnline(true);
      refreshQueue();
    };
    const handleOffline = () => {
      setIsOnline(false);
      refreshQueue();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('truespend:outbox-updated', refreshQueue);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('truespend:outbox-updated', refreshQueue);
    };
  }, []);

  useEffect(() => {
    if (!isSyncPopoverOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (syncMenuRef.current && !syncMenuRef.current.contains(e.target as Node)) {
        setIsSyncPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isSyncPopoverOpen]);

  const effectivePendingCount = Math.max(outboxCount, outboxItems.length);
  const failedOrConflictCount = outboxItems.filter(
    (i) => i.status === 'failed' || i.status === 'conflict'
  ).length;
  const showSyncIndicator = !isOnline || effectivePendingCount > 0;

  const handleRetrySyncNow = async () => {
    setIsRetryingSync(true);
    setSyncResultMsg(null);
    try {
      const result = await flushOfflineOutbox(token, { forceRetry: true });
      setOutboxItems(getOfflineOutbox());
      if (result.synced > 0) {
        setSyncResultMsg(`Synced ${result.synced} item${result.synced > 1 ? 's' : ''}.`);
        window.dispatchEvent(
          new CustomEvent('truespend:toast', {
            detail: {
              message: `Synced ${result.synced} offline transaction${result.synced > 1 ? 's' : ''}.`,
              type: 'success',
            },
          })
        );
      } else if (result.conflicts > 0 || result.failed > 0) {
        setSyncResultMsg(
          `${result.failed} failed, ${result.conflicts} conflict(s). Check Settings → Data & Mobile.`
        );
      } else {
        setSyncResultMsg('Queue is up to date.');
      }
    } catch {
      setSyncResultMsg('Still offline or unreachable — items stay encrypted locally.');
    } finally {
      setIsRetryingSync(false);
    }
  };

  return (
    <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
      <QuickActionsMenu
        menuRef={quickMenuRef}
        isOpen={isQuickMenuOpen}
        onToggle={onToggleQuickMenu}
        onClose={onCloseQuickMenu}
        desktopNavLayout={desktopNavLayout}
        isAdvancedTier={isAdvancedTier}
        onSelectTab={onSelectTab}
      />

      <WorkspacePreferencesMenu
        menuRef={themeMenuRef}
        isOpen={isThemeMenuOpen}
        onToggle={onToggleThemeMenu}
        onClose={onCloseThemeMenu}
        theme={theme}
        resolvedTheme={resolvedTheme}
        activePreset={activePreset}
        desktopNavLayout={desktopNavLayout}
        isPrivacyMode={isPrivacyMode}
        isAdvancedTier={isAdvancedTier}
        onTogglePrivacy={onTogglePrivacy}
        onSwitchExperienceTier={onSwitchExperienceTier}
        onSetTheme={onSetTheme}
        onSetDesktopNavLayout={onSetDesktopNavLayout}
        onSelectTab={onSelectTab}
      />

      {/* Phase 10.2 — Visible Offline Sync Queue Indicator (all layouts when offline or queued > 0) */}
      {showSyncIndicator && (
        <div className="relative" ref={syncMenuRef}>
          <button
            type="button"
            aria-expanded={isSyncPopoverOpen}
            aria-label={
              !isOnline
                ? `Offline mode (${effectivePendingCount} queued)`
                : `${effectivePendingCount} offline transaction(s) queued for sync`
            }
            onClick={() => {
              setOutboxItems(getOfflineOutbox());
              setIsSyncPopoverOpen((v) => !v);
            }}
            title={
              !isOnline
                ? 'Offline — changes queue locally and sync on reconnect'
                : `${effectivePendingCount} queued transaction(s) waiting to sync`
            }
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-medium transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
              !isOnline || failedOrConflictCount > 0
                ? 'border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200'
                : 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
            }`}
          >
            {!isOnline ? (
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CloudOff className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="hidden xl:inline">{!isOnline ? 'Offline' : 'Sync Queue'}</span>
            {effectivePendingCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums font-bold bg-amber-600 text-white">
                {effectivePendingCount}
              </span>
            )}
          </button>

          {isSyncPopoverOpen && (
            <div className="absolute right-0 top-full mt-1.5 w-72 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-xl p-3.5 z-50 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-gray-100 dark:border-gray-800">
                <span className="font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                  {isOnline ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                  ) : (
                    <WifiOff className="h-3.5 w-3.5 text-rose-500" />
                  )}
                  {isOnline ? 'Online · Outbox Sync' : 'Offline Mode Active'}
                </span>
                <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">
                  {effectivePendingCount} pending
                </span>
              </div>

              <div className="space-y-1 text-[11px] text-gray-600 dark:text-gray-300">
                <div className="flex justify-between">
                  <span>Oldest queued item:</span>
                  <span className="font-mono font-semibold">{formatOldestAge(outboxItems)}</span>
                </div>
                {failedOrConflictCount > 0 && (
                  <div className="flex justify-between text-rose-600 dark:text-rose-400">
                    <span>Needs attention:</span>
                    <span className="font-mono font-semibold">{failedOrConflictCount} item(s)</span>
                  </div>
                )}
              </div>

              {syncResultMsg && (
                <p className="text-[11px] text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/40 rounded-lg px-2.5 py-1.5">
                  {syncResultMsg}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={isRetryingSync || effectivePendingCount === 0}
                  onClick={handleRetrySyncNow}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${isRetryingSync ? 'animate-spin' : ''}`} />
                  {isRetryingSync ? 'Syncing...' : 'Retry Sync Now'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsSyncPopoverOpen(false);
                    onSelectTab('settings');
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 text-[11px] font-medium cursor-pointer"
                >
                  Manage
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Review Inbox Attention Indicator (Roadmap §5.4) */}
      {isAdvancedTier && pendingReviewCount > 0 && (
        <button
          type="button"
          aria-label={`Financial Review Inbox (${pendingReviewCount} pending)`}
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent('truespend:openAccountsSection', { detail: 'review_inbox' })
            )
          }
          title={`${pendingReviewCount} captured item(s) awaiting review`}
          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-200 text-xs font-medium transition-colors shrink-0 whitespace-nowrap cursor-pointer"
        >
          <Inbox className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden 2xl:inline">Review</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums font-bold bg-indigo-600 text-white">
            {pendingReviewCount}
          </span>
        </button>
      )}

      {/* Alerts Bell */}
      <button
        type="button"
        aria-label={`Smart notifications${unreadNotifCount > 0 ? ` (${unreadNotifCount} unread)` : ''}`}
        onClick={() => window.dispatchEvent(new CustomEvent('truespend:openNotifications'))}
        title="Smart Notifications & Financial Insights"
        className="relative inline-flex items-center gap-1 px-1.5 sm:px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/80 dark:bg-gray-800/80 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300 text-xs font-medium transition-colors shrink-0 whitespace-nowrap cursor-pointer"
      >
        <Bell className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
        <span className={`hidden ${desktopNavLayout === 'top' ? '2xl:inline' : 'xl:inline'}`}>
          Alerts
        </span>
        {unreadNotifCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums font-bold bg-indigo-600 text-white">
            {unreadNotifCount}
          </span>
        )}
      </button>

      {/* Search Command Palette Trigger */}
      <button
        type="button"
        aria-label="Open command search"
        onClick={() => window.dispatchEvent(new CustomEvent('truespend:openCommandPalette'))}
        title="Universal Search & Command Palette (⌘K)"
        className="inline-flex items-center gap-1.5 px-1.5 sm:px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/80 dark:bg-gray-800/80 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300 text-xs font-medium transition-colors shrink-0 whitespace-nowrap cursor-pointer"
      >
        <Search className="h-3.5 w-3.5 text-gray-400 shrink-0" />
        <span className="hidden 2xl:inline text-gray-500 dark:text-gray-400">Search</span>
        <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded text-gray-500 dark:text-gray-400">
          ⌘K
        </kbd>
      </button>
    </div>
  );
};
