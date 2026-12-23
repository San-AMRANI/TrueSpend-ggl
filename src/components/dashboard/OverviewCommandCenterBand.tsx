import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Clock,
  EyeOff,
  GripVertical,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Store,
  WalletCards,
  Zap,
} from 'lucide-react';
import { Card, CardContent } from '../ui/Card';
import { StatusBadge } from '../ui/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { getApiUrl } from '../../lib/capacitorBridge';
import { computeWalletForecast, type WalletForecastEventInput } from '../../features/forecasting/domain/walletForecastEngine';
import { buildMerchantIntelligenceSuite, type MerchantLedgerTx } from '../../features/merchants/domain/merchantAnalytics';
import {
  buildFinancialActionCenter,
  filterActiveActionItems,
  type ActionSnoozeMap,
  type FinancialActionItem,
} from '../../features/intelligence/domain/actionCenterEngine';
import type { TransactionTemplateRecord } from '../../features/templates/domain/transactionTemplates';
import {
  DEFAULT_COMMAND_CENTER_CARD_ORDER,
  type CommandCenterCardId,
} from '../../features/dashboard/domain/overviewLayout';
import type {
  CategoryBudget,
  DashboardTab,
  Debt,
  KPI,
  Payroll,
  Subscription,
  Transaction,
  Wallet,
} from '../../types';

interface OverviewCommandCenterBandProps {
  kpis: KPI | null;
  transactions: Transaction[];
  debts: Debt[];
  budgets: CategoryBudget[];
  subscriptions: Subscription[];
  payrolls: Payroll[];
  currentFm?: { year: number; month: number; start?: Date | string; end?: Date | string } | null;
  pendingReviewCount?: number;
  isPrivacyMode: boolean;
  setActiveTab: (tab: DashboardTab) => void;
  openTransaction: (id: string) => void;
  openAccountsSection: (section: 'wallets' | 'review_inbox' | 'external_wealth_fx') => void;
  onUseTemplate?: (template: TransactionTemplateRecord) => void;
  onOpenTemplatesManager?: () => void;
  isCustomizingLayout?: boolean;
  spotlightCardOrder?: CommandCenterCardId[];
  onReorderSpotlightCards?: (fromId: CommandCenterCardId, toId: CommandCenterCardId) => void;
}

const SNOOZE_STORAGE_PREFIX = 'truespend_action_center_snooze_v1_';

