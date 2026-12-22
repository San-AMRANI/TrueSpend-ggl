import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  MERCHANT_NORMALIZER_VERSION,
  resolveMerchantIdentity,
  buildMerchantIntelligenceSuite,
} from '../src/features/merchants/domain/merchantAnalytics';
import { computeWalletForecast } from '../src/features/forecasting/domain/walletForecastEngine';
import {
  resolveTemplateForForm,
  detectTemplateSuggestions,
  validateTransactionTemplateInput,
  buildTemplateApplicationIdempotencyKey,
  type TransactionTemplateRecord,
} from '../src/features/templates/domain/transactionTemplates';

describe('Phase 6: Merchant Intelligence Pure Domain Contracts (ADR-008)', () => {
  it('merges noisy card descriptors non-destructively while honoring confirmed user aliases first', () => {
    const tx1 = {
      id: 'tx-1',
      amount: 320,
      type: 'Expense',
      category: '🛒 Groceries',
      notes: 'POS CARREFOUR MARKET #042 CASABLANCA',
      createdAt: '2026-12-01T10:00:00.000Z',
    };
    const tx2 = {
      id: 'tx-2',
      amount: 145,
      type: 'Expense',
      category: '☕ Dining & Coffee',
      notes: 'CAFE AL MAARIF 9912',
      createdAt: '2026-12-05T10:00:00.000Z',
    };

    const deterministic = resolveMerchantIdentity(tx1);
    assert.equal(deterministic.canonicalName, 'Carrefour');
    assert.equal(deterministic.matcherVersion, MERCHANT_NORMALIZER_VERSION);
    assert.equal(deterministic.rawDescription, tx1.notes);
    assert.equal(tx1.notes, 'POS CARREFOUR MARKET #042 CASABLANCA');

    const withUserRule = resolveMerchantIdentity(tx2, [
      {
        id: 'cp-1',
        canonicalName: 'Maarif Roasters',
        aliases: ['CAFE AL MAARIF 9912'],
        defaultCategory: '☕ Dining & Coffee',
      },
    ]);
    assert.equal(withUserRule.canonicalName, 'Maarif Roasters');
    assert.equal(withUserRule.matchSource, 'confirmed_alias');
    assert.equal(withUserRule.matchedCounterpartyId, 'cp-1');
  });

  it('excludes internal transfers, separates gross vs net spend with refunds, detects monthly cadence & neutral anomalies', () => {
    const nowMs = Date.parse('2026-12-20T12:00:00.000Z');
    const suite = buildMerchantIntelligenceSuite(
      [
        // Internal transfer — must be ignored
        {
          id: 'tr-1',
          amount: 5000,
          type: 'Transfer',
          category: 'Transfer',
          notes: 'Carrefour transfer test',
          createdAt: '2026-12-10T10:00:00.000Z',
        },
        // Monthly recurring Netflix charges (4 observations, 30d spacing) + 1 large unusual charge
        {
          id: 'nf-1',
          amount: 100,
          type: 'Expense',
          category: '🎬 Entertainment',
          notes: 'NETFLIX.COM',
          createdAt: '2026-09-15T10:00:00.000Z',
        },
        {
          id: 'nf-2',
          amount: 100,
          type: 'Expense',
          category: '🎬 Entertainment',
          notes: 'NETFLIX.COM',
          createdAt: '2026-10-15T10:00:00.000Z',
        },
        {
          id: 'nf-3',
          amount: 100,
          type: 'Expense',
          category: '🎬 Entertainment',
          notes: 'NETFLIX.COM',
          createdAt: '2026-11-15T10:00:00.000Z',
        },
        {
          id: 'nf-4',
          amount: 420,
          type: 'Expense',
          category: '🎬 Entertainment',
          notes: 'NETFLIX.COM',
          createdAt: '2026-12-15T10:00:00.000Z',
        },
        // Reimbursement & refund separation on Marjane
        {
          id: 'mj-1',
          amount: 400,
          reimbursableAmount: 100,
          type: 'Expense',
          category: '🛒 Groceries',
          notes: 'MARJANE RABAT',
          createdAt: '2026-12-12T10:00:00.000Z',
        },
        {
          id: 'mj-refund',
          amount: 50,
          type: 'Income',
          category: 'Refund',
          notes: 'Refund MARJANE RABAT',
          createdAt: '2026-12-14T10:00:00.000Z',
        },
      ],
      [],
      { nowMs }
    );

    const netflix = suite.merchants.find((m) => m.canonicalName === 'Netflix');
    assert.ok(netflix, 'Expected Netflix profile');
    assert.equal(netflix.recurring.isLikelyRecurring, true);
    assert.equal(netflix.recurring.cadence, 'monthly');
    assert.ok(netflix.anomalies.length >= 1, 'Expected unusual 420 MAD charge to be flagged');
    assert.ok(
      !/fraud|scam/i.test(netflix.anomalies[0].reason),
      'Anomaly wording must stay neutral and statistical'
    );

    const marjane = suite.merchants.find((m) => m.canonicalName === 'Marjane');
    assert.ok(marjane, 'Expected Marjane profile');
    assert.equal(marjane.grossOutflowMad, 400);
    assert.equal(marjane.reimbursedMad, 100);
    assert.equal(marjane.refundsMad, 50);
    assert.equal(marjane.netSpendMad, 250);
  });
});

