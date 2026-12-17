// Pure P2P & FX Funding Reconciliation Engine
// Measures the real gap between bank MAD transfers and actual USDT/USDC/USD received
// via Binance P2P (C2C) or user-recorded funding receipts, plus any USDT <-> USDC/USD Convert spread.
// Zero side effects, no DOM/Node dependencies.

import type {
  BinanceP2pOrderRecord,
  BinanceStableConversionRecord,
  FundingChannel,
  FundingConversionSummary,
  FundingReceivedAsset,
  InvestmentFundingReceipt,
  UnmatchedP2pOrder,
  WalletCapitalFlowEntry,
} from '../types/index.js';

const USD_STABLES = new Set(['USDT', 'USDC', 'FDUSD', 'USD', 'BUSD', 'TUSD', 'DAI', 'USDP', 'PYUSD']);
const EUR_STABLES = new Set(['EUR', 'EURC', 'EURI', 'AEUR']);

const ALLOWED_CHANNELS = new Set<FundingChannel>(['P2P', 'CARD', 'WIRE', 'CRYPTO', 'OTHER']);
const ALLOWED_ASSETS = new Set<FundingReceivedAsset>(['USDT', 'USDC', 'FDUSD', 'USD', 'EUR']);

const MAX_MATCH_FIAT_DIFF_MAD = 1.0;
const MAX_MATCH_TIME_DIFF_MS = 72 * 60 * 60 * 1000; // 72 hours (handles weekend bank clearing / delayed logging)

function r2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function r4(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10000) / 10000;
}

function toNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toMs(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    return v < 1e11 ? Math.round(v * 1000) : Math.round(v);
  }
  if (typeof v === 'string' && v.trim()) {
    const asNum = Number(v);
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum < 1e11 ? Math.round(asNum * 1000) : Math.round(asNum);
    }
    const parsed = Date.parse(v);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function normalizeFundingChannel(raw: unknown): FundingChannel {
  const s = String(raw || 'P2P').trim().toUpperCase() as FundingChannel;
  return ALLOWED_CHANNELS.has(s) ? s : 'P2P';
}

export function normalizeFundingAsset(raw: unknown): FundingReceivedAsset {
  const s = String(raw || 'USDT').trim().toUpperCase() as FundingReceivedAsset;
  return ALLOWED_ASSETS.has(s) ? s : 'USDT';
}

/**
 * Extracts raw order records from Binance C2C order history response.
 * Supports both `{ data: [...] }` and `{ data: { data: [...] } }` shapes.
 */
export function extractBinanceC2cRows(payload: unknown): Record<string, unknown>[] {
  if (!payload) return [];
  if (Array.isArray(payload)) {
    return payload.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
  }
  if (typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.data)) {
      return obj.data.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
    }
    if (obj.data && typeof obj.data === 'object') {
      const inner = obj.data as Record<string, unknown>;
      if (Array.isArray(inner.data)) {
        return inner.data.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
      }
      if (Array.isArray(inner.list)) {
        return inner.list.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
      }
    }
    if (Array.isArray(obj.list)) {
      return obj.list.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
    }
  }
  return [];
}

/**
 * Parses a single Binance C2C/P2P order row.
 * By default strictly returns COMPLETED orders so cancelled/expired attempts never distort totals.
 */
export function parseBinanceC2cOrderRow(
  raw: unknown,
  includeNonCompleted = false
): BinanceP2pOrderRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const orderStatus = String(r.orderStatus ?? '').trim().toUpperCase();
  if (!includeNonCompleted && orderStatus !== 'COMPLETED') return null;

  const orderNumber = String(r.orderNumber ?? '').trim();
  const tradeTypeRaw = String(r.tradeType ?? '').trim().toUpperCase();
  if (!orderNumber || (tradeTypeRaw !== 'BUY' && tradeTypeRaw !== 'SELL')) return null;

  const asset = String(r.asset ?? '').trim().toUpperCase();
  const fiat = String(r.fiat ?? '').trim().toUpperCase();
  const cryptoAmount = toNum(r.amount, 0);
  const fiatAmount = toNum(r.totalPrice, 0);
  const unitPrice = toNum(r.unitPrice, cryptoAmount > 0 ? fiatAmount / cryptoAmount : 0);
  const commission = Math.max(0, toNum(r.commission, toNum(r.takerCommission, 0)));
  const createTime = toMs(r.createTime ?? r.updateTime ?? r.time);

  if (!asset || !fiat || cryptoAmount <= 0 || fiatAmount <= 0 || !createTime) return null;

  // For BUY orders, any crypto commission reduces the net USDT/crypto credited to Funding wallet.
  const netCryptoAmount =
    tradeTypeRaw === 'BUY' ? Math.max(0, cryptoAmount - commission) : cryptoAmount;

  return {
    orderNumber,
    tradeType: tradeTypeRaw,
    asset,
    fiat,
    cryptoAmount: r4(cryptoAmount),
    commission: r4(commission),
    netCryptoAmount: r4(netCryptoAmount),
    fiatAmount: r2(fiatAmount),
    unitPrice: r4(unitPrice),
    orderStatus: orderStatus || 'COMPLETED',
    createTime,
    createdAt: new Date(createTime).toISOString(),
    payMethodName: typeof r.payMethodName === 'string' && r.payMethodName.trim() ? r.payMethodName.trim() : null,
    counterPartNickName:
      typeof r.counterPartNickName === 'string' && r.counterPartNickName.trim()
        ? r.counterPartNickName.trim()
        : null,
  };
}

