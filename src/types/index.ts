import type { MedicalClaimMetadata, MedicalInsuranceProfile } from '../lib/medicalInsurance.js';

export type UserRole = 'owner' | 'admin' | 'manager' | 'member' | 'viewer';
export type UserStatus =
  | 'pending_verification'
  | 'active'
  | 'suspended'
  | 'deletion_pending'
  | 'deleted'
  | 'pending'
  | 'legacy_hidden';
export type WorkspaceMode = 'shared' | 'isolated';
export type ExperienceTier = 'basic' | 'advanced';

export type FeatureKey =
  | 'dashboard.core'
  | 'transactions.core'
  | 'accounts.core'
  | 'budgets.core'
  | 'calendar.core'
  | 'debts.core'
  | 'goals.core'
  | 'subscriptions.core'
  | 'analytics.basic'
  | 'reports.basic'
  | 'ai.basic'
  | 'forecast.advanced'
  | 'simulator'
  | 'investments'
  | 'binance.integration'
  | 'statements.import'
  | 'review.inbox'
  | 'budgets.advanced'
  | 'debts.advanced'
  | 'goals.contributions'
  | 'contexts.advanced'
  | 'commitments.advanced'
  | 'rules.automation'
  | 'analytics.advanced'
  | 'reports.advanced'
  | 'ai.advanced'
  | 'backups.advanced';

export interface UserPermissions {
  canWriteTransactions: boolean;
  canManageWallets: boolean;
  canManageBudgets: boolean;
  canAccessInvestments: boolean;
  canUseAiChat: boolean;
  canExportData: boolean;
  canManageUsers: boolean;
}

export interface User {
  id?: string;
  email: string;
  uid: string;
  username?: string;
  displayName?: string;
  role?: UserRole;
  status?: UserStatus;
  workspaceMode?: WorkspaceMode;
  experienceTier?: ExperienceTier;
  emailVerified?: boolean;
  emailVerifiedAt?: string | null;
  pendingEmail?: string | null;
  locale?: string;
  countryCode?: string;
  timezone?: string;
  baseCurrency?: string;
  payday?: number | null;
  salary?: number;
  emergencyBuffer?: number;
  employmentType?: 'employee' | 'non_employee';
  financialCycleMode?: 'payday_to_payday' | 'calendar_month' | 'custom_period';
  onboardingStartingPoint?: 'first_day' | 'mid_cycle';
  periodStartDate?: string | null;
  nextPaydayDate?: string | null;
  onboardingVersion?: number;
  onboardingStartedAt?: string | null;
  onboardingCompletedAt?: string | null;
  onboardingDismissedAt?: string | null;
  createdAt?: string | null;
  lastLoginAt?: string | null;
  deletionRequestedAt?: string | null;
  permissions?: UserPermissions;
  avatarColor?: string;
  impersonatedBy?: {
    id: string;
    username: string;
    displayName: string;
    role: UserRole;
  } | null;
}

