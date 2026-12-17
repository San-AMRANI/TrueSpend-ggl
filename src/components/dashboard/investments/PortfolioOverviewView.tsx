import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  ArrowUpDown,
  BarChart3,
  Briefcase,
  LayoutGrid,
  Pencil,
  Plus,
  Search,
  Wallet as WalletIcon,
} from 'lucide-react';
import type { InvestmentsData, SmartInvestmentInsight, StockPosition } from '../../../types';
import { computeBenchmarkComparison } from '../../../lib/investmentIntelligence';
import {
  computeTradePlanSignal,
  isCashOrStablePosition,
  isStockOrEtfPosition,
} from '../../../lib/stockPortfolioEngine';
import {
  DisplayCurrency,
  HelperPrefill,
  StocksSubView,
  formatCompactAxis,
  formatDisplay,
  formatNative,
  formatQty,
  formatSignedDisplay,
  formatSignedPct,
  freshnessLabel,
  maskIfPrivate,
  signedTextClass,
  toneTextClass,
} from './formatters';
import { StockLogo, formatAssetPrimaryLabel } from './StockLogo';

interface PortfolioOverviewViewProps {
  data: InvestmentsData;
  displayCurrency: DisplayCurrency;
  isPrivacyMode: boolean;
  onInspectSymbol: (symbol: string) => void;
  onAddPosition: () => void;
  onEditPosition: (pos: StockPosition) => void;
  onOpenOrder: (pos: StockPosition, action: 'BUY' | 'SELL') => void;
  onOpenFund: () => void;
  onNavigateSubView: (view: StocksSubView) => void;
  onOpenHelper: (prefill: HelperPrefill) => void;
}

type AssetFilter = 'stocks' | 'all' | 'other';
type SortKey = 'value' | 'pnl' | 'weight' | 'ticker';
type ChartMode = 'value' | 'benchmarks';
type AllocationMode = 'asset_class' | 'sector' | 'market';

const ALLOC_COLORS = ['#4f46e5', '#0284c7', '#10b981', '#f59e0b', '#8b5cf6', '#64748b'];

