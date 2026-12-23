import type {
  CategoryBudget,
  Debt,
  FinancialContext,
  Goal,
  InvestmentsData,
  KPI,
  Payroll,
  Subscription,
  Transaction,
  WishlistBundle,
  WishlistItem,
} from '../../../types/index.js';
import { netExpenseOf } from '../../../lib/finance.js';

export interface FullLedgerArchiveResult {
  mode: 'full_ledger';
  totalTransactionsInLedger: number;
  includedTransactionsCount: number;
  truncatedTransactionsCount: number;
  dateRange: {
    earliest: string | null;
    latest: string | null;
  };
  domainCounts: {
    transactions: number;
    wallets: number;
    budgets: number;
    payrolls: number;
    debts: number;
    goals: number;
    subscriptions: number;
    contexts: number;
    wishlistItems: number;
    wishlistBundles: number;
    investmentPositions: number;
  };
  /**
   * Compact pipe-delimited ledger table of ALL user transactions (newest first)
   * so SPEX can inspect every single historical transaction without JSON key bloat.
   * Format: date|type|grossMad|netMad|reimbMad|category|wallet|note|id
   */
  transactionsTsvHeader: string;
  transactionsRows: string[];
}

export interface BuildFullLedgerArchiveInput {
  kpis?: KPI | null;
  transactions: Transaction[];
  debts?: Debt[];
  budgets?: CategoryBudget[];
  payrolls?: Payroll[];
  goals?: Goal[];
  subscriptions?: Subscription[];
  contexts?: FinancialContext[];
  investmentsData?: InvestmentsData | null;
  wishlistItems?: WishlistItem[];
  wishlistBundles?: WishlistBundle[];
  /**
   * Maximum total characters allocated to the compact transaction rows array.
   * Defaults to 280_000 chars (~2,800+ full transactions).
   */
  maxRowsChars?: number;
}

const DEFAULT_MAX_ROWS_CHARS = 280_000;

function sanitizePipeField(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .replace(/[\r\n|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function toYmd(value: string | Date | null | undefined): string {
  if (!value) return 'unknown';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? 'unknown' : d.toISOString().slice(0, 10);
}

function round2(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

/**
 * Pure, deterministic serializer that packages ALL user transactions and domain counts
 * into a compact archive when the user enables SPEX "All Data & All Transactions" mode.
 */
export function buildFullLedgerArchiveForSpex(
  input: BuildFullLedgerArchiveInput,
): FullLedgerArchiveResult {
  const transactions = Array.isArray(input.transactions) ? input.transactions : [];
  const wallets = Array.isArray(input.kpis?.accounts) ? input.kpis!.accounts : [];
  const walletNames = new Map<string, string>();
  for (const w of wallets) {
    walletNames.set(w.id, w.name);
  }

  const sorted = [...transactions].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  const maxRowsChars =
    typeof input.maxRowsChars === 'number' && input.maxRowsChars > 0
      ? input.maxRowsChars
      : DEFAULT_MAX_ROWS_CHARS;

  const rows: string[] = [];
  let charBudgetUsed = 0;

  for (const tx of sorted) {
    const date = toYmd(tx.createdAt);
    const type = sanitizePipeField(tx.type, 24);
    const gross = round2(tx.amount);
    const reimb = round2(tx.reimbursableAmount);
    const net = tx.type === 'Expense' ? round2(netExpenseOf(tx)) : gross;
    const category = sanitizePipeField(tx.category || 'Uncategorized', 40);
    const walletLabel = sanitizePipeField(
      (tx.walletId && walletNames.get(tx.walletId)) || tx.sourceWallet || '',
      28,
    );
    const note = sanitizePipeField(tx.notes || '', 64);
    const id = sanitizePipeField(tx.id, 40);

    const row = `${date}|${type}|${gross}|${net}|${reimb}|${category}|${walletLabel}|${note}|${id}`;
    if (charBudgetUsed + row.length + 4 > maxRowsChars) {
      break;
    }
    rows.push(row);
    charBudgetUsed += row.length + 4;
  }

  const earliest = sorted.length > 0 ? toYmd(sorted[sorted.length - 1].createdAt) : null;
  const latest = sorted.length > 0 ? toYmd(sorted[0].createdAt) : null;

  return {
    mode: 'full_ledger',
    totalTransactionsInLedger: sorted.length,
    includedTransactionsCount: rows.length,
    truncatedTransactionsCount: Math.max(0, sorted.length - rows.length),
    dateRange: {
      earliest,
      latest,
    },
    domainCounts: {
      transactions: sorted.length,
      wallets: wallets.length,
      budgets: Array.isArray(input.budgets) ? input.budgets.length : 0,
      payrolls: Array.isArray(input.payrolls) ? input.payrolls.length : 0,
      debts: Array.isArray(input.debts) ? input.debts.length : 0,
      goals: Array.isArray(input.goals) ? input.goals.length : 0,
      subscriptions: Array.isArray(input.subscriptions) ? input.subscriptions.length : 0,
      contexts: Array.isArray(input.contexts) ? input.contexts.length : 0,
      wishlistItems: Array.isArray(input.wishlistItems) ? input.wishlistItems.length : 0,
      wishlistBundles: Array.isArray(input.wishlistBundles) ? input.wishlistBundles.length : 0,
      investmentPositions: Array.isArray(input.investmentsData?.positions)
        ? input.investmentsData!.positions.length
        : 0,
    },
    transactionsTsvHeader: 'date|type|grossMad|netMad|reimbMad|category|wallet|note|id',
    transactionsRows: rows,
  };
}
