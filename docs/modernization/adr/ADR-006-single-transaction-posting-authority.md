# ADR-006: Single Transaction Posting Authority & Idempotency

- **Status**: Accepted (Policy locked in Phase 1; service convergence in Phase 3)
- **Date**: 2026-12-22

## Context

Transactions are currently created across multiple services: `TransactionService` (manual CRUD), `PayrollService` (salary confirmation), `DebtService` (settlements), `CycleCloseoutService` (sweeps & cash recovery), `WishlistService` (1-tap buy), `InvestmentService` (order funding), and `AiActionGateway` (approved Spex actions). Duplicated posting logic increases risk of inconsistent FX locking, missing journal entries, or partial failures.

## Decision

1. **Single Posting Authority**: In Phase 3, converge all financial transaction writes through a unified `TransactionPostingService` running inside a single DB transaction.
2. **Atomic Posting Invariants**: Every posted transaction atomically:
   - Enforces tenant ownership (`userId`) on source/destination wallets, contexts, payrolls, and debts;
   - Deduplicates retries via `(user_id, idempotency_key)`;
   - Locks native currency, MAD converted amount (via `src/lib/money.ts`), FX rate, and `fxSource`;
   - Posts a balanced double-entry journal (`isJournalBalanced(lines).balanced === true`);
   - Enqueues downstream side effects into `domain_event_outbox` instead of blocking the DB transaction on external network I/O.

## Consequences

- Eliminates ledger/journal divergence across all write channels (web, Android offline outbox, bank capture, Spex AI, cycle closeout).
