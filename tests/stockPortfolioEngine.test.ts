import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RECONCILIATION_CATEGORY,
  buildHonestPortfolioHistory,
  calculateBreakeven,
  calculatePositionSize,
  computeCapitalReconciliation,
  computeOrderJournalStats,
  computeRebalancePlan,
  computeTradePlanSignal,
  replayPositionFromOrders,
  simulateAverageDown,
  simulateTrimExit,
} from '../src/lib/stockPortfolioEngine.js';
import { computeFinancialState } from '../src/lib/financialEngine.js';
import { computePortfolioReturnMetrics } from '../src/lib/investmentIntelligence.js';

const RATES = { USD_TO_MAD: 10, EUR_TO_MAD: 11, USD_TO_EUR: 0.91 };
const EMPTY_BINANCE = {
  connected: false,
  linkedWalletId: null,
  totalCombinedValueMad: 0,
  stockEquityMad: 0,
  cryptoEquityMad: 0,
  stablecoinReserveMad: 0,
  totalTrackedCostBasisMad: 0,
  totalTrackedUnrealizedPnlMad: 0,
  totalRealizedPnlMad: 0,
  totalFeesPaidMad: 0,
  totalEstimatedExitFeesMad: 0,
  balancesCount: 0,
};

test('Capital reconciliation: deposit from bank into brokerage has 0 profit/loss and includes uninvested cash', () => {
  const res = computeCapitalReconciliation({
    wallets: [
      { id: 'bank-1', name: 'CIH Checking', type: 'Bank', initialBalance: 15000, currentLedgerBalanceMad: 12000 },
      { id: 'inv-1', name: 'Interactive Brokers', type: 'Investment', initialBalance: 0, currentLedgerBalanceMad: 3000 },
    ],
    transactions: [
      {
        id: 'tx-1',
        createdAt: '2026-12-01T10:00:00Z',
        type: 'Transfer',
        amount: 3000,
        walletId: 'bank-1',
        destinationWalletId: 'inv-1',
        category: '📈 Investments',
      },
    ],
    manualPositions: [],
    manualRealizedPnlMad: 0,
    manualDividendsCollectedMad: 0,
    binanceDividendsCollectedMad: 0,
    manualFeesPaidMad: 0,
    manualEstimatedExitFeesMad: 0,
    binance: EMPTY_BINANCE,
    rates: RATES,
  });

  assert.equal(res.netCapitalContributedMad, 3000);
  assert.equal(res.liveUninvestedCashMad, 3000);
  assert.equal(res.liveInvestedEquitiesMad, 0);
  assert.equal(res.totalPortfolioValueMad, 3000);
  assert.equal(res.snapshot.netCapitalPnlMad, 0);
  assert.equal(res.snapshot.netCapitalPnlPercent, 0);
  assert.equal(res.investmentWallets[0].isBinanceLinked, false);
  assert.equal(res.investmentWallets[0].uninvestedCashMad, 3000);
  assert.equal(res.bankFundingBreakdown.length, 1);
  assert.equal(res.bankFundingBreakdown[0].walletName, 'CIH Checking');
  assert.equal(res.bankFundingBreakdown[0].netContributedMad, 3000);
});

