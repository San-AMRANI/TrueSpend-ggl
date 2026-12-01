import { Request, Response } from 'express';
import { PushService } from '../services/PushService.js';
import dotenv from 'dotenv';

dotenv.config();

const pushService = new PushService();

export class NotificationController {
  
  async getPublicKey(req: Request, res: Response) {
    res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
  }

  async subscribe(req: Request, res: Response) {
    try {
      const userId = (req as any).dbUser?.id || (req as any).user?.id;
      const subscription = req.body;
      const userAgent = req.headers['user-agent'];

      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      if (!subscription || !subscription.endpoint || !subscription.keys) {
        return res.status(400).json({ error: 'Invalid subscription object' });
      }

      await pushService.saveSubscription(userId, subscription, userAgent);
      res.status(201).json({ message: 'Subscription saved successfully' });
    } catch (error) {
      console.error('Error saving subscription:', error);
      res.status(500).json({ error: 'Failed to save subscription' });
    }
  }

  async unsubscribe(req: Request, res: Response) {
    try {
      const userId = (req as any).dbUser?.id || (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const { endpoint } = req.body;
      if (!endpoint || typeof endpoint !== 'string') {
        return res.status(400).json({ error: 'Missing endpoint' });
      }
      await pushService.deleteSubscription(endpoint, userId);
      res.status(200).json({ message: 'Subscription removed' });
    } catch (error) {
      console.error('Error removing subscription:', error);
      res.status(500).json({ error: 'Failed to remove subscription' });
    }
  }

  async getPreferences(req: Request, res: Response) {
    try {
      const userId = (req as any).dbUser?.id || (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const prefs = await pushService.getPreferences(userId);
      res.json(prefs);
    } catch (error) {
      console.error('Error getting preferences:', error);
      res.status(500).json({ error: 'Failed to get preferences' });
    }
  }

  async updatePreferences(req: Request, res: Response) {
    try {
      const userId = (req as any).dbUser?.id || (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      const payload = req.body;
      const prefs = await pushService.updatePreferences(userId, payload);
      res.json(prefs);
    } catch (error) {
      console.error('Error updating preferences:', error);
      res.status(500).json({ error: 'Failed to update preferences' });
    }
  }
}
