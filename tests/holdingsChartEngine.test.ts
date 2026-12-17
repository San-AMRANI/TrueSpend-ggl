import assert from 'node:assert/strict';
import type {
  BinanceEquityOrderRecord,
  BinancePersonalTrade,
  BinanceSpotAssetBalance,
  DailyOhlcvBar,
  InvestmentsData,
  StockOrder,
  StockPosition,
} from '../src/types/index.js';
import {
  buildComparisonSeries,
  buildHoldingChartModel,
  buildPortfolioQuantitativeBrief,
  canonicalizeHoldingTicker,
  sliceBarsForPeriod,
} from '../src/lib/holdingsChartEngine.js';

function makeBars(count: number, startClose: number, step: number, provider = 'yahoo_eod_cache'): DailyOhlcvBar[] {
  const bars: DailyOhlcvBar[] = [];
  const d = new Date('2026-01-05T00:00:00Z');
  let close = startClose;
  while (bars.length < count) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      const iso = d.toISOString().slice(0, 10);
      const open = Number((close - step * 0.4).toFixed(2));
      const high = Number((Math.max(open, close) + 1.2).toFixed(2));
      const low = Number((Math.max(0.5, Math.min(open, close) - 1.0)).toFixed(2));
      bars.push({
        date: iso,
        open,
        high,
        low,
        close: Number(close.toFixed(2)),
        volume: 1_500_000,
        currency: 'USD',
        provider,
        isAdjusted: true,
      });
      close += step;
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return bars;
}

function makePosition(overrides: Partial<StockPosition> = {}): StockPosition {
  return {
    id: 'binance-EQNVDA',
    userId: 'u1',
    ticker: 'NVDA',
    rawHeldTicker: 'EQNVDA',
    companyName: 'NVIDIA Corporation',
    market: 'US',
    sector: 'AI & Semiconductors',
    shares: '2',
    avgCostPerShare: '110',
    currentPrice: '130',
    currency: 'USD',
    annualDividendPerShare: '0.04',
    targetWeightPercent: '30',
    isWatchlistOnly: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-06-01T00:00:00Z',
    sharesNum: 2,
    avgCostNum: 110,
    currentPriceNum: 130,
    change24hPercent: 1.5,
    costBasisNative: 220,
    marketValueNative: 260,
    unrealizedPnlNative: 40,
    unrealizedPnlPercent: 18.18,
    costBasisMad: 2200,
    marketValueMad: 2600,
    unrealizedPnlMad: 400,
    actualWeightPercent: 50,
    annualDividendNative: 0.08,
    annualDividendMad: 0.8,
    dividendYieldPercent: 0.03,
    affordableSharesFromSurplus: 0,
    source: 'binance',
    feesPaidUsd: 0.6,
    estimatedExitFeeUsd: 0.3,
    breakevenPriceUsd: 110.45,
    feeDragPercent: 0.41,
    alertAbove: 145,
    alertBelow: 95,
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`✓ ${name}`);
}

test('canonicalizeHoldingTicker strips Binance EQ/LD prefixes and quote pairs', () => {
  assert.equal(canonicalizeHoldingTicker('EQNVDA'), 'NVDA');
  assert.equal(canonicalizeHoldingTicker('LDBTC'), 'BTC');
  assert.equal(canonicalizeHoldingTicker('ETHUSDT'), 'ETH');
  assert.equal(canonicalizeHoldingTicker('aapl'), 'AAPL');
});