test('Capital reconciliation: manual stock purchase with Binance disconnected is NEVER double-counted', () => {
  // User deposited 3,000 MAD, bought 10 AAPL @ $20 (2,000 MAD). Cash left = 1,000 MAD. AAPL rises to $25 (2,500 MAD).
  const res = computeCapitalReconciliation({
    wallets: [
      { id: 'bank-1', name: 'CIH Checking', type: 'Bank', initialBalance: 15000, currentLedgerBalanceMad: 12000 },
      { id: 'inv-1', name: 'IBKR', type: 'Investment', initialBalance: 0, currentLedgerBalanceMad: 1000 },
    ],
    transactions: [
      { id: 't1', createdAt: '2026-12-01T10:00:00Z', type: 'Transfer', amount: 3000, walletId: 'bank-1', destinationWalletId: 'inv-1' },
      { id: 't2', createdAt: '2026-12-02T10:00:00Z', type: 'Expense', amount: 2000, walletId: 'inv-1', category: '📈 Investments' },
    ],
    manualPositions: [
      { id: 'p1', ticker: 'AAPL', walletId: 'inv-1', market: 'US', marketValueMad: 2500, costBasisMad: 2000, unrealizedPnlMad: 500, source: 'manual', sharesNum: 10 },
    ],
    manualRealizedPnlMad: 0,
    manualDividendsCollectedMad: 0,
    binanceDividendsCollectedMad: 0,
    manualFeesPaidMad: 2,
    manualEstimatedExitFeesMad: 2.5,
    binance: EMPTY_BINANCE,
    rates: RATES,
  });

  // 1,000 cash + 2,500 AAPL = 3,500 (NOT 1,000 + 5,000!)
  assert.equal(res.totalPortfolioValueMad, 3500);
  assert.equal(res.netCapitalContributedMad, 3000);
  assert.equal(res.snapshot.netCapitalPnlMad, 500);
  assert.equal(res.snapshot.unrealizedPnlMad, 500);
  assert.equal(res.snapshot.realizedPnlMad, 0);
  assert.equal(res.assetClassSummary.equitiesMad, 2500);
  assert.equal(res.assetClassSummary.investableCashMad, 1000);
});

test('Capital reconciliation: selling at a profit preserves Net Capital Contributed and shows real gain', () => {
  // User deposited 3,000 MAD, bought 2,000 MAD, sold ALL for 2,600 MAD (+600 realized profit). Brokerage cash = 3,600 MAD.
  const res = computeCapitalReconciliation({
    wallets: [
      { id: 'bank-1', name: 'CIH', type: 'Bank', initialBalance: 10000, currentLedgerBalanceMad: 7000 },
      { id: 'inv-1', name: 'IBKR', type: 'Investment', initialBalance: 0, currentLedgerBalanceMad: 3600 },
    ],
    transactions: [
      { id: 't1', createdAt: '2026-12-01T10:00:00Z', type: 'Transfer', amount: 3000, walletId: 'bank-1', destinationWalletId: 'inv-1' },
      { id: 't2', createdAt: '2026-12-02T10:00:00Z', type: 'Expense', amount: 2000, walletId: 'inv-1', category: '📈 Investments' },
      { id: 't3', createdAt: '2026-12-05T10:00:00Z', type: 'Income', amount: 2600, walletId: 'inv-1', category: 'Investment Returns & Capital Gains' },
    ],
    manualPositions: [],
    manualRealizedPnlMad: 600,
    manualDividendsCollectedMad: 0,
    binanceDividendsCollectedMad: 0,
    manualFeesPaidMad: 0,
    manualEstimatedExitFeesMad: 0,
    binance: EMPTY_BINANCE,
    rates: RATES,
  });

  assert.equal(res.netCapitalContributedMad, 3000);
  assert.equal(res.totalPortfolioValueMad, 3600);
  assert.equal(res.snapshot.netCapitalPnlMad, 600);
  assert.equal(res.snapshot.realizedPnlMad, 600);
  assert.equal(res.snapshot.netCapitalPnlPercent, 20);
});

