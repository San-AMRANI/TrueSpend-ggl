import dotenv from 'dotenv';

dotenv.config();

export const MODEL_NVIDIA_NEMOTRON_ULTRA = 'nvidia/nemotron-3-ultra-550b-a55b';
export const NVIDIA_NIM_CHAT_COMPLETIONS_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';

export interface NvidiaNimModelDefinition {
  id: string;
  name: string;
  shortName: string;
  badge: string;
  dailyQuota: string;
  rpm: number;
  supportsVision: boolean;
  supportsThinking: boolean;
  description: string;
  recommendedFor: string;
}

/**
 * Complete catalog of live free-tier serverless chat & VLM endpoints hosted on
 * NVIDIA Build / NIM (https://build.nvidia.com/explore/discover -> integrate.api.nvidia.com/v1/models).
 */
export const NVIDIA_NIM_FREE_MODELS: NvidiaNimModelDefinition[] = [
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b',
    name: 'NVIDIA Nemotron 3 Ultra (550B)',
    shortName: 'Nemotron 3 Ultra',
    badge: 'NVIDIA NIM · 550B',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: false,
    supportsThinking: true,
    description: 'Frontier 550B MoE (55B active) model with 1M context via NVIDIA NIM.',
    recommendedFor: 'Full 360° telemetry audits, portfolio math & dependable chat',
  },
  {
    id: 'mistralai/mistral-large-4-1t-a52b',
    name: 'Mistral Large 4 (1T MoE)',
    shortName: 'Mistral Large 4',
    badge: 'NVIDIA NIM · 1T VLM',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: true,
    supportsThinking: true,
    description: 'Mistral 1T total / 52B active MoE multimodal model with 1M context.',
    recommendedFor: 'Deep reasoning, receipt vision & complex financial breakdowns',
  },
  {
    id: 'moonshotai/kimi-k3.1-pro',
    name: 'Moonshot Kimi K3.1 Pro',
    shortName: 'Kimi K3.1 Pro',
    badge: 'NVIDIA NIM · 1M VLM',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: true,
    supportsThinking: true,
    description: 'Moonshot flagship 1M-context VLM with structured JSON & research depth.',
    recommendedFor: 'Long-ledger audits, investment forensics & receipt vision',
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    name: 'NVIDIA Nemotron 3.5 Super VL (120B)',
    shortName: 'Nemotron 3.5 Super VL',
    badge: 'NVIDIA NIM · 120B VLM',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: true,
    supportsThinking: true,
    description: 'Multimodal 120B (12B active) vision-language reasoning model.',
    recommendedFor: 'Receipt image scanning & fast multimodal finance Q&A',
  },
  {
    id: 'stepfun-ai/step-5-preview',
    name: 'StepFun Step 5 Preview (600B)',
    shortName: 'Step 5 Preview',
    badge: 'NVIDIA NIM · 600B',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: true,
    supportsThinking: true,
    description: '600B sparse-attention multimodal MoE with 1M token window.',
    recommendedFor: 'Strategic forecasting, multi-period pattern & vision checks',
  },
  {
    id: 'z-ai/glm-5.3-flash',
    name: 'Z.AI GLM 5.3 Flash (320B)',
    shortName: 'GLM 5.3 Flash',
    badge: 'NVIDIA NIM · Flash',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: true,
    supportsThinking: true,
    description: 'High-speed 320B (18B active) flash VLM for rapid agent workflows.',
    recommendedFor: 'Low-latency daily advice, action proposals & visual receipts',
  },
  {
    id: 'minimaxai/minimax-m3.1-flash',
    name: 'MiniMax M3.1 Flash',
    shortName: 'MiniMax M3.1 Flash',
    badge: 'NVIDIA NIM · Flash',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: true,
    supportsThinking: true,
    description: 'Fast multimodal MoE tuned for snappy responses and tool execution.',
    recommendedFor: 'Rapid chat turns, expense logging & backup failover',
  },
  {
    id: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    name: 'NVIDIA Nemotron 3.5 Lightning (30B)',
    shortName: 'Nemotron 3.5 Lightning',
    badge: 'NVIDIA NIM · Fast 30B',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: false,
    supportsThinking: true,
    description: 'Compact 30B (3B active) high-throughput reasoning engine.',
    recommendedFor: 'Quick budget checks, spending pace & high-frequency failover',
  },
  {
    id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    name: 'NVIDIA Nemotron 3 Nano Omni (30B)',
    shortName: 'Nemotron 3 Omni',
    badge: 'NVIDIA NIM · Omni',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: true,
    supportsThinking: true,
    description: 'Mamba2-Transformer hybrid omnimodal model with 256K context.',
    recommendedFor: 'Multimodal image receipts & concise financial insights',
  },
  {
    id: 'thinkingmachines/inkling-2-small',
    name: 'Thinking Machines Inkling 2 Small',
    shortName: 'Inkling 2 Small',
    badge: 'NVIDIA NIM · 1M',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: true,
    supportsThinking: true,
    description: 'Open-weight 1M-context multimodal reasoning MoE model.',
    recommendedFor: 'Document reviews, scenario checks & resilient failover',
  },
  {
    id: 'poolside/laguna-xs-2.1',
    name: 'Poolside Laguna XS 2.1 (33B)',
    shortName: 'Laguna XS 2.1',
    badge: 'NVIDIA NIM · 33B MoE',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: false,
    supportsThinking: false,
    description: 'Fast 33B (3B active) MoE model for structured analytics & JSON.',
    recommendedFor: 'Structured action extraction & crisp numerical breakdowns',
  },
  {
    id: 'google/gemma-3-12b-it',
    name: 'Gemma 3 12B Instruct (NVIDIA NIM)',
    shortName: 'Gemma 3 12B (NIM)',
    badge: 'NVIDIA NIM · 12B',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: true,
    supportsThinking: false,
    description: 'Google Gemma 3 12B multimodal instruct hosted free on NVIDIA NIM.',
    recommendedFor: 'Lightweight chat, image receipts & reliable cross-host fallback',
  },
  {
    id: 'nvidia/nemotron-3.5-bolt-e4b',
    name: 'NVIDIA Nemotron 3.5 Bolt (8B)',
    shortName: 'Nemotron 3.5 Bolt',
    badge: 'NVIDIA NIM · Ultra Fast',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: false,
    supportsThinking: false,
    description: 'Ultra-low-latency 8B (4B active) assistant model for instant replies.',
    recommendedFor: 'Instant Q&A, quick logs & voice-turn text generation',
  },
  {
    id: 'google/gemma-3-4b-it',
    name: 'Gemma 3 4B Instruct (NVIDIA NIM)',
    shortName: 'Gemma 3 4B (NIM)',
    badge: 'NVIDIA NIM · 4B Lite',
    dailyQuota: 'NVIDIA Free Endpoint',
    rpm: 40,
    supportsVision: true,
    supportsThinking: false,
    description: 'Ultra-lightweight 4B multimodal instruct hosted on NVIDIA NIM.',
    recommendedFor: 'Emergency cloud failover when larger models are busy',
  },
];

