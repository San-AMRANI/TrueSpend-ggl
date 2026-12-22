import React from 'react';
import { Bell, CloudOff, Inbox, Search } from 'lucide-react';
import { QuickActionsMenu } from './QuickActionsMenu';
import { WorkspacePreferencesMenu } from './WorkspacePreferencesMenu';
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

      {/* Outbox Counter (only shown when offline queue > 0 in top mode) */}
      {outboxCount > 0 && desktopNavLayout === 'top' && (
        <button
          type="button"
          onClick={() => onSelectTab('settings')}
          title={`${outboxCount} offline transaction(s) queued for sync — open Settings to manage`}
          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 text-xs font-medium transition-colors shrink-0 whitespace-nowrap cursor-pointer"
        >
          <CloudOff className="h-3.5 w-3.5 shrink-0" />
          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono tabular-nums font-bold bg-amber-600 text-white">
            {outboxCount}
          </span>
        </button>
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
