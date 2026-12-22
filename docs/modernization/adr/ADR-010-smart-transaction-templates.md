# ADR-010: Smart Transaction Templates & Safe Prefill Workflow

- **Status**: Accepted (Milestone 5)
- **Scope**: `src/features/templates/domain/transactionTemplates.ts`, `server/routes/transactionTemplateRoutes.ts`, `src/db/schema.ts` (`transaction_templates`), `src/components/TransactionForm.tsx`

## Context
Users frequently re-enter routine expenses, transfers, and recurring purchases. Speeding up logging must never bypass validation, double-entry journal integrity, or user confirmation.

## Decision
1. **Dedicated User-Scoped Table**: Smart templates are stored in `transaction_templates` (additive migration `2026122202`), strictly separate from onboarding `template_applications`.
2. **Prefill & Confirm Only**: Applying a template populates `TransactionForm` and never auto-posts (`autoPostAllowed: false`). Every save goes through the standard `/api/transactions` flow.
3. **Wallet Revalidation & Idempotency**: `resolveTemplateForForm` verifies saved wallets against the user's active wallets; if a referenced wallet was deleted, the UI warns the user (`walletNeedsSelection: true`) instead of posting to a missing wallet. Each template application generates a fresh unique `idempotencyKey`.
4. **Non-Destructive Lifecycle**: Deleting or editing a template never modifies previously posted transactions. Usage counters (`usageCount`, `lastUsedAt`) increment only after transaction creation succeeds.
5. **Conservative Pattern Suggestions**: Repeated-pattern suggestions require at least 3 matching non-transfer/non-debt transactions and exclude already-templated or dismissed patterns.

## Consequences
- Faster repeat entry inside `TransactionForm` with zero risk of silent auto-posting or duplicate entries.
