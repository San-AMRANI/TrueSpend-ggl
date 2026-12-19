import { Response } from 'express';
import { AuthRequest } from '../../src/middleware/auth.js';
import { investmentService } from '../services/InvestmentService.js';
import { spexStockReportService, SpexRateLimitError } from '../services/SpexStockReportService.js';

function applyPrivateNoCacheHeaders(res: Response) {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  res.setHeader('Vary', 'Authorization');
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SYMBOL_REGEX = /^[A-Z0-9._-]{1,20}$/;

function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export class InvestmentController {
  async getData(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const forceRefresh = req.query.refresh === 'true';
      const data = await investmentService.getInvestmentsData(req.dbUser.id, { forceRefresh });
      res.json(data);
    } catch (e: any) {
      console.error('InvestmentController.getData error:', e?.message || 'Unknown error');
      res.status(500).json({ error: 'Unable to load portfolio data right now. Please try again.' });
    }
  }

  async getBinanceAccount(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const forceRefresh = req.query.refresh === 'true';
      const overview = await investmentService.getBinanceAccountOverview(req.dbUser.id, forceRefresh);
      res.json(overview);
    } catch (e: any) {
      console.error('InvestmentController.getBinanceAccount error:', e?.message || 'Unknown error');
      res.status(500).json({ error: 'Failed to fetch Binance account overview.' });
    }
  }

  async getBinanceTrades(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol.trim().toUpperCase() : '';
      const cleaned = rawSymbol.replace(/[^A-Z0-9._-]/g, '');
      if (!cleaned || !SYMBOL_REGEX.test(cleaned)) {
        return res.status(400).json({
          error: 'Please enter a valid asset ticker or trading pair (e.g., BTCUSDT, AAPL, EQ_AAPL, 0700.HK).',
        });
      }

      const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 100;
      const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.floor(rawLimit))) : 100;
      const parseOptionalEpoch = (v: unknown): number | undefined => {
        if (v === undefined || v === '') return undefined;
        const n = Number(v);
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
      };
      const startTime = parseOptionalEpoch(req.query.startTime);
      const endTime = parseOptionalEpoch(req.query.endTime);
      const rawFromId = req.query.fromId !== undefined && req.query.fromId !== '' ? Number(req.query.fromId) : undefined;
      const fromId = rawFromId !== undefined && Number.isFinite(rawFromId) && rawFromId >= 0 ? Math.floor(rawFromId) : undefined;
      const forceRefresh = req.query.refresh === 'true';

      const summary = await investmentService.getBinanceSymbolTrades(
        cleaned,
        {
          limit,
          startTime,
          endTime,
          fromId,
          forceRefresh,
        },
        req.dbUser?.id
      );

      return res.json(summary);
    } catch (e: any) {
      console.error('InvestmentController.getBinanceTrades error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: 'Unable to fetch trade history for that symbol right now.' });
    }
  }

  async getBinanceHistory(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const rawDays = req.query.days !== undefined ? Number(req.query.days) : 90;
      const days = Number.isFinite(rawDays) ? Math.min(365, Math.max(1, Math.floor(rawDays))) : 90;

      const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol.trim().toUpperCase() : '';
      let symbol: string | undefined;
      if (rawSymbol) {
        if (!SYMBOL_REGEX.test(rawSymbol)) {
          return res.status(400).json({ error: 'Invalid ticker symbol filter (e.g., AAPL, NVDA, BTCUSDT).' });
        }
        symbol = rawSymbol;
      }

      const rawSide = typeof req.query.side === 'string' ? req.query.side.trim().toUpperCase() : '';
      if (rawSide && rawSide !== 'BUY' && rawSide !== 'SELL') {
        return res.status(400).json({ error: 'Side filter must be BUY or SELL.' });
      }
      const side: 'BUY' | 'SELL' | undefined = rawSide === 'BUY' || rawSide === 'SELL' ? rawSide : undefined;

      const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 200;
      const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.floor(rawLimit))) : 200;
      const forceRefresh = req.query.refresh === 'true';

      const payload = await investmentService.getBinanceTradeHistory(req.dbUser.id, {
        days,
        symbol,
        side,
        limit,
        forceRefresh,
      });

      return res.json(payload);
    } catch (e: any) {
      console.error('InvestmentController.getBinanceHistory error:', e?.message || 'Unknown error');
      return res.status(500).json({ error: 'Unable to load Binance trade history right now.' });
    }
  }

  async syncBinanceWallet(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const mode =
        req.body?.mode === 'full_spot_balance' ? 'full_spot_balance' : 'stablecoins_only';
      const walletId = typeof req.body?.walletId === 'string' ? req.body.walletId : undefined;
      const result = await investmentService.syncBinanceWithWallet(req.dbUser.id, {
        walletId,
        mode,
      });
      res.json(result);
    } catch (e: any) {
      console.error('InvestmentController.syncBinanceWallet error:', e?.message || 'Unknown error');
      res.status(400).json({ error: e?.message || 'Failed to synchronize Binance balance with TrueSpend wallet' });
    }
  }

  async logWalletCapitalTransfer(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const direction = req.body?.direction === 'withdrawal' ? 'withdrawal' : 'deposit';
      const amountMad = Number(req.body?.amountMad);
      const bankWalletId = typeof req.body?.bankWalletId === 'string' ? req.body.bankWalletId : undefined;
      const investmentWalletId =
        typeof req.body?.investmentWalletId === 'string' ? req.body.investmentWalletId : undefined;
      const notes = typeof req.body?.notes === 'string' ? req.body.notes : undefined;
      const receivedAmountRaw = req.body?.receivedAmount;
      const receivedAmount =
        receivedAmountRaw !== undefined && receivedAmountRaw !== null && receivedAmountRaw !== ''
          ? Number(receivedAmountRaw)
          : undefined;
      if (
        receivedAmount !== undefined &&
        (!Number.isFinite(receivedAmount) || receivedAmount <= 0 || receivedAmount > 100_000_000)
      ) {
        return res.status(400).json({ error: 'Received amount must be a positive number.' });
      }
      const spotRaw = req.body?.spotUsdToMad;
      const spotUsdToMad =
        spotRaw !== undefined && spotRaw !== null && spotRaw !== '' ? Number(spotRaw) : undefined;
      if (spotUsdToMad !== undefined && (!Number.isFinite(spotUsdToMad) || spotUsdToMad <= 0 || spotUsdToMad > 1000)) {
        return res.status(400).json({ error: 'Spot exchange rate must be a valid positive number.' });
      }
      const feeRaw = req.body?.feeAmount;
      const feeAmount =
        feeRaw !== undefined && feeRaw !== null && feeRaw !== '' ? Number(feeRaw) : undefined;
      if (feeAmount !== undefined && (!Number.isFinite(feeAmount) || feeAmount < 0 || feeAmount > 100_000_000)) {
        return res.status(400).json({ error: 'Fee amount must be a valid non-negative number.' });
      }

      const result = await investmentService.logWalletCapitalTransfer(req.dbUser.id, {
        direction,
        bankWalletId,
        investmentWalletId,
        amountMad,
        notes,
        channel: typeof req.body?.channel === 'string' ? req.body.channel : undefined,
        receivedAmount,
        receivedAsset: typeof req.body?.receivedAsset === 'string' ? req.body.receivedAsset : undefined,
        spotUsdToMad,
        feeAmount,
        externalOrderId:
          typeof req.body?.externalOrderId === 'string' ? req.body.externalOrderId.trim().slice(0, 80) : undefined,
        receiptNotes:
          typeof req.body?.receiptNotes === 'string' ? req.body.receiptNotes.trim().slice(0, 300) : undefined,
      });
      return res.status(201).json(result);
    } catch (e: any) {
      console.error('InvestmentController.logWalletCapitalTransfer error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to log capital transfer' });
    }
  }

  async upsertFundingReceipt(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const transactionId = String(req.params.transactionId || '').trim();
      if (!isValidUuid(transactionId)) {
        return res.status(400).json({ error: 'Invalid transaction ID.' });
      }
      const receivedAmount = Number(req.body?.receivedAmount);
      if (!Number.isFinite(receivedAmount) || receivedAmount <= 0 || receivedAmount > 100_000_000) {
        return res.status(400).json({ error: 'Please enter a positive received amount (e.g. 92.86).' });
      }
      const spotRaw = req.body?.spotUsdToMad;
      const spotUsdToMad =
        spotRaw !== undefined && spotRaw !== null && spotRaw !== '' ? Number(spotRaw) : undefined;
      if (spotUsdToMad !== undefined && (!Number.isFinite(spotUsdToMad) || spotUsdToMad <= 0 || spotUsdToMad > 1000)) {
        return res.status(400).json({ error: 'Spot exchange rate must be a valid positive number.' });
      }
      const feeRaw = req.body?.feeAmount;
      const feeAmount =
        feeRaw !== undefined && feeRaw !== null && feeRaw !== '' ? Number(feeRaw) : undefined;
      if (feeAmount !== undefined && (!Number.isFinite(feeAmount) || feeAmount < 0 || feeAmount > 100_000_000)) {
        return res.status(400).json({ error: 'Fee amount must be zero or positive.' });
      }
      const saved = await investmentService.upsertFundingReceipt(req.dbUser.id, transactionId, {
        channel: typeof req.body?.channel === 'string' ? req.body.channel : 'P2P',
        receivedAmount,
        receivedAsset: typeof req.body?.receivedAsset === 'string' ? req.body.receivedAsset : 'USDT',
        spotUsdToMad,
        feeAmount,
        feeAsset: typeof req.body?.feeAsset === 'string' ? req.body.feeAsset.trim().slice(0, 12) : undefined,
        externalOrderId:
          typeof req.body?.externalOrderId === 'string' ? req.body.externalOrderId.trim().slice(0, 80) : undefined,
        notes: typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 300) : undefined,
      });
      return res.json(saved);
    } catch (e: any) {
      console.error('InvestmentController.upsertFundingReceipt error:', e?.message || 'Unknown error');
      const status = e?.message?.includes('not found') ? 404 : 400;
      return res.status(status).json({ error: e?.message || 'Failed to save funding receipt' });
    }
  }

  async deleteFundingReceipt(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const transactionId = String(req.params.transactionId || '').trim();
      if (!isValidUuid(transactionId)) {
        return res.status(400).json({ error: 'Invalid transaction ID.' });
      }
      const result = await investmentService.deleteFundingReceipt(req.dbUser.id, transactionId);
      return res.json(result);
    } catch (e: any) {
      console.error('InvestmentController.deleteFundingReceipt error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to clear funding receipt' });
    }
  }

  async reconcileWallet(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const walletId = typeof req.body?.walletId === 'string' ? req.body.walletId.trim() : '';
      const targetBalanceMad = Number(req.body?.targetBalanceMad);
      const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 300) : undefined;
      if (!isValidUuid(walletId)) {
        return res.status(400).json({ error: 'A valid investment wallet ID is required.' });
      }
      if (!Number.isFinite(targetBalanceMad) || targetBalanceMad < 0 || targetBalanceMad > 1_000_000_000) {
        return res.status(400).json({ error: 'Target balance must be a valid non-negative amount.' });
      }
      const result = await investmentService.reconcileWalletBalance(req.dbUser.id, {
        walletId,
        targetBalanceMad,
        notes,
      });
      return res.json(result);
    } catch (e: any) {
      console.error('InvestmentController.reconcileWallet error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to reconcile wallet balance' });
    }
  }

  async searchStocks(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const q = (typeof req.query.q === 'string' ? req.query.q : '').slice(0, 60);
      const results = await investmentService.searchStocks(q);
      res.json(results);
    } catch (e: any) {
      console.error('InvestmentController.searchStocks error:', e?.message || 'Unknown error');
      res.status(500).json({ error: 'Failed to search stocks.' });
    }
  }

  async upsertPosition(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const position = await investmentService.upsertStockPosition(req.dbUser.id, req.body);
      res.status(201).json(position);
    } catch (e: any) {
      console.error('InvestmentController.upsertPosition error:', e?.message || 'Unknown error');
      res.status(400).json({ error: e?.message || 'Failed to save stock position' });
    }
  }

  async updatePosition(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ error: 'Invalid position ID.' });
      }
      const position = await investmentService.updateStockPosition(req.dbUser.id, req.params.id, req.body || {});
      return res.json(position);
    } catch (e: any) {
      console.error('InvestmentController.updatePosition error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to update stock position' });
    }
  }

  async deletePosition(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ error: 'Invalid position ID.' });
      }
      const result = await investmentService.deleteStockPosition(req.dbUser.id, req.params.id);
      return res.json(result);
    } catch (e: any) {
      console.error('InvestmentController.deletePosition error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to delete stock position' });
    }
  }

  async executeOrder(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const result = await investmentService.executeOrder(req.dbUser.id, req.body || {});
      res.status(201).json(result);
    } catch (e: any) {
      console.error('InvestmentController.executeOrder error:', e?.message || 'Unknown error');
      res.status(400).json({ error: e?.message || 'Failed to execute stock order' });
    }
  }

  async deleteOrder(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ error: 'Invalid order ID.' });
      }
      const result = await investmentService.deleteOrder(req.dbUser.id, req.params.id);
      return res.json(result);
    } catch (e: any) {
      console.error('InvestmentController.deleteOrder error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to delete stock order' });
    }
  }

  async executePaydayBatchBuy(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const result = await investmentService.executePaydayBatchBuy(req.dbUser.id, req.body);
      res.status(201).json(result);
    } catch (e: any) {
      console.error('InvestmentController.executePaydayBatchBuy error:', e?.message || 'Unknown error');
      res.status(400).json({ error: e?.message || 'Failed to execute payday allocation' });
    }
  }

  async fundInvestmentWallet(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const result = await investmentService.fundInvestmentWallet(req.dbUser.id, req.body);
      res.status(201).json(result);
    } catch (e: any) {
      console.error('InvestmentController.fundInvestmentWallet error:', e?.message || 'Unknown error');
      res.status(400).json({ error: e?.message || 'Failed to fund investment wallet' });
    }
  }

  async getInstrumentDetail(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const symbol = String(req.params.symbol || '').trim().toUpperCase();
      if (!symbol || !SYMBOL_REGEX.test(symbol)) {
        return res.status(400).json({ error: 'Please provide a valid stock symbol (e.g. AAPL, VOO, ATW).' });
      }
      const forceRefresh = req.query.refresh === 'true';
      const detail = await investmentService.getInstrumentDetail(req.dbUser.id, symbol, forceRefresh);
      return res.json(detail);
    } catch (e: any) {
      console.error('InvestmentController.getInstrumentDetail error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to load instrument detail' });
    }
  }

  async createDividendEvent(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const created = await investmentService.createDividendEvent(req.dbUser.id, req.body || {});
      return res.status(201).json(created);
    } catch (e: any) {
      console.error('InvestmentController.createDividendEvent error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to record dividend event' });
    }
  }

  async deleteDividendEvent(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      if (!isValidUuid(req.params.id)) {
        return res.status(400).json({ error: 'Invalid dividend event ID.' });
      }
      const result = await investmentService.deleteDividendEvent(req.dbUser.id, req.params.id);
      return res.json(result);
    } catch (e: any) {
      console.error('InvestmentController.deleteDividendEvent error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to delete dividend event' });
    }
  }

  async updateInvestmentSettings(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const updated = await investmentService.updateInvestmentSettings(req.dbUser.id, req.body || {});
      return res.json(updated);
    } catch (e: any) {
      console.error('InvestmentController.updateInvestmentSettings error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to update investment settings' });
    }
  }

  async refreshMarketData(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const symbols = Array.isArray(req.body?.symbols) ? req.body.symbols : undefined;
      const result = await investmentService.refreshMarketData(req.dbUser.id, symbols);
      return res.json(result);
    } catch (e: any) {
      console.error('InvestmentController.refreshMarketData error:', e?.message || 'Unknown error');
      return res.status(400).json({ error: e?.message || 'Failed to refresh market data' });
    }
  }

  async getChartBarsBatch(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const rawSymbols = Array.isArray(req.body?.symbols) ? req.body.symbols : [];
      if (rawSymbols.length === 0) {
        return res.status(400).json({ error: 'Provide at least one ticker symbol to fetch chart history.' });
      }
      const cleaned = Array.from(
        new Set<string>(
          rawSymbols
            .filter((s: unknown): s is string => typeof s === 'string')
            .map((s: string) => s.trim().toUpperCase())
            .filter((s: string) => SYMBOL_REGEX.test(s))
        )
      ).slice(0, 24);
      if (cleaned.length === 0) {
        return res.status(400).json({ error: 'No valid ticker symbols were provided.' });
      }
      const forceRefresh = req.body?.forceRefresh === true;
      const result = await investmentService.getChartBarsBatch(req.dbUser.id, cleaned, forceRefresh);
      return res.json(result);
    } catch (e: any) {
      console.error('InvestmentController.getChartBarsBatch error:', e?.message || 'Unknown error');
      return res.status(500).json({ error: 'Unable to load chart history right now. Please try again.' });
    }
  }

  async generateSpexReport(req: AuthRequest, res: Response) {
    applyPrivateNoCacheHeaders(res);
    try {
      const allowedFocus = new Set(['full', 'risk', 'binance', 'capital'] as const);
      const allowedPeriod = new Set(['1M', '3M', '6M', 'YTD', '1Y', 'ALL'] as const);
      const rawFocus = typeof req.body?.focus === 'string' ? req.body.focus.trim().toLowerCase() : 'full';
      const rawPeriod = typeof req.body?.period === 'string' ? req.body.period.trim().toUpperCase() : '3M';
      const rawCurrency =
        typeof req.body?.displayCurrency === 'string' ? req.body.displayCurrency.trim().toUpperCase() : 'MAD';

      const focus = (allowedFocus.has(rawFocus as any) ? rawFocus : 'full') as
        | 'full'
        | 'risk'
        | 'binance'
        | 'capital';
      const period = (allowedPeriod.has(rawPeriod as any) ? rawPeriod : '3M') as
        | '1M'
        | '3M'
        | '6M'
        | 'YTD'
        | '1Y'
        | 'ALL';
      const displayCurrency: 'MAD' | 'USD' = rawCurrency === 'USD' ? 'USD' : 'MAD';
      const includeCrypto = req.body?.includeCrypto === true;
      const forceRefresh = req.body?.forceRefresh === true;
      const rawModel =
        typeof req.body?.preferredModel === 'string'
          ? req.body.preferredModel.trim()
          : typeof req.body?.aiProvider === 'string'
          ? req.body.aiProvider.trim()
          : 'auto';

      const report = await spexStockReportService.generateReport(req.dbUser.id, {
        focus,
        period,
        displayCurrency,
        includeCrypto,
        forceRefresh,
        preferredModel: rawModel || 'auto',
      });
      return res.json(report);
    } catch (e: any) {
      if (e instanceof SpexRateLimitError || e?.statusCode === 429) {
        return res.status(429).json({ error: e.message || 'Please wait before regenerating the report.' });
      }
      console.error('InvestmentController.generateSpexReport error:', e?.message || 'Unknown error');
      return res.status(500).json({ error: 'Unable to generate the Spex stock report right now.' });
    }
  }
}

export const investmentController = new InvestmentController();


