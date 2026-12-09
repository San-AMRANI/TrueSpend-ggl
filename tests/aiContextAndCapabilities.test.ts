import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildAiContextSnapshot } from '../src/lib/aiContext.js';
import { compactLiveContext } from '../src/lib/liveVoiceHelpers.js';
import { sanitizeAiActions } from '../server/services/AiActionGateway.js';
import {
  serializeContextForPrompt,
  createSystemInstruction,
  parseStructuredAiResponse,
  getChatCompletion,
} from '../server/services/ChatService.js';
import { buildLiveVoiceSystemInstruction } from '../server/services/LiveVoiceGateway.js';
import {
  MODEL_NVIDIA_NEMOTRON_ULTRA,
  SUPPORTED_MODELS_METADATA,
  clearAllModelQuotas,
} from '../server/services/GeminiClient.js';
import {
  NVIDIA_NIM_FREE_MODELS,
  buildOpenAiCompatibleMessages,
  isNvidiaModel,
  isNvidiaVisionModel,
  stripNvidiaThinkingTags,
} from '../server/services/NvidiaClient.js';

const sampleKpis: any = {
  safeToSpend: 4200,
  totalLiquidity: 11500,
  liquidCash: 10000,
  savingsTotal: 1500,
  emergencyBuffer: 2500,
  daysUntilPayday: 14,
  dailyAllowance: 300,
  paydayDayOfMonth: 25,
  expectedIncome: 12000,
  monthlyExpenses: 4800,
  creditCardLiabilities: 1200,
  upcomingSubscriptions: 650,
  totalPayableDebt: 1500,
  totalReceivableDebt: 400,
  pendingPayrollsTotal: 12000,
  accounts: [
    {
      id: 'w_bank',
      name: 'CIH Checking',
      type: 'bank',
      accountSubtype: 'checking',
      institutionName: 'CIH Bank',
      currency: 'MAD',
      balance: 10000,
      includeInSafeToSpend: true,
      includeInNetWorth: true,
    },
    {
      id: 'w_cc',
      name: 'BMCE Visa Gold',
      type: 'credit_card',
      accountSubtype: 'credit_card',
      institutionName: 'BMCE',
      currency: 'MAD',
      balance: -1200,
      creditLimit: 10000,
      statementClosingDay: 20,
      paymentDueDay: 5,
      minimumPayment: 300,
      includeInSafeToSpend: false,
      includeInNetWorth: true,
    },
    {
      id: 'w_save',
      name: 'Emergency Vault',
      type: 'savings',
      accountSubtype: 'savings',
      currency: 'MAD',
      balance: 1500,
      includeInSafeToSpend: false,
      includeInNetWorth: true,
    },
  ],
};

const sampleTransactions: any[] = [
  {
    id: 'tx_1',
    type: 'Expense',
    amount: '350',
    category: 'Groceries',
    notes: 'Marjane Market',
    createdAt: new Date().toISOString(),
    walletId: 'w_bank',
    currency: 'MAD',
    isPartialPayment: false,
  },
  {
    id: 'tx_2',
    type: 'Expense',
    amount: '450',
    category: 'Dining',
    notes: 'Marjane Market',
    createdAt: new Date().toISOString(),
    walletId: 'w_bank',
    currency: 'MAD',
    splits: [{ id: 'sp_1', participant: 'Youssef', amount: 150, status: 'pending' }],
  },
];

const sampleOperationalRadar: any = {
  upcomingCommitments: [
    {
      id: 'comm_1',
      title: 'Lydec Water & Electricity',
      amount: 320,
      dueDate: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      sourceType: 'subscription',
      status: 'upcoming',
      isVariableAmount: true,
    },
  ],
  pendingReviews: [
    {
      id: 'rev_1',
      type: 'stale_valuation',
      severity: 'warning',
      title: 'Refresh Dacia Duster valuation',
      description: 'Not updated in 120 days',
    },
  ],
  integritySummary: {
    healthy: true,
    issueCount: 1,
    checkedAt: new Date().toISOString(),
    issues: [{ code: 'STALE_ASSET', severity: 'warning', message: '1 stale external asset' }],
  },
  externalWealthSummary: {
    items: [
      {
        id: 'ext_1',
        name: 'Dacia Duster 2022',
        kind: 'asset',
        category: 'vehicle',
        currentValueMad: 165000,
        purchasePriceMad: 195000,
        valuationStatus: 'stale',
        lastValuedAt: '2025-10-01T00:00:00.000Z',
        includeInNetWorth: true,
        isIlliquid: true,
      },
      {
        id: 'ext_2',
        name: 'Auto Financing Balance',
        kind: 'liability',
        category: 'auto_loan',
        currentValueMad: 45000,
        valuationStatus: 'fresh',
        includeInNetWorth: true,
      },
    ],
    totalExternalAssetsMad: 165000,
    totalExternalLiabilitiesMad: 45000,
    netExternalWealthMad: 120000,
    staleCount: 1,
  },
};

