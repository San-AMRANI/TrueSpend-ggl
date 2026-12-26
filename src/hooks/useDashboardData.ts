import { googleSignIn, getGoogleAccessToken } from '../lib/googleAuth';
import { uploadToGoogleDrive } from '../lib/driveUpload';
import { useState, useEffect, useCallback, useRef } from 'react';
import { dashboardService } from '../services/api/dashboardService';
import {
  CategoryBudget,
  KPI,
  Transaction,
  Debt,
  DashboardTab,
  Payroll,
  Goal,
  Subscription,
  InvestmentsData,
  ExperienceTier,
  WishlistBundle,
  WishlistItem,
} from '../types';
import { useNotifications } from './useNotifications';
import { netExpenseOf } from '../lib/finance';
import {
  getRequiredSlicesForTab,
  mergeTransactionsSlice,
  type TransactionsWindowMeta,
} from '../lib/bootstrapScopes';
import { useDebtActions } from '../features/debts/hooks/useDebtActions';
import { useWalletContextBudgetActions } from '../features/wallets/hooks/useWalletContextBudgetActions';
import { useGoalActions } from '../features/goals/hooks/useGoalActions';
import { useSubscriptionActions } from '../features/commitments/hooks/useSubscriptionActions';
import { useInvestmentActions } from '../features/investments/hooks/useInvestmentActions';
import { useWishlistActions } from '../features/wishlist/hooks/useWishlistActions';

