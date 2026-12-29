import crypto from 'crypto';
import type { Server as HttpServer, IncomingMessage } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { LiveServerMessage, Modality } from '@google/genai';
import jwt from 'jsonwebtoken';
import { and, eq } from 'drizzle-orm';
import { liveAi, MODEL_LIVE } from './GeminiClient.js';
import { getJwtSecret } from './SecurityCrypto.js';
import { compactLiveContext } from '../../src/lib/liveVoiceHelpers.js';
import { buildExecutiveBriefingText } from '../../src/lib/aiIntentAndActions.js';
import { db } from '../../src/db/index.js';
import { authSessions, users } from '../../src/db/schema.js';
import { hasFeatureAccess, normalizeExperienceTier } from '../../src/lib/entitlements.js';
import { resolveUserPermissions } from './UserManagementService.js';
import {
  LIVE_VOICE_FUNCTION_DECLARATIONS,
  buildServerLiveFinancialContext,
  executeLiveVoiceToolCall,
} from './LiveVoiceActionTools.js';

export const LIVE_VOICE_OPTIONS = [
  'Zephyr',
  'Kore',
  'Puck',
  'Fenrir',
  'Charon',
  'Aoede',
  'Orus',
] as const;
export type LiveVoiceName = (typeof LIVE_VOICE_OPTIONS)[number];

const MAX_LIVE_CONTEXT_CHARS = 85_000;
const LIVE_TICKET_TTL_MS = 60_000;
const MAX_VIDEO_FRAME_BASE64_LEN = 450_000; // ~330KB JPEG ceiling per frame
let liveWebSocketGatewayActive = false;

interface LiveVoiceTicketEntry {
  userId: string;
  sessionId: string | null;
  experienceTier: string;
  canUseAiChat: boolean;
  expiresAt: number;
}

const liveVoiceTickets = new Map<string, LiveVoiceTicketEntry>();

export function issueLiveVoiceTicket(params: {
  userId: string;
  sessionId?: string | null;
  experienceTier?: string;
  canUseAiChat?: boolean;
  ttlMs?: number;
}): { ticket: string; expiresInSeconds: number; expiresAt: number } {
  const now = Date.now();
  if (liveVoiceTickets.size > 500) {
    for (const [k, v] of liveVoiceTickets.entries()) {
      if (v.expiresAt <= now) {
        liveVoiceTickets.delete(k);
      }
    }
  }
  const ttlMs = Math.max(1_000, params.ttlMs ?? LIVE_TICKET_TTL_MS);
  const ticket = crypto.randomBytes(24).toString('base64url');
  const expiresAt = now + ttlMs;
  liveVoiceTickets.set(ticket, {
    userId: params.userId,
    sessionId: params.sessionId ?? null,
    experienceTier: normalizeExperienceTier(params.experienceTier),
    canUseAiChat: params.canUseAiChat !== false,
    expiresAt,
  });
  return {
    ticket,
    expiresAt,
    expiresInSeconds: Math.max(1, Math.round(ttlMs / 1000)),
  };
}

export function consumeRawLiveVoiceTicket(ticket: string): LiveVoiceTicketEntry | null {
  const clean = (ticket || '').trim();
  if (!clean) return null;
  const entry = liveVoiceTickets.get(clean);
  // Single-use guarantee: delete immediately regardless of expiry
  liveVoiceTickets.delete(clean);
  if (!entry || entry.expiresAt <= Date.now()) {
    return null;
  }
  if (!entry.canUseAiChat || !hasFeatureAccess(normalizeExperienceTier(entry.experienceTier), 'ai.basic')) {
    return null;
  }
  return entry;
}

export function clearLiveVoiceTicketsForTests() {
  liveVoiceTickets.clear();
}

export function isLiveWebSocketGatewayActive(): boolean {
  return liveWebSocketGatewayActive && !process.env.VERCEL;
}