test('Capital reconciliation: sell fees are not double-deducted and reconciliation adj is excluded from drift warning', () => {
  // Deposit 3000, buy 2@600 (1200), buy 1@630 + 10 fee (640), sell 1@660 - 5 fee (+655), dividend +50, recon +150
  // Cash = 3000 - 1200 - 640 + 655 + 50 + 150 = 2015. 2 shares @ 660 = 1320 (cost 1220, unrealized +100).
  // Realized P&L stored net of sell fee = (660 - 610) - 5 = 45. Total fees = 15 (10 buy + 5 sell).
  const res = computeCapitalReconciliation({
    wallets: [
      { id: 'bank-1', name: 'CIH', type: 'Bank', initialBalance: 15000, currentLedgerBalanceMad: 12000 },
      { id: 'inv-1', name: 'IBKR', type: 'Investment', initialBalance: 0, currentLedgerBalanceMad: 2015 },
    ],
    transactions: [
      { id: 't1', createdAt: '2026-12-15T10:00:00Z', type: 'Transfer', amount: 3000, walletId: 'bank-1', destinationWalletId: 'inv-1' },
      { id: 't2', createdAt: '2026-12-15T11:00:00Z', type: 'Income', amount: 150, walletId: 'inv-1', category: RECONCILIATION_CATEGORY },
    ],
    manualPositions: [
      { id: 'p1', ticker: 'ATW', walletId: 'inv-1', market: 'BVC', marketValueMad: 1320, costBasisMad: 1220, unrealizedPnlMad: 100, source: 'manual', sharesNum: 2 },
    ],
    manualRealizedPnlMad: 45,
    manualDividendsCollectedMad: 50,
    binanceDividendsCollectedMad: 0,
    manualFeesPaidMad: 15,
    manualSellFeesPaidMad: 5,
    manualEstimatedExitFeesMad: 0,
    binance: EMPTY_BINANCE,
    rates: RATES,
  });

  assert.equal(res.totalPortfolioValueMad, 3335);
  assert.equal(res.netCapitalContributedMad, 3000);
  assert.equal(res.snapshot.netCapitalPnlMad, 335);
  assert.equal(res.snapshot.realizedSellFeesMad, 5);
  assert.equal(res.snapshot.reconciliationAdjustmentsMad, 150);
  assert.equal(res.snapshot.fxAndFundingSpreadMad, 150);
  assert.equal(res.snapshot.unexplainedDriftMad, 0);
  assert.equal(res.snapshot.hasDriftWarning, false);
});

test('Capital reconciliation: reconciliation adjustment updates live cash without altering Net Capital Contributed or monthlyIncome', () => {
  const wallets = [
    { id: 'bank-1', name: 'CIH', type: 'Bank', initialBalance: 10000, currentLedgerBalanceMad: 7000 },
    { id: 'inv-1', name: 'IBKR', type: 'Investment', initialBalance: 500, currentLedgerBalanceMad: 3650 },
  ];
  const nowIso = '2026-12-10T12:00:00.000Z';
  const txs = [
    { id: 't1', createdAt: nowIso, type: 'Transfer', amount: 3000, walletId: 'bank-1', destinationWalletId: 'inv-1', category: '📈 Investments' },
    { id: 't2', createdAt: nowIso, type: 'Income', amount: 150, walletId: 'inv-1', category: RECONCILIATION_CATEGORY },
  ];

  const recon = computeCapitalReconciliation({
    wallets,
    transactions: txs,
    manualPositions: [],
    manualRealizedPnlMad: 0,
    manualDividendsCollectedMad: 0,
    binanceDividendsCollectedMad: 0,
    manualFeesPaidMad: 0,
    manualEstimatedExitFeesMad: 0,
    binance: EMPTY_BINANCE,
    rates: RATES,
  });

  // Opening 500 + deposit 3000 = 3500 (150 reconciliation is NOT counted as contributed capital)
  assert.equal(recon.netCapitalContributedMad, 3500);
  assert.equal(recon.totalPortfolioValueMad, 3650);
  assert.equal(recon.snapshot.reconciliationAdjustmentsMad, 150);
  assert.equal(recon.snapshot.netCapitalPnlMad, 150);

  // Also verify financialEngine ignores Portfolio Reconciliation in monthlyIncome & todaysIncome
  const fin = computeFinancialState({
    wallets: [
      { id: 'bank-1', name: 'CIH', type: 'Bank', isMain: true, initialBalance: 10000 },
      { id: 'inv-1', name: 'IBKR', type: 'Investment', initialBalance: 500 },
    ],
    transactions: txs.map((t) => ({ ...t, userId: 'u1', amount: String(t.amount) } as any)),
    payrolls: [],
    debts: [],
    budgets: [],
    now: new Date(nowIso),
  });
  assert.equal(fin.walletBalances['inv-1'], 3650);
  assert.equal(fin.monthlyIncome, 0);
  assert.equal(fin.monthlyDividendIncomeMad, 0);
  assert.equal(fin.safeToSpend, 7000);
});