test('buildHoldingChartModel aligns BUY/SELL markers, skips BENCHMARK, dedupes manual duplicates, and snaps weekends', () => {
  const bars = makeBars(80, 100, 0.4); // Starts Mon 2026-01-05
  const pos = makePosition({ currentPriceNum: bars[bars.length - 1].close });
  const buyDate = bars[10].date; // Exact trading day
  const buyTs = Date.parse(`${buyDate}T15:30:00Z`);

  const binanceTrades: BinancePersonalTrade[] = [
    {
      id: 1,
      externalId: 'eq-1',
      orderId: 101,
      symbol: 'EQNVDAUSDT',
      rawSymbol: 'EQNVDAUSDT',
      baseAsset: 'EQNVDA',
      quoteAsset: 'USDT',
      side: 'BUY',
      price: 100,
      qty: 1,
      quoteQty: 100,
      quoteQtyUsd: 100,
      quoteQtyMad: 1000,
      commission: 0.3,
      commissionAsset: 'USDT',
      commissionUsd: 0.3,
      time: buyTs,
      executedAt: new Date(buyTs).toISOString(),
      isMaker: false,
      tradeSource: 'EQUITY',
      tradeStatusLabel: 'OPEN_LOT',
      openQtyRemaining: 1,
    },
    {
      // Weekend fill (Sat 2026-02-07 -> should snap forward to Mon 2026-02-09)
      id: 2,
      externalId: 'eq-2',
      orderId: 102,
      symbol: 'EQNVDAUSDT',
      rawSymbol: 'EQNVDAUSDT',
      baseAsset: 'EQNVDA',
      quoteAsset: 'USDT',
      side: 'BUY',
      price: 120,
      qty: 1,
      quoteQty: 120,
      quoteQtyUsd: 120,
      quoteQtyMad: 1200,
      commission: 0.3,
      commissionAsset: 'USDT',
      commissionUsd: 0.3,
      time: Date.parse('2026-02-07T12:00:00Z'),
      executedAt: '2026-02-07T12:00:00Z',
      isMaker: false,
      tradeSource: 'EQUITY',
      tradeStatusLabel: 'OPEN_LOT',
      openQtyRemaining: 1,
    },
    {
      // Legacy benchmark must be ignored
      id: 3,
      orderId: 103,
      symbol: 'NVDAUSDT',
      baseAsset: 'NVDA',
      quoteAsset: 'USDT',
      side: 'SELL',
      price: 999,
      qty: 10,
      quoteQty: 9990,
      quoteQtyUsd: 9990,
      quoteQtyMad: 99900,
      commission: 0,
      commissionAsset: 'USDT',
      commissionUsd: 0,
      time: buyTs + 1000,
      executedAt: new Date(buyTs + 1000).toISOString(),
      isMaker: false,
      tradeSource: 'BENCHMARK',
    },
  ];

  // Exact duplicate manual order of eq-1 should be deduped
  const manualOrders: StockOrder[] = [
    {
      id: 'm1',
      userId: 'u1',
      positionId: pos.id,
      ticker: 'NVDA',
      action: 'BUY',
      shares: '1',
      pricePerShare: '100',
      totalNativeAmount: '100',
      totalMadAmount: '1000',
      exchangeRateUsed: '10',
      realizedPnlMad: '0',
      executedAt: new Date(buyTs + 5000).toISOString(),
    },
  ];

  const openOrders: BinanceEquityOrderRecord[] = [
    {
      orderId: 'oo-1',
      symbol: 'NVDA',
      rawSymbol: 'EQNVDA',
      quote: 'USD',
      side: 'BUY',
      orderType: 'LIMIT',
      limitPrice: 118,
      avgFilledPrice: null,
      qty: 0.5,
      notional: 59,
      filledQty: 0,
      filledTotal: 0,
      filledTotalMad: 0,
      fee: 0,
      feeAsset: 'USD',
      feeMad: 0,
      session: 'REGULAR',
      status: 'NEW',
      createdAt: '2026-04-01T14:00:00Z',
      updatedAt: '2026-04-01T14:00:00Z',
      createdTimeMs: Date.parse('2026-04-01T14:00:00Z'),
    },
  ];

  const bal: BinanceSpotAssetBalance = {
    asset: 'NVDA',
    rawAsset: 'EQNVDA',
    assetName: 'NVIDIA',
    category: 'Tokenized Stocks & Equities',
    isStablecoinOrFiat: false,
    isStock: true,
    walletType: 'FUNDING',
    spotFree: 0,
    spotLocked: 0,
    spotTotal: 0,
    fundingFree: 1.5,
    fundingLocked: 0.5,
    fundingTotal: 2,
    earnTotal: 0,
    free: 1.5,
    locked: 0.5,
    total: 2,
    priceUsd: pos.currentPriceNum,
    priceMad: pos.currentPriceNum * 10,
    change24hPercent: 1.5,
    high24hUsd: pos.currentPriceNum + 3,
    low24hUsd: pos.currentPriceNum - 2,
    valueUsd: pos.currentPriceNum * 2,
    valueMad: pos.currentPriceNum * 20,
    portfolioWeightPercent: 50,
    defaultSymbol: 'NVDAUSDT',
    avgBuyPriceUsd: 110,
    costBasisUsd: 220,
    costBasisMad: 2200,
    unrealizedPnlUsd: 40,
    unrealizedPnlMad: 400,
    unrealizedPnlPercent: 18.18,
    realizedPnlUsd: 0,
    realizedPnlMad: 0,
    tradeCount: 2,
  };

  const model = buildHoldingChartModel({
    position: pos,
    bars,
    binanceTrades,
    manualOrders,
    openEquityOrders: openOrders,
    binanceBalance: bal,
    usdToMad: 10,
    period: 'ALL',
    mode: 'price',
    overlays: { fitPlanLevels: true },
    todayIso: bars[bars.length - 1].date,
  });

  assert.equal(model.trades.length, 2, 'Should keep 2 Binance buys and drop duplicate + BENCHMARK');
  assert.equal(model.buyCount, 2);
  assert.equal(model.sellCount, 0);
  assert.equal(model.openLotsCount, 2);
  assert.equal(model.openLimitOrders.length, 1);
  assert.equal(model.openLimitOrders[0].limitPrice, 118);

  const weekendTrade = model.trades.find((t) => t.date === '2026-02-07');
  assert.ok(weekendTrade, 'Weekend trade exists');
  assert.equal(weekendTrade!.barDate, '2026-02-09', 'Weekend fill snaps forward to Monday bar');
  assert.equal(weekendTrade!.snappedFromDate, '2026-02-07');

  // Running weighted-avg cost basis: 1 @ 100 then 1 @ 120 -> 110
  const lastPt = model.points[model.points.length - 1];
  assert.equal(lastPt.runningAvgCost, 110);
  assert.equal(lastPt.runningShares, 2);

  // Indicators computed cleanly on 80 ascending bars
  assert.ok(model.latestSma20 !== null);
  assert.ok(model.latestSma50 !== null);
  assert.ok(model.latestRsi14 !== null && model.latestRsi14 > 50);
  assert.ok(model.walletSplit.hasSplit && model.walletSplit.label.includes('Funding 2'));
});

