import type { Dispatch, SetStateAction } from 'react';
import { dashboardService } from '../../../services/api/dashboardService';
import type { InvestmentsData } from '../../../types';

interface UseWalletContextBudgetActionsParams {
  token: string | null;
  isAdvancedTier: boolean;
  refreshLedger: () => Promise<void>;
  setIsSaving: Dispatch<SetStateAction<boolean>>;
  setContexts: Dispatch<SetStateAction<any[]>>;
  setInvestmentsData: Dispatch<SetStateAction<InvestmentsData | null>>;
  setHasInvestments: Dispatch<SetStateAction<boolean>>;
}

export function useWalletContextBudgetActions({
  token,
  isAdvancedTier,
  refreshLedger,
  setIsSaving,
  setContexts,
  setInvestmentsData,
  setHasInvestments,
}: UseWalletContextBudgetActionsParams) {
  const handleDeleteTransaction = async (txId: string) => {
    try {
      await dashboardService.deleteTransaction(txId, token);
      await refreshLedger();
    } catch (e: any) {
      console.error('Error deleting transaction:', e);
      throw e;
    }
  };

  const handleSaveCategoryBudget = async (
    category: string,
    year: number,
    month: number,
    amount: number
  ) => {
    await dashboardService.saveCategoryBudget({ category, year, month, amount }, token);
    await refreshLedger();
  };

  const handleSaveCategoryBudgetsBatch = async (
    budgets: { category: string; year: number; month: number; amount: number }[]
  ) => {
    await dashboardService.saveCategoryBudgetsBatch(budgets, token);
    await refreshLedger();
  };

  const handleCopyPreviousMonthBudgets = async (year: number, month: number) => {
    const result = await dashboardService.copyPreviousMonthBudgets(year, month, token);
    await refreshLedger();
    return result.copied;
  };

  const handleClearCategoryBudgetsMonth = async (year: number, month: number) => {
    const result = await dashboardService.clearCategoryBudgetsMonth(year, month, token);
    await refreshLedger();
    return result.count;
  };

  const handleDeleteCategoryBudget = async (id: string) => {
    await dashboardService.deleteCategoryBudget(id, token);
    await refreshLedger();
  };

  const handleCreatePayroll = async (
    scheduledFor: string,
    amount: number,
    walletId?: string | null
  ) => {
    await dashboardService.createPayroll(
      { scheduledFor, amount, ...(walletId ? { walletId } : {}) },
      token
    );
    await refreshLedger();
  };

  const handleUpdatePayroll = async (
    payrollId: string,
    payload: { scheduledFor?: string; amount?: number; walletId?: string | null }
  ) => {
    await dashboardService.updatePayroll(payrollId, payload, token);
    await refreshLedger();
  };

  const handleDeletePayroll = async (payrollId: string) => {
    await dashboardService.deletePayroll(payrollId, token);
    await refreshLedger();
  };

  const handleCreateWallet = async (payload: {
    name: string;
    type: 'Bank' | 'Cash' | 'Savings' | 'Investment';
    isMain?: boolean;
    initialBalance?: number;
  }) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const created = await dashboardService.createWallet(payload, token);
      await refreshLedger();
      if (payload.type === 'Investment' && isAdvancedTier) {
        const invData = await dashboardService.getInvestmentsData(token).catch(() => null);
        if (invData) {
          setInvestmentsData(invData);
          setHasInvestments(true);
        }
      }
      return created;
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateWallet = async (
    id: string,
    payload: {
      name?: string;
      type?: 'Bank' | 'Cash' | 'Savings' | 'Investment';
      isMain?: boolean;
      initialBalance?: number;
    }
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const updated = await dashboardService.updateWallet(id, payload, token);
      await refreshLedger();
      return updated;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteWallet = async (id: string, reassignToWalletId?: string) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.deleteWallet(id, reassignToWalletId, token);
      await refreshLedger();
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateContext = async (context: any) => {
    try {
      const created = await dashboardService.createContext(context, token);
      setContexts((prev) => [created, ...prev]);
    } catch (error) {
      console.error('Error creating context', error);
      throw error;
    }
  };

  const handleUpdateContext = async (id: string, updates: any) => {
    try {
      const updated = await dashboardService.updateContext(id, updates, token);
      setContexts((prev) => prev.map((c) => (c.id === id ? updated : c)));
    } catch (error) {
      console.error('Error updating context', error);
      throw error;
    }
  };

  const handleDeleteContext = async (id: string) => {
    try {
      await dashboardService.deleteContext(id, token);
      setContexts((prev) => prev.filter((c) => c.id !== id));
      // Re-fetch ledger transactions because some might have had contextId nullified
      await refreshLedger();
    } catch (error) {
      console.error('Error deleting context', error);
      throw error;
    }
  };

  const handleLinkTransactionsToContext = async (
    transactionIds: string[],
    contextId: string | null
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.linkTransactionsToContext(
        transactionIds,
        contextId,
        token
      );
      await refreshLedger();
      return res;
    } catch (error) {
      console.error('Error linking transactions to context:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  return {
    handleDeleteTransaction,
    handleSaveCategoryBudget,
    handleSaveCategoryBudgetsBatch,
    handleCopyPreviousMonthBudgets,
    handleClearCategoryBudgetsMonth,
    handleDeleteCategoryBudget,
    handleCreatePayroll,
    handleUpdatePayroll,
    handleDeletePayroll,
    handleCreateWallet,
    handleUpdateWallet,
    handleDeleteWallet,
    handleCreateContext,
    handleUpdateContext,
    handleDeleteContext,
    handleLinkTransactionsToContext,
  };
}
