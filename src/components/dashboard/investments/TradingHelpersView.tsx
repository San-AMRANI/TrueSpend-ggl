import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Check, ArrowRight, Save } from 'lucide-react';
import type { InvestmentsData, StockPosition } from '../../../types';
import {
  calculateBreakeven,
  calculatePositionSize,
  computeRebalancePlan,
  rateToMad,
  simulateAverageDown,
  simulateTrimExit,
} from '../../../lib/stockPortfolioEngine';
import {
  simulateCompoundGrowth,
  simulateHistoricalDcaVsLumpSum,
} from '../../../lib/investmentIntelligence';
import {
  DisplayCurrency,
  HelperPrefill,
  HelperToolId,
  OrderModalDraft,
  formatCompactAxis,
  formatDisplay,
  formatNative,
  formatQty,
  formatSignedDisplay,
  formatSignedPct,
  formatUsd,
  signedTextClass,
  toNullableNumber,
} from './formatters';
import { StockLogo, formatAssetPrimaryLabel } from './StockLogo';

interface TradingHelpersViewProps {
  data: InvestmentsData;
  displayCurrency: DisplayCurrency;
  prefill: HelperPrefill | null;
  onConsumePrefill: () => void;
  onOpenOrderDraft: (draft: OrderModalDraft) => void;
  onSaveTargetWeights: (updates: { id: string; targetWeightPercent: number }[]) => Promise<void>;
  onExecutePayday?: (payload: {
    walletId?: string | null;
    syncWithWallet: boolean;
    allocations: { positionId: string; amountMad: number }[];
  }) => Promise<void>;
}

const TOOLS: { id: HelperToolId; label: string }[] = [
  { id: 'sizer', label: 'Position Sizer' },
  { id: 'average_down', label: 'Average Down' },
  { id: 'trim', label: 'Trim & Exit' },
  { id: 'rebalancer', label: 'Rebalancer' },
  { id: 'projections', label: 'Projections' },
];