/**
 * Parses a Binance Convert row that swaps between two distinct stablecoins/fiat (e.g. USDT -> USDC).
 * Lets the UI quantify whether any gap came from converting USDT to USDC/USD vs P2P MAD -> USDT.
 */
export function parseStablecoinConvertRow(
  raw: unknown,
  eurToUsd = 1.08
): BinanceStableConversionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.orderStatus !== undefined && r.orderStatus !== null && String(r.orderStatus).trim() !== '') {
    if (String(r.orderStatus).trim().toUpperCase() !== 'SUCCESS') return null;
  }

  const fromAsset = String(r.fromAsset ?? '').trim().toUpperCase();
  const toAsset = String(r.toAsset ?? '').trim().toUpperCase();
  const fromAmount = toNum(r.fromAmount, 0);
  const toAmount = toNum(r.toAmount, 0);
  const createTime = toMs(r.createTime ?? r.time ?? r.createdAt);

  if (!fromAsset || !toAsset || fromAsset === toAsset || fromAmount <= 0 || toAmount <= 0 || !createTime) {
    return null;
  }

  const toUsd = (amt: number, asset: string): number | null => {
    if (USD_STABLES.has(asset)) return amt;
    if (EUR_STABLES.has(asset)) return amt * (eurToUsd > 0 ? eurToUsd : 1.08);
    return null;
  };

  const fromUsd = toUsd(fromAmount, fromAsset);
  const outUsd = toUsd(toAmount, toAsset);
  if (fromUsd === null || outUsd === null) return null;

  const orderId = String(r.orderId ?? r.quoteId ?? `conv-${createTime}-${fromAsset}-${toAsset}`).trim();
  const spreadUsd = outUsd - fromUsd;

  return {
    orderId,
    fromAsset,
    toAsset,
    fromAmount: r4(fromAmount),
    toAmount: r4(toAmount),
    spreadUsd: r4(spreadUsd),
    createTime,
    createdAt: new Date(createTime).toISOString(),
  };
}

export interface ReconcileP2pFundingInput {
  flows: WalletCapitalFlowEntry[];
  receipts?: InvestmentFundingReceipt[];
  p2pOrders?: BinanceP2pOrderRecord[];
  stablecoinConversions?: BinanceStableConversionRecord[];
  rates: {
    USD_TO_MAD: number;
    EUR_TO_MAD?: number;
  };
  binanceP2pAvailable?: boolean;
}

export interface ReconcileP2pFundingResult {
  flows: WalletCapitalFlowEntry[];
  summary: FundingConversionSummary;
}

function stableAmountToUsd(amount: number, asset: string, usdToMad: number, eurToMad: number): number | null {
  const a = (asset || 'USDT').trim().toUpperCase();
  if (USD_STABLES.has(a)) return amount;
  if (EUR_STABLES.has(a)) return amount * (eurToMad / usdToMad);
  return null;
}

/**
 * Matches local bank <-> investment wallet transfers against:
 *   1. Explicit user-saved funding receipts (highest precedence)
 *   2. Live Binance P2P (C2C) completed MAD orders (greedy closest fiat amount + time, 1-to-1)
 *
 * Returns enriched capital flows and an exact aggregate FundingConversionSummary.
 * Never mutates the original bank MAD amounts so bank wallet balances stay exact.
 */
