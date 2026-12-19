import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  RefreshCw,
} from 'lucide-react';
import type {
  HoldingsChartPeriod,
  SpexHoldingStance,
  SpexPortfolioQuantitativeBrief,
  SpexReportActionItem,
  SpexStockReportFocus,
  SpexStockReportMood,
  SpexStockReportResponse,
} from '../../../types';
import { SpexAvatar } from '../../common/SpexAvatar';
import type { SpexAnimationState } from '../../common/SpexSprite';
import {
  MODEL_AUTO,
  MODEL_GEMINI_AUTO,
  MODEL_NVIDIA_AUTO,
  formatAiModelShortName,
  getAiProviderCategory,
} from '../../../lib/aiModels';
import {
  DisplayCurrency,
  emitStocksToast,
  formatDisplay,
  formatSignedDisplay,
  formatSignedPct,
  formatUsd,
  maskIfPrivate,
  signedTextClass,
} from './formatters';
import { StockLogo } from './StockLogo';

interface SpexStockReportPanelProps {
  report: SpexStockReportResponse | null;
  fallbackQuantitative: SpexPortfolioQuantitativeBrief;
  focus: SpexStockReportFocus;
  aiModel: string;
  period: HoldingsChartPeriod;
  isLoading: boolean;
  requestError: string | null;
  isCollapsed: boolean;
  displayCurrency: DisplayCurrency;
  isPrivacyMode: boolean;
  onChangeFocus: (focus: SpexStockReportFocus) => void;
  onChangeAiModel: (modelId: string) => void;
  onToggleCollapse: () => void;
  onRegenerate: (forceRefresh: boolean) => void;
  onFocusHoldingChart: (ticker: string) => void;
  onTriggerAction: (action: SpexReportActionItem) => void;
}

const FOCUS_OPTIONS: { id: SpexStockReportFocus; label: string }[] = [
  { id: 'full', label: 'Full brief' },
  { id: 'risk', label: 'Risk & timing' },
  { id: 'binance', label: 'Binance & fees' },
  { id: 'capital', label: 'P2P & capital' },
];

const AI_ENGINE_OPTIONS: {
  id: string;
  label: string;
  category: 'auto' | 'nvidia' | 'gemini';
  title: string;
}[] = [
  {
    id: MODEL_AUTO,
    label: 'Auto',
    category: 'auto',
    title: 'Smart Auto — NVIDIA NIM with Google Gemini failover',
  },
  {
    id: MODEL_NVIDIA_AUTO,
    label: 'NVIDIA',
    category: 'nvidia',
    title: 'NVIDIA NIM only — automatic failover across working NVIDIA models',
  },
  {
    id: MODEL_GEMINI_AUTO,
    label: 'Gemini',
    category: 'gemini',
    title: 'Google Gemini only — automatic failover across working Gemini models',
  },
];

function moodToSpexState(
  isLoading: boolean,
  hasError: boolean,
  mood?: SpexStockReportMood
): SpexAnimationState {
  if (isLoading) return 'waiting';
  if (hasError) return 'failed';
  switch (mood) {
    case 'bullish':
      return 'jumping';
    case 'cautious':
      return 'look';
    case 'alert':
      return 'failed';
    case 'steady':
    default:
      return 'review';
  }
}

function moodTextClass(mood?: SpexStockReportMood): string {
  switch (mood) {
    case 'bullish':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'cautious':
      return 'text-amber-600 dark:text-amber-400';
    case 'alert':
      return 'text-rose-600 dark:text-rose-400';
    default:
      return 'text-indigo-600 dark:text-indigo-400';
  }
}

function stanceTextClass(stance: SpexHoldingStance): string {
  switch (stance) {
    case 'Strong':
    case 'Take Profit':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'Accumulate Zone':
      return 'text-indigo-600 dark:text-indigo-400';
    case 'Trim Watch':
    case 'Needs Plan':
      return 'text-amber-600 dark:text-amber-400';
    case 'Underwater':
      return 'text-rose-600 dark:text-rose-400';
    default:
      return 'text-slate-700 dark:text-slate-300';
  }
}

