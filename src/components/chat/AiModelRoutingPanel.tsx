import React, { useEffect, useState } from 'react';
import { Check, Cpu, Layers, Sparkles } from 'lucide-react';
import {
  AVAILABLE_AI_MODELS,
  MODEL_AUTO,
  MODEL_GEMINI_AUTO,
  MODEL_NVIDIA_AUTO,
  type AiProviderCategory,
  formatAiModelShortName,
  getAiProviderCategory,
  getProviderModels,
} from '../../lib/aiModels';
import { cn } from '../../lib/utils';

export interface AiModelRuntimeStatus {
  id: string;
  provider?: 'nvidia' | 'gemini';
  name: string;
  badge: string;
  dailyQuota: number | string;
  rpm: number;
  description: string;
  recommendedFor: string;
  isAvailable: boolean;
  isExhausted: boolean;
  cooldownRemainingSeconds: number;
}

export interface AiProviderRoutingMeta {
  currentAutoPrimary: string;
  currentNvidiaPrimary: string;
  currentGeminiPrimary: string;
  isAutoFallenBack: boolean;
  isNvidiaFallenBack: boolean;
  isGeminiFallenBack: boolean;
  nvidiaConfigured: boolean;
  geminiConfigured: boolean;
  nvidiaWorkingCount: number;
  nvidiaTotalCount: number;
  geminiWorkingCount: number;
  geminiTotalCount: number;
}

export const DEFAULT_AI_PROVIDER_META: AiProviderRoutingMeta = {
  currentAutoPrimary: '',
  currentNvidiaPrimary: '',
  currentGeminiPrimary: '',
  isAutoFallenBack: false,
  isNvidiaFallenBack: false,
  isGeminiFallenBack: false,
  nvidiaConfigured: true,
  geminiConfigured: true,
  nvidiaWorkingCount: 12,
  nvidiaTotalCount: 12,
  geminiWorkingCount: 4,
  geminiTotalCount: 4,
};

interface AiModelRoutingPanelProps {
  selectedModel: string;
  onSelectModel: (modelId: string) => void;
  allowFallback: boolean;
  onToggleFallback: (enabled: boolean) => void;
  modelStatuses: AiModelRuntimeStatus[];
  providerMeta: AiProviderRoutingMeta;
  compact?: boolean;
}

const { autoOption: NVIDIA_AUTO_OPTION, models: NVIDIA_MODELS } = getProviderModels('nvidia');
const { autoOption: GEMINI_AUTO_OPTION, models: GEMINI_MODELS } = getProviderModels('gemini');
const SMART_AUTO_OPTION = AVAILABLE_AI_MODELS.find((m) => m.id === MODEL_AUTO)!;