describe('Phase 7: Wallet-by-Wallet Cash Forecasting Contracts (ADR-009)', () => {
  const wallets = [
    { id: 'w-bank', name: 'CIH Bank', type: 'Bank', balance: 5000, isMain: true },
    { id: 'w-cash', name: 'Pocket Cash', type: 'Cash', balance: 200 },
    { id: 'w-save', name: 'Emergency Vault', type: 'Savings', balance: 15000 },
    { id: 'w-card', name: 'Visa Platinum', type: 'Credit Card', balance: 1200 },
  ];

  it('isolates Bank vs Cash shortfalls, cancels transfers to 0 in liquid total, and handles credit cards without double-counting', () => {
    const res = computeWalletForecast({
      asOfDate: '2026-12-01',
      horizonDays: 30,
      scenario: 'expected',
      wallets,
      events: [
        // Cash expense exceeds Cash balance (200 - 350 = -150) — Bank MUST NOT auto-cover!
        {
          id: 'ev-cash-exp',
          eventType: 'bill',
          sourceType: 'manual',
          sourceId: 'b-1',
          date: '2026-12-05',
          sourceWalletId: 'w-cash',
          amountMad: 350,
          direction: 'outflow',
          layer: 'scheduled',
          confirmed: true,
          title: 'Cash Maintenance',
        },
        // Planned Bank -> Cash transfer of 500 MAD on Dec 10 (cancels to 0 across consolidated liquid!)
        {
          id: 'ev-tr-atm',
          eventType: 'planned_transfer',
          sourceType: 'transfer',
          sourceId: 'tr-1',
          date: '2026-12-10',
          sourceWalletId: 'w-bank',
          destinationWalletId: 'w-cash',
          amountMad: 500,
          direction: 'transfer',
          layer: 'scheduled',
          confirmed: true,
          title: 'ATM Withdrawal',
        },
        // Credit card purchase increases liability from 1200 -> 1500 (not reducing bank cash)
        {
          id: 'ev-cc-buy',
          eventType: 'subscription',
          sourceType: 'subscription',
          sourceId: 's-1',
          date: '2026-12-12',
          sourceWalletId: 'w-card',
          amountMad: 300,
          direction: 'outflow',
          layer: 'scheduled',
          confirmed: true,
          title: 'Cloud Hosting',
        },
        // Credit card payment from Bank -> Credit Card reduces Bank by 700 and Liability by 700 (1500 -> 800)
        {
          id: 'ev-cc-pay',
          eventType: 'planned_transfer',
          sourceType: 'transfer',
          sourceId: 'tr-2',
          date: '2026-12-20',
          sourceWalletId: 'w-bank',
          destinationWalletId: 'w-card',
          amountMad: 700,
          direction: 'transfer',
          layer: 'scheduled',
          confirmed: true,
          title: 'Visa Statement Payment',
        },
        // Unassigned wallet commitment — must surface explicitly, never vanish
        {
          id: 'ev-unassigned',
          eventType: 'bill',
          sourceType: 'manual',
          sourceId: 'b-un',
          date: '2026-12-18',
          sourceWalletId: null,
          amountMad: 400,
          direction: 'outflow',
          layer: 'scheduled',
          confirmed: true,
          title: 'Water Bill (No Wallet)',
        },
      ],
    });

    const cash = res.wallets.find((w) => w.walletId === 'w-cash')!;
    const bank = res.wallets.find((w) => w.walletId === 'w-bank')!;
    const save = res.wallets.find((w) => w.walletId === 'w-save')!;
    const card = res.wallets.find((w) => w.walletId === 'w-card')!;

    assert.equal(cash.shortfallWarning, true);
    assert.equal(cash.shortfallDate, '2026-12-05');
    assert.equal(cash.lowestBalanceMad, -150);
    assert.equal(cash.projectedEndBalanceMad, 350); // 200 - 350 + 500

    assert.equal(bank.projectedEndBalanceMad, 3800); // 5000 - 500 - 700
    assert.equal(save.isProtectedReserve, true);
    assert.equal(save.projectedEndBalanceMad, 15000);

    assert.equal(card.isLiability, true);
    assert.equal(card.projectedEndBalanceMad, 800); // 1200 + 300 - 700

    assert.equal(res.consolidated.transferNetCancellationMad, 0);
    assert.equal(res.consolidated.liquidOpeningMad, 5200);
    assert.equal(res.consolidated.liquidProjectedEndMad, 4150); // 3800 + 350
    assert.equal(res.consolidated.protectedReservesProjectedEndMad, 15000);
    assert.equal(res.consolidated.creditLiabilitiesProjectedEndMad, 800);
    assert.equal(res.unassignedEvents.length, 1);
    assert.equal(res.unassignedEvents[0].eventId, 'ev-unassigned');
  });

  it('applies conservative scenario delays without mutating actuals and deduplicates already-posted occurrences', () => {
    const events = [
      {
        id: 'pay-expected',
        eventType: 'payroll' as const,
        sourceType: 'payroll' as const,
        sourceId: 'p-1',
        date: '2026-12-29',
        sourceWalletId: 'w-bank',
        amountMad: 12000,
        direction: 'inflow' as const,
        layer: 'expected' as const,
        confirmed: false,
        title: 'Expected Salary',
      },
      {
        id: 'sub-already-posted',
        eventType: 'subscription' as const,
        sourceType: 'commitment_occurrence' as const,
        sourceId: 'occ-1',
        date: '2026-12-10',
        sourceWalletId: 'w-bank',
        amountMad: 250,
        direction: 'outflow' as const,
        layer: 'scheduled' as const,
        confirmed: true,
        title: 'Fiber Internet',
        linkedTransactionId: 'tx-posted-1',
      },
    ];

    const expected = computeWalletForecast({
      asOfDate: '2026-12-01',
      horizonDays: 30,
      scenario: 'expected',
      wallets: [wallets[0]],
      events,
      postedTransactionIds: ['tx-posted-1'],
    });
    const conservative = computeWalletForecast({
      asOfDate: '2026-12-01',
      horizonDays: 30,
      scenario: 'conservative',
      wallets: [wallets[0]],
      events,
      postedTransactionIds: ['tx-posted-1'],
    });

    // Already-posted occurrence was skipped in both
    assert.equal(expected.wallets[0].totalOutflowsMad, 0);
    // Expected includes Dec 29 payroll; Conservative delays unconfirmed payroll +3d -> Jan 1 (outside 30d horizon)
    assert.equal(expected.wallets[0].projectedEndBalanceMad, 17000);
    assert.equal(conservative.wallets[0].projectedEndBalanceMad, 5000);
  });
});

