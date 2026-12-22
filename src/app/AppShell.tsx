import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import { initGoogleAuth } from '../lib/googleAuth';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { usePrivacy } from '../context/PrivacyContext';
import { DesktopHeaderNav } from '../components/dashboard/DesktopHeaderNav';
import { DesktopSidebarNav } from '../components/dashboard/DesktopSidebarNav';
import { NAV_ITEMS } from '../config/navigation';
import { getOfflineOutbox } from '../lib/offlineOutbox';
import { isTabAvailableForUser } from '../lib/entitlements';
import { isNativePlatform } from '../lib/capacitorBridge';
import type { DashboardTab } from '../types';
import { GlobalUtilityBar } from './navigation/GlobalUtilityBar';
import { MobileNavDrawer } from './navigation/MobileNavDrawer';
import {
  buildTabUrlSearch,
  parseTabFromUrl,
  resolveAccessibleTab,
} from './navigation/tabNavigation';

const Dashboard = lazy(() => import('../components/Dashboard'));

interface AppShellProps {
  appIconSrc: string;
}

export const AppShell: React.FC<AppShellProps> = ({ appIconSrc }) => {
  const { user, switchExperienceTier } = useAuth();
  const { isPrivacyMode, togglePrivacyMode } = usePrivacy();
  const {
    theme,
    resolvedTheme,
    activePreset,
    desktopNavLayout,
    setTheme,
    setDesktopNavLayout,
  } = useTheme();

  const [activeTab, setActiveTab] = useState<DashboardTab>(() => {
    if (typeof window === 'undefined') return 'overview';
    const initialFromUrl = parseTabFromUrl(window.location.search, window.location.hash);
    return resolveAccessibleTab(initialFromUrl, user?.experienceTier, user?.role);
  });
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const [isQuickMenuOpen, setIsQuickMenuOpen] = useState(false);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [pendingReviewCount, setPendingReviewCount] = useState(0);
  const [outboxCount, setOutboxCount] = useState(() => {
    try {
      return getOfflineOutbox().length;
    } catch {
      return 0;
    }
  });

  const themeMenuRef = useRef<HTMLDivElement>(null);
  const quickMenuRef = useRef<HTMLDivElement>(null);

  const visibleNavItems = NAV_ITEMS.filter((item) =>
    isTabAvailableForUser(item.id, user?.experienceTier, user?.role)
  );
  const activeNavMeta = NAV_ITEMS.find((item) => item.id === activeTab);

  // Enforce entitlement/role fallback whenever experience tier or role changes
  useEffect(() => {
    const safeTab = resolveAccessibleTab(activeTab, user?.experienceTier, user?.role);
    if (safeTab !== activeTab) {
      setActiveTab(safeTab);
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: safeTab }));
    }
  }, [activeTab, user?.experienceTier, user?.role]);

  // Keep `?tab=` deep-link query in sync on web without disturbing native Capacitor navigation
  useEffect(() => {
    if (typeof window === 'undefined' || isNativePlatform()) return;
    try {
      const nextSearch = buildTabUrlSearch(window.location.search, activeTab);
      if (nextSearch !== window.location.search) {
        const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
        window.history.replaceState(window.history.state, '', nextUrl);
      }
    } catch {
      // Ignore history restrictions in embedded/sandboxed frames
    }
  }, [activeTab]);

  const handleSelectTab = useCallback(
    (tab: DashboardTab) => {
      const safeTab = resolveAccessibleTab(tab, user?.experienceTier, user?.role);
      setActiveTab(safeTab);
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: safeTab }));
    },
    [user?.experienceTier, user?.role]
  );

  useEffect(() => {
    const cleanup = initGoogleAuth();
    const handleOpen = () => setIsSidebarOpen(true);
    const handleUnreadCount = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (typeof detail === 'number') setUnreadNotifCount(detail);
    };
    const handlePendingReviewCount = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (typeof detail === 'number') setPendingReviewCount(detail);
    };
    const handleOutboxUpdated = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (typeof detail?.count === 'number') {
        setOutboxCount(detail.count);
      } else {
        setOutboxCount(getOfflineOutbox().length);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setIsThemeMenuOpen(false);
      }
      if (quickMenuRef.current && !quickMenuRef.current.contains(e.target as Node)) {
        setIsQuickMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsThemeMenuOpen(false);
        setIsQuickMenuOpen(false);
        setIsSidebarOpen(false);
      }
    };

    window.addEventListener('truespend:openSidebar', handleOpen);
    window.addEventListener('truespend:unreadNotificationsCount', handleUnreadCount);
    window.addEventListener('truespend:pendingReviewCount', handlePendingReviewCount);
    window.addEventListener('truespend:outbox-updated', handleOutboxUpdated);
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      if (cleanup) cleanup();
      window.removeEventListener('truespend:openSidebar', handleOpen);
      window.removeEventListener('truespend:unreadNotificationsCount', handleUnreadCount);
      window.removeEventListener('truespend:pendingReviewCount', handlePendingReviewCount);
      window.removeEventListener('truespend:outbox-updated', handleOutboxUpdated);
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const isChatOnMobile = activeTab === 'chat';
  const isAdvancedTier = user?.experienceTier === 'advanced';

  return (
    <div
      className={`${
        isChatOnMobile ? 'h-dvh overflow-hidden' : 'min-h-screen overflow-x-clip'
      } flex bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100`}
    >
      <a href="#main-content" className="ts-skip-link">
        Skip to main content
      </a>
      {/* Optional Desktop Side Menu Rail */}
      {desktopNavLayout === 'side' && (
        <DesktopSidebarNav
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          appIconSrc={appIconSrc}
          outboxCount={outboxCount}
        />
      )}

      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        {/* Header — Spacious 3-Zone Architecture */}
        <header
          className={`sticky top-0 z-30 shrink-0 border-b border-gray-200 dark:border-gray-800 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md px-3 sm:px-6 lg:px-8 pt-[env(safe-area-inset-top)] flex items-center ${
            isChatOnMobile ? 'hidden sm:flex' : ''
          }`}
        >
          <div className="mx-auto w-full max-w-[1440px] h-14 flex items-center justify-between gap-2 sm:gap-3 min-w-0">
            {/* Zone 1: Brand (Mobile + Top Mode) OR Page Breadcrumb (Side Mode) */}
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1 overflow-hidden">
              <button
                type="button"
                aria-label="Open menu"
                className="md:hidden p-1.5 -ml-1 rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800 transition-colors shrink-0 cursor-pointer"
                onClick={() => setIsSidebarOpen(true)}
              >
                <Menu className="h-5 w-5" />
              </button>

              {desktopNavLayout === 'side' ? (
                <>
                  <div className="flex md:hidden items-center gap-1.5 min-w-0">
                    <img src={appIconSrc} alt="TrueSpend Logo" className="h-6 w-6 shrink-0" />
                    <span className="font-display text-sm font-bold tracking-tight text-gray-900 dark:text-white whitespace-nowrap truncate">
                      TrueSpend
                    </span>
                  </div>

                  <div className="hidden md:flex items-center gap-2 min-w-0 overflow-hidden">
                    {activeNavMeta && (
                      <>
                        <span className="text-xs font-medium text-gray-400 dark:text-gray-500 whitespace-nowrap truncate">
                          {activeNavMeta.groupLabel}
                        </span>
                        <span className="text-gray-300 dark:text-gray-700 shrink-0">/</span>
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-white whitespace-nowrap truncate">
                          <activeNavMeta.icon className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <span className="truncate">{activeNavMeta.label}</span>
                        </span>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSelectTab('overview')}
                  className="flex items-center gap-1.5 sm:gap-2 shrink-0 cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <img src={appIconSrc} alt="TrueSpend Logo" className="h-6 w-6 sm:h-8 sm:w-8 shrink-0" />
                  <span className="font-display text-sm sm:text-lg font-bold tracking-tight text-gray-900 dark:text-white whitespace-nowrap">
                    TrueSpend
                  </span>
                </button>
              )}
            </div>

            {/* Zone 2: Primary Top Menu (Only in Top Mode) */}
            {desktopNavLayout === 'top' && (
              <div className="hidden md:flex items-center justify-center min-w-0 flex-1 px-2">
                <DesktopHeaderNav activeTab={activeTab} onSelectTab={handleSelectTab} />
              </div>
            )}

            {/* Zone 3: Right Global Utility Controls */}
            <GlobalUtilityBar
              quickMenuRef={quickMenuRef}
              themeMenuRef={themeMenuRef}
              isQuickMenuOpen={isQuickMenuOpen}
              isThemeMenuOpen={isThemeMenuOpen}
              onToggleQuickMenu={() => setIsQuickMenuOpen((prev) => !prev)}
              onCloseQuickMenu={() => setIsQuickMenuOpen(false)}
              onToggleThemeMenu={() => setIsThemeMenuOpen((prev) => !prev)}
              onCloseThemeMenu={() => setIsThemeMenuOpen(false)}
              desktopNavLayout={desktopNavLayout}
              isAdvancedTier={isAdvancedTier}
              isPrivacyMode={isPrivacyMode}
              theme={theme}
              resolvedTheme={resolvedTheme}
              activePreset={activePreset}
              outboxCount={outboxCount}
              unreadNotifCount={unreadNotifCount}
              pendingReviewCount={pendingReviewCount}
              onTogglePrivacy={togglePrivacyMode}
              onSwitchExperienceTier={switchExperienceTier}
              onSetTheme={setTheme}
              onSetDesktopNavLayout={setDesktopNavLayout}
              onSelectTab={handleSelectTab}
            />
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className={`flex-1 min-h-0 mx-auto w-full min-w-0 outline-none ${
            isChatOnMobile
              ? 'flex flex-col max-w-6xl p-0 sm:px-6 sm:py-3 lg:px-8'
              : 'max-w-[1440px] p-3 pb-24 sm:p-6 sm:pb-24 md:pb-8 lg:px-8'
          }`}
        >
          <Suspense
            fallback={
              <div className="space-y-6 animate-pulse">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-32 bg-gray-200 dark:bg-gray-800 rounded-xl" />
                  ))}
                </div>
                <div className="grid gap-6 lg:grid-cols-3">
                  <div className="lg:col-span-2 h-96 bg-gray-200 dark:bg-gray-800 rounded-xl" />
                  <div className="h-96 bg-gray-200 dark:bg-gray-800 rounded-xl" />
                </div>
              </div>
            }
          >
            <Dashboard activeTab={activeTab} onTabChange={setActiveTab} />
          </Suspense>
        </main>
      </div>

      {/* Mobile Sidebar Drawer */}
      <MobileNavDrawer
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        appIconSrc={appIconSrc}
        activeTab={activeTab}
        visibleNavItems={visibleNavItems}
        resolvedTheme={resolvedTheme}
        onSelectTab={handleSelectTab}
        onSetTheme={setTheme}
      />
    </div>
  );
};
