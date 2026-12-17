import React, { useId, useMemo, useState } from 'react';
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
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitCompareArrows,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import type {
  HoldingsChartOverlayConfig,
  HoldingsChartStyle,
  StockOrderAction,
  StockPosition,
} from '../../../types';
import type {
  HoldingChartModel,
  HoldingChartPoint,
  HoldingReferenceLevel,
} from '../../../lib/holdingsChartEngine';
import {
  computeCandlestickDomain,
  enrichPointsWithCandles,
  formatCandlePatternLabel,
  type ComputedCandleFields,
} from '../../../lib/candlestickEngine';
import { CandlestickBarShape } from './CandlestickBarShape';
import {
  DisplayCurrency,
  costBasisSourceLabel,
  formatDisplay,
  formatNative,
  formatQty,
  formatShortDate,
  formatSignedDisplay,
  formatSignedPct,
  formatUsd,
  maskIfPrivate,
  signedTextClass,
} from './formatters';
import { StockLogo, formatAssetPrimaryLabel } from './StockLogo';

interface HoldingChartCardProps {
  model: HoldingChartModel;
  overlays: HoldingsChartOverlayConfig;
  chartStyle?: HoldingsChartStyle;
  columns: 1 | 2 | 3;
  isExpanded: boolean;
  isSelectedForCompare: boolean;
  isLoadingBars: boolean;
  displayCurrency: DisplayCurrency;
  usdToMad: number;
  isPrivacyMode: boolean;
  onToggleExpand: (ticker: string) => void;
  onToggleCompare: (ticker: string) => void;
  onEnableFitLevels: () => void;
  onInspectSymbol: (symbol: string) => void;
  onOpenOrder: (pos: StockPosition, action: StockOrderAction) => void;
  onSizePosition: (pos: StockPosition) => void;
}

function formatYAxisTick(
  val: number,
  effectiveMode: HoldingChartModel['effectiveMode'],
  currency: string
): string {
  if (!Number.isFinite(val)) return '';
  if (effectiveMode !== 'price') {
    const prefix = val > 0.01 ? '+' : '';
    return `${prefix}${val.toFixed(Math.abs(val) >= 20 ? 0 : 1)}%`;
  }
  const cur = (currency || 'USD').toUpperCase();
  const sym = cur === 'USD' || cur === 'USDT' || cur === 'USDC' ? '$' : cur === 'EUR' ? '€' : '';
  const abs = Math.abs(val);
  if (abs >= 10_000) return `${sym}${(val / 1000).toFixed(0)}k`;
  if (abs >= 1_000) return `${sym}${(val / 1000).toFixed(1)}k`;
  if (abs >= 100) return `${sym}${val.toFixed(0)}`;
  if (abs >= 1) return `${sym}${val.toFixed(1)}`;
  return `${sym}${val.toFixed(3)}`;
}