export const AiModelRoutingPanel: React.FC<AiModelRoutingPanelProps> = ({
  selectedModel,
  onSelectModel,
  allowFallback,
  onToggleFallback,
  modelStatuses,
  providerMeta,
  compact = false,
}) => {
  const [activeTab, setActiveTab] = useState<AiProviderCategory>(() =>
    getAiProviderCategory(selectedModel),
  );

  useEffect(() => {
    setActiveTab(getAiProviderCategory(selectedModel));
  }, [selectedModel]);

  const statusById = new Map(modelStatuses.map((s) => [s.id, s]));

  const nvidiaHealthSummary = !providerMeta.nvidiaConfigured
    ? 'Key not set'
    : `${providerMeta.nvidiaWorkingCount}/${providerMeta.nvidiaTotalCount}`;

  const geminiHealthSummary = !providerMeta.geminiConfigured
    ? 'Key not set'
    : `${providerMeta.geminiWorkingCount}/${providerMeta.geminiTotalCount}`;

  const selectedCategory = getAiProviderCategory(selectedModel);

  const fallbackHelperText =
    selectedCategory === 'nvidia'
      ? 'Stays strictly inside NVIDIA NIM — if a model errors or hits rate limits, automatically fails over to the next working NVIDIA model.'
      : selectedCategory === 'gemini'
        ? 'Stays strictly inside Google Gemini — if a model errors or hits quota limits, automatically answers from the next working Gemini model.'
        : 'Cascades across healthy NVIDIA NIM endpoints and Google Gemini models automatically on errors or rate limits.';

  const renderIndividualModelRow = (
    model: (typeof AVAILABLE_AI_MODELS)[number],
    accent: 'nvidia' | 'gemini',
  ) => {
    const isSelected = selectedModel === model.id;
    const status = statusById.get(model.id);
    const isExhausted = Boolean(status?.isExhausted);
    const isMissingKey = Boolean(status && !status.isAvailable);

    const activeStyles =
      accent === 'nvidia'
        ? 'bg-emerald-50/75 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100'
        : 'bg-indigo-50/75 dark:bg-indigo-950/45 border-indigo-300 dark:border-indigo-800 text-indigo-950 dark:text-indigo-100';

    const checkColor =
      accent === 'nvidia'
        ? 'text-emerald-600 dark:text-emerald-400'
        : 'text-indigo-600 dark:text-indigo-400';

    return (
      <button
        key={model.id}
        type="button"
        onClick={() => onSelectModel(model.id)}
        className={cn(
          'w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors border',
          isSelected
            ? activeStyles
            : 'bg-transparent hover:bg-gray-50 dark:hover:bg-gray-800/80 border-transparent text-gray-700 dark:text-gray-300',
        )}
      >
        <div className="flex items-center justify-between gap-2 mb-0.5">
          <span className="font-semibold flex items-center gap-1.5 min-w-0">
            <span className="truncate">{model.name}</span>
            {isSelected && <Check className={cn('w-3.5 h-3.5 shrink-0', checkColor)} />}
          </span>
          <span
            className={cn(
              'text-[10px] font-mono tabular-nums shrink-0',
              isMissingKey
                ? 'text-gray-400 dark:text-gray-500 font-semibold'
                : isExhausted
                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                  : accent === 'nvidia'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-indigo-600 dark:text-indigo-400',
            )}
          >
            {isMissingKey
              ? 'Env Key Not Set'
              : isExhausted
                ? `Cooldown (${Math.ceil((status?.cooldownRemainingSeconds || 60) / 60)}m)`
                : model.badge}
          </span>
        </div>
        <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-snug">
          {model.description}
        </p>
        <div className="mt-1 flex items-center gap-1.5 text-[10px] font-mono text-gray-500 dark:text-gray-400">
          <span>{model.quotaSummary}</span>
          {!model.quotaSummary.toLowerCase().includes('vision') && (
            <>
              <span aria-hidden="true">·</span>
              <span>{model.supportsVision ? 'Vision + Text' : 'Text Only'}</span>
            </>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-2.5">
      {/* Separated Provider Category Tabs */}
      <div
        role="tablist"
        aria-label="AI Provider Categories"
        className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-gray-100 dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'auto'}
          onClick={() => setActiveTab('auto')}
          className={cn(
            'flex flex-col items-center justify-center rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors',
            activeTab === 'auto'
              ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white border border-gray-200 dark:border-gray-700'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200 border border-transparent',
          )}
        >
          <span className="inline-flex items-center gap-1">
            <Layers className="w-3 h-3 text-gray-500 dark:text-gray-400" />
            Smart Auto
          </span>
          <span className="text-[9px] font-mono tabular-nums text-gray-400 dark:text-gray-500">
            All Providers
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'nvidia'}
          onClick={() => setActiveTab('nvidia')}
          className={cn(
            'flex flex-col items-center justify-center rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors',
            activeTab === 'nvidia'
              ? 'bg-white dark:bg-gray-900 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'text-gray-600 dark:text-gray-400 hover:text-emerald-700 dark:hover:text-emerald-300 border border-transparent',
          )}
        >
          <span className="inline-flex items-center gap-1">
            <Cpu className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
            NVIDIA NIM
          </span>
          <span className="text-[9px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
            {nvidiaHealthSummary}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'gemini'}
          onClick={() => setActiveTab('gemini')}
          className={cn(
            'flex flex-col items-center justify-center rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors',
            activeTab === 'gemini'
              ? 'bg-white dark:bg-gray-900 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
              : 'text-gray-600 dark:text-gray-400 hover:text-indigo-700 dark:hover:text-indigo-300 border border-transparent',
          )}
        >
          <span className="inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
            Google Gemini
          </span>
          <span className="text-[9px] font-mono tabular-nums text-gray-500 dark:text-gray-400">
            {geminiHealthSummary}
          </span>
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'auto' && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onSelectModel(MODEL_AUTO)}
            className={cn(
              'w-full text-left p-3 rounded-lg border transition-colors',
              selectedModel === MODEL_AUTO
                ? 'bg-indigo-50/75 dark:bg-indigo-950/45 border-indigo-300 dark:border-indigo-700'
                : 'bg-gray-50 dark:bg-gray-800/60 border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-700',
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                {SMART_AUTO_OPTION.name}
                {selectedModel === MODEL_AUTO && (
                  <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                )}
              </span>
              <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                {providerMeta.currentAutoPrimary
                  ? `Active: ${formatAiModelShortName(providerMeta.currentAutoPrimary)}`
                  : 'Cross-Provider'}
              </span>
            </div>
            <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-snug">
              {SMART_AUTO_OPTION.description}
            </p>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('nvidia');
                onSelectModel(MODEL_NVIDIA_AUTO);
              }}
              className="text-left p-2.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:border-emerald-300 dark:hover:border-emerald-700 transition-colors"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <span>NVIDIA Auto</span>
                <span className="text-[10px] font-mono tabular-nums text-gray-400">
                  {nvidiaHealthSummary}
                </span>
              </div>
              <p className="mt-0.5 text-[10px] text-gray-500 dark:text-gray-400 leading-snug">
                Failover strictly within working NVIDIA NIM models.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('gemini');
                onSelectModel(MODEL_GEMINI_AUTO);
              }}
              className="text-left p-2.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                <span>Gemini Auto</span>
                <span className="text-[10px] font-mono tabular-nums text-gray-400">
                  {geminiHealthSummary}
                </span>
              </div>
              <p className="mt-0.5 text-[10px] text-gray-500 dark:text-gray-400 leading-snug">
                Auto-answer from the working Google Gemini model.
              </p>
            </button>
          </div>
        </div>
      )}

      {activeTab === 'nvidia' && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onSelectModel(MODEL_NVIDIA_AUTO)}
            className={cn(
              'w-full text-left p-2.5 rounded-lg border transition-colors',
              selectedModel === MODEL_NVIDIA_AUTO
                ? 'bg-emerald-50/80 dark:bg-emerald-950/45 border-emerald-400 dark:border-emerald-700'
                : 'bg-gray-50 dark:bg-gray-800/60 border-gray-200 dark:border-gray-700 hover:border-emerald-300 dark:hover:border-emerald-700',
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <span className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                {NVIDIA_AUTO_OPTION.name}
                {selectedModel === MODEL_NVIDIA_AUTO && (
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
              </span>
              <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 shrink-0">
                {!providerMeta.nvidiaConfigured
                  ? 'API Key Missing'
                  : providerMeta.currentNvidiaPrimary
                    ? `Active: ${formatAiModelShortName(providerMeta.currentNvidiaPrimary)}`
                    : 'NVIDIA Pool'}
              </span>
            </div>
            <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-snug">
              {NVIDIA_AUTO_OPTION.description}
            </p>
          </button>

          <div className="flex items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
            <span>Individual NVIDIA NIM Models ({NVIDIA_MODELS.length})</span>
            <span className="font-mono tabular-nums normal-case">
              {providerMeta.nvidiaConfigured
                ? `${providerMeta.nvidiaWorkingCount} ready`
                : 'NVIDIA_API_KEY not set'}
            </span>
          </div>

          <div
            className={cn(
              'space-y-1 overflow-y-auto pr-1',
              compact ? 'max-h-56' : 'max-h-72',
            )}
          >
            {NVIDIA_MODELS.map((model) => renderIndividualModelRow(model, 'nvidia'))}
          </div>
        </div>
      )}

      {activeTab === 'gemini' && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onSelectModel(MODEL_GEMINI_AUTO)}
            className={cn(
              'w-full text-left p-2.5 rounded-lg border transition-colors',
              selectedModel === MODEL_GEMINI_AUTO
                ? 'bg-indigo-50/80 dark:bg-indigo-950/45 border-indigo-400 dark:border-indigo-700'
                : 'bg-gray-50 dark:bg-gray-800/60 border-gray-200 dark:border-gray-700 hover:border-indigo-300 dark:hover:border-indigo-700',
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <span className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                {GEMINI_AUTO_OPTION.name}
                {selectedModel === MODEL_GEMINI_AUTO && (
                  <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                )}
              </span>
              <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400 shrink-0">
                {!providerMeta.geminiConfigured
                  ? 'API Key Missing'
                  : providerMeta.currentGeminiPrimary
                    ? `Active: ${formatAiModelShortName(providerMeta.currentGeminiPrimary)}`
                    : 'Gemini Pool'}
              </span>
            </div>
            <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-snug">
              {GEMINI_AUTO_OPTION.description}
            </p>
          </button>

          <div className="flex items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
            <span>Individual Google Gemini Models ({GEMINI_MODELS.length})</span>
            <span className="font-mono tabular-nums normal-case">
              {providerMeta.geminiConfigured
                ? `${providerMeta.geminiWorkingCount} ready`
                : 'GEMINI_API_KEY not set'}
            </span>
          </div>

          <div
            className={cn(
              'space-y-1 overflow-y-auto pr-1',
              compact ? 'max-h-56' : 'max-h-72',
            )}
          >
            {GEMINI_MODELS.map((model) => renderIndividualModelRow(model, 'gemini'))}
          </div>
        </div>
      )}

      {/* Provider-Scoped Failover Toggle */}
      <div className="pt-2 border-t border-gray-100 dark:border-gray-800">
        <label className="flex items-start gap-2 cursor-pointer select-none text-[11px] text-gray-700 dark:text-gray-300">
          <input
            type="checkbox"
            checked={allowFallback}
            onChange={(e) => onToggleFallback(e.target.checked)}
            className="mt-0.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5"
          />
          <div>
            <span className="font-semibold block">
              {selectedCategory === 'nvidia'
                ? 'Auto-failover within NVIDIA working models'
                : selectedCategory === 'gemini'
                  ? 'Auto-failover within Gemini working models'
                  : 'Auto-failover on errors & rate limits'}
            </span>
            <span className="text-[10px] text-gray-400 dark:text-gray-500 block leading-tight">
              {fallbackHelperText}
            </span>
          </div>
        </label>
      </div>
    </div>
  );
};
