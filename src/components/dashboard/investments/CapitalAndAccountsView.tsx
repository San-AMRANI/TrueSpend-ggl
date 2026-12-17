import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Lock,
  Plus,
  RefreshCw,
  Scale,
  AlertTriangle,
} from 'lucide-react';
import type {
  FundingReceivedAsset,
  InvestmentsData,
  InvestmentWalletSummary,
  WalletCapitalFlowEntry,
} from '../../../types';
import {
  DisplayCurrency,
  ReconcileModalDraft,
  TransferModalDraft,
  costBasisSourceLabel,
  formatDisplay,
  formatMad,
  formatQty,
  formatShortDate,
  formatSignedDisplay,
  formatSignedPct,
  formatSignedUsdExact,
  formatUsd,
  formatUsdExact,
  maskIfPrivate,
  priceSourceLabel,
  signedTextClass,
} from './formatters';
import { StockLogo, formatAssetPrimaryLabel } from './StockLogo';

interface CapitalAndAccountsViewProps {
  data: InvestmentsData;
  displayCurrency: DisplayCurrency;
  isPrivacyMode: boolean;
  onOpenTransfer: (draft: TransferModalDraft) => void;
  onOpenReconcile: (draft: ReconcileModalDraft) => void;
  onEditFundingReceipt?: (flow: WalletCapitalFlowEntry) => void;
  onOpenNewBrokerage: () => void;
  onSyncBinance?: (payload: {
    walletId?: string;
    mode: 'stablecoins_only' | 'full_spot_balance';
  }) => Promise<void>;
  onInspectSymbol: (symbol: string) => void;
  onOpenHistory?: () => void;
}

type FlowFilter =
  | 'ALL'
  | 'DEPOSIT_TO_INVESTMENT'
  | 'WITHDRAWAL_TO_BANK'
  | 'DIRECT_ASSET_PURCHASE'
  | 'DIVIDEND_OR_YIELD'
  | 'RECONCILIATION_ADJUSTMENT';

function flowDirectionLabel(dir: WalletCapitalFlowEntry['direction']): string {
  switch (dir) {
    case 'DEPOSIT_TO_INVESTMENT':
      return 'Deposit';
    case 'WITHDRAWAL_TO_BANK':
      return 'Withdrawal';
    case 'DIRECT_ASSET_PURCHASE':
      return 'Direct Buy';
    case 'DIVIDEND_OR_YIELD':
      return 'Dividend';
    case 'RECONCILIATION_ADJUSTMENT':
      return 'Reconciliation';
    case 'INTERNAL_INVESTMENT_TRANSFER':
      return 'Internal Transfer';
    default:
      return 'Movement';
  }
}

