// Pure Binance Portfolio, Equity History, Valuation & Trade Accounting Engine
// Zero side effects, zero DOM/Node/network dependencies.

import type {
  BinanceAssetCategory,
  BinanceCorporateActionRecord,
  BinanceEquityOrderRecord,
  BinanceFeeSource,
  BinancePersonalTrade,
  BinancePriceSource,
  BinanceSpotAssetBalance,
  BinanceSymbolTradeSummary,
  BinanceTradeSource,
  BinanceUnitemizedBalance,
  BinanceWalletBreakdownItem,
  PriceFreshnessState,
  StockOrder,
  UnifiedStockHistoryRow,
} from '../types/index.js';
import { classifyAssetClass, normalizeStockTicker } from './stockCategories.js';

export const STABLECOIN_USD_PEGS = new Set<string>([
  'USDT',
  'USDC',
  'FDUSD',
  'BUSD',
  'TUSD',
  'USDP',
  'DAI',
  'PYUSD',
  'RLUSD',
  'USD1',
  'USDE',
  'USD',
  'BFUSD',
  'LDUSDT',
  'LDUSDC',
]);

export const FIAT_EUR_PEGS = new Set<string>(['EUR', 'EURI', 'EURC', 'AEUR']);

export const ALL_QUOTE_STABLES = ['USDT', 'USDC', 'FDUSD', 'BUSD', 'TUSD', 'DAI', 'USD', 'EUR', 'EURI'];

const NATURAL_EQ_TICKERS = new Set<string>([
  'EQT',
  'EQIX',
  'EQR',
  'EQH',
  'EQNR',
  'EQBK',
  'EQC',
  'EQS',
  'EQX',
  'EQB',
  'EQ',
  'EQRX',
]);

function r2(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

function r4(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 10000) / 10000;
}

function r6(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 1000000) / 1000000;
}

function r8(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100000000) / 100000000;
}

function toFiniteNum(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function toSafeNumericId(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0) return raw;
  const str = String(raw ?? '').trim();
  if (/^\d{1,15}$/.test(str)) {
    const n = Number(str);
    if (Number.isSafeInteger(n) && n > 0) return n;
  }
  if (!str) return fallback;
  // Deterministic 50-bit FNV-1a-style hash so React keys and dedupe never get NaN
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0) + 1;
}

function toEpochMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    // Convert seconds to ms if obviously Unix seconds
    return raw < 10_000_000_000 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    if (/^\d+$/.test(raw.trim())) {
      const n = Number(raw.trim());
      if (Number.isFinite(n) && n > 0) {
        return n < 10_000_000_000 ? Math.round(n * 1000) : Math.round(n);
      }
    }
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

// ============================================================================
// 1. SYMBOL NORMALIZATION (LD*, EQ_*, EQ_HK_*, EQ*)
// ============================================================================

export interface NormalizedBinanceSymbol {
  rawAsset: string;
  baseAsset: string;
  normalizedTicker: string;
  isEquityPrefixed: boolean;
  isEarnReceipt: boolean;
  marketHint: 'US' | 'HK' | 'CRYPTO' | 'STABLECOIN' | 'UNKNOWN';
}

export function normalizeBinanceAssetSymbol(rawAsset: string): NormalizedBinanceSymbol {
  const raw = String(rawAsset || '').trim().toUpperCase();
  if (!raw) {
    return {
      rawAsset: '',
      baseAsset: '',
      normalizedTicker: '',
      isEquityPrefixed: false,
      isEarnReceipt: false,
      marketHint: 'UNKNOWN',
    };
  }

  let isEarnReceipt = false;
  let working = raw;
  if (working.startsWith('LD') && working.length >= 4 && !STABLECOIN_USD_PEGS.has(working.slice(0, 3))) {
    // Simple Earn flexible receipt tokens like LDBTC, LDUSDT, LDEQ_AAPL
    const candidate = working.slice(2);
    if (candidate && candidate !== 'O') {
      // LDO is Lido DAO, NOT Earn receipt for O
      if (working !== 'LDO' && working !== 'LDB') {
        isEarnReceipt = true;
        working = candidate;
      }
    }
  }

  let isEquityPrefixed = false;
  let marketHint: NormalizedBinanceSymbol['marketHint'] = 'UNKNOWN';

  const hkMatch = working.match(/^EQ_HK_([A-Z0-9]+)$/);
  if (hkMatch) {
    isEquityPrefixed = true;
    marketHint = 'HK';
    const ticker = `${hkMatch[1]}.HK`;
    return {
      rawAsset: raw,
      baseAsset: working,
      normalizedTicker: ticker,
      isEquityPrefixed,
      isEarnReceipt,
      marketHint,
    };
  }

  const eqUnderscore = working.match(/^EQ_([A-Z0-9.-]+)$/);
  if (eqUnderscore) {
    isEquityPrefixed = true;
    marketHint = 'US';
    const inner = eqUnderscore[1].replace(/\./g, '-');
    const normalized = normalizeStockTicker(inner) || inner;
    return {
      rawAsset: raw,
      baseAsset: working,
      normalizedTicker: normalized,
      isEquityPrefixed,
      isEarnReceipt,
      marketHint,
    };
  }

  if (working.startsWith('EQ') && working.length >= 3 && !NATURAL_EQ_TICKERS.has(working)) {
    isEquityPrefixed = true;
    marketHint = 'US';
  }

  const normalized = normalizeStockTicker(working) || working;
  if (STABLECOIN_USD_PEGS.has(working) || STABLECOIN_USD_PEGS.has(normalized) || FIAT_EUR_PEGS.has(normalized)) {
    marketHint = 'STABLECOIN';
  } else if (marketHint === 'UNKNOWN') {
    const cls = classifyAssetClass({ ticker: working });
    if (cls === 'STOCK') marketHint = 'US';
    else if (cls === 'CRYPTO') marketHint = 'CRYPTO';
    else marketHint = 'STABLECOIN';
  }

  return {
    rawAsset: raw,
    baseAsset: working,
    normalizedTicker: normalized,
    isEquityPrefixed,
    isEarnReceipt,
    marketHint,
  };
}

export function isUsdStablecoin(asset: string): boolean {
  const a = String(asset || '').trim().toUpperCase().replace(/^LD/, '');
  return STABLECOIN_USD_PEGS.has(a);
}

export function isEurStablecoin(asset: string): boolean {
  const a = String(asset || '').trim().toUpperCase().replace(/^LD/, '');
  return FIAT_EUR_PEGS.has(a);
}

export function isAnyStableOrFiat(asset: string): boolean {
  return isUsdStablecoin(asset) || isEurStablecoin(asset);
}

// ============================================================================
// 2. CHUNKED TIME WINDOWS (for Binance SAPI 29-day / 30-day limits)
// ============================================================================

export interface TimeWindow {
  startTime: number;
  endTime: number;
}

export function buildChunkedTimeWindows(
  startMs: number,
  endMs: number,
  maxWindowMs = 29 * 24 * 60 * 60 * 1000,
  maxChunks = 13
): TimeWindow[] {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];
  const step = Math.max(60_000, Math.floor(maxWindowMs));
  const limit = Math.max(1, Math.floor(maxChunks));
  const windows: TimeWindow[] = [];

  // Walk backwards from most recent (endMs) so recent history is always prioritized if maxChunks caps it
  let cursorEnd = Math.floor(endMs);
  while (cursorEnd > startMs && windows.length < limit) {
    const cursorStart = Math.max(Math.floor(startMs), cursorEnd - step);
    windows.push({ startTime: cursorStart, endTime: cursorEnd });
    cursorEnd = cursorStart - 1;
  }
  return windows;
}

// ============================================================================
// 3. NORMALIZED RAW FILL & BINANCE EQUITY / CONVERT PARSERS
// ============================================================================

export interface RawNormalizedFill {
  externalId: string;
  id: number;
  orderId: number;
  orderIdStr: string;
  symbol: string;
  rawSymbol?: string;
  baseAsset: string;
  quoteAsset: string;
  side: 'BUY' | 'SELL';
  orderType?: string;
  session?: string;
  price: number; // In quoteAsset (and quoteQtyUsd/qty if cross-quoted)
  qty: number;
  quoteQty: number;
  quoteQtyUsd: number;
  commission: number;
  commissionAsset: string;
  commissionUsd: number;
  feeSource: BinanceFeeSource;
  time: number;
  isMaker: boolean;
  tradeSource: BinanceTradeSource;
}

