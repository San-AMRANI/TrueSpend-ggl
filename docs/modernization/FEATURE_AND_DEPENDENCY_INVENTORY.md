# TrueSpend Feature & Dependency Inventory

- **Baseline Commit**: `f64519d075a1e7beadd6e60f37dc9f47fa67cb7c` (`San-AMRANI/TrueSpend-ggl`, `main`)
- **Inventory Date**: 2026-12-22

---

## 1. Frontend Navigation Destinations (18 Workspaces)

Defined in `src/config/navigation.ts` across 6 navigation groups:

| Group | Tab ID | Label | Placement | Quick Mobile |
| --- | --- | --- | --- | --- |
| Home | `overview` | Overview | `primary` | Yes |
| Money & Accounts | `accounts` | Accounts | `primary` | Yes |
| Money & Accounts | `transactions` | Transactions | `primary` | Yes |
| Money & Accounts | `investments` | Stocks & Equities | `primary` | No |
| Commitments & Budgets | `budgets` | Budgets | `primary` | No |
| Commitments & Budgets | `calendar` | Calendar & Cash Flow | `primary` | No |
| Commitments & Budgets | `subscriptions` | Subscriptions | `more` | No |
| Commitments & Budgets | `debts` | Debts & Splits | `more` | No |
| Planning & Forecasting | `goals` | Goals | `more` | No |
| Planning & Forecasting | `wishlist` | Wishlist | `primary` | No |
| Planning & Forecasting | `forecast` | Forecast | `primary` | No |
| Planning & Forecasting | `calculators` | Simulators | `primary` | No |
| Intelligence & Reports | `analytics` | Analytics | `more` | No |
| Intelligence & Reports | `reports` | Reports & Retro | `more` | No |
| Intelligence & Reports | `contexts` | Contexts | `more` | No |
| Intelligence & Reports | `chat` | Spex AI | `primary` | Yes |
| Administration | `users` | Users & Roles | `more` | No |
| Administration | `settings` | Settings | `settings` | No |

Experience tiers (`basic` vs `advanced`) are enforced via `src/lib/entitlements.ts` and backend `requireFeature` middleware (`src/middleware/auth.ts`), completely separated from RBAC roles (`owner`, `admin`, `manager`, `member`, `viewer`).

---

## 2. Backend HTTP Architecture

### Entry Point & Middleware
- `server.ts`: Express server on port `3000`, `trust proxy = 1`, HTTP compression (`server/middleware/compression.ts`), JSON body parser (`10mb`), cookie parser, strict security headers (`X-Content-Type-Options`, `Referrer-Policy`, production `X-Frame-Options: DENY` & `HSTS`), strict origin-allowlist CORS, `/api/download-apk`, lazy API router + Vite dev middleware warmup, graceful `SIGINT`/`SIGTERM` shutdown.
- `src/middleware/auth.ts`: `requireAuth` (JWT Bearer + active DB session validation with short TTL cache bypassed on mutations/identity endpoints, email verification gate, status guards, strict isolated tenant `req.userId`, RBAC write guards), `requireVerifiedAccount`, `requireFeature`, `requireUserManager`, `requireTrustedOriginForCookieAuth`.

### Route Modules (`server/routes/` — 24 files)
`index.ts` (includes `GET /api/health` + schema readiness gate), `assetLogoRoutes.ts`, `authRoutes.ts`, `categoryBudgetRoutes.ts`, `chatRoutes.ts`, `contextRoutes.ts`, `coreAuditRoutes.ts`, `cycleCloseoutRoutes.ts`, `cycleRetrospectiveRoutes.ts`, `debtRoutes.ts`, `goalRoutes.ts`, `investmentRoutes.ts`, `kpiRoutes.ts`, `notificationRoutes.ts`, `onboardingRoutes.ts`, `payrollRoutes.ts`, `receiptRoutes.ts`, `seedRoutes.ts`, `settingsRoutes.ts`, `subscriptionRoutes.ts`, `transactionRoutes.ts`, `userManagementRoutes.ts`, `walletRoutes.ts`, `wishlistRoutes.ts`.

