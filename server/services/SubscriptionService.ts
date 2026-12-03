import { subscriptionRepository, CreateSubscriptionParams } from '../repositories/SubscriptionRepository.js';
import { transactionService } from './TransactionService.js';
import { walletRepository } from '../repositories/WalletRepository.js';
import { transactionRepository } from '../repositories/TransactionRepository.js';
import { resolveSubscriptionCategory } from '../../src/lib/categories.js';
import { coreAuditService } from './CoreAuditService.js';

export interface CreateSubscriptionDTO {
  name: string;
  amount: number;
  currency?: string;
  billingCycle?: string;
  billingType?: 'fixed' | 'variable';
  minExpectedAmount?: number | string | null;
  maxExpectedAmount?: number | string | null;
  autoUpdateBaseline?: boolean;
  category?: string;
  walletId?: string | null;
  nextBillingDate?: string | null;
  status?: 'active' | 'planned' | 'paused' | 'reviewing' | 'cancelled';
  notes?: string;
  icon?: string;
  websiteUrl?: string;
  recordInitialPayment?: boolean;
  initialPaymentDate?: string;
}

export interface UpdateSubscriptionDTO {
  name?: string;
  amount?: number;
  currency?: string;
  billingCycle?: string;
  billingType?: 'fixed' | 'variable';
  minExpectedAmount?: number | string | null;
  maxExpectedAmount?: number | string | null;
  autoUpdateBaseline?: boolean;
  category?: string;
  walletId?: string | null;
  nextBillingDate?: string | null;
  status?: 'active' | 'planned' | 'paused' | 'reviewing' | 'cancelled';
  notes?: string;
  icon?: string;
  websiteUrl?: string;
}

export interface ChangeSubscriptionPlanDTO {
  newName?: string;
  newAmount: number;
  newCurrency?: string;
  newBillingCycle: string;
  effectiveDate?: string;
  nextBillingDate?: string | null;
  recalculateNextDate?: boolean;
  walletId?: string | null;
  paymentMode?: 'none' | 'difference' | 'full';
  paymentAmount?: number;
  status?: 'active' | 'planned' | 'paused' | 'reviewing' | 'cancelled';
  notes?: string;
}

function getCycleMonths(cycleRaw?: string | null): number {
  const raw = (cycleRaw || 'monthly').trim().toLowerCase();
  if (raw === 'weekly') return 12 / 52;
  if (raw === 'biweekly') return 24 / 52;
  if (raw === 'yearly') return 12;
  if (raw === 'quarterly' || raw === 'every_3_months') return 3;
  if (raw === 'every_2_months') return 2;
  if (raw === 'every_6_months') return 6;
  if (raw === 'every_10_months') return 10;

  const customMonthsMatch = raw.match(/^every_(\d+)_months?$/);
  if (customMonthsMatch) return Math.max(1, parseInt(customMonthsMatch[1], 10));

  const customDaysMatch = raw.match(/^every_(\d+)_days?$/);
  if (customDaysMatch) return Math.max(1, parseInt(customDaysMatch[1], 10)) / 30.4375;

  return 1;
}

function getNormalizedMonthlyCost(amount: number, cycleRaw?: string | null): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const months = getCycleMonths(cycleRaw);
  return months > 0 ? amount / months : amount;
}

function advanceDateByCycle(baseDate: Date, cycleRaw?: string | null): Date {
  const result = new Date(baseDate.getTime());
  const raw = (cycleRaw || 'monthly').trim().toLowerCase();

  if (raw === 'weekly') {
    result.setDate(result.getDate() + 7);
    return result;
  }
  if (raw === 'biweekly') {
    result.setDate(result.getDate() + 14);
    return result;
  }
  if (raw === 'yearly') {
    result.setFullYear(result.getFullYear() + 1);
    return result;
  }
  if (raw === 'quarterly' || raw === 'every_3_months') {
    result.setMonth(result.getMonth() + 3);
    return result;
  }
  if (raw === 'every_2_months') {
    result.setMonth(result.getMonth() + 2);
    return result;
  }
  if (raw === 'every_6_months') {
    result.setMonth(result.getMonth() + 6);
    return result;
  }
  if (raw === 'every_10_months') {
    result.setMonth(result.getMonth() + 10);
    return result;
  }

  const customMonthsMatch = raw.match(/^every_(\d+)_months?$/);
  if (customMonthsMatch) {
    const n = Math.max(1, parseInt(customMonthsMatch[1], 10));
    result.setMonth(result.getMonth() + n);
    return result;
  }

  const customDaysMatch = raw.match(/^every_(\d+)_days?$/);
  if (customDaysMatch) {
    const d = Math.max(1, parseInt(customDaysMatch[1], 10));
    result.setDate(result.getDate() + d);
    return result;
  }

  result.setMonth(result.getMonth() + 1);
  return result;
}

