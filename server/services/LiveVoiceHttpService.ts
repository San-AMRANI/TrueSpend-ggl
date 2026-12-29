import { LiveServerMessage, Modality, Type } from '@google/genai';
import {
  gemini,
  liveAi,
  MODEL_FLASH_DEEP,
  MODEL_FLASH_FAST,
  MODEL_FLASH_LATEST,
  MODEL_FLASH_LITE,
  MODEL_FLASH_TTS,
  MODEL_LIVE,
  MODEL_TRANSCRIBE,
  MODEL_TTS,
  MODEL_NVIDIA_NEMOTRON_ULTRA,
  NVIDIA_FREE_TEXT_MODEL_IDS,
  isGeminiConfigured,
  isNvidiaConfigured,
  isNvidiaModel,
  isModelUnavailable,
  markModelQuotaExhausted,
  markModelTemporaryOverload,
} from './GeminiClient.js';
import {
  callNvidiaChatCompletion,
  stripNvidiaThinkingTags,
} from './NvidiaClient.js';
import {
  LIVE_VOICE_OPTIONS,
  LiveVoiceName,
  buildLiveVoiceSystemInstruction,
} from './LiveVoiceGateway.js';
import { buildWavBytesFromPcm16, LiveSseEvent } from '../../src/lib/liveVoiceHelpers.js';
import {
  LIVE_VOICE_FUNCTION_DECLARATIONS,
  buildServerLiveFinancialContext,
  executeLiveVoiceToolCall,
} from './LiveVoiceActionTools.js';

export interface LiveVoiceTurnInput {
  userId?: string;
  audioBase64?: string;
  audioMimeType?: string;
  text?: string;
  voiceName?: string;
  contextData?: unknown;
  focusScopes?: string[];
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  enableActions?: boolean;
  hydrateServerContext?: boolean;
  signal?: AbortSignal;
}

function stripWavHeaderIfPresent(buf: Buffer): Buffer {
  if (buf.length > 44 && buf.subarray(0, 4).toString('ascii') === 'RIFF') {
    const dataIdx = buf.indexOf(Buffer.from('data'));
    if (dataIdx !== -1 && dataIdx + 8 <= buf.length) {
      const pcmLen = buf.readUInt32LE(dataIdx + 4);
      const start = dataIdx + 8;
      return buf.subarray(start, Math.min(start + pcmLen, buf.length));
    }
    return buf.subarray(44);
  }
  return buf;
}

function normalizeVoiceName(voice?: string): LiveVoiceName {
  if (voice && LIVE_VOICE_OPTIONS.includes(voice as LiveVoiceName)) {
    return voice as LiveVoiceName;
  }
  return 'Zephyr';
}

function buildConversationTailInstruction(
  baseInstruction: string,
  history?: Array<{ role: 'user' | 'assistant'; text: string }>,
): string {
  if (!Array.isArray(history) || history.length === 0) return baseInstruction;
  const recent = history
    .slice(-6)
    .map((h) => `${h.role === 'user' ? 'User' : 'Spex'}: ${String(h.text || '').trim().slice(0, 500)}`)
    .filter(Boolean);
  if (recent.length === 0) return baseInstruction;
  return `${baseInstruction}\n\n## RECENT CONVERSATION CONTEXT\n${recent.join('\n')}`;
}

