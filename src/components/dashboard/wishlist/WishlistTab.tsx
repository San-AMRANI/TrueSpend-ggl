import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Clock,
  ExternalLink,
  Layers,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  CategoryBudget,
  DashboardTab,
  FinancialContext,
  Goal,
  KPI,
  Payroll,
  Transaction,
  WishlistBundle,
  WishlistItem,
  WishlistPriority,
} from '../../../types';
import {
  computeWishlistSummary,
  evaluateCoolingOffStatus,
  evaluatePriceWatch,
  evaluateWishlistAffordability,
  evaluateWishlistBundle,
  type WishlistAffordabilityVerdict,
} from '../../../lib/wishlistEngine';
import { Card, CardContent } from '../../ui/Card';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { AnimatedProgressBar } from '../../ui/MotionPrimitives';
import {
  WishlistBundleCheckoutModal,
  WishlistBundleFormModal,
  WishlistItemFormModal,
  WishlistPriceUpdateModal,
  WishlistPurchaseModal,
  type WishlistItemFormValues,
} from './WishlistModals';

type WishlistViewMode = 'active' | 'bundles' | 'purchased' | 'archived';

interface WishlistTabProps {
  wishlistItems: WishlistItem[];
  wishlistBundles: WishlistBundle[];
  kpis: KPI | null;
  goals: Goal[];
  budgets: CategoryBudget[];
  transactions: Transaction[];
  contexts: FinancialContext[];
  payrolls?: Payroll[];
  isSaving: boolean;
  setActiveTab: (tab: DashboardTab) => void;
  openTransaction: (txId: string) => void;
  onCreateItem: (payload: WishlistItemFormValues) => Promise<any>;
  onUpdateItem: (id: string, payload: Partial<WishlistItemFormValues>) => Promise<any>;
  onRecordPrice: (
    id: string,
    payload: { newPrice: number; targetPrice?: number | null; note?: string }
  ) => Promise<any>;
  onPurchaseItem: (
    id: string,
    payload: {
      actualPrice?: number;
      walletId?: string;
      transactionDate?: string;
      category?: string;
      contextId?: string | null;
      notes?: string;
    }
  ) => Promise<any>;
  onArchiveItem: (id: string) => Promise<any>;
  onRestoreItem: (id: string) => Promise<any>;
  onDeleteItem: (id: string) => Promise<any>;
  onCreateBundle: (payload: {
    name: string;
    description?: string | null;
    contextId?: string | null;
    targetDate?: string | null;
    itemIds?: string[];
  }) => Promise<any>;
  onUpdateBundle: (
    id: string,
    payload: {
      name?: string;
      description?: string | null;
      contextId?: string | null;
      targetDate?: string | null;
      itemIds?: string[];
    }
  ) => Promise<any>;
  onPurchaseBundle: (
    id: string,
    payload: {
      walletId?: string;
      transactionDate?: string;
      itemOverrides?: Record<string, number>;
    }
  ) => Promise<any>;
  onDeleteBundle: (id: string) => Promise<any>;
  onToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const PRIORITY_LABELS: Record<WishlistPriority, string> = {
  essential: 'Essential',
  high: 'High',
  medium: 'Medium',
  someday: 'Someday',
};

const VERDICT_TONE: Record<WishlistAffordabilityVerdict, string> = {
  ready_safe: 'text-emerald-700 dark:text-emerald-400',
  cooling_off: 'text-amber-700 dark:text-amber-400',
  wait_payday: 'text-amber-700 dark:text-amber-400',
  budget_warning: 'text-orange-700 dark:text-orange-400',
  impacts_buffer: 'text-red-700 dark:text-red-400',
};

const fmtMad = (val: number) =>
  `${val.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} MAD`;

function safeExternalHref(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const WishlistTab: React.FC<WishlistTabProps> = ({
  wishlistItems,
  wishlistBundles,
  kpis,
  goals,
  budgets,
  transactions,
  contexts,
  payrolls = [],
  isSaving,
  openTransaction,
  onCreateItem,
  onUpdateItem,
  onRecordPrice,
  onPurchaseItem,
  onArchiveItem,
  onRestoreItem,
  onDeleteItem,
  onCreateBundle,
  onUpdateBundle,
  onPurchaseBundle,
  onDeleteBundle,
  onToast,
}) => {
  const [viewMode, setViewMode] = useState<WishlistViewMode>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | WishlistPriority>('all');
  const [verdictFilter, setVerdictFilter] = useState<'all' | WishlistAffordabilityVerdict>('all');
  const [contextFilter, setContextFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modals
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<WishlistItem | null>(null);
  const [purchasingItem, setPurchasingItem] = useState<WishlistItem | null>(null);
  const [priceWatchItem, setPriceWatchItem] = useState<WishlistItem | null>(null);

  const [isBundleModalOpen, setIsBundleModalOpen] = useState(false);
  const [editingBundle, setEditingBundle] = useState<WishlistBundle | null>(null);
  const [bundlePreselectedIds, setBundlePreselectedIds] = useState<string[] | undefined>(undefined);
  const [checkoutBundle, setCheckoutBundle] = useState<WishlistBundle | null>(null);

  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);
  const [confirmDeleteBundleId, setConfirmDeleteBundleId] = useState<string | null>(null);

  const wallets = kpis?.accounts || [];
  const goalMap = useMemo(() => new Map(goals.map((g) => [g.id, g])), [goals]);
  const contextMap = useMemo(() => new Map(contexts.map((c) => [c.id, c])), [contexts]);
  const bundleMap = useMemo(() => new Map(wishlistBundles.map((b) => [b.id, b])), [wishlistBundles]);

  const summary = useMemo(
    () =>
      computeWishlistSummary({
        items: wishlistItems,
        bundles: wishlistBundles,
        kpis,
        budgets,
        transactions,
        goals,
        payrolls,
      }),
    [wishlistItems, wishlistBundles, kpis, budgets, transactions, goals, payrolls]
  );

  const activeItems = useMemo(
    () => wishlistItems.filter((item) => item.status !== 'purchased' && item.status !== 'archived'),
    [wishlistItems]
  );
  const purchasedItems = useMemo(
    () => wishlistItems.filter((item) => item.status === 'purchased'),
    [wishlistItems]
  );
  const archivedItems = useMemo(
    () => wishlistItems.filter((item) => item.status === 'archived'),
    [wishlistItems]
  );

  const activeEnriched = useMemo(() => {
    return activeItems.map((item) => {
      const cooling = evaluateCoolingOffStatus(item);
      const priceWatch = evaluatePriceWatch(item);
      const linkedGoal = item.goalId ? goalMap.get(item.goalId) ?? null : null;
      const linkedContext = item.contextId ? contextMap.get(item.contextId) ?? null : null;
      const linkedBundle = item.bundleId ? bundleMap.get(item.bundleId) ?? null : null;
      const affordability = evaluateWishlistAffordability({
        outlayMad: Number(item.estimatedPriceMad || item.estimatedPrice || 0),
        category: item.category,
        goal: linkedGoal,
        kpis,
        budgets,
        transactions,
        coolingOff: cooling,
        payrolls,
      });
      return {
        item,
        cooling,
        priceWatch,
        linkedGoal,
        linkedContext,
        linkedBundle,
        affordability,
      };
    });
  }, [activeItems, goalMap, contextMap, bundleMap, kpis, budgets, transactions, payrolls]);

  const filteredActive = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeEnriched.filter(({ item, affordability }) => {
      if (priorityFilter !== 'all' && item.priority !== priorityFilter) return false;
      if (verdictFilter !== 'all' && affordability.verdict !== verdictFilter) return false;
      if (contextFilter !== 'all' && item.contextId !== contextFilter) return false;
      if (q) {
        const hay = `${item.name} ${item.merchant || ''} ${item.category} ${item.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeEnriched, searchQuery, priorityFilter, verdictFilter, contextFilter]);

  const bundleEvaluations = useMemo(() => {
    return wishlistBundles.map((bundle) =>
      evaluateWishlistBundle({
        bundle,
        items: wishlistItems,
        kpis,
        budgets,
        transactions,
        goals,
        payrolls,
      })
    );
  }, [wishlistBundles, wishlistItems, kpis, budgets, transactions, goals, payrolls]);

  // Multi-select Cart Simulator evaluation
  const cartSimulation = useMemo(() => {
    if (selectedIds.size === 0) return null;
    const picked = activeItems.filter((item) => selectedIds.has(item.id));
    if (picked.length === 0) return null;

    const totalOutlayMad = picked.reduce(
      (sum, item) => sum + Number(item.estimatedPriceMad || item.estimatedPrice || 0),
      0
    );

    const goalRemaining = new Map(
      goals.map((g) => [g.id, Math.max(0, Number(g.currentAmount || 0))])
    );
    let totalGoalCoveredMad = 0;
    let lockedCount = 0;
    for (const item of picked) {
      if (evaluateCoolingOffStatus(item).isLocked) lockedCount += 1;
      if (item.goalId && goalRemaining.has(item.goalId)) {
        const avail = goalRemaining.get(item.goalId) || 0;
        const priceMad = Number(item.estimatedPriceMad || item.estimatedPrice || 0);
        const covered = Math.min(avail, priceMad);
        totalGoalCoveredMad += covered;
        goalRemaining.set(item.goalId, Math.max(0, avail - covered));
      }
    }

    const syntheticGoal =
      totalGoalCoveredMad > 0
        ? ({
            id: 'cart-goal',
            userId: '',
            name: 'Selected Goals',
            targetAmount: String(totalOutlayMad),
            currentAmount: String(totalGoalCoveredMad),
            category: 'Goals',
            createdAt: '',
            updatedAt: '',
          } as Goal)
        : null;

    const affordability = evaluateWishlistAffordability({
      outlayMad: totalOutlayMad,
      category: picked[0]?.category || '🛠️ Home, Tech & Equipment',
      goal: syntheticGoal,
      kpis,
      budgets,
      transactions,
      coolingOff: null,
      payrolls,
    });

    return {
      count: picked.length,
      lockedCount,
      affordability,
    };
  }, [selectedIds, activeItems, goals, kpis, budgets, transactions, payrolls]);

  const toggleSelectItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleOpenCreateItem = () => {
    setEditingItem(null);
    setIsItemModalOpen(true);
  };

  const handleOpenCreateBundle = (preselect?: string[]) => {
    setEditingBundle(null);
    setBundlePreselectedIds(preselect);
    setIsBundleModalOpen(true);
  };

  const handleConfirmDeleteItem = async (id: string) => {
    await onDeleteItem(id);
    setConfirmDeleteItemId(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    onToast?.('Wishlist item removed.', 'info');
  };

  const handleConfirmDeleteBundle = async (id: string) => {
    await onDeleteBundle(id);
    setConfirmDeleteBundleId(null);
    onToast?.('Shopping bundle deleted (items kept unbundled).', 'info');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
            Wishlist
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
            Track planned buys against live Safe-to-Spend, cool off impulses, and log purchases directly to your ledger.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenCreateBundle()}
            className="min-h-[40px] whitespace-nowrap shrink-0"
          >
            <Layers className="w-4 h-4 mr-1.5" /> New Bundle
          </Button>
          <Button
            type="button"
            onClick={handleOpenCreateItem}
            className="min-h-[40px] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 mr-1.5" /> Add Item
          </Button>
        </div>
      </div>

      {/* 4-Card KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
              <span>Active Wanted</span>
              <ShoppingBag className="w-4 h-4 text-indigo-500" />
            </div>
            <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-gray-900 dark:text-white">
              {fmtMad(summary.activeTotalMad)}
            </p>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {summary.activeCount} {summary.activeCount === 1 ? 'item' : 'items'} ·{' '}
              {summary.activeBundleCount} {summary.activeBundleCount === 1 ? 'bundle' : 'bundles'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
              <span>Ready Safe Now</span>
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
            </div>
            <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {summary.readySafeCount} {summary.readySafeCount === 1 ? 'item' : 'items'}
            </p>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 font-mono tabular-nums">
              {fmtMad(summary.readySafeTotalMad)} · {summary.coolingOffCount} cooling off
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
              <span>Saved vs Plan</span>
              <TrendingDown className="w-4 h-4 text-indigo-500" />
            </div>
            <p
              className={`mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums ${
                summary.netSavedVsPlanMad >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-orange-600 dark:text-orange-400'
              }`}
            >
              {summary.netSavedVsPlanMad >= 0 ? '+' : ''}
              {fmtMad(summary.netSavedVsPlanMad)}
            </p>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {summary.purchasedCount} purchased · {summary.priceDropsCount}{' '}
              {summary.priceDropsCount === 1 ? 'price drop' : 'price drops'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
              <span>Impulse Avoided</span>
              <Sparkles className="w-4 h-4 text-amber-500" />
            </div>
            <p className="mt-1.5 text-xl sm:text-2xl font-bold font-mono tabular-nums text-gray-900 dark:text-white">
              {fmtMad(summary.avoidedImpulseSpendMad)}
            </p>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {summary.archivedCount} skipped via archive
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Multi-Select Cart Impact Simulator Banner */}
      {cartSimulation && (
        <div
          role="region"
          aria-label="Selected Cart Safe-to-Spend Simulator"
          className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/40 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
        >
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-gray-900 dark:text-white">
              <span>{cartSimulation.count} selected for simulation</span>
              <span className="font-mono tabular-nums">
                Outlay: {fmtMad(cartSimulation.affordability.outlayMad)}
              </span>
              {cartSimulation.affordability.goalCoveredMad > 0 && (
                <span className="font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                  Goal Earmark: -{fmtMad(cartSimulation.affordability.goalCoveredMad)}
                </span>
              )}
              <span
                className={`font-mono tabular-nums ${
                  cartSimulation.affordability.breachesEmergencyBuffer
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                Safe-to-Spend: {fmtMad(cartSimulation.affordability.beforeSafeToSpendMad)} →{' '}
                {fmtMad(cartSimulation.affordability.afterSafeToSpendWithGoalMad)}
              </span>
            </div>
            <p className="text-xs text-gray-600 dark:text-gray-300">
              Daily Allowance:{' '}
              <span className="font-mono tabular-nums">
                {cartSimulation.affordability.beforeDailyAllowanceMad.toFixed(0)} →{' '}
                {cartSimulation.affordability.afterDailyAllowanceMad.toFixed(0)} MAD/day
              </span>
              {cartSimulation.lockedCount > 0 && (
                <span className="ml-2 text-amber-700 dark:text-amber-300">
                  · {cartSimulation.lockedCount} cooling off
                </span>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              onClick={() => handleOpenCreateBundle(Array.from(selectedIds))}
              className="whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5 mr-1.5" /> Bundle Selected
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSelectedIds(new Set())}
              className="whitespace-nowrap"
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* View Mode Switcher & Active Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Wishlist views"
          className="inline-flex items-center rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-1 overflow-x-auto max-w-full"
        >
          {(
            [
              { id: 'active', label: `Active (${activeItems.length})` },
              { id: 'bundles', label: `Bundles (${wishlistBundles.length})` },
              { id: 'purchased', label: `Purchased (${purchasedItems.length})` },
              { id: 'archived', label: `Archived (${archivedItems.length})` },
            ] as const
          ).map((tab) => {
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setViewMode(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {viewMode === 'active' && (
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap lg:flex-nowrap items-center gap-2 w-full lg:w-auto">
            <div className="relative col-span-2 sm:flex-1 sm:min-w-[190px]">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                aria-label="Search wishlist items"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search item, merchant..."
                className="pl-8 h-9 text-xs"
              />
            </div>

            <Select
              aria-label="Filter by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'all' | WishlistPriority)}
              className="h-9 text-xs sm:w-36"
            >
              <option value="all">All Priorities</option>
              <option value="essential">Essential</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="someday">Someday</option>
            </Select>

            <Select
              aria-label="Filter by affordability verdict"
              value={verdictFilter}
              onChange={(e) =>
                setVerdictFilter(e.target.value as 'all' | WishlistAffordabilityVerdict)
              }
              className="h-9 text-xs sm:w-36"
            >
              <option value="all">All Verdicts</option>
              <option value="ready_safe">Ready Safe</option>
              <option value="cooling_off">Cooling Off</option>
              <option value="wait_payday">Wait Payday</option>
              <option value="budget_warning">Category Cap</option>
              <option value="impacts_buffer">Impacts Buffer</option>
            </Select>

            {contexts.length > 0 && (
              <Select
                aria-label="Filter by financial context"
                value={contextFilter}
                onChange={(e) => setContextFilter(e.target.value)}
                className="col-span-2 h-9 text-xs sm:w-40"
              >
                <option value="all">All Projects</option>
                {contexts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </div>
        )}
      </div>

      {/* VIEW: ACTIVE ITEMS */}
      {viewMode === 'active' && (
        <>
          {filteredActive.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center space-y-3">
                <div className="mx-auto w-11 h-11 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                    {activeItems.length === 0
                      ? 'No planned purchases yet'
                      : 'No items match your filters'}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-md mx-auto">
                    Add wanted items with cooling-off timers, target prices, and Goal or Context links to see when buying them stays inside your Safe-to-Spend.
                  </p>
                </div>
                {activeItems.length === 0 && (
                  <Button type="button" onClick={handleOpenCreateItem}>
                    <Plus className="w-4 h-4 mr-1.5" /> Add First Item
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {filteredActive.map(
                  ({
                    item,
                    cooling,
                    priceWatch,
                    linkedGoal,
                    linkedContext,
                    linkedBundle,
                    affordability,
                  }) => {
                    const extHref = safeExternalHref(item.productUrl);
                    const selected = selectedIds.has(item.id);
                    const goalTarget = linkedGoal ? Number(linkedGoal.targetAmount || 0) : 0;
                    const goalCurrent = linkedGoal ? Number(linkedGoal.currentAmount || 0) : 0;
                    const goalPct =
                      goalTarget > 0 ? Math.min(100, Math.round((goalCurrent / goalTarget) * 100)) : 0;

                    return (
                      <div key={item.id} className="p-4 sm:p-5 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <input
                              type="checkbox"
                              aria-label={`Select ${item.name} for bundle or simulation`}
                              checked={selected}
                              onChange={() => toggleSelectItem(item.id)}
                              className="mt-1 h-4 w-4 rounded border-gray-300 dark:border-gray-600 text-indigo-600 focus:ring-indigo-500 shrink-0 cursor-pointer"
                            />
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                                  {item.name}
                                </h3>
                                {extHref && (
                                  <a
                                    href={extHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Open link for ${item.name}`}
                                    className="text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                                <span
                                  className={`text-xs font-medium ${VERDICT_TONE[affordability.verdict]}`}
                                >
                                  · {affordability.verdictLabel}
                                </span>
                              </div>

                              <p className="text-xs text-gray-500 dark:text-gray-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <span>{item.category}</span>
                                <span>·</span>
                                <span>{PRIORITY_LABELS[item.priority]}</span>
                                {item.merchant && (
                                  <>
                                    <span>·</span>
                                    <span>{item.merchant}</span>
                                  </>
                                )}
                                {linkedBundle && (
                                  <>
                                    <span>·</span>
                                    <span className="text-indigo-600 dark:text-indigo-400">
                                      Bundle: {linkedBundle.name}
                                    </span>
                                  </>
                                )}
                                {linkedContext && (
                                  <>
                                    <span>·</span>
                                    <span>Project: {linkedContext.name}</span>
                                  </>
                                )}
                                {item.targetBuyDate && (
                                  <>
                                    <span>·</span>
                                    <span className="font-mono tabular-nums">
                                      Target {item.targetBuyDate.slice(0, 10)}
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>

                          {/* Right Price & Price Watch Block */}
                          <div className="sm:text-right pl-7 sm:pl-0 shrink-0">
                            <p className="text-base font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                              {item.estimatedPrice.toLocaleString()} {item.currency}
                            </p>
                            {item.currency !== 'MAD' && (
                              <p className="text-[11px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
                                ≈ {fmtMad(item.estimatedPriceMad)}
                              </p>
                            )}
                            <div className="text-xs font-mono tabular-nums space-x-2 mt-0.5">
                              {priceWatch.hasPriceDrop && (
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  ▼ {Math.abs(priceWatch.deltaPercent).toFixed(1)}% vs initial
                                </span>
                              )}
                              {priceWatch.hasPriceIncrease && (
                                <span className="text-orange-600 dark:text-orange-400">
                                  ▲ +{priceWatch.deltaPercent.toFixed(1)}% vs initial
                                </span>
                              )}
                              {priceWatch.targetPrice !== null && (
                                <span
                                  className={
                                    priceWatch.atOrBelowTarget
                                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                      : 'text-gray-500 dark:text-gray-400'
                                  }
                                >
                                  {priceWatch.atOrBelowTarget
                                    ? 'At Target'
                                    : `Target ${priceWatch.targetPrice.toLocaleString()}`}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Affordability & Cooling-Off & Goal Progress Details */}
                        <div className="pl-7 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600 dark:text-gray-300">
                            <span>{affordability.verdictDetail}</span>
                            {cooling.isLocked && (
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-700 dark:text-amber-400 font-medium">
                                <Clock className="w-3.5 h-3.5" /> Unlocks in {cooling.remainingLabel?.replace(' left', '')}
                              </span>
                            )}
                          </div>

                          {linkedGoal && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
                                <span>
                                  Linked Goal: <strong className="text-gray-700 dark:text-gray-200">{linkedGoal.name}</strong>
                                </span>
                                <span className="font-mono tabular-nums">
                                  {fmtMad(affordability.goalCoveredMad)} covered ·{' '}
                                  {fmtMad(affordability.outOfPocketAfterGoalMad)} cash needed ({goalPct}%)
                                </span>
                              </div>
                              <AnimatedProgressBar percent={goalPct} />
                            </div>
                          )}

                          {item.notes && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 italic">
                              {item.notes}
                            </p>
                          )}

                          {/* Action Buttons */}
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <Button
                              type="button"
                              size="sm"
                              variant={cooling.isLocked ? 'outline' : 'default'}
                              onClick={() => setPurchasingItem(item)}
                              disabled={isSaving}
                              className="whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                              {cooling.isLocked ? 'Override & Buy' : 'Bought It'}
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setPriceWatchItem(item)}
                              disabled={isSaving}
                              className="whitespace-nowrap"
                            >
                              <TrendingUp className="w-3.5 h-3.5 mr-1.5" /> Price
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingItem(item);
                                setIsItemModalOpen(true);
                              }}
                              disabled={isSaving}
                              className="whitespace-nowrap"
                            >
                              <Pencil className="w-3.5 h-3.5 mr-1.5" /> Edit
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={async () => {
                                await onArchiveItem(item.id);
                                onToast?.(
                                  `Archived "${item.name}" — tracked as avoided impulse spend.`,
                                  'info'
                                );
                              }}
                              disabled={isSaving}
                              className="whitespace-nowrap"
                            >
                              <Archive className="w-3.5 h-3.5 mr-1.5" /> Archive
                            </Button>

                            {confirmDeleteItemId === item.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="destructive"
                                  onClick={() => handleConfirmDeleteItem(item.id)}
                                  disabled={isSaving}
                                >
                                  Confirm Delete
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setConfirmDeleteItemId(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                aria-label={`Delete ${item.name}`}
                                onClick={() => setConfirmDeleteItemId(item.id)}
                                className="text-gray-400 hover:text-red-600 dark:hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  }
                )}
              </div>
            </Card>
          )}
        </>
      )}

      {/* VIEW: SHOPPING BUNDLES */}
      {viewMode === 'bundles' && (
        <>
          {bundleEvaluations.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center space-y-3">
                <div className="mx-auto w-11 h-11 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                    No shopping bundles yet
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-md mx-auto">
                    Group related purchases—such as a room setup, travel kit, or tech haul—to simulate combined Safe-to-Spend impact and check them out together.
                  </p>
                </div>
                <Button type="button" onClick={() => handleOpenCreateBundle()}>
                  <Plus className="w-4 h-4 mr-1.5" /> Create Bundle
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {bundleEvaluations.map((bundleEval) => {
                const { bundle, activeItems: bActive, purchasedItems: bPurchased, affordability } =
                  bundleEval;
                const linkedContext = bundle.contextId ? contextMap.get(bundle.contextId) : null;

                return (
                  <Card key={bundle.id}>
                    <CardContent className="p-5 space-y-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-bold text-gray-900 dark:text-white truncate">
                              {bundle.name}
                            </h3>
                            <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                              · {bundle.status === 'purchased' ? 'Completed' : `${bActive.length} active`}
                            </span>
                          </div>
                          {bundle.description && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                              {bundle.description}
                            </p>
                          )}
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                            {linkedContext ? `Project: ${linkedContext.name}` : 'No linked project'}
                            {bundle.targetDate ? ` · Target ${bundle.targetDate.slice(0, 10)}` : ''}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-base font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                            {fmtMad(
                              bundle.status === 'purchased' && bActive.length === 0
                                ? bundleEval.totalPurchasedMad
                                : bundleEval.totalActiveMad
                            )}
                          </p>
                          {bActive.length > 0 && (
                            <p className={`text-xs font-medium ${VERDICT_TONE[affordability.verdict]}`}>
                              {affordability.verdictLabel}
                            </p>
                          )}
                        </div>
                      </div>

                      {bActive.length > 0 && (
                        <p className="text-xs text-gray-600 dark:text-gray-300">
                          {affordability.verdictDetail}
                          {affordability.goalCoveredMad > 0 && (
                            <span className="ml-1 font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                              ({fmtMad(affordability.goalCoveredMad)} covered by goals)
                            </span>
                          )}
                        </p>
                      )}

                      <div className="divide-y divide-gray-100 dark:divide-gray-800 border-t border-b border-gray-100 dark:border-gray-800">
                        {bActive.map((item) => (
                          <div
                            key={item.id}
                            className="py-2 flex items-center justify-between text-xs gap-2"
                          >
                            <span className="text-gray-800 dark:text-gray-200 truncate">
                              {item.name}
                            </span>
                            <span className="font-mono tabular-nums text-gray-600 dark:text-gray-300 shrink-0">
                              {fmtMad(Number(item.estimatedPriceMad || item.estimatedPrice || 0))}
                            </span>
                          </div>
                        ))}
                        {bPurchased.map((item) => (
                          <div
                            key={item.id}
                            className="py-2 flex items-center justify-between text-xs gap-2 text-gray-400"
                          >
                            <span className="line-through truncate">{item.name}</span>
                            <span className="font-mono tabular-nums shrink-0">
                              Paid {fmtMad(Number(item.actualPaidPrice ?? item.estimatedPriceMad ?? 0))}
                            </span>
                          </div>
                        ))}
                        {bActive.length === 0 && bPurchased.length === 0 && (
                          <p className="py-3 text-xs text-gray-500 dark:text-gray-400">
                            No items assigned to this bundle yet.
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {bActive.length > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => setCheckoutBundle(bundle)}
                            disabled={isSaving}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" /> Checkout Bundle
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingBundle(bundle);
                            setBundlePreselectedIds(undefined);
                            setIsBundleModalOpen(true);
                          }}
                          disabled={isSaving}
                        >
                          <Pencil className="w-3.5 h-3.5 mr-1.5" /> Edit
                        </Button>

                        {confirmDeleteBundleId === bundle.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              onClick={() => handleConfirmDeleteBundle(bundle.id)}
                              disabled={isSaving}
                            >
                              Confirm Delete
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDeleteBundleId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete bundle ${bundle.name}`}
                            onClick={() => setConfirmDeleteBundleId(bundle.id)}
                            className="text-gray-400 hover:text-red-600 dark:hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* VIEW: PURCHASED HISTORY */}
      {viewMode === 'purchased' && (
        <Card>
          {purchasedItems.length === 0 ? (
            <CardContent className="p-8 text-center text-xs text-gray-500 dark:text-gray-400">
              No completed wishlist purchases yet. Use &ldquo;Bought It&rdquo; on any active item to log its expense transaction and compare paid vs planned price.
            </CardContent>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {purchasedItems.map((item) => {
                const planned = Number(item.initialPrice || item.estimatedPriceMad || 0);
                const paid = Number(item.actualPaidPrice ?? item.estimatedPriceMad ?? 0);
                const saved = planned - paid;
                const linkedContext = item.contextId ? contextMap.get(item.contextId) : null;

                return (
                  <div
                    key={item.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Tag className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        <h3 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                          {item.name}
                        </h3>
                      </div>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        {item.category}
                        {item.purchasedAt
                          ? ` · Bought ${new Date(item.purchasedAt).toLocaleDateString()}`
                          : ''}
                        {linkedContext ? ` · ${linkedContext.name}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="text-right">
                        <p className="text-sm font-bold font-mono tabular-nums text-gray-900 dark:text-white">
                          Paid {fmtMad(paid)}
                        </p>
                        <p
                          className={`text-[11px] font-mono tabular-nums ${
                            saved >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-orange-600 dark:text-orange-400'
                          }`}
                        >
                          {saved >= 0
                            ? `Saved ${fmtMad(saved)} vs initial`
                            : `+${fmtMad(Math.abs(saved))} over initial`}
                        </p>
                      </div>

                      {item.linkedTransactionId && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openTransaction(item.linkedTransactionId!)}
                        >
                          <Receipt className="w-3.5 h-3.5 mr-1.5" /> View Transaction
                        </Button>
                      )}

                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete purchased item ${item.name}`}
                        onClick={() => handleConfirmDeleteItem(item.id)}
                        className="text-gray-400 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* VIEW: ARCHIVED (AVOIDED IMPULSE SPEND) */}
      {viewMode === 'archived' && (
        <Card>
          {archivedItems.length === 0 ? (
            <CardContent className="p-8 text-center text-xs text-gray-500 dark:text-gray-400">
              Archived items appear here when you decide not to buy something—measuring your avoided impulse spend.
            </CardContent>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {archivedItems.map((item) => (
                <div
                  key={item.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                      {item.name}
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      Avoided{' '}
                      <span className="font-mono tabular-nums font-medium text-emerald-600 dark:text-emerald-400">
                        {fmtMad(Number(item.estimatedPriceMad || item.estimatedPrice || 0))}
                      </span>
                      {item.archivedAt
                        ? ` · Archived ${new Date(item.archivedAt).toLocaleDateString()}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await onRestoreItem(item.id);
                        onToast?.(`Restored "${item.name}" to active wishlist.`, 'info');
                      }}
                      disabled={isSaving}
                    >
                      <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Restore
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete archived item ${item.name}`}
                      onClick={() => handleConfirmDeleteItem(item.id)}
                      disabled={isSaving}
                      className="text-gray-400 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* MODALS */}
      <WishlistItemFormModal
        isOpen={isItemModalOpen}
        onClose={() => {
          setIsItemModalOpen(false);
          setEditingItem(null);
        }}
        initialItem={editingItem}
        wallets={wallets}
        goals={goals}
        contexts={contexts}
        bundles={wishlistBundles}
        isSaving={isSaving}
        onSubmit={async (values) => {
          if (editingItem) {
            await onUpdateItem(editingItem.id, values);
            onToast?.(`Updated "${values.name}".`, 'success');
          } else {
            await onCreateItem(values);
            onToast?.(`Added "${values.name}" to Wishlist.`, 'success');
          }
        }}
      />

      <WishlistPurchaseModal
        isOpen={Boolean(purchasingItem)}
        onClose={() => setPurchasingItem(null)}
        item={purchasingItem}
        wallets={wallets}
        goals={goals}
        contexts={contexts}
        budgets={budgets}
        transactions={transactions}
        payrolls={payrolls}
        kpis={kpis}
        isSaving={isSaving}
        onConfirm={async (payload) => {
          if (!purchasingItem) return;
          await onPurchaseItem(purchasingItem.id, payload);
          onToast?.(`Purchased "${purchasingItem.name}" and logged expense.`, 'success');
        }}
      />

      <WishlistPriceUpdateModal
        isOpen={Boolean(priceWatchItem)}
        onClose={() => setPriceWatchItem(null)}
        item={priceWatchItem}
        isSaving={isSaving}
        onSubmit={async (payload) => {
          if (!priceWatchItem) return;
          await onRecordPrice(priceWatchItem.id, payload);
          onToast?.(`Updated price for "${priceWatchItem.name}".`, 'success');
        }}
      />

      <WishlistBundleFormModal
        isOpen={isBundleModalOpen}
        onClose={() => {
          setIsBundleModalOpen(false);
          setEditingBundle(null);
          setBundlePreselectedIds(undefined);
        }}
        initialBundle={editingBundle}
        activeItems={activeItems}
        contexts={contexts}
        preselectedItemIds={bundlePreselectedIds}
        isSaving={isSaving}
        onSubmit={async (payload) => {
          if (editingBundle) {
            await onUpdateBundle(editingBundle.id, payload);
            onToast?.(`Updated bundle "${payload.name}".`, 'success');
          } else {
            await onCreateBundle(payload);
            setSelectedIds(new Set());
            onToast?.(`Created bundle "${payload.name}".`, 'success');
          }
        }}
      />

      <WishlistBundleCheckoutModal
        isOpen={Boolean(checkoutBundle)}
        onClose={() => setCheckoutBundle(null)}
        bundle={checkoutBundle}
        items={wishlistItems}
        wallets={wallets}
        goals={goals}
        budgets={budgets}
        transactions={transactions}
        payrolls={payrolls}
        kpis={kpis}
        isSaving={isSaving}
        onConfirm={async (payload) => {
          if (!checkoutBundle) return;
          const res = await onPurchaseBundle(checkoutBundle.id, payload);
          onToast?.(
            `Checked out "${checkoutBundle.name}" (${res?.purchasedItems?.length ?? ''} items logged).`,
            'success'
          );
        }}
      />
    </div>
  );
};
