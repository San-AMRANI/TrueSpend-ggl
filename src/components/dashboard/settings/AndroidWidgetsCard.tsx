import React, { useCallback, useEffect, useState } from 'react';
import { LayoutGrid, Plus, RefreshCw, Smartphone, Sparkles } from 'lucide-react';
import { Button } from '../../ui/Button';
import { isNativePlatform } from '../../../lib/capacitorBridge';
import {
  ANDROID_WIDGET_DEFINITIONS,
  getAndroidWidgetStatus,
  pinAndroidWidget,
  refreshAndroidWidgets,
  type AndroidWidgetStatus,
  type AndroidWidgetType,
} from '../../../lib/androidWidgets';

export interface AndroidWidgetsCardProps {
  onDataChange?: () => Promise<void> | void;
  showToast: (msg: string) => void;
}

export const AndroidWidgetsCard: React.FC<AndroidWidgetsCardProps> = ({
  onDataChange,
  showToast,
}) => {
  const isNative = isNativePlatform();
  const [status, setStatus] = useState<AndroidWidgetStatus | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pinningId, setPinningId] = useState<AndroidWidgetType | null>(null);

  const loadStatus = useCallback(async () => {
    if (!isNative) return;
    try {
      const next = await getAndroidWidgetStatus();
      setStatus(next);
    } catch {
      setStatus(null);
    }
  }, [isNative]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onDataChange?.();
      await refreshAndroidWidgets();
      await loadStatus();
      showToast('Android widgets refreshed.');
    } catch {
      showToast('Unable to refresh widgets right now.');
    } finally {
      setRefreshing(false);
    }
  };

  const handlePin = async (widgetType: AndroidWidgetType, title: string) => {
    setPinningId(widgetType);
    try {
      const requested = await pinAndroidWidget(widgetType);
      if (requested) {
        showToast(`Follow your One UI prompt to place "${title}" on your home screen.`);
        setTimeout(() => {
          void loadStatus();
        }, 1200);
      } else {
        showToast('Long-press your home screen → Widgets → TrueSpend to add this widget.');
      }
    } catch {
      showToast('Long-press your home screen → Widgets → TrueSpend to add this widget.');
    } finally {
      setPinningId(null);
    }
  };

  const lastSyncedLabel = status?.updatedAtMs
    ? new Date(status.updatedAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'Not synced yet';

  return (
    <section className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 shrink-0">
            <LayoutGrid className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <span>Home Screen Widgets (Android &amp; Galaxy One UI)</span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Pin live safe-to-spend, wallet balances, top category burn, and 1-tap logging cards directly to your S24 home screen.
            </p>
          </div>
        </div>

        {isNative && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={refreshing}
            onClick={handleRefresh}
            className="shrink-0 text-xs flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Syncing…' : 'Sync Widgets'}</span>
          </Button>
        )}
      </div>

      {isNative && status && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-800/50 border border-gray-200/70 dark:border-gray-700/60 rounded-lg px-3 py-2">
          <Smartphone className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>
            Last widget sync: <strong className="text-gray-800 dark:text-gray-200">{lastSyncedLabel}</strong>
          </span>
          <span className="text-gray-300 dark:text-gray-600">•</span>
          <span>Auto-updates hourly &amp; after every logged or bank-captured transaction</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {ANDROID_WIDGET_DEFINITIONS.map((widget) => {
          const pinnedCount = status?.pinnedCounts?.[widget.id] || 0;
          return (
            <div
              key={widget.id}
              className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/50 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-gray-900 dark:text-white">
                      {widget.title}
                    </h4>
                    <span className="inline-block mt-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                      {widget.sizeLabel}
                    </span>
                  </div>
                  {pinnedCount > 0 && (
                    <span className="rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-semibold">
                      {pinnedCount} pinned
                    </span>
                  )}
                </div>

                <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                  {widget.description}
                </p>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {widget.insights.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-2 py-0.5 text-[10px] text-gray-600 dark:text-gray-300"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>

              {isNative ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pinningId === widget.id}
                  onClick={() => handlePin(widget.id, widget.title)}
                  className="w-full text-xs flex items-center justify-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{pinningId === widget.id ? 'Opening One UI…' : 'Add to Home Screen'}</span>
                </Button>
              ) : (
                <div className="flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400 pt-1">
                  <Sparkles className="h-3 w-3 text-emerald-500 shrink-0" />
                  <span>Available in TrueSpend Android APK</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