export const TradingHelpersView: React.FC<TradingHelpersViewProps> = ({
  data,
  displayCurrency,
  prefill,
  onConsumePrefill,
  onOpenOrderDraft,
  onSaveTargetWeights,
  onExecutePayday,
}) => {
  const [tool, setTool] = useState<HelperToolId>('sizer');
  const rates = data.rates || { USD_TO_MAD: 9.95, EUR_TO_MAD: 10.82, USD_TO_EUR: 0.92 };
  const usdToMad = rates.USD_TO_MAD || 9.95;
  const liveCashMad = data.liveUninvestedCashMad ?? 0;
  const safeToSpendMad = Math.max(0, data.buyingPower?.safeToSpendMad ?? 0);
  const totalEquityMad = data.totalPortfolioValueMad || 10000;

  const heldPositions = useMemo(
    () => data.positions.filter((p) => !p.isWatchlistOnly && p.sharesNum > 0.000001),
    [data.positions]
  );
  const allTrackable = useMemo(
    () => [...heldPositions, ...(data.watchlistPositions || [])],
    [heldPositions, data.watchlistPositions]
  );

  // --- Position Sizer state ---
  const [sizerTicker, setSizerTicker] = useState('AAPL');
  const [sizerCurrency, setSizerCurrency] = useState('USD');
  const [sizerEquity, setSizerEquity] = useState(() => String(Math.round(totalEquityMad || 10000)));
  const [sizerRiskPct, setSizerRiskPct] = useState('2');
  const [sizerEntry, setSizerEntry] = useState('180');
  const [sizerStop, setSizerStop] = useState('168');
  const [sizerTarget, setSizerTarget] = useState('215');
  const [sizerFeePct, setSizerFeePct] = useState('0.1');
  const [sizerFractional, setSizerFractional] = useState(true);

  // --- Fee & FX Breakeven state ---
  const [beEntry, setBeEntry] = useState('100');
  const [beShares, setBeShares] = useState('10');
  const [beEntryFee, setBeEntryFee] = useState('0.1');
  const [beExitFee, setBeExitFee] = useState('0.1');
  const [beFxIn, setBeFxIn] = useState(usdToMad.toFixed(2));
  const [beFxOut, setBeFxOut] = useState(usdToMad.toFixed(2));

  // --- Average Down state ---
  const [avgPosId, setAvgPosId] = useState<string>('');
  const [avgBuyPrice, setAvgBuyPrice] = useState('');
  const [avgMode, setAvgMode] = useState<'amount_mad' | 'amount_native' | 'shares'>('amount_mad');
  const [avgValue, setAvgValue] = useState('1000');

  // --- Trim & Exit state ---
  const [trimPosId, setTrimPosId] = useState<string>('');
  const [trimSellPrice, setTrimSellPrice] = useState('');
  const [trimMode, setTrimMode] = useState<'percent' | 'shares'>('percent');
  const [trimValue, setTrimValue] = useState('25');

  // --- Rebalancer state ---
  const [rebMode, setRebMode] = useState<'cash_only' | 'full'>('cash_only');
  const [rebCash, setRebCash] = useState(() => String(Math.round(liveCashMad || 2000)));
  const [rebWeights, setRebWeights] = useState<Record<string, string>>({});
  const [rebWalletId, setRebWalletId] = useState<string>('');
  const [savingWeights, setSavingWeights] = useState(false);
  const [executingPayday, setExecutingPayday] = useState(false);

  // --- Projections state ---
  const [projInitial, setProjInitial] = useState(() => String(Math.round(totalEquityMad || 5000)));
  const [projMonthly, setProjMonthly] = useState('1500');
  const [projYears, setProjYears] = useState('10');
  const [projReturnPct, setProjReturnPct] = useState('9');
  const [dcaSymbol, setDcaSymbol] = useState<string>('');
  const [dcaBudgetUsd, setDcaBudgetUsd] = useState('1000');
  const [dcaInterval, setDcaInterval] = useState('10');

  const cachedDcaSymbols = useMemo(() => {
    const barsMap = data.storedDailyBarsBySymbol || {};
    return Object.keys(barsMap).filter((sym) => (barsMap[sym]?.length || 0) >= 6);
  }, [data.storedDailyBarsBySymbol]);

  useEffect(() => {
    if (!dcaSymbol && cachedDcaSymbols.length > 0) setDcaSymbol(cachedDcaSymbols[0]);
  }, [cachedDcaSymbols, dcaSymbol]);

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const p of heldPositions) {
      next[p.id] = p.targetWeightPercent || '0';
    }
    setRebWeights(next);
  }, [heldPositions]);

  useEffect(() => {
    if (!avgPosId && heldPositions.length > 0) {
      setAvgPosId(heldPositions[0].id);
      setAvgBuyPrice(String(heldPositions[0].currentPriceNum || ''));
    }
    if (!trimPosId && heldPositions.length > 0) {
      setTrimPosId(heldPositions[0].id);
      setTrimSellPrice(String(heldPositions[0].currentPriceNum || ''));
    }
  }, [heldPositions, avgPosId, trimPosId]);

  useEffect(() => {
    if (!prefill) return;
    setTool(prefill.tool);
    if (prefill.tool === 'sizer') {
      const match = allTrackable.find(
        (p) => p.id === prefill.positionId || p.ticker.toUpperCase() === prefill.ticker?.toUpperCase()
      );
      if (match) {
        applyPositionToSizer(match);
      } else if (prefill.ticker) {
        setSizerTicker(prefill.ticker.toUpperCase());
      }
    } else if (prefill.tool === 'average_down' && prefill.positionId) {
      const match = heldPositions.find((p) => p.id === prefill.positionId);
      if (match) {
        setAvgPosId(match.id);
        setAvgBuyPrice(String(match.currentPriceNum || ''));
      }
    } else if (prefill.tool === 'trim' && prefill.positionId) {
      const match = heldPositions.find((p) => p.id === prefill.positionId);
      if (match) {
        setTrimPosId(match.id);
        setTrimSellPrice(String(match.currentPriceNum || ''));
      }
    }
    onConsumePrefill();
  }, [prefill]);

  const applyPositionToSizer = (pos: StockPosition) => {
    setSizerTicker(pos.ticker);
    setSizerCurrency(pos.currency || 'USD');
    const entry = toNullableNumber(pos.targetPrice) || pos.currentPriceNum || 0;
    const stop = toNullableNumber(pos.alertBelow) || (entry > 0 ? Number((entry * 0.93).toFixed(2)) : 0);
    const target = toNullableNumber(pos.alertAbove) || (entry > 0 ? Number((entry * 1.15).toFixed(2)) : 0);
    if (entry > 0) setSizerEntry(String(entry));
    if (stop > 0) setSizerStop(String(stop));
    if (target > 0) setSizerTarget(String(target));
  };

  const sizerFx = rateToMad(sizerCurrency, rates);
  const sizerResult = useMemo(
    () =>
      calculatePositionSize({
        accountEquityMad: Number(sizerEquity),
        riskPercent: Number(sizerRiskPct),
        entryPrice: Number(sizerEntry),
        stopLossPrice: Number(sizerStop),
        targetPrice: sizerTarget ? Number(sizerTarget) : undefined,
        fxRateToMad: sizerFx,
        feeRate: Math.max(0, Number(sizerFeePct) || 0) / 100,
        availableCashMad: liveCashMad,
        safeToSpendMad,
        allowFractional: sizerFractional,
      }),
    [
      sizerEquity,
      sizerRiskPct,
      sizerEntry,
      sizerStop,
      sizerTarget,
      sizerFx,
      sizerFeePct,
      liveCashMad,
      safeToSpendMad,
      sizerFractional,
    ]
  );

  const beResult = useMemo(
    () =>
      calculateBreakeven({
        entryPrice: Number(beEntry),
        shares: Number(beShares),
        entryFeePercent: Number(beEntryFee) || 0,
        exitFeePercent: Number(beExitFee) || 0,
        fxEntryRate: Number(beFxIn) || 1,
        fxExitRate: Number(beFxOut) || 1,
      }),
    [beEntry, beShares, beEntryFee, beExitFee, beFxIn, beFxOut]
  );

  const avgPos = heldPositions.find((p) => p.id === avgPosId) || null;
  const avgResult = useMemo(() => {
    if (!avgPos) return null;
    return simulateAverageDown({
      currentShares: avgPos.sharesNum,
      currentAvgCost: avgPos.avgCostNum,
      currentPrice: avgPos.currentPriceNum,
      buyPrice: Number(avgBuyPrice),
      mode: avgMode,
      value: Number(avgValue),
      totalPortfolioValueMad: totalEquityMad,
      fxRateToMad: rateToMad(avgPos.currency, rates),
      feeRate: avgPos.market === 'BVC' ? 0.0035 : 0.001,
    });
  }, [avgPos, avgBuyPrice, avgMode, avgValue, totalEquityMad, rates]);

  const trimPos = heldPositions.find((p) => p.id === trimPosId) || null;
  const trimResult = useMemo(() => {
    if (!trimPos) return null;
    return simulateTrimExit({
      currentShares: trimPos.sharesNum,
      avgCost: trimPos.avgCostNum,
      sellPrice: Number(trimSellPrice),
      mode: trimMode,
      value: Number(trimValue),
      fxRateToMad: rateToMad(trimPos.currency, rates),
      feeRate: trimPos.market === 'BVC' ? 0.0035 : 0.001,
    });
  }, [trimPos, trimSellPrice, trimMode, trimValue, rates]);

  const rebalancePlan = useMemo(
    () =>
      computeRebalancePlan({
        positions: heldPositions.map((p) => ({
          id: p.id,
          ticker: p.ticker,
          companyName: p.companyName,
          currency: p.currency,
          currentPriceNum: p.currentPriceNum,
          marketValueMad: p.marketValueMad,
          targetWeightPct: Number(rebWeights[p.id] ?? p.targetWeightPercent) || 0,
        })),
        cashToDeployMad: Number(rebCash) || 0,
        mode: rebMode,
        rates,
      }),
    [heldPositions, rebWeights, rebCash, rebMode, rates]
  );

  const compound = useMemo(
    () =>
      simulateCompoundGrowth({
        initialAmountMad: Math.max(0, Number(projInitial) || 0),
        monthlyContributionMad: Math.max(0, Number(projMonthly) || 0),
        years: Math.max(1, Math.min(40, Number(projYears) || 10)),
        assumedAnnualReturnPercent: Number(projReturnPct) || 0,
      }),
    [projInitial, projMonthly, projYears, projReturnPct]
  );

  const dcaSim = useMemo(() => {
    if (!dcaSymbol) return null;
    const bars = data.storedDailyBarsBySymbol?.[dcaSymbol] || [];
    return simulateHistoricalDcaVsLumpSum({
      symbol: dcaSymbol,
      bars,
      totalBudgetUsd: Number(dcaBudgetUsd) || 0,
      intervalDays: Number(dcaInterval) || 10,
      feePercentPerTrade: 0.1,
    });
  }, [dcaSymbol, data.storedDailyBarsBySymbol, dcaBudgetUsd, dcaInterval]);

  const handleSaveWeights = async () => {
    const manualUpdates = heldPositions
      .filter((p) => p.source !== 'binance')
      .map((p) => ({
        id: p.id,
        targetWeightPercent: Math.max(0, Math.min(100, Number(rebWeights[p.id]) || 0)),
      }));
    if (manualUpdates.length === 0) return;
    setSavingWeights(true);
    try {
      await onSaveTargetWeights(manualUpdates);
    } finally {
      setSavingWeights(false);
    }
  };

  const handleRunPayday = async () => {
    if (!onExecutePayday) return;
    const manualIds = new Set(heldPositions.filter((p) => p.source !== 'binance').map((p) => p.id));
    const allocations = rebalancePlan.rows
      .filter((r) => r.action === 'BUY' && r.deltaMad >= 1 && manualIds.has(r.positionId))
      .map((r) => ({ positionId: r.positionId, amountMad: r.deltaMad }));
    if (allocations.length === 0) return;
    setExecutingPayday(true);
    try {
      await onExecutePayday({
        walletId: rebWalletId || data.investmentWallets?.[0]?.walletId || null,
        syncWithWallet: true,
        allocations,
      });
    } finally {
      setExecutingPayday(false);
    }
  };

  const fmt = (mad: number, dec = 2) => formatDisplay(mad, displayCurrency, usdToMad, dec);

  const inputCls =
    'mt-1 h-9 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30';
  const labelCls = 'block text-xs font-medium text-slate-600 dark:text-slate-400';

  return (
    <div className="space-y-4">
      {/* Tool Switcher */}
      <div className="overflow-x-auto pb-1">
        <div
          className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-1 gap-1"
          role="tablist"
          aria-label="Trading helper calculators"
        >
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tool === t.id}
              onClick={() => setTool(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                tool === t.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 1. Position Sizer + Fee & FX Breakeven */}
      {tool === 'sizer' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Risk-Based Position Sizer
                </h2>
                {allTrackable.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      const found = allTrackable.find((p) => p.id === e.target.value);
                      if (found) applyPositionToSizer(found);
                    }}
                    aria-label="Load position into sizer"
                    className="h-8 min-w-[205px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-2.5 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="">Load holding / watchlist...</option>
                    {allTrackable.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.ticker} ({formatNative(p.currentPriceNum, p.currency)})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="sz-ticker" className={labelCls}>
                    Ticker
                  </label>
                  <input
                    id="sz-ticker"
                    type="text"
                    value={sizerTicker}
                    onChange={(e) => setSizerTicker(e.target.value.toUpperCase())}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="sz-cur" className={labelCls}>
                    Currency
                  </label>
                  <select
                    id="sz-cur"
                    value={sizerCurrency}
                    onChange={(e) => setSizerCurrency(e.target.value)}
                    className={inputCls}
                  >
                    <option value="USD">USD</option>
                    <option value="MAD">MAD</option>
                    <option value="EUR">EUR</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="sz-risk" className={labelCls}>
                    Risk % / Trade
                  </label>
                  <input
                    id="sz-risk"
                    type="number"
                    step="0.25"
                    min="0.1"
                    max="25"
                    value={sizerRiskPct}
                    onChange={(e) => setSizerRiskPct(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="sz-eq" className={labelCls}>
                    Account Equity (MAD)
                  </label>
                  <input
                    id="sz-eq"
                    type="number"
                    value={sizerEquity}
                    onChange={(e) => setSizerEquity(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="sz-entry" className={labelCls}>
                    Entry ({sizerCurrency})
                  </label>
                  <input
                    id="sz-entry"
                    type="number"
                    step="any"
                    value={sizerEntry}
                    onChange={(e) => setSizerEntry(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="sz-stop" className={labelCls}>
                    Stop-Loss ({sizerCurrency})
                  </label>
                  <input
                    id="sz-stop"
                    type="number"
                    step="any"
                    value={sizerStop}
                    onChange={(e) => setSizerStop(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="sz-target" className={labelCls}>
                    Target ({sizerCurrency})
                  </label>
                  <input
                    id="sz-target"
                    type="number"
                    step="any"
                    value={sizerTarget}
                    onChange={(e) => setSizerTarget(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="sz-fee" className={labelCls}>
                    Fee % / Side
                  </label>
                  <input
                    id="sz-fee"
                    type="number"
                    step="0.05"
                    min="0"
                    value={sizerFeePct}
                    onChange={(e) => setSizerFeePct(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sizerFractional}
                      onChange={(e) => setSizerFractional(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Fractional shares
                  </label>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-4">
              {sizerResult.valid ? (
                <>
                  <div>
                    <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Recommended Size
                        </div>
                        <div className="text-2xl font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatQty(sizerResult.shares)} shares{' '}
                          <span className="text-sm font-normal text-slate-500">{sizerTicker}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs text-slate-500 dark:text-slate-400">Reward / Risk</div>
                        <div className="text-lg font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {sizerResult.riskRewardRatio !== null
                            ? `${sizerResult.riskRewardRatio.toFixed(2)}R`
                            : '—'}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">Order Cost</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatNative(sizerResult.totalCostNative, sizerCurrency)} ·{' '}
                          {fmt(sizerResult.totalCostMad, 0)}
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          Max Loss at Stop (<span className="tabular-nums">{sizerResult.stopDistancePercent.toFixed(1)}%</span> away)
                        </span>
                        <span className="font-medium text-rose-600 dark:text-rose-400 tabular-nums">
                          −{fmt(sizerResult.maxLossMad, 0)}
                        </span>
                      </div>
                      {sizerResult.potentialProfitMad !== null && (
                        <div className="flex justify-between py-2">
                          <span className="text-slate-500 dark:text-slate-400">
                            Net Profit at Target
                          </span>
                          <span className="font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                            +{fmt(sizerResult.potentialProfitMad, 0)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">Position Weight</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {sizerResult.positionWeightPercent.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <p
                      className={`text-xs font-medium ${
                        sizerResult.exceedsSafeToSpend
                          ? 'text-rose-600 dark:text-rose-400'
                          : sizerResult.exceedsCash
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {sizerResult.affordabilityNote}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenOrderDraft({
                          action: 'BUY',
                          ticker: sizerTicker,
                          shares: sizerResult.shares,
                          pricePerShare: Number(sizerEntry),
                          notes: `Sized at ${sizerRiskPct}% risk · SL ${sizerStop} · TP ${sizerTarget || '—'}`,
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 h-9 w-full rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs sm:text-sm font-medium text-white transition-colors"
                    >
                      Log Buy Order ({formatQty(sizerResult.shares)} {sizerTicker})
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-rose-600 dark:text-rose-400 text-center">
                  {sizerResult.error}
                </div>
              )}
            </div>
          </div>

          {/* Compact Fee & FX Breakeven Calculator */}
          <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Fee &amp; FX Break-Even Calculator
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div>
                <label htmlFor="be-entry" className={labelCls}>
                  Entry Price
                </label>
                <input id="be-entry" type="number" step="any" value={beEntry} onChange={(e) => setBeEntry(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label htmlFor="be-shares" className={labelCls}>
                  Shares
                </label>
                <input id="be-shares" type="number" step="any" value={beShares} onChange={(e) => setBeShares(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label htmlFor="be-ef" className={labelCls}>
                  Entry Fee %
                </label>
                <input id="be-ef" type="number" step="0.05" value={beEntryFee} onChange={(e) => setBeEntryFee(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label htmlFor="be-xf" className={labelCls}>
                  Exit Fee %
                </label>
                <input id="be-xf" type="number" step="0.05" value={beExitFee} onChange={(e) => setBeExitFee(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label htmlFor="be-fxin" className={labelCls}>
                  Entry FX → MAD
                </label>
                <input id="be-fxin" type="number" step="0.01" value={beFxIn} onChange={(e) => setBeFxIn(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label htmlFor="be-fxout" className={labelCls}>
                  Exit FX → MAD
                </label>
                <input id="be-fxout" type="number" step="0.01" value={beFxOut} onChange={(e) => setBeFxOut(e.target.value)} className={inputCls} />
              </div>
            </div>
            {beResult.valid && (
              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-x-6 gap-y-1.5 text-xs tabular-nums">
                <span>
                  <span className="text-slate-500 dark:text-slate-400">Break-even price: </span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {beResult.breakevenPriceNative.toFixed(4)}
                  </strong>
                </span>
                <span>
                  <span className="text-slate-500 dark:text-slate-400">Required move: </span>
                  <strong className={signedTextClass(-beResult.requiredMovePercent)}>
                    {formatSignedPct(beResult.requiredMovePercent)}
                  </strong>
                </span>
                <span>
                  <span className="text-slate-500 dark:text-slate-400">Round-trip fees: </span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {fmt(beResult.totalFeesMad, 2)}
                  </strong>
                </span>
                <span>
                  <span className="text-slate-500 dark:text-slate-400">FX shift: </span>
                  <strong className={signedTextClass(beResult.fxImpactPercent)}>
                    {formatSignedPct(beResult.fxImpactPercent)}
                  </strong>
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. Average Down Simulator */}
      {tool === 'average_down' && (
        <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Average-Down / DCA Cost-Basis Simulator
          </h2>
          {heldPositions.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add an open stock position first to simulate lowering your average cost.
            </p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-3">
                <div>
                  <label htmlFor="ad-pos" className={labelCls}>
                    Holding
                  </label>
                  <select
                    id="ad-pos"
                    value={avgPosId}
                    onChange={(e) => {
                      const p = heldPositions.find((x) => x.id === e.target.value);
                      setAvgPosId(e.target.value);
                      if (p) setAvgBuyPrice(String(p.currentPriceNum || ''));
                    }}
                    className={inputCls}
                  >
                    {heldPositions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.ticker} · {formatQty(p.sharesNum)} sh @{' '}
                        {formatNative(p.avgCostNum, p.currency)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ad-price" className={labelCls}>
                    Planned Buy Price ({avgPos?.currency || 'USD'})
                  </label>
                  <input
                    id="ad-price"
                    type="number"
                    step="any"
                    value={avgBuyPrice}
                    onChange={(e) => setAvgBuyPrice(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ad-mode" className={labelCls}>
                      Input Mode
                    </label>
                    <select
                      id="ad-mode"
                      value={avgMode}
                      onChange={(e) => setAvgMode(e.target.value as any)}
                      className={inputCls}
                    >
                      <option value="amount_mad">Amount (MAD)</option>
                      <option value="amount_native">Amount ({avgPos?.currency || 'USD'})</option>
                      <option value="shares">Shares</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ad-val" className={labelCls}>
                      Value
                    </label>
                    <input
                      id="ad-val"
                      type="number"
                      step="any"
                      value={avgValue}
                      onChange={(e) => setAvgValue(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 flex flex-col justify-between gap-3">
                {avgPos && avgResult?.valid ? (
                  <>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs tabular-nums">
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">Shares Added</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          +{formatQty(avgResult.addedShares)} ({fmt(avgResult.addedCostMad, 0)})
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          Average Cost (Before → After)
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatNative(avgPos.avgCostNum, avgPos.currency)} →{' '}
                          {formatNative(avgResult.newAvgCost, avgPos.currency)} (
                          <span className={signedTextClass(-avgResult.avgCostChangePercent)}>
                            {formatSignedPct(avgResult.avgCostChangePercent)}
                          </span>
                          )
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">New Total Shares</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {formatQty(avgResult.newTotalShares)}
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          Distance to Breakeven
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {formatSignedPct(avgResult.currentDistanceToBreakevenPct)} →{' '}
                          {formatSignedPct(avgResult.newDistanceToBreakevenPct)}
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          New Portfolio Weight
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {avgResult.newPortfolioWeightPct.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    {avgPos.source !== 'binance' && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenOrderDraft({
                            action: 'BUY',
                            positionId: avgPos.id,
                            ticker: avgPos.ticker,
                            shares: avgResult.addedShares,
                            pricePerShare: Number(avgBuyPrice),
                            walletId: avgPos.walletId,
                            notes: `Average-down add (${formatQty(avgResult.addedShares)} sh)`,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white self-start"
                      >
                        Log Buy Order
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{avgResult?.error}</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. Trim & Exit Planner */}
      {tool === 'trim' && (
        <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Profit-Taking / Trim &amp; Exit Planner
          </h2>
          {heldPositions.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add an open stock position first to plan a partial trim or exit.
            </p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-3">
                <div>
                  <label htmlFor="tr-pos" className={labelCls}>
                    Holding
                  </label>
                  <select
                    id="tr-pos"
                    value={trimPosId}
                    onChange={(e) => {
                      const p = heldPositions.find((x) => x.id === e.target.value);
                      setTrimPosId(e.target.value);
                      if (p) setTrimSellPrice(String(p.currentPriceNum || ''));
                    }}
                    className={inputCls}
                  >
                    {heldPositions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.ticker} · {formatQty(p.sharesNum)} sh @{' '}
                        {formatNative(p.avgCostNum, p.currency)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="tr-price" className={labelCls}>
                    Target Sell Price ({trimPos?.currency || 'USD'})
                  </label>
                  <input
                    id="tr-price"
                    type="number"
                    step="any"
                    value={trimSellPrice}
                    onChange={(e) => setTrimSellPrice(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="tr-mode" className={labelCls}>
                      Trim By
                    </label>
                    <select
                      id="tr-mode"
                      value={trimMode}
                      onChange={(e) => setTrimMode(e.target.value as any)}
                      className={inputCls}
                    >
                      <option value="percent">Percent (%)</option>
                      <option value="shares">Shares</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="tr-val" className={labelCls}>
                      {trimMode === 'percent' ? 'Percent (1–100)' : 'Shares'}
                    </label>
                    <input
                      id="tr-val"
                      type="number"
                      step="any"
                      value={trimValue}
                      onChange={(e) => setTrimValue(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 flex flex-col justify-between gap-3">
                {trimPos && trimResult?.valid ? (
                  <>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs tabular-nums">
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">Shares to Sell</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {formatQty(trimResult.sharesToSell)} of {formatQty(trimPos.sharesNum)}
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">Net Proceeds</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {fmt(trimResult.netProceedsMad, 0)} (after {fmt(trimResult.feeMad, 2)} fee)
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">Realized P&amp;L</span>
                        <span
                          className={`font-semibold ${signedTextClass(trimResult.realizedPnlMad)}`}
                        >
                          {formatSignedDisplay(trimResult.realizedPnlMad, displayCurrency, usdToMad, 0)}{' '}
                          ({formatSignedPct(trimResult.realizedPnlPercent)})
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">Remaining Shares</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {formatQty(trimResult.remainingShares)}
                        </span>
                      </div>
                      <div className="flex justify-between py-2">
                        <span className="text-slate-500 dark:text-slate-400">
                          Effective Remaining Basis / sh
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {trimResult.isHouseMoney
                            ? '0 (House money — original principal recovered)'
                            : formatNative(trimResult.effectiveRemainingCostPerShare, trimPos.currency)}
                        </span>
                      </div>
                    </div>
                    {trimPos.source !== 'binance' && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenOrderDraft({
                            action: 'SELL',
                            positionId: trimPos.id,
                            ticker: trimPos.ticker,
                            shares: trimResult.sharesToSell,
                            pricePerShare: Number(trimSellPrice),
                            walletId: trimPos.walletId,
                            notes: `Planned trim (${formatQty(trimResult.sharesToSell)} sh)`,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white self-start"
                      >
                        Log Sell Order
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{trimResult?.error}</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. Target-Weight Rebalancer & Payday Auto-Allocation */}
      {tool === 'rebalancer' && (
        <div className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label htmlFor="rb-mode" className={labelCls}>
                  Mode
                </label>
                <select
                  id="rb-mode"
                  value={rebMode}
                  onChange={(e) => setRebMode(e.target.value as any)}
                  className={inputCls}
                >
                  <option value="cash_only">Cash-Only (Payday Buys)</option>
                  <option value="full">Full Rebalance (Buy &amp; Trim)</option>
                </select>
              </div>
              <div>
                <label htmlFor="rb-cash" className={labelCls}>
                  Cash to Deploy (MAD)
                </label>
                <input
                  id="rb-cash"
                  type="number"
                  min="0"
                  value={rebCash}
                  onChange={(e) => setRebCash(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div className="flex items-center gap-2 pb-1 text-xs">
                <button
                  type="button"
                  onClick={() => setRebCash(String(Math.round(liveCashMad)))}
                  className="text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                >
                  Use live cash ({Math.round(liveCashMad).toLocaleString('en-US')})
                </button>
                {safeToSpendMad > 0 && (
                  <button
                    type="button"
                    onClick={() => setRebCash(String(Math.round(safeToSpendMad)))}
                    className="text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap"
                  >
                    Use safe surplus
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Target sum:{' '}
                <strong
                  className={
                    Math.abs(rebalancePlan.totalTargetWeightPct - 100) < 0.1
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }
                >
                  {rebalancePlan.totalTargetWeightPct.toFixed(1)}%
                </strong>
              </span>
              <button
                type="button"
                disabled={savingWeights}
                onClick={() => void handleSaveWeights()}
                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5" />
                {savingWeights ? 'Saving...' : 'Save Weights'}
              </button>
              {onExecutePayday && rebalancePlan.totalBuyMad > 0 && (
                <button
                  type="button"
                  disabled={executingPayday}
                  onClick={() => void handleRunPayday()}
                  className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-medium text-white disabled:opacity-50 whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5" />
                  {executingPayday ? 'Executing...' : 'Execute Payday Buys'}
                </button>
              )}
            </div>
          </div>

          {heldPositions.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Add holdings first to configure target weights and payday allocation.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-2 pl-4 pr-3">Ticker</th>
                    <th className="py-2 px-3 text-right">Current</th>
                    <th className="py-2 px-3 text-right">Target %</th>
                    <th className="py-2 px-3 text-right">Drift</th>
                    <th className="py-2 px-3">Action</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                    <th className="py-2 pl-3 pr-4 text-right">Est. Shares</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                  {heldPositions.map((p) => {
                    const row = rebalancePlan.rows.find((r) => r.positionId === p.id);
                    const label = formatAssetPrimaryLabel(p.companyName, p.ticker);
                    return (
                      <tr key={p.id}>
                        <td className="py-2.5 pl-4 pr-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <StockLogo
                              symbol={p.rawHeldTicker || p.ticker}
                              companyName={p.companyName}
                              size="xs"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[160px]">
                                {label.primary}
                              </div>
                              {label.secondary && (
                                <div className="text-[10px] text-slate-400 leading-tight">
                                  {label.secondary}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">
                          {row ? `${row.currentWeightPct.toFixed(1)}%` : `${p.actualWeightPercent.toFixed(1)}%`}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="1"
                            aria-label={`Target weight for ${p.ticker}`}
                            value={rebWeights[p.id] ?? ''}
                            onChange={(e) =>
                              setRebWeights((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            className="h-7 w-20 text-right rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right ${
                            row ? signedTextClass(-row.driftPct) : 'text-slate-400'
                          }`}
                        >
                          {row ? formatSignedPct(row.driftPct, 1) : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-medium">
                          {row ? (
                            <span
                              className={
                                row.action === 'BUY'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : row.action === 'SELL'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-slate-400'
                              }
                            >
                              {row.action}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium text-slate-900 dark:text-slate-100">
                          {row && row.deltaMad !== 0 ? fmt(Math.abs(row.deltaMad), 0) : '—'}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-right text-slate-600 dark:text-slate-300">
                          {row && row.deltaShares !== 0 ? formatQty(Math.abs(row.deltaShares)) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {(data.investmentWallets?.length || 0) > 1 && onExecutePayday && (
            <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-xs">
              <label htmlFor="rb-wallet" className="text-slate-500 dark:text-slate-400">
                Funding wallet for batch buy:
              </label>
              <select
                id="rb-wallet"
                value={rebWalletId}
                onChange={(e) => setRebWalletId(e.target.value)}
                className="h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs"
              >
                {data.investmentWallets?.map((w) => (
                  <option key={w.walletId} value={w.walletId}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* 5. Projections (Compound Growth + Historical DCA vs Lump-Sum) */}
      {tool === 'projections' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Compound Growth Projection
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="pr-init" className={labelCls}>
                  Starting (MAD)
                </label>
                <input id="pr-init" type="number" value={projInitial} onChange={(e) => setProjInitial(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label htmlFor="pr-mo" className={labelCls}>
                  Monthly (MAD)
                </label>
                <input id="pr-mo" type="number" value={projMonthly} onChange={(e) => setProjMonthly(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label htmlFor="pr-yr" className={labelCls}>
                  Years
                </label>
                <input id="pr-yr" type="number" min="1" max="40" value={projYears} onChange={(e) => setProjYears(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label htmlFor="pr-ret" className={labelCls}>
                  Annual Return %
                </label>
                <input id="pr-ret" type="number" step="0.5" value={projReturnPct} onChange={(e) => setProjReturnPct(e.target.value)} className={inputCls} />
              </div>
            </div>

            <div className="h-[220px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={compound.points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-slate-200 dark:text-slate-800" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    width={54}
                    tickFormatter={(v) => formatCompactAxis(Number(v), displayCurrency, usdToMad)}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0].payload;
                      return (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs shadow-md tabular-nums">
                          <div className="font-semibold mb-1">{pt.label}</div>
                          <div>Optimistic: {fmt(pt.optimisticValueMad, 0)}</div>
                          <div>Base: {fmt(pt.moderateValueMad, 0)}</div>
                          <div>Conservative: {fmt(pt.pessimisticValueMad, 0)}</div>
                          <div className="text-slate-500">Contributed: {fmt(pt.totalContributionsMad, 0)}</div>
                        </div>
                      );
                    }}
                  />
                  <Area type="monotone" dataKey="optimisticValueMad" stroke="#10b981" fill="#10b981" fillOpacity={0.07} strokeWidth={1.5} />
                  <Area type="monotone" dataKey="moderateValueMad" stroke="#4f46e5" fill="#4f46e5" fillOpacity={0.12} strokeWidth={2} />
                  <Area type="monotone" dataKey="totalContributionsMad" stroke="#94a3b8" fill="transparent" strokeDasharray="4 4" strokeWidth={1.5} />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs tabular-nums pt-1">
              <span>Contributed: <strong>{fmt(compound.finalContributionsMad, 0)}</strong></span>
              <span>Conservative: <strong>{fmt(compound.finalPessimisticMad, 0)}</strong></span>
              <span className="text-indigo-600 dark:text-indigo-400">
                Base: <strong>{fmt(compound.finalModerateMad, 0)}</strong>
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                Optimistic: <strong>{fmt(compound.finalOptimisticMad, 0)}</strong>
              </span>
            </div>
          </div>

          <div className="lg:col-span-5 ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Historical DCA vs Lump-Sum
            </h2>
            {cachedDcaSymbols.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Inspect a stock chart to cache its daily bars and run a historical DCA vs lump-sum
                backtest.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="dca-sym" className={labelCls}>
                      Symbol
                    </label>
                    <select id="dca-sym" value={dcaSymbol} onChange={(e) => setDcaSymbol(e.target.value)} className={inputCls}>
                      {cachedDcaSymbols.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="dca-b" className={labelCls}>
                      Budget (USD)
                    </label>
                    <input id="dca-b" type="number" value={dcaBudgetUsd} onChange={(e) => setDcaBudgetUsd(e.target.value)} className={inputCls} />
                  </div>
                  <div>
                    <label htmlFor="dca-int" className={labelCls}>
                      Every N Days
                    </label>
                    <input id="dca-int" type="number" min="1" value={dcaInterval} onChange={(e) => setDcaInterval(e.target.value)} className={inputCls} />
                  </div>
                </div>

                {dcaSim && (
                  <>
                    <div className="h-[180px] w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={dcaSim.series}>
                          <XAxis dataKey="date" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                          <YAxis tick={{ fontSize: 10 }} tickLine={false} axisLine={false} width={48} />
                          <Tooltip />
                          <Line type="monotone" dataKey="dcaValueUsd" name="DCA" stroke="#4f46e5" strokeWidth={2} dot={false} />
                          <Line type="monotone" dataKey="lumpSumValueUsd" name="Lump Sum" stroke="#10b981" strokeWidth={1.5} dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs tabular-nums">
                      <div className="flex justify-between py-1.5">
                        <span className="text-indigo-600 dark:text-indigo-400">
                          DCA ({dcaSim.periodsCount} buys)
                        </span>
                        <span className="font-medium">
                          {formatUsd(dcaSim.dcaEndingValueUsd)} ({formatSignedPct(dcaSim.dcaReturnPercent)})
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5">
                        <span className="text-emerald-600 dark:text-emerald-400">Lump Sum</span>
                        <span className="font-medium">
                          {formatUsd(dcaSim.lumpSumEndingValueUsd)} (
                          {formatSignedPct(dcaSim.lumpSumReturnPercent)})
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
