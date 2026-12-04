import dotenv from 'dotenv';

dotenv.config();

export const MODEL_NVIDIA_NEMOTRON_ULTRA = 'nvidia/nemotron-3-ultra-550b-a55b';
export const NVIDIA_NIM_CHAT_COMPLETIONS_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';

export interface OpenAiCompatibleMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export function isNvidiaConfigured(): boolean {
  const key = process.env.NVIDIA_API_KEY;
  return Boolean(typeof key === 'string' && key.trim().length > 0);
}

export function isNvidiaModel(modelId?: string | null): boolean {
  if (!modelId || typeof modelId !== 'string') return false;
  return modelId === MODEL_NVIDIA_NEMOTRON_ULTRA || modelId.startsWith('nvidia/');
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

export function buildOpenAiCompatibleMessages(
  systemInstruction: string,
  chatMessages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>,
): OpenAiCompatibleMessage[] {
  const result: OpenAiCompatibleMessage[] = [];
  if (systemInstruction && systemInstruction.trim()) {
    result.push({
      role: 'system',
      content: systemInstruction,
    });
  }

  for (const msg of chatMessages) {
    const content = typeof msg?.content === 'string' ? msg.content.trim() : '';
    if (!content) continue;
    const role: 'user' | 'assistant' = msg.role === 'assistant' ? 'assistant' : 'user';
    result.push({ role, content });
  }

  return result;
}

export interface NvidiaChatCompletionParams {
  model?: string;
  systemInstruction: string;
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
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
  const openAiMessages = buildOpenAiCompatibleMessages(params.systemInstruction, params.messages);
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
      if (typeof params.enableThinking === 'boolean') {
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
    if ((response.status === 400 || response.status === 422) && (params.jsonMode || typeof params.enableThinking === 'boolean')) {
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
