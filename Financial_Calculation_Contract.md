# Financial Calculation Contract

## 1. Total Liquidity & Account Reserves
**Definition**: Combined balance of all non-credit wallets (`Bank + Cash + Savings + Investment`). Credit card & overdraft liability accounts (`accountSubtype` in `['CreditCard', 'Overdraft']`) are NEVER added to Total Liquidity; instead their negative/liability balances are tracked under liabilities and added to Pending Payables.
- **Immediately Available Liquid Cash**: `Bank Balance + Cash On Hand`
- **Emergency Buffer Reserve**: `Savings Wallet Total` if `Savings > 0`, otherwise the configured `userSettings.emergencyBuffer`.
- **Protected Investment Reserve**: `Investment Wallet Total`

## 2. Safe to Spend & Daily Allowance
**Definition**: The true discretionary balance available for spending before next payday without dipping into Emergency Buffer, Investment Capital, or pending obligations.
- **Pending Payables**: Open `Payable` debt remaining balances + `creditCardLiabilityTotal`
- **Safe to Spend**: `Total Liquidity - Emergency Buffer - Investment Reserve - Pending Payables`
- **Daily Allowance**: `max(0, Safe to Spend + Today's Spendable Living Expenses) / Days Until Payday` (0 if `daysUntilPayday === 0`). Re-adding today's spendable living expenses keeps the daily allowance cap steady while spending normally, while reacting immediately on the same day to Savings/Investment transfers, pending payable bills, emergency buffer updates, or new income.
- **Daily Remaining**: `Daily Allowance - Daily Spent` (net living expenses today, excluding Savings/Investment reserve allocations and portfolio reconciliations).
- **Daily Usage %**: `(Daily Spent / Daily Allowance) * 100` (or `100` when `Daily Allowance <= 0` and `Daily Spent > 0`).

> Authoritative specification, rounding rules, and payday calendar-day boundaries: [`docs/modernization/FINANCIAL_CALCULATION_SPEC.md`](./docs/modernization/FINANCIAL_CALCULATION_SPEC.md).

## 3. Runway
**Definition**: The number of days the user can sustain their current living spending pace using Safe to Spend.
- **Average Daily Spend**: `Monthly Living Expenses / Elapsed Days in current financial period`
- **Runway**: `floor(Safe to Spend / Average Daily Spend)` (999 if `Average Daily Spend === 0` and `Safe to Spend > 0`, 0 if `Safe to Spend <= 0`).

## 4. End-of-Period Forecast
**Definition**: Projected end-of-period liquidity distinguishing remaining fixed budgets from variable spending pace (`avgDailyVariableSpend = Monthly Variable Expenses / Elapsed Days`).
- **Remaining Fixed Budget**: `max(0, Total Fixed Budget - Monthly Fixed Expenses)`
- **Expected**: `Total Liquidity - Remaining Fixed Budget - (Avg Daily Variable Spend * Days Remaining)`
- **Best**: `Total Liquidity - Remaining Fixed Budget - (Avg Daily Variable Spend * 0.7 * Days Remaining)`
- **Worst**: `Total Liquidity - Remaining Fixed Budget - (Avg Daily Variable Spend * 1.5 * Days Remaining)`

## 5. Financial Health Score (0–100)
**Factors** (using `Reference Income = max(Salary, Monthly Income, 1)`):
- **Cash Flow (20 pts)**: Retention rate `((Reference Income - Projected Total Expenses) / Reference Income) * 100`.
- **Emergency Buffer (20 pts)**: `min(1, Emergency Buffer / max(Projected Total Expenses * 3, 5000)) * 20`.
- **Debt Load (15 pts)**: `(1 - min(1, Pending Payables / Reference Income)) * 15`.
- **Budget Control (15 pts)**: Variable spending pace (or total budget pace fallback) vs elapsed period ideal pace (10 pts neutral baseline if no budgets set).
- **Runway (15 pts)**: `Runway Days / Days Until Payday` (>=1.0 => 15 pts).
- **Daily Discipline (15 pts)**: `Daily Usage Percent` vs daily allowance (<=100% => 15 pts).

## 6. Goal Planning Metrics
For each active goal:
- **Remaining**: `max(0, Target - Current)`.
- **Days remaining**: calendar days from today to the deadline, floored at zero.
- **Required monthly contribution**: `Remaining / max(1, Days remaining / 30.44)`.
- **Required weekly contribution**: `Remaining / max(1, Days remaining / 7)`.

These metrics are informational and do not reserve money from Safe to Spend unless explicitly moved to a protected Savings wallet.