### Controllers (`server/controllers/` — 22 files)
`AiActionController.ts`, `AuthController.ts`, `CategoryBudgetController.ts`, `ChatController.ts`, `ContextController.ts`, `CycleCloseoutController.ts`, `CycleRetrospectiveController.ts`, `DebtController.ts`, `GoalController.ts`, `InvestmentController.ts`, `KpiController.ts`, `NotificationController.ts`, `PayrollController.ts`, `ProfileOnboardingController.ts`, `ReceiptController.ts`, `SeedController.ts`, `SettingsController.ts`, `SubscriptionController.ts`, `TransactionController.ts`, `UserManagementController.ts`, `WalletController.ts`, `WishlistController.ts`.

### Services (`server/services/` — 36 files)
`AiActionGateway.ts`, `AuthService.ts`, `AuthSessionCache.ts`, `BankNotificationParser.ts`, `BinanceService.ts`, `CategoryBudgetService.ts`, `ChatService.ts`, `CoreAuditService.ts`, `CycleCloseoutService.ts`, `CycleRetrospectiveService.ts`, `DebtService.ts`, `emailDeliveryHelpers.ts`, `EmailService.ts`, `GeminiClient.ts`, `GoalService.ts`, `InvestmentService.ts`, `KpiService.ts`, `LiveVoiceGateway.ts`, `LiveVoiceHttpService.ts`, `LocalFinancialEngine.ts`, `MarketDataService.ts`, `NotificationScheduler.ts`, `NvidiaClient.ts`, `OnboardingService.ts`, `PayrollService.ts`, `PushService.ts`, `ReceiptExtractionService.ts`, `SecurityCrypto.ts`, `SeedService.ts`, `SettingsService.ts`, `SpexStockReportService.ts`, `SubscriptionService.ts`, `TemplateService.ts`, `TransactionService.ts`, `UserManagementService.ts`, `WalletService.ts`, `WishlistService.ts`.

### Repositories (`server/repositories/` — 9 files)
`CategoryBudgetRepository.ts`, `DebtRepository.ts`, `GoalRepository.ts`, `InvestmentRepository.ts`, `PayrollRepository.ts`, `SubscriptionRepository.ts`, `TransactionRepository.ts`, `UserRepository.ts`, `WalletRepository.ts`.

---

## 3. Database Schema Inventory (`src/db/schema.ts` — 52 Tables + 2 Migration Meta Tables)

Database runtime (`src/db/index.ts`) supports external PostgreSQL (`POSTGRES_URL` / `DATABASE_URL` / `SQL_HOST`) and embedded PGlite (`memory://` in tests, `.data/truespend-pglite` in local dev).

- **Identity, Auth & RBAC (10)**: `users`, `auth_sessions`, `email_verification_tokens`, `password_reset_tokens`, `account_security_events`, `invitations`, `invitation_redemptions`, `template_applications`, `email_outbox`, `user_audit_logs`
- **Core Personal Finance (9)**: `wallets`, `payrolls`, `financial_contexts`, `transactions`, `splits`, `debts`, `goals`, `subscriptions`, `category_budgets`
- **Accounting, FX, Reconciliation & Rules (13)**: `journal_entries`, `journal_lines`, `exchange_rates`, `statement_import_batches`, `statement_import_rows`, `financial_review_items`, `commitment_occurrences`, `goal_contribution_events`, `saved_scenarios`, `financial_rules`, `financial_rule_logs`, `domain_event_outbox`, `counterparties`
- **Wealth & Position Snapshots (3)**: `external_wealth_items`, `external_wealth_valuations`, `financial_position_snapshots`
- **Investments & Market Data (9)**: `stock_positions`, `stock_orders`, `market_data_symbols`, `market_data_daily_bars`, `market_data_usage`, `portfolio_daily_snapshots`, `investment_dividend_events`, `investment_settings`, `investment_funding_receipts`
- **Notifications (4)**: `notification_devices`, `push_subscriptions`, `notification_preferences`, `notification_deliveries`
- **Cycle Closeout & Wishlist (4)**: `cycle_automation_settings`, `cycle_closeout_runs`, `wishlist_bundles`, `wishlist_items`
- **Migration Infrastructure (`src/db/index.ts` — 2)**: `schema_migrations` (versioned ledger with SHA-256 checksum & failure tracking), `_truespend_schema_meta` (fast-path version pointer)

