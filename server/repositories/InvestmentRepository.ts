import { db } from '../../src/db/index.js';
import {
  stockPositions,
  stockOrders,
  wallets,
  portfolioDailySnapshots,
  investmentFundingReceipts,
  transactions,
} from '../../src/db/schema.js';
import { eq, desc, asc, and, sql } from 'drizzle-orm';
import { resolveStockSectorCategory } from '../../src/lib/stockCategories.js';

export interface CreateStockPositionParams {
  userId: string;
  walletId?: string | null;
  ticker: string;
  companyName: string;
  market: string;
  sector: string;
  instrumentType?: string | null;
  rawHeldTicker?: string | null;
  underlyingTicker?: string | null;
  exchange?: string | null;
  country?: string | null;
  targetPrice?: string | null;
  alertAbove?: string | null;
  alertBelow?: string | null;
  dataSource?: string | null;
  priceUpdatedAt?: Date | null;
  shares: string;
  avgCostPerShare: string;
  currentPrice: string;
  currency: string;
  annualDividendPerShare?: string;
  targetWeightPercent?: string;
  convictionThesis?: string | null;
  isWatchlistOnly?: boolean;
}

export interface CreateStockOrderParams {
  userId: string;
  positionId: string;
  walletId?: string | null;
  linkedTransactionId?: string | null;
  action: 'BUY' | 'SELL' | 'DIVIDEND';
  shares: string;
  pricePerShare: string;
  totalNativeAmount: string;
  totalMadAmount: string;
  exchangeRateUsed: string;
  feeNative?: string;
  taxNative?: string;
  accountSource?: string;
  realizedPnlMad?: string;
  notes?: string | null;
  executedAt?: Date;
}

export class InvestmentRepository {
  async findAllPositionsByUserId(userId: string) {
    const rows = await db
      .select({
        position: stockPositions,
        walletName: wallets.name,
      })
      .from(stockPositions)
      .leftJoin(wallets, eq(stockPositions.walletId, wallets.id))
      .where(eq(stockPositions.userId, userId))
      .orderBy(desc(stockPositions.createdAt));

    return rows.map((r) => ({
      ...r.position,
      walletName: r.walletName || null,
    }));
  }

  async findPositionById(id: string, userId: string) {
    const rows = await db
      .select()
      .from(stockPositions)
      .where(and(eq(stockPositions.id, id), eq(stockPositions.userId, userId)));
    return rows[0] || null;
  }

  async findPositionByTicker(ticker: string, userId: string) {
    const cleanTicker = ticker.trim().toUpperCase();
    const rows = await db
      .select()
      .from(stockPositions)
      .where(
        and(
          eq(stockPositions.userId, userId),
          sql`UPPER(${stockPositions.ticker}) = ${cleanTicker}`
        )
      );
    return rows[0] || null;
  }

  async createPosition(data: CreateStockPositionParams) {
    const cleanTicker = data.ticker.toUpperCase().trim();
    const cleanCompanyName = data.companyName.trim();
    const cleanMarket = data.market || 'US';
    const resolvedSector = resolveStockSectorCategory({
      ticker: cleanTicker,
      existingSector: data.sector,
      companyName: cleanCompanyName,
      market: cleanMarket,
    });

    const inserted = await db
      .insert(stockPositions)
      .values({
        userId: data.userId,
        walletId: data.walletId || null,
        ticker: cleanTicker,
        companyName: cleanCompanyName,
        market: cleanMarket,
        sector: resolvedSector,
        ...(data.instrumentType ? { instrumentType: data.instrumentType } : {}),
        ...(data.rawHeldTicker ? { rawHeldTicker: data.rawHeldTicker } : {}),
        ...(data.underlyingTicker ? { underlyingTicker: data.underlyingTicker } : {}),
        ...(data.exchange ? { exchange: data.exchange } : {}),
        ...(data.country ? { country: data.country } : {}),
        targetPrice: data.targetPrice ?? null,
        alertAbove: data.alertAbove ?? null,
        alertBelow: data.alertBelow ?? null,
        dataSource: data.dataSource || 'manual',
        priceUpdatedAt: data.priceUpdatedAt ?? new Date(),
        shares: data.shares || '0',
        avgCostPerShare: data.avgCostPerShare || '0',
        currentPrice: data.currentPrice || data.avgCostPerShare || '0',
        currency: (data.currency || 'USD').toUpperCase(),
        annualDividendPerShare: data.annualDividendPerShare || '0',
        targetWeightPercent: data.targetWeightPercent || '0',
        convictionThesis: data.convictionThesis || null,
        isWatchlistOnly: Boolean(data.isWatchlistOnly),
      })
      .returning();
    return inserted[0];
  }

  async updatePosition(id: string, userId: string, data: Partial<CreateStockPositionParams>) {
    const updated = await db
      .update(stockPositions)
      .set({
        ...data,
        updatedAt: new Date(),
      })
      .where(and(eq(stockPositions.id, id), eq(stockPositions.userId, userId)))
      .returning();
    return updated[0] || null;
  }

  async deletePosition(id: string, userId: string) {
    await db
      .delete(stockPositions)
      .where(and(eq(stockPositions.id, id), eq(stockPositions.userId, userId)));
  }

