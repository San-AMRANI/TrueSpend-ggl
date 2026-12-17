import React, { useCallback, useMemo, useState } from 'react';
import type {
  BinancePersonalTrade,
  BinanceSymbolTradeSummary,
  BinanceTradeHistoryPayload,
  DashboardTab,
  DividendEventRecord,
  FundingChannel,
  FundingReceivedAsset,
  InvestmentsData,
  StockCatalogItem,
  StockMarketType,
  StockOrderAction,
  StockPosition,
  Wallet,
} from '../../types';
import { usePrivacy } from '../../context/PrivacyContext';
import { dashboardService } from '../../services/api/dashboardService';
import { InstrumentDetailModal } from './InstrumentDetailModal';
import {
  DisplayCurrency,
  FundingReceiptModalDraft,
  HelperPrefill,
  OrderModalDraft,
  PositionModalDraft,
  ReconcileModalDraft,
  StocksSubView,
  TransferModalDraft,
  emitStocksToast,
  extractErrorMessage,
} from './investments/formatters';
import { StocksHeaderAndKpis } from './investments/StocksHeaderAndKpis';
import { PortfolioOverviewView } from './investments/PortfolioOverviewView';
import { HoldingsChartsGridView } from './investments/HoldingsChartsGridView';
import { TradeHistoryView } from './investments/TradeHistoryView';
import { WatchlistAndMarketsView } from './investments/WatchlistAndMarketsView';
import { CapitalAndAccountsView } from './investments/CapitalAndAccountsView';
import { TradingHelpersView } from './investments/TradingHelpersView';
import { AnalyticsAndJournalView } from './investments/AnalyticsAndJournalView';
import {
  DividendEventModal,
  FundingReceiptModal,
  NewBrokerageModal,
  OrderModal,
  PositionModal,
  ReconcileModal,
  TransferModal,
} from './investments/InvestmentModals';

interface InvestmentsTabProps {
  investmentsData: InvestmentsData | null;
  wallets: Wallet[];
  kpis?: {
    totalLiquidity?: number;
    safeToSpend?: number;
    investmentReserve?: number;
    emergencyBuffer?: number;
  } | null;
  isSaving: boolean;
  onUpsertPosition: (payload: {
    ticker: string;
    companyName?: string;
    market?: StockMarketType;
    sector?: string;
    shares?: number;
    avgCostPerShare?: number;
    currentPrice?: number;
    currency?: string;
    annualDividendPerShare?: number;
    targetWeightPercent?: number;
    targetPrice?: number | null;
    alertAbove?: number | null;
    alertBelow?: number | null;
    convictionThesis?: string;
    isWatchlistOnly?: boolean;
    walletId?: string | null;
    syncWithWallet?: boolean;
  }) => Promise<any>;
  onUpdatePosition: (id: string, payload: any) => Promise<any>;
  onDeletePosition: (id: string) => Promise<any>;
  onExecuteOrder: (payload: {
    positionId?: string;
    ticker?: string;
    action: StockOrderAction;
    shares?: number;
    pricePerShare?: number;
    totalNativeAmount?: number;
    feeNative?: number;
    taxNative?: number;
    executedAt?: string;
    walletId?: string | null;
    syncWithWallet?: boolean;
    notes?: string;
  }) => Promise<any>;
  onDeleteOrder: (id: string) => Promise<any>;
  onExecutePaydayAllocation?: (payload: {
    walletId?: string | null;
    syncWithWallet?: boolean;
    allocations: { positionId: string; amountMad: number }[];
  }) => Promise<any>;
  onFundInvestmentWallet: (payload: {
    sourceWalletId?: string;
    destinationWalletId?: string;
    amountMad: number;
    notes?: string;
  }) => Promise<any>;
  onSyncBinanceWallet?: (payload: {
    walletId?: string;
    mode?: 'stablecoins_only' | 'full_spot_balance';
  }) => Promise<any>;
  onLogWalletCapitalTransfer?: (payload: {
    direction: 'deposit' | 'withdrawal';
    bankWalletId?: string;
    investmentWalletId?: string;
    amountMad: number;
    notes?: string;
    channel?: FundingChannel;
    receivedAmount?: number;
    receivedAsset?: FundingReceivedAsset;
    spotUsdToMad?: number;
    feeAmount?: number;
    externalOrderId?: string;
    receiptNotes?: string;
  }) => Promise<any>;
  onFetchBinanceTrades?: (params: {
    symbol: string;
    limit?: number;
    refresh?: boolean;
  }) => Promise<{ trades: BinancePersonalTrade[]; summary: BinanceSymbolTradeSummary }>;
  onFetchBinanceHistory?: (params: {
    days?: number;
    symbol?: string;
    side?: 'BUY' | 'SELL';
    limit?: number;
    refresh?: boolean;
  }) => Promise<BinanceTradeHistoryPayload>;
  onRefreshInvestments?: (forceRefresh?: boolean) => Promise<any>;
  onCreateWallet?: (payload: {
    name: string;
    type: 'Bank' | 'Cash' | 'Savings' | 'Investment';
    isMain?: boolean;
    initialBalance?: number;
  }) => Promise<any>;
  onSearchStocks: (q: string) => Promise<StockCatalogItem[]>;
  onRefresh: () => Promise<void>;
  setActiveTab?: (tab: DashboardTab) => void;
}