export const NVIDIA_FREE_TEXT_MODEL_IDS = NVIDIA_NIM_FREE_MODELS.map((m) => m.id);
export const NVIDIA_FREE_VISION_MODEL_IDS = NVIDIA_NIM_FREE_MODELS.filter((m) => m.supportsVision).map(
  (m) => m.id,
);

export type OpenAiCompatibleContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface OpenAiCompatibleMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenAiCompatibleContentPart[];
}

export function isNvidiaConfigured(): boolean {
  const key = process.env.NVIDIA_API_KEY;
  return Boolean(typeof key === 'string' && key.trim().length > 0);
}

export function getNvidiaModelDefinition(modelId?: string | null): NvidiaNimModelDefinition | undefined {
  if (!modelId || typeof modelId !== 'string') return undefined;
  return NVIDIA_NIM_FREE_MODELS.find((m) => m.id === modelId);
}

export function isNvidiaModel(modelId?: string | null): boolean {
  if (!modelId || typeof modelId !== 'string') return false;
  if (NVIDIA_NIM_FREE_MODELS.some((m) => m.id === modelId)) return true;
  // All NVIDIA NIM catalog slugs use "vendor/model" format whereas Gemini SDK IDs do not contain "/".
  return modelId.includes('/');
}

export function isNvidiaVisionModel(modelId?: string | null): boolean {
  const def = getNvidiaModelDefinition(modelId);
  if (def) return def.supportsVision;
  return false;
}

/**
 * Strips <think>...</think> reasoning blocks if a model emits inline thought traces
 * before its structured JSON payload.
 */
export function stripNvidiaThinkingTags(raw: string): string {
  if (!raw) return '';
  return String(raw)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

export interface NvidiaInputMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  image?: { data: string; mimeType: string };
}

function toDataUrl(image: { data: string; mimeType: string }): string {
  const raw = String(image.data || '').trim();
  if (raw.startsWith('data:')) return raw;
  const mime = image.mimeType || 'image/jpeg';
  return `data:${mime};base64,${raw}`;
}

export function buildOpenAiCompatibleMessages(
  systemInstruction: string,
  chatMessages: NvidiaInputMessage[],
  latestImage?: { data: string; mimeType: string },
  includeImages: boolean = false,
): OpenAiCompatibleMessage[] {
  const result: OpenAiCompatibleMessage[] = [];
  if (systemInstruction && systemInstruction.trim()) {
    result.push({
      role: 'system',
      content: systemInstruction,
    });
  }

  for (let i = 0; i < chatMessages.length; i++) {
    const msg = chatMessages[i];
    const textContent = typeof msg?.content === 'string' ? msg.content.trim() : '';
    const isLast = i === chatMessages.length - 1;
    const role: 'user' | 'assistant' = msg.role === 'assistant' ? 'assistant' : 'user';
    const attachedImg =
      includeImages && role === 'user' ? msg.image || (isLast ? latestImage : undefined) : undefined;

    if (attachedImg && attachedImg.data) {
      const parts: OpenAiCompatibleContentPart[] = [
        {
          type: 'text',
          text:
            textContent ||
            'Please analyze this receipt/document image carefully, extract financial details, and respond in valid JSON.',
        },
        {
          type: 'image_url',
          image_url: { url: toDataUrl(attachedImg) },
        },
      ];
      result.push({ role, content: parts });
    } else if (textContent) {
      result.push({ role, content: textContent });
    }
  }

  if (result.filter((m) => m.role !== 'system').length === 0 && includeImages && latestImage?.data) {
    result.push({
      role: 'user',
      content: [
        {
          type: 'text',
          text: 'Please analyze this receipt/document, extract the financial details, and propose a transaction action.',
        },
        {
          type: 'image_url',
          image_url: { url: toDataUrl(latestImage) },
        },
      ],
    });
  }

  return result;
}

