import { normalizeCategory } from './categories.js';
import { isInMonth, netExpenseOf, reimbursedAmountOf } from './finance.js';
import type { PayrollLike } from './financialMonth.js';
import type { Transaction } from '../types/index.js';

export type MedicalInsurancePlanId =
  | 'none'
  | 'amo_cnss'
  | 'amo_cnops'
  | 'amo_mutuelle_standard'
  | 'amo_mutuelle_premium'
  | 'sanlam_amc_standard'
  | 'sanlam_amc_executive';

export type MedicalCareType =
  | 'consultation_gp'
  | 'consultation_specialist'
  | 'pharmacy'
  | 'analyses_lab'
  | 'radiology'
  | 'dental'
  | 'optical'
  | 'hospital'
  | 'maternity'
  | 'wellness_non_covered';

export type MedicalRateKey =
  | 'consultation_gp'
  | 'consultation_specialist'
  | 'pharmacy_standard'
  | 'pharmacy_generic'
  | 'pharmacy_ald'
  | 'analyses_lab'
  | 'radiology'
  | 'dental'
  | 'optical'
  | 'hospital'
  | 'maternity';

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
  /** Optional custom percentage override (0-100) applied to standard care types when no per-care rate is set */
  customCoveragePct?: number | null;
  /** Optional custom optical forfait cap in MAD */
  customOpticalForfaitMad?: number | null;
  /** Optional custom optical renewal period in months (e.g. 12 for annual, 24 for biennial) */
  customOpticalWindowMonths?: number | null;
  /** Optional custom annual dental cap in MAD */
  customDentalAnnualCapMad?: number | null;
  /** Optional custom maternity normal-delivery forfait in MAD */
  customMaternityForfaitMad?: number | null;
  /** Optional custom annual global policy ceiling in MAD */
  customAnnualGlobalCapMad?: number | null;
  /** Optional custom dossier filing deadline in calendar days (e.g. 60 or 90) */
  customFilingDeadlineDays?: number | null;
  /** Optional per-care-type reimbursement rate overrides in percent (0-100) */
  customCareRates?: Partial<Record<MedicalRateKey, number>> | null;
}

export interface MedicalClaimMetadata {
  careType: MedicalCareType;
  settlementMode: MedicalSettlementMode;
  planId: MedicalInsurancePlanId;
  insurerName: string;
  medicineTier?: MedicalMedicineTier;
  /** Portion of the receipt (in MAD) that is non-reimbursable / excluded from insurance coverage (0%) */
  nonReimbursableAmountMad?: number;
  /** True when the user does not know yet which medicines are covered until the insurer settles the claim */
  coveragePendingVerification?: boolean;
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
  /** Typical effective coverage ratios (0..1) */
  rates: Record<MedicalRateKey, number>;
  /** Reference TNR ceilings in MAD (used when plan is AMO-only without complementary mutuelle) */
  tnrCapsMad: {
    consultation_gp: number;
    consultation_specialist: number;
    dentalMultiplier: number; // AMO dental TNR is typically ~45-55% of private clinic rates
  };
  /** Optical forfait cap in MAD for the optical renewal window */
  opticalForfait24MoMad: number;
  /** Optical renewal period in months (12 = annual, 24 = biennial) */
  opticalWindowMonths: number;
  /** Annual dental reimbursement cap in MAD (null = unlimited / TNR-governed) */
  dentalAnnualCapMad: number | null;
  /** Normal-delivery maternity forfait cap in MAD (null = rate-only / N/A) */
  maternityForfaitMad: number | null;
  /** Global annual policy ceiling in MAD (null = unlimited / TNR-governed) */
  annualGlobalCapMad: number | null;
  /** Dossier submission window in calendar days (typically 60 days AMO, 60-90 days Sanlam AMC) */
  filingDeadlineDays: number;
  /** Recommended starter budget share of net income for Health & Medical */
  recommendedBudgetIncomePct: number;
  /** Practical notes for policy conditions (e.g. entente préalable, décompte AMO, vignettes) */
  policyHighlights: string[];
}

export const MEDICAL_RATE_KEYS: MedicalRateKey[] = [
  'consultation_gp',
  'consultation_specialist',
  'pharmacy_standard',
  'pharmacy_generic',
  'pharmacy_ald',
  'analyses_lab',
  'radiology',
  'dental',
  'optical',
  'hospital',
  'maternity',
];

export const MEDICAL_GUARANTEE_ROWS: Array<{
  rateKey: MedicalRateKey;
  label: string;
  frLabel: string;
  requirements: string;
}> = [
  {
    rateKey: 'consultation_gp',
    label: 'General Doctor (GP)',
    frLabel: 'Médecin généraliste',
    requirements: 'Stamped feuille de soins + doctor signature & INPE.',
  },
  {
    rateKey: 'consultation_specialist',
    label: 'Specialist Doctor',
    frLabel: 'Médecin spécialiste',
    requirements: 'Stamped feuille de soins (AMC complements AMO TNR gap).',
  },
  {
    rateKey: 'pharmacy_standard',
    label: 'Pharmacy (Standard)',
    frLabel: 'Médicaments prescrits',
    requirements: 'Doctor ordonnance + cut-out PPM barcode vignettes + pharmacist stamp.',
  },
  {
    rateKey: 'pharmacy_generic',
    label: 'Pharmacy (Generic)',
    frLabel: 'Médicaments génériques',
    requirements: 'Higher reimbursement tier on ANAM reimbursable generic list.',
  },
  {
    rateKey: 'pharmacy_ald',
    label: 'Pharmacy (ALD Chronic)',
    frLabel: 'Affection Longue Durée',
    requirements: 'Approved ALD declaration on file (100% covered on reimbursable drugs).',
  },
  {
    rateKey: 'analyses_lab',
    label: 'Lab Analyses',
    frLabel: 'Analyses biologiques',
    requirements: 'Prescription (ordonnance) + detailed itemized lab invoice & results.',
  },
  {
    rateKey: 'radiology',
    label: 'Radiology & Imaging',
    frLabel: 'Radio / Écho / Scanner / IRM',
    requirements: 'Ordonnance + report; MRI / CT / PET typically require entente préalable.',
  },
  {
    rateKey: 'dental',
    label: 'Dental Care & Prostheses',
    frLabel: 'Soins & prothèses dentaires',
    requirements: 'Prostheses, implants & ODF require entente préalable before treatment.',
  },
  {
    rateKey: 'optical',
    label: 'Glasses & Optical',
    frLabel: 'Optique (monture + verres)',
    requirements: 'Ophtalmologue prescription + itemized optician invoice (frame + lenses).',
  },
  {
    rateKey: 'hospital',
    label: 'Hospital & Surgery',
    frLabel: 'Hospitalisation / Clinique',
    requirements: 'Supports Prise en charge (Tiers Payant); up to 100% in public/CNSS hospitals.',
  },
  {
    rateKey: 'maternity',
    label: 'Maternity & Delivery',
    frLabel: 'Maternité / Accouchement',
    requirements: 'Normal delivery often uses a fixed forfait; C-section covered at surgical rate.',
  },
];