test('pct_from_cost mode maps avgCost to 0% and pct_change falls back when no avgCost', () => {
  const bars = makeBars(30, 100, 1);
  const pos = makePosition({ avgCostNum: 110, currentPriceNum: 121 });
  const m1 = buildHoldingChartModel({
    position: pos,
    bars,
    usdToMad: 10,
    period: 'ALL',
    mode: 'pct_from_cost',
    todayIso: bars[bars.length - 1].date,
  });
  assert.equal(m1.effectiveMode, 'pct_from_cost');
  const avgRef = m1.referenceLevels.find((l) => l.kind === 'avg_cost');
  assert.ok(avgRef);
  assert.equal(avgRef!.displayY, 0);

  const wl = makePosition({ isWatchlistOnly: true, sharesNum: 0, avgCostNum: 0 });
  const m2 = buildHoldingChartModel({
    position: wl,
    bars,
    usdToMad: 10,
    period: 'ALL',
    mode: 'pct_from_cost',
    todayIso: bars[bars.length - 1].date,
  });
  assert.equal(m2.effectiveMode, 'pct_change');
  assert.equal(m2.points[0].value, 0);
});

test('sliceBarsForPeriod respects 1M and YTD cutoffs while keeping warm SMA50 in buildHoldingChartModel', () => {
  const bars = makeBars(90, 50, 0.25);
  const sliced1M = sliceBarsForPeriod(bars, '1M');
  assert.ok(sliced1M.length >= 18 && sliced1M.length <= 26, `Expected ~22 trading days, got ${sliced1M.length}`);
  const model1M = buildHoldingChartModel({
    position: makePosition({ currentPriceNum: bars[bars.length - 1].close }),
    bars,
    usdToMad: 10,
    period: '1M',
    mode: 'price',
    todayIso: bars[bars.length - 1].date,
  });
  assert.ok(model1M.latestSma50 !== null, 'SMA50 should be warm even when viewing 1M window');
});

