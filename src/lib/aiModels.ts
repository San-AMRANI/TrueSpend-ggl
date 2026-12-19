export const SELECTED_AI_MODEL_STORAGE_KEY = 'truespend_selected_model';
export const AI_MODEL_CHANGED_EVENT = 'truespend:aiModelChanged';

export const MODEL_AUTO = 'auto';
export const MODEL_NVIDIA_AUTO = 'nvidia:auto';
export const MODEL_GEMINI_AUTO = 'gemini:auto';
export const MODEL_NVIDIA_NEMOTRON_ULTRA = 'nvidia/nemotron-3-ultra-550b-a55b';

export type AiProviderCategory = 'auto' | 'nvidia' | 'gemini';
export type AiProviderScope = 'all' | 'nvidia' | 'gemini';

export interface AiModelOption {
  id: string;
  provider: AiProviderCategory;
  isCategoryAuto?: boolean;
  name: string;
  shortName: string;
  badge: string;
  quotaSummary: string;
  supportsVision?: boolean;
  description: string;
}

export const AVAILABLE_AI_MODELS: AiModelOption[] = [
  {
    id: MODEL_AUTO,
    provider: 'auto',
    isCategoryAuto: true,
    name: 'Smart Auto (All Providers)',
    shortName: 'Smart Auto',
    badge: 'All Providers',
    quotaSummary: '12 NVIDIA NIM + 4 Gemini failover',
    supportsVision: true,
    description:
      'Prioritizes healthy NVIDIA NIM free endpoints and cascades seamlessly to Google Gemini whenever a provider is busy or unavailable.',
  },
  {
    id: MODEL_NVIDIA_AUTO,
    provider: 'nvidia',
    isCategoryAuto: true,
    name: 'NVIDIA Auto (Working Model Failover)',
    shortName: 'NVIDIA Auto',
    badge: 'Auto Failover',
    quotaSummary: '12 NVIDIA NIM Free · NVIDIA-Only Pool',
    supportsVision: true,
    description:
      'Automatically routes to the best working NVIDIA NIM model and fails over strictly across NVIDIA models (VLMs for images, full pool for text).',
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b',
    provider: 'nvidia',
    name: 'NVIDIA Nemotron 3 Ultra (550B)',
    shortName: 'Nemotron 3 Ultra',
    badge: '550B MoE',
    quotaSummary: '1M Context · NVIDIA Free',
    supportsVision: false,
    description:
      'Frontier 550B MoE (55B active) model with 1M context via NVIDIA NIM for deep telemetry & wealth math.',
  },
  {
    id: 'mistralai/mistral-large-4-1t-a52b',
    provider: 'nvidia',
    name: 'Mistral Large 4 (1T MoE)',
    shortName: 'Mistral Large 4',
    badge: '1T VLM',
    quotaSummary: '1M Context · Vision + Text',
    supportsVision: true,
    description:
      'Mistral flagship 1T total / 52B active MoE multimodal model for deep reasoning & receipt vision.',
  },
  {
    id: 'moonshotai/kimi-k3.1-pro',
    provider: 'nvidia',
    name: 'Moonshot Kimi K3.1 Pro',
    shortName: 'Kimi K3.1 Pro',
    badge: '1M VLM',
    quotaSummary: '1M Context · Vision + Text',
    supportsVision: true,
    description:
      'Moonshot flagship 1M-context VLM built for long-ledger audits, investment forensics & receipt scanning.',
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    provider: 'nvidia',
    name: 'NVIDIA Nemotron 3.5 Super VL (120B)',
    shortName: 'Nemotron 3.5 Super VL',
    badge: '120B VLM',
    quotaSummary: '256K Context · Vision + Text',
    supportsVision: true,
    description:
      'NVIDIA 120B (12B active) multimodal vision-language reasoning engine hosted free on NIM.',
  },
  {
    id: 'stepfun-ai/step-5-preview',
    provider: 'nvidia',
    name: 'StepFun Step 5 Preview (600B)',
    shortName: 'Step 5 Preview',
    badge: '600B VLM',
    quotaSummary: '1M Context · Vision + Text',
    supportsVision: true,
    description:
      'StepFun 600B sparse-attention multimodal MoE model with 1M token context.',
  },
  {
    id: 'z-ai/glm-5.3-flash',
    provider: 'nvidia',
    name: 'Z.AI GLM 5.3 Flash (320B)',
    shortName: 'GLM 5.3 Flash',
    badge: '320B Flash',
    quotaSummary: '128K Context · NVIDIA Free',
    supportsVision: false,
    description:
      'Fast 320B (18B active) flash model optimized for quick agentic actions and budget checks.',
  },
  {
    id: 'minimaxai/minimax-m3.1-flash',
    provider: 'nvidia',
    name: 'MiniMax M3.1 Flash',
    shortName: 'MiniMax M3.1 Flash',
    badge: 'Flash VLM',
    quotaSummary: '256K Context · Vision + Text',
    supportsVision: true,
    description:
      'High-speed multimodal MoE model tuned for snappy daily chat and JSON action proposals.',
  },
  {
    id: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    provider: 'nvidia',
    name: 'NVIDIA Nemotron 3.5 Lightning (30B)',
    shortName: 'Nemotron 3.5 Lightning',
    badge: 'Fast 30B',
    quotaSummary: '128K Context · NVIDIA Free',
    supportsVision: false,
    description:
      'Fast 30B (3B active) reasoning engine for low-latency budgets and spending pace queries.',
  },
  {
    id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    provider: 'nvidia',
    name: 'NVIDIA Nemotron 3 Nano Omni (30B)',
    shortName: 'Nemotron 3 Omni',
    badge: '30B Omni',
    quotaSummary: '256K Context · Vision + Text',
    supportsVision: true,
    description:
      'Hybrid Mamba2-Transformer 30B omnimodal reasoning model with image & text support.',
  },
  {
    id: 'thinkingmachines/inkling-2-small',
    provider: 'nvidia',
    name: 'Thinking Machines Inkling 2 Small',
    shortName: 'Inkling 2 Small',
    badge: '1M VLM',
    quotaSummary: '1M Context · Vision + Text',
    supportsVision: true,
    description:
      'Open-weight 1M-context multimodal MoE model for deep document reviews and scenario checks.',
  },
  {
    id: 'poolside/laguna-xs-2.1',
    provider: 'nvidia',
    name: 'Poolside Laguna XS 2.1 (33B)',
    shortName: 'Laguna XS 2.1',
    badge: '33B MoE',
    quotaSummary: '128K Context · NVIDIA Free',
    supportsVision: false,
    description:
      'Crisp 33B (3B active) MoE model suited for structured numeric formatting and JSON outputs.',
  },
  {
    id: 'nvidia/nemotron-3.5-bolt-e4b',
    provider: 'nvidia',
    name: 'NVIDIA Nemotron 3.5 Bolt (8B)',
    shortName: 'Nemotron 3.5 Bolt',
    badge: 'Ultra Fast 8B',
    quotaSummary: '128K Context · NVIDIA Free',
    supportsVision: false,
    description:
      'Ultra-low-latency 8B (4B active) assistant model for instant replies and voice turns.',
  },
  {
    id: MODEL_GEMINI_AUTO,
    provider: 'gemini',
    isCategoryAuto: true,
    name: 'Gemini Auto (Working Model Failover)',
    shortName: 'Gemini Auto',
    badge: 'Auto Failover',
    quotaSummary: '4 Gemini Models · Gemini-Only Pool',
    supportsVision: true,
    description:
      'Automatically answers from the best working Google Gemini model and fails over strictly across Gemini models on rate limits or congestion.',
  },
  {
    id: 'gemini-4-hydrogen',
    provider: 'gemini',
    name: 'Gemini 4 Flash (Hydrogen)',
    shortName: 'Gemini 4 Flash',
    badge: 'Deep Intelligence',
    quotaSummary: '50 req/day (Free Tier)',
    supportsVision: true,
    description:
      'Premier multimodal financial reasoning, stock forensics, scenario forecasting, and receipt vision.',
  },
  {
    id: 'gemini-3-flash-preview',
    provider: 'gemini',
    name: 'Gemini 3 Flash',
    shortName: 'Gemini 3 Flash',
    badge: 'High Availability',
    quotaSummary: '500 req/day (Free Tier)',
    supportsVision: true,
    description:
      'Fast multimodal Gemini model with high daily throughput and receipt image understanding.',
  },
  {
    id: 'gemini-3.1-flash-lite',
    provider: 'gemini',
    name: 'Gemini 3.1 Flash Lite',
    shortName: 'Gemini 3.1 Lite',
    badge: '500 req/day',
    quotaSummary: '500 req/day (Free Tier)',
    supportsVision: true,
    description:
      'Large daily free quota and low latency for frequent transaction logging and quick queries.',
  },
  {
    id: 'gemini-2.5-flash',
    provider: 'gemini',
    name: 'Gemini 2.5 Flash',
    shortName: 'Gemini 2.5 Flash',
    badge: 'Reliable Fallback',
    quotaSummary: '100 req/day (Free Tier)',
    supportsVision: true,
    description:
      'Stable Gemini release fallback for general finance guidance and multimodal support.',
  },
];

