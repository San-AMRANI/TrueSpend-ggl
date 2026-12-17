import { normalizeMerchantName } from './merchantIntelligence.js';
import type { Transaction } from '../types/index.js';

export type BankPairingKind =
  | 'likely_refund'
  | 'likely_internal_transfer'
  | 'likely_duplicate';

export interface BankCaptureIncoming {
  amount: number;
  type: 'Expense' | 'Income' | 'Transfer';
  merchant?: string | null;
  notes?: string | null;
  timestampMs?: number;
  walletId?: string | null;
}

export interface BankCapturePairingSuggestion {
  kind: BankPairingKind;
  confidence: 'high' | 'medium';
  matchedTransactionId: string;
  matchedNotes: string;
  matchedAmount: number;
  matchedDate: string;
  amountDiffMad: number;
  hoursApart: number;
  reason: string;
  recommendedAction: string;
}

const ATM_OR_TRANSFER_PATTERN =
  /\b(retrait|gab|atm|guichet|virement|transfer|vir\s|recharge|alimentation|wallet|epargne|savings|cash\s+withdrawal|cmi\s+retrait)\b/i;

const REFUND_KEYWORD_PATTERN =
  /\b(refund|remboursement|annulation|reversal|avoir|credit\s+back|chargeback|retour)\b/i;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Inspects an incoming bank notification / transaction against recent ledger entries
 * to detect:
 *  1) Likely Card Refund (opposite sign, matching amount within FX tolerance, same merchant or refund keyword)
 *  2) Likely Internal Transfer (opposite sign across different wallet or matching ATM/withdrawal transfer)
 *  3) Likely Duplicate Capture (same sign, near-identical amount & normalized merchant within 24h)
 */