describe('Phase 8: Smart Transaction Templates Contracts (ADR-010)', () => {
  const activeWallets = [
    { id: '11111111-1111-4111-8111-111111111111', name: 'Main Bank', type: 'Bank', isMain: true },
    { id: '22222222-2222-4222-8222-222222222222', name: 'Cash', type: 'Cash' },
  ];

  it('validates template payloads and rejects same-wallet transfers or invalid types', () => {
    const ok = validateTransactionTemplateInput({
      name: 'Morning Espresso',
      transactionType: 'Expense',
      defaultAmount: 25,
      sourceWalletId: activeWallets[1].id,
      category: '☕ Dining & Coffee',
    });
    assert.equal(ok.valid, true);

    const sameWallet = validateTransactionTemplateInput({
      name: 'Bad Transfer',
      transactionType: 'Transfer',
      sourceWalletId: activeWallets[0].id,
      destinationWalletId: activeWallets[0].id,
    });
    assert.equal(sameWallet.valid, false);

    const invalidType = validateTransactionTemplateInput({
      name: 'Silent Debt',
      transactionType: 'Debt Repayment',
    });
    assert.equal(invalidType.valid, false);
  });

  it('prefills without auto-posting, flags deleted wallets safely, and generates unique idempotency keys', () => {
    const tpl: TransactionTemplateRecord = {
      id: 'tpl-1',
      name: 'Gym Pass',
      transactionType: 'Expense',
      defaultAmount: 350,
      currency: 'MAD',
      sourceWalletId: '99999999-9999-4999-8999-999999999999', // deleted wallet
      destinationWalletId: null,
      category: '🏋️ Fitness',
      merchantCanonical: 'City Club',
      notesTemplate: 'City Club Monthly',
      contextId: null,
      isFavorite: true,
      usageCount: 4,
      lastUsedAt: null,
    };

    const res1 = resolveTemplateForForm(tpl, activeWallets, 1700000000001, 'aaa');
    const res2 = resolveTemplateForForm(tpl, activeWallets, 1700000000002, 'bbb');

    assert.equal(res1.autoPostAllowed, false);
    assert.equal(res1.walletNeedsSelection, true);
    assert.equal(res1.walletId, activeWallets[0].id);
    assert.ok(res1.warnings.length >= 1);
    assert.notEqual(res1.idempotencyKey, res2.idempotencyKey);
    assert.ok(
      buildTemplateApplicationIdempotencyKey('tpl-1', 1000, 'x').startsWith('tpl:tpl-1:1000:')
    );
  });

  it('suggests templates only for >= 3 repeated non-transfer patterns and respects dismissals', () => {
    const txs = [
      { id: '1', type: 'Expense', amount: 45, category: '☕ Dining & Coffee', notes: 'Starbucks Maarif', walletId: activeWallets[0].id, createdAt: '2026-12-01' },
      { id: '2', type: 'Expense', amount: 50, category: '☕ Dining & Coffee', notes: 'Starbucks Casa', walletId: activeWallets[0].id, createdAt: '2026-12-04' },
      { id: '3', type: 'Expense', amount: 48, category: '☕ Dining & Coffee', notes: 'Starbucks Rabat', walletId: activeWallets[0].id, createdAt: '2026-12-08' },
      // Only 2 occurrences -> must NOT suggest
      { id: '4', type: 'Expense', amount: 220, category: '🛒 Groceries', notes: 'Bim Store', walletId: activeWallets[0].id, createdAt: '2026-12-02' },
      { id: '5', type: 'Expense', amount: 180, category: '🛒 Groceries', notes: 'Bim Store', walletId: activeWallets[0].id, createdAt: '2026-12-06' },
      // Transfers -> must NOT suggest
      { id: '6', type: 'Transfer', amount: 500, category: 'Transfer', notes: 'ATM', walletId: activeWallets[0].id, createdAt: '2026-12-01' },
      { id: '7', type: 'Transfer', amount: 500, category: 'Transfer', notes: 'ATM', walletId: activeWallets[0].id, createdAt: '2026-12-02' },
      { id: '8', type: 'Transfer', amount: 500, category: 'Transfer', notes: 'ATM', walletId: activeWallets[0].id, createdAt: '2026-12-03' },
    ];

    const suggestions = detectTemplateSuggestions(txs);
    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0].suggestedName, 'Starbucks');
    assert.equal(suggestions[0].occurrences, 3);
    assert.equal(suggestions[0].defaultAmount, 48);

    const afterDismiss = detectTemplateSuggestions(txs, [], [suggestions[0].signature]);
    assert.equal(afterDismiss.length, 0);
  });
});

