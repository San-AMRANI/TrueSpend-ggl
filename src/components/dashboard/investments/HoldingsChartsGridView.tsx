import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpDown,
  CandlestickChart,
  Columns2,
  Columns3,
  Eye,
  LayoutGrid,
  Plus,
  RefreshCw,
  Rows3,
  Search,
  SlidersHorizontal,
  TrendingUp,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import type {
  BinanceCorporateActionRecord,
  BinanceEquityOrderRecord,
  BinancePersonalTrade,
  BinanceSpotAssetBalance,
  BinanceSymbolTradeSummary,
  BinanceTradeHistoryPayload,
  BinanceUnsettledBalance,
  DailyOhlcvBar,
  HoldingsChartMode,
  HoldingsChartOverlayConfig,
  HoldingsChartPeriod,
  HoldingsChartStyle,
  InvestmentsData,
  SpexReportActionItem,
  SpexStockReportFocus,
  SpexStockReportResponse,
  StockOrderAction,
  StockPosition,
} from '../../../types';
import {
  DEFAULT_HOLDINGS_CHART_OVERLAYS,
  type HoldingChartModel,
  buildComparisonSeries,
  buildHoldingChartModel,
  buildPortfolioQuantitativeBrief,
  canonicalizeHoldingTicker,
} from '../../../lib/holdingsChartEngine';
import { isCashOrStablePosition, isStockOrEtfPosition } from '../../../lib/stockPortfolioEngine';
import {
  MODEL_AUTO,
  MODEL_GEMINI_AUTO,
  MODEL_NVIDIA_AUTO,
  getAiProviderCategory,
  getSavedPreferredAiModel,
} from '../../../lib/aiModels';
import { dashboardService } from '../../../services/api/dashboardService';
import {
  DisplayCurrency,
  HelperPrefill,
  StocksSubView,
  emitStocksToast,
  extractErrorMessage,
} from './formatters';
import { HoldingChartCard } from './HoldingChartCard';
import { SpexStockReportPanel } from './SpexStockReportPanel';

interface HoldingsChartsGridViewProps {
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
  onOpenOrder: (pos: StockPosition, action: StockOrderAction) => void;
  onOpenHelper: (prefill: HelperPrefill) => void;
  onNavigateSubView: (view: StocksSubView) => void;
  onAddPosition: () => void;
  onOpenFund: () => void;
}

type AssetFilter = 'stocks' | 'all' | 'other';
type SortKey =
  | 'value'
  | 'pnl'
  | 'return_pct'
  | 'change_24h'
  | 'weight'
  | 'rsi_asc'
  | 'rsi_desc'
  | 'trades'
  | 'ticker';

const PERIODS: HoldingsChartPeriod[] = ['1M', '3M', '6M', 'YTD', '1Y', 'ALL'];
const MODES: { id: HoldingsChartMode; label: string }[] = [
  { id: 'price', label: 'Price' },
  { id: 'pct_from_cost', label: '% vs cost' },
  { id: 'pct_change', label: '% change' },
];

const OVERLAY_TOGGLES: { key: keyof HoldingsChartOverlayConfig; label: string }[] = [
  { key: 'avgCost', label: 'Avg cost' },
  { key: 'breakeven', label: 'Breakeven' },
  { key: 'trades', label: 'Trade markers' },
  { key: 'dividends', label: 'Div / corp actions' },
  { key: 'planLevels', label: 'Plan & open orders' },
  { key: 'runningCost', label: 'Running cost' },
  { key: 'sma20', label: 'SMA 20' },
  { key: 'sma50', label: 'SMA 50' },
  { key: 'bollinger', label: 'Bollinger' },
  { key: 'volume', label: 'Volume' },
  { key: 'rsi', label: 'RSI (14)' },
  { key: 'fitPlanLevels', label: 'Fit all levels' },
];

const COMPARE_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#f43f5e', '#0ea5e9', '#8b5cf6'];
const SPEX_REPORT_ENGINE_STORAGE_KEY = 'truespend_spex_stock_report_engine';

function getInitialReportAiModel(): string {
  try {
    const saved = localStorage.getItem(SPEX_REPORT_ENGINE_STORAGE_KEY);
    if (saved === MODEL_AUTO || saved === MODEL_NVIDIA_AUTO || saved === MODEL_GEMINI_AUTO) {
      return saved;
    }
  } catch {}
  const category = getAiProviderCategory(getSavedPreferredAiModel());
  if (category === 'nvidia') return MODEL_NVIDIA_AUTO;
  if (category === 'gemini') return MODEL_GEMINI_AUTO;
  return MODEL_AUTO;
}

