import { Request, Response } from 'express';
import { getChatCompletion, generateSpeechFromText, parseStructuredAiResponse } from '../services/ChatService.js';
import {
  getModelStatusList,
  clearAllModelQuotas,
  isModelUnavailable,
  isGeminiConfigured,
  isNvidiaConfigured,
  MODEL_NVIDIA_NEMOTRON_ULTRA,
  NVIDIA_FREE_TEXT_MODEL_IDS,
  MODEL_FLASH_DEEP,
  MODEL_FLASH_FAST,
  MODEL_FLASH_LITE_PREVIEW,
  MODEL_FLASH_LATEST,
} from '../services/GeminiClient.js';
import {
  isLiveWebSocketGatewayActive,
  issueLiveVoiceTicket,
  LIVE_VOICE_OPTIONS,
} from '../services/LiveVoiceGateway.js';
import { streamLiveVoiceTurn } from '../services/LiveVoiceHttpService.js';

export const chatWithAi = async (req: Request, res: Response) => {
  try {
    const {
      messages,
      contextData,
      sessionId,
      image,
      selectedModel,
      allowFallback = true,
      focusScopes,
      responseDepth = 'deep_creative',
      includeAllData = false,
    } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'Messages array is required' });
    }

    const completion = await getChatCompletion(
      messages,
      contextData,
      sessionId,
      image,
      selectedModel,
      allowFallback !== false,
      Array.isArray(focusScopes) ? focusScopes : undefined,
      responseDepth,
      Boolean(includeAllData),
    );
    const content = completion.choices?.[0]?.message?.content || '';
    const parsed = parseStructuredAiResponse(content);
    const experienceTier = (req as any).experienceTier || 'advanced';
    res.json({
      reply: String(parsed.reply || ''),
      actions:
        experienceTier === 'basic'
          ? []
          : Array.isArray(parsed.actions)
          ? parsed.actions
          : [],
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 4).map(String) : [],
      modelUsed: completion.modelUsed,
      requestedModel: completion.requestedModel,
      responseTimeMs: completion.responseTimeMs,
      quotaFallback: Boolean(completion.quotaFallback),
      fallbackReason: completion.fallbackReason,
    });
  } catch (error: any) {
    console.error('Chat error in controller:', error);
    res.status(200).json({
      reply: '⚠️ Spex is currently experiencing temporary high demand on cloud AI servers. Please try again in a moment, or tap a quick action below:',
      actions: [],
      suggestions: [
        '📈 Deep audit of my Binance & Stock positions, fees & breakeven',
        '📊 Run a complete financial health audit',
        '💰 What can I safely spend today?',
      ],
      modelUsed: 'TrueSpend Emergency Fallback',
      quotaFallback: true,
      fallbackReason: error.message || 'Temporary upstream congestion',
    });
  }
};