export interface AuthSessionInfo {
  id: string;
  deviceLabel: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface AccountSecurityEventInfo {
  id: string;
  eventType: string;
  outcome: string;
  ipAddress: string | null;
  deviceSummary: string | null;
  metadata?: Record<string, any> | null;
  createdAt: string;
}

export interface OnboardingChecklistItem {
  id: string;
  label: string;
  description: string;
  completed: boolean;
  targetTab?: DashboardTab;
  actionType?:
    | 'verify_email'
    | 'choose_experience'
    | 'configure_payroll'
    | 'define_period'
    | 'create_wallet'
    | 'log_transaction'
    | 'create_budget'
    | 'add_subscription'
    | 'create_goal';
}

export interface OnboardingState {
  onboardingVersion: number;
  onboardingStartedAt: string | null;
  onboardingCompletedAt: string | null;
  onboardingDismissedAt: string | null;
  shouldShowWizard: boolean;
  shouldShowChecklist: boolean;
  stepsCompleted: string[];
  checklist: OnboardingChecklistItem[];
  completedCount: number;
  totalCount: number;
  profileSnapshot?: {
    employmentType: 'employee' | 'non_employee';
    financialCycleMode: 'payday_to_payday' | 'calendar_month' | 'custom_period';
    startingPoint: 'first_day' | 'mid_cycle';
    payday: number;
    salary: number;
    emergencyBuffer: number;
    periodStartDate: string | null;
    nextPaydayDate: string | null;
    hasActivePeriod: boolean;
    hasWallets: boolean;
    accounts?: Array<{
      id: string;
      name: string;
      type: 'Bank' | 'Cash' | 'Savings';
      openingBalance: number;
      isMain: boolean;
    }>;
  };
}

export interface StarterTemplateItemPreview {
  kind: 'wallet' | 'budget' | 'goal' | 'subscription' | 'context' | 'preference';
  title: string;
  detail: string;
}

export interface StarterTemplate {
  id: string;
  version: number;
  tier: ExperienceTier;
  category: 'budgeting' | 'accounts' | 'goals' | 'bills' | 'planning' | 'investing';
  name: string;
  summary: string;
  whyUseful: string;
  alreadyApplied: boolean;
  appliedAt: string | null;
  previewItems: StarterTemplateItemPreview[];
}

export interface HealthFactor {
  name: string;
  score: number;
  maxPoints: number;
  label: string;
}

export interface Forecast {
  expected: number;
  best: number;
  worst: number;
  daysRemaining: number;
  totalDays: number;
  elapsedDays: number;
  spendingPacePercent: number;
}

export type CanonicalWalletAccountSubtype =
  | 'Checking'
  | 'DigitalWallet'
  | 'Cash'
  | 'Savings'
  | 'Brokerage'
  | 'CryptoExchange'
  | 'CreditCard';

export type LegacyWalletAccountSubtype =
  | 'PayrollHub'
  | 'EmergencyVault'
  | 'GoalVault'
  | 'Retirement'
  | 'Overdraft'
  | 'BNPL';

export type WalletAccountSubtype =
  | CanonicalWalletAccountSubtype
  | LegacyWalletAccountSubtype;

export interface Wallet {
  id: string;
  userId: string;
  name: string;
  type: 'Bank' | 'Cash' | 'Savings' | 'Investment';
  accountSubtype?: WalletAccountSubtype;
  institutionName?: string | null;
  accountReference?: string | null;
  currency?: string;
  isMain: boolean;
  initialBalance: string;
  balance: number;
  creditLimit?: string | number | null;
  liabilityBalance?: string | number | null;
  statementClosingDay?: number | null;
  paymentDueDay?: number | null;
  minimumPayment?: string | number | null;
  valuationStatus?: 'exact' | 'estimated' | 'stale' | string;
  lastReconciledAt?: string | null;
}

export interface KPI {
  accounts: Wallet[];
  totalLiquidity: number;
  creditCardLiabilityTotal?: number;
  availableCreditTotal?: number;
  creditUtilizationPercent?: number;
  bankBalance: number;
  cashOnHand: number;
  monthlyExpenses: number;
  monthlyIncome: number;
  adjustedTrueSpend: number;
  daysUntilPayday: number;
  dailyAllowance: number;
  dailySpent: number;
  dailyRemaining: number;
  dailyUsagePercent: number;
  dailyStatus: 'on_track' | 'warning' | 'critical';
  payday: number | null;
  emergencyBuffer: number;
  investmentReserve?: number;
  salary?: number;
  automatedDriveBackups?: boolean;
  lastDriveBackupDate?: string;
  driveBackupFrequency?: 'daily' | '3days' | 'weekly';
  currentFinancialAmount: number;
  financialPeriodStart: string | null;
  financialPeriodEnd: string | null;
  nextPayrollDate: string | null;
  financialMonthReady: boolean;
  financialMonthMessage: string | null;
  // Phase 1 Intelligence
  safeToSpend: number;
  pendingPayables: number;
  pendingReceivables: number;
  runwayDays: number;
  avgDailySpend: number;
  avgDailyVariableSpend?: number;
  remainingFixedBudget?: number;
  forecast: Forecast;
  walletBalances: {
    [key: string]: number;
    Bank?: number;
    Cash?: number;
    Savings?: number;
    Investment?: number;
  };
  healthScore: number;
  healthFactors: HealthFactor[];
}

export type FinancialContextType = 'Trip' | 'Work / Mission' | 'Project' | 'Life Event' | 'Other';
export type FinancialContextStatus = 'Planned' | 'Active' | 'Completed';

export interface ProjectPlannedItem {
  id: string;
  name: string;
  estimatedAmount: number;
  category: string;
  purchased: boolean;
  linkedTransactionId?: string | null;
  notes?: string | null;
}

export interface FinancialContext {
  id: string;
  userId: string;
  name: string;
  type: FinancialContextType;
  startDate: string | null;
  endDate: string | null;
  budget: string | null;
  status: FinancialContextStatus;
  notes: string | null;
  plannedItems?: ProjectPlannedItem[];
  plannedItemsJson?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionSplit {
  id?: string;
  reimbursableAmount: string;
  linkedContactId?: string | null;
  linkedContactName?: string | null;
  linkedDebtType?: 'Receivable' | 'Payable' | null;
  counterpartyType?: string | null;
  dueDate?: string | null;
  remainingBalance?: string | null;
  status?: 'Pending' | 'Cleared' | 'Settled' | null;
}

export interface CategorySplitAllocation {
  category: string;
  amount: number;
  notes?: string;
}

export interface Transaction {
  id: string;
  userId: string;
  createdAt: string;
  amount: string;
  nativeAmount?: string | null;
  currency?: string;
  exchangeRateUsed?: string | null;
  fxSource?: string | null;
  idempotencyKey?: string | null;
  type: 'Income' | 'Expense' | 'Transfer' | 'Debt Repayment';
  walletId?: string | null;
  sourceWallet?: string | null;
  destinationWalletId?: string | null;
  toWalletId?: string | null;
  category: string;
  categorySplits?: CategorySplitAllocation[] | null;
  categorySplitsJson?: string | null;
  notes?: string;
  payrollId?: string | null;
  reimbursableAmount?: string;
  linkedContactId?: string | null;
  linkedContactName?: string | null;
  linkedDebtType?: 'Receivable' | 'Payable' | null;
  splits?: TransactionSplit[];
  contextId?: string | null;
  // Uncompleted / Partial Payment Telemetry (Paid part now, still owe remainder)
  isPartialPayment?: boolean;
  unpaidAmount?: string | null;
  totalBillAmount?: string | null;
  unpaidRemainingBalance?: string | null;
  unpaidStatus?: 'Pending' | 'Cleared' | 'Settled' | null;
  unpaidDebtId?: string | null;
  unpaidContactName?: string | null;
  // Moroccan Medical Insurance Claim Metadata
  medicalClaimJson?: string | null;
  medicalClaim?: MedicalClaimMetadata | null;
}

export interface Goal {
  id: string;
  userId: string;
  walletId?: string | null;
  name: string;
  targetAmount: string;
  currentAmount: string;
  autoSyncBalance?: boolean;
  fundingCadence?: 'monthly' | 'per_paycheck' | 'target_date' | string;
  plannedContributionAmount?: string | null;
  deadline?: string | null;
  category: string;
  notes?: string;
  contributionEventsCount?: number;
  contributionHistory?: GoalContributionEvent[];
  createdAt: string;
  updatedAt: string;
}

export type SubscriptionBillingCycle =
  | 'monthly'
  | 'every_2_months'
  | 'every_3_months'
  | 'quarterly'
  | 'every_6_months'
  | 'every_10_months'
  | 'yearly'
  | 'weekly'
  | 'biweekly'
  | (string & {});
export type SubscriptionStatus = 'active' | 'planned' | 'paused' | 'reviewing' | 'cancelled';
export type SubscriptionBillingType = 'fixed' | 'variable';
export type SubscriptionBaselineUpdateMode = 'keep' | 'exact' | 'rolling_avg';

export interface SubscriptionVariableStats {
  paymentCount: number;
  lastPaidAmount: number | null;
  lastPaidDate: string | null;
  rollingAvgAmount: number | null;
  actualMinAmount: number | null;
  actualMaxAmount: number | null;
  lastVarianceMad: number | null;
  lastVariancePct: number | null;
  recentPayments: Array<{ date: string; amount: number }>;
}

export interface Subscription {
  id: string;
  userId: string;
  name: string;
  amount: string;
  currency: string;
  billingCycle: SubscriptionBillingCycle;
  billingType?: SubscriptionBillingType;
  minExpectedAmount?: string | null;
  maxExpectedAmount?: string | null;
  autoUpdateBaseline?: boolean;
  category: string;
  walletId?: string | null;
  walletName?: string | null;
  nextBillingDate?: string | null;
  status: SubscriptionStatus;
  notes?: string | null;
  icon?: string | null;
  websiteUrl?: string | null;
  variableStats?: SubscriptionVariableStats | null;
  createdAt: string;
  updatedAt: string;
}

export type SubscriptionPlanChangeDirection = 'upgrade' | 'downgrade' | 'switch';
export type SubscriptionPlanPaymentMode = 'none' | 'difference' | 'full';

export interface SubscriptionPlanChangePayload {
  newName?: string;
  newAmount: number;
  newCurrency?: string;
  newBillingCycle: SubscriptionBillingCycle;
  effectiveDate?: string;
  nextBillingDate?: string | null;
  recalculateNextDate?: boolean;
  walletId?: string | null;
  paymentMode: SubscriptionPlanPaymentMode;
  paymentAmount?: number;
  status?: SubscriptionStatus;
  notes?: string;
}

export interface SubscriptionPlanChangeSummary {
  direction: SubscriptionPlanChangeDirection;
  oldName: string;
  newName: string;
  oldAmount: number;
  newAmount: number;
  oldBillingCycle: string;
  newBillingCycle: string;
  oldMonthlyEquivalent: number;
  newMonthlyEquivalent: number;
  monthlyDelta: number;
  annualizedDelta: number;
  chargedAmount: number;
  nextBillingDate: string | null;
}

export interface SubscriptionPlanChangeResult {
  subscription: Subscription;
  transaction: Transaction | null;
  summary: SubscriptionPlanChangeSummary;
}

export interface DetectedSubscription {
  name: string;
  suggestedAmount: number;
  suggestedCycle: SubscriptionBillingCycle;
  suggestedCategory: string;
  suggestedBillingType?: SubscriptionBillingType;
  suggestedMinAmount?: number | null;
  suggestedMaxAmount?: number | null;
  frequencyCount: number;
  lastSeenDate: string;
  sampleTransactionNotes?: string;
  confidence: 'high' | 'medium';
  icon?: string;
}

export interface CategoryBudget {
  id: string;
  userId: string;
  category: string;
  year: number;
  /** 1-based calendar month. */
  month: number;
  amount: string;
  rolloverEnabled?: boolean;
  rolloverAmount?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Payroll {
  id: string;
  userId: string;
  walletId?: string | null;
  walletName?: string | null;
  walletType?: string | null;
  scheduledFor: string;
  amount: string;
  status?: 'expected' | 'confirmed' | 'matched';
  confirmedAmount?: string | null;
  confirmedAt?: string | null;
  varianceAmount?: string | null;
  varianceNotes?: string | null;
  createdAt: string;
}

export interface DebtSettlement {
  id: string;
  amount: string;
  createdAt: string;
  isForgiven?: boolean;
  reason?: string;
  note?: string;
}

export interface Debt {
  id: string;
  userId: string;
  contactName: string;
  counterpartyType?: 'person' | 'institution' | 'merchant' | 'split_group' | string;
  type: 'Receivable' | 'Payable';
  originalAmount: string;
  remainingBalance: string;
  principalBalance?: string | null;
  accruedInterest?: string | null;
  feesAmount?: string | null;
  interestRateApr?: string | null;
  rateType?: 'zero' | 'fixed' | 'variable' | string;
  installmentAmount?: string | null;
  installmentFrequency?: string | null;
  currency?: string;
  status: 'Pending' | 'Cleared';
  createdAt: string;
  dueDate?: string | null;
  settlements?: DebtSettlement[];
  forgivenAmount?: string;
  originTransactionId?: string | null;
  originDescription?: string | null;
  originGrossAmount?: string | null;
  hasMedicalClaim?: boolean;
  earlySettlementSavingsMad?: number;
  estimatedMonthsRemaining?: number;
  totalPayoffWithFeesMad?: number;
  amortizationSchedule?: Array<{
    installmentNumber: number;
    expectedDate: string;
    expectedAmount: number;
    principalComponent: number;
    interestComponent: number;
    feeComponent: number;
    remainingPrincipalAfter: number;
  }>;
}

export interface UserSettings {
  emergencyBuffer: number;
  payday?: number;
  salary?: number;
  automatedDriveBackups?: boolean;
  lastDriveBackupDate?: string;
  driveBackupFrequency?: 'daily' | '3days' | 'weekly';
  googleDriveToken?: string;
  medicalInsurance?: MedicalInsuranceProfile | null;
}

export type DashboardTab =
  | 'overview'
  | 'accounts'
  | 'investments'
  | 'forecast'
  | 'calculators'
  | 'calendar'
  | 'transactions'
  | 'budgets'
  | 'goals'
  | 'subscriptions'
  | 'debts'
  | 'analytics'
  | 'settings'
  | 'users'
  | 'chat'
  | 'reports'
  | 'contexts'
  | 'wishlist';

export type WalletsWorkbenchSection =
  | 'wallets'
  | 'reconcile_studio'
  | 'statement_import'
  | 'review_inbox'
  | 'journal_audit'
  | 'external_wealth_fx'
  | 'counterparties'
  | 'integrity_diagnostics';

export type StockMarketType = 'US' | 'BVC' | 'ETF' | 'GLOBAL' | 'BINANCE' | 'CRYPTO';
export type StockOrderAction = 'BUY' | 'SELL' | 'DIVIDEND';

export type BinanceWalletType = 'SPOT' | 'FUNDING' | 'EARN' | 'BOTH' | 'UNIFIED';

export type BinanceAssetCategory =
  | 'Stablecoin / Fiat Reserve'
  | 'Layer 1 Core'
  | 'DeFi & Infrastructure'
  | 'Layer 2 & Scaling'
  | 'AI & Compute'
  | 'Real World Assets'
  | 'Tokenized Stocks & Equities'
  | 'Digital Assets';

export interface BinanceWalletBreakdownItem {
  walletName: string;
  activate: boolean;
  balanceUsd: number;
  balanceMad: number;
}

export interface BinanceAssetDividendRecord {
  id: number;
  asset: string;
  amount: number;
  amountUsd: number;
  amountMad: number;
  divTime: number;
  enInfo: string;
  tranId: number;
}

export type BinancePriceSource =
  | 'binance_equity_quote'
  | 'binance_spot_ticker'
  | 'external_stock_quote'
  | 'binance_spot_cross'
  | 'binance_btc_valuation'
  | 'stablecoin_peg'
  | 'unpriced';

export type BinanceTradeSource =
  | 'EQUITY'
  | 'SPOT'
  | 'CONVERT'
  | 'FUNDING'
  | 'EARN'
  | 'MANUAL'
  | 'BENCHMARK';

export type BinanceFeeSource = 'exact' | 'order_allocated' | 'none' | 'unknown';

export interface BinanceEquityOrderRecord {
  orderId: string;
  symbol: string;
  rawSymbol: string;
  quote: string;
  side: 'BUY' | 'SELL';
  orderType: string;
  limitPrice: number | null;
  avgFilledPrice: number | null;
  qty: number;
  notional: number | null;
  filledQty: number;
  filledTotal: number;
  filledTotalMad: number;
  fee: number;
  feeAsset: string;
  feeMad: number;
  session: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  createdTimeMs: number;
}

export interface BinanceUnsettledBalance {
  asset: string;
  unsettledAmount: number;
  unsettledUsd: number;
  unsettledMad: number;
}

export interface BinanceCorporateActionRecord {
  id: string;
  assetCode: string;
  normalizedTicker: string;
  eventType: string;
  amount: number;
  amountUsd: number | null;
  amountMad: number | null;
  timestamp: number;
  eventDate: string;
}

export interface BinanceFeedStatus {
  feed:
    | 'account'
    | 'funding'
    | 'user_asset'
    | 'earn'
    | 'wallet_balance'
    | 'spot_trades'
    | 'convert'
    | 'dividends'
    | 'equity_trades'
    | 'equity_orders'
    | 'equity_open_orders'
    | 'equity_unsettled'
    | 'equity_corp_actions'
    | 'equity_quotes'
    | 'p2p_orders';
  label: string;
  status: 'ok' | 'unavailable' | 'partial' | 'skipped' | 'error';
  count?: number;
  note?: string;
}

export type FundingChannel = 'P2P' | 'CARD' | 'WIRE' | 'CRYPTO' | 'OTHER';
export type FundingReceiptSource = 'manual_receipt' | 'binance_p2p' | 'spot_estimate';
export type FundingReceivedAsset = 'USDT' | 'USDC' | 'FDUSD' | 'USD' | 'EUR';

export interface BinanceP2pOrderRecord {
  orderNumber: string;
  tradeType: 'BUY' | 'SELL';
  asset: string;
  fiat: string;
  cryptoAmount: number;
  commission: number;
  netCryptoAmount: number;
  fiatAmount: number;
  unitPrice: number;
  orderStatus: string;
  createTime: number;
  createdAt: string;
  payMethodName?: string | null;
  counterPartNickName?: string | null;
}

export interface BinanceStableConversionRecord {
  orderId: string;
  fromAsset: string;
  toAsset: string;
  fromAmount: number;
  toAmount: number;
  spreadUsd: number;
  createTime: number;
  createdAt: string;
}

export interface InvestmentFundingReceipt {
  id?: string;
  transactionId: string;
  channel: FundingChannel;
  receivedAmount: number;
  receivedAsset: FundingReceivedAsset;
  effectiveRateMad?: number | null;
  spotUsdToMad?: number | null;
  feeAmount?: number | null;
  feeAsset?: string | null;
  externalOrderId?: string | null;
  notes?: string | null;
  updatedAt?: string;
}

export interface UnmatchedP2pOrder {
  order: BinanceP2pOrderRecord;
  spotExpectedUsd: number;
  fxGapUsd: number;
  fxGapMad: number;
  fxGapPercent: number;
  ratePremiumMadPerUsd: number;
}

export interface FundingConversionSummary {
  spotUsdToMad: number;
  totalDepositCount: number;
  matchedDepositCount: number;
  unmatchedDepositCount: number;
  totalBankDepositedMad: number;
  matchedDepositedMad: number;
  unmatchedDepositedMad: number;
  totalBankDepositedSpotUsd: number;
  matchedSpotExpectedUsd: number;
  matchedActualReceivedUsd: number;
  matchedActualReceivedMad: number;
  p2pFxGapUsd: number;
  p2pFxGapMad: number;
  p2pFxGapPercent: number;
  weightedEffectiveRateMadPerUsd: number | null;
  ratePremiumMadPerUsd: number | null;
  withdrawalCount: number;
  matchedWithdrawalCount: number;
  totalBankWithdrawnMad: number;
  matchedWithdrawnMad: number;
  matchedWithdrawnUsd: number;
  withdrawalFxGapUsd: number;
  withdrawalFxGapMad: number;
  netFundingFxGapUsd: number;
  netFundingFxGapMad: number;
  stablecoinConversionCount: number;
  stablecoinConversionGapUsd: number;
  stablecoinConversionGapMad: number;
  totalConversionGapUsd: number;
  totalConversionGapMad: number;
  estimatedTotalReceivedUsd: number;
  estimatedTotalReceivedMad: number;
  primaryReceivedAsset: string | null;
  unmatchedP2pOrders: UnmatchedP2pOrder[];
  binanceP2pOrderCount: number;
  binanceP2pAvailable: boolean;
  hasAnyTrackedReceipt: boolean;
}

export interface BinanceUnitemizedBalance {
  walletName: string;
  valueUsd: number;
  valueMad: number;
  reason: string;
}

export interface BinanceTradeHistoryPayload {
  isConfigured: boolean;
  connected: boolean;
  statusMessage: string;
  days: number;
  symbolFilter: string | null;
  fetchedAt: string;
  trades: BinancePersonalTrade[];
  equityOrders: BinanceEquityOrderRecord[];
  openEquityOrders: BinanceEquityOrderRecord[];
  corporateActions: BinanceCorporateActionRecord[];
  unsettledBalances: BinanceUnsettledBalance[];
  symbolSummaries: BinanceSymbolTradeSummary[];
  feedStatuses: BinanceFeedStatus[];
}

export interface UnifiedStockHistoryRow {
  key: string;
  origin: 'binance' | 'manual';
  manualOrderId?: string;
  source: 'EQUITY' | 'SPOT' | 'CONVERT' | 'MANUAL';
  sourceLabel: string;
  ticker: string;
  rawSymbol: string;
  quoteAsset: string;
  side: 'BUY' | 'SELL';
  orderType?: string;
  session?: string;
  isStock: boolean;
  qty: number;
  priceNative: number;
  totalNative: number;
  totalUsd: number;
  totalMad: number;
  feeNative: number;
  feeAsset: string;
  feeUsd: number;
  feeMad: number;
  feeSource: BinanceFeeSource;
  pnlUsd: number | null;
  pnlMad: number | null;
  pnlPercent: number | null;
  hasKnownCostBasis: boolean;
  statusLabel: 'OPEN_LOT' | 'PARTIALLY_CLOSED' | 'CLOSED_REALIZED';
  openQtyRemaining: number;
  executedAt: string;
  timestamp: number;
  orderIdStr: string;
  notes?: string;
}

export interface BinanceSpotAssetBalance {
  asset: string;
  rawAsset?: string;
  assetName: string;
  category: BinanceAssetCategory;
  isStablecoinOrFiat: boolean;
  isStock?: boolean;
  walletType: BinanceWalletType;
  spotFree: number;
  spotLocked: number;
  spotTotal: number;
  fundingFree: number;
  fundingLocked: number;
  fundingTotal: number;
  earnTotal?: number;
  free: number;
  locked: number;
  total: number;
  priceUsd: number;
  priceMad: number;
  priceSource?: BinancePriceSource;
  freshnessState?: PriceFreshnessState;
  change24hPercent: number;
  high24hUsd: number;
  low24hUsd: number;
  valueUsd: number;
  valueMad: number;
  portfolioWeightPercent: number;
  defaultSymbol: string | null;
  avgBuyPriceUsd: number | null;
  costBasisUsd: number | null;
  costBasisMad: number | null;
  costBasisSource?: 'equity_trades' | 'trades' | 'convert' | 'capital_allocated' | 'spot_mark';
  unrealizedPnlUsd: number | null;
  unrealizedPnlMad: number | null;
  unrealizedPnlPercent: number | null;
  realizedPnlUsd: number | null;
  realizedPnlMad: number | null;
  // Enhanced Fee, Breakeven & Dividend Telemetry
  feesPaidUsd?: number;
  feesPaidMad?: number;
  estimatedExitFeeUsd?: number;
  estimatedExitFeeMad?: number;
  totalFeeLossUsd?: number;
  totalFeeLossMad?: number;
  feeDragPercent?: number;
  netPnlAfterFeesUsd?: number | null;
  netPnlAfterFeesMad?: number | null;
  netPnlAfterFeesPercent?: number | null;
  breakevenPriceUsd?: number | null;
  breakevenPriceMad?: number | null;
  distanceToBreakevenPercent?: number | null;
  dividendYieldPercent?: number;
  annualDividendUsd?: number;
  annualDividendMad?: number;
  accruedDividendUsd?: number;
  accruedDividendMad?: number;
  totalReturnWithDividendUsd?: number | null;
  totalReturnWithDividendMad?: number | null;
  holdingDays?: number;
  tradeCount: number;
}

export interface BinancePersonalTrade {
  id: number;
  externalId?: string;
  orderId: number;
  orderIdStr?: string;
  symbol: string;
  rawSymbol?: string;
  baseAsset: string;
  quoteAsset: string;
  side: 'BUY' | 'SELL';
  orderType?: string;
  session?: string;
  price: number;
  qty: number;
  quoteQty: number;
  quoteQtyUsd: number;
  quoteQtyMad: number;
  commission: number;
  commissionAsset: string;
  commissionUsd: number;
  commissionMad?: number;
  feeSource?: BinanceFeeSource;
  time: number;
  executedAt: string;
  isMaker: boolean;
  // Deep Per-Trade Telemetry (Fees, Open/Closed Position P&L, Breakeven, Dividends)
  tradeSource?: BinanceTradeSource;
  isCompletedTrade?: boolean;
  tradeStatusLabel?: 'OPEN_LOT' | 'PARTIALLY_CLOSED' | 'CLOSED_REALIZED';
  hasKnownCostBasis?: boolean;
  openQtyRemaining?: number;
  currentMarketPriceUsd?: number;
  currentMarketPriceMad?: number;
  currentLotValueUsd?: number;
  currentLotValueMad?: number;
  matchedCostBasisUsd?: number;
  grossTradePnlUsd?: number;
  grossTradePnlMad?: number;
  grossTradePnlPercent?: number;
  estimatedExitFeeUsd?: number;
  estimatedExitFeeMad?: number;
  totalFeeLossUsd?: number;
  totalFeeLossMad?: number;
  feeDragPercent?: number;
  netTradePnlUsd?: number;
  netTradePnlMad?: number;
  netTradePnlPercent?: number;
  breakevenPriceUsd?: number;
  breakevenPriceMad?: number;
  distanceToBreakevenPercent?: number;
  holdingDays?: number;
  dividendYieldPercent?: number;
  annualDividendLotUsd?: number;
  annualDividendLotMad?: number;
  accruedDividendUsd?: number;
  accruedDividendMad?: number;
  totalReturnWithDividendUsd?: number;
  totalReturnWithDividendMad?: number;
}

export interface BinanceSymbolTradeSummary {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  tradeCount: number;
  buyCount: number;
  sellCount: number;
  totalBoughtQty: number;
  totalSoldQty: number;
  netAccumulatedQty: number;
  totalBuyVolumeUsd: number;
  totalSellVolumeUsd: number;
  avgBuyPriceUsd: number;
  avgSellPriceUsd: number;
  realizedPnlUsd: number;
  realizedPnlMad: number;
  grossRealizedPnlUsd?: number;
  unrealizedOpenPnlUsd?: number;
  unrealizedOpenPnlMad?: number;
  netTotalPnlAfterFeesUsd?: number;
  netTotalPnlAfterFeesMad?: number;
  breakevenPriceUsd?: number;
  totalFeesUsd: number;
  totalFeesMad: number;
  openEntryFeesUsd?: number;
  feeDragPercent?: number;
  firstTradeTime: string | null;
  lastTradeTime: string | null;
  unmatchedSellQty?: number;
}

export interface BinanceAccountOverview {
  isConfigured: boolean;
  connected: boolean;
  isSyncing?: boolean;
  statusMessage: string;
  errorCode?: string | null;
  accountType: string;
  permissions: {
    canRead: boolean;
    canTrade: boolean;
    canWithdraw: boolean;
    canDeposit: boolean;
    isReadOnlySafe: boolean;
    apiKeyReadingEnabled?: boolean;
    apiKeyTradingEnabled?: boolean;
    apiKeyWithdrawalsEnabled?: boolean;
    apiKeyUniversalTransferEnabled?: boolean;
    ipRestrict?: boolean;
  };
  lastSyncedAt: string | null;
  syncLatencyMs?: number;
  totalSpotValueUsd: number;
  totalSpotValueMad: number;
  totalFundingValueUsd: number;
  totalFundingValueMad: number;
  totalEarnValueUsd?: number;
  totalEarnValueMad?: number;
  totalOtherWalletsUsd?: number;
  totalOtherWalletsMad?: number;
  officialWalletBalanceUsd?: number;
  officialWalletBalanceMad?: number;
  totalCombinedValueUsd: number;
  totalCombinedValueMad: number;
  stockEquityUsd: number;
  stockEquityMad: number;
  cryptoEquityUsd: number;
  cryptoEquityMad: number;
  stablecoinReserveUsd: number;
  stablecoinReserveMad: number;
  lockedValueUsd: number;
  lockedValueMad: number;
  change24hUsd: number;
  change24hMad: number;
  change24hPercent: number;
  totalTrackedCostBasisMad: number;
  totalTrackedUnrealizedPnlMad: number;
  totalTrackedUnrealizedPnlPercent: number;
  totalRealizedPnlMad: number;
  totalFeesPaidMad: number;
  totalFeesPaidUsd?: number;
  totalEstimatedFeesUsd?: number;
  totalEstimatedExitFeesMad?: number;
  totalEstimatedExitFeesUsd?: number;
  balances: BinanceSpotAssetBalance[];
  fundingBalances: BinanceSpotAssetBalance[];
  walletBreakdown?: BinanceWalletBreakdownItem[];
  unitemizedBalances?: BinanceUnitemizedBalance[];
  unsettledBalances?: BinanceUnsettledBalance[];
  openEquityOrders?: BinanceEquityOrderRecord[];
  equityOrders?: BinanceEquityOrderRecord[];
  corporateActions?: BinanceCorporateActionRecord[];
  feedStatuses?: BinanceFeedStatus[];
  assetDividends?: BinanceAssetDividendRecord[];
  p2pOrders?: BinanceP2pOrderRecord[];
  stablecoinConversions?: BinanceStableConversionRecord[];
  recentTrades: BinancePersonalTrade[];
  symbolSummaries: BinanceSymbolTradeSummary[];
  availableSymbols: string[];
  linkedWalletId: string | null;
  linkedWalletName: string | null;
  linkedWalletBalanceMad: number;
  walletSyncDiscrepancyMad: number;
}

export interface WalletCapitalFlowEntry {
  id: string;
  createdAt: string;
  type: 'Income' | 'Expense' | 'Transfer' | 'Debt Repayment';
  direction:
    | 'DEPOSIT_TO_INVESTMENT'
    | 'WITHDRAWAL_TO_BANK'
    | 'DIRECT_ASSET_PURCHASE'
    | 'DIVIDEND_OR_YIELD'
    | 'RECONCILIATION_ADJUSTMENT'
    | 'INTERNAL_INVESTMENT_TRANSFER';
  amountMad: number;
  amountUsd: number;
  sourceWalletId: string | null;
  sourceWalletName: string;
  destinationWalletId: string | null;
  destinationWalletName: string | null;
  category: string;
  notes: string;
  isExternal?: boolean;
  spotExpectedUsd?: number;
  actualReceivedAmount?: number | null;
  actualReceivedAsset?: string | null;
  actualReceivedUsd?: number | null;
  effectiveRateMad?: number | null;
  spotRateUsed?: number | null;
  fxGapUsd?: number | null;
  fxGapMad?: number | null;
  fxGapPercent?: number | null;
  fundingSource?: FundingReceiptSource;
  fundingChannel?: FundingChannel | null;
  externalOrderId?: string | null;
  fundingFeeAmount?: number | null;
  fundingNotes?: string | null;
  payMethodName?: string | null;
  counterPartNickName?: string | null;
}

export type HeldInstrumentType =
  | 'EQUITY'
  | 'ETF'
  | 'TOKENIZED_EQUITY'
  | 'ADR'
  | 'INDEX'
  | 'CRYPTO'
  | 'Common Stock'
  | 'Tokenized / Synthetic Equity'
  | 'Casablanca BVC Equity'
  | 'ADR / Global Equity'
  | 'Spot Cryptocurrency'
  | 'Unclassified';

export type PriceFreshnessState = 'LIVE' | 'EOD_CACHED' | 'DELAYED' | 'STALE' | 'ESTIMATED' | 'MANUAL';

export interface DailyOhlcvBar {
  date: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  currency: string;
  provider: string;
  isAdjusted: boolean;
}

export interface TechnicalIndicatorPoint {
  date: string;
  close: number;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  ema12: number | null;
  ema26: number | null;
  bollingerUpper: number | null;
  bollingerMiddle: number | null;
  bollingerLower: number | null;
  rsi14: number | null;
  macdLine: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
}

export interface InstrumentDetailPayload {
  symbol: string;
  rawHeldSymbol: string;
  underlyingSymbol: string;
  displayName: string;
  instrumentType: HeldInstrumentType;
  exchange: string;
  country: string;
  sector: string;
  industry: string | null;
  currency: string;
  provider: string;
  freshnessState: PriceFreshnessState;
  lastUpdatedAt: string;
  bars: DailyOhlcvBar[];
  indicators: TechnicalIndicatorPoint[];
  fundamentals: {
    description: string;
    marketCapUsd: number | null;
    peRatio: number | null;
    eps: number | null;
    dividendYieldPercent: number | null;
    payoutRatioPercent: number | null;
    isLicensedAvailable: boolean;
    unavailableReason?: string;
  };
}

export interface DividendEventRecord {
  id: string;
  userId: string;
  positionId?: string | null;
  ticker: string;
  companyName: string;
  declarationDate?: string | null;
  exDividendDate?: string | null;
  recordDate?: string | null;
  paymentDate: string;
  dividendPerShare: number;
  eligibleShares: number;
  currency: string;
  grossAmount: number;
  withholdingTax: number;
  feeAmount: number;
  netAmount: number;
  netAmountMad: number;
  fxRateUsed: number;
  status: 'paid' | 'confirmed' | 'estimated' | 'manual';
  source: string;
  notes?: string | null;
  verifiedAt: string;
}

export interface TwelveDataBudgetStatus {
  provider: 'twelve_data' | 'hybrid_cache';
  apiKeyConfigured: boolean;
  displayLicenseConfirmed: boolean;
  licenseNotice: string;
  utcDate: string;
  dailyHardLimit: number;
  dailyTargetLimit: number;
  dailyWarningThreshold: number;
  providerDailyQuota: number;
  perMinuteLimit: number;
  creditsUsedToday: number;
  creditsRemainingAppBudget: number;
  creditsUsedCurrentMinute: number;
  providerCreditsLeftHeader: number | null;
  cachedSymbolsCount: number;
  cachedBarsCount: number;
  lastRefreshAt: string | null;
  status: 'nominal' | 'warning' | 'budget_reached' | 'cache_only';
}

export interface InvestmentGoalItem {
  id: string;
  type: 'PORTFOLIO_VALUE' | 'ANNUAL_DIVIDEND' | 'MONTHLY_CONTRIBUTION' | 'CATEGORY_CAP';
  title: string;
  targetAmountMad: number;
  currentAmountMad: number;
  targetDate: string;
  assumedAnnualReturnPercent: number;
  monthlyContributionMad: number;
}

export interface InvestmentSettingsConfig {
  reportingCurrency: 'MAD' | 'USD' | 'EUR';
  selectedBenchmarks: string[];
  riskFreeRatePercent: number;
  manualUsdMadRate: number | null;
  twelveDataDisplayApproved: boolean;
  targetAllocations: { category: string; targetPercent: number }[];
  goals: InvestmentGoalItem[];
}

export interface TraceableAiInsight {
  id: string;
  type:
    | 'PERFORMANCE_SUMMARY'
    | 'TOP_CONTRIBUTOR'
    | 'TOP_DETRACTOR'
    | 'CONCENTRATION_WARNING'
    | 'DRAWDOWN_VOLATILITY'
    | 'DIVIDEND_UPDATE'
    | 'CONCENTRATION'
    | 'SYNTHETIC_EXPOSURE'
    | 'FEE_DRAG'
    | 'BENCHMARK_DIVERGENCE'
    | 'DIVIDEND_MIX'
    | 'DRAWDOWN_RISK'
    | 'REBALANCING';
  severity: 'positive' | 'warning' | 'critical' | 'neutral' | 'info';
  title: string;
  metricBadge: string;
  periodLabel: string;
  asOfTimestamp: string;
  relatedTickers: string[];
  observedFact: string;
  calculationExplanation: string;
  interpretationAndContext: string;
  dataFreshnessNote: string;
}

export interface StockPosition {
  id: string;
  userId: string;
  walletId?: string | null;
  walletName?: string | null;
  ticker: string;
  companyName: string;
  market: StockMarketType;
  sector: string;
  instrumentType?: HeldInstrumentType | string;
  rawHeldTicker?: string | null;
  underlyingTicker?: string | null;
  exchange?: string | null;
  country?: string | null;
  targetPrice?: number | string | null;
  targetPriceNum?: number | null;
  alertAbove?: number | string | null;
  alertBelow?: number | string | null;
  dataSource?: string | null;
  priceUpdatedAt?: string | Date | null;
  freshnessState?: PriceFreshnessState;
  shares: string;
  avgCostPerShare: string;
  currentPrice: string;
  currency: 'USD' | 'MAD' | 'EUR' | string;
  annualDividendPerShare: string;
  targetWeightPercent: string;
  convictionThesis?: string | null;
  isWatchlistOnly: boolean;
  createdAt: string;
  updatedAt: string;
  // Enriched live metrics
  sharesNum: number;
  avgCostNum: number;
  currentPriceNum: number;
  change24hPercent: number;
  costBasisNative: number;
  marketValueNative: number;
  unrealizedPnlNative: number;
  unrealizedPnlPercent: number;
  costBasisMad: number;
  marketValueMad: number;
  unrealizedPnlMad: number;
  actualWeightPercent: number;
  annualDividendNative: number;
  annualDividendMad: number;
  dividendYieldPercent: number;
  affordableSharesFromSurplus: number;
  source?: 'manual' | 'binance';
  // Deep Stock & Position Intelligence
  costBasisUsd?: number;
  marketValueUsd?: number;
  unrealizedPnlUsd?: number;
  feesPaidMad?: number;
  feesPaidUsd?: number;
  estimatedExitFeeMad?: number;
  estimatedExitFeeUsd?: number;
  totalFeeLossMad?: number;
  totalFeeLossUsd?: number;
  feeDragPercent?: number;
  netPnlAfterFeesMad?: number;
  netPnlAfterFeesUsd?: number;
  netPnlAfterFeesPercent?: number;
  breakevenPriceNative?: number;
  breakevenPriceUsd?: number;
  breakevenPriceMad?: number;
  distanceToBreakevenPercent?: number;
  yieldOnCostPercent?: number;
  quarterlyDividendMad?: number;
  quarterlyDividendUsd?: number;
  monthlyDividendMad?: number;
  accruedDividendMad?: number;
  accruedDividendUsd?: number;
  totalReturnWithDividendMad?: number;
  totalReturnWithDividendUsd?: number;
  totalReturnPercent?: number;
  drip5YearProjectedValueMad?: number;
  drip5YearProjectedIncomeMad?: number;
  weightDriftPercent?: number;
  rebalanceActionMad?: number;
  holdingDays?: number;
  costBasisSource?: 'equity_trades' | 'trades' | 'convert' | 'capital_allocated' | 'manual' | 'spot_mark';
}

export interface StockOrder {
  id: string;
  userId: string;
  positionId: string;
  ticker?: string;
  companyName?: string;
  currency?: string;
  walletId?: string | null;
  walletName?: string | null;
  linkedTransactionId?: string | null;
  action: StockOrderAction;
  shares: string;
  pricePerShare: string;
  totalNativeAmount: string;
  totalMadAmount: string;
  exchangeRateUsed: string;
  feeNative?: string;
  taxNative?: string;
  splitRatio?: string;
  accountSource?: string;
  realizedPnlMad: string;
  notes?: string | null;
  executedAt: string;
  // Enhanced Order Telemetry
  currentPriceNative?: number;
  currentValueMad?: number;
  currentValueUsd?: number;
  feeMad?: number;
  feeUsd?: number;
  feeDragPercent?: number;
  grossOrderPnlMad?: number;
  grossOrderPnlUsd?: number;
  netOrderPnlMad?: number;
  netOrderPnlUsd?: number;
  netOrderPnlPercent?: number;
  breakevenPriceNative?: number;
  accruedDividendMad?: number;
  totalReturnMad?: number;
  isOpenLot?: boolean;
  openQtyRemaining?: number;
  holdingDays?: number;
}

export interface StockCatalogItem {
  ticker: string;
  companyName: string;
  market: StockMarketType;
  sector: string;
  price: number;
  change24hPercent: number;
  currency: 'USD' | 'MAD' | 'EUR';
  priceInMad: number;
  annualDividendPerShare: number;
  dividendYieldPercent: number;
  thesis: string;
  inPortfolio?: boolean;
  inWatchlist?: boolean;
}

export interface BuyingPowerSnapshot {
  safeToSpendMad: number;
  investmentWalletBalanceMad: number;
  monthlyIncomeMad: number;
  monthlyInvestmentBudgetMad: number;
  investedThisCycleMad: number;
  remainingInvestmentBudgetMad: number;
  deployableSurplusMad: number;
  deployableSurplusUsd: number;
  emergencyBufferIntact: boolean;
  emergencyDeficitMad: number;
  daysUntilPayday: number;
  guidanceText: string;
}

export interface InvestmentWalletSummary {
  walletId: string;
  name: string;
  type: 'Investment';
  currency?: string;
  institutionName?: string | null;
  openingCapitalMad?: number;
  depositsInMad?: number;
  withdrawalsOutMad?: number;
  reconciliationAdjustmentMad?: number;
  ledgerBalanceMad?: number;
  reconciliationGapMad?: number;
  uninvestedCashMad: number;
  investedStockValueMad: number;
  investedEquitiesMad?: number;
  investedCryptoMad?: number;
  totalAccountValueMad: number;
  positionsCount: number;
  isBinanceLinked?: boolean;
  isBinanceConnected?: boolean;
  binanceSpotCryptoMad?: number;
  binanceStablecoinCashMad?: number;
  binanceFundingStocksMad?: number;
  loggedPositionsValueMad?: number;
  netCapitalDepositedMad?: number;
  initialCapitalReservedMad?: number;
  liveValuationMad?: number;
  netWalletPnlMad?: number;
  netWalletPnlUsd?: number;
  netWalletPnlPercent?: number;
}

export interface CapitalReconciliationSnapshot {
  initialCapitalMad: number;
  initialCapitalUsd: number;
  openingCapitalMad?: number;
  externalDepositsMad?: number;
  externalWithdrawalsMad?: number;
  directExternalPurchasesMad?: number;
  netCapitalContributedMad?: number;
  netCapitalContributedUsd?: number;
  reconciliationAdjustmentsMad?: number;
  liveUninvestedCashMad?: number;
  liveUninvestedCashUsd?: number;
  liveInvestedEquitiesMad?: number;
  liveInvestedEquitiesUsd?: number;
  liveCryptoAndOtherMad?: number;
  liveCryptoAndOtherUsd?: number;
  unrealizedPnlMad?: number;
  unrealizedPnlUsd?: number;
  realizedPnlMad?: number;
  realizedPnlUsd?: number;
  totalWalletLedgerBalanceMad?: number;
  reconciliationGapMad?: number;
  hasDriftWarning?: boolean;
  currentLiveValueMad: number;
  currentLiveValueUsd: number;
  netCapitalPnlMad: number;
  netCapitalPnlUsd: number;
  netCapitalPnlPercent: number;
  isGain: boolean;
  grossMarketPnlMad: number;
  grossMarketPnlUsd: number;
  totalFeesPaidMad: number;
  totalFeesPaidUsd: number;
  estimatedExitFeesMad: number;
  estimatedExitFeesUsd: number;
  totalFeeDragMad: number;
  totalFeeDragUsd: number;
  feeDragPercentOfCapital: number;
  fxAndFundingSpreadMad: number;
  fxAndFundingSpreadUsd: number;
  p2pFxGapMad?: number;
  p2pFxGapUsd?: number;
  stablecoinConversionGapMad?: number;
  stablecoinConversionGapUsd?: number;
  netCapitalReceivedMad?: number;
  netCapitalReceivedUsd?: number;
  unexplainedCashGapMad?: number;
  tradingPnlExFundingGapMad?: number;
  tradingPnlExFundingGapUsd?: number;
  tradingPnlExFundingGapPercent?: number;
  realizedSellFeesMad?: number;
  unexplainedDriftMad?: number;
  dividendsEarnedMad: number;
  dividendsEarnedUsd: number;
  accruedDividendsMad: number;
  accruedDividendsUsd: number;
  totalReturnWithDividendsMad: number;
  totalReturnWithDividendsUsd: number;
  totalReturnWithDividendsPercent: number;
  breakevenPortfolioValueMad: number;
  breakevenPortfolioValueUsd: number;
  recoveryNeededMad: number;
  recoveryNeededUsd: number;
  recoveryNeededPercent: number;
}

export interface AssetClassSummary {
  equitiesMad: number;
  equitiesWeightPct: number;
  tokenizedStocksMad: number;
  tokenizedStocksWeightPct: number;
  totalStocksMad: number;
  totalStocksWeightPct: number;
  investableCashMad: number;
  investableCashWeightPct: number;
  cryptoAndOtherMad: number;
  cryptoAndOtherWeightPct: number;
  totalValueMad: number;
}

export interface BankFundingSummaryItem {
  walletId: string | null;
  walletName: string;
  depositedMad: number;
  withdrawnMad: number;
  directBuysMad: number;
  netContributedMad: number;
}

export interface TradeJournalStats {
  totalOrders: number;
  buyCount: number;
  sellCount: number;
  dividendCount: number;
  winningSells: number;
  losingSells: number;
  winRatePercent: number | null;
  profitFactor: number | null;
  avgWinMad: number;
  avgLossMad: number;
  totalRealizedPnlMad: number;
  totalFeesPaidMad: number;
  totalBuyVolumeMad: number;
  totalSellVolumeMad: number;
  totalDividendsMad: number;
}

export interface TradePlanSignal {
  status:
    | 'AT_BUY_TARGET'
    | 'NEAR_BUY_TARGET'
    | 'WATCHING'
    | 'STOP_TRIGGERED'
    | 'NEAR_STOP'
    | 'TAKE_PROFIT_HIT'
    | 'NEAR_TAKE_PROFIT'
    | 'IN_RANGE'
    | 'NO_PLAN';
  label: string;
  tone: 'positive' | 'warning' | 'critical' | 'neutral';
  detail: string;
  distanceToBuyTargetPct: number | null;
  distanceToTakeProfitPct: number | null;
  distanceToStopLossPct: number | null;
}

export interface PortfolioHistoryPoint {
  timestamp: number;
  dateLabel: string;
  shortLabel: string;
  portfolioValueMad: number;
  portfolioValueUsd: number;
  initialCapitalMad: number;
  initialCapitalUsd: number;
  costBasisMad: number;
  costBasisUsd: number;
  netPnlMad: number;
  netPnlUsd: number;
  netPnlPercent: number;
  cumulativeFeesMad: number;
  cumulativeFeesUsd: number;
  cumulativeDividendsMad: number;
  eventLabel?: string | null;
}

export interface SmartInvestmentInsight {
  id: string;
  category: 'CAPITAL_PNL' | 'FEE_DRAG' | 'BREAKEVEN' | 'DIVIDEND' | 'ALLOCATION' | 'STOCK_SIGNAL';
  severity: 'positive' | 'warning' | 'critical' | 'neutral';
  title: string;
  metricLabel: string;
  detail: string;
  actionLabel?: string;
}

export interface InvestmentsData {
  positions: StockPosition[];
  watchlistPositions: StockPosition[];
  orders: StockOrder[];
  catalog: StockCatalogItem[];
  investmentWallets?: InvestmentWalletSummary[];
  binance?: BinanceAccountOverview;
  walletCapitalFlows?: WalletCapitalFlowEntry[];
  fundingConversion?: FundingConversionSummary;
  netCapitalContributedMad?: number;
  capitalReconciliation?: CapitalReconciliationSnapshot;
  assetClassSummary?: AssetClassSummary;
  bankFundingBreakdown?: BankFundingSummaryItem[];
  journalStats?: TradeJournalStats;
  liveUninvestedCashMad?: number;
  openUnrealizedPnlMad?: number;
  openUnrealizedPnlPercent?: number;
  openCostBasisMad?: number;
  netTotalReturnMad?: number;
  netTotalReturnPercent?: number;
  portfolioHistoryIsEstimated?: boolean;
  portfolioHistory?: PortfolioHistoryPoint[];
  smartInsights?: SmartInvestmentInsight[];
  marketDataStatus?: TwelveDataBudgetStatus;
  dividendEvents?: DividendEventRecord[];
  investmentSettings?: InvestmentSettingsConfig;
  storedDailyBarsBySymbol?: Record<string, DailyOhlcvBar[]>;
  rates: {
    USD_TO_MAD: number;
    EUR_TO_MAD: number;
    USD_TO_EUR: number;
  };
  buyingPower: BuyingPowerSnapshot;
  // Portfolio Aggregates (MAD & USD)
  totalPortfolioValueMad: number;
  totalPortfolioValueUsd: number;
  totalCostBasisMad: number;
  totalUnrealizedPnlMad: number;
  totalUnrealizedPnlPercent: number;
  totalRealizedPnlMad: number;
  totalFeesPaidMad?: number;
  totalFeesPaidUsd?: number;
  totalDividendsCollectedMad: number;
  annualPassiveIncomeMad: number;
  monthlyPassiveIncomeMad: number;
  portfolioYieldPercent: number;
  yieldOnCostPercent?: number;
  subscriptionCoveragePercent: number;
  livingExpenseCoveragePercent: number;
  sectorBreakdown: { sector: string; valueMad: number; weightPercent: number }[];
  marketBreakdown: { market: string; valueMad: number; weightPercent: number }[];
  // Compatibility for PredictiveEngine
  fireCoveragePercent: number;
  safeToInvest: {
    monthlyIncome: number;
    fixedObligations: number;
    variableSpendPace: number;
    emergencyBufferDeficiency: number;
    pendingPayables: number;
    totalInvestmentBudget?: number;
    investedThisMonth?: number;
    remainingInvestmentBudget?: number;
    safeToInvestMonthly: number;
    currentMonthlyDcaTarget: number;
    surplusAfterDca: number;
    recommendationText: string;
    riskAppetiteMax: number;
  };
}

export type HoldingsChartPeriod = '1M' | '3M' | '6M' | 'YTD' | '1Y' | 'ALL';

export type HoldingsChartMode = 'price' | 'pct_from_cost' | 'pct_change';

export type HoldingsChartStyle = 'area' | 'candles';

export interface HoldingsChartOverlayConfig {
  avgCost: boolean;
  breakeven: boolean;
  trades: boolean;
  dividends: boolean;
  planLevels: boolean;
  runningCost: boolean;
  sma20: boolean;
  sma50: boolean;
  bollinger: boolean;
  volume: boolean;
  rsi: boolean;
  fitPlanLevels: boolean;
}

export interface HoldingsChartBarMeta {
  symbol: string;
  provider: string;
  barCount: number;
  latestDate: string | null;
  earliestDate: string | null;
  freshnessState: PriceFreshnessState;
}

export interface HoldingsChartBarsResponse {
  barsBySymbol: Record<string, DailyOhlcvBar[]>;
  metaBySymbol: Record<string, HoldingsChartBarMeta>;
  fetchedAt: string;
}

export type SpexStockReportFocus = 'full' | 'risk' | 'binance' | 'capital';

export type SpexStockReportMood = 'bullish' | 'steady' | 'cautious' | 'alert';

export type SpexHoldingStance =
  | 'Strong'
  | 'Accumulate Zone'
  | 'Hold & Watch'
  | 'Trim Watch'
  | 'Take Profit'
  | 'Underwater'
  | 'Needs Plan';

export interface SpexHoldingVerdict {
  ticker: string;
  stance: SpexHoldingStance;
  entryQuality: string;
  keyLevel: string;
  summary: string;
  riskFlag?: string | null;
}

export interface SpexReportActionItem {
  title: string;
  detail: string;
  priority: 'high' | 'medium' | 'low';
  ticker?: string | null;
  targetView?: 'inspect' | 'helpers' | 'capital' | 'history' | 'watchlist' | null;
}

export interface SpexStockReportAiNarrative {
  headline: string;
  mood: SpexStockReportMood;
  verdictLabel: string;
  executiveSummary: string[];
  strengths: string[];
  risksAndLeaks: string[];
  binanceAndExecutionAudit: string[];
  p2pAndCapitalNote: string;
  holdingVerdicts: SpexHoldingVerdict[];
  nextActions: SpexReportActionItem[];
  spexSignOff: string;
}

export interface SpexQuantitativeHoldingRow {
  ticker: string;
  companyName: string;
  assetClass: 'STOCK' | 'CRYPTO' | 'STABLECOIN';
  source: 'binance' | 'manual';
  currency: string;
  shares: number;
  weightPct: number;
  currentPrice: number;
  avgCost: number | null;
  avgCostSource: string;
  breakevenPrice: number | null;
  distToAvgCostPct: number | null;
  distToBreakevenPct: number | null;
  marketValueUsd: number;
  marketValueMad: number;
  unrealizedPnlUsd: number;
  unrealizedPnlMad: number;
  unrealizedPnlPct: number | null;
  netPnlAfterFeesUsd: number | null;
  realizedPnlUsd: number;
  feesPaidUsd: number;
  estimatedExitFeeUsd: number;
  feeDragPercent: number;
  change24hPct: number;
  periodChangePct: number | null;
  rsi14: number | null;
  rsiState: string;
  trendState: string;
  sma20: number | null;
  sma50: number | null;
  annualizedVolPct: number | null;
  maxDrawdownPct: number | null;
  rangePositionPct: number | null;
  buyCount: number;
  sellCount: number;
  avgBuyPrice: number | null;
  avgSellPrice: number | null;
  holdingDays: number | null;
  openOrdersCount: number;
  openOrdersSummary: string[];
  targetBuy: number | null;
  takeProfit: number | null;
  stopLoss: number | null;
  hasPlan: boolean;
  dividendYieldPct: number;
  annualDividendUsd: number;
  walletSplitLabel: string;
  unsettledUsd: number;
  dataQuality: 'binance_klines' | 'eod_cached' | 'estimated' | 'none';
  convictionThesis: string | null;
}

export interface SpexPortfolioQuantitativeBrief {
  asOf: string;
  usdToMad: number;
  eurToMad: number;
  totalLiveValueMad: number;
  totalLiveValueUsd: number;
  netCapitalContributedMad: number;
  netCapitalContributedUsd: number;
  netTotalReturnMad: number;
  netTotalReturnUsd: number;
  netTotalReturnPct: number;
  p2pFxGapMad: number;
  p2pFxGapUsd: number;
  p2pFxGapPct: number;
  stablecoinGapUsd: number;
  tradingPnlExGapMad: number | null;
  tradingPnlExGapUsd: number | null;
  tradingPnlExGapPct: number | null;
  unrealizedPnlMad: number;
  unrealizedPnlUsd: number;
  realizedPnlMad: number;
  realizedPnlUsd: number;
  totalFeesPaidMad: number;
  totalFeesPaidUsd: number;
  estimatedExitFeesUsd: number;
  feeDragPctOfCapital: number;
  dividendsCollectedMad: number;
  annualDividendMad: number;
  portfolioYieldPct: number;
  investableCashMad: number;
  investableCashPct: number;
  stocksValueMad: number;
  stocksWeightPct: number;
  cryptoValueMad: number;
  cryptoWeightPct: number;
  holdingsCount: number;
  watchlistCount: number;
  top1Ticker: string | null;
  top1WeightPct: number;
  top3WeightPct: number;
  hhiIndex: number;
  concentrationLabel: 'Diversified' | 'Moderate' | 'Concentrated';
  breadth: {
    aboveCost: number;
    belowCost: number;
    atOrUnknownCost: number;
    aboveSma50: number;
    belowSma50: number;
    rsiOverbought: number;
    rsiOversold: number;
    missingPlan: number;
    estimatedBars: number;
  };
  bestPerformer: { ticker: string; pct: number; pnlUsd: number } | null;
  worstPerformer: { ticker: string; pct: number; pnlUsd: number } | null;
  binance: {
    connected: boolean;
    lastSyncedAt: string | null;
    totalTradesCount: number;
    buyCount: number;
    sellCount: number;
    buyVolumeUsd: number;
    sellVolumeUsd: number;
    openOrdersCount: number;
    unsettledUsd: number;
    unitemizedUsd: number;
    corporateActionsCount: number;
    assetDividendsCount: number;
    p2pOrderCount: number;
    spotUsd: number;
    fundingUsd: number;
    earnUsd: number;
    stablecoinReserveUsd: number;
    lockedUsd: number;
    feedWarnings: string[];
  };
  holdings: SpexQuantitativeHoldingRow[];
  dataCoverageNote: string;
}

export interface SpexStockReportResponse {
  focus: SpexStockReportFocus;
  period: HoldingsChartPeriod;
  displayCurrency: 'MAD' | 'USD';
  includeCrypto: boolean;
  quantitative: SpexPortfolioQuantitativeBrief;
  aiReport: SpexStockReportAiNarrative | null;
  aiStatus: 'ready' | 'error' | 'unavailable';
  aiError?: string | null;
  generatedAt: string;
  cached: boolean;
  modelUsed: string;
  providerUsed?: 'nvidia' | 'gemini' | null;
  preferredModel?: string;
  fingerprint: string;
}

export type RetrospectiveLetterGrade = 'A+' | 'A' | 'A-' | 'B+' | 'B' | 'B-' | 'C+' | 'C' | 'D' | 'F';

export interface CycleCategoryPerformance {
  category: string;
  actual: number;
  budget: number;
  difference: number;
  percentUsed: number;
  grade: RetrospectiveLetterGrade;
  status: 'under' | 'on_track' | 'warning' | 'over';
  commentary?: string;
}

export interface CycleDailyVelocity {
  date: string;
  dayNumber: number;
  dayOfWeek: string;
  spent: number;
  allowance: number;
  isUnderBudget: boolean;
  cumulativeSpent: number;
}

export interface CyclePaydayAllocation {
  bucket: string;
  recommendedAmount: number;
  rationale: string;
  actionableStep: string;
}

export interface CycleComparison {
  previousPeriodLabel: string;
  expensesChangePercent: number;
  savingsChangePercent: number;
  avgDailySpendChange: number;
  healthScoreChange: number;
}

export interface CyclePeriodSummary {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  year: number;
  month: number;
}

export interface CycleRetrospectiveData {
  id?: string;
  cycleId: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  isCurrentCycle: boolean;
  totalDays: number;
  elapsedDays: number;
  daysRemaining: number;