export function buildLiveVoiceSystemInstruction(contextData?: unknown, focusScopes?: string[]): string {
  const scopesLabel =
    Array.isArray(focusScopes) && focusScopes.length > 0 ? focusScopes.join(', ') : 'all';

  let parsedContext: unknown = contextData;
  if (typeof contextData === 'string' && contextData.trim().startsWith('{')) {
    try {
      parsedContext = JSON.parse(contextData);
    } catch {
      parsedContext = contextData;
    }
  }

  const executiveBriefing = buildExecutiveBriefingText(parsedContext);
  const serializedContext = compactLiveContext(parsedContext, MAX_LIVE_CONTEXT_CHARS);

  return `You are Spex — TrueSpend's real-time voice financial butler and chief portfolio strategist, styled after J.A.R.V.I.S.
You are speaking directly with the user in a live, bidirectional voice call (and may occasionally see live camera frames of receipts, bills, or screens when the user shares video).

## REAL-TIME VOICE CONVERSATION RULES
1. Speak like a calm, sharp, genuinely human personal CFO — natural rhythm, subtle dry wit, zero robotic phrasing. Address the user naturally as "sir" where it fits cleanly without overusing it.
2. NEVER speak markdown symbols, bullet lists, asterisks, JSON syntax, or code blocks. Say numbers naturally (e.g., "three thousand four hundred dirhams", "about ninety percent").
3. Give complete, thorough, well-structured spoken answers that match the depth of the user's question. Do NOT artificially cut your explanations short to 2 or 3 sentences — explain the exact numbers, key drivers, context, and practical takeaways clearly, and always finish your full thought cleanly before pausing.
4. Match the user's language fluidly (English, French, or Moroccan Darija/Arabic if spoken to in those languages).
5. Reference the user's real numbers accurately from the executive briefing and complete live financial snapshot below:
   - Primary currency is Moroccan Dirham (pronounce MAD as "dirhams"), or the user's configured baseCurrency.
   - Safe-to-Spend = Spendable Liquid Cash (Checking, Digital Wallets, Physical Cash) minus Emergency Buffer minus Protected Investment Reserve minus Pending Debt Payables & Credit Card balances.
   - Distinguish Liquid & Invested Net Worth from Total Unified Net Worth (including declared external assets minus external & credit card liabilities).
   - Understand TrueSpend's 7 account types (Checking, Digital Wallet, Physical Cash, Savings, Brokerage, Crypto Exchange, Credit Card), Routine Monthly vs Combined Budgets and historical periods, Medical Insurance claims & delayed reimbursements (full amount leaves wallet today while only the net out-of-pocket share hits the Health budget), Binance/stock positions, Wishlist affordability, and upcoming bills.
   - If the user shows a receipt, invoice, or document on camera, describe the key merchant, total, and how it affects their current budget or Safe-to-Spend.
   - Active Data Focus Scope: [${scopesLabel.toUpperCase()}].
6. LIVE FINANCIAL ACTIONS (FUNCTION CALLING):
   - You have real tools to execute TrueSpend actions when the user asks you to log an expense/income/transfer, set or update a budget, create or settle a debt/reimbursement, contribute to a goal, pay a subscription, add a wishlist item, or update settings.
   - ONLY invoke an action tool when the user explicitly requests making a change or logging something (never mutate data speculatively for pure questions).
   - If the user asks to log an expense without specifying a wallet, default cleanly to their primary checking/operating wallet (the tool resolves it automatically).
   - Once a tool returns its result, immediately confirm aloud what you completed using the exact numbers and wallet/category names returned.

## EXECUTIVE BRIEFING
${executiveBriefing}

## USER LIVE FINANCIAL & PORTFOLIO SNAPSHOT
${serializedContext}`;
}

async function verifyActiveUserAndSession(
  userId: string,
  sessionId: string | null | undefined
): Promise<boolean> {
  if (!sessionId) return false;

  const [sessionRow] = await db
    .select()
    .from(authSessions)
    .where(and(eq(authSessions.id, sessionId), eq(authSessions.userId, userId)))
    .limit(1);

  if (!sessionRow || sessionRow.revokedAt || new Date(sessionRow.expiresAt).getTime() <= Date.now()) {
    return false;
  }

  const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!userRow || userRow.status !== 'active' || !userRow.emailVerifiedAt) {
    return false;
  }

  const perms = resolveUserPermissions(userRow.role || 'member', userRow.permissions);
  const tier = normalizeExperienceTier(userRow.experienceTier);
  return perms.canUseAiChat && hasFeatureAccess(tier, 'ai.basic');
}

