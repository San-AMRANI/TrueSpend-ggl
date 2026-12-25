import { Router } from 'express';
import { notificationController } from '../controllers/NotificationController.js';
import { requireAuth } from '../../src/middleware/auth.js';

const router = Router();

// Public VAPID key lookup
router.get('/vapid-public-key', notificationController.getPublicKey);

// Authenticated Web Push subscription management
router.post('/subscribe', requireAuth, notificationController.subscribe);
router.post('/unsubscribe', requireAuth, notificationController.unsubscribe);

// Authenticated Daily Notification Slot preferences & schedule preview
router.get('/preferences', requireAuth, notificationController.getPreferences);
router.put('/preferences', requireAuth, notificationController.updatePreferences);
router.get('/preview', requireAuth, notificationController.getSchedulePreview);
router.post('/test', requireAuth, notificationController.sendTest);

export default router;
