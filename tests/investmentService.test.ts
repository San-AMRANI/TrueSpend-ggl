import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureDatabaseSchema, db, closeDatabase } from '../src/db/index.js';
import { users, wallets } from '../src/db/schema.js';
import { investmentService } from '../server/services/InvestmentService.js';
import { kpiService } from '../server/services/KpiService.js';

function approx(actual: number, expected: number, tolerance = 0.05, label = '') {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ~${expected}, got ${actual} (diff ${Math.abs(actual - expected)})`
  );
}

test('InvestmentService lifecycle: funding, manual pricing, orders, fees, replay delete, reconciliation & isolation', async () => {
  await ensureDatabaseSchema();

  const suffix = `inv-svc-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const [userA] = await db
    .insert(users)
    .values({
      uid: `${suffix}-a`,
      email: `${suffix}-a@example.com`,
      displayName: 'Investor A',
      status: 'active',
      role: 'user',
      experienceTier: 'advanced',
    })
    .returning();

  const [userB] = await db
    .insert(users)
    .values({
      uid: `${suffix}-b`,
      email: `${suffix}-b@example.com`,
      displayName: 'Investor B',
      status: 'active',
      role: 'user',
      experienceTier: 'advanced',
    })
    .returning();

  const [bankA] = await db
    .insert(wallets)
    .values({
      userId: userA.id,
      name: 'CIH Bank',
      type: 'Bank',
      isMain: true,
      initialBalance: '15000',
      currentBalance: '15000',
    })
    .returning();

  const [ibkrA] = await db
    .insert(wallets)
    .values({
      userId: userA.id,
      name: 'IBKR Brokerage',
      type: 'Investment',
      isMain: false,
      initialBalance: '0',
      currentBalance: '0',
    })
    .returning();

  const [ibkrB] = await db
    .insert(wallets)
    .values({
      userId: userB.id,
      name: 'User B Brokerage',
      type: 'Investment',
      isMain: false,
      initialBalance: '0',
      currentBalance: '0',
    })
    .returning();

  // 1. Fund IBKR from CIH Bank (3,000 MAD)
  const funded = await investmentService.logWalletCapitalTransfer(userA.id, {
    direction: 'deposit',
    bankWalletId: bankA.id,
    investmentWalletId: ibkrA.id,
    amountMad: 3000,
    notes: 'Initial equity deposit',
  });
  assert.equal(funded.success, true);
  assert.equal(funded.direction, 'deposit');

  const kpisAfterFund = await kpiService.getKpisForUser(userA);
  const bankAcc1 = kpisAfterFund.accounts.find((a) => a.id === bankA.id);
  const ibkrAcc1 = kpisAfterFund.accounts.find((a) => a.id === ibkrA.id);
  approx(Number(bankAcc1?.balance), 12000, 0.01, 'bank balance after deposit');
  approx(Number(ibkrAcc1?.balance), 3000, 0.01, 'ibkr balance after deposit');

  const dataAfterFund = await investmentService.getInvestmentsData(userA.id, { forceRefresh: false });
  approx(
    dataAfterFund.capitalReconciliation?.netCapitalContributedMad ?? -1,
    3000,
    0.01,
    'net capital after fund'
  );
  approx(dataAfterFund.totalPortfolioValueMad, 3000, 0.01, 'portfolio value after fund');
  approx(dataAfterFund.liveUninvestedCashMad ?? -1, 3000, 0.01, 'live cash after fund');
  approx(dataAfterFund.netTotalReturnMad ?? -1, 0, 0.01, 'net return after fund');

  // 2. Upsert BVC stock with explicit manual price + trade plan levels (must NOT double-count or overwrite manual price)
  // Use a MAD-denominated Casablanca ticker without Yahoo live feed so math is deterministic in MAD
  const createdPos = await investmentService.upsertStockPosition(userA.id, {
    ticker: 'ATW',
    companyName: 'Attijariwafa Bank',
    market: 'BVC',
    currency: 'MAD',
    shares: 2,
    avgCostPerShare: 600,
    currentPrice: 615,
    targetPrice: 590,
    alertBelow: 560,
    alertAbove: 700,
    targetWeightPercent: 40,
    walletId: ibkrA.id,
    syncWithWallet: true,
  });
  assert.ok((createdPos as any).id);
  const posId = (createdPos as any).id as string;
  assert.equal(Number((createdPos as any).currentPrice), 615);
  assert.equal(Number((createdPos as any).targetPrice), 590);
  assert.equal(Number((createdPos as any).alertBelow), 560);
  assert.equal(Number((createdPos as any).alertAbove), 700);

  const dataAfterBuy = await investmentService.getInvestmentsData(userA.id, { forceRefresh: false });
  const atw = dataAfterBuy.positions.find((p) => p.id === posId);
  assert.ok(atw, 'ATW position present');
  approx(atw!.sharesNum, 2, 0.0001, 'ATW shares');
  approx(atw!.avgCostNum, 600, 0.01, 'ATW avg cost');
  // If Yahoo didn't return a true live quote for ATW, manual 615 must be preserved over catalog reference
  if (atw!.freshnessState === 'MANUAL') {
    approx(atw!.currentPriceNum, 615, 0.01, 'ATW manual price preserved');
    // Cash = 3000 - 1200 = 1800, Equity = 2 * 615 = 1230 => Total = 3030 (NOT doubled!)
    approx(dataAfterBuy.liveUninvestedCashMad ?? -1, 1800, 0.01, 'cash after buy');
    approx(dataAfterBuy.totalPortfolioValueMad, 3030, 0.01, 'total portfolio not doubled');
    approx(dataAfterBuy.netTotalReturnMad ?? -1, 30, 0.01, 'net return matches unrealized gain');
  } else {
    // Even if Yahoo is live, total must equal 1800 cash + 2 * live price (never doubled)
    approx(dataAfterBuy.liveUninvestedCashMad ?? -1, 1800, 0.01, 'cash after buy (live)');
    approx(
      dataAfterBuy.totalPortfolioValueMad,
      1800 + 2 * atw!.currentPriceNum,
      0.05,
      'total portfolio equals cash + live equity'
    );
  }
  approx(
    dataAfterBuy.capitalReconciliation?.netCapitalContributedMad ?? -1,
    3000,
    0.01,
    'net capital unchanged after internal buy'
  );

  // 3. Execute BUY (1 sh @ 630 + 10 fee), SELL (1 sh @ 660 + 5 fee), and DIVIDEND (50 MAD)
  const buyRes = await investmentService.executeOrder(userA.id, {
    positionId: posId,
    action: 'BUY',
    shares: 1,
    pricePerShare: 630,
    feeNative: 10,
    walletId: ibkrA.id,
    syncWithWallet: true,
    notes: 'Add 1 share',
  });
  assert.equal(buyRes.success, true);

  // Avg cost is now (2*600 + 1*630)/3 = 610, shares = 3, cash = 1800 - 640 = 1160
  const sellRes = await investmentService.executeOrder(userA.id, {
    positionId: posId,
    action: 'SELL',
    shares: 1,
    pricePerShare: 660,
    feeNative: 5,
    walletId: ibkrA.id,
    syncWithWallet: true,
    notes: 'Trim 1 share',
  });
  assert.equal(sellRes.success, true);
  // Realized P&L = (660 - 610)*1 - 5 = 45 MAD; cash = 1160 + (660 - 5) = 1815
  approx(Number(sellRes.order.realizedPnlMad), 45, 0.01, 'sell net realized pnl after fee');

  const divRes = await investmentService.executeOrder(userA.id, {
    positionId: posId,
    action: 'DIVIDEND',
    totalNativeAmount: 50,
    walletId: ibkrA.id,
    syncWithWallet: true,
    notes: 'Annual dividend',
  });
  assert.equal(divRes.success, true);
  // Cash = 1815 + 50 = 1865

  const dataAfterOrders = await investmentService.getInvestmentsData(userA.id, { forceRefresh: false });
  approx(dataAfterOrders.liveUninvestedCashMad ?? -1, 1865, 0.01, 'cash after buy/sell/div');
  approx(dataAfterOrders.totalDividendsCollectedMad, 50, 0.01, 'dividends collected');
  approx(
    dataAfterOrders.capitalReconciliation?.netCapitalContributedMad ?? -1,
    3000,
    0.01,
    'net capital unchanged after orders'
  );
  approx(dataAfterOrders.journalStats?.totalFeesPaidMad ?? -1, 15, 0.01, 'journal total fees');
  approx(dataAfterOrders.journalStats?.totalRealizedPnlMad ?? -1, 45, 0.01, 'journal realized pnl');

  // 4. Delete the extra BUY order -> replays remaining orders (2 sh @ 600 BUY, 1 sh @ 660 SELL => 1 sh @ 600)
  await investmentService.deleteOrder(userA.id, buyRes.order.id);
  const dataAfterDelete = await investmentService.getInvestmentsData(userA.id, { forceRefresh: false });
  const atwAfterDelete = dataAfterDelete.positions.find((p) => p.id === posId);
  approx(atwAfterDelete!.sharesNum, 1, 0.0001, 'shares replayed after deleting buy');
  approx(atwAfterDelete!.avgCostNum, 600, 0.01, 'avg cost replayed after deleting buy');
  // Cash should recover the 640 MAD outflow => 1865 + 640 = 2505
  approx(dataAfterDelete.liveUninvestedCashMad ?? -1, 2505, 0.01, 'cash restored after deleteOrder');

  // 5. Reconcile IBKR cash by +150 MAD (2505 -> 2655) -> netCapitalContributed & safeToSpend & monthlyIncome stay untouched
  const kpisBeforeRecon = await kpiService.getKpisForUser(userA);
  const recon = await investmentService.reconcileWalletBalance(userA.id, {
    walletId: ibkrA.id,
    targetBalanceMad: 2655,
    notes: 'FX rounding alignment',
  });
  assert.equal(recon.success, true);
  approx(recon.deltaMad, 150, 0.01, 'reconciliation delta');

  const kpisAfterRecon = await kpiService.getKpisForUser(userA);
  approx(
    Number(kpisAfterRecon.monthlyIncome),
    Number(kpisBeforeRecon.monthlyIncome),
    0.01,
    'monthlyIncome unaffected by reconciliation'
  );
  approx(
    Number(kpisAfterRecon.safeToSpend),
    Number(kpisBeforeRecon.safeToSpend),
    0.01,
    'safeToSpend unaffected by reconciliation'
  );

  const dataAfterRecon = await investmentService.getInvestmentsData(userA.id, { forceRefresh: false });
  approx(
    dataAfterRecon.capitalReconciliation?.netCapitalContributedMad ?? -1,
    3000,
    0.01,
    'net capital unchanged after reconciliation'
  );
  approx(
    dataAfterRecon.capitalReconciliation?.reconciliationAdjustmentsMad ?? 0,
    150,
    0.01,
    'reconciliation adjustment tracked'
  );

  // 6. Cross-user isolation
  await assert.rejects(
    () =>
      investmentService.upsertStockPosition(userB.id, {
        ticker: 'MSFT',
        shares: 1,
        avgCostPerShare: 400,
        walletId: ibkrA.id,
        syncWithWallet: true,
      }),
    /not found/i
  );
  await assert.rejects(
    () => investmentService.updateStockPosition(userB.id, posId, { targetPrice: 100 }),
    /not found/i
  );
  await assert.rejects(
    () => investmentService.deleteStockPosition(userB.id, posId),
    /not found/i
  );
  await assert.rejects(
    () => investmentService.deleteOrder(userB.id, divRes.order.id),
    /not found/i
  );
  await assert.rejects(
    () =>
      investmentService.reconcileWalletBalance(userB.id, {
        walletId: ibkrA.id,
        targetBalanceMad: 99999,
      }),
    /not found/i
  );
  await assert.rejects(
    () =>
      investmentService.fundInvestmentWallet(userB.id, {
        sourceWalletId: bankA.id,
        destinationWalletId: ibkrB.id,
        amountMad: 500,
      }),
    /not found/i
  );
  // Reject reconciling a non-investment wallet
  await assert.rejects(
    () =>
      investmentService.reconcileWalletBalance(userA.id, {
        walletId: bankA.id,
        targetBalanceMad: 20000,
      }),
    /Only Investment wallets/i
  );

  await closeDatabase();
});
