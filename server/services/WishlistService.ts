import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import {
  financialContexts,
  goals,
  wallets,
  wishlistBundles,
  wishlistItems,
} from '../../src/db/schema.js';
import { coreAuditService } from './CoreAuditService.js';
import { transactionService } from './TransactionService.js';
import { walletRepository } from '../repositories/WalletRepository.js';
import { normalizeCategory } from '../../src/lib/categories.js';
import {
  parsePriceHistory,
  validateWishlistBundleInput,
  validateWishlistItemInput,
} from '../../src/lib/wishlistEngine.js';
import type {
  WishlistBundle,
  WishlistItem,
  WishlistPricePoint,
  WishlistPriority,
} from '../../src/types/index.js';

export interface CreateWishlistItemDTO {
  name: string;
  estimatedPrice: number;
  currency?: string;
  targetPrice?: number | null;
  category?: string;
  priority?: WishlistPriority;
  walletId?: string | null;
  goalId?: string | null;
  contextId?: string | null;
  bundleId?: string | null;
  merchant?: string | null;
  productUrl?: string | null;
  notes?: string | null;
  coolingOffHours?: number;
  targetBuyDate?: string | null;
}

export interface UpdateWishlistItemDTO extends Partial<CreateWishlistItemDTO> {
  status?: 'wanted' | 'purchased' | 'archived';
}

export interface PurchaseWishlistItemDTO {
  actualPrice?: number;
  walletId?: string;
  transactionDate?: string;
  category?: string;
  contextId?: string | null;
  notes?: string;
  idempotencyKey?: string;
}

export interface CreateWishlistBundleDTO {
  name: string;
  description?: string | null;
  contextId?: string | null;
  targetDate?: string | null;
  itemIds?: string[];
}

export interface UpdateWishlistBundleDTO extends Partial<CreateWishlistBundleDTO> {
  status?: 'active' | 'purchased' | 'archived';
}

const VALID_PRIORITIES = new Set<WishlistPriority>(['essential', 'high', 'medium', 'someday']);

const round2 = (n: number): number =>
  Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;

function serializeItem(row: any): WishlistItem {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    estimatedPrice: Number(row.estimatedPrice || 0),
    currency: String(row.currency || 'MAD').toUpperCase(),
    estimatedPriceMad: Number(row.estimatedPriceMad ?? row.estimatedPrice ?? 0),
    initialPrice: Number(row.initialPrice ?? row.estimatedPrice ?? 0),
    targetPrice:
      row.targetPrice !== null && row.targetPrice !== undefined && row.targetPrice !== ''
        ? Number(row.targetPrice)
        : null,
    actualPaidPrice:
      row.actualPaidPrice !== null && row.actualPaidPrice !== undefined && row.actualPaidPrice !== ''
        ? Number(row.actualPaidPrice)
        : null,
    category: normalizeCategory(row.category || '🛠️ Home, Tech & Equipment'),
    priority: (VALID_PRIORITIES.has(row.priority) ? row.priority : 'medium') as WishlistPriority,
    status: (row.status || 'wanted') as WishlistItem['status'],
    walletId: row.walletId || null,
    goalId: row.goalId || null,
    contextId: row.contextId || null,
    bundleId: row.bundleId || null,
    merchant: row.merchant || null,
    productUrl: row.productUrl || null,
    notes: row.notes || null,
    coolingOffHours: Number(row.coolingOffHours || 0),
    coolingOffUntil: row.coolingOffUntil ? new Date(row.coolingOffUntil).toISOString() : null,
    priceHistory: parsePriceHistory(row.priceHistoryJson),
    linkedTransactionId: row.linkedTransactionId || null,
    targetBuyDate: row.targetBuyDate ? new Date(row.targetBuyDate).toISOString() : null,
    purchasedAt: row.purchasedAt ? new Date(row.purchasedAt).toISOString() : null,
    archivedAt: row.archivedAt ? new Date(row.archivedAt).toISOString() : null,
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
  };
}

function serializeBundle(row: any): WishlistBundle {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    description: row.description || null,
    contextId: row.contextId || null,
    targetDate: row.targetDate ? new Date(row.targetDate).toISOString() : null,
    status: (row.status || 'active') as WishlistBundle['status'],
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
  };
}

