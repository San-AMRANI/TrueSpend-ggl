# ADR-002: Decimal Arithmetic, Currency Precision & Rounding Policy

- **Status**: Accepted
- **Date**: 2026-12-22

## Context

Personal finance ledgers, multi-currency FX conversions, fractional equity/crypto shares, and double-entry journals suffer from binary IEEE-754 floating-point drift (e.g., `0.1 + 0.2 = 0.30000000000000004`, centime variance across repeated transfers). PostgreSQL stores monetary columns as `numeric`/`decimal`, but JavaScript calculations previously relied on raw `parseFloat` and `Math.round(x * 100) / 100`.

## Decision

1. **Canonical Money Module**: Introduce `src/lib/money.ts` using scaled-integer `BigInt` minor-unit arithmetic for exact addition, subtraction, summation, multiplication, division, rounding, FX conversion, and journal balancing.
2. **Currency Precision Registry**: `MAD`, `USD`, `EUR`, `GBP`, `CAD`, `CHF`, `AED`, `SAR` = `2` decimals; `JPY`, `KRW` = `0`; `USDT`, `USDC` = `6`; `BTC`, `ETH` = `8` (default `2`).
3. **Rounding Policy**: Deterministic `half-up` (`1.005 -> 1.01`) is the default for user-facing monetary totals and DB persistence (`toDbNumericString`), with `half-even` (banker's rounding) supported explicitly where needed.
4. **FX Provenance**: Multi-currency postings convert via `convertMoneyWithFx`, locking `fxRateUsed`, `fxSource`, and `fxEffectiveDate` at posting time.
5. **Double-Entry Balance Gate**: Every journal entry must satisfy `isJournalBalanced(lines, 'MAD').balanced === true` (`0` centime variance).

## Consequences

- Zero floating-point drift on balances, transfers, splits, and journal entries (verified in `tests/moneyArithmeticContract.test.ts`).
- Existing API payloads remain backward-compatible while new/refactored engines progressively adopt `src/lib/money.ts`.
