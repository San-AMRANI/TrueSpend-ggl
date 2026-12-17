// Pure Stock Portfolio, Capital Reconciliation & Trading Helper Engine
// Zero side effects, no DOM/Node dependencies, compatible with strictNullChecks off.

import type {
  AssetClassSummary,
  BankFundingSummaryItem,
  BinanceP2pOrderRecord,
  BinanceStableConversionRecord,
  CapitalReconciliationSnapshot,
  FundingConversionSummary,
  InvestmentFundingReceipt,
  InvestmentWalletSummary,
  PortfolioHistoryPoint,
  StockOrder,
  StockPosition,
  TradeJournalStats,
  TradePlanSignal,
  WalletCapitalFlowEntry,
} from '../types/index.js';
import { classifyAssetClass } from './stockCategories.js';
import { reconcileP2pFundingFlows } from './p2pFundingEngine.js';

export const RECONCILIATION_CATEGORY = '⚖️ Portfolio Reconciliation';

export const INVESTMENT_CATEGORY_SET = new Set<string>([
  '📈 Investments',
  'Investments & Brokerage',
  'Investments',
  'Investment',
  'Stocks & Crypto',
  'Investment Funding',
  'Trading',
  'Crypto Purchase',
  'Investment Returns & Capital Gains',
  '📈 Investment Returns / Dividends',
]);

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function round4(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10000) / 10000;
}

export function isReconciliationCategory(category?: string | null): boolean {
  const clean = (category || '').trim().toLowerCase();
  return clean === '⚖️ portfolio reconciliation' || clean === 'portfolio reconciliation';
}

export interface FxRatesInput {
  USD_TO_MAD: number;
  EUR_TO_MAD: number;
  USD_TO_EUR?: number;
}

export function rateToMad(currency: string | undefined | null, rates: FxRatesInput): number {
  const c = (currency || 'USD').trim().toUpperCase();
  if (c === 'MAD') return 1;
  if (c === 'EUR') return rates.EUR_TO_MAD > 0 ? rates.EUR_TO_MAD : 10.82;
  return rates.USD_TO_MAD > 0 ? rates.USD_TO_MAD : 9.95;
}

export function convertToMad(
  amount: number,
  currency: string | undefined | null,
  rates: FxRatesInput
): number {
  if (!Number.isFinite(amount)) return 0;
  return amount * rateToMad(currency, rates);
}

// ============================================================================
// 1. CAPITAL & LIVE-BALANCE RECONCILIATION
// ============================================================================

export interface ReconciliationWalletInput {
  id: string;
  name: string;
  type: string;
  currency?: string | null;
  institutionName?: string | null;
  initialBalance: number;
  currentLedgerBalanceMad: number;
}

export interface ReconciliationTransactionInput {
  id: string;
  createdAt: string | Date | null;
  type: string;
  amount: number;
  walletId?: string | null;
  destinationWalletId?: string | null;
  sourceWallet?: string | null;
  category?: string | null;
  notes?: string | null;
}

export interface ReconciliationPositionInput {
  id: string;
  ticker: string;
  walletId?: string | null;
  market?: string | null;
  sector?: string | null;
  marketValueMad: number;
  costBasisMad: number;
  unrealizedPnlMad: number;
  source?: 'manual' | 'binance';
  isWatchlistOnly?: boolean;
  sharesNum?: number;
}

export interface ReconciliationBinanceInput {
  connected: boolean;
  linkedWalletId: string | null;
  totalCombinedValueMad: number;
  stockEquityMad: number;
  cryptoEquityMad: number;
  stablecoinReserveMad: number;
  totalTrackedCostBasisMad: number;
  totalTrackedUnrealizedPnlMad: number;
  totalRealizedPnlMad: number;
  totalFeesPaidMad: number;
  totalEstimatedExitFeesMad: number;
  balancesCount: number;
}

export interface CapitalReconciliationInput {
  wallets: ReconciliationWalletInput[];
  transactions: ReconciliationTransactionInput[];
  manualPositions: ReconciliationPositionInput[];
  manualRealizedPnlMad: number;
  manualDividendsCollectedMad: number;
  binanceDividendsCollectedMad: number;
  manualFeesPaidMad: number;
  manualSellFeesPaidMad?: number;
  manualEstimatedExitFeesMad: number;
  binance: ReconciliationBinanceInput;
  rates: FxRatesInput;
  fundingReceipts?: InvestmentFundingReceipt[];
  p2pOrders?: BinanceP2pOrderRecord[];
  stablecoinConversions?: BinanceStableConversionRecord[];
  binanceP2pAvailable?: boolean;
}

export interface CapitalReconciliationResult {
  snapshot: CapitalReconciliationSnapshot;
  investmentWallets: InvestmentWalletSummary[];
  walletCapitalFlows: WalletCapitalFlowEntry[];
  fundingConversion: FundingConversionSummary;
  bankFundingBreakdown: BankFundingSummaryItem[];
  assetClassSummary: AssetClassSummary;
  totalPortfolioValueMad: number;
  totalPortfolioValueUsd: number;
  netCapitalContributedMad: number;
  liveUninvestedCashMad: number;
  liveInvestedEquitiesMad: number;
  liveCryptoAndOtherMad: number;
  trackedOpenUnrealizedPnlMad: number;
  trackedOpenCostBasisMad: number;
}

export function isManualPositionEquity(pos: {
  ticker: string;
  market?: string | null;
  sector?: string | null;
}): boolean {
  const m = (pos.market || '').toUpperCase();
  if (m === 'CRYPTO') return false;
  const cls = classifyAssetClass({
    ticker: pos.ticker,
    market: pos.market,
    sector: pos.sector,
  });
  return cls === 'STOCK';
}