export const MOROCCAN_INSURANCE_PRESETS: Record<MedicalInsurancePlanId, MedicalInsurancePreset> = {
  sanlam_amc_executive: {
    id: 'sanlam_amc_executive',
    label: 'Sanlam AMC Corporate (90% · 4,000 MAD / 12 mo Optical)',
    shortLabel: 'Sanlam AMC (90%)',
    insurerDefaultName: 'Sanlam Maroc (AMC)',
    description:
      'High-tier Sanlam corporate AMC: 90% care/labs/dental, 4,000 MAD / 12 mo optical, 6,000 MAD/yr dental prostheses, 90d filing.',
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
      hospital: 0.90,
      maternity: 0.90,
    },
    tnrCapsMad: {
      consultation_gp: 350,
      consultation_specialist: 600,
      dentalMultiplier: 1.0,
    },
    opticalForfait24MoMad: 4000,
    opticalWindowMonths: 12,
    dentalAnnualCapMad: 6000,
    maternityForfaitMad: 4000,
    annualGlobalCapMad: 1000000,
    filingDeadlineDays: 90,
    recommendedBudgetIncomePct: 0.02,
    policyHighlights: [
      'Complements AMO (CNSS/CNOPS) up to 90% of real medical fees; submit AMO décompte or file via Sanlam Maroc app.',
      'Optical forfait: 4,000 MAD every 12 months (frames + corrective lenses; lenses require prescription / diopter change).',
      'Dental: 90% up to 6,000 MAD/yr for prostheses (up to 9,000 MAD/yr for implants on select contracts); entente préalable required.',
      'Hospitalization: 90% in private clinics (Prise en charge available), up to 100% in public / CNSS polyclinics.',
      'Maternity: 4,000 MAD forfait for normal delivery (6,000 MAD twin); C-section reimbursed at 90%.',
    ],
  },
  sanlam_amc_standard: {
    id: 'sanlam_amc_standard',
    label: "Sanlam AMC Classic / Assur'Santé (85%–90% · 3,000 MAD / 24 mo)",
    shortLabel: 'Sanlam Classic',
    insurerDefaultName: 'Sanlam Maroc (AMC)',
    description:
      'Standard Sanlam AMC / Assur’Santé plan: 85%–90% care, 3,000 MAD / 24 mo optical (1 frame / 2 yrs), 5,000 MAD/yr dental, 60d filing.',
    usesTnrCap: false,
    rates: {
      consultation_gp: 0.85,
      consultation_specialist: 0.85,
      pharmacy_standard: 0.85,
      pharmacy_generic: 0.90,
      pharmacy_ald: 1.0,
      analyses_lab: 0.85,
      radiology: 0.85,
      dental: 0.85,
      optical: 0.90,
      hospital: 0.90,
      maternity: 0.90,
    },
    tnrCapsMad: {
      consultation_gp: 300,
      consultation_specialist: 500,
      dentalMultiplier: 1.0,
    },
    opticalForfait24MoMad: 3000,
    opticalWindowMonths: 24,
    dentalAnnualCapMad: 5000,
    maternityForfaitMad: 4000,
    annualGlobalCapMad: 500000,
    filingDeadlineDays: 60,
    recommendedBudgetIncomePct: 0.025,
    policyHighlights: [
      'Complements AMO (CNSS/CNOPS) at 85%–90% depending on care category; file online via Espace Client Sanlam.',
      'Optical forfait: 3,000 MAD every 24 months (typically 1 frame per 2 years; corrective lenses on diopter change).',
      'Dental prostheses, implants & orthodontics require prior approval (entente préalable) from Sanlam.',
      'Maternity: 4,000 MAD normal delivery forfait; surgical / C-section covered at 90%.',
    ],
  },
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
      maternity: 0.85,
    },
    tnrCapsMad: {
      consultation_gp: 250,
      consultation_specialist: 450,
      dentalMultiplier: 1.0,
    },
    opticalForfait24MoMad: 1500,
    opticalWindowMonths: 24,
    dentalAnnualCapMad: 3500,
    maternityForfaitMad: 3500,
    annualGlobalCapMad: 500000,
    filingDeadlineDays: 60,
    recommendedBudgetIncomePct: 0.03,
    policyHighlights: [
      'Standard 80%–85% complementary coverage on top of CNSS/CNOPS AMO.',
      'Optical capped at 1,500 MAD / 24 months and dental at 3,500 MAD / year by default.',
    ],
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
      maternity: 0.90,
    },
    tnrCapsMad: {
      consultation_gp: 350,
      consultation_specialist: 600,
      dentalMultiplier: 1.0,
    },
    opticalForfait24MoMad: 3000,
    opticalWindowMonths: 24,
    dentalAnnualCapMad: 7000,
    maternityForfaitMad: 5000,
    annualGlobalCapMad: 1000000,
    filingDeadlineDays: 60,
    recommendedBudgetIncomePct: 0.025,
    policyHighlights: [
      'Executive complementary tier covering 90%–95% of real care costs.',
      'Optical forfait 3,000 MAD / 24 months (customizable to 12 months) and dental cap 7,000 MAD / year.',
    ],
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
      maternity: 0.70,
    },
    tnrCapsMad: {
      consultation_gp: 150,
      consultation_specialist: 250,
      dentalMultiplier: 0.5,
    },
    opticalForfait24MoMad: 560,
    opticalWindowMonths: 24,
    dentalAnnualCapMad: 2100,
    maternityForfaitMad: 3000,
    annualGlobalCapMad: null,
    filingDeadlineDays: 60,
    recommendedBudgetIncomePct: 0.04,
    policyHighlights: [
      'Reimburses 70% of the Tarification Nationale de Référence (TNR) — 150 MAD GP / 250 MAD specialist.',
      '60-day statutory deadline to deposit dossiers with CNSS.',
    ],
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
      maternity: 0.80,
    },
    tnrCapsMad: {
      consultation_gp: 150,
      consultation_specialist: 250,
      dentalMultiplier: 0.55,
    },
    opticalForfait24MoMad: 800,
    opticalWindowMonths: 24,
    dentalAnnualCapMad: 2500,
    maternityForfaitMad: 3500,
    annualGlobalCapMad: null,
    filingDeadlineDays: 60,
    recommendedBudgetIncomePct: 0.035,
    policyHighlights: [
      'Public-sector base coverage at 80% of TNR on consultations/labs and 70% on standard medicines.',
      '60-day statutory deadline to deposit dossiers with CNOPS / MGPAP.',
    ],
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
      maternity: 0,
    },
    tnrCapsMad: {
      consultation_gp: 0,
      consultation_specialist: 0,
      dentalMultiplier: 0,
    },
    opticalForfait24MoMad: 0,
    opticalWindowMonths: 24,
    dentalAnnualCapMad: 0,
    maternityForfaitMad: 0,
    annualGlobalCapMad: null,
    filingDeadlineDays: 0,
    recommendedBudgetIncomePct: 0.055,
    policyHighlights: ['All medical expenses are counted 100% toward your Health & Medical budget.'],
  },
};