export function getAiProviderCategory(modelId?: string | null): AiProviderCategory {
  if (!modelId || modelId === MODEL_AUTO) return 'auto';
  if (modelId === MODEL_NVIDIA_AUTO) return 'nvidia';
  if (modelId === MODEL_GEMINI_AUTO) return 'gemini';
  const match = AVAILABLE_AI_MODELS.find((m) => m.id === modelId);
  if (match) return match.provider;
  if (modelId.includes('/')) return 'nvidia';
  if (modelId.toLowerCase().startsWith('gemini')) return 'gemini';
  return 'auto';
}

export function getAiProviderScope(modelId?: string | null): AiProviderScope {
  const category = getAiProviderCategory(modelId);
  return category === 'auto' ? 'all' : category;
}

export function isProviderAutoSelection(modelId?: string | null): boolean {
  return !modelId || modelId === MODEL_AUTO || modelId === MODEL_NVIDIA_AUTO || modelId === MODEL_GEMINI_AUTO;
}

export function normalizeAiModelChoice(raw?: string | null): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return MODEL_AUTO;
  const lower = cleaned.toLowerCase();
  if (lower === 'auto' || lower === 'all') return MODEL_AUTO;
  if (lower === 'nvidia' || lower === 'nvidia:auto') return MODEL_NVIDIA_AUTO;
  if (lower === 'gemini' || lower === 'gemini:auto') return MODEL_GEMINI_AUTO;
  return cleaned;
}

