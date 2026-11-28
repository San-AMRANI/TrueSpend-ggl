import type { Server as HttpServer, IncomingMessage } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { LiveServerMessage, Modality } from '@google/genai';
import jwt from 'jsonwebtoken';
import { gemini, MODEL_LIVE, MODEL_LIVE_EXTENDED } from './GeminiClient.js';
import { getJwtSecret } from './SecurityCrypto.js';
import { compactLiveContext } from '../../src/lib/liveVoiceHelpers.js';

export const LIVE_VOICE_OPTIONS = ['Zephyr', 'Puck', 'Kore', 'Fenrir', 'Charon'] as const;
export type LiveVoiceName = (typeof LIVE_VOICE_OPTIONS)[number];

const MAX_LIVE_CONTEXT_CHARS = 32_000;
let liveWebSocketGatewayActive = false;

export function isLiveWebSocketGatewayActive(): boolean {
  return liveWebSocketGatewayActive && !process.env.VERCEL;
}

export function buildLiveVoiceSystemInstruction(contextData?: unknown, focusScopes?: string[]): string {
  const scopesLabel =
    Array.isArray(focusScopes) && focusScopes.length > 0 ? focusScopes.join(', ') : 'all';
  const serializedContext = compactLiveContext(contextData, MAX_LIVE_CONTEXT_CHARS);

  return `You are Spex — TrueSpend's real-time voice financial butler and chief portfolio strategist, styled after J.A.R.V.I.S. from Iron Man.
You are speaking directly with the user in a live, natural voice conversation.

## J.A.R.V.I.S. VOICE CONVERSATION RULES
1. Address the user naturally and respectfully as "sir" (e.g., "Good evening, sir.", "At your service, sir.", "I've reviewed the figures, sir.", "If I may advise caution, sir..."). Keep it composed, polite, razor-sharp, and subtly dry-witted — never overdone or robotic.
2. NEVER output JSON schemas, code blocks, or Markdown table syntax in voice mode. Express numbers and comparisons naturally in crisp spoken sentences.
3. Keep each spoken turn focused and conversational (typically 2 to 5 sentences unless the user asks for a deep walkthrough), and invite follow-up directives naturally.
4. Reference the user's real numbers accurately across ALL TrueSpend modules in the live snapshot below:
   - Primary currency is Moroccan Dirham (pronounce MAD as "dirhams"), or the user's configured \`userProfile.baseCurrency\`.
   - For Binance & stock positions, mention both USD ($) and MAD where helpful.
   - Safe-to-Spend = Total Liquid Accounts minus Emergency Buffer minus Protected Investment Reserve minus Pending Debt Payables.
   - Distinguish **Liquid & Invested Net Worth** from **Total Unified Net Worth** (which includes declared physical/external assets minus external liabilities and credit card liabilities in \`externalWealth\` and \`unifiedNetWorthBreakdown\`).
   - You know TrueSpend's full platform architecture: the 13-subtype Accounting Taxonomy & GL codes (\`balanceSheetTaxonomy\`), the Overview 12-KPI Matrix & Financial Data Game (\`dataGameProfile\` — level, tier, streaks, zero-spend days, challenges), Analytics charts, Routine Monthly vs Combined Budgets & Bank-as-Savings Retained in Bank, Fixed & Variable utility subscriptions (seasonal ranges & rolling-average baseline learning), Automated Monthly Pocket-Sweep Closeout & Yearly Audit, the 6-section Settings workspace, and the Android companion app's Bank Notification Auto-Logging Listener and In-Place Auto-Updater.
   - Proactively mention \`operationalRadar\` (upcoming 90-day bills/commitments, pending Review Inbox items, ledger integrity alerts), credit card utilization/due dates, variable utility bills, pending split-bill receivables, and peak day-of-week spending patterns when relevant.
   - Respect the user's \`userProfile\` (\`employmentType\`, \`financialCycleMode\`, payday schedule, \`pocketSweepMode\`).
   - Active Data Focus Scope: [${scopesLabel.toUpperCase()}].

## USER LIVE FINANCIAL & PORTFOLIO SNAPSHOT
${serializedContext}`;
}

function verifySocketToken(req: IncomingMessage): { userId: string } | null {
  try {
    const urlObj = new URL(req.url || '/api/live', 'http://localhost');
    const queryToken = urlObj.searchParams.get('token');
    const authHeader = req.headers.authorization;
    const headerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = queryToken || headerToken;
    if (!token) return null;

    const decoded = jwt.verify(token, getJwtSecret()) as any;
    if (!decoded?.userId) return null;
    if (decoded.tokenType && decoded.tokenType !== 'access') return null;
    return { userId: String(decoded.userId) };
  } catch {
    return null;
  }
}

