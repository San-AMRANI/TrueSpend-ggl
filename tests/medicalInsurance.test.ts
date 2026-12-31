import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOROCCAN_INSURANCE_PRESETS,
  computeDossierDeadlineDate,
  computeMedicalCapUsage,
  estimateMedicalReimbursement,
  getInsurerDisplayName,
  parseMedicalClaimJson,
  parseMedicalInsuranceJson,
  reconcileMedicalClaimSettlement,
  sanitizeMedicalClaim,
  sanitizeMedicalInsuranceProfile,
  summarizeMedicalPeriod,
  type MedicalClaimMetadata,
  type MedicalInsuranceProfile,
} from '../src/lib/medicalInsurance.js';
import { computeSmartPatternBudget } from '../src/lib/smartPatternBudget.js';
import { buildAiContextSnapshot } from '../src/lib/aiContext.js';
import type { Transaction, Payroll } from '../src/types/index.js';

test('Moroccan AMO CNSS applies 70% TNR cap on GP & Specialist consultations', () => {
  const cnss: MedicalInsuranceProfile = { planId: 'amo_cnss' };

  // Specialist paid 400 MAD -> CNSS TNR cap is 250 MAD -> 70% * 250 = 175 MAD
  const specialist = estimateMedicalReimbursement({
    grossPaidMad: 400,
    careType: 'consultation_specialist',
    profile: cnss,
    transactionDate: '2026-05-01',
  });
  assert.equal(specialist.expectedReimbursementMad, 175);
  assert.equal(specialist.estimatedNetOutOfPocketMad, 225);
  assert.equal(specialist.dossierDeadlineDate, '2026-06-30');
  assert.equal(specialist.defaultClaimStatus, 'draft');

  // GP paid 200 MAD -> CNSS TNR cap is 150 MAD -> 70% * 150 = 105 MAD
  const gp = estimateMedicalReimbursement({
    grossPaidMad: 200,
    careType: 'consultation_gp',
    profile: cnss,
    transactionDate: '2026-05-01',
  });
  assert.equal(gp.expectedReimbursementMad, 105);
  assert.equal(gp.estimatedNetOutOfPocketMad, 95);
});

test('Moroccan AMO CNOPS applies 80% TNR cap on consultations', () => {
  const cnops: MedicalInsuranceProfile = { planId: 'amo_cnops' };
  const specialist = estimateMedicalReimbursement({
    grossPaidMad: 400,
    careType: 'consultation_specialist',
    profile: cnops,
    transactionDate: '2026-05-01',
  });
  assert.equal(specialist.expectedReimbursementMad, 200); // 80% of 250 MAD TNR
  assert.equal(specialist.estimatedNetOutOfPocketMad, 200);
});

test('AMO + Mutuelle Standard (80%) & Premium (90%) cover full actual fee without AMO TNR cap', () => {
  const std = estimateMedicalReimbursement({
    grossPaidMad: 400,
    careType: 'consultation_specialist',
    profile: { planId: 'amo_mutuelle_standard', insurerName: 'AXA Assurance Maroc' },
    transactionDate: '2026-05-01',
  });
  assert.equal(std.expectedReimbursementMad, 320);
  assert.equal(std.estimatedNetOutOfPocketMad, 80);
  assert.equal(std.insurerName, 'AXA Assurance Maroc');

  const prem = estimateMedicalReimbursement({
    grossPaidMad: 400,
    careType: 'consultation_specialist',
    profile: { planId: 'amo_mutuelle_premium' },
    transactionDate: '2026-05-01',
  });
  assert.equal(prem.expectedReimbursementMad, 360);
  assert.equal(prem.estimatedNetOutOfPocketMad, 40);
});

test('No insurance plan and uncovered care types return 0 reimbursement', () => {
  const selfPay = estimateMedicalReimbursement({
    grossPaidMad: 350,
    careType: 'consultation_specialist',
    profile: { planId: 'none' },
  });
  assert.equal(selfPay.expectedReimbursementMad, 0);
  assert.equal(selfPay.estimatedNetOutOfPocketMad, 350);
  assert.equal(selfPay.defaultClaimStatus, 'uncovered');
  assert.equal(selfPay.dossierDeadlineDate, null);

  const wellness = estimateMedicalReimbursement({
    grossPaidMad: 500,
    careType: 'wellness_non_covered',
    profile: { planId: 'amo_mutuelle_premium' },
  });
  assert.equal(wellness.expectedReimbursementMad, 0);
  assert.equal(wellness.defaultClaimStatus, 'uncovered');
});

