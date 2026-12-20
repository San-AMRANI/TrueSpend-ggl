import { normalizeCategory } from './categories.js';
import { isInMonth, netExpenseOf, reimbursedAmountOf } from './finance.js';
import type { PayrollLike } from './financialMonth.js';
import type { Transaction } from '../types/index.js';

export type MedicalInsurancePlanId =
  | 'none'
  | 'amo_cnss'
  | 'amo_cnops'
  | 'amo_mutuelle_standard'
  | 'amo_mutuelle_premium';

export type MedicalCareType =
  | 'consultation_gp'
  | 'consultation_specialist'
  | 'pharmacy'
  | 'analyses_lab'
  | 'radiology'
  | 'dental'
  | 'optical'
  | 'hospital'
  | 'wellness_non_covered';

export type MedicalSettlementMode = 'advance_claim' | 'tiers_payant' | 'no_claim';

export type MedicalMedicineTier = 'standard' | 'generic' | 'ald' | 'otc';

export type MedicalClaimStatus =
  | 'draft'
  | 'submitted'
  | 'reimbursed'
  | 'rejected'
  | 'tiers_payant'
  | 'uncovered';

export interface MedicalInsuranceProfile {
  planId: MedicalInsurancePlanId;
  insurerName?: string;
  /** Optional custom percentage override (0-100) applied to standard care types */
  customCoveragePct?: number | null;
  /** Optional custom 24-month optical forfait cap in MAD */
  customOpticalForfaitMad?: number | null;
  /** Optional custom annual dental cap in MAD */
  customDentalAnnualCapMad?: number | null;
}

export interface MedicalClaimMetadata {
  careType: MedicalCareType;
  settlementMode: MedicalSettlementMode;
  planId: MedicalInsurancePlanId;
  insurerName: string;
  medicineTier?: MedicalMedicineTier;
  expectedReimbursementMad: number;
  actualReimbursedMad?: number | null;
  estimatedRatePct: number;
  calculationBasis: string;
  dossierDeadlineDate?: string | null;
  claimStatus: MedicalClaimStatus;
  submittedAt?: string | null;
  reimbursedAt?: string | null;
}

export interface MedicalInsurancePreset {
  id: MedicalInsurancePlanId;
  label: string;
  shortLabel: string;
  insurerDefaultName: string;
  description: string;
  usesTnrCap: boolean;
  /** Typical effective coverage ratios */
  rates: {
    consultation_gp: number;
    consultation_specialist: number;
    pharmacy_standard: number;
    pharmacy_generic: number;
    pharmacy_ald: number;
    analyses_lab: number;
    radiology: number;
    dental: number;
    optical: number;
    hospital: number;
  };
  /** Reference TNR ceilings in MAD (used when plan is AMO-only without complementary mutuelle) */
  tnrCapsMad: {
    consultation_gp: number;
    consultation_specialist: number;
    dentalMultiplier: number; // AMO dental TNR is typically ~45% of private clinic rates
  };
  /** 24-month optical forfait cap in MAD */
  opticalForfait24MoMad: number;
  /** Annual dental reimbursement cap in MAD (null = unlimited / TNR-governed) */
  dentalAnnualCapMad: number | null;
  /** Morocco standard dossier submission window in calendar days */
  filingDeadlineDays: number;
  /** Recommended starter budget share of net income for Health & Medical */
  recommendedBudgetIncomePct: number;
}

