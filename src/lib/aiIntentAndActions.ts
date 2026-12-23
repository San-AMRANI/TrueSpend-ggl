import { normalizeCategory } from './categories.js';

export type QueryDomain =
  | 'investments'
  | 'transactions'
  | 'budgets'
  | 'debts_goals'
  | 'subscriptions'
  | 'payrolls'
  | 'wallets'
  | 'wishlist'
  | 'overview_all';

const UUID_LIKE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuid = (val: unknown): val is string =>
  typeof val === 'string' && UUID_LIKE_RE.test(val.trim());

const normStr = (val: unknown): string =>
  String(val || '')
    .trim()
    .toLowerCase();

/**
 * Detects which financial domains the user's latest message is asking about so we can
 * prioritize relevant telemetry and avoid flooding the model with unrelated heavy arrays.
 */
export function detectUserQueryDomains(latestMessage: string): QueryDomain[] {
  const msg = normStr(latestMessage);
  if (!msg) return ['overview_all'];

  const broadTriggers =
    /\b(360|diagnostic|full audit|everything|net worth|overview|summary|how am i doing|full report|wealth|all my|situation|bilan|global)\b/i;
  if (broadTriggers.test(msg)) {
    return ['overview_all'];
  }

  const domains = new Set<QueryDomain>();
  if (/\b(stock|stocks|binance|crypto|btc|eth|usdt|nvda|aapl|portfolio|dividend|ticker|etf|broker|share|shares|invest|investment|candle|market|trading|trade)\b/i.test(msg)) {
    domains.add('investments');
  }
  if (/\b(spent|spend|expense|transaction|transactions|receipt|coffee|grocery|groceries|dining|food|uber|bought|buy|paid|pay|log|record|edit|delete|remove|last tx|merchant|refund|reimburse|split)\b/i.test(msg)) {
    domains.add('transactions');
  }
  if (/\b(budget|budgets|auto.?budget|allocate|allocation|pattern|limit|allowance|daily|safe to spend|safe-to-spend|overspend|pace|plan next month|rollover)\b/i.test(msg)) {
    domains.add('budgets');
  }
  if (/\b(debt|debts|owe|owes|payable|receivable|loan|borrow|lent|settle|forgive|goal|goals|saving|savings|target|emergency|buffer)\b/i.test(msg)) {
    domains.add('debts_goals');
  }
  if (/\b(subscription|subscriptions|bill|bills|netflix|spotify|fiber|internet|electricity|water|utility|utilities|recurring|monthly fee|gym)\b/i.test(msg)) {
    domains.add('subscriptions');
  }
  if (/\b(salary|payroll|payday|paycheck|income|deposit|sweep|closeout|period|cycle|next month)\b/i.test(msg)) {
    domains.add('payrolls');
  }
  if (/\b(wallet|wallets|account|accounts|bank|cash|card|credit|transfer|balance|reconcile|cih|attijari|bmce|vault)\b/i.test(msg)) {
    domains.add('wallets');
  }
  if (/\b(wishlist|wish list|want to buy|cooling.?off|bundle|price drop|afford)\b/i.test(msg)) {
    domains.add('wishlist');
  }

  if (domains.size === 0) {
    return ['overview_all'];
  }
  return Array.from(domains);
}

/**
 * Produces a concise, high-signal Executive Briefing string placed at the top of the prompt
 * so every AI model (small or large) immediately has exact IDs, current date/period, balances,
 * recent transactions, scheduled payrolls, subscriptions, debts, and goals without hunting
 * through 100KB+ of nested JSON.
 */
