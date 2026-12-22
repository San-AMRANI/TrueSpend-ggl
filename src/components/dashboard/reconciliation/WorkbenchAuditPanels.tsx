import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  CheckCheck,
  CheckCircle2,
  FileSpreadsheet,
  GitMerge,
  Globe,
  Inbox,
  RefreshCw,
  Scale,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { StatusBadge } from '../../ui/StatusBadge';
import type { Transaction, Wallet, WalletsWorkbenchSection } from '../../../types';
import { dashboardService } from '../../../services/api/dashboardService';
import { expenseCategories } from '../../../lib/categories';
import {
  evaluateCaptureSafety,
  getCaptureSourceLabel,
  isPendingReviewStatus,
  matchesReviewInboxFilter,
  scoreDuplicateCandidate,
  type ReviewInboxFilterMode,
} from '../../../features/capture/domain/reviewLifecycle';

const toSafeNum = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const fmtFixed = (value: unknown, decimals = 2): string =>
  toSafeNum(value, 0).toFixed(decimals);

interface WorkbenchAuditPanelsProps {
  activeSection: WalletsWorkbenchSection;
  wallets: Wallet[];
  transactions: Transaction[];
  token: string | null;
  workbench: any;
  reviewInbox: any;
  onSelectSection: (section: WalletsWorkbenchSection) => void;
  onOpenReconcileForWallet: (walletId: string) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const WorkbenchAuditPanels: React.FC<WorkbenchAuditPanelsProps> = ({
  activeSection,
  wallets,
  transactions,
  token,
  workbench,
  reviewInbox,
  onSelectSection,
  onOpenReconcileForWallet,
  onNotice,
  onError,
}) => {
  // Statement import state
  const [stmtWalletId, setStmtWalletId] = useState<string>('');
  const [stmtCsvText, setStmtCsvText] = useState<string>('');
  const [stmtFileName, setStmtFileName] = useState<string>('bank_statement.csv');
  const [stmtOpeningBal, setStmtOpeningBal] = useState<string>('');
  const [stmtClosingBal, setStmtClosingBal] = useState<string>('');
  const [stmtRowFilter, setStmtRowFilter] = useState<'all' | 'actionable' | 'matched' | 'resolved'>('all');
  const [stmtSearch, setStmtSearch] = useState<string>('');
  const [stmtLinkSelection, setStmtLinkSelection] = useState<Record<string, string>>({});
  const [isDraggingCsv, setIsDraggingCsv] = useState(false);
  const [bulkStmtBusy, setBulkStmtBusy] = useState(false);

  // Review Inbox state
  const [reviewStatusFilter, setReviewStatusFilter] = useState<ReviewInboxFilterMode>('pending');
  const [reviewSearch, setReviewSearch] = useState<string>('');
  const [reviewSourceFilter, setReviewSourceFilter] = useState<string>('all');
  const [reviewEdits, setReviewEdits] = useState<
    Record<
      string,
      {
        description?: string;
        amount?: string;
        category?: string;
        walletId?: string;
        linkedTxId?: string;
        dismissReason?: string;
      }
    >
  >({});
  const [expandedProvenance, setExpandedProvenance] = useState<Record<string, boolean>>({});
  const [bulkReviewBusy, setBulkReviewBusy] = useState(false);
  const [showBulkApprovePreview, setShowBulkApprovePreview] = useState(false);

  // Journal filter
  const [journalSearch, setJournalSearch] = useState('');

  // External wealth & FX state
  const [wealthName, setWealthName] = useState('');
  const [wealthType, setWealthType] = useState<'Asset' | 'Liability'>('Asset');
  const [wealthCategory, setWealthCategory] = useState('Property');
  const [wealthAmountMad, setWealthAmountMad] = useState('');
  const [wealthCurrency, setWealthCurrency] = useState('MAD');
  const [wealthIsLiquid, setWealthIsLiquid] = useState(false);
  const [wealthFilter, setWealthFilter] = useState<'all' | 'assets' | 'liabilities' | 'stale'>('all');
  const [fxBaseCurrency, setFxBaseCurrency] = useState('USD');
  const [fxRateInput, setFxRateInput] = useState('10.00');
  const [fxConvertAmount, setFxConvertAmount] = useState('100');

  // Counterparties state
  const [cpName, setCpName] = useState('');
  const [cpType, setCpType] = useState<'merchant' | 'person' | 'employer' | 'financial_institution' | 'service_provider'>('merchant');
  const [cpAliases, setCpAliases] = useState('');
  const [cpDefaultCat, setCpDefaultCat] = useState('');
  const [cpSearch, setCpSearch] = useState('');
  const [cpTypeFilter, setCpTypeFilter] = useState<string>('all');
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');

  const previewRowCount = useMemo(() => {
    const lines = stmtCsvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length <= 1) return lines.length;
    return /date/i.test(lines[0]) ? lines.length - 1 : lines.length;
  }, [stmtCsvText]);