export const MOROCCAN_INSURANCE_PRESET_LIST: MedicalInsurancePreset[] = [
  MOROCCAN_INSURANCE_PRESETS.sanlam_amc_executive,
  MOROCCAN_INSURANCE_PRESETS.sanlam_amc_standard,
  MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_standard,
  MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_premium,
  MOROCCAN_INSURANCE_PRESETS.amo_cnss,
  MOROCCAN_INSURANCE_PRESETS.amo_cnops,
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
  { id: 'maternity', label: 'Maternity & Delivery', shortLabel: 'Maternity', frHint: 'Maternité / Accouchement', supportsTiersPayant: true },
  { id: 'wellness_non_covered', label: 'Uncovered / Wellness', shortLabel: 'Uncovered / Gym', frHint: 'Parapharmacie / Gym' },
];

export const DEFAULT_MEDICAL_INSURANCE_PROFILE: MedicalInsuranceProfile = {
  planId: 'amo_mutuelle_standard',
};

export interface EffectiveMedicalPlan {
  preset: MedicalInsurancePreset;
  insurerName: string;
  rates: Record<MedicalRateKey, number>;
  opticalForfaitMad: number;
  opticalWindowMonths: number;
  dentalAnnualCapMad: number | null;
  maternityForfaitMad: number | null;
  annualGlobalCapMad: number | null;
  filingDeadlineDays: number;
  hasCustomizations: boolean;
}

/**
 * Resolves the effective rates, caps, optical renewal window, and filing deadline
 * by merging the user's saved overrides on top of the active Moroccan insurance preset.
 */