test('Capital reconciliation: multi-wallet IBKR + connected Binance separates equities, tokenized stocks, cash, and crypto', () => {
  const res = computeCapitalReconciliation({
    wallets: [
      { id: 'bank-1', name: 'CIH', type: 'Bank', initialBalance: 20000, currentLedgerBalanceMad: 14000 },
      { id: 'ibkr', name: 'IBKR', type: 'Investment', initialBalance: 0, currentLedgerBalanceMad: 1000 },
      { id: 'bin', name: 'Binance Spot', type: 'Investment', initialBalance: 0, currentLedgerBalanceMad: 2000 },
    ],
    transactions: [
      { id: 't1', createdAt: '2026-12-01T10:00:00Z', type: 'Transfer', amount: 4000, walletId: 'bank-1', destinationWalletId: 'ibkr' },
      { id: 't2', createdAt: '2026-12-01T10:05:00Z', type: 'Transfer', amount: 2000, walletId: 'bank-1', destinationWalletId: 'bin' },
      { id: 't3', createdAt: '2026-12-02T10:00:00Z', type: 'Expense', amount: 3000, walletId: 'ibkr', category: '📈 Investments' },
    ],
    manualPositions: [
      { id: 'p1', ticker: 'VOO', walletId: 'ibkr', market: 'ETF', marketValueMad: 3200, costBasisMad: 3000, unrealizedPnlMad: 200, sharesNum: 0.6 },
    ],
    manualRealizedPnlMad: 0,
    manualDividendsCollectedMad: 0,
    binanceDividendsCollectedMad: 0,
    manualFeesPaidMad: 0,
    manualEstimatedExitFeesMad: 0,
    binance: {
      connected: true,
      linkedWalletId: 'bin',
      totalCombinedValueMad: 2300,
      stockEquityMad: 1200, // tokenized NVDA in Funding
      cryptoEquityMad: 600, // BTC
      stablecoinReserveMad: 500, // USDT
      totalTrackedCostBasisMad: 1700,
      totalTrackedUnrealizedPnlMad: 100,
      totalRealizedPnlMad: 200,
      totalFeesPaidMad: 5,
      totalEstimatedExitFeesMad: 2,
      balancesCount: 3,
    },
    rates: RATES,
  });

  // Net capital: 4000 + 2000 = 6000
  assert.equal(res.netCapitalContributedMad, 6000);
  // Live cash: IBKR 1000 + Binance 500 USDT = 1500
  assert.equal(res.liveUninvestedCashMad, 1500);
  // Live equities: VOO 3200 + Binance tokenized 1200 = 4400
  assert.equal(res.liveInvestedEquitiesMad, 4400);
  // Live crypto: 600
  assert.equal(res.liveCryptoAndOtherMad, 600);
  // Total = 6500 (+500 net return)
  assert.equal(res.totalPortfolioValueMad, 6500);
  assert.equal(res.snapshot.netCapitalPnlMad, 500);
  // Binance ledger gap: live 2300 vs recorded 2000 = +300
  const binWallet = res.investmentWallets.find((w) => w.walletId === 'bin')!;
  assert.equal(binWallet.reconciliationGapMad, 300);
  assert.equal(binWallet.isBinanceConnected, true);
  assert.equal(res.snapshot.hasDriftWarning, true);
});

