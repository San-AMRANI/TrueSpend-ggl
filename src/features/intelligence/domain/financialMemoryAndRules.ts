/**
 * Pure Financial Memory & Automation Rule Dry-Run / Replay Engine (Roadmap §9.3 + §9.5)
 *
 * - Extracts deterministic, inspectable learned patterns (payroll range & payday day,
 *   regular bill cadences, recurring merchants, typical category baselines).
 * - Supports non-destructive user Confirm / Edit / Disable overrides.
 * - Previews IF/THEN automation rules against historical transactions with strict
 *   separation between notification-only and money-mutating rules plus execution caps.
 */

import { buildMerchantIntelligenceSuite, type MerchantLedgerTx } from '../../merchants/domain/merchantAnalytics.js';
import { normalizeCategory } from '../../../lib/categories.js';

export type LearnedPatternStatus = 'inferred' | 'confirmed' | 'disabled';

export type LearnedPatternCategory =
  | 'payroll_cadence'
  | 'bill_cadence'
  | 'recurring_merchant'
  | 'category_baseline';

export interface LearnedFinancialPattern {
  id: string;
  category: LearnedPatternCategory;
  title: string;
  summary: string;
  valueLabel: string;
  numericValue?: number;
  status: LearnedPatternStatus;
  provenance: string;
  sampleCount: number;
  confidence: 'high' | 'medium' | 'low';
  lastUpdatedIso: string;
}

export interface PatternOverrideEntry {
  status?: LearnedPatternStatus;
  customValueLabel?: string;
  updatedAt: string;
}

export type PatternOverrideMap = Record<string, PatternOverrideEntry>;

export interface MemoryTransactionLike {
  id: string;
  amount: number | string;
  type: string;
  category?: string | null;
  notes?: string | null;
  walletId?: string | null;
  reimbursableAmount?: number | string | null;
  createdAt: string;
}

export interface MemoryPayrollLike {
  id: string;
  title?: string;
  scheduledFor: string;
  amount: number | string;
  confirmedAmount?: number | string | null;
  status?: string;
}

export interface MemorySubscriptionLike {
  id: string;
  name: string;
  amount: number | string;
  billingCycle?: string;
  status: string;
}

export interface MemoryWalletLike {
  id: string;
  name: string;
}

