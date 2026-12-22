import { dashboardService } from '../../../services/api/dashboardService';

interface UseDebtActionsParams {
  token: string | null;
  refreshLedger: () => Promise<void>;
}

export function useDebtActions({ token, refreshLedger }: UseDebtActionsParams) {
  const handleSettleDebt = async (
    debtId: string,
    amount: number,
    category?: string,
    walletId?: string
  ) => {
    try {
      await dashboardService.settleDebt(debtId, amount, token, category, walletId);
      await refreshLedger();
      window.dispatchEvent(
        new CustomEvent('truespend:toast', {
          detail: { message: `Settled ${amount.toFixed(2)} MAD in wallet.`, type: 'success' },
        })
      );
    } catch (e) {
      console.error('Error settling debt:', e);
    }
  };

  const handleForgiveDebt = async (
    debtId: string,
    amount: number,
    reason?: string,
    note?: string
  ) => {
    try {
      await dashboardService.forgiveDebt(debtId, { amount, reason, note }, token);
      await refreshLedger();
      window.dispatchEvent(
        new CustomEvent('truespend:toast', {
          detail: {
            message: `Freed ${amount.toFixed(2)} MAD debt without adding as reimbursement.`,
            type: 'success',
          },
        })
      );
    } catch (e: any) {
      console.error('Error forgiving debt:', e);
      window.dispatchEvent(
        new CustomEvent('truespend:toast', {
          detail: { message: e?.message || 'Failed to forgive debt.', type: 'error' },
        })
      );
      throw e;
    }
  };

  const handleDeleteDebt = async (debtId: string) => {
    try {
      await dashboardService.deleteDebt(debtId, token);
      await refreshLedger();
    } catch (e: any) {
      console.error('Error deleting debt:', e);
      throw e;
    }
  };

  const handleEditDebt = async (
    debtId: string,
    updatedAmount: string,
    updatedContact: string,
    updatedType: string
  ) => {
    try {
      await dashboardService.updateDebt(
        debtId,
        {
          amount: parseFloat(updatedAmount),
          contact: updatedContact,
          type: updatedType,
        },
        token
      );
      await refreshLedger();
      window.dispatchEvent(
        new CustomEvent('truespend:toast', {
          detail: { message: 'Debt record updated successfully.', type: 'success' },
        })
      );
    } catch (e: any) {
      console.error('Error updating debt:', e);
      window.dispatchEvent(
        new CustomEvent('truespend:toast', {
          detail: { message: e?.message || 'Failed to update debt.', type: 'error' },
        })
      );
      throw e;
    }
  };

  return {
    handleSettleDebt,
    handleForgiveDebt,
    handleDeleteDebt,
    handleEditDebt,
  };
}
