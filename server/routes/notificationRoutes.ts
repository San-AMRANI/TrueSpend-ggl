import { Router } from 'express';
import { notificationController } from '../controllers/NotificationController.js';
import { requireAuth } from '../../src/middleware/auth.js';

const router = Router();

// Public VAPID key lookup
router.get('/vapid-public-key', notificationController.getPublicKey);

// Authenticated Web Push subscription management
router.post('/subscribe', requireAuth, notificationController.subscribe);
router.post('/unsubscribe', requireAuth, notificationController.unsubscribe);

// Authenticated Pulse preferences
router.get('/preferences', requireAuth, notificationController.getPreferences);
router.put('/preferences', requireAuth, notificationController.updatePreferences);

// Authenticated Cross-Device Pulse Inbox
router.get('/inbox', requireAuth, notificationController.getInbox);
router.post('/evaluate', requireAuth, notificationController.evaluateInbox);
router.post('/mark-all-read', requireAuth, notificationController.markAllRead);
router.delete('/archived', requireAuth, notificationController.clearArchived);
router.post('/test', requireAuth, notificationController.sendTest);
router.patch('/:id', requireAuth, notificationController.updateItem);

export default router;
