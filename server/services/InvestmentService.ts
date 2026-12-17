import { investmentRepository } from '../repositories/InvestmentRepository.js';
import { walletRepository } from '../repositories/WalletRepository.js';
import { transactionRepository } from '../repositories/TransactionRepository.js';
import { subscriptionRepository } from '../repositories/SubscriptionRepository.js';
import { kpiService } from './KpiService.js';
import { transactionService } from './TransactionService.js';
import { binanceService, type ExternalStockQuoteMap } from './BinanceService.js';
import { userRepository } from '../repositories/UserRepository.js';
import type {
  BinanceTradeHistoryPayload,
  CapitalReconciliationSnapshot,
  InvestmentFundingReceipt,
  PriceFreshnessState,
  SmartInvestmentInsight,
  StockCatalogItem,
  StockMarketType,
  StockOrder,
  StockOrderAction,
  StockPosition,
} from '../../src/types/index.js';

import {
  classifyAssetClass,
  normalizeStockTicker,
  resolveCanonicalCompanyName,
  resolveStockSectorCategory,
  TICKER_TO_STOCK_SECTOR,
} from '../../src/lib/stockCategories.js';
import { resolveInstrumentIdentity } from '../../src/lib/investmentIntelligence.js';
import {
  RECONCILIATION_CATEGORY,
  buildHonestPortfolioHistory,
  computeCapitalReconciliation,
  computeOrderJournalStats,
  isReconciliationCategory,
  replayPositionFromOrders,
  round2,
} from '../../src/lib/stockPortfolioEngine.js';
import {
  computeManualOrderOpenLots,
  computeSymbolTradeAccounting,
  dedupeNormalizedFills,
  normalizeBinanceAssetSymbol,
  type RawNormalizedFill,
} from '../../src/lib/binancePortfolioEngine.js';
import {
  normalizeFundingAsset,
  normalizeFundingChannel,
} from '../../src/lib/p2pFundingEngine.js';
import { marketDataService } from './MarketDataService.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_MARKETS = new Set<StockMarketType>(['US', 'BVC', 'ETF', 'GLOBAL', 'BINANCE', 'CRYPTO']);
const ALLOWED_CURRENCIES = new Set(['USD', 'MAD', 'EUR']);

export const CURATED_STOCK_CATALOG: Omit<StockCatalogItem, 'priceInMad' | 'inPortfolio' | 'inWatchlist'>[] = [
  // 1. AI & Semiconductors
  {
    ticker: 'NVDA',
    companyName: 'NVIDIA Corporation',
    market: 'US',
    sector: 'AI & Semiconductors',
    price: 138.6,
    change24hPercent: 2.15,
    currency: 'USD',
    annualDividendPerShare: 0.04,
    dividendYieldPercent: 0.03,
    thesis: 'Dominant accelerated computing and AI data center GPU infrastructure platform',
  },
  {
    ticker: 'AMD',
    companyName: 'Advanced Micro Devices',
    market: 'US',
    sector: 'AI & Semiconductors',
    price: 156.4,
    change24hPercent: 1.95,
    currency: 'USD',
    annualDividendPerShare: 0,
    dividendYieldPercent: 0,
    thesis: 'High-performance data center AI accelerators (Instinct MI300) and EPYC server CPUs',
  },
  {
    ticker: 'AVGO',
    companyName: 'Broadcom Inc.',
    market: 'US',
    sector: 'AI & Semiconductors',
    price: 176.8,
    change24hPercent: 1.9,
    currency: 'USD',
    annualDividendPerShare: 2.12,
    dividendYieldPercent: 1.2,
    thesis: 'Custom AI silicon accelerators (XPUs), networking switches, and enterprise software',
  },
  {
    ticker: 'PLTR',
    companyName: 'Palantir Technologies',
    market: 'US',
    sector: 'AI & Semiconductors',
    price: 64.2,
    change24hPercent: 2.85,
    currency: 'USD',
    annualDividendPerShare: 0,
    dividendYieldPercent: 0,
    thesis: 'Enterprise & defense Artificial Intelligence Platform (AIP) operating system leader',
  },
  {
    ticker: 'TSM',
    companyName: 'Taiwan Semiconductor (TSMC)',
    market: 'US',
    sector: 'AI & Semiconductors',
    price: 191.5,
    change24hPercent: 1.65,
    currency: 'USD',
    annualDividendPerShare: 2.48,
    dividendYieldPercent: 1.3,
    thesis: 'World’s indispensable leading-edge semiconductor foundry for AI & mobile chips',
  },

  // 2. Technology & Cloud
  {
    ticker: 'AAPL',
    companyName: 'Apple Inc.',
    market: 'US',
    sector: 'Technology & Cloud',
    price: 231.4,
    change24hPercent: 0.85,
    currency: 'USD',
    annualDividendPerShare: 1.0,
    dividendYieldPercent: 0.43,
    thesis: 'Global consumer hardware ecosystem with high-margin recurring services cash flow',
  },
  {
    ticker: 'MSFT',
    companyName: 'Microsoft Corporation',
    market: 'US',
    sector: 'Technology & Cloud',
    price: 428.5,
    change24hPercent: 1.12,
    currency: 'USD',
    annualDividendPerShare: 3.32,
    dividendYieldPercent: 0.77,
    thesis: 'Enterprise cloud (Azure) & Copilot productivity compounder with durable dividend growth',
  },
  {
    ticker: 'GOOGL',
    companyName: 'Alphabet Inc.',
    market: 'US',
    sector: 'Technology & Cloud',
    price: 182.9,
    change24hPercent: 1.4,
    currency: 'USD',
    annualDividendPerShare: 0.8,
    dividendYieldPercent: 0.44,
    thesis: 'Global search, YouTube, and Google Cloud leader trading at an attractive cash-flow multiple',
  },
  {
    ticker: 'AMZN',
    companyName: 'Amazon.com Inc.',
    market: 'US',
    sector: 'Technology & Cloud',
    price: 210.3,
    change24hPercent: 1.65,
    currency: 'USD',
    annualDividendPerShare: 0,
    dividendYieldPercent: 0,
    thesis: 'AWS cloud backbone paired with high-margin advertising and global fulfillment',
  },
  {
    ticker: 'META',
    companyName: 'Meta Platforms Inc.',
    market: 'US',
    sector: 'Technology & Cloud',
    price: 592.0,
    change24hPercent: 0.92,
    currency: 'USD',
    annualDividendPerShare: 2.0,
    dividendYieldPercent: 0.34,
    thesis: '3B+ daily active users with AI-driven ad monetization efficiency',
  },
  {
    ticker: 'ORCL',
    companyName: 'Oracle Corporation',
    market: 'US',
    sector: 'Technology & Cloud',
    price: 178.4,
    change24hPercent: 1.25,
    currency: 'USD',
    annualDividendPerShare: 1.6,
    dividendYieldPercent: 0.9,
    thesis: 'Enterprise database & OCI cloud infrastructure leader powering sovereign and AI workloads',
  },

  // 3. Mechanics, Automotive & Industrials
  {
    ticker: 'TSLA',
    companyName: 'Tesla, Inc.',
    market: 'US',
    sector: 'Mechanics, Automotive & Industrials',
    price: 258.5,
    change24hPercent: 1.85,
    currency: 'USD',
    annualDividendPerShare: 0,
    dividendYieldPercent: 0,
    thesis: 'Electric vehicles, autonomous driving (FSD), energy storage megapacks, and robotics',
  },
  {
    ticker: 'CAT',
    companyName: 'Caterpillar Inc.',
    market: 'US',
    sector: 'Mechanics, Automotive & Industrials',
    price: 388.4,
    change24hPercent: 1.15,
    currency: 'USD',
    annualDividendPerShare: 5.64,
    dividendYieldPercent: 1.45,
    thesis: 'Global heavy mechanics, construction machinery, mining equipment, and power turbines leader',
  },
  {
    ticker: 'DE',
    companyName: 'Deere & Company (John Deere)',
    market: 'US',
    sector: 'Mechanics, Automotive & Industrials',
    price: 412.8,
    change24hPercent: 0.88,
    currency: 'USD',
    annualDividendPerShare: 5.88,
    dividendYieldPercent: 1.42,
    thesis: 'Precision agricultural mechanics, autonomous tractors, and heavy industrial forestry systems',
  },
  {
    ticker: 'GE',
    companyName: 'GE Aerospace',
    market: 'US',
    sector: 'Mechanics, Automotive & Industrials',
    price: 184.2,
    change24hPercent: 1.32,
    currency: 'USD',
    annualDividendPerShare: 1.12,
    dividendYieldPercent: 0.61,
    thesis: 'Commercial and defense jet propulsion mechanics with high-margin recurring engine maintenance',
  },
  {
    ticker: 'HON',
    companyName: 'Honeywell International',
    market: 'US',
    sector: 'Mechanics, Automotive & Industrials',
    price: 214.6,
    change24hPercent: 0.54,
    currency: 'USD',
    annualDividendPerShare: 4.52,
    dividendYieldPercent: 2.11,
    thesis: 'Industrial automation, aerospace mechanics, and building control systems compounder',
  },
  {
    ticker: 'USAR',
    companyName: 'USA Rare Earth, Inc.',
    market: 'US',
    sector: 'Mechanics, Automotive & Industrials',
    price: 11.8,
    change24hPercent: 2.4,
    currency: 'USD',
    annualDividendPerShare: 0,
    dividendYieldPercent: 0,
    thesis: 'Domestic US neodymium magnet manufacturing & critical rare-earth industrial supply chain',
  },

  // 4. Banking & Financials
  {
    ticker: 'JPM',
    companyName: 'JPMorgan Chase & Co.',
    market: 'US',
    sector: 'Banking & Financials',
    price: 234.5,
    change24hPercent: 0.78,
    currency: 'USD',
    annualDividendPerShare: 5.0,
    dividendYieldPercent: 2.13,
    thesis: 'Tier-1 US money center bank with fortress balance sheet and strong dividend yield',
  },
  {
    ticker: 'BAC',
    companyName: 'Bank of America Corp.',
    market: 'US',
    sector: 'Banking & Financials',
    price: 44.8,
    change24hPercent: 0.92,
    currency: 'USD',
    annualDividendPerShare: 1.04,
    dividendYieldPercent: 2.32,
    thesis: 'Leading US retail & commercial banking franchise with strong net interest income',
  },
  {
    ticker: 'GS',
    companyName: 'Goldman Sachs Group',
    market: 'US',
    sector: 'Banking & Financials',
    price: 548.0,
    change24hPercent: 1.1,
    currency: 'USD',
    annualDividendPerShare: 12.0,
    dividendYieldPercent: 2.19,
    thesis: 'Premier global investment banking, M&A advisory, and wealth management institution',
  },
  {
    ticker: 'V',
    companyName: 'Visa Inc.',
    market: 'US',
    sector: 'Banking & Financials',
    price: 308.5,
    change24hPercent: 0.65,
    currency: 'USD',
    annualDividendPerShare: 2.36,
    dividendYieldPercent: 0.77,
    thesis: 'Global digital payments tollbooth with 65%+ operating margins and steady buybacks',
  },
  {
    ticker: 'BRK-B',
    companyName: 'Berkshire Hathaway',
    market: 'US',
    sector: 'Banking & Financials',
    price: 456.2,
    change24hPercent: 0.45,
    currency: 'USD',
    annualDividendPerShare: 0,
    dividendYieldPercent: 0,
    thesis: 'Fortress insurance, banking, rail & energy conglomerate with $300B+ cash reserve',
  },

  // 5. Consumer & Retail
  {
    ticker: 'COST',
    companyName: 'Costco Wholesale',
    market: 'US',
    sector: 'Consumer & Retail',
    price: 912.0,
    change24hPercent: 0.6,
    currency: 'USD',
    annualDividendPerShare: 4.64,
    dividendYieldPercent: 0.51,
    thesis: 'Membership-driven retail moat with industry-leading renewal rates',
  },
  {
    ticker: 'KO',
    companyName: 'The Coca-Cola Company',
    market: 'US',
    sector: 'Consumer & Retail',
    price: 65.2,
    change24hPercent: 0.31,
    currency: 'USD',
    annualDividendPerShare: 1.94,
    dividendYieldPercent: 2.98,
    thesis: '62+ consecutive years of dividend increases with global pricing power',
  },
  {
    ticker: 'WMT',
    companyName: 'Walmart Inc.',
    market: 'US',
    sector: 'Consumer & Retail',
    price: 84.5,
    change24hPercent: 0.74,
    currency: 'USD',
    annualDividendPerShare: 0.83,
    dividendYieldPercent: 0.98,
    thesis: 'Omnichannel grocery & retail giant with fast-growing e-commerce and ad revenue',
  },

  // 6. Healthcare & Biotech
  {
    ticker: 'LLY',
    companyName: 'Eli Lilly & Company',
    market: 'US',
    sector: 'Healthcare & Biotech',
    price: 815.0,
    change24hPercent: 1.25,
    currency: 'USD',
    annualDividendPerShare: 5.2,
    dividendYieldPercent: 0.64,
    thesis: 'Global biopharma leader in metabolic health (GLP-1), oncology, and immunology',
  },
  {
    ticker: 'JNJ',
    companyName: 'Johnson & Johnson',
    market: 'US',
    sector: 'Healthcare & Biotech',
    price: 156.4,
    change24hPercent: 0.35,
    currency: 'USD',
    annualDividendPerShare: 4.96,
    dividendYieldPercent: 3.17,
    thesis: 'AAA-rated Dividend King across innovative medicine and MedTech surgical devices',
  },

  // 7. Energy, Utilities & Real Estate
  {
    ticker: 'O',
    companyName: 'Realty Income Corporation',
    market: 'US',
    sector: 'Energy, Utilities & Real Estate',
    price: 58.4,
    change24hPercent: 0.42,
    currency: 'USD',
    annualDividendPerShare: 3.16,
    dividendYieldPercent: 5.41,
    thesis: 'Monthly dividend company backed by 15,000+ triple-net commercial properties',
  },
  {
    ticker: 'XOM',
    companyName: 'Exxon Mobil Corporation',
    market: 'US',
    sector: 'Energy, Utilities & Real Estate',
    price: 118.2,
    change24hPercent: 0.82,
    currency: 'USD',
    annualDividendPerShare: 3.96,
    dividendYieldPercent: 3.35,
    thesis: 'Integrated energy supermajor with low-cost Permian & Guyana production and 40+ yr dividend growth',
  },

  // 8. Core Index & Dividend ETFs
  {
    ticker: 'SPY',
    companyName: 'SPDR S&P 500 ETF Trust',
    market: 'ETF',
    sector: 'Index & Dividend ETFs',
    price: 584.2,
    change24hPercent: 0.72,
    currency: 'USD',
    annualDividendPerShare: 7.12,
    dividendYieldPercent: 1.22,
    thesis: 'World’s most liquid S&P 500 index fund tracking top 500 US large-cap equities',
  },
  {
    ticker: 'VOO',
    companyName: 'Vanguard S&P 500 ETF',
    market: 'ETF',
    sector: 'Index & Dividend ETFs',
    price: 538.4,
    change24hPercent: 0.72,
    currency: 'USD',
    annualDividendPerShare: 6.75,
    dividendYieldPercent: 1.25,
    thesis: 'Ultra-low-cost core exposure to the 500 largest US public companies',
  },
  {
    ticker: 'QQQ',
    companyName: 'Invesco Nasdaq-100 ETF',
    market: 'ETF',
    sector: 'Index & Dividend ETFs',
    price: 504.2,
    change24hPercent: 1.18,
    currency: 'USD',
    annualDividendPerShare: 2.85,
    dividendYieldPercent: 0.57,
    thesis: 'High-conviction index of the top 100 non-financial Nasdaq innovators',
  },
  {
    ticker: 'SCHD',
    companyName: 'Schwab US Dividend Equity ETF',
    market: 'ETF',
    sector: 'Index & Dividend ETFs',
    price: 28.9,
    change24hPercent: 0.38,
    currency: 'USD',
    annualDividendPerShare: 1.02,
    dividendYieldPercent: 3.53,
    thesis: '100 high-cash-flow US dividend payers with 10+ years of consecutive payouts',
  },
  {
    ticker: 'VTI',
    companyName: 'Vanguard Total Stock Market ETF',
    market: 'ETF',
    sector: 'Index & Dividend ETFs',
    price: 291.6,
    change24hPercent: 0.68,
    currency: 'USD',
    annualDividendPerShare: 3.68,
    dividendYieldPercent: 1.26,
    thesis: 'Complete US equity market coverage across large, mid, and small-cap stocks',
  },

  // Casablanca Stock Exchange (BVC Morocco)
  {
    ticker: 'ATW',
    companyName: 'Attijariwafa Bank',
    market: 'BVC',
    sector: 'Banking & Financials',
    price: 545.0,
    change24hPercent: 0.95,
    currency: 'MAD',
    annualDividendPerShare: 19.5,
    dividendYieldPercent: 3.58,
    thesis: 'Leading pan-African banking group and blue-chip Casablanca dividend anchor',
  },
  {
    ticker: 'IAM',
    companyName: 'Maroc Telecom (Itissalat Al-Maghrib)',
    market: 'BVC',
    sector: 'Energy, Utilities & Real Estate',
    price: 96.5,
    change24hPercent: 0.42,
    currency: 'MAD',
    annualDividendPerShare: 4.2,
    dividendYieldPercent: 4.35,
    thesis: 'High-yield telecommunications operator across Morocco and West Africa',
  },
  {
    ticker: 'BCP',
    companyName: 'Banque Centrale Populaire',
    market: 'BVC',
    sector: 'Banking & Financials',
    price: 302.0,
    change24hPercent: 0.65,
    currency: 'MAD',
    annualDividendPerShare: 11.5,
    dividendYieldPercent: 3.81,
    thesis: 'Core Moroccan retail and cooperative banking institution',
  },
  {
    ticker: 'TGCC',
    companyName: 'TGCC Construction & Mechanics',
    market: 'BVC',
    sector: 'Mechanics, Automotive & Industrials',
    price: 415.0,
    change24hPercent: 1.85,
    currency: 'MAD',
    annualDividendPerShare: 9.5,
    dividendYieldPercent: 2.29,
    thesis: 'Direct beneficiary of Morocco 2030 stadium, hospitality, and heavy infrastructure buildout',
  },
  {
    ticker: 'AKD',
    companyName: 'Akdital Healthcare Group',
    market: 'BVC',
    sector: 'Healthcare & Biotech',
    price: 1020.0,
    change24hPercent: 1.5,
    currency: 'MAD',
    annualDividendPerShare: 12.0,
    dividendYieldPercent: 1.18,
    thesis: 'Fast-expanding private clinic and hospital network across Moroccan cities',
  },
  {
    ticker: 'LHM',
    companyName: 'LafargeHolcim Maroc',
    market: 'BVC',
    sector: 'Mechanics, Automotive & Industrials',
    price: 1890.0,
    change24hPercent: 0.35,
    currency: 'MAD',
    annualDividendPerShare: 66.0,
    dividendYieldPercent: 3.49,
    thesis: 'Dominant industrial cement and construction materials supplier with steady cash dividends',
  },
  {
    ticker: 'TQM',
    companyName: 'Taqa Morocco',
    market: 'BVC',
    sector: 'Energy, Utilities & Real Estate',
    price: 1340.0,
    change24hPercent: 0.55,
    currency: 'MAD',
    annualDividendPerShare: 48.0,
    dividendYieldPercent: 3.58,
    thesis: 'Predictable utility cash flows and consistent dividend distribution',
  },
  {
    ticker: 'MNG',
    companyName: 'Managem Mining',
    market: 'BVC',
    sector: 'Energy, Utilities & Real Estate',
    price: 2580.0,
    change24hPercent: 1.75,
    currency: 'MAD',
    annualDividendPerShare: 40.0,
    dividendYieldPercent: 1.55,
    thesis: 'Gold, copper, silver, and critical battery metals producer across Africa',
  },
];

const COMMON_BINANCE_STOCK_TICKERS = [
  'TSLA',
  'NVDA',
  'AAPL',
  'MSFT',
  'AMZN',
  'GOOGL',
  'META',
  'SPY',
  'QQQ',
  'VOO',
  'SCHD',
  'COIN',
  'MSTR',
  'AMD',
  'AVGO',
  'PLTR',
  'TSM',
  'NFLX',
  'CAT',
  'DE',
  'GE',
  'HON',
  'JPM',
  'BAC',
  'GS',
  'V',
  'BRK-B',
  'COST',
  'KO',
  'WMT',
  'LLY',
  'JNJ',
  'O',
  'XOM',
  'ORCL',
  'USAR',
  'MP',
  'BA',
  'LMT',
];

let cachedRates = {
  USD_TO_MAD: 9.95,
  EUR_TO_MAD: 10.82,
  USD_TO_EUR: 0.92,
  lastFetched: 0,
};

const quoteCache: Record<
  string,
  {
    price: number;
    change24hPercent: number;
    currency: string;
    companyName?: string;
    sector?: string;
    industry?: string;
    dividendYieldPercent?: number;
    annualDividendPerShare?: number;
    source?: 'yahoo_live' | 'catalog_reference' | 'yahoo_meta';
    lastUpdated: number;
  }
