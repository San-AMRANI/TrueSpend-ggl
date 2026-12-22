import React, { useMemo, useState } from 'react';
import {
  Wallet as WalletIcon,
  AlertTriangle,
  ShieldCheck,
  ArrowRightLeft,
  Calendar,
  CreditCard,
  PiggyBank,
  TrendingUp,
  Info,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/Card';
import { StatusBadge } from '../ui/StatusBadge';
import type { Debt, Payroll, Subscription, Transaction, Wallet } from '../../types';
import {
  computeWalletForecast,
  type WalletForecastEventInput,
  type WalletForecastHorizonDays,
  type WalletForecastScenario,
} from '../../features/forecasting/domain/walletForecastEngine';

interface WalletForecastPanelProps {
  wallets: Wallet[];
  payrolls: Payroll[];
  subscriptions: Subscription[];
  debts: Debt[];
  transactions: Transaction[];
}

function addMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map((n) => Number.parseInt(n, 10));
  return new Date(Date.UTC(y || 2026, (m || 1) - 1 + months, Math.min(d || 1, 28)))
    .toISOString()
    .slice(0, 10);
}

function expandSubscriptionDates(
  nextBillingDate: string | undefined,
  cycle: string | undefined,
  asOfDate: string,
  horizonDays: number
): string[] {
  if (!nextBillingDate) return [];
  const start = nextBillingDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return [];
  const [y, m, d] = asOfDate.split('-').map(Number);
  const end = new Date(Date.UTC(y, m - 1, d + horizonDays)).toISOString().slice(0, 10);

  const lower = (cycle || 'Monthly').toLowerCase();
  const out: string[] = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 16) {
    guard += 1;
    if (cursor >= asOfDate) out.push(cursor);
    if (lower.includes('week')) {
      const [cy, cm, cd] = cursor.split('-').map(Number);
      cursor = new Date(Date.UTC(cy, cm - 1, cd + 7)).toISOString().slice(0, 10);
    } else if (lower.includes('year') || lower.includes('annual')) {
      cursor = addMonths(cursor, 12);
    } else if (lower.includes('quarter')) {
      cursor = addMonths(cursor, 3);
    } else {
      cursor = addMonths(cursor, 1);
    }
  }
  return out;
}

