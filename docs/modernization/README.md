# TrueSpend 2.0 Modernization Hub

This directory is the canonical engineering record for the **TrueSpend 2.0** modernization program, beginning from verified `main` baseline commit `f64519d075a1e7beadd6e60f37dc9f47fa67cb7c` (`fix(periods): restore clean calendar-day payday boundaries matching f3f779db`).

## Milestone Status

| Milestone | Scope | Status | Gate Evidence |
| --- | --- | --- | --- |
| **Milestone 1: Foundation Lock** | Phases 0 & 1 (Inventory, Baseline Health, PR CI, Financial Spec, Payday/TZ Matrix, Money Precision Contract, Migration Ledger & Backup/Restore Drill, Policy Docs & ADRs 001–007) | **Complete** | `npm run lint`, `npm test` (including `test:migrations`), `npm run build`, `.github/workflows/ci.yml` |
| **Milestone 2: Frontend Architecture Unlock** | Phase 2 (3-zone `AppShell` + `AppProviders`, URL `?tab=` sync, `App.tsx` slimmed 805→35 lines, `useDashboardData` decomposed into 6 feature action hooks, pure `transactionRules`, shared money/date formatting standards) | **Complete** | `npm run lint`, `npm test` (incl. `phase2ArchitectureContracts.test.ts`), `npm run build`, live Chromium desktop & mobile check |
| **Milestone 3: Design System & Application Experience** | Phase 3 (Consolidated light/dark semantic & chart tokens across all 12 themes, `StatusBadge`, `StatePanel`, `ChartFrame`, focus-trapped/Escape `MotionModal`, privacy-mode ARIA labels, searchable `MobileNavDrawer`, `#main-content` skip landmark, `TransactionForm` double-submit & Escape guards) | **Complete** | `npm run lint`, `npm test` (incl. `phase3DesignSystemContracts.test.ts`), `npm run build`, live Chromium desktop & mobile check |
| **Milestone 4: Feature Refinement & Unified Capture** | Phases 4 & 5 (Pure `reviewLifecycle` state machine, field-level confidence & preview-gated safe bulk approve, deterministic idempotency & duplicate scoring, Phase 4 cohesion invariants for goal double-count/obligation dedup/freshness/Safe-to-Spend, ADR-005 canonical API validation & error contract, ADR-006 minor-unit journal check & review tenant ownership, global shell Review Inbox indicator) | **Complete** | `npm run lint`, `npm test` (incl. `phase4And5CohesionCaptureContracts.test.ts`), `npm run build`, live Chromium desktop & mobile check |
| **Milestone 5: TrueSpend 2.0 Flagship & Release** | Phases 6–11 (Merchant Intelligence with non-destructive canonical resolution/anomalies/recurring cadence, Wallet-by-Wallet Cash Forecasting with transfer cancellation & shortfall dates, Smart Transaction Templates with `transaction_templates` migration `2026122202`, wallet revalidation & pattern suggestions, ADRs 008–012 & Release Gate) | **Complete** | `npm run lint`, `npm test` (incl. `phase6To8FlagshipContracts.test.ts` & `test:migrations`), `npm run build`, live Chromium desktop & mobile check |

## Core Documentation Index

- [Feature & Dependency Inventory](./FEATURE_AND_DEPENDENCY_INVENTORY.md)
- [Baseline Health Report](./BASELINE_HEALTH_REPORT.md)
- [Critical User Journeys (20 Journeys)](./CRITICAL_USER_JOURNEYS.md)
- [Financial Calculation Specification](./FINANCIAL_CALCULATION_SPEC.md)
- [Data Migration & Backup Policy](./DATA_MIGRATION_POLICY.md)
- [API Contract & Security Policy](./API_CONTRACT_POLICY.md)
- [Test Strategy](./TEST_STRATEGY.md)

## Architecture Decision Records (ADRs)

- [ADR-001: Date, Calendar-Day Payday Boundary & Timezone Policy](./adr/ADR-001-date-timezone-policy.md)
- [ADR-002: Decimal Arithmetic, Currency Precision & Rounding Policy](./adr/ADR-002-decimal-arithmetic-and-rounding.md)
- [ADR-003: Database Schema Migration Authority & Ledger Policy](./adr/ADR-003-migration-authority-and-ledger.md)
- [ADR-004: Frontend Routing, Server State & Domain Boundary Policy](./adr/ADR-004-frontend-domain-boundaries.md)
- [ADR-005: API Request Validation & Canonical Error Contract](./adr/ADR-005-api-validation-and-error-contract.md)
- [ADR-006: Single Transaction Posting Authority & Idempotency](./adr/ADR-006-single-transaction-posting-authority.md)
- [ADR-007: Domain Event Outbox & Side-Effect Isolation Policy](./adr/ADR-007-outbox-and-side-effects.md)
- [ADR-008: Merchant Identity Resolution & Non-Destructive Analytics](./adr/ADR-008-merchant-identity-resolution.md)
- [ADR-009: Wallet-by-Wallet Cash Forecasting Semantics](./adr/ADR-009-wallet-forecast-semantics.md)
- [ADR-010: Smart Transaction Templates & Safe Prefill Workflow](./adr/ADR-010-smart-transaction-templates.md)
- [ADR-011: Product Analytics & Privacy Mode Governance](./adr/ADR-011-product-analytics-privacy.md)
- [ADR-012: Feature Rollout & Release Verification Strategy](./adr/ADR-012-feature-rollout-strategy.md)

## Non-Negotiable Guardrails

1. **Preserve every existing capability**: all 18 workspaces, 12 themes, double-entry journals, Spex AI/Live Voice, Android widgets/bank capture, and clean calendar-day payday boundaries (`f64519d`) remain intact.
2. **Never skip prerequisites**: Phases 6–8 flagship features remain gated behind the Foundation Lock, Frontend Unlock, and Posting Engine milestones.
3. **Verify against real execution**: Every health claim, test result, and migration/restore verification must come from actually executed commands.
