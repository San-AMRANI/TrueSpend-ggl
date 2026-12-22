# ADR-008: Merchant Identity Resolution & Non-Destructive Analytics

- **Status**: Accepted (Milestone 5)
- **Scope**: `src/features/merchants/domain/merchantAnalytics.ts`, `server/routes/merchantRoutes.ts`, `src/components/dashboard/MerchantDetailPanel.tsx`

## Context
Raw bank statements, card descriptors, and manual memos contain store numbers, POS prefixes, city suffixes, and inconsistent capitalization (`POS CARREFOUR #042 RABAT`, `Carrefour Market`), fragmenting spending visibility across duplicate names.

## Decision
1. **Non-Destructive Normalization**: Raw `transactions.notes` are never mutated or overwritten. Canonical merchant identities are derived deterministically via `resolveMerchantIdentity` (`MERCHANT_NORMALIZER_VERSION = '2.0.0'`).
2. **User-Confirmed Priority**: Confirmed user alias rules stored in `counterparties` (scoped strictly by `userId`) take precedence over heuristic normalization.
3. **Accounting Separation**: Internal transfers and loan/debt movements are excluded from merchant spending analytics; gross outflow vs. reimbursements/refunds vs. net spend are tracked separately.
4. **Explainable & Neutral Signals**: Recurring cadence detection requires observed regular intervals, and statistical anomalies require at least 3 baseline transactions and use neutral language (never claiming fraud).

## Consequences
- Users can merge raw descriptors into canonical merchants without losing historical audit evidence.
- Merchant analytics live inside the existing Analytics workspace (`Merchants & Spikes`) rather than adding navigation bloat.
