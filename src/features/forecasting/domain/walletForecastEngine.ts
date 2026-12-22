import { getAccountSubtypeMeta, isCreditLiabilitySubtype } from '../../../lib/accountTaxonomy.js';
import { addMoney, roundMoney, subMoney } from '../../../lib/money.js';
import { deduplicateForecastObligations } from '../../cohesion/domain/cohesionInvariants.js';

export type WalletForecastHorizonDays = 7 | 30 | 90;
export type WalletForecastScenario = 'expected' | 'conservative' | 'optimistic';
export type WalletForecastConfidenceTier = 'high' | 'medium' | 'low';

export type WalletForecastEventType =
  | 'payroll'
  | 'subscription'
  | 'debt_installment'
  | 'planned_transfer'
  | 'bill'
  | 'goal_allocation';

export type WalletForecastEventLayer = 'scheduled' | 'expected' | 'scenario';
export type WalletForecastDirection = 'inflow' | 'outflow' | 'transfer';

export interface WalletForecastWalletInput {
  id: string;
  name: string;
  type: string;
  accountSubtype?: string | null;
  balance: number | string;
  currency?: string | null;
  isMain?: boolean | null;
}

export interface WalletForecastEventInput {
  id: string;
  eventType: WalletForecastEventType;
  sourceType: 'payroll' | 'subscription' | 'debt' | 'commitment_occurrence' | 'transfer' | 'goal' | 'manual';
  sourceId: string;
  date: string; // YYYY-MM-DD
  sourceWalletId: string | null;
  destinationWalletId?: string | null;
  amountMad: number;
  direction: WalletForecastDirection;
  layer: WalletForecastEventLayer;
  title: string;
  confirmed?: boolean;
  linkedTransactionId?: string | null;
  recurringCommitmentId?: string | null;
}

export interface WalletForecastDailyPoint {
  date: string;
  balanceMad: number;
  deltaMad: number;
  eventsCount: number;
}

export interface WalletForecastLedgerEntry {
  eventId: string;
  date: string;
  title: string;
  eventType: WalletForecastEventType;
  layer: WalletForecastEventLayer;
  direction: WalletForecastDirection;
  signedImpactMad: number;
  runningBalanceMad: number;
  counterpartyWalletId?: string | null;
  counterpartyWalletName?: string | null;
}

export interface WalletForecastCard {
  walletId: string;
  walletName: string;
  walletType: string;
  accountingClass: 'Liquid Asset' | 'Reserve Asset' | 'Growth Asset' | 'Credit Liability';
  isLiability: boolean;
  isSpendableLiquid: boolean;
  isProtectedReserve: boolean;
  isInvestmentCash: boolean;
  openingBalanceMad: number;
  projectedEndBalanceMad: number;
  netChangeMad: number;
  lowestBalanceMad: number;
  lowestBalanceDate: string;
  shortfallWarning: boolean;
  shortfallDate: string | null;
  shortfallAmountMad: number;
  totalInflowsMad: number;
  totalOutflowsMad: number;
  transfersInMad: number;
  transfersOutMad: number;
  events: WalletForecastLedgerEntry[];
  dailyCheckpoints: WalletForecastDailyPoint[];
}

export interface UnassignedWalletEvent {
  eventId: string;
  date: string;
  title: string;
  eventType: WalletForecastEventType;
  direction: WalletForecastDirection;
  amountMad: number;
  reason: string;
}

export interface ConsolidatedWalletForecast {
  liquidOpeningMad: number;
  liquidProjectedEndMad: number;
  liquidLowestMad: number;
  liquidLowestDate: string;
  protectedReservesOpeningMad: number;
  protectedReservesProjectedEndMad: number;
  investmentCashOpeningMad: number;
  investmentCashProjectedEndMad: number;
  creditLiabilitiesOpeningMad: number;
  creditLiabilitiesProjectedEndMad: number;
  netPositionOpeningMad: number;
  netPositionProjectedEndMad: number;
  transferNetCancellationMad: number;
  unassignedNetImpactMad: number;
  confidenceTier: WalletForecastConfidenceTier;
  dataGaps: string[];
}

