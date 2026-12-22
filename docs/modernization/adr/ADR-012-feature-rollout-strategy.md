# ADR-012: Feature Rollout & Release Verification Strategy

- **Status**: Accepted (Milestone 5)

## Context
TrueSpend 2.0 introduces foundational financial invariants alongside flagship capabilities while preserving 18 existing workspaces, 12 themes, double-entry journals, and clean calendar-day payday cycle calculations (`f64519d`).

## Decision
1. **Additive Schema Evolution**: Database changes use idempotent `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` migrations tracked in `schema_migrations` with SHA-256 checksums (`CURRENT_SCHEMA_VERSION = 2026122202`).
2. **Zero Top-Level Nav Bloat**: Flagship capabilities embed cleanly into existing surfaces (`AnalyticsTab` -> Merchants, `PredictiveForecastTab` -> By Wallet, `TransactionForm` -> Quick Templates) gated by existing feature entitlements (`analytics`, `forecast`).
3. **Release Gate**: Every milestone passes 4 automated suites (`test:finance`, `test:migrations`, `test:platform`, `test:smoke`), TypeScript compilation (`tsc --noEmit`), Vite production build, and live headless Chromium desktop + mobile inspection.

## Consequences
- Safe, incremental rollout with verifiable backward compatibility and clean rollback boundaries.
