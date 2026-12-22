import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { PGlite } from '@electric-sql/pglite';
import {
  CORE_DDL_STATEMENTS,
  CURRENT_SCHEMA_VERSION,
  closeDatabase,
  computeMigrationChecksum,
  createPool,
  db,
  ensureDatabaseSchema,
  getSchemaMigrationStatus,
  runSchemaMigrations,
  type DDLStatement,
} from '../src/db/index.js';
import {
  categoryBudgets,
  debts,
  goals,
  journalEntries,
  journalLines,
  payrolls,
  splits,
  subscriptions,
  transactions,
  users,
  wallets,
} from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { SettingsService } from '../server/services/SettingsService.js';
import { computeFinancialState } from '../src/lib/financialEngine.js';
import { isJournalBalanced } from '../src/lib/money.js';

function wrapPglite(client: PGlite) {
  return {
    async query(text: string, params?: any[]) {
      if (params && params.length > 0) {
        const res = await client.query(text, params);
        return { rows: res.rows as any[] };
      }
      const res = await client.query(text);
      return { rows: res.rows as any[] };
    },
  };
}

test('PGlite migration runner initializes clean DB, records ledger checksum, and skips idempotent re-run', async () => {
  const client = new PGlite('memory://');
  await client.waitReady;
  const executor = wrapPglite(client);

  try {
    const first = await runSchemaMigrations(executor);
    assert.equal(first.skipped, false);
    assert.equal(first.version, CURRENT_SCHEMA_VERSION);
    assert.equal(first.requiredApplied, first.requiredTotal);
    assert.equal(first.checksum, computeMigrationChecksum(CORE_DDL_STATEMENTS));
    assert.equal(first.checksum.length, 64);

    // Verify key tables exist
    const tablesRes = await executor.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const tableNames = new Set(tablesRes.rows.map((r: any) => String(r.table_name)));
    for (const expected of [
      'users',
      'wallets',
      'transactions',
      'payrolls',
      'debts',
      'splits',
      'journal_entries',
      'journal_lines',
      'cycle_closeout_runs',
      'wishlist_items',
      'transaction_templates',
      '_truespend_schema_migrations',
      '_truespend_schema_meta',
    ]) {
      assert.equal(tableNames.has(expected), true, `Expected table ${expected} to exist`);
    }

    // Verify status helper
    const status = await getSchemaMigrationStatus(executor);
    assert.equal(status.appliedVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(status.status, 'applied');
    assert.equal(status.checksumMatch, true);

    // Second run must take fast path
    const second = await runSchemaMigrations(executor);
    assert.equal(second.skipped, true);
    assert.equal(second.requiredApplied, 0);
  } finally {
    await client.close();
  }
});

test('migration runner upgrades safely from an older legacy schema fixture while preserving existing data', async () => {
  const client = new PGlite('memory://');
  await client.waitReady;
  const executor = wrapPglite(client);

  try {
    // Simulate a legacy installation with an older integer schema_version and minimal users table
    await executor.query(
      `CREATE TABLE "users" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "email" text NOT NULL UNIQUE,
        "password_hash" text NOT NULL,
        "name" text NOT NULL
      )`
    );
    await executor.query(
      `CREATE TABLE "_truespend_schema_meta" (
        "id" integer PRIMARY KEY,
        "schema_version" integer NOT NULL,
        "updated_at" timestamp DEFAULT now()
      )`
    );
    await executor.query(
      `INSERT INTO "_truespend_schema_meta" ("id", "schema_version") VALUES (1, 2025010101)`
    );
    // Also simulate a pre-existing incompatible schema_migrations table (e.g. from an older tool)
    await executor.query(
      `CREATE TABLE "schema_migrations" (
        "id" serial PRIMARY KEY,
        "hash" text NOT NULL,
        "created_at" bigint NOT NULL
      )`
    );
    await executor.query(
      `INSERT INTO "schema_migrations" ("hash", "created_at") VALUES ('legacy_hash_0001', 1700000000)`
    );

    const legacyUserId = crypto.randomUUID();
    await executor.query(
      `INSERT INTO "users" ("id", "email", "password_hash", "name") VALUES ($1, $2, $3, $4)`,
      [legacyUserId, 'legacy@truespend.local', 'hashed_pw', 'Legacy User']
    );

    const upgrade = await runSchemaMigrations(executor);
    assert.equal(upgrade.skipped, false);
    assert.equal(upgrade.version, CURRENT_SCHEMA_VERSION);

    // Confirm pre-existing schema_migrations table was NOT touched or broken
    const foreignMigrations = await executor.query(`SELECT "hash" FROM "schema_migrations"`);
    assert.equal(foreignMigrations.rows.length, 1);
    assert.equal(foreignMigrations.rows[0].hash, 'legacy_hash_0001');

    // Confirm legacy user row survived and new columns were added
    const userRes = await executor.query(
      `SELECT "id", "email", "medical_insurance_json" FROM "users" WHERE "id" = $1`,
      [legacyUserId]
    );
    assert.equal(userRes.rows.length, 1);
    assert.equal(userRes.rows[0].email, 'legacy@truespend.local');
    assert.equal(userRes.rows[0].medical_insurance_json, null);

    const metaRes = await executor.query(
      `SELECT "schema_version" FROM "_truespend_schema_meta" WHERE "id" = 1`
    );
    assert.equal(Number(metaRes.rows[0].schema_version), CURRENT_SCHEMA_VERSION);
  } finally {
    await client.close();
  }
});

test('failed required DDL statement NEVER advances schema version, records failure, and recovers cleanly on retry', async () => {
  const client = new PGlite('memory://');
  await client.waitReady;
  const executor = wrapPglite(client);

  try {
    // Seed a valid v1 schema first
    const v1Statements: DDLStatement[] = [
      { label: 'table demo_items', sql: `CREATE TABLE IF NOT EXISTS "demo_items" ("id" integer PRIMARY KEY, "name" text NOT NULL)` },
    ];
    await runSchemaMigrations(executor, { statements: v1Statements, version: 1001, description: 'v1' });

    // Attempt v2 with a broken REQUIRED statement
    const brokenV2: DDLStatement[] = [
      ...v1Statements,
      { label: 'broken required alter', sql: `ALTER TABLE "non_existent_table_xyz" ADD COLUMN "x" text` },
    ];
    await assert.rejects(
      () => runSchemaMigrations(executor, { statements: brokenV2, version: 1002, description: 'v2 broken' })
    );

    // _truespend_schema_meta MUST still be at 1001 (NOT 1002!)
    const metaAfterFailure = await executor.query(
      `SELECT "schema_version" FROM "_truespend_schema_meta" WHERE "id" = 1`
    );
    assert.equal(Number(metaAfterFailure.rows[0].schema_version), 1001);

    // _truespend_schema_migrations ledger MUST record failed status & failed_label
    const ledgerAfterFailure = await executor.query(
      `SELECT "status", "failed_label", "error_message" FROM "_truespend_schema_migrations" WHERE "version" = 1002`
    );
    assert.equal(ledgerAfterFailure.rows[0].status, 'failed');
    assert.equal(ledgerAfterFailure.rows[0].failed_label, 'broken required alter');
    assert.ok(String(ledgerAfterFailure.rows[0].error_message).length > 0);

    // Fix v2 and add an optional statement that fails — required succeeds and version advances cleanly
    const fixedV2: DDLStatement[] = [
      ...v1Statements,
      { label: 'demo_items.note', sql: `ALTER TABLE "demo_items" ADD COLUMN IF NOT EXISTS "note" text` },
      { label: 'optional bad index', optional: true, sql: `CREATE INDEX "idx_bad" ON "missing_optional_table"("id")` },
    ];
    const recovered = await runSchemaMigrations(executor, {
      statements: fixedV2,
      version: 1002,
      description: 'v2 recovered',
    });
    assert.equal(recovered.skipped, false);
    assert.equal(recovered.optionalWarnings.length, 1);

    const metaAfterRecovery = await executor.query(
      `SELECT "schema_version" FROM "_truespend_schema_meta" WHERE "id" = 1`
    );
    assert.equal(Number(metaAfterRecovery.rows[0].schema_version), 1002);

    const ledgerAfterRecovery = await executor.query(
      `SELECT "status", "failed_label", "optional_warnings_count" FROM "_truespend_schema_migrations" WHERE "version" = 1002`
    );
    assert.equal(ledgerAfterRecovery.rows[0].status, 'applied');
    assert.equal(ledgerAfterRecovery.rows[0].failed_label, null);
    assert.equal(Number(ledgerAfterRecovery.rows[0].optional_warnings_count), 1);
  } finally {
    await client.close();
  }
});

test('multi-table backup export, checksum validation, and restore drill preserve all financial totals bit-for-bit', async () => {
  process.env.NODE_ENV = 'test';
  await closeDatabase();
  await ensureDatabaseSchema();

  const settingsService = new SettingsService();
  const userId = crypto.randomUUID();
  const bankWalletId = crypto.randomUUID();
  const cashWalletId = crypto.randomUUID();
  const saveWalletId = crypto.randomUUID();
  const payroll1Id = crypto.randomUUID();
  const payroll2Id = crypto.randomUUID();
  const salaryTxId = crypto.randomUUID();
  const diningTxId = crypto.randomUUID();
  const transferTxId = crypto.randomUUID();
  const debtId = crypto.randomUUID();
  const splitId = crypto.randomUUID();
  const budgetId = crypto.randomUUID();
  const goalId = crypto.randomUUID();
  const subId = crypto.randomUUID();
  const journalId = crypto.randomUUID();

  try {
    await db.insert(users).values({
      id: userId,
      uid: `uid-${userId.slice(0, 12)}`,
      displayName: 'Backup Drill User',
      email: `drill-${userId.slice(0, 8)}@truespend.local`,
      passwordHash: 'test-hash',
      role: 'member',
      status: 'active',
      payday: 25,
      salary: '16000',
      emergencyBuffer: '2000',
    } as any);

    await db.insert(wallets).values([
      { id: bankWalletId, userId, name: 'CIH Bank', type: 'Bank', accountSubtype: 'Checking', isMain: true, initialBalance: '1000', currency: 'MAD' },
      { id: cashWalletId, userId, name: 'Pocket Cash', type: 'Cash', accountSubtype: 'Cash', isMain: false, initialBalance: '300', currency: 'MAD' },
      { id: saveWalletId, userId, name: 'Emergency Vault', type: 'Savings', accountSubtype: 'Savings', isMain: false, initialBalance: '2000', currency: 'MAD' },
    ] as any);

    await db.insert(payrolls).values([
      { id: payroll1Id, userId, scheduledFor: new Date('2026-11-25T12:00:00.000Z'), amount: '16000', status: 'confirmed', walletId: bankWalletId },
      { id: payroll2Id, userId, scheduledFor: new Date('2026-12-25T12:00:00.000Z'), amount: '16000', status: 'expected', walletId: bankWalletId },
    ] as any);

    await db.insert(debts).values({
      id: debtId,
      userId,
      contactName: 'Youssef',
      type: 'Receivable',
      originalAmount: '250',
      remainingBalance: '250',
      status: 'Pending',
    } as any);

    await db.insert(transactions).values([
      {
        id: salaryTxId,
        userId,
        walletId: bankWalletId,
        payrollId: payroll1Id,
        type: 'Income',
        amount: '16000',
        category: '💼 Salary',
        sourceWallet: 'Bank',
        notes: 'November Salary',
        createdAt: new Date('2026-11-25T09:00:00.000Z'),
      },
      {
        id: diningTxId,
        userId,
        walletId: bankWalletId,
        type: 'Expense',
        amount: '600',
        category: '🍔 Dining & Takeaway',
        sourceWallet: 'Bank',
        notes: 'Group dinner',
        createdAt: new Date('2026-12-02T12:00:00.000Z'),
      },
      {
        id: transferTxId,
        userId,
        walletId: bankWalletId,
        destinationWalletId: saveWalletId,
        type: 'Transfer',
        amount: '2500',
        category: '🛟 Emergency & goals Fund',
        sourceWallet: 'Bank',
        notes: 'Monthly savings allocation',
        createdAt: new Date('2026-12-03T12:00:00.000Z'),
      },
    ] as any);

    await db.insert(splits).values({
      id: splitId,
      transactionId: diningTxId,
      linkedContactId: debtId,
      reimbursableAmount: '250',
    } as any);

    await db.insert(categoryBudgets).values({
      id: budgetId,
      userId,
      category: '🍔 Dining & Takeaway',
      year: 2026,
      month: 12,
      amount: '1500',
    } as any);

    await db.insert(goals).values({
      id: goalId,
      userId,
      name: 'Travel Fund',
      targetAmount: '10000',
      currentAmount: '2500',
      walletId: saveWalletId,
    } as any);

    await db.insert(subscriptions).values({
      id: subId,
      userId,
      name: 'Fiber Internet',
      amount: '249',
      billingCycle: 'monthly',
      nextBillingDate: new Date('2026-12-15T12:00:00.000Z'),
      category: '📱 Telecom & Subscriptions',
      status: 'active',
    } as any);

    await db.insert(journalEntries).values({
      id: journalId,
      userId,
      transactionId: diningTxId,
      entryType: 'standard',
      status: 'posted',
      currency: 'MAD',
      exchangeRateUsed: '1',
      memo: 'Group dinner posting',
    } as any);

    await db.insert(journalLines).values([
      {
        id: crypto.randomUUID(),
        journalEntryId: journalId,
        userId,
        walletId: bankWalletId,
        accountCode: '5100',
        accountName: 'Dining Expense',
        accountClass: 'expense',
        debitMad: '600.00',
        creditMad: '0.00',
        nativeAmount: '600.00',
        nativeCurrency: 'MAD',
      },
      {
        id: crypto.randomUUID(),
        journalEntryId: journalId,
        userId,
        walletId: bankWalletId,
        accountCode: '1100',
        accountName: 'CIH Bank',
        accountClass: 'asset',
        debitMad: '0.00',
        creditMad: '600.00',
        nativeAmount: '600.00',
        nativeCurrency: 'MAD',
      },
    ] as any);

    const snapshotNow = new Date('2026-12-10T12:00:00.000Z');
    const loadState = async () => {
      const [userWallets, userTxs, userPayrolls, userDebts, userBudgets, userLines] = await Promise.all([
        db.select().from(wallets).where(eq(wallets.userId, userId)),
        db.select().from(transactions).where(eq(transactions.userId, userId)),
        db.select().from(payrolls).where(eq(payrolls.userId, userId)),
        db.select().from(debts).where(eq(debts.userId, userId)),
        db.select().from(categoryBudgets).where(eq(categoryBudgets.userId, userId)),
        db.select().from(journalLines).where(eq(journalLines.userId, userId)),
      ]);
      const kpis = computeFinancialState({
        wallets: userWallets as any,
        transactions: userTxs as any,
        payrolls: userPayrolls as any,
        debts: userDebts as any,
        budgets: userBudgets as any,
        userSettings: { payday: 25, salary: 16000, emergencyBuffer: 2000 },
        now: snapshotNow,
      });
      return { userWallets, userTxs, userPayrolls, userDebts, userBudgets, userLines, kpis };
    };

    const before = await loadState();
    assert.equal(before.kpis.totalLiquidity, 18700); // 1000 + 300 + 2000 + 16000 - 600
    assert.equal(isJournalBalanced(before.userLines).balanced, true);

    // 1. Export SQL backup
    const backupSql = await settingsService.exportSqlDatabase(userId);
    assert.ok(backupSql.includes('-- TrueSpend Complete PostgreSQL Database Backup'));
    assert.ok(backupSql.includes('-- Checksum-SHA256:'));

    // 2. Validate preview
    const preview = await settingsService.validateBackupPreview(userId, backupSql);
    assert.equal(preview.valid, true);
    assert.equal(preview.checksumVerified, true);
    assert.equal(preview.orphanRecordsDetected, 0);
    assert.equal(preview.countsByTable.wallets, 3);
    assert.equal(preview.countsByTable.transactions, 3);
    assert.equal(preview.countsByTable.journal_lines, 2);

    // 3. Simulate destructive corruption / accidental wipe of user's financial data (FK-safe order)
    const pool = createPool();
    await pool.query(`DELETE FROM "journal_lines" WHERE "user_id" = $1`, [userId]);
    await pool.query(`DELETE FROM "journal_entries" WHERE "user_id" = $1`, [userId]);
    await pool.query(
      `DELETE FROM "splits" WHERE "transaction_id" IN (SELECT "id" FROM "transactions" WHERE "user_id" = $1)`,
      [userId]
    );
    await pool.query(`DELETE FROM "transactions" WHERE "user_id" = $1`, [userId]);
    await pool.query(`DELETE FROM "goals" WHERE "user_id" = $1`, [userId]);
    await pool.query(`DELETE FROM "subscriptions" WHERE "user_id" = $1`, [userId]);
    await pool.query(`DELETE FROM "payrolls" WHERE "user_id" = $1`, [userId]);
    await pool.query(`DELETE FROM "debts" WHERE "user_id" = $1`, [userId]);
    await pool.query(`DELETE FROM "wallets" WHERE "user_id" = $1`, [userId]);

    const corrupted = await loadState();
    assert.equal(corrupted.userWallets.length, 0);
    assert.equal(corrupted.userTxs.length, 0);

    // 4. Restore from backup SQL
    await settingsService.importSqlDatabase(userId, backupSql);

    // 5. Verify bit-for-bit financial parity after restore
    const after = await loadState();
    assert.equal(after.userWallets.length, before.userWallets.length);
    assert.equal(after.userTxs.length, before.userTxs.length);
    assert.equal(after.userPayrolls.length, before.userPayrolls.length);
    assert.equal(after.userDebts.length, before.userDebts.length);
    assert.equal(after.userBudgets.length, before.userBudgets.length);
    assert.equal(after.userLines.length, before.userLines.length);
    assert.equal(isJournalBalanced(after.userLines).balanced, true);

    assert.equal(after.kpis.totalLiquidity, before.kpis.totalLiquidity);
    assert.equal(after.kpis.safeToSpend, before.kpis.safeToSpend);
    assert.equal(after.kpis.monthlyExpenses, before.kpis.monthlyExpenses);
    assert.equal(after.kpis.monthlyIncome, before.kpis.monthlyIncome);
    assert.equal(after.kpis.dailyAllowance, before.kpis.dailyAllowance);
    assert.equal(after.kpis.bankBalance, before.kpis.bankBalance);
    assert.equal(after.kpis.cashOnHand, before.kpis.cashOnHand);
  } finally {
    await closeDatabase();
  }
});
