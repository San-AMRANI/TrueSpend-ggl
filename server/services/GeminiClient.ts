import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import {
  MODEL_NVIDIA_NEMOTRON_ULTRA,
  NVIDIA_NIM_FREE_MODELS,
  NVIDIA_FREE_TEXT_MODEL_IDS,
  NVIDIA_FREE_VISION_MODEL_IDS,
  isNvidiaConfigured,
  isNvidiaModel,
  isNvidiaVisionModel,
} from './NvidiaClient.js';

dotenv.config();

const apiKey = process.env.GEMINI_API_KEY;

export const gemini = new GoogleGenAI({
  apiKey: apiKey || '',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated module-scope Live API client (BidiGenerateContent requires v1beta)
export const liveAi = new GoogleGenAI({
  apiKey: apiKey || '',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Model Constants (aligned with @google/genai valid model IDs + NVIDIA NIM)
export const MODEL_FLASH_DEEP = 'gemini-4-hydrogen';           // Premier reasoning & multimodal Flash model
export const MODEL_FLASH_FAST = 'gemini-3-flash-preview';      // High-speed, high-availability resilient model
export const MODEL_FLASH_LITE = 'gemini-3.1-flash-lite';       // High-throughput 500 requests/day model
export const MODEL_FLASH_LITE_PREVIEW = 'gemini-3.1-flash-lite'; // High-throughput fast model
export const MODEL_FLASH_LATEST = 'gemini-2.5-flash';          // Standard reliable fallback
export const MODEL_TRANSCRIBE = 'gemini-3.5-transcribe';       // Dedicated speech-to-text transcription model
export const MODEL_TTS = 'gemini-3.8-flash-lite-tts';          // Primary low-latency TTS
export const MODEL_FLASH_TTS = 'gemini-3.8-flash-tts';         // Standard Flash TTS fallback
export const MODEL_LIVE = 'gemini-4-live';                     // Real-time bidirectional voice & vision (Live API)
export const MODEL_LIVE_EXTENDED = 'gemini-4-live';            // Unified Live API model alias

export {
  MODEL_NVIDIA_NEMOTRON_ULTRA,
  NVIDIA_NIM_FREE_MODELS,
  NVIDIA_FREE_TEXT_MODEL_IDS,
  NVIDIA_FREE_VISION_MODEL_IDS,
  isNvidiaConfigured,
  isNvidiaModel,
  isNvidiaVisionModel,
};

export const PRIMARY_GEMINI_MODEL = MODEL_FLASH_FAST;
export const FALLBACK_GEMINI_MODEL = MODEL_FLASH_DEEP;

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export interface ModelCatalogEntry {
  id: string;
  provider: 'nvidia' | 'gemini';
  name: string;
  badge: string;
  dailyQuota: number | string;
  rpm: number;
  supportsVision?: boolean;
  description: string;
  recommendedFor: string;
  isAvailable: boolean;
  isExhausted: boolean;
  cooldownRemainingSeconds: number;
}

export const SUPPORTED_MODELS_METADATA: Array<Omit<ModelCatalogEntry, 'isAvailable' | 'isExhausted' | 'cooldownRemainingSeconds'>> = [
  ...NVIDIA_NIM_FREE_MODELS.map((m) => ({
    id: m.id,
    provider: 'nvidia' as const,
    name: m.name,
    badge: m.badge,
    dailyQuota: m.dailyQuota,
    rpm: m.rpm,
    supportsVision: m.supportsVision,
    description: m.description,
    recommendedFor: m.recommendedFor,
  })),
  {
    id: MODEL_FLASH_DEEP,
    provider: 'gemini',
    name: 'Gemini 4 Flash (Hydrogen)',
    badge: 'Deep Intelligence',
    dailyQuota: 50,
    rpm: 10,
    supportsVision: true,
    description: 'Premier multimodal model with deep financial reasoning, simulation, and comprehensive audits.',
    recommendedFor: 'Complex financial queries, receipt vision & deep reviews',
  },
  {
    id: MODEL_FLASH_FAST,
    provider: 'gemini',
    name: 'Gemini 3 Flash',
    badge: 'High Availability',
    dailyQuota: 500,
    rpm: 15,
    supportsVision: true,
    description: 'Ultra-fast multimodal model with strong uptime resilience and receipt vision support.',
    recommendedFor: 'Fast responses, multimodal receipts & instant failover',
  },
  {
    id: MODEL_FLASH_LITE,
    provider: 'gemini',
    name: 'Gemini 3.1 Flash Lite',
    badge: '500 Requests/Day',
    dailyQuota: 500,
    rpm: 15,
    supportsVision: true,
    description: 'High-throughput, ultra-fast model with massive daily quota allowance.',
    recommendedFor: 'Frequent chat, rapid logs, and continuous day-to-day queries',
  },
  {
    id: MODEL_FLASH_LATEST,
    provider: 'gemini',
    name: 'Gemini 2.5 Flash',
    badge: 'Reliable Fallback',
    dailyQuota: 100,
    rpm: 10,
    supportsVision: true,
    description: 'Standard stable release fallback model for high reliability and general finance tasks.',
    recommendedFor: 'General usage & redundant failover',
  },
];

// ── In-Memory Quota & Overload Monitors ───────────────────────────────────
// Tracks when a model returns a 429 (Quota/Rate Limit) or 503 (Overload/High Demand)
// so requests dynamically route around degraded endpoints without user lag.
const quotaCooldownMap: Map<string, number> = new Map();
const overloadCooldownMap: Map<string, number> = new Map();

export function isModelQuotaExhausted(model: string): boolean {
  const expiry = quotaCooldownMap.get(model);
  if (!expiry) return false;
  if (Date.now() > expiry) {
    quotaCooldownMap.delete(model);
    return false;
  }
  return true;
}

export function isModelOverloaded(model: string): boolean {
  const expiry = overloadCooldownMap.get(model);
  if (!expiry) return false;
  if (Date.now() > expiry) {
    overloadCooldownMap.delete(model);
    return false;
  }
  return true;
}

export function isModelUnavailable(model: string): boolean {
  return isModelQuotaExhausted(model) || isModelOverloaded(model);
}

export function getModelCooldownRemainingSeconds(model: string): number {
  const quotaExpiry = quotaCooldownMap.get(model) || 0;
  const overloadExpiry = overloadCooldownMap.get(model) || 0;
  const maxExpiry = Math.max(quotaExpiry, overloadExpiry);
  if (!maxExpiry) return 0;
  const remaining = Math.ceil((maxExpiry - Date.now()) / 1000);
  return remaining > 0 ? remaining : 0;
}

export function markModelQuotaExhausted(model: string, cooldownDurationMs = 1000 * 60 * 30): void {
  quotaCooldownMap.set(model, Date.now() + cooldownDurationMs);
  console.warn(`[QuotaMonitor] Model ${model} marked as quota-exhausted for ${Math.round(cooldownDurationMs / 60000)}m`);
}

export function markModelTemporaryOverload(model: string, cooldownDurationMs = 1000 * 60 * 2): void {
  overloadCooldownMap.set(model, Date.now() + cooldownDurationMs);
  console.warn(`[OverloadMonitor] Model ${model} marked as temporarily overloaded (503) for ${Math.round(cooldownDurationMs / 1000)}s`);
}

export function clearModelQuota(model: string): void {
  quotaCooldownMap.delete(model);
  overloadCooldownMap.delete(model);
}

export function clearAllModelQuotas(): void {
  quotaCooldownMap.clear();
  overloadCooldownMap.clear();
}

export function getModelStatusList(): ModelCatalogEntry[] {
  const nvidiaReady = isNvidiaConfigured();
  const geminiReady = isGeminiConfigured();
  return SUPPORTED_MODELS_METADATA.map((m) => {
    const isExhausted = isModelUnavailable(m.id);
    const cooldownRemainingSeconds = getModelCooldownRemainingSeconds(m.id);
    return {
      ...m,
      isAvailable: m.provider === 'nvidia' ? nvidiaReady : geminiReady,
      isExhausted,
      cooldownRemainingSeconds,
    };
  });
}

