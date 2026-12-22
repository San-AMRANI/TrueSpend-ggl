/**
 * Phase 6 — Merchant Intelligence API Routes (ADR-008).
 *
 * Strictly user-scoped, bounded pagination, and non-destructive alias confirmation
 * built on the existing `counterparties` table and `transactions` ledger.
 */

import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { requireAuth, requireFeature, AuthRequest } from '../../src/middleware/auth.js';
import { db } from '../../src/db/index.js';
import { counterparties, wallets } from '../../src/db/schema.js';
import { transactionService } from '../services/TransactionService.js';
import { coreAuditService } from '../services/CoreAuditService.js';
import { ApiError, sendApiError } from '../utils/apiContract.js';
import {
  buildMerchantIntelligenceSuite,
  type UserMerchantAliasRule,
} from '../../src/features/merchants/domain/merchantAnalytics.js';

const router = Router();

async function loadUserMerchantContext(userId: string) {
  const [txs, userCounterparties, userWallets] = await Promise.all([
    transactionService.getTransactionsForUser(userId),
    db.select().from(counterparties).where(eq(counterparties.userId, userId)),
    db.select().from(wallets).where(eq(wallets.userId, userId)),
  ]);

  const walletNameMap = new Map(userWallets.map((w) => [w.id, w.name]));
  const rules: UserMerchantAliasRule[] = userCounterparties.map((cp) => {
    let aliases: string[] = [];
    try {
      const parsed = JSON.parse(cp.aliasesJson || '[]');
      if (Array.isArray(parsed)) aliases = parsed.filter((a) => typeof a === 'string');
    } catch {
      aliases = [];
    }
    return {
      id: cp.id,
      canonicalName: cp.canonicalName,
      normalizedName: cp.normalizedName,
      aliases,
      defaultCategory: cp.defaultCategory,
      counterpartyType: cp.counterpartyType,
    };
  });

  const ledgerTxs = txs.map((tx: any) => ({
    id: tx.id,
    amount: tx.amount,
    nativeAmount: tx.nativeAmount,
    currency: tx.currency,
    type: tx.type,
    category: tx.category,
    notes: tx.notes,
    walletId: tx.walletId,
    walletName: tx.walletId ? walletNameMap.get(tx.walletId) || 'Wallet' : 'Wallet',
    reimbursableAmount: tx.reimbursableAmount,
    createdAt: tx.createdAt ? new Date(tx.createdAt).toISOString() : new Date().toISOString(),
    counterpartyId: tx.counterpartyId,
  }));

  return { txs, ledgerTxs, rules };
}

router.get('/merchants', requireAuth, requireFeature('analytics.basic'), async (req: any, res) => {
  try {
    const authReq = req as AuthRequest;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    const { ledgerTxs, rules } = await loadUserMerchantContext(authReq.dbUser.id);
    const suite = buildMerchantIntelligenceSuite(ledgerTxs, rules);

    const filtered = search
      ? suite.merchants.filter(
          (m) =>
            m.canonicalName.toLowerCase().includes(search) ||
            m.primaryCategory.toLowerCase().includes(search) ||
            m.rawVariants.some((v) => v.toLowerCase().includes(search))
        )
      : suite.merchants;

    res.json({
      normalizerVersion: suite.normalizerVersion,
      total: filtered.length,
      limit,
      offset,
      totalTrackedNetSpendMad: suite.totalTrackedNetSpendMad,
      recurringCandidatesCount: suite.recurringCandidatesCount,
      anomaliesCount: suite.anomaliesCount,
      merchants: filtered.slice(offset, offset + limit),
    });
  } catch (err) {
    sendApiError(res, err, 'Failed to load merchant intelligence', 500);
  }
});

router.get('/merchants/:merchantKey/detail', requireAuth, requireFeature('analytics.basic'), async (req: any, res) => {
  try {
    const authReq = req as AuthRequest;
    const merchantKey = decodeURIComponent(String(req.params.merchantKey || '')).trim().toLowerCase();
    if (!merchantKey) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Merchant key is required.');
    }

    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 25));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    const { txs, ledgerTxs, rules } = await loadUserMerchantContext(authReq.dbUser.id);
    const suite = buildMerchantIntelligenceSuite(ledgerTxs, rules);
    const profile = suite.merchants.find((m) => m.merchantKey === merchantKey);

    if (!profile) {
      throw new ApiError(404, 'NOT_FOUND', 'Merchant profile not found.');
    }

    const txById = new Map(txs.map((t: any) => [t.id, t]));
    const matchedTxs = profile.recentTransactionIds
      .map((id) => txById.get(id))
      .filter(Boolean);

    res.json({
      profile,
      pagination: {
        total: matchedTxs.length,
        limit,
        offset,
      },
      transactions: matchedTxs.slice(offset, offset + limit),
    });
  } catch (err) {
    sendApiError(res, err, 'Failed to load merchant detail', 500);
  }
});

router.post('/merchants/aliases', requireAuth, requireFeature('analytics.basic'), async (req: any, res) => {
  try {
    const authReq = req as AuthRequest;
    const canonicalName =
      typeof req.body?.canonicalName === 'string' ? req.body.canonicalName.trim() : '';
    const rawAliases = Array.isArray(req.body?.aliases) ? req.body.aliases : [];
    const aliases = rawAliases
      .filter((a: unknown) => typeof a === 'string' && a.trim().length > 0)
      .map((a: string) => a.trim().slice(0, 120));
    const defaultCategory =
      typeof req.body?.defaultCategory === 'string' && req.body.defaultCategory.trim()
        ? req.body.defaultCategory.trim()
        : undefined;

    if (!canonicalName || canonicalName.length > 120) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Canonical merchant name is required (max 120 chars).', {
        field: 'canonicalName',
      });
    }

    const saved = await coreAuditService.upsertCounterparty(authReq.dbUser.id, {
      canonicalName,
      counterpartyType: 'merchant',
      aliases,
      defaultCategory,
    });

    res.status(201).json({
      message: 'Merchant alias saved without modifying raw transaction notes.',
      counterparty: saved,
    });
  } catch (err) {
    sendApiError(res, err, 'Failed to save merchant alias', 400);
  }
});

export default router;