test('buildAiContextSnapshot builds full 360° snapshot with external wealth, radar, credit cards, and user profile', () => {
  const snapshot: any = buildAiContextSnapshot({
    kpis: sampleKpis,
    transactions: sampleTransactions,
    debts: [
      {
        id: 'debt_1',
        contact: 'Bank Auto Loan',
        counterpartyType: 'institution',
        type: 'payable',
        amount: '1500',
        remainingBalance: '1500',
        currency: 'MAD',
        interestRateApr: 5.2,
        installmentAmount: 500,
        installmentFrequency: 'monthly',
        feesAmount: 50,
        forgivenAmount: 0,
        dueDate: new Date(Date.now() + 10 * 86_400_000).toISOString(),
      } as any,
    ],
    budgets: [
      {
        id: 'bud_1',
        category: 'Groceries',
        monthlyLimit: '2000',
        month: '2026-11',
      } as any,
    ],
    payrolls: [
      {
        id: 'pay_1',
        label: 'November Salary',
        expectedAmount: '12000',
        paydayDate: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        status: 'pending',
        walletId: 'w_bank',
      } as any,
    ],
    goals: [
      {
        id: 'goal_1',
        name: 'Japan Trip',
        targetAmount: '25000',
        currentAmount: '5000',
        fundingCadence: 'monthly',
        plannedContributionAmount: '1000',
      } as any,
    ],
    subscriptions: [
      {
        id: 'sub_1',
        name: 'Lydec Utility',
        amount: '320',
        billingCycle: 'monthly',
        isActive: true,
        walletId: 'w_bank',
        nextBillingDate: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      } as any,
    ],
    contexts: [
      {
        id: 'ctx_1',
        name: 'Marrakech Weekend',
        status: 'active',
        budgetLimit: '2500',
      } as any,
    ],
    operationalRadar: sampleOperationalRadar,
    userSettings: {
      employmentType: 'salaried',
      financialCycleMode: 'payday_cycle',
      paydayDayOfMonth: 25,
      monthlySalary: 12000,
      baseCurrency: 'MAD',
      emergencyBufferTarget: 2500,
    },
    userProfile: {
      id: 'usr_1',
      displayName: 'Amine',
      experienceTier: 'advanced',
    },
    focusScopes: ['all'],
    responseDepth: 'deep_creative',
  });

  // User profile
  assert.equal(snapshot.userProfile.employmentType, 'salaried');
  assert.equal(snapshot.userProfile.financialCycleMode, 'payday_cycle');
  assert.equal(snapshot.userProfile.experienceTier, 'advanced');

  // Credit card metadata in wallets
  const ccWallet = snapshot.wallets.find((w: any) => w.id === 'w_cc');
  assert.ok(ccWallet);
  assert.equal(ccWallet.creditLimitMad, 10000);
  assert.equal(ccWallet.statementClosingDay, 20);
  assert.equal(ccWallet.paymentDueDay, 5);
  assert.equal(ccWallet.minimumPaymentMad, 300);

  // Payroll ID & status
  assert.equal(snapshot.payrolls[0].id, 'pay_1');
  assert.equal(snapshot.payrolls[0].status, 'pending');
  assert.equal(snapshot.payrolls[0].walletName, 'CIH Checking');

  // Debt APR & fees
  assert.equal(snapshot.debts[0].interestRateApr, 5.2);
  assert.equal(snapshot.debts[0].installmentAmount, 500);
  assert.equal(snapshot.debts[0].feesAmount, 50);

  // External wealth & operational radar
  assert.equal(snapshot.externalWealth.totalExternalAssetsMad, 165000);
  assert.equal(snapshot.externalWealth.totalExternalLiabilitiesMad, 45000);
  assert.equal(snapshot.externalWealth.netExternalWealthMad, 120000);
  assert.equal(snapshot.externalWealth.items.length, 2);
  assert.equal(snapshot.operationalRadar.upcomingCommitments.length, 1);
  assert.equal(snapshot.operationalRadar.pendingReviews.length, 1);

  // Top merchants & behavioral day-of-week patterns
  assert.ok(Array.isArray(snapshot.financialPeriodSummary.topMerchantsByNetSpend));
  assert.ok(snapshot.financialPeriodSummary.topMerchantsByNetSpend.length >= 1);
  assert.ok(Array.isArray(snapshot.predictiveForecast.dayOfWeekSpendingPatterns));
  assert.equal(snapshot.predictiveForecast.dayOfWeekSpendingPatterns.length, 7);

  // Unified net worth distinguishes liquid vs external physical wealth
  assert.equal(snapshot.unifiedNetWorthBreakdown.externalPhysicalAssetsMad, 165000);
  assert.equal(snapshot.unifiedNetWorthBreakdown.externalLiabilitiesMad, 45000);
  assert.equal(snapshot.unifiedNetWorthBreakdown.netExternalWealthMad, 120000);
  assert.ok(
    snapshot.unifiedNetWorthBreakdown.estimatedUnifiedNetWorthMad >
      snapshot.unifiedNetWorthBreakdown.liquidAndInvestmentNetWorthMad,
  );
});