  const loadSampleStatementCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    setStmtFileName(`sample_${today}.csv`);
    setStmtCsvText(
      `Date,Description,Amount,Currency\n${today},Marjane Supermarket,-420.50,MAD\n${today},CIH Card Fee,-25.00,MAD\n${today},Freelance Deposit,2500.00,MAD`,
    );
  };

  if (activeSection === 'statement_import') {
    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Statement CSV / TSV Import &amp; Transaction Matching
            </h4>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Drop a bank export or paste rows. SHA-256 deduplication skips re-imports and routes unmatched entries for 1-click linking or posting.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadSampleStatementCsv}
              className="text-xs h-8"
            >
              Load Sample CSV
            </Button>
            <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-xs font-semibold cursor-pointer hover:bg-indigo-100 dark:hover:bg-indigo-950/60">
              <Upload className="h-3.5 w-3.5" />
              Choose File
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setStmtFileName(f.name);
                  const txt = await f.text();
                  setStmtCsvText(txt);
                }}
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <Select
            value={stmtWalletId}
            onChange={(e) => setStmtWalletId(e.target.value)}
            className="text-xs"
          >
            <option value="">Target Wallet (Primary Default)</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.currency || 'MAD'})
              </option>
            ))}
          </Select>
          <Input
            type="text"
            value={stmtFileName}
            onChange={(e) => setStmtFileName(e.target.value)}
            placeholder="Statement filename"
            className="text-xs"
          />
          <Input
            type="number"
            step="0.01"
            value={stmtOpeningBal}
            onChange={(e) => setStmtOpeningBal(e.target.value)}
            placeholder="Opening balance (opt)"
            className="text-xs font-mono"
          />
          <Input
            type="number"
            step="0.01"
            value={stmtClosingBal}
            onChange={(e) => setStmtClosingBal(e.target.value)}
            placeholder="Closing balance (opt)"
            className="text-xs font-mono"
          />
          <Button
            type="button"
            size="sm"
            disabled={workbench.loadingSection === 'statement_import' || !stmtCsvText.trim()}
            onClick={async () => {
              const targetWalletId = stmtWalletId || wallets.find((w) => w.isMain)?.id || wallets[0]?.id;
              if (!targetWalletId) {
                onError('Please create a wallet before importing a statement.');
                return;
              }
              const ext = stmtFileName.toLowerCase().endsWith('.tsv') ? 'TSV' : 'CSV';
              const openNum = stmtOpeningBal.trim() !== '' ? Number(stmtOpeningBal) : undefined;
              const closeNum = stmtClosingBal.trim() !== '' ? Number(stmtClosingBal) : undefined;
              const res = await workbench.importStatement({
                walletId: targetWalletId,
                fileName: stmtFileName.trim() || 'statement.csv',
                fileFormat: ext,
                rawContent: stmtCsvText,
                ...(Number.isFinite(openNum) ? { statementOpeningBalance: openNum } : {}),
                ...(Number.isFinite(closeNum) ? { statementClosingBalance: closeNum } : {}),
              });
              if (res) {
                setStmtCsvText('');
                setStmtOpeningBal('');
                setStmtClosingBal('');
                const varianceStr =
                  res.batch.reconciledVariance && Math.abs(Number(res.batch.reconciledVariance)) >= 0.01
                    ? ` Variance vs closing: ${Number(res.batch.reconciledVariance).toFixed(2)}.`
                    : '';
                onNotice(
                  `Statement imported: ${res.batch.matchedCount} matched, ${res.batch.unmatchedCount} unmatched, ${res.batch.ambiguousCount} ambiguous, ${res.batch.duplicateCount} duplicates.${varianceStr}`,
                );
              }
            }}
            className="bg-indigo-600 text-white hover:bg-indigo-700 text-xs whitespace-nowrap"
          >
            {workbench.loadingSection === 'statement_import'
              ? 'Importing...'
              : previewRowCount > 0
              ? `Import ${previewRowCount} Row${previewRowCount === 1 ? '' : 's'}`
              : 'Match & Import'}
          </Button>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingCsv(true);
          }}
          onDragLeave={() => setIsDraggingCsv(false)}
          onDrop={async (e) => {
            e.preventDefault();
            setIsDraggingCsv(false);
            const file = e.dataTransfer.files?.[0];
            if (!file) return;
            setStmtFileName(file.name);
            setStmtCsvText(await file.text());
          }}
          className={`rounded-lg border transition-colors ${
            isDraggingCsv
              ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/20'
              : 'border-gray-200 dark:border-gray-700'
          }`}
        >
          <textarea
            rows={4}
            value={stmtCsvText}
            onChange={(e) => setStmtCsvText(e.target.value)}
            placeholder={'Drop a .csv/.tsv file here or paste:\nDate,Description,Amount,Currency\n2026-12-10,Marjane Market,-420.50,MAD\n2026-12-12,Employer Salary,12000.00,MAD'}
            className="w-full rounded-lg bg-gray-50/70 dark:bg-gray-800/70 p-2.5 text-xs font-mono text-gray-900 dark:text-gray-100 focus:outline-none"
          />
        </div>

        {workbench.statementBatches.length > 0 && (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-gray-800 dark:text-gray-200">
                  Imported Batches ({workbench.statementBatches.length})
                </span>
                <div className="relative">
                  <Search className="h-3 w-3 text-gray-400 absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={stmtSearch}
                    onChange={(e) => setStmtSearch(e.target.value)}
                    placeholder="Search rows..."
                    className="h-7 pl-6 pr-2 rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-[11px] text-gray-900 dark:text-white w-36"
                  />
                </div>
              </div>
              <div className="flex items-center gap-1 text-[11px]">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'actionable', label: 'Needs Action' },
                    { id: 'matched', label: 'Matched' },
                    { id: 'resolved', label: 'Resolved' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStmtRowFilter(f.id)}
                    className={`px-2 py-1 rounded font-medium ${
                      stmtRowFilter === f.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 max-h-96 overflow-y-auto pr-0.5">
              {workbench.statementBatches.slice(0, 6).map((batch: any) => {
                const actionableRows = (batch.rows || []).filter(
                  (r: any) => r.matchStatus === 'unmatched' || r.matchStatus === 'ambiguous',
                );
                const resolvedCount = (batch.rows || []).filter(
                  (r: any) =>
                    r.matchStatus === 'confirmed_linked' ||
                    r.matchStatus === 'confirmed_created' ||
                    r.matchStatus === 'ignored' ||
                    r.matchStatus === 'matched',
                ).length;
                const progressPct =
                  batch.totalRows > 0 ? Math.min(100, Math.round((resolvedCount / batch.totalRows) * 100)) : 100;

                const filteredRows = (batch.rows || []).filter((r: any) => {
                  if (stmtRowFilter === 'actionable' && r.matchStatus !== 'unmatched' && r.matchStatus !== 'ambiguous') {
                    return false;
                  }
                  if (stmtRowFilter === 'matched' && r.matchStatus !== 'matched') return false;
                  if (
                    stmtRowFilter === 'resolved' &&
                    r.matchStatus !== 'confirmed_linked' &&
                    r.matchStatus !== 'confirmed_created' &&
                    r.matchStatus !== 'ignored'
                  ) {
                    return false;
                  }
                  if (stmtSearch.trim()) {
                    const hay = `${r.rowDate} ${r.description} ${r.amount} ${r.matchStatus}`.toLowerCase();
                    if (!hay.includes(stmtSearch.trim().toLowerCase())) return false;
                  }
                  return true;
                });

                return (
                  <div key={batch.id} className="rounded-lg border border-gray-200 dark:border-gray-800 p-3 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-gray-900 dark:text-white">{batch.fileName}</span>
                        <span className="ml-2 text-[11px] text-gray-500 font-mono tabular-nums">
                          {batch.totalRows} rows · {progressPct}% reconciled
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-gray-500">
                        <span className="text-emerald-600 dark:text-emerald-400">Matched {batch.matchedCount}</span>
                        <span>·</span>
                        <span className="text-amber-600 dark:text-amber-400">Unmatched {batch.unmatchedCount}</span>
                        <span>·</span>
                        <span>Dup {batch.duplicateCount}</span>
                        {actionableRows.length > 0 && (
                          <button
                            type="button"
                            disabled={bulkStmtBusy}
                            onClick={async () => {
                              setBulkStmtBusy(true);
                              try {
                                for (const row of actionableRows.slice(0, 15)) {
                                  if (row.suggestedTransactionId) {
                                    await workbench.resolveRow(row.id, {
                                      action: 'confirm_match',
                                      linkedTransactionId: row.suggestedTransactionId,
                                    });
                                  } else {
                                    await workbench.resolveRow(row.id, { action: 'create_transaction' });
                                  }
                                }
                                onNotice(`Bulk-resolved ${Math.min(actionableRows.length, 15)} statement rows.`);
                              } finally {
                                setBulkStmtBusy(false);
                              }
                            }}
                            className="ml-1 text-indigo-600 dark:text-indigo-400 font-sans font-semibold hover:underline"
                          >
                            {bulkStmtBusy ? 'Resolving...' : `Resolve All (${actionableRows.length})`}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="w-full h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                      <div className="h-full bg-emerald-500 transition-all" style={{ width: `${progressPct}%` }} />
                    </div>

                    {filteredRows.length === 0 ? (
                      <p className="text-[11px] text-gray-400 py-1">No rows match the current filter.</p>
                    ) : (
                      <div className="divide-y divide-gray-100 dark:divide-gray-800/70">
                        {filteredRows.slice(0, 20).map((row: any) => {
                          const signedAmt = Number(row.amount || 0);
                          const selectedLinkId = stmtLinkSelection[row.id] ?? row.suggestedTransactionId ?? '';
                          const canResolve =
                            row.matchStatus === 'unmatched' ||
                            row.matchStatus === 'ambiguous' ||
                            row.matchStatus === 'matched';
                          return (
                            <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                              <div className="min-w-0 flex-1">
                                <span className="font-mono text-[11px] text-gray-500 mr-2">{row.rowDate}</span>
                                <span className="font-medium text-gray-800 dark:text-gray-200">{row.description}</span>
                                {row.linkedTransactionId && (
                                  <span className="ml-2 text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
                                    Linked {row.linkedTransactionId.slice(0, 8)}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <span
                                  className={`font-mono font-bold tabular-nums ${
                                    signedAmt < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {signedAmt >= 0 ? '+' : ''}
                                  {fmtFixed(signedAmt, 2)} {row.currency || 'MAD'}
                                </span>
                                <span className="text-[10px] font-medium text-gray-500 capitalize">
                                  · {(row.matchStatus || 'unmatched').replace(/_/g, ' ')}
                                </span>
                                {canResolve && (
                                  <>
                                    {transactions.length > 0 && (
                                      <select
                                        value={selectedLinkId}
                                        onChange={(e) =>
                                          setStmtLinkSelection((prev) => ({ ...prev, [row.id]: e.target.value }))
                                        }
                                        className="max-w-[140px] rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-1.5 py-0.5 text-[10px]"
                                      >
                                        <option value="">Link existing tx...</option>
                                        {transactions.slice(0, 30).map((t) => (
                                          <option key={t.id} value={t.id}>
                                            {(t.createdAt || '').slice(0, 10)} · {(t.notes || t.category || t.type).slice(0, 18)} ({fmtFixed(t.amount, 0)})
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                    {selectedLinkId && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          workbench.resolveRow(row.id, {
                                            action: 'confirm_match',
                                            linkedTransactionId: selectedLinkId,
                                          })
                                        }
                                        className="text-[11px] font-semibold text-emerald-600 hover:underline"
                                      >
                                        Link
                                      </button>
                                    )}
                                    {(row.matchStatus === 'unmatched' || row.matchStatus === 'ambiguous') && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => workbench.resolveRow(row.id, { action: 'create_transaction' })}
                                          className="text-[11px] font-semibold text-indigo-600 hover:underline"
                                        >
                                          + Post
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => workbench.resolveRow(row.id, { action: 'ignore' })}
                                          className="text-[11px] text-gray-500 hover:underline"
                                        >
                                          Ignore
                                        </button>
                                      </>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (activeSection === 'review_inbox') {
    const recentLedgerForDupCheck = transactions.slice(0, 60).map((tx) => ({
      amount: tx.amount,
      date: (tx.createdAt || '').slice(0, 10),
      description: tx.notes || tx.category || '',
      type: tx.type,
      walletId: tx.walletId,
    }));

    const enrichedReviewItems = (reviewInbox.items || []).map((item: any) => {
      let bestDupScore = 0;
      if (isPendingReviewStatus(item.status)) {
        for (const ledgerTx of recentLedgerForDupCheck) {
          const dup = scoreDuplicateCandidate(
            {
              amount: item.parsedAmount,
              date: item.parsedDate,
              description: item.parsedDescription,
              type: item.parsedType,
              walletId: item.walletId,
            },
            ledgerTx
          );
          if (dup.score > bestDupScore) bestDupScore = dup.score;
        }
      }
      const safety = evaluateCaptureSafety({
        status: item.status,
        sourceType: item.sourceType,
        confidenceScore: item.confidenceScore,
        parsedAmount: item.parsedAmount,
        parsedDescription: item.parsedDescription,
        parsedCategory: item.parsedCategory,
        walletId: item.walletId,
        duplicateScore: bestDupScore,
      });
      return { item, safety };
    });

    const pendingEnriched = enrichedReviewItems.filter((entry: any) =>
      isPendingReviewStatus(entry.item.status)
    );
    const safeBulkEligible = pendingEnriched.filter(
      (entry: any) => entry.safety.eligibleForSafeBulkApprove
    );
    const needsCorrectionCount = pendingEnriched.filter(
      (entry: any) => entry.safety.needsCorrection
    ).length;
    const possibleDupCount = enrichedReviewItems.filter((entry: any) =>
      matchesReviewInboxFilter(entry.item.status, 'possible_duplicate', entry.safety)
    ).length;
    const failedCount = enrichedReviewItems.filter((entry: any) =>
      matchesReviewInboxFilter(entry.item.status, 'failed', entry.safety)
    ).length;
    const completedCount = enrichedReviewItems.filter((entry: any) =>
      matchesReviewInboxFilter(entry.item.status, 'completed', entry.safety)
    ).length;

    const pendingTotal = pendingEnriched.reduce(
      (sum: number, entry: any) => sum + Math.abs(Number(entry.item.parsedAmount || 0)),
      0
    );

    const displayedReviewItems = enrichedReviewItems.filter(({ item, safety }: any) => {
      if (!matchesReviewInboxFilter(item.status, reviewStatusFilter, safety)) {
        return false;
      }
      if (reviewSourceFilter !== 'all' && item.sourceType !== reviewSourceFilter) {
        return false;
      }
      if (reviewSearch.trim()) {
        const hay = `${item.parsedDescription} ${item.parsedCategory} ${item.sourceType} ${item.parsedAmount}`.toLowerCase();
        if (!hay.includes(reviewSearch.trim().toLowerCase())) return false;
      }
      return true;
    });

    const reviewFilterTabs: Array<{ id: ReviewInboxFilterMode; label: string; count: number }> = [
      { id: 'pending', label: 'Pending', count: pendingEnriched.length },
      { id: 'needs_correction', label: 'Needs Fix', count: needsCorrectionCount },
      { id: 'possible_duplicate', label: 'Duplicates', count: possibleDupCount },
      { id: 'failed', label: 'Failed', count: failedCount },
      { id: 'completed', label: 'Completed', count: completedCount },
      { id: 'all', label: 'All', count: enrichedReviewItems.length },
    ];

    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Inbox className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Financial Review Inbox ({displayedReviewItems.length})
            </h4>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 font-mono tabular-nums">
              {pendingEnriched.length} awaiting triage · {fmtFixed(pendingTotal, 2)} MAD total · {safeBulkEligible.length} safe for bulk approve
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {safeBulkEligible.length > 0 && (
              <Button
                type="button"
                size="sm"
                disabled={bulkReviewBusy}
                onClick={() => setShowBulkApprovePreview((prev) => !prev)}
                className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                {showBulkApprovePreview
                  ? 'Hide Bulk Preview'
                  : `Review Safe Bulk (${Math.min(safeBulkEligible.length, 10)})`}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={reviewInbox.loading}
              onClick={() => reviewInbox.refresh()}
              className="h-8 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${reviewInbox.loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>

        {showBulkApprovePreview && safeBulkEligible.length > 0 && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Safe Bulk Approval Preview ({Math.min(safeBulkEligible.length, 10)} unambiguous items)
                </p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                  Only high-confidence, non-duplicate items below 1,500 MAD are included. High-impact and uncertain items remain one-by-one.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={bulkReviewBusy}
                  onClick={() => setShowBulkApprovePreview(false)}
                  className="h-7 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={bulkReviewBusy}
                  onClick={async () => {
                    setBulkReviewBusy(true);
                    try {
                      const defaultWalletId = wallets.find((w) => w.isMain)?.id || wallets[0]?.id || '';
                      const batch = safeBulkEligible.slice(0, 10);
                      for (const { item } of batch) {
                        await reviewInbox.decideItem(item.id, {
                          action: 'post_transaction',
                          walletId: item.walletId || defaultWalletId,
                          category: item.parsedCategory,
                          amount: Number(item.parsedAmount),
                          description: item.parsedDescription,
                        });
                      }
                      setShowBulkApprovePreview(false);
                      onNotice(`Approved & posted ${batch.length} verified inbox items.`);
                    } finally {
                      setBulkReviewBusy(false);
                    }
                  }}
                  className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {bulkReviewBusy ? 'Posting...' : 'Confirm & Post Batch'}
                </Button>
              </div>
            </div>
            <ul className="divide-y divide-emerald-200/70 dark:divide-emerald-900/40 text-xs">
              {safeBulkEligible.slice(0, 10).map(({ item, safety }: any) => (
                <li key={item.id} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="truncate text-emerald-950 dark:text-emerald-100 font-medium">
                    {item.parsedDescription} · <span className="text-emerald-700 dark:text-emerald-300">{item.parsedCategory}</span>
                  </span>
                  <span className="font-mono tabular-nums shrink-0 text-emerald-900 dark:text-emerald-200">
                    {fmtFixed(item.parsedAmount, 2)} {item.parsedCurrency || 'MAD'} ({Math.round(safety.normalizedConfidence * 100)}%)
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={reviewSearch}
                onChange={(e) => setReviewSearch(e.target.value)}
                placeholder="Search inbox..."
                aria-label="Search review inbox"
                className="h-8 pl-8 pr-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs w-44"
              />
            </div>
            <Select
              value={reviewSourceFilter}
              onChange={(e) => setReviewSourceFilter(e.target.value)}
              aria-label="Filter by capture source"
              className="h-8 text-xs w-40"
            >
              <option value="all">All Sources</option>
              <option value="bank_notification">Bank Notifications</option>
              <option value="receipt_ocr">OCR Receipts</option>
              <option value="voice_draft">Voice Drafts</option>
              <option value="statement_row">Statement Rows</option>
              <option value="rule_draft">Rule Drafts</option>
              <option value="suspected_duplicate">Possible Duplicates</option>
            </Select>
          </div>
          <div className="flex flex-wrap rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden text-xs">
            {reviewFilterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setReviewStatusFilter(tab.id)}
                className={`px-2.5 py-1 font-medium transition-colors ${
                  reviewStatusFilter === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
          </div>
        </div>

        {displayedReviewItems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-200 dark:border-gray-700 p-6 text-center text-xs text-gray-500">
            <CheckCircle2 className="h-5 w-5 text-emerald-500 mx-auto mb-1" />
            {reviewStatusFilter === 'pending'
              ? 'Inbox Zero! No captured items awaiting review.'
              : 'No review inbox records match your filters.'}
          </div>
        ) : (
          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {displayedReviewItems.map(({ item, safety }: any) => {
              const edit = reviewEdits[item.id] || {};
              const descVal = edit.description ?? item.parsedDescription;
              const amtVal = edit.amount ?? String(item.parsedAmount ?? '0');
              const catVal = edit.category ?? item.parsedCategory;
              const walletVal = edit.walletId ?? item.walletId ?? wallets.find((w) => w.isMain)?.id ?? wallets[0]?.id ?? '';
              const linkTxVal = edit.linkedTxId ?? item.linkedTransactionId ?? '';
              const isPending = isPendingReviewStatus(item.status);
              const isBusy = reviewInbox.busyId === item.id;
              const isProvOpen = Boolean(expandedProvenance[item.id]);
              const badgeStatus: 'positive' | 'negative' | 'warning' | 'info' | 'neutral' =
                item.status === 'Posted' || item.status === 'Linked'
                  ? 'positive'
                  : item.status === 'Rejected' || item.status === 'Duplicate'
                  ? 'neutral'
                  : safety.severity === 'high_risk'
                  ? 'negative'
                  : safety.severity === 'caution'
                  ? 'warning'
                  : 'info';

              return (
                <div
                  key={item.id}
                  className="rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/40 dark:bg-gray-800/30 p-3 text-xs space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-bold text-gray-900 dark:text-white text-sm">{item.parsedDescription}</span>
                      <StatusBadge status={badgeStatus} showDot>
                        {item.status}
                      </StatusBadge>
                      <span className="text-[11px] text-gray-500 dark:text-gray-400">
                        {getCaptureSourceLabel(item.sourceType)} · {item.parsedDate} ·{' '}
                        <span className="font-mono">{Math.round(safety.normalizedConfidence * 100)}% conf</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold tabular-nums text-sm text-gray-900 dark:text-white">
                        {Number(item.parsedAmount || 0).toFixed(2)} {item.parsedCurrency || 'MAD'}
                      </span>
                      {item.rawPayloadJson && (
                        <button
                          type="button"
                          onClick={() => setExpandedProvenance((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                          className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          {isProvOpen ? 'Hide Raw' : 'Provenance'}
                        </button>
                      )}
                    </div>
                  </div>

                  {isPending && safety.reviewReasons.length > 0 && (
                    <div className="rounded-md border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/25 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                      <span className="font-semibold">Why this needs review:</span>{' '}
                      {safety.reviewReasons.join(' · ')}
                    </div>
                  )}

                  {isProvOpen && item.rawPayloadJson && (
                    <pre className="rounded bg-gray-900 text-gray-100 p-2 text-[10px] font-mono overflow-x-auto max-h-28">
                      {item.rawPayloadJson}
                    </pre>
                  )}

                  {isPending ? (
                    <div className="space-y-2 pt-1.5 border-t border-gray-200/70 dark:border-gray-700/60">
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <Input
                          type="text"
                          value={descVal}
                          onChange={(e) =>
                            setReviewEdits((prev) => ({
                              ...prev,
                              [item.id]: { ...prev[item.id], description: e.target.value },
                            }))
                          }
                          placeholder="Description"
                          className="text-xs bg-white dark:bg-gray-900"
                        />
                        <Input
                          type="number"
                          step="0.01"
                          value={amtVal}
                          onChange={(e) =>
                            setReviewEdits((prev) => ({
                              ...prev,
                              [item.id]: { ...prev[item.id], amount: e.target.value },
                            }))
                          }
                          placeholder="Amount"
                          className="text-xs font-mono bg-white dark:bg-gray-900"
                        />
                        <Select
                          value={catVal}
                          onChange={(e) =>
                            setReviewEdits((prev) => ({
                              ...prev,
                              [item.id]: { ...prev[item.id], category: e.target.value },
                            }))
                          }
                          className="text-xs bg-white dark:bg-gray-900"
                        >
                          {!expenseCategories.includes(catVal as any) && <option value={catVal}>{catVal}</option>}
                          {expenseCategories.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </Select>
                        <Select
                          value={walletVal}
                          onChange={(e) =>
                            setReviewEdits((prev) => ({
                              ...prev,
                              [item.id]: { ...prev[item.id], walletId: e.target.value },
                            }))
                          }
                          className="text-xs bg-white dark:bg-gray-900"
                        >
                          {wallets.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name} ({w.currency || 'MAD'})
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <select
                            value={linkTxVal}
                            onChange={(e) =>
                              setReviewEdits((prev) => ({
                                ...prev,
                                [item.id]: { ...prev[item.id], linkedTxId: e.target.value },
                              }))
                            }
                            className="rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2 py-1 text-[11px] max-w-[200px]"
                          >
                            <option value="">Link to existing transaction...</option>
                            {transactions.slice(0, 40).map((tx) => (
                              <option key={tx.id} value={tx.id}>
                                {(tx.createdAt || '').slice(0, 10)} · {(tx.notes || tx.category || tx.type).slice(0, 22)} ({fmtFixed(tx.amount, 0)} MAD)
                              </option>
                            ))}
                          </select>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isBusy || !linkTxVal}
                            onClick={async () => {
                              await reviewInbox.decideItem(item.id, {
                                action: 'link_existing',
                                linkedTransactionId: linkTxVal,
                              });
                              onNotice(`Linked "${item.parsedDescription}" to existing transaction.`);
                            }}
                            className="h-7 px-2 text-[11px]"
                          >
                            Link Existing
                          </Button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={async () => {
                              await reviewInbox.decideItem(item.id, {
                                action: 'post_transaction',
                                walletId: walletVal,
                                category: catVal,
                                amount: Number(amtVal),
                                description: descVal,
                              });
                              onNotice(`Posted "${descVal}" to ledger & journal.`);
                            }}
                            className="h-7 px-2.5 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            {isBusy ? 'Posting...' : 'Confirm & Post'}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() =>
                              reviewInbox.decideItem(item.id, {
                                action: 'mark_duplicate',
                                decisionNotes: 'Marked duplicate from Review Inbox',
                              })
                            }
                            className="h-7 px-2 text-[11px]"
                          >
                            Duplicate
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() =>
                              reviewInbox.decideItem(item.id, {
                                action: 'reject',
                                decisionNotes: 'Rejected from Review Inbox',
                              })
                            }
                            className="h-7 px-2 text-[11px] text-rose-600"
                          >
                            Reject
                          </Button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    item.decisionNotes && <p className="text-[11px] text-gray-500 italic">Note: {item.decisionNotes}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (activeSection === 'journal_audit') {
    const filteredComparisons = (workbench.journalSummary?.walletComparison || []).filter((wc: any) =>
      journalSearch.trim()
        ? `${wc.walletName} ${wc.accountSubtype || ''} ${wc.currency || ''}`
            .toLowerCase()
            .includes(journalSearch.trim().toLowerCase())
        : true,
    );

    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Double-Entry Accounting Journal &amp; Trial Balance
            </h4>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Every financial event posts balanced Debit = Credit journal lines. Compare legacy wallet balances against journal-derived balances.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={workbench.loadingSection === 'journal_audit'}
            onClick={async () => {
              const res = await workbench.backfillJournal();
              if (res) {
                onNotice(`Backfilled ${res.backfilledCount} historical transactions into balanced double-entry journal lines.`);
              }
            }}
            className="bg-indigo-600 text-white hover:bg-indigo-700 text-xs"
          >
            {workbench.loadingSection === 'journal_audit' ? 'Backfilling...' : 'Backfill Historical Transactions'}
          </Button>
        </div>

        {workbench.journalSummary && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="p-3 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40">
                <span className="text-[11px] text-gray-500 dark:text-gray-400">Journal Entries</span>
                <p className="text-base font-bold font-mono text-gray-900 dark:text-white tabular-nums mt-0.5">
                  {toSafeNum(workbench.journalSummary.totalEntries)}
                  <span className="text-[11px] font-normal text-gray-500"> ({toSafeNum(workbench.journalSummary.totalLines)} lines)</span>
                </p>
              </div>
              <div className="p-3 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40">
                <span className="text-[11px] text-gray-500 dark:text-gray-400">Total Debits</span>
                <p className="text-base font-bold font-mono text-gray-900 dark:text-white tabular-nums mt-0.5">
                  {fmtFixed(workbench.journalSummary.totalDebitsMad, 2)} MAD
                </p>
              </div>
              <div className="p-3 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40">
                <span className="text-[11px] text-gray-500 dark:text-gray-400">Total Credits</span>
                <p className="text-base font-bold font-mono text-gray-900 dark:text-white tabular-nums mt-0.5">
                  {fmtFixed(workbench.journalSummary.totalCreditsMad, 2)} MAD
                </p>
              </div>
              <div className="p-3 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40">
                <span className="text-[11px] text-gray-500 dark:text-gray-400">Trial Balance Equation</span>
                <p
                  className={`text-base font-bold mt-0.5 ${
                    workbench.journalSummary.isSystemBalanced ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {workbench.journalSummary.isSystemBalanced
                    ? '100% Balanced'
                    : `${toSafeNum(workbench.journalSummary.imbalancedEntriesCount)} Imbalanced`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                Wallet Ledger vs Double-Entry Journal Audit
              </span>
              <div className="relative">
                <Search className="h-3 w-3 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={journalSearch}
                  onChange={(e) => setJournalSearch(e.target.value)}
                  placeholder="Filter wallet..."
                  className="h-7 pl-7 pr-2.5 rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-[11px] w-40"
                />
              </div>
            </div>

            <div className="rounded-lg border border-gray-200 dark:border-gray-800 divide-y divide-gray-100 dark:divide-gray-800 max-h-64 overflow-y-auto">
              {filteredComparisons.map((wc: any) => {
                const legacyBal = toSafeNum(wc?.legacyBalanceMad ?? wc?.legacyBalance, 0);
                const journalBal = toSafeNum(wc?.journalComputedBalanceMad ?? wc?.journalBalance, 0);
                const discrepancy = toSafeNum(wc?.discrepancyMad ?? wc?.variance, journalBal - legacyBal);
                const hasGap = Math.abs(discrepancy) >= 0.01;
                return (
                  <div key={wc.walletId} className="flex flex-wrap items-center justify-between gap-2 text-xs py-2.5 px-3">
                    <div>
                      <span className="font-semibold text-gray-900 dark:text-white">{wc.walletName}</span>
                      <span className="ml-2 text-[11px] text-gray-500">{wc.accountSubtype || 'Checking'}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                      <span className="text-gray-600 dark:text-gray-300">
                        Book: {fmtFixed(legacyBal, 2)} {wc.currency || 'MAD'}
                      </span>
                      <span className="text-gray-600 dark:text-gray-300">
                        Journal: {fmtFixed(journalBal, 2)} {wc.currency || 'MAD'}
                      </span>
                      <span className={hasGap ? 'text-amber-600 font-bold' : 'text-emerald-600 font-bold'}>
                        Δ {fmtFixed(discrepancy, 2)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenReconcileForWallet(wc.walletId)}
                        className="font-sans text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5"
                      >
                        Reconcile <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  }

  if (activeSection === 'external_wealth_fx') {
    const assetsTotal = workbench.externalSummary.totalExternalAssetsMad;
    const liabTotal = workbench.externalSummary.totalExternalLiabilitiesMad;
    const grossTotal = Math.max(assetsTotal + liabTotal, 1);
    const assetSharePct = Math.round((assetsTotal / grossTotal) * 100);
    const activeFxRate =
      workbench.fxRates.find((r: any) => r.baseCurrency === fxBaseCurrency)?.rate || parseFloat(fxRateInput) || 10;
    const convertedMad = (parseFloat(fxConvertAmount) || 0) * Number(activeFxRate);

    const filteredWealth = (workbench.externalWealth || []).filter((item: any) => {
      if (wealthFilter === 'assets') return !item.isLiability;
      if (wealthFilter === 'liabilities') return Boolean(item.isLiability);
      if (wealthFilter === 'stale') return Boolean(item.isStaleEstimate);
      return true;
    });

    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-lg border border-gray-200 dark:border-gray-800 p-3">
            <span className="text-[11px] text-gray-500 dark:text-gray-400">External Assets</span>
            <p className="font-mono font-bold text-base tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              +{assetsTotal.toLocaleString()} MAD
            </p>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-gray-800 p-3">
            <span className="text-[11px] text-gray-500 dark:text-gray-400">External Liabilities</span>
            <p className="font-mono font-bold text-base tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
              -{liabTotal.toLocaleString()} MAD
            </p>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-gray-800 p-3">
            <span className="text-[11px] text-gray-500 dark:text-gray-400">Net External Wealth</span>
            <p className="font-mono font-bold text-base tabular-nums text-indigo-600 dark:text-indigo-400 mt-0.5">
              {workbench.externalSummary.netExternalWealthMad >= 0 ? '+' : ''}
              {workbench.externalSummary.netExternalWealthMad.toLocaleString()} MAD
            </p>
          </div>
        </div>

        {(assetsTotal > 0 || liabTotal > 0) && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-gray-500 font-mono tabular-nums">
              <span>Assets {assetSharePct}%</span>
              <span>Liabilities {100 - assetSharePct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-rose-200 dark:bg-rose-950/60 overflow-hidden">
              <div className="h-full bg-emerald-500" style={{ width: `${assetSharePct}%` }} />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* External Assets & Liabilities */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-200 flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 text-indigo-500" />
                External Assets &amp; Liabilities
              </h4>
              <div className="flex items-center gap-1 text-[11px]">
                {(['all', 'assets', 'liabilities', 'stale'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setWealthFilter(f)}
                    className={`px-2 py-0.5 rounded capitalize font-medium ${
                      wealthFilter === f
                        ? 'bg-indigo-600 text-white'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <Input
                type="text"
                placeholder="Item name (e.g. EUR Cash, Apartment)"
                value={wealthName}
                onChange={(e) => setWealthName(e.target.value)}
                className="text-xs col-span-2"
              />
              <Select value={wealthType} onChange={(e) => setWealthType(e.target.value as any)} className="text-xs">
                <option value="Asset">Asset</option>
                <option value="Liability">Liability</option>
              </Select>
              <Select
                value={wealthCategory}
                onChange={(e) => {
                  const nextCat = e.target.value;
                  setWealthCategory(nextCat);
                  if (nextCat === 'ForeignCurrency' || nextCat === 'CurrencyCollection') {
                    setWealthType('Asset');
                    setWealthIsLiquid(true);
                    if (wealthCurrency === 'MAD') setWealthCurrency('EUR');
                  } else if (nextCat === 'Mortgage' || nextCat === 'ExternalLoan') {
                    setWealthType('Liability');
                    setWealthIsLiquid(false);
                  }
                }}
                className="text-xs"
              >
                <option value="Property">Property / Real Estate</option>
                <option value="Vehicle">Vehicle</option>
                <option value="PreciousMetals">Precious Metals</option>
                <option value="ForeignCurrency">Foreign Currency / Devise</option>
                <option value="CurrencyCollection">Cash Collection</option>
                <option value="PrivateInvestment">Private Equity</option>
                <option value="Mortgage">Mortgage</option>
                <option value="ExternalLoan">External Loan</option>
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="number"
                placeholder={`Estimated Valuation (${wealthCurrency})`}
                value={wealthAmountMad}
                onChange={(e) => setWealthAmountMad(e.target.value)}
                className="text-xs flex-1 min-w-[120px] font-mono"
              />
              <Select value={wealthCurrency} onChange={(e) => setWealthCurrency(e.target.value)} className="text-xs w-24">
                <option value="MAD">MAD</option>
                <option value="EUR">EUR</option>
                <option value="USD">USD</option>
                <option value="GBP">GBP</option>
                <option value="CHF">CHF</option>
                <option value="CAD">CAD</option>
                <option value="AED">AED</option>
                <option value="SAR">SAR</option>
              </Select>
              <label className="flex items-center gap-1 text-xs text-gray-600 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={wealthIsLiquid}
                  onChange={(e) => setWealthIsLiquid(e.target.checked)}
                />
                Liquid
              </label>
              <Button
                type="button"
                size="sm"
                onClick={async () => {
                  if (!wealthName.trim() || !wealthAmountMad) return;
                  await dashboardService.upsertExternalWealthItem(
                    {
                      name: wealthName.trim(),
                      itemClass: wealthCategory,
                      isLiability: wealthType === 'Liability',
                      estimatedValue: parseFloat(wealthAmountMad) || 0,
                      currency: wealthCurrency,
                      isLiquid: wealthIsLiquid,
                      valuationSource: 'manual_estimate',
                      confidenceLevel: 'medium',
                    },
                    token,
                  );
                  setWealthName('');
                  setWealthAmountMad('');
                  await workbench.loadSection('external_wealth_fx');
                }}
                className="bg-indigo-600 text-white text-xs"
              >
                + Add
              </Button>
            </div>

            <div className="divide-y divide-gray-100 dark:divide-gray-800 rounded-lg border border-gray-200 dark:border-gray-800 max-h-52 overflow-y-auto">
              {filteredWealth.length === 0 ? (
                <p className="text-xs text-gray-500 p-4 text-center">No external wealth items matching this filter.</p>
              ) : (
                filteredWealth.map((item: any) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 text-xs py-2 px-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900 dark:text-white truncate">{item.name}</p>
                      <p className="text-[11px] text-gray-500">
                        {item.itemClass} · {item.isLiquid ? 'Liquid' : 'Illiquid'} · {item.valuationDate}
                        {item.isStaleEstimate ? ` · Stale (${item.ageDays}d)` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`font-mono font-bold tabular-nums ${!item.isLiability ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {!item.isLiability ? '+' : '-'}
                        {Number(item.valueMad ?? item.estimatedValue).toLocaleString()} MAD
                      </span>
                      {item.isStaleEstimate && (
                        <button
                          type="button"
                          onClick={async () => {
                            await dashboardService.upsertExternalWealthItem(
                              {
                                id: item.id,
                                name: item.name,
                                itemClass: item.itemClass,
                                isLiability: Boolean(item.isLiability),
                                estimatedValue: Number(item.estimatedValue),
                                currency: item.currency || 'MAD',
                                isLiquid: Boolean(item.isLiquid),
                                valuationSource: 'manual_verified',
                                confidenceLevel: 'high',
                              },
                              token,
                            );
                            onNotice(`Refreshed valuation date for ${item.name}.`);
                            await workbench.loadSection('external_wealth_fx');
                          }}
                          className="text-[11px] font-semibold text-indigo-600 hover:underline"
                        >
                          Verify
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await dashboardService.deleteExternalWealthItem(item.id, token);
                          await workbench.loadSection('external_wealth_fx');
                        }}
                        className="text-gray-400 hover:text-rose-600"
                        aria-label={`Delete ${item.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Multi-Currency FX Rates + Quick Converter */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-200">
              Multi-Currency FX Rates &amp; Quick Converter (to MAD)
            </h4>
            <div className="flex items-center gap-2">
              <Select value={fxBaseCurrency} onChange={(e) => setFxBaseCurrency(e.target.value)} className="text-xs w-32">
                <option value="EUR">EUR → MAD</option>
                <option value="USD">USD → MAD</option>
                <option value="GBP">GBP → MAD</option>
                <option value="CHF">CHF → MAD</option>
                <option value="CAD">CAD → MAD</option>
                <option value="AED">AED → MAD</option>
                <option value="SAR">SAR → MAD</option>
              </Select>
              <Input
                type="number"
                step="0.0001"
                value={fxRateInput}
                onChange={(e) => setFxRateInput(e.target.value)}
                placeholder="Rate in MAD"
                className="text-xs flex-1 font-mono"
              />
              <Button
                type="button"
                size="sm"
                onClick={async () => {
                  await dashboardService.upsertExchangeRate(
                    {
                      baseCurrency: fxBaseCurrency,
                      quoteCurrency: 'MAD',
                      rate: parseFloat(fxRateInput) || 10,
                      source: 'manual_verified',
                    },
                    token,
                  );
                  onNotice(`Locked FX rate: 1 ${fxBaseCurrency} = ${fxRateInput} MAD.`);
                  await workbench.loadSection('external_wealth_fx');
                }}
                className="bg-indigo-600 text-white text-xs whitespace-nowrap"
              >
                Lock FX Rate
              </Button>
            </div>

            <div className="rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-gray-500">Quick Convert:</span>
                <input
                  type="number"
                  value={fxConvertAmount}
                  onChange={(e) => setFxConvertAmount(e.target.value)}
                  className="w-20 h-7 px-2 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 font-mono text-xs"
                />
                <span className="font-mono font-semibold">{fxBaseCurrency}</span>
              </div>
              <span className="font-mono font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                = {convertedMad.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD
              </span>
            </div>

            <div className="divide-y divide-gray-100 dark:divide-gray-800 rounded-lg border border-gray-200 dark:border-gray-800 max-h-44 overflow-y-auto">
              {(workbench.fxRates || []).length === 0 ? (
                <p className="text-xs text-gray-500 p-4 text-center">No locked FX rates yet.</p>
              ) : (
                workbench.fxRates.map((r: any) => (
                  <div key={r.id} className="flex items-center justify-between text-xs py-2 px-3">
                    <span className="font-mono font-semibold tabular-nums text-gray-900 dark:text-white">
                      1 {r.baseCurrency} = {fmtFixed(r.rate, 4)} {r.quoteCurrency}
                    </span>
                    <span className="text-[11px] text-gray-500">
                      {r.effectiveDate} · {r.source}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeSection === 'counterparties') {
    const filteredCps = (workbench.counterparties || []).filter((cp: any) => {
      if (cpTypeFilter !== 'all' && cp.counterpartyType !== cpTypeFilter) return false;
      if (cpSearch.trim()) {
        const hay = `${cp.canonicalName} ${(cp.aliases || []).join(' ')} ${cp.defaultCategory || ''}`.toLowerCase();
        if (!hay.includes(cpSearch.trim().toLowerCase())) return false;
      }
      return true;
    });

    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Merchant &amp; Counterparty Registry ({workbench.counterparties.length})
            </h4>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Normalize noisy bank statement aliases to canonical entities with non-destructive merge.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => workbench.loadSection('counterparties')}
            className="text-xs h-8"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${workbench.loadingSection === 'counterparties' ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <Input
            type="text"
            placeholder="Canonical name (e.g. Marjane)"
            value={cpName}
            onChange={(e) => setCpName(e.target.value)}
            className="text-xs"
          />
          <Select value={cpType} onChange={(e) => setCpType(e.target.value as any)} className="text-xs">
            <option value="merchant">Merchant</option>
            <option value="person">Person</option>
            <option value="employer">Employer</option>
            <option value="financial_institution">Financial Institution</option>
            <option value="service_provider">Service Provider</option>
          </Select>
          <Input
            type="text"
            placeholder="Aliases (comma-separated)"
            value={cpAliases}
            onChange={(e) => setCpAliases(e.target.value)}
            className="text-xs"
          />
          <Input
            type="text"
            placeholder="Default category (optional)"
            value={cpDefaultCat}
            onChange={(e) => setCpDefaultCat(e.target.value)}
            className="text-xs"
          />
          <Button
            type="button"
            size="sm"
            onClick={async () => {
              if (!cpName.trim()) return;
              await dashboardService.upsertCounterparty(
                {
                  canonicalName: cpName.trim(),
                  counterpartyType: cpType,
                  aliases: cpAliases.split(',').map((s) => s.trim()).filter(Boolean),
                  defaultCategory: cpDefaultCat.trim() || null,
                },
                token,
              );
              setCpName('');
              setCpAliases('');
              setCpDefaultCat('');
              onNotice('Saved counterparty to registry.');
              await workbench.loadSection('counterparties');
            }}
            className="bg-indigo-600 text-white text-xs"
          >
            + Save Counterparty
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={cpSearch}
              onChange={(e) => setCpSearch(e.target.value)}
              placeholder="Search counterparties or aliases..."
              className="h-8 pl-8 pr-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs w-60"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            {[
              { id: 'all', label: 'All' },
              { id: 'merchant', label: 'Merchants' },
              { id: 'person', label: 'People' },
              { id: 'employer', label: 'Employers' },
              { id: 'financial_institution', label: 'Banks' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCpTypeFilter(tab.id)}
                className={`px-2 py-1 rounded font-medium ${
                  cpTypeFilter === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {workbench.counterparties.length >= 2 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-2.5 text-xs">
            <GitMerge className="h-3.5 w-3.5 text-indigo-500" />
            <span className="font-semibold">Merge Duplicate:</span>
            <Select value={mergeSourceId} onChange={(e) => setMergeSourceId(e.target.value)} className="text-xs w-44">
              <option value="">Source (to merge)</option>
              {workbench.counterparties.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.canonicalName}
                </option>
              ))}
            </Select>
            <span>→</span>
            <Select value={mergeTargetId} onChange={(e) => setMergeTargetId(e.target.value)} className="text-xs w-44">
              <option value="">Target (canonical)</option>
              {workbench.counterparties.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.canonicalName}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId}
              onClick={async () => {
                await dashboardService.mergeCounterparties(mergeSourceId, mergeTargetId, token);
                setMergeSourceId('');
                setMergeTargetId('');
                onNotice('Merged counterparty aliases and re-linked history safely.');
                await workbench.loadSection('counterparties');
              }}
              className="text-xs"
            >
              Merge Safely
            </Button>
          </div>
        )}

        <div className="divide-y divide-gray-100 dark:divide-gray-800 rounded-lg border border-gray-200 dark:border-gray-800 max-h-60 overflow-y-auto">
          {filteredCps.length === 0 ? (
            <p className="text-xs text-gray-500 p-4 text-center">No counterparties found.</p>
          ) : (
            filteredCps.map((cp: any) => (
              <div key={cp.id} className="flex flex-wrap items-center justify-between gap-2 text-xs py-2.5 px-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-gray-900 dark:text-white">{cp.canonicalName}</span>
                    <span className="text-[11px] text-gray-500 capitalize">
                      · {cp.counterpartyType.replace(/_/g, ' ')}
                      {cp.defaultCategory ? ` · ${cp.defaultCategory}` : ''}
                    </span>
                  </div>
                  {cp.aliases?.length > 0 && (
                    <p className="text-[11px] text-gray-500 truncate">Aliases: {cp.aliases.join(', ')}</p>
                  )}
                </div>
                <div className="flex items-center gap-3 font-mono tabular-nums text-[11px] shrink-0">
                  <span>{toSafeNum(cp.transactionCount)} tx</span>
                  {toSafeNum(cp.totalSpendMad) > 0 && (
                    <span className="text-rose-600 font-bold">-{fmtFixed(cp.totalSpendMad, 0)} MAD</span>
                  )}
                  {toSafeNum(cp.totalIncomeMad) > 0 && (
                    <span className="text-emerald-600 font-bold">+{fmtFixed(cp.totalIncomeMad, 0)} MAD</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (activeSection === 'integrity_diagnostics') {
    const report = workbench.integrityReport;
    const checks = report
      ? [
          {
            label: 'Unjournaled Transactions',
            count: report.checks.unjournaledTransactions.length,
            actionLabel: 'Backfill Journal',
            onAction: () => onSelectSection('journal_audit'),
          },
          {
            label: 'Duplicate Journal Postings',
            count: report.checks.duplicateJournalPostings.length,
            actionLabel: 'Inspect Ledger',
            onAction: () => onSelectSection('journal_audit'),
          },
          {
            label: 'Unbalanced Journal Entries',
            count: report.checks.unbalancedJournalEntries.length,
            actionLabel: 'Inspect Ledger',
            onAction: () => onSelectSection('journal_audit'),
          },
          {
            label: 'Orphaned Journal Lines',
            count: report.checks.orphanedJournalLines.length,
            actionLabel: 'Inspect Ledger',
            onAction: () => onSelectSection('journal_audit'),
          },
          {
            label: 'Orphaned Reversals',
            count: report.checks.orphanedReversals.length,
            actionLabel: 'Inspect Ledger',
            onAction: () => onSelectSection('journal_audit'),
          },
          {
            label: 'Completed Occurrences w/o Tx',
            count: report.checks.completedOccurrencesWithoutTx.length,
            actionLabel: 'Open Reconciler',
            onAction: () => onSelectSection('reconcile_studio'),
          },
          {
            label: 'Broken Statement Links',
            count: report.checks.brokenStatementLinks.length,
            actionLabel: 'Open Statements',
            onAction: () => onSelectSection('statement_import'),
          },
          {
            label: 'Unreconciled Goals',
            count: report.checks.unreconciledGoals.length,
            actionLabel: 'Open Reconciler',
            onAction: () => onSelectSection('reconcile_studio'),
          },
          {
            label: 'Stale External Valuations',
            count: report.checks.staleExternalValuations.length,
            actionLabel: 'Refresh Valuations',
            onAction: () => onSelectSection('external_wealth_fx'),
          },
        ]
      : [];

    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Activity className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Operational Diagnostics &amp; Financial Integrity Report
            </h4>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Audits double-entry balance integrity, duplicate postings, broken statement links, unreconciled goals, and stale valuations.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onSelectSection('reconcile_studio')}
              className="text-xs h-8 gap-1"
            >
              <Scale className="h-3.5 w-3.5" />
              Balance Reconciler
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={workbench.loadingSection === 'integrity_diagnostics'}
              onClick={() => workbench.loadSection('integrity_diagnostics')}
              className="text-xs h-8"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 mr-1 ${workbench.loadingSection === 'integrity_diagnostics' ? 'animate-spin' : ''}`}
              />
              Run Diagnostics
            </Button>
          </div>
        </div>

        {report && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`font-bold uppercase text-xs ${
                    report.healthy
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {report.healthy ? 'Healthy · 0 Exceptions' : `${report.totalExceptions} Exception(s) Detected`}
                </span>
                <span className="text-gray-500 font-mono tabular-nums">
                  · {report.walletCount} wallets · {report.transactionCount} tx · {report.journalEntryCount} journal entries
                </span>
              </div>
              <span className="font-mono text-[11px] text-gray-500">
                Checked {new Date(report.checkedAt).toLocaleString()}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {checks.map((chk) => (
                <div
                  key={chk.label}
                  className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 dark:border-gray-800 p-2.5 bg-white dark:bg-gray-900"
                >
                  <div className="min-w-0">
                    <p className="text-gray-700 dark:text-gray-300 font-medium truncate">{chk.label}</p>
                    {chk.count > 0 && (
                      <button
                        type="button"
                        onClick={chk.onAction}
                        className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline mt-0.5"
                      >
                        {chk.actionLabel} →
                      </button>
                    )}
                  </div>
                  <span
                    className={`font-mono font-bold text-sm tabular-nums shrink-0 ${
                      chk.count === 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {chk.count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
};