export interface NvidiaChatCompletionParams {
  model?: string;
  systemInstruction: string;
  messages: NvidiaInputMessage[];
  imageInput?: { data: string; mimeType: string };
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  jsonMode?: boolean;
  enableThinking?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function combineSignals(timeoutMs: number, externalSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([timeoutSignal, externalSignal]);
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (externalSignal.aborted) controller.abort();
  else externalSignal.addEventListener('abort', abort, { once: true });
  timeoutSignal.addEventListener('abort', abort, { once: true });
  return controller.signal;
}

export async function callNvidiaChatCompletion(params: NvidiaChatCompletionParams): Promise<string> {
  const apiKey = process.env.NVIDIA_API_KEY?.trim();
  if (!apiKey) {
    const err: any = new Error('NVIDIA_API_KEY is not configured on the server.');
    err.status = 401;
    err.code = 'NVIDIA_KEY_MISSING';
    throw err;
  }

  const model = params.model || MODEL_NVIDIA_NEMOTRON_ULTRA;
  const modelDef = getNvidiaModelDefinition(model);
  const supportsVision = Boolean(modelDef?.supportsVision);
  const supportsThinking = modelDef ? modelDef.supportsThinking : true;

  const openAiMessages = buildOpenAiCompatibleMessages(
    params.systemInstruction,
    params.messages,
    params.imageInput,
    supportsVision,
  );
  const timeoutMs = params.timeoutMs ?? 45_000;

  const basePayload: Record<string, unknown> = {
    model,
    messages: openAiMessages,
    temperature: typeof params.temperature === 'number' ? params.temperature : 0.6,
    top_p: typeof params.topP === 'number' ? params.topP : 0.95,
    max_tokens: typeof params.maxTokens === 'number' ? params.maxTokens : 8192,
    stream: false,
  };

  const buildRequestBody = (includeExtendedParams: boolean) => {
    const body: Record<string, unknown> = { ...basePayload };
    if (includeExtendedParams) {
      if (params.jsonMode) {
        body.response_format = { type: 'json_object' };
      }
      if (supportsThinking && typeof params.enableThinking === 'boolean') {
        body.chat_template_kwargs = { enable_thinking: params.enableThinking };
      }
    }
    return JSON.stringify(body);
  };

  const executeFetch = async (includeExtendedParams: boolean) => {
    const signal = combineSignals(timeoutMs, params.signal);
    const res = await fetch(NVIDIA_NIM_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: buildRequestBody(includeExtendedParams),
      signal,
    });
    return res;
  };

  try {
    let response = await executeFetch(true);

    // If NVIDIA NIM rejects optional response_format / chat_template_kwargs on a particular deployment, retry with standard OpenAI fields
    if (
      (response.status === 400 || response.status === 422) &&
      (params.jsonMode || (supportsThinking && typeof params.enableThinking === 'boolean'))
    ) {
      response = await executeFetch(false);
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      let message = `NVIDIA NIM API error (${response.status})`;
      try {
        const parsedErr = JSON.parse(errorText);
        const detail =
          parsedErr?.error?.message || parsedErr?.detail || parsedErr?.message || parsedErr?.title;
        if (detail) message = String(detail);
      } catch {
        if (errorText.trim()) message = errorText.trim().slice(0, 300);
      }
      const err: any = new Error(message);
      err.status = response.status;
      throw err;
    }

    const data: any = await response.json();
    const firstChoice = data?.choices?.[0];
    const rawContent =
      typeof firstChoice?.message?.content === 'string'
        ? firstChoice.message.content
        : typeof firstChoice?.message?.reasoning_content === 'string'
          ? firstChoice.message.reasoning_content
          : '';

    const cleaned = stripNvidiaThinkingTags(rawContent);
    if (!cleaned) {
      const emptyErr: any = new Error(`NVIDIA model ${model} returned an empty completion.`);
      emptyErr.status = 502;
      throw emptyErr;
    }
    return cleaned;
  } catch (err: any) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      const timeoutErr: any = new Error(`NVIDIA model ${model} timed out after ${timeoutMs}ms (503 demand congestion)`);
      timeoutErr.status = 503;
      throw timeoutErr;
    }
    throw err;
  }
}
