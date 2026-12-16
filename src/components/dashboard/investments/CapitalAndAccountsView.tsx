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
  formatQty,
  formatShortDate,
  formatSignedDisplay,
  formatSignedPct,
  formatUsd,
  maskIfPrivate,
  priceSourceLabel,
  signedTextClass,
} from './formatters';

interface CapitalAndAccountsViewProps {
  data: InvestmentsData;
  displayCurrency: DisplayCurrency;
  isPrivacyMode: boolean;
  onOpenTransfer: (draft: TransferModalDraft) => void;
  onOpenReconcile: (draft: ReconcileModalDraft) => void;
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
  const fmt = (mad: number, dec = 2) =>
    maskIfPrivate(formatDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);
  const fmtSigned = (mad: number, dec = 2) =>
    maskIfPrivate(formatSignedDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);

  const invWallets = data.investmentWallets || [];
  const bankBreakdown = data.bankFundingBreakdown || [];
  const flows = data.walletCapitalFlows || [];
  const binance = data.binance;
  const bp = data.buyingPower;

  const filteredFlows = useMemo(() => {
    if (flowFilter === 'ALL') return flows;
    return flows.filter((f) => f.direction === flowFilter);
  }, [flows, flowFilter]);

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
                          {Math.abs(gap) >= 1 && (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-medium tabular-nums">
                              <AlertTriangle className="h-3 w-3" />
                              gap {fmtSigned(gap, 0)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                        {fmt(w.openingCapitalMad ?? 0, 0)}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {fmt(w.depositsInMad ?? 0, 0)}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {fmt(w.withdrawalsOutMad ?? 0, 0)}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                        {fmt(w.uninvestedCashMad, 0)}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                        <div>{fmt(equities, 0)}</div>
                        {crypto > 0.5 && (
                          <div className="text-[11px] text-slate-400">+{fmt(crypto, 0)} other</div>
                        )}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100">
                        {fmt(w.liveValuationMad ?? w.totalAccountValueMad, 0)}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums whitespace-nowrap">
                        <div className={`font-medium ${signedTextClass(pnl)}`}>
                          {fmtSigned(pnl, 0)}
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
                Combined {fmt(binance.totalCombinedValueMad, 0)} (
                {isPrivacyMode ? '••••' : formatUsd(binance.totalCombinedValueUsd)}) · Stocks{' '}
                {fmt(binance.stockEquityMad, 0)} · Cash{' '}
                {fmt(binance.stablecoinReserveMad, 0)} · Crypto &amp; Earn{' '}
                {fmt(binance.cryptoEquityMad, 0)}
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
                        {fmt(w.balanceMad, 0)}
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

                    return (
                      <tr
                        key={`${b.asset}-${b.rawAsset || ''}-${b.walletType}`}
                        className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                      >
                        <td className="py-2 pl-4 pr-3">
                          <div>
                            <button
                              type="button"
                              onClick={() => onInspectSymbol(b.asset)}
                              className="font-semibold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400"
                            >
                              {b.asset}
                            </button>
                            {showRaw && (
                              <span className="ml-1.5 text-[10px] text-slate-400 dark:text-slate-500">
                                {b.rawAsset}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                            {b.assetName}
                          </div>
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
                          {b.priceUsd > 0 ? fmt(b.valueMad, 0) : '—'}
                        </td>
                        <td className="py-2 pl-3 pr-4 text-right whitespace-nowrap">
                          {b.isStablecoinOrFiat || b.unrealizedPnlMad === null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <>
                              <div className={`font-medium ${signedTextClass(b.unrealizedPnlMad)}`}>
                                {fmtSigned(b.unrealizedPnlMad, 0)}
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
                      <span className="text-slate-600 dark:text-slate-400">
                        {u.asset} · {isPrivacyMode ? '••••' : formatQty(u.unsettledAmount)} pending
                        settlement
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
                      {fmt(u.valueMad, 0)} ({isPrivacyMode ? '••••' : formatUsd(u.valueUsd)})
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
                        {fmt(b.depositedMad + b.directBuysMad, 0)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                        {fmt(b.withdrawnMad, 0)}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-right font-semibold text-slate-900 dark:text-slate-100">
                        {fmt(b.netContributedMad, 0)}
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
                {fmt(data.liveUninvestedCashMad ?? bp?.investmentWalletBalanceMad ?? 0, 0)}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-500 dark:text-slate-400">Safe-to-Spend (banks)</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {fmt(bp?.safeToSpendMad ?? 0, 0)}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-500 dark:text-slate-400">Cycle investment budget</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {fmt(bp?.monthlyInvestmentBudgetMad ?? 0, 0)}
              </span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-500 dark:text-slate-400">Invested this cycle</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {fmt(bp?.investedThisCycleMad ?? 0, 0)}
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
                  : `Deficit ${fmt(bp?.emergencyDeficitMad ?? 0, 0)}`}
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

      {/* Capital Movement Ledger */}
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Capital Movement Ledger ({filteredFlows.length})
          </h2>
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
                  <th className="py-2 pl-4 pr-3">Date</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Route</th>
                  <th className="py-2 px-3 text-right">Amount</th>
                  <th className="py-2 pl-3 pr-4 hidden md:table-cell">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredFlows.slice(0, 60).map((f) => {
                  const isOut = f.direction === 'WITHDRAWAL_TO_BANK';
                  const isRecon = f.direction === 'RECONCILIATION_ADJUSTMENT';
                  const signedVal = isRecon
                    ? f.amountMad
                    : isOut
                    ? -Math.abs(f.amountMad)
                    : f.amountMad;
                  return (
                    <tr key={f.id}>
                      <td className="py-2.5 pl-4 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                        {formatShortDate(f.createdAt)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {flowDirectionLabel(f.direction)}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {f.sourceWalletName}
                        {f.destinationWalletName ? ` → ${f.destinationWalletName}` : ''}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-medium tabular-nums whitespace-nowrap ${
                          isRecon
                            ? 'text-amber-600 dark:text-amber-400'
                            : isOut
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {fmtSigned(signedVal, 0)}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 hidden md:table-cell text-slate-500 dark:text-slate-400 max-w-[260px] truncate">
                        {f.notes || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
