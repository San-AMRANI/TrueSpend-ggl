import React, { useMemo, useState } from 'react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import {
  MOROCCAN_INSURANCE_PRESETS,
  MOROCCAN_INSURANCE_PRESET_LIST,
  computeMedicalCapUsage,
  formatOpticalWindowLabel,
  getInsurerDisplayName,
  resolveEffectiveMedicalPlan,
  summarizeMedicalPeriod,
  type MedicalInsurancePlanId,
  type MedicalInsuranceProfile,
} from '../../lib/medicalInsurance';
import { MedicalPlanConfigModal } from '../MedicalPlanConfigModal';
import type { Payroll, Transaction } from '../../types';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  ExternalLink,
  HeartPulse,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';

interface MedicalBudgetHubCardProps {
  transactions: Transaction[];
  payrolls: Payroll[];
  wallets: Array<{ id: string; name: string; type?: string; isMain?: boolean }>;
  year: number;
  month: number;
  currentHealthBudgetMad: number;
  monthlyIncomeBaselineMad: number;
  profile: MedicalInsuranceProfile;
  savingProfile?: boolean;
  onChangeProfile: (next: MedicalInsuranceProfile) => Promise<void> | void;
  onSaveHealthBudget: (amount: number) => Promise<void> | void;
  onMarkClaimSubmitted: (transactionId: string) => Promise<void> | void;
  onMarkClaimRejected: (transactionId: string) => Promise<void> | void;
  onReceiveReimbursement: (payload: {
    transactionId: string;
    debtId: string;
    amount: number;
    walletId: string;
    closeClaim?: boolean;
  }) => Promise<void> | void;
  onViewDebts?: () => void;
}

