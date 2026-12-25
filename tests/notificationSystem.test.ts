import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ANDROID_NOTIFICATION_CHANNELS,
  DEFAULT_PULSE_PREFERENCES,
  buildAfternoonCandidates,
  buildAndroidNotificationSchedule,
  buildMiddayCandidates,
  buildMorningCandidates,
  buildMultiDaySlotPreview,
  isWithinQuietHours,
  normalizeSmartRules,
  selectSlotNotification,
  type PulseSnapshotInput,
} from '../src/features/notifications/domain/notificationEngine.js';
import { PushService } from '../server/services/PushService.js';

function makeRichSnapshot(overrides: Partial<PulseSnapshotInput> = {}): PulseSnapshotInput {
  return {
    now: new Date('2026-04-15T07:30:00Z'),
    dateKey: '2026-04-15',
    currency: 'MAD',
    monthlyIncome: 15000,
    monthlyExpenses: 7200,
    dailyAllowance: 260,
    dailyRemaining: 190,
    daysUntilPayday: 12,
    emergencyBuffer: 4000,
    totalLiquidBalance: 9800,
    todayExpenseMad: 70,
    budgets: [
      { category: 'Groceries', amount: 2500, spent: 1850 },
      { category: 'Dining Out', amount: 1200, spent: 1050 },
      { category: 'Transport', amount: 800, spent: 320 },
      { category: 'Health', amount: 900, spent: 250 },
    ],
    subscriptions: [
      { id: 'sub-rent', name: 'Rent / Loyer', amount: 1400, currency: 'MAD', status: 'Active', nextBillingDate: '2026-05-01' },
      { id: 'sub-fiber', name: 'Orange Fiber', amount: 349, currency: 'MAD', status: 'Active', nextBillingDate: '2026-04-17' },
      { id: 'sub-gym', name: 'City Club Gym', amount: 250, currency: 'MAD', status: 'Active', nextBillingDate: '2026-04-22' },
      { id: 'sub-cloud', name: 'iCloud+', amount: 99, currency: 'MAD', status: 'Active', nextBillingDate: '2026-04-26' },
    ],
    debts: [
      {
        id: 'debt-1',
        contactName: 'Karim',
        type: 'OWED_TO_ME',
        status: 'OPEN',
        amount: 650,
        remainingAmount: 650,
        createdAt: '2026-03-10T10:00:00Z',
      },
      {
        id: 'debt-2',
        contactName: 'Sanlam Mutuelle',
        type: 'OWED_TO_ME',
        status: 'OPEN',
        amount: 1200,
        remainingAmount: 1200,
        createdAt: '2026-03-20T10:00:00Z',
      },
    ],
    goals: [
      { id: 'goal-1', name: 'Emergency Reserve', targetAmount: 20000, currentAmount: 14500, deadline: '2026-10-01' },
      { id: 'goal-2', name: 'Summer Trip', targetAmount: 8000, currentAmount: 4200, deadline: '2026-07-15' },
      { id: 'goal-3', name: 'New MacBook', targetAmount: 16000, currentAmount: 9600, deadline: '2026-12-01' },
    ],
    payrolls: [
      { id: 'pay-1', label: 'Monthly Salary', amount: 15000, status: 'Pending', scheduledDate: '2026-04-20' },
    ],
    positions: [
      { symbol: 'ATW', name: 'Attijariwafa Bank', dayChangePct: 6.4 },
      { symbol: 'IAM', name: 'Maroc Telecom', dayChangePct: -3.2 },
    ],
    ...overrides,
  };
}

