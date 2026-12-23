import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  GripVertical,
  LayoutGrid,
  Minimize2,
  Maximize2,
  RotateCcw,
} from 'lucide-react';
import type {
  OverviewLayoutConfig,
  OverviewSectionId,
} from '../../features/dashboard/domain/overviewLayout';
import {
  getOverviewSectionMeta,
  isOverviewLayoutCustomized,
} from '../../features/dashboard/domain/overviewLayout';

interface OverviewLayoutToolbarProps {
  layout: OverviewLayoutConfig;
  isCustomizing: boolean;
  isCompactDragView: boolean;
  onToggleCustomizing: () => void;
  onToggleCompactDragView: () => void;
  onResetLayout: () => void;
}

export const OverviewLayoutToolbar: React.FC<OverviewLayoutToolbarProps> = ({
  layout,
  isCustomizing,
  isCompactDragView,
  onToggleCustomizing,
  onToggleCompactDragView,
  onResetLayout,
}) => {
  const isCustomized = isOverviewLayoutCustomized(layout);
  const hiddenCount = layout.hidden.length;

  if (!isCustomizing) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          {isCustomized && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/80 dark:border-indigo-800/70 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
              <LayoutGrid className="h-3 w-3" />
              Custom layout active{hiddenCount > 0 ? ` · ${hiddenCount} hidden` : ''}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 ml-auto">
          {isCustomized && (
            <button
              type="button"
              onClick={onResetLayout}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 px-2.5 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-300 transition-colors cursor-pointer"
              title="Restore default dashboard section order"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Layout</span>
            </button>
          )}
          <button
            type="button"
            data-testid="customize-overview-layout-btn"
            onClick={onToggleCustomizing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/40 px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200 transition-colors cursor-pointer shadow-2xs"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>Customize Layout</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="overview-layout-editor-banner"
      className="rounded-xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/80 dark:bg-indigo-950/40 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <div className="h-8 w-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5">
          <GripVertical className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-bold text-indigo-950 dark:text-indigo-100">
            Customizing Dashboard Layout
          </p>
          <p className="text-[11px] text-indigo-800/80 dark:text-indigo-200/80 leading-snug">
            Drag any section by its handle to move it anywhere — or use ↑ / ↓ arrows and Hide/Show. You can also drag the 3 Command Center cards.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleCompactDragView}
          aria-pressed={isCompactDragView}
          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-gray-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 transition-colors cursor-pointer"
          title="Collapse sections into compact bars for faster full-dashboard dragging"
        >
          {isCompactDragView ? (
            <>
              <Maximize2 className="h-3.5 w-3.5" />
              <span>Full Preview</span>
            </>
          ) : (
            <>
              <Minimize2 className="h-3.5 w-3.5" />
              <span>Compact Drag View</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onResetLayout}
          className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 px-2.5 py-1.5 text-xs font-medium text-gray-700 dark:text-gray-200 transition-colors cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset Default</span>
        </button>

        <button
          type="button"
          data-testid="done-customizing-layout-btn"
          onClick={onToggleCustomizing}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer shadow-xs"
        >
          <Check className="h-3.5 w-3.5" />
          <span>Done</span>
        </button>
      </div>
    </div>
  );
};

interface DraggableOverviewSectionProps {
  sectionId: OverviewSectionId;
  index: number;
  total: number;
  isHidden: boolean;
  isCustomizing: boolean;
  isCompactDragView: boolean;
  isDragging: boolean;
  isDragOver: boolean;
  onDragStart: (id: OverviewSectionId) => void;
  onDragOver: (e: React.DragEvent, id: OverviewSectionId) => void;
  onDrop: (id: OverviewSectionId) => void;
  onDragEnd: () => void;
  onMoveUp: (id: OverviewSectionId) => void;
  onMoveDown: (id: OverviewSectionId) => void;
  onToggleHidden: (id: OverviewSectionId) => void;
  children: React.ReactNode;
}

export const DraggableOverviewSection: React.FC<DraggableOverviewSectionProps> = ({
  sectionId,
  index,
  total,
  isHidden,
  isCustomizing,
  isCompactDragView,
  isDragging,
  isDragOver,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onMoveUp,
  onMoveDown,
  onToggleHidden,
  children,
}) => {
  const meta = getOverviewSectionMeta(sectionId);

  if (!isCustomizing) {
    if (isHidden) return null;
    return (
      <div data-overview-section={sectionId} className="min-w-0">
        {children}
      </div>
    );
  }

  return (
    <div
      data-overview-section={sectionId}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', sectionId);
        onDragStart(sectionId);
      }}
      onDragOver={(e) => onDragOver(e, sectionId)}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(sectionId);
      }}
      onDragEnd={onDragEnd}
      className={`rounded-2xl border-2 transition-all min-w-0 ${
        isDragOver
          ? 'border-indigo-500 ring-2 ring-indigo-500/30 bg-indigo-50/30 dark:bg-indigo-950/30'
          : isHidden
            ? 'border-dashed border-gray-300 dark:border-gray-700 bg-gray-100/60 dark:bg-gray-900/50 opacity-75'
            : 'border-dashed border-indigo-200/90 dark:border-indigo-800/70 bg-white/50 dark:bg-gray-900/40'
      } ${isDragging ? 'opacity-45 scale-[0.99]' : ''}`}
    >
      {/* Draggable Section Control Handle Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-gray-50/90 dark:bg-gray-900/90 border-b border-gray-200/80 dark:border-gray-800 rounded-t-2xl cursor-grab active:cursor-grabbing select-none">
        <div className="flex items-center gap-2 min-w-0">
          <GripVertical className="h-4 w-4 text-indigo-500 shrink-0" aria-hidden="true" />
          <span className="inline-flex items-center justify-center min-w-[24px] h-5 px-1.5 rounded-md bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[11px] font-mono font-bold tabular-nums shrink-0">
            #{index + 1}
          </span>
          <div className="min-w-0">
            <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
              {meta.title}
              {isHidden && (
                <span className="ml-2 text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-400">
                  Hidden
                </span>
              )}
            </p>
            {isCompactDragView && (
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                {meta.description}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMoveUp(sectionId)}
            aria-label={`Move ${meta.title} up`}
            title="Move section up"
            className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:border-indigo-400 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMoveDown(sectionId)}
            aria-label={`Move ${meta.title} down`}
            title="Move section down"
            className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:border-indigo-400 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          {meta.allowHide && (
            <button
              type="button"
              onClick={() => onToggleHidden(sectionId)}
              aria-label={isHidden ? `Show ${meta.title}` : `Hide ${meta.title}`}
              title={isHidden ? 'Show section on dashboard' : 'Hide section from dashboard'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                isHidden
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                  : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:text-rose-600 dark:hover:text-rose-400'
              }`}
            >
              {isHidden ? (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  <span>Show</span>
                </>
              ) : (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>Hide</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Live Preview Content (collapsed when Compact Drag View or Hidden) */}
      {!isCompactDragView && !isHidden && (
        <div className="p-2.5 sm:p-3">{children}</div>
      )}
    </div>
  );
};