export const MOROCCAN_INSURANCE_PRESETS: Record<MedicalInsurancePlanId, MedicalInsurancePreset> = {
  amo_mutuelle_standard: {
    id: 'amo_mutuelle_standard',
    label: 'AMO + Mutuelle (80%–85%)',
    shortLabel: 'AMO + Mutuelle',
    insurerDefaultName: 'Mutuelle / AMC',
    description: 'CNSS/CNOPS + standard private mutuelle (AXA, Wafa, Sanlam, AtlantaSanad, RMA, CMIM)',
    usesTnrCap: false,
    rates: {
      consultation_gp: 0.85,
      consultation_specialist: 0.80,
      pharmacy_standard: 0.85,
      pharmacy_generic: 0.90,
      pharmacy_ald: 1.0,
      analyses_lab: 0.85,
      radiology: 0.85,
      dental: 0.80,
      optical: 0.85,
      hospital: 0.90,
    },
    tnrCapsMad: {
      consultation_gp: 250,
      consultation_specialist: 450,
      dentalMultiplier: 1.0,
    },
    opticalForfait24MoMad: 1500,
    dentalAnnualCapMad: 3500,
    filingDeadlineDays: 60,
    recommendedBudgetIncomePct: 0.03,
  },
  amo_mutuelle_premium: {
    id: 'amo_mutuelle_premium',
    label: 'AMO + Mutuelle Premium (90%–95%)',
    shortLabel: 'Mutuelle Premium',
    insurerDefaultName: 'Mutuelle Premium',
    description: 'Enhanced corporate / executive complementary plan with high dental & optical limits',
    usesTnrCap: false,
    rates: {
      consultation_gp: 0.90,
      consultation_specialist: 0.90,
      pharmacy_standard: 0.90,
      pharmacy_generic: 0.95,
      pharmacy_ald: 1.0,
      analyses_lab: 0.90,
      radiology: 0.90,
      dental: 0.90,
      optical: 0.90,
      hospital: 0.95,
    },
    tnrCapsMad: {
      consultation_gp: 350,
      consultation_specialist: 600,
      dentalMultiplier: 1.0,
    },
    opticalForfait24MoMad: 3000,
    dentalAnnualCapMad: 7000,
    filingDeadlineDays: 60,
    recommendedBudgetIncomePct: 0.025,
  },
  amo_cnss: {
    id: 'amo_cnss',
    label: 'AMO CNSS (Private Sector Base)',
    shortLabel: 'AMO CNSS',
    insurerDefaultName: 'CNSS (AMO)',
    description: 'Mandatory private-sector health coverage: 70% of TNR base, optical forfait ~560 MAD / 24 mo',
    usesTnrCap: true,
    rates: {
      consultation_gp: 0.70,
      consultation_specialist: 0.70,
      pharmacy_standard: 0.70,
      pharmacy_generic: 0.90,
      pharmacy_ald: 1.0,
      analyses_lab: 0.70,
      radiology: 0.70,
      dental: 0.70,
      optical: 0.70,
      hospital: 0.70,
    },
    tnrCapsMad: {
      consultation_gp: 150,
      consultation_specialist: 250,
      dentalMultiplier: 0.5,
    },
    opticalForfait24MoMad: 560,
    dentalAnnualCapMad: 2100,
    filingDeadlineDays: 60,
    recommendedBudgetIncomePct: 0.04,
  },
  amo_cnops: {
    id: 'amo_cnops',
    label: 'AMO CNOPS (Public Sector Base)',
    shortLabel: 'AMO CNOPS',
    insurerDefaultName: 'CNOPS (AMO)',
    description: 'Public-sector health coverage: 80% of TNR on care & labs, optical forfait ~800 MAD / 24 mo',
    usesTnrCap: true,
    rates: {
      consultation_gp: 0.80,
      consultation_specialist: 0.80,
      pharmacy_standard: 0.70,
      pharmacy_generic: 0.90,
      pharmacy_ald: 1.0,
      analyses_lab: 0.80,
      radiology: 0.80,
      dental: 0.80,
      optical: 0.80,
      hospital: 0.80,
    },
    tnrCapsMad: {
      consultation_gp: 150,
      consultation_specialist: 250,
      dentalMultiplier: 0.55,
    },
    opticalForfait24MoMad: 800,
    dentalAnnualCapMad: 2500,
    filingDeadlineDays: 60,
    recommendedBudgetIncomePct: 0.035,
  },
  none: {
    id: 'none',
    label: 'No Insurance / Out-of-Pocket',
    shortLabel: 'No Insurance',
    insurerDefaultName: 'Out-of-Pocket',
    description: 'Pay 100% directly with no reimbursement claims tracked',
    usesTnrCap: false,
    rates: {
      consultation_gp: 0,
      consultation_specialist: 0,
      pharmacy_standard: 0,
      pharmacy_generic: 0,
      pharmacy_ald: 0,
      analyses_lab: 0,
      radiology: 0,
      dental: 0,
      optical: 0,
      hospital: 0,
    },
    tnrCapsMad: {
      consultation_gp: 0,
      consultation_specialist: 0,
      dentalMultiplier: 0,
    },
    opticalForfait24MoMad: 0,
    dentalAnnualCapMad: 0,
    filingDeadlineDays: 0,
    recommendedBudgetIncomePct: 0.055,
  },
};

export const MOROCCAN_INSURANCE_PRESET_LIST: MedicalInsurancePreset[] = [
  MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_standard,
  MOROCCAN_INSURANCE_PRESETS.amo_cnss,
  MOROCCAN_INSURANCE_PRESETS.amo_cnops,
  MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_premium,
  MOROCCAN_INSURANCE_PRESETS.none,
];