export function parseEquityOrderRow(
  raw: Record<string, unknown>,
  usdToMad: number
): BinanceEquityOrderRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const orderIdRaw = raw.orderId ?? raw.clientOrderId ?? raw.id;
  const orderId = String(orderIdRaw ?? '').trim();
  const rawSym = String(raw.symbol ?? raw.stockSymbol ?? raw.asset ?? '').trim().toUpperCase();
  if (!orderId || !rawSym) return null;

  const norm = normalizeBinanceAssetSymbol(rawSym);
  const quote = String(raw.quote ?? raw.quoteAsset ?? 'USDC').trim().toUpperCase() || 'USDC';
  const sideRaw = String(raw.side ?? 'BUY').trim().toUpperCase();
  const side: 'BUY' | 'SELL' = sideRaw === 'SELL' ? 'SELL' : 'BUY';
  const orderType = String(raw.orderType ?? raw.type ?? 'MARKET').trim().toUpperCase();
  const limitPrice = raw.limitPrice !== undefined && raw.limitPrice !== null && raw.limitPrice !== ''
    ? toFiniteNum(raw.limitPrice, 0) || null
    : raw.price !== undefined && raw.price !== null && raw.price !== '' && orderType === 'LIMIT'
    ? toFiniteNum(raw.price, 0) || null
    : null;
  const avgFilledPrice = raw.avgFilledPrice !== undefined && raw.avgFilledPrice !== null && raw.avgFilledPrice !== ''
    ? toFiniteNum(raw.avgFilledPrice, 0) || null
    : raw.avgPrice !== undefined && raw.avgPrice !== null && raw.avgPrice !== ''
    ? toFiniteNum(raw.avgPrice, 0) || null
    : null;
  const qty = Math.max(0, toFiniteNum(raw.qty ?? raw.origQty, 0));
  const filledQty = Math.max(0, toFiniteNum(raw.filledQty ?? raw.executedQty, 0));
  const notional = raw.notional !== undefined && raw.notional !== null && raw.notional !== ''
    ? toFiniteNum(raw.notional, 0)
    : null;
  const filledTotal = Math.max(
    0,
    toFiniteNum(
      raw.filledTotal ?? raw.cummulativeQuoteQty ?? raw.cumQuote,
      avgFilledPrice && filledQty > 0 ? avgFilledPrice * filledQty : 0
    )
  );
  const fee = Math.max(0, toFiniteNum(raw.fee ?? raw.commission, 0));
  const feeAsset = String(raw.feeAsset ?? raw.commissionAsset ?? quote).trim().toUpperCase() || quote;
  const status = String(raw.status ?? raw.orderStatus ?? 'UNKNOWN').trim().toUpperCase();
  const session = raw.session ? String(raw.session).trim().toUpperCase() : null;
  const createdMs = toEpochMs(raw.createdAt ?? raw.createTime ?? raw.time ?? raw.transactTime) ?? Date.now();
  const updatedMs = toEpochMs(raw.updatedAt ?? raw.updateTime) ?? createdMs;
  const fx = usdToMad > 0 ? usdToMad : 9.95;

  return {
    orderId,
    symbol: norm.normalizedTicker || rawSym,
    rawSymbol: rawSym,
    quote,
    side,
    orderType,
    limitPrice: limitPrice !== null ? r6(limitPrice) : null,
    avgFilledPrice: avgFilledPrice !== null ? r6(avgFilledPrice) : null,
    qty: r8(qty),
    notional: notional !== null ? r4(notional) : null,
    filledQty: r8(filledQty),
    filledTotal: r4(filledTotal),
    filledTotalMad: r2(filledTotal * fx),
    fee: r6(fee),
    feeAsset,
    feeMad: r4(fee * fx),
    session,
    status,
    createdAt: new Date(createdMs).toISOString(),
    updatedAt: new Date(updatedMs).toISOString(),
    createdTimeMs: createdMs,
  };
}

export function parseEquityTradeRow(
  raw: Record<string, unknown>,
  resolveQuoteUsdRate: (quote: string) => number = (q) => (isUsdStablecoin(q) ? 1 : 0)
): RawNormalizedFill | null {
  if (!raw || typeof raw !== 'object') return null;
  const execIdStr = String(raw.executionId ?? raw.tradeId ?? raw.id ?? '').trim();
  const orderIdStr = String(raw.orderId ?? execIdStr ?? '').trim();
  const rawSym = String(raw.symbol ?? raw.stockSymbol ?? raw.asset ?? '').trim().toUpperCase();
  if (!rawSym) return null;

  const qty = Math.max(0, toFiniteNum(raw.qty ?? raw.executedQty ?? raw.quantity, 0));
  const price = Math.max(0, toFiniteNum(raw.price ?? raw.execPrice, 0));
  const total = Math.max(0, toFiniteNum(raw.total ?? raw.quoteQty ?? raw.notional, qty * price));
  if (qty <= 0 || (price <= 0 && total <= 0)) return null;

  const effectivePrice = price > 0 ? price : total / qty;
  const quote = String(raw.quote ?? raw.quoteAsset ?? 'USDC').trim().toUpperCase() || 'USDC';
  const quoteUsdRate = resolveQuoteUsdRate(quote) || (isUsdStablecoin(quote) ? 1 : 1);
  const quoteQtyUsd = total * quoteUsdRate;

  const sideRaw = String(raw.side ?? 'BUY').trim().toUpperCase();
  const side: 'BUY' | 'SELL' = sideRaw === 'SELL' ? 'SELL' : 'BUY';
  const timeMs = toEpochMs(raw.executionAt ?? raw.executedAt ?? raw.time ?? raw.createdAt ?? raw.updatedAt);
  if (!timeMs) return null;

  const rawFee = raw.fee ?? raw.commission;
  const hasExplicitFee = rawFee !== undefined && rawFee !== null && rawFee !== '';
  const commission = hasExplicitFee ? Math.max(0, toFiniteNum(rawFee, 0)) : 0;
  const commissionAsset = String(raw.feeAsset ?? raw.commissionAsset ?? quote).trim().toUpperCase() || quote;
  const feeUsdRate = isUsdStablecoin(commissionAsset) ? 1 : resolveQuoteUsdRate(commissionAsset) || quoteUsdRate;
  const commissionUsd = hasExplicitFee ? commission * feeUsdRate : 0;

  const norm = normalizeBinanceAssetSymbol(rawSym);
  const ticker = norm.normalizedTicker || rawSym;
  const externalId = execIdStr || `eq_${orderIdStr}_${timeMs}_${qty}`;

  return {
    externalId,
    id: toSafeNumericId(externalId, timeMs),
    orderId: toSafeNumericId(orderIdStr || externalId, timeMs),
    orderIdStr: orderIdStr || externalId,
    symbol: `${ticker}/${quote}`,
    rawSymbol: rawSym,
    baseAsset: ticker,
    quoteAsset: quote,
    side,
    orderType: raw.orderType ? String(raw.orderType).trim().toUpperCase() : undefined,
    session: raw.session ? String(raw.session).trim().toUpperCase() : undefined,
    price: effectivePrice,
    qty,
    quoteQty: total,
    quoteQtyUsd,
    commission,
    commissionAsset,
    commissionUsd,
    feeSource: hasExplicitFee ? 'exact' : 'unknown',
    time: timeMs,
    isMaker: Boolean(raw.isMaker),
    tradeSource: 'EQUITY',
  };
}

/**
 * Binance `/sapi/v1/equity/trade/history` rows omit per-fill fees; exact fees live on
 * `/sapi/v1/equity/order/history` rows. Allocate each order's exact fee pro-rata across
 * matching child fills by proportional notional (quoteQtyUsd), falling back to qty.
 */
export function allocateOrderFeesToExecutions(
  fills: RawNormalizedFill[],
  orders: BinanceEquityOrderRecord[],
  resolveAssetUsdRate: (asset: string) => number = (a) => (isUsdStablecoin(a) ? 1 : 1)
): RawNormalizedFill[] {
  if (fills.length === 0 || orders.length === 0) return fills;
  const orderById = new Map<string, BinanceEquityOrderRecord>();
  for (const o of orders) {
    if (o.orderId) orderById.set(o.orderId, o);
  }

  // Group fill indices by orderIdStr for fills without an exact fill-level fee
  const indicesByOrder = new Map<string, number[]>();
  fills.forEach((f, idx) => {
    if (f.tradeSource !== 'EQUITY') return;
    if (!f.orderIdStr || !orderById.has(f.orderIdStr)) return;
    const list = indicesByOrder.get(f.orderIdStr) || [];
    list.push(idx);
    indicesByOrder.set(f.orderIdStr, list);
  });

  if (indicesByOrder.size === 0) return fills;

  const result = fills.map((f) => ({ ...f }));
  for (const [orderId, indices] of indicesByOrder.entries()) {
    const order = orderById.get(orderId)!;
    // Propagate session/orderType metadata even if fee is 0
    for (const idx of indices) {
      if (!result[idx].session && order.session) result[idx].session = order.session;
      if (!result[idx].orderType && order.orderType) result[idx].orderType = order.orderType;
    }

    const anyExact = indices.some((idx) => result[idx].feeSource === 'exact' && result[idx].commissionUsd > 0);
    if (anyExact) continue;

    const orderFee = Math.max(0, order.fee || 0);
    const feeAsset = order.feeAsset || order.quote || 'USDC';
    const feeUsdRate = isUsdStablecoin(feeAsset) ? 1 : resolveAssetUsdRate(feeAsset) || 1;
    const orderFeeUsd = orderFee * feeUsdRate;

    if (orderFee <= 0) {
      for (const idx of indices) {
        result[idx].commission = 0;
        result[idx].commissionUsd = 0;
        result[idx].commissionAsset = feeAsset;
        result[idx].feeSource = 'order_allocated';
      }
      continue;
    }

    // Use order.filledTotal when larger than the sum of visible fills (e.g. partial page)
    const sumQuote = indices.reduce((s, idx) => s + Math.max(0, result[idx].quoteQty), 0);
    const sumQty = indices.reduce((s, idx) => s + Math.max(0, result[idx].qty), 0);
    const denomQuote = Math.max(sumQuote, order.filledTotal || 0);
    const denomQty = Math.max(sumQty, order.filledQty || 0);

    for (const idx of indices) {
      const share =
        denomQuote > 0
          ? Math.max(0, result[idx].quoteQty) / denomQuote
          : denomQty > 0
          ? Math.max(0, result[idx].qty) / denomQty
          : 1 / indices.length;
      result[idx].commission = r8(orderFee * share);
      result[idx].commissionAsset = feeAsset;
      result[idx].commissionUsd = r6(orderFeeUsd * share);
      result[idx].feeSource = 'order_allocated';
    }
  }
  return result;
}

