import crypto from 'node:crypto';
import type {
  BinanceAccountOverview,
  BinanceAssetCategory,
  BinanceAssetDividendRecord,
  BinanceCorporateActionRecord,
  BinanceEquityOrderRecord,
  BinanceFeedStatus,
  BinanceP2pOrderRecord,
  BinancePersonalTrade,
  BinanceSpotAssetBalance,
  BinanceStableConversionRecord,
  BinanceSymbolTradeSummary,
  BinanceTradeHistoryPayload,
  BinanceUnsettledBalance,
} from '../../src/types/index.js';
import {
  classifyAssetClass,
  normalizeStockTicker,
  resolveCanonicalCompanyName,
  TICKER_TO_STOCK_SECTOR,
} from '../../src/lib/stockCategories.js';
import {
  allocateOrderFeesToExecutions,
  buildChunkedTimeWindows,
  computeAssetValuationPrice,
  computeItemized24hChange,
  computeSymbolTradeAccounting,
  dedupeNormalizedFills,
  isEurStablecoin,
  isUsdStablecoin,
  normalizeBinanceAssetSymbol,
  parseConvertTradeRow,
  parseEquityCorpActionRow,
  parseEquityOrderRow,
  parseEquityTradeRow,
  parseWalletBalanceRows,
  reconcileBinanceWallets,
  type RawNormalizedFill,
} from '../../src/lib/binancePortfolioEngine.js';
import {
  extractBinanceC2cRows,
  parseBinanceC2cOrderRow,
  parseStablecoinConvertRow,
} from '../../src/lib/p2pFundingEngine.js';

/**
 * Official Binance Spot REST API base endpoints.
 * Primary is api.binance.com with official regional/GCP fallback clusters for serverless resilience.
 */
const BINANCE_PRIVATE_ENDPOINTS = [
  'https://api.binance.com',
  'https://api-gcp.binance.com',
  'https://api1.binance.com',
  'https://api2.binance.com',
  'https://api3.binance.com',
  'https://api4.binance.com',
] as const;

const BINANCE_PUBLIC_ENDPOINTS = [
  'https://data-api.binance.vision',
  'https://api.binance.com',
  'https://api-gcp.binance.com',
  'https://api1.binance.com',
] as const;

/**
 * Strictly whitelisted read-only Binance endpoints.
 * Trading, withdrawals, transfers, minting, redeeming, and generic proxy endpoints are strictly prohibited.
 */
type AllowedSignedEndpoint =
  | '/api/v3/account'
  | '/api/v3/myTrades'
  | '/sapi/v1/account/apiRestrictions'
  | '/sapi/v1/asset/get-funding-asset'
  | '/sapi/v3/asset/getUserAsset'
  | '/sapi/v1/asset/wallet/balance'
  | '/sapi/v1/simple-earn/flexible/position'
  | '/sapi/v1/simple-earn/locked/position'
  | '/sapi/v1/convert/tradeFlow'
  | '/sapi/v1/asset/assetDividend'
  | '/sapi/v1/equity/trade/history'
  | '/sapi/v1/equity/order/history'
  | '/sapi/v1/equity/order/open-orders'
  | '/sapi/v1/equity/unsettled-balance'
  | '/sapi/v1/equity/corp-action/history'
  | '/sapi/v1/equity/tokenized/history'
  | '/sapi/v1/c2c/orderMatch/listUserOrderHistory';

type AllowedMarketDataEndpoint =
  | '/sapi/v1/equity/market/quote'
  | '/sapi/v1/equity/market/exchangeInfo'
  | '/sapi/v1/equity/market/tokenized-assets';

type AllowedPublicEndpoint = '/api/v3/time' | '/api/v3/ticker/24hr' | '/api/v3/ticker/price';

const ALLOWED_SIGNED_ENDPOINTS = new Set<AllowedSignedEndpoint>([
  '/api/v3/account',
  '/api/v3/myTrades',
  '/sapi/v1/account/apiRestrictions',
  '/sapi/v1/asset/get-funding-asset',
  '/sapi/v3/asset/getUserAsset',
  '/sapi/v1/asset/wallet/balance',
  '/sapi/v1/simple-earn/flexible/position',
  '/sapi/v1/simple-earn/locked/position',
  '/sapi/v1/convert/tradeFlow',
  '/sapi/v1/asset/assetDividend',
  '/sapi/v1/equity/trade/history',
  '/sapi/v1/equity/order/history',
  '/sapi/v1/equity/order/open-orders',
  '/sapi/v1/equity/unsettled-balance',
  '/sapi/v1/equity/corp-action/history',
  '/sapi/v1/equity/tokenized/history',
  '/sapi/v1/c2c/orderMatch/listUserOrderHistory',
]);

const ALLOWED_MARKET_DATA_ENDPOINTS = new Set<AllowedMarketDataEndpoint>([
  '/sapi/v1/equity/market/quote',
  '/sapi/v1/equity/market/exchangeInfo',
  '/sapi/v1/equity/market/tokenized-assets',
]);

const ALLOWED_PUBLIC_ENDPOINTS = new Set<AllowedPublicEndpoint>([
  '/api/v3/time',
  '/api/v3/ticker/24hr',
  '/api/v3/ticker/price',
]);

/**
 * Standard ASN.1 DER PKCS#8 prefix for a raw 32-byte Ed25519 private seed (OID 1.3.101.112)
 */
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

/**
 * Standard Spot Taker Fee Rate (0.10% = 0.001) used for estimating exit fee & breakeven price
 */
const DEFAULT_TAKER_FEE_RATE = 0.001;

const ASSET_METADATA: Record<
  string,
  { name: string; category: BinanceAssetCategory; dividendYieldPercent?: number }