export function computeCapitalReconciliation(
  input: CapitalReconciliationInput
): CapitalReconciliationResult {
  const usdToMad = input.rates.USD_TO_MAD > 0 ? input.rates.USD_TO_MAD : 9.95;
  const walletById = new Map<string, ReconciliationWalletInput>();
  for (const w of input.wallets) {
    walletById.set(w.id, w);
  }

  const invWallets = input.wallets.filter((w) => (w.type || '').toLowerCase() === 'investment');
  const invWalletIds = new Set(invWallets.map((w) => w.id));

  // Only link Binance to an Investment wallet when Binance is ACTUALLY connected,
  // or if a wallet is explicitly named Binance/Crypto.
  let binanceWalletId: string | null = null;
  if (input.binance.connected) {
    if (input.binance.linkedWalletId && invWalletIds.has(input.binance.linkedWalletId)) {
      binanceWalletId = input.binance.linkedWalletId;
    } else {
      const named =
        invWallets.find((w) => w.name.toLowerCase().includes('binance')) ||
        invWallets.find((w) => w.name.toLowerCase().includes('crypto')) ||
        invWallets[0];
      binanceWalletId = named ? named.id : null;
    }
  } else {
    const named = invWallets.find((w) => w.name.toLowerCase().includes('binance'));
    binanceWalletId = named ? named.id : null;
  }

  let openingCapitalMad = 0;
  let externalDepositsMad = 0;
  let externalWithdrawalsMad = 0;
  let directExternalPurchasesMad = 0;
  let directExternalProceedsMad = 0;
  let totalReconciliationAdjustmentsMad = 0;

  const depositsByInvWallet: Record<string, number> = {};
  const withdrawalsByInvWallet: Record<string, number> = {};
  const reconciliationsByInvWallet: Record<string, number> = {};
  const bankFundingMap = new Map<
    string,
    { walletId: string | null; walletName: string; depositedMad: number; withdrawnMad: number; directBuysMad: number }
  >();

  const ensureBankBucket = (id: string | null, name: string) => {
    const key = id || `name:${name.toLowerCase()}`;
    let existing = bankFundingMap.get(key);
    if (!existing) {
      existing = { walletId: id, walletName: name, depositedMad: 0, withdrawnMad: 0, directBuysMad: 0 };
      bankFundingMap.set(key, existing);
    }
    return existing;
  };

  for (const w of invWallets) {
    const initBal = Number.isFinite(w.initialBalance) ? w.initialBalance : 0;
    openingCapitalMad += initBal;
    depositsByInvWallet[w.id] = 0;
    withdrawalsByInvWallet[w.id] = 0;
    reconciliationsByInvWallet[w.id] = 0;
  }

  const walletCapitalFlows: WalletCapitalFlowEntry[] = [];

  for (const tx of input.transactions) {
    const amt = Number.isFinite(tx.amount) ? tx.amount : 0;
    if (amt <= 0) continue;

    const srcId = tx.walletId || null;
    const dstId = tx.destinationWalletId || null;
    const srcWallet = srcId ? walletById.get(srcId) || null : null;
    const dstWallet = dstId ? walletById.get(dstId) || null : null;
    const srcIsInv = Boolean(srcId && invWalletIds.has(srcId));
    const dstIsInv = Boolean(dstId && invWalletIds.has(dstId));
    const category = tx.category || '';
    const isRecon = isReconciliationCategory(category);
    const isInvCat = INVESTMENT_CATEGORY_SET.has(category);
    const createdIso = tx.createdAt
      ? new Date(tx.createdAt).toISOString()
      : new Date().toISOString();

    if (isRecon && srcIsInv && srcId) {
      const signed = tx.type === 'Expense' ? -amt : amt;
      reconciliationsByInvWallet[srcId] = (reconciliationsByInvWallet[srcId] || 0) + signed;
      totalReconciliationAdjustmentsMad += signed;
      walletCapitalFlows.push({
        id: tx.id,
        createdAt: createdIso,
        type: tx.type === 'Expense' ? 'Expense' : 'Income',
        direction: 'RECONCILIATION_ADJUSTMENT',
        amountMad: round2(signed),
        amountUsd: round2(signed / usdToMad),
        sourceWalletId: srcId,
        sourceWalletName: srcWallet ? srcWallet.name : 'Investment Account',
        destinationWalletId: null,
        destinationWalletName: null,
        category: RECONCILIATION_CATEGORY,
        notes: tx.notes || 'Live balance reconciliation adjustment',
        isExternal: false,
      });
      continue;
    }

    if (tx.type === 'Transfer' && dstIsInv && dstId && !srcIsInv) {
      externalDepositsMad += amt;
      depositsByInvWallet[dstId] = (depositsByInvWallet[dstId] || 0) + amt;
      const bankName = srcWallet ? srcWallet.name : tx.sourceWallet || 'Bank Account';
      ensureBankBucket(srcId, bankName).depositedMad += amt;
      walletCapitalFlows.push({
        id: tx.id,
        createdAt: createdIso,
        type: 'Transfer',
        direction: 'DEPOSIT_TO_INVESTMENT',
        amountMad: round2(amt),
        amountUsd: round2(amt / usdToMad),
        sourceWalletId: srcId,
        sourceWalletName: bankName,
        destinationWalletId: dstId,
        destinationWalletName: dstWallet ? dstWallet.name : 'Investment Account',
        category: category || '📈 Investments',
        notes: tx.notes || `Capital deposit to ${dstWallet ? dstWallet.name : 'Investment Account'}`,
        isExternal: true,
      });
    } else if (tx.type === 'Transfer' && srcIsInv && srcId && !dstIsInv) {
      externalWithdrawalsMad += amt;
      withdrawalsByInvWallet[srcId] = (withdrawalsByInvWallet[srcId] || 0) + amt;
      const bankName = dstWallet ? dstWallet.name : 'Bank Account';
      ensureBankBucket(dstId, bankName).withdrawnMad += amt;
      walletCapitalFlows.push({
        id: tx.id,
        createdAt: createdIso,
        type: 'Transfer',
        direction: 'WITHDRAWAL_TO_BANK',
        amountMad: round2(amt),
        amountUsd: round2(amt / usdToMad),
        sourceWalletId: srcId,
        sourceWalletName: srcWallet ? srcWallet.name : 'Investment Account',
        destinationWalletId: dstId,
        destinationWalletName: bankName,
        category: category || '🔄 Transfer',
        notes: tx.notes || `Capital withdrawal to ${bankName}`,
        isExternal: true,
      });
    } else if (tx.type === 'Transfer' && srcIsInv && dstIsInv && srcId && dstId && srcId !== dstId) {
      // Internal movement between two investment wallets — neutral to total Net Capital Contributed
      withdrawalsByInvWallet[srcId] = (withdrawalsByInvWallet[srcId] || 0) + amt;
      depositsByInvWallet[dstId] = (depositsByInvWallet[dstId] || 0) + amt;
      walletCapitalFlows.push({
        id: tx.id,
        createdAt: createdIso,
        type: 'Transfer',
        direction: 'INTERNAL_INVESTMENT_TRANSFER',
        amountMad: round2(amt),
        amountUsd: round2(amt / usdToMad),
        sourceWalletId: srcId,
        sourceWalletName: srcWallet ? srcWallet.name : 'Investment Account',
        destinationWalletId: dstId,
        destinationWalletName: dstWallet ? dstWallet.name : 'Investment Account',
        category: category || '🔄 Transfer',
        notes: tx.notes || 'Internal brokerage transfer',
        isExternal: false,
      });
    } else if (tx.type === 'Expense' && (isInvCat || srcIsInv)) {
      if (!srcIsInv) {
        directExternalPurchasesMad += amt;
        const bankName = srcWallet ? srcWallet.name : tx.sourceWallet || 'Bank Account';
        ensureBankBucket(srcId, bankName).directBuysMad += amt;
      }
      walletCapitalFlows.push({
        id: tx.id,
        createdAt: createdIso,
        type: 'Expense',
        direction: 'DIRECT_ASSET_PURCHASE',
        amountMad: round2(amt),
        amountUsd: round2(amt / usdToMad),
        sourceWalletId: srcId,
        sourceWalletName: srcWallet ? srcWallet.name : tx.sourceWallet || 'Account',
        destinationWalletId: null,
        destinationWalletName: null,
        category: category || '📈 Investments',
        notes: tx.notes || 'Asset purchase',
        isExternal: !srcIsInv,
      });
    } else if (tx.type === 'Income' && (isInvCat || srcIsInv)) {
      if (!srcIsInv) {
        // Sell proceeds or dividend paid straight out to a Bank/Cash wallet leaves the investment pool
        directExternalProceedsMad += amt;
        const bankName = srcWallet ? srcWallet.name : tx.sourceWallet || 'Bank Account';
        ensureBankBucket(srcId, bankName).withdrawnMad += amt;
      }
      walletCapitalFlows.push({
        id: tx.id,
        createdAt: createdIso,
        type: 'Income',
        direction: 'DIVIDEND_OR_YIELD',
        amountMad: round2(amt),
        amountUsd: round2(amt / usdToMad),
        sourceWalletId: srcId,
        sourceWalletName: srcWallet ? srcWallet.name : 'Investment Account',
        destinationWalletId: null,
        destinationWalletName: null,
        category: category || '📈 Investment Returns / Dividends',
        notes: tx.notes || 'Investment return or dividend',
        isExternal: !srcIsInv,
      });
    }
  }

  walletCapitalFlows.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  // Active manual positions (excluding watchlist)
  const activeManual = input.manualPositions.filter(
    (p) => !p.isWatchlistOnly && (p.sharesNum === undefined || p.sharesNum > 0) && p.source !== 'binance'
  );

  let manualEquitiesValueMad = 0;
  let manualCryptoValueMad = 0;
  let manualCostBasisMad = 0;
  let manualUnrealizedMad = 0;
  let unlinkedManualCostBasisMad = 0;

  for (const pos of activeManual) {
    const val = Number.isFinite(pos.marketValueMad) ? pos.marketValueMad : 0;
    const cost = Number.isFinite(pos.costBasisMad) ? pos.costBasisMad : 0;
    const pnl = Number.isFinite(pos.unrealizedPnlMad) ? pos.unrealizedPnlMad : val - cost;
    if (isManualPositionEquity(pos)) {
      manualEquitiesValueMad += val;
    } else {
      manualCryptoValueMad += val;
    }
    manualCostBasisMad += cost;
    manualUnrealizedMad += pnl;
    if (!pos.walletId || !invWalletIds.has(pos.walletId)) {
      unlinkedManualCostBasisMad += cost;
    }
  }

  // Per-wallet breakdown
  let nonBinanceCashMad = 0;
  let totalWalletLedgerBalanceMad = 0;
  const investmentWallets: InvestmentWalletSummary[] = invWallets.map((w) => {
    const isBinanceLinked = Boolean(binanceWalletId && binanceWalletId === w.id);
    const isBinanceLive = isBinanceLinked && input.binance.connected;
    const linkedManual = activeManual.filter((p) => p.walletId === w.id);
    const loggedPositionsValueMad = linkedManual.reduce((s, p) => s + (p.marketValueMad || 0), 0);
    const loggedManualEquitiesMad = linkedManual
      .filter((p) => isManualPositionEquity(p))
      .reduce((s, p) => s + (p.marketValueMad || 0), 0);
    const loggedManualCryptoMad = loggedPositionsValueMad - loggedManualEquitiesMad;
    const ledgerCashMad = Number.isFinite(w.currentLedgerBalanceMad) ? w.currentLedgerBalanceMad : 0;
    totalWalletLedgerBalanceMad += ledgerCashMad;

    const openingMad = Number.isFinite(w.initialBalance) ? w.initialBalance : 0;
    const depositsInMad = depositsByInvWallet[w.id] || 0;
    const withdrawalsOutMad = withdrawalsByInvWallet[w.id] || 0;
    const reconciliationAdjMad = reconciliationsByInvWallet[w.id] || 0;
    const walletNetCapitalMad = openingMad + depositsInMad - withdrawalsOutMad;

    const binanceSpotCryptoMad = isBinanceLive ? Math.max(0, input.binance.cryptoEquityMad) : 0;
    const binanceStablecoinCashMad = isBinanceLive ? Math.max(0, input.binance.stablecoinReserveMad) : 0;
    const binanceFundingStocksMad = isBinanceLive ? Math.max(0, input.binance.stockEquityMad) : 0;

    // For a non-Binance wallet (or when Binance is NOT connected), the wallet's ledger balance IS its uninvested cash!
    const uninvestedCashMad = isBinanceLive ? binanceStablecoinCashMad : Math.max(0, ledgerCashMad);
    if (!isBinanceLive) {
      nonBinanceCashMad += ledgerCashMad;
    }

    const investedEquitiesMad = loggedManualEquitiesMad + binanceFundingStocksMad;
    const investedCryptoMad = loggedManualCryptoMad + binanceSpotCryptoMad;
    const investedStockValueMad = investedEquitiesMad + investedCryptoMad;
    const liveValuationMad = isBinanceLive
      ? input.binance.totalCombinedValueMad + loggedPositionsValueMad
      : ledgerCashMad + loggedPositionsValueMad;

    const reconciliationGapMad = isBinanceLive
      ? input.binance.totalCombinedValueMad - ledgerCashMad
      : 0;

    const netWalletPnlMad = liveValuationMad - walletNetCapitalMad;
    const netWalletPnlPercent =
      Math.abs(walletNetCapitalMad) > 0.01 ? (netWalletPnlMad / walletNetCapitalMad) * 100 : 0;

    return {
      walletId: w.id,
      name: w.name,
      type: 'Investment',
      currency: (w.currency || 'MAD').toUpperCase(),
      institutionName: w.institutionName || null,
      openingCapitalMad: round2(openingMad),
      depositsInMad: round2(depositsInMad),
      withdrawalsOutMad: round2(withdrawalsOutMad),
      reconciliationAdjustmentMad: round2(reconciliationAdjMad),
      ledgerBalanceMad: round2(ledgerCashMad),
      reconciliationGapMad: round2(reconciliationGapMad),
      uninvestedCashMad: round2(uninvestedCashMad),
      investedStockValueMad: round2(investedStockValueMad),
      investedEquitiesMad: round2(investedEquitiesMad),
      investedCryptoMad: round2(investedCryptoMad),
      totalAccountValueMad: round2(liveValuationMad),
      positionsCount: linkedManual.length + (isBinanceLive ? input.binance.balancesCount : 0),
      isBinanceLinked,
      isBinanceConnected: isBinanceLive,
      binanceSpotCryptoMad: round2(binanceSpotCryptoMad),
      binanceStablecoinCashMad: round2(binanceStablecoinCashMad),
      binanceFundingStocksMad: round2(binanceFundingStocksMad),
      loggedPositionsValueMad: round2(loggedPositionsValueMad),
      netCapitalDepositedMad: round2(walletNetCapitalMad),
      initialCapitalReservedMad: round2(openingMad),
      liveValuationMad: round2(liveValuationMad),
      netWalletPnlMad: round2(netWalletPnlMad),
      netWalletPnlUsd: round2(netWalletPnlMad / usdToMad),
      netWalletPnlPercent: round2(netWalletPnlPercent),
    };
  });

  // Aggregate live portfolio buckets (strictly additive, zero double-counting)
  const binanceCashMad = input.binance.connected ? Math.max(0, input.binance.stablecoinReserveMad) : 0;
  const binanceStocksMad = input.binance.connected ? Math.max(0, input.binance.stockEquityMad) : 0;
  const binanceCryptoMad = input.binance.connected ? Math.max(0, input.binance.cryptoEquityMad) : 0;
  const binanceOtherMad = input.binance.connected
    ? Math.max(0, input.binance.totalCombinedValueMad - binanceCashMad - binanceStocksMad - binanceCryptoMad)
    : 0;

  const liveUninvestedCashMad = nonBinanceCashMad + binanceCashMad;
  const liveInvestedEquitiesMad = manualEquitiesValueMad + binanceStocksMad;
  const liveCryptoAndOtherMad = manualCryptoValueMad + binanceCryptoMad + binanceOtherMad;
  const totalPortfolioValueMad = Math.max(
    0,
    liveUninvestedCashMad + liveInvestedEquitiesMad + liveCryptoAndOtherMad
  );
  const totalPortfolioValueUsd = totalPortfolioValueMad / usdToMad;

  // Net Capital Contributed:
  // Opening balances of Investment wallets + External transfers from Bank/Cash - Withdrawals to Bank/Cash
  // + Direct external stock buys (from Bank/Cash) - Direct external proceeds (to Bank/Cash).
  // Reconciliation adjustments are intentionally excluded so syncing/reconciling live broker cash NEVER erases profit/loss.
  const trackedFlowsNetCapitalMad =
    openingCapitalMad +
    externalDepositsMad -
    externalWithdrawalsMad +
    directExternalPurchasesMad -
    directExternalProceedsMad;

  // Fallback ONLY if a user entered positions with zero investment wallets and zero logged capital transactions
  // (e.g. importing existing holdings manually without syncing a wallet).
  const hasAnyCapitalRecord =
    invWallets.length > 0 ||
    externalDepositsMad > 0 ||
    externalWithdrawalsMad > 0 ||
    directExternalPurchasesMad > 0 ||
    directExternalProceedsMad > 0;

  let externalUnfundedCostBasisMad = 0;
  if (!hasAnyCapitalRecord) {
    externalUnfundedCostBasisMad =
      manualCostBasisMad +
      (input.binance.connected
        ? input.binance.totalTrackedCostBasisMad > 0
          ? input.binance.totalTrackedCostBasisMad + input.binance.stablecoinReserveMad
          : input.binance.totalCombinedValueMad
        : 0);
  } else if (
    unlinkedManualCostBasisMad > 0 &&
    directExternalPurchasesMad === 0 &&
    externalDepositsMad === 0 &&
    openingCapitalMad === 0
  ) {
    externalUnfundedCostBasisMad = unlinkedManualCostBasisMad;
  }

  const netCapitalContributedMad = Math.max(0, trackedFlowsNetCapitalMad + externalUnfundedCostBasisMad);
  const netCapitalContributedUsd = netCapitalContributedMad / usdToMad;

  // Return Attribution (distinct, honest components — never conflating unrealized with realized)
  const trackedOpenCostBasisMad =
    manualCostBasisMad + (input.binance.connected ? input.binance.totalTrackedCostBasisMad : 0);
  const trackedOpenUnrealizedPnlMad =
    manualUnrealizedMad + (input.binance.connected ? input.binance.totalTrackedUnrealizedPnlMad : 0);
  const totalRealizedPnlMad =
    input.manualRealizedPnlMad + (input.binance.connected ? input.binance.totalRealizedPnlMad : 0);
  const totalDividendsCollectedMad =
    input.manualDividendsCollectedMad +
    (input.binance.connected ? input.binanceDividendsCollectedMad : 0);
  const totalFeesPaidMad =
    input.manualFeesPaidMad + (input.binance.connected ? input.binance.totalFeesPaidMad : 0);
  const estimatedExitFeesMad =
    input.manualEstimatedExitFeesMad +
    (input.binance.connected ? input.binance.totalEstimatedExitFeesMad : 0);
  const totalFeeDragMad = totalFeesPaidMad + estimatedExitFeesMad;

  const netCapitalPnlMad = totalPortfolioValueMad - netCapitalContributedMad;
  const netCapitalPnlUsd = netCapitalPnlMad / usdToMad;
  const netCapitalPnlPercent =
    netCapitalContributedMad > 0.01 ? (netCapitalPnlMad / netCapitalContributedMad) * 100 : 0;

  const grossMarketPnlMad = trackedOpenUnrealizedPnlMad + totalRealizedPnlMad;
  // SELL order realizedPnlMad is already stored net of sell-side fees/taxes, so avoid deducting them twice
  // when computing the unexplained residual against totalFeesPaidMad.
  const realizedSellFeesMad = Math.max(0, input.manualSellFeesPaidMad || 0);
  const feesNotInRealizedMad = Math.max(0, totalFeesPaidMad - realizedSellFeesMad);
  // Reconcile bank <-> investment flows against logged P2P/FX receipts & live Binance C2C orders
  const p2pRecon = reconcileP2pFundingFlows({
    flows: walletCapitalFlows,
    receipts: input.fundingReceipts,
    p2pOrders: input.p2pOrders,
    stablecoinConversions: input.stablecoinConversions,
    rates: { USD_TO_MAD: usdToMad, EUR_TO_MAD: input.rates.EUR_TO_MAD },
    binanceP2pAvailable: input.binanceP2pAvailable,
  });
  const enrichedCapitalFlows = p2pRecon.flows;
  const fundingConversion = p2pRecon.summary;
  const p2pFxGapMad = fundingConversion.netFundingFxGapMad;
  const p2pFxGapUsd = fundingConversion.netFundingFxGapUsd;
  const stablecoinConversionGapMad = fundingConversion.stablecoinConversionGapMad;
  const stablecoinConversionGapUsd = fundingConversion.stablecoinConversionGapUsd;
  const explainedConversionGapMad = p2pFxGapMad + stablecoinConversionGapMad;

  // Capital that actually landed on broker: exact USD/USDT from verified receipts + unmatched capital at current spot.
  // Using exact received USD prevents historical spot_usd_to_mad freezes from inflating/deflating "Arrived" when spot moves.
  const unmatchedNetCapitalMad =
    netCapitalContributedMad - fundingConversion.matchedDepositedMad + fundingConversion.matchedWithdrawnMad;
  const netCapitalReceivedUsd = fundingConversion.hasAnyTrackedReceipt
    ? Math.max(
        0,
        unmatchedNetCapitalMad / usdToMad +
          fundingConversion.matchedActualReceivedUsd -
          fundingConversion.matchedWithdrawnUsd +
          stablecoinConversionGapUsd
      )
    : Math.max(0, netCapitalContributedMad + stablecoinConversionGapMad) / usdToMad;
  const netCapitalReceivedMad = netCapitalReceivedUsd * usdToMad;
  const tradingPnlExFundingGapMad = totalPortfolioValueMad - netCapitalReceivedMad;
  const tradingPnlExFundingGapUsd = tradingPnlExFundingGapMad / usdToMad;
  const tradingPnlExFundingGapPercent =
    netCapitalReceivedMad > 0.01 ? (tradingPnlExFundingGapMad / netCapitalReceivedMad) * 100 : 0;

  const fxAndFundingSpreadMad =
    netCapitalPnlMad -
    (trackedOpenUnrealizedPnlMad +
      totalRealizedPnlMad +
      totalDividendsCollectedMad -
      feesNotInRealizedMad);
  // Residual after explicit reconciliation adjustments and verified P2P/stablecoin conversion spreads
  const unexplainedDriftMad =
    fxAndFundingSpreadMad - totalReconciliationAdjustmentsMad - explainedConversionGapMad;

  // Total Return After Estimated Exit Fees (collected dividends are already inside live cash or withdrawn to bank)
  const totalReturnWithDividendsMad = netCapitalPnlMad - estimatedExitFeesMad;
  const totalReturnWithDividendsPercent =
    netCapitalContributedMad > 0.01
      ? (totalReturnWithDividendsMad / netCapitalContributedMad) * 100
      : 0;

  const feeDragPercentOfCapital =
    netCapitalContributedMad > 0.01 ? (totalFeeDragMad / netCapitalContributedMad) * 100 : 0;

  const breakevenPortfolioValueMad = netCapitalContributedMad + estimatedExitFeesMad;
  const recoveryNeededMad = Math.max(0, breakevenPortfolioValueMad - totalPortfolioValueMad);
  const recoveryNeededPercent =
    totalPortfolioValueMad > 0.01 ? (recoveryNeededMad / totalPortfolioValueMad) * 100 : 0;

  const totalReconciliationGapMad = investmentWallets.reduce(
    (s, w) => s + (w.reconciliationGapMad || 0),
    0
  );
  // Portion of ledger-vs-live cash gap not already explained by verified P2P/FX spread (unless already absorbed by recon adjustments)
  const fundingDeltaFromContributedMad = netCapitalReceivedMad - netCapitalContributedMad;
  let unreconciledFundingDeltaMad = 0;
  if (fundingConversion.hasAnyTrackedReceipt && Math.abs(fundingDeltaFromContributedMad) > 0.005) {
    if (fundingDeltaFromContributedMad < 0) {
      const absorbed = Math.min(0, totalReconciliationAdjustmentsMad);
      unreconciledFundingDeltaMad = Math.min(0, fundingDeltaFromContributedMad - absorbed);
    } else {
      const absorbed = Math.max(0, totalReconciliationAdjustmentsMad);
      unreconciledFundingDeltaMad = Math.max(0, fundingDeltaFromContributedMad - absorbed);
    }
  }
  const explainedByFundingMad =
    Math.sign(totalReconciliationGapMad) !== 0 &&
    Math.sign(totalReconciliationGapMad) === Math.sign(unreconciledFundingDeltaMad)
      ? Math.sign(totalReconciliationGapMad) *
        Math.min(Math.abs(totalReconciliationGapMad), Math.abs(unreconciledFundingDeltaMad))
      : 0;
  const unexplainedCashGapMad = totalReconciliationGapMad - explainedByFundingMad;

  const hasDriftWarning =
    Math.abs(unexplainedCashGapMad) > Math.max(25, totalPortfolioValueMad * 0.01) ||
    (netCapitalContributedMad > 0 &&
      Math.abs(unexplainedDriftMad) > Math.max(100, netCapitalContributedMad * 0.05));

  const snapshot: CapitalReconciliationSnapshot = {
    initialCapitalMad: round2(netCapitalContributedMad),
    initialCapitalUsd: round2(netCapitalContributedUsd),
    openingCapitalMad: round2(openingCapitalMad),
    externalDepositsMad: round2(externalDepositsMad + directExternalPurchasesMad),
    externalWithdrawalsMad: round2(externalWithdrawalsMad + directExternalProceedsMad),
    directExternalPurchasesMad: round2(directExternalPurchasesMad),
    netCapitalContributedMad: round2(netCapitalContributedMad),
    netCapitalContributedUsd: round2(netCapitalContributedUsd),
    reconciliationAdjustmentsMad: round2(totalReconciliationAdjustmentsMad),
    liveUninvestedCashMad: round2(liveUninvestedCashMad),
    liveUninvestedCashUsd: round2(liveUninvestedCashMad / usdToMad),
    liveInvestedEquitiesMad: round2(liveInvestedEquitiesMad),
    liveInvestedEquitiesUsd: round2(liveInvestedEquitiesMad / usdToMad),
    liveCryptoAndOtherMad: round2(liveCryptoAndOtherMad),
    liveCryptoAndOtherUsd: round2(liveCryptoAndOtherMad / usdToMad),
    unrealizedPnlMad: round2(trackedOpenUnrealizedPnlMad),
    unrealizedPnlUsd: round2(trackedOpenUnrealizedPnlMad / usdToMad),
    realizedPnlMad: round2(totalRealizedPnlMad),
    realizedPnlUsd: round2(totalRealizedPnlMad / usdToMad),
    totalWalletLedgerBalanceMad: round2(totalWalletLedgerBalanceMad),
    reconciliationGapMad: round2(totalReconciliationGapMad),
    hasDriftWarning,
    currentLiveValueMad: round2(totalPortfolioValueMad),
    currentLiveValueUsd: round2(totalPortfolioValueUsd),
    netCapitalPnlMad: round2(netCapitalPnlMad),
    netCapitalPnlUsd: round2(netCapitalPnlUsd),
    netCapitalPnlPercent: round2(netCapitalPnlPercent),
    isGain: netCapitalPnlMad >= -0.005,
    grossMarketPnlMad: round2(grossMarketPnlMad),
    grossMarketPnlUsd: round2(grossMarketPnlMad / usdToMad),
    totalFeesPaidMad: round2(totalFeesPaidMad),
    totalFeesPaidUsd: Math.round((totalFeesPaidMad / usdToMad) * 1000) / 1000,
    estimatedExitFeesMad: round2(estimatedExitFeesMad),
    estimatedExitFeesUsd: Math.round((estimatedExitFeesMad / usdToMad) * 1000) / 1000,
    totalFeeDragMad: round2(totalFeeDragMad),
    totalFeeDragUsd: Math.round((totalFeeDragMad / usdToMad) * 1000) / 1000,
    feeDragPercentOfCapital: round2(feeDragPercentOfCapital),
    fxAndFundingSpreadMad: round2(fxAndFundingSpreadMad),
    fxAndFundingSpreadUsd: round2(fxAndFundingSpreadMad / usdToMad),
    p2pFxGapMad: round2(p2pFxGapMad),
    p2pFxGapUsd: round2(p2pFxGapUsd),
    stablecoinConversionGapMad: round2(stablecoinConversionGapMad),
    stablecoinConversionGapUsd: round4(stablecoinConversionGapUsd),
    netCapitalReceivedMad: round2(netCapitalReceivedMad),
    netCapitalReceivedUsd: round2(netCapitalReceivedUsd),
    unexplainedCashGapMad: round2(unexplainedCashGapMad),
    tradingPnlExFundingGapMad: round2(tradingPnlExFundingGapMad),
    tradingPnlExFundingGapUsd: round2(tradingPnlExFundingGapUsd),
    tradingPnlExFundingGapPercent: round2(tradingPnlExFundingGapPercent),
    realizedSellFeesMad: round2(realizedSellFeesMad),
    unexplainedDriftMad: round2(unexplainedDriftMad),
    dividendsEarnedMad: round2(totalDividendsCollectedMad),
    dividendsEarnedUsd: round2(totalDividendsCollectedMad / usdToMad),
    accruedDividendsMad: round2(totalDividendsCollectedMad),
    accruedDividendsUsd: round2(totalDividendsCollectedMad / usdToMad),
    totalReturnWithDividendsMad: round2(totalReturnWithDividendsMad),
    totalReturnWithDividendsUsd: round2(totalReturnWithDividendsMad / usdToMad),
    totalReturnWithDividendsPercent: round2(totalReturnWithDividendsPercent),
    breakevenPortfolioValueMad: round2(breakevenPortfolioValueMad),
    breakevenPortfolioValueUsd: round2(breakevenPortfolioValueMad / usdToMad),
    recoveryNeededMad: round2(recoveryNeededMad),
    recoveryNeededUsd: round2(recoveryNeededMad / usdToMad),
    recoveryNeededPercent: round2(recoveryNeededPercent),
  };

  const pct = (val: number) =>
    totalPortfolioValueMad > 0.01 ? round2((Math.max(0, val) / totalPortfolioValueMad) * 100) : 0;

  const assetClassSummary: AssetClassSummary = {
    equitiesMad: round2(manualEquitiesValueMad),
    equitiesWeightPct: pct(manualEquitiesValueMad),
    tokenizedStocksMad: round2(binanceStocksMad),
    tokenizedStocksWeightPct: pct(binanceStocksMad),
    totalStocksMad: round2(liveInvestedEquitiesMad),
    totalStocksWeightPct: pct(liveInvestedEquitiesMad),
    investableCashMad: round2(Math.max(0, liveUninvestedCashMad)),
    investableCashWeightPct: pct(liveUninvestedCashMad),
    cryptoAndOtherMad: round2(liveCryptoAndOtherMad),
    cryptoAndOtherWeightPct: pct(liveCryptoAndOtherMad),
    totalValueMad: round2(totalPortfolioValueMad),
  };

  const bankFundingBreakdown: BankFundingSummaryItem[] = Array.from(bankFundingMap.values())
    .map((b) => ({
      walletId: b.walletId,
      walletName: b.walletName,
      depositedMad: round2(b.depositedMad),
      withdrawnMad: round2(b.withdrawnMad),
      directBuysMad: round2(b.directBuysMad),
      netContributedMad: round2(b.depositedMad + b.directBuysMad - b.withdrawnMad),
    }))
    .filter((b) => b.depositedMad > 0 || b.withdrawnMad > 0 || b.directBuysMad > 0)
    .sort((a, b) => Math.abs(b.netContributedMad) - Math.abs(a.netContributedMad));

  return {
    snapshot,
    investmentWallets,
    walletCapitalFlows: enrichedCapitalFlows,
    fundingConversion,
    bankFundingBreakdown,
    assetClassSummary,
    totalPortfolioValueMad: round2(totalPortfolioValueMad),
    totalPortfolioValueUsd: round2(totalPortfolioValueUsd),
    netCapitalContributedMad: round2(netCapitalContributedMad),
    liveUninvestedCashMad: round2(liveUninvestedCashMad),
    liveInvestedEquitiesMad: round2(liveInvestedEquitiesMad),
    liveCryptoAndOtherMad: round2(liveCryptoAndOtherMad),
    trackedOpenUnrealizedPnlMad: round2(trackedOpenUnrealizedPnlMad),
    trackedOpenCostBasisMad: round2(trackedOpenCostBasisMad),
  };
}