test('Honest portfolio history uses real snapshots/flows without synthetic sine-wave points', () => {
  const hist = buildHonestPortfolioHistory({
    snapshots: [],
    capitalFlows: [
      {
        id: 'f1',
        createdAt: '2026-12-01T10:00:00Z',
        type: 'Transfer',
        direction: 'DEPOSIT_TO_INVESTMENT',
        amountMad: 3000,
        amountUsd: 300,
        sourceWalletId: 'b1',
        sourceWalletName: 'CIH',
        destinationWalletId: 'i1',
        destinationWalletName: 'IBKR',
        category: '📈 Investments',
        notes: 'Init',
      },
    ],
    openingCapitalMad: 0,
    currentValueMad: 3250,
    currentNetCapitalMad: 3000,
    totalFeesPaidMad: 3,
    totalDividendsCollectedMad: 0,
    usdToMad: 10,
    now: new Date('2026-12-10T12:00:00Z'),
  });
  assert.equal(hist.length, 2);
  assert.equal(hist[0].portfolioValueMad, 3000);
  assert.equal(hist[1].portfolioValueMad, 3250);
  assert.equal(hist[1].netPnlMad, 250);
});

test('Order replay computes weighted avg cost and reverts cleanly after deletion', () => {
  const replayed = replayPositionFromOrders([
    { action: 'BUY', shares: 2, pricePerShare: 100, executedAt: '2026-12-01T10:00:00Z' },
    { action: 'BUY', shares: 2, pricePerShare: 200, executedAt: '2026-12-02T10:00:00Z' },
    { action: 'SELL', shares: 1, pricePerShare: 220, executedAt: '2026-12-03T10:00:00Z' },
  ]);
  assert.equal(replayed.shares, 3);
  assert.equal(replayed.avgCostPerShare, 150);
  assert.equal(replayed.isWatchlistOnly, false);

  const afterDeletingBuy2 = replayPositionFromOrders([
    { action: 'BUY', shares: 2, pricePerShare: 100, executedAt: '2026-12-01T10:00:00Z' },
  ]);
  assert.equal(afterDeletingBuy2.shares, 2);
  assert.equal(afterDeletingBuy2.avgCostPerShare, 100);
});

test('Trade journal stats compute win rate, profit factor, and totals', () => {
  const stats = computeOrderJournalStats([
    { action: 'BUY', totalMadAmount: '2000', feeMad: 2, realizedPnlMad: '0' } as any,
    { action: 'SELL', totalMadAmount: '1200', feeMad: 1, realizedPnlMad: '300' } as any,
    { action: 'SELL', totalMadAmount: '900', feeMad: 1, realizedPnlMad: '-100' } as any,
    { action: 'DIVIDEND', totalMadAmount: '50', feeMad: 0, realizedPnlMad: '0' } as any,
  ]);
  assert.equal(stats.totalOrders, 4);
  assert.equal(stats.winRatePercent, 50);
  assert.equal(stats.profitFactor, 3);
  assert.equal(stats.avgWinMad, 300);
  assert.equal(stats.avgLossMad, -100);
  assert.equal(stats.totalDividendsMad, 50);
  assert.equal(stats.totalFeesPaidMad, 4);
});

test('Trade plan signals cover watchlist buy target, stop-loss, and take-profit', () => {
  const watchHit = computeTradePlanSignal({ ticker: 'MSFT', currentPriceNum: 390, isWatchlistOnly: true, targetPrice: 400 });
  assert.equal(watchHit.status, 'AT_BUY_TARGET');
  const stopHit = computeTradePlanSignal({ ticker: 'AAPL', currentPriceNum: 175, alertBelow: 180, alertAbove: 240 });
  assert.equal(stopHit.status, 'STOP_TRIGGERED');
  const tpHit = computeTradePlanSignal({ ticker: 'AAPL', currentPriceNum: 245, alertBelow: 180, alertAbove: 240 });
  assert.equal(tpHit.status, 'TAKE_PROFIT_HIT');
});

