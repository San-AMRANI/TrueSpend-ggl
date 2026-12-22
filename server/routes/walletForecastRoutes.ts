import { Router } from 'express';
import { eq, and, desc } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import {
  payrolls,
  subscriptions,
  debts,
  commitmentOccurrences,
  transactions,
} from '../../src/db/schema.js';
import { requireAuth, requireFeature, AuthRequest } from '../../src/middleware/auth.js';
import { kpiService } from '../services/KpiService.js';
import { sendApiError, ApiError } from '../utils/apiContract.js';
import {
  computeWalletForecast,
  type WalletForecastEventInput,
  type WalletForecastHorizonDays,
  type WalletForecastScenario,
} from '../../src/features/forecasting/domain/walletForecastEngine.js';

const router = Router();
router.use(requireAuth, requireFeature('forecast.advanced'));

function parseHorizon(raw: unknown): WalletForecastHorizonDays {
  const n = Number.parseInt(String(raw ?? '30'), 10);
  if (n === 7) return 7;
  if (n === 90) return 90;
  return 30;
}

function parseScenario(raw: unknown): WalletForecastScenario {
  const v = String(raw ?? 'expected').toLowerCase();
  if (v === 'conservative') return 'conservative';
  if (v === 'optimistic') return 'optimistic';
  return 'expected';
}

function addMonthsToYmd(ymd: string, months: number): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map((p) => Number.parseInt(p, 10));
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1 + months, Math.min(d || 1, 28)));
  return dt.toISOString().slice(0, 10);
}

function nextOccurrenceDates(
  nextBillingDate: string | Date | null | undefined,
  cycle: string,
  asOfDate: string,
  horizonDays: number
): string[] {
  if (!nextBillingDate) return [];
  const startStr =
    nextBillingDate instanceof Date
      ? nextBillingDate.toISOString().slice(0, 10)
      : String(nextBillingDate).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startStr)) return [];

  const [y, m, d] = asOfDate.split('-').map(Number);
  const endDate = new Date(Date.UTC(y, m - 1, d + horizonDays)).toISOString().slice(0, 10);

  const dates: string[] = [];
  let cursor = startStr;
  const lower = (cycle || 'Monthly').toLowerCase();
  let guard = 0;

  while (cursor <= endDate && guard < 16) {
    guard += 1;
    if (cursor >= asOfDate) {
      dates.push(cursor);
    }
    if (lower.includes('week')) {
      const [cy, cm, cd] = cursor.split('-').map(Number);
      cursor = new Date(Date.UTC(cy, cm - 1, cd + 7)).toISOString().slice(0, 10);
    } else if (lower.includes('year') || lower.includes('annual')) {
      cursor = addMonthsToYmd(cursor, 12);
    } else if (lower.includes('quarter')) {
      cursor = addMonthsToYmd(cursor, 3);
    } else {
      cursor = addMonthsToYmd(cursor, 1);
    }
  }
  return dates;
}