export function getProviderModels(provider: 'nvidia' | 'gemini'): {
  autoOption: AiModelOption;
  models: AiModelOption[];
} {
  const autoId = provider === 'nvidia' ? MODEL_NVIDIA_AUTO : MODEL_GEMINI_AUTO;
  const autoOption = AVAILABLE_AI_MODELS.find((m) => m.id === autoId)!;
  const models = AVAILABLE_AI_MODELS.filter((m) => m.provider === provider && !m.isCategoryAuto);
  return { autoOption, models };
}

export interface AiFailoverPlanInput {
  preferredModel?: string | null;
  hasImages: boolean;
  allowFallback: boolean;
  nvidiaConfigured: boolean;
  geminiConfigured: boolean;
  nvidiaTextIds: string[];
  nvidiaVisionIds: string[];
  geminiIds: string[];
  isModelUnavailable: (modelId: string) => boolean;
  isNvidiaVision?: (modelId: string) => boolean;
}

export interface AiFailoverPlanResult {
  modelsToTry: string[];
  scope: AiProviderScope;
  isCategoryAuto: boolean;
  isExplicitManual: boolean;
  visionRedirected: boolean;
  fallbackNotice?: string;
  providerUnavailableError?: string;
}

/**
 * Pure, deterministic provider-scoped failover planner.
 * - `auto`: Cascades NVIDIA NIM -> Google Gemini.
 * - `nvidia:auto` or any NVIDIA model: Fails over STRICTLY within NVIDIA NIM working models.
 * - `gemini:auto` or any Gemini model: Fails over STRICTLY within Google Gemini working models.
 */
