import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test, after } from 'node:test';
import { eq } from 'drizzle-orm';
import { closeDatabase, db, ensureDatabaseSchema } from '../src/db/index.js';
import {
  categoryBudgets,
  debts,
  goals,
  subscriptions,
  transactions,
  userNotifications,
  users,
  wallets,
} from '../src/db/schema.js';
import {
  ANDROID_NOTIFICATION_CHANNELS,
  DEFAULT_PULSE_PREFERENCES,
  buildAndroidNotificationSchedule,
  buildEveningWrapSignal,
  buildMorningBriefingSignal,
  deterministicNotificationId,
  evaluatePulseSignals,
  isWithinQuietHours,
  normalizeSmartRules,
  shouldDispatchExternalPush,
} from '../src/features/notifications/domain/notificationEngine.js';
import { notificationInboxService } from '../server/services/NotificationInboxService.js';
import { pushService } from '../server/services/PushService.js';

async function createTestUser() {
  await ensureDatabaseSchema();
  const uid = `pulse-test-${crypto.randomUUID()}`;
  const [user] = await db
    .insert(users)
    .values({
      uid,
      email: `${uid}@example.com`,
      displayName: 'Pulse Tester',
      status: 'active',
      emailVerifiedAt: new Date(),
      payday: 25,
      salary: '12000',
      emergencyBuffer: '1000',
    })
    .returning();
  return user;
}

test('Pure domain notificationEngine evaluates real financial guardrails, commitments, and wealth milestones with custom thresholds', () => {
  const now = new Date('2026-12-24T10:00:00.000Z');
  const snapshot = {
    now,
    dateKey: '2026-12-24',
    dailyAllowance: 250,
    dailyRemaining: -90,
    daysUntilPayday: 3,
    totalLiquidBalance: 420,
    emergencyBuffer: 1000,
    budgets: [
      { category: 'Dining Out', amount: 1000, spent: 880 }, // 88%
      { category: 'Groceries', amount: 1500, spent: 1650 }, // 110%
      { category: 'Transport', amount: 500, spent: 200 }, // 40%
    ],
    subscriptions: [
      {
        id: 'sub-1',
        name: 'Fiber Internet',
        amount: 399,
        status: 'active',
        nextBillingDate: '2026-12-26T00:00:00.000Z', // 2 days away
      },
      {
        id: 'sub-2',
        name: 'Far Away Sub',
        amount: 99,
        status: 'active',
        nextBillingDate: '2027-01-15T00:00:00.000Z', // > lead days
      },
    ],
    debts: [
      {
        id: 'debt-1',
        personName: 'Karim',
        type: 'Receivable',
        status: 'Pending',
        amount: 600,
        remainingAmount: 600,
        createdAt: '2026-12-01T00:00:00.000Z', // 23 days old
      },
    ],
    goals: [
      {
        id: 'goal-1',
        name: 'Emergency Fund',
        targetAmount: 10000,
        currentAmount: 7800, // 78% -> 75% milestone
      },
    ],
    positions: [
      {
        symbol: 'AAPL',
        name: 'Apple Inc.',
        dayChangePct: 6.4,
      },
    ],
  };

  const signals = evaluatePulseSignals(snapshot, normalizeSmartRules({ budgetWarningPct: 85, billLeadDays: 3 }));
  const keys = signals.map((s) => s.dedupeKey);

  assert.ok(keys.includes('guardrail:daily_overrun:2026-12-24'));
  assert.ok(keys.includes('guardrail:low_cash:2026-12-24'));
  assert.ok(keys.includes('guardrail:budget:groceries:exceeded:2026-12'));
  assert.ok(keys.includes('guardrail:budget:dining-out:warning:2026-12'));
  assert.ok(!keys.some((k) => k.includes('transport')));
  assert.ok(keys.includes('commitment:sub:sub-1:2026-12-26'));
  assert.ok(!keys.some((k) => k.includes('sub-2')));
  assert.ok(keys.includes('commitment:debt:debt-1:2026-12-w4'));
  assert.ok(keys.includes('wealth:goal_milestone:goal-1:75'));
  assert.ok(keys.includes('wealth:mover:aapl:2026-12-24'));

  // Raising budgetWarningPct to 95 suppresses the 88% Dining Out warning
  const stricter = evaluatePulseSignals(snapshot, normalizeSmartRules({ budgetWarningPct: 95 }));
  assert.ok(!stricter.some((s) => s.dedupeKey.includes('dining-out')));
  assert.ok(stricter.some((s) => s.dedupeKey.includes('groceries:exceeded')));
});

