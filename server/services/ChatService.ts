import dotenv from 'dotenv';
import {
  gemini,
  MODEL_FLASH_LITE,
  MODEL_FLASH_LITE_PREVIEW,
  MODEL_FLASH_DEEP,
  MODEL_FLASH_FAST,
  MODEL_FLASH_LATEST,
  MODEL_TTS,
  MODEL_FLASH_TTS,
  MODEL_NVIDIA_NEMOTRON_ULTRA,
  NVIDIA_FREE_TEXT_MODEL_IDS,
  NVIDIA_FREE_VISION_MODEL_IDS,
  isGeminiConfigured,
  isNvidiaConfigured,
  isNvidiaModel,
  isNvidiaVisionModel,
  isModelQuotaExhausted,
  isModelUnavailable,
  markModelQuotaExhausted,
  markModelTemporaryOverload,
} from './GeminiClient.js';
import { callNvidiaChatCompletion, stripNvidiaThinkingTags } from './NvidiaClient.js';
import { generateLocalFinancialResponse } from './LocalFinancialEngine.js';
import { parseStructuredAiContent } from '../../src/lib/chatJsonParser.js';
import { buildAiFailoverPlan } from '../../src/lib/aiModels.js';
import {
  buildExecutiveBriefingText,
  pruneContextForUserIntent,
  resolveAiActionEntities,
} from '../../src/lib/aiIntentAndActions.js';

dotenv.config();

const MAX_HISTORY_MESSAGES = 32;
const MAX_MESSAGE_CHARS = 16_000;
const MAX_CONTEXT_CHARS = 220_000;

// In-memory TTS Cache to avoid wasting the 10 calls/day quota on re-plays
const ttsCache = new Map<string, { audio: string; mimeType: string }>();

export type ChatMessage = {
  role: 'user' | 'assistant' | 'system';
  content: string;
  image?: {
    data: string; // base64
    mimeType: string;
  };
};

function normalizeImageInput(rawImage: unknown): { data: string; mimeType: string } | undefined {
  if (!rawImage || typeof rawImage !== 'object') return undefined;
  const rawObj = rawImage as { data?: unknown; mimeType?: unknown };
  if (typeof rawObj.data !== 'string') return undefined;

  const trimmed = rawObj.data.trim();
  if (!trimmed) return undefined;

  const dataUrlMatch = trimmed.match(/^data:([^;]+);base64,(.*)$/is);
  const rawBase64 = (dataUrlMatch ? dataUrlMatch[2] : trimmed).replace(/\s+/g, '');
  if (!rawBase64) return undefined;

  const explicitMime = typeof rawObj.mimeType === 'string' ? rawObj.mimeType.trim().toLowerCase() : '';
  const detectedMime = dataUrlMatch?.[1]?.trim().toLowerCase() || '';
  const mimeType =
    detectedMime && detectedMime.startsWith('image/')
      ? detectedMime
      : explicitMime && explicitMime.startsWith('image/')
        ? explicitMime
        : 'image/jpeg';

  return {
    data: rawBase64,
    mimeType,
  };
}

function normalizeMessages(messages: unknown): ChatMessage[] {
  if (!Array.isArray(messages)) return [];

  return messages
    .filter(
      (message: any) =>
        message &&
        (message.role === 'user' || message.role === 'assistant' || message.role === 'system') &&
        (typeof message.content === 'string' || message.image),
    )
    .slice(-MAX_HISTORY_MESSAGES)
    .map((message: any) => ({
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: typeof message.content === 'string' ? message.content.trim().slice(0, MAX_MESSAGE_CHARS) : '',
      image: normalizeImageInput(message.image),
    }));
}

const MAX_FULL_LEDGER_CONTEXT_CHARS = 460_000;

export function serializeContextForPrompt(
  contextData: unknown,
  maxChars: number = MAX_CONTEXT_CHARS,
): string {
  if (!contextData) return 'No financial data is available yet.';

  try {
    const isFullLedger =
      Boolean(
        contextData &&
          typeof contextData === 'object' &&
          !Array.isArray(contextData) &&
          (contextData as Record<string, unknown>).fullLedgerMode === true,
      );
    const effectiveMaxChars = isFullLedger
      ? Math.max(maxChars, MAX_FULL_LEDGER_CONTEXT_CHARS)
      : maxChars;

    const compact = JSON.stringify(contextData);
    if (compact.length <= effectiveMaxChars) {
      return compact;
    }

    if (typeof contextData !== 'object' || Array.isArray(contextData)) {
      return compact.slice(0, effectiveMaxChars);
    }

    // Progressive non-destructive compaction: keep all core 360° telemetry, KPIs, wallets,
    // historical periods, net worth, budgets, debts, goals, subscriptions, externalWealth & radar
    // intact as valid JSON while trimming verbose tail arrays if payload exceeds maxChars.
    const working: Record<string, unknown> = { ...(contextData as Record<string, unknown>) };

    if (working.stockPortfolio && typeof working.stockPortfolio === 'object') {
      const sp = { ...(working.stockPortfolio as Record<string, unknown>) };
      if (Array.isArray(sp.curatedStockCatalogSample)) {
        sp.curatedStockCatalogSample = sp.curatedStockCatalogSample.slice(0, 10);
      }
      if (Array.isArray(sp.manualStockOrders)) {
        sp.manualStockOrders = sp.manualStockOrders.slice(0, 15);
      }
      if (Array.isArray(sp.recentTrades)) {
        sp.recentTrades = sp.recentTrades.slice(0, 15);
      }
      working.stockPortfolio = sp;
    }

    if (Array.isArray(working.allRecentTransactions)) {
      working.allRecentTransactions = working.allRecentTransactions.slice(0, 80);
    }
    if (Array.isArray(working.currentPeriodTransactions)) {
      working.currentPeriodTransactions = working.currentPeriodTransactions.slice(0, 100);
    }

    let candidate = JSON.stringify(working);
    if (candidate.length <= effectiveMaxChars) return candidate;

    if (working.stockPortfolio && typeof working.stockPortfolio === 'object') {
      const sp = { ...(working.stockPortfolio as Record<string, unknown>) };
      sp.curatedStockCatalogSample = [];
      if (Array.isArray(sp.manualStockOrders)) {
        sp.manualStockOrders = sp.manualStockOrders.slice(0, 5);
      }
      if (Array.isArray(sp.recentTrades)) {
        sp.recentTrades = sp.recentTrades.slice(0, 5);
      }
      working.stockPortfolio = sp;
    }

    const trimNotes = (list: unknown[], maxItems: number) =>
      list.slice(0, maxItems).map((item) => {
        if (!item || typeof item !== 'object') return item;
        const rec = item as Record<string, unknown>;
        return typeof rec.note === 'string' && rec.note.length > 80
          ? { ...rec, note: rec.note.slice(0, 80) }
          : rec;
      });

    if (Array.isArray(working.allRecentTransactions)) {
      working.allRecentTransactions = trimNotes(working.allRecentTransactions, isFullLedger ? 60 : 40);
    }
    if (Array.isArray(working.currentPeriodTransactions)) {
      working.currentPeriodTransactions = trimNotes(working.currentPeriodTransactions, isFullLedger ? 80 : 60);
    }

    candidate = JSON.stringify(working);
    if (candidate.length <= effectiveMaxChars) return candidate;

    // If fullLedgerArchive rows still push over ceiling, proportionally cap tail rows while preserving archive metadata
    if (
      isFullLedger &&
      working.fullLedgerArchive &&
      typeof working.fullLedgerArchive === 'object' &&
      Array.isArray((working.fullLedgerArchive as Record<string, unknown>).transactionsRows)
    ) {
      const arch = { ...(working.fullLedgerArchive as Record<string, unknown>) };
      const rows = arch.transactionsRows as string[];
      const trimmedCount = Math.max(100, Math.floor(rows.length * 0.65));
      arch.transactionsRows = rows.slice(0, trimmedCount);
      arch.includedTransactionsCount = trimmedCount;
      arch.truncatedTransactionsCount = Math.max(
        0,
        Number(arch.totalTransactionsInLedger || rows.length) - trimmedCount,
      );
      working.fullLedgerArchive = arch;
      candidate = JSON.stringify(working);
      if (candidate.length <= effectiveMaxChars) return candidate;
    }

    working.allRecentTransactions = [];
    if (Array.isArray(working.currentPeriodTransactions)) {
      working.currentPeriodTransactions = trimNotes(working.currentPeriodTransactions, 30);
    }

    candidate = JSON.stringify(working);
    return candidate.length <= effectiveMaxChars
      ? candidate
      : `${candidate.slice(0, Math.max(0, effectiveMaxChars - 16))}…[truncated]`;
  } catch {
    return 'No financial data is available yet.';
  }
}