function toNum(v: number | string | null | undefined): number {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? '0'));
  return Number.isFinite(n) ? n : 0;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function extractLearnedFinancialPatterns(input: {
  transactions: ReadonlyArray<MemoryTransactionLike>;
  payrolls: ReadonlyArray<MemoryPayrollLike>;
  subscriptions: ReadonlyArray<MemorySubscriptionLike>;
  wallets?: ReadonlyArray<MemoryWalletLike>;
  nowIso?: string;
}): LearnedFinancialPattern[] {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const patterns: LearnedFinancialPattern[] = [];

  // 1. Usual Payroll Range & Typical Payday
  const confirmedPayrolls = (input.payrolls || []).filter((p) => {
    const st = String(p.status || '').toLowerCase();
    return st === 'confirmed' || st === 'matched' || st === 'received';
  });
  if (confirmedPayrolls.length > 0) {
    const amounts = confirmedPayrolls
      .map((p) => toNum(p.confirmedAmount ?? p.amount))
      .filter((a) => a > 0);
    const days = confirmedPayrolls
      .map((p) => new Date(p.scheduledFor).getUTCDate())
      .filter((d) => Number.isFinite(d) && d >= 1 && d <= 31);

    if (amounts.length > 0) {
      const minAmt = Math.min(...amounts);
      const maxAmt = Math.max(...amounts);
      const medAmt = median(amounts);
      const typicalDay = days.length > 0 ? Math.round(median(days)) : null;

      patterns.push({
        id: 'pattern:payroll_range',
        category: 'payroll_cadence',
        title: 'Usual Payroll Range & Payday',
        summary:
          typicalDay !== null
            ? `Typically arrives around day ${typicalDay} of each month.`
            : 'Derived from your confirmed salary inflows.',
        valueLabel:
          minAmt === maxAmt
            ? `${medAmt.toFixed(0)} MAD${typicalDay ? ` · Day ${typicalDay}` : ''}`
            : `${minAmt.toFixed(0)}–${maxAmt.toFixed(0)} MAD (median ${medAmt.toFixed(0)})${
                typicalDay ? ` · Day ${typicalDay}` : ''
              }`,
        numericValue: Math.round(medAmt),
        status: 'inferred',
        provenance: `Learned from ${amounts.length} confirmed payroll record${amounts.length > 1 ? 's' : ''}`,
        sampleCount: amounts.length,
        confidence: amounts.length >= 3 ? 'high' : amounts.length === 2 ? 'medium' : 'low',
        lastUpdatedIso: nowIso,
      });
    }
  }

  // 2. Regular Bill Cadences from active subscriptions
  const activeSubs = (input.subscriptions || []).filter(
    (s) => String(s.status || '').toLowerCase() === 'active'
  );
  if (activeSubs.length > 0) {
    const monthlyTotal = activeSubs.reduce((sum, s) => {
      const amt = toNum(s.amount);
      const cycle = String(s.billingCycle || 'monthly').toLowerCase();
      if (cycle === 'yearly' || cycle === 'annual') return sum + amt / 12;
      if (cycle === 'quarterly') return sum + amt / 3;
      if (cycle === 'weekly') return sum + amt * 4.33;
      return sum + amt;
    }, 0);

    patterns.push({
      id: 'pattern:bill_cadence_total',
      category: 'bill_cadence',
      title: 'Regular Recurring Bills Baseline',
      summary: `${activeSubs.length} active recurring commitment${activeSubs.length > 1 ? 's' : ''} normalized to monthly run-rate.`,
      valueLabel: `${monthlyTotal.toFixed(0)} MAD / month`,
      numericValue: Math.round(monthlyTotal),
      status: 'inferred',
      provenance: `Derived from ${activeSubs.length} active subscription${activeSubs.length > 1 ? 's' : ''}`,
      sampleCount: activeSubs.length,
      confidence: activeSubs.length >= 2 ? 'high' : 'medium',
      lastUpdatedIso: nowIso,
    });
  }

  // 3. Top Recurring Merchants (via pure Merchant Intelligence suite)
  const walletNameMap = new Map((input.wallets || []).map((w) => [w.id, w.name]));
  const merchantInputs: MerchantLedgerTx[] = (input.transactions || []).map((tx) => ({
    id: tx.id,
    type: tx.type,
    amount: toNum(tx.amount),
    reimbursableAmount: toNum(tx.reimbursableAmount),
    category: tx.category || '',
    notes: tx.notes || '',
    walletId: tx.walletId || null,
    walletName: tx.walletId ? walletNameMap.get(tx.walletId) || null : null,
    createdAt: tx.createdAt,
  }));

  const suite = buildMerchantIntelligenceSuite(merchantInputs, []);
  const topMerchants = suite.merchants
    .filter((m) => m.txCount >= 2 && m.netSpendMad > 0)
    .slice(0, 3);

  for (const m of topMerchants) {
    patterns.push({
      id: `pattern:merchant:${m.merchantKey}`,
      category: 'recurring_merchant',
      title: `Common Merchant: ${m.canonicalName}`,
      summary: m.recurring.isLikelyRecurring
        ? m.recurring.evidence
        : `Visited ${m.txCount} times with average ticket ${m.averageTicketMad.toFixed(0)} MAD.`,
      valueLabel: `${m.averageTicketMad.toFixed(0)} MAD avg · ${m.txCount}x`,
      numericValue: Math.round(m.averageTicketMad),
      status: 'inferred',
      provenance: `Matched ${m.txCount} ledger transactions (${m.primaryCategory})`,
      sampleCount: m.txCount,
      confidence: m.txCount >= 4 ? 'high' : 'medium',
      lastUpdatedIso: nowIso,
    });
  }

  // 4. Typical Category Spend Baselines (monthly grouped median across observed months)
  const catMonthTotals = new Map<string, Map<string, number>>();
  for (const tx of input.transactions || []) {
    if (tx.type !== 'Expense') continue;
    const cat = normalizeCategory(tx.category || '');
    if (!cat || cat === 'Uncategorized') continue;
    const net = Math.max(0, toNum(tx.amount) - toNum(tx.reimbursableAmount));
    if (net <= 0) continue;
    const ym = String(tx.createdAt || '').slice(0, 7);
    if (!ym) continue;
    if (!catMonthTotals.has(cat)) catMonthTotals.set(cat, new Map());
    const monthMap = catMonthTotals.get(cat)!;
    monthMap.set(ym, (monthMap.get(ym) || 0) + net);
  }

  const topCategories = [...catMonthTotals.entries()]
    .map(([category, monthMap]) => {
      const vals = [...monthMap.values()];
      return {
        category,
        months: vals.length,
        medianSpend: median(vals),
      };
    })
    .filter((c) => c.medianSpend >= 50)
    .sort((a, b) => b.medianSpend - a.medianSpend)
    .slice(0, 3);

  for (const c of topCategories) {
    patterns.push({
      id: `pattern:category:${c.category}`,
      category: 'category_baseline',
      title: `Typical ${c.category} Baseline`,
      summary: `Median monthly net spend excluding reimbursements across ${c.months} active period${c.months > 1 ? 's' : ''}.`,
      valueLabel: `${c.medianSpend.toFixed(0)} MAD / cycle`,
      numericValue: Math.round(c.medianSpend),
      status: 'inferred',
      provenance: `Calculated from ${c.months} historical month${c.months > 1 ? 's' : ''} of net expenses`,
      sampleCount: c.months,
      confidence: c.months >= 3 ? 'high' : c.months === 2 ? 'medium' : 'low',
      lastUpdatedIso: nowIso,
    });
  }

  return patterns;
}

