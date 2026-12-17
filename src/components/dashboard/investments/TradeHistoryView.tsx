import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  BinanceAssetCategory,
  BinanceCorporateActionRecord,
  BinanceEquityOrderRecord,
  BinanceFeedStatus,
  BinanceTradeHistoryPayload,
  InvestmentsData,
} from '../../../types';
import {
  type HistoryAssetFocus,
  type HistorySideFilter,
  type HistorySourceFilter,
  buildUnifiedHistoryRows,
  filterAndSummarizeUnifiedHistory,
} from '../../../lib/binancePortfolioEngine';
import {
  DisplayCurrency,
  extractErrorMessage,
  formatDisplay,
  formatNative,
  formatQty,
  formatShortDate,
  formatShortDateTime,
  formatSignedDisplay,
  formatSignedPct,
  maskIfPrivate,
  signedTextClass,
} from './formatters';
import { StockLogo, formatAssetPrimaryLabel } from './StockLogo';

interface TradeHistoryViewProps {
  data: InvestmentsData;
  displayCurrency: DisplayCurrency;
  isPrivacyMode: boolean;
  onFetchBinanceHistory?: (params: {
    days?: number;
    symbol?: string;
    side?: 'BUY' | 'SELL';
    limit?: number;
    refresh?: boolean;
  }) => Promise<BinanceTradeHistoryPayload>;
  onInspectSymbol: (symbol: string) => void;
  onDeleteOrder: (id: string) => Promise<void>;
  onOpenLogTrade: () => void;
}

type RecordTab = 'fills' | 'orders' | 'open_orders' | 'actions';

const DAY_RANGES: { value: number; label: string }[] = [
  { value: 30, label: '30D' },
  { value: 90, label: '90D' },
  { value: 180, label: '180D' },
  { value: 365, label: '1Y' },
];

function formatSessionLabel(session?: string | null): string {
  if (!session) return '';
  const up = session.toUpperCase();
  if (up === 'PRE_MARKET' || up === 'PRE') return 'Pre-market';
  if (up === 'AFTER_HOURS' || up === 'POST_MARKET' || up === 'POST') return 'After-hours';
  if (up === 'OVERNIGHT') return 'Overnight';
  if (up === 'REGULAR' || up === 'NORMAL') return 'Regular';
  return session.replace(/_/g, ' ').toLowerCase();
}