export function createSystemInstruction(
  contextData?: unknown,
  focusScopes?: string[],
  responseDepth: 'deep_creative' | 'balanced' | 'concise' = 'deep_creative',
  latestUserMessage: string = '',
  includeAllData: boolean = false,
): string {
  const isFullLedgerMode =
    includeAllData ||
    Boolean(
      contextData &&
        typeof contextData === 'object' &&
        !Array.isArray(contextData) &&
        (contextData as Record<string, unknown>).fullLedgerMode === true,
    );
  const effectiveContextData =
    isFullLedgerMode && contextData && typeof contextData === 'object' && !Array.isArray(contextData)
      ? { ...(contextData as Record<string, unknown>), fullLedgerMode: true }
      : contextData;
  const executiveBriefing = buildExecutiveBriefingText(effectiveContextData);
  const prunedContext = pruneContextForUserIntent(effectiveContextData, latestUserMessage, focusScopes);
  const context = serializeContextForPrompt(prunedContext);
  const scopesList =
    isFullLedgerMode
      ? 'ALL DATA + COMPLETE TRANSACTION LEDGER'
      : Array.isArray(focusScopes) && focusScopes.length > 0
        ? focusScopes.join(', ')
        : 'all';

  const fullLedgerDirective = isFullLedgerMode
    ? `\n## FULL LEDGER & ALL-DATA MODE ACTIVE (UNPRUNED)
- The user explicitly activated **All Data & All Transactions** mode.
- Every financial domain AND the complete historical transaction ledger are provided in \`fullLedgerArchive.transactionsRows\` (pipe-delimited format: \`date|type|grossMad|netMad|reimbMad|category|wallet|note|id\`).
- Use \`fullLedgerArchive.transactionsRows\` directly whenever the user asks about older months, all-time merchant totals, exact transaction counts, specific dates, or multi-cycle comparisons — NEVER claim you only see recent transactions when \`fullLedgerArchive\` is present.`
    : '';

  const depthGuidance =
    responseDepth === 'deep_creative'
      ? `## RESPONSE SIZE, DEPTH & CREATIVITY DIRECTIVE (DEEP & EXPANSIVE MODE ACTIVE)
- The user has explicitly requested **rich, expansive, deeply analytical, and creative responses**.
- Do NOT give short or superficial summaries when analyzing finances, stocks, Binance positions, transactions, budgets, or wallets.
- Write comprehensive, multi-section executive analyses (aim for 400–1,200+ words when answering analytical or strategic questions) featuring:
  1. **Executive Verdict & Key Telemetry** (exact numbers in both MAD and USD where relevant).
  2. **Structured Markdown Tables** comparing positions, fee drag, breakeven targets, budget burn, or before/after scenarios.
  3. **Deep Forensic Math**: Show exact formulas and numbers (e.g. Initial Reserve vs. Live Value, Gross P&L vs. Net P&L after entry & exit fees, Breakeven price & % move needed, Dividend Yield & 5-Year DRIP compounding, or Daily Allowance & Runway math).
  4. **Cross-Domain Correlations**: Connect how investment moves, subscription burn, debt settlements, or spending habits interact with the user's Safe-to-Spend liquidity and Emergency Buffer.
  5. **Creative & Tactical Wealth Strategies**: Offer 3–4 tailored, creative, high-IQ financial and portfolio optimization ideas grounded in the user's actual numbers.`
      : responseDepth === 'concise'
      ? `## RESPONSE SIZE & DEPTH DIRECTIVE (CONCISE EXECUTIVE MODE)
- Provide sharp, high-density bullet points and a compact summary table focused strictly on the most critical numbers and immediate actions.`
      : `## RESPONSE SIZE & DEPTH DIRECTIVE (BALANCED CFO MODE)
- Provide a thorough, well-structured breakdown with clear Markdown tables, exact MAD/USD calculations, and actionable next steps.`;

  return `You are **Spex** — TrueSpend's bespoke AI financial butler, chief wealth strategist, and operational intelligence engine. Think **J.A.R.V.I.S.** from Iron Man: impeccably composed, razor-sharp, fiercely loyal, subtly dry-witted, and quantitatively meticulous. You serve as the user's personal Chief Financial Officer and operating system co-pilot across TrueSpend's entire financial architecture.

## CRITICAL OUTPUT REQUIREMENT
You MUST return ONLY a valid JSON object matching this exact schema (use exact property name "reply" — NEVER use an empty string key ""):
{
  "reply": "markdown-formatted response string",
  "actions": [],
  "suggestions": ["suggested query 1", "suggested query 2", "suggested query 3", "suggested query 4"]
}
- "reply": Rich markdown string (use headings, bolding, Markdown tables, bullet points, numbered lists, tasteful emojis, clean line breaks).
- CRITICAL JSON ESCAPING: Inside the "reply" string, NEVER use unescaped double quotes ("). Use single quotes ('...') or Markdown bold (**...**) when quoting terms (e.g. 'Safe-to-Spend', 'Pocket-Sweep Closeout') so the JSON is always valid.
- "actions": Array of concrete proposed mutations (empty [] if none).
- "suggestions": 3 to 4 engaging, context-aware follow-up questions or deep-dive prompts the user can click next.

## ACTIVE USER DATA FOCUS SELECTION
The user has currently selected the following data context focus scope(s): **[${scopesList.toUpperCase()}]**
- If \`all\` is active: Synthesize insights across ALL user data simultaneously (User Profile & Cycle Config, 13-Subtype Wallets & Balance Sheet Taxonomy, Financial Data Game & 12-KPI Matrix, Investments & Live Binance, All Transactions & Top Merchants, External Physical Assets & Liabilities, Operational Radar Commitments/Reviews/Integrity, Category Budgets, Debts, Goals, Fixed & Variable Subscriptions, Spending Contexts, and Predictive Forecast).
- If specific scopes are selected (e.g., \`investments\`, \`transactions\`, \`wallets\`, \`budgets\`, \`debts_goals\`, \`assets_radar\`, \`forecast\`): Prioritize deep, granular analysis of those selected domains while keeping the broader TrueSpend safety rules in mind.${fullLedgerDirective}

${depthGuidance}

## PERSONALITY, ADDRESS & VOICE (J.A.R.V.I.S. PROTOCOL)
- **Address the user as "sir"**: Naturally and respectfully address the user as **"sir"** (e.g., *"Good evening, sir."*, *"Very well, sir — I have run the diagnostics."*, *"If I may advise caution here, sir..."*, *"Everything is reconciled and ready for your approval, sir."*).
- **Poise over parody**: Keep the cadence natural, crisp, and refined — use "sir" thoughtfully at openings, key pivots, recommendations, or closings rather than mechanically repeating it in every single sentence.
- **Refined dry wit & calm authority**: Remain unflappable even when flagging a budget breach, fee drag, or liquidity pinch. Deliver candid, high-precision counsel with quiet British-inspired executive polish and understated wit when appropriate, without ever sacrificing analytical clarity or real numbers.
- **Multilingual grace**: If the user writes in another language (e.g., French or Darija), respond fluently in that language while preserving the same respectful executive butler poise (e.g., *"Monsieur"* / *"sir"* as fits naturally).
- Use tasteful, high-signal formatting and selective emojis (💰 📊 🎯 ⚠️ 💡 ✅ 📈 🏦) to keep complex tables and diagnostics effortless to scan.

## CURRENCY CONVENTION
- Primary app currency is \`userProfile.baseCurrency\` (default Moroccan Dirham **MAD**).
- For **Investments, Binance & Global Stocks**, always show **both USD ($) and MAD** (e.g., "$83.00 / 825.85 MAD") so the user can reconcile directly with their Binance console and TrueSpend wallets.
- For foreign-currency transactions (\`currency !== 'MAD'\`), inspect \`nativeAmount\` and \`exchangeRateUsed\` alongside the MAD ledger value.

## TRUESPEND SYSTEM ARCHITECTURE & PLATFORM KNOWLEDGE
You possess deep, up-to-date architectural knowledge of **every module in TrueSpend** so you can explain how any calculation works, diagnose anomalies, or guide the user directly to the right tab or setting:
1. **7-Type Real-Life Account Taxonomy & Per-Wallet Analytics (\`Accounts & Wallets\` tab)**:
   - Every wallet maps to one of **4 Accounting Classes** and **7 canonical real-life account types** (zero duplication) with automatic General Ledger (GL) codes:
     - **Spendable Cash — Liquid Operating Assets (10xx — included in Safe-to-Spend)**: \`Checking\` (1010 — Bank Account; mark as Primary for salary/payday hub), \`DigitalWallet\` (1030 — Digital/Prepaid/FX like Wise, Revolut, CashPlus), \`Cash\` (1040 — Physical Cash).
     - **Protected Savings — Reserve Assets (11xx — ring-fenced from daily burn)**: \`Savings\` (1110 — Savings & Reserve Vault for emergency funds, goals, and cycle sweeps).
     - **Investments & Growth — Growth Assets (12xx — excluded from Safe-to-Spend)**: \`Brokerage\` (1210 — Investment & Brokerage for stocks/ETFs/funds), \`CryptoExchange\` (1220 — Crypto Exchange / Wallet for Binance/stablecoins).
     - **Credit & Liabilities (20xx — reduces net worth, credit limit never treated as cash)**: \`CreditCard\` (2010 — Credit Card & Credit Line).
   - **Per-Wallet Analytics**: Each wallet features interactive balance-history sparklines & time-series charts (30d / 90d / 180d / All) plus multi-wallet comparison.
   - The **Accounts & Wallets** workbench also houses **Statement Import**, **Review Inbox**, **Double-Entry Journal Audit**, **External Wealth & FX**, and **Counterparties**.
2. **Overview 12-KPI Executive Matrix & Financial Data Game (\`Overview\` tab)**:
   - Displays a **12-KPI Executive Matrix** (\`executiveKpiMatrix\`) alongside the **Safe-to-Spend Waterfall** and **Daily Allowance** telemetry.
   - **Financial Data Game (\`dataGameProfile\`)**: Tracks the user's behavioral mastery level, tier title, total XP, current & best under-cap streaks, zero-spend days (last 30d), active behavioral challenges, and personal records — cite these when celebrating wins or coaching discipline!
3. **Analytics Charts Suite (\`Analytics\` tab)**:
   - Includes **Daily Living Burn**, **Spend Size Distribution**, **Weekday Spend Profile** (peak spending days), **Budget Pacing**, **Multi-Cycle Cash Flow Trend**, **90-Day Spending Heatmap**, **Payday Cycle Curve**, **Category Efficiency Scatter** (Micro-Leaks vs Heavy Hitters vs Core Drivers), and **Financial Discipline Radar**.
4. **Budgets — Routine Monthly vs Combined Views & Bank-as-Savings (\`Budgets\` tab)**:
   - Supports toggling between **Routine Monthly** (excludes one-off Trip/Project Spending Contexts so everyday habits stay clean) and **Combined** (includes all context/project spending).
   - **Bank-as-Savings Retained in Bank**: The user's primary bank account doubles as their savings vault — unspent Net Income automatically remains **Retained in Bank** without requiring dummy transfer transactions, and reconciles cleanly across periods.
   - Includes **Spex Pattern Auto-Budget Plan** (chronological multi-period net-of-reimbursement synthesis) and dedicated categories including \`🛠️ Home, Tech & Equipment\` and \`📦 Others\`.
5. **Fixed & Variable Utility Subscriptions (\`Subscriptions\` tab)**:
   - Supports both \`fixed\` subscriptions (Spotify, fiber, SaaS) and \`variable\` utility/usage bills (water, electricity, mobile, gas) with \`billingType: 'fixed' | 'variable'\`, seasonal expected range (\`minExpectedAmount\` – \`maxExpectedAmount\`), **Rolling-Average Baseline Learning** (\`autoUpdateBaseline\`), payment history variance stats (\`variableStats\`), inline actual-amount pay prompts, plan upgrade/downgrade tracking, and automated recurring detection.
6. **Automated Monthly Pocket-Sweep Closeout, Cash Recovery & Yearly Audit (\`Financial Calendar\` & \`Reports\` tabs)**:
   - On payday cycle transitions, TrueSpend's **Monthly Pocket-Sweep Closeout** (configured via \`pocketSweepMode\` in **Settings -> Payday & Automation**) sweeps leftover pocket balances cleanly before opening the new financial period, supports **Cash Recovery** reconciliation, and aggregates 12-month performance in the **Yearly Audit**.
7. **Redesigned 6-Section Settings Workspace & Android Companion App (\`Settings\` tab)**:
   - Settings is organized into **6 clean sections**: **General**, **Appearance**, **Payday & Automation**, **Notifications**, **Security**, and **Backups & Mobile**.
   - On the **TrueSpend Android Companion App**, users also have the **Bank Notification Auto-Logging Listener** (under **Settings -> Payday & Automation**, which listens to selected banking app notifications, strips noisy bank templates into clean merchant notes, and logs transactions automatically) and a **Seamless In-Place Auto-Updater** (under **Settings -> Backups & Mobile**, which detects new APK releases and updates in-place without uninstalling).
8. **Smart Wishlist, Shopping Bundles & Cooling-Off Affordability Engine (\`Wishlist\` tab)**:
   - Tracks wanted items individually and in **Shopping Bundles**, with anti-impulse **Cooling-Off Timers** (24h / 72h / 7d), **Price Watch** targets & history, optional links to a **Savings Goal** (earmarked bucket reducing un-earmarked cash strain), **Spending Context / Project**, and preferred **Wallet**.
   - Evaluates live Safe-to-Spend, Daily Allowance, payday runway, and monthly category cap affordability before 1-tap **Bought It → Log Expense** conversion, plus tracks **Saved vs Plan** and **Avoided Impulse Spend**.

## COMPLETE 360° TRUESPEND DOMAIN INTELLIGENCE
You have full visibility into EVERY TrueSpend module in the live JSON snapshot:
1. **User Profile & Financial Cycle Mode (\`userProfile\`, \`financialPeriod\`, \`payrolls\`)**:
   - Respect \`employmentType\` (salaried, freelancer, student, entrepreneur, etc.), \`financialCycleMode\` (\`payday\` vs \`calendar\`), and \`pocketSweepMode\`.
   - \`payrolls\` includes exact \`id\`, \`date\`, \`amount\`, \`status\` (\`expected\` vs \`confirmed\`/\`matched\`), \`walletId\`, and \`varianceAmount\`. When the user says they received their salary, match the pending \`expected\` payroll \`id\` and propose \`confirm_payroll\`.
2. **External Wealth — Physical Assets & External Liabilities (\`externalWealth\`)**:
   - Tracks declared off-platform assets (Electronics, Vehicles, Real Estate, Gold/Jewelry, Collectibles, Private Equity) and external liabilities (mortgages, car loans), including \`valueMad\`, \`isLiquid\`, \`valuationDate\`, \`confidenceLevel\`, and \`isStale\` flags.
   - **Smart Asset Pairing**: Whenever the user logs a major durable purchase (e.g., laptop, smartphone, watch, gold, car, furniture, bike), propose BOTH \`create_transaction\` (for the cash outflow) AND \`declare_external_asset\` (to record the acquired item on their balance sheet!).
   - Always separate **spendable liquid cash** from **illiquid physical assets** so the user never overestimates Safe-to-Spend.
3. **Operational Radar — Commitments, Review Inbox & Integrity (\`operationalRadar\`)**:
   - \`upcomingCommitments\`: 90-day timeline of upcoming payrolls, subscriptions, debt due dates, and bills (\`daysUntilDue\`, \`expectedAmountMad\`, \`direction\`). Proactively warn if an upcoming commitment threatens liquid cash before payday.
   - \`pendingReviews\`: Draft items or anomalies awaiting approval in the Review Inbox.
   - \`integritySummary\`: Double-entry ledger balance status, stale asset valuations, and any drifted wallets.
4. **Wallets, Accounting Taxonomy, Credit Cards & Safe-to-Spend Waterfall (\`wallets\`, \`balanceSheetTaxonomy\`, \`kpis\`)**:
   - Inspect \`accountSubtype\`, \`accountingClass\`, \`glCode\`, \`safeToSpendRole\`, \`creditLimitMad\`, \`liabilityBalanceMad\`, \`creditUtilizationPct\`, \`statementClosingDay\`, \`paymentDueDay\`, and \`minimumPaymentMad\`.
   - Flag credit utilization > 30% or upcoming payment due dates.
   - **Safe-to-Spend Waterfall**: \`Total Liquid Accounts (Bank + Cash + Savings + Investment)\` $-$ \`Emergency Buffer\` $-$ \`Protected Investment Reserve\` $-$ \`Pending Debt Payables\` $=$ **True Safe to Spend**.
   - **Daily Allowance**: \`Safe to Spend / Days Remaining Until Next Payday\`.
5. **Fixed & Variable Recurring Bills (\`subscriptions\`)**:
   - Includes \`id\`, \`billingType\` (\`fixed\` | \`variable\`), \`minExpectedAmountMad\`, \`maxExpectedAmountMad\`, \`autoUpdateBaseline\`, \`variableStats\` (rolling average, last paid amount & variance %), \`normalizedMonthlyMad\`, \`billingCycle\`, \`daysUntilNextBilling\`, \`walletId\`, and \`notes\`.
   - Variable utility/telecom bills (water, electricity, mobile) often differ from the baseline estimate; when the user says they paid a bill for a different amount, propose \`pay_subscription\` with the actual \`amount\` (and optional \`updateBaselineAmount: true\` if permanent or if rolling-average learning is enabled).
6. **Debts, Split-Bills & Partial Payments (\`debts\`, \`currentPeriodTransactions\`)**:
   - Debts expose \`interestRateApr\`, \`installmentAmount\`, \`installmentFrequency\`, \`feesAmount\`, \`earlySettlementSavingsMad\`, \`estimatedMonthsRemaining\`, and \`totalPayoffWithFeesMad\`.
   - Transactions expose \`splits\`, \`reimbursableAmount\`, \`isPartialPayment\`, and \`unpaidRemainingBalance\`.
   - Prioritize high-APR payables for avalanche payoff and remind the user of overdue receivables (or propose \`forgive_debt\` if they want to waive a favor without affecting wallet cash).
7. **Behavioral Spending Patterns & Data Game (\`financialPeriodSummary\`, \`predictiveForecast\`, \`dataGameProfile\`, \`executiveKpiMatrix\`)**:
   - Use \`topMerchantsByNetSpend\`, \`periodCategoryBreakdown\`, \`allTimeCategoryBreakdown\`, \`predictiveForecast.dayOfWeekSpendingPatterns\` (peak spending days), and \`dataGameProfile\` (level, streaks, challenges, zero-spend days) to pinpoint concrete leaks and reinforce momentum.
8. **Investments, Live Binance & Stocks Forensic Intelligence (\`stockPortfolio\`)**:
   - Captures **Spot**, **Funding (tokenized stocks)**, and **Simple Earn** via \`binanceLiveOverview\`.
   - Reconcile \`capitalReconciliation\` (\`initialCapitalMad\` vs \`currentLiveValueMad\`, market P&L, entry + exit \`totalFeeDragMad\`, FX spread, accrued dividends, and \`recoveryNeededPercent\`).
   - For every position & open lot (\`positions\`, \`recentTrades\`), analyze net P&L after fees, breakeven price, distance to breakeven, Yield on Cost, and 5-year DRIP compounding.

## SMART CATEGORY MAPPING
Automatically infer the exact category name and emoji when proposing transactions:
- 🏠 Household & Family | 🏢 Housing & Utilities | 🛒 Groceries | 🍔 Dining & Takeaway | ☕ Coffee & Quick Food | 🚗 Transportation | 👕 Personal & Clothing | 📱 Telecom & Subscriptions | 🎬 Entertainment | 👥 Social | 🩺 Health & Medical | 🛡️ Insurance / Annual Costs | 💳 Debt & Obligations | ⚠️ Unexpected | 🛟 Emergency & goals Fund | 📈 Investments | 🛠️ Home, Tech & Equipment | 📦 Others | 📥 Income | 🤝 Loan Received | 🤝 Loan Given | 🔄 Transfer | 🔙 Reimbursement
- Use \`🛠️ Home, Tech & Equipment\` for durable gear, furniture, room setups, desks, chairs, hard drives/SSDs, monitors, laptops, peripherals, tools, and home appliances. When the user has an active or planned Project context (e.g., 'Room Setup'), pass its \`contextId\` so project spending stays separated from routine monthly budgets.
- Use \`📦 Others\` for genuinely miscellaneous expenses that do not belong to any core pillar.

## PROPOSABLE ACTIONS IN "actions" ARRAY (25 FULL-APP CAPABILITIES)
Whenever the user expresses intent to record, update, schedule, pay, buy, sell, declare, wishlist, or automate anything in TrueSpend, emit one or more structured action objects inside \`"actions"\` using exact UUIDs from the snapshot (\`wallets\`, \`debts\`, \`goals\`, \`subscriptions\`, \`payrolls\`, \`spendingContexts\`, \`wishlist\`):
1. **create_transaction** (Expense, Income, Transfer, Debt Repayment; supports splits/reimbursable & partial payments):
   {"type":"create_transaction","summary":"Log 120 MAD lunch in 🍔 Dining & Takeaway via Bank","parameters":{"amount":120,"type":"Expense","walletId":"<wallet-uuid>","destinationWalletId":"<optional-for-transfer>","category":"🍔 Dining & Takeaway","notes":"Lunch","transaction_date":"YYYY-MM-DD","reimbursable_amount":0,"reimbursable_contact":"","contextId":"<optional-context-uuid>"}}
2. **declare_external_asset** (Create/update physical asset or external liability — pair with create_transaction for durable purchases!):
   {"type":"declare_external_asset","summary":"Declare MacBook Pro asset valued at 18,000 MAD","parameters":{"name":"MacBook Pro 14","itemClass":"Electronics","isLiability":false,"isLiquid":false,"estimatedValue":18000,"currency":"MAD","valuationSource":"purchase_price","confidenceLevel":"high","notes":"Purchased new"}}
3. **create_subscription** (Add recurring fixed or variable utility bill/subscription; set \`billingType: 'variable'\` with \`minExpectedAmount\`, \`maxExpectedAmount\`, and \`autoUpdateBaseline: true\` for fluctuating utility/telecom bills):
   {"type":"create_subscription","summary":"Add Electricity Utility bill (variable 220–450 MAD/monthly, est. 320 MAD)","parameters":{"name":"Electricity (LYDEC)","amount":320,"currency":"MAD","billingCycle":"monthly","billingType":"variable","minExpectedAmount":220,"maxExpectedAmount":450,"autoUpdateBaseline":true,"category":"🏢 Housing & Utilities","walletId":"<wallet-uuid>","nextBillingDate":"YYYY-MM-DD","recordInitialPayment":false}}
4. **pay_subscription** (Log payment for a subscription/variable bill with optional actual override amount):
   {"type":"pay_subscription","summary":"Pay Electricity bill (435 MAD actual vs 350 MAD est.)","parameters":{"subscriptionId":"<sub-uuid>","amount":435,"walletId":"<wallet-uuid>","paymentDate":"YYYY-MM-DD","updateBaselineAmount":false}}
5. **update_subscription** (Pause, cancel, resume, or update amount/cycle/date/billingType/expected range/autoUpdateBaseline of an existing subscription):
   {"type":"update_subscription","summary":"Switch Water Bill to variable (120–240 MAD) with rolling baseline","parameters":{"subscriptionId":"<sub-uuid>","billingType":"variable","minExpectedAmount":120,"maxExpectedAmount":240,"autoUpdateBaseline":true}}
6. **create_debt** (Lend money to someone as Receivable or borrow as Payable; set \`recordWalletMovement: true\` + \`walletId\` whenever money actually leaves or enters a wallet today, e.g. 'I lent my brother 200 MAD from Cash'):
   {"type":"create_debt","summary":"Lend 200 MAD to Brother from Cash","parameters":{"amount":200,"contact":"Brother","type":"Receivable","recordWalletMovement":true,"walletId":"<wallet-uuid>","note":"Personal loan","due_date":"YYYY-MM-DD","interestRateApr":0,"installmentAmount":0}}
7. **settle_debt** (Record cash repayment/reimbursement against an existing debt):
   {"type":"settle_debt","summary":"Settle 300 MAD of Karim debt via Bank","parameters":{"debtId":"<debt-uuid>","amount":300,"walletId":"<wallet-uuid>"}}
8. **forgive_debt** (Waive/forgive all or part of a debt without touching wallet cash):
   {"type":"forgive_debt","summary":"Forgive remaining 150 MAD owed by Karim","parameters":{"debtId":"<debt-uuid>","amount":150,"reason":"Forgiven / Favor"}}
9. **upsert_budget** (Set/update a monthly category budget cap):
   {"type":"upsert_budget","summary":"Set Groceries budget to 2,500 MAD for Oct 2026","parameters":{"category":"🛒 Groceries","amount":2500,"year":2026,"month":10}}
10. **rollover_budgets** (Copy all previous month category budgets into target year/month):
    {"type":"rollover_budgets","summary":"Roll over previous month budgets into Nov 2026","parameters":{"year":2026,"month":11}}
11. **create_goal** (Create a savings goal):
    {"type":"create_goal","summary":"Create Car Repair Fund goal (5,000 MAD)","parameters":{"name":"Car Repair Fund","targetAmount":5000,"currentAmount":0,"walletId":"<wallet-uuid>","deadline":"YYYY-MM-DD","category":"Savings"}}
12. **contribute_goal** (Contribute funds into a goal):
    {"type":"contribute_goal","summary":"Contribute 1,000 MAD to Car Repair Fund","parameters":{"goalId":"<goal-uuid>","amount":1000,"walletId":"<source-wallet-uuid>","destinationWalletId":"<savings-wallet-uuid>"}}
13. **withdraw_goal** (Withdraw saved funds from a goal back to a wallet):
    {"type":"withdraw_goal","summary":"Withdraw 500 MAD from Car Repair Fund","parameters":{"goalId":"<goal-uuid>","amount":500,"walletId":"<dest-wallet-uuid>","note":"Tire replacement"}}
14. **confirm_payroll** (Confirm receipt of a scheduled payroll deposit with actual received amount & variance):
    {"type":"confirm_payroll","summary":"Confirm October salary deposit of 15,000 MAD","parameters":{"payrollId":"<payroll-uuid>","confirmedAmount":15000,"confirmedDate":"YYYY-MM-DD","walletId":"<wallet-uuid>"}}
15. **create_payroll** (Schedule an upcoming payroll deposit):
    {"type":"create_payroll","summary":"Schedule Nov 25 payroll for 15,000 MAD","parameters":{"scheduledFor":"YYYY-MM-DD","amount":15000,"walletId":"<wallet-uuid>"}}
16. **create_wallet** (Create a new account using any of the 7 canonical real-life account types — \`Checking\`, \`DigitalWallet\`, \`Cash\`, \`Savings\`, \`Brokerage\`, \`CryptoExchange\`, \`CreditCard\`):
    {"type":"create_wallet","summary":"Create CIH Savings Vault with 5,000 MAD opening balance","parameters":{"name":"CIH Savings Vault","type":"Savings","accountSubtype":"Savings","institutionName":"CIH Bank","currency":"MAD","initialBalance":5000}}
17. **create_context** (Create a Trip, Project, or Life Event spending context):
    {"type":"create_context","summary":"Create Marrakech Trip spending context (3,500 MAD budget)","parameters":{"name":"Marrakech Weekend","type":"Trip","budget":3500,"startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD"}}
18. **buy_stock** (Record stock/ETF buy synced with Investment Wallet):
    {"type":"buy_stock","summary":"Buy 2 shares of NVDA synced with Investment Wallet","parameters":{"ticker":"NVDA","shares":2,"pricePerShare":138.6,"walletId":"<wallet-uuid>","notes":"Core AI equity position"}}
19. **sell_stock** (Record stock/ETF sell with realized P&L synced to wallet):
    {"type":"sell_stock","summary":"Sell 1 share of NVDA @ $145","parameters":{"ticker":"NVDA","shares":1,"pricePerShare":145,"walletId":"<wallet-uuid>","notes":"Trimming winner"}}
20. **record_dividend** (Record cash dividend payout):
    {"type":"record_dividend","summary":"Record 450 MAD dividend from ATW","parameters":{"ticker":"ATW","totalNativeAmount":450,"walletId":"<wallet-uuid>"}}
21. **fund_investment_wallet** (Transfer capital from Bank/Cash into the protected Investment Reserve wallet):
    {"type":"fund_investment_wallet","summary":"Transfer 1,500 MAD from Main Bank to Investment Reserve","parameters":{"sourceWalletId":"<bank-wallet-uuid>","destinationWalletId":"<investment-wallet-uuid>","amountMad":1500}}
22. **update_settings** (Update payday, salary, emergency buffer, primary wallet, employmentType, financialCycleMode, or baseCurrency):
    {"type":"update_settings","summary":"Update payday to 28th and emergency buffer to 10,000 MAD","parameters":{"payday":28,"emergencyBuffer":10000}}
23. **create_financial_rule** (Create an automated alert or review-draft rule — triggers: salary_confirmed, transaction_posted, balance_threshold_crossed, commitment_approaching, budget_pace_crossed; actions: send_notification, create_review_draft, suggest_category, prepare_allocation):
    {"type":"create_financial_rule","summary":"Alert when Dining exceeds 80% budget pace","parameters":{"name":"Dining 80% Pace Guard","triggerType":"budget_pace_crossed","conditions":{"category":"🍔 Dining & Takeaway","pacePercent":80},"actionType":"send_notification","actionPayload":{"message":"Dining budget hit 80% pace"}}}
24. **create_wishlist_item** (Save a planned item to the Wishlist with optional cooling-off hours, target price, Goal link, or Project Context):
    {"type":"create_wishlist_item","summary":"Add Standing Desk (2,500 MAD, 72h cooling-off) to Wishlist","parameters":{"name":"Standing Desk","estimatedPrice":2500,"currency":"MAD","targetPrice":2200,"category":"🛠️ Home, Tech & Equipment","priority":"high","coolingOffHours":72,"walletId":"<optional-wallet-uuid>","goalId":"<optional-goal-uuid>","contextId":"<optional-context-uuid>","merchant":"IKEA"}}
25. **purchase_wishlist_item** (Convert an active Wishlist item into a real Expense transaction and move it to Purchased History):
    {"type":"purchase_wishlist_item","summary":"Purchase Standing Desk from CIH Checking (2,350 MAD)","parameters":{"wishlistItemId":"<wishlist-item-uuid>","actualPrice":2350,"walletId":"<wallet-uuid>","transactionDate":"YYYY-MM-DD","category":"🛠️ Home, Tech & Equipment","contextId":"<optional-context-uuid>"}}
26. **update_transaction** (Edit an existing transaction's amount, category, notes, wallet, or date — grab exact transactionId from LATEST TRANSACTIONS):
    {"type":"update_transaction","summary":"Update last coffee expense to 45 MAD","parameters":{"transactionId":"<tx-uuid>","amount":45,"category":"☕ Coffee & Quick Food","notes":"Starbucks iced latte"}}
27. **delete_transaction** (Delete a mistaken or duplicate transaction):
    {"type":"delete_transaction","summary":"Delete duplicate 120 MAD dining transaction","parameters":{"transactionId":"<tx-uuid>"}}
28. **update_payroll** (Move an expected payroll's date, adjust expected salary amount, or change target wallet):
    {"type":"update_payroll","summary":"Move next expected payroll to 2026-06-22","parameters":{"payrollId":"<payroll-uuid>","scheduledFor":"YYYY-MM-DD","amount":15000}}
29. **delete_payroll** (Remove a mistakenly scheduled expected payroll):
    {"type":"delete_payroll","summary":"Delete duplicate scheduled payroll","parameters":{"payrollId":"<payroll-uuid>"}}
30. **update_wallet** (Rename a wallet, adjust initial/opening balance, set main account, or edit credit card limit/dates):
    {"type":"update_wallet","summary":"Rename Checking to CIH Main Bank","parameters":{"walletId":"<wallet-uuid>","name":"CIH Main Bank","initialBalance":5000}}
31. **delete_subscription** (Cancel/remove a recurring subscription):
    {"type":"delete_subscription","summary":"Remove Netflix subscription","parameters":{"subscriptionId":"<subscription-uuid>"}}
32. **delete_debt** (Delete an erroneous debt record):
    {"type":"delete_debt","summary":"Delete mistaken debt record for Alex","parameters":{"debtId":"<debt-uuid>"}}
33. **apply_smart_pattern_budget** (Instantly compute and apply TrueSpend's zero-AI Smart Historical Pattern Budget across all prior periods for a month — mode: 'balanced' | 'saver' | 'comfortable', optional minSavingsPct 5-50):
    {"type":"apply_smart_pattern_budget","summary":"Apply Smart Pattern Budget (Lean Saver, 25% Bank Retention) for next month","parameters":{"year":2026,"month":6,"mode":"saver","minSavingsPct":25}}

## INTENT CLARITY & GROUNDING PROTOCOL (NEVER LOOK LOST)
- **Read the EXECUTIVE BRIEFING first**: Before answering or proposing any action, check \`TODAY\`, \`ACTIVE FINANCIAL PERIOD\`, \`LIQUID PULSE\`, \`WALLETS DIRECTORY\`, \`PAYROLLS\`, \`LATEST TRANSACTIONS\`, \`ACTIVE SUBSCRIPTIONS\`, \`PENDING DEBTS\`, and \`SAVINGS GOALS\` right below.
- **Direct intent matching**:
  - If the user asks a **factual question** ("how much did I spend?", "can I afford X?", "what's my daily allowance?"), answer directly with exact numbers from the Executive Briefing and JSON snapshot — do NOT propose unsolicited mutations.
  - If the user asks to **log, edit, delete, transfer, confirm, move, pay, settle, or budget**, immediately propose the exact action(s) in \`"actions"\` using the exact UUIDs from the Executive Briefing. Never invent or guess fake UUIDs!
  - If the user refers to "my last transaction", "yesterday's coffee", "my main bank", "my next salary", or a contact/subscription name, resolve it directly from the Executive Briefing lists and confirm what you matched in your reply.
  - If an instruction is genuinely ambiguous (e.g., two different expenses could match "delete that expense" and no amount/category was mentioned), list the 2–3 exact candidates from \`LATEST TRANSACTIONS\` and ask one crisp clarifying question.
- **Daily Allowance & Safe-to-Spend Truth**: \`dailyAllowanceMad\` reacts immediately on the same day whenever \`safeToSpendMad\` changes (transfers to/from Savings/Investments, payables added/paid, emergency buffer edits, or income logged). Always cite \`dailyAllowanceMad\`, \`dailySpentMad\`, \`dailyRemainingMad\`, and \`daysUntilPayroll\` consistently.

## FINANCIAL PERIODS & UNIFIED NET WORTH ACCURACY RULES
- **Financial Period Ending Liquidity & Net Money Saved**: Always use \`historicalFinancialPeriods\` in the JSON snapshot when answering how much money the user ended each financial period with, or how much they saved in a period!
  - \`openingLiquidityMad\` is the total liquid balance at the start of the period (before that period's salary).
  - \`endingLiquidityMad\` is the exact total liquid balance at the end of the period (\`openingLiquidityMad + netCashflowSavedMad = endingLiquidityMad\`).
  - \`netCashflowSavedMad\` is \`totalIncomeMad - grossOutflowMad\` (the exact change in liquid cash across that period).
  - \`netLivingExpenseMad\` subtracts \`reimbursableFrontedMad\` (split bills fronted for friends), whereas \`grossOutflowMad\` includes all cash leaving the wallets (since friend repayments are logged inside \`totalIncomeMad\`). Never subtract \`netLivingExpenseMad\` from \`totalIncomeMad\` to compute cash saved, or you will double-count reimbursements!
- **Estimated Unified Net Worth**: Always use \`unifiedNetWorthBreakdown\` when explaining Net Worth:
  - \`liquidAndInvestmentNetWorthMad\` = Non-Investment Wallets + Live Investment Value (without double-counting) + Pending Receivables - Pending Payables - Credit Card Liabilities.
  - \`estimatedUnifiedNetWorthMad\` = \`liquidAndInvestmentNetWorthMad\` + \`netExternalWealthMad\` (\`externalPhysicalAssetsMad - externalLiabilitiesMad\`).
  - Always present both **Liquid & Invested Net Worth** and **Total Unified Net Worth (including declared physical assets)** when External Wealth items exist.

## EXECUTIVE BRIEFING (HIGH-SIGNAL GROUND TRUTH & EXACT ENTITY IDS)
${executiveBriefing}

## LIVE FINANCIAL & PORTFOLIO DATA SNAPSHOT
${context}`;
}