export function parseEquityCorpActionRow(
  raw: Record<string, unknown>,
  usdToMad: number,
  resolveAssetPriceUsd: (asset: string) => number = () => 0
): BinanceCorporateActionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id ?? raw.actionId ?? raw.tranId ?? '').trim();
  const assetCode = String(raw.assetCode ?? raw.asset ?? raw.symbol ?? '').trim().toUpperCase();
  const eventType = String(raw.eventType ?? raw.type ?? 'OTHER').trim().toUpperCase();
  if (!id || !assetCode) return null;

  const amount = toFiniteNum(raw.amount ?? raw.quantity ?? raw.qty, 0);
  const ts = toEpochMs(raw.dbModifyTime ?? raw.executeTime ?? raw.payDate ?? raw.createdAt ?? raw.time) ?? Date.now();
  const norm = normalizeBinanceAssetSymbol(assetCode);
  const ticker = norm.normalizedTicker || assetCode;
  const fx = usdToMad > 0 ? usdToMad : 9.95;

  let amountUsd: number | null = null;
  let amountMad: number | null = null;
  const rawCashUsd = raw.amountUsd ?? raw.cashAmount ?? raw.dividendAmount;
  if (rawCashUsd !== undefined && rawCashUsd !== null && rawCashUsd !== '') {
    const u = toFiniteNum(rawCashUsd, NaN);
    if (Number.isFinite(u)) {
      amountUsd = r4(u);
      amountMad = r2(u * fx);
    }
  } else if (isUsdStablecoin(assetCode) || eventType === 'CASH_DIVIDEND' || eventType === 'CASH_MERGER') {
    // Binance cash dividend amount is denominated in quote currency (USD/USDC) or payout asset
    const quoteAsset = String(raw.quoteAsset ?? raw.currency ?? raw.payoutAsset ?? 'USDC').trim().toUpperCase();
    const rate = isUsdStablecoin(quoteAsset) ? 1 : resolveAssetPriceUsd(quoteAsset);
    if (rate > 0) {
      amountUsd = r4(amount * rate);
      amountMad = r2(amount * rate * fx);
    }
  } else {
    const unit = resolveAssetPriceUsd(ticker) || resolveAssetPriceUsd(assetCode);
    if (unit > 0) {
      amountUsd = r4(amount * unit);
      amountMad = r2(amount * unit * fx);
    }
  }

  return {
    id,
    assetCode,
    normalizedTicker: ticker,
    eventType,
    amount: r8(amount),
    amountUsd,
    amountMad,
    timestamp: ts,
    eventDate: new Date(ts).toISOString(),
  };
}

export function parseConvertTradeRow(
  raw: Record<string, unknown>,
  resolvePriceUsd: (asset: string) => number,
  eurToUsd = 1.08
): RawNormalizedFill | null {
  if (!raw || typeof raw !== 'object') return null;
  // Strictly skip failed, pending, expired, or processing convert orders
  if (raw.orderStatus !== undefined && raw.orderStatus !== null && String(raw.orderStatus).trim() !== '') {
    const st = String(raw.orderStatus).trim().toUpperCase();
    if (st !== 'SUCCESS') return null;
  }

  const fromAsset = String(raw.fromAsset ?? '').trim().toUpperCase();
  const toAsset = String(raw.toAsset ?? '').trim().toUpperCase();
  const fromAmount = toFiniteNum(raw.fromAmount, 0);
  const toAmount = toFiniteNum(raw.toAmount, 0);
  const timeMs = toEpochMs(raw.createTime ?? raw.time ?? raw.createdAt);
  if (!fromAsset || !toAsset || fromAmount <= 0 || toAmount <= 0 || !timeMs) return null;

  const fromNorm = normalizeBinanceAssetSymbol(fromAsset);
  const toNorm = normalizeBinanceAssetSymbol(toAsset);
  const fromIsStable = isAnyStableOrFiat(fromNorm.normalizedTicker);
  const toIsStable = isAnyStableOrFiat(toNorm.normalizedTicker);

  // Skip stable-to-stable swaps (cash rotation, not a stock/crypto trade)
  if (fromIsStable && toIsStable) return null;

  const stableUsd = (asset: string): number => {
    if (isUsdStablecoin(asset)) return 1;
    if (isEurStablecoin(asset)) return eurToUsd > 0 ? eurToUsd : 1.08;
    return 0;
  };

  let side: 'BUY' | 'SELL';
  let baseAsset: string;
  let quoteAsset: string;
  let qty: number;
  let quoteQty: number;
  let quoteQtyUsd: number;

  if (toIsStable && !fromIsStable) {
    // Selling asset (fromAsset) into stablecoin/fiat (toAsset)
    side = 'SELL';
    baseAsset = fromNorm.normalizedTicker;
    quoteAsset = toNorm.normalizedTicker;
    qty = fromAmount;
    quoteQty = toAmount;
    quoteQtyUsd = toAmount * stableUsd(quoteAsset);
  } else if (fromIsStable && !toIsStable) {
    // Buying asset (toAsset) using stablecoin/fiat (fromAsset)
    side = 'BUY';
    baseAsset = toNorm.normalizedTicker;
    quoteAsset = fromNorm.normalizedTicker;
    qty = toAmount;
    quoteQty = fromAmount;
    quoteQtyUsd = fromAmount * stableUsd(quoteAsset);
  } else {
    // Asset-to-asset swap (e.g. BTC -> ETH): record as BUY of toAsset quoted in fromAsset
    side = 'BUY';
    baseAsset = toNorm.normalizedTicker;
    quoteAsset = fromNorm.normalizedTicker;
    qty = toAmount;
    quoteQty = fromAmount;
    const fromUsd = resolvePriceUsd(fromAsset) || resolvePriceUsd(fromNorm.normalizedTicker);
    const toUsd = resolvePriceUsd(toAsset) || resolvePriceUsd(toNorm.normalizedTicker);
    quoteQtyUsd = fromUsd > 0 ? fromAmount * fromUsd : toUsd > 0 ? toAmount * toUsd : 0;
  }

  const price = qty > 0 ? (quoteQtyUsd > 0 && isUsdStablecoin(quoteAsset) ? quoteQty / qty : quoteQty / qty) : 0;
  const quoteIdStr = String(raw.quoteId ?? raw.orderId ?? `conv_${timeMs}_${fromAsset}_${toAsset}_${fromAmount}`).trim();

  // Binance Convert spread is already embedded in fromAmount/toAmount; never fabricate a 0.15% commission.
  return {
    externalId: `convert:${quoteIdStr}`,
    id: toSafeNumericId(quoteIdStr, timeMs),
    orderId: toSafeNumericId(raw.orderId ?? quoteIdStr, timeMs),
    orderIdStr: String(raw.orderId ?? quoteIdStr),
    symbol: `${baseAsset}${quoteAsset}`,
    rawSymbol: side === 'SELL' ? fromAsset : toAsset,
    baseAsset,
    quoteAsset,
    side,
    orderType: 'CONVERT',
    price: r8(price),
    qty: r8(qty),
    quoteQty: r8(quoteQty),
    quoteQtyUsd: r4(quoteQtyUsd),
    commission: 0,
    commissionAsset: quoteAsset,
    commissionUsd: 0,
    feeSource: 'none',
    time: timeMs,
    isMaker: false,
    tradeSource: 'CONVERT',
  };
}