export function buildExecutiveBriefingText(contextData: unknown): string {
  if (!contextData || typeof contextData !== 'object') {
    return 'No financial telemetry loaded yet.';
  }
  const ctx = contextData as Record<string, any>;
  const lines: string[] = [];

  const asOf = ctx.asOf || new Date().toISOString().slice(0, 10);
  const dayOfWeek = ctx.dayOfWeek || '';
  const currency = ctx.currency || 'MAD';
  const fp = ctx.financialPeriod || {};

  lines.push(`TODAY: ${dayOfWeek ? `${dayOfWeek}, ` : ''}${asOf} | CURRENCY: ${currency}`);
  if (ctx.fullLedgerMode === true && ctx.fullLedgerArchive) {
    const arch = ctx.fullLedgerArchive;
    lines.push(
      `FULL LEDGER MODE ACTIVE: All ${arch.includedTransactionsCount}/${arch.totalTransactionsInLedger} transactions (${arch.dateRange?.earliest || 'n/a'} to ${arch.dateRange?.latest || 'n/a'}) and every financial domain are attached in fullLedgerArchive without pruning.`,
    );
  }
  if (fp.label) {
    lines.push(
      `ACTIVE FINANCIAL PERIOD: ${fp.label} (${fp.start} to ${fp.end}) | Budget Month: ${fp.currentYear}-${String(fp.currentMonth || '').padStart(2, '0')} (${fp.currentMonthLabel || ''}) | Next Month: ${fp.nextMonthYear}-${String(fp.nextMonth || '').padStart(2, '0')} (${fp.nextMonthLabel || ''})${fp.isProjected ? ' [Projected — next payday not yet scheduled]' : ''}`,
    );
  } else {
    lines.push(
      `ACTIVE FINANCIAL PERIOD: Calendar fallback (${fp.currentYear || new Date().getFullYear()}-${String(fp.currentMonth || new Date().getMonth() + 1).padStart(2, '0')})`,
    );
  }

  const k = ctx.kpis;
  if (k) {
    lines.push(
      `LIQUID PULSE: Safe-to-Spend=${k.safeToSpendMad} ${currency} | Daily Allowance=${k.dailyAllowanceMad} (Spent Today=${k.dailySpentMad}, Remaining Today=${k.dailyRemainingMad}) | Days Until Payday=${k.daysUntilPayroll} | Total Liquidity=${k.totalLiquidityMad} | Emergency Buffer=${k.emergencyBufferMad} | Investment Reserve=${k.investmentReserveMad} | Pending Payables=${k.pendingPayablesMad}`,
    );
  }

  const nw = ctx.unifiedNetWorthBreakdown;
  if (nw) {
    lines.push(
      `NET WORTH: Liquid+Invested=${nw.liquidAndInvestmentNetWorthMad} ${currency} | Unified Total=${nw.estimatedUnifiedNetWorthMad} ${currency}`,
    );
  }

  const wallets: any[] = Array.isArray(ctx.wallets) ? ctx.wallets : [];
  if (wallets.length > 0) {
    lines.push('WALLETS DIRECTORY (use exact id for walletId / sourceWalletId / destinationWalletId):');
    wallets.slice(0, 14).forEach((w) => {
      lines.push(
        `  - id="${w.id}" | name="${w.name}" | type=${w.type}/${w.accountSubtype || w.type} | balance=${w.balanceMad} ${w.currency || currency}${w.isMain ? ' [MAIN]' : ''}`,
      );
    });
  }

  const payrolls: any[] = Array.isArray(ctx.payrolls) ? ctx.payrolls : [];
  if (payrolls.length > 0) {
    const upcomingOrRecent = payrolls.slice(0, 6);
    lines.push('PAYROLLS (use exact id for confirm_payroll / update_payroll / delete_payroll):');
    upcomingOrRecent.forEach((p) => {
      lines.push(
        `  - id="${p.id}" | date=${p.scheduledFor || p.date} | amount=${p.amount ?? p.amountMad} ${currency} | status=${p.status}`,
      );
    });
  }

  const recentTxs: any[] =
    Array.isArray(ctx.currentPeriodTransactions) && ctx.currentPeriodTransactions.length > 0
      ? ctx.currentPeriodTransactions
      : Array.isArray(ctx.allRecentTransactions)
        ? ctx.allRecentTransactions
        : [];
  if (recentTxs.length > 0) {
    lines.push('LATEST TRANSACTIONS (newest first — use exact id for update_transaction / delete_transaction):');
    recentTxs.slice(0, 12).forEach((t) => {
      const note = t.note ? ` | note="${String(t.note).slice(0, 50)}"` : '';
      lines.push(
        `  - id="${t.id}" | ${t.date} | ${t.type} | ${t.amount} ${t.currency || currency} | ${t.category || 'Uncategorized'}${note} | walletId="${t.walletId || ''}"`,
      );
    });
  }

  const subs: any[] = Array.isArray(ctx.subscriptions) ? ctx.subscriptions : [];
  if (subs.length > 0) {
    lines.push('ACTIVE SUBSCRIPTIONS (use exact id for pay_subscription / update_subscription / delete_subscription):');
    subs.slice(0, 10).forEach((s) => {
      lines.push(
        `  - id="${s.id}" | name="${s.name}" | ${s.amount ?? s.amountMad} ${currency}/${s.billingCycle || 'monthly'} (${s.billingType || 'fixed'}) | next=${s.nextBillingDate || 'n/a'}`,
      );
    });
  }

  const debts: any[] = Array.isArray(ctx.debts)
    ? ctx.debts
    : Array.isArray(ctx.pendingDebts)
      ? ctx.pendingDebts
      : [];
  if (debts.length > 0) {
    const pendingDebts = debts.filter((d) => !d.status || d.status === 'Pending');
    if (pendingDebts.length > 0) {
      lines.push('PENDING DEBTS (use exact id for settle_debt / forgive_debt / delete_debt):');
      pendingDebts.slice(0, 10).forEach((d) => {
        lines.push(
          `  - id="${d.id}" | ${d.type} | contact="${d.contactName}" | remaining=${d.remainingBalance ?? d.remainingMad} ${currency} | due=${d.dueDate || 'none'}`,
        );
      });
    }
  }

  const goals: any[] = Array.isArray(ctx.goals) ? ctx.goals : [];
  if (goals.length > 0) {
    lines.push('SAVINGS GOALS (use exact id for contribute_goal / withdraw_goal):');
    goals.slice(0, 8).forEach((g) => {
      lines.push(
        `  - id="${g.id}" | name="${g.name}" | progress=${g.currentAmount ?? g.currentMad}/${g.targetAmount ?? g.targetMad} ${currency}`,
      );
    });
  }

  const wishlistItems: any[] = Array.isArray(ctx.wishlist?.activeItems)
    ? ctx.wishlist.activeItems
    : [];
  if (wishlistItems.length > 0) {
    lines.push('ACTIVE WISHLIST ITEMS (use exact id for purchase_wishlist_item):');
    wishlistItems.slice(0, 6).forEach((w) => {
      lines.push(
        `  - id="${w.id}" | name="${w.name}" | est=${w.estimatedPriceMad ?? w.estimatedPrice} ${currency} | verdict=${w.verdict || 'n/a'}`,
      );
    });
  }

  const smartPreview = ctx.smartPatternBudgetPreview;
  if (smartPreview && typeof smartPreview === 'object') {
    lines.push(
      `SMART PATTERN BUDGET PREVIEW (${smartPreview.targetPeriodLabel || ''}, ${smartPreview.periodsAnalyzedCount || 0} periods): Obligations=${smartPreview.obligationsMad} | Myself=${smartPreview.myselfMad} | Investments=${smartPreview.investmentsMad} | Kept in Bank=${smartPreview.retainedInBankMad} ${currency} (${smartPreview.retainedInBankPct}%)`,
    );
  }

  return lines.join('\n');
}

