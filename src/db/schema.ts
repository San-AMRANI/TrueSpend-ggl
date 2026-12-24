import { relations, sql } from 'drizzle-orm';
import { pgTable, uuid, text, timestamp, decimal, pgEnum, integer, boolean, uniqueIndex, index } from 'drizzle-orm/pg-core';

export const transactionTypeEnum = pgEnum('transaction_type', ['Income', 'Expense', 'Transfer', 'Debt Repayment']);
export const walletTypeEnum = pgEnum('wallet_type', ['Bank', 'Cash', 'Savings', 'Investment']);

export const wallets = pgTable('wallets', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  name: text('name').notNull(), // e.g., 'Main Bank', 'Savings', 'Cash', 'Binance', 'IBKR'
  type: walletTypeEnum('type').notNull(),
  accountSubtype: text('account_subtype').default('Checking').notNull(), // 'Checking' | 'Savings' | 'Cash' | 'Brokerage' | 'CreditCard' | 'Overdraft'
  institutionName: text('institution_name'),
  accountReference: text('account_reference'),
  currency: text('currency').default('MAD').notNull(),
  isMain: boolean('is_main').default(false).notNull(),
  initialBalance: decimal('initial_balance').default('0').notNull(),
  currentBalance: decimal('current_balance').default('0').notNull(),
  creditLimit: decimal('credit_limit').default('0').notNull(),
  liabilityBalance: decimal('liability_balance').default('0').notNull(),
  statementClosingDay: integer('statement_closing_day'),
  paymentDueDay: integer('payment_due_day'),
  minimumPayment: decimal('minimum_payment').default('0').notNull(),
  valuationStatus: text('valuation_status').default('verified').notNull(), // 'verified' | 'manual' | 'synced' | 'stale'
  lastReconciledAt: timestamp('last_reconciled_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('wallets_user_name_unique').on(table.userId, table.name),
  index('wallets_user_id_idx').on(table.userId),
]);

export const accountTypeEnum = pgEnum('account_type', ['Bank', 'Cash', 'Savings', 'Credit']);
export const debtTypeEnum = pgEnum('debt_type', ['Receivable', 'Payable']);
export const debtStatusEnum = pgEnum('debt_status', ['Pending', 'Cleared']);
export const financialContextStatusEnum = pgEnum('financial_context_status', ['Planned', 'Active', 'Completed']);
export const financialContextTypeEnum = pgEnum('financial_context_type', ['Trip', 'Work / Mission', 'Project', 'Life Event', 'Other']);

export const stockPositions = pgTable('stock_positions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  ticker: text('ticker').notNull(),
  companyName: text('company_name').notNull(),
  market: text('market').default('US').notNull(), // 'US' | 'BVC' | 'ETF' | 'GLOBAL'
  sector: text('sector').default('Technology').notNull(),
  instrumentType: text('instrument_type').default('Common Stock').notNull(),
  rawHeldTicker: text('raw_held_ticker'),
  underlyingTicker: text('underlying_ticker'),
  exchange: text('exchange').default('NYSE / NASDAQ'),
  country: text('country').default('United States'),
  shares: decimal('shares').default('0').notNull(),
  avgCostPerShare: decimal('avg_cost_per_share').default('0').notNull(),
  currentPrice: decimal('current_price').default('0').notNull(),
  currency: text('currency').default('USD').notNull(), // 'USD' | 'MAD' | 'EUR'
  annualDividendPerShare: decimal('annual_dividend_per_share').default('0').notNull(),
  targetWeightPercent: decimal('target_weight_percent').default('0').notNull(),
  targetPrice: decimal('target_price'),
  alertAbove: decimal('alert_above'),
  alertBelow: decimal('alert_below'),
  convictionThesis: text('conviction_thesis'),
  isWatchlistOnly: boolean('is_watchlist_only').default(false).notNull(),
  dataSource: text('data_source').default('manual'),
  priceUpdatedAt: timestamp('price_updated_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('stock_positions_user_id_idx').on(table.userId),
]);

export const stockOrders = pgTable('stock_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  positionId: uuid('position_id').references(() => stockPositions.id, { onDelete: 'cascade' }).notNull(),
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  linkedTransactionId: uuid('linked_transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
  action: text('action').notNull(), // 'BUY' | 'SELL' | 'DIVIDEND' | 'SPLIT' | 'FEE_ADJUSTMENT'
  shares: decimal('shares').default('0').notNull(),
  pricePerShare: decimal('price_per_share').default('0').notNull(),
  totalNativeAmount: decimal('total_native_amount').notNull(),
  totalMadAmount: decimal('total_mad_amount').notNull(),
  exchangeRateUsed: decimal('exchange_rate_used').default('1').notNull(),
  feeNative: decimal('fee_native').default('0'),
  taxNative: decimal('tax_native').default('0'),
  splitRatio: decimal('split_ratio').default('1'),
  accountSource: text('account_source').default('manual'),
  realizedPnlMad: decimal('realized_pnl_mad').default('0').notNull(),
  notes: text('notes'),
  executedAt: timestamp('executed_at').defaultNow().notNull(),
}, (table) => [
  index('stock_orders_user_id_idx').on(table.userId),
  index('stock_orders_position_id_idx').on(table.positionId),
  index('stock_orders_linked_tx_idx').on(table.linkedTransactionId),
]);

