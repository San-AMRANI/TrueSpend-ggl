import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Transaction, Wallet, CategoryBudget, Subscription, Goal, Debt, Payroll, DashboardTab, InvestmentsData, StockOrder } from '../../types';
import { expenseCategories, incomeAndTransferCategories, normalizeCategory } from '../../lib/categories';
import { filterTransactions, TransactionFilters, netExpenseOf, isReimbursementIncome, isInvestmentTransaction } from '../../lib/finance';
import { getFinancialPeriods } from '../../lib/financialMonth';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import TransactionForm from '../TransactionForm';
import { useAuth } from '../../context/AuthContext';
import { dashboardService } from '../../services/api/dashboardService';
import { useProgressiveItems } from '../ui/ProgressiveSection';
import type { TransactionsWindowMeta } from '../../lib/bootstrapScopes';
import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Edit2,
  Filter,
  Landmark,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
  Tag,
  Copy,
  Download,
  Layers,
  List,
  Table as TableIcon,
  Eye,
  CheckSquare,
  Square,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Wallet as WalletIcon,
  ArrowRight,
  Clock,
  Sparkles,
  PieChart,
  Repeat,
  Users,
  Coins,
  SlidersHorizontal,
  ChevronRight,
} from 'lucide-react';
import { format, isToday, isYesterday, parseISO } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';

interface TransactionsTabProps {
  transactions: Transaction[];
  wallets: { id: string; name: string; type?: string; balance?: number }[];
  contexts?: any[];
  budgets?: CategoryBudget[];
  subscriptions?: Subscription[];
  goals?: Goal[];
  debts?: Debt[];
  payrolls?: Payroll[];
  investmentsData?: InvestmentsData | null;
  isHydratingHistory?: boolean;
  transactionsWindow?: TransactionsWindowMeta | null;
  setActiveTab?: (tab: DashboardTab) => void;
  handleDeleteTx: (id: string) => Promise<void> | void;
  fetchData: () => void;
  selectedTransactionId?: string | null;
  onSelectionHandled?: () => void;
}

const initialFilters: TransactionFilters = {
  datePreset: 'all',
  types: [],
  categories: [],
  wallets: [],
  reimbursable: 'all',
  debtRelationship: 'all',
  sort: 'newest',
};

type ViewMode = 'grouped' | 'compact' | 'table';
type QuickPreset = 'all' | 'expense' | 'income' | 'transfer' | 'stocks' | 'split' | 'partial' | 'over_budget' | 'high_value';

