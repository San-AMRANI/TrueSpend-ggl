import type {
  FinancialReviewItem,
  FinancialRuleItem,
  JournalAuditSummary,
  SavedWhatIfScenario,
  StatementBatchWithRows,
  StatementImportRowRecord,
} from '../types';

export interface ParsedScenarioData {
  id: string;
  name: string;
  description: string;
  isApprovedPlan: boolean;
  baselineSnapshot: {
    startingCashMad?: number;
    startingNetWorthMad?: number;
    emergencyBufferMad?: number;
    [key: string]: unknown;
  };
  assumptions: {
    horizonMonths?: number;
    monthlyIncomeMad?: number;
    monthlyExpensesMad?: number;
    extraMonthlyDcaMad?: number;
    discretionaryCutPercent?: number;
    cancelReviewingSubs?: boolean;
    oneTimeShockMad?: number;
    incomeDeltaMad?: number;
    customEvents?: Array<{ label?: string; amountMad?: number; monthOffset?: number; kind?: string }>;
    [key: string]: unknown;
  };
  events: Array<{
    id?: string;
    label: string;
    amountMad: number;
    monthOffset: number;
    kind: 'one_time' | 'recurring' | 'shock' | string;
  }>;
  projectedSummary: {
    baselineNetWorth12m: number;
    simulatedNetWorth12m: number;
    lowest30dBalance: number;
    survivalRunwayDays: number;
    deltaVsBaselineMad: number;
  };
  updatedAt: string;
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

export function parseSavedScenario(scenario: SavedWhatIfScenario): ParsedScenarioData {
  const baselineSnapshot = safeJsonParse<Record<string, any>>(scenario.baselineSnapshotJson, {});
  const assumptions = safeJsonParse<Record<string, any>>(scenario.assumptionsJson, {});
  const events = safeJsonParse<any[]>(scenario.eventsJson, []);
  const summary = safeJsonParse<Record<string, any>>(scenario.projectedSummaryJson, {});

  const baselineNw = Number(summary.baselineNetWorth12m ?? summary.baselineNetWorth ?? 0) || 0;
  const simNw = Number(summary.simulatedNetWorth12m ?? summary.simulatedNetWorth ?? 0) || 0;

  return {
    id: scenario.id,
    name: scenario.name,
    description: scenario.description || '',
    isApprovedPlan: Boolean(scenario.isApprovedPlan),
    baselineSnapshot,
    assumptions,
    events: Array.isArray(events) ? events : [],
    projectedSummary: {
      baselineNetWorth12m: baselineNw,
      simulatedNetWorth12m: simNw,
      lowest30dBalance: Number(summary.lowest30dBalance ?? 0) || 0,
      survivalRunwayDays: Number(summary.survivalRunwayDays ?? 0) || 0,
      deltaVsBaselineMad: Number(summary.deltaVsBaselineMad ?? simNw - baselineNw) || 0,
    },
    updatedAt: scenario.updatedAt,
  };
}

export interface ParsedFinancialRule {
  conditions: Record<string, any>;
  actionPayload: Record<string, any>;
  conditionChips: string[];
  actionSummary: string;
}

export function parseFinancialRuleDetails(rule: FinancialRuleItem): ParsedFinancialRule {
  const conditions = safeJsonParse<Record<string, any>>(rule.conditionsJson, {});
  const actionPayload = safeJsonParse<Record<string, any>>(rule.actionPayloadJson, {});
  const chips: string[] = [];

  if (conditions.transactionType) chips.push(`Type: ${conditions.transactionType}`);
  if (conditions.minAmount !== undefined) chips.push(`Min: ${conditions.minAmount} MAD`);
  if (conditions.maxAmount !== undefined) chips.push(`Max: ${conditions.maxAmount} MAD`);
  if (conditions.thresholdMad !== undefined) chips.push(`Floor <= ${conditions.thresholdMad} MAD`);
  if (conditions.pacePercent !== undefined) chips.push(`Pace >= ${conditions.pacePercent}%`);
  if (conditions.withinDays !== undefined) chips.push(`Within ${conditions.withinDays}d`);
  if (conditions.category) chips.push(`Category: ${conditions.category}`);
  if (conditions.counterparty) chips.push(`Counterparty: ${conditions.counterparty}`);
  if (conditions.descriptionContains) chips.push(`Matches "${conditions.descriptionContains}"`);
  if (conditions.cooldownHours !== undefined) chips.push(`Cooldown ${conditions.cooldownHours}h`);
  if (chips.length === 0) chips.push('All matching trigger events');

  let actionSummary = rule.actionType.replace(/_/g, ' ');
  if (rule.actionType === 'send_notification') {
    actionSummary = `Notify: "${actionPayload.notificationTitle || rule.name}"`;
  } else if (rule.actionType === 'prepare_allocation') {
    actionSummary = `Draft ${actionPayload.percent ?? 20}% allocation -> ${actionPayload.target || 'Savings'}`;
  } else if (rule.actionType === 'suggest_category') {
    actionSummary = `Suggest category -> ${actionPayload.suggestedCategory || actionPayload.category || 'Reviewed'}`;
  } else if (rule.actionType === 'create_review_draft') {
    actionSummary = `Create Review Draft: ${actionPayload.description || rule.name}`;
  }

  return { conditions, actionPayload, conditionChips: chips, actionSummary };
}

export function normalizeStatementImportResult(raw: any): {
  batch: StatementBatchWithRows;
  rows: StatementImportRowRecord[];
} {
  const rows: StatementImportRowRecord[] = Array.isArray(raw?.rows) ? raw.rows : [];
  const batchRaw = raw?.batch || raw || {};
  const batch: StatementBatchWithRows = {
    id: String(batchRaw.id || ''),
    userId: String(batchRaw.userId || ''),
    walletId: batchRaw.walletId ?? null,
    fileName: String(batchRaw.fileName || 'statement.csv'),
    fileFormat: batchRaw.fileFormat || 'CSV',
    statementOpeningBalance: batchRaw.statementOpeningBalance ?? null,
    statementClosingBalance: batchRaw.statementClosingBalance ?? null,
    status: batchRaw.status || 'pending_review',
    totalRows: Number(batchRaw.totalRows ?? rows.length) || 0,
    matchedCount: Number(batchRaw.matchedCount ?? 0) || 0,
    unmatchedCount: Number(batchRaw.unmatchedCount ?? 0) || 0,
    ambiguousCount: Number(batchRaw.ambiguousCount ?? 0) || 0,
    duplicateCount: Number(batchRaw.duplicateCount ?? 0) || 0,
    reconciledVariance: batchRaw.reconciledVariance ?? '0',
    createdAt: String(batchRaw.createdAt || new Date().toISOString()),
    rows,
  };
  return { batch, rows };
}

export function buildReviewDecisionPayload(input: {
  action: 'post_transaction' | 'link_existing' | 'reject' | 'mark_duplicate';
  item?: FinancialReviewItem;
  walletId?: string;
  category?: string;
  amount?: number;
  description?: string;
  linkedTransactionId?: string;
  decisionNotes?: string;
}) {
  return {
    action: input.action,
    ...(input.walletId ? { walletId: input.walletId } : {}),
    ...(input.category ? { category: input.category } : {}),
    ...(input.amount !== undefined && Number.isFinite(input.amount) ? { amount: input.amount } : {}),
    ...(input.description ? { description: input.description.trim() } : {}),
    ...(input.linkedTransactionId ? { linkedTransactionId: input.linkedTransactionId } : {}),
    ...(input.decisionNotes ? { decisionNotes: input.decisionNotes.trim() } : {}),
  };
}

export function buildPayrollCreatePayload(input: {
  scheduledFor: string;
  amount: number;
  walletId?: string | null;
}) {
  return {
    scheduledFor: input.scheduledFor,
    amount: input.amount,
    ...(input.walletId ? { walletId: input.walletId } : {}),
  };
}

export function buildPayrollUpdatePayload(input: {
  scheduledFor?: string;
  amount?: number;
  walletId?: string | null;
}) {
  return {
    ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {}),
    ...(input.amount !== undefined && Number.isFinite(input.amount) ? { amount: input.amount } : {}),
    ...(input.walletId !== undefined ? { walletId: input.walletId || null } : {}),
  };
}