export const marketDataSymbols = pgTable('market_data_symbols', {
  symbol: text('symbol').primaryKey(),
  rawHeldSymbol: text('raw_held_symbol'),
  underlyingSymbol: text('underlying_symbol'),
  displayName: text('display_name').notNull(),
  instrumentType: text('instrument_type').default('Common Stock').notNull(),
  exchange: text('exchange').default('NASDAQ').notNull(),
  micCode: text('mic_code'),
  country: text('country').default('United States').notNull(),
  sector: text('sector').default('Technology & Cloud').notNull(),
  industry: text('industry'),
  currency: text('currency').default('USD').notNull(),
  provider: text('provider').default('cached_eod').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const marketDataDailyBars = pgTable(
  'market_data_daily_bars',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    symbol: text('symbol').notNull(),
    barDate: text('bar_date').notNull(), // YYYY-MM-DD
    open: decimal('open').notNull(),
    high: decimal('high').notNull(),
    low: decimal('low').notNull(),
    close: decimal('close').notNull(),
    volume: decimal('volume').default('0').notNull(),
    currency: text('currency').default('USD').notNull(),
    provider: text('provider').default('cached_eod').notNull(),
    isAdjusted: boolean('is_adjusted').default(true).notNull(),
    fetchedAt: timestamp('fetched_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('market_data_daily_bars_symbol_date_unique').on(table.symbol, table.barDate),
  ]
);

export const marketDataUsage = pgTable('market_data_usage', {
  id: uuid('id').defaultRandom().primaryKey(),
  utcDate: text('utc_date').notNull(), // YYYY-MM-DD
  utcMinute: text('utc_minute').notNull(), // YYYY-MM-DDTHH:mm
  provider: text('provider').default('twelve_data').notNull(),
  endpoint: text('endpoint').notNull(),
  creditWeight: integer('credit_weight').default(1).notNull(),
  symbolsCount: integer('symbols_count').default(1).notNull(),
  creditsReserved: integer('credits_reserved').default(1).notNull(),
  creditsUsedHeader: integer('credits_used_header'),
  creditsLeftHeader: integer('credits_left_header'),
  status: text('status').default('reserved').notNull(),
  requestId: text('request_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const portfolioDailySnapshots = pgTable(
  'portfolio_daily_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    snapshotDate: text('snapshot_date').notNull(), // YYYY-MM-DD
    baseCurrency: text('base_currency').default('MAD').notNull(),
    totalMarketValueMad: decimal('total_market_value_mad').default('0').notNull(),
    investmentCashMad: decimal('investment_cash_mad').default('0').notNull(),
    netContributionsMad: decimal('net_contributions_mad').default('0').notNull(),
    costBasisMad: decimal('cost_basis_mad').default('0').notNull(),
    unrealizedPnlMad: decimal('unrealized_pnl_mad').default('0').notNull(),
    realizedPnlMad: decimal('realized_pnl_mad').default('0').notNull(),
    dividendsReceivedMad: decimal('dividends_received_mad').default('0').notNull(),
    usdToMadRate: decimal('usd_to_mad_rate').default('9.95').notNull(),
    isEstimated: boolean('is_estimated').default(false).notNull(),
    positionsJson: text('positions_json'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('portfolio_daily_snapshots_user_date_unique').on(table.userId, table.snapshotDate),
  ]
);

export const investmentDividendEvents = pgTable('investment_dividend_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  positionId: uuid('position_id').references(() => stockPositions.id, { onDelete: 'set null' }),
  ticker: text('ticker').notNull(),
  companyName: text('company_name').notNull(),
  declarationDate: text('declaration_date'),
  exDividendDate: text('ex_dividend_date'),
  recordDate: text('record_date'),
  paymentDate: text('payment_date').notNull(),
  dividendPerShare: decimal('dividend_per_share').default('0').notNull(),
  eligibleShares: decimal('eligible_shares').default('0').notNull(),
  currency: text('currency').default('USD').notNull(),
  grossAmount: decimal('gross_amount').default('0').notNull(),
  withholdingTax: decimal('withholding_tax').default('0').notNull(),
  feeAmount: decimal('fee_amount').default('0').notNull(),
  netAmount: decimal('net_amount').default('0').notNull(),
  netAmountMad: decimal('net_amount_mad').default('0').notNull(),
  fxRateUsed: decimal('fx_rate_used').default('9.95').notNull(),
  status: text('status').default('confirmed').notNull(), // 'paid' | 'confirmed' | 'estimated' | 'manual'
  source: text('source').default('manual').notNull(),
  notes: text('notes'),
  verifiedAt: timestamp('verified_at').defaultNow().notNull(),
}, (table) => [
  index('investment_dividend_events_user_id_idx').on(table.userId),
]);

export const investmentSettings = pgTable('investment_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull().unique(),
  reportingCurrency: text('reporting_currency').default('MAD').notNull(),
  selectedBenchmarks: text('selected_benchmarks').default('["SPY","QQQ","MASI"]').notNull(),
  riskFreeRatePercent: decimal('risk_free_rate_percent').default('3.5').notNull(),
  manualUsdMadRate: decimal('manual_usd_mad_rate'),
  twelveDataDisplayApproved: boolean('twelve_data_display_approved').default(false).notNull(),
  targetAllocationsJson: text('target_allocations_json'),
  goalsJson: text('goals_json'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const investmentFundingReceipts = pgTable(
  'investment_funding_receipts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    transactionId: uuid('transaction_id').references(() => transactions.id, { onDelete: 'cascade' }).notNull(),
    channel: text('channel').default('P2P').notNull(), // 'P2P' | 'CARD' | 'WIRE' | 'CRYPTO' | 'OTHER'
    receivedAmount: decimal('received_amount').notNull(),
    receivedAsset: text('received_asset').default('USDT').notNull(), // 'USDT' | 'USDC' | 'FDUSD' | 'USD' | 'EUR'
    effectiveRateMad: decimal('effective_rate_mad'),
    spotUsdToMad: decimal('spot_usd_to_mad'),
    feeAmount: decimal('fee_amount').default('0'),
    feeAsset: text('fee_asset'),
    externalOrderId: text('external_order_id'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('investment_funding_receipts_user_tx_unique').on(table.userId, table.transactionId),
    index('investment_funding_receipts_user_id_idx').on(table.userId),
  ]
);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  uid: text('uid').notNull().unique(),
  username: text('username'),
  displayName: text('display_name'),
  email: text('email').notNull(),
  pendingEmail: text('pending_email'),
  emailVerifiedAt: timestamp('email_verified_at'),
  passwordHash: text('password_hash'),
  passwordUpdatedAt: timestamp('password_updated_at'),
  role: text('role').default('member').notNull(), // 'owner' | 'admin' | 'manager' | 'member' | 'viewer'
  status: text('status').default('active').notNull(), // 'pending_verification' | 'active' | 'suspended' | 'deletion_pending' | 'deleted' | 'legacy_hidden'
  workspaceMode: text('workspace_mode').default('isolated').notNull(), // Deprecated legacy field; isolated private workspaces only
  experienceTier: text('experience_tier').default('advanced').notNull(), // 'basic' | 'advanced'
  onboardingVersion: integer('onboarding_version').default(1).notNull(),
  onboardingStartedAt: timestamp('onboarding_started_at'),
  onboardingCompletedAt: timestamp('onboarding_completed_at'),
  onboardingDismissedAt: timestamp('onboarding_dismissed_at'),
  onboardingStepsJson: text('onboarding_steps_json').default('[]').notNull(),
  locale: text('locale').default('en').notNull(),
  countryCode: text('country_code').default('MA').notNull(),
  timezone: text('timezone').default('Africa/Casablanca').notNull(),
  deletionRequestedAt: timestamp('deletion_requested_at'),
  deletedAt: timestamp('deleted_at'),
  permissions: text('permissions'), // JSON string of UserPermissions
  avatarColor: text('avatar_color').default('indigo'),
  notes: text('notes'),
  lastLoginAt: timestamp('last_login_at'),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at').defaultNow(),
  payday: integer('payday').default(25),
  emergencyBuffer: decimal('emergency_buffer').default('0').notNull(),
  salary: decimal('salary').default('0').notNull(),
  employmentType: text('employment_type').default('employee').notNull(),
  financialCycleMode: text('financial_cycle_mode').default('payday_to_payday').notNull(),
  onboardingStartingPoint: text('onboarding_starting_point').default('mid_cycle').notNull(),
  periodStartDate: text('period_start_date'),
  nextPaydayDate: text('next_payday_date'),
  baseCurrency: text('base_currency').default('MAD').notNull(),
  automatedDriveBackups: integer('automated_drive_backups').default(0),
  lastDriveBackupDate: timestamp('last_drive_backup_date'),
  driveBackupFrequency: text('drive_backup_frequency').default('weekly'),
  googleDriveToken: text('google_drive_token'),
  googleDriveTokenExpiry: timestamp('google_drive_token_expiry'),
  notificationEnabled: integer('notification_enabled').default(0),
  notificationTime: text('notification_time').default('09:00'),
  medicalInsuranceJson: text('medical_insurance_json'),
}, (table) => [
  uniqueIndex('users_email_lower_active_unique').on(sql`LOWER(${table.email})`).where(sql`${table.status} NOT IN ('legacy_hidden', 'deleted')`),
  uniqueIndex('users_username_lower_active_unique').on(sql`LOWER(${table.username})`).where(sql`${table.username} IS NOT NULL AND ${table.status} NOT IN ('legacy_hidden', 'deleted')`),
]);

export const authSessions = pgTable('auth_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  refreshTokenHash: text('refresh_token_hash').notNull().unique(),
  familyId: uuid('family_id').notNull(),
  deviceLabel: text('device_label').default('Web Browser').notNull(),
  userAgent: text('user_agent'),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  lastUsedAt: timestamp('last_used_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  revokedAt: timestamp('revoked_at'),
  replacedBySessionId: uuid('replaced_by_session_id'),
}, (table) => [
  index('auth_sessions_user_expires_idx').on(table.userId, table.expiresAt),
  index('auth_sessions_family_idx').on(table.familyId),
]);

export const emailVerificationTokens = pgTable('email_verification_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  targetEmail: text('target_email').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
}, (table) => [
  index('email_verification_tokens_user_expires_idx').on(table.userId, table.expiresAt),
]);

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
}, (table) => [
  index('password_reset_tokens_user_expires_idx').on(table.userId, table.expiresAt),
]);