export function resolveEffectiveMedicalPlan(profile: MedicalInsuranceProfile): EffectiveMedicalPlan {
  const preset =
    MOROCCAN_INSURANCE_PRESETS[profile.planId] || MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_standard;
  const insurerName = profile.insurerName?.trim() || preset.insurerDefaultName;

  const customGlobalRatio =
    profile.customCoveragePct !== null && profile.customCoveragePct !== undefined
      ? Math.max(0, Math.min(1, profile.customCoveragePct / 100))
      : null;

  const rates = {} as Record<MedicalRateKey, number>;
  for (const key of MEDICAL_RATE_KEYS) {
    const perCarePct = profile.customCareRates?.[key];
    if (perCarePct !== null && perCarePct !== undefined && Number.isFinite(perCarePct)) {
      rates[key] = Math.max(0, Math.min(1, perCarePct / 100));
    } else if (
      customGlobalRatio !== null &&
      key !== 'pharmacy_generic' &&
      key !== 'pharmacy_ald'
    ) {
      rates[key] = customGlobalRatio;
    } else {
      rates[key] = preset.rates[key];
    }
  }

  const opticalForfaitMad =
    profile.customOpticalForfaitMad !== null && profile.customOpticalForfaitMad !== undefined
      ? profile.customOpticalForfaitMad
      : preset.opticalForfait24MoMad;

  const opticalWindowMonths =
    profile.customOpticalWindowMonths !== null && profile.customOpticalWindowMonths !== undefined
      ? Math.max(1, Math.round(profile.customOpticalWindowMonths))
      : preset.opticalWindowMonths;

  const dentalAnnualCapMad =
    profile.customDentalAnnualCapMad !== null && profile.customDentalAnnualCapMad !== undefined
      ? profile.customDentalAnnualCapMad
      : preset.dentalAnnualCapMad;

  const maternityForfaitMad =
    profile.customMaternityForfaitMad !== null && profile.customMaternityForfaitMad !== undefined
      ? profile.customMaternityForfaitMad
      : preset.maternityForfaitMad;

  const annualGlobalCapMad =
    profile.customAnnualGlobalCapMad !== null && profile.customAnnualGlobalCapMad !== undefined
      ? profile.customAnnualGlobalCapMad
      : preset.annualGlobalCapMad;

  const filingDeadlineDays =
    profile.customFilingDeadlineDays !== null && profile.customFilingDeadlineDays !== undefined
      ? Math.max(0, Math.round(profile.customFilingDeadlineDays))
      : preset.filingDeadlineDays;

  const hasCustomCareRates = Boolean(
    profile.customCareRates && Object.keys(profile.customCareRates).length > 0
  );

  const hasCustomizations = Boolean(
    profile.insurerName ||
      profile.customCoveragePct != null ||
      profile.customOpticalForfaitMad != null ||
      profile.customOpticalWindowMonths != null ||
      profile.customDentalAnnualCapMad != null ||
      profile.customMaternityForfaitMad != null ||
      profile.customAnnualGlobalCapMad != null ||
      profile.customFilingDeadlineDays != null ||
      hasCustomCareRates
  );

  return {
    preset,
    insurerName,
    rates,
    opticalForfaitMad,
    opticalWindowMonths,
    dentalAnnualCapMad,
    maternityForfaitMad,
    annualGlobalCapMad,
    filingDeadlineDays,
    hasCustomizations,
  };
}

export function getMedicalCareTypeLabel(careType?: string | null): string {
  const match = MEDICAL_CARE_TYPE_OPTIONS.find((opt) => opt.id === careType);
  return match ? match.shortLabel : 'Medical Care';
}

