import { Router } from 'express';
import { CURRENT_SCHEMA_VERSION, ensureDatabaseSchema } from '../../src/db/index.js';
import authRoutes from './authRoutes.js';
import onboardingRoutes from './onboardingRoutes.js';
import kpiRoutes from './kpiRoutes.js';
import transactionRoutes from './transactionRoutes.js';
import debtRoutes from './debtRoutes.js';
import settingsRoutes from './settingsRoutes.js';
import seedRoutes from './seedRoutes.js';
import categoryBudgetRoutes from './categoryBudgetRoutes.js';
import chatRoutes from './chatRoutes.js';
import payrollRoutes from './payrollRoutes.js';
import receiptRoutes from './receiptRoutes.js';
import walletRoutes from './walletRoutes.js';
import contextRoutes from './contextRoutes.js';
import goalRoutes from './goalRoutes.js';
import subscriptionRoutes from './subscriptionRoutes.js';
import investmentRoutes from './investmentRoutes.js';
import cycleRetrospectiveRoutes from './cycleRetrospectiveRoutes.js';
import userManagementRoutes from './userManagementRoutes.js';
import coreAuditRoutes from './coreAuditRoutes.js';
import cycleCloseoutRoutes from './cycleCloseoutRoutes.js';
import wishlistRoutes from './wishlistRoutes.js';
import assetLogoRoutes from './assetLogoRoutes.js';
import merchantRoutes from './merchantRoutes.js';
import walletForecastRoutes from './walletForecastRoutes.js';
import transactionTemplateRoutes from './transactionTemplateRoutes.js';
import { NotificationController } from '../controllers/NotificationController.js';
import { requireAuth } from '../../src/middleware/auth.js';

const apiRouter = Router();
const notificationController = new NotificationController();

apiRouter.get('/health', async (_req, res) => {
  try {
    await ensureDatabaseSchema();
    res.json({ status: 'ok', database: 'ready', schemaVersion: CURRENT_SCHEMA_VERSION });
  } catch (err: any) {
    console.error('[Health] Database readiness check failed:', err?.cause?.message || err?.message || err);
    res.status(503).json({
      status: 'degraded',
      error: 'Database service unavailable.',
      code: 'SERVICE_UNAVAILABLE',
    });
  }
});

// Public, rate-limited stock/crypto icon proxy (serves no user or financial data)
apiRouter.use('/', assetLogoRoutes);

apiRouter.use(async (_req, res, next) => {
  try {
    await ensureDatabaseSchema();
    next();
  } catch (err: any) {
    console.error('[DB Schema] Initialization failed:', err?.cause?.message || err?.message || err);
    res.status(503).json({
      error: 'Database service is initializing or temporarily unavailable. Please try again shortly.',
      code: 'SERVICE_UNAVAILABLE',
    });
  }
});

apiRouter.use('/', authRoutes);
apiRouter.use('/', onboardingRoutes);
apiRouter.use('/', kpiRoutes);
apiRouter.use('/', transactionRoutes);
apiRouter.use('/', debtRoutes);
apiRouter.use('/', settingsRoutes);
apiRouter.use('/', seedRoutes);
apiRouter.use('/', categoryBudgetRoutes);
apiRouter.use('/chat', chatRoutes);
apiRouter.use('/', payrollRoutes);
apiRouter.use('/', receiptRoutes);
apiRouter.use('/', walletRoutes);
apiRouter.use('/', contextRoutes);
apiRouter.use('/', goalRoutes);
apiRouter.use('/', subscriptionRoutes);
apiRouter.use('/', investmentRoutes);
apiRouter.use('/', cycleRetrospectiveRoutes);
apiRouter.use('/', userManagementRoutes);
apiRouter.use('/', coreAuditRoutes);
apiRouter.use('/', cycleCloseoutRoutes);
apiRouter.use('/', wishlistRoutes);
apiRouter.use('/', merchantRoutes);
apiRouter.use('/', walletForecastRoutes);
apiRouter.use('/', transactionTemplateRoutes);

// Push Notifications v2
apiRouter.get('/notifications/vapid-public-key', notificationController.getPublicKey);
apiRouter.post('/notifications/subscribe', requireAuth, notificationController.subscribe);
apiRouter.post('/notifications/unsubscribe', requireAuth, notificationController.unsubscribe);
apiRouter.get('/notifications/preferences', requireAuth, notificationController.getPreferences);
apiRouter.put('/notifications/preferences', requireAuth, notificationController.updatePreferences);

export default apiRouter;