export const accountSecurityEvents = pgTable('account_security_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  eventType: text('event_type').notNull(),
  outcome: text('outcome').default('success').notNull(), // 'success' | 'failure' | 'blocked'
  ipAddress: text('ip_address'),
  deviceSummary: text('device_summary'),
  metadataJson: text('metadata_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('account_security_events_user_created_idx').on(table.userId, table.createdAt),
]);

export const invitations = pgTable('invitations', {
  id: uuid('id').defaultRandom().primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  createdByUserId: uuid('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  campaign: text('campaign').default('beta_invite').notNull(),
  expiresAt: timestamp('expires_at'),
  maxUses: integer('max_uses').default(1).notNull(),
  useCount: integer('use_count').default(0).notNull(),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const invitationRedemptions = pgTable('invitation_redemptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  invitationId: uuid('invitation_id').references(() => invitations.id, { onDelete: 'cascade' }).notNull(),
  redeemedByUserId: uuid('redeemed_by_user_id').references(() => users.id, { onDelete: 'cascade' }).notNull().unique(),
  redeemedAt: timestamp('redeemed_at').defaultNow().notNull(),
});

export const templateApplications = pgTable('template_applications', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  templateId: text('template_id').notNull(),
  templateVersion: integer('template_version').default(1).notNull(),
  createdResourceIdsJson: text('created_resource_ids_json').default('[]').notNull(),
  appliedAt: timestamp('applied_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('template_applications_user_template_unique').on(table.userId, table.templateId),
]);

export const emailOutbox = pgTable('email_outbox', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  recipientEmail: text('recipient_email').notNull(),
  templateName: text('template_name').notNull(),
  subject: text('subject').notNull(),
  payloadJson: text('payload_json').notNull(),
  status: text('status').default('pending').notNull(), // 'pending' | 'sent' | 'failed'
  attempts: integer('attempts').default(0).notNull(),
  lastError: text('last_error'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  sentAt: timestamp('sent_at'),
});

export const userAuditLogs = pgTable('user_audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
  actorName: text('actor_name').notNull(),
  targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'set null' }),
  targetUserName: text('target_user_name').notNull(),
  action: text('action').notNull(),
  details: text('details').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const debts = pgTable('debts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  contactName: text('contact_name').notNull(),
  counterpartyType: text('counterparty_type').default('Person').notNull(), // 'Person' | 'Institution' | 'Merchant'
  type: debtTypeEnum('type').notNull(),
  originalAmount: decimal('original_amount').notNull(),
  remainingBalance: decimal('remaining_balance').notNull(),
  principalBalance: decimal('principal_balance').default('0').notNull(),
  accruedInterest: decimal('accrued_interest').default('0').notNull(),
  feesAmount: decimal('fees_amount').default('0').notNull(),
  interestRateApr: decimal('interest_rate_apr').default('0').notNull(),
  rateType: text('rate_type').default('none').notNull(), // 'none' | 'fixed' | 'variable'
  installmentAmount: decimal('installment_amount'),
  installmentFrequency: text('installment_frequency').default('one_time').notNull(), // 'one_time' | 'monthly' | 'biweekly' | 'weekly'
  currency: text('currency').default('MAD').notNull(),
  counterpartyId: uuid('counterparty_id'),
  status: debtStatusEnum('status').notNull(),
  dueDate: timestamp('due_date'),
  createdAt: timestamp('created_at').defaultNow(),
}, (table) => [
  index('debts_user_status_idx').on(table.userId, table.status),
  index('debts_user_created_idx').on(table.userId, table.createdAt),
]);

/** A single, dated payroll configured from the financial calendar. */
export const payrolls = pgTable('payrolls', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  scheduledFor: timestamp('scheduled_for').notNull(),
  amount: decimal('amount').notNull(),
  status: text('status').default('expected').notNull(), // 'expected' | 'confirmed' | 'matched'
  confirmedAmount: decimal('confirmed_amount'),
  confirmedAt: timestamp('confirmed_at'),
  varianceAmount: decimal('variance_amount').default('0').notNull(),
  varianceNotes: text('variance_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('payrolls_user_scheduled_idx').on(table.userId, table.scheduledFor),
]);

export const financialContexts = pgTable('financial_contexts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  name: text('name').notNull(),
  type: financialContextTypeEnum('type').notNull(),
  startDate: timestamp('start_date'),
  endDate: timestamp('end_date'),
  budget: decimal('budget'),
  status: financialContextStatusEnum('status').default('Planned').notNull(),
  notes: text('notes'),
  plannedItemsJson: text('planned_items_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('financial_contexts_user_created_idx').on(table.userId, table.createdAt),
]);

export const transactions = pgTable('transactions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  walletId: uuid('wallet_id').references(() => wallets.id),
  destinationWalletId: uuid('destination_wallet_id').references(() => wallets.id),
  sourceWallet: text('source_wallet'),
  createdAt: timestamp('created_at').defaultNow(),
  amount: decimal('amount').notNull(),
  nativeAmount: decimal('native_amount'),
  currency: text('currency').default('MAD').notNull(),
  exchangeRateUsed: decimal('exchange_rate_used').default('1').notNull(),
  fxSource: text('fx_source').default('locked_at_posting').notNull(), // 'locked_at_posting' | 'manual' | 'estimated_backfill'
  idempotencyKey: text('idempotency_key'),
  counterpartyId: uuid('counterparty_id'),
  type: transactionTypeEnum('type').notNull(),
  category: text('category'),
  categorySplitsJson: text('category_splits_json'),
  medicalClaimJson: text('medical_claim_json'),
  notes: text('notes'),
  /** Present only for income generated from a calendar payroll. */
  payrollId: uuid('payroll_id').references(() => payrolls.id),
  contextId: uuid('context_id').references(() => financialContexts.id),
}, (table) => [
  uniqueIndex('transactions_user_idempotency_key_unique').on(table.userId, table.idempotencyKey),
  index('transactions_user_created_idx').on(table.userId, table.createdAt),
  index('transactions_user_wallet_idx').on(table.userId, table.walletId),
  index('transactions_user_category_idx').on(table.userId, table.category),
  index('transactions_user_context_idx').on(table.userId, table.contextId),
  index('transactions_payroll_id_idx').on(table.payrollId),
]);