export function buildAiFailoverPlan(input: AiFailoverPlanInput): AiFailoverPlanResult {
  const normalizedPref = (input.preferredModel || MODEL_AUTO).trim() || MODEL_AUTO;
  const scope = getAiProviderScope(normalizedPref);
  const isCategoryAuto = isProviderAutoSelection(normalizedPref);
  const isExplicitManual = !isCategoryAuto;
  const isVisionCheck =
    input.isNvidiaVision ||
    ((id: string) => input.nvidiaVisionIds.includes(id));

  const orderByHealth = (pool: string[]): string[] => {
    const unique = Array.from(new Set(pool));
    const healthy = unique.filter((id) => !input.isModelUnavailable(id));
    const cooling = unique.filter((id) => input.isModelUnavailable(id));
    return [...healthy, ...cooling];
  };

  if (scope === 'nvidia') {
    if (!input.nvidiaConfigured) {
      return {
        modelsToTry: [],
        scope,
        isCategoryAuto,
        isExplicitManual,
        visionRedirected: false,
        providerUnavailableError:
          'NVIDIA NIM is not configured on the server (NVIDIA_API_KEY missing). Switch to Gemini or Smart Auto.',
      };
    }

    const nvidiaPool = input.hasImages ? input.nvidiaVisionIds : input.nvidiaTextIds;

    if (isCategoryAuto) {
      return {
        modelsToTry: orderByHealth(nvidiaPool),
        scope,
        isCategoryAuto: true,
        isExplicitManual: false,
        visionRedirected: false,
      };
    }

    // Specific NVIDIA model selected
    if (input.hasImages && !isVisionCheck(normalizedPref)) {
      if (!input.allowFallback) {
        return {
          modelsToTry: [],
          scope,
          isCategoryAuto: false,
          isExplicitManual: true,
          visionRedirected: false,
          providerUnavailableError: `Model ${normalizedPref} is text-only and does not support receipt image analysis. Enable auto-fallback or pick an NVIDIA Vision (VLM) model.`,
        };
      }
      return {
        modelsToTry: orderByHealth(input.nvidiaVisionIds),
        scope,
        isCategoryAuto: false,
        isExplicitManual: true,
        visionRedirected: true,
        fallbackNotice: `Image/receipt vision routed within NVIDIA NIM away from text-only ${normalizedPref}.`,
      };
    }

    if (!input.allowFallback) {
      return {
        modelsToTry: [normalizedPref],
        scope,
        isCategoryAuto: false,
        isExplicitManual: true,
        visionRedirected: false,
      };
    }

    const others = orderByHealth(nvidiaPool.filter((id) => id !== normalizedPref));
    return {
      modelsToTry: [normalizedPref, ...others],
      scope,
      isCategoryAuto: false,
      isExplicitManual: true,
      visionRedirected: false,
    };
  }

  if (scope === 'gemini') {
    if (!input.geminiConfigured) {
      return {
        modelsToTry: [],
        scope,
        isCategoryAuto,
        isExplicitManual,
        visionRedirected: false,
        providerUnavailableError:
          'Google Gemini is not configured on the server (GEMINI_API_KEY missing). Switch to NVIDIA NIM or Smart Auto.',
      };
    }

    if (isCategoryAuto) {
      return {
        modelsToTry: orderByHealth(input.geminiIds),
        scope,
        isCategoryAuto: true,
        isExplicitManual: false,
        visionRedirected: false,
      };
    }

    if (!input.allowFallback) {
      return {
        modelsToTry: [normalizedPref],
        scope,
        isCategoryAuto: false,
        isExplicitManual: true,
        visionRedirected: false,
      };
    }

    const others = orderByHealth(input.geminiIds.filter((id) => id !== normalizedPref));
    return {
      modelsToTry: [normalizedPref, ...others],
      scope,
      isCategoryAuto: false,
      isExplicitManual: true,
      visionRedirected: false,
    };
  }

  // Scope === 'all' (Smart Auto — All Providers)
  const crossProviderPool = Array.from(
    new Set(
      input.hasImages
        ? [
            ...(input.nvidiaConfigured ? input.nvidiaVisionIds : []),
            ...(input.geminiConfigured || !input.nvidiaConfigured ? input.geminiIds : []),
          ]
        : [
            ...(input.nvidiaConfigured ? input.nvidiaTextIds : []),
            ...(input.geminiConfigured || !input.nvidiaConfigured ? input.geminiIds : []),
          ],
    ),
  );

  return {
    modelsToTry: orderByHealth(crossProviderPool),
    scope: 'all',
    isCategoryAuto: true,
    isExplicitManual: false,
    visionRedirected: false,
  };
}