export interface WalletForecastResult {
  asOfDate: string;
  horizonDays: WalletForecastHorizonDays;
  endDate: string;
  scenario: WalletForecastScenario;
  wallets: WalletForecastCard[];
  unassignedEvents: UnassignedWalletEvent[];
  consolidated: ConsolidatedWalletForecast;
}

export interface ComputeWalletForecastInput {
  asOfDate: string; // YYYY-MM-DD
  horizonDays?: WalletForecastHorizonDays;
  scenario?: WalletForecastScenario;
  wallets: WalletForecastWalletInput[];
  events: WalletForecastEventInput[];
  postedTransactionIds?: string[];
}

function toNum(value: number | string | null | undefined): number {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value ?? '0'));
  return Number.isFinite(n) ? n : 0;
}

function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map((p) => Number.parseInt(p, 10));
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function normalizeYmd(dateStr: string): string {
  return String(dateStr || '').slice(0, 10);
}

/**
 * Pure Wallet-by-Wallet Cash Forecasting Engine (ADR-009).
 *
 * Financial semantics enforced:
 * - Bank/Cash expenses reduce only that wallet; Cash never auto-refills from Bank.
 * - Transfers reduce sourceWalletId and increase destinationWalletId by equal MAD,
 *   canceling to 0.00 in consolidated liquid position when both are liquid wallets.
 * - Credit card purchases increase credit liability (not available cash).
 * - Credit card payments (transfer from liquid wallet -> credit liability wallet) reduce
 *   source liquid cash AND reduce credit liability without double-counting.
 * - Savings reserves and Investment cash remain visibly separated from spendable liquid cash.
 * - Already-posted/linked occurrences are deduplicated so committed items are never counted twice.
 * - Events with missing/deleted wallets are surfaced in `unassignedEvents` instead of silently dropped.
 * - Scenarios never mutate actual balances; Conservative delays unconfirmed inflows & applies safety buffer,
 *   while Optimistic never fabricates nonexistent income.
 */