/** One installed browser/PWA can register one FCM token and delivery schedule. (Legacy) */
export const notificationDevices = pgTable('notification_devices', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  token: text('token').notNull().unique(),
  enabled: boolean('enabled').default(true).notNull(),
  time: text('time').default('09:00').notNull(),
  timezone: text('timezone').notNull(),
  lastSentOn: text('last_sent_on'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/** Web Push Subscriptions for Notification Engine v2 */
export const pushSubscriptions = pgTable('push_subscriptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

/** User Preferences for Notification Engine v3 (TrueSpend Pulse) */
export const notificationPreferences = pgTable('notification_preferences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id).notNull().unique(),
  enabled: boolean('enabled').default(false).notNull(),
  dailyInsightEnabled: boolean('daily_insight_enabled').default(true).notNull(),
  budgetWarningEnabled: boolean('budget_warning_enabled').default(true).notNull(),
  forecastWarningEnabled: boolean('forecast_warning_enabled').default(true).notNull(),
  debtReminderEnabled: boolean('debt_reminder_enabled').default(true).notNull(),
  anomalyEnabled: boolean('anomaly_enabled').default(true).notNull(),
  goalEnabled: boolean('goal_enabled').default(true).notNull(),
  deliveryTime: text('delivery_time').default('09:00').notNull(),
  timezone: text('timezone').default('Africa/Casablanca').notNull(),
  quietHoursStart: text('quiet_hours_start').default('22:00').notNull(),
  quietHoursEnd: text('quiet_hours_end').default('07:00').notNull(),
  deliveryMode: text('delivery_mode').default('instant_and_briefing').notNull(),
  eveningWrapEnabled: boolean('evening_wrap_enabled').default(false).notNull(),
  eveningWrapTime: text('evening_wrap_time').default('20:30').notNull(),
  smartRulesJson: text('smart_rules_json').default('{}').notNull(),
});

/** Persistent Cross-Device Notification Inbox (TrueSpend Pulse) */
export const userNotifications = pgTable('user_notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  dedupeKey: text('dedupe_key').notNull(),
  pillar: text('pillar').default('guardrails').notNull(), // 'guardrails' | 'commitments' | 'wealth' | 'briefings' | 'system'
  priority: text('priority').default('info').notNull(), // 'urgent' | 'action' | 'info' | 'win'
  title: text('title').notNull(),
  body: text('body').notNull(),
  metricLabel: text('metric_label'),
  actionTab: text('action_tab').default('overview').notNull(),
  actionLabel: text('action_label').default('Open').notNull(),
  status: text('status').default('unread').notNull(), // 'unread' | 'read' | 'snoozed' | 'archived'
  snoozedUntil: timestamp('snoozed_until'),
  source: text('source').default('live_rule').notNull(), // 'live_rule' | 'briefing' | 'automation' | 'test'
  occurredAt: timestamp('occurred_at').defaultNow().notNull(),
  readAt: timestamp('read_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('user_notifications_user_dedupe_unique').on(table.userId, table.dedupeKey),
  index('user_notifications_user_status_idx').on(table.userId, table.status, table.occurredAt),
]);

/** Log of delivered notifications for idempotency */
export const notificationDeliveries = pgTable('notification_deliveries', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id).notNull(),
  type: text('type').notNull(), // DAILY_INSIGHT, BUDGET_WARNING, etc.
  scheduledFor: text('scheduled_for').notNull(), // yyyy-MM-dd
  deliveredAt: timestamp('delivered_at').defaultNow().notNull(),
  status: text('status').default('sent').notNull(),
  metadata: text('metadata'),
}, (table) => [
  uniqueIndex('notification_deliveries_user_type_scheduled_unique').on(
    table.userId,
    table.type,
    table.scheduledFor
  ),
]);

export const splits = pgTable('splits', {
  id: uuid('id').defaultRandom().primaryKey(),
  transactionId: uuid('transaction_id').references(() => transactions.id).notNull(),
  reimbursableAmount: decimal('reimbursable_amount').notNull(),
  linkedContactId: uuid('linked_contact_id').references(() => debts.id),
}, (table) => [
  index('splits_transaction_id_idx').on(table.transactionId),
  index('splits_linked_contact_id_idx').on(table.linkedContactId),
]);

export const goals = pgTable('goals', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  targetAmount: decimal('target_amount').notNull(),
  currentAmount: decimal('current_amount').default('0').notNull(),
  autoSyncBalance: boolean('auto_sync_balance').default(false).notNull(),
  fundingCadence: text('funding_cadence').default('monthly').notNull(), // 'monthly' | 'weekly' | 'biweekly' | 'adhoc'
  plannedContributionAmount: decimal('planned_contribution_amount').default('0').notNull(),
  deadline: timestamp('deadline'),
  category: text('category').default('').notNull(),
  notes: text('notes').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('goals_user_created_idx').on(table.userId, table.createdAt),
]);

export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  amount: decimal('amount').notNull(),
  currency: text('currency').default('MAD').notNull(),
  billingCycle: text('billing_cycle').default('monthly').notNull(), // 'monthly' | 'yearly' | 'quarterly' | 'weekly'
  billingType: text('billing_type').default('fixed').notNull(), // 'fixed' | 'variable'
  minExpectedAmount: decimal('min_expected_amount'),
  maxExpectedAmount: decimal('max_expected_amount'),
  autoUpdateBaseline: boolean('auto_update_baseline').default(false).notNull(),
  category: text('category').default('📱 Telecom & Subscriptions').notNull(),
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  nextBillingDate: timestamp('next_billing_date'),
  status: text('status').default('active').notNull(), // 'active' | 'paused' | 'reviewing' | 'cancelled'
  notes: text('notes'),
  icon: text('icon').default('📱'),
  websiteUrl: text('website_url'),
  counterpartyId: uuid('counterparty_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('subscriptions_user_id_idx').on(table.userId),
]);

export const categoryBudgets = pgTable(
  'category_budgets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id).notNull(),
    category: text('category').notNull(),
    year: integer('year').notNull(),
    month: integer('month').notNull(),
    amount: decimal('amount').notNull(),
    rolloverEnabled: boolean('rollover_enabled').default(false).notNull(),
    rolloverAmount: decimal('rollover_amount').default('0').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('category_budgets_user_category_month_unique').on(
      table.userId,
      table.category,
      table.year,
      table.month,
    ),
    index('category_budgets_user_year_month_idx').on(table.userId, table.year, table.month),
  ],
);

// ─── Core Audit Extensions (Items A through P) ───────────────────────────────

/** A. Balanced Double-Entry Accounting Journal Entries */
export const journalEntries = pgTable('journal_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  transactionId: uuid('transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
  entryType: text('entry_type').default('standard').notNull(), // 'standard' | 'transfer' | 'credit_purchase' | 'credit_settlement' | 'investment' | 'reversal' | 'correction' | 'opening_backfill'
  status: text('status').default('posted').notNull(), // 'posted' | 'reversed'
  reversalOfEntryId: uuid('reversal_of_entry_id'),
  currency: text('currency').default('MAD').notNull(),
  exchangeRateUsed: decimal('exchange_rate_used').default('1').notNull(),
  isEstimatedBackfill: boolean('is_estimated_backfill').default(false).notNull(),
  idempotencyKey: text('idempotency_key'),
  memo: text('memo'),
  postedAt: timestamp('posted_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('journal_entries_user_idempotency_unique').on(table.userId, table.idempotencyKey),
  index('journal_entries_user_id_idx').on(table.userId),
  index('journal_entries_user_posted_idx').on(table.userId, table.postedAt),
  index('journal_entries_user_tx_status_idx').on(table.userId, table.transactionId, table.status),
  index('journal_entries_tx_id_idx').on(table.transactionId),
]);