function normalizeOptionalPositiveDecimal(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num.toFixed(2);
}

function normalizeBillingType(raw?: string | null, name?: string | null): 'fixed' | 'variable' {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'variable') return 'variable';
  if (val === 'fixed') return 'fixed';
  return /\(variable\)/i.test(name || '') ? 'variable' : 'fixed';
}

function matchSubscriptionTransactions(subName: string, expenses: any[]) {
  const normalizedTarget = subName.trim().toLowerCase();
  if (!normalizedTarget) return [];
  const prefix = `subscription: ${normalizedTarget}`;
  return expenses
    .filter((tx) => {
      const note = String(tx.notes || '').trim().toLowerCase();
      if (!note) return false;
      return (
        note === prefix ||
        note.startsWith(`${prefix} (`) ||
        note.startsWith(`${prefix} -`) ||
        note.startsWith(`subscription upgrade: ${normalizedTarget}`) ||
        note.startsWith(`subscription downgrade: ${normalizedTarget}`) ||
        note.startsWith(`subscription plan switch: ${normalizedTarget}`)
      );
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export class SubscriptionService {
  async getSubscriptionsForUser(userId: string, preloadedWallets?: any[]) {
    const [subs, wallets, allTxs] = await Promise.all([
      subscriptionRepository.findAllByUserId(userId),
      preloadedWallets ? Promise.resolve(preloadedWallets) : walletRepository.findAllByUserId(userId),
      transactionRepository.findAllByUserId(userId),
    ]);
    const walletMap = new Map<string, string>();
    wallets.forEach((w: any) => walletMap.set(w.id, w.name));

    const expenseTxs = allTxs.filter((t: any) => t.type === 'Expense');

    return subs.map((s) => {
      const billingType = normalizeBillingType((s as any).billingType, s.name);
      const baseline = parseFloat(String(s.amount)) || 0;
      const matched = matchSubscriptionTransactions(s.name, expenseTxs);

      let variableStats = null;
      if (matched.length > 0) {
        const recentDesc = matched.slice(0, 6).map((tx: any) => ({
          date: tx.createdAt ? new Date(tx.createdAt).toISOString().slice(0, 10) : '',
          amount: Math.round((parseFloat(String(tx.amount)) || 0) * 100) / 100,
        }));
        const allAmounts = matched
          .map((tx: any) => parseFloat(String(tx.amount)) || 0)
          .filter((a) => a > 0);
        const recentAmounts = recentDesc.map((r) => r.amount).filter((a) => a > 0);
        const rollingAvg =
          recentAmounts.length > 0
            ? Math.round((recentAmounts.reduce((acc, v) => acc + v, 0) / recentAmounts.length) * 100) / 100
            : null;
        const lastPaidAmount = recentDesc[0]?.amount ?? null;
        const lastVarianceMad =
          lastPaidAmount !== null && baseline > 0
            ? Math.round((lastPaidAmount - baseline) * 100) / 100
            : null;
        const lastVariancePct =
          lastVarianceMad !== null && baseline > 0
            ? Math.round((lastVarianceMad / baseline) * 1000) / 10
            : null;

        variableStats = {
          paymentCount: matched.length,
          lastPaidAmount,
          lastPaidDate: recentDesc[0]?.date || null,
          rollingAvgAmount: rollingAvg,
          actualMinAmount: allAmounts.length > 0 ? Math.min(...allAmounts) : null,
          actualMaxAmount: allAmounts.length > 0 ? Math.max(...allAmounts) : null,
          lastVarianceMad,
          lastVariancePct,
          recentPayments: [...recentDesc].reverse(),
        };
      }

      return {
        ...s,
        billingType,
        category: resolveSubscriptionCategory(s.category),
        walletName: s.walletId ? walletMap.get(s.walletId) || null : null,
        variableStats,
      };
    });
  }

  async getSubscriptionById(id: string, userId: string) {
    const sub = await subscriptionRepository.findByIdAndUserId(id, userId);
    if (!sub) throw new Error('Subscription not found');
    return sub;
  }

  async createSubscription(userId: string, dto: CreateSubscriptionDTO) {
    const name = dto.name?.trim();
    if (!name) throw new Error('Subscription name is required');
    const amountNum = Number(dto.amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      throw new Error('Subscription amount must be greater than zero');
    }

    let walletId = dto.walletId?.trim() || null;
    if (walletId) {
      const wallet = await walletRepository.findById(walletId, userId);
      if (!wallet) walletId = null;
    }

    const nextBillingDate = dto.nextBillingDate ? new Date(dto.nextBillingDate) : null;
    const canonicalCategory = resolveSubscriptionCategory(dto.category);
    const billingType = normalizeBillingType(dto.billingType, name);
    let minExpected = normalizeOptionalPositiveDecimal(dto.minExpectedAmount);
    let maxExpected = normalizeOptionalPositiveDecimal(dto.maxExpectedAmount);
    if (minExpected && maxExpected && parseFloat(minExpected) > parseFloat(maxExpected)) {
      const tmp = minExpected;
      minExpected = maxExpected;
      maxExpected = tmp;
    }

    const createdSub = await subscriptionRepository.create({
      userId,
      name,
      amount: amountNum.toFixed(2),
      currency: dto.currency || 'MAD',
      billingCycle: dto.billingCycle || 'monthly',
      billingType,
      minExpectedAmount: billingType === 'variable' ? minExpected : null,
      maxExpectedAmount: billingType === 'variable' ? maxExpected : null,
      autoUpdateBaseline: billingType === 'variable' ? Boolean(dto.autoUpdateBaseline) : false,
      category: canonicalCategory,
      walletId,
      nextBillingDate,
      status: dto.status || 'active',
      notes: dto.notes?.trim() || '',
      icon: dto.icon || '📱',
      websiteUrl: dto.websiteUrl?.trim() || '',
    });

    if (dto.recordInitialPayment) {
      let targetWalletId = walletId;
      if (!targetWalletId) {
        const wallets = await walletRepository.findAllByUserId(userId);
        const mainWallet =
          wallets.find((w) => w.type === 'Bank' && w.isMain) ||
          wallets.find((w) => w.type === 'Bank') ||
          wallets[0];
        if (mainWallet) targetWalletId = mainWallet.id;
      }
      if (targetWalletId) {
        const payDateStr = (dto.initialPaymentDate ? new Date(dto.initialPaymentDate) : new Date())
          .toISOString()
          .slice(0, 10);
        await transactionService.createTransaction(userId, {
          amount: amountNum,
          type: 'Expense',
          category: canonicalCategory,
          notes: `Subscription: ${name}`,
          walletId: targetWalletId,
          transaction_date: payDateStr,
        });
      }
    }

    await coreAuditService.reconcileSubscriptionOccurrences(userId, createdSub.id).catch(() => undefined);

    return createdSub;
  }

  async updateSubscription(userId: string, id: string, dto: UpdateSubscriptionDTO) {
    await this.getSubscriptionById(id, userId);

    const updateData: Partial<CreateSubscriptionParams> = {};
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) throw new Error('Subscription name cannot be empty');
      updateData.name = name;
    }

    if (dto.amount !== undefined) {
      const amountNum = Number(dto.amount);
      if (!Number.isFinite(amountNum) || amountNum <= 0) {
        throw new Error('Subscription amount must be greater than zero');
      }
      updateData.amount = amountNum.toFixed(2);
    }

    if (dto.currency !== undefined) updateData.currency = dto.currency;
    if (dto.billingCycle !== undefined) updateData.billingCycle = dto.billingCycle;
    if (dto.billingType !== undefined) {
      updateData.billingType = normalizeBillingType(dto.billingType, dto.name);
      if (updateData.billingType === 'fixed') {
        updateData.minExpectedAmount = null;
        updateData.maxExpectedAmount = null;
        updateData.autoUpdateBaseline = false;
      }
    }
    if (dto.minExpectedAmount !== undefined && updateData.billingType !== 'fixed') {
      updateData.minExpectedAmount = normalizeOptionalPositiveDecimal(dto.minExpectedAmount);
    }
    if (dto.maxExpectedAmount !== undefined && updateData.billingType !== 'fixed') {
      updateData.maxExpectedAmount = normalizeOptionalPositiveDecimal(dto.maxExpectedAmount);
    }
    if (
      updateData.minExpectedAmount &&
      updateData.maxExpectedAmount &&
      parseFloat(updateData.minExpectedAmount) > parseFloat(updateData.maxExpectedAmount)
    ) {
      const tmp = updateData.minExpectedAmount;
      updateData.minExpectedAmount = updateData.maxExpectedAmount;
      updateData.maxExpectedAmount = tmp;
    }
    if (dto.autoUpdateBaseline !== undefined && updateData.billingType !== 'fixed') {
      updateData.autoUpdateBaseline = Boolean(dto.autoUpdateBaseline);
    }
    if (dto.category !== undefined) updateData.category = resolveSubscriptionCategory(dto.category);
    if (dto.status !== undefined) updateData.status = dto.status;
    if (dto.notes !== undefined) updateData.notes = dto.notes;
    if (dto.icon !== undefined) updateData.icon = dto.icon;
    if (dto.websiteUrl !== undefined) updateData.websiteUrl = dto.websiteUrl;

    if (dto.walletId !== undefined) {
      const walletId = dto.walletId?.trim() || null;
      if (walletId) {
        const wallet = await walletRepository.findById(walletId, userId);
        updateData.walletId = wallet ? walletId : null;
      } else {
        updateData.walletId = null;
      }
    }

    if (dto.nextBillingDate !== undefined) {
      updateData.nextBillingDate = dto.nextBillingDate ? new Date(dto.nextBillingDate) : null;
    }

    const updated = await subscriptionRepository.update(id, userId, updateData);
    await coreAuditService.reconcileSubscriptionOccurrences(userId, id).catch(() => undefined);
    return updated;
  }

  async deleteSubscription(userId: string, id: string) {
    await this.getSubscriptionById(id, userId);
    await subscriptionRepository.deleteByIdAndUserId(id, userId);
    await coreAuditService.reconcileSubscriptionOccurrences(userId, id).catch(() => undefined);
    return { success: true };
  }

  async logSubscriptionPayment(
    userId: string,
    id: string,
    overrideWalletId?: string,
    paymentDate?: string,
    overrideAmount?: number,
    updateBaselineAmount?: boolean,
    baselineUpdateMode?: 'keep' | 'exact' | 'rolling_avg'
  ) {
    const sub = await this.getSubscriptionById(id, userId);
    const baselineAmountNum = parseFloat(sub.amount as string) || 0;
    const paidAmount =
      overrideAmount !== undefined && Number.isFinite(Number(overrideAmount)) && Number(overrideAmount) > 0
        ? Number(overrideAmount)
        : baselineAmountNum;
    const hasVariance = Math.abs(paidAmount - baselineAmountNum) >= 0.01;
    const isVariable = normalizeBillingType((sub as any).billingType, sub.name) === 'variable';

    // Determine target wallet
    let walletId = overrideWalletId || sub.walletId;
    if (!walletId) {
      const wallets = await walletRepository.findAllByUserId(userId);
      const mainWallet = wallets.find((w) => w.type === 'Bank' && w.isMain) || wallets.find((w) => w.type === 'Bank') || wallets[0];
      if (!mainWallet) throw new Error('No wallet available to record subscription payment');
      walletId = mainWallet.id;
    }

    // 1. Record the transaction
    const dateToUse = (paymentDate ? new Date(paymentDate) : new Date()).toISOString().slice(0, 10);
    const varianceNote = hasVariance
      ? ` (Variable bill: paid ${paidAmount.toFixed(2)} vs est. ${baselineAmountNum.toFixed(2)})`
      : '';
    const canonicalCategory = resolveSubscriptionCategory(sub.category);
    const createdTx = await transactionService.createTransaction(userId, {
      amount: paidAmount,
      type: 'Expense',
      category: canonicalCategory,
      notes: `Subscription: ${sub.name}${varianceNote}`,
      walletId,
      transaction_date: dateToUse,
    });

    // 2. Roll next billing date forward by 1 cycle (or from paymentDate if planned/overdue)
    let baseDate = sub.nextBillingDate ? new Date(sub.nextBillingDate) : new Date(dateToUse);
    if (isNaN(baseDate.getTime()) || sub.status === 'planned') {
      baseDate = new Date(dateToUse);
    }

    const rolledDate = advanceDateByCycle(baseDate, sub.billingCycle);

    // 3. Calibrate future baseline estimate ('keep' | 'exact' | 'rolling_avg')
    const resolvedMode: 'keep' | 'exact' | 'rolling_avg' =
      baselineUpdateMode ||
      (updateBaselineAmount
        ? 'exact'
        : isVariable && (sub as any).autoUpdateBaseline
        ? 'rolling_avg'
        : 'keep');

    let nextBaselineAmount: string | undefined;
    if (resolvedMode === 'exact' && paidAmount > 0) {
      nextBaselineAmount = paidAmount.toFixed(2);
    } else if (resolvedMode === 'rolling_avg' && paidAmount > 0) {
      const allTxs = await transactionRepository.findAllByUserId(userId);
      const expenseTxs = allTxs.filter((t: any) => t.type === 'Expense');
      const matched = matchSubscriptionTransactions(sub.name, expenseTxs);
      const recentAmounts = matched
        .slice(0, 6)
        .map((t: any) => parseFloat(String(t.amount)) || 0)
        .filter((a) => a > 0);
      const avg =
        recentAmounts.length > 0
          ? recentAmounts.reduce((sum, a) => sum + a, 0) / recentAmounts.length
          : paidAmount;
      nextBaselineAmount = avg.toFixed(2);
    }

    const updatedSub = await subscriptionRepository.update(id, userId, {
      nextBillingDate: rolledDate,
      status: sub.status === 'planned' ? 'active' : sub.status,
      ...(nextBaselineAmount ? { amount: nextBaselineAmount } : {}),
    });

    await coreAuditService
      .reconcileSubscriptionOccurrences(userId, id, {
        settledDate: dateToUse,
        linkedTransactionId: createdTx.id,
        paidAmount,
      })
      .catch(() => undefined);

    return {
      subscription: updatedSub,
      transaction: createdTx,
    };
  }

  async changeSubscriptionPlan(userId: string, id: string, dto: ChangeSubscriptionPlanDTO) {
    const sub = await this.getSubscriptionById(id, userId);

    const newAmountNum = Number(dto.newAmount);
    if (!Number.isFinite(newAmountNum) || newAmountNum <= 0) {
      throw new Error('New plan amount must be greater than zero');
    }

    const oldAmountNum = parseFloat(sub.amount as string) || 0;
    const oldCycle = sub.billingCycle || 'monthly';
    const newCycle = (dto.newBillingCycle || oldCycle).trim().toLowerCase();
    const oldName = sub.name;
    const finalName = dto.newName?.trim() ? dto.newName.trim() : oldName;
    const finalCurrency = dto.newCurrency?.trim() || sub.currency || 'MAD';

    const oldMonthly = getNormalizedMonthlyCost(oldAmountNum, oldCycle);
    const newMonthly = getNormalizedMonthlyCost(newAmountNum, newCycle);
    const oldMonths = getCycleMonths(oldCycle);
    const newMonths = getCycleMonths(newCycle);

    let direction: 'upgrade' | 'downgrade' | 'switch' = 'switch';
    if (newAmountNum > oldAmountNum && newMonths >= oldMonths) {
      direction = 'upgrade';
    } else if (newAmountNum < oldAmountNum && newMonths <= oldMonths) {
      direction = 'downgrade';
    } else if (Math.abs(newMonthly - oldMonthly) >= 0.01) {
      direction = newMonthly > oldMonthly ? 'upgrade' : 'downgrade';
    } else if (Math.abs(newAmountNum - oldAmountNum) >= 0.01) {
      direction = newAmountNum > oldAmountNum ? 'upgrade' : 'downgrade';
    }

    let walletId = dto.walletId !== undefined ? dto.walletId?.trim() || null : sub.walletId || null;
    if (walletId) {
      const wallet = await walletRepository.findById(walletId, userId);
      if (!wallet) walletId = null;
    }

    const effectiveDateObj = dto.effectiveDate ? new Date(dto.effectiveDate) : new Date();
    const effectiveIso = !isNaN(effectiveDateObj.getTime())
      ? effectiveDateObj.toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    let nextBillingDateValue: Date | null = sub.nextBillingDate ? new Date(sub.nextBillingDate) : null;
    if (dto.nextBillingDate !== undefined) {
      nextBillingDateValue = dto.nextBillingDate ? new Date(dto.nextBillingDate) : null;
    } else if (dto.recalculateNextDate !== false) {
      nextBillingDateValue = advanceDateByCycle(new Date(`${effectiveIso}T12:00:00.000Z`), newCycle);
    }

    const paymentMode = dto.paymentMode || 'none';
    let chargedAmount = 0;
    if (paymentMode === 'full') {
      chargedAmount =
        dto.paymentAmount !== undefined && Number(dto.paymentAmount) > 0
          ? Number(dto.paymentAmount)
          : newAmountNum;
    } else if (paymentMode === 'difference') {
      const diffDefault = Math.max(0, newAmountNum - oldAmountNum);
      chargedAmount =
        dto.paymentAmount !== undefined && Number(dto.paymentAmount) > 0
          ? Number(dto.paymentAmount)
          : diffDefault;
    }

    let createdTx: any = null;
    if (chargedAmount > 0) {
      let targetWalletId = walletId;
      if (!targetWalletId) {
        const wallets = await walletRepository.findAllByUserId(userId);
        const mainWallet =
          wallets.find((w) => w.type === 'Bank' && w.isMain) ||
          wallets.find((w) => w.type === 'Bank') ||
          wallets[0];
        if (!mainWallet) throw new Error('No wallet available to record plan payment');
        targetWalletId = mainWallet.id;
      }

      const labelTag = direction === 'downgrade' ? 'Downgrade' : direction === 'upgrade' ? 'Upgrade' : 'Plan Switch';
      const noteText =
        oldName === finalName
          ? `Subscription ${labelTag}: ${finalName} (${oldAmountNum.toFixed(0)} ${oldCycle} → ${newAmountNum.toFixed(0)} ${newCycle})`
          : `Subscription ${labelTag}: ${oldName} → ${finalName} (${newAmountNum.toFixed(0)} ${newCycle})`;

      createdTx = await transactionService.createTransaction(userId, {
        amount: Math.round(chargedAmount * 100) / 100,
        type: 'Expense',
        category: resolveSubscriptionCategory(sub.category),
        notes: noteText,
        walletId: targetWalletId,
        transaction_date: effectiveIso,
      });
    }

    const changeNoteLine = `[${effectiveIso}] Plan ${direction}: ${oldAmountNum.toFixed(0)} ${sub.currency || 'MAD'}/${oldCycle} → ${newAmountNum.toFixed(0)} ${finalCurrency}/${newCycle}`;
    const finalNotes =
      dto.notes !== undefined
        ? dto.notes.trim()
        : sub.notes
        ? `${sub.notes} · ${changeNoteLine}`
        : changeNoteLine;

    const updatedSub = await subscriptionRepository.update(id, userId, {
      name: finalName,
      amount: newAmountNum.toFixed(2),
      currency: finalCurrency,
      billingCycle: newCycle,
      walletId,
      nextBillingDate: nextBillingDateValue,
      status: dto.status || (sub.status === 'planned' && chargedAmount > 0 ? 'active' : sub.status),
      notes: finalNotes,
    });

    await coreAuditService.reconcileSubscriptionOccurrences(userId, id).catch(() => undefined);

    const monthlyDelta = Math.round((newMonthly - oldMonthly) * 100) / 100;
    return {
      subscription: updatedSub,
      transaction: createdTx,
      summary: {
        direction,
        oldName,
        newName: finalName,
        oldAmount: oldAmountNum,
        newAmount: newAmountNum,
        oldBillingCycle: oldCycle,
        newBillingCycle: newCycle,
        oldMonthlyEquivalent: Math.round(oldMonthly * 100) / 100,
        newMonthlyEquivalent: Math.round(newMonthly * 100) / 100,
        monthlyDelta,
        annualizedDelta: Math.round(monthlyDelta * 12 * 100) / 100,
        chargedAmount: Math.round(chargedAmount * 100) / 100,
        nextBillingDate: nextBillingDateValue ? nextBillingDateValue.toISOString() : null,
      },
    };
  }

  async detectSubscriptions(userId: string) {
    const [txs, existingSubs] = await Promise.all([
      transactionRepository.findAllByUserId(userId),
      subscriptionRepository.findAllByUserId(userId),
    ]);

    const existingNames = new Set(existingSubs.map((s) => s.name.toLowerCase().trim()));

    // Keywords to recognize subscription services (mapped directly to canonical TrueSpend budget categories)
    const knownPatterns: Array<{
      name: string;
      category: string;
      icon: string;
      defaultCycle: string;
      defaultBillingType?: 'fixed' | 'variable';
    }> = [
      { name: 'Netflix', category: '📱 Telecom & Subscriptions', icon: '🎬', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Spotify', category: '📱 Telecom & Subscriptions', icon: '🎵', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'YouTube', category: '📱 Telecom & Subscriptions', icon: '▶️', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Apple', category: '📱 Telecom & Subscriptions', icon: '🍏', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'iCloud', category: '📱 Telecom & Subscriptions', icon: '☁️', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Google', category: '📱 Telecom & Subscriptions', icon: '🌐', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Amazon Prime', category: '📱 Telecom & Subscriptions', icon: '📦', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'ChatGPT / OpenAI', category: '📱 Telecom & Subscriptions', icon: '🤖', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Claude / Anthropic', category: '📱 Telecom & Subscriptions', icon: '🧠', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'GitHub', category: '📱 Telecom & Subscriptions', icon: '💻', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Gym / Fitness', category: '🩺 Health & Medical', icon: '💪', defaultCycle: 'every_3_months', defaultBillingType: 'fixed' },
      { name: 'Maroc Telecom', category: '📱 Telecom & Subscriptions', icon: '📶', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Orange', category: '📱 Telecom & Subscriptions', icon: '📱', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Inwi', category: '📱 Telecom & Subscriptions', icon: '📡', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Fiber / Internet', category: '📱 Telecom & Subscriptions', icon: '🌐', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Rent / Loyer', category: '🏢 Housing & Utilities', icon: '🏠', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Lydec / Redal / Amendis / ONEE / Water / Electricity', category: '🏢 Housing & Utilities', icon: '💡', defaultCycle: 'monthly', defaultBillingType: 'variable' },
      { name: 'Fuel / Essence / Afriquia / Shell', category: '🚗 Transportation', icon: '⛽', defaultCycle: 'monthly', defaultBillingType: 'variable' },
      { name: 'Assurance / Insurance', category: '🛡️ Insurance / Annual Costs', icon: '🛡️', defaultCycle: 'every_3_months', defaultBillingType: 'fixed' },
      { name: 'Adobe', category: '📱 Telecom & Subscriptions', icon: '🎨', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Notion', category: '📱 Telecom & Subscriptions', icon: '📝', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Canva', category: '📱 Telecom & Subscriptions', icon: '✨', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
      { name: 'Disney+', category: '📱 Telecom & Subscriptions', icon: '🏰', defaultCycle: 'monthly', defaultBillingType: 'fixed' },
    ];

    const detected: Array<{
      name: string;
      suggestedAmount: number;
      suggestedCycle: string;
      suggestedCategory: string;
      suggestedBillingType: 'fixed' | 'variable';
      suggestedMinAmount: number | null;
      suggestedMaxAmount: number | null;
      frequencyCount: number;
      lastSeenDate: string;
      sampleTransactionNotes?: string;
      confidence: 'high' | 'medium';
      icon: string;
    }> = [];

    // Filter expense transactions
    const expenses = txs.filter((t) => t.type === 'Expense');

    // 1. Scan for known keywords
    for (const pattern of knownPatterns) {
      const displayName =
        pattern.name.startsWith('Lydec')
          ? 'Electricity & Water (Utility)'
          : pattern.name.startsWith('Fuel')
          ? 'Monthly Fuel / Transport'
          : pattern.name;
      if (existingNames.has(displayName.toLowerCase()) || existingNames.has(pattern.name.toLowerCase())) continue;

      const matchedTxs = expenses.filter((t) => {
        const textToSearch = `${t.notes || ''} ${t.category || ''}`.toLowerCase();
        const searchTerms = pattern.name.toLowerCase().split(' / ');
        return searchTerms.some((term) => textToSearch.includes(term.trim()));
      });

      if (matchedTxs.length >= 1) {
        const amounts = matchedTxs.map((t) => parseFloat(t.amount as string) || 0).filter((a) => a > 0);
        if (amounts.length === 0) continue;

        const latestTx = matchedTxs[0];
        const minAmt = Math.min(...amounts);
        const maxAmt = Math.max(...amounts);
        const avgAmt = amounts.reduce((s, a) => s + a, 0) / amounts.length;
        const spreadRatio = avgAmt > 0 ? (maxAmt - minAmt) / avgAmt : 0;
        const inferredVariable =
          pattern.defaultBillingType === 'variable' || (amounts.length >= 2 && spreadRatio > 0.12);
        const suggestedAmount = inferredVariable
          ? avgAmt
          : parseFloat(latestTx.amount as string) || amounts[0];

        // Infer cycle from gap between recent transactions if >= 2 occurrences
        let inferredCycle = pattern.defaultCycle || 'monthly';
        if (matchedTxs.length >= 2 && matchedTxs[0].createdAt && matchedTxs[1].createdAt) {
          const gapDays = Math.abs(
            (new Date(matchedTxs[0].createdAt).getTime() - new Date(matchedTxs[1].createdAt).getTime()) /
              86400000
          );
          if (gapDays >= 75 && gapDays <= 110) inferredCycle = 'every_3_months';
          else if (gapDays >= 50 && gapDays < 75) inferredCycle = 'every_2_months';
          else if (gapDays >= 160 && gapDays <= 210) inferredCycle = 'every_6_months';
          else if (gapDays >= 330) inferredCycle = 'yearly';
        }

        detected.push({
          name: displayName,
          suggestedAmount: Math.round(suggestedAmount * 100) / 100,
          suggestedCycle: inferredCycle,
          suggestedCategory: pattern.category,
          suggestedBillingType: inferredVariable ? 'variable' : 'fixed',
          suggestedMinAmount: inferredVariable ? Math.round(minAmt * 100) / 100 : null,
          suggestedMaxAmount: inferredVariable ? Math.round(maxAmt * 100) / 100 : null,
          frequencyCount: matchedTxs.length,
          lastSeenDate: latestTx.createdAt ? new Date(latestTx.createdAt).toISOString() : new Date().toISOString(),
          sampleTransactionNotes: latestTx.notes || `${displayName} transaction`,
          confidence: matchedTxs.length >= 2 ? 'high' : 'medium',
          icon: pattern.icon,
        });
      }
    }

    // 2. Scan for repeating variable-amount bills by normalized note + category across >= 2 distinct months
    const variableNoteGroups = new Map<string, typeof expenses>();
    for (const tx of expenses) {
      const amt = parseFloat(tx.amount as string) || 0;
      const rawNote = (tx.notes || '').trim();
      if (amt < 25 || rawNote.length < 3 || /^subscription:/i.test(rawNote)) continue;
      const cleanStem = rawNote
        .toLowerCase()
        .replace(/\d+([.,]\d+)?/g, '')
        .replace(/[^a-z\u00c0-\u024f\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleanStem.length < 3) continue;
      const key = `${cleanStem}__${(tx.category || '').toLowerCase()}`;
      if (!variableNoteGroups.has(key)) variableNoteGroups.set(key, []);
      variableNoteGroups.get(key)!.push(tx);
    }

    for (const [, group] of variableNoteGroups.entries()) {
      const distinctMonths = new Set(
        group
          .filter((t) => t.createdAt)
          .map((t) => {
            const d = new Date(t.createdAt!);
            return `${d.getFullYear()}-${d.getMonth()}`;
          })
      );
      if (distinctMonths.size < 2) continue;

      const amounts = group.map((t) => parseFloat(t.amount as string) || 0).filter((a) => a > 0);
      if (amounts.length < 2) continue;
      const minAmt = Math.min(...amounts);
      const maxAmt = Math.max(...amounts);
      const avgAmt = amounts.reduce((s, a) => s + a, 0) / amounts.length;
      const isVariableAmt = avgAmt > 0 && (maxAmt - minAmt) / avgAmt > 0.08;
      if (!isVariableAmt) continue;

      const nameGuess = (group[0].notes || '').trim().slice(0, 35);
      if (
        !existingNames.has(nameGuess.toLowerCase()) &&
        !detected.some((d) => d.name.toLowerCase() === nameGuess.toLowerCase())
      ) {
        detected.push({
          name: nameGuess,
          suggestedAmount: Math.round(avgAmt * 100) / 100,
          suggestedCycle: 'monthly',
          suggestedCategory: resolveSubscriptionCategory(group[0].category),
          suggestedBillingType: 'variable',
          suggestedMinAmount: Math.round(minAmt * 100) / 100,
          suggestedMaxAmount: Math.round(maxAmt * 100) / 100,
          frequencyCount: group.length,
          lastSeenDate: group[0].createdAt ? new Date(group[0].createdAt).toISOString() : new Date().toISOString(),
          sampleTransactionNotes: `Range ${minAmt.toFixed(0)}–${maxAmt.toFixed(0)} MAD across ${distinctMonths.size} months`,
          confidence: distinctMonths.size >= 3 ? 'high' : 'medium',
          icon: '💡',
        });
      }
    }

    // 3. Scan for repeating exact amounts with identical category or notes across different months
    const amountGroups = new Map<string, typeof expenses>();
    for (const tx of expenses) {
      const amt = parseFloat(tx.amount as string) || 0;
      if (amt < 20) continue; // ignore tiny micro charges
      const key = `${amt.toFixed(2)}_${(tx.category || '').toLowerCase()}`;
      if (!amountGroups.has(key)) amountGroups.set(key, []);
      amountGroups.get(key)!.push(tx);
    }

    for (const [key, group] of amountGroups.entries()) {
      if (group.length >= 2) {
        const [amtStr] = key.split('_');
        const amt = parseFloat(amtStr);
        const nameGuess = group[0].notes?.trim() || `${group[0].category || 'Recurring'} Bill`;

        // Check if not already added
        if (
          !existingNames.has(nameGuess.toLowerCase()) &&
          !detected.some((d) => d.name.toLowerCase() === nameGuess.toLowerCase())
        ) {
          detected.push({
            name: nameGuess.slice(0, 35),
            suggestedAmount: amt,
            suggestedCycle: 'monthly',
            suggestedCategory: resolveSubscriptionCategory(group[0].category),
            suggestedBillingType: 'fixed',
            suggestedMinAmount: null,
            suggestedMaxAmount: null,
            frequencyCount: group.length,
            lastSeenDate: group[0].createdAt ? new Date(group[0].createdAt).toISOString() : new Date().toISOString(),
            sampleTransactionNotes: group[0].notes || `${amt} MAD charge`,
            confidence: group.length >= 3 ? 'high' : 'medium',
            icon: '🔄',
          });
        }
      }
    }

    return detected.slice(0, 10); // limit top suggestions
  }
}

export const subscriptionService = new SubscriptionService();
