# TrueSpend 2.0 Test Strategy

## 1. Test Pyramid & Executed Suites (`package.json`)

Every PR and push to `main` or `modernization/**` executes the full verification gate in `.github/workflows/ci.yml`:

| Gate | Script | Scope |
| --- | --- | --- |
| Type Safety | `npm run lint` | `tsc --noEmit` across client, shared domain, and Express server |
| Financial Domain & Regression | `npm run test:financial` | `financialEngine`, `coreFinancialInvariants`, `financialPeriodsReconciliation`, `paydayTimezoneMatrix`, `moneyArithmeticContract`, `cycleCloseout`, `predictiveEngine`, `projectBudgetsAndCategories`, `loanDisbursement`, `medicalInsurance`, `wishlistEngine/Service`, `stock/binance/p2p/holdings` investment engines, `receiptExtraction`, `subscriptionPeriodAndCalendar`, `frontendAuditContracts` |
| Security & Auth | `npm run test:security` | `securityIsolationAndAuth`, `entitlementsAndOnboarding`, `securityAndIntegrityFixes`, `onboardingPeriod` |
| Platform, AI & Android | `npm run test:platform` | `liveVoiceContract`, `aiContextAndCapabilities`, `emailServiceDelivery`, `analyticsCharts`, `partialLoadingAndBootstrap`, `settingsNav`, `mesmTtsAndVoiceSettings`, `chatJsonParser`, `bankNotificationRules`, `bankNotificationParser`, `androidWidgets` |
| Database Migrations & Recovery | `npm run test:migrations` | `migrationAndBackupRecovery` (PGlite clean init, checksum ledger, idempotent fast path, legacy upgrade, required-DDL failure isolation, optional-DDL warning isolation, multi-table SQL backup export/validate/restore drill) |
| Production Bundle | `npm run build` | `vite build` + `esbuild server.ts -> dist/server.cjs` |

## 2. Mandatory Regression Rules

1. **Pure Logic First**: Financial math, payday boundaries, FX conversions, and parsing rules live in pure modules (`src/lib/*`) with deterministic `node:test` + `tsx` suites that run in milliseconds with explicit `now` clocks (never flaky wall-clock dependencies).
2. **Real PostgreSQL Semantics via PGlite**: Schema migrations, backup/restore integrity, and future posting-engine atomicity tests execute against in-memory PGlite (`NODE_ENV=test`) so SQL constraints, foreign keys, and transactions are genuinely verified.
3. **Zero Silent Test Omissions**: Any new `tests/*.test.ts` file MUST be wired into one of `test:financial`, `test:security`, `test:platform`, or `test:migrations` in `package.json` so CI always runs it.
4. **UI & Browser Verification**: Visual/routing slices (Phase 2+) additionally verify live DOM state, console cleanliness, and critical journeys in headless Chromium before completion.