export function formatAiModelDisplayName(modelId?: string | null): string {
  if (!modelId) return 'Spex AI';
  if (modelId === MODEL_AUTO) return 'Smart Auto (All Providers)';
  if (modelId === MODEL_NVIDIA_AUTO) return 'NVIDIA Auto';
  if (modelId === MODEL_GEMINI_AUTO) return 'Gemini Auto';
  if (modelId === 'TrueSpend Financial Engine (High-Availability Fallback)') {
    return 'TrueSpend Local Engine';
  }
  const match = AVAILABLE_AI_MODELS.find((m) => m.id === modelId);
  if (match) return match.name;
  return modelId;
}

export function formatAiModelShortName(modelId?: string | null): string {
  if (!modelId) return 'Spex AI';
  if (modelId === MODEL_AUTO) return 'Smart Auto';
  if (modelId === MODEL_NVIDIA_AUTO) return 'NVIDIA Auto';
  if (modelId === MODEL_GEMINI_AUTO) return 'Gemini Auto';
  if (modelId === 'TrueSpend Financial Engine (High-Availability Fallback)') {
    return 'Local Engine';
  }
  if (modelId === 'TrueSpend Emergency Fallback') {
    return 'Local Fallback';
  }
  const match = AVAILABLE_AI_MODELS.find((m) => m.id === modelId);
  if (match) return match.shortName;
  const parts = modelId.split('/');
  return parts[parts.length - 1] || modelId;
}

export function getSavedPreferredAiModel(): string {
  if (typeof window === 'undefined') return MODEL_AUTO;
  try {
    const saved = localStorage.getItem(SELECTED_AI_MODEL_STORAGE_KEY) || MODEL_AUTO;
    return AVAILABLE_AI_MODELS.some((m) => m.id === saved) ? saved : MODEL_AUTO;
  } catch {
    return MODEL_AUTO;
  }
}

export function savePreferredAiModel(modelId: string): string {
  const valid = AVAILABLE_AI_MODELS.some((m) => m.id === modelId) ? modelId : MODEL_AUTO;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SELECTED_AI_MODEL_STORAGE_KEY, valid);
      window.dispatchEvent(new CustomEvent(AI_MODEL_CHANGED_EVENT, { detail: { modelId: valid } }));
    } catch {}
  }
  return valid;
}
