import { Router } from 'express';
import { eq, and, desc, sql } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import {
  transactionTemplates,
  wallets,
  financialContexts,
  transactions,
} from '../../src/db/schema.js';
import { requireAuth, AuthRequest } from '../../src/middleware/auth.js';
import { sendApiError, ApiError } from '../utils/apiContract.js';
import {
  validateTransactionTemplateInput,
  detectTemplateSuggestions,
  type TransactionTemplateRecord,
} from '../../src/features/templates/domain/transactionTemplates.js';

const router = Router();
router.use(requireAuth);

function mapRow(row: typeof transactionTemplates.$inferSelect): TransactionTemplateRecord {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    transactionType: row.transactionType as TransactionTemplateRecord['transactionType'],
    defaultAmount: row.defaultAmount !== null ? Number.parseFloat(String(row.defaultAmount)) : null,
    currency: row.currency,
    sourceWalletId: row.sourceWalletId || null,
    destinationWalletId: row.destinationWalletId || null,
    category: row.category || null,
    merchantCanonical: row.merchantCanonical || null,
    notesTemplate: row.notesTemplate || null,
    contextId: row.contextId || null,
    isFavorite: Boolean(row.isFavorite),
    usageCount: Number(row.usageCount || 0),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
  };
}

async function assertOwnedReferences(
  userId: string,
  refs: {
    sourceWalletId?: string | null;
    destinationWalletId?: string | null;
    contextId?: string | null;
  }
) {
  if (refs.sourceWalletId) {
    const [w] = await db
      .select({ id: wallets.id })
      .from(wallets)
      .where(and(eq(wallets.id, refs.sourceWalletId), eq(wallets.userId, userId)))
      .limit(1);
    if (!w) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Source wallet does not belong to this account.');
    }
  }
  if (refs.destinationWalletId) {
    const [w] = await db
      .select({ id: wallets.id })
      .from(wallets)
      .where(and(eq(wallets.id, refs.destinationWalletId), eq(wallets.userId, userId)))
      .limit(1);
    if (!w) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Destination wallet does not belong to this account.'
      );
    }
  }
  if (refs.contextId) {
    const [ctx] = await db
      .select({ id: financialContexts.id })
      .from(financialContexts)
      .where(and(eq(financialContexts.id, refs.contextId), eq(financialContexts.userId, userId)))
      .limit(1);
    if (!ctx) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Financial context does not belong to this account.');
    }
  }
}

/**
 * GET /api/transaction-templates
 */
router.get('/transaction-templates', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const rows = await db
      .select()
      .from(transactionTemplates)
      .where(eq(transactionTemplates.userId, userId))
      .orderBy(
        desc(transactionTemplates.isFavorite),
        desc(transactionTemplates.usageCount),
        desc(transactionTemplates.updatedAt)
      )
      .limit(100);

    res.json({ templates: rows.map(mapRow) });
  } catch (err) {
    sendApiError(res, err, 'Failed to load transaction templates.');
  }
});

/**
 * GET /api/transaction-templates/suggestions
 */
router.get('/transaction-templates/suggestions', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const [existingRows, recentTxs] = await Promise.all([
      db
        .select()
        .from(transactionTemplates)
        .where(eq(transactionTemplates.userId, userId))
        .limit(100),
      db
        .select({
          id: transactions.id,
          type: transactions.type,
          amount: transactions.amount,
          category: transactions.category,
          notes: transactions.notes,
          walletId: transactions.walletId,
          createdAt: transactions.createdAt,
        })
        .from(transactions)
        .where(eq(transactions.userId, userId))
        .orderBy(desc(transactions.createdAt))
        .limit(300),
    ]);

    const suggestions = detectTemplateSuggestions(
      recentTxs.map((t) => ({
        id: t.id,
        type: t.type,
        amount: t.amount,
        category: t.category,
        notes: t.notes,
        walletId: t.walletId,
        createdAt:
          t.createdAt instanceof Date ? t.createdAt.toISOString() : String(t.createdAt),
      })),
      existingRows.map(mapRow)
    );

    res.json({ suggestions });
  } catch (err) {
    sendApiError(res, err, 'Failed to compute template suggestions.');
  }
});

/**
 * POST /api/transaction-templates
 */
router.post('/transaction-templates', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const check = validateTransactionTemplateInput(req.body || {});
    if (!check.valid || !check.normalized) {
      throw new ApiError(400, 'VALIDATION_ERROR', check.error || 'Invalid template data.');
    }

    await assertOwnedReferences(userId, check.normalized);

    const [created] = await db
      .insert(transactionTemplates)
      .values({
        userId,
        name: check.normalized.name,
        transactionType: check.normalized.transactionType,
        defaultAmount:
          check.normalized.defaultAmount !== null ? String(check.normalized.defaultAmount) : null,
        currency: check.normalized.currency,
        sourceWalletId: check.normalized.sourceWalletId,
        destinationWalletId: check.normalized.destinationWalletId,
        category: check.normalized.category,
        merchantCanonical: check.normalized.merchantCanonical,
        notesTemplate: check.normalized.notesTemplate,
        contextId: check.normalized.contextId,
        isFavorite: check.normalized.isFavorite,
      })
      .returning();

    res.status(201).json({ template: mapRow(created) });
  } catch (err) {
    sendApiError(res, err, 'Failed to create transaction template.');
  }
});

