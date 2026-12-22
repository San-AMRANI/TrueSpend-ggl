# ADR-009: Wallet-by-Wallet Cash Forecasting Semantics

- **Status**: Accepted (Milestone 5)
- **Scope**: `src/features/forecasting/domain/walletForecastEngine.ts`, `server/routes/walletForecastRoutes.ts`, `src/components/dashboard/WalletForecastPanel.tsx`

## Context
A single consolidated cash total can mask an imminent shortfall in a specific checking or cash wallet even when total net worth or savings reserves look healthy.

## Decision
1. **Strict Account Isolation**: Every wallet projects its own opening balance, scheduled inflows/outflows, lowest balance date, and shortfall warning. Cash wallets never silently auto-refill from Bank wallets.
2. **Canonical Taxonomy Reuse**: Account classification (`Liquid Asset`, `Reserve Asset`, `Growth Asset`, `Credit Liability`) is sourced exclusively from `src/lib/accountTaxonomy.ts`.
3. **Net-Zero Transfer Cancellation**: Planned transfers reduce the source wallet and increase the destination wallet by equal MAD, canceling to exactly `0.00` across consolidated spendable liquid cash.
4. **Liability Integrity**: Credit card purchases increase credit liability (not available cash), and transfers from a liquid wallet to a credit card reduce both liquid cash and credit liability without double-counting.
5. **No Silent Drops & Scenario Safety**: Scheduled items missing an active wallet are surfaced explicitly in `unassignedEvents`. Scenario toggles (`expected`, `conservative`, `optimistic`) are read-only projections that never mutate ledger balances and never fabricate nonexistent income.

## Consequences
- Users see per-wallet shortfall dates alongside consolidated spendable liquid cash, protected reserves, and credit liabilities inside `PredictiveForecastTab`.