function formatEventType(eventType: string): string {
  return eventType
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatOrderStatus(status: string): string {
  return status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

interface UnifiedActionRow {
  key: string;
  timestamp: number;
  dateIso: string;
  ticker: string;
  eventLabel: string;
  sourceLabel: string;
  qty: number | null;
  valueMad: number | null;
  valueUsd: number | null;
  note: string;
}

export const TradeHistoryView: React.FC<TradeHistoryViewProps> = ({
  data,
  displayCurrency,
  isPrivacyMode,
  onFetchBinanceHistory,
  onInspectSymbol,
  onDeleteOrder,
  onOpenLogTrade,
}) => {
  const [recordTab, setRecordTab] = useState<RecordTab>('fills');
  const [assetFocus, setAssetFocus] = useState<HistoryAssetFocus>('stocks');
  const [sourceFilter, setSourceFilter] = useState<HistorySourceFilter>('all');
  const [sideFilter, setSideFilter] = useState<HistorySideFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [days, setDays] = useState<number>(90);

  const [historyPayload, setHistoryPayload] = useState<BinanceTradeHistoryPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);

  const usdToMad = data.rates?.USD_TO_MAD || 9.95;
  const eurToMad = data.rates?.EUR_TO_MAD || 10.82;
  const binanceConnected = Boolean(data.binance?.connected);
  const binanceSyncing = Boolean(data.binance?.isSyncing);

  const moneyDec = displayCurrency === 'USD' ? 2 : 0;
  const fmt = (mad: number, dec = 2) =>
    maskIfPrivate(formatDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);
  const fmtSigned = (mad: number, dec = 2) =>
    maskIfPrivate(formatSignedDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);

  const fetchHistory = useCallback(
    async (targetDays: number, forceRefresh = false) => {
      if (!onFetchBinanceHistory || !binanceConnected) return;
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await onFetchBinanceHistory({
          days: targetDays,
          limit: 500,
          refresh: forceRefresh,
        });
        setHistoryPayload(res);
      } catch (err) {
        setError(extractErrorMessage(err, 'Unable to load Binance trade history right now.'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onFetchBinanceHistory, binanceConnected]
  );

  useEffect(() => {
    if (!binanceConnected) {
      setHistoryPayload(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    if (!onFetchBinanceHistory) {
      setLoading(false);
      return;
    }
    onFetchBinanceHistory({ days, limit: 500 })
      .then((res) => {
        if (!cancelled) setHistoryPayload(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(extractErrorMessage(err, 'Unable to load Binance trade history right now.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [binanceConnected, days, onFetchBinanceHistory]);

  const binanceTrades = useMemo(() => {
    if (historyPayload?.connected) return historyPayload.trades || [];
    if (binanceConnected) return data.binance?.recentTrades || [];
    return [];
  }, [historyPayload, binanceConnected, data.binance?.recentTrades]);

  const equityOrders = useMemo<BinanceEquityOrderRecord[]>(() => {
    if (historyPayload?.connected) return historyPayload.equityOrders || [];
    if (binanceConnected) return data.binance?.equityOrders || [];
    return [];
  }, [historyPayload, binanceConnected, data.binance?.equityOrders]);

  const openEquityOrders = useMemo<BinanceEquityOrderRecord[]>(() => {
    if (historyPayload?.connected) return historyPayload.openEquityOrders || [];
    if (binanceConnected) return data.binance?.openEquityOrders || [];
    return [];
  }, [historyPayload, binanceConnected, data.binance?.openEquityOrders]);

  const corporateActions = useMemo<BinanceCorporateActionRecord[]>(() => {
    if (historyPayload?.connected) return historyPayload.corporateActions || [];
    if (binanceConnected) return data.binance?.corporateActions || [];
    return [];
  }, [historyPayload, binanceConnected, data.binance?.corporateActions]);

  const feedStatuses = useMemo<BinanceFeedStatus[]>(() => {
    if (historyPayload?.feedStatuses && historyPayload.feedStatuses.length > 0) {
      return historyPayload.feedStatuses;
    }
    return data.binance?.feedStatuses || [];
  }, [historyPayload, data.binance?.feedStatuses]);

  const categoryByAsset = useMemo(() => {
    const map: Record<string, BinanceAssetCategory> = {};
    for (const b of data.binance?.balances || []) {
      map[b.asset] = b.category;
      if (b.rawAsset) map[b.rawAsset] = b.category;
    }
    return map;
  }, [data.binance?.balances]);

  const companyNameByTicker = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of data.catalog || []) {
      if (c.ticker && c.companyName) map.set(c.ticker.toUpperCase(), c.companyName);
    }
    for (const b of data.binance?.balances || []) {
      if (b.asset && b.assetName) map.set(b.asset.toUpperCase(), b.assetName);
    }
    for (const p of [...(data.watchlistPositions || []), ...(data.positions || [])]) {
      if (p.ticker && p.companyName) map.set(p.ticker.toUpperCase(), p.companyName);
    }
    return map;
  }, [data.catalog, data.binance?.balances, data.watchlistPositions, data.positions]);

  const stockTickerSet = useMemo(() => {
    const set = new Set<string>();
    for (const b of data.binance?.balances || []) {
      if (b.isStock || b.category === 'Tokenized Stocks & Equities') {
        set.add(b.asset.toUpperCase());
      }
    }
    for (const p of data.positions || []) {
      if (p.market !== 'CRYPTO' && p.market !== 'BINANCE') {
        set.add(p.ticker.toUpperCase());
      }
    }
    return set;
  }, [data.binance?.balances, data.positions]);

  const allUnifiedRows = useMemo(
    () =>
      buildUnifiedHistoryRows({
        binanceTrades,
        manualOrders: data.orders || [],
        usdToMad,
        eurToMad,
        stockTickerSet,
        categoryByAsset,
      }),
    [binanceTrades, data.orders, usdToMad, eurToMad, stockTickerSet, categoryByAsset]
  );

  const { filtered: filteredFills, summary } = useMemo(
    () =>
      filterAndSummarizeUnifiedHistory(allUnifiedRows, {
        assetFocus,
        source: sourceFilter,
        side: sideFilter,
        search: searchQuery,
        days,
      }),
    [allUnifiedRows, assetFocus, sourceFilter, sideFilter, searchQuery, days]
  );

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return equityOrders
      .filter((o) => {
        if (sideFilter !== 'ALL' && o.side !== sideFilter) return false;
        if (q && !`${o.symbol} ${o.rawSymbol} ${o.status} ${o.orderId}`.toUpperCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.createdTimeMs - a.createdTimeMs);
  }, [equityOrders, sideFilter, searchQuery]);

  const filteredOpenOrders = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return openEquityOrders
      .filter((o) => {
        if (sideFilter !== 'ALL' && o.side !== sideFilter) return false;
        if (q && !`${o.symbol} ${o.rawSymbol} ${o.status} ${o.orderId}`.toUpperCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.createdTimeMs - a.createdTimeMs);
  }, [openEquityOrders, sideFilter, searchQuery]);

  const actionRows = useMemo<UnifiedActionRow[]>(() => {
    const rows: UnifiedActionRow[] = [];
    const corpCashKeys = new Set<string>();

    for (const c of corporateActions) {
      if (c.eventType === 'CASH_DIVIDEND' && c.amountUsd !== null) {
        corpCashKeys.add(`${Math.floor(c.timestamp / 60000)}:${Math.round(c.amountUsd * 1000)}`);
      }
      rows.push({
        key: `ca:${c.id}`,
        timestamp: c.timestamp,
        dateIso: c.eventDate,
        ticker: c.normalizedTicker || c.assetCode,
        eventLabel: formatEventType(c.eventType),
        sourceLabel: 'Binance Stocks',
        qty: c.eventType === 'CASH_DIVIDEND' ? null : c.amount,
        valueMad: c.amountMad,
        valueUsd: c.amountUsd,
        note: c.assetCode !== c.normalizedTicker ? c.assetCode : '',
      });
    }

    for (const d of data.binance?.assetDividends || []) {
      const dedupeKey = `${Math.floor(d.divTime / 60000)}:${Math.round(d.amountUsd * 1000)}`;
      if (corpCashKeys.has(dedupeKey)) continue;
      rows.push({
        key: `bdiv:${d.id || d.tranId}`,
        timestamp: d.divTime,
        dateIso: new Date(d.divTime).toISOString(),
        ticker: d.asset,
        eventLabel: 'Distribution',
        sourceLabel: 'Binance Dividend',
        qty: d.amount,
        valueMad: d.amountMad,
        valueUsd: d.amountUsd,
        note: d.enInfo || '',
      });
    }

    for (const o of data.orders || []) {
      if (o.action !== 'DIVIDEND') continue;
      const ts = Date.parse(o.executedAt) || 0;
      const totalMad = parseFloat(o.totalMadAmount || '0') || 0;
      rows.push({
        key: `mdiv:${o.id}`,
        timestamp: ts,
        dateIso: o.executedAt,
        ticker: (o.ticker || '—').toUpperCase(),
        eventLabel: 'Cash Dividend',
        sourceLabel: o.walletName ? `Manual · ${o.walletName}` : 'Manual',
        qty: null,
        valueMad: totalMad,
        valueUsd: totalMad / usdToMad,
        note: o.notes || '',
      });
    }

    const q = searchQuery.trim().toUpperCase();
    return rows
      .filter((r) => !q || `${r.ticker} ${r.eventLabel} ${r.sourceLabel} ${r.note}`.toUpperCase().includes(q))
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [corporateActions, data.binance?.assetDividends, data.orders, searchQuery, usdToMad]);

  const relevantFeedNotices = useMemo(
    () =>
      feedStatuses.filter((f) =>
        [
          'equity_trades',
          'equity_orders',
          'equity_open_orders',
          'equity_corp_actions',
          'spot_trades',
          'convert',
        ].includes(f.feed)
      ),
    [feedStatuses]
  );

  const handleDelete = async (id: string) => {
    setDeletingOrderId(id);
    try {
      await onDeleteOrder(id);
    } finally {
      setDeletingOrderId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Summary Metrics Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-3">
        {[
          { label: 'Executions', value: String(summary.totalCount), sub: `${days}D window` },
          { label: 'Stock Trades', value: String(summary.stockCount), sub: assetFocus === 'stocks' ? 'Stocks focus' : 'In selection' },
          { label: 'Buy Volume', value: fmt(summary.buyVolumeMad, moneyDec) },
          { label: 'Sell Volume', value: fmt(summary.sellVolumeMad, moneyDec) },
          { label: 'Recorded Fees', value: fmt(summary.totalFeesMad, 2) },
          {
            label: 'Realized P&L',
            value: fmtSigned(summary.realizedPnlMad, moneyDec),
            tone: signedTextClass(summary.realizedPnlMad),
            sub:
              summary.unknownBasisSellCount > 0
                ? `${summary.unknownBasisSellCount} sell w/o prior cost`
                : undefined,
          },
        ].map((item) => (
          <div
            key={item.label}
            className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 min-w-0"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {item.label}
            </div>
            <div
              className={`mt-1 text-base sm:text-lg font-semibold tabular-nums truncate ${
                item.tone || 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {item.value}
            </div>
            {item.sub && (
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {item.sub}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Main Ledger Card */}
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {/* Top Row: Record-Type Tabs + Window + Refresh + Log Trade */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="overflow-x-auto">
            <div
              role="tablist"
              aria-label="Trade history record type"
              className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs min-w-max"
            >
              {(
                [
                  ['fills', `Trade Fills (${filteredFills.length})`],
                  ['orders', `Orders (${filteredOrders.length})`],
                  ['open_orders', `Open Orders (${filteredOpenOrders.length})`],
                  ['actions', `Dividends & Splits (${actionRows.length})`],
                ] as [RecordTab, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={recordTab === id}
                  onClick={() => setRecordTab(id)}
                  className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                    recordTab === id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs"
              role="group"
              aria-label="History date range"
            >
              {DAY_RANGES.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => setDays(r.value)}
                  className={`px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                    days === r.value
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {binanceConnected && onFetchBinanceHistory && (
              <button
                type="button"
                disabled={refreshing || loading}
                onClick={() => void fetchHistory(days, true)}
                aria-label="Refresh Binance trade history"
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}

            <button
              type="button"
              onClick={onOpenLogTrade}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Trade
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-2 text-xs">
          {recordTab === 'fills' && (
            <>
              <div
                className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5"
                role="group"
                aria-label="Asset focus"
              >
                {(
                  [
                    ['stocks', 'Stocks'],
                    ['all', 'All Assets'],
                  ] as [HistoryAssetFocus, string][]
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setAssetFocus(k)}
                    className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                      assetFocus === k
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as HistorySourceFilter)}
                aria-label="Filter by trade source"
                className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="all">All Sources</option>
                <option value="EQUITY">Binance Stocks</option>
                <option value="SPOT">Binance Spot</option>
                <option value="CONVERT">Binance Convert</option>
                <option value="MANUAL">Manual</option>
              </select>
            </>
          )}

          {recordTab !== 'actions' && (
            <select
              value={sideFilter}
              onChange={(e) => setSideFilter(e.target.value as HistorySideFilter)}
              aria-label="Filter by trade side"
              className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="ALL">All Sides</option>
              <option value="BUY">Buy</option>
              <option value="SELL">Sell</option>
            </select>
          )}

          <div className="relative w-full sm:w-auto sm:ml-auto">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ticker..."
              aria-label="Search trade history by ticker"
              className="h-8 w-full sm:w-52 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>
        </div>

        {/* Status / Error Banners */}
        {error && (
          <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/60 flex items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => void fetchHistory(days, true)}
              className="font-medium underline whitespace-nowrap shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {!binanceConnected && (
          <div className="px-4 py-2 bg-slate-50/80 dark:bg-slate-950/50 border-b border-slate-100 dark:border-slate-800/80 text-xs text-slate-600 dark:text-slate-400">
            {binanceSyncing
              ? 'Binance account is syncing in the background. Showing manually logged trades until ready.'
              : 'Showing manually logged trades. Connect read-only Binance server credentials as the workspace owner to pull Binance stock, spot, and convert history.'}
          </div>
        )}

        {/* Table Body */}
        {loading && !historyPayload && binanceConnected && filteredFills.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400" aria-busy="true">
            Loading Binance execution history for the last {days} days…
          </div>
        ) : recordTab === 'fills' ? (
          filteredFills.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400 space-y-2">
              <p>
                No {assetFocus === 'stocks' ? 'stock ' : ''}trade executions found for the selected
                filters ({days}D).
              </p>
              {assetFocus === 'stocks' && allUnifiedRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => setAssetFocus('all')}
                  className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Show all assets ({allUnifiedRows.length})
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pl-4 pr-2">Date</th>
                    <th className="py-2.5 px-2">Ticker</th>
                    <th className="py-2.5 px-2">Source</th>
                    <th className="py-2.5 px-2">Side</th>
                    <th className="py-2.5 px-2 text-right">Qty</th>
                    <th className="py-2.5 px-2 text-right">Price</th>
                    <th className="py-2.5 px-2 text-right">Total</th>
                    <th className="py-2.5 px-2 text-right">Fee</th>
                    <th className="py-2.5 px-2 text-right">P&amp;L</th>
                    <th className="py-2.5 px-2">Status</th>
                    <th className="py-2.5 pl-1 pr-3 text-right w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                  {filteredFills.map((row) => {
                    const isSell = row.side === 'SELL';
                    const isClosed = row.statusLabel === 'CLOSED_REALIZED';
                    const sessionStr = formatSessionLabel(row.session);
                    const sourceMeta = [
                      row.orderType && row.orderType !== 'CONVERT' ? row.orderType : '',
                      sessionStr,
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    const dt = new Date(row.executedAt);
                    const timeStr = Number.isNaN(dt.getTime())
                      ? ''
                      : dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
                    const statusText = isSell
                      ? 'Closed'
                      : isClosed
                      ? 'Closed'
                      : row.statusLabel === 'PARTIALLY_CLOSED'
                      ? `Partial · ${formatQty(row.openQtyRemaining)}`
                      : 'Open lot';

                    const showRaw =
                      row.rawSymbol &&
                      row.rawSymbol.toUpperCase() !== row.ticker.toUpperCase() &&
                      !row.rawSymbol.toUpperCase().startsWith(`${row.ticker.toUpperCase()}/`) &&
                      row.rawSymbol.toUpperCase() !== `${row.ticker.toUpperCase()}${row.quoteAsset.toUpperCase()}`;

                    return (
                      <tr
                        key={row.key}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 pl-4 pr-2 text-slate-500 dark:text-slate-400 whitespace-nowrap" title={formatShortDateTime(row.executedAt)}>
                          <div>{formatShortDate(row.executedAt)}</div>
                          {timeStr && (
                            <div className="text-[10px] text-slate-400 dark:text-slate-500">
                              {timeStr}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          {(() => {
                            const cname = companyNameByTicker.get(row.ticker.toUpperCase());
                            const lbl = formatAssetPrimaryLabel(cname, row.ticker);
                            return (
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(row.ticker)}
                                className="flex items-center gap-2 text-left group min-w-0"
                              >
                                <StockLogo symbol={row.ticker} companyName={cname} size="sm" />
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate max-w-[150px]">
                                    {lbl.primary}
                                  </div>
                                  {(lbl.secondary || showRaw) && (
                                    <div className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight">
                                      {lbl.secondary || ''}
                                      {lbl.secondary && showRaw ? ' · ' : ''}
                                      {showRaw ? row.rawSymbol : ''}
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })()}
                        </td>
                        <td className="py-2.5 px-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          <div>{row.sourceLabel}</div>
                          {sourceMeta && (
                            <div className="text-[10px] text-slate-400 dark:text-slate-500">
                              {sourceMeta}
                            </div>
                          )}
                        </td>
                        <td
                          className={`py-2.5 px-2 font-semibold whitespace-nowrap ${
                            isSell
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {row.side}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {isPrivacyMode ? '••••' : formatQty(row.qty)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {formatNative(row.priceNative, row.quoteAsset)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {fmt(row.totalMad, displayCurrency === 'USD' ? 2 : 0)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {row.feeSource === 'unknown' ? (
                            '—'
                          ) : row.feeSource === 'none' ? (
                            <div>
                              <div>{fmt(0, 2)}</div>
                              {row.source === 'CONVERT' && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  spread
                                </div>
                              )}
                            </div>
                          ) : (
                            <div>
                              <div>{fmt(row.feeMad, 2)}</div>
                              {row.feeSource === 'order_allocated' && (
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                  alloc.
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          {isSell ? (
                            !row.hasKnownCostBasis || row.pnlMad === null ? (
                              <span
                                className="text-slate-400 dark:text-slate-500"
                                title="Cost basis lies outside the synced history window"
                              >
                                —
                              </span>
                            ) : (
                              <div>
                                <div className={`font-medium ${signedTextClass(row.pnlMad)}`}>
                                  {fmtSigned(row.pnlMad, displayCurrency === 'USD' ? 2 : 0)}
                                </div>
                                {row.pnlPercent !== null && (
                                  <div className={`text-[10px] ${signedTextClass(row.pnlPercent)}`}>
                                    {isPrivacyMode ? '••%' : formatSignedPct(row.pnlPercent)}
                                  </div>
                                )}
                              </div>
                            )
                          ) : isClosed ? (
                            <span className="text-slate-400 dark:text-slate-500">—</span>
                          ) : row.pnlMad !== null ? (
                            <div>
                              <div className={`font-medium ${signedTextClass(row.pnlMad)}`}>
                                {fmtSigned(row.pnlMad, displayCurrency === 'USD' ? 2 : 0)}
                              </div>
                              <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                open
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-slate-500 dark:text-slate-400 whitespace-nowrap" title={row.statusLabel === 'PARTIALLY_CLOSED' ? `${formatQty(row.openQtyRemaining)} remaining open` : undefined}>
                          {statusText}
                        </td>
                        <td className="py-2.5 pl-1 pr-3 text-right whitespace-nowrap">
                          {row.origin === 'manual' && row.manualOrderId && (
                            <button
                              type="button"
                              disabled={deletingOrderId === row.manualOrderId}
                              onClick={() => void handleDelete(row.manualOrderId!)}
                              aria-label={`Delete ${row.ticker} ${row.side} order (${formatQty(
                                row.qty
                              )} on ${formatShortDate(row.executedAt)})`}
                              title="Delete order and replay position"
                              className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : recordTab === 'orders' || recordTab === 'open_orders' ? (
          (() => {
            const list = recordTab === 'orders' ? filteredOrders : filteredOpenOrders;
            if (list.length === 0) {
              return (
                <div className="px-4 py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {recordTab === 'open_orders'
                    ? 'No open Binance stock orders.'
                    : 'No Binance stock orders returned for this period.'}
                </div>
              );
            }
            return (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pl-4 pr-2.5">Created</th>
                      <th className="py-2.5 px-2.5">Ticker</th>
                      <th className="py-2.5 px-2.5">Type / Session</th>
                      <th className="py-2.5 px-2.5">Side</th>
                      <th className="py-2.5 px-2.5 text-right">Filled / Qty</th>
                      <th className="py-2.5 px-2.5 text-right">Price</th>
                      <th className="py-2.5 px-2.5 text-right">Filled Total</th>
                      <th className="py-2.5 px-2.5 text-right">Fee</th>
                      <th className="py-2.5 pl-2.5 pr-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                    {list.map((ord) => (
                      <tr
                        key={ord.orderId}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 pl-4 pr-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatShortDateTime(ord.createdAt)}
                        </td>
                        <td className="py-2.5 px-2.5 whitespace-nowrap">
                          {(() => {
                            const cname = companyNameByTicker.get(ord.symbol.toUpperCase());
                            const lbl = formatAssetPrimaryLabel(cname, ord.symbol);
                            return (
                              <button
                                type="button"
                                onClick={() => onInspectSymbol(ord.symbol)}
                                className="flex items-center gap-2 text-left group min-w-0"
                              >
                                <StockLogo symbol={ord.symbol} companyName={cname} size="sm" />
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate max-w-[150px]">
                                    {lbl.primary}
                                  </div>
                                  {(lbl.secondary || (ord.rawSymbol && ord.rawSymbol !== ord.symbol)) && (
                                    <div className="text-[10px] text-slate-400 leading-tight">
                                      {lbl.secondary || ''}
                                      {lbl.secondary && ord.rawSymbol && ord.rawSymbol !== ord.symbol ? ' · ' : ''}
                                      {ord.rawSymbol && ord.rawSymbol !== ord.symbol ? ord.rawSymbol : ''}
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })()}
                        </td>
                        <td className="py-2.5 px-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {ord.orderType}
                          {ord.session ? ` · ${formatSessionLabel(ord.session)}` : ''}
                        </td>
                        <td
                          className={`py-2.5 px-2.5 font-semibold whitespace-nowrap ${
                            ord.side === 'SELL'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {ord.side}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {isPrivacyMode
                            ? '••••'
                            : `${formatQty(ord.filledQty)} / ${
                                ord.qty > 0 ? formatQty(ord.qty) : ord.notional ? formatNative(ord.notional, ord.quote) : '—'
                              }`}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {ord.avgFilledPrice
                            ? formatNative(ord.avgFilledPrice, ord.quote)
                            : ord.limitPrice
                            ? `${formatNative(ord.limitPrice, ord.quote)} lim`
                            : 'Market'}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {fmt(ord.filledTotalMad, displayCurrency === 'USD' ? 2 : 0)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {fmt(ord.feeMad, 2)}
                        </td>
                        <td className="py-2.5 pl-2.5 pr-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {formatOrderStatus(ord.status)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()
        ) : actionRows.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            No dividends, splits, or corporate actions recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-4 pr-3">Date</th>
                  <th className="py-2.5 px-3">Ticker</th>
                  <th className="py-2.5 px-3">Event</th>
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 px-3 text-right">Amount / Qty</th>
                  <th className="py-2.5 px-3 text-right">Value</th>
                  <th className="py-2.5 pl-3 pr-4 hidden md:table-cell">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                {actionRows.map((a) => (
                  <tr
                    key={a.key}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 pl-4 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatShortDate(a.dateIso)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {(() => {
                        const cname = companyNameByTicker.get(a.ticker.toUpperCase());
                        const lbl = formatAssetPrimaryLabel(cname, a.ticker);
                        return (
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(a.ticker)}
                            className="flex items-center gap-2 text-left group min-w-0"
                          >
                            <StockLogo symbol={a.ticker} companyName={cname} size="sm" />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate max-w-[150px]">
                                {lbl.primary}
                              </div>
                              {lbl.secondary && (
                                <div className="text-[10px] text-slate-400 leading-tight">
                                  {lbl.secondary}
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })()}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {a.eventLabel}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {a.sourceLabel}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {a.qty !== null ? (isPrivacyMode ? '••••' : formatQty(a.qty)) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      {a.valueMad !== null
                        ? fmtSigned(a.valueMad, displayCurrency === 'USD' ? 2 : 0)
                        : '—'}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 hidden md:table-cell text-slate-500 dark:text-slate-400 max-w-[240px] truncate">
                      {a.note || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Quiet Feed Coverage & Binance Alpha Note */}
        <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950/40 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
          {relevantFeedNotices.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-medium text-slate-600 dark:text-slate-300">Feeds:</span>
              {relevantFeedNotices.map((f, idx) => (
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
                    {f.label}{' '}
                    {f.status === 'ok'
                      ? `(${f.count ?? 0})`
                      : f.status === 'unavailable'
                      ? 'unavailable'
                      : f.status === 'partial'
                      ? `partial (${f.count ?? 0})`
                      : f.status}
                  </span>
                </React.Fragment>
              ))}
            </div>
          )}
          <p>
            Stock executions are read from Binance&apos;s Stocks Trading API (when enabled for your
            account/region), Spot trades, Convert, and manual entries. Binance Alpha does not expose
            a private order-history API; export Alpha history via CSV from Binance&apos;s Data
            Download Center.
          </p>
        </div>
      </div>
    </div>
  );
};