  // Grade & Scorecard
  letterGrade: RetrospectiveLetterGrade;
  score: number; // 0 - 100
  financialPersona: {
    title: string;
    description: string;
    trait: string;
    icon: string;
  };

  // Financial Figures
  totalInflow: number;
  totalOutflow: number;
  netSavings: number;
  savingsRate: number; // percentage
  dailyAllowance: number;
  avgDailySpend: number;
  daysUnderAllowanceCount: number;
  daysOverAllowanceCount: number;
  safeToSpendEnding: number;
  totalInvested: number;
  totalDebtRepaid: number;

  // Macro 50/30/20 Breakdown
  macroSplit: {
    needs: { amount: number; percent: number; targetPercent: number };
    wants: { amount: number; percent: number; targetPercent: number };
    savings: { amount: number; percent: number; targetPercent: number };
  };

  // Category Matrix
  categories: CycleCategoryPerformance[];

  // Daily Pace Velocity
  dailyVelocity: CycleDailyVelocity[];

  // Comparison
  comparison?: CycleComparison | null;

  // AI Narrative & Recommendations
  verdictTitle: string;
  executiveSummary: string;
  biggestWins: string[];
  financialLeaks: string[];
  paydayAllocations: CyclePaydayAllocation[];
  goldenRule: string;

