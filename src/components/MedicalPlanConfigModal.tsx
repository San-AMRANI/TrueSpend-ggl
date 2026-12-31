import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Info, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import {
  MEDICAL_GUARANTEE_ROWS,
  MEDICAL_RATE_KEYS,
  MOROCCAN_INSURANCE_PRESETS,
  MOROCCAN_INSURANCE_PRESET_LIST,
  formatOpticalWindowLabel,
  resolveEffectiveMedicalPlan,
  sanitizeMedicalInsuranceProfile,
  type MedicalInsurancePlanId,
  type MedicalInsuranceProfile,
  type MedicalRateKey,
} from '../lib/medicalInsurance';

interface MedicalPlanConfigModalProps {
  open: boolean;
  onClose: () => void;
  profile: MedicalInsuranceProfile;
  saving?: boolean;
  onSave: (next: MedicalInsuranceProfile) => Promise<void> | void;
}

type ModalTab = 'plan' | 'guarantees';

function formatOptionalNumber(val: number | null | undefined): string {
  return val !== null && val !== undefined && Number.isFinite(val) ? String(val) : '';
}

export function MedicalPlanConfigModal({
  open,
  onClose,
  profile,
  saving = false,
  onSave,
}: MedicalPlanConfigModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('plan');
  const [planId, setPlanId] = useState<MedicalInsurancePlanId>(profile.planId);
  const [insurerName, setInsurerName] = useState<string>(profile.insurerName || '');
  const [customCoveragePct, setCustomCoveragePct] = useState<string>(
    formatOptionalNumber(profile.customCoveragePct)
  );
  const [customOpticalForfaitMad, setCustomOpticalForfaitMad] = useState<string>(
    formatOptionalNumber(profile.customOpticalForfaitMad)
  );
  const [customOpticalWindowMonths, setCustomOpticalWindowMonths] = useState<string>(
    formatOptionalNumber(profile.customOpticalWindowMonths)
  );
  const [customDentalAnnualCapMad, setCustomDentalAnnualCapMad] = useState<string>(
    formatOptionalNumber(profile.customDentalAnnualCapMad)
  );
  const [customMaternityForfaitMad, setCustomMaternityForfaitMad] = useState<string>(
    formatOptionalNumber(profile.customMaternityForfaitMad)
  );
  const [customAnnualGlobalCapMad, setCustomAnnualGlobalCapMad] = useState<string>(
    formatOptionalNumber(profile.customAnnualGlobalCapMad)
  );
  const [customFilingDeadlineDays, setCustomFilingDeadlineDays] = useState<string>(
    formatOptionalNumber(profile.customFilingDeadlineDays)
  );
  const [careRateInputs, setCareRateInputs] = useState<Partial<Record<MedicalRateKey, string>>>({});

  // Sync draft form when modal opens or profile changes
  useEffect(() => {
    if (!open) return;
    setPlanId(profile.planId);
    setInsurerName(profile.insurerName || '');
    setCustomCoveragePct(formatOptionalNumber(profile.customCoveragePct));
    setCustomOpticalForfaitMad(formatOptionalNumber(profile.customOpticalForfaitMad));
    setCustomOpticalWindowMonths(formatOptionalNumber(profile.customOpticalWindowMonths));
    setCustomDentalAnnualCapMad(formatOptionalNumber(profile.customDentalAnnualCapMad));
    setCustomMaternityForfaitMad(formatOptionalNumber(profile.customMaternityForfaitMad));
    setCustomAnnualGlobalCapMad(formatOptionalNumber(profile.customAnnualGlobalCapMad));
    setCustomFilingDeadlineDays(formatOptionalNumber(profile.customFilingDeadlineDays));
    const initialRates: Partial<Record<MedicalRateKey, string>> = {};
    if (profile.customCareRates) {
      for (const key of MEDICAL_RATE_KEYS) {
        const val = profile.customCareRates[key];
        if (val !== undefined && val !== null) {
          initialRates[key] = String(val);
        }
      }
    }
    setCareRateInputs(initialRates);
  }, [open, profile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  const draftProfile = useMemo<MedicalInsuranceProfile>(() => {
    const parseNum = (raw: string): number | null => {
      if (!raw.trim()) return null;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    };
    const customCareRates: Partial<Record<MedicalRateKey, number>> = {};
    for (const key of MEDICAL_RATE_KEYS) {
      const raw = careRateInputs[key];
      if (raw && raw.trim() !== '') {
        const n = Number(raw);
        if (Number.isFinite(n)) {
          customCareRates[key] = n;
        }
      }
    }
    return sanitizeMedicalInsuranceProfile({
      planId,
      insurerName: insurerName.trim() || undefined,
      customCoveragePct: parseNum(customCoveragePct),
      customOpticalForfaitMad: parseNum(customOpticalForfaitMad),
      customOpticalWindowMonths: parseNum(customOpticalWindowMonths),
      customDentalAnnualCapMad: parseNum(customDentalAnnualCapMad),
      customMaternityForfaitMad: parseNum(customMaternityForfaitMad),
      customAnnualGlobalCapMad: parseNum(customAnnualGlobalCapMad),
      customFilingDeadlineDays: parseNum(customFilingDeadlineDays),
      customCareRates: Object.keys(customCareRates).length > 0 ? customCareRates : null,
    });
  }, [
    planId,
    insurerName,
    customCoveragePct,
    customOpticalForfaitMad,
    customOpticalWindowMonths,
    customDentalAnnualCapMad,
    customMaternityForfaitMad,
    customAnnualGlobalCapMad,
    customFilingDeadlineDays,
    careRateInputs,
  ]);

  const effectivePlan = useMemo(() => resolveEffectiveMedicalPlan(draftProfile), [draftProfile]);
  const preset = MOROCCAN_INSURANCE_PRESETS[planId] || MOROCCAN_INSURANCE_PRESETS.amo_mutuelle_standard;

  const handleSelectPreset = (nextId: MedicalInsurancePlanId) => {
    setPlanId(nextId);
    setInsurerName('');
    setCustomCoveragePct('');
    setCustomOpticalForfaitMad('');
    setCustomOpticalWindowMonths('');
    setCustomDentalAnnualCapMad('');
    setCustomMaternityForfaitMad('');
    setCustomAnnualGlobalCapMad('');
    setCustomFilingDeadlineDays('');
    setCareRateInputs({});
  };

  const handleResetOverrides = () => {
    setInsurerName('');
    setCustomCoveragePct('');
    setCustomOpticalForfaitMad('');
    setCustomOpticalWindowMonths('');
    setCustomDentalAnnualCapMad('');
    setCustomMaternityForfaitMad('');
    setCustomAnnualGlobalCapMad('');
    setCustomFilingDeadlineDays('');
    setCareRateInputs({});
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave(draftProfile);
    onClose();
  };

  if (!open || typeof document === 'undefined') return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="medical-plan-config-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        data-testid="medical-plan-config-modal"
        className="w-full sm:max-w-3xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-2xl overflow-hidden"
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="medical-plan-config-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <ShieldCheck className="h-4.5 w-4.5 text-rose-600 dark:text-rose-400 shrink-0" />
              Medical Insurance Plan &amp; Guarantees
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {effectivePlan.insurerName}
              {planId !== 'none' ? (
                <>
                  {' '}
                  · Optical{' '}
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {effectivePlan.opticalForfaitMad.toLocaleString()} MAD /{' '}
                    {formatOpticalWindowLabel(effectivePlan.opticalWindowMonths)}
                  </span>
                  {effectivePlan.dentalAnnualCapMad ? (
                    <>
                      {' '}
                      · Dental{' '}
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {effectivePlan.dentalAnnualCapMad.toLocaleString()} MAD/yr
                      </span>
                    </>
                  ) : null}
                  {' '}
                  · Filing{' '}
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {effectivePlan.filingDeadlineDays}d
                  </span>
                </>
              ) : (
                ' · Out-of-pocket mode'
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close medical plan settings"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-100 dark:border-slate-900 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
            <button
              type="button"
              data-testid="medical-config-tab-plan"
              onClick={() => setActiveTab('plan')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'plan'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Plan &amp; Ceilings
            </button>
            <button
              type="button"
              data-testid="medical-config-tab-guarantees"
              onClick={() => setActiveTab('guarantees')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'guarantees'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Reimbursement Table (Tableau des garanties)
            </button>
          </div>

          {effectivePlan.hasCustomizations && (
            <button
              type="button"
              onClick={handleResetOverrides}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset to preset defaults
            </button>
          )}
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {activeTab === 'plan' ? (
              <>
                {/* Preset Grid */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Choose a Moroccan Insurance Preset
                    </h3>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Selecting a preset loads its baseline rates &amp; caps
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {MOROCCAN_INSURANCE_PRESET_LIST.map((p) => {
                      const isSelected = planId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          data-testid={`modal-medical-preset-${p.id}`}
                          onClick={() => handleSelectPreset(p.id)}
                          className={`text-left rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-rose-600 dark:border-rose-500 bg-rose-50/40 dark:bg-rose-950/25'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {p.shortLabel}
                            </span>
                            {isSelected && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                                <Check className="h-3 w-3" /> Selected
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                            {p.description}
                          </p>
                          {p.id !== 'none' && (
                            <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 mt-1.5">
                              Optical {p.opticalForfait24MoMad.toLocaleString()} MAD / {p.opticalWindowMonths}m
                              {p.dentalAnnualCapMad
                                ? ` · Dental ${p.dentalAnnualCapMad.toLocaleString()} MAD/yr`
                                : ''}
                              {` · ${p.filingDeadlineDays}d filing`}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Ceilings & Renewal Periods */}
                {planId !== 'none' && (
                  <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Policy Ceilings, Renewal Windows &amp; Deadlines
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Match your exact employer policy or Sanlam tableau des garanties. Leave any field blank to use the preset default.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="med-cfg-insurer"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Insurer / Mutuelle Name
                        </label>
                        <Input
                          id="med-cfg-insurer"
                          data-testid="med-cfg-insurer"
                          value={insurerName}
                          onChange={(e) => setInsurerName(e.target.value)}
                          placeholder={preset.insurerDefaultName}
                          className="h-9 text-xs"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="med-cfg-global-rate"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Global Reimbursement Rate (%)
                        </label>
                        <Input
                          id="med-cfg-global-rate"
                          data-testid="med-cfg-global-rate"
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          value={customCoveragePct}
                          onChange={(e) => setCustomCoveragePct(e.target.value)}
                          placeholder={`Preset (${Math.round(preset.rates.consultation_specialist * 100)}%)`}
                          className="h-9 text-xs font-mono tabular-nums"
                        />
                      </div>

                      {/* Optical Forfait Amount */}
                      <div className="space-y-1">
                        <label
                          htmlFor="med-cfg-optical-cap"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Optical Forfait Cap (MAD)
                        </label>
                        <Input
                          id="med-cfg-optical-cap"
                          data-testid="med-cfg-optical-cap"
                          type="number"
                          min="0"
                          max="50000"
                          step="100"
                          value={customOpticalForfaitMad}
                          onChange={(e) => setCustomOpticalForfaitMad(e.target.value)}
                          placeholder={`${preset.opticalForfait24MoMad} MAD`}
                          className="h-9 text-xs font-mono tabular-nums"
                        />
                      </div>

                      {/* Optical Renewal Window */}
                      <div className="space-y-1">
                        <label
                          htmlFor="med-cfg-optical-window"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Optical Renewal Period (Months)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <Input
                            id="med-cfg-optical-window"
                            data-testid="med-cfg-optical-window"
                            type="number"
                            min="1"
                            max="60"
                            step="1"
                            value={customOpticalWindowMonths}
                            onChange={(e) => setCustomOpticalWindowMonths(e.target.value)}
                            placeholder={`${preset.opticalWindowMonths} mo`}
                            className="h-9 text-xs font-mono tabular-nums flex-1"
                          />
                          <button
                            type="button"
                            data-testid="med-cfg-optical-12m"
                            onClick={() => setCustomOpticalWindowMonths('12')}
                            className={`h-9 px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                              effectivePlan.opticalWindowMonths === 12
                                ? 'border-rose-600 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                            }`}
                          >
                            12m
                          </button>
                          <button
                            type="button"
                            data-testid="med-cfg-optical-24m"
                            onClick={() => setCustomOpticalWindowMonths('24')}
                            className={`h-9 px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                              effectivePlan.opticalWindowMonths === 24
                                ? 'border-rose-600 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                            }`}
                          >
                            24m
                          </button>
                        </div>
                      </div>

                      {/* Dental Annual Cap */}
                      <div className="space-y-1">
                        <label
                          htmlFor="med-cfg-dental-cap"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Dental Annual Cap (MAD / year)
                        </label>
                        <Input
                          id="med-cfg-dental-cap"
                          data-testid="med-cfg-dental-cap"
                          type="number"
                          min="0"
                          max="100000"
                          step="100"
                          value={customDentalAnnualCapMad}
                          onChange={(e) => setCustomDentalAnnualCapMad(e.target.value)}
                          placeholder={
                            preset.dentalAnnualCapMad
                              ? `${preset.dentalAnnualCapMad.toLocaleString()} MAD`
                              : 'Unlimited'
                          }
                          className="h-9 text-xs font-mono tabular-nums"
                        />
                      </div>

                      {/* Filing Deadline Days */}
                      <div className="space-y-1">
                        <label
                          htmlFor="med-cfg-filing-days"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Dossier Filing Deadline (Days)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <Input
                            id="med-cfg-filing-days"
                            data-testid="med-cfg-filing-days"
                            type="number"
                            min="15"
                            max="365"
                            step="1"
                            value={customFilingDeadlineDays}
                            onChange={(e) => setCustomFilingDeadlineDays(e.target.value)}
                            placeholder={`${preset.filingDeadlineDays} days`}
                            className="h-9 text-xs font-mono tabular-nums flex-1"
                          />
                          <button
                            type="button"
                            onClick={() => setCustomFilingDeadlineDays('60')}
                            className={`h-9 px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                              effectivePlan.filingDeadlineDays === 60
                                ? 'border-rose-600 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                            }`}
                          >
                            60d
                          </button>
                          <button
                            type="button"
                            onClick={() => setCustomFilingDeadlineDays('90')}
                            className={`h-9 px-2.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                              effectivePlan.filingDeadlineDays === 90
                                ? 'border-rose-600 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                            }`}
                          >
                            90d
                          </button>
                        </div>
                      </div>

                      {/* Maternity Forfait */}
                      <div className="space-y-1">
                        <label
                          htmlFor="med-cfg-maternity-cap"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Maternity Normal Delivery Forfait (MAD)
                        </label>
                        <Input
                          id="med-cfg-maternity-cap"
                          data-testid="med-cfg-maternity-cap"
                          type="number"
                          min="0"
                          max="100000"
                          step="100"
                          value={customMaternityForfaitMad}
                          onChange={(e) => setCustomMaternityForfaitMad(e.target.value)}
                          placeholder={
                            preset.maternityForfaitMad
                              ? `${preset.maternityForfaitMad.toLocaleString()} MAD`
                              : 'Rate only'
                          }
                          className="h-9 text-xs font-mono tabular-nums"
                        />
                      </div>

                      {/* Annual Global Policy Ceiling */}
                      <div className="space-y-1">
                        <label
                          htmlFor="med-cfg-global-cap"
                          className="text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Annual Global Ceiling (MAD)
                        </label>
                        <Input
                          id="med-cfg-global-cap"
                          data-testid="med-cfg-global-cap"
                          type="number"
                          min="0"
                          max="10000000"
                          step="10000"
                          value={customAnnualGlobalCapMad}
                          onChange={(e) => setCustomAnnualGlobalCapMad(e.target.value)}
                          placeholder={
                            preset.annualGlobalCapMad
                              ? `${preset.annualGlobalCapMad.toLocaleString()} MAD`
                              : 'Unlimited / TNR'
                          }
                          className="h-9 text-xs font-mono tabular-nums"
                        />
                      </div>
                    </div>

                    {/* Policy Reference Highlights */}
                    {preset.policyHighlights.length > 0 && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                          <Info className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                          Key {preset.shortLabel} Conditions &amp; Rules
                        </div>
                        <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400 list-disc pl-4">
                          {preset.policyHighlights.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              /* Guarantees & Per-Care Rate Table */
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Per-Care Reimbursement Rates ({effectivePlan.insurerName})
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Customize individual reimbursement percentages to mirror your exact contract table. Leave blank to inherit the plan rate.
                    </p>
                  </div>
                </div>

                {planId === 'none' ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center border border-slate-200 dark:border-slate-800 rounded-xl">
                    Select an active insurance plan in the Plan &amp; Ceilings tab to configure per-care rates.
                  </p>
                ) : (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                            <th className="py-2.5 px-3">Care Category</th>
                            <th className="py-2.5 px-3 w-28 text-right">Rate (%)</th>
                            <th className="py-2.5 px-3">Ceiling &amp; Dossier Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                          {MEDICAL_GUARANTEE_ROWS.map((row) => {
                            const effectivePct = Math.round(effectivePlan.rates[row.rateKey] * 100);
                            const inputVal = careRateInputs[row.rateKey] ?? '';
                            let ceilingNote = row.requirements;
                            if (row.rateKey === 'optical') {
                              ceilingNote = `Max ${effectivePlan.opticalForfaitMad.toLocaleString()} MAD / ${formatOpticalWindowLabel(effectivePlan.opticalWindowMonths)}. ${row.requirements}`;
                            } else if (row.rateKey === 'dental' && effectivePlan.dentalAnnualCapMad) {
                              ceilingNote = `Max ${effectivePlan.dentalAnnualCapMad.toLocaleString()} MAD / year. ${row.requirements}`;
                            } else if (row.rateKey === 'maternity' && effectivePlan.maternityForfaitMad) {
                              ceilingNote = `Normal delivery forfait ${effectivePlan.maternityForfaitMad.toLocaleString()} MAD. ${row.requirements}`;
                            }

                            return (
                              <tr
                                key={row.rateKey}
                                className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors"
                              >
                                <td className="py-2.5 px-3 align-top">
                                  <span className="font-medium text-slate-900 dark:text-slate-100 block">
                                    {row.label}
                                  </span>
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                                    {row.frLabel}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 align-top text-right">
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <Input
                                      type="number"
                                      min="0"
                                      max="100"
                                      step="1"
                                      aria-label={`${row.label} reimbursement percentage`}
                                      data-testid={`med-rate-${row.rateKey}`}
                                      value={inputVal}
                                      onChange={(e) =>
                                        setCareRateInputs((prev) => ({
                                          ...prev,
                                          [row.rateKey]: e.target.value,
                                        }))
                                      }
                                      placeholder={String(effectivePct)}
                                      className="w-16 h-8 text-xs font-mono tabular-nums text-right"
                                    />
                                    <span className="text-[11px] font-mono text-slate-500">%</span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-top text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                                  {ceilingNote}
                                </td>
                              </tr>
                            );
                          })}
                          <tr className="bg-slate-50/60 dark:bg-slate-900/50">
                            <td className="py-2.5 px-3 align-top">
                              <span className="font-medium text-slate-900 dark:text-slate-100 block">
                                Non-Reimbursable Medicines &amp; Parapharmacy
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                                Hors-liste ANAM / OTC / Compléments
                              </span>
                            </td>
                            <td className="py-2.5 px-3 align-top text-right">
                              <span className="inline-flex items-center justify-end font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                                0%
                              </span>
                            </td>
                            <td className="py-2.5 px-3 align-top text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                              Always counted 100% out-of-pocket. Select &ldquo;Not Covered (0%)&rdquo; for full non-reimbursed bills, or enter the non-covered portion directly on mixed pharmacy receipts.
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Synced across Budgets, Transactions &amp; SPEX
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={onClose}
                className="h-9 text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={saving}
                data-testid="med-cfg-save-btn"
                className="h-9 text-xs bg-rose-600 hover:bg-rose-700 text-white"
              >
                {saving ? 'Saving…' : 'Save Insurance Plan'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