export function formatOpticalWindowLabel(months: number): string {
  if (months === 12) return '12 months';
  if (months === 24) return '24 months';
  return months === 1 ? '1 month' : `${months} months`;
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
    'sanlam_amc_standard',
    'sanlam_amc_executive',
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

  const parseOptionalInt = (val: unknown, min: number, max: number): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    return Math.max(min, Math.min(max, Math.round(n)));
  };

  let customCareRates: Partial<Record<MedicalRateKey, number>> | null = null;
  if (obj.customCareRates && typeof obj.customCareRates === 'object' && !Array.isArray(obj.customCareRates)) {
    const rawRates = obj.customCareRates as Record<string, unknown>;
    const cleaned: Partial<Record<MedicalRateKey, number>> = {};
    for (const key of MEDICAL_RATE_KEYS) {
      if (Object.prototype.hasOwnProperty.call(rawRates, key)) {
        const parsed = parseOptionalNum(rawRates[key], 0, 100);
        if (parsed !== null) {
          cleaned[key] = parsed;
        }
      }
    }
    if (Object.keys(cleaned).length > 0) {
      customCareRates = cleaned;
    }
  }

  return {
    planId,
    ...(insurerName ? { insurerName } : {}),
    customCoveragePct: parseOptionalNum(obj.customCoveragePct, 0, 100),
    customOpticalForfaitMad: parseOptionalNum(obj.customOpticalForfaitMad, 0, 50000),
    customOpticalWindowMonths: parseOptionalInt(obj.customOpticalWindowMonths, 1, 60),
    customDentalAnnualCapMad: parseOptionalNum(obj.customDentalAnnualCapMad, 0, 100000),
    customMaternityForfaitMad: parseOptionalNum(obj.customMaternityForfaitMad, 0, 100000),
    customAnnualGlobalCapMad: parseOptionalNum(obj.customAnnualGlobalCapMad, 0, 10000000),
    customFilingDeadlineDays: parseOptionalInt(obj.customFilingDeadlineDays, 15, 365),
    ...(customCareRates ? { customCareRates } : { customCareRates: null }),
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

  const nonReimbursableAmountMad = Math.max(0, Number(obj.nonReimbursableAmountMad) || 0);
  const coveragePendingVerification = Boolean(obj.coveragePendingVerification);

  return {
    careType,
    settlementMode,
    planId,
    insurerName,
    ...(medicineTier ? { medicineTier } : {}),
    ...(nonReimbursableAmountMad > 0
      ? { nonReimbursableAmountMad: Math.round(nonReimbursableAmountMad * 100) / 100 }
      : {}),
    ...(coveragePendingVerification ? { coveragePendingVerification: true } : {}),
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
  nonReimbursableAmountMad: number;
  coveredBaseMad: number;
  expectedReimbursementMad: number;
  estimatedNetOutOfPocketMad: number;
  effectiveRatePct: number;
  insurerName: string;
  calculationBasis: string;
  dossierDeadlineDate: string | null;
  filingDeadlineDays: number;
  capWarning: string | null;
  defaultClaimStatus: MedicalClaimStatus;
}

/**
 * Deterministic Moroccan medical insurance reimbursement estimator.
 * Models AMO CNSS / CNOPS TNR bases, Sanlam & Mutuelle Complémentaire percentages,
 * per-care-type overrides, medicine tiers (standard / generic / ALD / non-covered 0%),
 * mixed covered + non-reimbursed pharmacy receipts, Tiers Payant,
 * configurable optical forfait & renewal window (e.g. 4,000 MAD / 12 months or 3,000 MAD / 24 months),
 * annual dental caps, maternity forfaits, and configurable dossier deadlines (60d / 90d).
 */
export function estimateMedicalReimbursement({
  grossPaidMad,
  careType,
  profile,
  settlementMode = 'advance_claim',
  medicineTier = 'standard',
  nonReimbursableAmountMad = 0,
  opticalUsedInWindowMad = 0,
  dentalUsedInYearMad = 0,
  transactionDate,
}: {
  grossPaidMad: number;
  careType: MedicalCareType;
  profile: MedicalInsuranceProfile;
  settlementMode?: MedicalSettlementMode;
  medicineTier?: MedicalMedicineTier;
  /** Optional non-covered / non-reimbursed portion of the bill in MAD (e.g. hors-liste ANAM meds on a mixed pharmacy receipt) */
  nonReimbursableAmountMad?: number;
  opticalUsedInWindowMad?: number;
  dentalUsedInYearMad?: number;
  transactionDate?: string | null;
}): MedicalReimbursementEstimate {
  const gross = Math.max(0, Number.isFinite(grossPaidMad) ? grossPaidMad : 0);
  const resolved = resolveEffectiveMedicalPlan(profile);
  const { preset, insurerName, rates, filingDeadlineDays } = resolved;

  if (gross <= 0 || profile.planId === 'none' || careType === 'wellness_non_covered') {
    return {
      grossPaidMad: round2(gross),
      nonReimbursableAmountMad: round2(gross),
      coveredBaseMad: 0,
      expectedReimbursementMad: 0,
      estimatedNetOutOfPocketMad: round2(gross),
      effectiveRatePct: 0,
      insurerName,
      calculationBasis:
        careType === 'wellness_non_covered'
          ? 'Non-reimbursable wellness / parapharmacy expense (0% coverage — 100% out-of-pocket).'
          : 'No insurance coverage active (100% out-of-pocket).',
      dossierDeadlineDate: null,
      filingDeadlineDays: 0,
      capWarning: null,
      defaultClaimStatus: 'uncovered',
    };
  }

  if (settlementMode === 'tiers_payant') {
    return {
      grossPaidMad: round2(gross),
      nonReimbursableAmountMad: 0,
      coveredBaseMad: round2(gross),
      expectedReimbursementMad: 0,
      estimatedNetOutOfPocketMad: round2(gross),
      effectiveRatePct: 0,
      insurerName,
      calculationBasis: `Tiers Payant (${insurerName} paid directly; amount logged is your co-pay only).`,
      dossierDeadlineDate: null,
      filingDeadlineDays: 0,
      capWarning: null,
      defaultClaimStatus: 'tiers_payant',
    };
  }

  if (settlementMode === 'no_claim') {
    return {
      grossPaidMad: round2(gross),
      nonReimbursableAmountMad: round2(gross),
      coveredBaseMad: 0,
      expectedReimbursementMad: 0,
      estimatedNetOutOfPocketMad: round2(gross),
      effectiveRatePct: 0,
      insurerName,
      calculationBasis: 'Logged without filing an insurance claim (0% reimbursed — 100% out-of-pocket).',
      dossierDeadlineDate: null,
      filingDeadlineDays: 0,
      capWarning: null,
      defaultClaimStatus: 'uncovered',
    };
  }

  if (careType === 'pharmacy' && medicineTier === 'otc') {
    return {
      grossPaidMad: round2(gross),
      nonReimbursableAmountMad: round2(gross),
      coveredBaseMad: 0,
      expectedReimbursementMad: 0,
      estimatedNetOutOfPocketMad: round2(gross),
      effectiveRatePct: 0,
      insurerName,
      calculationBasis:
        'Non-reimbursable medicine / OTC / parapharmacy item (0% coverage — excluded from ANAM reimbursable list).',
      dossierDeadlineDate: null,
      filingDeadlineDays: 0,
      capWarning: null,
      defaultClaimStatus: 'uncovered',
    };
  }

  const rawNonReimb = Number.isFinite(nonReimbursableAmountMad) ? nonReimbursableAmountMad : 0;
  const nonReimb = round2(Math.min(gross, Math.max(0, rawNonReimb)));
  const coveredBase = round2(Math.max(0, gross - nonReimb));

  if (coveredBase <= 0.001) {
    return {
      grossPaidMad: round2(gross),
      nonReimbursableAmountMad: round2(gross),
      coveredBaseMad: 0,
      expectedReimbursementMad: 0,
      estimatedNetOutOfPocketMad: round2(gross),
      effectiveRatePct: 0,
      insurerName,
      calculationBasis:
        '100% of this receipt is marked non-reimbursable (0% coverage — counted fully out-of-pocket).',
      dossierDeadlineDate: null,
      filingDeadlineDays: 0,
      capWarning: null,
      defaultClaimStatus: 'uncovered',
    };
  }

  let expected = 0;
  let basis = '';
  let capWarning: string | null = null;
  const deadline = computeDossierDeadlineDate(transactionDate, filingDeadlineDays);
  const mixedNote =
    nonReimb > 0
      ? ` (${nonReimb.toFixed(0)} MAD non-reimbursed excluded at 0%; applied to ${coveredBase.toFixed(0)} MAD covered base)`
      : '';

  if (careType === 'pharmacy') {
    const tierRate =
      medicineTier === 'ald'
        ? rates.pharmacy_ald
        : medicineTier === 'generic'
          ? rates.pharmacy_generic
          : rates.pharmacy_standard;
    expected = coveredBase * tierRate;
    const tierLabel =
      medicineTier === 'ald'
        ? 'ALD (Long-term condition)'
        : medicineTier === 'generic'
          ? 'Generic medicine'
          : 'Reimbursable medicine';
    basis =
      nonReimb > 0
        ? `${Math.round(tierRate * 100)}% ${tierLabel} rate on ${coveredBase.toFixed(0)} MAD covered meds (${nonReimb.toFixed(0)} MAD non-reimbursed excluded at 0%) via ${insurerName}.`
        : `${Math.round(tierRate * 100)}% ${tierLabel} rate via ${insurerName} (keep ordonnance + box PPM vignettes).`;
  } else if (careType === 'consultation_gp' || careType === 'consultation_specialist') {
    const baseRate = rates[careType];
    const tnrBase = preset.tnrCapsMad[careType];
    if (preset.usesTnrCap && tnrBase > 0) {
      const reimbursableBase = Math.min(coveredBase, tnrBase);
      expected = reimbursableBase * baseRate;
      const doctorLabel = careType === 'consultation_gp' ? 'GP' : 'Specialist';
      basis = `${Math.round(baseRate * 100)}% of ${reimbursableBase.toFixed(0)} MAD TNR base (${preset.shortLabel} ${doctorLabel} cap: ${tnrBase} MAD)${mixedNote}.`;
    } else {
      expected = coveredBase * baseRate;
      basis = `${Math.round(baseRate * 100)}% complementary coverage via ${insurerName} (AMO + Mutuelle)${mixedNote}.`;
    }
  } else if (careType === 'analyses_lab' || careType === 'radiology') {
    const rate = rates[careType];
    expected = coveredBase * rate;
    basis =
      careType === 'radiology'
        ? `${Math.round(rate * 100)}% imaging rate via ${insurerName}${mixedNote} (MRI/CT may require entente préalable).`
        : `${Math.round(rate * 100)}% lab analyses rate via ${insurerName}${mixedNote} (attach ordonnance & stamped feuille de soins).`;
  } else if (careType === 'dental') {
    const rate = rates.dental;
    const effectiveDentalBase = preset.usesTnrCap ? coveredBase * preset.tnrCapsMad.dentalMultiplier : coveredBase;
    let rawReimb = effectiveDentalBase * rate;
    const annualCap = resolved.dentalAnnualCapMad;

    if (annualCap !== null && annualCap > 0) {
      const remainingCap = Math.max(0, annualCap - Math.max(0, dentalUsedInYearMad));
      if (rawReimb > remainingCap) {
        capWarning = `Annual dental cap (${annualCap.toLocaleString()} MAD) limits this reimbursement to ${remainingCap.toFixed(0)} MAD remaining.`;
        rawReimb = remainingCap;
      }
    }
    expected = rawReimb;
    basis = preset.usesTnrCap
      ? `${Math.round(rate * 100)}% of AMO dental TNR estimate (~${Math.round(preset.tnrCapsMad.dentalMultiplier * 100)}% of clinic tariff)${mixedNote}.`
      : `${Math.round(rate * 100)}% dental care via ${insurerName}${annualCap ? ` (annual cap ${annualCap.toLocaleString()} MAD; entente préalable for prostheses)` : ''}${mixedNote}.`;
  } else if (careType === 'optical') {
    const rate = rates.optical;
    const forfaitCap = resolved.opticalForfaitMad;
    const windowMonths = resolved.opticalWindowMonths;
    const windowLabel = formatOpticalWindowLabel(windowMonths);
    const remainingForfait = Math.max(0, forfaitCap - Math.max(0, opticalUsedInWindowMad));
    const uncapped = coveredBase * rate;
    expected = forfaitCap > 0 ? Math.min(uncapped, remainingForfait) : uncapped;
    if (forfaitCap > 0 && uncapped > remainingForfait) {
      capWarning = `Optical ${windowMonths}-month forfait (${forfaitCap.toLocaleString()} MAD) caps reimbursement at ${remainingForfait.toFixed(0)} MAD remaining.`;
    }
    basis = `Optical forfait via ${insurerName} (${Math.round(rate * 100)}% up to ${forfaitCap.toLocaleString()} MAD / ${windowLabel}; attach ophtalmologue prescription + optician invoice)${mixedNote}.`;
  } else if (careType === 'hospital') {
    const rate = rates.hospital;
    expected = coveredBase * rate;
    basis = `${Math.round(rate * 100)}% clinic/hospital rate via ${insurerName}${mixedNote} (switch to Tiers Payant if Prise en charge was used).`;
  } else if (careType === 'maternity') {
    const rate = rates.maternity;
    const forfaitCap = resolved.maternityForfaitMad;
    const uncapped = coveredBase * rate;
    if (forfaitCap !== null && forfaitCap > 0 && uncapped > forfaitCap) {
      expected = forfaitCap;
      capWarning = `Normal delivery forfait (${forfaitCap.toLocaleString()} MAD) caps this estimate. If this was a C-section (${Math.round(rate * 100)}%), override the expected reimbursement below.`;
    } else {
      expected = uncapped;
    }
    basis = `Maternity via ${insurerName} (${Math.round(rate * 100)}% rate${forfaitCap ? `, normal delivery forfait ${forfaitCap.toLocaleString()} MAD` : ''}; C-section typically covered at surgical rate)${mixedNote}.`;
  }

  const clampedExpected = round2(Math.min(coveredBase, Math.max(0, expected)));
  const netCost = round2(Math.max(0, gross - clampedExpected));
  const effectiveRatePct = gross > 0 ? Math.round((clampedExpected / gross) * 1000) / 10 : 0;

  return {
    grossPaidMad: round2(gross),
    nonReimbursableAmountMad: nonReimb,
    coveredBaseMad: coveredBase,
    expectedReimbursementMad: clampedExpected,
    estimatedNetOutOfPocketMad: netCost,
    effectiveRatePct,
    insurerName,
    calculationBasis: basis,
    dossierDeadlineDate: clampedExpected > 0 ? deadline : null,
    filingDeadlineDays,
    capWarning,
    defaultClaimStatus: clampedExpected > 0 ? 'draft' : 'uncovered',
  };
}

export interface MedicalCapUsageSummary {
  opticalWindowMonths: number;
  opticalUsedInWindowMad: number;
  opticalCapInWindowMad: number;
  /** Backward-compatible aliases reflecting the active configured optical window */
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
  const resolved = resolveEffectiveMedicalPlan(profile);
  const opticalCap = resolved.opticalForfaitMad;
  const opticalWindowMonths = resolved.opticalWindowMonths;
  const dentalCap = resolved.dentalAnnualCapMad;

  const nowMs = now.getTime();
  const opticalWindowMs = opticalWindowMonths * 30.4375 * 24 * 60 * 60 * 1000;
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

    if (
      claim.careType === 'optical' &&
      nowMs - txDate.getTime() <= opticalWindowMs &&
      txDate.getTime() <= nowMs + 86400000
    ) {
      opticalUsed += claimAmt;
    }
    if (claim.careType === 'dental' && txDate.getUTCFullYear() === currentYear) {
      dentalUsed += claimAmt;
    }
  }

  const roundedOpticalUsed = round2(opticalUsed);
  const roundedOpticalCap = round2(opticalCap);
  const roundedOpticalRemaining = round2(Math.max(0, opticalCap - opticalUsed));

  return {
    opticalWindowMonths,
    opticalUsedInWindowMad: roundedOpticalUsed,
    opticalCapInWindowMad: roundedOpticalCap,
    opticalUsed24MoMad: roundedOpticalUsed,
    opticalCap24MoMad: roundedOpticalCap,
    opticalRemainingMad: roundedOpticalRemaining,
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
  nonReimbursableAmountMad: number;
  coveragePendingVerification?: boolean;
  expectedReimbursementMad: number;
  remainingReimbursementMad: number;
  netOutOfPocketMad: number;
  claimStatus: MedicalClaimStatus;
  dossierDeadlineDate: string | null;
  daysLeftToSubmit: number | null;
}

export interface MedicalPeriodSummary {
  grossPaidMad: number;
  nonReimbursableMad: number;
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
    nonReimbursableMad: number;
    reimbursableMad: number;
    netMad: number;
    count: number;
  }>;
}