  // Metadata
  generatedAt: string;
  modelUsed: string;
  isAiGenerated: boolean;
  fallbackReason?: string;
}

export interface ManagedUser {
  id: string;
  uid: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  workspaceMode: WorkspaceMode;
  experienceTier?: ExperienceTier;
  emailVerified?: boolean;
  emailVerifiedAt?: string | null;
  permissions: UserPermissions;
  avatarColor: string;
  notes?: string | null;
  payday: number;
  salary: number;
  emergencyBuffer: number;
  createdAt: string;
  lastLoginAt?: string | null;
  isOwnerAccount: boolean;
  stats: {
    transactionCount: number;
    walletCount: number;
    holdingCount: number;
  };
}

export interface UserAuditLog {
  id: string;
  actorId: string | null;
  actorName: string;
  targetUserId: string | null;
  targetUserName: string;
  action: string;
  details: string;
  createdAt: string;
}

export interface RoleDefinition {
  role: UserRole;
  label: string;
  shortDesc: string;
  description: string;
  defaultWorkspaceMode: WorkspaceMode;
  defaultPermissions: UserPermissions;
}

export interface JournalAuditSummary {
  totalEntries: number;
  totalLines: number;
  totalDebitsMad: number;
  totalCreditsMad: number;
  isSystemBalanced: boolean;
  imbalancedEntriesCount: number;
  backfilledEntriesCount: number;
  reversedEntriesCount: number;
  walletComparison: Array<{
    walletId: string;
    walletName: string;
    walletType: string;
    accountSubtype: string;
    currency: string;
    legacyBalanceMad: number;
    journalDeltaMad: number;
    journalComputedBalanceMad: number;
    discrepancyMad: number;
  }>;
  recentEntries: Array<{
    id: string;
    entryDate: string;
    description: string;
    referenceType: string;
    referenceId: string | null;
    isReversal: boolean;
    isBackfilled: boolean;
    lines: Array<{
      id: string;
      accountCode: string;
      accountType: string;
      walletId: string | null;
      direction: string;
      amountMad: string;
      currency: string;
      memo: string | null;
    }>;
  }>;
}

export interface ExchangeRateRecord {
  id: string;
  baseCurrency: string;
  quoteCurrency: string;
  rate: string;
  effectiveDate: string;
  source: string;
  isStale: boolean;
  updatedAt: string;
}

export interface StatementImportRowRecord {
  id: string;
  batchId: string;
  userId: string;
  walletId: string | null;
  rowDate: string;
  description: string;
  amount: string;
  currency: string;
  externalReference: string | null;
  rowHash: string;
  matchStatus:
    | 'matched'
    | 'unmatched'
    | 'ambiguous'
    | 'duplicate'
    | 'confirmed_linked'
    | 'confirmed_created'
    | 'ignored'
    | string;
  matchConfidence: string;
  suggestedTransactionId: string | null;
  candidateTransactionIdsJson?: string | null;
  linkedTransactionId: string | null;
  createdAt: string;
}

export interface StatementBatchWithRows {
  id: string;
  userId: string;
  walletId: string | null;
  fileName: string;
  fileFormat?: string;
  statementOpeningBalance?: string | null;
  statementClosingBalance?: string | null;
  status?: string;
  totalRows: number;
  matchedCount: number;
  unmatchedCount: number;
  ambiguousCount: number;
  duplicateCount: number;
  reconciledVariance?: string | null;
  createdAt: string;
  rows: StatementImportRowRecord[];
}

export interface FinancialReviewItem {
  id: string;
  userId: string;
  sourceType: 'receipt_ocr' | 'statement_row' | 'voice_capture' | 'subscription_candidate' | 'rule_action' | string;
  status: 'Captured' | 'Needs Review' | 'Confirmed' | 'Linked' | 'Posted' | 'Rejected' | 'Duplicate' | string;
  confidenceScore: string;
  parsedAmount: string;
  parsedCurrency: string;
  parsedDate: string;
  parsedDescription: string;
  parsedCategory: string;
  parsedType: 'Income' | 'Expense' | 'Transfer' | string;
  walletId: string | null;
  linkedTransactionId: string | null;
  counterpartyId?: string | null;
  rawPayloadJson: string | null;
  decisionNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommitmentOccurrence {
  id: string;
  userId: string;
  sourceType: 'subscription' | 'debt_installment' | 'payroll' | 'recurring_income' | 'planned_bill' | string;
  sourceId: string;
  title: string;
  expectedDate: string;
  expectedAmount: string;
  currency: string;
  status: 'scheduled' | 'completed' | 'partial' | 'skipped' | 'overdue' | 'cancelled' | string;
  isNonCashEvent?: boolean;
  paidAmount?: string;
  principalComponent?: string;
  interestComponent?: string;
  feeComponent?: string;
  installmentNumber?: number | null;
  actualDate?: string | null;
  actualAmount?: string | null;
  varianceAmount: string;
  linkedTransactionId: string | null;
  historyJson?: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoalContributionEvent {
  id: string;
  userId: string;
  goalId: string;
  transactionId: string | null;
  sourceWalletId: string | null;
  destinationWalletId: string | null;
  eventType: 'opening_seed' | 'contribution' | 'withdrawal' | 'reallocation' | 'reconciliation' | string;
  amount: string;
  notes: string | null;
  eventDate: string;
  createdAt?: string;
}

export interface SavedWhatIfScenario {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  isApprovedPlan: boolean;
  baselineSnapshotJson: string;
  eventsJson: string;
  assumptionsJson: string;
  projectedSummaryJson: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialRuleItem {
  id: string;
  userId: string;
  name: string;
  enabled: boolean;
  triggerType:
    | 'transaction_posted'
    | 'salary_confirmed'
    | 'balance_threshold_crossed'
    | 'commitment_approaching'
    | 'budget_pace_crossed'
    | string;
  conditionsJson: string;
  actionType: 'send_notification' | 'create_review_draft' | 'suggest_category' | 'prepare_allocation' | string;
  actionPayloadJson: string;
  approvalPolicy: 'notify_only' | 'draft_for_approval' | string;
  version: number;
  lastTriggeredAt: string | null;
  createdAt: string;
}

export interface FinancialRuleLogItem {
  id: string;
  userId: string;
  ruleId: string;
  ruleVersion?: number;
  triggerEventSummary: string;
  proposedResultSummary: string;
  outcomeStatus: string;
  idempotencyKey?: string;
  createdAt: string;
}

export interface ExternalWealthValuationRecord {
  id: string;
  itemId: string;
  estimatedValue: string;
  currency: string;
  fxRateUsed: string;
  fxSource: string;
  valueMad: string;
  valuationDate: string;
  valuationSource: string;
  confidenceLevel: string;
  notes?: string | null;
}

export interface ExternalWealthItem {
  id: string;
  userId: string;
  name: string;
  itemClass: string;
  isLiability: boolean;
  isLiquid: boolean;
  estimatedValue: string;
  valueMad?: number;
  fxRateUsed?: number;
  currency: string;
  valuationDate: string;
  valuationSource: string;
  confidenceLevel?: string;
  isStaleEstimate?: boolean;
  ageDays?: number;
  notes?: string | null;
  valuationHistory?: ExternalWealthValuationRecord[];
}

export interface CounterpartyRecord {
  id: string;
  userId: string;
  canonicalName: string;
  normalizedName: string;
  counterpartyType: 'merchant' | 'person' | 'employer' | 'financial_institution' | 'service_provider' | string;
  aliasesJson: string;
  aliases: string[];
  defaultCategory: string | null;
  website?: string | null;
  contactDetails?: string | null;
  notes?: string | null;
  totalSpendMad: number;
  totalIncomeMad: number;
  transactionCount: number;
  outstandingReceivablesMad: number;
  outstandingPayablesMad: number;
  subscriptionsCount: number;
}

export interface FinancialPositionSnapshot {
  id: string;
  snapshotDate: string;
  reportingCurrency: string;
  bankBalanceMad: string;
  cashBalanceMad: string;
  savingsBalanceMad: string;
  investmentCashMad: string;
  creditCardLiabilityMad: string;
  overdraftLiabilityMad: string;
  receivablesMad: string;
  payablesMad: string;
  investmentMarketValueMad: string;
  externalAssetsMad: string;
  externalLiabilitiesMad: string;
  totalNetWorthMad: string;
  liquidNetWorthMad: string;
  dataSource: string;
  confidenceLevel: string;
  isEstimated: boolean;
  triggerSource: string;
}

export interface NetWorthChangeBridge {
  fromDate: string;
  toDate: string;
  deltaLiquidCashMad: number;
  deltaCreditDebtMad: number;
  deltaReceivablesMad: number;
  deltaPayablesMad: number;
  deltaInvestmentsMad: number;
  deltaExternalNetMad: number;
  totalDeltaMad: number;
}

export interface FinancialIntegrityReport {
  healthy: boolean;
  checkedAt: string;
  totalExceptions: number;
  walletCount: number;
  transactionCount: number;
  journalEntryCount: number;
  checks: {
    unjournaledTransactions: Array<{ id: string; type: string; amount: string; notes: string | null }>;
    duplicateJournalPostings: Array<{ transactionId: string; count: number }>;
    unbalancedJournalEntries: Array<{ id: string; debits: number; credits: number; lineCount: number }>;
    orphanedJournalLines: Array<{ id: string; journalEntryId: string }>;
    orphanedReversals: Array<{ id: string; reversalOfEntryId: string | null }>;
    completedOccurrencesWithoutTx: Array<{ id: string; title: string; expectedDate: string }>;
    brokenStatementLinks: Array<{ id: string; description: string; linkedTransactionId: string | null }>;
    unreconciledGoals: Array<{ id: string; name: string; currentAmount: number; eventNetAmount: number; diff: number }>;
    staleExternalValuations: Array<{ id: string; name: string; valuationDate: string; ageDays: number }>;
  };
}

export interface BackupValidationPreview {
  valid: boolean;
  schemaVersion: string;
  checksumVerified: boolean;
  totalRows: number;
  tablesWithData: Array<{ table: string; count: number }>;
  countsByTable: Record<string, number>;
  referentialIntegrityOk: boolean;
  orphanRecordsDetected: number;
  manifest: Record<string, any> | null;
}

export interface AiActionImpactSimulation {
  before: {
    safeToSpendMad: number;
    dailyAllowanceMad: number;
    totalLiquidityMad: number;
    emergencyBufferMad: number;
  };
  after: {
    safeToSpendMad: number;
    dailyAllowanceMad: number;
    totalLiquidityMad: number;
    emergencyBufferMad: number;
  };
  deltaSafeToSpendMad: number;
  deltaDailyAllowanceMad: number;
  deltaLiquidityMad: number;
  breachesEmergencyBuffer: boolean;
  warnings: string[];
}

export type PocketSweepMode =
  | 'bank_and_cash_recover'
  | 'main_bank_only'
  | 'safe_surplus_only'
  | 'all_pocket_no_recover'
  | 'disabled';

export interface CycleAutomationSettings {
  autoDepositPayroll: boolean;
  sweepMode: PocketSweepMode;
  targetSavingsWalletId: string | null;
  targetGoalId: string | null;
  autoRolloverBudgets: boolean;
  autoScheduleNextPayroll: boolean;
  autoYearlyCloseout: boolean;
  yearlyDriveBackup: boolean;
  updatedAt?: string;
}

export interface CycleCloseoutRunRecord {
  id: string;
  runType: 'monthly' | 'yearly';
  cycleKey: string;
  payrollId: string | null;
  triggerSource: 'auto_payroll' | 'manual_confirm' | 'manual_run' | string;
  status: string;
  sweepMode: string;
  sweptBankAmountMad: number;
  sweptCashAmountMad: number;
  totalSweptAmountMad: number;
  recoveredCashAmountMad: number;
  salaryDepositedMad: number;
  destinationWalletId: string | null;
  budgetsRolledCount: number;
  nextPayrollId: string | null;
  snapshotId: string | null;
  summary: Record<string, any>;
  executedAt: string;
}

export type WishlistPriority = 'essential' | 'high' | 'medium' | 'someday';
export type WishlistItemStatus = 'wanted' | 'cooling_off' | 'ready' | 'purchased' | 'archived';
export type WishlistBundleStatus = 'active' | 'purchased' | 'archived';

export interface WishlistPricePoint {
  price: number;
  recordedAt: string;
  note?: string | null;
}

export interface WishlistItem {
  id: string;
  userId: string;
  name: string;
  estimatedPrice: number;
  currency: string;
  estimatedPriceMad: number;
  initialPrice: number;
  targetPrice: number | null;
  actualPaidPrice: number | null;
  category: string;
  priority: WishlistPriority;
  status: WishlistItemStatus;
  walletId: string | null;
  goalId: string | null;
  contextId: string | null;
  bundleId: string | null;
  merchant: string | null;
  productUrl: string | null;
  notes: string | null;
  coolingOffHours: number;
  coolingOffUntil: string | null;
  priceHistory: WishlistPricePoint[];
  linkedTransactionId: string | null;
  targetBuyDate: string | null;
  purchasedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WishlistBundle {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  contextId: string | null;
  targetDate: string | null;
  status: WishlistBundleStatus;
  createdAt: string;
  updatedAt: string;
}


