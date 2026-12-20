import React, { useMemo, useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Landmark, Trash2, WalletCards, CalendarDays, TrendingUp, Repeat, Zap, CheckCircle2, ExternalLink, X, ShieldCheck, ArrowRight } from 'lucide-react';
import { CategoryBudget, Debt, Goal, Payroll, Transaction, Subscription, KPI, Wallet, InvestmentsData, CommitmentOccurrence } from '../../types';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { CashFlowTab } from './CashFlowTab';
import { PaydayCycleCloseoutBanner } from './PaydayCycleCloseoutBanner';
import { dashboardService } from '../../services/api/dashboardService';
import { useAuth } from '../../context/AuthContext';
import { useCommitmentOccurrences } from '../../hooks/useCommitmentOccurrences';
import { buildPayrollConfirmPayload } from '../../lib/auditContracts';
import {
  isVariableSubscription,
  getSubscriptionProjectionDatesForMonth,
} from '../../lib/subscriptionCycles';
import {
  checkPayrollDateBoundaryConflict,
  validatePayrollBoundaries,
} from '../../lib/financialMonth';

type EventKind = 'income' | 'expense' | 'transfer' | 'debt' | 'payroll' | 'goal' | 'subscription' | 'dca' | 'investment' | 'occurrence';
type CalendarEvent = {
  id: string;
  date: string;
  kind: EventKind;
  title: string;
  amount?: number;
  transactionId?: string;
  debtId?: string;
  payroll?: Payroll;
  goalId?: string;
  dcaPlanId?: string;
  subscription?: Subscription;
  occurrence?: CommitmentOccurrence;
};

