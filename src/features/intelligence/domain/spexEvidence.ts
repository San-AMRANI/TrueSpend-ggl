/**
 * Pure SPEX Evidence, Freshness & Source Grounding Extractor (Roadmap §9.1)
 *
 * Inspects an assistant response against live TrueSpend state to expose transparent
 * provenance ("Why did SPEX say this?"), factual vs. calculated vs. suggestion tags,
 * data freshness, and direct workspace navigation links. Framework-free.
 */

import type { DashboardTab } from '../../../types/index.js';

export type SpexStatementKind = 'factual' | 'calculation' | 'suggestion';

export type SpexFeedbackRating = 'useful' | 'not_relevant' | 'incorrect';

export interface SpexSourceLink {
  id: string;
  label: string;
  targetTab: DashboardTab;
  detail: string;
}

export interface SpexEvidencePacket {
  freshnessLabel: string;
  statementKinds: SpexStatementKind[];
  sourceLinks: SpexSourceLink[];
  metricsReferenced: string[];
  hasActionableNumbers: boolean;
}

export interface SpexEvidenceContext {
  asOfIso?: string;
  transactionCount?: number;
  walletCount?: number;
  budgetCount?: number;
  subscriptionCount?: number;
  goalCount?: number;
  debtCount?: number;
  payrollCount?: number;
  safeToSpendMad?: number | null;
}

