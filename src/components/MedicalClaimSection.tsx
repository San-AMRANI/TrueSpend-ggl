import React, { useEffect, useMemo, useState } from 'react';
import { Input } from './ui/Input';
import {
  MEDICAL_CARE_TYPE_OPTIONS,
  MOROCCAN_INSURANCE_PRESETS,
  MOROCCAN_INSURANCE_PRESET_LIST,
  computeMedicalCapUsage,
  estimateMedicalReimbursement,
  formatOpticalWindowLabel,
  getInsurerDisplayName,
  resolveEffectiveMedicalPlan,
  type MedicalCareType,
  type MedicalInsurancePlanId,
  type MedicalInsuranceProfile,
  type MedicalMedicineTier,
  type MedicalSettlementMode,
} from '../lib/medicalInsurance';
import { MedicalPlanConfigModal } from './MedicalPlanConfigModal';
import type { Transaction } from '../types';
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';

interface MedicalClaimSectionProps {
  amountPaid: number;
  transactionDate: string;
  profile: MedicalInsuranceProfile;
  hasSavedPlan: boolean;
  onChangeProfile: (next: MedicalInsuranceProfile) => Promise<void> | void;
  savingProfile?: boolean;
  careType: MedicalCareType;
  onChangeCareType: (next: MedicalCareType) => void;
  settlementMode: MedicalSettlementMode;
  onChangeSettlementMode: (next: MedicalSettlementMode) => void;
  medicineTier: MedicalMedicineTier;
  onChangeMedicineTier: (next: MedicalMedicineTier) => void;
  nonReimbursableAmountInput: string;
  onChangeNonReimbursableAmount: (next: string) => void;
  coveragePendingVerification: boolean;
  onChangeCoveragePendingVerification: (next: boolean) => void;
  reimbursementOverride: string | null;
  onChangeReimbursementOverride: (next: string | null) => void;
  transactions?: Transaction[];
  editingTransactionId?: string | null;
  disabled?: boolean;
}

