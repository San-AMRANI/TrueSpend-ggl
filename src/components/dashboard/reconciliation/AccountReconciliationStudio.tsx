import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  History,
  Plus,
  Scale,
  Search,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import type { Transaction, Wallet } from '../../../types';
import { expenseCategories } from '../../../lib/categories';
import { getAccountSubtypeMeta } from '../../../lib/accountTaxonomy';
import {
  analyzeReconciliationVariance,
  appendReconciliationCheckpoint,
  compareStatementLinesToLedger,
  computeWalletReconciliationHealth,
  findDiscrepancyClues,
  getTransactionsForWallet,
  getTxDateIso,
  getWalletLedgerSignedImpact,
  loadReconciliationCheckpoints,
  parseQuickStatementLines,
  type ReconciliationCheckpointRecord,
} from '../../../lib/reconciliationEngine';

interface AccountReconciliationStudioProps {
  wallets: Wallet[];
  transactions: Transaction[];
  userId?: string | null;
  token: string | null;
  initialWalletId?: string | null;
  onUpdateWallet: (id: string, payload: any) => Promise<any>;
  onCreateTransaction: (payload: any) => Promise<any>;
  onRefresh?: () => Promise<void> | void;
  onNotice?: (message: string) => void;
  onError?: (message: string) => void;
}

const fmt = (n: number, decimals = 2): string =>
  (Number.isFinite(n) ? n : 0).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

const FRESHNESS_STYLES: Record<string, { label: string; className: string }> = {
  verified: { label: 'Verified', className: 'text-emerald-600 dark:text-emerald-400' },
  due_soon: { label: 'Due soon', className: 'text-amber-600 dark:text-amber-400' },
  stale: { label: 'Stale', className: 'text-rose-600 dark:text-rose-400' },
  never: { label: 'Unverified', className: 'text-gray-500 dark:text-gray-400' },
};