export function MedicalBudgetHubCard({
  transactions,
  payrolls,
  wallets,
  year,
  month,
  currentHealthBudgetMad,
  monthlyIncomeBaselineMad,
  profile,
  savingProfile = false,
  onChangeProfile,
  onSaveHealthBudget,
  onMarkClaimSubmitted,
  onMarkClaimRejected,
  onReceiveReimbursement,
  onViewDebts,
}: MedicalBudgetHubCardProps) {
  const [busyTxId, setBusyTxId] = useState<string | null>(null);
  const [reimbursingTxId, setReimbursingTxId] = useState<string | null>(null);
  const [reimburseOutcome, setReimburseOutcome] = useState<'covered' | 'partial' | 'not_covered'>('covered');
  const [actualAmountInput, setActualAmountInput] = useState('');
  const [closeClaimOnPartial, setCloseClaimOnPartial] = useState(true);
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [targetWalletId, setTargetWalletId] = useState<string>(() => {
    const main = wallets.find((w) => w.isMain) || wallets.find((w) => w.type === 'Bank') || wallets[0];
    return main?.id || '';
  });
  const [savingBudget, setSavingBudget] = useState(false);

  const effectivePlan = useMemo(() => resolveEffectiveMedicalPlan(profile), [profile]);
  const preset = effectivePlan.preset;
  const insurerName = getInsurerDisplayName(profile);

  const summary = useMemo(
    () => summarizeMedicalPeriod({ transactions, year, month, payrolls }),
    [transactions, year, month, payrolls]
  );

  const capUsage = useMemo(
    () => computeMedicalCapUsage({ transactions, profile }),
    [transactions, profile]
  );

  const recommendedNetHealthCap = useMemo(() => {
    if (monthlyIncomeBaselineMad <= 0) return 0;
    const raw = monthlyIncomeBaselineMad * preset.recommendedBudgetIncomePct;
    return Math.max(150, Math.round(raw / 50) * 50);
  }, [monthlyIncomeBaselineMad, preset.recommendedBudgetIncomePct]);

  const handlePlanChange = async (nextId: MedicalInsurancePlanId) => {
    await onChangeProfile({
      planId: nextId,
      insurerName: undefined,
      customCoveragePct: null,
      customOpticalForfaitMad: null,
      customOpticalWindowMonths: null,
      customDentalAnnualCapMad: null,
      customMaternityForfaitMad: null,
      customAnnualGlobalCapMad: null,
      customFilingDeadlineDays: null,
      customCareRates: null,
    });
  };

  const handleConfirmReimbursement = async (transactionId: string, debtId: string) => {
    const amt = reimburseOutcome === 'not_covered' ? 0 : Number.parseFloat(actualAmountInput);
    const effectiveClose = reimburseOutcome === 'not_covered' ? true : closeClaimOnPartial;
    if (!Number.isFinite(amt) || amt < 0) return;
    if (amt <= 0 && !effectiveClose) return;

    const resolvedWallet =
      targetWalletId ||
      wallets.find((w) => w.isMain)?.id ||
      wallets.find((w) => w.type === 'Bank')?.id ||
      wallets[0]?.id ||
      '';
    if (amt > 0 && !resolvedWallet) return;

    setBusyTxId(transactionId);
    try {
      await onReceiveReimbursement({
        transactionId,
        debtId,
        amount: amt,
        walletId: resolvedWallet,
        closeClaim: effectiveClose,
      });
      setReimbursingTxId(null);
      setReimburseOutcome('covered');
      setActualAmountInput('');
      setCloseClaimOnPartial(true);
    } finally {
      setBusyTxId(null);
    }
  };

  const handleApplyRecommendedBudget = async () => {
    if (recommendedNetHealthCap <= 0) return;
    setSavingBudget(true);
    try {
      await onSaveHealthBudget(recommendedNetHealthCap);
    } finally {
      setSavingBudget(false);
    }
  };

  const opticalPct =
    capUsage.opticalCapInWindowMad > 0
      ? Math.min(100, (capUsage.opticalUsedInWindowMad / capUsage.opticalCapInWindowMad) * 100)
      : 0;
  const dentalPct =
    capUsage.dentalCapYearMad && capUsage.dentalCapYearMad > 0
      ? Math.min(100, (capUsage.dentalUsedYearMad / capUsage.dentalCapYearMad) * 100)
      : 0;

  return (
    <div
      data-testid="medical-budget-hub-card"
      className="rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 flex flex-col justify-between gap-3.5"
    >
      <div className="space-y-3">
        {/* Header + 1-Tap Plan Switcher & Full Configurator */}
        <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-1.5">
              <HeartPulse className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
              Medical Insurance &amp; Claims
            </h4>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {insurerName}
              {profile.planId !== 'none'
                ? ` · ${Math.round(effectivePlan.rates.consultation_specialist * 100)}% care · ${effectivePlan.filingDeadlineDays}d filing`
                : ' · Budgets count 100% out-of-pocket'}
            </p>
          </div>
          <div className="shrink-0 w-full sm:w-auto flex items-center gap-1.5">
            <label htmlFor="budgets-medical-plan-select" className="sr-only">
              Moroccan Medical Insurance Plan
            </label>
            <Select
              id="budgets-medical-plan-select"
              data-testid="budgets-medical-plan-select"
              disabled={savingProfile}
              value={profile.planId}
              onChange={(e) => handlePlanChange(e.target.value as MedicalInsurancePlanId)}
              className="h-8 text-xs flex-1 sm:w-[152px]"
            >
              {MOROCCAN_INSURANCE_PRESET_LIST.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.shortLabel}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={savingProfile}
              data-testid="budgets-configure-medical-plan-btn"
              onClick={() => setConfigModalOpen(true)}
              title="Customize optical forfait, renewal months, dental caps, and per-care rates"
              className="h-8 px-2.5 text-xs whitespace-nowrap shrink-0 gap-1"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
              <span>Configure</span>
            </Button>
          </div>
        </div>

        {/* Cycle 3-Metric Strip (Gross Fronted · Insurance Reimbursable · True Net Out-of-Pocket) */}
        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-gray-100 dark:border-gray-800">
          <div>
            <span className="text-[11px] text-gray-500 dark:text-gray-400 block">
              Fronted (Gross)
            </span>
            <span
              data-testid="medical-hub-gross"
              className="text-sm font-bold font-mono tabular-nums text-gray-900 dark:text-gray-100"
            >
              {summary.grossPaidMad.toFixed(0)} MAD
            </span>
          </div>
          <div>
            <span className="text-[11px] text-gray-500 dark:text-gray-400 block">
              Reimbursable
            </span>
            <span
              data-testid="medical-hub-reimbursable"
              className="text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400"
            >
              {summary.totalReimbursableMad.toFixed(0)} MAD
            </span>
            {summary.pendingReimbursementMad > 0 && (
              <span className="text-[10px] font-mono tabular-nums text-amber-600 dark:text-amber-400 block">
                {summary.pendingReimbursementMad.toFixed(0)} pending
              </span>
            )}
          </div>
          <div>
            <span className="text-[11px] text-gray-500 dark:text-gray-400 block">
              Net Out-of-Pocket
            </span>
            <span
              data-testid="medical-hub-net"
              className="text-sm font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400"
            >
              {summary.netOutOfPocketMad.toFixed(0)} MAD
            </span>
            {currentHealthBudgetMad > 0 && (
              <span className="text-[10px] font-mono tabular-nums text-gray-500 block">
                of {currentHealthBudgetMad.toFixed(0)} cap
              </span>
            )}
            {summary.nonReimbursableMad > 0 && (
              <span
                data-testid="medical-hub-non-reimbursable"
                className="text-[10px] font-mono tabular-nums text-rose-600/80 dark:text-rose-400/80 block"
              >
                incl. {summary.nonReimbursableMad.toFixed(0)} non-cov.
              </span>
            )}
          </div>
        </div>

        {/* Annual Dental Cap & Dynamic Optical Forfait Bars (when plan is active) */}
        {profile.planId !== 'none' && (capUsage.opticalCapInWindowMad > 0 || capUsage.dentalCapYearMad) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2.5 border-t border-gray-100 dark:border-gray-800 text-[11px]">
            {capUsage.opticalCapInWindowMad > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-gray-600 dark:text-gray-400 font-medium">
                    Optical ({formatOpticalWindowLabel(capUsage.opticalWindowMonths)})
                  </span>
                  <span className="font-mono tabular-nums text-gray-800 dark:text-gray-200">
                    {capUsage.opticalUsedInWindowMad.toFixed(0)} / {capUsage.opticalCapInWindowMad.toFixed(0)} MAD
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${opticalPct >= 90 ? 'bg-amber-500' : 'bg-rose-500'}`}
                    style={{ width: `${opticalPct}%` }}
                  />
                </div>
              </div>
            )}
            {capUsage.dentalCapYearMad && capUsage.dentalCapYearMad > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-gray-600 dark:text-gray-400 font-medium">Dental (Annual)</span>
                  <span className="font-mono tabular-nums text-gray-800 dark:text-gray-200">
                    {capUsage.dentalUsedYearMad.toFixed(0)} / {capUsage.dentalCapYearMad.toFixed(0)} MAD
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${dentalPct >= 90 ? 'bg-amber-500' : 'bg-sky-500'}`}
                    style={{ width: `${dentalPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Pending Dossiers List (Morocco 60-day filing tracking) */}
        {summary.pendingClaims.length > 0 ? (
          <div className="space-y-2 pt-2.5 border-t border-gray-100 dark:border-gray-800">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                <CalendarClock className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                Pending Dossiers ({summary.pendingClaims.length})
              </span>
              {summary.expiringSoonCount > 0 && (
                <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  {summary.expiringSoonCount} due soon
                </span>
              )}
            </div>

            <div className="divide-y divide-gray-100 dark:divide-gray-800">
              {summary.pendingClaims.slice(0, 4).map((claim) => {
                const isBusy = busyTxId === claim.transactionId;
                const isReimbursing = reimbursingTxId === claim.transactionId;
                const isUrgent =
                  claim.claimStatus === 'draft' &&
                  claim.daysLeftToSubmit !== null &&
                  claim.daysLeftToSubmit <= 14;

                const parsedAmt =
                  reimburseOutcome === 'not_covered'
                    ? 0
                    : Number.parseFloat(actualAmountInput);
                const validAmt = Number.isFinite(parsedAmt) && parsedAmt >= 0 ? parsedAmt : 0;
                const alreadyReceived = Math.max(
                  0,
                  claim.expectedReimbursementMad - claim.remainingReimbursementMad
                );
                const maxAllowedNow = Math.max(
                  claim.remainingReimbursementMad,
                  Math.max(0, claim.grossPaidMad - alreadyReceived)
                );
                const diffFromEstimate = claim.remainingReimbursementMad - validAmt;
                const projectedNetHealthCost = Math.max(
                  0,
                  claim.grossPaidMad - (alreadyReceived + validAmt)
                );

                return (
                  <div
                    key={claim.transactionId}
                    data-testid={`pending-medical-claim-${claim.transactionId}`}
                    className="py-2 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-xs font-semibold text-gray-900 dark:text-gray-100 truncate">
                            {claim.notes && claim.notes.trim().toLowerCase() !== claim.careTypeLabel.trim().toLowerCase()
                              ? `${claim.careTypeLabel} · ${claim.notes}`
                              : claim.careTypeLabel}
                          </p>
                          {claim.coveragePendingVerification && (
                            <span
                              data-testid={`verify-coverage-badge-${claim.transactionId}`}
                              className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 whitespace-nowrap"
                            >
                              Verify coverage
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                          {claim.insurerName} ·{' '}
                          <span className="capitalize">
                            {claim.claimStatus === 'draft' ? 'Not submitted' : claim.claimStatus}
                          </span>
                          {claim.daysLeftToSubmit !== null && claim.claimStatus === 'draft' && (
                            <span className={isUrgent ? ' text-amber-600 dark:text-amber-400 font-semibold' : ''}>
                              {' '}
                              · {claim.daysLeftToSubmit > 0 ? `${claim.daysLeftToSubmit}d left to file` : `${effectivePlan.filingDeadlineDays}d deadline passed`}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 block">
                          +{claim.remainingReimbursementMad.toFixed(0)} MAD
                        </span>
                        <span className="text-[10px] text-gray-400 block">
                          paid {claim.grossPaidMad.toFixed(0)}
                          {claim.nonReimbursableAmountMad > 0
                            ? ` · ${claim.nonReimbursableAmountMad.toFixed(0)} non-cov.`
                            : ''}
                        </span>
                      </div>
                    </div>

                    {isReimbursing && claim.debtId ? (
                      <div className="space-y-2 pt-1.5 rounded-lg bg-gray-50 dark:bg-gray-800/60 border border-gray-200/80 dark:border-gray-700/80 p-2.5">
                        {/* 3-option coverage verification switcher */}
                        <div className="grid grid-cols-3 gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            data-testid="med-settle-opt-covered"
                            onClick={() => {
                              setReimburseOutcome('covered');
                              setActualAmountInput(claim.remainingReimbursementMad.toFixed(2));
                              setCloseClaimOnPartial(true);
                            }}
                            className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                              reimburseOutcome === 'covered'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800'
                            }`}
                          >
                            Covered ({claim.remainingReimbursementMad.toFixed(0)})
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            data-testid="med-settle-opt-partial"
                            onClick={() => {
                              setReimburseOutcome('partial');
                              if (!actualAmountInput || Number.parseFloat(actualAmountInput) <= 0) {
                                setActualAmountInput((claim.remainingReimbursementMad / 2).toFixed(2));
                              }
                              setCloseClaimOnPartial(true);
                            }}
                            className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                              reimburseOutcome === 'partial'
                                ? 'bg-amber-600 text-white'
                                : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800'
                            }`}
                          >
                            Partial
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            data-testid="med-settle-opt-not-covered"
                            onClick={() => {
                              setReimburseOutcome('not_covered');
                              setActualAmountInput('0');
                              setCloseClaimOnPartial(true);
                            }}
                            className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                              reimburseOutcome === 'not_covered'
                                ? 'bg-rose-600 text-white'
                                : 'bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800'
                            }`}
                          >
                            Not Covered (0)
                          </button>
                        </div>

                        {reimburseOutcome !== 'not_covered' ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Input
                              type="number"
                              step="0.01"
                              min="0"
                              max={maxAllowedNow.toFixed(2)}
                              aria-label="Actual reimbursed amount in MAD"
                              value={actualAmountInput}
                              onChange={(e) => {
                                const val = e.target.value;
                                setActualAmountInput(val);
                                const n = Number.parseFloat(val);
                                if (Number.isFinite(n)) {
                                  if (n <= 0) setReimburseOutcome('not_covered');
                                  else if (Math.abs(n - claim.remainingReimbursementMad) <= 0.01) setReimburseOutcome('covered');
                                  else setReimburseOutcome('partial');
                                }
                              }}
                              className="w-24 h-7 text-xs font-mono tabular-nums"
                            />
                            <Select
                              aria-label="Destination wallet for reimbursement"
                              value={targetWalletId}
                              onChange={(e) => setTargetWalletId(e.target.value)}
                              className="h-7 text-xs flex-1 min-w-[110px]"
                            >
                              {wallets.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.name}
                                </option>
                              ))}
                            </Select>
                          </div>
                        ) : (
                          <p className="text-[11px] text-rose-700 dark:text-rose-300 leading-relaxed">
                            <strong className="font-mono tabular-nums">0 MAD</strong> added to wallet · clears{' '}
                            <strong className="font-mono tabular-nums">{claim.remainingReimbursementMad.toFixed(0)} MAD</strong>{' '}
                            receivable · full{' '}
                            <strong className="font-mono tabular-nums">{projectedNetHealthCost.toFixed(0)} MAD</strong>{' '}
                            counted in Health budget.
                          </p>
                        )}

                        {reimburseOutcome !== 'not_covered' && diffFromEstimate > 0.01 && (
                          <label className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={closeClaimOnPartial}
                              onChange={(e) => setCloseClaimOnPartial(e.target.checked)}
                              className="mt-0.5 rounded border-amber-400 text-rose-600 focus:ring-rose-500"
                            />
                            <span>
                              Close claim &amp; count remaining{' '}
                              <strong className="font-mono tabular-nums">{diffFromEstimate.toFixed(2)} MAD</strong> as non-covered / out-of-pocket (uncheck if waiting for a second payment)
                            </span>
                          </label>
                        )}

                        {reimburseOutcome !== 'not_covered' && validAmt > 0 && (
                          <p className="text-[11px] text-gray-600 dark:text-gray-400 font-mono tabular-nums">
                            +{validAmt.toFixed(0)} MAD to wallet
                            {diffFromEstimate < -0.01
                              ? ` (+${Math.abs(diffFromEstimate).toFixed(0)} above est.)`
                              : ''}
                            {' · '}net Health cost {projectedNetHealthCost.toFixed(0)} MAD
                          </p>
                        )}

                        <div className="flex items-center justify-end gap-1.5 pt-0.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setReimbursingTxId(null);
                              setReimburseOutcome('covered');
                              setCloseClaimOnPartial(true);
                            }}
                            className="px-2 h-7 rounded-md text-xs text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || (reimburseOutcome !== 'not_covered' && validAmt <= 0)}
                            data-testid="confirm-receive-medical-reimb-btn"
                            onClick={() => handleConfirmReimbursement(claim.transactionId, claim.debtId!)}
                            className={`px-2.5 h-7 rounded-md text-xs font-semibold text-white whitespace-nowrap cursor-pointer ${
                              reimburseOutcome === 'not_covered'
                                ? 'bg-rose-600 hover:bg-rose-700'
                                : 'bg-emerald-600 hover:bg-emerald-700'
                            }`}
                          >
                            {reimburseOutcome === 'not_covered' ? 'Confirm Not Covered' : 'Confirm Settlement'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {claim.claimStatus === 'draft' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            data-testid={`mark-submitted-${claim.transactionId}`}
                            onClick={async () => {
                              setBusyTxId(claim.transactionId);
                              try {
                                await onMarkClaimSubmitted(claim.transactionId);
                              } finally {
                                setBusyTxId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap cursor-pointer"
                          >
                            <Send className="h-3 w-3" /> Mark Submitted
                          </button>
                        )}
                        {claim.debtId && (
                          <button
                            type="button"
                            disabled={isBusy}
                            data-testid={`receive-reimb-${claim.transactionId}`}
                            onClick={() => {
                              setReimbursingTxId(claim.transactionId);
                              setReimburseOutcome('covered');
                              setActualAmountInput(claim.remainingReimbursementMad.toFixed(2));
                              setCloseClaimOnPartial(true);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap cursor-pointer"
                          >
                            <Check className="h-3 w-3" /> Settle / Check Coverage
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyTxId(claim.transactionId);
                            try {
                              await onMarkClaimRejected(claim.transactionId);
                            } finally {
                              setBusyTxId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 hover:text-rose-600 dark:hover:text-rose-400 whitespace-nowrap cursor-pointer"
                        >
                          <XCircle className="h-3 w-3" /> Rejected
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 pt-2.5 border-t border-gray-100 dark:border-gray-800 text-xs text-gray-500 dark:text-gray-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              No pending medical dossiers. Log any 🩺 Health &amp; Medical expense to auto-estimate {insurerName} coverage.
            </span>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
        {currentHealthBudgetMad <= 0 && recommendedNetHealthCap > 0 && (
          <Button
            type="button"
            size="sm"
            disabled={savingBudget}
            data-testid="set-net-health-budget-btn"
            onClick={handleApplyRecommendedBudget}
            className="h-8 text-xs bg-rose-600 hover:bg-rose-700 text-white"
          >
            <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
            {savingBudget
              ? 'Setting…'
              : `Set ${recommendedNetHealthCap.toFixed(0)} MAD Net Health Cap`}
          </Button>
        )}
        {onViewDebts && summary.pendingClaims.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onViewDebts}
            className="h-8 text-xs"
          >
            Insurance Receivables
            <ExternalLink className="ml-1.5 h-3 w-3 text-gray-400" />
          </Button>
        )}
      </div>

      <MedicalPlanConfigModal
        open={configModalOpen}
        onClose={() => setConfigModalOpen(false)}
        profile={profile}
        saving={savingProfile}
        onSave={onChangeProfile}
      />
    </div>
  );
}