test('buildAiContextSnapshot supports focused assets_radar scope cleanly', () => {
  const snapshot: any = buildAiContextSnapshot({
    kpis: sampleKpis,
    transactions: sampleTransactions,
    debts: [],
    budgets: [],
    payrolls: [],
    operationalRadar: sampleOperationalRadar,
    focusScopes: ['assets_radar'],
  });

  assert.ok(snapshot.externalWealth);
  assert.ok(snapshot.operationalRadar);
  assert.equal(snapshot.externalWealth.netExternalWealthMad, 120000);
  assert.equal(snapshot.operationalRadar.upcomingCommitments.length, 1);
});

test('compactLiveContext respects 32k char budget and preserves priority 360° slices', () => {
  const hugeTx = Array.from({ length: 300 }, (_, i) => ({
    id: `tx_${i}`,
    notes: `Extended Merchant Description #${i} - Casablanca Mall Storefront Receipt Line Items`,
    amount: 120 + i,
  }));
  const payload = {
    userProfile: { employmentType: 'salaried', experienceTier: 'advanced' },
    unifiedNetWorthBreakdown: { estimatedUnifiedNetWorthMad: 130000 },
    externalWealth: { netExternalWealthMad: 120000, items: [{ name: 'Dacia Duster' }] },
    operationalRadar: { upcomingCommitments: [{ title: 'Lydec' }] },
    kpis: { safeToSpend: 4200 },
    currentPeriodTransactions: hugeTx,
    allRecentTransactions: hugeTx,
  };

  const compacted = compactLiveContext(payload, 32_000);
  assert.ok(compacted.length <= 32_000);
  const parsed = JSON.parse(compacted);
  assert.equal(parsed.userProfile.experienceTier, 'advanced');
  assert.equal(parsed.externalWealth.netExternalWealthMad, 120000);
  assert.equal(parsed.operationalRadar.upcomingCommitments[0].title, 'Lydec');
  assert.equal(parsed.unifiedNetWorthBreakdown.estimatedUnifiedNetWorthMad, 130000);
});