// ============================================================================
// 2. HONEST PORTFOLIO HISTORY SERIES (NO SYNTHETIC SINE WAVES)
// ============================================================================

export interface StoredSnapshotRow {
  snapshotDate: string; // YYYY-MM-DD
  totalMarketValueMad: number;
  netContributionsMad: number;
  costBasisMad: number;
  dividendsReceivedMad: number;
}

export function buildHonestPortfolioHistory(params: {
  snapshots: StoredSnapshotRow[];
  capitalFlows: WalletCapitalFlowEntry[];
  openingCapitalMad: number;
  currentValueMad: number;
  currentNetCapitalMad: number;
  totalFeesPaidMad: number;
  totalDividendsCollectedMad: number;
  usdToMad: number;
  investmentWalletIds?: string[];
  now?: Date;
}): PortfolioHistoryPoint[] {
  const usd = params.usdToMad > 0 ? params.usdToMad : 9.95;
  const now = params.now || new Date();
  const todayKey = now.toISOString().slice(0, 10);

  const byDate = new Map<string, { valueMad: number; capitalMad: number; costMad: number; divMad: number; label: string | null }>();
  const storedSnapshotDates = new Set<string>();

  const sortedSnaps = [...params.snapshots].sort((a, b) => a.snapshotDate.localeCompare(b.snapshotDate));
  for (const s of sortedSnaps) {
    if (!s.snapshotDate || s.snapshotDate > todayKey) continue;
    storedSnapshotDates.add(s.snapshotDate);
    byDate.set(s.snapshotDate, {
      valueMad: Math.max(0, s.totalMarketValueMad || 0),
      capitalMad: Math.max(0, s.netContributionsMad || 0),
      costMad: Math.max(0, s.costBasisMad || s.netContributionsMad || 0),
      divMad: Math.max(0, s.dividendsReceivedMad || 0),
      label: null,
    });
  }

  // If fewer than 2 daily snapshots exist, construct real dated anchor points from external capital flows
  // (cumulative net capital — zero invented market swings, excluding internal brokerage trades).
  if (byDate.size < 2 && params.capitalFlows.length > 0) {
    const invSet = new Set(params.investmentWalletIds || []);
    const ascFlows = [...params.capitalFlows]
      .filter((f) => f.direction !== 'RECONCILIATION_ADJUSTMENT' && f.direction !== 'INTERNAL_INVESTMENT_TRANSFER')
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    let runningCapital = Math.max(0, params.openingCapitalMad);
    let runningDiv = 0;
    for (const f of ascFlows) {
      const dk = new Date(f.createdAt).toISOString().slice(0, 10);
      if (dk > todayKey) continue;
      const isExternalFlow =
        f.isExternal !== undefined ? f.isExternal : !invSet.has(f.sourceWalletId || '');
      let touchedCapital = false;
      if (f.direction === 'DEPOSIT_TO_INVESTMENT') {
        runningCapital += f.amountMad;
        touchedCapital = true;
      } else if (f.direction === 'DIRECT_ASSET_PURCHASE') {
        if (!isExternalFlow) continue;
        runningCapital += f.amountMad;
        touchedCapital = true;
      } else if (f.direction === 'WITHDRAWAL_TO_BANK') {
        runningCapital = Math.max(0, runningCapital - f.amountMad);
        touchedCapital = true;
      } else if (f.direction === 'DIVIDEND_OR_YIELD') {
        runningDiv += f.amountMad;
        if (isExternalFlow) {
          runningCapital = Math.max(0, runningCapital - f.amountMad);
          touchedCapital = true;
        }
      }
      if ((touchedCapital || f.direction === 'DIVIDEND_OR_YIELD') && !storedSnapshotDates.has(dk)) {
        const tag =
          f.direction === 'DEPOSIT_TO_INVESTMENT'
            ? `Deposit +${Math.round(f.amountMad)} MAD`
            : f.direction === 'WITHDRAWAL_TO_BANK'
            ? `Withdrawal -${Math.round(f.amountMad)} MAD`
            : f.direction === 'DIRECT_ASSET_PURCHASE'
            ? `Buy ${Math.round(f.amountMad)} MAD`
            : 'Dividend / Return';
        byDate.set(dk, {
          valueMad: runningCapital,
          capitalMad: runningCapital,
          costMad: runningCapital,
          divMad: runningDiv,
          label: tag,
        });
      }
    }
  }

  // Always anchor live point today
  byDate.set(todayKey, {
    valueMad: Math.max(0, params.currentValueMad),
    capitalMad: Math.max(0, params.currentNetCapitalMad),
    costMad: Math.max(0, params.currentNetCapitalMad),
    divMad: Math.max(0, params.totalDividendsCollectedMad),
    label: 'Live',
  });

  const keys = Array.from(byDate.keys()).sort();
  return keys.map((dk, idx) => {
    const row = byDate.get(dk)!;
    const isLast = idx === keys.length - 1;
    const dt = new Date(`${dk}T12:00:00.000Z`);
    const pnlMad = row.valueMad - row.capitalMad;
    const pnlPct = row.capitalMad > 0.01 ? (pnlMad / row.capitalMad) * 100 : 0;
    return {
      timestamp: isLast ? now.getTime() : dt.getTime(),
      dateLabel: isLast
        ? `Live (${dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })})`
        : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
      shortLabel: isLast
        ? 'Live'
        : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      portfolioValueMad: round2(row.valueMad),
      portfolioValueUsd: round2(row.valueMad / usd),
      initialCapitalMad: round2(row.capitalMad),
      initialCapitalUsd: round2(row.capitalMad / usd),
      costBasisMad: round2(row.costMad),
      costBasisUsd: round2(row.costMad / usd),
      netPnlMad: round2(pnlMad),
      netPnlUsd: round2(pnlMad / usd),
      netPnlPercent: round2(pnlPct),
      cumulativeFeesMad: isLast ? round2(params.totalFeesPaidMad) : 0,
      cumulativeFeesUsd: isLast ? Math.round((params.totalFeesPaidMad / usd) * 1000) / 1000 : 0,
      cumulativeDividendsMad: round2(row.divMad),
      eventLabel: row.label,
    };
  });
}