test('Pharmacy medicine tiers: standard, generic (90%), ALD (100%), and OTC (0%)', () => {
  const profile: MedicalInsuranceProfile = { planId: 'amo_mutuelle_standard' };

  const stdMed = estimateMedicalReimbursement({
    grossPaidMad: 200,
    careType: 'pharmacy',
    medicineTier: 'standard',
    profile,
  });
  assert.equal(stdMed.expectedReimbursementMad, 170); // 85%

  const genericMed = estimateMedicalReimbursement({
    grossPaidMad: 200,
    careType: 'pharmacy',
    medicineTier: 'generic',
    profile,
  });
  assert.equal(genericMed.expectedReimbursementMad, 180); // 90%

  const aldMed = estimateMedicalReimbursement({
    grossPaidMad: 200,
    careType: 'pharmacy',
    medicineTier: 'ald',
    profile,
  });
  assert.equal(aldMed.expectedReimbursementMad, 200); // 100%

  const otcMed = estimateMedicalReimbursement({
    grossPaidMad: 200,
    careType: 'pharmacy',
    medicineTier: 'otc',
    profile,
  });
  assert.equal(otcMed.expectedReimbursementMad, 0);
  assert.equal(otcMed.defaultClaimStatus, 'uncovered');
});

test('Optical 24-month forfait and Dental annual cap clip reimbursements accurately with warnings', () => {
  const profile: MedicalInsuranceProfile = { planId: 'amo_mutuelle_standard' };
  const preset = MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_standard;
  assert.equal(preset.opticalForfait24MoMad, 1500);
  assert.equal(preset.dentalAnnualCapMad, 3500);

  // Glasses costing 2,200 MAD with 1,000 MAD already used in 24-mo window -> max 500 MAD left
  const optical = estimateMedicalReimbursement({
    grossPaidMad: 2200,
    careType: 'optical',
    profile,
    opticalUsedInWindowMad: 1000,
  });
  assert.equal(optical.expectedReimbursementMad, 500);
  assert.equal(optical.estimatedNetOutOfPocketMad, 1700);
  assert.ok(optical.capWarning && optical.capWarning.includes('1,500 MAD'));

  // Dental costing 3,000 MAD (80% = 2,400) with 2,500 MAD already used -> max 1,000 MAD left
  const dental = estimateMedicalReimbursement({
    grossPaidMad: 3000,
    careType: 'dental',
    profile,
    dentalUsedInYearMad: 2500,
  });
  assert.equal(dental.expectedReimbursementMad, 1000);
  assert.equal(dental.estimatedNetOutOfPocketMad, 2000);
  assert.ok(dental.capWarning && dental.capWarning.includes('3,500 MAD'));
});

test('Tiers Payant records co-pay only with zero reimbursement receivable and no dossier deadline', () => {
  const tp = estimateMedicalReimbursement({
    grossPaidMad: 600,
    careType: 'hospital',
    settlementMode: 'tiers_payant',
    profile: { planId: 'amo_mutuelle_standard' },
  });
  assert.equal(tp.expectedReimbursementMad, 0);
  assert.equal(tp.estimatedNetOutOfPocketMad, 600);
  assert.equal(tp.defaultClaimStatus, 'tiers_payant');
  assert.equal(tp.dossierDeadlineDate, null);
});

test('60-day Moroccan dossier deadline and JSON sanitizers behave reliably', () => {
  assert.equal(computeDossierDeadlineDate('2026-03-01', 60), '2026-04-30');
  const parsedProfile = parseMedicalInsuranceJson('{"planId":"amo_cnss","insurerName":"CNSS Maroc"}');
  assert.equal(parsedProfile.planId, 'amo_cnss');
  assert.equal(getInsurerDisplayName(parsedProfile), 'CNSS Maroc');

  const fallbackProfile = sanitizeMedicalInsuranceProfile({ planId: 'invalid_plan' as any });
  assert.equal(fallbackProfile.planId, 'amo_mutuelle_standard');

  const parsedClaim = parseMedicalClaimJson(
    JSON.stringify({
      careType: 'optical',
      settlementMode: 'advance_claim',
      planId: 'amo_mutuelle_standard',
      insurerName: 'Wafa Assurance',
      expectedReimbursementMad: 1500,
      estimatedRatePct: 68.2,
      claimStatus: 'submitted',
    }),
  );
  assert.equal(parsedClaim?.careType, 'optical');
  assert.equal(parsedClaim?.claimStatus, 'submitted');
});