test('Quiet hours, delivery modes, morning/evening briefings, and Android 7-day deterministic schedule work reliably', () => {
  // Overnight quiet hours 22:00 -> 07:00
  assert.equal(isWithinQuietHours('23:30', '22:00', '07:00'), true);
  assert.equal(isWithinQuietHours('06:15', '22:00', '07:00'), true);
  assert.equal(isWithinQuietHours('09:00', '22:00', '07:00'), false);

  // Delivery mode filtering
  assert.equal(
    shouldDispatchExternalPush(
      'info',
      'live_rule',
      { enabled: true, deliveryMode: 'urgent_only', quietHoursStart: '22:00', quietHoursEnd: '07:00' },
      '10:00'
    ),
    false
  );
  assert.equal(
    shouldDispatchExternalPush(
      'urgent',
      'live_rule',
      { enabled: true, deliveryMode: 'urgent_only', quietHoursStart: '22:00', quietHoursEnd: '07:00' },
      '10:00'
    ),
    true
  );
  assert.equal(
    shouldDispatchExternalPush(
      'info',
      'briefing',
      { enabled: true, deliveryMode: 'briefing_only', quietHoursStart: '22:00', quietHoursEnd: '07:00' },
      '09:00'
    ),
    true
  );

  // Android 7-day schedule produces distinct IDs in [200000, 299999] across valid Android channels
  const now = new Date('2026-12-24T07:00:00.000Z');
  const prefs = {
    ...DEFAULT_PULSE_PREFERENCES,
    enabled: true,
    deliveryMode: 'instant_and_briefing' as const,
    deliveryTime: '09:00',
    eveningWrapEnabled: true,
    eveningWrapTime: '20:30',
  };
  const schedule = buildAndroidNotificationSchedule(
    {
      now,
      dailyAllowance: 200,
      dailyRemaining: 180,
      daysUntilPayday: 6,
      subscriptions: [
        {
          id: 'sub-netflix',
          name: 'Netflix',
          amount: 120,
          status: 'active',
          nextBillingDate: '2026-12-26T00:00:00.000Z',
        },
      ],
    },
    prefs
  );

  assert.ok(schedule.length >= 4);
  const ids = new Set(schedule.map((s) => s.id));
  assert.equal(ids.size, schedule.length, 'Every scheduled Android notification must have a unique deterministic ID');
  const validChannels = new Set(ANDROID_NOTIFICATION_CHANNELS.map((c) => c.id));
  for (const spec of schedule) {
    assert.ok(spec.id >= 200000 && spec.id <= 299999);
    assert.ok(validChannels.has(spec.channelId));
  }
  assert.equal(deterministicNotificationId('same-seed'), deterministicNotificationId('same-seed'));

  const morning = buildMorningBriefingSignal({ now, dailyRemaining: 180, daysUntilPayday: 4 }, 1);
  assert.equal(morning.pillar, 'briefings');
  assert.equal(morning.priority, 'action');

  const eveningZero = buildEveningWrapSignal({ now, todayExpenseMad: 0, dailyAllowance: 200 });
  assert.equal(eveningZero.priority, 'win');
});

