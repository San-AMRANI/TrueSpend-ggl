import { Response } from 'express';
import type { AuthRequest } from '../../src/middleware/auth.js';
import { buildMultiDaySlotPreview } from '../../src/features/notifications/domain/notificationEngine.js';
import { getZonedDateAndTimeParts } from '../services/NotificationScheduler.js';
import { notificationSnapshotService } from '../services/NotificationSnapshotService.js';
import { pushService } from '../services/PushService.js';

export class NotificationController {
  getPublicKey = (_req: AuthRequest, res: Response) => {
    const publicKey = pushService.getVapidPublicKey();
    res.json({ publicKey });
  };

  subscribe = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const { subscription } = req.body || {};
      if (!subscription || !subscription.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) {
        return res.status(400).json({ error: 'Invalid subscription object' });
      }

      const userAgent = req.headers['user-agent'];
      await pushService.saveSubscription(userId, subscription, userAgent);
      const subscribedDeviceCount = await pushService.getSubscriptionCount(userId);
      res.status(201).json({ success: true, subscribedDeviceCount });
    } catch (error) {
      console.error('[NotificationController] subscribe error:', error);
      res.status(500).json({ error: 'Failed to save push subscription' });
    }
  };

  unsubscribe = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const { endpoint } = req.body || {};
      if (!endpoint || typeof endpoint !== 'string') {
        return res.status(400).json({ error: 'Missing endpoint' });
      }

      await pushService.deleteSubscription(endpoint, userId);
      const subscribedDeviceCount = await pushService.getSubscriptionCount(userId);
      res.json({ success: true, subscribedDeviceCount });
    } catch (error) {
      console.error('[NotificationController] unsubscribe error:', error);
      res.status(500).json({ error: 'Failed to remove push subscription' });
    }
  };

  getPreferences = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const prefs = await pushService.getPreferences(userId);
      res.json(prefs);
    } catch (error) {
      console.error('[NotificationController] getPreferences error:', error);
      res.status(500).json({ error: 'Failed to fetch notification preferences' });
    }
  };

  updatePreferences = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const prefs = await pushService.updatePreferences(userId, req.body);
      res.json(prefs);
    } catch (error) {
      console.error('[NotificationController] updatePreferences error:', error);
      res.status(500).json({ error: 'Failed to update notification preferences' });
    }
  };

  getSchedulePreview = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const rawDays = Number(req.query.days ?? 3);
      const days = Number.isFinite(rawDays) ? Math.min(7, Math.max(1, Math.round(rawDays))) : 3;

      const prefs = await pushService.getPreferences(userId);
      const now = new Date();
      const { dateString } = getZonedDateAndTimeParts(now, prefs.timezone);

      const [{ snapshot }, recentTopicKeys] = await Promise.all([
        notificationSnapshotService.buildUserFinancialSnapshot(userId, now, dateString),
        notificationSnapshotService.getRecentTopicKeys(userId, 7, now),
      ]);

      const schedule = buildMultiDaySlotPreview(snapshot, prefs, recentTopicKeys, days);
      res.json({ schedule, recentTopicCount: recentTopicKeys.length });
    } catch (error) {
      console.error('[NotificationController] getSchedulePreview error:', error);
      res.status(500).json({ error: 'Failed to generate schedule preview' });
    }
  };

  sendTest = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const result = await pushService.sendTestNotification(userId);
      res.status(201).json(result);
    } catch (error) {
      console.error('[NotificationController] sendTest error:', error);
      res.status(500).json({ error: 'Failed to send test notification' });
    }
  };
}

export const notificationController = new NotificationController();
