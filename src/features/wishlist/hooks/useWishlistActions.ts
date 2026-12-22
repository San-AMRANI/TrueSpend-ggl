import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { dashboardService } from '../../../services/api/dashboardService';
import type { WishlistBundle, WishlistItem, WishlistPriority } from '../../../types';

interface UseWishlistActionsParams {
  token: string | null;
  setWishlistItems: Dispatch<SetStateAction<WishlistItem[]>>;
  setWishlistBundles: Dispatch<SetStateAction<WishlistBundle[]>>;
  setIsSaving: Dispatch<SetStateAction<boolean>>;
  refreshLedger: () => Promise<void>;
}

export function useWishlistActions({
  token,
  setWishlistItems,
  setWishlistBundles,
  setIsSaving,
  refreshLedger,
}: UseWishlistActionsParams) {
  const refreshWishlist = useCallback(async () => {
    if (!token) return;
    const res = await dashboardService.getWishlist(token);
    setWishlistItems(res.items || []);
    setWishlistBundles(res.bundles || []);
  }, [token, setWishlistItems, setWishlistBundles]);

  const handleCreateWishlistItem = async (payload: {
    name: string;
    estimatedPrice: number;
    currency?: string;
    targetPrice?: number | null;
    category?: string;
    priority?: WishlistPriority;
    walletId?: string | null;
    goalId?: string | null;
    contextId?: string | null;
    bundleId?: string | null;
    merchant?: string | null;
    productUrl?: string | null;
    notes?: string | null;
    coolingOffHours?: number;
    targetBuyDate?: string | null;
  }) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const created = await dashboardService.createWishlistItem(payload, token);
      await refreshWishlist();
      return created;
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateWishlistItem = async (
    id: string,
    payload: Parameters<typeof dashboardService.updateWishlistItem>[1]
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const updated = await dashboardService.updateWishlistItem(id, payload, token);
      await refreshWishlist();
      return updated;
    } finally {
      setIsSaving(false);
    }
  };

  const handleRecordWishlistPrice = async (
    id: string,
    payload: { newPrice: number; targetPrice?: number | null; note?: string }
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const updated = await dashboardService.recordWishlistPrice(id, payload, token);
      await refreshWishlist();
      return updated;
    } finally {
      setIsSaving(false);
    }
  };

  const handlePurchaseWishlistItem = async (
    id: string,
    payload: {
      actualPrice?: number;
      walletId?: string;
      transactionDate?: string;
      category?: string;
      contextId?: string | null;
      notes?: string;
    }
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.purchaseWishlistItem(id, payload, token);
      await Promise.all([refreshWishlist(), refreshLedger()]);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleArchiveWishlistItem = async (id: string) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.archiveWishlistItem(id, token);
      await refreshWishlist();
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleRestoreWishlistItem = async (id: string) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.restoreWishlistItem(id, token);
      await refreshWishlist();
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteWishlistItem = async (id: string) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.deleteWishlistItem(id, token);
      await refreshWishlist();
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateWishlistBundle = async (payload: {
    name: string;
    description?: string | null;
    contextId?: string | null;
    targetDate?: string | null;
    itemIds?: string[];
  }) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.createWishlistBundle(payload, token);
      await refreshWishlist();
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateWishlistBundle = async (
    id: string,
    payload: {
      name?: string;
      description?: string | null;
      contextId?: string | null;
      targetDate?: string | null;
      status?: 'active' | 'purchased' | 'archived';
      itemIds?: string[];
    }
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.updateWishlistBundle(id, payload, token);
      await refreshWishlist();
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handlePurchaseWishlistBundle = async (
    id: string,
    payload: {
      walletId?: string;
      transactionDate?: string;
      itemOverrides?: Record<string, number>;
    }
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.purchaseWishlistBundle(id, payload, token);
      await Promise.all([refreshWishlist(), refreshLedger()]);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteWishlistBundle = async (id: string) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.deleteWishlistBundle(id, token);
      await refreshWishlist();
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  return {
    refreshWishlist,
    handleCreateWishlistItem,
    handleUpdateWishlistItem,
    handleRecordWishlistPrice,
    handlePurchaseWishlistItem,
    handleArchiveWishlistItem,
    handleRestoreWishlistItem,
    handleDeleteWishlistItem,
    handleCreateWishlistBundle,
    handleUpdateWishlistBundle,
    handlePurchaseWishlistBundle,
    handleDeleteWishlistBundle,
  };
}