// ============================================================================
// 3. ORDER REPLAY (FOR CLEAN DELETE / RECALCULATION)
// ============================================================================

export interface ReplayableOrder {
  action: 'BUY' | 'SELL' | 'DIVIDEND' | string;
  shares: number;
  pricePerShare: number;
  executedAt: string | Date;
}

export function replayPositionFromOrders(orders: ReplayableOrder[]): {
  shares: number;
  avgCostPerShare: number;
  isWatchlistOnly: boolean;
} {
  const sorted = [...orders].sort(
    (a, b) => new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime()
  );
  let shares = 0;
  let avgCost = 0;

  for (const ord of sorted) {
    const qty = Math.max(0, Number(ord.shares) || 0);
    const price = Math.max(0, Number(ord.pricePerShare) || 0);
    if (ord.action === 'BUY' && qty > 0) {
      const nextShares = shares + qty;
      avgCost = nextShares > 0 ? (shares * avgCost + qty * price) / nextShares : price;
      shares = nextShares;
    } else if (ord.action === 'SELL' && qty > 0) {
      shares = Math.max(0, shares - qty);
      if (shares <= 0.000001) {
        shares = 0;
      }
    }
  }

  return {
    shares: round4(shares),
    avgCostPerShare: round4(avgCost),
    isWatchlistOnly: shares <= 0.00001,
  };
}

