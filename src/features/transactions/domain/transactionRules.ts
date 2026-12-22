import {
  addMoney,
  divMoney,
  mulMoney,
  parseMoneyValue,
  subMoney,
  sumMoney,
  toDbNumericString,
} from '../../../lib/money';

export interface ReimbursableSplitDraft {
  reimbursable_amount: string;
  linked_contact_name: string;
}

export interface ReimbursableSummary {
  totalExpenseAmount: number;
  totalReimbursable: number;
  myNetExpense: number;
}

export interface PartialPaymentCalculation {
  totalBill: string;
  paidNow: string;
  unpaid: string;
}

export interface TransactionFormValidationInput {
  type: string;
  amount: string | number;
  walletId?: string | null;
  toWalletId?: string | null;
  isSplit: boolean;
  splits: ReadonlyArray<ReimbursableSplitDraft>;
  isPartialPayment: boolean;
  unpaidAmountInput: string | number;
  unpaidContactName: string;
  loanContactName: string;
  loanGivenContactName: string;
  currency?: string;
}

export interface TransactionFormValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Computes each friend's equal share for a shared expense (user + `splitCount` friends).
 * Returns a fixed 2-decimal string or null if input is invalid.
 */
export function computeEqualFriendSplits(
  amountInput: string | number,
  splitCount: number
): string | null {
  const amount = parseMoneyValue(amountInput);
  if (amount <= 0 || !Number.isInteger(splitCount) || splitCount <= 0) {
    return null;
  }
  const totalPeople = splitCount + 1;
  const share = divMoney(amount, totalPeople, 2);
  return toDbNumericString(share, 2);
}

/**
 * Computes total expense, total reimbursable amount across friend splits, and net personal expense
 * using decimal-safe minor-unit arithmetic.
 */
export function computeReimbursableSummary(
  amountInput: string | number,
  splits: ReadonlyArray<ReimbursableSplitDraft>,
  isSplit: boolean
): ReimbursableSummary {
  const totalExpenseAmount = Math.max(0, parseMoneyValue(amountInput));
  const totalReimbursable = isSplit
    ? sumMoney(
        splits.map((s) => {
          const val = parseMoneyValue(s.reimbursable_amount);
          return val > 0 ? val : 0;
        }),
        2
      )
    : 0;
  const myNetExpense = Math.max(0, subMoney(totalExpenseAmount, totalReimbursable, 2));
  return {
    totalExpenseAmount,
    totalReimbursable,
    myNetExpense,
  };
}

/**
 * Computes the default 50/50 split when enabling Partial Payment on an expense.
 */
export function computePartialPaymentFromToggle(
  currentAmountInput: string | number,
  existingUnpaidInput: string
): PartialPaymentCalculation | null {
  const currentAmt = parseMoneyValue(currentAmountInput);
  if (currentAmt <= 0 || existingUnpaidInput.trim() !== '') {
    return null;
  }
  const paidHalf = divMoney(currentAmt, 2, 2);
  const unpaidHalf = subMoney(currentAmt, paidHalf, 2);
  return {
    totalBill: toDbNumericString(currentAmt, 2),
    paidNow: toDbNumericString(paidHalf, 2),
    unpaid: toDbNumericString(unpaidHalf, 2),
  };
}

/**
 * Recalculates unpaid (and optionally paidNow) when the user edits Total Bill.
 */
export function computePartialPaymentFromTotal(
  totalInput: string | number,
  paidInput: string | number
): { paidNow?: string; unpaid: string } | null {
  const total = parseMoneyValue(totalInput);
  const paid = parseMoneyValue(paidInput);
  if (total <= 0) return null;

  if (total > paid && paid > 0) {
    return { unpaid: toDbNumericString(subMoney(total, paid, 2), 2) };
  }
  if (paid === 0) {
    const paidHalf = divMoney(total, 2, 2);
    const unpaidHalf = subMoney(total, paidHalf, 2);
    return {
      paidNow: toDbNumericString(paidHalf, 2),
      unpaid: toDbNumericString(unpaidHalf, 2),
    };
  }
  return null;
}

/**
 * Recalculates unpaid or total bill when the user edits Paid Now while in partial-payment mode.
 */
export function computePartialPaymentFromPaid(
  paidInput: string | number,
  totalInput: string | number,
  unpaidInput: string | number
): { totalBill?: string; unpaid?: string } | null {
  const paid = parseMoneyValue(paidInput);
  const total = parseMoneyValue(totalInput);
  const unpaid = parseMoneyValue(unpaidInput);

  if (total > paid) {
    return { unpaid: toDbNumericString(subMoney(total, paid, 2), 2) };
  }
  if (unpaid > 0) {
    return { totalBill: toDbNumericString(addMoney(paid, unpaid, 2), 2) };
  }
  return null;
}

/**
 * Recalculates total bill when the user edits Remaining Unpaid.
 */
