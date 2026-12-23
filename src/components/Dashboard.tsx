import React, { Suspense, lazy, startTransition, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useDashboardData } from '../hooks/useDashboardData';
import { DashboardNav } from './dashboard/DashboardNav';
import { OverviewTab } from './dashboard/OverviewTab';
import { FeatureUnavailableCard } from './dashboard/FeatureUnavailableCard';
import { PageTransition, MotionModal } from './ui/MotionPrimitives';
import { AnimatePresence, motion } from 'motion/react';
import { X, CheckCircle2, AlertCircle, Info, Calculator } from 'lucide-react';
import {
  FEATURE_METADATA,
  getTabRequiredFeature,
  isTabAvailableForUser,
} from '../lib/entitlements';
import { getApiUrl } from '../lib/capacitorBridge';
import type { ParsedQuickLog } from '../lib/quickLogParser';
import type { TransactionTemplateRecord } from '../features/templates/domain/transactionTemplates';
import type { DashboardTab, WalletsWorkbenchSection } from '../types';

const TactileSmartCalculator = lazy(() =>
  import('./dashboard/TactileSmartCalculator').then((m) => ({ default: m.TactileSmartCalculator }))
);
const TransactionTemplatesManagerModal = lazy(() =>
  import('./dashboard/TransactionTemplatesManagerModal').then((m) => ({
    default: m.TransactionTemplatesManagerModal,
  }))
);
const TransactionForm = lazy(() => import('./TransactionForm'));
const CommandPalette = lazy(() =>
  import('./CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const SmartNotificationCenter = lazy(() =>
  import('./dashboard/SmartNotificationCenter').then((m) => ({ default: m.SmartNotificationCenter }))
);
const OnboardingFlow = lazy(() =>
  import('./onboarding/OnboardingFlow').then((m) => ({ default: m.OnboardingFlow }))
);
const SpexCompanionPet = lazy(() =>
  import('./common/SpexCompanionPet').then((m) => ({ default: m.SpexCompanionPet }))
);
const AndroidUpdatePrompt = lazy(() =>
  import('./common/AndroidUpdatePrompt').then((m) => ({ default: m.AndroidUpdatePrompt }))
);

const TransactionsTab = lazy(() =>
  import('./dashboard/TransactionsTab').then((m) => ({ default: m.TransactionsTab }))
);
const DebtsTab = lazy(() =>
  import('./dashboard/DebtsTab').then((m) => ({ default: m.DebtsTab }))
);
const AnalyticsTab = lazy(() =>
  import('./dashboard/AnalyticsTab').then((m) => ({ default: m.AnalyticsTab }))
);
const SettingsTab = lazy(() =>
  import('./dashboard/SettingsTab').then((m) => ({ default: m.SettingsTab }))
);
const BudgetsTab = lazy(() =>
  import('./dashboard/BudgetsTab').then((m) => ({ default: m.BudgetsTab }))
);
const GoalsTab = lazy(() =>
  import('./dashboard/GoalsTab').then((m) => ({ default: m.GoalsTab }))
);
const WishlistTab = lazy(() =>
  import('./dashboard/wishlist/WishlistTab').then((m) => ({ default: m.WishlistTab }))
);
const SubscriptionsTab = lazy(() =>
  import('./dashboard/SubscriptionsTab').then((m) => ({ default: m.SubscriptionsTab }))
);
const FinancialCalendarTab = lazy(() =>
  import('./dashboard/FinancialCalendarTab').then((m) => ({ default: m.FinancialCalendarTab }))
);
const ReportsTab = lazy(() =>
  import('./dashboard/ReportsTab').then((m) => ({ default: m.ReportsTab }))
);
const ContextsTab = lazy(() =>
  import('./dashboard/ContextsTab').then((m) => ({ default: m.ContextsTab }))
);
const UsersAndRolesSection = lazy(() =>
  import('./dashboard/UsersAndRolesSection').then((m) => ({ default: m.UsersAndRolesSection }))
);
const PredictiveForecastTab = lazy(() =>
  import('./dashboard/PredictiveForecastTab').then((m) => ({ default: m.PredictiveForecastTab }))
);
const InvestmentsTab = lazy(() =>
  import('./dashboard/InvestmentsTab').then((m) => ({ default: m.InvestmentsTab }))
);
const CalculatorsHubTab = lazy(() =>
  import('./dashboard/CalculatorsHubTab').then((m) => ({ default: m.CalculatorsHubTab }))
);
const WalletsManager = lazy(() =>
  import('./dashboard/WalletsManager').then((m) => ({ default: m.WalletsManager }))
);
const AIChat = lazy(() =>
  import('./AIChat').then((m) => ({ default: m.AIChat }))
);

function TabLoadingSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 bg-gray-200 dark:bg-gray-800 rounded-xl" />
        ))}
      </div>
      <div className="h-80 bg-gray-200 dark:bg-gray-800 rounded-xl" />
    </div>
  );
}