/**
 * Trims unrelated verbose telemetry arrays when the user asks a focused non-investment
 * or everyday question so the AI stays sharp and never gets buried in irrelevant noise.
 */
export function pruneContextForUserIntent(
  contextData: unknown,
  latestMessage: string,
  focusScopes?: string[],
): unknown {
  if (!contextData || typeof contextData !== 'object' || Array.isArray(contextData)) {
    return contextData;
  }

  // When the user explicitly clicked "All Data & Transactions", never prune any domain or transaction history.
  if ((contextData as Record<string, any>).fullLedgerMode === true) {
    return contextData;
  }

  const domains = detectUserQueryDomains(latestMessage);
  const explicitInvScope = Array.isArray(focusScopes) && focusScopes.includes('investments');
  if (domains.includes('overview_all') || domains.includes('investments') || explicitInvScope) {
    return contextData;
  }

  const copy: Record<string, any> = { ...(contextData as Record<string, any>) };

  // Keep lightweight stock portfolio summary but drop bulky catalog/trade arrays on non-investment queries
  if (copy.stockPortfolio && typeof copy.stockPortfolio === 'object') {
    const sp = { ...copy.stockPortfolio };
    if (Array.isArray(sp.curatedStockCatalogSample)) {
      sp.curatedStockCatalogSample = [];
    }
    if (Array.isArray(sp.recentTrades) && sp.recentTrades.length > 5) {
      sp.recentTrades = sp.recentTrades.slice(0, 5);
    }
    if (Array.isArray(sp.manualStockOrders) && sp.manualStockOrders.length > 5) {
      sp.manualStockOrders = sp.manualStockOrders.slice(0, 5);
    }
    copy.stockPortfolio = sp;
  }

  // On non-transaction focused queries (e.g. budgets, payrolls, subscriptions), keep current period txs compact
  if (!domains.includes('transactions') && Array.isArray(copy.allRecentTransactions)) {
    copy.allRecentTransactions = copy.allRecentTransactions.slice(0, 25);
  }

  return copy;
}

