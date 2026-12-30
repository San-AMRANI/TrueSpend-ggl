import { registerPlugin } from '@capacitor/core';
import { isNativePlatform } from './capacitorBridge';
import { computeFourPillarBreakdown, isInMonth, netExpenseOf } from './finance';
import { getFinancialMonthRef } from './financialMonth';
import type { CategoryBudget, KPI, Payroll, Transaction } from '../types';

export type AndroidWidgetType =
  | 'spex_live'
  | 'daily_pulse'
  | 'wealth_cashflow'
  | 'spend_insights'
  | 'quick_glance';

export type AndroidWidgetAction =
  | 'open_overview'
  | 'open_accounts'
  | 'open_transactions'
  | 'open_budgets'
  | 'open_investments'
  | 'open_settings'
  | 'open_chat'
  | 'open_live_call'
  | 'open_quick_log'
  | 'quick_expense'
  | 'quick_income';

export interface WidgetSnapshotPayload {
  signedIn: boolean;
  ownerUserId: string;
  currency: string;
  updatedAtMs: number;
  dailyRemaining: number;
  dailyAllowance: number;
  dailySpent: number;
  dailyUsagePercent: number;
  dailyStatus: 'on_track' | 'warning' | 'critical';
  safeToSpend: number;
  daysUntilPayday: number;
  runwayDays: number;
  healthScore: number;
  totalLiquidity: number;
  bankBalance: number;
  cashOnHand: number;
  savingsBalance: number;
  investmentBalance: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  netCashflow: number;
  avgDailySpend: number;
  pendingReceivables: number;
  pendingPayables: number;
  topCategoryName: string;
  topCategorySpent: number;
  topCategoryPercent: number;
  topBudgets: Array<{
    category: string;
    spent: number;
    limit: number;
    percent: number;
  }>;
  recentTransactions: Array<{
    title: string;
    category: string;
    type: string;
    amount: number;
  }>;
}

export interface AndroidWidgetStatus {
  pinSupported: boolean;
  pinnedCounts: Record<AndroidWidgetType, number>;
  hasSnapshot: boolean;
  updatedAtMs: number;
}

export interface AndroidWidgetDefinition {
  id: AndroidWidgetType;
  title: string;
  sizeLabel: string;
  description: string;
  insights: string[];
}

export const ANDROID_WIDGET_DEFINITIONS: AndroidWidgetDefinition[] = [
  {
    id: 'spex_live',
    title: 'Spex Live Voice & Actions',
    sizeLabel: '2×2 · 4×1 Resizable',
    description:
      'Launch a floating Gemini Live voice call directly over your home screen without opening the full app—ask about finances or log expenses, budgets, debts, and goals hands-free.',
    insights: ['Floating Call Overlay', 'Gemini Live Voice', 'Voice Actions', 'Background Call'],
  },
  {
    id: 'daily_pulse',
    title: 'Daily Safe-to-Spend & Pulse',
    sizeLabel: '4×2 · Resizable',
    description:
      'Live daily remaining allowance, pace meter, health score, payday countdown, plus 1-tap Expense, Income & Spex AI buttons.',
    insights: ['Daily Remaining', 'Health Score', 'Payday Countdown', 'Quick Log'],
  },
  {
    id: 'wealth_cashflow',
    title: 'Balances & Cashflow',
    sizeLabel: '4×2 · Resizable',
    description:
      'Total liquidity across Bank, Cash, and Savings alongside cycle inflow, outflow, net cashflow, and runway days.',
    insights: ['Total Liquidity', 'Bank / Cash / Savings', 'Net Cashflow', 'Runway'],
  },
  {
    id: 'spend_insights',
    title: 'Spending Insights & Activity',
    sizeLabel: '4×3 · Resizable',
    description:
      'Top spending category highlight, daily burn average, top 2 category budget progress bars, and latest 3 transactions.',
    insights: ['Top Category Burn', 'Budget Bars', 'Recent Activity', 'Daily Avg'],
  },
  {
    id: 'quick_glance',
    title: 'Quick Glance',
    sizeLabel: '2×2 · Compact',
    description:
      'Minimal S24 tile displaying today’s remaining safe balance, financial health score, payday days, and a + shortcut.',
    insights: ['Today Left', 'Health Score', 'Payday Days', '1-Tap +'],
  },
];