export function findBankCapturePairing(
  incoming: BankCaptureIncoming,
  recentTransactions: ReadonlyArray<
    Pick<Transaction, 'id' | 'amount' | 'type' | 'notes' | 'category' | 'createdAt' | 'walletId'>
  >,
  opts?: {
    windowHours?: number;
    amountTolerancePct?: number;
  },
): BankCapturePairingSuggestion | null {
  const amount = Math.abs(Number(incoming.amount) || 0);
  if (amount <= 0 || !recentTransactions.length) return null;

  const windowHours = opts?.windowHours ?? 72;
  const amountTolerancePct = opts?.amountTolerancePct ?? 0.025; // 2.5% FX / fee wiggle
  const incomingMs = incoming.timestampMs ?? Date.now();
  const incomingRawText = `${incoming.merchant || ''} ${incoming.notes || ''}`.trim();
  const incomingNormMerchant = normalizeMerchantName(incomingRawText);
  const incomingHasTransferHint = ATM_OR_TRANSFER_PATTERN.test(incomingRawText);
  const incomingHasRefundHint = REFUND_KEYWORD_PATTERN.test(incomingRawText);

  let bestCandidate: { score: number; suggestion: BankCapturePairingSuggestion } | null = null;

  for (const tx of recentTransactions) {
    const txAmount = Math.abs(Number.parseFloat(String(tx.amount)) || 0);
    if (txAmount <= 0) continue;

    const txMs = new Date(tx.createdAt).getTime();
    if (!Number.isFinite(txMs)) continue;

    const hoursApart = Math.abs(incomingMs - txMs) / 3_600_000;
    if (hoursApart > windowHours) continue;

    const amountDiffMad = round2(Math.abs(amount - txAmount));
    const maxAllowedDiff = Math.max(1, amount * amountTolerancePct);
    if (amountDiffMad > maxAllowedDiff) continue;

    const txNormMerchant = normalizeMerchantName(tx.notes, tx.category);
    const sameMerchant =
      incomingNormMerchant.toLowerCase() === txNormMerchant.toLowerCase() &&
      incomingNormMerchant !== 'General Spend';
    const txHasTransferHint =
      tx.type === 'Transfer' || ATM_OR_TRANSFER_PATTERN.test(tx.notes || '');

    const isOppositeFlow =
      (incoming.type === 'Income' && tx.type === 'Expense') ||
      (incoming.type === 'Expense' && tx.type === 'Income');
    const isSameFlow = incoming.type === tx.type && incoming.type !== 'Transfer';

    // 1. Likely Card Refund
    if (isOppositeFlow && (sameMerchant || incomingHasRefundHint)) {
      const score = (sameMerchant ? 100 : 75) + (amountDiffMad <= 0.5 ? 20 : 5) - hoursApart * 0.3;
      const suggestion: BankCapturePairingSuggestion = {
        kind: 'likely_refund',
        confidence: sameMerchant && amountDiffMad <= 1 ? 'high' : 'medium',
        matchedTransactionId: tx.id,
        matchedNotes: tx.notes || tx.category || tx.type,
        matchedAmount: round2(txAmount),
        matchedDate: new Date(txMs).toISOString().slice(0, 10),
        amountDiffMad,
        hoursApart: round2(hoursApart),
        reason: sameMerchant
          ? `Matches ${tx.type.toLowerCase()} of ${txAmount.toFixed(2)} MAD at ${txNormMerchant} (${hoursApart.toFixed(1)}h apart).`
          : `Opposite-sign amount match (${txAmount.toFixed(2)} MAD) with refund indicator.`,
        recommendedAction: 'Pair as Refund / Reimbursement to keep net spending accurate',
      };
      if (!bestCandidate || score > bestCandidate.score) {
        bestCandidate = { score, suggestion };
      }
      continue;
    }

    // 2. Likely Internal Transfer (ATM withdrawal or cross-wallet move)
    const differentWallet =
      Boolean(incoming.walletId && tx.walletId && incoming.walletId !== tx.walletId);
    if (
      (isOppositeFlow && (differentWallet || incomingHasTransferHint || txHasTransferHint)) ||
      (tx.type === 'Transfer' && hoursApart <= 24)
    ) {
      const score =
        (differentWallet ? 90 : 70) +
        (incomingHasTransferHint || txHasTransferHint ? 15 : 0) +
        (amountDiffMad <= 0.5 ? 15 : 0) -
        hoursApart * 0.35;
      const suggestion: BankCapturePairingSuggestion = {
        kind: 'likely_internal_transfer',
        confidence: differentWallet || tx.type === 'Transfer' ? 'high' : 'medium',
        matchedTransactionId: tx.id,
        matchedNotes: tx.notes || tx.category || 'Wallet Transfer',
        matchedAmount: round2(txAmount),
        matchedDate: new Date(txMs).toISOString().slice(0, 10),
        amountDiffMad,
        hoursApart: round2(hoursApart),
        reason: `Matches ${txAmount.toFixed(2)} MAD entry (${hoursApart.toFixed(1)}h apart) that looks like an internal wallet transfer or ATM withdrawal.`,
        recommendedAction: 'Convert to Transfer so liquidity & spending totals stay neutral',
      };
      if (!bestCandidate || score > bestCandidate.score) {
        bestCandidate = { score, suggestion };
      }
      continue;
    }

    // 3. Likely Duplicate Capture
    if (isSameFlow && hoursApart <= 24 && (sameMerchant || amountDiffMad <= 0.05)) {
      const score = (sameMerchant ? 88 : 65) + (hoursApart <= 2 ? 15 : 0) - hoursApart * 0.5;
      const suggestion: BankCapturePairingSuggestion = {
        kind: 'likely_duplicate',
        confidence: sameMerchant && hoursApart <= 6 ? 'high' : 'medium',
        matchedTransactionId: tx.id,
        matchedNotes: tx.notes || tx.category || tx.type,
        matchedAmount: round2(txAmount),
        matchedDate: new Date(txMs).toISOString().slice(0, 10),
        amountDiffMad,
        hoursApart: round2(hoursApart),
        reason: `Very similar ${tx.type.toLowerCase()} (${txAmount.toFixed(2)} MAD) already logged ${hoursApart.toFixed(1)}h ago.`,
        recommendedAction: 'Review or ignore to prevent double-counting',
      };
      if (!bestCandidate || score > bestCandidate.score) {
        bestCandidate = { score, suggestion };
      }
    }
  }

  return bestCandidate ? bestCandidate.suggestion : null;
}