function priorityTextClass(priority: SpexReportActionItem['priority']): string {
  if (priority === 'high') return 'text-rose-600 dark:text-rose-400';
  if (priority === 'medium') return 'text-amber-600 dark:text-amber-400';
  return 'text-slate-500 dark:text-slate-400';
}

function actionButtonLabel(target?: SpexReportActionItem['targetView']): string {
  switch (target) {
    case 'inspect':
      return 'Inspect';
    case 'helpers':
      return 'Open helpers';
    case 'capital':
      return 'Open capital';
    case 'history':
      return 'Open history';
    case 'watchlist':
      return 'Open watchlist';
    default:
      return 'Review';
  }
}

function buildMarkdownExport(
  report: SpexStockReportResponse | null,
  q: SpexPortfolioQuantitativeBrief,
  displayCurrency: DisplayCurrency
): string {
  const lines: string[] = [];
  const fmt = (mad: number) => formatDisplay(mad, displayCurrency, q.usdToMad, 2);
  const fmtSigned = (mad: number) => formatSignedDisplay(mad, displayCurrency, q.usdToMad, 2);
  const dateStr = (report?.generatedAt || q.asOf).slice(0, 16).replace('T', ' ');

  const modelLabel = report?.modelUsed ? ` · Model: ${formatAiModelShortName(report.modelUsed)}` : '';
  lines.push(`# TrueSpend — Spex Portfolio Report`);
  lines.push(
    `Generated: ${dateStr} UTC · Window: ${report?.period || '3M'} · Currency: ${displayCurrency}${modelLabel}`
  );
  lines.push('');

  if (report?.aiReport) {
    lines.push(`## ${report.aiReport.headline}`);
    lines.push(`**Verdict:** ${report.aiReport.verdictLabel} (${report.aiReport.mood})`);
    lines.push('');
    for (const para of report.aiReport.executiveSummary) {
      lines.push(para);
      lines.push('');
    }
  }

  lines.push('## Verified Portfolio Snapshot');
  lines.push(`- Live total: ${fmt(q.totalLiveValueMad)}`);
  lines.push(`- Net capital contributed: ${fmt(q.netCapitalContributedMad)}`);
  lines.push(`- Net return: ${fmtSigned(q.netTotalReturnMad)} (${formatSignedPct(q.netTotalReturnPct)})`);
  lines.push(`- P2P FX spread gap: ${fmtSigned(q.p2pFxGapMad)} (${formatSignedPct(q.p2pFxGapPct)})`);
  if (q.tradingPnlExGapMad !== null) {
    lines.push(
      `- Trading P&L ex-funding gap: ${fmtSigned(q.tradingPnlExGapMad)} (${formatSignedPct(q.tradingPnlExGapPct)})`
    );
  }
  lines.push(`- Unrealized P&L: ${fmtSigned(q.unrealizedPnlMad)} · Realized P&L: ${fmtSigned(q.realizedPnlMad)}`);
  lines.push(`- Fees paid: ${formatUsd(q.totalFeesPaidUsd, 2)} (${q.feeDragPctOfCapital.toFixed(2)}% of capital)`);
  lines.push(
    `- Concentration: ${q.concentrationLabel} (Top 1: ${q.top1Ticker || '—'} ${q.top1WeightPct.toFixed(
      1
    )}%, Top 3: ${q.top3WeightPct.toFixed(1)}%, HHI ${q.hhiIndex})`
  );
  lines.push('');

  if (report?.aiReport) {
    if (report.aiReport.strengths.length > 0) {
      lines.push('## Strengths');
      report.aiReport.strengths.forEach((s) => lines.push(`- ${s}`));
      lines.push('');
    }
    if (report.aiReport.risksAndLeaks.length > 0) {
      lines.push('## Risks & Leaks');
      report.aiReport.risksAndLeaks.forEach((r) => lines.push(`- ${r}`));
      lines.push('');
    }
    if (report.aiReport.binanceAndExecutionAudit.length > 0) {
      lines.push('## Binance & Execution Audit');
      report.aiReport.binanceAndExecutionAudit.forEach((b) => lines.push(`- ${b}`));
      lines.push('');
    }
    if (report.aiReport.p2pAndCapitalNote) {
      lines.push('## P2P & Capital Reconciliation');
      lines.push(report.aiReport.p2pAndCapitalNote);
      lines.push('');
    }
    if (report.aiReport.holdingVerdicts.length > 0) {
      lines.push('## Per-Holding Notes');
      for (const hv of report.aiReport.holdingVerdicts) {
        lines.push(`- **${hv.ticker}** (${hv.stance}) — ${hv.entryQuality}. ${hv.summary} Key level: ${hv.keyLevel}.`);
      }
      lines.push('');
    }
    if (report.aiReport.nextActions.length > 0) {
      lines.push('## Next Actions');
      for (const act of report.aiReport.nextActions) {
        lines.push(`- [${act.priority.toUpperCase()}] **${act.title}**: ${act.detail}`);
      }
      lines.push('');
    }
    if (report.aiReport.spexSignOff) {
      lines.push(`> ${report.aiReport.spexSignOff}`);
      lines.push('');
    }
  }

  lines.push(`*${q.dataCoverageNote}*`);
  return lines.join('\n');
}