// ============================================================================
// 4. TRADE JOURNAL STATS & TRADE PLAN SIGNALS
// ============================================================================

export function computeOrderJournalStats(orders: StockOrder[]): TradeJournalStats {
  let buyCount = 0;
  let sellCount = 0;
  let dividendCount = 0;
  let winningSells = 0;
  let losingSells = 0;
  let grossWinMad = 0;
  let grossLossMad = 0;
  let totalRealizedPnlMad = 0;
  let totalFeesPaidMad = 0;
  let totalBuyVolumeMad = 0;
  let totalSellVolumeMad = 0;
  let totalDividendsMad = 0;

  for (const o of orders) {
    const totalMad = parseFloat(String(o.totalMadAmount || '0')) || 0;
    const feeMad = Number.isFinite(Number(o.feeMad)) ? Number(o.feeMad) : 0;
    totalFeesPaidMad += Math.max(0, feeMad);

    if (o.action === 'BUY') {
      buyCount += 1;
      totalBuyVolumeMad += totalMad;
    } else if (o.action === 'SELL') {
      sellCount += 1;
      totalSellVolumeMad += totalMad;
      const pnl = parseFloat(String(o.realizedPnlMad || '0')) || 0;
      totalRealizedPnlMad += pnl;
      if (pnl > 0.005) {
        winningSells += 1;
        grossWinMad += pnl;
      } else if (pnl < -0.005) {
        losingSells += 1;
        grossLossMad += Math.abs(pnl);
      }
    } else if (o.action === 'DIVIDEND') {
      dividendCount += 1;
      totalDividendsMad += totalMad;
    }
  }

  const closedDecided = winningSells + losingSells;
  const winRatePercent = closedDecided > 0 ? round2((winningSells / closedDecided) * 100) : null;
  const profitFactor =
    grossLossMad > 0.01 ? round2(grossWinMad / grossLossMad) : grossWinMad > 0 ? null : null;

  return {
    totalOrders: orders.length,
    buyCount,
    sellCount,
    dividendCount,
    winningSells,
    losingSells,
    winRatePercent,
    profitFactor,
    avgWinMad: winningSells > 0 ? round2(grossWinMad / winningSells) : 0,
    avgLossMad: losingSells > 0 ? round2(-grossLossMad / losingSells) : 0,
    totalRealizedPnlMad: round2(totalRealizedPnlMad),
    totalFeesPaidMad: round2(totalFeesPaidMad),
    totalBuyVolumeMad: round2(totalBuyVolumeMad),
    totalSellVolumeMad: round2(totalSellVolumeMad),
    totalDividendsMad: round2(totalDividendsMad),
  };
}