test('NotificationInboxService persists, deduplicates, snoozes, archives, wakes expired snoozes, and enforces per-user isolation', async () => {
  const userA = await createTestUser();
  const userB = await createTestUser();

  const [walletA] = await db
    .insert(wallets)
    .values({
      userId: userA.id,
      name: 'Main Bank',
      type: 'Bank',
      isMain: true,
      initialBalance: '350',
      currentBalance: '350',
    })
    .returning();

  const now = new Date();
  await db.insert(categoryBudgets).values({
    userId: userA.id,
    category: 'Dining',
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    amount: '500',
  });
  await db.insert(transactions).values({
    userId: userA.id,
    walletId: walletA.id,
    type: 'Expense',
    amount: '550',
    category: 'Dining',
    createdAt: now,
  });
  await db.insert(subscriptions).values({
    userId: userA.id,
    name: 'Cloud Storage',
    amount: '99',
    status: 'active',
    nextBillingDate: new Date(now.getTime() + 24 * 60 * 60 * 1000),
  });
  await db.insert(goals).values({
    userId: userA.id,
    name: 'Laptop Fund',
    targetAmount: '10000',
    currentAmount: '5500',
  });
  await db.insert(debts).values({
    userId: userA.id,
    contactName: 'Youssef',
    type: 'Receivable',
    status: 'Pending',
    originalAmount: '450',
    remainingBalance: '450',
    createdAt: new Date(now.getTime() - 20 * 24 * 60 * 60 * 1000),
  });

  // 1. Evaluate signals for User A
  const firstRun = await notificationInboxService.evaluateForUser(userA.id);
  assert.ok(firstRun.newlyCreated.length >= 3, 'Should generate real signals across pillars');
  assert.ok(firstRun.inbox.counts.unread >= 3);

  // 2. Re-evaluating does NOT duplicate existing signals
  const secondRun = await notificationInboxService.evaluateForUser(userA.id);
  assert.equal(secondRun.newlyCreated.length, 0);

  const firstItem = firstRun.inbox.items[0];
  assert.ok(firstItem);

  // 3. Cross-user isolation: User B cannot mutate User A's notification
  const tamperAttempt = await notificationInboxService.updateNotificationStatus(
    userB.id,
    firstItem.id,
    'archive'
  );
  assert.equal(tamperAttempt, null);

  // 4. Snooze -> Wake expired snooze
  const snoozed = await notificationInboxService.updateNotificationStatus(
    userA.id,
    firstItem.id,
    'snooze',
    '2h'
  );
  assert.equal(snoozed?.status, 'snoozed');
  assert.ok(snoozed?.snoozedUntil);

  // Force snoozedUntil into the past and verify getInbox wakes it back to unread
  await db
    .update(userNotifications)
    .set({ snoozedUntil: new Date(Date.now() - 60_000) })
    .where(eq(userNotifications.id, firstItem.id));

  const afterWake = await notificationInboxService.getInbox(userA.id, { status: 'unread' });
  assert.ok(afterWake.items.some((i) => i.id === firstItem.id && i.status === 'unread'));

  // 5. Archive is respected across future evaluations (never resurrected!)
  const archived = await notificationInboxService.updateNotificationStatus(
    userA.id,
    firstItem.id,
    'archive'
  );
  assert.equal(archived?.status, 'archived');

  const thirdRun = await notificationInboxService.evaluateForUser(userA.id);
  assert.ok(!thirdRun.inbox.items.some((i) => i.id === firstItem.id));

  // 6. Test notification + Pulse preferences persistence
  const prefs = await pushService.updatePreferences(userA.id, {
    enabled: true,
    deliveryMode: 'briefing_only',
    eveningWrapEnabled: true,
    eveningWrapTime: '21:15',
    smartRules: {
      pillars: { guardrails: true, commitments: true, wealth: false, briefings: true },
      budgetWarningPct: 90,
      lowBalanceThresholdMad: 1200,
      billLeadDays: 5,
      debtReminderDays: 10,
      marketMovePct: 8,
    },
  });
  assert.equal(prefs.deliveryMode, 'briefing_only');
  assert.equal(prefs.eveningWrapEnabled, true);
  assert.equal(prefs.eveningWrapTime, '21:15');
  assert.equal(prefs.smartRules.budgetWarningPct, 90);
  assert.equal(prefs.smartRules.pillars.wealth, false);

  const testResult = await pushService.sendTestNotification(userA.id);
  assert.equal(testResult.notification.source, 'test');
  assert.equal(testResult.notification.status, 'unread');

  // 7. Mark all read + clear archived
  await notificationInboxService.markAllRead(userA.id);
  const clearedUnread = await notificationInboxService.getInbox(userA.id, { status: 'unread' });
  assert.equal(clearedUnread.counts.unread, 0);

  const deletedArchivedCount = await notificationInboxService.clearArchived(userA.id);
  assert.ok(deletedArchivedCount >= 1);
});

test('Pure notificationEngine module stays free of browser/React/Express runtime coupling', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/notifications/domain/notificationEngine.ts'),
    'utf8'
  );
  assert.ok(!/\bfrom\s+['"]react['"]/.test(source));
  assert.ok(!/\bfrom\s+['"]express['"]/.test(source));
  assert.ok(!/\b(localStorage|sessionStorage)\b/.test(source));
});

after(async () => {
  await closeDatabase();
});
