import { FunctionDeclaration, Type } from '@google/genai';
import { eq } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import { users } from '../../src/db/schema.js';
import { buildAiContextSnapshot } from '../../src/lib/aiContext.js';
import { findPrimaryOperatingWallet } from '../../src/lib/accountTaxonomy.js';
import { normalizeCategory } from '../../src/lib/categories.js';
import { getCurrentFinancialMonth } from '../../src/lib/financialMonth.js';
import { AiAction, executeApprovedAiActions } from './AiActionGateway.js';
import { categoryBudgetService } from './CategoryBudgetService.js';
import { debtService } from './DebtService.js';
import { goalService } from './GoalService.js';
import { KpiService } from './KpiService.js';
import { payrollService } from './PayrollService.js';
import { subscriptionService } from './SubscriptionService.js';
import { transactionService } from './TransactionService.js';
import { walletService } from './WalletService.js';
import { wishlistService } from './WishlistService.js';

const kpiService = new KpiService();

export interface LiveVoiceToolExecutionOutcome {
  ok: boolean;
  actionType: string;
  summary: string;
  error?: string;
  details?: Record<string, unknown>;
}

export const LIVE_VOICE_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'log_transaction',
    description:
      'Record a real financial transaction (Expense, Income, or Transfer) in TrueSpend. Use this when the user explicitly asks to log, add, record, or transfer money.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          description: 'Must be one of: Expense, Income, Transfer',
        },
        amount: {
          type: Type.NUMBER,
          description: 'Positive amount in the wallet currency (usually MAD).',
        },
        category: {
          type: Type.STRING,
          description:
            'Spending or income category (e.g. Groceries, Dining, Coffee, Transport, Health, Shopping, Utilities, Entertainment, Salary, Freelance, Transfer, Other).',
        },
        walletName: {
          type: Type.STRING,
          description:
            'Optional wallet/account name or ID (e.g. CIH, Cash, Savings). Defaults to the primary checking/operating wallet if omitted.',
        },
        destinationWalletName: {
          type: Type.STRING,
          description: 'Destination wallet name or ID when type is Transfer.',
        },
        note: {
          type: Type.STRING,
          description: 'Short merchant or memo note describing the transaction.',
        },
        reimbursableAmount: {
          type: Type.NUMBER,
          description:
            'Optional expected reimbursement amount in MAD when logging a reimbursable expense. IMPORTANT for pharmacy/medical: set to 0 (or omit) if the medicine is NOT reimbursed/covered (hors-liste ANAM, OTC, parapharmacy). For mixed pharmacy receipts, calculate reimbursement ONLY on the covered portion, never on non-reimbursed medicines.',
        },
        currency: {
          type: Type.STRING,
          description: 'Optional currency code, defaults to MAD.',
        },
      },
      required: ['type', 'amount', 'category'],
    },
  },
  {
    name: 'upsert_budget',
    description:
      'Create or update a monthly category budget allocation in TrueSpend for the active or specified financial month.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: 'Budget category name (e.g. Groceries, Dining, Transport, Health, Entertainment).',
        },
        amount: {
          type: Type.NUMBER,
          description: 'Monthly budget limit amount in MAD.',
        },
        year: {
          type: Type.NUMBER,
          description: 'Optional target year (defaults to current financial month year).',
        },
        month: {
          type: Type.NUMBER,
          description: 'Optional target month 1-12 (defaults to current financial month).',
        },
      },
      required: ['category', 'amount'],
    },
  },
  {
    name: 'create_debt',
    description:
      'Record a new Payable (money the user owes someone) or Receivable (money someone or an insurer owes the user).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          description: 'Either Receivable (owed to user) or Payable (user owes).',
        },
        contact: {
          type: Type.STRING,
          description: 'Name of the person, institution, or insurer (e.g. Ahmed, CNOPS, AXA).',
        },
        amount: {
          type: Type.NUMBER,
          description: 'Positive amount in MAD.',
        },
        note: {
          type: Type.STRING,
          description: 'Optional description or reason for the debt/reimbursement.',
        },
        walletName: {
          type: Type.STRING,
          description: 'Optional wallet name if cash actually moved out/in right now.',
        },
      },
      required: ['type', 'contact', 'amount'],
    },
  },
  {
    name: 'settle_debt',
    description:
      'Settle (pay off or receive reimbursement for) an open debt or medical claim by contact name or debtId.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        debtId: {
          type: Type.STRING,
          description: 'Optional exact debt ID if known.',
        },
        contactName: {
          type: Type.STRING,
          description: 'Contact or insurer name of the open debt to settle.',
        },
        amount: {
          type: Type.NUMBER,
          description: 'Optional amount settled in MAD. Defaults to full remaining balance if omitted.',
        },
        walletName: {
          type: Type.STRING,
          description: 'Optional wallet name receiving or sending the settlement. Defaults to primary wallet.',
        },
      },
    },
  },
  {
    name: 'contribute_goal',
    description: 'Add a savings contribution toward one of the user’s existing savings goals.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        goalId: {
          type: Type.STRING,
          description: 'Optional exact goal ID if known.',
        },
        goalName: {
          type: Type.STRING,
          description: 'Name of the savings goal to contribute to.',
        },
        amount: {
          type: Type.NUMBER,
          description: 'Positive contribution amount in MAD.',
        },
        walletName: {
          type: Type.STRING,
          description: 'Optional source wallet name. Defaults to primary wallet.',
        },
        note: {
          type: Type.STRING,
          description: 'Optional memo note.',
        },
      },
      required: ['amount'],
    },
  },
  {
    name: 'pay_subscription',
    description: 'Mark an active recurring subscription or utility bill as paid in TrueSpend.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        subscriptionId: {
          type: Type.STRING,
          description: 'Optional exact subscription ID if known.',
        },
        subscriptionName: {
          type: Type.STRING,
          description: 'Name of the subscription or bill (e.g. Netflix, Fiber, Rent, Gym).',
        },
        amount: {
          type: Type.NUMBER,
          description: 'Optional actual paid amount override (useful for variable utility bills).',
        },
        walletName: {
          type: Type.STRING,
          description: 'Optional wallet name to charge.',
        },
      },
    },
  },
  {
    name: 'create_wishlist_item',
    description: 'Add a planned purchase or item to the user’s TrueSpend Wishlist.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: {
          type: Type.STRING,
          description: 'Item name.',
        },
        estimatedPrice: {
          type: Type.NUMBER,
          description: 'Estimated price in MAD.',
        },
        category: {
          type: Type.STRING,
          description: 'Optional spending category.',
        },
        priority: {
          type: Type.STRING,
          description: 'Optional priority: low, medium, high, or essential.',
        },
        merchant: {
          type: Type.STRING,
          description: 'Optional store or merchant.',
        },
      },
      required: ['name', 'estimatedPrice'],
    },
  },
  {
    name: 'update_settings',
    description: 'Update core user financial settings such as payday day-of-month, monthly salary, or emergency buffer.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        payday: {
          type: Type.NUMBER,
          description: 'Payday day of month (1-31).',
        },
        salary: {
          type: Type.NUMBER,
          description: 'Monthly salary in MAD.',
        },
        emergencyBuffer: {
          type: Type.NUMBER,
          description: 'Protected emergency buffer in MAD.',
        },
      },
    },
  },
];