export const SpexStockReportPanel: React.FC<SpexStockReportPanelProps> = ({
  report,
  fallbackQuantitative,
  focus,
  aiModel,
  period,
  isLoading,
  requestError,
  isCollapsed,
  displayCurrency,
  isPrivacyMode,
  onChangeFocus,
  onChangeAiModel,
  onToggleCollapse,
  onRegenerate,
  onFocusHoldingChart,
  onTriggerAction,
}) => {
  const [copied, setCopied] = useState(false);

  const q = report?.quantitative || fallbackQuantitative;
  const ai = report?.aiReport || null;
  const hasError = Boolean(requestError || (report && report.aiStatus === 'error'));
  const spexState = moodToSpexState(isLoading, hasError, ai?.mood);
  const activeEngineCategory = getAiProviderCategory(aiModel);

  const holdingNameByTicker = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of q.holdings) map.set(h.ticker.toUpperCase(), h.companyName);
    return map;
  }, [q.holdings]);

  const fmt = (mad: number) => maskIfPrivate(formatDisplay(mad, displayCurrency, q.usdToMad, 2), isPrivacyMode);
  const fmtSigned = (mad: number) =>
    maskIfPrivate(formatSignedDisplay(mad, displayCurrency, q.usdToMad, 2), isPrivacyMode);

  const handleCopyMarkdown = async () => {
    try {
      const md = buildMarkdownExport(report, q, displayCurrency);
      await navigator.clipboard.writeText(md);
      setCopied(true);
      emitStocksToast('Spex report copied as Markdown.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      emitStocksToast('Could not copy report to clipboard.', 'error');
    }
  };

  const handleDownloadMarkdown = () => {
    try {
      const md = buildMarkdownExport(report, q, displayCurrency);
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `truespend-spex-report-${new Date().toISOString().slice(0, 10)}.md`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      emitStocksToast('Could not export report file.', 'error');
    }
  };

  const generatedLabel = report?.generatedAt
    ? new Date(report.generatedAt).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const reportPeriod = report?.period || period;
  const periodDrifted = Boolean(report && report.period !== period);
  const subtitleParts: string[] = [];
  if (isLoading) {
    if (activeEngineCategory === 'nvidia') {
      subtitleParts.push('Writing with NVIDIA NIM (working-model failover)…');
    } else if (activeEngineCategory === 'gemini') {
      subtitleParts.push('Writing with Google Gemini (working-model failover)…');
    } else {
      subtitleParts.push('Analyzing holdings, chart levels, and Binance history…');
    }
  } else if (ai?.verdictLabel) {
    subtitleParts.push(ai.verdictLabel);
    if (report?.modelUsed) subtitleParts.push(formatAiModelShortName(report.modelUsed));
    if (generatedLabel) subtitleParts.push(`Updated ${generatedLabel}`);
    if (report?.cached) subtitleParts.push('Cached');
    subtitleParts.push(
      periodDrifted ? `${reportPeriod} report (charts on ${period})` : `${reportPeriod} window`
    );
  } else {
    subtitleParts.push(`${q.holdingsCount} holding${q.holdingsCount === 1 ? '' : 's'} · ${period} window`);
    if (q.binance.connected) subtitleParts.push(`${q.binance.totalTradesCount} Binance fills`);
  }

  const engineButtonClass = (category: 'auto' | 'nvidia' | 'gemini', isActive: boolean) => {
    if (!isActive) {
      return 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200';
    }
    if (category === 'nvidia') {
      return 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300';
    }
    if (category === 'gemini') {
      return 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300';
    }
    return 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100';
  };

  return (
    <section
      aria-label="Spex auto-generated portfolio report"
      className="ts-card rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
    >
      {/* Header Row */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="shrink-0">
              <SpexAvatar size={44} state={spexState} clickable />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                  Spex Portfolio Report
                </h2>
                {ai && !isLoading && (
                  <span className={`text-xs font-medium ${moodTextClass(ai.mood)}`}>
                    {ai.verdictLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {subtitleParts.join(' · ')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onRegenerate(true)}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              {isLoading ? 'Writing…' : 'Regenerate'}
            </button>

            {!isPrivacyMode && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyMarkdown()}
                  title="Copy report as Markdown"
                  aria-label="Copy report as Markdown"
                  className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadMarkdown}
                  title="Download Markdown report"
                  aria-label="Download Markdown report"
                  className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onToggleCollapse}
              aria-expanded={!isCollapsed}
              aria-label={isCollapsed ? 'Expand Spex report' : 'Collapse Spex report'}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {isCollapsed ? (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  Read report
                </>
              ) : (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  Collapse
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
              AI Engine
            </span>
            <div
              role="group"
              aria-label="Report AI engine"
              data-testid="spex-report-provider-switcher"
              className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs shrink-0"
            >
              {AI_ENGINE_OPTIONS.map((eng) => {
                const isActive = activeEngineCategory === eng.category;
                return (
                  <button
                    key={eng.id}
                    type="button"
                    title={eng.title}
                    aria-pressed={isActive}
                    disabled={isLoading && isActive}
                    onClick={() => onChangeAiModel(eng.id)}
                    className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-70 ${engineButtonClass(
                      eng.category,
                      isActive
                    )}`}
                  >
                    {eng.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-xs overflow-x-auto max-w-full">
            {FOCUS_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeFocus(opt.id)}
                disabled={isLoading}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                  focus === opt.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Collapsed Executive Preview */}
      {isCollapsed && !isLoading && (ai || hasError) && (
        <div className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
          {ai ? (
            <>
              <p className="truncate font-medium text-slate-800 dark:text-slate-200">{ai.headline}</p>
              <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                {q.breadth.aboveCost}/{q.holdingsCount} above cost · {ai.nextActions.length} actions
              </span>
            </>
          ) : (
            <p className="truncate text-amber-700 dark:text-amber-300">
              {requestError || report?.aiError || 'Spex narrative unavailable — click Read report for verified numbers.'}
            </p>
          )}
        </div>
      )}

      {/* Always-Accurate Quantitative Ledger Strip */}
      {!isCollapsed && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-x-4 gap-y-2.5 px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/35 text-xs tabular-nums">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Live total</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {fmt(q.totalLiveValueMad)}
              </div>
              <div className={`text-[11px] ${signedTextClass(q.netTotalReturnMad)}`}>
                {formatSignedPct(q.netTotalReturnPct)} net
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Net capital</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {fmt(q.netCapitalContributedMad)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Cash {q.investableCashPct.toFixed(0)}%
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">P2P FX gap</div>
              <div
                className={`font-semibold ${
                  Math.abs(q.p2pFxGapMad) > 0.5
                    ? signedTextClass(q.p2pFxGapMad)
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {Math.abs(q.p2pFxGapMad) > 0.05 ? fmtSigned(q.p2pFxGapMad) : '—'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {q.p2pFxGapPct !== 0 ? `${formatSignedPct(q.p2pFxGapPct)} spread` : 'No receipt gap'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Trading ex-gap</div>
              <div
                className={`font-semibold ${
                  q.tradingPnlExGapMad !== null
                    ? signedTextClass(q.tradingPnlExGapMad)
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {q.tradingPnlExGapMad !== null ? fmtSigned(q.tradingPnlExGapMad) : fmtSigned(q.unrealizedPnlMad)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {q.tradingPnlExGapPct !== null ? formatSignedPct(q.tradingPnlExGapPct) : 'Unrealized'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Fees paid</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {maskIfPrivate(formatUsd(q.totalFeesPaidUsd, 2), isPrivacyMode)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {q.feeDragPctOfCapital.toFixed(2)}% drag
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Concentration</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {q.concentrationLabel}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {q.top1Ticker ? `${q.top1Ticker} ${q.top1WeightPct.toFixed(0)}%` : '—'} · HHI {q.hhiIndex}
              </div>
            </div>
            <div className="col-span-2 sm:col-span-2 xl:col-span-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Breadth</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {q.breadth.aboveCost} up · {q.breadth.belowCost} down
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {q.breadth.aboveSma50} &gt;SMA50 · {q.breadth.missingPlan} no plan
              </div>
            </div>
          </div>

          {/* Narrative Body */}
          <div className="p-4 sm:p-5 space-y-5">
            {isLoading && (
              <div className="space-y-3 animate-pulse" aria-busy="true" aria-label="Generating Spex report">
                <div className="h-5 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="space-y-2 max-w-3xl">
                  <div className="h-3.5 w-full rounded bg-slate-100 dark:bg-slate-800/80" />
                  <div className="h-3.5 w-11/12 rounded bg-slate-100 dark:bg-slate-800/80" />
                  <div className="h-3.5 w-4/5 rounded bg-slate-100 dark:bg-slate-800/80" />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <div className="h-24 rounded-lg bg-slate-100 dark:bg-slate-800/60" />
                  <div className="h-24 rounded-lg bg-slate-100 dark:bg-slate-800/60" />
                </div>
              </div>
            )}

            {!isLoading && (requestError || (report && report.aiStatus !== 'ready')) && (
              <div className="flex flex-col gap-3 py-3 px-3.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 text-xs text-amber-900 dark:text-amber-200">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span className="leading-relaxed">
                    {requestError ||
                      report?.aiError ||
                      'Spex AI narrative is temporarily unavailable. Your verified figures are shown above.'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label="Switch report AI engine"
                    data-testid="spex-report-error-provider-switcher"
                    className="inline-flex rounded-lg border border-amber-300/80 dark:border-amber-800/70 bg-white/80 dark:bg-slate-950/70 p-0.5 text-xs shrink-0"
                  >
                    {AI_ENGINE_OPTIONS.map((eng) => {
                      const isActive = activeEngineCategory === eng.category;
                      return (
                        <button
                          key={eng.id}
                          type="button"
                          title={eng.title}
                          aria-pressed={isActive}
                          onClick={() => onChangeAiModel(eng.id)}
                          className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${engineButtonClass(
                            eng.category,
                            isActive
                          )}`}
                        >
                          {eng.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => onRegenerate(true)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-medium whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                </div>
              </div>
            )}

            {!isLoading && ai && (
              <>
                {/* Executive Summary */}
                <div className="space-y-2.5 max-w-[78ch]">
                  <h3 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    {ai.headline}
                  </h3>
                  {ai.executiveSummary.map((para, idx) => (
                    <p
                      key={idx}
                      className="text-sm leading-relaxed text-slate-700 dark:text-slate-300"
                    >
                      {para}
                    </p>
                  ))}
                </div>

                {/* Strengths vs Risks & Leaks */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <h4 className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-2">
                      What is working
                    </h4>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {ai.strengths.map((item, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="mt-2 h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-rose-700 dark:text-rose-400 mb-2">
                      Risks &amp; leaks to watch
                    </h4>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {ai.risksAndLeaks.map((item, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="mt-2 h-1.5 w-1.5 rounded-full bg-rose-500 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Binance Audit & P2P / Capital Note */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                      Binance &amp; execution audit
                    </h4>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {ai.binanceAndExecutionAudit.map((item, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="mt-2 h-1.5 w-1.5 rounded-full bg-indigo-500 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    {q.binance.feedWarnings.length > 0 && (
                      <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                        Feed notes: {q.binance.feedWarnings.join(' · ')}
                      </p>
                    )}
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                      P2P spread &amp; capital flow
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {ai.p2pAndCapitalNote}
                    </p>
                    {q.binance.connected && (
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        Wallets: Spot {maskIfPrivate(formatUsd(q.binance.spotUsd), isPrivacyMode)} ·
                        Funding {maskIfPrivate(formatUsd(q.binance.fundingUsd), isPrivacyMode)} · Earn{' '}
                        {maskIfPrivate(formatUsd(q.binance.earnUsd), isPrivacyMode)} · Open orders{' '}
                        {q.binance.openOrdersCount}
                      </p>
                    )}
                  </div>
                </div>

                {/* Per-Holding Spex Callouts */}
                {ai.holdingVerdicts.length > 0 && (
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2.5">
                      Holding-by-holding read ({ai.holdingVerdicts.length})
                    </h4>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {ai.holdingVerdicts.map((hv) => (
                        <button
                          key={hv.ticker}
                          type="button"
                          onClick={() => onFocusHoldingChart(hv.ticker)}
                          className="w-full text-left py-2.5 flex flex-col lg:flex-row lg:items-start gap-2 lg:gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 -mx-2 rounded-lg transition-colors"
                        >
                          <div className="flex items-center gap-2.5 lg:w-52 shrink-0 min-w-0">
                            <StockLogo
                              symbol={hv.ticker}
                              companyName={holdingNameByTicker.get(hv.ticker.toUpperCase())}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {holdingNameByTicker.get(hv.ticker.toUpperCase()) || hv.ticker}{' '}
                                <span className="font-normal text-slate-400">{hv.ticker}</span>
                              </div>
                              <div className={`text-[11px] font-medium ${stanceTextClass(hv.stance)}`}>
                                {hv.stance}
                              </div>
                            </div>
                          </div>
                          <div className="flex-1 min-w-0 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                            <p>{hv.summary}</p>
                            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              Entry: {hv.entryQuality} · Key level: {hv.keyLevel}
                              {hv.riskFlag ? (
                                <span className="text-amber-600 dark:text-amber-400">
                                  {' '}
                                  · {hv.riskFlag}
                                </span>
                              ) : null}
                            </p>
                          </div>
                          <span className="hidden lg:inline-flex items-center text-[11px] font-medium text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5">
                            Chart
                            <ArrowRight className="h-3 w-3 ml-0.5" />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Next Actions Checklist */}
                {ai.nextActions.length > 0 && (
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                      Suggested next checks
                    </h4>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {ai.nextActions.map((act, i) => (
                        <div
                          key={`${act.title}-${i}`}
                          className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              <span className={`font-semibold mr-1.5 ${priorityTextClass(act.priority)}`}>
                                {act.priority === 'high'
                                  ? 'High'
                                  : act.priority === 'medium'
                                  ? 'Medium'
                                  : 'Low'}
                              </span>
                              {act.title}
                              {act.ticker ? (
                                <span className="text-slate-400 dark:text-slate-500 font-normal">
                                  {' '}
                                  · {act.ticker}
                                </span>
                              ) : null}
                            </div>
                            <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                              {act.detail}
                            </p>
                          </div>
                          {act.targetView && (
                            <button
                              type="button"
                              onClick={() => onTriggerAction(act)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 self-start sm:self-center"
                            >
                              {actionButtonLabel(act.targetView)}
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {ai.spexSignOff && (
                  <p className="text-xs italic text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                    — {ai.spexSignOff}
                  </p>
                )}
              </>
            )}

            {/* Honest Data Coverage Footer */}
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
              {q.dataCoverageNote}
            </p>
          </div>
        </>
      )}
    </section>
  );
};
