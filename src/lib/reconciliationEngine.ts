import type { Transaction, Wallet } from '../types';

export type ReconciliationFreshness = 'verified' | 'due_soon' | 'stale' | 'never';

export interface WalletReconciliationHealth {
  walletId: string;
  walletName: string;
  currency: string;
  bookBalance: number;
  initialBalance: number;
  lastReconciledAt: string | null;
  daysSinceReconciled: number | null;
  freshness: ReconciliationFreshness;
  totalTransactionsCount: number;
  unreconciledTxCount: number;
  unreconciledNetDelta: number;
  totalInflows: number;
  totalOutflows: number;
  totalTransfersIn: number;
  totalTransfersOut: number;
  computedBookBalance: number;
}

export interface OverallReconciliationSummary {
  totalAccounts: number;
  verifiedCount: number;
  dueSoonCount: number;
  staleCount: number;
  neverReconciledCount: number;
  coveragePercent: number;
  totalUnreconciledTxCount: number;
  oldestUnreconciledWalletId: string | null;
}

export interface VarianceAnalysisResult {
  bookBalance: number;
  statementBalance: number;
  variance: number;
  absVariance: number;
  variancePercent: number;
  isMatched: boolean;
  clearedCount: number;
  unclearedCount: number;
  clearedNetMovement: number;
  unclearedNetMovement: number;
  clearedBookBalance: number;
  clearedGap: number;
  isClearedMatched: boolean;
}

export type DiscrepancyClueType =
  | 'exact_match'
  | 'flipped_sign'
  | 'pair_match'
  | 'duplicate_entry'
  | 'transposition';

export interface DiscrepancyClue {
  id: string;
  type: DiscrepancyClueType;
  title: string;
  detail: string;
  confidence: 'high' | 'medium' | 'low';
  relatedTxIds: string[];
  suggestedAmount?: number;
}

export interface ParsedStatementLine {
  id: string;
  date: string;
  description: string;
  amount: number;
  currency: string;
  rawLine: string;
}

export interface StatementComparisonMatch {
  line: ParsedStatementLine;
  transaction: Transaction;
  dateDiffDays: number;
  amountDiff: number;
}

export interface StatementComparisonResult {
  parsedCount: number;
  matched: StatementComparisonMatch[];
  missingInLedger: ParsedStatementLine[];
  onlyInLedger: Transaction[];
  statementNet: number;
  missingInLedgerNet: number;
}

export interface ReconciliationCheckpointRecord {
  id: string;
  walletId: string;
  walletName: string;
  currency: string;
  reconciledAt: string;
  bookBalance: number;
  statementBalance: number;
  variance: number;
  resolutionMode: 'exact_match' | 'categorized_adjustment' | 'baseline_adjustment';
  category?: string;
  memo?: string;
  clearedCount: number;
}