test('summarizeMedicalPeriod & computeMedicalCapUsage track gross/reimbursable/net, Cleared debts, and expiring dossiers', () => {
  const now = new Date('2026-05-15T12:00:00Z');
  const payrolls: Payroll[] = [];
  const txs: Transaction[] = [
    {
      id: 'tx-open-urgent',
      userId: 'u-1',
      amount: '400',
      type: 'Expense',
      category: '🩺 Health & Medical',
      notes: 'Cardiologist visit',
      createdAt: '2026-05-05T10:00:00Z',
      medicalClaim: {
        careType: 'consultation_specialist',
        settlementMode: 'advance_claim',
        planId: 'amo_mutuelle_standard',
        insurerName: 'AXA Mutuelle',
        expectedReimbursementMad: 320,
        estimatedRatePct: 80,
        calculationBasis: '80% complementary coverage',
        dossierDeadlineDate: '2026-05-25', // 10 days left -> expiring soon
        claimStatus: 'draft',
      },
      splits: [
        {
          id: 'sp-1',
          reimbursableAmount: '320',
          linkedContactId: 'debt-1',
          linkedContactName: 'AXA Mutuelle',
          linkedDebtType: 'Receivable',
          counterpartyType: 'Institution',
          remainingBalance: '320',
          status: 'Pending',
        },
      ],
    },
    {
      id: 'tx-cleared-optical',
      userId: 'u-1',
      amount: '2000',
      type: 'Expense',
      category: '🩺 Health & Medical',
      notes: 'Prescription glasses',
      createdAt: '2026-05-02T10:00:00Z',
      medicalClaim: {
        careType: 'optical',
        settlementMode: 'advance_claim',
        planId: 'amo_mutuelle_standard',
        insurerName: 'AXA Mutuelle',
        expectedReimbursementMad: 1500,
        estimatedRatePct: 75,
        calculationBasis: 'Optical forfait 24 months',
        dossierDeadlineDate: '2026-07-01',
        claimStatus: 'reimbursed',
      },
      splits: [
        {
          id: 'sp-2',
          reimbursableAmount: '1500',
          linkedContactId: 'debt-2',
          linkedContactName: 'AXA Mutuelle',
          linkedDebtType: 'Receivable',
          counterpartyType: 'Institution',
          remainingBalance: '0',
          status: 'Cleared',
        },
      ],
    },
  ];

  const summary = summarizeMedicalPeriod({
    transactions: txs,
    year: 2026,
    month: 5,
    payrolls,
    now,
  });

  assert.equal(summary.grossPaidMad, 2400);
  assert.equal(summary.totalReimbursableMad, 1820);
  assert.equal(summary.receivedReimbursementMad, 1500);
  assert.equal(summary.pendingReimbursementMad, 320);
  assert.equal(summary.netOutOfPocketMad, 580);
  assert.equal(summary.pendingClaimsCount, 1);
  assert.equal(summary.expiringSoonCount, 1);
  assert.equal(summary.pendingClaims[0].transactionId, 'tx-open-urgent');

  const caps = computeMedicalCapUsage({
    transactions: txs,
    profile: { planId: 'amo_mutuelle_standard' },
    now,
  });
  assert.equal(caps.opticalUsed24MoMad, 1500);
  assert.equal(caps.opticalRemainingMad, 0);
});

