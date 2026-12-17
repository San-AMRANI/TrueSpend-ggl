import React from 'react';
import {
  ArrowRightLeft,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  Scale,
  AlertTriangle,
} from 'lucide-react';
import type { InvestmentsData } from '../../../types';
import {
  DisplayCurrency,
  formatDisplay,
  formatSignedDisplay,
  formatSignedPct,
  formatSignedUsdExact,
  formatUsdExact,
  maskIfPrivate,
  signedTextClass,
} from './formatters';

interface StocksHeaderAndKpisProps {
  data: InvestmentsData;
  displayCurrency: DisplayCurrency;
  onChangeCurrency: (cur: DisplayCurrency) => void;
  isPrivacyMode: boolean;
  onTogglePrivacy: () => void;
  isRefreshing: boolean;
  onRefresh: () => void;
  onOpenTransfer: (direction: 'deposit' | 'withdrawal') => void;
  onOpenLogTrade: () => void;
  onOpenAccounts: () => void;
  onOpenReconcileFirst?: () => void;
}

export const StocksHeaderAndKpis: React.FC<StocksHeaderAndKpisProps> = ({
  data,
  displayCurrency,
  onChangeCurrency,
  isPrivacyMode,
  onTogglePrivacy,
  isRefreshing,
  onRefresh,
  onOpenTransfer,
  onOpenLogTrade,
  onOpenAccounts,
  onOpenReconcileFirst,
}) => {
  const usdToMad = data.rates?.USD_TO_MAD || 9.95;
  const recon = data.capitalReconciliation;
  const totalValueMad = recon?.currentLiveValueMad ?? data.totalPortfolioValueMad ?? 0;
  const netCapitalMad =
    recon?.netCapitalContributedMad ??
    data.netCapitalContributedMad ??
    recon?.initialCapitalMad ??
    0;
  const netReturnMad =
    data.netTotalReturnMad ?? recon?.netCapitalPnlMad ?? recon?.totalReturnWithDividendsMad ?? 0;
  const netReturnPct =
    data.netTotalReturnPercent ??
    recon?.netCapitalPnlPercent ??
    (netCapitalMad > 0 ? (netReturnMad / netCapitalMad) * 100 : 0);
  const openUnrealizedMad = data.openUnrealizedPnlMad ?? recon?.unrealizedPnlMad ?? 0;
  const liveCashMad = data.liveUninvestedCashMad ?? recon?.liveUninvestedCashMad ?? 0;
  const liveEquitiesMad = recon?.liveInvestedEquitiesMad ?? 0;
  const liveOtherMad = recon?.liveCryptoAndOtherMad ?? 0;

  const openingCapitalMad = recon?.openingCapitalMad ?? 0;
  // externalDepositsMad in stockPortfolioEngine already includes directExternalPurchasesMad
  const depositsMad = recon?.externalDepositsMad ?? 0;
  const withdrawalsMad = recon?.externalWithdrawalsMad ?? 0;
  const reconAdjMad = recon?.reconciliationAdjustmentsMad ?? 0;
  const hasDrift = Boolean(recon?.hasDriftWarning);
  const driftGapMad = recon?.unexplainedCashGapMad ?? recon?.reconciliationGapMad ?? 0;
  const unexplainedDriftMad =
    recon?.unexplainedDriftMad ??
    (recon ? (recon.fxAndFundingSpreadMad ?? 0) - reconAdjMad : 0);

  const cashSharePct = totalValueMad > 0 ? (liveCashMad / totalValueMad) * 100 : 0;
  const equitiesSharePct = totalValueMad > 0 ? (liveEquitiesMad / totalValueMad) * 100 : 0;

  const heldCount = data.positions.filter((p) => !p.isWatchlistOnly && p.sharesNum > 0).length;
  const walletCount = (data.investmentWallets || []).length;
  const binanceConnected = Boolean(data.binance?.connected);
  const binanceSyncing = Boolean(data.binance?.isSyncing);
  const lastSyncLabel = binanceSyncing
    ? 'Binance syncing…'
    : data.binance?.lastSyncedAt
    ? `Binance synced ${new Date(data.binance.lastSyncedAt).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      })}`
    : `${walletCount} ${walletCount === 1 ? 'account' : 'accounts'}`;

  const fc = data.fundingConversion;
  const p2pGapMad = recon?.p2pFxGapMad ?? 0;
  const p2pGapUsd = recon?.p2pFxGapUsd ?? (usdToMad > 0 ? p2pGapMad / usdToMad : 0);
  const netReceivedMad = recon?.netCapitalReceivedMad;
  const tradingPnlExGapMad = recon?.tradingPnlExFundingGapMad;
  const moneyDec = displayCurrency === 'USD' ? 2 : 0;

  const fmt = (mad: number, dec = 2) =>
    maskIfPrivate(formatDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);
  const fmtSigned = (mad: number, dec = 2) =>
    maskIfPrivate(formatSignedDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);

  const hasAnyActivity =
    totalValueMad > 0 || netCapitalMad > 0 || heldCount > 0 || walletCount > 0;

  return (
    <section className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Stocks &amp; Equities
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">1 USD = {usdToMad.toFixed(2)} MAD</span> ·{' '}
            <span className="tabular-nums">{heldCount}</span>{' '}
            {heldCount === 1 ? 'position' : 'positions'} · {lastSyncLabel}
            {binanceConnected ? ' · Read-only live feed' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-0.5"
            role="group"
            aria-label="Display currency"
          >
            {(['MAD', 'USD'] as DisplayCurrency[]).map((cur) => (
              <button
                key={cur}
                type="button"
                onClick={() => onChangeCurrency(cur)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  displayCurrency === cur
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {cur}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onTogglePrivacy}
            aria-label={isPrivacyMode ? 'Show portfolio balances' : 'Hide portfolio balances'}
            title={isPrivacyMode ? 'Show balances' : 'Hide balances'}
            className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            {isPrivacyMode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => onOpenTransfer('deposit')}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            Transfer
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label="Refresh live prices and balances"
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <button
            type="button"
            onClick={onOpenLogTrade}
            className="inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs sm:text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Log Trade
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4 min-w-0">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Live Portfolio
          </div>
          <div className="mt-1 sm:mt-1.5 text-lg sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
            {fmt(totalValueMad, moneyDec)}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug">
            Equities <span className="tabular-nums">{fmt(liveEquitiesMad, moneyDec)}</span> (
            <span className="tabular-nums">{equitiesSharePct.toFixed(0)}%</span>)
            {liveOtherMad > 0.5 ? (
              <>
                {' '}
                · Other <span className="tabular-nums">{fmt(liveOtherMad, moneyDec)}</span>
              </>
            ) : null}
          </div>
        </div>

        <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4 min-w-0">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
            Net Capital Contributed
          </div>
          <div className="mt-1 sm:mt-1.5 text-lg sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
            {fmt(netCapitalMad, moneyDec)}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug">
            {depositsMad > 0 ? (
              <>
                <span className="tabular-nums">+{fmt(depositsMad, moneyDec)}</span> in
              </>
            ) : (
              'No deposits yet'
            )}
            {withdrawalsMad > 0 ? (
              <>
                {' '}
                · <span className="tabular-nums">−{fmt(withdrawalsMad, moneyDec)}</span> out
              </>
            ) : null}
          </div>
          {fc?.hasAnyTrackedReceipt && netReceivedMad !== undefined && (
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug tabular-nums">
              Arrived{' '}
              <span className="font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                {displayCurrency === 'USD' && recon?.netCapitalReceivedUsd !== undefined
                  ? maskIfPrivate(formatUsdExact(recon.netCapitalReceivedUsd, 2), isPrivacyMode)
                  : fmt(netReceivedMad, moneyDec)}
              </span>
              {Math.abs(p2pGapMad) >= 0.5 && (
                <>
                  {' '}
                  ·{' '}
                  <span className="whitespace-nowrap">
                    P2P gap{' '}
                    <span
                      className={
                        p2pGapMad < 0
                          ? 'text-amber-600 dark:text-amber-400 font-medium'
                          : 'text-emerald-600 dark:text-emerald-400 font-medium'
                      }
                    >
                      {displayCurrency === 'USD'
                        ? maskIfPrivate(formatSignedUsdExact(p2pGapUsd, 2), isPrivacyMode)
                        : fmtSigned(p2pGapMad, moneyDec)}
                    </span>
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4 min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
              True Net Return
            </span>
            <span
              className={`text-[11px] sm:text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 ${signedTextClass(
                netReturnMad
              )}`}
            >
              {isPrivacyMode ? '••••%' : formatSignedPct(netCapitalMad > 0 ? netReturnPct : 0)}
            </span>
          </div>
          <div
            className={`mt-1 sm:mt-1.5 text-lg sm:text-2xl font-semibold tracking-tight tabular-nums ${signedTextClass(
              netReturnMad
            )}`}
          >
            {fmtSigned(netReturnMad, moneyDec)}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug">
            Open <span className="tabular-nums">{fmtSigned(openUnrealizedMad, moneyDec)}</span>
            {data.totalDividendsCollectedMad > 0 ? (
              <>
                {' '}
                · Div{' '}
                <span className="tabular-nums">{fmt(data.totalDividendsCollectedMad, moneyDec)}</span>
              </>
            ) : null}
          </div>
          {Math.abs(p2pGapMad) >= 0.5 && tradingPnlExGapMad !== undefined && (
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug tabular-nums">
              Excl. P2P gap{' '}
              <span className={`font-medium ${signedTextClass(tradingPnlExGapMad)}`}>
                {fmtSigned(tradingPnlExGapMad, moneyDec)}
              </span>
            </div>
          )}
        </div>

        <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4 min-w-0">
          <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
            Investable Live Cash
          </div>
          <div className="mt-1 sm:mt-1.5 text-lg sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
            {fmt(liveCashMad, moneyDec)}
          </div>
          <div className="mt-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 leading-snug">
            <span className="tabular-nums">{cashSharePct.toFixed(0)}%</span> cash · Bank safe{' '}
            <span className="tabular-nums">
              {fmt(Math.max(0, data.buyingPower?.safeToSpendMad || 0), moneyDec)}
            </span>
          </div>
        </div>
      </div>

      {/* Capital Flow & Reconciliation Bridge */}
      {hasAnyActivity && (
        <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Opening </span>
                <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  {fmt(openingCapitalMad, moneyDec)}
                </span>
              </div>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                +
              </span>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Deposits </span>
                <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  {fmt(depositsMad, moneyDec)}
                </span>
              </div>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                −
              </span>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Withdrawals </span>
                <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                  {fmt(withdrawalsMad, moneyDec)}
                </span>
              </div>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                =
              </span>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Net Capital </span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {fmt(netCapitalMad, moneyDec)}
                </span>
              </div>
              {Math.abs(p2pGapMad) >= 0.5 && (
                <>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    {p2pGapMad < 0 ? '−' : '+'}
                  </span>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">P2P gap </span>
                    <span
                      className={`font-medium tabular-nums ${
                        p2pGapMad < 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {displayCurrency === 'USD'
                        ? maskIfPrivate(formatUsdExact(Math.abs(p2pGapUsd), 2), isPrivacyMode)
                        : fmt(Math.abs(p2pGapMad), moneyDec)}
                    </span>
                  </div>
                </>
              )}
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                →
              </span>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Live Total </span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {fmt(totalValueMad, moneyDec)}
                </span>
              </div>
              {Math.abs(reconAdjMad) >= 0.01 && (
                <>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <div className="text-slate-500 dark:text-slate-400">
                    Recon adj.{' '}
                    <span className="font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                      {fmtSigned(reconAdjMad, moneyDec)}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 text-xs shrink-0">
              {hasDrift && Math.abs(driftGapMad) >= 1 && (
                <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap shrink-0">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Cash gap <span className="tabular-nums">{fmtSigned(driftGapMad, moneyDec)}</span>
                </span>
              )}
              {hasDrift && Math.abs(driftGapMad) < 1 && Math.abs(unexplainedDriftMad) >= 1 && (
                <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap shrink-0">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Drift <span className="tabular-nums">{fmtSigned(unexplainedDriftMad, moneyDec)}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => onOpenTransfer('deposit')}
                className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
              >
                Fund
              </button>
              <button
                type="button"
                onClick={() => onOpenTransfer('withdrawal')}
                className="font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:underline whitespace-nowrap shrink-0"
              >
                Withdraw
              </button>
              {onOpenReconcileFirst ? (
                <button
                  type="button"
                  onClick={onOpenReconcileFirst}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:underline whitespace-nowrap shrink-0"
                >
                  <Scale className="h-3 w-3" />
                  Reconcile
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAccounts}
                  className="font-medium text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap shrink-0"
                >
                  Accounts
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