/** A. Balanced Double-Entry Accounting Journal Lines */
export const journalLines = pgTable('journal_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id, { onDelete: 'cascade' }).notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  accountCode: text('account_code').notNull(), // e.g., '1010-BANK', '2010-CREDIT-CARD', '4010-INCOME', '5010-EXPENSE'
  accountName: text('account_name').notNull(),
  accountClass: text('account_class').notNull(), // 'Asset' | 'Liability' | 'Income' | 'Expense' | 'Equity' | 'Clearing'
  debitMad: decimal('debit_mad').default('0').notNull(),
  creditMad: decimal('credit_mad').default('0').notNull(),
  nativeAmount: decimal('native_amount').default('0').notNull(),
  nativeCurrency: text('native_currency').default('MAD').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('journal_lines_entry_id_idx').on(table.journalEntryId),
  index('journal_lines_user_id_idx').on(table.userId),
  index('journal_lines_user_wallet_idx').on(table.userId, table.walletId),
]);

/** C. Historical Exchange Rates */
export const exchangeRates = pgTable('exchange_rates', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  baseCurrency: text('base_currency').notNull(), // e.g. 'USD', 'EUR'
  quoteCurrency: text('quote_currency').default('MAD').notNull(),
  rate: decimal('rate').notNull(),
  source: text('source').default('reference_feed').notNull(), // 'reference_feed' | 'manual' | 'locked_posting'
  effectiveDate: text('effective_date').notNull(), // YYYY-MM-DD
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('exchange_rates_user_base_date_idx').on(table.userId, table.baseCurrency, table.effectiveDate),
]);

/** D. Statement Import Batches */
export const statementImportBatches = pgTable('statement_import_batches', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'cascade' }).notNull(),
  fileName: text('file_name').notNull(),
  fileFormat: text('file_format').default('CSV').notNull(), // 'CSV' | 'XLSX' | 'TSV'
  statementOpeningBalance: decimal('statement_opening_balance'),
  statementClosingBalance: decimal('statement_closing_balance'),
  reconciledVariance: decimal('reconciled_variance').default('0').notNull(),
  totalRows: integer('total_rows').default(0).notNull(),
  matchedCount: integer('matched_count').default(0).notNull(),
  unmatchedCount: integer('unmatched_count').default(0).notNull(),
  ambiguousCount: integer('ambiguous_count').default(0).notNull(),
  duplicateCount: integer('duplicate_count').default(0).notNull(),
  status: text('status').default('pending_review').notNull(), // 'pending_review' | 'reconciled'
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('statement_import_batches_user_created_idx').on(table.userId, table.createdAt),
]);

