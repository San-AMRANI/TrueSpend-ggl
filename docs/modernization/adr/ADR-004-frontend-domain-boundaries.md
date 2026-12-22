# ADR-004: Frontend Routing, Server State & Domain Boundary Policy

- **Status**: Accepted (Execution begins in Milestone 2 / Phase 2)
- **Date**: 2026-12-22

## Context

`src/App.tsx` currently centralizes tab navigation, global financial data fetching, mutation handlers, modal state, and polling across all 18 workspaces. This increases render blast radius, blocks deep-linking/browser back-forward navigation, and complicates adding TrueSpend 2.0 modules.

## Decision

1. **Incremental Routing Migration**: Adopt URL-backed routing (React Router) mapping every existing `DashboardTab` (`overview`, `accounts`, `transactions`, `investments`, `budgets`, `calendar`, `subscriptions`, `debts`, `goals`, `wishlist`, `forecast`, `calculators`, `analytics`, `reports`, `contexts`, `chat`, `users`, `settings`) while keeping legacy tab-change callbacks working during transition.
2. **Server State via Query Cache**: Introduce TanStack Query with domain-scoped query keys (`['wallets']`, `['transactions', period]`, `['kpis']`, `['payrolls']`, etc.) and deterministic invalidation matrices on mutations, replacing ad-hoc manual re-fetch cascades.
3. **Feature-Folder Boundaries**: Organize UI domains under `src/features/<domain>/` (components, hooks, API adapters) while keeping pure framework-free math inside `src/lib/`.
4. **Zero-Regression Aesthetic Guarantee**: Preserve all 12 themes, Privacy Mode, RTL/locale behavior, and mobile/Capacitor navigation ergonomically unchanged.

## Consequences

- Smaller, testable feature modules with fast incremental migrations (Slice A -> Slice B -> Slice C).
- Clear separation between server state, URL state, and ephemeral UI modal state.