test('sanitizeAiActions accepts all 23 TrueSpend AI capabilities and rejects unknown types', () => {
  const all23Types = [
    'create_transaction',
    'create_debt',
    'update_settings',
    'upsert_budget',
    'rollover_budgets',
    'settle_debt',
    'forgive_debt',
    'create_goal',
    'contribute_goal',
    'withdraw_goal',
    'buy_stock',
    'sell_stock',
    'record_dividend',
    'fund_investment_wallet',
    'confirm_payroll',
    'create_payroll',
    'create_subscription',
    'pay_subscription',
    'update_subscription',
    'create_wallet',
    'create_context',
    'declare_external_asset',
    'create_financial_rule',
  ];

  const input = [
    ...all23Types.map((type) => ({
      type,
      summary: `Run ${type}`,
      parameters: { testKey: true },
    })),
    { type: 'delete_entire_database', summary: 'Not allowed', parameters: {} },
  ];

  const sanitized = sanitizeAiActions(input);
  assert.equal(sanitized.length, 23);
  assert.deepEqual(
    sanitized.map((a) => a.type),
    all23Types,
  );

  // Also test flat parameter normalization
  const flatSanitized = sanitizeAiActions([
    { type: 'declare_external_asset', summary: 'Declare gold', name: 'Gold Ring', currentValueMad: 4500 },
  ]);
  assert.equal(flatSanitized.length, 1);
  assert.equal(flatSanitized[0].parameters.name, 'Gold Ring');
  assert.equal(flatSanitized[0].parameters.currentValueMad, 4500);
});

test('buildLiveVoiceSystemInstruction embeds 360° domains including External Wealth and Operational Radar', () => {
  const prompt = buildLiveVoiceSystemInstruction(
    {
      userProfile: { employmentType: 'salaried' },
      externalWealth: { netExternalWealthMad: 120000 },
      operationalRadar: { upcomingCommitments: [{ title: 'Lydec' }] },
    },
    ['all'],
  );

  assert.ok(prompt.includes('externalWealth'));
  assert.ok(prompt.includes('operationalRadar'));
  assert.ok(prompt.includes('credit card'));
  assert.ok(prompt.includes('Total Unified Net Worth'));
  assert.ok(prompt.includes('120000'));
});

test('LiveVoiceSessionModal uses icon-only buttons without Mute Mic / Stop / End Live / End Call text', () => {
  const modalPath = path.resolve(process.cwd(), 'src/components/chat/LiveVoiceSessionModal.tsx');
  const source = fs.readFileSync(modalPath, 'utf8');

  assert.equal(source.includes('Mute Mic'), false, 'Should not contain "Mute Mic" text');
  assert.equal(source.includes('Unmute Mic'), false, 'Should not contain "Unmute Mic" text');
  assert.equal(source.includes('End Live'), false, 'Should not contain "End Live" text');
  assert.equal(source.includes('End Call'), false, 'Should not contain "End Call" text');
  assert.equal(source.includes('Reconnect Live Session'), false, 'Should not contain "Reconnect Live Session" text');
  assert.equal(source.includes('>Stop<'), false, 'Should not contain visible "Stop" button label');
  assert.ok(source.includes('data-testid="live-voice-controls"'), 'Should include testid for icon dock');
  assert.ok(source.includes("aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}"));
  assert.ok(source.includes('aria-label="End live voice session"'));
});

test('serializeContextForPrompt emits compact valid JSON without corrupting 360° context under tight char budgets', () => {
  const largeTransactions = Array.from({ length: 160 }, (_, idx) => ({
    id: `tx_${idx}`,
    date: '2026-12-01',
    amount: 100 + idx,
    type: 'Expense',
    category: 'Groceries',
    note: `Detailed merchant receipt item description number ${idx} with extra notes for serialization stress testing`,
  }));

  const fullPayload = {
    userProfile: { displayName: 'Sir', baseCurrency: 'MAD', experienceTier: 'advanced' },
    kpis: { safeToSpendMad: 5400, emergencyBufferMad: 3000 },
    wallets: [{ id: 'w1', name: 'CIH Checking', balance: 8400 }],
    spendingContexts: [{ id: 'ctx_1', name: 'Marrakech', budgetMad: 2500 }],
    externalWealth: { netExternalWealthMad: 120000 },
    operationalRadar: { upcomingCommitments: [{ title: 'Fiber Internet' }] },
    currentPeriodTransactions: largeTransactions,
    allRecentTransactions: largeTransactions,
  };

  // Standard 220k budget keeps every single transaction without indentation bloat
  const standardOut = serializeContextForPrompt(fullPayload);
  assert.equal(standardOut.endsWith('[truncated]'), false);
  const parsedStandard = JSON.parse(standardOut);
  assert.equal(parsedStandard.currentPeriodTransactions.length, 160);
  assert.equal(parsedStandard.spendingContexts[0].name, 'Marrakech');

  // Tight budget trims tail transaction/catalog arrays cleanly instead of chopping JSON mid-string
  const tightOut = serializeContextForPrompt(fullPayload, 14_000);
  assert.ok(tightOut.length <= 14_000);
  const parsedTight = JSON.parse(tightOut);
  assert.equal(parsedTight.userProfile.baseCurrency, 'MAD');
  assert.equal(parsedTight.kpis.safeToSpendMad, 5400);
  assert.equal(parsedTight.spendingContexts[0].name, 'Marrakech');
  assert.equal(parsedTight.externalWealth.netExternalWealthMad, 120000);
  assert.equal(parsedTight.operationalRadar.upcomingCommitments[0].title, 'Fiber Internet');
});

