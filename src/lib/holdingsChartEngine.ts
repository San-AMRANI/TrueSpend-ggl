import type {
  BinanceAssetDividendRecord,
  BinanceCorporateActionRecord,
  BinanceEquityOrderRecord,
  BinancePersonalTrade,
  BinanceSpotAssetBalance,
  BinanceSymbolTradeSummary,
  BinanceUnsettledBalance,
  DailyOhlcvBar,
  DividendEventRecord,
  HoldingsChartMode,
  HoldingsChartOverlayConfig,
  HoldingsChartPeriod,
  InvestmentsData,
  SpexPortfolioQuantitativeBrief,
  SpexQuantitativeHoldingRow,
  StockOrder,
  StockPosition,
} from '../types/index.js';
import { normalizeBinanceAssetSymbol } from './binancePortfolioEngine.js';
import { computeTechnicalIndicators } from './investmentIntelligence.js';
import { classifyAssetClass, normalizeStockTicker } from './stockCategories.js';

export const DEFAULT_HOLDINGS_CHART_OVERLAYS: HoldingsChartOverlayConfig = {
  avgCost: true,
  breakeven: true,
  trades: true,
  dividends: true,
  planLevels: true,
  runningCost: false,
  sma20: true,
  sma50: false,
  bollinger: false,
  volume: true,
  rsi: false,
  fitPlanLevels: false,
};

export interface HoldingChartTradeMarker {
  id: string;
  side: 'BUY' | 'SELL';
  origin: 'binance' | 'manual';
  source: 'EQUITY' | 'SPOT' | 'CONVERT' | 'MANUAL';
  date: string; // YYYY-MM-DD of execution
  barDate: string; // YYYY-MM-DD plotted on chart
  snappedFromDate: string | null;
  timestamp: number;
  executedAt: string;
  qty: number;
  priceNative: number;
  totalNative: number;
  totalUsd: number;
  feeNative: number;
  feeAsset: string;
  feeUsd: number;
  pnlUsd: number | null;
  pnlPercent: number | null;
  statusLabel: string | null;
  openQtyRemaining: number | null;
  session: string | null;
  orderType: string | null;
  isMaker: boolean | null;
  notes: string | null;
}

export interface HoldingChartEventMarker {
  id: string;
  kind: 'DIVIDEND' | 'CORP_ACTION';
  label: string;
  date: string;
  barDate: string;
  snappedFromDate: string | null;
  amountNative: number | null;
  amountUsd: number | null;
  currency: string;
  status: string;
  detail: string;
}

export interface HoldingChartPoint {
  date: string;
  shortLabel: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isTodayLivePoint?: boolean;
  // Raw technicals (native price)
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  bollingerUpper: number | null;
  bollingerLower: number | null;
  rsi14: number | null;
  macdHistogram: number | null;
  runningAvgCost: number | null;
  runningShares: number | null;
  // Display-mapped series values (depends on HoldingsChartMode)
  value: number;
  valueSma20: number | null;
  valueSma50: number | null;
  valueBbUpper: number | null;
  valueBbLower: number | null;
  valueRunningCost: number | null;
  // Markers anchored to this date
  buyMarkerY: number | null;
  sellMarkerY: number | null;
  eventMarkerY: number | null;
  buyCount: number;
  sellCount: number;
  eventCount: number;
  trades: HoldingChartTradeMarker[];
  events: HoldingChartEventMarker[];
  pctVsAvgCost: number | null;
  pctFromWindowStart: number | null;
}

export interface HoldingReferenceLevel {
  id: string;
  kind: 'avg_cost' | 'breakeven' | 'target_buy' | 'take_profit' | 'stop_loss' | 'open_order';
  label: string;
  shortLabel: string;
  priceNative: number;
  displayY: number;
  distPct: number | null;
  inDomain: boolean;
  side?: 'BUY' | 'SELL';
  qty?: number;
  orderType?: string;
}

export interface HoldingChartOpenOrder {
  orderId: string;
  side: 'BUY' | 'SELL';
  orderType: string;
  limitPrice: number | null;
  qty: number;
  filledQty: number;
  remainingQty: number;
  status: string;
  session: string | null;
  createdAt: string;
  distPct: number | null;
}

export interface HoldingChartModel {
  position: StockPosition;
  canonicalTicker: string;
  assetClass: 'STOCK' | 'CRYPTO' | 'STABLECOIN';
  isWatchlist: boolean;
  currency: string;
  source: 'binance' | 'manual';
  mode: HoldingsChartMode;
  effectiveMode: HoldingsChartMode;
  period: HoldingsChartPeriod;
  // Data quality
  dataQuality: 'binance_klines' | 'eod_cached' | 'estimated' | 'none';
  dataQualityLabel: string;
  provider: string;
  totalBarsCount: number;
  visibleBarsCount: number;
  latestBarDate: string | null;
  // Core pricing & cost
  currentPrice: number;
  avgCost: number | null;
  avgCostSource: string;
  breakevenPrice: number | null;
  distToAvgCostPct: number | null;
  distToBreakevenPct: number | null;
  periodChangeAbs: number | null;
  periodChangePct: number | null;
  change24hPct: number;
  high24h: number | null;
  low24h: number | null;
  range24hPct: number | null;
  periodHigh: number | null;
  periodLow: number | null;
  rangePeriodPct: number | null;
  drawdownFromHighPct: number | null;
  maxDrawdownInWindowPct: number | null;
  annualizedVolPct: number | null;
  // Technical snapshot
  latestSma20: number | null;
  latestSma50: number | null;
  latestSma200: number | null;
  latestRsi14: number | null;
  rsiState: 'Overbought' | 'Neutral' | 'Oversold' | '—';
  trendState: string;
  macdState: 'Bullish' | 'Bearish' | '—';
  bollingerPositionPct: number | null;
  // Position P&L & fees
  shares: number;
  weightPct: number;
  marketValueUsd: number;
  marketValueMad: number;
  unrealizedPnlUsd: number;
  unrealizedPnlMad: number;
  unrealizedPnlPct: number | null;
  netPnlAfterFeesUsd: number | null;
  netPnlAfterFeesMad: number | null;
  realizedPnlUsd: number;
  realizedPnlMad: number;
  feesPaidUsd: number;
  feesPaidMad: number;
  estimatedExitFeeUsd: number;
  feeDragPercent: number;
  holdingDays: number | null;
  // Trade history aggregates
  trades: HoldingChartTradeMarker[];
  events: HoldingChartEventMarker[];
  buyCount: number;
  sellCount: number;
  totalFillsCount: number;
  fillsInWindowCount: number;
  fillsBeforeWindowCount: number;
  unplottedFillsCount: number;
  avgBuyPrice: number | null;
  avgSellPrice: number | null;
  bestBuyPrice: number | null;
  highestBuyPrice: number | null;
  openLotsCount: number;
  firstTradeDate: string | null;
  lastTradeDate: string | null;
  // Plan & Binance extras
  targetBuy: number | null;
  takeProfit: number | null;
  stopLoss: number | null;
  distToTargetPct: number | null;
  distToTpPct: number | null;
  distToSlPct: number | null;
  hasPlan: boolean;
  openLimitOrders: HoldingChartOpenOrder[];
  walletSplit: {
    spot: number;
    funding: number;
    earn: number;
    locked: number;
    unsettledQty: number;
    unsettledUsd: number;
    label: string;
    hasSplit: boolean;
  };
  dividendsCollectedUsd: number;
  annualDividendUsd: number;
  dividendYieldPct: number;
  yieldOnCostPct: number | null;
  accruedDividendUsd: number;
  // Chart plotting
  points: HoldingChartPoint[];
  referenceLevels: HoldingReferenceLevel[];
  offScaleLevels: string[];
  yDomain: [number, number];
  isPositiveTone: boolean;
  autoCallouts: string[];
}

export interface ComparisonSeriesPoint {
  date: string;
  shortLabel: string;
  [ticker: string]: string | number | null;
}

export function canonicalizeHoldingTicker(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim().toUpperCase();
  if (!trimmed) return '';
  const fromBinance = normalizeBinanceAssetSymbol(trimmed).normalizedTicker;
  const fromStock = normalizeStockTicker(fromBinance || trimmed);
  return (fromStock || fromBinance || trimmed).toUpperCase();
}