test('Trading helpers: Position Sizer, Average-Down, Trim/House-Money, Breakeven, Rebalancer', () => {
  const invalidSize = calculatePositionSize({
    accountEquityMad: 10000,
    riskPercent: 2,
    entryPrice: 100,
    stopLossPrice: 105,
    fxRateToMad: 10,
  });
  assert.equal(invalidSize.valid, false);

  const size = calculatePositionSize({
    accountEquityMad: 50000,
    riskPercent: 2, // 1,000 MAD risk
    entryPrice: 100,
    stopLossPrice: 90, // $10 = 100 MAD risk/sh
    targetPrice: 130, // $30 reward/sh -> ~3R
    fxRateToMad: 10,
    feeRate: 0,
    availableCashMad: 5000,
    safeToSpendMad: 10000,
  });
  assert.equal(size.valid, true);
  assert.equal(size.shares, 10);
  assert.equal(size.maxLossMad, 1000);
  assert.equal(size.riskRewardRatio, 3);
  assert.equal(size.exceedsCash, true);
  assert.equal(size.exceedsSafeToSpend, false);

  const avgDown = simulateAverageDown({
    currentShares: 10,
    currentAvgCost: 100,
    currentPrice: 80,
    buyPrice: 80,
    mode: 'shares',
    value: 10,
    totalPortfolioValueMad: 20000,
    fxRateToMad: 10,
    feeRate: 0,
  });
  assert.equal(avgDown.valid, true);
  assert.equal(avgDown.newTotalShares, 20);
  assert.equal(avgDown.newAvgCost, 90);
  assert.equal(avgDown.avgCostChangePercent, -10);

  const trim = simulateTrimExit({
    currentShares: 10,
    avgCost: 100,
    sellPrice: 250,
    mode: 'percent',
    value: 50,
    fxRateToMad: 10,
    feeRate: 0,
  });
  assert.equal(trim.valid, true);
  assert.equal(trim.sharesToSell, 5);
  assert.equal(trim.netProceedsMad, 12500);
  assert.equal(trim.realizedPnlMad, 7500);
  assert.equal(trim.isHouseMoney, true);

  const be = calculateBreakeven({
    entryPrice: 100,
    shares: 10,
    entryFeePercent: 0.1,
    exitFeePercent: 0.1,
    fxEntryRate: 10,
    fxExitRate: 10,
  });
  assert.equal(be.valid, true);
  assert.ok(be.breakevenPriceNative > 100.19 && be.breakevenPriceNative < 100.21);

  const reb = computeRebalancePlan({
    positions: [
      { id: '1', ticker: 'VOO', companyName: 'Vanguard S&P 500', currency: 'USD', currentPriceNum: 500, marketValueMad: 8000, targetWeightPct: 50 },
      { id: '2', ticker: 'AAPL', companyName: 'Apple', currency: 'USD', currentPriceNum: 200, marketValueMad: 2000, targetWeightPct: 50 },
    ],
    cashToDeployMad: 2000,
    mode: 'cash_only',
    rates: RATES,
  });
  // Projected 12,000 -> target 6,000 each. VOO is overweight (8k > 6k), AAPL underweight (2k < 6k). Cash-only puts all 2,000 into AAPL.
  const aapl = reb.rows.find((r) => r.ticker === 'AAPL')!;
  const voo = reb.rows.find((r) => r.ticker === 'VOO')!;
  assert.equal(aapl.deltaMad, 2000);
  assert.equal(aapl.action, 'BUY');
  assert.equal(voo.deltaMad, 0);
  assert.equal(voo.action, 'HOLD');
});

