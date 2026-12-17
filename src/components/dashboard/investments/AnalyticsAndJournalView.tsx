import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Plus, Search, Trash2 } from 'lucide-react';
import type { DividendEventRecord, InvestmentsData, StockOrder } from '../../../types';
import {
  computePerformanceAttribution,
  computePortfolioReturnMetrics,
  computePortfolioRiskAnalysis,
} from '../../../lib/investmentIntelligence';
import {
  DisplayCurrency,
  formatCompactAxis,
  formatDisplay,
  formatNative,
  formatQty,
  formatShortDate,
  formatSignedDisplay,
  formatSignedPct,
  maskIfPrivate,
  signedTextClass,
} from './formatters';
import { StockLogo, formatAssetPrimaryLabel } from './StockLogo';

interface AnalyticsAndJournalViewProps {
  data: InvestmentsData;
  displayCurrency: DisplayCurrency;
  isPrivacyMode: boolean;
  onDeleteOrder: (id: string) => Promise<void>;
  onOpenDividendModal: () => void;
  onDeleteDividendEvent: (id: string) => Promise<void>;
  onOpenHistory?: () => void;
}

export const AnalyticsAndJournalView: React.FC<AnalyticsAndJournalViewProps> = ({
  data,
  displayCurrency,
  isPrivacyMode,
  onDeleteOrder,
  onOpenDividendModal,
  onDeleteDividendEvent,
  onOpenHistory,
}) => {
  const [attrMode, setAttrMode] = useState<'holding' | 'sector'>('holding');
  const [actionFilter, setActionFilter] = useState<'ALL' | 'BUY' | 'SELL' | 'DIVIDEND'>('ALL');
  const [orderSearch, setOrderSearch] = useState('');
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);

  const usdToMad = data.rates?.USD_TO_MAD || 9.95;
  const moneyDec = displayCurrency === 'USD' ? 2 : 0;
  const fmt = (mad: number, dec = 2) =>
    maskIfPrivate(formatDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);
  const fmtSigned = (mad: number, dec = 2) =>
    maskIfPrivate(formatSignedDisplay(mad, displayCurrency, usdToMad, dec), isPrivacyMode);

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

  const recon = data.capitalReconciliation;
  const positions = useMemo(
    () => data.positions.filter((p) => !p.isWatchlistOnly && p.sharesNum > 0.000001),
    [data.positions]
  );

  const returnMetrics = useMemo(
    () =>
      computePortfolioReturnMetrics({
        history: data.portfolioHistory || [],
        positions,
        orders: data.orders || [],
        capitalFlows: data.walletCapitalFlows || [],
        currentValueMad: data.totalPortfolioValueMad || 0,
        netContributionsMad:
          recon?.netCapitalContributedMad ?? data.netCapitalContributedMad ?? 0,
        totalCostBasisMad: data.openCostBasisMad ?? data.totalCostBasisMad ?? 0,
        totalReturnWithDividendsMad:
          data.netTotalReturnMad ?? recon?.totalReturnWithDividendsMad ?? 0,
      }),
    [data, positions, recon]
  );

  const attribution = useMemo(
    () =>
      computePerformanceAttribution({
        positions,
        usdToMadRate: usdToMad,
        dividendsEarnedMad: data.totalDividendsCollectedMad || 0,
        feesDragMad: data.totalFeesPaidMad ?? data.journalStats?.totalFeesPaidMad ?? 0,
      }),
    [positions, usdToMad, data.totalDividendsCollectedMad, data.totalFeesPaidMad, data.journalStats?.totalFeesPaidMad]
  );

  const cashByCurrencyMad = useMemo(() => {
    const map: Record<string, number> = {};
    for (const w of data.investmentWallets || []) {
      const cash = Math.max(0, w.uninvestedCashMad || 0);
      if (cash <= 0.01) continue;
      if (w.isBinanceConnected) {
        map['USD / Stablecoin'] = (map['USD / Stablecoin'] || 0) + cash;
      } else {
        const cur = (w.currency || 'MAD').toUpperCase();
        const label =
          cur === 'USD' || cur === 'USDT' || cur === 'USDC' || cur === 'BUSD'
            ? 'USD / Stablecoin'
            : cur;
        map[label] = (map[label] || 0) + cash;
      }
    }
    return map;
  }, [data.investmentWallets]);

  const risk = useMemo(
    () =>
      computePortfolioRiskAnalysis({
        positions,
        portfolioHistory: data.portfolioHistory || [],
        storedDailyBarsBySymbol: data.storedDailyBarsBySymbol || {},
        riskFreeRatePercent: data.investmentSettings?.riskFreeRatePercent ?? 4.25,
        uninvestedCashMad: data.liveUninvestedCashMad || 0,
        cashByCurrencyMad,
      }),
    [
      positions,
      data.portfolioHistory,
      data.storedDailyBarsBySymbol,
      data.investmentSettings?.riskFreeRatePercent,
      data.liveUninvestedCashMad,
      cashByCurrencyMad,
    ]
  );

  const historyDays = (data.portfolioHistory || []).length;
  const hasDrawdownHistory = historyDays >= 2;
  const hasVolatilityHistory = historyDays >= 20;

  const attrRows = (attrMode === 'holding' ? attribution.byHolding : attribution.bySector).slice(0, 8);
  const journal = data.journalStats;
  const dividendEvents = data.dividendEvents || [];

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return (data.orders || []).filter((o) => {
      if (actionFilter !== 'ALL' && o.action !== actionFilter) return false;
      if (q) {
        return (
          (o.ticker || '').toLowerCase().includes(q) ||
          (o.notes || '').toLowerCase().includes(q) ||
          (o.walletName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data.orders, actionFilter, orderSearch]);

  const handleDeleteOrder = async (id: string) => {
    setDeletingOrderId(id);
    try {
      await onDeleteOrder(id);
    } finally {
      setDeletingOrderId(null);
    }
  };

  const unrealizedMad = recon?.unrealizedPnlMad ?? data.openUnrealizedPnlMad ?? 0;
  const realizedNetMad = recon?.realizedPnlMad ?? data.totalRealizedPnlMad ?? 0;
  const realizedSellFeesMad = recon?.realizedSellFeesMad ?? 0;
  const realizedGrossMad = realizedNetMad + realizedSellFeesMad;
  const dividendsMad = recon?.dividendsEarnedMad ?? data.totalDividendsCollectedMad ?? 0;
  const feesMad = recon?.totalFeesPaidMad ?? journal?.totalFeesPaidMad ?? 0;
  const reconAdjMad = recon?.reconciliationAdjustmentsMad ?? 0;
  const p2pFxGapMad = recon?.p2pFxGapMad ?? 0;
  const stableConvGapMad = recon?.stablecoinConversionGapMad ?? 0;
  const unexplainedDriftMad =
    recon?.unexplainedDriftMad ??
    (recon ? (recon.fxAndFundingSpreadMad ?? 0) - reconAdjMad - p2pFxGapMad - stableConvGapMad : 0);
  const netReturnMad =
    data.netTotalReturnMad ??
    recon?.netCapitalPnlMad ??
    recon?.totalReturnWithDividendsMad ??
    unrealizedMad + realizedGrossMad + dividendsMad - feesMad + reconAdjMad;
  const netCapitalMad = recon?.netCapitalContributedMad ?? data.netCapitalContributedMad ?? 0;
  const allTimeReturnPct =
    netCapitalMad > 0.01
      ? data.netTotalReturnPercent ??
        recon?.netCapitalPnlPercent ??
        returnMetrics.allTimeSimpleReturnPercent
      : null;
  const estExitFeesMad = recon?.estimatedExitFeesMad ?? 0;
  const afterExitReturnMad = netReturnMad - estExitFeesMad;

  return (
    <div className="space-y-5">
      {/* Return Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { label: 'All-Time Return', val: allTimeReturnPct },
          { label: 'Daily', val: returnMetrics.dailyReturnPercent },
          { label: 'Monthly', val: returnMetrics.monthlyReturnPercent },
          { label: 'YTD', val: returnMetrics.ytdReturnPercent },
          { label: 'XIRR (Ann.)', val: returnMetrics.xirrPercent },
          { label: 'TWR', val: returnMetrics.twrPercent },
        ].map((m) => (
          <div
            key={m.label}
            className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {m.label}
            </div>
            <div
              className={`mt-1 text-lg font-semibold tabular-nums ${
                m.val === null ? 'text-slate-400' : signedTextClass(m.val)
              }`}
            >
              {isPrivacyMode ? '••••%' : formatSignedPct(m.val)}
            </div>
          </div>
        ))}
      </div>

      {/* Attribution + Return Decomposition */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 min-w-0 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Performance Attribution
            </h2>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setAttrMode('holding')}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  attrMode === 'holding'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                By Holding
              </button>
              <button
                type="button"
                onClick={() => setAttrMode('sector')}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  attrMode === 'sector'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                By Sector
              </button>
            </div>
          </div>

          {attrRows.length === 0 ? (
            <div className="h-[210px] flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              No open holdings to attribute yet.
            </div>
          ) : (
            <div className="h-[220px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={attrRows} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-slate-200 dark:text-slate-800" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => formatCompactAxis(Number(v), displayCurrency, usdToMad)}
                  />
                  <YAxis type="category" dataKey="label" width={92} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const r = payload[0].payload;
                      return (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs shadow-md">
                          <div className="font-semibold">{r.label}</div>
                          <div>
                            P&amp;L: <span className="tabular-nums">{fmtSigned(r.pnlMad, 0)}</span>
                          </div>
                          <div>
                            Own return:{' '}
                            <span className="tabular-nums">{formatSignedPct(r.ownReturnPercent)}</span>
                          </div>
                          <div>
                            Weight: <span className="tabular-nums">{r.weightPercent.toFixed(1)}%</span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="pnlMad" radius={[0, 4, 4, 0]} barSize={16} isAnimationActive={false}>
                    {attrRows.map((entry) => (
                      <Cell key={entry.label} fill={entry.pnlMad >= 0 ? '#10b981' : '#f43f5e'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Return Decomposition
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Open Unrealized P&amp;L</span>
                <span className={`font-medium tabular-nums ${signedTextClass(unrealizedMad)}`}>
                  {fmtSigned(unrealizedMad, moneyDec)}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">
                  Realized P&amp;L {realizedSellFeesMad > 0.005 ? '(gross)' : '(closed)'}
                </span>
                <span className={`font-medium tabular-nums ${signedTextClass(realizedGrossMad)}`}>
                  {fmtSigned(realizedGrossMad, moneyDec)}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Dividends Collected</span>
                <span className="font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                  +{fmt(dividendsMad, moneyDec)}
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-slate-500 dark:text-slate-400">Recorded Fees &amp; Taxes</span>
                <span className="font-medium text-rose-600 dark:text-rose-400 tabular-nums">
                  −{fmt(Math.abs(feesMad), moneyDec)}
                </span>
              </div>
              {Math.abs(reconAdjMad) >= 0.01 && (
                <div className="flex justify-between py-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    Reconciliation Adjustments
                  </span>
                  <span className={`font-medium tabular-nums ${signedTextClass(reconAdjMad)}`}>
                    {fmtSigned(reconAdjMad, moneyDec)}
                  </span>
                </div>
              )}
              {Math.abs(p2pFxGapMad) >= 0.5 && (
                <div className="flex justify-between py-2">
                  <span className="text-slate-500 dark:text-slate-400">P2P / FX Funding Gap</span>
                  <span
                    className={`font-medium tabular-nums ${
                      p2pFxGapMad < 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {fmtSigned(p2pFxGapMad, moneyDec)}
                  </span>
                </div>
              )}
              {Math.abs(stableConvGapMad) >= 0.01 && (
                <div className="flex justify-between py-2">
                  <span className="text-slate-500 dark:text-slate-400">
                    USDT → USD Convert Spread
                  </span>
                  <span className={`font-medium tabular-nums ${signedTextClass(stableConvGapMad)}`}>
                    {fmtSigned(stableConvGapMad, 2)}
                  </span>
                </div>
              )}
              {Math.abs(unexplainedDriftMad) >= 0.5 && (
                <div className="flex justify-between py-2">
                  <span className="text-slate-500 dark:text-slate-400">Other FX / Drift</span>
                  <span className={`font-medium tabular-nums ${signedTextClass(unexplainedDriftMad)}`}>
                    {fmtSigned(unexplainedDriftMad, moneyDec)}
                  </span>
                </div>
              )}
              <div className="flex justify-between py-2.5 text-sm font-semibold">
                <span className="text-slate-900 dark:text-slate-100">True Net Return</span>
                <span className={`tabular-nums ${signedTextClass(netReturnMad)}`}>
                  {fmtSigned(netReturnMad, moneyDec)}
                </span>
              </div>
            </div>
            {estExitFeesMad > 0.01 && (
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                After est. exit fees ({fmt(estExitFeesMad, 2)}): {fmtSigned(afterExitReturnMad, moneyDec)}
              </p>
            )}
          </div>
          {returnMetrics.insufficientHistoryReason && (
            <p className="mt-2 text-[11px] text-slate-400 leading-relaxed">
              {returnMetrics.insufficientHistoryReason}
            </p>
          )}
        </div>
      </div>

      {/* Risk & Exposure */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Risk &amp; Concentration
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Largest Position</div>
              <div className="mt-0.5 flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {risk.concentration.largestPositionTicker && (
                  <StockLogo
                    symbol={risk.concentration.largestPositionTicker}
                    companyName={companyNameByTicker.get(
                      risk.concentration.largestPositionTicker.toUpperCase()
                    )}
                    size="xs"
                  />
                )}
                <span className="truncate">
                  {risk.concentration.largestPositionTicker
                    ? formatAssetPrimaryLabel(
                        companyNameByTicker.get(
                          risk.concentration.largestPositionTicker.toUpperCase()
                        ),
                        risk.concentration.largestPositionTicker
                      ).primary
                    : '—'}{' '}
                  {risk.concentration.largestPositionWeightPercent > 0
                    ? `(${risk.concentration.largestPositionWeightPercent.toFixed(1)}%)`
                    : ''}
                </span>
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Top 3 Weight</div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {risk.concentration.top3ConcentrationPercent.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">HHI Score</div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {Math.round(risk.concentration.hhiScore).toLocaleString('en-US')}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Max Drawdown</div>
              <div
                className={`mt-0.5 font-semibold tabular-nums ${
                  hasDrawdownHistory
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-400'
                }`}
              >
                {hasDrawdownHistory ? `${risk.maxDrawdownPercent.toFixed(2)}%` : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Ann. Volatility</div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {hasVolatilityHistory &&
                risk.volatilityMetrics.annualizedVolatilityPercent !== null
                  ? `${risk.volatilityMetrics.annualizedVolatilityPercent.toFixed(1)}%`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Sharpe / Sortino</div>
              <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {hasVolatilityHistory && risk.volatilityMetrics.sharpeRatio !== null
                  ? risk.volatilityMetrics.sharpeRatio.toFixed(2)
                  : '—'}{' '}
                /{' '}
                {hasVolatilityHistory && risk.volatilityMetrics.sortinoRatio !== null
                  ? risk.volatilityMetrics.sortinoRatio.toFixed(2)
                  : '—'}
              </div>
            </div>
          </div>
          {!hasVolatilityHistory ? (
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Volatility, Sharpe, and Sortino appear once at least 20 daily portfolio snapshots are
              recorded (currently {historyDays}).
            </p>
          ) : (
            !risk.volatilityMetrics.isSufficientSample &&
            risk.volatilityMetrics.insufficientReason && (
              <p className="text-[11px] text-slate-400">
                {risk.volatilityMetrics.insufficientReason}
              </p>
            )
          )}
          <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div>
              <div className="font-medium text-slate-700 dark:text-slate-300 mb-1">By Currency</div>
              {risk.concentration.byCurrency.length === 0 ? (
                <span className="text-slate-400">—</span>
              ) : (
                risk.concentration.byCurrency.map((c) => (
                  <div key={c.label} className="flex justify-between py-0.5 text-slate-600 dark:text-slate-400">
                    <span>{c.label}</span>
                    <span className="tabular-nums">{c.weightPercent.toFixed(1)}%</span>
                  </div>
                ))
              )}
            </div>
            <div>
              <div className="font-medium text-slate-700 dark:text-slate-300 mb-1">By Country</div>
              {risk.concentration.byCountry.length === 0 ? (
                <span className="text-slate-400">—</span>
              ) : (
                risk.concentration.byCountry.slice(0, 5).map((c) => (
                  <div key={c.label} className="flex justify-between py-0.5 text-slate-600 dark:text-slate-400">
                    <span className="truncate">{c.label}</span>
                    <span className="tabular-nums">{c.weightPercent.toFixed(1)}%</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Dividends & Passive Income */}
        <div className="lg:col-span-6 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Dividends &amp; Passive Income
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Forward {fmt(data.annualPassiveIncomeMad || 0, 0)}/yr ·{' '}
                {fmt(data.monthlyPassiveIncomeMad || 0, 0)}/mo · Yield{' '}
                {(data.portfolioYieldPercent || 0).toFixed(2)}% · YoC{' '}
                {(data.yieldOnCostPercent || 0).toFixed(2)}%
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenDividendModal}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Event
            </button>
          </div>
          <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap gap-x-5 gap-y-1 text-xs tabular-nums">
            <span>
              Collected: <strong className="text-emerald-600 dark:text-emerald-400">{fmt(dividendsMad, 0)}</strong>
            </span>
            <span>
              Subscriptions covered: <strong>{(data.subscriptionCoveragePercent || 0).toFixed(1)}%</strong>
            </span>
          </div>
          {dividendEvents.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 flex-1 flex items-center justify-center">
              No scheduled or logged dividend events yet.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[210px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2 pl-4 pr-2">Pay Date</th>
                    <th className="py-2 px-2">Ticker</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2 text-right">Net</th>
                    <th className="py-2 pl-2 pr-4 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                  {dividendEvents.map((ev: DividendEventRecord) => (
                    <tr key={ev.id}>
                      <td className="py-2 pl-4 pr-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatShortDate(ev.paymentDate)}
                      </td>
                      <td className="py-2 px-2">
                        {(() => {
                          const cname = companyNameByTicker.get(ev.ticker.toUpperCase());
                          const lbl = formatAssetPrimaryLabel(cname, ev.ticker);
                          return (
                            <div className="flex items-center gap-2 min-w-0">
                              <StockLogo symbol={ev.ticker} companyName={cname} size="sm" />
                              <div className="min-w-0">
                                <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {lbl.primary}
                                </span>
                                {lbl.secondary && (
                                  <span className="ml-1 text-[10px] text-slate-400">
                                    {lbl.secondary}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-2 px-2 capitalize text-slate-600 dark:text-slate-300">
                        {ev.status}
                      </td>
                      <td className="py-2 px-2 text-right font-medium text-emerald-600 dark:text-emerald-400">
                        {fmt(ev.netAmountMad, 2)}
                      </td>
                      <td className="py-2 pl-2 pr-4 text-right">
                        <button
                          type="button"
                          onClick={() => void onDeleteDividendEvent(ev.id)}
                          aria-label={`Delete ${ev.ticker} dividend event`}
                          className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Trade Execution Journal */}
      <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Trade Execution Journal ({filteredOrders.length})
              </h2>
              {journal && (
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  Win rate{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {journal.winRatePercent !== null ? `${journal.winRatePercent.toFixed(0)}%` : '—'}
                  </strong>{' '}
                  ({journal.winningSells}W / {journal.losingSells}L) · Profit factor{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {journal.profitFactor !== null ? journal.profitFactor.toFixed(2) : '—'}
                  </strong>{' '}
                  · Avg win {fmt(journal.avgWinMad, 0)} · Avg loss {fmt(journal.avgLossMad, 0)} ·
                  Fees {fmt(journal.totalFeesPaidMad, 2)}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenHistory && (
                <button
                  type="button"
                  onClick={onOpenHistory}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Open full trade history
                </button>
              )}
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs">
                {(['ALL', 'BUY', 'SELL', 'DIVIDEND'] as const).map((act) => (
                  <button
                    key={act}
                    type="button"
                    onClick={() => setActionFilter(act)}
                    className={`px-2 py-1 rounded-md font-medium whitespace-nowrap ${
                      actionFilter === act
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {act}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search ticker or note..."
                  aria-label="Search trade journal"
                  className="h-8 w-44 pl-8 pr-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs"
                />
              </div>
            </div>
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No orders match this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2 pl-4 pr-3">Date</th>
                  <th className="py-2 px-3">Ticker</th>
                  <th className="py-2 px-3">Action</th>
                  <th className="py-2 px-3 text-right">Shares</th>
                  <th className="py-2 px-3 text-right">Price</th>
                  <th className="py-2 px-3 text-right">Total</th>
                  <th className="py-2 px-3 text-right">Fee</th>
                  <th className="py-2 px-3 text-right">Realized P&amp;L</th>
                  <th className="py-2 px-3 hidden lg:table-cell">Notes</th>
                  <th className="py-2 pl-3 pr-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                {filteredOrders.map((ord: StockOrder) => {
                  const totalMad = parseFloat(ord.totalMadAmount || '0') || 0;
                  const pnlMad = parseFloat(ord.realizedPnlMad || '0') || 0;
                  const feeMad = ord.feeMad ?? 0;
                  const isManual = ord.accountSource !== 'binance';
                  return (
                    <tr key={ord.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="py-2.5 pl-4 pr-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatShortDate(ord.executedAt)}
                      </td>
                      <td className="py-2.5 px-3">
                        {ord.ticker ? (
                          (() => {
                            const cname = companyNameByTicker.get(ord.ticker.toUpperCase());
                            const lbl = formatAssetPrimaryLabel(cname, ord.ticker);
                            return (
                              <div className="flex items-center gap-2 min-w-0">
                                <StockLogo symbol={ord.ticker} companyName={cname} size="sm" />
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[150px]">
                                    {lbl.primary}
                                  </div>
                                  {lbl.secondary && (
                                    <div className="text-[10px] text-slate-400 leading-tight">
                                      {lbl.secondary}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })()
                        ) : (
                          '—'
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-semibold ${
                          ord.action === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : ord.action === 'SELL'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-indigo-600 dark:text-indigo-400'
                        }`}
                      >
                        {ord.action}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                        {isPrivacyMode ? '••••' : formatQty(parseFloat(ord.shares || '0'))}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                        {formatNative(parseFloat(ord.pricePerShare || '0'), ord.currency || 'USD')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-medium text-slate-900 dark:text-slate-100">
                        {fmt(totalMad, moneyDec)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400">
                        {feeMad > 0 ? fmt(feeMad, 2) : '—'}
                      </td>
                      <td className={`py-2.5 px-3 text-right font-medium ${signedTextClass(pnlMad)}`}>
                        {ord.action === 'SELL' ? fmtSigned(pnlMad, moneyDec) : '—'}
                      </td>
                      <td className="py-2.5 px-3 hidden lg:table-cell text-slate-500 dark:text-slate-400 max-w-[200px] truncate">
                        {ord.notes || ord.walletName || '—'}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-right">
                        {isManual && (
                          <button
                            type="button"
                            disabled={deletingOrderId === ord.id}
                            onClick={() => void handleDeleteOrder(ord.id)}
                            aria-label={`Delete ${ord.action} order for ${ord.ticker}`}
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
        )}
      </div>
    </div>
  );
};
