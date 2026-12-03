import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq } from 'drizzle-orm';
import { closeDatabase, db, ensureDatabaseSchema } from '../src/db/index.js';
import { commitmentOccurrences, subscriptions, users, wallets } from '../src/db/schema.js';
import {
  countSubscriptionOccurrencesInPeriod,
  getFinancialForecastPeriods,
  getSubscriptionProjectionDatesForMonth,
  getWalletSubscriptionsForPeriod,
  resolveActivePeriodBounds,
} from '../src/lib/subscriptionCycles.js';
import { subscriptionService } from '../server/services/SubscriptionService.js';
import { coreAuditService } from '../server/services/CoreAuditService.js';
import type { Payroll, Subscription } from '../src/types/index.js';

function makeSub(overrides: Partial<Subscription>): Subscription {
  return {
    id: overrides.id || 'sub-1',
    userId: overrides.userId || 'user-1',
    name: overrides.name || 'Test Sub',
    amount: overrides.amount || '100.00',
    currency: overrides.currency || 'MAD',
    billingCycle: overrides.billingCycle || 'monthly',
    category: overrides.category || '📱 Telecom & Subscriptions',
    walletId: overrides.walletId !== undefined ? overrides.walletId : 'wallet-main',
    nextBillingDate: overrides.nextBillingDate !== undefined ? overrides.nextBillingDate : null,
    status: overrides.status || 'active',
    icon: overrides.icon || '📱',
    notes: overrides.notes || '',
    websiteUrl: overrides.websiteUrl || '',
    createdAt: overrides.createdAt || '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt || '2026-01-01T00:00:00.000Z',
  };
}