describe('Milestone 5 Architecture Hygiene: Pure Domain Isolation', () => {
  const pureModules = [
    'src/features/merchants/domain/merchantAnalytics.ts',
    'src/features/forecasting/domain/walletForecastEngine.ts',
    'src/features/templates/domain/transactionTemplates.ts',
  ];

  for (const rel of pureModules) {
    it(`${rel} has zero React, Express, or DOM dependencies`, () => {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.doesNotMatch(src, /from\s+['"]react['"]/);
      assert.doesNotMatch(src, /from\s+['"]express['"]/);
      assert.doesNotMatch(src, /\bwindow\b|\bdocument\b/);
    });
  }

  it('all relative ESM imports reachable from api/index.ts and server.ts include explicit .js extensions (Vercel Node ESM safety)', () => {
    const root = process.cwd();
    const visited = new Set<string>();
    const violations: string[] = [];

    const resolveTarget = (baseFile: string, spec: string): string | null => {
      const dir = path.dirname(baseFile);
      const raw = path.resolve(dir, spec);
      const stripped = raw.replace(/\.js$/, '');
      for (const cand of [
        `${stripped}.ts`,
        `${stripped}.tsx`,
        path.join(stripped, 'index.ts'),
        path.join(stripped, 'index.tsx'),
        raw,
      ]) {
        if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
      }
      return null;
    };

    const walk = (file: string) => {
      if (visited.has(file)) return;
      visited.add(file);
      const content = fs.readFileSync(file, 'utf8');
      const staticRe =
        /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
      const dynamicRe = /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;

      for (const re of [staticRe, dynamicRe]) {
        let match: RegExpExecArray | null;
        while ((match = re.exec(content)) !== null) {
          const spec = match[1];
          const isTypeOnly = /^(?:import|export)\s+type\s/.test(match[0]);
          const target = resolveTarget(file, spec);
          if (
            !isTypeOnly &&
            !spec.endsWith('.js') &&
            !spec.endsWith('.json') &&
            !spec.endsWith('.css')
          ) {
            violations.push(`${path.relative(root, file)} -> ${spec}`);
          }
          if (target && !target.endsWith('.json') && !target.endsWith('.css')) {
            walk(target);
          }
        }
      }
    };

    for (const entry of ['api/index.ts', 'server.ts']) {
      const full = path.resolve(root, entry);
      if (fs.existsSync(full)) walk(full);
    }

    assert.ok(visited.size >= 50, `Expected full server graph walk, got ${visited.size} files`);
    assert.deepEqual(violations, []);
  });
});