export function MedicalClaimSection({
  amountPaid,
  transactionDate,
  profile,
  hasSavedPlan,
  onChangeProfile,
  savingProfile = false,
  careType,
  onChangeCareType,
  settlementMode,
  onChangeSettlementMode,
  medicineTier,
  onChangeMedicineTier,
  nonReimbursableAmountInput,
  onChangeNonReimbursableAmount,
  coveragePendingVerification,
  onChangeCoveragePendingVerification,
  reimbursementOverride,
  onChangeReimbursementOverride,
  transactions = [],
  editingTransactionId,
  disabled = false,
}: MedicalClaimSectionProps) {
  const [showPlanPicker, setShowPlanPicker] = useState(!hasSavedPlan);
  const [showCustomRates, setShowCustomRates] = useState(false);
  const [configModalOpen, setConfigModalOpen] = useState(false);

  const [customInsurerInput, setCustomInsurerInput] = useState(profile.insurerName || '');
  const [customRateInput, setCustomRateInput] = useState(
    profile.customCoveragePct != null ? String(profile.customCoveragePct) : ''
  );
  const [customOpticalInput, setCustomOpticalInput] = useState(
    profile.customOpticalForfaitMad != null ? String(profile.customOpticalForfaitMad) : ''
  );
  const [customOpticalWindowInput, setCustomOpticalWindowInput] = useState(
    profile.customOpticalWindowMonths != null ? String(profile.customOpticalWindowMonths) : ''
  );
  const [customDentalInput, setCustomDentalInput] = useState(
    profile.customDentalAnnualCapMad != null ? String(profile.customDentalAnnualCapMad) : ''
  );
  const [customFilingDaysInput, setCustomFilingDaysInput] = useState(
    profile.customFilingDeadlineDays != null ? String(profile.customFilingDeadlineDays) : ''
  );

  useEffect(() => {
    setCustomInsurerInput(profile.insurerName || '');
    setCustomRateInput(profile.customCoveragePct != null ? String(profile.customCoveragePct) : '');
    setCustomOpticalInput(
      profile.customOpticalForfaitMad != null ? String(profile.customOpticalForfaitMad) : ''
    );
    setCustomOpticalWindowInput(
      profile.customOpticalWindowMonths != null ? String(profile.customOpticalWindowMonths) : ''
    );
    setCustomDentalInput(
      profile.customDentalAnnualCapMad != null ? String(profile.customDentalAnnualCapMad) : ''
    );
    setCustomFilingDaysInput(
      profile.customFilingDeadlineDays != null ? String(profile.customFilingDeadlineDays) : ''
    );
  }, [profile]);

  const effectivePlan = useMemo(() => resolveEffectiveMedicalPlan(profile), [profile]);
  const activePreset = effectivePlan.preset;
  const insurerName = getInsurerDisplayName(profile);

  const capUsage = useMemo(
    () =>
      computeMedicalCapUsage({
        transactions,
        profile,
        excludeTransactionId: editingTransactionId,
      }),
    [transactions, profile, editingTransactionId]
  );

  const nonReimbursableMad = useMemo(() => {
    const parsed = Number.parseFloat(nonReimbursableAmountInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.min(amountPaid > 0 ? amountPaid : parsed, Math.round(parsed * 100) / 100);
  }, [nonReimbursableAmountInput, amountPaid]);

  const estimate = useMemo(
    () =>
      estimateMedicalReimbursement({
        grossPaidMad: amountPaid,
        careType,
        profile,
        settlementMode,
        medicineTier,
        nonReimbursableAmountMad: nonReimbursableMad,
        opticalUsedInWindowMad: capUsage.opticalUsedInWindowMad,
        dentalUsedInYearMad: capUsage.dentalUsedYearMad,
        transactionDate,
      }),
    [
      amountPaid,
      careType,
      profile,
      settlementMode,
      medicineTier,
      nonReimbursableMad,
      capUsage.opticalUsedInWindowMad,
      capUsage.dentalUsedYearMad,
      transactionDate,
    ]
  );

  const selectedCareOption = MEDICAL_CARE_TYPE_OPTIONS.find((o) => o.id === careType);
  const canClaim =
    profile.planId !== 'none' &&
    careType !== 'wellness_non_covered' &&
    !(careType === 'pharmacy' && medicineTier === 'otc');

  const effectiveReimbursable = useMemo(() => {
    if (!canClaim || settlementMode !== 'advance_claim' || estimate.coveredBaseMad <= 0) {
      return 0;
    }
    if (reimbursementOverride !== null && reimbursementOverride !== '') {
      const parsed = Number.parseFloat(reimbursementOverride);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Math.min(estimate.coveredBaseMad, Math.round(parsed * 100) / 100);
      }
    }
    return estimate.expectedReimbursementMad;
  }, [
    canClaim,
    settlementMode,
    estimate.coveredBaseMad,
    reimbursementOverride,
    estimate.expectedReimbursementMad,
  ]);

  const effectiveNetCost = Math.max(0, Math.round((amountPaid - effectiveReimbursable) * 100) / 100);
  const coveredCopayMad =
    estimate.nonReimbursableAmountMad > 0 && estimate.coveredBaseMad > 0
      ? Math.max(0, Math.round((effectiveNetCost - estimate.nonReimbursableAmountMad) * 100) / 100)
      : 0;

  const handleSelectPreset = async (planId: MedicalInsurancePlanId) => {
    const next: MedicalInsuranceProfile = {
      planId,
      insurerName: undefined,
      customCoveragePct: null,
      customOpticalForfaitMad: null,
      customOpticalWindowMonths: null,
      customDentalAnnualCapMad: null,
      customMaternityForfaitMad: null,
      customAnnualGlobalCapMad: null,
      customFilingDeadlineDays: null,
      customCareRates: null,
    };
    onChangeReimbursementOverride(null);
    await onChangeProfile(next);
    setShowPlanPicker(false);
  };

  const handleSaveCustomOverrides = async () => {
    const next: MedicalInsuranceProfile = {
      ...profile,
      planId: profile.planId,
      insurerName: customInsurerInput.trim() || undefined,
      customCoveragePct: customRateInput.trim() !== '' ? Number(customRateInput) : null,
      customOpticalForfaitMad: customOpticalInput.trim() !== '' ? Number(customOpticalInput) : null,
      customOpticalWindowMonths:
        customOpticalWindowInput.trim() !== '' ? Number(customOpticalWindowInput) : null,
      customDentalAnnualCapMad: customDentalInput.trim() !== '' ? Number(customDentalInput) : null,
      customFilingDeadlineDays:
        customFilingDaysInput.trim() !== '' ? Number(customFilingDaysInput) : null,
    };
    onChangeReimbursementOverride(null);
    await onChangeProfile(next);
    setShowCustomRates(false);
    setShowPlanPicker(false);
  };

  return (
    <div
      data-testid="medical-claim-section"
      className="space-y-3.5 rounded-xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/35 dark:bg-rose-950/20 p-4"
    >
      {/* Header Row: Active Moroccan Insurance Plan */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <div className="min-w-0">
            <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 block leading-tight">
              Medical &amp; Insurance Coverage
            </span>
            <span className="text-xs text-gray-600 dark:text-gray-400 block truncate">
              {activePreset.shortLabel}
              {profile.insurerName ? ` · ${profile.insurerName}` : ''}
              {profile.planId !== 'none'
                ? ` · Optical ${effectivePlan.opticalForfaitMad.toLocaleString()} MAD / ${formatOpticalWindowLabel(effectivePlan.opticalWindowMonths)}`
                : ''}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={disabled || savingProfile}
            data-testid="medical-open-full-config-btn"
            onClick={() => setConfigModalOpen(true)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:text-rose-700 dark:hover:text-rose-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Configure plan
          </button>
          <button
            type="button"
            disabled={disabled || savingProfile}
            data-testid="medical-change-plan-btn"
            onClick={() => setShowPlanPicker((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showPlanPicker ? 'Hide plans' : 'Switch preset'}
            {showPlanPicker ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Simple 1-Tap Moroccan Insurance Plan Selector */}
      {showPlanPicker && (
        <div
          data-testid="medical-plan-picker"
          className="space-y-2.5 pt-2 border-t border-rose-200/70 dark:border-rose-900/40"
        >
          <p className="text-xs text-gray-600 dark:text-gray-400">
            Pick your Moroccan health plan once — TrueSpend remembers it for every medical entry and budget:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {MOROCCAN_INSURANCE_PRESET_LIST.map((preset) => {
              const isActive = profile.planId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={disabled || savingProfile}
                  data-testid={`medical-preset-${preset.id}`}
                  onClick={() => handleSelectPreset(preset.id)}
                  className={`text-left rounded-lg border px-2.5 py-2 transition-colors cursor-pointer ${
                    isActive
                      ? 'border-rose-500 bg-white dark:bg-gray-900 text-gray-900 dark:text-white'
                      : 'border-gray-200 dark:border-gray-800 bg-white/70 dark:bg-gray-900/60 text-gray-700 dark:text-gray-300 hover:border-rose-300 dark:hover:border-rose-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">{preset.shortLabel}</span>
                    {isActive && (
                      <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 leading-snug">
                    {preset.description}
                  </p>
                </button>
              );
            })}
          </div>

          {profile.planId !== 'none' && (
            <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={() => setShowCustomRates((v) => !v)}
                className="text-[11px] font-medium text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 underline cursor-pointer"
              >
                {showCustomRates ? 'Hide quick overrides' : 'Quick edit: insurer name, optical cap & renewal months'}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setConfigModalOpen(true)}
                className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
              >
                Open full Tableau des garanties →
              </button>
              {showCustomRates && (
                <div className="w-full mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-rose-200/50 dark:border-rose-900/40">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-gray-600 dark:text-gray-400">
                      Insurer / Mutuelle Name
                    </label>
                    <Input
                      disabled={disabled}
                      value={customInsurerInput}
                      onChange={(e) => setCustomInsurerInput(e.target.value)}
                      placeholder={activePreset.insurerDefaultName}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-gray-600 dark:text-gray-400">
                      Default Rate Override (%)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      disabled={disabled}
                      value={customRateInput}
                      onChange={(e) => setCustomRateInput(e.target.value)}
                      placeholder="Leave blank for preset"
                      className="h-8 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-gray-600 dark:text-gray-400">
                      Optical Forfait Cap (MAD)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      disabled={disabled}
                      value={customOpticalInput}
                      onChange={(e) => setCustomOpticalInput(e.target.value)}
                      placeholder={`${activePreset.opticalForfait24MoMad} MAD`}
                      className="h-8 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-gray-600 dark:text-gray-400">
                      Optical Renewal (Months)
                    </label>
                    <div className="flex items-center gap-1">
                      <Input
                        type="number"
                        min="1"
                        max="60"
                        disabled={disabled}
                        value={customOpticalWindowInput}
                        onChange={(e) => setCustomOpticalWindowInput(e.target.value)}
                        placeholder={`${activePreset.opticalWindowMonths} mo`}
                        className="h-8 text-xs font-mono tabular-nums flex-1"
                      />
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => setCustomOpticalWindowInput('12')}
                        className="h-8 px-2 rounded-md border border-gray-200 dark:border-gray-700 text-[11px] font-medium text-gray-700 dark:text-gray-300 hover:border-rose-400 cursor-pointer"
                      >
                        12m
                      </button>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => setCustomOpticalWindowInput('24')}
                        className="h-8 px-2 rounded-md border border-gray-200 dark:border-gray-700 text-[11px] font-medium text-gray-700 dark:text-gray-300 hover:border-rose-400 cursor-pointer"
                      >
                        24m
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-gray-600 dark:text-gray-400">
                      Dental Annual Cap (MAD)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      disabled={disabled}
                      value={customDentalInput}
                      onChange={(e) => setCustomDentalInput(e.target.value)}
                      placeholder={activePreset.dentalAnnualCapMad ? `${activePreset.dentalAnnualCapMad} MAD` : 'No cap'}
                      className="h-8 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-gray-600 dark:text-gray-400">
                      Filing Deadline (Days)
                    </label>
                    <Input
                      type="number"
                      min="15"
                      max="365"
                      disabled={disabled}
                      value={customFilingDaysInput}
                      onChange={(e) => setCustomFilingDaysInput(e.target.value)}
                      placeholder={`${activePreset.filingDeadlineDays} days`}
                      className="h-8 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2 flex justify-end pt-1">
                    <button
                      type="button"
                      disabled={disabled || savingProfile}
                      onClick={handleSaveCustomOverrides}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer"
                    >
                      Save Plan Overrides
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Care Type Selector */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-gray-700 dark:text-gray-300">
          Type of Medical Care
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {MEDICAL_CARE_TYPE_OPTIONS.map((opt) => {
            const selected = careType === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                data-testid={`medical-care-${opt.id}`}
                onClick={() => {
                  onChangeCareType(opt.id);
                  onChangeReimbursementOverride(null);
                  if (opt.id === 'wellness_non_covered') {
                    onChangeSettlementMode('no_claim');
                  } else if (settlementMode === 'no_claim' && profile.planId !== 'none') {
                    onChangeSettlementMode('advance_claim');
                  }
                }}
                className={`px-2.5 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                  selected
                    ? 'border-rose-500 bg-white dark:bg-gray-900 text-rose-700 dark:text-rose-300 font-semibold'
                    : 'border-gray-200/80 dark:border-gray-800 bg-white/70 dark:bg-gray-900/50 text-gray-700 dark:text-gray-300 hover:border-gray-300 dark:hover:border-gray-700'
                }`}
              >
                <span className="text-xs block truncate">{opt.shortLabel}</span>
                <span className="text-[10px] font-normal text-gray-500 dark:text-gray-400 block truncate">
                  {opt.frHint}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Pharmacy Medicine Tier (only shown for Pharmacy) */}
      {careType === 'pharmacy' && profile.planId !== 'none' && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-gray-700 dark:text-gray-300">
              Medicine Reimbursement Tier
            </label>
            <span className="text-[10px] text-gray-500 dark:text-gray-400">
              0% = non-reimbursed / hors-liste ANAM
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-lg bg-white/80 dark:bg-gray-900/70 border border-gray-200/80 dark:border-gray-800">
            {(
              [
                {
                  id: 'standard',
                  label: `Standard (${Math.round(effectivePlan.rates.pharmacy_standard * 100)}%)`,
                },
                {
                  id: 'generic',
                  label: `Generic (${Math.round(effectivePlan.rates.pharmacy_generic * 100)}%)`,
                },
                {
                  id: 'ald',
                  label: `ALD (${Math.round(effectivePlan.rates.pharmacy_ald * 100)}%)`,
                },
                {
                  id: 'otc',
                  label: 'Not Covered (0%)',
                },
              ] as const
            ).map((tier) => (
              <button
                key={tier.id}
                type="button"
                disabled={disabled}
                data-testid={`medical-tier-${tier.id}`}
                title={
                  tier.id === 'otc'
                    ? 'Non-reimbursable / hors-liste ANAM / OTC / parapharmacy medicine (0% coverage)'
                    : undefined
                }
                onClick={() => {
                  onChangeMedicineTier(tier.id);
                  onChangeReimbursementOverride(null);
                  if (tier.id === 'otc') {
                    onChangeNonReimbursableAmount('');
                    onChangeSettlementMode('no_claim');
                  } else if (settlementMode === 'no_claim') {
                    onChangeSettlementMode('advance_claim');
                  }
                }}
                className={`px-2 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  medicineTier === tier.id
                    ? 'bg-rose-600 text-white'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                }`}
              >
                {tier.label}
              </button>
            ))}
          </div>
          {medicineTier !== 'otc' && settlementMode === 'advance_claim' && (
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Mixed receipt (some medicines reimbursed, others not)? Enter the non-covered portion below so only covered medicines are claimed.
            </p>
          )}
        </div>
      )}

      {/* Settlement Mode Controls (Claim vs Tiers Payant vs No Claim) */}
      {canClaim && (
        <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-gray-700 dark:text-gray-300">
            <input
              type="radio"
              name="medical-settlement-mode"
              disabled={disabled}
              checked={settlementMode === 'advance_claim'}
              onChange={() => {
                onChangeSettlementMode('advance_claim');
                onChangeReimbursementOverride(null);
              }}
              className="text-rose-600 focus:ring-rose-500"
            />
            <span>File claim ({insurerName})</span>
          </label>
          {selectedCareOption?.supportsTiersPayant && (
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-gray-700 dark:text-gray-300">
              <input
                type="radio"
                name="medical-settlement-mode"
                disabled={disabled}
                checked={settlementMode === 'tiers_payant'}
                onChange={() => {
                  onChangeSettlementMode('tiers_payant');
                  onChangeReimbursementOverride(null);
                }}
                className="text-rose-600 focus:ring-rose-500"
              />
              <span>Tiers Payant (paid co-pay only)</span>
            </label>
          )}
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-gray-700 dark:text-gray-300">
            <input
              type="radio"
              name="medical-settlement-mode"
              disabled={disabled}
              checked={settlementMode === 'no_claim'}
              onChange={() => {
                onChangeSettlementMode('no_claim');
                onChangeReimbursementOverride(null);
              }}
              className="text-rose-600 focus:ring-rose-500"
            />
            <span>No claim</span>
          </label>
        </div>
      )}

      {/* Cap Warning (Optical Forfait / Dental Annual Cap) */}
      {estimate.capWarning && settlementMode === 'advance_claim' && (
        <div className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{estimate.capWarning}</span>
        </div>
      )}

      {/* Live Financial Impact Breakdown */}
      <div className="pt-2.5 border-t border-rose-200/70 dark:border-rose-900/40 space-y-2 text-xs">
        <div className="flex items-center justify-between text-gray-600 dark:text-gray-400">
          <span>Cash paid from wallet now</span>
          <span className="font-mono tabular-nums font-semibold text-gray-900 dark:text-gray-100">
            {amountPaid.toFixed(2)} MAD
          </span>
        </div>

        {canClaim && settlementMode === 'advance_claim' && (
          <>
            {/* Uncertain Coverage Toggle (Check Coverage When Settling Reimbursement) */}
            <label className="flex items-start gap-2 rounded-lg border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/45 dark:bg-amber-950/20 px-2.5 py-2 cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={disabled}
                data-testid="medical-verify-at-settlement-checkbox"
                checked={coveragePendingVerification}
                onChange={(e) => onChangeCoveragePendingVerification(e.target.checked)}
                className="mt-0.5 rounded border-amber-400 text-rose-600 focus:ring-rose-500"
              />
              <span className="text-[11px] text-amber-900 dark:text-amber-200 leading-snug">
                <strong className="font-semibold">Not sure yet which medicines are covered</strong> — flag to verify &amp; reconcile when {insurerName} settles (full, partial, or 0 MAD not covered).
              </span>
            </label>

            {/* Mixed Receipt: Non-Reimbursed / Non-Covered Portion (0%) */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-gray-700 dark:text-gray-300 font-medium block">
                  {careType === 'pharmacy'
                    ? 'Non-reimbursed meds on receipt (0%)'
                    : 'Non-covered / excluded items (0%)'}
                </span>
                <span className="text-[11px] text-gray-500 dark:text-gray-400 block">
                  {estimate.nonReimbursableAmountMad > 0
                    ? `Excluded from claim · Covered base: ${estimate.coveredBaseMad.toFixed(2)} MAD`
                    : 'Optional — leave 0 if everything on this bill is reimbursable'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max={amountPaid > 0 ? amountPaid : undefined}
                  disabled={disabled}
                  data-testid="medical-non-reimbursable-input"
                  aria-label="Non-reimbursed portion in MAD"
                  placeholder="0.00"
                  value={nonReimbursableAmountInput}
                  onChange={(e) => {
                    onChangeNonReimbursableAmount(e.target.value);
                    onChangeReimbursementOverride(null);
                  }}
                  className="w-28 h-8 text-xs font-mono tabular-nums text-right"
                />
                <span className="text-[11px] font-mono text-gray-500">MAD</span>
              </div>
            </div>

            {estimate.coveredBaseMad > 0 ? (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium block">
                    Expected {insurerName} reimbursement
                  </span>
                  {reimbursementOverride !== null && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onChangeReimbursementOverride(null)}
                      className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset to estimate ({estimate.expectedReimbursementMad.toFixed(2)} MAD)
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    max={estimate.coveredBaseMad > 0 ? estimate.coveredBaseMad : undefined}
                    disabled={disabled}
                    data-testid="medical-expected-reimbursement-input"
                    aria-label="Expected insurance reimbursement in MAD"
                    value={
                      reimbursementOverride !== null
                        ? reimbursementOverride
                        : estimate.expectedReimbursementMad > 0
                          ? estimate.expectedReimbursementMad.toFixed(2)
                          : '0'
                    }
                    onChange={(e) => onChangeReimbursementOverride(e.target.value)}
                    className="w-28 h-8 text-xs font-mono tabular-nums text-right"
                  />
                  <span className="text-[11px] font-mono text-gray-500">MAD</span>
                </div>
              </div>
            ) : amountPaid > 0 ? (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                100% of this receipt is marked non-reimbursed — no insurance receivable will be created.
              </div>
            ) : null}
          </>
        )}

        <div className="pt-2 border-t border-gray-200/80 dark:border-gray-800 space-y-0.5">
          <div className="flex items-center justify-between font-semibold">
            <span className="text-gray-900 dark:text-gray-100">
              Your true net cost (counted in Health budget)
            </span>
            <span
              data-testid="medical-net-cost-value"
              className="font-mono tabular-nums text-sm text-rose-700 dark:text-rose-300"
            >
              {effectiveNetCost.toFixed(2)} MAD
            </span>
          </div>
          {estimate.nonReimbursableAmountMad > 0 && estimate.coveredBaseMad > 0 && (
            <p className="text-[11px] text-gray-500 dark:text-gray-400 text-right font-mono tabular-nums">
              {estimate.nonReimbursableAmountMad.toFixed(2)} non-covered + {coveredCopayMad.toFixed(2)} co-pay
            </p>
          )}
        </div>

        <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-relaxed">
          {estimate.calculationBasis}
        </p>

        {estimate.dossierDeadlineDate && effectiveReimbursable > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-gray-600 dark:text-gray-400">
            <CalendarClock className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>
              Morocco {estimate.filingDeadlineDays}-day dossier deadline:{' '}
              <strong className="font-mono tabular-nums text-gray-800 dark:text-gray-200">
                {estimate.dossierDeadlineDate}
              </strong>{' '}
              (tracked automatically as an Insurance Receivable)
            </span>
          </div>
        )}
      </div>

      <MedicalPlanConfigModal
        open={configModalOpen}
        onClose={() => setConfigModalOpen(false)}
        profile={profile}
        saving={savingProfile}
        onSave={async (next) => {
          onChangeReimbursementOverride(null);
          await onChangeProfile(next);
          setShowPlanPicker(false);
          setShowCustomRates(false);
        }}
      />
    </div>
  );
}
