import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Eye,
  EyeOff,
  Check,
  LayoutGrid,
  PanelLeft,
  PanelTop,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { THEME_PRESETS, type ThemeId, type ThemePresetMeta } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import {
  createDefaultOverviewLayout,
  isOverviewLayoutCustomized,
  normalizeOverviewLayout,
  type OverviewLayoutConfig,
} from '../../features/dashboard/domain/overviewLayout';
import type { DashboardTab } from '../../types';

interface WorkspacePreferencesMenuProps {
  menuRef: React.RefObject<HTMLDivElement | null>;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  theme: ThemeId;
  resolvedTheme: string;
  activePreset: ThemePresetMeta;
  desktopNavLayout: 'side' | 'top';
  isPrivacyMode: boolean;
  isAdvancedTier: boolean;
  onTogglePrivacy: () => void;
  onSwitchExperienceTier: (next: 'basic' | 'advanced') => Promise<void>;
  onSetTheme: (theme: ThemeId) => void;
  onSetDesktopNavLayout: (layout: 'side' | 'top') => void;
  onSelectTab: (tab: DashboardTab) => void;
}

export const WorkspacePreferencesMenu: React.FC<WorkspacePreferencesMenuProps> = ({
  menuRef,
  isOpen,
  onToggle,
  onClose,
  theme,
  resolvedTheme,
  activePreset,
  desktopNavLayout,
  isPrivacyMode,
  isAdvancedTier,
  onTogglePrivacy,
  onSwitchExperienceTier,
  onSetTheme,
  onSetDesktopNavLayout,
  onSelectTab,
}) => {
  const { user } = useAuth();
  const layoutStorageKey = `truespend_overview_layout_v1_${user?.id || 'default'}`;

  const readStoredLayout = (): OverviewLayoutConfig => {
    try {
      const raw = localStorage.getItem(layoutStorageKey);
      return raw ? normalizeOverviewLayout(JSON.parse(raw)) : createDefaultOverviewLayout();
    } catch {
      return createDefaultOverviewLayout();
    }
  };

  const [overviewLayout, setOverviewLayout] = useState<OverviewLayoutConfig>(() => readStoredLayout());
  const [isCustomizingOverview, setIsCustomizingOverview] = useState(false);

  useEffect(() => {
    setOverviewLayout(readStoredLayout());
  }, [layoutStorageKey]);

  useEffect(() => {
    const handleLayoutChanged = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.layout) {
        setOverviewLayout(normalizeOverviewLayout(detail.layout));
      } else {
        setOverviewLayout(readStoredLayout());
      }
      if (typeof detail?.isCustomizing === 'boolean') {
        setIsCustomizingOverview(detail.isCustomizing);
      }
    };
    window.addEventListener('truespend:overviewLayoutChanged', handleLayoutChanged);
    return () => window.removeEventListener('truespend:overviewLayoutChanged', handleLayoutChanged);
  }, [layoutStorageKey]);

  const isLayoutCustomized = isOverviewLayoutCustomized(overviewLayout);
  const hiddenSectionsCount = overviewLayout.hidden.length;

  const handleCustomizeOverviewLayout = () => {
    onClose();
    if (isCustomizingOverview) {
      window.dispatchEvent(
        new CustomEvent('truespend:customizeOverviewLayout', { detail: { action: 'stop' } }),
      );
      return;
    }
    try {
      sessionStorage.setItem('truespend_pending_customize_layout', '1');
    } catch {}
    onSelectTab('overview');
    window.dispatchEvent(
      new CustomEvent('truespend:customizeOverviewLayout', { detail: { action: 'start' } }),
    );
  };

  const handleResetOverviewLayout = () => {
    const def = createDefaultOverviewLayout();
    try {
      localStorage.setItem(layoutStorageKey, JSON.stringify(def));
    } catch {}
    setOverviewLayout(def);
    window.dispatchEvent(new CustomEvent('truespend:resetOverviewLayout'));
    window.dispatchEvent(
      new CustomEvent('truespend:overviewLayoutChanged', {
        detail: { layout: def, isCustomizing: isCustomizingOverview },
      }),
    );
    window.dispatchEvent(
      new CustomEvent('truespend:toast', {
        detail: { message: 'Overview dashboard layout reset to default.', type: 'info' },
      }),
    );
    onClose();
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        data-testid="workspace-menu-btn"
        aria-label="Open workspace preferences"
        aria-expanded={isOpen}
        onClick={onToggle}
        title={`Workspace: ${activePreset.name} · ${isAdvancedTier ? 'Advanced' : 'Basic'}${
          isPrivacyMode ? ' · Privacy Active' : ''
        }`}
        className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
          isPrivacyMode
            ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60'
            : 'border-gray-200 dark:border-gray-700 bg-gray-50/80 dark:bg-gray-800/80 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-300'
        }`}
      >
        <span
          className="h-2.5 w-2.5 rounded-full border border-black/15 dark:border-white/20 shrink-0"
          style={{ backgroundColor: activePreset.swatches.accent }}
        />
        {isPrivacyMode ? (
          <EyeOff className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
        ) : (
          <SlidersHorizontal className="h-3.5 w-3.5 text-gray-500 dark:text-gray-400 shrink-0" />
        )}
        <span className="hidden xl:inline">{isPrivacyMode ? 'Hidden' : 'Workspace'}</span>
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="absolute right-0 top-full mt-1.5 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-xl py-2 z-50"
          >
            {/* Quick Workspace Toggles */}
            <div className="px-3.5 pb-2.5 space-y-2 border-b border-gray-100 dark:border-gray-800">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Workspace Controls
                </span>
                <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  {isAdvancedTier ? 'Advanced · Free' : 'Basic · Free'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={onTogglePrivacy}
                  aria-pressed={isPrivacyMode}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    isPrivacyMode
                      ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
                      : 'border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/70 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
                  }`}
                >
                  {isPrivacyMode ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>Balances Hidden</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5 text-gray-500 dark:text-gray-400 shrink-0" />
                      <span>Privacy Mode</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const next = isAdvancedTier ? 'basic' : 'advanced';
                    await onSwitchExperienceTier(next);
                    window.dispatchEvent(
                      new CustomEvent('truespend:toast', {
                        detail: {
                          message: `Switched to ${next === 'advanced' ? 'Advanced' : 'Basic'} Mode (Free).`,
                          type: 'info',
                        },
                      })
                    );
                  }}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/70 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-200 text-xs font-medium transition-colors cursor-pointer"
                >
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      isAdvancedTier ? 'bg-indigo-500' : 'bg-emerald-500'
                    }`}
                  />
                  <span>{isAdvancedTier ? 'Switch to Basic' : 'Unlock Advanced'}</span>
                </button>
              </div>

              <div className="hidden md:grid grid-cols-2 gap-1 p-1 rounded-lg bg-gray-100 dark:bg-gray-800/80">
                <button
                  type="button"
                  onClick={() => onSetDesktopNavLayout('side')}
                  className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    desktopNavLayout === 'side'
                      ? 'bg-white dark:bg-gray-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                  }`}
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                  Side Rail
                </button>
                <button
                  type="button"
                  onClick={() => onSetDesktopNavLayout('top')}
                  className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    desktopNavLayout === 'top'
                      ? 'bg-white dark:bg-gray-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                  }`}
                >
                  <PanelTop className="h-3.5 w-3.5" />
                  Top Bar
                </button>
              </div>

              {/* Overview Dashboard Layout Controls */}
              <div className="pt-1.5 border-t border-gray-100 dark:border-gray-800 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-gray-600 dark:text-gray-300 flex items-center gap-1.5">
                    <LayoutGrid className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                    Overview Layout
                  </span>
                  {isLayoutCustomized && (
                    <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                      Custom{hiddenSectionsCount > 0 ? ` · ${hiddenSectionsCount} hidden` : ''}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="customize-overview-layout-btn"
                    onClick={handleCustomizeOverviewLayout}
                    className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      isCustomizingOverview
                        ? 'border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700'
                        : 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/50'
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
                    <span>{isCustomizingOverview ? 'Done Customizing' : 'Customize Layout'}</span>
                  </button>
                  {isLayoutCustomized && (
                    <button
                      type="button"
                      data-testid="reset-overview-layout-btn"
                      onClick={handleResetOverviewLayout}
                      title="Restore default Overview dashboard order"
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/70 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 text-xs font-medium transition-colors cursor-pointer shrink-0"
                    >
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Theme Presets */}
            <div className="px-3.5 pt-2 pb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                Theme · {activePreset.name}
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSelectTab('settings');
                }}
                className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Style Studio
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto ts-scrollbar">
              {THEME_PRESETS.map((preset) => {
                const isSelected =
                  theme === preset.id || (theme === 'system' && resolvedTheme === preset.id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onSetTheme(preset.id as ThemeId);
                      onClose();
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-semibold'
                        : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-4 w-4 rounded-full border border-black/15 dark:border-white/20 shrink-0 flex items-center justify-center"
                        style={{ backgroundColor: preset.swatches.canvas }}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: preset.swatches.accent }}
                        />
                      </span>
                      <div className="truncate">
                        <div className="truncate">{preset.name}</div>
                        <div className="text-[10px] text-gray-500 dark:text-gray-400 font-normal truncate">
                          {preset.tagline}
                        </div>
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
                    )}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