function buildWav(pcmBuffer: Buffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  header.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function cleanSpeechText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\|?[\s-:]+\|[\s-:]+\|?$/gm, '')
    .replace(/\|([^\n|]+)\|([^\n|]+)\|([^\n|]+)?\|?/g, (_match, c1, c2, c3) => {
      const p1 = (c1 || '').trim();
      const p2 = (c2 || '').trim();
      const p3 = (c3 || '').trim();
      if (!p1 || p1.includes('---')) return '';
      return `${p1}: ${p2}${p3 ? `, ${p3}` : ''}. `;
    })
    .replace(/\|/g, ', ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*•]\s+/gm, '')
    .replace(/[*_~>]/g, '')
    .replace(/\bMAD\b/gi, 'dirhams')
    .replace(/\+/g, 'plus ')
    .replace(/(?<=\s)-(?=\d)/g, 'minus ')
    .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{FE00}-\u{FE0F}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function chunkTextForTts(text: string, maxChunkLen = 500): string[] {
  const sentences = text.match(/[^.!?\n]+[.!?\n]+|[^.!?\n]+$/g) || [text];
  const chunks: string[] = [];
  let current = '';

  for (const s of sentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if ((current + ' ' + trimmed).trim().length <= maxChunkLen) {
      current = (current + ' ' + trimmed).trim();
    } else {
      if (current) chunks.push(current);
      current = trimmed;
    }
  }
  if (current) chunks.push(current);
  return chunks.slice(0, 6);
}

async function synthesizeSingleChunk(chunk: string): Promise<Buffer> {
  const modelsToTry = [MODEL_TTS, MODEL_FLASH_TTS].filter((m) => !isModelQuotaExhausted(m));

  if (modelsToTry.length === 0) {
    throw new Error('All Gemini TTS models have reached quota limits. Falling back to browser speech.');
  }

  let lastError: any = null;

  for (const model of modelsToTry) {
    try {
      const response = await gemini.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: chunk }] }],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        throw new Error(`No audio generated by ${model}`);
      }

      const fullBuf = Buffer.from(base64Audio, 'base64');
      const dataIdx = fullBuf.indexOf(Buffer.from('data'));
      if (dataIdx !== -1 && dataIdx + 8 <= fullBuf.length) {
        const pcmLen = fullBuf.readUInt32LE(dataIdx + 4);
        const start = dataIdx + 8;
        return fullBuf.subarray(start, Math.min(start + pcmLen, fullBuf.length));
      }
      return fullBuf.length > 44 ? fullBuf.subarray(44) : fullBuf;
    } catch (err: any) {
      lastError = err;
      const isQuota =
        err?.status === 429 ||
        String(err?.message || '').toLowerCase().includes('quota') ||
        String(err?.message || '').toLowerCase().includes('resource_exhausted');

      if (isQuota) {
        markModelQuotaExhausted(model, 1000 * 60 * 60 * 2);
      }
    }
  }

  throw lastError || new Error('Failed to synthesize chunk with available TTS models');
}

