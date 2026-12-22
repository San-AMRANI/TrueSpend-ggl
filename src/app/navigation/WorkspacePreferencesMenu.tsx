import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Eye,
  EyeOff,
  Check,
  PanelLeft,
  PanelTop,
  SlidersHorizontal,
} from 'lucide-react';
import { THEME_PRESETS, type ThemeId, type ThemePresetMeta } from '../../context/ThemeContext';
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
  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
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
