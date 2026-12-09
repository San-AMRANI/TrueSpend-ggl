import { Response } from 'express';
import { AuthRequest } from '../../src/middleware/auth.js';
import { wishlistService } from '../services/WishlistService.js';

export class WishlistController {
  async getWishlist(req: AuthRequest, res: Response) {
    try {
      const data = await wishlistService.getWishlistForUser(req.dbUser.id);
      res.json(data);
    } catch (e: any) {
      console.error('[Wishlist] Failed to load wishlist:', e);
      res.status(500).json({ error: e.message || 'Unable to load wishlist' });
    }
  }

  async createItem(req: AuthRequest, res: Response) {
    try {
      const item = await wishlistService.createItem(req.dbUser.id, req.body);
      res.status(201).json(item);
    } catch (e: any) {
      console.error('[Wishlist] Failed to create item:', e);
      res.status(400).json({ error: e.message || 'Unable to create wishlist item' });
    }
  }

  async updateItem(req: AuthRequest, res: Response) {
    try {
      const item = await wishlistService.updateItem(req.dbUser.id, req.params.id, req.body);
      res.json(item);
    } catch (e: any) {
      console.error('[Wishlist] Failed to update item:', e);
      const status = e.message === 'Wishlist item not found' ? 404 : 400;
      res.status(status).json({ error: e.message || 'Unable to update wishlist item' });
    }
  }

  async recordPriceUpdate(req: AuthRequest, res: Response) {
    try {
      const item = await wishlistService.recordPriceUpdate(req.dbUser.id, req.params.id, req.body);
      res.json(item);
    } catch (e: any) {
      console.error('[Wishlist] Failed to record price update:', e);
      const status = e.message === 'Wishlist item not found' ? 404 : 400;
      res.status(status).json({ error: e.message || 'Unable to update price' });
    }
  }

  async purchaseItem(req: AuthRequest, res: Response) {
    try {
      const result = await wishlistService.purchaseItem(req.dbUser.id, req.params.id, req.body || {});
      res.json(result);
    } catch (e: any) {
      console.error('[Wishlist] Failed to purchase item:', e);
      const status = e.message === 'Wishlist item not found' ? 404 : 400;
      res.status(status).json({ error: e.message || 'Unable to purchase wishlist item' });
    }
  }

  async archiveItem(req: AuthRequest, res: Response) {
    try {
      const item = await wishlistService.archiveItem(req.dbUser.id, req.params.id);
      res.json(item);
    } catch (e: any) {
      console.error('[Wishlist] Failed to archive item:', e);
      const status = e.message === 'Wishlist item not found' ? 404 : 400;
      res.status(status).json({ error: e.message || 'Unable to archive wishlist item' });
    }
  }

  async restoreItem(req: AuthRequest, res: Response) {
    try {
      const item = await wishlistService.restoreItem(req.dbUser.id, req.params.id);
      res.json(item);
    } catch (e: any) {
      console.error('[Wishlist] Failed to restore item:', e);
      const status = e.message === 'Wishlist item not found' ? 404 : 400;
      res.status(status).json({ error: e.message || 'Unable to restore wishlist item' });
    }
  }

  async deleteItem(req: AuthRequest, res: Response) {
    try {
      const result = await wishlistService.deleteItem(req.dbUser.id, req.params.id);
      res.json(result);
    } catch (e: any) {
      console.error('[Wishlist] Failed to delete item:', e);
      const status = e.message === 'Wishlist item not found' ? 404 : 400;
      res.status(status).json({ error: e.message || 'Unable to delete wishlist item' });
    }
  }

  async createBundle(req: AuthRequest, res: Response) {
    try {
      const bundle = await wishlistService.createBundle(req.dbUser.id, req.body);
      res.status(201).json(bundle);
    } catch (e: any) {
      console.error('[Wishlist] Failed to create bundle:', e);
      res.status(400).json({ error: e.message || 'Unable to create wishlist bundle' });
    }
  }

  async updateBundle(req: AuthRequest, res: Response) {
    try {
      const bundle = await wishlistService.updateBundle(req.dbUser.id, req.params.id, req.body);
      res.json(bundle);
    } catch (e: any) {
      console.error('[Wishlist] Failed to update bundle:', e);
      const status = e.message === 'Wishlist bundle not found' ? 404 : 400;
      res.status(status).json({ error: e.message || 'Unable to update wishlist bundle' });
    }
  }

  async purchaseBundle(req: AuthRequest, res: Response) {
    try {
      const result = await wishlistService.purchaseBundle(req.dbUser.id, req.params.id, req.body || {});
      res.json(result);
    } catch (e: any) {
      console.error('[Wishlist] Failed to purchase bundle:', e);
      const status = e.message === 'Wishlist bundle not found' ? 404 : 400;
      res.status(status).json({ error: e.message || 'Unable to purchase wishlist bundle' });
    }
  }

  async deleteBundle(req: AuthRequest, res: Response) {
    try {
      const result = await wishlistService.deleteBundle(req.dbUser.id, req.params.id);
      res.json(result);
    } catch (e: any) {
      console.error('[Wishlist] Failed to delete bundle:', e);
      const status = e.message === 'Wishlist bundle not found' ? 404 : 400;
      res.status(status).json({ error: e.message || 'Unable to delete wishlist bundle' });
    }
  }
}

export const wishlistController = new WishlistController();