export const AccountReconciliationStudio: React.FC<AccountReconciliationStudioProps> = ({
  wallets,
  transactions,
  userId,
  initialWalletId,
  onUpdateWallet,
  onCreateTransaction,
  onRefresh,
  onNotice,
  onError,
}) => {
  const [selectedWalletId, setSelectedWalletId] = useState<string>(
    () => initialWalletId || wallets.find((w) => w.isMain)?.id || wallets[0]?.id || '',
  );
  const [studioTab, setStudioTab] = useState<'clearing' | 'paste_compare' | 'history'>('clearing');
  const [statementBalanceInput, setStatementBalanceInput] = useState<string>('');
  const [txWindow, setTxWindow] = useState<'since_last' | '30d' | '90d' | 'all'>('30d');
  const [txSearch, setTxSearch] = useState<string>('');
  const [clearedIdsByWallet, setClearedIdsByWallet] = useState<Record<string, string[]>>({});
  const [highlightedTxIds, setHighlightedTxIds] = useState<string[]>([]);

  // Resolution fields
  const [adjustmentCategory, setAdjustmentCategory] = useState<string>('⚠️ Unexpected');
  const [adjustmentDate, setAdjustmentDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [adjustmentMemo, setAdjustmentMemo] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Quick Statement Paste state
  const [pastedStatement, setPastedStatement] = useState<string>('');
  const [postingLineId, setPostingLineId] = useState<string | null>(null);

  // Checkpoints log
  const [checkpoints, setCheckpoints] = useState<ReconciliationCheckpointRecord[]>(() =>
    loadReconciliationCheckpoints(userId),
  );

  useEffect(() => {
    setCheckpoints(loadReconciliationCheckpoints(userId));
  }, [userId]);

  useEffect(() => {
    if (initialWalletId && wallets.some((w) => w.id === initialWalletId)) {
      setSelectedWalletId(initialWalletId);
    }
  }, [initialWalletId, wallets]);

  useEffect(() => {
    if (!wallets.some((w) => w.id === selectedWalletId) && wallets.length > 0) {
      setSelectedWalletId(wallets.find((w) => w.isMain)?.id || wallets[0].id);
    }
  }, [wallets, selectedWalletId]);

  const selectedWallet = useMemo(
    () => wallets.find((w) => w.id === selectedWalletId) || wallets[0] || null,
    [wallets, selectedWalletId],
  );

  // Reset statement input to book balance when switching accounts
  useEffect(() => {
    if (!selectedWallet) return;
    setStatementBalanceInput((selectedWallet.balance ?? 0).toFixed(2));
    setHighlightedTxIds([]);
    setAdjustmentMemo('');
  }, [selectedWallet?.id]);

  const healthByWallet = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeWalletReconciliationHealth>> = {};
    for (const w of wallets) {
      map[w.id] = computeWalletReconciliationHealth(w, transactions);
    }
    return map;
  }, [wallets, transactions]);

  const walletTransactions = useMemo(
    () => (selectedWallet ? getTransactionsForWallet(transactions, selectedWallet.id) : []),
    [transactions, selectedWallet],
  );

  const selectedHealth = selectedWallet ? healthByWallet[selectedWallet.id] : null;

  const windowedTransactions = useMemo(() => {
    if (!selectedWallet) return [];
    const now = Date.now();
    const lastReconMs = selectedWallet.lastReconciledAt
      ? new Date(selectedWallet.lastReconciledAt).getTime()
      : null;

    return walletTransactions.filter((tx) => {
      const dateStr = getTxDateIso(tx);
      const txMs = dateStr ? new Date(`${dateStr}T12:00:00Z`).getTime() : 0;

      if (txWindow === 'since_last' && lastReconMs && !Number.isNaN(lastReconMs)) {
        if (txMs < lastReconMs) return false;
      } else if (txWindow === '30d') {
        if (now - txMs > 30 * 24 * 60 * 60 * 1000) return false;
      } else if (txWindow === '90d') {
        if (now - txMs > 90 * 24 * 60 * 60 * 1000) return false;
      }

      if (txSearch.trim()) {
        const q = txSearch.trim().toLowerCase();
        const hay = `${tx.notes || ''} ${tx.category || ''} ${tx.type || ''} ${tx.amount} ${dateStr}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [walletTransactions, selectedWallet, txWindow, txSearch]);

  // Default all windowed transactions to cleared on first visit to a wallet so unchecking pending ones adjusts the cleared balance immediately
  const clearedSet = useMemo(() => {
    if (!selectedWallet) return new Set<string>();
    const stored = clearedIdsByWallet[selectedWallet.id];
    if (stored) return new Set(stored);
    return new Set(windowedTransactions.map((t) => t.id));
  }, [clearedIdsByWallet, selectedWallet, windowedTransactions]);

  const toggleClearedTx = (txId: string) => {
    if (!selectedWallet) return;
    const next = new Set(clearedSet);
    if (next.has(txId)) next.delete(txId);
    else next.add(txId);
    setClearedIdsByWallet((prev) => ({ ...prev, [selectedWallet.id]: Array.from(next) }));
  };

  const setAllWindowedCleared = (checked: boolean) => {
    if (!selectedWallet) return;
    setClearedIdsByWallet((prev) => ({
      ...prev,
      [selectedWallet.id]: checked ? windowedTransactions.map((t) => t.id) : [],
    }));
  };

  const parsedStatementBal = parseFloat(statementBalanceInput);
  const isStatementValid = Number.isFinite(parsedStatementBal);
  const currency = selectedWallet?.currency || 'MAD';

  const varianceAnalysis = useMemo(() => {
    if (!selectedWallet) return null;
    return analyzeReconciliationVariance({
      bookBalance: selectedWallet.balance ?? 0,
      statementBalance: isStatementValid ? parsedStatementBal : selectedWallet.balance ?? 0,
      walletTransactions: windowedTransactions,
      clearedTxIds: clearedSet,
      walletId: selectedWallet.id,
    });
  }, [selectedWallet, isStatementValid, parsedStatementBal, windowedTransactions, clearedSet]);

  // Keep default adjustment category aligned with variance sign
  useEffect(() => {
    if (!varianceAnalysis) return;
    if (varianceAnalysis.variance > 0 && adjustmentCategory === '⚠️ Unexpected') {
      setAdjustmentCategory('📥 Income');
    } else if (varianceAnalysis.variance < 0 && adjustmentCategory === '📥 Income') {
      setAdjustmentCategory('⚠️ Unexpected');
    }
  }, [varianceAnalysis?.variance]);

  const clues = useMemo(() => {
    if (!selectedWallet || !varianceAnalysis) return [];
    return findDiscrepancyClues(
      varianceAnalysis.variance,
      walletTransactions,
      selectedWallet.id,
      currency,
    );
  }, [selectedWallet, varianceAnalysis, walletTransactions, currency]);

  const pasteComparison = useMemo(() => {
    if (!selectedWallet || !pastedStatement.trim()) return null;
    const lines = parseQuickStatementLines(pastedStatement, currency);
    if (!lines.length) return null;
    return compareStatementLinesToLedger(lines, walletTransactions, selectedWallet.id);
  }, [pastedStatement, selectedWallet, walletTransactions, currency]);

  const walletCheckpoints = useMemo(
    () => checkpoints.filter((c) => c.walletId === selectedWallet?.id),
    [checkpoints, selectedWallet?.id],
  );

  const ledgerReconAdjustments = useMemo(
    () =>
      walletTransactions.filter((tx) =>
        /reconcil/i.test(`${tx.notes || ''} ${tx.category || ''}`),
      ),
    [walletTransactions],
  );

  if (!selectedWallet || !varianceAnalysis || !selectedHealth) {
    return (
      <div className="rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-6 text-center space-y-2">
        <Scale className="h-6 w-6 text-gray-400 mx-auto" />
        <p className="text-sm font-semibold text-gray-900 dark:text-white">No accounts available to reconcile</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Add at least one bank, cash, or savings wallet first to launch the Balance Reconciler.
        </p>
      </div>
    );
  }

  const recordCheckpoint = (
    resolutionMode: ReconciliationCheckpointRecord['resolutionMode'],
    memo?: string,
    category?: string,
  ) => {
    const updated = appendReconciliationCheckpoint(userId, {
      walletId: selectedWallet.id,
      walletName: selectedWallet.name,
      currency,
      reconciledAt: new Date().toISOString(),
      bookBalance: varianceAnalysis.bookBalance,
      statementBalance: varianceAnalysis.statementBalance,
      variance: varianceAnalysis.variance,
      resolutionMode,
      category,
      memo,
      clearedCount: varianceAnalysis.clearedCount,
    });
    setCheckpoints(updated);
  };

  const handleConfirmExactMatch = async () => {
    setIsSubmitting(true);
    try {
      await onUpdateWallet(selectedWallet.id, {
        valuationStatus: 'exact',
        markReconciled: true,
      });
      recordCheckpoint('exact_match', 'Verified statement matches book balance');
      onNotice?.(
        `Verified ${selectedWallet.name} at ${fmt(varianceAnalysis.bookBalance)} ${currency} — marked reconciled.`,
      );
      await onRefresh?.();
    } catch (err: any) {
      onError?.(err?.message || 'Failed to mark account as reconciled');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResolveAdjustment = async (mode: 'categorized_adjustment' | 'baseline_adjustment') => {
    if (!isStatementValid) {
      onError?.('Enter a valid statement balance first.');
      return;
    }
    const diff = varianceAnalysis.variance;
    if (Math.abs(diff) < 0.01) {
      await handleConfirmExactMatch();
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'baseline_adjustment') {
        const currentInit = parseFloat(selectedWallet.initialBalance || '0') || 0;
        const nextInit = Number((currentInit + diff).toFixed(2));
        await onUpdateWallet(selectedWallet.id, {
          initialBalance: nextInit,
          valuationStatus: 'exact',
          markReconciled: true,
        });
        recordCheckpoint(
          'baseline_adjustment',
          adjustmentMemo.trim() || `Opening baseline shifted by ${diff >= 0 ? '+' : ''}${diff.toFixed(2)} ${currency}`,
        );
        onNotice?.(
          `Reconciled ${selectedWallet.name} to ${fmt(parsedStatementBal)} ${currency} via opening baseline adjustment.`,
        );
      } else {
        const txNote =
          adjustmentMemo.trim() ||
          `Reconciliation Adjustment (${selectedWallet.name}: ${diff >= 0 ? '+' : ''}${diff.toFixed(2)} ${currency})`;
        await onCreateTransaction({
          amount: Math.abs(diff),
          type: diff > 0 ? 'Income' : 'Expense',
          walletId: selectedWallet.id,
          category: adjustmentCategory || (diff > 0 ? '📥 Income' : '⚠️ Unexpected'),
          notes: txNote,
          transaction_date: adjustmentDate || new Date().toISOString().slice(0, 10),
        });
        await onUpdateWallet(selectedWallet.id, {
          valuationStatus: 'exact',
          markReconciled: true,
        });
        recordCheckpoint('categorized_adjustment', txNote, adjustmentCategory);
        onNotice?.(
          `Posted ${fmt(Math.abs(diff))} ${currency} ${diff > 0 ? 'Income' : 'Expense'} reconciliation adjustment for ${selectedWallet.name}.`,
        );
      }
      setAdjustmentMemo('');
      await onRefresh?.();
    } catch (err: any) {
      onError?.(err?.message || 'Failed to apply reconciliation resolution');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAskSpexAudit = () => {
    const clueSummary = clues
      .slice(0, 3)
      .map((c) => `- ${c.title}: ${c.detail}`)
      .join('\n');
    const prompt = [
      `Audit my account reconciliation discrepancy for "${selectedWallet.name}" (${currency}):`,
      `- TrueSpend Book Balance: ${varianceAnalysis.bookBalance.toFixed(2)} ${currency}`,
      `- Actual Bank Statement Balance: ${varianceAnalysis.statementBalance.toFixed(2)} ${currency}`,
      `- Unexplained Variance: ${varianceAnalysis.variance >= 0 ? '+' : ''}${varianceAnalysis.variance.toFixed(2)} ${currency}`,
      `- Cleared Transactions Checked: ${varianceAnalysis.clearedCount}/${windowedTransactions.length} (Cleared Gap: ${varianceAnalysis.clearedGap.toFixed(2)} ${currency})`,
      clueSummary ? `Detected clues:\n${clueSummary}` : '',
      'Please inspect my recent transactions on this wallet, pinpoint likely missing/duplicate entries or fee drag, and advise whether to post a categorized adjustment or update the opening baseline.',
    ]
      .filter(Boolean)
      .join('\n');

    window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: 'chat' }));
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('truespend:sendChatPrompt', { detail: prompt }));
    }, 180);
  };

  const handlePostMissingStatementLine = async (line: {
    id: string;
    date: string;
    description: string;
    amount: number;
    currency: string;
  }) => {
    setPostingLineId(line.id);
    try {
      await onCreateTransaction({
        amount: Math.abs(line.amount),
        type: line.amount >= 0 ? 'Income' : 'Expense',
        walletId: selectedWallet.id,
        category: line.amount >= 0 ? '📥 Income' : '📦 Others',
        notes: `${line.description} (Statement Reconcile)`,
        transaction_date: line.date,
      });
      onNotice?.(`Posted missing statement entry "${line.description}" (${fmt(line.amount)} ${line.currency}).`);
      await onRefresh?.();
    } catch (err: any) {
      onError?.(err?.message || 'Failed to post statement line');
    } finally {
      setPostingLineId(null);
    }
  };

  const loadSampleStatementPaste = () => {
    const today = new Date().toISOString().slice(0, 10);
    const sampleRows = walletTransactions.slice(0, 3).map((tx) => {
      const impact = getWalletLedgerSignedImpact(tx, selectedWallet.id);
      const label = (tx.notes || tx.category || 'Card purchase').replace(/,/g, ' ');
      return `${getTxDateIso(tx) || today},${label},${impact.toFixed(2)},${currency}`;
    });
    sampleRows.push(`${today},Bank Monthly Maintenance Fee,-35.00,${currency}`);
    setPastedStatement(`Date,Description,Amount,Currency\n${sampleRows.join('\n')}`);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4" data-testid="reconciliation-studio">
      {/* Left Rail: Account Health Matrix */}
      <aside className="lg:col-span-4 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-200">
              Accounts Queue ({wallets.length})
            </h4>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Select an account to audit statement vs book balance
            </p>
          </div>
        </div>

        <div className="divide-y divide-gray-100 dark:divide-gray-800/80 max-h-[560px] overflow-y-auto">
          {wallets.map((w) => {
            const h = healthByWallet[w.id];
            const isSelected = w.id === selectedWallet.id;
            const meta = getAccountSubtypeMeta(w.accountSubtype, w.type);
            const fStyle = FRESHNESS_STYLES[h?.freshness || 'never'];

            return (
              <button
                key={w.id}
                type="button"
                onClick={() => setSelectedWalletId(w.id)}
                className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-50/70 dark:bg-indigo-950/35'
                    : 'hover:bg-gray-50 dark:hover:bg-gray-800/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-semibold truncate ${
                        isSelected
                          ? 'text-indigo-700 dark:text-indigo-300'
                          : 'text-gray-900 dark:text-gray-100'
                      }`}
                    >
                      {w.name}
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                      <span className="font-mono tabular-nums">GL {meta.glPrefix}</span> · {meta.shortLabel}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                      {fmt(w.balance ?? 0)} <span className="text-[10px] font-normal text-gray-400">{w.currency || 'MAD'}</span>
                    </p>
                    <p className={`text-[10px] font-medium mt-0.5 ${fStyle.className}`}>
                      {fStyle.label}
                      {h?.daysSinceReconciled !== null && h?.daysSinceReconciled !== undefined
                        ? ` · ${h.daysSinceReconciled}d ago`
                        : ''}
                    </p>
                  </div>
                </div>
                {h && h.unreconciledTxCount > 0 && (
                  <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-1.5 font-mono tabular-nums">
                    {h.unreconciledTxCount} {h.unreconciledTxCount === 1 ? 'entry' : 'entries'} since last check · net{' '}
                    <span className={h.unreconciledNetDelta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                      {h.unreconciledNetDelta >= 0 ? '+' : ''}
                      {fmt(h.unreconciledNetDelta)}
                    </span>
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Reconciliation Workspace */}
      <div className="lg:col-span-8 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 flex flex-col">
        {/* Top Account Header + Sub-mode Switcher */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 dark:border-gray-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                {selectedWallet.name} — Balance Reconciler
              </h3>
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 font-mono tabular-nums">
              Opening {fmt(selectedHealth.initialBalance)} + Inflows {fmt(selectedHealth.totalInflows + selectedHealth.totalTransfersIn)} − Outflows{' '}
              {fmt(selectedHealth.totalOutflows + selectedHealth.totalTransfersOut)} = Book {fmt(selectedHealth.bookBalance)} {currency}
            </p>
          </div>

          <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/70 p-0.5 text-xs">
            {(
              [
                { id: 'clearing', label: 'Clearing & Detective', icon: ClipboardList },
                { id: 'paste_compare', label: 'Statement Paste', icon: FileText },
                { id: 'history', label: 'Audit Trail', icon: History },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = studioTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStudioTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-gray-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3-Column Live Statement vs Book Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-gray-100 dark:divide-gray-800 border-b border-gray-100 dark:border-gray-800">
          <div className="p-4">
            <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400">TrueSpend Book Balance</p>
            <p className="text-xl font-bold font-mono tabular-nums text-gray-900 dark:text-white mt-1">
              {fmt(varianceAnalysis.bookBalance)}{' '}
              <span className="text-xs font-medium text-gray-400">{currency}</span>
            </p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
              {selectedWallet.lastReconciledAt
                ? `Last checked ${new Date(selectedWallet.lastReconciledAt).toLocaleDateString()}`
                : 'Never reconciled yet'}
            </p>
          </div>

          <div className="p-4 bg-indigo-50/25 dark:bg-indigo-950/15">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="studio-statement-balance"
                className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300"
              >
                Actual Bank / Statement Balance ({currency})
              </label>
              <button
                type="button"
                onClick={() => setStatementBalanceInput(varianceAnalysis.bookBalance.toFixed(2))}
                className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
              >
                Match book
              </button>
            </div>
            <input
              id="studio-statement-balance"
              type="number"
              step="0.01"
              value={statementBalanceInput}
              onChange={(e) => setStatementBalanceInput(e.target.value)}
              placeholder="0.00"
              className="mt-1 w-full bg-transparent text-xl font-bold font-mono tabular-nums text-gray-900 dark:text-white focus:outline-none border-b border-indigo-300 dark:border-indigo-700 pb-0.5"
            />
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
              Enter the closing balance from your bank app or cash count
            </p>
          </div>

          <div className="p-4">
            <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400">Live Statement Variance</p>
            <p
              data-testid="studio-variance-value"
              className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                varianceAnalysis.isMatched
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : varianceAnalysis.variance > 0
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {varianceAnalysis.isMatched
                ? `0.00 ${currency}`
                : `${varianceAnalysis.variance > 0 ? '+' : ''}${fmt(varianceAnalysis.variance)} ${currency}`}
            </p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1 font-mono tabular-nums">
              {varianceAnalysis.isMatched
                ? 'Exact match · Ready to verify'
                : `${varianceAnalysis.variancePercent.toFixed(2)}% drift · Cleared gap ${varianceAnalysis.clearedGap >= 0 ? '+' : ''}${fmt(varianceAnalysis.clearedGap)}`}
            </p>
          </div>
        </div>

        {/* Sub-view Content */}
        <div className="p-4 sm:p-5 space-y-4 flex-1">
          {studioTab === 'clearing' && (
            <>
              {/* Smart Discrepancy Detective */}
              {clues.length > 0 && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
                      <Wrench className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                      <span>Discrepancy Detective ({clues.length} clue{clues.length === 1 ? '' : 's'} found)</span>
                    </div>
                    {highlightedTxIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setHighlightedTxIds([])}
                        className="text-[11px] font-medium text-amber-700 dark:text-amber-300 hover:underline"
                      >
                        Clear highlight
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-amber-200/60 dark:divide-amber-900/40">
                    {clues.map((clue) => (
                      <div key={clue.id} className="py-1.5 flex flex-wrap items-start justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-gray-900 dark:text-white">{clue.title}</p>
                          <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-snug">{clue.detail}</p>
                        </div>
                        {clue.relatedTxIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setTxWindow('all');
                              setTxSearch('');
                              setHighlightedTxIds(clue.relatedTxIds);
                            }}
                            className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                          >
                            Highlight row{clue.relatedTxIds.length > 1 ? 's' : ''}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Cleared vs Statement Progress Bar + Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={txSearch}
                      onChange={(e) => setTxSearch(e.target.value)}
                      placeholder="Filter entries..."
                      aria-label="Filter wallet transactions"
                      className="h-8 pl-8 pr-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 w-44"
                    />
                  </div>
                  <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden text-[11px]">
                    {(
                      [
                        { id: 'since_last', label: 'Since Check' },
                        { id: '30d', label: '30d' },
                        { id: '90d', label: '90d' },
                        { id: 'all', label: 'All' },
                      ] as const
                    ).map((win) => (
                      <button
                        key={win.id}
                        type="button"
                        onClick={() => setTxWindow(win.id)}
                        className={`px-2 py-1 font-medium transition-colors ${
                          txWindow === win.id
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                      >
                        {win.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3 font-mono tabular-nums text-[11px] text-gray-600 dark:text-gray-300">
                  <span>
                    Cleared: <strong>{varianceAnalysis.clearedCount}/{windowedTransactions.length}</strong>
                  </span>
                  <span>
                    Cleared Book: <strong>{fmt(varianceAnalysis.clearedBookBalance)}</strong>
                  </span>
                  <span
                    className={
                      varianceAnalysis.isClearedMatched
                        ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                        : 'text-amber-600 dark:text-amber-400 font-bold'
                    }
                  >
                    Gap: {varianceAnalysis.clearedGap >= 0 ? '+' : ''}
                    {fmt(varianceAnalysis.clearedGap)}
                  </span>
                </div>
              </div>

              {/* Interactive Clearing Table */}
              <div className="rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 bg-gray-50 dark:bg-gray-800/60 border-b border-gray-200 dark:border-gray-800 text-[11px] font-semibold text-gray-500 dark:text-gray-400">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setAllWindowedCleared(true)}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Clear all
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setAllWindowedCleared(false)}
                      className="text-gray-600 dark:text-gray-300 hover:underline"
                    >
                      Unclear all
                    </button>
                  </div>
                  <span>Uncheck pending items not yet on bank statement</span>
                </div>

                {windowedTransactions.length === 0 ? (
                  <div className="p-6 text-center text-xs text-gray-500 dark:text-gray-400">
                    No ledger transactions in this window. Switch to <strong>All</strong> or record entries to clear them.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800/70">
                    {windowedTransactions.map((tx) => {
                      const isCleared = clearedSet.has(tx.id);
                      const isHighlighted = highlightedTxIds.includes(tx.id);
                      const impact = getWalletLedgerSignedImpact(tx, selectedWallet.id);
                      return (
                        <label
                          key={tx.id}
                          className={`flex items-center justify-between gap-3 px-3 py-2 text-xs cursor-pointer transition-colors ${
                            isHighlighted
                              ? 'bg-amber-50 dark:bg-amber-950/35'
                              : !isCleared
                              ? 'bg-gray-50/70 dark:bg-gray-800/30 opacity-75'
                              : 'hover:bg-gray-50 dark:hover:bg-gray-800/40'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={isCleared}
                              onChange={() => toggleClearedTx(tx.id)}
                              className="rounded border-gray-300 dark:border-gray-600 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5 shrink-0"
                            />
                            <span className="font-mono text-[11px] text-gray-500 dark:text-gray-400 tabular-nums shrink-0">
                              {getTxDateIso(tx)}
                            </span>
                            <div className="min-w-0">
                              <span className="font-medium text-gray-900 dark:text-gray-100 truncate block">
                                {tx.notes || tx.category || tx.type}
                              </span>
                              <span className="text-[10px] text-gray-500 dark:text-gray-400">
                                {tx.category || tx.type}
                                {!isCleared ? ' · Pending / Uncleared' : ''}
                              </span>
                            </div>
                          </div>
                          <span
                            className={`font-mono font-semibold tabular-nums shrink-0 ${
                              impact >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {impact >= 0 ? '+' : ''}
                            {fmt(impact)} {currency}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {studioTab === 'paste_compare' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-gray-900 dark:text-white">
                    Quick Bank Statement Line Matcher
                  </h4>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">
                    Paste CSV, TSV, or semicolon lines (Date, Description, Amount) to instantly spot missing entries on {selectedWallet.name}.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={loadSampleStatementPaste}
                  className="text-xs h-7"
                >
                  Load Sample Lines
                </Button>
              </div>

              <textarea
                rows={4}
                value={pastedStatement}
                onChange={(e) => setPastedStatement(e.target.value)}
                placeholder={`Date,Description,Amount,Currency\n${new Date().toISOString().slice(0, 10)},Marjane Market,-420.50,${currency}\n${new Date().toISOString().slice(0, 10)},Bank Fee,-35.00,${currency}`}
                className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-2.5 text-xs font-mono text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />

              {pasteComparison ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg border border-gray-200 dark:border-gray-800 p-2.5">
                      <span className="text-[11px] text-gray-500 dark:text-gray-400">Matched in Ledger</span>
                      <p className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {pasteComparison.matched.length} / {pasteComparison.parsedCount}
                      </p>
                    </div>
                    <div className="rounded-lg border border-gray-200 dark:border-gray-800 p-2.5">
                      <span className="text-[11px] text-gray-500 dark:text-gray-400">Missing in TrueSpend</span>
                      <p className="text-base font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                        {pasteComparison.missingInLedger.length} ({fmt(pasteComparison.missingInLedgerNet)} {currency})
                      </p>
                    </div>
                    <div className="rounded-lg border border-gray-200 dark:border-gray-800 p-2.5">
                      <span className="text-[11px] text-gray-500 dark:text-gray-400">Only in Ledger</span>
                      <p className="text-base font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                        {pasteComparison.onlyInLedger.length}
                      </p>
                    </div>
                  </div>

                  {pasteComparison.missingInLedger.length > 0 && (
                    <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 overflow-hidden">
                      <div className="px-3 py-1.5 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                        Missing in TrueSpend — Click to post directly into {selectedWallet.name}
                      </div>
                      <div className="divide-y divide-gray-100 dark:divide-gray-800 max-h-44 overflow-y-auto">
                        {pasteComparison.missingInLedger.map((line) => (
                          <div key={line.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                            <div className="min-w-0">
                              <span className="font-mono text-[11px] text-gray-500 mr-2">{line.date}</span>
                              <span className="font-medium text-gray-900 dark:text-gray-100">{line.description}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`font-mono font-bold tabular-nums ${
                                  line.amount >= 0 ? 'text-emerald-600' : 'text-rose-600'
                                }`}
                              >
                                {line.amount >= 0 ? '+' : ''}
                                {fmt(line.amount)} {line.currency}
                              </span>
                              <Button
                                type="button"
                                size="sm"
                                disabled={postingLineId === line.id}
                                onClick={() => handlePostMissingStatementLine(line)}
                                className="h-6 px-2 text-[11px] bg-indigo-600 hover:bg-indigo-700 text-white gap-1"
                              >
                                <Plus className="h-3 w-3" />
                                {postingLineId === line.id ? 'Posting...' : 'Post'}
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {pasteComparison.matched.length > 0 && (
                    <div className="rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">
                      <div className="px-3 py-1.5 bg-gray-50 dark:bg-gray-800/60 text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                        Auto-Matched Statement Lines ({pasteComparison.matched.length})
                      </div>
                      <div className="divide-y divide-gray-100 dark:divide-gray-800 max-h-36 overflow-y-auto">
                        {pasteComparison.matched.map(({ line, transaction, dateDiffDays }) => (
                          <div key={line.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                            <div className="min-w-0 truncate">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 inline mr-1.5" />
                              <span className="font-mono text-[11px] text-gray-500 mr-1.5">{line.date}</span>
                              <span className="text-gray-800 dark:text-gray-200">{line.description}</span>
                              <span className="text-[10px] text-gray-400 ml-1.5">
                                ↔ {transaction.notes || transaction.category} ({dateDiffDays === 0 ? 'same day' : `±${dateDiffDays}d`})
                              </span>
                            </div>
                            <span className="font-mono tabular-nums font-semibold text-gray-700 dark:text-gray-300 shrink-0">
                              {line.amount >= 0 ? '+' : ''}
                              {fmt(line.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Paste at least one valid dated row above to compare against your TrueSpend ledger.
                </p>
              )}
            </div>
          )}

          {studioTab === 'history' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-gray-900 dark:text-white">
                  Reconciliation Checkpoints &amp; Adjustments ({walletCheckpoints.length + ledgerReconAdjustments.length})
                </h4>
                <span className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">
                  {selectedWallet.name}
                </span>
              </div>

              {walletCheckpoints.length === 0 && ledgerReconAdjustments.length === 0 ? (
                <div className="rounded-lg border border-dashed border-gray-200 dark:border-gray-700 p-6 text-center text-xs text-gray-500 dark:text-gray-400">
                  <Clock className="h-5 w-5 mx-auto mb-1.5 text-gray-400" />
                  No reconciliation checkpoints recorded for {selectedWallet.name} yet. Confirm a balance match or post an adjustment below to start your audit trail.
                </div>
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-gray-800 rounded-lg border border-gray-200 dark:border-gray-800 max-h-64 overflow-y-auto">
                  {walletCheckpoints.map((chk) => (
                    <div key={chk.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900 dark:text-white">
                          {chk.resolutionMode === 'exact_match'
                            ? 'Exact Balance Verified'
                            : chk.resolutionMode === 'baseline_adjustment'
                            ? 'Opening Baseline Reconciled'
                            : 'Categorized Ledger Adjustment'}
                          {chk.category ? ` · ${chk.category}` : ''}
                        </p>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                          {new Date(chk.reconciledAt).toLocaleString()} · {chk.memo || `${chk.clearedCount} entries cleared`}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p className="font-bold text-gray-900 dark:text-white">
                          {fmt(chk.statementBalance)} {chk.currency}
                        </p>
                        <p
                          className={`text-[11px] ${
                            Math.abs(chk.variance) < 0.01
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-indigo-600 dark:text-indigo-400'
                          }`}
                        >
                          {Math.abs(chk.variance) < 0.01
                            ? 'Δ 0.00 matched'
                            : `Resolved ${chk.variance >= 0 ? '+' : ''}${fmt(chk.variance)}`}
                        </p>
                      </div>
                    </div>
                  ))}
                  {ledgerReconAdjustments.map((tx) => {
                    const impact = getWalletLedgerSignedImpact(tx, selectedWallet.id);
                    return (
                      <div key={tx.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs bg-gray-50/40 dark:bg-gray-800/20">
                        <div className="min-w-0">
                          <p className="font-medium text-gray-800 dark:text-gray-200 truncate">
                            {tx.notes || tx.category}
                          </p>
                          <p className="text-[11px] text-gray-500 dark:text-gray-400">
                            Ledger Entry · {getTxDateIso(tx)} · {tx.category}
                          </p>
                        </div>
                        <span
                          className={`font-mono font-semibold tabular-nums shrink-0 ${
                            impact >= 0 ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {impact >= 0 ? '+' : ''}
                          {fmt(impact)} {currency}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Resolution Action Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-gray-100 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-950/40 space-y-3 rounded-b-xl">
          {!varianceAnalysis.isMatched && isStatementValid && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-gray-600 dark:text-gray-400">
                  Adjustment Category
                </label>
                <Select
                  value={adjustmentCategory}
                  onChange={(e) => setAdjustmentCategory(e.target.value)}
                  className="text-xs h-8 bg-white dark:bg-gray-900"
                >
                  <option value="📥 Income">📥 Income / Unlogged Inflow</option>
                  {expenseCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-gray-600 dark:text-gray-400">
                  Posting Date
                </label>
                <Input
                  type="date"
                  value={adjustmentDate}
                  onChange={(e) => setAdjustmentDate(e.target.value)}
                  className="text-xs h-8 bg-white dark:bg-gray-900 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-gray-600 dark:text-gray-400">
                  Reconciliation Memo
                </label>
                <Input
                  type="text"
                  value={adjustmentMemo}
                  onChange={(e) => setAdjustmentMemo(e.target.value)}
                  placeholder="e.g. Monthly bank fees, FX spread, ATM cash"
                  className="text-xs h-8 bg-white dark:bg-gray-900"
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-gray-600 dark:text-gray-300 flex items-center gap-1.5">
              {varianceAnalysis.isMatched ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Statement matches book balance exactly. Stamp this checkpoint to update verification status.</span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    {varianceAnalysis.variance < 0
                      ? `Bank has ${fmt(varianceAnalysis.absVariance)} ${currency} less than TrueSpend (missing expense, fee, or withdrawal).`
                      : `Bank has ${fmt(varianceAnalysis.absVariance)} ${currency} more than TrueSpend (missing inflow or refund).`}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {varianceAnalysis.isMatched ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={handleConfirmExactMatch}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs whitespace-nowrap"
                >
                  {isSubmitting ? 'Verifying...' : 'Confirm Balance Verified'}
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSubmitting}
                    onClick={handleAskSpexAudit}
                    className="text-xs whitespace-nowrap gap-1"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                    Audit with Spex AI
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSubmitting || !isStatementValid}
                    onClick={() => handleResolveAdjustment('baseline_adjustment')}
                    className="text-xs whitespace-nowrap"
                  >
                    Adjust Baseline ({varianceAnalysis.variance >= 0 ? '+' : ''}
                    {fmt(varianceAnalysis.variance)})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSubmitting || !isStatementValid}
                    onClick={() => handleResolveAdjustment('categorized_adjustment')}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs whitespace-nowrap"
                  >
                    {isSubmitting
                      ? 'Posting...'
                      : `Post ${varianceAnalysis.variance > 0 ? 'Income' : 'Expense'} Adjustment`}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