test('computeSmartPatternBudget & buildAiContextSnapshot calibrate Health & Medical net of Moroccan insurance', () => {
  const zeroHistoryInsured = computeSmartPatternBudget({
    transactions: [],
    payrolls: [],
    targetYear: 2026,
    targetMonth: 6,
    targetIncomeMad: 10000,
    medicalInsurance: { planId: 'amo_mutuelle_premium', insurerName: 'CMIM' },
  });
  const insuredHealth = zeroHistoryInsured.allocations.find((a) => a.category === '🩺 Health & Medical');
  assert.ok(insuredHealth);
  assert.equal(insuredHealth.amount, 250); // 2.5% recommended for premium mutuelle
  assert.equal(insuredHealth.patternTag, 'Net of Insurance');

  const zeroHistorySelfPay = computeSmartPatternBudget({
    transactions: [],
    payrolls: [],
    targetYear: 2026,
    targetMonth: 6,
    targetIncomeMad: 10000,
    medicalInsurance: { planId: 'none' },
  });
  const selfPayHealth = zeroHistorySelfPay.allocations.find((a) => a.category === '🩺 Health & Medical');
  assert.ok(selfPayHealth);
  assert.equal(selfPayHealth.amount, 550); // 5.5% self-pay medical buffer

  // Historical period with 1,000 MAD gross medical -> 800 MAD insurance reimbursement -> 200 MAD net
  const txs: Transaction[] = [
    {
      id: 'inc-1',
      userId: 'u-1',
      amount: '10000',
      type: 'Income',
      category: '💰 Salary',
      createdAt: '2026-04-01T09:00:00Z',
    },
    {
      id: 'med-1',
      userId: 'u-1',
      amount: '1000',
      type: 'Expense',
      category: '🩺 Health & Medical',
      notes: 'Specialist & Lab',
      createdAt: '2026-04-10T10:00:00Z',
      medicalClaim: {
        careType: 'consultation_specialist',
        settlementMode: 'advance_claim',
        planId: 'amo_mutuelle_standard',
        insurerName: 'Wafa Assurance',
        expectedReimbursementMad: 800,
        estimatedRatePct: 80,
        calculationBasis: '80% complementary coverage',
        dossierDeadlineDate: '2026-06-09',
        claimStatus: 'submitted',
      },
      splits: [
        {
          id: 'sp-med-1',
          reimbursableAmount: '800',
          linkedContactId: 'debt-med-1',
          linkedContactName: 'Wafa Assurance',
          linkedDebtType: 'Receivable',
          counterpartyType: 'Institution',
          remainingBalance: '800',
          status: 'Pending',
        },
      ],
    },
  ];

  const histPlan = computeSmartPatternBudget({
    transactions: txs,
    payrolls: [],
    targetYear: 2026,
    targetMonth: 5,
    targetIncomeMad: 10000,
    medicalInsurance: { planId: 'amo_mutuelle_standard', insurerName: 'Wafa Assurance' },
    now: new Date('2026-05-05T12:00:00Z'),
  });
  const histHealth = histPlan.allocations.find((a) => a.category === '🩺 Health & Medical');
  assert.ok(histHealth);
  // Must reflect ~200 MAD net out-of-pocket, NOT 1,000 MAD gross!
  assert.ok(histHealth.amount >= 190 && histHealth.amount <= 240, `Expected net health budget near 200, got ${histHealth.amount}`);
  assert.equal(histHealth.patternTag, 'Net of Insurance');
  assert.ok(histHealth.reasoning.includes('Wafa Assurance'));

  // AI Context Snapshot exposes medicalInsurance summary
  const snapshot = buildAiContextSnapshot({
    kpis: null,
    transactions: txs,
    debts: [],
    budgets: [],
    payrolls: [],
    userSettings: {
      medicalInsurance: { planId: 'amo_mutuelle_standard', insurerName: 'Wafa Assurance' },
    },
  });
  assert.ok(snapshot.medicalInsurance);
  assert.equal(snapshot.medicalInsurance.insurerName, 'Wafa Assurance');
  assert.equal(snapshot.medicalInsurance.pendingClaimsCount, 1);
  assert.equal(snapshot.medicalInsurance.pendingDossiers[0].remainingReimbursementMad, 800);
});