> = {
  // Stablecoins & Fiat
  USDT: { name: 'Tether USD', category: 'Stablecoin / Fiat Reserve', dividendYieldPercent: 0 },
  USDC: { name: 'USD Coin', category: 'Stablecoin / Fiat Reserve', dividendYieldPercent: 0 },
  FDUSD: { name: 'First Digital USD', category: 'Stablecoin / Fiat Reserve', dividendYieldPercent: 0 },
  DAI: { name: 'Dai Stablecoin', category: 'Stablecoin / Fiat Reserve', dividendYieldPercent: 0 },
  BUSD: { name: 'Binance USD', category: 'Stablecoin / Fiat Reserve', dividendYieldPercent: 0 },
  EUR: { name: 'Euro', category: 'Stablecoin / Fiat Reserve', dividendYieldPercent: 0 },
  AEUR: { name: 'Anchored Coins EUR', category: 'Stablecoin / Fiat Reserve', dividendYieldPercent: 0 },
  USD: { name: 'US Dollar', category: 'Stablecoin / Fiat Reserve', dividendYieldPercent: 0 },

  // Tokenized Stocks & Equities (Funding Wallet & Spot)
  TSLA: { name: 'Tesla Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  AAPL: { name: 'Apple Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.44 },
  NVDA: { name: 'NVIDIA Corp.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.03 },
  MSFT: { name: 'Microsoft Corp.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.78 },
  AMZN: { name: 'Amazon.com Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  GOOGL: { name: 'Alphabet Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.45 },
  GOOG: { name: 'Alphabet Inc. (Class C)', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.45 },
  META: { name: 'Meta Platforms Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.35 },
  COIN: { name: 'Coinbase Global', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  MSTR: { name: 'MicroStrategy Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  SPY: { name: 'SPDR S&P 500 ETF Trust', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.24 },
  QQQ: { name: 'Invesco QQQ Trust', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.58 },
  VOO: { name: 'Vanguard S&P 500 ETF', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.26 },
  SCHD: { name: 'Schwab US Dividend Equity ETF', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 3.55 },
  BABA: { name: 'Alibaba Group Holding', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.15 },
  NFLX: { name: 'Netflix Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  AMD: { name: 'Advanced Micro Devices', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  INTC: { name: 'Intel Corp.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.5 },
  PLTR: { name: 'Palantir Technologies', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  TSM: { name: 'Taiwan Semiconductor (TSMC)', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.4 },
  ASML: { name: 'ASML Holding NV', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.75 },
  ARM: { name: 'Arm Holdings plc', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  MU: { name: 'Micron Technology', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.45 },
  SMCI: { name: 'Super Micro Computer', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  CRM: { name: 'Salesforce Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.6 },
  ORCL: { name: 'Oracle Corp.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.95 },
  ADBE: { name: 'Adobe Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  CAT: { name: 'Caterpillar Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.48 },
  DE: { name: 'Deere & Co. (John Deere)', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.42 },
  GE: { name: 'GE Aerospace', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.65 },
  HON: { name: 'Honeywell International', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 2.1 },
  BA: { name: 'Boeing Co.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  LMT: { name: 'Lockheed Martin Corp.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 2.65 },
  F: { name: 'Ford Motor Co.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 5.4 },
  GM: { name: 'General Motors Co.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.05 },
  DIS: { name: 'Walt Disney Co.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.85 },
  PYPL: { name: 'PayPal Holdings', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  V: { name: 'Visa Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.76 },
  MA: { name: 'Mastercard Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.55 },
  JPM: { name: 'JPMorgan Chase & Co.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 2.15 },
  BAC: { name: 'Bank of America Corp.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 2.45 },
  GS: { name: 'Goldman Sachs Group', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 2.2 },
  MS: { name: 'Morgan Stanley', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 3.1 },
  WFC: { name: 'Wells Fargo & Co.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 2.35 },
  KO: { name: 'Coca-Cola Co.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 3.05 },
  PEP: { name: 'PepsiCo Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 3.2 },
  WMT: { name: 'Walmart Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.1 },
  MCD: { name: "McDonald's Corp.", category: 'Tokenized Stocks & Equities', dividendYieldPercent: 2.35 },
  NKE: { name: 'Nike Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.85 },
  LLY: { name: 'Eli Lilly & Co.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.65 },
  UNH: { name: 'UnitedHealth Group', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.55 },
  JNJ: { name: 'Johnson & Johnson', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 3.15 },
  XOM: { name: 'Exxon Mobil Corp.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 3.35 },
  CVX: { name: 'Chevron Corp.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 4.15 },
  O: { name: 'Realty Income Corp.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 5.45 },
  AVGO: { name: 'Broadcom Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 1.2 },
  COST: { name: 'Costco Wholesale', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0.52 },
  BRK: { name: 'Berkshire Hathaway', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  'BRK-B': { name: 'Berkshire Hathaway (Class B)', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  USAR: { name: 'USA Rare Earth, Inc.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },
  MP: { name: 'MP Materials Corp.', category: 'Tokenized Stocks & Equities', dividendYieldPercent: 0 },

  // Layer 1 Core
  BTC: { name: 'Bitcoin', category: 'Layer 1 Core', dividendYieldPercent: 0 },
  ETH: { name: 'Ethereum', category: 'Layer 1 Core', dividendYieldPercent: 2.8 },
  BNB: { name: 'BNB', category: 'Layer 1 Core', dividendYieldPercent: 1.5 },
  SOL: { name: 'Solana', category: 'Layer 1 Core', dividendYieldPercent: 5.2 },
  XRP: { name: 'XRP', category: 'Layer 1 Core', dividendYieldPercent: 0 },
  ADA: { name: 'Cardano', category: 'Layer 1 Core', dividendYieldPercent: 2.9 },
  AVAX: { name: 'Avalanche', category: 'Layer 1 Core', dividendYieldPercent: 4.1 },
  SUI: { name: 'Sui', category: 'Layer 1 Core', dividendYieldPercent: 2.5 },
  TON: { name: 'Toncoin', category: 'Layer 1 Core', dividendYieldPercent: 3.0 },
  DOT: { name: 'Polkadot', category: 'Layer 1 Core', dividendYieldPercent: 7.5 },
  NEAR: { name: 'NEAR Protocol', category: 'Layer 1 Core', dividendYieldPercent: 4.5 },
  APT: { name: 'Aptos', category: 'Layer 1 Core', dividendYieldPercent: 3.8 },
  ATOM: { name: 'Cosmos', category: 'Layer 1 Core', dividendYieldPercent: 8.2 },
  TRX: { name: 'TRON', category: 'Layer 1 Core', dividendYieldPercent: 3.6 },
  LTC: { name: 'Litecoin', category: 'Layer 1 Core', dividendYieldPercent: 0 },
  BCH: { name: 'Bitcoin Cash', category: 'Layer 1 Core', dividendYieldPercent: 0 },

  // DeFi & Infrastructure
  LINK: { name: 'Chainlink', category: 'DeFi & Infrastructure', dividendYieldPercent: 0 },
  UNI: { name: 'Uniswap', category: 'DeFi & Infrastructure', dividendYieldPercent: 0 },
  AAVE: { name: 'Aave', category: 'DeFi & Infrastructure', dividendYieldPercent: 1.8 },
  MKR: { name: 'Maker', category: 'DeFi & Infrastructure', dividendYieldPercent: 0 },
  LDO: { name: 'Lido DAO', category: 'DeFi & Infrastructure', dividendYieldPercent: 0 },
  INJ: { name: 'Injective', category: 'DeFi & Infrastructure', dividendYieldPercent: 5.0 },
  PYTH: { name: 'Pyth Network', category: 'DeFi & Infrastructure', dividendYieldPercent: 0 },
  JUP: { name: 'Jupiter', category: 'DeFi & Infrastructure', dividendYieldPercent: 0 },
  PENDLE: { name: 'Pendle', category: 'DeFi & Infrastructure', dividendYieldPercent: 2.2 },
  RUNE: { name: 'THORChain', category: 'DeFi & Infrastructure', dividendYieldPercent: 0 },

  // Layer 2 & Scaling
  ARB: { name: 'Arbitrum', category: 'Layer 2 & Scaling', dividendYieldPercent: 0 },
  OP: { name: 'Optimism', category: 'Layer 2 & Scaling', dividendYieldPercent: 0 },
  POL: { name: 'Polygon Ecosystem Token', category: 'Layer 2 & Scaling', dividendYieldPercent: 2.1 },
  MATIC: { name: 'Polygon', category: 'Layer 2 & Scaling', dividendYieldPercent: 2.1 },
  STRK: { name: 'Starknet', category: 'Layer 2 & Scaling', dividendYieldPercent: 0 },
  IMX: { name: 'Immutable', category: 'Layer 2 & Scaling', dividendYieldPercent: 0 },

  // AI & Compute
  FET: { name: 'Artificial Superintelligence Alliance', category: 'AI & Compute', dividendYieldPercent: 0 },
  RENDER: { name: 'Render', category: 'AI & Compute', dividendYieldPercent: 0 },
  RNDR: { name: 'Render Token', category: 'AI & Compute', dividendYieldPercent: 0 },
  TAO: { name: 'Bittensor', category: 'AI & Compute', dividendYieldPercent: 4.0 },
  WLD: { name: 'Worldcoin', category: 'AI & Compute', dividendYieldPercent: 0 },
  GRT: { name: 'The Graph', category: 'AI & Compute', dividendYieldPercent: 0 },

  // Real World Assets
  PAXG: { name: 'PAX Gold (Physical Gold)', category: 'Real World Assets', dividendYieldPercent: 0 },
  ONDO: { name: 'Ondo Finance', category: 'Real World Assets', dividendYieldPercent: 0 },
  OM: { name: 'MANTRA', category: 'Real World Assets', dividendYieldPercent: 0 },

  // Digital Assets
  DOGE: { name: 'Dogecoin', category: 'Digital Assets', dividendYieldPercent: 0 },
  SHIB: { name: 'Shiba Inu', category: 'Digital Assets', dividendYieldPercent: 0 },
  PEPE: { name: 'Pepe', category: 'Digital Assets', dividendYieldPercent: 0 },
};

const USD_PEGGED_STABLECOINS = new Set(['USDT', 'USDC', 'FDUSD', 'DAI', 'BUSD', 'TUSD', 'USDP', 'USD']);
const EUR_PEGGED_ASSETS = new Set(['EUR', 'AEUR', 'EURT']);

const DEFAULT_POPULAR_SYMBOLS = [
  'BTCUSDT',
  'ETHUSDT',
  'BNBUSDT',
  'SOLUSDT',
  'XRPUSDT',
  'ADAUSDT',
  'AVAXUSDT',
  'DOGEUSDT',
  'LINKUSDT',
  'SUIUSDT',
  'DOTUSDT',
  'NEARUSDT',
  'PAXGUSDT',
  'FETUSDT',
  'RENDERUSDT',
  'ARBUSDT',
  'OPUSDT',
];

interface Ticker24hStats {
  symbol: string;
  lastPrice: number;
  priceChangePercent: number;
  highPrice: number;
  lowPrice: number;
}

export interface ExternalStockQuoteMap {
  [ticker: string]: {
    price: number;
    change24hPercent: number;
    currency: string;
    companyName?: string;
    sector?: string;
    industry?: string;
    dividendYieldPercent?: number;
    annualDividendPerShare?: number;
    source?: string;
  };
}

export class BinanceService {
  private serverTimeOffsetMs = 0;
  private lastTimeSyncAt = 0;
  private preferredPrivateHost: string = BINANCE_PRIVATE_ENDPOINTS[0];
  private preferredPublicHost: string = BINANCE_PUBLIC_ENDPOINTS[0];

  // Ultra-low latency cache (5 seconds) so live prices match Binance in real time
  private tickerCache: { data: Map<string, Ticker24hStats>; fetchedAt: number } = {
    data: new Map(),
    fetchedAt: 0,
  };

  private accountOverviewCache: {
    data: BinanceAccountOverview | null;
    fetchedAt: number;
    usdToMad: number;
    initialCapitalMad: number;
  } = {
    data: null,
    fetchedAt: 0,
    usdToMad: 0,
    initialCapitalMad: 0,
  };

  private symbolTradesCache: Map<
    string,
    { trades: BinancePersonalTrade[]; summary: BinanceSymbolTradeSummary; fetchedAt: number }
  > = new Map();

  private historyCache: Map<
    string,
    { data: BinanceTradeHistoryPayload; fetchedAt: number }
  > = new Map();

  private getServerCredentials(): { apiKey: string; privateKeyB64: string } | null {
    const rawApiKey =
      process.env.BINANCE_API_KEY ||
      process.env.BINANCE_KEY ||
      process.env.BINANCE_APIKEY ||
      '';
    const rawPrivateKey =
      process.env.BINANCE_ED25519_PRIVATE_KEY_B64 ||
      process.env.BINANCE_ED25519_PRIVATE_KEY ||
      process.env.BINANCE_PRIVATE_KEY ||
      process.env.BINANCE_ED25519_KEY ||
      '';

    const apiKey = rawApiKey.trim().replace(/^["']|["']$/g, '');
    const privateKeyB64 = rawPrivateKey.trim().replace(/^["']|["']$/g, '');

    if (!apiKey || !privateKeyB64) {
      return null;
    }
    return { apiKey, privateKeyB64 };
  }

  public isConfigured(): boolean {
    return this.getServerCredentials() !== null;
  }

  private decodeEd25519PrivateKey(rawEnvValue: string): crypto.KeyObject {
    let cleaned = rawEnvValue.trim().replace(/^["']|["']$/g, '');

    if (cleaned.includes('%')) {
      try {
        cleaned = decodeURIComponent(cleaned);
      } catch {
        // Continue with original cleaned string
      }
    }

    let pemString = '';

    if (cleaned.includes('-----BEGIN')) {
      pemString = cleaned
        .replace(/\\r\\n/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\n')
        .replace(/-----BEGIN [A-Z0-9 _-]*PRIVATE KEY-----/g, '-----BEGIN PRIVATE KEY-----')
        .replace(/-----END [A-Z0-9 _-]*PRIVATE KEY-----/g, '-----END PRIVATE KEY-----');
    } else {
      const hexCandidate = cleaned.replace(/\s+/g, '');
      if (/^[0-9a-fA-F]{64}$/.test(hexCandidate)) {
        const seedBuf = Buffer.from(hexCandidate, 'hex');
        const pkcs8Der = Buffer.concat([ED25519_PKCS8_PREFIX, seedBuf]);
        pemString = `-----BEGIN PRIVATE KEY-----\n${pkcs8Der.toString('base64')}\n-----END PRIVATE KEY-----`;
      } else if (/^[0-9a-fA-F]{128}$/.test(hexCandidate)) {
        const seedBuf = Buffer.from(hexCandidate.slice(0, 64), 'hex');
        const pkcs8Der = Buffer.concat([ED25519_PKCS8_PREFIX, seedBuf]);
        pemString = `-----BEGIN PRIVATE KEY-----\n${pkcs8Der.toString('base64')}\n-----END PRIVATE KEY-----`;
      } else {
        const normalizedB64 = cleaned.replace(/\s+/g, '');
        let decodedBuf: Buffer;
        try {
          decodedBuf = Buffer.from(normalizedB64, 'base64');
        } catch {
          const err = new Error(
            'Failed to parse BINANCE_ED25519_PRIVATE_KEY_B64: Invalid Base64 or PEM encoding.'
          );
          (err as any).code = 'INVALID_KEY_FORMAT';
          throw err;
        }

        const decodedUtf8 = decodedBuf.toString('utf8').trim();

        if (decodedUtf8.includes('-----BEGIN')) {
          pemString = decodedUtf8
            .replace(/\\r\\n/g, '\n')
            .replace(/\\n/g, '\n')
            .replace(/\\r/g, '\n')
            .replace(/-----BEGIN [A-Z0-9 _-]*PRIVATE KEY-----/g, '-----BEGIN PRIVATE KEY-----')
            .replace(/-----END [A-Z0-9 _-]*PRIVATE KEY-----/g, '-----END PRIVATE KEY-----');
        } else if (decodedBuf.length === 32) {
          const pkcs8Der = Buffer.concat([ED25519_PKCS8_PREFIX, decodedBuf]);
          pemString = `-----BEGIN PRIVATE KEY-----\n${pkcs8Der.toString('base64')}\n-----END PRIVATE KEY-----`;
        } else if (decodedBuf.length === 64) {
          const pkcs8Der = Buffer.concat([ED25519_PKCS8_PREFIX, decodedBuf.slice(0, 32)]);
          pemString = `-----BEGIN PRIVATE KEY-----\n${pkcs8Der.toString('base64')}\n-----END PRIVATE KEY-----`;
        } else if (decodedBuf.length === 48 && decodedBuf.slice(0, 16).equals(ED25519_PKCS8_PREFIX)) {
          pemString = `-----BEGIN PRIVATE KEY-----\n${decodedBuf.toString('base64')}\n-----END PRIVATE KEY-----`;
        } else {
          const b64Lines = normalizedB64.match(/.{1,64}/g)?.join('\n') || normalizedB64;
          pemString = `-----BEGIN PRIVATE KEY-----\n${b64Lines}\n-----END PRIVATE KEY-----`;
        }
      }
    }

    let keyObject: crypto.KeyObject;
    try {
      keyObject = crypto.createPrivateKey({
        key: pemString,
        format: 'pem',
      });
    } catch (e: any) {
      const err = new Error(
        `Invalid Ed25519 private key: Node.js crypto decoder error (${e?.message || 'DECODER unsupported'}). Please verify that BINANCE_ED25519_PRIVATE_KEY_B64 contains a valid Base64-encoded Ed25519 PKCS#8 private key (base64 -w 0 private_key.pem).`
      );
      (err as any).code = 'INVALID_KEY_FORMAT';
      throw err;
    }

    if (keyObject.asymmetricKeyType !== 'ed25519') {
      const err = new Error(
        `Unsupported key algorithm "${keyObject.asymmetricKeyType || 'unknown'}". Binance requires an Ed25519 key pair.`
      );
      (err as any).code = 'UNSUPPORTED_KEY_ALGORITHM';
      throw err;
    }

    return keyObject;
  }

  private signQueryString(queryString: string, privateKey: crypto.KeyObject): string {
    const signatureBuffer = crypto.sign(null, Buffer.from(queryString, 'ascii'), privateKey);
    return signatureBuffer.toString('base64');
  }

  private serializeParams(params: Record<string, string | number | boolean | undefined>): string {
    const parts: string[] = [];
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue;
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
    return parts.join('&');
  }

  private async ensureTimeSynced(force = false): Promise<number> {
    const now = Date.now();
    if (!force && this.lastTimeSyncAt > 0 && now - this.lastTimeSyncAt < 3 * 60 * 1000) {
      return now + this.serverTimeOffsetMs;
    }

    for (const host of BINANCE_PUBLIC_ENDPOINTS) {
      try {
        const before = Date.now();
        const res = await fetch(`${host}/api/v3/time`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(3500),
        });
        if (res.ok) {
          const data = (await res.json()) as { serverTime?: number };
          if (typeof data?.serverTime === 'number') {
            const after = Date.now();
            const rttHalf = Math.round((after - before) / 2);
            this.serverTimeOffsetMs = data.serverTime - (before + rttHalf);
            this.lastTimeSyncAt = after;
            this.preferredPublicHost = host;
            return Date.now() + this.serverTimeOffsetMs;
          }
        }
      } catch {
        // Try next public host
      }
    }

    return Date.now() + this.serverTimeOffsetMs;
  }

  private sanitizeBinanceError(status: number, errorCode?: number, rawMsg?: string): { code: string; message: string } {
    if (errorCode === -2015) {
      return {
        code: 'BINANCE_AUTH_FAILED',
        message:
          'Binance rejected the API key or IP permissions (-2015). On Binance API Management: ensure "Enable Reading" is checked, and select "Unrestricted" IP access (Vercel serverless uses dynamic cloud IPs).',
      };
    }
    if (errorCode === -2014) {
      return {
        code: 'BINANCE_APIKEY_FORMAT_INVALID',
        message:
          'Binance API Key format is invalid (-2014). Check BINANCE_API_KEY for extra spaces, quotes, or incomplete characters.',
      };
    }
    if (errorCode === -1022) {
      return {
        code: 'BINANCE_SIGNATURE_INVALID',
        message:
          'Binance Ed25519 signature verification failed (-1022). The private key in BINANCE_ED25519_PRIVATE_KEY_B64 does not match the public key registered on your Binance API key.',
      };
    }
    if (errorCode === -1021) {
      return {
        code: 'BINANCE_TIMESTAMP_DRIFT',
        message: 'Server timestamp was outside Binance recvWindow (-1021). Clock offset has been resynchronized.',
      };
    }
    if (errorCode === -1121) {
      return {
        code: 'BINANCE_INVALID_SYMBOL',
        message: 'The requested trading pair symbol is not valid on Binance Spot.',
      };
    }
    if (status === 451) {
      return {
        code: 'BINANCE_REGION_RESTRICTED',
        message:
          'Binance returned HTTP 451 from this server IP. Deploying with vercel.json Europe region ("fra1") routes serverless execution through Frankfurt.',
      };
    }
    if (status === 429 || status === 418) {
      return {
        code: 'BINANCE_RATE_LIMIT',
        message: 'Binance API rate limit reached. Please wait a moment before refreshing.',
      };
    }

    const safeText = (rawMsg || 'Binance API request failed')
      .replace(/[A-Za-z0-9+/=]{40,}/g, '[REDACTED]')
      .slice(0, 180);

    return {
      code: errorCode ? `BINANCE_${errorCode}` : `HTTP_${status}`,
      message: safeText,
    };
  }

  private async signedRequest<T>(
    method: 'GET' | 'POST',
    endpoint: AllowedSignedEndpoint,
    params: Record<string, string | number | boolean | undefined> = {},
    isRetryAfterTimeSync = false
  ): Promise<T> {
    if (!ALLOWED_SIGNED_ENDPOINTS.has(endpoint)) {
      throw new Error(`Disallowed Binance endpoint: ${endpoint}. Only read-only endpoints are permitted.`);
    }

    const creds = this.getServerCredentials();
    if (!creds) {
      throw new Error('Binance credentials are not configured on the server.');
    }

    const privateKey = this.decodeEd25519PrivateKey(creds.privateKeyB64);
    const timestamp = await this.ensureTimeSynced(isRetryAfterTimeSync);

    const fullParams: Record<string, string | number | boolean | undefined> = {
      ...params,
      recvWindow: 10000,
      timestamp,
    };

    const queryString = this.serializeParams(fullParams);
    const signatureBase64 = this.signQueryString(queryString, privateKey);
    const signedPayload = `${queryString}&signature=${encodeURIComponent(signatureBase64)}`;

    const candidateHosts = [
      this.preferredPrivateHost,
      ...BINANCE_PRIVATE_ENDPOINTS.filter((h) => h !== this.preferredPrivateHost),
    ];

    let lastError: Error | null = null;

    for (const host of candidateHosts) {
      try {
        const url = method === 'GET' ? `${host}${endpoint}?${signedPayload}` : `${host}${endpoint}`;
        const headers: Record<string, string> = {
          'X-MBX-APIKEY': creds.apiKey,
          Accept: 'application/json',
        };

        let body: string | undefined = undefined;
        if (method === 'POST') {
          headers['Content-Type'] = 'application/x-www-form-urlencoded';
          body = signedPayload;
        }

        let res = await fetch(url, {
          method,
          headers,
          body,
          signal: AbortSignal.timeout(6500),
        });

        if (method === 'POST' && (res.status === 400 || res.status === 404)) {
          const fallbackRes = await fetch(`${host}${endpoint}?${signedPayload}`, {
            method: 'POST',
            headers: {
              'X-MBX-APIKEY': creds.apiKey,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(6500),
          });
          if (fallbackRes.ok) {
            res = fallbackRes;
          }
        }

        if (res.ok) {
          this.preferredPrivateHost = host;
          const text = await res.text();
          if (!text || !text.trim()) return null as T;
          return JSON.parse(text) as T;
        }

        if (res.status === 451 || res.status >= 502) {
          const errBody = await res.json().catch(() => ({}));
          const sanitized = this.sanitizeBinanceError(res.status, errBody?.code, errBody?.msg);
          lastError = new Error(sanitized.message);
          (lastError as any).code = sanitized.code;
          continue;
        }

        const errBody = await res.json().catch(() => ({}));
        if (errBody?.code === -1021 && !isRetryAfterTimeSync) {
          return await this.signedRequest<T>(method, endpoint, params, true);
        }

        const sanitized = this.sanitizeBinanceError(res.status, errBody?.code, errBody?.msg);
        const err = new Error(sanitized.message);
        (err as any).code = sanitized.code;
        (err as any).binanceCode = errBody?.code;
        (err as any).httpStatus = res.status;
        throw err;
      } catch (e: any) {
        if (e?.code && !String(e.code).includes('REGION_RESTRICTED')) {
          throw e;
        }
        lastError = e instanceof Error ? e : new Error(`Failed to reach Binance API (${endpoint})`);
      }
    }

    throw lastError || new Error(`Unable to connect to Binance API (${endpoint})`);
  }

  private async signedGet<T>(
    endpoint: AllowedSignedEndpoint,
    params: Record<string, string | number | boolean | undefined> = {},
    isRetryAfterTimeSync = false
  ): Promise<T> {
    return this.signedRequest<T>('GET', endpoint, params, isRetryAfterTimeSync);
  }

  private async signedPost<T>(
    endpoint: AllowedSignedEndpoint,
    params: Record<string, string | number | boolean | undefined> = {},
    isRetryAfterTimeSync = false
  ): Promise<T> {
    return this.signedRequest<T>('POST', endpoint, params, isRetryAfterTimeSync);
  }

  /**
   * Read-only Binance MARKET_DATA request (X-MBX-APIKEY header only, NO signature).
   * Safely handles empty 200 bodies (e.g. `/sapi/v1/equity/market/quote` when unavailable).
   */
  private async marketDataGet<T>(
    endpoint: AllowedMarketDataEndpoint,
    params: Record<string, string | number | boolean | undefined> = {}
  ): Promise<T | null> {
    if (!ALLOWED_MARKET_DATA_ENDPOINTS.has(endpoint)) {
      throw new Error(`Disallowed Binance market-data endpoint: ${endpoint}`);
    }
    const creds = this.getServerCredentials();
    if (!creds) return null;

    const queryString = this.serializeParams(params);
    const candidateHosts = [
      this.preferredPrivateHost,
      ...BINANCE_PRIVATE_ENDPOINTS.filter((h) => h !== this.preferredPrivateHost),
    ];

    for (const host of candidateHosts) {
      try {
        const url = queryString ? `${host}${endpoint}?${queryString}` : `${host}${endpoint}`;
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            'X-MBX-APIKEY': creds.apiKey,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(4500),
        });
        if (res.ok) {
          const text = await res.text();
          if (!text || !text.trim()) return null;
          return JSON.parse(text) as T;
        }
        if (res.status === 451 || res.status >= 502) continue;
        return null;
      } catch {
        continue;
      }
    }
    return null;
  }

  private classifyFeedError(err: any): { status: 'unavailable' | 'partial' | 'error'; note: string } {
    const code = String(err?.code || '');
    const httpStatus = Number(err?.httpStatus || 0);
    const msg = String(err?.message || '').toLowerCase();
    if (code === 'BINANCE_RATE_LIMIT' || httpStatus === 429 || httpStatus === 418) {
      return { status: 'partial', note: 'Rate-limited by Binance; retry in a moment.' };
    }
    if (
      httpStatus === 404 ||
      httpStatus === 403 ||
      httpStatus === 451 ||
      code === 'BINANCE_REGION_RESTRICTED' ||
      code === 'BINANCE_AUTH_FAILED' ||
      msg.includes('not authorized') ||
      msg.includes('not enabled') ||
      msg.includes('permission') ||
      msg.includes('not found') ||
      msg.includes('invalid api-key') ||
      msg.includes('not supported')
    ) {
      return {
        status: 'unavailable',
        note: 'Not enabled for this API key or unavailable in this account/region.',
      };
    }
    return {
      status: 'error',
      note: 'Temporarily unavailable from Binance.',
    };
  }

  private isTimeWindowError(err: any): boolean {
    const msg = String(err?.message || '').toLowerCase();
    const bCode = Number(err?.binanceCode || 0);
    return (
      bCode === -1127 ||
      msg.includes('more than') ||
      msg.includes('interval') ||
      msg.includes('time range') ||
      msg.includes('exceed') ||
      msg.includes('within')
    );
  }

  private async getEquityQuote(symbol: string): Promise<{
    bidPrice?: number | null;
    askPrice?: number | null;
    midPrice?: number | null;
    price?: number | null;
  } | null> {
    const clean = normalizeStockTicker(symbol).replace(/[^A-Z0-9.-]/g, '');
    if (!clean) return null;
    const raw = await this.marketDataGet<Record<string, unknown>>('/sapi/v1/equity/market/quote', {
      symbol: clean,
    });
    if (!raw || typeof raw !== 'object') return null;
    const bid = Number(raw.bidPrice ?? raw.bid ?? 0);
    const ask = Number(raw.askPrice ?? raw.ask ?? 0);
    const px = Number(raw.price ?? raw.lastPrice ?? 0);
    if (bid <= 0 && ask <= 0 && px <= 0) return null;
    return {
      bidPrice: bid > 0 ? bid : null,
      askPrice: ask > 0 ? ask : null,
      midPrice: bid > 0 && ask > 0 ? (bid + ask) / 2 : px > 0 ? px : null,
      price: px > 0 ? px : null,
    };
  }

  private async getOpenEquityOrders(
    usdToMad: number,
    symbol?: string
  ): Promise<{ data: BinanceEquityOrderRecord[]; feedStatus: BinanceFeedStatus }> {
    try {
      const res = await this.signedGet<any>('/sapi/v1/equity/order/open-orders', {
        symbol: symbol ? normalizeStockTicker(symbol) : undefined,
      });
      const rows = Array.isArray(res) ? res : Array.isArray(res?.rows) ? res.rows : [];
      const parsed = rows
        .map((r: any) => parseEquityOrderRow(r, usdToMad))
        .filter((x: BinanceEquityOrderRecord | null): x is BinanceEquityOrderRecord => x !== null)
        .sort((a: BinanceEquityOrderRecord, b: BinanceEquityOrderRecord) => b.createdTimeMs - a.createdTimeMs);
      return {
        data: parsed,
        feedStatus: { feed: 'equity_open_orders', label: 'Open stock orders', status: 'ok', count: parsed.length },
      };
    } catch (err) {
      const cls = this.classifyFeedError(err);
      return {
        data: [],
        feedStatus: { feed: 'equity_open_orders', label: 'Open stock orders', status: cls.status, note: cls.note },
      };
    }
  }

  private async getUnsettledEquityBalances(
    usdToMad: number
  ): Promise<{ data: BinanceUnsettledBalance[]; feedStatus: BinanceFeedStatus }> {
    try {
      const res = await this.signedGet<any>('/sapi/v1/equity/unsettled-balance');
      const rows = Array.isArray(res) ? res : Array.isArray(res?.rows) ? res.rows : [];
      const fx = usdToMad > 0 ? usdToMad : 9.95;
      const data: BinanceUnsettledBalance[] = [];
      for (const r of rows) {
        if (!r || typeof r !== 'object') continue;
        const asset = String(r.asset ?? 'USDC').trim().toUpperCase();
        const amt = Number(r.unsettledAmount ?? r.amount ?? 0);
        if (!asset || !Number.isFinite(amt) || Math.abs(amt) <= 0.000001) continue;
        const usd = isUsdStablecoin(asset) ? amt : 0;
        data.push({
          asset,
          unsettledAmount: Math.round(amt * 1e6) / 1e6,
          unsettledUsd: Math.round(usd * 100) / 100,
          unsettledMad: Math.round(usd * fx * 100) / 100,
        });
      }
      return {
        data,
        feedStatus: { feed: 'equity_unsettled', label: 'Unsettled stock cash', status: 'ok', count: data.length },
      };
    } catch (err) {
      const cls = this.classifyFeedError(err);
      return {
        data: [],
        feedStatus: { feed: 'equity_unsettled', label: 'Unsettled stock cash', status: cls.status, note: cls.note },
      };
    }
  }

  private async getEquityOrderHistory(
    startMs: number,
    endMs: number,
    usdToMad: number,
    symbol?: string,
    maxChunks = 4
  ): Promise<{ data: BinanceEquityOrderRecord[]; feedStatus: BinanceFeedStatus }> {
    const cleanSym = symbol ? normalizeStockTicker(symbol) : undefined;
    const seen = new Map<string, BinanceEquityOrderRecord>();
    let windowMs = 29 * 24 * 60 * 60 * 1000;
    let partialNote: string | undefined;

    const runPass = async (stepMs: number, chunkLimit: number) => {
      const windows = buildChunkedTimeWindows(startMs, endMs, stepMs, chunkLimit);
      for (const w of windows) {
        for (let page = 1; page <= 3; page++) {
          const res = await this.signedGet<any>('/sapi/v1/equity/order/history', {
            startTime: w.startTime,
            endTime: w.endTime,
            symbol: cleanSym,
            current: page,
            size: 100,
          });
          const rows = Array.isArray(res) ? res : Array.isArray(res?.rows) ? res.rows : [];
          for (const r of rows) {
            const parsed = parseEquityOrderRow(r, usdToMad);
            if (parsed) seen.set(parsed.orderId, parsed);
          }
          if (rows.length < 100) break;
        }
      }
    };

    try {
      await runPass(windowMs, maxChunks);
    } catch (err) {
      if (this.isTimeWindowError(err)) {
        try {
          windowMs = 7 * 24 * 60 * 60 * 1000;
          await runPass(windowMs, Math.min(maxChunks * 2, 6));
          partialNote = 'Binance restricted equity order query range; showing most recent 7-day chunks.';
        } catch (err2) {
          const cls = this.classifyFeedError(err2);
          return {
            data: [],
            feedStatus: { feed: 'equity_orders', label: 'Stock orders', status: cls.status, note: cls.note },
          };
        }
      } else {
        const cls = this.classifyFeedError(err);
        return {
          data: Array.from(seen.values()).sort((a, b) => b.createdTimeMs - a.createdTimeMs),
          feedStatus: {
            feed: 'equity_orders',
            label: 'Stock orders',
            status: seen.size > 0 ? 'partial' : cls.status,
            count: seen.size,
            note: cls.note,
          },
        };
      }
    }

    const data = Array.from(seen.values()).sort((a, b) => b.createdTimeMs - a.createdTimeMs);
    return {
      data,
      feedStatus: {
        feed: 'equity_orders',
        label: 'Stock orders',
        status: partialNote ? 'partial' : 'ok',
        count: data.length,
        note: partialNote,
      },
    };
  }

  private async getEquityTradeHistory(
    startMs: number,
    endMs: number,
    resolveQuoteUsdRate: (q: string) => number,
    symbol?: string,
    maxChunks = 4
  ): Promise<{ data: RawNormalizedFill[]; feedStatus: BinanceFeedStatus }> {
    const cleanSym = symbol ? normalizeStockTicker(symbol) : undefined;
    const collected: RawNormalizedFill[] = [];
    let partialNote: string | undefined;

    const runPass = async (stepMs: number, chunkLimit: number) => {
      const windows = buildChunkedTimeWindows(startMs, endMs, stepMs, chunkLimit);
      for (const w of windows) {
        for (let page = 1; page <= 3; page++) {
          const res = await this.signedGet<any>('/sapi/v1/equity/trade/history', {
            startTime: w.startTime,
            endTime: w.endTime,
            symbol: cleanSym,
            current: page,
            size: 100,
          });
          const rows = Array.isArray(res?.rows) ? res.rows : Array.isArray(res) ? res : [];
          for (const r of rows) {
            const parsed = parseEquityTradeRow(r, resolveQuoteUsdRate);
            if (parsed) collected.push(parsed);
          }
          const total = Number(res?.total || 0);
          if (rows.length < 100 || (total > 0 && page * 100 >= total)) break;
        }
      }
    };

    try {
      await runPass(29 * 24 * 60 * 60 * 1000, maxChunks);
    } catch (err) {
      if (this.isTimeWindowError(err)) {
        try {
          await runPass(7 * 24 * 60 * 60 * 1000, Math.min(maxChunks * 2, 6));
          partialNote = 'Binance restricted stock trade query window; showing most recent 7-day chunks.';
        } catch (err2) {
          const cls = this.classifyFeedError(err2);
          return {
            data: [],
            feedStatus: { feed: 'equity_trades', label: 'Stock executions', status: cls.status, note: cls.note },
          };
        }
      } else {
        const cls = this.classifyFeedError(err);
        const deduped = dedupeNormalizedFills(collected);
        return {
          data: deduped,
          feedStatus: {
            feed: 'equity_trades',
            label: 'Stock executions',
            status: deduped.length > 0 ? 'partial' : cls.status,
            count: deduped.length,
            note: cls.note,
          },
        };
      }
    }

    const deduped = dedupeNormalizedFills(collected);
    return {
      data: deduped,
      feedStatus: {
        feed: 'equity_trades',
        label: 'Stock executions',
        status: partialNote ? 'partial' : 'ok',
        count: deduped.length,
        note: partialNote,
      },
    };
  }

  private async getEquityCorporateActions(
    usdToMad: number,
    resolvePriceUsd: (asset: string) => number,
    maxPages = 5
  ): Promise<{ data: BinanceCorporateActionRecord[]; feedStatus: BinanceFeedStatus }> {
    const seen = new Map<string, BinanceCorporateActionRecord>();
    try {
      let lastTime: number | undefined;
      let lastId: string | undefined;
      for (let page = 0; page < maxPages; page++) {
        const res = await this.signedGet<any>('/sapi/v1/equity/corp-action/history', {
          lastTime,
          lastId,
          size: 100,
        });
        const rows = Array.isArray(res?.rows) ? res.rows : Array.isArray(res) ? res : [];
        if (rows.length === 0) break;
        for (const r of rows) {
          const parsed = parseEquityCorpActionRow(r, usdToMad, resolvePriceUsd);
          if (parsed) seen.set(parsed.id, parsed);
        }
        const nextTime = res?.nextTime !== undefined ? Number(res.nextTime) : undefined;
        const nextId = res?.nextId !== undefined ? String(res.nextId) : undefined;
        if (!nextTime || !nextId || (nextTime === lastTime && nextId === lastId)) break;
        lastTime = nextTime;
        lastId = nextId;
      }
      const data = Array.from(seen.values()).sort((a, b) => b.timestamp - a.timestamp);
      return {
        data,
        feedStatus: {
          feed: 'equity_corp_actions',
          label: 'Dividends & splits',
          status: 'ok',
          count: data.length,
        },
      };
    } catch (err) {
      const cls = this.classifyFeedError(err);
      const data = Array.from(seen.values()).sort((a, b) => b.timestamp - a.timestamp);
      return {
        data,
        feedStatus: {
          feed: 'equity_corp_actions',
          label: 'Dividends & splits',
          status: data.length > 0 ? 'partial' : cls.status,
          count: data.length,
          note: cls.note,
        },
      };
    }
  }

  private async getConvertTradeFlow(
    startMs: number,
    endMs: number,
    resolvePriceUsd: (asset: string) => number,
    eurToUsd: number,
    maxChunks = 3
  ): Promise<{
    data: RawNormalizedFill[];
    stablecoinConversions: BinanceStableConversionRecord[];
    feedStatus: BinanceFeedStatus;
  }> {
    const windows = buildChunkedTimeWindows(startMs, endMs, 29 * 24 * 60 * 60 * 1000, maxChunks);
    const collected: RawNormalizedFill[] = [];
    const stableMap = new Map<string, BinanceStableConversionRecord>();
    let hadError = false;
    let firstErr: any = null;

    for (const w of windows) {
      try {
        const res = await this.signedGet<any>('/sapi/v1/convert/tradeFlow', {
          startTime: w.startTime,
          endTime: w.endTime,
          limit: 100,
        });
        const list = Array.isArray(res?.list) ? res.list : [];
        for (const c of list) {
          const parsed = parseConvertTradeRow(c, resolvePriceUsd, eurToUsd);
          if (parsed) collected.push(parsed);
          const stableConv = parseStablecoinConvertRow(c, eurToUsd);
          if (stableConv && !stableMap.has(stableConv.orderId)) {
            stableMap.set(stableConv.orderId, stableConv);
          }
        }
      } catch (err) {
        hadError = true;
        if (!firstErr) firstErr = err;
        break;
      }
    }

    const deduped = dedupeNormalizedFills(collected);
    const stablecoinConversions = Array.from(stableMap.values()).sort(
      (a, b) => b.createTime - a.createTime
    );
    if (hadError && deduped.length === 0 && stablecoinConversions.length === 0) {
      const cls = this.classifyFeedError(firstErr);
      return {
        data: [],
        stablecoinConversions: [],
        feedStatus: { feed: 'convert', label: 'Convert history', status: cls.status, note: cls.note },
      };
    }
    return {
      data: deduped,
      stablecoinConversions,
      feedStatus: {
        feed: 'convert',
        label: 'Convert history',
        status: hadError ? 'partial' : 'ok',
        count: deduped.length,
        note: hadError ? 'Partial Convert history fetched.' : undefined,
      },
    };
  }

  /**
   * Read-only Binance C2C/P2P completed order history (BUY & SELL) across 29-day chunks (max ~6 months).
   */
  private async getP2pOrderHistory(
    startMs: number,
    endMs: number,
    maxChunks = 6
  ): Promise<{ data: BinanceP2pOrderRecord[]; feedStatus: BinanceFeedStatus }> {
    // Binance C2C API restricts queries to the past 6 months (~180 days) and 30-day windows
    const sixMonthsAgo = endMs - 179 * 24 * 60 * 60 * 1000;
    const clampedStart = Math.max(startMs, sixMonthsAgo);
    const windows = buildChunkedTimeWindows(clampedStart, endMs, 29 * 24 * 60 * 60 * 1000, maxChunks);
    const byOrderNum = new Map<string, BinanceP2pOrderRecord>();
    let hadError = false;
    let firstErr: any = null;
    let abortedUnauthorized = false;

    for (const tradeType of ['BUY', 'SELL'] as const) {
      if (abortedUnauthorized) break;
      for (const w of windows) {
        let windowFailed = false;
        for (let page = 1; page <= 3; page += 1) {
          try {
            const res = await this.signedGet<any>('/sapi/v1/c2c/orderMatch/listUserOrderHistory', {
              tradeType,
              startTimestamp: w.startTime,
              endTimestamp: w.endTime,
              page,
              rows: 100,
            });
            const rows = extractBinanceC2cRows(res);
            for (const rawRow of rows) {
              const parsed = parseBinanceC2cOrderRow(rawRow);
              if (parsed && !byOrderNum.has(parsed.orderNumber)) {
                byOrderNum.set(parsed.orderNumber, parsed);
              }
            }
            if (rows.length < 100) break;
          } catch (err: any) {
            hadError = true;
            windowFailed = true;
            if (!firstErr) firstErr = err;
            const cls = this.classifyFeedError(err);
            if (cls.status === 'unavailable' && byOrderNum.size === 0) {
              abortedUnauthorized = true;
            }
            break;
          }
        }
        if (windowFailed) break;
      }
    }

    const data = Array.from(byOrderNum.values()).sort((a, b) => b.createTime - a.createTime);
    if (hadError && data.length === 0) {
      const cls = this.classifyFeedError(firstErr);
      return {
        data: [],
        feedStatus: {
          feed: 'p2p_orders',
          label: 'P2P order history',
          status: cls.status,
          note: cls.note,
        },
      };
    }
    return {
      data,
      feedStatus: {
        feed: 'p2p_orders',
        label: 'P2P order history',
        status: hadError ? 'partial' : 'ok',
        count: data.length,
        note: hadError ? 'Partial P2P history fetched.' : undefined,
      },
    };
  }

  private parseSpotRawTradeToFill(
    t: any,
    symbol: string,
    tickers: Map<string, Ticker24hStats>,
    rates: { USD_TO_MAD: number; EUR_TO_MAD: number; USD_TO_EUR: number },
    externalStockQuotes?: ExternalStockQuoteMap
  ): RawNormalizedFill | null {
    const { baseAsset, quoteAsset } = this.splitSymbol(symbol);
    const qty = parseFloat(t?.qty) || 0;
    const price = parseFloat(t?.price) || 0;
    const quoteQty = parseFloat(t?.quoteQty) || price * qty;
    const timeMs = Number(t?.time) || 0;
    if (qty <= 0 || timeMs <= 0) return null;

    const quoteVal = this.resolveAssetValuation(quoteAsset, tickers, rates, externalStockQuotes);
    const quoteToUsd = quoteVal.priceUsd > 0 ? quoteVal.priceUsd : isUsdStablecoin(quoteAsset) ? 1 : 0;
    const quoteQtyUsd = quoteQty * quoteToUsd;

    const commission = Math.max(0, parseFloat(t?.commission) || 0);
    const commissionAsset = String(t?.commissionAsset || quoteAsset).toUpperCase();
    const commVal = this.resolveAssetValuation(commissionAsset, tickers, rates, externalStockQuotes);
    const commissionUsd = commission * (commVal.priceUsd || 0);

    const norm = normalizeBinanceAssetSymbol(baseAsset);
    const idStr = String(t?.id ?? `${symbol}_${timeMs}_${qty}`);
    const orderIdStr = String(t?.orderId ?? idStr);

    return {
      externalId: `${symbol}:${idStr}`,
      id: Number(t?.id) || timeMs,
      orderId: Number(t?.orderId) || timeMs,
      orderIdStr,
      symbol,
      rawSymbol: baseAsset,
      baseAsset: norm.normalizedTicker || baseAsset,
      quoteAsset,
      side: Boolean(t?.isBuyer) ? 'BUY' : 'SELL',
      price,
      qty,
      quoteQty,
      quoteQtyUsd,
      commission,
      commissionAsset,
      commissionUsd,
      feeSource: 'exact',
      time: timeMs,
      isMaker: Boolean(t?.isMaker),
      tradeSource: 'SPOT',
    };
  }

  private async fetchSpotTradesForPairs(
    pairs: string[],
    tickers: Map<string, Ticker24hStats>,
    rates: { USD_TO_MAD: number; EUR_TO_MAD: number; USD_TO_EUR: number },
    options?: {
      limit?: number;
      startTime?: number;
      endTime?: number;
      fromId?: number;
      externalStockQuotes?: ExternalStockQuoteMap;
    }
  ): Promise<{ fills: RawNormalizedFill[]; ok: boolean }> {
    const limit = Math.min(500, Math.max(1, Math.floor(Number(options?.limit) || 100)));
    const fills: RawNormalizedFill[] = [];
    let anyOk = false;

    // Binance `/api/v3/myTrades` rejects requests where both startTime and endTime exceed 24 hours apart
    const hasStart = typeof options?.startTime === 'number' && Number.isFinite(options.startTime) && options.startTime > 0;
    const hasEnd = typeof options?.endTime === 'number' && Number.isFinite(options.endTime) && options.endTime > 0;
    const windowTooWide = hasStart && hasEnd && (options!.endTime! - options!.startTime!) > 24 * 60 * 60 * 1000 - 1000;

    for (const pair of pairs) {
      const queryParams: Record<string, string | number | boolean | undefined> = {
        symbol: pair,
        limit,
      };
      if (!windowTooWide) {
        if (hasStart) queryParams.startTime = Math.floor(options!.startTime!);
        if (hasEnd) queryParams.endTime = Math.floor(options!.endTime!);
      }
      if (typeof options?.fromId === 'number' && Number.isFinite(options.fromId) && options.fromId >= 0) {
        queryParams.fromId = Math.floor(options.fromId);
      }

      try {
        const raw = await this.signedGet<any[]>('/api/v3/myTrades', queryParams);
        anyOk = true;
        if (Array.isArray(raw)) {
          for (const t of raw) {
            const fill = this.parseSpotRawTradeToFill(t, pair, tickers, rates, options?.externalStockQuotes);
            if (!fill) continue;
            if (hasStart && fill.time < options!.startTime!) continue;
            if (hasEnd && fill.time > options!.endTime!) continue;
            fills.push(fill);
          }
        }
      } catch {
        // Ignore invalid pair (e.g. EQ_AAPLUSDT) and continue probing other quote pairs
      }
    }

    return { fills, ok: anyOk };
  }

  /**
   * Fetch 24hr public ticker statistics from Binance with a 5-second cache (or forceRefresh bypass).
   */
  public async fetchPublicTickers(forceRefresh = false): Promise<Map<string, Ticker24hStats>> {
    const now = Date.now();
    if (!forceRefresh && this.tickerCache.data.size > 0 && now - this.tickerCache.fetchedAt < 5 * 1000) {
      return this.tickerCache.data;
    }

    const candidateHosts = [
      this.preferredPublicHost,
      ...BINANCE_PUBLIC_ENDPOINTS.filter((h) => h !== this.preferredPublicHost),
    ];

    for (const host of candidateHosts) {
      try {
        const res = await fetch(`${host}/api/v3/ticker/24hr`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(5500),
        });

        if (res.ok) {
          const rows = (await res.json()) as any[];
          if (Array.isArray(rows)) {
            const map = new Map<string, Ticker24hStats>();
            for (const r of rows) {
              if (!r?.symbol) continue;
              const lastPrice = parseFloat(r.lastPrice) || 0;
              if (lastPrice <= 0) continue;
              map.set(String(r.symbol).toUpperCase(), {
                symbol: String(r.symbol).toUpperCase(),
                lastPrice,
                priceChangePercent: parseFloat(r.priceChangePercent) || 0,
                highPrice: parseFloat(r.highPrice) || lastPrice,
                lowPrice: parseFloat(r.lowPrice) || lastPrice,
              });
            }
            this.tickerCache = { data: map, fetchedAt: now };
            this.preferredPublicHost = host;
            return map;
          }
        }
      } catch {
        // Try next public host
      }
    }

    return this.tickerCache.data;
  }

  /**
   * Resolve an asset's USD price, 24h change, and primary trading symbol from Binance tickers + live stock quotes.
   */
  public resolveAssetValuation(
    asset: string,
    tickers: Map<string, Ticker24hStats>,
    rates: { USD_TO_MAD: number; EUR_TO_MAD: number; USD_TO_EUR: number },
    externalStockQuotes?: ExternalStockQuoteMap
  ): {
    priceUsd: number;
    priceMad: number;
    change24hPercent: number;
    high24hUsd: number;
    low24hUsd: number;
    defaultSymbol: string | null;
    isStablecoinOrFiat: boolean;
  } {
    const clean = asset.trim().toUpperCase().replace(/^LD/, '');

    if (USD_PEGGED_STABLECOINS.has(clean)) {
      // Check if USDC/FDUSD/DAI has a slight live market premium/discount vs USDT
      const usdtPair = tickers.get(`${clean}USDT`);
      const priceUsd =
        clean === 'USDT' || clean === 'USD'
          ? 1
          : usdtPair && usdtPair.lastPrice > 0.95 && usdtPair.lastPrice < 1.05
          ? usdtPair.lastPrice
          : 1;
      return {
        priceUsd,
        priceMad: priceUsd * rates.USD_TO_MAD,
        change24hPercent: 0,
        high24hUsd: priceUsd,
        low24hUsd: priceUsd,
        defaultSymbol: clean === 'USDT' ? null : `${clean}USDT`,
        isStablecoinOrFiat: true,
      };
    }

    if (EUR_PEGGED_ASSETS.has(clean)) {
      const eurUsdTicker = tickers.get('EURUSDT') || tickers.get('EURUSDC');
      const priceUsd = eurUsdTicker?.lastPrice || (rates.USD_TO_EUR > 0 ? 1 / rates.USD_TO_EUR : 1.08);
      return {
        priceUsd,
        priceMad: rates.EUR_TO_MAD,
        change24hPercent: eurUsdTicker?.priceChangePercent || 0,
        high24hUsd: eurUsdTicker?.highPrice || priceUsd,
        low24hUsd: eurUsdTicker?.lowPrice || priceUsd,
        defaultSymbol: 'EURUSDT',
        isStablecoinOrFiat: true,
      };
    }

    // For EQ_* / EQ* prefixed equities, check external stock quotes before Spot tickers to avoid symbol collisions
    const normSym = normalizeBinanceAssetSymbol(asset);
    const normalizedStockSym = normSym.normalizedTicker || normalizeStockTicker(clean);
    const stockQuote = externalStockQuotes?.[clean] || externalStockQuotes?.[normalizedStockSym];
    if (normSym.isEquityPrefixed && stockQuote && stockQuote.price > 0) {
      const priceUsd =
        stockQuote.currency === 'MAD'
          ? stockQuote.price / rates.USD_TO_MAD
          : stockQuote.currency === 'EUR'
          ? stockQuote.price * (rates.EUR_TO_MAD / rates.USD_TO_MAD)
          : stockQuote.price;
      return {
        priceUsd,
        priceMad: priceUsd * rates.USD_TO_MAD,
        change24hPercent: stockQuote.change24hPercent || 0,
        high24hUsd: priceUsd,
        low24hUsd: priceUsd,
        defaultSymbol: `${normalizedStockSym}/USDC`,
        isStablecoinOrFiat: false,
      };
    }

    // Direct USDT / USDC / FDUSD / BUSD / EUR pairs on Binance Spot
    const directPairs = [`${clean}USDT`, `${clean}USDC`, `${clean}FDUSD`, `${clean}BUSD`];
    for (const pair of directPairs) {
      const t = tickers.get(pair);
      if (t && t.lastPrice > 0) {
        return {
          priceUsd: t.lastPrice,
          priceMad: t.lastPrice * rates.USD_TO_MAD,
          change24hPercent: t.priceChangePercent,
          high24hUsd: t.highPrice,
          low24hUsd: t.lowPrice,
          defaultSymbol: pair,
          isStablecoinOrFiat: false,
        };
      }
    }

    // Cross-rate via BTC, BNB, or ETH
    const btcUsdt = tickers.get('BTCUSDT')?.lastPrice || 0;
    const tBtc = tickers.get(`${clean}BTC`);
    if (tBtc && tBtc.lastPrice > 0 && btcUsdt > 0) {
      const priceUsd = tBtc.lastPrice * btcUsdt;
      return {
        priceUsd,
        priceMad: priceUsd * rates.USD_TO_MAD,
        change24hPercent: tBtc.priceChangePercent,
        high24hUsd: tBtc.highPrice * btcUsdt,
        low24hUsd: tBtc.lowPrice * btcUsdt,
        defaultSymbol: `${clean}BTC`,
        isStablecoinOrFiat: false,
      };
    }

    const bnbUsdt = tickers.get('BNBUSDT')?.lastPrice || 0;
    const tBnb = tickers.get(`${clean}BNB`);
    if (tBnb && tBnb.lastPrice > 0 && bnbUsdt > 0) {
      const priceUsd = tBnb.lastPrice * bnbUsdt;
      return {
        priceUsd,
        priceMad: priceUsd * rates.USD_TO_MAD,
        change24hPercent: tBnb.priceChangePercent,
        high24hUsd: tBnb.highPrice * bnbUsdt,
        low24hUsd: tBnb.lowPrice * bnbUsdt,
        defaultSymbol: `${clean}BNB`,
        isStablecoinOrFiat: false,
      };
    }

    // Check external live stock quotes (e.g. for Tokenized Stocks in Funding/Spot like TSLA, NVDA, AAPL, MSFT, CAT, JPM)
    if (stockQuote && stockQuote.price > 0) {
      const priceUsd =
        stockQuote.currency === 'MAD'
          ? stockQuote.price / rates.USD_TO_MAD
          : stockQuote.currency === 'EUR'
          ? stockQuote.price * (rates.EUR_TO_MAD / rates.USD_TO_MAD)
          : stockQuote.price;
      return {
        priceUsd,
        priceMad: priceUsd * rates.USD_TO_MAD,
        change24hPercent: stockQuote.change24hPercent || 0,
        high24hUsd: priceUsd,
        low24hUsd: priceUsd,
        defaultSymbol: `${normalizedStockSym}/USDC`,
        isStablecoinOrFiat: false,
      };
    }

    return {
      priceUsd: 0,
      priceMad: 0,
      change24hPercent: 0,
      high24hUsd: 0,
      low24hUsd: 0,
      defaultSymbol: null,
      isStablecoinOrFiat: false,
    };
  }

  public validateSymbol(symbolInput: unknown): string {
    const cleaned = String(symbolInput || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!cleaned || cleaned.length > 24) {
      throw new Error('Please enter a valid asset ticker or trading pair (e.g., BTCUSDT, SOLUSDT, TSLA, NVDA, SPY).');
    }
    const quoteCandidates = ['USDT', 'FDUSD', 'USDC', 'BUSD', 'EUR', 'BTC', 'ETH', 'BNB', 'TRY', 'MAD'];
    for (const q of quoteCandidates) {
      if (cleaned.endsWith(q) && cleaned.length > q.length) {
        return cleaned;
      }
    }
    if (cleaned.endsWith('USD') && !cleaned.endsWith('FDUSD') && !cleaned.endsWith('BUSD') && cleaned.length > 3) {
      return `${cleaned.slice(0, -3)}USDT`;
    }
    if (cleaned === 'USDT') {
      return 'USDCUSDT';
    }
    return `${cleaned}USDT`;
  }

  public splitSymbol(symbol: string): { baseAsset: string; quoteAsset: string } {
    const quoteCandidates = ['USDT', 'FDUSD', 'USDC', 'BUSD', 'EUR', 'BTC', 'ETH', 'BNB', 'TRY', 'MAD', 'USD'];
    for (const q of quoteCandidates) {
      if (symbol.endsWith(q) && symbol.length > q.length) {
        return {
          baseAsset: symbol.slice(0, symbol.length - q.length),
          quoteAsset: q,
        };
      }
    }
    return {
      baseAsset: symbol,
      quoteAsset: 'USDT',
    };
  }

  /**
   * Fetch personal Spot & cached Equity/Convert trade history for a specific symbol.
   * Strictly gated on `allowServerCredentials`. Never fabricates synthetic trades or dividends.
   */
  public async getPersonalTradesForSymbol(
    symbolInput: string,
    rates: { USD_TO_MAD: number; EUR_TO_MAD: number; USD_TO_EUR: number },
    options?: {
      limit?: number;
      startTime?: number;
      endTime?: number;
      fromId?: number;
      forceRefresh?: boolean;
      externalStockQuotes?: ExternalStockQuoteMap;
      allowServerCredentials?: boolean;
    }
  ): Promise<{ trades: BinancePersonalTrade[]; summary: BinanceSymbolTradeSummary }> {
    const symbol = this.validateSymbol(symbolInput);
    const limit = Math.min(500, Math.max(1, Math.floor(Number(options?.limit) || 100)));
    const cacheKey = `${symbol}:${limit}:${options?.startTime || ''}:${options?.endTime || ''}:${options?.fromId || ''}`;
    const now = Date.now();
    const allow = Boolean(options?.allowServerCredentials) && this.isConfigured();

    if (allow && !options?.forceRefresh) {
      const cached = this.symbolTradesCache.get(cacheKey);
      if (cached && now - cached.fetchedAt < 15 * 1000) {
        return { trades: cached.trades, summary: cached.summary };
      }
    }

    const { baseAsset, quoteAsset } = this.splitSymbol(symbol);
    const normBase = normalizeBinanceAssetSymbol(baseAsset);
    const normalizedBase = normBase.normalizedTicker || baseAsset;
    const tickers = await this.fetchPublicTickers(options?.forceRefresh);
    const baseValuation = this.resolveAssetValuation(baseAsset, tickers, rates, options?.externalStockQuotes);
    const currentMarketPriceUsd = baseValuation.priceUsd > 0 ? baseValuation.priceUsd : 0;

    const assetMeta = ASSET_METADATA[baseAsset] || ASSET_METADATA[normalizedBase];
    const stockQuote =
      options?.externalStockQuotes?.[baseAsset] || options?.externalStockQuotes?.[normalizedBase];
    const dividendYieldPercent =
      stockQuote?.dividendYieldPercent ?? assetMeta?.dividendYieldPercent ?? 0;
    const isStock = classifyAssetClass({ ticker: baseAsset }) === 'STOCK' || normBase.isEquityPrefixed;

    if (!allow) {
      const empty = computeSymbolTradeAccounting([], currentMarketPriceUsd, rates.USD_TO_MAD, {
        symbol,
        baseAsset: normalizedBase,
        quoteAsset,
        estimatedExitFeeRate: isStock ? 0 : DEFAULT_TAKER_FEE_RATE,
        dividendYieldPercent,
        nowMs: now,
      });
      return { trades: empty.trades, summary: empty.summary };
    }

    // Probe requested pair plus USDC / FDUSD if base was stable-quoted
    const candidatePairs = new Set<string>([symbol]);
    if (isUsdStablecoin(quoteAsset)) {
      candidatePairs.add(`${baseAsset}USDT`);
      candidatePairs.add(`${baseAsset}USDC`);
      candidatePairs.add(`${baseAsset}FDUSD`);
    }

    const { fills: spotFills } = await this.fetchSpotTradesForPairs(
      Array.from(candidatePairs).filter((p) => p === symbol || tickers.has(p)),
      tickers,
      rates,
      {
        limit,
        startTime: options?.startTime,
        endTime: options?.endTime,
        fromId: options?.fromId,
        externalStockQuotes: options?.externalStockQuotes,
      }
    );

    const allFills: RawNormalizedFill[] = [...spotFills];

    // Also include matching cached real equity/convert trades strictly when allowServerCredentials is true
    if (this.accountOverviewCache.data) {
      const cachedTrades = (this.accountOverviewCache.data.recentTrades || []).filter((t) => {
        if (t.tradeSource === 'BENCHMARK') return false;
        const tBase = normalizeBinanceAssetSymbol(t.rawSymbol || t.baseAsset).normalizedTicker;
        return tBase === normalizedBase || t.symbol.toUpperCase() === symbol;
      });
      for (const ct of cachedTrades) {
        if (options?.startTime && ct.time < options.startTime) continue;
        if (options?.endTime && ct.time > options.endTime) continue;
        allFills.push({
          externalId: ct.externalId || `${ct.symbol}:${ct.id}`,
          id: ct.id,
          orderId: ct.orderId,
          orderIdStr: ct.orderIdStr || String(ct.orderId),
          symbol: ct.symbol,
          rawSymbol: ct.rawSymbol,
          baseAsset: normalizedBase,
          quoteAsset: ct.quoteAsset,
          side: ct.side,
          orderType: ct.orderType,
          session: ct.session,
          price: ct.price,
          qty: ct.qty,
          quoteQty: ct.quoteQty,
          quoteQtyUsd: ct.quoteQtyUsd,
          commission: ct.commission,
          commissionAsset: ct.commissionAsset,
          commissionUsd: ct.commissionUsd,
          feeSource: ct.feeSource || (ct.commissionUsd > 0 ? 'exact' : 'unknown'),
          time: ct.time,
          isMaker: ct.isMaker,
          tradeSource: ct.tradeSource || 'SPOT',
        });
      }
    }

    const deduped = dedupeNormalizedFills(allFills);
    const accounting = computeSymbolTradeAccounting(deduped, currentMarketPriceUsd, rates.USD_TO_MAD, {
      symbol,
      baseAsset: normalizedBase,
      quoteAsset,
      estimatedExitFeeRate: isStock ? 0 : DEFAULT_TAKER_FEE_RATE,
      dividendYieldPercent,
      nowMs: now,
    });

    const result = {
      trades: accounting.trades.slice(0, limit),
      summary: accounting.summary,
    };

    this.symbolTradesCache.set(cacheKey, {
      ...result,
      fetchedAt: now,
    });

    return result;
  }

  /**
   * Fetch complete read-only Binance account overview across Spot, Funding, Simple Earn, and Unified Wallet Balance,
   * enrich with live 24hr market valuation + external Stock Quotes, and compute deep trade & capital P&L forensics.
   */
  public async getAccountOverview(
    rates: { USD_TO_MAD: number; EUR_TO_MAD: number; USD_TO_EUR: number },
    options?: {
      forceRefresh?: boolean;
      linkedWallet?: { id: string; name: string; balanceMad: number } | null;
      externalStockQuotes?: ExternalStockQuoteMap;
      initialCapitalMad?: number;
      allowServerCredentials?: boolean;
      fastMode?: boolean;
    }
  ): Promise<BinanceAccountOverview> {
    const configured = Boolean(options?.allowServerCredentials) && this.isConfigured();
    const linkedWalletId = options?.linkedWallet?.id || null;
    const linkedWalletName = options?.linkedWallet?.name || null;
    const linkedWalletBalanceMad = Math.round((options?.linkedWallet?.balanceMad || 0) * 100) / 100;

    if (!configured) {
      return {
        isConfigured: false,
        connected: false,
        statusMessage: options?.allowServerCredentials
          ? 'Server-side Binance credentials (BINANCE_API_KEY and BINANCE_ED25519_PRIVATE_KEY_B64) are not set in the environment.'
          : 'Binance integration is isolated per account and is not connected for this user.',
        errorCode: 'CREDENTIALS_MISSING',
        accountType: 'SPOT',
        permissions: {
          canRead: false,
          canTrade: false,
          canWithdraw: false,
          canDeposit: false,
          isReadOnlySafe: true,
        },
        lastSyncedAt: null,
        syncLatencyMs: 0,
        totalSpotValueUsd: 0,
        totalSpotValueMad: 0,
        totalFundingValueUsd: 0,
        totalFundingValueMad: 0,
        totalEarnValueUsd: 0,
        totalEarnValueMad: 0,
        totalOtherWalletsUsd: 0,
        totalOtherWalletsMad: 0,
        officialWalletBalanceUsd: 0,
        officialWalletBalanceMad: 0,
        totalCombinedValueUsd: 0,
        totalCombinedValueMad: 0,
        stockEquityUsd: 0,
        stockEquityMad: 0,
        cryptoEquityUsd: 0,
        cryptoEquityMad: 0,
        stablecoinReserveUsd: 0,
        stablecoinReserveMad: 0,
        lockedValueUsd: 0,
        lockedValueMad: 0,
        change24hUsd: 0,
        change24hMad: 0,
        change24hPercent: 0,
        totalTrackedCostBasisMad: 0,
        totalTrackedUnrealizedPnlMad: 0,
        totalTrackedUnrealizedPnlPercent: 0,
        totalRealizedPnlMad: 0,
        totalFeesPaidMad: 0,
        totalFeesPaidUsd: 0,
        totalEstimatedExitFeesMad: 0,
        totalEstimatedExitFeesUsd: 0,
        balances: [],
        fundingBalances: [],
        walletBreakdown: [],
        assetDividends: [],
        recentTrades: [],
        symbolSummaries: [],
        availableSymbols: DEFAULT_POPULAR_SYMBOLS,
        linkedWalletId,
        linkedWalletName,
        linkedWalletBalanceMad,
        walletSyncDiscrepancyMad: 0,
      };
    }

    const now = Date.now();
    const cacheAgeMs = now - this.accountOverviewCache.fetchedAt;
    const requestedInitialCap = options?.initialCapitalMad ?? 0;
    const fxMatches =
      this.accountOverviewCache.usdToMad > 0 &&
      Math.abs(this.accountOverviewCache.usdToMad - rates.USD_TO_MAD) / this.accountOverviewCache.usdToMad < 0.001;
    const capMatches = Math.abs(this.accountOverviewCache.initialCapitalMad - requestedInitialCap) < 1;

    // 30-second fresh cache TTL; in fastMode serve any cached snapshot immediately (stale-while-revalidate)
    if (
      !options?.forceRefresh &&
      this.accountOverviewCache.data &&
      fxMatches &&
      capMatches &&
      (cacheAgeMs < 30 * 1000 || options?.fastMode)
    ) {
      if (options?.fastMode && cacheAgeMs >= 30 * 1000) {
        void this.getAccountOverview(rates, { ...options, fastMode: false }).catch(() => {});
      }
      const cached = this.accountOverviewCache.data;
      return {
        ...cached,
        linkedWalletId,
        linkedWalletName,
        linkedWalletBalanceMad,
        walletSyncDiscrepancyMad:
          Math.round((cached.totalCombinedValueMad - linkedWalletBalanceMad) * 100) / 100,
      };
    }

    // In fastMode on a cold cache, kick off background sync and return honest syncing state (connected: false)
    if (options?.fastMode && !this.accountOverviewCache.data) {
      void this.getAccountOverview(rates, { ...options, fastMode: false }).catch(() => {});
      return {
        isConfigured: true,
        connected: false,
        isSyncing: true,
        statusMessage: 'Synchronizing live Binance Spot, Funding, Earn & Stocks balances…',
        accountType: 'SPOT',
        permissions: {
          canRead: true,
          canTrade: false,
          canWithdraw: false,
          canDeposit: false,
          isReadOnlySafe: true,
        },
        lastSyncedAt: null,
        syncLatencyMs: 0,
        totalSpotValueUsd: 0,
        totalSpotValueMad: 0,
        totalFundingValueUsd: 0,
        totalFundingValueMad: 0,
        totalEarnValueUsd: 0,
        totalEarnValueMad: 0,
        totalOtherWalletsUsd: 0,
        totalOtherWalletsMad: 0,
        officialWalletBalanceUsd: 0,
        officialWalletBalanceMad: 0,
        totalCombinedValueUsd: 0,
        totalCombinedValueMad: 0,
        stockEquityUsd: 0,
        stockEquityMad: 0,
        cryptoEquityUsd: 0,
        cryptoEquityMad: 0,
        stablecoinReserveUsd: 0,
        stablecoinReserveMad: 0,
        lockedValueUsd: 0,
        lockedValueMad: 0,
        change24hUsd: 0,
        change24hMad: 0,
        change24hPercent: 0,
        totalTrackedCostBasisMad: 0,
        totalTrackedUnrealizedPnlMad: 0,
        totalTrackedUnrealizedPnlPercent: 0,
        totalRealizedPnlMad: 0,
        totalFeesPaidMad: 0,
        totalFeesPaidUsd: 0,
        totalEstimatedFeesUsd: 0,
        totalEstimatedExitFeesMad: 0,
        totalEstimatedExitFeesUsd: 0,
        balances: [],
        fundingBalances: [],
        walletBreakdown: [],
        unitemizedBalances: [],
        unsettledBalances: [],
        openEquityOrders: [],
        equityOrders: [],
        corporateActions: [],
        feedStatuses: [],
        assetDividends: [],
        recentTrades: [],
        symbolSummaries: [],
        availableSymbols: DEFAULT_POPULAR_SYMBOLS,
        linkedWalletId,
        linkedWalletName,
        linkedWalletBalanceMad,
        walletSyncDiscrepancyMad: 0,
      };
    }

    try {
      const syncStartMs = Date.now();
      const feedStatuses: BinanceFeedStatus[] = [];
      const eurToUsd = rates.USD_TO_EUR > 0 ? 1 / rates.USD_TO_EUR : rates.EUR_TO_MAD / (rates.USD_TO_MAD || 9.95);

      let walletBalanceRequestedQuote: 'USDT' | 'BTC' = 'USDT';

      const [
        accountData,
        fundingRes,
        userAssetRes,
        walletBalanceRes,
        earnFlexibleRes,
        earnLockedRes,
        dividendRes,
        apiRestrictionsData,
        tickers,
      ] = await Promise.all([
        this.signedGet<any>('/api/v3/account', { omitZeroBalances: true }),
        this.signedPost<any[]>('/sapi/v1/asset/get-funding-asset', { needBtcValuation: 'true' })
          .then((data) => ({ data: Array.isArray(data) ? data : [], err: null }))
          .catch((err) => ({ data: [] as any[], err })),
        this.signedPost<any[]>('/sapi/v3/asset/getUserAsset', { needBtcValuation: 'true' })
          .then((data) => ({ data: Array.isArray(data) ? data : [], err: null }))
          .catch((err) => ({ data: [] as any[], err })),
        this.signedGet<any[]>('/sapi/v1/asset/wallet/balance', { quoteAsset: 'USDT' })
          .then((data) => ({ data: Array.isArray(data) ? data : [], err: null }))
          .catch(async () => {
            walletBalanceRequestedQuote = 'BTC';
            return this.signedGet<any[]>('/sapi/v1/asset/wallet/balance')
              .then((data) => ({ data: Array.isArray(data) ? data : [], err: null }))
              .catch((err) => ({ data: [] as any[], err }));
          }),
        this.signedGet<any>('/sapi/v1/simple-earn/flexible/position', { size: 100 })
          .then((data) => ({ data, err: null }))
          .catch((err) => ({ data: null, err })),
        this.signedGet<any>('/sapi/v1/simple-earn/locked/position', { size: 100 })
          .then((data) => ({ data, err: null }))
          .catch((err) => ({ data: null, err })),
        this.signedGet<any>('/sapi/v1/asset/assetDividend', { limit: 100 })
          .then((data) => ({ data, err: null }))
          .catch((err) => ({ data: null, err })),
        this.signedGet<any>('/sapi/v1/account/apiRestrictions').catch(() => null),
        this.fetchPublicTickers(options?.forceRefresh),
      ]);

      feedStatuses.push({ feed: 'account', label: 'Spot balances', status: 'ok' });
      if (fundingRes.err) {
        const cls = this.classifyFeedError(fundingRes.err);
        feedStatuses.push({ feed: 'funding', label: 'Funding wallet', status: cls.status, note: cls.note });
      } else {
        feedStatuses.push({ feed: 'funding', label: 'Funding wallet', status: 'ok', count: fundingRes.data.length });
      }
      if (walletBalanceRes.err) {
        const cls = this.classifyFeedError(walletBalanceRes.err);
        feedStatuses.push({ feed: 'wallet_balance', label: 'Official wallet totals', status: cls.status, note: cls.note });
      } else {
        feedStatuses.push({
          feed: 'wallet_balance',
          label: 'Official wallet totals',
          status: 'ok',
          count: walletBalanceRes.data.length,
        });
      }
      if (earnFlexibleRes.err && earnLockedRes.err) {
        const cls = this.classifyFeedError(earnFlexibleRes.err);
        feedStatuses.push({ feed: 'earn', label: 'Simple Earn', status: cls.status, note: cls.note });
      } else {
        feedStatuses.push({ feed: 'earn', label: 'Simple Earn', status: 'ok' });
      }
      if (dividendRes.err) {
        const cls = this.classifyFeedError(dividendRes.err);
        feedStatuses.push({ feed: 'dividends', label: 'Asset distributions', status: cls.status, note: cls.note });
      } else {
        const c = Array.isArray(dividendRes.data?.rows) ? dividendRes.data.rows.length : 0;
        feedStatuses.push({ feed: 'dividends', label: 'Asset distributions', status: 'ok', count: c });
      }

      const fundingData = fundingRes.data;
      const userAssetData = userAssetRes.data;
      const walletBalanceData = walletBalanceRes.data;
      const earnFlexibleData = earnFlexibleRes.data;
      const earnLockedData = earnLockedRes.data;
      const dividendData = dividendRes.data;
      const btcUsdtPrice = tickers.get('BTCUSDT')?.lastPrice || 0;

      interface AggregateAssetEntry {
        asset: string;
        spotFree: number;
        spotLocked: number;
        spotTotal: number;
        fundingFree: number;
        fundingLocked: number;
        fundingTotal: number;
        earnTotal: number;
        total: number;
        free: number;
        locked: number;
        btcValuation: number;
        btcValuationQty: number;
      }

      const assetMap = new Map<string, AggregateAssetEntry>();

      function getOrCreateEntry(asset: string): AggregateAssetEntry {
        const clean = asset.trim().toUpperCase();
        let entry = assetMap.get(clean);
        if (!entry) {
          entry = {
            asset: clean,
            spotFree: 0,
            spotLocked: 0,
            spotTotal: 0,
            fundingFree: 0,
            fundingLocked: 0,
            fundingTotal: 0,
            earnTotal: 0,
            total: 0,
            free: 0,
            locked: 0,
            btcValuation: 0,
            btcValuationQty: 0,
          };
          assetMap.set(clean, entry);
        }
        return entry;
      }

      // 1. Parse Simple Earn Flexible & Locked positions first to avoid double-counting LD* receipts
      const earnAssetsFromEndpoint = new Set<string>();
      const flexRows = Array.isArray(earnFlexibleData?.rows) ? earnFlexibleData.rows : [];
      for (const row of flexRows) {
        const asset = String(row.asset || '').toUpperCase();
        const totalAmount = parseFloat(row.totalAmount) || 0;
        if (asset && totalAmount > 0) {
          earnAssetsFromEndpoint.add(asset);
          const entry = getOrCreateEntry(asset);
          entry.earnTotal += totalAmount;
          entry.free += totalAmount;
          entry.total += totalAmount;
        }
      }

      const lockedRows = Array.isArray(earnLockedData?.rows) ? earnLockedData.rows : [];
      for (const row of lockedRows) {
        const asset = String(row.asset || '').toUpperCase();
        const amount = parseFloat(row.amount) || 0;
        if (asset && amount > 0) {
          earnAssetsFromEndpoint.add(asset);
          const entry = getOrCreateEntry(asset);
          entry.earnTotal += amount;
          entry.locked += amount;
          entry.total += amount;
        }
      }

      const shouldSkipEarnReceipt = (rawAsset: string): boolean => {
        const norm = normalizeBinanceAssetSymbol(rawAsset);
        if (!norm.isEarnReceipt) return false;
        return earnAssetsFromEndpoint.has(norm.baseAsset) || earnAssetsFromEndpoint.has(norm.normalizedTicker);
      };

      // 2. Parse Spot balances from /api/v3/account
      const rawBalances = Array.isArray(accountData?.balances) ? accountData.balances : [];
      for (const b of rawBalances) {
        const rawAsset = String(b.asset || '').toUpperCase();
        if (!rawAsset || shouldSkipEarnReceipt(rawAsset)) continue;
        const free = parseFloat(b.free) || 0;
        const locked = parseFloat(b.locked) || 0;
        const total = free + locked;
        if (total > 0) {
          const entry = getOrCreateEntry(rawAsset);
          entry.spotFree += free;
          entry.spotLocked += locked;
          entry.spotTotal += total;
          entry.free += free;
          entry.locked += locked;
          entry.total += total;
        }
      }

      // 3. Enrich Spot btcValuation from /sapi/v3/asset/getUserAsset (also skips LD* already loaded via Earn!)
      const rawUserAssets = Array.isArray(userAssetData) ? userAssetData : [];
      for (const u of rawUserAssets) {
        const asset = String(u.asset || '').toUpperCase();
        if (!asset || shouldSkipEarnReceipt(asset)) continue;
        const btcVal = parseFloat(u.btcValuation) || 0;
        const free = parseFloat(u.free) || 0;
        const locked =
          (parseFloat(u.locked) || 0) +
          (parseFloat(u.freeze) || 0) +
          (parseFloat(u.withdrawing) || 0) +
          (parseFloat(u.ipoable) || 0);
        const total = free + locked;
        const existing = assetMap.get(asset);
        if (existing) {
          if (btcVal > 0 && existing.btcValuation <= 0 && total > 0) {
            existing.btcValuation += btcVal;
            existing.btcValuationQty += total;
          }
          if (total > existing.spotTotal + 1e-8) {
            const diff = total - existing.spotTotal;
            existing.spotLocked += diff;
            existing.spotTotal += diff;
            existing.locked += diff;
            existing.total += diff;
          }
        } else if (total > 0 || btcVal > 0) {
          const entry = getOrCreateEntry(asset);
          entry.spotFree += free;
          entry.spotLocked += locked;
          entry.spotTotal += total;
          entry.free += free;
          entry.locked += locked;
          entry.total += total;
          if (btcVal > 0 && total > 0) {
            entry.btcValuation += btcVal;
            entry.btcValuationQty += total;
          }
        }
      }

      // 4. Parse Funding Wallet balances from /sapi/v1/asset/get-funding-asset
      const rawFunding = Array.isArray(fundingData) ? fundingData : [];
      for (const f of rawFunding) {
        const asset = String(f.asset || '').toUpperCase();
        if (!asset) continue;
        const free = parseFloat(f.free) || 0;
        const locked =
          (parseFloat(f.locked) || 0) +
          (parseFloat(f.freeze) || 0) +
          (parseFloat(f.withdrawing) || 0);
        const total = free + locked;
        const btcValuation = parseFloat(f.btcValuation) || 0;
        if (total > 0 || btcValuation > 0) {
          const entry = getOrCreateEntry(asset);
          entry.fundingFree += free;
          entry.fundingLocked += locked;
          entry.fundingTotal += total;
          entry.free += free;
          entry.locked += locked;
          entry.total += total;
          if (btcValuation > 0 && total > 0) {
            entry.btcValuation += btcValuation;
            entry.btcValuationQty += total;
          }
        }
      }

      // 5. Parse Binance Official Multi-Wallet Balance with explicit requestedQuoteAsset tracking
      const {
        walletBreakdown,
        officialWalletBalanceUsd,
      } = parseWalletBalanceRows(walletBalanceData, walletBalanceRequestedQuote, btcUsdtPrice, rates.USD_TO_MAD);

      // Identify stock assets to fetch real-time Binance Equity quotes (/sapi/v1/equity/market/quote)
      const heldStockTickers = new Set<string>();
      for (const entry of assetMap.values()) {
        if (entry.total <= 0) continue;
        const norm = normalizeBinanceAssetSymbol(entry.asset);
        const cls = classifyAssetClass({
          ticker: entry.asset,
          walletType: entry.fundingTotal > 0 ? 'FUNDING' : entry.earnTotal > 0 && entry.spotTotal <= 0 ? 'EARN' : 'SPOT',
          fundingTotal: entry.fundingTotal,
        });
        if (norm.isEquityPrefixed || cls === 'STOCK') {
          heldStockTickers.add(norm.normalizedTicker);
        }
      }

      const equityQuoteMap = new Map<string, Awaited<ReturnType<BinanceService['getEquityQuote']>>>();
      const stockQuoteTargets = Array.from(heldStockTickers).slice(0, 12);
      if (stockQuoteTargets.length > 0) {
        await Promise.all(
          stockQuoteTargets.map(async (sym) => {
            const q = await this.getEquityQuote(sym);
            if (q) equityQuoteMap.set(sym, q);
          })
        );
      }

      let stockEquityUsd = 0;
      let cryptoEquityUsd = 0;
      let stablecoinReserveUsd = 0;
      let lockedValueUsd = 0;

      const preliminaryBalances: (BinanceSpotAssetBalance & { _hasValid24hChange?: boolean })[] = [];

      const findSpotTickerForAsset = (cleanAsset: string) => {
        for (const q of ['USDT', 'USDC', 'FDUSD', 'BUSD']) {
          const t = tickers.get(`${cleanAsset}${q}`);
          if (t && t.lastPrice > 0) {
            return {
              symbol: `${cleanAsset}${q}`,
              priceUsd: t.lastPrice,
              change24hPercent: t.priceChangePercent,
              high24hUsd: t.highPrice,
              low24hUsd: t.lowPrice,
              isCrossRate: false,
            };
          }
        }
        const tBtc = tickers.get(`${cleanAsset}BTC`);
        if (tBtc && tBtc.lastPrice > 0 && btcUsdtPrice > 0) {
          return {
            symbol: `${cleanAsset}BTC`,
            priceUsd: tBtc.lastPrice * btcUsdtPrice,
            change24hPercent: tBtc.priceChangePercent,
            high24hUsd: tBtc.highPrice * btcUsdtPrice,
            low24hUsd: tBtc.lowPrice * btcUsdtPrice,
            isCrossRate: true,
          };
        }
        const bnbUsdt = tickers.get('BNBUSDT')?.lastPrice || 0;
        const tBnb = tickers.get(`${cleanAsset}BNB`);
        if (tBnb && tBnb.lastPrice > 0 && bnbUsdt > 0) {
          return {
            symbol: `${cleanAsset}BNB`,
            priceUsd: tBnb.lastPrice * bnbUsdt,
            change24hPercent: tBnb.priceChangePercent,
            high24hUsd: tBnb.highPrice * bnbUsdt,
            low24hUsd: tBnb.lowPrice * bnbUsdt,
            isCrossRate: true,
          };
        }
        return null;
      };

      for (const entry of assetMap.values()) {
        if (entry.total <= 0 && entry.btcValuation <= 0) continue;

        const norm = normalizeBinanceAssetSymbol(entry.asset);
        const cleanAsset = norm.baseAsset || entry.asset;
        const normalizedStockAsset = norm.normalizedTicker || cleanAsset;
        const stockQuote =
          options?.externalStockQuotes?.[entry.asset] ||
          options?.externalStockQuotes?.[cleanAsset] ||
          options?.externalStockQuotes?.[normalizedStockAsset];

        const detectedAssetClass = classifyAssetClass({
          ticker: entry.asset,
          walletType: entry.fundingTotal > 0 ? 'FUNDING' : entry.earnTotal > 0 && entry.spotTotal <= 0 ? 'EARN' : 'SPOT',
          fundingTotal: entry.fundingTotal,
          isStablecoinOrFiat: isUsdStablecoin(cleanAsset) || isEurStablecoin(cleanAsset),
        });

        const isStock = norm.isEquityPrefixed || detectedAssetClass === 'STOCK';
        const baseMeta = ASSET_METADATA[cleanAsset] || ASSET_METADATA[normalizedStockAsset];
        const meta = baseMeta
          ? {
              ...baseMeta,
              category: isStock ? ('Tokenized Stocks & Equities' as BinanceAssetCategory) : baseMeta.category,
            }
          : {
              name:
                isStock || TICKER_TO_STOCK_SECTOR[normalizedStockAsset]
                  ? resolveCanonicalCompanyName(normalizedStockAsset, stockQuote?.companyName || cleanAsset)
                  : stockQuote?.companyName ||
                    (norm.isEarnReceipt ? `${cleanAsset} (Simple Earn)` : cleanAsset),
              category: (isStock || TICKER_TO_STOCK_SECTOR[normalizedStockAsset]
                ? 'Tokenized Stocks & Equities'
                : 'Digital Assets') as BinanceAssetCategory,
              dividendYieldPercent: stockQuote?.dividendYieldPercent || 0,
            };

        const val = computeAssetValuationPrice({
          rawAsset: entry.asset,
          normalizedTicker: normalizedStockAsset,
          isStock,
          isEquityPrefixed: norm.isEquityPrefixed,
          usdToMad: rates.USD_TO_MAD,
          eurToUsd,
          equityQuote: isStock ? equityQuoteMap.get(normalizedStockAsset) || null : null,
          spotTicker: findSpotTickerForAsset(cleanAsset),
          externalStockQuote: stockQuote
            ? {
                price: stockQuote.price,
                change24hPercent: stockQuote.change24hPercent,
                currency: stockQuote.currency,
                isStale: stockQuote.source === 'catalog_reference',
                source: stockQuote.source,
              }
            : null,
          btcValuation: entry.btcValuation,
          btcValuationQty: entry.btcValuationQty,
          btcUsdtPrice,
        });

        const valueUsd = entry.total > 0 ? entry.total * val.priceUsd : entry.btcValuation * btcUsdtPrice;
        const valueMad = valueUsd * rates.USD_TO_MAD;
        const lockedUsd = entry.locked * val.priceUsd;
        lockedValueUsd += lockedUsd;

        if (isStock) {
          stockEquityUsd += valueUsd;
        } else if (val.isStablecoinOrFiat) {
          stablecoinReserveUsd += valueUsd;
        } else {
          cryptoEquityUsd += valueUsd;
        }

        let walletType: 'SPOT' | 'FUNDING' | 'EARN' | 'BOTH' = 'SPOT';
        if (entry.spotTotal > 0 && entry.fundingTotal > 0) {
          walletType = 'BOTH';
        } else if (entry.fundingTotal > 0) {
          walletType = 'FUNDING';
        } else if (entry.earnTotal > 0 && entry.spotTotal <= 0) {
          walletType = 'EARN';
        }

        preliminaryBalances.push({
          asset: entry.asset,
          rawAsset: entry.asset,
          assetName: norm.isEarnReceipt ? `${meta.name} (Earn)` : meta.name,
          category: isStock ? 'Tokenized Stocks & Equities' : meta.category,
          isStablecoinOrFiat: val.isStablecoinOrFiat,
          isStock,
          walletType,
          spotFree: Math.round(entry.spotFree * 1e8) / 1e8,
          spotLocked: Math.round(entry.spotLocked * 1e8) / 1e8,
          spotTotal: Math.round(entry.spotTotal * 1e8) / 1e8,
          fundingFree: Math.round(entry.fundingFree * 1e8) / 1e8,
          fundingLocked: Math.round(entry.fundingLocked * 1e8) / 1e8,
          fundingTotal: Math.round(entry.fundingTotal * 1e8) / 1e8,
          earnTotal: Math.round(entry.earnTotal * 1e8) / 1e8,
          free: Math.round(entry.free * 1e8) / 1e8,
          locked: Math.round(entry.locked * 1e8) / 1e8,
          total: Math.round(entry.total * 1e8) / 1e8,
          priceUsd: val.priceUsd,
          priceMad: val.priceMad,
          priceSource: val.priceSource,
          freshnessState: val.freshnessState,
          change24hPercent: val.change24hPercent,
          high24hUsd: val.high24hUsd,
          low24hUsd: val.low24hUsd,
          valueUsd: Math.round(valueUsd * 100) / 100,
          valueMad: Math.round(valueMad * 100) / 100,
          portfolioWeightPercent: 0,
          defaultSymbol: val.defaultSymbol,
          avgBuyPriceUsd: null,
          costBasisUsd: null,
          costBasisMad: null,
          unrealizedPnlUsd: null,
          unrealizedPnlMad: null,
          unrealizedPnlPercent: null,
          realizedPnlUsd: null,
          realizedPnlMad: null,
          dividendYieldPercent: meta.dividendYieldPercent || 0,
          tradeCount: 0,
          _hasValid24hChange: val.hasValid24hChange,
        });
      }

      // Non-mutating reconciliation against official `/sapi/v1/asset/wallet/balance` (NEVER scales unit prices!)
      const walletRecon = reconcileBinanceWallets(preliminaryBalances, walletBreakdown, rates.USD_TO_MAD);
      const {
        unitemizedBalances,
        totalUnitemizedUsd,
        totalSpotValueUsd,
        totalFundingValueUsd,
        totalEarnValueUsd,
        totalOtherWalletsUsd,
        itemizedTotalUsd,
      } = walletRecon;

      const totalCombinedValueUsd = Math.max(itemizedTotalUsd + totalUnitemizedUsd, officialWalletBalanceUsd);
      const totalCombinedValueMad = totalCombinedValueUsd * rates.USD_TO_MAD;
      const totalSpotValueMad = totalSpotValueUsd * rates.USD_TO_MAD;
      const totalFundingValueMad = totalFundingValueUsd * rates.USD_TO_MAD;
      const totalEarnValueMad = totalEarnValueUsd * rates.USD_TO_MAD;
      const totalOtherWalletsMad = totalOtherWalletsUsd * rates.USD_TO_MAD;
      const stockEquityMad = stockEquityUsd * rates.USD_TO_MAD;
      const cryptoEquityMad = cryptoEquityUsd * rates.USD_TO_MAD;
      const stablecoinReserveMad = stablecoinReserveUsd * rates.USD_TO_MAD;
      const lockedValueMad = lockedValueUsd * rates.USD_TO_MAD;

      for (const b of preliminaryBalances) {
        b.portfolioWeightPercent =
          totalCombinedValueUsd > 0
            ? Math.round((b.valueUsd / totalCombinedValueUsd) * 10000) / 100
            : 0;
      }
      preliminaryBalances.sort((a, b) => b.valueUsd - a.valueUsd);

      // Fetch real trade, order, convert, unsettled, and corporate action feeds in parallel (90-day window)
      const ninetyDaysAgo = syncStartMs - 90 * 24 * 60 * 60 * 1000;
      const resolveAnyPriceUsd = (asset: string): number => {
        if (isUsdStablecoin(asset)) return 1;
        if (isEurStablecoin(asset)) return eurToUsd;
        const v = this.resolveAssetValuation(asset, tickers, rates, options?.externalStockQuotes);
        return v.priceUsd;
      };

      const spotCandidateAssets = preliminaryBalances
        .filter((b) => !b.isStablecoinOrFiat && (b.valueUsd >= 0.25 || b.total > 0) && !b.isStock)
        .slice(0, 10);

      const [
        equityTradesRes,
        equityOrdersRes,
        openEquityOrdersRes,
        unsettledRes,
        corpActionsRes,
        convertRes,
        p2pOrdersRes,
        spotResults,
      ] = await Promise.all([
        this.getEquityTradeHistory(ninetyDaysAgo, syncStartMs, resolveAnyPriceUsd, undefined, 4),
        this.getEquityOrderHistory(ninetyDaysAgo, syncStartMs, rates.USD_TO_MAD, undefined, 4),
        this.getOpenEquityOrders(rates.USD_TO_MAD),
        this.getUnsettledEquityBalances(rates.USD_TO_MAD),
        this.getEquityCorporateActions(rates.USD_TO_MAD, resolveAnyPriceUsd, 4),
        this.getConvertTradeFlow(ninetyDaysAgo, syncStartMs, resolveAnyPriceUsd, eurToUsd, 3),
        this.getP2pOrderHistory(syncStartMs - 179 * 24 * 60 * 60 * 1000, syncStartMs, 6),
        Promise.all(
          spotCandidateAssets.map(async (item) => {
            const norm = normalizeBinanceAssetSymbol(item.asset);
            const clean = norm.baseAsset || item.asset;
            const pairs = Array.from(
              new Set(
                [item.defaultSymbol, `${clean}USDT`, `${clean}USDC`, `${clean}FDUSD`]
                  .filter((p): p is string => Boolean(p) && !p.includes('/'))
              )
            ).filter((p) => tickers.has(p) || p === item.defaultSymbol);
            if (pairs.length === 0) return { fills: [] as RawNormalizedFill[], ok: false };
            return this.fetchSpotTradesForPairs(pairs, tickers, rates, {
              limit: 200,
              externalStockQuotes: options?.externalStockQuotes,
            });
          })
        ),
      ]);

      const spotFills = spotResults.flatMap((r) => r.fills);
      feedStatuses.push(
        { feed: 'spot_trades', label: 'Spot trades', status: 'ok', count: spotFills.length },
        convertRes.feedStatus,
        p2pOrdersRes.feedStatus,
        equityTradesRes.feedStatus,
        equityOrdersRes.feedStatus,
        openEquityOrdersRes.feedStatus,
        unsettledRes.feedStatus,
        corpActionsRes.feedStatus
      );
      if (stockQuoteTargets.length > 0) {
        feedStatuses.push({
          feed: 'equity_quotes',
          label: 'Live stock quotes',
          status: equityQuoteMap.size > 0 ? 'ok' : 'unavailable',
          count: equityQuoteMap.size,
          note: equityQuoteMap.size === 0 ? 'Using fallback reference quotes.' : undefined,
        });
      }

      // Join order-level exact fees onto matching equity executions
      const equityFillsWithFees = allocateOrderFeesToExecutions(
        equityTradesRes.data,
        equityOrdersRes.data,
        resolveAnyPriceUsd
      );

      const allRawFills = dedupeNormalizedFills([
        ...equityFillsWithFees,
        ...spotFills,
        ...convertRes.data,
      ]);

      // Group fills by normalized ticker and run deterministic moving-WAC + FIFO lot accounting
      const fillsByTicker = new Map<string, RawNormalizedFill[]>();
      for (const f of allRawFills) {
        const key = normalizeBinanceAssetSymbol(f.rawSymbol || f.baseAsset).normalizedTicker || f.baseAsset;
        const list = fillsByTicker.get(key) || [];
        list.push(f);
        fillsByTicker.set(key, list);
      }

      const balancePriceByTicker = new Map<string, { priceUsd: number; isStock: boolean; divYield: number; defaultSymbol: string | null }>();
      for (const b of preliminaryBalances) {
        const key = normalizeBinanceAssetSymbol(b.asset).normalizedTicker || b.asset;
        if (!balancePriceByTicker.has(key) || b.priceUsd > (balancePriceByTicker.get(key)?.priceUsd || 0)) {
          balancePriceByTicker.set(key, {
            priceUsd: b.priceUsd,
            isStock: Boolean(b.isStock),
            divYield: b.dividendYieldPercent || 0,
            defaultSymbol: b.defaultSymbol,
          });
        }
      }

      const accountingByTicker = new Map<string, ReturnType<typeof computeSymbolTradeAccounting>>();
      const allRecentTrades: BinancePersonalTrade[] = [];

      for (const [ticker, fills] of fillsByTicker.entries()) {
        const heldInfo = balancePriceByTicker.get(ticker);
        const livePx = heldInfo?.priceUsd || resolveAnyPriceUsd(ticker) || 0;
        const isStock =
          heldInfo?.isStock ||
          fills.some((f) => f.tradeSource === 'EQUITY') ||
          classifyAssetClass({ ticker }) === 'STOCK';
        const acc = computeSymbolTradeAccounting(fills, livePx, rates.USD_TO_MAD, {
          symbol: heldInfo?.defaultSymbol || fills[0]?.symbol || ticker,
          baseAsset: ticker,
          quoteAsset: fills[0]?.quoteAsset || 'USD',
          estimatedExitFeeRate: isStock ? 0 : DEFAULT_TAKER_FEE_RATE,
          dividendYieldPercent: heldInfo?.divYield || 0,
          nowMs: syncStartMs,
        });
        accountingByTicker.set(ticker, acc);
        allRecentTrades.push(...acc.trades);
      }

      allRecentTrades.sort((a, b) => b.time - a.time || b.id - a.id);

      // Parse Binance Asset Dividends (/sapi/v1/asset/assetDividend)
      const assetDividends: BinanceAssetDividendRecord[] = [];
      const rawDivRows = Array.isArray(dividendData?.rows) ? dividendData.rows : [];
      for (const d of rawDivRows) {
        const asset = String(d.asset || '').toUpperCase();
        const amount = parseFloat(d.amount) || 0;
        if (!asset || amount <= 0) continue;
        const val = this.resolveAssetValuation(asset, tickers, rates, options?.externalStockQuotes);
        const amountUsd = amount * (val.priceUsd || 0);
        assetDividends.push({
          id: Number(d.id || d.tranId || Date.now()),
          asset,
          amount,
          amountUsd: Math.round(amountUsd * 10000) / 10000,
          amountMad: Math.round(amountUsd * rates.USD_TO_MAD * 100) / 100,
          divTime: Number(d.divTime) || Date.now(),
          enInfo: String(d.enInfo || 'Asset Distribution / Dividend'),
          tranId: Number(d.tranId || 0),
        });
      }

      const corporateActions = corpActionsRes.data;

      let totalTrackedCostBasisMad = 0;
      let totalTrackedMarketValueMad = 0;
      let totalRealizedPnlMad = 0;
      let totalFeesPaidMad = 0;
      let totalFeesPaidUsd = 0;
      let totalEstimatedFeesUsd = 0;
      let totalEstimatedExitFeesUsd = 0;

      const symbolSummaries = Array.from(accountingByTicker.values()).map((a) => a.summary);
      for (const s of symbolSummaries) {
        totalRealizedPnlMad += s.realizedPnlMad;
        totalFeesPaidMad += s.totalFeesMad;
        totalFeesPaidUsd += s.totalFeesUsd;
      }

      // True net capital contributed (passed by InvestmentService, NOT ledger balance with reconciliation noise)
      const referenceInitialCapitalMad =
        options?.initialCapitalMad && options.initialCapitalMad > 0 ? options.initialCapitalMad : 0;
      const referenceInitialCapitalUsd =
        referenceInitialCapitalMad > 0 ? referenceInitialCapitalMad / rates.USD_TO_MAD : 0;

      let untrackedRiskMarketValueUsd = 0;
      let trackedRiskCostBasisUsd = 0;
      for (const b of preliminaryBalances) {
        if (b.isStablecoinOrFiat) continue;
        const tickerKey = normalizeBinanceAssetSymbol(b.asset).normalizedTicker || b.asset;
        const acc = accountingByTicker.get(tickerKey);
        const avgPx = acc?.openAvgCostUsd ?? (acc?.summary.avgBuyPriceUsd || 0);
        if (avgPx > 0) {
          trackedRiskCostBasisUsd += b.total * avgPx;
        } else {
          untrackedRiskMarketValueUsd += b.valueUsd;
        }
      }

      const remainingInitialCapitalForUntrackedUsd =
        referenceInitialCapitalUsd > 0
          ? Math.max(0, referenceInitialCapitalUsd - stablecoinReserveUsd - trackedRiskCostBasisUsd)
          : 0;

      const enrichedBalances: BinanceSpotAssetBalance[] = preliminaryBalances.map((rawB) => {
        const { _hasValid24hChange, ...b } = rawB;
        void _hasValid24hChange;
        const norm = normalizeBinanceAssetSymbol(b.asset);
        const cleanAsset = norm.baseAsset || b.asset;
        const normalizedStockAsset = norm.normalizedTicker || cleanAsset;
        const acc = accountingByTicker.get(normalizedStockAsset);
        const summary = acc?.summary;
        const meta = ASSET_METADATA[cleanAsset] || ASSET_METADATA[normalizedStockAsset];
        const stockQuote =
          options?.externalStockQuotes?.[cleanAsset] ||
          options?.externalStockQuotes?.[normalizedStockAsset];
        const divYieldPct =
          stockQuote?.dividendYieldPercent ?? meta?.dividendYieldPercent ?? b.dividendYieldPercent ?? 0;

        let avgBuyPriceUsd: number | null = null;
        let costBasisUsd: number | null = null;
        let costBasisMad: number | null = null;
        let costBasisSource: BinanceSpotAssetBalance['costBasisSource'] = 'spot_mark';
        let unrealizedPnlUsd: number | null = null;
        let unrealizedPnlMad: number | null = null;
        let unrealizedPnlPercent: number | null = null;

        if (!b.isStablecoinOrFiat) {
          const avgFromTrades = acc?.openAvgCostUsd ?? (summary && summary.avgBuyPriceUsd > 0 ? summary.avgBuyPriceUsd : null);
          if (avgFromTrades !== null && avgFromTrades > 0 && acc) {
            avgBuyPriceUsd = avgFromTrades;
            costBasisUsd = b.total * avgBuyPriceUsd;
            costBasisMad = costBasisUsd * rates.USD_TO_MAD;
            costBasisSource = acc.costBasisSource;
          } else if (
            remainingInitialCapitalForUntrackedUsd > 0 &&
            untrackedRiskMarketValueUsd > 0 &&
            b.valueUsd > 0
          ) {
            const weightInUntracked = b.valueUsd / untrackedRiskMarketValueUsd;
            costBasisUsd = remainingInitialCapitalForUntrackedUsd * weightInUntracked;
            costBasisMad = costBasisUsd * rates.USD_TO_MAD;
            avgBuyPriceUsd = b.total > 0 ? costBasisUsd / b.total : b.priceUsd;
            costBasisSource = 'capital_allocated';
          }

          if (costBasisUsd !== null && costBasisMad !== null && costBasisUsd > 0 && b.priceUsd > 0) {
            unrealizedPnlUsd = b.valueUsd - costBasisUsd;
            unrealizedPnlMad = b.valueMad - costBasisMad;
            unrealizedPnlPercent = (unrealizedPnlUsd / costBasisUsd) * 100;

            totalTrackedCostBasisMad += costBasisMad;
            totalTrackedMarketValueMad += b.valueMad;
          }
        }

        // Strict fee attribution: only actual recorded/order-allocated fees enter feesPaidUsd & totalFeesPaidUsd!
        const hasRealTrades = Boolean(acc && summary && summary.tradeCount > 0);
        const posEntryFeesUsd = hasRealTrades ? acc!.openEntryFeesUsd : 0;
        if (!hasRealTrades && !b.isStablecoinOrFiat && !b.isStock && b.valueUsd > 0) {
          totalEstimatedFeesUsd += (costBasisUsd || b.valueUsd) * DEFAULT_TAKER_FEE_RATE;
        }
        const posEntryFeesMad = posEntryFeesUsd * rates.USD_TO_MAD;
        const exitFeeRate = !b.isStablecoinOrFiat && !b.isStock ? DEFAULT_TAKER_FEE_RATE : 0;
        const posExitFeeUsd = b.valueUsd * exitFeeRate;
        const posExitFeeMad = posExitFeeUsd * rates.USD_TO_MAD;
        const posTotalFeeLossUsd = posEntryFeesUsd + posExitFeeUsd;
        const posTotalFeeLossMad = posTotalFeeLossUsd * rates.USD_TO_MAD;
        totalEstimatedExitFeesUsd += posExitFeeUsd;

        const baseForFeeDrag = costBasisUsd && costBasisUsd > 0 ? costBasisUsd : b.valueUsd;
        const feeDragPercent = baseForFeeDrag > 0 ? (posTotalFeeLossUsd / baseForFeeDrag) * 100 : 0;

        const netPnlAfterFeesUsd =
          unrealizedPnlUsd !== null ? unrealizedPnlUsd - posTotalFeeLossUsd : null;
        const netPnlAfterFeesMad =
          netPnlAfterFeesUsd !== null ? netPnlAfterFeesUsd * rates.USD_TO_MAD : null;
        const netPnlAfterFeesPercent =
          netPnlAfterFeesUsd !== null && costBasisUsd && costBasisUsd > 0
            ? (netPnlAfterFeesUsd / costBasisUsd) * 100
            : null;

        const denomBe = b.total * (1 - exitFeeRate);
        const breakevenPriceUsd =
          avgBuyPriceUsd && avgBuyPriceUsd > 0 && denomBe > 0 && costBasisUsd !== null
            ? (costBasisUsd + posEntryFeesUsd) / denomBe
            : null;
        const breakevenPriceMad =
          breakevenPriceUsd !== null ? breakevenPriceUsd * rates.USD_TO_MAD : null;
        const distanceToBreakevenPercent =
          breakevenPriceUsd !== null && b.priceUsd > 0
            ? ((breakevenPriceUsd - b.priceUsd) / b.priceUsd) * 100
            : null;

        const annualDividendUsd = b.valueUsd * (divYieldPct / 100);
        const annualDividendMad = annualDividendUsd * rates.USD_TO_MAD;

        // Strictly actual received distributions + equity cash dividends — NEVER fabricate annualDividendUsd / 4!
        const divFromAssetDist = assetDividends
          .filter((d) => d.asset === cleanAsset || normalizeStockTicker(d.asset) === normalizedStockAsset)
          .reduce((s, d) => s + d.amountUsd, 0);
        const divFromCorpActions = corporateActions
          .filter(
            (ca) =>
              ca.eventType === 'CASH_DIVIDEND' &&
              (ca.normalizedTicker === normalizedStockAsset || ca.assetCode === cleanAsset) &&
              ca.amountUsd !== null &&
              ca.amountUsd > 0
          )
          .reduce((s, ca) => s + (ca.amountUsd || 0), 0);
        const accruedDividendUsd = divFromAssetDist + divFromCorpActions;
        const accruedDividendMad = accruedDividendUsd * rates.USD_TO_MAD;

        const totalReturnWithDividendUsd =
          netPnlAfterFeesUsd !== null ? netPnlAfterFeesUsd + accruedDividendUsd : null;
        const totalReturnWithDividendMad =
          totalReturnWithDividendUsd !== null ? totalReturnWithDividendUsd * rates.USD_TO_MAD : null;

        const defaultSymbol =
          b.defaultSymbol ||
          (b.isStablecoinOrFiat
            ? null
            : b.isStock
            ? `${normalizedStockAsset}/USDC`
            : `${cleanAsset}USDT`);

        return {
          ...b,
          defaultSymbol,
          avgBuyPriceUsd: avgBuyPriceUsd !== null ? Math.round(avgBuyPriceUsd * 1e6) / 1e6 : null,
          costBasisUsd: costBasisUsd !== null ? Math.round(costBasisUsd * 100) / 100 : null,
          costBasisMad: costBasisMad !== null ? Math.round(costBasisMad * 100) / 100 : null,
          costBasisSource,
          unrealizedPnlUsd: unrealizedPnlUsd !== null ? Math.round(unrealizedPnlUsd * 100) / 100 : null,
          unrealizedPnlMad: unrealizedPnlMad !== null ? Math.round(unrealizedPnlMad * 100) / 100 : null,
          unrealizedPnlPercent:
            unrealizedPnlPercent !== null ? Math.round(unrealizedPnlPercent * 100) / 100 : null,
          realizedPnlUsd: summary ? summary.realizedPnlUsd : null,
          realizedPnlMad: summary ? summary.realizedPnlMad : null,
          feesPaidUsd: Math.round(posEntryFeesUsd * 10000) / 10000,
          feesPaidMad: Math.round(posEntryFeesMad * 1000) / 1000,
          estimatedExitFeeUsd: Math.round(posExitFeeUsd * 10000) / 10000,
          estimatedExitFeeMad: Math.round(posExitFeeMad * 1000) / 1000,
          totalFeeLossUsd: Math.round(posTotalFeeLossUsd * 10000) / 10000,
          totalFeeLossMad: Math.round(posTotalFeeLossMad * 1000) / 1000,
          feeDragPercent: Math.round(feeDragPercent * 1000) / 1000,
          netPnlAfterFeesUsd:
            netPnlAfterFeesUsd !== null ? Math.round(netPnlAfterFeesUsd * 100) / 100 : null,
          netPnlAfterFeesMad:
            netPnlAfterFeesMad !== null ? Math.round(netPnlAfterFeesMad * 100) / 100 : null,
          netPnlAfterFeesPercent:
            netPnlAfterFeesPercent !== null ? Math.round(netPnlAfterFeesPercent * 100) / 100 : null,
          breakevenPriceUsd:
            breakevenPriceUsd !== null ? Math.round(breakevenPriceUsd * 1e6) / 1e6 : null,
          breakevenPriceMad:
            breakevenPriceMad !== null ? Math.round(breakevenPriceMad * 1e4) / 1e4 : null,
          distanceToBreakevenPercent:
            distanceToBreakevenPercent !== null
              ? Math.round(distanceToBreakevenPercent * 100) / 100
              : null,
          dividendYieldPercent: Math.round(divYieldPct * 100) / 100,
          annualDividendUsd: Math.round(annualDividendUsd * 100) / 100,
          annualDividendMad: Math.round(annualDividendMad * 100) / 100,
          accruedDividendUsd: Math.round(accruedDividendUsd * 100) / 100,
          accruedDividendMad: Math.round(accruedDividendMad * 100) / 100,
          totalReturnWithDividendUsd:
            totalReturnWithDividendUsd !== null ? Math.round(totalReturnWithDividendUsd * 100) / 100 : null,
          totalReturnWithDividendMad:
            totalReturnWithDividendMad !== null ? Math.round(totalReturnWithDividendMad * 100) / 100 : null,
          holdingDays: acc ? acc.holdingDays : 0,
          tradeCount: summary ? summary.tradeCount : 0,
        };
      });

      // Strictly compute 24h change across priced itemized holdings with valid 24h pricing
      const change24h = computeItemized24hChange(
        preliminaryBalances.map((b) => ({
          valueUsd: b.valueUsd,
          change24hPercent: b.change24hPercent,
          priceSource: b.priceSource,
          hasValid24hChange: b._hasValid24hChange,
        })),
        rates.USD_TO_MAD
      );

      const totalTrackedUnrealizedPnlMad = totalTrackedMarketValueMad - totalTrackedCostBasisMad;
      const totalTrackedUnrealizedPnlPercent =
        totalTrackedCostBasisMad > 0
          ? (totalTrackedUnrealizedPnlMad / totalTrackedCostBasisMad) * 100
          : 0;

      const heldSymbols = enrichedBalances
        .map((b) => b.defaultSymbol)
        .filter((s): s is string => Boolean(s));
      const availableSymbols = Array.from(new Set([...heldSymbols, ...DEFAULT_POPULAR_SYMBOLS]));

      let isReadOnlySafe = true;
      let apiKeyReadingEnabled = true;
      let apiKeyTradingEnabled = false;
      let apiKeyWithdrawalsEnabled = false;
      let apiKeyUniversalTransferEnabled = false;
      let ipRestrict = false;

      if (apiRestrictionsData && typeof apiRestrictionsData === 'object') {
        apiKeyReadingEnabled = Boolean(apiRestrictionsData.enableReading);
        apiKeyTradingEnabled = Boolean(
          apiRestrictionsData.enableSpotAndMarginTrading ||
            apiRestrictionsData.enableMargin ||
            apiRestrictionsData.enableFutures
        );
        apiKeyWithdrawalsEnabled = Boolean(apiRestrictionsData.enableWithdrawals);
        apiKeyUniversalTransferEnabled = Boolean(apiRestrictionsData.permitsUniversalTransfer);
        ipRestrict = Boolean(apiRestrictionsData.ipRestrict);

        isReadOnlySafe =
          !apiKeyTradingEnabled && !apiKeyWithdrawalsEnabled && !apiKeyUniversalTransferEnabled;
      }

      const syncLatencyMs = Math.max(1, Date.now() - syncStartMs);
      const equityOk = equityTradesRes.feedStatus.status === 'ok';

      const overview: BinanceAccountOverview = {
        isConfigured: true,
        connected: true,
        isSyncing: false,
        statusMessage: equityOk
          ? 'Connected to Binance Spot, Funding, Earn & Stocks Trading via read-only Ed25519 signing.'
          : 'Connected to Binance Spot, Funding & Earn via read-only Ed25519 signing.',
        errorCode: null,
        accountType: String(accountData?.accountType || 'SPOT'),
        permissions: {
          canRead: true,
          canTrade: Boolean(accountData?.canTrade),
          canWithdraw: Boolean(accountData?.canWithdraw),
          canDeposit: Boolean(accountData?.canDeposit),
          isReadOnlySafe,
          apiKeyReadingEnabled,
          apiKeyTradingEnabled,
          apiKeyWithdrawalsEnabled,
          apiKeyUniversalTransferEnabled,
          ipRestrict,
        },
        lastSyncedAt: new Date().toISOString(),
        syncLatencyMs,
        totalSpotValueUsd: Math.round(totalSpotValueUsd * 100) / 100,
        totalSpotValueMad: Math.round(totalSpotValueMad * 100) / 100,
        totalFundingValueUsd: Math.round(totalFundingValueUsd * 100) / 100,
        totalFundingValueMad: Math.round(totalFundingValueMad * 100) / 100,
        totalEarnValueUsd: Math.round(totalEarnValueUsd * 100) / 100,
        totalEarnValueMad: Math.round(totalEarnValueMad * 100) / 100,
        totalOtherWalletsUsd: Math.round(totalOtherWalletsUsd * 100) / 100,
        totalOtherWalletsMad: Math.round(totalOtherWalletsMad * 100) / 100,
        officialWalletBalanceUsd: Math.round(officialWalletBalanceUsd * 100) / 100,
        officialWalletBalanceMad: Math.round(officialWalletBalanceUsd * rates.USD_TO_MAD * 100) / 100,
        totalCombinedValueUsd: Math.round(totalCombinedValueUsd * 100) / 100,
        totalCombinedValueMad: Math.round(totalCombinedValueMad * 100) / 100,
        stockEquityUsd: Math.round(stockEquityUsd * 100) / 100,
        stockEquityMad: Math.round(stockEquityMad * 100) / 100,
        cryptoEquityUsd: Math.round(cryptoEquityUsd * 100) / 100,
        cryptoEquityMad: Math.round(cryptoEquityMad * 100) / 100,
        stablecoinReserveUsd: Math.round(stablecoinReserveUsd * 100) / 100,
        stablecoinReserveMad: Math.round(stablecoinReserveMad * 100) / 100,
        lockedValueUsd: Math.round(lockedValueUsd * 100) / 100,
        lockedValueMad: Math.round(lockedValueMad * 100) / 100,
        change24hUsd: change24h.change24hUsd,
        change24hMad: change24h.change24hMad,
        change24hPercent: change24h.change24hPercent,
        totalTrackedCostBasisMad: Math.round(totalTrackedCostBasisMad * 100) / 100,
        totalTrackedUnrealizedPnlMad: Math.round(totalTrackedUnrealizedPnlMad * 100) / 100,
        totalTrackedUnrealizedPnlPercent: Math.round(totalTrackedUnrealizedPnlPercent * 100) / 100,
        totalRealizedPnlMad: Math.round(totalRealizedPnlMad * 100) / 100,
        totalFeesPaidMad: Math.round(totalFeesPaidMad * 100) / 100,
        totalFeesPaidUsd: Math.round(totalFeesPaidUsd * 1000) / 1000,
        totalEstimatedFeesUsd: Math.round(totalEstimatedFeesUsd * 1000) / 1000,
        totalEstimatedExitFeesMad: Math.round(totalEstimatedExitFeesUsd * rates.USD_TO_MAD * 100) / 100,
        totalEstimatedExitFeesUsd: Math.round(totalEstimatedExitFeesUsd * 1000) / 1000,
        balances: enrichedBalances,
        fundingBalances: enrichedBalances.filter((b) => b.fundingTotal > 0),
        walletBreakdown,
        unitemizedBalances,
        unsettledBalances: unsettledRes.data,
        openEquityOrders: openEquityOrdersRes.data,
        equityOrders: equityOrdersRes.data.slice(0, 120),
        corporateActions,
        feedStatuses,
        assetDividends,
        p2pOrders: p2pOrdersRes.data,
        stablecoinConversions: convertRes.stablecoinConversions,
        recentTrades: allRecentTrades.slice(0, 150),
        symbolSummaries,
        availableSymbols,
        linkedWalletId,
        linkedWalletName,
        linkedWalletBalanceMad,
        walletSyncDiscrepancyMad:
          Math.round((totalCombinedValueMad - linkedWalletBalanceMad) * 100) / 100,
      };

      this.accountOverviewCache = {
        data: overview,
        fetchedAt: now,
        usdToMad: rates.USD_TO_MAD,
        initialCapitalMad: requestedInitialCap,
      };

      return overview;
    } catch (err: any) {
      console.error('[BinanceService] Connection error:', err?.message, err?.code || 'NO_CODE');
      return {
        isConfigured: true,
        connected: false,
        statusMessage: err?.message || 'Unable to authenticate with Binance API.',
        errorCode: err?.code || 'BINANCE_CONNECTION_ERROR',
        accountType: 'SPOT',
        permissions: {
          canRead: false,
          canTrade: false,
          canWithdraw: false,
          canDeposit: false,
          isReadOnlySafe: true,
        },
        lastSyncedAt: new Date().toISOString(),
        syncLatencyMs: 0,
        totalSpotValueUsd: 0,
        totalSpotValueMad: 0,
        totalFundingValueUsd: 0,
        totalFundingValueMad: 0,
        totalEarnValueUsd: 0,
        totalEarnValueMad: 0,
        totalOtherWalletsUsd: 0,
        totalOtherWalletsMad: 0,
        officialWalletBalanceUsd: 0,
        officialWalletBalanceMad: 0,
        totalCombinedValueUsd: 0,
        totalCombinedValueMad: 0,
        stockEquityUsd: 0,
        stockEquityMad: 0,
        cryptoEquityUsd: 0,
        cryptoEquityMad: 0,
        stablecoinReserveUsd: 0,
        stablecoinReserveMad: 0,
        lockedValueUsd: 0,
        lockedValueMad: 0,
        change24hUsd: 0,
        change24hMad: 0,
        change24hPercent: 0,
        totalTrackedCostBasisMad: 0,
        totalTrackedUnrealizedPnlMad: 0,
        totalTrackedUnrealizedPnlPercent: 0,
        totalRealizedPnlMad: 0,
        totalFeesPaidMad: 0,
        totalFeesPaidUsd: 0,
        totalEstimatedExitFeesMad: 0,
        totalEstimatedExitFeesUsd: 0,
        balances: [],
        fundingBalances: [],
        walletBreakdown: [],
        assetDividends: [],
        recentTrades: [],
        symbolSummaries: [],
        availableSymbols: DEFAULT_POPULAR_SYMBOLS,
        linkedWalletId,
        linkedWalletName,
        linkedWalletBalanceMad,
        walletSyncDiscrepancyMad: 0,
      };
    }
  }

  /**
   * Unified read-only Binance trade, order, open-order, unsettled cash, and corporate-action history.
   * Strictly gated on `allowServerCredentials` and cached for 20s per (days, symbol, side).
   */
  public async getUnifiedTradeHistory(
    rates: { USD_TO_MAD: number; EUR_TO_MAD: number; USD_TO_EUR: number },
    options?: {
      days?: number;
      symbol?: string;
      side?: 'BUY' | 'SELL';
      limit?: number;
      forceRefresh?: boolean;
      externalStockQuotes?: ExternalStockQuoteMap;
      allowServerCredentials?: boolean;
    }
  ): Promise<BinanceTradeHistoryPayload> {
    const days = Math.min(365, Math.max(1, Math.floor(Number(options?.days) || 90)));
    const limit = Math.min(500, Math.max(1, Math.floor(Number(options?.limit) || 200)));
    const rawSym = options?.symbol ? options.symbol.trim().toUpperCase() : '';
    const symbolFilter = rawSym ? normalizeStockTicker(rawSym) || rawSym : null;
    const sideFilter = options?.side === 'BUY' || options?.side === 'SELL' ? options.side : undefined;
    const allow = Boolean(options?.allowServerCredentials) && this.isConfigured();
    const now = Date.now();

    if (!allow) {
      return {
        isConfigured: false,
        connected: false,
        statusMessage: options?.allowServerCredentials
          ? 'Binance API credentials are not configured on the server.'
          : 'Binance integration is not connected for this account.',
        days,
        symbolFilter,
        fetchedAt: new Date(now).toISOString(),
        trades: [],
        equityOrders: [],
        openEquityOrders: [],
        corporateActions: [],
        unsettledBalances: [],
        symbolSummaries: [],
        feedStatuses: [],
      };
    }

    const cacheKey = `${days}:${symbolFilter || ''}:${sideFilter || ''}`;
    if (!options?.forceRefresh) {
      const cached = this.historyCache.get(cacheKey);
      if (cached && now - cached.fetchedAt < 20 * 1000) {
        return {
          ...cached.data,
          trades: cached.data.trades.slice(0, limit),
        };
      }
    }

    const startMs = now - days * 24 * 60 * 60 * 1000;
    const maxEquityChunks = Math.min(13, Math.ceil(days / 29));
    const maxConvertChunks = Math.min(6, Math.ceil(days / 29));
    const tickers = await this.fetchPublicTickers(options?.forceRefresh);
    const eurToUsd = rates.USD_TO_EUR > 0 ? 1 / rates.USD_TO_EUR : rates.EUR_TO_MAD / (rates.USD_TO_MAD || 9.95);

    const resolveAnyPriceUsd = (asset: string): number => {
      if (isUsdStablecoin(asset)) return 1;
      if (isEurStablecoin(asset)) return eurToUsd;
      return this.resolveAssetValuation(asset, tickers, rates, options?.externalStockQuotes).priceUsd;
    };

    // Determine Spot candidate pairs
    const spotPairs: string[] = [];
    if (symbolFilter) {
      const { baseAsset } = this.splitSymbol(this.validateSymbol(rawSym || symbolFilter));
      for (const q of ['USDT', 'USDC', 'FDUSD']) {
        const pair = `${baseAsset}${q}`;
        if (tickers.has(pair)) spotPairs.push(pair);
      }
      if (spotPairs.length === 0 && !rawSym.includes('/')) {
        spotPairs.push(`${baseAsset}USDT`);
      }
    } else if (this.accountOverviewCache.data) {
      for (const b of this.accountOverviewCache.data.balances) {
        if (b.isStablecoinOrFiat || b.isStock) continue;
        const clean = normalizeBinanceAssetSymbol(b.asset).baseAsset || b.asset;
        for (const q of ['USDT', 'USDC', 'FDUSD']) {
          const pair = `${clean}${q}`;
          if (tickers.has(pair) && !spotPairs.includes(pair)) spotPairs.push(pair);
        }
        if (spotPairs.length >= 16) break;
      }
    }

    const [
      equityTradesRes,
      equityOrdersRes,
      openEquityOrdersRes,
      unsettledRes,
      corpActionsRes,
      convertRes,
      spotRes,
    ] = await Promise.all([
      this.getEquityTradeHistory(startMs, now, resolveAnyPriceUsd, symbolFilter || undefined, maxEquityChunks),
      this.getEquityOrderHistory(startMs, now, rates.USD_TO_MAD, symbolFilter || undefined, maxEquityChunks),
      this.getOpenEquityOrders(rates.USD_TO_MAD, symbolFilter || undefined),
      this.getUnsettledEquityBalances(rates.USD_TO_MAD),
      this.getEquityCorporateActions(rates.USD_TO_MAD, resolveAnyPriceUsd, 6),
      this.getConvertTradeFlow(startMs, now, resolveAnyPriceUsd, eurToUsd, maxConvertChunks),
      spotPairs.length > 0
        ? this.fetchSpotTradesForPairs(spotPairs, tickers, rates, {
            limit: 300,
            startTime: startMs,
            endTime: now,
            externalStockQuotes: options?.externalStockQuotes,
          })
        : Promise.resolve({ fills: [] as RawNormalizedFill[], ok: true }),
    ]);

    const feedStatuses: BinanceFeedStatus[] = [
      equityTradesRes.feedStatus,
      equityOrdersRes.feedStatus,
      openEquityOrdersRes.feedStatus,
      unsettledRes.feedStatus,
      corpActionsRes.feedStatus,
      { feed: 'spot_trades', label: 'Spot trades', status: 'ok', count: spotRes.fills.length },
      convertRes.feedStatus,
    ];

    const equityFillsWithFees = allocateOrderFeesToExecutions(
      equityTradesRes.data,
      equityOrdersRes.data,
      resolveAnyPriceUsd
    );

    const allFills = dedupeNormalizedFills([
      ...equityFillsWithFees,
      ...spotRes.fills,
      ...convertRes.data,
    ]).filter((f) => {
      if (f.time < startMs || f.time > now) return false;
      if (symbolFilter) {
        const normBase = normalizeBinanceAssetSymbol(f.rawSymbol || f.baseAsset).normalizedTicker;
        if (normBase !== symbolFilter && f.baseAsset !== symbolFilter && f.symbol.toUpperCase() !== rawSym) {
          return false;
        }
      }
      return true;
    });

    const fillsByTicker = new Map<string, RawNormalizedFill[]>();
    for (const f of allFills) {
      const key = normalizeBinanceAssetSymbol(f.rawSymbol || f.baseAsset).normalizedTicker || f.baseAsset;
      const list = fillsByTicker.get(key) || [];
      list.push(f);
      fillsByTicker.set(key, list);
    }

    const trades: BinancePersonalTrade[] = [];
    const symbolSummaries: BinanceSymbolTradeSummary[] = [];

    for (const [ticker, fills] of fillsByTicker.entries()) {
      const isStock =
        fills.some((f) => f.tradeSource === 'EQUITY') || classifyAssetClass({ ticker }) === 'STOCK';
      const livePx = resolveAnyPriceUsd(ticker);
      const acc = computeSymbolTradeAccounting(fills, livePx, rates.USD_TO_MAD, {
        symbol: fills[0]?.symbol || ticker,
        baseAsset: ticker,
        quoteAsset: fills[0]?.quoteAsset || 'USD',
        estimatedExitFeeRate: isStock ? 0 : DEFAULT_TAKER_FEE_RATE,
        nowMs: now,
      });
      symbolSummaries.push(acc.summary);
      for (const t of acc.trades) {
        if (sideFilter && t.side !== sideFilter) continue;
        trades.push(t);
      }
    }

    trades.sort((a, b) => b.time - a.time || b.id - a.id);

    const filteredOrders = equityOrdersRes.data.filter((o) => {
      if (o.createdTimeMs < startMs) return false;
      if (sideFilter && o.side !== sideFilter) return false;
      if (symbolFilter && o.symbol !== symbolFilter) return false;
      return true;
    });

    const filteredCorp = corpActionsRes.data.filter((ca) => {
      if (symbolFilter && ca.normalizedTicker !== symbolFilter) return false;
      return true;
    });

    const payload: BinanceTradeHistoryPayload = {
      isConfigured: true,
      connected: true,
      statusMessage:
        equityTradesRes.feedStatus.status === 'ok'
          ? `Loaded ${trades.length} execution${trades.length === 1 ? '' : 's'} over the last ${days} days.`
          : 'Loaded available Binance history. Some stock endpoints may be restricted on this account or region.',
      days,
      symbolFilter,
      fetchedAt: new Date(now).toISOString(),
      trades,
      equityOrders: filteredOrders,
      openEquityOrders: openEquityOrdersRes.data,
      corporateActions: filteredCorp,
      unsettledBalances: unsettledRes.data,
      symbolSummaries,
      feedStatuses,
    };

    this.historyCache.set(cacheKey, { data: payload, fetchedAt: now });
    return {
      ...payload,
      trades: payload.trades.slice(0, limit),
    };
  }
}

export const binanceService = new BinanceService();