export function buildSpexMessageEvidence(
  messageText: string,
  context: SpexEvidenceContext = {}
): SpexEvidencePacket {
  const text = String(messageText || '');
  const lower = text.toLowerCase();

  const statementKinds: SpexStatementKind[] = [];
  const hasNumbers = /\d[\d,.\s]*(?:mad|dh|%|day|month|wallet|tx|transaction)/i.test(text);
  const hasCalcWords =
    /\b(forecast|project|projection|runway|rate|pace|average|median|burn|ratio|coverage|buffer|safe[- ]to[- ]spend|net worth|deficit|surplus|shortfall)\b/i.test(
      lower
    );
  const hasSuggestionWords =
    /\b(recommend|suggest|consider|try|could|should|action|next step|tip|rebalance|cut|reduce|set aside|review|confirm)\b/i.test(
      lower
    );

  if (hasNumbers || /\b(balance|spent|income|logged|recorded|total|current)\b/i.test(lower)) {
    statementKinds.push('factual');
  }
  if (hasCalcWords) {
    statementKinds.push('calculation');
  }
  if (hasSuggestionWords) {
    statementKinds.push('suggestion');
  }
  if (statementKinds.length === 0) {
    statementKinds.push('factual');
  }

  const sourceLinks: SpexSourceLink[] = [];
  const metricsReferenced: string[] = [];

  const pushSource = (link: SpexSourceLink, metric?: string) => {
    if (!sourceLinks.some((s) => s.id === link.id)) {
      sourceLinks.push(link);
    }
    if (metric && !metricsReferenced.includes(metric)) {
      metricsReferenced.push(metric);
    }
  };

  if (/\b(safe[- ]to[- ]spend|daily allowance|liquidity|net worth|buffer)\b/i.test(lower)) {
    pushSource(
      {
        id: 'overview',
        label: 'Overview & Safe-to-Spend',
        targetTab: 'overview',
        detail:
          typeof context.safeToSpendMad === 'number'
            ? `Safe-to-Spend ${context.safeToSpendMad.toFixed(0)} MAD`
            : 'Live cycle liquidity snapshot',
      },
      'Safe-to-Spend & Liquidity'
    );
  }

  if (/\b(transactions?|expenses?|spend|spent|merchants?|receipts?|ledgers?|inflows?|outflows?)\b/i.test(lower)) {
    pushSource(
      {
        id: 'transactions',
        label: 'Transactions Ledger',
        targetTab: 'transactions',
        detail:
          typeof context.transactionCount === 'number'
            ? `${context.transactionCount} recorded ledger entries`
            : 'Ledger history',
      },
      'Transactions Ledger'
    );
  }

  if (/\b(wallets?|accounts?|banks?|cash|savings|credit cards?|shortfalls?|transfers?)\b/i.test(lower)) {
    pushSource(
      {
        id: 'accounts',
        label: 'Wallets & Accounts',
        targetTab: 'accounts',
        detail:
          typeof context.walletCount === 'number'
            ? `${context.walletCount} tracked wallets`
            : 'Wallet balances',
      },
      'Wallet Balances'
    );
  }

  if (/\b(budgets?|limits?|caps?|overspend|categories|category)\b/i.test(lower)) {
    pushSource(
      {
        id: 'budgets',
        label: 'Category Budgets',
        targetTab: 'budgets',
        detail:
          typeof context.budgetCount === 'number'
            ? `${context.budgetCount} configured category limits`
            : 'Cycle budget tracking',
      },
      'Category Budgets'
    );
  }

  if (/\b(forecasts?|runways?|projections?|upcoming|30[- ]day|90[- ]day|scenarios?|paydays?)\b/i.test(lower)) {
    pushSource(
      {
        id: 'forecast',
        label: 'Predictive Forecast',
        targetTab: 'forecast',
        detail: 'Wallet-by-wallet & cycle runway projection',
      },
      'Cash Runway Forecast'
    );
  }

  if (/\b(subscriptions?|recurring|bills?|netflix|spotify|gym|rent)\b/i.test(lower)) {
    pushSource(
      {
        id: 'subscriptions',
        label: 'Recurring & Subscriptions',
        targetTab: 'subscriptions',
        detail:
          typeof context.subscriptionCount === 'number'
            ? `${context.subscriptionCount} recurring obligations`
            : 'Recurring commitments',
      },
      'Recurring Commitments'
    );
  }

  if (/\b(debts?|owe|owed|loans?|repay|receivables?|payables?|splits?|reimburs)/i.test(lower)) {
    pushSource(
      {
        id: 'debts',
        label: 'Debts & Splits',
        targetTab: 'debts',
        detail:
          typeof context.debtCount === 'number'
            ? `${context.debtCount} tracked obligations`
            : 'Payables & receivables',
      },
      'Debts & Reimbursements'
    );
  }

  if (/\b(goals?|targets?|emergency fund|save for|milestones?)\b/i.test(lower)) {
    pushSource(
      {
        id: 'goals',
        label: 'Savings Goals',
        targetTab: 'goals',
        detail:
          typeof context.goalCount === 'number'
            ? `${context.goalCount} active savings goals`
            : 'Goal progress',
      },
      'Savings Goals'
    );
  }

  if (/\b(payrolls?|salar(?:y|ies)|paychecks?|cycles?)\b/i.test(lower)) {
    pushSource(
      {
        id: 'calendar',
        label: 'Financial Calendar & Payrolls',
        targetTab: 'calendar',
        detail:
          typeof context.payrollCount === 'number'
            ? `${context.payrollCount} payroll milestones`
            : 'Payday cycle schedule',
      },
      'Payroll Schedule'
    );
  }

  if (/\b(merchants?|vendors?|shops?|stores?|analytics|trends?)\b/i.test(lower)) {
    pushSource(
      {
        id: 'analytics',
        label: 'Analytics & Merchant Intelligence',
        targetTab: 'analytics',
        detail: 'Normalized merchant & category trends',
      },
      'Merchant & Trend Analytics'
    );
  }

  // Always provide at least Overview + Transactions fallback if response is general
  if (sourceLinks.length === 0) {
    sourceLinks.push({
      id: 'overview',
      label: 'Overview Snapshot',
      targetTab: 'overview',
      detail: 'Live TrueSpend financial workspace',
    });
  }

  const asOfDate = context.asOfIso ? new Date(context.asOfIso) : new Date();
  const formattedTime = Number.isFinite(asOfDate.getTime())
    ? asOfDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'just now';

  return {
    freshnessLabel: `Grounded in live ledger snapshot (${formattedTime})`,
    statementKinds,
    sourceLinks: sourceLinks.slice(0, 5),
    metricsReferenced,
    hasActionableNumbers: hasNumbers,
  };
}