export function computePartialPaymentFromUnpaid(
  unpaidInput: string | number,
  paidInput: string | number
): { totalBill: string } | null {
  const unpaid = parseMoneyValue(unpaidInput);
  const paid = parseMoneyValue(paidInput);
  if (paid > 0 || unpaid > 0) {
    return { totalBill: toDbNumericString(addMoney(paid, unpaid, 2), 2) };
  }
  return null;
}

/**
 * Applies a partial-payment preset ratio (e.g. 0.25, 0.5, 0.75 paid now) with exact centime conservation.
 */
export function computePartialPaymentPreset(
  totalInput: string | number,
  paidInput: string | number,
  unpaidInput: string | number,
  paidRatio: number
): PartialPaymentCalculation | null {
  const parsedTotal = parseMoneyValue(totalInput);
  const baseTotal =
    parsedTotal > 0
      ? parsedTotal
      : addMoney(parseMoneyValue(paidInput), parseMoneyValue(unpaidInput), 2);
  if (baseTotal <= 0 || !Number.isFinite(paidRatio) || paidRatio <= 0 || paidRatio >= 1) {
    return null;
  }
  const nextPaid = mulMoney(baseTotal, paidRatio, 2);
  const nextUnpaid = subMoney(baseTotal, nextPaid, 2);
  return {
    totalBill: toDbNumericString(baseTotal, 2),
    paidNow: toDbNumericString(nextPaid, 2),
    unpaid: toDbNumericString(nextUnpaid, 2),
  };
}

/**
 * Validates core transaction form invariants prior to submission.
 */
export function validateTransactionFormInput(
  input: TransactionFormValidationInput
): TransactionFormValidationResult {
  const currency = input.currency || 'MAD';
  const amount = parseMoneyValue(input.amount);
  if (amount <= 0) {
    return {
      valid: false,
      error: 'Enter the amount paid now (must be greater than zero).',
    };
  }

  if (input.type === 'Transfer' && input.toWalletId && input.walletId === input.toWalletId) {
    return {
      valid: false,
      error: 'Source and destination wallets must be different.',
    };
  }

  if (input.type === 'Expense' && input.isSplit) {
    const validSplits = input.splits.filter(
      (s) => s.linked_contact_name.trim() || parseMoneyValue(s.reimbursable_amount) > 0
    );
    if (validSplits.length === 0) {
      return {
        valid: false,
        error: 'Please specify at least one person and their reimbursable amount.',
      };
    }
    for (let i = 0; i < validSplits.length; i++) {
      const s = validSplits[i];
      const amt = parseMoneyValue(s.reimbursable_amount);
      if (!s.linked_contact_name.trim()) {
        return {
          valid: false,
          error: `Please enter the name for split #${i + 1}.`,
        };
      }
      if (amt <= 0) {
        return {
          valid: false,
          error: `Reimbursable amount for ${s.linked_contact_name || `split #${i + 1}`} must be greater than zero.`,
        };
      }
    }
    const { totalReimbursable } = computeReimbursableSummary(amount, validSplits, true);
    if (totalReimbursable > amount) {
      return {
        valid: false,
        error: `Total reimbursable amount (${toDbNumericString(totalReimbursable, 2)} ${currency}) cannot exceed the amount paid now (${toDbNumericString(amount, 2)} ${currency}).`,
      };
    }
  }

  if (input.type === 'Expense' && input.isPartialPayment) {
    const unpaid = parseMoneyValue(input.unpaidAmountInput);
    if (unpaid <= 0) {
      return {
        valid: false,
        error: 'Please enter the remaining unpaid amount you still owe.',
      };
    }
    if (!input.unpaidContactName.trim()) {
      return {
        valid: false,
        error: 'Please enter who you still owe for the remaining unpaid balance.',
      };
    }
  }

  if (input.type === 'Loan Received' && !input.loanContactName.trim()) {
    return {
      valid: false,
      error: 'Enter the person you need to repay.',
    };
  }

  if (input.type === 'Loan Given' && !input.loanGivenContactName.trim()) {
    return {
      valid: false,
      error: 'Enter the person you lent money to.',
    };
  }

  return { valid: true };
}

/**
 * Resolves the canonical ledger category assigned when submitting a transaction.
 */
export function resolveAssignedTransactionCategory(
  type: string,
  selectedCategory: string,
  destinationWalletType?: string | null
): string {
  if (type === 'Loan Received') {
    return '🤝 Loan Received';
  }
  if (type === 'Loan Given') {
    return '🤝 Loan Given';
  }
  if (type === 'Transfer') {
    const destType = destinationWalletType?.toLowerCase();
    if (destType === 'investment') {
      return '📈 Investments';
    }
    if (destType === 'savings') {
      return '🛟 Emergency & goals Fund';
    }
    if (
      !selectedCategory ||
      selectedCategory === '📈 Investments' ||
      selectedCategory === '🛟 Emergency & goals Fund'
    ) {
      return '🔄 Transfer';
    }
  }
  return selectedCategory;
}