  async findAllOrdersByUserId(userId: string) {
    const rows = await db
      .select({
        order: stockOrders,
        ticker: stockPositions.ticker,
        companyName: stockPositions.companyName,
        currency: stockPositions.currency,
        walletName: wallets.name,
      })
      .from(stockOrders)
      .leftJoin(stockPositions, eq(stockOrders.positionId, stockPositions.id))
      .leftJoin(wallets, eq(stockOrders.walletId, wallets.id))
      .where(eq(stockOrders.userId, userId))
      .orderBy(desc(stockOrders.executedAt));

    return rows.map((r) => ({
      ...r.order,
      ticker: r.ticker || undefined,
      companyName: r.companyName || undefined,
      currency: r.currency || 'USD',
      walletName: r.walletName || null,
    }));
  }

  async findOrderById(id: string, userId: string) {
    const rows = await db
      .select()
      .from(stockOrders)
      .where(and(eq(stockOrders.id, id), eq(stockOrders.userId, userId)));
    return rows[0] || null;
  }

  async findOrdersByPositionId(positionId: string, userId: string) {
    return await db
      .select()
      .from(stockOrders)
      .where(and(eq(stockOrders.positionId, positionId), eq(stockOrders.userId, userId)))
      .orderBy(asc(stockOrders.executedAt));
  }

  async createOrder(data: CreateStockOrderParams) {
    const inserted = await db
      .insert(stockOrders)
      .values({
        userId: data.userId,
        positionId: data.positionId,
        walletId: data.walletId || null,
        linkedTransactionId: data.linkedTransactionId || null,
        action: data.action,
        shares: data.shares || '0',
        pricePerShare: data.pricePerShare || '0',
        totalNativeAmount: data.totalNativeAmount,
        totalMadAmount: data.totalMadAmount,
        exchangeRateUsed: data.exchangeRateUsed || '1',
        feeNative: data.feeNative || '0',
        taxNative: data.taxNative || '0',
        accountSource: data.accountSource || 'manual',
        realizedPnlMad: data.realizedPnlMad || '0',
        notes: data.notes || null,
        executedAt: data.executedAt || new Date(),
      })
      .returning();
    return inserted[0];
  }

  async deleteOrder(id: string, userId: string) {
    await db
      .delete(stockOrders)
      .where(and(eq(stockOrders.id, id), eq(stockOrders.userId, userId)));
  }

  async findSnapshotsByUserId(userId: string, limit = 180) {
    try {
      const rows = await db
        .select()
        .from(portfolioDailySnapshots)
        .where(eq(portfolioDailySnapshots.userId, userId))
        .orderBy(desc(portfolioDailySnapshots.snapshotDate))
        .limit(limit);
      return rows.reverse();
    } catch {
      return [];
    }
  }

  async findTransactionOwnedByUser(transactionId: string, userId: string) {
    const rows = await db
      .select()
      .from(transactions)
      .where(and(eq(transactions.id, transactionId), eq(transactions.userId, userId)))
      .limit(1);
    return rows[0] || null;
  }

  async findFundingReceiptsByUserId(userId: string) {
    try {
      return await db
        .select()
        .from(investmentFundingReceipts)
        .where(eq(investmentFundingReceipts.userId, userId))
        .orderBy(desc(investmentFundingReceipts.updatedAt));
    } catch {
      return [];
    }
  }

  async upsertFundingReceipt(data: {
    userId: string;
    transactionId: string;
    channel: string;
    receivedAmount: string;
    receivedAsset: string;
    effectiveRateMad?: string | null;
    spotUsdToMad?: string | null;
    feeAmount?: string | null;
    feeAsset?: string | null;
    externalOrderId?: string | null;
    notes?: string | null;
  }) {
    const now = new Date();
    const rows = await db
      .insert(investmentFundingReceipts)
      .values({
        userId: data.userId,
        transactionId: data.transactionId,
        channel: data.channel,
        receivedAmount: data.receivedAmount,
        receivedAsset: data.receivedAsset,
        effectiveRateMad: data.effectiveRateMad ?? null,
        spotUsdToMad: data.spotUsdToMad ?? null,
        feeAmount: data.feeAmount ?? '0',
        feeAsset: data.feeAsset ?? null,
        externalOrderId: data.externalOrderId ?? null,
        notes: data.notes ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [investmentFundingReceipts.userId, investmentFundingReceipts.transactionId],
        set: {
          channel: data.channel,
          receivedAmount: data.receivedAmount,
          receivedAsset: data.receivedAsset,
          effectiveRateMad: data.effectiveRateMad ?? null,
          spotUsdToMad: data.spotUsdToMad ?? null,
          feeAmount: data.feeAmount ?? '0',
          feeAsset: data.feeAsset ?? null,
          externalOrderId: data.externalOrderId ?? null,
          notes: data.notes ?? null,
          updatedAt: now,
        },
      })
      .returning();
    return rows[0];
  }

  async deleteFundingReceiptByTransactionId(transactionId: string, userId: string) {
    const deleted = await db
      .delete(investmentFundingReceipts)
      .where(
        and(
          eq(investmentFundingReceipts.userId, userId),
          eq(investmentFundingReceipts.transactionId, transactionId)
        )
      )
      .returning({ id: investmentFundingReceipts.id });
    return deleted.length > 0;
  }
}

export const investmentRepository = new InvestmentRepository();