export class WishlistService {
  private async resolveRateToMad(userId: string, currency: string): Promise<number> {
    const clean = String(currency || 'MAD').toUpperCase().trim() || 'MAD';
    if (clean === 'MAD') return 1;
    try {
      const fx = await coreAuditService.getExchangeRates(userId);
      const rate = Number(fx?.ratesToMad?.[clean]);
      return Number.isFinite(rate) && rate > 0 ? rate : 1;
    } catch {
      return clean === 'USD' ? 9.95 : clean === 'EUR' ? 10.8 : 1;
    }
  }

  private async verifyOptionalReferences(
    userId: string,
    refs: {
      walletId?: string | null;
      goalId?: string | null;
      contextId?: string | null;
      bundleId?: string | null;
    }
  ) {
    let walletId = refs.walletId ? String(refs.walletId).trim() : null;
    if (walletId) {
      const [w] = await db
        .select({ id: wallets.id })
        .from(wallets)
        .where(and(eq(wallets.id, walletId), eq(wallets.userId, userId)))
        .limit(1);
      if (!w) walletId = null;
    }

    let goalId = refs.goalId ? String(refs.goalId).trim() : null;
    if (goalId) {
      const [g] = await db
        .select({ id: goals.id })
        .from(goals)
        .where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
        .limit(1);
      if (!g) goalId = null;
    }

    let contextId = refs.contextId ? String(refs.contextId).trim() : null;
    if (contextId) {
      const [c] = await db
        .select({ id: financialContexts.id })
        .from(financialContexts)
        .where(and(eq(financialContexts.id, contextId), eq(financialContexts.userId, userId)))
        .limit(1);
      if (!c) contextId = null;
    }

    let bundleId = refs.bundleId ? String(refs.bundleId).trim() : null;
    if (bundleId) {
      const [b] = await db
        .select({ id: wishlistBundles.id })
        .from(wishlistBundles)
        .where(and(eq(wishlistBundles.id, bundleId), eq(wishlistBundles.userId, userId)))
        .limit(1);
      if (!b) bundleId = null;
    }

    return { walletId, goalId, contextId, bundleId };
  }

  async getWishlistForUser(userId: string): Promise<{ items: WishlistItem[]; bundles: WishlistBundle[] }> {
    const [itemRows, bundleRows] = await Promise.all([
      db
        .select()
        .from(wishlistItems)
        .where(eq(wishlistItems.userId, userId))
        .orderBy(desc(wishlistItems.createdAt)),
      db
        .select()
        .from(wishlistBundles)
        .where(eq(wishlistBundles.userId, userId))
        .orderBy(desc(wishlistBundles.createdAt)),
    ]);

    return {
      items: itemRows.map(serializeItem),
      bundles: bundleRows.map(serializeBundle),
    };
  }

  async getItemById(id: string, userId: string): Promise<WishlistItem> {
    const [row] = await db
      .select()
      .from(wishlistItems)
      .where(and(eq(wishlistItems.id, id), eq(wishlistItems.userId, userId)))
      .limit(1);
    if (!row) throw new Error('Wishlist item not found');
    return serializeItem(row);
  }