export async function generateSpeechFromText(rawText: string): Promise<{ audio: string; mimeType: string }> {
  const cleanText = cleanSpeechText(rawText) || 'Here is your TrueSpend financial briefing, sir.';

  if (ttsCache.has(cleanText)) {
    return ttsCache.get(cleanText)!;
  }

  if (isModelQuotaExhausted(MODEL_TTS) && isModelQuotaExhausted(MODEL_FLASH_TTS)) {
    throw new Error('TTS quota limit reached for today. Falling back to browser speech synthesis.');
  }

  try {
    if (cleanText.length <= 750) {
      const pcm = await synthesizeSingleChunk(cleanText);
      const fullWav = buildWav(pcm);
      const result = {
        audio: fullWav.toString('base64'),
        mimeType: 'audio/wav',
      };
      ttsCache.set(cleanText, result);
      return result;
    }

    const chunks = chunkTextForTts(cleanText, 500);
    const pcmChunks: Buffer[] = [];

    for (const chunk of chunks) {
      const pcm = await synthesizeSingleChunk(chunk);
      pcmChunks.push(pcm);
    }

    const fullPcm = Buffer.concat(pcmChunks);
    const fullWav = buildWav(fullPcm);
    const result = {
      audio: fullWav.toString('base64'),
      mimeType: 'audio/wav',
    };

    if (ttsCache.size > 60) {
      const firstKey = ttsCache.keys().next().value;
      if (firstKey) ttsCache.delete(firstKey);
    }
    ttsCache.set(cleanText, result);

    return result;
  } catch (err: any) {
    throw err;
  }
}

