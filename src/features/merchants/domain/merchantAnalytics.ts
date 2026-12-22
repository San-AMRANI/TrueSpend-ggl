/**
 * Phase 6 — Merchant Intelligence Pure Domain Engine (ADR-008).
 *
 * Pure, framework-free domain module (zero React, Express, or DOM dependencies).
 * Provides:
 * - Versioned deterministic merchant normalization honoring user-scoped aliases
 *   without ever mutating raw transaction descriptions.
 * - Gross vs net spend analytics (excluding transfers from consumption, preserving refunds).
 * - Median, average, largest ticket, wallet/category breakdowns, and comparable period deltas.
 * - Deterministic recurring cadence detection and neutral, explainable statistical anomalies.
 */

import { normalizeCategory } from '../../../lib/categories.js';
import { addMoney, roundMoney, subMoney } from '../../../lib/money.js';
import { normalizeMerchantName } from '../../../lib/merchantIntelligence.js';

export const MERCHANT_NORMALIZER_VERSION = '2.0.0';

export interface UserMerchantAliasRule {
  id: string;
  canonicalName: string;
  normalizedName?: string | null;
  aliases: string[];
  defaultCategory?: string | null;
  counterpartyType?: string | null;
}

export interface MerchantLedgerTx {
  id: string;
  amount: number | string;
  nativeAmount?: number | string | null;
  currency?: string | null;
  type: string;
  category?: string | null;
  notes?: string | null;
  walletId?: string | null;
  walletName?: string | null;
  reimbursableAmount?: number | string | null;
  createdAt: string;
  counterpartyId?: string | null;
}

export interface MerchantResolutionResult {
  canonicalName: string;
  normalizedKey: string;
  matchSource: 'counterparty_id' | 'confirmed_alias' | 'deterministic_rule' | 'category_fallback';
  confidence: number;
  matchedCounterpartyId: string | null;
  matcherVersion: string;
  rawDescription: string;
}

export interface MerchantRecurringSignal {
  isLikelyRecurring: boolean;
  cadence: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'none';
  observationCount: number;
  medianIntervalDays: number | null;
  typicalAmountMad: number;
  priceChangePct: number | null;
  confidence: number;
  evidence: string;
}

export interface MerchantAnomalyObservation {
  transactionId: string;
  date: string;
  amountMad: number;
  baselineMedianMad: number;
  ratioToMedian: number;
  severity: 'notice' | 'elevated';
  reason: string;
}

export interface MerchantProfileAnalytics {
  merchantKey: string;
  canonicalName: string;
  counterpartyId: string | null;
  rawVariants: string[];
  primaryCategory: string;
  grossOutflowMad: number;
  reimbursedMad: number;
  refundsMad: number;
  netSpendMad: number;
  txCount: number;
  averageTicketMad: number;
  medianTicketMad: number;
  largestTxMad: number;
  firstDate: string;
  lastDate: string;
  current30dNetMad: number;
  prior30dNetMad: number;
  periodChangePct: number | null;
  periodComparisonLabel: string;
  categoryBreakdown: Array<{ category: string; amountMad: number; count: number }>;
  walletBreakdown: Array<{ walletId: string; walletName: string; amountMad: number; count: number }>;
  recurring: MerchantRecurringSignal;
  anomalies: MerchantAnomalyObservation[];
  insights: string[];
  recentTransactionIds: string[];
}

export interface MerchantIntelligenceSuite {
  normalizerVersion: string;
  merchants: MerchantProfileAnalytics[];
  totalMerchants: number;
  totalTrackedNetSpendMad: number;
  recurringCandidatesCount: number;
  anomaliesCount: number;
}