export const MEDICAL_CARE_TYPE_OPTIONS: Array<{
  id: MedicalCareType;
  label: string;
  shortLabel: string;
  frHint: string;
  supportsTiersPayant?: boolean;
}> = [
  { id: 'consultation_gp', label: 'General Doctor', shortLabel: 'GP Doctor', frHint: 'Généraliste' },
  { id: 'consultation_specialist', label: 'Specialist Doctor', shortLabel: 'Specialist', frHint: 'Spécialiste' },
  { id: 'pharmacy', label: 'Pharmacy & Medicines', shortLabel: 'Pharmacy', frHint: 'Médicaments', supportsTiersPayant: true },
  { id: 'analyses_lab', label: 'Lab Analyses', shortLabel: 'Lab Analyses', frHint: 'Laboratoire', supportsTiersPayant: true },
  { id: 'radiology', label: 'Radiology & Imaging', shortLabel: 'Radiology', frHint: 'Radio / Écho / IRM', supportsTiersPayant: true },
  { id: 'dental', label: 'Dentist & Dental Care', shortLabel: 'Dentist', frHint: 'Soins Dentaires' },
  { id: 'optical', label: 'Glasses & Optical', shortLabel: 'Glasses / Optical', frHint: 'Lunettes / Verres' },
  { id: 'hospital', label: 'Clinic / Hospital', shortLabel: 'Clinic / Hospital', frHint: 'Clinique / Urgences', supportsTiersPayant: true },
  { id: 'wellness_non_covered', label: 'Uncovered / Wellness', shortLabel: 'Uncovered / Gym', frHint: 'Parapharmacie / Gym' },
];

export const DEFAULT_MEDICAL_INSURANCE_PROFILE: MedicalInsuranceProfile = {
  planId: 'amo_mutuelle_standard',
};

export function getMedicalCareTypeLabel(careType?: string | null): string {
  const match = MEDICAL_CARE_TYPE_OPTIONS.find((opt) => opt.id === careType);
  return match ? match.shortLabel : 'Medical Care';
}

export function sanitizeMedicalInsuranceProfile(raw: unknown): MedicalInsuranceProfile {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MEDICAL_INSURANCE_PROFILE };
  }
  const obj = raw as Record<string, unknown>;
  const validIds: MedicalInsurancePlanId[] = [
    'none',
    'amo_cnss',
    'amo_cnops',
    'amo_mutuelle_standard',
    'amo_mutuelle_premium',
  ];
  const planId = validIds.includes(obj.planId as MedicalInsurancePlanId)
    ? (obj.planId as MedicalInsurancePlanId)
    : 'amo_mutuelle_standard';

  const insurerName =
    typeof obj.insurerName === 'string' && obj.insurerName.trim()
      ? obj.insurerName.trim().slice(0, 60)
      : undefined;

  const parseOptionalNum = (val: unknown, min: number, max: number): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return Math.max(min, Math.min(max, Math.round(n * 100) / 100));
  };

  return {
    planId,
    ...(insurerName ? { insurerName } : {}),
    customCoveragePct: parseOptionalNum(obj.customCoveragePct, 0, 100),
    customOpticalForfaitMad: parseOptionalNum(obj.customOpticalForfaitMad, 0, 50000),
    customDentalAnnualCapMad: parseOptionalNum(obj.customDentalAnnualCapMad, 0, 100000),
  };
}

export function parseMedicalInsuranceJson(raw?: string | null): MedicalInsuranceProfile | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return sanitizeMedicalInsuranceProfile(parsed);
  } catch {
    return null;
  }
}

export function parseMedicalClaimJson(raw?: string | null): MedicalClaimMetadata | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return sanitizeMedicalClaim(parsed);
  } catch {
    return null;
  }
}

