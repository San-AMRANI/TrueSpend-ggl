import React, { useEffect, useRef, useState } from 'react';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { Select } from './ui/Select';
import { Card, CardContent, CardHeader, CardTitle } from './ui/Card';
import { useAuth } from '../context/AuthContext';
import { Transaction, Payroll } from '../types';
import { expenseCategories, incomeAndTransferCategories, normalizeCategory } from '../lib/categories';
import {
  parseCategorySplitsJson,
  primaryCategoryForSplits,
  validateCategorySplits,
} from '../lib/categorySplits';
import { findMatchingExpectedPayroll } from '../lib/cycleCloseout';
import { getApiUrl } from '../lib/capacitorBridge';
import { dashboardService } from '../services/api/dashboardService';
import {
  computeEqualFriendSplits,
  computePartialPaymentFromPaid,
  computePartialPaymentFromToggle,
  computePartialPaymentFromTotal,
  computePartialPaymentFromUnpaid,
  computePartialPaymentPreset,
  computeReimbursableSummary,
  resolveAssignedTransactionCategory,
  validateTransactionFormInput,
} from '../features/transactions/domain/transactionRules';
import { MedicalClaimSection } from './MedicalClaimSection';
import {
  DEFAULT_MEDICAL_INSURANCE_PROFILE,
  computeMedicalCapUsage,
  estimateMedicalReimbursement,
  getInsurerDisplayName,
  getMedicalCareTypeLabel,
  type MedicalCareType,
  type MedicalClaimMetadata,
  type MedicalInsuranceProfile,
  type MedicalMedicineTier,
  type MedicalSettlementMode,
} from '../lib/medicalInsurance';
import {
  resolveTemplateForForm,
  detectTemplateSuggestions,
  type TransactionTemplateRecord,
  type SmartTemplateSuggestion,
} from '../features/templates/domain/transactionTemplates';
import { Trash2, AlertCircle, Plus, Users, Clock, Percent, Landmark, Layers, CheckCircle2, BookmarkPlus, Zap, Star } from 'lucide-react';

type FormData = {
  amount: string;
  type: 'Income' | 'Expense' | 'Transfer' | 'Loan Given' | 'Loan Received' | 'Debt Repayment';
  walletId: string;
  toWalletId?: string;
  category: string;
  notes: string;
  transaction_date: string;
  contextId?: string | null;
};

type FormSplit = {
  id?: string;
  reimbursable_amount: string;
  linked_contact_name: string;
};

const emptyForm = (wallets?: { id: string; name: string; type?: string; isMain?: boolean }[]): FormData => {
  const primary =
    wallets?.find((w) => w.isMain) ||
    wallets?.find((w) => w.type === 'Bank') ||
    wallets?.[0];
  const secondary =
    wallets?.find((w) => w.id !== primary?.id && w.type === 'Cash') ||
    wallets?.find((w) => w.id !== primary?.id) ||
    primary;
  return {
    amount: '',
    type: 'Expense',
    walletId: primary?.id || '',
    toWalletId: secondary?.id || '',
    category: '',
    notes: '',
    transaction_date: new Date().toISOString().slice(0, 10),
    contextId: null,
  };
};

interface TransactionFormProps {
  onSuccess: () => void;
  transaction?: Transaction | null;
  duplicateFrom?: Transaction | null;
  initialType?: 'Income' | 'Expense' | 'Transfer' | 'Loan Given' | 'Loan Received';
  initialTemplate?: TransactionTemplateRecord | null;
  onCancel?: () => void;
  wallets?: { id: string; name: string; type?: string; isMain?: boolean }[];
  contexts?: any[];
  payrolls?: Payroll[];
  transactions?: Transaction[];
  onDelete?: (id: string) => Promise<void> | void;
}