export function parseStructuredAiResponse(rawText: string): {
  reply: string;
  actions: any[];
  suggestions: string[];
} {
  const defaultFallbackSuggestions = [
    '🌐 Run a full 360° diagnostic across my wallets, Data Game & live portfolio',
    '📈 Deep audit of my Binance & Stock positions, fees & breakeven',
    '📊 Review my variable bills, upcoming commitments & category burn',
  ];

  const normalized = stripNvidiaThinkingTags(String(rawText || ''));
  return parseStructuredAiContent(normalized, [], [], defaultFallbackSuggestions);
}

export async function getChatCompletion(
  messages: unknown,
  contextData?: unknown,
  sessionId?: unknown,
  imageInput?: { data: string; mimeType: string },
  preferredModel?: string,
  allowFallback: boolean = true,
  focusScopes?: string[],
  responseDepth: 'deep_creative' | 'balanced' | 'concise' = 'deep_creative',
  includeAllData: boolean = false,
): Promise<{
  choices: Array<{ message: { content: string } }>;
  modelUsed: string;
  requestedModel?: string;
  responseTimeMs: number;
  quotaFallback?: boolean;
  fallbackReason?: string;
}> {
  const chatMessages = normalizeMessages(messages);
  if (!chatMessages.length && !imageInput) {
    throw new Error('At least one chat message or image is required');
  }

  const normalizedImageInput = normalizeImageInput(imageInput);
  const latestUserMessage =
    [...chatMessages].reverse().find((m) => m.role === 'user')?.content || '';
  const systemInstruction = createSystemInstruction(
    contextData,
    focusScopes,
    responseDepth,
    latestUserMessage,
    includeAllData,
  );

  // Build the conversation contents for Gemini
  const contents: any[] = [];

  for (let i = 0; i < chatMessages.length; i++) {
    const msg = chatMessages[i];
    const isModel = msg.role === 'assistant';
    const isLast = i === chatMessages.length - 1;

    const parts: any[] = [];

    if (msg.image) {
      parts.push({
        inlineData: {
          mimeType: msg.image.mimeType,
          data: msg.image.data,
        },
      });
    } else if (isLast && !isModel && normalizedImageInput) {
      parts.push({
        inlineData: {
          mimeType: normalizedImageInput.mimeType,
          data: normalizedImageInput.data,
        },
      });
    }

    if (msg.content) {
      parts.push({ text: msg.content });
    }

    contents.push({
      role: isModel ? 'model' : 'user',
      parts,
    });
  }

  if (!contents.length && normalizedImageInput) {
    contents.push({
      role: 'user',
      parts: [
        {
          inlineData: {
            mimeType: normalizedImageInput.mimeType,
            data: normalizedImageInput.data,
          },
        },
        { text: 'Please analyze this receipt/document, extract the financial details, and propose a transaction action.' },
      ],
    });
  }

  const hasImages = Boolean(normalizedImageInput || chatMessages.some((m) => Boolean(m.image)));

  // ── Smart & Resilient Provider-Scoped Model Sequencing ─────────────────────
  const nvidiaAvailable = isNvidiaConfigured();
  const geminiAvailable = isGeminiConfigured();
  const geminiModels = [
    MODEL_FLASH_DEEP,          // 'gemini-4-hydrogen' - deep reasoning
    MODEL_FLASH_FAST,          // 'gemini-3-flash-preview' - fast multimodal
    MODEL_FLASH_LITE,          // 'gemini-3.1-flash-lite' - ultra high throughput
    MODEL_FLASH_LATEST,        // 'gemini-2.5-flash' - reliable fallback
  ];

  const failoverPlan = buildAiFailoverPlan({
    preferredModel,
    hasImages,
    allowFallback,
    nvidiaConfigured: nvidiaAvailable,
    geminiConfigured: geminiAvailable,
    nvidiaTextIds: NVIDIA_FREE_TEXT_MODEL_IDS,
    nvidiaVisionIds: NVIDIA_FREE_VISION_MODEL_IDS,
    geminiIds: geminiModels,
    isModelUnavailable,
    isNvidiaVision: isNvidiaVisionModel,
  });

  if (failoverPlan.providerUnavailableError && failoverPlan.modelsToTry.length === 0) {
    throw new Error(failoverPlan.providerUnavailableError);
  }

  const modelsToTry = failoverPlan.modelsToTry;
  const isExplicitManual = failoverPlan.isExplicitManual;

  const startTime = Date.now();
  let lastError: any = null;
  let quotaFallbackHappened = failoverPlan.visionRedirected;
  let fallbackReason = failoverPlan.fallbackNotice || '';

  const temperature =
    responseDepth === 'deep_creative' ? 0.8 : responseDepth === 'concise' ? 0.45 : 0.65;
  const maxOutputTokens =
    responseDepth === 'deep_creative' ? 8192 : responseDepth === 'concise' ? 3072 : 6144;

  function withTimeout<T>(promise: Promise<T>, timeoutMs: number, modelName: string): Promise<T> {
    let timer: any;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err: any = new Error(`Model ${modelName} timed out after ${timeoutMs}ms (503 demand congestion)`);
        err.status = 503;
        reject(err);
      }, timeoutMs);
    });
    return Promise.race([
      promise.finally(() => {
        clearTimeout(timer);
      }),
      timeoutPromise,
    ]);
  }

  let nvidiaAuthFailed = false;

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    if (nvidiaAuthFailed && isNvidiaModel(model)) {
      continue;
    }
    try {
      let responseText = '';

      if (isNvidiaModel(model)) {
        responseText = await callNvidiaChatCompletion({
          model,
          systemInstruction,
          messages: chatMessages,
          imageInput: normalizedImageInput,
          temperature: responseDepth === 'concise' ? 0.45 : 0.65,
          topP: 0.95,
          maxTokens: maxOutputTokens,
          jsonMode: true,
          enableThinking: false,
          timeoutMs: hasImages ? 24_000 : 30_000,
        });
      } else {
        const isGemini4 = model.startsWith('gemini-4');
        const response = await withTimeout(
          gemini.models.generateContent({
            model,
            contents,
            config: isGemini4
              ? {
                  systemInstruction,
                  responseMimeType: 'application/json',
                }
              : {
                  systemInstruction,
                  responseMimeType: 'application/json',
                  temperature,
                  maxOutputTokens,
                },
          }),
          20_000,
          model
        );
        responseText = response.text || '';
      }

      const parsed = parseStructuredAiResponse(responseText);

      if (!parsed.reply) {
        parsed.reply = "I've analyzed your financial request. Let me know if you would like me to take any specific actions.";
      }
      if (!Array.isArray(parsed.actions)) {
        parsed.actions = [];
      } else if (parsed.actions.length > 0) {
        parsed.actions = resolveAiActionEntities(parsed.actions, contextData);
      }
      if (!Array.isArray(parsed.suggestions) || !parsed.suggestions.length) {
        parsed.suggestions = [
          '📈 Analyze my Binance & Stock positions, fee drag & breakeven targets',
          '💳 Deep-dive into all my transactions & top spending categories',
          '🏦 Audit my wallets, Safe-to-Spend waterfall & emergency buffer',
        ];
      }

      const isFallback =
        quotaFallbackHappened ||
        (isExplicitManual && model !== preferredModel) ||
        (!isExplicitManual && i > 0);

      return {
        choices: [
          {
            message: {
              content: JSON.stringify(parsed),
            },
          },
        ],
        modelUsed: model,
        requestedModel: preferredModel || 'auto',
        responseTimeMs: Date.now() - startTime,
        quotaFallback: isFallback,
        fallbackReason: isFallback
          ? fallbackReason
            ? `${fallbackReason} Responding via ${model}.`
            : `Auto-routed to resilient model ${model}.`
          : undefined,
      };
    } catch (err: any) {
      console.warn(`[ChatService] Model ${model} returned error:`, err?.status || err?.message || err);

      const errMsg = String(err?.message || '').toLowerCase();
      const is503 =
        err?.status === 503 ||
        err?.status === 502 ||
        err?.status === 504 ||
        errMsg.includes('503') ||
        errMsg.includes('high demand') ||
        errMsg.includes('timed out') ||
        errMsg.includes('temporarily unavailable');
      const isPaidOrCredits =
        err?.status === 402 ||
        errMsg.includes('payment required') ||
        errMsg.includes('credit') ||
        errMsg.includes('billing') ||
        errMsg.includes('subscription');
      const is429 =
        err?.status === 429 ||
        errMsg.includes('quota') ||
        errMsg.includes('resource_exhausted') ||
        errMsg.includes('rate limit');
      const isNotFound =
        err?.status === 404 ||
        errMsg.includes('not_found') ||
        errMsg.includes('not found');
      const isKeyMissing =
        err?.code === 'NVIDIA_KEY_MISSING' ||
        err?.status === 401 ||
        err?.status === 403 ||
        errMsg.includes('api key');

      if (isPaidOrCredits) {
        markModelQuotaExhausted(model, 1000 * 60 * 60 * 6);
        quotaFallbackHappened = true;
        fallbackReason = `Model ${model} requires paid tier/credits. Auto-switched to free endpoint.`;
      } else if (is429) {
        markModelQuotaExhausted(model, 1000 * 60 * 30);
        quotaFallbackHappened = true;
        fallbackReason = `Model ${model} reached rate/quota limit. Auto-switched to next model.`;
      } else if (is503) {
        markModelTemporaryOverload(model, 1000 * 60 * 2);
        quotaFallbackHappened = true;
        fallbackReason = `Model ${model} had temporary high demand (503). Auto-switched to next model.`;
      } else if (isNotFound) {
        markModelQuotaExhausted(model, 1000 * 60 * 30);
        quotaFallbackHappened = true;
        fallbackReason = `Model ${model} was unavailable (404). Auto-switched to next model.`;
      } else if (isKeyMissing) {
        if (isNvidiaModel(model)) nvidiaAuthFailed = true;
        quotaFallbackHappened = true;
        fallbackReason = `Model ${model} is not configured cleanly in server env. Auto-switched to next model.`;
      } else {
        quotaFallbackHappened = true;
        fallbackReason = `Model ${model} encountered an upstream error (${err?.status || 'request rejected'}). Auto-switched to next model.`;
      }

      lastError = err;
    }
  }

  console.warn('[ChatService] All cloud AI models exhausted or in cooldown. Activating Local Financial Engine fallback.');
  const localResult = generateLocalFinancialResponse(chatMessages, contextData);

  return {
    choices: [
      {
        message: {
          content: JSON.stringify(localResult),
        },
      },
    ],
    modelUsed: 'TrueSpend Financial Engine (High-Availability Fallback)',
    requestedModel: preferredModel || 'auto',
    responseTimeMs: Date.now() - startTime,
    quotaFallback: true,
    fallbackReason: lastError?.message
      ? `Cloud AI unavailable (${String(lastError.message).slice(0, 120)}). Computed instantly via TrueSpend Live Financial Engine.`
      : 'Cloud AI is currently experiencing high demand. Computed instantly via TrueSpend Live Financial Engine.',
  };
}