test('Sanlam AMC Executive preset models 4,000 MAD / 12 months optical, 90% care, 6,000 MAD dental, maternity & 90d filing', () => {
  const sanlamExec: MedicalInsuranceProfile = { planId: 'sanlam_amc_executive' };

  // Optical purchase of 4,500 MAD -> 90% = 4,050, capped at 4,000 MAD / 12 months
  const optical = estimateMedicalReimbursement({
    grossPaidMad: 4500,
    careType: 'optical',
    profile: sanlamExec,
    transactionDate: '2026-05-01',
  });
  assert.equal(optical.expectedReimbursementMad, 4000);
  assert.equal(optical.estimatedNetOutOfPocketMad, 500);
  assert.equal(optical.filingDeadlineDays, 90);
  assert.equal(optical.dossierDeadlineDate, '2026-07-30');
  assert.ok(optical.calculationBasis.includes('4,000 MAD / 12 months'));
  assert.ok(optical.capWarning && optical.capWarning.includes('12-month forfait'));

  // Maternity normal delivery of 8,000 MAD -> capped at 4,000 MAD normal delivery forfait
  const maternity = estimateMedicalReimbursement({
    grossPaidMad: 8000,
    careType: 'maternity',
    profile: sanlamExec,
    transactionDate: '2026-05-01',
  });
  assert.equal(maternity.expectedReimbursementMad, 4000);
  assert.ok(maternity.capWarning && maternity.capWarning.includes('Normal delivery forfait'));

  // 14-month-old optical claim falls OUTSIDE a 12-month window, but INSIDE a 24-month window
  const now = new Date('2026-06-01T12:00:00Z');
  const oldOpticalTx: Transaction = {
    id: 'tx-opt-14m-ago',
    userId: 'u-1',
    amount: '3500',
    type: 'Expense',
    category: '🩺 Health & Medical',
    notes: 'Glasses last year',
    createdAt: '2025-03-15T10:00:00Z', // ~14.5 months prior
    medicalClaim: {
      careType: 'optical',
      settlementMode: 'advance_claim',
      planId: 'sanlam_amc_executive',
      insurerName: 'Sanlam Maroc (AMC)',
      expectedReimbursementMad: 3150,
      actualReimbursedMad: 3150,
      estimatedRatePct: 90,
      calculationBasis: 'Optical forfait 12 months',
      dossierDeadlineDate: '2025-06-13',
      claimStatus: 'reimbursed',
    },
  };

  const caps12m = computeMedicalCapUsage({
    transactions: [oldOpticalTx],
    profile: sanlamExec,
    now,
  });
  assert.equal(caps12m.opticalWindowMonths, 12);
  assert.equal(caps12m.opticalUsedInWindowMad, 0);
  assert.equal(caps12m.opticalRemainingMad, 4000);

  const caps24m = computeMedicalCapUsage({
    transactions: [oldOpticalTx],
    profile: { planId: 'sanlam_amc_standard' },
    now,
  });
  assert.equal(caps24m.opticalWindowMonths, 24);
  assert.equal(caps24m.opticalUsedInWindowMad, 3150);
  assert.equal(caps24m.opticalRemainingMad, 0);
});

test('Custom per-care rates, optical window months, and sanitizer bounds work safely', () => {
  const sanitized = sanitizeMedicalInsuranceProfile({
    planId: 'amo_mutuelle_premium',
    insurerName: 'Sanlam Custom',
    customOpticalForfaitMad: 4000,
    customOpticalWindowMonths: 12,
    customFilingDeadlineDays: 90,
    customCareRates: {
      optical: 100,
      dental: 85,
      __proto__: 999,
      unknownKey: 50,
    } as any,
  });

  assert.equal(sanitized.customOpticalForfaitMad, 4000);
  assert.equal(sanitized.customOpticalWindowMonths, 12);
  assert.equal(sanitized.customFilingDeadlineDays, 90);
  assert.equal(sanitized.customCareRates?.optical, 100);
  assert.equal(sanitized.customCareRates?.dental, 85);
  assert.equal((sanitized.customCareRates as any)?.unknownKey, undefined);

  const optical100 = estimateMedicalReimbursement({
    grossPaidMad: 3800,
    careType: 'optical',
    profile: sanitized,
    transactionDate: '2026-05-01',
  });
  assert.equal(optical100.expectedReimbursementMad, 3800); // 100% up to 4,000 MAD / 12m
  assert.equal(optical100.estimatedNetOutOfPocketMad, 0);
  assert.ok(optical100.calculationBasis.includes('100% up to 4,000 MAD / 12 months'));
});