export function computeWalletForecast(input: ComputeWalletForecastInput): WalletForecastResult {
  const asOfDate = normalizeYmd(input.asOfDate);
  const horizonDays: WalletForecastHorizonDays = input.horizonDays ?? 30;
  const scenario: WalletForecastScenario = input.scenario ?? 'expected';
  const endDate = addDaysYmd(asOfDate, horizonDays);

  const postedIdSet = new Set(input.postedTransactionIds || []);

  // Build deduplication keys via Phase 4 cohesion invariant helper
  const dedupedResult = deduplicateForecastObligations(
    input.events.map((ev) => ({
      id: ev.id,
      sourceType: ev.recurringCommitmentId ? 'commitment_occurrence' : ev.sourceType,
      sourceId: ev.recurringCommitmentId || ev.sourceId,
      expectedDate: normalizeYmd(ev.date),
      amountMad: Math.abs(toNum(ev.amountMad)),
      linkedTransactionId: ev.linkedTransactionId || null,
    })),
    postedIdSet
  );
  const allowedIds = new Set(dedupedResult.unique.map((e) => e.id));

  // Classify every wallet via canonical account taxonomy
  const walletMap = new Map<
    string,
    {
      id: string;
      name: string;
      type: string;
      accountingClass: 'Liquid Asset' | 'Reserve Asset' | 'Growth Asset' | 'Credit Liability';
      isLiability: boolean;
      isSpendableLiquid: boolean;
      isProtectedReserve: boolean;
      isInvestmentCash: boolean;
      openingBalanceMad: number;
      runningBalanceMad: number;
      totalInflowsMad: number;
      totalOutflowsMad: number;
      transfersInMad: number;
      transfersOutMad: number;
      ledger: WalletForecastLedgerEntry[];
      dailyDeltas: Map<string, { deltaMad: number; count: number }>;
    }
  >();

  for (const w of input.wallets) {
    const rawSubtype = (w.accountSubtype || w.type || '').trim();
    const normalizedSubtype =
      /^credit\s*card$/i.test(rawSubtype)
        ? 'CreditCard'
        : /^overdraft$/i.test(rawSubtype)
          ? 'Overdraft'
          : /^bnpl$/i.test(rawSubtype)
            ? 'BNPL'
            : rawSubtype;
    const meta = getAccountSubtypeMeta(normalizedSubtype, w.type);
    const isLiability = meta.isLiability || isCreditLiabilitySubtype(normalizedSubtype);
    const rawBal = roundMoney(toNum(w.balance));
    // For credit liability wallets, store owed liability as non-negative magnitude if negative balance passed
    const openingBalanceMad = isLiability ? Math.abs(rawBal) : rawBal;
    const isSpendableLiquid = !isLiability && meta.accountingClass === 'Liquid Asset';
    const isProtectedReserve = !isLiability && meta.accountingClass === 'Reserve Asset';
    const isInvestmentCash = !isLiability && meta.accountingClass === 'Growth Asset';

    walletMap.set(w.id, {
      id: w.id,
      name: w.name,
      type: w.type,
      accountingClass: meta.accountingClass,
      isLiability,
      isSpendableLiquid,
      isProtectedReserve,
      isInvestmentCash,
      openingBalanceMad,
      runningBalanceMad: openingBalanceMad,
      totalInflowsMad: 0,
      totalOutflowsMad: 0,
      transfersInMad: 0,
      transfersOutMad: 0,
      ledger: [],
      dailyDeltas: new Map(),
    });
  }

  // Apply scenario rules (non-destructive) and filter to [asOfDate, endDate]
  const resolvedEvents: Array<WalletForecastEventInput & { effectiveDate: string; effectiveAmountMad: number }> = [];
  for (const ev of input.events) {
    if (!allowedIds.has(ev.id)) continue;
    if (ev.linkedTransactionId && postedIdSet.has(ev.linkedTransactionId)) continue;

    const rawAmount = roundMoney(Math.abs(toNum(ev.amountMad)));
    if (rawAmount <= 0) continue;

    let effectiveDate = normalizeYmd(ev.date);
    let effectiveAmountMad = rawAmount;

    if (scenario === 'conservative') {
      // Conservative: unconfirmed expected inflows are delayed 3 days & excluded if pushed past horizon;
      // uncertain scenario-only inflows are excluded.
      if (ev.direction === 'inflow' && ev.layer === 'scenario') {
        continue;
      }
      if (ev.direction === 'inflow' && !ev.confirmed && ev.layer === 'expected') {
        effectiveDate = addDaysYmd(effectiveDate, 3);
      }
      // Variable bills/subscriptions get a modest 5% buffer in conservative mode
      if (ev.direction === 'outflow' && (ev.eventType === 'bill' || ev.eventType === 'subscription')) {
        effectiveAmountMad = roundMoney(rawAmount * 1.05);
      }
    } else if (scenario === 'optimistic') {
      // Optimistic never fabricates fake income; it simply assumes expected scheduled inflows arrive on time
      // and discretionary scenario outflows (not contractual debts/subscriptions) can be trimmed by 10%.
      if (ev.direction === 'outflow' && ev.layer === 'scenario' && ev.eventType === 'bill') {
        effectiveAmountMad = roundMoney(rawAmount * 0.9);
      }
    }

    if (effectiveDate < asOfDate || effectiveDate > endDate) continue;
    resolvedEvents.push({
      ...ev,
      effectiveDate,
      effectiveAmountMad,
    });
  }

  // Deterministic chronological sort: date asc, inflows before transfers before outflows on same day
  const dirOrder: Record<WalletForecastDirection, number> = { inflow: 0, transfer: 1, outflow: 2 };
  resolvedEvents.sort((a, b) => {
    const dc = a.effectiveDate.localeCompare(b.effectiveDate);
    if (dc !== 0) return dc;
    const oc = dirOrder[a.direction] - dirOrder[b.direction];
    if (oc !== 0) return oc;
    return a.id.localeCompare(b.id);
  });

  const unassignedEvents: UnassignedWalletEvent[] = [];
  let transferNetCancellationMad = 0;

  const recordDaily = (
    wallet: NonNullable<ReturnType<typeof walletMap.get>>,
    date: string,
    signedImpactMad: number
  ) => {
    const cur = wallet.dailyDeltas.get(date) || { deltaMad: 0, count: 0 };
    cur.deltaMad = addMoney(cur.deltaMad, signedImpactMad);
    cur.count += 1;
    wallet.dailyDeltas.set(date, cur);
  };

  for (const ev of resolvedEvents) {
    if (ev.direction === 'transfer') {
      const src = ev.sourceWalletId ? walletMap.get(ev.sourceWalletId) : undefined;
      const dst = ev.destinationWalletId ? walletMap.get(ev.destinationWalletId) : undefined;

      if (!src || !dst || src.id === dst.id) {
        unassignedEvents.push({
          eventId: ev.id,
          date: ev.effectiveDate,
          title: ev.title,
          eventType: ev.eventType,
          direction: 'transfer',
          amountMad: ev.effectiveAmountMad,
          reason: !src
            ? 'Source wallet is missing or deleted.'
            : !dst
              ? 'Destination wallet is missing or deleted.'
              : 'Transfer source and destination wallets are identical.',
        });
        continue;
      }

      // Source wallet always decreases (or increases liability if drawn from credit line)
      const srcImpact = src.isLiability ? ev.effectiveAmountMad : -ev.effectiveAmountMad;
      src.runningBalanceMad = addMoney(src.runningBalanceMad, srcImpact);
      src.transfersOutMad = addMoney(src.transfersOutMad, ev.effectiveAmountMad);
      recordDaily(src, ev.effectiveDate, srcImpact);
      src.ledger.push({
        eventId: ev.id,
        date: ev.effectiveDate,
        title: ev.title,
        eventType: ev.eventType,
        layer: ev.layer,
        direction: 'transfer',
        signedImpactMad: srcImpact,
        runningBalanceMad: src.runningBalanceMad,
        counterpartyWalletId: dst.id,
        counterpartyWalletName: dst.name,
      });

      // Destination wallet: if it is a Credit Liability (e.g. paying off a credit card),
      // transferring money TO it reduces the owed liability without double-counting cash.
      const dstImpact = dst.isLiability ? -ev.effectiveAmountMad : ev.effectiveAmountMad;
      dst.runningBalanceMad = dst.isLiability
        ? Math.max(0, addMoney(dst.runningBalanceMad, dstImpact))
        : addMoney(dst.runningBalanceMad, dstImpact);
      dst.transfersInMad = addMoney(dst.transfersInMad, ev.effectiveAmountMad);
      recordDaily(dst, ev.effectiveDate, dstImpact);
      dst.ledger.push({
        eventId: ev.id,
        date: ev.effectiveDate,
        title: ev.title,
        eventType: ev.eventType,
        layer: ev.layer,
        direction: 'transfer',
        signedImpactMad: dstImpact,
        runningBalanceMad: dst.runningBalanceMad,
        counterpartyWalletId: src.id,
        counterpartyWalletName: src.name,
      });

      // Verify exact net-zero cancellation between two liquid asset wallets
      if (src.isSpendableLiquid && dst.isSpendableLiquid) {
        transferNetCancellationMad = addMoney(
          transferNetCancellationMad,
          addMoney(srcImpact, dstImpact)
        );
      }
      continue;
    }

    // Inflow or Outflow on a single wallet
    const wallet = ev.sourceWalletId ? walletMap.get(ev.sourceWalletId) : undefined;
    if (!wallet) {
      unassignedEvents.push({
        eventId: ev.id,
        date: ev.effectiveDate,
        title: ev.title,
        eventType: ev.eventType,
        direction: ev.direction,
        amountMad: ev.effectiveAmountMad,
        reason: ev.sourceWalletId
          ? 'Assigned wallet no longer exists; select an active wallet.'
          : 'No wallet assigned to this scheduled item.',
      });
      continue;
    }

    let signedImpact = 0;
    if (wallet.isLiability) {
      // On a Credit Card wallet:
      // - Expense/Outflow purchase INCREASES liability owed (+)
      // - Refund/Inflow REDUCES liability owed (-)
      signedImpact = ev.direction === 'outflow' ? ev.effectiveAmountMad : -ev.effectiveAmountMad;
      wallet.runningBalanceMad = Math.max(0, addMoney(wallet.runningBalanceMad, signedImpact));
    } else {
      signedImpact = ev.direction === 'inflow' ? ev.effectiveAmountMad : -ev.effectiveAmountMad;
      wallet.runningBalanceMad = addMoney(wallet.runningBalanceMad, signedImpact);
    }

    if (ev.direction === 'inflow') {
      wallet.totalInflowsMad = addMoney(wallet.totalInflowsMad, ev.effectiveAmountMad);
    } else {
      wallet.totalOutflowsMad = addMoney(wallet.totalOutflowsMad, ev.effectiveAmountMad);
    }

    recordDaily(wallet, ev.effectiveDate, signedImpact);
    wallet.ledger.push({
      eventId: ev.id,
      date: ev.effectiveDate,
      title: ev.title,
      eventType: ev.eventType,
      layer: ev.layer,
      direction: ev.direction,
      signedImpactMad: signedImpact,
      runningBalanceMad: wallet.runningBalanceMad,
    });
  }

  // Build daily checkpoints and lowest-balance / shortfall analytics per wallet
  const allDates: string[] = [];
  for (let i = 0; i <= horizonDays; i++) {
    allDates.push(addDaysYmd(asOfDate, i));
  }

  const walletCards: WalletForecastCard[] = [];
  const liquidDailyTotals = new Map<string, number>();

  for (const w of walletMap.values()) {
    let cursorBal = w.openingBalanceMad;
    let lowestBalanceMad = w.openingBalanceMad;
    let lowestBalanceDate = asOfDate;
    let shortfallDate: string | null = null;
    const dailyCheckpoints: WalletForecastDailyPoint[] = [];

    for (const date of allDates) {
      const dayEntry = w.dailyDeltas.get(date);
      const deltaMad = dayEntry ? dayEntry.deltaMad : 0;
      cursorBal = w.isLiability
        ? Math.max(0, addMoney(cursorBal, deltaMad))
        : addMoney(cursorBal, deltaMad);

      if (!w.isLiability && cursorBal < lowestBalanceMad) {
        lowestBalanceMad = cursorBal;
        lowestBalanceDate = date;
      }
      if (!w.isLiability && cursorBal < 0 && !shortfallDate) {
        shortfallDate = date;
      }
      if (w.isSpendableLiquid) {
        liquidDailyTotals.set(date, addMoney(liquidDailyTotals.get(date) || 0, cursorBal));
      }

      dailyCheckpoints.push({
        date,
        balanceMad: cursorBal,
        deltaMad,
        eventsCount: dayEntry ? dayEntry.count : 0,
      });
    }

    const projectedEndBalanceMad = roundMoney(cursorBal);
    const shortfallWarning = !w.isLiability && lowestBalanceMad < 0;

    walletCards.push({
      walletId: w.id,
      walletName: w.name,
      walletType: w.type,
      accountingClass: w.accountingClass,
      isLiability: w.isLiability,
      isSpendableLiquid: w.isSpendableLiquid,
      isProtectedReserve: w.isProtectedReserve,
      isInvestmentCash: w.isInvestmentCash,
      openingBalanceMad: roundMoney(w.openingBalanceMad),
      projectedEndBalanceMad,
      netChangeMad: subMoney(projectedEndBalanceMad, w.openingBalanceMad),
      lowestBalanceMad: roundMoney(lowestBalanceMad),
      lowestBalanceDate,
      shortfallWarning,
      shortfallDate,
      shortfallAmountMad: shortfallWarning ? Math.abs(roundMoney(lowestBalanceMad)) : 0,
      totalInflowsMad: roundMoney(w.totalInflowsMad),
      totalOutflowsMad: roundMoney(w.totalOutflowsMad),
      transfersInMad: roundMoney(w.transfersInMad),
      transfersOutMad: roundMoney(w.transfersOutMad),
      events: w.ledger,
      dailyCheckpoints,
    });
  }

  // Sort cards: Liquid first (shortfalls on top), then Reserve, Growth, Liability
  const classOrder: Record<WalletForecastCard['accountingClass'], number> = {
    'Liquid Asset': 0,
    'Reserve Asset': 1,
    'Growth Asset': 2,
    'Credit Liability': 3,
  };
  walletCards.sort((a, b) => {
    const co = classOrder[a.accountingClass] - classOrder[b.accountingClass];
    if (co !== 0) return co;
    if (a.shortfallWarning !== b.shortfallWarning) return a.shortfallWarning ? -1 : 1;
    return b.openingBalanceMad - a.openingBalanceMad;
  });

  // Consolidated reconciliation
  const sumOpening = (pred: (c: WalletForecastCard) => boolean) =>
    walletCards.filter(pred).reduce((s, c) => addMoney(s, c.openingBalanceMad), 0);
  const sumEnd = (pred: (c: WalletForecastCard) => boolean) =>
    walletCards.filter(pred).reduce((s, c) => addMoney(s, c.projectedEndBalanceMad), 0);

  const liquidOpeningMad = sumOpening((c) => c.isSpendableLiquid);
  const liquidProjectedEndMad = sumEnd((c) => c.isSpendableLiquid);
  const protectedReservesOpeningMad = sumOpening((c) => c.isProtectedReserve);
  const protectedReservesProjectedEndMad = sumEnd((c) => c.isProtectedReserve);
  const investmentCashOpeningMad = sumOpening((c) => c.isInvestmentCash);
  const investmentCashProjectedEndMad = sumEnd((c) => c.isInvestmentCash);
  const creditLiabilitiesOpeningMad = sumOpening((c) => c.isLiability);
  const creditLiabilitiesProjectedEndMad = sumEnd((c) => c.isLiability);

  let liquidLowestMad = liquidOpeningMad;
  let liquidLowestDate = asOfDate;
  for (const [date, total] of liquidDailyTotals.entries()) {
    if (total < liquidLowestMad) {
      liquidLowestMad = total;
      liquidLowestDate = date;
    }
  }

  const netPositionOpeningMad = subMoney(
    addMoney(addMoney(liquidOpeningMad, protectedReservesOpeningMad), investmentCashOpeningMad),
    creditLiabilitiesOpeningMad
  );
  const netPositionProjectedEndMad = subMoney(
    addMoney(
      addMoney(liquidProjectedEndMad, protectedReservesProjectedEndMad),
      investmentCashProjectedEndMad
    ),
    creditLiabilitiesProjectedEndMad
  );

  const unassignedNetImpactMad = unassignedEvents.reduce((sum, ev) => {
    if (ev.direction === 'inflow') return addMoney(sum, ev.amountMad);
    if (ev.direction === 'outflow') return subMoney(sum, ev.amountMad);
    return sum;
  }, 0);

  const dataGaps: string[] = [];
  if (unassignedEvents.length > 0) {
    dataGaps.push(
      `${unassignedEvents.length} scheduled item${unassignedEvents.length === 1 ? '' : 's'} have no active wallet assigned.`
    );
  }
  const hasPayroll = resolvedEvents.some((e) => e.eventType === 'payroll');
  if (!hasPayroll && horizonDays >= 30) {
    dataGaps.push('No upcoming payroll schedule found within the selected forecast horizon.');
  }
  if (walletCards.length === 0) {
    dataGaps.push('Add at least one active wallet to project wallet-level cash flow.');
  }

  const confidenceTier: WalletForecastConfidenceTier =
    dataGaps.length === 0 && resolvedEvents.length >= 2
      ? 'high'
      : dataGaps.length <= 1
        ? 'medium'
        : 'low';

  return {
    asOfDate,
    horizonDays,
    endDate,
    scenario,
    wallets: walletCards,
    unassignedEvents,
    consolidated: {
      liquidOpeningMad,
      liquidProjectedEndMad,
      liquidLowestMad: roundMoney(liquidLowestMad),
      liquidLowestDate,
      protectedReservesOpeningMad,
      protectedReservesProjectedEndMad,
      investmentCashOpeningMad,
      investmentCashProjectedEndMad,
      creditLiabilitiesOpeningMad,
      creditLiabilitiesProjectedEndMad,
      netPositionOpeningMad,
      netPositionProjectedEndMad,
      transferNetCancellationMad: roundMoney(transferNetCancellationMad),
      unassignedNetImpactMad: roundMoney(unassignedNetImpactMad),
      confidenceTier,
      dataGaps,
    },
  };
}