const CHECKPOINTS_STORAGE_PREFIX = 'truespend_reconcile_checkpoints_v1_';

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function getTxDateIso(tx: {
  createdAt?: string | null;
  transaction_date?: string | null;
}): string {
  const raw = String(tx.transaction_date || tx.createdAt || '');
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

/**
 * Computes the signed impact of a transaction on a specific wallet's balance.
 */
export function getWalletLedgerSignedImpact(tx: Transaction, walletId: string): number {
  const amount = Math.abs(Number(tx.amount) || 0);
  if (amount === 0) return 0;

  const isSource = tx.walletId === walletId;
  const isDest = tx.destinationWalletId === walletId;
  if (!isSource && !isDest) return 0;

  if (tx.type === 'Transfer') {
    if (isSource && isDest) return 0;
    return isDest ? amount : -amount;
  }

  if (!isSource) return 0;

  if (tx.type === 'Income') {
    return amount;
  }
  return -amount;
}

export function getTransactionsForWallet(transactions: Transaction[], walletId: string): Transaction[] {
  return transactions
    .filter((tx) => tx.walletId === walletId || (tx.type === 'Transfer' && tx.destinationWalletId === walletId))
    .sort((a, b) => {
      const da = getTxDateIso(a);
      const db = getTxDateIso(b);
      if (da !== db) return db.localeCompare(da);
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
}

export function computeWalletReconciliationHealth(
  wallet: Wallet,
  allTransactions: Transaction[],
  now: Date = new Date(),
): WalletReconciliationHealth {
  const walletTxs = getTransactionsForWallet(allTransactions, wallet.id);
  const initialBalance = round2(parseFloat(String(wallet.initialBalance || '0')) || 0);
  const bookBalance = round2(Number(wallet.balance ?? initialBalance));
  const lastReconRaw = wallet.lastReconciledAt || null;

  let daysSinceReconciled: number | null = null;
  let lastReconMs: number | null = null;
  if (lastReconRaw) {
    const parsed = new Date(lastReconRaw);
    if (!Number.isNaN(parsed.getTime())) {
      lastReconMs = parsed.getTime();
      daysSinceReconciled = Math.max(0, Math.floor((now.getTime() - lastReconMs) / (1000 * 60 * 60 * 24)));
    }
  }

  let freshness: ReconciliationFreshness = 'never';
  if (daysSinceReconciled !== null) {
    if (daysSinceReconciled <= 7) freshness = 'verified';
    else if (daysSinceReconciled <= 21) freshness = 'due_soon';
    else freshness = 'stale';
  }

  let totalInflows = 0;
  let totalOutflows = 0;
  let totalTransfersIn = 0;
  let totalTransfersOut = 0;
  let unreconciledTxCount = 0;
  let unreconciledNetDelta = 0;

  for (const tx of walletTxs) {
    const signed = getWalletLedgerSignedImpact(tx, wallet.id);
    if (tx.type === 'Transfer') {
      if (signed > 0) totalTransfersIn += signed;
      else if (signed < 0) totalTransfersOut += Math.abs(signed);
    } else if (signed > 0) {
      totalInflows += signed;
    } else if (signed < 0) {
      totalOutflows += Math.abs(signed);
    }

    const txDateStr = getTxDateIso(tx);
    const txTime = txDateStr ? new Date(`${txDateStr}T12:00:00Z`).getTime() : 0;
    if (lastReconMs === null || txTime > lastReconMs) {
      unreconciledTxCount += 1;
      unreconciledNetDelta += signed;
    }
  }

  const computedBookBalance = round2(
    initialBalance + totalInflows + totalTransfersIn - totalOutflows - totalTransfersOut,
  );

  return {
    walletId: wallet.id,
    walletName: wallet.name,
    currency: wallet.currency || 'MAD',
    bookBalance,
    initialBalance,
    lastReconciledAt: lastReconRaw,
    daysSinceReconciled,
    freshness,
    totalTransactionsCount: walletTxs.length,
    unreconciledTxCount,
    unreconciledNetDelta: round2(unreconciledNetDelta),
    totalInflows: round2(totalInflows),
    totalOutflows: round2(totalOutflows),
    totalTransfersIn: round2(totalTransfersIn),
    totalTransfersOut: round2(totalTransfersOut),
    computedBookBalance,
  };
}

export function computeOverallReconciliationSummary(
  wallets: Wallet[],
  transactions: Transaction[],
  now: Date = new Date(),
): OverallReconciliationSummary {
  if (!wallets.length) {
    return {
      totalAccounts: 0,
      verifiedCount: 0,
      dueSoonCount: 0,
      staleCount: 0,
      neverReconciledCount: 0,
      coveragePercent: 100,
      totalUnreconciledTxCount: 0,
      oldestUnreconciledWalletId: null,
    };
  }

  const healthList = wallets.map((w) => computeWalletReconciliationHealth(w, transactions, now));
  let verifiedCount = 0;
  let dueSoonCount = 0;
  let staleCount = 0;
  let neverReconciledCount = 0;
  let totalUnreconciledTxCount = 0;
  let oldestCandidate: { walletId: string; priority: number } | null = null;

  for (const h of healthList) {
    if (h.freshness === 'verified') verifiedCount += 1;
    else if (h.freshness === 'due_soon') dueSoonCount += 1;
    else if (h.freshness === 'stale') staleCount += 1;
    else neverReconciledCount += 1;

    totalUnreconciledTxCount += h.unreconciledTxCount;

    const priority = h.daysSinceReconciled === null ? 99999 : h.daysSinceReconciled;
    if (!oldestCandidate || priority > oldestCandidate.priority) {
      oldestCandidate = { walletId: h.walletId, priority };
    }
  }

  const currentCount = verifiedCount + dueSoonCount;
  const coveragePercent = Math.round((currentCount / wallets.length) * 100);

  return {
    totalAccounts: wallets.length,
    verifiedCount,
    dueSoonCount,
    staleCount,
    neverReconciledCount,
    coveragePercent,
    totalUnreconciledTxCount,
    oldestUnreconciledWalletId: oldestCandidate?.walletId || null,
  };
}

/**
 * Computes live statement variance and interactive cleared/uncleared gap analysis.
 * If a transaction is unchecked (uncleared), it is treated as pending / not yet reflected
 * on the bank statement, so `clearedBookBalance = bookBalance - unclearedNetMovement`.
 */
export function analyzeReconciliationVariance(input: {
  bookBalance: number;
  statementBalance: number;
  walletTransactions: Transaction[];
  clearedTxIds: Set<string>;
  walletId: string;
}): VarianceAnalysisResult {
  const bookBalance = round2(input.bookBalance);
  const statementBalance = round2(input.statementBalance);
  const variance = round2(statementBalance - bookBalance);
  const absVariance = round2(Math.abs(variance));
  const denominator = Math.max(Math.abs(bookBalance), Math.abs(statementBalance), 1);
  const variancePercent = round2((absVariance / denominator) * 100);
  const isMatched = absVariance < 0.01;

  let clearedCount = 0;
  let unclearedCount = 0;
  let clearedNetMovement = 0;
  let unclearedNetMovement = 0;

  for (const tx of input.walletTransactions) {
    const signed = getWalletLedgerSignedImpact(tx, input.walletId);
    if (input.clearedTxIds.has(tx.id)) {
      clearedCount += 1;
      clearedNetMovement += signed;
    } else {
      unclearedCount += 1;
      unclearedNetMovement += signed;
    }
  }

  const clearedBookBalance = round2(bookBalance - unclearedNetMovement);
  const clearedGap = round2(statementBalance - clearedBookBalance);

  return {
    bookBalance,
    statementBalance,
    variance,
    absVariance,
    variancePercent,
    isMatched,
    clearedCount,
    unclearedCount,
    clearedNetMovement: round2(clearedNetMovement),
    unclearedNetMovement: round2(unclearedNetMovement),
    clearedBookBalance,
    clearedGap,
    isClearedMatched: Math.abs(clearedGap) < 0.01,
  };
}

/**
 * Smart Discrepancy Detective:
 * Inspects recent wallet transactions to explain an unaccounted variance:
 * 1. Exact single-transaction match (unrecorded or duplicate entry)
 * 2. Flipped-sign match (Expense logged as Income or vice versa => 2x swing)
 * 3. Two-transaction pair summing to the discrepancy
 * 4. Duplicate transactions on the same/adjacent day with identical amount
 * 5. Accounting rule of 9 (possible digit transposition typo)
 */
export function findDiscrepancyClues(
  variance: number,
  walletTransactions: Transaction[],
  walletId: string,
  currency: string = 'MAD',
): DiscrepancyClue[] {
  const clues: DiscrepancyClue[] = [];
  const absVar = round2(Math.abs(variance));
  const recent = walletTransactions.slice(0, 60);

  // 1. Always scan for potential duplicate entries on the wallet
  for (let i = 0; i < recent.length; i++) {
    for (let j = i + 1; j < Math.min(recent.length, i + 15); j++) {
      const a = recent[i];
      const b = recent[j];
      const impA = getWalletLedgerSignedImpact(a, walletId);
      const impB = getWalletLedgerSignedImpact(b, walletId);
      if (Math.abs(impA) < 0.01 || Math.abs(impA - impB) > 0.01) continue;
      const dateA = getTxDateIso(a);
      const dateB = getTxDateIso(b);
      if (!dateA || !dateB) continue;
      const dayDiff = Math.abs(
        (new Date(`${dateA}T00:00:00Z`).getTime() - new Date(`${dateB}T00:00:00Z`).getTime()) /
          (1000 * 60 * 60 * 24),
      );
      if (dayDiff <= 1) {
        clues.push({
          id: `dup-${a.id}-${b.id}`,
          type: 'duplicate_entry',
          title: `Possible duplicate entry (${Math.abs(impA).toFixed(2)} ${currency})`,
          detail: `"${a.notes || a.category}" (${dateA}) and "${b.notes || b.category}" (${dateB}) have identical signed amounts within ${dayDiff} day(s).`,
          confidence: Math.abs(Math.abs(impA) - absVar) <= 0.05 ? 'high' : 'medium',
          relatedTxIds: [a.id, b.id],
          suggestedAmount: Math.abs(impA),
        });
        break;
      }
    }
    if (clues.filter((c) => c.type === 'duplicate_entry').length >= 2) break;
  }

  if (absVar < 0.01) {
    return clues;
  }

  // 2. Exact single-transaction amount match
  const exactMatches = recent.filter((tx) => {
    const impact = Math.abs(getWalletLedgerSignedImpact(tx, walletId));
    return Math.abs(impact - absVar) <= 0.05;
  });
  for (const tx of exactMatches.slice(0, 2)) {
    const impact = getWalletLedgerSignedImpact(tx, walletId);
    const label = tx.notes || tx.category || tx.type;
    clues.push({
      id: `exact-${tx.id}`,
      type: 'exact_match',
      title: `Exact variance match: ${Math.abs(impact).toFixed(2)} ${currency}`,
      detail: `Transaction "${label}" on ${getTxDateIso(tx)} matches the exact ${absVar.toFixed(2)} ${currency} gap — check if it is still pending at the bank or logged twice.`,
      confidence: 'high',
      relatedTxIds: [tx.id],
      suggestedAmount: Math.abs(impact),
    });
  }

  // 3. Flipped-sign match (2 * amount == |variance|)
  const halfVar = round2(absVar / 2);
  if (halfVar >= 1) {
    const flippedMatches = recent.filter((tx) => {
      const signed = getWalletLedgerSignedImpact(tx, walletId);
      // If variance > 0 (bank has MORE than book), an inflow logged as expense (signed < 0) creates +2x variance.
      // If variance < 0 (bank has LESS than book), an expense logged as income (signed > 0) creates -2x variance.
      const wrongSignDirection = (variance > 0 && signed < 0) || (variance < 0 && signed > 0);
      return wrongSignDirection && Math.abs(Math.abs(signed) - halfVar) <= 0.05;
    });
    for (const tx of flippedMatches.slice(0, 2)) {
      const amt = Math.abs(getWalletLedgerSignedImpact(tx, walletId));
      clues.push({
        id: `flipped-${tx.id}`,
        type: 'flipped_sign',
        title: `Possible flipped Income/Expense sign (${amt.toFixed(2)} ${currency})`,
        detail: `"${tx.notes || tx.category}" (${getTxDateIso(tx)}) is exactly half the ${absVar.toFixed(2)} ${currency} difference. Flipping its direction would eliminate the entire gap.`,
        confidence: 'high',
        relatedTxIds: [tx.id],
        suggestedAmount: amt,
      });
    }
  }

  // 4. Two-transaction pair sum match (if no exact match found)
  if (exactMatches.length === 0 && recent.length >= 2) {
    const window = recent.slice(0, 25);
    let foundPair = false;
    for (let i = 0; i < window.length && !foundPair; i++) {
      const impI = Math.abs(getWalletLedgerSignedImpact(window[i], walletId));
      if (impI <= 0 || impI >= absVar) continue;
      for (let j = i + 1; j < window.length; j++) {
        const impJ = Math.abs(getWalletLedgerSignedImpact(window[j], walletId));
        if (Math.abs(impI + impJ - absVar) <= 0.05) {
          clues.push({
            id: `pair-${window[i].id}-${window[j].id}`,
            type: 'pair_match',
            title: `2 transactions combine to ${absVar.toFixed(2)} ${currency}`,
            detail: `"${window[i].notes || window[i].category}" (${impI.toFixed(2)}) + "${window[j].notes || window[j].category}" (${impJ.toFixed(2)}) equal the exact discrepancy.`,
            confidence: 'medium',
            relatedTxIds: [window[i].id, window[j].id],
            suggestedAmount: absVar,
          });
          foundPair = true;
          break;
        }
      }
    }
  }

  // 5. Rule of 9 digit transposition hint
  const varianceCents = Math.round(absVar * 100);
  if (varianceCents >= 90 && varianceCents % 9 === 0 && clues.length < 4) {
    clues.push({
      id: `transposition-${varianceCents}`,
      type: 'transposition',
      title: 'Divisible by 9 — check for a digit swap typo',
      detail: `A difference of ${absVar.toFixed(2)} ${currency} is evenly divisible by 9, a classic sign of transposed digits (for example entering 540 instead of 450).`,
      confidence: 'low',
      relatedTxIds: [],
    });
  }

  return clues;
}

function normalizeStatementDate(raw: string): string | null {
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return null;
  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += 2000;
    const day = first > 12 ? first : first;
    const month = first > 12 ? second : second <= 12 ? second : first;
    const finalDay = first > 12 ? first : second <= 12 ? first : second;
    if (month >= 1 && month <= 12 && finalDay >= 1 && finalDay <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(finalDay).padStart(2, '0')}`;
    }
  }
  return null;
}

function normalizeStatementAmount(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\b(MAD|DH|DHS|USD|EUR|GBP)\b/gi, '')
    .replace(/\s+/g, '');
  if (!cleaned) return null;

  // Handle European decimal format e.g. -1.250,50 or -420,50
  let normalized = cleaned;
  if (/^-?\d{1,3}(\.\d{3})*,\d{1,2}$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d+,\d{1,2}$/.test(cleaned)) {
    normalized = cleaned.replace(',', '.');
  } else {
    normalized = cleaned.replace(/,/g, '');
  }

  const num = Number(normalized);
  return Number.isFinite(num) && Math.abs(num) > 0 ? round2(num) : null;
}

/**
 * Parses pasted bank statement rows (CSV, TSV, semicolon-delimited).
 * Expected flexible shapes: `Date, Description, Amount[, Currency]`
 */
export function parseQuickStatementLines(
  rawText: string,
  defaultCurrency: string = 'MAD',
): ParsedStatementLine[] {
  const rows = String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const parsed: ParsedStatementLine[] = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const rawLine = rows[idx];
    const delimiter = rawLine.includes('\t') ? '\t' : rawLine.includes(';') ? ';' : ',';
    const cols = rawLine.split(delimiter).map((c) => c.trim().replace(/^["']|["']$/g, ''));
    if (cols.length < 3) continue;

    // Skip header row
    if (idx === 0 && /date/i.test(cols[0]) && /amount|montant|debit|credit/i.test(rawLine)) {
      continue;
    }

    const date = normalizeStatementDate(cols[0]);
    if (!date) continue;

    // Support either (Date, Desc, Amount[, Currency]) or (Date, Desc, Debit, Credit)
    let amount: number | null = null;
    let description = cols[1] || 'Bank entry';
    let currency = defaultCurrency;

    if (cols.length >= 4 && normalizeStatementAmount(cols[2]) === null && normalizeStatementAmount(cols[3]) !== null) {
      amount = normalizeStatementAmount(cols[3]);
    } else {
      amount = normalizeStatementAmount(cols[2]);
      if (cols[3] && /^[A-Z]{3}$/i.test(cols[3])) {
        currency = cols[3].toUpperCase();
      }
    }

    if (amount === null) continue;

    parsed.push({
      id: `stmt-line-${idx}-${date}-${amount}`,
      date,
      description: description || 'Bank statement line',
      amount,
      currency,
      rawLine,
    });
  }

  return parsed;
}

export function compareStatementLinesToLedger(
  lines: ParsedStatementLine[],
  walletTransactions: Transaction[],
  walletId: string,
  maxDateDiffDays: number = 4,
): StatementComparisonResult {
  const usedTxIds = new Set<string>();
  const matched: StatementComparisonMatch[] = [];
  const missingInLedger: ParsedStatementLine[] = [];

  for (const line of lines) {
    const lineMs = new Date(`${line.date}T00:00:00Z`).getTime();
    let bestTx: Transaction | null = null;
    let bestDateDiff = Infinity;
    let bestAmountDiff = Infinity;

    for (const tx of walletTransactions) {
      if (usedTxIds.has(tx.id)) continue;
      const signed = getWalletLedgerSignedImpact(tx, walletId);
      const amountDiff = Math.abs(signed - line.amount);
      if (amountDiff > 0.05) continue;

      const txDate = getTxDateIso(tx);
      if (!txDate) continue;
      const txMs = new Date(`${txDate}T00:00:00Z`).getTime();
      const dateDiffDays = Math.abs(Math.round((lineMs - txMs) / (1000 * 60 * 60 * 24)));
      if (dateDiffDays > maxDateDiffDays) continue;

      if (dateDiffDays < bestDateDiff || (dateDiffDays === bestDateDiff && amountDiff < bestAmountDiff)) {
        bestTx = tx;
        bestDateDiff = dateDiffDays;
        bestAmountDiff = amountDiff;
      }
    }

    if (bestTx) {
      usedTxIds.add(bestTx.id);
      matched.push({
        line,
        transaction: bestTx,
        dateDiffDays: bestDateDiff,
        amountDiff: round2(bestAmountDiff),
      });
    } else {
      missingInLedger.push(line);
    }
  }

  // Filter ledger transactions within the statement's date window (±3 days) that weren't matched
  let minDate = '';
  let maxDate = '';
  for (const line of lines) {
    if (!minDate || line.date < minDate) minDate = line.date;
    if (!maxDate || line.date > maxDate) maxDate = line.date;
  }

  const onlyInLedger = walletTransactions.filter((tx) => {
    if (usedTxIds.has(tx.id)) return false;
    if (!minDate || !maxDate) return true;
    const txDate = getTxDateIso(tx);
    return txDate >= minDate && txDate <= maxDate;
  });

  const statementNet = round2(lines.reduce((s, l) => s + l.amount, 0));
  const missingInLedgerNet = round2(missingInLedger.reduce((s, l) => s + l.amount, 0));

  return {
    parsedCount: lines.length,
    matched,
    missingInLedger,
    onlyInLedger,
    statementNet,
    missingInLedgerNet,
  };
}

export function loadReconciliationCheckpoints(userId?: string | null): ReconciliationCheckpointRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${CHECKPOINTS_STORAGE_PREFIX}${userId || 'default'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendReconciliationCheckpoint(
  userId: string | null | undefined,
  record: Omit<ReconciliationCheckpointRecord, 'id'>,
): ReconciliationCheckpointRecord[] {
  const nextRecord: ReconciliationCheckpointRecord = {
    ...record,
    id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  };
  const existing = loadReconciliationCheckpoints(userId);
  const updated = [nextRecord, ...existing].slice(0, 60);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`${CHECKPOINTS_STORAGE_PREFIX}${userId || 'default'}`, JSON.stringify(updated));
    } catch {}
  }
  return updated;
}