/** D. Statement Import Rows */
export const statementImportRows = pgTable('statement_import_rows', {
  id: uuid('id').defaultRandom().primaryKey(),
  batchId: uuid('batch_id').references(() => statementImportBatches.id, { onDelete: 'cascade' }).notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'cascade' }).notNull(),
  rowDate: text('row_date').notNull(),
  description: text('description').notNull(),
  amount: decimal('amount').notNull(),
  currency: text('currency').default('MAD').notNull(),
  externalReference: text('external_reference'),
  rowHash: text('row_hash').notNull(),
  matchStatus: text('match_status').default('unmatched').notNull(), // 'matched' | 'unmatched' | 'ambiguous' | 'duplicate' | 'confirmed_created' | 'confirmed_linked' | 'ignored'
  matchConfidence: decimal('match_confidence').default('0').notNull(),
  suggestedTransactionId: uuid('suggested_transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
  linkedTransactionId: uuid('linked_transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
  counterpartyId: uuid('counterparty_id'),
  candidateTransactionIdsJson: text('candidate_transaction_ids_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('statement_import_rows_user_batch_idx').on(table.userId, table.batchId),
  index('statement_import_rows_user_linked_tx_idx').on(table.userId, table.linkedTransactionId),
]);

/** E. Persistent Financial Review Inbox */
export const financialReviewItems = pgTable('financial_review_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  sourceType: text('source_type').notNull(), // 'receipt_ocr' | 'statement_row' | 'voice_draft' | 'unmatched_investment' | 'suspected_duplicate' | 'recurring_suggestion' | 'rule_category_suggestion'
  status: text('status').default('Needs Review').notNull(), // 'Captured' | 'Needs Review' | 'Confirmed' | 'Linked' | 'Posted' | 'Rejected' | 'Duplicate'
  confidenceScore: decimal('confidence_score').default('0.8').notNull(),
  parsedAmount: decimal('parsed_amount').notNull(),
  parsedCurrency: text('parsed_currency').default('MAD').notNull(),
  parsedDate: text('parsed_date').notNull(),
  parsedDescription: text('parsed_description').notNull(),
  parsedCategory: text('parsed_category'),
  parsedType: text('parsed_type').default('Expense').notNull(),
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  linkedTransactionId: uuid('linked_transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
  counterpartyId: uuid('counterparty_id'),
  rawPayloadJson: text('raw_payload_json'),
  decisionNotes: text('decision_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('financial_review_items_user_status_created_idx').on(table.userId, table.status, table.createdAt),
]);

/** F. Reusable Commitment Occurrences */
export const commitmentOccurrences = pgTable('commitment_occurrences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  sourceType: text('source_type').notNull(), // 'subscription' | 'debt_installment' | 'payroll' | 'recurring_income' | 'planned_bill'
  sourceId: text('source_id').notNull(),
  title: text('title').notNull(),
  expectedDate: text('expected_date').notNull(), // YYYY-MM-DD
  expectedAmount: decimal('expected_amount').notNull(),
  currency: text('currency').default('MAD').notNull(),
  status: text('status').default('scheduled').notNull(), // 'scheduled' | 'completed' | 'overdue' | 'skipped' | 'partial' | 'cancelled'
  isNonCashEvent: boolean('is_non_cash_event').default(false).notNull(),
  paidAmount: decimal('paid_amount').default('0').notNull(),
  principalComponent: decimal('principal_component').default('0').notNull(),
  interestComponent: decimal('interest_component').default('0').notNull(),
  feeComponent: decimal('fee_component').default('0').notNull(),
  installmentNumber: integer('installment_number'),
  actualDate: text('actual_date'),
  actualAmount: decimal('actual_amount'),
  varianceAmount: decimal('variance_amount').default('0').notNull(),
  linkedTransactionId: uuid('linked_transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
  historyJson: text('history_json'), // Preserves original & renegotiated dates/amounts/reasons
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('commitment_occurrences_user_source_date_unique').on(
    table.userId,
    table.sourceType,
    table.sourceId,
    table.expectedDate
  ),
  index('commitment_occurrences_user_expected_idx').on(table.userId, table.expectedDate),
  index('commitment_occurrences_user_status_expected_idx').on(table.userId, table.status, table.expectedDate),
]);

/** I. Auditable Goal & Sinking-Fund Contribution Events */
export const goalContributionEvents = pgTable('goal_contribution_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  goalId: uuid('goal_id').references(() => goals.id, { onDelete: 'cascade' }).notNull(),
  transactionId: uuid('transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
  sourceWalletId: uuid('source_wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  destinationWalletId: uuid('destination_wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  eventType: text('event_type').default('contribution').notNull(), // 'contribution' | 'withdrawal' | 'reconciliation'
  amount: decimal('amount').notNull(),
  eventDate: text('event_date').notNull(), // YYYY-MM-DD
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('goal_contribution_events_user_goal_date_idx').on(table.userId, table.goalId, table.eventDate),
]);

/** J. Saved & Comparable Multi-Event What-If Scenarios */
export const savedScenarios = pgTable('saved_scenarios', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  description: text('description'),
  baselineSnapshotJson: text('baseline_snapshot_json').notNull(),
  eventsJson: text('events_json').notNull(), // Array of dated scenario events
  assumptionsJson: text('assumptions_json').notNull(),
  projectedSummaryJson: text('projected_summary_json').notNull(),
  isApprovedPlan: boolean('is_approved_plan').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('saved_scenarios_user_updated_idx').on(table.userId, table.updatedAt),
]);

/** K. User-Configurable Financial Rules */
export const financialRules = pgTable('financial_rules', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  triggerType: text('trigger_type').notNull(), // 'salary_confirmed' | 'transaction_posted' | 'balance_threshold_crossed' | 'commitment_approaching' | 'budget_pace_crossed'
  conditionsJson: text('conditions_json').notNull(), // { walletId?, category?, minAmount?, maxAmount?, threshold? }
  actionType: text('action_type').notNull(), // 'send_notification' | 'create_review_draft' | 'suggest_category' | 'prepare_allocation'
  actionPayloadJson: text('action_payload_json').notNull(),
  approvalPolicy: text('approval_policy').default('notify_only').notNull(), // 'notify_only' | 'create_draft' | 'request_approval'
  version: integer('version').default(1).notNull(),
  lastTriggeredAt: timestamp('last_triggered_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('financial_rules_user_enabled_trigger_idx').on(table.userId, table.enabled, table.triggerType),
]);

/** K. Financial Rule Execution Audit Logs */
export const financialRuleLogs = pgTable('financial_rule_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  ruleId: uuid('rule_id').references(() => financialRules.id, { onDelete: 'cascade' }).notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  ruleVersion: integer('rule_version').default(1).notNull(),
  triggerEventSummary: text('trigger_event_summary').notNull(),
  proposedResultSummary: text('proposed_result_summary').notNull(),
  outcomeStatus: text('outcome_status').default('executed').notNull(), // 'notified' | 'draft_created' | 'awaiting_approval' | 'approved' | 'rate_limited'
  idempotencyKey: text('idempotency_key').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('financial_rule_logs_user_created_idx').on(table.userId, table.createdAt),
]);

/** L. External Assets & Liabilities for Unified Net Worth */
export const externalWealthItems = pgTable('external_wealth_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  itemClass: text('item_class').notNull(), // 'Property' | 'Vehicle' | 'PreciousMetals' | 'PrivateInvestment' | 'PersonalLoan' | 'CreditFacility' | 'OtherAsset' | 'OtherLiability'
  isLiability: boolean('is_liability').default(false).notNull(),
  isLiquid: boolean('is_liquid').default(false).notNull(),
  estimatedValue: decimal('estimated_value').notNull(),
  currency: text('currency').default('MAD').notNull(),
  valuationDate: text('valuation_date').notNull(), // YYYY-MM-DD
  valuationSource: text('valuation_source').default('manual_estimate').notNull(), // 'manual_estimate' | 'appraisal' | 'statement_verified'
  confidenceLevel: text('confidence_level').default('medium').notNull(), // 'high' | 'medium' | 'low'
  isExternallyVerified: boolean('is_externally_verified').default(false).notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('external_wealth_items_user_valdate_idx').on(table.userId, table.valuationDate),
]);

// ─── Next-Update Extensions (Position History, Counterparties, Outbox) ───────

/** 1. Transactional Outbox for Post-Commit Notifications & Rules */
export const domainEventOutbox = pgTable('domain_event_outbox', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  eventType: text('event_type').notNull(), // 'transaction_posted' | 'salary_confirmed' | 'balance_threshold_crossed' | 'commitment_approaching' | 'budget_pace_crossed'
  aggregateId: text('aggregate_id').notNull(),
  payloadJson: text('payload_json').notNull(),
  status: text('status').default('pending').notNull(), // 'pending' | 'processed' | 'failed'
  attempts: integer('attempts').default(0).notNull(),
  lastError: text('last_error'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  processedAt: timestamp('processed_at'),
}, (table) => [
  index('domain_event_outbox_user_status_idx').on(table.userId, table.status),
  index('domain_event_outbox_status_idx').on(table.status, table.createdAt),
]);

/** 3a. Whole-Financial-Position Historical Snapshots */
export const financialPositionSnapshots = pgTable('financial_position_snapshots', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  snapshotDate: text('snapshot_date').notNull(), // YYYY-MM-DD
  reportingCurrency: text('reporting_currency').default('MAD').notNull(),
  bankBalanceMad: decimal('bank_balance_mad').default('0').notNull(),
  cashBalanceMad: decimal('cash_balance_mad').default('0').notNull(),
  savingsBalanceMad: decimal('savings_balance_mad').default('0').notNull(),
  investmentCashMad: decimal('investment_cash_mad').default('0').notNull(),
  creditCardLiabilityMad: decimal('credit_card_liability_mad').default('0').notNull(),
  overdraftLiabilityMad: decimal('overdraft_liability_mad').default('0').notNull(),
  receivablesMad: decimal('receivables_mad').default('0').notNull(),
  payablesMad: decimal('payables_mad').default('0').notNull(),
  investmentMarketValueMad: decimal('investment_market_value_mad').default('0').notNull(),
  externalAssetsMad: decimal('external_assets_mad').default('0').notNull(),
  externalLiabilitiesMad: decimal('external_liabilities_mad').default('0').notNull(),
  totalNetWorthMad: decimal('total_net_worth_mad').default('0').notNull(),
  liquidNetWorthMad: decimal('liquid_net_worth_mad').default('0').notNull(),
  fxRatesJson: text('fx_rates_json').notNull(),
  componentsJson: text('components_json').notNull(),
  dataSource: text('data_source').default('computed').notNull(), // 'verified_reconciled' | 'computed' | 'estimated'
  confidenceLevel: text('confidence_level').default('high').notNull(), // 'high' | 'medium' | 'low'
  isEstimated: boolean('is_estimated').default(false).notNull(),
  triggerSource: text('trigger_source').default('manual').notNull(), // 'manual' | 'daily' | 'event'
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('financial_position_snapshots_user_date_unique').on(table.userId, table.snapshotDate),
]);