function pickBetterBars(
  existing: DailyOhlcvBar[] | undefined,
  incoming: DailyOhlcvBar[] | undefined
): DailyOhlcvBar[] {
  const a = existing || [];
  const b = incoming || [];
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  const aEst = a[a.length - 1]?.provider === 'estimated_reference';
  const bEst = b[b.length - 1]?.provider === 'estimated_reference';
  if (aEst && !bEst) return b;
  if (!aEst && bEst) return a;
  const aLast = a[a.length - 1]?.date || '';
  const bLast = b[b.length - 1]?.date || '';
  if (bLast > aLast) return b;
  return b.length >= a.length ? b : a;
}

export const HoldingsChartsGridView: React.FC<HoldingsChartsGridViewProps> = ({
  data,
  displayCurrency,
  isPrivacyMode,
  onFetchBinanceHistory,
  onInspectSymbol,
  onOpenOrder,
  onOpenHelper,
  onNavigateSubView,
  onAddPosition,
  onOpenFund,
}) => {
  const usdToMad = data.rates?.USD_TO_MAD || 9.95;
  const eurToMad = data.rates?.EUR_TO_MAD || usdToMad * 1.087;

  // Grid & chart controls
  const [assetFilter, setAssetFilter] = useState<AssetFilter>('stocks');
  const [includeWatchlist, setIncludeWatchlist] = useState(false);
  const [period, setPeriod] = useState<HoldingsChartPeriod>('3M');
  const [mode, setMode] = useState<HoldingsChartMode>('price');
  const [chartStyle, setChartStyle] = useState<HoldingsChartStyle>(() => {
    try {
      const saved = localStorage.getItem('truespend_holdings_chart_style');
      return saved === 'area' || saved === 'candles' ? saved : 'candles';
    } catch {
      return 'candles';
    }
  });
  const [columns, setColumns] = useState<1 | 2 | 3>(2);
  const [sortKey, setSortKey] = useState<SortKey>('value');
  const [searchQuery, setSearchQuery] = useState('');
  const [showOverlayBar, setShowOverlayBar] = useState(false);
  const [overlays, setOverlays] = useState<HoldingsChartOverlayConfig>(
    DEFAULT_HOLDINGS_CHART_OVERLAYS
  );

  useEffect(() => {
    try {
      localStorage.setItem('truespend_holdings_chart_style', chartStyle);
    } catch {}
  }, [chartStyle]);
  const [expandedTicker, setExpandedTicker] = useState<string | null>(null);
  const [compareTickers, setCompareTickers] = useState<string[]>([]);
  const [compareBenchmarks, setCompareBenchmarks] = useState<string[]>(['SPY']);

  // Market bars cache (merged with data.storedDailyBarsBySymbol)
  const [extraBars, setExtraBars] = useState<Record<string, DailyOhlcvBar[]>>({});
  const [isLoadingBars, setIsLoadingBars] = useState(false);
  const [barsError, setBarsError] = useState<string | null>(null);
  const requestedSymbolsRef = useRef<Set<string>>(new Set());

  // Extended 365-day Binance trade history cache
  const [extendedTrades, setExtendedTrades] = useState<BinancePersonalTrade[]>([]);
  const [extendedOpenOrders, setExtendedOpenOrders] = useState<BinanceEquityOrderRecord[]>([]);
  const [extendedCorpActions, setExtendedCorpActions] = useState<BinanceCorporateActionRecord[]>([]);
  const [extendedUnsettled, setExtendedUnsettled] = useState<BinanceUnsettledBalance[]>([]);
  const [extendedSummaries, setExtendedSummaries] = useState<BinanceSymbolTradeSummary[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const fetchedHistoryRef = useRef(false);

  // Spex report state
  const [reportFocus, setReportFocus] = useState<SpexStockReportFocus>('full');
  const [reportAiModel, setReportAiModel] = useState<string>(getInitialReportAiModel);
  const [report, setReport] = useState<SpexStockReportResponse | null>(null);
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [isReportCollapsed, setIsReportCollapsed] = useState(true);
  const autoGeneratedKeyRef = useRef<string | null>(null);
  const reportReqIdRef = useRef(0);

  useEffect(() => {
    try {
      localStorage.setItem(SPEX_REPORT_ENGINE_STORAGE_KEY, reportAiModel);
    } catch {}
  }, [reportAiModel]);

  // Active non-cash positions
  const activeHoldings = useMemo(
    () =>
      (data.positions || []).filter(
        (p) => !p.isWatchlistOnly && p.sharesNum > 0 && !isCashOrStablePosition(p)
      ),
    [data.positions]
  );

  const stockHoldingsCount = useMemo(
    () => activeHoldings.filter((p) => isStockOrEtfPosition(p)).length,
    [activeHoldings]
  );
  const otherHoldingsCount = activeHoldings.length - stockHoldingsCount;

  // If user has only crypto and no stocks, default filter gracefully to 'all' once
  const didInitFilterRef = useRef(false);
  useEffect(() => {
    if (didInitFilterRef.current) return;
    if (activeHoldings.length > 0) {
      didInitFilterRef.current = true;
      if (stockHoldingsCount === 0 && otherHoldingsCount > 0) {
        setAssetFilter('all');
      }
    }
  }, [activeHoldings.length, stockHoldingsCount, otherHoldingsCount]);

  const candidatePositions = useMemo(() => {
    const base = activeHoldings.filter((p) => {
      if (assetFilter === 'stocks') return isStockOrEtfPosition(p);
      if (assetFilter === 'other') return !isStockOrEtfPosition(p);
      return true;
    });
    if (!includeWatchlist) return base;
    const heldCanon = new Set(base.map((p) => canonicalizeHoldingTicker(p.rawHeldTicker || p.ticker)));
    const wl = (data.watchlistPositions || []).filter(
      (p) => !heldCanon.has(canonicalizeHoldingTicker(p.ticker))
    );
    return [...base, ...wl];
  }, [activeHoldings, assetFilter, includeWatchlist, data.watchlistPositions]);

  // Combined bars lookup
  const mergedBarsBySymbol = useMemo(() => {
    const out: Record<string, DailyOhlcvBar[]> = {};
    for (const [sym, bars] of Object.entries(data.storedDailyBarsBySymbol || {})) {
      const canon = canonicalizeHoldingTicker(sym);
      out[canon] = pickBetterBars(out[canon], bars);
      out[sym.toUpperCase()] = out[canon];
    }
    for (const [sym, bars] of Object.entries(extraBars)) {
      const canon = canonicalizeHoldingTicker(sym);
      out[canon] = pickBetterBars(out[canon], bars);
      out[sym.toUpperCase()] = out[canon];
    }
    return out;
  }, [data.storedDailyBarsBySymbol, extraBars]);

  const fetchBarsForSymbols = useCallback(async (symbols: string[], forceRefresh = false) => {
    const clean = Array.from(
      new Set(symbols.map((s) => canonicalizeHoldingTicker(s)).filter((s) => s.length > 0))
    ).slice(0, 24);
    if (clean.length === 0) return;
    setIsLoadingBars(true);
    setBarsError(null);
    clean.forEach((s) => requestedSymbolsRef.current.add(s));
    try {
      const res = await dashboardService.getInvestmentChartBars({ symbols: clean, forceRefresh });
      if (res?.barsBySymbol) {
        setExtraBars((prev) => {
          const next = { ...prev };
          for (const [sym, bars] of Object.entries(res.barsBySymbol)) {
            const canon = canonicalizeHoldingTicker(sym);
            next[canon] = forceRefresh ? bars : pickBetterBars(prev[canon], bars);
          }
          return next;
        });
      }
    } catch (err) {
      const msg = extractErrorMessage(err, 'Failed to fetch daily chart history.');
      setBarsError(msg);
      if (forceRefresh) emitStocksToast(msg, 'error');
    } finally {
      setIsLoadingBars(false);
    }
  }, []);

  // Auto-fetch missing bars for visible holdings (+ active comparison benchmarks)
  useEffect(() => {
    const needed: string[] = [];
    for (const p of candidatePositions) {
      const canon = canonicalizeHoldingTicker(p.rawHeldTicker || p.ticker);
      if (!canon || requestedSymbolsRef.current.has(canon)) continue;
      const existing = mergedBarsBySymbol[canon];
      const isEst = existing && existing.length > 0 && existing[existing.length - 1]?.provider === 'estimated_reference';
      if (!existing || existing.length < 60 || isEst) {
        needed.push(canon);
      }
    }
    if (compareTickers.length >= 2) {
      for (const bm of compareBenchmarks) {
        const canon = canonicalizeHoldingTicker(bm);
        if (!canon || requestedSymbolsRef.current.has(canon)) continue;
        const existing = mergedBarsBySymbol[canon];
        if (!existing || existing.length < 60) needed.push(canon);
      }
    }
    if (needed.length > 0) {
      void fetchBarsForSymbols(needed, false);
    }
  }, [candidatePositions, compareTickers.length, compareBenchmarks, mergedBarsBySymbol, fetchBarsForSymbols]);

  // Auto-fetch 365-day Binance trade history once when connected so older fills appear on charts
  useEffect(() => {
    if (fetchedHistoryRef.current || !data.binance?.connected || !onFetchBinanceHistory) return;
    fetchedHistoryRef.current = true;
    setIsLoadingHistory(true);
    void onFetchBinanceHistory({ days: 365, limit: 500, refresh: false })
      .then((payload) => {
        if (!payload?.connected) return;
        setExtendedTrades(payload.trades || []);
        setExtendedOpenOrders(payload.openEquityOrders || []);
        setExtendedCorpActions(payload.corporateActions || []);
        setExtendedUnsettled(payload.unsettledBalances || []);
        setExtendedSummaries(payload.symbolSummaries || []);
      })
      .catch(() => {
        // Non-fatal — recentTrades inside InvestmentsData remain active
      })
      .finally(() => setIsLoadingHistory(false));
  }, [data.binance?.connected, onFetchBinanceHistory]);

  // Binance lookup maps
  const allBinanceTrades = useMemo(
    () => [...(data.binance?.recentTrades || []), ...extendedTrades],
    [data.binance?.recentTrades, extendedTrades]
  );
  const allOpenOrders = useMemo(
    () => (extendedOpenOrders.length > 0 ? extendedOpenOrders : data.binance?.openEquityOrders || []),
    [extendedOpenOrders, data.binance?.openEquityOrders]
  );
  const allCorpActions = useMemo(
    () => (extendedCorpActions.length > 0 ? extendedCorpActions : data.binance?.corporateActions || []),
    [extendedCorpActions, data.binance?.corporateActions]
  );

  const balanceByCanon = useMemo(() => {
    const map = new Map<string, BinanceSpotAssetBalance>();
    for (const b of data.binance?.balances || []) {
      const c = canonicalizeHoldingTicker(b.rawAsset || b.asset);
      if (c && !map.has(c)) map.set(c, b);
    }
    return map;
  }, [data.binance?.balances]);

  const summaryByCanon = useMemo(() => {
    const map = new Map<string, BinanceSymbolTradeSummary>();
    for (const s of [...(data.binance?.symbolSummaries || []), ...extendedSummaries]) {
      const c = canonicalizeHoldingTicker(s.baseAsset || s.symbol);
      if (c) map.set(c, s);
    }
    return map;
  }, [data.binance?.symbolSummaries, extendedSummaries]);

  const unsettledByCanon = useMemo(() => {
    const map = new Map<string, BinanceUnsettledBalance>();
    const list = extendedUnsettled.length > 0 ? extendedUnsettled : data.binance?.unsettledBalances || [];
    for (const u of list) {
      const c = canonicalizeHoldingTicker(u.asset);
      if (c && !map.has(c)) map.set(c, u);
    }
    return map;
  }, [extendedUnsettled, data.binance?.unsettledBalances]);

  // Build chart models for all candidate positions
  const allModels = useMemo<HoldingChartModel[]>(() => {
    return candidatePositions.map((pos) => {
      const canon = canonicalizeHoldingTicker(pos.rawHeldTicker || pos.ticker);
      return buildHoldingChartModel({
        position: pos,
        bars: mergedBarsBySymbol[canon] || mergedBarsBySymbol[pos.ticker.toUpperCase()] || [],
        binanceTrades: allBinanceTrades,
        manualOrders: data.orders || [],
        binanceBalance: balanceByCanon.get(canon) || null,
        symbolSummary: summaryByCanon.get(canon) || null,
        openEquityOrders: allOpenOrders,
        corporateActions: allCorpActions,
        dividendEvents: data.dividendEvents || [],
        assetDividends: data.binance?.assetDividends || [],
        unsettledBalance: unsettledByCanon.get(canon) || null,
        usdToMad,
        eurToMad,
        period,
        mode,
        overlays,
      });
    });
  }, [
    candidatePositions,
    mergedBarsBySymbol,
    allBinanceTrades,
    data.orders,
    data.dividendEvents,
    data.binance?.assetDividends,
    balanceByCanon,
    summaryByCanon,
    allOpenOrders,
    allCorpActions,
    unsettledByCanon,
    usdToMad,
    eurToMad,
    period,
    mode,
    overlays,
  ]);

  // Filter & sort models
  const visibleModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? allModels.filter(
          (m) =>
            m.canonicalTicker.toLowerCase().includes(q) ||
            (m.position.companyName || '').toLowerCase().includes(q) ||
            (m.position.sector || '').toLowerCase().includes(q)
        )
      : allModels;

    const sorted = [...filtered].sort((a, b) => {
      if (a.isWatchlist !== b.isWatchlist) return a.isWatchlist ? 1 : -1;
      switch (sortKey) {
        case 'pnl':
          return b.unrealizedPnlMad - a.unrealizedPnlMad;
        case 'return_pct':
          return (b.unrealizedPnlPct ?? -9999) - (a.unrealizedPnlPct ?? -9999);
        case 'change_24h':
          return b.change24hPct - a.change24hPct;
        case 'weight':
          return b.weightPct - a.weightPct;
        case 'rsi_asc':
          return (a.latestRsi14 ?? 999) - (b.latestRsi14 ?? 999);
        case 'rsi_desc':
          return (b.latestRsi14 ?? -999) - (a.latestRsi14 ?? -999);
        case 'trades':
          return b.buyCount + b.sellCount - (a.buyCount + a.sellCount);
        case 'ticker':
          return a.canonicalTicker.localeCompare(b.canonicalTicker);
        case 'value':
        default:
          return b.marketValueMad - a.marketValueMad;
      }
    });

    // Pin expanded chart to the top so expanding in a 2/3-col grid never jumps below the fold
    if (expandedTicker) {
      const idx = sorted.findIndex((m) => m.canonicalTicker === expandedTicker);
      if (idx > 0) {
        const [item] = sorted.splice(idx, 1);
        sorted.unshift(item);
      }
    }
    return sorted;
  }, [allModels, searchQuery, sortKey, expandedTicker]);

  // Deterministic quantitative brief for Spex panel (instant, zero-wait)
  const fallbackQuantitative = useMemo(
    () =>
      buildPortfolioQuantitativeBrief({
        data,
        holdingModels: allModels,
        extraBinanceTrades: extendedTrades,
      }),
    [data, allModels, extendedTrades]
  );

  // Trigger Spex report generation
  const includeCryptoInReport = assetFilter !== 'stocks';
  const loadSpexReport = useCallback(
    async (
      focusToUse: SpexStockReportFocus,
      periodToUse: HoldingsChartPeriod,
      currencyToUse: DisplayCurrency,
      includeCrypto: boolean,
      forceRefresh: boolean,
      preferredModelToUse: string
    ) => {
      const reqId = ++reportReqIdRef.current;
      setIsLoadingReport(true);
      setReportError(null);
      try {
        const res = await dashboardService.generateSpexStockReport({
          focus: focusToUse,
          period: periodToUse,
          displayCurrency: currencyToUse,
          includeCrypto,
          forceRefresh,
          preferredModel: preferredModelToUse,
        });
        if (reqId !== reportReqIdRef.current) return;
        setReport(res);
      } catch (err) {
        if (reqId !== reportReqIdRef.current) return;
        setReportError(extractErrorMessage(err, 'Unable to load the Spex portfolio report.'));
      } finally {
        if (reqId === reportReqIdRef.current) {
          setIsLoadingReport(false);
        }
      }
    },
    []
  );

  // Auto-generate Spex report once when entering Charts tab (or switching focus/provider) if holdings exist
  useEffect(() => {
    if (activeHoldings.length === 0) return;
    const autoKey = `${reportFocus}:${reportAiModel}:${activeHoldings.length > 0 ? 'has' : 'none'}`;
    if (autoGeneratedKeyRef.current === autoKey) return;
    autoGeneratedKeyRef.current = autoKey;
    void loadSpexReport(
      reportFocus,
      period,
      displayCurrency,
      includeCryptoInReport,
      false,
      reportAiModel
    );
  }, [
    activeHoldings.length,
    reportFocus,
    reportAiModel,
    period,
    displayCurrency,
    includeCryptoInReport,
    loadSpexReport,
  ]);

  // Comparison series
  const comparedModels = useMemo(
    () => allModels.filter((m) => compareTickers.includes(m.canonicalTicker)),
    [allModels, compareTickers]
  );

  const comparisonData = useMemo(() => {
    if (comparedModels.length < 2) return [];
    const benchmarks = compareBenchmarks
      .map((ticker) => ({ ticker, bars: mergedBarsBySymbol[ticker] || [] }))
      .filter((b) => b.bars.length >= 2);
    return buildComparisonSeries({ models: comparedModels, benchmarks, period });
  }, [comparedModels, compareBenchmarks, mergedBarsBySymbol, period]);

  const handleToggleCompare = useCallback((ticker: string) => {
    setCompareTickers((prev) => {
      if (prev.includes(ticker)) return prev.filter((t) => t !== ticker);
      if (prev.length >= 6) {
        emitStocksToast('Compare up to 6 holdings at once.', 'info');
        return prev;
      }
      return [...prev, ticker];
    });
  }, []);

  const handleToggleOverlay = useCallback((key: keyof HoldingsChartOverlayConfig) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleFocusHoldingChart = useCallback((ticker: string) => {
    const clean = canonicalizeHoldingTicker(ticker);
    setExpandedTicker(clean);
    window.requestAnimationFrame(() => {
      const el = document.getElementById(`holding-chart-${clean}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  const handleTriggerReportAction = useCallback(
    (action: SpexReportActionItem) => {
      if (action.targetView === 'inspect' && action.ticker) {
        onInspectSymbol(action.ticker);
      } else if (action.targetView === 'helpers') {
        onOpenHelper({ tool: action.ticker ? 'sizer' : 'rebalancer', ticker: action.ticker || undefined });
      } else if (action.targetView === 'capital') {
        onNavigateSubView('capital');
      } else if (action.targetView === 'history') {
        onNavigateSubView('history');
      } else if (action.targetView === 'watchlist') {
        onNavigateSubView('watchlist');
      } else if (action.ticker) {
        handleFocusHoldingChart(action.ticker);
      }
    },
    [onInspectSymbol, onOpenHelper, onNavigateSubView, handleFocusHoldingChart]
  );

  // Quiet source summary for toolbar
  const qualityCounts = useMemo(() => {
    let binance = 0;
    let eod = 0;
    let est = 0;
    for (const m of visibleModels) {
      if (m.dataQuality === 'binance_klines') binance++;
      else if (m.dataQuality === 'eod_cached') eod++;
      else if (m.dataQuality === 'estimated') est++;
    }
    return { binance, eod, est };
  }, [visibleModels]);

  const activeOverlaysCount = useMemo(
    () => Object.values(overlays).filter(Boolean).length,
    [overlays]
  );

  const isCompletelyEmpty =
    activeHoldings.length === 0 && (data.watchlistPositions || []).length === 0;

  if (isCompletelyEmpty) {
    return (
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-14 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
          <LayoutGrid className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
          Your multi-chart grid is ready
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Add a stock, sync Binance, or save tickers to your watchlist to inspect synchronized price
          charts with cost basis, trade fills, open orders, and an auto-generated Spex report.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onAddPosition}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add First Stock
          </button>
          <button
            type="button"
            onClick={onOpenFund}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <WalletIcon className="h-4 w-4" />
            Fund Brokerage Account
          </button>
        </div>
      </div>
    );
  }

  const gridColsClass =
    columns === 1
      ? 'grid-cols-1'
      : columns === 3
      ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
      : 'grid-cols-1 xl:grid-cols-2';

  return (
    <div className="space-y-4">
      {/* Auto-Generated Spex Portfolio Report (compact header preview above grid by default) */}
      {activeHoldings.length > 0 && (
        <SpexStockReportPanel
          report={report}
          fallbackQuantitative={fallbackQuantitative}
          focus={reportFocus}
          aiModel={reportAiModel}
          period={period}
          isLoading={isLoadingReport}
          requestError={reportError}
          isCollapsed={isReportCollapsed}
          displayCurrency={displayCurrency}
          isPrivacyMode={isPrivacyMode}
          onChangeFocus={(nextFocus) => {
            setReportFocus(nextFocus);
            setIsReportCollapsed(false);
          }}
          onChangeAiModel={(nextModel) => {
            const shouldForce =
              nextModel === reportAiModel ||
              Boolean(reportError) ||
              Boolean(report && report.aiStatus !== 'ready');
            setReportAiModel(nextModel);
            setIsReportCollapsed(false);
            autoGeneratedKeyRef.current = `${reportFocus}:${nextModel}:${activeHoldings.length > 0 ? 'has' : 'none'}`;
            void loadSpexReport(
              reportFocus,
              period,
              displayCurrency,
              includeCryptoInReport,
              shouldForce,
              nextModel
            );
          }}
          onToggleCollapse={() => setIsReportCollapsed((c) => !c)}
          onRegenerate={(forceRefresh) => {
            setIsReportCollapsed(false);
            void loadSpexReport(
              reportFocus,
              period,
              displayCurrency,
              includeCryptoInReport,
              forceRefresh,
              reportAiModel
            );
          }}
          onFocusHoldingChart={handleFocusHoldingChart}
          onTriggerAction={handleTriggerReportAction}
        />
      )}

      {/* Synchronized Multi-Chart Toolbar */}
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Asset Filter & Watchlist */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs">
              {(
                [
                  ['stocks', `Stocks & ETFs (${stockHoldingsCount})`],
                  ['all', `All (${activeHoldings.length})`],
                  ['other', `Crypto & Other (${otherHoldingsCount})`],
                ] as [AssetFilter, string][]
              ).map(([key, lbl]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAssetFilter(key)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                    assetFilter === key
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {(data.watchlistPositions || []).length > 0 && (
              <button
                type="button"
                onClick={() => setIncludeWatchlist((v) => !v)}
                aria-pressed={includeWatchlist}
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  includeWatchlist
                    ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                Watchlist ({data.watchlistPositions.length})
              </button>
            )}
          </div>

          {/* Synchronized Timeframe, Mode & Grid Density */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs"
              role="group"
              aria-label="Synchronized chart timeframe"
            >
              {PERIODS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                    period === p
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            <div
              className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs"
              role="group"
              aria-label="Chart y-axis mode"
            >
              {MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                    mode === m.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div
              className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs"
              role="group"
              aria-label="Chart render style"
            >
              <button
                type="button"
                onClick={() => setChartStyle('candles')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                  chartStyle === 'candles'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <CandlestickChart className="h-3.5 w-3.5" />
                Candles
              </button>
              <button
                type="button"
                onClick={() => setChartStyle('area')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                  chartStyle === 'area'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5" />
                Area
              </button>
            </div>

            <div
              className="hidden md:inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5"
              role="group"
              aria-label="Grid columns"
            >
              {(
                [
                  [1, Rows3, '1 column'],
                  [2, Columns2, '2 columns'],
                  [3, Columns3, '3 columns'],
                ] as const
              ).map(([cnt, Icon, lbl]) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    setColumns(cnt);
                    setExpandedTicker(null);
                  }}
                  aria-label={lbl}
                  title={lbl}
                  className={`inline-flex items-center justify-center h-6 w-7 rounded-md transition-colors ${
                    columns === cnt
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Row 2: Search, Sort, Overlays & Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter ticker, name, sector..."
                aria-label="Filter chart holdings"
                className="h-8 w-44 sm:w-56 pl-8 pr-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center gap-1 text-xs">
              <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                aria-label="Sort charts"
                className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 text-xs text-slate-700 dark:text-slate-200 focus:outline-none"
              >
                <option value="value">Value (high → low)</option>
                <option value="pnl">Unrealized P&amp;L</option>
                <option value="return_pct">Return %</option>
                <option value="change_24h">24h change %</option>
                <option value="weight">Portfolio weight</option>
                <option value="rsi_asc">RSI (oversold first)</option>
                <option value="rsi_desc">RSI (overbought first)</option>
                <option value="trades">Most traded</option>
                <option value="ticker">Ticker (A → Z)</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowOverlayBar((v) => !v)}
              aria-expanded={showOverlayBar}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                showOverlayBar
                  ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Overlays ({activeOverlaysCount})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              {visibleModels.length} chart{visibleModels.length === 1 ? '' : 's'}
              {qualityCounts.binance > 0 ? ` · ${qualityCounts.binance} Binance 1D` : ''}
              {qualityCounts.eod > 0 ? ` · ${qualityCounts.eod} EOD` : ''}
              {qualityCounts.est > 0 ? ` · ${qualityCounts.est} est.` : ''}
              {isLoadingHistory ? ' · loading 365d fills…' : ''}
            </span>
            <button
              type="button"
              disabled={isLoadingBars || candidatePositions.length === 0}
              onClick={() =>
                void fetchBarsForSymbols(
                  candidatePositions.map((p) => canonicalizeHoldingTicker(p.rawHeldTicker || p.ticker)),
                  true
                )
              }
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoadingBars ? 'animate-spin' : ''}`} />
              Refresh bars
            </button>
          </div>
        </div>

        {/* Expandable Overlays Strip */}
        {showOverlayBar && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs">
            {OVERLAY_TOGGLES.map((ov) => (
              <label
                key={ov.key}
                className="inline-flex items-center gap-1.5 cursor-pointer select-none text-slate-700 dark:text-slate-300"
              >
                <input
                  type="checkbox"
                  checked={overlays[ov.key]}
                  onChange={() => handleToggleOverlay(ov.key)}
                  className="h-3.5 w-3.5 rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500/40"
                />
                <span>{ov.label}</span>
              </label>
            ))}
            <button
              type="button"
              onClick={() => setOverlays(DEFAULT_HOLDINGS_CHART_OVERLAYS)}
              className="ml-auto text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
            >
              Reset defaults
            </button>
          </div>
        )}

        {barsError && (
          <p className="text-xs text-amber-600 dark:text-amber-400 pt-1">{barsError}</p>
        )}
      </div>

      {/* Single-Item Compare Hint */}
      {compareTickers.length === 1 && (
        <div className="flex items-center justify-between gap-2 px-1 text-xs text-slate-600 dark:text-slate-400">
          <span>
            Comparing <strong className="text-slate-900 dark:text-slate-100">{compareTickers[0]}</strong>{' '}
            — click Compare on at least one more chart to overlay normalized performance.
          </span>
          <button
            type="button"
            onClick={() => setCompareTickers([])}
            className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Multi-Holding Normalized Comparison Chart (Base 100) */}
      {comparedModels.length >= 2 && (
        <section
          aria-label="Normalized holdings comparison chart"
          className="ts-card rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-white dark:bg-slate-900 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Relative comparison ({period}, Base 100)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Normalized from the start of the {period} window across {comparedModels.length} selected
                holdings
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {(['SPY', 'QQQ'] as const).map((bm) => {
                const active = compareBenchmarks.includes(bm);
                return (
                  <button
                    key={bm}
                    type="button"
                    onClick={() =>
                      setCompareBenchmarks((prev) =>
                        prev.includes(bm) ? prev.filter((b) => b !== bm) : [...prev, bm]
                      )
                    }
                    className={`px-2 py-1 rounded-md border font-medium whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-slate-400 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    + {bm}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setCompareTickers([])}
                className="inline-flex items-center gap-1 px-2 py-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 font-medium whitespace-nowrap shrink-0"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-2 text-xs">
            {comparedModels.map((m, idx) => (
              <button
                key={m.canonicalTicker}
                type="button"
                onClick={() => handleToggleCompare(m.canonicalTicker)}
                className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400"
                title={`Remove ${m.canonicalTicker} from comparison`}
              >
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: COMPARE_COLORS[idx % COMPARE_COLORS.length] }}
                />
                <span className="font-medium">{m.canonicalTicker}</span>
                <X className="h-3 w-3 opacity-60" />
              </button>
            ))}
            {compareBenchmarks.map((bm) => (
              <span
                key={bm}
                className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400"
              >
                <span className="inline-block w-3 border-t border-dashed border-slate-400" />
                {bm}
              </span>
            ))}
          </div>

          {comparisonData.length >= 2 ? (
            <div className="h-[240px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={comparisonData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-800"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 11 }}
                    className="text-slate-500 dark:text-slate-400"
                    tickLine={false}
                    axisLine={false}
                    minTickGap={36}
                  />
                  <YAxis
                    domain={['auto', 'auto']}
                    tick={{ fontSize: 11 }}
                    className="text-slate-500 dark:text-slate-400"
                    tickLine={false}
                    axisLine={false}
                    width={42}
                  />
                  <ReferenceLine y={100} stroke="#94a3b8" strokeDasharray="3 3" strokeOpacity={0.6} />
                  <Tooltip
                    content={({ active, payload, label: lbl }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const pt = payload[0]?.payload;
                      return (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-3 py-2 text-[11px] shadow-lg tabular-nums">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                            {pt?.date || lbl}
                          </div>
                          <div className="space-y-0.5">
                            {payload.map((entry: any) => {
                              const num = Number(entry?.value);
                              const valid = Number.isFinite(num);
                              const delta = valid ? num - 100 : 0;
                              return (
                                <div
                                  key={String(entry?.dataKey)}
                                  className="flex items-center justify-between gap-4"
                                >
                                  <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                                    <span
                                      className="inline-block h-2 w-2 rounded-full"
                                      style={{ backgroundColor: entry?.color || '#64748b' }}
                                    />
                                    {String(entry?.name)}
                                  </span>
                                  <span className="font-medium text-slate-900 dark:text-slate-100">
                                    {valid
                                      ? `${num.toFixed(1)} (${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%)`
                                      : '—'}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }}
                  />
                  {comparedModels.map((m, idx) => (
                    <Line
                      key={m.canonicalTicker}
                      type="monotone"
                      dataKey={m.canonicalTicker}
                      stroke={COMPARE_COLORS[idx % COMPARE_COLORS.length]}
                      strokeWidth={2}
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  ))}
                  {compareBenchmarks.map((bm, idx) => (
                    <Line
                      key={bm}
                      type="monotone"
                      dataKey={bm}
                      stroke={idx === 0 ? '#64748b' : '#94a3b8'}
                      strokeWidth={1.3}
                      strokeDasharray="4 3"
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Loading daily history for selected symbols…
            </p>
          )}
        </section>
      )}

      {/* Multi-Chart Holdings Grid */}
      {visibleModels.length === 0 ? (
        <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
          <p>No holdings match this filter or search.</p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => {
                setAssetFilter('all');
                setSearchQuery('');
              }}
              className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Show all holdings
            </button>
            {(data.watchlistPositions || []).length > 0 && !includeWatchlist && (
              <button
                type="button"
                onClick={() => setIncludeWatchlist(true)}
                className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                Include watchlist
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className={`grid ${gridColsClass} gap-4 items-stretch`}>
          {visibleModels.map((model) => (
            <HoldingChartCard
              key={model.position.id}
              model={model}
              overlays={overlays}
              chartStyle={chartStyle}
              columns={columns}
              isExpanded={expandedTicker === model.canonicalTicker}
              isSelectedForCompare={compareTickers.includes(model.canonicalTicker)}
              isLoadingBars={isLoadingBars}
              displayCurrency={displayCurrency}
              usdToMad={usdToMad}
              isPrivacyMode={isPrivacyMode}
              onToggleExpand={(ticker) =>
                setExpandedTicker((prev) => (prev === ticker ? null : ticker))
              }
              onToggleCompare={handleToggleCompare}
              onEnableFitLevels={() =>
                setOverlays((prev) => ({ ...prev, fitPlanLevels: true }))
              }
              onInspectSymbol={onInspectSymbol}
              onOpenOrder={onOpenOrder}
              onSizePosition={(pos) =>
                onOpenHelper({ tool: 'sizer', ticker: pos.ticker, positionId: pos.id })
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};