async function tryGeminiLiveBurstTurn(
  params: {
    userId?: string;
    enableActions?: boolean;
    pcmBuffer?: Buffer;
    textPrompt?: string;
    voiceName: LiveVoiceName;
    systemInstruction: string;
    liveModel?: string;
    signal?: AbortSignal;
  },
  onEvent: (evt: LiveSseEvent) => void,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let emittedAnyOutput = false;
    let activeSession: any = null;

    const INACTIVITY_TIMEOUT_MS = 18_000;
    const MAX_TURN_DURATION_MS = 55_000;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(inactivityTimer);
      clearTimeout(hardCeilingTimer);
      if (params.signal) {
        params.signal.removeEventListener('abort', onAbort);
      }
      if (activeSession) {
        try {
          activeSession.close?.();
        } catch {}
        activeSession = null;
      }
      resolve(ok);
    };

    const onAbort = () => {
      finish(true);
    };

    if (params.signal?.aborted) {
      resolve(true);
      return;
    }
    params.signal?.addEventListener('abort', onAbort, { once: true });

    let inactivityTimer = setTimeout(() => {
      finish(emittedAnyOutput);
    }, INACTIVITY_TIMEOUT_MS);

    const resetInactivityTimer = () => {
      clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        finish(emittedAnyOutput);
      }, INACTIVITY_TIMEOUT_MS);
    };

    const hardCeilingTimer = setTimeout(() => {
      finish(emittedAnyOutput);
    }, MAX_TURN_DURATION_MS);

    const actionsEnabled = Boolean(params.userId) && params.enableActions !== false;

    liveAi.live
      .connect({
        model: params.liveModel || MODEL_LIVE,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: params.voiceName,
              },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          ...(actionsEnabled
            ? { tools: [{ functionDeclarations: LIVE_VOICE_FUNCTION_DECLARATIONS }] }
            : {}),
          systemInstruction: params.systemInstruction,
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (settled) return;
            resetInactivityTimer();

            const functionCalls = message.toolCall?.functionCalls;
            if (functionCalls && functionCalls.length > 0 && params.userId) {
              const userId = params.userId;
              void (async () => {
                const responses = [];
                for (const call of functionCalls) {
                  resetInactivityTimer();
                  const outcome = await executeLiveVoiceToolCall(userId, {
                    name: call.name,
                    args: (call.args || {}) as Record<string, unknown>,
                  });
                  emittedAnyOutput = true;
                  onEvent({
                    type: 'action_executed',
                    actionType: outcome.actionType,
                    summary: outcome.summary,
                    ok: outcome.ok,
                    error: outcome.error,
                  });
                  responses.push({
                    id: call.id,
                    name: call.name,
                    response: outcome,
                  });
                }
                if (!settled && activeSession) {
                  resetInactivityTimer();
                  try {
                    activeSession.sendToolResponse({ functionResponses: responses });
                  } catch (e: any) {
                    console.warn('[LiveVoiceHttp] sendToolResponse error:', e?.message);
                  }
                }
              })();
            }

            const content = message.serverContent;
            if (!content) return;

            if (content.inputTranscription?.text) {
              onEvent({
                type: 'input_transcript',
                text: content.inputTranscription.text,
              });
            }

            if (content.outputTranscription?.text) {
              emittedAnyOutput = true;
              onEvent({
                type: 'output_transcript',
                text: content.outputTranscription.text,
              });
            }

            for (const part of content.modelTurn?.parts ?? []) {
              if ((part as any).thought) continue;
              if (part.inlineData?.data) {
                emittedAnyOutput = true;
                onEvent({
                  type: 'audio',
                  audio: part.inlineData.data,
                  mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                });
              }
              if (part.text) {
                emittedAnyOutput = true;
                onEvent({
                  type: 'text',
                  text: part.text,
                });
              }
            }

            if (content.turnComplete) {
              onEvent({ type: 'turn_complete', turnComplete: true });
              finish(true);
            }
          },
          onerror: () => {
            finish(emittedAnyOutput);
          },
          onclose: () => {
            finish(emittedAnyOutput);
          },
        },
      })
      .then((session) => {
        if (settled || params.signal?.aborted) {
          try {
            session.close?.();
          } catch {}
          return;
        }
        activeSession = session;

        if (params.pcmBuffer && params.pcmBuffer.length > 0) {
          // Stream 16kHz PCM chunks cleanly (~16KB each), then pad 400ms silence + end-of-speech
          const CHUNK_BYTES = 16_384;
          for (let offset = 0; offset < params.pcmBuffer.length; offset += CHUNK_BYTES) {
            const slice = params.pcmBuffer.subarray(
              offset,
              Math.min(offset + CHUNK_BYTES, params.pcmBuffer.length),
            );
            session.sendRealtimeInput({
              audio: {
                data: slice.toString('base64'),
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          }
          // 400ms of 16kHz 16-bit mono silence (12,800 bytes) ensures server VAD finalizes cleanly
          const trailingSilence = Buffer.alloc(12_800);
          session.sendRealtimeInput({
            audio: {
              data: trailingSilence.toString('base64'),
              mimeType: 'audio/pcm;rate=16000',
            },
          });
          session.sendRealtimeInput({ audioStreamEnd: true });
        } else if (params.textPrompt) {
          session.sendRealtimeInput({ text: params.textPrompt });
        } else {
          finish(false);
        }
      })
      .catch(() => {
        finish(emittedAnyOutput);
      });
  });
}