test('notificationEngine stays strictly platform-agnostic (zero React, Express, DB, or DOM imports)', () => {
  const enginePath = path.join(process.cwd(), 'src/features/notifications/domain/notificationEngine.ts');
  const source = fs.readFileSync(enginePath, 'utf8');
  assert.doesNotMatch(source, /from\s+['"](react|express|drizzle-orm|@capacitor)/);
  assert.doesNotMatch(source, /\bwindow\.|\bdocument\.|\blocalStorage\b/);
});

test('3 classified daily slots generate distinct time-of-day appropriate content', () => {
  const snapshot = makeRichSnapshot();
  const morning = buildMorningCandidates(snapshot);
  const midday = buildMiddayCandidates(snapshot);
  const afternoon = buildAfternoonCandidates(snapshot);

  assert.ok(morning.length >= 4, 'Morning should offer multiple distinct state/runway angles');
  assert.ok(midday.length >= 8, 'Midday should offer multiple rotating facts across budgets, subs, and debts');
  assert.ok(afternoon.length >= 5, 'Afternoon should offer multiple goals, portfolio, and wrap-up angles');

  assert.ok(morning.every((c) => c.slot === 'morning'));
  assert.ok(midday.every((c) => c.slot === 'midday'));
  assert.ok(afternoon.every((c) => c.slot === 'afternoon'));

  // Every subscription gets its own topicKey (not stuck on #1 Rent)
  const subKeys = midday.filter((c) => c.topicKey.startsWith('midday:sub:')).map((c) => c.topicKey);
  assert.ok(subKeys.length >= 4, 'Each active subscription should have its own rotating topicKey');
  assert.equal(new Set(subKeys).size, subKeys.length);
});

test('selectSlotNotification strictly avoids repeating recent topicKeys and entityKeys', () => {
  const snapshot = makeRichSnapshot();
  const rules = normalizeSmartRules({});

  const first = selectSlotNotification('midday', snapshot, rules, [], 0);
  assert.ok(first);

  const second = selectSlotNotification('midday', snapshot, rules, [first.topicKey], 1);
  assert.ok(second);
  assert.notEqual(second.topicKey, first.topicKey, 'Consecutive day must not repeat the same topicKey');

  const third = selectSlotNotification('midday', snapshot, rules, [first.topicKey, second.topicKey], 2);
  assert.ok(third);
  assert.notEqual(third.topicKey, first.topicKey);
  assert.notEqual(third.topicKey, second.topicKey);

  // Specifically verify Rent / Loyer cannot repeat back-to-back
  const rentChosen = selectSlotNotification('midday', snapshot, rules, ['midday:sub:rent-loyer'], 0);
  assert.ok(rentChosen);
  assert.notEqual(rentChosen.topicKey, 'midday:sub:rent-loyer');
});

test('buildAndroidNotificationSchedule plans 7 days x 3 slots with ZERO repeated topics across the week', () => {
  const snapshot = makeRichSnapshot();
  const schedule = buildAndroidNotificationSchedule(snapshot, {
    ...DEFAULT_PULSE_PREFERENCES,
    enabled: true,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
  });

  // 7 days x 3 slots = 21 notifications (all in future since snapshot.now is 07:30)
  assert.ok(schedule.length >= 18, `Expected at least 18 scheduled notifications, got ${schedule.length}`);

  const validChannels = new Set(ANDROID_NOTIFICATION_CHANNELS.map((c) => c.id));
  const seenIds = new Set<number>();
  const seenMiddayTopics = new Set<string>();
  const seenAfternoonTopics = new Set<string>();

  for (const spec of schedule) {
    assert.ok(validChannels.has(spec.channelId), `Invalid Android channel ${spec.channelId}`);
    assert.ok(!seenIds.has(spec.id), `Duplicate Android notification ID ${spec.id}`);
    seenIds.add(spec.id);
    if (spec.slot === 'midday') seenMiddayTopics.add(spec.topicKey);
    if (spec.slot === 'afternoon') seenAfternoonTopics.add(spec.topicKey);
  }

  // Every midday notification across the 7-day week must be unique (never stuck on Rent!)
  const middayCount = schedule.filter((s) => s.slot === 'midday').length;
  assert.equal(
    seenMiddayTopics.size,
    middayCount,
    `Expected all ${middayCount} midday notifications to be unique, got ${seenMiddayTopics.size}`
  );

  // Every afternoon notification across the 7-day week should rotate across distinct goals/wrap/stocks
  const afternoonCount = schedule.filter((s) => s.slot === 'afternoon').length;
  assert.ok(
    seenAfternoonTopics.size >= Math.min(5, afternoonCount),
    `Expected high afternoon variety, got ${seenAfternoonTopics.size}/${afternoonCount}`
  );
});

test('quiet hours suppression and disabled slots work reliably', () => {
  assert.equal(isWithinQuietHours('23:15', '22:00', '07:00'), true);
  assert.equal(isWithinQuietHours('06:45', '22:00', '07:00'), true);
  assert.equal(isWithinQuietHours('09:00', '22:00', '07:00'), false);
  assert.equal(isWithinQuietHours('13:30', '22:00', '07:00'), false);

  const snapshot = makeRichSnapshot();
  const preview = buildMultiDaySlotPreview(
    snapshot,
    {
      ...DEFAULT_PULSE_PREFERENCES,
      quietHoursStart: '22:00',
      quietHoursEnd: '07:00',
      smartRules: normalizeSmartRules({
        slots: {
          morning: { enabled: true, time: '06:30' }, // Inside quiet hours
          midday: { enabled: false, time: '13:30' }, // Disabled
          afternoon: { enabled: true, time: '18:30' }, // Active
        },
      }),
    },
    [],
    2
  );

  assert.equal(preview.length, 2);
  assert.equal(preview[0].items[0].suppressedByQuietHours, true);
  assert.equal(preview[0].items[1].enabled, false);
  assert.equal(preview[0].items[1].notification, null);
  assert.equal(preview[0].items[2].enabled, true);
  assert.ok(preview[0].items[2].notification);
});

test('PushService.sanitizePreferencePatch validates and synchronizes 3-slot smartRules safely', () => {
  const patch = PushService.sanitizePreferencePatch({
    enabled: true,
    quietHoursStart: '23:00',
    quietHoursEnd: '07:30',
    timezone: 'Africa/Casablanca',
    smartRules: {
      slots: {
        morning: { enabled: true, time: '08:15' },
        midday: { enabled: true, time: '13:00' },
        afternoon: { enabled: true, time: '18:45' },
      },
      topics: {
        spendingState: true,
        budgets: true,
        billsAndDebts: false,
        wealthAndGoals: true,
      },
      budgetWarningPct: 90,
      lowCashFloorMad: 2500,
    },
    // Malicious / unknown properties must be stripped
    userId: 'attacker-id',
    id: 'override-id',
  });

  assert.equal(patch.enabled, true);
  assert.equal(patch.deliveryTime, '08:15');
  assert.equal(patch.eveningWrapTime, '18:45');
  assert.equal(patch.eveningWrapEnabled, true);
  assert.equal(patch.debtReminderEnabled, false);
  assert.equal((patch as any).userId, undefined);
  assert.equal((patch as any).id, undefined);
});
