import { Response } from 'express';
import type { AuthRequest } from '../../src/middleware/auth.js';
import {
  notificationInboxService,
  type InboxItemAction,
  type SnoozePreset,
} from '../services/NotificationInboxService.js';
import { pushService } from '../services/PushService.js';
import type { NotificationPillar } from '../../src/features/notifications/domain/notificationEngine.js';

const VALID_ITEM_ACTIONS: ReadonlySet<string> = new Set([
  'mark_read',
  'mark_unread',
  'snooze',
  'unsnooze',
  'archive',
  'restore',
]);

const VALID_SNOOZE_PRESETS: ReadonlySet<string> = new Set(['2h', 'tomorrow', 'next_week']);

const VALID_STATUS_FILTERS: ReadonlySet<string> = new Set(['all', 'unread', 'snoozed', 'archived']);

const VALID_PILLAR_FILTERS: ReadonlySet<string> = new Set([
  'all',
  'guardrails',
  'commitments',
  'wealth',
  'briefings',
  'system',
]);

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

  getInbox = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const rawStatus = String(req.query.status || 'all');
      const status = (VALID_STATUS_FILTERS.has(rawStatus) ? rawStatus : 'all') as
        | 'all'
        | 'unread'
        | 'snoozed'
        | 'archived';

      const rawPillar = String(req.query.pillar || 'all');
      const pillar = (VALID_PILLAR_FILTERS.has(rawPillar) ? rawPillar : 'all') as
        | NotificationPillar
        | 'all';

      const shouldEvaluate = req.query.evaluate === 'true' || req.query.evaluate === '1';

      if (shouldEvaluate) {
        const result = await notificationInboxService.evaluateForUser(userId);
        const filtered =
          status === 'all' && pillar === 'all'
            ? result.inbox
            : await notificationInboxService.getInbox(userId, { status, pillar });
        return res.json({
          items: filtered.items,
          counts: filtered.counts,
          briefing: result.briefing,
          newlyCreatedCount: result.newlyCreated.length,
        });
      }

      const inbox = await notificationInboxService.getInbox(userId, { status, pillar });
      res.json({
        items: inbox.items,
        counts: inbox.counts,
      });
    } catch (error) {
      console.error('[NotificationController] getInbox error:', error);
      res.status(500).json({ error: 'Failed to load notification inbox' });
    }
  };

  evaluateInbox = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const result = await notificationInboxService.evaluateForUser(userId);
      res.json({
        items: result.inbox.items,
        counts: result.inbox.counts,
        briefing: result.briefing,
        newlyCreatedCount: result.newlyCreated.length,
      });
    } catch (error) {
      console.error('[NotificationController] evaluateInbox error:', error);
      res.status(500).json({ error: 'Failed to evaluate live notifications' });
    }
  };

  updateItem = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const id = String(req.params.id || '');
      const rawAction = String(req.body?.action || '');
      if (!VALID_ITEM_ACTIONS.has(rawAction)) {
        return res.status(400).json({ error: 'Invalid notification action' });
      }

      const rawPreset = String(req.body?.snoozePreset || 'tomorrow');
      const snoozePreset = (
        VALID_SNOOZE_PRESETS.has(rawPreset) ? rawPreset : 'tomorrow'
      ) as SnoozePreset;

      const updated = await notificationInboxService.updateNotificationStatus(
        userId,
        id,
        rawAction as InboxItemAction,
        snoozePreset
      );

      if (!updated) {
        return res.status(404).json({ error: 'Notification not found' });
      }

      res.json({ item: updated });
    } catch (error) {
      console.error('[NotificationController] updateItem error:', error);
      res.status(500).json({ error: 'Failed to update notification' });
    }
  };

  markAllRead = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const updatedCount = await notificationInboxService.markAllRead(userId);
      res.json({ success: true, updatedCount });
    } catch (error) {
      console.error('[NotificationController] markAllRead error:', error);
      res.status(500).json({ error: 'Failed to mark notifications as read' });
    }
  };

  clearArchived = async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.user?.id || req.dbUser?.id || req.userId;
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });

      const deletedCount = await notificationInboxService.clearArchived(userId);
      res.json({ success: true, deletedCount });
    } catch (error) {
      console.error('[NotificationController] clearArchived error:', error);
      res.status(500).json({ error: 'Failed to clear archived notifications' });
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