export function buildPayrollConfirmPayload(input: {
  confirmedAmount?: number;
  confirmedDate?: string;
  walletId?: string;
  varianceNotes?: string;
}) {
  return {
    ...(input.confirmedAmount !== undefined && Number.isFinite(input.confirmedAmount)
      ? { confirmedAmount: input.confirmedAmount }
      : {}),
    ...(input.confirmedDate ? { confirmedDate: input.confirmedDate } : {}),
    ...(input.walletId ? { walletId: input.walletId } : {}),
    ...(input.varianceNotes ? { varianceNotes: input.varianceNotes.trim() } : {}),
  };
}

const toFiniteNumber = (value: unknown, fallback = 0): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

export function normalizeJournalAuditSummary(raw: any): JournalAuditSummary {
  const src = raw && typeof raw === 'object' ? raw : {};
  const recentEntries = Array.isArray(src.recentEntries) ? src.recentEntries : [];
  const rawComparison = Array.isArray(src.walletComparison) ? src.walletComparison : [];

  const computedTotalLines = recentEntries.reduce(
    (sum: number, entry: any) => sum + (Array.isArray(entry?.lines) ? entry.lines.length : 0),
    0
  );
  const totalDebitsMad = toFiniteNumber(src.totalDebitsMad, 0);
  const totalCreditsMad = toFiniteNumber(src.totalCreditsMad, 0);
  const imbalancedEntriesCount = toFiniteNumber(src.imbalancedEntriesCount, 0);
  const isSystemBalanced =
    typeof src.isSystemBalanced === 'boolean'
      ? src.isSystemBalanced
      : typeof src.isLedgerBalanced === 'boolean'
      ? src.isLedgerBalanced
      : Math.abs(totalDebitsMad - totalCreditsMad) < 0.02 && imbalancedEntriesCount === 0;

  return {
    totalEntries: toFiniteNumber(src.totalEntries, 0),
    totalLines: toFiniteNumber(src.totalLines, computedTotalLines),
    totalDebitsMad,
    totalCreditsMad,
    isSystemBalanced,
    imbalancedEntriesCount,
    backfilledEntriesCount: toFiniteNumber(
      src.backfilledEntriesCount ?? src.estimatedBackfillCount,
      0
    ),
    reversedEntriesCount: toFiniteNumber(src.reversedEntriesCount ?? src.reversalCount, 0),
    walletComparison: rawComparison.map((wc: any) => {
      const legacyBalanceMad = toFiniteNumber(wc?.legacyBalanceMad ?? wc?.legacyBalance, 0);
      const journalComputedBalanceMad = toFiniteNumber(
        wc?.journalComputedBalanceMad ?? wc?.journalBalance,
        0
      );
      const discrepancyMad = toFiniteNumber(
        wc?.discrepancyMad ?? wc?.variance,
        Number((journalComputedBalanceMad - legacyBalanceMad).toFixed(2))
      );
      return {
        walletId: String(wc?.walletId || ''),
        walletName: String(wc?.walletName || 'Wallet'),
        walletType: String(wc?.walletType || 'Bank'),
        accountSubtype: String(wc?.accountSubtype || 'Checking'),
        currency: String(wc?.currency || 'MAD'),
        legacyBalanceMad,
        journalDeltaMad: toFiniteNumber(wc?.journalDeltaMad, 0),
        journalComputedBalanceMad,
        discrepancyMad,
      };
    }),
    recentEntries,
  };
}