test('Mixed pharmacy receipt with covered and non-reimbursed (0%) medicines calculates reimbursement strictly on covered base', () => {
  const sanlamExec: MedicalInsuranceProfile = { planId: 'sanlam_amc_executive' };

  // 420 MAD pharmacy receipt: 150 MAD non-reimbursed (hors-liste ANAM) + 270 MAD covered at 90%
  const mixed = estimateMedicalReimbursement({
    grossPaidMad: 420,
    careType: 'pharmacy',
    profile: sanlamExec,
    medicineTier: 'standard',
    nonReimbursableAmountMad: 150,
    transactionDate: '2026-06-10',
  });

  assert.equal(mixed.nonReimbursableAmountMad, 150);
  assert.equal(mixed.coveredBaseMad, 270);
  assert.equal(mixed.expectedReimbursementMad, 243); // 90% of 270 MAD ONLY
  assert.equal(mixed.estimatedNetOutOfPocketMad, 177); // 150 non-covered + 27 co-pay
  assert.equal(mixed.defaultClaimStatus, 'draft');
  assert.ok(mixed.dossierDeadlineDate !== null);
  assert.ok(mixed.calculationBasis.includes('150 MAD non-reimbursed excluded at 0%'));

  // 100% non-reimbursed via nonReimbursableAmountMad >= gross
  const allNonReimb = estimateMedicalReimbursement({
    grossPaidMad: 260,
    careType: 'pharmacy',
    profile: sanlamExec,
    medicineTier: 'standard',
    nonReimbursableAmountMad: 300,
    transactionDate: '2026-06-10',
  });
  assert.equal(allNonReimb.nonReimbursableAmountMad, 260);
  assert.equal(allNonReimb.coveredBaseMad, 0);
  assert.equal(allNonReimb.expectedReimbursementMad, 0);
  assert.equal(allNonReimb.estimatedNetOutOfPocketMad, 260);
  assert.equal(allNonReimb.defaultClaimStatus, 'uncovered');
  assert.equal(allNonReimb.dossierDeadlineDate, null);

  // Whole-bill Not Covered (0%) tier
  const wholeUncovered = estimateMedicalReimbursement({
    grossPaidMad: 185,
    careType: 'pharmacy',
    profile: sanlamExec,
    medicineTier: 'otc',
    transactionDate: '2026-06-10',
  });
  assert.equal(wholeUncovered.nonReimbursableAmountMad, 185);
  assert.equal(wholeUncovered.coveredBaseMad, 0);
  assert.equal(wholeUncovered.expectedReimbursementMad, 0);
  assert.equal(wholeUncovered.estimatedNetOutOfPocketMad, 185);
  assert.equal(wholeUncovered.defaultClaimStatus, 'uncovered');
  assert.equal(wholeUncovered.dossierDeadlineDate, null);
});

test('sanitizeMedicalClaim and summarizeMedicalPeriod accurately aggregate non-reimbursed medicine spend', () => {
  const clean = sanitizeMedicalClaim({
    careType: 'pharmacy',
    settlementMode: 'advance_claim',
    planId: 'sanlam_amc_executive',
    insurerName: 'Sanlam Maroc (AMC)',
    medicineTier: 'standard',
    nonReimbursableAmountMad: 150.456,
    expectedReimbursementMad: 243,
    estimatedRatePct: 57.9,
    calculationBasis: 'Mixed pharmacy receipt',
    claimStatus: 'draft',
  });
  assert.ok(clean);
  assert.equal(clean!.nonReimbursableAmountMad, 150.46);

  const txs: Transaction[] = [
    {
      id: 'tx-mixed-pharm',
      userId: 'u-1',
      amount: '420',
      type: 'Expense',
      category: '🩺 Health & Medical',
      notes: 'Pharmacie Centrale (mixed)',
      createdAt: '2026-06-12T10:00:00Z',
      reimbursableAmount: '243',
      splits: [
        {
          id: 's-1',
          reimbursableAmount: '243',
          linkedContactId: 'd-1',
          linkedContactName: 'Sanlam Maroc (AMC)',
          linkedDebtType: 'Receivable',
          counterpartyType: 'Institution',
          remainingBalance: '243',
          status: 'Pending',
        },
      ],
      medicalClaim: {
        careType: 'pharmacy',
        settlementMode: 'advance_claim',
        planId: 'sanlam_amc_executive',
        insurerName: 'Sanlam Maroc (AMC)',
        medicineTier: 'standard',
        nonReimbursableAmountMad: 150,
        expectedReimbursementMad: 243,
        estimatedRatePct: 57.9,
        calculationBasis: '90% on 270 MAD covered meds',
        dossierDeadlineDate: '2026-09-10',
        claimStatus: 'draft',
      },
    },
    {
      id: 'tx-noncov-med',
      userId: 'u-1',
      amount: '180',
      type: 'Expense',
      category: '🩺 Health & Medical',
      notes: 'Non-reimbursed nasal spray & vitamin D',
      createdAt: '2026-06-15T10:00:00Z',
      medicalClaim: {
        careType: 'pharmacy',
        settlementMode: 'no_claim',
        planId: 'sanlam_amc_executive',
        insurerName: 'Sanlam Maroc (AMC)',
        medicineTier: 'otc',
        nonReimbursableAmountMad: 180,
        expectedReimbursementMad: 0,
        estimatedRatePct: 0,
        calculationBasis: 'Non-reimbursable medicine (0%)',
        dossierDeadlineDate: null,
        claimStatus: 'uncovered',
      },
    },
  ];

  const summary = summarizeMedicalPeriod({
    transactions: txs,
    year: 2026,
    month: 6,
    payrolls: [],
    now: new Date('2026-06-20T12:00:00Z'),
  });

  assert.equal(summary.grossPaidMad, 600);
  assert.equal(summary.totalReimbursableMad, 243);
  assert.equal(summary.netOutOfPocketMad, 357); // 177 + 180
  assert.equal(summary.nonReimbursableMad, 330); // 150 from mixed receipt + 180 whole uncovered
  assert.equal(summary.pendingClaims.length, 1);
  assert.equal(summary.pendingClaims[0].nonReimbursableAmountMad, 150);
  assert.equal(summary.byCareType[0].nonReimbursableMad, 330);
});