function toFinitePositive(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function roundTo(value: number, decimals = 4): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function formatAxisDateShort(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate || '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = Number(isoDate.slice(5, 7)) - 1;
  const day = Number(isoDate.slice(8, 10));
  if (monthIdx < 0 || monthIdx > 11 || !Number.isFinite(day)) return isoDate;
  return `${months[monthIdx]} ${day}`;
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 9999;
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

export function getPeriodCutoffIso(period: HoldingsChartPeriod, anchorIso?: string): string | null {
  if (period === 'ALL') return null;
  const baseMs = anchorIso ? Date.parse(`${anchorIso.slice(0, 10)}T00:00:00Z`) : Date.now();
  const base = Number.isFinite(baseMs) ? new Date(baseMs) : new Date();
  if (period === 'YTD') {
    return `${base.getUTCFullYear()}-01-01`;
  }
  const monthsMap: Record<Exclude<HoldingsChartPeriod, 'ALL' | 'YTD'>, number> = {
    '1M': 1,
    '3M': 3,
    '6M': 6,
    '1Y': 12,
  };
  const d = new Date(base.getTime());
  d.setUTCMonth(d.getUTCMonth() - monthsMap[period]);
  return d.toISOString().slice(0, 10);
}

export function sliceBarsForPeriod<T extends { date: string }>(
  bars: T[],
  period: HoldingsChartPeriod
): T[] {
  if (!bars || bars.length === 0) return [];
  if (period === 'ALL') return bars;
  const latestDate = bars[bars.length - 1]?.date;
  const cutoff = getPeriodCutoffIso(period, latestDate);
  if (!cutoff) return bars;
  const sliced = bars.filter((b) => b.date >= cutoff);
  if (sliced.length >= 2) return sliced;
  return bars.slice(-Math.min(bars.length, 5));
}

function classifyProvider(providerRaw: string | undefined, barCount: number): {
  dataQuality: HoldingChartModel['dataQuality'];
  dataQualityLabel: string;
} {
  if (barCount === 0) {
    return { dataQuality: 'none', dataQualityLabel: 'No bar history' };
  }
  const p = (providerRaw || '').toLowerCase();
  if (p === 'binance_klines') {
    return { dataQuality: 'binance_klines', dataQualityLabel: 'Binance 1D' };
  }
  if (p === 'twelve_data') {
    return { dataQuality: 'eod_cached', dataQualityLabel: 'Twelve Data 1D' };
  }
  if (p === 'estimated_reference' || p.includes('estimated')) {
    return { dataQuality: 'estimated', dataQualityLabel: 'Est. reference' };
  }
  return { dataQuality: 'eod_cached', dataQualityLabel: 'Yahoo EOD' };
}

function snapDateToBar(
  targetDate: string,
  barDates: string[],
  barDateSet: Set<string>
): { barDate: string | null; snappedFromDate: string | null } {
  if (barDates.length === 0 || !targetDate) {
    return { barDate: null, snappedFromDate: null };
  }
  const clean = targetDate.slice(0, 10);
  if (barDateSet.has(clean)) {
    return { barDate: clean, snappedFromDate: null };
  }
  const first = barDates[0];
  const last = barDates[barDates.length - 1];
  if (clean > last) {
    const gap = daysBetweenIso(last, clean);
    if (gap <= 7) return { barDate: last, snappedFromDate: clean };
    return { barDate: null, snappedFromDate: null };
  }
  if (clean < first) {
    const gap = daysBetweenIso(clean, first);
    if (gap <= 5) return { barDate: first, snappedFromDate: clean };
    return { barDate: null, snappedFromDate: null };
  }
  // Binary search for first barDate > clean (snaps weekend/holiday forward to next trading session)
  let lo = 0;
  let hi = barDates.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (barDates[mid] < clean) lo = mid + 1;
    else hi = mid;
  }
  const nextDate = barDates[lo];
  if (nextDate && daysBetweenIso(clean, nextDate) <= 7) {
    return { barDate: nextDate, snappedFromDate: clean };
  }
  const prevDate = barDates[lo - 1];
  if (prevDate && daysBetweenIso(prevDate, clean) <= 5) {
    return { barDate: prevDate, snappedFromDate: clean };
  }
  return { barDate: null, snappedFromDate: null };
}

function formatCompactPriceForTag(price: number, currency: string): string {
  const cur = (currency || 'USD').toUpperCase();
  const abs = Math.abs(price);
  const d = abs > 0 && abs < 1 ? 4 : 2;
  const formatted = abs.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  if (cur === 'USD' || cur === 'USDT' || cur === 'USDC') return `$${formatted}`;
  if (cur === 'EUR') return `€${formatted}`;
  return `${formatted} ${cur}`;
}

export interface BuildHoldingChartParams {
  position: StockPosition;
  bars?: DailyOhlcvBar[] | null;
  binanceTrades?: BinancePersonalTrade[];
  manualOrders?: StockOrder[];
  binanceBalance?: BinanceSpotAssetBalance | null;
  symbolSummary?: BinanceSymbolTradeSummary | null;
  openEquityOrders?: BinanceEquityOrderRecord[];
  corporateActions?: BinanceCorporateActionRecord[];
  dividendEvents?: DividendEventRecord[];
  assetDividends?: BinanceAssetDividendRecord[];
  unsettledBalance?: BinanceUnsettledBalance | null;
  usdToMad: number;
  eurToMad?: number;
  period: HoldingsChartPeriod;
  mode: HoldingsChartMode;
  overlays?: Partial<HoldingsChartOverlayConfig>;
  todayIso?: string;
}

export function buildHoldingChartModel(params: BuildHoldingChartParams): HoldingChartModel {
  const { position, period, mode } = params;
  const overlays: HoldingsChartOverlayConfig = {
    ...DEFAULT_HOLDINGS_CHART_OVERLAYS,
    ...(params.overlays || {}),
  };

  const canonicalTicker = canonicalizeHoldingTicker(position.rawHeldTicker || position.ticker);
  const currency = (position.currency || 'USD').toUpperCase();
  const fxUsdToMad = params.usdToMad > 0 ? params.usdToMad : 9.95;
  const fxEurToMad = params.eurToMad && params.eurToMad > 0 ? params.eurToMad : fxUsdToMad * 1.087;
  const usdToNative =
    currency === 'MAD' ? fxUsdToMad : currency === 'EUR' ? fxUsdToMad / fxEurToMad : 1;
  const nativeToUsd = usdToNative > 0 ? 1 / usdToNative : 1;

  const isBinance = position.source === 'binance' || position.id.startsWith('binance-');
  const source: 'binance' | 'manual' = isBinance ? 'binance' : 'manual';
  const isWatchlist = Boolean(position.isWatchlistOnly);
  const assetClass = classifyAssetClass({
    ticker: position.rawHeldTicker || position.ticker,
    market: position.market,
    sector: position.sector,
    walletType: params.binanceBalance?.walletType,
    fundingTotal: params.binanceBalance?.fundingTotal,
    isStablecoinOrFiat: params.binanceBalance?.isStablecoinOrFiat,
  });

  // Sort & deduplicate daily bars
  const rawBars = Array.isArray(params.bars) ? params.bars : [];
  const barByDate = new Map<string, DailyOhlcvBar>();
  for (const b of rawBars) {
    if (!b || !b.date || !Number.isFinite(Number(b.close)) || Number(b.close) <= 0) continue;
    const d = String(b.date).slice(0, 10);
    barByDate.set(d, {
      date: d,
      open: Number(b.open) > 0 ? Number(b.open) : Number(b.close),
      high: Number(b.high) > 0 ? Number(b.high) : Number(b.close),
      low: Number(b.low) > 0 ? Number(b.low) : Number(b.close),
      close: Number(b.close),
      volume: Number(b.volume) >= 0 ? Number(b.volume) : 0,
      currency: b.currency || currency,
      provider: b.provider || 'cached_eod',
      isAdjusted: Boolean(b.isAdjusted),
    });
  }
  const fullBars: Array<DailyOhlcvBar & { isTodayLivePoint?: boolean }> = Array.from(
    barByDate.values()
  ).sort((a, b) => a.date.localeCompare(b.date));

  const lastStoredBar = fullBars[fullBars.length - 1];
  const provider = lastStoredBar?.provider || 'none';
  const { dataQuality, dataQualityLabel } = classifyProvider(provider, fullBars.length);

  const currentPrice =
    toFinitePositive(position.currentPriceNum) ??
    toFinitePositive(params.binanceBalance?.priceUsd ? params.binanceBalance.priceUsd * usdToNative : null) ??
    toFinitePositive(lastStoredBar?.close) ??
    0;

  // Append a live anchor point for today when we have a fresh live price newer than the last real EOD bar
  const todayIso = (params.todayIso || new Date().toISOString()).slice(0, 10);
  if (
    lastStoredBar &&
    dataQuality !== 'estimated' &&
    currentPrice > 0 &&
    todayIso > lastStoredBar.date &&
    (position.freshnessState === 'LIVE' || params.binanceBalance?.freshnessState === 'LIVE')
  ) {
    const prevClose = lastStoredBar.close;
    const high24 = toFinitePositive(params.binanceBalance?.high24hUsd)
      ? (params.binanceBalance!.high24hUsd * usdToNative)
      : Math.max(prevClose, currentPrice);
    const low24 = toFinitePositive(params.binanceBalance?.low24hUsd)
      ? (params.binanceBalance!.low24hUsd * usdToNative)
      : Math.min(prevClose, currentPrice);
    fullBars.push({
      date: todayIso,
      open: prevClose,
      high: Math.max(prevClose, currentPrice, high24),
      low: Math.min(prevClose, currentPrice, low24),
      close: currentPrice,
      volume: 0,
      currency,
      provider,
      isAdjusted: true,
      isTodayLivePoint: true,
    });
  }

  const barDates = fullBars.map((b) => b.date);
  const barDateSet = new Set(barDates);

  // Collect & deduplicate all trade fills for this holding
  const rawTrades: Omit<HoldingChartTradeMarker, 'barDate' | 'snappedFromDate'>[] = [];
  const seenTradeKeys = new Set<string>();
  const binanceFingerprints: Array<{ ts: number; side: 'BUY' | 'SELL'; qty: number; price: number }> = [];

  for (const t of params.binanceTrades || []) {
    if (!t || t.tradeSource === 'BENCHMARK') continue;
    const tCanon = canonicalizeHoldingTicker(t.rawSymbol || t.baseAsset || t.symbol);
    if (tCanon !== canonicalTicker) continue;
    const qty = toFiniteNumber(t.qty);
    const priceUsd = toFiniteNumber(t.price);
    if (qty <= 0 || priceUsd <= 0) continue;
    const ts = toFiniteNumber(t.time, Date.parse(t.executedAt || '') || 0);
    const executedAt = t.executedAt || (ts > 0 ? new Date(ts).toISOString() : todayIso);
    const date = executedAt.slice(0, 10);
    const dedupeKey = t.externalId
      ? `ext:${t.externalId}`
      : `bn:${t.orderIdStr || t.orderId}:${t.id}:${ts}:${t.side}:${qty.toFixed(6)}:${priceUsd.toFixed(6)}`;
    if (seenTradeKeys.has(dedupeKey)) continue;
    seenTradeKeys.add(dedupeKey);

    const priceNative = priceUsd * usdToNative;
    const totalUsd = toFiniteNumber(t.quoteQtyUsd, qty * priceUsd);
    const feeUsd = toFiniteNumber(t.commissionUsd, 0);
    const tradeSrc: HoldingChartTradeMarker['source'] =
      t.tradeSource === 'EQUITY'
        ? 'EQUITY'
        : t.tradeSource === 'CONVERT'
        ? 'CONVERT'
        : 'SPOT';

    binanceFingerprints.push({ ts, side: t.side, qty, price: priceNative });
    rawTrades.push({
      id: dedupeKey,
      side: t.side,
      origin: 'binance',
      source: tradeSrc,
      date,
      timestamp: ts,
      executedAt,
      qty,
      priceNative,
      totalNative: totalUsd * usdToNative,
      totalUsd,
      feeNative: toFiniteNumber(t.commission, feeUsd * usdToNative),
      feeAsset: t.commissionAsset || 'USD',
      feeUsd,
      pnlUsd:
        t.netTradePnlUsd !== undefined && Number.isFinite(t.netTradePnlUsd)
          ? t.netTradePnlUsd
          : t.grossTradePnlUsd !== undefined && Number.isFinite(t.grossTradePnlUsd)
          ? t.grossTradePnlUsd
          : null,
      pnlPercent:
        t.netTradePnlPercent !== undefined && Number.isFinite(t.netTradePnlPercent)
          ? t.netTradePnlPercent
          : t.grossTradePnlPercent !== undefined && Number.isFinite(t.grossTradePnlPercent)
          ? t.grossTradePnlPercent
          : null,
      statusLabel: t.tradeStatusLabel || null,
      openQtyRemaining:
        t.openQtyRemaining !== undefined && Number.isFinite(t.openQtyRemaining)
          ? t.openQtyRemaining
          : null,
      session: t.session || null,
      orderType: t.orderType || null,
      isMaker: typeof t.isMaker === 'boolean' ? t.isMaker : null,
      notes: null,
    });
  }

  for (const o of params.manualOrders || []) {
    if (!o || o.action === 'DIVIDEND') continue;
    const oCanon = canonicalizeHoldingTicker(o.ticker || '');
    if (o.positionId !== position.id && oCanon !== canonicalTicker) continue;
    const qty = toFiniteNumber(o.shares);
    const priceNative = toFiniteNumber(o.pricePerShare);
    if (qty <= 0 || priceNative <= 0) continue;
    const ts = Date.parse(o.executedAt || '') || 0;
    const date = (o.executedAt || todayIso).slice(0, 10);

    // Skip if exact match to an already-ingested Binance fill
    const isDupOfBinance = binanceFingerprints.some(
      (bf) =>
        bf.side === o.action &&
        Math.abs(bf.ts - ts) <= 120_000 &&
        Math.abs(bf.qty - qty) <= Math.max(0.0001, qty * 0.001) &&
        Math.abs(bf.price - priceNative) <= Math.max(0.01, priceNative * 0.005)
    );
    if (isDupOfBinance) continue;

    const totalNative = toFiniteNumber(o.totalNativeAmount, qty * priceNative);
    const feeNative = toFiniteNumber(o.feeNative, 0);
    const feeUsd = toFiniteNumber(o.feeUsd, feeNative * nativeToUsd);
    const realizedMad = toFiniteNumber(o.realizedPnlMad, 0);
    const pnlUsd =
      o.netOrderPnlUsd !== undefined && Number.isFinite(o.netOrderPnlUsd)
        ? o.netOrderPnlUsd
        : o.action === 'SELL'
        ? realizedMad / fxUsdToMad
        : null;

    rawTrades.push({
      id: `manual:${o.id}`,
      side: o.action,
      origin: 'manual',
      source: 'MANUAL',
      date,
      timestamp: ts,
      executedAt: o.executedAt,
      qty,
      priceNative,
      totalNative,
      totalUsd: totalNative * nativeToUsd,
      feeNative,
      feeAsset: o.currency || currency,
      feeUsd,
      pnlUsd,
      pnlPercent:
        o.netOrderPnlPercent !== undefined && Number.isFinite(o.netOrderPnlPercent)
          ? o.netOrderPnlPercent
          : null,
      statusLabel:
        o.action === 'SELL'
          ? 'CLOSED_REALIZED'
          : o.isOpenLot
          ? 'OPEN_LOT'
          : null,
      openQtyRemaining:
        o.openQtyRemaining !== undefined && Number.isFinite(o.openQtyRemaining)
          ? o.openQtyRemaining
          : null,
      session: null,
      orderType: 'MANUAL',
      isMaker: null,
      notes: o.notes || null,
    });
  }

  rawTrades.sort((a, b) => a.timestamp - b.timestamp || a.date.localeCompare(b.date));

  // Replay chronological weighted-average cost basis from trades
  const runningStateByDate: Array<{ date: string; avgCost: number; shares: number }> = [];
  let runQty = 0;
  let runCost = 0;
  for (const t of rawTrades) {
    if (t.side === 'BUY') {
      runCost += t.qty * t.priceNative;
      runQty += t.qty;
    } else {
      const avg = runQty > 0 ? runCost / runQty : 0;
      const sold = Math.min(t.qty, runQty);
      runCost = Math.max(0, runCost - avg * sold);
      runQty = Math.max(0, runQty - sold);
      if (runQty <= 1e-8) {
        runQty = 0;
        runCost = 0;
      }
    }
    const currentAvg = runQty > 0 ? runCost / runQty : 0;
    const prev = runningStateByDate[runningStateByDate.length - 1];
    if (prev && prev.date === t.date) {
      prev.avgCost = currentAvg;
      prev.shares = runQty;
    } else {
      runningStateByDate.push({ date: t.date, avgCost: currentAvg, shares: runQty });
    }
  }

  const trades: HoldingChartTradeMarker[] = rawTrades.map((t) => {
    const snapped = snapDateToBar(t.date, barDates, barDateSet);
    return {
      ...t,
      barDate: snapped.barDate || t.date,
      snappedFromDate: snapped.barDate ? snapped.snappedFromDate : null,
    };
  });

  // Collect dividends & corporate actions for chart markers
  const events: HoldingChartEventMarker[] = [];
  const seenEventKeys = new Set<string>();
  const addEvent = (evt: Omit<HoldingChartEventMarker, 'barDate' | 'snappedFromDate'>) => {
    if (!evt.date || seenEventKeys.has(evt.id)) return;
    seenEventKeys.add(evt.id);
    const snapped = snapDateToBar(evt.date, barDates, barDateSet);
    events.push({
      ...evt,
      barDate: snapped.barDate || evt.date,
      snappedFromDate: snapped.barDate ? snapped.snappedFromDate : null,
    });
  };

  for (const o of params.manualOrders || []) {
    if (o.action !== 'DIVIDEND') continue;
    if (o.positionId !== position.id && canonicalizeHoldingTicker(o.ticker) !== canonicalTicker) continue;
    const amt = toFiniteNumber(o.totalNativeAmount);
    addEvent({
      id: `mdiv:${o.id}`,
      kind: 'DIVIDEND',
      label: 'Dividend',
      date: (o.executedAt || '').slice(0, 10),
      amountNative: amt,
      amountUsd: amt * nativeToUsd,
      currency: o.currency || currency,
      status: 'paid',
      detail: o.notes || 'Recorded dividend order',
    });
  }

  let dividendsCollectedUsd = 0;
  for (const d of params.dividendEvents || []) {
    if (canonicalizeHoldingTicker(d.ticker) !== canonicalTicker) continue;
    const netUsd = (d.currency || 'USD').toUpperCase() === 'MAD' ? d.netAmount / fxUsdToMad : d.netAmount;
    if (d.status === 'paid' || d.status === 'confirmed' || d.status === 'manual') {
      dividendsCollectedUsd += Math.max(0, netUsd);
    }
    const eventDate = (d.paymentDate || d.exDividendDate || '').slice(0, 10);
    if (!eventDate || eventDate > todayIso) continue; // Don't drop future scheduled dividends onto historical bars
    addEvent({
      id: `de:${d.id}`,
      kind: 'DIVIDEND',
      label: d.status === 'estimated' ? 'Est. Dividend' : 'Dividend',
      date: eventDate,
      amountNative: d.netAmount,
      amountUsd: netUsd,
      currency: d.currency || currency,
      status: d.status,
      detail: `${d.status} · ${d.dividendPerShare}/sh × ${d.eligibleShares}`,
    });
  }

  for (const ca of params.corporateActions || []) {
    const caCanon = canonicalizeHoldingTicker(ca.normalizedTicker || ca.assetCode);
    if (caCanon !== canonicalTicker) continue;
    const dt = (ca.eventDate || (ca.timestamp ? new Date(ca.timestamp).toISOString() : '')).slice(0, 10);
    const isDiv = /div/i.test(ca.eventType || '');
    if (isDiv && ca.amountUsd && ca.amountUsd > 0) dividendsCollectedUsd += ca.amountUsd;
    addEvent({
      id: `ca:${ca.id}`,
      kind: isDiv ? 'DIVIDEND' : 'CORP_ACTION',
      label: ca.eventType || 'Corporate Action',
      date: dt,
      amountNative: ca.amountUsd !== null ? ca.amountUsd * usdToNative : ca.amount,
      amountUsd: ca.amountUsd,
      currency,
      status: 'confirmed',
      detail: `Binance ${ca.eventType}`,
    });
  }

  for (const ad of params.assetDividends || []) {
    if (canonicalizeHoldingTicker(ad.asset) !== canonicalTicker) continue;
    const dt = ad.divTime ? new Date(ad.divTime).toISOString().slice(0, 10) : '';
    dividendsCollectedUsd += Math.max(0, toFiniteNumber(ad.amountUsd));
    addEvent({
      id: `ad:${ad.tranId || ad.id}`,
      kind: 'DIVIDEND',
      label: 'Distribution',
      date: dt,
      amountNative: ad.amountUsd * usdToNative,
      amountUsd: ad.amountUsd,
      currency,
      status: 'paid',
      detail: ad.enInfo || 'Binance distribution',
    });
  }

  // Compute warm technical indicators across ALL available bars before slicing
  const indicators = fullBars.length > 0 ? computeTechnicalIndicators(fullBars) : [];

  const avgCost =
    toFinitePositive(position.avgCostNum) ??
    toFinitePositive(
      params.binanceBalance?.avgBuyPriceUsd ? params.binanceBalance.avgBuyPriceUsd * usdToNative : null
    ) ??
    (params.symbolSummary?.avgBuyPriceUsd && params.symbolSummary.avgBuyPriceUsd > 0
      ? params.symbolSummary.avgBuyPriceUsd * usdToNative
      : null);

  const avgCostSource =
    position.costBasisSource ||
    params.binanceBalance?.costBasisSource ||
    (isBinance ? '' : 'manual');

  const breakevenPrice =
    toFinitePositive(position.breakevenPriceNative) ??
    toFinitePositive(
      position.breakevenPriceUsd ? position.breakevenPriceUsd * usdToNative : null
    ) ??
    toFinitePositive(
      params.binanceBalance?.breakevenPriceUsd ? params.binanceBalance.breakevenPriceUsd * usdToNative : null
    ) ??
    toFinitePositive(
      params.symbolSummary?.breakevenPriceUsd ? params.symbolSummary.breakevenPriceUsd * usdToNative : null
    );

  // Merge full bars + indicators + running cost
  let runIdx = 0;
  let lastRunAvg: number | null = null;
  let lastRunShares: number | null = null;
  const fullMerged = fullBars.map((b, i) => {
    while (runIdx < runningStateByDate.length && runningStateByDate[runIdx].date <= b.date) {
      lastRunAvg = runningStateByDate[runIdx].avgCost > 0 ? runningStateByDate[runIdx].avgCost : null;
      lastRunShares = runningStateByDate[runIdx].shares;
      runIdx++;
    }
    const ind = indicators[i];
    return {
      bar: b,
      date: b.date,
      sma20: ind?.sma20 ?? null,
      sma50: ind?.sma50 ?? null,
      sma200: ind?.sma200 ?? null,
      bollingerUpper: ind?.bollingerUpper ?? null,
      bollingerLower: ind?.bollingerLower ?? null,
      rsi14: ind?.rsi14 ?? null,
      macdHistogram: ind?.macdHistogram ?? null,
      runningAvgCost: lastRunAvg,
      runningShares: lastRunShares,
    };
  });

  const visibleMerged = sliceBarsForPeriod(fullMerged, period);
  const visibleDateSet = new Set(visibleMerged.map((m) => m.date));
  const firstVisible = visibleMerged[0];
  const lastVisible = visibleMerged[visibleMerged.length - 1];
  const windowStartClose = firstVisible?.bar.close || currentPrice || 1;
  const firstVisibleDate = firstVisible?.date || null;

  const effectiveMode: HoldingsChartMode =
    mode === 'pct_from_cost' && (!avgCost || avgCost <= 0) ? 'pct_change' : mode;

  const mapY = (rawVal: number): number => {
    if (effectiveMode === 'pct_from_cost' && avgCost && avgCost > 0) {
      return roundTo(((rawVal - avgCost) / avgCost) * 100, 3);
    }
    if (effectiveMode === 'pct_change' && windowStartClose > 0) {
      return roundTo(((rawVal - windowStartClose) / windowStartClose) * 100, 3);
    }
    return roundTo(rawVal, rawVal < 1 ? 5 : 4);
  };

  // Index visible trades & events by barDate
  const tradesByBarDate = new Map<string, HoldingChartTradeMarker[]>();
  let fillsInWindowCount = 0;
  let fillsBeforeWindowCount = 0;
  let unplottedFillsCount = 0;
  for (const t of trades) {
    if (barDateSet.has(t.barDate)) {
      if (visibleDateSet.has(t.barDate)) {
        fillsInWindowCount++;
        const arr = tradesByBarDate.get(t.barDate) || [];
        arr.push(t);
        tradesByBarDate.set(t.barDate, arr);
      } else if (firstVisibleDate && t.barDate < firstVisibleDate) {
        fillsBeforeWindowCount++;
      } else {
        unplottedFillsCount++;
      }
    } else if (firstVisibleDate && t.date < firstVisibleDate) {
      fillsBeforeWindowCount++;
    } else {
      unplottedFillsCount++;
    }
  }

  const eventsByBarDate = new Map<string, HoldingChartEventMarker[]>();
  for (const e of events) {
    if (visibleDateSet.has(e.barDate)) {
      const arr = eventsByBarDate.get(e.barDate) || [];
      arr.push(e);
      eventsByBarDate.set(e.barDate, arr);
    }
  }

  const points: HoldingChartPoint[] = visibleMerged.map((m) => {
    const dayTrades = tradesByBarDate.get(m.date) || [];
    const dayEvents = eventsByBarDate.get(m.date) || [];
    const buys = dayTrades.filter((t) => t.side === 'BUY');
    const sells = dayTrades.filter((t) => t.side === 'SELL');
    const avgBuyDay =
      buys.length > 0
        ? buys.reduce((s, t) => s + t.priceNative * t.qty, 0) /
          Math.max(1e-9, buys.reduce((s, t) => s + t.qty, 0))
        : null;
    const avgSellDay =
      sells.length > 0
        ? sells.reduce((s, t) => s + t.priceNative * t.qty, 0) /
          Math.max(1e-9, sells.reduce((s, t) => s + t.qty, 0))
        : null;
    return {
      date: m.date,
      shortLabel: formatAxisDateShort(m.date),
      open: m.bar.open,
      high: m.bar.high,
      low: m.bar.low,
      close: m.bar.close,
      volume: m.bar.volume,
      isTodayLivePoint: m.bar.isTodayLivePoint,
      sma20: m.sma20,
      sma50: m.sma50,
      sma200: m.sma200,
      bollingerUpper: m.bollingerUpper,
      bollingerLower: m.bollingerLower,
      rsi14: m.rsi14,
      macdHistogram: m.macdHistogram,
      runningAvgCost: m.runningAvgCost,
      runningShares: m.runningShares,
      value: mapY(m.bar.close),
      valueSma20: m.sma20 !== null ? mapY(m.sma20) : null,
      valueSma50: m.sma50 !== null ? mapY(m.sma50) : null,
      valueBbUpper: m.bollingerUpper !== null ? mapY(m.bollingerUpper) : null,
      valueBbLower: m.bollingerLower !== null ? mapY(m.bollingerLower) : null,
      valueRunningCost: m.runningAvgCost !== null ? mapY(m.runningAvgCost) : null,
      buyMarkerY: avgBuyDay !== null ? mapY(avgBuyDay) : null,
      sellMarkerY: avgSellDay !== null ? mapY(avgSellDay) : null,
      eventMarkerY: dayEvents.length > 0 ? mapY(m.bar.low) : null,
      buyCount: buys.length,
      sellCount: sells.length,
      eventCount: dayEvents.length,
      trades: dayTrades,
      events: dayEvents,
      pctVsAvgCost: avgCost && avgCost > 0 ? roundTo(((m.bar.close - avgCost) / avgCost) * 100, 2) : null,
      pctFromWindowStart:
        windowStartClose > 0 ? roundTo(((m.bar.close - windowStartClose) / windowStartClose) * 100, 2) : null,
    };
  });

  // Period statistics, volatility & max drawdown
  let periodHigh: number | null = null;
  let periodLow: number | null = null;
  let peakClose = 0;
  let maxDd = 0;
  const dailyReturns: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (periodHigh === null || p.high > periodHigh) periodHigh = p.high;
    if (periodLow === null || p.low < periodLow) periodLow = p.low;
    if (p.close > peakClose) peakClose = p.close;
    if (peakClose > 0) {
      const dd = ((p.close - peakClose) / peakClose) * 100;
      if (dd < maxDd) maxDd = dd;
    }
    if (i > 0 && points[i - 1].close > 0 && !p.isTodayLivePoint) {
      dailyReturns.push((p.close - points[i - 1].close) / points[i - 1].close);
    }
  }
  let annualizedVolPct: number | null = null;
  if (dailyReturns.length >= 10) {
    const mean = dailyReturns.reduce((s, r) => s + r, 0) / dailyReturns.length;
    const variance =
      dailyReturns.reduce((s, r) => s + (r - mean) ** 2, 0) / Math.max(1, dailyReturns.length - 1);
    const periodsPerYear = assetClass === 'CRYPTO' ? 365 : 252;
    annualizedVolPct = roundTo(Math.sqrt(variance * periodsPerYear) * 100, 1);
  }

  const endPrice = lastVisible?.bar.close ?? currentPrice;
  const periodChangeAbs =
    firstVisible && points.length >= 2 ? roundTo(endPrice - firstVisible.bar.close, 4) : null;
  const periodChangePct =
    firstVisible && firstVisible.bar.close > 0 && points.length >= 2
      ? roundTo(((endPrice - firstVisible.bar.close) / firstVisible.bar.close) * 100, 2)
      : null;

  const drawdownFromHighPct =
    periodHigh && periodHigh > 0 && currentPrice > 0
      ? roundTo(((currentPrice - periodHigh) / periodHigh) * 100, 2)
      : null;
  const rangePeriodPct =
    periodHigh !== null && periodLow !== null && periodHigh > periodLow && currentPrice > 0
      ? roundTo(Math.max(0, Math.min(100, ((currentPrice - periodLow) / (periodHigh - periodLow)) * 100)), 1)
      : null;

  const high24h = toFinitePositive(params.binanceBalance?.high24hUsd)
    ? params.binanceBalance!.high24hUsd * usdToNative
    : null;
  const low24h = toFinitePositive(params.binanceBalance?.low24hUsd)
    ? params.binanceBalance!.low24hUsd * usdToNative
    : null;
  const range24hPct =
    high24h !== null && low24h !== null && high24h > low24h && currentPrice > 0
      ? roundTo(Math.max(0, Math.min(100, ((currentPrice - low24h) / (high24h - low24h)) * 100)), 1)
      : null;

  // Technical snapshot from last available indicator
  const latestInd = indicators[indicators.length - 1];
  const latestSma20 = latestInd?.sma20 ?? null;
  const latestSma50 = latestInd?.sma50 ?? null;
  const latestSma200 = latestInd?.sma200 ?? null;
  const latestRsi14 = latestInd?.rsi14 !== null && latestInd?.rsi14 !== undefined ? roundTo(latestInd.rsi14, 1) : null;
  const rsiState: HoldingChartModel['rsiState'] =
    latestRsi14 === null
      ? '—'
      : latestRsi14 >= 70
      ? 'Overbought'
      : latestRsi14 <= 30
      ? 'Oversold'
      : 'Neutral';

  let trendState = '—';
  if (currentPrice > 0) {
    if (latestSma20 !== null && latestSma50 !== null) {
      if (currentPrice > latestSma20 && currentPrice > latestSma50) {
        trendState = latestSma20 > latestSma50 ? 'Uptrend (>SMA20/50)' : 'Above SMA20 & 50';
      } else if (currentPrice < latestSma20 && currentPrice < latestSma50) {
        trendState = latestSma20 < latestSma50 ? 'Downtrend (<SMA20/50)' : 'Below SMA20 & 50';
      } else if (currentPrice > latestSma20) {
        trendState = 'Reclaiming SMA20';
      } else {
        trendState = 'Pullback to SMA50';
      }
    } else if (latestSma20 !== null) {
      trendState = currentPrice >= latestSma20 ? 'Above SMA20' : 'Below SMA20';
    }
  }

  const macdState: HoldingChartModel['macdState'] =
    latestInd?.macdHistogram === null || latestInd?.macdHistogram === undefined
      ? '—'
      : latestInd.macdHistogram >= 0
      ? 'Bullish'
      : 'Bearish';

  const bollingerPositionPct =
    latestInd?.bollingerUpper !== null &&
    latestInd?.bollingerUpper !== undefined &&
    latestInd?.bollingerLower !== null &&
    latestInd?.bollingerLower !== undefined &&
    latestInd.bollingerUpper > latestInd.bollingerLower &&
    currentPrice > 0
      ? roundTo(
          ((currentPrice - latestInd.bollingerLower) /
            (latestInd.bollingerUpper - latestInd.bollingerLower)) *
            100,
          0
        )
      : null;

  // Distances
  const pctDist = (target: number | null): number | null =>
    target && target > 0 && currentPrice > 0 ? roundTo(((currentPrice - target) / target) * 100, 2) : null;
  const distToAvgCostPct = pctDist(avgCost);
  const distToBreakevenPct = pctDist(breakevenPrice);

  const targetBuy = toFinitePositive(position.targetPriceNum ?? position.targetPrice);
  const takeProfit = toFinitePositive(position.alertAbove);
  const stopLoss = toFinitePositive(position.alertBelow);
  const distToTargetPct = targetBuy && currentPrice > 0 ? roundTo(((targetBuy - currentPrice) / currentPrice) * 100, 2) : null;
  const distToTpPct = takeProfit && currentPrice > 0 ? roundTo(((takeProfit - currentPrice) / currentPrice) * 100, 2) : null;
  const distToSlPct = stopLoss && currentPrice > 0 ? roundTo(((stopLoss - currentPrice) / currentPrice) * 100, 2) : null;

  // Open Binance limit orders for this symbol
  const openLimitOrders: HoldingChartOpenOrder[] = (params.openEquityOrders || [])
    .filter((o) => canonicalizeHoldingTicker(o.rawSymbol || o.symbol) === canonicalTicker)
    .map((o) => {
      const lp = toFinitePositive(o.limitPrice) ? o.limitPrice! * usdToNative : null;
      return {
        orderId: o.orderId,
        side: o.side,
        orderType: o.orderType || 'LIMIT',
        limitPrice: lp,
        qty: toFiniteNumber(o.qty),
        filledQty: toFiniteNumber(o.filledQty),
        remainingQty: Math.max(0, toFiniteNumber(o.qty) - toFiniteNumber(o.filledQty)),
        status: o.status || 'NEW',
        session: o.session || null,
        createdAt: o.createdAt,
        distPct: lp && currentPrice > 0 ? roundTo(((lp - currentPrice) / currentPrice) * 100, 2) : null,
      };
    });

  const hasPlan = Boolean(targetBuy || takeProfit || stopLoss || openLimitOrders.length > 0);

  // Reference levels & smart Y-axis domain
  const rawPriceLevels: Array<Omit<HoldingReferenceLevel, 'displayY' | 'inDomain'>> = [];
  if (avgCost && overlays.avgCost && !isWatchlist) {
    rawPriceLevels.push({
      id: 'avg_cost',
      kind: 'avg_cost',
      label: `Avg cost ${formatCompactPriceForTag(avgCost, currency)}`,
      shortLabel: `Avg ${effectiveMode === 'pct_from_cost' ? '0%' : formatCompactPriceForTag(avgCost, currency)}`,
      priceNative: avgCost,
      distPct: distToAvgCostPct,
    });
  }
  if (
    breakevenPrice &&
    overlays.breakeven &&
    !isWatchlist &&
    (!avgCost || Math.abs(breakevenPrice - avgCost) / Math.max(0.01, avgCost) > 0.001)
  ) {
    rawPriceLevels.push({
      id: 'breakeven',
      kind: 'breakeven',
      label: `Breakeven ${formatCompactPriceForTag(breakevenPrice, currency)}`,
      shortLabel: `BE ${formatCompactPriceForTag(breakevenPrice, currency)}`,
      priceNative: breakevenPrice,
      distPct: distToBreakevenPct,
    });
  }
  if (overlays.planLevels) {
    if (targetBuy) {
      rawPriceLevels.push({
        id: 'target_buy',
        kind: 'target_buy',
        label: `Target buy ${formatCompactPriceForTag(targetBuy, currency)}`,
        shortLabel: `Buy ${formatCompactPriceForTag(targetBuy, currency)}`,
        priceNative: targetBuy,
        distPct: distToTargetPct,
      });
    }
    if (takeProfit) {
      rawPriceLevels.push({
        id: 'take_profit',
        kind: 'take_profit',
        label: `Take-profit ${formatCompactPriceForTag(takeProfit, currency)}`,
        shortLabel: `TP ${formatCompactPriceForTag(takeProfit, currency)}`,
        priceNative: takeProfit,
        distPct: distToTpPct,
      });
    }
    if (stopLoss) {
      rawPriceLevels.push({
        id: 'stop_loss',
        kind: 'stop_loss',
        label: `Stop-loss ${formatCompactPriceForTag(stopLoss, currency)}`,
        shortLabel: `SL ${formatCompactPriceForTag(stopLoss, currency)}`,
        priceNative: stopLoss,
        distPct: distToSlPct,
      });
    }
    for (const oo of openLimitOrders) {
      if (!oo.limitPrice) continue;
      rawPriceLevels.push({
        id: `open:${oo.orderId}`,
        kind: 'open_order',
        label: `Open ${oo.side} ${oo.orderType} ${formatCompactPriceForTag(oo.limitPrice, currency)}`,
        shortLabel: `${oo.side} Lmt ${formatCompactPriceForTag(oo.limitPrice, currency)}`,
        priceNative: oo.limitPrice,
        distPct: oo.distPct,
        side: oo.side,
        qty: oo.remainingQty || oo.qty,
        orderType: oo.orderType,
      });
    }
  }

  let minY = Infinity;
  let maxY = -Infinity;
  const includeY = (v: number | null | undefined) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return;
    if (v < minY) minY = v;
    if (v > maxY) maxY = v;
  };
  for (const p of points) {
    includeY(p.value);
    if (effectiveMode === 'price') {
      includeY(mapY(p.low));
      includeY(mapY(p.high));
    }
    if (overlays.sma20) includeY(p.valueSma20);
    if (overlays.sma50) includeY(p.valueSma50);
    if (overlays.bollinger) {
      includeY(p.valueBbUpper);
      includeY(p.valueBbLower);
    }
    if (overlays.runningCost) includeY(p.valueRunningCost);
    if (overlays.trades) {
      includeY(p.buyMarkerY);
      includeY(p.sellMarkerY);
    }
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
    minY = currentPrice > 0 ? mapY(currentPrice * 0.95) : 0;
    maxY = currentPrice > 0 ? mapY(currentPrice * 1.05) : 100;
  }

  const barMidPrice =
    periodHigh && periodLow ? (periodHigh + periodLow) / 2 : currentPrice || 1;
  const baseMinY = minY;
  const baseMaxY = maxY;
  const referenceLevels: HoldingReferenceLevel[] = [];
  const offScaleLevels: string[] = [];

  for (const lvl of rawPriceLevels) {
    const dy = mapY(lvl.priceNative);
    const relDiff = barMidPrice > 0 ? Math.abs(lvl.priceNative - barMidPrice) / barMidPrice : 0;
    const isCore = lvl.kind === 'avg_cost' || lvl.kind === 'breakeven';
    const shouldInclude = overlays.fitPlanLevels || (isCore ? relDiff <= 0.65 : relDiff <= 0.28);
    if (shouldInclude) {
      includeY(dy);
    }
    referenceLevels.push({
      ...lvl,
      displayY: dy,
      inDomain: shouldInclude || (dy >= baseMinY && dy <= baseMaxY),
    });
  }

  const span = Math.max(effectiveMode === 'price' ? Math.max(0.01, Math.abs(maxY) * 0.03) : 1.5, maxY - minY);
  const pad = span * 0.09;
  const yMin = effectiveMode === 'price' ? Math.max(0, minY - pad) : minY - pad;
  const yMax = maxY + pad;

  for (const lvl of referenceLevels) {
    if (lvl.displayY < yMin || lvl.displayY > yMax) {
      lvl.inDomain = false;
      offScaleLevels.push(lvl.shortLabel);
    } else {
      lvl.inDomain = true;
    }
  }

  // Trade aggregates
  const buys = trades.filter((t) => t.side === 'BUY');
  const sells = trades.filter((t) => t.side === 'SELL');
  const buyQtySum = buys.reduce((s, t) => s + t.qty, 0);
  const sellQtySum = sells.reduce((s, t) => s + t.qty, 0);
  const avgBuyPrice =
    buyQtySum > 0
      ? buys.reduce((s, t) => s + t.priceNative * t.qty, 0) / buyQtySum
      : toFinitePositive(params.symbolSummary?.avgBuyPriceUsd)
      ? params.symbolSummary!.avgBuyPriceUsd * usdToNative
      : null;
  const avgSellPrice =
    sellQtySum > 0
      ? sells.reduce((s, t) => s + t.priceNative * t.qty, 0) / sellQtySum
      : toFinitePositive(params.symbolSummary?.avgSellPriceUsd)
      ? params.symbolSummary!.avgSellPriceUsd * usdToNative
      : null;
  const bestBuyPrice = buys.length > 0 ? Math.min(...buys.map((t) => t.priceNative)) : null;
  const highestBuyPrice = buys.length > 0 ? Math.max(...buys.map((t) => t.priceNative)) : null;
  const openLotsCount = buys.filter(
    (t) => t.statusLabel === 'OPEN_LOT' || t.statusLabel === 'PARTIALLY_CLOSED' || (t.openQtyRemaining || 0) > 0
  ).length;

  const firstTradeDate =
    trades[0]?.date ||
    (params.symbolSummary?.firstTradeTime ? params.symbolSummary.firstTradeTime.slice(0, 10) : null);
  const lastTradeDate =
    trades[trades.length - 1]?.date ||
    (params.symbolSummary?.lastTradeTime ? params.symbolSummary.lastTradeTime.slice(0, 10) : null);

  // Position P&L, fees, wallet split, dividends
  const shares = toFiniteNumber(position.sharesNum, toFiniteNumber(params.binanceBalance?.total));
  const marketValueMad = toFiniteNumber(
    position.marketValueMad,
    toFiniteNumber(params.binanceBalance?.valueMad)
  );
  const marketValueUsd = toFiniteNumber(
    position.marketValueUsd,
    params.binanceBalance?.valueUsd ?? marketValueMad / fxUsdToMad
  );
  const unrealizedPnlMad = toFiniteNumber(
    position.unrealizedPnlMad,
    params.binanceBalance?.unrealizedPnlMad ?? 0
  );
  const unrealizedPnlUsd = toFiniteNumber(
    position.unrealizedPnlUsd,
    params.binanceBalance?.unrealizedPnlUsd ?? unrealizedPnlMad / fxUsdToMad
  );
  const unrealizedPnlPct =
    avgCost && avgCost > 0 && !isWatchlist
      ? roundTo(
          Number.isFinite(Number(position.unrealizedPnlPercent)) && position.costBasisNative > 0
            ? Number(position.unrealizedPnlPercent)
            : ((currentPrice - avgCost) / avgCost) * 100,
          2
        )
      : null;

  const realizedPnlUsd = toFiniteNumber(
    params.symbolSummary?.realizedPnlUsd ?? params.binanceBalance?.realizedPnlUsd,
    sells.reduce((s, t) => s + (t.pnlUsd ?? 0), 0)
  );
  const realizedPnlMad = toFiniteNumber(
    params.symbolSummary?.realizedPnlMad ?? params.binanceBalance?.realizedPnlMad,
    realizedPnlUsd * fxUsdToMad
  );
  const feesPaidUsd = toFiniteNumber(
    position.feesPaidUsd ?? params.binanceBalance?.feesPaidUsd ?? params.symbolSummary?.totalFeesUsd,
    trades.reduce((s, t) => s + t.feeUsd, 0)
  );
  const feesPaidMad = toFiniteNumber(position.feesPaidMad, feesPaidUsd * fxUsdToMad);
  const estimatedExitFeeUsd = toFiniteNumber(
    position.estimatedExitFeeUsd ?? params.binanceBalance?.estimatedExitFeeUsd,
    0
  );
  const feeDragPercent = toFiniteNumber(
    position.feeDragPercent ?? params.binanceBalance?.feeDragPercent ?? params.symbolSummary?.feeDragPercent,
    0
  );
  const netPnlAfterFeesUsd =
    position.netPnlAfterFeesUsd !== undefined && Number.isFinite(position.netPnlAfterFeesUsd)
      ? position.netPnlAfterFeesUsd
      : params.binanceBalance?.netPnlAfterFeesUsd !== undefined &&
        params.binanceBalance?.netPnlAfterFeesUsd !== null
      ? params.binanceBalance.netPnlAfterFeesUsd
      : !isWatchlist && avgCost
      ? unrealizedPnlUsd - feesPaidUsd - estimatedExitFeeUsd
      : null;
  const netPnlAfterFeesMad =
    position.netPnlAfterFeesMad !== undefined && Number.isFinite(position.netPnlAfterFeesMad)
      ? position.netPnlAfterFeesMad
      : netPnlAfterFeesUsd !== null
      ? netPnlAfterFeesUsd * fxUsdToMad
      : null;

  const holdingDays =
    toFinitePositive(position.holdingDays ?? params.binanceBalance?.holdingDays) ??
    (firstTradeDate && !isWatchlist ? Math.max(1, daysBetweenIso(firstTradeDate, todayIso)) : null);

  const spotQty = toFiniteNumber(params.binanceBalance?.spotTotal);
  const fundingQty = toFiniteNumber(params.binanceBalance?.fundingTotal);
  const earnQty = toFiniteNumber(params.binanceBalance?.earnTotal);
  const lockedQty = toFiniteNumber(params.binanceBalance?.locked);
  const unsettledQty = toFiniteNumber(params.unsettledBalance?.unsettledAmount);
  const unsettledUsd = toFiniteNumber(params.unsettledBalance?.unsettledUsd);
  const splitParts: string[] = [];
  if (spotQty > 0) splitParts.push(`Spot ${roundTo(spotQty, spotQty < 1 ? 4 : 2)}`);
  if (fundingQty > 0) splitParts.push(`Funding ${roundTo(fundingQty, fundingQty < 1 ? 4 : 2)}`);
  if (earnQty > 0) splitParts.push(`Earn ${roundTo(earnQty, earnQty < 1 ? 4 : 2)}`);
  if (lockedQty > 0) splitParts.push(`Locked ${roundTo(lockedQty, lockedQty < 1 ? 4 : 2)}`);
  if (unsettledQty > 0) splitParts.push(`Unsettled ${roundTo(unsettledQty, 4)}`);

  const annualDividendUsd = toFiniteNumber(
    params.binanceBalance?.annualDividendUsd,
    toFiniteNumber(position.annualDividendNative) * nativeToUsd
  );
  const dividendYieldPct = toFiniteNumber(
    position.dividendYieldPercent ?? params.binanceBalance?.dividendYieldPercent,
    0
  );
  const yieldOnCostPct =
    toFinitePositive(position.yieldOnCostPercent) ??
    (avgCost && avgCost > 0 && toFiniteNumber(position.annualDividendPerShare) > 0
      ? roundTo((toFiniteNumber(position.annualDividendPerShare) / avgCost) * 100, 2)
      : null);
  const accruedDividendUsd = toFiniteNumber(
    position.accruedDividendUsd ?? params.binanceBalance?.accruedDividendUsd,
    0
  );

  const change24hPct = toFiniteNumber(
    position.change24hPercent,
    params.binanceBalance?.change24hPercent ?? 0
  );

  // Deterministic concise callouts (max 3)
  const autoCallouts: string[] = [];
  if (openLimitOrders.length > 0) {
    const first = openLimitOrders[0];
    const priceTag = first.limitPrice ? ` @ ${formatCompactPriceForTag(first.limitPrice, currency)}` : '';
    const distTag = first.distPct !== null ? ` (${first.distPct > 0 ? '+' : ''}${first.distPct.toFixed(1)}%)` : '';
    autoCallouts.push(
      `${openLimitOrders.length} open ${first.side} ${first.orderType.toLowerCase()} order${
        openLimitOrders.length > 1 ? 's' : ''
      }${priceTag}${distTag}`
    );
  }
  if (unsettledUsd > 0.01) {
    autoCallouts.push(`$${unsettledUsd.toFixed(2)} unsettled Binance balance pending settlement`);
  }
  if (latestRsi14 !== null && (latestRsi14 >= 70 || latestRsi14 <= 30)) {
    autoCallouts.push(
      `RSI ${latestRsi14.toFixed(0)} (${rsiState.toLowerCase()})${
        drawdownFromHighPct !== null && drawdownFromHighPct <= -1
          ? ` · ${drawdownFromHighPct.toFixed(1)}% from ${period} high`
          : ''
      }`
    );
  } else if (distToTpPct !== null && distToTpPct <= 5 && distToTpPct >= -2) {
    autoCallouts.push(
      distToTpPct <= 0
        ? `Take-profit target reached (${formatCompactPriceForTag(takeProfit!, currency)})`
        : `${distToTpPct.toFixed(1)}% away from take-profit (${formatCompactPriceForTag(takeProfit!, currency)})`
    );
  } else if (distToSlPct !== null && distToSlPct >= -5) {
    autoCallouts.push(
      distToSlPct >= 0
        ? `Stop-loss level crossed (${formatCompactPriceForTag(stopLoss!, currency)})`
        : `${Math.abs(distToSlPct).toFixed(1)}% above stop-loss (${formatCompactPriceForTag(stopLoss!, currency)})`
    );
  } else if (isWatchlist && distToTargetPct !== null && distToTargetPct >= -5) {
    autoCallouts.push(
      distToTargetPct >= 0
        ? `At or below target buy (${formatCompactPriceForTag(targetBuy!, currency)})`
        : `${Math.abs(distToTargetPct).toFixed(1)}% above target buy`
    );
  } else if (feeDragPercent >= 1.5 && !isWatchlist) {
    autoCallouts.push(
      `Fee drag ${feeDragPercent.toFixed(2)}%${
        breakevenPrice ? ` · breakeven ${formatCompactPriceForTag(breakevenPrice, currency)}` : ''
      }`
    );
  } else if (!isWatchlist && distToAvgCostPct !== null && buys.length > 0) {
    autoCallouts.push(
      `${distToAvgCostPct >= 0 ? '+' : ''}${distToAvgCostPct.toFixed(1)}% vs avg cost · ${buys.length} buy${
        buys.length === 1 ? '' : 's'
      }${sells.length > 0 ? `, ${sells.length} sell${sells.length === 1 ? '' : 's'}` : ''}`
    );
  } else if (drawdownFromHighPct !== null && drawdownFromHighPct <= -10) {
    autoCallouts.push(`Trading ${drawdownFromHighPct.toFixed(1)}% below ${period} high`);
  }

  const isPositiveTone =
    effectiveMode === 'pct_from_cost'
      ? (distToAvgCostPct ?? 0) >= 0
      : (periodChangePct ?? change24hPct) >= 0;

  return {
    position,
    canonicalTicker,
    assetClass,
    isWatchlist,
    currency,
    source,
    mode,
    effectiveMode,
    period,
    dataQuality,
    dataQualityLabel,
    provider,
    totalBarsCount: fullBars.length,
    visibleBarsCount: points.length,
    latestBarDate: lastVisible?.date || null,
    currentPrice,
    avgCost,
    avgCostSource,
    breakevenPrice,
    distToAvgCostPct,
    distToBreakevenPct,
    periodChangeAbs,
    periodChangePct,
    change24hPct,
    high24h,
    low24h,
    range24hPct,
    periodHigh,
    periodLow,
    rangePeriodPct,
    drawdownFromHighPct,
    maxDrawdownInWindowPct: points.length >= 2 ? roundTo(maxDd, 2) : null,
    annualizedVolPct,
    latestSma20,
    latestSma50,
    latestSma200,
    latestRsi14,
    rsiState,
    trendState,
    macdState,
    bollingerPositionPct,
    shares,
    weightPct: toFiniteNumber(position.actualWeightPercent, params.binanceBalance?.portfolioWeightPercent ?? 0),
    marketValueUsd,
    marketValueMad,
    unrealizedPnlUsd,
    unrealizedPnlMad,
    unrealizedPnlPct,
    netPnlAfterFeesUsd,
    netPnlAfterFeesMad,
    realizedPnlUsd,
    realizedPnlMad,
    feesPaidUsd,
    feesPaidMad,
    estimatedExitFeeUsd,
    feeDragPercent,
    holdingDays,
    trades,
    events,
    buyCount: Math.max(buys.length, params.symbolSummary?.buyCount ?? 0),
    sellCount: Math.max(sells.length, params.symbolSummary?.sellCount ?? 0),
    totalFillsCount: trades.length,
    fillsInWindowCount,
    fillsBeforeWindowCount,
    unplottedFillsCount,
    avgBuyPrice,
    avgSellPrice,
    bestBuyPrice,
    highestBuyPrice,
    openLotsCount,
    firstTradeDate,
    lastTradeDate,
    targetBuy,
    takeProfit,
    stopLoss,
    distToTargetPct,
    distToTpPct,
    distToSlPct,
    hasPlan,
    openLimitOrders,
    walletSplit: {
      spot: spotQty,
      funding: fundingQty,
      earn: earnQty,
      locked: lockedQty,
      unsettledQty,
      unsettledUsd,
      label: splitParts.join(' · '),
      hasSplit: splitParts.length > 0 && isBinance,
    },
    dividendsCollectedUsd,
    annualDividendUsd,
    dividendYieldPct,
    yieldOnCostPct,
    accruedDividendUsd,
    points,
    referenceLevels,
    offScaleLevels,
    yDomain: [roundTo(yMin, 4), roundTo(yMax, 4)],
    isPositiveTone,
    autoCallouts: autoCallouts.slice(0, 3),
  };
}

