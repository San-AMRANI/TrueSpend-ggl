import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Plus,
  ChevronDown,
  ArrowUpRight,
  ArrowDownRight,
  RefreshCw,
  Calculator,
  Calendar,
  Scale,
} from 'lucide-react';
import type { DashboardTab } from '../../types';

interface QuickActionsMenuProps {
  menuRef: React.RefObject<HTMLDivElement | null>;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  desktopNavLayout: 'side' | 'top';
  isAdvancedTier: boolean;
  onSelectTab: (tab: DashboardTab) => void;
}

export const QuickActionsMenu: React.FC<QuickActionsMenuProps> = ({
  menuRef,
  isOpen,
  onToggle,
  onClose,
  desktopNavLayout,
  isAdvancedTier,
  onSelectTab,
}) => {
  return (
    <div className="relative flex items-center" ref={menuRef}>
      <div className="inline-flex items-center rounded-lg bg-indigo-600 shadow-2xs overflow-hidden">
        <button
          type="button"
          onClick={() => {
            onClose();
            window.dispatchEvent(
              new CustomEvent('truespend:openQuickTransaction', { detail: 'Expense' })
            );
          }}
          title="Quick Log Expense (N)"
          className="inline-flex items-center gap-1.5 pl-2 pr-1.5 sm:pl-2.5 sm:pr-2 py-1.5 text-white text-xs font-semibold hover:bg-indigo-700 transition-colors shrink-0 whitespace-nowrap cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span className={desktopNavLayout === 'top' ? 'hidden xl:inline' : 'hidden sm:inline'}>
            Quick Log
          </span>
        </button>
        <button
          type="button"
          aria-label="Open quick actions menu"
          aria-expanded={isOpen}
          onClick={onToggle}
          className="px-1 sm:px-1.5 py-1.5 text-white/90 hover:text-white hover:bg-indigo-700 border-l border-indigo-500/70 transition-colors cursor-pointer"
          title="Log Income, Transfer, Smart Calculator & Calendar"
        >
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-150 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="absolute right-0 top-full mt-1.5 w-56 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-xl py-1.5 z-50"
          >
            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
              Quick Record
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(
                  new CustomEvent('truespend:openQuickTransaction', { detail: 'Expense' })
                );
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <ArrowUpRight className="h-3.5 w-3.5 text-rose-500" />
                <span>Log Expense</span>
              </span>
              <kbd className="text-[10px] font-mono text-gray-400">N</kbd>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(
                  new CustomEvent('truespend:openQuickTransaction', { detail: 'Income' })
                );
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
            >
              <ArrowDownRight className="h-3.5 w-3.5 text-emerald-500" />
              <span>Log Income</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(
                  new CustomEvent('truespend:openQuickTransaction', { detail: 'Transfer' })
                );
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-blue-500" />
              <span>Transfer Between Wallets</span>
            </button>

            <div className="my-1 border-t border-gray-100 dark:border-gray-800" />
            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
              Tools &amp; Schedule
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(new CustomEvent('truespend:openTemplatesManager'));
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-amber-500" />
              <span>Smart Templates</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(new CustomEvent('truespend:openSmartCalculator'));
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
            >
              <Calculator className="h-3.5 w-3.5 text-indigo-500" />
              <span>Smart Calculator</span>
            </button>
            {isAdvancedTier && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSelectTab('calculators');
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
              >
                <Scale className="h-3.5 w-3.5 text-amber-500" />
                <span>What-If &amp; Tax Simulators</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onSelectTab('calendar');
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
            >
              <Calendar className="h-3.5 w-3.5 text-teal-500" />
              <span>Financial Calendar</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
