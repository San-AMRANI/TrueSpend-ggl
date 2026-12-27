import React from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Flame,
  History,
  Layers,
  Plus,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { BudgetHistoryOverview } from '../../../features/budgets/domain/budgetPeriodEngine';
import { AnimatedProgressBar } from '../../ui/MotionPrimitives';

interface BudgetAllocationInsightsPanelProps {
  overview: BudgetHistoryOverview;
  excludeProjectSpend: boolean;
  onToggleScope: (excludeProjects: boolean) => void;
  onJumpToPeriod: (year: number, month: number) => void;
  onQuickSetCap: (category: string, suggestedAmount?: number) => void;
}

const fmtMad = (n: number) =>
  `${Math.round(n).toLocaleString(undefined, { maximumFractionDigits: 0 })} MAD`;

const fmtSignedMad = (n: number) => {
  const rounded = Math.round(n);
  if (rounded === 0) return '0 MAD';
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toLocaleString(undefined, {
    maximumFractionDigits: 0,
  })} MAD`;
};

export const BudgetAllocationInsightsPanel: React.FC<BudgetAllocationInsightsPanelProps> = ({
  overview,
  excludeProjectSpend,
  onToggleScope,
  onJumpToPeriod,
  onQuickSetCap,
}) => {
  const { current, previousDelta, historicalPeriods } = overview;
  const { period } = current;

  const hasOverCap = current.overCapCategories.length > 0;
  const hasPacingAhead = current.pacingAheadCategories.length > 0;
  const hasUnbudgeted = current.unbudgetedCategories.length > 0 && current.unbudgetedSpent > 0;

  return (
    <section
      aria-label="Budget allocation insights"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            Allocation Insights &amp; Period Comparison
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Live pace, Routine vs Combined impact, unbudgeted spend, and historical adherence for{' '}
            <span className="font-medium text-gray-700 dark:text-gray-300">{period.label}</span>
            {period.dateRangeLabel ? ` (${period.dateRangeLabel})` : ''}.
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-gray-500 dark:text-gray-400">
          {current.onTrackCategoryCount}/{current.budgetedCategoryCount} caps on track
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Card 1: Routine Monthly vs Combined Breakdown */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-indigo-500 shrink-0" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                Routine Monthly vs Combined
              </h4>
            </div>
            <button
              type="button"
              onClick={() => onToggleScope(!excludeProjectSpend)}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
            >
              Switch to {excludeProjectSpend ? 'Combined' : 'Routine Monthly'}
            </button>
          </div>

          <div className="space-y-3">
            {/* Routine Living */}
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-gray-700 dark:text-gray-200">
                  Routine Living Spend
                  {excludeProjectSpend && (
                    <span className="ml-1.5 text-[11px] font-normal text-indigo-600 dark:text-indigo-400">
                      (Active View)
                    </span>
                  )}
                </span>
                <span className="font-mono tabular-nums font-semibold text-gray-900 dark:text-gray-100">
                  {fmtMad(current.routineLivingSpent)}
                  {current.livingAllocated > 0 && (
                    <span className="text-gray-500 dark:text-gray-400 font-normal">
                      {' '}· {current.routineLivingPctUsed.toFixed(0)}% of cap
                    </span>
                  )}
                </span>
              </div>
              <AnimatedProgressBar
                trackClassName="h-2 w-full rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden"
                percent={current.livingAllocated > 0 ? Math.min(100, current.routineLivingPctUsed) : 0}
                barClassName={
                  current.routineLivingPctUsed > 100
                    ? 'bg-red-500'
                    : current.routineLivingPctUsed >= 80
                    ? 'bg-amber-500'
                    : 'bg-indigo-600'
                }
              />
            </div>

            {/* Combined Living */}
            <div className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-gray-700 dark:text-gray-200">
                  Combined Spend (incl. Projects)
                  {!excludeProjectSpend && (
                    <span className="ml-1.5 text-[11px] font-normal text-indigo-600 dark:text-indigo-400">
                      (Active View)
                    </span>
                  )}
                </span>
                <span className="font-mono tabular-nums font-semibold text-gray-900 dark:text-gray-100">
                  {fmtMad(current.combinedLivingSpent)}
                  {current.livingAllocated > 0 && (
                    <span className="text-gray-500 dark:text-gray-400 font-normal">
                      {' '}· {current.combinedLivingPctUsed.toFixed(0)}% of cap
                    </span>
                  )}
                </span>
              </div>
              <AnimatedProgressBar
                trackClassName="h-2 w-full rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden"
                percent={current.livingAllocated > 0 ? Math.min(100, current.combinedLivingPctUsed) : 0}
                barClassName={
                  current.combinedLivingPctUsed > 100
                    ? 'bg-red-500'
                    : current.projectExcludedSpent > 0
                    ? 'bg-sky-500'
                    : 'bg-indigo-500'
                }
              />
            </div>
          </div>

          <div className="pt-2.5 border-t border-gray-100 dark:border-gray-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-gray-500 dark:text-gray-400">
              Project / Setup Delta
            </span>
            <span className="font-mono tabular-nums font-semibold text-sky-700 dark:text-sky-400">
              {current.projectExcludedSpent > 0
                ? `+${fmtMad(current.projectExcludedSpent)} (${(
                    current.combinedLivingPctUsed - current.routineLivingPctUsed
                  ).toFixed(1)} pts of living cap)`
                : '0 MAD — Routine and Combined are identical this period'}
            </span>
          </div>
        </div>

        {/* Card 2: Cycle Velocity, Forecast & Unbudgeted Spend */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-500 shrink-0" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                Cycle Forecast &amp; Daily Runway
              </h4>
            </div>
            <span className="text-xs font-mono tabular-nums text-gray-500 dark:text-gray-400 flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5" />
              Day {period.elapsedDays}/{period.totalDays}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg bg-gray-50 dark:bg-gray-800/60 p-2.5">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">Avg Daily Burn</p>
              <p className="text-sm font-bold font-mono tabular-nums text-gray-900 dark:text-gray-100 mt-0.5">
                {fmtMad(current.avgDailyLivingSpend)}
              </p>
              <p className="text-[10px] text-gray-500 dark:text-gray-400">per day so far</p>
            </div>
            <div className="rounded-lg bg-gray-50 dark:bg-gray-800/60 p-2.5">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">Safe Daily Left</p>
              <p
                className={`text-sm font-bold font-mono tabular-nums mt-0.5 ${
                  current.livingRemaining < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {current.livingAllocated > 0 && period.daysRemaining > 0
                  ? fmtMad(current.safeDailyBurnRemaining)
                  : '—'}
              </p>
              <p className="text-[10px] text-gray-500 dark:text-gray-400">
                {period.daysRemaining > 0 ? `for ${period.daysRemaining}d left` : 'cycle complete'}
              </p>
            </div>
            <div className="rounded-lg bg-gray-50 dark:bg-gray-800/60 p-2.5">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">Projected End</p>
              <p
                className={`text-sm font-bold font-mono tabular-nums mt-0.5 ${
                  current.livingAllocated > 0 && current.projectedVarianceVsCap > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-gray-900 dark:text-gray-100'
                }`}
              >
                {fmtMad(current.projectedLivingSpend)}
              </p>
              <p
                className={`text-[10px] font-mono tabular-nums ${
                  current.livingAllocated === 0
                    ? 'text-gray-500 dark:text-gray-400'
                    : current.projectedVarianceVsCap > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {current.livingAllocated === 0
                  ? 'No living cap'
                  : current.projectedVarianceVsCap > 0
                  ? `+${Math.round(current.projectedVarianceVsCap).toLocaleString()} over`
                  : `${Math.round(Math.abs(current.projectedVarianceVsCap)).toLocaleString()} under`}
              </p>
            </div>
          </div>

          {hasUnbudgeted ? (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Unbudgeted Spending Detected
                </span>
                <span className="font-mono tabular-nums font-bold text-amber-900 dark:text-amber-300">
                  {fmtMad(current.unbudgetedSpent)}
                </span>
              </div>
              <div className="space-y-1.5">
                {current.unbudgetedCategories.slice(0, 3).map((cat) => {
                  const suggested = Math.max(100, Math.ceil(cat.spent / 50) * 50);
                  return (
                    <div
                      key={cat.category}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-gray-700 dark:text-gray-300 truncate">
                        {cat.category}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono tabular-nums text-amber-800 dark:text-amber-300 font-medium">
                          {fmtMad(cat.spent)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onQuickSetCap(cat.category, suggested)}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-gray-900 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition-colors"
                        >
                          <Plus className="h-3 w-3" />
                          Set Cap
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="pt-2 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
              <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                Zero unbudgeted spending
              </span>
              <span className="font-mono tabular-nums">
                {current.livingAllocated > 0
                  ? `${current.livingPctUsed.toFixed(0)}% cap used at ${period.elapsedPct.toFixed(0)}% of cycle`
                  : 'Add caps below to track pace'}
              </span>
            </div>
          )}
        </div>

        {/* Card 3: Pacing Watchlist & Control Spotlight */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-500 shrink-0" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                Pacing Watchlist &amp; Spotlight
              </h4>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
              {current.overCapCategories.length} over · {current.pacingAheadCategories.length} fast
            </span>
          </div>

          {hasOverCap || hasPacingAhead ? (
            <div className="space-y-2.5">
              {[...current.overCapCategories, ...current.pacingAheadCategories]
                .slice(0, 4)
                .map((item) => {
                  const isOver = item.status === 'over';
                  return (
                    <div key={item.category} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-gray-800 dark:text-gray-200 truncate">
                          {item.category}
                        </span>
                        <span
                          className={`font-mono tabular-nums font-semibold shrink-0 ${
                            isOver
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {fmtMad(item.spent)} / {fmtMad(item.allocated)} ({item.pctUsed.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <AnimatedProgressBar
                          className="flex-1"
                          trackClassName="h-1.5 w-full rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden"
                          percent={Math.min(100, item.pctUsed)}
                          barClassName={isOver ? 'bg-red-500' : 'bg-amber-500'}
                        />
                        <span className="text-[10px] font-mono tabular-nums text-gray-500 dark:text-gray-400 shrink-0">
                          {isOver
                            ? `+${Math.round(Math.abs(item.remaining)).toLocaleString()} over`
                            : `+${Math.round(item.paceDeltaPct)} pts vs pace`}
                        </span>
                      </div>
                    </div>
                  );
                })}
            </div>
          ) : (
            <div className="rounded-lg border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-0.5">
                <p className="font-semibold text-emerald-900 dark:text-emerald-300">
                  Every budgeted category is pacing safely
                </p>
                <p className="text-emerald-800/80 dark:text-emerald-400/80">
                  No category has breached its cap or outpaced the {period.elapsedPct.toFixed(0)}% elapsed cycle mark.
                </p>
              </div>
            </div>
          )}

          {/* Biggest Allocation & Best Controlled */}
          {(current.biggestAllocationCategory || current.bestControlledCategory) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-gray-100 dark:border-gray-800">
              {current.biggestAllocationCategory && (
                <div className="rounded-lg bg-gray-50 dark:bg-gray-800/60 p-2.5 text-xs">
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
                    <Sparkles className="h-3 w-3 text-indigo-500" />
                    Largest Cap
                  </p>
                  <p className="font-semibold text-gray-900 dark:text-gray-100 truncate mt-0.5">
                    {current.biggestAllocationCategory.category}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
                    {fmtMad(current.biggestAllocationCategory.allocated)} ·{' '}
                    {current.biggestAllocationCategory.pctUsed.toFixed(0)}% used
                  </p>
                </div>
              )}
              {current.bestControlledCategory && (
                <div className="rounded-lg bg-gray-50 dark:bg-gray-800/60 p-2.5 text-xs">
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                    Best Headroom
                  </p>
                  <p className="font-semibold text-gray-900 dark:text-gray-100 truncate mt-0.5">
                    {current.bestControlledCategory.category}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {fmtMad(current.bestControlledCategory.remaining)} left ({current.bestControlledCategory.pctUsed.toFixed(0)}% used)
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Card 4: Previous Period Delta & Multi-Period Adherence History */}
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-indigo-500 shrink-0" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                Period Comparison &amp; Recent Cycles
              </h4>
            </div>
            {previousDelta && (
              <button
                type="button"
                onClick={() =>
                  onJumpToPeriod(previousDelta.previousYear, previousDelta.previousMonth)
                }
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
              >
                View {previousDelta.previousPeriodLabel}
              </button>
            )}
          </div>

          {previousDelta ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-gray-50 dark:bg-gray-800/60 p-2.5">
                <p className="text-[11px] text-gray-500 dark:text-gray-400">Total Allocated</p>
                <p className="text-xs font-bold font-mono tabular-nums text-gray-900 dark:text-gray-100 mt-0.5 flex items-center gap-0.5">
                  {previousDelta.allocatedDeltaMad > 0 ? (
                    <ArrowUpRight className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                  ) : previousDelta.allocatedDeltaMad < 0 ? (
                    <ArrowDownRight className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  ) : null}
                  {fmtSignedMad(previousDelta.allocatedDeltaMad)}
                </p>
                <p className="text-[10px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
                  vs {fmtMad(previousDelta.previousTotalAllocated)}
                </p>
              </div>
              <div className="rounded-lg bg-gray-50 dark:bg-gray-800/60 p-2.5">
                <p className="text-[11px] text-gray-500 dark:text-gray-400">Living Spent</p>
                <p
                  className={`text-xs font-bold font-mono tabular-nums mt-0.5 flex items-center gap-0.5 ${
                    previousDelta.livingSpentDeltaMad > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {previousDelta.livingSpentDeltaMad > 0 ? (
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                  ) : previousDelta.livingSpentDeltaMad < 0 ? (
                    <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
                  ) : null}
                  {fmtSignedMad(previousDelta.livingSpentDeltaMad)}
                </p>
                <p className="text-[10px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
                  vs {fmtMad(previousDelta.previousLivingSpent)}
                </p>
              </div>
              <div className="rounded-lg bg-gray-50 dark:bg-gray-800/60 p-2.5">
                <p className="text-[11px] text-gray-500 dark:text-gray-400">Retained / Saved</p>
                <p
                  className={`text-xs font-bold font-mono tabular-nums mt-0.5 flex items-center gap-0.5 ${
                    previousDelta.retainedSavedDeltaMad >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {previousDelta.retainedSavedDeltaMad >= 0 ? (
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {fmtSignedMad(previousDelta.retainedSavedDeltaMad)}
                </p>
                <p className="text-[10px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
                  vs {fmtMad(previousDelta.previousRetainedSaved)}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              No previous period data recorded yet to compare against.
            </p>
          )}

          {/* Clickable Recent Financial Periods Adherence List */}
          {historicalPeriods.length > 0 && (
            <div className="pt-2 border-t border-gray-100 dark:border-gray-800 space-y-1.5">
              <div className="grid grid-cols-12 text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-medium px-2">
                <span className="col-span-4">Period</span>
                <span className="col-span-3 text-right">Allocated</span>
                <span className="col-span-3 text-right">Living Spent</span>
                <span className="col-span-2 text-right">Used</span>
              </div>
              <div className="space-y-1">
                {historicalPeriods.slice(0, 5).map((hp) => {
                  const isSelected = hp.year === period.year && hp.month === period.month;
                  return (
                    <button
                      key={`${hp.year}-${hp.month}`}
                      type="button"
                      onClick={() => onJumpToPeriod(hp.year, hp.month)}
                      className={`w-full grid grid-cols-12 items-center text-xs rounded-lg px-2 py-1.5 transition-colors text-left ${
                        isSelected
                          ? 'bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-100 font-semibold'
                          : 'hover:bg-gray-50 dark:hover:bg-gray-800/60 text-gray-700 dark:text-gray-300'
                      }`}
                    >
                      <span className="col-span-4 truncate pr-1">
                        {hp.label}
                        {hp.isCurrent && (
                          <span className="ml-1 text-[10px] font-normal text-indigo-600 dark:text-indigo-400">
                            · Live
                          </span>
                        )}
                      </span>
                      <span className="col-span-3 text-right font-mono tabular-nums">
                        {Math.round(hp.totalAllocated).toLocaleString()}
                      </span>
                      <span className="col-span-3 text-right font-mono tabular-nums">
                        {Math.round(hp.livingSpent).toLocaleString()}
                      </span>
                      <span
                        className={`col-span-2 text-right font-mono tabular-nums font-medium ${
                          hp.livingPctUsed > 100
                            ? 'text-red-600 dark:text-red-400'
                            : hp.livingPctUsed >= 85
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {hp.livingAllocated > 0 ? `${hp.livingPctUsed.toFixed(0)}%` : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