/**
 * Deterministically resolves fuzzy entity references (wallet names, "last" transaction,
 * omitted payrollId, subscription/debt/goal/wishlist names, unnormalized categories,
 * missing budget year/month) into exact IDs from contextData before returning actions.
 */
export function resolveAiActionEntities<
  T extends { type: string; parameters: Record<string, any>; summary?: string },
>(actions: T[], contextData: unknown): T[] {
  if (!Array.isArray(actions) || actions.length === 0) return [];
  if (!contextData || typeof contextData !== 'object') return actions;

  const ctx = contextData as Record<string, any>;
  const wallets: any[] = Array.isArray(ctx.wallets) ? ctx.wallets : [];
  const payrolls: any[] = Array.isArray(ctx.payrolls) ? ctx.payrolls : [];
  const subs: any[] = Array.isArray(ctx.subscriptions) ? ctx.subscriptions : [];
  const debts: any[] = Array.isArray(ctx.debts)
    ? ctx.debts
    : Array.isArray(ctx.pendingDebts)
      ? ctx.pendingDebts
      : [];
  const goals: any[] = Array.isArray(ctx.goals) ? ctx.goals : [];
  const wishlistItems: any[] = Array.isArray(ctx.wishlist?.activeItems)
    ? ctx.wishlist.activeItems
    : [];
  const txs: any[] = [
    ...(Array.isArray(ctx.currentPeriodTransactions) ? ctx.currentPeriodTransactions : []),
    ...(Array.isArray(ctx.allRecentTransactions) ? ctx.allRecentTransactions : []),
  ];
  const uniqueTxs = Array.from(new Map(txs.map((t) => [t.id, t])).values());

  const mainBankWallet =
    wallets.find((w) => w.isMain && w.type === 'Bank') ||
    wallets.find((w) => w.type === 'Bank') ||
    wallets[0];
  const cashWallet = wallets.find((w) => w.type === 'Cash');
  const savingsWallet = wallets.find((w) => w.type === 'Savings' && !w.isMain) || wallets.find((w) => w.type === 'Savings');
  const investmentWallet = wallets.find((w) => w.type === 'Investment');

  const resolveWalletId = (raw: unknown, fallbackType?: string): string | undefined => {
    const val = String(raw || '').trim();
    if (val && wallets.some((w) => w.id === val)) return val;
    if (val) {
      const lower = val.toLowerCase();
      const exact = wallets.find((w) => normStr(w.name) === lower);
      if (exact) return exact.id;
      const partial = wallets.find(
        (w) => normStr(w.name).includes(lower) || lower.includes(normStr(w.name)),
      );
      if (partial) return partial.id;
      if (lower.includes('cash') || lower.includes('pocket') || lower.includes('especes')) {
        return cashWallet?.id || mainBankWallet?.id;
      }
      if (lower.includes('sav') || lower.includes('emerg') || lower.includes('vault')) {
        return savingsWallet?.id || mainBankWallet?.id;
      }
      if (lower.includes('invest') || lower.includes('broker') || lower.includes('binance') || lower.includes('stock')) {
        return investmentWallet?.id || mainBankWallet?.id;
      }
      if (lower.includes('bank') || lower.includes('main') || lower.includes('checking')) {
        return mainBankWallet?.id;
      }
    }
    if (fallbackType === 'Cash') return cashWallet?.id || mainBankWallet?.id;
    if (fallbackType === 'Savings') return savingsWallet?.id || mainBankWallet?.id;
    if (fallbackType === 'Investment') return investmentWallet?.id || mainBankWallet?.id;
    return mainBankWallet?.id;
  };

  const resolveByName = (list: any[], rawIdOrName: unknown, nameField = 'name'): string | undefined => {
    const raw = String(rawIdOrName || '').trim();
    if (raw && list.some((item) => item.id === raw)) return raw;
    if (raw) {
      const lower = raw.toLowerCase();
      const exact = list.find((item) => normStr(item[nameField]) === lower);
      if (exact) return exact.id;
      const partial = list.find(
        (item) =>
          normStr(item[nameField]).includes(lower) ||
          (normStr(item[nameField]).length >= 3 && lower.includes(normStr(item[nameField]))),
      );
      if (partial) return partial.id;
    }
    return undefined;
  };

  const fp = ctx.financialPeriod || {};
  const defaultYear = Number(fp.currentYear) || new Date().getFullYear();
  const defaultMonth = Number(fp.currentMonth) || new Date().getMonth() + 1;
  const nextYear = Number(fp.nextMonthYear) || (defaultMonth === 12 ? defaultYear + 1 : defaultYear);
  const nextMonth = Number(fp.nextMonth) || (defaultMonth === 12 ? 1 : defaultMonth + 1);

  return actions.map((action) => {
    const p: Record<string, any> = { ...(action.parameters || {}) };
    const summaryLower = normStr(action.summary);

    // Normalize category whenever present
    if (typeof p.category === 'string' && p.category.trim()) {
      p.category = normalizeCategory(p.category);
    }

    // Resolve wallet fields
    if ('walletId' in p || action.type === 'create_transaction') {
      const resolved = resolveWalletId(
        p.walletId || p.walletName || p.sourceWallet,
        p.sourceWallet === 'Cash' ? 'Cash' : undefined,
      );
      if (resolved) p.walletId = resolved;
    }
    if ('sourceWalletId' in p || p.sourceWalletName) {
      const resolved = resolveWalletId(p.sourceWalletId || p.sourceWalletName);
      if (resolved) p.sourceWalletId = resolved;
    }
    if ('destinationWalletId' in p || p.destinationWalletName || action.type === 'fund_investment_wallet') {
      const resolved = resolveWalletId(
        p.destinationWalletId || p.destinationWalletName,
        action.type === 'fund_investment_wallet' ? 'Investment' : undefined,
      );
      if (resolved) p.destinationWalletId = resolved;
    }

    // Resolve payrollId
    if (
      action.type === 'confirm_payroll' ||
      action.type === 'update_payroll' ||
      action.type === 'delete_payroll'
    ) {
      const rawId = String(p.payrollId || p.id || '').trim();
      if (!rawId || !payrolls.some((pr) => pr.id === rawId)) {
        const expected = payrolls.filter((pr) => pr.status === 'Expected');
        const dateHint = String(p.scheduledFor || p.confirmedDate || '').slice(0, 7);
        const byMonth = dateHint
          ? (expected.length > 0 ? expected : payrolls).find((pr) =>
              String(pr.scheduledFor || pr.date || '').startsWith(dateHint),
            )
          : undefined;
        const pick = byMonth || expected[0] || payrolls[0];
        if (pick?.id) p.payrollId = pick.id;
      }
    }

    // Resolve transactionId for update_transaction / delete_transaction
    if (action.type === 'update_transaction' || action.type === 'delete_transaction') {
      const rawId = String(p.transactionId || p.id || '').trim();
      if (!rawId || !uniqueTxs.some((t) => t.id === rawId)) {
        const hint = normStr(rawId || p.matchNote || p.notes || action.summary);
        let match: any;
        if (!rawId || /\b(last|latest|recent|most recent)\b/i.test(hint)) {
          match = uniqueTxs[0];
        } else {
          match =
            uniqueTxs.find((t) => normStr(t.note).includes(hint) && hint.length >= 3) ||
            uniqueTxs.find(
              (t) =>
                p.amount &&
                Math.abs(Number(t.amount) - Number(p.amount)) < 0.5 &&
                (!p.category || normalizeCategory(t.category || '') === p.category),
            ) ||
            uniqueTxs[0];
        }
        if (match?.id) p.transactionId = match.id;
      }
    }

    // Resolve subscriptionId
    if (
      action.type === 'pay_subscription' ||
      action.type === 'update_subscription' ||
      action.type === 'delete_subscription'
    ) {
      const resolved = resolveByName(subs, p.subscriptionId || p.id || p.name || action.summary, 'name');
      if (resolved) p.subscriptionId = resolved;
    }

    // Resolve debtId
    if (
      action.type === 'settle_debt' ||
      action.type === 'forgive_debt' ||
      action.type === 'delete_debt'
    ) {
      const pendingDebts = debts.filter((d) => !d.status || d.status === 'Pending');
      const pool = pendingDebts.length > 0 ? pendingDebts : debts;
      const resolved = resolveByName(
        pool,
        p.debtId || p.id || p.contactName || action.summary,
        'contactName',
      );
      if (resolved) p.debtId = resolved;
    }

    // Resolve goalId
    if (action.type === 'contribute_goal' || action.type === 'withdraw_goal') {
      const resolved = resolveByName(goals, p.goalId || p.id || p.name || action.summary, 'name');
      if (resolved) p.goalId = resolved;
    }

    // Resolve wishlistItemId
    if (action.type === 'purchase_wishlist_item') {
      const resolved = resolveByName(
        wishlistItems,
        p.wishlistItemId || p.itemId || p.name || action.summary,
        'name',
      );
      if (resolved) p.wishlistItemId = resolved;
    }

    // Resolve update_wallet target walletId
    if (action.type === 'update_wallet') {
      const raw = p.walletId || p.id || p.walletName || p.name;
      if (!isUuid(raw)) {
        const resolved = resolveWalletId(raw);
        if (resolved) p.walletId = resolved;
      }
    }

    // Default year/month for budget actions
    if (
      action.type === 'upsert_budget' ||
      action.type === 'rollover_budgets' ||
      action.type === 'apply_smart_pattern_budget'
    ) {
      const wantsNext = /\bnext month\b/i.test(summaryLower);
      if (!p.year || !Number.isFinite(Number(p.year))) {
        p.year = wantsNext ? nextYear : defaultYear;
      }
      if (!p.month || !Number.isFinite(Number(p.month))) {
        p.month = wantsNext ? nextMonth : defaultMonth;
      }
    }

    return {
      ...action,
      parameters: p,
    };
  });
}