/** 3b. External Wealth Valuation History (Preserves Prior Appraisals on Edit) */
export const externalWealthValuations = pgTable('external_wealth_valuations', {
  id: uuid('id').defaultRandom().primaryKey(),
  itemId: uuid('item_id').references(() => externalWealthItems.id, { onDelete: 'cascade' }).notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  estimatedValue: decimal('estimated_value').notNull(),
  currency: text('currency').default('MAD').notNull(),
  fxRateUsed: decimal('fx_rate_used').default('1').notNull(),
  fxSource: text('fx_source').default('reference_feed').notNull(),
  valueMad: decimal('value_mad').notNull(),
  valuationDate: text('valuation_date').notNull(), // YYYY-MM-DD
  valuationSource: text('valuation_source').default('manual_estimate').notNull(),
  confidenceLevel: text('confidence_level').default('medium').notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('external_wealth_valuations_user_item_date_idx').on(table.userId, table.itemId, table.valuationDate),
]);

/** 4. Normalized Counterparty & Merchant Identity Registry */
export const counterparties = pgTable('counterparties', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  canonicalName: text('canonical_name').notNull(),
  normalizedName: text('normalized_name').notNull(),
  counterpartyType: text('counterparty_type').default('merchant').notNull(), // 'merchant' | 'person' | 'employer' | 'financial_institution' | 'service_provider'
  aliasesJson: text('aliases_json').default('[]').notNull(),
  defaultCategory: text('default_category'),
  website: text('website'),
  logoUrl: text('logo_url'),
  contactDetails: text('contact_details'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  uniqueIndex('counterparties_user_normalized_unique').on(table.userId, table.normalizedName),
]);

// ─── Relations ────────────────────────────────────────────────────────────────

export const usersRelations = relations(users, ({ many, one }) => ({
  transactions: many(transactions),
  debts: many(debts),
  categoryBudgets: many(categoryBudgets),
  payrolls: many(payrolls),
  financialContexts: many(financialContexts),
  goals: many(goals),
  subscriptions: many(subscriptions),
  wishlistBundles: many(wishlistBundles),
  wishlistItems: many(wishlistItems),
  notificationDevices: many(notificationDevices),
  pushSubscriptions: many(pushSubscriptions),
  notificationPreferences: one(notificationPreferences),
  notificationDeliveries: many(notificationDeliveries),
}));

export const financialContextsRelations = relations(financialContexts, ({ one, many }) => ({
  user: one(users, {
    fields: [financialContexts.userId],
    references: [users.id],
  }),
  transactions: many(transactions),
}));

export const transactionsRelations = relations(transactions, ({ one }) => ({
  user: one(users, {
    fields: [transactions.userId],
    references: [users.id],
  }),
  wallet: one(wallets, {
    fields: [transactions.walletId],
    references: [wallets.id],
  }),
  split: one(splits, {
    fields: [transactions.id],
    references: [splits.transactionId],
  }),
  payroll: one(payrolls, {
    fields: [transactions.payrollId],
    references: [payrolls.id],
  }),
  context: one(financialContexts, {
    fields: [transactions.contextId],
    references: [financialContexts.id],
  }),
}));

export const payrollsRelations = relations(payrolls, ({ one, many }) => ({
  user: one(users, {
    fields: [payrolls.userId],
    references: [users.id],
  }),
  wallet: one(wallets, {
    fields: [payrolls.walletId],
    references: [wallets.id],
  }),
  transactions: many(transactions),
}));

export const notificationDevicesRelations = relations(notificationDevices, ({ one }) => ({
  user: one(users, {
    fields: [notificationDevices.userId],
    references: [users.id],
  }),
}));

export const pushSubscriptionsRelations = relations(pushSubscriptions, ({ one }) => ({
  user: one(users, {
    fields: [pushSubscriptions.userId],
    references: [users.id],
  }),
}));

export const notificationPreferencesRelations = relations(notificationPreferences, ({ one }) => ({
  user: one(users, {
    fields: [notificationPreferences.userId],
    references: [users.id],
  }),
}));

export const notificationDeliveriesRelations = relations(notificationDeliveries, ({ one }) => ({
  user: one(users, {
    fields: [notificationDeliveries.userId],
    references: [users.id],
  }),
}));

export const debtsRelations = relations(debts, ({ one }) => ({
  user: one(users, {
    fields: [debts.userId],
    references: [users.id],
  }),
}));

export const splitsRelations = relations(splits, ({ one }) => ({
  transaction: one(transactions, {
    fields: [splits.transactionId],
    references: [transactions.id],
  }),
  linkedContact: one(debts, {
    fields: [splits.linkedContactId],
    references: [debts.id],
  }),
}));

export const categoryBudgetsRelations = relations(categoryBudgets, ({ one }) => ({
  user: one(users, {
    fields: [categoryBudgets.userId],
    references: [users.id],
  }),
}));