function formatVolumeCompact(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return '—';
  if (vol >= 1_000_000_000) return `${(vol / 1_000_000_000).toFixed(2)}B`;
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(1)}K`;
  return vol.toFixed(0);
}

function referenceStyle(lvl: HoldingReferenceLevel): {
  stroke: string;
  dash: string;
  width: number;
} {
  switch (lvl.kind) {
    case 'avg_cost':
      return { stroke: '#0284c7', dash: '4 3', width: 1.35 };
    case 'breakeven':
      return { stroke: '#d97706', dash: '2 2', width: 1.15 };
    case 'take_profit':
      return { stroke: '#10b981', dash: '5 3', width: 1.15 };
    case 'stop_loss':
      return { stroke: '#f43f5e', dash: '5 3', width: 1.15 };
    case 'target_buy':
      return { stroke: '#6366f1', dash: '4 3', width: 1.15 };
    case 'open_order':
      return {
        stroke: lvl.side === 'SELL' ? '#e11d48' : '#059669',
        dash: '6 2',
        width: 1.45,
      };
  }
}

export const HoldingChartCard: React.FC<HoldingChartCardProps> = ({
  model,
  overlays,
  chartStyle = 'area',
  columns,
  isExpanded,
  isSelectedForCompare,
  isLoadingBars,
  displayCurrency,
  usdToMad,
  isPrivacyMode,
  onToggleExpand,
  onToggleCompare,
  onEnableFitLevels,
  onInspectSymbol,
  onOpenOrder,
  onSizePosition,
}) => {
  const rawUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `hcc-grad-${rawUid}`;
  const syncId = `hcc-sync-${rawUid}`;
  const [showDetails, setShowDetails] = useState(false);

  const label = formatAssetPrimaryLabel(model.position.companyName, model.canonicalTicker);
  const isCompact = columns === 3 && !isExpanded;
  const chartHeight = isExpanded ? 360 : columns === 1 ? 300 : columns === 3 ? 205 : 235;

  const chartPoints = useMemo(() => {
    if (chartStyle !== 'candles') return model.points;
    return enrichPointsWithCandles(model.points, {
      mode: model.effectiveMode,
      avgCostRef: model.avgCost,
    });
  }, [chartStyle, model.points, model.effectiveMode, model.avgCost]);

  const effectiveYDomain = useMemo<[number, number]>(() => {
    if (chartStyle !== 'candles') return model.yDomain;
    const candlePts = chartPoints as Array<HoldingChartPoint & ComputedCandleFields>;
    const inDomRefs = model.referenceLevels
      .filter((l) => l.inDomain)
      .map((l) => l.displayY);
    const domain = computeCandlestickDomain(candlePts, inDomRefs, 0.05);
    return [
      Math.min(model.yDomain[0], domain[0]),
      Math.max(model.yDomain[1], domain[1]),
    ];
  }, [chartStyle, chartPoints, model.yDomain, model.referenceLevels]);

  const strokeColor = model.isWatchlist
    ? '#6366f1'
    : model.isPositiveTone
    ? '#10b981'
    : '#f43f5e';

  const visibleLevels = useMemo(() => {
    const inDom = model.referenceLevels.filter((l) => l.inDomain);
    const [yMin, yMax] = model.yDomain;
    const span = Math.max(0.0001, yMax - yMin);
    // Prevent overlapping labels when two levels (e.g. avg cost and breakeven) sit within 7% of chart height
    const priority: Record<HoldingReferenceLevel['kind'], number> = {
      avg_cost: 1,
      open_order: 2,
      breakeven: 3,
      target_buy: 4,
      take_profit: 5,
      stop_loss: 6,
    };
    const sorted = [...inDom].sort((a, b) => priority[a.kind] - priority[b.kind]);
    const labeledYs: number[] = [];
    const showLabels = isExpanded || columns <= 2;
    return sorted.map((lvl) => {
      const canLabel =
        showLabels && labeledYs.every((prevY) => Math.abs(lvl.displayY - prevY) / span >= 0.085);
      if (canLabel) labeledYs.push(lvl.displayY);
      return { lvl, canLabel };
    });
  }, [model.referenceLevels, model.yDomain, isExpanded, columns]);

  const hasRsiData = useMemo(
    () => overlays.rsi && model.points.some((p) => p.rsi14 !== null),
    [overlays.rsi, model.points]
  );

  const hasVolumeData = useMemo(
    () => overlays.volume && model.points.some((p) => p.volume > 0),
    [overlays.volume, model.points]
  );

  const hasRunningCostData = useMemo(
    () => overlays.runningCost && model.points.some((p) => p.valueRunningCost !== null),
    [overlays.runningCost, model.points]
  );

  const costSrcLabel = costBasisSourceLabel(model.avgCostSource) || (model.avgCostSource === 'manual' ? 'manual' : '');
  const fmtMoney = (mad: number) => maskIfPrivate(formatDisplay(mad, displayCurrency, usdToMad, 2), isPrivacyMode);
  const fmtSignedMoney = (mad: number) =>
    maskIfPrivate(formatSignedDisplay(mad, displayCurrency, usdToMad, 2), isPrivacyMode);

  const detailCount =
    model.trades.length +
    model.openLimitOrders.length +
    model.events.length +
    (model.targetBuy ? 1 : 0) +
    (model.takeProfit ? 1 : 0) +
    (model.stopLoss ? 1 : 0);

  const hasBothManualAndEditable = model.source === 'manual' && !model.position.id.startsWith('binance-');

  const metaParts: string[] = [];
  if (label.secondary) metaParts.push(label.secondary);
  metaParts.push(model.source === 'binance' ? 'Binance' : 'Manual');
  if (model.isWatchlist) metaParts.push('Watchlist');
  else if (model.holdingDays) metaParts.push(`${model.holdingDays}d held`);
  if (model.dataQuality !== 'none') metaParts.push(model.dataQualityLabel);

  const rangeTrack =
    model.range24hPct !== null && model.low24h !== null && model.high24h !== null
      ? {
          title: '24h range',
          low: model.low24h,
          high: model.high24h,
          pct: model.range24hPct,
        }
      : model.rangePeriodPct !== null && model.periodLow !== null && model.periodHigh !== null
      ? {
          title: `${model.period} range`,
          low: model.periodLow,
          high: model.periodHigh,
          pct: model.rangePeriodPct,
        }
      : null;

  return (
    <article
      id={`holding-chart-${model.canonicalTicker}`}
      className={`ts-card min-w-0 rounded-xl border bg-white dark:bg-slate-900 flex flex-col transition-colors ${
        isSelectedForCompare
          ? 'border-indigo-400 dark:border-indigo-500/80'
          : 'border-slate-200 dark:border-slate-800'
      } ${isExpanded ? 'col-span-full' : ''}`}
    >
      {/* Card Header */}
      <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2.5">
        <button
          type="button"
          onClick={() => onInspectSymbol(model.canonicalTicker)}
          className="flex items-center gap-2.5 min-w-0 text-left group"
          title={`Inspect ${model.canonicalTicker}`}
        >
          <StockLogo
            symbol={model.canonicalTicker}
            companyName={model.position.companyName}
            size={isCompact ? 'sm' : 'md'}
          />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
              {label.primary}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {metaParts.join(' · ')}
            </p>
          </div>
        </button>

        <div className="text-right shrink-0 tabular-nums">
          <div className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-tight">
            {model.currentPrice > 0 ? formatNative(model.currentPrice, model.currency) : '—'}
          </div>
          <div className="flex items-center justify-end gap-1.5 text-xs mt-0.5">
            {model.periodChangePct !== null && (
              <span className={`font-medium ${signedTextClass(model.periodChangePct)}`}>
                {formatSignedPct(model.periodChangePct)}{' '}
                <span className="font-normal text-slate-400 dark:text-slate-500">{model.period}</span>
              </span>
            )}
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <span className={signedTextClass(model.change24hPct)}>
              {formatSignedPct(model.change24hPct)}{' '}
              <span className="text-slate-400 dark:text-slate-500">24h</span>
            </span>
          </div>
        </div>
      </div>

      {/* Inline Active-Overlay Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-1.5 text-[11px] text-slate-500 dark:text-slate-400">
        {overlays.avgCost && model.avgCost && !model.isWatchlist && (
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-3 border-t-[1.5px] border-dashed border-sky-600" />
            Avg cost
          </span>
        )}
        {overlays.breakeven &&
          model.breakevenPrice &&
          !model.isWatchlist &&
          model.referenceLevels.some((l) => l.kind === 'breakeven') && (
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-3 border-t-[1.5px] border-dotted border-amber-600" />
              Breakeven
            </span>
          )}
        {hasRunningCostData && (
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-3 border-t-[1.5px] border-dashed border-sky-400" />
            Run cost
          </span>
        )}
        {overlays.sma20 && model.latestSma20 !== null && (
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2.5 border-t-[1.5px] border-amber-500" />
            SMA20
          </span>
        )}
        {overlays.sma50 && model.latestSma50 !== null && (
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2.5 border-t-[1.5px] border-violet-500" />
            SMA50
          </span>
        )}
        {overlays.trades && model.fillsInWindowCount > 0 && (
          <span className="inline-flex items-center gap-1.5">
            {model.points.some((p) => p.buyCount > 0) && (
              <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                <span aria-hidden="true">▲</span>Buy
              </span>
            )}
            {model.points.some((p) => p.sellCount > 0) && (
              <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                <span aria-hidden="true">▼</span>Sell
              </span>
            )}
          </span>
        )}
        {overlays.dividends && model.points.some((p) => p.eventCount > 0) && (
          <span className="inline-flex items-center gap-0.5 text-indigo-600 dark:text-indigo-400">
            <span aria-hidden="true">◆</span>Div/CA
          </span>
        )}
        {model.effectiveMode === 'pct_from_cost' && (
          <span className="ml-auto text-slate-400 dark:text-slate-500">% vs avg cost</span>
        )}
        {model.effectiveMode === 'pct_change' && (
          <span className="ml-auto text-slate-400 dark:text-slate-500">% vs {model.period} start</span>
        )}
      </div>

      {/* Main Chart Canvas */}
      <div className="px-2 w-full min-w-0">
        {model.points.length >= 2 ? (
          <>
            <div style={{ height: chartHeight }} className="w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartPoints}
                  syncId={hasRsiData ? syncId : undefined}
                  margin={{ top: 8, right: 10, left: 0, bottom: hasRsiData ? 0 : 2 }}
                >
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={strokeColor} stopOpacity={0.2} />
                      <stop offset="100%" stopColor={strokeColor} stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="currentColor"
                    className="text-slate-200/80 dark:text-slate-800/90"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="shortLabel"
                    tick={hasRsiData ? false : { fontSize: 10 }}
                    height={hasRsiData ? 4 : 20}
                    className="text-slate-500 dark:text-slate-400"
                    tickLine={false}
                    axisLine={false}
                    minTickGap={34}
                  />
                  <YAxis
                    yAxisId="price"
                    domain={effectiveYDomain}
                    tick={{ fontSize: 10 }}
                    className="text-slate-500 dark:text-slate-400"
                    tickLine={false}
                    axisLine={false}
                    width={46}
                    tickCount={5}
                    tickFormatter={(v) =>
                      formatYAxisTick(Number(v), model.effectiveMode, model.currency)
                    }
                  />
                  {hasVolumeData && (
                    <YAxis
                      yAxisId="vol"
                      orientation="right"
                      domain={[0, (dataMax: number) => Math.max(1, dataMax * 4.8)]}
                      hide
                    />
                  )}

                  {model.effectiveMode !== 'price' && (
                    <ReferenceLine
                      yAxisId="price"
                      y={0}
                      stroke="#94a3b8"
                      strokeOpacity={0.45}
                      strokeWidth={1}
                    />
                  )}

                  {hasVolumeData && (
                    <Bar
                      yAxisId="vol"
                      dataKey="volume"
                      fill="#94a3b8"
                      fillOpacity={0.18}
                      isAnimationActive={false}
                      barSize={isCompact ? 3 : 5}
                    />
                  )}

                  {overlays.bollinger && (
                    <>
                      <Line
                        yAxisId="price"
                        type="monotone"
                        dataKey="valueBbUpper"
                        stroke="#94a3b8"
                        strokeWidth={1}
                        strokeDasharray="2 3"
                        dot={false}
                        activeDot={false}
                        isAnimationActive={false}
                        connectNulls
                      />
                      <Line
                        yAxisId="price"
                        type="monotone"
                        dataKey="valueBbLower"
                        stroke="#94a3b8"
                        strokeWidth={1}
                        strokeDasharray="2 3"
                        dot={false}
                        activeDot={false}
                        isAnimationActive={false}
                        connectNulls
                      />
                    </>
                  )}

                  {overlays.sma50 && (
                    <Line
                      yAxisId="price"
                      type="monotone"
                      dataKey="valueSma50"
                      stroke="#8b5cf6"
                      strokeWidth={1.2}
                      dot={false}
                      activeDot={false}
                      isAnimationActive={false}
                      connectNulls
                    />
                  )}

                  {overlays.sma20 && (
                    <Line
                      yAxisId="price"
                      type="monotone"
                      dataKey="valueSma20"
                      stroke="#f59e0b"
                      strokeWidth={1.2}
                      dot={false}
                      activeDot={false}
                      isAnimationActive={false}
                      connectNulls
                    />
                  )}

                  {hasRunningCostData && (
                    <Line
                      yAxisId="price"
                      type="stepAfter"
                      dataKey="valueRunningCost"
                      stroke="#38bdf8"
                      strokeWidth={1.35}
                      strokeDasharray="4 2"
                      dot={false}
                      activeDot={false}
                      isAnimationActive={false}
                      connectNulls
                    />
                  )}

                  {chartStyle === 'candles' ? (
                    <Bar
                      yAxisId="price"
                      dataKey="candleRange"
                      isAnimationActive={false}
                      shape={<CandlestickBarShape />}
                    />
                  ) : (
                    <Area
                      yAxisId="price"
                      type="monotone"
                      dataKey="value"
                      stroke={strokeColor}
                      strokeWidth={1.85}
                      fill={`url(#${gradId})`}
                      dot={false}
                      activeDot={{ r: 3.5, strokeWidth: 1.5, fill: strokeColor }}
                      isAnimationActive={false}
                    />
                  )}

                  {visibleLevels.map(({ lvl, canLabel }) => {
                    const st = referenceStyle(lvl);
                    return (
                      <ReferenceLine
                        key={lvl.id}
                        yAxisId="price"
                        y={lvl.displayY}
                        stroke={st.stroke}
                        strokeDasharray={st.dash}
                        strokeWidth={st.width}
                        label={
                          canLabel
                            ? {
                                value: lvl.shortLabel,
                                position: 'insideTopRight',
                                fill: st.stroke,
                                fontSize: 10,
                                fontWeight: 600,
                              }
                            : undefined
                        }
                      />
                    );
                  })}

                  {/* Trade Execution Markers: BUY ▲ */}
                  {overlays.trades && (
                    <Line
                      yAxisId="price"
                      type="monotone"
                      dataKey="buyMarkerY"
                      stroke="none"
                      isAnimationActive={false}
                      activeDot={false}
                      connectNulls={false}
                      dot={(dotProps: any) => {
                        const { cx, cy, payload, index } = dotProps;
                        if (
                          !payload ||
                          payload.buyMarkerY === null ||
                          !Number.isFinite(cx) ||
                          !Number.isFinite(cy)
                        ) {
                          return <g key={`b-empty-${index}`} />;
                        }
                        const count = Number(payload.buyCount || 1);
                        return (
                          <g key={`b-${payload.date}-${index}`}>
                            <polygon
                              points={`${cx},${cy - 6} ${cx - 5.5},${cy + 4.5} ${cx + 5.5},${cy + 4.5}`}
                              fill="#059669"
                              stroke="#ffffff"
                              strokeWidth={1.2}
                            />
                            {count > 1 && (
                              <text
                                x={cx}
                                y={cy - 9}
                                textAnchor="middle"
                                fontSize={9}
                                fontWeight={700}
                                fill="#059669"
                              >
                                {count}
                              </text>
                            )}
                          </g>
                        );
                      }}
                    />
                  )}

                  {/* Trade Execution Markers: SELL ▼ */}
                  {overlays.trades && (
                    <Line
                      yAxisId="price"
                      type="monotone"
                      dataKey="sellMarkerY"
                      stroke="none"
                      isAnimationActive={false}
                      activeDot={false}
                      connectNulls={false}
                      dot={(dotProps: any) => {
                        const { cx, cy, payload, index } = dotProps;
                        if (
                          !payload ||
                          payload.sellMarkerY === null ||
                          !Number.isFinite(cx) ||
                          !Number.isFinite(cy)
                        ) {
                          return <g key={`s-empty-${index}`} />;
                        }
                        const count = Number(payload.sellCount || 1);
                        return (
                          <g key={`s-${payload.date}-${index}`}>
                            <polygon
                              points={`${cx},${cy + 6} ${cx - 5.5},${cy - 4.5} ${cx + 5.5},${cy - 4.5}`}
                              fill="#e11d48"
                              stroke="#ffffff"
                              strokeWidth={1.2}
                            />
                            {count > 1 && (
                              <text
                                x={cx}
                                y={cy - 8}
                                textAnchor="middle"
                                fontSize={9}
                                fontWeight={700}
                                fill="#e11d48"
                              >
                                {count}
                              </text>
                            )}
                          </g>
                        );
                      }}
                    />
                  )}

                  {/* Dividend / Corporate Action Markers: ◆ */}
                  {overlays.dividends && (
                    <Line
                      yAxisId="price"
                      type="monotone"
                      dataKey="eventMarkerY"
                      stroke="none"
                      isAnimationActive={false}
                      activeDot={false}
                      connectNulls={false}
                      dot={(dotProps: any) => {
                        const { cx, cy, payload, index } = dotProps;
                        if (
                          !payload ||
                          payload.eventMarkerY === null ||
                          !Number.isFinite(cx) ||
                          !Number.isFinite(cy)
                        ) {
                          return <g key={`e-empty-${index}`} />;
                        }
                        return (
                          <polygon
                            key={`e-${payload.date}-${index}`}
                            points={`${cx},${cy - 5} ${cx + 4.5},${cy} ${cx},${cy + 5} ${cx - 4.5},${cy}`}
                            fill="#6366f1"
                            stroke="#ffffff"
                            strokeWidth={1.1}
                          />
                        );
                      }}
                    />
                  )}

                  <Tooltip
                    cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3', strokeWidth: 1 }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const pt = payload[0]?.payload as (HoldingChartPoint & Partial<ComputedCandleFields>) | undefined;
                      if (!pt) return null;
                      const patternLabel = formatCandlePatternLabel(pt.candlePattern);
                      return (
                        <div className="max-w-[270px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-3 py-2 text-[11px] shadow-lg tabular-nums">
                          <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100 pb-1 border-b border-slate-100 dark:border-slate-800">
                            <span>{formatShortDate(pt.date)}</span>
                            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              {pt.isTodayLivePoint ? 'Live mark' : model.dataQualityLabel}
                            </span>
                          </div>
                          {patternLabel && chartStyle === 'candles' && (
                            <div className="mt-1 inline-flex items-center rounded bg-indigo-50 dark:bg-indigo-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                              Pattern: {patternLabel}
                            </div>
                          )}
                          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 py-1.5 text-slate-600 dark:text-slate-300">
                            <span>
                              Close:{' '}
                              <strong className="text-slate-900 dark:text-slate-100">
                                {formatNative(pt.close, model.currency)}
                              </strong>
                            </span>
                            <span>Open: {formatNative(pt.open, model.currency)}</span>
                            <span>High: {formatNative(pt.high, model.currency)}</span>
                            <span>Low: {formatNative(pt.low, model.currency)}</span>
                            {typeof pt.candleChangePct === 'number' && chartStyle === 'candles' && (
                              <span className={signedTextClass(pt.candleChangePct)}>
                                Bar: {formatSignedPct(pt.candleChangePct)}
                              </span>
                            )}
                            {pt.volume > 0 && <span>Vol: {formatVolumeCompact(pt.volume)}</span>}
                            {pt.pctVsAvgCost !== null && !model.isWatchlist && (
                              <span className={signedTextClass(pt.pctVsAvgCost)}>
                                vs avg: {formatSignedPct(pt.pctVsAvgCost)}
                              </span>
                            )}
                            {pt.sma20 !== null && (
                              <span>SMA20: {formatNative(pt.sma20, model.currency)}</span>
                            )}
                            {pt.sma50 !== null && (
                              <span>SMA50: {formatNative(pt.sma50, model.currency)}</span>
                            )}
                            {pt.rsi14 !== null && <span>RSI(14): {pt.rsi14.toFixed(1)}</span>}
                            {pt.runningAvgCost !== null && (
                              <span>Run avg: {formatNative(pt.runningAvgCost, model.currency)}</span>
                            )}
                          </div>
                          {pt.trades.length > 0 && (
                            <div className="pt-1.5 mt-0.5 border-t border-slate-100 dark:border-slate-800 space-y-1">
                              <div className="font-semibold text-slate-800 dark:text-slate-200">
                                Trades ({pt.trades.length})
                              </div>
                              {pt.trades.slice(0, 4).map((tr) => (
                                <div key={tr.id} className="leading-snug">
                                  <span
                                    className={
                                      tr.side === 'BUY'
                                        ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                        : 'font-semibold text-rose-600 dark:text-rose-400'
                                    }
                                  >
                                    {tr.side === 'BUY' ? '▲ BUY' : '▼ SELL'}
                                  </span>{' '}
                                  <span className="text-slate-900 dark:text-slate-100">
                                    {maskIfPrivate(formatQty(tr.qty), isPrivacyMode)} @{' '}
                                    {formatNative(tr.priceNative, model.currency)}
                                  </span>
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                    {tr.source}
                                    {tr.feeUsd > 0 ? ` · fee ${formatUsd(tr.feeUsd, 4)}` : ''}
                                    {tr.pnlUsd !== null && !isPrivacyMode
                                      ? ` · P&L ${tr.pnlUsd >= 0 ? '+' : ''}${formatUsd(tr.pnlUsd)}`
                                      : ''}
                                    {tr.session ? ` · ${tr.session}` : ''}
                                    {tr.snappedFromDate ? ` · filled ${tr.snappedFromDate}` : ''}
                                  </div>
                                </div>
                              ))}
                              {pt.trades.length > 4 && (
                                <div className="text-[10px] text-slate-500">
                                  +{pt.trades.length - 4} more fill{pt.trades.length - 4 === 1 ? '' : 's'}
                                </div>
                              )}
                            </div>
                          )}
                          {pt.events.length > 0 && (
                            <div className="pt-1.5 mt-0.5 border-t border-slate-100 dark:border-slate-800 space-y-0.5">
                              {pt.events.slice(0, 3).map((ev) => (
                                <div key={ev.id} className="text-indigo-600 dark:text-indigo-400">
                                  ◆ {ev.label}
                                  {ev.amountNative !== null && !isPrivacyMode
                                    ? ` · ${formatNative(ev.amountNative, ev.currency)}`
                                    : ''}{' '}
                                  <span className="text-slate-500 dark:text-slate-400">
                                    ({ev.detail})
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            {/* Optional Compact RSI (14) Sub-Strip */}
            {hasRsiData && (
              <div className="h-[58px] w-full min-w-0 border-t border-slate-100 dark:border-slate-800/80 pt-1">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={model.points}
                    syncId={syncId}
                    margin={{ top: 2, right: 10, left: 0, bottom: 0 }}
                  >
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fontSize: 9 }}
                      className="text-slate-400"
                      tickLine={false}
                      axisLine={false}
                      minTickGap={34}
                      height={15}
                    />
                    <YAxis
                      domain={[10, 90]}
                      ticks={[30, 70]}
                      tick={{ fontSize: 9 }}
                      className="text-slate-400"
                      tickLine={false}
                      axisLine={false}
                      width={46}
                    />
                    <ReferenceLine y={70} stroke="#f43f5e" strokeDasharray="2 2" strokeOpacity={0.55} />
                    <ReferenceLine y={30} stroke="#10b981" strokeDasharray="2 2" strokeOpacity={0.55} />
                    <Line
                      type="monotone"
                      dataKey="rsi14"
                      stroke="#6366f1"
                      strokeWidth={1.3}
                      dot={false}
                      isAnimationActive={false}
                      connectNulls
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </>
        ) : (
          <div
            style={{ height: chartHeight }}
            className="flex flex-col items-center justify-center text-center px-4 text-xs text-slate-500 dark:text-slate-400"
          >
            {isLoadingBars ? (
              <div className="w-full h-full flex flex-col justify-end gap-2 py-4 px-2 animate-pulse">
                <div className="h-24 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-3 w-1/3 rounded bg-slate-100 dark:bg-slate-800/70" />
              </div>
            ) : (
              <>
                <p>No daily OHLCV bars loaded for {model.canonicalTicker} yet.</p>
                {model.trades.length > 0 && (
                  <p className="mt-1 text-slate-400">
                    {model.trades.length} recorded fill{model.trades.length === 1 ? '' : 's'} — open
                    Trades &amp; Levels below to inspect executions.
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Quiet Chart Disclosure / Off-Scale Levels Line */}
      {(model.dataQuality === 'estimated' ||
        model.offScaleLevels.length > 0 ||
        model.fillsBeforeWindowCount > 0) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
          {model.dataQuality === 'estimated' && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3 shrink-0" />
              Estimated reference curve anchored to current price
            </span>
          )}
          {model.offScaleLevels.length > 0 && (
            <span className="inline-flex items-center gap-1">
              Off-scale: {model.offScaleLevels.join(', ')}
              <button
                type="button"
                onClick={onEnableFitLevels}
                className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
              >
                Fit
              </button>
            </span>
          )}
          {model.fillsBeforeWindowCount > 0 && (
            <span>
              {model.fillsBeforeWindowCount} earlier fill{model.fillsBeforeWindowCount === 1 ? '' : 's'} before{' '}
              {model.period}
            </span>
          )}
        </div>
      )}

      {/* Compact Range Bar */}
      {rangeTrack && (
        <div className="px-4 pt-2.5 pb-1">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mb-1">
            <span>{formatNative(rangeTrack.low, model.currency)}</span>
            <span className="text-slate-400 dark:text-slate-500">{rangeTrack.title}</span>
            <span>{formatNative(rangeTrack.high, model.currency)}</span>
          </div>
          <div className="relative h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800">
            <span
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-slate-900 bg-slate-700 dark:bg-slate-200"
              style={{ left: `${Math.max(2, Math.min(98, rangeTrack.pct))}%` }}
            />
          </div>
        </div>
      )}

      {/* Dense Tabular Insights Grid (No Nested Boxes) */}
      <div
        className={`grid ${
          isCompact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'
        } ${isExpanded ? 'lg:grid-cols-6' : ''} gap-x-4 gap-y-2.5 px-4 py-3 mt-1 border-t border-slate-100 dark:border-slate-800/90 text-xs tabular-nums`}
      >
        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {model.isWatchlist ? 'Target buy' : 'Avg cost'}
          </div>
          <div className="font-medium text-slate-900 dark:text-slate-100">
            {model.isWatchlist
              ? model.targetBuy
                ? formatNative(model.targetBuy, model.currency)
                : 'Not set'
              : model.avgCost
              ? formatNative(model.avgCost, model.currency)
              : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {model.isWatchlist ? (
              model.distToTargetPct !== null ? (
                <span className={model.distToTargetPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                  {formatSignedPct(model.distToTargetPct)} away
                </span>
              ) : (
                'Set in Inspect'
              )
            ) : (
              <>
                {model.distToAvgCostPct !== null && (
                  <span className={signedTextClass(model.distToAvgCostPct)}>
                    {formatSignedPct(model.distToAvgCostPct)}
                  </span>
                )}
                {costSrcLabel ? ` · ${costSrcLabel}` : ''}
              </>
            )}
          </div>
        </div>

        {!isCompact && (
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Breakeven</div>
            <div className="font-medium text-slate-900 dark:text-slate-100">
              {model.breakevenPrice && !model.isWatchlist
                ? formatNative(model.breakevenPrice, model.currency)
                : '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {model.distToBreakevenPct !== null && !model.isWatchlist ? (
                <span className={signedTextClass(model.distToBreakevenPct)}>
                  {formatSignedPct(model.distToBreakevenPct)}
                </span>
              ) : (
                'Incl. entry/exit fee'
              )}
            </div>
          </div>
        )}

        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Position</div>
          <div className="font-medium text-slate-900 dark:text-slate-100">
            {model.isWatchlist ? '0 sh' : fmtMoney(model.marketValueMad)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {model.isWatchlist
              ? model.position.sector || 'Watching'
              : `${maskIfPrivate(formatQty(model.shares), isPrivacyMode)} sh · ${model.weightPct.toFixed(1)}%`}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Unrealized P&amp;L</div>
          <div
            className={`font-medium ${
              model.isWatchlist ? 'text-slate-500 dark:text-slate-400' : signedTextClass(model.unrealizedPnlMad)
            }`}
          >
            {model.isWatchlist ? '—' : fmtSignedMoney(model.unrealizedPnlMad)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {!model.isWatchlist && model.unrealizedPnlPct !== null ? (
              <>
                <span className={signedTextClass(model.unrealizedPnlPct)}>
                  {formatSignedPct(model.unrealizedPnlPct)}
                </span>
                {model.netPnlAfterFeesMad !== null && model.feesPaidUsd > 0.005 && !isCompact
                  ? ` · net ${fmtSignedMoney(model.netPnlAfterFeesMad)}`
                  : ''}
              </>
            ) : (
              'No cost basis'
            )}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Realized &amp; fees</div>
          <div
            className={`font-medium ${
              Math.abs(model.realizedPnlMad) > 0.01
                ? signedTextClass(model.realizedPnlMad)
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {Math.abs(model.realizedPnlMad) > 0.01 ? fmtSignedMoney(model.realizedPnlMad) : '—'}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            Fees {maskIfPrivate(formatUsd(model.feesPaidUsd, 2), isPrivacyMode)}
            {model.feeDragPercent > 0 ? ` · ${model.feeDragPercent.toFixed(2)}%` : ''}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Technicals</div>
          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
            {model.latestRsi14 !== null ? (
              <>
                RSI{' '}
                <span
                  className={
                    model.rsiState === 'Overbought'
                      ? 'text-rose-600 dark:text-rose-400'
                      : model.rsiState === 'Oversold'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : ''
                  }
                >
                  {model.latestRsi14.toFixed(0)}
                </span>
              </>
            ) : (
              'RSI —'
            )}
            {model.macdState !== '—' ? (
              <span className="text-slate-400 dark:text-slate-500 font-normal"> · {model.macdState}</span>
            ) : null}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {model.trendState}
          </div>
        </div>

        <div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Trade activity</div>
          <div className="font-medium text-slate-900 dark:text-slate-100">
            {model.buyCount}B / {model.sellCount}S
            {model.openLotsCount > 0 ? (
              <span className="text-slate-400 dark:text-slate-500 font-normal">
                {' '}
                · {model.openLotsCount} open
              </span>
            ) : null}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {model.avgBuyPrice
              ? `Avg buy ${formatNative(model.avgBuyPrice, model.currency)}`
              : 'No fills loaded'}
          </div>
        </div>

        {!isCompact && (
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Risk ({model.period})</div>
            <div className="font-medium text-slate-900 dark:text-slate-100">
              {model.annualizedVolPct !== null ? `${model.annualizedVolPct.toFixed(0)}% vol` : '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {model.maxDrawdownInWindowPct !== null
                ? `Max DD ${model.maxDrawdownInWindowPct.toFixed(1)}%`
                : 'Insufficient bars'}
            </div>
          </div>
        )}

        {!isCompact && (model.dividendYieldPct > 0 || model.dividendsCollectedUsd > 0 || model.annualDividendUsd > 0) && (
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Dividends</div>
            <div className="font-medium text-slate-900 dark:text-slate-100">
              {model.dividendYieldPct > 0 ? `${model.dividendYieldPct.toFixed(2)}% yield` : 'Tracked'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {model.annualDividendUsd > 0
                ? `${maskIfPrivate(formatUsd(model.annualDividendUsd), isPrivacyMode)}/yr`
                : `${maskIfPrivate(formatUsd(model.dividendsCollectedUsd), isPrivacyMode)} paid`}
              {model.yieldOnCostPct ? ` · YoC ${model.yieldOnCostPct.toFixed(1)}%` : ''}
            </div>
          </div>
        )}

        {!isCompact && model.walletSplit.hasSplit && (
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Binance split</div>
            <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
              {isPrivacyMode ? '••••••' : model.walletSplit.label}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {model.openLimitOrders.length > 0
                ? `${model.openLimitOrders.length} open order${model.openLimitOrders.length === 1 ? '' : 's'}`
                : model.walletSplit.unsettledUsd > 0
                ? `${maskIfPrivate(formatUsd(model.walletSplit.unsettledUsd), isPrivacyMode)} unsettled`
                : 'Read-only synced'}
            </div>
          </div>
        )}
      </div>

      {/* Deterministic Concise Callout Line */}
      {model.autoCallouts.length > 0 && (
        <div className="px-4 pb-2.5 text-xs text-slate-600 dark:text-slate-300 leading-snug">
          {model.autoCallouts
            .map((line) =>
              isPrivacyMode && line.includes('unsettled Binance balance')
                ? 'Unsettled Binance balance pending settlement'
                : line
            )
            .join(' · ')}
        </div>
      )}

      {/* Expandable Trades, Open Orders & Plan Levels Drawer */}
      {showDetails && (
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs bg-slate-50/50 dark:bg-slate-950/30">
          {/* Compact Extras for 3-Col Mode */}
          {isCompact && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] tabular-nums pb-2 border-b border-slate-200/70 dark:border-slate-800">
              <div>
                <span className="text-slate-500 dark:text-slate-400">Breakeven: </span>
                <span className="text-slate-900 dark:text-slate-100 font-medium">
                  {model.breakevenPrice ? formatNative(model.breakevenPrice, model.currency) : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400">Vol / DD: </span>
                <span className="text-slate-900 dark:text-slate-100 font-medium">
                  {model.annualizedVolPct !== null ? `${model.annualizedVolPct.toFixed(0)}%` : '—'} /{' '}
                  {model.maxDrawdownInWindowPct !== null ? `${model.maxDrawdownInWindowPct.toFixed(1)}%` : '—'}
                </span>
              </div>
              {model.walletSplit.hasSplit && (
                <div className="col-span-2">
                  <span className="text-slate-500 dark:text-slate-400">Binance split: </span>
                  <span className="text-slate-900 dark:text-slate-100">
                    {isPrivacyMode ? '••••••' : model.walletSplit.label}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Plan Levels & Open Binance Orders */}
          {(model.targetBuy || model.takeProfit || model.stopLoss || model.openLimitOrders.length > 0) && (
            <div>
              <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                Plan levels &amp; open orders
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                {model.targetBuy && (
                  <span>
                    Target buy: <strong>{formatNative(model.targetBuy, model.currency)}</strong>{' '}
                    ({formatSignedPct(model.distToTargetPct)})
                  </span>
                )}
                {model.takeProfit && (
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Take-profit: <strong>{formatNative(model.takeProfit, model.currency)}</strong>{' '}
                    ({formatSignedPct(model.distToTpPct)})
                  </span>
                )}
                {model.stopLoss && (
                  <span className="text-rose-700 dark:text-rose-400">
                    Stop-loss: <strong>{formatNative(model.stopLoss, model.currency)}</strong>{' '}
                    ({formatSignedPct(model.distToSlPct)})
                  </span>
                )}
              </div>
              {model.openLimitOrders.length > 0 && (
                <div className="mt-1.5 divide-y divide-slate-200/70 dark:divide-slate-800">
                  {model.openLimitOrders.map((oo) => (
                    <div
                      key={oo.orderId}
                      className="flex items-center justify-between gap-2 py-1 text-[11px] tabular-nums"
                    >
                      <span>
                        <span
                          className={
                            oo.side === 'BUY'
                              ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                              : 'font-semibold text-rose-600 dark:text-rose-400'
                          }
                        >
                          {oo.side}
                        </span>{' '}
                        {oo.orderType} · {maskIfPrivate(formatQty(oo.remainingQty), isPrivacyMode)} sh @{' '}
                        {oo.limitPrice ? formatNative(oo.limitPrice, model.currency) : 'Market'}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {oo.distPct !== null ? formatSignedPct(oo.distPct) : oo.status}
                        {oo.session ? ` · ${oo.session}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Trade Executions */}
          <div>
            <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-200 mb-1">
              <span>Executions ({model.trades.length})</span>
              {model.bestBuyPrice !== null && model.buyCount > 1 && (
                <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                  Best buy {formatNative(model.bestBuyPrice, model.currency)} · Highest{' '}
                  {formatNative(model.highestBuyPrice, model.currency)}
                </span>
              )}
            </div>
            {model.trades.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                No individual executions recorded yet for {model.canonicalTicker}.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800">
                {[...model.trades].reverse().slice(0, 20).map((tr) => (
                  <div
                    key={tr.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[11px] tabular-nums"
                  >
                    <div className="min-w-0">
                      <span
                        className={
                          tr.side === 'BUY'
                            ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                            : 'font-semibold text-rose-600 dark:text-rose-400'
                        }
                      >
                        {tr.side === 'BUY' ? '▲ BUY' : '▼ SELL'}
                      </span>{' '}
                      <span className="text-slate-900 dark:text-slate-100">
                        {maskIfPrivate(formatQty(tr.qty), isPrivacyMode)} @{' '}
                        {formatNative(tr.priceNative, model.currency)}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500">
                        {' '}
                        · {formatShortDate(tr.executedAt)} · {tr.source}
                      </span>
                    </div>
                    <div className="text-right text-slate-600 dark:text-slate-300">
                      {maskIfPrivate(formatNative(tr.totalNative, model.currency), isPrivacyMode)}
                      {tr.feeUsd > 0 && (
                        <span className="text-slate-400 dark:text-slate-500">
                          {' '}
                          · fee {formatUsd(tr.feeUsd, 3)}
                        </span>
                      )}
                      {tr.pnlUsd !== null && !isPrivacyMode && (
                        <span className={`ml-1.5 font-medium ${signedTextClass(tr.pnlUsd)}`}>
                          {tr.pnlUsd >= 0 ? '+' : ''}
                          {formatUsd(tr.pnlUsd)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
                {model.trades.length > 20 && (
                  <div className="pt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Showing latest 20 of {model.trades.length} fills. Click Inspect for complete log.
                  </div>
                )}
              </div>
            )}
          </div>

          {model.events.length > 0 && (
            <div>
              <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1">
                Dividends &amp; corporate actions ({model.events.length})
              </div>
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {[...model.events].reverse().slice(0, 8).map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 py-1 text-[11px] tabular-nums"
                  >
                    <span className="text-slate-700 dark:text-slate-300 truncate">
                      ◆ {ev.label} · {formatShortDate(ev.date)} · {ev.detail}
                    </span>
                    {ev.amountNative !== null && (
                      <span className="font-medium text-indigo-600 dark:text-indigo-400 shrink-0">
                        {maskIfPrivate(formatNative(ev.amountNative, ev.currency), isPrivacyMode)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {model.position.convictionThesis && (
            <p className="text-[11px] text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800">
              <strong className="text-slate-700 dark:text-slate-300">Thesis:</strong>{' '}
              {model.position.convictionThesis}
            </p>
          )}
        </div>
      )}

      {/* Card Footer Actions */}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-slate-100 dark:border-slate-800 text-xs">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            aria-expanded={showDetails}
            className="inline-flex items-center gap-1 py-1 font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
          >
            {showDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            Trades &amp; levels ({detailCount})
          </button>
          <button
            type="button"
            onClick={() => onToggleCompare(model.canonicalTicker)}
            aria-pressed={isSelectedForCompare}
            className={`inline-flex items-center gap-1 py-1 font-medium whitespace-nowrap shrink-0 transition-colors ${
              isSelectedForCompare
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <GitCompareArrows className="h-3.5 w-3.5" />
            {isSelectedForCompare ? 'Comparing' : 'Compare'}
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          {hasBothManualAndEditable && !isCompact && (
            <>
              <button
                type="button"
                onClick={() => onOpenOrder(model.position, 'BUY')}
                className="py-1 font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                Buy
              </button>
              {!model.isWatchlist && (
                <button
                  type="button"
                  onClick={() => onOpenOrder(model.position, 'SELL')}
                  className="py-1 font-medium text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap shrink-0"
                >
                  Sell
                </button>
              )}
              <button
                type="button"
                onClick={() => onSizePosition(model.position)}
                className="py-1 font-medium text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap shrink-0"
              >
                Size
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onInspectSymbol(model.canonicalTicker)}
            className="inline-flex items-center gap-1 py-1 font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
          >
            Inspect
            <ExternalLink className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => onToggleExpand(model.canonicalTicker)}
            aria-label={isExpanded ? `Collapse ${model.canonicalTicker} chart` : `Expand ${model.canonicalTicker} chart full width`}
            title={isExpanded ? 'Collapse to grid' : 'Expand full width'}
            className="inline-flex items-center justify-center h-7 w-7 rounded-md text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 shrink-0"
          >
            {isExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </article>
  );
};