interface WidgetBridgePlugin {
  updateSnapshot(options: { snapshot: WidgetSnapshotPayload }): Promise<void>;
  setSpexEdition(options: { editionKey: string }): Promise<void>;
  clearSnapshot(): Promise<void>;
  refreshWidgets(): Promise<{ queued: boolean }>;
  getWidgetStatus(): Promise<AndroidWidgetStatus>;
  pinWidget(options: { widgetType: AndroidWidgetType }): Promise<{ requested: boolean }>;
  consumePendingAction(): Promise<{ action?: string }>;
  addListener(
    eventName: 'widgetAction',
    listenerFunc: (event: { action?: string }) => void
  ): Promise<{ remove(): Promise<void> }>;
}

const WidgetBridge = registerPlugin<WidgetBridgePlugin>('WidgetBridge');
const PENDING_ACTION_WINDOW_KEY = '__truespendPendingWidgetAction';
let widgetListenerInitialized = false;

export function buildWidgetSnapshotFromDashboard(params: {
  kpis: KPI;
  transactions: Transaction[];
  budgets: CategoryBudget[];
  payrolls: Payroll[];
  currency?: string;
  ownerUserId?: string;
}): WidgetSnapshotPayload {
  const { kpis, transactions, budgets, payrolls, currency = 'MAD', ownerUserId = '' } = params;

  const currentFm = getFinancialMonthRef(new Date(), payrolls);
  const year = currentFm?.year ?? new Date().getFullYear();
  const month = currentFm?.month ?? new Date().getMonth() + 1;

  const pillars = computeFourPillarBreakdown({
    transactions,
    budgets,
    year,
    month,
    payrolls,
    wallets: kpis.accounts,
    isCurrentMonth: true,
  });

  const mergedCategories = [...pillars.myselfCategories, ...pillars.obligationsCategories];
  const cycleExpensesTotal = transactions
    .filter((tx) => tx.type === 'Expense' && (currentFm ? isInMonth(tx, year, month, payrolls) : true))
    .reduce((sum, tx) => sum + netExpenseOf(tx), 0);

  const sortedBySpend = mergedCategories
    .filter((item) => item.spent > 0)
    .sort((a, b) => b.spent - a.spent);
  const topCat = sortedBySpend[0];
  const topDenominator = cycleExpensesTotal > 0 ? cycleExpensesTotal : kpis.monthlyExpenses || 0;
  const topCategoryPercent =
    topCat && topDenominator > 0
      ? Math.min(100, Math.max(0, Math.round((topCat.spent / topDenominator) * 100)))
      : 0;

  const topBudgets = mergedCategories
    .filter((item) => item.budgeted > 0)
    .map((item) => ({
      category: item.category,
      spent: Math.round(item.spent),
      limit: Math.round(item.budgeted),
      percent: item.budgeted > 0 ? Math.round((item.spent / item.budgeted) * 100) : 0,
    }))
    .sort((a, b) => b.percent - a.percent || b.spent - a.spent)
    .slice(0, 2);

  const recentTransactions = [...transactions]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 3)
    .map((tx) => {
      const amount = tx.type === 'Expense' ? netExpenseOf(tx) : Number.parseFloat(String(tx.amount)) || 0;
      const title = (tx.notes || '').trim() || tx.category || tx.type;
      return {
        title,
        category: tx.category || tx.type,
        type: tx.type,
        amount: Math.round(amount),
      };
    });

  return {
    signedIn: true,
    ownerUserId,
    currency: currency || 'MAD',
    updatedAtMs: Date.now(),
    dailyRemaining: Math.round(kpis.dailyRemaining || 0),
    dailyAllowance: Math.round(kpis.dailyAllowance || 0),
    dailySpent: Math.round(kpis.dailySpent || 0),
    dailyUsagePercent: Math.round(kpis.dailyUsagePercent || 0),
    dailyStatus: kpis.dailyStatus || 'on_track',
    safeToSpend: Math.round(kpis.safeToSpend || 0),
    daysUntilPayday: Math.round(kpis.daysUntilPayday || 0),
    runwayDays: Math.round(kpis.runwayDays || 0),
    healthScore: Math.round(kpis.healthScore || 0),
    totalLiquidity: Math.round(kpis.totalLiquidity || 0),
    bankBalance: Math.round(kpis.bankBalance || 0),
    cashOnHand: Math.round(kpis.cashOnHand || 0),
    savingsBalance: Math.round(kpis.walletBalances?.Savings || 0),
    investmentBalance: Math.round(kpis.walletBalances?.Investment || 0),
    monthlyIncome: Math.round(kpis.monthlyIncome || 0),
    monthlyExpenses: Math.round(kpis.monthlyExpenses || 0),
    netCashflow: Math.round((kpis.monthlyIncome || 0) - (kpis.monthlyExpenses || 0)),
    avgDailySpend: Math.round(kpis.avgDailySpend || 0),
    pendingReceivables: Math.round(kpis.pendingReceivables || 0),
    pendingPayables: Math.round(kpis.pendingPayables || 0),
    topCategoryName: topCat?.category || '',
    topCategorySpent: Math.round(topCat?.spent || 0),
    topCategoryPercent,
    topBudgets,
    recentTransactions,
  };
}