/**
 * Aggregates Health & Medical spending and insurance claims for a target financial period,
 * plus surfaces all open/pending medical insurance dossiers across all periods so no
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
  let nonReimbursableMad = 0;
  let totalReimbursableMad = 0;
  let receivedReimbursementMad = 0;
  let pendingReimbursementMad = 0;
  let netOutOfPocketMad = 0;
  let medicalTxCount = 0;

  const byCareMap = new Map<
    MedicalCareType,
    { grossMad: number; nonReimbursableMad: number; reimbursableMad: number; netMad: number; count: number }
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

    // Track non-reimbursed / 0%-covered medical spend (whole-bill non-covered/OTC/rejected + mixed non-covered portions)
    const isWholeBillUncovered = Boolean(
      claim &&
        (claim.claimStatus === 'uncovered' ||
          claim.claimStatus === 'rejected' ||
          claim.careType === 'wellness_non_covered' ||
          (claim.careType === 'pharmacy' && claim.medicineTier === 'otc'))
    );
    const txNonReimb = isWholeBillUncovered
      ? Math.min(net, gross)
      : claim?.nonReimbursableAmountMad && claim.nonReimbursableAmountMad > 0
        ? Math.min(net, claim.nonReimbursableAmountMad)
        : 0;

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
      nonReimbursableMad += txNonReimb;
      totalReimbursableMad += reimb;
      receivedReimbursementMad += receivedForTx;
      pendingReimbursementMad += pendingForTx;
      netOutOfPocketMad += net;

      const ct: MedicalCareType = claim?.careType || 'consultation_gp';
      const entry = byCareMap.get(ct) || {
        grossMad: 0,
        nonReimbursableMad: 0,
        reimbursableMad: 0,
        netMad: 0,
        count: 0,
      };
      entry.grossMad += gross;
      entry.nonReimbursableMad += txNonReimb;
      entry.reimbursableMad += reimb;
      entry.netMad += net;
      entry.count += 1;
      byCareMap.set(ct, entry);
    }

    // Surface any open medical insurance claim across all periods (so filing deadlines are tracked!)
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
        nonReimbursableAmountMad: round2(txNonReimb),
        ...(claim?.coveragePendingVerification ? { coveragePendingVerification: true } : {}),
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
      nonReimbursableMad: round2(v.nonReimbursableMad),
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
    nonReimbursableMad: round2(nonReimbursableMad),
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

export interface MedicalSettlementReconciliation {
  effectiveReceivedNowMad: number;
  cumulativeReimbursedMad: number;
  nextDebtRemainingMad: number;
  nextDebtStatus: 'Pending' | 'Cleared';
  nextSplitReimbursableMad: number;
  waivedVarianceMad: number;
  excessTopUpMad: number;
  netOutOfPocketMad: number;
  nonReimbursableAmountMad: number;
  nextClaimStatus: MedicalClaimStatus;
  updatedClaim: MedicalClaimMetadata;
}

/**
 * Pure reconciliation engine for settling a pending medical insurance claim once the insurer
 * confirms what was actually covered (full, partial with non-covered meds, 0 MAD not covered,
 * higher-than-estimated payout, or a first partial tranche awaiting a second payment).
 */