interface DashboardProps {
  onTabChange?: (tab: DashboardTab) => void;
  activeTab?: DashboardTab;
}

export default function Dashboard({ onTabChange, activeTab: propActiveTab }: DashboardProps = {}) {
  const { token, user, onboarding, refreshUserProfile, refreshOnboarding } = useAuth();
  const tier = user?.experienceTier;
  const {
    kpis,
    transactions,
    debts,
    payrolls,
    budgets,
    loading,
    isSaving,
    isExporting,
    isImporting,
    analyticsMonth,
    setAnalyticsMonth,
    activeTab,
    setActiveTab: setActiveTabRaw,
    whatIfAmount,
    setWhatIfAmount,
    selectedTransactionId,
    setSelectedTransactionId,
    fetchData,
    handleSettleDebt,
    handleForgiveDebt,
    handleDeleteDebt,
    handleEditDebt,
    handleDeleteTransaction,
    handleSaveCategoryBudget,
    handleSaveCategoryBudgetsBatch,
    handleCopyPreviousMonthBudgets,
    handleClearCategoryBudgetsMonth,
    handleDeleteCategoryBudget,
    openTransaction,
    handleSaveSettings,
    handleCreatePayroll,
    handleUpdatePayroll,
    handleDeletePayroll,
    handleExportSql,
    handleImportSql,
    handleCreateWallet,
    handleUpdateWallet,
    handleDeleteWallet,
    contexts,
    goals,
    subscriptions,
    wishlistItems,
    wishlistBundles,
    investmentsData,
    operationalRadar,
    transactionsWindow,
    isHydratingHistory,
    isHydratingInvestments,
    isHydratingRadar,
    ensureRadarLoaded,
    handleCreateGoal,
    handleUpdateGoal,
    handleContributeToGoal,
    handleWithdrawFromGoal,
    handleDeleteGoal,
    handleCreateWishlistItem,
    handleUpdateWishlistItem,
    handleRecordWishlistPrice,
    handlePurchaseWishlistItem,
    handleArchiveWishlistItem,
    handleRestoreWishlistItem,
    handleDeleteWishlistItem,
    handleCreateWishlistBundle,
    handleUpdateWishlistBundle,
    handlePurchaseWishlistBundle,
    handleDeleteWishlistBundle,
    handleCreateSubscription,
    handleUpdateSubscription,
    handleDeleteSubscription,
    handlePaySubscription,
    handleChangeSubscriptionPlan,
    handleDetectSubscriptions,
    handleUpsertStockPosition,
    handleUpdateStockPosition,
    handleDeleteStockPosition,
    handleExecuteStockOrder,
    handleDeleteStockOrder,
    handleExecutePaydayAllocation,
    handleFundInvestmentWallet,
    handleSearchStocks,
    handleRefreshInvestments,
    handleSyncBinanceWallet,
    handleLogWalletCapitalTransfer,
    handleFetchBinanceTrades,
    handleFetchBinanceHistory,
    handleCreateContext,
    handleUpdateContext,
    handleDeleteContext,
    handleLinkTransactionsToContext,
    userSettings,
    notifications,
  } = useDashboardData(token, tier);

  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] = useState(false);
  const [quickTxModalType, setQuickTxModalType] = useState<'Expense' | 'Income' | 'Transfer' | null>(null);
  const [quickTxTemplate, setQuickTxTemplate] = useState<TransactionTemplateRecord | null>(null);
  const [isTemplatesManagerOpen, setIsTemplatesManagerOpen] = useState(false);
  const [isSmartCalcModalOpen, setIsSmartCalcModalOpen] = useState(false);
  const [isWalletsModalOpen, setIsWalletsModalOpen] = useState(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [isPetReady, setIsPetReady] = useState(false);
  const hasAutoOpenedWizard = React.useRef(false);
  const [accountsSection, setAccountsSection] = useState<WalletsWorkbenchSection>('wallets');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const setActiveTab = (tab: DashboardTab) => {
    startTransition(() => {
      setActiveTabRaw(tab);
      onTabChange?.(tab);
    });
  };

  useEffect(() => {
    if (propActiveTab && propActiveTab !== activeTab) {
      startTransition(() => {
        setActiveTabRaw(propActiveTab);
      });
    }
  }, [propActiveTab]);

  // Defer SPEX companion hydration until Frame-1 KPIs settle and browser reaches idle
  useEffect(() => {
    if (loading || !kpis || isPetReady) return;
    let cancelled = false;
    const activatePet = () => {
      if (!cancelled) setIsPetReady(true);
    };
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(activatePet, { timeout: 1800 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(activatePet, 900);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loading, kpis, isPetReady]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('truespend:unreadNotificationsCount', {
        detail: notifications.unreadCount,
      })
    );
  }, [notifications.unreadCount]);

  useEffect(() => {
    const pendingCount = Array.isArray(operationalRadar?.pendingReviews)
      ? operationalRadar.pendingReviews.length
      : 0;
    window.dispatchEvent(
      new CustomEvent('truespend:pendingReviewCount', {
        detail: pendingCount,
      })
    );
  }, [operationalRadar?.pendingReviews]);

  useEffect(() => {
    const handleSetTab = (e: any) => {
      delete (window as any).__truespendPendingWidgetAction;
      setActiveTab(e.detail);
    };
    const handleOpenAccountsSection = (e: any) => {
      const section: WalletsWorkbenchSection = e.detail || 'wallets';
      setAccountsSection(section);
      setIsWalletsModalOpen(false);
      setActiveTab('accounts');
    };
    const handleOpenCommandPalette = () => {
      setIsCommandPaletteOpen(true);
    };
    const handleOpenNotifications = () => {
      setIsNotificationCenterOpen((prev) => !prev);
    };
    const handleOpenQuickTransaction = (e: any) => {
      delete (window as any).__truespendPendingWidgetAction;
      const txType = e?.detail === 'Income' || e?.detail === 'Transfer' ? e.detail : 'Expense';
      setQuickTxTemplate(null);
      setQuickTxModalType(txType);
    };
    const handleOpenTemplatesManager = () => {
      setIsTemplatesManagerOpen(true);
    };
    const handleOpenSmartCalculator = () => {
      setIsSmartCalcModalOpen(true);
    };
    const handleToast = (e: any) => {
      if (e.detail?.message) {
        setToast({
          message: e.detail.message,
          type: e.detail.type || 'info',
        });
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        setQuickTxModalType(null);
        setQuickTxTemplate(null);
        setIsTemplatesManagerOpen(false);
        setIsSmartCalcModalOpen(false);
        setIsNotificationCenterOpen(false);
        setIsWalletsModalOpen(false);
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (!isTyping && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setQuickTxModalType('Expense');
      }
    };

    const handleOpenOnboarding = () => {
      setIsOnboardingOpen(true);
    };
    const handleTierChanged = () => {
      fetchData();
      refreshOnboarding();
    };
    window.addEventListener('truespend:setTab', handleSetTab);
    window.addEventListener('truespend:openAccountsSection', handleOpenAccountsSection);
    window.addEventListener('truespend:openCommandPalette', handleOpenCommandPalette);
    window.addEventListener('truespend:openNotifications', handleOpenNotifications);
    window.addEventListener('truespend:openQuickTransaction', handleOpenQuickTransaction);
    window.addEventListener('truespend:openTemplatesManager', handleOpenTemplatesManager);
    window.addEventListener('truespend:openSmartCalculator', handleOpenSmartCalculator);
    window.addEventListener('truespend:openOnboarding', handleOpenOnboarding);
    window.addEventListener('truespend:tier-changed', handleTierChanged);
    window.addEventListener('truespend:toast', handleToast);
    window.addEventListener('keydown', handleKeyDown);

    void import('../lib/androidWidgets')
      .then(({ consumeBufferedWidgetAction, dispatchWidgetAction }) => {
        const pending = consumeBufferedWidgetAction();
        if (pending) dispatchWidgetAction(pending);
      })
      .catch(() => {});
    return () => {
      window.removeEventListener('truespend:setTab', handleSetTab);
      window.removeEventListener('truespend:openAccountsSection', handleOpenAccountsSection);
      window.removeEventListener('truespend:openCommandPalette', handleOpenCommandPalette);
      window.removeEventListener('truespend:openNotifications', handleOpenNotifications);
      window.removeEventListener('truespend:openQuickTransaction', handleOpenQuickTransaction);
      window.removeEventListener('truespend:openTemplatesManager', handleOpenTemplatesManager);
      window.removeEventListener('truespend:openSmartCalculator', handleOpenSmartCalculator);
      window.removeEventListener('truespend:openOnboarding', handleOpenOnboarding);
      window.removeEventListener('truespend:tier-changed', handleTierChanged);
      window.removeEventListener('truespend:toast', handleToast);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!hasAutoOpenedWizard.current && onboarding?.shouldShowWizard && user?.emailVerified !== false) {
      hasAutoOpenedWizard.current = true;
      setIsOnboardingOpen(true);
    }
  }, [onboarding?.shouldShowWizard, user?.emailVerified]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  return (
    <div className={activeTab === 'chat' ? 'relative flex-1 min-h-0 flex flex-col' : 'space-y-8 relative'}>
      <DashboardNav activeTab={activeTab} setActiveTab={setActiveTab} />

      {/* Global Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key="global-toast"
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="fixed bottom-20 md:bottom-6 right-4 z-[90] flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl border backdrop-blur-md bg-gray-900/95 dark:bg-gray-800/95 text-white border-gray-700/80 max-w-sm"
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            ) : toast.type === 'error' ? (
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
            ) : (
              <Info className="h-4 w-4 text-indigo-400 shrink-0" />
            )}
            <span className="text-xs font-medium leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="ml-auto p-1 rounded-lg text-gray-400 hover:text-white hover:bg-gray-700/60 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {loading && !kpis ? (
        <div className="space-y-6 animate-pulse">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-32 bg-gray-200 dark:bg-gray-800 rounded-xl" />
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2 h-96 bg-gray-200 dark:bg-gray-800 rounded-xl" />
            <div className="h-96 bg-gray-200 dark:bg-gray-800 rounded-xl" />
          </div>
        </div>
      ) : (
        <Suspense fallback={<TabLoadingSkeleton />}>
          <PageTransition
            pageKey={activeTab}
            className={activeTab === 'chat' ? 'flex-1 min-h-0 flex flex-col' : ''}
          >
            {!isTabAvailableForUser(activeTab, tier, user?.role) ? (
              (() => {
                const reqFeature = getTabRequiredFeature(activeTab);
                const meta = reqFeature ? FEATURE_METADATA[reqFeature] : null;
                return (
                  <FeatureUnavailableCard
                    title={meta?.title || 'Advanced Experience Tool'}
                    description={
                      meta?.description ||
                      'This workspace view is included in TrueSpend Advanced Mode.'
                    }
                    targetTab={activeTab}
                    onReturnOverview={() => setActiveTab('overview')}
                    onSwitched={() => {
                      fetchData();
                    }}
                  />
                );
              })()
            ) : (
              <>
            {activeTab === 'overview' && (
            <OverviewTab
              kpis={kpis}
              transactions={transactions}
              debts={debts}
              budgets={budgets}
              goals={goals}
              subscriptions={subscriptions}
              contexts={contexts}
              investmentsData={investmentsData}
              initialOperationalRadar={operationalRadar}
              isHydratingRadar={isHydratingRadar}
              isHydratingInvestments={isHydratingInvestments}
              onEnsureRadarLoaded={ensureRadarLoaded}
              setActiveTab={setActiveTab}
              openTransaction={openTransaction}
              handleSettle={handleSettleDebt}
              payrolls={payrolls}
              handleCreateWallet={handleCreateWallet}
              handleUpdateWallet={handleUpdateWallet}
              handleDeleteWallet={handleDeleteWallet}
              onDataChange={fetchData}
              onOpenQuickTransaction={(type) => {
                setQuickTxTemplate(null);
                setQuickTxModalType(type);
              }}
              onUseTemplate={(template) => {
                setQuickTxTemplate(template);
                setQuickTxModalType(template.transactionType);
              }}
              onOpenTemplatesManager={() => setIsTemplatesManagerOpen(true)}
              onOpenSmartCalculator={() => setIsSmartCalcModalOpen(true)}
              onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
            />
          )}

          {activeTab === 'accounts' && (
            <WalletsManager
              wallets={kpis?.accounts || []}
              subscriptions={subscriptions}
              debts={debts}
              transactions={transactions}
              payrolls={payrolls}
              investmentsData={investmentsData}
              initialSection={accountsSection}
              onSectionChange={setAccountsSection}
              onOpenInvestments={() => setActiveTab('investments')}
              onPaySubscription={handlePaySubscription}
              onCreateWallet={handleCreateWallet}
              onUpdateWallet={handleUpdateWallet}
              onDeleteWallet={handleDeleteWallet}
              onRefresh={fetchData}
            />
          )}

          {activeTab === 'calculators' && (
            <CalculatorsHubTab
              kpis={kpis}
              amount={whatIfAmount}
              setAmount={setWhatIfAmount}
              transactions={transactions}
              payrolls={payrolls}
              debts={debts}
              budgets={budgets}
              goals={goals}
              userSettings={userSettings}
              onNavigateToTab={setActiveTab}
              onCreateGoal={handleCreateGoal}
              onSaveCategoryBudget={handleSaveCategoryBudget}
              onSaveSettings={handleSaveSettings}
            />
          )}

          {activeTab === 'investments' && (
            <InvestmentsTab
              investmentsData={investmentsData}
              wallets={kpis?.accounts || []}
              kpis={kpis}
              isSaving={isSaving}
              onUpsertPosition={handleUpsertStockPosition}
              onUpdatePosition={handleUpdateStockPosition}
              onDeletePosition={handleDeleteStockPosition}
              onExecuteOrder={handleExecuteStockOrder}
              onDeleteOrder={handleDeleteStockOrder}
              onExecutePaydayAllocation={handleExecutePaydayAllocation}
              onFundInvestmentWallet={handleFundInvestmentWallet}
              onSyncBinanceWallet={handleSyncBinanceWallet}
              onLogWalletCapitalTransfer={handleLogWalletCapitalTransfer}
              onFetchBinanceTrades={handleFetchBinanceTrades}
              onFetchBinanceHistory={handleFetchBinanceHistory}
              onRefreshInvestments={handleRefreshInvestments}
              onCreateWallet={handleCreateWallet}
              onSearchStocks={handleSearchStocks}
              onRefresh={fetchData}
              setActiveTab={setActiveTab}
            />
          )}

          {activeTab === 'transactions' && (
            <TransactionsTab
              transactions={transactions}
              wallets={kpis?.accounts || []}
              contexts={contexts}
              budgets={budgets}
              subscriptions={subscriptions}
              goals={goals}
              debts={debts}
              payrolls={payrolls}
              investmentsData={investmentsData}
              isHydratingHistory={isHydratingHistory}
              transactionsWindow={transactionsWindow}
              setActiveTab={setActiveTab}
              handleDeleteTx={handleDeleteTransaction}
              fetchData={fetchData}
              selectedTransactionId={selectedTransactionId}
              onSelectionHandled={() => setSelectedTransactionId(null)}
            />
          )}

          {activeTab === 'calendar' && (
            <FinancialCalendarTab
              transactions={transactions}
              debts={debts}
              payrolls={payrolls}
              budgets={budgets}
              goals={goals}
              kpis={kpis}
              subscriptions={subscriptions}
              wallets={kpis?.accounts || []}
              investmentsData={investmentsData}
              openTransaction={openTransaction}
              setActiveTab={setActiveTab}
              onCreatePayroll={handleCreatePayroll}
              onUpdatePayroll={handleUpdatePayroll}
              onDeletePayroll={handleDeletePayroll}
              onPaySubscription={handlePaySubscription}
              onDataChange={fetchData}
            />
          )}

          {activeTab === 'budgets' && (
            <BudgetsTab
              budgets={budgets}
              transactions={transactions}
              payrolls={payrolls}
              debts={debts}
              goals={goals}
              subscriptions={subscriptions}
              contexts={contexts}
              wallets={kpis?.accounts || []}
              investmentsData={investmentsData}
              onSaveBudget={handleSaveCategoryBudget}
              onSaveBudgetsBatch={handleSaveCategoryBudgetsBatch}
              onCopyPrevious={handleCopyPreviousMonthBudgets}
              onClearMonth={handleClearCategoryBudgetsMonth}
              onDeleteBudget={handleDeleteCategoryBudget}
              onContributeGoal={handleContributeToGoal}
              onFundInvestmentWallet={handleFundInvestmentWallet}
              onRefreshData={fetchData}
              setActiveTab={setActiveTab}
            />
          )}

          {activeTab === 'goals' && (
            <GoalsTab
              goals={goals}
              wallets={kpis?.accounts || []}
              budgets={budgets}
              transactions={transactions}
              setActiveTab={setActiveTab}
              onCreateGoal={handleCreateGoal}
              onUpdateGoal={handleUpdateGoal}
              onContributeGoal={handleContributeToGoal}
              onWithdrawGoal={handleWithdrawFromGoal}
              onDeleteGoal={handleDeleteGoal}
              onCreateWallet={handleCreateWallet}
            />
          )}

          {activeTab === 'wishlist' && (
            <WishlistTab
              wishlistItems={wishlistItems}
              wishlistBundles={wishlistBundles}
              kpis={kpis}
              goals={goals}
              budgets={budgets}
              transactions={transactions}
              contexts={contexts}
              isSaving={isSaving}
              setActiveTab={setActiveTab}
              openTransaction={openTransaction}
              onCreateItem={handleCreateWishlistItem}
              onUpdateItem={handleUpdateWishlistItem}
              onRecordPrice={handleRecordWishlistPrice}
              onPurchaseItem={handlePurchaseWishlistItem}
              onArchiveItem={handleArchiveWishlistItem}
              onRestoreItem={handleRestoreWishlistItem}
              onDeleteItem={handleDeleteWishlistItem}
              onCreateBundle={handleCreateWishlistBundle}
              onUpdateBundle={handleUpdateWishlistBundle}
              onPurchaseBundle={handlePurchaseWishlistBundle}
              onDeleteBundle={handleDeleteWishlistBundle}
              onToast={(message, type = 'success') => setToast({ message, type })}
            />
          )}

          {activeTab === 'subscriptions' && (
            <SubscriptionsTab
              subscriptions={subscriptions}
              wallets={kpis?.accounts || []}
              goals={goals}
              payrolls={payrolls}
              monthlySalary={kpis?.currentFinancialAmount || kpis?.monthlyIncome || kpis?.salary || 0}
              avgDailySpend={kpis?.avgDailySpend}
              onCreateSubscription={handleCreateSubscription}
              onUpdateSubscription={handleUpdateSubscription}
              onDeleteSubscription={handleDeleteSubscription}
              onPaySubscription={handlePaySubscription}
              onChangeSubscriptionPlan={handleChangeSubscriptionPlan}
              onDetectSubscriptions={handleDetectSubscriptions}
            />
          )}

          {activeTab === 'debts' && (
            <DebtsTab
              debts={debts}
              wallets={kpis?.accounts}
              budgets={budgets}
              fetchData={fetchData}
              handleSettle={handleSettleDebt}
              handleForgive={handleForgiveDebt}
              handleEditDebt={handleEditDebt}
              handleDeleteDebt={handleDeleteDebt}
              onSaveBudget={handleSaveCategoryBudget}
              setActiveTab={setActiveTab}
              openTransaction={openTransaction}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsTab
              kpis={kpis}
              transactions={transactions}
              payrolls={payrolls}
              debts={debts}
              budgets={budgets}
              goals={goals}
              subscriptions={subscriptions}
              investmentsData={investmentsData}
              analyticsMonth={analyticsMonth}
              setAnalyticsMonth={setAnalyticsMonth}
              wallets={kpis?.accounts || []}
              setActiveTab={setActiveTab}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsTab
              userSettings={userSettings}
              isSaving={isSaving}
              isExporting={isExporting}
              isImporting={isImporting}
              handleSaveSettings={handleSaveSettings}
              handleExportSql={handleExportSql}
              handleImportSql={handleImportSql}
              wallets={kpis?.accounts || []}
              goals={goals}
              subscriptions={subscriptions}
              debts={debts}
              transactions={transactions}
              payrolls={payrolls}
              investmentsData={investmentsData}
              setActiveTab={setActiveTab}
              handleCreateWallet={handleCreateWallet}
              handleUpdateWallet={handleUpdateWallet}
              handleDeleteWallet={handleDeleteWallet}
              notifications={notifications}
              onDataChange={fetchData}
            />
          )}

          {activeTab === 'users' && <UsersAndRolesSection />}

          {activeTab === 'forecast' && (
            <PredictiveForecastTab
              kpis={kpis}
              transactions={transactions}
              payrolls={payrolls}
              budgets={budgets}
              subscriptions={subscriptions}
              debts={debts}
              goals={goals}
              contexts={contexts}
              investmentsData={investmentsData}
              userSettings={userSettings}
              setActiveTab={setActiveTab}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsTab
              transactions={transactions}
              kpis={kpis}
              budgets={budgets}
              onDataChange={fetchData}
              onNavigateTab={setActiveTab}
            />
          )}

          {activeTab === 'contexts' && (
            <ContextsTab
              contexts={contexts}
              transactions={transactions}
              wishlistItems={wishlistItems}
              onOpenWishlist={() => setActiveTab('wishlist')}
              handleCreateContext={handleCreateContext}
              handleUpdateContext={handleUpdateContext}
              handleDeleteContext={handleDeleteContext}
              handleLinkTransactions={handleLinkTransactionsToContext}
            />
          )}

            {activeTab === 'chat' && (
              <AIChat
                onDataChange={fetchData}
                setActiveTab={setActiveTab}
                evidenceContext={{
                  transactionCount: transactions.length,
                  walletCount: kpis?.accounts?.length ?? 0,
                  budgetCount: budgets.length,
                  subscriptionCount: subscriptions.length,
                  goalCount: goals.length,
                  debtCount: debts.length,
                  payrollCount: payrolls.length,
                  safeToSpendMad: kpis?.safeToSpend ?? null,
                }}
              />
            )}
              </>
            )}
          </PageTransition>
        </Suspense>
      )}

      {/* Global Command Palette (Cmd+K / Ctrl+K) */}
      {isCommandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            isOpen={isCommandPaletteOpen}
            onClose={() => setIsCommandPaletteOpen(false)}
            setActiveTab={setActiveTab}
            openTransaction={openTransaction}
            onOpenQuickTransaction={(type) => setQuickTxModalType(type)}
            onOpenSmartCalculator={() => setIsSmartCalcModalOpen(true)}
            onOpenWalletsModal={() => {
              setAccountsSection('wallets');
              setActiveTab('accounts');
            }}
            kpis={kpis}
            transactions={transactions}
            debts={debts}
            goals={goals}
            subscriptions={subscriptions}
            wishlistItems={wishlistItems}
            contexts={contexts}
            investmentsData={investmentsData}
            onQuickLogTransaction={async (parsed: ParsedQuickLog) => {
              if (!token) return;
              const targetWalletId =
                parsed.walletId ||
                kpis?.accounts?.find((w) => w.isMain)?.id ||
                kpis?.accounts?.[0]?.id;
              if (!targetWalletId) {
                setToast({
                  message: 'Create a wallet first to log transactions.',
                  type: 'error',
                });
                return;
              }
              try {
                const res = await fetch(getApiUrl('/api/transactions'), {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({
                    amount: parsed.amountMad,
                    nativeAmount: parsed.amount,
                    currency: parsed.currency,
                    type: parsed.type,
                    walletId: targetWalletId,
                    category: parsed.category,
                    notes: parsed.notes,
                    transaction_date: new Date().toISOString().slice(0, 10),
                    contextId: parsed.contextId || null,
                  }),
                });
                if (!res.ok) {
                  const errBody = await res.json().catch(() => ({}));
                  throw new Error(errBody?.error || 'Failed to log transaction');
                }
                await fetchData();
                setToast({
                  message: `Logged ${parsed.type}: ${parsed.amount.toFixed(2)} ${parsed.currency} (${parsed.notes})`,
                  type: 'success',
                });
              } catch (err: any) {
                setToast({
                  message: err?.message || 'Quick log failed. Please try again.',
                  type: 'error',
                });
              }
            }}
          />
        </Suspense>
      )}

      {/* Smart Transaction Templates Manager Modal */}
      {isTemplatesManagerOpen && (
        <Suspense fallback={null}>
          <TransactionTemplatesManagerModal
            isOpen={isTemplatesManagerOpen}
            onClose={() => setIsTemplatesManagerOpen(false)}
            wallets={kpis?.accounts || []}
            transactions={transactions}
            onUseTemplate={(template) => {
              setQuickTxTemplate(template);
              setQuickTxModalType(template.transactionType);
            }}
          />
        </Suspense>
      )}

      {/* Quick Transaction Entry Modal */}
      {quickTxModalType && (
        <MotionModal
          isOpen={true}
          onClose={() => {
            setQuickTxModalType(null);
            setQuickTxTemplate(null);
          }}
          containerClassName="w-full max-w-lg max-h-[90vh] overflow-y-auto ts-scrollbar rounded-2xl shadow-2xl"
        >
          <Suspense fallback={<div className="p-8 h-64 rounded-2xl bg-white dark:bg-gray-900 animate-pulse" />}>
            <TransactionForm
              initialType={quickTxModalType}
              initialTemplate={quickTxTemplate}
              wallets={kpis?.accounts || []}
              contexts={contexts}
              payrolls={payrolls}
              transactions={transactions}
              onCancel={() => {
                setQuickTxModalType(null);
                setQuickTxTemplate(null);
              }}
              onSuccess={() => {
                const label = quickTxModalType;
                setQuickTxModalType(null);
                setQuickTxTemplate(null);
                fetchData();
                setToast({ message: `${label} recorded and balances updated.`, type: 'success' });
              }}
            />
          </Suspense>
        </MotionModal>
      )}

      {/* Quick Tactile Smart Calculator Modal */}
      {isSmartCalcModalOpen && (
        <MotionModal
          isOpen={true}
          onClose={() => setIsSmartCalcModalOpen(false)}
          containerClassName="w-full max-w-5xl max-h-[92vh] overflow-y-auto ts-scrollbar bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl p-4 sm:p-6"
        >
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-gray-100 dark:border-gray-800">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                <Calculator className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white">Tactile Smart Calculator</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Evaluate expressions, check Safe-to-Spend impact, and convert numbers directly into transactions or goals.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsSmartCalcModalOpen(false);
                  setActiveTab('calculators');
                }}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline px-2.5 py-1.5 cursor-pointer"
              >
                Open All 7 Simulators →
              </button>
              <button
                type="button"
                onClick={() => setIsSmartCalcModalOpen(false)}
                aria-label="Close calculator"
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
          <Suspense fallback={<div className="h-72 rounded-xl bg-gray-100 dark:bg-gray-800 animate-pulse" />}>
            <TactileSmartCalculator
              kpis={kpis}
              debts={debts}
              goals={goals}
              userSettings={userSettings}
              onNavigateToTab={(tab) => {
                setIsSmartCalcModalOpen(false);
                setActiveTab(tab);
              }}
              onSetWhatIfAmount={(amt) => {
                setWhatIfAmount(amt);
                setIsSmartCalcModalOpen(false);
                setActiveTab('calculators');
              }}
              onCreateGoal={handleCreateGoal}
              onTransactionLogged={() => {
                fetchData();
                setToast({ message: 'Logged directly from Smart Calculator.', type: 'success' });
              }}
            />
          </Suspense>
        </MotionModal>
      )}

      {/* Optional Quick Wallets Modal */}
      {isWalletsModalOpen && (
        <Suspense fallback={null}>
          <WalletsManager
            wallets={kpis?.accounts || []}
            subscriptions={subscriptions}
            debts={debts}
            transactions={transactions}
            payrolls={payrolls}
            investmentsData={investmentsData}
            onOpenInvestments={() => {
              setIsWalletsModalOpen(false);
              setActiveTab('investments');
            }}
            onClose={() => setIsWalletsModalOpen(false)}
            isModal={true}
            onCreateWallet={handleCreateWallet}
            onUpdateWallet={handleUpdateWallet}
            onDeleteWallet={handleDeleteWallet}
            onRefresh={fetchData}
          />
        </Suspense>
      )}

      {/* Smart Multi-Domain Notification & Insights Center Drawer */}
      {isNotificationCenterOpen && (
        <Suspense fallback={null}>
          <SmartNotificationCenter
            isOpen={isNotificationCenterOpen}
            onClose={() => setIsNotificationCenterOpen(false)}
            notifications={notifications}
            onNavigateTab={(tab) => {
              setIsNotificationCenterOpen(false);
              setActiveTab(tab);
            }}
          />
        </Suspense>
      )}

      {/* Interactive SPEX Companion Pet (Idle-Deferred) */}
      {isPetReady && (
        <Suspense fallback={null}>
          <SpexCompanionPet
            activeTab={activeTab}
            kpis={kpis}
            transactions={transactions}
            debts={debts}
            budgets={budgets}
            payrolls={payrolls}
            goals={goals}
            subscriptions={subscriptions}
            contexts={contexts}
            investmentsData={investmentsData}
            wallets={kpis?.accounts || []}
            preferredPaydayDay={user?.payday ?? userSettings?.payday ?? kpis?.payday ?? null}
            defaultSalary={user?.salary ?? userSettings?.salary ?? kpis?.salary ?? null}
            onboardingCompleted={Boolean(onboarding?.onboardingCompletedAt)}
            onCreatePayroll={handleCreatePayroll}
            onDataChange={fetchData}
            onOpenChat={() => setActiveTab('chat')}
          />
        </Suspense>
      )}

      {/* Seamless In-Place Android App Auto-Updater */}
      <Suspense fallback={null}>
        <AndroidUpdatePrompt />
      </Suspense>

      {/* Interactive Setup & Onboarding Wizard */}
      {isOnboardingOpen && (
        <Suspense fallback={null}>
          <OnboardingFlow
            isOpen={isOnboardingOpen}
            onClose={onboarding?.onboardingCompletedAt ? () => setIsOnboardingOpen(false) : undefined}
            onComplete={async (jumpTab) => {
              setIsOnboardingOpen(false);
              await Promise.all([fetchData(), refreshUserProfile(), refreshOnboarding()]);
              if (jumpTab && isTabAvailableForUser(jumpTab, user?.experienceTier, user?.role)) {
                setActiveTab(jumpTab);
              }
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
