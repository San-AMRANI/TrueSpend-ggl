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
  description: string;
}

export const AVAILABLE_AI_MODELS: AiModelOption[] = [
  {
    id: 'auto',
    provider: 'auto',
    name: 'Auto (Smart Multi-Provider)',
    shortName: 'Smart Auto',
    badge: 'Recommended',
    quotaSummary: 'NVIDIA + Gemini failover',
    description:
      'Prioritizes NVIDIA Nemotron 3 Ultra (when configured) and automatically cascades across Gemini 4 Flash (Hydrogen), Gemini 3 Flash, 3.1 Flash Lite & 2.5 Flash.',
  },
  {
    id: MODEL_NVIDIA_NEMOTRON_ULTRA,
    provider: 'nvidia',
    name: 'NVIDIA Nemotron 3 Ultra (550B)',
    shortName: 'Nemotron 3 Ultra',
    badge: 'NVIDIA NIM · 550B',
    quotaSummary: '1M Context • NVIDIA API',
    description:
      'Frontier 550B MoE (55B active) reasoning model via build.nvidia.com. Ideal primary engine & ultra-reliable Gemini alternative.',
  },
  {
    id: 'gemini-4-hydrogen',
    provider: 'gemini',
    name: 'Gemini 4 Flash (Hydrogen)',
    shortName: '4 Hydrogen',
    badge: 'Deep Intelligence',
    quotaSummary: '50 req/day (Free Tier)',
    description:
      'Premier multimodal financial reasoning, stock forensics, scenario forecasting, and high-accuracy receipt vision.',
  },
  {
    id: 'gemini-3-flash-preview',
    provider: 'gemini',
    name: 'Gemini 3 Flash',
    shortName: '3 Flash',
    badge: 'High Availability',
    quotaSummary: '500 req/day (Free Tier)',
    description:
      'Fast multimodal Gemini model with high daily throughput and receipt image understanding.',
  },
  {
    id: 'gemini-3.1-flash-lite',
    provider: 'gemini',
    name: 'Gemini 3.1 Flash Lite',
    shortName: '3.1 Flash Lite',
    badge: '500 req/day',
    quotaSummary: '500 req/day (Free Tier)',
    description:
      'Large daily free quota and low latency for frequent transaction logging and quick queries.',
  },
  {
    id: 'gemini-2.5-flash',
    provider: 'gemini',
    name: 'Gemini 2.5 Flash',
    shortName: '2.5 Flash',
    badge: 'Reliable Fallback',
    quotaSummary: '100 req/day (Free Tier)',
    description:
      'Stable Gemini release fallback for general finance guidance and multimodal support.',
  },
];

export function formatAiModelDisplayName(modelId?: string | null): string {
  if (!modelId) return 'Spex AI';
  if (modelId === 'auto') return 'Smart Auto';
  const match = AVAILABLE_AI_MODELS.find((m) => m.id === modelId);
  if (match) return match.name;
  return modelId;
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