test('SUPPORTED_MODELS_METADATA includes NVIDIA Nemotron 3 Ultra alongside Gemini models', () => {
  const nvidiaEntry = SUPPORTED_MODELS_METADATA.find((m) => m.id === MODEL_NVIDIA_NEMOTRON_ULTRA);
  assert.ok(nvidiaEntry, 'Expected Nemotron 3 Ultra in SUPPORTED_MODELS_METADATA');
  assert.equal(nvidiaEntry.provider, 'nvidia');
  assert.equal(nvidiaEntry.id, 'nvidia/nemotron-3-ultra-550b-a55b');

  const geminiEntries = SUPPORTED_MODELS_METADATA.filter((m) => m.provider === 'gemini');
  assert.ok(geminiEntries.length >= 4, 'Expected all Gemini models preserved');
});

test('stripNvidiaThinkingTags and parseStructuredAiResponse extract structured JSON even with <think> blocks', () => {
  const withThink = `<think>Analyzing user cashflow and debt APR...</think>\n\`\`\`json\n${JSON.stringify({
    reply: 'Your safe-to-spend stands at 4,200 MAD, sir.',
    actions: [{ type: 'create_transaction', summary: 'Log coffee', parameters: { amount: 25 } }],
    suggestions: ['Show spending pace'],
  })}\n\`\`\``;

  assert.equal(stripNvidiaThinkingTags(withThink).startsWith('```json'), true);

  const parsed = parseStructuredAiResponse(withThink);
  assert.equal(parsed.reply, 'Your safe-to-spend stands at 4,200 MAD, sir.');
  assert.equal(parsed.actions.length, 1);
  assert.equal(parsed.actions[0].type, 'create_transaction');
  assert.deepEqual(parsed.suggestions, ['Show spending pace']);
});

test('buildOpenAiCompatibleMessages and createSystemInstruction preserve full 360° telemetry and sir persona for NVIDIA Nemotron', () => {
  const sysPrompt = createSystemInstruction(
    {
      userProfile: { displayName: 'Amine', baseCurrency: 'MAD' },
      externalWealth: { netExternalWealthMad: 120000 },
      operationalRadar: { upcomingCommitments: [{ title: 'Lydec' }] },
      kpis: { safeToSpend: 4200 },
    },
    ['all'],
    'deep_creative',
  );

  assert.ok(sysPrompt.includes('sir'));
  assert.ok(sysPrompt.includes('externalWealth'));
  assert.ok(sysPrompt.includes('operationalRadar'));
  assert.ok(sysPrompt.includes('4200'));

  const openAiMsgs = buildOpenAiCompatibleMessages(sysPrompt, [
    { role: 'user', content: 'Audit my net worth' },
    { role: 'assistant', content: 'Checking your accounts, sir.' },
    { role: 'user', content: 'What about Dacia Duster?' },
  ]);

  assert.equal(openAiMsgs[0].role, 'system');
  assert.equal(openAiMsgs[0].content, sysPrompt);
  assert.equal(openAiMsgs[1].role, 'user');
  assert.equal(openAiMsgs[2].role, 'assistant');
  assert.equal(openAiMsgs[3].role, 'user');
});