const dateKey = (value: Date | string) => new Date(value).toISOString().slice(0, 10);
const monthLabel = (year: number, month: number) => new Date(Date.UTC(year, month, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const formatDate = (date: string) => new Date(`${date}T00:00:00.000Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

interface FinancialCalendarTabProps {
  transactions: Transaction[];
  debts: Debt[];
  payrolls: Payroll[];
  budgets?: CategoryBudget[];
  goals?: Goal[];
  kpis?: KPI | null;
  subscriptions?: Subscription[];
  wallets?: Wallet[];
  investmentsData?: InvestmentsData | null;
  openTransaction: (id: string) => void;
  setActiveTab: (tab: any) => void;
  onCreatePayroll: (scheduledFor: string, amount: number, walletId?: string | null) => Promise<void>;
  onUpdatePayroll?: (id: string, payload: { scheduledFor?: string; amount?: number; walletId?: string | null }) => Promise<void>;
  onDeletePayroll: (id: string) => Promise<void>;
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
  onDataChange?: () => Promise<void> | void;
}

export const FinancialCalendarTab: React.FC<FinancialCalendarTabProps> = ({
  transactions,
  debts,
  payrolls,
  budgets = [],
  goals = [],
  kpis = null,
  subscriptions = [],
  wallets = [],
  investmentsData = null,
  openTransaction,
  setActiveTab,
  onCreatePayroll,
  onUpdatePayroll,
  onDeletePayroll,
  onPaySubscription,
  onDataChange,
}) => {
  const { token } = useAuth();
  const [activeSubTab, setActiveSubTab] = useState<'calendar' | 'cashflow'>('calendar');
  const [payingSubId, setPayingSubId] = useState<string | null>(null);
  const [varPaySubId, setVarPaySubId] = useState<string | null>(null);
  const [varPayAmount, setVarPayAmount] = useState<string>('');
  const today = dateKey(new Date());
  const now = new Date();
  const [ref, setRef] = useState({ year: now.getUTCFullYear(), month: now.getUTCMonth() });
  const [selectedDate, setSelectedDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [scheduledPayrollWalletId, setScheduledPayrollWalletId] = useState('');
  const [confirmedPayrollInput, setConfirmedPayrollInput] = useState('');
  const [confirmedPayrollDate, setConfirmedPayrollDate] = useState(today);
  const [confirmedPayrollWalletId, setConfirmedPayrollWalletId] = useState('');
  const [payrollVarianceNotes, setPayrollVarianceNotes] = useState('');
  const [runCloseoutSweep, setRunCloseoutSweep] = useState(true);
  const [closeoutPreview, setCloseoutPreview] = useState<Awaited<ReturnType<typeof dashboardService.previewPayrollCloseout>> | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [showOccurrences, setShowOccurrences] = useState(false);
  const [showAddRecurringIncome, setShowAddRecurringIncome] = useState(false);
  const [recIncomeTitle, setRecIncomeTitle] = useState('');
  const [recIncomeAmount, setRecIncomeAmount] = useState('');
  const [recIncomeCadence, setRecIncomeCadence] = useState<'monthly' | 'weekly' | 'biweekly' | 'quarterly' | 'once'>('monthly');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Commitment Settlement Drawer / Modal state
  const [settlingOcc, setSettlingOcc] = useState<CommitmentOccurrence | null>(null);
  const [settleAction, setSettleAction] = useState<'pay' | 'partial' | 'reschedule' | 'skip'>('pay');
  const [settleAmount, setSettleAmount] = useState('');
  const [settleDate, setSettleDate] = useState(today);
  const [settleWalletId, setSettleWalletId] = useState('');
  const [settleLinkedTxId, setSettleLinkedTxId] = useState('');
  const [settleNotes, setSettleNotes] = useState('');

  const sortedPayrollWallets = useMemo(() => {
    const score = (w: Wallet) =>
      (w.type === 'Bank' ? 4 : 0) + (w.isMain ? 2 : 0) + (w.type === 'Savings' ? 1 : 0);
    return [...wallets].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
  }, [wallets]);

  const preferredPayrollWalletId = useMemo(
    () => sortedPayrollWallets[0]?.id || '',
    [sortedPayrollWallets]
  );

  const formatWalletOption = (w: Wallet) =>
    `${w.name} · ${w.type}${w.isMain ? ' (Main)' : ''} · ${Number(w.balance || 0).toFixed(0)} ${w.currency || 'MAD'}`;

  const {
    occurrences,
    busyId: occBusyId,
    refresh: loadOccurrences,
    settleOccurrence,
    createRecurringIncome,
  } = useCommitmentOccurrences(token, onDataChange);

  const subscriptionsFingerprint = useMemo(
    () =>
      (subscriptions || [])
        .map((s) => `${s.id}:${s.name}:${s.amount}:${s.billingCycle}:${s.nextBillingDate}:${s.status}`)
        .join('|'),
    [subscriptions]
  );

  useEffect(() => {
    if (token) {
      loadOccurrences();
    }
  }, [token, loadOccurrences, subscriptionsFingerprint]);

  useEffect(() => {
    if (!scheduledPayrollWalletId && preferredPayrollWalletId) {
      setScheduledPayrollWalletId(preferredPayrollWalletId);
    }
    if (!confirmedPayrollWalletId && preferredPayrollWalletId) {
      setConfirmedPayrollWalletId(preferredPayrollWalletId);
    }
    if (!settleWalletId && preferredPayrollWalletId) {
      setSettleWalletId(preferredPayrollWalletId);
    }
  }, [preferredPayrollWalletId, scheduledPayrollWalletId, confirmedPayrollWalletId, settleWalletId]);

  const events = useMemo<CalendarEvent[]>(() => {
    const transactionEvents = transactions.map((transaction) => {
      const isInv = [
        'Investments & Brokerage',
        'Investments',
        'Investment',
        '📈 Investments',
        'Stocks & Crypto',
        'Investment Returns & Capital Gains',
      ].includes(transaction.category || '');

      const kind: EventKind = isInv
        ? 'investment'
        : transaction.type === 'Income'
        ? 'income'
        : transaction.type === 'Transfer'
        ? 'transfer'
        : 'expense';

      return {
        id: `tx-${transaction.id}`,
        date: dateKey(transaction.createdAt),
        kind,
        title: isInv ? `📈 ${transaction.notes || transaction.category || 'Investment'}` : (transaction.notes || transaction.category || transaction.type),
        amount: Number.parseFloat(transaction.amount),
        transactionId: transaction.id,
      };
    });
    const payrollEvents = payrolls.map((payroll) => {
      const targetWallet = wallets.find((w) => w.id === payroll.walletId);
      const walletLabel = targetWallet?.name || payroll.walletName;
      return {
        id: `payroll-${payroll.id}`,
        date: dateKey(payroll.scheduledFor),
        kind: 'payroll' as const,
        title: walletLabel ? `Payroll → ${walletLabel}` : 'Payroll',
        amount: Number.parseFloat(payroll.amount),
        payroll,
      };
    });
    const occurrenceSubSourceMonthKeys = new Set<string>();
    const occurrenceSubSourceDateKeys = new Set<string>();
    const occurrenceDebtSourceMonthKeys = new Set<string>();

    const occurrenceEvents: CalendarEvent[] = (occurrences || [])
      .filter((occ) => occ.status !== 'cancelled' && occ.sourceType !== 'payroll')
      .map((occ) => {
        const occMonth = occ.expectedDate.slice(0, 7);
        if (occ.sourceType === 'subscription' && occ.sourceId) {
          occurrenceSubSourceMonthKeys.add(`${occ.sourceId}:${occMonth}`);
          occurrenceSubSourceDateKeys.add(`${occ.sourceId}:${occ.expectedDate}`);
        }
        if (occ.sourceType === 'debt_installment' && occ.sourceId) {
          occurrenceDebtSourceMonthKeys.add(`${occ.sourceId}:${occMonth}`);
        }
        return {
          id: `occ-${occ.id}`,
          date: occ.expectedDate,
          kind: 'occurrence' as const,
          title: `${occ.sourceType === 'recurring_income' ? '💵 ' : '🗓️ '}${occ.title} (${occ.status})`,
          amount: Number.parseFloat(occ.expectedAmount || '0'),
          occurrence: occ,
        };
      });

    const debtEvents = debts
      .filter((debt) => debt.status === 'Pending' && debt.dueDate)
      .filter((debt) => !occurrenceDebtSourceMonthKeys.has(`${debt.id}:${dateKey(debt.dueDate!).slice(0, 7)}`))
      .map((debt) => ({
        id: `debt-${debt.id}`,
        date: dateKey(debt.dueDate!),
        kind: 'debt' as const,
        title: debt.contactName,
        amount: Number.parseFloat(debt.remainingBalance),
        debtId: debt.id,
      }));

    const dcaEvents: CalendarEvent[] = [];

    // Project a Post-Payday Stock Allocation reminder (Payday + 1 day) when user has stock positions
    if (investmentsData && investmentsData.positions.length > 0) {
      const topTickers = investmentsData.positions.slice(0, 3).map((p) => p.ticker).join(', ');
      payrolls.forEach((payroll) => {
        const pDate = new Date(payroll.scheduledFor);
        if (!isNaN(pDate.getTime())) {
          const allocDate = new Date(pDate.getTime() + 24 * 60 * 60 * 1000);
          dcaEvents.push({
            id: `stock-payday-alloc-${payroll.id}`,
            date: dateKey(allocDate),
            kind: 'dca',
            title: `Payday Stock Splitter (${topTickers})`,
            amount: Math.round((Number.parseFloat(payroll.amount) || 0) * 0.15),
          });
        }
      });
    }

    // Project active recurring subscriptions onto this calendar month (only for dates/months not covered by synced occurrences)
    const subscriptionEvents: CalendarEvent[] = [];
    (subscriptions || [])
      .filter((sub) => sub.status === 'active' || sub.status === 'planned')
      .forEach((sub) => {
        const subAmount = parseFloat(sub.amount) || 0;
        const projectedDates = getSubscriptionProjectionDatesForMonth(
          sub,
          ref.year,
          ref.month,
          occurrenceSubSourceDateKeys,
          occurrenceSubSourceMonthKeys
        );
        projectedDates.forEach((subDate) => {
          subscriptionEvents.push({
            id: `sub-${sub.id}-${subDate}`,
            date: subDate,
            kind: 'subscription' as const,
            title: `${sub.icon || '📱'} ${sub.name}${sub.status === 'planned' ? ' (Planned)' : ''}`,
            amount: subAmount,
            subscription: sub,
          });
        });
      });

    return [...transactionEvents, ...payrollEvents, ...occurrenceEvents, ...debtEvents, ...dcaEvents, ...subscriptionEvents];
  }, [debts, payrolls, transactions, subscriptions, investmentsData, occurrences, wallets, ref]);

  const visible = events.filter((event) => {
    const eventDate = new Date(`${event.date}T00:00:00Z`);
    return eventDate.getUTCFullYear() === ref.year && eventDate.getUTCMonth() === ref.month;
  });
  const selected = visible.filter((event) => event.date === selectedDate);
  const selectedPayroll = payrolls.find((payroll) => dateKey(payroll.scheduledFor) === selectedDate);
  const generatedTransaction = selectedPayroll ? transactions.find((transaction) => transaction.payrollId === selectedPayroll.id) : undefined;
  const resolvedPayrollWalletId = generatedTransaction?.walletId || selectedPayroll?.walletId || preferredPayrollWalletId;
  const resolvedPayrollWallet = wallets.find((w) => w.id === resolvedPayrollWalletId) || null;
  const confirmBoundaryConflict = useMemo(() => {
    if (!selectedPayroll || generatedTransaction || selectedPayroll.status === 'confirmed' || selectedPayroll.status === 'matched') {
      return null;
    }
    const effectiveDate = confirmedPayrollDate || selectedDate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return null;
    return checkPayrollDateBoundaryConflict(`${effectiveDate}T12:00:00.000Z`, payrolls, selectedPayroll.id);
  }, [selectedPayroll, generatedTransaction, confirmedPayrollDate, selectedDate, payrolls]);
  const existingBoundaryIssues = useMemo(() => validatePayrollBoundaries(payrolls), [payrolls]);

  useEffect(() => {
    if (selectedPayroll) {
      setConfirmedPayrollWalletId(selectedPayroll.walletId || generatedTransaction?.walletId || preferredPayrollWalletId);
      setRunCloseoutSweep(true);
    } else if (preferredPayrollWalletId) {
      setConfirmedPayrollWalletId(preferredPayrollWalletId);
    }
  }, [selectedPayroll?.id, selectedPayroll?.walletId, generatedTransaction?.walletId, preferredPayrollWalletId]);

  // Live pre-confirm closeout & wallet-flow dry-run preview whenever an expected payroll is selected
  useEffect(() => {
    const isExpected =
      Boolean(selectedPayroll) &&
      !generatedTransaction &&
      selectedPayroll?.status !== 'confirmed' &&
      selectedPayroll?.status !== 'matched';

    if (!token || !selectedPayroll || !isExpected) {
      setCloseoutPreview(null);
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const parsedAmt = confirmedPayrollInput ? parseFloat(confirmedPayrollInput) : parseFloat(selectedPayroll.amount);
        const res = await dashboardService.previewPayrollCloseout(
          selectedPayroll.id,
          {
            confirmedAmount: Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : undefined,
            confirmedDate: confirmedPayrollDate || selectedDate,
            walletId: confirmedPayrollWalletId || selectedPayroll.walletId || preferredPayrollWalletId || undefined,
            skipCloseout: !runCloseoutSweep,
          },
          token
        );
        if (!cancelled) {
          setCloseoutPreview(res);
        }
      } catch {
        if (!cancelled) setCloseoutPreview(null);
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    token,
    selectedPayroll?.id,
    selectedPayroll?.status,
    selectedPayroll?.amount,
    selectedPayroll?.walletId,
    generatedTransaction?.id,
    confirmedPayrollInput,
    confirmedPayrollDate,
    confirmedPayrollWalletId,
    preferredPayrollWalletId,
    selectedDate,
    runCloseoutSweep,
  ]);

  const days = new Date(Date.UTC(ref.year, ref.month + 1, 0)).getUTCDate();
  const offset = (new Date(Date.UTC(ref.year, ref.month, 1)).getUTCDay() + 6) % 7;

  const navigate = (delta: number) => {
    const next = new Date(Date.UTC(ref.year, ref.month + delta, 1));
    setRef({ year: next.getUTCFullYear(), month: next.getUTCMonth() });
  };
  const selectDay = (key: string) => {
    setSelectedDate(key);
    setConfirmedPayrollDate(key);
    setAmount('');
    setNotice(null);
  };
  const openSettlementModal = (occ: CommitmentOccurrence, initialAction: 'pay' | 'partial' | 'reschedule' | 'skip' = 'pay') => {
    const rem = Math.max(0, Number(occ.expectedAmount || 0) - Number(occ.paidAmount || 0));
    const defaultWallet = wallets.find((w) => w.isMain)?.id || wallets[0]?.id || '';
    setSettlingOcc(occ);
    setSettleAction(initialAction);
    setSettleAmount(
      initialAction === 'partial'
        ? (rem / 2).toFixed(2)
        : rem > 0
        ? rem.toFixed(2)
        : String(Number(occ.expectedAmount || 0).toFixed(2))
    );
    setSettleDate(
      initialAction === 'reschedule'
        ? (() => {
            const d = new Date(`${occ.expectedDate}T12:00:00Z`);
            d.setUTCDate(d.getUTCDate() + 7);
            return d.toISOString().slice(0, 10);
          })()
        : today
    );
    setSettleWalletId(defaultWallet);
    setSettleLinkedTxId('');
    setSettleNotes('');
  };
  const showNotice = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 3500);
  };
  const savePayroll = async () => {
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      showNotice('Enter a payroll amount greater than zero.');
      return;
    }
    const targetWalletId = scheduledPayrollWalletId || preferredPayrollWalletId || undefined;
    const chosenWallet = wallets.find((w) => w.id === targetWalletId);
    setSaving(true);
    try {
      await onCreatePayroll(selectedDate, parsedAmount, targetWalletId);
      await loadOccurrences();
      setAmount('');
      showNotice(
        chosenWallet
          ? `Payroll set for ${formatDate(selectedDate)} → ${chosenWallet.name}.`
          : `Payroll set for ${formatDate(selectedDate)}.`
      );
    } catch (error: any) {
      showNotice(error?.message || 'Could not save this payroll.');
    } finally {
      setSaving(false);
    }
  };
  const removePayroll = async () => {
    if (!selectedPayroll || !confirm(`Remove the payroll on ${formatDate(selectedDate)}?`)) return;
    setSaving(true);
    try {
      await onDeletePayroll(selectedPayroll.id);
      await loadOccurrences();
      showNotice('Payroll removed.');
    } catch (error: any) {
      showNotice(error?.message || 'Could not remove this payroll.');
    } finally {
      setSaving(false);
    }
  };

  const eventStyle: Record<EventKind, string> = {
    income: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
    expense: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400',
    transfer: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
    debt: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
    payroll: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300',
    goal: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400',
    subscription: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
    dca: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-semibold',
    investment: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 font-semibold',
    occurrence: 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300 font-semibold',
  };

  return (
    <div className="min-w-0 space-y-4">
      {notice && (
        <div className="fixed bottom-6 right-6 z-50 rounded-xl bg-gray-900 px-4 py-3 text-sm font-medium text-white shadow-lg dark:bg-gray-100 dark:text-gray-900">
          {notice}
        </div>
      )}

      {/* Sub-Tab Navigation Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-200 dark:border-gray-800 pb-3">
        <div>
          <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            Financial Calendar & Cash Flow
          </h2>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400">
            Payroll periods, event scheduling, and historical cash flow balance timeline
          </p>
        </div>

        {/* View Toggle */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700/60 self-start sm:self-auto">
          {(
            [
              { id: 'calendar', label: 'Calendar & Payday', icon: CalendarDays },
              { id: 'cashflow', label: 'Cash Flow Timeline', icon: TrendingUp },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`relative flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="calendar-subtab-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-gray-900 shadow-sm"
                  />
                )}
                <Icon className="relative z-10 w-3.5 h-3.5 shrink-0" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeSubTab === 'cashflow' ? (
        <CashFlowTab kpis={kpis || null} transactions={transactions} />
      ) : (
        <>
          {/* Payday Rollover & Cycle Closeout Assistant (mounted exclusively on Calendar to keep Overview clean) */}
          <PaydayCycleCloseoutBanner
            kpis={kpis}
            payrolls={payrolls}
            budgets={budgets}
            goals={goals}
            wallets={wallets}
            transactions={transactions}
            setActiveTab={setActiveTab}
            onDataChange={onDataChange}
          />

          {/* Recurring subscriptions monthly status banner */}
          {(() => {
            const monthSubEvents = visible.filter(
              (e) =>
                e.kind === 'subscription' ||
                (e.kind === 'occurrence' &&
                  e.occurrence?.sourceType === 'subscription' &&
                  e.occurrence.status !== 'skipped' &&
                  e.occurrence.status !== 'cancelled')
            );
            const monthSubTotal = monthSubEvents.reduce((s, e) => s + (e.amount || 0), 0);
            if (monthSubEvents.length === 0) return null;
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-purple-50/80 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 px-4 py-2.5 text-xs text-purple-900 dark:text-purple-200 shadow-xs">
                <div className="flex items-center gap-2">
                  <Repeat className="h-4 w-4 text-purple-600 dark:text-purple-400 shrink-0" />
                  <span>
                    <strong>{monthSubEvents.length} Recurring Subscriptions</strong> scheduled for {monthLabel(ref.year, ref.month)} ({monthSubTotal.toFixed(2)} MAD committed drain)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('subscriptions')}
                  className="font-semibold text-purple-700 dark:text-purple-300 hover:underline flex items-center gap-1"
                >
                  <span>Manage Subscriptions Tab</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
            <div>
              <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">Payday & Cycle Schedule</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">Select one day each month to set its payroll. Consecutive payrolls define your financial periods.</p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" onClick={() => navigate(-1)}><ChevronLeft className="h-4 w-4" /></Button>
              <Button variant="outline" onClick={() => setRef({ year: now.getUTCFullYear(), month: now.getUTCMonth() })}>{monthLabel(ref.year, ref.month)}</Button>
              <Button variant="outline" size="icon" onClick={() => navigate(1)}><ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="min-w-0 overflow-hidden lg:col-span-2">
              <CardContent className="p-2 sm:p-4">
                <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border bg-gray-200 dark:border-gray-800 dark:bg-gray-800">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
                    <div key={day} className="bg-gray-50 py-2 text-center text-[10px] font-semibold text-gray-500 dark:bg-gray-900 dark:text-gray-400 sm:text-xs">{day}</div>
                  ))}
                  {Array.from({ length: offset }, (_, index) => (
                    <div key={`blank-${index}`} className="min-h-20 bg-white dark:bg-gray-950" />
                  ))}
                  {Array.from({ length: days }, (_, index) => {
                    const day = index + 1;
                    const key = dateKey(new Date(Date.UTC(ref.year, ref.month, day)));
                    const dayEvents = visible.filter((event) => event.date === key);
                    return (
                      <button
                        key={key}
                        onClick={() => selectDay(key)}
                        className={`min-h-20 min-w-0 bg-white p-1 text-left align-top dark:bg-gray-950 sm:min-h-28 sm:p-2 ${selectedDate === key ? 'ring-2 ring-inset ring-indigo-600 dark:ring-indigo-400' : ''}`}
                      >
                        <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs ${key === today ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 dark:text-gray-400'}`}>{day}</span>
                        <div className="mt-1 space-y-1">
                          {dayEvents.slice(0, 3).map((event) => (
                            <div key={event.id} className={`truncate rounded px-1 py-0.5 text-[9px] font-medium sm:text-[10px] ${eventStyle[event.kind]}`}>
                              {event.kind === 'income' ? '+' : event.kind === 'expense' ? '−' : event.kind === 'payroll' ? '◆ ' : event.kind === 'goal' ? '★ ' : event.kind === 'dca' || event.kind === 'investment' ? '📈 ' : ''}
                              {event.amount ? `${event.amount} ` : ''}
                              {event.title}
                            </div>
                          ))}
                          {dayEvents.length > 3 && <p className="text-[10px] text-gray-500 dark:text-gray-400">+{dayEvents.length - 3} more</p>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Payroll Verification &amp; Setup</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="font-medium text-gray-900 dark:text-gray-100">{formatDate(selectedDate)}</p>
                {selectedPayroll ? (
                  <>
                    <div className="rounded-lg bg-violet-50 p-3 dark:bg-violet-950/50 space-y-2 border border-violet-200/70 dark:border-violet-800/40">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium uppercase tracking-wide text-violet-600 dark:text-violet-300">
                          {selectedPayroll.status === 'confirmed' || selectedPayroll.status === 'matched' || generatedTransaction
                            ? 'Confirmed Salary Inflow'
                            : 'Expected Scheduled Payroll'}
                        </p>
                        <span
                          className={`text-[11px] font-semibold uppercase tracking-wide ${
                            selectedPayroll.status === 'confirmed' || selectedPayroll.status === 'matched' || generatedTransaction
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {selectedPayroll.status || (generatedTransaction ? 'confirmed' : 'expected')}
                        </span>
                      </div>
                      <p className="text-lg font-bold tabular-nums text-violet-900 dark:text-violet-100">
                        +{Number(selectedPayroll.confirmedAmount || selectedPayroll.amount).toFixed(2)} MAD
                      </p>

                      {/* Explicit Destination Bank Account / Wallet Display & Pre-Confirmation Switcher */}
                      <div className="pt-1 border-t border-violet-200/60 dark:border-violet-800/40 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-violet-700 dark:text-violet-300 font-medium flex items-center gap-1">
                            <Landmark className="h-3.5 w-3.5 shrink-0" />
                            <span>Destination Account</span>
                          </span>
                          <span className="font-semibold text-violet-950 dark:text-violet-100 truncate">
                            {resolvedPayrollWallet
                              ? `${resolvedPayrollWallet.name} · ${resolvedPayrollWallet.type}`
                              : selectedPayroll.walletName || 'Unassigned'}
                          </span>
                        </div>
                        {!generatedTransaction &&
                          selectedPayroll.status !== 'confirmed' &&
                          selectedPayroll.status !== 'matched' &&
                          onUpdatePayroll &&
                          sortedPayrollWallets.length > 0 && (
                            <div>
                              <label
                                htmlFor="expected-payroll-wallet"
                                className="sr-only"
                              >
                                Change expected payroll destination bank account
                              </label>
                              <select
                                id="expected-payroll-wallet"
                                value={selectedPayroll.walletId || resolvedPayrollWalletId || ''}
                                disabled={saving}
                                onChange={async (e) => {
                                  const nextWalletId = e.target.value;
                                  const nextWallet = wallets.find((w) => w.id === nextWalletId);
                                  setConfirmedPayrollWalletId(nextWalletId);
                                  setSaving(true);
                                  try {
                                    await onUpdatePayroll(selectedPayroll.id, { walletId: nextWalletId || null });
                                    showNotice(
                                      nextWallet
                                        ? `Expected payroll destination set to ${nextWallet.name} (${nextWallet.type}).`
                                        : 'Expected payroll destination updated.'
                                    );
                                  } catch (err: any) {
                                    showNotice(err?.message || 'Could not update deposit bank account.');
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                className="w-full rounded-md border border-violet-200 bg-white px-2.5 py-1 text-xs text-gray-900 dark:border-violet-700/60 dark:bg-gray-900 dark:text-gray-100"
                              >
                                {sortedPayrollWallets.map((w) => (
                                  <option key={w.id} value={w.id}>
                                    {formatWalletOption(w)}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                      </div>

                      {selectedPayroll.varianceAmount && Math.abs(Number(selectedPayroll.varianceAmount)) > 0.01 && (
                        <p className="text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                          Variance vs Expected ({Number(selectedPayroll.amount).toFixed(0)} MAD):{' '}
                          {Number(selectedPayroll.varianceAmount) > 0 ? '+' : ''}
                          {Number(selectedPayroll.varianceAmount).toFixed(2)} MAD
                        </p>
                      )}
                      <p className="text-xs text-violet-700 dark:text-violet-300">
                        {generatedTransaction || selectedPayroll.status === 'confirmed' || selectedPayroll.status === 'matched'
                          ? `Confirmed and deposited into ${resolvedPayrollWallet ? `${resolvedPayrollWallet.name} (${resolvedPayrollWallet.type})` : selectedPayroll.walletName || 'your selected account'} & double-entry ledger.`
                          : `Expected salary does not count as received cash until you confirm receipt into ${resolvedPayrollWallet ? resolvedPayrollWallet.name : 'your bank account'}.`}
                      </p>
                    </div>
                    {generatedTransaction ? (
                      <Button className="w-full" variant="outline" onClick={() => openTransaction(generatedTransaction.id)}>
                        <Landmark className="mr-2 h-4 w-4" />Open payroll transaction
                      </Button>
                    ) : (
                      <div className="space-y-2 pt-1">
                        <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                          Confirm Actual Received Salary (MAD)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={confirmedPayrollInput}
                          onChange={(e) => setConfirmedPayrollInput(e.target.value)}
                          placeholder={String(selectedPayroll.amount)}
                          className="w-full rounded-md border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-900 tabular-nums dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-400 mb-0.5">
                              Received Date
                            </label>
                            <input
                              type="date"
                              value={confirmedPayrollDate}
                              onChange={(e) => setConfirmedPayrollDate(e.target.value)}
                              className="w-full rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-400 mb-0.5">
                              Deposit Bank / Account
                            </label>
                            <select
                              value={confirmedPayrollWalletId}
                              onChange={(e) => setConfirmedPayrollWalletId(e.target.value)}
                              className="w-full rounded-md border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                            >
                              {sortedPayrollWallets.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {formatWalletOption(w)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={payrollVarianceNotes}
                          onChange={(e) => setPayrollVarianceNotes(e.target.value)}
                          placeholder="Variance / bonus notes (optional)"
                          className="w-full rounded-md border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        />

                        {/* Live Pre-Confirm Closeout & Bank Flow Preview */}
                        <div
                          data-testid="payroll-closeout-preview"
                          className="rounded-lg border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/25 p-2.5 space-y-2 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-indigo-900 dark:text-indigo-200 flex items-center gap-1">
                              <ShieldCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              Closeout &amp; Bank Flow Preview
                            </span>
                            {previewLoading && (
                              <span className="text-[10px] text-indigo-600 dark:text-indigo-300">Updating…</span>
                            )}
                          </div>

                          <label className="flex items-center gap-2 text-[11px] text-gray-700 dark:text-gray-300 cursor-pointer">
                            <input
                              data-testid="payroll-run-closeout-toggle"
                              type="checkbox"
                              checked={runCloseoutSweep}
                              onChange={(e) => setRunCloseoutSweep(e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Run end-of-cycle sweep &amp; wallet recovery on confirm</span>
                          </label>

                          {closeoutPreview && (
                            <div className="space-y-1.5 pt-1 border-t border-indigo-200/60 dark:border-indigo-800/50">
                              {closeoutPreview.daysShifted !== 0 && (
                                <p className="rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-2 py-1 text-[11px] text-amber-800 dark:text-amber-200">
                                  {closeoutPreview.daysShifted < 0
                                    ? `Arriving ${Math.abs(closeoutPreview.daysShifted)}d early — moves this payroll from ${closeoutPreview.plannedDate} to ${closeoutPreview.effectiveDate} and cancels the ${closeoutPreview.plannedDate} auto-deposit.`
                                    : `Arriving ${closeoutPreview.daysShifted}d later — moves this payroll from ${closeoutPreview.plannedDate} to ${closeoutPreview.effectiveDate}.`}
                                </p>
                              )}

                              {closeoutPreview.protectedPayablesMad > 0 && (
                                <div className="flex items-center justify-between gap-2 text-amber-800 dark:text-amber-300">
                                  <span>
                                    Protected bills due before {closeoutPreview.plannedDate} ({closeoutPreview.protectedBills.length})
                                  </span>
                                  <span className="font-mono font-semibold tabular-nums">
                                    {closeoutPreview.protectedPayablesMad.toFixed(0)} MAD kept
                                  </span>
                                </div>
                              )}

                              {closeoutPreview.sweeps.length > 0 ? (
                                <div className="space-y-0.5">
                                  {closeoutPreview.sweeps.map((sw) => (
                                    <div key={sw.sourceWalletId} className="flex items-center justify-between gap-2 text-gray-700 dark:text-gray-300">
                                      <span className="truncate flex items-center gap-1">
                                        <span>Sweep {sw.sourceWalletName}</span>
                                        <ArrowRight className="h-2.5 w-2.5 shrink-0 text-gray-400" />
                                        <span>{closeoutPreview.destinationWallet?.name || 'Savings'}</span>
                                      </span>
                                      <span className="font-mono font-semibold tabular-nums text-indigo-700 dark:text-indigo-300 shrink-0">
                                        {sw.amountMad.toFixed(0)} MAD
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-gray-500 dark:text-gray-400">
                                  {runCloseoutSweep
                                    ? closeoutPreview.alreadyClosedCycle
                                      ? 'This cycle was already swept.'
                                      : 'No positive spendable balance to sweep to Savings.'
                                    : 'End-of-cycle sweep skipped for this deposit.'}
                                </p>
                              )}

                              <div className="flex items-center justify-between gap-2 text-emerald-700 dark:text-emerald-300 font-medium">
                                <span>
                                  Deposit salary → {closeoutPreview.depositWallet?.name || 'Deposit Bank'}
                                </span>
                                <span className="font-mono font-semibold tabular-nums">
                                  +{closeoutPreview.salaryAmountMad.toFixed(0)} MAD
                                </span>
                              </div>

                              {closeoutPreview.recoveries.length > 0 && (
                                <div className="space-y-0.5">
                                  {closeoutPreview.recoveries.map((rec) => (
                                    <div key={rec.destinationCashWalletId} className="flex items-center justify-between gap-2 text-gray-700 dark:text-gray-300">
                                      <span className="truncate flex items-center gap-1">
                                        <span>Recover {rec.sourceBankWalletName}</span>
                                        <ArrowRight className="h-2.5 w-2.5 shrink-0 text-gray-400" />
                                        <span>{rec.destinationCashWalletName}</span>
                                      </span>
                                      <span className="font-mono font-semibold tabular-nums text-violet-700 dark:text-violet-300 shrink-0">
                                        {rec.amountMad.toFixed(0)} MAD
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}

                              <div className="flex items-center justify-between gap-2 pt-1 border-t border-indigo-200/60 dark:border-indigo-800/50 font-semibold text-gray-900 dark:text-white">
                                <span>Resulting {closeoutPreview.depositWallet?.name || 'Bank'} balance</span>
                                <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                  {closeoutPreview.projectedDepositWalletBalanceMad.toFixed(0)} MAD
                                </span>
                              </div>
                              <p className="text-[10px] text-gray-500 dark:text-gray-400">
                                Cycle cutoff: end-of-cycle sweep posts on the evening before payday; salary and all payday expenses open the new cycle.
                              </p>
                            </div>
                          )}
                        </div>

                        {(confirmBoundaryConflict || existingBoundaryIssues.length > 0) && (
                          <div
                            data-testid="payroll-boundary-warning"
                            className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 px-2.5 py-2 text-[11px] text-rose-800 dark:text-rose-200"
                          >
                            {confirmBoundaryConflict
                              ? confirmBoundaryConflict.message
                              : existingBoundaryIssues[0].message}
                          </div>
                        )}

                        <Button
                          data-testid="confirm-salary-receipt-btn"
                          className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
                          disabled={saving || Boolean(confirmBoundaryConflict)}
                          onClick={async () => {
                            setSaving(true);
                            try {
                              const actual = confirmedPayrollInput
                                ? parseFloat(confirmedPayrollInput)
                                : parseFloat(selectedPayroll.amount);
                              const chosenWalletId = confirmedPayrollWalletId || selectedPayroll.walletId || preferredPayrollWalletId || undefined;
                              const chosenWallet = wallets.find((w) => w.id === chosenWalletId);
                              const effectiveConfirmedDate = confirmedPayrollDate || selectedDate;
                              const payload = buildPayrollConfirmPayload({
                                confirmedAmount: actual,
                                confirmedDate: effectiveConfirmedDate,
                                walletId: chosenWalletId,
                                varianceNotes: payrollVarianceNotes || undefined,
                              });
                              const res = await dashboardService.confirmPayroll(
                                selectedPayroll.id,
                                { ...payload, skipCloseout: !runCloseoutSweep },
                                token
                              );
                              setConfirmedPayrollInput('');
                              setPayrollVarianceNotes('');
                              if (effectiveConfirmedDate) {
                                setSelectedDate(effectiveConfirmedDate);
                              }
                              await Promise.all([loadOccurrences(), Promise.resolve(onDataChange?.())]);
                              const varianceTxt =
                                Math.abs(Number(res.variance || 0)) > 0.01
                                  ? ` (variance ${Number(res.variance) > 0 ? '+' : ''}${Number(res.variance).toFixed(2)} MAD)`
                                  : '';
                              showNotice(
                                res.alreadyConfirmed
                                  ? 'Payroll was already confirmed in the ledger.'
                                  : `Payroll confirmed (+${actual.toFixed(2)} MAD${varianceTxt}) and deposited to ${chosenWallet?.name || 'wallet'}!`
                              );
                            } catch (err: any) {
                              showNotice(err?.message || 'Failed to confirm payroll');
                            } finally {
                              setSaving(false);
                            }
                          }}
                        >
                          <CheckCircle2 className="mr-2 h-4 w-4" />
                          Confirm Salary Receipt
                        </Button>
                        <Button className="w-full text-red-600" variant="outline" disabled={saving} onClick={removePayroll}>
                          <Trash2 className="mr-2 h-4 w-4" />Remove payroll
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-gray-500 dark:text-gray-400">Set this day as the one payroll for {monthLabel(ref.year, ref.month)} and choose which bank account or wallet it deposits into.</p>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1" htmlFor="payroll-amount">
                        Expected Payroll Amount (MAD)
                      </label>
                      <input
                        id="payroll-amount"
                        type="number"
                        min="0"
                        step="0.01"
                        value={amount}
                        onChange={(event) => setAmount(event.target.value)}
                        className="w-full rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 tabular-nums dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        placeholder="e.g. 8000"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1" htmlFor="payroll-wallet">
                        Deposit Bank Account / Wallet
                      </label>
                      <select
                        id="payroll-wallet"
                        value={scheduledPayrollWalletId || preferredPayrollWalletId}
                        onChange={(e) => setScheduledPayrollWalletId(e.target.value)}
                        className="w-full rounded-md border border-gray-200 bg-white px-2.5 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                      >
                        {sortedPayrollWallets.length === 0 ? (
                          <option value="">No wallets found — create one in Accounts &amp; Wallets</option>
                        ) : (
                          sortedPayrollWallets.map((w) => (
                            <option key={w.id} value={w.id}>
                              {formatWalletOption(w)}
                            </option>
                          ))
                        )}
                      </select>
                      <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                        This tells TrueSpend which bank account will receive your salary when confirmed.
                      </p>
                    </div>
                    <Button className="w-full" disabled={saving || sortedPayrollWallets.length === 0} onClick={savePayroll}>
                      <WalletCards className="mr-2 h-4 w-4" />{saving ? 'Saving…' : 'Set payroll day'}
                    </Button>
                  </>
                )}

                <div className="pt-2 border-t border-gray-100 dark:border-gray-800">
                  <button
                    type="button"
                    onClick={() => setShowOccurrences((prev) => !prev)}
                    className="w-full text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center justify-between"
                  >
                    <span>Unified Commitment Occurrences Ledger</span>
                    <span>{showOccurrences ? 'Hide' : 'Open'}</span>
                  </button>
                  {showOccurrences && (
                    <div className="mt-2 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-gray-500">Rolling horizon obligations &amp; income</span>
                        <button
                          type="button"
                          onClick={() => setShowAddRecurringIncome((v) => !v)}
                          className="text-[11px] font-semibold text-emerald-600 hover:underline"
                        >
                          {showAddRecurringIncome ? 'Close' : '+ Recurring Income'}
                        </button>
                      </div>

                      {showAddRecurringIncome && (
                        <div className="p-2 rounded border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-1.5">
                          <input
                            type="text"
                            placeholder="Title (e.g. Rental Income / Freelance)"
                            value={recIncomeTitle}
                            onChange={(e) => setRecIncomeTitle(e.target.value)}
                            className="w-full px-2 py-1 text-xs rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800"
                          />
                          <div className="flex gap-1.5">
                            <input
                              type="number"
                              placeholder="Amount (MAD)"
                              value={recIncomeAmount}
                              onChange={(e) => setRecIncomeAmount(e.target.value)}
                              className="flex-1 px-2 py-1 text-xs rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800"
                            />
                            <select
                              value={recIncomeCadence}
                              onChange={(e) => setRecIncomeCadence(e.target.value as any)}
                              className="px-2 py-1 text-xs rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800"
                            >
                              <option value="monthly">Monthly</option>
                              <option value="weekly">Weekly</option>
                              <option value="biweekly">Biweekly</option>
                              <option value="quarterly">Quarterly</option>
                              <option value="once">One-time</option>
                            </select>
                            <button
                              type="button"
                              onClick={async () => {
                                const amt = parseFloat(recIncomeAmount);
                                if (!recIncomeTitle.trim() || !Number.isFinite(amt) || amt <= 0) return;
                                await createRecurringIncome({
                                  title: recIncomeTitle.trim(),
                                  expectedAmount: amt,
                                  expectedDate: selectedDate,
                                  cadence: recIncomeCadence,
                                });
                                setRecIncomeTitle('');
                                setRecIncomeAmount('');
                                setShowAddRecurringIncome(false);
                                showNotice('Recurring income commitment scheduled!');
                              }}
                              className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-semibold"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5 max-h-56 overflow-y-auto">
                        {occurrences.slice(0, 12).map((occ) => (
                          <div
                            key={occ.id}
                            className="rounded border border-gray-100 dark:border-gray-800 p-2 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="truncate">
                                <p className="font-semibold text-gray-900 dark:text-white truncate">{occ.title}</p>
                                <p className="text-[10px] text-gray-500">
                                  {occ.expectedDate} · {occ.sourceType} · {occ.status}
                                  {occ.installmentNumber ? ` · #${occ.installmentNumber}` : ''}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="font-mono font-bold text-gray-900 dark:text-white">
                                  {Number(occ.expectedAmount || 0).toFixed(0)} {occ.currency || 'MAD'}
                                </span>
                                {Number(occ.paidAmount || 0) > 0 && (
                                  <p className="text-[10px] text-emerald-600 font-mono">
                                    Paid: {Number(occ.paidAmount).toFixed(0)}
                                  </p>
                                )}
                              </div>
                            </div>

                            {(Number(occ.principalComponent || 0) > 0 || Number(occ.interestComponent || 0) > 0) && (
                              <p className="text-[10px] text-indigo-600 dark:text-indigo-400 font-mono">
                                Principal {Number(occ.principalComponent || 0).toFixed(2)} · Interest {Number(occ.interestComponent || 0).toFixed(2)}
                              </p>
                            )}

                            {(occ.status === 'scheduled' || occ.status === 'partial' || occ.status === 'overdue') && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                <button
                                  type="button"
                                  disabled={occBusyId === occ.id}
                                  onClick={() => openSettlementModal(occ, 'pay')}
                                  className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold"
                                >
                                  Settle…
                                </button>
                                <button
                                  type="button"
                                  disabled={occBusyId === occ.id}
                                  onClick={() => openSettlementModal(occ, 'partial')}
                                  className="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-semibold"
                                >
                                  Partial…
                                </button>
                                <button
                                  type="button"
                                  disabled={occBusyId === occ.id}
                                  onClick={() => openSettlementModal(occ, 'reschedule')}
                                  className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-semibold"
                                >
                                  Reschedule…
                                </button>
                                <button
                                  type="button"
                                  disabled={occBusyId === occ.id}
                                  onClick={() => openSettlementModal(occ, 'skip')}
                                  className="px-2 py-0.5 rounded bg-gray-500 text-white text-[10px] font-semibold"
                                >
                                  Skip…
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle>{formatDate(selectedDate)}</CardTitle></CardHeader>
            <CardContent>
              {selected.length ? (
                <div className="space-y-2">
                  {selectedPayroll && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-violet-200 dark:border-violet-900/60 bg-violet-50/40 dark:bg-violet-950/20 p-3.5">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-gray-900 dark:text-gray-100">
                          {selectedPayroll.status === 'confirmed' || selectedPayroll.status === 'matched' || generatedTransaction
                            ? 'Confirmed Salary Deposit'
                            : 'Expected Scheduled Payroll'}
                        </p>
                        <p className="text-xs text-gray-600 dark:text-gray-400">
                          Destination: <strong>{resolvedPayrollWallet ? `${resolvedPayrollWallet.name} (${resolvedPayrollWallet.type})` : selectedPayroll.walletName || 'Unassigned'}</strong>
                          {' · '}
                          <span className="uppercase">{selectedPayroll.status || (generatedTransaction ? 'confirmed' : 'expected')}</span>
                        </p>
                      </div>
                      <span className="font-mono font-bold tabular-nums text-sm text-violet-800 dark:text-violet-200 shrink-0">
                        +{Number(selectedPayroll.confirmedAmount || selectedPayroll.amount).toFixed(2)} MAD
                      </span>
                    </div>
                  )}
                  {selected.filter((event) => event.kind !== 'payroll').map((event) => {
                    if (event.kind === 'subscription' && event.subscription) {
                      const sub = event.subscription;
                      const isVarBill = isVariableSubscription(sub);
                      const isPromptingVar = varPaySubId === sub.id;
                      const linkedWallet = wallets.find((w) => w.id === sub.walletId) || wallets.find((w) => w.isMain) || wallets[0];
                      const isShort = linkedWallet && linkedWallet.balance < (event.amount || 0);

                      return (
                        <div
                          key={event.id}
                          className="rounded-xl border border-purple-200 dark:border-purple-900/60 bg-gradient-to-r from-purple-50/60 via-white to-white dark:from-purple-950/20 dark:via-gray-900 dark:to-gray-900 p-3.5 shadow-xs transition-all hover:border-purple-300 dark:hover:border-purple-800"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-100 dark:bg-purple-900/60 text-xl shadow-xs">
                                {sub.icon || '📱'}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h4 className="font-bold text-sm text-gray-900 dark:text-gray-100 truncate">
                                    {sub.name}
                                  </h4>
                                  <span className="text-[11px] font-medium text-purple-700 dark:text-purple-300">
                                    {isVarBill ? `Variable · ${sub.billingCycle}` : `Recurring · ${sub.billingCycle}`}
                                  </span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                                  <div className="flex items-center gap-1.5">
                                    <WalletCards className="h-3.5 w-3.5 text-gray-400" />
                                    <span>
                                      Charged to: <strong>{linkedWallet?.name || 'Default Bank'}</strong>
                                    </span>
                                    {linkedWallet && (
                                      <span className={`text-[11px] font-semibold ${isShort ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-emerald-600 dark:text-emerald-400'}`}>
                                        ({linkedWallet.balance.toFixed(2)} MAD bal {isShort ? '— Low Funds' : ''})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 flex-wrap">
                              <span className="font-bold font-mono tabular-nums text-base text-gray-900 dark:text-gray-100">
                                −{isVarBill ? '~' : ''}{event.amount?.toFixed(2)} MAD
                              </span>
                              {onPaySubscription && !isPromptingVar && (
                                <Button
                                  size="sm"
                                  disabled={payingSubId === sub.id}
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    if (isVarBill) {
                                      setVarPaySubId(sub.id);
                                      setVarPayAmount((event.amount ?? parseFloat(sub.amount) ?? 0).toFixed(2));
                                      return;
                                    }
                                    setPayingSubId(sub.id);
                                    try {
                                      await onPaySubscription(sub.id, {
                                        walletId: sub.walletId || linkedWallet?.id,
                                        date: selectedDate,
                                      });
                                      showNotice(`Paid ${sub.name} (${event.amount?.toFixed(2)} MAD) via ${linkedWallet?.name || 'wallet'}!`);
                                    } catch (err: any) {
                                      showNotice(err.message || 'Payment failed');
                                    } finally {
                                      setPayingSubId(null);
                                    }
                                  }}
                                  className="bg-purple-600 hover:bg-purple-700 text-white text-xs h-8 shadow-xs flex items-center gap-1"
                                >
                                  <Zap className="h-3.5 w-3.5" />
                                  <span>{payingSubId === sub.id ? 'Paying…' : isVarBill ? 'Log Bill' : 'Pay Now'}</span>
                                </Button>
                              )}
                              {onPaySubscription && isPromptingVar && (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    value={varPayAmount}
                                    onChange={(e) => setVarPayAmount(e.target.value)}
                                    placeholder="Actual MAD"
                                    className="w-24 h-8 rounded-lg border border-amber-400 dark:border-amber-700 bg-white dark:bg-gray-800 px-2 text-xs font-mono tabular-nums text-gray-900 dark:text-gray-100"
                                  />
                                  <Button
                                    size="sm"
                                    disabled={payingSubId === sub.id}
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      const parsed = parseFloat(varPayAmount);
                                      if (!Number.isFinite(parsed) || parsed <= 0) return;
                                      setPayingSubId(sub.id);
                                      try {
                                        await onPaySubscription(sub.id, {
                                          walletId: sub.walletId || linkedWallet?.id,
                                          date: selectedDate,
                                          amount: parsed,
                                          baselineUpdateMode: sub.autoUpdateBaseline ? 'rolling_avg' : 'keep',
                                        });
                                        setVarPaySubId(null);
                                        showNotice(`Logged variable bill ${sub.name} (${parsed.toFixed(2)} MAD) via ${linkedWallet?.name || 'wallet'}!`);
                                      } catch (err: any) {
                                        showNotice(err.message || 'Payment failed');
                                      } finally {
                                        setPayingSubId(null);
                                      }
                                    }}
                                    className="bg-amber-600 hover:bg-amber-700 text-white text-xs h-8 px-2.5"
                                  >
                                    {payingSubId === sub.id ? '…' : 'Confirm'}
                                  </Button>
                                  <button
                                    type="button"
                                    onClick={() => setVarPaySubId(null)}
                                    className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                                    title="Cancel"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setActiveTab('subscriptions')}
                                className="text-xs h-8 text-gray-600 dark:text-gray-300"
                              >
                                Manage
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    if (event.kind === 'occurrence' && event.occurrence) {
                      const occ = event.occurrence;
                      const isActionable = occ.status === 'scheduled' || occ.status === 'partial' || occ.status === 'overdue';
                      return (
                        <div
                          key={event.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/40 dark:bg-teal-950/20 p-3.5"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-gray-900 dark:text-white truncate">{occ.title}</p>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                              {occ.sourceType.replace(/_/g, ' ')} · Status: <strong className="uppercase">{occ.status}</strong>
                              {Number(occ.paidAmount || 0) > 0 ? ` · Paid ${Number(occ.paidAmount).toFixed(2)} ${occ.currency || 'MAD'}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono font-bold text-sm text-gray-900 dark:text-white">
                              {Number(occ.expectedAmount || 0).toFixed(2)} {occ.currency || 'MAD'}
                            </span>
                            {isActionable && (
                              <Button
                                size="sm"
                                className="h-8 text-xs bg-teal-600 hover:bg-teal-700 text-white"
                                onClick={() => openSettlementModal(occ, 'pay')}
                              >
                                Settle…
                              </Button>
                            )}
                            {occ.linkedTransactionId && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 text-xs"
                                onClick={() => openTransaction(occ.linkedTransactionId!)}
                              >
                                Open Tx
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <button
                        key={event.id}
                        onClick={() =>
                          event.transactionId
                            ? openTransaction(event.transactionId)
                            : event.debtId
                            ? setActiveTab('debts')
                            : event.kind === 'dca' || event.kind === 'investment'
                            ? setActiveTab('investments')
                            : undefined
                        }
                        className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800/50"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900 dark:text-gray-100">{event.title}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {event.kind === 'dca' ? 'Recommended 15% Payday Stock Allocation • Click to open Stocks' : event.kind}
                          </p>
                        </div>
                        <span className="shrink-0 font-semibold text-gray-900 dark:text-gray-100">
                          {event.amount ? `${event.kind === 'income' ? '+' : event.kind === 'expense' || event.kind === 'subscription' ? '−' : ''}${event.amount.toFixed(2)} MAD` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="py-2 text-sm text-gray-500 dark:text-gray-400">No other financial activity.</p>
              )}
            </CardContent>
          </Card>

          {/* Interactive Commitment Settlement Modal */}
          {settlingOcc && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
              onClick={() => setSettlingOcc(null)}
            >
              <form
                onClick={(e) => e.stopPropagation()}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const parsedAmount = Number(settleAmount);
                  try {
                    await settleOccurrence(settlingOcc.id, {
                      action: settleAction,
                      ...((settleAction === 'pay' || settleAction === 'partial') && Number.isFinite(parsedAmount) && parsedAmount > 0
                        ? { actualAmount: parsedAmount }
                        : {}),
                      ...((settleAction === 'pay' || settleAction === 'partial') && settleDate
                        ? { actualDate: settleDate }
                        : {}),
                      ...(settleAction === 'reschedule' && settleDate
                        ? { newDate: settleDate }
                        : {}),
                      ...((settleAction === 'pay' || settleAction === 'partial') && settleWalletId && !settleLinkedTxId
                        ? { walletId: settleWalletId }
                        : {}),
                      ...(settleLinkedTxId ? { linkedTransactionId: settleLinkedTxId } : {}),
                      ...(settleNotes.trim()
                        ? { notes: settleNotes.trim(), reason: settleNotes.trim(), varianceNotes: settleNotes.trim() }
                        : {}),
                    });
                    showNotice(`Updated commitment: ${settlingOcc.title}`);
                    setSettlingOcc(null);
                  } catch (err: any) {
                    showNotice(err?.message || 'Could not settle commitment.');
                  }
                }}
                className="w-full max-w-md rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 shadow-2xl space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-gray-900 dark:text-white">
                      Commitment Settlement Drawer
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {settlingOcc.title} · Expected {Number(settlingOcc.expectedAmount || 0).toFixed(2)} {settlingOcc.currency || 'MAD'} on {settlingOcc.expectedDate}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSettlingOcc(null)}
                    className="p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {(['pay', 'partial', 'reschedule', 'skip'] as const).map((action) => (
                    <button
                      key={action}
                      type="button"
                      onClick={() => setSettleAction(action)}
                      className={`px-2 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        settleAction === action
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700'
                      }`}
                    >
                      {action === 'pay' ? 'Pay Full' : action === 'partial' ? 'Partial' : action === 'reschedule' ? 'Move Date' : 'Skip'}
                    </button>
                  ))}
                </div>

                {(settleAction === 'pay' || settleAction === 'partial') && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                          Actual Amount ({settlingOcc.currency || 'MAD'})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          required
                          value={settleAmount}
                          onChange={(e) => setSettleAmount(e.target.value)}
                          className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm font-mono text-gray-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                          Actual Date
                        </label>
                        <input
                          type="date"
                          required
                          value={settleDate}
                          onChange={(e) => setSettleDate(e.target.value)}
                          className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm text-gray-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                        Link Existing Transaction (Optional)
                      </label>
                      <select
                        value={settleLinkedTxId}
                        onChange={(e) => setSettleLinkedTxId(e.target.value)}
                        className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-xs text-gray-900 dark:text-white"
                      >
                        <option value="">Create new wallet transaction automatically</option>
                        {transactions.slice(0, 20).map((tx) => (
                          <option key={tx.id} value={tx.id}>
                            {tx.createdAt.slice(0, 10)} · {tx.notes || tx.category} · {Number(tx.amount).toFixed(2)} MAD
                          </option>
                        ))}
                      </select>
                    </div>

                    {!settleLinkedTxId && (
                      <div>
                        <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                          Wallet / Account
                        </label>
                        <select
                          value={settleWalletId}
                          onChange={(e) => setSettleWalletId(e.target.value)}
                          className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm text-gray-900 dark:text-white"
                        >
                          {wallets.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name} ({w.balance.toFixed(2)} {w.currency || 'MAD'})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {settleAction === 'reschedule' && (
                  <div>
                    <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                      New Expected Date
                    </label>
                    <input
                      type="date"
                      required
                      value={settleDate}
                      onChange={(e) => setSettleDate(e.target.value)}
                      className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm text-gray-900 dark:text-white"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                    {settleAction === 'skip' || settleAction === 'reschedule' ? 'Reason (Optional)' : 'Notes / Variance Notes (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={settleNotes}
                    onChange={(e) => setSettleNotes(e.target.value)}
                    placeholder="Add context for the audit log..."
                    className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm text-gray-900 dark:text-white"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <Button type="button" variant="outline" size="sm" onClick={() => setSettlingOcc(null)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={occBusyId === settlingOcc.id}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    {occBusyId === settlingOcc.id ? 'Saving...' : 'Confirm Action'}
                  </Button>
                </div>
              </form>
            </div>
          )}
        </>
      )}
    </div>
  );
};