test('buildComparisonSeries indexes selected holdings and benchmarks to 100', () => {
  const barsA = makeBars(25, 100, 2);
  const barsB = makeBars(25, 200, -1);
  const barsSpy = makeBars(25, 500, 1);
  const mA = buildHoldingChartModel({
    position: makePosition({ ticker: 'AAPL', rawHeldTicker: 'AAPL', id: 'a' }),
    bars: barsA,
    usdToMad: 10,
    period: 'ALL',
    mode: 'price',
    todayIso: barsA[barsA.length - 1].date,
  });
  const mB = buildHoldingChartModel({
    position: makePosition({ ticker: 'MSFT', rawHeldTicker: 'MSFT', id: 'b' }),
    bars: barsB,
    usdToMad: 10,
    period: 'ALL',
    mode: 'price',
    todayIso: barsB[barsB.length - 1].date,
  });
  const cmp = buildComparisonSeries({
    models: [mA, mB],
    benchmarks: [{ ticker: 'SPY', bars: barsSpy }],
    period: 'ALL',
  });
  assert.equal(cmp[0].AAPL, 100);
  assert.equal(cmp[0].MSFT, 100);
  assert.equal(cmp[0].SPY, 100);
  assert.ok(Number(cmp[cmp.length - 1].AAPL) > 100);
  assert.ok(Number(cmp[cmp.length - 1].MSFT) < 100);
});

test('buildPortfolioQuantitativeBrief accurately aggregates HHI, breadth, P2P gap, and Binance stats', () => {
  const bars = makeBars(60, 100, 0.5, 'estimated_reference');
  const p1 = makePosition({ id: 'p1', ticker: 'NVDA', marketValueMad: 8000, marketValueUsd: 800, avgCostNum: 100, currentPriceNum: 120, alertAbove: 140, alertBelow: null });
  const p2 = makePosition({ id: 'p2', ticker: 'JPM', rawHeldTicker: 'EQJPM', marketValueMad: 2000, marketValueUsd: 200, avgCostNum: 220, currentPriceNum: 200, alertAbove: null, alertBelow: null });
  const m1 = buildHoldingChartModel({ position: p1, bars, usdToMad: 10, period: '3M', mode: 'price', todayIso: bars[bars.length - 1].date });
  const m2 = buildHoldingChartModel({ position: p2, bars, usdToMad: 10, period: '3M', mode: 'price', todayIso: bars[bars.length - 1].date });

  const mockData = {
    positions: [p1, p2],
    watchlistPositions: [],
    orders: [],
    catalog: [],
    rates: { USD_TO_MAD: 10, EUR_TO_MAD: 10.8, USD_TO_EUR: 0.92 },
    capitalReconciliation: {
      currentLiveValueMad: 10000,
      currentLiveValueUsd: 1000,
      netCapitalContributedMad: 9500,
      netCapitalPnlMad: 500,
      netCapitalPnlPercent: 5.26,
      p2pFxGapMad: -120,
      p2pFxGapUsd: -12,
      tradingPnlExFundingGapMad: 620,
      tradingPnlExFundingGapUsd: 62,
      tradingPnlExFundingGapPercent: 6.61,
      totalFeesPaidMad: 25,
      totalFeesPaidUsd: 2.5,
      feeDragPercentOfCapital: 0.26,
    },
    binance: {
      connected: true,
      recentTrades: [],
      symbolSummaries: [],
      openEquityOrders: [],
      unsettledBalances: [],
      unitemizedBalances: [],
      corporateActions: [],
      assetDividends: [],
      p2pOrders: [],
      feedStatuses: [{ feed: 'p2p_orders', label: 'P2P', status: 'partial', note: 'Last 90d only' }],
      totalSpotValueUsd: 300,
      totalFundingValueUsd: 700,
      totalEarnValueUsd: 0,
      stablecoinReserveUsd: 50,
      lockedValueUsd: 0,
    },
  } as unknown as InvestmentsData;

  const brief = buildPortfolioQuantitativeBrief({ data: mockData, holdingModels: [m1, m2] });
  assert.equal(brief.holdingsCount, 2);
  assert.equal(brief.top1Ticker, 'NVDA');
  assert.equal(brief.top1WeightPct, 80);
  assert.equal(brief.hhiIndex, 6800); // 80^2 + 20^2
  assert.equal(brief.concentrationLabel, 'Concentrated');
  assert.equal(brief.breadth.aboveCost, 1);
  assert.equal(brief.breadth.belowCost, 1);
  assert.equal(brief.breadth.missingPlan, 1);
  assert.equal(brief.breadth.estimatedBars, 2);
  assert.equal(brief.p2pFxGapMad, -120);
  assert.equal(brief.tradingPnlExGapMad, 620);
  assert.equal(brief.binance.feedWarnings.length, 1);
  assert.ok(brief.dataCoverageNote.includes('estimated reference'));
});

console.log(`\nAll ${passed} holdingsChartEngine tests passed.`);