interface SynthesizedVoiceResult {
  pcmBuffer: Buffer;
  mimeType: string;
  model: string;
}

async function synthesizeVoicePcm(
  text: string,
  voiceName: LiveVoiceName,
  signal?: AbortSignal,
): Promise<{ result: SynthesizedVoiceResult | null; failureReason?: string }> {
  const spokenText = text.trim().slice(0, 4000);
  if (!spokenText) return { result: null, failureReason: 'EMPTY_TEXT' };
  if (!isGeminiConfigured()) return { result: null, failureReason: 'GEMINI_KEY_MISSING' };

  const allTtsModels = [MODEL_TTS, MODEL_FLASH_TTS];
  const candidateModels = allTtsModels.filter((m) => !isModelUnavailable(m));
  const modelsToTry = candidateModels.length > 0 ? candidateModels : allTtsModels;
  let lastReason = 'TTS_UNAVAILABLE';

  for (const model of modelsToTry) {
    if (signal?.aborted) return { result: null, failureReason: 'ABORTED' };
    const contents = [{ role: 'user', parts: [{ text: spokenText }] }];
    const config = {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    };

    try {
      const response = await gemini.models.generateContent({
        model,
        contents,
        config,
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const audioParts = parts.filter(
        (p: any) => typeof p?.inlineData?.data === 'string' && p.inlineData.data.length > 0,
      );
      if (audioParts.length > 0) {
        const pcmBuffers = audioParts.map((p: any) =>
          stripWavHeaderIfPresent(Buffer.from(p.inlineData.data, 'base64')),
        );
        const merged = Buffer.concat(pcmBuffers);
        if (merged.length > 0) {
          return {
            result: {
              pcmBuffer: merged,
              mimeType: 'audio/pcm;rate=24000',
              model,
            },
          };
        }
      }

      // If unary returned no inline audio, try streaming TTS (raw L16 PCM)
      const stream = await gemini.models.generateContentStream({
        model,
        contents,
        config,
      });
      const streamChunks: Buffer[] = [];
      for await (const chunk of stream) {
        if (signal?.aborted) break;
        const cParts = chunk.candidates?.[0]?.content?.parts ?? [];
        for (const p of cParts) {
          if (p?.inlineData?.data) {
            streamChunks.push(stripWavHeaderIfPresent(Buffer.from(p.inlineData.data, 'base64')));
          }
        }
      }
      const streamMerged = Buffer.concat(streamChunks);
      if (streamMerged.length > 0) {
        return {
          result: {
            pcmBuffer: streamMerged,
            mimeType: 'audio/pcm;rate=24000',
            model,
          },
        };
      }
    } catch (err: any) {
      const rawMsg = String(err?.message || err || '');
      const msg = rawMsg.toLowerCase();
      lastReason = formatFriendlyGeminiError(err);
      console.warn(`[LiveVoiceHttp] TTS failed on ${model}:`, rawMsg.slice(0, 220));
      if (err?.status === 429 || msg.includes('quota') || msg.includes('resource_exhausted')) {
        markModelQuotaExhausted(model, 1000 * 60 * 60);
      } else if (err?.status === 503 || msg.includes('503') || msg.includes('unavailable')) {
        markModelTemporaryOverload(model, 1000 * 60 * 2);
      }
    }
  }

  return { result: null, failureReason: lastReason };
}

async function runHttpModelAndTtsFallback(
  params: {
    pcmBuffer?: Buffer;
    textPrompt?: string;
    voiceName: LiveVoiceName;
    systemInstruction: string;
    signal?: AbortSignal;
  },
  onEvent: (evt: LiveSseEvent) => void,
): Promise<void> {
  const parts: any[] = [];
  if (params.pcmBuffer && params.pcmBuffer.length > 0) {
    const wavBytes = buildWavBytesFromPcm16(new Uint8Array(params.pcmBuffer), 16000, 1);
    parts.push({
      inlineData: {
        mimeType: 'audio/wav',
        data: Buffer.from(wavBytes).toString('base64'),
      },
    });
    parts.push({
      text: 'Transcribe what the user said in this audio clip and reply thoroughly in natural spoken English (complete, clear explanation matching the question depth, no markdown symbols or bullet formatting) in Spex\'s composed J.A.R.V.I.S.-style persona, naturally addressing the user as "sir". Return JSON with "userTranscript" and "spokenReply".',
    });
  } else if (params.textPrompt) {
    parts.push({
      text: `User message: ${params.textPrompt}\n\nReply thoroughly in natural spoken sentences (complete, well-explained breakdown with real figures, no markdown tables, bullet symbols, or code blocks) in Spex's composed J.A.R.V.I.S.-style persona, naturally addressing the user as "sir". Return JSON with "userTranscript" and "spokenReply".`,
    });
  } else {
    throw new Error('Either spoken audio or a prompt is required.');
  }

  const hasAudio = Boolean(params.pcmBuffer && params.pcmBuffer.length > 0);
  const rawCandidates: string[] = [];
  if (hasAudio) {
    if (isGeminiConfigured()) {
      rawCandidates.push(
        MODEL_FLASH_DEEP,
        MODEL_TRANSCRIBE,
        MODEL_FLASH_LITE,
        MODEL_FLASH_FAST,
        MODEL_FLASH_LATEST,
      );
    }
  } else {
    if (isGeminiConfigured()) {
      rawCandidates.push(
        MODEL_FLASH_DEEP,
        MODEL_FLASH_LITE,
        MODEL_FLASH_FAST,
        MODEL_FLASH_LATEST,
      );
    }
    if (isNvidiaConfigured()) {
      rawCandidates.push(...NVIDIA_FREE_TEXT_MODEL_IDS);
    }
  }
  const allCandidates = Array.from(new Set(rawCandidates));
  const available = allCandidates.filter((m) => !isModelUnavailable(m));
  const candidateModels = available.length > 0 ? available : allCandidates;

  let parsed: { userTranscript?: string; spokenReply?: string } | null = null;
  let lastError: any = null;
  let nvidiaAuthFailed = false;

  for (const model of candidateModels) {
    if (params.signal?.aborted) return;
    if (nvidiaAuthFailed && isNvidiaModel(model)) continue;
    try {
      let raw = '';
      if (isNvidiaModel(model)) {
        raw = await callNvidiaChatCompletion({
          model,
          systemInstruction: params.systemInstruction,
          messages: [
            {
              role: 'user',
              content: `User message: ${params.textPrompt || ''}\n\nReply thoroughly in natural spoken sentences (complete explanation with exact numbers, no markdown tables or code blocks) in Spex's composed J.A.R.V.I.S.-style persona, naturally addressing the user as "sir". Return ONLY valid JSON with {"userTranscript": "...", "spokenReply": "..."}.`,
            },
          ],
          temperature: 0.4,
          maxTokens: 1024,
          jsonMode: true,
          enableThinking: false,
        });
      } else {
        const resp = await gemini.models.generateContent({
          model,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                userTranscript: { type: Type.STRING },
                spokenReply: { type: Type.STRING },
              },
              required: ['spokenReply'],
            },
          },
        });
        raw = (resp.text || '').trim();
      }
      if (raw) {
        const cleaned = stripNvidiaThinkingTags(raw)
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```\s*$/i, '')
          .trim();
        const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
        parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
        if (parsed?.spokenReply) break;
      }
    } catch (err: any) {
      lastError = err;
      const msgLower = String(err?.message || '').toLowerCase();
      if (err?.status === 429 || msgLower.includes('quota') || msgLower.includes('resource_exhausted')) {
        markModelQuotaExhausted(model, 1000 * 60 * 30);
      } else if (err?.status === 503 || err?.status === 404 || msgLower.includes('503') || msgLower.includes('high demand') || msgLower.includes('unavailable') || msgLower.includes('not_found')) {
        markModelTemporaryOverload(model, 1000 * 60 * 2);
      } else if (err?.status === 401 || err?.status === 403 || err?.code === 'NVIDIA_KEY_MISSING') {
        if (isNvidiaModel(model)) nvidiaAuthFailed = true;
      }
    }
  }

  if (!parsed?.spokenReply) {
    throw lastError || new Error('Failed to generate voice response.');
  }

  if (parsed.userTranscript && params.pcmBuffer) {
    onEvent({ type: 'input_transcript', text: parsed.userTranscript.trim() });
  }

  const spokenReply = parsed.spokenReply.trim();
  onEvent({ type: 'output_transcript', text: spokenReply });

  if (params.signal?.aborted) return;

  const ttsOutcome = await synthesizeVoicePcm(spokenReply, params.voiceName, params.signal);
  if (ttsOutcome.result && ttsOutcome.result.pcmBuffer.length > 0 && !params.signal?.aborted) {
    const pcmOut = ttsOutcome.result.pcmBuffer;
    const CHUNK_SIZE = 24_000;
    for (let offset = 0; offset < pcmOut.length; offset += CHUNK_SIZE) {
      const slice = pcmOut.subarray(offset, Math.min(offset + CHUNK_SIZE, pcmOut.length));
      onEvent({
        type: 'audio',
        audio: slice.toString('base64'),
        mimeType: ttsOutcome.result.mimeType,
        model: ttsOutcome.result.model,
      });
    }
  } else if (!params.signal?.aborted) {
    onEvent({
      type: 'audio_status',
      audioAvailable: false,
      reason: ttsOutcome.failureReason || 'TTS_UNAVAILABLE',
    });
  }

  onEvent({ type: 'turn_complete', turnComplete: true });
}

function formatFriendlyGeminiError(err: any): string {
  const raw = String(err?.message || err || '').trim();
  if (!raw) return 'Unable to complete Gemini Live voice turn. Please try again.';
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      const innerMsg = parsed?.error?.message;
      const status = parsed?.error?.status || parsed?.error?.code;
      if (innerMsg) {
        return status ? `${innerMsg} (${status})` : innerMsg;
      }
    } catch {}
  }
  return raw;
}

export async function streamLiveVoiceTurn(
  input: LiveVoiceTurnInput,
  onEvent: (evt: LiveSseEvent) => void,
): Promise<void> {
  if (!isGeminiConfigured() && !isNvidiaConfigured()) {
    onEvent({
      type: 'error',
      error: 'Neither GEMINI_API_KEY nor NVIDIA_API_KEY is configured on the server.',
    });
    return;
  }

  const voiceName = normalizeVoiceName(input.voiceName);
  let resolvedContextData = input.contextData;
  const shouldHydrate =
    Boolean(input.userId) &&
    (input.hydrateServerContext === true ||
      !resolvedContextData ||
      (typeof resolvedContextData === 'string' && !resolvedContextData.trim()));

  if (shouldHydrate && input.userId) {
    try {
      const serverSnapshot = await buildServerLiveFinancialContext(input.userId);
      if (serverSnapshot) {
        resolvedContextData = serverSnapshot;
      }
    } catch (err: any) {
      console.warn('[LiveVoiceHttp] Server context hydration fallback:', err?.message);
    }
  }

  const baseInstruction = buildLiveVoiceSystemInstruction(resolvedContextData, input.focusScopes);
  const systemInstruction = buildConversationTailInstruction(baseInstruction, input.history);

  let pcmBuffer: Buffer | undefined;
  if (typeof input.audioBase64 === 'string' && input.audioBase64.trim()) {
    const cleanB64 = input.audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
    const rawBuf = Buffer.from(cleanB64, 'base64');
    pcmBuffer = stripWavHeaderIfPresent(rawBuf);
  }

  const textPrompt =
    typeof input.text === 'string' && input.text.trim() ? input.text.trim() : undefined;

  if ((!pcmBuffer || pcmBuffer.length === 0) && !textPrompt) {
    onEvent({ type: 'error', error: 'Audio recording or text prompt is required.' });
    return;
  }

  onEvent({ type: 'ready', transport: 'sse', model: MODEL_LIVE, voiceName });

  // 1. Primary: low-latency Gemini 4 Live burst session over SSE (with real action tools)
  let liveOk = false;
  if (isGeminiConfigured()) {
    liveOk = await tryGeminiLiveBurstTurn(
      {
        userId: input.userId,
        enableActions: input.enableActions !== false,
        pcmBuffer,
        textPrompt,
        voiceName,
        systemInstruction,
        liveModel: MODEL_LIVE,
        signal: input.signal,
      },
      onEvent,
    );
  }

  if (liveOk || input.signal?.aborted) {
    return;
  }

  // 2. Fallback: multimodal audio understanding + 24kHz PCM TTS when Live socket is unavailable
  try {
    await runHttpModelAndTtsFallback(
      {
        pcmBuffer,
        textPrompt,
        voiceName,
        systemInstruction,
        signal: input.signal,
      },
      onEvent,
    );
  } catch (err: any) {
    onEvent({
      type: 'error',
      error: formatFriendlyGeminiError(err),
    });
  }
}
