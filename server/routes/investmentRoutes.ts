import { Router } from 'express';
import { investmentController } from '../controllers/InvestmentController.js';
import { requireAuth, requireFeature } from '../../src/middleware/auth.js';

const router = Router();

// Enforce authentication + server-side tier & RBAC strictly on /investments routes
router.use('/investments', requireAuth, requireFeature('investments'));

// Prevent shared or public caching of private financial responses
router.use('/investments', (_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  res.setHeader('Vary', 'Authorization');
  next();
});

router.get('/investments', (req, res) => investmentController.getData(req as any, res));
router.get('/investments/stocks/search', (req, res) => investmentController.searchStocks(req as any, res));

// Read-Only Binance Spot Account & Personal Trade History Endpoints (Ed25519 Server-Signed)
router.get('/investments/binance/account', requireFeature('binance.integration'), (req, res) =>
  investmentController.getBinanceAccount(req as any, res)
);
router.get('/investments/binance/trades', requireFeature('binance.integration'), (req, res) =>
  investmentController.getBinanceTrades(req as any, res)
);
router.get('/investments/binance/history', requireFeature('binance.integration'), (req, res) =>
  investmentController.getBinanceHistory(req as any, res)
);

// TrueSpend Wallet Synchronization & Capital Flows (Local Ledger Only — Never Executes Binance Trades/Withdrawals)
router.post('/investments/binance/sync-wallet', requireFeature('binance.integration'), (req, res) =>
  investmentController.syncBinanceWallet(req as any, res)
);
router.post('/investments/wallet-transfer', (req, res) => investmentController.logWalletCapitalTransfer(req as any, res));
router.put('/investments/funding-receipts/:transactionId', (req, res) =>
  investmentController.upsertFundingReceipt(req as any, res)
);
router.delete('/investments/funding-receipts/:transactionId', (req, res) =>
  investmentController.deleteFundingReceipt(req as any, res)
);
router.post('/investments/reconcile-wallet', (req, res) => investmentController.reconcileWallet(req as any, res));

// Off-Exchange / Local Stock Positions Ledger
router.post('/investments/positions', (req, res) => investmentController.upsertPosition(req as any, res));
router.put('/investments/positions/:id', (req, res) => investmentController.updatePosition(req as any, res));
router.delete('/investments/positions/:id', (req, res) => investmentController.deletePosition(req as any, res));

// Local Stock & Asset Order Ledger (BUY / SELL / DIVIDEND with TrueSpend Wallet Sync)
router.post('/investments/orders', (req, res) => investmentController.executeOrder(req as any, res));
router.delete('/investments/orders/:id', (req, res) => investmentController.deleteOrder(req as any, res));

// Payday Batch Allocation & Brokerage Wallet Funding
router.post('/investments/payday-allocate', (req, res) => investmentController.executePaydayBatchBuy(req as any, res));
router.post('/investments/fund-wallet', (req, res) => investmentController.fundInvestmentWallet(req as any, res));

// Instrument Detail & Technical Indicators, Dividend Ledger, Settings & Market Data Budget
router.get('/investments/instrument/:symbol', (req, res) => investmentController.getInstrumentDetail(req as any, res));
router.post('/investments/dividends', (req, res) => investmentController.createDividendEvent(req as any, res));
router.delete('/investments/dividends/:id', (req, res) => investmentController.deleteDividendEvent(req as any, res));
router.put('/investments/settings', (req, res) => investmentController.updateInvestmentSettings(req as any, res));
router.post('/investments/market-data/refresh', (req, res) => investmentController.refreshMarketData(req as any, res));
router.post('/investments/chart-bars', (req, res) => investmentController.getChartBarsBatch(req as any, res));
router.post('/investments/spex-report', (req, res) => investmentController.generateSpexReport(req as any, res));

export default router;