export function sanitizeMedicalClaim(raw: unknown): MedicalClaimMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const validCareTypes = new Set<string>(MEDICAL_CARE_TYPE_OPTIONS.map((o) => o.id));
  const careType: MedicalCareType = validCareTypes.has(String(obj.careType))
    ? (obj.careType as MedicalCareType)
    : 'consultation_gp';

  const validSettlement = new Set<string>(['advance_claim', 'tiers_payant', 'no_claim']);
  const settlementMode: MedicalSettlementMode = validSettlement.has(String(obj.settlementMode))
    ? (obj.settlementMode as MedicalSettlementMode)
    : 'advance_claim';

  const validPlans = new Set<string>(Object.keys(MOROCCAN_INSURANCE_PRESETS));
  const planId: MedicalInsurancePlanId = validPlans.has(String(obj.planId))
    ? (obj.planId as MedicalInsurancePlanId)
    : 'amo_mutuelle_standard';

  const validStatuses = new Set<string>([
    'draft',
    'submitted',
    'reimbursed',
    'rejected',
    'tiers_payant',
    'uncovered',
  ]);
  const claimStatus: MedicalClaimStatus = validStatuses.has(String(obj.claimStatus))
    ? (obj.claimStatus as MedicalClaimStatus)
    : settlementMode === 'tiers_payant'
      ? 'tiers_payant'
      : settlementMode === 'no_claim' || planId === 'none' || careType === 'wellness_non_covered'
        ? 'uncovered'
        : 'draft';

  const expectedReimbursementMad = Math.max(0, Number(obj.expectedReimbursementMad) || 0);
  const actualReimbursedMad =
    obj.actualReimbursedMad !== null && obj.actualReimbursedMad !== undefined && obj.actualReimbursedMad !== ''
      ? Math.max(0, Number(obj.actualReimbursedMad) || 0)
      : null;

  const estimatedRatePct = Math.max(0, Math.min(100, Number(obj.estimatedRatePct) || 0));
  const preset = MOROCCAN_INSURANCE_PRESETS[planId];
  const insurerName =
    typeof obj.insurerName === 'string' && obj.insurerName.trim()
      ? obj.insurerName.trim().slice(0, 60)
      : preset.insurerDefaultName;

  const medicineTier: MedicalMedicineTier | undefined =
    careType === 'pharmacy' && ['standard', 'generic', 'ald', 'otc'].includes(String(obj.medicineTier))
      ? (obj.medicineTier as MedicalMedicineTier)
      : undefined;

  return {
    careType,
    settlementMode,
    planId,
    insurerName,
    ...(medicineTier ? { medicineTier } : {}),
    expectedReimbursementMad: Math.round(expectedReimbursementMad * 100) / 100,
    actualReimbursedMad: actualReimbursedMad !== null ? Math.round(actualReimbursedMad * 100) / 100 : null,
    estimatedRatePct: Math.round(estimatedRatePct * 10) / 10,
    calculationBasis:
      typeof obj.calculationBasis === 'string' ? obj.calculationBasis.trim().slice(0, 240) : '',
    dossierDeadlineDate:
      typeof obj.dossierDeadlineDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(obj.dossierDeadlineDate)
        ? obj.dossierDeadlineDate.slice(0, 10)
        : null,
    claimStatus,
    submittedAt: typeof obj.submittedAt === 'string' ? obj.submittedAt : null,
    reimbursedAt: typeof obj.reimbursedAt === 'string' ? obj.reimbursedAt : null,
  };
}

export function computeDossierDeadlineDate(transactionDate?: string | null, days = 60): string | null {
  if (!days || days <= 0) return null;
  const base =
    transactionDate && /^\d{4}-\d{2}-\d{2}/.test(transactionDate)
      ? new Date(`${transactionDate.slice(0, 10)}T12:00:00.000Z`)
      : new Date();
  if (Number.isNaN(base.getTime())) return null;
  const deadline = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
  return deadline.toISOString().slice(0, 10);
}

export function getInsurerDisplayName(profile: MedicalInsuranceProfile): string {
  const preset = MOROCCAN_INSURANCE_PRESETS[profile.planId] || MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_standard;
  return profile.insurerName?.trim() || preset.insurerDefaultName;
}

export interface MedicalReimbursementEstimate {
  grossPaidMad: number;
  expectedReimbursementMad: number;
  estimatedNetOutOfPocketMad: number;
  effectiveRatePct: number;
  insurerName: string;
  calculationBasis: string;
  dossierDeadlineDate: string | null;
  capWarning: string | null;
  defaultClaimStatus: MedicalClaimStatus;
}

/**
 * Deterministic Moroccan medical insurance reimbursement estimator.
 * Models AMO CNSS / CNOPS TNR bases, Mutuelle Complémentaire percentages,
 * medicine tiers (standard / generic 90% / ALD 100% / OTC), Tiers Payant,
 * 24-month optical forfait caps, annual dental caps, and 60-day dossier deadlines.
 */