export function buildComparisonSeries(params: {
  models: HoldingChartModel[];
  benchmarks?: Array<{ ticker: string; bars: DailyOhlcvBar[] }>;
  period: HoldingsChartPeriod;
}): ComparisonSeriesPoint[] {
  const seriesMap = new Map<string, Map<string, number>>();
  const allDatesSet = new Set<string>();

  for (const m of params.models) {
    if (m.points.length < 2) continue;
    const base = m.points[0].close;
    if (base <= 0) continue;
    const map = new Map<string, number>();
    for (const p of m.points) {
      map.set(p.date, roundTo((p.close / base) * 100, 2));
      allDatesSet.add(p.date);
    }
    seriesMap.set(m.canonicalTicker, map);
  }

  for (const bm of params.benchmarks || []) {
    const sliced = sliceBarsForPeriod(
      [...bm.bars].sort((a, b) => a.date.localeCompare(b.date)),
      params.period
    );
    if (sliced.length < 2 || sliced[0].close <= 0) continue;
    const base = sliced[0].close;
    const map = new Map<string, number>();
    for (const b of sliced) {
      map.set(b.date, roundTo((b.close / base) * 100, 2));
      allDatesSet.add(b.date);
    }
    seriesMap.set(bm.ticker, map);
  }

  const sortedDates = Array.from(allDatesSet).sort((a, b) => a.localeCompare(b));
  const lastKnown = new Map<string, number>();
  return sortedDates.map((date) => {
    const row: ComparisonSeriesPoint = {
      date,
      shortLabel: formatAxisDateShort(date),
    };
    for (const [ticker, map] of seriesMap.entries()) {
      const val = map.get(date);
      if (val !== undefined) {
        lastKnown.set(ticker, val);
        row[ticker] = val;
      } else {
        row[ticker] = lastKnown.has(ticker) ? lastKnown.get(ticker)! : null;
      }
    }
    return row;
  });
}