export const getChatModels = (_req: Request, res: Response) => {
  try {
    const models = getModelStatusList();
    const nvidiaConfigured = isNvidiaConfigured();
    const geminiConfigured = isGeminiConfigured();
    const geminiCandidates = [MODEL_FLASH_DEEP, MODEL_FLASH_FAST, MODEL_FLASH_LITE_PREVIEW, MODEL_FLASH_LATEST];

    const orderedCandidates = [
      ...(nvidiaConfigured ? NVIDIA_FREE_TEXT_MODEL_IDS : []),
      ...(geminiConfigured || !nvidiaConfigured ? geminiCandidates : []),
    ];

    const currentAutoPrimary =
      orderedCandidates.find((id) => !isModelUnavailable(id)) || orderedCandidates[0] || MODEL_FLASH_DEEP;

    const currentNvidiaPrimary =
      (nvidiaConfigured
        ? NVIDIA_FREE_TEXT_MODEL_IDS.find((id) => !isModelUnavailable(id)) || NVIDIA_FREE_TEXT_MODEL_IDS[0]
        : null) || null;

    const currentGeminiPrimary =
      (geminiConfigured
        ? geminiCandidates.find((id) => !isModelUnavailable(id)) || geminiCandidates[0]
        : null) || null;

    const nvidiaWorkingCount = nvidiaConfigured
      ? NVIDIA_FREE_TEXT_MODEL_IDS.filter((id) => !isModelUnavailable(id)).length
      : 0;
    const geminiWorkingCount = geminiConfigured
      ? geminiCandidates.filter((id) => !isModelUnavailable(id)).length
      : 0;

    const isAutoFallenBack = nvidiaConfigured
      ? isModelUnavailable(MODEL_NVIDIA_NEMOTRON_ULTRA)
      : isModelUnavailable(MODEL_FLASH_DEEP);
    const isNvidiaFallenBack = nvidiaConfigured ? isModelUnavailable(MODEL_NVIDIA_NEMOTRON_ULTRA) : false;
    const isGeminiFallenBack = geminiConfigured ? isModelUnavailable(MODEL_FLASH_DEEP) : false;

    res.json({
      models,
      currentAutoPrimary,
      currentNvidiaPrimary,
      currentGeminiPrimary,
      nvidiaWorkingCount,
      nvidiaTotalCount: NVIDIA_FREE_TEXT_MODEL_IDS.length,
      geminiWorkingCount,
      geminiTotalCount: geminiCandidates.length,
      isAutoFallenBack,
      isNvidiaFallenBack,
      isGeminiFallenBack,
      nvidiaConfigured,
      geminiConfigured,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to get models status' });
  }
};

export const resetModelCooldowns = (_req: Request, res: Response) => {
  try {
    clearAllModelQuotas();
    res.json({
      success: true,
      message: 'All AI model cooldown timers (NVIDIA & Gemini) have been cleared.',
      models: getModelStatusList(),
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to reset model cooldowns' });
  }
};

export const speakAiText = async (req: Request, res: Response) => {
  try {
    const { text } = req.body;
    if (!text || typeof text !== 'string') {
      return res.status(400).json({ error: 'Text string is required for speech synthesis' });
    }

    const audioResult = await generateSpeechFromText(text);
    res.json(audioResult);
  } catch (error: any) {
    console.error('TTS error:', error);
    res.status(500).json({ error: error.message || 'Failed to synthesize speech' });
  }
};

export const getLiveVoiceCapabilities = (_req: Request, res: Response) => {
  const websocketSupported = isLiveWebSocketGatewayActive();
  res.json({
    websocketSupported,
    sseVoiceSupported: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    recommendedTransport: websocketSupported ? 'websocket' : 'sse',
    wsPath: '/api/live',
    ticketPath: '/api/chat/live-ticket',
    sseTurnPath: '/api/chat/live-turn',
    voices: LIVE_VOICE_OPTIONS,
  });
};

export const issueLiveVoiceTicketHandler = (req: Request, res: Response) => {
  const userId = (req as any).dbUser?.id || (req as any).userId;
  const sessionId = (req as any).sessionId;
  const permissions = (req as any).userPermissions;
  const experienceTier = (req as any).experienceTier;

  if (!userId || !sessionId) {
    return res.status(401).json({ error: 'Unauthorized: Active authenticated session required.' });
  }
  if (permissions && permissions.canUseAiChat === false) {
    return res.status(403).json({
      error: 'Permission Denied: Your role does not permit live voice AI access.',
      code: 'ROLE_PERMISSION_DENIED',
    });
  }

  const issued = issueLiveVoiceTicket({
    userId,
    sessionId,
    experienceTier,
    canUseAiChat: permissions?.canUseAiChat !== false,
  });
  return res.json(issued);
};

export const streamLiveVoiceTurnHandler = async (req: Request, res: Response) => {
  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  (res as any).flushHeaders?.();

  const writeSse = (payload: unknown) => {
    if (res.writableEnded || abortController.signal.aborted) return;
    try {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch {}
  };

  try {
    const {
      audioBase64,
      audioMimeType,
      text,
      voiceName,
      contextData,
      focusScopes,
      history,
    } = req.body || {};

    await streamLiveVoiceTurn(
      {
        audioBase64,
        audioMimeType,
        text,
        voiceName,
        contextData,
        focusScopes,
        history,
        signal: abortController.signal,
      },
      writeSse,
    );
  } catch (err: any) {
    writeSse({
      type: 'error',
      error: err?.message || 'Unable to process live voice turn.',
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
};