function readSnoozeMap(userId: string): ActionSnoozeMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${SNOOZE_STORAGE_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSnoozeMap(userId: string, map: ActionSnoozeMap): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${SNOOZE_STORAGE_PREFIX}${userId}`, JSON.stringify(map));
  } catch {}
}

export const OverviewCommandCenterBand: React.FC<OverviewCommandCenterBandProps> = ({
  kpis,
  transactions = [],
  debts = [],
  budgets = [],
  subscriptions = [],
  payrolls = [],
  currentFm,
  pendingReviewCount = 0,
  isPrivacyMode,
  setActiveTab,
  openTransaction,
  openAccountsSection,
  onUseTemplate,
  onOpenTemplatesManager,
  isCustomizingLayout = false,
  spotlightCardOrder = [...DEFAULT_COMMAND_CENTER_CARD_ORDER],
  onReorderSpotlightCards,
}) => {
  const { user, token } = useAuth();
  const userScope = user?.id || 'default';

  const [snoozeMap, setSnoozeMap] = useState<ActionSnoozeMap>(() => readSnoozeMap(userScope));
  const [templates, setTemplates] = useState<TransactionTemplateRecord[]>([]);
  const [showAllActions, setShowAllActions] = useState(false);
  const [draggingCardId, setDraggingCardId] = useState<CommandCenterCardId | null>(null);
  const [dragOverCardId, setDragOverCardId] = useState<CommandCenterCardId | null>(null);

  useEffect(() => {
    setSnoozeMap(readSnoozeMap(userScope));
  }, [userScope]);

  // Fetch user's saved smart templates (lightweight)
  useEffect(() => {
    let active = true;
    if (!token) return;
    const loadTemplates = async () => {
      try {
        const res = await fetch(getApiUrl('/api/transaction-templates'), {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (active && Array.isArray(data?.templates)) {
          setTemplates(data.templates);
        }
      } catch {
        // Silent degrade if offline
      }
    };
    loadTemplates();
    const onUpdated = () => loadTemplates();
    window.addEventListener('truespend:templates-updated', onUpdated);
    return () => {
      active = false;
      window.removeEventListener('truespend:templates-updated', onUpdated);
    };
  }, [token]);

  const wallets: Wallet[] = useMemo(
    () => (Array.isArray(kpis?.accounts) ? kpis.accounts : []),
    [kpis]
  );

  // Build 30-day per-wallet forecast for Runway Snapshot + Action Center
  const walletForecast = useMemo(() => {
    if (wallets.length === 0) return null;
    const todayYmd = new Date().toISOString().slice(0, 10);
    const events: WalletForecastEventInput[] = [];

    for (const p of payrolls || []) {
      if (String(p.status).toLowerCase() !== 'expected') continue;
      const amt = Number.parseFloat(String(p.amount ?? '0')) || 0;
      if (amt <= 0) continue;
      events.push({
        id: `payroll:${p.id}`,
        eventType: 'payroll',
        sourceType: 'payroll',
        sourceId: p.id,
        date: String(p.scheduledFor).slice(0, 10),
        title: 'Expected Payroll',
        amountMad: amt,
        direction: 'inflow',
        layer: 'expected',
        sourceWalletId: p.walletId || wallets.find((w) => w.isMain)?.id || wallets[0]?.id || null,
        confirmed: false,
      });
    }

    for (const s of subscriptions || []) {
      if (String(s.status).toLowerCase() !== 'active' || !s.nextBillingDate) continue;
      const amt = Number.parseFloat(String(s.amount ?? '0')) || 0;
      if (amt <= 0) continue;
      events.push({
        id: `sub:${s.id}`,
        eventType: 'subscription',
        sourceType: 'subscription',
        sourceId: s.id,
        date: String(s.nextBillingDate).slice(0, 10),
        title: s.name || 'Subscription',
        amountMad: amt,
        direction: 'outflow',
        layer: 'scheduled',
        sourceWalletId: s.walletId || null,
        confirmed: true,
      });
    }

    for (const d of debts || []) {
      if (String(d.status).toLowerCase() !== 'pending' || !d.dueDate) continue;
      const rem = Number.parseFloat(String(d.remainingBalance ?? d.originalAmount ?? '0')) || 0;
      if (rem <= 0) continue;
      const isPayable = String(d.type).toLowerCase() === 'payable';
      events.push({
        id: `debt:${d.id}`,
        eventType: 'debt_installment',
        sourceType: 'debt',
        sourceId: d.id,
        date: String(d.dueDate).slice(0, 10),
        title: d.contactName || 'Debt Obligation',
        amountMad: rem,
        direction: isPayable ? 'outflow' : 'inflow',
        layer: 'scheduled',
        sourceWalletId: wallets.find((w) => w.isMain)?.id || wallets[0]?.id || null,
        confirmed: isPayable,
      });
    }

    return computeWalletForecast({
      asOfDate: todayYmd,
      horizonDays: 30,
      scenario: 'expected',
      wallets: wallets.map((w) => ({
        id: w.id,
        name: w.name,
        type: w.type,
        accountSubtype: w.accountSubtype || null,
        balance: Number.parseFloat(String(w.balance ?? '0')) || 0,
        currency: w.currency || 'MAD',
        isMain: Boolean(w.isMain),
      })),
      events,
    });
  }, [wallets, payrolls, subscriptions, debts]);

  // Build Merchant Intelligence Suite for Top Merchants Spotlight + Anomaly actions
  const merchantSuite = useMemo(() => {
    if (!transactions || transactions.length === 0) return null;
    const walletNames = new Map(wallets.map((w) => [w.id, w.name]));
    const ledgerTxs: MerchantLedgerTx[] = transactions.map((tx) => ({
      id: tx.id,
      type: tx.type,
      amount: Number.parseFloat(String(tx.amount ?? '0')) || 0,
      reimbursableAmount: Number.parseFloat(String(tx.reimbursableAmount ?? '0')) || 0,
      category: tx.category || '',
      notes: tx.notes || '',
      walletId: tx.walletId || null,
      walletName: tx.walletId ? walletNames.get(tx.walletId) || null : null,
      createdAt: tx.createdAt,
    }));
    return buildMerchantIntelligenceSuite(ledgerTxs, []);
  }, [transactions, wallets]);

  // Build prioritized Action Center items
  const allActionItems = useMemo(() => {
    const now = new Date();
    const safeYear = currentFm?.year ?? now.getFullYear();
    const safeMonth = currentFm?.month ?? now.getMonth() + 1;
    const rawStartMs =
      currentFm?.start instanceof Date
        ? currentFm.start.getTime()
        : currentFm?.start
        ? new Date(currentFm.start).getTime()
        : undefined;
    const rawEndMs =
      currentFm?.end instanceof Date
        ? currentFm.end.getTime()
        : currentFm?.end
        ? new Date(currentFm.end).getTime()
        : undefined;

    return buildFinancialActionCenter({
      currentYear: safeYear,
      currentMonth: safeMonth,
      cycleStartMs: typeof rawStartMs === 'number' && Number.isFinite(rawStartMs) ? rawStartMs : undefined,
      cycleEndMs: typeof rawEndMs === 'number' && Number.isFinite(rawEndMs) ? rawEndMs : undefined,
      wallets,
      transactions,
      payrolls,
      debts,
      budgets,
      walletForecast,
      merchantSuite,
      pendingReviewCount,
      maxItems: 10,
    });
  }, [
    currentFm,
    wallets,
    transactions,
    payrolls,
    debts,
    budgets,
    walletForecast,
    merchantSuite,
    pendingReviewCount,
  ]);

  const { active: activeActions, snoozedCount, dismissedCount } = useMemo(
    () => filterActiveActionItems(allActionItems, snoozeMap),
    [allActionItems, snoozeMap]
  );

  const handleSnooze = (id: string) => {
    const untilIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const next: ActionSnoozeMap = {
      ...snoozeMap,
      [id]: { state: 'snoozed', untilIso, updatedAt: new Date().toISOString() },
    };
    setSnoozeMap(next);
    writeSnoozeMap(userScope, next);
  };

  const handleDismiss = (id: string) => {
    const next: ActionSnoozeMap = {
      ...snoozeMap,
      [id]: { state: 'dismissed', untilIso: null, updatedAt: new Date().toISOString() },
    };
    setSnoozeMap(next);
    writeSnoozeMap(userScope, next);
  };

  const handleRestoreAll = () => {
    setSnoozeMap({});
    writeSnoozeMap(userScope, {});
  };

  const handleExecuteAction = (item: FinancialActionItem) => {
    if (item.transactionId) {
      openTransaction(item.transactionId);
      return;
    }
    if (item.accountsSection) {
      openAccountsSection(item.accountsSection);
      return;
    }
    setActiveTab(item.targetTab);
  };

  const topMerchants = useMemo(() => {
    if (!merchantSuite) return [];
    return [...merchantSuite.merchants]
      .filter((m) => m.netSpendMad > 0)
      .sort((a, b) => b.current30dNetMad - a.current30dNetMad || b.netSpendMad - a.netSpendMad)
      .slice(0, 4);
  }, [merchantSuite]);

  const topWallets = useMemo(() => {
    if (!walletForecast) return [];
    return [...walletForecast.wallets]
      .sort((a, b) => Number(b.shortfallWarning) - Number(a.shortfallWarning) || b.openingBalanceMad - a.openingBalanceMad)
      .slice(0, 4);
  }, [walletForecast]);

  const quickTemplates = useMemo(() => {
    return [...templates]
      .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || (b.usageCount || 0) - (a.usageCount || 0))
      .slice(0, 5);
  }, [templates]);

  const visibleActions = showAllActions ? activeActions : activeActions.slice(0, 3);
  const hiddenTotal = snoozedCount + dismissedCount;

  const severityBadgeStatus = (
    sev: FinancialActionItem['severity']
  ): 'negative' | 'warning' | 'info' | 'neutral' => {
    if (sev === 'critical') return 'negative';
    if (sev === 'high') return 'warning';
    if (sev === 'medium') return 'info';
    return 'neutral';
  };

  return (
    <section
      aria-label="Financial Command Center"
      className="space-y-4"
    >
      {/* Row 1: Unified Financial Action Center (Phase 9.4) */}
      <Card className="border-indigo-100/80 dark:border-indigo-900/40 bg-white dark:bg-gray-900/95">
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100 dark:border-gray-800">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-gray-900 dark:text-white tracking-tight">
                  Financial Action Center
                </h2>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  Prioritized next steps across wallets, payrolls, budgets, and merchants
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge
                status={
                  activeActions.some((a) => a.severity === 'critical')
                    ? 'negative'
                    : activeActions.length > 0
                    ? 'warning'
                    : 'positive'
                }
                showDot
              >
                {activeActions.length === 0
                  ? 'All Clear'
                  : `${activeActions.length} Priority Action${activeActions.length > 1 ? 's' : ''}`}
              </StatusBadge>
              {hiddenTotal > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreAll}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 hover:text-indigo-600 dark:text-gray-400 dark:hover:text-indigo-300 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Restore {hiddenTotal} hidden
                </button>
              )}
            </div>
          </div>

          {activeActions.length === 0 ? (
            <div className="py-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">No urgent financial actions right now</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Your wallet runways, budgets, payrolls, and review queues are all healthy.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('forecast')}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Explore 30-day Runway <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {visibleActions.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-gray-200/80 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-950/40 p-3 sm:p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-colors hover:border-indigo-300 dark:hover:border-indigo-800/80"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={severityBadgeStatus(item.severity)}>
                        {item.severity}
                      </StatusBadge>
                      <h3 className="text-xs sm:text-sm font-semibold text-gray-900 dark:text-white truncate">
                        {item.title}
                      </h3>
                      <span className="text-[10px] font-mono text-gray-500 dark:text-gray-400 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded px-1.5 py-0.5">
                        {item.effortLabel}
                      </span>
                    </div>
                    <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                      <span className="font-medium text-gray-800 dark:text-gray-200">Why: </span>
                      {isPrivacyMode
                        ? item.whyShown.replace(/\d[\d,.\s]*MAD/gi, '•••• MAD')
                        : item.whyShown}
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      <span className="font-medium">If ignored: </span>
                      {item.consequenceIfIgnored}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleExecuteAction(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <span>{item.actionLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSnooze(item.id)}
                      title="Snooze for 24 hours"
                      aria-label={`Snooze "${item.title}" for 24 hours`}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 text-[11px] font-medium transition-colors cursor-pointer"
                    >
                      <Clock className="h-3 w-3" />
                      <span>24h</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDismiss(item.id)}
                      title="Dismiss this item"
                      aria-label={`Dismiss "${item.title}"`}
                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-rose-600 dark:hover:text-rose-400 text-gray-500 dark:text-gray-400 text-[11px] font-medium transition-colors cursor-pointer"
                    >
                      <EyeOff className="h-3 w-3" />
                      <span>Dismiss</span>
                    </button>
                  </div>
                </div>
              ))}

              {activeActions.length > 3 && (
                <button
                  type="button"
                  onClick={() => setShowAllActions((v) => !v)}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  {showAllActions
                    ? 'Show fewer actions'
                    : `Show all ${activeActions.length} prioritized actions`}
                </button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Row 2: 3-Column Command Center Spotlights (Wallet Runway + Top Merchants + Quick Templates) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {spotlightCardOrder.map((cardId) => {
          const isCardDragging = draggingCardId === cardId;
          const isCardDragOver = dragOverCardId === cardId && draggingCardId !== cardId;

          const wrapCard = (content: React.ReactNode) => (
            <div
              key={cardId}
              data-spotlight-card={cardId}
              draggable={isCustomizingLayout}
              onDragStart={(e) => {
                if (!isCustomizingLayout) return;
                e.stopPropagation();
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', `cc:${cardId}`);
                setDraggingCardId(cardId);
              }}
              onDragOver={(e) => {
                if (!isCustomizingLayout || !draggingCardId) return;
                e.preventDefault();
                e.stopPropagation();
                if (dragOverCardId !== cardId) setDragOverCardId(cardId);
              }}
              onDrop={(e) => {
                if (!isCustomizingLayout || !draggingCardId) return;
                e.preventDefault();
                e.stopPropagation();
                if (draggingCardId !== cardId) {
                  onReorderSpotlightCards?.(draggingCardId, cardId);
                }
                setDraggingCardId(null);
                setDragOverCardId(null);
              }}
              onDragEnd={(e) => {
                e.stopPropagation();
                setDraggingCardId(null);
                setDragOverCardId(null);
              }}
              className={`min-w-0 h-full rounded-xl transition-all ${
                isCustomizingLayout ? 'cursor-grab active:cursor-grabbing' : ''
              } ${isCardDragOver ? 'ring-2 ring-indigo-500 scale-[1.01]' : ''} ${
                isCardDragging ? 'opacity-45' : ''
              }`}
            >
              {content}
            </div>
          );

          if (cardId === 'wallet_runway') {
            return wrapCard(
              <Card className="min-w-0 h-full">
                <CardContent className="p-4 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                        {isCustomizingLayout && (
                          <GripVertical className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                        )}
                        <WalletCards className="h-3.5 w-3.5 text-indigo-500" />
                        Wallet Runway (30d)
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('forecast')}
                        className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        Full Forecast →
                      </button>
                    </div>

                    {topWallets.length === 0 ? (
                      <p className="text-xs text-gray-500 dark:text-gray-400 py-3">
                        Add a wallet to track per-account 30-day projected balances and shortfall alerts.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {topWallets.map((w) => (
                          <div
                            key={w.walletId}
                            className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                                  {w.walletName}
                                </span>
                                {w.shortfallWarning && (
                                  <ShieldAlert
                                    className="h-3.5 w-3.5 text-rose-500 shrink-0"
                                    aria-label="Shortfall risk"
                                  />
                                )}
                              </div>
                              <p className="text-[10px] text-gray-500 dark:text-gray-400">
                                {w.shortfallWarning
                                  ? `Lowest ${isPrivacyMode ? '••••' : `${w.lowestBalanceMad.toFixed(0)} MAD`} on ${w.lowestBalanceDate}`
                                  : `30d end ${isPrivacyMode ? '••••' : `${w.projectedEndBalanceMad.toFixed(0)} MAD`}`}
                              </p>
                            </div>
                            <span
                              className={`text-xs font-mono tabular-nums font-bold shrink-0 ${
                                w.shortfallWarning
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-gray-900 dark:text-gray-100'
                              }`}
                            >
                              {isPrivacyMode ? '••••' : `${w.openingBalanceMad.toFixed(0)} MAD`}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>,
            );
          }

          if (cardId === 'top_merchants') {
            return wrapCard(
              <Card className="min-w-0 h-full">
                <CardContent className="p-4 flex flex-col justify-between h-full">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                        {isCustomizingLayout && (
                          <GripVertical className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                        )}
                        <Store className="h-3.5 w-3.5 text-emerald-500" />
                        Top Merchants (30d)
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('analytics')}
                        className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        Merchant Intel →
                      </button>
                    </div>

                    {topMerchants.length === 0 ? (
                      <p className="text-xs text-gray-500 dark:text-gray-400 py-3">
                        Log expenses with merchant notes to unlock normalized merchant spend rankings.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {topMerchants.map((m) => (
                          <div
                            key={m.merchantKey}
                            className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                                  {m.canonicalName}
                                </span>
                                {m.recurring.isLikelyRecurring && (
                                  <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                                    Recurring
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                                {m.txCount} tx · {m.primaryCategory}
                              </p>
                            </div>
                            <span className="text-xs font-mono tabular-nums font-bold text-gray-900 dark:text-gray-100 shrink-0">
                              {isPrivacyMode
                                ? '••••'
                                : `${(m.current30dNetMad > 0 ? m.current30dNetMad : m.netSpendMad).toFixed(0)} MAD`}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>,
            );
          }

          return wrapCard(
            <Card className="min-w-0 h-full">
              <CardContent className="p-4 flex flex-col justify-between h-full">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                      {isCustomizingLayout && (
                        <GripVertical className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                      )}
                      <Zap className="h-3.5 w-3.5 text-amber-500" />
                      Quick Templates
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenTemplatesManager?.()}
                      className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Manage Templates →
                    </button>
                  </div>

                  {quickTemplates.length === 0 ? (
                    <div className="py-2 space-y-2.5">
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Save frequent expenses like coffee, transit, or rent as 1-click prefill templates.
                      </p>
                      <button
                        type="button"
                        onClick={() => onOpenTemplatesManager?.()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-xs font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer"
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                        Create Your First Template
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {quickTemplates.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => onUseTemplate?.(tpl)}
                          className="w-full flex items-center justify-between gap-2 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 px-2.5 py-2 text-left transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-gray-900 dark:text-white block truncate">
                              {tpl.name}
                            </span>
                            <span className="text-[10px] text-gray-500 dark:text-gray-400 block truncate">
                              {tpl.transactionType} · {tpl.category || tpl.notesTemplate || 'Quick prefill'}
                            </span>
                          </div>
                          <span className="text-xs font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
                            {tpl.defaultAmount && Number(tpl.defaultAmount) > 0
                              ? isPrivacyMode
                                ? '••••'
                                : `${Number(tpl.defaultAmount).toFixed(0)} MAD`
                              : 'Use →'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-3 pt-2 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
                  <span className="flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3 text-gray-400" />
                    Prefills form — always confirms before posting
                  </span>
                </div>
              </CardContent>
            </Card>,
          );
        })}
      </div>
    </section>
  );
};