export function reconcileP2pFundingFlows(input: ReconcileP2pFundingInput): ReconcileP2pFundingResult {
  const usdToMad = input.rates.USD_TO_MAD > 0 ? input.rates.USD_TO_MAD : 9.95;
  const eurToMad = input.rates.EUR_TO_MAD && input.rates.EUR_TO_MAD > 0 ? input.rates.EUR_TO_MAD : 10.82;

  const receiptsByTxId = new Map<string, InvestmentFundingReceipt>();
  const usedOrderNumbers = new Set<string>();

  for (const rec of input.receipts || []) {
    if (!rec?.transactionId || !Number.isFinite(rec.receivedAmount) || rec.receivedAmount <= 0) continue;
    receiptsByTxId.set(rec.transactionId, rec);
    if (rec.externalOrderId && rec.externalOrderId.trim()) {
      usedOrderNumbers.add(rec.externalOrderId.trim());
    }
  }

  // Deduplicate completed MAD P2P orders with USD/EUR stablecoin/fiat legs
  const p2pByOrderNum = new Map<string, BinanceP2pOrderRecord>();
  for (const ord of input.p2pOrders || []) {
    if (!ord?.orderNumber) continue;
    if (ord.orderStatus && ord.orderStatus.toUpperCase() !== 'COMPLETED') continue;
    if (!p2pByOrderNum.has(ord.orderNumber)) {
      p2pByOrderNum.set(ord.orderNumber, ord);
    }
  }
  const allCompletedP2p = Array.from(p2pByOrderNum.values()).sort((a, b) => b.createTime - a.createTime);
  const matchableP2p = allCompletedP2p.filter(
    (o) =>
      o.fiat.toUpperCase() === 'MAD' &&
      !usedOrderNumbers.has(o.orderNumber) &&
      stableAmountToUsd(o.netCryptoAmount, o.asset, usdToMad, eurToMad) !== null
  );

  // Build candidate (flowIndex, orderNumber) pairs for greedy optimal 1-to-1 matching
  const candidates: Array<{
    flowIdx: number;
    orderNumber: string;
    fiatDiff: number;
    timeDiffMs: number;
  }> = [];

  input.flows.forEach((flow, flowIdx) => {
    if (flow.direction !== 'DEPOSIT_TO_INVESTMENT' && flow.direction !== 'WITHDRAWAL_TO_BANK') return;
    if (receiptsByTxId.has(flow.id)) return;
    if (!Number.isFinite(flow.amountMad) || flow.amountMad <= 0) return;

    const expectedSide = flow.direction === 'DEPOSIT_TO_INVESTMENT' ? 'BUY' : 'SELL';
    const flowMs = toMs(flow.createdAt);

    for (const ord of matchableP2p) {
      if (ord.tradeType !== expectedSide) continue;
      const fiatDiff = Math.abs(ord.fiatAmount - flow.amountMad);
      if (fiatDiff > MAX_MATCH_FIAT_DIFF_MAD) continue;
      const timeDiffMs = flowMs > 0 ? Math.abs(ord.createTime - flowMs) : Number.MAX_SAFE_INTEGER;
      if (timeDiffMs > MAX_MATCH_TIME_DIFF_MS) continue;
      candidates.push({ flowIdx, orderNumber: ord.orderNumber, fiatDiff, timeDiffMs });
    }
  });

  candidates.sort((a, b) => {
    if (Math.abs(a.fiatDiff - b.fiatDiff) > 0.001) return a.fiatDiff - b.fiatDiff;
    return a.timeDiffMs - b.timeDiffMs;
  });

  const autoMatchedByFlowIdx = new Map<number, BinanceP2pOrderRecord>();
  for (const c of candidates) {
    if (autoMatchedByFlowIdx.has(c.flowIdx) || usedOrderNumbers.has(c.orderNumber)) continue;
    const ord = p2pByOrderNum.get(c.orderNumber);
    if (!ord) continue;
    autoMatchedByFlowIdx.set(c.flowIdx, ord);
    usedOrderNumbers.add(c.orderNumber);
  }

  let totalDepositCount = 0;
  let matchedDepositCount = 0;
  let totalBankDepositedMad = 0;
  let matchedDepositedMad = 0;
  let totalBankDepositedSpotUsd = 0;
  let matchedSpotExpectedUsd = 0;
  let matchedActualReceivedUsd = 0;
  let p2pFxGapUsd = 0;
  let p2pFxGapMad = 0;

  let withdrawalCount = 0;
  let matchedWithdrawalCount = 0;
  let totalBankWithdrawnMad = 0;
  let matchedWithdrawnMad = 0;
  let matchedWithdrawnUsd = 0;
  let withdrawalFxGapUsd = 0;
  let withdrawalFxGapMad = 0;
  const matchedDepositAssets = new Set<string>();

  let hasAnyTrackedReceipt = false;

  const enrichedFlows: WalletCapitalFlowEntry[] = input.flows.map((flow, idx) => {
    if (flow.direction !== 'DEPOSIT_TO_INVESTMENT' && flow.direction !== 'WITHDRAWAL_TO_BANK') {
      return flow;
    }

    const isDeposit = flow.direction === 'DEPOSIT_TO_INVESTMENT';
    const amountMad = Math.max(0, toNum(flow.amountMad, 0));
    const manualReceipt = receiptsByTxId.get(flow.id) || null;
    const linkedP2p =
      (manualReceipt?.externalOrderId ? p2pByOrderNum.get(manualReceipt.externalOrderId.trim()) : null) ||
      autoMatchedByFlowIdx.get(idx) ||
      null;

    if (isDeposit) {
      totalDepositCount += 1;
      totalBankDepositedMad += amountMad;
    } else {
      withdrawalCount += 1;
      totalBankWithdrawnMad += amountMad;
    }

    const spotRate =
      manualReceipt?.spotUsdToMad && manualReceipt.spotUsdToMad > 0
        ? manualReceipt.spotUsdToMad
        : usdToMad;
    const spotExpectedUsd = amountMad / spotRate;

    if (isDeposit) {
      totalBankDepositedSpotUsd += spotExpectedUsd;
    }

    if (manualReceipt) {
      const asset = normalizeFundingAsset(manualReceipt.receivedAsset);
      const qty = Math.max(0, toNum(manualReceipt.receivedAmount, 0));
      const qtyUsd = stableAmountToUsd(qty, asset, spotRate, eurToMad) ?? qty;
      const effectiveRateMad = qtyUsd > 0 ? amountMad / qtyUsd : null;

      // Deposit: actual USDT received - spot USD expected (negative = paid above spot).
      // Withdrawal: spot USD of MAD received - USDT sold (negative = got less MAD than spot).
      const gapUsd = isDeposit ? qtyUsd - spotExpectedUsd : spotExpectedUsd - qtyUsd;
      const gapMad = gapUsd * spotRate;
      const denomUsd = isDeposit ? spotExpectedUsd : qtyUsd;
      const gapPct = denomUsd > 0 ? (gapUsd / denomUsd) * 100 : 0;

      hasAnyTrackedReceipt = true;
      if (isDeposit) {
        matchedDepositCount += 1;
        matchedDepositedMad += amountMad;
        matchedSpotExpectedUsd += spotExpectedUsd;
        matchedActualReceivedUsd += qtyUsd;
        p2pFxGapUsd += gapUsd;
        p2pFxGapMad += gapMad;
        matchedDepositAssets.add(asset);
      } else {
        matchedWithdrawalCount += 1;
        matchedWithdrawnMad += amountMad;
        matchedWithdrawnUsd += qtyUsd;
        withdrawalFxGapUsd += gapUsd;
        withdrawalFxGapMad += gapMad;
      }

      return {
        ...flow,
        amountUsd: r2(spotExpectedUsd),
        spotExpectedUsd: r2(spotExpectedUsd),
        actualReceivedAmount: r4(qty),
        actualReceivedAsset: asset,
        actualReceivedUsd: r2(qtyUsd),
        effectiveRateMad: effectiveRateMad !== null ? r4(effectiveRateMad) : null,
        spotRateUsed: r4(spotRate),
        fxGapUsd: r2(gapUsd),
        fxGapMad: r2(gapMad),
        fxGapPercent: r2(gapPct),
        fundingSource: 'manual_receipt',
        fundingChannel: normalizeFundingChannel(manualReceipt.channel),
        externalOrderId: manualReceipt.externalOrderId || null,
        fundingFeeAmount: manualReceipt.feeAmount ?? null,
        fundingNotes: manualReceipt.notes || null,
        payMethodName: linkedP2p?.payMethodName || null,
        counterPartNickName: linkedP2p?.counterPartNickName || null,
      };
    }

    if (linkedP2p) {
      const qty = linkedP2p.netCryptoAmount;
      const qtyUsd = stableAmountToUsd(qty, linkedP2p.asset, usdToMad, eurToMad) ?? qty;
      const effectiveRateMad = qtyUsd > 0 ? amountMad / qtyUsd : null;
      const gapUsd = isDeposit ? qtyUsd - spotExpectedUsd : spotExpectedUsd - qtyUsd;
      const gapMad = gapUsd * usdToMad;
      const denomUsd = isDeposit ? spotExpectedUsd : qtyUsd;
      const gapPct = denomUsd > 0 ? (gapUsd / denomUsd) * 100 : 0;

      hasAnyTrackedReceipt = true;
      if (isDeposit) {
        matchedDepositCount += 1;
        matchedDepositedMad += amountMad;
        matchedSpotExpectedUsd += spotExpectedUsd;
        matchedActualReceivedUsd += qtyUsd;
        p2pFxGapUsd += gapUsd;
        p2pFxGapMad += gapMad;
        matchedDepositAssets.add(linkedP2p.asset.toUpperCase());
      } else {
        matchedWithdrawalCount += 1;
        matchedWithdrawnMad += amountMad;
        matchedWithdrawnUsd += qtyUsd;
        withdrawalFxGapUsd += gapUsd;
        withdrawalFxGapMad += gapMad;
      }

      return {
        ...flow,
        amountUsd: r2(spotExpectedUsd),
        spotExpectedUsd: r2(spotExpectedUsd),
        actualReceivedAmount: r4(qty),
        actualReceivedAsset: linkedP2p.asset,
        actualReceivedUsd: r2(qtyUsd),
        effectiveRateMad: effectiveRateMad !== null ? r4(effectiveRateMad) : null,
        spotRateUsed: r4(usdToMad),
        fxGapUsd: r2(gapUsd),
        fxGapMad: r2(gapMad),
        fxGapPercent: r2(gapPct),
        fundingSource: 'binance_p2p',
        fundingChannel: 'P2P',
        externalOrderId: linkedP2p.orderNumber,
        fundingFeeAmount: linkedP2p.commission > 0 ? linkedP2p.commission : null,
        fundingNotes: null,
        payMethodName: linkedP2p.payMethodName || null,
        counterPartNickName: linkedP2p.counterPartNickName || null,
      };
    }

    // Unmatched flow — clearly marked as spot estimate
    return {
      ...flow,
      amountUsd: r2(spotExpectedUsd),
      spotExpectedUsd: r2(spotExpectedUsd),
      actualReceivedAmount: null,
      actualReceivedAsset: null,
      actualReceivedUsd: null,
      effectiveRateMad: null,
      spotRateUsed: r4(usdToMad),
      fxGapUsd: null,
      fxGapMad: null,
      fxGapPercent: null,
      fundingSource: 'spot_estimate',
      fundingChannel: null,
      externalOrderId: null,
      fundingFeeAmount: null,
      fundingNotes: null,
    };
  });

  // Deduplicate stablecoin Convert rows and sum spread
  const seenConv = new Set<string>();
  let stablecoinConversionCount = 0;
  let stablecoinConversionGapUsd = 0;
  for (const conv of input.stablecoinConversions || []) {
    if (!conv?.orderId || seenConv.has(conv.orderId)) continue;
    seenConv.add(conv.orderId);
    stablecoinConversionCount += 1;
    stablecoinConversionGapUsd += toNum(conv.spreadUsd, 0);
  }
  const stablecoinConversionGapMad = stablecoinConversionGapUsd * usdToMad;

  // Unmatched Binance P2P MAD orders (helpful when user hasn't logged a local bank transfer yet)
  const unmatchedP2pOrders: UnmatchedP2pOrder[] = allCompletedP2p
    .filter((o) => !usedOrderNumbers.has(o.orderNumber) && o.fiat.toUpperCase() === 'MAD')
    .slice(0, 20)
    .map((order) => {
      const spotExpUsd = order.fiatAmount / usdToMad;
      const qtyUsd = stableAmountToUsd(order.netCryptoAmount, order.asset, usdToMad, eurToMad) ?? 0;
      const isBuy = order.tradeType === 'BUY';
      const gapUsd = isBuy ? qtyUsd - spotExpUsd : spotExpUsd - qtyUsd;
      const gapMad = gapUsd * usdToMad;
      const denom = isBuy ? spotExpUsd : qtyUsd;
      const gapPct = denom > 0 ? (gapUsd / denom) * 100 : 0;
      const effRate = qtyUsd > 0 ? order.fiatAmount / qtyUsd : order.unitPrice;
      return {
        order,
        spotExpectedUsd: r2(spotExpUsd),
        fxGapUsd: r2(gapUsd),
        fxGapMad: r2(gapMad),
        fxGapPercent: r2(gapPct),
        ratePremiumMadPerUsd: r4(effRate - usdToMad),
      };
    });

  const unmatchedDepositedMad = Math.max(0, totalBankDepositedMad - matchedDepositedMad);
  const unmatchedDepositCount = Math.max(0, totalDepositCount - matchedDepositCount);
  const weightedEffectiveRateMadPerUsd =
    matchedActualReceivedUsd > 0 ? matchedDepositedMad / matchedActualReceivedUsd : null;
  const weightedSpotRate =
    matchedSpotExpectedUsd > 0 ? matchedDepositedMad / matchedSpotExpectedUsd : usdToMad;
  const ratePremiumMadPerUsd =
    weightedEffectiveRateMadPerUsd !== null ? weightedEffectiveRateMadPerUsd - weightedSpotRate : null;
  const p2pFxGapPercent = matchedSpotExpectedUsd > 0 ? (p2pFxGapUsd / matchedSpotExpectedUsd) * 100 : 0;

  const netFundingFxGapUsd = p2pFxGapUsd + withdrawalFxGapUsd;
  const netFundingFxGapMad = p2pFxGapMad + withdrawalFxGapMad;
  const totalConversionGapUsd = netFundingFxGapUsd + stablecoinConversionGapUsd;
  const totalConversionGapMad = netFundingFxGapMad + stablecoinConversionGapMad;

  const estimatedTotalReceivedUsd = matchedActualReceivedUsd + unmatchedDepositedMad / usdToMad;
  const estimatedTotalReceivedMad = totalBankDepositedMad + p2pFxGapMad;

  const primaryReceivedAsset =
    matchedDepositAssets.size === 1
      ? Array.from(matchedDepositAssets)[0]
      : matchedDepositAssets.size > 1
      ? 'MIXED'
      : null;

  const summary: FundingConversionSummary = {
    spotUsdToMad: r4(usdToMad),
    totalDepositCount,
    matchedDepositCount,
    unmatchedDepositCount,
    totalBankDepositedMad: r2(totalBankDepositedMad),
    matchedDepositedMad: r2(matchedDepositedMad),
    unmatchedDepositedMad: r2(unmatchedDepositedMad),
    totalBankDepositedSpotUsd: r2(totalBankDepositedSpotUsd),
    matchedSpotExpectedUsd: r2(matchedSpotExpectedUsd),
    matchedActualReceivedUsd: r2(matchedActualReceivedUsd),
    matchedActualReceivedMad: r2(matchedActualReceivedUsd * usdToMad),
    p2pFxGapUsd: r2(p2pFxGapUsd),
    p2pFxGapMad: r2(p2pFxGapMad),
    p2pFxGapPercent: r2(p2pFxGapPercent),
    weightedEffectiveRateMadPerUsd:
      weightedEffectiveRateMadPerUsd !== null ? r4(weightedEffectiveRateMadPerUsd) : null,
    ratePremiumMadPerUsd: ratePremiumMadPerUsd !== null ? r4(ratePremiumMadPerUsd) : null,
    withdrawalCount,
    matchedWithdrawalCount,
    totalBankWithdrawnMad: r2(totalBankWithdrawnMad),
    matchedWithdrawnMad: r2(matchedWithdrawnMad),
    matchedWithdrawnUsd: r2(matchedWithdrawnUsd),
    withdrawalFxGapUsd: r2(withdrawalFxGapUsd),
    withdrawalFxGapMad: r2(withdrawalFxGapMad),
    netFundingFxGapUsd: r2(netFundingFxGapUsd),
    netFundingFxGapMad: r2(netFundingFxGapMad),
    stablecoinConversionCount,
    stablecoinConversionGapUsd: r4(stablecoinConversionGapUsd),
    stablecoinConversionGapMad: r2(stablecoinConversionGapMad),
    totalConversionGapUsd: r2(totalConversionGapUsd),
    totalConversionGapMad: r2(totalConversionGapMad),
    estimatedTotalReceivedUsd: r2(estimatedTotalReceivedUsd),
    estimatedTotalReceivedMad: r2(estimatedTotalReceivedMad),
    primaryReceivedAsset,
    unmatchedP2pOrders,
    binanceP2pOrderCount: allCompletedP2p.length,
    binanceP2pAvailable: Boolean(input.binanceP2pAvailable),
    hasAnyTrackedReceipt,
  };

  return { flows: enrichedFlows, summary };
}
