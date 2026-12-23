import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  Check,
  CheckCircle2,
  Edit3,
  EyeOff,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
} from 'lucide-react';
import { Card, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { StatusBadge } from '../ui/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import {
  evaluateSafeRuleReplay,
  extractLearnedFinancialPatterns,
  mergePatternOverrides,
  previewRuleDryRun,
  type DryRunRuleDraft,
  type PatternOverrideMap,
  type RuleMatchField,
  type RuleMatchOperator,
  type RuleSafetyClass,
} from '../../features/intelligence/domain/financialMemoryAndRules';
import type {
  FinancialRuleLogItem,
  Payroll,
  Subscription,
  Transaction,
  Wallet,
} from '../../types';

interface FinancialMemoryAndRulesPanelProps {
  transactions: Transaction[];
  payrolls: Payroll[];
  subscriptions: Subscription[];
  wallets: Wallet[];
  ruleLogs?: FinancialRuleLogItem[];
  onReplayRuleLog?: (log: FinancialRuleLogItem, replayKey: string) => void;
}

const MEMORY_OVERRIDE_PREFIX = 'truespend_financial_memory_overrides_v1_';

function readMemoryOverrides(userScope: string): PatternOverrideMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${MEMORY_OVERRIDE_PREFIX}${userScope}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeMemoryOverrides(userScope: string, overrides: PatternOverrideMap): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${MEMORY_OVERRIDE_PREFIX}${userScope}`, JSON.stringify(overrides));
  } catch {}
}

export const FinancialMemoryAndRulesPanel: React.FC<FinancialMemoryAndRulesPanelProps> = ({
  transactions,
  payrolls,
  subscriptions,
  wallets,
  ruleLogs = [],
  onReplayRuleLog,
}) => {
  const { user } = useAuth();
  const userScope = user?.id || 'default';

  // Phase 9.3 — Financial Memory & Learned Patterns
  const [overrides, setOverrides] = useState<PatternOverrideMap>(() =>
    readMemoryOverrides(userScope)
  );
  const [editingPatternId, setEditingPatternId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');

  useEffect(() => {
    setOverrides(readMemoryOverrides(userScope));
  }, [userScope]);

  const rawPatterns = useMemo(
    () =>
      extractLearnedFinancialPatterns({
        transactions,
        payrolls,
        subscriptions,
        wallets,
      }),
    [transactions, payrolls, subscriptions, wallets]
  );

  const patterns = useMemo(
    () => mergePatternOverrides(rawPatterns, overrides),
    [rawPatterns, overrides]
  );

  const updatePatternOverride = (
    patternId: string,
    patch: Partial<{ status: 'inferred' | 'confirmed' | 'disabled'; customValueLabel: string }>
  ) => {
    const prev = overrides[patternId];
    const next: PatternOverrideMap = {
      ...overrides,
      [patternId]: {
        ...prev,
        ...patch,
        updatedAt: new Date().toISOString(),
      },
    };
    setOverrides(next);
    writeMemoryOverrides(userScope, next);
  };

  // Phase 9.5 — Automation Rule Dry-Run Preview & Safe Replay
  const [ruleDraft, setRuleDraft] = useState<DryRunRuleDraft>({
    name: 'High-ticket Dining Alert',
    field: 'category',
    operator: 'contains',
    value: 'Food',
    actionLabel: 'Notify me before cycle budget exceeds 85%',
    safetyClass: 'notification_only',
    maxExecutionsPerCycle: 5,
    isPaused: false,
  });
  const [hasRunPreview, setHasRunPreview] = useState(false);
  const [replayNotice, setReplayNotice] = useState<string | null>(null);

  const dryRunResult = useMemo(
    () => previewRuleDryRun(ruleDraft, transactions, wallets),
    [ruleDraft, transactions, wallets]
  );

  const failedLogs = useMemo(
    () =>
      (ruleLogs || []).filter((l) => {
        const st = String(l.outcomeStatus || '').toLowerCase();
        return st === 'failed' || st === 'error' || st === 'skipped';
      }),
    [ruleLogs]
  );

  const handleSafeReplay = (log: FinancialRuleLogItem) => {
    const evalResult = evaluateSafeRuleReplay(
      {
        id: log.id,
        ruleId: log.ruleId,
        status: log.outcomeStatus,
        idempotencyKey: log.idempotencyKey || null,
        message: log.proposedResultSummary || log.triggerEventSummary,
      },
      (ruleLogs || []).map((l) => ({
        id: l.id,
        ruleId: l.ruleId,
        status: l.outcomeStatus,
        idempotencyKey: l.idempotencyKey || null,
        message: l.proposedResultSummary || l.triggerEventSummary,
      }))
    );

    if (!evalResult.canReplay) {
      setReplayNotice(`Blocked replay: ${evalResult.reason}`);
      return;
    }

    onReplayRuleLog?.(log, evalResult.replayIdempotencyKey);
    setReplayNotice(
      `Prepared idempotent replay (${evalResult.replayIdempotencyKey.slice(0, 24)}…) — ${evalResult.reason}`
    );
  };

  const disabledCount = patterns.filter((p) => p.status === 'disabled').length;

  return (
    <div className="space-y-6 mt-6">
      {/* ═══════════════════════════════════════════════════════════════════
          PHASE 9.3 — FINANCIAL MEMORY & LEARNED PATTERNS
          ═══════════════════════════════════════════════════════════════════ */}
      <Card>
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-gray-100 dark:border-gray-800">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                <Brain className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  Financial Memory &amp; Learned Patterns
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Transparent habits inferred from your ledger. Confirm, edit, or disable any pattern at any time.
                </p>
              </div>
            </div>

            {Object.keys(overrides).length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setOverrides({});
                  writeMemoryOverrides(userScope, {});
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-indigo-600 dark:text-gray-400 dark:hover:text-indigo-300 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset overrides ({disabledCount} disabled)
              </button>
            )}
          </div>

          {patterns.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 dark:border-gray-800 p-5 text-center">
              <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
                No learned patterns yet.
              </p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
                As you log transactions, confirm payrolls, and track recurring bills, TrueSpend surfaces inspectable patterns here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {patterns.map((pattern) => {
                const isEditingThis = editingPatternId === pattern.id;
                const isDisabled = pattern.status === 'disabled';

                return (
                  <div
                    key={pattern.id}
                    className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 transition-colors ${
                      isDisabled
                        ? 'border-gray-200/70 dark:border-gray-800/70 bg-gray-100/50 dark:bg-gray-950/30 opacity-65'
                        : 'border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-xs font-bold text-gray-900 dark:text-white">
                          {pattern.title}
                        </h4>
                        <StatusBadge
                          status={
                            pattern.status === 'confirmed'
                              ? 'positive'
                              : pattern.status === 'disabled'
                              ? 'neutral'
                              : 'info'
                          }
                        >
                          {pattern.status === 'confirmed'
                            ? 'Confirmed'
                            : pattern.status === 'disabled'
                            ? 'Disabled'
                            : 'Inferred'}
                        </StatusBadge>
                      </div>

                      {isEditingThis ? (
                        <div className="flex items-center gap-1.5">
                          <Input
                            value={editingValue}
                            onChange={(e) => setEditingValue(e.target.value)}
                            className="h-8 text-xs"
                            aria-label={`Edit value for ${pattern.title}`}
                          />
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              updatePatternOverride(pattern.id, {
                                customValueLabel: editingValue,
                                status: 'confirmed',
                              });
                              setEditingPatternId(null);
                            }}
                          >
                            Save
                          </Button>
                        </div>
                      ) : (
                        <p className="text-sm font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-300">
                          {pattern.valueLabel}
                        </p>
                      )}

                      <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
                        {pattern.summary}
                      </p>
                      <p className="text-[10px] text-gray-500 dark:text-gray-400">
                        Source: {pattern.provenance} · Confidence: {pattern.confidence}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-gray-200/70 dark:border-gray-800">
                      {pattern.status !== 'confirmed' && (
                        <button
                          type="button"
                          onClick={() =>
                            updatePatternOverride(pattern.id, { status: 'confirmed' })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
                        >
                          <Check className="h-3 w-3" />
                          Confirm
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPatternId(pattern.id);
                          setEditingValue(pattern.valueLabel);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-700 dark:text-gray-300 text-[11px] font-medium hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updatePatternOverride(pattern.id, {
                            status: isDisabled ? 'inferred' : 'disabled',
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-400 text-[11px] font-medium hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <EyeOff className="h-3 w-3" />
                        {isDisabled ? 'Re-enable' : 'Disable'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ═══════════════════════════════════════════════════════════════════
          PHASE 9.5 — AUTOMATION RULE DRY-RUN PREVIEW & SAFE REPLAY
          ═══════════════════════════════════════════════════════════════════ */}
      <Card>
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-gray-100 dark:border-gray-800">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-amber-50 dark:bg-amber-950/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <Sliders className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                  Automation Rule Dry-Run Sandbox &amp; Safe Replay
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Simulate IF/THEN rules against historical transactions before activation. Money-mutating rules always require explicit approval.
                </p>
              </div>
            </div>

            <StatusBadge
              status={ruleDraft.safetyClass === 'money_mutating' ? 'warning' : 'positive'}
              showDot
            >
              {ruleDraft.safetyClass === 'money_mutating'
                ? 'Money-Mutating (Approval Required)'
                : 'Notification-Only (Read-Only)'}
            </StatusBadge>
          </div>

          {/* Rule Condition & Safety Class Builder */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-300 mb-1">
                Rule Name
              </label>
              <Input
                value={ruleDraft.name}
                onChange={(e) => setRuleDraft({ ...ruleDraft, name: e.target.value })}
                placeholder="Rule label"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-300 mb-1">
                IF Field
              </label>
              <Select
                value={ruleDraft.field}
                onChange={(e) =>
                  setRuleDraft({ ...ruleDraft, field: e.target.value as RuleMatchField })
                }
              >
                <option value="merchant">Merchant / Notes</option>
                <option value="category">Category</option>
                <option value="amount">Amount (MAD)</option>
                <option value="wallet">Wallet Name</option>
                <option value="type">Transaction Type</option>
              </Select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-300 mb-1">
                Operator
              </label>
              <Select
                value={ruleDraft.operator}
                onChange={(e) =>
                  setRuleDraft({
                    ...ruleDraft,
                    operator: e.target.value as RuleMatchOperator,
                  })
                }
              >
                {ruleDraft.field === 'amount' ? (
                  <>
                    <option value="gt">Greater than (&gt;)</option>
                    <option value="lt">Less than (&lt;)</option>
                    <option value="equals">Equals (=)</option>
                  </>
                ) : (
                  <>
                    <option value="contains">Contains</option>
                    <option value="equals">Equals</option>
                  </>
                )}
              </Select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-300 mb-1">
                Match Value
              </label>
              <Input
                value={ruleDraft.value}
                onChange={(e) => setRuleDraft({ ...ruleDraft, value: e.target.value })}
                placeholder={ruleDraft.field === 'amount' ? 'e.g. 300' : 'e.g. Food or Marjane'}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-300 mb-1">
                Safety Tier
              </label>
              <Select
                value={ruleDraft.safetyClass}
                onChange={(e) =>
                  setRuleDraft({
                    ...ruleDraft,
                    safetyClass: e.target.value as RuleSafetyClass,
                  })
                }
              >
                <option value="notification_only">Notification-Only (No Balance Changes)</option>
                <option value="money_mutating">Money-Mutating (Requires Explicit Approval)</option>
              </Select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 dark:text-gray-300 mb-1">
                Max Executions / Cycle Cap
              </label>
              <Input
                type="number"
                min={1}
                max={50}
                value={ruleDraft.maxExecutionsPerCycle}
                onChange={(e) =>
                  setRuleDraft({
                    ...ruleDraft,
                    maxExecutionsPerCycle: Math.max(1, Number.parseInt(e.target.value || '5', 10)),
                  })
                }
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => setHasRunPreview(true)}
                className="w-full inline-flex items-center justify-center gap-1.5"
              >
                <Play className="h-3.5 w-3.5" />
                Run Historical Dry-Run
              </Button>
            </div>
          </div>

          {/* Dry-Run Preview Results */}
          <div className="rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/70 dark:bg-gray-950/40 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {dryRunResult.requiresExplicitApproval ? (
                  <ShieldAlert className="h-4 w-4 text-amber-500 shrink-0" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
                )}
                <span className="text-xs font-bold text-gray-900 dark:text-white">
                  {dryRunResult.auditPreview}
                </span>
              </div>
              {hasRunPreview && (
                <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                  Simulated · 0 Ledger Mutations
                </span>
              )}
            </div>

            <p className="text-[11px] text-gray-600 dark:text-gray-300">
              {dryRunResult.safetyNote}
            </p>

            {dryRunResult.sampleMatches.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-800 text-gray-500 dark:text-gray-400">
                      <th className="py-1.5 pr-2 font-semibold">Date</th>
                      <th className="py-1.5 pr-2 font-semibold">Merchant / Note</th>
                      <th className="py-1.5 pr-2 font-semibold">Category</th>
                      <th className="py-1.5 pr-2 font-semibold text-right">Amount</th>
                      <th className="py-1.5 font-semibold">Simulated Effect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80">
                    {dryRunResult.sampleMatches.map((m) => (
                      <tr key={m.txId} className="text-gray-700 dark:text-gray-300">
                        <td className="py-1.5 pr-2 font-mono">{m.date}</td>
                        <td className="py-1.5 pr-2 truncate max-w-[160px]">{m.merchant}</td>
                        <td className="py-1.5 pr-2 truncate max-w-[120px]">{m.category}</td>
                        <td className="py-1.5 pr-2 font-mono tabular-nums text-right font-semibold">
                          {m.amountMad.toFixed(0)} MAD
                        </td>
                        <td className="py-1.5 text-indigo-700 dark:text-indigo-300 truncate max-w-[200px]">
                          {m.proposedEffect}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                No historical transactions match this condition. Adjust the field or match value to preview matches.
              </p>
            )}
          </div>

          {/* Safe Idempotent Replay of Failed Rule Runs */}
          {failedLogs.length > 0 && (
            <div className="pt-2 border-t border-gray-100 dark:border-gray-800 space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Failed / Skipped Runs Eligible for Safe Replay ({failedLogs.length})
                </h4>
              </div>
              {replayNotice && (
                <div className="rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 px-3 py-2 text-xs text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{replayNotice}</span>
                </div>
              )}
              <div className="space-y-1.5">
                {failedLogs.slice(0, 4).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 dark:border-gray-800 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900 dark:text-white truncate">
                        {log.proposedResultSummary || log.triggerEventSummary || `Rule ${log.ruleId}`}
                      </p>
                      <p className="text-[10px] text-gray-500 dark:text-gray-400">
                        Status: {log.outcomeStatus} · {String(log.createdAt || '').slice(0, 16)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSafeReplay(log)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold hover:bg-indigo-100 cursor-pointer shrink-0"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Safe Replay
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
