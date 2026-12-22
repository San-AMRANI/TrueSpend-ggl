# TrueSpend Baseline Health Report

- **Target Repository**: `San-AMRANI/TrueSpend-ggl` (`main`)
- **Baseline Commit**: `f64519d075a1e7beadd6e60f37dc9f47fa67cb7c`
- **Report Date**: 2026-12-22

---

## 1. Verified Runtime & Tooling Versions

| Tool | Version |
| --- | --- |
| Node.js | `v22.24.0` |
| npm | `10.9.9` |
| TypeScript (`tsc`) | `5.8.3` |
| Embedded Test DB | `@electric-sql/pglite` `^0.5.16` |
| Web Bundler | Vite + esbuild (`dist/server.cjs`) |

---

## 2. Pre-Change Baseline Verification (Before Milestone 1 Additions)

All commands were actually executed in the workspace on commit `f64519d` before adding Milestone 1 tests:

| Check | Command | Exit Code | Duration | Result |
| --- | --- | --- | --- | --- |
| TypeScript Type-Check | `npm run lint` | `0` | 29.4 s | Clean, 0 errors |
| Financial Test Suite | `npm run test:financial` | `0` | 21.4 s | 66/66 passed |
| Security & Auth Suite | `npm run test:security` | `0` | 11.4 s | 12/12 passed |
| Platform & Android Suite | `npm run test:platform` | `0` | 11.4 s | 79/79 passed |
| Unwired Period Reconciliation Test | `npx tsx --test tests/financialPeriodsReconciliation.test.ts` | `0` | 2.5 s | 6/6 passed |
| Unwired Medical Insurance Test | `npx tsx --test tests/medicalInsurance.test.ts` | `0` | 2.5 s | 10/10 passed |
| Production Build | `npm run build` | `0` | 2.6 s | Clean client + `dist/server.cjs` bundle |
| Android Debug APK | `npm run android:apk:debug` | Skipped | — | Android SDK / Gradle toolchain is not installed in the Linux web container; covered by `.github/workflows/android-release.yml` on GitHub runners |

---

## 3. Milestone 1 (Foundation Lock) Additions & Verification

1. **PR CI Pipeline Added**: `.github/workflows/ci.yml` executes `npm ci`, `npm run lint`, `npm run test:financial`, `npm run test:security`, `npm run test:platform`, `npm run test:migrations`, and `npm run build` on pull requests and `main`/`modernization/**` pushes (strictly separate from `android-release.yml`).
2. **Test Coverage Gaps Closed**:
   - Wired previously unwired `tests/financialPeriodsReconciliation.test.ts` (6 tests) and `tests/medicalInsurance.test.ts` (10 tests) into `npm run test:financial`.
   - Added `tests/moneyArithmeticContract.test.ts` (6 tests) validating `src/lib/money.ts` decimal-safe BigInt arithmetic, half-up/half-even rounding, fractional shares, large MAD balances, FX provenance, and double-entry journal balancing.
   - Added `tests/paydayTimezoneMatrix.test.ts` (8 tests) locking clean calendar-day payday boundaries, Morocco `Africa/Casablanca` midnight, noon UTC date-picker entries, month-end 29/30/31 clamping, leap year Feb 29, Jan 1 rollover, early/late confirmation, duplicate/same-day collision rejection, projected payroll non-fabrication, closing sweep + recovery attribution, and multi-cycle liquidity chaining.
   - Added `tests/migrationAndBackupRecovery.test.ts` (4 PGlite integration tests) verifying clean DB init, `schema_migrations` SHA-256 ledger + idempotent fast path, upgrade from a legacy pre-ledger schema fixture, required-DDL failure isolation (schema version never advances on error, recovers cleanly on retry), optional-DDL warning isolation, and a realistic multi-table backup export + SHA-256 checksum validation + destructive wipe + full restore drill.
3. **Backup & Restore Drill Outcome**:
   - Executed via `npm run test:migrations` against in-memory PGlite (`tests/migrationAndBackupRecovery.test.ts`).
   - Seeded multi-table dataset: user profile, 3 wallets (Checking, Cash, Savings), 2 payrolls, 3 transactions (Salary income, split dining expense, savings transfer), debt receivable + split, category budget, goal, subscription, and balanced double-entry journal entry + 2 journal lines.
   - Exported SQL backup (`SettingsService.exportSqlDatabase`), verified preview (`valid: true`, `checksumVerified: true`, `orphanRecordsDetected: 0`), wiped user financial tables, restored via `SettingsService.importSqlDatabase`, and verified bit-for-bit parity on row counts, journal debit/credit balance, `totalLiquidity` (`18,700 MAD`), `safeToSpend`, `monthlyExpenses`, `monthlyIncome`, `dailyAllowance`, `bankBalance`, and `cashOnHand`.

---

## 4. Known Baseline Gaps Tracked for Upcoming Phases

| Finding | Severity | Target Phase | Notes |
| --- | --- | --- | --- |
| `SettingsService.restoreOrder` covers 27 of 52 tables | Medium | Phase 4 | Newer feature tables (`cycle_automation_settings`, `cycle_closeout_runs`, `wishlist_bundles`, `wishlist_items`, `statement_import_batches`, `statement_import_rows`, `financial_review_items`, `financial_rule_logs`, `investment_funding_receipts`) should be added to backup export/restore with FK ordering and parity drills. |
| `Financial_Calculation_Contract.md` Daily Allowance formula had drifted from `financialEngine.ts` | Resolved | Phase 1 (Done) | Reconciled in `Financial_Calculation_Contract.md` and `docs/modernization/FINANCIAL_CALCULATION_SPEC.md`. |
| Runtime DDL remains inline in `src/db/index.ts` alongside Drizzle schema | High | Phase 4 | Phase 1 added a `schema_migrations` ledger, SHA-256 checksums, and strict required-DDL failure gating; Phase 4 will transition to forward-only versioned Drizzle SQL migration files. |
| Multiple transaction write paths (direct CRUD, payroll confirm, debt settle, wishlist buy, cycle closeout, stock orders) | High | Phase 3 | Will converge behind a single `TransactionPostingService` (ADR-006). |
| Frontend `src/App.tsx` owns monolithic state, tab routing, and polling | High | Phase 2 | Next slice (Slice A) introduces React Router + TanStack Query incremental shell. |
