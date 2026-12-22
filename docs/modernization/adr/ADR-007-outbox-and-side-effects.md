# ADR-007: Domain Event Outbox & Side-Effect Isolation Policy

- **Status**: Accepted (Schema table present; worker rollout in Phase 4)
- **Date**: 2026-12-22

## Context

Financial mutations can trigger non-transactional side effects such as push notifications, transactional emails, financial rules evaluation, position snapshot refreshes, and Android widget cache updates. Executing external I/O inline inside mutation requests risks slow responses, partial failures, or duplicate alerts on retry.

## Decision

1. **Transactional Outbox (`domain_event_outbox`)**: Financial mutations write domain events (`event_type`, `aggregate_id`, `payload_json`, `status = 'pending'`) inside the same database transaction as the financial record.
2. **Idempotent Asynchronous Processing**: Background consumers process pending outbox rows with bounded retry counts (`attempts`, `last_error`), idempotency keys (e.g., `notification_deliveries`, `financial_rule_logs`), and dead-letter visibility without blocking user-facing API latency.
3. **Strict Isolation**: Outbox failures never roll back already-committed financial ledger entries and never leak cross-tenant event payloads.

## Consequences

- Fast, resilient financial write endpoints even when external email, push, or AI providers experience latency or transient downtime.
