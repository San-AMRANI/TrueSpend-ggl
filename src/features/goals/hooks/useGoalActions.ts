import { useMemo, type Dispatch, type SetStateAction } from 'react';
import { dashboardService } from '../../../services/api/dashboardService';
import type { Goal, KPI } from '../../../types';

interface UseGoalActionsParams {
  token: string | null;
  goals: Goal[];
  kpis: KPI | null;
  setGoals: Dispatch<SetStateAction<Goal[]>>;
  setIsSaving: Dispatch<SetStateAction<boolean>>;
  refreshLedger: () => Promise<void>;
}

export function useGoalActions({
  token,
  goals,
  kpis,
  setGoals,
  setIsSaving,
  refreshLedger,
}: UseGoalActionsParams) {
  const handleCreateGoal = async (payload: {
    name: string;
    targetAmount: number;
    currentAmount?: number;
    walletId?: string | null;
    autoSyncBalance?: boolean;
    deadline?: string | null;
    category?: string;
    notes?: string;
  }) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.createGoal(payload, token);
      const goalData = await dashboardService.getGoals(token);
      setGoals(goalData || []);
      return res;
    } catch (error) {
      console.error('Error creating goal:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateGoal = async (
    id: string,
    payload: {
      name?: string;
      targetAmount?: number;
      currentAmount?: number;
      walletId?: string | null;
      autoSyncBalance?: boolean;
      deadline?: string | null;
      category?: string;
      notes?: string;
    }
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.updateGoal(id, payload, token);
      const goalData = await dashboardService.getGoals(token);
      setGoals(goalData || []);
      return res;
    } catch (error) {
      console.error('Error updating goal:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  const handleContributeToGoal = async (
    id: string,
    payload: {
      amount: number;
      walletId?: string;
      destinationWalletId?: string;
      note?: string;
      date?: string;
    }
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.contributeToGoal(id, payload, token);
      const [goalData] = await Promise.all([
        dashboardService.getGoals(token),
        refreshLedger(),
      ]);
      setGoals(goalData || []);
      return res;
    } catch (error) {
      console.error('Error contributing to goal:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  const handleWithdrawFromGoal = async (
    id: string,
    payload: {
      amount: number;
      walletId?: string;
      destinationWalletId?: string;
      note?: string;
      date?: string;
    }
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.withdrawFromGoal(id, payload, token);
      const [goalData] = await Promise.all([
        dashboardService.getGoals(token),
        refreshLedger(),
      ]);
      setGoals(goalData || []);
      return res;
    } catch (error) {
      console.error('Error withdrawing from goal:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteGoal = async (id: string) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.deleteGoal(id, token);
      const goalData = await dashboardService.getGoals(token);
      setGoals(goalData || []);
      return res;
    } catch (error) {
      console.error('Error deleting goal:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  const syncedGoals = useMemo(() => {
    if (!goals) return [];
    if (!kpis?.accounts) return goals;
    const walletMap = new Map(kpis.accounts.map((w) => [w.id, w.balance]));
    return goals.map((g) => {
      if (g.autoSyncBalance && g.walletId && walletMap.has(g.walletId)) {
        return {
          ...g,
          currentAmount: String(Math.max(0, walletMap.get(g.walletId)!)),
        };
      }
      return g;
    });
  }, [goals, kpis?.accounts]);

  return {
    syncedGoals,
    handleCreateGoal,
    handleUpdateGoal,
    handleContributeToGoal,
    handleWithdrawFromGoal,
    handleDeleteGoal,
  };
}