export function computeTradePlanSignal(pos: {
  ticker: string;
  currentPriceNum: number;
  avgCostNum?: number;
  isWatchlistOnly?: boolean;
  targetPrice?: number | string | null;
  alertAbove?: number | string | null;
  alertBelow?: number | string | null;
  distanceToBreakevenPercent?: number;
}): TradePlanSignal {
  const price = Number(pos.currentPriceNum) || 0;
  const targetBuy = pos.targetPrice !== null && pos.targetPrice !== undefined && pos.targetPrice !== ''
    ? Number(pos.targetPrice)
    : null;
  const takeProfit = pos.alertAbove !== null && pos.alertAbove !== undefined && pos.alertAbove !== ''
    ? Number(pos.alertAbove)
    : null;
  const stopLoss = pos.alertBelow !== null && pos.alertBelow !== undefined && pos.alertBelow !== ''
    ? Number(pos.alertBelow)
    : null;

  const validBuy = targetBuy !== null && Number.isFinite(targetBuy) && targetBuy > 0 ? targetBuy : null;
  const validTp = takeProfit !== null && Number.isFinite(takeProfit) && takeProfit > 0 ? takeProfit : null;
  const validSl = stopLoss !== null && Number.isFinite(stopLoss) && stopLoss > 0 ? stopLoss : null;

  const distToBuyPct = price > 0 && validBuy !== null ? round2(((validBuy - price) / price) * 100) : null;
  const distToTpPct = price > 0 && validTp !== null ? round2(((validTp - price) / price) * 100) : null;
  const distToSlPct = price > 0 && validSl !== null ? round2(((price - validSl) / price) * 100) : null;

  if (pos.isWatchlistOnly) {
    if (price > 0 && validBuy !== null) {
      if (price <= validBuy) {
        return {
          status: 'AT_BUY_TARGET',
          label: 'At buy target',
          tone: 'positive',
          detail: `${Math.abs(distToBuyPct || 0).toFixed(1)}% below target`,
          distanceToBuyTargetPct: distToBuyPct,
          distanceToTakeProfitPct: distToTpPct,
          distanceToStopLossPct: distToSlPct,
        };
      }
      if (((price - validBuy) / validBuy) * 100 <= 5) {
        return {
          status: 'NEAR_BUY_TARGET',
          label: 'Near buy zone',
          tone: 'warning',
          detail: `${Math.abs(distToBuyPct || 0).toFixed(1)}% above target`,
          distanceToBuyTargetPct: distToBuyPct,
          distanceToTakeProfitPct: distToTpPct,
          distanceToStopLossPct: distToSlPct,
        };
      }
      return {
        status: 'WATCHING',
        label: `${Math.abs(distToBuyPct || 0).toFixed(1)}% above target`,
        tone: 'neutral',
        detail: 'Waiting for entry',
        distanceToBuyTargetPct: distToBuyPct,
        distanceToTakeProfitPct: distToTpPct,
        distanceToStopLossPct: distToSlPct,
      };
    }
    return {
      status: 'NO_PLAN',
      label: 'No target set',
      tone: 'neutral',
      detail: 'Set buy target',
      distanceToBuyTargetPct: null,
      distanceToTakeProfitPct: distToTpPct,
      distanceToStopLossPct: distToSlPct,
    };
  }

  // Active held position
  if (price > 0 && validSl !== null && price <= validSl) {
    return {
      status: 'STOP_TRIGGERED',
      label: 'Stop triggered',
      tone: 'critical',
      detail: `${Math.abs(distToSlPct || 0).toFixed(1)}% under stop`,
      distanceToBuyTargetPct: distToBuyPct,
      distanceToTakeProfitPct: distToTpPct,
      distanceToStopLossPct: distToSlPct,
    };
  }
  if (price > 0 && validTp !== null && price >= validTp) {
    return {
      status: 'TAKE_PROFIT_HIT',
      label: 'Target hit',
      tone: 'positive',
      detail: `${Math.abs(distToTpPct || 0).toFixed(1)}% over target`,
      distanceToBuyTargetPct: distToBuyPct,
      distanceToTakeProfitPct: distToTpPct,
      distanceToStopLossPct: distToSlPct,
    };
  }
  if (distToSlPct !== null && distToSlPct <= 4) {
    return {
      status: 'NEAR_STOP',
      label: 'Near stop-loss',
      tone: 'warning',
      detail: `${distToSlPct.toFixed(1)}% above stop`,
      distanceToBuyTargetPct: distToBuyPct,
      distanceToTakeProfitPct: distToTpPct,
      distanceToStopLossPct: distToSlPct,
    };
  }
  if (distToTpPct !== null && distToTpPct <= 5) {
    return {
      status: 'NEAR_TAKE_PROFIT',
      label: 'Near target',
      tone: 'positive',
      detail: `${distToTpPct.toFixed(1)}% to target`,
      distanceToBuyTargetPct: distToBuyPct,
      distanceToTakeProfitPct: distToTpPct,
      distanceToStopLossPct: distToSlPct,
    };
  }
  if (validTp !== null || validSl !== null) {
    const parts: string[] = [];
    if (distToTpPct !== null) parts.push(`+${distToTpPct.toFixed(1)}% TP`);
    if (distToSlPct !== null) parts.push(`-${distToSlPct.toFixed(1)}% SL`);
    return {
      status: 'IN_RANGE',
      label: 'In plan range',
      tone: 'neutral',
      detail: parts.join(' · '),
      distanceToBuyTargetPct: distToBuyPct,
      distanceToTakeProfitPct: distToTpPct,
      distanceToStopLossPct: distToSlPct,
    };
  }

  return {
    status: 'NO_PLAN',
    label: 'No levels set',
    tone: 'neutral',
    detail:
      pos.distanceToBreakevenPercent !== undefined
        ? pos.distanceToBreakevenPercent > 0.05
          ? `+${pos.distanceToBreakevenPercent.toFixed(1)}% to BE`
          : `${Math.abs(pos.distanceToBreakevenPercent).toFixed(1)}% above BE`
        : 'Add SL / TP',
    distanceToBuyTargetPct: distToBuyPct,
    distanceToTakeProfitPct: null,
    distanceToStopLossPct: null,
  };
}

// ============================================================================
// 5. INTERACTIVE TRADING HELPERS (PLAIN VALIDATION, NO DISCRIMINATED UNIONS)
// ============================================================================

export interface PositionSizeInput {
  accountEquityMad: number;
  riskPercent: number;
  entryPrice: number;
  stopLossPrice: number;
  targetPrice?: number;
  fxRateToMad: number;
  feeRate?: number; // decimal e.g. 0.001
  availableCashMad?: number;
  safeToSpendMad?: number;
  allowFractional?: boolean;
}

export interface PositionSizeResult {
  valid: boolean;
  error?: string;
  riskBudgetMad: number;
  riskPerShareNative: number;
  riskPerShareMad: number;
  stopDistancePercent: number;
  shares: number;
  totalCostNative: number;
  totalCostMad: number;
  estimatedFeeMad: number;
  maxLossMad: number;
  rewardPerShareNative: number | null;
  potentialProfitMad: number | null;
  riskRewardRatio: number | null;
  positionWeightPercent: number;
  exceedsCash: boolean;
  exceedsSafeToSpend: boolean;
  affordabilityNote: string;
}