function norm(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase();
}

function matchByNameOrId<T extends { id?: string; name?: string }>(
  items: T[],
  idCandidate?: unknown,
  nameCandidate?: unknown,
): T | null {
  const idStr = String(idCandidate || '').trim();
  if (idStr) {
    const exactId = items.find((item) => item.id === idStr);
    if (exactId) return exactId;
  }
  const needle = norm(nameCandidate || idCandidate);
  if (!needle) return null;

  const exactName = items.find((item) => norm(item.name) === needle);
  if (exactName) return exactName;

  const partial = items.find((item) => {
    const label = norm(item.name);
    return label.includes(needle) || needle.includes(label);
  });
  return partial || null;
}

/**
 * Hydrates a fresh 360-degree financial snapshot directly from PostgreSQL for headless/native
 * callers (like the Android Home Screen Floating Live Call overlay) so Spex always has
 * exact live balances, budgets, debts, goals, subscriptions, and wallet IDs.
 */
export async function buildServerLiveFinancialContext(userId: string): Promise<Record<string, unknown> | null> {
  const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!userRow) return null;

  const [wallets, rawTx, debts, budgets, payrolls, goals, subscriptions, wishlist] =
    await Promise.all([
      walletService.getWallets(userId),
      transactionService.getTransactionsForUser(userId),
      debtService.getDebtsWithSettlements(userId),
      categoryBudgetService.getBudgetsForUser(userId),
      payrollService.getPayrollsForUser(userId),
      goalService.getGoalsForUser(userId),
      subscriptionService.getSubscriptionsForUser(userId),
      wishlistService.getWishlistForUser(userId).catch(() => ({ items: [], bundles: [] })),
    ]);

  const kpis = await kpiService.getKpisForUser(userRow, {
    wallets,
    transactions: rawTx,
    payrolls,
    debts,
    budgets,
    skipPayrollReconcile: true,
  });

  return buildAiContextSnapshot({
    kpis: kpis as any,
    transactions: rawTx as any,
    debts: debts as any,
    budgets: budgets as any,
    payrolls: payrolls as any,
    goals: goals as any,
    subscriptions: subscriptions as any,
    wishlistItems: wishlist.items as any,
    wishlistBundles: wishlist.bundles as any,
    userSettings: {
      baseCurrency: (userRow as any).baseCurrency || 'MAD',
      payday: (userRow as any).payday,
      salary: (userRow as any).salary,
      emergencyBuffer: (userRow as any).emergencyBuffer,
      medicalInsurance: (() => {
        try {
          return userRow.medicalInsuranceJson ? JSON.parse(userRow.medicalInsuranceJson) : undefined;
        } catch {
          return undefined;
        }
      })(),
    },
    userProfile: {
      id: userRow.id,
      name: userRow.displayName || userRow.username || '',
      email: userRow.email,
      payday: (userRow as any).payday,
      baseCurrency: (userRow as any).baseCurrency || 'MAD',
    } as any,
    focusScopes: ['all'],
    responseDepth: 'balanced',
    includeAllData: false,
  }) as unknown as Record<string, unknown>;
}

