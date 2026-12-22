# ADR-005: API Request Validation & Canonical Error Contract

- **Status**: Accepted (Policy locked in Phase 1; endpoint rollout in Phase 3)
- **Date**: 2026-12-22

## Context

Controllers across `server/controllers/` currently mix manual inline field checks with service-level validation, producing slightly varied HTTP 400/422 error payloads across endpoints.

## Decision

1. **Schema-First Boundary Validation**: New and refactored routes validate `req.body`, `req.query`, and `req.params` at the HTTP boundary using declarative schemas (Zod) before invoking services.
2. **Canonical Error Envelope**: All API errors return:
   ```json
   {
     "error": "Human-readable safe message",
     "code": "MACHINE_READABLE_ERROR_CODE",
     "details": {}
   }
   ```
   Stack traces, SQL internals, and environment metadata are NEVER sent to clients.
3. **Backward Compatibility**: Existing `error` string and `code` properties remain preserved so current web and Android clients continue functioning without breaking changes.

## Consequences

- Uniform client error handling, predictable validation failures, and simpler OpenAPI contract generation in Phase 3.