export const PortfolioOverviewView: React.FC<PortfolioOverviewViewProps> = ({
  data,
  displayCurrency,
  isPrivacyMode,
  onInspectSymbol,
  onAddPosition,
  onEditPosition,
  onOpenOrder,
  onOpenFund,
  onNavigateSubView,
  onOpenHelper,
}) => {
  const [chartMode, setChartMode] = useState<ChartMode>('value');
  const [allocMode, setAllocMode] = useState<AllocationMode>('asset_class');
  const [assetFilter, setAssetFilter] = useState<AssetFilter>('stocks');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('value');

  const usdToMad = data.rates?.USD_TO_MAD || 9.95;
  const moneyDec = displayCurrency === 'USD' ? 2 : 0;
  const fmt = (mad: number, dec = 2) =>
    maskIfPrivate(formatDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);
  const fmtSigned = (mad: number, dec = 2) =>
    maskIfPrivate(formatSignedDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);

  const activeHoldings = useMemo(
    () => data.positions.filter((p) => !p.isWatchlistOnly && p.sharesNum > 0.000001),
    [data.positions]
  );

  const hasWallets = (data.investmentWallets || []).length > 0;
  const isCompletelyEmpty =
    activeHoldings.length === 0 && !hasWallets && (data.totalPortfolioValueMad || 0) <= 0;

  const history = data.portfolioHistory || [];

  const benchmarkResult = useMemo(() => {
    if (chartMode !== 'benchmarks') return null;
    return computeBenchmarkComparison({
      portfolioHistory: history,
      storedDailyBarsBySymbol: data.storedDailyBarsBySymbol || {},
      riskFreeRatePercent: data.investmentSettings?.riskFreeRatePercent ?? 4.25,
    });
  }, [chartMode, history, data.storedDailyBarsBySymbol, data.investmentSettings?.riskFreeRatePercent]);

  const allocationRows = useMemo(() => {
    if (allocMode === 'asset_class') {
      const ac = data.assetClassSummary;
      if (ac && ac.totalValueMad > 0) {
        return [
          { label: 'Stocks & ETFs', valueMad: ac.equitiesMad, pct: ac.equitiesWeightPct },
          {
            label: 'Tokenized Stocks',
            valueMad: ac.tokenizedStocksMad,
            pct: ac.tokenizedStocksWeightPct,
          },
          {
            label: 'Investable Cash',
            valueMad: ac.investableCashMad,
            pct: ac.investableCashWeightPct,
          },
          {
            label: 'Crypto & Other',
            valueMad: ac.cryptoAndOtherMad,
            pct: ac.cryptoAndOtherWeightPct,
          },
        ].filter((r) => r.valueMad > 0.01);
      }
      const total = data.totalPortfolioValueMad || 0;
      const cash = data.liveUninvestedCashMad || 0;
      const eq = Math.max(0, total - cash);
      return [
        { label: 'Stocks & ETFs', valueMad: eq, pct: total > 0 ? (eq / total) * 100 : 0 },
        { label: 'Investable Cash', valueMad: cash, pct: total > 0 ? (cash / total) * 100 : 0 },
      ].filter((r) => r.valueMad > 0.01);
    }

    if (allocMode === 'sector') {
      return (data.sectorBreakdown || [])
        .filter((s) => s.valueMad > 0.01)
        .slice(0, 6)
        .map((s) => ({ label: s.sector, valueMad: s.valueMad, pct: s.weightPercent }));
    }

    return (data.marketBreakdown || [])
      .filter((m) => m.valueMad > 0.01)
      .slice(0, 6)
      .map((m) => ({ label: m.market, valueMad: m.valueMad, pct: m.weightPercent }));
  }, [allocMode, data]);

  const filteredHoldings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeHoldings.filter((pos) => {
      if (assetFilter === 'stocks' && !isStockOrEtfPosition(pos)) return false;
      if (assetFilter === 'other' && isStockOrEtfPosition(pos)) return false;
      if (q) {
        return (
          pos.ticker.toLowerCase().includes(q) ||
          pos.companyName.toLowerCase().includes(q) ||
          (pos.sector || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortKey === 'ticker') return a.ticker.localeCompare(b.ticker);
      if (sortKey === 'pnl') return (b.unrealizedPnlMad || 0) - (a.unrealizedPnlMad || 0);
      if (sortKey === 'weight') return (b.actualWeightPercent || 0) - (a.actualWeightPercent || 0);
      return (b.marketValueMad || 0) - (a.marketValueMad || 0);
    });
  }, [activeHoldings, assetFilter, searchQuery, sortKey]);

  const stockCount = activeHoldings.filter((p) => isStockOrEtfPosition(p)).length;
  const otherCount = activeHoldings.length - stockCount;
  const topInsights = (data.smartInsights || []).slice(0, 4);

  const handleInsightAction = (insight: SmartInvestmentInsight) => {
    if (insight.category === 'CAPITAL_PNL') {
      onNavigateSubView('capital');
    } else if (insight.category === 'ALLOCATION') {
      onOpenHelper({ tool: 'rebalancer' });
    } else if (insight.category === 'DIVIDEND') {
      onNavigateSubView('analytics');
    } else if (insight.category === 'STOCK_SIGNAL') {
      onNavigateSubView('watchlist');
    } else {
      onNavigateSubView('analytics');
    }
  };

  if (isCompletelyEmpty) {
    return (
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-14 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
          <Briefcase className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
          Start tracking your stock portfolio
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Transfer capital from your bank wallet into a brokerage reserve so deposits, live cash,
          and true stock returns reconcile automatically, or log your first equity position.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onOpenFund}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            <WalletIcon className="h-4 w-4" />
            Fund Brokerage Account
          </button>
          <button
            type="button"
            onClick={onAddPosition}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add First Stock
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 2-Column Chart + Allocation Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Portfolio Value vs Net Capital / Benchmarks */}
        <div className="lg:col-span-8 min-w-0 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {chartMode === 'value' ? 'Portfolio Value vs Net Capital' : 'Indexed vs Benchmarks'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {chartMode === 'value'
                  ? data.portfolioHistoryIsEstimated
                    ? 'Anchored to dated capital flows and live valuation today'
                    : 'Based on recorded daily snapshots and live valuation'
                  : 'Base 100 comparison against cached SPY, QQQ, and MASI bars'}
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setChartMode('value')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                  chartMode === 'value'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Value
              </button>
              <button
                type="button"
                onClick={() => setChartMode('benchmarks')}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                  chartMode === 'benchmarks'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Benchmarks
              </button>
            </div>
          </div>

          <div className="h-[250px] w-full min-w-0 flex-1">
            {chartMode === 'value' ? (
              history.length >= 2 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={history} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-slate-200 dark:text-slate-800" vertical={false} />
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fontSize: 11 }}
                      className="text-slate-500 dark:text-slate-400"
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      className="text-slate-500 dark:text-slate-400"
                      tickLine={false}
                      axisLine={false}
                      width={56}
                      tickFormatter={(v) =>
                        isPrivacyMode ? '••' : formatCompactAxis(Number(v), displayCurrency, usdToMad)
                      }
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const pt = payload[0].payload;
                        return (
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs shadow-md tabular-nums">
                            <div className="font-medium text-slate-900 dark:text-slate-100 mb-1">
                              {pt.dateLabel || pt.shortLabel}
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-indigo-600 dark:text-indigo-400">Live Value</span>
                              <span className="font-medium text-slate-900 dark:text-slate-100">
                                {fmt(pt.portfolioValueMad, moneyDec)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span className="text-slate-500 dark:text-slate-400">Net Capital</span>
                              <span className="text-slate-700 dark:text-slate-300">
                                {fmt(pt.initialCapitalMad, moneyDec)}
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="initialCapitalMad"
                      name="Net Capital"
                      stroke="#94a3b8"
                      strokeWidth={1.5}
                      strokeDasharray="4 4"
                      fill="transparent"
                    />
                    <Area
                      type="monotone"
                      dataKey="portfolioValueMad"
                      name="Live Value"
                      stroke="#4f46e5"
                      strokeWidth={2}
                      fill="#4f46e5"
                      fillOpacity={0.1}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 px-4">
                  <BarChart3 className="h-5 w-5 mb-2 text-slate-400" />
                  <p>
                    Today&apos;s live anchor is recorded ({fmt(data.totalPortfolioValueMad, moneyDec)}). A
                    historical curve will plot automatically as daily snapshots accumulate.
                  </p>
                </div>
              )
            ) : benchmarkResult && benchmarkResult.series.length >= 2 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={benchmarkResult.series}
                  margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-slate-200 dark:text-slate-800" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={44} domain={['auto', 'auto']} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs shadow-md tabular-nums">
                          <div className="font-medium text-slate-900 dark:text-slate-100 mb-1">
                            {pt.date}
                          </div>
                          <div>Portfolio: {Number(pt.portfolioIndex).toFixed(1)}</div>
                          {pt.spyIndex !== null && <div>SPY: {Number(pt.spyIndex).toFixed(1)}</div>}
                          {pt.qqqIndex !== null && <div>QQQ: {Number(pt.qqqIndex).toFixed(1)}</div>}
                          {pt.masiIndex !== null && <div>MASI: {Number(pt.masiIndex).toFixed(1)}</div>}
                        </div>
                      );
                    }}
                  />
                  <Line type="monotone" dataKey="portfolioIndex" stroke="#4f46e5" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="spyIndex" stroke="#10b981" strokeWidth={1.5} dot={false} connectNulls />
                  <Line type="monotone" dataKey="qqqIndex" stroke="#0284c7" strokeWidth={1.5} dot={false} connectNulls />
                  <Line type="monotone" dataKey="masiIndex" stroke="#f59e0b" strokeWidth={1.5} dot={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400 px-4">
                <p>
                  Benchmark overlay needs at least 2 days of portfolio history and cached index
                  bars.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Right: Allocation */}
        <div className="lg:col-span-4 min-w-0 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Allocation</h2>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-[11px]">
              {(
                [
                  ['asset_class', 'Class'],
                  ['sector', 'Sector'],
                  ['market', 'Market'],
                ] as [AllocationMode, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAllocMode(key)}
                  className={`px-2 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                    allocMode === key
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {allocationRows.length > 0 ? (
            <div className="flex-1 flex flex-col justify-between gap-3">
              <div className="h-[115px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={allocationRows}
                    layout="vertical"
                    margin={{ top: 0, right: 8, left: 0, bottom: 0 }}
                  >
                    <XAxis type="number" hide domain={[0, 100]} />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={116}
                      tick={{ fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const row = payload[0].payload;
                        return (
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs shadow-md">
                            {row.label}:{' '}
                            <span className="tabular-nums font-medium">{fmt(row.valueMad, moneyDec)}</span>{' '}
                            (<span className="tabular-nums">{row.pct.toFixed(1)}%</span>)
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="pct" radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false}>
                      {allocationRows.map((entry, idx) => (
                        <Cell key={entry.label} fill={ALLOC_COLORS[idx % ALLOC_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {allocationRows.map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="text-slate-600 dark:text-slate-300 truncate">{row.label}</span>
                    <span className="text-slate-900 dark:text-slate-100 font-medium whitespace-nowrap tabular-nums">
                      {fmt(row.valueMad, moneyDec)}{' '}
                      <span className="text-slate-500 dark:text-slate-400 font-normal">
                        ({row.pct.toFixed(1)}%)
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              No funded positions or cash yet.
            </div>
          )}
        </div>
      </div>

      {/* Holdings Table */}
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Holdings</h2>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs">
              {(
                [
                  ['stocks', `Stocks & ETFs (${stockCount})`],
                  ['all', `All (${activeHoldings.length})`],
                  ['other', `Cash & Crypto (${otherCount})`],
                ] as [AssetFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAssetFilter(key)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                    assetFilter === key
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter ticker or sector..."
                aria-label="Filter holdings"
                className="h-8 w-44 sm:w-52 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>

            <div className="inline-flex items-center gap-1 text-xs">
              <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                aria-label="Sort holdings"
                className="h-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 text-xs text-slate-700 dark:text-slate-200 focus:outline-none"
              >
                <option value="value">Value</option>
                <option value="pnl">Unrealized P&amp;L</option>
                <option value="weight">Weight</option>
                <option value="ticker">Ticker</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => onNavigateSubView('charts')}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Chart Grid
            </button>

            <button
              type="button"
              onClick={onAddPosition}
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Position
            </button>
          </div>
        </div>

        {filteredHoldings.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            {activeHoldings.length === 0 ? (
              <div className="space-y-2">
                <p>
                  No open stock positions yet. Your brokerage accounts hold{' '}
                  <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                    {fmt(data.liveUninvestedCashMad || 0, moneyDec)}
                  </span>{' '}
                  in investable cash.
                </p>
                <button
                  type="button"
                  onClick={onAddPosition}
                  className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Add your first stock or ETF
                </button>
              </div>
            ) : (
              <p>No holdings match this filter.</p>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pl-4 pr-3">Asset</th>
                    <th className="py-2.5 px-3 text-right">Shares</th>
                    <th className="py-2.5 px-3 text-right">Avg Cost</th>
                    <th className="py-2.5 px-3 text-right">Price</th>
                    <th className="py-2.5 px-3 text-right">Value</th>
                    <th className="py-2.5 px-3 text-right">Unrealized P&amp;L</th>
                    <th className="py-2.5 px-3 text-right">Weight</th>
                    <th className="py-2.5 px-3">Trade Plan</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filteredHoldings.map((pos) => {
                    const signal = computeTradePlanSignal(pos);
                    const fresh = freshnessLabel(pos.freshnessState);
                    const targetWt = parseFloat(pos.targetWeightPercent || '0') || 0;
                    const isManual = pos.source !== 'binance';
                    const isCash = isCashOrStablePosition(pos);
                    const label = formatAssetPrimaryLabel(pos.companyName, pos.ticker);

                    return (
                      <tr
                        key={pos.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 pl-4 pr-3">
                          <button
                            type="button"
                            onClick={() => onInspectSymbol(pos.ticker)}
                            className="flex items-center gap-2.5 text-left group min-w-0"
                          >
                            <StockLogo
                              symbol={pos.rawHeldTicker || pos.ticker}
                              companyName={pos.companyName}
                              size="md"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate max-w-[200px]">
                                {label.primary}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[210px]">
                                {label.secondary ? `${label.secondary} · ` : ''}{pos.market}
                                {pos.source === 'binance'
                                  ? ' · Binance'
                                  : pos.walletName
                                  ? ` · ${pos.walletName}`
                                  : ''}
                              </div>
                            </div>
                          </button>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {isPrivacyMode ? '••••' : formatQty(pos.sharesNum)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-600 dark:text-slate-400">
                          <div>
                            {pos.avgCostNum > 0
                              ? formatNative(pos.avgCostNum, pos.currency)
                              : '—'}
                          </div>
                          {(pos.costBasisSource === 'capital_allocated' ||
                            pos.costBasisSource === 'spot_mark') &&
                            pos.avgCostNum > 0 && (
                              <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                {pos.costBasisSource === 'capital_allocated' ? 'est.' : 'mark'}
                              </div>
                            )}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {formatNative(pos.currentPriceNum, pos.currency)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {pos.change24hPercent !== 0 && !isCash ? (
                              <span className={signedTextClass(pos.change24hPercent)}>
                                {formatSignedPct(pos.change24hPercent)}
                              </span>
                            ) : null}
                            {pos.change24hPercent !== 0 && !isCash && fresh ? ' · ' : ''}
                            {fresh}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-medium text-slate-900 dark:text-slate-100">
                          {fmt(pos.marketValueMad, displayCurrency === 'USD' ? 2 : 0)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          <div className={`font-medium ${signedTextClass(pos.unrealizedPnlMad)}`}>
                            {fmtSigned(pos.unrealizedPnlMad, displayCurrency === 'USD' ? 2 : 0)}
                          </div>
                          <div className={`text-[11px] ${signedTextClass(pos.unrealizedPnlPercent)}`}>
                            {isPrivacyMode ? '••%' : formatSignedPct(pos.unrealizedPnlPercent)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          <div>{pos.actualWeightPercent.toFixed(1)}%</div>
                          {targetWt > 0 && (
                            <div className="text-[11px] text-slate-400">tgt {targetWt}%</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className={`font-medium ${toneTextClass(signal.tone)}`}>
                            {signal.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {signal.detail}
                          </div>
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => onInspectSymbol(pos.ticker)}
                              className="text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 font-medium whitespace-nowrap"
                            >
                              Inspect
                            </button>
                            {isManual && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onOpenOrder(pos, 'BUY')}
                                  className="text-emerald-600 dark:text-emerald-400 hover:underline font-medium whitespace-nowrap"
                                >
                                  Buy
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenOrder(pos, 'SELL')}
                                  className="text-rose-600 dark:text-rose-400 hover:underline font-medium whitespace-nowrap"
                                >
                                  Sell
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onEditPosition(pos)}
                                  aria-label={`Edit ${pos.ticker}`}
                                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredHoldings.map((pos) => {
                const signal = computeTradePlanSignal(pos);
                const isManual = pos.source !== 'binance';
                const label = formatAssetPrimaryLabel(pos.companyName, pos.ticker);
                return (
                  <div key={pos.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onInspectSymbol(pos.ticker)}
                        className="flex items-center gap-2.5 text-left min-w-0"
                      >
                        <StockLogo
                          symbol={pos.rawHeldTicker || pos.ticker}
                          companyName={pos.companyName}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {label.primary}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {label.secondary ? `${label.secondary} · ` : ''}{pos.market}
                          </div>
                        </div>
                      </button>
                      <div className="text-right tabular-nums shrink-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {fmt(pos.marketValueMad, moneyDec)}
                        </div>
                        <div className={`text-xs font-medium ${signedTextClass(pos.unrealizedPnlMad)}`}>
                          {fmtSigned(pos.unrealizedPnlMad, moneyDec)} (
                          {isPrivacyMode ? '••%' : formatSignedPct(pos.unrealizedPnlPercent)})
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        {isPrivacyMode ? '••••' : formatQty(pos.sharesNum)} sh · Avg{' '}
                        {formatNative(pos.avgCostNum, pos.currency)}
                        {pos.costBasisSource === 'capital_allocated'
                          ? ' est.'
                          : pos.costBasisSource === 'spot_mark'
                          ? ' mark'
                          : ''}{' '}
                        · Now {formatNative(pos.currentPriceNum, pos.currency)}
                      </span>
                      <span className={`font-medium ${toneTextClass(signal.tone)}`}>
                        {signal.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onInspectSymbol(pos.ticker)}
                        className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                      >
                        Inspect
                      </button>
                      {isManual && (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenOrder(pos, 'BUY')}
                            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-emerald-600 dark:text-emerald-400"
                          >
                            Buy
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenOrder(pos, 'SELL')}
                            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-rose-600 dark:text-rose-400"
                          >
                            Sell
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditPosition(pos)}
                            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
                          >
                            Edit
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Key Insights Strip */}
      {topInsights.length > 0 && (
        <div
          className={`grid grid-cols-1 md:grid-cols-2 ${
            topInsights.length >= 4
              ? 'xl:grid-cols-4'
              : topInsights.length === 3
              ? 'xl:grid-cols-3'
              : 'xl:grid-cols-2'
          } gap-3`}
        >
          {topInsights.map((insight) => (
            <div
              key={insight.id}
              className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-2.5 min-w-0"
            >
              <div>
                <div className="flex flex-col gap-0.5 text-xs">
                  <span
                    className={`font-semibold tabular-nums ${toneTextClass(insight.severity)}`}
                  >
                    {insight.metricLabel}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                    {insight.title}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {insight.detail}
                </p>
              </div>
              {insight.actionLabel && (
                <button
                  type="button"
                  onClick={() => handleInsightAction(insight)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline self-start"
                >
                  {insight.actionLabel}
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