export const TransactionsTab: React.FC<TransactionsTabProps> = ({
  transactions,
  wallets,
  contexts = [],
  budgets = [],
  subscriptions = [],
  goals = [],
  debts = [],
  payrolls = [],
  investmentsData = null,
  isHydratingHistory = false,
  transactionsWindow = null,
  setActiveTab,
  handleDeleteTx,
  fetchData,
  selectedTransactionId,
  onSelectionHandled,
}) => {
  const { token, user } = useAuth();
  const userScope = user?.id || 'default';
  const [filters, setFilters] = useState<TransactionFilters>(initialFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('grouped');
  const [quickPreset, setQuickPreset] = useState<QuickPreset>('all');
  const [pageSize, setPageSize] = useState<25 | 50 | 100 | 'all'>(50);
  const [visibleCount, setVisibleCount] = useState<number>(50);
  const deferredFilters = useDeferredValue(filters);
  const deferredQuickPreset = useDeferredValue(quickPreset);

  // Phase 3.6: User-scoped Saved Ledger Filters
  type SavedLedgerFilter = {
    id: string;
    name: string;
    filters: TransactionFilters;
    quickPreset: QuickPreset;
  };
  const savedFiltersKey = `truespend_saved_ledger_filters_v1_${userScope}`;
  const [savedFilters, setSavedFilters] = useState<SavedLedgerFilter[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(savedFiltersKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [isSavingFilter, setIsSavingFilter] = useState(false);
  const [newFilterName, setNewFilterName] = useState('');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(savedFiltersKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setSavedFilters(Array.isArray(parsed) ? parsed : []);
    } catch {
      setSavedFilters([]);
    }
  }, [savedFiltersKey]);

  const persistSavedFilters = (next: SavedLedgerFilter[]) => {
    setSavedFilters(next);
    try {
      localStorage.setItem(savedFiltersKey, JSON.stringify(next));
    } catch {}
  };

  const handleSaveCurrentFilter = () => {
    const trimmed = newFilterName.trim();
    if (!trimmed) return;
    const entry: SavedLedgerFilter = {
      id: `sf-${Date.now()}`,
      name: trimmed,
      filters: { ...filters },
      quickPreset,
    };
    persistSavedFilters([entry, ...savedFilters].slice(0, 12));
    setNewFilterName('');
    setIsSavingFilter(false);
  };

  // Form states
  const [showForm, setShowForm] = useState(false);
  const [formInitialType, setFormInitialType] = useState<'Income' | 'Expense' | 'Transfer' | undefined>(undefined);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [duplicateTransaction, setDuplicateTransaction] = useState<Transaction | null>(null);

  // Inspector modal state
  const [inspectingTx, setInspectingTx] = useState<Transaction | null>(null);
  const [medSettleOpen, setMedSettleOpen] = useState(false);
  const [medSettleOutcome, setMedSettleOutcome] = useState<'covered' | 'partial' | 'not_covered'>('covered');
  const [medSettleAmount, setMedSettleAmount] = useState('');
  const [medSettleWalletId, setMedSettleWalletId] = useState<string>('');
  const [medSettleCloseClaim, setMedSettleCloseClaim] = useState(true);
  const [medSettleBusy, setMedSettleBusy] = useState(false);
  const [medSettleError, setMedSettleError] = useState<string | null>(null);

  useEffect(() => {
    setMedSettleOpen(false);
    setMedSettleOutcome('covered');
    setMedSettleAmount('');
    setMedSettleCloseClaim(true);
    setMedSettleError(null);
    const defaultWallet =
      wallets.find((w) => w.type === 'Bank')?.id || wallets[0]?.id || '';
    setMedSettleWalletId(defaultWallet);
  }, [inspectingTx?.id, wallets]);

  useEffect(() => {
    if (!inspectingTx) return;
    const latest = transactions.find((t) => t.id === inspectingTx.id);
    if (latest && latest !== inspectingTx) {
      setInspectingTx(latest);
    }
  }, [transactions, inspectingTx]);

  const handleConfirmInspectorMedicalSettle = async (debtId: string) => {
    if (!token) return;
    const amt = medSettleOutcome === 'not_covered' ? 0 : Number.parseFloat(medSettleAmount);
    const effectiveClose = medSettleOutcome === 'not_covered' ? true : medSettleCloseClaim;
    if (!Number.isFinite(amt) || amt < 0) {
      setMedSettleError('Enter a valid amount.');
      return;
    }
    if (amt <= 0 && !effectiveClose) {
      setMedSettleError('Enter a positive amount or select Not Covered (0).');
      return;
    }
    const resolvedWallet = medSettleWalletId || wallets[0]?.id || '';
    if (amt > 0 && !resolvedWallet) {
      setMedSettleError('Select a destination wallet.');
      return;
    }
    setMedSettleBusy(true);
    setMedSettleError(null);
    try {
      await dashboardService.settleDebt(
        debtId,
        amt,
        token,
        '🩺 Health & Medical',
        amt > 0 ? resolvedWallet : undefined,
        {
          closeAsFinalSettlement: effectiveClose,
          reason:
            amt <= 0.001
              ? 'Not covered by insurance'
              : 'Non-reimbursed medicine / insurer deduction',
        }
      );
      setMedSettleOpen(false);
      await fetchData();
    } catch (err: any) {
      setMedSettleError(err?.message || 'Failed to settle medical claim.');
    } finally {
      setMedSettleBusy(false);
    }
  };

  // Declare Purchase as Physical / External Asset modal state
  const [declaringAssetTx, setDeclaringAssetTx] = useState<Transaction | null>(null);
  const [assetModalName, setAssetModalName] = useState('');
  const [assetModalCategory, setAssetModalCategory] = useState('Electronics & Equipment');
  const [assetModalValuation, setAssetModalValuation] = useState('');
  const [assetModalLiquid, setAssetModalLiquid] = useState(false);
  const [isDeclaringAsset, setIsDeclaringAsset] = useState(false);
  const [declareAssetError, setDeclareAssetError] = useState<string | null>(null);

  // Deletion modals
  const [transactionToDelete, setTransactionToDelete] = useState<Transaction | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Multi-selection & Batch actions
  const [selectedTxIds, setSelectedTxIds] = useState<Set<string>>(new Set());
  const [batchActionType, setBatchActionType] = useState<'category' | 'wallet' | 'delete' | null>(null);
  const [batchCategory, setBatchCategory] = useState<string>(expenseCategories[0]);
  const [batchWalletId, setBatchWalletId] = useState<string>(wallets[0]?.id || '');
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);

  // O(1) lookup maps for wallets, contexts, and budgets
  const walletById = useMemo(
    () => new Map((wallets || []).map((w) => [w.id, w])),
    [wallets]
  );
  const contextById = useMemo(
    () => new Map((contexts || []).map((c) => [c.id, c])),
    [contexts]
  );
  const budgetByPeriodCat = useMemo(() => {
    const map = new Map<string, CategoryBudget>();
    for (const b of budgets) {
      if (b.category && b.year && b.month) {
        map.set(`${b.year}-${b.month}-${normalizeCategory(b.category)}`, b);
      }
    }
    return map;
  }, [budgets]);

  // Precompute sorted financial periods once per payroll change instead of per transaction
  const financialPeriods = useMemo(
    () => (payrolls && payrolls.length >= 2 ? getFinancialPeriods(payrolls) : []),
    [payrolls]
  );

  // Helper to determine the financial year and month for a given transaction date in O(P) without re-sorting
  const getTxPeriod = (txDateStr: string | Date) => {
    const d = new Date(txDateStr);
    if (financialPeriods.length > 0) {
      const matched = financialPeriods.find((item) => d >= item.start && d <= item.end);
      if (matched) return { year: matched.year, month: matched.month };
    }
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
    };
  };

  // Single-pass O(N) calculation of spending per category per financial month:
  // "year-month-normalizedCategory" -> totalSpent
  const categorySpentMap = useMemo(() => {
    const map = new Map<string, number>();

    for (const tx of transactions) {
      if (tx.type !== 'Expense' && tx.type !== 'Debt Repayment' && tx.type !== 'Transfer') continue;

      let txCategory = normalizeCategory(tx.category);
      if (tx.type === 'Transfer' && tx.destinationWalletId) {
        const dest = walletById.get(tx.destinationWalletId);
        if (dest) {
          const destType = dest.type?.toLowerCase();
          if (destType === 'investment') {
            txCategory = '📈 Investments';
          } else if (destType === 'savings') {
            txCategory = '🛟 Emergency & goals Fund';
          } else {
            txCategory = '🔄 Transfer';
          }
        }
      }

      if (!txCategory) continue;

      let countsAsSpend = false;
      if (tx.type === 'Expense') {
        if (tx.walletId) {
          const sourceWallet = walletById.get(tx.walletId);
          const sourceType = sourceWallet?.type?.toLowerCase();
          if (txCategory === '📈 Investments' && sourceType === 'investment') continue;
          if (txCategory === '🛟 Emergency & goals Fund' && sourceType === 'savings') continue;
        }
        countsAsSpend = true;
      } else if (tx.type === 'Debt Repayment' && txCategory === '💳 Debt & Obligations') {
        countsAsSpend = true;
      } else if (tx.type === 'Transfer' && txCategory !== '🔄 Transfer' && txCategory !== 'Transfer') {
        countsAsSpend = true;
      }

      if (!countsAsSpend) continue;

      const period = getTxPeriod(tx.createdAt);
      const key = `${period.year}-${period.month}-${txCategory}`;
      map.set(key, (map.get(key) || 0) + netExpenseOf(tx));
    }

    return map;
  }, [transactions, financialPeriods, walletById]);

  // Active subscriptions normalized lookup
  const activeSubs = useMemo(() => {
    return (subscriptions || []).filter((s) => s.status !== 'cancelled');
  }, [subscriptions]);

  // Match a transaction to a subscription
  const getMatchedSubscription = (tx: Transaction): Subscription | undefined => {
    if (tx.type !== 'Expense') return undefined;
    const notesLower = (tx.notes || '').toLowerCase().trim();
    const catLower = (tx.category || '').toLowerCase().trim();

    return activeSubs.find((sub) => {
      const subNameLower = sub.name.toLowerCase().trim();
      if (notesLower && (notesLower.includes(subNameLower) || subNameLower.includes(notesLower))) {
        return true;
      }
      if (catLower && catLower === sub.category.toLowerCase().trim()) {
        const txAmt = parseFloat(tx.amount) || 0;
        const subAmt = parseFloat(sub.amount) || 0;
        if (Math.abs(txAmt - subAmt) < 0.5) return true;
      }
      return false;
    });
  };

  // Match a transaction to a Stock Order (Buy / Sell / Dividend)
  const stockOrderByTxId = useMemo(() => {
    const map = new Map<string, StockOrder>();
    for (const order of investmentsData?.orders || []) {
      if (order.linkedTransactionId) {
        map.set(order.linkedTransactionId, order);
      }
    }
    return map;
  }, [investmentsData?.orders]);

  const getMatchedStockOrder = (tx: Transaction): StockOrder | undefined => {
    return stockOrderByTxId.get(tx.id);
  };

  // Check budget health for an expense transaction in O(1)
  const getTransactionBudgetHealth = (tx: Transaction) => {
    if (tx.type !== 'Expense' || !tx.category) return null;
    const { year: y, month: m } = getTxPeriod(tx.createdAt);
    const normCat = normalizeCategory(tx.category);
    const key = `${y}-${m}-${normCat}`;

    const budget = budgetByPeriodCat.get(key);
    if (!budget) return null;

    const budgetLimit = parseFloat(budget.amount) || 0;
    const totalSpent = categorySpentMap.get(key) || 0;

    const usagePercent = budgetLimit > 0 ? (totalSpent / budgetLimit) * 100 : 0;
    const isOver = totalSpent > budgetLimit;
    const isWarning = usagePercent >= 80 && !isOver;

    return {
      budgetLimit,
      totalSpent,
      usagePercent,
      isOver,
      isWarning,
      category: budget.category,
      year: y,
      month: m,
    };
  };

  // Categories list
  const categories = useMemo(() => [...expenseCategories], []);

  // Filter transactions
  const visibleTransactions = useMemo(() => {
    let result = filterTransactions(transactions, deferredFilters);

    // Apply quick presets if active
    if (deferredQuickPreset === 'expense') {
      result = result.filter((tx) => tx.type === 'Expense');
    } else if (deferredQuickPreset === 'income') {
      result = result.filter((tx) => tx.type === 'Income');
    } else if (deferredQuickPreset === 'transfer') {
      result = result.filter((tx) => tx.type === 'Transfer');
    } else if (deferredQuickPreset === 'stocks') {
      result = result.filter(
        (tx) =>
          stockOrderByTxId.has(tx.id) ||
          isInvestmentTransaction(tx, wallets) ||
          normalizeCategory(tx.category) === '📈 Investments' ||
          normalizeCategory(tx.category) === '📈 Investment Returns / Dividends'
      );
    } else if (deferredQuickPreset === 'split') {
      result = result.filter(
        (tx) => (tx.splits && tx.splits.length > 0) || (parseFloat(tx.reimbursableAmount || '0') > 0)
      );
    } else if (deferredQuickPreset === 'partial') {
      result = result.filter(
        (tx) => Boolean(tx.isPartialPayment) || parseFloat(tx.unpaidAmount || '0') > 0
      );
    } else if (deferredQuickPreset === 'high_value') {
      result = result.filter((tx) => parseFloat(tx.amount) >= 500);
    } else if (deferredQuickPreset === 'over_budget') {
      result = result.filter((tx) => {
        const bh = getTransactionBudgetHealth(tx);
        return bh && bh.isOver;
      });
    }

    return result;
  }, [deferredFilters, transactions, deferredQuickPreset, budgetByPeriodCat, categorySpentMap, stockOrderByTxId, wallets]);

  // Reset pagination window when filters, quickPreset, or pageSize change
  useEffect(() => {
    if (pageSize !== 'all') {
      setVisibleCount(pageSize);
    }
  }, [filters, quickPreset, pageSize]);

  // Deep-link selection handling (expands pagination window if needed so the target row is visible)
  useEffect(() => {
    if (!selectedTransactionId) return;
    const transaction = transactions.find((item) => item.id === selectedTransactionId);
    if (transaction) {
      const idx = visibleTransactions.findIndex((item) => item.id === selectedTransactionId);
      if (idx >= 0 && pageSize !== 'all' && idx >= visibleCount) {
        setVisibleCount(Math.ceil((idx + 1) / pageSize) * pageSize);
      }
      setInspectingTx(transaction);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    onSelectionHandled?.();
  }, [onSelectionHandled, selectedTransactionId, transactions, visibleTransactions, pageSize, visibleCount]);

  // Slice transactions for progressive DOM rendering
  const paginatedTransactions = useMemo(() => {
    if (pageSize === 'all') return visibleTransactions;
    return visibleTransactions.slice(0, visibleCount);
  }, [visibleTransactions, pageSize, visibleCount]);

  // Progressive frame-by-frame DOM hydration prevents main-thread freezes when rendering 50-500+ rows
  const { visibleItems: progressiveTransactions, isComplete: isListRenderComplete } =
    useProgressiveItems(paginatedTransactions, 24, 36);

  // Active filter count
  const activeFilterCount = [
    filters.datePreset !== 'all',
    Boolean(filters.types?.length),
    Boolean(filters.categories?.length),
    Boolean(filters.wallets?.length),
    filters.minAmount !== undefined,
    filters.maxAmount !== undefined,
    filters.reimbursable !== 'all',
    filters.debtRelationship !== 'all',
    quickPreset !== 'all',
  ].filter(Boolean).length;

  const update = (patch: Partial<TransactionFilters>) => setFilters((current) => ({ ...current, ...patch }));
  const toggle = <T,>(values: T[] | undefined, value: T) =>
    values?.includes(value) ? values.filter((item) => item !== value) : [...(values || []), value];
  const clearFilters = () => {
    setFilters({ ...initialFilters, query: filters.query });
    setQuickPreset('all');
  };

  // Editor actions
  const openEdit = (transaction: Transaction) => {
    setEditingTransaction(transaction);
    setDuplicateTransaction(null);
    setShowForm(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openDuplicate = (transaction: Transaction) => {
    setDuplicateTransaction(transaction);
    setEditingTransaction(null);
    setShowForm(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openNewForm = (type?: 'Income' | 'Expense' | 'Transfer') => {
    setFormInitialType(type);
    setEditingTransaction(null);
    setDuplicateTransaction(null);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeEditor = () => {
    setEditingTransaction(null);
    setDuplicateTransaction(null);
    setShowForm(false);
    setFormInitialType(undefined);
  };

  const openDeclareAssetModal = (tx: Transaction) => {
    const rawTotal =
      tx.isPartialPayment && parseFloat(tx.totalBillAmount || '0') > 0
        ? parseFloat(tx.totalBillAmount!)
        : parseFloat(tx.amount) || 0;
    const defaultName =
      (tx.notes || '').trim() ||
      (tx.category || '').replace(/^[^\w]+/, '').trim() ||
      'Purchased Asset';
    setDeclaringAssetTx(tx);
    setAssetModalName(defaultName);
    setAssetModalCategory('Electronics & Equipment');
    setAssetModalValuation(rawTotal > 0 ? rawTotal.toFixed(2) : '');
    setAssetModalLiquid(false);
    setDeclareAssetError(null);
  };

  const handleConfirmDeclareAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!declaringAssetTx) return;
    const val = parseFloat(assetModalValuation);
    if (!Number.isFinite(val) || val <= 0) {
      setDeclareAssetError('Please enter a valid positive asset valuation in MAD.');
      return;
    }
    setIsDeclaringAsset(true);
    setDeclareAssetError(null);
    try {
      const txDateStr = format(new Date(declaringAssetTx.createdAt), 'yyyy-MM-dd');
      const finalName = assetModalName.trim() || 'Purchased Asset';
      await dashboardService.upsertExternalWealthItem(
        {
          name: finalName,
          itemType: 'Asset',
          category: assetModalCategory || 'Electronics & Equipment',
          amountMad: val,
          currency: 'MAD',
          isLiquid: assetModalLiquid,
          notes: `Declared from expense transaction #${declaringAssetTx.id.slice(0, 8)} on ${txDateStr}`,
        },
        token
      );
      window.dispatchEvent(
        new CustomEvent('truespend:toast', {
          detail: {
            message: `"${finalName}" (${val.toFixed(0)} MAD) declared as an Asset in External Wealth!`,
            type: 'success',
          },
        })
      );
      setDeclaringAssetTx(null);
      await fetchData();
    } catch (err: any) {
      setDeclareAssetError(err?.message || 'Unable to declare asset.');
    } finally {
      setIsDeclaringAsset(false);
    }
  };

  // Single delete
  const confirmDelete = async () => {
    if (!transactionToDelete) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await handleDeleteTx(transactionToDelete.id);
      if (inspectingTx?.id === transactionToDelete.id) {
        setInspectingTx(null);
      }
      setTransactionToDelete(null);
      selectedTxIds.delete(transactionToDelete.id);
      setSelectedTxIds(new Set(selectedTxIds));
    } catch (err: any) {
      setDeleteError(err?.message || 'Failed to delete transaction.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Multi-select management
  const toggleSelectTx = (id: string) => {
    const next = new Set(selectedTxIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedTxIds(next);
  };

  const toggleSelectAll = () => {
    if (selectedTxIds.size === visibleTransactions.length && visibleTransactions.length > 0) {
      setSelectedTxIds(new Set());
    } else {
      setSelectedTxIds(new Set(visibleTransactions.map((tx) => tx.id)));
    }
  };

  // Batch actions
  const handleBatchRecategorize = async () => {
    if (selectedTxIds.size === 0 || !batchCategory) return;
    setIsBatchProcessing(true);
    setBatchError(null);
    try {
      await Promise.all(
        Array.from(selectedTxIds).map((id) =>
          dashboardService.updateTransaction(id, { category: batchCategory }, token)
        )
      );
      await fetchData();
      setSelectedTxIds(new Set());
      setBatchActionType(null);
    } catch (e: any) {
      setBatchError(e?.message || 'Failed to update transactions.');
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleBatchMoveWallet = async () => {
    if (selectedTxIds.size === 0 || !batchWalletId) return;
    setIsBatchProcessing(true);
    setBatchError(null);
    try {
      await Promise.all(
        Array.from(selectedTxIds).map((id) =>
          dashboardService.updateTransaction(id, { walletId: batchWalletId }, token)
        )
      );
      await fetchData();
      setSelectedTxIds(new Set());
      setBatchActionType(null);
    } catch (e: any) {
      setBatchError(e?.message || 'Failed to change wallet for selected transactions.');
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleBatchDelete = async () => {
    if (selectedTxIds.size === 0) return;
    setIsBatchProcessing(true);
    setBatchError(null);
    try {
      for (const id of Array.from(selectedTxIds)) {
        await handleDeleteTx(id);
      }
      setSelectedTxIds(new Set());
      setBatchActionType(null);
    } catch (e: any) {
      setBatchError(e?.message || 'Error occurred during bulk deletion.');
    } finally {
      setIsBatchProcessing(false);
    }
  };

  // CSV Export
  const exportToCsv = (txList: Transaction[]) => {
    if (txList.length === 0) return;
    const headers = [
      'ID',
      'Date',
      'Type',
      'Category',
      'Amount (MAD)',
      'Source Wallet',
      'Destination Wallet',
      'Notes / Merchant',
      'Reimbursable Amount (MAD)',
      'Linked Contact / Splits',
      'Context',
    ];

    const rows = txList.map((tx) => {
      const srcWallet = (tx.walletId ? walletById.get(tx.walletId)?.name : undefined) || 'Unknown';
      const destWallet = tx.destinationWalletId
        ? walletById.get(tx.destinationWalletId)?.name || 'Unknown'
        : '';
      const ctxName = tx.contextId ? contextById.get(tx.contextId)?.name || '' : '';
      const splitsSummary =
        tx.splits && tx.splits.length > 0
          ? tx.splits.map((s) => `${s.linkedContactName || 'Anonymous'}: ${s.reimbursableAmount}`).join('; ')
          : tx.linkedContactName || '';

      return [
        tx.id,
        format(new Date(tx.createdAt), 'yyyy-MM-dd HH:mm'),
        tx.type,
        `"${(tx.category || '').replace(/"/g, '""')}"`,
        tx.amount,
        `"${srcWallet.replace(/"/g, '""')}"`,
        `"${destWallet.replace(/"/g, '""')}"`,
        `"${(tx.notes || '').replace(/"/g, '""')}"`,
        tx.reimbursableAmount || '0',
        `"${splitsSummary.replace(/"/g, '""')}"`,
        `"${ctxName.replace(/"/g, '""')}"`,
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `transactions-export-${format(new Date(), 'yyyy-MM-dd')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Group progressively-hydrated transactions by local date
  const dateGroups = useMemo(() => {
    const groups: { dateKey: string; label: string; date: Date; items: Transaction[]; netDay: number }[] = [];
    const groupMap = new Map<string, { label: string; date: Date; items: Transaction[]; netDay: number }>();

    for (const tx of progressiveTransactions) {
      const d = new Date(tx.createdAt);
      const key = format(d, 'yyyy-MM-dd');
      let g = groupMap.get(key);
      if (!g) {
        let label = format(d, 'EEEE, MMM d, yyyy');
        if (isToday(d)) {
          label = `Today • ${format(d, 'MMM d, yyyy')}`;
        } else if (isYesterday(d)) {
          label = `Yesterday • ${format(d, 'MMM d, yyyy')}`;
        }
        g = { label, date: d, items: [], netDay: 0 };
        groupMap.set(key, g);
      }
      g.items.push(tx);
      const amt = parseFloat(tx.amount) || 0;
      if (tx.type === 'Income' && !isReimbursementIncome(tx)) g.netDay += amt;
      else if (tx.type === 'Expense') {
        g.netDay -= netExpenseOf(tx);
      }
    }

    for (const [dateKey, g] of groupMap.entries()) {
      groups.push({ dateKey, ...g });
    }

    return groups;
  }, [progressiveTransactions]);

  return (
    <div className="space-y-6">
      {/* Transaction Form (Create, Edit, Duplicate) */}
      {(showForm || editingTransaction || duplicateTransaction) && (
        <TransactionForm
          transaction={editingTransaction}
          duplicateFrom={duplicateTransaction}
          initialType={formInitialType}
          wallets={wallets}
          contexts={contexts}
          payrolls={payrolls}
          transactions={transactions}
          onSuccess={fetchData}
          onCancel={closeEditor}
          onDelete={handleDeleteTx}
        />
      )}

      {/* Transaction Inspector Slide-over/Modal */}
      {inspectingTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-xl bg-white dark:bg-gray-900 rounded-3xl shadow-2xl border border-gray-200 dark:border-gray-800 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 px-6 py-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-gray-400">Transaction Details</span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${
                    inspectingTx.type === 'Income'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                      : inspectingTx.type === 'Transfer'
                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400'
                      : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                  }`}
                >
                  {inspectingTx.type}
                </span>
              </div>
              <button
                onClick={() => setInspectingTx(null)}
                className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-600 dark:hover:text-gray-200 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-5 space-y-6 flex-1">
              {/* Header Amount & Notes */}
              <div className="text-center pb-2">
                <div
                  className={`text-3xl font-extrabold tracking-tight ${
                    inspectingTx.type === 'Income'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : inspectingTx.type === 'Expense'
                      ? 'text-gray-900 dark:text-gray-100'
                      : 'text-blue-600 dark:text-blue-400'
                  }`}
                >
                  {inspectingTx.type === 'Expense' ? '-' : inspectingTx.type === 'Income' ? '+' : ''}
                  {Number.parseFloat(inspectingTx.amount).toFixed(2)} MAD
                </div>
                {inspectingTx.currency && inspectingTx.currency !== 'MAD' && (
                  <p className="mt-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    Native: {Number.parseFloat(inspectingTx.nativeAmount || inspectingTx.amount).toFixed(2)} {inspectingTx.currency}
                    {inspectingTx.exchangeRateUsed ? ` · Locked FX ${Number.parseFloat(inspectingTx.exchangeRateUsed).toFixed(4)}` : ''}
                  </p>
                )}
                <h3 className="mt-1.5 text-base font-semibold text-gray-900 dark:text-gray-100">
                  {inspectingTx.notes || inspectingTx.category || inspectingTx.type}
                </h3>
                <p className="mt-0.5 text-xs text-gray-400 flex items-center justify-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {format(new Date(inspectingTx.createdAt), 'EEEE, MMMM d, yyyy • h:mm a')}
                </p>
              </div>

              {/* Wallet Information Card */}
              <div className="rounded-2xl border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-4 space-y-3">
                <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Wallet &amp; Routing
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <span className="text-xs text-gray-400 block">Debited / Source Wallet</span>
                    <span className="font-medium text-gray-800 dark:text-gray-200 flex items-center gap-1.5 mt-0.5">
                      <Landmark className="w-4 h-4 text-gray-400" />
                      {wallets.find((w) => w.id === inspectingTx.walletId)?.name || 'Default Wallet'}
                    </span>
                  </div>
                  {inspectingTx.type === 'Transfer' && inspectingTx.destinationWalletId && (
                    <div>
                      <span className="text-xs text-gray-400 block">Credited / Target Wallet</span>
                      <span className="font-medium text-gray-800 dark:text-gray-200 flex items-center gap-1.5 mt-0.5">
                        <ArrowRight className="w-4 h-4 text-blue-500" />
                        {wallets.find((w) => w.id === inspectingTx.destinationWalletId)?.name || 'Destination Wallet'}
                      </span>
                    </div>
                  )}
                  {inspectingTx.category && (
                    <div>
                      <span className="text-xs text-gray-400 block">Category</span>
                      <span className="font-medium text-gray-800 dark:text-gray-200 mt-0.5 block">
                        {inspectingTx.category}
                      </span>
                    </div>
                  )}
                  {inspectingTx.contextId && contexts.find((c) => c.id === inspectingTx.contextId) && (
                    <div>
                      <span className="text-xs text-gray-400 block">Financial Context</span>
                      <span className="font-medium text-blue-600 dark:text-blue-400 flex items-center gap-1 mt-0.5">
                        <Tag className="w-3.5 h-3.5" />
                        {contexts.find((c) => c.id === inspectingTx.contextId)?.name}
                      </span>
                    </div>
                  )}
                  {inspectingTx.currency && inspectingTx.currency !== 'MAD' && (
                    <div className="col-span-2 pt-2 border-t border-gray-200/70 dark:border-gray-700/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-gray-500 dark:text-gray-400">
                        Multi-Currency FX Lock:{' '}
                        <strong className="text-gray-800 dark:text-gray-200">
                          {Number.parseFloat(inspectingTx.nativeAmount || inspectingTx.amount).toFixed(2)} {inspectingTx.currency}
                        </strong>
                        {inspectingTx.exchangeRateUsed ? ` × ${Number.parseFloat(inspectingTx.exchangeRateUsed).toFixed(4)} MAD` : ''}
                      </span>
                      {inspectingTx.fxSource && (
                        <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold">
                          Source: {inspectingTx.fxSource}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Connected Budget Health Card */}
              {(() => {
                const bh = getTransactionBudgetHealth(inspectingTx);
                if (!bh) return null;
                return (
                  <div className="rounded-2xl border border-emerald-100 dark:border-emerald-950/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider flex items-center gap-1.5">
                        <PieChart className="w-3.5 h-3.5" />
                        Connected Budget: {bh.category}
                      </span>
                      {setActiveTab && (
                        <button
                          type="button"
                          onClick={() => {
                            setInspectingTx(null);
                            setActiveTab('budgets');
                          }}
                          className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                        >
                          View Budgets <ChevronRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="text-gray-500 dark:text-gray-400">Monthly Budget</span>
                        <p className="font-bold text-gray-900 dark:text-gray-100">{bh.budgetLimit.toFixed(2)} MAD</p>
                      </div>
                      <div>
                        <span className="text-gray-500 dark:text-gray-400">Spent This Month</span>
                        <p className="font-bold text-gray-900 dark:text-gray-100">{bh.totalSpent.toFixed(2)} MAD</p>
                      </div>
                      <div>
                        <span className="text-gray-500 dark:text-gray-400">Status</span>
                        <p className={`font-bold ${bh.isOver ? 'text-rose-600' : bh.isWarning ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {bh.isOver ? 'Over budget' : `${Math.round(bh.usagePercent)}% used`}
                        </p>
                      </div>
                    </div>
                    {/* Progress Bar */}
                    <div className="w-full bg-emerald-200/50 dark:bg-emerald-900/40 rounded-full h-1.5 overflow-hidden">
                      <div
                        className={`h-full transition-all rounded-full ${
                          bh.isOver ? 'bg-rose-500' : bh.isWarning ? 'bg-amber-500' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, bh.usagePercent)}%` }}
                      />
                    </div>
                  </div>
                );
              })()}

              {/* Connected Subscription Detection Card */}
              {(() => {
                const matchedSub = getMatchedSubscription(inspectingTx);
                if (!matchedSub) return null;
                return (
                  <div className="rounded-2xl border border-indigo-100 dark:border-indigo-950/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-indigo-800 dark:text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                        <Repeat className="w-3.5 h-3.5" />
                        Recurring Subscription Match
                      </span>
                      {setActiveTab && (
                        <button
                          type="button"
                          onClick={() => {
                            setInspectingTx(null);
                            setActiveTab('subscriptions');
                          }}
                          className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                        >
                          View Subscriptions <ChevronRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-indigo-950 dark:text-indigo-200 text-sm">
                        {matchedSub.name} ({matchedSub.billingCycle})
                      </span>
                      <span className="font-bold text-indigo-600 dark:text-indigo-400">
                        {parseFloat(matchedSub.amount).toFixed(2)} MAD
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Matches your registered recurring bill in Subscriptions.
                    </p>
                  </div>
                );
              })()}

              {/* Connected Stock Order / Equity Trade Card */}
              {(() => {
                const matchedOrder = getMatchedStockOrder(inspectingTx);
                const isInvTransfer =
                  inspectingTx.type === 'Transfer' &&
                  inspectingTx.destinationWalletId &&
                  wallets.find((w) => w.id === inspectingTx.destinationWalletId)?.type === 'Investment';

                if (!matchedOrder && !isInvTransfer) return null;

                const matchedPosition = matchedOrder
                  ? investmentsData?.positions.find(
                      (p) => p.id === matchedOrder.positionId || p.ticker === matchedOrder.ticker
                    )
                  : undefined;

                return (
                  <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/30 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-indigo-800 dark:text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                        <Coins className="w-3.5 h-3.5" />
                        {matchedOrder
                          ? `Connected Stock Order: ${matchedOrder.action} ${matchedOrder.ticker || matchedPosition?.ticker || ''}`
                          : 'Brokerage Reserve Capital Funding'}
                      </span>
                      {setActiveTab && (
                        <button
                          type="button"
                          onClick={() => {
                            setInspectingTx(null);
                            setActiveTab('investments');
                          }}
                          className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                        >
                          Open Stock Portfolio <ChevronRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {matchedOrder ? (
                      <>
                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">Shares & Price</span>
                            <p className="font-bold text-gray-900 dark:text-gray-100">
                              {parseFloat(matchedOrder.shares).toFixed(2)} sh @ {parseFloat(matchedOrder.pricePerShare).toFixed(2)} {matchedOrder.currency || 'USD'}
                            </p>
                          </div>
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">MAD Settlement</span>
                            <p className="font-bold text-indigo-600 dark:text-indigo-400">
                              {parseFloat(matchedOrder.totalMadAmount).toFixed(2)} MAD
                            </p>
                          </div>
                          <div>
                            <span className="text-gray-500 dark:text-gray-400">Current Position</span>
                            <p className="font-bold text-gray-900 dark:text-gray-100">
                              {matchedPosition
                                ? `${matchedPosition.sharesNum.toFixed(2)} sh (${matchedPosition.unrealizedPnlPercent >= 0 ? '+' : ''}${matchedPosition.unrealizedPnlPercent.toFixed(1)}%)`
                                : matchedOrder.companyName || matchedOrder.ticker || 'Position'}
                            </p>
                          </div>
                        </div>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                          Protected under Financial Calculation Contract — treated as equity capital conversion, not living burn.
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-gray-600 dark:text-gray-300">
                        Moved liquid funds into your Brokerage Reserve (<code className="font-mono">Investment</code> wallet). Counts toward your <span className="font-semibold">📈 Investments</span> monthly target without inflating living expenses.
                      </p>
                    )}
                  </div>
                );
              })()}

              {/* Uncompleted / Partial Payment Breakdown Card */}
              {inspectingTx.isPartialPayment && (
                <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/25 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      Uncompleted / Partial Payment
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          inspectingTx.unpaidStatus === 'Settled' ||
                          parseFloat(inspectingTx.unpaidRemainingBalance || '0') <= 0.009
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-200/80 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200'
                        }`}
                      >
                        {inspectingTx.unpaidStatus === 'Settled' ||
                        parseFloat(inspectingTx.unpaidRemainingBalance || '0') <= 0.009
                          ? 'Completed / Settled'
                          : 'Partially Paid • Balance Owed'}
                      </span>
                      {setActiveTab && (
                        <button
                          type="button"
                          onClick={() => {
                            setInspectingTx(null);
                            setActiveTab('debts');
                          }}
                          className="text-xs font-semibold text-amber-700 dark:text-amber-300 hover:underline flex items-center gap-0.5"
                        >
                          Manage Debt <ChevronRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-xl bg-white/80 dark:bg-gray-900/70 p-2.5 border border-amber-100 dark:border-amber-900/40">
                      <span className="text-[10px] text-gray-500 dark:text-gray-400 block">Total Bill</span>
                      <span className="font-bold text-gray-900 dark:text-gray-100 font-mono">
                        {parseFloat(
                          inspectingTx.totalBillAmount ||
                            String(
                              (parseFloat(inspectingTx.amount || '0') || 0) +
                                (parseFloat(inspectingTx.unpaidAmount || '0') || 0),
                            ),
                        ).toFixed(2)}{' '}
                        MAD
                      </span>
                    </div>
                    <div className="rounded-xl bg-white/80 dark:bg-gray-900/70 p-2.5 border border-amber-100 dark:border-amber-900/40">
                      <span className="text-[10px] text-gray-500 dark:text-gray-400 block">Paid From Wallet</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400 font-mono">
                        {parseFloat(inspectingTx.amount || '0').toFixed(2)} MAD
                      </span>
                    </div>
                    <div className="rounded-xl bg-white/80 dark:bg-gray-900/70 p-2.5 border border-amber-100 dark:border-amber-900/40">
                      <span className="text-[10px] text-gray-500 dark:text-gray-400 block">Still Owed</span>
                      <span className="font-bold text-rose-600 dark:text-rose-400 font-mono">
                        {parseFloat(
                          inspectingTx.unpaidRemainingBalance ?? inspectingTx.unpaidAmount ?? '0',
                        ).toFixed(2)}{' '}
                        MAD
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-amber-200/50 dark:border-amber-900/40">
                    <span className="text-gray-600 dark:text-gray-300">
                      Creditor / Owed To:{' '}
                      <strong className="text-gray-900 dark:text-white">
                        {inspectingTx.unpaidContactName || 'Merchant / Counterparty'}
                      </strong>
                    </span>
                    <span className="text-[11px] text-amber-800 dark:text-amber-300 font-mono">
                      Initial unpaid part: {parseFloat(inspectingTx.unpaidAmount || '0').toFixed(2)} MAD
                    </span>
                  </div>
                </div>
              )}

              {/* Medical Insurance Claim Details Card */}
              {inspectingTx.medicalClaim && (() => {
                const claim = inspectingTx.medicalClaim;
                const openRecSplit = (inspectingTx.splits || []).find(
                  (s) =>
                    s.linkedDebtType === 'Receivable' &&
                    s.linkedContactId &&
                    Number.parseFloat(s.remainingBalance || '0') > 0.01
                );
                const isClaimPending =
                  claim.claimStatus === 'draft' || claim.claimStatus === 'submitted';
                const grossPaid = Number.parseFloat(inspectingTx.amount) || 0;
                const openRemaining = openRecSplit
                  ? Number.parseFloat(openRecSplit.remainingBalance || '0')
                  : 0;
                const openSplitReimb = openRecSplit
                  ? Number.parseFloat(openRecSplit.reimbursableAmount || '0')
                  : claim.expectedReimbursementMad;
                const alreadyReceived = Math.max(0, openSplitReimb - openRemaining);
                const maxAllowedNow = Math.max(openRemaining, Math.max(0, grossPaid - alreadyReceived));
                const parsedAmt =
                  medSettleOutcome === 'not_covered' ? 0 : Number.parseFloat(medSettleAmount);
                const validAmt = Number.isFinite(parsedAmt) && parsedAmt >= 0 ? parsedAmt : 0;
                const diffFromEstimate = openRemaining - validAmt;
                const projectedNetCost = Math.max(0, grossPaid - (alreadyReceived + validAmt));

                return (
                  <div className="rounded-xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-rose-800 dark:text-rose-300">
                          Medical Insurance Claim · {claim.insurerName}
                        </span>
                        {claim.coveragePendingVerification && isClaimPending && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            Verify coverage at settlement
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-semibold capitalize text-gray-700 dark:text-gray-300">
                        {claim.claimStatus.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums pt-1 border-t border-rose-200/60 dark:border-rose-900/40">
                      <div>
                        <span className="text-[11px] font-sans text-gray-500 block">Paid Gross</span>
                        <span className="font-semibold text-gray-900 dark:text-gray-100">
                          {grossPaid.toFixed(2)} MAD
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-sans text-gray-500 block">
                          {(claim.claimStatus === 'reimbursed' || claim.claimStatus === 'rejected') &&
                          claim.actualReimbursedMad != null
                            ? 'Actual Reimb.'
                            : 'Expected Reimb.'}
                        </span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {((claim.claimStatus === 'reimbursed' || claim.claimStatus === 'rejected') &&
                          claim.actualReimbursedMad != null
                            ? claim.actualReimbursedMad
                            : claim.expectedReimbursementMad
                          ).toFixed(2)}{' '}
                          MAD
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-sans text-gray-500 block">Your Net Cost</span>
                        <span className="font-semibold text-rose-700 dark:text-rose-300">
                          {netExpenseOf(inspectingTx).toFixed(2)} MAD
                        </span>
                      </div>
                    </div>
                    {((claim.nonReimbursableAmountMad ?? 0) > 0 ||
                      claim.claimStatus === 'uncovered' ||
                      claim.claimStatus === 'rejected' ||
                      claim.medicineTier === 'otc') && (
                      <div className="flex items-center justify-between text-[11px] pt-1 border-t border-rose-200/50 dark:border-rose-900/30">
                        <span className="text-rose-700 dark:text-rose-300 font-medium">
                          Non-reimbursed / uncovered portion (0%)
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-rose-700 dark:text-rose-300">
                          {(
                            (claim.nonReimbursableAmountMad ?? 0) > 0
                              ? claim.nonReimbursableAmountMad!
                              : grossPaid
                          ).toFixed(2)}{' '}
                          MAD
                        </span>
                      </div>
                    )}
                    {claim.calculationBasis && (
                      <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-relaxed">
                        {claim.calculationBasis}
                      </p>
                    )}
                    {claim.dossierDeadlineDate &&
                      claim.claimStatus !== 'reimbursed' &&
                      claim.claimStatus !== 'rejected' && (
                        <p className="text-[11px] text-gray-600 dark:text-gray-400">
                          Dossier submission deadline:{' '}
                          <strong className="font-mono tabular-nums text-gray-900 dark:text-gray-100">
                            {claim.dossierDeadlineDate}
                          </strong>
                        </p>
                      )}

                    {/* Inline Coverage Verification & Settlement inside Transaction Details */}
                    {isClaimPending && openRecSplit && openRecSplit.linkedContactId && (
                      <div className="pt-2 border-t border-rose-200/60 dark:border-rose-900/40">
                        {!medSettleOpen ? (
                          <button
                            type="button"
                            data-testid="tx-inspector-settle-medical-btn"
                            onClick={() => {
                              setMedSettleOpen(true);
                              setMedSettleOutcome('covered');
                              setMedSettleAmount(openRemaining.toFixed(2));
                              setMedSettleCloseClaim(true);
                              setMedSettleError(null);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Settle / Check Coverage
                          </button>
                        ) : (
                          <div className="space-y-2.5 rounded-lg bg-white/90 dark:bg-gray-900/80 border border-rose-200/70 dark:border-rose-800/60 p-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-gray-900 dark:text-gray-100">
                                Verify Coverage &amp; Settle Claim
                              </span>
                              <button
                                type="button"
                                disabled={medSettleBusy}
                                onClick={() => setMedSettleOpen(false)}
                                className="text-xs text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              <button
                                type="button"
                                disabled={medSettleBusy}
                                onClick={() => {
                                  setMedSettleOutcome('covered');
                                  setMedSettleAmount(openRemaining.toFixed(2));
                                  setMedSettleCloseClaim(true);
                                }}
                                className={`px-2 py-1.5 rounded text-[11px] font-semibold cursor-pointer ${
                                  medSettleOutcome === 'covered'
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
                                }`}
                              >
                                Covered ({openRemaining.toFixed(0)})
                              </button>
                              <button
                                type="button"
                                disabled={medSettleBusy}
                                onClick={() => {
                                  setMedSettleOutcome('partial');
                                  if (!medSettleAmount || Number.parseFloat(medSettleAmount) <= 0) {
                                    setMedSettleAmount((openRemaining / 2).toFixed(2));
                                  }
                                  setMedSettleCloseClaim(true);
                                }}
                                className={`px-2 py-1.5 rounded text-[11px] font-semibold cursor-pointer ${
                                  medSettleOutcome === 'partial'
                                    ? 'bg-amber-600 text-white'
                                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
                                }`}
                              >
                                Partial
                              </button>
                              <button
                                type="button"
                                disabled={medSettleBusy}
                                onClick={() => {
                                  setMedSettleOutcome('not_covered');
                                  setMedSettleAmount('0');
                                  setMedSettleCloseClaim(true);
                                }}
                                className={`px-2 py-1.5 rounded text-[11px] font-semibold cursor-pointer ${
                                  medSettleOutcome === 'not_covered'
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
                                }`}
                              >
                                Not Covered (0)
                              </button>
                            </div>

                            {medSettleOutcome !== 'not_covered' ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <Input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  max={maxAllowedNow.toFixed(2)}
                                  aria-label="Actual reimbursement received"
                                  value={medSettleAmount}
                                  onChange={(e) => {
                                    setMedSettleAmount(e.target.value);
                                    const n = Number.parseFloat(e.target.value);
                                    if (Number.isFinite(n)) {
                                      if (n <= 0) setMedSettleOutcome('not_covered');
                                      else if (Math.abs(n - openRemaining) <= 0.01) setMedSettleOutcome('covered');
                                      else setMedSettleOutcome('partial');
                                    }
                                  }}
                                  className="w-28 h-8 text-xs font-mono tabular-nums"
                                />
                                <Select
                                  aria-label="Destination wallet"
                                  value={medSettleWalletId}
                                  onChange={(e) => setMedSettleWalletId(e.target.value)}
                                  className="h-8 text-xs flex-1 min-w-[130px]"
                                >
                                  {wallets.map((w) => (
                                    <option key={w.id} value={w.id}>
                                      {w.name}
                                    </option>
                                  ))}
                                </Select>
                              </div>
                            ) : (
                              <p className="text-[11px] text-rose-700 dark:text-rose-300">
                                <strong className="font-mono">0 MAD</strong> added to wallet · clears{' '}
                                <strong className="font-mono">{openRemaining.toFixed(0)} MAD</strong> receivable · full{' '}
                                <strong className="font-mono">{projectedNetCost.toFixed(0)} MAD</strong> counted in Health budget.
                              </p>
                            )}

                            {medSettleOutcome !== 'not_covered' && diffFromEstimate > 0.01 && (
                              <label className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={medSettleCloseClaim}
                                  onChange={(e) => setMedSettleCloseClaim(e.target.checked)}
                                  className="mt-0.5 rounded border-amber-400 text-rose-600 focus:ring-rose-500"
                                />
                                <span>
                                  Close claim &amp; count remaining{' '}
                                  <strong className="font-mono">{diffFromEstimate.toFixed(2)} MAD</strong> as non-covered out-of-pocket
                                </span>
                              </label>
                            )}

                            {medSettleError && (
                              <p className="text-[11px] text-rose-600 dark:text-rose-400">{medSettleError}</p>
                            )}

                            <div className="flex items-center justify-between gap-2 pt-1">
                              <span className="text-[11px] font-mono text-gray-500">
                                Net Health cost: {projectedNetCost.toFixed(0)} MAD
                              </span>
                              <button
                                type="button"
                                disabled={medSettleBusy || (medSettleOutcome !== 'not_covered' && validAmt <= 0)}
                                onClick={() => handleConfirmInspectorMedicalSettle(openRecSplit.linkedContactId!)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer ${
                                  medSettleOutcome === 'not_covered'
                                    ? 'bg-rose-600 hover:bg-rose-700'
                                    : 'bg-emerald-600 hover:bg-emerald-700'
                                }`}
                              >
                                {medSettleBusy
                                  ? 'Settling…'
                                  : medSettleOutcome === 'not_covered'
                                  ? 'Confirm Not Covered'
                                  : 'Confirm Settlement'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Split & Debt Breakdown Card */}
              {((inspectingTx.splits && inspectingTx.splits.length > 0) ||
                parseFloat(inspectingTx.reimbursableAmount || '0') > 0 ||
                inspectingTx.linkedContactName) && (
                <div className="rounded-2xl border border-blue-100 dark:border-blue-950/60 bg-blue-50/40 dark:bg-blue-950/20 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-blue-800 dark:text-blue-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      Split & Reimbursable Breakdown
                    </span>
                    {setActiveTab && (
                      <button
                        type="button"
                        onClick={() => {
                          setInspectingTx(null);
                          setActiveTab('debts');
                        }}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
                      >
                        View Debts <ChevronRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  {inspectingTx.splits && inspectingTx.splits.length > 0 ? (
                    <div className="space-y-1.5 divide-y divide-blue-100/50 dark:divide-blue-900/30">
                      {inspectingTx.splits.map((s, idx) => (
                        <div key={s.id || idx} className="flex items-center justify-between pt-1.5 text-xs">
                          <span className="font-medium text-gray-800 dark:text-gray-200">
                            {s.linkedContactName || 'Unknown Contact'}
                          </span>
                          <span className="font-semibold text-blue-600 dark:text-blue-400">
                            +{parseFloat(s.reimbursableAmount || '0').toFixed(2)} MAD owed
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-gray-800 dark:text-gray-200">
                        {inspectingTx.linkedContactName || 'Pending Contact'}
                      </span>
                      <span className="font-semibold text-blue-600 dark:text-blue-400">
                        +{parseFloat(inspectingTx.reimbursableAmount || '0').toFixed(2)} MAD owed
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Modal Actions Footer */}
            <div className="border-t border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const tx = inspectingTx;
                    setInspectingTx(null);
                    openDuplicate(tx);
                  }}
                  className="gap-1.5"
                >
                  <Copy className="h-3.5 w-3.5" /> Duplicate
                </Button>
                {inspectingTx.type === 'Expense' && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const tx = inspectingTx;
                      setInspectingTx(null);
                      openDeclareAssetModal(tx);
                    }}
                    className="gap-1.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                  >
                    <Landmark className="h-3.5 w-3.5" /> Declare as Asset
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const tx = inspectingTx;
                    setInspectingTx(null);
                    setTransactionToDelete(tx);
                  }}
                  className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 gap-1.5"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const tx = inspectingTx;
                    setInspectingTx(null);
                    openEdit(tx);
                  }}
                  className="gap-1.5"
                >
                  <Edit2 className="h-3.5 w-3.5" /> Edit
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Declare Purchase as External Wealth Asset Modal */}
      {declaringAssetTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <Landmark className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">
                    Declare Purchase as Net Worth Asset
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Promote this expense into your External Wealth registry so your total Net Worth reflects the asset you bought.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeclaringAssetTx(null)}
                className="p-1 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDeclareAsset} className="space-y-3.5">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Asset Name / Item Purchased *
                </label>
                <Input
                  required
                  value={assetModalName}
                  onChange={(e) => setAssetModalName(e.target.value)}
                  placeholder="e.g. MacBook Pro, Gold Coin, Vehicle, Home Appliance"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Asset Class
                  </label>
                  <Select
                    value={assetModalCategory}
                    onChange={(e) => setAssetModalCategory(e.target.value)}
                  >
                    <option value="Electronics & Equipment">Electronics &amp; Equipment</option>
                    <option value="Vehicle">Vehicle / Transport Asset</option>
                    <option value="Property">Real Estate / Property</option>
                    <option value="Jewelry & Gold">Jewelry, Gold &amp; Bullion</option>
                    <option value="Collectibles">Watch / Art / Collectibles</option>
                    <option value="Private Equity / Business">Business / Equipment</option>
                    <option value="Other Asset">Other Physical Asset</option>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Valuation (MAD) *
                  </label>
                  <Input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={assetModalValuation}
                    onChange={(e) => setAssetModalValuation(e.target.value)}
                    className="font-mono font-semibold"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={assetModalLiquid}
                  onChange={(e) => setAssetModalLiquid(e.target.checked)}
                  className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-600"
                />
                <span>Liquid / easily sellable asset (e.g. gold bullion)</span>
              </label>

              {declareAssetError && (
                <p className="text-xs text-red-600 dark:text-red-400">{declareAssetError}</p>
              )}

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-gray-100 dark:border-gray-800">
                {setActiveTab ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDeclaringAssetTx(null);
                      setActiveTab('accounts');
                    }}
                    className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    View External Wealth <ExternalLink className="h-3 w-3" />
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isDeclaringAsset}
                    onClick={() => setDeclaringAssetTx(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isDeclaringAsset}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    {isDeclaringAsset ? 'Declaring...' : 'Declare Asset in Net Worth'}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {transactionToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-400">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Delete Transaction?</h3>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  This transaction will be permanently removed. Your wallet balance and cash flow metrics will be updated
                  immediately.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/40 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-gray-500 dark:text-gray-400">Date</span>
                <span className="font-medium text-gray-800 dark:text-gray-200">
                  {format(new Date(transactionToDelete.createdAt), 'MMM d, yyyy')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500 dark:text-gray-400">Amount</span>
                <span className="font-semibold text-gray-900 dark:text-gray-100 text-sm">
                  {transactionToDelete.type === 'Expense' ? '-' : transactionToDelete.type === 'Income' ? '+' : ''}
                  {Number.parseFloat(transactionToDelete.amount).toFixed(2)} MAD
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500 dark:text-gray-400">Category / Type</span>
                <span className="font-medium text-gray-800 dark:text-gray-200">
                  {transactionToDelete.category || transactionToDelete.type}
                </span>
              </div>
              {transactionToDelete.notes && (
                <div className="flex items-center justify-between">
                  <span className="text-gray-500 dark:text-gray-400">Notes</span>
                  <span className="font-medium text-gray-800 dark:text-gray-200 truncate max-w-[200px]">
                    {transactionToDelete.notes}
                  </span>
                </div>
              )}
            </div>

            {deleteError && <p className="text-xs text-red-600 dark:text-red-400">{deleteError}</p>}

            <div className="flex justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={isDeleting}
                onClick={() => {
                  setTransactionToDelete(null);
                  setDeleteError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={isDeleting}
                onClick={confirmDelete}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                {isDeleting ? 'Deleting...' : 'Delete Transaction'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Modal */}
      {batchActionType === 'delete' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-950/50 dark:text-red-400">
                <Trash2 className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                  Delete {selectedTxIds.size} Selected Transactions?
                </h3>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Are you sure you want to delete all {selectedTxIds.size} transactions? This cannot be undone.
                </p>
              </div>
            </div>

            {batchError && <p className="text-xs text-red-600 dark:text-red-400">{batchError}</p>}

            <div className="flex justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={isBatchProcessing}
                onClick={() => {
                  setBatchActionType(null);
                  setBatchError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={isBatchProcessing}
                onClick={handleBatchDelete}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                {isBatchProcessing ? 'Deleting All...' : `Delete ${selectedTxIds.size} Transactions`}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Change Category Modal */}
      {batchActionType === 'category' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
                <Tag className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                  Batch Recategorize ({selectedTxIds.size} items)
                </h3>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Select a new category to apply to all selected transactions.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Choose New Category</label>
              <Select value={batchCategory} onChange={(e) => setBatchCategory(e.target.value)}>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>

            {batchError && <p className="text-xs text-red-600 dark:text-red-400">{batchError}</p>}

            <div className="flex justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={isBatchProcessing}
                onClick={() => {
                  setBatchActionType(null);
                  setBatchError(null);
                }}
              >
                Cancel
              </Button>
              <Button type="button" disabled={isBatchProcessing} onClick={handleBatchRecategorize}>
                {isBatchProcessing ? 'Updating...' : 'Apply Category'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Change Wallet Modal */}
      {batchActionType === 'wallet' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 p-6 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
                <Landmark className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                  Reassign Wallet ({selectedTxIds.size} items)
                </h3>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Select which wallet should fund or receive all selected transactions.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">Choose Target Wallet</label>
              <Select value={batchWalletId} onChange={(e) => setBatchWalletId(e.target.value)}>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.type || 'Bank'})
                  </option>
                ))}
              </Select>
            </div>

            {batchError && <p className="text-xs text-red-600 dark:text-red-400">{batchError}</p>}

            <div className="flex justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={isBatchProcessing}
                onClick={() => {
                  setBatchActionType(null);
                  setBatchError(null);
                }}
              >
                Cancel
              </Button>
              <Button type="button" disabled={isBatchProcessing} onClick={handleBatchMoveWallet}>
                {isBatchProcessing ? 'Reassigning...' : 'Reassign Wallet'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Main Transactions Card */}
      <Card>
        <CardHeader className="flex flex-col gap-4 border-b border-gray-100 dark:border-gray-800 pb-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <CardTitle className="text-xl">Transactions Ledger</CardTitle>
              <p className="mt-1 text-sm font-normal text-gray-500 dark:text-gray-400">
                Search, filter, batch-edit, export, and inspect interconnected financial records.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => exportToCsv(visibleTransactions)}
                className="gap-1.5"
                title="Export filtered transactions to CSV"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </Button>

              {/* Fast entry button group */}
              <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-0.5">
                <button
                  type="button"
                  onClick={() => openNewForm('Expense')}
                  className="inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-md hover:bg-white dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 transition-colors"
                  title="New Expense"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 mr-1 text-rose-500" /> Expense
                </button>
                <button
                  type="button"
                  onClick={() => openNewForm('Income')}
                  className="inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-md hover:bg-white dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 transition-colors"
                  title="New Income"
                >
                  <ArrowDownRight className="w-3.5 h-3.5 mr-1 text-emerald-500" /> Income
                </button>
                <button
                  type="button"
                  onClick={() => openNewForm('Transfer')}
                  className="inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-md hover:bg-white dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 transition-colors"
                  title="New Transfer"
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1 text-blue-500" /> Transfer
                </button>
              </div>

              <Button type="button" size="sm" onClick={() => openNewForm()} className="gap-1.5">
                <Plus className="h-4 w-4" /> Add Transaction
              </Button>
            </div>
          </div>

          {/* Search, Filter Toggle, and View Mode Switcher */}
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="flex flex-1 items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  value={filters.query || ''}
                  onChange={(event) => update({ query: event.target.value })}
                  className="pl-9 pr-8"
                  placeholder="Search merchant, notes, category, contact, or context…"
                />
                {filters.query && (
                  <button
                    onClick={() => update({ query: '' })}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <Button
                type="button"
                variant={showFilters || activeFilterCount > 0 ? 'default' : 'outline'}
                onClick={() => setShowFilters((curr) => !curr)}
                className="shrink-0 gap-1.5"
              >
                <Filter className="h-4 w-4" />
                Filter{activeFilterCount ? ` (${activeFilterCount})` : ''}
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  window.dispatchEvent(new CustomEvent('truespend:openTemplatesManager'))
                }
                className="shrink-0 gap-1.5 hidden sm:inline-flex"
                title="Manage reusable Smart Transaction Templates"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                Templates
              </Button>
            </div>

            {/* View Mode Switcher */}
            <div className="flex items-center self-end sm:self-auto gap-1 rounded-xl border border-gray-200 dark:border-gray-800 p-1 bg-gray-50 dark:bg-gray-800/40">
              {([
                { id: 'grouped', title: 'Grouped by Date Timeline', Icon: Layers },
                { id: 'compact', title: 'Compact List Rows', Icon: List },
                { id: 'table', title: 'Spreadsheet / Table View', Icon: TableIcon },
              ] as const).map(({ id, title, Icon }) => {
                const active = viewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setViewMode(id)}
                    className={`relative p-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'text-gray-900 dark:text-gray-100'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-700'
                    }`}
                    title={title}
                  >
                    {active && (
                      <motion.span
                        layoutId="txViewModePill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-white dark:bg-gray-700 shadow-sm"
                      />
                    )}
                    <Icon className="relative z-10 h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Preset Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
            <button
              onClick={() => setQuickPreset('all')}
              className={`rounded-full px-3 py-1 font-medium transition-all whitespace-nowrap ${
                quickPreset === 'all'
                  ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200'
              }`}
            >
              All ({transactions.length})
            </button>
            <button
              onClick={() => setQuickPreset(quickPreset === 'expense' ? 'all' : 'expense')}
              className={`rounded-full px-3 py-1 font-medium transition-all whitespace-nowrap ${
                quickPreset === 'expense'
                  ? 'bg-rose-600 text-white'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 hover:bg-rose-100'
              }`}
            >
              💸 Expenses Only
            </button>
            <button
              onClick={() => setQuickPreset(quickPreset === 'income' ? 'all' : 'income')}
              className={`rounded-full px-3 py-1 font-medium transition-all whitespace-nowrap ${
                quickPreset === 'income'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100'
              }`}
            >
              💰 Income Only
            </button>
            <button
              onClick={() => setQuickPreset(quickPreset === 'transfer' ? 'all' : 'transfer')}
              className={`rounded-full px-3 py-1 font-medium transition-all whitespace-nowrap ${
                quickPreset === 'transfer'
                  ? 'bg-blue-600 text-white'
                  : 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 hover:bg-blue-100'
              }`}
            >
              🔄 Transfers
            </button>
            <button
              onClick={() => setQuickPreset(quickPreset === 'stocks' ? 'all' : 'stocks')}
              className={`rounded-full px-3 py-1 font-medium transition-all whitespace-nowrap ${
                quickPreset === 'stocks'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 hover:bg-indigo-100'
              }`}
            >
              📈 Stock Orders &amp; Reserve
            </button>
            <button
              onClick={() => setQuickPreset(quickPreset === 'split' ? 'all' : 'split')}
              className={`rounded-full px-3 py-1 font-medium transition-all whitespace-nowrap ${
                quickPreset === 'split'
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200'
              }`}
            >
              👥 Splits & Owed
            </button>
            <button
              onClick={() => setQuickPreset(quickPreset === 'partial' ? 'all' : 'partial')}
              className={`rounded-full px-3 py-1 font-medium transition-all whitespace-nowrap ${
                quickPreset === 'partial'
                  ? 'bg-amber-600 text-white'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100'
              }`}
            >
              ⏳ Uncompleted / Partial
            </button>
            <button
              onClick={() => setQuickPreset(quickPreset === 'over_budget' ? 'all' : 'over_budget')}
              className={`rounded-full px-3 py-1 font-medium transition-all whitespace-nowrap ${
                quickPreset === 'over_budget'
                  ? 'bg-amber-600 text-white'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 hover:bg-amber-100'
              }`}
            >
              ⚠️ Over-Budget Spend
            </button>
            <button
              onClick={() => setQuickPreset(quickPreset === 'high_value' ? 'all' : 'high_value')}
              className={`rounded-full px-3 py-1 font-medium transition-all whitespace-nowrap ${
                quickPreset === 'high_value'
                  ? 'bg-purple-600 text-white'
                  : 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-400 hover:bg-purple-100'
              }`}
            >
              ⚡ High Value (&gt;500 MAD)
            </button>
          </div>

          {/* Phase 3.6: User-Scoped Saved Filters + Gross vs Net Totals Clarity Strip */}
          {(() => {
            const isFilteredView =
              activeFilterCount > 0 || quickPreset !== 'all' || Boolean(filters.query?.trim());
            let grossExpense = 0;
            let netExpenseTotal = 0;
            let grossIncome = 0;
            for (const tx of visibleTransactions) {
              const amt = Number.parseFloat(String(tx.amount ?? '0')) || 0;
              if (tx.type === 'Expense') {
                grossExpense += amt;
                netExpenseTotal += netExpenseOf(tx);
              } else if (tx.type === 'Income') {
                grossIncome += amt;
              }
            }
            const reimbursedOffset = Math.max(0, grossExpense - netExpenseTotal);

            return (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200/80 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 px-3 py-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      {isFilteredView ? 'Filtered Subset Totals' : 'All Loaded Ledger Totals'}
                    </span>
                    <span className="font-mono tabular-nums text-gray-700 dark:text-gray-200">
                      Gross Outflow: <strong>{grossExpense.toFixed(0)} MAD</strong>
                    </span>
                    <span className="font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                      Net True Spend: <strong>{netExpenseTotal.toFixed(0)} MAD</strong>
                      {reimbursedOffset > 0 && (
                        <span className="text-gray-500 dark:text-gray-400">
                          {' '}
                          (−{reimbursedOffset.toFixed(0)} reimbursable)
                        </span>
                      )}
                    </span>
                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      Inflows: <strong>+{grossIncome.toFixed(0)} MAD</strong>
                    </span>
                  </div>
                  <span className="text-[10px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
                    {visibleTransactions.length} / {transactions.length} rows ·{' '}
                    {viewMode === 'compact'
                      ? 'Compact'
                      : viewMode === 'table'
                      ? 'Table'
                      : 'Comfortable'}
                  </span>
                </div>

                {/* Saved Filters Bar */}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mr-1">
                    Saved Filters:
                  </span>
                  {savedFilters.map((sf) => (
                    <span
                      key={sf.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 text-[11px] font-medium"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setFilters(sf.filters);
                          setQuickPreset(sf.quickPreset);
                        }}
                        className="hover:underline cursor-pointer"
                      >
                        {sf.name}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete saved filter ${sf.name}`}
                        onClick={() =>
                          persistSavedFilters(savedFilters.filter((item) => item.id !== sf.id))
                        }
                        className="text-indigo-400 hover:text-rose-500 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}

                  {isSavingFilter ? (
                    <span className="inline-flex items-center gap-1">
                      <input
                        type="text"
                        value={newFilterName}
                        onChange={(e) => setNewFilterName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveCurrentFilter();
                          } else if (e.key === 'Escape') {
                            setIsSavingFilter(false);
                          }
                        }}
                        placeholder="Filter preset name..."
                        className="h-6 px-2 text-[11px] rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={handleSaveCurrentFilter}
                        className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[11px] font-semibold hover:bg-indigo-700 cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsSavingFilter(false)}
                        className="text-[11px] text-gray-500 hover:text-gray-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsSavingFilter(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-dashed border-gray-300 dark:border-gray-700 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:text-gray-300 hover:border-indigo-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      Save Current Filter
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Advanced Filters Expandable Drawer */}
          <AnimatePresence initial={false}>
          {showFilters && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-5 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-1.5">
                  <SlidersHorizontal className="w-4 h-4 text-gray-500" /> Advanced Filters
                </h3>
                <Button type="button" variant="ghost" size="sm" onClick={clearFilters} className="text-xs">
                  <X className="mr-1 h-3 w-3" /> Clear filters
                </Button>
              </div>

              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <label className="space-y-1 text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Date Preset
                  <Select
                    value={filters.datePreset}
                    onChange={(event) => update({ datePreset: event.target.value as TransactionFilters['datePreset'] })}
                  >
                    <option value="all">All time</option>
                    <option value="today">Today</option>
                    <option value="week">This week</option>
                    <option value="month">This month</option>
                    <option value="last-month">Last month</option>
                    <option value="custom">Custom range</option>
                  </Select>
                </label>

                <label className="space-y-1 text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Reimbursable
                  <Select
                    value={filters.reimbursable}
                    onChange={(event) => update({ reimbursable: event.target.value as TransactionFilters['reimbursable'] })}
                  >
                    <option value="all">All transactions</option>
                    <option value="reimbursable">Reimbursable / Split</option>
                    <option value="non-reimbursable">Non-reimbursable</option>
                  </Select>
                </label>

                <label className="space-y-1 text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Debt Relationship
                  <Select
                    value={filters.debtRelationship}
                    onChange={(event) =>
                      update({ debtRelationship: event.target.value as TransactionFilters['debtRelationship'] })
                    }
                  >
                    <option value="all">All</option>
                    <option value="debt-linked">Debt-linked</option>
                    <option value="not-debt-related">Not debt-related</option>
                  </Select>
                </label>

                <label className="space-y-1 text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Sort Order
                  <Select
                    value={filters.sort}
                    onChange={(event) => update({ sort: event.target.value as TransactionFilters['sort'] })}
                  >
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="highest">Highest amount</option>
                    <option value="lowest">Lowest amount</option>
                  </Select>
                </label>
              </div>

              {filters.datePreset === 'custom' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1 text-xs font-medium text-gray-700 dark:text-gray-300">
                    From
                    <Input
                      type="date"
                      value={filters.startDate || ''}
                      onChange={(event) => update({ startDate: event.target.value || undefined })}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-gray-700 dark:text-gray-300">
                    To
                    <Input
                      type="date"
                      value={filters.endDate || ''}
                      onChange={(event) => update({ endDate: event.target.value || undefined })}
                    />
                  </label>
                </div>
              )}

              <div className="grid gap-4 lg:grid-cols-3">
                <div>
                  <p className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-300">Type</p>
                  <div className="flex flex-wrap gap-3">
                    {(['Expense', 'Income', 'Transfer'] as Transaction['type'][]).map((type) => (
                      <label key={type} className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                        <input
                          type="checkbox"
                          checked={filters.types?.includes(type)}
                          onChange={() => update({ types: toggle(filters.types, type) })}
                        />
                        {type}
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-300">Wallet</p>
                  <div className="flex flex-wrap gap-3">
                    {(wallets || []).map((wallet) => (
                      <label key={wallet.id} className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                        <input
                          type="checkbox"
                          checked={filters.wallets?.includes(wallet.id)}
                          onChange={() => update({ wallets: toggle(filters.wallets, wallet.id) })}
                        />
                        {wallet.name}
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-xs font-medium text-gray-700 dark:text-gray-300">
                    Min amount
                    <Input
                      min="0"
                      type="number"
                      value={filters.minAmount ?? ''}
                      onChange={(event) =>
                        update({ minAmount: event.target.value === '' ? undefined : Number(event.target.value) })
                      }
                      placeholder="0"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-gray-700 dark:text-gray-300">
                    Max amount
                    <Input
                      min="0"
                      type="number"
                      value={filters.maxAmount ?? ''}
                      onChange={(event) =>
                        update({ maxAmount: event.target.value === '' ? undefined : Number(event.target.value) })
                      }
                      placeholder="Any"
                    />
                  </label>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Filter by Category <span className="font-normal text-gray-400">({filters.categories?.length || 0} selected)</span>
                </p>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                  {categories.map((category) => (
                    <button
                      key={category}
                      type="button"
                      onClick={() => update({ categories: toggle(filters.categories, category) })}
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                        filters.categories?.includes(category)
                          ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
                          : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 hover:border-gray-400'
                      }`}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
          </AnimatePresence>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          {/* List Metadata, Selection Toolbar & Page Size Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 font-medium cursor-pointer whitespace-nowrap shrink-0">
                <input
                  type="checkbox"
                  checked={selectedTxIds.size === visibleTransactions.length && visibleTransactions.length > 0}
                  onChange={toggleSelectAll}
                  className="rounded border-gray-300 text-gray-900 focus:ring-gray-950"
                />
                <span className="font-mono tabular-nums">Select All ({visibleTransactions.length})</span>
              </label>

              {selectedTxIds.size > 0 && (
                <span className="font-semibold text-indigo-600 dark:text-indigo-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                  {selectedTxIds.size} selected
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-gray-400 whitespace-nowrap shrink-0">Rows:</span>
                <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 p-0.5">
                  {([25, 50, 100, 'all'] as const).map((size) => {
                    const active = pageSize === size;
                    return (
                      <button
                        key={String(size)}
                        type="button"
                        onClick={() => setPageSize(size)}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-xs'
                            : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                        }`}
                      >
                        {size === 'all' ? 'All' : size}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {(isHydratingHistory || transactionsWindow?.isPartial) && (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/80 dark:bg-indigo-950/40 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                    <RefreshCw className={`h-3 w-3 ${isHydratingHistory ? 'animate-spin' : ''}`} />
                    {isHydratingHistory
                      ? 'Syncing full archive...'
                      : `Showing recent ${transactionsWindow?.loadedCount ?? transactions.length} of ${transactionsWindow?.totalCount ?? transactions.length}`}
                  </span>
                )}
                {!isListRenderComplete && (
                  <span className="text-[11px] font-mono tabular-nums text-gray-400">
                    Rendering {progressiveTransactions.length}/{paginatedTransactions.length}...
                  </span>
                )}
                <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
                  Showing {paginatedTransactions.length === 0 ? 0 : 1}–{paginatedTransactions.length} of{' '}
                  {visibleTransactions.length}
                  {visibleTransactions.length !== transactions.length ? ` (filtered from ${transactions.length})` : ''}{' '}
                  record{visibleTransactions.length === 1 ? '' : 's'}
                </span>
              </div>
            </div>
          </div>

          {/* Floating/Sticky Batch Action Bar */}
          <AnimatePresence>
          {selectedTxIds.size > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="sticky top-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900 px-4 py-3 shadow-xl"
            >
              <div className="flex items-center gap-2">
                <CheckSquare className="h-4 w-4 text-emerald-400 dark:text-emerald-600" />
                <span className="text-xs font-bold">
                  {selectedTxIds.size} transaction{selectedTxIds.size === 1 ? '' : 's'} selected
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setBatchActionType('category')}
                  className="h-7 text-xs bg-gray-800 border-gray-700 text-white dark:bg-gray-200 dark:border-gray-300 dark:text-gray-900"
                >
                  Change Category
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setBatchActionType('wallet')}
                  className="h-7 text-xs bg-gray-800 border-gray-700 text-white dark:bg-gray-200 dark:border-gray-300 dark:text-gray-900"
                >
                  Move Wallet
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const selectedList = visibleTransactions.filter((tx) => selectedTxIds.has(tx.id));
                    exportToCsv(selectedList);
                  }}
                  className="h-7 text-xs bg-gray-800 border-gray-700 text-white dark:bg-gray-200 dark:border-gray-300 dark:text-gray-900 gap-1"
                >
                  <Download className="w-3 h-3" /> Export Selected
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setBatchActionType('delete')}
                  className="h-7 text-xs bg-rose-600 hover:bg-rose-700 text-white border-0"
                >
                  <Trash2 className="w-3 h-3 mr-1" /> Delete
                </Button>
                <button
                  onClick={() => setSelectedTxIds(new Set())}
                  className="p-1 text-gray-400 hover:text-white dark:hover:text-gray-900 transition-colors"
                  title="Deselect all"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </motion.div>
          )}
          </AnimatePresence>

          {/* VIEW MODE 1: Grouped by Date (Default modern fintech layout) */}
          {viewMode === 'grouped' && (
            <div className="space-y-6">
              {dateGroups.map((group) => (
                <div key={group.dateKey} className="space-y-2">
                  {/* Date Header with Daily Subtotal */}
                  <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-100 dark:border-gray-800 bg-white/95 dark:bg-gray-900/95 py-2 backdrop-blur-sm">
                    <span className="text-xs font-bold text-gray-900 dark:text-gray-100">{group.label}</span>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-gray-400">{group.items.length} items</span>
                      <span
                        className={`font-semibold ${
                          group.netDay >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-700 dark:text-gray-300'
                        }`}
                      >
                        {group.netDay >= 0 ? '+' : ''}
                        {group.netDay.toFixed(2)} MAD
                      </span>
                    </div>
                  </div>

                  {/* Grouped items */}
                  <div className="divide-y divide-gray-100 dark:divide-gray-800/80">
                    {group.items.map((transaction) => {
                      const budgetHealth = getTransactionBudgetHealth(transaction);
                      const matchedSub = getMatchedSubscription(transaction);
                      const isSelected = selectedTxIds.has(transaction.id);

                      return (
                        <div
                          key={transaction.id}
                          className={`group flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 px-2 rounded-xl transition-colors ${
                            isSelected
                              ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                              : 'hover:bg-gray-50/80 dark:hover:bg-gray-800/40'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {/* Checkbox */}
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectTx(transaction.id)}
                              className="rounded border-gray-300 text-gray-900 focus:ring-gray-950 shrink-0"
                            />

                            {/* Type Icon */}
                            <div
                              onClick={() => setInspectingTx(transaction)}
                              className={`cursor-pointer flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                                transaction.type === 'Income'
                                  ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400'
                                  : transaction.type === 'Transfer'
                                  ? 'bg-blue-100 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                                  : 'bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
                              }`}
                            >
                              {transaction.type === 'Income' ? (
                                <ArrowDownRight className="h-5 w-5" />
                              ) : transaction.type === 'Transfer' ? (
                                <RefreshCw className="h-4 w-4" />
                              ) : (
                                <ArrowUpRight className="h-5 w-5" />
                              )}
                            </div>

                            {/* Main Details */}
                            <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setInspectingTx(transaction)}>
                              <div className="flex items-center gap-2">
                                <p className="truncate font-medium text-sm text-gray-900 dark:text-gray-100">
                                  {transaction.notes || transaction.category || transaction.type}
                                </p>
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                                <span className="flex items-center gap-1 font-medium">
                                  <Landmark className="h-3 w-3 text-gray-400" />
                                  {(transaction.walletId ? walletById.get(transaction.walletId)?.name : undefined) || 'Default'}
                                  {transaction.type === 'Transfer' && transaction.destinationWalletId && (
                                    <> → {walletById.get(transaction.destinationWalletId)?.name || 'Default'}</>
                                  )}
                                </span>

                                {transaction.category && (
                                  <>
                                    <span>•</span>
                                    <span>{transaction.category}</span>
                                  </>
                                )}

                                {/* Interconnected Budget Health Badge */}
                                {budgetHealth && (
                                  <span
                                    title={`Category: ${budgetHealth.category} (${budgetHealth.year}-${String(budgetHealth.month).padStart(2, '0')}) • Spent: ${budgetHealth.totalSpent.toFixed(2)} MAD of ${budgetHealth.budgetLimit.toFixed(2)} MAD budget`}
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-help ${
                                      budgetHealth.isOver
                                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                                        : budgetHealth.isWarning
                                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
                                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                                    }`}
                                  >
                                    {budgetHealth.isOver
                                      ? `⚠️ Over budget (${Math.round(budgetHealth.usagePercent)}%)`
                                      : `${Math.round(budgetHealth.usagePercent)}% of budget`}
                                  </span>
                                )}

                                {/* Interconnected Subscription Badge */}
                                {matchedSub && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-400">
                                    <Repeat className="w-2.5 h-2.5" /> Sub: {matchedSub.name}
                                  </span>
                                )}

                                {/* Interconnected Stock Order Badge */}
                                {(() => {
                                  const matchedOrder = getMatchedStockOrder(transaction);
                                  if (!matchedOrder) return null;
                                  return (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800">
                                      📈 {matchedOrder.action} {parseFloat(matchedOrder.shares).toFixed(2)} {matchedOrder.ticker || ''} @ {parseFloat(matchedOrder.pricePerShare).toFixed(2)} {matchedOrder.currency || 'USD'}
                                    </span>
                                  );
                                })()}

                                {/* Interconnected Uncompleted / Partial Payment Badge */}
                                {transaction.isPartialPayment && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                      transaction.unpaidStatus === 'Settled' ||
                                      parseFloat(transaction.unpaidRemainingBalance || '0') <= 0.009
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                                        : 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800'
                                    }`}
                                  >
                                    <Clock className="w-2.5 h-2.5" />
                                    {transaction.unpaidStatus === 'Settled' ||
                                    parseFloat(transaction.unpaidRemainingBalance || '0') <= 0.009
                                      ? `Partial Bill Completed (${parseFloat(transaction.totalBillAmount || transaction.amount).toFixed(0)} MAD)`
                                      : `Paid ${parseFloat(transaction.amount).toFixed(0)}/${parseFloat(
                                          transaction.totalBillAmount ||
                                            String(
                                              parseFloat(transaction.amount) +
                                                parseFloat(transaction.unpaidAmount || '0'),
                                            ),
                                        ).toFixed(0)} MAD • Owe ${parseFloat(
                                          transaction.unpaidRemainingBalance || transaction.unpaidAmount || '0',
                                        ).toFixed(0)} MAD${
                                          transaction.unpaidContactName ? ` to ${transaction.unpaidContactName}` : ''
                                        }`}
                                  </span>
                                )}

                                {/* Interconnected Split / Contact Badge */}
                                {transaction.splits && transaction.splits.length > 1 ? (
                                  <span className="font-medium text-blue-600 dark:text-blue-400">
                                    Split ({transaction.splits.length} people)
                                  </span>
                                ) : transaction.linkedContactName ? (
                                  <span className="text-blue-600 dark:text-blue-400">
                                    Owed: {transaction.linkedContactName}
                                  </span>
                                ) : null}

                                {/* Context Badge */}
                                {transaction.contextId && contextById.get(transaction.contextId) && (
                                  <span className="flex items-center text-blue-600 dark:text-blue-400">
                                    <Tag className="w-2.5 h-2.5 mr-0.5" />
                                    {contextById.get(transaction.contextId)?.name}
                                  </span>
                                )}

                                {/* Foreign Currency / FX Lock Badge */}
                                {transaction.currency && transaction.currency !== 'MAD' && (
                                  <span
                                    title={`Converted from ${transaction.nativeAmount || transaction.amount} ${transaction.currency}${transaction.exchangeRateUsed ? ` @ FX ${transaction.exchangeRateUsed}` : ''}${transaction.fxSource ? ` (${transaction.fxSource})` : ''}`}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/70"
                                  >
                                    <Coins className="w-2.5 h-2.5" />
                                    {Number.parseFloat(transaction.nativeAmount || transaction.amount).toFixed(2)} {transaction.currency}
                                    {transaction.exchangeRateUsed ? ` · FX ${Number.parseFloat(transaction.exchangeRateUsed).toFixed(2)}` : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Right Amount & Quick Action Buttons */}
                          <div className="flex items-center justify-between sm:justify-end gap-3 pl-12 sm:pl-0">
                            <span
                              className={`font-semibold text-sm whitespace-nowrap ${
                                transaction.type === 'Income'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : transaction.type === 'Expense'
                                  ? 'text-gray-900 dark:text-gray-100'
                                  : 'text-blue-600 dark:text-blue-400'
                              }`}
                            >
                              {transaction.type === 'Expense' ? '-' : transaction.type === 'Income' ? '+' : ''}
                              {Number.parseFloat(transaction.amount).toFixed(2)} MAD
                            </span>

                            <div className="flex items-center gap-0.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label="Inspect details"
                                className="h-8 w-8 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                                onClick={() => setInspectingTx(transaction)}
                                title="Inspect details"
                              >
                                <Eye className="h-4 w-4" />
                              </Button>
                              {transaction.type === 'Expense' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-label="Declare as Asset"
                                  className="h-8 w-8 text-gray-400 hover:text-emerald-600 dark:hover:text-emerald-400"
                                  onClick={() => openDeclareAssetModal(transaction)}
                                  title="Declare purchase as Physical / External Asset in Net Worth"
                                >
                                  <Landmark className="h-4 w-4" />
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label="Duplicate"
                                className="h-8 w-8 text-gray-400 hover:text-indigo-600"
                                onClick={() => openDuplicate(transaction)}
                                title="Duplicate transaction"
                              >
                                <Copy className="h-4 w-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Edit ${transaction.category || transaction.type}`}
                                className="h-8 w-8 text-gray-400 hover:text-blue-600"
                                onClick={() => openEdit(transaction)}
                                title="Edit transaction"
                              >
                                <Edit2 className="h-4 w-4" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Delete ${transaction.category || transaction.type}`}
                                className="h-8 w-8 text-gray-400 hover:text-red-600"
                                onClick={() => {
                                  setTransactionToDelete(transaction);
                                  setDeleteError(null);
                                }}
                                title="Delete transaction"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* VIEW MODE 2: Compact List Rows */}
          {viewMode === 'compact' && (
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {progressiveTransactions.map((transaction) => {
                const isSelected = selectedTxIds.has(transaction.id);
                return (
                  <div
                    key={transaction.id}
                    className={`flex items-center justify-between gap-3 py-2.5 px-2 rounded-lg transition-colors ${
                      isSelected ? 'bg-indigo-50/60 dark:bg-indigo-950/30' : 'hover:bg-gray-50 dark:hover:bg-gray-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectTx(transaction.id)}
                        className="rounded border-gray-300 text-gray-900 focus:ring-gray-950"
                      />
                      <span className="text-xs text-gray-400 font-mono w-20 shrink-0">
                        {format(new Date(transaction.createdAt), 'MMM d, yy')}
                      </span>
                      <span
                        className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                          transaction.type === 'Income'
                            ? 'bg-emerald-500'
                            : transaction.type === 'Transfer'
                            ? 'bg-blue-500'
                            : 'bg-rose-500'
                        }`}
                      />
                      <span
                        onClick={() => setInspectingTx(transaction)}
                        className="truncate text-xs font-medium text-gray-900 dark:text-gray-100 cursor-pointer hover:underline"
                      >
                        {transaction.notes || transaction.category || transaction.type}
                      </span>
                      <span className="text-[11px] text-gray-400 hidden md:inline truncate">
                        • {(transaction.walletId ? walletById.get(transaction.walletId)?.name : undefined) || 'Default'}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {transaction.currency && transaction.currency !== 'MAD' && (
                        <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                          {Number.parseFloat(transaction.nativeAmount || transaction.amount).toFixed(2)} {transaction.currency}
                        </span>
                      )}
                      <span
                        className={`font-semibold text-xs ${
                          transaction.type === 'Income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : transaction.type === 'Expense'
                            ? 'text-gray-900 dark:text-gray-100'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {transaction.type === 'Expense' ? '-' : transaction.type === 'Income' ? '+' : ''}
                        {Number.parseFloat(transaction.amount).toFixed(2)} MAD
                      </span>

                      <div className="flex items-center gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-gray-400 hover:text-gray-600"
                          onClick={() => setInspectingTx(transaction)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-gray-400 hover:text-blue-600"
                          onClick={() => openEdit(transaction)}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-gray-400 hover:text-red-600"
                          onClick={() => {
                            setTransactionToDelete(transaction);
                            setDeleteError(null);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* VIEW MODE 3: Full Table View */}
          {viewMode === 'table' && (
            <div className="overflow-x-auto rounded-xl border border-gray-100 dark:border-gray-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 dark:bg-gray-800/60 text-gray-500 uppercase font-semibold border-b border-gray-100 dark:border-gray-800">
                  <tr>
                    <th className="p-3 w-10">
                      <input
                        type="checkbox"
                        checked={selectedTxIds.size === visibleTransactions.length && visibleTransactions.length > 0}
                        onChange={toggleSelectAll}
                        className="rounded border-gray-300 text-gray-900"
                      />
                    </th>
                    <th className="p-3">Date</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Description / Merchant</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">Wallet</th>
                    <th className="p-3 text-right">Amount (MAD)</th>
                    <th className="p-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {progressiveTransactions.map((transaction) => {
                    const isSelected = selectedTxIds.has(transaction.id);
                    return (
                      <tr
                        key={transaction.id}
                        className={`hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors ${
                          isSelected ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''
                        }`}
                      >
                        <td className="p-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectTx(transaction.id)}
                            className="rounded border-gray-300 text-gray-900"
                          />
                        </td>
                        <td className="p-3 whitespace-nowrap font-mono text-gray-500">
                          {format(new Date(transaction.createdAt), 'yyyy-MM-dd')}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              transaction.type === 'Income'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                                : transaction.type === 'Transfer'
                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400'
                                : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                            }`}
                          >
                            {transaction.type}
                          </span>
                        </td>
                        <td className="p-3 font-medium text-gray-900 dark:text-gray-100 max-w-xs truncate">
                          {transaction.notes || '—'}
                        </td>
                        <td className="p-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">
                          {transaction.category || '—'}
                        </td>
                        <td className="p-3 text-gray-600 dark:text-gray-400 whitespace-nowrap">
                          {(transaction.walletId ? walletById.get(transaction.walletId)?.name : undefined) || 'Default'}
                          {transaction.type === 'Transfer' && transaction.destinationWalletId && (
                            <> → {walletById.get(transaction.destinationWalletId)?.name}</>
                          )}
                        </td>
                        <td
                          className={`p-3 text-right font-semibold whitespace-nowrap ${
                            transaction.type === 'Income'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : transaction.type === 'Expense'
                              ? 'text-gray-900 dark:text-gray-100'
                              : 'text-blue-600 dark:text-blue-400'
                          }`}
                        >
                          <div>
                            {transaction.type === 'Expense' ? '-' : transaction.type === 'Income' ? '+' : ''}
                            {Number.parseFloat(transaction.amount).toFixed(2)}
                          </div>
                          {transaction.currency && transaction.currency !== 'MAD' && (
                            <div className="text-[10px] font-medium text-sky-600 dark:text-sky-400">
                              {Number.parseFloat(transaction.nativeAmount || transaction.amount).toFixed(2)} {transaction.currency}
                              {transaction.exchangeRateUsed ? ` @ ${Number.parseFloat(transaction.exchangeRateUsed).toFixed(2)}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-gray-400 hover:text-gray-600"
                              onClick={() => setInspectingTx(transaction)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-gray-400 hover:text-blue-600"
                              onClick={() => openEdit(transaction)}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-gray-400 hover:text-red-600"
                              onClick={() => {
                                setTransactionToDelete(transaction);
                                setDeleteError(null);
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Progressive Pagination Footer Controls */}
          {visibleTransactions.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-gray-100 dark:border-gray-800 text-xs">
              <div className="text-gray-500 dark:text-gray-400 font-mono tabular-nums">
                Showing <span className="font-semibold text-gray-900 dark:text-gray-100">1–{paginatedTransactions.length}</span> of{' '}
                <span className="font-semibold text-gray-900 dark:text-gray-100">{visibleTransactions.length}</span> matching records
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {pageSize !== 'all' && paginatedTransactions.length < visibleTransactions.length && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setVisibleCount((prev) =>
                          Math.min(visibleTransactions.length, prev + (typeof pageSize === 'number' ? pageSize : 50))
                        )
                      }
                      className="font-mono tabular-nums whitespace-nowrap shrink-0"
                    >
                      Load More (+
                      {Math.min(
                        typeof pageSize === 'number' ? pageSize : 50,
                        visibleTransactions.length - paginatedTransactions.length
                      )}
                      )
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setPageSize('all')}
                      className="text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 whitespace-nowrap shrink-0"
                    >
                      Show All ({visibleTransactions.length})
                    </Button>
                  </>
                )}

                <div className="flex items-center gap-1.5 ml-1">
                  <span className="text-gray-400 whitespace-nowrap shrink-0">Page size:</span>
                  <div className="inline-flex rounded-lg border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 p-0.5">
                    {([25, 50, 100, 'all'] as const).map((size) => {
                      const active = pageSize === size;
                      return (
                        <button
                          key={String(size)}
                          type="button"
                          onClick={() => setPageSize(size)}
                          className={`px-2.5 py-1 rounded-md text-xs font-mono tabular-nums font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-xs'
                              : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                          }`}
                        >
                          {size === 'all' ? 'All' : size}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Empty State */}
          {visibleTransactions.length === 0 && (
            <div className="py-16 text-center">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-800 text-gray-400 mb-3">
                <Search className="h-6 w-6" />
              </div>
              <p className="font-semibold text-gray-800 dark:text-gray-200">No transactions match your criteria</p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
                {activeFilterCount || filters.query
                  ? 'Try relaxing your search terms or clearing your filters to see more results.'
                  : 'Start tracking by recording your first income, expense, or wallet transfer.'}
              </p>
              {activeFilterCount || filters.query ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => {
                    clearFilters();
                    update({ query: '' });
                  }}
                >
                  Clear all filters
                </Button>
              ) : (
                <Button type="button" size="sm" className="mt-4" onClick={() => openNewForm()}>
                  <Plus className="mr-1.5 h-4 w-4" /> Add Transaction
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