export function buildPortfolioQuantitativeBrief(params: {
  data: InvestmentsData;
  holdingModels: HoldingChartModel[];
  extraBinanceTrades?: BinancePersonalTrade[];
  asOf?: string;
}): SpexPortfolioQuantitativeBrief {
  const { data, holdingModels } = params;
  const usdToMad = data.rates?.USD_TO_MAD || 9.95;
  const eurToMad = data.rates?.EUR_TO_MAD || usdToMad * 1.087;
  const recon = data.capitalReconciliation;
  const fc = data.fundingConversion;
  const bn = data.binance;

  const activeModels = holdingModels
    .filter((m) => !m.isWatchlist && m.shares > 0)
    .sort((a, b) => b.marketValueMad - a.marketValueMad);

  const totalLiveValueMad = recon?.currentLiveValueMad ?? data.totalPortfolioValueMad ?? 0;
  const totalLiveValueUsd = recon?.currentLiveValueUsd ?? totalLiveValueMad / usdToMad;
  const netCapitalContributedMad =
    recon?.netCapitalContributedMad ?? data.netCapitalContributedMad ?? recon?.initialCapitalMad ?? 0;
  const netCapitalContributedUsd = netCapitalContributedMad / usdToMad;
  const netTotalReturnMad =
    data.netTotalReturnMad ?? recon?.netCapitalPnlMad ?? totalLiveValueMad - netCapitalContributedMad;
  const netTotalReturnUsd = netTotalReturnMad / usdToMad;
  const netTotalReturnPct =
    data.netTotalReturnPercent ??
    recon?.netCapitalPnlPercent ??
    (netCapitalContributedMad > 0 ? (netTotalReturnMad / netCapitalContributedMad) * 100 : 0);

  const p2pFxGapMad = recon?.p2pFxGapMad ?? fc?.p2pFxGapMad ?? 0;
  const p2pFxGapUsd = recon?.p2pFxGapUsd ?? fc?.p2pFxGapUsd ?? p2pFxGapMad / usdToMad;
  const p2pFxGapPct = fc?.p2pFxGapPercent ?? 0;
  const stablecoinGapUsd = recon?.stablecoinConversionGapUsd ?? fc?.stablecoinConversionGapUsd ?? 0;

  const tradingPnlExGapMad =
    recon?.tradingPnlExFundingGapMad !== undefined ? recon.tradingPnlExFundingGapMad : null;
  const tradingPnlExGapUsd =
    recon?.tradingPnlExFundingGapUsd !== undefined
      ? recon.tradingPnlExFundingGapUsd
      : tradingPnlExGapMad !== null
      ? tradingPnlExGapMad / usdToMad
      : null;
  const tradingPnlExGapPct =
    recon?.tradingPnlExFundingGapPercent !== undefined ? recon.tradingPnlExFundingGapPercent : null;

  const unrealizedPnlMad = data.openUnrealizedPnlMad ?? recon?.unrealizedPnlMad ?? data.totalUnrealizedPnlMad ?? 0;
  const unrealizedPnlUsd = unrealizedPnlMad / usdToMad;
  const realizedPnlMad = recon?.realizedPnlMad ?? data.totalRealizedPnlMad ?? 0;
  const realizedPnlUsd = realizedPnlMad / usdToMad;
  const totalFeesPaidMad = recon?.totalFeesPaidMad ?? data.totalFeesPaidMad ?? 0;
  const totalFeesPaidUsd = recon?.totalFeesPaidUsd ?? data.totalFeesPaidUsd ?? totalFeesPaidMad / usdToMad;
  const estimatedExitFeesUsd = recon?.estimatedExitFeesUsd ?? bn?.totalEstimatedExitFeesUsd ?? 0;
  const feeDragPctOfCapital =
    recon?.feeDragPercentOfCapital ??
    (netCapitalContributedMad > 0 ? (totalFeesPaidMad / netCapitalContributedMad) * 100 : 0);

  const investableCashMad = data.liveUninvestedCashMad ?? recon?.liveUninvestedCashMad ?? 0;
  const investableCashPct = totalLiveValueMad > 0 ? roundTo((investableCashMad / totalLiveValueMad) * 100, 1) : 0;
  const stocksValueMad =
    data.assetClassSummary?.totalStocksMad ?? recon?.liveInvestedEquitiesMad ?? 0;
  const stocksWeightPct =
    data.assetClassSummary?.totalStocksWeightPct ??
    (totalLiveValueMad > 0 ? roundTo((stocksValueMad / totalLiveValueMad) * 100, 1) : 0);
  const cryptoValueMad =
    data.assetClassSummary?.cryptoAndOtherMad ?? recon?.liveCryptoAndOtherMad ?? 0;
  const cryptoWeightPct =
    data.assetClassSummary?.cryptoAndOtherWeightPct ??
    (totalLiveValueMad > 0 ? roundTo((cryptoValueMad / totalLiveValueMad) * 100, 1) : 0);

  // Concentration (HHI on invested holdings)
  const totalInvestedMad = activeModels.reduce((s, m) => s + Math.max(0, m.marketValueMad), 0);
  const weights = activeModels.map((m) =>
    totalInvestedMad > 0 ? (Math.max(0, m.marketValueMad) / totalInvestedMad) * 100 : 0
  );
  const hhiIndex = Math.round(weights.reduce((s, w) => s + w * w, 0));
  const top1WeightPct = weights[0] ? roundTo(weights[0], 1) : 0;
  const top3WeightPct = roundTo(weights.slice(0, 3).reduce((s, w) => s + w, 0), 1);
  const concentrationLabel: SpexPortfolioQuantitativeBrief['concentrationLabel'] =
    activeModels.length === 0 || hhiIndex < 1500
      ? 'Diversified'
      : hhiIndex < 2500
      ? 'Moderate'
      : 'Concentrated';

  const breadth = {
    aboveCost: 0,
    belowCost: 0,
    atOrUnknownCost: 0,
    aboveSma50: 0,
    belowSma50: 0,
    rsiOverbought: 0,
    rsiOversold: 0,
    missingPlan: 0,
    estimatedBars: 0,
  };
  let bestPerformer: SpexPortfolioQuantitativeBrief['bestPerformer'] = null;
  let worstPerformer: SpexPortfolioQuantitativeBrief['worstPerformer'] = null;

  const holdings: SpexQuantitativeHoldingRow[] = activeModels.map((m, idx) => {
    const pct = m.distToAvgCostPct;
    if (pct === null) breadth.atOrUnknownCost++;
    else if (pct > 0.05) breadth.aboveCost++;
    else if (pct < -0.05) breadth.belowCost++;
    else breadth.atOrUnknownCost++;

    if (m.latestSma50 !== null && m.currentPrice > 0) {
      if (m.currentPrice >= m.latestSma50) breadth.aboveSma50++;
      else breadth.belowSma50++;
    }
    if (m.rsiState === 'Overbought') breadth.rsiOverbought++;
    if (m.rsiState === 'Oversold') breadth.rsiOversold++;
    if (!m.hasPlan) breadth.missingPlan++;
    if (m.dataQuality === 'estimated') breadth.estimatedBars++;

    if (pct !== null) {
      if (!bestPerformer || pct > bestPerformer.pct) {
        bestPerformer = { ticker: m.canonicalTicker, pct, pnlUsd: roundTo(m.unrealizedPnlUsd, 2) };
      }
      if (!worstPerformer || pct < worstPerformer.pct) {
        worstPerformer = { ticker: m.canonicalTicker, pct, pnlUsd: roundTo(m.unrealizedPnlUsd, 2) };
      }
    }

    return {
      ticker: m.canonicalTicker,
      companyName: m.position.companyName || m.canonicalTicker,
      assetClass: m.assetClass,
      source: m.source,
      currency: m.currency,
      shares: roundTo(m.shares, 6),
      weightPct: roundTo(weights[idx] ?? m.weightPct, 2),
      currentPrice: roundTo(m.currentPrice, m.currentPrice < 1 ? 4 : 2),
      avgCost: m.avgCost !== null ? roundTo(m.avgCost, m.avgCost < 1 ? 4 : 2) : null,
      avgCostSource: m.avgCostSource,
      breakevenPrice: m.breakevenPrice !== null ? roundTo(m.breakevenPrice, m.breakevenPrice < 1 ? 4 : 2) : null,
      distToAvgCostPct: m.distToAvgCostPct,
      distToBreakevenPct: m.distToBreakevenPct,
      marketValueUsd: roundTo(m.marketValueUsd, 2),
      marketValueMad: roundTo(m.marketValueMad, 2),
      unrealizedPnlUsd: roundTo(m.unrealizedPnlUsd, 2),
      unrealizedPnlMad: roundTo(m.unrealizedPnlMad, 2),
      unrealizedPnlPct: m.unrealizedPnlPct,
      netPnlAfterFeesUsd: m.netPnlAfterFeesUsd !== null ? roundTo(m.netPnlAfterFeesUsd, 2) : null,
      realizedPnlUsd: roundTo(m.realizedPnlUsd, 2),
      feesPaidUsd: roundTo(m.feesPaidUsd, 4),
      estimatedExitFeeUsd: roundTo(m.estimatedExitFeeUsd, 4),
      feeDragPercent: roundTo(m.feeDragPercent, 2),
      change24hPct: roundTo(m.change24hPct, 2),
      periodChangePct: m.periodChangePct,
      rsi14: m.latestRsi14,
      rsiState: m.rsiState,
      trendState: m.trendState,
      sma20: m.latestSma20 !== null ? roundTo(m.latestSma20, 2) : null,
      sma50: m.latestSma50 !== null ? roundTo(m.latestSma50, 2) : null,
      annualizedVolPct: m.annualizedVolPct,
      maxDrawdownPct: m.maxDrawdownInWindowPct,
      rangePositionPct: m.rangePeriodPct,
      buyCount: m.buyCount,
      sellCount: m.sellCount,
      avgBuyPrice: m.avgBuyPrice !== null ? roundTo(m.avgBuyPrice, 2) : null,
      avgSellPrice: m.avgSellPrice !== null ? roundTo(m.avgSellPrice, 2) : null,
      holdingDays: m.holdingDays,
      openOrdersCount: m.openLimitOrders.length,
      openOrdersSummary: m.openLimitOrders.map(
        (o) =>
          `${o.side} ${o.orderType} ${o.remainingQty} @ ${
            o.limitPrice ? formatCompactPriceForTag(o.limitPrice, m.currency) : 'MKT'
          }`
      ),
      targetBuy: m.targetBuy,
      takeProfit: m.takeProfit,
      stopLoss: m.stopLoss,
      hasPlan: m.hasPlan,
      dividendYieldPct: roundTo(m.dividendYieldPct, 2),
      annualDividendUsd: roundTo(m.annualDividendUsd, 2),
      walletSplitLabel: m.walletSplit.label,
      unsettledUsd: roundTo(m.walletSplit.unsettledUsd, 2),
      dataQuality: m.dataQuality,
      convictionThesis: m.position.convictionThesis ? m.position.convictionThesis.slice(0, 180) : null,
    };
  });

  // Deduplicate Binance trades for global count
  const combinedTrades = new Map<string, BinancePersonalTrade>();
  for (const t of [...(bn?.recentTrades || []), ...(params.extraBinanceTrades || [])]) {
    if (!t || t.tradeSource === 'BENCHMARK') continue;
    const key = t.externalId || `${t.orderIdStr || t.orderId}:${t.id}:${t.time}:${t.side}:${t.qty}`;
    combinedTrades.set(key, t);
  }
  const allBnTrades = Array.from(combinedTrades.values());
  let buyCount = 0;
  let sellCount = 0;
  let buyVolumeUsd = 0;
  let sellVolumeUsd = 0;
  for (const t of allBnTrades) {
    const vol = toFiniteNumber(t.quoteQtyUsd, toFiniteNumber(t.qty) * toFiniteNumber(t.price));
    if (t.side === 'BUY') {
      buyCount++;
      buyVolumeUsd += vol;
    } else {
      sellCount++;
      sellVolumeUsd += vol;
    }
  }

  const unsettledUsd = (bn?.unsettledBalances || []).reduce(
    (s, u) => s + toFiniteNumber(u.unsettledUsd),
    0
  );
  const unitemizedUsd = (bn?.unitemizedBalances || []).reduce(
    (s, u) => s + toFiniteNumber(u.valueUsd),
    0
  );
  const feedWarnings = (bn?.feedStatuses || [])
    .filter((f) => f.status === 'error' || f.status === 'partial' || f.status === 'unavailable')
    .slice(0, 6)
    .map((f) => `${f.label}: ${f.status}${f.note ? ` (${f.note})` : ''}`);

  const realBarCount = activeModels.filter(
    (m) => m.dataQuality === 'binance_klines' || m.dataQuality === 'eod_cached'
  ).length;
  const estCount = breadth.estimatedBars;
  const coverageParts: string[] = [];
  if (bn?.connected) {
    coverageParts.push(`Binance read-only connected (${allBnTrades.length} fills loaded)`);
  } else {
    coverageParts.push('Manual ledger only (Binance not connected)');
  }
  coverageParts.push(
    `${realBarCount}/${activeModels.length} holdings backed by exchange/EOD daily bars` +
      (estCount > 0 ? ` (${estCount} using anchored estimated reference bars)` : '')
  );
  if (fc?.hasAnyTrackedReceipt) {
    coverageParts.push(
      `${fc.matchedDepositCount}/${fc.totalDepositCount} deposits matched to P2P/funding receipts`
    );
  }
  coverageParts.push('Educational analytics only — not licensed financial advice.');

  return {
    asOf: params.asOf || new Date().toISOString(),
    usdToMad: roundTo(usdToMad, 4),
    eurToMad: roundTo(eurToMad, 4),
    totalLiveValueMad: roundTo(totalLiveValueMad, 2),
    totalLiveValueUsd: roundTo(totalLiveValueUsd, 2),
    netCapitalContributedMad: roundTo(netCapitalContributedMad, 2),
    netCapitalContributedUsd: roundTo(netCapitalContributedUsd, 2),
    netTotalReturnMad: roundTo(netTotalReturnMad, 2),
    netTotalReturnUsd: roundTo(netTotalReturnUsd, 2),
    netTotalReturnPct: roundTo(netTotalReturnPct, 2),
    p2pFxGapMad: roundTo(p2pFxGapMad, 2),
    p2pFxGapUsd: roundTo(p2pFxGapUsd, 2),
    p2pFxGapPct: roundTo(p2pFxGapPct, 2),
    stablecoinGapUsd: roundTo(stablecoinGapUsd, 2),
    tradingPnlExGapMad: tradingPnlExGapMad !== null ? roundTo(tradingPnlExGapMad, 2) : null,
    tradingPnlExGapUsd: tradingPnlExGapUsd !== null ? roundTo(tradingPnlExGapUsd, 2) : null,
    tradingPnlExGapPct: tradingPnlExGapPct !== null ? roundTo(tradingPnlExGapPct, 2) : null,
    unrealizedPnlMad: roundTo(unrealizedPnlMad, 2),
    unrealizedPnlUsd: roundTo(unrealizedPnlUsd, 2),
    realizedPnlMad: roundTo(realizedPnlMad, 2),
    realizedPnlUsd: roundTo(realizedPnlUsd, 2),
    totalFeesPaidMad: roundTo(totalFeesPaidMad, 2),
    totalFeesPaidUsd: roundTo(totalFeesPaidUsd, 4),
    estimatedExitFeesUsd: roundTo(estimatedExitFeesUsd, 4),
    feeDragPctOfCapital: roundTo(feeDragPctOfCapital, 2),
    dividendsCollectedMad: roundTo(data.totalDividendsCollectedMad || 0, 2),
    annualDividendMad: roundTo(data.annualPassiveIncomeMad || 0, 2),
    portfolioYieldPct: roundTo(data.portfolioYieldPercent || 0, 2),
    investableCashMad: roundTo(investableCashMad, 2),
    investableCashPct,
    stocksValueMad: roundTo(stocksValueMad, 2),
    stocksWeightPct,
    cryptoValueMad: roundTo(cryptoValueMad, 2),
    cryptoWeightPct,
    holdingsCount: activeModels.length,
    watchlistCount: (data.watchlistPositions || []).length,
    top1Ticker: activeModels[0]?.canonicalTicker || null,
    top1WeightPct,
    top3WeightPct,
    hhiIndex,
    concentrationLabel,
    breadth,
    bestPerformer,
    worstPerformer,
    binance: {
      connected: Boolean(bn?.connected),
      lastSyncedAt: bn?.lastSyncedAt || null,
      totalTradesCount: allBnTrades.length,
      buyCount,
      sellCount,
      buyVolumeUsd: roundTo(buyVolumeUsd, 2),
      sellVolumeUsd: roundTo(sellVolumeUsd, 2),
      openOrdersCount: (bn?.openEquityOrders || []).length,
      unsettledUsd: roundTo(unsettledUsd, 2),
      unitemizedUsd: roundTo(unitemizedUsd, 2),
      corporateActionsCount: (bn?.corporateActions || []).length,
      assetDividendsCount: (bn?.assetDividends || []).length,
      p2pOrderCount: (bn?.p2pOrders || []).length,
      spotUsd: roundTo(bn?.totalSpotValueUsd || 0, 2),
      fundingUsd: roundTo(bn?.totalFundingValueUsd || 0, 2),
      earnUsd: roundTo(bn?.totalEarnValueUsd || 0, 2),
      stablecoinReserveUsd: roundTo(bn?.stablecoinReserveUsd || 0, 2),
      lockedUsd: roundTo(bn?.lockedValueUsd || 0, 2),
      feedWarnings,
    },
    holdings,
    dataCoverageNote: coverageParts.join(' · '),
  };
}
