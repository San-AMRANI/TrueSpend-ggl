import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  CandlestickChart,
  Pencil,
  Plus,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { dashboardService } from '../../services/api/dashboardService';
import type {
  BinanceCorporateActionRecord,
  BinancePersonalTrade,
  BinanceSymbolTradeSummary,
  DailyOhlcvBar,
  DividendEventRecord,
  InstrumentDetailPayload,
  StockOrder,
  StockPosition,
} from '../../types';
import {
  computeTechnicalIndicators,
  resolveInstrumentIdentity,
} from '../../lib/investmentIntelligence';
import { normalizeStockTicker, resolveCanonicalCompanyName } from '../../lib/stockCategories';
import {
  extractErrorMessage,
  formatNative,
  formatQty,
  formatShortDate,
  formatSignedPct,
  freshnessLabel,
  signedTextClass,
  toNullableNumber,
} from './investments/formatters';
import { StockLogo, formatAssetPrimaryLabel } from './investments/StockLogo';
import {
  computeCandlestickDomain,
  enrichPointsWithCandles,
  formatCandlePatternLabel,
} from '../../lib/candlestickEngine';
import { CandlestickBarShape } from './investments/CandlestickBarShape';

interface InstrumentDetailModalProps {
  symbol: string | null;
  onClose: () => void;
  position?: StockPosition | null;
  storedBars?: DailyOhlcvBar[];
  orders?: StockOrder[];
  dividendEvents?: DividendEventRecord[];
  binanceTrades?: BinancePersonalTrade[];
  binanceCorpActions?: BinanceCorporateActionRecord[];
  binanceConnected?: boolean;
  onFetchBinanceTrades?: (params: {
    symbol: string;
    limit?: number;
    refresh?: boolean;
  }) => Promise<{ trades: BinancePersonalTrade[]; summary: BinanceSymbolTradeSummary }>;
  usdToMadRate: number;
  onOpenOrderModal?: (pos: StockPosition, action: 'BUY' | 'SELL' | 'DIVIDEND') => void;
  onQuickAddStock?: (ticker: string) => void;
  onSizePosition?: (ticker: string, positionId?: string) => void;
  onAverageDown?: (pos: StockPosition) => void;
  onEditPosition?: (pos: StockPosition) => void;
}

type ChartPeriod = '1M' | '3M' | '6M' | 'YTD' | '1Y' | 'ALL';

const PERIOD_DAYS: Record<Exclude<ChartPeriod, 'YTD' | 'ALL'>, number> = {
  '1M': 22,
  '3M': 65,
  '6M': 130,
  '1Y': 252,
};