function normalizeLookupToken(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Resolves a transaction's canonical merchant identity non-destructively.
 * Priority: explicit counterpartyId -> user-scoped confirmed alias -> deterministic rule.
 */
export function resolveMerchantIdentity(
  tx: Pick<MerchantLedgerTx, 'notes' | 'category' | 'counterpartyId'>,
  userRules: ReadonlyArray<UserMerchantAliasRule> = []
): MerchantResolutionResult {
  const rawDescription = (tx.notes || '').trim();
  const normRaw = normalizeLookupToken(rawDescription);

  if (tx.counterpartyId) {
    const direct = userRules.find((r) => r.id === tx.counterpartyId);
    if (direct) {
      return {
        canonicalName: direct.canonicalName,
        normalizedKey: normalizeLookupToken(direct.canonicalName),
        matchSource: 'counterparty_id',
        confidence: 1,
        matchedCounterpartyId: direct.id,
        matcherVersion: MERCHANT_NORMALIZER_VERSION,
        rawDescription,
      };
    }
  }

  if (normRaw) {
    for (const rule of userRules) {
      const candidates = [rule.canonicalName, ...(rule.aliases || [])]
        .map(normalizeLookupToken)
        .filter((c) => c.length >= 2);
      if (candidates.some((cand) => normRaw === cand || normRaw.includes(cand))) {
        return {
          canonicalName: rule.canonicalName,
          normalizedKey: normalizeLookupToken(rule.canonicalName),
          matchSource: 'confirmed_alias',
          confidence: 0.96,
          matchedCounterpartyId: rule.id,
          matcherVersion: MERCHANT_NORMALIZER_VERSION,
          rawDescription,
        };
      }
    }
  }

  const canonical = normalizeMerchantName(rawDescription, tx.category);
  const usedFallback = !rawDescription;
  return {
    canonicalName: canonical,
    normalizedKey: normalizeLookupToken(canonical) || 'general',
    matchSource: usedFallback ? 'category_fallback' : 'deterministic_rule',
    confidence: usedFallback ? 0.5 : 0.82,
    matchedCounterpartyId: null,
    matcherVersion: MERCHANT_NORMALIZER_VERSION,
    rawDescription,
  };
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return roundMoney(sorted[mid], 2);
  return roundMoney((sorted[mid - 1] + sorted[mid]) / 2, 2);
}

function detectRecurringSignal(
  entries: Array<{ ms: number; amountMad: number }>
): MerchantRecurringSignal {
  if (entries.length < 3) {
    return {
      isLikelyRecurring: false,
      cadence: 'none',
      observationCount: entries.length,
      medianIntervalDays: null,
      typicalAmountMad: computeMedian(entries.map((e) => e.amountMad)),
      priceChangePct: null,
      confidence: 0,
      evidence: 'Fewer than 3 observations — not enough history for cadence detection.',
    };
  }

  const sorted = [...entries].sort((a, b) => a.ms - b.ms);
  const intervals: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const days = (sorted[i].ms - sorted[i - 1].ms) / 86_400_000;
    if (days >= 1) intervals.push(days);
  }

  if (intervals.length < 2) {
    return {
      isLikelyRecurring: false,
      cadence: 'none',
      observationCount: entries.length,
      medianIntervalDays: null,
      typicalAmountMad: computeMedian(entries.map((e) => e.amountMad)),
      priceChangePct: null,
      confidence: 0,
      evidence: 'Transactions occurred too close together to indicate a billing cadence.',
    };
  }

  const medianInterval = Math.round(computeMedian(intervals));
  let cadence: MerchantRecurringSignal['cadence'] = 'none';
  let tolerance = 0;

  if (medianInterval >= 6 && medianInterval <= 8) {
    cadence = 'weekly';
    tolerance = 2;
  } else if (medianInterval >= 12 && medianInterval <= 16) {
    cadence = 'biweekly';
    tolerance = 3;
  } else if (medianInterval >= 26 && medianInterval <= 35) {
    cadence = 'monthly';
    tolerance = 5;
  } else if (medianInterval >= 82 && medianInterval <= 98) {
    cadence = 'quarterly';
    tolerance = 10;
  }

  if (cadence === 'none') {
    return {
      isLikelyRecurring: false,
      cadence: 'none',
      observationCount: entries.length,
      medianIntervalDays: medianInterval,
      typicalAmountMad: computeMedian(entries.map((e) => e.amountMad)),
      priceChangePct: null,
      confidence: 0.2,
      evidence: `Irregular visits (median gap ${medianInterval} days).`,
    };
  }

  const consistentGaps = intervals.filter(
    (gap) => Math.abs(gap - medianInterval) <= tolerance
  ).length;
  const consistencyRatio = consistentGaps / intervals.length;

  const amounts = sorted.map((e) => e.amountMad);
  const typicalAmountMad = computeMedian(amounts);
  const lastAmount = amounts[amounts.length - 1];
  const priorBaseline = computeMedian(amounts.slice(0, -1));
  const priceChangePct =
    priorBaseline > 0 && amounts.length >= 3
      ? Math.round(((lastAmount - priorBaseline) / priorBaseline) * 100)
      : null;

  const isLikelyRecurring = consistencyRatio >= 0.6;
  const confidence = Number(
    Math.min(0.95, consistencyRatio * 0.75 + Math.min(entries.length, 6) * 0.035).toFixed(2)
  );

  return {
    isLikelyRecurring,
    cadence: isLikelyRecurring ? cadence : 'none',
    observationCount: entries.length,
    medianIntervalDays: medianInterval,
    typicalAmountMad,
    priceChangePct: priceChangePct !== null && Math.abs(priceChangePct) >= 5 ? priceChangePct : null,
    confidence,
    evidence: isLikelyRecurring
      ? `Observed ${entries.length} ${cadence} charges (~${medianInterval}d apart, typical ${typicalAmountMad.toFixed(0)} MAD).`
      : `Repeated merchant visits with variable spacing (median ${medianInterval}d).`,
  };
}

