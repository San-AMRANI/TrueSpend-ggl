import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureDatabaseSchema, db, closeDatabase } from '../src/db/index.js';
import { users, wallets, financialContexts, goals, transactions } from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { wishlistService } from '../server/services/WishlistService.js';
import { kpiService } from '../server/services/KpiService.js';

test('WishlistService CRUD, price watch, archive/restore, and atomic purchase transaction logging', async () => {
  await ensureDatabaseSchema();

  const uid = `wishlist-test-${Date.now()}`;
  const [user] = await db
    .insert(users)
    .values({
      uid,
      email: `${uid}@example.com`,
      displayName: 'Wishlist Tester',
      status: 'active',
      experienceTier: 'advanced',
    })
    .returning();

  const [wallet] = await db
    .insert(wallets)
    .values({
      userId: user.id,
      name: 'Main Bank',
      type: 'Bank',
      isMain: true,
      initialBalance: '5000',
      currentBalance: '5000',
    })
    .returning();

  const [goal] = await db
    .insert(goals)
    .values({
      userId: user.id,
      name: 'Desk Upgrade',
      targetAmount: '3000',
      currentAmount: '1200',
      walletId: wallet.id,
    })
    .returning();

  const [context] = await db
    .insert(financialContexts)
    .values({
      userId: user.id,
      name: 'Office Setup',
      type: 'Project',
      status: 'Active',
    })
    .returning();

  // 1. Create wishlist item with cooling-off timer
  const desk = await wishlistService.createItem(user.id, {
    name: 'Standing Desk',
    estimatedPrice: 2500,
    targetPrice: 2200,
    priority: 'high',
    category: '🛠️ Home, Tech & Equipment',
    walletId: wallet.id,
    goalId: goal.id,
    contextId: context.id,
    coolingOffHours: 72,
    merchant: 'IKEA',
  });
  assert.equal(desk.name, 'Standing Desk');
  assert.equal(desk.estimatedPrice, 2500);
  assert.equal(desk.coolingOffHours, 72);
  assert.ok(desk.coolingOffUntil);
  assert.equal(desk.priceHistory.length, 1);

  // 2. Update price watch -> records history and lowers estimatedPrice
  const updatedDesk = await wishlistService.recordPriceUpdate(user.id, desk.id, {
    newPrice: 2150,
    note: 'Holiday sale',
  });
  assert.equal(updatedDesk.estimatedPrice, 2150);
  assert.equal(updatedDesk.priceHistory.length, 2);

  // 3. Archive & restore item
  const archived = await wishlistService.archiveItem(user.id, desk.id);
  assert.equal(archived.status, 'archived');
  assert.ok(archived.archivedAt);
  const restored = await wishlistService.restoreItem(user.id, desk.id);
  assert.equal(restored.status, 'wanted');
  assert.equal(restored.archivedAt, null);

  // 4. Create second item + bundle, and checkout bundle -> verifies atomic Expense tx creation & KPI balance
  const lamp = await wishlistService.createItem(user.id, {
    name: 'Desk Lamp',
    estimatedPrice: 350,
    priority: 'medium',
    category: '🛠️ Home, Tech & Equipment',
    walletId: wallet.id,
  });

  const bundle = await wishlistService.createBundle(user.id, {
    name: 'Workspace Drop',
    contextId: context.id,
    itemIds: [desk.id, lamp.id],
  });
  assert.equal(bundle.status, 'active');

  const checkout = await wishlistService.purchaseBundle(user.id, bundle.id, {
    walletId: wallet.id,
    transactionDate: '2026-12-08',
    itemOverrides: { [desk.id]: 2100 },
  });
  assert.equal(checkout.bundle.status, 'purchased');
  assert.equal(checkout.purchasedItems.length, 2);
  assert.equal(checkout.transactions.length, 2);

  const userTxs = await db.select().from(transactions).where(eq(transactions.userId, user.id));
  assert.equal(userTxs.length, 2);

  const kpis = await kpiService.getKpisForUser(user);
  const mainAccount = kpis.accounts.find((a) => a.id === wallet.id);
  // 5000 - 2100 - 350 = 2550
  assert.equal(Number(mainAccount?.balance), 2550);

  await closeDatabase();
});
