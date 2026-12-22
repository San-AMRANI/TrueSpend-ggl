# TrueSpend Financial Calculation Specification

This document is the authoritative mathematical contract for TrueSpend 2.0, reconciled directly against `src/lib/financialEngine.ts`, `src/lib/financialMonth.ts`, `src/lib/cashFlowEngine.ts`, `src/lib/finance.ts`, and `src/lib/money.ts`.

---

## 1. Financial Period & Payday Boundaries (`src/lib/financialMonth.ts`)

1. **Canonical Boundary Rule** (locked by commit `f64519d`):
   - `effectivePayrollBoundary(payroll) = startOfDay(payroll.scheduledFor)` (`00:00:00.000` on the payroll calendar day).
   - For consecutive sorted payrolls `(P_i, P_{i+1})`:
     - `period.start = startOfDay(P_i.scheduledFor)`
     - `period.end = endOfPreviousDay(P_{i+1}.scheduledFor)` (`23:59:59.999` on the day strictly prior to `P_{i+1}`)
     - `period.year` and `period.month` reflect the closing payroll `P_{i+1}` (`getFullYear()`, `getMonth() + 1`).
2. **Membership**:
   - A transaction timestamp `t` belongs to period `P` iff `P.start <= t <= P.end` (`isInPeriodBounds`).
   - Periods are strictly half-open by calendar day (`[startDay 00:00:00.000, nextPayday - 1ms]`), guaranteeing zero overlap and zero dropped transactions.
   - Manual date-picker entries (`T12:00:00Z`) and pre-confirmation payday expenses always fall in the **new** cycle.
   - Pre-deposit cycle closeout sweeps (dated the evening before payday) always remain in the **closing** cycle.
3. **Projected Current Period**:
   - If the latest configured payroll `P_last` is in the past/today and no future payroll exists, an open projected period (`isProjectedEnd = true`) is synthesized using `projectNextPayrollDate(P_last.scheduledFor, preferredPaydayDay)` with month-end clamping (`min(desiredDay, daysInTargetMonth)` handling 30-day months, Feb 28, and Feb 29 leap years).
   - **Non-Fabrication Invariant**: Projected future payrolls NEVER add cash to wallet balances or `totalLiquidity`.
4. **Collision Prevention**:
   - `checkPayrollDateBoundaryConflict` rejects same-day collisions (`same_day_collision`), duplicate-month payrolls (`duplicate_month`), and timestamps within 1 hour of another boundary (`boundary_inversion`).

---

## 2. Wallet Taxonomy & Liquidity (`src/lib/financialEngine.ts`)

1. **Credit Liability Wallets** (`accountSubtype` in `['CreditCard', 'Overdraft']`):
   - Excluded from `totalLiquidity`.
   - Available credit limit is NEVER counted as liquid cash.
   - `computedLiability = rawBalance < 0 ? abs(rawBalance) : explicitLiabilityBalance`.
2. **Total Liquidity**:
   - `totalLiquidity = sum(walletBalance for all non-credit wallets)` = `bankBalance + cashOnHand + savingsBalance + investmentReserve`.
   - Wallet balances replay initial balances plus all transactions dated `<= today`:
     - `Income`: `+amount` on source wallet
     - `Expense` / `Debt Repayment`: `-amount` on source wallet
     - `Transfer`: `-amount` on source wallet, `+amount` on destination wallet (net liquidity change = `0`).
3. **Protected Reserves**:
   - `savingsBalance`: sum of non-main, non-credit `Savings` wallets.
   - `emergencyBuffer = savingsBalance > 0 ? savingsBalance : userSettings.emergencyBuffer`.
   - `investmentReserve`: sum of non-credit `Investment` wallets.
4. **Pending Payables & Receivables**:
   - `pendingPayables = sum(remainingBalance of Pending Payable debts) + creditCardLiabilityTotal`.
   - `pendingReceivables = sum(remainingBalance of Pending Receivable debts)`.

---

## 3. Safe-to-Spend & Real-Time Daily Allowance

- `safeToSpend = totalLiquidity - emergencyBuffer - investmentReserve - pendingPayables`
- `daysUntilPayday = max(0, round((nextPayday - today) / 86_400_000))`
- `effectiveTodaySpendable = max(0, safeToSpend + dailySpentFromSpendable)`
  - Where `dailySpentFromSpendable` sums today's non-payable, non-reserve living expenses paid from spendable (non-Savings, non-Investment) wallets within the active cycle.
