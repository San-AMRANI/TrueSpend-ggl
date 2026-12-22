# ADR-011: Product Analytics & Privacy Mode Governance

- **Status**: Accepted (Milestone 5)

## Context
TrueSpend handles sensitive personal finance records, balances, and counterparty descriptions. Introducing product metrics or diagnostics must never leak financial amounts, notes, or PII.

## Decision
1. **Zero-PII Telemetry**: Operational diagnostics and error responses strip raw SQL, stack traces, balances, notes, and user tokens (aligned with `server/utils/apiContract.ts`).
2. **Privacy Mode Preservation**: All existing and flagship UI modules respect Privacy Mode, Basic/Advanced entitlements, and RBAC guards without exposing restricted financial data.
3. **Local-First Domain Calculations**: Merchant analytics, wallet forecasts, and template pattern detection run strictly on the authenticated user's own scoped dataset—never across tenants.

## Consequences
- Strong confidentiality guarantees across client views, server logs, and API error contracts.
