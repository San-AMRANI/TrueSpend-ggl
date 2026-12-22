import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { dashboardService } from '../../../services/api/dashboardService';
import type {
  InvestmentsData,
  StockMarketType,
  StockOrderAction,
} from '../../../types';

interface UseInvestmentActionsParams {
  token: string | null;
  setInvestmentsData: Dispatch<SetStateAction<InvestmentsData | null>>;
  setIsSaving: Dispatch<SetStateAction<boolean>>;
  refreshLedger: () => Promise<void>;
}

export function useInvestmentActions({
  token,
  setInvestmentsData,
  setIsSaving,
  refreshLedger,
}: UseInvestmentActionsParams) {
  const handleUpsertStockPosition = async (payload: {
    ticker: string;
    companyName?: string;
    market?: StockMarketType;
    sector?: string;
    shares?: number;
    avgCostPerShare?: number;
    currentPrice?: number;
    currency?: string;
    annualDividendPerShare?: number;
    targetWeightPercent?: number;
    targetPrice?: number | null;
    alertAbove?: number | null;
    alertBelow?: number | null;
    convictionThesis?: string;
    isWatchlistOnly?: boolean;
    walletId?: string | null;
    syncWithWallet?: boolean;
  }) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.upsertStockPosition(payload, token);
      const [invData] = await Promise.all([
        dashboardService.getInvestmentsData(token),
        payload.syncWithWallet ? refreshLedger() : Promise.resolve(),
      ]);
      setInvestmentsData(invData || null);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateStockPosition = async (
    id: string,
    payload: {
      companyName?: string;
      market?: StockMarketType;
      sector?: string;
      shares?: number;
      avgCostPerShare?: number;
      currentPrice?: number;
      currency?: string;
      annualDividendPerShare?: number;
      targetWeightPercent?: number;
      targetPrice?: number | null;
      alertAbove?: number | null;
      alertBelow?: number | null;
      convictionThesis?: string | null;
      walletId?: string | null;
      isWatchlistOnly?: boolean;
    }
  ) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.updateStockPosition(id, payload, token);
      const invData = await dashboardService.getInvestmentsData(token);
      setInvestmentsData(invData || null);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteStockPosition = async (id: string) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.deleteStockPosition(id, token);
      const invData = await dashboardService.getInvestmentsData(token);
      setInvestmentsData(invData || null);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleExecuteStockOrder = async (payload: {
    positionId?: string;
    ticker?: string;
    action: StockOrderAction;
    shares?: number;
    pricePerShare?: number;
    totalNativeAmount?: number;
    feeNative?: number;
    taxNative?: number;
    executedAt?: string;
    walletId?: string | null;
    syncWithWallet?: boolean;
    notes?: string;
  }) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.executeStockOrder(payload, token);
      const [invData] = await Promise.all([
        dashboardService.getInvestmentsData(token),
        refreshLedger(),
      ]);
      setInvestmentsData(invData || null);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteStockOrder = async (id: string) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.deleteStockOrder(id, token);
      const [invData] = await Promise.all([
        dashboardService.getInvestmentsData(token),
        refreshLedger(),
      ]);
      setInvestmentsData(invData || null);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleExecutePaydayAllocation = async (payload: {
    walletId?: string | null;
    syncWithWallet?: boolean;
    allocations: { positionId: string; amountMad: number }[];
  }) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.executePaydayAllocation(payload, token);
      const [invData] = await Promise.all([
        dashboardService.getInvestmentsData(token),
        refreshLedger(),
      ]);
      setInvestmentsData(invData || null);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleFundInvestmentWallet = async (payload: {
    sourceWalletId?: string;
    destinationWalletId?: string;
    amountMad: number;
    notes?: string;
  }) => {
    if (!token) return;
    setIsSaving(true);
    try {
      const res = await dashboardService.fundInvestmentWallet(payload, token);
      const [invData] = await Promise.all([
        dashboardService.getInvestmentsData(token),
        refreshLedger(),
      ]);
      setInvestmentsData(invData || null);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSearchStocks = async (q: string) => {
    if (!token) return [];
    try {
      return await dashboardService.searchStocks(q, token);
    } catch {
      return [];
    }
  };

  const handleRefreshInvestments = async (forceRefresh: boolean = true) => {
    if (!token) return null;
    setIsSaving(true);
    try {
      const [invData] = await Promise.all([
        dashboardService.getInvestmentsData(token, forceRefresh),
        refreshLedger(),
      ]);
      setInvestmentsData(invData || null);
      return invData;
    } finally {
      setIsSaving(false);
    }
  };

  const handleSyncBinanceWallet = async (payload: {
    walletId?: string;
    mode?: 'stablecoins_only' | 'full_spot_balance';
  }) => {
    if (!token) return null;
    setIsSaving(true);
    try {
      const res = await dashboardService.syncBinanceWallet(payload, token);
      const [invData] = await Promise.all([
        dashboardService.getInvestmentsData(token),
        refreshLedger(),
      ]);
      setInvestmentsData(invData || null);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogWalletCapitalTransfer = async (payload: {
    direction: 'deposit' | 'withdrawal';
    bankWalletId?: string;
    investmentWalletId?: string;
    amountMad: number;
    notes?: string;
    channel?: 'P2P' | 'CARD' | 'WIRE' | 'CRYPTO' | 'OTHER';
    receivedAmount?: number;
    receivedAsset?: 'USDT' | 'USDC' | 'FDUSD' | 'USD' | 'EUR';
    spotUsdToMad?: number;
    feeAmount?: number;
    externalOrderId?: string;
    receiptNotes?: string;
  }) => {
    if (!token) return null;
    setIsSaving(true);
    try {
      const res = await dashboardService.logWalletCapitalTransfer(payload, token);
      const [invData] = await Promise.all([
        dashboardService.getInvestmentsData(token),
        refreshLedger(),
      ]);
      setInvestmentsData(invData || null);
      return res;
    } finally {
      setIsSaving(false);
    }
  };

  const handleFetchBinanceTrades = useCallback(
    async (params: { symbol: string; limit?: number; refresh?: boolean }) => {
      if (!token) throw new Error('Authentication required');
      return await dashboardService.getBinanceTrades(params, token);
    },
    [token]
  );

  const handleFetchBinanceHistory = useCallback(
    async (params: {
      days?: number;
      symbol?: string;
      side?: 'BUY' | 'SELL';
      limit?: number;
      refresh?: boolean;
    }) => {
      if (!token) throw new Error('Authentication required');
      return await dashboardService.getBinanceHistory(params, token);
    },
    [token]
  );

  return {
    handleUpsertStockPosition,
    handleUpdateStockPosition,
    handleDeleteStockPosition,
    handleExecuteStockOrder,
    handleDeleteStockOrder,
    handleExecutePaydayAllocation,
    handleFundInvestmentWallet,
    handleSearchStocks,
    handleRefreshInvestments,
    handleSyncBinanceWallet,
    handleLogWalletCapitalTransfer,
    handleFetchBinanceTrades,
    handleFetchBinanceHistory,
  };
}