- `dailyAllowance = daysUntilPayday > 0 ? effectiveTodaySpendable / daysUntilPayday : 0`
- `dailyRemaining = dailyAllowance - dailySpent`
- `dailyUsagePercent = dailyAllowance > 0 ? (dailySpent / dailyAllowance) * 100 : (dailySpent > 0 ? 100 : 0)`
- `dailyStatus`: `'critical'` if `dailyRemaining < 0 || dailyUsagePercent >= 100`; `'warning'` if `dailyUsagePercent >= 80`; else `'on_track'`.

---

## 4. Net Expenses, Reimbursements & Exclusions (`src/lib/finance.ts`)

1. **Reimbursable Share (`reimbursedAmountOf`)**:
   - Always `0` for non-Expense transactions and for `Payable` debt repayments.
   - Otherwise `min(grossAmount, max(0, max(directReimbursableAmount, sum(receivableSplits))))`.
2. **Net Living Expense (`netExpenseOf`)**:
   - `max(0, grossAmount - reimbursedAmountOf(tx))`.
3. **Reimbursement Income Exclusion (`isReimbursementIncome`)**:
   - Income transactions tagged with `🔙 Reimbursement`, linked Receivable debts/splits, loan repayments received, or settlement notes (and without `payrollId`) are NEVER counted as earned `monthlyIncome` or `periodIncome`.
4. **Portfolio Reconciliation Exclusion**:
   - Transactions categorized as `⚖️ Portfolio Reconciliation` adjust brokerage cash balances only and are excluded from living expenses, earned income, and investment deployment metrics.

---

## 5. 4-Pillar Cash Flow & Period Ledger Reconciliation (`src/lib/cashFlowEngine.ts`, `src/lib/finance.ts`)

1. **Four Pillars**:
   - **Obligations**: Housing, Groceries, Transport, Health/Medical, Telecom/Subscriptions, Insurance, Household/Family, Debt & Obligations, Unexpected.
   - **Myself**: Dining, Coffee, Personal/Clothing, Entertainment, Social, Home/Tech/Equipment, Others.
   - **Invested**: Investment wallet transfers + investment category purchases from non-Investment wallets (preventing double-counting when spending cash already funded into a brokerage wallet).
   - **Kept / Saved**: Explicit savings transfers plus automatic Bank-as-Savings retention (`liveRetainedInBank = max(0, periodIncome - totalLivingSpent - excludedProjectSpent - explicitInvested - explicitSavingsTx)`).
2. **Historical Period Ledger Identities** (`generateFinancialPeriodsLedger`):
   - Every configured period MUST satisfy:
     - `openingLiquidity + netCashflowSaved === closingLiquidity`
     - `period[i].closingLiquidity === period[i + 1].openingLiquidity`
     - `sum(period.transactionCount) === count(transactions inside configured periods)` (zero drops, zero double-counts).

---

## 6. Runway, End-of-Period Forecast & Health Score

- `elapsedDays = max(1, round((today - period.start) / 86_400_000) + 1)`
- `totalDaysInMonth = max(1, round((period.end - period.start) / 86_400_000) + 1)`
- `daysRemaining = max(0, totalDaysInMonth - elapsedDays)`
- `avgDailySpend = monthlyExpenses / elapsedDays`
- `avgDailyVariableSpend = monthlyVariableExpenses / elapsedDays`
- `runwayDays = avgDailySpend > 0 ? floor(safeToSpend / avgDailySpend) : (safeToSpend > 0 ? 999 : 0)`
- `remainingFixedBudget = max(0, totalFixedBudget - monthlyFixedExpenses)`
- `expectedEndBalance = totalLiquidity - remainingFixedBudget - (avgDailyVariableSpend * daysRemaining)`
- `bestEndBalance = totalLiquidity - remainingFixedBudget - (avgDailyVariableSpend * 0.7 * daysRemaining)`
- `worstEndBalance = totalLiquidity - remainingFixedBudget - (avgDailyVariableSpend * 1.5 * daysRemaining)`
- **Health Score (0–100)**: Sum of 6 weighted factors: Cash Flow (20), Emergency Buffer (20), Debt Load (15), Budget Control (15), Runway (15), Daily Discipline (15).

---

## 7. Precision, Currency Scale & Rounding Contract (`src/lib/money.ts`)

- All new financial calculation, posting, FX conversion, and reconciliation paths MUST use `src/lib/money.ts` scaled-integer BigInt arithmetic rather than raw binary floating-point addition/multiplication.
- Currency minor-unit registry: `MAD/USD/EUR/GBP/CAD/CHF/AED/SAR = 2`, `JPY/KRW = 0`, `USDT/USDC = 6`, `BTC/ETH = 8`.
- Default rounding mode: deterministic `half-up` (`1.005 -> 1.01`), with `half-even` (banker's rounding) available where required.
- Double-entry journal postings MUST pass `isJournalBalanced(lines, 'MAD').balanced === true` (exact `0.00 MAD` variance in integer centimes).