export const InstrumentDetailModal: React.FC<InstrumentDetailModalProps> = ({
  symbol,
  onClose,
  position,
  storedBars,
  orders = [],
  dividendEvents = [],
  binanceTrades = [],
  binanceCorpActions = [],
  binanceConnected = false,
  onFetchBinanceTrades,
  onOpenOrderModal,
  onQuickAddStock,
  onSizePosition,
  onAverageDown,
  onEditPosition,
}) => {
  const [detail, setDetail] = useState<InstrumentDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<ChartPeriod>('6M');
  const [chartStyle, setChartStyle] = useState<'candles' | 'area'>('candles');
  const [showSma20, setShowSma20] = useState(true);
  const [showSma50, setShowSma50] = useState(true);
  const [showSma200, setShowSma200] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [oscillator, setOscillator] = useState<'none' | 'rsi' | 'macd'>('none');
  const [fetchedBinanceTrades, setFetchedBinanceTrades] = useState<BinancePersonalTrade[]>([]);

  const canonicalTicker = useMemo(() => {
    if (!symbol) return '';
    return normalizeStockTicker(symbol) || symbol.trim().toUpperCase();
  }, [symbol]);

  useEffect(() => {
    if (!symbol) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [symbol, onClose]);

  const loadDetail = async (force = false) => {
    if (!symbol) return;
    if (force) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const payload = await dashboardService.getInstrumentDetail(symbol, force);
      setDetail(payload);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load instrument details.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!symbol) {
      setDetail(null);
      setError(null);
      return;
    }
    void loadDetail(false);
  }, [symbol]);

  const activeBars = useMemo<DailyOhlcvBar[]>(() => {
    if (detail?.bars && detail.bars.length > 0) return detail.bars;
    return storedBars || [];
  }, [detail, storedBars]);

  const indicators = useMemo(() => {
    if (detail?.indicators && detail.indicators.length > 0) return detail.indicators;
    return computeTechnicalIndicators(activeBars);
  }, [detail, activeBars]);

  const series = useMemo(() => {
    const indMap = new Map(indicators.map((i) => [i.date, i] as const));
    const full = activeBars.map((bar) => {
      const ind = indMap.get(bar.date);
      return {
        ...bar,
        sma20: ind?.sma20 ?? null,
        sma50: ind?.sma50 ?? null,
        sma200: ind?.sma200 ?? null,
        bbUpper: ind?.bollingerUpper ?? null,
        bbLower: ind?.bollingerLower ?? null,
        rsi14: ind?.rsi14 ?? null,
        macd: ind?.macdLine ?? null,
        macdSignal: ind?.macdSignal ?? null,
        macdHist: ind?.macdHistogram ?? null,
      };
    });
    if (period === 'ALL') return enrichPointsWithCandles(full);
    if (period === 'YTD') {
      const yr = `${new Date().getFullYear()}-01-01`;
      const sliced = full.filter((b) => b.date >= yr);
      return enrichPointsWithCandles(sliced.length >= 2 ? sliced : full);
    }
    const count = PERIOD_DAYS[period];
    return enrichPointsWithCandles(full.slice(-count));
  }, [activeBars, indicators, period]);

  const candleDomain = useMemo<[number, number] | ['auto', 'auto']>(() => {
    if (chartStyle !== 'candles' || series.length === 0) return ['auto', 'auto'];
    return computeCandlestickDomain(series, [], 0.06);
  }, [chartStyle, series]);

  const symbolOrders = useMemo(
    () =>
      orders.filter(
        (o) => (normalizeStockTicker(o.ticker || '') || (o.ticker || '').toUpperCase()) === canonicalTicker
      ),
    [orders, canonicalTicker]
  );

  const symbolDividends = useMemo(
    () =>
      dividendEvents.filter(
        (d) => (normalizeStockTicker(d.ticker) || d.ticker.toUpperCase()) === canonicalTicker
      ),
    [dividendEvents, canonicalTicker]
  );

  const cachedSymbolBinanceTrades = useMemo(() => {
    if (!canonicalTicker) return [];
    return binanceTrades.filter((t) => {
      if (t.tradeSource === 'BENCHMARK') return false;
      const base = normalizeStockTicker(t.rawSymbol || t.baseAsset || '') || (t.baseAsset || '').toUpperCase();
      return base === canonicalTicker;
    });
  }, [binanceTrades, canonicalTicker]);

  useEffect(() => {
    if (!symbol || !canonicalTicker || !binanceConnected || !onFetchBinanceTrades) {
      setFetchedBinanceTrades([]);
      return;
    }
    let cancelled = false;
    onFetchBinanceTrades({ symbol: canonicalTicker, limit: 25 })
      .then((res) => {
        if (!cancelled) {
          setFetchedBinanceTrades(
            (res?.trades || []).filter(
              (t) => t.tradeSource !== 'BENCHMARK' && t.tradeSource !== 'MANUAL'
            )
          );
        }
      })
      .catch(() => {
        if (!cancelled) setFetchedBinanceTrades([]);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, canonicalTicker, binanceConnected, onFetchBinanceTrades]);

  const symbolBinanceTrades = useMemo(() => {
    const map = new Map<string, BinancePersonalTrade>();
    for (const t of [...cachedSymbolBinanceTrades, ...fetchedBinanceTrades]) {
      const key = `${t.tradeSource || 'SPOT'}:${t.externalId || `${t.symbol}:${t.id}:${t.time}`}`;
      if (!map.has(key)) map.set(key, t);
    }
    return Array.from(map.values()).sort((a, b) => b.time - a.time);
  }, [cachedSymbolBinanceTrades, fetchedBinanceTrades]);

  const symbolCorpActions = useMemo(() => {
    if (!canonicalTicker) return [];
    return binanceCorpActions
      .filter(
        (c) =>
          (normalizeStockTicker(c.normalizedTicker || c.assetCode) || c.normalizedTicker.toUpperCase()) ===
          canonicalTicker
      )
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [binanceCorpActions, canonicalTicker]);

  if (!symbol) return null;

  const identity = resolveInstrumentIdentity({
    rawTicker: position?.rawHeldTicker || symbol,
    companyName: detail?.displayName || position?.companyName,
    market: position?.market,
    sector: detail?.sector || position?.sector,
    source: position?.source,
  });

  const displayName =
    detail?.displayName ||
    position?.companyName ||
    resolveCanonicalCompanyName(canonicalTicker, canonicalTicker);
  const currency = (detail?.currency || position?.currency || 'USD').toUpperCase();
  const latestBar = series[series.length - 1];
  const firstBar = series[0];
  const spotPrice = position?.currentPriceNum || latestBar?.close || 0;
  const periodChangePct =
    firstBar && latestBar && firstBar.close > 0
      ? ((latestBar.close - firstBar.close) / firstBar.close) * 100
      : position?.change24hPercent ?? 0;

  const targetBuy = toNullableNumber(position?.targetPrice);
  const takeProfit = toNullableNumber(position?.alertAbove);
  const stopLoss = toNullableNumber(position?.alertBelow);
  const avgCost = position && !position.isWatchlistOnly && position.avgCostNum > 0 ? position.avgCostNum : null;
  const isManualHeld = Boolean(position && position.source !== 'binance' && !position.isWatchlistOnly && position.sharesNum > 0);
  const isManual = Boolean(position && position.source !== 'binance');

  const fundamentals = detail?.fundamentals;
  const formatMarketCap = (v: number | null | undefined) => {
    if (!v || !Number.isFinite(v)) return '—';
    if (v >= 1e12) return `$${(v / 1e12).toFixed(2)}T`;
    if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
    return `$${v.toLocaleString('en-US')}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[1px] p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`${canonicalTicker} instrument detail`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl my-auto overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          {(() => {
            const headerLabel = formatAssetPrimaryLabel(displayName, canonicalTicker);
            return (
              <div className="flex items-start gap-3 min-w-0">
                <StockLogo
                  symbol={position?.rawHeldTicker || canonicalTicker}
                  companyName={displayName}
                  size="lg"
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h2 className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {headerLabel.primary}
                    </h2>
                    {headerLabel.secondary && (
                      <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                        {headerLabel.secondary}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {detail?.exchange || identity.exchange} · {detail?.sector || identity.sector} ·{' '}
                    {currency}
                    {position?.freshnessState === 'MANUAL' || detail?.freshnessState || position?.freshnessState
                      ? ` · ${freshnessLabel(
                          position?.freshnessState === 'MANUAL'
                            ? 'MANUAL'
                            : detail?.freshnessState || position?.freshnessState
                        )}`
                      : ''}
                  </p>
                </div>
              </div>
            );
          })()}

          <div className="flex items-center gap-2 shrink-0">
            <div className="text-right tabular-nums mr-2">
              <div className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                {spotPrice > 0 ? formatNative(spotPrice, currency) : '—'}
              </div>
              <div className={`text-xs font-medium ${signedTextClass(periodChangePct)}`}>
                {formatSignedPct(periodChangePct)} ({series.length >= 2 ? period : '24h'})
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadDetail(true)}
              disabled={refreshing}
              aria-label="Refresh instrument data"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close instrument detail"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Action Strip */}
        <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center gap-2 text-xs">
          {isManual && position && onOpenOrderModal ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOrderModal(position, 'BUY');
                }}
                className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-medium whitespace-nowrap"
              >
                Buy
              </button>
              {isManualHeld && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenOrderModal(position, 'SELL');
                    }}
                    className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 font-medium whitespace-nowrap"
                  >
                    Sell
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenOrderModal(position, 'DIVIDEND');
                    }}
                    className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium whitespace-nowrap"
                  >
                    Log Dividend
                  </button>
                </>
              )}
            </>
          ) : (
            onQuickAddStock && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onQuickAddStock(canonicalTicker);
                }}
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-medium whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add to Portfolio / Watchlist
              </button>
            )
          )}
          {onSizePosition && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onSizePosition(canonicalTicker, position?.id);
              }}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium whitespace-nowrap"
            >
              <Calculator className="h-3.5 w-3.5" />
              Size Position
            </button>
          )}
          {isManualHeld && position && onAverageDown && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onAverageDown(position);
              }}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium whitespace-nowrap"
            >
              <TrendingDown className="h-3.5 w-3.5" />
              Average Down
            </button>
          )}
          {isManual && position && onEditPosition && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditPosition(position);
              }}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium whitespace-nowrap ml-auto"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit Plan
            </button>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {error && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              {error}
            </div>
          )}

          {/* Chart Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5">
                {(['1M', '3M', '6M', 'YTD', '1Y', 'ALL'] as ChartPeriod[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriod(p)}
                    className={`px-2.5 py-1 rounded-md font-medium ${
                      period === p
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'text-slate-500'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <div
                className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5"
                role="group"
                aria-label="Chart style"
              >
                <button
                  type="button"
                  onClick={() => setChartStyle('candles')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium ${
                    chartStyle === 'candles'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-500'
                  }`}
                >
                  <CandlestickChart className="h-3.5 w-3.5" />
                  Candles
                </button>
                <button
                  type="button"
                  onClick={() => setChartStyle('area')}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium ${
                    chartStyle === 'area'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-500'
                  }`}
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  Area
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['SMA 20', showSma20, setShowSma20],
                  ['SMA 50', showSma50, setShowSma50],
                  ['SMA 200', showSma200, setShowSma200],
                  ['Bollinger', showBollinger, setShowBollinger],
                ] as [string, boolean, React.Dispatch<React.SetStateAction<boolean>>][]
              ).map(([label, active, setter]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setter((v) => !v)}
                  className={`px-2 py-1 rounded-md border text-[11px] font-medium ${
                    active
                      ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/30'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500'
                  }`}
                >
                  {label}
                </button>
              ))}

              <select
                value={oscillator}
                onChange={(e) => setOscillator(e.target.value as any)}
                aria-label="Oscillator indicator"
                className="h-7 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-2 text-[11px]"
              >
                <option value="none">No Oscillator</option>
                <option value="rsi">RSI (14)</option>
                <option value="macd">MACD</option>
              </select>
            </div>
          </div>

          {/* Price Chart */}
          <div className="h-[260px] w-full min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 p-2">
            {loading && series.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Loading historical price bars...
              </div>
            ) : series.length >= 2 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-slate-200 dark:text-slate-800" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={54} domain={candleDomain} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      const patternLabel = formatCandlePatternLabel(pt.candlePattern);
                      return (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs shadow-md tabular-nums">
                          <div className="flex items-center justify-between gap-3 font-semibold mb-1">
                            <span>{pt.date}</span>
                            {typeof pt.candleChangePct === 'number' && (
                              <span className={signedTextClass(pt.candleChangePct)}>
                                {formatSignedPct(pt.candleChangePct)}
                              </span>
                            )}
                          </div>
                          {patternLabel && chartStyle === 'candles' && (
                            <div className="mb-1 inline-flex rounded bg-indigo-50 dark:bg-indigo-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                              {patternLabel}
                            </div>
                          )}
                          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
                            <span>O: {formatNative(pt.open, currency)}</span>
                            <span>C: <strong>{formatNative(pt.close, currency)}</strong></span>
                            <span>H: {formatNative(pt.high, currency)}</span>
                            <span>L: {formatNative(pt.low, currency)}</span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  {chartStyle === 'candles' ? (
                    <Bar dataKey="candleRange" isAnimationActive={false} shape={<CandlestickBarShape />} />
                  ) : (
                    <Area type="monotone" dataKey="close" stroke="#4f46e5" fill="#4f46e5" fillOpacity={0.1} strokeWidth={2} dot={false} />
                  )}
                  {showSma20 && <Line type="monotone" dataKey="sma20" stroke="#0284c7" strokeWidth={1.2} dot={false} connectNulls />}
                  {showSma50 && <Line type="monotone" dataKey="sma50" stroke="#f59e0b" strokeWidth={1.2} dot={false} connectNulls />}
                  {showSma200 && <Line type="monotone" dataKey="sma200" stroke="#8b5cf6" strokeWidth={1.2} dot={false} connectNulls />}
                  {showBollinger && <Line type="monotone" dataKey="bbUpper" stroke="#94a3b8" strokeDasharray="3 3" strokeWidth={1} dot={false} connectNulls />}
                  {showBollinger && <Line type="monotone" dataKey="bbLower" stroke="#94a3b8" strokeDasharray="3 3" strokeWidth={1} dot={false} connectNulls />}
                  {avgCost !== null && (
                    <ReferenceLine y={avgCost} stroke="#64748b" strokeDasharray="4 4" label={{ value: `Avg ${avgCost.toFixed(2)}`, fontSize: 10, fill: '#64748b', position: 'insideTopRight' }} />
                  )}
                  {targetBuy !== null && (
                    <ReferenceLine y={targetBuy} stroke="#4f46e5" strokeDasharray="3 3" label={{ value: `Buy ${targetBuy.toFixed(2)}`, fontSize: 10, fill: '#4f46e5', position: 'insideBottomRight' }} />
                  )}
                  {takeProfit !== null && (
                    <ReferenceLine y={takeProfit} stroke="#10b981" strokeDasharray="3 3" label={{ value: `TP ${takeProfit.toFixed(2)}`, fontSize: 10, fill: '#10b981', position: 'insideTopLeft' }} />
                  )}
                  {stopLoss !== null && (
                    <ReferenceLine y={stopLoss} stroke="#f43f5e" strokeDasharray="3 3" label={{ value: `SL ${stopLoss.toFixed(2)}`, fontSize: 10, fill: '#f43f5e', position: 'insideBottomLeft' }} />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 text-center px-4">
                No historical OHLCV bars cached for {canonicalTicker}. Click Refresh to fetch daily
                bars or rely on your manual valuation.
              </div>
            )}
          </div>

          {oscillator !== 'none' && series.length >= 15 && (
            <div className="h-[110px] w-full min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 p-2">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series}>
                  <XAxis dataKey="date" hide />
                  <YAxis tick={{ fontSize: 10 }} width={40} domain={oscillator === 'rsi' ? [0, 100] : ['auto', 'auto']} />
                  <Tooltip />
                  {oscillator === 'rsi' ? (
                    <>
                      <ReferenceLine y={70} stroke="#f43f5e" strokeDasharray="2 2" />
                      <ReferenceLine y={30} stroke="#10b981" strokeDasharray="2 2" />
                      <Line type="monotone" dataKey="rsi14" name="RSI 14" stroke="#4f46e5" strokeWidth={1.5} dot={false} connectNulls />
                    </>
                  ) : (
                    <>
                      <Bar dataKey="macdHist" fill="#94a3b8" />
                      <Line type="monotone" dataKey="macd" stroke="#4f46e5" strokeWidth={1.5} dot={false} connectNulls />
                      <Line type="monotone" dataKey="macdSignal" stroke="#f59e0b" strokeWidth={1.2} dot={false} connectNulls />
                    </>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Position & Trade Plan Summary */}
          {position && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs border-t border-slate-100 dark:border-slate-800 pt-4">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Shares</div>
                <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatQty(position.sharesNum)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Avg Cost</div>
                <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {avgCost ? formatNative(avgCost, currency) : '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Unrealized P&amp;L</div>
                <div className={`mt-0.5 font-semibold tabular-nums ${signedTextClass(position.unrealizedPnlNative)}`}>
                  {position.sharesNum > 0
                    ? `${position.unrealizedPnlNative > 0 ? '+' : ''}${formatNative(
                        position.unrealizedPnlNative,
                        currency
                      )} (${formatSignedPct(position.unrealizedPnlPercent)})`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Target Buy</div>
                <div className="mt-0.5 font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                  {targetBuy ? formatNative(targetBuy, currency) : '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Stop-Loss</div>
                <div className="mt-0.5 font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                  {stopLoss ? formatNative(stopLoss, currency) : '—'}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Take-Profit</div>
                <div className="mt-0.5 font-semibold text-emerald-600 dark:text-emerald-400">
                  {takeProfit ? formatNative(takeProfit, currency) : '—'}
                </div>
              </div>
            </div>
          )}

          {/* Fundamentals */}
          {fundamentals && (
            <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2 text-xs">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">Fundamentals</h3>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 tabular-nums">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Market Cap</span>
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {formatMarketCap(fundamentals.marketCapUsd)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">P/E Ratio</span>
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {fundamentals.peRatio !== null ? fundamentals.peRatio.toFixed(1) : '—'}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">EPS</span>
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {fundamentals.eps !== null ? formatNative(fundamentals.eps, currency) : '—'}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Div Yield</span>
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {fundamentals.dividendYieldPercent !== null
                      ? `${fundamentals.dividendYieldPercent.toFixed(2)}%`
                      : '—'}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Payout Ratio</span>
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {fundamentals.payoutRatioPercent !== null
                      ? `${fundamentals.payoutRatioPercent.toFixed(0)}%`
                      : '—'}
                  </div>
                </div>
              </div>
              {fundamentals.description && (
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                  {fundamentals.description}
                </p>
              )}
            </div>
          )}

          {/* Symbol Orders, Binance Executions & Dividends */}
          {(symbolOrders.length > 0 ||
            symbolBinanceTrades.length > 0 ||
            symbolCorpActions.length > 0 ||
            symbolDividends.length > 0) && (
            <div className="border-t border-slate-100 dark:border-slate-800 pt-4 text-xs">
              <h3 className="font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Your Activity ({symbolBinanceTrades.length + symbolOrders.length}{' '}
                {symbolBinanceTrades.length + symbolOrders.length === 1 ? 'execution' : 'executions'}
                {symbolCorpActions.length > 0
                  ? ` · ${symbolCorpActions.length} ${
                      symbolCorpActions.length === 1 ? 'corp. action' : 'corp. actions'
                    }`
                  : ''}
                {symbolDividends.length > 0
                  ? ` · ${symbolDividends.length} ${
                      symbolDividends.length === 1 ? 'dividend event' : 'dividend events'
                    }`
                  : ''}
                )
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {symbolBinanceTrades.slice(0, 8).map((t) => {
                  const srcLabel =
                    t.tradeSource === 'EQUITY'
                      ? 'Binance Stocks'
                      : t.tradeSource === 'CONVERT'
                      ? 'Binance Convert'
                      : 'Binance Spot';
                  return (
                    <div
                      key={`bn-${t.externalId || `${t.symbol}-${t.id}-${t.time}`}`}
                      className="flex items-center justify-between py-1.5 gap-2"
                    >
                      <span className="text-slate-500 dark:text-slate-400">
                        {formatShortDate(t.executedAt)} ·{' '}
                        <strong
                          className={
                            t.side === 'SELL'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {t.side}
                        </strong>{' '}
                        <span className="tabular-nums">
                          {formatQty(t.qty)} sh @ {formatNative(t.price, t.quoteAsset || currency)}
                        </span>
                        <span className="ml-1.5 text-[11px] text-slate-400">· {srcLabel}</span>
                      </span>
                      <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                        {formatNative(t.quoteQty, t.quoteAsset || currency)}
                        {t.commissionUsd > 0 && t.feeSource !== 'unknown' && (
                          <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                            fee {formatNative(t.commissionUsd, 'USD', t.commissionUsd >= 0.01 ? 2 : 4)}
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
                {symbolOrders.slice(0, 8).map((o) => (
                  <div key={o.id} className="flex items-center justify-between py-1.5 gap-2">
                    <span className="text-slate-500 dark:text-slate-400">
                      {formatShortDate(o.executedAt)} ·{' '}
                      <strong className="text-slate-800 dark:text-slate-200">{o.action}</strong>{' '}
                      {o.action !== 'DIVIDEND' ? (
                        <span className="tabular-nums">
                          {formatQty(parseFloat(o.shares || '0'))} sh @{' '}
                          {formatNative(parseFloat(o.pricePerShare || '0'), o.currency || currency)}
                        </span>
                      ) : (
                        ''
                      )}
                      <span className="ml-1.5 text-[11px] text-slate-400">· Manual</span>
                    </span>
                    <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatNative(parseFloat(o.totalNativeAmount || '0'), o.currency || currency)}
                    </span>
                  </div>
                ))}
                {symbolCorpActions.slice(0, 5).map((c) => (
                  <div key={`ca-${c.id}`} className="flex items-center justify-between py-1.5 gap-2">
                    <span className="text-slate-500 dark:text-slate-400">
                      {formatShortDate(c.eventDate)} ·{' '}
                      <strong className="text-indigo-600 dark:text-indigo-400">
                        {c.eventType.replace(/_/g, ' ')}
                      </strong>
                      <span className="ml-1.5 text-[11px] text-slate-400">· Binance Stocks</span>
                    </span>
                    <span className="font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {c.amountUsd !== null
                        ? formatNative(c.amountUsd, 'USD')
                        : `${formatQty(c.amount)} sh`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
