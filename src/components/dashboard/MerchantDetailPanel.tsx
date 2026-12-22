import React, { useState } from 'react';
import { Store, X, Repeat, AlertTriangle, Tag, CheckCircle2, Sparkles } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { StatusBadge } from '../ui/StatusBadge';
import type { MerchantProfileAnalytics } from '../../features/merchants/domain/merchantAnalytics';
import type { Transaction } from '../../types';

interface MerchantDetailPanelProps {
  profile: MerchantProfileAnalytics;
  transactions: Transaction[];
  onClose: () => void;
  onSaveAlias?: (canonicalName: string, aliases: string[], defaultCategory?: string) => Promise<void>;
}

export const MerchantDetailPanel: React.FC<MerchantDetailPanelProps> = ({
  profile,
  transactions,
  onClose,
  onSaveAlias,
}) => {
  const [canonicalInput, setCanonicalInput] = useState(profile.canonicalName);
  const [aliasInput, setAliasInput] = useState('');
  const [savingAlias, setSavingAlias] = useState(false);
  const [aliasNotice, setAliasNotice] = useState<string | null>(null);

  const txSet = new Set(profile.recentTransactionIds);
  const recentTxs = transactions.filter((t) => txSet.has(t.id)).slice(0, 12);

  const handleSaveAlias = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveAlias || !canonicalInput.trim()) return;
    setSavingAlias(true);
    setAliasNotice(null);
    try {
      const mergedAliases = Array.from(
        new Set([
          ...profile.rawVariants,
          ...aliasInput
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        ])
      );
      await onSaveAlias(canonicalInput.trim(), mergedAliases, profile.primaryCategory);
      setAliasInput('');
      setAliasNotice('Alias rule saved. Original transaction notes remain intact.');
    } finally {
      setSavingAlias(false);
    }
  };

  return (
    <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Store className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h4 className="text-base font-bold text-gray-900 dark:text-white truncate">
              {profile.canonicalName}
            </h4>
            <StatusBadge status="info">{profile.primaryCategory}</StatusBadge>
            {profile.recurring.isLikelyRecurring && (
              <StatusBadge status="positive" showDot>
                {profile.recurring.cadence} pattern
              </StatusBadge>
            )}
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            {profile.periodComparisonLabel} · Observed {profile.firstDate} to {profile.lastDate}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close merchant detail"
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40 p-3">
          <p className="text-[11px] text-gray-500 dark:text-gray-400">Net Spend</p>
          <p className="text-sm font-bold font-mono tabular-nums text-gray-900 dark:text-white mt-0.5">
            {profile.netSpendMad.toFixed(2)} MAD
          </p>
          {profile.grossOutflowMad !== profile.netSpendMad && (
            <p className="text-[10px] text-gray-500 font-mono">
              Gross {profile.grossOutflowMad.toFixed(2)}
            </p>
          )}
        </div>
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40 p-3">
          <p className="text-[11px] text-gray-500 dark:text-gray-400">Median / Avg Ticket</p>
          <p className="text-sm font-bold font-mono tabular-nums text-gray-900 dark:text-white mt-0.5">
            {profile.medianTicketMad.toFixed(0)} / {profile.averageTicketMad.toFixed(0)} MAD
          </p>
          <p className="text-[10px] text-gray-500 font-mono">
            {profile.txCount} tx · max {profile.largestTxMad.toFixed(0)}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40 p-3">
          <p className="text-[11px] text-gray-500 dark:text-gray-400">Trailing 30d</p>
          <p className="text-sm font-bold font-mono tabular-nums text-gray-900 dark:text-white mt-0.5">
            {profile.current30dNetMad.toFixed(2)} MAD
          </p>
          <p className="text-[10px] text-gray-500 font-mono">
            {profile.periodChangePct !== null
              ? `${profile.periodChangePct > 0 ? '+' : ''}${profile.periodChangePct}% vs prior 30d`
              : 'No prior 30d baseline'}
          </p>
        </div>
        <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40 p-3">
          <p className="text-[11px] text-gray-500 dark:text-gray-400">Recurring Evidence</p>
          <p className="text-sm font-bold text-gray-900 dark:text-white mt-0.5 flex items-center gap-1 capitalize">
            <Repeat className="h-3.5 w-3.5 text-indigo-500" />
            {profile.recurring.isLikelyRecurring ? profile.recurring.cadence : 'Variable'}
          </p>
          <p className="text-[10px] text-gray-500">
            {profile.recurring.medianIntervalDays
              ? `~${profile.recurring.medianIntervalDays}d median gap`
              : `${profile.txCount} observations`}
          </p>
        </div>
      </div>

      {/* Explainable Insights & Neutral Anomalies */}
      <div className="rounded-xl border border-indigo-100 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 p-3 space-y-1.5">
        <p className="text-xs font-semibold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5" />
          Explainable Evidence
        </p>
        <ul className="space-y-1 text-xs text-gray-700 dark:text-gray-300">
          {profile.insights.map((line, i) => (
            <li key={i}>• {line}</li>
          ))}
        </ul>
      </div>

      {profile.anomalies.length > 0 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-1">
          <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5" />
            Unusual Transactions Compared With Your History
          </p>
          {profile.anomalies.slice(0, 3).map((a) => (
            <p key={a.transactionId} className="text-xs text-amber-900/90 dark:text-amber-200">
              {a.date}: {a.reason} ({a.ratioToMedian}× median)
            </p>
          ))}
        </div>
      )}

      {/* Raw Aliases & Non-Destructive Alias Confirmation */}
      {profile.rawVariants.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
            <Tag className="h-3.5 w-3.5 text-gray-400" />
            Observed Raw Descriptions ({profile.rawVariants.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {profile.rawVariants.map((variant) => (
              <span
                key={variant}
                className="px-2 py-0.5 rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-[11px] font-mono text-gray-700 dark:text-gray-300"
              >
                {variant}
              </span>
            ))}
          </div>
        </div>
      )}

      {onSaveAlias && (
        <form onSubmit={handleSaveAlias} className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
          <Input
            value={canonicalInput}
            onChange={(e) => setCanonicalInput(e.target.value)}
            placeholder="Canonical merchant name"
            aria-label="Canonical merchant name"
            className="text-xs h-8"
          />
          <Input
            value={aliasInput}
            onChange={(e) => setAliasInput(e.target.value)}
            placeholder="Extra aliases (comma-separated)"
            aria-label="Extra merchant aliases"
            className="text-xs h-8"
          />
          <Button type="submit" size="sm" disabled={savingAlias} className="h-8 text-xs">
            {savingAlias ? 'Saving...' : 'Confirm Merchant Rule'}
          </Button>
        </form>
      )}
      {aliasNotice && (
        <p className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {aliasNotice}
        </p>
      )}

      {/* Recent Matched Transactions */}
      {recentTxs.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-gray-100 dark:border-gray-800">
          <p className="text-xs font-semibold text-gray-700 dark:text-gray-300">
            Recent Transactions ({recentTxs.length})
          </p>
          <div className="divide-y divide-gray-100 dark:divide-gray-800 max-h-48 overflow-y-auto">
            {recentTxs.map((tx) => (
              <div key={tx.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-medium text-gray-900 dark:text-white truncate">
                    {tx.notes || tx.category}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {(tx.createdAt || '').slice(0, 10)} · {tx.category}
                  </p>
                </div>
                <span className="font-mono tabular-nums font-semibold text-gray-900 dark:text-white shrink-0">
                  {Number(tx.amount || 0).toFixed(2)} MAD
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
