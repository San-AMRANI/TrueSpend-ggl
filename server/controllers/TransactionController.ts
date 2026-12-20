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

export class TransactionController {
  async getTransactions(req: AuthRequest, res: Response) {
    try {
      await payrollService.reconcileDuePayrolls(req.dbUser.id);
      const txs = await transactionService.getTransactionsForUser(req.dbUser.id);
      res.json(txs);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Internal Server Error' });
    }
  }

  async createTransaction(req: AuthRequest, res: Response) {
    try {
      const created = await transactionService.createTransaction(req.dbUser.id, req.body);
      res.status(201).json({ message: 'Transaction created', id: created.id });
    } catch (e: any) {
      console.error(e);
      res.status(400).json({
        error: e.message || 'Unable to create transaction',
      });
    }
  }

  async deleteTransaction(req: AuthRequest, res: Response) {
    try {
      const txId = req.params.id;
      await transactionService.deleteTransaction(req.dbUser.id, txId);
      res.status(200).json({ message: 'Transaction deleted' });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Internal Server Error' });
    }
  }

  async updateTransaction(req: AuthRequest, res: Response) {
    try {
      const updated = await transactionService.updateTransaction(req.dbUser.id, req.params.id, req.body);
      res.json({ message: 'Transaction updated', transaction: updated });
    } catch (e: any) {
      console.error(e);
      res.status(e.message?.includes('not found') ? 404 : 400).json({ error: e.message || 'Unable to update transaction' });
    }
  }

  async updateMedicalClaimStatus(req: AuthRequest, res: Response) {
    try {
      const result = await transactionService.updateMedicalClaimStatus(req.dbUser.id, req.params.id, req.body);
      res.json({ message: 'Medical claim status updated', ...result });
    } catch (e: any) {
      console.error(e);
      res.status(e.message?.includes('not found') ? 404 : 400).json({ error: e.message || 'Unable to update medical claim status' });
    }
  }
  async ingestBankNotification(req: AuthRequest, res: Response) {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title : '';
      const text = typeof req.body?.text === 'string' ? req.body.text : '';
      const packageName = typeof req.body?.packageName === 'string' ? req.body.packageName : '';
      const idempotencyKey =
        (typeof req.headers['idempotency-key'] === 'string' && req.headers['idempotency-key'].trim()) ||
        (typeof req.body?.eventId === 'string' && req.body.eventId.trim()) ||
        (typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()) ||
        null;
      if (!title && !text) {
        res.status(400).json({ error: 'Notification text is required.' });
        return;
      }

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
      const msg = String(e?.message || '');
      const code = String(e?.code || '');
      const isTransientDbOrNetwork =
        /ECONN|ETIMEDOUT|EAI_AGAIN|timeout|deadlock|connection|terminat|pool/i.test(msg) ||
        ['53300', '57P01', '40P01', '40001', '08006', '08003'].includes(code);
      res.status(isTransientDbOrNetwork ? 500 : 400).json({
        error: msg || 'Unable to ingest bank notification',
      });
    }
  }
}

export const transactionController = new TransactionController();
