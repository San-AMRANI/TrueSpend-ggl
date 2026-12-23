import React, { useMemo } from 'react';
import { Activity, AlertCircle, CheckCircle2, Info, Target } from 'lucide-react';
import { Card, CardContent } from '../ui/Card';
import { StatusBadge } from '../ui/StatusBadge';
import { computeForecastAccuracyHistory } from '../../features/intelligence/domain/adaptiveBudgetAndCalibration';
import type { Payroll, Subscription, Transaction } from '../../types';

interface ForecastAccuracyCardProps {
  transactions: Transaction[];
  payrolls: Payroll[];
  subscriptions: Subscription[];
  isPrivacyMode?: boolean;
}

export const ForecastAccuracyCard: React.FC<ForecastAccuracyCardProps> = ({
  transactions,
  payrolls,
  subscriptions,
  isPrivacyMode = false,
}) => {
  const report = useMemo(
    () => computeForecastAccuracyHistory(transactions, payrolls, subscriptions),
    [transactions, payrolls, subscriptions]
  );

  const fmt = (val: number, signed = false) => {
    if (isPrivacyMode) return '•••• MAD';
    const prefix = signed && val > 0 ? '+' : '';
    return `${prefix}${val.toFixed(0)} MAD`;
  };

  return (
    <Card className="border-gray-200 dark:border-gray-800">
      <CardContent className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Target className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                Forecast Accuracy &amp; Calibration History
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Compares prior-cycle baseline projections against actual closed financial cycle outcomes.
              </p>
            </div>
          </div>

          <StatusBadge
            status={
              report.cycles.length === 0
                ? 'neutral'
                : report.accuracyScorePct >= 80
                ? 'positive'
                : report.accuracyScorePct >= 60
                ? 'warning'
                : 'negative'
            }
            showDot
          >
            {report.cycles.length === 0
              ? 'Gathering History'
              : `${report.accuracyScorePct}% Calibration Score`}
          </StatusBadge>
        </div>

        {report.warningMessage && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{report.warningMessage}</span>
          </div>
        )}

        {report.cycles.length > 0 ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 p-3">
                <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400 block">
                  Mean Absolute Error
                </span>
                <p className="text-base font-mono tabular-nums font-bold text-gray-900 dark:text-white mt-0.5">
                  {fmt(report.meanAbsoluteErrorMad)}
                </p>
                <span className="text-[10px] text-gray-500 dark:text-gray-400">
                  {report.meanAbsoluteErrorPct}% avg variance across {report.sampleCycles} cycle
                  {report.sampleCycles > 1 ? 's' : ''}
                </span>
              </div>

              <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 p-3">
                <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400 block">
                  Forecast Bias Direction
                </span>
                <p className="text-base font-bold text-gray-900 dark:text-white mt-0.5 capitalize flex items-center gap-1.5">
                  {report.biasDirection === 'balanced' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <Activity className="h-4 w-4 text-amber-500" />
                  )}
                  {report.biasDirection}
                </p>
                <span className="text-[10px] text-gray-500 dark:text-gray-400">
                  {report.biasDirection === 'optimistic'
                    ? 'Actuals came in lower than projected'
                    : report.biasDirection === 'conservative'
                    ? 'Actuals outperformed projections'
                    : 'Projections track closely to actuals'}
                </span>
              </div>

              <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 p-3">
                <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400 block">
                  Closed Cycles Tracked
                </span>
                <p className="text-base font-mono tabular-nums font-bold text-gray-900 dark:text-white mt-0.5">
                  {report.sampleCycles}
                </p>
                <span className="text-[10px] text-gray-500 dark:text-gray-400">
                  Aligned to payday boundaries
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-gray-800 text-[11px] text-gray-500 dark:text-gray-400">
                    <th className="py-2 pr-3 font-semibold">Closed Cycle</th>
                    <th className="py-2 pr-3 font-semibold text-right">Projected Net</th>
                    <th className="py-2 pr-3 font-semibold text-right">Actual Net</th>
                    <th className="py-2 pr-3 font-semibold text-right">Error</th>
                    <th className="py-2 pr-3 font-semibold text-right">Income Δ</th>
                    <th className="py-2 pr-3 font-semibold text-right">Fixed Δ</th>
                    <th className="py-2 font-semibold text-right">Variable Δ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80 font-mono tabular-nums">
                  {report.cycles.map((c) => (
                    <tr key={c.periodKey} className="text-gray-700 dark:text-gray-200">
                      <td className="py-2 pr-3 font-sans font-semibold">{c.label}</td>
                      <td className="py-2 pr-3 text-right">{fmt(c.projectedNetDeltaMad, true)}</td>
                      <td className="py-2 pr-3 text-right font-semibold">
                        {fmt(c.actualNetDeltaMad, true)}
                      </td>
                      <td
                        className={`py-2 pr-3 text-right font-semibold ${
                          c.errorMad >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {fmt(c.errorMad, true)} ({c.errorPct}%)
                      </td>
                      <td className="py-2 pr-3 text-right text-gray-500 dark:text-gray-400">
                        {fmt(c.incomeVarianceMad, true)}
                      </td>
                      <td className="py-2 pr-3 text-right text-gray-500 dark:text-gray-400">
                        {fmt(c.fixedVarianceMad, true)}
                      </td>
                      <td className="py-2 text-right text-gray-500 dark:text-gray-400">
                        {fmt(c.variableVarianceMad, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 py-2">
            <Info className="h-4 w-4 text-indigo-500 shrink-0" />
            <span>
              Keep confirming your payroll cycles and logging transactions — calibration curves appear automatically once 2 closed cycles complete.
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