export const cycleAutomationSettings = pgTable('cycle_automation_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull().unique(),
  autoDepositPayroll: boolean('auto_deposit_payroll').default(true).notNull(),
  sweepMode: text('sweep_mode').default('bank_and_cash_recover').notNull(), // 'bank_and_cash_recover' | 'main_bank_only' | 'safe_surplus_only' | 'all_pocket_no_recover' | 'disabled'
  targetSavingsWalletId: uuid('target_savings_wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  targetGoalId: uuid('target_goal_id').references(() => goals.id, { onDelete: 'set null' }),
  autoRolloverBudgets: boolean('auto_rollover_budgets').default(true).notNull(),
  autoScheduleNextPayroll: boolean('auto_schedule_next_payroll').default(false).notNull(),
  autoYearlyCloseout: boolean('auto_yearly_closeout').default(true).notNull(),
  yearlyDriveBackup: boolean('yearly_drive_backup').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const cycleCloseoutRuns = pgTable(
  'cycle_closeout_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    runType: text('run_type').notNull(), // 'monthly' | 'yearly'
    cycleKey: text('cycle_key').notNull(), // 'YYYY-MM' for monthly, 'YYYY' for yearly
    payrollId: uuid('payroll_id').references(() => payrolls.id, { onDelete: 'set null' }),
    triggerSource: text('trigger_source').default('auto_payroll').notNull(), // 'auto_payroll' | 'manual_confirm' | 'manual_run'
    status: text('status').default('completed').notNull(), // 'completed' | 'partial' | 'skipped'
    sweepMode: text('sweep_mode').default('bank_and_cash_recover').notNull(),
    sweptBankAmountMad: decimal('swept_bank_amount_mad').default('0').notNull(),
    sweptCashAmountMad: decimal('swept_cash_amount_mad').default('0').notNull(),
    totalSweptAmountMad: decimal('total_swept_amount_mad').default('0').notNull(),
    recoveredCashAmountMad: decimal('recovered_cash_amount_mad').default('0').notNull(),
    salaryDepositedMad: decimal('salary_deposited_mad').default('0').notNull(),
    destinationWalletId: uuid('destination_wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
    budgetsRolledCount: integer('budgets_rolled_count').default(0).notNull(),
    nextPayrollId: uuid('next_payroll_id').references(() => payrolls.id, { onDelete: 'set null' }),
    snapshotId: uuid('snapshot_id'),
    summaryJson: text('summary_json').default('{}').notNull(),
    executedAt: timestamp('executed_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('cycle_closeout_runs_user_type_key_unique').on(table.userId, table.runType, table.cycleKey),
    index('cycle_closeout_runs_user_executed_idx').on(table.userId, table.executedAt),
  ]
);

export const walletsRelations = relations(wallets, ({ one, many }) => ({
  user: one(users, {
    fields: [wallets.userId],
    references: [users.id],
  }),
  goals: many(goals),
  subscriptions: many(subscriptions),
  transactions: many(transactions),
  payrolls: many(payrolls),
  stockPositions: many(stockPositions),
}));

export const goalsRelations = relations(goals, ({ one }) => ({
  user: one(users, {
    fields: [goals.userId],
    references: [users.id],
  }),
  wallet: one(wallets, {
    fields: [goals.walletId],
    references: [wallets.id],
  }),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  user: one(users, {
    fields: [subscriptions.userId],
    references: [users.id],
  }),
  wallet: one(wallets, {
    fields: [subscriptions.walletId],
    references: [wallets.id],
  }),
}));

export const stockPositionsRelations = relations(stockPositions, ({ one, many }) => ({
  user: one(users, {
    fields: [stockPositions.userId],
    references: [users.id],
  }),
  wallet: one(wallets, {
    fields: [stockPositions.walletId],
    references: [wallets.id],
  }),
  orders: many(stockOrders),
}));

export const stockOrdersRelations = relations(stockOrders, ({ one }) => ({
  user: one(users, {
    fields: [stockOrders.userId],
    references: [users.id],
  }),
  position: one(stockPositions, {
    fields: [stockOrders.positionId],
    references: [stockPositions.id],
  }),
  wallet: one(wallets, {
    fields: [stockOrders.walletId],
    references: [wallets.id],
  }),
  linkedTransaction: one(transactions, {
    fields: [stockOrders.linkedTransactionId],
    references: [transactions.id],
  }),
}));

// ─── Wishlist & Planned Purchases ─────────────────────────────────────────────

export const wishlistBundles = pgTable('wishlist_bundles', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  description: text('description'),
  contextId: uuid('context_id').references(() => financialContexts.id, { onDelete: 'set null' }),
  targetDate: timestamp('target_date'),
  status: text('status').default('active').notNull(), // 'active' | 'purchased' | 'archived'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('wishlist_bundles_user_created_idx').on(table.userId, table.createdAt),
]);

export const wishlistItems = pgTable('wishlist_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
  name: text('name').notNull(),
  estimatedPrice: decimal('estimated_price').notNull(),
  currency: text('currency').default('MAD').notNull(),
  estimatedPriceMad: decimal('estimated_price_mad').notNull(),
  initialPrice: decimal('initial_price').notNull(),
  targetPrice: decimal('target_price'),
  actualPaidPrice: decimal('actual_paid_price'),
  category: text('category').default('🛍️ Shopping & Personal').notNull(),
  priority: text('priority').default('medium').notNull(), // 'essential' | 'high' | 'medium' | 'someday'
  status: text('status').default('wanted').notNull(), // 'wanted' | 'purchased' | 'archived'
  walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
  goalId: uuid('goal_id').references(() => goals.id, { onDelete: 'set null' }),
  contextId: uuid('context_id').references(() => financialContexts.id, { onDelete: 'set null' }),
  bundleId: uuid('bundle_id').references(() => wishlistBundles.id, { onDelete: 'set null' }),
  merchant: text('merchant'),
  productUrl: text('product_url'),
  notes: text('notes'),
  coolingOffHours: integer('cooling_off_hours').default(0).notNull(),
  coolingOffUntil: timestamp('cooling_off_until'),
  priceHistoryJson: text('price_history_json').default('[]').notNull(),
  linkedTransactionId: uuid('linked_transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
  targetBuyDate: timestamp('target_buy_date'),
  purchasedAt: timestamp('purchased_at'),
  archivedAt: timestamp('archived_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('wishlist_items_user_status_created_idx').on(table.userId, table.status, table.createdAt),
  index('wishlist_items_bundle_id_idx').on(table.bundleId),
]);

export const wishlistBundlesRelations = relations(wishlistBundles, ({ one, many }) => ({
  user: one(users, {
    fields: [wishlistBundles.userId],
    references: [users.id],
  }),
  context: one(financialContexts, {
    fields: [wishlistBundles.contextId],
    references: [financialContexts.id],
  }),
  items: many(wishlistItems),
}));

export const wishlistItemsRelations = relations(wishlistItems, ({ one }) => ({
  user: one(users, {
    fields: [wishlistItems.userId],
    references: [users.id],
  }),
  wallet: one(wallets, {
    fields: [wishlistItems.walletId],
    references: [wallets.id],
  }),
  goal: one(goals, {
    fields: [wishlistItems.goalId],
    references: [goals.id],
  }),
  context: one(financialContexts, {
    fields: [wishlistItems.contextId],
    references: [financialContexts.id],
  }),
  bundle: one(wishlistBundles, {
    fields: [wishlistItems.bundleId],
    references: [wishlistBundles.id],
  }),
  linkedTransaction: one(transactions, {
    fields: [wishlistItems.linkedTransactionId],
    references: [transactions.id],
  }),
}));

export const transactionTemplates = pgTable(
  'transaction_templates',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    name: text('name').notNull(),
    transactionType: text('transaction_type').notNull(), // 'Expense' | 'Income' | 'Transfer'
    defaultAmount: decimal('default_amount'),
    currency: text('currency').default('MAD').notNull(),
    sourceWalletId: uuid('source_wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
    destinationWalletId: uuid('destination_wallet_id').references(() => wallets.id, { onDelete: 'set null' }),
    category: text('category'),
    merchantCanonical: text('merchant_canonical'),
    notesTemplate: text('notes_template'),
    contextId: uuid('context_id').references(() => financialContexts.id, { onDelete: 'set null' }),
    isFavorite: boolean('is_favorite').default(false).notNull(),
    usageCount: integer('usage_count').default(0).notNull(),
    lastUsedAt: timestamp('last_used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('transaction_templates_user_usage_idx').on(table.userId, table.isFavorite, table.usageCount),
  ]
);

export const transactionTemplatesRelations = relations(transactionTemplates, ({ one }) => ({
  user: one(users, {
    fields: [transactionTemplates.userId],
    references: [users.id],
  }),
  sourceWallet: one(wallets, {
    fields: [transactionTemplates.sourceWalletId],
    references: [wallets.id],
  }),
  destinationWallet: one(wallets, {
    fields: [transactionTemplates.destinationWalletId],
    references: [wallets.id],
  }),
  context: one(financialContexts, {
    fields: [transactionTemplates.contextId],
    references: [financialContexts.id],
  }),
}));

export const spexConversations = pgTable(
  'spex_conversations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    conversationId: text('conversation_id').notNull(),
    payloadEncrypted: text('payload_encrypted').notNull(),
    messageCount: integer('message_count').default(0).notNull(),
    pinned: boolean('pinned').default(false).notNull(),
    createdAtMs: text('created_at_ms').notNull(),
    updatedAtMs: text('updated_at_ms').notNull(),
    deletedAtMs: text('deleted_at_ms'),
    syncedAt: timestamp('synced_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('spex_conversations_user_conv_unique').on(table.userId, table.conversationId),
    index('spex_conversations_user_synced_idx').on(table.userId, table.syncedAt),
  ]
);

export const spexConversationsRelations = relations(spexConversations, ({ one }) => ({
  user: one(users, {
    fields: [spexConversations.userId],
    references: [users.id],
  }),
}));
