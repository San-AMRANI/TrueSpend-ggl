import { Response } from 'express';
import { AuthRequest } from '../../src/middleware/auth.js';
import { transactionService } from '../services/TransactionService.js';
import { payrollService } from '../services/PayrollService.js';
import { parseBankNotification } from '../services/BankNotificationParser.js';
import { formatCleanBankNotificationNotes } from '../../src/lib/transactionNotes.js';
import { findBankCapturePairing } from '../../src/lib/bankCapturePairing.js';
import { db } from '../../src/db/index.js';
import { transactions } from '../../src/db/schema.js';
import { and, desc, eq } from 'drizzle-orm';
import {
  sendApiError,
  validateBankNotificationPayload,
  validateCreateTransactionPayload,
  validateUpdateTransactionPayload,
} from '../utils/apiContract.js';

export class TransactionController {
  async getTransactions(req: AuthRequest, res: Response) {
    try {
      await payrollService.reconcileDuePayrolls(req.dbUser.id);
      const txs = await transactionService.getTransactionsForUser(req.dbUser.id);
      res.json(txs);
    } catch (e) {
      console.error(e);
      sendApiError(res, e, 'Internal Server Error', 500);
    }
  }

  async createTransaction(req: AuthRequest, res: Response) {
    try {
      const validated = validateCreateTransactionPayload(req.body);
      const created = await transactionService.createTransaction(req.dbUser.id, validated as any);
      res.status(201).json({ message: 'Transaction created', id: created.id });
    } catch (e: any) {
      console.error(e);
      sendApiError(res, e, 'Unable to create transaction', 400);
    }
  }

  async deleteTransaction(req: AuthRequest, res: Response) {
    try {
      const txId = req.params.id;
      await transactionService.deleteTransaction(req.dbUser.id, txId);
      res.status(200).json({ message: 'Transaction deleted' });
    } catch (e) {
      console.error(e);
      sendApiError(res, e, 'Internal Server Error', 500);
    }
  }

  async updateTransaction(req: AuthRequest, res: Response) {
    try {
      const validated = validateUpdateTransactionPayload(req.body);
      const updated = await transactionService.updateTransaction(
        req.dbUser.id,
        req.params.id,
        validated as any
      );
      res.json({ message: 'Transaction updated', transaction: updated });
    } catch (e: any) {
      console.error(e);
      sendApiError(res, e, 'Unable to update transaction', 400);
    }
  }

  async updateMedicalClaimStatus(req: AuthRequest, res: Response) {
    try {
      const result = await transactionService.updateMedicalClaimStatus(
        req.dbUser.id,
        req.params.id,
        req.body
      );
      res.json({ message: 'Medical claim status updated', ...result });
    } catch (e: any) {
      console.error(e);
      sendApiError(res, e, 'Unable to update medical claim status', 400);
    }
  }

  async ingestBankNotification(req: AuthRequest, res: Response) {
    try {
      const { title, text } = validateBankNotificationPayload(req.body);
      const idempotencyKey =
        (typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()) ||
        (typeof req.body?.eventId === 'string' && req.body.eventId.trim()) ||
        (typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()) ||
        null;

      if (idempotencyKey) {
        const existing = await db
          .select({
            id: transactions.id,
            amount: transactions.amount,
            nativeAmount: transactions.nativeAmount,
            currency: transactions.currency,
            type: transactions.type,
            category: transactions.category,
            notes: transactions.notes,
          })
          .from(transactions)
          .where(and(
            eq(transactions.userId, req.dbUser.id),
            eq(transactions.idempotencyKey, `bank-${idempotencyKey}`)
          ))
          .limit(1);
        if (existing.length > 0) {
          const tx = existing[0];
          const numericAmount = Number(tx.nativeAmount ?? tx.amount);
          res.json({
            eventId: idempotencyKey,
            status: 'duplicate',
            transactionId: tx.id,
            notes: tx.notes || '',
            cleanNotes: true,
            proposal: {
              amount: Number.isFinite(numericAmount) ? numericAmount : null,
              currency: tx.currency || 'MAD',
              type: tx.type === 'Income' ? 'Income' : 'Expense',
              category: tx.category || '⚠️ Unexpected',
              notes: tx.notes || '',
            },
          });
          return;
        }
      }

      const proposal = await parseBankNotification([title, text].filter(Boolean).join('\n'));
      if (!proposal.amount) {
        res.status(422).json({
          eventId: idempotencyKey,
          status: 'ignored',
          error: 'No transaction amount could be detected.',
          code: 'UNPROCESSABLE_ENTITY',
          proposal,
        });
        return;
      }

      const cleanNotes = formatCleanBankNotificationNotes({
        merchant: proposal.merchant,
        notes: proposal.notes,
      });

      // Evaluate recent ledger entries for potential card refund, internal transfer, or duplicate pairing
      const recentTxs = await db
        .select({
          id: transactions.id,
          amount: transactions.amount,
          type: transactions.type,
          notes: transactions.notes,
          category: transactions.category,
          createdAt: transactions.createdAt,
          walletId: transactions.walletId,
        })
        .from(transactions)
        .where(eq(transactions.userId, req.dbUser.id))
        .orderBy(desc(transactions.createdAt))
        .limit(40);

      const pairingSuggestion = findBankCapturePairing(
        {
          amount: proposal.amount,
          type: proposal.type,
          merchant: proposal.merchant,
          notes: cleanNotes,
          timestampMs: proposal.transactionDate
            ? new Date(proposal.transactionDate).getTime()
            : Date.now(),
        },
        recentTxs.map((t) => ({
          id: t.id,
          amount: String(t.amount),
          type: t.type,
          notes: t.notes || undefined,
          category: t.category || '',
          createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : new Date().toISOString(),
          walletId: t.walletId,
        })),
      );

      const created = await transactionService.createTransaction(req.dbUser.id, {
        amount: proposal.amount,
        nativeAmount: proposal.amount,
        currency: proposal.currency,
        type: proposal.type,
        walletId: 'Bank',
        category: proposal.category,
        notes: cleanNotes,
        transaction_date: proposal.transactionDate,
        idempotencyKey: idempotencyKey ? `bank-${idempotencyKey}` : undefined,
      });
      res.status(201).json({
        eventId: idempotencyKey,
        status: 'created',
        transactionId: created.id,
        notes: cleanNotes,
        cleanNotes: true,
        proposal,
        pairingSuggestion,
      });
    } catch (e: any) {
      console.error(e);
      sendApiError(res, e, 'Unable to ingest bank notification', 400);
    }
  }
}

export const transactionController = new TransactionController();
