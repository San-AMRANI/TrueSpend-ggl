import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Layers,
  ShieldAlert,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  CategoryBudget,
  FinancialContext,
  Goal,
  KPI,
  Payroll,
  Transaction,
  Wallet,
  WishlistBundle,
  WishlistItem,
  WishlistPriority,
} from '../../../types';
import { expenseCategories } from '../../../lib/categories';
import {
  evaluateCoolingOffStatus,
  evaluatePriceWatch,
  evaluateWishlistAffordability,
  evaluateWishlistBundle,
  parsePriceHistory,
  validateWishlistBundleInput,
  validateWishlistItemInput,
} from '../../../lib/wishlistEngine';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import { Select } from '../../ui/Select';
import { MotionModal } from '../../ui/MotionPrimitives';

const COOLING_OFF_PRESETS: Array<{ label: string; hours: number }> = [
  { label: 'None', hours: 0 },
  { label: '24h', hours: 24 },
  { label: '72h', hours: 72 },
  { label: '7d', hours: 168 },
];

const PRIORITY_OPTIONS: Array<{ value: WishlistPriority; label: string }> = [
  { value: 'essential', label: 'Essential' },
  { value: 'high', label: 'High Priority' },
  { value: 'medium', label: 'Medium Priority' },
  { value: 'someday', label: 'Someday / Nice-to-have' },
];

const fmtMad = (n: number) =>
  `${n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} MAD`;

export interface WishlistItemFormValues {
  name: string;
  estimatedPrice: number;
  currency: string;
  targetPrice: number | null;
  category: string;
  priority: WishlistPriority;
  walletId: string | null;
  goalId: string | null;
  contextId: string | null;
  bundleId: string | null;
  merchant: string | null;
  productUrl: string | null;
  notes: string | null;
  coolingOffHours: number;
  targetBuyDate: string | null;
}

