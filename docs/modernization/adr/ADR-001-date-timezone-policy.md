# ADR-001: Date, Calendar-Day Payday Boundary & Timezone Policy

- **Status**: Accepted (Locked at Milestone 1 / commit `f64519d`)
- **Date**: 2026-12-22

## Context

TrueSpend computes monthly budgets, Safe-to-Spend, Daily Allowance, Analytics 4-Pillar ledgers, and Cycle Retrospectives across custom payroll cycles (e.g., 25th of month to 24th of next month). Earlier experiments that anchored period boundaries to midday `confirmedAt` timestamps caused manual date-picker entries (`T12:00:00Z`) logged on payday to leak backward into the closing cycle, inflating outflows and breaking liquidity chaining.

## Decision

1. **Canonical Payday Boundary**: `effectivePayrollBoundary(payroll)` is strictly `startOfDay(payroll.scheduledFor)` (`00:00:00.000`).
2. **Half-Open Calendar-Day Periods**: Each period runs from `startOfDay(startPayroll.scheduledFor)` through `endOfPreviousDay(endPayroll.scheduledFor)` (`23:59:59.999` on the day before the next payday). Membership MUST use `isInPeriodBounds(tx.createdAt, bounds)` — never inclusive `YYYY-MM-DD` string ranges.
3. **Closeout Sweeps vs. New-Cycle Entries**: Pre-deposit closeout sweeps are dated on the evening prior to payday (closing cycle); payday morning expenses, noon UTC date-picker entries, and cash-recovery transfers land cleanly in the new cycle.
4. **Month-End Clamping**: Projected paydays clamp `desiredDay` to `daysInTargetMonth` (30-day months, Feb 28 non-leap, Feb 29 leap year).
5. **Collision Prevention**: Same-day payroll collisions, duplicate-month payrolls, and sub-hour boundary inversions are rejected at creation/update via `checkPayrollDateBoundaryConflict`.
6. **Default Timezone**: `Africa/Casablanca` is the default user timezone; all date-boundary helpers are regression-tested in `tests/paydayTimezoneMatrix.test.ts`.

## Consequences

- Zero double-counted or dropped transactions across period boundaries.
- Historical Cash Flow and Financial Periods Ledger remain 100% reconciled (`opening + netCashflowSaved === closing`).