export default function TransactionForm({
  onSuccess,
  transaction,
  duplicateFrom,
  initialType,
  initialTemplate = null,
  onCancel,
  wallets,
  contexts = [],
  payrolls = [],
  transactions = [],
  onDelete,
}: TransactionFormProps) {
  const { token } = useAuth();
  const isEditing = Boolean(transaction);
  const [loading, setLoading] = useState(false);
  const isSubmittingRef = useRef(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');

  // Phase 8: Smart Transaction Templates (prefill & confirm only; never auto-posts)
  const [savedTemplates, setSavedTemplates] = useState<TransactionTemplateRecord[]>([]);
  const [appliedTemplateId, setAppliedTemplateId] = useState<string | null>(null);
  const [templateIdempotencyKey, setTemplateIdempotencyKey] = useState<string | null>(null);
  const [templateWarnings, setTemplateWarnings] = useState<string[]>([]);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmittingRef.current && !isDeleting) {
        onCancel?.();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isDeleting, onCancel]);
  const [formData, setFormData] = useState<FormData>(() => {
    const base = emptyForm(wallets);
    if (initialType) base.type = initialType;
    return base;
  });

  // Split / Reimbursable (Fronting money for others -> Receivable debt)
  const [isSplit, setIsSplit] = useState(false);
  const [splits, setSplits] = useState<FormSplit[]>([
    { reimbursable_amount: '', linked_contact_name: '' },
  ]);

  // Multi-Category Split (Allocate 1 receipt across multiple budget categories)
  const [isCategorySplit, setIsCategorySplit] = useState(false);
  const [categorySplitLines, setCategorySplitLines] = useState<
    Array<{ category: string; amount: string }>
  >([
    { category: '🛒 Groceries', amount: '' },
    { category: '🏠 Household & Family', amount: '' },
  ]);

  // Uncompleted / Partial Payment (Paid part now, still owe the rest -> Payable debt)
  const [isPartialPayment, setIsPartialPayment] = useState(false);
  const [totalBillInput, setTotalBillInput] = useState('');
  const [unpaidAmountInput, setUnpaidAmountInput] = useState('');
  const [unpaidContactName, setUnpaidContactName] = useState('');
  const [unpaidDueDate, setUnpaidDueDate] = useState('');

  const [loanContactName, setLoanContactName] = useState('');
  const [loanGivenContactName, setLoanGivenContactName] = useState('');
  const [loanGivenDueDate, setLoanGivenDueDate] = useState('');

  // Declare purchased item as a Physical / External Asset in Net Worth
  const [declareAsAsset, setDeclareAsAsset] = useState(false);
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState('Electronics & Equipment');
  const [assetValuationInput, setAssetValuationInput] = useState('');
  const [assetIsLiquid, setAssetIsLiquid] = useState(false);

  // Moroccan Medical Insurance Claim state (shown automatically when Category is 🩺 Health & Medical)
  const [medicalProfile, setMedicalProfile] = useState<MedicalInsuranceProfile>(
    DEFAULT_MEDICAL_INSURANCE_PROFILE
  );
  const [hasSavedMedicalPlan, setHasSavedMedicalPlan] = useState(false);
  const [savingMedicalPlan, setSavingMedicalPlan] = useState(false);
  const [medicalCareType, setMedicalCareType] = useState<MedicalCareType>('consultation_specialist');
  const [medicalSettlementMode, setMedicalSettlementMode] =
    useState<MedicalSettlementMode>('advance_claim');
  const [medicalMedicineTier, setMedicalMedicineTier] = useState<MedicalMedicineTier>('standard');
  const [medicalNonReimbursableInput, setMedicalNonReimbursableInput] = useState<string>('');
  const [medicalCoveragePendingVerification, setMedicalCoveragePendingVerification] =
    useState<boolean>(false);
  const [medicalReimbursementOverride, setMedicalReimbursementOverride] = useState<string | null>(
    null
  );
  const [existingMedicalSplitId, setExistingMedicalSplitId] = useState<string | undefined>(
    undefined
  );

  useEffect(() => {
    if (!token) return;
    let active = true;
    dashboardService
      .getSettings(token)
      .then((settings) => {
        if (!active) return;
        if (settings?.medicalInsurance) {
          setMedicalProfile(settings.medicalInsurance);
          setHasSavedMedicalPlan(true);
        }
      })
      .catch(() => {});

    const onProfileChanged = (e: Event) => {
      const detail = (e as CustomEvent<MedicalInsuranceProfile>).detail;
      if (detail) {
        setMedicalProfile(detail);
        setHasSavedMedicalPlan(true);
      }
    };
    window.addEventListener('medical-insurance:changed', onProfileChanged);
    return () => {
      active = false;
      window.removeEventListener('medical-insurance:changed', onProfileChanged);
    };
  }, [token]);

  useEffect(() => {
    if (!token || isEditing) return;
    let active = true;
    fetch(getApiUrl('/api/transaction-templates'), {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.templates)) {
          setSavedTemplates(data.templates);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, isEditing]);

  const templateSuggestions: SmartTemplateSuggestion[] = React.useMemo(
    () =>
      isEditing
        ? []
        : detectTemplateSuggestions(
            transactions.map((t) => ({
              id: t.id,
              type: t.type,
              amount: t.amount,
              category: t.category,
              notes: t.notes,
              walletId: t.walletId,
              createdAt: t.createdAt,
            })),
            savedTemplates
          ).slice(0, 3),
    [isEditing, transactions, savedTemplates]
  );

  const handleApplyTemplate = (tpl: TransactionTemplateRecord) => {
    const resolved = resolveTemplateForForm(tpl, wallets || []);
    setFormData((prev) => ({
      ...prev,
      type: resolved.type,
      amount: resolved.amount || prev.amount,
      walletId: resolved.walletId || prev.walletId,
      toWalletId: resolved.toWalletId || prev.toWalletId,
      category: resolved.category || prev.category,
      notes: resolved.notes || prev.notes,
      contextId: resolved.contextId,
    }));
    setAppliedTemplateId(resolved.templateId);
    setTemplateIdempotencyKey(resolved.idempotencyKey);
    setTemplateWarnings(resolved.warnings);
    setTemplateNotice(`Prefilled from "${tpl.name}". Review details and click Save Transaction.`);
  };

  // Auto-apply initialTemplate if launched from Overview Quick Templates or Templates Manager
  const appliedInitialTemplateRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialTemplate || isEditing) return;
    if (appliedInitialTemplateRef.current === initialTemplate.id) return;
    appliedInitialTemplateRef.current = initialTemplate.id;
    handleApplyTemplate(initialTemplate);
  }, [initialTemplate, isEditing]);

  const handleSaveCurrentAsTemplate = async (override?: {
    name: string;
    transactionType: 'Expense' | 'Income' | 'Transfer';
    defaultAmount?: number | null;
    sourceWalletId?: string | null;
    destinationWalletId?: string | null;
    category?: string | null;
    notesTemplate?: string | null;
  }) => {
    if (!token) return;
    const txType =
      override?.transactionType ||
      (formData.type === 'Expense' || formData.type === 'Income' || formData.type === 'Transfer'
        ? formData.type
        : null);
    if (!txType) return;

    const rawName =
      override?.name ||
      formData.notes.trim() ||
      (formData.category ? formData.category.replace(/^[^\w]+/, '').trim() : '') ||
      `${txType} Template`;
    const parsedAmt =
      override?.defaultAmount !== undefined
        ? override.defaultAmount
        : Number.parseFloat(formData.amount) > 0
          ? Number.parseFloat(formData.amount)
          : null;

    setSavingTemplate(true);
    setTemplateNotice(null);
    try {
      const res = await fetch(getApiUrl('/api/transaction-templates'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: rawName.slice(0, 80),
          transactionType: txType,
          defaultAmount: parsedAmt,
          sourceWalletId:
            override?.sourceWalletId !== undefined
              ? override.sourceWalletId
              : formData.walletId || null,
          destinationWalletId:
            txType === 'Transfer'
              ? override?.destinationWalletId !== undefined
                ? override.destinationWalletId
                : formData.toWalletId || null
              : null,
          category:
            override?.category !== undefined ? override.category : formData.category || null,
          notesTemplate:
            override?.notesTemplate !== undefined
              ? override.notesTemplate
              : formData.notes.trim() || null,
          contextId: formData.contextId || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.template) {
        setSavedTemplates((prev) => [json.template, ...prev]);
        setTemplateNotice(`Saved template "${json.template.name}".`);
      } else {
        setError(json?.error || 'Could not save template.');
      }
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleUpdateMedicalProfile = async (next: MedicalInsuranceProfile) => {
    setMedicalProfile(next);
    setHasSavedMedicalPlan(true);
    if (!token) return;
    setSavingMedicalPlan(true);
    try {
      await dashboardService.updateSettings({ medicalInsurance: next }, token);
      window.dispatchEvent(new CustomEvent('medical-insurance:changed', { detail: next }));
    } catch {
      // Keep local choice active even if network temporarily fails
    } finally {
      setSavingMedicalPlan(false);
    }
  };

  const isMedicalExpense =
    formData.type === 'Expense' && normalizeCategory(formData.category) === '🩺 Health & Medical';

  const isPayroll = Boolean(transaction?.payrollId);
  const [confirmingMatchedPayroll, setConfirmingMatchedPayroll] = useState(false);

  const matchedExpectedPayroll = !isEditing && formData.type === 'Income'
    ? findMatchingExpectedPayroll(
        payrolls,
        formData.transaction_date,
        Number(formData.amount || 0),
        formData.walletId || null
      )
    : null;

  const handleConfirmMatchedPayroll = async () => {
    if (!matchedExpectedPayroll || !token) return;
    setConfirmingMatchedPayroll(true);
    setError('');
    try {
      const amt = Number(formData.amount || matchedExpectedPayroll.amount || 0);
      await dashboardService.confirmPayroll(
        matchedExpectedPayroll.id,
        {
          confirmedAmount: amt > 0 ? amt : undefined,
          confirmedDate: formData.transaction_date || undefined,
          walletId: formData.walletId || matchedExpectedPayroll.walletId || undefined,
          varianceNotes: formData.notes?.trim() || undefined,
        },
        token
      );
      onSuccess();
    } catch (e: any) {
      setError(e?.message || 'Failed to confirm expected payroll');
    } finally {
      setConfirmingMatchedPayroll(false);
    }
  };

  const handleDelete = async () => {
    if (!transaction || !onDelete) return;
    setIsDeleting(true);
    try {
      await onDelete(transaction.id);
      onCancel?.();
    } catch (e: any) {
      setError(e?.message || 'Failed to delete transaction');
      setIsDeleting(false);
      setConfirmDelete(false);
    }
  };

  useEffect(() => {
    const sourceTx = transaction || duplicateFrom;
    if (!sourceTx) {
      const base = emptyForm(wallets);
      if (initialType) base.type = initialType;
      setFormData(base);
      setIsSplit(false);
      setSplits([{ reimbursable_amount: '', linked_contact_name: '' }]);
      setIsCategorySplit(false);
      setCategorySplitLines([
        { category: '🛒 Groceries', amount: '' },
        { category: '🏠 Household & Family', amount: '' },
      ]);
      setIsPartialPayment(false);
      setTotalBillInput('');
      setUnpaidAmountInput('');
      setUnpaidContactName('');
      setUnpaidDueDate('');
      setLoanContactName('');
      setLoanGivenContactName('');
      setLoanGivenDueDate('');
      setMedicalCareType('consultation_specialist');
      setMedicalSettlementMode('advance_claim');
      setMedicalMedicineTier('standard');
      setMedicalNonReimbursableInput('');
      setMedicalCoveragePendingVerification(false);
      setMedicalReimbursementOverride(null);
      setExistingMedicalSplitId(undefined);
      return;
    }
    if (transaction && transaction.type === 'Debt Repayment') {
      setError('Debt repayments are managed from the linked debt to protect settlement history.');
      return;
    }
    setError('');
    const isSourceLoanReceived =
      sourceTx.category === '🤝 Loan Received' && sourceTx.linkedDebtType === 'Payable';
    const isSourceLoanGiven =
      sourceTx.type === 'Expense' &&
      sourceTx.category === '🤝 Loan Given' &&
      sourceTx.linkedDebtType === 'Receivable';

    setFormData({
      amount: sourceTx.amount,
      type: isSourceLoanReceived
        ? 'Loan Received'
        : isSourceLoanGiven
        ? 'Loan Given'
        : sourceTx.type,
      walletId: sourceTx.walletId || wallets?.[0]?.id || '',
      toWalletId:
        sourceTx.destinationWalletId || (sourceTx as any).toWalletId || wallets?.[1]?.id || '',
      category: sourceTx.category || '',
      notes: duplicateFrom ? `${sourceTx.notes || ''} (Copy)` : sourceTx.notes || '',
      transaction_date: duplicateFrom
        ? new Date().toISOString().slice(0, 10)
        : new Date(sourceTx.createdAt).toISOString().slice(0, 10),
      contextId: sourceTx.contextId || null,
    });

    // Populate Medical Claim state if editing/duplicating a Health & Medical expense
    const existingClaim = sourceTx.medicalClaim;
    const institutionSplit = (sourceTx.splits || []).find(
      (s) => s.linkedDebtType !== 'Payable' && s.counterpartyType === 'Institution'
    );
    if (existingClaim && normalizeCategory(sourceTx.category) === '🩺 Health & Medical') {
      const nextCareType = existingClaim.careType || 'consultation_specialist';
      const nextSettlementMode = existingClaim.settlementMode || 'advance_claim';
      const nextTier = existingClaim.medicineTier || 'standard';
      const nextNonReimb =
        existingClaim.nonReimbursableAmountMad && existingClaim.nonReimbursableAmountMad > 0
          ? existingClaim.nonReimbursableAmountMad
          : 0;
      setMedicalCareType(nextCareType);
      setMedicalSettlementMode(nextSettlementMode);
      setMedicalMedicineTier(nextTier);
      setMedicalNonReimbursableInput(nextNonReimb > 0 ? String(nextNonReimb) : '');
      setMedicalCoveragePendingVerification(Boolean(existingClaim.coveragePendingVerification));
      const autoEst = estimateMedicalReimbursement({
        grossPaidMad: Number.parseFloat(sourceTx.amount) || 0,
        careType: nextCareType,
        profile: medicalProfile,
        settlementMode: nextSettlementMode,
        medicineTier: nextTier,
        nonReimbursableAmountMad: nextNonReimb,
        transactionDate: new Date(sourceTx.createdAt).toISOString().slice(0, 10),
      });
      const differsFromAuto =
        Math.abs((existingClaim.expectedReimbursementMad || 0) - autoEst.expectedReimbursementMad) > 0.05;
      setMedicalReimbursementOverride(
        differsFromAuto && existingClaim.expectedReimbursementMad >= 0 && nextSettlementMode === 'advance_claim'
          ? String(existingClaim.expectedReimbursementMad)
          : null
      );
      setExistingMedicalSplitId(duplicateFrom ? undefined : institutionSplit?.id);
    } else {
      setMedicalCareType('consultation_specialist');
      setMedicalSettlementMode('advance_claim');
      setMedicalMedicineTier('standard');
      setMedicalNonReimbursableInput('');
      setMedicalCoveragePendingVerification(false);
      setMedicalReimbursementOverride(null);
      setExistingMedicalSplitId(undefined);
    }

    // Populate Personal Receivable Splits (excluding Institution insurance splits managed above)
    if (!isSourceLoanGiven && sourceTx.splits && sourceTx.splits.length > 0) {
      const receivableSplits = sourceTx.splits
        .filter(
          (s) =>
            s.linkedDebtType !== 'Payable' &&
            !(existingClaim && s.counterpartyType === 'Institution')
        )
        .map((s) => ({
          id: duplicateFrom ? undefined : s.id,
          reimbursable_amount: s.reimbursableAmount || '',
          linked_contact_name: s.linkedContactName || '',
        }));
      if (receivableSplits.length > 0) {
        setIsSplit(true);
        setSplits(receivableSplits);
      } else {
        setIsSplit(false);
        setSplits([{ reimbursable_amount: '', linked_contact_name: '' }]);
      }
    } else if (
      !isSourceLoanGiven &&
      !existingClaim &&
      sourceTx.reimbursableAmount &&
      Number.parseFloat(sourceTx.reimbursableAmount) > 0
    ) {
      setIsSplit(true);
      setSplits([
        {
          id: duplicateFrom ? undefined : sourceTx.linkedContactId || undefined,
          reimbursable_amount: sourceTx.reimbursableAmount || '',
          linked_contact_name: sourceTx.linkedContactName || '',
        },
      ]);
    } else {
      setIsSplit(false);
      setSplits([{ reimbursable_amount: '', linked_contact_name: '' }]);
    }

    // Populate Uncompleted / Partial Payment (Payable split on Expense)
    if (sourceTx.type === 'Expense' && sourceTx.isPartialPayment && sourceTx.unpaidAmount) {
      const paidNow = Number.parseFloat(sourceTx.amount) || 0;
      const unpaidOrig = Number.parseFloat(sourceTx.unpaidAmount) || 0;
      setIsPartialPayment(true);
      setUnpaidAmountInput(unpaidOrig.toFixed(2));
      setTotalBillInput((paidNow + unpaidOrig).toFixed(2));
      setUnpaidContactName(sourceTx.unpaidContactName || '');
      setUnpaidDueDate('');
    } else {
      setIsPartialPayment(false);
      setTotalBillInput('');
      setUnpaidAmountInput('');
      setUnpaidContactName('');
      setUnpaidDueDate('');
    }

    setLoanContactName(
      sourceTx.type === 'Income' && sourceTx.linkedDebtType === 'Payable'
        ? sourceTx.linkedContactName || ''
        : ''
    );
    setLoanGivenContactName(
      isSourceLoanGiven ? sourceTx.linkedContactName || '' : ''
    );
    setLoanGivenDueDate('');

    const existingCatSplits =
      Array.isArray(sourceTx.categorySplits) && sourceTx.categorySplits.length >= 2
        ? sourceTx.categorySplits
        : parseCategorySplitsJson(sourceTx.categorySplitsJson);
    if (sourceTx.type === 'Expense' && existingCatSplits.length >= 2) {
      setIsCategorySplit(true);
      setCategorySplitLines(
        existingCatSplits.map((line) => ({
          category: line.category,
          amount: String(line.amount),
        })),
      );
    } else {
      setIsCategorySplit(false);
      setCategorySplitLines([
        { category: sourceTx.category || '🛒 Groceries', amount: '' },
        { category: '🏠 Household & Family', amount: '' },
      ]);
    }
  }, [transaction, duplicateFrom, initialType]);

  useEffect(() => {
    if (!isEditing && contexts.length > 0 && formData.transaction_date && !formData.contextId) {
      const txDateStr = formData.transaction_date.slice(0, 10);
      const matchingContext = contexts.find((c) => {
        const startStr = c.startDate ? new Date(c.startDate).toISOString().slice(0, 10) : null;
        const endStr = c.endDate ? new Date(c.endDate).toISOString().slice(0, 10) : null;
        if (startStr && endStr) {
          return txDateStr >= startStr && txDateStr <= endStr;
        }
        if (startStr) {
          return txDateStr === startStr;
        }
        if (endStr) {
          return txDateStr === endStr;
        }
        return false;
      });
      if (matchingContext) {
        setFormData((prev) => ({ ...prev, contextId: matchingContext.id }));
      }
    }
  }, [formData.transaction_date, isEditing, contexts]);

  const addSplit = () => {
    setSplits((prev) => [...prev, { reimbursable_amount: '', linked_contact_name: '' }]);
  };

  const updateSplit = (
    index: number,
    field: 'reimbursable_amount' | 'linked_contact_name',
    value: string
  ) => {
    setSplits((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const removeSplit = (index: number) => {
    setSplits((prev) => {
      if (prev.length <= 1) {
        return [{ reimbursable_amount: '', linked_contact_name: '' }];
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  const splitEqually = () => {
    const share = computeEqualFriendSplits(formData.amount, splits.length);
    if (!share) return;
    setSplits((prev) => prev.map((s) => ({ ...s, reimbursable_amount: share })));
  };

  // Partial payment helpers
  const handleTogglePartialPayment = (checked: boolean) => {
    setIsPartialPayment(checked);
    if (checked) {
      const next = computePartialPaymentFromToggle(formData.amount, unpaidAmountInput);
      if (next) {
        setTotalBillInput(next.totalBill);
        setFormData((prev) => ({ ...prev, amount: next.paidNow }));
        setUnpaidAmountInput(next.unpaid);
      }
      if (!unpaidContactName && formData.notes.trim()) {
        setUnpaidContactName(formData.notes.trim());
      }
    }
  };

  const handleTotalBillChange = (val: string) => {
    setTotalBillInput(val);
    const next = computePartialPaymentFromTotal(val, formData.amount);
    if (next) {
      if (next.paidNow !== undefined) {
        setFormData((prev) => ({ ...prev, amount: next.paidNow! }));
      }
      setUnpaidAmountInput(next.unpaid);
    }
  };

  const handlePaidNowChange = (val: string) => {
    setFormData((prev) => ({ ...prev, amount: val }));
    if (isPartialPayment) {
      const next = computePartialPaymentFromPaid(val, totalBillInput, unpaidAmountInput);
      if (next?.unpaid !== undefined) {
        setUnpaidAmountInput(next.unpaid);
      } else if (next?.totalBill !== undefined) {
        setTotalBillInput(next.totalBill);
      }
    }
  };

  const handleUnpaidAmountChange = (val: string) => {
    setUnpaidAmountInput(val);
    const next = computePartialPaymentFromUnpaid(val, formData.amount);
    if (next) {
      setTotalBillInput(next.totalBill);
    }
  };

  const applyPartialPreset = (paidRatio: number) => {
    const next = computePartialPaymentPreset(
      totalBillInput,
      formData.amount,
      unpaidAmountInput,
      paidRatio
    );
    if (!next) return;
    setTotalBillInput(next.totalBill);
    setFormData((prev) => ({ ...prev, amount: next.paidNow }));
    setUnpaidAmountInput(next.unpaid);
  };

  const { totalExpenseAmount, totalReimbursable, myNetExpense } = computeReimbursableSummary(
    formData.amount,
    splits,
    isSplit
  );

  const unpaidNumeric = isPartialPayment ? Number.parseFloat(unpaidAmountInput) || 0 : 0;
  const computedTotalBill = totalExpenseAmount + unpaidNumeric;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    setError('');

    const validation = validateTransactionFormInput({
      type: formData.type,
      amount: formData.amount,
      walletId: formData.walletId,
      toWalletId: formData.toWalletId,
      isSplit,
      splits,
      isPartialPayment,
      unpaidAmountInput,
      unpaidContactName,
      loanContactName,
      loanGivenContactName,
    });
    if (!validation.valid) {
      setError(validation.error || 'Please review the transaction details.');
      return;
    }

    const amount = Number.parseFloat(formData.amount);

    isSubmittingRef.current = true;
    setLoading(true);
    try {
      const destWallet = (wallets || []).find((w) => w.id === formData.toWalletId);
      let assignedCategory = resolveAssignedTransactionCategory(
        formData.type,
        formData.category,
        destWallet?.type
      );

      let validatedCategorySplits: Array<{ category: string; amount: number }> | null = null;
      if (formData.type === 'Expense' && isCategorySplit) {
        const splitValidation = validateCategorySplits(categorySplitLines, amount);
        if (!splitValidation.valid) {
          setError(splitValidation.error || 'Please balance your category split amounts.');
          setLoading(false);
          return;
        }
        validatedCategorySplits = splitValidation.normalized;
        assignedCategory = primaryCategoryForSplits(validatedCategorySplits, assignedCategory || '📦 Others');
      }

      // Build Moroccan Medical Insurance claim metadata + automatic Institution receivable split
      let medicalClaimPayload: MedicalClaimMetadata | null = null;
      const combinedSplits: Array<{
        id?: string;
        reimbursable_amount: number;
        linked_contact_name: string;
        counterparty_type?: 'Person' | 'Institution' | 'Merchant';
        due_date?: string | null;
      }> = [];

      if (formData.type === 'Expense' && isSplit) {
        splits
          .filter(
            (s) => s.linked_contact_name.trim() && Number.parseFloat(s.reimbursable_amount) > 0
          )
          .forEach((s) => {
            combinedSplits.push({
              id: s.id,
              reimbursable_amount: Number.parseFloat(s.reimbursable_amount),
              linked_contact_name: s.linked_contact_name.trim(),
              counterparty_type: 'Person',
            });
          });
      }

      if (formData.type === 'Expense' && normalizeCategory(assignedCategory) === '🩺 Health & Medical') {
        const capUsage = computeMedicalCapUsage({
          transactions,
          profile: medicalProfile,
          excludeTransactionId: transaction?.id,
        });
        const parsedNonReimb = Number.parseFloat(medicalNonReimbursableInput);
        const nonReimbMad =
          Number.isFinite(parsedNonReimb) && parsedNonReimb > 0
            ? Math.min(amount, Math.round(parsedNonReimb * 100) / 100)
            : 0;
        const est = estimateMedicalReimbursement({
          grossPaidMad: amount,
          careType: medicalCareType,
          profile: medicalProfile,
          settlementMode: medicalSettlementMode,
          medicineTier: medicalMedicineTier,
          nonReimbursableAmountMad: nonReimbMad,
          opticalUsedInWindowMad: capUsage.opticalUsedInWindowMad,
          dentalUsedInYearMad: capUsage.dentalUsedYearMad,
          transactionDate: formData.transaction_date,
        });
        const canClaimInsurance =
          medicalSettlementMode === 'advance_claim' &&
          medicalProfile.planId !== 'none' &&
          medicalCareType !== 'wellness_non_covered' &&
          !(medicalCareType === 'pharmacy' && medicalMedicineTier === 'otc') &&
          est.coveredBaseMad > 0;

        let expectedInsuranceMad = canClaimInsurance ? est.expectedReimbursementMad : 0;
        if (canClaimInsurance && medicalReimbursementOverride !== null && medicalReimbursementOverride !== '') {
          const parsedOv = Number.parseFloat(medicalReimbursementOverride);
          if (Number.isFinite(parsedOv) && parsedOv >= 0) {
            expectedInsuranceMad = Math.min(est.coveredBaseMad, Math.round(parsedOv * 100) / 100);
          }
        }

        const totalWithInsurance =
          expectedInsuranceMad +
          combinedSplits.reduce((sum, s) => sum + s.reimbursable_amount, 0);
        if (totalWithInsurance > amount + 0.01) {
          setError(
            `Combined insurance reimbursement + people splits (${totalWithInsurance.toFixed(2)} MAD) cannot exceed the amount paid (${amount.toFixed(2)} MAD).`
          );
          setLoading(false);
          return;
        }

        const insurerLabel = getInsurerDisplayName(medicalProfile);
        medicalClaimPayload = {
          careType: medicalCareType,
          settlementMode: medicalSettlementMode,
          planId: medicalProfile.planId,
          insurerName: insurerLabel,
          ...(medicalCareType === 'pharmacy' ? { medicineTier: medicalMedicineTier } : {}),
          ...(est.nonReimbursableAmountMad > 0
            ? { nonReimbursableAmountMad: est.nonReimbursableAmountMad }
            : {}),
          ...(medicalCoveragePendingVerification && expectedInsuranceMad > 0
            ? { coveragePendingVerification: true }
            : {}),
          expectedReimbursementMad: expectedInsuranceMad,
          estimatedRatePct: amount > 0 ? Math.round((expectedInsuranceMad / amount) * 1000) / 10 : 0,
          calculationBasis: est.calculationBasis,
          dossierDeadlineDate: expectedInsuranceMad > 0 ? est.dossierDeadlineDate : null,
          claimStatus:
            transaction?.medicalClaim?.claimStatus &&
            ['submitted', 'reimbursed', 'rejected'].includes(transaction.medicalClaim.claimStatus) &&
            expectedInsuranceMad > 0
              ? transaction.medicalClaim.claimStatus
              : expectedInsuranceMad > 0
                ? 'draft'
                : est.defaultClaimStatus,
          submittedAt: transaction?.medicalClaim?.submittedAt ?? null,
          reimbursedAt: transaction?.medicalClaim?.reimbursedAt ?? null,
        };

        if (expectedInsuranceMad > 0) {
          combinedSplits.push({
            id: existingMedicalSplitId,
            reimbursable_amount: expectedInsuranceMad,
            linked_contact_name: insurerLabel,
            counterparty_type: 'Institution',
            due_date: est.dossierDeadlineDate,
          });
        }
      }

      const finalTotalReimbursable = combinedSplits.reduce(
        (sum, s) => sum + s.reimbursable_amount,
        0
      );

      const payload = {
        amount,
        type:
          formData.type === 'Loan Received'
            ? 'Income'
            : formData.type === 'Loan Given'
            ? 'Expense'
            : formData.type,
        walletId: formData.walletId,
        destinationWalletId: formData.type === 'Transfer' ? formData.toWalletId : undefined,
        category: assignedCategory,
        ...(formData.type === 'Expense'
          ? {
              categorySplits: validatedCategorySplits,
              medicalClaim: medicalClaimPayload,
            }
          : {}),
        notes:
          formData.notes.trim() ||
          (medicalClaimPayload ? getMedicalCareTypeLabel(medicalClaimPayload.careType) : formData.notes),
        transaction_date: formData.transaction_date,
        contextId: formData.contextId || null,
        ...(formData.type === 'Loan Received'
          ? { loan_contact_name: loanContactName.trim() }
          : {}),
        ...(formData.type === 'Loan Given'
          ? {
              loan_given_contact_name: loanGivenContactName.trim(),
              ...(loanGivenDueDate ? { loan_given_due_date: loanGivenDueDate } : {}),
            }
          : {}),
        ...(formData.type === 'Expense'
          ? combinedSplits.length > 0
            ? {
                splits: combinedSplits,
                reimbursable_amount: finalTotalReimbursable,
                linked_contact_name: combinedSplits.map((s) => s.linked_contact_name).join(', '),
              }
            : {
                splits: [],
                reimbursable_amount: 0,
              }
          : {}),
        ...(formData.type === 'Expense'
          ? {
              unpaid_amount: isPartialPayment ? Number.parseFloat(unpaidAmountInput) || 0 : 0,
              unpaid_contact_name: isPartialPayment ? unpaidContactName.trim() : '',
              unpaid_due_date: isPartialPayment && unpaidDueDate ? unpaidDueDate : undefined,
            }
          : {}),
        ...(!isEditing && templateIdempotencyKey
          ? { idempotencyKey: templateIdempotencyKey }
          : {}),
      };
      const response = await fetch(
        getApiUrl(isEditing ? `/api/transactions/${transaction!.id}` : '/api/transactions'),
        {
          method: isEditing ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(payload),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 401) window.dispatchEvent(new Event('auth:unauthorized'));
        throw new Error(data.error || 'Unable to save the transaction.');
      }

      if (!isEditing && appliedTemplateId && token) {
        fetch(getApiUrl(`/api/transaction-templates/${appliedTemplateId}/record-use`), {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => {});
        setAppliedTemplateId(null);
        setTemplateIdempotencyKey(null);
        setTemplateWarnings([]);
      }

      if (!isEditing && formData.type === 'Expense' && declareAsAsset) {
        const defaultValuation =
          isPartialPayment && computedTotalBill > 0
            ? computedTotalBill
            : Number.parseFloat(formData.amount) || 0;
        const resolvedValuation =
          Number.parseFloat(assetValuationInput) > 0
            ? Number.parseFloat(assetValuationInput)
            : defaultValuation;
        const resolvedName =
          assetName.trim() ||
          formData.notes.trim() ||
          formData.category.replace(/^[^\w]+/, '').trim() ||
          'Purchased Asset';

        if (resolvedValuation > 0) {
          try {
            await dashboardService.upsertExternalWealthItem(
              {
                name: resolvedName,
                itemType: 'Asset',
                category: assetCategory || 'Electronics & Equipment',
                amountMad: resolvedValuation,
                currency: 'MAD',
                isLiquid: assetIsLiquid,
                notes: `Declared from expense transaction on ${formData.transaction_date}${
                  formData.notes.trim() ? ` (${formData.notes.trim()})` : ''
                }`,
              },
              token
            );
            window.dispatchEvent(
              new CustomEvent('truespend:toast', {
                detail: {
                  message: `Expense logged & "${resolvedName}" (${resolvedValuation.toFixed(0)} MAD) declared in External Wealth!`,
                  type: 'success',
                },
              })
            );
          } catch (assetErr: any) {
            console.warn('Unable to declare linked asset:', assetErr);
          }
        }
      }

      onSuccess();
      if (isEditing) onCancel?.();
      else {
        setFormData(emptyForm(wallets));
        setIsSplit(false);
        setSplits([{ reimbursable_amount: '', linked_contact_name: '' }]);
        setIsPartialPayment(false);
        setTotalBillInput('');
        setUnpaidAmountInput('');
        setUnpaidContactName('');
        setUnpaidDueDate('');
        setLoanContactName('');
        setLoanGivenContactName('');
        setLoanGivenDueDate('');
        setDeclareAsAsset(false);
        setAssetName('');
        setAssetCategory('Electronics & Equipment');
        setAssetValuationInput('');
        setAssetIsLiquid(false);
        setMedicalNonReimbursableInput('');
        setMedicalCoveragePendingVerification(false);
        setMedicalReimbursementOverride(null);
      }
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : 'Unable to save the transaction.');
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  const isEditable = transaction?.type !== 'Debt Repayment';
  const isLoanReceived = formData.type === 'Loan Received';
  const isLoanGiven = formData.type === 'Loan Given';
  const activeCategories =
    formData.type === 'Expense' ? expenseCategories : incomeAndTransferCategories;
  const hasLegacyCategory =
    Boolean(formData.category) &&
    !(activeCategories as readonly string[]).includes(formData.category);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 overflow-y-auto animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-form-title"
    >
      <div className="w-full max-w-lg m-auto animate-in zoom-in-95 duration-200">
        <Card className="shadow-2xl border-gray-200 dark:border-gray-700">
          <CardHeader className="flex flex-row items-center justify-between gap-3 pb-3 border-b border-gray-100 dark:border-gray-800">
            <CardTitle id="tx-form-title">{isEditing ? 'Edit Transaction' : 'Log Transaction'}</CardTitle>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onCancel || onSuccess}
              className="h-8 px-2 text-gray-500 hover:text-gray-900 dark:hover:text-white"
            >
              ✕ Close
            </Button>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={handleSubmit} className="space-y-4">
              {isPayroll ? (
                <p className="rounded-md bg-blue-50 dark:bg-blue-900/30 p-3 text-xs text-blue-700 dark:text-blue-300">
                  This is a posted payroll. Changing its amount or date also updates the matching
                  payroll entry on the calendar.
                </p>
              ) : (
                isEditing && (
                  <p className="rounded-md bg-blue-50 dark:bg-blue-900/30 p-3 text-xs text-blue-700 dark:text-blue-300">
                    Transaction type is fixed to keep wallet and debt records consistent. Create a
                    new transaction if the type needs to change.
                  </p>
                )
              )}

              {/* Phase 8: Smart Transaction Templates Quick Prefill Bar */}
              {!isEditing && (savedTemplates.length > 0 || templateSuggestions.length > 0) && (
                <div className="rounded-xl border border-indigo-100 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                      <Zap className="h-3.5 w-3.5" />
                      Quick Templates (Prefill &amp; Confirm)
                    </span>
                    <span className="text-[10px] text-gray-500 dark:text-gray-400">
                      Never auto-posts
                    </span>
                  </div>
                  {savedTemplates.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {savedTemplates.slice(0, 8).map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleApplyTemplate(tpl)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                            appliedTemplateId === tpl.id
                              ? 'border-indigo-500 bg-indigo-600 text-white'
                              : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200 hover:border-indigo-400'
                          }`}
                        >
                          {tpl.isFavorite && <Star className="h-3 w-3 text-amber-400 fill-amber-400" />}
                          <span>{tpl.name}</span>
                          {tpl.defaultAmount ? (
                            <span className="font-mono text-[10px] opacity-80">
                              {tpl.defaultAmount.toFixed(0)} MAD
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  )}
                  {templateSuggestions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-indigo-100/70 dark:border-indigo-900/40">
                      <span className="text-[10px] text-gray-500 dark:text-gray-400">
                        Frequent patterns:
                      </span>
                      {templateSuggestions.map((s) => (
                        <button
                          key={s.signature}
                          type="button"
                          disabled={savingTemplate}
                          onClick={() =>
                            handleSaveCurrentAsTemplate({
                              name: s.suggestedName,
                              transactionType: s.transactionType,
                              defaultAmount: s.defaultAmount,
                              sourceWalletId: s.sourceWalletId,
                              category: s.category,
                              notesTemplate: s.notesTemplate,
                            })
                          }
                          title={s.reason}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-dashed border-indigo-300 dark:border-indigo-800 bg-white/80 dark:bg-gray-900/60 text-[11px] text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                        >
                          <Plus className="h-3 w-3" />
                          Save &ldquo;{s.suggestedName}&rdquo; ({s.occurrences}×)
                        </button>
                      ))}
                    </div>
                  )}
                  {templateWarnings.map((w, idx) => (
                    <p key={idx} className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      {w}
                    </p>
                  ))}
                  {templateNotice && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      {templateNotice}
                    </p>
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    {formData.type === 'Expense' && isPartialPayment
                      ? 'Amount Paid Now (MAD)'
                      : 'Amount (MAD)'}
                  </label>
                  <Input
                    required
                    disabled={!isEditable}
                    min="0.01"
                    type="number"
                    step="0.01"
                    value={formData.amount}
                    onChange={(event) => handlePaidNowChange(event.target.value)}
                    placeholder="0.00"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Type</label>
                  <Select
                    disabled={isEditing || !isEditable}
                    value={formData.type}
                    onChange={(event) => {
                      const type = event.target.value as FormData['type'];
                      setFormData({
                        ...formData,
                        type,
                        category:
                          type === 'Loan Received'
                            ? '🤝 Loan Received'
                            : type === 'Loan Given'
                            ? '🤝 Loan Given'
                            : formData.category,
                      });
                    }}
                  >
                    <option value="Expense">Expense</option>
                    <option value="Income">Income</option>
                    <option value="Loan Given">Loan given (lent to someone)</option>
                    <option value="Loan Received">Loan received (to repay)</option>
                    <option value="Transfer">Transfer (e.g. ATM)</option>
                  </Select>
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Transaction Date</label>
                <Input
                  required
                  disabled={!isEditable}
                  type="date"
                  value={formData.transaction_date}
                  onChange={(event) =>
                    setFormData({ ...formData, transaction_date: event.target.value })
                  }
                />
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  This date controls your reports, budgets, and trends.
                </p>
              </div>
              {matchedExpectedPayroll && (
                <div
                  data-testid="tx-form-expected-payroll-match"
                  className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/40 p-3 space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-emerald-900 dark:text-emerald-100 space-y-0.5">
                      <p className="font-semibold">
                        Matches expected salary ({Number(matchedExpectedPayroll.amount).toLocaleString()} MAD planned for {new Date(matchedExpectedPayroll.scheduledFor).toISOString().slice(0, 10)})
                      </p>
                      <p className="text-[11px] text-emerald-800/90 dark:text-emerald-200/80">
                        Confirm it as your salary deposit to move the planned payday to {formData.transaction_date}, run your end-of-cycle sweep, and prevent a duplicate auto-deposit.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={confirmingMatchedPayroll}
                    onClick={handleConfirmMatchedPayroll}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                  >
                    <Landmark className="mr-1.5 h-3.5 w-3.5" />
                    {confirmingMatchedPayroll ? 'Confirming Salary Deposit...' : 'Confirm as Salary Deposit Instead'}
                  </Button>
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    {formData.type === 'Transfer' ? 'From Wallet' : 'Wallet'}
                  </label>
                  <Select
                    disabled={!isEditable || isPayroll}
                    value={formData.walletId}
                    onChange={(event) => {
                      const walletId = event.target.value as FormData['walletId'];
                      setFormData({ ...formData, walletId });
                    }}
                  >
                    <option value="" disabled>
                      Select wallet
                    </option>
                    {(wallets || []).map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </Select>
                </div>
                {formData.type === 'Transfer' ? (
                  <div className="space-y-2">
                    <label className="text-sm font-medium">To Wallet</label>
                    <Select
                      disabled={!isEditable || isPayroll}
                      value={formData.toWalletId}
                      onChange={(event) => {
                        const nextToId = event.target.value;
                        const dest = (wallets || []).find((w) => w.id === nextToId);
                        const destType = dest?.type?.toLowerCase();
                        let autoCat = '🔄 Transfer';
                        if (destType === 'investment') autoCat = '📈 Investments';
                        else if (destType === 'savings') autoCat = '🛟 Emergency & goals Fund';
                        setFormData({ ...formData, toWalletId: nextToId, category: autoCat });
                      }}
                    >
                      <option value="" disabled>
                        Select destination wallet
                      </option>
                      {(wallets || []).map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} {w.type ? `(${w.type})` : ''}
                        </option>
                      ))}
                    </Select>
                    {(() => {
                      const dest = (wallets || []).find((w) => w.id === formData.toWalletId);
                      const destType = dest?.type?.toLowerCase();
                      if (destType === 'investment') {
                        return (
                          <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 p-2 text-xs text-blue-700 dark:text-blue-300 flex items-center gap-1.5 border border-blue-200/60 dark:border-blue-800/40">
                            <span>
                              📈 Auto-categorized as <strong>Investments</strong> (updates your
                              Investments budget &amp; tracking)
                            </span>
                          </div>
                        );
                      }
                      if (destType === 'savings') {
                        return (
                          <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 p-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 border border-emerald-200/60 dark:border-emerald-800/40">
                            <span>
                              🛟 Auto-categorized as <strong>Emergency &amp; goals Fund</strong>{' '}
                              (updates your Savings/Emergency budget)
                            </span>
                          </div>
                        );
                      }
                      return null;
                    })()}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Category</label>
                    <Select
                      required
                      disabled={!isEditable || isPayroll || isLoanReceived || isLoanGiven}
                      value={formData.category}
                      onChange={(event) =>
                        setFormData({ ...formData, category: event.target.value })
                      }
                    >
                      <option value="" disabled>
                        Select category
                      </option>
                      {hasLegacyCategory && (
                        <option value={formData.category}>
                          Legacy category: {formData.category}
                        </option>
                      )}
                      <optgroup label="Expenses">
                        {expenseCategories.map((category) => (
                          <option key={category} value={category}>
                            {category}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Income & Transfers">
                        {incomeAndTransferCategories.map((category) => (
                          <option key={category} value={category}>
                            {category}
                          </option>
                        ))}
                      </optgroup>
                    </Select>
                    {hasLegacyCategory && (
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        This is a legacy category. Choose one of the fixed categories when you are
                        ready to recategorize it.
                      </p>
                    )}
                  </div>
                )}
              </div>
              {isLoanGiven && (
                <div className="space-y-3 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/25 p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        Who did you lend money to?
                      </label>
                      <Input
                        required
                        disabled={!isEditable}
                        value={loanGivenContactName}
                        onChange={(event) => setLoanGivenContactName(event.target.value)}
                        placeholder="e.g. Brother, Youssef..."
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        Expected Repayment Date <span className="text-gray-400 font-normal">(Optional)</span>
                      </label>
                      <Input
                        type="date"
                        disabled={!isEditable}
                        value={loanGivenDueDate}
                        onChange={(event) => setLoanGivenDueDate(event.target.value)}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-blue-800 dark:text-blue-200 leading-relaxed">
                    Deducts{' '}
                    <span className="font-mono tabular-nums font-semibold">
                      {(Number.parseFloat(formData.amount) || 0).toFixed(2)} MAD
                    </span>{' '}
                    from{' '}
                    <strong>
                      {(wallets || []).find((w) => w.id === formData.walletId)?.name || 'your wallet'}
                    </strong>{' '}
                    and tracks it in <strong>Debts (Owed to You)</strong>. Counts as{' '}
                    <span className="font-mono tabular-nums font-semibold">0.00 MAD</span> personal
                    spending.
                  </p>
                </div>
              )}
              {isLoanReceived && (
                <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/70 dark:bg-amber-950/20">
                  <label className="text-sm font-medium">Who did you borrow from?</label>
                  <Input
                    required
                    disabled={!isEditable}
                    value={loanContactName}
                    onChange={(event) => setLoanContactName(event.target.value)}
                    placeholder="Person or lender name"
                  />
                  <p className="text-xs text-amber-800 dark:text-amber-200">
                    This records the money in your balance and creates a payable debt to settle
                    later.
                  </p>
                </div>
              )}
              {contexts.length > 0 && (
                <div className="space-y-2">
                  <label className="text-sm font-medium">
                    Financial Context / Project <span className="text-gray-400 font-normal">(Optional)</span>
                  </label>
                  <Select
                    disabled={!isEditable || isPayroll}
                    value={formData.contextId || ''}
                    onChange={(event) =>
                      setFormData({ ...formData, contextId: event.target.value || null })
                    }
                  >
                    <option value="">None (Routine Monthly Budget)</option>
                    {contexts
                      .filter(
                        (c) =>
                          c.status === 'Active' ||
                          c.status === 'Planned' ||
                          formData.contextId === c.id
                      )
                      .map((ctx) => (
                        <option key={ctx.id} value={ctx.id}>
                          {ctx.type === 'Project' ? `[Project] ${ctx.name}` : ctx.name}{' '}
                          {ctx.status === 'Completed' ? '(Completed)' : ''}
                        </option>
                      ))}
                  </Select>
                  {formData.type === 'Expense' &&
                    normalizeCategory(formData.category) === '🛠️ Home, Tech & Equipment' && (
                      <p className="text-xs text-sky-700 dark:text-sky-400">
                        Tip: Link this purchase to a <strong>Project</strong> (like Room Setup) to track it against your project cap without distorting monthly budgets, and optionally declare durable gear as a Physical Asset below.
                      </p>
                    )}
                </div>
              )}
              <div className="space-y-2">
                <label className="text-sm font-medium">Notes / Merchant</label>
                <Input
                  disabled={!isEditable || isPayroll}
                  value={formData.notes}
                  onChange={(event) => setFormData({ ...formData, notes: event.target.value })}
                  placeholder="Optional details or merchant name"
                />
              </div>

              {formData.type === 'Expense' && (
                <div className="space-y-3">
                  {/* Moroccan Medical Insurance Coverage (Dedicated for 🩺 Health & Medical) */}
                  {isMedicalExpense && (
                    <MedicalClaimSection
                      amountPaid={totalExpenseAmount}
                      transactionDate={formData.transaction_date}
                      profile={medicalProfile}
                      hasSavedPlan={hasSavedMedicalPlan}
                      onChangeProfile={handleUpdateMedicalProfile}
                      savingProfile={savingMedicalPlan}
                      careType={medicalCareType}
                      onChangeCareType={setMedicalCareType}
                      settlementMode={medicalSettlementMode}
                      onChangeSettlementMode={setMedicalSettlementMode}
                      medicineTier={medicalMedicineTier}
                      onChangeMedicineTier={setMedicalMedicineTier}
                      nonReimbursableAmountInput={medicalNonReimbursableInput}
                      onChangeNonReimbursableAmount={setMedicalNonReimbursableInput}
                      coveragePendingVerification={medicalCoveragePendingVerification}
                      onChangeCoveragePendingVerification={setMedicalCoveragePendingVerification}
                      reimbursementOverride={medicalReimbursementOverride}
                      onChangeReimbursementOverride={setMedicalReimbursementOverride}
                      transactions={transactions}
                      editingTransactionId={transaction?.id}
                      disabled={!isEditable}
                    />
                  )}

                  {/* 0. Multi-Category Split (Allocate 1 expense across multiple budget categories) */}
                  <div className="space-y-3 rounded-xl border border-indigo-100 dark:border-indigo-900/40 bg-indigo-50/30 dark:bg-indigo-950/20 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          disabled={!isEditable}
                          type="checkbox"
                          checked={isCategorySplit}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            setIsCategorySplit(checked);
                            if (checked) {
                              const totalAmt = Number.parseFloat(formData.amount) || 0;
                              const firstCat = formData.category || '🛒 Groceries';
                              const secondCat =
                                firstCat === '🏠 Household & Family'
                                  ? '🛒 Groceries'
                                  : '🏠 Household & Family';
                              const half = totalAmt > 0 ? (totalAmt / 2).toFixed(2) : '';
                              setCategorySplitLines((prev) =>
                                prev.some((l) => Number.parseFloat(l.amount) > 0)
                                  ? prev
                                  : [
                                      { category: firstCat, amount: half },
                                      {
                                        category: secondCat,
                                        amount: totalAmt > 0 ? (totalAmt - Number(half)).toFixed(2) : '',
                                      },
                                    ],
                              );
                            }
                          }}
                          className="rounded border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                        />
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
                          <Layers className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                          Split across categories
                        </span>
                      </label>
                      {isCategorySplit && (
                        <span className="text-xs font-mono tabular-nums font-medium text-indigo-700 dark:text-indigo-300">
                          {(() => {
                            const allocated = categorySplitLines.reduce(
                              (sum, l) => sum + (Number.parseFloat(l.amount) || 0),
                              0,
                            );
                            const remaining = Number((totalExpenseAmount - allocated).toFixed(2));
                            return Math.abs(remaining) <= 0.02
                              ? 'Balanced'
                              : remaining > 0
                              ? `${remaining.toFixed(2)} MAD left`
                              : `${Math.abs(remaining).toFixed(2)} MAD over`;
                          })()}
                        </span>
                      )}
                    </div>

                    {isCategorySplit && (
                      <div className="space-y-2.5 pt-1">
                        <p className="text-[11px] text-gray-600 dark:text-gray-400">
                          Allocate one receipt (e.g. Marjane) across multiple budget categories while keeping a single balanced ledger entry.
                        </p>
                        {categorySplitLines.map((line, index) => (
                          <div
                            key={index}
                            className="flex items-center gap-2 bg-white dark:bg-gray-900 p-2 rounded-lg border border-gray-200 dark:border-gray-800"
                          >
                            <Select
                              disabled={!isEditable}
                              value={line.category}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCategorySplitLines((prev) =>
                                  prev.map((item, i) => (i === index ? { ...item, category: val } : item)),
                                );
                              }}
                              className="flex-1 text-xs"
                            >
                              {expenseCategories.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </Select>
                            <Input
                              type="number"
                              step="0.01"
                              min="0.01"
                              disabled={!isEditable}
                              placeholder="MAD"
                              value={line.amount}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCategorySplitLines((prev) =>
                                  prev.map((item, i) => (i === index ? { ...item, amount: val } : item)),
                                );
                              }}
                              className="w-28 text-xs font-mono"
                            />
                            {categorySplitLines.length > 2 && (
                              <button
                                type="button"
                                disabled={!isEditable}
                                aria-label={`Remove category line ${index + 1}`}
                                onClick={() =>
                                  setCategorySplitLines((prev) => prev.filter((_, i) => i !== index))
                                }
                                className="p-1.5 rounded-md text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            disabled={!isEditable}
                            onClick={() =>
                              setCategorySplitLines((prev) => [
                                ...prev,
                                { category: '📦 Others', amount: '' },
                              ])
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" /> Add category line
                          </button>
                          <button
                            type="button"
                            disabled={!isEditable || totalExpenseAmount <= 0}
                            onClick={() => {
                              const othersSum = categorySplitLines
                                .slice(0, -1)
                                .reduce((sum, l) => sum + (Number.parseFloat(l.amount) || 0), 0);
                              const rem = Math.max(0, Number((totalExpenseAmount - othersSum).toFixed(2)));
                              setCategorySplitLines((prev) =>
                                prev.map((item, i) =>
                                  i === prev.length - 1 ? { ...item, amount: rem.toFixed(2) } : item,
                                ),
                              );
                            }}
                            className="text-xs font-medium text-gray-600 dark:text-gray-300 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                          >
                            Auto-fill remainder
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 1. Split / Reimbursable (Others Owe You) */}
                  <div className="space-y-4 rounded-xl border border-blue-100 dark:border-blue-900/40 bg-blue-50/30 dark:bg-blue-950/20 p-4">
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          disabled={!isEditable}
                          type="checkbox"
                          checked={isSplit}
                          onChange={(event) => {
                            setIsSplit(event.target.checked);
                            if (event.target.checked && splits.length === 0) {
                              setSplits([{ reimbursable_amount: '', linked_contact_name: '' }]);
                            }
                          }}
                          className="rounded border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-blue-600 focus:ring-blue-500 h-4 w-4"
                        />
                        <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                          Split / Reimbursable (Others Owe You)
                        </span>
                      </label>
                      {isSplit && (
                        <span className="text-xs font-medium text-blue-700 dark:text-blue-300">
                          {splits.length} {splits.length === 1 ? 'person' : 'people'}
                        </span>
                      )}
                    </div>

                    {isSplit && (
                      <div className="space-y-3 pt-1">
                        <div className="space-y-2.5">
                          {splits.map((split, index) => (
                            <div
                              key={index}
                              className="flex items-start gap-2 bg-white dark:bg-gray-900 p-2.5 rounded-lg border border-gray-200 dark:border-gray-800 shadow-xs"
                            >
                              <div className="flex-1 space-y-1">
                                <label className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                                  Who owes you? (Person #{index + 1})
                                </label>
                                <Input
                                  required
                                  disabled={!isEditable}
                                  value={split.linked_contact_name}
                                  onChange={(e) =>
                                    updateSplit(index, 'linked_contact_name', e.target.value)
                                  }
                                  placeholder="Contact name (e.g. Omar, Sarah)"
                                  className="h-9 text-sm"
                                />
                              </div>
                              <div className="w-32 sm:w-36 space-y-1">
                                <label className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                                  Amount (MAD)
                                </label>
                                <Input
                                  required
                                  type="number"
                                  min="0.01"
                                  max={formData.amount || undefined}
                                  step="0.01"
                                  disabled={!isEditable}
                                  value={split.reimbursable_amount}
                                  onChange={(e) =>
                                    updateSplit(index, 'reimbursable_amount', e.target.value)
                                  }
                                  placeholder="0.00"
                                  className="h-9 text-sm font-medium"
                                />
                              </div>
                              {splits.length > 1 && (
                                <button
                                  type="button"
                                  disabled={!isEditable}
                                  onClick={() => removeSplit(index)}
                                  className="mt-6 p-1.5 text-gray-400 hover:text-red-600 dark:hover:text-red-400 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                                  title="Remove split"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!isEditable}
                            onClick={addSplit}
                            className="text-xs h-8 bg-white dark:bg-gray-900 border-dashed hover:border-solid shadow-xs"
                          >
                            <Plus className="h-3.5 w-3.5 mr-1" /> Add Another Person
                          </Button>

                          {formData.amount && Number.parseFloat(formData.amount) > 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={!isEditable}
                              onClick={splitEqually}
                              className="text-xs h-8 text-blue-600 dark:text-blue-400 hover:bg-blue-100/50 dark:hover:bg-blue-900/30"
                              title={`Split equally among ${splits.length + 1} people (you + ${splits.length} other${splits.length === 1 ? '' : 's'})`}
                            >
                              <Users className="h-3.5 w-3.5 mr-1" /> Split Equally
                            </Button>
                          )}
                        </div>

                        {/* Summary Calculation Bar */}
                        <div className="rounded-lg bg-gray-100/80 dark:bg-gray-800/80 p-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between text-gray-600 dark:text-gray-400">
                            <span>Paid from Wallet:</span>
                            <span className="font-semibold text-gray-900 dark:text-gray-100">
                              {totalExpenseAmount.toFixed(2)} MAD
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-blue-600 dark:text-blue-400">
                            <span>Total Reimbursable (Owed to You):</span>
                            <span className="font-semibold">
                              -{totalReimbursable.toFixed(2)} MAD
                            </span>
                          </div>
                          <div className="border-t border-gray-200 dark:border-gray-700 pt-1.5 flex items-center justify-between font-semibold">
                            <span className="text-gray-800 dark:text-gray-200">
                              Your Share (Net Cost):
                            </span>
                            <span
                              className={
                                totalReimbursable > totalExpenseAmount
                                  ? 'text-red-600'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }
                            >
                              {myNetExpense.toFixed(2)} MAD
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 2. Uncompleted / Partial Payment (Paid Part Now — I Still Owe Remainder) */}
                  <div className="space-y-3.5 rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 p-4">
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          disabled={!isEditable}
                          type="checkbox"
                          checked={isPartialPayment}
                          onChange={(event) => handleTogglePartialPayment(event.target.checked)}
                          className="rounded border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-amber-600 focus:ring-amber-500 h-4 w-4"
                        />
                        <div>
                          <span className="text-sm font-semibold text-gray-900 dark:text-gray-100 block leading-tight">
                            Uncompleted / Partial Payment (I Still Owe Part)
                          </span>
                          <span className="text-[11px] text-gray-500 dark:text-gray-400 block">
                            Paid half or part now, and still owe the remaining balance
                          </span>
                        </div>
                      </label>
                      {isPartialPayment && (
                        <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      )}
                    </div>

                    {isPartialPayment && (
                      <div className="space-y-3 pt-1">
                        {/* Quick Split Presets */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400 mr-1 flex items-center gap-1">
                            <Percent className="w-3 h-3" /> Quick Split:
                          </span>
                          <button
                            type="button"
                            onClick={() => applyPartialPreset(0.5)}
                            className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-white dark:bg-gray-900 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100/60 transition-colors"
                          >
                            Paid 50% (Half) / Owe 50%
                          </button>
                          <button
                            type="button"
                            onClick={() => applyPartialPreset(0.25)}
                            className="text-[11px] font-medium px-2 py-1 rounded-md bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 transition-colors"
                          >
                            Paid 25% / Owe 75%
                          </button>
                          <button
                            type="button"
                            onClick={() => applyPartialPreset(0.75)}
                            className="text-[11px] font-medium px-2 py-1 rounded-md bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 transition-colors"
                          >
                            Paid 75% / Owe 25%
                          </button>
                        </div>

                        {/* Total Bill, Paid Now, Still Owed */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white dark:bg-gray-900 p-3 rounded-lg border border-gray-200 dark:border-gray-800">
                          <div className="space-y-1">
                            <label className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
                              Total Bill / Full Cost
                            </label>
                            <Input
                              type="number"
                              step="0.01"
                              min="0.01"
                              disabled={!isEditable}
                              value={totalBillInput}
                              onChange={(e) => handleTotalBillChange(e.target.value)}
                              placeholder="0.00"
                              className="h-9 text-sm font-medium"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              Paid Now (From Wallet)
                            </label>
                            <Input
                              type="number"
                              step="0.01"
                              min="0.01"
                              disabled={!isEditable}
                              value={formData.amount}
                              onChange={(e) => handlePaidNowChange(e.target.value)}
                              placeholder="0.00"
                              className="h-9 text-sm font-semibold"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Still Owed (You Owe)
                            </label>
                            <Input
                              required
                              type="number"
                              step="0.01"
                              min="0.01"
                              disabled={!isEditable}
                              value={unpaidAmountInput}
                              onChange={(e) => handleUnpaidAmountChange(e.target.value)}
                              placeholder="0.00"
                              className="h-9 text-sm font-semibold"
                            />
                          </div>
                        </div>

                        {/* Creditor Name & Optional Due Date */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <label className="text-[11px] font-medium text-gray-700 dark:text-gray-300">
                              Who do you still owe?
                            </label>
                            <Input
                              required
                              disabled={!isEditable}
                              value={unpaidContactName}
                              onChange={(e) => setUnpaidContactName(e.target.value)}
                              placeholder="Person, merchant, or shop name"
                              className="h-9 text-sm"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] font-medium text-gray-700 dark:text-gray-300">
                              Due Date for Remainder (Optional)
                            </label>
                            <Input
                              type="date"
                              disabled={!isEditable}
                              value={unpaidDueDate}
                              onChange={(e) => setUnpaidDueDate(e.target.value)}
                              className="h-9 text-sm"
                            />
                          </div>
                        </div>

                        {/* Partial Payment Summary Card */}
                        <div className="rounded-lg bg-amber-100/50 dark:bg-amber-900/20 border border-amber-200/60 dark:border-amber-800/40 p-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between text-gray-700 dark:text-gray-300">
                            <span>Full Purchase / Bill Total:</span>
                            <span className="font-bold text-gray-900 dark:text-white">
                              {computedTotalBill.toFixed(2)} MAD
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
                            <span>Paid Now (Deducted from Wallet):</span>
                            <span className="font-semibold">
                              -{totalExpenseAmount.toFixed(2)} MAD
                            </span>
                          </div>
                          <div className="border-t border-amber-200/70 dark:border-amber-800/50 pt-1.5 flex items-center justify-between font-semibold text-amber-800 dark:text-amber-300">
                            <span>Remaining Balance You Still Owe:</span>
                            <span>
                              {unpaidNumeric.toFixed(2)} MAD
                              {unpaidContactName.trim() ? ` → ${unpaidContactName.trim()}` : ''}
                            </span>
                          </div>
                          <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 pt-0.5">
                            Only <strong>{totalExpenseAmount.toFixed(2)} MAD</strong> is deducted from
                            your wallet today, and a <strong>{unpaidNumeric.toFixed(2)} MAD</strong>{' '}
                            Payable debt is automatically tracked in <strong>Debts (You Owe)</strong>.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Option 3: Declare Purchase as Physical / External Asset (Net Worth) */}
                  {!isEditing && (
                    <div
                      className={`space-y-3 rounded-xl border p-4 transition-colors ${
                        declareAsAsset
                          ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-800/70 dark:bg-emerald-950/20'
                          : 'border-gray-200 dark:border-gray-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start space-x-2.5">
                          <input
                            type="checkbox"
                            id="declareAsAsset"
                            disabled={!isEditable}
                            checked={declareAsAsset}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setDeclareAsAsset(checked);
                              if (checked) {
                                if (!assetName.trim() && formData.notes.trim()) {
                                  setAssetName(formData.notes.trim());
                                }
                                const defaultVal =
                                  isPartialPayment && computedTotalBill > 0
                                    ? computedTotalBill
                                    : Number.parseFloat(formData.amount) || 0;
                                if (!assetValuationInput && defaultVal > 0) {
                                  setAssetValuationInput(String(defaultVal));
                                }
                              }
                            }}
                            className="mt-0.5 h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-600 dark:border-gray-700 dark:bg-gray-900"
                          />
                          <div>
                            <label
                              htmlFor="declareAsAsset"
                              className="text-sm font-semibold text-gray-900 dark:text-gray-100 flex items-center gap-1.5 cursor-pointer"
                            >
                              <Landmark className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                              Also Declare as Physical / External Asset (Net Worth)
                            </label>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                              Bought hardware, gold, a vehicle, appliance, or property? Automatically
                              register it in External Wealth so your Net Worth reflects the asset you own.
                            </p>
                          </div>
                        </div>
                      </div>

                      {declareAsAsset && (
                        <div className="space-y-3 pt-2 border-t border-emerald-200/60 dark:border-emerald-800/50 animate-in fade-in">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="space-y-1">
                              <label className="text-[11px] font-medium text-gray-700 dark:text-gray-300">
                                Asset Name / Item Purchased
                              </label>
                              <Input
                                value={assetName}
                                onChange={(e) => setAssetName(e.target.value)}
                                placeholder={formData.notes.trim() || 'e.g. MacBook Pro, Gold Coin, Car'}
                                className="h-9 text-sm"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] font-medium text-gray-700 dark:text-gray-300">
                                Asset Class / Category
                              </label>
                              <Select
                                value={assetCategory}
                                onChange={(e) => setAssetCategory(e.target.value)}
                                className="h-9 text-sm"
                              >
                                <option value="Electronics & Equipment">Electronics &amp; Equipment</option>
                                <option value="Vehicle">Vehicle / Transport Asset</option>
                                <option value="Property">Real Estate / Property</option>
                                <option value="Jewelry & Gold">Jewelry, Gold &amp; Bullion</option>
                                <option value="Collectibles">Watch / Art / Collectibles</option>
                                <option value="Private Equity / Business">Business / Equipment Investment</option>
                                <option value="Other Asset">Other Physical Asset</option>
                              </Select>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                            <div className="space-y-1">
                              <label className="text-[11px] font-medium text-gray-700 dark:text-gray-300">
                                Asset Valuation in Net Worth (MAD)
                              </label>
                              <Input
                                type="number"
                                step="0.01"
                                min="0.01"
                                value={assetValuationInput}
                                onChange={(e) => setAssetValuationInput(e.target.value)}
                                placeholder={
                                  (isPartialPayment && computedTotalBill > 0
                                    ? computedTotalBill
                                    : Number.parseFloat(formData.amount) || 0
                                  ).toFixed(2)
                                }
                                className="h-9 text-sm font-mono font-semibold"
                              />
                            </div>
                            <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 pt-4 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={assetIsLiquid}
                                onChange={(e) => setAssetIsLiquid(e.target.checked)}
                                className="rounded border-gray-300 text-emerald-600 focus:ring-emerald-600"
                              />
                              <span>Liquid / easily convertible to cash (e.g. gold)</span>
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {error && (
                <p className="text-sm text-red-600 dark:text-red-400" role="alert">
                  {error}
                </p>
              )}

              {confirmDelete && (
                <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3.5 space-y-2.5 animate-in fade-in">
                  <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-300">
                    <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                    Permanently delete this transaction? This will update your wallet balance.
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isDeleting}
                      onClick={() => setConfirmDelete(false)}
                      className="text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isDeleting}
                      onClick={handleDelete}
                      className="bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
                    >
                      {isDeleting ? 'Deleting...' : 'Yes, Delete'}
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2 pt-2">
                {!isEditing &&
                  (formData.type === 'Expense' ||
                    formData.type === 'Income' ||
                    formData.type === 'Transfer') && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={loading || savingTemplate || !isEditable}
                      onClick={() => handleSaveCurrentAsTemplate()}
                      className="text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
                    >
                      <BookmarkPlus className="mr-2 h-4 w-4" />
                      {savingTemplate ? 'Saving...' : 'Save as Template'}
                    </Button>
                  )}
                {isEditing && !isPayroll && onDelete && !confirmDelete && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={loading || isDeleting || !isEditable}
                    onClick={() => setConfirmDelete(true)}
                    className="text-red-600 border-red-200 hover:bg-red-50 hover:text-red-700 dark:border-red-900/50 dark:hover:bg-red-950/20"
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete
                  </Button>
                )}
                <Button
                  type="submit"
                  className="flex-1"
                  aria-busy={loading}
                  disabled={loading || isDeleting || !isEditable}
                >
                  {loading ? 'Saving...' : isEditing ? 'Save Changes' : 'Save Transaction'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