/**
 * PATCH /api/transaction-templates/:id
 */
router.patch('/transaction-templates/:id', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const id = String(req.params.id || '').trim();

    const [existing] = await db
      .select()
      .from(transactionTemplates)
      .where(and(eq(transactionTemplates.id, id), eq(transactionTemplates.userId, userId)))
      .limit(1);

    if (!existing) {
      throw new ApiError(404, 'NOT_FOUND', 'Transaction template not found.');
    }

    const merged = {
      name: req.body?.name ?? existing.name,
      transactionType: req.body?.transactionType ?? req.body?.type ?? existing.transactionType,
      defaultAmount:
        req.body?.defaultAmount !== undefined ? req.body.defaultAmount : existing.defaultAmount,
      currency: req.body?.currency ?? existing.currency,
      sourceWalletId:
        req.body?.sourceWalletId !== undefined ? req.body.sourceWalletId : existing.sourceWalletId,
      destinationWalletId:
        req.body?.destinationWalletId !== undefined
          ? req.body.destinationWalletId
          : existing.destinationWalletId,
      category: req.body?.category !== undefined ? req.body.category : existing.category,
      merchantCanonical:
        req.body?.merchantCanonical !== undefined
          ? req.body.merchantCanonical
          : existing.merchantCanonical,
      notesTemplate:
        req.body?.notesTemplate !== undefined ? req.body.notesTemplate : existing.notesTemplate,
      contextId: req.body?.contextId !== undefined ? req.body.contextId : existing.contextId,
      isFavorite: req.body?.isFavorite !== undefined ? req.body.isFavorite : existing.isFavorite,
    };

    const check = validateTransactionTemplateInput(merged);
    if (!check.valid || !check.normalized) {
      throw new ApiError(400, 'VALIDATION_ERROR', check.error || 'Invalid template update.');
    }

    await assertOwnedReferences(userId, check.normalized);

    const [updated] = await db
      .update(transactionTemplates)
      .set({
        name: check.normalized.name,
        transactionType: check.normalized.transactionType,
        defaultAmount:
          check.normalized.defaultAmount !== null ? String(check.normalized.defaultAmount) : null,
        currency: check.normalized.currency,
        sourceWalletId: check.normalized.sourceWalletId,
        destinationWalletId: check.normalized.destinationWalletId,
        category: check.normalized.category,
        merchantCanonical: check.normalized.merchantCanonical,
        notesTemplate: check.normalized.notesTemplate,
        contextId: check.normalized.contextId,
        isFavorite: check.normalized.isFavorite,
        updatedAt: new Date(),
      })
      .where(and(eq(transactionTemplates.id, id), eq(transactionTemplates.userId, userId)))
      .returning();

    res.json({ template: mapRow(updated) });
  } catch (err) {
    sendApiError(res, err, 'Failed to update transaction template.');
  }
});

/**
 * POST /api/transaction-templates/:id/record-use
 * Called ONLY after a transaction created from this template succeeds.
 */
router.post('/transaction-templates/:id/record-use', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const id = String(req.params.id || '').trim();

    const [updated] = await db
      .update(transactionTemplates)
      .set({
        usageCount: sql`${transactionTemplates.usageCount} + 1`,
        lastUsedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(transactionTemplates.id, id), eq(transactionTemplates.userId, userId)))
      .returning();

    if (!updated) {
      throw new ApiError(404, 'NOT_FOUND', 'Transaction template not found.');
    }

    res.json({ template: mapRow(updated) });
  } catch (err) {
    sendApiError(res, err, 'Failed to record template usage.');
  }
});

/**
 * DELETE /api/transaction-templates/:id
 * Non-destructive to historical transactions.
 */
router.delete('/transaction-templates/:id', async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const id = String(req.params.id || '').trim();

    const [deleted] = await db
      .delete(transactionTemplates)
      .where(and(eq(transactionTemplates.id, id), eq(transactionTemplates.userId, userId)))
      .returning({ id: transactionTemplates.id });

    if (!deleted) {
      throw new ApiError(404, 'NOT_FOUND', 'Transaction template not found.');
    }

    res.json({ deletedId: deleted.id });
  } catch (err) {
    sendApiError(res, err, 'Failed to delete transaction template.');
  }
});

export default router;