> = {};

export class InvestmentService {
  async getExchangeRates(fastMode = false): Promise<{ USD_TO_MAD: number; EUR_TO_MAD: number; USD_TO_EUR: number }> {
    const now = Date.now();
    if (now - cachedRates.lastFetched < 5 * 60 * 1000) {
      return {
        USD_TO_MAD: cachedRates.USD_TO_MAD,
        EUR_TO_MAD: cachedRates.EUR_TO_MAD,
        USD_TO_EUR: cachedRates.USD_TO_EUR,
      };
    }

    if (fastMode) {
      void this.getExchangeRates(false).catch(() => {});
      return {
        USD_TO_MAD: cachedRates.USD_TO_MAD,
        EUR_TO_MAD: cachedRates.EUR_TO_MAD,
        USD_TO_EUR: cachedRates.USD_TO_EUR,
      };
    }

    try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD', {
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.rates) {
          const mad = parseFloat(data.rates.MAD) || 9.95;
          const eur = parseFloat(data.rates.EUR) || 0.92;
          cachedRates = {
            USD_TO_MAD: Math.round(mad * 1000) / 1000,
            EUR_TO_MAD: Math.round((mad / eur) * 1000) / 1000,
            USD_TO_EUR: Math.round(eur * 1000) / 1000,
            lastFetched: now,
          };
        }
      }
    } catch {
      // Keep fallback rates
    }

    return {
      USD_TO_MAD: cachedRates.USD_TO_MAD,
      EUR_TO_MAD: cachedRates.EUR_TO_MAD,
      USD_TO_EUR: cachedRates.USD_TO_EUR,
    };
  }

  toMad(amount: number, currency: string, rates: { USD_TO_MAD: number; EUR_TO_MAD: number }): number {
    const c = (currency || 'USD').toUpperCase();
    if (c === 'MAD') return amount;
    if (c === 'EUR') return amount * rates.EUR_TO_MAD;
    return amount * rates.USD_TO_MAD;
  }

  rateForCurrency(currency: string, rates: { USD_TO_MAD: number; EUR_TO_MAD: number }): number {
    const c = (currency || 'USD').toUpperCase();
    if (c === 'MAD') return 1;
    if (c === 'EUR') return rates.EUR_TO_MAD;
    return rates.USD_TO_MAD;
  }

  /**
   * Fetch live stock prices from Yahoo Finance for non-BVC tickers, with instant catalog fallback
   */
  async fetchLiveStockQuotes(
    tickers: string[],
    forceRefresh = false,
    fastMode = false
  ): Promise<ExternalStockQuoteMap> {
    const result: ExternalStockQuoteMap = {};
    if (!tickers || tickers.length === 0) return result;

    const uniqueTickers = Array.from(
      new Set(
        tickers
          .map((t) => normalizeStockTicker(t) || t.trim().toUpperCase())
          .filter(Boolean)
      )
    );
    const now = Date.now();
    const uncachedTickersForBackground: string[] = [];

    await Promise.all(
      uniqueTickers.map(async (ticker) => {
        const cached = quoteCache[ticker];
        if (!forceRefresh && cached && (now - cached.lastUpdated < 120 * 1000 || fastMode)) {
          result[ticker] = {
            price: cached.price,
            change24hPercent: cached.change24hPercent,
            currency: cached.currency,
            companyName: cached.companyName,
            sector: cached.sector,
            industry: cached.industry,
            dividendYieldPercent: cached.dividendYieldPercent,
            annualDividendPerShare: cached.annualDividendPerShare,
            source: cached.source,
          };
          if (fastMode && now - cached.lastUpdated >= 120 * 1000) {
            uncachedTickersForBackground.push(ticker);
          }
          return;
        }

        const catalogItem = CURATED_STOCK_CATALOG.find((c) => c.ticker === ticker);
        if (catalogItem && catalogItem.market === 'BVC') {
          quoteCache[ticker] = {
            price: catalogItem.price,
            change24hPercent: catalogItem.change24hPercent,
            currency: 'MAD',
            companyName: catalogItem.companyName,
            sector: catalogItem.sector,
            dividendYieldPercent: catalogItem.dividendYieldPercent,
            annualDividendPerShare: catalogItem.annualDividendPerShare,
            source: 'catalog_reference',
            lastUpdated: now,
          };
          result[ticker] = quoteCache[ticker];
          return;
        }

        if (fastMode) {
          uncachedTickersForBackground.push(ticker);
          if (catalogItem) {
            result[ticker] = {
              price: catalogItem.price,
              change24hPercent: catalogItem.change24hPercent,
              currency: catalogItem.currency,
              companyName: catalogItem.companyName,
              sector: catalogItem.sector,
              dividendYieldPercent: catalogItem.dividendYieldPercent,
              annualDividendPerShare: catalogItem.annualDividendPerShare,
              source: 'catalog_reference',
            };
          }
          return;
        }

        let yahooSector: string | undefined = catalogItem?.sector || TICKER_TO_STOCK_SECTOR[ticker];
        let yahooIndustry: string | undefined;
        let yahooSearchName: string | undefined;

        // If ticker is not in our local 1,400+ dictionary, query Yahoo Finance search metadata for live sector & industry
        if (!yahooSector) {
          try {
            const searchUrl = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(ticker)}&quotesCount=4&newsCount=0`;
            const sRes = await fetch(searchUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
              signal: AbortSignal.timeout(2500),
            });
            if (sRes.ok) {
              const sData = await sRes.json();
              const quotes = Array.isArray(sData?.quotes) ? sData.quotes : [];
              const exact =
                quotes.find((q: any) => String(q.symbol || '').toUpperCase() === ticker) || quotes[0];
              if (exact) {
                yahooSector = exact.sectorDisp || exact.sector || undefined;
                yahooIndustry = exact.industryDisp || exact.industry || undefined;
                yahooSearchName = exact.longname || exact.shortname || undefined;
              }
            }
          } catch {
            // Ignore search metadata timeout
          }
        }

        try {
          const yhUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=5d`;
          const res = await fetch(yhUrl, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            signal: AbortSignal.timeout(3000),
          });
          if (res.ok) {
            const ydata = await res.json();
            const meta = ydata?.chart?.result?.[0]?.meta;
            if (meta && meta.regularMarketPrice) {
              const price = parseFloat(meta.regularMarketPrice) || 0;
              const prev = parseFloat(meta.previousClose || meta.chartPreviousClose) || price;
              const change24hPercent = prev > 0 ? ((price - prev) / prev) * 100 : 0;
              const currency = (meta.currency || catalogItem?.currency || 'USD').toUpperCase();
              const companyName = resolveCanonicalCompanyName(
                ticker,
                meta.longName || meta.shortName || yahooSearchName || catalogItem?.companyName || ticker
              );
              const resolvedSector = resolveStockSectorCategory({
                ticker,
                existingSector: `${yahooSector || ''} ${yahooIndustry || ''}`.trim() || catalogItem?.sector,
                companyName,
                market: 'US',
              });

              quoteCache[ticker] = {
                price: Math.round(price * 100) / 100,
                change24hPercent: Math.round(change24hPercent * 100) / 100,
                currency,
                companyName,
                sector: resolvedSector,
                industry: yahooIndustry,
                dividendYieldPercent: catalogItem?.dividendYieldPercent || 0,
                annualDividendPerShare: catalogItem?.annualDividendPerShare || 0,
                source: 'yahoo_live',
                lastUpdated: now,
              };
              result[ticker] = quoteCache[ticker];
              return;
            }
          }
        } catch {
          // Ignore network timeout and use catalog fallback if available
        }

        if (catalogItem) {
          quoteCache[ticker] = {
            price: catalogItem.price,
            change24hPercent: catalogItem.change24hPercent,
            currency: catalogItem.currency,
            companyName: catalogItem.companyName,
            sector: catalogItem.sector,
            dividendYieldPercent: catalogItem.dividendYieldPercent,
            annualDividendPerShare: catalogItem.annualDividendPerShare,
            source: 'catalog_reference',
            lastUpdated: now,
          };
          result[ticker] = quoteCache[ticker];
        } else if (yahooSearchName || yahooSector) {
          const companyName = resolveCanonicalCompanyName(ticker, yahooSearchName || ticker);
          const resolvedSector = resolveStockSectorCategory({
            ticker,
            existingSector: `${yahooSector || ''} ${yahooIndustry || ''}`.trim(),
            companyName,
            market: 'US',
          });
          quoteCache[ticker] = {
            price: 0,
            change24hPercent: 0,
            currency: 'USD',
            companyName,
            sector: resolvedSector,
            industry: yahooIndustry,
            dividendYieldPercent: 0,
            annualDividendPerShare: 0,
            source: 'yahoo_meta',
            lastUpdated: now,
          };
          result[ticker] = quoteCache[ticker];
        }
      })
    );

    if (fastMode && uncachedTickersForBackground.length > 0) {
      void this.fetchLiveStockQuotes(uncachedTickersForBackground, false, false).catch(() => {});
    }

    return result;
  }

  /**
   * Search curated catalog + live Yahoo Finance stocks
   */
  async searchStocks(query: string): Promise<StockCatalogItem[]> {
    const q = (query || '').trim();
    const rates = await this.getExchangeRates();

    if (!q) {
      return CURATED_STOCK_CATALOG.map((item) => ({
        ...item,
        priceInMad: Math.round(this.toMad(item.price, item.currency, rates) * 100) / 100,
      }));
    }

    const qUpper = q.toUpperCase();
    const localMatches = CURATED_STOCK_CATALOG.filter(
      (item) =>
        item.ticker.toUpperCase().includes(qUpper) ||
        item.companyName.toUpperCase().includes(qUpper) ||
        item.sector.toUpperCase().includes(qUpper)
    ).map((item) => ({
      ...item,
      priceInMad: Math.round(this.toMad(item.price, item.currency, rates) * 100) / 100,
    }));

    try {
      const searchUrl = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`;
      const res = await fetch(searchUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        signal: AbortSignal.timeout(3500),
      });

      if (res.ok) {
        const data = await res.json();
        const quotes = Array.isArray(data?.quotes) ? data.quotes : [];
        const equityQuotes = quotes.filter(
          (item: any) =>
            item.symbol &&
            (item.quoteType === 'EQUITY' || item.quoteType === 'ETF') &&
            !localMatches.some((m) => m.ticker === item.symbol.toUpperCase())
        );

        const symbolsToFetch = equityQuotes.slice(0, 6).map((item: any) => String(item.symbol).toUpperCase());
        const liveMap = await this.fetchLiveStockQuotes(symbolsToFetch);

        for (const eq of equityQuotes.slice(0, 6)) {
          const sym = String(eq.symbol).toUpperCase();
          const live = liveMap[sym];
          const price = live?.price || 0;
          const currency = (live?.currency || 'USD') as 'USD' | 'MAD' | 'EUR';
          const market: StockMarketType = eq.quoteType === 'ETF' ? 'ETF' : 'US';

          const cleanSym = normalizeStockTicker(sym) || sym;
          const resolvedName = resolveCanonicalCompanyName(
            cleanSym,
            eq.longname || eq.shortname || live?.companyName || sym
          );
          const resolvedSector = resolveStockSectorCategory({
            ticker: cleanSym,
            existingSector: eq.sector || eq.industry,
            companyName: resolvedName,
            market,
          });

          localMatches.push({
            ticker: cleanSym,
            companyName: resolvedName,
            market,
            sector: resolvedSector,
            price,
            change24hPercent: live?.change24hPercent || 0,
            currency,
            priceInMad: Math.round(this.toMad(price, currency, rates) * 100) / 100,
            annualDividendPerShare: 0,
            dividendYieldPercent: 0,
            thesis: `${eq.exchDisp || eq.exchange || 'Global'} listed ${eq.quoteType === 'ETF' ? 'ETF' : 'equity'} (${resolvedSector})`,
          });
        }
      }
    } catch {
      // Return local matches if Yahoo search fails
    }

    return localMatches;
  }

  /**
   * Complete, deeply integrated Binance Spot/Funding/Earn + Stock Intelligence + Capital Reconciliation payload
   */
  async getInvestmentsData(
    userId: string,
    options?: {
      forceRefresh?: boolean;
      fastMode?: boolean;
      preloaded?: {
        dbUser?: any;
        kpis?: any;
        subscriptions?: any[];
        transactions?: any[];
      };
    }
  ) {
    const pre = options?.preloaded;
    const isFastMode = Boolean(options?.fastMode) && !options?.forceRefresh;
    const [
      rawPositions,
      rawOrders,
      rawWallets,
      storedSnapshots,
      rawFundingReceipts,
      rates,
      dbUser,
      subscriptions,
      allTransactions,
    ] = await Promise.all([
      investmentRepository.findAllPositionsByUserId(userId),
      investmentRepository.findAllOrdersByUserId(userId),
      walletRepository.findAllByUserId(userId),
      investmentRepository.findSnapshotsByUserId(userId, 180),
      investmentRepository.findFundingReceiptsByUserId(userId),
      this.getExchangeRates(isFastMode),
      pre?.dbUser ? Promise.resolve(pre.dbUser) : userRepository.findById(userId),
      pre?.subscriptions ? Promise.resolve(pre.subscriptions) : subscriptionRepository.findAllByUserId(userId),
      pre?.transactions ? Promise.resolve(pre.transactions) : transactionRepository.findAllByUserId(userId),
    ]);

    const allowServerBinance = dbUser?.role === 'owner';

    // Fetch live quotes for manual user positions (and Binance tokenized stock list only for owner accounts)
    const userTickers = rawPositions.map((p) => normalizeStockTicker(p.ticker) || p.ticker);
    const allLookupTickers = Array.from(
      new Set(allowServerBinance ? [...userTickers, ...COMMON_BINANCE_STOCK_TICKERS] : userTickers)
    );
    const liveQuotes = await this.fetchLiveStockQuotes(
      allLookupTickers,
      options?.forceRefresh,
      isFastMode
    );

    // Compute TrueSpend Buying Power from KPIs, Wallets, and Category Budgets
    let safeToSpendMad = 0;
    let investmentWalletBalanceMad = 0;
    let monthlyIncomeMad = 0;
    let monthlyInvestmentBudgetMad = 0;
    let investedThisCycleMad = 0;
    let emergencyBufferIntact = true;
    let emergencyDeficitMad = 0;
    let daysUntilPayday = 0;
    let monthlyLivingExpensesMad = 3500;
    let pendingPayablesMad = 0;
    let fixedObligationsMad = 0;
    let variableSpendPaceMad = 0;
    let kpiAccounts: any[] = [];

    if (dbUser) {
      try {
        const kpis = pre?.kpis ?? (await kpiService.getKpisForUser(dbUser));
        kpiAccounts = kpis.accounts || [];
        safeToSpendMad = Math.max(0, round2(kpis.safeToSpend || 0));
        investmentWalletBalanceMad = Math.max(0, round2(kpis.investmentReserve || 0));
        monthlyIncomeMad =
          kpis.currentFinancialAmount && kpis.currentFinancialAmount > 0
            ? kpis.currentFinancialAmount
            : kpis.monthlyIncome || kpis.salary || 0;
        monthlyInvestmentBudgetMad = round2((kpis as any).totalInvestmentBudget || 0);
        investedThisCycleMad = round2((kpis as any).monthlyInvestmentFunded || 0);
        daysUntilPayday = kpis.daysUntilPayday || 0;
        pendingPayablesMad = round2(kpis.pendingPayables || 0);

        emergencyDeficitMad = (kpis.safeToSpend || 0) < 0 ? Math.abs(round2(kpis.safeToSpend || 0)) : 0;
        emergencyBufferIntact = emergencyDeficitMad <= 0;

        fixedObligationsMad = round2((kpis as any).totalFixedBudget || kpis.monthlyFixedExpenses || 0);
        variableSpendPaceMad = round2((kpis as any).totalVariableBudget || kpis.monthlyVariableExpenses || 0);
        const computedLiving = fixedObligationsMad + variableSpendPaceMad;
        if (computedLiving > 500) {
          monthlyLivingExpensesMad = computedLiving;
        }
      } catch (err) {
        console.warn('[InvestmentService] KPI sync notice:', (err as any)?.message);
      }
    }

    const kpiBalanceByWalletId = new Map<string, number>();
    for (const acc of kpiAccounts) {
      kpiBalanceByWalletId.set(acc.id, Number(acc.balance) || 0);
    }

    const invAccounts = rawWallets.filter((w) => w.type === 'Investment');
    const linkedBinanceWallet =
      invAccounts.find((w) => w.name.toLowerCase().includes('binance')) ||
      invAccounts.find((w) => w.name.toLowerCase().includes('crypto')) ||
      invAccounts[0] ||
      null;
    const linkedWalletRecordedMad = linkedBinanceWallet
      ? kpiBalanceByWalletId.get(linkedBinanceWallet.id) ?? (parseFloat(linkedBinanceWallet.initialBalance || '0') || 0)
      : 0;
    const linkedWalletNetCapitalMad = linkedBinanceWallet
      ? this.computeWalletNetCapitalMad(linkedBinanceWallet, allTransactions)
      : 0;

    // Fetch live read-only Binance overview strictly for explicitly authorized owner account
    const binanceOverview = await binanceService.getAccountOverview(rates, {
      forceRefresh: options?.forceRefresh,
      fastMode: isFastMode,
      linkedWallet: linkedBinanceWallet
        ? {
            id: linkedBinanceWallet.id,
            name: linkedBinanceWallet.name,
            balanceMad: linkedWalletRecordedMad,
          }
        : null,
      externalStockQuotes: liveQuotes,
      initialCapitalMad: Math.max(0, linkedWalletNetCapitalMad),
      allowServerCredentials: allowServerBinance,
    });

    // Aggregate actual logged order fees per position so explicit $0 fees stay $0 instead of inventing estimates
    const recordedFeesMadByPosition = new Map<string, number>();
    const hasLoggedBuyOrderByPosition = new Set<string>();
    const recordedBuyFeesNativeByPosition = new Map<string, number>();
    const recordedBoughtSharesByPosition = new Map<string, number>();
    for (const ord of rawOrders) {
      const feeNative = Math.max(0, parseFloat(String((ord as any).feeNative || '0')) || 0);
      const taxNative = Math.max(0, parseFloat(String((ord as any).taxNative || '0')) || 0);
      const totalFeeNative = feeNative + taxNative;
      if (ord.action === 'BUY') {
        hasLoggedBuyOrderByPosition.add(ord.positionId);
        const sh = Math.max(0, parseFloat(String(ord.shares || '0')) || 0);
        if (sh > 0) {
          recordedBoughtSharesByPosition.set(
            ord.positionId,
            (recordedBoughtSharesByPosition.get(ord.positionId) || 0) + sh
          );
        }
        if (totalFeeNative > 0) {
          recordedBuyFeesNativeByPosition.set(
            ord.positionId,
            (recordedBuyFeesNativeByPosition.get(ord.positionId) || 0) + totalFeeNative
          );
        }
      }
      if (totalFeeNative <= 0) continue;
      const fx = parseFloat(ord.exchangeRateUsed || '0') || this.rateForCurrency(ord.currency || 'USD', rates);
      recordedFeesMadByPosition.set(
        ord.positionId,
        (recordedFeesMadByPosition.get(ord.positionId) || 0) + totalFeeNative * fx
      );
    }

    const remainingInvestmentBudgetMad =
      monthlyInvestmentBudgetMad > 0
        ? Math.max(0, round2(monthlyInvestmentBudgetMad - investedThisCycleMad))
        : 0;

    const safeSurplusFromChecking =
      monthlyInvestmentBudgetMad > 0
        ? Math.min(remainingInvestmentBudgetMad, safeToSpendMad)
        : round2(safeToSpendMad * 0.5);

    // Non-Binance brokerage cash + Binance stablecoin reserve for preliminary affordability hints
    const binanceWalletIdIfConnected =
      binanceOverview.connected && linkedBinanceWallet ? linkedBinanceWallet.id : null;
    const nonBinanceCashForHint = invAccounts
      .filter((w) => w.id !== binanceWalletIdIfConnected)
      .reduce((s, w) => s + Math.max(0, kpiBalanceByWalletId.get(w.id) ?? (parseFloat(w.initialBalance || '0') || 0)), 0);
    const liveCashHintMad =
      nonBinanceCashForHint + (binanceOverview.connected ? Math.max(0, binanceOverview.stablecoinReserveMad || 0) : 0);

    const deployableSurplusMad = Math.max(0, round2(liveCashHintMad + safeSurplusFromChecking));
    const deployableSurplusUsd = round2(deployableSurplusMad / rates.USD_TO_MAD);

    let guidanceText = '';
    if (!emergencyBufferIntact) {
      guidanceText = `Your emergency buffer is ${emergencyDeficitMad.toLocaleString()} MAD below target. Consider topping up your Savings wallet before allocating new capital.`;
    } else if (deployableSurplusMad > 0) {
      guidanceText =
        monthlyInvestmentBudgetMad > 0
          ? `${liveCashHintMad.toLocaleString()} MAD is sitting as live brokerage cash, plus ${safeSurplusFromChecking.toLocaleString()} MAD within this cycle's investment budget without touching your daily allowance.`
          : `${liveCashHintMad.toLocaleString()} MAD is ready in brokerage cash, plus ${safeSurplusFromChecking.toLocaleString()} MAD in safe bank capacity without touching your daily allowance.`;
    } else {
      guidanceText = `Your checking cash is reserved for this cycle's expenses. Next payday is in ${daysUntilPayday} days.`;
    }

    // Process manual logged positions with honest price freshness, recorded fees, and trade plan levels
    let annualPassiveIncomeMad = 0;
    let manualFeesPaidMad = 0;
    let manualEstimatedExitFeesMad = 0;
    let manualPortfolioValueMad = 0;
    let manualCostBasisMad = 0;
    const totalAccruedDividendsMad = 0;
    const nowMs = Date.now();

    const positionMapById = new Map(rawPositions.map((p) => [p.id, p]));

    const enrichedManual: StockPosition[] = rawPositions.map((pos) => {
      const rawTicker = pos.ticker.toUpperCase();
      const ticker = normalizeStockTicker(rawTicker) || rawTicker;
      const live = liveQuotes[ticker] || liveQuotes[rawTicker];
      const cacheEntry = quoteCache[ticker] || quoteCache[rawTicker];
      const isTrueLiveQuote = Boolean(live?.price && cacheEntry?.source === 'yahoo_live');
      const catalogItem = CURATED_STOCK_CATALOG.find(
        (c) => c.ticker === ticker || c.ticker === rawTicker
      );

      const sharesNum = Math.max(0, parseFloat(pos.shares || '0') || 0);
      const avgCostNum = Math.max(0, parseFloat(pos.avgCostPerShare || '0') || 0);
      const storedPriceNum = Math.max(0, parseFloat(pos.currentPrice || '0') || 0);

      // Respect explicit manual prices when only a static catalog reference quote is available (e.g. BVC stocks or offline)
      let currentPriceNum = storedPriceNum;
      let freshnessState: PriceFreshnessState = 'MANUAL';
      let resolvedDataSource = pos.dataSource || 'manual';

      if (isTrueLiveQuote && live && live.price > 0) {
        currentPriceNum = live.price;
        freshnessState = 'LIVE';
        resolvedDataSource = 'yahoo_live';
      } else if (pos.dataSource === 'manual' && storedPriceNum > 0) {
        currentPriceNum = storedPriceNum;
        freshnessState = 'MANUAL';
        resolvedDataSource = 'manual';
      } else if (storedPriceNum > 0) {
        currentPriceNum = storedPriceNum;
        freshnessState = cacheEntry?.source === 'catalog_reference' ? 'ESTIMATED' : 'MANUAL';
      } else if (live?.price && live.price > 0) {
        currentPriceNum = live.price;
        freshnessState = 'ESTIMATED';
        resolvedDataSource = 'catalog_reference';
      } else if (catalogItem?.price) {
        currentPriceNum = catalogItem.price;
        freshnessState = 'ESTIMATED';
        resolvedDataSource = 'catalog_reference';
      } else {
        currentPriceNum = avgCostNum;
        freshnessState = 'MANUAL';
      }

      const change24hPercent =
        isTrueLiveQuote && live
          ? live.change24hPercent
          : catalogItem && freshnessState === 'ESTIMATED'
          ? catalogItem.change24hPercent
          : 0;

      const currency = (pos.currency || live?.currency || catalogItem?.currency || 'USD').toUpperCase();
      const costBasisNative = sharesNum * avgCostNum;
      const marketValueNative = sharesNum * currentPriceNum;
      const unrealizedPnlNative = marketValueNative - costBasisNative;
      const unrealizedPnlPercent =
        costBasisNative > 0 ? (unrealizedPnlNative / costBasisNative) * 100 : 0;

      const costBasisMad = this.toMad(costBasisNative, currency, rates);
      const marketValueMad = this.toMad(marketValueNative, currency, rates);
      const unrealizedPnlMad = marketValueMad - costBasisMad;
      const costBasisUsd = costBasisMad / rates.USD_TO_MAD;
      const marketValueUsd = marketValueMad / rates.USD_TO_MAD;
      const unrealizedPnlUsd = unrealizedPnlMad / rates.USD_TO_MAD;

      // Broker fee rate: BVC Morocco ~0.35%, US/ETF ~0.10% (preserve exact recorded $0 fees when BUY orders are logged)
      const feeRate = pos.market === 'BVC' ? 0.0035 : 0.001;
      const recordedFee = recordedFeesMadByPosition.get(pos.id) || 0;
      const hasLoggedBuy = hasLoggedBuyOrderByPosition.has(pos.id);
      const feesPaidMad = hasLoggedBuy
        ? recordedFee
        : recordedFee > 0
        ? recordedFee
        : costBasisMad * feeRate;
      const feesPaidUsd = feesPaidMad / rates.USD_TO_MAD;
      const estimatedExitFeeMad = marketValueMad * feeRate;
      const estimatedExitFeeUsd = estimatedExitFeeMad / rates.USD_TO_MAD;
      const totalFeeLossMad = feesPaidMad + estimatedExitFeeMad;
      const totalFeeLossUsd = totalFeeLossMad / rates.USD_TO_MAD;
      const feeDragPercent = costBasisMad > 0 ? (totalFeeLossMad / costBasisMad) * 100 : 0;

      const netPnlAfterFeesMad = unrealizedPnlMad - totalFeeLossMad;
      const netPnlAfterFeesUsd = netPnlAfterFeesMad / rates.USD_TO_MAD;
      const netPnlAfterFeesPercent =
        costBasisMad > 0 ? (netPnlAfterFeesMad / costBasisMad) * 100 : 0;

      const recordedBuyFeeNative = recordedBuyFeesNativeByPosition.get(pos.id) || 0;
      const recordedBoughtShares = recordedBoughtSharesByPosition.get(pos.id) || 0;
      const entryFeePerShareNative = hasLoggedBuy
        ? recordedBoughtShares > 0
          ? recordedBuyFeeNative / recordedBoughtShares
          : 0
        : avgCostNum * feeRate;
      const breakevenPriceNative =
        avgCostNum > 0 ? (avgCostNum + entryFeePerShareNative) / (1 - feeRate) : currentPriceNum;
      const breakevenPriceMad = this.toMad(breakevenPriceNative, currency, rates);
      const breakevenPriceUsd = breakevenPriceMad / rates.USD_TO_MAD;
      const distanceToBreakevenPercent =
        currentPriceNum > 0
          ? ((breakevenPriceNative - currentPriceNum) / currentPriceNum) * 100
          : 0;

      const divPerShare =
        parseFloat(pos.annualDividendPerShare || '0') ||
        catalogItem?.annualDividendPerShare ||
        0;
      const annualDividendNative = sharesNum * divPerShare;
      const annualDividendMad = this.toMad(annualDividendNative, currency, rates);
      const dividendYieldPercent =
        currentPriceNum > 0
          ? (divPerShare / currentPriceNum) * 100
          : catalogItem?.dividendYieldPercent || 0;
      const yieldOnCostPercent =
        avgCostNum > 0 ? (divPerShare / avgCostNum) * 100 : dividendYieldPercent;

      const createdAtMs = new Date(pos.createdAt || nowMs).getTime() || nowMs;
      const holdingDays = Math.max(1, Math.floor((nowMs - createdAtMs) / (1000 * 60 * 60 * 24)));
      // Only actual collected dividends (via orders/events) count toward earned returns; never fabricate accrued payout
      const accruedDividendMad = 0;
      const accruedDividendUsd = 0;

      const totalReturnWithDividendMad = netPnlAfterFeesMad;
      const totalReturnWithDividendUsd = totalReturnWithDividendMad / rates.USD_TO_MAD;
      const totalReturnPercent =
        costBasisMad > 0 ? (totalReturnWithDividendMad / costBasisMad) * 100 : 0;

      // 5-Year DRIP projection (assuming 8% annual capital appreciation + reinvested dividend yield)
      const annualCompoundRate = 0.08 + dividendYieldPercent / 100;
      const drip5YearProjectedValueMad = marketValueMad * Math.pow(1 + annualCompoundRate, 5);
      const drip5YearProjectedIncomeMad =
        drip5YearProjectedValueMad * (dividendYieldPercent / 100);

      const oneShareMad = this.toMad(currentPriceNum, currency, rates);
      const affordableSharesFromSurplus =
        oneShareMad > 0
          ? Math.floor((deployableSurplusMad / oneShareMad) * 100) / 100
          : 0;

      const isWatchlistOnly = Boolean(pos.isWatchlistOnly) || sharesNum <= 0;

      if (!isWatchlistOnly) {
        manualPortfolioValueMad += marketValueMad;
        manualCostBasisMad += costBasisMad;
        annualPassiveIncomeMad += annualDividendMad;
        manualFeesPaidMad += feesPaidMad;
        manualEstimatedExitFeesMad += estimatedExitFeeMad;
      }

      const resolvedMarket = (pos.market || catalogItem?.market || 'US') as StockMarketType;
      const resolvedCompanyName = resolveCanonicalCompanyName(
        ticker,
        pos.companyName || live?.companyName || catalogItem?.companyName
      );
      const assetClass = classifyAssetClass({
        ticker,
        market: resolvedMarket,
        sector: pos.sector || catalogItem?.sector,
      });
      const resolvedSector =
        assetClass === 'STOCK'
          ? resolveStockSectorCategory({
              ticker,
              existingSector: pos.sector || catalogItem?.sector,
              companyName: resolvedCompanyName,
              market: resolvedMarket,
            })
          : pos.sector || catalogItem?.sector || 'Digital Assets';

      // Auto-heal stale legacy database sectors (e.g. 'Technology' or 'Technology & Cloud' on JPMorgan/CAT/etc.)
      if (assetClass === 'STOCK' && (pos.sector !== resolvedSector || pos.companyName !== resolvedCompanyName)) {
        investmentRepository
          .updatePosition(pos.id, userId, {
            sector: resolvedSector,
            companyName: resolvedCompanyName,
          })
          .catch(() => {});
      }

      return {
        ...pos,
        createdAt: pos.createdAt instanceof Date ? pos.createdAt.toISOString() : String(pos.createdAt || new Date().toISOString()),
        updatedAt: pos.updatedAt instanceof Date ? pos.updatedAt.toISOString() : String(pos.updatedAt || new Date().toISOString()),
        ticker,
        companyName: resolvedCompanyName,
        market: resolvedMarket,
        sector: resolvedSector,
        dataSource: resolvedDataSource,
        freshnessState,
        targetPriceNum: pos.targetPrice !== null && pos.targetPrice !== undefined ? Number(pos.targetPrice) : null,
        currentPrice: currentPriceNum.toFixed(2),
        currency,
        annualDividendPerShare: divPerShare.toString(),
        isWatchlistOnly,
        sharesNum,
        avgCostNum,
        currentPriceNum,
        change24hPercent: Math.round(change24hPercent * 100) / 100,
        costBasisNative: Math.round(costBasisNative * 100) / 100,
        marketValueNative: Math.round(marketValueNative * 100) / 100,
        unrealizedPnlNative: Math.round(unrealizedPnlNative * 100) / 100,
        unrealizedPnlPercent: Math.round(unrealizedPnlPercent * 100) / 100,
        costBasisMad: Math.round(costBasisMad * 100) / 100,
        marketValueMad: Math.round(marketValueMad * 100) / 100,
        unrealizedPnlMad: Math.round(unrealizedPnlMad * 100) / 100,
        costBasisUsd: Math.round(costBasisUsd * 100) / 100,
        marketValueUsd: Math.round(marketValueUsd * 100) / 100,
        unrealizedPnlUsd: Math.round(unrealizedPnlUsd * 100) / 100,
        actualWeightPercent: 0,
        annualDividendNative: Math.round(annualDividendNative * 100) / 100,
        annualDividendMad: Math.round(annualDividendMad * 100) / 100,
        dividendYieldPercent: Math.round(dividendYieldPercent * 100) / 100,
        yieldOnCostPercent: Math.round(yieldOnCostPercent * 100) / 100,
        quarterlyDividendMad: Math.round((annualDividendMad / 4) * 100) / 100,
        quarterlyDividendUsd: Math.round((annualDividendMad / 4 / rates.USD_TO_MAD) * 100) / 100,
        monthlyDividendMad: Math.round((annualDividendMad / 12) * 100) / 100,
        accruedDividendMad: Math.round(accruedDividendMad * 100) / 100,
        accruedDividendUsd: Math.round(accruedDividendUsd * 100) / 100,
        feesPaidMad: Math.round(feesPaidMad * 100) / 100,
        feesPaidUsd: Math.round(feesPaidUsd * 1000) / 1000,
        estimatedExitFeeMad: Math.round(estimatedExitFeeMad * 100) / 100,
        estimatedExitFeeUsd: Math.round(estimatedExitFeeUsd * 1000) / 1000,
        totalFeeLossMad: Math.round(totalFeeLossMad * 100) / 100,
        totalFeeLossUsd: Math.round(totalFeeLossUsd * 1000) / 1000,
        feeDragPercent: Math.round(feeDragPercent * 100) / 100,
        netPnlAfterFeesMad: Math.round(netPnlAfterFeesMad * 100) / 100,
        netPnlAfterFeesUsd: Math.round(netPnlAfterFeesUsd * 100) / 100,
        netPnlAfterFeesPercent: Math.round(netPnlAfterFeesPercent * 100) / 100,
        breakevenPriceNative: Math.round(breakevenPriceNative * 100) / 100,
        breakevenPriceMad: Math.round(breakevenPriceMad * 100) / 100,
        breakevenPriceUsd: Math.round(breakevenPriceUsd * 100) / 100,
        distanceToBreakevenPercent: Math.round(distanceToBreakevenPercent * 100) / 100,
        totalReturnWithDividendMad: Math.round(totalReturnWithDividendMad * 100) / 100,
        totalReturnWithDividendUsd: Math.round(totalReturnWithDividendUsd * 100) / 100,
        totalReturnPercent: Math.round(totalReturnPercent * 100) / 100,
        drip5YearProjectedValueMad: Math.round(drip5YearProjectedValueMad * 100) / 100,
        drip5YearProjectedIncomeMad: Math.round(drip5YearProjectedIncomeMad * 100) / 100,
        holdingDays,
        costBasisSource: 'manual',
        affordableSharesFromSurplus,
        source: 'manual' as const,
      };
    });

    // Discover any additional EQ* or Funding stock tickers returned by Binance that weren't in the initial lookup list
    const discoveredBinanceStockTickers = (binanceOverview.balances || [])
      .filter((b) => {
        const cls = classifyAssetClass({
          ticker: b.asset,
          walletType: b.walletType,
          fundingTotal: b.fundingTotal,
          isStablecoinOrFiat: b.isStablecoinOrFiat,
          sector: b.category,
        });
        return b.category === 'Tokenized Stocks & Equities' || cls === 'STOCK';
      })
      .map((b) => normalizeStockTicker(b.asset))
      .filter((t) => Boolean(t) && !liveQuotes[t]);

    if (discoveredBinanceStockTickers.length > 0) {
      const extraQuotes = await this.fetchLiveStockQuotes(discoveredBinanceStockTickers, options?.forceRefresh);
      Object.assign(liveQuotes, extraQuotes);

      // Re-price any unpriced Binance stocks using newly fetched external quotes before deriving positions
      if (binanceOverview.connected) {
        for (const b of binanceOverview.balances || []) {
          if (b.priceUsd > 0 || b.total <= 0) continue;
          const clean = normalizeStockTicker(b.asset) || b.asset;
          const q = extraQuotes[clean] || extraQuotes[b.asset];
          if (!q || !Number.isFinite(q.price) || q.price <= 0) continue;
          const curr = (q.currency || 'USD').toUpperCase();
          if (curr !== 'USD' && curr !== 'EUR' && curr !== 'MAD') continue;
          const toUsd =
            curr === 'MAD'
              ? 1 / rates.USD_TO_MAD
              : curr === 'EUR'
              ? rates.EUR_TO_MAD / rates.USD_TO_MAD
              : 1;
          const pUsd = q.price * toUsd;
          if (pUsd <= 0) continue;
          const valUsd = b.total * pUsd;
          b.priceUsd = Math.round(pUsd * 1e6) / 1e6;
          b.priceMad = Math.round(pUsd * rates.USD_TO_MAD * 1e4) / 1e4;
          b.valueUsd = round2(valUsd);
          b.valueMad = round2(valUsd * rates.USD_TO_MAD);
          b.change24hPercent = Number.isFinite(q.change24hPercent) ? round2(q.change24hPercent) : 0;
          b.priceSource = 'external_stock_quote';
          b.freshnessState = q.source === 'yahoo_live' ? 'LIVE' : 'ESTIMATED';
          binanceOverview.stockEquityUsd = round2((binanceOverview.stockEquityUsd || 0) + valUsd);
          binanceOverview.stockEquityMad = round2(binanceOverview.stockEquityUsd * rates.USD_TO_MAD);

          if (binanceOverview.unitemizedBalances && binanceOverview.unitemizedBalances.length > 0) {
            let remaining = valUsd;
            for (const u of binanceOverview.unitemizedBalances) {
              if (remaining <= 0.01) break;
              const wl = u.walletName.toLowerCase();
              const matches =
                (b.fundingTotal > 0 && wl === 'funding') ||
                (b.spotTotal > 0 && wl === 'spot') ||
                ((b.earnTotal ?? 0) > 0 && wl.includes('earn'));
              if (!matches) continue;
              const cut = Math.min(u.valueUsd, remaining);
              u.valueUsd = round2(u.valueUsd - cut);
              u.valueMad = round2(u.valueUsd * rates.USD_TO_MAD);
              remaining -= cut;
            }
            binanceOverview.unitemizedBalances = binanceOverview.unitemizedBalances.filter(
              (u) => u.valueUsd > 0.25
            );
          }

          const nextItemizedUsd = (binanceOverview.balances || []).reduce(
            (s, x) => s + (x.valueUsd || 0),
            0
          );
          const nextUnitemizedUsd = (binanceOverview.unitemizedBalances || []).reduce(
            (s, u) => s + (u.valueUsd || 0),
            0
          );
          const officialUsd = binanceOverview.officialWalletBalanceUsd || 0;
          const candidateTotal = Math.max(nextItemizedUsd + nextUnitemizedUsd, officialUsd);
          if (candidateTotal > (binanceOverview.totalCombinedValueUsd || 0)) {
            binanceOverview.totalCombinedValueUsd = round2(candidateTotal);
            binanceOverview.totalCombinedValueMad = round2(candidateTotal * rates.USD_TO_MAD);
          }
        }
      }
    }

    // Map live Binance holdings (Spot + Funding + Earn) into unified StockPosition format with full fee, breakeven, and dividend telemetry
    const binanceDerivedPositions: StockPosition[] = binanceOverview.balances
      .filter((b) => b.valueMad >= 0.5 || b.valueUsd >= 0.05)
      .map((b) => {
        const avgCostUsd = b.avgBuyPriceUsd ?? b.priceUsd;
        const costBasisUsd = b.costBasisUsd ?? b.valueUsd;
        const costBasisMad = b.costBasisMad ?? b.valueMad;
        const unrealizedPnlUsd = b.unrealizedPnlUsd ?? 0;
        const unrealizedPnlMad = b.unrealizedPnlMad ?? 0;
        const unrealizedPnlPercent = b.unrealizedPnlPercent ?? 0;

        const walletLabel =
          b.walletType === 'FUNDING'
            ? 'Funding Wallet'
            : b.walletType === 'BOTH'
            ? 'Spot & Funding'
            : b.walletType === 'EARN'
            ? 'Simple Earn'
            : 'Spot';

        const cleanTicker = normalizeStockTicker(b.asset) || b.asset;
        const liveQuoteForAsset = liveQuotes[cleanTicker] || liveQuotes[b.asset];
        const assetClass = classifyAssetClass({
          ticker: b.asset,
          walletType: b.walletType,
          fundingTotal: b.fundingTotal,
          isStablecoinOrFiat: b.isStablecoinOrFiat,
          sector: b.category,
        });
        const isStockAsset =
          (b.category === 'Tokenized Stocks & Equities' || assetClass === 'STOCK') &&
          assetClass !== 'CRYPTO';

        const canonicalCompany = isStockAsset
          ? resolveCanonicalCompanyName(cleanTicker, liveQuoteForAsset?.companyName || b.assetName)
          : b.assetName;

        const market: StockMarketType = isStockAsset ? 'US' : 'BINANCE';
        const resolvedSector = b.isStablecoinOrFiat
          ? 'Stablecoin / Fiat Reserve'
          : isStockAsset
          ? resolveStockSectorCategory({
              ticker: cleanTicker,
              existingSector:
                liveQuoteForAsset?.sector ||
                (liveQuoteForAsset?.industry ? `${liveQuoteForAsset.sector || ''} ${liveQuoteForAsset.industry}` : undefined),
              companyName: canonicalCompany,
              market: 'US',
            })
          : b.category || 'Digital Assets';

        const divYieldPct = liveQuoteForAsset?.dividendYieldPercent || b.dividendYieldPercent || 0;
        const annualDividendUsd = b.annualDividendUsd || b.valueUsd * (divYieldPct / 100);
        const annualDividendMad = b.annualDividendMad || annualDividendUsd * rates.USD_TO_MAD;
        const divPerShareUsd = b.total > 0 ? annualDividendUsd / b.total : 0;
        const yieldOnCostPercent =
          avgCostUsd > 0 ? (divPerShareUsd / avgCostUsd) * 100 : divYieldPct;

        const accruedDividendUsd = b.accruedDividendUsd || 0;
        const accruedDividendMad = b.accruedDividendMad || 0;

        annualPassiveIncomeMad += annualDividendMad;

        const feesPaidUsd = b.feesPaidUsd ?? 0;
        const feesPaidMad = b.feesPaidMad ?? 0;
        const estimatedExitFeeUsd = b.estimatedExitFeeUsd ?? 0;
        const estimatedExitFeeMad = b.estimatedExitFeeMad ?? 0;
        const totalFeeLossUsd = b.totalFeeLossUsd ?? feesPaidUsd + estimatedExitFeeUsd;
        const totalFeeLossMad = b.totalFeeLossMad ?? feesPaidMad + estimatedExitFeeMad;
        const feeDragPercent = b.feeDragPercent ?? 0;

        const netPnlAfterFeesUsd = b.netPnlAfterFeesUsd ?? unrealizedPnlUsd - totalFeeLossUsd;
        const netPnlAfterFeesMad = b.netPnlAfterFeesMad ?? unrealizedPnlMad - totalFeeLossMad;
        const netPnlAfterFeesPercent =
          b.netPnlAfterFeesPercent ??
          (costBasisUsd > 0 ? (netPnlAfterFeesUsd / costBasisUsd) * 100 : 0);

        const breakevenPriceUsd = b.breakevenPriceUsd ?? avgCostUsd * 1.002;
        const breakevenPriceMad = b.breakevenPriceMad ?? breakevenPriceUsd * rates.USD_TO_MAD;
        const distanceToBreakevenPercent =
          b.distanceToBreakevenPercent ??
          (b.priceUsd > 0 ? ((breakevenPriceUsd - b.priceUsd) / b.priceUsd) * 100 : 0);

        const totalReturnWithDividendUsd =
          b.totalReturnWithDividendUsd ?? netPnlAfterFeesUsd + accruedDividendUsd;
        const totalReturnWithDividendMad =
          b.totalReturnWithDividendMad ?? netPnlAfterFeesMad + accruedDividendMad;
        const totalReturnPercent =
          costBasisMad > 0 ? (totalReturnWithDividendMad / costBasisMad) * 100 : 0;

        const annualCompoundRate = 0.08 + divYieldPct / 100;
        const drip5YearProjectedValueMad = b.valueMad * Math.pow(1 + annualCompoundRate, 5);
        const drip5YearProjectedIncomeMad = drip5YearProjectedValueMad * (divYieldPct / 100);

        const rawHeld = b.rawAsset || b.asset;
        const rawAssetTag = rawHeld !== cleanTicker ? `${rawHeld} · ` : '';

        return {
          id: `binance-${(b.walletType || 'spot').toLowerCase()}-${b.asset}`,
          userId,
          walletId: linkedBinanceWallet?.id || null,
          walletName: linkedBinanceWallet?.name || `Binance ${walletLabel}`,
          ticker: isStockAsset ? cleanTicker : b.asset,
          rawHeldTicker: rawHeld,
          freshnessState: b.freshnessState || 'ESTIMATED',
          companyName: isStockAsset
            ? `${canonicalCompany} (${rawAssetTag}Binance ${walletLabel})`
            : `${b.assetName} (Binance ${walletLabel})`,
          market,
          sector: resolvedSector,
          shares: b.total.toString(),
          avgCostPerShare: avgCostUsd.toFixed(4),
          currentPrice: b.priceUsd.toFixed(4),
          currency: 'USD',
          annualDividendPerShare: divPerShareUsd.toFixed(4),
          targetWeightPercent: b.portfolioWeightPercent.toFixed(1),
          convictionThesis: isStockAsset
            ? `Binance Stock Position (${b.free} shares in ${walletLabel})`
            : b.isStablecoinOrFiat
            ? `Binance Liquidity Reserve (${b.free} free${b.locked > 0 ? `, ${b.locked} locked` : ''} in ${walletLabel})`
            : `Live Binance Spot Crypto Position (${b.free} free${b.locked > 0 ? `, ${b.locked} locked` : ''} in ${walletLabel})`,
          isWatchlistOnly: false,
          createdAt: binanceOverview.lastSyncedAt || new Date().toISOString(),
          updatedAt: binanceOverview.lastSyncedAt || new Date().toISOString(),
          sharesNum: b.total,
          avgCostNum: avgCostUsd,
          currentPriceNum: b.priceUsd,
          change24hPercent: b.change24hPercent,
          costBasisNative: costBasisUsd,
          marketValueNative: b.valueUsd,
          unrealizedPnlNative: unrealizedPnlUsd,
          unrealizedPnlPercent,
          costBasisMad,
          marketValueMad: b.valueMad,
          unrealizedPnlMad,
          costBasisUsd,
          marketValueUsd: b.valueUsd,
          unrealizedPnlUsd,
          actualWeightPercent: 0,
          annualDividendNative: Math.round(annualDividendUsd * 100) / 100,
          annualDividendMad: Math.round(annualDividendMad * 100) / 100,
          dividendYieldPercent: divYieldPct,
          yieldOnCostPercent: Math.round(yieldOnCostPercent * 100) / 100,
          quarterlyDividendMad: Math.round((annualDividendMad / 4) * 100) / 100,
          quarterlyDividendUsd: Math.round((annualDividendUsd / 4) * 100) / 100,
          monthlyDividendMad: Math.round((annualDividendMad / 12) * 100) / 100,
          accruedDividendMad: Math.round(accruedDividendMad * 100) / 100,
          accruedDividendUsd: Math.round(accruedDividendUsd * 100) / 100,
          feesPaidMad: Math.round(feesPaidMad * 100) / 100,
          feesPaidUsd: Math.round(feesPaidUsd * 1000) / 1000,
          estimatedExitFeeMad: Math.round(estimatedExitFeeMad * 100) / 100,
          estimatedExitFeeUsd: Math.round(estimatedExitFeeUsd * 1000) / 1000,
          totalFeeLossMad: Math.round(totalFeeLossMad * 100) / 100,
          totalFeeLossUsd: Math.round(totalFeeLossUsd * 1000) / 1000,
          feeDragPercent: Math.round(feeDragPercent * 100) / 100,
          netPnlAfterFeesMad: Math.round(netPnlAfterFeesMad * 100) / 100,
          netPnlAfterFeesUsd: Math.round(netPnlAfterFeesUsd * 100) / 100,
          netPnlAfterFeesPercent: Math.round(netPnlAfterFeesPercent * 100) / 100,
          breakevenPriceNative: Math.round(breakevenPriceUsd * 1e4) / 1e4,
          breakevenPriceUsd: Math.round(breakevenPriceUsd * 1e4) / 1e4,
          breakevenPriceMad: Math.round(breakevenPriceMad * 100) / 100,
          distanceToBreakevenPercent: Math.round(distanceToBreakevenPercent * 100) / 100,
          totalReturnWithDividendMad: Math.round(totalReturnWithDividendMad * 100) / 100,
          totalReturnWithDividendUsd: Math.round(totalReturnWithDividendUsd * 100) / 100,
          totalReturnPercent: Math.round(totalReturnPercent * 100) / 100,
          drip5YearProjectedValueMad: Math.round(drip5YearProjectedValueMad * 100) / 100,
          drip5YearProjectedIncomeMad: Math.round(drip5YearProjectedIncomeMad * 100) / 100,
          holdingDays: b.holdingDays ?? 0,
          costBasisSource: b.costBasisSource || 'spot_mark',
          affordableSharesFromSurplus:
            b.priceMad > 0 ? Math.floor((deployableSurplusMad / b.priceMad) * 10000) / 10000 : 0,
          source: 'binance' as const,
        };
      });

    // Combine manual active positions + live Binance positions (never double-count!)
    const manualActive = enrichedManual.filter((p) => !p.isWatchlistOnly && p.sharesNum > 0);
    const combinedRawActive = [...(binanceOverview.connected ? binanceDerivedPositions : []), ...manualActive];
    const combinedGrossValueMad = combinedRawActive.reduce((s, p) => s + p.marketValueMad, 0);

    const activePositions: StockPosition[] = combinedRawActive
      .map((p) => {
        const actualWeightPercent =
          combinedGrossValueMad > 0
            ? Math.round((p.marketValueMad / combinedGrossValueMad) * 1000) / 10
            : 0;
        const targetWeight = parseFloat(p.targetWeightPercent || '0') || 0;
        const effectiveTarget = targetWeight > 0 ? targetWeight : actualWeightPercent;
        const weightDriftPercent = Math.round((actualWeightPercent - effectiveTarget) * 10) / 10;
        const rebalanceActionMad =
          round2(((effectiveTarget - actualWeightPercent) / 100) * combinedGrossValueMad);

        return {
          ...p,
          actualWeightPercent,
          weightDriftPercent,
          rebalanceActionMad,
        };
      })
      .sort((a, b) => b.marketValueMad - a.marketValueMad);

    const watchlistPositions = enrichedManual.filter((p) => p.isWatchlistOnly || p.sharesNum <= 0);

    // Compute FIFO open-lot remaining quantities across manual orders so sold BUY lots aren't marked open
    const manualLotMap = computeManualOrderOpenLots(
      rawOrders.map((o) => ({
        id: o.id,
        positionId: o.positionId,
        action: (o.action || 'BUY') as 'BUY' | 'SELL' | 'DIVIDEND',
        shares: String(o.shares || '0'),
        executedAt:
          o.executedAt instanceof Date
            ? o.executedAt.toISOString()
            : String(o.executedAt || new Date().toISOString()),
      }))
    );

    // Enrich manual StockOrders with live mark-to-market open-lot P&L, recorded fees, and breakeven
    const orders: StockOrder[] = rawOrders.map((ord) => {
      const pos = positionMapById.get(ord.positionId);
      const enrichedPos = enrichedManual.find((p) => p.id === ord.positionId);
      const ticker = (ord.ticker || pos?.ticker || 'EQUITY').toUpperCase();
      const catalogItem = CURATED_STOCK_CATALOG.find((c) => c.ticker === ticker);
      const currency = (ord.currency || pos?.currency || 'USD').toUpperCase();
      const fxRate = parseFloat(ord.exchangeRateUsed || '0') || this.rateForCurrency(currency, rates);

      const shares = parseFloat(ord.shares || '0') || 0;
      const execPrice = parseFloat(ord.pricePerShare || '0') || 0;
      const totalMad = parseFloat(ord.totalMadAmount || '0') || shares * execPrice * fxRate;
      const currentPriceNative =
        enrichedPos?.currentPriceNum ||
        parseFloat(pos?.currentPrice || '0') ||
        catalogItem?.price ||
        execPrice;

      const lotInfo = manualLotMap.get(ord.id);
      const openQtyRemaining = ord.action === 'BUY' ? (lotInfo ? lotInfo.openQtyRemaining : shares) : 0;
      const isOpenLot = ord.action === 'BUY' ? (lotInfo ? lotInfo.isOpenLot : openQtyRemaining > 1e-7) : false;
      const openFrac = ord.action === 'BUY' && shares > 0 ? openQtyRemaining / shares : 0;

      const currentValueMad =
        ord.action === 'BUY'
          ? this.toMad(openQtyRemaining * currentPriceNative, currency, rates)
          : this.toMad(shares * currentPriceNative, currency, rates);
      const currentValueUsd = currentValueMad / rates.USD_TO_MAD;

      const storedFeeNative = Math.max(0, parseFloat(String((ord as any).feeNative || '0')) || 0);
      const storedTaxNative = Math.max(0, parseFloat(String((ord as any).taxNative || '0')) || 0);
      const totalFeeNative = storedFeeNative + storedTaxNative;
      const feeMad = round2(totalFeeNative * fxRate);
      const feeUsd = feeMad / rates.USD_TO_MAD;
      const totalOrderFeeMad = feeMad;
      const feeDragPercent = totalMad > 0 ? (totalOrderFeeMad / totalMad) * 100 : 0;

      const executedAtMs = new Date(ord.executedAt || nowMs).getTime() || nowMs;
      const holdingDays = Math.max(1, Math.floor((nowMs - executedAtMs) / (1000 * 60 * 60 * 24)));

      let grossOrderPnlMad = 0;
      let netOrderPnlMad = 0;
      let netOrderPnlPercent = 0;
      if (ord.action === 'BUY') {
        if (openQtyRemaining > 1e-7) {
          grossOrderPnlMad = currentValueMad - totalMad * openFrac;
          netOrderPnlMad = grossOrderPnlMad - totalOrderFeeMad * openFrac;
          const openBasisMad = totalMad * openFrac;
          netOrderPnlPercent = openBasisMad > 0.01 ? (netOrderPnlMad / openBasisMad) * 100 : 0;
        }
      } else if (ord.action === 'SELL') {
        grossOrderPnlMad = parseFloat(ord.realizedPnlMad || '0') || 0;
        netOrderPnlMad = grossOrderPnlMad;
        netOrderPnlPercent = totalMad > 0.01 ? (netOrderPnlMad / totalMad) * 100 : 0;
      } else {
        grossOrderPnlMad = totalMad;
        netOrderPnlMad = totalMad - totalOrderFeeMad;
      }

      const netOrderPnlUsd = netOrderPnlMad / rates.USD_TO_MAD;
      const breakevenPriceNative =
        ord.action === 'BUY' && shares > 0
          ? execPrice + totalFeeNative / shares
          : execPrice;

      return {
        ...ord,
        action: (ord.action || 'BUY') as 'BUY' | 'SELL' | 'DIVIDEND',
        executedAt: ord.executedAt instanceof Date ? ord.executedAt.toISOString() : String(ord.executedAt || new Date().toISOString()),
        ticker,
        companyName: ord.companyName || pos?.companyName || catalogItem?.companyName || ticker,
        currency,
        currentPriceNative: round2(currentPriceNative),
        currentValueMad: round2(currentValueMad),
        currentValueUsd: round2(currentValueUsd),
        feeMad: round2(feeMad),
        feeUsd: Math.round(feeUsd * 1000) / 1000,
        feeDragPercent: round2(feeDragPercent),
        grossOrderPnlMad: round2(grossOrderPnlMad),
        grossOrderPnlUsd: round2(grossOrderPnlMad / rates.USD_TO_MAD),
        netOrderPnlMad: round2(netOrderPnlMad),
        netOrderPnlUsd: round2(netOrderPnlUsd),
        netOrderPnlPercent: round2(netOrderPnlPercent),
        breakevenPriceNative: round2(breakevenPriceNative),
        accruedDividendMad: 0,
        totalReturnMad: round2(netOrderPnlMad),
        openQtyRemaining,
        isOpenLot,
        holdingDays,
      };
    });

    const journalStats = computeOrderJournalStats(orders);

    // Realized P&L & collected dividends from manual orders + Binance (when connected)
    let manualRealizedPnlMad = 0;
    let manualDividendsCollectedMad = 0;
    let manualSellFeesPaidMad = 0;
    for (const ord of orders) {
      if (ord.action === 'SELL') {
        manualRealizedPnlMad += parseFloat(ord.realizedPnlMad || '0') || 0;
        manualSellFeesPaidMad += Number((ord as any).feeMad || 0) || 0;
      } else if (ord.action === 'DIVIDEND') {
        manualDividendsCollectedMad += parseFloat(ord.totalMadAmount || '0') || 0;
      }
    }
    const effectiveManualFeesPaidMad = Math.max(
      manualFeesPaidMad,
      journalStats.totalFeesPaidMad || 0
    );
    let binanceDividendsCollectedMad = 0;
    if (binanceOverview.connected) {
      const seenDivKeys = new Set<string>();
      for (const c of binanceOverview.corporateActions || []) {
        if (c.eventType !== 'CASH_DIVIDEND' || !c.amountMad || c.amountMad <= 0) continue;
        const amtUsd = c.amountUsd ?? c.amountMad / rates.USD_TO_MAD;
        const key = `${Math.floor(c.timestamp / 60000)}:${Math.round(amtUsd * 1000)}`;
        if (seenDivKeys.has(key)) continue;
        seenDivKeys.add(key);
        binanceDividendsCollectedMad += c.amountMad;
      }
      for (const d of binanceOverview.assetDividends || []) {
        if (!d.amountMad || d.amountMad <= 0) continue;
        const key = `${Math.floor(d.divTime / 60000)}:${Math.round(d.amountUsd * 1000)}`;
        if (seenDivKeys.has(key)) continue;
        seenDivKeys.add(key);
        binanceDividendsCollectedMad += d.amountMad;
      }
    }
    const totalRealizedPnlMad =
      manualRealizedPnlMad + (binanceOverview.connected ? binanceOverview.totalRealizedPnlMad || 0 : 0);
    const totalDividendsCollectedMad = manualDividendsCollectedMad + binanceDividendsCollectedMad;

    // Authoritative Capital & Live-Balance Reconciliation (single source of truth)
    const reconciliationResult = computeCapitalReconciliation({
      wallets: rawWallets.map((w) => ({
        id: w.id,
        name: w.name,
        type: w.type,
        currency: (w as any).currency || 'MAD',
        institutionName: (w as any).institutionName || null,
        initialBalance: parseFloat(w.initialBalance || '0') || 0,
        currentLedgerBalanceMad:
          kpiBalanceByWalletId.get(w.id) ?? (parseFloat(w.initialBalance || '0') || 0),
      })),
      transactions: allTransactions.map((tx) => ({
        id: tx.id,
        createdAt: tx.createdAt,
        type: tx.type,
        amount: parseFloat(String(tx.amount || '0')) || 0,
        walletId: tx.walletId || null,
        destinationWalletId: (tx as any).destinationWalletId || (tx as any).toWalletId || null,
        sourceWallet: (tx as any).sourceWallet || null,
        category: tx.category || null,
        notes: tx.notes || null,
      })),
      manualPositions: manualActive.map((p) => ({
        id: p.id,
        ticker: p.ticker,
        walletId: p.walletId || null,
        market: p.market,
        sector: p.sector,
        marketValueMad: p.marketValueMad,
        costBasisMad: p.costBasisMad,
        unrealizedPnlMad: p.unrealizedPnlMad,
        source: 'manual' as const,
        isWatchlistOnly: p.isWatchlistOnly,
        sharesNum: p.sharesNum,
      })),
      manualRealizedPnlMad,
      manualDividendsCollectedMad,
      binanceDividendsCollectedMad,
      manualFeesPaidMad: effectiveManualFeesPaidMad,
      manualSellFeesPaidMad,
      manualEstimatedExitFeesMad,
      binance: {
        connected: Boolean(binanceOverview.connected),
        linkedWalletId: linkedBinanceWallet ? linkedBinanceWallet.id : null,
        totalCombinedValueMad: binanceOverview.totalCombinedValueMad || 0,
        stockEquityMad: binanceOverview.stockEquityMad || 0,
        cryptoEquityMad: binanceOverview.cryptoEquityMad || 0,
        stablecoinReserveMad: binanceOverview.stablecoinReserveMad || 0,
        totalTrackedCostBasisMad: binanceOverview.totalTrackedCostBasisMad || 0,
        totalTrackedUnrealizedPnlMad: binanceOverview.totalTrackedUnrealizedPnlMad || 0,
        totalRealizedPnlMad: binanceOverview.totalRealizedPnlMad || 0,
        totalFeesPaidMad: binanceOverview.totalFeesPaidMad || 0,
        totalEstimatedExitFeesMad: binanceOverview.totalEstimatedExitFeesMad || 0,
        balancesCount: (binanceOverview.balances || []).length,
      },
      rates,
      fundingReceipts: rawFundingReceipts.map((r): InvestmentFundingReceipt => ({
        id: r.id,
        transactionId: r.transactionId,
        channel: normalizeFundingChannel(r.channel),
        receivedAmount: parseFloat(String(r.receivedAmount || '0')) || 0,
        receivedAsset: normalizeFundingAsset(r.receivedAsset),
        effectiveRateMad: r.effectiveRateMad ? parseFloat(String(r.effectiveRateMad)) || null : null,
        spotUsdToMad: r.spotUsdToMad ? parseFloat(String(r.spotUsdToMad)) || null : null,
        feeAmount: r.feeAmount ? parseFloat(String(r.feeAmount)) || 0 : 0,
        feeAsset: r.feeAsset || null,
        externalOrderId: r.externalOrderId || null,
        notes: r.notes || null,
        updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : undefined,
      })),
      p2pOrders: binanceOverview.connected ? binanceOverview.p2pOrders || [] : [],
      stablecoinConversions: binanceOverview.connected ? binanceOverview.stablecoinConversions || [] : [],
      binanceP2pAvailable: Boolean(
        binanceOverview.connected &&
          (binanceOverview.feedStatuses || []).some(
            (fs) => fs.feed === 'p2p_orders' && (fs.status === 'ok' || fs.status === 'partial')
          )
      ),
    });

    const capitalReconciliation = reconciliationResult.snapshot;
    const investmentWallets = reconciliationResult.investmentWallets;
    const walletCapitalFlows = reconciliationResult.walletCapitalFlows;
    const fundingConversion = reconciliationResult.fundingConversion;
    const bankFundingBreakdown = reconciliationResult.bankFundingBreakdown;
    const assetClassSummary = reconciliationResult.assetClassSummary;
    const totalPortfolioValueMad = reconciliationResult.totalPortfolioValueMad;
    const totalPortfolioValueUsd = reconciliationResult.totalPortfolioValueUsd;
    const netCapitalContributedMad = reconciliationResult.netCapitalContributedMad;
    const liveUninvestedCashMad = reconciliationResult.liveUninvestedCashMad;
    const totalFeesPaidMad = capitalReconciliation.totalFeesPaidMad;
    const totalFeesPaidUsd = capitalReconciliation.totalFeesPaidUsd;
    const openCostBasisMad = reconciliationResult.trackedOpenCostBasisMad;
    const openUnrealizedPnlMad = reconciliationResult.trackedOpenUnrealizedPnlMad;
    const openUnrealizedPnlPercent =
      openCostBasisMad > 0.01 ? round2((openUnrealizedPnlMad / openCostBasisMad) * 100) : 0;

    // Keep totalCostBasisMad & totalUnrealizedPnlMad faithful to open holdings (never conflated with realized/deposits)
    const totalCostBasisMad = openCostBasisMad > 0 ? openCostBasisMad : netCapitalContributedMad;
    const totalUnrealizedPnlMad = openCostBasisMad > 0 ? openUnrealizedPnlMad : capitalReconciliation.netCapitalPnlMad;
    const totalUnrealizedPnlPercent =
      openCostBasisMad > 0 ? openUnrealizedPnlPercent : capitalReconciliation.netCapitalPnlPercent;

    // Sector & Market Breakdown across active held positions (excluding cash)
    const sectorMap: Record<string, number> = {};
    const marketMap: Record<string, number> = {};
    for (const pos of activePositions) {
      sectorMap[pos.sector] = (sectorMap[pos.sector] || 0) + pos.marketValueMad;
      marketMap[pos.market] = (marketMap[pos.market] || 0) + pos.marketValueMad;
    }

    const sectorBreakdown = Object.entries(sectorMap)
      .map(([sector, valueMad]) => ({
        sector,
        valueMad: round2(valueMad),
        weightPercent:
          combinedGrossValueMad > 0
            ? Math.round((valueMad / combinedGrossValueMad) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.valueMad - a.valueMad);

    const marketBreakdown = Object.entries(marketMap)
      .map(([market, valueMad]) => ({
        market,
        valueMad: round2(valueMad),
        weightPercent:
          combinedGrossValueMad > 0
            ? Math.round((valueMad / combinedGrossValueMad) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.valueMad - a.valueMad);

    // Monthly subscriptions burn in MAD for passive income coverage comparison
    const monthlySubsMad = subscriptions
      .filter((s) => s.status === 'active')
      .reduce((sum, s) => {
        const amt = parseFloat(s.amount || '0') || 0;
        const madAmt = this.toMad(amt, s.currency || 'MAD', rates);
        if (s.billingCycle === 'yearly') return sum + madAmt / 12;
        if (s.billingCycle === 'quarterly') return sum + madAmt / 3;
        if (s.billingCycle === 'weekly') return sum + (madAmt * 52) / 12;
        return sum + madAmt;
      }, 0);

    const monthlyPassiveIncomeMad = annualPassiveIncomeMad / 12;
    const subscriptionCoveragePercent =
      monthlySubsMad > 0
        ? Math.min(100, Math.round((monthlyPassiveIncomeMad / monthlySubsMad) * 1000) / 10)
        : 0;
    const livingExpenseCoveragePercent =
      monthlyLivingExpensesMad > 0
        ? Math.round((monthlyPassiveIncomeMad / monthlyLivingExpensesMad) * 1000) / 10
        : 0;

    const portfolioYieldPercent =
      combinedGrossValueMad > 0 ? (annualPassiveIncomeMad / combinedGrossValueMad) * 100 : 0;
    const yieldOnCostPercent =
      openCostBasisMad > 0 ? (annualPassiveIncomeMad / openCostBasisMad) * 100 : portfolioYieldPercent;

    // Build Honest Portfolio History Series (real snapshots + dated capital flows, zero synthetic sine waves)
    const mappedSnapshots = storedSnapshots.map((s) => ({
      snapshotDate: s.snapshotDate,
      totalMarketValueMad: parseFloat(String(s.totalMarketValueMad || '0')) || 0,
      netContributionsMad: parseFloat(String(s.netContributionsMad || '0')) || 0,
      costBasisMad: parseFloat(String(s.costBasisMad || '0')) || 0,
      dividendsReceivedMad: parseFloat(String(s.dividendsReceivedMad || '0')) || 0,
    }));
    const portfolioHistoryIsEstimated = mappedSnapshots.length < 2;
    const portfolioHistory = buildHonestPortfolioHistory({
      snapshots: mappedSnapshots,
      capitalFlows: walletCapitalFlows,
      openingCapitalMad: capitalReconciliation.openingCapitalMad || 0,
      currentValueMad: totalPortfolioValueMad,
      currentNetCapitalMad: netCapitalContributedMad,
      totalFeesPaidMad,
      totalDividendsCollectedMad,
      usdToMad: rates.USD_TO_MAD,
      investmentWalletIds: invAccounts.map((w) => w.id),
    });

    // Generate Stock-First Smart Insights (strictly backed by real data)
    const smartInsights = this.buildSmartInvestmentInsights({
      reconciliation: capitalReconciliation,
      positions: activePositions,
      watchlistPositions,
      binanceConnected: Boolean(binanceOverview.connected),
      annualPassiveIncomeMad,
      subscriptionCoveragePercent,
      rates,
    });

    // Enrich catalog with portfolio/watchlist flags
    const heldSet = new Set(activePositions.map((p) => p.ticker));
    const watchSet = new Set(watchlistPositions.map((p) => p.ticker));

    const catalog: StockCatalogItem[] = CURATED_STOCK_CATALOG.map((item) => {
      const live = quoteCache[item.ticker];
      const price = live?.price || item.price;
      const change24hPercent = live?.change24hPercent ?? item.change24hPercent;
      return {
        ...item,
        price,
        change24hPercent,
        priceInMad: round2(this.toMad(price, item.currency, rates)),
        inPortfolio: heldSet.has(item.ticker),
        inWatchlist: watchSet.has(item.ticker),
      };
    });

    // Enrich positions with canonical Instrument Identity (preserve honest freshnessState!)
    const enrichedPositions = activePositions.map((pos) => {
      const identity = resolveInstrumentIdentity({
        rawTicker: pos.rawHeldTicker || pos.ticker,
        companyName: pos.companyName,
        market: pos.market,
        sector: pos.sector,
        source: pos.source,
      });
      return {
        ...pos,
        instrumentType: pos.instrumentType || identity.instrumentType,
        rawHeldTicker: pos.rawHeldTicker || identity.rawHeldTicker,
        underlyingTicker: pos.underlyingTicker || identity.underlyingTicker,
        exchange: pos.exchange || identity.exchange,
        country: pos.country || identity.country,
        freshnessState: pos.freshnessState || (pos.source === 'binance' ? 'LIVE' : 'MANUAL'),
      };
    });

    // Load User Investment Settings, Dividend Ledger, Market Data Cache Status, and Stored Daily Bars
    const investmentSettings = await marketDataService.getUserInvestmentSettings(userId);
    const [marketDataStatus, dividendEvents] = await Promise.all([
      marketDataService.getBudgetAndCacheStatus(investmentSettings.twelveDataDisplayApproved),
      marketDataService.getDividendEventsForUser(userId, enrichedPositions, rates.USD_TO_MAD),
    ]);

    // Fetch/cache daily OHLCV bars for held stocks + benchmarks (only when user has positions)
    const heldStockSymbols = enrichedPositions
      .filter((p) => classifyAssetClass({ ticker: p.ticker, market: p.market, sector: p.sector }) === 'STOCK')
      .map((p) => p.underlyingTicker || normalizeStockTicker(p.ticker) || p.ticker);
    const barSymbols =
      heldStockSymbols.length > 0 || watchlistPositions.length > 0
        ? Array.from(new Set([...heldStockSymbols, 'SPY', 'QQQ', 'MASI'])).slice(0, 10)
        : [];

    const storedDailyBarsBySymbol: Record<string, any[]> = {};
    if (barSymbols.length > 0 && !isFastMode) {
      await Promise.all(
        barSymbols.map(async (sym) => {
          const posMatch = enrichedPositions.find(
            (p) => (p.underlyingTicker || normalizeStockTicker(p.ticker) || p.ticker) === sym
          );
          const bars = await marketDataService.getDailyBarsForSymbol(sym, {
            currentLivePrice: posMatch?.currentPriceNum,
            currency: posMatch?.currency,
            userDisplayApproved: investmentSettings.twelveDataDisplayApproved,
          });
          if (bars.length > 0) {
            storedDailyBarsBySymbol[sym] = bars;
          }
        })
      );
    }

    // Record daily portfolio snapshot in PostgreSQL (skip while Binance cold cache is still syncing)
    if (!binanceOverview.isSyncing) {
      await marketDataService.recordDailyPortfolioSnapshot({
        userId,
        totalMarketValueMad: totalPortfolioValueMad,
        investmentCashMad: liveUninvestedCashMad,
        netContributionsMad: netCapitalContributedMad,
        costBasisMad: totalCostBasisMad,
        unrealizedPnlMad: totalUnrealizedPnlMad,
        realizedPnlMad: totalRealizedPnlMad,
        dividendsReceivedMad: totalDividendsCollectedMad,
        usdToMadRate: rates.USD_TO_MAD,
        positions: enrichedPositions,
      });
    }

    const finalDeployableSurplusMad = Math.max(0, round2(Math.max(0, liveUninvestedCashMad) + safeSurplusFromChecking));
    const finalDeployableSurplusUsd = round2(finalDeployableSurplusMad / rates.USD_TO_MAD);

    // Silence unused counter lint when refactored
    void manualPortfolioValueMad;
    void manualCostBasisMad;
    void totalAccruedDividendsMad;
    void deployableSurplusMad;
    void deployableSurplusUsd;

    return {
      positions: enrichedPositions,
      watchlistPositions,
      orders,
      catalog,
      investmentWallets,
      binance: binanceOverview,
      walletCapitalFlows: walletCapitalFlows.slice(0, 150),
      fundingConversion,
      netCapitalContributedMad,
      capitalReconciliation,
      assetClassSummary,
      bankFundingBreakdown,
      journalStats,
      liveUninvestedCashMad,
      openUnrealizedPnlMad: round2(openUnrealizedPnlMad),
      openUnrealizedPnlPercent,
      openCostBasisMad: round2(openCostBasisMad),
      netTotalReturnMad: capitalReconciliation.netCapitalPnlMad,
      netTotalReturnPercent: capitalReconciliation.netCapitalPnlPercent,
      portfolioHistoryIsEstimated,
      portfolioHistory,
      smartInsights,
      marketDataStatus,
      dividendEvents,
      investmentSettings,
      storedDailyBarsBySymbol,
      rates,
      buyingPower: {
        safeToSpendMad,
        investmentWalletBalanceMad: round2(Math.max(0, liveUninvestedCashMad)),
        monthlyIncomeMad: round2(monthlyIncomeMad),
        monthlyInvestmentBudgetMad,
        investedThisCycleMad,
        remainingInvestmentBudgetMad,
        deployableSurplusMad: finalDeployableSurplusMad,
        deployableSurplusUsd: finalDeployableSurplusUsd,
        emergencyBufferIntact,
        emergencyDeficitMad,
        daysUntilPayday,
        guidanceText,
      },
      totalPortfolioValueMad,
      totalPortfolioValueUsd,
      totalCostBasisMad: round2(totalCostBasisMad),
      totalUnrealizedPnlMad: round2(totalUnrealizedPnlMad),
      totalUnrealizedPnlPercent: round2(totalUnrealizedPnlPercent),
      totalRealizedPnlMad: round2(totalRealizedPnlMad),
      totalFeesPaidMad: round2(totalFeesPaidMad),
      totalFeesPaidUsd,
      totalDividendsCollectedMad: round2(totalDividendsCollectedMad),
      annualPassiveIncomeMad: round2(annualPassiveIncomeMad),
      monthlyPassiveIncomeMad: round2(monthlyPassiveIncomeMad),
      portfolioYieldPercent: round2(portfolioYieldPercent),
      yieldOnCostPercent: round2(yieldOnCostPercent),
      subscriptionCoveragePercent,
      livingExpenseCoveragePercent,
      sectorBreakdown,
      marketBreakdown,
      fireCoveragePercent: livingExpenseCoveragePercent,
      safeToInvest: {
        monthlyIncome: round2(monthlyIncomeMad),
        fixedObligations: fixedObligationsMad,
        variableSpendPace: variableSpendPaceMad,
        emergencyBufferDeficiency: emergencyDeficitMad,
        pendingPayables: pendingPayablesMad,
        totalInvestmentBudget: monthlyInvestmentBudgetMad,
        investedThisMonth: investedThisCycleMad,
        remainingInvestmentBudget: remainingInvestmentBudgetMad,
        safeToInvestMonthly: finalDeployableSurplusMad,
        currentMonthlyDcaTarget: monthlyInvestmentBudgetMad,
        surplusAfterDca: finalDeployableSurplusMad,
        recommendationText: guidanceText,
        riskAppetiteMax: finalDeployableSurplusMad,
      },
    };
  }

  private buildSmartInvestmentInsights(params: {
    reconciliation: CapitalReconciliationSnapshot;
    positions: StockPosition[];
    watchlistPositions: StockPosition[];
    binanceConnected: boolean;
    annualPassiveIncomeMad: number;
    subscriptionCoveragePercent: number;
    rates: { USD_TO_MAD: number };
  }): SmartInvestmentInsight[] {
    const {
      reconciliation,
      positions,
      watchlistPositions,
      binanceConnected,
      annualPassiveIncomeMad,
      subscriptionCoveragePercent,
      rates,
    } = params;

    const insights: SmartInvestmentInsight[] = [];

    // 1. Capital reconciliation & drift check
    if (reconciliation.hasDriftWarning && Math.abs(reconciliation.reconciliationGapMad || 0) > 1) {
      const gap = reconciliation.reconciliationGapMad || 0;
      insights.push({
        id: 'wallet-drift',
        category: 'CAPITAL_PNL',
        severity: 'warning',
        title: 'Live account balance differs from ledger',
        metricLabel: `${gap >= 0 ? '+' : ''}${gap.toFixed(0)} MAD gap`,
        detail: `Your live synced account value is ${Math.abs(gap).toFixed(0)} MAD ${gap >= 0 ? 'above' : 'below'} the recorded brokerage wallet balance. Use Reconcile Cash to align without altering Net Capital Contributed.`,
        actionLabel: 'Open Capital & Accounts',
      });
    }

    // 2. Trade-plan proximity triggers (stop-loss, take-profit, watchlist buy zone)
    for (const pos of positions) {
      const price = pos.currentPriceNum || 0;
      const sl = pos.alertBelow ? Number(pos.alertBelow) : 0;
      const tp = pos.alertAbove ? Number(pos.alertAbove) : 0;
      if (price > 0 && sl > 0 && price <= sl) {
        insights.push({
          id: `stop-${pos.id}`,
          category: 'STOCK_SIGNAL',
          severity: 'critical',
          title: `${pos.ticker} reached stop-loss level`,
          metricLabel: `${price.toFixed(2)} vs ${sl.toFixed(2)} ${pos.currency}`,
          detail: `${pos.companyName} is trading at or below your planned stop-loss of ${sl.toFixed(2)} ${pos.currency}. Review your thesis before deciding whether to trim or exit.`,
          actionLabel: 'Review Position',
        });
        break;
      }
      if (price > 0 && tp > 0 && price >= tp) {
        insights.push({
          id: `tp-${pos.id}`,
          category: 'STOCK_SIGNAL',
          severity: 'positive',
          title: `${pos.ticker} reached take-profit target`,
          metricLabel: `${price.toFixed(2)} vs ${tp.toFixed(2)} ${pos.currency}`,
          detail: `${pos.companyName} met your target level of ${tp.toFixed(2)} ${pos.currency}. Consider planning a partial trim or updating your trailing stop.`,
          actionLabel: 'Open Trim Planner',
        });
        break;
      }
    }

    const readyWatch = watchlistPositions.find((w) => {
      const tp = w.targetPrice ? Number(w.targetPrice) : 0;
      return tp > 0 && w.currentPriceNum > 0 && w.currentPriceNum <= tp * 1.03;
    });
    if (readyWatch && readyWatch.targetPrice) {
      const target = Number(readyWatch.targetPrice);
      insights.push({
        id: `watch-${readyWatch.id}`,
        category: 'STOCK_SIGNAL',
        severity: 'positive',
        title: `${readyWatch.ticker} is near your buy target`,
        metricLabel: `${readyWatch.currentPriceNum.toFixed(2)} vs ${target.toFixed(2)} ${readyWatch.currency}`,
        detail: `${readyWatch.companyName} on your watchlist is trading near your planned entry of ${target.toFixed(2)} ${readyWatch.currency}. Size the position against your available cash before buying.`,
        actionLabel: 'Size Position',
      });
    }

    // 3. Capital contributed vs live equity summary
    const netCap = reconciliation.netCapitalContributedMad ?? reconciliation.initialCapitalMad;
    if (netCap > 0) {
      const isLoss = reconciliation.netCapitalPnlMad < -0.5;
      const isGain = reconciliation.netCapitalPnlMad > 0.5;
      insights.push({
        id: 'capital-reconciliation',
        category: 'CAPITAL_PNL',
        severity: isLoss ? 'warning' : isGain ? 'positive' : 'neutral',
        title: isLoss
          ? 'Portfolio below net capital contributed'
          : isGain
          ? 'Portfolio above net capital contributed'
          : 'Portfolio matches net capital contributed',
        metricLabel: `${reconciliation.netCapitalPnlMad >= 0 ? '+' : ''}${Math.round(reconciliation.netCapitalPnlMad).toLocaleString('en-US')} MAD (${reconciliation.netCapitalPnlPercent >= 0 ? '+' : ''}${reconciliation.netCapitalPnlPercent.toFixed(2)}%)`,
        detail: isLoss
          ? `Net contributed capital is ${Math.round(netCap).toLocaleString('en-US')} MAD versus ${Math.round(reconciliation.currentLiveValueMad).toLocaleString('en-US')} MAD live value. A +${reconciliation.recoveryNeededPercent.toFixed(2)}% move covers the gap plus estimated exit fees.`
          : `Live portfolio value is ${Math.round(reconciliation.currentLiveValueMad).toLocaleString('en-US')} MAD against ${Math.round(netCap).toLocaleString('en-US')} MAD net capital contributed (opening balances plus bank deposits minus withdrawals).`,
        actionLabel: 'Inspect Capital Bridge',
      });
    }

    // 4. Concentration warning
    const equityPositions = positions.filter(
      (p) => p.sector !== 'Stablecoin / Fiat Reserve' && p.marketValueMad > 0
    );
    if (equityPositions.length >= 2) {
      const top = equityPositions[0];
      if (top.actualWeightPercent >= 35) {
        insights.push({
          id: 'concentration-top',
          category: 'ALLOCATION',
          severity: top.actualWeightPercent >= 50 ? 'warning' : 'neutral',
          title: `High concentration in ${top.ticker}`,
          metricLabel: `${top.actualWeightPercent.toFixed(1)}% of invested assets`,
          detail: `${top.ticker} (${top.companyName}) is your largest holding. You can direct new deposits toward underweight stocks using cash-only rebalancing instead of selling.`,
          actionLabel: 'Open Rebalancer',
        });
      }
    }

    // 5. Idle cash or fee drag (only when meaningful)
    const cashMad = reconciliation.liveUninvestedCashMad || 0;
    if (reconciliation.currentLiveValueMad > 0 && cashMad > 500 && cashMad / reconciliation.currentLiveValueMad >= 0.3) {
      const share = (cashMad / reconciliation.currentLiveValueMad) * 100;
      insights.push({
        id: 'idle-cash',
        category: 'ALLOCATION',
        severity: 'neutral',
        title: 'Uninvested cash sitting in brokerage accounts',
        metricLabel: `${Math.round(cashMad).toLocaleString('en-US')} MAD (${share.toFixed(0)}%)`,
        detail: `${Math.round(cashMad).toLocaleString('en-US')} MAD ($${Math.round(cashMad / rates.USD_TO_MAD).toLocaleString('en-US')}) is currently uninvested dry powder across your investment wallets${binanceConnected ? ' and Binance stablecoin reserve' : ''}.`,
        actionLabel: 'Plan Deployment',
      });
    } else if (reconciliation.totalFeeDragMad > 1) {
      insights.push({
        id: 'fee-drag',
        category: 'FEE_DRAG',
        severity: reconciliation.feeDragPercentOfCapital > 1.2 ? 'warning' : 'neutral',
        title: 'Estimated round-trip brokerage fee drag',
        metricLabel: `-${reconciliation.totalFeeDragMad.toFixed(2)} MAD (${reconciliation.feeDragPercentOfCapital.toFixed(2)}%)`,
        detail: `${reconciliation.totalFeesPaidMad.toFixed(2)} MAD in recorded/entry commissions plus ${reconciliation.estimatedExitFeesMad.toFixed(2)} MAD estimated exit fees. Batching smaller orders with limit orders helps minimize commission drag.`,
      });
    }

    // 6. Dividend income coverage
    if (annualPassiveIncomeMad > 0) {
      insights.push({
        id: 'dividend-engine',
        category: 'DIVIDEND',
        severity: 'positive',
        title: 'Projected forward dividend income',
        metricLabel: `${Math.round(annualPassiveIncomeMad / 12).toLocaleString('en-US')} MAD/mo`,
        detail:
          subscriptionCoveragePercent > 0
            ? `Current holdings project ${Math.round(annualPassiveIncomeMad).toLocaleString('en-US')} MAD/year in dividends, covering ${subscriptionCoveragePercent.toFixed(1)}% of your active monthly subscriptions.`
            : `Current holdings project ${Math.round(annualPassiveIncomeMad).toLocaleString('en-US')} MAD/year in dividends based on configured annual dividend rates.`,
      });
    }

    return insights.slice(0, 6);
  }

  /**
   * Computes net contributed capital for a single wallet:
   * initialBalance + Transfer in - Transfer out (excluding reconciliation adjustments).
   */
  private computeWalletNetCapitalMad(
    wallet: { id: string; initialBalance?: string | number | null },
    transactions: Array<{
      type?: string | null;
      amount?: string | number | null;
      category?: string | null;
      walletId?: string | null;
      destinationWalletId?: string | null;
      toWalletId?: string | null;
    }>
  ): number {
    let net = parseFloat(String(wallet.initialBalance ?? '0')) || 0;
    for (const tx of transactions) {
      if (isReconciliationCategory(tx.category)) continue;
      if (tx.type !== 'Transfer') continue;
      const amt = Math.abs(parseFloat(String(tx.amount ?? '0')) || 0);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      const srcId = tx.walletId || null;
      const dstId = tx.destinationWalletId || tx.toWalletId || null;
      if (dstId === wallet.id && srcId !== wallet.id) {
        net += amt;
      } else if (srcId === wallet.id && dstId !== wallet.id) {
        net -= amt;
      }
    }
    return round2(net);
  }

  /**
   * Read-only Binance account overview endpoint handler
   */
  async getBinanceAccountOverview(userId: string, forceRefresh = false) {
    const [rates, dbUser, rawWallets, allTransactions] = await Promise.all([
      this.getExchangeRates(),
      userId ? userRepository.findById(userId) : Promise.resolve(null),
      walletRepository.findAllByUserId(userId),
      transactionRepository.findAllByUserId(userId),
    ]);

    const allowServerBinance = dbUser?.role === 'owner';
    const liveQuotes: ExternalStockQuoteMap = allowServerBinance
      ? await this.fetchLiveStockQuotes(COMMON_BINANCE_STOCK_TICKERS, forceRefresh)
      : {};

    let linkedWallet: { id: string; name: string; balanceMad: number } | null = null;
    if (dbUser) {
      try {
        const kpis = await kpiService.getKpisForUser(dbUser);
        const invAccounts = (kpis.accounts || []).filter((a) => a.type === 'Investment');
        const target =
          invAccounts.find((a) => a.name.toLowerCase().includes('binance')) ||
          invAccounts.find((a) => a.name.toLowerCase().includes('crypto')) ||
          invAccounts[0];
        if (target) {
          linkedWallet = {
            id: target.id,
            name: target.name,
            balanceMad: Number(target.balance) || 0,
          };
        }
      } catch {
        // Ignore KPI lookup failure
      }
    }

    const linkedWalletEntity = linkedWallet
      ? rawWallets.find((w) => w.id === linkedWallet!.id) || null
      : null;
    const initialCapitalMad = linkedWalletEntity
      ? Math.max(0, this.computeWalletNetCapitalMad(linkedWalletEntity, allTransactions))
      : Math.max(0, linkedWallet?.balanceMad || 0);

    return await binanceService.getAccountOverview(rates, {
      forceRefresh,
      linkedWallet,
      externalStockQuotes: liveQuotes,
      initialCapitalMad,
      allowServerCredentials: allowServerBinance,
    });
  }

  /**
   * Read-only unified Binance trade, order, open-order, unsettled cash, and corporate-action history.
   * Strictly gated to owner accounts when reading server-side Binance credentials.
   */
  async getBinanceTradeHistory(
    userId: string,
    options?: {
      days?: number;
      symbol?: string;
      side?: 'BUY' | 'SELL';
      limit?: number;
      forceRefresh?: boolean;
    }
  ): Promise<BinanceTradeHistoryPayload> {
    const [rates, dbUser] = await Promise.all([
      this.getExchangeRates(),
      userId ? userRepository.findById(userId) : Promise.resolve(null),
    ]);

    const allowServerCredentials = dbUser?.role === 'owner';
    const rawSym = options?.symbol ? options.symbol.trim().toUpperCase() : '';
    const normalizedSym = rawSym
      ? normalizeBinanceAssetSymbol(rawSym).normalizedTicker || normalizeStockTicker(rawSym) || rawSym
      : '';
    const lookupTickers = allowServerCredentials
      ? Array.from(
          new Set(
            normalizedSym
              ? [...COMMON_BINANCE_STOCK_TICKERS, normalizedSym]
              : COMMON_BINANCE_STOCK_TICKERS
          )
        )
      : [];
    const liveQuotes: ExternalStockQuoteMap =
      lookupTickers.length > 0
        ? await this.fetchLiveStockQuotes(lookupTickers, options?.forceRefresh)
        : {};

    return await binanceService.getUnifiedTradeHistory(rates, {
      days: options?.days,
      symbol: options?.symbol,
      side: options?.side,
      limit: options?.limit,
      forceRefresh: options?.forceRefresh,
      externalStockQuotes: liveQuotes,
      allowServerCredentials,
    });
  }

  private stableNumericId(seed: string, fallback: number): number {
    if (!seed) return fallback;
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return Math.abs(hash >>> 0) + 1;
  }

  /**
   * Read-only personal trade & position forensics for any Spot, Funding, Stock, or Equity symbol.
   * Never fabricates synthetic holding or benchmark trades when no executions exist.
   */
  async getBinanceSymbolTrades(
    symbol: string,
    options?: {
      limit?: number;
      startTime?: number;
      endTime?: number;
      fromId?: number;
      forceRefresh?: boolean;
    },
    userId?: string
  ) {
    const rawTrimmed = String(symbol || '').trim().toUpperCase();
    const normalizedSym = binanceService.validateSymbol(rawTrimmed);
    const { baseAsset, quoteAsset } = binanceService.splitSymbol(normalizedSym);
    const hasStructuredSeparator = rawTrimmed.includes('_') || rawTrimmed.includes('.');
    const cleanBase = hasStructuredSeparator
      ? normalizeBinanceAssetSymbol(rawTrimmed).normalizedTicker ||
        normalizeStockTicker(rawTrimmed) ||
        baseAsset
      : normalizeBinanceAssetSymbol(baseAsset).normalizedTicker ||
        normalizeStockTicker(baseAsset) ||
        baseAsset;
    const limit = Math.min(500, Math.max(1, Math.floor(Number(options?.limit) || 100)));

    const [rates, ownerUser] = await Promise.all([
      this.getExchangeRates(),
      userId ? userRepository.findById(userId) : Promise.resolve(null),
    ]);
    const allowServerCredentials = ownerUser?.role === 'owner';

    const lookupTickers = Array.from(
      new Set(
        [
          ...(allowServerCredentials ? COMMON_BINANCE_STOCK_TICKERS : []),
          cleanBase,
          baseAsset,
        ].filter(Boolean)
      )
    );
    const liveQuotes = await this.fetchLiveStockQuotes(lookupTickers, options?.forceRefresh);

    const hasCursorFilter = Boolean(
      options?.startTime || options?.endTime || options?.fromId !== undefined
    );

    const [spotResult, unifiedHistory] = await Promise.all([
      binanceService.getPersonalTradesForSymbol(normalizedSym, rates, {
        ...options,
        externalStockQuotes: liveQuotes,
        allowServerCredentials,
      }),
      allowServerCredentials && !hasCursorFilter
        ? binanceService
            .getUnifiedTradeHistory(rates, {
              days: 365,
              symbol: cleanBase,
              limit: 500,
              forceRefresh: options?.forceRefresh,
              externalStockQuotes: liveQuotes,
              allowServerCredentials,
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const now = Date.now();
    const catalogItem = CURATED_STOCK_CATALOG.find(
      (c) => c.ticker.toUpperCase() === cleanBase || c.ticker.toUpperCase() === baseAsset
    );
    const liveStock = liveQuotes[cleanBase] || liveQuotes[baseAsset];
    const divYield = catalogItem?.dividendYieldPercent ?? liveStock?.dividendYieldPercent ?? 0;

    const toUsd = (amount: number, currency: string, fxToMad?: number): number => {
      const c = currency.toUpperCase();
      if (c === 'USD' || c === 'USDT' || c === 'USDC' || c === 'FDUSD') return amount;
      const toMad = fxToMad && fxToMad > 0 ? amount * fxToMad : this.toMad(amount, c, rates);
      return rates.USD_TO_MAD > 0 ? toMad / rates.USD_TO_MAD : amount;
    };

    const quoteNativePrice = liveStock?.price || catalogItem?.price || 0;
    const quoteCurrency = (liveStock?.currency || catalogItem?.currency || 'USD').toUpperCase();
    const quotePriceUsd = quoteNativePrice > 0 ? toUsd(quoteNativePrice, quoteCurrency) : 0;

    const mergedBinance = [
      ...spotResult.trades,
      ...(unifiedHistory?.trades || []),
    ].filter((t) => {
      if (t.tradeSource === 'BENCHMARK') return false;
      const tBase =
        normalizeBinanceAssetSymbol(t.rawSymbol || t.baseAsset).normalizedTicker ||
        t.baseAsset.toUpperCase();
      return tBase === cleanBase || t.symbol.toUpperCase() === normalizedSym;
    });

    if (mergedBinance.length > 0) {
      if ((unifiedHistory?.trades?.length || 0) === 0) {
        return spotResult;
      }
      const rawFills: RawNormalizedFill[] = mergedBinance.map((t, idx) => ({
        externalId: t.externalId || `${t.tradeSource || 'SPOT'}:${t.symbol}:${t.id}:${idx}`,
        id: Number.isSafeInteger(t.id) && t.id > 0 ? t.id : this.stableNumericId(t.externalId || `${t.time}:${idx}`, idx + 1),
        orderId: Number.isSafeInteger(t.orderId) && t.orderId > 0 ? t.orderId : this.stableNumericId(t.orderIdStr || `${t.time}:${idx}`, idx + 1),
        orderIdStr: t.orderIdStr || String(t.orderId),
        symbol: t.symbol,
        rawSymbol: t.rawSymbol,
        baseAsset: cleanBase,
        quoteAsset: t.quoteAsset || quoteAsset,
        side: t.side === 'SELL' ? 'SELL' : 'BUY',
        orderType: t.orderType,
        session: t.session,
        price: t.price,
        qty: t.qty,
        quoteQty: t.quoteQty,
        quoteQtyUsd: t.quoteQtyUsd,
        commission: t.commission,
        commissionAsset: t.commissionAsset,
        commissionUsd: t.commissionUsd,
        feeSource: t.feeSource || (t.commissionUsd > 0 ? 'exact' : 'unknown'),
        time: t.time,
        isMaker: t.isMaker,
        tradeSource: t.tradeSource || 'SPOT',
      }));
      const deduped = dedupeNormalizedFills(rawFills);
      const isStock = classifyAssetClass({ ticker: cleanBase }) === 'STOCK' || hasStructuredSeparator;
      const markPriceUsd =
        quotePriceUsd ||
        mergedBinance.find((t) => t.currentMarketPriceUsd > 0)?.currentMarketPriceUsd ||
        0;
      const accounting = computeSymbolTradeAccounting(deduped, markPriceUsd, rates.USD_TO_MAD, {
        symbol: normalizedSym,
        baseAsset: cleanBase,
        quoteAsset,
        estimatedExitFeeRate: isStock ? 0 : 0.001,
        dividendYieldPercent: divYield,
        nowMs: now,
      });
      return {
        trades: accounting.trades.slice(0, limit),
        summary: accounting.summary,
      };
    }

    // Fall back strictly to real logged manual BUY/SELL orders for this user
    if (userId) {
      const [rawPositions, rawOrders] = await Promise.all([
        investmentRepository.findAllPositionsByUserId(userId),
        investmentRepository.findAllOrdersByUserId(userId),
      ]);

      const matchingPos = rawPositions.find((p) => {
        const pt = p.ticker.toUpperCase();
        return pt === cleanBase || pt === baseAsset || normalizeStockTicker(pt) === cleanBase;
      });
      const matchingOrders = rawOrders.filter((o) => {
        if (o.action !== 'BUY' && o.action !== 'SELL') return false;
        const ot = (o.ticker || '').toUpperCase();
        return (
          ot === cleanBase ||
          ot === baseAsset ||
          normalizeStockTicker(ot) === cleanBase ||
          Boolean(matchingPos && o.positionId === matchingPos.id)
        );
      });

      if (matchingOrders.length > 0) {
        const posCurrency = (matchingPos?.currency || quoteCurrency || 'USD').toUpperCase();
        const posCurrentNative =
          liveStock?.price ||
          parseFloat(matchingPos?.currentPrice || '0') ||
          catalogItem?.price ||
          0;
        const markPriceUsd =
          posCurrentNative > 0 ? toUsd(posCurrentNative, liveStock ? quoteCurrency : posCurrency) : quotePriceUsd;

        const manualFills: RawNormalizedFill[] = [];
        for (let idx = 0; idx < matchingOrders.length; idx++) {
          const ord = matchingOrders[idx];
          const ordShares = parseFloat(String(ord.shares || '0')) || 0;
          const ordPriceNative = parseFloat(String(ord.pricePerShare || '0')) || 0;
          if (ordShares <= 0 || ordPriceNative < 0) continue;

          const ordCurrency = (ord.currency || posCurrency || 'USD').toUpperCase();
          const fxRate =
            parseFloat(String(ord.exchangeRateUsed || '0')) ||
            this.rateForCurrency(ordCurrency, rates);
          const ordPriceUsd = toUsd(ordPriceNative, ordCurrency, fxRate);
          const ordQuoteUsd = ordShares * ordPriceUsd;
          const feeNative = Math.max(0, parseFloat(String((ord as any).feeNative || '0')) || 0);
          const taxNative = Math.max(0, parseFloat(String((ord as any).taxNative || '0')) || 0);
          const totalFeeNative = feeNative + taxNative;
          const feeUsd = toUsd(totalFeeNative, ordCurrency, fxRate);
          const ordTime = new Date(ord.executedAt || now).getTime() || now;
          const numId = this.stableNumericId(ord.id || `${ordTime}:${idx}`, idx + 1);

          manualFills.push({
            externalId: `MANUAL:${ord.id || `${ordTime}:${idx}`}`,
            id: numId,
            orderId: numId,
            orderIdStr: String(ord.id || numId),
            symbol: normalizedSym,
            rawSymbol: (ord.ticker || cleanBase).toUpperCase(),
            baseAsset: cleanBase,
            quoteAsset: ordCurrency,
            side: ord.action === 'SELL' ? 'SELL' : 'BUY',
            price: ordPriceNative,
            qty: ordShares,
            quoteQty: ordShares * ordPriceNative,
            quoteQtyUsd: ordQuoteUsd,
            commission: totalFeeNative,
            commissionAsset: ordCurrency,
            commissionUsd: feeUsd,
            feeSource: 'exact',
            time: ordTime,
            isMaker: false,
            tradeSource: 'MANUAL',
          });
        }

        if (manualFills.length > 0) {
          const accounting = computeSymbolTradeAccounting(manualFills, markPriceUsd, rates.USD_TO_MAD, {
            symbol: normalizedSym,
            baseAsset: cleanBase,
            quoteAsset: posCurrency,
            estimatedExitFeeRate: 0,
            dividendYieldPercent: divYield,
            nowMs: now,
          });
          const filteredTrades = accounting.trades
            .filter((t) => {
              if (options?.startTime && t.time < options.startTime) return false;
              if (options?.endTime && t.time > options.endTime) return false;
              return true;
            })
            .slice(0, limit);
          return {
            trades: filteredTrades,
            summary: accounting.summary,
          };
        }
      }
    }

    return spotResult;
  }

  private parseOptionalNonNegativeNumber(value: unknown, label: string): number | null {
    if (value === null || value === undefined || value === '') return null;
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0 || num > 1_000_000_000) {
      throw new Error(`${label} must be a valid non-negative number.`);
    }
    return num;
  }

  private parsePositiveAmount(value: unknown, label: string): number {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0 || num > 1_000_000_000) {
      throw new Error(`${label} must be a valid amount greater than 0.`);
    }
    return round2(num);
  }

  private async assertOwnedWallet(userId: string, walletId: string, label = 'Wallet') {
    const cleanId = typeof walletId === 'string' ? walletId.trim() : '';
    if (!UUID_PATTERN.test(cleanId)) {
      throw new Error(`Invalid ${label.toLowerCase()} ID.`);
    }
    const wallet = await walletRepository.findById(cleanId, userId);
    if (!wallet) {
      throw new Error(`${label} not found.`);
    }
    return wallet;
  }

  /**
   * Aligns an Investment wallet's recorded ledger cash balance to a real-world broker/Binance
   * balance by posting an isolated reconciliation adjustment transaction instead of mutating
   * opening capital (`initialBalance`). Net Capital Contributed and Safe-to-Spend stay intact.
   */
  async reconcileWalletBalance(
    userId: string,
    payload: {
      walletId: string;
      targetBalanceMad: number;
      notes?: string;
    }
  ) {
    const wallet = await this.assertOwnedWallet(userId, payload.walletId, 'Investment wallet');
    if ((wallet.type || '').toLowerCase() !== 'investment') {
      throw new Error('Only Investment wallets can be reconciled here.');
    }

    const rawTarget = Number(payload.targetBalanceMad);
    if (!Number.isFinite(rawTarget) || rawTarget < 0 || rawTarget > 1_000_000_000) {
      throw new Error('Target balance must be a valid non-negative amount.');
    }
    const targetBalanceMad = round2(rawTarget);

    const dbUser = await userRepository.findById(userId);
    if (!dbUser) {
      throw new Error('User record not found.');
    }

    const kpis = await kpiService.getKpisForUser(dbUser);
    const kpiAcc = (kpis.accounts || []).find((a) => a.id === wallet.id);
    const previousBalanceMad = round2(
      kpiAcc ? Number(kpiAcc.balance) || 0 : parseFloat(wallet.initialBalance || '0') || 0
    );
    const deltaMad = round2(targetBalanceMad - previousBalanceMad);

    if (Math.abs(deltaMad) < 0.01) {
      return {
        success: true,
        walletId: wallet.id,
        walletName: wallet.name,
        previousBalanceMad,
        targetBalanceMad,
        deltaMad: 0,
        transaction: null,
        message: `${wallet.name} is already reconciled at ${targetBalanceMad.toFixed(2)} MAD.`,
      };
    }

    const cleanNotes =
      (payload.notes || '').trim().slice(0, 300) ||
      `Live balance reconciliation (${previousBalanceMad.toFixed(2)} → ${targetBalanceMad.toFixed(2)} MAD)`;

    const transaction = await transactionService.createTransaction(userId, {
      amount: Math.abs(deltaMad),
      type: deltaMad > 0 ? 'Income' : 'Expense',
      walletId: wallet.id,
      category: RECONCILIATION_CATEGORY,
      notes: cleanNotes,
    });

    const sign = deltaMad > 0 ? '+' : '';
    return {
      success: true,
      walletId: wallet.id,
      walletName: wallet.name,
      previousBalanceMad,
      targetBalanceMad,
      deltaMad,
      transaction,
      message: `Reconciled ${wallet.name} by ${sign}${deltaMad.toFixed(2)} MAD to ${targetBalanceMad.toFixed(2)} MAD without changing net capital contributed.`,
    };
  }

  /**
   * Modes:
   *  - 'stablecoins_only': Syncs the wallet's cash reserve to match Binance Spot/Funding free Stablecoins/Fiat
   *  - 'full_spot_balance': Syncs the wallet's balance to match the entire Binance Combined account value in MAD
   */
  async syncBinanceWithWallet(
    userId: string,
    payload: {
      walletId?: string;
      mode?: 'stablecoins_only' | 'full_spot_balance';
    }
  ) {
    const [rates, dbUser, liveQuotes] = await Promise.all([
      this.getExchangeRates(),
      userRepository.findById(userId),
      this.fetchLiveStockQuotes(COMMON_BINANCE_STOCK_TICKERS, true),
    ]);
    if (!dbUser) {
      throw new Error('User record not found.');
    }

    const overview = await binanceService.getAccountOverview(rates, {
      forceRefresh: true,
      externalStockQuotes: liveQuotes,
      allowServerCredentials: dbUser.role === 'owner',
    });
    if (!overview.isConfigured || !overview.connected) {
      throw new Error(
        overview.statusMessage ||
          'Binance API is not connected. Configure Binance read-only credentials on the server first.'
      );
    }

    const mode = payload.mode === 'full_spot_balance' ? 'full_spot_balance' : 'stablecoins_only';
    const targetBalanceMad = round2(
      mode === 'full_spot_balance' ? overview.totalCombinedValueMad : overview.stablecoinReserveMad
    );

    const allWallets = await walletRepository.findAllByUserId(userId);
    let targetWallet = payload.walletId
      ? await this.assertOwnedWallet(userId, payload.walletId, 'Investment wallet')
      : allWallets.find((w) => w.type === 'Investment' && w.name.toLowerCase().includes('binance')) ||
        allWallets.find((w) => w.type === 'Investment');

    if (targetWallet && (targetWallet.type || '').toLowerCase() !== 'investment') {
      throw new Error('Selected wallet must be an Investment wallet.');
    }

    if (!targetWallet) {
      targetWallet = await walletRepository.create({
        userId,
        name: 'Binance Spot',
        type: 'Investment',
        isMain: false,
        initialBalance: targetBalanceMad.toFixed(2),
      });
      return {
        success: true,
        wallet: targetWallet,
        walletId: targetWallet.id,
        walletName: targetWallet.name,
        previousBalanceMad: 0,
        syncedBalanceMad: targetBalanceMad,
        deltaMad: targetBalanceMad,
        adjustmentMad: targetBalanceMad,
        binanceSpotValueMad: round2(overview.totalCombinedValueMad),
        binanceStablecoinReserveMad: round2(overview.stablecoinReserveMad),
        mode,
        message: `Created "${targetWallet.name}" Investment wallet and synced to ${targetBalanceMad.toFixed(2)} MAD.`,
      };
    }

    const recon = await this.reconcileWalletBalance(userId, {
      walletId: targetWallet.id,
      targetBalanceMad,
      notes:
        mode === 'stablecoins_only'
          ? 'Binance live cash sync (stablecoins & fiat)'
          : `Binance live combined account sync ($${overview.totalCombinedValueUsd.toFixed(2)})`,
    });

    return {
      success: true,
      wallet: targetWallet,
      walletId: targetWallet.id,
      walletName: targetWallet.name,
      previousBalanceMad: recon.previousBalanceMad,
      syncedBalanceMad: recon.targetBalanceMad,
      deltaMad: recon.deltaMad,
      adjustmentMad: recon.deltaMad,
      binanceSpotValueMad: round2(overview.totalCombinedValueMad),
      binanceStablecoinReserveMad: round2(overview.stablecoinReserveMad),
      mode,
      message:
        mode === 'stablecoins_only'
          ? `Synced ${targetWallet.name} cash reserve to ${targetBalanceMad.toFixed(2)} MAD (Binance Stablecoins/Fiat).`
          : `Synced ${targetWallet.name} to ${targetBalanceMad.toFixed(2)} MAD ($${overview.totalCombinedValueUsd.toFixed(2)} Live Binance Value).`,
    };
  }

  async logWalletCapitalTransfer(
    userId: string,
    payload: {
      direction: 'deposit' | 'withdrawal';
      bankWalletId?: string;
      investmentWalletId?: string;
      amountMad: number;
      notes?: string;
      channel?: string;
      receivedAmount?: number;
      receivedAsset?: string;
      spotUsdToMad?: number;
      feeAmount?: number;
      externalOrderId?: string;
      receiptNotes?: string;
    }
  ) {
    const amountMad = this.parsePositiveAmount(payload.amountMad, 'Transfer amount');
    const cleanNotes = (payload.notes || '').trim().slice(0, 300);
    const direction = payload.direction === 'withdrawal' ? 'withdrawal' : 'deposit';

    const persistReceiptIfProvided = async (transactionId?: string | null) => {
      if (!transactionId || !payload.receivedAmount || payload.receivedAmount <= 0) return null;
      return await this.upsertFundingReceipt(userId, transactionId, {
        channel: payload.channel || 'P2P',
        receivedAmount: payload.receivedAmount,
        receivedAsset: payload.receivedAsset || 'USDT',
        spotUsdToMad: payload.spotUsdToMad,
        feeAmount: payload.feeAmount,
        externalOrderId: payload.externalOrderId,
        notes: payload.receiptNotes,
      });
    };

    if (direction === 'deposit') {
      const funded = await this.fundInvestmentWallet(userId, {
        sourceWalletId: payload.bankWalletId,
        destinationWalletId: payload.investmentWalletId,
        amountMad,
        notes: cleanNotes || 'Capital Deposit to Brokerage / Investment Wallet',
      });
      await persistReceiptIfProvided((funded.transaction as any)?.id);
      return {
        success: true,
        direction: 'deposit' as const,
        amountMad,
        transaction: funded.transaction,
        bankWallet: funded.sourceWallet,
        investmentWallet: funded.destinationWallet,
        sourceWallet: funded.sourceWallet,
        destinationWallet: funded.destinationWallet,
      };
    }

    const allWallets = await walletRepository.findAllByUserId(userId);
    let invWallet = payload.investmentWalletId
      ? await this.assertOwnedWallet(userId, payload.investmentWalletId, 'Investment wallet')
      : allWallets.find((w) => w.type === 'Investment');

    if (!invWallet) {
      invWallet = await walletRepository.create({
        userId,
        name: 'Brokerage Reserve',
        type: 'Investment',
        isMain: false,
        initialBalance: '0',
      });
    }

    const bankWallet = payload.bankWalletId
      ? await this.assertOwnedWallet(userId, payload.bankWalletId, 'Bank or Cash wallet')
      : allWallets.find((w) => w.type === 'Bank' && w.isMain) ||
        allWallets.find((w) => w.type === 'Bank') ||
        allWallets.find((w) => w.type === 'Cash');

    if (!bankWallet) {
      throw new Error('Destination Bank or Cash wallet not found.');
    }

    if (invWallet.id === bankWallet.id) {
      throw new Error('Source Investment wallet and destination Bank wallet must be different.');
    }

    const tx = await transactionService.createTransaction(userId, {
      walletId: invWallet.id,
      destinationWalletId: bankWallet.id,
      amount: amountMad,
      type: 'Transfer',
      category: '🔄 Transfer',
      notes: cleanNotes || `Capital Withdrawal: ${invWallet.name} → ${bankWallet.name}`,
    });
    await persistReceiptIfProvided((tx as any)?.id);

    return {
      success: true,
      direction: 'withdrawal' as const,
      amountMad,
      transaction: tx,
      bankWallet,
      investmentWallet: invWallet,
      sourceWallet: invWallet,
      destinationWallet: bankWallet,
    };
  }

  async upsertFundingReceipt(
    userId: string,
    transactionId: string,
    payload: {
      channel?: string;
      receivedAmount: number;
      receivedAsset?: string;
      spotUsdToMad?: number;
      feeAmount?: number;
      feeAsset?: string;
      externalOrderId?: string;
      notes?: string;
    }
  ): Promise<InvestmentFundingReceipt> {
    if (!UUID_PATTERN.test(transactionId)) {
      throw new Error('Invalid transaction ID.');
    }
    const ownedTx = await investmentRepository.findTransactionOwnedByUser(transactionId, userId);
    if (!ownedTx) {
      throw new Error('Capital transfer transaction not found.');
    }
    const receivedAmount = this.parsePositiveAmount(payload.receivedAmount, 'Received amount');
    const channel = normalizeFundingChannel(payload.channel);
    const receivedAsset = normalizeFundingAsset(payload.receivedAsset);
    const rates = await this.getExchangeRates(true);
    const spotUsdToMad =
      payload.spotUsdToMad && Number.isFinite(payload.spotUsdToMad) && payload.spotUsdToMad > 0
        ? payload.spotUsdToMad
        : rates.USD_TO_MAD;
    const txAmountMad = parseFloat(String(ownedTx.amount || '0')) || 0;
    const effectiveRateMad = txAmountMad > 0 && receivedAmount > 0 ? txAmountMad / receivedAmount : null;
    const feeAmount =
      payload.feeAmount !== undefined && Number.isFinite(payload.feeAmount) && payload.feeAmount >= 0
        ? payload.feeAmount
        : 0;
    const externalOrderId = payload.externalOrderId ? payload.externalOrderId.trim().slice(0, 80) : null;
    const notes = payload.notes ? payload.notes.trim().slice(0, 300) : null;

    const saved = await investmentRepository.upsertFundingReceipt({
      userId,
      transactionId,
      channel,
      receivedAmount: String(Math.round(receivedAmount * 1000000) / 1000000),
      receivedAsset,
      effectiveRateMad: effectiveRateMad ? String(Math.round(effectiveRateMad * 10000) / 10000) : null,
      spotUsdToMad: String(Math.round(spotUsdToMad * 10000) / 10000),
      feeAmount: String(Math.round(feeAmount * 1000000) / 1000000),
      feeAsset: payload.feeAsset ? payload.feeAsset.trim().slice(0, 12) : receivedAsset,
      externalOrderId,
      notes,
    });

    return {
      id: saved.id,
      transactionId: saved.transactionId,
      channel: normalizeFundingChannel(saved.channel),
      receivedAmount: parseFloat(String(saved.receivedAmount)) || receivedAmount,
      receivedAsset: normalizeFundingAsset(saved.receivedAsset),
      effectiveRateMad: saved.effectiveRateMad ? parseFloat(String(saved.effectiveRateMad)) : null,
      spotUsdToMad: saved.spotUsdToMad ? parseFloat(String(saved.spotUsdToMad)) : null,
      feeAmount: saved.feeAmount ? parseFloat(String(saved.feeAmount)) : 0,
      feeAsset: saved.feeAsset || null,
      externalOrderId: saved.externalOrderId || null,
      notes: saved.notes || null,
      updatedAt: saved.updatedAt ? new Date(saved.updatedAt).toISOString() : undefined,
    };
  }

  async deleteFundingReceipt(userId: string, transactionId: string) {
    if (!UUID_PATTERN.test(transactionId)) {
      throw new Error('Invalid transaction ID.');
    }
    const deleted = await investmentRepository.deleteFundingReceiptByTransactionId(transactionId, userId);
    return { success: true, deleted };
  }

  async upsertStockPosition(
    userId: string,
    payload: {
      ticker: string;
      companyName?: string;
      market?: StockMarketType;
      sector?: string;
      shares?: number;
      avgCostPerShare?: number;
      currentPrice?: number;
      currency?: string;
      annualDividendPerShare?: number;
      targetWeightPercent?: number;
      targetPrice?: number | null;
      alertAbove?: number | null;
      alertBelow?: number | null;
      convictionThesis?: string;
      isWatchlistOnly?: boolean;
      walletId?: string | null;
      syncWithWallet?: boolean;
    }
  ) {
    const rawInputTicker = (payload.ticker || '').trim().toUpperCase();
    const ticker = normalizeStockTicker(rawInputTicker) || rawInputTicker;
    if (!ticker || !/^[A-Z0-9._-]{1,20}$/.test(ticker)) {
      throw new Error('A valid stock ticker is required (e.g. NVDA, AAPL, VOO, ATW, JPM).');
    }

    let validatedWalletId: string | null = null;
    if (payload.walletId !== undefined && payload.walletId !== null && payload.walletId !== '') {
      const owned = await this.assertOwnedWallet(userId, payload.walletId, 'Wallet');
      validatedWalletId = owned.id;
    }

    const shares = this.parseOptionalNonNegativeNumber(payload.shares ?? 0, 'Shares') ?? 0;
    const explicitCurrentPrice = this.parseOptionalNonNegativeNumber(
      payload.currentPrice,
      'Current price'
    );
    const explicitAvgCost = this.parseOptionalNonNegativeNumber(
      payload.avgCostPerShare,
      'Average cost'
    );
    const explicitDiv = this.parseOptionalNonNegativeNumber(
      payload.annualDividendPerShare,
      'Annual dividend per share'
    );
    const targetWeight =
      this.parseOptionalNonNegativeNumber(payload.targetWeightPercent ?? 0, 'Target weight') ?? 0;
    if (targetWeight > 100) {
      throw new Error('Target weight cannot exceed 100%.');
    }
    const targetPrice = this.parseOptionalNonNegativeNumber(payload.targetPrice, 'Target buy price');
    const alertAbove = this.parseOptionalNonNegativeNumber(payload.alertAbove, 'Take-profit level');
    const alertBelow = this.parseOptionalNonNegativeNumber(payload.alertBelow, 'Stop-loss level');

    const catalogItem = CURATED_STOCK_CATALOG.find((c) => c.ticker === ticker);
    const liveMap = await this.fetchLiveStockQuotes([ticker]);
    const live = liveMap[ticker];
    const isTrueLive = Boolean(live?.price && quoteCache[ticker]?.source === 'yahoo_live');
    const rates = await this.getExchangeRates();

    const companyName = resolveCanonicalCompanyName(
      ticker,
      (payload.companyName || '').trim().slice(0, 120) ||
        live?.companyName ||
        catalogItem?.companyName ||
        ticker
    );

    const requestedMarket = payload.market || catalogItem?.market || 'US';
    if (!ALLOWED_MARKETS.has(requestedMarket)) {
      throw new Error('Unsupported market type.');
    }
    const market = requestedMarket;

    const sector = resolveStockSectorCategory({
      ticker,
      existingSector: payload.sector || catalogItem?.sector,
      companyName,
      market,
    });

    const currency = (
      payload.currency ||
      live?.currency ||
      catalogItem?.currency ||
      (market === 'BVC' ? 'MAD' : 'USD')
    )
      .trim()
      .toUpperCase();
    if (!ALLOWED_CURRENCIES.has(currency)) {
      throw new Error('Unsupported currency. Use USD, MAD, or EUR.');
    }

    // Prefer an explicit user-entered manual price over static catalog fallback quotes
    let spotPrice = 0;
    let dataSource: 'yahoo_live' | 'manual' | 'catalog_reference' = 'manual';
    if (explicitCurrentPrice !== null && explicitCurrentPrice > 0) {
      spotPrice = explicitCurrentPrice;
      dataSource = 'manual';
    } else if (isTrueLive && live && live.price > 0) {
      spotPrice = live.price;
      dataSource = 'yahoo_live';
    } else if (catalogItem?.price) {
      spotPrice = catalogItem.price;
      dataSource = 'catalog_reference';
    } else if (explicitAvgCost !== null && explicitAvgCost > 0) {
      spotPrice = explicitAvgCost;
      dataSource = 'manual';
    }

    const avgCost = explicitAvgCost !== null ? explicitAvgCost : spotPrice;
    const divPerShare =
      explicitDiv !== null ? explicitDiv : catalogItem?.annualDividendPerShare || 0;
    const isWatchlistOnly = Boolean(payload.isWatchlistOnly) || shares <= 0;
    const cleanThesis =
      payload.convictionThesis !== undefined
        ? (payload.convictionThesis || '').trim().slice(0, 1000) || null
        : catalogItem?.thesis || null;

    const existing = await investmentRepository.findPositionByTicker(ticker, userId);

    if (existing) {
      if (isWatchlistOnly) {
        const patch: Record<string, any> = {};
        if (payload.targetPrice !== undefined)
          patch.targetPrice = targetPrice !== null ? targetPrice.toString() : null;
        if (payload.alertAbove !== undefined)
          patch.alertAbove = alertAbove !== null ? alertAbove.toString() : null;
        if (payload.alertBelow !== undefined)
          patch.alertBelow = alertBelow !== null ? alertBelow.toString() : null;
        if (payload.convictionThesis !== undefined) patch.convictionThesis = cleanThesis;
        if (payload.walletId !== undefined) patch.walletId = validatedWalletId;
        if (explicitCurrentPrice !== null && explicitCurrentPrice > 0) {
          patch.currentPrice = explicitCurrentPrice.toString();
          patch.dataSource = 'manual';
          patch.priceUpdatedAt = new Date();
        }
        if (Object.keys(patch).length > 0) {
          return await investmentRepository.updatePosition(existing.id, userId, patch);
        }
        return existing;
      }

      if (
        payload.targetPrice !== undefined ||
        payload.alertAbove !== undefined ||
        payload.alertBelow !== undefined ||
        payload.targetWeightPercent !== undefined
      ) {
        const levelPatch: Record<string, any> = {};
        if (payload.targetPrice !== undefined)
          levelPatch.targetPrice = targetPrice !== null ? targetPrice.toString() : null;
        if (payload.alertAbove !== undefined)
          levelPatch.alertAbove = alertAbove !== null ? alertAbove.toString() : null;
        if (payload.alertBelow !== undefined)
          levelPatch.alertBelow = alertBelow !== null ? alertBelow.toString() : null;
        if (payload.targetWeightPercent !== undefined)
          levelPatch.targetWeightPercent = targetWeight.toString();
        await investmentRepository.updatePosition(existing.id, userId, levelPatch);
      }

      return await this.executeOrder(userId, {
        positionId: existing.id,
        action: 'BUY',
        shares,
        pricePerShare: avgCost,
        walletId: validatedWalletId || existing.walletId || null,
        syncWithWallet: Boolean(payload.syncWithWallet && (validatedWalletId || existing.walletId)),
        notes: cleanThesis || 'Added shares to position',
      });
    }

    const createdPosition = await investmentRepository.createPosition({
      userId,
      walletId: validatedWalletId,
      ticker,
      companyName,
      market,
      sector,
      shares: shares.toString(),
      avgCostPerShare: avgCost.toString(),
      currentPrice: spotPrice.toString(),
      currency,
      annualDividendPerShare: divPerShare.toString(),
      targetWeightPercent: targetWeight.toString(),
      targetPrice: targetPrice !== null ? targetPrice.toString() : null,
      alertAbove: alertAbove !== null ? alertAbove.toString() : null,
      alertBelow: alertBelow !== null ? alertBelow.toString() : null,
      dataSource,
      priceUpdatedAt: new Date(),
      convictionThesis: cleanThesis,
      isWatchlistOnly,
    });

    if (!isWatchlistOnly && shares > 0 && avgCost > 0) {
      const totalNative = shares * avgCost;
      const fxRate = this.rateForCurrency(currency, rates);
      const totalMad = round2(totalNative * fxRate);

      let linkedTransactionId: string | null = null;
      if (payload.syncWithWallet && validatedWalletId && totalMad > 0) {
        const tx = await transactionService.createTransaction(userId, {
          walletId: validatedWalletId,
          amount: totalMad,
          type: 'Expense',
          category: '📈 Investments',
          notes: `Stock Buy: ${Number(shares.toFixed(4))} sh of ${ticker} (${companyName}) @ ${avgCost.toFixed(2)} ${currency}`,
        });
        linkedTransactionId = tx.id;
      }

      await investmentRepository.createOrder({
        userId,
        positionId: createdPosition.id,
        walletId: validatedWalletId,
        linkedTransactionId,
        action: 'BUY',
        shares: shares.toString(),
        pricePerShare: avgCost.toString(),
        totalNativeAmount: totalNative.toFixed(2),
        totalMadAmount: totalMad.toFixed(2),
        exchangeRateUsed: fxRate.toFixed(4),
        feeNative: '0',
        taxNative: '0',
        accountSource: 'manual',
        realizedPnlMad: '0',
        notes: `Initial position in ${ticker}`,
      });
    }

    return createdPosition;
  }

  async updateStockPosition(
    userId: string,
    positionId: string,
    payload: {
      companyName?: string;
      market?: StockMarketType;
      sector?: string;
      shares?: number;
      avgCostPerShare?: number;
      currentPrice?: number;
      currency?: string;
      annualDividendPerShare?: number;
      targetWeightPercent?: number;
      targetPrice?: number | null;
      alertAbove?: number | null;
      alertBelow?: number | null;
      convictionThesis?: string | null;
      walletId?: string | null;
      isWatchlistOnly?: boolean;
    }
  ) {
    if (!UUID_PATTERN.test(positionId)) {
      throw new Error('Invalid position ID.');
    }
    const existing = await investmentRepository.findPositionById(positionId, userId);
    if (!existing) throw new Error('Stock position not found');

    const updateData: Record<string, any> = {};
    if (payload.companyName !== undefined) {
      updateData.companyName = payload.companyName.trim().slice(0, 120) || existing.ticker;
    }
    if (payload.market !== undefined) {
      if (!ALLOWED_MARKETS.has(payload.market)) throw new Error('Unsupported market type.');
      updateData.market = payload.market;
    }
    if (payload.sector !== undefined) updateData.sector = payload.sector.trim().slice(0, 80);
    if (payload.shares !== undefined) {
      const shares = this.parseOptionalNonNegativeNumber(payload.shares, 'Shares') ?? 0;
      updateData.shares = String(shares);
      updateData.isWatchlistOnly = shares <= 0;
    }
    if (payload.avgCostPerShare !== undefined) {
      const avgCost =
        this.parseOptionalNonNegativeNumber(payload.avgCostPerShare, 'Average cost') ?? 0;
      updateData.avgCostPerShare = String(avgCost);
    }
    if (payload.currentPrice !== undefined) {
      const price =
        this.parseOptionalNonNegativeNumber(payload.currentPrice, 'Current price') ?? 0;
      updateData.currentPrice = String(price);
      updateData.dataSource = 'manual';
      updateData.priceUpdatedAt = new Date();
    }
    if (payload.currency !== undefined) {
      const cur = payload.currency.trim().toUpperCase();
      if (!ALLOWED_CURRENCIES.has(cur)) throw new Error('Unsupported currency. Use USD, MAD, or EUR.');
      updateData.currency = cur;
    }
    if (payload.annualDividendPerShare !== undefined) {
      const div =
        this.parseOptionalNonNegativeNumber(
          payload.annualDividendPerShare,
          'Annual dividend per share'
        ) ?? 0;
      updateData.annualDividendPerShare = String(div);
    }
    if (payload.targetWeightPercent !== undefined) {
      const w =
        this.parseOptionalNonNegativeNumber(payload.targetWeightPercent, 'Target weight') ?? 0;
      if (w > 100) throw new Error('Target weight cannot exceed 100%.');
      updateData.targetWeightPercent = String(w);
    }
    if (payload.targetPrice !== undefined) {
      const tp = this.parseOptionalNonNegativeNumber(payload.targetPrice, 'Target buy price');
      updateData.targetPrice = tp !== null ? String(tp) : null;
    }
    if (payload.alertAbove !== undefined) {
      const aa = this.parseOptionalNonNegativeNumber(payload.alertAbove, 'Take-profit level');
      updateData.alertAbove = aa !== null ? String(aa) : null;
    }
    if (payload.alertBelow !== undefined) {
      const ab = this.parseOptionalNonNegativeNumber(payload.alertBelow, 'Stop-loss level');
      updateData.alertBelow = ab !== null ? String(ab) : null;
    }
    if (payload.convictionThesis !== undefined) {
      updateData.convictionThesis =
        payload.convictionThesis === null
          ? null
          : payload.convictionThesis.trim().slice(0, 1000) || null;
    }
    if (payload.walletId !== undefined) {
      if (payload.walletId === null || payload.walletId === '') {
        updateData.walletId = null;
      } else {
        const owned = await this.assertOwnedWallet(userId, payload.walletId, 'Wallet');
        updateData.walletId = owned.id;
      }
    }
    if (payload.isWatchlistOnly !== undefined) {
      updateData.isWatchlistOnly = Boolean(payload.isWatchlistOnly);
    }

    return await investmentRepository.updatePosition(positionId, userId, updateData);
  }

  async deleteStockPosition(userId: string, positionId: string) {
    if (!UUID_PATTERN.test(positionId)) {
      throw new Error('Invalid position ID.');
    }
    const existing = await investmentRepository.findPositionById(positionId, userId);
    if (!existing) throw new Error('Stock position not found');
    await investmentRepository.deletePosition(positionId, userId);
    return { success: true };
  }

  async executeOrder(
    userId: string,
    payload: {
      positionId?: string;
      ticker?: string;
      action: StockOrderAction;
      shares?: number;
      pricePerShare?: number;
      totalNativeAmount?: number;
      feeNative?: number;
      taxNative?: number;
      executedAt?: string | Date;
      walletId?: string | null;
      syncWithWallet?: boolean;
      notes?: string;
    }
  ) {
    const action = payload.action;
    if (action !== 'BUY' && action !== 'SELL' && action !== 'DIVIDEND') {
      throw new Error('Order action must be BUY, SELL, or DIVIDEND.');
    }

    if (payload.positionId && !UUID_PATTERN.test(payload.positionId)) {
      throw new Error('Invalid position ID.');
    }

    let explicitWalletId: string | null | undefined = undefined;
    if (payload.walletId !== undefined) {
      if (payload.walletId === null || payload.walletId === '') {
        explicitWalletId = null;
      } else {
        const owned = await this.assertOwnedWallet(userId, payload.walletId, 'Wallet');
        explicitWalletId = owned.id;
      }
    }

    const feeNative = this.parseOptionalNonNegativeNumber(payload.feeNative ?? 0, 'Fee') ?? 0;
    const taxNative = this.parseOptionalNonNegativeNumber(payload.taxNative ?? 0, 'Tax') ?? 0;

    let executedAt = new Date();
    if (payload.executedAt !== undefined && payload.executedAt !== null && payload.executedAt !== '') {
      const parsed = new Date(payload.executedAt);
      const yr = parsed.getUTCFullYear();
      if (Number.isNaN(parsed.getTime()) || yr < 1970 || yr > 2100) {
        throw new Error('Please provide a valid execution date.');
      }
      executedAt = parsed;
    }

    const cleanNotes =
      payload.notes !== undefined ? (payload.notes || '').trim().slice(0, 500) || null : null;

    let position = payload.positionId
      ? await investmentRepository.findPositionById(payload.positionId, userId)
      : null;

    if (!position && payload.ticker) {
      const cleanTicker = normalizeStockTicker(payload.ticker) || payload.ticker.trim().toUpperCase();
      position = await investmentRepository.findPositionByTicker(cleanTicker, userId);
    }

    if (!position && payload.ticker && action === 'BUY') {
      const created = await this.upsertStockPosition(userId, {
        ticker: payload.ticker,
        shares: 0,
        currentPrice: payload.pricePerShare,
        walletId: explicitWalletId ?? null,
        syncWithWallet: false,
        isWatchlistOnly: true,
      });
      position = await investmentRepository.findPositionById((created as any).id, userId);
    }

    if (!position) {
      throw new Error('Stock position not found');
    }

    const rates = await this.getExchangeRates();
    const currency = (position.currency || 'USD').toUpperCase();
    const fxRate = this.rateForCurrency(currency, rates);

    const currentShares = parseFloat(position.shares || '0') || 0;
    const currentAvgCost = parseFloat(position.avgCostPerShare || '0') || 0;

    let shares = this.parseOptionalNonNegativeNumber(payload.shares ?? 0, 'Shares') ?? 0;
    let pricePerShare =
      this.parseOptionalNonNegativeNumber(
        payload.pricePerShare ?? position.currentPrice ?? currentAvgCost ?? 0,
        'Price per share'
      ) ?? 0;
    let totalNativeAmount =
      this.parseOptionalNonNegativeNumber(payload.totalNativeAmount ?? 0, 'Total amount') ?? 0;

    if (action === 'BUY' || action === 'SELL') {
      if (shares <= 0 && totalNativeAmount > 0 && pricePerShare > 0) {
        shares = totalNativeAmount / pricePerShare;
      } else if (totalNativeAmount <= 0 && shares > 0 && pricePerShare > 0) {
        totalNativeAmount = shares * pricePerShare;
      }
      if (shares <= 0 || pricePerShare <= 0) {
        throw new Error(`Please provide valid shares and price per share for ${action} order.`);
      }
    } else if (action === 'DIVIDEND') {
      if (totalNativeAmount <= 0) {
        const divPerShare = parseFloat(position.annualDividendPerShare || '0') || 0;
        if (divPerShare > 0 && currentShares > 0) {
          totalNativeAmount = (currentShares * divPerShare) / 4;
        } else {
          throw new Error('Please specify the dividend payout amount received.');
        }
      }
      shares = currentShares;
      pricePerShare = currentShares > 0 ? totalNativeAmount / currentShares : 0;
    }

    const totalMadAmount = round2(totalNativeAmount * fxRate);
    const feeAndTaxMad = (feeNative + taxNative) * fxRate;
    const targetWalletId =
      explicitWalletId !== undefined ? explicitWalletId : position.walletId || null;
    const shouldSyncWallet = payload.syncWithWallet !== false && Boolean(targetWalletId);

    // Avoid overwriting today's quote when logging a backdated historical order (>24h old)
    const isRecentExecution = Date.now() - executedAt.getTime() < 24 * 60 * 60 * 1000;
    const storedPrice = parseFloat(position.currentPrice || '0') || 0;

    let realizedPnlMad = 0;
    let linkedTransactionId: string | null = null;

    if (action === 'BUY') {
      const newShares = currentShares + shares;
      const newAvgCost =
        newShares > 0
          ? (currentShares * currentAvgCost + shares * pricePerShare) / newShares
          : pricePerShare;

      const posPatch: Record<string, any> = {
        shares: newShares.toString(),
        avgCostPerShare: newAvgCost.toFixed(4),
        isWatchlistOnly: false,
        walletId: targetWalletId || position.walletId,
      };
      if (isRecentExecution || storedPrice <= 0) {
        posPatch.currentPrice = pricePerShare.toFixed(4);
      }
      await investmentRepository.updatePosition(position.id, userId, posPatch);

      const cashOutflowMad = round2(totalMadAmount + feeAndTaxMad);
      if (shouldSyncWallet && targetWalletId && cashOutflowMad > 0) {
        const tx = await transactionService.createTransaction(userId, {
          walletId: targetWalletId,
          amount: cashOutflowMad,
          type: 'Expense',
          category: '📈 Investments',
          transaction_date: executedAt.toISOString(),
          notes:
            cleanNotes ||
            `Bought ${Number(shares.toFixed(4))} ${position.ticker} @ ${pricePerShare.toFixed(2)} ${currency}`,
        });
        linkedTransactionId = tx.id;
      }
    } else if (action === 'SELL') {
      if (shares > currentShares + 0.0001) {
        throw new Error(
          `Cannot sell ${shares} shares of ${position.ticker}; you currently hold ${currentShares} shares.`
        );
      }

      const realizedNative = (pricePerShare - currentAvgCost) * shares;
      realizedPnlMad = round2(realizedNative * fxRate - feeAndTaxMad);
      const remainingShares = Math.max(0, currentShares - shares);

      const posPatch: Record<string, any> = {
        shares: remainingShares.toString(),
        isWatchlistOnly: remainingShares <= 0.00001,
      };
      if (isRecentExecution || storedPrice <= 0) {
        posPatch.currentPrice = pricePerShare.toFixed(4);
      }
      await investmentRepository.updatePosition(position.id, userId, posPatch);

      const cashInflowMad = round2(Math.max(0, totalMadAmount - feeAndTaxMad));
      if (shouldSyncWallet && targetWalletId && cashInflowMad > 0) {
        const pnlSign = realizedPnlMad >= 0 ? '+' : '';
        const tx = await transactionService.createTransaction(userId, {
          walletId: targetWalletId,
          amount: cashInflowMad,
          type: 'Income',
          category: 'Investment Returns & Capital Gains',
          transaction_date: executedAt.toISOString(),
          notes:
            cleanNotes ||
            `Sold ${Number(shares.toFixed(4))} ${position.ticker} @ ${pricePerShare.toFixed(2)} ${currency} (${pnlSign}${realizedPnlMad.toFixed(0)} MAD net P&L)`,
        });
        linkedTransactionId = tx.id;
      }
    } else if (action === 'DIVIDEND') {
      const cashInflowMad = round2(Math.max(0, totalMadAmount - feeAndTaxMad));
      if (shouldSyncWallet && targetWalletId && cashInflowMad > 0) {
        const tx = await transactionService.createTransaction(userId, {
          walletId: targetWalletId,
          amount: cashInflowMad,
          type: 'Income',
          category: '📈 Investment Returns / Dividends',
          transaction_date: executedAt.toISOString(),
          notes:
            cleanNotes || `Cash Dividend from ${position.ticker} (${position.companyName})`,
        });
        linkedTransactionId = tx.id;
      }
    }

    const order = await investmentRepository.createOrder({
      userId,
      positionId: position.id,
      walletId: targetWalletId,
      linkedTransactionId,
      action,
      shares: shares.toFixed(4),
      pricePerShare: pricePerShare.toFixed(4),
      totalNativeAmount: totalNativeAmount.toFixed(2),
      totalMadAmount: totalMadAmount.toFixed(2),
      exchangeRateUsed: fxRate.toFixed(4),
      feeNative: feeNative.toFixed(4),
      taxNative: taxNative.toFixed(4),
      accountSource: 'manual',
      realizedPnlMad: realizedPnlMad.toFixed(2),
      notes: cleanNotes,
      executedAt,
    });

    return {
      success: true,
      order,
      linkedTransactionId,
    };
  }

  async deleteOrder(userId: string, orderId: string) {
    if (!UUID_PATTERN.test(orderId)) {
      throw new Error('Invalid order ID.');
    }
    const order = await investmentRepository.findOrderById(orderId, userId);
    if (!order) throw new Error('Order not found');

    if (order.linkedTransactionId) {
      try {
        await transactionService.deleteTransaction(userId, order.linkedTransactionId);
      } catch {
        // Ignore if linked transaction was already deleted manually
      }
    }

    await investmentRepository.deleteOrder(orderId, userId);

    // Replay remaining orders chronologically so position shares and avg cost remain accurate
    if (order.positionId && (order.action === 'BUY' || order.action === 'SELL')) {
      const remaining = await investmentRepository.findOrdersByPositionId(order.positionId, userId);
      const replayed = replayPositionFromOrders(
        remaining.map((r) => ({
          action: r.action,
          shares: parseFloat(r.shares || '0') || 0,
          pricePerShare: parseFloat(r.pricePerShare || '0') || 0,
          executedAt: r.executedAt,
        }))
      );
      await investmentRepository.updatePosition(order.positionId, userId, {
        shares: String(replayed.shares),
        avgCostPerShare: replayed.avgCostPerShare.toFixed(4),
        isWatchlistOnly: replayed.isWatchlistOnly,
      });
    }

    return { success: true };
  }

  async executePaydayBatchBuy(
    userId: string,
    payload: {
      walletId?: string | null;
      syncWithWallet?: boolean;
      allocations: { positionId: string; amountMad: number }[];
    }
  ) {
    if (!Array.isArray(payload.allocations) || payload.allocations.length === 0) {
      throw new Error('No stock allocations provided.');
    }

    let batchWalletId: string | null = null;
    if (payload.walletId) {
      const owned = await this.assertOwnedWallet(userId, payload.walletId, 'Wallet');
      batchWalletId = owned.id;
    }

    const rates = await this.getExchangeRates();
    const results = [];

    for (const item of payload.allocations.slice(0, 50)) {
      const amountMad = Number(item.amountMad || 0);
      if (
        !item.positionId ||
        !UUID_PATTERN.test(item.positionId) ||
        !Number.isFinite(amountMad) ||
        amountMad <= 0
      ) {
        continue;
      }

      const position = await investmentRepository.findPositionById(item.positionId, userId);
      if (!position) continue;

      const fxRate = this.rateForCurrency(position.currency || 'USD', rates);
      const nativeAmount = amountMad / fxRate;
      const ticker = position.ticker.toUpperCase();
      const liveMap = await this.fetchLiveStockQuotes([ticker]);
      const isTrueLive = Boolean(liveMap[ticker]?.price && quoteCache[ticker]?.source === 'yahoo_live');
      const pricePerShare =
        (isTrueLive ? liveMap[ticker]?.price : 0) ||
        parseFloat(position.currentPrice || '0') ||
        parseFloat(position.avgCostPerShare || '0') ||
        liveMap[ticker]?.price ||
        0;

      if (pricePerShare <= 0) continue;

      const shares = nativeAmount / pricePerShare;

      const res = await this.executeOrder(userId, {
        positionId: position.id,
        action: 'BUY',
        shares,
        pricePerShare,
        totalNativeAmount: nativeAmount,
        walletId: batchWalletId || position.walletId || null,
        syncWithWallet: payload.syncWithWallet,
        notes: `Payday Portfolio Allocation (${amountMad.toFixed(0)} MAD)`,
      });
      results.push(res);
    }

    return {
      success: true,
      executedCount: results.length,
    };
  }

  async fundInvestmentWallet(
    userId: string,
    payload: {
      sourceWalletId?: string;
      destinationWalletId?: string;
      amountMad: number;
      notes?: string;
    }
  ) {
    const amountMad = this.parsePositiveAmount(payload.amountMad, 'Transfer amount');
    const cleanNotes = (payload.notes || '').trim().slice(0, 300);

    const allWallets = await walletRepository.findAllByUserId(userId);
    const sourceWallet = payload.sourceWalletId
      ? await this.assertOwnedWallet(userId, payload.sourceWalletId, 'Source wallet')
      : allWallets.find((w) => w.type === 'Bank' && w.isMain) ||
        allWallets.find((w) => w.type === 'Bank') ||
        allWallets.find((w) => w.type === 'Cash');

    if (!sourceWallet) {
      throw new Error('Source Bank or Cash wallet not found.');
    }

    let destWallet = payload.destinationWalletId
      ? await this.assertOwnedWallet(userId, payload.destinationWalletId, 'Investment wallet')
      : allWallets.find((w) => w.type === 'Investment');

    if (!destWallet) {
      destWallet = await walletRepository.create({
        userId,
        name: 'Brokerage Reserve',
        type: 'Investment',
        isMain: false,
        initialBalance: '0',
      });
    }

    if (sourceWallet.id === destWallet.id) {
      throw new Error('Source wallet and Investment destination wallet must be different.');
    }

    const tx = await transactionService.createTransaction(userId, {
      walletId: sourceWallet.id,
      destinationWalletId: destWallet.id,
      amount: amountMad,
      type: 'Transfer',
      category: '📈 Investments',
      notes: cleanNotes || `Brokerage Reserve Funding: ${sourceWallet.name} → ${destWallet.name}`,
    });

    return {
      success: true,
      transaction: tx,
      sourceWallet,
      destinationWallet: destWallet,
    };
  }

  async getInstrumentDetail(userId: string, rawSymbol: string, forceRefresh = false) {
    const clean = normalizeStockTicker(rawSymbol) || rawSymbol.trim().toUpperCase();
    const pos = await investmentRepository.findPositionByTicker(clean, userId);
    const settings = await marketDataService.getUserInvestmentSettings(userId);
    if (forceRefresh) {
      await marketDataService.getDailyBarsForSymbol(clean, {
        forceRefresh: true,
        userDisplayApproved: settings.twelveDataDisplayApproved,
      });
    }
    return await marketDataService.getInstrumentDetail(clean, pos as any);
  }

  async createDividendEvent(userId: string, payload: Record<string, any>) {
    const rates = await this.getExchangeRates();
    return await marketDataService.createDividendEvent(userId, payload, rates.USD_TO_MAD);
  }

  async deleteDividendEvent(userId: string, eventId: string) {
    return await marketDataService.deleteDividendEvent(userId, eventId);
  }

  async updateInvestmentSettings(userId: string, payload: Record<string, any>) {
    return await marketDataService.updateUserInvestmentSettings(userId, payload);
  }

  async refreshMarketData(userId: string, symbols?: string[]) {
    const settings = await marketDataService.getUserInvestmentSettings(userId);
    const validSymbols = Array.isArray(symbols)
      ? Array.from(
          new Set(
            symbols
              .filter((s): s is string => typeof s === 'string')
              .map((s) => s.trim().toUpperCase())
              .filter((s) => /^[A-Z0-9._-]{1,16}$/.test(s))
          )
        ).slice(0, 6)
      : [];
    const targetSymbols =
      validSymbols.length > 0 ? validSymbols : ['SPY', 'QQQ', 'NVDA', 'ORCL', 'JPM'];
    for (const sym of targetSymbols) {
      await marketDataService.getDailyBarsForSymbol(sym, {
        forceRefresh: true,
        userDisplayApproved: settings.twelveDataDisplayApproved,
      });
    }
    const status = await marketDataService.getBudgetAndCacheStatus(
      settings.twelveDataDisplayApproved
    );
    return { status };
  }

  async getChartBarsBatch(userId: string, symbols: string[], forceRefresh = false) {
    const [settings, ownedPositions] = await Promise.all([
      marketDataService.getUserInvestmentSettings(userId),
      investmentRepository.findAllPositionsByUserId(userId),
    ]);
    const priceByTicker = new Map<string, { price: number; currency: string }>();
    for (const p of ownedPositions) {
      const clean = normalizeStockTicker(p.ticker) || String(p.ticker || '').trim().toUpperCase();
      const price = Number(p.currentPrice);
      if (clean && Number.isFinite(price) && price > 0) {
        priceByTicker.set(clean, { price, currency: p.currency || 'USD' });
      }
    }
    const items = symbols.slice(0, 24).map((raw) => {
      const clean = normalizeStockTicker(raw) || raw.trim().toUpperCase();
      const owned = priceByTicker.get(clean);
      return {
        symbol: clean,
        currentLivePrice: owned?.price,
        currency: owned?.currency,
      };
    });
    return await marketDataService.getDailyBarsBatch(items, {
      forceRefresh,
      userDisplayApproved: settings.twelveDataDisplayApproved,
    });
  }
}

export const investmentService = new InvestmentService();