test('getChatCompletion routes explicitly selected NVIDIA Nemotron 3 Ultra through NVIDIA NIM endpoint with full 360° system prompt', async () => {
  const prevNvidiaKey = process.env.NVIDIA_API_KEY;
  const prevFetch = globalThis.fetch;
  clearAllModelQuotas();
  process.env.NVIDIA_API_KEY = 'nvapi-test-mock-key';

  let capturedUrl = '';
  let capturedBody: any = null;
  let capturedAuth = '';

  globalThis.fetch = (async (url: any, init: any) => {
    capturedUrl = String(url);
    capturedAuth = init?.headers?.Authorization || '';
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                reply: 'Analysis complete via Nemotron, sir.',
                actions: [],
                suggestions: ['Review debts'],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const result = await getChatCompletion(
      [{ role: 'user', content: 'How is my cash flow?' }],
      {
        kpis: { safeToSpend: 4200 },
        externalWealth: { netExternalWealthMad: 120000 },
        operationalRadar: { upcomingCommitments: [{ title: 'Lydec' }] },
      },
      undefined,
      undefined,
      MODEL_NVIDIA_NEMOTRON_ULTRA,
      false,
      ['all'],
      'balanced',
    );

    assert.equal(capturedUrl, 'https://integrate.api.nvidia.com/v1/chat/completions');
    assert.equal(capturedAuth, 'Bearer nvapi-test-mock-key');
    assert.equal(capturedBody.model, 'nvidia/nemotron-3-ultra-550b-a55b');
    assert.equal(capturedBody.messages[0].role, 'system');
    assert.ok(capturedBody.messages[0].content.includes('externalWealth'));
    assert.ok(capturedBody.messages[0].content.includes('operationalRadar'));
    assert.equal(result.modelUsed, MODEL_NVIDIA_NEMOTRON_ULTRA);
    const parsed = parseStructuredAiResponse(result.choices[0].message.content);
    assert.equal(parsed.reply, 'Analysis complete via Nemotron, sir.');
    assert.deepEqual(parsed.suggestions, ['Review debts']);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevNvidiaKey === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = prevNvidiaKey;
    clearAllModelQuotas();
  }
});

test('all 12 verified NVIDIA NIM free models are registered cleanly without paid/removed Gemma NIM entries', () => {
  assert.equal(NVIDIA_NIM_FREE_MODELS.length, 12);
  for (const model of NVIDIA_NIM_FREE_MODELS) {
    assert.ok(isNvidiaModel(model.id), `Expected isNvidiaModel(${model.id}) to be true`);
    const entry = SUPPORTED_MODELS_METADATA.find((m) => m.id === model.id);
    assert.ok(entry, `Expected ${model.id} in SUPPORTED_MODELS_METADATA`);
    assert.equal(entry.provider, 'nvidia');
  }

  // Deprecated/non-free Gemma NIM entries must not appear in NVIDIA_NIM_FREE_MODELS or SUPPORTED_MODELS_METADATA
  assert.equal(NVIDIA_NIM_FREE_MODELS.some((m) => m.id === 'google/gemma-3-12b-it'), false);
  assert.equal(NVIDIA_NIM_FREE_MODELS.some((m) => m.id === 'google/gemma-3-4b-it'), false);
  assert.equal(SUPPORTED_MODELS_METADATA.some((m) => m.id === 'google/gemma-3-12b-it'), false);
  assert.equal(SUPPORTED_MODELS_METADATA.some((m) => m.id === 'google/gemma-3-4b-it'), false);

  // Non-nvidia vendor slugs must still route to NVIDIA NIM, not Gemini SDK
  assert.equal(isNvidiaModel('mistralai/mistral-large-4-1t-a52b'), true);
  assert.equal(isNvidiaModel('moonshotai/kimi-k3.1-pro'), true);
  assert.equal(isNvidiaModel('z-ai/glm-5.3-flash'), true);
  assert.equal(isNvidiaModel('gemini-3-flash-preview'), false);

  assert.equal(isNvidiaVisionModel('mistralai/mistral-large-4-1t-a52b'), true);
  assert.equal(isNvidiaVisionModel('nvidia/nemotron-3.5-super-vl-120b-a12b'), true);
  assert.equal(isNvidiaVisionModel('z-ai/glm-5.3-flash'), false);
  assert.equal(isNvidiaVisionModel('nvidia/nemotron-3-ultra-550b-a55b'), false);
});

test('buildOpenAiCompatibleMessages attaches image_url parts only when includeImages is true', () => {
  const sampleImage = { data: 'aGVsbG8=\n', mimeType: 'image/png' };

  const textOnly = buildOpenAiCompatibleMessages(
    'System',
    [{ role: 'user', content: 'Log this receipt' }],
    sampleImage,
    false,
  );
  assert.equal(typeof textOnly[1].content, 'string');

  const withVision = buildOpenAiCompatibleMessages(
    'System',
    [{ role: 'user', content: 'Log this receipt' }],
    sampleImage,
    true,
  );
  assert.ok(Array.isArray(withVision[1].content));
  const parts = withVision[1].content as any[];
  assert.equal(parts[0].type, 'text');
  assert.equal(parts[1].type, 'image_url');
  assert.equal(parts[1].image_url.url, 'data:image/png;base64,aGVsbG8=');
});

test('getChatCompletion fails over from rate-limited primary NVIDIA model to secondary NVIDIA model and surfaces modelUsed & fallbackReason', async () => {
  const prevNvidiaKey = process.env.NVIDIA_API_KEY;
  const prevFetch = globalThis.fetch;
  clearAllModelQuotas();
  process.env.NVIDIA_API_KEY = 'nvapi-test-mock-key';

  const calledModels: string[] = [];

  globalThis.fetch = (async (_url: any, init: any) => {
    const body = JSON.parse(String(init?.body || '{}'));
    calledModels.push(body.model);

    if (body.model === 'nvidia/nemotron-3-ultra-550b-a55b') {
      return new Response(JSON.stringify({ error: { message: '429 rate limit exceeded' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                reply: 'Handled via Mistral Large 4 failover, sir.',
                actions: [],
                suggestions: ['Check budget'],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const result = await getChatCompletion(
      [{ role: 'user', content: 'How much can I spend today?' }],
      { kpis: { safeToSpend: 4200 } },
      undefined,
      undefined,
      'nvidia/nemotron-3-ultra-550b-a55b',
      true,
      ['all'],
      'balanced',
    );

    assert.equal(calledModels[0], 'nvidia/nemotron-3-ultra-550b-a55b');
    assert.equal(calledModels[1], 'mistralai/mistral-large-4-1t-a52b');
    assert.equal(result.quotaFallback, true);
    assert.equal(result.requestedModel, 'nvidia/nemotron-3-ultra-550b-a55b');
    assert.equal(result.modelUsed, 'mistralai/mistral-large-4-1t-a52b');
    assert.ok(result.fallbackReason && result.fallbackReason.includes('mistralai/mistral-large-4-1t-a52b'));

    const chatUiSource = fs.readFileSync(path.join(process.cwd(), 'src/components/AIChat.tsx'), 'utf-8');
    assert.ok(chatUiSource.includes('failover →'));
    assert.ok(chatUiSource.includes('formatAiModelShortName(msg.modelUsed)'));
  } finally {
    globalThis.fetch = prevFetch;
    if (prevNvidiaKey === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = prevNvidiaKey;
    clearAllModelQuotas();
  }
});

test('getChatCompletion routes image uploads directly to NVIDIA VLM endpoints and fails over on HTTP 402 paid-credit blocks', async () => {
  const prevNvidiaKey = process.env.NVIDIA_API_KEY;
  const prevFetch = globalThis.fetch;
  clearAllModelQuotas();
  process.env.NVIDIA_API_KEY = 'nvapi-test-mock-key';

  const calls: Array<{ model: string; hasImagePart: boolean }> = [];

  globalThis.fetch = (async (_url: any, init: any) => {
    const body = JSON.parse(String(init?.body || '{}'));
    const lastMsg = body.messages?.[body.messages.length - 1];
    const hasImagePart = Array.isArray(lastMsg?.content) && lastMsg.content.some((p: any) => p.type === 'image_url');
    calls.push({ model: body.model, hasImagePart });

    if (body.model === 'mistralai/mistral-large-4-1t-a52b') {
      return new Response(JSON.stringify({ error: { message: 'Payment required: insufficient credits' } }), {
        status: 402,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                reply: 'Extracted Marjane receipt for 142.50 MAD via Super VL, sir.',
                actions: [],
                suggestions: ['Log receipt'],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const result = await getChatCompletion(
      [{ role: 'user', content: 'Scan this receipt' }],
      { kpis: { safeToSpend: 4200 } },
      undefined,
      { data: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==\n', mimeType: 'image/jpeg' },
      'auto',
      true,
      ['all'],
      'balanced',
    );

    assert.equal(calls[0].model, 'mistralai/mistral-large-4-1t-a52b');
    assert.equal(calls[0].hasImagePart, true);
    assert.equal(calls[1].model, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
    assert.equal(calls[1].hasImagePart, true);
    assert.equal(result.quotaFallback, true);
    assert.equal(result.modelUsed, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
    assert.ok(result.fallbackReason?.includes('paid tier/credits'));
  } finally {
    globalThis.fetch = prevFetch;
    if (prevNvidiaKey === undefined) delete process.env.NVIDIA_API_KEY;
    else process.env.NVIDIA_API_KEY = prevNvidiaKey;
    clearAllModelQuotas();
  }
});

test('imageUpload helpers validate image extensions and normalize base64 byte sizes cleanly', async () => {
  const { isSupportedImageFile, estimateBase64DecodedBytes, formatImageBytes } = await import('../src/lib/imageUpload.js');
  assert.equal(isSupportedImageFile({ type: 'image/jpeg', name: 'receipt.jpg' }), true);
  assert.equal(isSupportedImageFile({ type: '', name: 'photo.webp' }), true);
  assert.equal(isSupportedImageFile({ type: 'application/pdf', name: 'bank.pdf' }), false);
  assert.equal(estimateBase64DecodedBytes('data:image/png;base64,aGVsbG8='), 5);
  assert.equal(formatImageBytes(245_760), '240 KB');
});

test('sanitizeAiActions and buildAiContextSnapshot support Wishlist capabilities and live snapshot', () => {
  const wishlistSanitized = sanitizeAiActions([
    {
      type: 'create_wishlist_item',
      summary: 'Add Keychron keyboard to Wishlist',
      parameters: { name: 'Keychron Keyboard', estimatedPrice: 900, priority: 'high' },
    },
    {
      type: 'purchase_wishlist_item',
      summary: 'Purchase Keychron keyboard',
      parameters: { itemId: 'wl-1', actualPrice: 780 },
    },
  ]);

  assert.equal(wishlistSanitized.length, 2);
  assert.deepEqual(
    wishlistSanitized.map((a) => a.type),
    ['create_wishlist_item', 'purchase_wishlist_item'],
  );

  const snapshot: any = buildAiContextSnapshot({
    kpis: sampleKpis,
    transactions: sampleTransactions,
    debts: [],
    budgets: [],
    payrolls: [],
    wishlistItems: [
      {
        id: 'wl-1',
        userId: 'u1',
        name: 'Keychron Keyboard',
        estimatedPrice: 900,
        currency: 'MAD',
        estimatedPriceMad: 900,
        initialPrice: 950,
        targetPrice: 800,
        actualPaidPrice: null,
        category: '🛠️ Home, Tech & Equipment',
        priority: 'high',
        status: 'wanted',
        walletId: null,
        goalId: null,
        contextId: null,
        bundleId: 'bun-1',
        merchant: 'Keychron',
        productUrl: null,
        notes: null,
        coolingOffHours: 0,
        coolingOffUntil: null,
        priceHistory: [],
        linkedTransactionId: null,
        targetBuyDate: null,
        purchasedAt: null,
        archivedAt: null,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
    wishlistBundles: [
      {
        id: 'bun-1',
        userId: 'u1',
        name: 'Desk Upgrade',
        description: null,
        contextId: null,
        targetDate: null,
        status: 'active',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
  });

  assert.ok(snapshot.wishlist);
  assert.equal(snapshot.wishlist.summary.activeCount, 1);
  assert.equal(snapshot.wishlist.summary.activeTotalMad, 900);
  assert.equal(snapshot.wishlist.activeItems.length, 1);
  assert.equal(snapshot.wishlist.activeItems[0].name, 'Keychron Keyboard');
  assert.equal(snapshot.wishlist.activeBundles.length, 1);
  assert.equal(snapshot.wishlist.activeBundles[0].name, 'Desk Upgrade');
});