export const WishlistItemFormModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  initialItem?: WishlistItem | null;
  wallets: Wallet[];
  goals: Goal[];
  contexts: FinancialContext[];
  bundles: WishlistBundle[];
  isSaving: boolean;
  onSubmit: (values: WishlistItemFormValues) => Promise<void>;
}> = ({
  isOpen,
  onClose,
  initialItem,
  wallets,
  goals,
  contexts,
  bundles,
  isSaving,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [estimatedPrice, setEstimatedPrice] = useState('');
  const [currency, setCurrency] = useState('MAD');
  const [targetPrice, setTargetPrice] = useState('');
  const [category, setCategory] = useState<string>('🛠️ Home, Tech & Equipment');
  const [priority, setPriority] = useState<WishlistPriority>('medium');
  const [walletId, setWalletId] = useState('');
  const [goalId, setGoalId] = useState('');
  const [contextId, setContextId] = useState('');
  const [bundleId, setBundleId] = useState('');
  const [merchant, setMerchant] = useState('');
  const [productUrl, setProductUrl] = useState('');
  const [coolingOffHours, setCoolingOffHours] = useState<number>(24);
  const [targetBuyDate, setTargetBuyDate] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialItem) {
      setName(initialItem.name);
      setEstimatedPrice(String(initialItem.estimatedPrice));
      setCurrency(initialItem.currency || 'MAD');
      setTargetPrice(initialItem.targetPrice !== null ? String(initialItem.targetPrice) : '');
      setCategory(initialItem.category || '🛠️ Home, Tech & Equipment');
      setPriority(initialItem.priority || 'medium');
      setWalletId(initialItem.walletId || '');
      setGoalId(initialItem.goalId || '');
      setContextId(initialItem.contextId || '');
      setBundleId(initialItem.bundleId || '');
      setMerchant(initialItem.merchant || '');
      setProductUrl(initialItem.productUrl || '');
      setCoolingOffHours(initialItem.coolingOffHours ?? 0);
      setTargetBuyDate(initialItem.targetBuyDate ? initialItem.targetBuyDate.slice(0, 10) : '');
      setNotes(initialItem.notes || '');
    } else {
      setName('');
      setEstimatedPrice('');
      setCurrency('MAD');
      setTargetPrice('');
      setCategory('🛠️ Home, Tech & Equipment');
      setPriority('medium');
      setWalletId(wallets.find((w) => w.isMain)?.id || '');
      setGoalId('');
      setContextId('');
      setBundleId('');
      setMerchant('');
      setProductUrl('');
      setCoolingOffHours(24);
      setTargetBuyDate('');
      setNotes('');
    }
  }, [isOpen, initialItem, wallets]);

  const activeBundles = useMemo(
    () => bundles.filter((b) => b.status === 'active'),
    [bundles]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedPrice = Number(estimatedPrice);
    const parsedTarget = targetPrice.trim() ? Number(targetPrice) : null;

    const validation = validateWishlistItemInput({
      name,
      estimatedPrice: parsedPrice,
      targetPrice: parsedTarget,
      priority,
      currency,
      coolingOffHours,
      productUrl: productUrl.trim() || undefined,
    });

    if (!validation.valid) {
      setError(validation.error);
      return;
    }

    try {
      await onSubmit({
        name: name.trim(),
        estimatedPrice: parsedPrice,
        currency,
        targetPrice: parsedTarget,
        category,
        priority,
        walletId: walletId || null,
        goalId: goalId || null,
        contextId: contextId || null,
        bundleId: bundleId || null,
        merchant: merchant.trim() || null,
        productUrl: productUrl.trim() || null,
        notes: notes.trim() || null,
        coolingOffHours,
        targetBuyDate: targetBuyDate || null,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Could not save wishlist item.');
    }
  };

  return (
    <MotionModal
      isOpen={isOpen}
      onClose={onClose}
      containerClassName="w-full max-w-2xl max-h-[90vh] overflow-y-auto ts-scrollbar bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl p-5 sm:p-6"
    >
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-100 dark:border-gray-800">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              {initialItem ? 'Edit Wishlist Item' : 'Add Wishlist Item'}
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Set a price watch target, cooling-off lock, and optional goal or project link.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close wishlist item modal"
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
          <div className="sm:col-span-6">
            <label htmlFor="wl-name" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Item Name *
            </label>
            <Input
              id="wl-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Standing Desk, Keychron K2..."
              required
            />
          </div>

          <div className="sm:col-span-4">
            <label htmlFor="wl-price" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Current Price *
            </label>
            <Input
              id="wl-price"
              type="number"
              step="0.01"
              min="0.01"
              value={estimatedPrice}
              onChange={(e) => setEstimatedPrice(e.target.value)}
              placeholder="0.00"
              className="font-mono tabular-nums"
              required
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="wl-currency" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Currency
            </label>
            <Select id="wl-currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="MAD">MAD</option>
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label htmlFor="wl-target-price" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Target Watch Price
            </label>
            <Input
              id="wl-target-price"
              type="number"
              step="0.01"
              min="0.01"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              placeholder="Optional buy-below price"
              className="font-mono tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="wl-priority" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Priority
            </label>
            <Select
              id="wl-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as WishlistPriority)}
            >
              {PRIORITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="wl-category" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Expense Category
            </label>
            <Select id="wl-category" value={category} onChange={(e) => setCategory(e.target.value)}>
              {expenseCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {/* Cooling-Off Lock Selector */}
        <div>
          <span className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
            Impulse Cooling-Off Lock
          </span>
          <div className="grid grid-cols-4 gap-2">
            {COOLING_OFF_PRESETS.map((preset) => {
              const active = coolingOffHours === preset.hours;
              return (
                <button
                  key={preset.hours}
                  type="button"
                  onClick={() => setCoolingOffHours(preset.hours)}
                  className={`h-9 px-3 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
            Locks the 1-Tap purchase button until the timer expires (can still be manually overridden with confirmation).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="wl-wallet" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Preferred Payment Wallet
            </label>
            <Select id="wl-wallet" value={walletId} onChange={(e) => setWalletId(e.target.value)}>
              <option value="">Default Liquid Wallet</option>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.type})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="wl-goal" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Link Savings Goal / Pocket
            </label>
            <Select id="wl-goal" value={goalId} onChange={(e) => setGoalId(e.target.value)}>
              <option value="">No Goal Linked</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({Number(g.currentAmount || 0).toLocaleString()} /{' '}
                  {Number(g.targetAmount || 0).toLocaleString()} MAD)
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="wl-context" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Link Financial Context / Project
            </label>
            <Select id="wl-context" value={contextId} onChange={(e) => setContextId(e.target.value)}>
              <option value="">No Context Linked</option>
              {contexts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.type})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="wl-bundle" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Shopping Bundle
            </label>
            <Select id="wl-bundle" value={bundleId} onChange={(e) => setBundleId(e.target.value)}>
              <option value="">Individual Item (No Bundle)</option>
              {activeBundles.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label htmlFor="wl-merchant" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Merchant / Store
            </label>
            <Input
              id="wl-merchant"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="e.g. Amazon, IKEA, Jumia"
            />
          </div>

          <div>
            <label htmlFor="wl-url" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Product URL
            </label>
            <Input
              id="wl-url"
              type="url"
              value={productUrl}
              onChange={(e) => setProductUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>

          <div>
            <label htmlFor="wl-date" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Target Buy Date
            </label>
            <Input
              id="wl-date"
              type="date"
              value={targetBuyDate}
              onChange={(e) => setTargetBuyDate(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label htmlFor="wl-notes" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
            Notes & Rationale
          </label>
          <textarea
            id="wl-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Specs, promo codes, why you want this..."
            className="flex w-full rounded-md border border-gray-200 dark:border-gray-700 bg-transparent dark:bg-gray-800 dark:text-white px-3 py-2 text-sm shadow-sm placeholder:text-gray-500 dark:placeholder:text-gray-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-950 dark:focus-visible:ring-gray-300"
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100 dark:border-gray-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? 'Saving...' : initialItem ? 'Save Changes' : 'Add to Wishlist'}
          </Button>
        </div>
      </form>
    </MotionModal>
  );
};

export const WishlistPurchaseModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  item: WishlistItem | null;
  wallets: Wallet[];
  goals: Goal[];
  contexts: FinancialContext[];
  budgets: CategoryBudget[];
  transactions: Transaction[];
  payrolls?: Payroll[];
  kpis: KPI | null;
  isSaving: boolean;
  onConfirm: (payload: {
    actualPrice: number;
    walletId: string;
    transactionDate: string;
    category: string;
    contextId: string | null;
    notes: string;
  }) => Promise<void>;
}> = ({
  isOpen,
  onClose,
  item,
  wallets,
  goals,
  contexts,
  budgets,
  transactions,
  payrolls = [],
  kpis,
  isSaving,
  onConfirm,
}) => {
  const [actualPrice, setActualPrice] = useState('');
  const [walletId, setWalletId] = useState('');
  const [transactionDate, setTransactionDate] = useState('');
  const [category, setCategory] = useState<string>('🛠️ Home, Tech & Equipment');
  const [contextId, setContextId] = useState('');
  const [notes, setNotes] = useState('');
  const [overrideLock, setOverrideLock] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !item) return;
    setError(null);
    setOverrideLock(false);
    setActualPrice(String(item.estimatedPriceMad || item.estimatedPrice || ''));
    const fallbackWallet =
      wallets.find((w) => w.id === item.walletId)?.id ||
      wallets.find((w) => w.isMain)?.id ||
      wallets[0]?.id ||
      '';
    setWalletId(fallbackWallet);
    setTransactionDate(new Date().toISOString().slice(0, 10));
    setCategory(item.category || '🛠️ Home, Tech & Equipment');
    setContextId(item.contextId || '');
    setNotes(`Wishlist Purchase: ${item.name}${item.merchant ? ` (${item.merchant})` : ''}`);
  }, [isOpen, item, wallets]);

  const coolingEval = useMemo(
    () => (item ? evaluateCoolingOffStatus(item) : null),
    [item]
  );

  const linkedGoal = useMemo(
    () => (item?.goalId ? goals.find((g) => g.id === item.goalId) ?? null : null),
    [item, goals]
  );

  const liveAffordability = useMemo(() => {
    if (!item) return null;
    const priceNum = Number(actualPrice || item.estimatedPriceMad || item.estimatedPrice || 0);
    return evaluateWishlistAffordability({
      outlayMad: Number.isFinite(priceNum) && priceNum > 0 ? priceNum : 0,
      category,
      goal: linkedGoal,
      kpis,
      budgets,
      transactions,
      coolingOff: null,
      payrolls,
    });
  }, [item, actualPrice, category, linkedGoal, kpis, budgets, transactions, payrolls]);

  if (!item) return null;

  const isLocked = Boolean(coolingEval?.isLocked);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedPrice = Number(actualPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setError('Final paid price must be greater than zero.');
      return;
    }
    if (!walletId) {
      setError('Please select a payment wallet.');
      return;
    }
    if (isLocked && !overrideLock) {
      setError('Please confirm cooling-off override before completing purchase.');
      return;
    }

    try {
      await onConfirm({
        actualPrice: parsedPrice,
        walletId,
        transactionDate: transactionDate || new Date().toISOString().slice(0, 10),
        category,
        contextId: contextId || null,
        notes: notes.trim(),
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to log purchase.');
    }
  };

  return (
    <MotionModal
      isOpen={isOpen}
      onClose={onClose}
      containerClassName="w-full max-w-xl max-h-[90vh] overflow-y-auto ts-scrollbar bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl p-5 sm:p-6"
    >
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-100 dark:border-gray-800">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              Complete Purchase & Log Expense
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">{item.name}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close purchase modal"
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Live Affordability Impact Strip */}
        {liveAffordability && (
          <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/50 p-3.5 space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-gray-500 dark:text-gray-400 block">Safe-to-Spend Now</span>
                <span className="font-mono tabular-nums font-semibold text-gray-900 dark:text-white">
                  {fmtMad(liveAffordability.beforeSafeToSpendMad)}
                </span>
              </div>
              <div>
                <span className="text-gray-500 dark:text-gray-400 block">After Purchase</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    liveAffordability.breachesEmergencyBuffer
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {fmtMad(liveAffordability.afterSafeToSpendWithGoalMad)}
                </span>
              </div>
              <div>
                <span className="text-gray-500 dark:text-gray-400 block">Daily Allowance</span>
                <span className="font-mono tabular-nums font-semibold text-gray-900 dark:text-white">
                  {liveAffordability.beforeDailyAllowanceMad.toFixed(0)} →{' '}
                  {liveAffordability.afterDailyAllowanceMad.toFixed(0)} MAD
                </span>
              </div>
            </div>
            {linkedGoal && (
              <p className="text-[11px] text-indigo-700 dark:text-indigo-300 pt-1 border-t border-gray-200/70 dark:border-gray-800">
                Linked goal <strong>{linkedGoal.name}</strong> earmarks{' '}
                <span className="font-mono tabular-nums">{fmtMad(liveAffordability.goalCoveredMad)}</span> of
                this purchase.
              </p>
            )}
            {liveAffordability.breachesEmergencyBuffer && (
              <p className="text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1.5 pt-1 border-t border-gray-200/70 dark:border-gray-800">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                This purchase exceeds your Safe-to-Spend and draws into your Emergency Buffer.
              </p>
            )}
          </div>
        )}

        {/* Cooling-Off Lock Warning */}
        {isLocked && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <Clock className="w-4 h-4 shrink-0" />
              <span>Cooling-Off Timer Active ({coolingEval?.remainingLabel})</span>
            </div>
            <label className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={overrideLock}
                onChange={(e) => setOverrideLock(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-indigo-600 focus:ring-indigo-500"
              />
              <span>I understand this item is still cooling off and want to log the purchase now.</span>
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="buy-price" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Final Paid Price (MAD) *
            </label>
            <Input
              id="buy-price"
              type="number"
              step="0.01"
              min="0.01"
              value={actualPrice}
              onChange={(e) => setActualPrice(e.target.value)}
              className="font-mono tabular-nums"
              required
            />
          </div>

          <div>
            <label htmlFor="buy-wallet" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Payment Wallet *
            </label>
            <Select id="buy-wallet" value={walletId} onChange={(e) => setWalletId(e.target.value)} required>
              {wallets.length === 0 && <option value="">No wallets found</option>}
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.type})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="buy-date" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Purchase Date
            </label>
            <Input
              id="buy-date"
              type="date"
              value={transactionDate}
              onChange={(e) => setTransactionDate(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="buy-category" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Expense Category
            </label>
            <Select id="buy-category" value={category} onChange={(e) => setCategory(e.target.value)}>
              {expenseCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div>
          <label htmlFor="buy-context" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
            Financial Context / Project
          </label>
          <Select id="buy-context" value={contextId} onChange={(e) => setContextId(e.target.value)}>
            <option value="">No Context</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.type})
              </option>
            ))}
          </Select>
        </div>

        <div>
          <label htmlFor="buy-notes" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
            Transaction Notes
          </label>
          <Input
            id="buy-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Receipt / order notes"
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100 dark:border-gray-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSaving || (isLocked && !overrideLock)}>
            {isSaving ? 'Logging Expense...' : 'Confirm & Log Expense'}
          </Button>
        </div>
      </form>
    </MotionModal>
  );
};

export const WishlistPriceUpdateModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  item: WishlistItem | null;
  isSaving: boolean;
  onSubmit: (payload: { newPrice: number; targetPrice?: number | null; note?: string }) => Promise<void>;
}> = ({ isOpen, onClose, item, isSaving, onSubmit }) => {
  const [newPrice, setNewPrice] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !item) return;
    setError(null);
    setNewPrice(String(item.estimatedPrice));
    setTargetPrice(item.targetPrice !== null ? String(item.targetPrice) : '');
    setNote('');
  }, [isOpen, item]);

  const priceWatch = useMemo(() => (item ? evaluatePriceWatch(item) : null), [item]);
  const history = useMemo(
    () => (item ? [...parsePriceHistory(item.priceHistory)].reverse() : []),
    [item]
  );

  if (!item || !priceWatch) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedNew = Number(newPrice);
    if (!Number.isFinite(parsedNew) || parsedNew <= 0) {
      setError('New observed price must be greater than zero.');
      return;
    }
    const parsedTarget = targetPrice.trim() ? Number(targetPrice) : null;
    if (parsedTarget !== null && (!Number.isFinite(parsedTarget) || parsedTarget <= 0)) {
      setError('Target price must be a positive number.');
      return;
    }

    try {
      await onSubmit({
        newPrice: parsedNew,
        targetPrice: parsedTarget,
        note: note.trim() || undefined,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to record price update.');
    }
  };

  return (
    <MotionModal
      isOpen={isOpen}
      onClose={onClose}
      containerClassName="w-full max-w-lg max-h-[90vh] overflow-y-auto ts-scrollbar bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl p-5 sm:p-6"
    >
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-100 dark:border-gray-800">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
            {priceWatch.hasPriceDrop ? (
              <TrendingDown className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <TrendingUp className="w-5 h-5" />
            )}
          </div>
          <div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white">Price Watch</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">{item.name}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close price watch modal"
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2.5 mb-4 p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/50 text-xs">
        <div>
          <span className="text-gray-500 dark:text-gray-400 block">Initial</span>
          <span className="font-mono tabular-nums font-semibold text-gray-900 dark:text-white">
            {priceWatch.initialPrice.toLocaleString()} {item.currency}
          </span>
        </div>
        <div>
          <span className="text-gray-500 dark:text-gray-400 block">Lowest</span>
          <span className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
            {priceWatch.lowestObserved.toLocaleString()} {item.currency}
          </span>
        </div>
        <div>
          <span className="text-gray-500 dark:text-gray-400 block">Highest</span>
          <span className="font-mono tabular-nums font-semibold text-gray-900 dark:text-white">
            {priceWatch.highestObserved.toLocaleString()} {item.currency}
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="pw-new-price" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              New Observed Price ({item.currency}) *
            </label>
            <Input
              id="pw-new-price"
              type="number"
              step="0.01"
              min="0.01"
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
              className="font-mono tabular-nums"
              required
            />
          </div>

          <div>
            <label htmlFor="pw-target-price" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Target Price ({item.currency})
            </label>
            <Input
              id="pw-target-price"
              type="number"
              step="0.01"
              min="0.01"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              placeholder="Optional"
              className="font-mono tabular-nums"
            />
          </div>
        </div>

        <div>
          <label htmlFor="pw-note" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
            Price Note
          </label>
          <Input
            id="pw-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Flash sale, coupon applied..."
          />
        </div>

        {history.length > 0 && (
          <div className="pt-2 border-t border-gray-100 dark:border-gray-800">
            <h4 className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">
              Price History ({history.length})
            </h4>
            <div className="max-h-36 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800 rounded-lg border border-gray-200 dark:border-gray-800">
              {history.map((pt, idx) => (
                <div
                  key={`${pt.recordedAt}-${idx}`}
                  className="flex items-center justify-between px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono tabular-nums font-medium text-gray-900 dark:text-white">
                      {pt.price.toLocaleString()} {item.currency}
                    </span>
                    {pt.note && (
                      <span className="ml-2 text-gray-500 dark:text-gray-400 truncate">· {pt.note}</span>
                    )}
                  </div>
                  <span className="text-[11px] font-mono text-gray-400 shrink-0">
                    {new Date(pt.recordedAt).toLocaleDateString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100 dark:border-gray-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? 'Updating...' : 'Save Price Update'}
          </Button>
        </div>
      </form>
    </MotionModal>
  );
};

export const WishlistBundleFormModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  initialBundle?: WishlistBundle | null;
  activeItems: WishlistItem[];
  contexts: FinancialContext[];
  preselectedItemIds?: string[];
  isSaving: boolean;
  onSubmit: (payload: {
    name: string;
    description: string | null;
    contextId: string | null;
    targetDate: string | null;
    itemIds: string[];
  }) => Promise<void>;
}> = ({
  isOpen,
  onClose,
  initialBundle,
  activeItems,
  contexts,
  preselectedItemIds,
  isSaving,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [contextId, setContextId] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialBundle) {
      setName(initialBundle.name);
      setDescription(initialBundle.description || '');
      setContextId(initialBundle.contextId || '');
      setTargetDate(initialBundle.targetDate ? initialBundle.targetDate.slice(0, 10) : '');
      setSelectedIds(
        activeItems.filter((item) => item.bundleId === initialBundle.id).map((item) => item.id)
      );
    } else {
      setName('');
      setDescription('');
      setContextId('');
      setTargetDate('');
      setSelectedIds(preselectedItemIds || []);
    }
  }, [isOpen, initialBundle, activeItems, preselectedItemIds]);

  const toggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectedTotalMad = useMemo(
    () =>
      activeItems
        .filter((item) => selectedIds.includes(item.id))
        .reduce((sum, item) => sum + Number(item.estimatedPriceMad || item.estimatedPrice || 0), 0),
    [activeItems, selectedIds]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const validation = validateWishlistBundleInput({ name });
    if (!validation.valid) {
      setError(validation.error);
      return;
    }

    try {
      await onSubmit({
        name: name.trim(),
        description: description.trim() || null,
        contextId: contextId || null,
        targetDate: targetDate || null,
        itemIds: selectedIds,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save shopping bundle.');
    }
  };

  return (
    <MotionModal
      isOpen={isOpen}
      onClose={onClose}
      containerClassName="w-full max-w-xl max-h-[90vh] overflow-y-auto ts-scrollbar bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl p-5 sm:p-6"
    >
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-100 dark:border-gray-800">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              {initialBundle ? 'Edit Shopping Bundle' : 'New Shopping Bundle'}
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Group items for one combined Safe-to-Spend evaluation and trip checkout.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close bundle modal"
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label htmlFor="bun-name" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
            Bundle Name *
          </label>
          <Input
            id="bun-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Room Upgrade Trip, Back-to-Work Setup"
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="bun-context" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Linked Context / Project
            </label>
            <Select id="bun-context" value={contextId} onChange={(e) => setContextId(e.target.value)}>
              <option value="">No Context Linked</option>
              {contexts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.type})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="bun-date" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Target Shopping Date
            </label>
            <Input
              id="bun-date"
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label htmlFor="bun-desc" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
            Description
          </label>
          <Input
            id="bun-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional trip details or store plan"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-medium text-gray-700 dark:text-gray-300">
              Included Active Items ({selectedIds.length})
            </span>
            <span className="text-xs font-mono tabular-nums font-semibold text-gray-900 dark:text-white">
              {fmtMad(selectedTotalMad)}
            </span>
          </div>
          {activeItems.length === 0 ? (
            <p className="text-xs text-gray-500 dark:text-gray-400 p-3 rounded-lg border border-dashed border-gray-200 dark:border-gray-800">
              No active wishlist items yet. You can add items after creating this bundle.
            </p>
          ) : (
            <div className="max-h-48 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800 rounded-lg border border-gray-200 dark:border-gray-800">
              {activeItems.map((item) => {
                const checked = selectedIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    className="flex items-center justify-between px-3 py-2.5 text-xs hover:bg-gray-50 dark:hover:bg-gray-800/50 cursor-pointer gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleItem(item.id)}
                        className="rounded border-gray-300 dark:border-gray-600 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="font-medium text-gray-900 dark:text-white truncate">
                        {item.name}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-gray-600 dark:text-gray-300 shrink-0">
                      {fmtMad(Number(item.estimatedPriceMad || item.estimatedPrice || 0))}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100 dark:border-gray-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSaving}>
            {isSaving ? 'Saving...' : initialBundle ? 'Save Bundle' : 'Create Bundle'}
          </Button>
        </div>
      </form>
    </MotionModal>
  );
};

export const WishlistBundleCheckoutModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  bundle: WishlistBundle | null;
  items: WishlistItem[];
  wallets: Wallet[];
  goals: Goal[];
  budgets: CategoryBudget[];
  transactions: Transaction[];
  payrolls?: Payroll[];
  kpis: KPI | null;
  isSaving: boolean;
  onConfirm: (payload: {
    walletId: string;
    transactionDate: string;
    itemOverrides: Record<string, number>;
  }) => Promise<void>;
}> = ({
  isOpen,
  onClose,
  bundle,
  items,
  wallets,
  goals,
  budgets,
  transactions,
  payrolls = [],
  kpis,
  isSaving,
  onConfirm,
}) => {
  const [walletId, setWalletId] = useState('');
  const [transactionDate, setTransactionDate] = useState('');
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [overrideLock, setOverrideLock] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bundleEval = useMemo(
    () =>
      bundle
        ? evaluateWishlistBundle({
            bundle,
            items,
            kpis,
            budgets,
            transactions,
            goals,
            payrolls,
          })
        : null,
    [bundle, items, kpis, budgets, transactions, goals, payrolls]
  );

  useEffect(() => {
    if (!isOpen || !bundleEval) return;
    setError(null);
    setOverrideLock(false);
    setWalletId(wallets.find((w) => w.isMain)?.id || wallets[0]?.id || '');
    setTransactionDate(new Date().toISOString().slice(0, 10));
    const init: Record<string, string> = {};
    for (const item of bundleEval.activeItems) {
      init[item.id] = String(item.estimatedPriceMad || item.estimatedPrice || 0);
    }
    setOverrides(init);
  }, [isOpen, bundleEval, wallets]);

  if (!bundle || !bundleEval) return null;

  const totalFinalMad = bundleEval.activeItems.reduce((sum, item) => {
    const val = Number(overrides[item.id] ?? item.estimatedPriceMad ?? item.estimatedPrice ?? 0);
    return sum + (Number.isFinite(val) && val > 0 ? val : 0);
  }, 0);

  const hasLockedItems = bundleEval.lockedItemsCount > 0;
  const afterSafeWithGoal =
    (kpis?.safeToSpend ?? 0) -
    Math.max(0, totalFinalMad - bundleEval.affordability.goalCoveredMad);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!walletId) {
      setError('Please select a payment wallet.');
      return;
    }
    if (bundleEval.activeItems.length === 0) {
      setError('No active items remain in this bundle.');
      return;
    }
    if (hasLockedItems && !overrideLock) {
      setError('Please confirm cooling-off override for locked items in this bundle.');
      return;
    }

    const numericOverrides: Record<string, number> = {};
    for (const item of bundleEval.activeItems) {
      const val = Number(overrides[item.id]);
      if (!Number.isFinite(val) || val <= 0) {
        setError(`Enter a valid positive price for "${item.name}".`);
        return;
      }
      numericOverrides[item.id] = val;
    }

    try {
      await onConfirm({
        walletId,
        transactionDate: transactionDate || new Date().toISOString().slice(0, 10),
        itemOverrides: numericOverrides,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to checkout bundle.');
    }
  };

  return (
    <MotionModal
      isOpen={isOpen}
      onClose={onClose}
      containerClassName="w-full max-w-xl max-h-[90vh] overflow-y-auto ts-scrollbar bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl p-5 sm:p-6"
    >
      <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-100 dark:border-gray-800">
        <div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white">
            Checkout Bundle · {bundle.name}
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Logs each active item to your ledger and marks the bundle complete.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close bundle checkout modal"
          className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-3 gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/50 text-xs">
          <div>
            <span className="text-gray-500 dark:text-gray-400 block">Bundle Outlay</span>
            <span className="font-mono tabular-nums font-semibold text-gray-900 dark:text-white">
              {fmtMad(totalFinalMad)}
            </span>
          </div>
          <div>
            <span className="text-gray-500 dark:text-gray-400 block">Goal Earmarked</span>
            <span className="font-mono tabular-nums font-semibold text-indigo-600 dark:text-indigo-400">
              {fmtMad(bundleEval.affordability.goalCoveredMad)}
            </span>
          </div>
          <div>
            <span className="text-gray-500 dark:text-gray-400 block">After Safe-to-Spend</span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                afterSafeWithGoal < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {fmtMad(afterSafeWithGoal)}
            </span>
          </div>
        </div>

        {hasLockedItems && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                {bundleEval.lockedItemsCount} item
                {bundleEval.lockedItemsCount === 1 ? ' is' : 's are'} still cooling off
              </span>
            </div>
            <label className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={overrideLock}
                onChange={(e) => setOverrideLock(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Override cooling-off locks and purchase all bundle items now.</span>
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="bc-wallet" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Payment Wallet *
            </label>
            <Select id="bc-wallet" value={walletId} onChange={(e) => setWalletId(e.target.value)} required>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.type})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="bc-date" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
              Purchase Date
            </label>
            <Input
              id="bc-date"
              type="date"
              value={transactionDate}
              onChange={(e) => setTransactionDate(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-gray-700 dark:text-gray-300">
            Item Final Prices (MAD)
          </span>
          <div className="divide-y divide-gray-100 dark:divide-gray-800 rounded-lg border border-gray-200 dark:border-gray-800">
            {bundleEval.activeItems.map((item) => (
              <div key={item.id} className="flex items-center justify-between px-3 py-2 gap-3">
                <span className="text-xs font-medium text-gray-900 dark:text-white truncate">
                  {item.name}
                </span>
                <Input
                  aria-label={`Final price for ${item.name}`}
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={overrides[item.id] ?? ''}
                  onChange={(e) =>
                    setOverrides((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                  className="w-28 h-8 text-right font-mono tabular-nums"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100 dark:border-gray-800">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSaving || (hasLockedItems && !overrideLock)}>
            {isSaving ? 'Checking Out...' : `Checkout ${bundleEval.activeItems.length} Items`}
          </Button>
        </div>
      </form>
    </MotionModal>
  );
};