export function useDashboardData(token: string | null, experienceTier?: ExperienceTier) {
  const [kpis, setKpis] = useState<KPI | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [payrolls, setPayrolls] = useState<Payroll[]>([]);
  const [budgets, setBudgets] = useState<CategoryBudget[]>([]);
  const [contexts, setContexts] = useState<any[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [wishlistItems, setWishlistItems] = useState<WishlistItem[]>([]);
  const [wishlistBundles, setWishlistBundles] = useState<WishlistBundle[]>([]);
  const [investmentsData, setInvestmentsData] = useState<InvestmentsData | null>(null);
  const [operationalRadar, setOperationalRadar] = useState<{
    upcomingCommitments: import('../types').CommitmentOccurrence[];
    pendingReviews: import('../types').FinancialReviewItem[];
    integritySummary: import('../types').FinancialIntegrityReport | null;
    externalWealthSummary: {
      items: import('../types').ExternalWealthItem[];
      totalExternalAssetsMad: number;
      totalExternalLiabilitiesMad: number;
      netExternalWealthMad: number;
      staleCount: number;
    } | null;
  } | null>(null);
  const [userSettings, setUserSettings] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [analyticsMonth, setAnalyticsMonth] = useState<string>('All Time');
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [whatIfAmount, setWhatIfAmount] = useState<number>(0);
  const [selectedTransactionId, setSelectedTransactionId] = useState<string | null>(null);

  // Partial / on-demand slice hydration flags
  const [transactionsWindow, setTransactionsWindow] = useState<TransactionsWindowMeta | null>(null);
  const [hasFullHistory, setHasFullHistory] = useState<boolean>(false);
  const [hasContexts, setHasContexts] = useState<boolean>(false);
  const [hasInvestments, setHasInvestments] = useState<boolean>(false);
  const [hasRadar, setHasRadar] = useState<boolean>(false);
  const [isHydratingHistory, setIsHydratingHistory] = useState<boolean>(false);
  const [isHydratingInvestments, setIsHydratingInvestments] = useState<boolean>(false);
  const [isHydratingRadar, setIsHydratingRadar] = useState<boolean>(false);

  const corePromiseRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const historyPromiseRef = useRef<Promise<void> | null>(null);
  const investmentsPromiseRef = useRef<Promise<void> | null>(null);
  const radarPromiseRef = useRef<Promise<void> | null>(null);

  const notifications = useNotifications(token);
  const isAdvancedTier = experienceTier === 'advanced';

  const ensureHistoryLoaded = useCallback(
    async (force = false) => {
      if (!token) return;
      if (!force && hasFullHistory && (!isAdvancedTier || hasContexts)) return;
      if (historyPromiseRef.current) return historyPromiseRef.current;

      setIsHydratingHistory(true);
      const promise = (async () => {
        try {
          const hist = await dashboardService.getDashboardBootstrap(token, 'history');
          if (hist.transactions) {
            setTransactions(hist.transactions);
          }
          if (hist.transactionsWindow) {
            setTransactionsWindow(hist.transactionsWindow);
          }
          if (isAdvancedTier && hist.contexts) {
            setContexts(hist.contexts);
          }
          setHasFullHistory(true);
          setHasContexts(true);
        } catch (e) {
          console.error('Error hydrating transaction history:', e);
        } finally {
          setIsHydratingHistory(false);
          historyPromiseRef.current = null;
        }
      })();
      historyPromiseRef.current = promise;
      return promise;
    },
    [token, hasFullHistory, hasContexts, isAdvancedTier]
  );

  const ensureInvestmentsLoaded = useCallback(
    async (forceRefresh = false) => {
      if (!token || !isAdvancedTier) return;
      if (!forceRefresh && hasInvestments) return;
      if (investmentsPromiseRef.current && !forceRefresh) return investmentsPromiseRef.current;

      setIsHydratingInvestments(true);
      const promise = (async () => {
        try {
          const invData = await dashboardService.getInvestmentsData(token, forceRefresh);
          setInvestmentsData(invData || null);
          setHasInvestments(true);
        } catch (e) {
          console.error('Error hydrating investments data:', e);
        } finally {
          setIsHydratingInvestments(false);
          investmentsPromiseRef.current = null;
        }
      })();
      investmentsPromiseRef.current = promise;
      return promise;
    },
    [token, isAdvancedTier, hasInvestments]
  );

  const ensureRadarLoaded = useCallback(
    async (force = false) => {
      if (!token || !isAdvancedTier) return;
      if (!force && hasRadar) return;
      if (radarPromiseRef.current && !force) return radarPromiseRef.current;

      setIsHydratingRadar(true);
      const promise = (async () => {
        try {
          const res = await dashboardService.getDashboardBootstrap(token, 'radar');
          setOperationalRadar(res.operationalRadar ?? null);
          setHasRadar(true);
        } catch (e) {
          console.error('Error hydrating operational radar:', e);
        } finally {
          setIsHydratingRadar(false);
          radarPromiseRef.current = null;
        }
      })();
      radarPromiseRef.current = promise;
      return promise;
    },
    [token, isAdvancedTier, hasRadar]
  );

  const fetchData = useCallback(async () => {
    if (!token) return;
    const reqKey = `${token}:${isAdvancedTier ? 'adv' : 'basic'}`;
    if (corePromiseRef.current?.key === reqKey) {
      return corePromiseRef.current.promise;
    }

    setLoading(true);
    const promise = (async () => {
      try {
        const bootstrap = await dashboardService.getDashboardBootstrap(token, 'core');
        setKpis(bootstrap.kpis || null);
        const incomingPartial = Boolean(bootstrap.transactionsWindow?.isPartial);
        setTransactions(bootstrap.transactions || []);
        setTransactionsWindow(bootstrap.transactionsWindow ?? null);
        setHasFullHistory(!incomingPartial);
        setDebts(bootstrap.debts || []);
        setUserSettings(bootstrap.settings ?? null);
        setBudgets(bootstrap.budgets || []);
        setPayrolls(bootstrap.payrolls || []);
        setGoals(bootstrap.goals || []);
        setSubscriptions(bootstrap.subscriptions || []);
        setWishlistItems(bootstrap.wishlistItems || []);
        setWishlistBundles(bootstrap.wishlistBundles || []);
        if (Array.isArray(bootstrap.contexts)) {
          setContexts(bootstrap.contexts);
          setHasContexts(true);
        } else {
          setHasContexts(false);
        }
        // Reset lazy secondary flags so on-demand tabs/bands re-sync cleanly when needed
        setHasRadar(false);
        setHasInvestments(false);
        if (!isAdvancedTier) {
          setInvestmentsData(null);
          setOperationalRadar(null);
        }
      } catch (e) {
        console.error('Error fetching dashboard data:', e);
      } finally {
        setLoading(false);
        if (corePromiseRef.current?.key === reqKey) {
          corePromiseRef.current = null;
        }
      }
    })();

    corePromiseRef.current = { key: reqKey, promise };
    return promise;
  }, [token, isAdvancedTier]);

  const refreshLedger = useCallback(async () => {
    if (!token) return;
    try {
      const ledger = await dashboardService.getDashboardBootstrap(token, 'ledger', {
        full: hasFullHistory,
      });
      if (ledger.kpis) setKpis(ledger.kpis);
      if (ledger.transactions) {
        const isPartial = Boolean(ledger.transactionsWindow?.isPartial);
        setTransactions((prev) => mergeTransactionsSlice(prev, ledger.transactions!, isPartial));
        if (ledger.transactionsWindow) {
          setTransactionsWindow(ledger.transactionsWindow);
        }
      }
      if (ledger.debts) setDebts(ledger.debts);
      if (ledger.payrolls) setPayrolls(ledger.payrolls);
      if (ledger.budgets) setBudgets(ledger.budgets);
      if (hasRadar) {
        void ensureRadarLoaded(true);
      }
    } catch (e) {
      console.error('Error refreshing ledger data:', e);
    }
  }, [token, hasFullHistory, hasRadar, ensureRadarLoaded]);

  // Hydrate full history / investments strictly on demand when switching to a tab that requires them
  useEffect(() => {
    if (loading || !kpis || !token) return;
    const { needHistory, needInvestments } = getRequiredSlicesForTab(activeTab, {
      hasFullHistory,
      hasContexts,
      hasInvestments,
      isAdvanced: isAdvancedTier,
    });
    if (needHistory) {
      void ensureHistoryLoaded();
    }
    if (needInvestments) {
      void ensureInvestmentsLoaded();
    }
  }, [
    activeTab,
    loading,
    kpis,
    token,
    hasFullHistory,
    hasContexts,
    hasInvestments,
    isAdvancedTier,
    ensureHistoryLoaded,
    ensureInvestmentsLoaded,
  ]);

  // When fresh financial data arrives, sync live snapshot with TrueSpend Pulse (Web + Android)
  useEffect(() => {
    if (!kpis) return;
    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth() + 1;
    const todayKey = now.toISOString().slice(0, 10);

    const monthlyBudgets = budgets.filter(
      (b) => b.year === currentYear && b.month === currentMonth
    );

    const spentByCategory = new Map<string, number>();
    let todayExpenseMad = 0;

    for (const tx of transactions) {
      if (tx.type !== 'Expense') continue;
      const d = new Date(tx.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const net = netExpenseOf(tx);
      if (d.getUTCFullYear() === currentYear && d.getUTCMonth() + 1 === currentMonth) {
        if (tx.category) {
          spentByCategory.set(tx.category, (spentByCategory.get(tx.category) || 0) + net);
        }
      }
      if (d.toISOString().slice(0, 10) === todayKey) {
        todayExpenseMad += net;
      }
    }

    const totalLiquidBalance = ((kpis as any).accounts || [])
      .filter((a: any) => a.type !== 'Investment')
      .reduce((s: number, a: any) => s + Number(a.balance || 0), 0);

    const positions = [
      ...((investmentsData as any)?.stocks?.positions || []),
      ...((investmentsData as any)?.crypto?.positions || []),
    ].map((pos: any) => ({
      symbol: String(pos.symbol || pos.ticker || ''),
      name: pos.name ? String(pos.name) : undefined,
      dayChangePct:
        pos.dayChangePct !== undefined && pos.dayChangePct !== null
          ? Number(pos.dayChangePct)
          : pos.changePercent24h !== undefined && pos.changePercent24h !== null
          ? Number(pos.changePercent24h)
          : null,
    }));

    notifications.syncFinancialSnapshot({
      now,
      dateKey: todayKey,
      monthlyIncome: Number((kpis as any).monthlyIncome ?? 0),
      monthlyExpenses: Number((kpis as any).monthlyExpenses ?? 0),
      dailyAllowance: Number((kpis as any).dailyAllowance ?? 0),
      dailyRemaining: Number((kpis as any).dailyRemaining ?? 0),
      daysUntilPayday: Number((kpis as any).daysUntilPayday ?? 0),
      emergencyBuffer: Number((kpis as any)?.emergencyBuffer ?? 0),
      totalLiquidBalance,
      todayExpenseMad,
      budgets: monthlyBudgets.map((b) => ({
        category: b.category,
        amount: Number(b.amount || 0),
        spent: spentByCategory.get(b.category) || 0,
      })),
      subscriptions: subscriptions.map((s: any) => ({
        id: s.id,
        name: s.name,
        amount: Number(s.amount || 0),
        currency: s.currency,
        status: s.status,
        nextBillingDate: s.nextBillingDate,
      })),
      debts: debts.map((d: any) => ({
        id: d.id,
        contactName: d.contactName || d.personName,
        type: d.type,
        status: d.status,
        amount: Number(d.originalAmount ?? d.amount ?? 0),
        remainingAmount: Number(d.remainingBalance ?? d.remainingAmount ?? d.amount ?? 0),
        createdAt: d.createdAt,
      })),
      goals: goals.map((g: any) => ({
        id: g.id,
        name: g.name,
        targetAmount: Number(g.targetAmount || 0),
        currentAmount: Number(g.currentAmount || 0),
        deadline: g.deadline,
      })),
      payrolls: payrolls.map((p: any) => ({
        id: p.id,
        label: p.description || 'Scheduled Payroll',
        amount: Number(p.amount || 0),
        status: p.status,
        scheduledDate: p.scheduledFor ?? p.expectedDate,
      })),
      positions,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kpis, budgets, transactions, subscriptions, investmentsData, debts, goals, payrolls]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!userSettings || !userSettings.automatedDriveBackups) return;
    const lastBackup = userSettings.lastDriveBackupDate ? new Date(userSettings.lastDriveBackupDate).getTime() : 0;
    const now = Date.now();
    const freq = userSettings.driveBackupFrequency || 'weekly';
    const intervalMs =
      freq === 'daily'
        ? 24 * 60 * 60 * 1000
        : freq === '3days'
        ? 3 * 24 * 60 * 60 * 1000
        : 7 * 24 * 60 * 60 * 1000;

    if (now - lastBackup >= intervalMs) {
      handleBackupToDrive(false);
    }
  }, [userSettings]);


  const debtActions = useDebtActions({ token, refreshLedger });
  const walletContextBudgetActions = useWalletContextBudgetActions({
    token,
    isAdvancedTier,
    refreshLedger,
    setIsSaving,
    setContexts,
    setInvestmentsData,
    setHasInvestments,
  });
  const goalActions = useGoalActions({
    token,
    goals,
    kpis,
    setGoals,
    setIsSaving,
    refreshLedger,
  });
  const subscriptionActions = useSubscriptionActions({
    token,
    setSubscriptions,
    setIsSaving,
    refreshLedger,
  });
  const investmentActions = useInvestmentActions({
    token,
    setInvestmentsData,
    setIsSaving,
    refreshLedger,
  });
  const wishlistActions = useWishlistActions({
    token,
    setWishlistItems,
    setWishlistBundles,
    setIsSaving,
    refreshLedger,
  });

  const openTransaction = (transactionId: string) => {
    setSelectedTransactionId(transactionId);
    setActiveTab('transactions');
  };

  const handleSaveSettings = async (
    payload: {
      emergencyBuffer?: number;
      payday?: number;
      salary?: number;
      automatedDriveBackups?: boolean;
      lastDriveBackupDate?: string;
      driveBackupFrequency?: 'daily' | '3days' | 'weekly';
      googleDriveToken?: string;
    },
    notifyUser: boolean = true
  ) => {
    setIsSaving(true);
    // Optimistic update so UI toggles and switches respond instantly without reverting
    setUserSettings((prev: any) => ({
      ...(prev || {}),
      ...payload,
    }));
    try {
      await dashboardService.updateSettings(payload, token);
      const [settingsData, ledger] = await Promise.all([
        dashboardService.getSettings(token),
        dashboardService.getDashboardBootstrap(token, 'ledger'),
      ]);
      setUserSettings(settingsData);
      if (ledger.kpis) setKpis(ledger.kpis);
      if (ledger.payrolls) setPayrolls(ledger.payrolls);
      if (notifyUser) {
        window.dispatchEvent(new CustomEvent('truespend:toast', { detail: { message: 'Settings saved successfully!', type: 'success' } }));
      }
    } catch (e) {
      console.error('Error saving settings:', e);
      if (notifyUser) {
        window.dispatchEvent(new CustomEvent('truespend:toast', { detail: { message: 'Failed to save settings.', type: 'error' } }));
      }
    } finally {
      setIsSaving(false);
    }
  };



  const handleSeedData = async () => {
    if (!confirm('This will overwrite current data with sample seed data. Proceed?')) return;
    setLoading(true);
    try {
      await dashboardService.seedData(token);
      await fetchData();
    } catch (e) {
      console.error('Error seeding data:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleBackupToDrive = async (interactive: boolean = false) => {
    try {
      let accessToken = await getGoogleAccessToken();
      if (!accessToken) {
        if (interactive) {
          const authRes = await googleSignIn();
          accessToken = authRes?.accessToken || null;
        }
        if (!accessToken) return;
      }

      // 1. Try server-side backup first (backend dumps database and uploads directly to Google Drive)
      try {
        const res = await dashboardService.backupToDrive(accessToken, token);
        if (res && res.success) {
          setUserSettings((prev: any) => ({
            ...(prev || {}),
            lastDriveBackupDate: res.lastDriveBackupDate,
          }));
          if (interactive) {
            alert('Database backup successfully uploaded to Google Drive!');
          }
          return;
        }
      } catch (serverErr) {
        console.warn('Server-side backup endpoint returned error, falling back to direct upload:', serverErr);
      }

      // 2. Client-side fallback if server-side route is unavailable
      const blob = await dashboardService.getSqlBlob(token);
      const filename = `truespend_backup_${new Date().toISOString().slice(0, 10)}.sql`;
      await uploadToGoogleDrive(accessToken, blob, filename);
      
      const newDate = new Date().toISOString();
      await handleSaveSettings({ lastDriveBackupDate: newDate }, false);
      if (interactive) {
        alert('Database backup successfully uploaded to Google Drive!');
      }
    } catch (e: any) {
      console.error('Backup to Google Drive failed:', e);
      if (interactive) {
        alert('Failed to upload backup to Google Drive: ' + (e?.message || 'Unknown error'));
      }
    }
  };

  const handleExportSql = async () => {
    setIsExporting(true);
    try {
      await dashboardService.exportSql(token);
    } catch (e) {
      console.error('Error exporting SQL:', e);
      alert('Failed to export SQL data.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleImportSql = async (sql: string) => {
    setIsImporting(true);
    try {
      const result = await dashboardService.importSql(sql, token);
      await fetchData();
      return result;
    } finally {
      setIsImporting(false);
    }
  };



  useEffect(() => {
    if (loading || !kpis || !token) return;
    const ownerUserId = String(userSettings?.userId || userSettings?.id || '');
    void import('../lib/androidWidgets')
      .then(({ syncAndroidWidgetsSnapshot }) =>
        syncAndroidWidgetsSnapshot({
          kpis,
          transactions,
          budgets,
          payrolls,
          currency: userSettings?.baseCurrency || 'MAD',
          ownerUserId,
        })
      )
      .catch(() => {});
  }, [loading, token, kpis, transactions, budgets, payrolls, userSettings]);

  return {
    kpis,
    transactions,
    debts,
    payrolls,
    budgets,
    contexts,
    goals: goalActions.syncedGoals,
    subscriptions,
    wishlistItems,
    wishlistBundles,
    investmentsData,
    operationalRadar,
    userSettings,
    loading,
    isSaving,
    isExporting,
    isImporting,
    transactionsWindow,
    hasFullHistory,
    isHydratingHistory,
    isHydratingInvestments,
    isHydratingRadar,
    ensureHistoryLoaded,
    ensureInvestmentsLoaded,
    ensureRadarLoaded,
    analyticsMonth,
    setAnalyticsMonth,
    activeTab,
    setActiveTab,
    whatIfAmount,
    setWhatIfAmount,
    selectedTransactionId,
    setSelectedTransactionId,
    fetchData,
    ...debtActions,
    ...walletContextBudgetActions,
    openTransaction,
    handleSaveSettings,
    handleSeedData,
    handleExportSql,
    handleImportSql,
    ...wishlistActions,
    handleCreateGoal: goalActions.handleCreateGoal,
    handleUpdateGoal: goalActions.handleUpdateGoal,
    handleContributeToGoal: goalActions.handleContributeToGoal,
    handleWithdrawFromGoal: goalActions.handleWithdrawFromGoal,
    handleDeleteGoal: goalActions.handleDeleteGoal,
    ...subscriptionActions,
    ...investmentActions,
    notifications,
  };
}

