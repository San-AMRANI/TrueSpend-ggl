# ADR-003: Database Schema Migration Authority & Ledger Policy

- **Status**: Accepted (Implemented in Phase 1; Drizzle SQL transition scheduled for Phase 4)
- **Date**: 2026-12-22

## Context

Previously, `src/db/index.ts` tracked schema readiness with a single integer row in `_truespend_schema_meta` without a checksum or migration history ledger. While required statements threw on error, there was no persisted failure audit trail, no checksum verification against DDL drift, and no automated PGlite migration lifecycle test suite.

## Decision

1. **Explicit `schema_migrations` Ledger**: Persist `version`, SHA-256 `checksum` of required DDL, `description`, `status` (`running` | `applied` | `failed`), `statements_total`, `statements_applied`, `optional_warnings_count`, `failed_label`, `error_message`, `metadata_json`, and `applied_at`.
2. **Strict Failure Isolation**: Required DDL (`!optional`) runs sequentially. Any failure records `status = 'failed'` + `failed_label` in `schema_migrations`, NEVER advances `_truespend_schema_meta`, resets `_schemaReadyPromise`, and throws loudly. Optional DDL (`optional: true`) runs in chunks and logs non-fatal notices into metadata.
3. **Dual-Engine Support**: Every migration must pass against both PostgreSQL and embedded PGlite (`tests/migrationAndBackupRecovery.test.ts`).
4. **Phase 4 Convergence**: Transition new schema additions to versioned Drizzle SQL migration files while preserving `schema_migrations` as the canonical ledger.

## Consequences

- Corrupted or partial migrations can never silently mark a database as up-to-date.
- Failed runs leave a clear diagnostic record and recover cleanly once fixed.