export type FinancialRuleConditionField =
  | 'minAmount'
  | 'counterparty'
  | 'category'
  | 'thresholdMad'
  | 'pacePercent'
  | 'withinDays';

const NUMERIC_RULE_FIELDS: ReadonlySet<FinancialRuleConditionField> = new Set([
  'minAmount',
  'thresholdMad',
  'pacePercent',
  'withinDays',
]);

export function buildFinancialRulePayload(input: {
  name: string;
  triggerType: string;
  condField: FinancialRuleConditionField;
  condVal: string;
  actionType: string;
  cooldownHours?: number;
}):
  | {
      ok: true;
      payload: {
        name: string;
        triggerType: string;
        conditions: Record<string, unknown>;
        actionType: string;
        actionPayload: Record<string, unknown>;
        approvalPolicy: 'notify_only' | 'draft_for_approval';
      };
    }
  | { ok: false; error: string } {
  const cleanName = String(input.name || '').trim();
  if (!cleanName) {
    return { ok: false, error: 'Please enter a Rule Name before saving.' };
  }

  const cleanVal = String(input.condVal || '').trim();
  if (!cleanVal) {
    return { ok: false, error: 'Please enter a condition value (for example, 1000 or Uber).' };
  }

  const isNumericField = NUMERIC_RULE_FIELDS.has(input.condField);
  let parsedConditionValue: number | string = cleanVal;
  if (isNumericField) {
    const normalizedNum = Number(cleanVal.replace(/,/g, ''));
    if (!Number.isFinite(normalizedNum) || normalizedNum < 0) {
      return {
        ok: false,
        error: 'Please enter a valid non-negative number for this numeric condition.',
      };
    }
    parsedConditionValue = normalizedNum;
  }

  const cooldown =
    typeof input.cooldownHours === 'number' && Number.isFinite(input.cooldownHours)
      ? Math.max(0, input.cooldownHours)
      : 24;

  return {
    ok: true,
    payload: {
      name: cleanName,
      triggerType: input.triggerType,
      conditions: {
        cooldownHours: cooldown,
        [input.condField]: parsedConditionValue,
      },
      actionType: input.actionType,
      actionPayload:
        input.actionType === 'prepare_allocation'
          ? { percent: 20, target: 'Savings' }
          : { amount: 500 },
      approvalPolicy:
        input.actionType === 'send_notification' ? 'notify_only' : 'draft_for_approval',
    },
  };
}