test('reconcileMedicalClaimSettlement handles 300 MAD prescription across Not Covered, Partial, Full, Excess, and Two-Step payouts', () => {
  const baseClaim: MedicalClaimMetadata = {
    careType: 'pharmacy',
    settlementMode: 'advance_claim',
    planId: 'sanlam_amc_executive',
    insurerName: 'Sanlam Maroc (AMC)',
    medicineTier: 'standard',
    expectedReimbursementMad: 270,
    estimatedRatePct: 90,
    calculationBasis: 'Estimated 90% on 300 MAD prescription (verify coverage at settlement)',
    dossierDeadlineDate: '2026-09-10',
    claimStatus: 'draft',
    coveragePendingVerification: true,
  };

  // 1. Not Covered (0 MAD): full 300 MAD becomes out-of-pocket Health spend, receivable cleared, claim rejected
  const notCovered = reconcileMedicalClaimSettlement({
    grossPaidMad: 300,
    currentSplitReimbursableMad: 270,
    currentDebtRemainingMad: 270,
    receivedNowMad: 0,
    closeAsFinalSettlement: true,
    existingClaim: baseClaim,
  });
  assert.equal(notCovered.effectiveReceivedNowMad, 0);
  assert.equal(notCovered.cumulativeReimbursedMad, 0);
  assert.equal(notCovered.nextDebtRemainingMad, 0);
  assert.equal(notCovered.nextDebtStatus, 'Cleared');
  assert.equal(notCovered.nextSplitReimbursableMad, 0);
  assert.equal(notCovered.waivedVarianceMad, 270);
  assert.equal(notCovered.netOutOfPocketMad, 300);
  assert.equal(notCovered.nonReimbursableAmountMad, 300);
  assert.equal(notCovered.nextClaimStatus, 'rejected');
  assert.equal(Boolean(notCovered.updatedClaim?.coveragePendingVerification), false);
  assert.equal(notCovered.updatedClaim?.actualReimbursedMad, 0);

  // 2. Partial (180 MAD received) & Closed: 90 MAD waived as non-covered, net out-of-pocket = 120 MAD
  const partialClosed = reconcileMedicalClaimSettlement({
    grossPaidMad: 300,
    currentSplitReimbursableMad: 270,
    currentDebtRemainingMad: 270,
    receivedNowMad: 180,
    closeAsFinalSettlement: true,
    existingClaim: baseClaim,
  });
  assert.equal(partialClosed.effectiveReceivedNowMad, 180);
  assert.equal(partialClosed.cumulativeReimbursedMad, 180);
  assert.equal(partialClosed.nextDebtRemainingMad, 0);
  assert.equal(partialClosed.nextDebtStatus, 'Cleared');
  assert.equal(partialClosed.nextSplitReimbursableMad, 180);
  assert.equal(partialClosed.waivedVarianceMad, 90);
  assert.equal(partialClosed.netOutOfPocketMad, 120);
  assert.equal(partialClosed.nonReimbursableAmountMad, 90);
  assert.equal(partialClosed.nextClaimStatus, 'reimbursed');
  assert.equal(Boolean(partialClosed.updatedClaim?.coveragePendingVerification), false);

  // 3. Full (270 MAD received): net out-of-pocket = 30 MAD, 0 waived
  const fullPaid = reconcileMedicalClaimSettlement({
    grossPaidMad: 300,
    currentSplitReimbursableMad: 270,
    currentDebtRemainingMad: 270,
    receivedNowMad: 270,
    closeAsFinalSettlement: true,
    existingClaim: baseClaim,
  });
  assert.equal(fullPaid.effectiveReceivedNowMad, 270);
  assert.equal(fullPaid.nextDebtRemainingMad, 0);
  assert.equal(fullPaid.nextDebtStatus, 'Cleared');
  assert.equal(fullPaid.nextSplitReimbursableMad, 270);
  assert.equal(fullPaid.waivedVarianceMad, 0);
  assert.equal(fullPaid.netOutOfPocketMad, 30);
  assert.equal(fullPaid.nextClaimStatus, 'reimbursed');
  assert.equal(Boolean(fullPaid.updatedClaim?.coveragePendingVerification), false);

  // 4. Higher-than-estimated payout (estimated 180 MAD, insurer actually paid 270 MAD on 300 MAD bill)
  const higherPayout = reconcileMedicalClaimSettlement({
    grossPaidMad: 300,
    currentSplitReimbursableMad: 180,
    currentDebtRemainingMad: 180,
    receivedNowMad: 270,
    closeAsFinalSettlement: true,
    existingClaim: { ...baseClaim, expectedReimbursementMad: 180, nonReimbursableAmountMad: 100 },
  });
  assert.equal(higherPayout.effectiveReceivedNowMad, 270);
  assert.equal(higherPayout.excessTopUpMad, 90);
  assert.equal(higherPayout.nextSplitReimbursableMad, 270);
  assert.equal(higherPayout.nextDebtRemainingMad, 0);
  assert.equal(higherPayout.nextDebtStatus, 'Cleared');
  assert.equal(higherPayout.netOutOfPocketMad, 30);
  assert.equal(higherPayout.nextClaimStatus, 'reimbursed');

  // 5. Two-step AMO + Mutuelle payout: Step 1 receives 150 MAD (keep open), Step 2 receives 50 MAD & closes
  const step1 = reconcileMedicalClaimSettlement({
    grossPaidMad: 300,
    currentSplitReimbursableMad: 270,
    currentDebtRemainingMad: 270,
    receivedNowMad: 150,
    closeAsFinalSettlement: false,
    existingClaim: baseClaim,
  });
  assert.equal(step1.effectiveReceivedNowMad, 150);
  assert.equal(step1.nextDebtRemainingMad, 120);
  assert.equal(step1.nextDebtStatus, 'Pending');
  assert.equal(step1.nextSplitReimbursableMad, 270);
  assert.equal(step1.waivedVarianceMad, 0);
  assert.equal(step1.nextClaimStatus, 'submitted');

  const step2 = reconcileMedicalClaimSettlement({
    grossPaidMad: 300,
    currentSplitReimbursableMad: step1.nextSplitReimbursableMad,
    currentDebtRemainingMad: step1.nextDebtRemainingMad,
    receivedNowMad: 50,
    closeAsFinalSettlement: true,
    existingClaim: step1.updatedClaim,
  });
  assert.equal(step2.effectiveReceivedNowMad, 50);
  assert.equal(step2.cumulativeReimbursedMad, 200);
  assert.equal(step2.nextDebtRemainingMad, 0);
  assert.equal(step2.nextDebtStatus, 'Cleared');
  assert.equal(step2.nextSplitReimbursableMad, 200);
  assert.equal(step2.waivedVarianceMad, 70);
  assert.equal(step2.netOutOfPocketMad, 100);
  assert.equal(step2.nonReimbursableAmountMad, 70);
  assert.equal(step2.nextClaimStatus, 'reimbursed');
  assert.equal(Boolean(step2.updatedClaim?.coveragePendingVerification), false);
});



