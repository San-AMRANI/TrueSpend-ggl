import type { Dispatch, SetStateAction } from 'react';
import { dashboardService } from '../../../services/api/dashboardService';
import type {
  DetectedSubscription,
  Subscription,
  SubscriptionPlanChangePayload,
} from '../../../types';

interface UseSubscriptionActionsParams {
  token: string | null;
  setSubscriptions: Dispatch<SetStateAction<Subscription[]>>;
  setIsSaving: Dispatch<SetStateAction<boolean>>;
  refreshLedger: () => Promise<void>;
}

function notifyCommitmentsChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('truespend:commitmentsChanged'));
  }
}

export function useSubscriptionActions({
  token,
  setSubscriptions,
  setIsSaving,
  refreshLedger,
}: UseSubscriptionActionsParams) {
  const handleCreateSubscription = async (payload: Partial<Subscription>) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.createSubscription(payload, token);
      const [subData] = await Promise.all([
        dashboardService.getSubscriptions(token),
        refreshLedger(),
      ]);
      setSubscriptions(subData || []);
      notifyCommitmentsChanged();
      return res;
    } catch (error) {
      console.error('Error creating subscription:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateSubscription = async (id: string, payload: Partial<Subscription>) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.updateSubscription(id, payload, token);
      const [subData] = await Promise.all([
        dashboardService.getSubscriptions(token),
        refreshLedger(),
      ]);
      setSubscriptions(subData || []);
      notifyCommitmentsChanged();
      return res;
    } catch (error) {
      console.error('Error updating subscription:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteSubscription = async (id: string) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.deleteSubscription(id, token);
      const [subData] = await Promise.all([
        dashboardService.getSubscriptions(token),
        refreshLedger(),
      ]);
      setSubscriptions(subData || []);
      notifyCommitmentsChanged();
      return res;
    } catch (error) {
      console.error('Error deleting subscription:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  const handlePaySubscription = async (
    id: string,
    payload: {
      walletId?: string;
      date?: string;
      amount?: number;
      updateBaselineAmount?: boolean;
      baselineUpdateMode?: 'keep' | 'exact' | 'rolling_avg';
    } = {}
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.paySubscription(id, payload, token);
      const [subData] = await Promise.all([
        dashboardService.getSubscriptions(token),
        refreshLedger(),
      ]);
      setSubscriptions(subData || []);
      notifyCommitmentsChanged();
      return res;
    } catch (error) {
      console.error('Error paying subscription:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangeSubscriptionPlan = async (
    id: string,
    payload: SubscriptionPlanChangePayload
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.changeSubscriptionPlan(id, payload, token);
      const [subData] = await Promise.all([
        dashboardService.getSubscriptions(token),
        refreshLedger(),
      ]);
      setSubscriptions(subData || []);
      notifyCommitmentsChanged();
      return res;
    } catch (error) {
      console.error('Error changing subscription plan:', error);
      throw error;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDetectSubscriptions = async (): Promise<DetectedSubscription[]> => {
    if (!token) return [];
    try {
      return await dashboardService.detectSubscriptions(token);
    } catch (error) {
      console.error('Error detecting subscriptions:', error);
      return [];
    }
  };

  return {
    handleCreateSubscription,
    handleUpdateSubscription,
    handleDeleteSubscription,
    handlePaySubscription,
    handleChangeSubscriptionPlan,
    handleDetectSubscriptions,
  };
}