export function calculatePositionSize(input: PositionSizeInput): PositionSizeResult {
  const empty = (error: string): PositionSizeResult => ({
    valid: false,
    error,
    riskBudgetMad: 0,
    riskPerShareNative: 0,
    riskPerShareMad: 0,
    stopDistancePercent: 0,
    shares: 0,
    totalCostNative: 0,
    totalCostMad: 0,
    estimatedFeeMad: 0,
    maxLossMad: 0,
    rewardPerShareNative: null,
    potentialProfitMad: null,
    riskRewardRatio: null,
    positionWeightPercent: 0,
    exceedsCash: false,
    exceedsSafeToSpend: false,
    affordabilityNote: error,
  });

  if (!Number.isFinite(input.accountEquityMad) || input.accountEquityMad <= 0) {
    return empty('Enter an account equity amount greater than 0.');
  }
  if (!Number.isFinite(input.riskPercent) || input.riskPercent <= 0 || input.riskPercent > 25) {
    return empty('Risk per trade must be between 0.1% and 25%.');
  }
  if (!Number.isFinite(input.entryPrice) || input.entryPrice <= 0) {
    return empty('Entry price must be greater than 0.');
  }
  if (!Number.isFinite(input.stopLossPrice) || input.stopLossPrice <= 0) {
    return empty('Stop-loss price must be greater than 0.');
  }
  if (input.stopLossPrice >= input.entryPrice) {
    return empty('Stop-loss must be below entry price for a long stock position.');
  }
  const fx = Number.isFinite(input.fxRateToMad) && input.fxRateToMad > 0 ? input.fxRateToMad : 1;
  const feeRate = Number.isFinite(input.feeRate) && (input.feeRate as number) >= 0 ? (input.feeRate as number) : 0.001;

  const riskBudgetMad = input.accountEquityMad * (input.riskPercent / 100);
  const riskPerShareNative = input.entryPrice - input.stopLossPrice;
  const roundTripFeePerShare = (input.entryPrice + input.stopLossPrice) * feeRate;
  const effectiveRiskPerShareMad = (riskPerShareNative + roundTripFeePerShare) * fx;
  const rawShares = effectiveRiskPerShareMad > 0 ? riskBudgetMad / effectiveRiskPerShareMad : 0;
  const shares = input.allowFractional ? round4(rawShares) : Math.floor(rawShares);

  if (shares <= 0) {
    return empty('Risk budget is smaller than the risk of 1 full share. Enable fractional shares or widen budget.');
  }

  const totalCostNative = shares * input.entryPrice;
  const totalCostMad = totalCostNative * fx;
  const estimatedFeeMad = totalCostMad * feeRate;
  const maxLossMad = shares * effectiveRiskPerShareMad;
  const stopDistancePercent = (riskPerShareNative / input.entryPrice) * 100;
  const positionWeightPercent = (totalCostMad / input.accountEquityMad) * 100;

  let rewardPerShareNative: number | null = null;
  let potentialProfitMad: number | null = null;
  let riskRewardRatio: number | null = null;
  if (
    input.targetPrice !== undefined &&
    Number.isFinite(input.targetPrice) &&
    input.targetPrice > input.entryPrice
  ) {
    rewardPerShareNative = input.targetPrice - input.entryPrice;
    const exitFeeMad = shares * input.targetPrice * fx * feeRate;
    potentialProfitMad = shares * rewardPerShareNative * fx - estimatedFeeMad - exitFeeMad;
    riskRewardRatio = maxLossMad > 0 ? potentialProfitMad / maxLossMad : null;
  }

  const availCash = Number.isFinite(input.availableCashMad) ? (input.availableCashMad as number) : 0;
  const safeToSpend = Number.isFinite(input.safeToSpendMad) ? (input.safeToSpendMad as number) : 0;
  const totalOutlayMad = totalCostMad + estimatedFeeMad;
  const exceedsCash = availCash > 0 ? totalOutlayMad > availCash : true;
  const exceedsSafeToSpend = totalOutlayMad > availCash + Math.max(0, safeToSpend);

  let affordabilityNote = 'Covered by live investable cash.';
  if (exceedsCash && !exceedsSafeToSpend) {
    const shortfall = round2(totalOutlayMad - availCash);
    affordabilityNote = `Needs ${shortfall.toLocaleString('en-US')} MAD transfer from Safe-to-Spend.`;
  } else if (exceedsSafeToSpend) {
    const shortfall = round2(totalOutlayMad - (availCash + Math.max(0, safeToSpend)));
    affordabilityNote = `Exceeds investable cash + Safe-to-Spend by ${shortfall.toLocaleString('en-US')} MAD.`;
  }

  return {
    valid: true,
    riskBudgetMad: round2(riskBudgetMad),
    riskPerShareNative: round4(riskPerShareNative),
    riskPerShareMad: round2(riskPerShareNative * fx),
    stopDistancePercent: round2(stopDistancePercent),
    shares,
    totalCostNative: round2(totalCostNative),
    totalCostMad: round2(totalCostMad),
    estimatedFeeMad: round2(estimatedFeeMad),
    maxLossMad: round2(maxLossMad),
    rewardPerShareNative: rewardPerShareNative !== null ? round4(rewardPerShareNative) : null,
    potentialProfitMad: potentialProfitMad !== null ? round2(potentialProfitMad) : null,
    riskRewardRatio: riskRewardRatio !== null ? round2(riskRewardRatio) : null,
    positionWeightPercent: round2(positionWeightPercent),
    exceedsCash,
    exceedsSafeToSpend,
    affordabilityNote,
  };
}

export interface AverageDownInput {
  currentShares: number;
  currentAvgCost: number;
  currentPrice: number;
  buyPrice: number;
  mode: 'amount_native' | 'amount_mad' | 'shares';
  value: number;
  totalPortfolioValueMad: number;
  fxRateToMad: number;
  feeRate?: number;
}

export interface AverageDownResult {
  valid: boolean;
  error?: string;
  addedShares: number;
  addedCostNative: number;
  addedCostMad: number;
  estimatedFeeMad: number;
  newTotalShares: number;
  newAvgCost: number;
  avgCostChangePercent: number;
  newBreakevenPrice: number;
  currentDistanceToBreakevenPct: number;
  newDistanceToBreakevenPct: number;
  newPortfolioWeightPct: number;
}

export function simulateAverageDown(input: AverageDownInput): AverageDownResult {
  const empty = (error: string): AverageDownResult => ({
    valid: false,
    error,
    addedShares: 0,
    addedCostNative: 0,
    addedCostMad: 0,
    estimatedFeeMad: 0,
    newTotalShares: 0,
    newAvgCost: 0,
    avgCostChangePercent: 0,
    newBreakevenPrice: 0,
    currentDistanceToBreakevenPct: 0,
    newDistanceToBreakevenPct: 0,
    newPortfolioWeightPct: 0,
  });

  if (!Number.isFinite(input.buyPrice) || input.buyPrice <= 0) {
    return empty('Planned buy price must be greater than 0.');
  }
  if (!Number.isFinite(input.value) || input.value <= 0) {
    return empty('Enter an amount or share count greater than 0.');
  }
  const fx = Number.isFinite(input.fxRateToMad) && input.fxRateToMad > 0 ? input.fxRateToMad : 1;
  const feeRate = Number.isFinite(input.feeRate) && (input.feeRate as number) >= 0 ? (input.feeRate as number) : 0.001;
  const curShares = Math.max(0, Number(input.currentShares) || 0);
  const curAvg = Math.max(0, Number(input.currentAvgCost) || 0);
  const curPrice = input.currentPrice > 0 ? input.currentPrice : input.buyPrice;

  let addedShares = 0;
  let addedCostNative = 0;
  if (input.mode === 'shares') {
    addedShares = input.value;
    addedCostNative = addedShares * input.buyPrice;
  } else if (input.mode === 'amount_mad') {
    addedCostNative = input.value / fx;
    addedShares = addedCostNative / input.buyPrice;
  } else {
    addedCostNative = input.value;
    addedShares = addedCostNative / input.buyPrice;
  }

  const addedCostMad = addedCostNative * fx;
  const estimatedFeeMad = addedCostMad * feeRate;
  const newTotalShares = curShares + addedShares;
  const newAvgCost = newTotalShares > 0 ? (curShares * curAvg + addedCostNative) / newTotalShares : input.buyPrice;
  const avgCostChangePercent = curAvg > 0 ? ((newAvgCost - curAvg) / curAvg) * 100 : 0;

  const curBreakeven = curAvg > 0 ? (curAvg * (1 + feeRate)) / (1 - feeRate) : curPrice;
  const newBreakevenPrice = (newAvgCost * (1 + feeRate)) / (1 - feeRate);
  const currentDistanceToBreakevenPct = curPrice > 0 ? ((curBreakeven - curPrice) / curPrice) * 100 : 0;
  const newDistanceToBreakevenPct = curPrice > 0 ? ((newBreakevenPrice - curPrice) / curPrice) * 100 : 0;

  const nextPosValMad = newTotalShares * curPrice * fx;
  const denom = Math.max(input.totalPortfolioValueMad, nextPosValMad, 1);
  const newPortfolioWeightPct = (nextPosValMad / denom) * 100;

  return {
    valid: true,
    addedShares: round4(addedShares),
    addedCostNative: round2(addedCostNative),
    addedCostMad: round2(addedCostMad),
    estimatedFeeMad: round2(estimatedFeeMad),
    newTotalShares: round4(newTotalShares),
    newAvgCost: round4(newAvgCost),
    avgCostChangePercent: round2(avgCostChangePercent),
    newBreakevenPrice: round4(newBreakevenPrice),
    currentDistanceToBreakevenPct: round2(currentDistanceToBreakevenPct),
    newDistanceToBreakevenPct: round2(newDistanceToBreakevenPct),
    newPortfolioWeightPct: round2(newPortfolioWeightPct),
  };
}

export interface TrimExitInput {
  currentShares: number;
  avgCost: number;
  sellPrice: number;
  mode: 'percent' | 'shares';
  value: number;
  fxRateToMad: number;
  feeRate?: number;
}

export interface TrimExitResult {
  valid: boolean;
  error?: string;
  sharesToSell: number;
  grossProceedsNative: number;
  grossProceedsMad: number;
  feeMad: number;
  netProceedsMad: number;
  costBasisSoldMad: number;
  realizedPnlMad: number;
  realizedPnlPercent: number;
  remainingShares: number;
  remainingCostBasisMad: number;
  effectiveRemainingCostPerShare: number;
  isHouseMoney: boolean;
}

