import React, { useState } from 'react';
import { Table2, ChevronDown, ChevronUp } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './Card';
import { StatusBadge } from './StatusBadge';
import { cn } from '../../lib/utils';

export interface ChartDetailsTable {
  headers: string[];
  rows: Array<Array<string | number>>;
}

interface ChartFrameProps {
  title: string;
  subtitle?: string;
  periodLabel?: string;
  unitLabel?: string;
  mode?: 'actual' | 'forecast' | 'mixed';
  isStale?: boolean;
  staleLabel?: string;
  accessibleSummary?: string;
  detailsTable?: ChartDetailsTable;
  headerActions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export const ChartFrame: React.FC<ChartFrameProps> = ({
  title,
  subtitle,
  periodLabel,
  unitLabel,
  mode = 'actual',
  isStale = false,
  staleLabel = 'Stale data',
  accessibleSummary,
  detailsTable,
  headerActions,
  className,
  children,
}) => {
  const [showTable, setShowTable] = useState(false);

  return (
    <Card className={cn('overflow-hidden', className)}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">{title}</CardTitle>
              {mode === 'forecast' && <StatusBadge status="info">Forecast</StatusBadge>}
              {mode === 'mixed' && <StatusBadge status="neutral">Actual + Forecast</StatusBadge>}
              {isStale && <StatusBadge status="warning" showDot>{staleLabel}</StatusBadge>}
            </div>
            {subtitle && <CardDescription className="text-xs">{subtitle}</CardDescription>}
            {(periodLabel || unitLabel) && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                {periodLabel && <span>{periodLabel}</span>}
                {periodLabel && unitLabel && <span aria-hidden="true">·</span>}
                {unitLabel && <span className="font-mono">{unitLabel}</span>}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {headerActions}
            {detailsTable && detailsTable.rows.length > 0 && (
              <button
                type="button"
                aria-expanded={showTable}
                onClick={() => setShowTable((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2 py-1 text-[11px] font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <Table2 className="h-3.5 w-3.5" />
                <span>Data</span>
                {showTable ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {accessibleSummary && <p className="sr-only">{accessibleSummary}</p>}
        <div className="min-w-0">{children}</div>

        {showTable && detailsTable && detailsTable.rows.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 dark:bg-gray-800/70 text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                <tr>
                  {detailsTable.headers.map((header) => (
                    <th key={header} className="px-3 py-2 whitespace-nowrap">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80">
                {detailsTable.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-gray-50/70 dark:hover:bg-gray-800/40">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={cn(
                          'px-3 py-1.5 whitespace-nowrap text-gray-700 dark:text-gray-200',
                          cIdx > 0 && 'font-mono tabular-nums'
                        )}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
