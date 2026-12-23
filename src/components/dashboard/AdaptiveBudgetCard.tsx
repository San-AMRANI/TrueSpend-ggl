import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, CheckCircle2, Info, Sparkles } from 'lucide-react';
import { Card, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';
import {
  computeAdaptiveBudgetRecommendations,
  type AdaptiveBudgetRecommendation,
} from '../../features/intelligence/domain/adaptiveBudgetAndCalibration';
import type { CategoryBudget, Payroll, Transaction } from '../../types';

interface AdaptiveBudgetCardProps {
  transactions: Transaction[];
  payrolls: Payroll[];
  budgets: CategoryBudget[];
  targetYear: number;
  targetMonth: number;
  isPrivacyMode?: boolean;
  onApplyRecommendation: (category: string, recommendedAmount: number) => Promise<void> | void;
  onApplyBatch?: (
    items: Array<{ category: string; amount: number }>
  ) => Promise<void> | void;
}

export const AdaptiveBudgetCard: React.FC<AdaptiveBudgetCardProps> = ({
  transactions,
  payrolls,
  budgets,
  targetYear,
  targetMonth,
  isPrivacyMode = false,
  onApplyRecommendation,
  onApplyBatch,
}) => {
  const [applyingCategory, setApplyingCategory] = useState<string | null>(null);
  const [applyingAll, setApplyingAll] = useState(false);
  const [appliedSet, setAppliedSet] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);

  const report = useMemo(
    () =>
      computeAdaptiveBudgetRecommendations({
        transactions,
        payrolls,
        budgets,
        targetYear,
        targetMonth,
      }),
    [transactions, payrolls, budgets, targetYear, targetMonth]
  );

  const actionable = useMemo(
    () => report.recommendations.filter((r) => r.direction !== 'keep'),
    [report.recommendations]
  );

  const visibleList = showAll
    ? report.recommendations
    : report.recommendations.slice(0, 5);

  const handleApplyOne = async (rec: AdaptiveBudgetRecommendation) => {
    setApplyingCategory(rec.category);
    try {
      await onApplyRecommendation(rec.category, rec.recommendedLimitMad);
      setAppliedSet((prev) => ({ ...prev, [rec.category]: true }));
    } finally {
      setApplyingCategory(null);
    }
  };

  const handleApplyAllActionable = async () => {
    if (actionable.length === 0) return;
    setApplyingAll(true);
    try {
      if (onApplyBatch) {
        await onApplyBatch(
          actionable.map((r) => ({ category: r.category, amount: r.recommendedLimitMad }))
        );
      } else {
        for (const r of actionable) {
          await onApplyRecommendation(r.category, r.recommendedLimitMad);
        }
      }
      const next: Record<string, boolean> = { ...appliedSet };
      for (const r of actionable) next[r.category] = true;
      setAppliedSet(next);
    } finally {
      setApplyingAll(false);
    }
  };

  if (report.recommendations.length === 0) {
    return null;
  }

  return (
    <Card className="border-indigo-100 dark:border-indigo-900/50 bg-white dark:bg-gray-900">
      <CardContent className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                Adaptive Budget Recommendations
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Cycle-aware limits derived from median spend with one-off spikes damped. Nothing changes until you approve.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <StatusBadge status="info">
              {report.cycleCount} cycle{report.cycleCount > 1 ? 's' : ''} analyzed
            </StatusBadge>
            {actionable.length > 0 && (
              <Button
                type="button"
                size="sm"
                disabled={applyingAll}
                onClick={handleApplyAllActionable}
              >
                {applyingAll
                  ? 'Applying...'
                  : `Apply ${actionable.length} Recommendation${actionable.length > 1 ? 's' : ''}`}
              </Button>
            )}
          </div>
        </div>

        {report.historyNotice && (
          <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span>{report.historyNotice}</span>
          </div>
        )}

        <div className="space-y-2.5">
          {visibleList.map((rec) => {
            const isApplied = Boolean(appliedSet[rec.category]);
            const isBusy = applyingCategory === rec.category;

            return (
              <div
                key={rec.category}
                className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">
                      {rec.category}
                    </span>
                    <StatusBadge
                      status={
                        rec.direction === 'raise'
                          ? 'warning'
                          : rec.direction === 'lower'
                          ? 'positive'
                          : rec.direction === 'new'
                          ? 'info'
                          : 'neutral'
                      }
                    >
                      {rec.direction === 'raise'
                        ? 'Raise Limit'
                        : rec.direction === 'lower'
                        ? 'Trim Limit'
                        : rec.direction === 'new'
                        ? 'Suggested Limit'
                        : 'On Target'}
                    </StatusBadge>
                    {rec.outlierSpikesDamped > 0 && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                        Spike damped
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
                    {isPrivacyMode
                      ? rec.explanation.replace(/\d[\d,.\s]*MAD/gi, '•••• MAD')
                      : rec.explanation}
                  </p>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-[11px] text-gray-400">
                      {rec.currentLimitMad > 0
                        ? `Current ${isPrivacyMode ? '••••' : `${rec.currentLimitMad} MAD`}`
                        : 'No limit'}
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-indigo-700 dark:text-indigo-300 flex items-center justify-end gap-1">
                      {rec.suggestedDeltaMad > 0 ? (
                        <ArrowUpRight className="h-3.5 w-3.5 text-amber-500" />
                      ) : rec.suggestedDeltaMad < 0 ? (
                        <ArrowDownRight className="h-3.5 w-3.5 text-emerald-500" />
                      ) : null}
                      <span>
                        {isPrivacyMode ? '•••• MAD' : `${rec.recommendedLimitMad} MAD`}
                      </span>
                    </div>
                  </div>

                  {rec.direction !== 'keep' && (
                    <button
                      type="button"
                      disabled={isBusy || applyingAll}
                      onClick={() => handleApplyOne(rec)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        isApplied
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                          : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                      }`}
                    >
                      {isApplied ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Applied
                        </>
                      ) : isBusy ? (
                        'Saving...'
                      ) : (
                        'Apply'
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {report.recommendations.length > 5 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            {showAll
              ? 'Show top 5 recommendations'
              : `Show all ${report.recommendations.length} category recommendations`}
          </button>
        )}
      </CardContent>
    </Card>
  );
};