export function simulateTrimExit(input: TrimExitInput): TrimExitResult {
  const empty = (error: string): TrimExitResult => ({
    valid: false,
    error,
    sharesToSell: 0,
    grossProceedsNative: 0,
    grossProceedsMad: 0,
    feeMad: 0,
    netProceedsMad: 0,
    costBasisSoldMad: 0,
    realizedPnlMad: 0,
    realizedPnlPercent: 0,
    remainingShares: 0,
    remainingCostBasisMad: 0,
    effectiveRemainingCostPerShare: 0,
    isHouseMoney: false,
  });

  if (!Number.isFinite(input.currentShares) || input.currentShares <= 0) {
    return empty('Current shares must be greater than 0.');
  }
  if (!Number.isFinite(input.sellPrice) || input.sellPrice <= 0) {
    return empty('Target sell price must be greater than 0.');
  }
  if (!Number.isFinite(input.value) || input.value <= 0) {
    return empty('Enter a share count or percentage greater than 0.');
  }
  const sharesToSell =
    input.mode === 'percent'
      ? input.currentShares * (Math.min(100, input.value) / 100)
      : Math.min(input.currentShares, input.value);

  if (sharesToSell <= 0) {
    return empty('Shares to sell must be greater than 0.');
  }

  const fx = Number.isFinite(input.fxRateToMad) && input.fxRateToMad > 0 ? input.fxRateToMad : 1;
  const feeRate = Number.isFinite(input.feeRate) && (input.feeRate as number) >= 0 ? (input.feeRate as number) : 0.001;
  const avgCost = Math.max(0, Number(input.avgCost) || 0);

  const grossProceedsNative = sharesToSell * input.sellPrice;
  const grossProceedsMad = grossProceedsNative * fx;
  const feeMad = grossProceedsMad * feeRate;
  const netProceedsMad = grossProceedsMad - feeMad;
  const costBasisSoldMad = sharesToSell * avgCost * fx;
  const realizedPnlMad = netProceedsMad - costBasisSoldMad;
  const realizedPnlPercent = costBasisSoldMad > 0 ? (realizedPnlMad / costBasisSoldMad) * 100 : 0;

  const remainingShares = Math.max(0, input.currentShares - sharesToSell);
  const totalOriginalCostMad = input.currentShares * avgCost * fx;
  const netCapitalLeftAtRiskMad = totalOriginalCostMad - netProceedsMad;
  const isHouseMoney = remainingShares > 0.0001 && netCapitalLeftAtRiskMad <= 0;
  const remainingCostBasisMad = remainingShares * avgCost * fx;
  const effectiveRemainingCostPerShare =
    remainingShares > 0.0001 ? Math.max(0, netCapitalLeftAtRiskMad / (remainingShares * fx)) : 0;

  return {
    valid: true,
    sharesToSell: round4(sharesToSell),
    grossProceedsNative: round2(grossProceedsNative),
    grossProceedsMad: round2(grossProceedsMad),
    feeMad: round2(feeMad),
    netProceedsMad: round2(netProceedsMad),
    costBasisSoldMad: round2(costBasisSoldMad),
    realizedPnlMad: round2(realizedPnlMad),
    realizedPnlPercent: round2(realizedPnlPercent),
    remainingShares: round4(remainingShares),
    remainingCostBasisMad: round2(remainingCostBasisMad),
    effectiveRemainingCostPerShare: round4(effectiveRemainingCostPerShare),
    isHouseMoney,
  };
}

export interface BreakevenInput {
  entryPrice: number;
  shares: number;
  entryFeePercent: number;
  exitFeePercent: number;
  fxEntryRate: number;
  fxExitRate: number;
}

export interface BreakevenResult {
  valid: boolean;
  error?: string;
  grossCostMad: number;
  entryFeeMad: number;
  exitFeeMad: number;
  totalFeesMad: number;
  breakevenPriceNative: number;
  requiredMovePercent: number;
  fxImpactPercent: number;
}

export function calculateBreakeven(input: BreakevenInput): BreakevenResult {
  const empty = (error: string): BreakevenResult => ({
    valid: false,
    error,
    grossCostMad: 0,
    entryFeeMad: 0,
    exitFeeMad: 0,
    totalFeesMad: 0,
    breakevenPriceNative: 0,
    requiredMovePercent: 0,
    fxImpactPercent: 0,
  });

  if (!Number.isFinite(input.entryPrice) || input.entryPrice <= 0) {
    return empty('Entry price must be greater than 0.');
  }
  if (!Number.isFinite(input.shares) || input.shares <= 0) {
    return empty('Shares must be greater than 0.');
  }
  const fxIn = input.fxEntryRate > 0 ? input.fxEntryRate : 1;
  const fxOut = input.fxExitRate > 0 ? input.fxExitRate : fxIn;
  const eFee = Math.max(0, Math.min(20, input.entryFeePercent)) / 100;
  const xFee = Math.max(0, Math.min(20, input.exitFeePercent)) / 100;
  if (xFee >= 1) return empty('Exit fee cannot be 100% or more.');

  const grossCostMad = input.entryPrice * input.shares * fxIn;
  const entryFeeMad = grossCostMad * eFee;
  const totalOutlayMad = grossCostMad + entryFeeMad;
  const breakevenPriceNative = totalOutlayMad / (input.shares * fxOut * (1 - xFee));
  const exitFeeMad = breakevenPriceNative * input.shares * fxOut * xFee;
  const requiredMovePercent = ((breakevenPriceNative - input.entryPrice) / input.entryPrice) * 100;
  const fxImpactPercent = ((fxOut - fxIn) / fxIn) * 100;

  return {
    valid: true,
    grossCostMad: round2(grossCostMad),
    entryFeeMad: round2(entryFeeMad),
    exitFeeMad: round2(exitFeeMad),
    totalFeesMad: round2(entryFeeMad + exitFeeMad),
    breakevenPriceNative: round4(breakevenPriceNative),
    requiredMovePercent: round2(requiredMovePercent),
    fxImpactPercent: round2(fxImpactPercent),
  };
}

export interface RebalanceRow {
  positionId: string;
  ticker: string;
  companyName: string;
  currency: string;
  currentValueMad: number;
  currentWeightPct: number;
  targetWeightPct: number;
  driftPct: number;
  deltaMad: number;
  deltaShares: number;
  action: 'BUY' | 'SELL' | 'HOLD';
}

export function computeRebalancePlan(params: {
  positions: {
    id: string;
    ticker: string;
    companyName: string;
    currency: string;
    currentPriceNum: number;
    marketValueMad: number;
    targetWeightPct: number;
  }[];
  cashToDeployMad: number;
  mode: 'full' | 'cash_only';
  rates: FxRatesInput;
}): {
  rows: RebalanceRow[];
  totalTargetWeightPct: number;
  totalCurrentValueMad: number;
  projectedTotalValueMad: number;
  totalBuyMad: number;
  totalSellMad: number;
} {
  const cash = Math.max(0, Number(params.cashToDeployMad) || 0);
  const totalCurrentValueMad = params.positions.reduce((s, p) => s + Math.max(0, p.marketValueMad), 0);
  const projectedTotalValueMad = totalCurrentValueMad + cash;
  const totalTargetWeightPct = round2(
    params.positions.reduce((s, p) => s + Math.max(0, p.targetWeightPct), 0)
  );

  if (params.positions.length === 0 || totalTargetWeightPct <= 0) {
    return {
      rows: [],
      totalTargetWeightPct,
      totalCurrentValueMad: round2(totalCurrentValueMad),
      projectedTotalValueMad: round2(projectedTotalValueMad),
      totalBuyMad: 0,
      totalSellMad: 0,
    };
  }

  const normalized = params.positions.map((p) => ({
    ...p,
    normWeight: Math.max(0, p.targetWeightPct) / totalTargetWeightPct,
  }));

  const rawDeltas = normalized.map((p) => {
    const targetVal = projectedTotalValueMad * p.normWeight;
    return targetVal - Math.max(0, p.marketValueMad);
  });

  let finalDeltas = rawDeltas;
  if (params.mode === 'cash_only') {
    const positiveSum = rawDeltas.reduce((s, d) => s + (d > 0 ? d : 0), 0);
    if (positiveSum > 0 && cash > 0) {
      finalDeltas = rawDeltas.map((d) => (d > 0 ? (d / positiveSum) * cash : 0));
    } else {
      finalDeltas = normalized.map(() => 0);
    }
  }

  let totalBuyMad = 0;
  let totalSellMad = 0;

  const rows: RebalanceRow[] = normalized.map((p, i) => {
    const deltaMad = round2(finalDeltas[i]);
    if (deltaMad > 0) totalBuyMad += deltaMad;
    else if (deltaMad < 0) totalSellMad += Math.abs(deltaMad);

    const currentWeightPct =
      totalCurrentValueMad > 0 ? round2((p.marketValueMad / totalCurrentValueMad) * 100) : 0;
    const targetWeightPct = round2(p.normWeight * 100);
    const fx = rateToMad(p.currency, params.rates);
    const sharePriceMad = p.currentPriceNum * fx;
    const deltaShares = sharePriceMad > 0 ? round4(deltaMad / sharePriceMad) : 0;
    const action: 'BUY' | 'SELL' | 'HOLD' =
      deltaMad >= 1 ? 'BUY' : deltaMad <= -1 ? 'SELL' : 'HOLD';

    return {
      positionId: p.id,
      ticker: p.ticker,
      companyName: p.companyName,
      currency: p.currency,
      currentValueMad: round2(p.marketValueMad),
      currentWeightPct,
      targetWeightPct,
      driftPct: round2(currentWeightPct - targetWeightPct),
      deltaMad,
      deltaShares,
      action,
    };
  });

  return {
    rows: rows.sort((a, b) => b.deltaMad - a.deltaMad),
    totalTargetWeightPct,
    totalCurrentValueMad: round2(totalCurrentValueMad),
    projectedTotalValueMad: round2(projectedTotalValueMad),
    totalBuyMad: round2(totalBuyMad),
    totalSellMad: round2(totalSellMad),
  };
}

export function isStockOrEtfPosition(pos: Pick<StockPosition, 'ticker' | 'market' | 'sector'>): boolean {
  return isManualPositionEquity(pos);
}

export function isCashOrStablePosition(pos: Pick<StockPosition, 'ticker' | 'market' | 'sector'>): boolean {
  const cls = classifyAssetClass({ ticker: pos.ticker, market: pos.market, sector: pos.sector });
  return cls === 'STABLECOIN' || (pos.sector || '').toLowerCase().includes('stablecoin');
}
