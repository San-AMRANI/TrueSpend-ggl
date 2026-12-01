import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import jwt from 'jsonwebtoken';
import { eq } from 'drizzle-orm';
import { closeDatabase, db, ensureDatabaseSchema } from '../src/db/index.js';
import {
  authSessions,
  financialReviewItems,
  goals,
  goalContributionEvents,
  investmentSettings,
  journalEntries,
  pushSubscriptions,
  stockPositions,
  transactions,
  users,
  wallets,
} from '../src/db/schema.js';
import { requireAuth, invalidateAuthSessionCache } from '../src/middleware/auth.js';
import { getJwtSecret } from '../server/services/SecurityCrypto.js';
import { PushService } from '../server/services/PushService.js';
import { getZonedDateAndTimeParts } from '../server/services/NotificationScheduler.js';
import {
  executeApprovedAiActions,
  simulateAiActionsImpact,
} from '../server/services/AiActionGateway.js';
import { coreAuditService } from '../server/services/CoreAuditService.js';
import { goalService } from '../server/services/GoalService.js';
import { computeFinancialState } from '../src/lib/financialEngine.js';

function createMockRes() {
  const res: any = {
    statusCode: 200,
    body: null as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

async function createSeededUser(overrides: Partial<typeof users.$inferInsert> = {}) {
  await ensureDatabaseSchema();
  const suffix = crypto.randomUUID().slice(0, 8);
  const [created] = await db
    .insert(users)
    .values({
      uid: `test_sec_${suffix}`,
      username: `sec_${suffix}`,
      displayName: 'Security Test User',
      email: `sec_${suffix}@example.com`,
      emailVerifiedAt: new Date(),
      status: 'active',
      role: 'member',
      experienceTier: 'advanced',
      ...overrides,
    })
    .returning();
  return created;
}

test('No committed VAPID secret file or insecure pushCron remains in server/', () => {
  assert.equal(fs.existsSync(path.join(process.cwd(), 'server', 'vapid.json')), false);
  assert.equal(fs.existsSync(path.join(process.cwd(), 'server', 'pushCron.ts')), false);
});

test('requireAuth rejects JWTs without sessionId and immediately rejects revoked auth_sessions', async () => {
  const user = await createSeededUser();
  const sessionId = crypto.randomUUID();
  const familyId = crypto.randomUUID();

  await db.insert(authSessions).values({
    id: sessionId,
    userId: user.id,
    refreshTokenHash: crypto.randomBytes(32).toString('hex'),
    familyId,
    deviceLabel: 'Test Suite',
    expiresAt: new Date(Date.now() + 3600_000),
    revokedAt: null,
  });

  // 1. Missing sessionId claim rejected
  const legacyToken = jwt.sign(
    { userId: user.id, uid: user.uid, email: user.email, tokenType: 'access' },
    getJwtSecret(),
    { expiresIn: '1h' }
  );
  const resLegacy = createMockRes();
  let nextCalled = false;
  await requireAuth(
    { headers: { authorization: `Bearer ${legacyToken}` }, method: 'GET', baseUrl: '/api', path: '/kpis' } as any,
    resLegacy,
    () => {
      nextCalled = true;
    }
  );
  assert.equal(nextCalled, false);
  assert.equal(resLegacy.statusCode, 401);
  assert.equal(resLegacy.body?.code, 'SESSION_REQUIRED');

  // 2. Active session token succeeds
  const activeToken = jwt.sign(
    { userId: user.id, uid: user.uid, email: user.email, sessionId, tokenType: 'access' },
    getJwtSecret(),
    { expiresIn: '1h' }
  );
  const resActive = createMockRes();
  nextCalled = false;
  await requireAuth(
    { headers: { authorization: `Bearer ${activeToken}` }, method: 'GET', baseUrl: '/api', path: '/kpis' } as any,
    resActive,
    () => {
      nextCalled = true;
    }
  );
  assert.equal(nextCalled, true);

  // 3. Revoke session in DB + invalidate cache -> same access JWT rejected with SESSION_REVOKED
  await db
    .update(authSessions)
    .set({ revokedAt: new Date() })
    .where(eq(authSessions.id, sessionId));
  invalidateAuthSessionCache(sessionId, user.id);

  const resRevoked = createMockRes();
  nextCalled = false;
  await requireAuth(
    { headers: { authorization: `Bearer ${activeToken}` }, method: 'GET', baseUrl: '/api', path: '/kpis' } as any,
    resRevoked,
    () => {
      nextCalled = true;
    }
  );
  assert.equal(nextCalled, false);
  assert.equal(resRevoked.statusCode, 401);
  assert.equal(resRevoked.body?.code, 'SESSION_REVOKED');
});

test('PushService scopes deleteSubscription by userId and allowlists preference updates', async () => {
  const userA = await createSeededUser();
  const userB = await createSeededUser();
  const push = new PushService();
  const endpoint = `https://push.example.com/sub/${crypto.randomUUID()}`;

  await push.saveSubscription(userA.id, {
    endpoint,
    keys: { p256dh: 'p256dh-test-key', auth: 'auth-test-key' },
  });

  // User B cannot delete User A's subscription
  const deletedByOther = await push.deleteSubscription(endpoint, userB.id);
  assert.equal(deletedByOther.length, 0);
  const stillThere = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
  assert.equal(stillThere.length, 1);

  // User A can delete their own subscription
  const deletedByOwner = await push.deleteSubscription(endpoint, userA.id);
  assert.equal(deletedByOwner.length, 1);

  // Preference sanitization strips mass-assignment / invalid fields and updates cleanly
  const patch = PushService.sanitizePreferencePatch({
    enabled: true,
    deliveryTime: '08:30',
    timezone: 'Europe/Paris',
    quietHoursStart: '23:00',
    quietHoursEnd: '07:00',
    userId: userB.id,
    id: 'tampered-id',
    invalidField: 'drop table',
  });
  assert.equal((patch as any).userId, undefined);
  assert.equal((patch as any).id, undefined);
  assert.equal((patch as any).invalidField, undefined);
  assert.equal(patch.enabled, true);
  assert.equal(patch.deliveryTime, '08:30');
  assert.equal(patch.timezone, 'Europe/Paris');

  // Invalid timezone or invalid time rejected cleanly
  const badPatch = PushService.sanitizePreferencePatch({
    deliveryTime: '25:99',
    timezone: 'Mars/Olympus',
  });
  assert.equal(badPatch.deliveryTime, undefined);
  assert.equal(badPatch.timezone, undefined);

  const updatedPrefs = await push.updatePreferences(userA.id, {
    enabled: true,
    deliveryTime: '08:15',
    timezone: 'America/New_York',
    userId: userB.id,
  });
  assert.equal(updatedPrefs.userId, userA.id);
  assert.equal(updatedPrefs.enabled, true);
  assert.equal(updatedPrefs.deliveryTime, '08:15');
  assert.equal(updatedPrefs.timezone, 'America/New_York');
});

test('NotificationScheduler getZonedDateAndTimeParts respects timezone boundaries and h23 midnight formatting', () => {
  // 2026-11-18T00:15:00Z -> In New York (UTC-5) it is still 2026-11-17 at 19:15; in Tokyo (UTC+9) 2026-11-18 at 09:15
  const instant = new Date('2026-11-18T00:15:00.000Z');
  const ny = getZonedDateAndTimeParts(instant, 'America/New_York');
  assert.equal(ny.dateString, '2026-11-17');
  assert.equal(ny.timeString, '19:15');

  const tokyo = getZonedDateAndTimeParts(instant, 'Asia/Tokyo');
  assert.equal(tokyo.dateString, '2026-11-18');
  assert.equal(tokyo.timeString, '09:15');

  const utcMidnight = getZonedDateAndTimeParts(instant, 'UTC');
  assert.equal(utcMidnight.dateString, '2026-11-18');
  assert.equal(utcMidnight.timeString, '00:15');
});

test('CoreAuditService.decideReviewItem and GoalService.createGoal/contributeToGoal execute atomically and idempotently', async () => {
  const user = await createSeededUser();
  const [wallet] = await db
    .insert(wallets)
    .values({
      userId: user.id,
      name: 'Primary Checking',
      type: 'Bank',
      isMain: true,
      initialBalance: '5000',
      currentBalance: '5000',
    })
    .returning();

  const reviewItem = await coreAuditService.createReviewItem(user.id, {
    sourceType: 'manual_note',
    parsedAmount: 250,
    parsedCurrency: 'MAD',
    parsedDate: '2026-11-18',
    parsedDescription: 'Office Supplies Co',
    parsedCategory: '🛒 Groceries',
    parsedType: 'Expense',
    walletId: wallet.id,
  });

  const firstPost = await coreAuditService.decideReviewItem(user.id, reviewItem.id, {
    action: 'post_transaction',
    walletId: wallet.id,
  });
  assert.equal(firstPost.item.status, 'Posted');
  assert.ok(firstPost.transaction?.id);

  // Replay is idempotent and creates only one transaction & journal entry
  const secondPost = await coreAuditService.decideReviewItem(user.id, reviewItem.id, {
    action: 'post_transaction',
    walletId: wallet.id,
  });
  assert.equal(secondPost.transaction?.id, firstPost.transaction?.id);

  const userTxs = await db.select().from(transactions).where(eq(transactions.userId, user.id));
  assert.equal(userTxs.length, 1);
  const userJournals = await db.select().from(journalEntries).where(eq(journalEntries.userId, user.id));
  assert.equal(userJournals.length, 1);

  // GoalService atomic creation with opening balance + contribution records ledger events
  const createdGoal = await goalService.createGoal(user.id, {
    name: 'Reserve Fund',
    targetAmount: 10000,
    currentAmount: 500,
    walletId: wallet.id,
  });
  const contribResult = await goalService.contributeToGoal(createdGoal.id, user.id, {
    amount: 300,
    walletId: wallet.id,
  });
  assert.equal(Number(contribResult.goal.currentAmount), 800);

  const [freshGoal] = await db.select().from(goals).where(eq(goals.id, createdGoal.id));
  assert.equal(Number(freshGoal.currentAmount), 800);

  const events = await db
    .select()
    .from(goalContributionEvents)
    .where(eq(goalContributionEvents.goalId, createdGoal.id));
  assert.equal(events.length, 2); // opening reconciliation + contribution
});

test('AiActionGateway uses dynamic FX rate in simulations and enforces viewer/tier guards on execution', async () => {
  const advancedUser = await createSeededUser({ role: 'member', experienceTier: 'advanced' });
  await db.insert(wallets).values({
    userId: advancedUser.id,
    name: 'Main Bank',
    type: 'Bank',
    isMain: true,
    initialBalance: '25000',
    currentBalance: '25000',
  });
  await db.insert(investmentSettings).values({
    userId: advancedUser.id,
    manualUsdMadRate: '10.5',
  });
  await db.insert(stockPositions).values({
    userId: advancedUser.id,
    ticker: 'MSFT',
    companyName: 'Microsoft',
    shares: '2',
    avgCostPerShare: '400',
    currentPrice: '400',
    currency: 'USD',
  });

  const sim = await simulateAiActionsImpact(advancedUser.id, [
    {
      type: 'buy_stock',
      summary: 'Buy 1 MSFT',
      parameters: { ticker: 'MSFT', shares: 1, pricePerShare: 100 },
    },
  ]);
  // 1 share * 100 USD * 10.5 dynamic rate = -1050 MAD (not hardcoded 9.95 => 995)
  assert.equal(sim.netCashImpactMad, -1050);

  // Viewer role is strictly blocked from mutations
  const viewerUser = await createSeededUser({ role: 'viewer', experienceTier: 'advanced' });
  await assert.rejects(
    () =>
      executeApprovedAiActions(viewerUser.id, [
        { type: 'create_transaction', summary: 'Blocked tx', parameters: { amount: 50, type: 'Expense' } },
      ]),
    /Read-Only Access/i
  );

  // Basic tier is strictly blocked from investments buy_stock execution
  const basicUser = await createSeededUser({ role: 'member', experienceTier: 'basic' });
  await assert.rejects(
    () =>
      executeApprovedAiActions(basicUser.id, [
        { type: 'buy_stock', summary: 'Buy MSFT', parameters: { ticker: 'MSFT', shares: 1, pricePerShare: 100 } },
      ]),
    /Advanced experience tier/i
  );
});

test('financialEngine fallback monthly filter stays consistent for non-payroll users', () => {
  const now = new Date(2026, 10, 18, 12, 0, 0); // Nov 18, 2026
  const res = computeFinancialState({
    now,
    userSettings: { salary: 0, payday: 1, emergencyBuffer: 0 },
    wallets: [{ id: 'w1', name: 'Bank', type: 'Bank', isMain: true, initialBalance: 2000 }],
    transactions: [
      {
        id: 't1',
        walletId: 'w1',
        amount: 250,
        type: 'Expense',
        category: '🛒 Groceries',
        createdAt: '2026-11-01',
      } as any,
      {
        id: 't2',
        walletId: 'w1',
        amount: 100,
        type: 'Expense',
        category: '🛒 Groceries',
        createdAt: '2026-10-31',
      } as any,
    ],
    payrolls: [],
    debts: [],
    budgets: [],
  });

  assert.equal(res.monthlyExpenses, 250);
  assert.equal(res.bankBalance, 1650);
  assert.equal(res.safeToSpend, 1650);
});

after(async () => {
  await closeDatabase();
});