export function estimateMedicalReimbursement({
  grossPaidMad,
  careType,
  profile,
  settlementMode = 'advance_claim',
  medicineTier = 'standard',
  opticalUsedInWindowMad = 0,
  dentalUsedInYearMad = 0,
  transactionDate,
}: {
  grossPaidMad: number;
  careType: MedicalCareType;
  profile: MedicalInsuranceProfile;
  settlementMode?: MedicalSettlementMode;
  medicineTier?: MedicalMedicineTier;
  opticalUsedInWindowMad?: number;
  dentalUsedInYearMad?: number;
  transactionDate?: string | null;
}): MedicalReimbursementEstimate {
  const gross = Math.max(0, Number.isFinite(grossPaidMad) ? grossPaidMad : 0);
  const preset = MOROCCAN_INSURANCE_PRESETS[profile.planId] || MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_standard;
  const insurerName = getInsurerDisplayName(profile);

  if (gross <= 0 || profile.planId === 'none' || careType === 'wellness_non_covered') {
    return {
      grossPaidMad: round2(gross),
      expectedReimbursementMad: 0,
      estimatedNetOutOfPocketMad: round2(gross),
      effectiveRatePct: 0,
      insurerName,
      calculationBasis:
        careType === 'wellness_non_covered'
          ? 'Non-reimbursable wellness / parapharmacy expense (100% out-of-pocket).'
          : 'No insurance coverage active (100% out-of-pocket).',
      dossierDeadlineDate: null,
      capWarning: null,
      defaultClaimStatus: 'uncovered',
    };
  }

  if (settlementMode === 'tiers_payant') {
    return {
      grossPaidMad: round2(gross),
      expectedReimbursementMad: 0,
      estimatedNetOutOfPocketMad: round2(gross),
      effectiveRatePct: 0,
      insurerName,
      calculationBasis: `Tiers Payant (${insurerName} paid directly; amount logged is your co-pay only).`,
      dossierDeadlineDate: null,
      capWarning: null,
      defaultClaimStatus: 'tiers_payant',
    };
  }

  if (settlementMode === 'no_claim') {
    return {
      grossPaidMad: round2(gross),
      expectedReimbursementMad: 0,
      estimatedNetOutOfPocketMad: round2(gross),
      effectiveRatePct: 0,
      insurerName,
      calculationBasis: 'Logged without filing an insurance claim (100% out-of-pocket).',
      dossierDeadlineDate: null,
      capWarning: null,
      defaultClaimStatus: 'uncovered',
    };
  }

  const customRate =
    profile.customCoveragePct !== null && profile.customCoveragePct !== undefined
      ? Math.max(0, Math.min(1, profile.customCoveragePct / 100))
      : null;

  let expected = 0;
  let basis = '';
  let capWarning: string | null = null;
  const deadline = computeDossierDeadlineDate(transactionDate, preset.filingDeadlineDays);

  if (careType === 'pharmacy') {
    if (medicineTier === 'otc') {
      return {
        grossPaidMad: round2(gross),
        expectedReimbursementMad: 0,
        estimatedNetOutOfPocketMad: round2(gross),
        effectiveRatePct: 0,
        insurerName,
        calculationBasis: 'OTC / non-reimbursable pharmacy item (excluded from ANAM reimbursable list).',
        dossierDeadlineDate: null,
        capWarning: null,
        defaultClaimStatus: 'uncovered',
      };
    }
    const tierRate =
      medicineTier === 'ald'
        ? preset.rates.pharmacy_ald
        : medicineTier === 'generic'
          ? preset.rates.pharmacy_generic
          : customRate ?? preset.rates.pharmacy_standard;
    expected = gross * tierRate;
    const tierLabel =
      medicineTier === 'ald'
        ? 'ALD (Long-term condition)'
        : medicineTier === 'generic'
          ? 'Generic medicine'
          : 'Reimbursable medicine';
    basis = `${Math.round(tierRate * 100)}% ${tierLabel} rate via ${insurerName} (keep ordonnance + box PPM vignettes).`;
  } else if (careType === 'consultation_gp' || careType === 'consultation_specialist') {
    const baseRate = customRate ?? preset.rates[careType];
    const tnrBase = preset.tnrCapsMad[careType];
    if (preset.usesTnrCap && tnrBase > 0) {
      const reimbursableBase = Math.min(gross, tnrBase);
      expected = reimbursableBase * baseRate;
      const doctorLabel = careType === 'consultation_gp' ? 'GP' : 'Specialist';
      basis = `${Math.round(baseRate * 100)}% of ${reimbursableBase.toFixed(0)} MAD TNR base (${preset.shortLabel} ${doctorLabel} cap: ${tnrBase} MAD).`;
    } else {
      expected = gross * baseRate;
      basis = `${Math.round(baseRate * 100)}% complementary coverage via ${insurerName} (AMO + Mutuelle).`;
    }
  } else if (careType === 'analyses_lab' || careType === 'radiology') {
    const rate = customRate ?? preset.rates[careType];
    expected = gross * rate;
    basis =
      careType === 'radiology'
        ? `${Math.round(rate * 100)}% imaging rate via ${insurerName} (MRI/CT may require entente préalable).`
        : `${Math.round(rate * 100)}% lab analyses rate via ${insurerName} (attach ordonnance & stamped feuille de soins).`;
  } else if (careType === 'dental') {
    const rate = customRate ?? preset.rates.dental;
    const effectiveDentalBase = preset.usesTnrCap ? gross * preset.tnrCapsMad.dentalMultiplier : gross;
    let rawReimb = effectiveDentalBase * rate;
    const annualCap =
      profile.customDentalAnnualCapMad !== null && profile.customDentalAnnualCapMad !== undefined
        ? profile.customDentalAnnualCapMad
        : preset.dentalAnnualCapMad;

    if (annualCap !== null && annualCap > 0) {
      const remainingCap = Math.max(0, annualCap - Math.max(0, dentalUsedInYearMad));
      if (rawReimb > remainingCap) {
        capWarning = `Annual dental cap (${annualCap.toLocaleString()} MAD) limits this reimbursement to ${remainingCap.toFixed(0)} MAD remaining.`;
        rawReimb = remainingCap;
      }
    }
    expected = rawReimb;
    basis = preset.usesTnrCap
      ? `${Math.round(rate * 100)}% of AMO dental TNR estimate (~${Math.round(preset.tnrCapsMad.dentalMultiplier * 100)}% of clinic tariff).`
      : `${Math.round(rate * 100)}% dental care via ${insurerName}${annualCap ? ` (annual cap ${annualCap.toLocaleString()} MAD)` : ''}.`;
  } else if (careType === 'optical') {
    const rate = customRate ?? preset.rates.optical;
    const forfaitCap =
      profile.customOpticalForfaitMad !== null && profile.customOpticalForfaitMad !== undefined
        ? profile.customOpticalForfaitMad
        : preset.opticalForfait24MoMad;
    const remainingForfait = Math.max(0, forfaitCap - Math.max(0, opticalUsedInWindowMad));
    const uncapped = gross * rate;
    expected = forfaitCap > 0 ? Math.min(uncapped, remainingForfait) : uncapped;
    if (forfaitCap > 0 && uncapped > remainingForfait) {
      capWarning = `Optical 24-month forfait (${forfaitCap.toLocaleString()} MAD) caps reimbursement at ${remainingForfait.toFixed(0)} MAD remaining.`;
    }
    basis = `Optical forfait via ${insurerName} (max ${forfaitCap.toLocaleString()} MAD / 24 months; attach ophtalmologue prescription + optician invoice).`;
  } else if (careType === 'hospital') {
    const rate = customRate ?? preset.rates.hospital;
    expected = gross * rate;
    basis = `${Math.round(rate * 100)}% clinic/hospital rate via ${insurerName} (switch to Tiers Payant if clinic billed insurer directly).`;
  }

  const clampedExpected = round2(Math.min(gross, Math.max(0, expected)));
  const netCost = round2(Math.max(0, gross - clampedExpected));
  const effectiveRatePct = gross > 0 ? Math.round((clampedExpected / gross) * 1000) / 10 : 0;

  return {
    grossPaidMad: round2(gross),
    expectedReimbursementMad: clampedExpected,
    estimatedNetOutOfPocketMad: netCost,
    effectiveRatePct,
    insurerName,
    calculationBasis: basis,
    dossierDeadlineDate: clampedExpected > 0 ? deadline : null,
    capWarning,
    defaultClaimStatus: clampedExpected > 0 ? 'draft' : 'uncovered',
  };
}