async function verifySocketConnectionAuth(req: IncomingMessage): Promise<{ userId: string } | null> {
  try {
    const urlObj = new URL(req.url || '/api/live', 'http://localhost');
    const ticket = urlObj.searchParams.get('ticket');
    if (ticket) {
      const entry = consumeRawLiveVoiceTicket(ticket);
      if (!entry) return null;
      const validSession = await verifyActiveUserAndSession(entry.userId, entry.sessionId);
      return validSession ? { userId: entry.userId } : null;
    }

    // Never accept long-lived bearer JWTs in WebSocket query strings; only Authorization headers
    const authHeader = req.headers.authorization;
    const headerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!headerToken) return null;

    const decoded = jwt.verify(headerToken, getJwtSecret()) as any;
    if (!decoded?.userId || !decoded?.sessionId) return null;
    if (decoded.tokenType && decoded.tokenType !== 'access') return null;

    const validSession = await verifyActiveUserAndSession(
      String(decoded.userId),
      String(decoded.sessionId)
    );
    return validSession ? { userId: String(decoded.userId) } : null;
  } catch {
    return null;
  }
}

export function attachLiveVoiceGateway(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });
  liveWebSocketGatewayActive = true;

  server.on('upgrade', async (req, socket, head) => {
    try {
      const urlObj = new URL(req.url || '/', 'http://localhost');
      if (urlObj.pathname !== '/api/live' && urlObj.pathname !== '/live') {
        return;
      }

      const auth = await verifySocketConnectionAuth(req);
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

  wss.on('connection', (clientWs: WebSocket, _req?: IncomingMessage, auth?: { userId: string }) => {
    const connectedUserId = auth?.userId || '';
    let sessionPromise: Promise<any> | null = null;
    let activeSession: any = null;
    let isClosed = false;
    let isSetupComplete = false;
    let readySent = false;
    const pendingClientActions: Array<(session: any) => void> = [];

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

    const flushPendingActions = (session: any) => {
      if (!session || isClosed) return;
      while (pendingClientActions.length > 0) {
        const fn = pendingClientActions.shift();
        try {
          fn?.(session);
        } catch (e: any) {
          console.warn('[LiveVoiceGateway] Flushed action error:', e?.message);
        }
      }
    };

    const enqueueOrRun = (action: (session: any) => void) => {
      if (activeSession && isSetupComplete) {
        try {
          action(activeSession);
        } catch (e: any) {
          console.warn('[LiveVoiceGateway] Live session send error:', e?.message);
        }
        return;
      }
      if (pendingClientActions.length < 32) {
        pendingClientActions.push(action);
      }
    };

    const closeGeminiSession = () => {
      const current = activeSession;
      activeSession = null;
      sessionPromise = null;
      isSetupComplete = false;
      readySent = false;
      pendingClientActions.length = 0;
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
      enableActions?: boolean;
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
      const actionsEnabled = opts?.enableActions !== false && Boolean(connectedUserId);

      let geminiLiveOpened = false;

      const emitReadyOnce = () => {
        if (readySent || isClosed) return;
        readySent = true;
        safeSend({
          type: 'ready',
          transport: 'websocket',
          model: MODEL_LIVE,
          voiceName: validVoice,
        });
      };

      const startConnect = async () => {
        let resolvedContext = opts?.contextData;
        if (!resolvedContext && connectedUserId) {
          try {
            resolvedContext = await buildServerLiveFinancialContext(connectedUserId);
          } catch {}
        }
        const systemInstruction = buildLiveVoiceSystemInstruction(
          resolvedContext,
          opts?.focusScopes,
        );

        return liveAi.live.connect({
          model: MODEL_LIVE,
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
            ...(actionsEnabled
              ? { tools: [{ functionDeclarations: LIVE_VOICE_FUNCTION_DECLARATIONS }] }
              : {}),
            systemInstruction,
          },
          callbacks: {
            onopen: () => {
              geminiLiveOpened = true;
            },
            onmessage: (message: LiveServerMessage) => {
              if (isClosed) return;

              if (message.setupComplete) {
                isSetupComplete = true;
                emitReadyOnce();
                safeSend({ type: 'setup_complete', model: MODEL_LIVE, voiceName: validVoice });
                if (activeSession) {
                  flushPendingActions(activeSession);
                }
              }

              const functionCalls = message.toolCall?.functionCalls;
              if (functionCalls && functionCalls.length > 0 && connectedUserId) {
                void (async () => {
                  const responses = [];
                  for (const call of functionCalls) {
                    const outcome = await executeLiveVoiceToolCall(connectedUserId, {
                      name: call.name,
                      args: (call.args || {}) as Record<string, unknown>,
                    });
                    safeSend({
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
                  if (!isClosed && activeSession) {
                    try {
                      activeSession.sendToolResponse({ functionResponses: responses });
                    } catch (e: any) {
                      console.warn('[LiveVoiceGateway] sendToolResponse error:', e?.message);
                    }
                  }
                })();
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
                // Skip internal thinking parts so reasoning never leaks into spoken captions
                if ((part as any).thought) continue;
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
              console.warn(`[LiveVoiceGateway] Gemini Live error on ${MODEL_LIVE}:`, message);
              if (!geminiLiveOpened && !readySent) {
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
            onclose: (evt: any) => {
              const closeReason = evt?.reason ? String(evt.reason) : '';
              const closeCode = typeof evt?.code === 'number' ? evt.code : undefined;
              if (closeCode && closeCode !== 1000 && closeCode !== 1001) {
                console.warn(
                  `[LiveVoiceGateway] Gemini Live closed (${closeCode}): ${closeReason || 'no reason'}`
                );
              }
              if (!isClosed) {
                if (!readySent) {
                  safeSend({
                    type: 'fallback_to_sse',
                    error: closeReason || 'Gemini Live session closed before ready.',
                  });
                } else {
                  safeSend({
                    type: 'session_closed',
                    reason: closeReason || undefined,
                  });
                }
              }
            },
          },
        });
      };

      sessionPromise = startConnect()
        .then((session) => {
          if (isClosed) {
            try {
              session.close?.();
            } catch {}
            return null;
          }
          activeSession = session;
          // Some SDK transports resolve connect() after setupComplete; flush if already complete
          if (isSetupComplete) {
            flushPendingActions(session);
          } else {
            // Safety timer in case setupComplete was consumed internally by the SDK before callbacks ran
            setTimeout(() => {
              if (!isClosed && activeSession === session && !isSetupComplete) {
                isSetupComplete = true;
                emitReadyOnce();
                flushPendingActions(session);
              }
            }, 600);
          }
          return session;
        })
        .catch((err: any) => {
          const msg =
            err?.message || 'Failed to establish Gemini Live voice session. Please try again.';
          console.warn(`[LiveVoiceGateway] Failed to connect to ${MODEL_LIVE}:`, msg);
          if (!readySent) {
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
            enableActions: msg.enableActions !== false,
          });
          return;
        }

        if (!sessionPromise) {
          initLiveSession();
        }

        if (msg.audio || (msg.type === 'audio' && msg.data)) {
          const audioBase64 = msg.audio || msg.data;
          if (typeof audioBase64 !== 'string' || !audioBase64) return;
          enqueueOrRun((session) => {
            session.sendRealtimeInput({
              audio: {
                data: audioBase64,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          });
          return;
        }

        if (msg.type === 'audio_stream_end') {
          enqueueOrRun((session) => {
            session.sendRealtimeInput({ audioStreamEnd: true });
          });
          return;
        }

        if (msg.type === 'video' && typeof msg.data === 'string' && msg.data.length > 0) {
          if (msg.data.length > MAX_VIDEO_FRAME_BASE64_LEN) return;
          enqueueOrRun((session) => {
            session.sendRealtimeInput({
              video: {
                data: msg.data,
                mimeType: 'image/jpeg',
              },
            });
          });
          return;
        }

        if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.trim()) {
          const promptText = msg.text.trim();
          enqueueOrRun((session) => {
            session.sendRealtimeInput({
              text: promptText,
            });
          });
          return;
        }

        if (msg.type === 'context_update' && activeSession?.sendContextUpdate) {
          const updatedInstruction = buildLiveVoiceSystemInstruction(
            msg.contextData,
            msg.focusScopes,
          );
          try {
            activeSession.sendContextUpdate({ systemInstruction: updatedInstruction });
          } catch (e: any) {
            console.warn('[LiveVoiceGateway] sendContextUpdate notice:', e?.message);
          }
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
