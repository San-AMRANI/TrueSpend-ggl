import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  safeJsonParse,
  parseSavedScenario,
  parseFinancialRuleDetails,
  normalizeStatementImportResult,
  buildReviewDecisionPayload,
  buildPayrollCreatePayload,
  buildPayrollUpdatePayload,
  buildPayrollConfirmPayload,
  normalizeJournalAuditSummary,
  buildFinancialRulePayload,
} from '../src/lib/auditContracts.js';
import {
  getCycleMeta,
  getNormalizedMonthlyAmount,
  shiftDateByCycle,
} from '../src/lib/subscriptionCycles.js';
import { pickRandomFact, type FinancialFact } from '../src/lib/financialFacts.js';
import type { FinancialRuleItem, SavedWhatIfScenario } from '../src/types/index.js';

function runFrontendContractTests() {
  // 1. safeJsonParse handles valid JSON, null/undefined, and malformed strings
  {
    assert.deepEqual(safeJsonParse('{"a":1,"b":"ok"}', {}), { a: 1, b: 'ok' });
    assert.deepEqual(safeJsonParse<number[]>('[10,20]', []), [10, 20]);
    assert.deepEqual(safeJsonParse(null, { fallback: true }), { fallback: true });
    assert.deepEqual(safeJsonParse('{invalid json', { fallback: true }), { fallback: true });
    console.log('✓ Test 1 passed: safeJsonParse cleanly parses JSON and isolates malformed payloads.');
  }

  // 2. parseSavedScenario extracts baselineSnapshot, assumptions, events, and computes deltaVsBaselineMad fallback
  {
    const rawScenario: SavedWhatIfScenario = {
      id: 'scen-1',
      userId: 'user-1',
      name: 'Aggressive Debt Payoff + DCA',
      description: 'Cut dining 20% and increase equity DCA',
      isApprovedPlan: true,
      baselineSnapshotJson: JSON.stringify({
        startingCashMad: 25000,
        startingNetWorthMad: 120000,
        emergencyBufferMad: 15000,
      }),
      assumptionsJson: JSON.stringify({
        horizonMonths: 12,
        discretionaryCutPercent: 20,
        extraMonthlyDcaMad: 1500,
      }),
      eventsJson: JSON.stringify([
        { id: 'ev-1', label: 'Year-end bonus', amountMad: 8000, monthOffset: 6, kind: 'one_time' },
      ]),
      projectedSummaryJson: JSON.stringify({
        baselineNetWorth12m: 150000,
        simulatedNetWorth12m: 174500,
        lowest30dBalance: 18500,
        survivalRunwayDays: 145,
      }),
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    };

    const parsed = parseSavedScenario(rawScenario);
    assert.equal(parsed.id, 'scen-1');
    assert.equal(parsed.isApprovedPlan, true);
    assert.equal(parsed.baselineSnapshot.startingNetWorthMad, 120000);
    assert.equal(parsed.assumptions.extraMonthlyDcaMad, 1500);
    assert.equal(parsed.events.length, 1);
    assert.equal(parsed.projectedSummary.deltaVsBaselineMad, 24500);
    assert.equal(parsed.projectedSummary.survivalRunwayDays, 145);
    console.log('✓ Test 2 passed: parseSavedScenario normalizes snapshots, events, assumptions, and deltas.');
  }

  // 3. parseFinancialRuleDetails turns raw JSON conditions and actionPayload into readable chips + summaries
  {
    const rule: FinancialRuleItem = {
      id: 'rule-1',
      userId: 'user-1',
      name: 'Auto-Save 25% of Salary',
      triggerType: 'payroll_confirmed',
      conditionsJson: JSON.stringify({
        transactionType: 'Income',
        minAmount: 8000,
        cooldownHours: 24,
      }),
      actionType: 'prepare_allocation',
      actionPayloadJson: JSON.stringify({
        percent: 25,
        target: 'Emergency Vault',
      }),
      enabled: true,
      approvalPolicy: 'draft_for_approval',
      version: 1,
      lastTriggeredAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const parsed = parseFinancialRuleDetails(rule);
    assert.ok(parsed.conditionChips.includes('Type: Income'));
    assert.ok(parsed.conditionChips.includes('Min: 8000 MAD'));
    assert.ok(parsed.conditionChips.includes('Cooldown 24h'));
    assert.equal(parsed.actionSummary, 'Draft 25% allocation -> Emergency Vault');
    console.log('✓ Test 3 passed: parseFinancialRuleDetails renders deterministic human-readable condition chips & actions.');
  }

  // 4. normalizeStatementImportResult normalizes both flat and { batch, rows } API shapes
  {
    const normalized = normalizeStatementImportResult({
      batch: {
        id: 'batch-1',
        fileName: 'cih_march.csv',
        totalRows: 3,
        matchedCount: 1,
        unmatchedCount: 1,
        ambiguousCount: 1,
        duplicateCount: 0,
        reconciledVariance: '125.50',
      },
      rows: [
        {
          id: 'row-1',
          batchId: 'batch-1',
          rowIndex: 1,
          rowHash: 'hash-1',
          rawDate: '2026-03-01',
          description: 'MARJANE RABAT',
          rawAmount: '-450.00',
          rawCurrency: 'MAD',
          status: 'unmatched',
        },
      ],
    });
    assert.equal(normalized.batch.id, 'batch-1');
    assert.equal(normalized.batch.reconciledVariance, '125.50');
    assert.equal(normalized.rows.length, 1);
    assert.equal(normalized.rows[0].description, 'MARJANE RABAT');
    console.log('✓ Test 4 passed: normalizeStatementImportResult aligns batch & rows contracts.');
  }

  // 5. buildReviewDecisionPayload & buildPayrollConfirmPayload enforce canonical backend DTO field names
  {
    const reviewPayload = buildReviewDecisionPayload({
      action: 'post_transaction',
      walletId: 'wallet-bank',
      category: 'Dining',
      amount: 145.5,
      description: '  Cafe Paul  ',
    });
    assert.deepEqual(reviewPayload, {
      action: 'post_transaction',
      walletId: 'wallet-bank',
      category: 'Dining',
      amount: 145.5,
      description: 'Cafe Paul',
    });

    const payrollPayload = buildPayrollConfirmPayload({
      confirmedAmount: 15200,
      confirmedDate: '2026-03-28',
      walletId: 'wallet-bank',
      varianceNotes: '  Bonus included ',
    });
    assert.deepEqual(payrollPayload, {
      confirmedAmount: 15200,
      confirmedDate: '2026-03-28',
      walletId: 'wallet-bank',
      varianceNotes: 'Bonus included',
    });
    assert.ok(!('confirmedAt' in payrollPayload), 'Must send confirmedDate rather than legacy confirmedAt');
    console.log('✓ Test 5 passed: Review decision and payroll confirmation payloads match backend DTOs.');
  }

  // 6. Navigation integrity: every DashboardTab union value exists once in NAV_ITEMS, with no stale whatif tab
  {
    const typesSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/types/index.ts'), 'utf8');
    const navSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/config/navigation.ts'), 'utf8');

    const unionMatch = typesSrc.match(/export type DashboardTab\s*=([\s\S]*?);/);
    assert.ok(unionMatch, 'DashboardTab union must exist in src/types/index.ts');
    const unionTabs = Array.from(unionMatch[1].matchAll(/'([a-z_]+)'/g)).map((m) => m[1]);
    assert.ok(unionTabs.length >= 15, `Expected full DashboardTab list, got ${unionTabs.length}`);
    assert.ok(!unionTabs.includes('whatif'), 'Removed legacy whatif tab must not exist in DashboardTab');
    assert.ok(unionTabs.includes('accounts'), 'Consolidated accounts tab must exist in DashboardTab');

    const navIds = Array.from(navSrc.matchAll(/\bid:\s*'([a-z_]+)'/g))
      .map((m) => m[1])
      .filter((id) => unionTabs.includes(id));

    const uniqueNavIds = new Set(navIds);
    assert.equal(navIds.length, uniqueNavIds.size, 'NAV_ITEMS must not contain duplicate DashboardTab IDs');
    for (const tab of unionTabs) {
      assert.ok(uniqueNavIds.has(tab), `DashboardTab "${tab}" must be present in NAV_ITEMS`);
    }
    console.log(`✓ Test 6 passed: Unified navigation covers all ${unionTabs.length} DashboardTab routes with zero duplicates.`);
  }

  // 7. Subscription multi-month billing cycles & upgrade/downgrade normalization (e.g. 3 Months -> 10 Months / Yearly)
  {
    const tenMonthMeta = getCycleMeta('every_10_months');
    assert.equal(tenMonthMeta.months, 10);
    assert.equal(tenMonthMeta.shortLabel, '10 Months');
    assert.equal(tenMonthMeta.isMultiMonth, true);

    assert.equal(getNormalizedMonthlyAmount(1800, 'every_10_months'), 180);
    assert.equal(getNormalizedMonthlyAmount(300, 'every_3_months'), 100);
    assert.equal(getNormalizedMonthlyAmount(2400, 'yearly'), 200);

    const start = new Date('2026-01-15T00:00:00Z');
    const plus3 = shiftDateByCycle(start, 'every_3_months', 1);
    const plus10 = shiftDateByCycle(start, 'every_10_months', 1);
    const plus12 = shiftDateByCycle(start, 'yearly', 1);
    assert.equal(plus3.toISOString().slice(0, 10), '2026-04-15');
    assert.equal(plus10.toISOString().slice(0, 10), '2026-11-15');
    assert.equal(plus12.toISOString().slice(0, 10), '2027-01-15');

    // Verify backend & frontend subscription upgrade/downgrade wiring exists cleanly
    const subTabSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/dashboard/SubscriptionsTab.tsx'),
      'utf8'
    );
    assert.ok(subTabSrc.includes('change-plan') || subTabSrc.includes('onChangeSubscriptionPlan'));
    assert.ok(subTabSrc.includes('every_10_months'));
    console.log('✓ Test 7 passed: Subscription multi-month cycles (3m, 10m, 1y) & upgrade/downgrade contracts verified.');
  }

  // 8. Payroll destination bank account / wallet selection & pre-confirmation updates
  {
    const createPayload = buildPayrollCreatePayload({
      scheduledFor: '2026-05-28',
      amount: 14500,
      walletId: 'wallet-cih-bank',
    });
    assert.deepEqual(createPayload, {
      scheduledFor: '2026-05-28',
      amount: 14500,
      walletId: 'wallet-cih-bank',
    });

    const updatePayload = buildPayrollUpdatePayload({
      walletId: 'wallet-attijari-bank',
    });
    assert.deepEqual(updatePayload, {
      walletId: 'wallet-attijari-bank',
    });

    const calSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/dashboard/FinancialCalendarTab.tsx'),
      'utf8'
    );
    assert.ok(calSrc.includes('payroll-wallet'));
    assert.ok(calSrc.includes('expected-payroll-wallet'));
    assert.ok(calSrc.includes('onUpdatePayroll'));
    assert.ok(calSrc.includes('resolvedPayrollWallet'));

    const payrollSvcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'server/services/PayrollService.ts'),
      'utf8'
    );
    assert.ok(payrollSvcSrc.includes('updatePayroll'));
    assert.ok(payrollSvcSrc.includes('resolveTargetWallet'));
    console.log('✓ Test 8 passed: Payroll destination bank/wallet setup, update, and confirmation contracts verified.');
  }

  // 9. normalizeJournalAuditSummary prevents undefined.toFixed() crashes across canonical, legacy, & partial payloads
  {
    const legacyShape = normalizeJournalAuditSummary({
      totalEntries: 12,
      totalDebitsMad: 4500,
      totalCreditsMad: 4500,
      isLedgerBalanced: true,
      estimatedBackfillCount: 4,
      reversalCount: 1,
      walletComparison: [
        {
          walletId: 'w-1',
          walletName: 'CIH Checking',
          accountSubtype: 'Checking',
          currency: 'MAD',
          legacyBalance: 12500.5,
          journalBalance: 12500.5,
          variance: 0,
        },
        {
          walletId: 'w-2',
          walletName: 'Empty Partial Wallet',
        },
      ],
      recentEntries: [{ id: 'je-1', lines: [{ id: 'jl-1' }, { id: 'jl-2' }] }],
    });

    assert.equal(legacyShape.isSystemBalanced, true);
    assert.equal(legacyShape.totalLines, 2);
    assert.equal(legacyShape.backfilledEntriesCount, 4);
    assert.equal(legacyShape.reversedEntriesCount, 1);
    assert.equal(legacyShape.walletComparison[0].legacyBalanceMad.toFixed(2), '12500.50');
    assert.equal(legacyShape.walletComparison[0].journalComputedBalanceMad.toFixed(2), '12500.50');
    assert.equal(legacyShape.walletComparison[0].discrepancyMad.toFixed(2), '0.00');
    assert.equal(legacyShape.walletComparison[1].legacyBalanceMad.toFixed(2), '0.00');
    assert.equal(legacyShape.walletComparison[1].discrepancyMad.toFixed(2), '0.00');
    console.log('✓ Test 9 passed: normalizeJournalAuditSummary coerces legacy and partial shapes with safe numeric guarantees.');
  }

  // 10. Financial Facts & Signals periodic random picker for SpexCompanionPet
  {
    const sampleFacts: FinancialFact[] = [
      { id: 'f-1', type: 'liquidity', title: 'Liquidity', message: 'Healthy cushion', value: '5,000 MAD', icon: 'wallet', priority: 2 },
      { id: 'f-2', type: 'budget', title: 'Budget Health', message: 'On track', value: '4/5 budgets', icon: 'target', priority: 2 },
      { id: 'f-3', type: 'spending', title: 'Top Category', message: 'Groceries leads', value: '1,200 MAD', icon: 'bar-chart', priority: 3 },
    ];
    assert.equal(pickRandomFact([]), null);
    assert.equal(pickRandomFact([sampleFacts[0]])?.id, 'f-1');

    const pickedAfterTwo = pickRandomFact(sampleFacts, ['f-1', 'f-2']);
    assert.equal(pickedAfterTwo?.id, 'f-3', 'Should prioritize unseen signal facts before repeating');

    const pickedAfterAll = pickRandomFact(sampleFacts, ['f-1', 'f-2', 'f-3']);
    assert.ok(pickedAfterAll && pickedAfterAll.id !== 'f-3', 'Must avoid immediate back-to-back repetition when cycling');

    const petSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/common/SpexCompanionPet.tsx'),
      'utf8',
    );
    assert.ok(petSrc.includes('pickRandomFact'));
    assert.ok(petSrc.includes('AUTO_SIGNAL_INTERVAL_MS'));
    console.log('✓ Test 10 passed: Financial Facts Signal engine rotates non-repeating random cards into SpexCompanionPet.');
  }

  // 11. buildFinancialRulePayload rejects blank/invalid numeric inputs with explicit messages instead of silent no-ops
  {
    const missingName = buildFinancialRulePayload({
      name: '   ',
      triggerType: 'transaction_posted',
      condField: 'minAmount',
      condVal: '500',
      actionType: 'send_notification',
    });
    assert.equal(missingName.ok, false);
    if (!missingName.ok) assert.ok(missingName.error.includes('Rule Name'));

    const missingCond = buildFinancialRulePayload({
      name: 'Large Spend Alert',
      triggerType: 'transaction_posted',
      condField: 'minAmount',
      condVal: '',
      actionType: 'send_notification',
    });
    assert.equal(missingCond.ok, false);
    if (!missingCond.ok) assert.ok(missingCond.error.includes('condition value'));

    const badNumber = buildFinancialRulePayload({
      name: 'Large Spend Alert',
      triggerType: 'transaction_posted',
      condField: 'minAmount',
      condVal: 'abc MAD',
      actionType: 'send_notification',
    });
    assert.equal(badNumber.ok, false);
    if (!badNumber.ok) assert.ok(badNumber.error.includes('valid non-negative number'));

    const validNumeric = buildFinancialRulePayload({
      name: 'Large Spend Alert',
      triggerType: 'transaction_posted',
      condField: 'minAmount',
      condVal: '1,250',
      actionType: 'send_notification',
    });
    assert.equal(validNumeric.ok, true);
    if (validNumeric.ok) {
      assert.equal(validNumeric.payload.conditions.minAmount, 1250);
      assert.equal(validNumeric.payload.approvalPolicy, 'notify_only');
    }

    const validCounterparty = buildFinancialRulePayload({
      name: 'Uber Tracker',
      triggerType: 'transaction_posted',
      condField: 'counterparty',
      condVal: 'Uber',
      actionType: 'create_review_draft',
    });
    assert.equal(validCounterparty.ok, true);
    if (validCounterparty.ok) {
      assert.equal(validCounterparty.payload.conditions.counterparty, 'Uber');
      assert.equal(validCounterparty.payload.approvalPolicy, 'draft_for_approval');
    }
    console.log('✓ Test 11 passed: buildFinancialRulePayload validates rule inputs cleanly without silent no-ops.');
  }

  console.log('\nAll Frontend Audit Contract tests passed!');
}

runFrontendContractTests();