export interface MedicalCapUsageSummary {
  opticalUsed24MoMad: number;
  opticalCap24MoMad: number;
  opticalRemainingMad: number;
  dentalUsedYearMad: number;
  dentalCapYearMad: number | null;
  dentalRemainingMad: number | null;
}

export function extractMedicalClaim(tx: Partial<Transaction>): MedicalClaimMetadata | null {
  if (tx.medicalClaim && typeof tx.medicalClaim === 'object') {
    return sanitizeMedicalClaim(tx.medicalClaim);
  }
  if (tx.medicalClaimJson) {
    return parseMedicalClaimJson(tx.medicalClaimJson);
  }
  return null;
}

export function computeMedicalCapUsage({
  transactions,
  profile,
  excludeTransactionId,
  now = new Date(),
}: {
  transactions: Transaction[];
  profile: MedicalInsuranceProfile;
  excludeTransactionId?: string | null;
  now?: Date;
}): MedicalCapUsageSummary {
  const preset = MOROCCAN_INSURANCE_PRESETS[profile.planId] || MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_standard;
  const opticalCap =
    profile.customOpticalForfaitMad !== null && profile.customOpticalForfaitMad !== undefined
      ? profile.customOpticalForfaitMad
      : preset.opticalForfait24MoMad;
  const dentalCap =
    profile.customDentalAnnualCapMad !== null && profile.customDentalAnnualCapMad !== undefined
      ? profile.customDentalAnnualCapMad
      : preset.dentalAnnualCapMad;

  const nowMs = now.getTime();
  const window24MoMs = 24 * 30.4375 * 24 * 60 * 60 * 1000;
  const currentYear = now.getUTCFullYear();

  let opticalUsed = 0;
  let dentalUsed = 0;

  for (const tx of transactions) {
    if (tx.type !== 'Expense') continue;
    if (excludeTransactionId && tx.id === excludeTransactionId) continue;
    if (normalizeCategory(tx.category) !== '🩺 Health & Medical') continue;

    const claim = extractMedicalClaim(tx);
    if (!claim || claim.claimStatus === 'rejected') continue;

    const claimAmt =
      claim.actualReimbursedMad != null && claim.actualReimbursedMad > 0
        ? claim.actualReimbursedMad
        : Math.max(claim.expectedReimbursementMad || 0, reimbursedAmountOf(tx));
    if (claimAmt <= 0) continue;

    const txDate = new Date(tx.createdAt);
    if (Number.isNaN(txDate.getTime())) continue;

    if (claim.careType === 'optical' && nowMs - txDate.getTime() <= window24MoMs && txDate.getTime() <= nowMs + 86400000) {
      opticalUsed += claimAmt;
    }
    if (claim.careType === 'dental' && txDate.getUTCFullYear() === currentYear) {
      dentalUsed += claimAmt;
    }
  }

  return {
    opticalUsed24MoMad: round2(opticalUsed),
    opticalCap24MoMad: round2(opticalCap),
    opticalRemainingMad: round2(Math.max(0, opticalCap - opticalUsed)),
    dentalUsedYearMad: round2(dentalUsed),
    dentalCapYearMad: dentalCap !== null ? round2(dentalCap) : null,
    dentalRemainingMad: dentalCap !== null ? round2(Math.max(0, dentalCap - dentalUsed)) : null,
  };
}

