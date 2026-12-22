import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Search, X } from 'lucide-react';
import { NAV_GROUP_ORDER, type NavItemConfig } from '../../config/navigation';
import { THEME_PRESETS, type ThemeId } from '../../context/ThemeContext';
import { prefetchTabChunk } from '../../lib/tabPrefetch';
import { filterNavItemsByQuery } from '../../shared/design/tokens';
import type { DashboardTab } from '../../types';

interface MobileNavDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  appIconSrc: string;
  activeTab: DashboardTab;
  visibleNavItems: NavItemConfig[];
  resolvedTheme: string;
  onSelectTab: (tab: DashboardTab) => void;
  onSetTheme: (theme: ThemeId) => void;
}

export const MobileNavDrawer: React.FC<MobileNavDrawerProps> = ({
  isOpen,
  onClose,
  appIconSrc,
  activeTab,
  visibleNavItems,
  resolvedTheme,
  onSelectTab,
  onSetTheme,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!isOpen && searchQuery) {
      setSearchQuery('');
    }
  }, [isOpen, searchQuery]);

  const filteredItems = useMemo(
    () => filterNavItemsByQuery(visibleNavItems, searchQuery),
    [visibleNavItems, searchQuery]
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[100] flex md:hidden"
        >
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', bounce: 0.08, duration: 0.28 }}
            className="relative w-72 max-w-[85vw] flex flex-col bg-white dark:bg-gray-900 h-full shadow-2xl border-r border-gray-200 dark:border-gray-800"
          >
            <div className="flex items-center justify-between px-4 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] border-b border-gray-200 dark:border-gray-800">
              <div className="flex items-center gap-2">
                <img src={appIconSrc} alt="TrueSpend" className="h-6 w-6" />
                <span className="font-display font-bold text-base text-gray-900 dark:text-white">
                  Menu
                </span>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={onClose}
                className="p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:hover:bg-gray-800 dark:hover:text-white transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Searchable Workspace Filter */}
            <div className="px-3 py-2.5 border-b border-gray-100 dark:border-gray-800/80">
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && filteredItems.length > 0) {
                      e.preventDefault();
                      onSelectTab(filteredItems[0].id);
                      onClose();
                    } else if (e.key === 'Escape' && searchQuery) {
                      e.stopPropagation();
                      setSearchQuery('');
                    }
                  }}
                  placeholder="Jump to workspace..."
                  aria-label="Filter navigation workspaces"
                  className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/70 pl-8 pr-7 py-1.5 text-xs text-gray-900 dark:text-gray-100 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear workspace search"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <nav aria-label="Mobile workspace navigation" className="flex-1 overflow-y-auto ts-scrollbar py-2 space-y-2">
              {filteredItems.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-gray-500 dark:text-gray-400">
                  No workspaces match &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                NAV_GROUP_ORDER.map((group) => {
                  const groupTabs = filteredItems.filter((item) => item.group === group.id);
                  if (groupTabs.length === 0) return null;
                  return (
                    <div key={group.id}>
                      <div className="px-4 py-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                        {group.label}
                      </div>
                      {groupTabs.map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          aria-current={activeTab === tab.id ? 'page' : undefined}
                          className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm font-medium transition-colors ${
                            activeTab === tab.id
                              ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/20 border-r-2 border-indigo-600 dark:border-indigo-400'
                              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                          }`}
                          onMouseEnter={() => prefetchTabChunk(tab.id)}
                          onFocus={() => prefetchTabChunk(tab.id)}
                          onClick={() => {
                            onSelectTab(tab.id);
                            onClose();
                          }}
                        >
                          <tab.icon
                            className={`h-5 w-5 shrink-0 ${
                              activeTab === tab.id ? 'stroke-[2.5]' : ''
                            }`}
                          />
                          <span className="truncate">{tab.label}</span>
                        </button>
                      ))}
                    </div>
                  );
                })
              )}
            </nav>
            <div className="p-3 border-t border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/50">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Quick Themes (12)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onSelectTab('settings');
                    onClose();
                  }}
                  className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium hover:underline"
                >
                  Style Studio
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                {THEME_PRESETS.map((preset) => {
                  const active = resolvedTheme === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSetTheme(preset.id as ThemeId)}
                      className={`px-1.5 py-1.5 rounded border text-[10px] font-medium truncate transition-colors flex items-center gap-1 ${
                        active
                          ? 'border-indigo-600 dark:border-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                          : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: preset.swatches.accent }}
                      />
                      <span className="truncate">{preset.name.split(' ')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