export async function syncAndroidWidgetsSnapshot(params: {
  kpis: KPI;
  transactions: Transaction[];
  budgets: CategoryBudget[];
  payrolls: Payroll[];
  currency?: string;
  ownerUserId?: string;
}): Promise<void> {
  if (!isNativePlatform()) return;
  const snapshot = buildWidgetSnapshotFromDashboard(params);
  await WidgetBridge.updateSnapshot({ snapshot });
}

export async function syncAndroidSpexEdition(editionKey: string): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    await WidgetBridge.setSpexEdition({ editionKey });
  } catch {
    // Ignore on older native shells without setSpexEdition
  }
}

export async function clearAndroidWidgetsSnapshot(): Promise<void> {
  if (!isNativePlatform()) return;
  await WidgetBridge.clearSnapshot();
}

export async function refreshAndroidWidgets(): Promise<boolean> {
  if (!isNativePlatform()) return false;
  const res = await WidgetBridge.refreshWidgets();
  return Boolean(res?.queued);
}

export async function getAndroidWidgetStatus(): Promise<AndroidWidgetStatus | null> {
  if (!isNativePlatform()) return null;
  return await WidgetBridge.getWidgetStatus();
}

export async function pinAndroidWidget(widgetType: AndroidWidgetType): Promise<boolean> {
  if (!isNativePlatform()) return false;
  const res = await WidgetBridge.pinWidget({ widgetType });
  return Boolean(res?.requested);
}

export function dispatchWidgetAction(action: string | null | undefined): void {
  if (!action || typeof window === 'undefined') return;
  const normalized = action.trim() as AndroidWidgetAction;
  if (!normalized) return;

  // Save in case Dashboard has not mounted yet on cold launch
  (window as any)[PENDING_ACTION_WINDOW_KEY] = normalized;

  switch (normalized) {
    case 'open_overview':
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: 'overview' }));
      break;
    case 'open_accounts':
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: 'accounts' }));
      break;
    case 'open_transactions':
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: 'transactions' }));
      break;
    case 'open_budgets':
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: 'budgets' }));
      break;
    case 'open_investments':
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: 'investments' }));
      break;
    case 'open_settings':
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: 'settings' }));
      break;
    case 'open_chat':
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: 'chat' }));
      break;
    case 'open_live_call':
      (window as any).__truespendPendingOpenLiveCall = true;
      window.dispatchEvent(new CustomEvent('truespend:setTab', { detail: 'chat' }));
      window.dispatchEvent(new CustomEvent('truespend:openLiveCall'));
      break;
    case 'open_quick_log':
      window.dispatchEvent(new CustomEvent('truespend:openCommandPalette'));
      break;
    case 'quick_expense':
      window.dispatchEvent(new CustomEvent('truespend:openQuickTransaction', { detail: 'Expense' }));
      break;
    case 'quick_income':
      window.dispatchEvent(new CustomEvent('truespend:openQuickTransaction', { detail: 'Income' }));
      break;
  }
}

export function consumeBufferedWidgetAction(): AndroidWidgetAction | null {
  if (typeof window === 'undefined') return null;
  const pending = (window as any)[PENDING_ACTION_WINDOW_KEY] as AndroidWidgetAction | undefined;
  delete (window as any)[PENDING_ACTION_WINDOW_KEY];
  return pending || null;
}

export async function initAndroidWidgetsBridge(): Promise<void> {
  if (!isNativePlatform()) return;
  if (!widgetListenerInitialized) {
    widgetListenerInitialized = true;
    try {
      await WidgetBridge.addListener('widgetAction', (event) => {
        if (event?.action) {
          dispatchWidgetAction(event.action);
        }
      });
    } catch {
      widgetListenerInitialized = false;
    }
  }
  try {
    const res = await WidgetBridge.consumePendingAction();
    if (res?.action) {
      dispatchWidgetAction(res.action);
    }
  } catch {}
}