  async createItem(userId: string, dto: CreateWishlistItemDTO): Promise<WishlistItem> {
    const validation = validateWishlistItemInput(dto);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    const currency = String(dto.currency || 'MAD').toUpperCase().trim() || 'MAD';
    const price = round2(Number(dto.estimatedPrice));
    const rate = await this.resolveRateToMad(userId, currency);
    const priceMad = round2(price * rate);

    const targetPrice =
      dto.targetPrice !== undefined && dto.targetPrice !== null && String(dto.targetPrice) !== ''
        ? round2(Number(dto.targetPrice))
        : null;

    const coolingOffHours = Math.max(0, Math.round(Number(dto.coolingOffHours || 0)));
    const now = new Date();
    const coolingOffUntil =
      coolingOffHours > 0 ? new Date(now.getTime() + coolingOffHours * 3600 * 1000) : null;

    const refs = await this.verifyOptionalReferences(userId, {
      walletId: dto.walletId,
      goalId: dto.goalId,
      contextId: dto.contextId,
      bundleId: dto.bundleId,
    });

    const initialHistory: WishlistPricePoint[] = [
      {
        price,
        recordedAt: now.toISOString(),
        note: 'Initial target',
      },
    ];

    const priority: WishlistPriority =
      dto.priority && VALID_PRIORITIES.has(dto.priority) ? dto.priority : 'medium';

    const [inserted] = await db
      .insert(wishlistItems)
      .values({
        userId,
        name: dto.name.trim(),
        estimatedPrice: String(price),
        currency,
        estimatedPriceMad: String(priceMad),
        initialPrice: String(price),
        targetPrice: targetPrice !== null ? String(targetPrice) : null,
        category: normalizeCategory(dto.category || '🛠️ Home, Tech & Equipment'),
        priority,
        status: 'wanted',
        walletId: refs.walletId,
        goalId: refs.goalId,
        contextId: refs.contextId,
        bundleId: refs.bundleId,
        merchant: dto.merchant?.trim() || null,
        productUrl: dto.productUrl?.trim() || null,
        notes: dto.notes?.trim() || null,
        coolingOffHours,
        coolingOffUntil,
        priceHistoryJson: JSON.stringify(initialHistory),
        targetBuyDate: dto.targetBuyDate ? new Date(dto.targetBuyDate) : null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return serializeItem(inserted);
  }

  async updateItem(userId: string, id: string, dto: UpdateWishlistItemDTO): Promise<WishlistItem> {
    const existing = await this.getItemById(id, userId);

    const nextName = dto.name !== undefined ? dto.name : existing.name;
    const nextPrice = dto.estimatedPrice !== undefined ? Number(dto.estimatedPrice) : existing.estimatedPrice;
    const nextTarget =
      dto.targetPrice !== undefined
        ? dto.targetPrice === null || String(dto.targetPrice) === ''
          ? null
          : Number(dto.targetPrice)
        : existing.targetPrice;
    const nextPriority = dto.priority !== undefined ? dto.priority : existing.priority;
    const nextCooling =
      dto.coolingOffHours !== undefined ? Math.max(0, Math.round(Number(dto.coolingOffHours))) : existing.coolingOffHours;
    const nextUrl = dto.productUrl !== undefined ? dto.productUrl : existing.productUrl;

    const validation = validateWishlistItemInput({
      name: nextName,
      estimatedPrice: nextPrice,
      targetPrice: nextTarget,
      priority: nextPriority,
      coolingOffHours: nextCooling,
      productUrl: nextUrl,
    });
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    const currency = (dto.currency ?? existing.currency ?? 'MAD').toUpperCase().trim() || 'MAD';
    const roundedPrice = round2(nextPrice);
    const rate = await this.resolveRateToMad(userId, currency);
    const priceMad = round2(roundedPrice * rate);

    const refs = await this.verifyOptionalReferences(userId, {
      walletId: dto.walletId !== undefined ? dto.walletId : existing.walletId,
      goalId: dto.goalId !== undefined ? dto.goalId : existing.goalId,
      contextId: dto.contextId !== undefined ? dto.contextId : existing.contextId,
      bundleId: dto.bundleId !== undefined ? dto.bundleId : existing.bundleId,
    });

    const now = new Date();
    const nextHistory = [...(existing.priceHistory || [])];
    if (roundedPrice !== existing.estimatedPrice) {
      nextHistory.push({
        price: roundedPrice,
        recordedAt: now.toISOString(),
        note: 'Edited price',
      });
    }

    let coolingOffUntil: Date | null = existing.coolingOffUntil ? new Date(existing.coolingOffUntil) : null;
    if (dto.coolingOffHours !== undefined && nextCooling !== existing.coolingOffHours) {
      coolingOffUntil = nextCooling > 0 ? new Date(now.getTime() + nextCooling * 3600 * 1000) : null;
    }

    const [updated] = await db
      .update(wishlistItems)
      .set({
        name: String(nextName).trim(),
        estimatedPrice: String(roundedPrice),
        currency,
        estimatedPriceMad: String(priceMad),
        targetPrice: nextTarget !== null ? String(round2(nextTarget)) : null,
        category: dto.category !== undefined ? normalizeCategory(dto.category) : existing.category,
        priority: nextPriority,
        walletId: refs.walletId,
        goalId: refs.goalId,
        contextId: refs.contextId,
        bundleId: refs.bundleId,
        merchant: dto.merchant !== undefined ? dto.merchant?.trim() || null : existing.merchant,
        productUrl: nextUrl ? String(nextUrl).trim() : null,
        notes: dto.notes !== undefined ? dto.notes?.trim() || null : existing.notes,
        coolingOffHours: nextCooling,
        coolingOffUntil,
        priceHistoryJson: JSON.stringify(nextHistory.slice(-25)),
        targetBuyDate:
          dto.targetBuyDate !== undefined
            ? dto.targetBuyDate
              ? new Date(dto.targetBuyDate)
              : null
            : existing.targetBuyDate
              ? new Date(existing.targetBuyDate)
              : null,
        updatedAt: now,
      })
      .where(and(eq(wishlistItems.id, id), eq(wishlistItems.userId, userId)))
      .returning();

    return serializeItem(updated);
  }

  async recordPriceUpdate(
    userId: string,
    id: string,
    payload: { newPrice: number; targetPrice?: number | null; note?: string }
  ): Promise<WishlistItem> {
    const existing = await this.getItemById(id, userId);
    const newPrice = round2(Number(payload.newPrice));
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      throw new Error('New observed price must be greater than zero.');
    }

    let targetPrice = existing.targetPrice;
    if (payload.targetPrice !== undefined) {
      if (payload.targetPrice === null || String(payload.targetPrice) === '') {
        targetPrice = null;
      } else {
        const parsedTarget = round2(Number(payload.targetPrice));
        if (!Number.isFinite(parsedTarget) || parsedTarget <= 0) {
          throw new Error('Target price must be a positive number.');
        }
        targetPrice = parsedTarget;
      }
    }

    const rate = await this.resolveRateToMad(userId, existing.currency);
    const priceMad = round2(newPrice * rate);
    const now = new Date();

    const history = [...(existing.priceHistory || [])];
    history.push({
      price: newPrice,
      recordedAt: now.toISOString(),
      note: payload.note?.trim() || null,
    });

    const [updated] = await db
      .update(wishlistItems)
      .set({
        estimatedPrice: String(newPrice),
        estimatedPriceMad: String(priceMad),
        targetPrice: targetPrice !== null ? String(targetPrice) : null,
        priceHistoryJson: JSON.stringify(history.slice(-25)),
        updatedAt: now,
      })
      .where(and(eq(wishlistItems.id, id), eq(wishlistItems.userId, userId)))
      .returning();

    return serializeItem(updated);
  }

  async archiveItem(userId: string, id: string): Promise<WishlistItem> {
    const existing = await this.getItemById(id, userId);
    if (existing.status === 'purchased') {
      throw new Error('Purchased wishlist items cannot be archived.');
    }
    const now = new Date();
    const [updated] = await db
      .update(wishlistItems)
      .set({
        status: 'archived',
        archivedAt: now,
        updatedAt: now,
      })
      .where(and(eq(wishlistItems.id, id), eq(wishlistItems.userId, userId)))
      .returning();
    return serializeItem(updated);
  }

  async restoreItem(userId: string, id: string): Promise<WishlistItem> {
    const existing = await this.getItemById(id, userId);
    if (existing.status === 'purchased') {
      throw new Error('Purchased wishlist items cannot be restored to active wishlist.');
    }
    const now = new Date();
    const [updated] = await db
      .update(wishlistItems)
      .set({
        status: 'wanted',
        archivedAt: null,
        updatedAt: now,
      })
      .where(and(eq(wishlistItems.id, id), eq(wishlistItems.userId, userId)))
      .returning();
    return serializeItem(updated);
  }

  async deleteItem(userId: string, id: string): Promise<{ deleted: true; id: string }> {
    const existing = await this.getItemById(id, userId);
    await db
      .delete(wishlistItems)
      .where(and(eq(wishlistItems.id, existing.id), eq(wishlistItems.userId, userId)));
    return { deleted: true, id: existing.id };
  }

  async purchaseItem(
    userId: string,
    id: string,
    dto: PurchaseWishlistItemDTO
  ): Promise<{ item: WishlistItem; transaction: any }> {
    const existing = await this.getItemById(id, userId);
    if (existing.status === 'purchased') {
      throw new Error('This wishlist item has already been marked as purchased.');
    }

    const userWallets = await walletRepository.findAllByUserId(userId);
    let targetWalletId = dto.walletId?.trim() || existing.walletId || '';
    if (!targetWalletId || !userWallets.some((w) => w.id === targetWalletId)) {
      const preferredWallet =
        userWallets.find((w) => w.isMain) ||
        userWallets.find((w) => w.type === 'Bank') ||
        userWallets.find((w) => w.type === 'Cash') ||
        userWallets[0];
      targetWalletId = preferredWallet?.id || '';
    }

    if (!targetWalletId) {
      throw new Error('A payment wallet is required to log this purchase.');
    }

    const actualPaid =
      dto.actualPrice !== undefined && dto.actualPrice !== null
        ? round2(Number(dto.actualPrice))
        : existing.estimatedPriceMad || existing.estimatedPrice;

    if (!Number.isFinite(actualPaid) || actualPaid <= 0) {
      throw new Error('Actual purchase price must be greater than zero.');
    }

    const rate = await this.resolveRateToMad(userId, existing.currency);
    const txAmountMad =
      dto.actualPrice !== undefined && dto.actualPrice !== null
        ? round2(actualPaid)
        : existing.currency !== 'MAD'
          ? round2(existing.estimatedPrice * rate)
          : round2(existing.estimatedPrice);

    const category = normalizeCategory(dto.category || existing.category || '🛠️ Home, Tech & Equipment');
    const contextId = dto.contextId !== undefined ? dto.contextId : existing.contextId;
    const notesText =
      dto.notes?.trim() ||
      `Wishlist Purchase: ${existing.name}${existing.merchant ? ` (${existing.merchant})` : ''}`;

    const createdTx = await transactionService.createTransaction(userId, {
      amount: txAmountMad,
      currency: 'MAD',
      exchangeRateUsed: 1,
      type: 'Expense',
      walletId: targetWalletId,
      category,
      notes: notesText,
      transaction_date: dto.transactionDate || new Date().toISOString().slice(0, 10),
      contextId: contextId || null,
      idempotencyKey: dto.idempotencyKey || `wishlist-buy-${existing.id}`,
    });

    const now = new Date();
    const [updated] = await db
      .update(wishlistItems)
      .set({
        status: 'purchased',
        actualPaidPrice: String(txAmountMad),
        linkedTransactionId: createdTx.id,
        walletId: targetWalletId,
        contextId: contextId || null,
        purchasedAt: now,
        updatedAt: now,
      })
      .where(and(eq(wishlistItems.id, existing.id), eq(wishlistItems.userId, userId)))
      .returning();

    return {
      item: serializeItem(updated),
      transaction: createdTx,
    };
  }

  async createBundle(userId: string, dto: CreateWishlistBundleDTO): Promise<WishlistBundle> {
    const validation = validateWishlistBundleInput(dto);
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    const refs = await this.verifyOptionalReferences(userId, {
      contextId: dto.contextId,
    });
    const now = new Date();

    const [inserted] = await db
      .insert(wishlistBundles)
      .values({
        userId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        contextId: refs.contextId,
        targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (Array.isArray(dto.itemIds) && dto.itemIds.length > 0) {
      for (const itemId of dto.itemIds) {
        await db
          .update(wishlistItems)
          .set({ bundleId: inserted.id, updatedAt: now })
          .where(and(eq(wishlistItems.id, itemId), eq(wishlistItems.userId, userId)));
      }
    }

    return serializeBundle(inserted);
  }

  async updateBundle(
    userId: string,
    id: string,
    dto: UpdateWishlistBundleDTO
  ): Promise<WishlistBundle> {
    const [existing] = await db
      .select()
      .from(wishlistBundles)
      .where(and(eq(wishlistBundles.id, id), eq(wishlistBundles.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('Wishlist bundle not found');

    const nextName = dto.name !== undefined ? dto.name : existing.name;
    const validation = validateWishlistBundleInput({ name: nextName });
    if (!validation.valid) {
      throw new Error(validation.error);
    }

    const refs = await this.verifyOptionalReferences(userId, {
      contextId: dto.contextId !== undefined ? dto.contextId : existing.contextId,
    });
    const now = new Date();

    const [updated] = await db
      .update(wishlistBundles)
      .set({
        name: String(nextName).trim(),
        description: dto.description !== undefined ? dto.description?.trim() || null : existing.description,
        contextId: refs.contextId,
        targetDate:
          dto.targetDate !== undefined
            ? dto.targetDate
              ? new Date(dto.targetDate)
              : null
            : existing.targetDate,
        status: dto.status ?? existing.status,
        updatedAt: now,
      })
      .where(and(eq(wishlistBundles.id, id), eq(wishlistBundles.userId, userId)))
      .returning();

    if (Array.isArray(dto.itemIds)) {
      const currentItems = await db
        .select({ id: wishlistItems.id })
        .from(wishlistItems)
        .where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.bundleId, id)));
      const desiredSet = new Set(dto.itemIds);
      for (const item of currentItems) {
        if (!desiredSet.has(item.id)) {
          await db
            .update(wishlistItems)
            .set({ bundleId: null, updatedAt: now })
            .where(and(eq(wishlistItems.id, item.id), eq(wishlistItems.userId, userId)));
        }
      }
      for (const itemId of desiredSet) {
        await db
          .update(wishlistItems)
          .set({ bundleId: id, updatedAt: now })
          .where(and(eq(wishlistItems.id, itemId), eq(wishlistItems.userId, userId)));
      }
    }

    return serializeBundle(updated);
  }

  async deleteBundle(userId: string, id: string): Promise<{ deleted: true; id: string }> {
    const [existing] = await db
      .select()
      .from(wishlistBundles)
      .where(and(eq(wishlistBundles.id, id), eq(wishlistBundles.userId, userId)))
      .limit(1);
    if (!existing) throw new Error('Wishlist bundle not found');

    await db
      .update(wishlistItems)
      .set({ bundleId: null, updatedAt: new Date() })
      .where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.bundleId, id)));

    await db
      .delete(wishlistBundles)
      .where(and(eq(wishlistBundles.id, id), eq(wishlistBundles.userId, userId)));

    return { deleted: true, id };
  }

