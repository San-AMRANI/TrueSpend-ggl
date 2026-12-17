import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractBinanceC2cRows,
  parseBinanceC2cOrderRow,
  parseStablecoinConvertRow,
  reconcileP2pFundingFlows,
} from '../src/lib/p2pFundingEngine.js';
import {
  RECONCILIATION_CATEGORY,
  computeCapitalReconciliation,
} from '../src/lib/stockPortfolioEngine.js';
import {
  getTickerVisualFallback,
  isValidLogoSymbol,
  normalizeLogoSymbol,
} from '../src/lib/stockLogos.js';
import type {
  BinanceP2pOrderRecord,
  WalletCapitalFlowEntry,
} from '../src/types/index.js';

function approx(actual: number, expected: number, tol = 0.015, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${msg}: expected ~${expected}, got ${actual} (diff ${Math.abs(actual - expected)})`
  );
}

function makeFlow(overrides: Partial<WalletCapitalFlowEntry> & { id: string; amountMad: number; createdAt: string }): WalletCapitalFlowEntry {
  return {
    type: 'Transfer',
    direction: 'DEPOSIT_TO_INVESTMENT',
    amountUsd: Math.round((overrides.amountMad / 10.2) * 100) / 100,
    sourceWalletId: 'bank-cih',
    sourceWalletName: 'CIH Bank',
    destinationWalletId: 'inv-binance',
    destinationWalletName: 'Binance',
    category: '📈 Investments',
    notes: '',
    isExternal: true,
    ...overrides,
  };
}

function makeP2pOrder(overrides: Partial<BinanceP2pOrderRecord> & { orderNumber: string; fiatAmount: number; netCryptoAmount: number; createTime: number }): BinanceP2pOrderRecord {
  const cryptoAmount = overrides.cryptoAmount ?? overrides.netCryptoAmount;
  return {
    tradeType: 'BUY',
    asset: 'USDT',
    fiat: 'MAD',
    cryptoAmount,
    commission: 0,
    unitPrice: Math.round((overrides.fiatAmount / overrides.netCryptoAmount) * 10000) / 10000,
    orderStatus: 'COMPLETED',
    createdAt: new Date(overrides.createTime).toISOString(),
    payMethodName: 'CIH Bank',
    counterPartNickName: 'MerchantA',
    ...overrides,
  };
}

test('extractBinanceC2cRows unwraps all supported payload envelope shapes', () => {
  const row = { orderNumber: '1' };
  assert.deepEqual(extractBinanceC2cRows([row, null, 'bad']), [row]);
  assert.deepEqual(extractBinanceC2cRows({ data: [row] }), [row]);
  assert.deepEqual(extractBinanceC2cRows({ data: { data: [row] } }), [row]);
  assert.deepEqual(extractBinanceC2cRows({ data: { list: [row] } }), [row]);
  assert.deepEqual(extractBinanceC2cRows({ list: [row] }), [row]);
  assert.deepEqual(extractBinanceC2cRows(null), []);
  assert.deepEqual(extractBinanceC2cRows({}), []);
});

test('parseBinanceC2cOrderRow accepts COMPLETED orders, deducts BUY commission, and skips invalid/cancelled rows', () => {
  const ts = Date.parse('2026-12-14T18:00:00Z');
  const buy = parseBinanceC2cOrderRow({
    orderNumber: 'ORD-100',
    tradeType: 'BUY',
    asset: 'usdt',
    fiat: 'mad',
    amount: '93.00',
    commission: '0.14',
    totalPrice: '1000',
    orderStatus: 'COMPLETED',
    createTime: ts,
    payMethodName: 'CIH Bank',
  });
  assert.ok(buy);
  assert.equal(buy.asset, 'USDT');
  assert.equal(buy.fiat, 'MAD');
  assert.equal(buy.cryptoAmount, 93);
  assert.equal(buy.commission, 0.14);
  assert.equal(buy.netCryptoAmount, 92.86);
  approx(buy.unitPrice, 1000 / 93, 0.001, 'unitPrice fallback');

  const sell = parseBinanceC2cOrderRow({
    orderNumber: 'ORD-101',
    tradeType: 'SELL',
    asset: 'USDT',
    fiat: 'MAD',
    amount: '100',
    commission: '0.2',
    totalPrice: '1010',
    unitPrice: '10.10',
    orderStatus: 'COMPLETED',
    createTime: ts,
  });
  assert.ok(sell);
  assert.equal(sell.netCryptoAmount, 100);
  assert.equal(sell.unitPrice, 10.1);

  assert.equal(
    parseBinanceC2cOrderRow({ ...buy, orderStatus: 'CANCELLED', totalPrice: '1000', amount: '93' }),
    null
  );
  assert.equal(
    parseBinanceC2cOrderRow({ ...buy, orderStatus: 'EXPIRED', totalPrice: '1000', amount: '93' }),
    null
  );
  assert.equal(
    parseBinanceC2cOrderRow({ orderNumber: '', tradeType: 'BUY', asset: 'USDT', fiat: 'MAD', amount: '10', totalPrice: '100', orderStatus: 'COMPLETED', createTime: ts }),
    null
  );
  assert.equal(
    parseBinanceC2cOrderRow({ orderNumber: 'BAD', tradeType: 'BUY', asset: 'USDT', fiat: 'MAD', amount: '0', totalPrice: '100', orderStatus: 'COMPLETED', createTime: ts }),
    null
  );
});

test('parseStablecoinConvertRow calculates USDT<->USDC and EUR->USDT spreads and ignores invalid/non-SUCCESS rows', () => {
  const ts = Date.parse('2026-12-14T19:00:00Z');
  const spread = parseStablecoinConvertRow({
    orderId: 'C1',
    fromAsset: 'USDT',
    toAsset: 'USDC',
    fromAmount: '100',
    toAmount: '99.85',
    orderStatus: 'SUCCESS',
    createTime: ts,
  });
  assert.ok(spread);
  approx(spread.spreadUsd, -0.15, 0.0001, 'USDT->USDC spread');

  const zero = parseStablecoinConvertRow({
    orderId: 'C2',
    fromAsset: 'USDT',
    toAsset: 'FDUSD',
    fromAmount: '50',
    toAmount: '50',
    createTime: ts,
  });
  assert.ok(zero);
  assert.equal(zero.spreadUsd, 0);

  const eur = parseStablecoinConvertRow(
    {
      orderId: 'C3',
      fromAsset: 'EUR',
      toAsset: 'USDT',
      fromAmount: '100',
      toAmount: '109.5',
      orderStatus: 'SUCCESS',
      createTime: ts,
    },
    1.1
  );
  assert.ok(eur);
  approx(eur.spreadUsd, -0.5, 0.0001, 'EUR->USDT spread');

  assert.equal(
    parseStablecoinConvertRow({ orderId: 'C4', fromAsset: 'USDT', toAsset: 'USDC', fromAmount: '100', toAmount: '99.9', orderStatus: 'FAIL', createTime: ts }),
    null
  );
  assert.equal(
    parseStablecoinConvertRow({ orderId: 'C5', fromAsset: 'USDT', toAsset: 'USDT', fromAmount: '100', toAmount: '100', orderStatus: 'SUCCESS', createTime: ts }),
    null
  );
  assert.equal(
    parseStablecoinConvertRow({ orderId: 'C6', fromAsset: 'BTC', toAsset: 'USDT', fromAmount: '1', toAmount: '90000', orderStatus: 'SUCCESS', createTime: ts }),
    null
  );
});

test('reconcileP2pFundingFlows handles 300+500+500+1000=2300 MAD deposits, greedy matching, manual precedence, and dedupe', () => {
  const flows = [
    makeFlow({ id: 'tx-300', amountMad: 300, createdAt: '2026-12-01T10:00:00Z' }),
    makeFlow({ id: 'tx-500-a', amountMad: 500, createdAt: '2026-12-05T10:00:00Z' }),
    makeFlow({ id: 'tx-500-b', amountMad: 500, createdAt: '2026-12-10T14:00:00Z' }),
    makeFlow({ id: 'tx-1000', amountMad: 1000, createdAt: '2026-12-14T18:00:00Z' }),
  ];

  const p2pOrders: BinanceP2pOrderRecord[] = [
    // Two identical 500 MAD orders: must pair 1-to-1 by closest timestamp
    makeP2pOrder({ orderNumber: 'P2P-500-A', fiatAmount: 500, netCryptoAmount: 47.36, createTime: Date.parse('2026-12-05T10:15:00Z') }),
    makeP2pOrder({ orderNumber: 'P2P-500-B', fiatAmount: 500, netCryptoAmount: 47.44, createTime: Date.parse('2026-12-10T14:05:00Z') }),
    // Linked to manual receipt on tx-1000 (manual receipt overrides value and prevents appearing in unmatched)
    makeP2pOrder({ orderNumber: 'P2P-1000-LINKED', fiatAmount: 1000, netCryptoAmount: 92.17, createTime: Date.parse('2026-12-14T18:02:00Z') }),
    // Outside 72h window of tx-300 -> stays unmatched
    makeP2pOrder({ orderNumber: 'P2P-300-OLD', fiatAmount: 300, netCryptoAmount: 28.1, createTime: Date.parse('2026-11-20T10:00:00Z') }),
    // Fiat diff > 1 MAD from tx-300 -> stays unmatched
    makeP2pOrder({ orderNumber: 'P2P-305-DIFF', fiatAmount: 305, netCryptoAmount: 28.5, createTime: Date.parse('2026-12-01T10:05:00Z') }),
  ];

  const { flows: enriched, summary } = reconcileP2pFundingFlows({
    flows,
    p2pOrders,
    receipts: [
      {
        transactionId: 'tx-1000',
        channel: 'P2P',
        receivedAmount: 92.86,
        receivedAsset: 'USDT',
        spotUsdToMad: 10.2,
        externalOrderId: 'P2P-1000-LINKED',
      },
    ],
    stablecoinConversions: [
      {
        orderId: 'CONV-1',
        fromAsset: 'USDT',
        toAsset: 'USDC',
        fromAmount: 92.86,
        toAmount: 92.76,
        spreadUsd: -0.1,
        createTime: Date.parse('2026-12-14T18:20:00Z'),
        createdAt: '2026-12-14T18:20:00.000Z',
      },
      // Duplicate orderId must be ignored
      {
        orderId: 'CONV-1',
        fromAsset: 'USDT',
        toAsset: 'USDC',
        fromAmount: 92.86,
        toAmount: 92.76,
        spreadUsd: -0.1,
        createTime: Date.parse('2026-12-14T18:20:00Z'),
        createdAt: '2026-12-14T18:20:00.000Z',
      },
    ],
    rates: { USD_TO_MAD: 10.2, EUR_TO_MAD: 11.0 },
    binanceP2pAvailable: true,
  });

  // Original bank MAD amounts remain untouched
  assert.deepEqual(
    enriched.map((f) => f.amountMad),
    [300, 500, 500, 1000]
  );

  const byId = new Map(enriched.map((f) => [f.id, f]));
  assert.equal(byId.get('tx-300')?.fundingSource, 'spot_estimate');
  assert.equal(byId.get('tx-300')?.spotExpectedUsd, 29.41);
  assert.equal(byId.get('tx-300')?.actualReceivedAmount, null);

  assert.equal(byId.get('tx-500-a')?.fundingSource, 'binance_p2p');
  assert.equal(byId.get('tx-500-a')?.externalOrderId, 'P2P-500-A');
  assert.equal(byId.get('tx-500-a')?.actualReceivedAmount, 47.36);

  assert.equal(byId.get('tx-500-b')?.fundingSource, 'binance_p2p');
  assert.equal(byId.get('tx-500-b')?.externalOrderId, 'P2P-500-B');
  assert.equal(byId.get('tx-500-b')?.actualReceivedAmount, 47.44);

  assert.equal(byId.get('tx-1000')?.fundingSource, 'manual_receipt');
  assert.equal(byId.get('tx-1000')?.actualReceivedAmount, 92.86);
  assert.equal(byId.get('tx-1000')?.spotExpectedUsd, 98.04);
  assert.equal(byId.get('tx-1000')?.fxGapUsd, -5.18);
  assert.equal(byId.get('tx-1000')?.fxGapMad, -52.83);

  assert.equal(summary.totalDepositCount, 4);
  assert.equal(summary.matchedDepositCount, 3);
  assert.equal(summary.unmatchedDepositCount, 1);
  assert.equal(summary.totalBankDepositedMad, 2300);
  assert.equal(summary.matchedDepositedMad, 2000);
  assert.equal(summary.unmatchedDepositedMad, 300);
  assert.equal(summary.totalBankDepositedSpotUsd, 225.49);
  assert.equal(summary.matchedSpotExpectedUsd, 196.08);
  assert.equal(summary.matchedActualReceivedUsd, 187.66);
  assert.equal(summary.p2pFxGapUsd, -8.42);
  assert.equal(summary.p2pFxGapMad, -85.87);
  approx(summary.weightedEffectiveRateMadPerUsd!, 2000 / 187.66, 0.0002, 'weightedEffectiveRateMadPerUsd');
  approx(summary.ratePremiumMadPerUsd!, 2000 / 187.66 - 10.2, 0.0002, 'ratePremiumMadPerUsd');
  assert.equal(summary.estimatedTotalReceivedUsd, 217.07);
  assert.equal(summary.primaryReceivedAsset, 'USDT');

  assert.equal(summary.stablecoinConversionCount, 1);
  assert.equal(summary.stablecoinConversionGapUsd, -0.1);
  assert.equal(summary.totalConversionGapUsd, -8.52);

  // Linked order P2P-1000-LINKED must be excluded from unmatchedP2pOrders
  const unmatchedIds = summary.unmatchedP2pOrders.map((u) => u.order.orderNumber).sort();
  assert.deepEqual(unmatchedIds, ['P2P-300-OLD', 'P2P-305-DIFF']);
});

test('reconcileP2pFundingFlows tracks withdrawal FX gap sign and primaryReceivedAsset variants', () => {
  const none = reconcileP2pFundingFlows({
    flows: [makeFlow({ id: 'd0', amountMad: 100, createdAt: '2026-12-01T10:00:00Z' })],
    rates: { USD_TO_MAD: 10 },
  });
  assert.equal(none.summary.primaryReceivedAsset, null);

  const usdc = reconcileP2pFundingFlows({
    flows: [makeFlow({ id: 'd1', amountMad: 1000, createdAt: '2026-12-01T10:00:00Z' })],
    receipts: [{ transactionId: 'd1', channel: 'P2P', receivedAmount: 95, receivedAsset: 'USDC' }],
    rates: { USD_TO_MAD: 10 },
  });
  assert.equal(usdc.summary.primaryReceivedAsset, 'USDC');

  const mixedWithWithdrawals = reconcileP2pFundingFlows({
    flows: [
      makeFlow({ id: 'd1', amountMad: 1000, createdAt: '2026-12-01T10:00:00Z' }),
      makeFlow({ id: 'd2', amountMad: 1000, createdAt: '2026-12-02T10:00:00Z' }),
      // Sold 100 USDT and got 1040 MAD when spot is 10.00 -> +$4 (+40 MAD) favorable P2P exit
      makeFlow({
        id: 'w1',
        direction: 'WITHDRAWAL_TO_BANK',
        amountMad: 1040,
        createdAt: '2026-12-03T10:00:00Z',
        sourceWalletId: 'inv-binance',
        destinationWalletId: 'bank-cih',
      }),
      // Sold 50 USDT and got 490 MAD when spot is 10.00 -> -$1 (-10 MAD) unfavorable exit
      makeFlow({
        id: 'w2',
        direction: 'WITHDRAWAL_TO_BANK',
        amountMad: 490,
        createdAt: '2026-12-04T10:00:00Z',
        sourceWalletId: 'inv-binance',
        destinationWalletId: 'bank-cih',
      }),
    ],
    receipts: [
      { transactionId: 'd1', channel: 'P2P', receivedAmount: 95, receivedAsset: 'USDT' },
      { transactionId: 'd2', channel: 'P2P', receivedAmount: 96, receivedAsset: 'USDC' },
      { transactionId: 'w1', channel: 'P2P', receivedAmount: 100, receivedAsset: 'USDT' },
      { transactionId: 'w2', channel: 'P2P', receivedAmount: 50, receivedAsset: 'USDT' },
    ],
    rates: { USD_TO_MAD: 10 },
  });
  assert.equal(mixedWithWithdrawals.summary.primaryReceivedAsset, 'MIXED');
  assert.equal(mixedWithWithdrawals.summary.matchedWithdrawalCount, 2);
  assert.equal(mixedWithWithdrawals.summary.matchedWithdrawnMad, 1530);
  assert.equal(mixedWithWithdrawals.summary.matchedWithdrawnUsd, 150);
  assert.equal(mixedWithWithdrawals.summary.withdrawalFxGapUsd, 3);
  assert.equal(mixedWithWithdrawals.summary.withdrawalFxGapMad, 30);
  // Deposits gap = -5 + -4 = -9; withdrawals gap = +3; net = -6 USD (-60 MAD)
  assert.equal(mixedWithWithdrawals.summary.netFundingFxGapUsd, -6);
  assert.equal(mixedWithWithdrawals.summary.netFundingFxGapMad, -60);
});

test('computeCapitalReconciliation preserves exact Arrived USD across spot drift and suppresses P2P-explained cash gap warning', () => {
  const currentSpot = 9.95;
  const liveUsd = 92.86;
  const liveMad = liveUsd * currentSpot; // 923.957

  const res = computeCapitalReconciliation({
    wallets: [
      { id: 'bank-1', name: 'CIH Bank', type: 'Bank', initialBalance: 5000, currentLedgerBalanceMad: 4000 },
      { id: 'inv-bin', name: 'Binance', type: 'Investment', initialBalance: 0, currentLedgerBalanceMad: 1000 },
    ],
    transactions: [
      {
        id: 'tx-dep-1',
        createdAt: '2026-12-14T18:00:00Z',
        type: 'Transfer',
        amount: 1000,
        walletId: 'bank-1',
        destinationWalletId: 'inv-bin',
        category: '📈 Investments',
      },
    ],
    manualPositions: [],
    manualRealizedPnlMad: 0,
    manualDividendsCollectedMad: 0,
    binanceDividendsCollectedMad: 0,
    manualFeesPaidMad: 0,
    manualEstimatedExitFeesMad: 0,
    binance: {
      connected: true,
      linkedWalletId: 'inv-bin',
      totalCombinedValueMad: liveMad,
      stockEquityMad: 0,
      cryptoEquityMad: 0,
      stablecoinReserveMad: liveMad,
      totalTrackedCostBasisMad: 0,
      totalTrackedUnrealizedPnlMad: 0,
      totalRealizedPnlMad: 0,
      totalFeesPaidMad: 0,
      totalEstimatedExitFeesMad: 0,
      balancesCount: 1,
    },
    rates: { USD_TO_MAD: currentSpot, EUR_TO_MAD: 10.82 },
    fundingReceipts: [
      {
        transactionId: 'tx-dep-1',
        channel: 'P2P',
        receivedAmount: liveUsd,
        receivedAsset: 'USDT',
        spotUsdToMad: 10.2, // Historical spot at deposit time
      },
    ],
  });

  // Historical spot freeze must NOT inflate/deflate Arrived USD or fabricate trading P&L
  assert.equal(res.snapshot.netCapitalReceivedUsd, 92.86);
  approx(res.snapshot.netCapitalReceivedMad!, 923.96, 0.02, 'netCapitalReceivedMad');
  approx(res.snapshot.tradingPnlExFundingGapMad!, 0, 0.02, 'tradingPnlExFundingGapMad');
  approx(res.snapshot.unexplainedCashGapMad!, 0, 0.02, 'unexplainedCashGapMad');
  assert.equal(res.snapshot.hasDriftWarning, false);

  // Once the P2P gap is absorbed by a reconciliation adjustment, a new unexplained -150 MAD shortfall triggers the warning
  const reconAdj = 1000 - Math.round(liveMad * 100) / 100; // 76.04
  const resAfterNewGap = computeCapitalReconciliation({
    wallets: [
      { id: 'bank-1', name: 'CIH Bank', type: 'Bank', initialBalance: 5000, currentLedgerBalanceMad: 4000 },
      { id: 'inv-bin', name: 'Binance', type: 'Investment', initialBalance: 0, currentLedgerBalanceMad: 923.96 },
    ],
    transactions: [
      {
        id: 'tx-dep-1',
        createdAt: '2026-12-14T18:00:00Z',
        type: 'Transfer',
        amount: 1000,
        walletId: 'bank-1',
        destinationWalletId: 'inv-bin',
        category: '📈 Investments',
      },
      {
        id: 'tx-recon-1',
        createdAt: '2026-12-15T10:00:00Z',
        type: 'Expense',
        amount: reconAdj,
        walletId: 'inv-bin',
        category: RECONCILIATION_CATEGORY,
      },
    ],
    manualPositions: [],
    manualRealizedPnlMad: 0,
    manualDividendsCollectedMad: 0,
    binanceDividendsCollectedMad: 0,
    manualFeesPaidMad: 0,
    manualEstimatedExitFeesMad: 0,
    binance: {
      connected: true,
      linkedWalletId: 'inv-bin',
      totalCombinedValueMad: liveMad - 150,
      stockEquityMad: 0,
      cryptoEquityMad: 0,
      stablecoinReserveMad: liveMad - 150,
      totalTrackedCostBasisMad: 0,
      totalTrackedUnrealizedPnlMad: 0,
      totalRealizedPnlMad: 0,
      totalFeesPaidMad: 0,
      totalEstimatedExitFeesMad: 0,
      balancesCount: 1,
    },
    rates: { USD_TO_MAD: currentSpot, EUR_TO_MAD: 10.82 },
    fundingReceipts: [
      {
        transactionId: 'tx-dep-1',
        channel: 'P2P',
        receivedAmount: liveUsd,
        receivedAsset: 'USDT',
        spotUsdToMad: 10.2,
      },
    ],
  });

  approx(resAfterNewGap.snapshot.unexplainedCashGapMad!, -150, 0.05, 'new unexplainedCashGapMad');
  assert.equal(resAfterNewGap.snapshot.hasDriftWarning, true);
});

test('stockLogos normalizes symbols, validates safety, and builds visual fallbacks', () => {
  assert.equal(normalizeLogoSymbol('EQ_US_AAPL'), 'AAPL');
  assert.equal(normalizeLogoSymbol('EQ_AAPL'), 'AAPL');
  assert.equal(normalizeLogoSymbol('EQ_HK_700'), '0700.HK');
  assert.equal(normalizeLogoSymbol('EQ_HK_0700'), '0700.HK');
  assert.equal(normalizeLogoSymbol('LDUSDT'), 'USDT');
  assert.equal(normalizeLogoSymbol('LDBTC'), 'BTC');
  assert.equal(normalizeLogoSymbol('LDO'), 'LDO');
  assert.equal(normalizeLogoSymbol('BRK-B'), 'BRK.B');
  assert.equal(normalizeLogoSymbol('ATW.CS'), 'ATW');
  assert.equal(normalizeLogoSymbol('BETH'), 'ETH');
  assert.equal(normalizeLogoSymbol('$NVDA'), 'NVDA');
  assert.equal(normalizeLogoSymbol('NASDAQ:MSFT'), 'MSFT');
  assert.equal(normalizeLogoSymbol('AAPL/USD'), 'AAPL');

  assert.equal(isValidLogoSymbol('AAPL'), true);
  assert.equal(isValidLogoSymbol('0700.HK'), true);
  assert.equal(isValidLogoSymbol('BRK.B'), true);
  assert.equal(isValidLogoSymbol('..'), false);
  assert.equal(isValidLogoSymbol('A..B'), false);
  assert.equal(isValidLogoSymbol('AAPL/USD'), false);
  assert.equal(isValidLogoSymbol('AA PL'), false);
  assert.equal(isValidLogoSymbol('AAPL.'), false);
  assert.equal(isValidLogoSymbol('ABCDEFGHIJKLMNO'), false); // 15 chars

  const hk = getTickerVisualFallback('0700.HK', 'Tencent Holdings');
  assert.equal(hk.initials, 'TH');
  assert.equal(hk.isCrypto, false);

  const ldo = getTickerVisualFallback('LDO');
  assert.equal(ldo.symbol, 'LDO');
  assert.equal(ldo.isCrypto, true);

  const dash = getTickerVisualFallback('DASH', 'DoorDash');
  assert.equal(dash.isCrypto, false);

  const usdt = getTickerVisualFallback('USDT');
  assert.equal(usdt.isStablecoin, true);
  assert.equal(usdt.initials, 'USDT');
});