/**
 * Executes a Gemini Live function call against TrueSpend's authenticated AiActionGateway,
 * resolving spoken entity names (wallets, debts, goals, subscriptions) cleanly to real DB IDs.
 */
export async function executeLiveVoiceToolCall(
  userId: string,
  call: { name?: string; args?: Record<string, unknown> },
): Promise<LiveVoiceToolExecutionOutcome> {
  const toolName = String(call?.name || '').trim();
  const args = (call?.args && typeof call.args === 'object' ? call.args : {}) as Record<string, unknown>;

  try {
    const wallets = await walletService.getWallets(userId);
    const primaryWallet = findPrimaryOperatingWallet(wallets) || wallets[0] || null;

    if (toolName === 'log_transaction') {
      const rawType = String(args.type || 'Expense').trim();
      const txType = ['Income', 'Expense', 'Transfer', 'Debt Repayment'].includes(rawType)
        ? rawType
        : 'Expense';
      const amount = Number(args.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return {
          ok: false,
          actionType: 'create_transaction',
          summary: 'Invalid amount',
          error: 'A positive numeric amount is required to log a transaction.',
        };
      }

      const sourceWallet =
        matchByNameOrId(wallets, args.walletId, args.walletName) ||
        (norm(args.walletName) === 'cash'
          ? wallets.find((w: any) => w.type === 'Cash' || w.accountSubtype === 'physical_cash') || primaryWallet
          : primaryWallet);

      if (!sourceWallet) {
        return {
          ok: false,
          actionType: 'create_transaction',
          summary: 'No wallet found',
          error: 'No active wallet was found on your account.',
        };
      }

      const destWallet =
        txType === 'Transfer'
          ? matchByNameOrId(wallets, args.destinationWalletId, args.destinationWalletName)
          : null;

      if (txType === 'Transfer' && !destWallet) {
        return {
          ok: false,
          actionType: 'create_transaction',
          summary: 'Destination wallet missing',
          error: 'Please specify which wallet you want to transfer funds to.',
        };
      }

      const category = normalizeCategory(String(args.category || (txType === 'Transfer' ? 'Transfer' : 'Other')));
      const note = String(args.note || '').trim();
      const reimb = args.reimbursableAmount !== undefined ? Number(args.reimbursableAmount) : undefined;
      const currency = String(args.currency || (sourceWallet as any).currency || 'MAD').toUpperCase();

      const summary =
        txType === 'Transfer' && destWallet
          ? `Transferred ${amount} ${currency} from ${sourceWallet.name} to ${destWallet.name}`
          : `Logged ${txType.toLowerCase()} of ${amount} ${currency} (${category}${note ? ` — ${note}` : ''}) on ${sourceWallet.name}`;

      const action: AiAction = {
        type: 'create_transaction',
        summary,
        parameters: {
          type: txType,
          amount,
          category,
          walletId: sourceWallet.id,
          ...(destWallet ? { destinationWalletId: destWallet.id } : {}),
          ...(note ? { notes: note } : {}),
          ...(Number.isFinite(reimb) && (reimb as number) > 0 ? { reimbursable_amount: reimb } : {}),
          currency,
        },
      };

      await executeApprovedAiActions(userId, [action]);
      return {
        ok: true,
        actionType: 'create_transaction',
        summary,
        details: { amount, currency, category, walletName: sourceWallet.name, type: txType },
      };
    }

    if (toolName === 'upsert_budget') {
      const amount = Number(args.amount);
      const category = normalizeCategory(String(args.category || '').trim());
      if (!category || !Number.isFinite(amount) || amount < 0) {
        return {
          ok: false,
          actionType: 'upsert_budget',
          summary: 'Invalid budget details',
          error: 'Category and a valid amount are required to set a budget.',
        };
      }
      const payrolls = await payrollService.getPayrollsForUser(userId);
      const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      const currentFm = getCurrentFinancialMonth(
        payrolls as any,
        new Date(),
        Number((userRow as any)?.payday || 0) || null,
      );
      const now = new Date();
      const year = Number(args.year || currentFm?.year || now.getFullYear());
      const month = Number(args.month || currentFm?.month || now.getMonth() + 1);
      const summary = `Set ${category} budget to ${amount} MAD for ${year}-${String(month).padStart(2, '0')}`;

      await executeApprovedAiActions(userId, [
        {
          type: 'upsert_budget',
          summary,
          parameters: { category, amount, year, month },
        },
      ]);
      return { ok: true, actionType: 'upsert_budget', summary, details: { category, amount, year, month } };
    }

    if (toolName === 'create_debt') {
      const rawType = String(args.type || 'Receivable').trim();
      const debtType = rawType === 'Payable' ? 'Payable' : 'Receivable';
      const contact = String(args.contact || '').trim();
      const amount = Number(args.amount);
      if (!contact || !Number.isFinite(amount) || amount <= 0) {
        return {
          ok: false,
          actionType: 'create_debt',
          summary: 'Invalid debt entry',
          error: 'Contact name and positive amount are required.',
        };
      }
      const matchedWallet = args.walletName ? matchByNameOrId(wallets, args.walletId, args.walletName) : null;
      const summary = `Recorded ${debtType.toLowerCase()} of ${amount} MAD with ${contact}`;

      await executeApprovedAiActions(userId, [
        {
          type: 'create_debt',
          summary,
          parameters: {
            type: debtType,
            contact,
            amount,
            notes: args.note ? String(args.note) : undefined,
            ...(matchedWallet ? { walletId: matchedWallet.id, recordWalletMovement: true } : {}),
          },
        },
      ]);
      return { ok: true, actionType: 'create_debt', summary, details: { debtType, contact, amount } };
    }

    if (toolName === 'settle_debt') {
      const debts = await debtService.getDebtsWithSettlements(userId);
      const openDebts = debts.filter((d: any) => d.status !== 'Settled' && d.status !== 'Forgiven');
      const targetDebt = openDebts.find((d: any) => {
        if (args.debtId && d.id === String(args.debtId)) return true;
        const needle = norm(args.contactName);
        if (!needle) return false;
        const label = norm(d.contact || d.contactName || d.notes);
        return label.includes(needle) || needle.includes(label);
      });

      if (!targetDebt) {
        return {
          ok: false,
          actionType: 'settle_debt',
          summary: 'Open debt not found',
          error: `Could not find an open debt matching "${String(args.contactName || args.debtId || '')}".`,
        };
      }

      const remaining = Number(
        (targetDebt as any).remainingBalance ?? (targetDebt as any).amount ?? 0,
      );
      const settleAmount =
        args.amount !== undefined && Number.isFinite(Number(args.amount)) && Number(args.amount) > 0
          ? Number(args.amount)
          : remaining;
      const targetWallet =
        matchByNameOrId(wallets, args.walletId, args.walletName) || primaryWallet;

      if (!targetWallet || !Number.isFinite(settleAmount) || settleAmount <= 0) {
        return {
          ok: false,
          actionType: 'settle_debt',
          summary: 'Unable to settle debt',
          error: 'Could not resolve settlement amount or wallet.',
        };
      }

      const contactLabel = String((targetDebt as any).contact || (targetDebt as any).contactName || 'contact');
      const summary = `Settled ${settleAmount} MAD for ${contactLabel} via ${targetWallet.name}`;
      await executeApprovedAiActions(userId, [
        {
          type: 'settle_debt',
          summary,
          parameters: {
            debtId: targetDebt.id,
            amount: settleAmount,
            walletId: targetWallet.id,
          },
        },
      ]);
      return { ok: true, actionType: 'settle_debt', summary, details: { contact: contactLabel, amount: settleAmount } };
    }

    if (toolName === 'contribute_goal') {
      const amount = Number(args.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return {
          ok: false,
          actionType: 'contribute_goal',
          summary: 'Invalid contribution amount',
          error: 'A positive amount is required to contribute to a savings goal.',
        };
      }
      const goals = await goalService.getGoalsForUser(userId);
      const targetGoal = matchByNameOrId(goals as any[], args.goalId, args.goalName);
      if (!targetGoal) {
        return {
          ok: false,
          actionType: 'contribute_goal',
          summary: 'Goal not found',
          error: `Could not find a savings goal matching "${String(args.goalName || args.goalId || '')}".`,
        };
      }
      const sourceWallet =
        matchByNameOrId(wallets, args.walletId, args.walletName) || primaryWallet;
      const summary = `Contributed ${amount} MAD to goal "${targetGoal.name}"`;
      await executeApprovedAiActions(userId, [
        {
          type: 'contribute_goal',
          summary,
          parameters: {
            goalId: targetGoal.id,
            amount,
            ...(sourceWallet ? { walletId: sourceWallet.id } : {}),
            ...(args.note ? { note: String(args.note) } : {}),
          },
        },
      ]);
      return { ok: true, actionType: 'contribute_goal', summary, details: { goalName: targetGoal.name, amount } };
    }

    if (toolName === 'pay_subscription') {
      const subscriptions = await subscriptionService.getSubscriptionsForUser(userId, wallets);
      const targetSub = matchByNameOrId(subscriptions as any[], args.subscriptionId, args.subscriptionName);
      if (!targetSub) {
        return {
          ok: false,
          actionType: 'pay_subscription',
          summary: 'Subscription not found',
          error: `Could not find an active subscription matching "${String(args.subscriptionName || args.subscriptionId || '')}".`,
        };
      }
      const payWallet =
        (args.walletName ? matchByNameOrId(wallets, args.walletId, args.walletName) : null) ||
        wallets.find((w: any) => w.id === (targetSub as any).walletId) ||
        primaryWallet;
      const overrideAmount =
        args.amount !== undefined && Number.isFinite(Number(args.amount)) && Number(args.amount) > 0
          ? Number(args.amount)
          : undefined;
      const paidAmt = overrideAmount ?? Number((targetSub as any).amount || 0);
      const summary = `Marked "${targetSub.name}" paid (${paidAmt} MAD)`;
      await executeApprovedAiActions(userId, [
        {
          type: 'pay_subscription',
          summary,
          parameters: {
            subscriptionId: targetSub.id,
            ...(payWallet ? { walletId: payWallet.id } : {}),
            ...(overrideAmount !== undefined ? { amount: overrideAmount } : {}),
          },
        },
      ]);
      return { ok: true, actionType: 'pay_subscription', summary, details: { subscriptionName: targetSub.name, amount: paidAmt } };
    }

    if (toolName === 'create_wishlist_item') {
      const name = String(args.name || '').trim();
      const estimatedPrice = Number(args.estimatedPrice);
      if (!name || !Number.isFinite(estimatedPrice) || estimatedPrice <= 0) {
        return {
          ok: false,
          actionType: 'create_wishlist_item',
          summary: 'Invalid wishlist item',
          error: 'Item name and positive estimated price are required.',
        };
      }
      const summary = `Added "${name}" (${estimatedPrice} MAD) to Wishlist`;
      await executeApprovedAiActions(userId, [
        {
          type: 'create_wishlist_item',
          summary,
          parameters: {
            name,
            estimatedPrice,
            category: args.category ? normalizeCategory(String(args.category)) : 'Shopping',
            priority: args.priority ? String(args.priority) : 'medium',
            merchant: args.merchant ? String(args.merchant) : undefined,
          },
        },
      ]);
      return { ok: true, actionType: 'create_wishlist_item', summary, details: { name, estimatedPrice } };
    }

    if (toolName === 'update_settings') {
      const params: Record<string, unknown> = {};
      if (args.payday !== undefined) params.payday = Number(args.payday);
      if (args.salary !== undefined) params.salary = Number(args.salary);
      if (args.emergencyBuffer !== undefined) params.emergencyBuffer = Number(args.emergencyBuffer);
      const summary = 'Updated TrueSpend account settings';
      await executeApprovedAiActions(userId, [
        {
          type: 'update_settings',
          summary,
          parameters: params,
        },
      ]);
      return { ok: true, actionType: 'update_settings', summary, details: params };
    }

    return {
      ok: false,
      actionType: toolName || 'unknown',
      summary: `Unsupported live action: ${toolName}`,
      error: `Tool "${toolName}" is not registered.`,
    };
  } catch (err: any) {
    return {
      ok: false,
      actionType: toolName || 'unknown',
      summary: `Failed to execute ${toolName}`,
      error: err?.message || 'Action execution failed.',
    };
  }
}
