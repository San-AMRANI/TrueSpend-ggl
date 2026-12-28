import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { motion } from 'motion/react';
import {
  Landmark,
  Banknote,
  Wallet as WalletIcon,
  Plus,
  Edit2,
  Trash2,
  Star,
  AlertCircle,
  X,
  TrendingUp,
  Repeat,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  Scale,
  CheckCircle2,
  FileSpreadsheet,
  Inbox,
  BookOpen,
  Globe,
  CreditCard,
  Users,
  Activity,
  PiggyBank,
  Smartphone,
  Coins,
} from 'lucide-react';
import { Card, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import {
  Wallet,
  CanonicalWalletAccountSubtype,
  Subscription,
  Debt,
  Transaction,
  Payroll,
  InvestmentsData,
  WalletsWorkbenchSection,
} from '../../types';
import { dashboardService } from '../../services/api/dashboardService';
import { useAuth } from '../../context/AuthContext';
import { useReviewInbox } from '../../hooks/useReviewInbox';
import { useAccountAuditWorkbench } from '../../hooks/useAccountAuditWorkbench';
import {
  ACCOUNTING_CLASS_META,
  ACCOUNTING_CLASS_ORDER,
  SUBTYPES_BY_CLASS,
  getAccountSubtypeMeta,
  getGlCodeForWallet,
  isCreditLiabilitySubtype,
  normalizeAccountSubtype,
  resolveWalletClassification,
} from '../../lib/accountTaxonomy';
import {
  buildMultiWalletComparisonSeries,
  type WalletRangeKey,
} from '../../lib/walletAnalytics';
import {
  isVariableSubscription,
  getWalletSubscriptionsForPeriod,
} from '../../lib/subscriptionCycles';
import {
  computeOverallReconciliationSummary,
  computeWalletReconciliationHealth,
} from '../../lib/reconciliationEngine';
import { WalletAnalyticsPanel, WalletCardSparkline } from './WalletAnalyticsPanel';
import { AccountReconciliationStudio } from './reconciliation/AccountReconciliationStudio';
import { WorkbenchAuditPanels } from './reconciliation/WorkbenchAuditPanels';

const toSafeNum = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const fmtFixed = (value: unknown, decimals = 2): string =>
  toSafeNum(value, 0).toFixed(decimals);

interface WalletsManagerProps {
  wallets: Wallet[];
  subscriptions?: Subscription[];
  debts?: Debt[];
  transactions?: Transaction[];
  payrolls?: Payroll[];
  investmentsData?: InvestmentsData | null;
  initialSection?: WalletsWorkbenchSection;
  onSectionChange?: (section: WalletsWorkbenchSection) => void;
  onOpenInvestments?: () => void;
  onPaySubscription?: (
    id: string,
    payload?: {
      walletId?: string;
      date?: string;
      amount?: number;
      updateBaselineAmount?: boolean;
      baselineUpdateMode?: 'keep' | 'exact' | 'rolling_avg';
    }
  ) => Promise<any>;
  onCreateWallet: (payload: any) => Promise<any>;
  onUpdateWallet: (id: string, payload: any) => Promise<any>;
  onDeleteWallet: (id: string, reassignToWalletId?: string) => Promise<any>;
  onRefresh?: () => Promise<void> | void;
  onClose?: () => void;
  isModal?: boolean;
}

export const WalletsManager: React.FC<WalletsManagerProps> = ({
  wallets,
  subscriptions = [],
  debts = [],
  transactions = [],
  payrolls = [],
  investmentsData = null,
  initialSection = 'wallets',
  onSectionChange,
  onOpenInvestments,
  onPaySubscription,
  onCreateWallet,
  onUpdateWallet,
  onDeleteWallet,
  onRefresh,
  onClose,
  isModal = false,
}) => {
  const { token, user } = useAuth();
  const isAdvanced = user?.experienceTier === 'advanced';
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingWallet, setEditingWallet] = useState<Wallet | null>(null);
  const [reconcileTargetWalletId, setReconcileTargetWalletId] = useState<string | null>(null);
  const [reconcileNotice, setReconcileNotice] = useState<string | null>(null);
  const [deletingWallet, setDeletingWallet] = useState<Wallet | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState<string>('');
  const [expandedWalletBills, setExpandedWalletBills] = useState<Record<string, boolean>>({});
  const [payingSubId, setPayingSubId] = useState<string | null>(null);
  const [varBillPromptId, setVarBillPromptId] = useState<string | null>(null);
  const [varBillAmount, setVarBillAmount] = useState<string>('');
  const [selectedGraphWalletId, setSelectedGraphWalletId] = useState<string | null>(null);
  const [graphRange, setGraphRange] = useState<WalletRangeKey>('30d');
  const graphPanelRef = useRef<HTMLDivElement | null>(null);
  const workbenchRef = useRef<HTMLDivElement | null>(null);

  const walletAnalyticsMap = useMemo(
    () => buildMultiWalletComparisonSeries(wallets, transactions, graphRange),
    [wallets, transactions, graphRange]
  );

  const reconciliationSummary = useMemo(
    () => computeOverallReconciliationSummary(wallets, transactions),
    [wallets, transactions]
  );

  const [activeSection, setActiveSection] = useState<WalletsWorkbenchSection>(
    isAdvanced || initialSection === 'reconcile_studio' ? initialSection : 'wallets'
  );

  useEffect(() => {
    setActiveSection(isAdvanced || initialSection === 'reconcile_studio' ? initialSection : 'wallets');
  }, [initialSection, isAdvanced]);

  const selectSection = (section: WalletsWorkbenchSection) => {
    if (!isAdvanced && section !== 'wallets' && section !== 'reconcile_studio') {
      setActiveSection('wallets');
      return;
    }
    setActiveSection(section);
    onSectionChange?.(section);
  };

  const reviewInbox = useReviewInbox(isAdvanced ? token : null, onRefresh);
  const workbench = useAccountAuditWorkbench(isAdvanced ? token : null, onRefresh);

  // Form states for create/edit wallet
  const [formData, setFormData] = useState({
    name: '',
    type: 'Bank' as 'Bank' | 'Cash' | 'Savings' | 'Investment',
    accountSubtype: 'Checking' as CanonicalWalletAccountSubtype,
    institutionName: '',
    currency: 'MAD',
    initialBalance: '',
    creditLimit: '',
    statementClosingDay: '',
    paymentDueDay: '',
    isMain: false,
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWorkbenchData = useCallback(
    async (panel: WalletsWorkbenchSection) => {
      if (!isAdvanced || panel === 'wallets' || panel === 'reconcile_studio') return;
      if (panel === 'review_inbox') {
        await reviewInbox.refresh();
        return;
      }
      await workbench.loadSection(panel);
    },
    [isAdvanced, reviewInbox.refresh, workbench.loadSection]
  );

  useEffect(() => {
    if (isAdvanced && activeSection !== 'wallets' && activeSection !== 'reconcile_studio') {
      loadWorkbenchData(activeSection);
    }
  }, [isAdvanced, activeSection, loadWorkbenchData]);

  useEffect(() => {
    if (workbench.error) setError(workbench.error);
  }, [workbench.error]);

  useEffect(() => {
    if (reviewInbox.error) setError(reviewInbox.error);
  }, [reviewInbox.error]);

  const pushNotice = useCallback((message: string) => {
    setReconcileNotice(message);
    setTimeout(() => setReconcileNotice(null), 6000);
  }, []);

  const openReconcileForm = (wallet: Wallet) => {
    setShowAddForm(false);
    setEditingWallet(null);
    setReconcileTargetWalletId(wallet.id);
    selectSection('reconcile_studio');
    setError(null);
    workbenchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openAddForm = () => {
    setEditingWallet(null);
    setFormData({
      name: '',
      type: 'Bank',
      accountSubtype: 'Checking',
      institutionName: '',
      currency: 'MAD',
      initialBalance: '0',
      creditLimit: '',
      statementClosingDay: '',
      paymentDueDay: '',
      isMain: wallets.length === 0,
    });
    setError(null);
    setShowAddForm(true);
  };

  const openEditForm = (wallet: Wallet) => {
    setShowAddForm(false);
    setEditingWallet(wallet);
    const resolved = resolveWalletClassification(wallet.accountSubtype, wallet.type);
    setFormData({
      name: wallet.name,
      type: resolved.type,
      accountSubtype: resolved.accountSubtype,
      institutionName: wallet.institutionName || '',
      currency: wallet.currency || 'MAD',
      initialBalance: wallet.initialBalance || '0',
      creditLimit: wallet.creditLimit ? String(wallet.creditLimit) : '',
      statementClosingDay: wallet.statementClosingDay ? String(wallet.statementClosingDay) : '',
      paymentDueDay: wallet.paymentDueDay ? String(wallet.paymentDueDay) : '',
      isMain: resolved.meta.canBePrimary ? wallet.isMain : false,
    });
    setError(null);
  };

  const closeForm = () => {
    setShowAddForm(false);
    setEditingWallet(null);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedName = formData.name.trim();
    if (!trimmedName) {
      setError('Please enter a wallet name');
      return;
    }

    setLoading(true);
    try {
      const resolved = resolveWalletClassification(formData.accountSubtype, formData.type);
      const isLiability = resolved.meta.isLiability;
      const payload = {
        name: trimmedName,
        type: resolved.type,
        accountSubtype: resolved.accountSubtype,
        institutionName: formData.institutionName.trim() || null,
        currency: formData.currency || 'MAD',
        initialBalance: parseFloat(formData.initialBalance) || 0,
        creditLimit: isLiability && formData.creditLimit ? parseFloat(formData.creditLimit) : null,
        statementClosingDay:
          isLiability && formData.statementClosingDay ? parseInt(formData.statementClosingDay, 10) : null,
        paymentDueDay: isLiability && formData.paymentDueDay ? parseInt(formData.paymentDueDay, 10) : null,
        isMain: resolved.meta.canBePrimary ? formData.isMain : false,
      };
      if (editingWallet) {
        await onUpdateWallet(editingWallet.id, payload);
      } else {
        await onCreateWallet(payload);
      }
      closeForm();
    } catch (err: any) {
      setError(err.message || 'Failed to save wallet');
    } finally {
      setLoading(false);
    }
  };

  const handleMakeMain = async (wallet: Wallet) => {
    if (wallet.isMain) return;
    const prevMain = wallets.find((w) => w.isMain && w.id !== wallet.id);
    const wasSavingsSwap = wallet.type === 'Savings' && prevMain?.type === 'Bank';
    setLoading(true);
    setError(null);
    try {
      await onUpdateWallet(wallet.id, { isMain: true });
      if (wasSavingsSwap && prevMain) {
        setReconcileNotice(
          `Switched Primary Wallet to ${wallet.name} (promoted to Bank Account; ${prevMain.name} moved to Savings Vault & linked bills/goals synced).`
        );
      } else {
        setReconcileNotice(`Set ${wallet.name} as your Primary spending wallet.`);
      }
      setTimeout(() => setReconcileNotice(null), 6000);
    } catch (err: any) {
      setError(err.message || 'Failed to update primary wallet');
    } finally {
      setLoading(false);
    }
  };

  const openDeleteModal = (wallet: Wallet) => {
    if (wallets.length <= 1) {
      setError('You must have at least one wallet. Cannot delete your only wallet.');
      return;
    }
    const otherWallets = wallets.filter(w => w.id !== wallet.id);
    setDeletingWallet(wallet);
    setReassignTargetId(otherWallets[0]?.id || '');
    setError(null);
  };

  const confirmDelete = async () => {
    if (!deletingWallet) return;
    setLoading(true);
    setError(null);
    try {
      await onDeleteWallet(deletingWallet.id, reassignTargetId);
      setDeletingWallet(null);
    } catch (err: any) {
      setError(err.message || 'Failed to delete wallet');
    } finally {
      setLoading(false);
    }
  };

  const getWalletIcon = (type: string, subtype?: string | null) => {
    const canonical = normalizeAccountSubtype(subtype, type);
    switch (canonical) {
      case 'CreditCard':
        return <CreditCard className="h-5 w-5 text-rose-600 dark:text-rose-400" />;
      case 'Checking':
        return <Landmark className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />;
      case 'DigitalWallet':
        return <Smartphone className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />;
      case 'Cash':
        return <Banknote className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />;
      case 'Savings':
        return <PiggyBank className="h-5 w-5 text-violet-600 dark:text-violet-400" />;
      case 'Brokerage':
        return <TrendingUp className="h-5 w-5 text-amber-600 dark:text-amber-400" />;
      case 'CryptoExchange':
        return <Coins className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />;
      default:
        return <WalletIcon className="h-5 w-5 text-gray-600 dark:text-gray-400" />;
    }
  };

  const content = (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <WalletIcon className="h-5 w-5 text-indigo-500" />
            Manage Wallets & Accounts
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Create and customize your bank accounts, physical cash reserves, and savings pockets.
          </p>
        </div>
        {!showAddForm && !editingWallet && (
          <Button
            type="button"
            onClick={openAddForm}
            className="flex items-center gap-2 shrink-0 bg-blue-600 hover:bg-blue-700 text-white"
          >
            <Plus className="h-4 w-4" />
            Add Wallet
          </Button>
        )}
      </div>

      {/* Add / Edit Form */}
      {(showAddForm || editingWallet) && (
        <form onSubmit={handleSave} className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/50 dark:bg-blue-950/20 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {editingWallet ? `Edit Wallet: ${editingWallet.name}` : 'Create New Wallet'}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-medium text-gray-700 dark:text-gray-300">Wallet Name</label>
              <Input
                required
                type="text"
                placeholder="e.g. BMCE Checking, Pocket Cash, Safe Box"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="bg-white dark:bg-gray-800"
              />
            </div>

            {(() => {
              const selectedMeta = getAccountSubtypeMeta(formData.accountSubtype, formData.type);
              const selectedClassMeta = ACCOUNTING_CLASS_META[selectedMeta.accountingClass];
              const isLiabilityForm = selectedMeta.isLiability;
              return (
                <>
                  <div className="space-y-1">
                    <label
                      htmlFor="wallet-account-type-select"
                      className="text-xs font-medium text-gray-700 dark:text-gray-300"
                    >
                      Account Type
                    </label>
                    <Select
                      id="wallet-account-type-select"
                      aria-label="Account Type"
                      value={selectedMeta.subtype}
                      onChange={(e) => {
                        const nextResolved = resolveWalletClassification(e.target.value, formData.type);
                        setFormData({
                          ...formData,
                          accountSubtype: nextResolved.accountSubtype,
                          type: nextResolved.type,
                          isMain: nextResolved.meta.canBePrimary ? formData.isMain : false,
                        });
                      }}
                      className="bg-white dark:bg-gray-800"
                    >
                      {ACCOUNTING_CLASS_ORDER.map((cls) => {
                        const clsMeta = ACCOUNTING_CLASS_META[cls];
                        return (
                          <optgroup key={cls} label={`${clsMeta.friendlyTitle} — ${clsMeta.shortTag}`}>
                            {SUBTYPES_BY_CLASS[cls].map((item) => (
                              <option key={item.subtype} value={item.subtype}>
                                {item.label}
                              </option>
                            ))}
                          </optgroup>
                        );
                      })}
                    </Select>
                    <p className="text-[11px] text-gray-600 dark:text-gray-400">
                      <span className="font-medium text-indigo-700 dark:text-indigo-300">
                        {selectedClassMeta.shortTag}
                      </span>
                      {' · '}
                      <span>{selectedMeta.safeToSpendNote}</span>
                      {isAdvanced && (
                        <>
                          {' · '}
                          <span className="font-mono tabular-nums text-gray-500 dark:text-gray-400">
                            GL {selectedMeta.glPrefix}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  {/* Clear live summary of how this account type behaves across TrueSpend */}
                  <div className="sm:col-span-2 rounded-lg border border-gray-200/80 dark:border-gray-800 bg-white/80 dark:bg-gray-900/70 px-3.5 py-2.5 text-xs space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-gray-700 dark:text-gray-200">
                      <span className="font-semibold">{selectedMeta.label}</span>
                      <span aria-hidden="true" className="text-gray-400">·</span>
                      <span className="text-gray-500 dark:text-gray-400">{selectedClassMeta.friendlyTitle}</span>
                    </div>
                    <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
                      {selectedMeta.appImpactSummary}
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Examples: {selectedMeta.realLifeExamples}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-gray-700 dark:text-gray-300">Institution &amp; Currency</label>
                    <div className="flex gap-2">
                      <Input
                        type="text"
                        placeholder="e.g. Attijariwafa, CIH, Wise, Binance"
                        value={formData.institutionName}
                        onChange={(e) => setFormData({ ...formData, institutionName: e.target.value })}
                        className="bg-white dark:bg-gray-800 flex-1"
                      />
                      <Select
                        value={formData.currency}
                        onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                        className="bg-white dark:bg-gray-800 w-24"
                      >
                        <option value="MAD">MAD</option>
                        <option value="USD">USD</option>
                        <option value="EUR">EUR</option>
                        <option value="GBP">GBP</option>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-gray-700 dark:text-gray-300">
                      {isLiabilityForm
                        ? 'Current Balance Owed (Use negative if balance is owed)'
                        : `Starting / Initial Balance (${formData.currency})`}
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={formData.initialBalance}
                      onChange={(e) => setFormData({ ...formData, initialBalance: e.target.value })}
                      className="bg-white dark:bg-gray-800"
                    />
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      {isLiabilityForm
                        ? 'Credit limits are never counted as liquid cash; owed balances reduce Net Worth.'
                        : 'The baseline balance before recorded transactions.'}
                    </p>
                  </div>

                  {isLiabilityForm && (
                    <>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-gray-700 dark:text-gray-300">Credit / Facility Limit ({formData.currency})</label>
                        <Input
                          type="number"
                          step="100"
                          placeholder="e.g. 20000"
                          value={formData.creditLimit}
                          onChange={(e) => setFormData({ ...formData, creditLimit: e.target.value })}
                          className="bg-white dark:bg-gray-800"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-gray-700 dark:text-gray-300">Closing Day (1-31)</label>
                          <Input
                            type="number"
                            min="1"
                            max="31"
                            placeholder="15"
                            value={formData.statementClosingDay}
                            onChange={(e) => setFormData({ ...formData, statementClosingDay: e.target.value })}
                            className="bg-white dark:bg-gray-800"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-gray-700 dark:text-gray-300">Due Day (1-31)</label>
                          <Input
                            type="number"
                            min="1"
                            max="31"
                            placeholder="5"
                            value={formData.paymentDueDay}
                            onChange={(e) => setFormData({ ...formData, paymentDueDay: e.target.value })}
                            className="bg-white dark:bg-gray-800"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {selectedMeta.canBePrimary && (
                    <div className="sm:col-span-2 flex items-center pt-1">
                      <label className="flex items-center gap-2 cursor-pointer text-sm text-gray-700 dark:text-gray-300">
                        <input
                          type="checkbox"
                          checked={formData.isMain}
                          onChange={(e) => setFormData({ ...formData, isMain: e.target.checked })}
                          className="rounded border-gray-300 dark:border-gray-700 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="font-medium">
                          Set as primary account (anchors salary deposits, payday cycle &amp; default spending)
                        </span>
                      </label>
                    </div>
                  )}
                </>
              );
            })()}
          </div>

          {error && (
            <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5" />
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={closeForm}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={loading} className="bg-blue-600 text-white hover:bg-blue-700">
              {loading ? 'Saving...' : editingWallet ? 'Update Wallet' : 'Create Wallet'}
            </Button>
          </div>
        </form>
      )}

      {/* Core Accounting & Reconciliation Workbench */}
      <div
        ref={workbenchRef}
        className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-900/60 p-3.5 sm:p-4 space-y-3.5"
        data-testid="accounting-reconciliation-workbench"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-gray-800 dark:text-gray-200">
                  Accounting &amp; Reconciliation Workbench
                </span>
                {activeSection !== 'wallets' && (
                  <button
                    type="button"
                    onClick={() => selectSection('wallets')}
                    className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                  >
                    ← Back to Accounts
                  </button>
                )}
              </div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 font-mono tabular-nums">
                Coverage {reconciliationSummary.coveragePercent}% ({reconciliationSummary.verifiedCount + reconciliationSummary.dueSoonCount}/{reconciliationSummary.totalAccounts} verified)
                {' · '}
                {reconciliationSummary.totalUnreconciledTxCount} entries since last check
                {reconciliationSummary.staleCount + reconciliationSummary.neverReconciledCount > 0
                  ? ` · ${reconciliationSummary.staleCount + reconciliationSummary.neverReconciledCount} need audit`
                  : ' · All accounts current'}
              </p>
            </div>

            {activeSection !== 'reconcile_studio' && wallets.length > 0 && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setReconcileTargetWalletId(reconciliationSummary.oldestUnreconciledWalletId || wallets[0]?.id || null);
                  selectSection('reconcile_studio');
                }}
                className="h-8 text-xs bg-indigo-600 hover:bg-indigo-700 text-white whitespace-nowrap gap-1.5"
              >
                <Scale className="h-3.5 w-3.5" />
                Launch Balance Reconciler
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              isAdvanced
                ? [
                    { id: 'wallets' as const, label: 'Accounts & Balances', icon: WalletIcon },
                    { id: 'reconcile_studio' as const, label: 'Balance Reconciler', icon: Scale },
                    { id: 'statement_import' as const, label: 'Statement CSV Import', icon: FileSpreadsheet },
                    { id: 'review_inbox' as const, label: 'Review Inbox', icon: Inbox },
                    { id: 'journal_audit' as const, label: 'Double-Entry Ledger', icon: BookOpen },
                    { id: 'external_wealth_fx' as const, label: 'External Wealth & FX', icon: Globe },
                    { id: 'counterparties' as const, label: 'Counterparties', icon: Users },
                    { id: 'integrity_diagnostics' as const, label: 'Integrity Diagnostics', icon: Activity },
                  ]
                : [
                    { id: 'wallets' as const, label: 'Accounts & Balances', icon: WalletIcon },
                    { id: 'reconcile_studio' as const, label: 'Balance Reconciler', icon: Scale },
                  ]
            ).map((btn) => {
              const Icon = btn.icon;
              const isActive = activeSection === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => selectSection(btn.id)}
                  className={`relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-white'
                      : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:border-indigo-400'
                  }`}
                >
                  {isActive && (
                    <motion.div
                      layoutId="wallets-section-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-indigo-600 shadow-xs"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                  <span className="relative z-10">{btn.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Flagship Balance Reconciler Studio */}
        {activeSection === 'reconcile_studio' && (
          <AccountReconciliationStudio
            wallets={wallets}
            transactions={transactions}
            userId={user?.id}
            token={token}
            initialWalletId={reconcileTargetWalletId}
            onUpdateWallet={onUpdateWallet}
            onCreateTransaction={(payload) => dashboardService.createTransaction(payload, token)}
            onRefresh={onRefresh}
            onNotice={pushNotice}
            onError={setError}
          />
        )}

        {/* Upgraded Advanced Audit Workbench Panels */}
        {activeSection !== 'wallets' && activeSection !== 'reconcile_studio' && (
          <WorkbenchAuditPanels
            activeSection={activeSection}
            wallets={wallets}
            transactions={transactions}
            token={token}
            workbench={workbench}
            reviewInbox={reviewInbox}
            onSelectSection={selectSection}
            onOpenReconcileForWallet={(walletId) => {
              setReconcileTargetWalletId(walletId);
              selectSection('reconcile_studio');
            }}
            onNotice={pushNotice}
            onError={setError}
          />
        )}
      </div>

      {reconcileNotice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{reconcileNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setReconcileNotice(null)}
            className="text-emerald-600 hover:text-emerald-800"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {error && !showAddForm && !editingWallet && !deletingWallet && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Balance Sheet & Per-Wallet Interactive Graph Studio */}
      {activeSection === 'wallets' && wallets.length > 0 && (
        <div ref={graphPanelRef}>
          <WalletAnalyticsPanel
            wallets={wallets}
            transactions={transactions}
            debts={debts}
            investmentsData={investmentsData}
            selectedWalletId={selectedGraphWalletId}
            onSelectWalletId={setSelectedGraphWalletId}
            range={graphRange}
            onRangeChange={setGraphRange}
          />
        </div>
      )}

      {/* Wallets Grid / List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {wallets.map((wallet) => {
          const subtypeMeta = getAccountSubtypeMeta(wallet.accountSubtype, wallet.type);
          const glMeta = getGlCodeForWallet(wallet);
          const isCreditLiability = isCreditLiabilitySubtype(wallet.accountSubtype);
          const reconcileHealth = computeWalletReconciliationHealth(wallet, transactions);

          return (
          <div
            key={wallet.id}
            className={`relative rounded-xl border p-4 transition-all flex flex-col justify-between ${
              wallet.isMain
                ? 'border-indigo-200 dark:border-indigo-800/60 bg-gradient-to-br from-indigo-50/40 via-white to-white dark:from-indigo-950/20 dark:via-gray-900 dark:to-gray-900'
                : 'border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900'
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2.5 rounded-lg bg-gray-100 dark:bg-gray-800 shrink-0">
                    {getWalletIcon(wallet.type, wallet.accountSubtype)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h4 className="font-semibold text-gray-900 dark:text-gray-100 truncate max-w-[155px]">
                        {wallet.name}
                      </h4>
                      {wallet.isMain && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                          <Star className="h-2.5 w-2.5 fill-current" /> Primary
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate" title={`Ledger Account ${glMeta.code}`}>
                      <span className="font-medium text-gray-700 dark:text-gray-300">
                        {subtypeMeta.shortLabel}
                      </span>
                      {' · '}
                      <span>{ACCOUNTING_CLASS_META[subtypeMeta.accountingClass].shortTag}</span>
                      {wallet.institutionName ? ` · ${wallet.institutionName}` : ''}
                      {wallet.currency && wallet.currency !== 'MAD' ? ` · ${wallet.currency}` : ''}
                      {isAdvanced ? ` · GL ${subtypeMeta.glPrefix}` : ''}
                    </p>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-gray-500 dark:text-gray-400">
                      <button
                        type="button"
                        onClick={() => openReconcileForm(wallet)}
                        className={`font-medium hover:underline ${
                          reconcileHealth.freshness === 'verified'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : reconcileHealth.freshness === 'due_soon'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-gray-500 dark:text-gray-400'
                        }`}
                        title="Open Balance Reconciler for this account"
                      >
                        {reconcileHealth.freshness === 'never'
                          ? 'Unverified'
                          : reconcileHealth.daysSinceReconciled === 0
                            ? 'Verified today'
                            : `Verified ${reconcileHealth.daysSinceReconciled}d ago`}
                      </button>
                      {reconcileHealth.unreconciledTxCount > 0 && (
                        <span className="tabular-nums text-gray-400 dark:text-gray-500">
                          · {reconcileHealth.unreconciledTxCount} new tx
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openReconcileForm(wallet)}
                    className="p-1.5 text-gray-400 hover:text-indigo-600 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                    title="Reconcile Balance"
                  >
                    <Scale className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(wallet)}
                    className="p-1.5 text-gray-400 hover:text-blue-600 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                    title="Edit Wallet"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={wallets.length <= 1}
                    onClick={() => openDeleteModal(wallet)}
                    className={`p-1.5 rounded-md transition-colors ${
                      wallets.length <= 1
                        ? 'text-gray-300 dark:text-gray-700 cursor-not-allowed'
                        : 'text-gray-400 hover:text-red-600 hover:bg-gray-100 dark:hover:bg-gray-800'
                    }`}
                    title={wallets.length <= 1 ? 'Cannot delete the only wallet' : 'Delete Wallet'}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Balance figures */}
              {(() => {
                if (wallet.type === 'Investment') {
                  const invWallets = wallets.filter((w) => w.type === 'Investment');
                  const isFirstInvWallet = invWallets[0]?.id === wallet.id;
                  const invSummary = investmentsData?.investmentWallets?.find((iw) => iw.walletId === wallet.id);
                  const isBinanceLinked =
                    invSummary?.isBinanceLinked ??
                    (wallet.name.toLowerCase().includes('binance') || isFirstInvWallet);

                  const linkedStocks = (investmentsData?.positions || []).filter(
                    (p) =>
                      !p.isWatchlistOnly &&
                      p.sharesNum > 0 &&
                      p.source !== 'binance' &&
                      (p.walletId === wallet.id || (!p.walletId && isFirstInvWallet))
                  );
                  const uninvestedCashMad = wallet.balance ?? 0;
                  const binanceCryptoMad = isBinanceLinked
                    ? investmentsData?.binance?.cryptoEquityMad ?? 0
                    : 0;
                  const linkedStockValueMad =
                    linkedStocks.reduce((sum, p) => sum + p.marketValueMad, 0) + binanceCryptoMad;
                  const totalBrokerageMad = uninvestedCashMad + linkedStockValueMad;

                  return (
                    <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-800/80 space-y-2.5">
                      <div className="flex items-baseline justify-between">
                        <div>
                          <p className="text-[11px] text-gray-500 dark:text-gray-400">
                            {isBinanceLinked ? 'Protected Cash / Stablecoin Reserve' : 'Uninvested Brokerage Cash'}
                          </p>
                          <div className="text-xl font-bold font-mono tabular-nums text-gray-900 dark:text-gray-100">
                            {uninvestedCashMad.toFixed(2)}{' '}
                            <span className="text-xs font-medium text-gray-500">MAD</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] text-gray-500 dark:text-gray-400">
                            {isBinanceLinked ? 'Binance Spot & Equity' : 'Linked Stock Equity'}
                          </p>
                          <div className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                            {linkedStockValueMad.toFixed(2)}{' '}
                            <span className="text-[10px] font-medium text-gray-400">MAD</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50">
                        <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                          <TrendingUp className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                          <span>Total Account Position:</span>
                        </div>
                        <span className="font-bold font-mono tabular-nums text-amber-900 dark:text-amber-200">
                          {totalBrokerageMad.toFixed(2)} MAD
                        </span>
                      </div>

                      {isBinanceLinked && investmentsData?.binance?.connected && (
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-[11px] text-gray-500 dark:text-gray-400 font-mono tabular-nums">
                            Binance Stablecoins: {(investmentsData.binance.stablecoinReserveMad || 0).toFixed(0)} MAD
                          </span>
                          <button
                            type="button"
                            disabled={loading}
                            onClick={async () => {
                              setLoading(true);
                              setError(null);
                              try {
                                const res = await dashboardService.syncBinanceWallet(
                                  { walletId: wallet.id, mode: 'stablecoins_only' },
                                  token
                                );
                                await onUpdateWallet(wallet.id, { name: wallet.name });
                                setReconcileNotice(
                                  `Synced ${wallet.name} with Binance Spot Stablecoin Reserve (${fmtFixed(res?.syncedBalanceMad, 2)} MAD).`
                                );
                                setTimeout(() => setReconcileNotice(null), 5000);
                              } catch (err: any) {
                                setError(err?.message || 'Failed to sync with Binance Spot');
                              } finally {
                                setLoading(false);
                              }
                            }}
                            className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            Sync Binance Cash
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 pt-0.5">
                        <span>Protected Reserve (excluded from Safe-to-Spend)</span>
                        {onOpenInvestments && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose?.();
                              onOpenInvestments();
                            }}
                            className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                          >
                            Open Investments →
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                const isCreditCard = isCreditLiability;
                if (isCreditCard) {
                  const limit = toSafeNum(wallet.creditLimit, 0);
                  const rawBal = toSafeNum(wallet.balance, 0);
                  const owedLiability = rawBal < 0 ? Math.abs(rawBal) : toSafeNum(wallet.liabilityBalance, 0);
                  const availableCredit = Math.max(0, limit - owedLiability);
                  const utilPct = limit > 0 ? Math.min(100, (owedLiability / limit) * 100) : 0;

                  return (
                    <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-800/80 space-y-2">
                      <div className="flex items-baseline justify-between">
                        <div>
                          <p className="text-[11px] text-gray-500 dark:text-gray-400">Statement Liability Owed</p>
                          <div className="text-xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                            {fmtFixed(owedLiability, 2)} <span className="text-xs font-medium text-gray-500">{wallet.currency || 'MAD'}</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] text-gray-500 dark:text-gray-400">Available Credit</p>
                          <div className="text-base font-bold font-mono tabular-nums text-gray-900 dark:text-gray-100">
                            {fmtFixed(availableCredit, 0)} / {fmtFixed(limit, 0)} <span className="text-[10px] text-gray-400">MAD</span>
                          </div>
                        </div>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                        <div
                          className={`h-full ${utilPct > 75 ? 'bg-rose-500' : utilPct > 30 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                          style={{ width: `${utilPct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
                        <span>Utilization: {fmtFixed(utilPct, 1)}% (Excluded from cash liquidity)</span>
                        {wallet.paymentDueDay && <span>Due: Day {wallet.paymentDueDay}</span>}
                      </div>
                    </div>
                  );
                }

                const {
                  periodBounds,
                  dueItems,
                  futureItems,
                  committedBills,
                } = getWalletSubscriptionsForPeriod({
                  subscriptions: subscriptions || [],
                  walletId: wallet.id,
                  isMain: Boolean(wallet.isMain),
                  payrolls,
                });
                const isSavingsReserve = subtypeMeta.accountingClass === 'Reserve Asset';
                const totalAssignedCount = dueItems.length + futureItems.length;
                const walletBal = toSafeNum(wallet.balance, 0);
                const safeToSpend = walletBal - committedBills;
                const isOverdraftRisk = !isSavingsReserve && safeToSpend < 0;
                const isExpanded = Boolean(expandedWalletBills[wallet.id]);

                return (
                  <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-800/80 space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                          {isSavingsReserve ? 'Protected Reserve' : 'Total Balance'}
                        </p>
                        <div className="text-xl font-bold font-mono tabular-nums text-gray-900 dark:text-gray-100">
                          {fmtFixed(walletBal, 2)}{' '}
                          <span className="text-xs font-medium text-gray-500">{wallet.currency || 'MAD'}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        {isSavingsReserve ? (
                          <>
                            <p className="text-[11px] text-gray-500 dark:text-gray-400">Safe-to-Spend</p>
                            <div className="text-xs font-semibold text-violet-600 dark:text-violet-400">
                              Ring-fenced Reserve
                            </div>
                          </>
                        ) : (
                          <>
                            <p className="text-[11px] text-gray-500 dark:text-gray-400">Safe-to-Spend</p>
                            <div className={`text-base font-bold font-mono tabular-nums ${isOverdraftRisk ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                              {fmtFixed(safeToSpend, 2)}{' '}
                              <span className="text-[10px] font-medium text-gray-400">{wallet.currency || 'MAD'}</span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Committed bills row (scoped strictly to active financial period) */}
                    <div className="flex items-center justify-between gap-2 text-xs py-1.5 px-2 rounded-lg bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800">
                      <div className="flex items-center gap-1.5 min-w-0 text-gray-600 dark:text-gray-300">
                        <Repeat className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                        <span className="truncate" title={`Active ${periodBounds.isFinancialPeriod ? 'Financial Period' : 'Month'}: ${periodBounds.label}`}>
                          Committed ({periodBounds.label}):
                        </span>
                      </div>
                      <span className="font-semibold font-mono tabular-nums text-gray-900 dark:text-gray-100 shrink-0">
                        {fmtFixed(committedBills, 2)} MAD ({dueItems.length} due{futureItems.length > 0 ? ` · +${futureItems.length} next` : ''})
                      </span>
                    </div>

                    {/* Overdraft risk alert */}
                    {isOverdraftRisk && (
                      <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-2 text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-start gap-1.5 animate-pulse">
                        <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                        <span>⚠️ Overdraft Alert: Upcoming bills exceed balance by {fmtFixed(Math.abs(safeToSpend), 2)} MAD!</span>
                      </div>
                    )}

                    {/* Expandable assigned bills list */}
                    {totalAssignedCount > 0 && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => setExpandedWalletBills(prev => ({ ...prev, [wallet.id]: !prev[wallet.id] }))}
                          className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 w-full justify-between py-1"
                        >
                          <span>
                            {dueItems.length > 0
                              ? `Due This Period (${dueItems.length})${futureItems.length > 0 ? ` · Next Periods (${futureItems.length})` : ''}`
                              : `Scheduled Next Periods (${futureItems.length})`}
                          </span>
                          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        </button>

                        {isExpanded && (
                          <div className="mt-1 space-y-1.5 max-h-52 overflow-y-auto pr-0.5 animate-in fade-in">
                            {dueItems.map(({ sub, occurrencesInPeriod, periodCommitmentAmount, isOverdue, nextBillingDay }) => {
                              const isVarSub = isVariableSubscription(sub);
                              const isPrompting = varBillPromptId === sub.id;
                              const nextDateLabel = nextBillingDay
                                ? nextBillingDay.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                                : null;
                              return (
                                <div
                                  key={sub.id}
                                  className="flex flex-wrap items-center justify-between gap-1.5 p-1.5 rounded-md bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 text-xs"
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-sm">{sub.icon || '📱'}</span>
                                    <div className="min-w-0">
                                      <span className="font-medium truncate block max-w-[125px] text-gray-800 dark:text-gray-200">
                                        {sub.name}
                                      </span>
                                      {(nextDateLabel || occurrencesInPeriod > 1 || isOverdue) && (
                                        <span className={`text-[10px] block ${isOverdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : 'text-gray-400 dark:text-gray-500'}`}>
                                          {isOverdue ? 'Overdue · ' : ''}
                                          {nextDateLabel || 'Unscheduled'}
                                          {occurrencesInPeriod > 1 ? ` · ${occurrencesInPeriod}× in period` : ''}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {!isPrompting ? (
                                      <>
                                        <span className="font-bold font-mono tabular-nums text-gray-900 dark:text-gray-100">
                                          {isVarSub ? '~' : ''}{fmtFixed(periodCommitmentAmount, 0)} MAD
                                        </span>
                                        {onPaySubscription && (
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            disabled={payingSubId === sub.id}
                                            onClick={async (e) => {
                                              e.stopPropagation();
                                              if (isVarSub) {
                                                setVarBillPromptId(sub.id);
                                                setVarBillAmount(fmtFixed(sub.amount, 2));
                                                return;
                                              }
                                              setPayingSubId(sub.id);
                                              try {
                                                await onPaySubscription(sub.id, { walletId: wallet.id });
                                              } finally {
                                                setPayingSubId(null);
                                              }
                                            }}
                                            className="h-6 px-1.5 text-[10px] text-purple-600 dark:text-purple-400 hover:bg-purple-50"
                                          >
                                            {isVarSub ? 'Log' : 'Pay'}
                                          </Button>
                                        )}
                                      </>
                                    ) : (
                                      <>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0.01"
                                          value={varBillAmount}
                                          onChange={(e) => setVarBillAmount(e.target.value)}
                                          onClick={(e) => e.stopPropagation()}
                                          className="w-16 h-6 rounded border border-amber-400 dark:border-amber-700 bg-white dark:bg-gray-900 px-1.5 text-[11px] font-mono tabular-nums text-gray-900 dark:text-gray-100"
                                        />
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          disabled={payingSubId === sub.id}
                                          onClick={async (e) => {
                                            e.stopPropagation();
                                            const parsed = parseFloat(varBillAmount);
                                            if (!Number.isFinite(parsed) || parsed <= 0 || !onPaySubscription) return;
                                            setPayingSubId(sub.id);
                                            try {
                                              await onPaySubscription(sub.id, {
                                                walletId: wallet.id,
                                                amount: parsed,
                                                baselineUpdateMode: sub.autoUpdateBaseline ? 'rolling_avg' : 'keep',
                                              });
                                              setVarBillPromptId(null);
                                            } finally {
                                              setPayingSubId(null);
                                            }
                                          }}
                                          className="h-6 px-1.5 text-[10px] text-amber-700 dark:text-amber-300 font-semibold"
                                        >
                                          OK
                                        </Button>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setVarBillPromptId(null);
                                          }}
                                          className="text-gray-400 hover:text-gray-600"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                            {futureItems.length > 0 && (
                              <div className="pt-1.5 mt-1 border-t border-dashed border-gray-200 dark:border-gray-700/80 space-y-1">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500 px-0.5">
                                  Next Financial Period(s) · Excluded from Current Safe-to-Spend
                                </p>
                                {futureItems.map(({ sub, nextBillingDay }) => (
                                  <div
                                    key={`future-${sub.id}`}
                                    className="flex items-center justify-between gap-1.5 p-1.5 rounded-md bg-gray-50/70 dark:bg-gray-800/40 border border-gray-100 dark:border-gray-800 text-xs opacity-80"
                                  >
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="text-sm">{sub.icon || '📱'}</span>
                                      <div className="min-w-0">
                                        <span className="font-medium truncate block max-w-[125px] text-gray-600 dark:text-gray-300">
                                          {sub.name}
                                        </span>
                                        {nextBillingDay && (
                                          <span className="text-[10px] text-gray-400 block">
                                            Next: {nextBillingDay.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                    <span className="font-mono tabular-nums text-[11px] font-semibold text-gray-500 dark:text-gray-400 shrink-0">
                                      {fmtFixed(sub.amount, 0)} MAD
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
              {/* Inline Per-Wallet Historical Balance Sparkline */}
              <WalletCardSparkline
                summary={walletAnalyticsMap.perWallet[wallet.id]}
                isLiability={isCreditLiability}
                onInspect={() => {
                  setSelectedGraphWalletId(wallet.id);
                  graphPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              />
            </div>

            {/* Bottom Actions */}
            {!wallet.isMain && wallet.type !== 'Investment' && !isCreditLiability && (
              <div className="mt-3 pt-2">
                <button
                  type="button"
                  onClick={() => handleMakeMain(wallet)}
                  disabled={loading}
                  className="w-full text-center text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300 py-1.5 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/30 transition-colors flex items-center justify-center gap-1"
                >
                  <Star className="h-3 w-3" />
                  {wallet.type === 'Savings' ? 'Swap as Primary Bank' : 'Make Primary'}
                </button>
              </div>
            )}
          </div>
          );
        })}
      </div>

      {/* Delete Confirmation Modal */}
      {deletingWallet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="bg-white dark:bg-gray-900 rounded-xl max-w-md w-full p-6 shadow-xl border border-gray-200 dark:border-gray-800 space-y-4 animate-in zoom-in-95">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-full bg-red-100 dark:bg-red-900/30 text-red-600 shrink-0">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                  Delete Wallet: {deletingWallet.name}
                </h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  Transactions linked to this wallet need to be safely transferred to another active wallet.
                </p>
              </div>
            </div>

            <div className="space-y-1.5 pt-2">
              <label className="text-xs font-medium text-gray-700 dark:text-gray-300">
                Reassign all existing transactions to:
              </label>
              <Select
                value={reassignTargetId}
                onChange={(e) => setReassignTargetId(e.target.value)}
                className="w-full"
              >
                {wallets
                  .filter((w) => w.id !== deletingWallet.id)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({getAccountSubtypeMeta(w.accountSubtype, w.type).shortLabel})
                    </option>
                  ))}
              </Select>
            </div>

            {error && (
              <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1">
                <AlertCircle className="h-3.5 w-3.5" />
                {error}
              </p>
            )}

            <div className="flex justify-end gap-3 pt-3 border-t border-gray-100 dark:border-gray-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeletingWallet(null)}
                disabled={loading}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={confirmDelete}
                disabled={loading}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                {loading ? 'Deleting...' : 'Delete & Reassign'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto animate-in fade-in">
        <div className="w-full max-w-4xl bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 p-6 my-8 max-h-[90vh] overflow-y-auto">
          <div className="flex justify-end pb-2">
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {content}
        </div>
      </div>
    );
  }

  return (
    <Card>
      <CardContent className="pt-6">
        {content}
      </CardContent>
    </Card>
  );
};