export function reconcileMedicalClaimSettlement({
  grossPaidMad,
  currentDebtRemainingMad,
  currentSplitReimbursableMad,
  receivedNowMad,
  closeAsFinalSettlement = true,
  existingClaim,
  insurerNameFallback = 'Insurance',
  nowIso = new Date().toISOString(),
}: {
  grossPaidMad: number;
  currentDebtRemainingMad: number;
  currentSplitReimbursableMad: number;
  receivedNowMad: number;
  closeAsFinalSettlement?: boolean;
  existingClaim?: MedicalClaimMetadata | null;
  insurerNameFallback?: string;
  nowIso?: string;
}): MedicalSettlementReconciliation {
  const gross = round2(Math.max(0, Number.isFinite(grossPaidMad) ? grossPaidMad : 0));
  const debtRem = round2(Math.max(0, Number.isFinite(currentDebtRemainingMad) ? currentDebtRemainingMad : 0));
  const splitReimb = round2(
    Math.max(0, Number.isFinite(currentSplitReimbursableMad) ? currentSplitReimbursableMad : debtRem)
  );
  const alreadyReimbursed = round2(Math.max(0, splitReimb - debtRem));
  const maxAllowedNow =
    gross > 0 ? round2(Math.max(debtRem, Math.max(0, gross - alreadyReimbursed))) : round2(Math.max(debtRem, receivedNowMad));
  const rawReceived = Number.isFinite(receivedNowMad) ? Math.max(0, receivedNowMad) : 0;
  const effectiveReceivedNowMad = round2(Math.min(maxAllowedNow, rawReceived));
  const cumulativeReimbursedMad = round2(alreadyReimbursed + effectiveReceivedNowMad);

  const excessTopUpMad = round2(Math.max(0, effectiveReceivedNowMad - debtRem));
  const rawRemainingAfterCash = round2(Math.max(0, debtRem - effectiveReceivedNowMad));
  const shouldClose = closeAsFinalSettlement || rawRemainingAfterCash <= 0.01;
  const waivedVarianceMad = shouldClose ? rawRemainingAfterCash : 0;
  const nextDebtRemainingMad = shouldClose ? 0 : rawRemainingAfterCash;
  const nextDebtStatus: 'Pending' | 'Cleared' = nextDebtRemainingMad <= 0.01 ? 'Cleared' : 'Pending';
  const nextSplitReimbursableMad = shouldClose
    ? cumulativeReimbursedMad
    : round2(Math.max(splitReimb, cumulativeReimbursedMad));
  const netOutOfPocketMad = gross > 0 ? round2(Math.max(0, gross - nextSplitReimbursableMad)) : 0;

  const baseClaim: MedicalClaimMetadata = existingClaim
    ? { ...existingClaim }
    : {
        careType: 'pharmacy',
        settlementMode: 'advance_claim',
        planId: 'amo_mutuelle_standard',
        insurerName: insurerNameFallback,
        expectedReimbursementMad: splitReimb,
        estimatedRatePct: gross > 0 ? Math.round((splitReimb / gross) * 1000) / 10 : 0,
        calculationBasis: '',
        claimStatus: 'draft',
      };

  const prevNonReimb = Math.max(0, Number(baseClaim.nonReimbursableAmountMad) || 0);
  let nextClaimStatus: MedicalClaimStatus;
  let nonReimbursableAmountMad = prevNonReimb;
  let nextBasis = baseClaim.calculationBasis || '';

  if (shouldClose && cumulativeReimbursedMad <= 0.01) {
    nextClaimStatus = 'rejected';
    nonReimbursableAmountMad = gross > 0 ? gross : prevNonReimb;
    nextBasis = `Verified with ${baseClaim.insurerName}: not covered (0 MAD reimbursed; full ${gross.toFixed(2)} MAD counted out-of-pocket).`;
  } else if (shouldClose) {
    nextClaimStatus = 'reimbursed';
    if (waivedVarianceMad > 0.01) {
      nonReimbursableAmountMad = round2(Math.min(netOutOfPocketMad, prevNonReimb + waivedVarianceMad));
      nextBasis = `Verified with ${baseClaim.insurerName}: ${cumulativeReimbursedMad.toFixed(2)} MAD reimbursed (${waivedVarianceMad.toFixed(2)} MAD non-covered/deducted; ${netOutOfPocketMad.toFixed(2)} MAD net out-of-pocket).`;
    } else if (excessTopUpMad > 0.01) {
      nonReimbursableAmountMad = round2(Math.max(0, prevNonReimb - excessTopUpMad));
      nextBasis = `Verified with ${baseClaim.insurerName}: ${cumulativeReimbursedMad.toFixed(2)} MAD reimbursed (+${excessTopUpMad.toFixed(2)} MAD above initial estimate; ${netOutOfPocketMad.toFixed(2)} MAD net out-of-pocket).`;
    }
  } else {
    nextClaimStatus = 'submitted';
  }

  const nextExpectedMad =
    nextClaimStatus === 'rejected'
      ? 0
      : excessTopUpMad > 0.01
        ? cumulativeReimbursedMad
        : baseClaim.expectedReimbursementMad;

  const updatedClaim: MedicalClaimMetadata = {
    ...baseClaim,
    expectedReimbursementMad: round2(nextExpectedMad),
    actualReimbursedMad: cumulativeReimbursedMad,
    estimatedRatePct:
      gross > 0 ? Math.round((cumulativeReimbursedMad / gross) * 1000) / 10 : baseClaim.estimatedRatePct,
    calculationBasis: nextBasis.slice(0, 240),
    claimStatus: nextClaimStatus,
    ...(nonReimbursableAmountMad > 0 ? { nonReimbursableAmountMad: round2(nonReimbursableAmountMad) } : {}),
    ...(shouldClose ? { coveragePendingVerification: false, reimbursedAt: nowIso } : {}),
  };
  if (nonReimbursableAmountMad <= 0) {
    delete updatedClaim.nonReimbursableAmountMad;
  }
  if (shouldClose) {
    delete updatedClaim.coveragePendingVerification;
  }

  return {
    effectiveReceivedNowMad,
    cumulativeReimbursedMad,
    nextDebtRemainingMad,
    nextDebtStatus,
    nextSplitReimbursableMad,
    waivedVarianceMad,
    excessTopUpMad,
    netOutOfPocketMad,
    nonReimbursableAmountMad: round2(nonReimbursableAmountMad),
    nextClaimStatus,
    updatedClaim,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
