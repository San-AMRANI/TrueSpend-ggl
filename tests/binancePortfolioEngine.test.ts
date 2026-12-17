import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateOrderFeesToExecutions,
  buildChunkedTimeWindows,
  buildUnifiedHistoryRows,
  computeAssetValuationPrice,
  computeItemized24hChange,
  computeManualOrderOpenLots,
  computeSymbolTradeAccounting,
  filterAndSummarizeUnifiedHistory,
  normalizeBinanceAssetSymbol,
  parseConvertTradeRow,
  parseEquityCorpActionRow,
  parseEquityOrderRow,
  parseEquityTradeRow,
  parseWalletBalanceRows,
  reconcileBinanceWallets,
  type RawNormalizedFill,
} from '../src/lib/binancePortfolioEngine.js';

function approx(actual: number, expected: number, tol = 1e-4, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg}: expected ~${expected}, got ${actual} (diff ${Math.abs(actual - expected)})`
  );
}

test('normalizeBinanceAssetSymbol handles EQ_HK_, EQ_, LD*, LDO, and natural EQ tickers', () => {
  const hk = normalizeBinanceAssetSymbol('EQ_HK_0700');
  assert.equal(hk.normalizedTicker, '0700.HK');
  assert.equal(hk.isEquityPrefixed, true);
  assert.equal(hk.marketHint, 'HK');

  const us = normalizeBinanceAssetSymbol('EQ_AAPL');
  assert.equal(us.normalizedTicker, 'AAPL');
  assert.equal(us.isEquityPrefixed, true);
  assert.equal(us.marketHint, 'US');

  const brk = normalizeBinanceAssetSymbol('EQ_BRK.B');
  assert.equal(brk.normalizedTicker, 'BRK-B');

  const earnBtc = normalizeBinanceAssetSymbol('LDBTC');
  assert.equal(earnBtc.normalizedTicker, 'BTC');
  assert.equal(earnBtc.isEarnReceipt, true);

  const ldo = normalizeBinanceAssetSymbol('LDO');
  assert.equal(ldo.normalizedTicker, 'LDO');
  assert.equal(ldo.isEarnReceipt, false);

  const eqt = normalizeBinanceAssetSymbol('EQT');
  assert.equal(eqt.normalizedTicker, 'EQT');
  assert.equal(eqt.isEquityPrefixed, false);
});

test('buildChunkedTimeWindows walks backwards and respects maxWindowMs and maxChunks', () => {
  const day = 24 * 60 * 60 * 1000;
  const end = Date.UTC(2026, 11, 16);
  const start = end - 90 * day;
  const windows = buildChunkedTimeWindows(start, end, 29 * day, 10);
  assert.equal(windows.length, 4);
  assert.equal(windows[0].endTime, end);
  assert.equal(windows[windows.length - 1].startTime, start);
  for (let i = 0; i < windows.length; i++) {
    assert.ok(windows[i].endTime - windows[i].startTime <= 29 * day);
    if (i > 0) {
      assert.equal(windows[i].endTime, windows[i - 1].startTime - 1);
    }
  }
  const capped = buildChunkedTimeWindows(start, end, 10 * day, 2);
  assert.equal(capped.length, 2);
  assert.equal(capped[0].endTime, end);
});

test('parseEquityOrderRow, parseEquityTradeRow, and allocateOrderFeesToExecutions pro-rate exact order fees', () => {
  const order = parseEquityOrderRow(
    {
      orderId: 'ord-100',
      symbol: 'EQ_AAPL',
      quote: 'USDC',
      side: 'BUY',
      orderType: 'LIMIT',
      limitPrice: '200',
      avgFilledPrice: '200',
      qty: '10',
      filledQty: '10',
      filledTotal: '2000',
      fee: '2.00',
      feeAsset: 'USDC',
      session: 'REGULAR',
      status: 'FILLED',
      createdAt: 1_700_000_000_000,
    },
    10
  )!;
  assert.ok(order);
  assert.equal(order.symbol, 'AAPL');
  assert.equal(order.fee, 2);

  const fillA = parseEquityTradeRow({
    executionId: 'ex-1',
    orderId: 'ord-100',
    symbol: 'EQ_AAPL',
    side: 'BUY',
    qty: '2.5',
    price: '200',
    total: '500',
    executionAt: 1_700_000_001_000,
  })!;
  const fillB = parseEquityTradeRow({
    executionId: 'ex-2',
    orderId: 'ord-100',
    symbol: 'EQ_AAPL',
    side: 'BUY',
    qty: '7.5',
    price: '200',
    total: '1500',
    executionAt: 1_700_000_002_000,
  })!;
  assert.equal(fillA.feeSource, 'unknown');

  const allocated = allocateOrderFeesToExecutions([fillA, fillB], [order]);
  approx(allocated[0].commissionUsd, 0.5, 1e-4, '25% share of $2 fee');
  approx(allocated[1].commissionUsd, 1.5, 1e-4, '75% share of $2 fee');
  assert.equal(allocated[0].feeSource, 'order_allocated');
  assert.equal(allocated[0].session, 'REGULAR');
  assert.equal(allocated[0].orderType, 'LIMIT');

  // Partial page: only fillA visible -> must divide by order.filledTotal (2000), not 500
  const partial = allocateOrderFeesToExecutions([fillA], [order]);
  approx(partial[0].commissionUsd, 0.5, 1e-4, 'partial page pro-rata');

  // Explicit $0 order fee stays $0 and marks order_allocated
  const zeroOrder = { ...order, orderId: 'ord-0', fee: 0 };
  const fillZ = parseEquityTradeRow({
    executionId: 'ex-z',
    orderId: 'ord-0',
    symbol: 'NVDA',
    side: 'BUY',
    qty: '1',
    price: '100',
    executionAt: 1_700_000_003_000,
  })!;
  const zeroAlloc = allocateOrderFeesToExecutions([fillZ], [zeroOrder]);
  assert.equal(zeroAlloc[0].commissionUsd, 0);
  assert.equal(zeroAlloc[0].feeSource, 'order_allocated');
});

test('parseEquityCorpActionRow parses CASH_DIVIDEND and STOCK_SPLIT accurately', () => {
  const div = parseEquityCorpActionRow(
    {
      id: 'ca-1',
      assetCode: 'EQ_AAPL',
      eventType: 'CASH_DIVIDEND',
      amount: '4.80',
      quoteAsset: 'USDC',
      dbModifyTime: 1_700_000_000_000,
    },
    10
  )!;
  assert.equal(div.normalizedTicker, 'AAPL');
  assert.equal(div.amountUsd, 4.8);
  assert.equal(div.amountMad, 48);

  const split = parseEquityCorpActionRow(
    {
      id: 'ca-2',
      assetCode: 'EQ_NVDA',
      eventType: 'STOCK_SPLIT',
      amount: '9',
      dbModifyTime: 1_700_000_000_000,
    },
    10,
    (sym) => (sym === 'NVDA' ? 120 : 0)
  )!;
  assert.equal(split.normalizedTicker, 'NVDA');
  assert.equal(split.amount, 9);
  assert.equal(split.amountUsd, 1080);
});

test('parseConvertTradeRow filters failed rows, skips stable-to-stable, handles SELL, 0 fee, and UUID IDs', () => {
  const failed = parseConvertTradeRow(
    { orderStatus: 'FAIL', fromAsset: 'USDT', toAsset: 'BTC', fromAmount: '100', toAmount: '0.001', createTime: 1_700_000_000_000 },
    () => 0
  );
  assert.equal(failed, null);

  const stableSwap = parseConvertTradeRow(
    { orderStatus: 'SUCCESS', fromAsset: 'USDT', toAsset: 'USDC', fromAmount: '500', toAmount: '500', createTime: 1_700_000_000_000 },
    () => 0
  );
  assert.equal(stableSwap, null);

  const sell = parseConvertTradeRow(
    {
      orderStatus: 'SUCCESS',
      quoteId: '550e8400-e29b-41d4-a716-446655440000',
      orderId: 'abc-order-uuid',
      fromAsset: 'SOL',
      toAsset: 'USDC',
      fromAmount: '2',
      toAmount: '400',
      createTime: 1_700_000_000_000,
    },
    () => 0
  )!;
  assert.equal(sell.side, 'SELL');
  assert.equal(sell.baseAsset, 'SOL');
  assert.equal(sell.quoteAsset, 'USDC');
  assert.equal(sell.qty, 2);
  assert.equal(sell.quoteQtyUsd, 400);
  assert.equal(sell.commission, 0);
  assert.equal(sell.commissionUsd, 0);
  assert.equal(sell.feeSource, 'none');
  assert.ok(Number.isSafeInteger(sell.id) && sell.id > 0);
  assert.equal(sell.externalId, 'convert:550e8400-e29b-41d4-a716-446655440000');
});

test('parseWalletBalanceRows respects requested USDT vs BTC quote asset', () => {
  const usdtRes = parseWalletBalanceRows(
    [
      { walletName: 'Spot', activate: true, balance: '1000' },
      { walletName: 'Funding', activate: true, balance: '500' },
    ],
    'USDT',
    100_000,
    10
  );
  assert.equal(usdtRes.officialWalletBalanceUsd, 1500);
  assert.equal(usdtRes.officialSpotWalletUsd, 1000);
  assert.equal(usdtRes.officialFundingWalletUsd, 500);

  const btcRes = parseWalletBalanceRows(
    [{ walletName: 'Spot', activate: true, balance: '0.02' }],
    'BTC',
    100_000,
    10
  );
  assert.equal(btcRes.officialWalletBalanceUsd, 2000);
});

test('reconcileBinanceWallets keeps USDC at $1.00 and emits separate unitemized residual rows', () => {
  const usdc = {
    spotTotal: 0,
    fundingTotal: 100,
    earnTotal: 0,
    priceUsd: 1,
    valueUsd: 100,
    total: 100,
  };
  const res = reconcileBinanceWallets(
    [usdc],
    [
      { walletName: 'Funding', activate: true, balanceUsd: 350, balanceMad: 3500 },
      { walletName: 'USDⓈ-M Futures', activate: true, balanceUsd: 50, balanceMad: 500 },
    ],
    10
  );
  assert.equal(usdc.priceUsd, 1, 'must never mutate asset unit price');
  assert.equal(usdc.valueUsd, 100, 'must never mutate asset value');
  assert.equal(res.unitemizedBalances.length, 2);
  const fundingGap = res.unitemizedBalances.find((u) => u.walletName === 'Funding')!;
  assert.equal(fundingGap.valueUsd, 250);
  assert.equal(res.totalUnitemizedUsd, 300);
});

test('computeAssetValuationPrice enforces precedence, uses btcValuationQty, and avoids fake 1.2% bands', () => {
  // EQ_ stock prefers external stock quote over colliding Spot crypto ticker
  const eq = computeAssetValuationPrice({
    rawAsset: 'EQ_SOL',
    normalizedTicker: 'SOL',
    isStock: true,
    isEquityPrefixed: true,
    usdToMad: 10,
    eurToUsd: 1.1,
    spotTicker: { symbol: 'SOLUSDT', priceUsd: 200, change24hPercent: 5, high24hUsd: 210, low24hUsd: 190 },
    externalStockQuote: { price: 12.5, change24hPercent: 1.2, currency: 'USD', source: 'yahoo_live' },
  });
  assert.equal(eq.priceSource, 'external_stock_quote');
  assert.equal(eq.priceUsd, 12.5);
  assert.equal(eq.high24hUsd, 12.5);
  assert.equal(eq.low24hUsd, 12.5);
  assert.equal(eq.freshnessState, 'LIVE');

  // Catalog reference is marked ESTIMATED, not LIVE
  const cat = computeAssetValuationPrice({
    rawAsset: 'EQ_AAPL',
    normalizedTicker: 'AAPL',
    isStock: true,
    isEquityPrefixed: true,
    usdToMad: 10,
    eurToUsd: 1.1,
    externalStockQuote: { price: 220, change24hPercent: 0, currency: 'USD', source: 'catalog_reference' },
  });
  assert.equal(cat.freshnessState, 'ESTIMATED');

  // btcValuation strictly divides by btcValuationQty (not Earn-inflated total)
  const btcVal = computeAssetValuationPrice({
    rawAsset: 'RARE',
    normalizedTicker: 'RARE',
    isStock: false,
    isEquityPrefixed: false,
    usdToMad: 10,
    eurToUsd: 1.1,
    btcValuation: 0.001, // $100
    btcValuationQty: 10, // spot qty only -> $10 each
    btcUsdtPrice: 100_000,
  });
  assert.equal(btcVal.priceSource, 'binance_btc_valuation');
  approx(btcVal.priceUsd, 10, 1e-4);
});

test('computeItemized24hChange ignores unpriced/unitemized and uses prior-day base', () => {
  // $110 now with +10% -> prev was $100 (+$10). $100 stablecoin -> prev $100. Total: $210 vs $200 = +5%.
  const res = computeItemized24hChange(
    [
      { valueUsd: 110, change24hPercent: 10, priceSource: 'binance_equity_quote', hasValid24hChange: true },
      { valueUsd: 100, change24hPercent: 0, priceSource: 'stablecoin_peg', hasValid24hChange: true },
      { valueUsd: 500, change24hPercent: 0, priceSource: 'binance_btc_valuation', hasValid24hChange: false },
    ],
    10
  );
  approx(res.change24hUsd, 10, 0.01);
  approx(res.change24hPercent, 5, 0.01);
  approx(res.pricedBaseUsd, 200, 0.01);
});

test('computeSymbolTradeAccounting: FIFO/WAC, base-asset fee without double-count, closed BUY lot, unmatched SELL, zero fake dividend', () => {
  const fills: RawNormalizedFill[] = [
    {
      externalId: 'b1',
      id: 1,
      orderId: 1,
      orderIdStr: '1',
      symbol: 'BTCUSDT',
      baseAsset: 'BTC',
      quoteAsset: 'USDT',
      side: 'BUY',
      price: 100,
      qty: 1,
      quoteQty: 100,
      quoteQtyUsd: 100,
      commission: 0.01,
      commissionAsset: 'BTC',
      commissionUsd: 1,
      feeSource: 'exact',
      time: 1_700_000_000_000,
      isMaker: false,
      tradeSource: 'SPOT',
    },
    {
      externalId: 's1',
      id: 2,
      orderId: 2,
      orderIdStr: '2',
      symbol: 'BTCUSDT',
      baseAsset: 'BTC',
      quoteAsset: 'USDT',
      side: 'SELL',
      price: 100,
      qty: 0.99,
      quoteQty: 99,
      quoteQtyUsd: 99,
      commission: 0,
      commissionAsset: 'USDT',
      commissionUsd: 0,
      feeSource: 'exact',
      time: 1_700_000_100_000,
      isMaker: false,
      tradeSource: 'SPOT',
    },
  ];

  const acc = computeSymbolTradeAccounting(fills, 150, 10, { dividendYieldPercent: 5 });
  assert.equal(acc.openQty, 0);
  // Spent $100, received $99 after 0.01 BTC fee -> exact -$1 realized (NOT -$2!)
  approx(acc.summary.realizedPnlUsd, -1, 1e-4, 'base-asset fee not double-counted');
  const buyTrade = acc.trades.find((t) => t.side === 'BUY')!;
  assert.equal(buyTrade.tradeStatusLabel, 'CLOSED_REALIZED');
  assert.equal(buyTrade.netTradePnlUsd, 0);
  assert.equal(buyTrade.estimatedExitFeeUsd, 0);
  assert.equal(buyTrade.accruedDividendUsd, 0);

  // Unmatched SELL marks hasKnownCostBasis = false
  const unmatched = computeSymbolTradeAccounting(
    [
      {
        ...fills[1],
        externalId: 's-orphan',
        qty: 2,
        quoteQty: 200,
        quoteQtyUsd: 200,
      },
    ],
    100,
    10
  );
  assert.equal(unmatched.trades[0].hasKnownCostBasis, false);
  assert.equal(unmatched.unmatchedSellQty, 2);
});

test('computeManualOrderOpenLots matches FIFO across BUY/SELL orders', () => {
  const lots = computeManualOrderOpenLots([
    { id: 'b1', positionId: 'p1', action: 'BUY', shares: '5', executedAt: '2026-01-01T00:00:00Z' },
    { id: 'b2', positionId: 'p1', action: 'BUY', shares: '5', executedAt: '2026-01-02T00:00:00Z' },
    { id: 's1', positionId: 'p1', action: 'SELL', shares: '7', executedAt: '2026-01-03T00:00:00Z' },
  ]);
  assert.equal(lots.get('b1')?.status, 'CLOSED_REALIZED');
  assert.equal(lots.get('b1')?.openQtyRemaining, 0);
  assert.equal(lots.get('b2')?.status, 'PARTIALLY_CLOSED');
  assert.equal(lots.get('b2')?.openQtyRemaining, 3);
  assert.equal(lots.get('s1')?.status, 'CLOSED_REALIZED');
});

test('buildUnifiedHistoryRows & filterAndSummarizeUnifiedHistory default to stocks, skip BENCHMARK, and count unknown-basis sells', () => {
  const now = Date.UTC(2026, 11, 16);
  const rows = buildUnifiedHistoryRows({
    binanceTrades: [
      {
        id: 1,
        orderId: 1,
        symbol: 'AAPL/USDC',
        rawSymbol: 'EQ_AAPL',
        baseAsset: 'AAPL',
        quoteAsset: 'USDC',
        side: 'BUY',
        price: 200,
        qty: 2,
        quoteQty: 400,
        quoteQtyUsd: 400,
        quoteQtyMad: 4000,
        commission: 0.4,
        commissionAsset: 'USDC',
        commissionUsd: 0.4,
        commissionMad: 4,
        feeSource: 'order_allocated',
        time: now - 2 * 86_400_000,
        executedAt: new Date(now - 2 * 86_400_000).toISOString(),
        isMaker: false,
        tradeSource: 'EQUITY',
        hasKnownCostBasis: true,
        tradeStatusLabel: 'OPEN_LOT',
        openQtyRemaining: 2,
      },
      {
        id: 2,
        orderId: 2,
        symbol: 'BTCUSDT',
        baseAsset: 'BTC',
        quoteAsset: 'USDT',
        side: 'SELL',
        price: 100_000,
        qty: 0.01,
        quoteQty: 1000,
        quoteQtyUsd: 1000,
        quoteQtyMad: 10_000,
        commission: 1,
        commissionAsset: 'USDT',
        commissionUsd: 1,
        commissionMad: 10,
        feeSource: 'exact',
        time: now - 86_400_000,
        executedAt: new Date(now - 86_400_000).toISOString(),
        isMaker: false,
        tradeSource: 'SPOT',
        hasKnownCostBasis: false,
        tradeStatusLabel: 'CLOSED_REALIZED',
      },
      {
        id: 3,
        orderId: 3,
        symbol: 'MSFT/USDC',
        baseAsset: 'MSFT',
        quoteAsset: 'USDC',
        side: 'BUY',
        price: 400,
        qty: 1,
        quoteQty: 400,
        quoteQtyUsd: 400,
        quoteQtyMad: 4000,
        commission: 0,
        commissionAsset: 'USDC',
        commissionUsd: 0,
        time: now,
        executedAt: new Date(now).toISOString(),
        isMaker: false,
        tradeSource: 'BENCHMARK',
      },
    ],
    manualOrders: [],
    usdToMad: 10,
    eurToMad: 11,
  });

  // BENCHMARK skipped
  assert.equal(rows.length, 2);

  const stocksOnly = filterAndSummarizeUnifiedHistory(rows, {
    assetFocus: 'stocks',
    source: 'all',
    side: 'ALL',
    search: '',
    days: 30,
    nowMs: now,
  });
  assert.equal(stocksOnly.filtered.length, 1);
  assert.equal(stocksOnly.filtered[0].ticker, 'AAPL');
  assert.equal(stocksOnly.summary.buyVolumeMad, 4000);
  assert.equal(stocksOnly.summary.totalFeesMad, 4);

  const all = filterAndSummarizeUnifiedHistory(rows, {
    assetFocus: 'all',
    source: 'all',
    side: 'ALL',
    search: '',
    days: 30,
    nowMs: now,
  });
  assert.equal(all.filtered.length, 2);
  assert.equal(all.summary.unknownBasisSellCount, 1);
  assert.equal(all.filtered.find((r) => r.ticker === 'BTC')?.pnlMad, null);
});