const SUB_TABS: { id: StocksSubView; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'charts', label: 'Charts & Report' },
  { id: 'history', label: 'Trade History' },
  { id: 'watchlist', label: 'Watchlist & Markets' },
  { id: 'capital', label: 'Capital & Accounts' },
  { id: 'helpers', label: 'Helpers' },
  { id: 'analytics', label: 'Analytics & Journal' },
];

export const InvestmentsTab: React.FC<InvestmentsTabProps> = ({
  investmentsData,
  wallets,
  kpis,
  onUpsertPosition,
  onUpdatePosition,
  onDeletePosition,
  onExecuteOrder,
  onDeleteOrder,
  onExecutePaydayAllocation,
  onFundInvestmentWallet,
  onSyncBinanceWallet,
  onLogWalletCapitalTransfer,
  onFetchBinanceTrades,
  onFetchBinanceHistory,
  onRefreshInvestments,
  onCreateWallet,
  onSearchStocks,
  onRefresh,
}) => {
  const { isPrivacyMode, togglePrivacyMode } = usePrivacy();
  const [subView, setSubView] = useState<StocksSubView>('overview');
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>('MAD');
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [inspectSymbol, setInspectSymbol] = useState<string | null>(null);
  const [positionDraft, setPositionDraft] = useState<PositionModalDraft | null>(null);
  const [orderDraft, setOrderDraft] = useState<OrderModalDraft | null>(null);
  const [transferDraft, setTransferDraft] = useState<TransferModalDraft | null>(null);
  const [receiptDraft, setReceiptDraft] = useState<FundingReceiptModalDraft | null>(null);
  const [reconcileDraft, setReconcileDraft] = useState<ReconcileModalDraft | null>(null);
  const [showNewBrokerage, setShowNewBrokerage] = useState(false);
  const [showDividendModal, setShowDividendModal] = useState(false);
  const [helperPrefill, setHelperPrefill] = useState<HelperPrefill | null>(null);

  const allPositions = useMemo(
    () => [
      ...(investmentsData?.positions || []),
      ...(investmentsData?.watchlistPositions || []),
    ],
    [investmentsData]
  );

  const inspectedPosition = useMemo<StockPosition | null>(() => {
    if (!inspectSymbol) return null;
    const upper = inspectSymbol.trim().toUpperCase();
    return allPositions.find((p) => p.ticker.toUpperCase() === upper) || null;
  }, [inspectSymbol, allPositions]);

  const handleRefreshAll = useCallback(
    async (force = true) => {
      setIsRefreshing(true);
      try {
        if (onRefreshInvestments) {
          await onRefreshInvestments(force);
        } else {
          await onRefresh();
        }
      } catch (err) {
        emitStocksToast(extractErrorMessage(err, 'Failed to refresh portfolio data.'), 'error');
      } finally {
        setIsRefreshing(false);
      }
    },
    [onRefreshInvestments, onRefresh]
  );

  const refreshAfterMutation = useCallback(async () => {
    await Promise.all([
      onRefreshInvestments ? onRefreshInvestments(false) : Promise.resolve(),
      onRefresh(),
    ]);
  }, [onRefreshInvestments, onRefresh]);

  const handleOpenHelper = useCallback((prefill: HelperPrefill) => {
    setHelperPrefill(prefill);
    setSubView('helpers');
  }, []);

  if (!investmentsData) {
    return (
      <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading stocks portfolio">
        <div className="h-10 w-64 rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          <div className="lg:col-span-4 h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        </div>
      </div>
    );
  }

  const firstInvWallet = investmentsData.investmentWallets?.[0];
  const safeToSpendMad = Math.max(
    0,
    kpis?.safeToSpend ?? investmentsData.buyingPower?.safeToSpendMad ?? 0
  );
  const usdToMad = investmentsData.rates?.USD_TO_MAD || 9.95;

  return (
    <div className="space-y-4 pb-8">
      <StocksHeaderAndKpis
        data={investmentsData}
        displayCurrency={displayCurrency}
        onChangeCurrency={setDisplayCurrency}
        isPrivacyMode={isPrivacyMode}
        onTogglePrivacy={togglePrivacyMode}
        isRefreshing={isRefreshing}
        onRefresh={() => void handleRefreshAll(true)}
        onOpenTransfer={(direction) => setTransferDraft({ direction })}
        onOpenLogTrade={() => setOrderDraft({ action: 'BUY' })}
        onOpenAccounts={() => setSubView('capital')}
        onOpenReconcileFirst={
          firstInvWallet
            ? () =>
                setReconcileDraft({
                  walletId: firstInvWallet.walletId,
                  walletName: firstInvWallet.name,
                  currentBalanceMad:
                    firstInvWallet.ledgerBalanceMad ?? firstInvWallet.uninvestedCashMad,
                  suggestedBalanceMad: firstInvWallet.isBinanceConnected
                    ? investmentsData.binance?.totalCombinedValueMad ??
                      firstInvWallet.binanceStablecoinCashMad
                    : undefined,
                })
            : undefined
        }
      />

      {/* Primary Sub-Navigation */}
      <nav
        className="border-b border-slate-200 dark:border-slate-800 overflow-x-auto"
        aria-label="Stocks workspace sections"
      >
        <div className="flex items-center gap-1 min-w-max">
          {SUB_TABS.map((tab) => {
            const active = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubView(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`px-3.5 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Active View */}
      {subView === 'overview' && (
        <PortfolioOverviewView
          data={investmentsData}
          displayCurrency={displayCurrency}
          isPrivacyMode={isPrivacyMode}
          onInspectSymbol={setInspectSymbol}
          onAddPosition={() => setPositionDraft({ mode: 'create', isWatchlistOnly: false })}
          onEditPosition={(pos) => setPositionDraft({ mode: 'edit', position: pos })}
          onOpenOrder={(pos, action) =>
            setOrderDraft({
              action,
              positionId: pos.id,
              ticker: pos.ticker,
              pricePerShare: pos.currentPriceNum || undefined,
              walletId: pos.walletId || undefined,
            })
          }
          onOpenFund={() => setTransferDraft({ direction: 'deposit' })}
          onNavigateSubView={setSubView}
          onOpenHelper={handleOpenHelper}
        />
      )}

      {subView === 'charts' && (
        <HoldingsChartsGridView
          data={investmentsData}
          displayCurrency={displayCurrency}
          isPrivacyMode={isPrivacyMode}
          onFetchBinanceHistory={onFetchBinanceHistory}
          onInspectSymbol={setInspectSymbol}
          onOpenOrder={(pos, action) =>
            setOrderDraft({
              action,
              positionId: pos.id,
              ticker: pos.ticker,
              pricePerShare: pos.currentPriceNum || undefined,
              walletId: pos.walletId || undefined,
            })
          }
          onOpenHelper={handleOpenHelper}
          onNavigateSubView={setSubView}
          onAddPosition={() => setPositionDraft({ mode: 'create', isWatchlistOnly: false })}
          onOpenFund={() => setTransferDraft({ direction: 'deposit' })}
        />
      )}

      {subView === 'history' && (
        <TradeHistoryView
          data={investmentsData}
          displayCurrency={displayCurrency}
          isPrivacyMode={isPrivacyMode}
          onFetchBinanceHistory={onFetchBinanceHistory}
          onInspectSymbol={setInspectSymbol}
          onDeleteOrder={async (id) => {
            try {
              await onDeleteOrder(id);
              emitStocksToast('Order deleted and position recalculated.');
            } catch (err) {
              emitStocksToast(extractErrorMessage(err, 'Failed to delete order.'), 'error');
            }
          }}
          onOpenLogTrade={() => setOrderDraft({ action: 'BUY' })}
        />
      )}

      {subView === 'watchlist' && (
        <WatchlistAndMarketsView
          data={investmentsData}
          displayCurrency={displayCurrency}
          isPrivacyMode={isPrivacyMode}
          onSearchStocks={onSearchStocks}
          onInspectSymbol={setInspectSymbol}
          onOpenPositionModal={setPositionDraft}
          onQuickAddWatchlist={async (item: StockCatalogItem) => {
            try {
              await onUpsertPosition({
                ticker: item.ticker,
                companyName: item.companyName,
                market: item.market,
                sector: item.sector,
                currency: item.currency,
                annualDividendPerShare: item.annualDividendPerShare,
                isWatchlistOnly: true,
              });
              emitStocksToast(`Added ${item.ticker} to your watchlist.`);
            } catch (err) {
              emitStocksToast(extractErrorMessage(err, 'Failed to add to watchlist.'), 'error');
            }
          }}
          onDeletePosition={async (id) => {
            try {
              await onDeletePosition(id);
              emitStocksToast('Removed from watchlist.');
            } catch (err) {
              emitStocksToast(extractErrorMessage(err, 'Failed to remove item.'), 'error');
            }
          }}
          onOpenOrderForTicker={(ticker, price, positionId) =>
            setOrderDraft({ action: 'BUY', ticker, pricePerShare: price, positionId })
          }
          onOpenHelper={handleOpenHelper}
        />
      )}

      {subView === 'capital' && (
        <CapitalAndAccountsView
          data={investmentsData}
          displayCurrency={displayCurrency}
          isPrivacyMode={isPrivacyMode}
          onOpenTransfer={setTransferDraft}
          onOpenReconcile={setReconcileDraft}
          onOpenNewBrokerage={() => setShowNewBrokerage(true)}
          onSyncBinance={
            onSyncBinanceWallet
              ? async (payload) => {
                  try {
                    const res = await onSyncBinanceWallet(payload);
                    emitStocksToast(res?.message || 'Binance balance synced.');
                  } catch (err) {
                    emitStocksToast(extractErrorMessage(err, 'Binance sync failed.'), 'error');
                  }
                }
              : undefined
          }
          onInspectSymbol={setInspectSymbol}
          onEditFundingReceipt={(flow) => setReceiptDraft({ flow })}
          onOpenHistory={() => setSubView('history')}
        />
      )}

      {subView === 'helpers' && (
        <TradingHelpersView
          data={investmentsData}
          displayCurrency={displayCurrency}
          prefill={helperPrefill}
          onConsumePrefill={() => setHelperPrefill(null)}
          onOpenOrderDraft={setOrderDraft}
          onSaveTargetWeights={async (updates) => {
            try {
              for (const u of updates) {
                await onUpdatePosition(u.id, { targetWeightPercent: u.targetWeightPercent });
              }
              emitStocksToast('Target weights saved.');
            } catch (err) {
              emitStocksToast(extractErrorMessage(err, 'Failed to save target weights.'), 'error');
            }
          }}
          onExecutePayday={
            onExecutePaydayAllocation
              ? async (payload) => {
                  try {
                    const res = await onExecutePaydayAllocation(payload);
                    emitStocksToast(
                      `Executed ${res?.executedCount ?? payload.allocations.length} payday allocation buys.`
                    );
                  } catch (err) {
                    emitStocksToast(extractErrorMessage(err, 'Payday allocation failed.'), 'error');
                  }
                }
              : undefined
          }
        />
      )}

      {subView === 'analytics' && (
        <AnalyticsAndJournalView
          data={investmentsData}
          displayCurrency={displayCurrency}
          isPrivacyMode={isPrivacyMode}
          onDeleteOrder={async (id) => {
            try {
              await onDeleteOrder(id);
              emitStocksToast('Order deleted and position recalculated.');
            } catch (err) {
              emitStocksToast(extractErrorMessage(err, 'Failed to delete order.'), 'error');
            }
          }}
          onOpenDividendModal={() => setShowDividendModal(true)}
          onDeleteDividendEvent={async (id) => {
            try {
              await dashboardService.deleteDividendEvent(id);
              await refreshAfterMutation();
              emitStocksToast('Dividend event deleted.');
            } catch (err) {
              emitStocksToast(extractErrorMessage(err, 'Failed to delete dividend event.'), 'error');
            }
          }}
          onOpenHistory={() => setSubView('history')}
        />
      )}

      {/* Modals */}
      {positionDraft && (
        <PositionModal
          draft={positionDraft}
          wallets={wallets}
          onClose={() => setPositionDraft(null)}
          onSaveCreate={async (payload) => {
            await onUpsertPosition(payload);
            emitStocksToast(
              payload.isWatchlistOnly
                ? `Added ${payload.ticker} to watchlist.`
                : `Saved ${payload.ticker} position.`
            );
          }}
          onSaveEdit={async (id, payload) => {
            await onUpdatePosition(id, payload);
            emitStocksToast('Position updated.');
          }}
          onDelete={async (id) => {
            await onDeletePosition(id);
            emitStocksToast('Position deleted.');
          }}
        />
      )}

      {orderDraft && (
        <OrderModal
          draft={orderDraft}
          positions={allPositions}
          wallets={wallets}
          rates={investmentsData.rates}
          onClose={() => setOrderDraft(null)}
          onExecute={async (payload) => {
            await onExecuteOrder(payload);
            emitStocksToast(`${payload.action} order logged.`);
          }}
        />
      )}

      {transferDraft && (
        <TransferModal
          draft={transferDraft}
          wallets={wallets}
          safeToSpendMad={safeToSpendMad}
          usdToMad={usdToMad}
          eurToMad={investmentsData.rates?.EUR_TO_MAD}
          onClose={() => setTransferDraft(null)}
          onSubmit={async (payload) => {
            if (onLogWalletCapitalTransfer) {
              await onLogWalletCapitalTransfer(payload);
            } else {
              await onFundInvestmentWallet({
                sourceWalletId: payload.bankWalletId,
                destinationWalletId: payload.investmentWalletId,
                amountMad: payload.amountMad,
                notes: payload.notes,
              });
            }
            emitStocksToast(
              payload.direction === 'deposit'
                ? 'Capital deposited to investment account.'
                : 'Capital withdrawn to bank wallet.'
            );
          }}
        />
      )}

      {receiptDraft && (
        <FundingReceiptModal
          draft={receiptDraft}
          usdToMad={usdToMad}
          eurToMad={investmentsData.rates?.EUR_TO_MAD}
          unmatchedP2pOrders={investmentsData.fundingConversion?.unmatchedP2pOrders}
          onClose={() => setReceiptDraft(null)}
          onSave={async (transactionId, payload) => {
            await dashboardService.upsertFundingReceipt(transactionId, payload);
            await refreshAfterMutation();
            emitStocksToast('P2P conversion receipt saved.');
          }}
          onClear={async (transactionId) => {
            await dashboardService.deleteFundingReceipt(transactionId);
            await refreshAfterMutation();
            emitStocksToast('P2P receipt cleared.');
          }}
        />
      )}

      {reconcileDraft && (
        <ReconcileModal
          draft={reconcileDraft}
          onClose={() => setReconcileDraft(null)}
          onConfirm={async (payload) => {
            const res = await dashboardService.reconcileInvestmentWallet(payload);
            await refreshAfterMutation();
            emitStocksToast(res.message || 'Wallet cash reconciled.');
          }}
        />
      )}

      {showNewBrokerage && onCreateWallet && (
        <NewBrokerageModal
          onClose={() => setShowNewBrokerage(false)}
          onCreate={async (payload) => {
            await onCreateWallet(payload);
            emitStocksToast(`Created ${payload.name} account.`);
          }}
        />
      )}

      {showDividendModal && (
        <DividendEventModal
          positions={investmentsData.positions}
          onClose={() => setShowDividendModal(false)}
          onCreate={async (payload: Partial<DividendEventRecord>) => {
            await dashboardService.createDividendEvent(payload);
            await refreshAfterMutation();
            emitStocksToast('Dividend event saved.');
          }}
        />
      )}

      <InstrumentDetailModal
        symbol={inspectSymbol}
        onClose={() => setInspectSymbol(null)}
        position={inspectedPosition}
        storedBars={
          inspectSymbol
            ? investmentsData.storedDailyBarsBySymbol?.[inspectSymbol.trim().toUpperCase()]
            : undefined
        }
        orders={investmentsData.orders}
        dividendEvents={investmentsData.dividendEvents}
        binanceTrades={investmentsData.binance?.recentTrades}
        binanceCorpActions={investmentsData.binance?.corporateActions}
        binanceConnected={Boolean(investmentsData.binance?.connected)}
        onFetchBinanceTrades={onFetchBinanceTrades}
        usdToMadRate={usdToMad}
        onOpenOrderModal={(pos, action) =>
          setOrderDraft({
            action,
            positionId: pos.id,
            ticker: pos.ticker,
            pricePerShare: pos.currentPriceNum || undefined,
            walletId: pos.walletId || undefined,
          })
        }
        onQuickAddStock={(ticker) =>
          setPositionDraft({ mode: 'create', ticker, isWatchlistOnly: true })
        }
        onSizePosition={(ticker, positionId) =>
          handleOpenHelper({ tool: 'sizer', ticker, positionId })
        }
        onAverageDown={(pos) =>
          handleOpenHelper({ tool: 'average_down', ticker: pos.ticker, positionId: pos.id })
        }
        onEditPosition={(pos) => setPositionDraft({ mode: 'edit', position: pos })}
      />
    </div>
  );
};
