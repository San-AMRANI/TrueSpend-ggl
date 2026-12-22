# TrueSpend API Contract & Security Policy

## 1. Backward Compatibility Guarantee

- Existing `/api/*` request shapes, response payloads, status codes, and auth semantics remain strictly backward-compatible for both web and Capacitor Android clients during modernization.
- Additive fields may be introduced without version bumps; breaking changes require a versioned route or coordinated client/server rollout.

## 2. Authentication, Session & Tenant Isolation Invariants (`src/middleware/auth.ts`)

1. **Token & Active Session Verification**: Every protected `/api/*` route uses `requireAuth`, which verifies JWT signature, `tokenType === 'access'`, and active non-revoked session row in `auth_sessions`. Auth caches are bypassed on all mutating (`POST`/`PUT`/`PATCH`/`DELETE`) and identity routes.
2. **Email Verification & Account Status Gate**: Unverified, suspended, deleted, or deletion-pending accounts are blocked from financial workspace routes (only explicit pre-verification paths such as `/api/auth/me`, `/api/auth/logout`, `/api/auth/verify-email`, and `/api/profile/delete-account` are allowed).
3. **Strict Tenant Isolation**: `req.userId` is always derived exclusively from the authenticated session (`authenticatedUser.id`). Client-supplied `userId` parameters are never trusted; every repository query filters by `eq(table.userId, userId)`.
4. **RBAC vs. Experience Tier Separation**:
   - Role permissions (`canWriteTransactions`, `canManageWallets`, `canManageBudgets`, `canAccessInvestments`, `canExportData`, `requireUserManager`) govern authorization.
   - Experience tiers (`basic` vs `advanced`) govern feature availability via `requireFeature(featureKey)` and never restrict core account safety.
5. **CSRF & CORS Protection**:
   - Cookie-authenticated endpoints enforce `requireTrustedOriginForCookieAuth` against `isOriginAllowed` and same-host `Origin`/`Referer` checks.
   - Global CORS uses an explicit origin allowlist (`server.ts`) — never wildcard `*` on authenticated routes.

## 3. Input Validation & Canonical Error Contract (Phase 3 Standard)

- All new and refactored endpoints use structured request schemas (e.g. Zod) at the route/controller boundary before calling services.
- Every error response uses a clean, sanitized JSON envelope (`{ error: string, code: string, details?: unknown }`) with appropriate HTTP status codes (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `503`), never leaking stack traces, raw SQL errors, or secrets.
- `GET /api/health` returns only sanitized readiness fields (`{ status: 'ok', database: 'ready', schemaVersion }`).

## 4. Idempotency & Auditability

- Financial mutation endpoints (transactions, payroll confirmations, cycle closeouts, journal postings, notification deliveries) enforce idempotency via unique DB indexes (`transactions_user_idempotency_key_unique`, `journal_entries_user_idempotency_unique`, `cycle_closeout_runs_user_type_key_unique`, `notification_deliveries_user_type_scheduled_unique`).
- Security-sensitive operations log audit entries into `account_security_events` and `user_audit_logs`.
