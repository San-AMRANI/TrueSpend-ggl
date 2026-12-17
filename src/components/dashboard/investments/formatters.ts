import type {
  BinancePriceSource,
  FundingChannel,
  FundingReceivedAsset,
  PriceFreshnessState,
  StockMarketType,
  StockOrderAction,
  StockPosition,
  WalletCapitalFlowEntry,
} from '../../../types';

export type DisplayCurrency = 'MAD' | 'USD';

export type StocksSubView =
  | 'overview'
  | 'charts'
  | 'history'
  | 'watchlist'
  | 'capital'
  | 'helpers'
  | 'analytics';

export type HelperToolId = 'sizer' | 'average_down' | 'trim' | 'rebalancer' | 'projections';

export interface PositionModalDraft {
  mode: 'create' | 'edit';
  position?: StockPosition | null;
  ticker?: string;
  companyName?: string;
  market?: StockMarketType;
  sector?: string;
  currency?: string;
  currentPrice?: number;
  annualDividendPerShare?: number;
  isWatchlistOnly?: boolean;
}

export interface OrderModalDraft {
  action: StockOrderAction;
  positionId?: string;
  ticker?: string;
  shares?: number;
  pricePerShare?: number;
  walletId?: string | null;
  notes?: string;
}

export interface TransferModalDraft {
  direction: 'deposit' | 'withdrawal';
  bankWalletId?: string;
  investmentWalletId?: string;
  amountMad?: number;
  notes?: string;
  channel?: FundingChannel;
  receivedAmount?: number;
  receivedAsset?: FundingReceivedAsset;
  externalOrderId?: string;
}

export interface FundingReceiptModalDraft {
  flow: WalletCapitalFlowEntry;
}

export interface ReconcileModalDraft {
  walletId: string;
  walletName: string;
  currentBalanceMad: number;
  suggestedBalanceMad?: number;
}

export interface HelperPrefill {
  tool: HelperToolId;
  ticker?: string;
  positionId?: string;
}

export function formatMad(value: number | undefined | null, decimals = 2): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  return `${num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} MAD`;
}

export function formatUsd(value: number | undefined | null, decimals = 2): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  const abs = Math.abs(num);
  const d = abs > 0 && abs < 1 ? 4 : decimals;
  const sign = num < 0 ? '-' : '';
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })}`;
}

export function formatUsdExact(value: number | undefined | null, decimals = 2): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatSignedUsdExact(value: number | undefined | null, decimals = 2): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  const threshold = decimals >= 4 ? 0.00005 : 0.004;
  const prefix = num > threshold ? '+' : '';
  return `${prefix}${formatUsdExact(num, decimals)}`;
}

export function formatNative(
  value: number | undefined | null,
  currency = 'USD',
  decimals?: number
): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  const cur = (currency || 'USD').toUpperCase();
  const abs = Math.abs(num);
  const d = decimals !== undefined ? decimals : abs > 0 && abs < 1 ? 4 : 2;
  const sign = num < 0 ? '-' : '';
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
  if (cur === 'USD' || cur === 'USDT' || cur === 'USDC') return `${sign}$${formatted}`;
  if (cur === 'EUR') return `${sign}€${formatted}`;
  return `${sign}${formatted} ${cur}`;
}

export function formatDisplay(
  valueMad: number | undefined | null,
  displayCurrency: DisplayCurrency,
  usdToMad: number,
  decimals = 2
): string {
  const mad = Number.isFinite(Number(valueMad)) ? Number(valueMad) : 0;
  if (displayCurrency === 'USD') {
    const rate = usdToMad > 0 ? usdToMad : 9.95;
    return formatUsd(mad / rate, decimals);
  }
  return formatMad(mad, decimals);
}

export function formatSignedDisplay(
  valueMad: number | undefined | null,
  displayCurrency: DisplayCurrency,
  usdToMad: number,
  decimals = 2
): string {
  const mad = Number.isFinite(Number(valueMad)) ? Number(valueMad) : 0;
  const prefix = mad > 0.004 ? '+' : '';
  return `${prefix}${formatDisplay(mad, displayCurrency, usdToMad, decimals)}`;
}

export function formatSignedPct(value: number | undefined | null, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  const num = Number(value);
  const prefix = num > 0.004 ? '+' : '';
  return `${prefix}${num.toFixed(decimals)}%`;
}

export function formatQty(value: number | undefined | null): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  const abs = Math.abs(num);
  if (abs === 0) return '0';
  if (abs >= 100) return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (abs >= 1) return num.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return num.toLocaleString('en-US', { maximumFractionDigits: 6 });
}

export function formatShortDate(value: string | Date | undefined | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatShortDateTime(value: string | Date | number | undefined | null): string {
  if (value === null || value === undefined || value === '') return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCompactAxis(
  value: number,
  displayCurrency: DisplayCurrency,
  usdToMad: number
): string {
  const rate = usdToMad > 0 ? usdToMad : 9.95;
  const v = displayCurrency === 'USD' ? value / rate : value;
  const abs = Math.abs(v);
  const sym = displayCurrency === 'USD' ? '$' : '';
  const sign = v < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return `${sign}${sym}${abs.toFixed(0)}`;
}

export function freshnessLabel(state?: PriceFreshnessState): string {
  switch (state) {
    case 'LIVE':
      return 'Live';
    case 'EOD_CACHED':
      return 'EOD';
    case 'DELAYED':
      return 'Delayed';
    case 'STALE':
      return 'Stale';
    case 'ESTIMATED':
      return 'Ref';
    case 'MANUAL':
      return 'Manual';
    default:
      return '';
  }
}

export function priceSourceLabel(source?: BinancePriceSource): string {
  switch (source) {
    case 'stablecoin_peg':
      return 'Peg';
    case 'binance_equity_quote':
      return 'Binance quote';
    case 'external_stock_quote':
      return 'Market quote';
    case 'binance_spot_ticker':
      return 'Spot';
    case 'binance_spot_cross':
      return 'Spot cross';
    case 'binance_btc_valuation':
      return 'BTC val.';
    case 'unpriced':
      return 'Unpriced';
    default:
      return '';
  }
}

export function costBasisSourceLabel(source?: string): string {
  switch (source) {
    case 'equity_trades':
      return 'equity fills';
    case 'trades':
      return 'spot fills';
    case 'convert':
      return 'convert';
    case 'capital_allocated':
      return 'est.';
    case 'spot_mark':
      return 'mark';
    default:
      return '';
  }
}

export function toneTextClass(tone: 'positive' | 'warning' | 'critical' | 'neutral'): string {
  switch (tone) {
    case 'positive':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'warning':
      return 'text-amber-600 dark:text-amber-400';
    case 'critical':
      return 'text-rose-600 dark:text-rose-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

export function signedTextClass(value: number | undefined | null): string {
  const num = Number(value || 0);
  if (num > 0.004) return 'text-emerald-600 dark:text-emerald-400';
  if (num < -0.004) return 'text-rose-600 dark:text-rose-400';
  return 'text-slate-600 dark:text-slate-400';
}

export function maskIfPrivate(formatted: string, isPrivacyMode: boolean): string {
  return isPrivacyMode ? '••••••' : formatted;
}

export function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function emitStocksToast(message: string, type: 'success' | 'error' | 'info' = 'success') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('truespend:toast', { detail: { message, type } }));
}

export function extractErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err && typeof (err as any).message === 'string') {
    return (err as any).message;
  }
  return fallback;
}