export interface PendingMedicalClaimItem {
  transactionId: string;
  debtId: string | null;
  date: string;
  notes: string;
  careType: MedicalCareType;
  careTypeLabel: string;
  insurerName: string;
  grossPaidMad: number;
  expectedReimbursementMad: number;
  remainingReimbursementMad: number;
  netOutOfPocketMad: number;
  claimStatus: MedicalClaimStatus;
  dossierDeadlineDate: string | null;
  daysLeftToSubmit: number | null;
}

export interface MedicalPeriodSummary {
  grossPaidMad: number;
  totalReimbursableMad: number;
  receivedReimbursementMad: number;
  pendingReimbursementMad: number;
  netOutOfPocketMad: number;
  medicalTxCount: number;
  pendingClaimsCount: number;
  expiringSoonCount: number;
  pendingClaims: PendingMedicalClaimItem[];
  byCareType: Array<{
    careType: MedicalCareType;
    label: string;
    grossMad: number;
    reimbursableMad: number;
    netMad: number;
    count: number;
  }>;
}

/**
 * Aggregates Health & Medical spending and insurance claims for a target financial period,
 * plus surfaces all open/pending medical insurance dossiers across all periods so no 60-day
 * Moroccan filing deadline is ever missed.
 */
export function summarizeMedicalPeriod({
  transactions,
  year,
  month,
  payrolls,
  now = new Date(),
}: {
  transactions: Transaction[];
  year: number;
  month: number;
  payrolls: PayrollLike[];
  now?: Date;
}): MedicalPeriodSummary {
  let grossPaidMad = 0;
  let totalReimbursableMad = 0;
  let receivedReimbursementMad = 0;
  let pendingReimbursementMad = 0;
  let netOutOfPocketMad = 0;
  let medicalTxCount = 0;

  const byCareMap = new Map<
    MedicalCareType,
    { grossMad: number; reimbursableMad: number; netMad: number; count: number }
  >();
  const pendingClaims: PendingMedicalClaimItem[] = [];
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  for (const tx of transactions) {
    if (tx.type !== 'Expense') continue;
    if (normalizeCategory(tx.category) !== '🩺 Health & Medical') continue;

    const gross = Number.parseFloat(String(tx.amount)) || 0;
    const reimb = reimbursedAmountOf(tx);
    const net = netExpenseOf(tx);
    const claim = extractMedicalClaim(tx);

    // Inspect linked receivable split to see live settlement progress
    const recSplit = (tx.splits || []).find((s) => s.linkedDebtType === 'Receivable' || !s.linkedDebtType);
    const linkedRemaining = recSplit?.remainingBalance != null
      ? Math.max(0, Number.parseFloat(String(recSplit.remainingBalance)) || 0)
      : claim?.claimStatus === 'reimbursed'
        ? 0
        : reimb;
    const isSettled =
      recSplit?.status === 'Settled' ||
      recSplit?.status === 'Cleared' ||
      claim?.claimStatus === 'reimbursed' ||
      (reimb > 0 && linkedRemaining <= 0.01);
    const receivedForTx = reimb > 0 ? Math.max(0, reimb - linkedRemaining) : 0;
    const pendingForTx = isSettled ? 0 : Math.min(reimb, linkedRemaining);

    if (isInMonth(tx, year, month, payrolls)) {
      medicalTxCount += 1;
      grossPaidMad += gross;
      totalReimbursableMad += reimb;
      receivedReimbursementMad += receivedForTx;
      pendingReimbursementMad += pendingForTx;
      netOutOfPocketMad += net;

      const ct: MedicalCareType = claim?.careType || 'consultation_gp';
      const entry = byCareMap.get(ct) || { grossMad: 0, reimbursableMad: 0, netMad: 0, count: 0 };
      entry.grossMad += gross;
      entry.reimbursableMad += reimb;
      entry.netMad += net;
      entry.count += 1;
      byCareMap.set(ct, entry);
    }

    // Surface any open medical insurance claim across all periods (so 60-day deadlines are tracked!)
    if (!isSettled && pendingForTx > 0 && (claim || recSplit)) {
      const deadlineStr =
        claim?.dossierDeadlineDate ||
        computeDossierDeadlineDate(new Date(tx.createdAt).toISOString().slice(0, 10), 60);
      let daysLeftToSubmit: number | null = null;
      if (deadlineStr) {
        const [dy, dm, dd] = deadlineStr.split('-').map(Number);
        const deadlineUtc = Date.UTC(dy, (dm || 1) - 1, dd || 1);
        daysLeftToSubmit = Math.ceil((deadlineUtc - todayUtc) / 86400000);
      }

      const effectiveStatus: MedicalClaimStatus =
        claim?.claimStatus && claim.claimStatus !== 'uncovered' && claim.claimStatus !== 'tiers_payant'
          ? claim.claimStatus
          : 'draft';

      pendingClaims.push({
        transactionId: tx.id,
        debtId: recSplit?.linkedContactId || tx.linkedContactId || null,
        date: new Date(tx.createdAt).toISOString().slice(0, 10),
        notes: tx.notes || getMedicalCareTypeLabel(claim?.careType),
        careType: claim?.careType || 'consultation_gp',
        careTypeLabel: getMedicalCareTypeLabel(claim?.careType),
        insurerName: claim?.insurerName || recSplit?.linkedContactName || tx.linkedContactName || 'Insurance',
        grossPaidMad: round2(gross),
        expectedReimbursementMad: round2(reimb),
        remainingReimbursementMad: round2(pendingForTx),
        netOutOfPocketMad: round2(net),
        claimStatus: effectiveStatus,
        dossierDeadlineDate: deadlineStr,
        daysLeftToSubmit,
      });
    }
  }

  pendingClaims.sort((a, b) => {
    const da = a.daysLeftToSubmit ?? 999;
    const db = b.daysLeftToSubmit ?? 999;
    return da - db;
  });

  const byCareType = Array.from(byCareMap.entries())
    .map(([careType, v]) => ({
      careType,
      label: getMedicalCareTypeLabel(careType),
      grossMad: round2(v.grossMad),
      reimbursableMad: round2(v.reimbursableMad),
      netMad: round2(v.netMad),
      count: v.count,
    }))
    .sort((a, b) => b.grossMad - a.grossMad);

  const expiringSoonCount = pendingClaims.filter(
    (c) => c.claimStatus === 'draft' && c.daysLeftToSubmit !== null && c.daysLeftToSubmit <= 14,
  ).length;

  return {
    grossPaidMad: round2(grossPaidMad),
    totalReimbursableMad: round2(totalReimbursableMad),
    receivedReimbursementMad: round2(receivedReimbursementMad),
    pendingReimbursementMad: round2(pendingReimbursementMad),
    netOutOfPocketMad: round2(netOutOfPocketMad),
    medicalTxCount,
    pendingClaimsCount: pendingClaims.length,
    expiringSoonCount,
    pendingClaims,
    byCareType,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