async function loadUserWalletForecast(
  dbUser: NonNullable<AuthRequest['user']>,
  horizonDays: WalletForecastHorizonDays,
  scenario: WalletForecastScenario
) {
  const userId = dbUser.id;
  const asOfDate = new Date().toISOString().slice(0, 10);

  const [kpiSnapshot, userPayrolls, userSubscriptions, userDebts, userOccurrences, recentTxs] =
    await Promise.all([
      kpiService.getKpisForUser(dbUser),
      db.select().from(payrolls).where(eq(payrolls.userId, userId)),
      db.select().from(subscriptions).where(eq(subscriptions.userId, userId)),
      db
        .select()
        .from(debts)
        .where(and(eq(debts.userId, userId), eq(debts.status, 'Pending'))),
      db
        .select()
        .from(commitmentOccurrences)
        .where(eq(commitmentOccurrences.userId, userId)),
      db
        .select({ id: transactions.id })
        .from(transactions)
        .where(eq(transactions.userId, userId))
        .orderBy(desc(transactions.createdAt))
        .limit(400),
    ]);

  const liveWallets = Array.isArray(kpiSnapshot?.accounts) ? kpiSnapshot.accounts : [];
  const mainLiquidWallet =
    liveWallets.find((w: any) => w.isMain) ||
    liveWallets.find((w: any) => w.type === 'Bank') ||
    liveWallets[0];

  const subWalletById = new Map(userSubscriptions.map((s) => [s.id, s.walletId || null]));
  const events: WalletForecastEventInput[] = [];

  // 1. Scheduled / expected payroll inflows
  for (const p of userPayrolls) {
    const statusLower = String(p.status || '').toLowerCase();
    if (statusLower === 'matched') continue;
    const dueDate =
      p.scheduledFor instanceof Date
        ? p.scheduledFor.toISOString().slice(0, 10)
        : String(p.scheduledFor || '').slice(0, 10);
    if (!dueDate) continue;
    const amt = Number.parseFloat(String(p.confirmedAmount ?? p.amount ?? 0)) || 0;
    if (amt <= 0) continue;
    events.push({
      id: `payroll:${p.id}`,
      eventType: 'payroll',
      sourceType: 'payroll',
      sourceId: p.id,
      date: dueDate,
      sourceWalletId: p.walletId || null,
      amountMad: amt,
      direction: 'inflow',
      layer: 'expected',
      confirmed: statusLower === 'confirmed',
      title: 'Scheduled Payroll',
    });
  }

  // 2. Canonical commitment occurrences (highest fidelity source)
  const coveredSubIds = new Set<string>();
  const coveredDebtIds = new Set<string>();

  for (const occ of userOccurrences) {
    const occStatus = String(occ.status || '').toLowerCase();
    if (occStatus === 'completed' || occStatus === 'skipped' || occStatus === 'cancelled') continue;
    if (occ.isNonCashEvent) continue;

    const dueDate = String(occ.expectedDate || '').slice(0, 10);
    const amt = Number.parseFloat(String(occ.expectedAmount ?? 0)) || 0;
    if (!dueDate || amt <= 0) continue;

    if (occ.sourceType === 'subscription' && occ.sourceId) coveredSubIds.add(occ.sourceId);
    if (occ.sourceType === 'debt_installment' && occ.sourceId) coveredDebtIds.add(occ.sourceId);

    const isInflow = occ.sourceType === 'payroll' || occ.sourceType === 'recurring_income';
    const walletId =
      occ.sourceType === 'subscription'
        ? subWalletById.get(occ.sourceId) ?? null
        : mainLiquidWallet?.id || null;

    events.push({
      id: `occ:${occ.id}`,
      eventType:
        occ.sourceType === 'debt_installment'
          ? 'debt_installment'
          : occ.sourceType === 'subscription'
            ? 'subscription'
            : occ.sourceType === 'payroll'
              ? 'payroll'
              : 'bill',
      sourceType: 'commitment_occurrence',
      sourceId: occ.sourceId || occ.id,
      date: dueDate,
      sourceWalletId: walletId,
      amountMad: amt,
      direction: isInflow ? 'inflow' : 'outflow',
      layer: 'scheduled',
      confirmed: true,
      title: occ.title || 'Scheduled Commitment',
      linkedTransactionId: occ.linkedTransactionId || null,
    });
  }

  // 3. Active subscriptions not already materialized as commitment occurrences
  for (const sub of userSubscriptions) {
    if (String(sub.status || '').toLowerCase() !== 'active') continue;
    if (coveredSubIds.has(sub.id)) continue;
    const amt = Number.parseFloat(String(sub.amount ?? 0)) || 0;
    if (amt <= 0) continue;
    const dates = nextOccurrenceDates(sub.nextBillingDate, sub.billingCycle || 'Monthly', asOfDate, horizonDays);
    for (const dt of dates) {
      events.push({
        id: `sub:${sub.id}:${dt}`,
        eventType: 'subscription',
        sourceType: 'subscription',
        sourceId: sub.id,
        date: dt,
        sourceWalletId: sub.walletId || null,
        amountMad: amt,
        direction: 'outflow',
        layer: 'scheduled',
        confirmed: true,
        title: sub.name || 'Subscription',
      });
    }
  }

  // 4. Pending payable/receivable debts with due dates
  for (const d of userDebts) {
    if (coveredDebtIds.has(d.id)) continue;
    if (!d.dueDate) continue;
    const dueDate =
      d.dueDate instanceof Date
        ? d.dueDate.toISOString().slice(0, 10)
        : String(d.dueDate).slice(0, 10);
    const remaining = Math.max(0, Number.parseFloat(String(d.remainingBalance ?? 0)) || 0);
    if (remaining <= 0) continue;

    events.push({
      id: `debt:${d.id}`,
      eventType: 'debt_installment',
      sourceType: 'debt',
      sourceId: d.id,
      date: dueDate,
      sourceWalletId: mainLiquidWallet?.id || null,
      amountMad: remaining,
      direction: d.type === 'Receivable' ? 'inflow' : 'outflow',
      layer: d.type === 'Receivable' ? 'scenario' : 'scheduled',
      confirmed: d.type === 'Payable',
      title: `${d.type === 'Receivable' ? 'Collect from' : 'Pay'} ${d.contactName}`,
    });
  }

  return computeWalletForecast({
    asOfDate,
    horizonDays,
    scenario,
    wallets: liveWallets.map((w: any) => ({
      id: w.id,
      name: w.name,
      type: w.type,
      accountSubtype: w.accountSubtype,
      balance: w.balance ?? w.initialBalance ?? 0,
      currency: w.currency,
      isMain: w.isMain,
    })),
    events,
    postedTransactionIds: recentTxs.map((t) => t.id),
  });
}

/**
 * GET /api/forecast/wallets?days=7|30|90&scenario=expected|conservative|optimistic
 */
router.get('/forecast/wallets', async (req: AuthRequest, res) => {
  try {
    const horizonDays = parseHorizon(req.query.days);
    const scenario = parseScenario(req.query.scenario);
    const result = await loadUserWalletForecast(req.user!, horizonDays, scenario);
    res.json(result);
  } catch (err) {
    sendApiError(res, err, 'Failed to compute wallet-by-wallet cash forecast.');
  }
});

/**
 * GET /api/forecast/wallets/:walletId?days=7|30|90&scenario=expected|conservative|optimistic
 */
router.get('/forecast/wallets/:walletId', async (req: AuthRequest, res) => {
  try {
    const walletId = String(req.params.walletId || '').trim();
    const horizonDays = parseHorizon(req.query.days);
    const scenario = parseScenario(req.query.scenario);

    const result = await loadUserWalletForecast(req.user!, horizonDays, scenario);
    const walletCard = result.wallets.find((w) => w.walletId === walletId);
    if (!walletCard) {
      throw new ApiError(404, 'NOT_FOUND', 'Wallet not found in forecast.');
    }

    res.json({
      asOfDate: result.asOfDate,
      horizonDays: result.horizonDays,
      endDate: result.endDate,
      scenario: result.scenario,
      wallet: walletCard,
      consolidated: result.consolidated,
    });
  } catch (err) {
    sendApiError(res, err, 'Failed to compute single-wallet cash forecast.');
  }
});

export default router;