/**
 * Builds explainable, user-scoped Merchant Intelligence profiles from ledger transactions.
 * Internal transfers are strictly excluded from merchant consumption totals.
 */
export function buildMerchantIntelligenceSuite(
  transactions: ReadonlyArray<MerchantLedgerTx>,
  userRules: ReadonlyArray<UserMerchantAliasRule> = [],
  options: { nowMs?: number } = {}
): MerchantIntelligenceSuite {
  const nowMs = options.nowMs ?? Date.now();
  const dayMs = 86_400_000;
  const current30Start = nowMs - 30 * dayMs;
  const prior30Start = nowMs - 60 * dayMs;

  type Bucket = {
    merchantKey: string;
    canonicalName: string;
    counterpartyId: string | null;
    rawVariants: Set<string>;
    grossOutflowMad: number;
    reimbursedMad: number;
    refundsMad: number;
    netSpendMad: number;
    current30dNetMad: number;
    prior30dNetMad: number;
    txEntries: Array<{
      id: string;
      ms: number;
      date: string;
      amountMad: number;
      netMad: number;
    }>;
    catMap: Map<string, { amountMad: number; count: number }>;
    walletMap: Map<string, { walletName: string; amountMad: number; count: number }>;
  };

  const buckets = new Map<string, Bucket>();

  for (const tx of transactions) {
    // Strictly exclude internal transfers and debt repayments from merchant consumption
    if (tx.type === 'Transfer' || tx.type === 'Debt Repayment') continue;

    const amountMad = Math.abs(roundMoney(tx.amount, 2));
    if (amountMad <= 0) continue;

    const ms = Date.parse(tx.createdAt);
    if (!Number.isFinite(ms)) continue;
    const dateStr = new Date(ms).toISOString().slice(0, 10);

    const isRefundIncome =
      tx.type === 'Income' &&
      /refund|remboursement|cashback|chargeback|avoir/i.test(
        `${tx.notes || ''} ${tx.category || ''}`
      );
    if (tx.type !== 'Expense' && !isRefundIncome) continue;

    const resolved = resolveMerchantIdentity(tx, userRules);
    let bucket = buckets.get(resolved.normalizedKey);
    if (!bucket) {
      bucket = {
        merchantKey: resolved.normalizedKey,
        canonicalName: resolved.canonicalName,
        counterpartyId: resolved.matchedCounterpartyId,
        rawVariants: new Set<string>(),
        grossOutflowMad: 0,
        reimbursedMad: 0,
        refundsMad: 0,
        netSpendMad: 0,
        current30dNetMad: 0,
        prior30dNetMad: 0,
        txEntries: [],
        catMap: new Map(),
        walletMap: new Map(),
      };
      buckets.set(resolved.normalizedKey, bucket);
    }

    if (resolved.matchedCounterpartyId && !bucket.counterpartyId) {
      bucket.counterpartyId = resolved.matchedCounterpartyId;
    }
    if (resolved.rawDescription) {
      bucket.rawVariants.add(resolved.rawDescription);
    }

    if (isRefundIncome) {
      bucket.refundsMad = addMoney(bucket.refundsMad, amountMad, 2);
      bucket.netSpendMad = Math.max(0, subMoney(bucket.netSpendMad, amountMad, 2));
      continue;
    }

    const reimb = Math.min(amountMad, Math.max(0, roundMoney(tx.reimbursableAmount ?? 0, 2)));
    const netMad = Math.max(0, subMoney(amountMad, reimb, 2));

    bucket.grossOutflowMad = addMoney(bucket.grossOutflowMad, amountMad, 2);
    bucket.reimbursedMad = addMoney(bucket.reimbursedMad, reimb, 2);
    bucket.netSpendMad = addMoney(bucket.netSpendMad, netMad, 2);

    if (ms >= current30Start && ms <= nowMs + dayMs) {
      bucket.current30dNetMad = addMoney(bucket.current30dNetMad, netMad, 2);
    } else if (ms >= prior30Start && ms < current30Start) {
      bucket.prior30dNetMad = addMoney(bucket.prior30dNetMad, netMad, 2);
    }

    bucket.txEntries.push({
      id: tx.id,
      ms,
      date: dateStr,
      amountMad,
      netMad,
    });

    const cat = normalizeCategory(tx.category || '') || '📦 Others';
    const catAcc = bucket.catMap.get(cat) || { amountMad: 0, count: 0 };
    catAcc.amountMad = addMoney(catAcc.amountMad, netMad, 2);
    catAcc.count += 1;
    bucket.catMap.set(cat, catAcc);

    const wKey = tx.walletId || 'unassigned';
    const wAcc = bucket.walletMap.get(wKey) || {
      walletName: tx.walletName || 'Primary Wallet',
      amountMad: 0,
      count: 0,
    };
    wAcc.amountMad = addMoney(wAcc.amountMad, netMad, 2);
    wAcc.count += 1;
    bucket.walletMap.set(wKey, wAcc);
  }

  const merchants: MerchantProfileAnalytics[] = [];
  let totalTrackedNetSpendMad = 0;
  let recurringCandidatesCount = 0;
  let anomaliesCount = 0;

  for (const b of buckets.values()) {
    if (b.txEntries.length === 0) continue;

    b.txEntries.sort((a, c) => c.ms - a.ms);
    const amounts = b.txEntries.map((e) => e.netMad > 0 ? e.netMad : e.amountMad);
    const medianTicketMad = computeMedian(amounts);
    const averageTicketMad = roundMoney(b.netSpendMad / b.txEntries.length, 2);
    const largestTxMad = Math.max(...amounts);

    const categoryBreakdown = Array.from(b.catMap.entries())
      .map(([category, v]) => ({ category, amountMad: v.amountMad, count: v.count }))
      .sort((a, c) => c.amountMad - a.amountMad);

    const walletBreakdown = Array.from(b.walletMap.entries())
      .map(([walletId, v]) => ({
        walletId,
        walletName: v.walletName,
        amountMad: v.amountMad,
        count: v.count,
      }))
      .sort((a, c) => c.amountMad - a.amountMad);

    const recurring = detectRecurringSignal(
      b.txEntries.map((e) => ({ ms: e.ms, amountMad: e.amountMad }))
    );
    if (recurring.isLikelyRecurring) recurringCandidatesCount += 1;

    // Neutral, robust statistical anomaly check (minimum 3 observations, >= 2.2x median and >= +150 MAD)
    const anomalies: MerchantAnomalyObservation[] = [];
    if (b.txEntries.length >= 3 && medianTicketMad > 0) {
      for (const entry of b.txEntries.slice(0, 12)) {
        const ratio = entry.amountMad / medianTicketMad;
        if (ratio >= 2.2 && entry.amountMad - medianTicketMad >= 150) {
          anomalies.push({
            transactionId: entry.id,
            date: entry.date,
            amountMad: entry.amountMad,
            baselineMedianMad: medianTicketMad,
            ratioToMedian: Number(ratio.toFixed(1)),
            severity: ratio >= 3.2 ? 'elevated' : 'notice',
            reason: `Unusually large charge (${entry.amountMad.toFixed(2)} MAD) vs your typical ${medianTicketMad.toFixed(2)} MAD at ${b.canonicalName}.`,
          });
        }
      }
    }
    anomaliesCount += anomalies.length;

    const periodChangePct =
      b.prior30dNetMad > 0
        ? Math.round(((b.current30dNetMad - b.prior30dNetMad) / b.prior30dNetMad) * 100)
        : null;
    const periodComparisonLabel =
      b.prior30dNetMad > 0
        ? 'Trailing 30d vs prior 30d'
        : b.current30dNetMad > 0
        ? 'New in trailing 30d (no prior baseline)'
        : 'Historical (no spend in trailing 30d)';

    const insights: string[] = [
      `You spent ${b.netSpendMad.toFixed(2)} MAD net at ${b.canonicalName} across ${b.txEntries.length} transaction${b.txEntries.length === 1 ? '' : 's'} (median ${medianTicketMad.toFixed(2)} MAD).`,
    ];
    if (b.reimbursedMad > 0 || b.refundsMad > 0) {
      insights.push(
        `Gross outflow was ${b.grossOutflowMad.toFixed(2)} MAD with ${addMoney(b.reimbursedMad, b.refundsMad, 2).toFixed(2)} MAD reimbursed/refunded.`
      );
    }
    if (recurring.isLikelyRecurring) {
      insights.push(recurring.evidence);
    }
    if (anomalies.length > 0) {
      insights.push(anomalies[0].reason);
    }

    totalTrackedNetSpendMad = addMoney(totalTrackedNetSpendMad, b.netSpendMad, 2);

    merchants.push({
      merchantKey: b.merchantKey,
      canonicalName: b.canonicalName,
      counterpartyId: b.counterpartyId,
      rawVariants: Array.from(b.rawVariants).slice(0, 8),
      primaryCategory: categoryBreakdown[0]?.category || '📦 Others',
      grossOutflowMad: b.grossOutflowMad,
      reimbursedMad: b.reimbursedMad,
      refundsMad: b.refundsMad,
      netSpendMad: b.netSpendMad,
      txCount: b.txEntries.length,
      averageTicketMad,
      medianTicketMad,
      largestTxMad,
      firstDate: b.txEntries[b.txEntries.length - 1].date,
      lastDate: b.txEntries[0].date,
      current30dNetMad: b.current30dNetMad,
      prior30dNetMad: b.prior30dNetMad,
      periodChangePct,
      periodComparisonLabel,
      categoryBreakdown,
      walletBreakdown,
      recurring,
      anomalies,
      insights,
      recentTransactionIds: b.txEntries.slice(0, 25).map((e) => e.id),
    });
  }

  merchants.sort((a, b) => b.netSpendMad - a.netSpendMad || b.txCount - a.txCount);

  return {
    normalizerVersion: MERCHANT_NORMALIZER_VERSION,
    merchants,
    totalMerchants: merchants.length,
    totalTrackedNetSpendMad,
    recurringCandidatesCount,
    anomaliesCount,
  };
}