test('Capital reconciliation & history: internal DIRECT_ASSET_PURCHASE excluded, negative recon is signed, and XIRR excludes reconciliation/internal flows', () => {
  const recon = computeCapitalReconciliation({
    wallets: [
      { id: 'bank-1', name: 'CIH', type: 'Bank', initialBalance: 10000, currentLedgerBalanceMad: 5000 },
      { id: 'inv-1', name: 'IBKR', type: 'Investment', initialBalance: 0, currentLedgerBalanceMad: 1800 },
    ],
    transactions: [
      { id: 't1', createdAt: '2026-10-01T10:00:00Z', type: 'Transfer', amount: 3000, walletId: 'bank-1', destinationWalletId: 'inv-1' },
      // External direct buy paid from checking bank (2,000 MAD)
      { id: 't2', createdAt: '2026-10-05T10:00:00Z', type: 'Expense', amount: 2000, walletId: 'bank-1', category: '📈 Investments' },
      // Internal buy paid out of IBKR cash (1,000 MAD) — NOT new external capital
      { id: 't3', createdAt: '2026-10-10T10:00:00Z', type: 'Expense', amount: 1000, walletId: 'inv-1', category: '📈 Investments' },
      // Negative reconciliation adjustment (-200 MAD)
      { id: 't4', createdAt: '2026-10-15T10:00:00Z', type: 'Expense', amount: 200, walletId: 'inv-1', category: RECONCILIATION_CATEGORY },
    ],
    manualPositions: [
      { id: 'p1', ticker: 'AAPL', walletId: 'inv-1', market: 'US', marketValueMad: 3500, costBasisMad: 3000, unrealizedPnlMad: 500, sharesNum: 2 },
    ],
    manualRealizedPnlMad: 0,
    manualDividendsCollectedMad: 0,
    binanceDividendsCollectedMad: 0,
    manualFeesPaidMad: 0,
    manualEstimatedExitFeesMad: 0,
    binance: EMPTY_BINANCE,
    rates: RATES,
  });

  // externalDepositsMad (3000 transfer + 2000 direct external buy = 5000) ALREADY includes directExternalPurchasesMad
  assert.equal(recon.snapshot.directExternalPurchasesMad, 2000);
  assert.equal(recon.snapshot.externalDepositsMad, 5000);
  assert.equal(recon.netCapitalContributedMad, 5000);

  // Negative reconciliation adjustment is stored signed (-200) and marked isExternal: false
  const reconFlow = recon.walletCapitalFlows.find((f) => f.direction === 'RECONCILIATION_ADJUSTMENT')!;
  assert.equal(reconFlow.amountMad, -200);
  assert.equal(reconFlow.isExternal, false);

  // Internal buy marked isExternal: false
  const internalBuy = recon.walletCapitalFlows.find(
    (f) => f.direction === 'DIRECT_ASSET_PURCHASE' && f.sourceWalletId === 'inv-1'
  )!;
  assert.equal(internalBuy.isExternal, false);

  // History ignores internal buy when computing running capital (stays at 5000, not 6000)
  const hist = buildHonestPortfolioHistory({
    snapshots: [],
    capitalFlows: recon.walletCapitalFlows,
    openingCapitalMad: 0,
    currentValueMad: 5300,
    currentNetCapitalMad: 5000,
    totalFeesPaidMad: 0,
    totalDividendsCollectedMad: 0,
    usdToMad: 10,
    now: new Date('2026-12-16T12:00:00Z'),
    investmentWalletIds: ['inv-1'],
  });
  for (const pt of hist) {
    assert.ok(pt.initialCapitalMad <= 5000.01, `running capital must not double-count internal buy, got ${pt.initialCapitalMad}`);
  }

  // Exact prior-day weighted dailyReturnPercent and XIRR excluding internal/reconciliation flows
  const metrics = computePortfolioReturnMetrics({
    history: hist,
    positions: [
      { marketValueMad: 1100, change24hPercent: 10 } as any,
      { marketValueMad: 1000, change24hPercent: 0 } as any,
    ],
    orders: [],
    capitalFlows: recon.walletCapitalFlows,
    currentValueMad: 5300,
    netContributionsMad: 5000,
    totalCostBasisMad: 3000,
    totalReturnWithDividendsMad: 300,
  });
  // (2100 - 2000) / 2000 = 5.0%
  assert.ok(metrics.dailyReturnPercent !== null && Math.abs(metrics.dailyReturnPercent - 5) < 0.05);
  assert.ok(metrics.xirrPercent === null || metrics.xirrPercent > 0);
});