  async purchaseBundle(
    userId: string,
    bundleId: string,
    payload: {
      walletId?: string;
      transactionDate?: string;
      itemOverrides?: Record<string, number>;
    }
  ): Promise<{ bundle: WishlistBundle; purchasedItems: WishlistItem[]; transactions: any[] }> {
    const [existingBundle] = await db
      .select()
      .from(wishlistBundles)
      .where(and(eq(wishlistBundles.id, bundleId), eq(wishlistBundles.userId, userId)))
      .limit(1);
    if (!existingBundle) throw new Error('Wishlist bundle not found');

    const bundleItems = await db
      .select()
      .from(wishlistItems)
      .where(
        and(
          eq(wishlistItems.userId, userId),
          eq(wishlistItems.bundleId, bundleId),
          eq(wishlistItems.status, 'wanted')
        )
      );

    if (bundleItems.length === 0) {
      throw new Error('No active items in this bundle to purchase.');
    }

    const purchasedItems: WishlistItem[] = [];
    const createdTransactions: any[] = [];

    for (const row of bundleItems) {
      const overridePrice = payload.itemOverrides?.[row.id];
      const result = await this.purchaseItem(userId, row.id, {
        actualPrice: overridePrice !== undefined ? Number(overridePrice) : undefined,
        walletId: payload.walletId,
        transactionDate: payload.transactionDate,
        contextId: row.contextId || existingBundle.contextId || null,
        notes: `Bundle "${existingBundle.name}" · ${row.name}`,
      });
      purchasedItems.push(result.item);
      createdTransactions.push(result.transaction);
    }

    const [updatedBundle] = await db
      .update(wishlistBundles)
      .set({ status: 'purchased', updatedAt: new Date() })
      .where(and(eq(wishlistBundles.id, bundleId), eq(wishlistBundles.userId, userId)))
      .returning();

    return {
      bundle: serializeBundle(updatedBundle),
      purchasedItems,
      transactions: createdTransactions,
    };
  }
}

export const wishlistService = new WishlistService();
