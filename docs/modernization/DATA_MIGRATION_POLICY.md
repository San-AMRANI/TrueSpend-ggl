# TrueSpend Data Migration & Backup Policy

## 1. Migration Execution Authority (`src/db/index.ts`)

1. **Migration Ledger (`schema_migrations`)**: Every schema initialization/upgrade records `version`, deterministic SHA-256 `checksum` over required DDL statements, `description`, `status` (`running` | `applied` | `failed`), `statements_total`, `statements_applied`, `optional_warnings_count`, `failed_label`, `error_message`, `metadata_json`, and `applied_at`.
2. **Strict Required vs. Optional DDL Separation**:
   - **Required DDL (`!optional`)**: Enums, tables, primary/foreign keys, required columns, and required unique constraints run sequentially. If **any** required statement fails, `schema_migrations` records `status = 'failed'` + `failed_label`, `_truespend_schema_meta.schema_version` is **NOT** advanced, `_schemaReadyPromise` resets, and boot fails loudly so operators/CI see the failure immediately.
   - **Optional DDL (`optional: true`)**: Performance indexes and non-breaking legacy guards run in chunks after required DDL. Notices are logged and recorded in `metadata_json` without blocking boot.
3. **Dual-Engine Parity**: Every migration statement MUST succeed cleanly on both PostgreSQL (Neon/external) and embedded PGlite (`memory://` and local disk).
4. **Forward-Only Path to Phase 4**: Starting in Phase 4, new schema changes will transition to versioned Drizzle SQL migration files with explicit pre-flight checks, keeping `schema_migrations` as the canonical ledger.

## 2. Zero-Data-Loss Rules

- Never drop columns, tables, or enum values in a single release without an expand-and-contract window.
- Every new non-null column on an existing table MUST provide a safe default or a two-step nullable + backfill migration.
- Never silently rewrite historical transaction amounts, dates, or locked FX rates during a schema migration.

## 3. Backup & Restore Verification Policy

- User-scoped SQL backups (`SettingsService.exportSqlDatabase`) emit dependency-ordered `INSERT` statements wrapped in `BEGIN; ... COMMIT;` with a SHA-256 checksum header and row-count manifest.
- `SettingsService.validateBackupPreview` and `importSqlDatabase` strictly reject backups containing foreign-user rows, invalid checksums, or unclosed/unrecognized SQL statements.
- Every CI run executes the PGlite migration lifecycle & backup/restore drill (`npm run test:migrations`) verifying bit-for-bit preservation of wallets, transactions, payrolls, debts, splits, journals, and live KPIs.
- **Phase 4 Backlog**: Expand `SettingsService.restoreOrder` (currently 27 tables) to cover newer tables (`cycle_automation_settings`, `cycle_closeout_runs`, `wishlist_bundles`, `wishlist_items`, `statement_import_batches`, `statement_import_rows`, `financial_review_items`, `financial_rule_logs`, `investment_funding_receipts`).