---

## 4. Background Jobs, Real-Time & Offline Mechanisms

- **Server Scheduler**: `NotificationScheduler` initialized in `server.ts` background warmup (scheduled insights, alerts, reminders, delivery idempotency via `notification_deliveries`).
- **Real-Time WebSocket**: `LiveVoiceGateway` attached to the HTTP server in `server.ts` (Spex Live Voice streaming + HTTP fallback `LiveVoiceHttpService`).
- **Client Offline Outbox & Local Storage**:
  - `src/lib/offlineOutbox.ts`: AES-GCM encrypted user-scoped offline transaction outbox (`truespend_offline_outbox_enc_v2_<scope>`, `truespend_outbox_km_v2_<scope>`, `truespend_last_user_scope`).
  - `src/lib/mesmTtsEngine.ts`: On-device WASM TTS cache (`truespend-mesm-tts-v1`).
  - `src/lib/aiModels.ts`: Selected model preference (`truespend_selected_model`).
  - `src/lib/appUpdater.ts`: Android update preferences (`truespend_android_auto_update_check`, `truespend_android_dismissed_update_tag`).

---

## 5. Android / Capacitor Native Surface (`android/app/src/main/java/com/truespend/app/` — 20 Java Files)

- **Host Activity**: `MainActivity.java`
- **Bank Notification Capture (7)**: `BankNotificationListenerService.java`, `NotificationCapturePlugin.java`, `NotificationCaptureQueueWorker.java`, `NotificationCaptureDatabase.java`, `BankCaptureActionReceiver.java`, `BankCaptureNotifier.java`, `SecureSessionStore.java`
- **Security & Updater (2)**: `SecurityBridgePlugin.java`, `AppUpdaterPlugin.java`
- **Home Screen Widgets (10)**: `BaseTrueSpendWidgetProvider.java`, `DailyPulseWidgetProvider.java`, `QuickGlanceWidgetProvider.java`, `SpendInsightsWidgetProvider.java`, `WealthCashflowWidgetProvider.java`, `WidgetActionReceiver.java`, `WidgetBridgePlugin.java`, `WidgetRefreshWorker.java`, `WidgetSnapshotStore.java`, `WidgetUpdater.java`

---

## 6. External Integrations (`.env.example`)

| Integration | Environment Keys | Boundary |
| --- | --- | --- |
| PostgreSQL | `POSTGRES_URL`, `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` | Server-only |
| Auth & Admin | `JWT_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Server-only |
| Google Gemini AI | `GEMINI_API_KEY` | Server-only |
| NVIDIA NIM Failover | `NVIDIA_API_KEY` | Server-only |
| Google Drive / OAuth | `VITE_GOOGLE_CLIENT_ID` | Client OAuth (public client ID) |
| CoinGecko Market Data | `COINGECKO_API_URL`, `COINGECKO_API_KEY` | Server-only |
| Binance Spot (Read-Only) | `BINANCE_API_KEY`, `BINANCE_ED25519_PRIVATE_KEY_B64` | Server-only |
| Transactional Email | `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `SMTP_*`, `RESEND_API_KEY`, `EMAIL_*`, `APP_URL` | Server-only |
| Web Push VAPID | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Private key server-only; public key exposed via `/api/notifications/vapid-public-key` |