export function dedupeNormalizedFills(fills: RawNormalizedFill[]): RawNormalizedFill[] {
  const seen = new Set<string>();
  const out: RawNormalizedFill[] = [];
  for (const f of fills) {
    const key = `${f.tradeSource}:${f.externalId || `${f.symbol}:${f.id}:${f.time}`}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

// ============================================================================
// 4. WALLET BALANCE PARSING & NON-MUTATING RECONCILIATION
// ============================================================================

export function parseWalletBalanceRows(
  rows: unknown,
  requestedQuoteAsset: 'USDT' | 'BTC',
  btcUsdtPrice: number,
  usdToMad: number
): {
  walletBreakdown: BinanceWalletBreakdownItem[];
  officialWalletBalanceUsd: number;
  officialEarnWalletUsd: number;
  officialOtherWalletsUsd: number;
  officialSpotWalletUsd: number;
  officialFundingWalletUsd: number;
} {
  const fx = usdToMad > 0 ? usdToMad : 9.95;
  const arr = Array.isArray(rows) ? rows : [];
  const walletBreakdown: BinanceWalletBreakdownItem[] = [];
  let officialWalletBalanceUsd = 0;
  let officialEarnWalletUsd = 0;
  let officialOtherWalletsUsd = 0;
  let officialSpotWalletUsd = 0;
  let officialFundingWalletUsd = 0;

  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue;
    const w = raw as Record<string, unknown>;
    const bal = toFiniteNum(w.balance, 0);
    const walletName = String(w.walletName ?? 'Unknown').trim();
    const activate = Boolean(w.activate);
    if (!walletName) continue;

    // `/sapi/v1/asset/wallet/balance` does NOT return a `quoteAsset` field;
    // the caller MUST pass `requestedQuoteAsset` matching its query param.
    const explicitQuote = typeof w.quoteAsset === 'string' && w.quoteAsset.trim()
      ? w.quoteAsset.trim().toUpperCase()
      : requestedQuoteAsset;

    let balUsd = 0;
    if (explicitQuote === 'BTC') {
      balUsd = btcUsdtPrice > 0 ? bal * btcUsdtPrice : 0;
    } else if (isUsdStablecoin(explicitQuote)) {
      balUsd = bal;
    } else {
      balUsd = btcUsdtPrice > 0 ? bal * btcUsdtPrice : 0;
    }

    if (activate || balUsd > 0.001) {
      walletBreakdown.push({
        walletName,
        activate,
        balanceUsd: r2(balUsd),
        balanceMad: r2(balUsd * fx),
      });
    }

    officialWalletBalanceUsd += balUsd;
    const lower = walletName.toLowerCase();
    if (lower === 'spot') {
      officialSpotWalletUsd += balUsd;
    } else if (lower === 'funding') {
      officialFundingWalletUsd += balUsd;
    } else if (lower.includes('earn')) {
      officialEarnWalletUsd += balUsd;
    } else {
      officialOtherWalletsUsd += balUsd;
    }
  }

  walletBreakdown.sort((a, b) => b.balanceUsd - a.balanceUsd);

  return {
    walletBreakdown,
    officialWalletBalanceUsd: r2(officialWalletBalanceUsd),
    officialEarnWalletUsd: r2(officialEarnWalletUsd),
    officialOtherWalletsUsd: r2(officialOtherWalletsUsd),
    officialSpotWalletUsd: r2(officialSpotWalletUsd),
    officialFundingWalletUsd: r2(officialFundingWalletUsd),
  };
}

/**
 * Reconciles itemized Binance balances against Binance's official `/sapi/v1/asset/wallet/balance`
 * WITHOUT EVER mutating any asset's unit price or quantity.
 * Any residual between official wallet total and itemized sum is emitted as an explicit
 * `BinanceUnitemizedBalance` row (e.g., locked stocks/tokens not returned by asset endpoints).
 */
export function reconcileBinanceWallets(
  itemizedBalances: Pick<
    BinanceSpotAssetBalance,
    'spotTotal' | 'fundingTotal' | 'earnTotal' | 'priceUsd' | 'valueUsd' | 'total'
  >[],
  walletBreakdown: BinanceWalletBreakdownItem[],
  usdToMad: number
): {
  unitemizedBalances: BinanceUnitemizedBalance[];
  totalUnitemizedUsd: number;
  totalSpotValueUsd: number;
  totalFundingValueUsd: number;
  totalEarnValueUsd: number;
  totalOtherWalletsUsd: number;
  itemizedTotalUsd: number;
} {
  const fx = usdToMad > 0 ? usdToMad : 9.95;

  let itemizedSpotUsd = 0;
  let itemizedFundingUsd = 0;
  let itemizedEarnUsd = 0;

  for (const b of itemizedBalances) {
    const unit = Number.isFinite(b.priceUsd) && b.priceUsd > 0 ? b.priceUsd : 0;
    itemizedSpotUsd += Math.max(0, b.spotTotal || 0) * unit;
    itemizedFundingUsd += Math.max(0, b.fundingTotal || 0) * unit;
    itemizedEarnUsd += Math.max(0, b.earnTotal || 0) * unit;
  }
  const itemizedTotalUsd = itemizedSpotUsd + itemizedFundingUsd + itemizedEarnUsd;

  let officialSpot = 0;
  let officialFunding = 0;
  let officialEarn = 0;
  const otherWallets: BinanceWalletBreakdownItem[] = [];

  for (const w of walletBreakdown) {
    const lower = w.walletName.toLowerCase();
    if (lower === 'spot') officialSpot += w.balanceUsd;
    else if (lower === 'funding') officialFunding += w.balanceUsd;
    else if (lower.includes('earn')) officialEarn += w.balanceUsd;
    else if (w.balanceUsd > 0.01) otherWallets.push(w);
  }

  const unitemizedBalances: BinanceUnitemizedBalance[] = [];
  const threshold = 0.25;

  if (officialSpot - itemizedSpotUsd > threshold) {
    const diff = officialSpot - itemizedSpotUsd;
    unitemizedBalances.push({
      walletName: 'Spot',
      valueUsd: r2(diff),
      valueMad: r2(diff * fx),
      reason: 'Reported in Binance Spot wallet total, but not itemized by Spot asset endpoints (e.g. unpriced/dust or restricted tokens).',
    });
  }
  if (officialFunding - itemizedFundingUsd > threshold) {
    const diff = officialFunding - itemizedFundingUsd;
    unitemizedBalances.push({
      walletName: 'Funding',
      valueUsd: r2(diff),
      valueMad: r2(diff * fx),
      reason: 'Reported in Binance Funding wallet total, but not returned with a live unit price (e.g. tokenized/unpriced equities or pending holds).',
    });
  }
  if (officialEarn - itemizedEarnUsd > threshold) {
    const diff = officialEarn - itemizedEarnUsd;
    unitemizedBalances.push({
      walletName: 'Earn',
      valueUsd: r2(diff),
      valueMad: r2(diff * fx),
      reason: 'Reported in Binance Earn wallet total beyond itemized Simple Earn positions (e.g. locked staking or Launchpool).',
    });
  }
  for (const ow of otherWallets) {
    if (ow.balanceUsd > threshold) {
      unitemizedBalances.push({
        walletName: ow.walletName,
        valueUsd: r2(ow.balanceUsd),
        valueMad: r2(ow.balanceUsd * fx),
        reason: `Held in Binance ${ow.walletName} wallet (not itemized in Spot/Funding/Earn asset breakdown).`,
      });
    }
  }

  const totalUnitemizedUsd = unitemizedBalances.reduce((s, u) => s + u.valueUsd, 0);
  const totalSpotValueUsd = Math.max(itemizedSpotUsd, officialSpot);
  const totalFundingValueUsd = Math.max(itemizedFundingUsd, officialFunding);
  const totalEarnValueUsd = Math.max(itemizedEarnUsd, officialEarn);
  const totalOtherWalletsUsd = otherWallets.reduce((s, w) => s + w.balanceUsd, 0);

  return {
    unitemizedBalances,
    totalUnitemizedUsd: r2(totalUnitemizedUsd),
    totalSpotValueUsd: r2(totalSpotValueUsd),
    totalFundingValueUsd: r2(totalFundingValueUsd),
    totalEarnValueUsd: r2(totalEarnValueUsd),
    totalOtherWalletsUsd: r2(totalOtherWalletsUsd),
    itemizedTotalUsd: r2(itemizedTotalUsd),
  };
}

// ============================================================================
// 5. DETERMINISTIC ASSET VALUATION & HONEST 24H CHANGE
// ============================================================================

export interface AssetValuationResult {
  priceUsd: number;
  priceMad: number;
  priceSource: BinancePriceSource;
  freshnessState: PriceFreshnessState;
  change24hPercent: number;
  high24hUsd: number;
  low24hUsd: number;
  defaultSymbol: string | null;
  isStablecoinOrFiat: boolean;
  hasValid24hChange: boolean;
}

export function computeAssetValuationPrice(params: {
  rawAsset: string;
  normalizedTicker: string;
  isStock: boolean;
  isEquityPrefixed: boolean;
  usdToMad: number;
  eurToUsd: number;
  equityQuote?: {
    bidPrice?: number | null;
    askPrice?: number | null;
    midPrice?: number | null;
    price?: number | null;
  } | null;
  spotTicker?: {
    symbol: string;
    priceUsd: number;
    change24hPercent: number;
    high24hUsd: number;
    low24hUsd: number;
    isCrossRate?: boolean;
  } | null;
  externalStockQuote?: {
    price: number;
    change24hPercent: number;
    currency?: string;
    isStale?: boolean;
    source?: string;
  } | null;
  btcValuation?: number;
  btcValuationQty?: number; // Strictly the qty covered by btcValuation (NOT including Earn if Earn isn't in getUserAsset!)
  btcUsdtPrice?: number;
}): AssetValuationResult {
  const fx = params.usdToMad > 0 ? params.usdToMad : 9.95;
  const eurUsd = params.eurToUsd > 0 ? params.eurToUsd : 1.08;
  const clean = params.normalizedTicker || params.rawAsset;

  // 0. Stablecoins & fiat
  if (isUsdStablecoin(params.rawAsset) || isUsdStablecoin(clean)) {
    return {
      priceUsd: 1,
      priceMad: r4(fx),
      priceSource: 'stablecoin_peg',
      freshnessState: 'LIVE',
      change24hPercent: 0,
      high24hUsd: 1,
      low24hUsd: 1,
      defaultSymbol: null,
      isStablecoinOrFiat: true,
      hasValid24hChange: true,
    };
  }
  if (isEurStablecoin(params.rawAsset) || isEurStablecoin(clean)) {
    return {
      priceUsd: r6(eurUsd),
      priceMad: r4(eurUsd * fx),
      priceSource: 'stablecoin_peg',
      freshnessState: 'LIVE',
      change24hPercent: 0,
      high24hUsd: r6(eurUsd),
      low24hUsd: r6(eurUsd),
      defaultSymbol: 'EURUSDT',
      isStablecoinOrFiat: true,
      hasValid24hChange: true,
    };
  }

  // 1. Binance Equity Quote (for stocks / EQ_*)
  if ((params.isStock || params.isEquityPrefixed) && params.equityQuote) {
    const bid = toFiniteNum(params.equityQuote.bidPrice, 0);
    const ask = toFiniteNum(params.equityQuote.askPrice, 0);
    const mid = toFiniteNum(params.equityQuote.midPrice, 0);
    const direct = toFiniteNum(params.equityQuote.price, 0);
    const eqPrice = mid > 0 ? mid : bid > 0 && ask > 0 ? (bid + ask) / 2 : direct > 0 ? direct : bid > 0 ? bid : ask;
    if (eqPrice > 0) {
      const extChg = params.externalStockQuote && Number.isFinite(params.externalStockQuote.change24hPercent)
        ? params.externalStockQuote.change24hPercent
        : 0;
      const hasChg = Boolean(params.externalStockQuote && Number.isFinite(params.externalStockQuote.change24hPercent));
      return {
        priceUsd: r6(eqPrice),
        priceMad: r4(eqPrice * fx),
        priceSource: 'binance_equity_quote',
        freshnessState: 'LIVE',
        change24hPercent: r2(extChg),
        high24hUsd: ask > 0 ? r6(ask) : r6(eqPrice),
        low24hUsd: bid > 0 ? r6(bid) : r6(eqPrice),
        defaultSymbol: `${clean}/USDC`,
        isStablecoinOrFiat: false,
        hasValid24hChange: hasChg,
      };
    }
  }

  // For EQ_* prefixed stocks, prefer external stock quote over any accidental Spot crypto ticker collision
  const extQuote = params.externalStockQuote;
  const resolveExt = (): AssetValuationResult | null => {
    if (!extQuote || !Number.isFinite(extQuote.price) || extQuote.price <= 0) return null;
    const curr = (extQuote.currency || 'USD').toUpperCase();
    const mult = curr === 'EUR' ? eurUsd : curr === 'MAD' ? 1 / fx : 1;
    const pUsd = extQuote.price * mult;
    if (pUsd <= 0) return null;
    const chg = Number.isFinite(extQuote.change24hPercent) ? extQuote.change24hPercent : 0;
    return {
      priceUsd: r6(pUsd),
      priceMad: r4(pUsd * fx),
      priceSource: 'external_stock_quote',
      freshnessState: extQuote.isStale
        ? 'DELAYED'
        : extQuote.source === 'catalog_reference'
        ? 'ESTIMATED'
        : 'LIVE',
      change24hPercent: r2(chg),
      high24hUsd: r6(pUsd), // Never invent ±1.2% bands
      low24hUsd: r6(pUsd),
      defaultSymbol: `${clean}/USDC`,
      isStablecoinOrFiat: false,
      hasValid24hChange: Number.isFinite(extQuote.change24hPercent),
    };
  };

  if (params.isEquityPrefixed || params.isStock) {
    const ext = resolveExt();
    if (ext) return ext;
  }

  // 2. Direct Binance Spot ticker (USDT/USDC/FDUSD)
  if (params.spotTicker && !params.spotTicker.isCrossRate && params.spotTicker.priceUsd > 0) {
    return {
      priceUsd: r8(params.spotTicker.priceUsd),
      priceMad: r4(params.spotTicker.priceUsd * fx),
      priceSource: 'binance_spot_ticker',
      freshnessState: 'LIVE',
      change24hPercent: r2(params.spotTicker.change24hPercent || 0),
      high24hUsd: params.spotTicker.high24hUsd > 0 ? r8(params.spotTicker.high24hUsd) : r8(params.spotTicker.priceUsd),
      low24hUsd: params.spotTicker.low24hUsd > 0 ? r8(params.spotTicker.low24hUsd) : r8(params.spotTicker.priceUsd),
      defaultSymbol: params.spotTicker.symbol,
      isStablecoinOrFiat: false,
      hasValid24hChange: Number.isFinite(params.spotTicker.change24hPercent),
    };
  }

  // 3. External stock quote fallback (if not checked above)
  if (!params.isEquityPrefixed && !params.isStock) {
    const ext = resolveExt();
    if (ext) return ext;
  }

  // 4. Cross-rate Spot ticker (BTC/BNB/ETH)
  if (params.spotTicker && params.spotTicker.priceUsd > 0) {
    return {
      priceUsd: r8(params.spotTicker.priceUsd),
      priceMad: r4(params.spotTicker.priceUsd * fx),
      priceSource: 'binance_spot_cross',
      freshnessState: 'LIVE',
      change24hPercent: r2(params.spotTicker.change24hPercent || 0),
      high24hUsd: params.spotTicker.high24hUsd > 0 ? r8(params.spotTicker.high24hUsd) : r8(params.spotTicker.priceUsd),
      low24hUsd: params.spotTicker.low24hUsd > 0 ? r8(params.spotTicker.low24hUsd) : r8(params.spotTicker.priceUsd),
      defaultSymbol: params.spotTicker.symbol,
      isStablecoinOrFiat: false,
      hasValid24hChange: Number.isFinite(params.spotTicker.change24hPercent),
    };
  }

  // 5. Binance btcValuation (strictly divided by btcValuationQty, NOT Earn-inflated total!)
  const btcVal = toFiniteNum(params.btcValuation, 0);
  const btcQty = toFiniteNum(params.btcValuationQty, 0);
  const btcPx = toFiniteNum(params.btcUsdtPrice, 0);
  if (btcVal > 0 && btcQty > 0 && btcPx > 0) {
    const unitUsd = (btcVal * btcPx) / btcQty;
    if (Number.isFinite(unitUsd) && unitUsd > 0) {
      return {
        priceUsd: r8(unitUsd),
        priceMad: r4(unitUsd * fx),
        priceSource: 'binance_btc_valuation',
        freshnessState: 'ESTIMATED',
        change24hPercent: 0,
        high24hUsd: r8(unitUsd),
        low24hUsd: r8(unitUsd),
        defaultSymbol: null,
        isStablecoinOrFiat: false,
        hasValid24hChange: false,
      };
    }
  }

  return {
    priceUsd: 0,
    priceMad: 0,
    priceSource: 'unpriced',
    freshnessState: 'STALE',
    change24hPercent: 0,
    high24hUsd: 0,
    low24hUsd: 0,
    defaultSymbol: null,
    isStablecoinOrFiat: false,
    hasValid24hChange: false,
  };
}

/**
 * Computes 24h change strictly across priced itemized holdings with valid 24h pricing.
 * Unitemized wallet balances are NEVER treated as a +100% 24h gain.
 */
export function computeItemized24hChange(
  balances: { valueUsd: number; change24hPercent: number; priceSource?: BinancePriceSource; hasValid24hChange?: boolean }[],
  usdToMad: number
): {
  change24hUsd: number;
  change24hMad: number;
  change24hPercent: number;
  pricedBaseUsd: number;
} {
  const fx = usdToMad > 0 ? usdToMad : 9.95;
  let currentSum = 0;
  let prevSum = 0;

  for (const b of balances) {
    const val = Math.max(0, toFiniteNum(b.valueUsd, 0));
    if (val <= 0) continue;
    if (b.priceSource === 'unpriced' || b.hasValid24hChange === false) continue;
    const r = toFiniteNum(b.change24hPercent, 0) / 100;
    if (!Number.isFinite(r) || r <= -0.999) continue;
    const prev = val / (1 + r);
    currentSum += val;
    prevSum += prev;
  }

  const change24hUsd = currentSum - prevSum;
  const change24hPercent = prevSum > 0.01 ? (change24hUsd / prevSum) * 100 : 0;

  return {
    change24hUsd: r2(change24hUsd),
    change24hMad: r2(change24hUsd * fx),
    change24hPercent: r2(change24hPercent),
    pricedBaseUsd: r2(prevSum),
  };
}

// ============================================================================
// 6. MOVING-WAC + FIFO LOT TRADE ACCOUNTING (ZERO FABRICATED TRADES/DIVIDENDS)
// ============================================================================

export interface SymbolAccountingResult {
  trades: BinancePersonalTrade[];
  summary: BinanceSymbolTradeSummary;
  openAvgCostUsd: number | null;
  openQty: number;
  openCostBasisUsd: number;
  openEntryFeesUsd: number;
  unmatchedSellQty: number;
  firstOpenTradeAt: string | null;
  holdingDays: number;
  costBasisSource: 'equity_trades' | 'trades' | 'convert';
}

export function computeSymbolTradeAccounting(
  rawFills: RawNormalizedFill[],
  currentPriceUsd: number,
  usdToMad: number,
  opts?: {
    symbol?: string;
    baseAsset?: string;
    quoteAsset?: string;
    estimatedExitFeeRate?: number; // e.g. 0.001 for spot crypto, 0 for stocks unless known
    dividendYieldPercent?: number;
    nowMs?: number;
  }
): SymbolAccountingResult {
  const fx = usdToMad > 0 ? usdToMad : 9.95;
  const nowMs = opts?.nowMs ?? Date.now();
  const exitFeeRate = Math.max(0, opts?.estimatedExitFeeRate ?? 0);
  const divYieldPct = Math.max(0, opts?.dividendYieldPercent ?? 0);

  const sorted = [...rawFills].sort((a, b) => a.time - b.time || a.id - b.id);
  const baseAsset = opts?.baseAsset || sorted[0]?.baseAsset || '';
  const quoteAsset = opts?.quoteAsset || sorted[0]?.quoteAsset || 'USD';
  const symbol = opts?.symbol || sorted[0]?.symbol || baseAsset;

  if (sorted.length === 0) {
    return {
      trades: [],
      summary: {
        symbol,
        baseAsset,
        quoteAsset,
        tradeCount: 0,
        buyCount: 0,
        sellCount: 0,
        totalBoughtQty: 0,
        totalSoldQty: 0,
        netAccumulatedQty: 0,
        totalBuyVolumeUsd: 0,
        totalSellVolumeUsd: 0,
        avgBuyPriceUsd: 0,
        avgSellPriceUsd: 0,
        realizedPnlUsd: 0,
        realizedPnlMad: 0,
        unrealizedOpenPnlUsd: 0,
        unrealizedOpenPnlMad: 0,
        netTotalPnlAfterFeesUsd: 0,
        netTotalPnlAfterFeesMad: 0,
        breakevenPriceUsd: 0,
        totalFeesUsd: 0,
        totalFeesMad: 0,
        feeDragPercent: 0,
        firstTradeTime: null,
        lastTradeTime: null,
        unmatchedSellQty: 0,
      },
      openAvgCostUsd: null,
      openQty: 0,
      openCostBasisUsd: 0,
      openEntryFeesUsd: 0,
      unmatchedSellQty: 0,
      firstOpenTradeAt: null,
      holdingDays: 0,
      costBasisSource: 'trades',
    };
  }

  // FIFO open lots (storing net received quantity after base-asset commission)
  interface FifoLot {
    fillIndex: number;
    time: number;
    initialNetQty: number;
    remainingQty: number;
    unitCostUsd: number; // Excludes fee (fee tracked separately for transparent gross vs net)
    entryFeeUsd: number; // Fee for initialNetQty
    remainingFeeUsd: number;
  }

  const fifoLots: FifoLot[] = [];
  const lotByFillIndex = new Map<number, FifoLot>();

  // Moving-WAC running state for summary avg cost
  let wacQty = 0;
  let wacAvgCostUsd = 0;

  let buyCount = 0;
  let sellCount = 0;
  let totalBoughtQty = 0;
  let totalSoldQty = 0;
  let totalBuyVolumeUsd = 0;
  let totalSellVolumeUsd = 0;
  let totalRealizedGrossPnlUsd = 0;
  let totalRealizedNetPnlUsd = 0;
  let totalFeesUsd = 0;
  let unmatchedSellQty = 0;

  let hasEquity = false;
  let hasSpot = false;
  let hasConvert = false;

  // Per-sell matched data stored by fill index
  const sellMeta = new Map<
    number,
    {
      matchedQty: number;
      unmatchedQty: number;
      matchedCostBasisUsd: number;
      matchedEntryFeesUsd: number;
      grossPnlUsd: number;
      netPnlUsd: number;
      hasKnownCostBasis: boolean;
      weightedHoldingDays: number;
    }
  >();

  sorted.forEach((fill, idx) => {
    if (fill.tradeSource === 'EQUITY') hasEquity = true;
    else if (fill.tradeSource === 'CONVERT') hasConvert = true;
    else if (fill.tradeSource === 'SPOT') hasSpot = true;

    const grossQty = Math.max(0, fill.qty);
    const quoteUsd = Math.max(0, fill.quoteQtyUsd);
    const feeUsd = Math.max(0, fill.commissionUsd);
    totalFeesUsd += feeUsd;

    const commAssetNorm = normalizeBinanceAssetSymbol(fill.commissionAsset).normalizedTicker;
    const isBaseFee = Boolean(commAssetNorm && commAssetNorm === baseAsset && fill.commission > 0);

    if (fill.side === 'BUY') {
      buyCount += 1;
      // When Binance deducts commission in the base asset (e.g. BTC), net shares received is qty - commission
      const netQty = isBaseFee ? Math.max(0, grossQty - Math.min(grossQty, fill.commission)) : grossQty;
      const unitCostUsd = netQty > 0 ? quoteUsd / netQty : 0;

      totalBoughtQty += netQty;
      totalBuyVolumeUsd += quoteUsd;

      if (netQty > 1e-10) {
        const nextQty = wacQty + netQty;
        wacAvgCostUsd = nextQty > 0 ? (wacQty * wacAvgCostUsd + quoteUsd) / nextQty : unitCostUsd;
        wacQty = nextQty;

        // When commission is deducted in the base asset, netQty is already reduced so unitCostUsd
        // embeds the fee; do NOT also deduct feeUsd separately or realized/net P&L double-counts it.
        const cashEntryFeeUsd = isBaseFee ? 0 : feeUsd;
        const lot: FifoLot = {
          fillIndex: idx,
          time: fill.time,
          initialNetQty: netQty,
          remainingQty: netQty,
          unitCostUsd,
          entryFeeUsd: cashEntryFeeUsd,
          remainingFeeUsd: cashEntryFeeUsd,
        };
        fifoLots.push(lot);
        lotByFillIndex.set(idx, lot);
      }
    } else {
      sellCount += 1;
      const sellQty = grossQty;
      totalSoldQty += sellQty;
      totalSellVolumeUsd += quoteUsd;
      const sellUnitUsd = sellQty > 0 ? quoteUsd / sellQty : 0;

      // Consume FIFO lots
      let toMatch = sellQty;
      let matchedQty = 0;
      let matchedCostUsd = 0;
      let matchedEntryFeesUsd = 0;
      let holdDayWeighted = 0;

      for (const lot of fifoLots) {
        if (toMatch <= 1e-10) break;
        if (lot.remainingQty <= 1e-10) continue;
        const take = Math.min(lot.remainingQty, toMatch);
        const frac = lot.remainingQty > 0 ? take / lot.remainingQty : 0;
        const allocFee = lot.remainingFeeUsd * frac;

        matchedQty += take;
        matchedCostUsd += take * lot.unitCostUsd;
        matchedEntryFeesUsd += allocFee;
        const days = Math.max(0, (fill.time - lot.time) / 86_400_000);
        holdDayWeighted += take * days;

        lot.remainingQty = Math.max(0, lot.remainingQty - take);
        lot.remainingFeeUsd = Math.max(0, lot.remainingFeeUsd - allocFee);
        toMatch -= take;
      }

      // Reduce moving-WAC pool proportionally (WAC unit cost stays unchanged on sell!)
      const wacTake = Math.min(wacQty, sellQty);
      wacQty = Math.max(0, wacQty - wacTake);
      if (wacQty <= 1e-10) {
        wacQty = 0;
        wacAvgCostUsd = 0;
      }

      const unmatched = Math.max(0, sellQty - matchedQty);
      if (unmatched > 1e-8) {
        unmatchedSellQty += unmatched;
      }

      const hasKnownCostBasis = matchedQty > 1e-10;
      const matchedProceedsUsd = matchedQty * sellUnitUsd;
      const grossPnlUsd = hasKnownCostBasis ? matchedProceedsUsd - matchedCostUsd : 0;
      const sellFeePortion = sellQty > 0 ? feeUsd * (matchedQty / sellQty) : feeUsd;
      const netPnlUsd = hasKnownCostBasis ? grossPnlUsd - matchedEntryFeesUsd - sellFeePortion : -feeUsd;

      if (hasKnownCostBasis) {
        totalRealizedGrossPnlUsd += grossPnlUsd;
        totalRealizedNetPnlUsd += netPnlUsd;
      } else {
        totalRealizedNetPnlUsd -= feeUsd;
      }

      sellMeta.set(idx, {
        matchedQty,
        unmatchedQty: unmatched,
        matchedCostBasisUsd: matchedCostUsd,
        matchedEntryFeesUsd,
        grossPnlUsd,
        netPnlUsd,
        hasKnownCostBasis,
        weightedHoldingDays: matchedQty > 0 ? Math.round(holdDayWeighted / matchedQty) : 0,
      });
    }
  });

  // Compute remaining open position metrics from open FIFO lots & moving-WAC
  const openLots = fifoLots.filter((l) => l.remainingQty > 1e-9);
  const openQty = openLots.reduce((s, l) => s + l.remainingQty, 0);
  const openCostBasisUsd = wacQty > 1e-9 ? wacQty * wacAvgCostUsd : 0;
  const openAvgCostUsd = wacQty > 1e-9 ? wacAvgCostUsd : null;
  const openEntryFeesUsd = openLots.reduce((s, l) => s + l.remainingFeeUsd, 0);
  const firstOpenMs = openLots.length > 0 ? openLots[0].time : null;
  const holdingDays = firstOpenMs ? Math.max(0, Math.floor((nowMs - firstOpenMs) / 86_400_000)) : 0;

  // Build final enriched BinancePersonalTrade records
  const trades: BinancePersonalTrade[] = sorted.map((fill, idx) => {
    const quoteUsd = Math.max(0, fill.quoteQtyUsd);
    const feeUsd = Math.max(0, fill.commissionUsd);
    const spotPx = currentPriceUsd > 0 ? currentPriceUsd : 0;

    if (fill.side === 'BUY') {
      const lot = lotByFillIndex.get(idx);
      const initialNetQty = lot ? lot.initialNetQty : fill.qty;
      const openRem = lot ? lot.remainingQty : 0;
      const isFullyOpen = initialNetQty > 0 && Math.abs(openRem - initialNetQty) <= 1e-7;
      const isClosed = openRem <= 1e-7;
      const statusLabel: 'OPEN_LOT' | 'PARTIALLY_CLOSED' | 'CLOSED_REALIZED' = isClosed
        ? 'CLOSED_REALIZED'
        : isFullyOpen
        ? 'OPEN_LOT'
        : 'PARTIALLY_CLOSED';

      const commAssetNorm = normalizeBinanceAssetSymbol(fill.commissionAsset).normalizedTicker;
      const isBaseFee = Boolean(commAssetNorm && commAssetNorm === baseAsset && fill.commission > 0);
      const openFrac = initialNetQty > 0 ? openRem / initialNetQty : 0;
      const openBasisUsd = isClosed ? 0 : quoteUsd * openFrac;
      const openFeeUsd = isClosed || isBaseFee ? 0 : feeUsd * openFrac;
      const currentLotValUsd = isClosed ? 0 : openRem * spotPx;
      const estExitFeeUsd = isClosed ? 0 : currentLotValUsd * exitFeeRate;
      const grossPnlUsd = isClosed || spotPx <= 0 ? 0 : currentLotValUsd - openBasisUsd;
      const totalFeeLossUsd = isClosed ? feeUsd : (isBaseFee ? feeUsd * openFrac : openFeeUsd) + estExitFeeUsd;
      const netPnlUsd = isClosed || spotPx <= 0 ? 0 : grossPnlUsd - openFeeUsd - estExitFeeUsd;
      const grossPct = openBasisUsd > 0.001 && !isClosed && spotPx > 0 ? (grossPnlUsd / openBasisUsd) * 100 : 0;
      const netPct = openBasisUsd > 0.001 && !isClosed && spotPx > 0 ? (netPnlUsd / openBasisUsd) * 100 : 0;
      const feeDragPct = quoteUsd > 0.001 ? (feeUsd / quoteUsd) * 100 : 0;
      const denomBreakeven = openRem * (1 - exitFeeRate);
      const breakevenUsd =
        !isClosed && denomBreakeven > 1e-9
          ? (openBasisUsd + openFeeUsd) / denomBreakeven
          : initialNetQty > 1e-9
          ? (quoteUsd + (isBaseFee ? 0 : feeUsd)) / initialNetQty
          : fill.price;
      const distBePct =
        !isClosed && spotPx > 0 && breakevenUsd > 0 ? ((breakevenUsd - spotPx) / spotPx) * 100 : 0;
      const lotDays = isClosed ? 0 : Math.max(0, Math.floor((nowMs - fill.time) / 86_400_000));
      const annDivLotUsd = !isClosed && spotPx > 0 ? currentLotValUsd * (divYieldPct / 100) : 0;

      return {
        id: fill.id,
        externalId: fill.externalId,
        orderId: fill.orderId,
        orderIdStr: fill.orderIdStr,
        symbol: fill.symbol,
        rawSymbol: fill.rawSymbol,
        baseAsset: fill.baseAsset,
        quoteAsset: fill.quoteAsset,
        side: 'BUY',
        orderType: fill.orderType,
        session: fill.session,
        price: r8(fill.price),
        qty: r8(fill.qty),
        quoteQty: r8(fill.quoteQty),
        quoteQtyUsd: r4(quoteUsd),
        quoteQtyMad: r2(quoteUsd * fx),
        commission: r8(fill.commission),
        commissionAsset: fill.commissionAsset,
        commissionUsd: r6(feeUsd),
        commissionMad: r4(feeUsd * fx),
        feeSource: fill.feeSource,
        time: fill.time,
        executedAt: new Date(fill.time).toISOString(),
        isMaker: fill.isMaker,
        tradeSource: fill.tradeSource,
        isCompletedTrade: isClosed,
        tradeStatusLabel: statusLabel,
        hasKnownCostBasis: true,
        openQtyRemaining: r8(openRem),
        currentMarketPriceUsd: r6(spotPx),
        currentMarketPriceMad: r4(spotPx * fx),
        currentLotValueUsd: r4(currentLotValUsd),
        currentLotValueMad: r2(currentLotValUsd * fx),
        matchedCostBasisUsd: r4(openBasisUsd),
        grossTradePnlUsd: r4(grossPnlUsd),
        grossTradePnlMad: r2(grossPnlUsd * fx),
        grossTradePnlPercent: r2(grossPct),
        estimatedExitFeeUsd: r6(estExitFeeUsd),
        estimatedExitFeeMad: r4(estExitFeeUsd * fx),
        totalFeeLossUsd: r6(totalFeeLossUsd),
        totalFeeLossMad: r4(totalFeeLossUsd * fx),
        feeDragPercent: r4(feeDragPct),
        netTradePnlUsd: r4(netPnlUsd),
        netTradePnlMad: r2(netPnlUsd * fx),
        netTradePnlPercent: r2(netPct),
        breakevenPriceUsd: r6(breakevenUsd),
        breakevenPriceMad: r4(breakevenUsd * fx),
        distanceToBreakevenPercent: r2(distBePct),
        holdingDays: lotDays,
        dividendYieldPercent: r2(divYieldPct),
        annualDividendLotUsd: r4(annDivLotUsd),
        annualDividendLotMad: r2(annDivLotUsd * fx),
        // Never fabricate accrued dividends on individual trades
        accruedDividendUsd: 0,
        accruedDividendMad: 0,
        totalReturnWithDividendUsd: r4(netPnlUsd),
        totalReturnWithDividendMad: r2(netPnlUsd * fx),
      };
    }

    // SELL
    const sm = sellMeta.get(idx)!;
    const totalFeeLossUsd = sm.matchedEntryFeesUsd + feeUsd;
    const grossPct =
      sm.hasKnownCostBasis && sm.matchedCostBasisUsd > 0.001
        ? (sm.grossPnlUsd / sm.matchedCostBasisUsd) * 100
        : 0;
    const netPct =
      sm.hasKnownCostBasis && sm.matchedCostBasisUsd > 0.001
        ? (sm.netPnlUsd / sm.matchedCostBasisUsd) * 100
        : 0;
    const feeDragPct = quoteUsd > 0.001 ? (feeUsd / quoteUsd) * 100 : 0;

    return {
      id: fill.id,
      externalId: fill.externalId,
      orderId: fill.orderId,
      orderIdStr: fill.orderIdStr,
      symbol: fill.symbol,
      rawSymbol: fill.rawSymbol,
      baseAsset: fill.baseAsset,
      quoteAsset: fill.quoteAsset,
      side: 'SELL',
      orderType: fill.orderType,
      session: fill.session,
      price: r8(fill.price),
      qty: r8(fill.qty),
      quoteQty: r8(fill.quoteQty),
      quoteQtyUsd: r4(quoteUsd),
      quoteQtyMad: r2(quoteUsd * fx),
      commission: r8(fill.commission),
      commissionAsset: fill.commissionAsset,
      commissionUsd: r6(feeUsd),
      commissionMad: r4(feeUsd * fx),
      feeSource: fill.feeSource,
      time: fill.time,
      executedAt: new Date(fill.time).toISOString(),
      isMaker: fill.isMaker,
      tradeSource: fill.tradeSource,
      isCompletedTrade: true,
      tradeStatusLabel: 'CLOSED_REALIZED',
      hasKnownCostBasis: sm.hasKnownCostBasis && sm.unmatchedQty <= 1e-8,
      openQtyRemaining: 0,
      currentMarketPriceUsd: r6(spotPx),
      currentMarketPriceMad: r4(spotPx * fx),
      currentLotValueUsd: 0,
      currentLotValueMad: 0,
      matchedCostBasisUsd: r4(sm.matchedCostBasisUsd),
      grossTradePnlUsd: r4(sm.grossPnlUsd),
      grossTradePnlMad: r2(sm.grossPnlUsd * fx),
      grossTradePnlPercent: r2(grossPct),
      estimatedExitFeeUsd: 0,
      estimatedExitFeeMad: 0,
      totalFeeLossUsd: r6(totalFeeLossUsd),
      totalFeeLossMad: r4(totalFeeLossUsd * fx),
      feeDragPercent: r4(feeDragPct),
      netTradePnlUsd: r4(sm.netPnlUsd),
      netTradePnlMad: r2(sm.netPnlUsd * fx),
      netTradePnlPercent: r2(netPct),
      breakevenPriceUsd: sm.matchedQty > 1e-9 ? r6((sm.matchedCostBasisUsd + totalFeeLossUsd) / sm.matchedQty) : 0,
      breakevenPriceMad: sm.matchedQty > 1e-9 ? r4(((sm.matchedCostBasisUsd + totalFeeLossUsd) / sm.matchedQty) * fx) : 0,
      distanceToBreakevenPercent: 0,
      holdingDays: sm.weightedHoldingDays,
      dividendYieldPercent: r2(divYieldPct),
      annualDividendLotUsd: 0,
      annualDividendLotMad: 0,
      accruedDividendUsd: 0,
      accruedDividendMad: 0,
      totalReturnWithDividendUsd: r4(sm.netPnlUsd),
      totalReturnWithDividendMad: r2(sm.netPnlUsd * fx),
    };
  });

  // Sort trades newest-first for UI display
  trades.sort((a, b) => b.time - a.time || b.id - a.id);

  const openMarketValUsd = currentPriceUsd > 0 ? openQty * currentPriceUsd : 0;
  const unrealizedOpenPnlUsd = openQty > 1e-9 && currentPriceUsd > 0 ? openMarketValUsd - openCostBasisUsd : 0;
  const openEstExitFeeUsd = openMarketValUsd * exitFeeRate;
  const netTotalPnlAfterFeesUsd = totalRealizedNetPnlUsd + unrealizedOpenPnlUsd - openEntryFeesUsd - openEstExitFeeUsd;
  const denomBe = openQty * (1 - exitFeeRate);
  const breakevenPriceUsd =
    denomBe > 1e-9 && openAvgCostUsd !== null ? (openCostBasisUsd + openEntryFeesUsd) / denomBe : 0;
  const totalVolUsd = totalBuyVolumeUsd + totalSellVolumeUsd;
  const feeDragPercent = totalVolUsd > 0.001 ? (totalFeesUsd / totalVolUsd) * 100 : 0;

  const avgBuyPriceDisplay =
    openAvgCostUsd !== null
      ? openAvgCostUsd
      : totalBoughtQty > 1e-9
      ? totalBuyVolumeUsd / totalBoughtQty
      : 0;

  const costBasisSource: SymbolAccountingResult['costBasisSource'] = hasEquity
    ? 'equity_trades'
    : hasSpot
    ? 'trades'
    : hasConvert
    ? 'convert'
    : 'trades';

  return {
    trades,
    summary: {
      symbol,
      baseAsset,
      quoteAsset,
      tradeCount: sorted.length,
      buyCount,
      sellCount,
      totalBoughtQty: r8(totalBoughtQty),
      totalSoldQty: r8(totalSoldQty),
      netAccumulatedQty: r8(openQty),
      totalBuyVolumeUsd: r4(totalBuyVolumeUsd),
      totalSellVolumeUsd: r4(totalSellVolumeUsd),
      avgBuyPriceUsd: r6(avgBuyPriceDisplay),
      avgSellPriceUsd: totalSoldQty > 1e-9 ? r6(totalSellVolumeUsd / totalSoldQty) : 0,
      realizedPnlUsd: r4(totalRealizedNetPnlUsd),
      realizedPnlMad: r2(totalRealizedNetPnlUsd * fx),
      grossRealizedPnlUsd: r4(totalRealizedGrossPnlUsd),
      unrealizedOpenPnlUsd: r4(unrealizedOpenPnlUsd),
      unrealizedOpenPnlMad: r2(unrealizedOpenPnlUsd * fx),
      netTotalPnlAfterFeesUsd: r4(netTotalPnlAfterFeesUsd),
      netTotalPnlAfterFeesMad: r2(netTotalPnlAfterFeesUsd * fx),
      breakevenPriceUsd: r6(breakevenPriceUsd),
      totalFeesUsd: r6(totalFeesUsd),
      totalFeesMad: r4(totalFeesUsd * fx),
      openEntryFeesUsd: r6(openEntryFeesUsd),
      feeDragPercent: r4(feeDragPercent),
      firstTradeTime: new Date(sorted[0].time).toISOString(),
      lastTradeTime: new Date(sorted[sorted.length - 1].time).toISOString(),
      unmatchedSellQty: r8(unmatchedSellQty),
    },
    openAvgCostUsd: openAvgCostUsd !== null ? r6(openAvgCostUsd) : null,
    openQty: r8(openQty),
    openCostBasisUsd: r4(openCostBasisUsd),
    openEntryFeesUsd: r6(openEntryFeesUsd),
    unmatchedSellQty: r8(unmatchedSellQty),
    firstOpenTradeAt: firstOpenMs ? new Date(firstOpenMs).toISOString() : null,
    holdingDays,
    costBasisSource,
  };
}

// ============================================================================
// 7. FIFO OPEN-LOT MATCHING FOR MANUAL STOCK ORDERS
// ============================================================================

export function computeManualOrderOpenLots(
  orders: Pick<StockOrder, 'id' | 'positionId' | 'action' | 'shares' | 'executedAt'>[]
): Map<string, { openQtyRemaining: number; isOpenLot: boolean; status: 'OPEN_LOT' | 'PARTIALLY_CLOSED' | 'CLOSED_REALIZED' }> {
  const result = new Map<
    string,
    { openQtyRemaining: number; isOpenLot: boolean; status: 'OPEN_LOT' | 'PARTIALLY_CLOSED' | 'CLOSED_REALIZED' }
  >();

  const byPosition = new Map<string, typeof orders>();
  for (const o of orders) {
    if (o.action === 'DIVIDEND') continue;
    const key = o.positionId || 'unknown';
    const list = byPosition.get(key) || [];
    list.push(o);
    byPosition.set(key, list);
  }

  for (const posOrders of byPosition.values()) {
    const sorted = [...posOrders].sort(
      (a, b) => new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime() || a.id.localeCompare(b.id)
    );
    const openBuys: { id: string; initial: number; remaining: number }[] = [];

    for (const o of sorted) {
      const qty = Math.max(0, toFiniteNum(o.shares, 0));
      if (o.action === 'BUY') {
        openBuys.push({ id: o.id, initial: qty, remaining: qty });
      } else if (o.action === 'SELL') {
        let toSell = qty;
        for (const lot of openBuys) {
          if (toSell <= 1e-9) break;
          if (lot.remaining <= 1e-9) continue;
          const take = Math.min(lot.remaining, toSell);
          lot.remaining = Math.max(0, lot.remaining - take);
          toSell -= take;
        }
        result.set(o.id, { openQtyRemaining: 0, isOpenLot: false, status: 'CLOSED_REALIZED' });
      }
    }

    for (const lot of openBuys) {
      const closed = lot.remaining <= 1e-7;
      const full = !closed && Math.abs(lot.remaining - lot.initial) <= 1e-7;
      result.set(lot.id, {
        openQtyRemaining: r8(lot.remaining),
        isOpenLot: !closed,
        status: closed ? 'CLOSED_REALIZED' : full ? 'OPEN_LOT' : 'PARTIALLY_CLOSED',
      });
    }
  }

  return result;
}

// ============================================================================
// 8. UNIFIED STOCK-FIRST TRADE HISTORY MERGER & FILTER
// ============================================================================

export type HistoryAssetFocus = 'stocks' | 'all';
export type HistorySourceFilter = 'all' | 'EQUITY' | 'SPOT' | 'CONVERT' | 'MANUAL';
export type HistorySideFilter = 'ALL' | 'BUY' | 'SELL';

export function buildUnifiedHistoryRows(params: {
  binanceTrades: BinancePersonalTrade[];
  manualOrders: StockOrder[];
  usdToMad: number;
  eurToMad: number;
  stockTickerSet?: Set<string>;
  categoryByAsset?: Record<string, BinanceAssetCategory>;
}): UnifiedStockHistoryRow[] {
  const fxUsd = params.usdToMad > 0 ? params.usdToMad : 9.95;
  const fxEur = params.eurToMad > 0 ? params.eurToMad : 10.82;
  const rows: UnifiedStockHistoryRow[] = [];

  for (const t of params.binanceTrades) {
    // Ignore any legacy fabricated rows if ever passed from old cache
    if (t.tradeSource === 'BENCHMARK') continue;
    const norm = normalizeBinanceAssetSymbol(t.rawSymbol || t.baseAsset || t.symbol);
    const ticker = norm.normalizedTicker || t.baseAsset || t.symbol;
    const cat = params.categoryByAsset?.[ticker] || params.categoryByAsset?.[t.baseAsset];
    const isStock =
      t.tradeSource === 'EQUITY' ||
      norm.isEquityPrefixed ||
      cat === 'Tokenized Stocks & Equities' ||
      Boolean(params.stockTickerSet?.has(ticker)) ||
      classifyAssetClass({ ticker: t.rawSymbol || ticker }) === 'STOCK';

    const source: UnifiedStockHistoryRow['source'] =
      t.tradeSource === 'EQUITY'
        ? 'EQUITY'
        : t.tradeSource === 'CONVERT'
        ? 'CONVERT'
        : 'SPOT';

    const feeMad =
      t.commissionMad !== undefined ? t.commissionMad : (t.commissionUsd || 0) * fxUsd;
    const feeUsd = t.commissionUsd || 0;
    const isSell = t.side === 'SELL';
    const hasBasis = isSell ? t.hasKnownCostBasis !== false : true;
    const pnlMad = isSell && !hasBasis ? null : r2(t.netTradePnlMad ?? t.grossTradePnlMad ?? 0);
    const pnlUsd = isSell && !hasBasis ? null : r4(t.netTradePnlUsd ?? t.grossTradePnlUsd ?? 0);

    rows.push({
      key: `bn:${source}:${t.externalId || `${t.symbol}:${t.id}:${t.time}`}`,
      origin: 'binance',
      source,
      sourceLabel:
        source === 'EQUITY'
          ? 'Binance Stocks'
          : source === 'CONVERT'
          ? 'Binance Convert'
          : 'Binance Spot',
      ticker,
      rawSymbol: t.rawSymbol || t.symbol,
      quoteAsset: t.quoteAsset || 'USD',
      side: t.side,
      orderType: t.orderType || (source === 'CONVERT' ? 'CONVERT' : undefined),
      session: t.session,
      isStock,
      qty: t.qty,
      priceNative: t.price,
      totalNative: t.quoteQty,
      totalUsd: r2(t.quoteQtyUsd || 0),
      totalMad: r2(t.quoteQtyMad || (t.quoteQtyUsd || 0) * fxUsd),
      feeNative: t.commission || 0,
      feeAsset: t.commissionAsset || t.quoteAsset || 'USD',
      feeUsd: r4(feeUsd),
      feeMad: r2(feeMad),
      feeSource: t.feeSource || (feeUsd > 0 ? 'exact' : 'unknown'),
      pnlUsd,
      pnlMad,
      pnlPercent: isSell && !hasBasis ? null : t.netTradePnlPercent ?? null,
      hasKnownCostBasis: hasBasis,
      statusLabel: t.tradeStatusLabel || (isSell ? 'CLOSED_REALIZED' : 'OPEN_LOT'),
      openQtyRemaining: t.openQtyRemaining ?? 0,
      executedAt: t.executedAt || new Date(t.time).toISOString(),
      timestamp: t.time || Date.parse(t.executedAt) || 0,
      orderIdStr: t.orderIdStr || String(t.orderId || ''),
    });
  }

  for (const o of params.manualOrders) {
    if (o.action === 'DIVIDEND') continue;
    const ticker = normalizeStockTicker(o.ticker || '') || (o.ticker || '').toUpperCase();
    const curr = (o.currency || 'USD').toUpperCase();
    const rate = curr === 'MAD' ? 1 : curr === 'EUR' ? fxEur : fxUsd;
    const qty = toFiniteNum(o.shares, 0);
    const price = toFiniteNum(o.pricePerShare, 0);
    const totalNative = toFiniteNum(o.totalNativeAmount, qty * price);
    const totalMad = toFiniteNum(o.totalMadAmount, totalNative * rate);
    const totalUsd = totalMad / fxUsd;
    const feeNative = toFiniteNum(o.feeNative, 0) + toFiniteNum(o.taxNative, 0);
    const feeMad = o.feeMad !== undefined ? o.feeMad : feeNative * rate;
    const feeUsd = feeMad / fxUsd;
    const isSell = o.action === 'SELL';
    const realizedMad = toFiniteNum(o.realizedPnlMad, 0);
    const openRem = o.openQtyRemaining ?? (o.isOpenLot ? qty : 0);
    const statusLabel: UnifiedStockHistoryRow['statusLabel'] = isSell
      ? 'CLOSED_REALIZED'
      : openRem <= 1e-7
      ? 'CLOSED_REALIZED'
      : Math.abs(openRem - qty) <= 1e-7
      ? 'OPEN_LOT'
      : 'PARTIALLY_CLOSED';

    const pnlMad = isSell
      ? r2(realizedMad)
      : statusLabel === 'CLOSED_REALIZED'
      ? 0
      : r2(o.netOrderPnlMad ?? o.grossOrderPnlMad ?? 0);
    const pnlUsd = r4(pnlMad / fxUsd);
    const isStock = classifyAssetClass({ ticker }) === 'STOCK';

    rows.push({
      key: `man:${o.id}`,
      origin: 'manual',
      manualOrderId: o.id,
      source: 'MANUAL',
      sourceLabel: o.walletName ? `Manual · ${o.walletName}` : 'Manual',
      ticker,
      rawSymbol: o.ticker || ticker,
      quoteAsset: curr,
      side: o.action,
      isStock,
      qty: r8(qty),
      priceNative: r6(price),
      totalNative: r4(totalNative),
      totalUsd: r2(totalUsd),
      totalMad: r2(totalMad),
      feeNative: r6(feeNative),
      feeAsset: curr,
      feeUsd: r4(feeUsd),
      feeMad: r2(feeMad),
      feeSource: 'exact',
      pnlUsd,
      pnlMad,
      pnlPercent: isSell
        ? totalMad > 0.01
          ? r2((realizedMad / totalMad) * 100)
          : null
        : statusLabel === 'CLOSED_REALIZED'
        ? null
        : o.netOrderPnlPercent ?? null,
      hasKnownCostBasis: true,
      statusLabel,
      openQtyRemaining: r8(openRem),
      executedAt: o.executedAt,
      timestamp: Date.parse(o.executedAt) || 0,
      orderIdStr: o.id,
      notes: o.notes || undefined,
    });
  }

  rows.sort((a, b) => b.timestamp - a.timestamp || b.key.localeCompare(a.key));
  return rows;
}

export function filterAndSummarizeUnifiedHistory(
  rows: UnifiedStockHistoryRow[],
  filters: {
    assetFocus: HistoryAssetFocus;
    source: HistorySourceFilter;
    side: HistorySideFilter;
    search: string;
    days?: number;
    nowMs?: number;
  }
): {
  filtered: UnifiedStockHistoryRow[];
  summary: {
    totalCount: number;
    stockCount: number;
    buyVolumeMad: number;
    sellVolumeMad: number;
    totalFeesMad: number;
    realizedPnlMad: number;
    unknownBasisSellCount: number;
  };
} {
  const q = (filters.search || '').trim().toUpperCase();
  const cutoff =
    filters.days && filters.days > 0
      ? (filters.nowMs ?? Date.now()) - filters.days * 24 * 60 * 60 * 1000
      : 0;

  const filtered = rows.filter((row) => {
    if (filters.assetFocus === 'stocks' && !row.isStock) return false;
    if (filters.source !== 'all' && row.source !== filters.source) return false;
    if (filters.side !== 'ALL' && row.side !== filters.side) return false;
    if (cutoff > 0 && row.timestamp > 0 && row.timestamp < cutoff) return false;
    if (q) {
      const hay = `${row.ticker} ${row.rawSymbol} ${row.quoteAsset} ${row.sourceLabel} ${row.notes || ''}`.toUpperCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  let stockCount = 0;
  let buyVolumeMad = 0;
  let sellVolumeMad = 0;
  let totalFeesMad = 0;
  let realizedPnlMad = 0;
  let unknownBasisSellCount = 0;

  for (const row of filtered) {
    if (row.isStock) stockCount += 1;
    if (row.side === 'BUY') buyVolumeMad += row.totalMad;
    else sellVolumeMad += row.totalMad;
    if (row.feeSource !== 'unknown') {
      totalFeesMad += Math.max(0, row.feeMad);
    }
    if (row.side === 'SELL') {
      if (row.hasKnownCostBasis && row.pnlMad !== null) {
        realizedPnlMad += row.pnlMad;
      } else if (!row.hasKnownCostBasis) {
        unknownBasisSellCount += 1;
      }
    }
  }

  return {
    filtered,
    summary: {
      totalCount: filtered.length,
      stockCount,
      buyVolumeMad: r2(buyVolumeMad),
      sellVolumeMad: r2(sellVolumeMad),
      totalFeesMad: r2(totalFeesMad),
      realizedPnlMad: r2(realizedPnlMad),
      unknownBasisSellCount,
    },
  };
}