export const CapitalAndAccountsView: React.FC<CapitalAndAccountsViewProps> = ({
  data,
  displayCurrency,
  isPrivacyMode,
  onOpenTransfer,
  onOpenReconcile,
  onEditFundingReceipt,
  onOpenNewBrokerage,
  onSyncBinance,
  onInspectSymbol,
  onOpenHistory,
}) => {
  const [flowFilter, setFlowFilter] = useState<FlowFilter>('ALL');
  const [binanceScope, setBinanceScope] = useState<'stocks' | 'cash' | 'crypto' | 'all' | null>(null);
  const [showFeedDetails, setShowFeedDetails] = useState(false);
  const [syncingMode, setSyncingMode] = useState<string | null>(null);

  const usdToMad = data.rates?.USD_TO_MAD || 9.95;
  const moneyDec = displayCurrency === 'USD' ? 2 : 0;
  const madDec = (v: number) => (Math.abs(v % 1) > 0.004 ? 2 : 0);
  const fmt = (mad: number, dec = 2) =>
    maskIfPrivate(formatDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);
  const fmtSigned = (mad: number, dec = 2) =>
    maskIfPrivate(formatSignedDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);

  const invWallets = data.investmentWallets || [];
  const bankBreakdown = data.bankFundingBreakdown || [];
  const flows = data.walletCapitalFlows || [];
  const binance = data.binance;
  const bp = data.buyingPower;
  const fc = data.fundingConversion;

  const filteredFlows = useMemo(() => {
    if (flowFilter === 'ALL') return flows;
    return flows.filter((f) => f.direction === flowFilter);
  }, [flows, flowFilter]);

  const ledgerTotals = useMemo(() => {
    let signedMad = 0;
    let signedSpotUsd = 0;
    let includedCount = 0;
    let skippedInternalCount = 0;
    let hasHistoricalSpot = false;
    let signedMatchedUsd = 0;
    let matchedCount = 0;
    let eligibleCount = 0;
    let totalGapUsd = 0;
    let totalGapMad = 0;
    let hasGap = false;
    const matchedAssets = new Set<string>();
    for (const f of filteredFlows) {
      const isOut = f.direction === 'WITHDRAWAL_TO_BANK';
      const isRecon = f.direction === 'RECONCILIATION_ADJUSTMENT';
      const isReceiptEligible =
        f.direction === 'DEPOSIT_TO_INVESTMENT' || f.direction === 'WITHDRAWAL_TO_BANK';
      const skipInAll =
        flowFilter === 'ALL' &&
        (f.isExternal === false ||
          f.direction === 'INTERNAL_INVESTMENT_TRANSFER' ||
          f.direction === 'RECONCILIATION_ADJUSTMENT');
      if (skipInAll) {
        skippedInternalCount += 1;
        continue;
      }
      includedCount += 1;
      const rowSignedMad = isRecon ? f.amountMad : isOut ? -Math.abs(f.amountMad) : f.amountMad;
      signedMad += rowSignedMad;
      const hasReceipt =
        isReceiptEligible &&
        f.actualReceivedAmount !== null &&
        f.actualReceivedAmount !== undefined;
      const usesHistSpot = Boolean(
        hasReceipt && f.spotRateUsed && Math.abs(f.spotRateUsed - usdToMad) > 0.005
      );
      if (usesHistSpot) hasHistoricalSpot = true;
      const rowSpotUsd =
        hasReceipt && f.spotExpectedUsd !== undefined
          ? isOut
            ? -f.spotExpectedUsd
            : f.spotExpectedUsd
          : rowSignedMad / usdToMad;
      signedSpotUsd += rowSpotUsd;
      if (isReceiptEligible) {
        eligibleCount += 1;
        if (f.actualReceivedUsd !== null && f.actualReceivedUsd !== undefined) {
          matchedCount += 1;
          signedMatchedUsd += isOut ? -f.actualReceivedUsd : f.actualReceivedUsd;
          if (f.actualReceivedAsset) matchedAssets.add(f.actualReceivedAsset.toUpperCase());
        }
        if (f.fxGapUsd !== null && f.fxGapUsd !== undefined) {
          totalGapUsd += f.fxGapUsd;
          totalGapMad += f.fxGapMad ?? 0;
          hasGap = true;
        }
      }
    }
    const matchedUnit =
      matchedAssets.size === 1 && !matchedAssets.has('EUR')
        ? Array.from(matchedAssets)[0]
        : 'USD';
    return {
      signedMad,
      signedSpotUsd,
      includedCount,
      skippedInternalCount,
      hasHistoricalSpot,
      signedMatchedUsd,
      matchedCount,
      eligibleCount,
      matchedUnit,
      totalGapUsd,
      totalGapMad,
      hasGap,
    };
  }, [filteredFlows, flowFilter, usdToMad]);

  const binanceCounts = useMemo(() => {
    const list = (binance?.connected ? binance.balances : []) || [];
    const visible = list.filter((b) => b.valueMad >= 0.05 || (b.priceSource === 'unpriced' && b.total > 0));
    let stocks = 0;
    let cash = 0;
    let crypto = 0;
    for (const b of visible) {
      if (b.isStock || b.category === 'Tokenized Stocks & Equities') stocks += 1;
      else if (b.isStablecoinOrFiat) cash += 1;
      else crypto += 1;
    }
    return { stocks, cash, crypto, all: visible.length };
  }, [binance]);

  const effectiveBinanceScope: 'stocks' | 'cash' | 'crypto' | 'all' =
    binanceScope ?? (binanceCounts.stocks > 0 ? 'stocks' : 'all');

  const binanceBalances = useMemo(() => {
    if (!binance?.connected) return [];
    const list = binance.balances || [];
    return list
      .filter((b) => {
        if (b.valueMad < 0.05 && !(b.priceSource === 'unpriced' && b.total > 0)) return false;
        const isStock = Boolean(b.isStock || b.category === 'Tokenized Stocks & Equities');
        if (effectiveBinanceScope === 'stocks') return isStock;
        if (effectiveBinanceScope === 'cash') return !isStock && b.isStablecoinOrFiat;
        if (effectiveBinanceScope === 'crypto') return !isStock && !b.isStablecoinOrFiat;
        return true;
      })
      .sort((a, b) => b.valueMad - a.valueMad);
  }, [binance, effectiveBinanceScope]);

  const handleSync = async (
    mode: 'stablecoins_only' | 'full_spot_balance',
    walletId?: string
  ) => {
    if (!onSyncBinance) return;
    const key = `${mode}-${walletId || 'auto'}`;
    setSyncingMode(key);
    try {
      await onSyncBinance({ walletId, mode });
    } finally {
      setSyncingMode(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Per-Account Reconciliation Table */}
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Brokerage &amp; Investment Accounts ({invWallets.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Reconcile opening capital, deposits, withdrawals, ledger cash, and live asset values
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenTransfer({ direction: 'deposit' })}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <ArrowDownLeft className="h-3.5 w-3.5" />
              Deposit
            </button>
            <button
              type="button"
              onClick={() => onOpenTransfer({ direction: 'withdrawal' })}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              Withdraw
            </button>
            <button
              type="button"
              onClick={onOpenNewBrokerage}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              New Account
            </button>
          </div>
        </div>

        {invWallets.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            No investment wallets yet. Create one (e.g. Interactive Brokers, Attijari Bourse, or
            Binance Spot) to track live cash and bank deposits cleanly.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-4 pr-2.5 whitespace-nowrap">Account</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Opening</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Deposits</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Withdrawals</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Live Cash</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Equities</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Live Total</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Net P&amp;L</th>
                  <th className="py-2.5 pl-2.5 pr-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {invWallets.map((w: InvestmentWalletSummary) => {
                  const ledgerBal = w.ledgerBalanceMad ?? w.uninvestedCashMad;
                  const gap = w.reconciliationGapMad ?? 0;
                  const equities = w.investedEquitiesMad ?? w.investedStockValueMad ?? 0;
                  const crypto = w.investedCryptoMad ?? 0;
                  const pnl = w.netWalletPnlMad ?? 0;
                  const pnlPct = w.netWalletPnlPercent ?? 0;

                  return (
                    <tr
                      key={w.walletId}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 pl-4 pr-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {w.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {w.positionsCount} {w.positionsCount === 1 ? 'asset' : 'assets'}
                          {w.isBinanceConnected ? ' · Binance live linked' : ''}
                          {Math.abs(gap) >= 1 && (() => {
                            const explainedByP2p =
                              w.isBinanceConnected &&
                              Boolean(fc?.hasAnyTrackedReceipt) &&
                              data.capitalReconciliation?.unexplainedCashGapMad !== undefined &&
                              Math.abs(data.capitalReconciliation.unexplainedCashGapMad) <
                                Math.abs(gap) - 0.5;
                            return (
                              <span
                                className={`ml-1.5 inline-flex items-center gap-0.5 font-medium tabular-nums ${
                                  explainedByP2p
                                    ? 'text-slate-500 dark:text-slate-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {!explainedByP2p && <AlertTriangle className="h-3 w-3" />}
                                gap {fmtSigned(gap, moneyDec)}
                                {explainedByP2p ? ' (incl. P2P)' : ''}
                              </span>
                            );
                          })()}
                        </div>
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                        {fmt(w.openingCapitalMad ?? 0, moneyDec)}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {fmt(w.depositsInMad ?? 0, moneyDec)}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {fmt(w.withdrawalsOutMad ?? 0, moneyDec)}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                        {fmt(w.uninvestedCashMad, moneyDec)}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                        <div>{fmt(equities, moneyDec)}</div>
                        {crypto > 0.5 && (
                          <div className="text-[11px] text-slate-400">+{fmt(crypto, moneyDec)} other</div>
                        )}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100">
                        {fmt(w.liveValuationMad ?? w.totalAccountValueMad, moneyDec)}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap">
                        <div className={`font-medium ${signedTextClass(pnl)}`}>
                          {fmtSigned(pnl, moneyDec)}
                        </div>
                        <div className={`text-[11px] ${signedTextClass(pnl)}`}>
                          {isPrivacyMode ? '••%' : formatSignedPct(pnlPct)}
                        </div>
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenTransfer({ direction: 'deposit', investmentWalletId: w.walletId })
                            }
                            className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium whitespace-nowrap"
                          >
                            Fund
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenReconcile({
                                walletId: w.walletId,
                                walletName: w.name,
                                currentBalanceMad: ledgerBal,
                                suggestedBalanceMad: w.isBinanceConnected
                                  ? data.binance?.totalCombinedValueMad ?? w.binanceStablecoinCashMad
                                  : undefined,
                              })
                            }
                            className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 font-medium whitespace-nowrap"
                          >
                            <Scale className="h-3 w-3" />
                            Reconcile
                          </button>
                          {w.isBinanceConnected && onSyncBinance && (
                            <button
                              type="button"
                              disabled={syncingMode !== null}
                              onClick={() => void handleSync('stablecoins_only', w.walletId)}
                              className="text-emerald-600 dark:text-emerald-400 hover:underline font-medium disabled:opacity-50 whitespace-nowrap"
                            >
                              Sync Cash
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Binance Live Read-Only Integration Panel */}
      {binance?.connected ? (
        <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Binance Live Feed
                </h2>
                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  Read-only connected
                </span>
                {(binance.openEquityOrders?.length ?? 0) > 0 && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    · {binance.openEquityOrders!.length} open stock{' '}
                    {binance.openEquityOrders!.length === 1 ? 'order' : 'orders'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                Combined {fmt(binance.totalCombinedValueMad, moneyDec)} (
                {isPrivacyMode ? '••••' : formatUsd(binance.totalCombinedValueUsd)}) · Stocks{' '}
                {fmt(binance.stockEquityMad, moneyDec)} · Cash{' '}
                {fmt(binance.stablecoinReserveMad, moneyDec)} · Crypto &amp; Earn{' '}
                {fmt(binance.cryptoEquityMad, moneyDec)}
                {binance.lastSyncedAt ? ` · Updated ${formatShortDate(binance.lastSyncedAt)}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
              {onOpenHistory && (
                <button
                  type="button"
                  onClick={onOpenHistory}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Trade History
                </button>
              )}
              {onSyncBinance && (
                <>
                  <button
                    type="button"
                    disabled={syncingMode !== null}
                    onClick={() => void handleSync('stablecoins_only')}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${
                        syncingMode?.startsWith('stablecoins_only') ? 'animate-spin' : ''
                      }`}
                    />
                    Sync Cash
                  </button>
                  <button
                    type="button"
                    disabled={syncingMode !== null}
                    onClick={() => void handleSync('full_spot_balance')}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Sync Full Value
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Official Wallet Breakdown Row */}
          {(binance.walletBreakdown?.length ?? 0) > 0 && (
            <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950/40 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Binance wallets:
              </span>
              {binance.walletBreakdown!
                .filter((w) => w.balanceUsd > 0.01)
                .map((w, idx) => (
                  <React.Fragment key={w.walletName}>
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    <span>
                      {w.walletName}{' '}
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {fmt(w.balanceMad, moneyDec)}
                      </span>
                    </span>
                  </React.Fragment>
                ))}
            </div>
          )}

          {/* Category Filter Tabs */}
          <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 overflow-x-auto">
            <div
              role="tablist"
              aria-label="Binance balance categories"
              className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs min-w-max"
            >
              {(
                [
                  ['stocks', `Stocks & Equities (${binanceCounts.stocks})`],
                  ['cash', `Cash & Stablecoins (${binanceCounts.cash})`],
                  ['crypto', `Crypto & Earn (${binanceCounts.crypto})`],
                  ['all', `All (${binanceCounts.all})`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={effectiveBinanceScope === k}
                  onClick={() => setBinanceScope(k)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                    effectiveBinanceScope === k
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {(binance.totalFeesPaidMad > 0 || (binance.totalEstimatedFeesUsd ?? 0) > 0) && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                Recorded fees {fmt(binance.totalFeesPaidMad, 2)}
                {(binance.totalEstimatedFeesUsd ?? 0) > 0.005
                  ? ` · Est. ${formatUsd(binance.totalEstimatedFeesUsd)}`
                  : ''}
              </span>
            )}
          </div>

          {binanceBalances.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No balances in this category.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2 pl-4 pr-3">Asset</th>
                    <th className="py-2 px-3">Wallet</th>
                    <th className="py-2 px-3 text-right">Quantity</th>
                    <th className="py-2 px-3 text-right">Price (USD)</th>
                    <th className="py-2 px-3 text-right">Avg Cost</th>
                    <th className="py-2 px-3 text-right">Value</th>
                    <th className="py-2 pl-3 pr-4 text-right">Unrealized P&amp;L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                  {binanceBalances.map((b) => {
                    const pxSrc = priceSourceLabel(b.priceSource);
                    const cbSrc = costBasisSourceLabel(b.costBasisSource);
                    const showRaw =
                      b.rawAsset && b.rawAsset.toUpperCase() !== b.asset.toUpperCase();
                    const walletParts: string[] = [];
                    if (b.spotTotal > 0) walletParts.push('Spot');
                    if (b.fundingTotal > 0) walletParts.push('Funding');
                    if ((b.earnTotal ?? 0) > 0) walletParts.push('Earn');
                    const walletStr =
                      walletParts.length > 0 ? walletParts.join(' · ') : b.walletType;

                    const label = formatAssetPrimaryLabel(b.assetName, b.asset);

                    return (
                      <tr
                        key={`${b.asset}-${b.rawAsset || ''}-${b.walletType}`}
                        className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                      >
                        <td className="py-2 pl-4 pr-3">
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(b.asset)}
                            className="flex items-center gap-2.5 text-left group min-w-0"
                          >
                            <StockLogo symbol={b.rawAsset || b.asset} companyName={b.assetName} size="sm" />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate max-w-[190px]">
                                {label.primary}
                              </div>
                              {(label.secondary || showRaw) && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[190px]">
                                  {label.secondary || ''}
                                  {label.secondary && showRaw ? ' · ' : ''}
                                  {showRaw ? b.rawAsset : ''}
                                </div>
                              )}
                            </div>
                          </button>
                        </td>
                        <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {walletStr}
                          {b.locked > 0 && (
                            <span className="text-[10px] text-slate-400">
                              {' '}
                              · {formatQty(b.locked)} locked
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {isPrivacyMode ? '••••' : formatQty(b.total)}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          <div>{b.priceUsd > 0 ? formatUsd(b.priceUsd) : '—'}</div>
                          {pxSrc && (
                            <div className="text-[10px] text-slate-400 dark:text-slate-500">
                              {pxSrc}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {b.isStablecoinOrFiat || !b.avgBuyPriceUsd || b.avgBuyPriceUsd <= 0 ? (
                            '—'
                          ) : (
                            <>
                              <div>{formatUsd(b.avgBuyPriceUsd)}</div>
                              {cbSrc && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  {cbSrc}
                                </div>
                              )}
                            </>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {b.priceUsd > 0 ? fmt(b.valueMad, moneyDec) : '—'}
                        </td>
                        <td className="py-2 pl-3 pr-4 text-right whitespace-nowrap">
                          {b.isStablecoinOrFiat || b.unrealizedPnlMad === null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <>
                              <div className={`font-medium ${signedTextClass(b.unrealizedPnlMad)}`}>
                                {fmtSigned(b.unrealizedPnlMad, moneyDec)}
                              </div>
                              {b.unrealizedPnlPercent !== null && (
                                <div
                                  className={`text-[10px] ${signedTextClass(
                                    b.unrealizedPnlPercent
                                  )}`}
                                >
                                  {isPrivacyMode
                                    ? '••%'
                                    : formatSignedPct(b.unrealizedPnlPercent)}
                                </div>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Unsettled Equity Balances (T+1) */}
          {(effectiveBinanceScope === 'cash' || effectiveBinanceScope === 'all') &&
            (binance.unsettledBalances?.length ?? 0) > 0 && (
              <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/80 text-xs">
                <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Unsettled Equity Proceeds (T+1)
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/60 tabular-nums">
                  {binance.unsettledBalances!.map((u) => (
                    <div key={u.asset} className="flex items-center justify-between py-1">
                      <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                        <StockLogo symbol={u.asset} size="xs" />
                        <span>
                          {u.asset} · {isPrivacyMode ? '••••' : formatQty(u.unsettledAmount)} pending
                          settlement
                        </span>
                      </span>
                      <span className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {fmt(u.unsettledMad, displayCurrency === 'USD' ? 2 : 0)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {/* Unitemized Wallet Balances (never folded into asset unit prices) */}
          {(binance.unitemizedBalances?.length ?? 0) > 0 && (
            <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-amber-50/40 dark:bg-amber-950/15 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-1">
                <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  Unitemized Wallet Balances
                </span>
                <span className="text-[11px] text-amber-700 dark:text-amber-400">
                  Kept separate so asset unit prices stay exact
                </span>
              </div>
              <div className="divide-y divide-amber-200/50 dark:divide-amber-900/40 tabular-nums">
                {binance.unitemizedBalances!.map((u) => (
                  <div key={u.walletName} className="flex items-start justify-between gap-3 py-1.5">
                    <div className="min-w-0">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {u.walletName}
                      </span>
                      <span className="mx-1.5 text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[11px] text-slate-600 dark:text-slate-400">
                        {u.reason}
                      </span>
                    </div>
                    <span className="font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                      {fmt(u.valueMad, moneyDec)} ({isPrivacyMode ? '••••' : formatUsd(u.valueUsd)})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Data Feed Coverage & Binance Alpha Disclosure */}
          <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950/40 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
            {(binance.feedStatuses?.length ?? 0) > 0 && (
              <div>
                <button
                  type="button"
                  aria-expanded={showFeedDetails}
                  onClick={() => setShowFeedDetails((v) => !v)}
                  className="font-medium text-slate-600 dark:text-slate-300 hover:underline"
                >
                  Data feed coverage ({binance.feedStatuses!.filter((f) => f.status === 'ok').length}
                  /{binance.feedStatuses!.length} ok)
                </button>
                {showFeedDetails && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {binance.feedStatuses!.map((f, idx) => (
                      <React.Fragment key={f.feed}>
                        {idx > 0 && <span aria-hidden="true">·</span>}
                        <span
                          className={
                            f.status === 'error' || f.status === 'partial'
                              ? 'text-amber-600 dark:text-amber-400'
                              : undefined
                          }
                          title={f.note || undefined}
                        >
                          {f.label}: {f.status}
                          {f.count !== undefined ? ` (${f.count})` : ''}
                        </span>
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            )}
            <p>
              Binance Alpha does not expose a private order-history API; export Alpha history via
              CSV from Binance&apos;s Data Download Center.
            </p>
          </div>
        </div>
      ) : binance?.isSyncing ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
          <RefreshCw className="h-3.5 w-3.5 shrink-0 text-slate-400 animate-spin" />
          <span>Binance live balances are syncing in the background…</span>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
          <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span>
            {binance?.statusMessage ||
              'Optional read-only Binance live balance sync (stocks, stablecoin cash, and spot holdings) is managed via server-side credentials for the workspace owner.'}
          </span>
        </div>
      )}

      {/* Bank Funding Summary + Buying Power */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Funding Sources (Banks &amp; Cash)
            </h2>
          </div>
          {bankBreakdown.length === 0 ? (
            <div className="px-4 py-6 text-xs text-slate-500 dark:text-slate-400">
              No bank-to-brokerage transfers recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2 pl-4 pr-3">Source</th>
                    <th className="py-2 px-3 text-right">Deposited</th>
                    <th className="py-2 px-3 text-right">Withdrawn</th>
                    <th className="py-2 pl-3 pr-4 text-right">Net Funded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                  {bankBreakdown.map((b) => (
                    <tr key={b.walletId || b.walletName}>
                      <td className="py-2.5 pl-4 pr-3 font-medium text-slate-900 dark:text-slate-100">
                        {b.walletName}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                        {fmt(b.depositedMad + b.directBuysMad, moneyDec)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                        {fmt(b.withdrawnMad, moneyDec)}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-right font-semibold text-slate-900 dark:text-slate-100">
                        {fmt(b.netContributedMad, moneyDec)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Buying Power &amp; Cycle Guardrails
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs tabular-nums">
            <div className="flex justify-between py-2">
              <span className="text-slate-500 dark:text-slate-400">Live brokerage cash</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {fmt(data.liveUninvestedCashMad ?? bp?.investmentWalletBalanceMad ?? 0, moneyDec)}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-500 dark:text-slate-400">Safe-to-Spend (banks)</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {fmt(bp?.safeToSpendMad ?? 0, moneyDec)}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-500 dark:text-slate-400">Cycle investment budget</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {fmt(bp?.monthlyInvestmentBudgetMad ?? 0, moneyDec)}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-500 dark:text-slate-400">Invested this cycle</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {fmt(bp?.investedThisCycleMad ?? 0, moneyDec)}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-500 dark:text-slate-400">Emergency buffer</span>
              <span
                className={`font-medium ${
                  bp?.emergencyBufferIntact
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {bp?.emergencyBufferIntact
                  ? 'Intact'
                  : `Deficit ${fmt(bp?.emergencyDeficitMad ?? 0, moneyDec)}`}
              </span>
            </div>
          </div>
          {bp?.guidanceText && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {bp.guidanceText}
            </p>
          )}
        </div>
      </div>

      {/* P2P & FX Funding Reconciliation */}
      {fc &&
        (fc.totalDepositCount > 0 ||
          fc.binanceP2pOrderCount > 0 ||
          fc.stablecoinConversionCount > 0 ||
          binance?.connected) && (
          <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  P2P &amp; FX Funding Reconciliation
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {fc.matchedDepositCount}/{fc.totalDepositCount} deposits verified · Spot 1 USD ={' '}
                  {fc.spotUsdToMad.toFixed(2)} MAD ·{' '}
                  {fc.binanceP2pAvailable
                    ? `${fc.binanceP2pOrderCount} Binance P2P ${
                        fc.binanceP2pOrderCount === 1 ? 'order' : 'orders'
                      } synced`
                    : 'Record USDT receipts in the ledger below'}
                </p>
              </div>
              {fc.unmatchedDepositCount > 0 && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  {fc.unmatchedDepositCount} using spot estimate (
                  {maskIfPrivate(
                    formatMad(fc.unmatchedDepositedMad, madDec(fc.unmatchedDepositedMad)),
                    isPrivacyMode
                  )}
                  )
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-px bg-slate-100 dark:bg-slate-800/80 text-xs tabular-nums">
              <div className="p-3.5 min-w-0 bg-white dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Bank Paid (MAD)
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                  {maskIfPrivate(
                    formatMad(fc.totalBankDepositedMad, madDec(fc.totalBankDepositedMad)),
                    isPrivacyMode
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Spot equiv.{' '}
                  {maskIfPrivate(formatUsdExact(fc.totalBankDepositedSpotUsd, 2), isPrivacyMode)}
                </div>
              </div>

              <div className="p-3.5 min-w-0 bg-white dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Actual Received
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                  {fc.matchedDepositCount > 0
                    ? maskIfPrivate(
                        `${fc.matchedActualReceivedUsd.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })} ${
                          fc.primaryReceivedAsset &&
                          fc.primaryReceivedAsset !== 'MIXED' &&
                          fc.primaryReceivedAsset !== 'EUR'
                            ? fc.primaryReceivedAsset
                            : 'USD'
                        }`,
                        isPrivacyMode
                      )
                    : 'Not logged yet'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {fc.matchedDepositCount > 0
                    ? fc.unmatchedDepositCount > 0
                      ? `on ${maskIfPrivate(
                          formatMad(fc.matchedDepositedMad, madDec(fc.matchedDepositedMad)),
                          isPrivacyMode
                        )} · est. total ~${maskIfPrivate(
                          formatUsdExact(fc.estimatedTotalReceivedUsd, 2),
                          isPrivacyMode
                        )}`
                      : `on ${maskIfPrivate(
                          formatMad(fc.matchedDepositedMad, madDec(fc.matchedDepositedMad)),
                          isPrivacyMode
                        )}`
                    : 'Click Set P2P below'}
                </div>
              </div>

              <div className="p-3.5 min-w-0 bg-white dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Avg P2P Rate vs Spot
                </div>
                <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                  {fc.weightedEffectiveRateMadPerUsd !== null
                    ? `${fc.weightedEffectiveRateMadPerUsd.toFixed(2)} MAD/$`
                    : '—'}
                </div>
                <div
                  className={`mt-0.5 text-[11px] ${
                    fc.ratePremiumMadPerUsd !== null && fc.ratePremiumMadPerUsd > 0.005
                      ? 'text-amber-600 dark:text-amber-400'
                      : fc.ratePremiumMadPerUsd !== null && fc.ratePremiumMadPerUsd < -0.005
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {fc.ratePremiumMadPerUsd !== null
                    ? fc.ratePremiumMadPerUsd >= 0
                      ? `+${fc.ratePremiumMadPerUsd.toFixed(2)} MAD above spot`
                      : `${fc.ratePremiumMadPerUsd.toFixed(2)} MAD below spot`
                    : 'Awaiting receipt'}
                </div>
              </div>

              <div className="p-3.5 min-w-0 bg-white dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  P2P / FX Gap
                </div>
                <div
                  className={`mt-1 text-base font-semibold ${
                    fc.matchedDepositCount === 0
                      ? 'text-slate-400'
                      : fc.p2pFxGapUsd < -0.005
                      ? 'text-amber-600 dark:text-amber-400'
                      : fc.p2pFxGapUsd > 0.005
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {fc.matchedDepositCount > 0
                    ? maskIfPrivate(formatSignedUsdExact(fc.p2pFxGapUsd, 2), isPrivacyMode)
                    : '—'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {fc.matchedDepositCount > 0 ? (
                    <>
                      <span className="whitespace-nowrap">
                        {maskIfPrivate(
                          `${fc.p2pFxGapMad > 0 ? '+' : ''}${formatMad(fc.p2pFxGapMad, 2)}`,
                          isPrivacyMode
                        )}{' '}
                        ({formatSignedPct(fc.p2pFxGapPercent, 1)})
                      </span>
                      {fc.unmatchedDepositCount > 0 && (
                        <>
                          {' '}
                          <span className="whitespace-nowrap">
                            · {fc.matchedDepositCount}/{fc.totalDepositCount} matched
                          </span>
                        </>
                      )}
                    </>
                  ) : (
                    'MAD → USDT spread'
                  )}
                </div>
              </div>

              <div className="p-3.5 min-w-0 col-span-2 xl:col-span-1 bg-white dark:bg-slate-900">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  USDT → USD Convert
                </div>
                <div
                  className={`mt-1 text-base font-semibold ${
                    fc.stablecoinConversionGapUsd < -0.005
                      ? 'text-amber-600 dark:text-amber-400'
                      : fc.stablecoinConversionGapUsd > 0.005
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {maskIfPrivate(
                    formatSignedUsdExact(
                      fc.stablecoinConversionGapUsd,
                      Math.abs(fc.stablecoinConversionGapUsd) > 0 &&
                        Math.abs(fc.stablecoinConversionGapUsd) < 0.01
                        ? 4
                        : 2
                    ),
                    isPrivacyMode
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {fc.stablecoinConversionCount > 0
                    ? `${fc.stablecoinConversionCount} stable ${
                        fc.stablecoinConversionCount === 1 ? 'swap' : 'swaps'
                      }${Math.abs(fc.stablecoinConversionGapUsd) < 0.005 ? ' · no spread' : ''}`
                    : 'No stablecoin swaps'}
                </div>
              </div>
            </div>

            <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950/40 text-[11px] text-slate-500 dark:text-slate-400">
              Bank transfer amounts stay exact in MAD so your bank balance matches your bank app.
              USDT stays ~1:1 with USD — the gap comes from the P2P MAD → USDT spread above the
              official spot rate (plus any Convert spread above).
            </div>

            {fc.unmatchedP2pOrders.length > 0 && (
              <div className="border-t border-slate-200 dark:border-slate-800">
                <div className="px-4 py-2 bg-amber-50/40 dark:bg-amber-950/15 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                  Unmatched Binance P2P Orders ({fc.unmatchedP2pOrders.length}) — not yet linked to a
                  bank transfer
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs tabular-nums">
                    <thead>
                      <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <th className="py-2 pl-4 pr-3">Date</th>
                        <th className="py-2 px-3">Side</th>
                        <th className="py-2 px-3 text-right">Fiat (MAD)</th>
                        <th className="py-2 px-3 text-right">Crypto</th>
                        <th className="py-2 px-3 text-right">Rate</th>
                        <th className="py-2 px-3 text-right">FX Gap</th>
                        <th className="py-2 pl-3 pr-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {fc.unmatchedP2pOrders.map((u) => {
                        const isBuy = u.order.tradeType === 'BUY';
                        const validAsset = (
                          ['USDT', 'USDC', 'FDUSD', 'USD', 'EUR'].includes(u.order.asset)
                            ? u.order.asset
                            : 'USDT'
                        ) as FundingReceivedAsset;
                        return (
                          <tr key={u.order.orderNumber}>
                            <td className="py-2 pl-4 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {formatShortDate(u.order.createdAt)}
                            </td>
                            <td
                              className={`py-2 px-3 font-medium whitespace-nowrap ${
                                isBuy
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {u.order.tradeType}
                            </td>
                            <td className="py-2 px-3 text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {maskIfPrivate(formatMad(u.order.fiatAmount, 2), isPrivacyMode)}
                            </td>
                            <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              <span className="inline-flex items-center justify-end gap-1.5">
                                <StockLogo symbol={u.order.asset} size="xs" />
                                <span>
                                  {isPrivacyMode
                                    ? '••••'
                                    : `${u.order.netCryptoAmount.toLocaleString('en-US', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 4,
                                      })} ${u.order.asset}`}
                                </span>
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                              {u.order.unitPrice.toFixed(2)} MAD
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-medium whitespace-nowrap ${
                                u.fxGapUsd < -0.005
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {maskIfPrivate(formatSignedUsdExact(u.fxGapUsd, 2), isPrivacyMode)} (
                              {formatSignedPct(u.fxGapPercent, 1)})
                            </td>
                            <td className="py-2 pl-3 pr-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenTransfer({
                                    direction: isBuy ? 'deposit' : 'withdrawal',
                                    amountMad: u.order.fiatAmount,
                                    receivedAmount: u.order.netCryptoAmount,
                                    receivedAsset: validAsset,
                                    channel: 'P2P',
                                    externalOrderId: u.order.orderNumber,
                                    notes: `Binance P2P ${u.order.payMethodName || u.order.orderNumber}`,
                                  })
                                }
                                className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                              >
                                {isBuy ? 'Log Deposit' : 'Log Withdrawal'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

      {/* Capital Movement Ledger */}
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Capital Movement Ledger ({filteredFlows.length})
            </h2>
            {filteredFlows.length > 60 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Showing latest 60 of {filteredFlows.length} entries (totals include all filtered rows)
              </p>
            )}
          </div>
          <select
            value={flowFilter}
            onChange={(e) => setFlowFilter(e.target.value as FlowFilter)}
            aria-label="Filter capital movements"
            className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Movements</option>
            <option value="DEPOSIT_TO_INVESTMENT">Deposits</option>
            <option value="WITHDRAWAL_TO_BANK">Withdrawals</option>
            <option value="DIRECT_ASSET_PURCHASE">Direct Buys</option>
            <option value="DIVIDEND_OR_YIELD">Dividends</option>
            <option value="RECONCILIATION_ADJUSTMENT">Reconciliations</option>
          </select>
        </div>

        {filteredFlows.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No capital movements recorded for this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2 pl-4 pr-3 whitespace-nowrap">Date</th>
                  <th className="py-2 px-3 whitespace-nowrap">Type</th>
                  <th className="py-2 px-3 whitespace-nowrap">Route</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Bank Amount</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Received (USDT/USD)</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">FX Gap</th>
                  <th className="py-2 px-3 text-right whitespace-nowrap">Receipt</th>
                  <th className="py-2 pl-3 pr-4 hidden xl:table-cell whitespace-nowrap">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredFlows.slice(0, 60).map((f, rowIdx) => {
                  const isDeposit = f.direction === 'DEPOSIT_TO_INVESTMENT';
                  const isOut = f.direction === 'WITHDRAWAL_TO_BANK';
                  const isRecon = f.direction === 'RECONCILIATION_ADJUSTMENT';
                  const isReceiptEligible = isDeposit || isOut;
                  const signedVal = isRecon
                    ? f.amountMad
                    : isOut
                    ? -Math.abs(f.amountMad)
                    : f.amountMad;
                  const hasReceipt =
                    isReceiptEligible &&
                    f.actualReceivedAmount !== null &&
                    f.actualReceivedAmount !== undefined;
                  const sourceTag =
                    f.fundingSource === 'binance_p2p'
                      ? 'Binance P2P'
                      : f.fundingSource === 'manual_receipt'
                      ? f.fundingChannel === 'P2P'
                        ? 'P2P · Logged'
                        : `${f.fundingChannel || 'Logged'}`
                      : null;

                  return (
                    <tr key={f.id}>
                      <td className="py-2.5 pl-4 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                        {formatShortDate(f.createdAt)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {flowDirectionLabel(f.direction)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {f.sourceWalletName}
                        {f.destinationWalletName ? ` → ${f.destinationWalletName}` : ''}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                        {(() => {
                          const usesHistSpot = Boolean(
                            hasReceipt && f.spotRateUsed && Math.abs(f.spotRateUsed - usdToMad) > 0.005
                          );
                          const spotUsdVal =
                            hasReceipt && f.spotExpectedUsd !== undefined
                              ? f.spotExpectedUsd
                              : Math.abs(f.amountMad) / usdToMad;
                          return (
                            <>
                              <div
                                className={`font-medium ${
                                  isRecon
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : isOut
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {displayCurrency === 'USD' && hasReceipt && f.spotExpectedUsd !== undefined
                                  ? maskIfPrivate(
                                      formatSignedUsdExact(isOut ? -spotUsdVal : spotUsdVal, 2),
                                      isPrivacyMode
                                    )
                                  : fmtSigned(
                                      signedVal,
                                      displayCurrency === 'USD' ? 2 : madDec(signedVal)
                                    )}
                              </div>
                              {isReceiptEligible && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  {displayCurrency === 'USD'
                                    ? `${maskIfPrivate(
                                        formatMad(Math.abs(f.amountMad), madDec(f.amountMad)),
                                        isPrivacyMode
                                      )} · ${
                                        usesHistSpot ? `spot @ ${f.spotRateUsed!.toFixed(2)}` : 'spot'
                                      }`
                                    : `Spot ${maskIfPrivate(
                                        formatUsdExact(spotUsdVal, 2),
                                        isPrivacyMode
                                      )}${usesHistSpot ? ` @ ${f.spotRateUsed!.toFixed(2)}` : ''}`}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                        {hasReceipt ? (
                          <>
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {isPrivacyMode
                                ? '••••'
                                : `${Number(f.actualReceivedAmount).toLocaleString('en-US', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 4,
                                  })} ${f.actualReceivedAsset || 'USDT'}${isOut ? ' sold' : ''}`}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {f.effectiveRateMad ? `@ ${f.effectiveRateMad.toFixed(2)} MAD` : ''}
                              {f.effectiveRateMad && sourceTag ? ' · ' : ''}
                              {sourceTag || ''}
                            </div>
                          </>
                        ) : isReceiptEligible ? (
                          <span className="text-slate-400 dark:text-slate-500">
                            Spot ~
                            {maskIfPrivate(
                              formatUsdExact(f.spotExpectedUsd ?? Math.abs(f.amountMad) / usdToMad, 2),
                              isPrivacyMode
                            )}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                        {hasReceipt && f.fxGapUsd !== null && f.fxGapUsd !== undefined ? (
                          <>
                            <div
                              className={`font-medium ${
                                f.fxGapUsd < -0.005
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : f.fxGapUsd > 0.005
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {maskIfPrivate(formatSignedUsdExact(f.fxGapUsd, 2), isPrivacyMode)}
                            </div>
                            {f.fxGapPercent !== null && f.fxGapPercent !== undefined && (
                              <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                {formatSignedPct(f.fxGapPercent, 1)}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {isReceiptEligible && onEditFundingReceipt ? (
                          <button
                            type="button"
                            onClick={() => onEditFundingReceipt(f)}
                            aria-label={`${hasReceipt ? 'Edit' : 'Set'} P2P receipt for ${flowDirectionLabel(
                              f.direction
                            ).toLowerCase()} of ${formatMad(Math.abs(f.amountMad), 0)} on ${formatShortDate(
                              f.createdAt
                            )} (#${rowIdx + 1})`}
                            className={`font-medium hover:underline whitespace-nowrap ${
                              hasReceipt
                                ? 'text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400'
                                : 'text-indigo-600 dark:text-indigo-400'
                            }`}
                          >
                            {hasReceipt ? 'Edit' : 'Set P2P'}
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 hidden xl:table-cell text-slate-500 dark:text-slate-400 max-w-[240px] truncate">
                        {f.fundingNotes || f.notes || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50/90 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800 text-xs font-semibold tabular-nums">
                  <td colSpan={3} className="py-2.5 pl-4 pr-3 text-slate-700 dark:text-slate-200">
                    {flowFilter === 'ALL' && ledgerTotals.skippedInternalCount > 0 ? (
                      <>
                        Net External ({ledgerTotals.includedCount})
                        <span className="ml-1.5 text-[10px] font-normal text-slate-500 dark:text-slate-400">
                          · excl. {ledgerTotals.skippedInternalCount} internal
                        </span>
                      </>
                    ) : (
                      `Total (${ledgerTotals.includedCount})`
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    <div>
                      {displayCurrency === 'USD'
                        ? maskIfPrivate(
                            formatSignedUsdExact(ledgerTotals.signedSpotUsd, 2),
                            isPrivacyMode
                          )
                        : fmtSigned(ledgerTotals.signedMad, madDec(ledgerTotals.signedMad))}
                    </div>
                    {displayCurrency === 'USD' && (
                      <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        {maskIfPrivate(
                          formatMad(ledgerTotals.signedMad, madDec(ledgerTotals.signedMad)),
                          isPrivacyMode
                        )}{' '}
                        · {ledgerTotals.hasHistoricalSpot ? 'at recorded spot' : 'spot'}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {ledgerTotals.matchedCount > 0 ? (
                      <>
                        <div>
                          {maskIfPrivate(
                            `${ledgerTotals.signedMatchedUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })} ${ledgerTotals.matchedUnit}`,
                            isPrivacyMode
                          )}
                        </div>
                        <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                          {ledgerTotals.matchedCount}/{ledgerTotals.eligibleCount} matched
                        </div>
                      </>
                    ) : (
                      <span className="text-slate-400 font-normal">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    {ledgerTotals.hasGap ? (
                      <span
                        className={
                          ledgerTotals.totalGapUsd < -0.005
                            ? 'text-amber-600 dark:text-amber-400'
                            : ledgerTotals.totalGapUsd > 0.005
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }
                      >
                        {maskIfPrivate(
                          formatSignedUsdExact(ledgerTotals.totalGapUsd, 2),
                          isPrivacyMode
                        )}
                      </span>
                    ) : (
                      <span className="text-slate-400 font-normal">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3" />
                  <td className="py-2.5 pl-3 pr-4 hidden xl:table-cell" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