const samplePayrolls: Payroll[] = [
  {
    id: 'pr-nov',
    userId: 'user-1',
    scheduledFor: '2026-11-27T00:00:00.000Z',
    amount: '10000',
    status: 'confirmed',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'pr-dec',
    userId: 'user-1',
    scheduledFor: '2026-12-27T00:00:00.000Z',
    amount: '10000',
    status: 'expected',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'pr-jan',
    userId: 'user-1',
    scheduledFor: '2027-01-27T00:00:00.000Z',
    amount: '10000',
    status: 'expected',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
];

test('Accounts wallet subscription filtering strictly respects financial period instead of regular month', () => {
  // Active financial period on Dec 2, 2026 is Nov 27 – Dec 26, 2026
  const now = new Date(2026, 11, 2, 12, 0, 0);
  const bounds = resolveActivePeriodBounds(samplePayrolls, now);
  assert.equal(bounds.isFinancialPeriod, true);
  assert.equal(bounds.start.getMonth(), 10); // November
  assert.equal(bounds.start.getDate(), 27);
  assert.equal(bounds.end.getMonth(), 11); // December
  assert.equal(bounds.end.getDate(), 26);

  const subs: Subscription[] = [
    // Due Dec 15 -> INSIDE Nov 27 – Dec 26
    makeSub({ id: 'sub-in-period', name: 'Fiber', amount: '250.00', nextBillingDate: '2026-12-15T00:00:00.000Z' }),
    // Due Dec 28 -> Same calendar month Dec, but OUTSIDE Nov 27 – Dec 26 (belongs to next financial period)
    makeSub({ id: 'sub-next-period-dec', name: 'Spotify', amount: '45.00', nextBillingDate: '2026-12-28T00:00:00.000Z' }),
    // 3-month pass due Feb 10 -> OUTSIDE current period
    makeSub({ id: 'sub-quarterly', name: 'Gym', amount: '900.00', billingCycle: 'every_3_months', nextBillingDate: '2027-02-10T00:00:00.000Z' }),
    // Weekly bill starting Dec 1 -> hits Dec 1, 8, 15, 22 (4x inside Nov 27 – Dec 26)
    makeSub({ id: 'sub-weekly', name: 'Meal Box', amount: '100.00', billingCycle: 'weekly', nextBillingDate: '2026-12-01T00:00:00.000Z' }),
  ];

  const result = getWalletSubscriptionsForPeriod({
    subscriptions: subs,
    walletId: 'wallet-main',
    isMain: true,
    payrolls: samplePayrolls,
    now,
  });

  assert.equal(result.dueItems.length, 2);
  assert.deepEqual(
    result.dueItems.map((i) => i.sub.id).sort(),
    ['sub-in-period', 'sub-weekly']
  );
  assert.equal(result.dueItems.find((i) => i.sub.id === 'sub-weekly')?.occurrencesInPeriod, 4);
  assert.equal(result.committedBills, 650); // 250 + 4 * 100
  assert.equal(result.futureItems.length, 2);
  assert.deepEqual(
    result.futureItems.map((i) => i.sub.id).sort(),
    ['sub-next-period-dec', 'sub-quarterly']
  );
});

test('Forecast periods align to payroll financial periods when configured and fallback cleanly otherwise', () => {
  const now = new Date(2026, 11, 2, 12, 0, 0);
  const fmBuckets = getFinancialForecastPeriods(samplePayrolls, 3, now);
  assert.equal(fmBuckets.length, 3);
  assert.equal(fmBuckets[0].isFinancialPeriod, true);
  assert.equal(fmBuckets[0].start.getMonth(), 10);
  assert.equal(fmBuckets[0].start.getDate(), 27);
  assert.equal(fmBuckets[0].end.getMonth(), 11);
  assert.equal(fmBuckets[0].end.getDate(), 26);

  assert.equal(fmBuckets[1].start.getMonth(), 11);
  assert.equal(fmBuckets[1].start.getDate(), 27);
  assert.equal(fmBuckets[1].end.getMonth(), 0);
  assert.equal(fmBuckets[1].end.getDate(), 26);

  // Extended 3rd bucket continues consecutive 27 -> 26 cadence
  assert.equal(fmBuckets[2].start.getMonth(), 0);
  assert.equal(fmBuckets[2].start.getDate(), 27);

  // Multi-month pass hits only in the period containing its renewal date
  const gym = makeSub({
    id: 'gym',
    billingCycle: 'every_3_months',
    amount: '900',
    nextBillingDate: '2027-01-10T00:00:00.000Z',
  });
  assert.equal(countSubscriptionOccurrencesInPeriod(gym, fmBuckets[0].start, fmBuckets[0].end).occurrencesInPeriod, 0);
  assert.equal(countSubscriptionOccurrencesInPeriod(gym, fmBuckets[1].start, fmBuckets[1].end).occurrencesInPeriod, 1);
  assert.equal(countSubscriptionOccurrencesInPeriod(gym, fmBuckets[2].start, fmBuckets[2].end).occurrencesInPeriod, 0);
});

test('Calendar projection never projects backwards before nextBillingDate and deduplicates against occurrences', () => {
  const sub = makeSub({
    id: 'sub-upgrade',
    billingCycle: 'monthly',
    nextBillingDate: '2027-02-15T00:00:00.000Z',
  });
  const emptyDates = new Set<string>();
  const emptyMonths = new Set<string>();

  // Before nextBillingDate (Jan 2027) -> []
  assert.deepEqual(getSubscriptionProjectionDatesForMonth(sub, 2027, 0, emptyDates, emptyMonths), []);
  // On nextBillingDate month (Feb 2027) -> ['2027-02-15']
  assert.deepEqual(getSubscriptionProjectionDatesForMonth(sub, 2027, 1, emptyDates, emptyMonths), ['2027-02-15']);
  // Already covered by commitment_occurrence -> []
  assert.deepEqual(
    getSubscriptionProjectionDatesForMonth(sub, 2027, 1, new Set(['sub-upgrade:2027-02-15']), new Set(['sub-upgrade:2027-02'])),
    []
  );

  // Weekly projection hits all matching weeks in month
  const weekly = makeSub({
    id: 'sub-w',
    billingCycle: 'weekly',
    nextBillingDate: '2026-12-03T00:00:00.000Z',
  });
  assert.deepEqual(getSubscriptionProjectionDatesForMonth(weekly, 2026, 11, emptyDates, emptyMonths), [
    '2026-12-03',
    '2026-12-10',
    '2026-12-17',
    '2026-12-24',
    '2026-12-31',
  ]);
});

test('Editing, upgrading, or deleting a subscription replaces calendar occurrences instead of leaving stale duplicates', async () => {
  await ensureDatabaseSchema();
  const suffix = crypto.randomUUID().slice(0, 8);
  const [user] = await db
    .insert(users)
    .values({
      uid: `test_subcal_${suffix}`,
      username: `subcal_${suffix}`,
      displayName: 'Sub Calendar Tester',
      email: `subcal_${suffix}@example.com`,
      emailVerifiedAt: new Date(),
    })
    .returning();

  const [wallet] = await db
    .insert(wallets)
    .values({
      userId: user.id,
      name: 'Main Bank',
      type: 'Bank',
      accountSubtype: 'Checking',
      isMain: true,
      initialBalance: '5000.00',
    })
    .returning();

  const todayPlus5 = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const todayPlus12 = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
  const todayPlus20 = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);

  const created = await subscriptionService.createSubscription(user.id, {
    name: 'Cloud Drive',
    amount: 45,
    billingCycle: 'monthly',
    walletId: wallet.id,
    nextBillingDate: `${todayPlus5}T12:00:00.000Z`,
    status: 'active',
  });

  let occs = await db
    .select()
    .from(commitmentOccurrences)
    .where(and(eq(commitmentOccurrences.userId, user.id), eq(commitmentOccurrences.sourceId, created.id)));
  assert.ok(occs.length >= 1, 'Expected initial occurrences to be created');
  assert.ok(occs.some((o) => o.expectedDate === todayPlus5 && Number(o.expectedAmount) === 45));

  // 1. Edit date, amount, and name -> old date (todayPlus5) must be gone!
  await subscriptionService.updateSubscription(user.id, created.id, {
    name: 'Cloud Drive Pro',
    amount: 75,
    nextBillingDate: `${todayPlus12}T12:00:00.000Z`,
  });

  occs = await db
    .select()
    .from(commitmentOccurrences)
    .where(and(eq(commitmentOccurrences.userId, user.id), eq(commitmentOccurrences.sourceId, created.id)));
  assert.equal(
    occs.some((o) => o.expectedDate === todayPlus5),
    false,
    'Old date occurrence must be removed when edited'
  );
  assert.ok(
    occs.some(
      (o) =>
        o.expectedDate === todayPlus12 &&
        Number(o.expectedAmount) === 75 &&
        o.title.includes('Cloud Drive Pro')
    ),
    'Updated occurrence date, amount, and title must appear cleanly'
  );

  // 2. Upgrade/switch plan -> old monthly schedule (todayPlus12) must be replaced cleanly!
  await subscriptionService.changeSubscriptionPlan(user.id, created.id, {
    newName: 'Cloud Drive Family',
    newAmount: 240,
    newBillingCycle: 'every_3_months',
    nextBillingDate: `${todayPlus20}T12:00:00.000Z`,
    recalculateNextDate: false,
    paymentMode: 'none',
  });

  occs = await db
    .select()
    .from(commitmentOccurrences)
    .where(and(eq(commitmentOccurrences.userId, user.id), eq(commitmentOccurrences.sourceId, created.id)));
  assert.equal(
    occs.some((o) => o.expectedDate === todayPlus12),
    false,
    'Previous schedule occurrence must not linger after plan upgrade'
  );
  assert.equal(occs.length, 1, '90-day horizon for 3-month cycle starting +20d should have exactly 1 occurrence');
  assert.equal(occs[0].expectedDate, todayPlus20);
  assert.equal(Number(occs[0].expectedAmount), 240);
  assert.ok(occs[0].title.includes('Cloud Drive Family'));

  // 3. Delete subscription -> pending occurrences must be removed
  await subscriptionService.deleteSubscription(user.id, created.id);
  occs = await db
    .select()
    .from(commitmentOccurrences)
    .where(and(eq(commitmentOccurrences.userId, user.id), eq(commitmentOccurrences.sourceId, created.id)));
  assert.equal(occs.length, 0);

  // Cleanup test user
  await db.delete(subscriptions).where(eq(subscriptions.userId, user.id));
  await db.delete(wallets).where(eq(wallets.userId, user.id));
  await db.delete(users).where(eq(users.id, user.id));
});

after(async () => {
  await closeDatabase();
});