export const WalletForecastPanel: React.FC<WalletForecastPanelProps> = ({
  wallets,
  payrolls,
  subscriptions,
  debts,
  transactions,
}) => {
  const [horizonDays, setHorizonDays] = useState<WalletForecastHorizonDays>(30);
  const [scenario, setScenario] = useState<WalletForecastScenario>('expected');
  const [selectedWalletId, setSelectedWalletId] = useState<string | null>(null);

  const forecast = useMemo(() => {
    const asOfDate = new Date().toISOString().slice(0, 10);
    const events: WalletForecastEventInput[] = [];

    for (const p of payrolls) {
      if (p.status === 'matched') continue;
      const dueDate = String(p.scheduledFor || '').slice(0, 10);
      const amt = Number.parseFloat(String(p.confirmedAmount ?? p.amount ?? 0)) || 0;
      if (!dueDate || amt <= 0) continue;
      events.push({
        id: `payroll:${p.id}`,
        eventType: 'payroll',
        sourceType: 'payroll',
        sourceId: p.id,
        date: dueDate,
        sourceWalletId: p.walletId || null,
        amountMad: amt,
        direction: 'inflow',
        layer: 'expected',
        confirmed: p.status === 'confirmed',
        title: p.walletName ? `Payroll (${p.walletName})` : 'Scheduled Payroll',
      });
    }

    for (const sub of subscriptions) {
      if (String(sub.status || '').toLowerCase() !== 'active') continue;
      const amt = Number.parseFloat(String(sub.amount ?? 0)) || 0;
      if (amt <= 0) continue;
      const dates = expandSubscriptionDates(
        sub.nextBillingDate || undefined,
        sub.billingCycle,
        asOfDate,
        horizonDays
      );
      for (const dt of dates) {
        events.push({
          id: `sub:${sub.id}:${dt}`,
          eventType: 'subscription',
          sourceType: 'subscription',
          sourceId: sub.id,
          date: dt,
          sourceWalletId: sub.walletId || null,
          amountMad: amt,
          direction: 'outflow',
          layer: 'scheduled',
          confirmed: true,
          title: sub.name || 'Subscription',
        });
      }
    }

    const defaultLiquidWallet =
      wallets.find((w) => w.isMain) || wallets.find((w) => w.type === 'Bank') || wallets[0];

    for (const d of debts) {
      if (d.status !== 'Pending' || !d.dueDate) continue;
      const dueDate = String(d.dueDate).slice(0, 10);
      const remaining = Math.max(0, Number.parseFloat(String(d.remainingBalance ?? 0)) || 0);
      if (remaining <= 0) continue;
      events.push({
        id: `debt:${d.id}`,
        eventType: 'debt_installment',
        sourceType: 'debt',
        sourceId: d.id,
        date: dueDate,
        sourceWalletId: defaultLiquidWallet?.id || null,
        amountMad: remaining,
        direction: d.type === 'Receivable' ? 'inflow' : 'outflow',
        layer: d.type === 'Receivable' ? 'scenario' : 'scheduled',
        confirmed: d.type === 'Payable',
        title: `${d.type === 'Receivable' ? 'Collect from' : 'Pay'} ${d.contactName}`,
      });
    }

    return computeWalletForecast({
      asOfDate,
      horizonDays,
      scenario,
      wallets: wallets.map((w) => ({
        id: w.id,
        name: w.name,
        type: w.type,
        accountSubtype: w.accountSubtype,
        balance: w.balance,
        currency: w.currency,
        isMain: w.isMain,
      })),
      events,
      postedTransactionIds: transactions.map((t) => t.id),
    });
  }, [wallets, payrolls, subscriptions, debts, transactions, horizonDays, scenario]);

  const activeWallet =
    forecast.wallets.find((w) => w.walletId === selectedWalletId) || forecast.wallets[0] || null;

  return (
    <div className="space-y-4">
      {/* Controls & Consolidated Reconciliation Strip */}
      <Card className="border-indigo-200/70 dark:border-indigo-900/50">
        <CardHeader className="pb-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <WalletIcon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                Wallet-by-Wallet Cash Runway ({horizonDays} Days)
              </CardTitle>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Each account tracks its own inflows, outflows, and transfers independently—Bank cash never silently covers Cash or Reserve shortfalls.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg bg-gray-100 dark:bg-gray-800 p-0.5 text-xs">
                {([7, 30, 90] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setHorizonDays(days)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      horizonDays === days
                        ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-2xs'
                        : 'text-gray-600 dark:text-gray-400'
                    }`}
                  >
                    {days}d
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-lg bg-gray-100 dark:bg-gray-800 p-0.5 text-xs">
                {(
                  [
                    { id: 'expected', label: 'Expected' },
                    { id: 'conservative', label: 'Conservative' },
                    { id: 'optimistic', label: 'Optimistic' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setScenario(s.id)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      scenario === s.id
                        ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-2xs'
                        : 'text-gray-600 dark:text-gray-400'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Consolidated Reconciliation Totals */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">Spendable Liquid End</p>
              <p className="text-base font-bold font-mono tabular-nums text-gray-900 dark:text-white mt-0.5">
                {forecast.consolidated.liquidProjectedEndMad.toLocaleString(undefined, {
                  maximumFractionDigits: 2,
                })}{' '}
                MAD
              </p>
              <p className="text-[10px] text-gray-500 font-mono">
                Lowest {forecast.consolidated.liquidLowestMad.toFixed(0)} on {forecast.consolidated.liquidLowestDate}
              </p>
            </div>
            <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
                <PiggyBank className="h-3 w-3 text-emerald-500" />
                Protected Reserves
              </p>
              <p className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300 mt-0.5">
                {forecast.consolidated.protectedReservesProjectedEndMad.toLocaleString(undefined, {
                  maximumFractionDigits: 2,
                })}{' '}
                MAD
              </p>
              <p className="text-[10px] text-gray-500">Kept separate from daily cash</p>
            </div>
            <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
                <CreditCard className="h-3 w-3 text-rose-500" />
                Credit Liabilities
              </p>
              <p className="text-base font-bold font-mono tabular-nums text-rose-700 dark:text-rose-300 mt-0.5">
                {forecast.consolidated.creditLiabilitiesProjectedEndMad.toLocaleString(undefined, {
                  maximumFractionDigits: 2,
                })}{' '}
                MAD
              </p>
              <p className="text-[10px] text-gray-500">Never counted as cash</p>
            </div>
            <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-800/40 p-3">
              <p className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
                <ShieldCheck className="h-3 w-3 text-indigo-500" />
                Confidence &amp; Net Position
              </p>
              <p className="text-base font-bold font-mono tabular-nums text-gray-900 dark:text-white mt-0.5">
                {forecast.consolidated.netPositionProjectedEndMad.toLocaleString(undefined, {
                  maximumFractionDigits: 2,
                })}{' '}
                MAD
              </p>
              <p className="text-[10px] text-gray-500 capitalize">
                {forecast.consolidated.confidenceTier} confidence · transfers cancel to 0
              </p>
            </div>
          </div>

          {/* Per-Wallet Runway Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {forecast.wallets.map((w) => {
              const isSelected = activeWallet?.walletId === w.walletId;
              return (
                <button
                  key={w.walletId}
                  type="button"
                  onClick={() => setSelectedWalletId(w.walletId)}
                  className={`text-left rounded-xl border p-3.5 transition-all space-y-2 ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/25 ring-1 ring-indigo-500/30'
                      : w.shortfallWarning
                        ? 'border-rose-300 dark:border-rose-900/60 bg-rose-50/30 dark:bg-rose-950/15'
                        : 'border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:border-gray-300 dark:hover:border-gray-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                        {w.walletName}
                      </p>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        {w.walletType} · {w.accountingClass}
                      </p>
                    </div>
                    {w.shortfallWarning ? (
                      <StatusBadge status="negative" showDot>
                        Shortfall {w.shortfallDate}
                      </StatusBadge>
                    ) : w.isLiability ? (
                      <StatusBadge status="warning">Liability</StatusBadge>
                    ) : w.isProtectedReserve ? (
                      <StatusBadge status="info">Reserve</StatusBadge>
                    ) : (
                      <StatusBadge status="positive">Healthy</StatusBadge>
                    )}
                  </div>

                  <div className="flex items-baseline justify-between gap-2 pt-1">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-gray-400">
                        Opening → Projected
                      </p>
                      <p className="text-sm font-mono font-bold tabular-nums text-gray-900 dark:text-white">
                        {w.openingBalanceMad.toFixed(0)} → {w.projectedEndBalanceMad.toFixed(0)} MAD
                      </p>
                    </div>
                    <span
                      className={`text-xs font-mono font-semibold tabular-nums ${
                        w.isLiability
                          ? w.netChangeMad <= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                          : w.netChangeMad >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {w.netChangeMad >= 0 ? '+' : ''}
                      {w.netChangeMad.toFixed(0)} MAD
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 border-t border-gray-100 dark:border-gray-800 pt-1.5 font-mono tabular-nums">
                    <span>
                      Low: {w.lowestBalanceMad.toFixed(0)} MAD ({w.lowestBalanceDate.slice(5)})
                    </span>
                    <span>{w.events.length} scheduled</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Unassigned Wallet Events Warning */}
          {forecast.unassignedEvents.length > 0 && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-1.5">
              <p className="text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" />
                Unassigned Scheduled Items ({forecast.unassignedEvents.length})
              </p>
              <div className="space-y-1">
                {forecast.unassignedEvents.map((ev) => (
                  <div
                    key={ev.eventId}
                    className="flex items-center justify-between text-xs text-amber-900/90 dark:text-amber-200"
                  >
                    <span className="truncate">
                      {ev.date} · {ev.title} ({ev.reason})
                    </span>
                    <span className="font-mono font-semibold shrink-0 ml-2">
                      {ev.direction === 'inflow' ? '+' : '-'}
                      {ev.amountMad.toFixed(2)} MAD
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Selected Wallet Event Timeline */}
          {activeWallet && (
            <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-indigo-500" />
                  {activeWallet.walletName} — Scheduled Cash Timeline ({activeWallet.events.length} items)
                </p>
                <span className="text-[11px] text-gray-500 font-mono">
                  In +{activeWallet.totalInflowsMad.toFixed(0)} · Out -{activeWallet.totalOutflowsMad.toFixed(0)} MAD
                </span>
              </div>
              {activeWallet.events.length > 0 ? (
                <div className="divide-y divide-gray-100 dark:divide-gray-800 max-h-56 overflow-y-auto">
                  {activeWallet.events.map((ev) => (
                    <div
                      key={`${activeWallet.walletId}:${ev.eventId}`}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-gray-900 dark:text-white truncate flex items-center gap-1.5">
                          {ev.direction === 'transfer' && (
                            <ArrowRightLeft className="h-3 w-3 text-indigo-500 shrink-0" />
                          )}
                          <span>{ev.title}</span>
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {ev.date} · {ev.eventType.replace('_', ' ')} · {ev.layer}
                          {ev.counterpartyWalletName ? ` · via ${ev.counterpartyWalletName}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <p
                          className={`font-semibold ${
                            ev.signedImpactMad >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {ev.signedImpactMad >= 0 ? '+' : ''}
                          {ev.signedImpactMad.toFixed(2)} MAD
                        </p>
                        <p className="text-[10px] text-gray-400">
                          Bal {ev.runningBalanceMad.toFixed(2)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500 dark:text-gray-400 py-2 flex items-center gap-1.5">
                  <Info className="h-3.5 w-3.5" />
                  No scheduled inflows, bills, or transfers hit this wallet over the next {horizonDays} days.
                </p>
              )}
            </div>
          )}

          {forecast.consolidated.dataGaps.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400 pt-1">
              <TrendingUp className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
              {forecast.consolidated.dataGaps.join(' · ')}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