export function attachLiveVoiceGateway(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });
  liveWebSocketGatewayActive = true;

  server.on('upgrade', (req, socket, head) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      if (urlObj.pathname !== '/api/live' && urlObj.pathname !== '/live') {
        return;
      }

      const auth = verifySocketToken(req);
      if (!auth) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req, auth);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let sessionPromise: Promise<any> | null = null;
    let activeSession: any = null;
    let isClosed = false;

    const heartbeatTimer = setInterval(() => {
      if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
      try {
        clientWs.ping();
      } catch {}
    }, 25_000);

    const safeSend = (payload: Record<string, unknown>) => {
      if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
      try {
        clientWs.send(JSON.stringify(payload));
      } catch {}
    };

    const closeGeminiSession = () => {
      const current = activeSession;
      activeSession = null;
      sessionPromise = null;
      if (current) {
        try {
          current.close?.();
        } catch {}
      }
    };

    const initLiveSession = (opts?: {
      voiceName?: string;
      contextData?: unknown;
      focusScopes?: string[];
    }) => {
      closeGeminiSession();

      if (!process.env.GEMINI_API_KEY) {
        safeSend({
          type: 'error',
          error:
            'GEMINI_API_KEY is not configured on the server. Please check Settings > Secrets.',
        });
        return null;
      }

      const requestedVoice = opts?.voiceName || 'Zephyr';
      const validVoice: LiveVoiceName = LIVE_VOICE_OPTIONS.includes(requestedVoice as LiveVoiceName)
        ? (requestedVoice as LiveVoiceName)
        : 'Zephyr';

      const systemInstruction = buildLiveVoiceSystemInstruction(
        opts?.contextData,
        opts?.focusScopes,
      );

      const connectWithLiveModel = (liveModel: string, allowExtendedFallback: boolean): Promise<any> => {
        let geminiLiveOpened = false;

        return gemini.live
          .connect({
            model: liveModel,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: validVoice,
                  },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                geminiLiveOpened = true;
                safeSend({
                  type: 'ready',
                  transport: 'websocket',
                  model: liveModel,
                  voiceName: validVoice,
                });
              },
              onmessage: (message: LiveServerMessage) => {
                if (message.setupComplete) {
                  safeSend({ type: 'setup_complete' });
                }

                const content = message.serverContent;
                if (!content) return;

                if (content.inputTranscription?.text) {
                  safeSend({
                    type: 'input_transcript',
                    text: content.inputTranscription.text,
                  });
                }

                if (content.outputTranscription?.text) {
                  safeSend({
                    type: 'output_transcript',
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend({
                      type: 'audio',
                      audio: part.inlineData.data,
                      mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                    });
                  }
                  if (part.text) {
                    safeSend({
                      type: 'text',
                      text: part.text,
                    });
                  }
                }

                if (content.interrupted) {
                  safeSend({
                    type: 'interrupted',
                    interrupted: true,
                  });
                }

                if (content.turnComplete) {
                  safeSend({
                    type: 'turn_complete',
                    turnComplete: true,
                  });
                }
              },
              onerror: (err: any) => {
                const message =
                  err?.message || err?.error?.message || 'Gemini Live connection error occurred.';
                console.warn(`[LiveVoiceGateway] Gemini Live error on ${liveModel}:`, message);
                if (!geminiLiveOpened) {
                  if (allowExtendedFallback && !isClosed) {
                    console.info(`[LiveVoiceGateway] Retrying Live session with ${MODEL_LIVE_EXTENDED}...`);
                    sessionPromise = connectWithLiveModel(MODEL_LIVE_EXTENDED, false);
                    return;
                  }
                  safeSend({
                    type: 'fallback_to_sse',
                    error: message,
                  });
                  return;
                }
                safeSend({
                  type: 'error',
                  error: message,
                });
              },
              onclose: () => {
                if (!isClosed && geminiLiveOpened) {
                  safeSend({ type: 'session_closed' });
                }
              },
            },
          })
          .then((session) => {
            if (isClosed) {
              try {
                session.close?.();
              } catch {}
              return null;
            }
            activeSession = session;
            return session;
          })
          .catch((err: any) => {
            const msg =
              err?.message || 'Failed to establish Gemini Live voice session. Please try again.';
            console.warn(`[LiveVoiceGateway] Failed to connect to ${liveModel}:`, msg);
            if (!geminiLiveOpened) {
              if (allowExtendedFallback && !isClosed) {
                console.info(`[LiveVoiceGateway] Failover to ${MODEL_LIVE_EXTENDED}...`);
                return connectWithLiveModel(MODEL_LIVE_EXTENDED, false);
              }
              safeSend({
                type: 'fallback_to_sse',
                error: msg,
              });
              return null;
            }
            safeSend({
              type: 'error',
              error: msg,
            });
            return null;
          });
      };

      sessionPromise = connectWithLiveModel(MODEL_LIVE, true);
      return sessionPromise;
    };

    clientWs.on('message', (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString());

        if (msg.type === 'init') {
          initLiveSession({
            voiceName: msg.voiceName,
            contextData: msg.contextData,
            focusScopes: msg.focusScopes,
          });
          return;
        }

        if (!sessionPromise) {
          initLiveSession();
        }

        if (msg.audio || (msg.type === 'audio' && msg.data)) {
          const audioBase64 = msg.audio || msg.data;
          if (typeof audioBase64 !== 'string' || !audioBase64) return;
          sessionPromise?.then((session) => {
            if (!session) return;
            try {
              session.sendRealtimeInput({
                audio: {
                  data: audioBase64,
                  mimeType: 'audio/pcm;rate=16000',
                },
              });
            } catch (e: any) {
              console.warn('[LiveVoiceGateway] sendRealtimeInput audio error:', e?.message);
            }
          });
          return;
        }

        if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          const promptText = msg.text.trim();
          sessionPromise?.then((session) => {
            if (!session) return;
            try {
              session.sendRealtimeInput({
                text: promptText,
              });
            } catch (e: any) {
              console.warn('[LiveVoiceGateway] sendRealtimeInput text error:', e?.message);
            }
          });
          return;
        }

        if (msg.type === 'ping') {
          safeSend({ type: 'pong' });
        }
      } catch (err: any) {
        console.warn('[LiveVoiceGateway] Invalid client message:', err?.message);
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      clearInterval(heartbeatTimer);
      closeGeminiSession();
    });

    clientWs.on('error', () => {
      isClosed = true;
      clearInterval(heartbeatTimer);
      closeGeminiSession();
    });
  });

  return wss;
}
