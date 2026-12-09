import { Router } from 'express';
import { requireAuth } from '../../src/middleware/auth.js';
import { wishlistController } from '../controllers/WishlistController.js';

const router = Router();

router.get('/wishlist', requireAuth, (req, res) => wishlistController.getWishlist(req as any, res));
router.post('/wishlist/items', requireAuth, (req, res) => wishlistController.createItem(req as any, res));
router.put('/wishlist/items/:id', requireAuth, (req, res) => wishlistController.updateItem(req as any, res));
router.post('/wishlist/items/:id/price', requireAuth, (req, res) =>
  wishlistController.recordPriceUpdate(req as any, res)
);
router.post('/wishlist/items/:id/purchase', requireAuth, (req, res) =>
  wishlistController.purchaseItem(req as any, res)
);
router.post('/wishlist/items/:id/archive', requireAuth, (req, res) =>
  wishlistController.archiveItem(req as any, res)
);
router.post('/wishlist/items/:id/restore', requireAuth, (req, res) =>
  wishlistController.restoreItem(req as any, res)
);
router.delete('/wishlist/items/:id', requireAuth, (req, res) =>
  wishlistController.deleteItem(req as any, res)
);

router.post('/wishlist/bundles', requireAuth, (req, res) =>
  wishlistController.createBundle(req as any, res)
);
router.put('/wishlist/bundles/:id', requireAuth, (req, res) =>
  wishlistController.updateBundle(req as any, res)
);
router.post('/wishlist/bundles/:id/purchase', requireAuth, (req, res) =>
  wishlistController.purchaseBundle(req as any, res)
);
router.delete('/wishlist/bundles/:id', requireAuth, (req, res) =>
  wishlistController.deleteBundle(req as any, res)
);

export default router;