export function mergePatternOverrides(
  patterns: ReadonlyArray<LearnedFinancialPattern>,
  overrides: PatternOverrideMap
): LearnedFinancialPattern[] {
  return patterns.map((p) => {
    const ov = overrides[p.id];
    if (!ov) return p;
    return {
      ...p,
      status: ov.status ?? p.status,
      valueLabel: ov.customValueLabel?.trim() ? ov.customValueLabel.trim() : p.valueLabel,
      lastUpdatedIso: ov.updatedAt || p.lastUpdatedIso,
    };
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// Phase 9.5 — Automation Rule Dry-Run Preview & Safe Replay Engine
// ═══════════════════════════════════════════════════════════════════════════

export type RuleSafetyClass = 'notification_only' | 'money_mutating';
export type RuleMatchField = 'merchant' | 'category' | 'amount' | 'wallet' | 'type';
export type RuleMatchOperator = 'contains' | 'equals' | 'gt' | 'lt';

export interface DryRunRuleDraft {
  id?: string;
  name: string;
  field: RuleMatchField;
  operator: RuleMatchOperator;
  value: string;
  actionLabel: string;
  safetyClass: RuleSafetyClass;
  maxExecutionsPerCycle: number;
  isPaused?: boolean;
}

export interface RuleDryRunMatchSample {
  txId: string;
  date: string;
  merchant: string;
  category: string;
  amountMad: number;
  walletName: string;
  proposedEffect: string;
}

export interface RuleDryRunPreviewResult {
  matchedCount: number;
  totalEvaluated: number;
  capped: boolean;
  effectiveExecutionCount: number;
  safetyClass: RuleSafetyClass;
  requiresExplicitApproval: boolean;
  safetyNote: string;
  sampleMatches: RuleDryRunMatchSample[];
  auditPreview: string;
}

export function previewRuleDryRun(
  rule: DryRunRuleDraft,
  transactions: ReadonlyArray<MemoryTransactionLike>,
  wallets: ReadonlyArray<MemoryWalletLike> = []
): RuleDryRunPreviewResult {
  const walletNameMap = new Map(wallets.map((w) => [w.id, w.name]));
  const needle = String(rule.value || '').trim().toLowerCase();
  const numericNeedle = Number.parseFloat(needle);
  const cap = Math.max(1, Math.min(100, Math.floor(rule.maxExecutionsPerCycle || 5)));

  const matched: RuleDryRunMatchSample[] = [];

  for (const tx of transactions || []) {
    const amount = toNum(tx.amount);
    const walletName = tx.walletId ? walletNameMap.get(tx.walletId) || 'Wallet' : 'Unassigned';
    const merchant = String(tx.notes || tx.category || 'Transaction').trim();
    const category = normalizeCategory(tx.category || '');
    const type = String(tx.type || '');

    let isMatch = false;

    if (!needle) {
      isMatch = false;
    } else if (rule.field === 'amount') {
      if (Number.isFinite(numericNeedle)) {
        if (rule.operator === 'gt') isMatch = amount > numericNeedle;
        else if (rule.operator === 'lt') isMatch = amount < numericNeedle;
        else isMatch = Math.abs(amount - numericNeedle) < 0.01;
      }
    } else {
      const rawCat = String(tx.category || '').toLowerCase();
      const targetStr =
        rule.field === 'merchant'
          ? merchant.toLowerCase()
          : rule.field === 'category'
          ? `${rawCat} ${category.toLowerCase()}`.trim()
          : rule.field === 'wallet'
          ? walletName.toLowerCase()
          : type.toLowerCase();

      if (rule.operator === 'equals') {
        isMatch =
          rule.field === 'category'
            ? rawCat === needle || category.toLowerCase() === needle
            : targetStr === needle;
      } else {
        isMatch = targetStr.includes(needle);
      }
    }

    if (isMatch) {
      matched.push({
        txId: tx.id,
        date: String(tx.createdAt || '').slice(0, 10),
        merchant,
        category,
        amountMad: amount,
        walletName,
        proposedEffect:
          rule.safetyClass === 'money_mutating'
            ? `[Approval Required] ${rule.actionLabel || 'Transfer / Allocate'}`
            : `[Alert Only] ${rule.actionLabel || 'Send Notification'}`,
      });
    }
  }

  const capped = matched.length > cap;
  const effectiveExecutionCount = Math.min(matched.length, cap);
  const requiresExplicitApproval = rule.safetyClass === 'money_mutating';

  const safetyNote = requiresExplicitApproval
    ? `Money-mutating rule: will NEVER auto-transfer silently — queued for approval and capped at ${cap} run${cap > 1 ? 's' : ''} per cycle.`
    : `Notification-only rule: read-only alert/tag preview with zero wallet balance mutation (capped at ${cap}/cycle).`;

  return {
    matchedCount: matched.length,
    totalEvaluated: transactions.length,
    capped,
    effectiveExecutionCount,
    safetyClass: rule.safetyClass,
    requiresExplicitApproval,
    safetyNote,
    sampleMatches: matched.slice(0, 8),
    auditPreview: `Dry-run "${rule.name || 'Untitled Rule'}": ${matched.length} historical match${
      matched.length === 1 ? '' : 'es'
    } across ${transactions.length} transactions (${effectiveExecutionCount} within cap of ${cap}).`,
  };
}

export interface ReplayRuleLogLike {
  id: string;
  ruleId: string;
  status: string;
  idempotencyKey?: string | null;
  message?: string | null;
}

export function evaluateSafeRuleReplay(
  targetLog: ReplayRuleLogLike,
  allLogs: ReadonlyArray<ReplayRuleLogLike>
): {
  canReplay: boolean;
  reason: string;
  replayIdempotencyKey: string;
} {
  const status = String(targetLog.status || '').toLowerCase();
  if (status === 'executed' || status === 'success') {
    return {
      canReplay: false,
      reason: 'This run already succeeded — blocked to prevent duplicate execution.',
      replayIdempotencyKey: targetLog.idempotencyKey || `replay:${targetLog.id}`,
    };
  }

  const baseKey = targetLog.idempotencyKey || `rule:${targetLog.ruleId}:log:${targetLog.id}`;
  const alreadyReplayedOk = allLogs.some(
    (l) =>
      l.id !== targetLog.id &&
      (l.idempotencyKey === baseKey || l.idempotencyKey === `${baseKey}:replay`) &&
      (String(l.status).toLowerCase() === 'executed' || String(l.status).toLowerCase() === 'success')
  );

  if (alreadyReplayedOk) {
    return {
      canReplay: false,
      reason: 'A subsequent idempotent replay already succeeded.',
      replayIdempotencyKey: `${baseKey}:replay`,
    };
  }

  return {
    canReplay: true,
    reason: 'Eligible for single idempotent replay with original safety guardrails.',
    replayIdempotencyKey: `${baseKey}:replay`,
  };
}
