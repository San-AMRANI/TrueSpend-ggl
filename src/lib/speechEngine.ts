/**
 * Robust Client-Side Speech & Audio Engine for TrueSpend
 *
 * Routes speech through the on-device mesm-tts WebAssembly streaming engine by default
 * (zero server inference, real-time AudioWorklet streaming) with seamless fallback to
 * browser SpeechSynthesis and Blob URL playback.
 */

import {
  loadVoiceSettings,
  type MesmVoiceId,
  type SpeechEngineMode,
} from './voiceSettings';
import { mesmTts } from './mesmTtsEngine';

// Global registry to prevent V8 garbage collector from terminating SpeechSynthesis mid-utterance
declare global {
  interface Window {
    __truespend_active_utterances?: SpeechSynthesisUtterance[];
    __truespend_speech_heartbeat?: ReturnType<typeof setInterval> | null;
  }
}

if (typeof window !== 'undefined') {
  window.__truespend_active_utterances = window.__truespend_active_utterances || [];
}

/**
 * Sanitizes markdown, markdown tables, financial symbols, and emojis for natural spoken text.
 */
export function cleanTextForSpeech(raw: string): string {
  if (!raw) return '';
  return raw
    // Remove code blocks
    .replace(/```[\s\S]*?```/g, '')
    // Remove inline code
    .replace(/`([^`]+)`/g, '$1')
    // Remove image tags
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
    // Convert links [Text](url) -> Text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Remove table divider rows (e.g. |---|---|)
    .replace(/^\|?[\s-:]+\|[\s-:]+\|?$/gm, '')
    // Convert table rows into natural spoken phrasing: | Groceries | 1200 MAD | Within budget |
    .replace(/\|([^\n|]+)\|([^\n|]+)\|([^\n|]+)?\|?/g, (_match, c1, c2, c3) => {
      const p1 = (c1 || '').trim();
      const p2 = (c2 || '').trim();
      const p3 = (c3 || '').trim();
      if (!p1 || p1.includes('---')) return '';
      return `${p1}: ${p2}${p3 ? `, ${p3}` : ''}. `;
    })
    // Remove single stray pipes
    .replace(/\|/g, ', ')
    // Remove headers (#, ##, ###)
    .replace(/^#{1,6}\s+/gm, '')
    // Remove bullet points at line starts
    .replace(/^[-*•]\s+/gm, '')
    // Remove bold, italic, strikethrough, blockquotes
    .replace(/[*_~>]/g, '')
    // Natural spoken equivalents for TrueSpend terms, currencies & symbols
    .replace(/\bTrueSpend\b/g, 'True Spend')
    .replace(/\bSpex\b/gi, 'Specks')
    .replace(/\bMAD\b/gi, 'dirhams')
    .replace(/(\d+(?:[.,]\d+)?)\s*%/g, '$1 percent')
    .replace(/→/g, ' to ')
    .replace(/·/g, ', ')
    .replace(/&/g, ' and ')
    // Replace math symbols with spoken words
    .replace(/\+/g, 'plus ')
    .replace(/(?<=\s)-(?=\d)/g, 'minus ')
    // Strip emojis and miscellaneous symbols
    .replace(
      /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{FE00}-\u{FE0F}]/gu,
      '',
    )
    // Normalize punctuation and whitespace
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/([.,!?;:])\1+/g, '$1')
    .trim();
}

/**
 * Splits text into small, natural spoken chunks (<= 160 chars) to prevent
 * Chromium's 15-second SpeechSynthesis timeout and audio stutter.
 */
export function splitIntoSpeechChunks(text: string, maxChunkLength = 160): string[] {
  const cleaned = cleanTextForSpeech(text);
  if (!cleaned) return [];
  if (cleaned.length <= maxChunkLength) return [cleaned];

  const rawSegments = cleaned.match(/[^.!?\n]+[.!?\n]+|[^.!?\n]+$/g) || [cleaned];
  const chunks: string[] = [];
  let current = '';

  for (const seg of rawSegments) {
    const trimmed = seg.trim();
    if (!trimmed) continue;

    if (trimmed.length > maxChunkLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const subParts = trimmed.match(/[^,;:—]+[,;:—]+|[^,;:—]+$/g) || [trimmed];
      for (const sub of subParts) {
        const subTrimmed = sub.trim();
        if (!subTrimmed) continue;
        if ((current + ' ' + subTrimmed).trim().length <= maxChunkLength) {
          current = (current + ' ' + subTrimmed).trim();
        } else {
          if (current) chunks.push(current);
          current = subTrimmed;
        }
      }
    } else if ((current + ' ' + trimmed).trim().length <= maxChunkLength) {
      current = (current + ' ' + trimmed).trim();
    } else {
      if (current) chunks.push(current);
      current = trimmed;
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

function deferSpeechCallback(fn?: () => void): void {
  if (!fn) return;
  if (typeof queueMicrotask === 'function') {
    queueMicrotask(fn);
  } else {
    Promise.resolve().then(fn).catch(() => {});
  }
}

/**
 * Plays base64 WAV or audio via Blob Object URLs.
 */
export function playAudioBlob(
  base64Audio: string,
  mimeType = 'audio/wav',
  options?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (err: unknown) => void;
  },
): { stop: () => void; audio: HTMLAudioElement } {
  let cleanedUp = false;
  let objectUrl = '';

  try {
    const binaryString = window.atob(base64Audio);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
    objectUrl = URL.createObjectURL(blob);
  } catch (err) {
    deferSpeechCallback(() => options?.onError?.(err));
    const dummyAudio = new Audio();
    return { stop: () => {}, audio: dummyAudio };
  }

  const audio = new Audio(objectUrl);

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // ignore
    }
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
  };

  audio.onended = () => {
    cleanup();
    options?.onEnd?.();
  };

  audio.onerror = (e) => {
    cleanup();
    options?.onError?.(e);
  };

  audio
    .play()
    .then(() => options?.onStart?.())
    .catch((err) => {
      cleanup();
      options?.onError?.(err);
    });

  return {
    audio,
    stop: () => {
      cleanup();
      options?.onEnd?.();
    },
  };
}

/**
 * Browser SpeechSynthesis player with chunk chaining, GC protection,
 * and Chrome keep-alive heartbeat (used when Browser engine is selected or as fallback).
 */
export function playBrowserSpeech(
  text: string,
  options?: {
    rate?: number;
    pitch?: number;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (err: unknown) => void;
  },
): () => void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    deferSpeechCallback(() => options?.onError?.(new Error('SpeechSynthesis not supported')));
    return () => {};
  }

  window.speechSynthesis.cancel();
  if (window.__truespend_speech_heartbeat) {
    clearInterval(window.__truespend_speech_heartbeat);
    window.__truespend_speech_heartbeat = null;
  }
  window.__truespend_active_utterances = [];

  const chunks = splitIntoSpeechChunks(text, 160);
  if (chunks.length === 0) {
    deferSpeechCallback(() => options?.onEnd?.());
    return () => {};
  }

  let currentIndex = 0;
  let isCancelled = false;

  const stop = () => {
    if (isCancelled) return;
    isCancelled = true;
    if (window.__truespend_speech_heartbeat) {
      clearInterval(window.__truespend_speech_heartbeat);
      window.__truespend_speech_heartbeat = null;
    }
    window.__truespend_active_utterances = [];
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    options?.onEnd?.();
  };

  window.__truespend_speech_heartbeat = setInterval(() => {
    if (isCancelled) return;
    if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
      window.speechSynthesis.pause();
      window.speechSynthesis.resume();
    }
  }, 8000);

  const speakNext = () => {
    if (isCancelled) return;

    if (currentIndex >= chunks.length) {
      if (window.__truespend_speech_heartbeat) {
        clearInterval(window.__truespend_speech_heartbeat);
        window.__truespend_speech_heartbeat = null;
      }
      window.__truespend_active_utterances = [];
      options?.onEnd?.();
      return;
    }

    const chunk = chunks[currentIndex];
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.rate = options?.rate ?? 1.0;
    utterance.pitch = options?.pitch ?? 1.0;

    const voices = window.speechSynthesis.getVoices();
    const englishVoices = voices.filter((v) => /^en([-_]|$)/i.test(v.lang));
    const pool = englishVoices.length > 0 ? englishVoices : voices;
    if (pool.length > 0) {
      const preferred =
        pool.find((v) => /natural|google|daniel|samantha|aria|jenny/i.test(v.name)) || pool[0];
      utterance.voice = preferred;
    }

    window.__truespend_active_utterances?.push(utterance);

    let startedThisChunk = false;
    let chunkStallTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      if (!isCancelled && !startedThisChunk && !window.speechSynthesis.speaking) {
        stop();
      }
    }, 1500);

    const clearStallTimer = () => {
      if (chunkStallTimer) {
        clearTimeout(chunkStallTimer);
        chunkStallTimer = null;
      }
    };

    utterance.onstart = () => {
      startedThisChunk = true;
      clearStallTimer();
      if (currentIndex === 0) {
        options?.onStart?.();
      }
    };

    utterance.onend = () => {
      clearStallTimer();
      if (isCancelled) return;
      currentIndex++;
      speakNext();
    };

    utterance.onerror = (event) => {
      clearStallTimer();
      if (isCancelled) return;
      if (event.error === 'interrupted' || event.error === 'canceled') {
        stop();
        return;
      }
      currentIndex++;
      speakNext();
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      clearStallTimer();
      stop();
    }
  };

  speakNext();
  return stop;
}

export interface SpeakTextOptions {
  voiceId?: MesmVoiceId;
  speed?: number;
  engine?: SpeechEngineMode;
  requireUserGesture?: boolean;
  onLoading?: () => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: unknown) => void;
  onMetrics?: (metrics: {
    audioSeconds: number;
    firstAudioMs: number;
    synthMs: number;
    voiceId: MesmVoiceId;
  }) => void;
}

let activeStopHandle: (() => void) | null = null;

/**
 * Immediately halts any active AI speech playback (mesm-tts WASM or browser SpeechSynthesis).
 */
export function stopAllSpeech(): void {
  if (activeStopHandle) {
    const fn = activeStopHandle;
    activeStopHandle = null;
    try {
      fn();
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined') {
    mesmTts.stop();
  }
}

/**
 * Primary unified speech API for TrueSpend.
 * Streams real-time on-device WebAssembly audio via mesm-tts when selected/supported,
 * falling back cleanly to browser SpeechSynthesis only if requested or unsupported.
 */
export function speakText(rawText: string, options?: SpeakTextOptions): () => void {
  const cleaned = cleanTextForSpeech(rawText);
  if (!cleaned) {
    deferSpeechCallback(() => options?.onEnd?.());
    return () => {};
  }

  stopAllSpeech();

  const settings = loadVoiceSettings();
  const engine = options?.engine ?? settings.engine;
  const voiceId = options?.voiceId ?? settings.voiceId;
  const speed = options?.speed ?? settings.speed;

  if (engine === 'browser' || typeof window === 'undefined') {
    const stopBrowser = playBrowserSpeech(cleaned, {
      rate: speed,
      onStart: options?.onStart,
      onEnd: options?.onEnd,
      onError: options?.onError,
    });
    activeStopHandle = stopBrowser;
    return stopBrowser;
  }

  let cancelled = false;
  let fallbackStop: (() => void) | null = null;

  const stop = () => {
    if (cancelled) return;
    cancelled = true;
    if (fallbackStop) {
      fallbackStop();
      fallbackStop = null;
    }
    mesmTts.stop();
    if (activeStopHandle === stop) {
      activeStopHandle = null;
    }
    options?.onEnd?.();
  };

  activeStopHandle = stop;
  options?.onLoading?.();

  void mesmTts.speak(cleaned, {
    voiceId,
    speed,
    requireUnlockedAudio: options?.requireUserGesture,
    onStart: () => {
      if (!cancelled) options?.onStart?.();
    },
    onEnd: () => {
      if (activeStopHandle === stop) {
        activeStopHandle = null;
      }
      if (!cancelled) options?.onEnd?.();
    },
    onMetrics: options?.onMetrics,
    onError: (err) => {
      if (cancelled) return;
      // Autoplay blocked before first user gesture: skip silently without noisy error fallback
      if ((err as { code?: string })?.code === 'AUTOPLAY_LOCKED') {
        cancelled = true;
        if (activeStopHandle === stop) activeStopHandle = null;
        deferSpeechCallback(() => options?.onEnd?.());
        return;
      }
      console.warn('mesm-tts fallback to browser speech:', err);
      fallbackStop = playBrowserSpeech(cleaned, {
        rate: speed,
        onStart: options?.onStart,
        onEnd: () => {
          if (activeStopHandle === stop) activeStopHandle = null;
          options?.onEnd?.();
        },
        onError: options?.onError,
      });
    },
  });

  return stop;
}
