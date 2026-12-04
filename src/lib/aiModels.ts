export const SELECTED_AI_MODEL_STORAGE_KEY = 'truespend_selected_model';
export const AI_MODEL_CHANGED_EVENT = 'truespend:aiModelChanged';

export const MODEL_NVIDIA_NEMOTRON_ULTRA = 'nvidia/nemotron-3-ultra-550b-a55b';

export interface AiModelOption {
  id: string;
  provider: 'auto' | 'nvidia' | 'gemini';
  name: string;
  shortName: string;
  badge: string;
  quotaSummary: string;
  supportsVision?: boolean;
  description: string;
}

export const AVAILABLE_AI_MODELS: AiModelOption[] = [
  {
    id: 'auto',
    provider: 'auto',
    name: 'Auto (Smart Multi-Provider)',
    shortName: 'Smart Auto',
    badge: 'Recommended',
    quotaSummary: '14 NVIDIA + 4 Gemini failover',
    supportsVision: true,
    description:
      'Prioritizes NVIDIA NIM free endpoints (Nemotron 3 Ultra, Mistral Large 4, Kimi K3.1 Pro, GLM 5.3 Flash…) and cascades cleanly across Gemini models.',
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b',
    provider: 'nvidia',
    name: 'NVIDIA Nemotron 3 Ultra (550B)',
    shortName: 'Nemotron 3 Ultra',
    badge: 'NVIDIA NIM · 550B',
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
    badge: 'NVIDIA NIM · 1T VLM',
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
    badge: 'NVIDIA NIM · 1M VLM',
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
    badge: 'NVIDIA NIM · 120B VLM',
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
    badge: 'NVIDIA NIM · 600B',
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
    badge: 'NVIDIA NIM · Flash',
    quotaSummary: '128K Context · Vision + Text',
    supportsVision: true,
    description:
      'Fast 320B (18B active) flash VLM model optimized for quick agentic actions and visual receipts.',
  },
  {
    id: 'minimaxai/minimax-m3.1-flash',
    provider: 'nvidia',
    name: 'MiniMax M3.1 Flash',
    shortName: 'MiniMax M3.1 Flash',
    badge: 'NVIDIA NIM · Flash',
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
    badge: 'NVIDIA NIM · Fast 30B',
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
    badge: 'NVIDIA NIM · Omni',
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
    badge: 'NVIDIA NIM · 1M',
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
    badge: 'NVIDIA NIM · 33B MoE',
    quotaSummary: '128K Context · NVIDIA Free',
    supportsVision: false,
    description:
      'Crisp 33B (3B active) MoE model suited for structured numeric formatting and JSON outputs.',
  },
  {
    id: 'google/gemma-3-12b-it',
    provider: 'nvidia',
    name: 'Gemma 3 12B Instruct (NVIDIA NIM)',
    shortName: 'Gemma 3 12B (NIM)',
    badge: 'NVIDIA NIM · 12B',
    quotaSummary: '128K Context · Vision + Text',
    supportsVision: true,
    description:
      'Google Gemma 3 12B multimodal instruct hosted on NVIDIA NIM free serverless tier.',
  },
  {
    id: 'nvidia/nemotron-3.5-bolt-e4b',
    provider: 'nvidia',
    name: 'NVIDIA Nemotron 3.5 Bolt (8B)',
    shortName: 'Nemotron 3.5 Bolt',
    badge: 'NVIDIA NIM · Ultra Fast',
    quotaSummary: '128K Context · NVIDIA Free',
    supportsVision: false,
    description:
      'Ultra-low-latency 8B (4B active) assistant model for instant replies and voice turns.',
  },
  {
    id: 'google/gemma-3-4b-it',
    provider: 'nvidia',
    name: 'Gemma 3 4B Instruct (NVIDIA NIM)',
    shortName: 'Gemma 3 4B (NIM)',
    badge: 'NVIDIA NIM · 4B Lite',
    quotaSummary: '128K Context · Vision + Text',
    supportsVision: true,
    description:
      'Lightweight 4B multimodal instruct on NVIDIA NIM for dependable low-latency failover.',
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

export function formatAiModelDisplayName(modelId?: string | null): string {
  if (!modelId) return 'Spex AI';
  if (modelId === 'auto') return 'Smart Auto';
  if (modelId === 'TrueSpend Financial Engine (High-Availability Fallback)') {
    return 'TrueSpend Local Engine';
  }
  const match = AVAILABLE_AI_MODELS.find((m) => m.id === modelId);
  if (match) return match.name;
  return modelId;
}

export function formatAiModelShortName(modelId?: string | null): string {
  if (!modelId) return 'Spex AI';
  if (modelId === 'auto') return 'Smart Auto';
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
  if (typeof window === 'undefined') return 'auto';
  try {
    const saved = localStorage.getItem(SELECTED_AI_MODEL_STORAGE_KEY) || 'auto';
    return AVAILABLE_AI_MODELS.some((m) => m.id === saved) ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

export function savePreferredAiModel(modelId: string): string {
  const valid = AVAILABLE_AI_MODELS.some((m) => m.id === modelId) ? modelId : 'auto';
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(SELECTED_AI_MODEL_STORAGE_KEY, valid);
      window.dispatchEvent(new CustomEvent(AI_MODEL_CHANGED_EVENT, { detail: { modelId: valid } }));
    } catch {}
  }
  return valid;
}
